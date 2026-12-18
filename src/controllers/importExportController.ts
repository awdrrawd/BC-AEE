import {sanitizeHeartLock, protectedGroup, preserveHeartLocks} from '@/util/heartLock';
import {t} from '@/i18n/i18n';
import {mutateState} from '@/core/store';
import {askText} from '@/core/prompts';
import {reportOnce} from '@/core/reportError';
import {bundleAppearance, bundleItem, decodeBundles, encodeBundle, itemFromBundle, stripLock, wearBundle} from '@/util/appearanceBundle';
import {showToast} from '@/util/toast';
import type {ImportCategoryKey, ImportDiff, ImportDiffDialog} from '@/core/types';
import {replaceAppearance} from '@/util/appearanceItems';

export function exportBcxAppearance(character: Character | null | undefined) {
  try {
    const bundle = bundleAppearance(character?.Appearance ?? []);
    if (!bundle.length) {
      showToast(t('export-controller-no-appearance-data-alert'));
      return;
    }

    const code = encodeBundle(bundle);
    navigator.clipboard.writeText(code)
      .then(() => showToast(t('export-controller-export-success-message', {count: bundle.length})))
      .catch(() => void askText(t('export-controller-copy-fallback-prompt'), code));
  } catch (error) {
    console.error('[AEE] Export failed:', error);
    showToast(t('export-controller-export-failed-alert', {error: String(error)}), {duration: 5000});
  }
}

export async function importBcxAppearanceWithCategory(character: Character) {
  let clipboardText: string;
  try {
    clipboardText = (await navigator.clipboard.readText()).trim();
  } catch (error) {
    console.error('[AEE] Cannot read clipboard:', error);
    await promptManualImport(character);
    return;
  }
  if (!clipboardText) {
    await promptManualImport(character);
    return;
  }
  await importBcxFromText(character, clipboardText);
}

async function promptManualImport(character: Character) {
  const text = (await askText(t('import-controller-manual-paste-prompt')) ?? '').trim();
  if (text) await importBcxFromText(character, text);
}

export async function importBcxFromText(character: Character, rawText: string) {
  const clipboardText = (rawText ?? '').trim();
  if (!clipboardText) {
    showToast(t('import-controller-empty-clipboard-alert'));
    return;
  }

  const appearance = decodeBundles(clipboardText)?.[0];
  if (appearance) {
    const diffs = buildDiffList(character, appearance);
    if (!diffs.length) {
      showToast(t('import-controller-no-diff-alert'));
      return;
    }
    const originalAppearance = CharacterAppearanceStringify(character);
    mutateState(draft => {
      draft.importDialog = {character, diffs, originalAppearance, originalBundle: bundleAppearance(character.Appearance)};
    });
    return;
  }

  const beforePaste = CharacterAppearanceStringify(character);
  try {
    preserveHeartLocks(character, () => {
      CharacterAppearancePaste(character, clipboardText, false);
      replaceAppearance(character, bundleAppearance(character.Appearance).map(sanitizeHeartLock)
        .map(entry => itemFromBundle(character, entry)).filter((item): item is Item => item !== null));
    });
    if (CharacterAppearanceStringify(character) !== beforePaste) return;
  } catch (error) {
    // The player still gets the parse-error toast below, but an AEE bug must not look like bad input.
    reportOnce('importBcxFromText: pasting the appearance threw', error);
  }
  showToast(t('import-controller-cannot-parse-clipboard-alert'));
}

const FULL_REPLACE_CATEGORIES: ReadonlySet<ImportCategoryKey> = new Set<ImportCategoryKey>([
  'clothes', 'cosplay', 'body', 'restraints',
]);

export function categorizeGroup(groupName: AssetGroupName): ImportCategoryKey {
  const group = AssetGroupGet('Female3DCG', groupName);
  if (!group) return 'other';
  if (group.Category === 'Item') return group.BodyCosplay ? 'other' : 'restraints';
  if (group.Category !== 'Appearance') return 'other';
  if (!group.Clothing) return 'body';
  if (!group.AllowNone) return 'other';
  return group.BodyCosplay ? 'cosplay' : 'clothes';
}

export function groupDisplayName(groupName: AssetGroupName): string {
  return AssetGroupGet('Female3DCG', groupName)?.Description || groupName;
}

function describeItem(item: Item | null): string {
  if (!item) return t('import-dialog-empty-slot');
  const craftName = item.Craft?.Name?.trim();
  return craftName ? `${craftName} (${item.Asset.Description})` : item.Asset.Description;
}

export function buildDiffList(character: Character, bundle: ItemBundle[]): ImportDiff[] {
  const diffs: ImportDiff[] = [];
  const appearance = character.Appearance;
  const bundleGroups = new Set<AssetGroupName>();

  for (const rawEntry of bundle) {
    const entry = sanitizeHeartLock(rawEntry);
    if (protectedGroup(character, entry.Group)) continue;
    const incoming = itemFromBundle(character, entry);
    if (!incoming) continue;

    const groupName = incoming.Asset.Group.Name;
    bundleGroups.add(groupName);

    const worn = InventoryGet(character, groupName);
    const target = bundleItem(incoming);
    if (worn && JSON.stringify(bundleItem(worn)) === JSON.stringify(target)) continue;

    diffs.push({
      group: groupName,
      category: categorizeGroup(groupName),
      changeType: worn ? 'modify' : 'add',
      entry: target,
      fromText: describeItem(worn),
      toText: describeItem(incoming),
    });
  }

  for (const item of appearance) {
    const group = item.Asset.Group;
    if (protectedGroup(character, group.Name)) continue;
    if (bundleGroups.has(group.Name)) continue;
    if (!group.AllowNone) continue; // a mandatory slot can't be emptied
    const category = categorizeGroup(group.Name);
    if (!FULL_REPLACE_CATEGORIES.has(category)) continue;

    diffs.push({
      group: group.Name,
      category,
      changeType: 'remove',
      entry: null, // nothing to wear: this slot is being emptied
      fromText: describeItem(item),
      toText: t('import-dialog-empty-slot'),
    });
  }

  return diffs;
}

export function applyImportPreview(
  dialog: ImportDiffDialog,
  selectedGroups: ReadonlySet<AssetGroupName>,
  applyLock = false,
) {
  const {character, diffs, originalAppearance} = dialog;

  preserveHeartLocks(character, () => CharacterAppearanceRestore(character, originalAppearance));
  for (const diff of diffs) {
    if (!selectedGroups.has(diff.group) || protectedGroup(character, diff.group)) continue;
    // "Apply locks" off → wear the incoming item without its padlock.
    if (diff.entry) wearBundle(character, applyLock ? diff.entry : stripLock(diff.entry));
    else InventoryRemove(character, diff.group, false);
  }
  CharacterRefresh(character, false);
}

export function commitImport(
  dialog: ImportDiffDialog,
  selectedGroups: ReadonlySet<AssetGroupName>,
  applyLock = false,
) {
  try {
    applyImportPreview(dialog, selectedGroups, applyLock);
    const count = dialog.diffs.filter(diff => selectedGroups.has(diff.group)).length;
    if (CurrentScreen === 'ChatRoom') ChatRoomCharacterUpdate(dialog.character);
    showToast(t('import-controller-import-success-message', {count}));
  } catch (error) {
    console.error('[AEE] Import failed:', error);
    showToast(t('import-controller-import-failed-alert', {error: String(error)}), {duration: 5000});
  } finally {
    closeImportDialog();
  }
}

export function cancelImport(dialog: ImportDiffDialog) {
  try {
    // CharacterAppearanceRestore is normally enough, but it can leave groups
    // introduced by the live preview behind on some game versions. Rebuild
    // from the independent deep bundle captured before previewing so Cancel
    // is an exact rollback rather than merely closing the picker.
    preserveHeartLocks(dialog.character, () => CharacterAppearanceRestore(dialog.character, dialog.originalAppearance));
    const originalItems = dialog.originalBundle
      .map(entry => itemFromBundle(dialog.character, entry))
      .filter((item): item is Item => item !== null);
    preserveHeartLocks(dialog.character, () => { replaceAppearance(dialog.character, originalItems); });
    CharacterRefresh(dialog.character, false);
  } catch (error) {
    console.error('[AEE] Failed to cancel appearance import:', error);
    // Keep the native snapshot as a final fallback if bundle reconstruction
    // failed partway through.
    preserveHeartLocks(dialog.character, () => CharacterAppearanceRestore(dialog.character, dialog.originalAppearance));
    CharacterRefresh(dialog.character, false);
  } finally {
    closeImportDialog();
  }
}

export function closeImportDialog() {
  mutateState(draft => {
    draft.importDialog = null;
  });
}
