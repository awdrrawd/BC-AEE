import {wardrobeMutation, wardrobeIdentity} from './wardrobeMutation';
import type {WardrobeSource} from '@/core/wardrobeStorage';
import type {AeeLayerOverride} from '@/core/types';
import {snapFractionalTransforms} from '@/core/propertySanitize';
import {reportOnce} from '@/core/reportError';

const LEGACY_TRANSFORMS = ['DrawingLeft', 'DrawingTop', 'ScaleX', 'ScaleY', 'Rotation'] as const;
type LegacyTransform = typeof LEGACY_TRANSFORMS[number];
const BC_WEBGL_TRANSLATION_FACTOR = 2;

/**
 * `convertible` parts can be restored into native R134 properties. `conflict`
 * parts cannot be restored safely (a newer value already exists, or the old
 * transform has no exact native equivalent); they can only be discarded or skipped.
 */
export type WardrobeMigrationKind = 'convertible' | 'conflict';
/**
 * `migrate`: convert the legacy data. `discard`: drop the legacy data and rewrite
 * the item in the new format. `skip`: leave the item untouched (it is listed again next time).
 */
export type WardrobeMigrationMode = 'migrate' | 'discard' | 'skip';

export interface WardrobeMigrationPart {
  bundleIndex: number;
  group: AssetGroupName;
  name: string;
  layers: number;
  fields: string[];
  kind: WardrobeMigrationKind;
}

export interface WardrobeMigrationSlot {
  index: number;
  name: string;
  before: ItemBundle[];
  after: ItemBundle[];
  changedItems: number;
  parts: WardrobeMigrationPart[];
}

/**
 * The legacy layer origins could not be resolved, so the legacy transforms cannot be converted.
 * That is not "nothing to convert": the item must be left untouched (and listed again next time),
 * never reported as migrated or discarded on the strength of a failed lookup.
 */
class LegacyOriginsUnavailable extends Error {
  constructor(cause: unknown) {
    super('Legacy layer origins are unavailable', {cause});
    this.name = 'LegacyOriginsUnavailable';
  }
}

function legacyNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object') {
    const raw = (value as Record<string, unknown>)[PoseType.DEFAULT];
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  }
  return null;
}

function propertyNumber(property: Record<string, unknown>, key: string): number {
  const value = property[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function hasLayerValue(property: Record<string, unknown>, key: string, layerName: string): boolean {
  const values = property[`Layer${key}`];
  return !!values && typeof values === 'object'
    && typeof (values as Record<string, unknown>)[layerName] === 'number';
}

function originalLayerPositions(character: Character, asset: Asset, property: Record<string, unknown>) {
  const item: Item = {Asset: asset, Property: CommonCloneDeep(property), Color: ['Default'], Difficulty: 0};
  const left = PropertyLayerOrigin.getOriginal(item, 'DrawingLeft');
  const top = PropertyLayerOrigin.getOriginal(item, 'DrawingTop');
  // CharacterPreview renders wardrobe cards in the default pose. Resolve the
  // migration against that same pose without mutating the live character;
  // otherwise opening this dialog while kneeling would bake pose movement into
  // every migrated outfit.
  const coordinateCharacter = Object.create(character) as Character;
  coordinateCharacter.DrawPose = [];
  return asset.Layer.map(layer => {
    // R132 uses the empty key for unnamed layers in both APIs.
    const originKey = layer.Name ?? '';
    const name = originKey;
    let x = legacyNumber(left[originKey]) ?? legacyNumber(layer.DrawingLeft) ?? 0;
    let y = legacyNumber(top[originKey]) ?? legacyNumber(layer.DrawingTop) ?? 0;
    try {
      // This is the exact coordinate BC adds native TranslationX/Y to. The
      // legacy AEE hook replaced X directly and replaced Y after adding
      // CanvasUpperOverflow, so remove that common overflow from the Y base.
      // Using only AssetLayer.DrawingLeft/Top misses pose movement, body-style
      // draw offsets, fixed-position correction and extended-item origins.
      const coordinates = CommonDrawComputeDrawingCoordinates(
        coordinateCharacter, asset, layer, asset.Group.Name, property,
      );
      x = coordinates.X;
      y = coordinates.Y - CanvasUpperOverflow;
    } catch (error) {
      // Some incomplete preview characters cannot resolve BodyStyle.DrawOffset;
      // the official layer origin above remains a safe fallback.
      reportOnce('Wardrobe migration: draw coordinates unavailable; using the official layer origin', error);
    }
    return {
      name,
      x,
      y,
    };
  });
}

function differs(a: number, b: number): boolean {
  return Math.abs(a - b) > 0.0001;
}

function incompatibleScaleFields(property: Record<string, unknown>, overrides: AeeLayerOverride[], asset: Asset): string[] {
  const fields = new Set<string>();
  const nativeScale = (value: number) => Math.max(0.01, Math.min(3, value));
  overrides.forEach((override, index) => {
    const layer = asset.Layer[index];
    if (!override || !layer) return;
    for (const key of ['ScaleX', 'ScaleY'] as const) {
      const factor = legacyNumber(override[key]);
      if (factor === null || !differs(factor, 1) || hasLayerValue(property, key, layer.Name ?? '')) continue;
      const base = legacyNumber(property[key]) ?? 1;
      // The old shader multiplied the already-rendered dimensions. Native BC
      // instead clamps AFTER combining item and layer scales. Do not migrate
      // an item when that changes its size or removes a negative-scale flip.
      if (differs(nativeScale(base) * factor, nativeScale(base * factor))) fields.add(`Layer${key}`);
    }
  });
  return [...fields];
}

/** Legacy rotations wrap through 360; BC clamps the combined native angle to [-180, 180]. 355 must become -5. */
function signedRotation(rotation: number): number {
  return ((rotation + 180) % 360 + 360) % 360 - 180;
}

function incompatibleRotationFields(property: Record<string, unknown>, overrides: AeeLayerOverride[], asset: Asset): string[] {
  const itemRotation = propertyNumber(property, 'Rotation');
  const unreachable = overrides.some((override, index) => {
    const layer = asset.Layer[index];
    const rotation = override ? legacyNumber(override.Rotation) : null;
    if (!layer || rotation === null || !differs(rotation, 0) || hasLayerValue(property, 'Rotation', layer.Name ?? '')) return false;
    // R134 validates LayerRotation to [-180, 180]; a layer value beyond that is clamped on load and the
    // layer would no longer end up at the old angle (e.g. 179 with an item rotation of -30 needs 209).
    return Math.abs(Math.round(signedRotation(rotation) - itemRotation)) > 180;
  });
  return unreachable ? ['LayerRotation'] : [];
}

/**
 * BC currently applies TranslationX/Y twice on its WebGL path: once when it
 * builds drawX/drawY in CommonDraw, and once again in GLDraw's transform
 * matrix. Convert the legacy absolute coordinate into the native value that
 * produces the same final draw position.
 */
function nativeTranslation(legacyAbsolute: number, base: number, itemTranslation: number): number {
  // R134 validates LayerTranslationX/Y as integers (and compression rounds them);
  // a fractional value is dropped on load, so round here. One native unit is
  // BC_WEBGL_TRANSLATION_FACTOR px on screen, so the error is at most ~1px.
  return Math.round((legacyAbsolute - base) / BC_WEBGL_TRANSLATION_FACTOR - itemTranslation);
}

function nativeRenderedPosition(base: number, itemTranslation: number): number {
  return base + BC_WEBGL_TRANSLATION_FACTOR * itemTranslation;
}

const NATIVE_LAYER_FIELDS = ['LayerTranslationX', 'LayerTranslationY', 'LayerScaleX', 'LayerScaleY', 'LayerRotation'] as const;
// R132 also keyed the layer order by `layer.Name ?? asset.Name`; R134 reads OverridePriority[layer.Name ?? ''].
// OverridePriority may be a plain number (whole item), which has no layer keys and needs no migration.
const LAYER_KEYED_FIELDS = [...NATIVE_LAYER_FIELDS, 'OverridePriority'] as const;
type LayerKeyedField = typeof LAYER_KEYED_FIELDS[number];
// In a bundle R133 holds these as compressed strings; R132 and decoded items hold per-layer objects.
type LayerFieldMaps = Partial<Record<LayerKeyedField, Record<string, number> | number | string>>;
type LegacyProperty = LayerFieldMaps & {LayerOverrides?: unknown[]};

function layerMapOf(property: LayerFieldMaps | undefined, key: LayerKeyedField): Record<string, number> | undefined {
  const map = property?.[key];
  return map && typeof map === 'object' ? map : undefined;
}

/** R133: replace compressed layer maps with their expanded objects so the legacy-key logic sees R132's shape. */
function expandCompressedLayerMaps(entry: ItemBundle, character: Character): void {
  const property = entry.Property as unknown as LayerFieldMaps | undefined;
  if (!property || !LAYER_KEYED_FIELDS.some(key => typeof property[key] === 'string')) return;
  let decoded: Record<string, unknown> | undefined;
  try {
    decoded = ServerBundledItemToAppearanceItem(character.AssetFamily, CommonCloneDeep(entry))?.Property as Record<string, unknown> | undefined;
  } catch (error) {
    // Left compressed; the caller reports a conflict instead of overwriting.
    reportOnce('Wardrobe migration: compressed layer maps could not be expanded', error);
  }
  for (const key of LAYER_KEYED_FIELDS) {
    const map = decoded?.[key];
    if (typeof property[key] === 'string' && map && typeof map === 'object') property[key] = {...map} as Record<string, number>;
  }
}

/**
 * R132 stored values of an unnamed layer under the asset name. That key is only
 * legacy when the asset really has an unnamed layer and no layer is called by
 * the asset name: otherwise R134 reads the key as a valid one.
 */
function usesLegacyUnnamedKey(entry: ItemBundle, asset: Asset): boolean {
  return asset.Layer.some(layer => layer.Name == null) && !asset.Layer.some(layer => layer.Name === entry.Name);
}

function hasLegacyOverrideValues(overrides: unknown[]): boolean {
  return overrides.some(layer => layer && typeof layer === 'object'
    && LEGACY_TRANSFORMS.some(key => legacyNumber((layer as Record<string, unknown>)[key]) !== null));
}

function migrateNativeKeys(entry: ItemBundle, asset: Asset | null): {fields: string[]; conflict: boolean} {
  // A missing asset can be neither validated nor repaired, and R134 reads the data as it is.
  if (!asset) return {fields: [], conflict: false};
  const property = entry.Property as unknown as LegacyProperty | undefined;
  const fields = LAYER_KEYED_FIELDS.filter(key => {
    const map = layerMapOf(property, key);
    return map && Object.hasOwn(map, entry.Name);
  });
  if (!fields.length || !usesLegacyUnnamedKey(entry, asset)) return {fields: [], conflict: false};
  // Never guess or overwrite a newer value, even if one field would otherwise be safe to migrate.
  if (fields.some(key => Object.hasOwn(layerMapOf(property, key)!, '')
    || !Number.isFinite(layerMapOf(property, key)![entry.Name]))) return {fields, conflict: true};
  for (const key of fields) {
    const map = layerMapOf(property, key)!;
    map[''] = map[entry.Name];
    delete map[entry.Name];
  }
  return {fields, conflict: false};
}

/**
 * Drop the legacy data of one item and rewrite it in the new format. Layer keys
 * are moved when that loses nothing and otherwise removed (a value under the
 * new key always wins); only the five legacy transform fields leave
 * LayerOverrides, because AEE still stores its other overrides there.
 * Afterwards migrateEntry reports no layers for the item.
 */
function discardLegacyEntry(entry: ItemBundle, character: Character): void {
  discardLegacyData(entry, character);
  // Rounding loses nothing worth keeping, and a rescan must not list the item again.
  snapFractionalTransforms(entry.Property);
}

function discardLegacyData(entry: ItemBundle, character: Character): void {
  const asset = AssetGet(character.AssetFamily, entry.Group, entry.Name);
  const property = entry.Property as unknown as LegacyProperty | undefined;
  if (!asset || !property) return;
  // Compressed maps that cannot be expanded stay as they are.
  expandCompressedLayerMaps(entry, character);
  if (usesLegacyUnnamedKey(entry, asset)) {
    for (const key of LAYER_KEYED_FIELDS) {
      const map = layerMapOf(property, key);
      if (!map || !Object.hasOwn(map, entry.Name)) continue;
      const value = map[entry.Name];
      if (!Object.hasOwn(map, '') && typeof value === 'number' && Number.isFinite(value)) map[''] = value;
      delete map[entry.Name];
      if (!Object.keys(map).length) delete property[key];
    }
  }
  const overrides = property.LayerOverrides;
  if (!Array.isArray(overrides)) return;
  let removed = false;
  for (const raw of overrides) {
    if (!raw || typeof raw !== 'object') continue;
    for (const key of LEGACY_TRANSFORMS) if (Object.hasOwn(raw, key)) {
      delete (raw as Record<string, unknown>)[key];
      removed = true;
    }
  }
  if (removed && overrides.every(layer => !layer || typeof layer !== 'object' || !Object.keys(layer).length)) {
    delete property.LayerOverrides;
  }
}

/** Order: legacy layer keys, then LayerOverrides, then fractional values (which the first two may produce). */
function migrateEntry(entry: ItemBundle, character: Character): {layers: number; fields: string[]; conflict?: boolean} {
  const result = migrateLegacyEntry(entry, character);
  // A conflict is never rewritten: the fractional values stay until the item is discarded.
  if (result.conflict) return result;
  const snapped = snapFractionalTransforms(entry.Property);
  if (!snapped.count) return result;
  return {...result, layers: result.layers + snapped.count, fields: [...new Set([...result.fields, ...snapped.fields])]};
}

function migrateLegacyEntry(entry: ItemBundle, character: Character): {layers: number; fields: string[]; conflict?: boolean} {
  const property = entry.Property as unknown as (ItemProperties & Record<string, unknown>) | undefined;
  const overrides = property?.LayerOverrides;
  const asset = AssetGet(character.AssetFamily, entry.Group, entry.Name);
  const native = migrateNativeKeys(entry, asset);
  const renamedUnnamedLayer = native.fields.length > 0;
  const result = {layers: renamedUnnamedLayer ? 1 : 0, ...native};
  if (native.conflict || !property || !Array.isArray(overrides) || !asset) return result;
  // Without legacy transforms there is nothing to convert, so compressed maps cannot conflict with it.
  if (!hasLegacyOverrideValues(overrides)) return result;
  expandCompressedLayerMaps(entry, character);
  if (NATIVE_LAYER_FIELDS.some(key => typeof property[key] === 'string')) {
    // Newer compressed data that could not be expanded must never be overwritten with a guess.
    return {layers: Math.max(1, result.layers), fields: [...new Set([...result.fields, ...NATIVE_LAYER_FIELDS.filter(key => typeof property[key] === 'string')])], conflict: true};
  }
  const incompatible = [...incompatibleScaleFields(property, overrides, asset), ...incompatibleRotationFields(property, overrides, asset)];
  if (incompatible.length) return {
    layers: Math.max(1, result.layers),
    fields: [...new Set([...result.fields, ...incompatible])],
    conflict: true,
  };
  let origins: ReturnType<typeof originalLayerPositions>;
  try { origins = originalLayerPositions(character, asset, property); } catch (error) {
    reportOnce(`Wardrobe migration: cannot resolve layer origins of ${entry.Group}/${entry.Name}; leaving the item unchanged`, error);
    throw new LegacyOriginsUnavailable(error);
  }

  overrides.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || !origins[index]) return;
    const override = raw as unknown as Record<string, unknown>;
    const origin = origins[index];
    const values: Array<[LegacyTransform, string, number]> = [];
    const left = legacyNumber(override.DrawingLeft);
    const top = legacyNumber(override.DrawingTop);
    if (left !== null && !hasLayerValue(property, 'TranslationX', origin.name)
      && differs(left, nativeRenderedPosition(origin.x, propertyNumber(property, 'TranslationX')))) {
      values.push(['DrawingLeft', 'TranslationX', nativeTranslation(
        left, origin.x, propertyNumber(property, 'TranslationX'),
      )]);
    }
    if (top !== null && !hasLayerValue(property, 'TranslationY', origin.name)
      && differs(top, nativeRenderedPosition(origin.y, propertyNumber(property, 'TranslationY')))) {
      values.push(['DrawingTop', 'TranslationY', nativeTranslation(
        top, origin.y, propertyNumber(property, 'TranslationY'),
      )]);
    }
    const scaleX = legacyNumber(override.ScaleX);
    const scaleY = legacyNumber(override.ScaleY);
    const rotation = legacyNumber(override.Rotation);
    if (scaleX !== null && differs(scaleX, 1) && !hasLayerValue(property, 'ScaleX', origin.name)) {
      values.push(['ScaleX', 'ScaleX', scaleX]);
    }
    if (scaleY !== null && differs(scaleY, 1) && !hasLayerValue(property, 'ScaleY', origin.name)) {
      values.push(['ScaleY', 'ScaleY', scaleY]);
    }
    if (rotation !== null && differs(rotation, 0) && !hasLayerValue(property, 'Rotation', origin.name)) {
      // R134 requires integer LayerRotation as well.
      values.push(['Rotation', 'Rotation', Math.round(signedRotation(rotation) - propertyNumber(property, 'Rotation'))]);
    }
    if (values.length && !(renamedUnnamedLayer && asset.Layer[index].Name == null)) result.layers++;
    for (const [legacyKey, nativeKey, value] of values) {
      const propertyKey = `Layer${nativeKey}`;
      const layerValues = property[propertyKey] && typeof property[propertyKey] === 'object'
        ? property[propertyKey] as Record<string, number>
        : (property[propertyKey] = {}) as Record<string, number>;
      layerValues[origin.name] = value;
      delete override[legacyKey];
      if (!result.fields.includes(propertyKey)) result.fields.push(propertyKey);
    }
  });
  return result;
}

/** Conflicting parts cannot be restored, so they start as "discard"; everything else as "migrate". */
export function defaultWardrobeMigrationMode(part: WardrobeMigrationPart): WardrobeMigrationMode {
  return part.kind === 'conflict' ? 'discard' : 'migrate';
}

export function buildWardrobeMigrationOutfit(
  slot: WardrobeMigrationSlot,
  character: Character,
  modeOf: (part: WardrobeMigrationPart) => WardrobeMigrationMode,
): ItemBundle[] {
  const outfit = CommonCloneDeep(slot.before) as ItemBundle[];
  for (const part of slot.parts) {
    const mode = modeOf(part);
    // "migrate" is refused for conflicts: restoring them would guess or overwrite newer data.
    if (mode === 'migrate' && part.kind === 'convertible') {
      const copy = CommonCloneDeep(outfit[part.bundleIndex]);
      try {
        migrateEntry(copy, character);
        outfit[part.bundleIndex] = copy;
      } catch (error) {
        if (!(error instanceof LegacyOriginsUnavailable)) throw error; // keep the untouched entry
      }
    } else if (mode === 'discard') discardLegacyEntry(outfit[part.bundleIndex], character);
  }
  return outfit;
}

export function scanWardrobeMigration(source: WardrobeSource, character: Character): WardrobeMigrationSlot[] {
  const slots: WardrobeMigrationSlot[] = [];
  for (let index = 0; index < source.size(); index++) {
    const before = CommonCloneDeep(source.outfitAt(index));
    if (!before.length) continue;
    const parts = before.flatMap((entry, bundleIndex): WardrobeMigrationPart[] => {
      try {
        const {layers, fields, conflict} = migrateEntry(CommonCloneDeep(entry), character);
        return layers ? [{bundleIndex, group: entry.Group, name: entry.Name, layers, fields, kind: conflict ? 'conflict' : 'convertible'}] : [];
      } catch (error) {
        if (error instanceof LegacyOriginsUnavailable) return []; // already reported; the item stays as it is
        throw error;
      }
    });
    if (!parts.length) continue;
    const slot: WardrobeMigrationSlot = {
      index, name: source.nameAt(index), before, after: [], changedItems: parts.length, parts,
    };
    slot.after = buildWardrobeMigrationOutfit(slot, character, defaultWardrobeMigrationMode);
    slots.push(slot);
  }
  return slots;
}

export async function applyWardrobeMigration(source: WardrobeSource, slots: readonly WardrobeMigrationSlot[]): Promise<boolean> {
  return wardrobeMutation(false, async () => {
    const current = wardrobeIdentity();
    if (slots.some(slot => source.nameAt(slot.index) !== slot.name
      || JSON.stringify(source.outfitAt(slot.index)) !== JSON.stringify(slot.before))) return false;
    const snapshots = slots.map(slot => ({index: slot.index, outfit: source.outfitAt(slot.index), name: source.nameAt(slot.index)}));
    for (const slot of slots) source.writeSlot(slot.index, slot.after, slot.name);
    try { if (await source.persist(slots.map(slot => slot.index))) return current(); }
    catch (error) { console.warn('🐈‍⬛ [AEE] Wardrobe migration could not be persisted; rolling the slots back', error); }
    if (!current()) return false;
    for (const snapshot of snapshots) source.writeSlot(snapshot.index, snapshot.outfit, snapshot.name);
    return false;
  }, source);
}
