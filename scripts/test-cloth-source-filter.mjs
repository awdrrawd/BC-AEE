import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const flags = {bar: true};
const mods = new Set(['SCE', '服装拓展']);
const drawn = {buttons: [], texts: [], strokes: [], icons: []};
const mouse = {x: 0, y: 0};
// A recording stand-in for BC's canvas: only the path calls the strike line uses.
const canvas = {
  path: null, filter: 'none', globalAlpha: 1, saved: [],
  save() { this.saved.push({filter: this.filter, globalAlpha: this.globalAlpha}); },
  restore() { Object.assign(this, this.saved.pop()); },
  beginPath() { this.path = []; },
  moveTo(x, y) { this.path.push(['move', x, y]); },
  lineTo(x, y) { this.path.push(['line', x, y]); },
  stroke() { drawn.strokes.push({path: this.path, width: this.lineWidth, color: this.strokeStyle}); },
};
const sandbox = {
  exports: {}, console, Date, WeakMap, Set, Map,
  CurrentScreen: 'Appearance', CharacterAppearanceMode: 'Cloth', DialogFocusItem: null,
  CharacterAppearanceSelection: {}, CharacterAppearanceSelectedGroup: {Name: 'Cloth'},
  DialogInventory: [], DialogInventoryOffset: 5,
  bcModSdk: {getModsInfo: () => [...mods].map(name => ({name}))},
  AppearancePreviewBuild: () => { sandbox.rebuilt = (sandbox.rebuilt ?? 0) + 1; },
  AppearanceMenuBuild: () => {},
  MainCanvas: canvas,
  DrawButton: (x, y, w, h, label, color, image, hover) => drawn.buttons.push({x, y, w, h, color, image, hover}),
  DrawTextFit: (text, x, y, width, color) => drawn.texts.push({text, x, y, color}),
  // (what the canvas was set to at the moment the picture was drawn)
  DrawImageResize: (src, x, y, w, h) => drawn.icons.push({src, x, y, w, h, filter: canvas.filter, alpha: canvas.globalAlpha}),
  MouseIn: (x, y, w, h) => mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h,
  window: {SCE: {pieces: new Set(['Cloth/SlimeKimono']), kit: {ICON: 'https://sce/icon-64.png?v=1'}}},
};
sandbox.globalThis = sandbox;
const stubs = {
  '@/core/settings': {settings: {clothSourceFilterBar: {get: () => flags.bar}}},
  '@/i18n/i18n': {t: key => key},
  '@/components/icons/iconSources': {GAME_ICONS: {logo: 'Icons/Logo.png'}, SCE_BADGE_ICON: 'Icons/Previews/SCE.png'},
  '@/components/icons/clothSourceIcons': {ECHO_BURGER_DATAURL: '', SOURCE_FALLBACK_EMOJI: {echo: 'E', sce: 'S'}},
  '@/core/vanillaClothAssets': {VANILLA_CLOTH_ASSETS: {
    Cloth: ['Dress1', 'Skirt1'], BodyMarkings: ['Stripes'], HairAccessory3: ['Ribbon1'], Socks: ['Socks1'],
  }},
};
const source = fs.readFileSync(new URL('../src/controllers/clothSourceFilterController.ts', import.meta.url), 'utf8');
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText, Object.assign(sandbox, {require: id => stubs[id]}));
const api = sandbox.exports;

const item = (name, icons = [], group = 'Cloth') => ({Asset: {Name: name, Group: {Name: group}}, Icons: icons});
// (arrays made inside the vm have another realm's prototype, so they are copied before comparing)
const names = list => Array.from(list, entry => entry.Asset.Name);
const shown = () => names(api.filterClothInventory(sandbox.DialogInventory));
const hiddenNow = () => Array.from(api.getHiddenClothSources());
const bc = item('Dress1');
const sce = item('SlimeKimono');
const echo = item('一块布');
sandbox.DialogInventory = [bc, sce, echo];

// No filter leaves BC's list untouched (same reference), and every source starts shown.
assert.deepEqual(hiddenNow(), []);
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);

// Pressing a source hides only that source and returns the grid to page 0.
api.toggleClothSource('echo');
assert.deepEqual(hiddenNow(), ['echo']);
assert.deepEqual(shown(), ['Dress1', 'SlimeKimono']);
assert.equal(sandbox.DialogInventoryOffset, 0, 'changing the filter returns to page 0');
assert.equal(sandbox.rebuilt, 1);
// Pressing it again shows it again, back to BC's own list.
api.toggleClothSource('echo');
assert.deepEqual(hiddenNow(), []);
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);
assert.equal(sandbox.rebuilt, 2);

// Two of three hidden leaves the third.
api.toggleClothSource('bc');
api.toggleClothSource('echo');
assert.deepEqual(hiddenNow(), ['bc', 'echo']);
assert.deepEqual(shown(), ['SlimeKimono']);
// Hiding the last one as well is not a valid filter: everything is shown again.
api.toggleClothSource('sce');
assert.deepEqual(hiddenNow(), [], 'all sources hidden falls back to no filter');
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);

// The filter is inert outside the clothing grid and when the feature is off.
api.toggleClothSource('echo');
sandbox.CharacterAppearanceMode = '';
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);
sandbox.CharacterAppearanceMode = 'Cloth';
assert.deepEqual(shown(), ['Dress1', 'SlimeKimono']);
flags.bar = false;
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);
// Switching the feature off while a filter is active hands the full list back.
sandbox.CharacterAppearanceSelection = {};
assert.equal(api.handleClothSourceFilterClick(), false);
assert.deepEqual(hiddenNow(), []);
flags.bar = true;
api.resetClothSourceFilter();

// Layout: top to bottom BC, ECHO, SCE, the last button always at Y 910 and the rest stacked above it.
function drawBar() {
  drawn.buttons.length = 0;
  drawn.texts.length = 0;
  drawn.strokes.length = 0;
  drawn.icons.length = 0;
  api.drawClothSourceFilterBar();
  return drawn.buttons;
}
let bar = drawBar();
assert.deepEqual(bar.map(button => button.y), [730, 820, 910], 'three sources: BC on top, SCE last at 910');
assert.deepEqual(bar.map(button => button.hover), ['cloth-source-bc', 'cloth-source-echo', 'cloth-source-sce']);
assert.deepEqual(bar.map(button => button.image), ['Icons/Logo.png', '', 'https://sce/icon-64.png?v=1']);
assert.ok(bar.every(button => button.x === 1160 && button.w === 80 && button.h === 80));
assert.ok(!drawn.texts.some(entry => entry.text === 'ALL'), 'there is no ALL button');
assert.ok(bar.every(button => button.color === 'White'), 'buttons have no coloured background');
assert.equal(drawn.icons.length, 0, 'no icon is greyed without a filter');
assert.equal(drawn.strokes.length, 0, 'nothing is crossed out without a filter');

// A hidden source is crossed out with a diagonal from its top-left to its bottom-right.
api.toggleClothSource('echo');
bar = drawBar();
assert.ok(bar.every(button => button.color === 'White'), 'the background does not change with the filter');
assert.equal(drawn.strokes.length, 1);
const [moveTo, lineTo] = drawn.strokes[0].path;
const echoButton = bar[1];
assert.ok(moveTo[1] > echoButton.x && moveTo[2] > echoButton.y, 'starts at the top-left');
assert.ok(lineTo[1] < echoButton.x + 80 && lineTo[2] < echoButton.y + 80, 'ends at the bottom-right');
assert.equal(lineTo[1] - moveTo[1], lineTo[2] - moveTo[2], 'a true diagonal');
// ECHO has no picture here, so its letter is the stand-in: grey when hidden, black otherwise.
assert.deepEqual(drawn.texts.map(entry => [entry.text, entry.color]), [['E', '#9e9e9e']]);
assert.equal(drawn.icons.length, 0, 'the visible sources keep BC\'s own icons');
assert.deepEqual(bar.map(button => button.image), ['Icons/Logo.png', '', 'https://sce/icon-64.png?v=1']);

// A hidden source with a picture: BC's button gets none, and the picture is drawn without colour, inside the button.
api.toggleClothSource('echo');
api.toggleClothSource('bc');
bar = drawBar();
assert.deepEqual(bar.map(button => button.image), ['', '', 'https://sce/icon-64.png?v=1']);
assert.equal(drawn.icons.length, 1);
const grey = drawn.icons[0];
assert.equal(grey.src, 'Icons/Logo.png');
assert.deepEqual([grey.x, grey.y, grey.w, grey.h], [bar[0].x + 2, bar[0].y + 2, 76, 76]);
assert.equal(grey.filter, 'grayscale(100%)');
assert.ok(grey.alpha < 1, 'faded as well, for browsers without canvas filters');
assert.equal(canvas.filter, 'none', 'the canvas is left as it was found');
assert.equal(canvas.globalAlpha, 1);
assert.equal(drawn.strokes.length, 1, 'and it is crossed out too');
assert.deepEqual(drawn.texts.map(entry => entry.color), ['#000000'], 'a visible source\'s letter stays black');
api.resetClothSourceFilter();

// Two sources: still stacked top-down with the last at 910.
const withoutEchoItems = [bc, sce];
sandbox.DialogInventory = withoutEchoItems;
bar = drawBar();
assert.deepEqual(bar.map(button => button.y), [820, 910]);
assert.deepEqual(bar.map(button => button.hover), ['cloth-source-bc', 'cloth-source-sce']);
sandbox.DialogInventory = [bc, sce, echo];

// Clicks hit the button under the mouse and toggle it; a click elsewhere is left to BC.
mouse.x = 1200; mouse.y = 770; // BC: 730..810
assert.equal(api.handleClothSourceFilterClick(), true);
assert.deepEqual(hiddenNow(), ['bc']);
mouse.x = 1200; mouse.y = 950; // SCE: 910..990
assert.equal(api.handleClothSourceFilterClick(), true);
assert.deepEqual(hiddenNow(), ['bc', 'sce']);
assert.deepEqual(shown(), ['一块布']);
mouse.x = 1200; mouse.y = 860; // ECHO: 820..900, the last visible source -> no filter
assert.equal(api.handleClothSourceFilterClick(), true);
assert.deepEqual(hiddenNow(), []);
mouse.x = 100; mouse.y = 100;
assert.equal(api.handleClothSourceFilterClick(), false, 'a click away from the bar is not ours');
api.resetClothSourceFilter();

// Copy groups made by the mods (SCE extra slots, ECHO copy groups) filter like the group they copy:
// BC's items stay BC, SCE's pieces SCE, and everything else ECHO.
function inGroup(name, items) {
  sandbox.CharacterAppearanceSelectedGroup = {Name: name};
  sandbox.DialogInventory = items;
  api.resetClothSourceFilter();
}
/** What is left when only `keep` is shown (everything else switched off). */
function onlyShown(keep) {
  api.resetClothSourceFilter();
  for (const source of ['bc', 'echo', 'sce']) if (source !== keep) api.toggleClothSource(source);
  return shown();
}
for (const group of ['Cloth_SCE', 'Cloth_笨笨蛋Luzi', 'Cloth_笨笨笨蛋Luzi2']) {
  inGroup(group, [item('Dress1', [], group), item('SlimeKimono', [], group), item('一块布', [], group)]);
  assert.deepEqual(onlyShown('bc'), ['Dress1'], `${group}: BC items`);
  assert.deepEqual(onlyShown('sce'), ['SlimeKimono'], `${group}: SCE pieces`);
  assert.deepEqual(onlyShown('echo'), ['一块布'], `${group}: ECHO items`);
  api.resetClothSourceFilter();
  mouse.x = 1200; mouse.y = 950;
  assert.equal(api.handleClothSourceFilterClick(), true, `${group}: the filter bar is shown`);
}
// A slot with BC's items only (no SCE pieces for that group) has nothing to choose between.
inGroup('Socks_SCE', [item('Socks1', [], 'Socks_SCE')]);
assert.equal(api.handleClothSourceFilterClick(), false);
assert.equal(drawBar().length, 0);
// Group-name variants that still copy a BC group.
inGroup('BodyMarkings2_SCE', [item('Stripes', [], 'BodyMarkings2_SCE'), item('一块布', [], 'BodyMarkings2_SCE')]);
assert.deepEqual(onlyShown('bc'), ['Stripes']);
inGroup('BodyMarkings2_Luzi', [item('Stripes', [], 'BodyMarkings2_Luzi'), item('一块布', [], 'BodyMarkings2_Luzi')]);
assert.deepEqual(onlyShown('bc'), ['Stripes']);
inGroup('Luzi_HairAccessory3_1', [item('Ribbon1', [], 'Luzi_HairAccessory3_1'), item('一块布', [], 'Luzi_HairAccessory3_1')]);
assert.deepEqual(onlyShown('bc'), ['Ribbon1']);
assert.deepEqual(onlyShown('echo'), ['一块布']);
// ECHO's own groups and look-alike names are not copies of anything: their items are ECHO's, never BC's.
for (const group of ['新前发_Luzi_stack', 'Foo_SCE']) {
  inGroup(group, [item('Dress1'), item('Dress1', [], group)]);
  assert.equal(onlyShown('bc').length, 1, `${group}: only the real BC piece is BC`);
  assert.equal(onlyShown('echo').length, 1, `${group}: the look-alike is ECHO`);
}
api.resetClothSourceFilter();
sandbox.CharacterAppearanceSelectedGroup = {Name: 'Cloth'};
sandbox.DialogInventory = [bc, sce, echo];

// Mods that are not running never get a button of their own, and their clothing is never hidden by one.
api.resetClothSourceFilter();
mods.delete('服装拓展');
await new Promise(resolve => setTimeout(resolve, 1100));
assert.deepEqual(drawBar().map(button => button.hover), ['cloth-source-bc', 'cloth-source-sce'], 'no ECHO button without ECHO');
api.toggleClothSource('bc');
assert.deepEqual(shown(), ['SlimeKimono', '一块布'], 'an unclassified piece is not filtered out');
api.resetClothSourceFilter();

// Only one source in the group means no bar and no click handling.
sandbox.DialogInventory = [bc];
mouse.x = 1200; mouse.y = 910;
assert.equal(api.handleClothSourceFilterClick(), false);

console.log('Cloth source filter regression checks passed.');
