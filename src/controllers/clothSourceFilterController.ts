import {settings} from '@/core/settings';
import {t} from '@/i18n/i18n';
import {GAME_ICONS, SCE_BADGE_ICON} from '@/components/icons/iconSources';
import {ECHO_BURGER_DATAURL, SOURCE_FALLBACK_EMOJI} from '@/components/icons/clothSourceIcons';
import {VANILLA_CLOTH_ASSETS} from '@/core/vanillaClothAssets';
import {reportOnce} from '@/core/reportError';

/**
 * Source filter for the clothing grid (Cloth / Permissions mode).
 *
 * BC builds the grid, its paging, click handling and preview characters from
 * AppearanceInventoryBuild(), so filtering that one function keeps everything
 * aligned. Buttons only appear for sources that really have clothing in the
 * current group (and only when at least two sources compete), so with no mods
 * the grid is exactly BC's.
 *
 * Every source button starts plain (its clothing is shown). Pressing one greys
 * its icon, crosses it out with a diagonal line and hides that source; pressing
 * it again shows it again. Hiding every source of a group is not a valid filter, so it falls back
 * to no filter at all.
 */
export type ClothSource = 'bc' | 'echo' | 'sce';

const BUTTON_X = 1160;
const BUTTON_SIZE = 80;
/** The last (lowest) button always sits here; the rest stack above it, so a new source goes below the others. */
const BUTTON_LAST_Y = 910;
const BUTTON_PITCH = 90;
/** Top to bottom. A new mod is appended after SCE. */
const SOURCE_ORDER: readonly ClothSource[] = ['bc', 'echo', 'sce'];
/** Inset and width of the diagonal strike drawn over a hidden source's button. */
const STRIKE_INSET = 8;
const STRIKE_WIDTH = 6;
/** BC draws a button's icon this far inside the button; the greyed icon is placed the same way. */
const ICON_INSET = 2;
/** How a hidden source's icon is drawn: no colour, and faded where the browser cannot remove colour. */
const HIDDEN_ICON_FILTER = 'grayscale(100%)';
const HIDDEN_ICON_ALPHA = 0.55;
const HIDDEN_TEXT_COLOR = '#9e9e9e';
const PRESENCE_TTL_MS = 1000;

const ECHO_MOD_NAME = '服装拓展';
const SCE_MOD_NAME = 'SCE';

/**
 * Both mods add extra copies of BC's clothing groups, and those grids need the
 * same filter as the originals:
 *  - SCE "extra slots": Cloth_SCE, Socks_SCE, BodyMarkings2_SCE ... (copies of
 *    the game's items plus SCE's own pieces)
 *  - ECHO copy groups: Cloth_笨笨蛋Luzi, Cloth_笨笨笨蛋Luzi2, BodyMarkings2_Luzi,
 *    Luzi_HairAccessory3_1 ... (copies of the source group's items, ECHO's own
 *    clothes mirrored in)
 * Their item names equal the source group's, so a copy group is classified
 * through the group it copies. The source must be one of BC's own groups, else
 * the name is not treated as a copy.
 */
const COPY_GROUP_PATTERNS: readonly RegExp[] = [
  /^([A-Za-z]+?)\d*_SCE$/,
  /^([A-Za-z]+\d*)_笨+蛋Luzi\d*$/,
  /^Luzi_([A-Za-z]+\d*)_\d+$/,
  /^([A-Za-z]+?)\d*_Luzi$/,
];

interface SceGlobal {
  pieces?: {has(key: string): boolean; size: number};
  kit?: {ICON?: unknown};
}

type Counts = Record<ClothSource, number>;

const vanillaSets = new Map<string, Set<string>>();
const sourceGroups = new Map<string, string>();
/** Sources the player switched off. Empty means no filter. */
const hidden = new Set<ClothSource>();
let presence = {at: 0, sce: false, echo: false, sceReady: false, sig: ''};
let classCache = new WeakMap<Asset, ClothSource | null>();
let classCacheSig = '';
let countsCache: {ref: unknown; length: number; group: string; sig: string; counts: Counts} | null = null;
let filteredCache: {ref: unknown; length: number; hidden: string; sig: string; result: DialogInventoryItem[]} | null = null;

function modLoaded(name: string): boolean {
  try {
    return bcModSdk.getModsInfo().some(mod => mod.name === name);
  } catch (error) {
    reportOnce(`modLoaded(${name}): bcModSdk.getModsInfo() threw; treating the mod as absent`, error);
    return false;
  }
}

function sceGlobal(): SceGlobal | undefined {
  return (window as unknown as {SCE?: SceGlobal}).SCE;
}

function echoGlobalsPresent(): boolean {
  const globals = (globalThis as unknown as {__ECHO_MOD_GLOBALS__?: {CharacterTag?: unknown}}).__ECHO_MOD_GLOBALS__;
  return !!globals?.CharacterTag;
}

/** Layer 1: is the mod running at all. Re-read regularly: both mods register their assets after loading. */
function readPresence() {
  const now = Date.now();
  if (now - presence.at < PRESENCE_TTL_MS) return presence;
  const sce = modLoaded(SCE_MOD_NAME) || !!sceGlobal();
  const echo = modLoaded(ECHO_MOD_NAME) || echoGlobalsPresent();
  const sceReady = sce && (sceGlobal()?.pieces?.size ?? 0) > 0;
  presence = {at: now, sce, echo, sceReady, sig: `${sce ? 1 : 0}${echo ? 1 : 0}${sceReady ? 1 : 0}`};
  return presence;
}

/** The BC group whose items a (possibly mod-made) copy group holds; the group itself for everything else. */
function sourceGroupOf(group: string): string {
  let source = sourceGroups.get(group);
  if (source === undefined) {
    source = group;
    for (const pattern of COPY_GROUP_PATTERNS) {
      const candidate = pattern.exec(group)?.[1];
      if (candidate && VANILLA_CLOTH_ASSETS[candidate]) {
        source = candidate;
        break;
      }
    }
    sourceGroups.set(group, source);
  }
  return source;
}

function isVanilla(group: string, name: string): boolean {
  let set = vanillaSets.get(group);
  if (!set) {
    set = new Set(VANILLA_CLOTH_ASSETS[group] ?? []);
    vanillaSets.set(group, set);
  }
  return set.has(name);
}

function classify(item: DialogInventoryItem): ClothSource | null {
  const asset = item.Asset;
  if (!asset) return null;
  const current = readPresence();
  if (classCacheSig !== current.sig) {
    classCache = new WeakMap();
    classCacheSig = current.sig;
  }
  if (classCache.has(asset)) return classCache.get(asset) ?? null;

  const group = asset.Group?.Name ?? '';
  const origin = sourceGroupOf(group);
  let source: ClothSource | null = null;
  // SCE registers its pieces under the group they belong to, also when they are listed in one of its extra slots.
  if (current.sce && (sceGlobal()?.pieces?.has(`${origin}/${asset.Name}`)
    || (origin !== group && sceGlobal()?.pieces?.has(`${group}/${asset.Name}`))
    || item.Icons?.includes('SCE' as InventoryIcon))) {
    source = 'sce';
  } else if (isVanilla(origin, asset.Name)) {
    source = 'bc';
  } else if (current.echo) {
    // Not BC's, not SCE's: attributed to ECHO only while ECHO is really running.
    source = 'echo';
  }
  classCache.set(asset, source);
  return source;
}

/** Direct BC state, not the lazily updated screen snapshot: BC rebuilds menus inside click handlers. */
function inClothGridMode(): boolean {
  return CurrentScreen === 'Appearance'
    && (CharacterAppearanceMode === 'Cloth' || CharacterAppearanceMode === 'Permissions');
}

function countSources(): Counts {
  const inventory = DialogInventory ?? [];
  const group = CharacterAppearanceSelectedGroup?.Name ?? '';
  const sig = readPresence().sig;
  if (countsCache && countsCache.ref === inventory && countsCache.length === inventory.length
    && countsCache.group === group && countsCache.sig === sig) return countsCache.counts;
  const counts: Counts = {bc: 0, echo: 0, sce: 0};
  for (const item of inventory) {
    const source = classify(item);
    if (source) counts[source]++;
  }
  countsCache = {ref: inventory, length: inventory.length, group, sig, counts};
  return counts;
}

/** Sources with at least one item, in button order. Fewer than two means no point in a filter. */
function availableSources(): ClothSource[] {
  const counts = countSources();
  const current = readPresence();
  return SOURCE_ORDER.filter(source => {
    if (counts[source] <= 0) return false;
    if (source === 'sce') return current.sceReady;
    if (source === 'echo') return current.echo;
    return true;
  });
}

function barSources(): ClothSource[] | null {
  if (!inClothGridMode() || DialogFocusItem) return null;
  if (!CharacterAppearanceSelection || !CharacterAppearanceSelectedGroup) return null;
  if (!settings.clothSourceFilterBar.get()) {
    // Feature switched off while a filter was active: hand the full list back.
    clearHidden();
    return null;
  }
  const sources = availableSources();
  if (sources.length < 2) {
    // Nothing left to choose between (e.g. another group): never leave a hidden filter on.
    clearHidden();
    return null;
  }
  return sources;
}

/** The sources currently switched off, in button order. */
export function getHiddenClothSources(): ClothSource[] {
  return SOURCE_ORDER.filter(source => hidden.has(source));
}

function hiddenKey(): string {
  return getHiddenClothSources().join(',');
}

export function filterClothInventory(list: DialogInventoryItem[]): DialogInventoryItem[] {
  if (hidden.size === 0 || !settings.clothSourceFilterBar.get() || !inClothGridMode()) return list;
  const sig = readPresence().sig;
  const key = hiddenKey();
  if (filteredCache && filteredCache.ref === list && filteredCache.length === list.length
    && filteredCache.hidden === key && filteredCache.sig === sig) return filteredCache.result;
  // Clothing from a source without a button (e.g. another mod's) is never filtered out.
  const result = list.filter(item => {
    const source = classify(item);
    return source === null || !hidden.has(source);
  });
  filteredCache = {ref: list, length: list.length, hidden: key, sig, result};
  return result;
}

function rebuildGrid() {
  const character = CharacterAppearanceSelection;
  const group = CharacterAppearanceSelectedGroup;
  if (!character || !group) return;
  DialogInventoryOffset = 0;
  AppearancePreviewBuild(character, group, true);
  AppearanceMenuBuild(character, group);
}

/** Back to no filter, rebuilding the grid when it was on screen with a filter applied. */
function clearHidden() {
  if (hidden.size === 0) return;
  hidden.clear();
  filteredCache = null;
  if (inClothGridMode()) rebuildGrid();
}

/**
 * Hiding every source of the group would leave an empty grid, so that is not a
 * valid filter: it goes back to showing everything.
 */
function allSourcesHidden(sources: readonly ClothSource[]): boolean {
  return hidden.size > 0 && sources.every(source => hidden.has(source));
}

/** Switches one source off or on again; hiding the last visible source returns to no filter. */
export function toggleClothSource(source: ClothSource) {
  if (hidden.has(source)) hidden.delete(source);
  else hidden.add(source);
  filteredCache = null;
  const sources = barSources();
  if (sources && allSourcesHidden(sources)) hidden.clear();
  if (inClothGridMode()) rebuildGrid();
}

/** Back to no filter without touching BC state (used when the grid is not on screen). */
export function resetClothSourceFilter() {
  hidden.clear();
  filteredCache = null;
}

interface BarButton {
  id: ClothSource;
  x: number;
  y: number;
}

function layoutBar(): BarButton[] | null {
  const sources = barSources();
  if (!sources) return null;
  if (allSourcesHidden(sources)) clearHidden();
  // Top-down in source order; the last button is pinned at BUTTON_LAST_Y and the others stack above it.
  const last = sources.length - 1;
  return sources.map((id, index) => ({id, x: BUTTON_X, y: BUTTON_LAST_Y - (last - index) * BUTTON_PITCH}));
}

function sceIcon(): string | null {
  const icon = sceGlobal()?.kit?.ICON;
  if (typeof icon === 'string' && icon) return icon;
  return sceGlobal() ? SCE_BADGE_ICON : null;
}

function sourceIcon(id: ClothSource): string | null {
  if (id === 'bc') return GAME_ICONS.logo;
  if (id === 'echo') return ECHO_BURGER_DATAURL || null;
  return sceIcon();
}

function tooltip(id: ClothSource): string {
  return t(`cloth-source-${id}`);
}

/** A diagonal line from the button's top-left to its bottom-right corner: this source is filtered out. */
function drawStrike(x: number, y: number) {
  MainCanvas.save();
  MainCanvas.beginPath();
  MainCanvas.moveTo(x + STRIKE_INSET, y + STRIKE_INSET);
  MainCanvas.lineTo(x + BUTTON_SIZE - STRIKE_INSET, y + BUTTON_SIZE - STRIKE_INSET);
  MainCanvas.lineCap = 'round';
  MainCanvas.lineWidth = STRIKE_WIDTH;
  MainCanvas.strokeStyle = '#d32f2f';
  MainCanvas.stroke();
  MainCanvas.restore();
}

/**
 * The icon of a hidden source, without its colours. The canvas filter greys it where supported;
 * the fade alone still marks it as off in a browser without canvas filters.
 */
function drawGreyIcon(icon: string, x: number, y: number) {
  MainCanvas.save();
  MainCanvas.filter = HIDDEN_ICON_FILTER;
  MainCanvas.globalAlpha = HIDDEN_ICON_ALPHA;
  DrawImageResize(icon, x + ICON_INSET, y + ICON_INSET, BUTTON_SIZE - ICON_INSET * 2, BUTTON_SIZE - ICON_INSET * 2);
  MainCanvas.restore();
}

export function drawClothSourceFilterBar() {
  const buttons = layoutBar();
  if (!buttons) return;
  for (const button of buttons) {
    const isHidden = hidden.has(button.id);
    const icon = sourceIcon(button.id);
    // A hidden source's icon is drawn by us (greyed), so BC's own button gets none.
    DrawButton(button.x, button.y, BUTTON_SIZE, BUTTON_SIZE, '', 'White', isHidden ? '' : icon ?? '', tooltip(button.id));
    if (isHidden && icon) drawGreyIcon(icon, button.x, button.y);
    if (!icon) {
      DrawTextFit(SOURCE_FALLBACK_EMOJI[button.id as 'echo' | 'sce'] ?? button.id.toUpperCase(),
        button.x + BUTTON_SIZE / 2, button.y + BUTTON_SIZE / 2 + 2, BUTTON_SIZE - 20, isHidden ? HIDDEN_TEXT_COLOR : '#000000');
    }
    if (isHidden) drawStrike(button.x, button.y);
  }
}

export function handleClothSourceFilterClick(): boolean {
  const buttons = layoutBar();
  if (!buttons) return false;
  const hit = buttons.find(button => MouseIn(button.x, button.y, BUTTON_SIZE, BUTTON_SIZE));
  if (!hit) return false;
  toggleClothSource(hit.id);
  return true;
}

/** Whether the wheel may page the (filtered) grid. */
export function isClothGridMode(): boolean {
  return inClothGridMode();
}
