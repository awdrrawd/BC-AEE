import {getCurrentCharacter, getCurrentItem} from '@/core/bc';
import {forceUiUpdate} from '@/core/context';
import {reportOnce} from '@/core/reportError';

interface WceOverrideSetting {
  Hide: Record<string, AssetGroupName[]>;
}

/**
 * Groups the item hides before any override: the asset's static Hide plus the
 * per-option Property.Hide that typed/modular items set. BC checks both in
 * CharacterAppearanceVisible, so both must be overridable and listed in the UI.
 */
export function defaultHide(item: Item | null): AssetGroupName[] {
  const groups = new Set<AssetGroupName>();
  if (Array.isArray(item?.Asset?.Hide)) item.Asset.Hide.forEach(group => groups.add(group));
  if (Array.isArray(item?.Property?.Hide)) item.Property.Hide.forEach(group => groups.add(group));
  return [...groups];
}

/**
 * Whether the layering-hide tool is offered for this item. Every worn Item-category (restraint) group
 * qualifies, even when it hides nothing, because that is what the tool is mainly for. Clothing only
 * qualifies when it actually hides something: those are pieces that are both clothing and restraint.
 */
export function isLayeringHideAvailable(item: Item | null): boolean {
  if (!item) return false;
  return item.Asset?.Group?.Category === 'Item' || defaultHide(item).length > 0;
}

export function getLayeringHideGroups(item: Item | null): AssetGroupName[] {
  return defaultHide(item);
}

export function getLayeringHideGroupLabel(item: Item, group: AssetGroupName): string {
  return AssetGroupGet(item.Asset.Group.Family, group)?.Description || group;
}

export function getLayeringHiddenGroups(item: Item | null): AssetGroupName[] {
  const override = item?.Property?.wceOverrideHide;
  return Array.isArray(override) ? override.filter(group => defaultHide(item).includes(group)) : defaultHide(item);
}

/**
 * The stored WCE override setting, `{Hide: {}}` when nothing is stored, or `null` when a stored value
 * exists but cannot be read. Callers must not treat `null` as "empty": the setting is shared with WCE,
 * and writing an empty default back would erase the player's overrides for every other group.
 */
function readWceOverrides(): WceOverrideSetting | null {
  const compressed = Player?.ExtensionSettings?.WCEOverrides;
  if (typeof compressed !== 'string' || !compressed) return {Hide: {}};
  try {
    const json = LZString.decompressFromUTF16(compressed);
    if (!json) throw new Error('WCEOverrides could not be decompressed');
    const parsed = JSON.parse(json) as Partial<WceOverrideSetting> | null;
    return {Hide: parsed?.Hide && typeof parsed.Hide === 'object' ? {...parsed.Hide} : {}};
  } catch (error) {
    reportOnce('WCEOverrides is stored but unreadable; leaving it untouched', error);
    return null;
  }
}

function syncPlayerFallback(item: Item) {
  const character = getCurrentCharacter();
  if (!character?.IsPlayer?.() || !Player?.ExtensionSettings) return;
  const data = readWceOverrides();
  if (!data) return; // unreadable stored setting: do not overwrite it with a partial copy
  const group = item.Asset.Group.Name;
  if (Array.isArray(item.Property?.wceOverrideHide)) data.Hide[group] = [...item.Property.wceOverrideHide];
  else delete data.Hide[group];
  Player.ExtensionSettings.WCEOverrides = LZString.compressToUTF16(JSON.stringify(data));
  ServerPlayerExtensionSettingsSync('WCEOverrides');
}

function commit(item: Item, hidden: AssetGroupName[], restoreDefault = false) {
  const defaults = defaultHide(item);
  item.Property ??= {};
  if (restoreDefault) delete item.Property.wceOverrideHide;
  else item.Property.wceOverrideHide = defaults.filter(group => hidden.includes(group));
  syncPlayerFallback(item);
  const character = getCurrentCharacter();
  if (character) CharacterRefresh(character, false, false);
  forceUiUpdate();
}

export function setLayeringGroupHidden(group: AssetGroupName, hidden: boolean) {
  const item = getCurrentItem();
  if (!item || !defaultHide(item).includes(group)) return;
  const groups = new Set(getLayeringHiddenGroups(item));
  if (hidden) groups.add(group);
  else groups.delete(group);
  commit(item, [...groups]);
}

export function resetLayeringHide() {
  const item = getCurrentItem();
  if (item) commit(item, defaultHide(item), true);
}

export function restoreWceOverrides(character: Character) {
  if (!character.IsPlayer?.() || !Array.isArray(character.Appearance)) return false;
  const data = readWceOverrides();
  if (!data) return false;
  let changed = false;
  for (const [group, hide] of Object.entries(data.Hide)) {
    const item = InventoryGet(character, group as AssetGroupName);
    if (!item || Array.isArray(item.Property?.wceOverrideHide) || !Array.isArray(hide)) continue;
    const valid = defaultHide(item).filter(name => hide.includes(name));
    item.Property ??= {};
    item.Property.wceOverrideHide = valid;
    changed = true;
  }
  return changed;
}
