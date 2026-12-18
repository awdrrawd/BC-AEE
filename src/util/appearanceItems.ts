/**
 * BC-R135-COMPAT
 *
 * R135 makes Character.Appearance readonly: assigning to it now runs InventoryReplaceAppearance()
 * (fills missing mandatory groups, keeps one item per group, reorders, validates), and BC asks
 * callers to use its helpers instead of touching the array. Items are also Proxies that throw on
 * nullish Asset/Color/Difficulty/Property, so `{...item}` copies are plain objects and must not go
 * back into an appearance.
 *
 * Most AEE code should use BC's own helpers (replaceAppearance, wearItems). Two cases need an exact,
 * in-place edit with none of BC's padding and are kept here on purpose:
 *  - throwaway characters (previews, photos) that must start and end empty;
 *  - temporary swaps/rollbacks that must put the very same items back in the very same order.
 *
 * Remove when: BC offers an exact-replace helper or AEE no longer needs temporary swaps.
 */

const items = (character: Character) => character.Appearance as Item[];

/** BC's own full replacement (pads mandatory groups, one item per group, validates). */
export function replaceAppearance(character: Character, next: readonly Item[]): void {
  InventoryReplaceAppearance(character, next);
}

/** Equip already-built items through BC (replaces the group's current item). */
export function wearItems(character: Character, next: Item | readonly Item[]): Item[] {
  return InventoryWearItems(character, next);
}

/** In place: make the appearance exactly `next`, same order, no padding or validation. */
export function replaceAppearanceExact(character: Character, next: readonly Item[]): void {
  const list = items(character);
  list.splice(0, list.length, ...next);
}

/** In place: empty a throwaway character (no mandatory-group padding). */
export function clearAppearance(character: Character): void {
  items(character).length = 0;
}

/** In place: insert at `index` (clamped), used to restore an item to its old position. */
export function insertAppearanceItem(character: Character, index: number, item: Item): void {
  const list = items(character);
  list.splice(Math.min(Math.max(index, 0), list.length), 0, item);
}

/** A real (Proxy) item copy of `item` carrying `property`; never `{...item}`. */
export function cloneItemWithProperty(item: Item, property: ItemProperties | null | undefined): Item {
  return AppearanceItem.fromAsset(item.Asset, {
    color: item.Color,
    difficulty: item.Difficulty,
    property: property ?? {},
    craft: item.Craft,
  });
}
