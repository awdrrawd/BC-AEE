import bcAeeModSdk from '@/modsdk';
import {settings} from '@/core/settings';

// BC can draw an item transparent, but its alpha masks and Asset.Hide still apply, so an invisible hat
// keeps cutting the ears. While the setting is on, an item whose opacity was changed stops affecting
// other items.
//
// Works with or without LSCG. LSCG's Opacity module applies the same rule on some BC screens; both only
// remove masks and hides, so running together gives the same picture and neither has to yield.
// As in LSCG, Property.Hide / HideItem (per-option hiding, e.g. SwimCap) stay.

/** Any opacity that differs from the layer default, the same rule LSCG uses. */
function isSeeThrough(item: Item): boolean {
  const property = item.Property as {Opacity?: unknown; LSCGLeadLined?: boolean} | undefined;
  // LSCG's Lead-Lined box blocks its X-ray; that is gameplay, so such an item keeps masking.
  if (!property || property.LSCGLeadLined) return false;
  const {Opacity: opacity} = property;
  const changed = (value: unknown, layer: AssetLayer | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && !!layer && value !== layer.Opacity;
  if (Array.isArray(opacity)) return opacity.some((value, i) => changed(value, item.Asset.Layer[i]));
  return item.Asset.Layer.some(layer => changed(opacity, layer));
}

/** Sets `target[key]` for the current build and returns the undo. */
function swap<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): () => void {
  const original = target[key];
  target[key] = value;
  return () => { target[key] = original; };
}

type MutableAsset = {Hide?: unknown[]; HideItemAttribute: unknown[]; Layer: ReadonlyArray<{Alpha: unknown[]}>};

export function installSeeThroughHooks() {
  bcAeeModSdk.hookFunction('CharacterAppearanceSortLayers', 1, (args, next) => {
    if (!settings.transparentNoMask.get()) return next(args);

    const character = args[0];
    const assets = new Set<Asset>();
    for (const item of character.DrawAppearance ?? character.Appearance) {
      if (isSeeThrough(item)) assets.add(item.Asset);
    }
    if (!assets.size) return next(args);

    // Asset definitions are shared, so every change is undone before this synchronous build returns.
    const restores: Array<() => void> = [];
    try {
      for (const asset of assets) {
        const mutable = asset as unknown as MutableAsset;
        restores.push(swap(mutable, 'Hide', []), swap(mutable, 'HideItemAttribute', []));
        // BC's layer copies take this array reference, which covers both self and group masks.
        for (const layer of mutable.Layer) restores.push(swap(layer, 'Alpha', []));
      }
      const layers = next(args);
      // Copies again: keeps a stored opacity below the layer's minimum from being clamped back up.
      for (const layer of layers as unknown as Array<{Asset: Asset; MinOpacity: number}>) {
        if (assets.has(layer.Asset)) layer.MinOpacity = 0;
      }
      return layers;
    } finally {
      for (const restore of restores.reverse()) restore();
    }
  });
}
