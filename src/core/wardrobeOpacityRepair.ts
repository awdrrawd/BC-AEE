import type {WardrobeSource} from './wardrobeStorage';

// Repairs Property.Opacity entries that are not finite numbers in saved outfits. JSON turns NaN and array
// holes into `null`, which BC R134's validator reports as "Invalid 'Opacity[n]' type 'object'" on every
// wardrobe load. BC's own ItemColorSanitizeProperty() reads such an entry as "use the layer default", so
// the repair uses the same default (1 when the asset or layer cannot be resolved): the rendering BC
// already produced does not change. Finite values, including a deliberate 0, are never touched.

export interface OpacityLayer {Opacity?: number; MinOpacity?: number; MaxOpacity?: number}
export type OpacityLayerLookup = (group: string, name: string) => readonly OpacityLayer[] | undefined;
export interface OpacityRepairSlot {index: number; name: string; before: ItemBundle[]; count: number}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function layerDefault(layer: OpacityLayer | undefined): number {
  const base = finite(layer?.Opacity) ? layer.Opacity : 1;
  const min = finite(layer?.MinOpacity) ? layer.MinOpacity : 0;
  const max = finite(layer?.MaxOpacity) ? layer.MaxOpacity : 1;
  return Math.max(min, Math.min(max, base));
}

function hasBadOpacity(entry: ItemBundle | null | undefined): boolean {
  const property = entry?.Property as Record<string, unknown> | undefined;
  if (!property || typeof property !== 'object' || !('Opacity' in property)) return false;
  const opacity = property.Opacity;
  if (opacity === undefined) return false;
  if (Array.isArray(opacity)) {
    // Index loop, not .some(): sparse holes must be visited too.
    for (let index = 0; index < opacity.length; index++) if (!finite(opacity[index])) return true;
    return false;
  }
  return !finite(opacity);
}

/** Returns a repaired copy of the outfit; entries without a bad Opacity are returned as they are. */
export function repairOutfitOpacity(outfit: readonly ItemBundle[], lookup: OpacityLayerLookup): {outfit: ItemBundle[]; count: number} {
  let count = 0;
  const repaired = outfit.map(entry => {
    if (!hasBadOpacity(entry)) return entry;
    count++;
    const property = {...entry.Property} as Record<string, unknown>;
    if (Array.isArray(property.Opacity)) {
      const layers = lookup(entry.Group, entry.Name);
      const source = property.Opacity as unknown[];
      property.Opacity = Array.from({length: source.length}, (_, index) =>
        finite(source[index]) ? source[index] : layerDefault(layers?.[index]));
    } else {
      // A scalar that is null / NaN carries no information: dropping it means "layer defaults".
      delete property.Opacity;
    }
    return {...entry, Property: property} as ItemBundle;
  });
  return {outfit: repaired, count};
}

export function scanWardrobeOpacity(source: WardrobeSource, lookup: OpacityLayerLookup): OpacityRepairSlot[] {
  const result: OpacityRepairSlot[] = [];
  for (let index = 0; index < source.size(); index++) {
    const outfit = source.outfitAt(index);
    const {count} = repairOutfitOpacity(outfit, lookup);
    if (count) result.push({index, name: source.nameAt(index), before: structuredClone(outfit), count});
  }
  return result;
}
