import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Hover try-on must not wipe the extended item defaults with a dialog item's empty Property.
const runtime = {};
const defaults = () => ({TypeRecord: {a: 0}});
const context = vm.createContext({
  exports: {},
  require: id => id === '@/core/runtime' ? {runtime} : {},
  console,
  CommonCloneDeep: structuredClone,
  InventoryGet: () => null,
  CharacterAppearanceSetItem: (_character, _group, asset) => ({Asset: asset, Property: defaults()}),
  ExtendedItemInit: (_character, item) => { item.Property = {...defaults(), ...item.Property}; },
  CharacterRefresh: () => {},
});
const source = fs.readFileSync(new URL('../src/controllers/uiController.ts', import.meta.url), 'utf8');
vm.runInContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, context);

function preview(name, property) {
  let worn;
  const setItem = context.CharacterAppearanceSetItem;
  context.CharacterAppearanceSetItem = (...args) => (worn = setItem(...args));
  for (const key of Object.keys(runtime)) delete runtime[key];
  const asset = {Name: name, Group: {Name: 'ItemPelvis', Category: 'Item'}, DefaultColor: ['Default']};
  context.exports.applyHoverTryOn({Asset: asset, Property: property}, {}, true);
  context.CharacterAppearanceSetItem = setItem;
  // Objects come from two realms, so compare plain JSON copies.
  return JSON.parse(JSON.stringify(worn.Property));
}

assert.deepEqual(preview('empty', {}), {TypeRecord: {a: 0}}, 'empty Property keeps the defaults');
assert.deepEqual(preview('partial', {Text: 'x'}), {TypeRecord: {a: 0}, Text: 'x'}, 'partial Property is completed');
assert.deepEqual(preview('full', {TypeRecord: {a: 1}}), {TypeRecord: {a: 1}}, 'real data is copied');
console.log('hover try-on property: OK');
