import {sanitizeHeartLock, protectedGroup} from './heartLock';
import {ignoreParseError} from '@/core/reportError';
import {wearItems} from './appearanceItems';
import {isOutfit} from './isOutfit';
export function bundleAppearance(items: readonly Item[]): ItemBundle[] {
  // BC compression (checked on R135) deletes unknown TypeRecord keys in place while gathering options,
  // and saving/copying an outfit must not modify the worn item, so Property is deep-cloned.
  // The spread makes a plain object, not an Item Proxy. That is fine here because it is only
  // serialized (BC reads Asset/Color/Difficulty/Property/Craft); never put it in an appearance.
  // cloneItemWithProperty() is not used: it re-parses Color, which could change what gets saved.
  const snapshots = items.map(item => ({...item, Property: item.Property ? CommonCloneDeep(item.Property) : item.Property}));
  return CommonCloneDeep(ServerAppearanceBundle(snapshots));
}

// Every lock-related field BC stores on an item's Property (see ItemProperties "Lock properties").
export const LOCK_PROPERTY_KEYS = [
  'LockedBy', 'LockMemberNumber', 'LockMemberName', 'LockMessage',
  'Password', 'LockPickSeed', 'CombinationNumber', 'MemberNumberListKeys',
  'Hint', 'LockSet', 'RemoveItem', 'RemoveOnUnlock', 'ShowTimer',
  'EnableRandomInput', 'MemberNumberList', 'RemoveTimer',
] as const satisfies readonly (keyof ItemPropertiesMinimized)[];

/**
 * Returns a copy of the bundle entry with any padlock removed — clears the lock
 * properties and drops the "Lock" effect. Non-mutating: the original entry (which
 * may be a stored wardrobe slot) is left untouched.
 */
export function stripLock(entry: ItemBundle): ItemBundle {
  if (!entry.Property) return entry;
  const property: ItemPropertiesMinimized = {...sanitizeHeartLock(entry).Property};
  for (const key of LOCK_PROPERTY_KEYS) delete property[key];
  if (Array.isArray(property.Effect)) {
    const effect = property.Effect.filter(name => name !== 'Lock');
    if (effect.length) property.Effect = effect;
    else delete property.Effect;
  }
  return {...entry, Property: property};
}

export function bundleItem(item: Item): ItemBundle {
  return bundleAppearance([item])[0];
}

export function itemFromBundle(character: Character, entry: ItemBundle): Item | null {
  return ServerBundledItemToAppearanceItem(character.AssetFamily, CommonCloneDeep(entry));
}

export function wearBundle(character: Character, entry: ItemBundle): Item | null {
  if (protectedGroup(character, entry.Group)) return null;
  const item = itemFromBundle(character, sanitizeHeartLock(entry));
  if (!item) return null;

  CharacterAppearanceSetItem(character, item.Asset.Group.Name, null); // no asset = empty the group
  wearItems(character, item);
  return item;
}

export function encodeBundle(bundle: ItemBundle[]): string {
  return LZString.compressToBase64(JSON.stringify(bundle.map(sanitizeHeartLock)));
}

export function decodeBundles(code: string): ItemBundle[][] | null {
  const parsed = decodeBundleJson(code.trim());
  if (!Array.isArray(parsed)) return null;

  const outfits = isOutfit(parsed) ? [parsed] : parsed.filter(isOutfit);
  return outfits.length > 0 ? outfits : null;
}

function decodeBundleJson(code: string): unknown {
  const texts = [
    () => LZString.decompressFromBase64(code),
    () => new TextDecoder().decode(Uint8Array.from(atob(code), char => char.charCodeAt(0))),
  ];

  for (const text of texts) {
    try {
      const json = text();
      if (json) return JSON.parse(json) as unknown; // decompressFromBase64 returns null on garbage
    } catch (error) {
      // Not this format. Only a failed parse (SyntaxError / bad base64) is the expected answer.
      ignoreParseError('decodeBundleJson: unexpected error while sniffing the code format', error);
    }
  }
  return null;
}
