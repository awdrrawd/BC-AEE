import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const load = (file, extra = {}) => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText, {exports, ...extra});
  return exports;
};

const map = load('src/core/echoBcMap.ts');
assert.equal(map.ECHO_BC_MAP.length, 130);
const names = new Set(map.ECHO_BC_MAP.map(entry => entry.e));
assert.equal(names.size, 130, 'Echo names are unique keys');
const realSuspender = map.findEchoBcEntry('裤子1');
assert.deepEqual([realSuspender.bg, realSuspender.bn, realSuspender.c[0], realSuspender.c[1]], ['ClothLower', 'SuspenderPants', 16, 16]);
assert.equal(map.findEchoBcEntry('不存在'), undefined);

// Fake game: Echo asset 裤子1 (3 layers, 2 colour slots) and BC SuspenderPants (3 layers); worn in an Echo copy group.
const mkLayers = specs => specs.map(([Name, extra]) => ({Name, AllowColorize: true, CopyLayerColor: null, HideColoring: false, ...extra}));
const echoLayers = mkLayers([['A1'], ['A2'], ['B', {CopyLayerColor: 'A2'}]]);
const bcLayers = mkLayers([['Straps'], ['Pants'], ['Shadow', {CopyLayerColor: 'Pants'}]]);
const echoAsset = {Name: '裤子1', Description: '吊帶褲', Group: {Name: 'ClothLower_笨笨蛋Luzi'}, Layer: echoLayers};
const bcAsset = {Name: 'SuspenderPants', Description: 'Suspender Pants', Group: {Name: 'ClothLower'}, Layer: bcLayers};
const suspender = {e: '裤子1', g: ['ClothLower'], bg: 'ClothLower', bn: 'SuspenderPants', en: 'Suspender Pants', w: 0, cl: 1,
  c: [2, 2, 'same'], o: [['A1', 'Straps'], ['A2', 'Pants']], x: [null, null, 'none'], r: 'R100'};
const mapWith = entry => ({ECHO_BC_MAP: [entry], findEchoBcEntry: name => name === entry.e ? entry : undefined});
const real = map.ECHO_BC_MAP.filter(entry => entry.w).length;
assert.ok(real > 0, 'some BC-adjusted entries exist');

const plain = value => JSON.parse(JSON.stringify(value));
const colors = ['#111111', '#222222'];
const echoItem = {Asset: echoAsset, Color: colors, Property: {
  Opacity: [1, 0.5, 0.5], LayerTranslationX: {A2: 10, B: 10}, TypeRecord: {a: 1}, Texts: 'x', LockedBy: 'MetalPadlock', Effect: ['Lock'],
}, Craft: {Name: 'mine'}};
const character = {AssetFamily: 'Female3DCG', Appearance: [echoItem]};
const entryOf = item => ({Group: item.Asset.Group.Name, Name: item.Asset.Name, Color: item.Color, Property: structuredClone(item.Property), Craft: item.Craft});
const copied = [];
const build = (entry, getBc = () => bcAsset) => load('src/util/echoMigration.ts', {
  AssetGet: (_family, group, name) => group === entry.bg && name === entry.bn ? getBc() : null,
  AssetGroupGet: (_family, name) => ({Description: name}),
  InventoryGet: () => null,
  require: id => {
    if (id.endsWith('echoBcMap')) return mapWith(entry);
    if (id.endsWith('appearanceBundle')) return {
      bundleAppearance: items => items.map(entryOf), bundleItem: entryOf, itemFromBundle: () => ({}), wearBundle: () => ({}),
      LOCK_PROPERTY_KEYS: ['LockedBy', 'LockMemberNumber'],
    };
    if (id.endsWith('copyAppearance')) return {copyAppearanceToGroup: (_c, bundle, _s, target, match) => {
      copied.push(target.Layer.map((layer, index) => match(layer, index)));
      return {...structuredClone(bundle), Group: target.Group.Name, Name: target.Name};
    }};
    if (id.endsWith('heartLock')) return {protectedGroup: () => false};
    throw new Error(`unexpected require ${id}`);
  },
});
const api = build(suspender);

const scan = api.scanEchoItems(character);
assert.equal(scan.rows.length, 1);
const row = scan.rows[0];
assert.equal(row.targetGroup, 'ClothLower');
assert.equal(row.different, false);
assert.equal(row.defaultOn, true);
assert.ok(row.warnings.some(warning => warning.code === 'group-move'), 'copy group → BC group is flagged');
assert.deepEqual(plain(row.params.map(param => param.id)), ['part:0', 'part:1', 'type', 'props', 'lock', 'craft']);
const [strap, pants] = row.params;
assert.deepEqual(plain([strap.echoLayers, strap.bcLayers, strap.hasLayerData]), [[0], [0], false]);
assert.deepEqual(plain([pants.echoLayers, pants.bcLayers, pants.hasLayerData]), [[1, 2], [1, 2], true], 'copy-colour layers follow their slot');

const all = api.defaultSelection(scan.rows);
const full = api.buildReplacementEntry(character, row, all.off);
assert.deepEqual([full.Group, full.Name], ['ClothLower', 'SuspenderPants']);
assert.deepEqual(plain(full.Color), colors);
assert.equal(full.Property.LockedBy, 'MetalPadlock');
assert.equal(full.Craft.Name, 'mine');
assert.deepEqual(plain(copied.at(-1)), [-1, 1, 2], 'only parts with layer data are paired, by order inside the part');

// Switching a part off drops its colour AND its layer adjustments.
const off = new Set([api.paramOffKey(row.key, 'part:1'), api.paramOffKey(row.key, 'lock'), api.paramOffKey(row.key, 'craft')]);
copied.length = 0;
const partial = api.buildReplacementEntry(character, row, off);
assert.equal(partial.Color[1], 'Default');
assert.equal(partial.Color[0], colors[0]);
assert.equal(copied.length, 0, 'no layer copy when no enabled part has layer data');
assert.equal(partial.Property.LockedBy, undefined);
assert.equal(partial.Craft, undefined);
assert.equal(partial.Property.Texts, 'x');
assert.deepEqual(echoItem.Property.Opacity, [1, 0.5, 0.5], 'worn item is never mutated');

// The preview swaps the source and target slots without touching the character.
const after = api.previewAfterBundle(character, scan.rows, all);
assert.deepEqual(plain(after.map(entry => `${entry.Group}:${entry.Name}`)), ['ClothLower:SuspenderPants']);
assert.equal(character.Appearance[0], echoItem);
assert.equal(api.previewAfterBundle(character, scan.rows, {rows: new Set(), off: new Set()})[0].Name, '裤子1');

// Differences are unchecked by default with the "migrate by hand" warning.
const adjusted = build({...suspender, w: 1});
const adjustedRow = adjusted.scanEchoItems(character).rows[0];
assert.equal(adjustedRow.different, true);
assert.equal(adjustedRow.defaultOn, false);
assert.equal(adjustedRow.warnings[0].code, 'too-different');

const fewer = build(suspender, () => ({...bcAsset, Layer: bcLayers.slice(0, 2)}));
const fewerRow = fewer.scanEchoItems(character).rows[0];
const fewerPants = fewerRow.params.find(param => param.id === 'part:1');
assert.equal(fewerPants.defaultOn, false, 'a part whose layer count differs is off by default');
assert.ok(fewerPants.warnings.some(warning => warning.code === 'too-different'));
assert.equal(fewerRow.different, true);
assert.equal(fewerRow.defaultOn, false);
const fewerOff = fewer.defaultSelection([fewerRow]).off;
copied.length = 0;
const colourOnly = fewer.buildReplacementEntry(character, fewerRow, new Set());
assert.equal(colourOnly.Color[1], colors[1], 'colour still carries over when the player forces the part');
assert.equal(copied.length, 0, 'layers are never guessed when counts differ');
assert.ok(fewerOff.has(fewer.paramOffKey(fewerRow.key, 'part:1')));

const typeDiff = build({...suspender, x: ['typed', 'typed', 'diff']});
const typeRow = typeDiff.scanEchoItems(character).rows[0];
assert.equal(typeRow.params.find(param => param.id === 'type').defaultOn, false);
assert.equal(typeRow.different, true);

// A dropped colour slot (BC has fewer) is disabled.
const dropped = build({...suspender, c: [2, 1, 'diff'], o: null});
const droppedRow = dropped.scanEchoItems(character).rows[0];
assert.equal(droppedRow.params.find(param => param.id === 'part:1').disabled, true);
assert.equal(dropped.buildReplacementEntry(character, droppedRow, new Set()).Color.length, 1);

// Echo-looking items without a BC counterpart are reported, not touched.
const stranger = {Asset: {Name: '未知服装', Description: '未知', Group: {Name: 'Cloth'}, Layer: []}, Color: 'Default'};
assert.deepEqual(plain(api.scanEchoItems({AssetFamily: 'Female3DCG', Appearance: [stranger]}).unmapped), ['未知']);

// Part names come from the layer-name tables, not from raw layer codes (A1, B2…).
{
  const table = {'旗袍A1': '蓬蓬裙', 'GownMain1': 'Skirt', 'GownBodyMain1': 'Body', 'GownGroupBody': 'Dress'};
  class FakeCache {
    constructor(entries) { this.entries = typeof entries === 'object' ? entries : table; this.loaded = true; this.loadedPromise = Promise.resolve(this); }
    getOptional(key) { return this.entries[key]; }
  }
  const labels = load('src/util/layerLabels.ts', {TextCache: FakeCache, console, require: name => name === '@/core/reportError' ? {reportOnce() {}, ignoreParseError() {}} : {}});
  await labels.ensureLayerNameCaches();
  const asset = {Name: 'Gown', Layer: [
    {Name: 'Main1', AllowColorize: true, ColorGroup: null},
    {Name: 'BodyMain1', AllowColorize: true, ColorGroup: 'Body'},
    {Name: 'BodyMain2', AllowColorize: true, ColorGroup: 'Body'},
  ]};
  assert.equal(labels.layerLabel(asset, asset.Layer[0], '0'), 'Skirt', 'single layer uses its own name');
  assert.equal(labels.layerLabel(asset, asset.Layer[1], '1'), 'Body', 'name found without group text falls back to the layer text');
  assert.equal(labels.layerLabel(asset, asset.Layer[2], '2'), 'BodyMain2', 'unknown layers keep the raw name');
  assert.equal(labels.resolvedLayerLabel(asset, asset.Layer[2]), null, 'unknown layers resolve to null, not to the layer code');
}

// Plugin (Echo) names exist only in the caches BC builds in ItemColorLoad. Our own csv caches never see them, so the page
// has to read BC's colour-screen caches, and keep them after BC drops its globals when the colour screen closes.
{
  let built = 0;
  class FakeCache {
    constructor(entries) { built++; this.entries = typeof entries === 'object' ? entries : {}; this.loaded = true; this.loadedPromise = Promise.resolve(this); }
    getOptional(key) { return this.entries[key]; }
  }
  const context = vm.createContext({exports: {}, TextCache: FakeCache, console, ItemColorLayerNames: undefined, ItemColorGroupNames: undefined,
    require: name => name === '@/core/reportError' ? {reportOnce() {}} : {}});
  vm.runInContext(ts.transpileModule(fs.readFileSync('src/util/layerLabels.ts', 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText, context);
  const labels = context.exports;
  // Echo's qipao: layers A1..A3 share the colour group Petticoat; Echo registered names for them under Cloth + asset name.
  const echoAsset = {Name: '绛云墨韵旗袍裙', DynamicGroupName: 'Cloth', Layer: [
    {Name: 'A1', ColorGroup: 'Petticoat', AllowColorize: true},
    {Name: 'A2', ColorGroup: 'Petticoat', AllowColorize: true},
    {Name: 'B2', ColorGroup: 'Cloth', AllowColorize: true},
  ]};
  const echoNames = {'Cloth绛云墨韵旗袍裙A1': '内侧', 'Cloth绛云墨韵旗袍裙A2': '主体', 'Cloth绛云墨韵旗袍裙B2': '主体'};
  const echoGroups = {'Cloth绛云墨韵旗袍裙Petticoat': '蓬蓬裙'};

  // 1) Colour screen never opened: only BC's csv is available, Echo layers stay raw and are reported as unresolved.
  await labels.ensureLayerNameCaches();
  assert.equal(built, 2, 'csv caches are built when no colour-screen caches exist');
  assert.equal(labels.hasPluginLayerNames(), false);
  assert.equal(labels.resolvedLayerLabel(echoAsset, echoAsset.Layer[0]), null);
  assert.equal(labels.layerLabel(echoAsset, echoAsset.Layer[0], '0'), 'A1');

  // 2) Colour screen open: BC's caches carry Echo's names, and they win over our own tables.
  context.ItemColorLayerNames = new FakeCache(echoNames);
  context.ItemColorGroupNames = new FakeCache(echoGroups);
  assert.equal(labels.hasPluginLayerNames(), true);
  assert.equal(labels.layerLabel(echoAsset, echoAsset.Layer[0], '0'), '蓬蓬裙: 内侧');
  assert.equal(labels.layerLabel(echoAsset, echoAsset.Layer[1], '1'), '蓬蓬裙: 主体');
  assert.equal(labels.layerLabel(echoAsset, echoAsset.Layer[2], '2'), '主体', 'a colour group of one layer uses the layer name');

  // 3) Colour screen closed: BC nulls its globals, the retained pair keeps working.
  labels.retainItemColorNameCaches();
  context.ItemColorLayerNames = null;
  context.ItemColorGroupNames = null;
  assert.equal(labels.layerLabel(echoAsset, echoAsset.Layer[0], '0'), '蓬蓬裙: 内侧');
  const before = built;
  await labels.ensureLayerNameCaches();
  assert.equal(built, before, 'no csv caches are built while a plugin-aware pair is retained');
}

// Every message key and its {variables} exist in all locales (AEE interpolates {name}, never {{name}}).
const locales = fs.readdirSync('src/i18n/locales');
const english = JSON.parse(fs.readFileSync('src/i18n/locales/EN/translation.json', 'utf8'));
const migrationKeys = Object.keys(english).filter(key => key.startsWith('echo-migration-'));
for (const code of ['too-different', 'bc-adjusted', 'group-move', 'target-occupied', 'target-shared', 'color-count', 'color-dropped',
  'color-lock-slot', 'type-diff', 'layer-count', 'protected', 'missing-bc']) assert.ok(english[`echo-migration-warning-${code}`], code);
for (const locale of locales) {
  const texts = JSON.parse(fs.readFileSync(`src/i18n/locales/${locale}/translation.json`, 'utf8'));
  for (const key of migrationKeys) {
    assert.ok(texts[key], `${locale} ${key}`);
    assert.ok(!/{{|}}/.test(texts[key]), `${locale} ${key} uses {{ }}`);
    const vars = text => [...text.matchAll(/{(\w+)}/g)].map(match => match[1]).sort().join();
    assert.equal(vars(texts[key]), vars(english[key]), `${locale} ${key} variables`);
  }
}
assert.equal(JSON.parse(fs.readFileSync('src/i18n/locales/TW/translation.json', 'utf8'))['echo-migration-page-title'], '服裝搬遷(插件資產替換為遊戲資產)');
console.log('echo migration OK');
