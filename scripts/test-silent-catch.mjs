import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Regression checks for the "silent catch" batch: failures must be visible, and a failed read must
// never be mistaken for "no data" when that would lead to overwriting what the player has stored.
function load(file, globals = {}, requires = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  vm.runInNewContext(code, {exports, Map, Set, Error, String, Object, Array, JSON, Number, ...globals,
    require: name => requires[name] ?? assert.fail(`unexpected import ${name}`)});
  return exports;
}
function logger() {
  const warn = [];
  return {warn, console: {warn: (...args) => warn.push(args), error: (...args) => warn.push(args), info() {}}};
}
function realReportError(console) {
  return load('src/core/reportError.ts', {console});
}

// ignoreParseError: a failed parse is the expected answer; anything else is reported.
{
  const {warn, console} = logger();
  class FakeDomException extends Error { constructor(message, name) { super(message); this.name = name; } }
  const {ignoreParseError} = load('src/core/reportError.ts', {console, DOMException: FakeDomException, SyntaxError});
  ignoreParseError('sniff', new SyntaxError('Unexpected token'));
  ignoreParseError('sniff', new FakeDomException('bad base64', 'InvalidCharacterError'));
  assert.equal(warn.length, 0, 'SyntaxError and bad base64 are the expected answer and stay silent');
  ignoreParseError('sniff', new TypeError('x is undefined'));
  assert.equal(warn.length, 1, 'a TypeError from our own code is reported');
  ignoreParseError('sniff 2', new FakeDomException('quota', 'QuotaExceededError'));
  assert.equal(warn.length, 2, 'other DOMExceptions are reported too');
}

// ignoreExpected: only the named, harmless failure is silent; the real error is still reported.
{
  const {warn, console} = logger();
  const {ignoreExpected} = realReportError(console);
  const expected = ['InvalidStateError', 'NotFoundError'];
  ignoreExpected('release', Object.assign(new Error('gone'), {name: 'InvalidStateError'}), expected);
  assert.equal(warn.length, 0, 'the expected failure stays silent');
  const bug = new TypeError('Cannot read properties of undefined');
  ignoreExpected('release', bug, expected);
  assert.equal(warn.length, 1, 'a different error is reported');
  assert.equal(warn[0][1], bug, 'with the original error object (stack kept)');
  ignoreExpected('release 2', 'a string', expected);
  ignoreExpected('release 3', null, expected);
  assert.equal(warn.length, 3, 'non-Error values are reported rather than crashing the helper');
}

// readJson keeps one raw copy of an unreadable value before the default replaces it.
{
  const {warn, console} = logger();
  const data = new Map();
  const localStorage = {
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); },
  };
  const storage = load('src/core/storage.ts', {console, localStorage, globalThis: {localStorage}},
    {'@/core/reportError': realReportError(console)});
  const backupKey = `${storage.STORAGE_KEYS.corruptBackupPrefix}liko-aee-settings`;

  data.set('liko-aee-settings', '{oops');
  assert.equal(storage.readJson('liko-aee-settings', 'default'), 'default');
  assert.equal(data.get(backupKey), '{oops', 'the damaged text is kept under a backup key');
  assert.equal(data.get('liko-aee-settings'), '{oops', 'the original key itself is not touched by a read');
  assert.equal(warn.length, 1);
  assert.ok(String(warn[0][0]).includes(backupKey), 'the warning says where the copy is');

  // The first copy wins: a later, different damaged value does not push it out.
  data.set('liko-aee-settings', '{second');
  storage.readJson('liko-aee-settings', 'default');
  assert.equal(data.get(backupKey), '{oops', 'the first backup is kept');

  // A valid JSON value of the wrong shape is backed up as well.
  data.set('shape', '[1,2]');
  assert.deepEqual(storage.readJson('shape', {}, value => !Array.isArray(value)), {});
  assert.equal(data.get(`${storage.STORAGE_KEYS.corruptBackupPrefix}shape`), '[1,2]');

  // A valid value is never backed up; an oversized damaged value is not copied.
  data.set('fine', '{"a":1}');
  assert.deepEqual(storage.readJson('fine', {}), {a: 1});
  assert.equal(data.has(`${storage.STORAGE_KEYS.corruptBackupPrefix}fine`), false);
  data.set('huge', '{' + 'x'.repeat(250_000));
  storage.readJson('huge', 'default');
  assert.equal(data.has(`${storage.STORAGE_KEYS.corruptBackupPrefix}huge`), false, 'the size cap protects the quota');
}

// layeringHideController: an unreadable stored WCEOverrides must never be overwritten with a partial copy.
{
  const {warn, console} = logger();
  const synced = [];
  const player = {IsPlayer: () => true, ExtensionSettings: {}};
  const item = {Asset: {Hide: ['HairFront'], Group: {Name: 'Cloth', Family: 'Female3DCG'}}, Property: {}};
  const controller = load('src/controllers/layeringHideController.ts', {
    Player: player,
    LZString: {
      compressToUTF16: text => `Z${text}`,
      decompressFromUTF16: text => text.startsWith('Z') ? text.slice(1) : null,
    },
    InventoryGet: () => item,
    AssetGroupGet: () => ({Description: 'x'}),
    CharacterRefresh() {},
    ServerPlayerExtensionSettingsSync: key => synced.push(key),
    console,
  }, {
    '@/core/bc': {getCurrentCharacter: () => player, getCurrentItem: () => item},
    '@/core/context': {forceUiUpdate() {}},
    '@/core/reportError': realReportError(console),
  });

  const stored = () => JSON.parse(player.ExtensionSettings.WCEOverrides.slice(1));

  // Nothing stored: the first write creates the setting.
  controller.setLayeringGroupHidden('HairFront', true);
  assert.deepEqual(stored(), {Hide: {Cloth: ['HairFront']}});
  assert.deepEqual(synced, ['WCEOverrides']);

  // A readable value keeps the other groups' overrides.
  player.ExtensionSettings.WCEOverrides = `Z${JSON.stringify({Hide: {Hat: ['HairBack']}})}`;
  controller.setLayeringGroupHidden('HairFront', true);
  assert.deepEqual(stored(), {Hide: {Hat: ['HairBack'], Cloth: ['HairFront']}});

  // Stored but unreadable (cannot decompress, or not JSON): leave it exactly as it is.
  for (const broken of ['garbage', 'Z{not json']) {
    player.ExtensionSettings.WCEOverrides = broken;
    synced.length = 0;
    warn.length = 0;
    delete item.Property.wceOverrideHide;
    controller.setLayeringGroupHidden('HairFront', true);
    assert.equal(player.ExtensionSettings.WCEOverrides, broken, `unreadable ${JSON.stringify(broken)} is not overwritten`);
    assert.deepEqual(synced, [], 'and nothing is synced to the server');
    assert.equal(JSON.stringify(item.Property.wceOverrideHide), '["HairFront"]', 'the in-session override still applies');
    assert.ok(warn.length >= 1, 'and the failure is reported');
    assert.equal(controller.restoreWceOverrides(player), false, 'restore does not act on an unreadable setting');
  }
}
console.log('Silent catch: expected-error filtering, parse sniffing, corrupt-value backup and WCE overrides preservation passed');
