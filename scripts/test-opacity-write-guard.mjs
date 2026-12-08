import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// AEE must never store a non-finite number in Property.Opacity (NaN serialises to null, which BC R134's
// validator rejects on load). Values already stored by someone else are passed through untouched.
const source = ts.transpileModule(fs.readFileSync(new URL('../src/core/bc.ts', import.meta.url), 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;
const exports = {};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const context = vm.createContext({
  exports, console, Object, Array, Number, Math, JSON, Set, Map,
  ItemColorState: null, ItemColorItem: null,
  require: name => name === '@/util/math' ? {clamp}
    : name === '@/core/runtime' ? {runtime: {itemColorItem: null}}
      : name === '@/core/reportError' ? {reportOnce() {}}
        : assert.fail(`unexpected import ${name}`),
});
vm.runInContext(source, context);
const {setLayerOpacityAtIndex} = exports;
const plain = value => JSON.parse(JSON.stringify(value));
const makeItem = opacity => ({
  Asset: {Layer: [{Name: 'A', Opacity: 1}, {Name: 'B', Opacity: 1}, {Name: 'C', Opacity: 1}]},
  Property: {Opacity: opacity},
});

for (const bad of [NaN, Infinity, -Infinity, undefined, null]) {
  const item = makeItem([1, 0.5, 1]);
  setLayerOpacityAtIndex(item, 1, bad);
  assert.deepEqual(plain(item.Property.Opacity), [1, 0.5, 1], `${String(bad)} is rejected, old value kept`);
}

{
  const item = makeItem([1, 0.5, 1]);
  setLayerOpacityAtIndex(item, 1, 0);
  setLayerOpacityAtIndex(item, 2, 0.25);
  assert.deepEqual(plain(item.Property.Opacity), [1, 0, 0.25], 'finite values, including 0, are written');
  setLayerOpacityAtIndex(item, 0, 7);
  assert.equal(item.Property.Opacity[0], 1, 'still clamped to the layer limits');
}

{
  // Data already stored by another tool is not rewritten: only the edited slot changes.
  const item = makeItem([1, null, 0]);
  setLayerOpacityAtIndex(item, 0, 0.5);
  assert.deepEqual(plain(item.Property.Opacity), [0.5, null, 0]);
}

console.log('opacity write guard passed');
