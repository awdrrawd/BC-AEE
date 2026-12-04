import {settings} from '@/core/settings';
import {t} from '@/i18n/i18n';
import {readUiTheme} from '@/core/theme';
import {GAME_ICONS, SCE_BADGE_ICON} from '@/components/icons/iconSources';
import {ECHO_BURGER_DATAURL, SOURCE_FALLBACK_EMOJI} from '@/components/icons/clothSourceIcons';
import {VANILLA_CLOTH_ASSETS} from '@/core/vanillaClothAssets';

/**
 * Source filter for the clothing grid (Cloth / Permissions mode).
 *
 * BC builds the grid, its paging, click handling and preview characters from
 * AppearanceInventoryBuild(), so filtering that one function keeps everything
 * aligned. Buttons only appear for sources that really have clothing in the
 * current group (and only when at least two sources compete), so with no mods
 * the grid is exactly BC's.
 */
export type ClothSource = 'bc' | 'echo' | 'sce';
export type ClothSourceFilter = 'all' | ClothSource;

const BUTTON_X = 1160;
const BUTTON_SIZE = 80;
const BUTTON_BOTTOM_Y = 910;
const BUTTON_PITCH = 90;
const SOURCE_ORDER: readonly ClothSource[] = ['bc', 'echo', 'sce'];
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
let filter: ClothSourceFilter = 'all';
let presence = {at: 0, sce: false, echo: false, sceReady: false, sig: ''};
let classCache = new WeakMap<Asset, ClothSource | null>();
let classCacheSig = '';
let countsCache: {ref: unknown; length: number; group: string; sig: string; counts: Counts} | null = null;
let filteredCache: {ref: unknown; length: number; filter: ClothSourceFilter; sig: string; result: DialogInventoryItem[]} | null = null;

function modLoaded(name: string): boolean {
  try {
    return bcModSdk.getModsInfo().some(mod => mod.name === name);
  } catch {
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
    if (filter !== 'all') setClothSourceFilter('all');
    return null;
  }
  const sources = availableSources();
  if (sources.length < 2) {
    // Nothing left to choose between (e.g. another group): never leave a hidden filter on.
    if (filter !== 'all') setClothSourceFilter('all');
    return null;
  }
  return sources;
}

export function getClothSourceFilter(): ClothSourceFilter {
  return filter;
}

export function filterClothInventory(list: DialogInventoryItem[]): DialogInventoryItem[] {
  if (filter === 'all' || !settings.clothSourceFilterBar.get() || !inClothGridMode()) return list;
  const sig = readPresence().sig;
  if (filteredCache && filteredCache.ref === list && filteredCache.length === list.length
    && filteredCache.filter === filter && filteredCache.sig === sig) return filteredCache.result;
  const result = list.filter(item => classify(item) === filter);
  filteredCache = {ref: list, length: list.length, filter, sig, result};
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

export function setClothSourceFilter(next: ClothSourceFilter) {
  if (filter === next) return;
  filter = next;
  filteredCache = null;
  if (inClothGridMode()) rebuildGrid();
}

/** Back to ALL without touching BC state (used when the grid is not on screen). */
export function resetClothSourceFilter() {
  filter = 'all';
  filteredCache = null;
}

interface BarButton {
  id: ClothSourceFilter;
  x: number;
  y: number;
}

function layoutBar(): BarButton[] | null {
  const sources = barSources();
  if (!sources) return null;
  if (filter !== 'all' && !sources.includes(filter)) setClothSourceFilter('all');
  const ids: ClothSourceFilter[] = ['all', ...sources];
  // Bottom-up: ALL sits at the lowest slot, the rest stack above it with no gaps.
  return ids.map((id, index) => ({id, x: BUTTON_X, y: BUTTON_BOTTOM_Y - index * BUTTON_PITCH}));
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

function tooltip(id: ClothSourceFilter): string {
  return t(`cloth-source-${id}`);
}

export function drawClothSourceFilterBar() {
  const buttons = layoutBar();
  if (!buttons) return;
  const accent = readUiTheme().accent;
  for (const button of buttons) {
    const selected = button.id === filter;
    const color = selected ? accent : 'White';
    const icon = button.id === 'all' ? null : sourceIcon(button.id);
    DrawButton(button.x, button.y, BUTTON_SIZE, BUTTON_SIZE, '', color, icon ?? '', tooltip(button.id));
    if (button.id === 'all') {
      DrawTextFit('ALL', button.x + BUTTON_SIZE / 2, button.y + BUTTON_SIZE / 2 + 2, BUTTON_SIZE - 10, '#000000');
    } else if (!icon) {
      DrawTextFit(SOURCE_FALLBACK_EMOJI[button.id as 'echo' | 'sce'] ?? button.id.toUpperCase(),
        button.x + BUTTON_SIZE / 2, button.y + BUTTON_SIZE / 2 + 2, BUTTON_SIZE - 20, '#000000');
    }
  }
}

export function handleClothSourceFilterClick(): boolean {
  const buttons = layoutBar();
  if (!buttons) return false;
  const hit = buttons.find(button => MouseIn(button.x, button.y, BUTTON_SIZE, BUTTON_SIZE));
  if (!hit) return false;
  setClothSourceFilter(hit.id);
  return true;
}

/** Whether the wheel may page the (filtered) grid. */
export function isClothGridMode(): boolean {
  return inClothGridMode();
}
