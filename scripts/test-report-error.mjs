import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// reportOnce backs every deliberately swallowed error: it must keep the full error (with stack) and
// must not flood the console when a per-frame hook keeps failing.
const code = ts.transpileModule(fs.readFileSync(new URL('../src/core/reportError.ts', import.meta.url), 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;
function load() {
  const warnings = [];
  const exports = {};
  vm.runInNewContext(code, {exports, Map, Set, Error, String, console: {warn: (...args) => warnings.push(args)}});
  return {warnings, ...exports};
}

{
  const {warnings, reportOnce} = load();
  const error = new TypeError('boom');
  reportOnce('site A', error);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][1], error, 'the original error object (and its stack) is passed through');
  assert.ok(String(warnings[0][0]).includes('site A'), 'the label identifies the call site');
  for (let i = 0; i < 1000; i++) reportOnce('site A', new TypeError('boom'));
  assert.equal(warnings.length, 1, 'an identical message is reported once');
}
{
  const {warnings, reportOnce} = load();
  for (let i = 0; i < 50; i++) reportOnce('varying', new Error(`id ${i}`));
  assert.equal(warnings.length, 3, 'a site that keeps producing new messages is capped');
  assert.ok(String(warnings[2][0]).includes('hidden'), 'the last warning says later ones are hidden');
  reportOnce('other site', new Error('x'));
  assert.equal(warnings.length, 4, 'the cap is per call site');
}
{
  const {warnings, reportOnce} = load();
  reportOnce('no error object');
  reportOnce('non-error', 'a string');
  assert.equal(warnings.length, 2);
  assert.equal(warnings[0].length, 1, 'no second argument when there is no error');
  const {resetReportedErrors} = load();
  assert.equal(typeof resetReportedErrors, 'function');
}
console.log('reportOnce: full error, once-per-message and per-site cap passed');
