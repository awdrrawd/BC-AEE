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

console.log('layering hide: item slots always offered, clothing only when it hides');
