// bundleAppearance on real BC Item Proxies: the spread snapshot must bundle exactly what BC would,
// survive a restore round trip, and leave the worn item untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

const data = new Map(), assets = new Map();
const context = vm.createContext({
  console, exports: {}, NoArchItemDataLookup: {},
  CharacterLoadSimple: () => ({Name: 'ItemBundleDummy', Appearance: []}),
  InventoryIsPermissionBlocked: () => false,
  InventoryItemArmsProbeInit: () => false,
  CommonIsFinite: Number.isFinite,
  ItemColorIsDefault: item => [].concat(item.Color).every(color => color === 'Default'),
  ServerParseColor: (_, color) => (Array.isArray(color) ? [...color] : typeof color === 'string' ? [color] : ['Default', 'Default']),
  ExtendedItemGetData: asset => data.get(asset.Name),
  AssetGet: (_, group, name) => assets.get(`${group}/${name}`),
});
vm.runInContext(read('./fixtures/bc-item-runtime.js'), context);
context.ServerAppearanceBundle = items => items.map(context.ServerBundledItemFromAppearanceItem);
context.require = () => ({});
vm.runInContext(`(function (exports, require) {\n${ts.transpileModule(read('../src/util/appearanceBundle.ts'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText}\n})(exports, require);`, context);
const {bundleAppearance} = context.exports;
const AppearanceItem = vm.runInContext('AppearanceItem', context);

const asset = {Name: 'Probe', Difficulty: 1, Extended: true, Layer: [], Group: {Name: 'ItemArms', ColorSchema: []}};
asset.Archetype = 'typed';
assets.set('ItemArms/Probe', asset);
const options = [0, 1].map(index => ({Name: `Option${index}`, OptionType: 'TypedItemOption', Property: {TypeRecord: {typed: index}}}));
for (const option of options) option.ParentData = {asset, baselineProperty: null};
// BC's own ExtendedItemGatherOptions runs on this, including its in-place pruning of unknown keys.
asset.Archetype = 'typed';
// BC's real ExtendedItemGatherOptions runs; only the item's extended data is supplied.
const typed = {asset, archetype: 'typed', name: 'typed', baselineProperty: null};
typed.options = [0, 1].map(index => ({OptionType: 'TypedItemOption', ParentData: typed, Property: {TypeRecord: {typed: index}}}));
data.set('Probe', typed);

const item = AppearanceItem.fromAsset(asset, {
  color: ['#112233', '#445566'],
  difficulty: 7,
  property: {TypeRecord: {typed: 1, unknown: 2}, LayerOverrides: [{DrawingLeft: {'': 5}}], Opacity: [0.5]},
  craft: {Name: 'Gift', MemberName: 'A', MemberNumber: 1, Description: 'd', Effects: {}, Private: true},
});
const before = plain(item);
const [entry] = plain(bundleAppearance([item]));

assert.deepEqual(plain(item), before, 'bundling must not modify the worn item');
assert.equal(entry.Group, 'ItemArms');
assert.equal(entry.Name, 'Probe');
assert.equal(entry.Difficulty, 7);
assert.deepEqual(entry.Color, before.Color);
assert.deepEqual(entry.Craft, before.Craft);
assert.deepEqual(entry.Property.TypeRecord, {typed: 1});
assert.deepEqual(entry.Property.LayerOverrides, before.Property.LayerOverrides);
// Same output as BC bundling a second real Proxy item with the same data.
const twin = AppearanceItem.fromAsset(asset, {color: before.Color, difficulty: 7, property: before.Property, craft: before.Craft});
assert.deepEqual(entry, plain(context.ServerBundledItemFromAppearanceItem(twin)));
// Restore (wardrobe wear / import) and bundle again: stable.
const restored = context.ServerBundledItemToAppearanceItem('Female3DCG', context.CommonCloneDeep(entry));
assert.deepEqual(plain(bundleAppearance([restored]))[0], entry);

console.log('BC Item Proxy bundling: complete, stable after restore, worn item untouched');
