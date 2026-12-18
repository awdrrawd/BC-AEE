import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// BC-R135-COMPAT: Character.Appearance is readonly and Items are Proxies. Checks AEE's appearance helpers
// against stand-ins for BC's InventoryReplaceAppearance / InventoryWearItems / AppearanceItem.fromAsset.
const calls = [];
const context = vm.createContext({
  exports: {},
  InventoryReplaceAppearance: (character, items) => { calls.push(['replace', character, [...items]]); },
  InventoryWearItems: (character, items) => { calls.push(['wear', character, items]); return [].concat(items); },
  AppearanceItem: {fromAsset: (asset, options) => { calls.push(['fromAsset', asset, options]); return {Asset: asset, ...options, made: true}; }},
});
const source = fs.readFileSync(new URL('../src/util/appearanceItems.ts', import.meta.url), 'utf8');
vm.runInContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, context);
const api = context.exports;
const item = name => ({Asset: {Name: name, Group: {Name: name}}});

// Exact, in place: same array object, same order, no padding, no BC calls.
{
  const [a, b, c] = ['A', 'B', 'C'].map(item);
  const character = {Appearance: [a, b, c]};
  const list = character.Appearance;
  const snapshot = [...character.Appearance];
  api.replaceAppearanceExact(character, [c, a]);
  assert.equal(character.Appearance, list, 'array identity is kept');
  assert.deepEqual(character.Appearance, [c, a]);
  api.replaceAppearanceExact(character, snapshot);
  assert.equal(character.Appearance.length, 3);
  character.Appearance.forEach((entry, index) => assert.equal(entry, snapshot[index], 'same items back in the same order'));
  assert.equal(calls.length, 0, 'exact edits never go through BC helpers');
}
// The input may be the live array itself (filter() copies, but a caller could pass it directly).
{
  const [a, b] = ['A', 'B'].map(item);
  const character = {Appearance: [a, b]};
  api.replaceAppearanceExact(character, character.Appearance);
  assert.deepEqual(character.Appearance, [a, b]);
}
// Clear and positioned insert.
{
  const [a, b, c] = ['A', 'B', 'C'].map(item);
  const character = {Appearance: [a, b]};
  api.insertAppearanceItem(character, 1, c);
  assert.deepEqual(character.Appearance, [a, c, b]);
  api.insertAppearanceItem(character, 99, item('Z'));
  assert.equal(character.Appearance.at(-1).Asset.Name, 'Z', 'index is clamped to the end');
  api.insertAppearanceItem(character, -5, item('Y'));
  assert.equal(character.Appearance[0].Asset.Name, 'Y', 'index is clamped to the start');
  const list = character.Appearance;
  api.clearAppearance(character);
  assert.equal(character.Appearance, list);
  assert.equal(character.Appearance.length, 0);
}
// BC helpers are called as-is.
{
  const character = {Appearance: []};
  const a = item('A');
  api.replaceAppearance(character, [a]);
  api.wearItems(character, a);
  assert.deepEqual(calls.splice(0).map(([kind]) => kind), ['replace', 'wear']);
}
// Item copies are built by BC (Proxy), never spread; a missing property becomes {}.
{
  const asset = {Name: 'Cuffs', Group: {Name: 'ItemArms'}};
  const original = {Asset: asset, Color: ['#fff'], Difficulty: 2, Craft: {Name: 'x'}, Property: {Text: 'a'}};
  const copy = api.cloneItemWithProperty(original, {Text: 'b'});
  assert.equal(copy.made, true);
  const [, usedAsset, options] = calls.splice(0)[0];
  assert.equal(usedAsset, asset);
  assert.deepEqual(JSON.parse(JSON.stringify(options)), {color: ['#fff'], difficulty: 2, property: {Text: 'b'}, craft: {Name: 'x'}});
  api.cloneItemWithProperty(original, undefined);
  assert.equal(JSON.stringify(calls.splice(0)[0][2].property), '{}', 'undefined never reaches the Proxy item');
  api.cloneItemWithProperty(original, null);
  assert.equal(JSON.stringify(calls.splice(0)[0][2].property), '{}');
}
console.log('Appearance helpers: exact in-place edits, clamped insert, BC delegation and Proxy-safe copies passed.');
