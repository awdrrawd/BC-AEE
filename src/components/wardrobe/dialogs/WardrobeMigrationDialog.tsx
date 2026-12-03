import {Archive, ChevronDown, ChevronRight, DatabaseBackup, LogOut, Save} from '@/components/wardrobe/icons/Icons';
import {useMemo, useState} from 'react';
import {t} from '@/i18n/i18n';
import cn from '@/util/cn';
import type {WardrobeSourceId} from '@/core/types';
import {wardrobeSourceById} from '@/core/wardrobeStorage';
import {backupWardrobeSource} from '@/core/wardrobeFile';
import {
  applyWardrobeMigration,
  buildWardrobeMigrationOutfit,
  scanWardrobeMigration,
  type WardrobeMigrationMode,
  type WardrobeMigrationPart,
  type WardrobeMigrationSlot,
} from '@/core/wardrobeMigration';
import {bumpWardrobeData, getTargetCharacter, getWardrobeState, useWardrobeStore} from '@/core/wardrobeStore';
import {settings, useSetting} from '@/core/settings';
import {showToast} from '@/util/toast';
import {CharacterPreview} from '@/components/wardrobe/CharacterPreview';
import {Button} from '@/components/ui/Button';
import {Dialog} from '@/components/ui/Dialog';

const SOURCES: WardrobeSourceId[] = ['online', 'local', 'sps'];
// A selected item is either migrated or discarded; an unselected one is skipped.
type Choice = Exclude<WardrobeMigrationMode, 'skip'>;
const CHOICES: Choice[] = ['migrate', 'discard'];
const GRID = 'grid-cols-[34px_40px_76px_minmax(120px,1fr)_110px_110px_64px]';
type Target = readonly [WardrobeMigrationSlot, WardrobeMigrationPart];

function partKey(slot: number, part: WardrobeMigrationPart): string {
  return `${slot}:${part.bundleIndex}`;
}

export function WardrobeMigrationDialog({onClose}: { onClose: () => void }) {
  const {dataVersion} = useWardrobeStore();
  const [sourceId, setSourceId] = useState<WardrobeSourceId>(() => {
    const current = getWardrobeState().source;
    return current === 'sps' && !settings.wardrobeSpsEnabled.get() ? 'online' : current;
  });
  const source = wardrobeSourceById(sourceId);
  const character = getTargetCharacter();
  const slots = useMemo(() => {
    void dataVersion;
    return scanWardrobeMigration(source, character);
  }, [source, character, dataVersion]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [focusSlot, setFocusSlot] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const focused = slots.find(slot => slot.index === focusSlot) ?? slots[0] ?? null;
  const spsEnabled = useSetting(settings.wardrobeSpsEnabled);

  const isPicked = (slot: WardrobeMigrationSlot, part: WardrobeMigrationPart) => picked[partKey(slot.index, part)] ?? true;
  // Conflicts cannot be migrated, whatever an earlier choice said.
  const choiceOf = (slot: WardrobeMigrationSlot, part: WardrobeMigrationPart): Choice =>
    part.kind === 'conflict' ? 'discard' : choices[partKey(slot.index, part)] ?? 'migrate';
  const modeOf = (slot: WardrobeMigrationSlot, part: WardrobeMigrationPart): WardrobeMigrationMode =>
    isPicked(slot, part) ? choiceOf(slot, part) : 'skip';
  const allTargets: Target[] = slots.flatMap(slot => slot.parts.map(part => [slot, part] as const));
  const pickedCount = allTargets.filter(([slot, part]) => isPicked(slot, part)).length;
  const treated = (slot: WardrobeMigrationSlot) => slot.parts.filter(part => modeOf(slot, part) !== 'skip');
  const chosenParts = slots.reduce((count, slot) => count + treated(slot).length, 0);
  const chosenOutfits = slots.filter(slot => treated(slot).length).length;
  const discardedParts = slots.reduce((count, slot) =>
    count + slot.parts.filter(part => modeOf(slot, part) === 'discard').length, 0);
  const focusedAfter = focused
    ? buildWardrobeMigrationOutfit(focused, character, part => modeOf(focused, part))
    : null;

  const chooseSource = (id: WardrobeSourceId) => {
    if (id === 'sps' && !spsEnabled) return;
    wardrobeSourceById(id).reload();
    setSourceId(id);
    setPicked({});
    setChoices({});
    setExpanded(new Set());
    setFocusSlot(null);
  };
  // Picking a column or a count selects the targets too; conflicts keep "discard".
  const update = (targets: readonly Target[], select?: boolean, choice?: Choice) => {
    if (select !== undefined) setPicked(previous => {
      const next = {...previous};
      for (const [slot, part] of targets) next[partKey(slot.index, part)] = select;
      return next;
    });
    if (choice) setChoices(previous => {
      const next = {...previous};
      for (const [slot, part] of targets) if (part.kind !== 'conflict' || choice === 'discard') next[partKey(slot.index, part)] = choice;
      return next;
    });
  };
  const toggleExpanded = (index: number) => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(index)) next.delete(index); else next.add(index);
    return next;
  });

  const migrate = async (backup: boolean) => {
    const chosen = slots.flatMap(slot => {
      if (!treated(slot).length) return [];
      return [{...slot, after: buildWardrobeMigrationOutfit(slot, character, part => modeOf(slot, part))}];
    });
    if (!chosen.length) return;
    try {
      if (backup && backupWardrobeSource(source) === 0) throw new Error('Wardrobe backup was empty');
      if (!await applyWardrobeMigration(source, chosen)) throw new Error('Wardrobe persistence rejected the migration');
    } catch (error) {
      console.error('🐈‍⬛ [AEE] Failed to migrate wardrobe data', error);
      showToast(t('wardrobe-migration-failed'), {color: '#f87171'});
      setConfirming(false);
      return;
    }
    bumpWardrobeData();
    showToast(t('wardrobe-migration-complete', {n: chosen.length}));
    onClose();
  };

  return <Dialog onDismiss={onClose} className="h-240 w-490 p-6">
    <header className="mb-4 flex shrink-0 items-center gap-4">
      <div className="flex gap-2">
        {SOURCES.filter(id => id !== 'sps' || spsEnabled).map(id => <Button key={id} density="stage" className="h-12"
          selected={sourceId === id}
          onClick={() => chooseSource(id)}>{t(`wardrobe-source-${id}-short`)}</Button>)}
      </div>
      <h1 className="flex-1 text-center text-[28px] text-[#f0eee4]">{t('wardrobe-migration-title')}</h1>
      <Button density="stage" className="h-15 w-22.5" onClick={onClose} icon={<LogOut className="h-6 w-6"/>}
              aria-label={t('wardrobe-cancel')}/>
    </header>

    <div className="flex min-h-0 flex-1 gap-5">
      <MigrationPreview before={focused?.before} after={focusedAfter}/>
      <section className="flex min-h-0 flex-1 flex-col gap-2">
        <h2 className="shrink-0 text-[24px] text-white">{t('wardrobe-migration-list', {n: chosenParts})}</h2>
        <div className="aee-scroll flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl border border-white/20">
          <div className={cn('sticky top-0 z-10 grid shrink-0 items-center gap-2 border-b border-white/20 bg-zinc-950 px-4 py-2 text-center text-[25px] leading-none text-white', GRID)}>
            <span/>
            <SelectBox checked={pickedCount === allTargets.length && allTargets.length > 0}
                       indeterminate={pickedCount > 0 && pickedCount < allTargets.length}
                       label={t('wardrobe-migration-select-all')}
                       onChange={value => update(allTargets, value)}/>
            <span>{t('wardrobe-migration-column-label')}</span>
            <span className="text-left">{t('wardrobe-migration-column-name')}</span>
            {CHOICES.map(choice => <button key={choice} className="leading-none hover:text-(--aee-accent)"
              onClick={() => update(allTargets, true, choice)}>{t(`wardrobe-migration-mode-${choice}`)}</button>)}
            <span>{t('wardrobe-migration-column-total')}</span>
          </div>
          {slots.length ? <div className="flex shrink-0 flex-col gap-1 px-2 pb-2 pt-1">
            {slots.map(slot => <MigrationSlotRow key={slot.index} slot={slot}
              focused={focused?.index === slot.index} open={expanded.has(slot.index)}
              picked={part => isPicked(slot, part)} choiceOf={part => choiceOf(slot, part)}
              onFocus={() => setFocusSlot(slot.index)} onToggle={() => toggleExpanded(slot.index)}
              onUpdate={(parts, select, choice) => update(parts.map(part => [slot, part] as const), select, choice)}/>)}</div>
            : <p className="m-auto px-6 text-center text-[22px] text-zinc-500">{t('wardrobe-migration-empty')}</p>}
        </div>
      </section>
    </div>

    <Button density="stage" className="mx-auto mt-4 h-12.5 w-145 shrink-0" tone="primary"
            disabled={chosenParts === 0} onClick={() => setConfirming(true)} icon={<Save className="h-5 w-5"/>}>
      {t('wardrobe-migration-apply', {n: chosenOutfits})}
    </Button>
    {confirming ? <Confirmation discarded={discardedParts} onCancel={() => setConfirming(false)} onMigrate={migrate}/> : null}
  </Dialog>;
}

function SelectBox({checked, indeterminate = false, label, onChange}: {
  checked: boolean; indeterminate?: boolean; label: string; onChange: (value: boolean) => void;
}) {
  return <input type="checkbox" aria-label={label} title={label} checked={checked}
                ref={element => {if (element) element.indeterminate = indeterminate;}}
                onClick={event => event.stopPropagation()} onChange={event => onChange(event.target.checked)}
                className="mx-auto h-5 w-5 cursor-pointer accent-(--aee-accent)"/>;
}

function MigrationSlotRow({slot, focused, open, picked, choiceOf, onFocus, onToggle, onUpdate}: {
  slot: WardrobeMigrationSlot; focused: boolean; open: boolean;
  picked: (part: WardrobeMigrationPart) => boolean;
  choiceOf: (part: WardrobeMigrationPart) => Choice;
  onFocus: () => void; onToggle: () => void;
  onUpdate: (parts: readonly WardrobeMigrationPart[], select?: boolean, choice?: Choice) => void;
}) {
  const pickedParts = slot.parts.filter(picked).length;
  const counts = (choice: Choice) => slot.parts.filter(part => picked(part) && choiceOf(part) === choice).length;
  return <div className={cn('shrink-0 overflow-hidden rounded-lg border', focused ? 'border-(--aee-accent)' : 'border-white/8')}>
    <div className={cn('grid cursor-pointer items-center gap-2 bg-white/3 px-2 py-2 text-center', GRID)}
         role="button" tabIndex={0} onClick={onFocus}
         onKeyDown={event => (event.key === 'Enter' || event.key === ' ') && onFocus()}>
      <button className="flex items-center justify-center text-white" onClick={event => {event.stopPropagation(); onToggle();}}
              aria-label={t('wardrobe-toggle-list')}>
        {open ? <ChevronDown className="h-6 w-6"/> : <ChevronRight className="h-6 w-6"/>}
      </button>
      <SelectBox checked={pickedParts === slot.parts.length} indeterminate={pickedParts > 0 && pickedParts < slot.parts.length}
                 label={t('wardrobe-migration-select-slot')} onChange={value => {onUpdate(slot.parts, value); onFocus();}}/>
      <span className="font-mono text-[26px] leading-none text-white">#{slot.index + 1}</span>
      <span className="truncate text-left text-[27px] leading-none text-white">{slot.name.trim() || t('wardrobe-import-slot-untitled')}</span>
      {CHOICES.map(choice => <button key={choice} className={cn('text-[25px] leading-none', counts(choice) ? 'text-white' : 'text-zinc-600')}
              onClick={event => {event.stopPropagation(); onUpdate(slot.parts, true, choice); onFocus();}}>{counts(choice)}</button>)}
      <span className="text-[26px] leading-none text-white">{slot.parts.length}</span>
    </div>
    {open ? <div className="border-t border-white/10">{slot.parts.map(part => {
      const asset = AssetGet(getTargetCharacter().AssetFamily, part.group, part.name);
      return <div key={part.bundleIndex} className={cn('grid items-center gap-2 border-b border-white/5 px-2 py-2 text-center last:border-b-0', GRID, picked(part) ? '' : 'opacity-50')}>
        <span/>
        <SelectBox checked={picked(part)} label={t('wardrobe-migration-select-part')} onChange={value => onUpdate([part], value)}/>
        <span className="truncate text-[23px] text-zinc-300">{asset?.Group.Description ?? part.group}</span>
        <span className="text-left text-[25px] text-zinc-200">{asset?.Description ?? part.name}
          <small className="block break-words text-[16px] text-zinc-400">{part.fields.join(", ")}</small>
          {part.kind === 'conflict' ? <small className="block text-[16px] text-amber-300">{t('wardrobe-migration-conflict')}</small> : null}
        </span>
        {CHOICES.map(choice => <label key={choice} className="flex cursor-pointer justify-center">
          <input type="radio" name={`migration-${slot.index}-${part.bundleIndex}`}
                 disabled={choice === 'migrate' && part.kind === 'conflict'} checked={picked(part) && choiceOf(part) === choice}
                 onChange={() => onUpdate([part], true, choice)} className="h-4 w-4 accent-(--aee-accent)"/>
        </label>)}
        <span className="text-[24px] text-white">{part.layers}</span>
      </div>;
    })}</div> : null}
  </div>;
}

function MigrationPreview({before, after}: {before?: readonly ItemBundle[]; after: readonly ItemBundle[] | null}) {
  return <section className="flex w-245 shrink-0 flex-col gap-2">
    <h2 className="shrink-0 text-center text-[24px] text-white">{t('wardrobe-import-preview')}</h2>
    <div className="relative grid min-h-0 flex-1 grid-cols-2 gap-3 rounded-xl border border-white/20 p-3">
      <Preview title={t('wardrobe-migration-before')} appearance={before}/>
      <Preview title={t('wardrobe-migration-after')} appearance={after} highlight/>
      {before ? <span className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-(--aee-accent-55) bg-zinc-950/90 px-2 py-1 text-xl text-(--aee-accent)">➤</span> : null}
    </div>
  </section>;
}

function Preview({title, appearance, highlight = false}: {title: string; appearance?: readonly ItemBundle[] | null; highlight?: boolean}) {
  return <div className={cn('flex min-h-0 flex-col overflow-hidden rounded-xl border bg-black/30', highlight ? 'border-(--aee-accent)' : 'border-white/10')}>
    <div className="shrink-0 border-b border-white/10 px-2 py-1 text-center text-[20px] text-white">{title}</div>
    {appearance?.length ? <CharacterPreview appearance={appearance}
      className="min-h-0 min-w-0 flex-1 overflow-hidden [&>canvas]:block [&>canvas]:max-h-full [&>canvas]:max-w-full [&>canvas]:object-contain"/>
      : <p className="m-auto text-[20px] text-zinc-500">—</p>}
  </div>;
}

function Confirmation({discarded, onCancel, onMigrate}: {discarded: number; onCancel: () => void; onMigrate: (backup: boolean) => void}) {
  return <div className="absolute inset-0 z-10 flex items-center justify-center rounded-(--aee-panel-radius) bg-black/85 p-8">
    <div className="flex w-250 flex-col gap-5 rounded-xl border border-amber-400/50 bg-zinc-950 p-6 text-center shadow-2xl">
      <Archive className="mx-auto h-12 w-12 text-amber-300"/>
      <h2 className="text-[28px] text-amber-200">{t('wardrobe-migration-warning-title')}</h2>
      <p className="text-[22px] leading-relaxed text-zinc-200">{t('wardrobe-migration-warning')}</p>
      {discarded ? <p className="text-[22px] leading-relaxed text-amber-200">{t('wardrobe-migration-warning-discard', {n: discarded})}</p> : null}
      <div className="flex justify-center gap-3">
        <Button density="stage" className="h-12" tone="primary" onClick={() => onMigrate(true)}
                icon={<DatabaseBackup className="h-5 w-5"/>}>{t('wardrobe-migration-backup-apply')}</Button>
        <Button density="stage" className="h-12" tone="danger" onClick={() => onMigrate(false)}
                icon={<Save className="h-5 w-5"/>}>{t('wardrobe-migration-apply-only')}</Button>
        <Button density="stage" className="h-12" onClick={onCancel}>{t('wardrobe-cancel')}</Button>
      </div>
    </div>
  </div>;
}
