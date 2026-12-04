import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const flags = {bar: true};
const mods = new Set(['SCE', '服装拓展']);
const sandbox = {
  exports: {}, console, Date, WeakMap, Set, Map,
  CurrentScreen: 'Appearance', CharacterAppearanceMode: 'Cloth', DialogFocusItem: null,
  CharacterAppearanceSelection: {}, CharacterAppearanceSelectedGroup: {Name: 'Cloth'},
  DialogInventory: [], DialogInventoryOffset: 5,
  bcModSdk: {getModsInfo: () => [...mods].map(name => ({name}))},
  AppearancePreviewBuild: () => { sandbox.rebuilt = (sandbox.rebuilt ?? 0) + 1; },
  AppearanceMenuBuild: () => {},
  window: {SCE: {pieces: new Set(['Cloth/SlimeKimono']), kit: {ICON: 'https://sce/icon-64.png?v=1'}}},
};
sandbox.globalThis = sandbox;
const stubs = {
  '@/core/settings': {settings: {clothSourceFilterBar: {get: () => flags.bar}}},
  '@/i18n/i18n': {t: key => key},
  '@/core/theme': {readUiTheme: () => ({accent: '#123456'})},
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
const bc = item('Dress1');
const sce = item('SlimeKimono');
const echo = item('一块布');
sandbox.DialogInventory = [bc, sce, echo];

// ALL leaves BC's list untouched (same reference).
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);

api.setClothSourceFilter('sce');
assert.deepEqual(api.filterClothInventory(sandbox.DialogInventory), [sce]);
assert.equal(sandbox.DialogInventoryOffset, 0, 'changing the filter returns to page 0');
assert.equal(sandbox.rebuilt, 1);
api.setClothSourceFilter('echo');
assert.deepEqual(api.filterClothInventory(sandbox.DialogInventory), [echo]);
api.setClothSourceFilter('bc');
assert.deepEqual(api.filterClothInventory(sandbox.DialogInventory), [bc]);

// Filter is inert outside the clothing grid and when the feature is off.
sandbox.CharacterAppearanceMode = '';
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);
sandbox.CharacterAppearanceMode = 'Cloth';
flags.bar = false;
assert.equal(api.filterClothInventory(sandbox.DialogInventory), sandbox.DialogInventory);
flags.bar = true;

// Copy groups made by the mods (SCE extra slots, ECHO copy groups) filter like the group they copy:
// BC's items stay BC, SCE's pieces SCE, and everything else ECHO.
sandbox.MouseIn = () => true;
function inGroup(name, items) {
  sandbox.CharacterAppearanceSelectedGroup = {Name: name};
  sandbox.DialogInventory = items;
  api.resetClothSourceFilter();
}
function filtered(source) {
  api.setClothSourceFilter(source);
  return api.filterClothInventory(sandbox.DialogInventory).map(entry => entry.Asset.Name);
}
for (const group of ['Cloth_SCE', 'Cloth_笨笨蛋Luzi', 'Cloth_笨笨笨蛋Luzi2']) {
  inGroup(group, [item('Dress1', [], group), item('SlimeKimono', [], group), item('一块布', [], group)]);
  assert.deepEqual(filtered('bc'), ['Dress1'], `${group}: BC items`);
  assert.deepEqual(filtered('sce'), ['SlimeKimono'], `${group}: SCE pieces`);
  assert.deepEqual(filtered('echo'), ['一块布'], `${group}: ECHO items`);
  assert.equal(api.handleClothSourceFilterClick(), true, `${group}: the filter bar is shown`);
}
// A slot with BC's items only (no SCE pieces for that group) has nothing to choose between.
inGroup('Socks_SCE', [item('Socks1', [], 'Socks_SCE')]);
assert.equal(api.handleClothSourceFilterClick(), false);
// Group-name variants that still copy a BC group.
inGroup('BodyMarkings2_SCE', [item('Stripes', [], 'BodyMarkings2_SCE'), item('一块布', [], 'BodyMarkings2_SCE')]);
assert.deepEqual(filtered('bc'), ['Stripes']);
inGroup('BodyMarkings2_Luzi', [item('Stripes', [], 'BodyMarkings2_Luzi'), item('一块布', [], 'BodyMarkings2_Luzi')]);
assert.deepEqual(filtered('bc'), ['Stripes']);
inGroup('Luzi_HairAccessory3_1', [item('Ribbon1', [], 'Luzi_HairAccessory3_1'), item('一块布', [], 'Luzi_HairAccessory3_1')]);
assert.deepEqual(filtered('bc'), ['Ribbon1']);
assert.deepEqual(filtered('echo'), ['一块布']);
// ECHO's own groups and look-alike names are not copies of anything: no BC bucket.
inGroup('新前发_Luzi_stack', [item('Dress1', [], '新前发_Luzi_stack')]);
assert.deepEqual(filtered('bc'), []);
inGroup('Foo_SCE', [item('Dress1', [], 'Foo_SCE')]);
assert.deepEqual(filtered('bc'), []);
api.resetClothSourceFilter();
sandbox.CharacterAppearanceSelectedGroup = {Name: 'Cloth'};
sandbox.DialogInventory = [bc, sce, echo];

// Mods that are not running never get a bucket of their own.
api.resetClothSourceFilter();
assert.equal(api.getClothSourceFilter(), 'all');
mods.delete('服装拓展');
await new Promise(resolve => setTimeout(resolve, 1100));
api.setClothSourceFilter('echo');
assert.deepEqual(api.filterClothInventory(sandbox.DialogInventory), [], 'no ECHO bucket without ECHO');
api.resetClothSourceFilter();

// Presses the buttons: only one source in the group means no bar and no click handling.
sandbox.DialogInventory = [bc];
assert.equal(api.handleClothSourceFilterClick(), false);

console.log('Cloth source filter regression checks passed.');
