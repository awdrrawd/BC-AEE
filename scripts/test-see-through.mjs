import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(
  fs.readFileSync(new URL('../src/hooks/seeThroughHooks.ts', import.meta.url), 'utf8'),
  {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}},
).outputText;

let hook;
let enabled = true;
const exports = {};
vm.runInContext(source, vm.createContext({
  exports,
  require: id => id === '@/modsdk'
    ? {default: {hookFunction: (_name, _priority, fn) => { hook = fn; }}}
    : {settings: {transparentNoMask: {get: () => enabled}}},
}));
exports.installSeeThroughHooks();

const mask = {Group: ['HairAccessory2']};
const hide = ['HairAccessory1'];
const asset = {Hide: hide, HideItemAttribute: [], Layer: [{Opacity: 1, Alpha: [mask], MinOpacity: 1}]};

function build(property, fail = false) {
  let during;
  const run = () => hook([{Appearance: [{Asset: asset, Property: property}]}], () => {
    during = {hide: asset.Hide.length, masks: asset.Layer[0].Alpha.length};
    if (fail) throw new Error('boom');
    return asset.Layer.map(layer => ({...layer, Asset: asset}));
  });
  const layers = fail ? assert.throws(run) : run();
  assert.equal(asset.Hide, hide, 'shared Hide is restored');
  assert.equal(asset.Layer[0].Alpha[0], mask, 'shared masks are restored');
  return {...during, layer: layers?.[0]};
}

const hidden = build({Opacity: [0]});
assert.deepEqual([hidden.hide, hidden.masks, hidden.layer.Alpha.length, hidden.layer.MinOpacity], [0, 0, 0, 0]);
assert.equal(build({Opacity: 0.5}).masks, 0, 'partial and whole-item opacity count');
for (const property of [{Opacity: [1]}, {Opacity: [null]}, {}, {Opacity: [0], LSCGLeadLined: true}]) {
  assert.equal(build(property).masks, 1, JSON.stringify(property));
}
build({Opacity: [0]}, true);
enabled = false;
assert.equal(build({Opacity: [0]}).masks, 1, 'the setting turns it off');

console.log('See-through regression checks passed.');
