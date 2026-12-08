import {reportOnce} from '@/core/reportError';
/**
 * Friendly layer / colour-group names (the ones shown in BC's colour screen and in AEE's parts list).
 *
 * Where the names live:
 *  - BC's own names are in Assets/LayerNames.csv and Assets/ColorGroups.csv.
 *  - Plugin (Echo) names are NOT in those files. Echo's asset manager injects them straight into the two TextCache objects
 *    that BC creates inside ItemColorLoad (ItemColorLayerNames / ItemColorGroupNames). A TextCache built by us never
 *    receives them, which is why Echo parts read A1 / A2 while BC parts were named.
 *  - BC sets both globals back to null when the colour screen closes (ItemColorReset), but the objects themselves stay
 *    valid, so the last pair is kept by reference (retainItemColorNameCaches, called from the ItemColorLoad hook).
 *
 * Lookup order: BC's colour-screen caches (live, else the retained pair; these carry plugin names) → caches built here from
 * the csv files (BC names only) → nothing. layerLabel() then falls back to the raw layer name; resolvedLayerLabel() returns
 * null instead, so callers can leave out a name that would only be a layer code.
 */
type NameCaches = {layer: TextCache; group: TextCache};

let retained: NameCaches | null = null;
let own: NameCaches | null = null;

const usable = (caches: NameCaches | null): caches is NameCaches => !!caches && caches.layer.loaded && caches.group.loaded;

/** Keeps BC's current colour-screen name caches (the ones plugins write into). Cheap and safe to call at any time. */
export function retainItemColorNameCaches(): void {
  if (typeof ItemColorLayerNames === 'undefined' || typeof ItemColorGroupNames === 'undefined') return;
  if (!ItemColorLayerNames || !ItemColorGroupNames) return;
  if (retained?.layer === ItemColorLayerNames && retained.group === ItemColorGroupNames) return;
  retained = {layer: ItemColorLayerNames, group: ItemColorGroupNames};
}

function activeCaches(): NameCaches | null {
  retainItemColorNameCaches();
  if (usable(retained)) return retained;
  return usable(own) ? own : null;
}

/** True when names come from BC's colour-screen caches, i.e. plugin (Echo) assets resolve too. */
export function hasPluginLayerNames(): boolean {
  retainItemColorNameCaches();
  return usable(retained);
}

/**
 * Makes sure some name table is usable. Without a colour-screen pair (the colour screen was never opened this session)
 * the csv files are loaded here, which names BC's own layers only. Safe to call repeatedly; failures leave raw names.
 */
export async function ensureLayerNameCaches(): Promise<void> {
  if (hasPluginLayerNames()) return;
  try {
    own ??= {layer: new TextCache('Assets/LayerNames.csv'), group: new TextCache('Assets/ColorGroups.csv')};
    await Promise.all([own.layer.loadedPromise, own.group.loadedPromise]);
  } catch (error) {
    console.warn('[AEE] Could not load layer name tables:', error);
    own = null;
  }
}

const prefix = (asset: Asset) => (asset.DynamicGroupName ?? '') + (asset.Name ?? '');
const lookup = (cache: TextCache, key: string): string | null => {
  const text = cache.getOptional(key);
  return text && !text.startsWith('MISSING') && text !== key ? text : null;
};

/** "Group: Layer" for layers that share a colour group, otherwise the layer's own name; null when no table knows the layer. */
export function resolvedLayerLabel(asset: Asset, layer: AssetLayer): string | null {
  const caches = activeCaches();
  if (!caches) return null;
  try {
    const key = prefix(asset);
    const groupKey = layer.ColorGroup || layer.Name || '';
    const colorable = asset.Layer.filter(candidate => !candidate.CopyLayerColor && candidate.AllowColorize && !candidate.HideColoring);
    const shared = colorable.filter(candidate => (candidate.ColorGroup || candidate.Name || '') === groupKey).length > 1;
    const ownName = lookup(caches.layer, key + (layer.Name ?? ''));
    if (!shared) return lookup(caches.layer, key + groupKey) ?? ownName;
    const group = lookup(caches.group, key + groupKey);
    if (!group) return ownName;
    return ownName ? `${group}: ${ownName}` : group;
  } catch (error) {
    reportOnce('resolvedLayerLabel: lookup threw', error);
    return null;
  }
}

/** Same as resolvedLayerLabel, with the raw layer name (or `fallback`) as a last resort. */
export function layerLabel(asset: Asset, layer: AssetLayer, fallback: string): string {
  return resolvedLayerLabel(asset, layer) ?? (layer.Name || fallback);
}
