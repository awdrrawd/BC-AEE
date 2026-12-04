import {findEchoBcEntry, type EchoBcEntry} from '@/core/echoBcMap';
import {bundleAppearance, bundleItem, itemFromBundle, LOCK_PROPERTY_KEYS, wearBundle} from './appearanceBundle';
import {copyAppearanceToGroup} from './copyAppearance';
import {protectedGroup} from './heartLock';

/**
 * Echo → BC clothing migration.
 *
 * Echo registers its clothing under Chinese asset names; BC imported the same art under English names and kept
 * the colour-slot order. So an Echo item can be re-created as the BC item with the same colours / type / craft /
 * lock. Where BC adjusted the asset (different slot counts, different extended-type structure, different layer
 * count, a different group) the difference is reported as a warning instead of being silently guessed at.
 *
 * Everything in here works on bundles (pure data) until applyEchoMigration(), so the "after" preview never
 * touches the live character.
 */

/** `part` = one coloured part of the garment (collar, buttons, body…): its colour AND its layer adjustments move together. */
export type MigrationParamKind = 'part' | 'type' | 'props' | 'craft' | 'lock';

export type MigrationWarningCode =
  | 'too-different' | 'bc-adjusted' | 'group-move' | 'target-occupied' | 'target-shared' | 'color-count' | 'color-dropped'
  | 'color-lock-slot' | 'type-diff' | 'layer-count' | 'protected' | 'missing-bc';

export interface MigrationWarning {
  code: MigrationWarningCode;
  /** `info` is worth knowing; `warn` means something may not line up. */
  level: 'info' | 'warn';
  vars?: Record<string, string | number>;
}

export interface MigrationParam {
  id: string;
  kind: MigrationParamKind;
  /** Parts: colour slot number (undefined for the "other layers" part), the Echo colour carried over, and whether
   *  the part also carries layer adjustments (opacity / position / scale / rotation / priority). */
  slot?: number;
  color?: string;
  hasLayerData?: boolean;
  /** Parts: layer indices of the Echo asset / BC asset that make up the part, paired by order when lengths match. */
  echoLayers?: number[];
  bcLayers?: number[];
  /** Parts: the Echo layer code (A1, B2…), only shown as a hint. BC's layer name is resolved when drawn. */
  echoLayerName?: string;
  /** Extended-type kind or the list of other property keys, for display. */
  detail?: string;
  warnings: MigrationWarning[];
  defaultOn: boolean;
  /** Can't be replaced at all (e.g. BC has no such colour slot). */
  disabled: boolean;
}

export interface MigrationRow {
  key: string;
  entry: EchoBcEntry;
  item: Item;
  sourceGroup: AssetGroupName;
  targetGroup: AssetGroupName;
  echoDescription: string;
  bcDescription: string;
  bcAsset: Asset | null;
  /** BC changed the asset or the structure differs: unchecked by default with a "migrate by hand" warning. */
  different: boolean;
  params: MigrationParam[];
  warnings: MigrationWarning[];
  /** Why the whole item can't be replaced, if it can't. */
  blocked: MigrationWarningCode | null;
  defaultOn: boolean;
}

export interface MigrationScan {
  rows: MigrationRow[];
  /** Descriptions of worn Echo-looking items that have no BC counterpart. */
  unmapped: string[];
}

/** `rows` = checked items, `off` = "rowKey|paramId" of params the player switched off. */
export interface MigrationSelection {
  rows: ReadonlySet<string>;
  off: ReadonlySet<string>;
}

type PropertyRecord = Record<string, unknown>;

const TYPE_KEYS = ['TypeRecord', 'Type'] as const;
const LAYER_KEYS = [
  'Opacity', 'LayerOverrides', 'LayerTranslationX', 'LayerTranslationY',
  'LayerScaleX', 'LayerScaleY', 'LayerRotation', 'OverridePriority',
] as const;
const LOCK_KEYS: readonly string[] = LOCK_PROPERTY_KEYS;
/** Derived from the lock / the extended type, never copied on its own. */
const DERIVED_KEYS = ['Effect'] as const;

export const paramOffKey = (rowKey: string, paramId: string) => `${rowKey}|${paramId}`;

const isCjk = (text: string) => /[\u3000-\u9fff\uf900-\ufaff]/.test(text);

const LAYER_MAP_KEYS = ['LayerTranslationX', 'LayerTranslationY', 'LayerScaleX', 'LayerScaleY', 'LayerRotation', 'OverridePriority'] as const;

/** Does the live Echo item carry non-default layer data for any of the given layers (indices into `asset.Layer`)? */
function hasLayerData(property: PropertyRecord | undefined, asset: Asset, indices: readonly number[]): boolean {
  if (!property || !indices.length) return false;
  const names = new Set(indices.map(index => asset.Layer[index]?.Name ?? ''));
  const opacity = property.Opacity;
  if (typeof opacity === 'number' ? opacity !== 1 : Array.isArray(opacity) && indices.some(index => opacity[index] != null && opacity[index] !== 1)) return true;
  const overrides = property.LayerOverrides;
  if (Array.isArray(overrides) && indices.some(index => overrides[index] && Object.keys(overrides[index] as object).length)) return true;
  return LAYER_MAP_KEYS.some(key => {
    const value = property[key];
    if (value == null) return false;
    // A map keyed by layer name; anything else (number / compressed string) applies to the whole item.
    if (typeof value === 'object') return Object.keys(value as object).some(name => names.has(name));
    return true;
  });
}

function otherKeys(property: PropertyRecord | undefined): string[] {
  if (!property) return [];
  return Object.keys(property).filter(key => property[key] != null
    && !(TYPE_KEYS as readonly string[]).includes(key)
    && !(LAYER_KEYS as readonly string[]).includes(key)
    && !(DERIVED_KEYS as readonly string[]).includes(key)
    && !LOCK_KEYS.includes(key));
}

function colorList(color: unknown, count: number): string[] {
  if (Array.isArray(color)) return Array.from({length: count}, (_, index) => String(color[index] ?? 'Default'));
  return Array.from({length: count}, () => typeof color === 'string' && color ? color : 'Default');
}

/** Colour slots are the layers that can be coloured and don't copy another layer's colour. */
function colorableNames(asset: Asset): string[] {
  return asset.Layer.filter(layer => layer.AllowColorize && !layer.CopyLayerColor && !layer.HideColoring).map(layer => layer.Name ?? '');
}

/** Layers that follow a colour slot: the slot's own layer plus every layer that copies its colour. */
function layersOfSlot(asset: Asset, layerName: string | undefined): number[] {
  if (!layerName) return [];
  const result: number[] = [];
  asset.Layer.forEach((layer, index) => {
    if (layer.Name === layerName || layer.CopyLayerColor === layerName) result.push(index);
  });
  return result;
}

export function scanEchoItems(character: Character): MigrationScan {
  const rows: MigrationRow[] = [];
  const unmapped: string[] = [];
  const claimed = new Set<string>();
  const family = character.AssetFamily;

  for (const item of character.Appearance) {
    const asset = item.Asset;
    const entry = findEchoBcEntry(asset.Name);
    if (!entry) {
      if (isCjk(asset.Name) || /Luzi/.test(asset.Group.Name)) unmapped.push(asset.Description || asset.Name);
      continue;
    }
    const sourceGroup = asset.Group.Name;
    const targetGroup = entry.bg as AssetGroupName;
    const bcAsset = AssetGet(family, targetGroup, entry.bn);
    const warnings: MigrationWarning[] = [];
    let blocked: MigrationWarningCode | null = null;

    if (!bcAsset) {
      blocked = 'missing-bc';
      warnings.push({code: 'missing-bc', level: 'warn', vars: {asset: `${entry.bg}:${entry.bn}`}});
    } else if (protectedGroup(character, sourceGroup) || protectedGroup(character, targetGroup)) {
      blocked = 'protected';
      warnings.push({code: 'protected', level: 'warn'});
    }
    if (entry.w) warnings.push({code: 'bc-adjusted', level: 'info'});

    let defaultOn = !blocked;
    if (sourceGroup !== targetGroup) {
      warnings.push({code: 'group-move', level: 'warn', vars: {from: groupLabel(sourceGroup), to: groupLabel(targetGroup)}});
    }
    const occupant = InventoryGet(character, targetGroup);
    if (occupant && occupant !== item) {
      warnings.push({code: 'target-occupied', level: 'warn', vars: {group: groupLabel(targetGroup), item: occupant.Asset.Description || occupant.Asset.Name}});
      defaultOn = false;
    }

    const bundle = bundleItem(item);
    const params = buildParams(entry, item, bundle, bcAsset, warnings);
    // Any real difference between the plugin asset and the game asset: leave it for the player to migrate by hand.
    const different = !!entry.w || entry.c[2] === 'diff' || entry.x[2] === 'diff'
      || params.some(param => param.warnings.some(warning => warning.code === 'too-different'));
    if (different) {
      warnings.unshift({code: 'too-different', level: 'warn'});
      defaultOn = false;
    }
    if (claimed.has(targetGroup) && defaultOn) {
      warnings.push({code: 'target-shared', level: 'warn', vars: {group: groupLabel(targetGroup)}});
      defaultOn = false;
    }
    if (defaultOn) claimed.add(targetGroup);

    rows.push({
      key: `${sourceGroup}:${asset.Name}`,
      entry, item, sourceGroup, targetGroup,
      echoDescription: asset.Description || asset.Name,
      bcDescription: bcAsset?.Description || entry.en,
      bcAsset, different,
      params, warnings, blocked, defaultOn,
    });
  }
  return {rows, unmapped};
}

function groupLabel(name: string): string {
  return AssetGroupGet('Female3DCG', name as AssetGroupName)?.Description || name;
}

function buildParams(entry: EchoBcEntry, item: Item, bundle: ItemBundle, bcAsset: Asset | null, rowWarnings: MigrationWarning[]): MigrationParam[] {
  const params: MigrationParam[] = [];
  const echoAsset = item.Asset;
  const [echoSlots, bcSlots, colorCompat] = entry.c;
  const colors = colorList(bundle.Color, echoSlots);
  const property = bundle.Property as PropertyRecord | undefined;
  const liveProperty = item.Property as PropertyRecord | undefined;

  if (colorCompat === 'diff') {
    rowWarnings.push({code: 'color-count', level: 'warn', vars: {echo: echoSlots, bc: bcSlots}});
  } else if (colorCompat === 'same+Lock') {
    rowWarnings.push({code: 'color-lock-slot', level: 'info'});
  }
  if (entry.w) rowWarnings.push({code: 'bc-adjusted', level: 'info'});

  // One part per colour slot. The slot's colour and the adjustments of the layers that follow it travel together.
  const echoColorable = colorableNames(echoAsset);
  const bcColorable = bcAsset ? colorableNames(bcAsset) : [];
  const claimedEcho = new Set<number>();
  const claimedBc = new Set<number>();
  for (let slot = 0; slot < echoSlots; slot++) {
    const dropped = slot >= bcSlots;
    const pair = entry.o?.[slot];
    const echoName = pair?.[0] || echoColorable[slot];
    const bcName = dropped ? undefined : pair?.[1] || bcColorable[slot];
    const echoLayers = layersOfSlot(echoAsset, echoName);
    const bcLayers = bcAsset ? layersOfSlot(bcAsset, bcName) : [];
    echoLayers.forEach(index => claimedEcho.add(index));
    bcLayers.forEach(index => claimedBc.add(index));
    params.push(partParam(`part:${slot}`, slot, colors[slot], echoName, echoLayers, bcLayers, liveProperty, echoAsset, dropped));
  }
  // Layers that no colour slot owns (shadows, fixed trims…) still carry positions and priorities.
  if (bcAsset) {
    const echoRest = echoAsset.Layer.map((_, index) => index).filter(index => !claimedEcho.has(index));
    const bcRest = bcAsset.Layer.map((_, index) => index).filter(index => !claimedBc.has(index));
    if (hasLayerData(liveProperty, echoAsset, echoRest)) {
      params.push(partParam('part:other', undefined, undefined, undefined, echoRest, bcRest, liveProperty, echoAsset, false));
    }
  }

  const typeKey = TYPE_KEYS.find(key => property?.[key] != null);
  if (typeKey) {
    const [echoKind, bcKind, compat] = entry.x;
    const diff = compat === 'diff';
    params.push({
      id: 'type', kind: 'type', detail: echoKind ?? undefined,
      warnings: diff ? [
        {code: 'too-different', level: 'warn'},
        {code: 'type-diff', level: 'warn', vars: {echo: echoKind ?? '—', bc: bcKind ?? '—'}},
      ] : [],
      defaultOn: !diff, disabled: false,
    });
  }

  const others = otherKeys(property);
  if (others.length) {
    params.push({id: 'props', kind: 'props', detail: others.join(', '), warnings: [], defaultOn: true, disabled: false});
  }
  if (property && LOCK_KEYS.some(key => property[key] != null)) {
    params.push({id: 'lock', kind: 'lock', warnings: [], defaultOn: true, disabled: false});
  }
  if (item.Craft) params.push({id: 'craft', kind: 'craft', warnings: [], defaultOn: true, disabled: false});
  return params;
}

function partParam(id: string, slot: number | undefined, color: string | undefined, echoLayerName: string | undefined,
  echoLayers: number[], bcLayers: number[], liveProperty: PropertyRecord | undefined, echoAsset: Asset, dropped: boolean): MigrationParam {
  const layerData = hasLayerData(liveProperty, echoAsset, echoLayers);
  const mismatch = layerData && echoLayers.length !== bcLayers.length;
  const warnings: MigrationWarning[] = [];
  if (dropped) {
    warnings.push({code: 'color-dropped', level: 'warn'});
  } else if (mismatch) {
    warnings.push({code: 'too-different', level: 'warn'});
    warnings.push({code: 'layer-count', level: 'warn', vars: {echo: echoLayers.length, bc: bcLayers.length}});
  }
  return {
    id, kind: 'part', slot, color, echoLayerName, hasLayerData: layerData, echoLayers, bcLayers,
    warnings, defaultOn: !dropped && !mismatch, disabled: dropped,
  };
}

export function defaultSelection(rows: readonly MigrationRow[]): MigrationSelection {
  const selected = new Set<string>();
  const off = new Set<string>();
  for (const row of rows) {
    if (row.defaultOn) selected.add(row.key);
    for (const param of row.params) {
      if (!param.defaultOn) off.add(paramOffKey(row.key, param.id));
    }
  }
  return {rows: selected, off};
}

/** Builds the BC bundle entry that replaces `row.item`, honouring the per-parameter switches. */
export function buildReplacementEntry(character: Character, row: MigrationRow, off: ReadonlySet<string>): ItemBundle {
  const {entry, item} = row;
  const enabled = (id: string) => !off.has(paramOffKey(row.key, id));
  const echoEntry = bundleItem(item);
  const bcAsset = AssetGet(character.AssetFamily, row.targetGroup, entry.bn);
  const echoProperty = (echoEntry.Property ?? {}) as PropertyRecord;
  const result: ItemBundle = {Group: row.targetGroup, Name: entry.bn};
  if (echoEntry.Difficulty != null) result.Difficulty = echoEntry.Difficulty;

  // Colours: copy by slot position; a part that is switched off (or a slot BC added) keeps BC's default.
  const [echoSlots, bcSlots] = entry.c;
  if (bcSlots > 0) {
    const colors = colorList(echoEntry.Color, echoSlots);
    result.Color = Array.from({length: bcSlots}, (_, index) =>
      index < echoSlots && enabled(`part:${index}`) ? colors[index] : 'Default') as ItemColor;
  }

  const property: PropertyRecord = {};
  if (enabled('type')) for (const key of TYPE_KEYS) if (echoProperty[key] != null) property[key] = echoProperty[key];
  if (enabled('props')) for (const key of otherKeys(echoProperty)) property[key] = echoProperty[key];
  if (enabled('lock')) {
    for (const key of LOCK_KEYS) if (echoProperty[key] != null) property[key] = echoProperty[key];
    const effect = echoProperty.Effect;
    if (Array.isArray(effect) && effect.includes('Lock')) property.Effect = ['Lock'];
  }
  // Layer adjustments follow their part. Layers are paired by order inside the part (same art, different names);
  // a part whose layer counts differ carries only its colour.
  const layerPairs = new Map<number, number>();
  if (bcAsset) {
    for (const param of row.params) {
      if (param.kind !== 'part' || param.disabled || !enabled(param.id) || !param.hasLayerData) continue;
      const echoLayers = param.echoLayers ?? [];
      const bcLayers = param.bcLayers ?? [];
      if (echoLayers.length !== bcLayers.length) continue;
      bcLayers.forEach((bcIndex, position) => layerPairs.set(bcIndex, echoLayers[position]));
    }
  }
  if (bcAsset && layerPairs.size) {
    const carrierProperty: PropertyRecord = {};
    for (const key of LAYER_KEYS) if (echoProperty[key] != null) carrierProperty[key] = echoProperty[key];
    const carrier = {...echoEntry, Property: carrierProperty} as ItemBundle;
    // Positions are re-based on BC's own layer origins by copyAppearanceToGroup.
    const moved = copyAppearanceToGroup(character, carrier, item.Asset, bcAsset, (_layer, index) => layerPairs.get(index) ?? -1);
    const movedProperty = (moved.Property ?? {}) as PropertyRecord;
    for (const key of LAYER_KEYS) if (movedProperty[key] != null) property[key] = movedProperty[key];
  }
  if (Object.keys(property).length) result.Property = property as ItemBundle['Property'];
  if (enabled('craft') && echoEntry.Craft) result.Craft = JSON.parse(JSON.stringify(echoEntry.Craft)) as ItemBundle['Craft'];
  return result;
}

/** What the whole outfit looks like after the checked rows are replaced. Pure: the character is not modified. */
export function previewAfterBundle(character: Character, rows: readonly MigrationRow[], selection: MigrationSelection): ItemBundle[] {
  let after = bundleAppearance(character.Appearance);
  for (const row of rows) {
    if (!selection.rows.has(row.key) || row.blocked) continue;
    const replacement = buildReplacementEntry(character, row, selection.off);
    after = after.filter(entry => entry.Group !== row.sourceGroup && entry.Group !== row.targetGroup);
    after.push(replacement);
  }
  return after;
}

export interface MigrationResult {
  done: number;
  /** Rows BC refused to build (the original Echo item is left untouched). */
  failed: string[];
}

/** Wears the replacements on the real character. An item BC cannot build is skipped, never removed. */
export function applyEchoMigration(character: Character, rows: readonly MigrationRow[], selection: MigrationSelection): MigrationResult {
  const planned: {row: MigrationRow; replacement: ItemBundle}[] = [];
  const failed: string[] = [];
  for (const row of rows) {
    if (!selection.rows.has(row.key) || row.blocked) continue;
    const replacement = buildReplacementEntry(character, row, selection.off);
    if (itemFromBundle(character, replacement)) planned.push({row, replacement});
    else failed.push(row.echoDescription);
  }
  let done = 0;
  for (const {row, replacement} of planned) {
    if (row.sourceGroup !== row.targetGroup) InventoryRemove(character, row.sourceGroup, false);
    if (wearBundle(character, replacement)) done++;
  }
  CharacterRefresh(character, false);
  return {done, failed};
}
