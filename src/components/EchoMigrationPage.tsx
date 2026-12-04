import {useMemo, useState} from 'react';
import type {AeeState, EchoMigrationDialog} from '@/core/types';
import {t} from '@/i18n/i18n';
import {closeEchoMigration, commitEchoMigration} from '@/controllers/echoMigrationController';
import {groupDisplayName} from '@/controllers/importExportController';
import {Button} from '@/components/ui/Button';
import {Panel} from '@/components/ui/Panel';
import {ChevronDown, ChevronRight} from '@/components/main-panel/icons/Icons';
import {LogOut} from '@/components/wardrobe/icons/Icons';
import {CharacterPreview} from '@/components/wardrobe/CharacterPreview';
import {layerLabel, resolvedLayerLabel} from '@/util/layerLabels';
import {bundleAppearance} from '@/util/appearanceBundle';
import {
  defaultSelection, paramOffKey, previewAfterBundle,
  type MigrationParam, type MigrationRow, type MigrationSelection, type MigrationWarning,
} from '@/util/echoMigration';

// Same column template as the BCX import page so the two pages feel like one feature family.
const GRID_COLS = 'grid-cols-[25%_25%_50%]';
const WARNING_STYLE = {
  warn: 'text-amber-300',
  info: 'text-sky-300',
} as const;

export function EchoMigrationPage({state}: {state: AeeState}) {
  if (!state.echoMigration || !state.canvasRect) return null;
  return <MigrationPicker key={state.echoMigration.scan.rows.map(row => row.key).join('|')} dialog={state.echoMigration} state={state}/>;
}

function MigrationPicker({dialog, state}: {dialog: EchoMigrationDialog; state: AeeState}) {
  const {rows, unmapped} = dialog.scan;
  const [selection, setSelection] = useState<MigrationSelection>(() => defaultSelection(rows));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());

  const beforeBundle = useMemo(() => bundleAppearance(dialog.character.Appearance), [dialog.character]);
  const afterBundle = useMemo(() => {
    try {
      return previewAfterBundle(dialog.character, rows, selection);
    } catch (error) {
      console.error('[AEE] Echo migration preview failed:', error);
      return beforeBundle;
    }
  }, [beforeBundle, dialog.character, rows, selection]);

  const visible = rows;
  const selectable = visible.filter(row => !row.blocked);
  const scale = state.canvasRect!.width / 2000;
  const warnCount = rows.filter(row => row.warnings.some(warning => warning.level === 'warn')).length;

  const toggleRow = (row: MigrationRow, checked: boolean) => setSelection(current => {
    const next = new Set(current.rows);
    if (checked) {
      // Two items cannot live in the same BC slot: checking one unchecks whatever else targets it.
      for (const other of rows) if (other.key !== row.key && other.targetGroup === row.targetGroup) next.delete(other.key);
      next.add(row.key);
    } else {
      next.delete(row.key);
    }
    return {rows: next, off: current.off};
  });
  const toggleVisible = (checked: boolean) => setSelection(current => {
    const next = new Set(current.rows);
    if (!checked) {
      for (const row of selectable) next.delete(row.key);
    } else {
      const claimed = new Set(rows.filter(row => next.has(row.key)).map(row => row.targetGroup));
      for (const row of selectable) {
        if (next.has(row.key) || claimed.has(row.targetGroup)) continue;
        next.add(row.key);
        claimed.add(row.targetGroup);
      }
    }
    return {rows: next, off: current.off};
  });
  const toggleParam = (row: MigrationRow, param: MigrationParam, on: boolean) => setSelection(current => {
    const off = new Set(current.off);
    const key = paramOffKey(row.key, param.id);
    if (on) off.delete(key);
    else off.add(key);
    return {rows: current.rows, off};
  });
  const toggleExpanded = (key: string) => setExpanded(current => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const checkedVisible = selectable.filter(row => selection.rows.has(row.key)).length;
  return <div className="fixed z-1000003 pointer-events-none" style={{left: state.canvasRect!.left, top: state.canvasRect!.top, width: state.canvasRect!.width, height: state.canvasRect!.height}}>
    <Panel className="pointer-events-auto absolute inset-0 overflow-hidden rounded-none" style={{fontSize: Math.max(10, 14 * scale)}}>
      <h1 className="relative flex h-[54px] shrink-0 items-center justify-center border-b border-zinc-700 bg-zinc-950 text-xl font-bold text-(--aee-accent)">
        {t('echo-migration-page-title')}
        <div className="absolute right-2 top-1/2 -translate-y-1/2">
          <Button density="stage" className="h-11 w-15" onClick={() => closeEchoMigration()}
                  icon={<LogOut className="h-9 w-9"/>} aria-label={t('import-dialog-cancel-button')}/>
        </div>
      </h1>
      <div className={`grid h-[54px] shrink-0 ${GRID_COLS} border-b border-zinc-700 bg-zinc-900 text-[20px] font-bold text-white`}>
        <div className="flex items-center justify-center">{t('wardrobe-import-before')}</div>
        <div className="flex items-center justify-center border-l border-zinc-700">{t('echo-migration-after')}</div>
        <div className="flex items-center justify-center border-l border-zinc-700">{t('echo-migration-list-title')}</div>
      </div>
      <div className={`relative grid min-h-0 flex-1 ${GRID_COLS}`}>
        <PreviewColumn appearance={beforeBundle} wearer={dialog.character}/>
        <PreviewColumn appearance={afterBundle} wearer={dialog.character} highlight/>
        <span className="pointer-events-none absolute left-[25%] top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-(--aee-accent-55) bg-zinc-950/90 px-2 py-1 text-xl text-(--aee-accent)">➤</span>
        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden border-l border-zinc-700">
          <div className="flex shrink-0 items-center gap-2 border-b border-zinc-700 bg-zinc-900/70 px-2 py-2 text-base font-semibold text-zinc-400">
            <label className="flex w-[36px] cursor-pointer items-center justify-center" data-aee-tooltip={t('toolbar-select-all')}>
              <input type="checkbox" checked={selectable.length > 0 && checkedVisible === selectable.length}
                     disabled={!selectable.length} onChange={event => toggleVisible(event.target.checked)} className="accent-(--aee-accent)"/>
            </label>
            <span className="min-w-0 flex-1 truncate">{t('echo-migration-column-item')}</span>
            <span className="w-[120px] shrink-0 truncate text-center">{t('import-dialog-column-part')}</span>
          </div>
          <div className="aee-scroll min-h-0 flex-1 overflow-y-auto pt-1 pb-2">
            {visible.map(row => <MigrationRowView
              key={row.key} row={row} selection={selection} open={expanded.has(row.key)}
              onToggleRow={checked => toggleRow(row, checked)}
              onToggleOpen={() => toggleExpanded(row.key)}
              onToggleParam={(param, on) => toggleParam(row, param, on)}/>)}
            {unmapped.length ? <p className="mx-2 mt-2 rounded border border-zinc-700 bg-zinc-900/60 px-3 py-2 text-sm text-zinc-400">
              {t('echo-migration-unmapped', {count: unmapped.length, names: unmapped.join('、')})}
            </p> : null}
          </div>
          <div className="shrink-0 border-t border-zinc-700 bg-zinc-950 px-3 py-2 text-center text-xs text-zinc-400">
            {t('echo-migration-summary', {selected: selection.rows.size, total: rows.length, warn: warnCount})}
          </div>
        </section>
      </div>
      <footer className="flex h-[54px] shrink-0 items-center justify-center gap-3 border-t border-zinc-700 bg-zinc-950 px-3">
        <Button className="min-w-36" tone="primary" disabled={!selection.rows.size} onClick={() => commitEchoMigration(dialog, selection)}>{t('import-dialog-done-button')}</Button>
        <Button className="min-w-36" onClick={() => closeEchoMigration()}>{t('import-dialog-cancel-button')}</Button>
      </footer>
    </Panel>
  </div>;
}

function PreviewColumn({appearance, wearer, highlight = false}: {appearance: readonly ItemBundle[]; wearer: Character; highlight?: boolean}) {
  return <section className={`flex min-h-0 min-w-0 flex-col overflow-hidden border-l first:border-l-0 ${highlight ? 'border-(--aee-accent)' : 'border-zinc-700'}`}>
    <CharacterPreview appearance={appearance} wearer={wearer} className="min-h-0 min-w-0 flex-1 overflow-hidden bg-black/20 [&>canvas]:block [&>canvas]:max-h-full [&>canvas]:max-w-full [&>canvas]:object-contain"/>
  </section>;
}

function warningText(warning: MigrationWarning): string {
  return t(`echo-migration-warning-${warning.code}`, warning.vars);
}

function WarningLine({warning}: {warning: MigrationWarning}) {
  return <p className={`flex items-start gap-1.5 text-sm ${WARNING_STYLE[warning.level]}`}>
    <span aria-hidden="true">{warning.level === 'warn' ? '⚠' : 'ℹ'}</span>
    <span className="min-w-0">{warningText(warning)}</span>
  </p>;
}

function MigrationRowView({row, selection, open, onToggleRow, onToggleOpen, onToggleParam}: {
  row: MigrationRow;
  selection: MigrationSelection;
  open: boolean;
  onToggleRow: (checked: boolean) => void;
  onToggleOpen: () => void;
  onToggleParam: (param: MigrationParam, on: boolean) => void;
}) {
  const checked = selection.rows.has(row.key);
  const warnCount = row.warnings.filter(warning => warning.level === 'warn').length
    + row.params.reduce((sum, param) => sum + param.warnings.length, 0);
  const tone = row.blocked
    ? 'border-rose-500/70 bg-rose-500/10'
    : warnCount ? 'border-amber-500/70 bg-amber-500/10' : 'border-emerald-500/70 bg-emerald-500/10';
  const activeParams = row.params.filter(param => !selection.off.has(paramOffKey(row.key, param.id)) && !param.disabled).length;
  return <div className={`mx-1 mb-1 rounded border-l-2 ${tone}`}>
    <div className="flex items-center gap-2 px-2 py-2">
      <input type="checkbox" checked={checked} disabled={!!row.blocked} onChange={event => onToggleRow(event.target.checked)}
             className="w-[20px] shrink-0 accent-(--aee-accent)"/>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={onToggleOpen}
              aria-expanded={open}>
        {open ? <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400"/> : <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400"/>}
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-lg text-white">{row.echoDescription}<span className="text-zinc-500"> ➤ </span><span className="text-(--aee-accent)">{row.bcDescription}</span></strong>
          <span className="block truncate text-sm text-zinc-400">
            {t('echo-migration-param-count', {active: activeParams, total: row.params.length})}
            {row.different
              ? <span className="ml-2 text-amber-300">⚠ {t('echo-migration-warning-too-different')}</span>
              : warnCount ? <span className="ml-2 text-amber-300">⚠ {warnCount}</span> : null}
          </span>
        </span>
      </button>
      <span className="w-[120px] shrink-0 truncate text-center text-base text-zinc-300">
        {row.sourceGroup === row.targetGroup
          ? groupDisplayName(row.targetGroup)
          : <>{groupDisplayName(row.sourceGroup)} ➤ {groupDisplayName(row.targetGroup)}</>}
      </span>
    </div>
    {open ? <div className="space-y-1 border-t border-zinc-700/60 px-3 py-2 pl-[46px]">
      {row.warnings.map(warning => <WarningLine key={warning.code} warning={warning}/>)}
      <div className="divide-y divide-zinc-800/80">
        {row.params.map(param => <ParamRow key={param.id} row={row} param={param}
                                           on={!selection.off.has(paramOffKey(row.key, param.id))}
                                           disabled={param.disabled || !!row.blocked}
                                           onChange={on => onToggleParam(param, on)}/>)}
      </div>
    </div> : null}
  </div>;
}

function ParamRow({row, param, on, disabled, onChange}: {row: MigrationRow; param: MigrationParam; on: boolean; disabled: boolean; onChange: (on: boolean) => void}) {
  return <label className={`flex items-start gap-2 py-1.5 ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'}`}>
    <input type="checkbox" checked={on && !param.disabled} disabled={disabled} onChange={event => onChange(event.target.checked)}
           className="mt-1 shrink-0 accent-(--aee-accent)"/>
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-2 text-base text-zinc-100">
        {param.kind === 'part' && param.slot != null ? <ColorSwatch color={param.color}/> : null}
        <span className="min-w-0 truncate">{paramLabel(row, param)}</span>
        {param.kind === 'part' && param.hasLayerData && !param.disabled
          ? <span className="shrink-0 rounded bg-zinc-800 px-1.5 text-xs text-zinc-400">{t('echo-migration-part-layer-tag')}</span> : null}
      </span>
      {param.warnings.map(warning => <WarningLine key={warning.code} warning={warning}/>)}
    </span>
  </label>;
}

/**
 * Part names: Echo's layer name ➤ BC's layer name, shown once when they read the same (e.g. 袖子 ➤ 繡花).
 * Both sides use the same friendly names as AEE's parts list (see util/layerLabels.ts). An Echo layer whose name cannot be
 * resolved would only read as a layer code (A1, B2…), so it is left out and only the BC name is shown.
 */
function partLabel(row: MigrationRow, param: MigrationParam): string {
  if (param.slot == null) return t('echo-migration-part-other');
  if (param.disabled) return t('echo-migration-part-dropped', {n: param.slot + 1});
  const echoIndex = param.echoLayers?.[0];
  const echoLayer = echoIndex != null ? row.item.Asset.Layer[echoIndex] : undefined;
  const echoName = echoLayer ? resolvedLayerLabel(row.item.Asset, echoLayer) : null;
  const bcIndex = param.bcLayers?.[0];
  const bcLayer = bcIndex != null ? row.bcAsset?.Layer[bcIndex] : undefined;
  const bcName = bcLayer ? layerLabel(row.bcAsset as Asset, bcLayer, String(bcIndex ?? param.slot)) : t('echo-migration-part-slot', {n: param.slot + 1});
  return !echoName || echoName === bcName ? bcName : `${echoName} ➤ ${bcName}`;
}

function paramLabel(row: MigrationRow, param: MigrationParam): string {
  switch (param.kind) {
    case 'part': return partLabel(row, param);
    case 'type': return t('echo-migration-param-type', {kind: param.detail ?? ''});
    case 'props': return t('echo-migration-param-props', {keys: param.detail ?? ''});
    case 'craft': return t('echo-migration-param-craft');
    case 'lock': return t('echo-migration-param-lock');
  }
}

function ColorSwatch({color}: {color?: string}) {
  const isDefault = !color || color === 'Default';
  return <span className="inline-block h-4 w-4 shrink-0 rounded-sm border border-zinc-500 bg-[repeating-conic-gradient(#222_0%_25%,#111_0%_50%)] bg-size-[6px_6px]"
               style={isDefault ? undefined : {background: color}} data-aee-tooltip={isDefault ? t('echo-migration-color-default') : color}/>;
}
