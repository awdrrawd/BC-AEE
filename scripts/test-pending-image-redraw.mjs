import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(
  fs.readFileSync(new URL('../src/core/pendingImageRedraw.ts', import.meta.url), 'utf8'),
  {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}},
).outputText;

const pending = new Set();
let queued = null;
const characters = [];
const exports = {};
vm.runInContext(source, vm.createContext({
  exports,
  require: () => ({isImagePending: url => pending.has(url)}),
  Character: characters,
  requestAnimationFrame: callback => { queued = callback; return 1; },
}));
const step = () => { const run = queued; queued = null; run?.(); };
const create = () => { const c = {MustDraw: false}; characters.push(c); return c; };

const wearer = create();
exports.redrawWhenImagesLoad(wearer, ['body.png']);
assert.equal(queued, null, 'loaded images need no watcher');

pending.add('帽檐.png').add('帽尖.png');
exports.redrawWhenImagesLoad(wearer, ['帽檐.png', '帽尖.png']);
step();
assert.equal(wearer.MustDraw, false, 'nothing has loaded yet');
pending.delete('帽檐.png');
step();
assert.equal(wearer.MustDraw, true, 'each load requests a redraw');
wearer.MustDraw = false;
pending.delete('帽尖.png');
step();
assert.equal(wearer.MustDraw, true);
assert.equal(queued, null, 'the loop stops when nothing is pending');

const removed = create();
pending.add('late.png');
exports.redrawWhenImagesLoad(removed, ['late.png']);
characters.splice(characters.indexOf(removed), 1);
step();
pending.delete('late.png');
assert.equal(removed.MustDraw, false, 'deleted characters are dropped');
assert.equal(queued, null);

console.log('Pending image redraw regression checks passed.');
