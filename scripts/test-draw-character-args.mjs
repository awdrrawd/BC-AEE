import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';

// R135 turned DrawCharacter's fifth parameter into an options object; the legacy boolean form still works.
const source = fs.readFileSync(new URL('../src/util/drawCharacterArgs.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const MainCanvas = {main: true};
const module = {exports: {}};
vm.runInNewContext(js, {module, exports: module.exports, MainCanvas});
const {resolveDrawCharacterArgs: resolve} = module.exports;
const C = {};

assert.deepEqual({...resolve([C, 0, 0, 1])}, {respectHeightRatio: true, onMainCanvas: true, drawAvatar: true}, 'no option');
assert.equal(resolve([C, 0, 0, 1, true]).respectHeightRatio, true, 'legacy true');
assert.equal(resolve([C, 0, 0, 1, false]).respectHeightRatio, false, 'legacy false');
assert.equal(resolve([C, 0, 0, 1, undefined, {other: 1}]).onMainCanvas, false, 'legacy destination canvas');
assert.equal(resolve([C, 0, 0, 1, undefined, MainCanvas]).onMainCanvas, true, 'legacy main canvas');

// DialogDraw passes options without respectHeightRatio: BC defaults it to true.
assert.equal(resolve([C, 500, 0, 1, {drawZones: true, drawName: true}]).respectHeightRatio, true, 'options default to respecting height');
// AppearanceRun's closeup passes respectHeightRatio: false.
assert.equal(resolve([C, -600, -100, 4, {respectHeightRatio: false}]).respectHeightRatio, false, 'explicit false');
assert.equal(resolve([C, 0, 0, 1, {destCanvas: {other: 1}}]).onMainCanvas, false, 'options destination canvas');
assert.equal(resolve([C, 0, 0, 1, {destCanvas: MainCanvas}]).onMainCanvas, true, 'options main canvas');
assert.equal(resolve([C, 0, 0, 1, {drawAvatar: false}]).drawAvatar, false, 'name/meter-only call');
assert.equal(resolve([C, 0, 0, 1, []]).respectHeightRatio, true, 'an array is not an options object');
console.log('DrawCharacter R135 options-object and legacy argument checks passed.');
