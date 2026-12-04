import {t} from '@/i18n/i18n';
import {mutateState} from '@/core/store';
import {showToast} from '@/util/toast';
import {ensureLayerNameCaches} from '@/util/layerLabels';
import {applyEchoMigration, scanEchoItems, type MigrationSelection} from '@/util/echoMigration';
import type {EchoMigrationDialog} from '@/core/types';

/** Opens the Echo → BC replacement page for a character (the one being edited in the wardrobe). */
export async function openEchoMigration(character: Character | null | undefined) {
  if (!character) return;
  // Part names (袖子, 領子…) come from BC's layer-name tables, which are not loaded outside the colour screen.
  await ensureLayerNameCaches();
  const scan = scanEchoItems(character);
  if (!scan.rows.length) {
    showToast(t(scan.unmapped.length ? 'echo-migration-none-mapped' : 'echo-migration-none'));
    return;
  }
  mutateState(draft => {
    draft.echoMigration = {character, scan};
  });
}

export function closeEchoMigration() {
  mutateState(draft => {
    draft.echoMigration = null;
  });
}

export function commitEchoMigration(dialog: EchoMigrationDialog, selection: MigrationSelection) {
  try {
    const {done, failed} = applyEchoMigration(dialog.character, dialog.scan.rows, selection);
    if (done && CurrentScreen === 'ChatRoom') ChatRoomCharacterUpdate(dialog.character);
    showToast(t('echo-migration-success', {count: done}));
    if (failed.length) showToast(t('echo-migration-partial-failed', {names: failed.join('、')}), {duration: 6000});
  } catch (error) {
    console.error('[AEE] Echo migration failed:', error);
    showToast(t('echo-migration-failed', {error: String(error)}), {duration: 5000});
  } finally {
    closeEchoMigration();
  }
}
