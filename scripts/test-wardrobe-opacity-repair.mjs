import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const compile = path => ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const plain = value => JSON.parse(JSON.stringify(value));
const core = {};
vm.runInNewContext(compile('src/core/wardrobeOpacityRepair.ts'), {exports: core, structuredClone, Number, Math, Array, Object});

const locked = Array.from({length: 4}, () => ({Opacity: 1, MinOpacity: 1, MaxOpacity: 1}));
const lookup = (group, name) => name === 'Locked' ? locked
  : name === 'Bunny' ? [{Opacity: 0.4}, {Opacity: 0}, {Opacity: 0.7}] : undefined;

// ---- core: exactly the reported shapes
{
  const outfit = [
    {Group: 'SuitLower', Name: 'Locked', Property: {Opacity: [0, 0, null, 0], Other: 1}},
    {Group: 'Cloth', Name: 'Bunny', Property: {Opacity: [null, NaN, undefined]}},
    {Group: 'Hat', Name: 'Unknown', Property: {Opacity: [null, 0.5]}},
    {Group: 'Bra', Name: 'Clean', Property: {Opacity: [0, 0.3]}},
    {Group: 'Panties', Name: 'Scalar', Property: {Opacity: null, Keep: true}},
    {Group: 'Gloves', Name: 'NoProp'},
  ];
  const before = structuredClone(outfit);
  const {outfit: fixed, count} = core.repairOutfitOpacity(outfit, lookup);
  assert.equal(count, 4);
  assert.deepEqual(outfit, before, 'input is not mutated');
  assert.deepEqual(plain(fixed[0].Property), {Opacity: [0, 0, 1, 0], Other: 1}, 'deliberate 0 kept, null -> layer default');
  assert.deepEqual(plain(fixed[1].Property.Opacity), [0.4, 0, 0.7], 'non-1 layer defaults are respected');
  assert.deepEqual(plain(fixed[2].Property.Opacity), [1, 0.5], 'unknown asset falls back to 1');
  assert.equal(fixed[3], outfit[3], 'clean entries are returned untouched');
  assert.deepEqual(plain(fixed[4].Property), {Keep: true}, 'null scalar is dropped (layer defaults)');
  assert.equal(fixed[5], outfit[5]);
  assert.equal(JSON.stringify(fixed).includes('null'), false);
  const sparse = [{Group: 'Hat', Name: 'Locked', Property: {Opacity: [1, , 1]}}]; // hole -> null after JSON
  assert.equal(core.repairOutfitOpacity(sparse, lookup).count, 1, 'sparse holes are detected');
}

// ---- controller
async function run(mode) {
  const events = [];
  const bad = () => [{Group: 'SuitLower', Name: 'Locked', Property: {Opacity: [0, 0, null, 0]}}];
  let outfit = mode === 'clean' ? [{Group: 'Bra', Name: 'Clean'}] : bad();
  const original = structuredClone(outfit);
  let valid = true;
  const source = {id: 'local', size: () => 1, outfitAt: () => outfit, nameAt: () => '', isReady: () => true,
    writeSlot: (_, next) => { events.push('write'); outfit = next; },
    persist: async () => { events.push('persist'); if (mode === 'save-throw') throw Error('save'); return mode !== 'save-false'; }};
  const modules = {
    '@/core/wardrobeStorage': {activeWardrobeSource: () => source},
    '@/core/wardrobeMutation': {wardrobeIdentity: () => () => valid, wardrobeMutation: async (_, work) => work()},
    '@/core/wardrobeFile': {backupWardrobeSource: () => { events.push('backup'); return 1; }},
    '@/core/wardrobeStore': {bumpWardrobeData() {}},
    '@/core/sps': {}, '@/core/spsMaintenance': {}, '@/core/wardrobeDrawingMigration': {},
    '@/core/wardrobeOpacityRepair': core,
    '@/components/mask-system/freeDraw/spsDrawing': {},
    '@/core/prompts': {askConfirm: async () => { if (mode === 'account') valid = false; if (mode === 'edit') outfit = [{Group: 'Cloth', Name: 'New'}]; return mode !== 'cancel'; }},
    '@/util/toast': {showToast: key => events.push(key)},
    '@/i18n/i18n': {t: key => key},
  };
  const exports = {};
  vm.runInNewContext(compile('src/controllers/wardrobeMaintenanceController.ts'), {exports, require: key => modules[key],
    Player: {AssetFamily: 'Female3DCG'}, AssetGet: (_, __, name) => ({Layer: name === 'Locked' ? locked : undefined}),
    console: {warn() {}}, Blob, atob, Uint8Array});
  await exports.repairWardrobeOpacity();
  return {events, outfit, original};
}
let r = await run('success');
assert.deepEqual(r.events, ['backup', 'write', 'persist', 'wardrobe-opacity-done'], 'backup comes before the write');
assert.deepEqual(plain(r.outfit[0].Property.Opacity), [0, 0, 1, 0]);
r = await run('clean'); assert.deepEqual(r.events, ['wardrobe-opacity-none']);
r = await run('cancel'); assert.equal(r.events.length, 0);
for (const mode of ['save-false', 'save-throw']) {
  r = await run(mode);
  assert.deepEqual(r.outfit, r.original, `${mode}: rolled back`);
  assert.ok(!r.events.includes('wardrobe-opacity-done'));
}
r = await run('account'); assert.ok(!r.events.includes('write') && !r.events.includes('backup'));
r = await run('edit'); assert.ok(!r.events.includes('write'));
assert.equal(r.outfit[0].Name, 'New', 'a wardrobe edited while the dialog was open is not overwritten');
console.log('Wardrobe opacity repair: shapes, defaults, backup ordering, rollback and stale checks passed');
