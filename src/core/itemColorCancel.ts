// BC's colour-screen "Cancel" (ItemColorExitClick in DEFAULT mode and
// ItemColorCancelAndExit) only restores `Color` and `Property.Opacity` from the
// backup taken in ItemColorLoad.
//
// AEE edits other item properties (LayerOverrides, OverridePriority, ...) while
// the colour screen is open and has no revert path of its own for worn items.
// Restoring the whole item from the backup ourselves first keeps Cancel meaning
// "discard everything".

/** The parser BC uses for `ItemColorBackup` (typed `Item[]` upstream, but it returns the item object). */
type BackupParser = (stringified: string) => unknown;

export function restoreItemFromColorBackup(item: Item, backup: string, parse: BackupParser): void {
  const restored = parse(backup) as Partial<Item>;
  Object.assign(item, restored);
  // Object.assign never removes keys. When the item had no Property while the
  // colour screen was opened (the backup is taken before BC sanitises it), the
  // current Property still holds our edits. BC's own cancel code writes
  // `item.Property.Opacity`, so reset it to an empty object, not `undefined`.
  if (!('Property' in restored)) item.Property = {};
}
