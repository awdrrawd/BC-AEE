import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// The layering-hide tool is offered for every Item-category (restraint) slot, even when it hides nothing,
// and for clothing only when it actually hides something. The Item category is decided by
// AssetGroup.Category, NOT by the "Item" name prefix: ItemScript (Script category) and AEE's own
// ItemCanvas1-3 free-draw boards (registered as Appearance) share the prefix but are not restraints.
function load(file, globals, requires) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  vm.runInNewContext(code, {exports, Set, Array, ...globals, require: name => requires[name] ?? assert.fail(`unexpected import ${name}`)});
  return exports;
}
const {isLayeringHideAvailable} = load('src/controllers/layeringHideController.ts', {}, {
  '@/core/bc': {getCurrentCharacter: () => null, getCurrentItem: () => null},
  '@/core/context': {forceUiUpdate() {}},
  '@/core/reportError': {reportOnce() {}},
});
const make = (group, category, {assetHide, propertyHide} = {}) => ({
  Asset: {Group: {Name: group, Category: category}, Hide: assetHide},
  Property: propertyHide ? {Hide: propertyHide} : {},
});

// All 28 BC Item-category slots, ItemMisc included, qualify without any hide data.
const itemSlots = ['ItemAddon', 'ItemArms', 'ItemBoots', 'ItemBreast', 'ItemButt', 'ItemDevices', 'ItemEars', 'ItemFeet',
  'ItemHands', 'ItemHead', 'ItemHood', 'ItemLegs', 'ItemMisc', 'ItemMouth', 'ItemMouth2', 'ItemMouth3', 'ItemNeck',
  'ItemNeckAccessories', 'ItemNeckRestraints', 'ItemNipples', 'ItemNipplesPiercings', 'ItemNose', 'ItemPelvis', 'ItemTorso',
  'ItemTorso2', 'ItemVulva', 'ItemVulvaPiercings', 'ItemHandheld'];
assert.equal(itemSlots.length, 28);
for (const slot of itemSlots) assert.equal(isLayeringHideAvailable(make(slot, 'Item')), true, `${slot} always offers the tool`);

// Clothing only qualifies when it hides something (asset-level or per-option Property.Hide).
assert.equal(isLayeringHideAvailable(make('Cloth', 'Appearance')), false, 'plain clothing has no tool');
assert.equal(isLayeringHideAvailable(make('Cloth', 'Appearance', {assetHide: ['Bra']})), true, 'clothing with Asset.Hide');
assert.equal(isLayeringHideAvailable(make('Cloth', 'Appearance', {propertyHide: ['Panties']})), true, 'clothing with Property.Hide');
assert.equal(isLayeringHideAvailable(make('Cloth', 'Appearance', {assetHide: []})), false, 'an empty Hide list is not a hide function');

// Same prefix, not restraints: no tool unless they really hide something.
for (const [slot, category] of [['ItemScript', 'Script'], ['ItemCanvas1', 'Appearance'], ['ItemCanvas2Mask', 'Appearance'], ['ItemCanvas3Vis', 'Appearance']]) {
  assert.equal(isLayeringHideAvailable(make(slot, category)), false, `${slot} (${category}) must not count as an item`);
}
assert.equal(isLayeringHideAvailable(null), false, 'no selected item, no tool');
assert.equal(isLayeringHideAvailable({}), false, 'malformed item does not throw');

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const toolbar = read('src/components/ToolbarSide.tsx');
assert.ok(!/getLayeringHideGroups/.test(toolbar), 'the toolbar must not gate on the group count any more');
assert.match(toolbar, /\{isLayeringHideAvailable\(state\.item\)\s*\?\s*<ToolButton title=\{t\('layering-hide-title'\)\}/, 'the toolbar button is gated by isLayeringHideAvailable');

const panel = read('src/components/main-panel/LayeringHidePanel.tsx');
assert.match(panel, /groups\.length === 0\) return <div className="[^"]*text-center[^"]*text-white[^"]*">\{t\('layering-hide-empty'\)\}/, 'the empty notice is centered, white text');
assert.ok(panel.indexOf("t('layering-hide-empty')") < panel.indexOf("t('layering-hide-reset')"), 'the notice replaces the reset button and list');

const root = new URL('../src/i18n/locales/', import.meta.url);
const locales = fs.readdirSync(root, {withFileTypes: true}).filter(entry => entry.isDirectory()).map(entry => entry.name);
assert.ok(locales.length >= 12);
for (const locale of locales) {
  const texts = JSON.parse(fs.readFileSync(new URL(`${locale}/translation.json`, root), 'utf8'));
  assert.ok(typeof texts['layering-hide-empty'] === 'string' && texts['layering-hide-empty'].trim(), `${locale} is missing layering-hide-empty`);
}
console.log(`layering hide: item slots always offered, clothing only when it hides, empty notice in ${locales.length} locales`);
