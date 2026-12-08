import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const plain = value => JSON.parse(JSON.stringify(value));
function load(file, globals) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText, {exports, ...globals});
  return exports;
}
const character = {AssetFamily: 'Female3DCG', DrawPose: ['Kneel']};
let asset = {Name: 'Example', Group: {Name: 'Cloth'}, Layer: [{Name: null, DrawingLeft: 10, DrawingTop: 20}]};
const runtime = {};
const window = {Layering: {UpdateProperty(item, key, value, layer) {
  // The actual R132 helper branches on truthiness; an empty key would corrupt
  // the whole-item transform if AEE forwarded it here.
  if (layer) (item.Property[`Layer${key}`] ??= {})[layer] = value;
  else item.Property[key] = value;
}}};
const bc = load('src/core/bc.ts', {
  require: name => name === '@/core/runtime' ? {runtime} : {clamp: (v, min, max) => Math.min(max, Math.max(min, v))},
  window, DialogMenuMode: '', CharacterAppearanceMode: '', CharacterAppearanceSelection: character,
  CharacterRefresh() {},
});
for (const withApi of [true, false]) {
  const api = window.Layering;
  if (!withApi) delete window.Layering;
  const item = {Asset: asset, Property: {TranslationX: 7, ScaleX: 1.3, Rotation: 9}};
  for (const [key, value, native, expected] of [
    ['DrawingLeft', {'': 35}, 'TranslationX', 25], ['DrawingTop', {'': 14}, 'TranslationY', -6],
    ['ScaleX', 1.5, 'ScaleX', 1.5], ['ScaleY', 0.8, 'ScaleY', 0.8], ['Rotation', 30, 'Rotation', 30],
  ]) {
    bc.setLayerOverride(item, '0', key, value);
    assert.equal(item.Property[`Layer${native}`][''], expected);
    assert.deepEqual(plain(bc.getLayerOverride(item, '0')[key]), value);
  }
  assert.equal(item.Property.TranslationX, 7);
  assert.equal(item.Property.ScaleX, 1.3);
  assert.equal(item.Property.Rotation, 9);
  bc.setLayerOverride(item, 'all', 'Rotation', 40);
  assert.equal(item.Property.Rotation, 40);
  assert.equal(item.Property.LayerRotation[''], 30);
  window.Layering = api;
}
let decodeBundle = () => null;
let originFails = false;
const reported = [];
const {snapFractionalTransforms} = load('src/core/propertySanitize.ts', {require: () => ({reportOnce() {}, ignoreParseError() {}})});
const migration = load('src/core/wardrobeMigration.ts', {
  require: () => ({wardrobeMutation: async (_, fn) => fn(), wardrobeIdentity: () => () => true, snapFractionalTransforms, reportOnce: label => reported.push(label)}),
  CommonCloneDeep: structuredClone, AssetGet: () => asset, ServerBundledItemToAppearanceItem: (...args) => decodeBundle(...args), PoseType: {DEFAULT: ''}, CanvasUpperOverflow: 100,
  PropertyLayerOrigin: {getOriginal: () => { if (originFails) throw new TypeError('origin lookup failed'); return {'': 0}; }},
  CommonDrawComputeDrawingCoordinates: c => {assert.deepEqual(plain(c.DrawPose), []); return {X: 10, Y: 120};},
  console,
});
const fields = ['LayerTranslationX', 'LayerTranslationY', 'LayerScaleX', 'LayerScaleY', 'LayerRotation'];
let outfit;
const source = {size: () => 1, outfitAt: () => outfit, nameAt: () => 'Test', writeSlot: (_, v) => {outfit = v;}, persist: async () => true};
function scan(property) {
  outfit = [{Group: asset?.Group.Name ?? 'Cloth', Name: asset?.Name ?? 'Example', Property: structuredClone(property)}];
  const original = structuredClone(outfit);
  const result = migration.scanWardrobeMigration(source, character);
  assert.deepEqual(outfit, original, 'scan does not mutate saved outfits');
  return result;
}
const maps = Object.fromEntries(fields.map((key, i) => [key, {Example: i + 1}]));
let plan = scan({...maps, TranslationX: 12});
assert.equal(plan.length, 1);
assert.equal(plan[0].parts[0].layers, 1);
for (let i = 0; i < fields.length; i++) assert.deepEqual(plain(plan[0].after[0].Property[fields[i]]), {'': i + 1});
assert.equal(plan[0].after[0].Property.TranslationX, 12);
assert.deepEqual(plain(migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'skip')), outfit);
assert.equal(await migration.applyWardrobeMigration(source, plan), true);
assert.equal(migration.scanWardrobeMigration(source, character).length, 0, 'idempotent');
plan = scan({TranslationX: 5, Rotation: 5, LayerOverrides: [{DrawingLeft: {'': 50}, ScaleX: 1.5, Rotation: 25, SkewX: 7}]});
assert.equal(plan[0].parts[0].layers, 1);
let prop = plan[0].after[0].Property;
assert.equal(prop.LayerTranslationX[''], 15);
assert.equal(prop.LayerScaleX[''], 1.5);
assert.equal(prop.LayerRotation[''], 20);
assert.equal(prop.LayerOverrides[0].SkewX, 7);
assert.equal(prop.LayerOverrides[0].DrawingLeft, undefined);
plan = scan({LayerTranslationX: {Example: 11}, LayerOverrides: [{DrawingLeft: 50, ScaleY: 1.7}]});
prop = plan[0].after[0].Property;
assert.equal(prop.LayerTranslationX[''], 11, 'native map takes precedence over legacy override');
assert.equal(prop.LayerScaleY[''], 1.7);
assert.equal(plan[0].parts[0].layers, 1);
plan = scan({LayerTranslationX: {Example: 11, '': 22}, LayerScaleX: {Example: 1.5}});
assert.equal(plan[0].parts[0].kind, 'conflict');
assert.deepEqual(plain(migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'skip')), outfit, 'skipped conflict is unchanged');
assert.deepEqual(plain(migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'migrate')), outfit, 'a conflict is never restored');
const originalAsset = asset;
// R134 reads a key that names a real layer as a valid key, so none of these are listed or touched.
asset = {...asset, Layer: [...asset.Layer, {Name: 'Example'}]};
assert.equal(scan(maps).length, 0, 'unnamed + same-name layer follows the R134 reading');
asset = {...asset, Layer: [{Name: 'Example'}]};
assert.equal(scan(maps).length, 0, 'real named layer is not renamed');
// A missing asset can be neither validated nor repaired.
asset = null;
assert.equal(scan(maps).length, 0, 'missing asset is not listed');
assert.equal(scan({LayerOverrides: [{DrawingLeft: 30}]}).length, 0, 'missing asset with legacy overrides is not listed');
asset = originalAsset;
// User's Luzi eyes: five layers at 355 degrees on the left and 5 on the
// right. BC clamps native rotation instead of wrapping the legacy angle.
asset = {...originalAsset, Layer: Array.from({length: 5}, (_, i) => ({Name: `Eye${i}`}))};
for (const [legacy, expected] of [[355, -5], [5, 5], [-355, 5], [715, -5], [360, 0]]) {
  const eye = scan({LayerOverrides: Array.from({length: 5}, () => ({Rotation: legacy, Opacity: 1}))});
  const migrated = eye[0].after[0].Property;
  for (let i = 0; i < 5; i++) {
    const native = Math.max(-180, Math.min(180, migrated.LayerRotation[`Eye${i}`]));
    assert.equal(native, expected);
    assert.ok(Math.abs(Math.sin(native * Math.PI / 180) - Math.sin(legacy * Math.PI / 180)) < 1e-10);
    assert.ok(Math.abs(Math.cos(native * Math.PI / 180) - Math.cos(legacy * Math.PI / 180)) < 1e-10);
    assert.equal(migrated.LayerOverrides[i].Rotation, undefined);
    assert.equal(migrated.LayerOverrides[i].Opacity, 1);
  }
}
asset = originalAsset;
// The same rotation path handles every group, not only the user's eyes.
// Exercise named/unnamed layers, item-level rotation and angles on both sides
// of the native clamp boundary. Compare the rendered direction, not just data.
for (const group of ['Cloth', 'ClothLower', 'HairFront', 'HairBack', 'Hat', 'Gloves', 'Shoes', 'ItemNeckAccessories', 'CustomAccessory']) {
  for (const layerName of [null, 'Front']) {
    asset = {...originalAsset, Group: {Name: group}, Layer: [{Name: layerName}]};
    for (const itemRotation of [-30, 0, 45]) {
      for (const rotation of [-715, -355, -181, -180, 5, 180, 181, 270, 355, 360, 715]) {
        const plan = scan({Rotation: itemRotation, LayerOverrides: [{Rotation: rotation}]});
        const wrapped = ((rotation + 180) % 360 + 360) % 360 - 180;
        const label = `${group}/${layerName ?? '(unnamed)'}: ${rotation}, item ${itemRotation}`;
        if (Math.abs(wrapped - itemRotation) > 180) {
          // R134 would clamp a LayerRotation beyond ±180, so this cannot be migrated exactly.
          assert.equal(plan[0].parts[0].kind, 'conflict', label);
          assert.deepEqual(plain(migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'migrate')), outfit, label);
          continue;
        }
        const property = plan[0].after[0].Property;
        assert.ok(Math.abs(property.LayerRotation[layerName ?? '']) <= 180, label);
        const rendered = Math.max(-180, Math.min(180, property.Rotation + property.LayerRotation[layerName ?? '']));
        assert.ok(Math.abs(Math.sin(rendered * Math.PI / 180) - Math.sin(rotation * Math.PI / 180)) < 1e-10, label);
        assert.ok(Math.abs(Math.cos(rendered * Math.PI / 180) - Math.cos(rotation * Math.PI / 180)) < 1e-10, label);
        assert.equal(property.Rotation, itemRotation, 'other layers retain their whole-item rotation');
        outfit = plain(plan[0].after);
        assert.equal(migration.scanWardrobeMigration(source, character).length, 0, 'repeated migration is stable');
      }
    }
    const native = scan({LayerRotation: {[layerName ?? '']: 12}, LayerOverrides: [{Rotation: 355}]});
    assert.equal(native.length, 0, 'existing native rotation takes precedence in every group');
  }
}
asset = originalAsset;
assert.equal(scan({LayerTranslationX: {'': 10}, TranslationX: 5}).length, 0);
// Legacy scaling multiplies the existing shader dimensions. BC multiplies
// item/layer scales too, but clamps their product: verify both axes and names.
for (const name of [null, 'Front']) {
  asset = {...originalAsset, Layer: [{Name: name}]};
  for (const key of ['ScaleX', 'ScaleY']) {
    for (const base of [0.01, 0.5, 1, 2, 3]) {
      for (const factor of [-1, 0, 0.001, 0.01, 0.5, 1, 1.5, 2, 3, 5]) {
        const input = {[key]: base, LayerOverrides: [{[key]: factor, Rotation: 355}]};
        const result = scan(input);
        const expected = base * factor;
        const compatible = expected >= 0.01 && expected <= 3;
        if (!compatible) {
          assert.equal(result[0].parts[0].kind, 'conflict', `${key}: ${base} * ${factor}`);
          assert.deepEqual(plain(migration.buildWardrobeMigrationOutfit(result[0], character, () => 'skip')), outfit, 'unsafe size and other edits remain untouched');
          assert.deepEqual(plain(migration.buildWardrobeMigrationOutfit(result[0], character, () => 'migrate')), outfit);
        } else {
          assert.equal(result[0].parts[0].kind, 'convertible');
          const property = result[0].after[0].Property;
          const rendered = Math.max(0.01, Math.min(3, property[key] * (property[`Layer${key}`]?.[name ?? ''] ?? 1)));
          assert.ok(Math.abs(rendered - expected) < 1e-10);
          assert.equal(property[key], base, 'item scale is preserved for other layers');
        }
      }
    }
    assert.equal(scan({[`Layer${key}`]: {[name ?? '']: 0.5}, LayerOverrides: [{[key]: 5}]}).length, 0,
      'existing native scaling is authoritative');
  }
}
asset = originalAsset;
plan = scan(maps);
outfit[0].Property.TranslationY = 99;
assert.equal(await migration.applyWardrobeMigration(source, plan), false, 'stale plan must not overwrite subsequent edits');
plan = scan(maps);
const before = structuredClone(outfit);
source.persist = async () => false;
assert.equal(await migration.applyWardrobeMigration(source, plan), false);
assert.deepEqual(outfit, before, 'failed persistence restores originals');
// R133 bundles hold layer maps as compressed strings. They are expanded through BC before the legacy keys are
// migrated, so newer data is kept; if BC cannot expand them, nothing is overwritten and the item is reported.
asset = originalAsset;
decodeBundle = () => ({Property: {LayerTranslationX: {'': 4}}});
plan = scan({LayerTranslationX: 'AQID', LayerOverrides: [{DrawingLeft: 50, ScaleY: 1.7}]});
prop = plan[0].after[0].Property;
assert.deepEqual(plain(prop.LayerTranslationX), {'': 4}, 'expanded native map takes precedence over the legacy override');
assert.equal(prop.LayerScaleY[''], 1.7);
decodeBundle = () => { throw new Error('cannot decode'); };
plan = scan({LayerTranslationX: 'AQID', LayerOverrides: [{DrawingLeft: 50, ScaleY: 1.7}]});
assert.equal(plan[0].parts[0].kind, 'conflict');
const skipped = migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'migrate');
assert.equal(skipped[0].Property.LayerTranslationX, 'AQID', 'compressed data is never overwritten with a guess');
assert.equal(skipped[0].Property.LayerScaleY, undefined);
assert.equal(skipped[0].Property.LayerOverrides[0].DrawingLeft, 50, 'a refused restore keeps the legacy data');
// Discarding keeps the compressed map it cannot expand, strips only the legacy transforms and is then final.
const discarded = migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'discard');
assert.equal(discarded[0].Property.LayerTranslationX, 'AQID');
assert.equal(discarded[0].Property.LayerOverrides, undefined);
outfit = plain(discarded);
assert.equal(migration.scanWardrobeMigration(source, character).length, 0, 'discarded compressed item is no longer listed');
decodeBundle = () => null;
plan = scan({LayerScaleX: 'AQID'});
assert.equal(plan.length, 0, 'a compressed map without legacy data needs no migration');
const discard = (property, mode = 'discard') => {
  const found = scan(property);
  assert.equal(found.length, 1, 'item is listed before the choice');
  const built = plain(migration.buildWardrobeMigrationOutfit(found[0], character, () => mode));
  outfit = built;
  return {found, built, rest: migration.scanWardrobeMigration(source, character)};
};
// A. OverridePriority carries the same legacy key as the transform maps.
asset = originalAsset;
decodeBundle = () => null;
plan = scan({OverridePriority: {Example: 30}});
assert.equal(plan.length, 1);
assert.equal(plan[0].parts[0].kind, 'convertible');
assert.deepEqual(plain(plan[0].parts[0].fields), ['OverridePriority']);
assert.deepEqual(plain(plan[0].after[0].Property.OverridePriority), {'': 30});
assert.equal(scan({OverridePriority: 30}).length, 0, 'a plain number needs no layer key');
assert.equal(scan({OverridePriority: {'': 30}}).length, 0);
({found: plan} = {found: scan({OverridePriority: {Example: 30}, LayerTranslationX: {Example: 4}})});
assert.deepEqual(plain(plan[0].after[0].Property), {OverridePriority: {'': 30}, LayerTranslationX: {'': 4}});
outfit = plain(plan[0].after);
assert.equal(migration.scanWardrobeMigration(source, character).length, 0, 'OverridePriority migration is idempotent');
assert.equal(scan({OverridePriority: {Example: 30, '': 5}}).length, 1);
assert.equal(scan({OverridePriority: {Example: 30, '': 5}})[0].parts[0].kind, 'conflict');
assert.equal(scan({OverridePriority: {Example: 'x'}})[0].parts[0].kind, 'conflict');
asset = {...originalAsset, Layer: [{Name: 'Example'}]};
assert.equal(scan({OverridePriority: {Example: 30}}).length, 0, 'a real layer named like the asset keeps its key');
asset = {...originalAsset, Layer: [{Name: 'Front'}]};
assert.equal(scan({OverridePriority: {Example: 30}}).length, 0, 'R134 drops a key that matches no layer; nothing to migrate');
asset = originalAsset;
// R133 compressed OverridePriority is expanded like the transform maps.
decodeBundle = () => ({Property: {OverridePriority: {'': 9}}});
plan = scan({OverridePriority: 'AQID', LayerOverrides: [{DrawingLeft: 50}]});
assert.deepEqual(plain(plan[0].after[0].Property.OverridePriority), {'': 9});
decodeBundle = () => null;

// B. Three-way choice. "discard" rewrites to the new format and the item is never listed again.
let result = discard({LayerTranslationX: {Example: 6}, TranslationX: 3, LayerOverrides: [{DrawingLeft: 50, Rotation: 20, SkewX: 7}, {ScaleX: 2}]});
assert.deepEqual(plain(result.built[0].Property), {
  LayerTranslationX: {'': 6}, TranslationX: 3, LayerOverrides: [{SkewX: 7}, {}],
}, 'only the five legacy transform fields leave LayerOverrides');
assert.equal(result.rest.length, 0);
result = discard({LayerOverrides: [{DrawingLeft: 50}, {ScaleY: 1.4, Rotation: 3}]});
assert.deepEqual(plain(result.built[0].Property), {}, 'an emptied LayerOverrides array is removed');
assert.equal(result.rest.length, 0);
result = discard({LayerOverrides: [{DrawingLeft: 50, Opacity: 0.5}]});
assert.deepEqual(plain(result.built[0].Property.LayerOverrides), [{Opacity: 0.5}], 'other overrides survive');
assert.equal(result.rest.length, 0);
// Discard does not convert the coordinates.
assert.equal(result.built[0].Property.LayerTranslationX, undefined);
// Conflicts: the new value wins and the stale legacy key is removed.
result = discard({LayerTranslationX: {Example: 11, '': 22}, LayerScaleX: {Example: 1.5}, OverridePriority: {Example: 8, '': 4}});
assert.equal(result.found[0].parts[0].kind, 'conflict');
assert.deepEqual(plain(result.built[0].Property), {LayerTranslationX: {'': 22}, LayerScaleX: {'': 1.5}, OverridePriority: {'': 4}});
assert.equal(result.rest.length, 0);
result = discard({LayerTranslationY: {Example: NaN}, LayerRotation: {Example: 'x', '': 3}});
assert.deepEqual(plain(result.built[0].Property), {LayerRotation: {'': 3}}, 'invalid legacy values are dropped; emptied maps are removed');
assert.equal(result.rest.length, 0);
// Unsafe scaling is a conflict that can be discarded.
result = discard({ScaleX: 3, LayerOverrides: [{ScaleX: 5, Opacity: 1}]});
assert.equal(result.found[0].parts[0].kind, 'conflict');
assert.deepEqual(plain(result.built[0].Property), {ScaleX: 3, LayerOverrides: [{Opacity: 1}]});
assert.equal(result.rest.length, 0);
// "skip" leaves the data alone and the item stays listed.
result = discard({LayerTranslationX: {Example: 6}, LayerOverrides: [{DrawingLeft: 50}]}, 'skip');
assert.deepEqual(plain(result.built), plain(result.found[0].before));
assert.equal(result.rest.length, 1);
// "migrate" then rescan, and discard is idempotent.
result = discard({LayerTranslationX: {Example: 6}, LayerOverrides: [{DrawingLeft: 50}]}, 'migrate');
assert.equal(result.rest.length, 0);
outfit = plain(result.built);
const once = structuredClone(outfit);
const again = migration.scanWardrobeMigration(source, character);
assert.equal(again.length, 0);
assert.deepEqual(outfit, once);
// Discarding every shape of a legacy item always satisfies the "repaired" rule.
const shapes = [
  {LayerOverrides: [{DrawingLeft: 1}]}, {LayerOverrides: [{Rotation: 9, Opacity: 1}]}, {LayerOverrides: [{ScaleX: 9}]},
  {LayerTranslationX: {Example: 1}, LayerTranslationY: {Example: 1}, LayerScaleX: {Example: 1}, LayerScaleY: {Example: 1}, LayerRotation: {Example: 1}, OverridePriority: {Example: 1}},
  {LayerTranslationX: {Example: 1, '': 2}, LayerOverrides: [{DrawingTop: 3, ScaleX: 9}]},
];
for (const shape of shapes) {
  const {rest, built} = discard(shape);
  assert.equal(rest.length, 0, JSON.stringify(shape));
  assert.equal(JSON.stringify(built[0].Property).includes('Example'), false, 'no legacy key survives');
}
// Missing assets and a deleted bundle never crash the discard path.
asset = null;
assert.equal(migration.buildWardrobeMigrationOutfit({before: [{Group: 'Cloth', Name: 'Example', Property: {OverridePriority: {Example: 1}}}], parts: [{bundleIndex: 0, kind: 'conflict'}]},
  character, () => 'discard')[0].Property.OverridePriority.Example, 1, 'no asset: nothing to validate, data unchanged');
asset = originalAsset;
// A failed persist rolls the whole discard back.
plan = scan({LayerTranslationX: {Example: 6}, LayerOverrides: [{DrawingLeft: 50}]});
const snapshot = structuredClone(outfit);
source.persist = async () => false;
assert.equal(await migration.applyWardrobeMigration(source, plan), false);
assert.deepEqual(outfit, snapshot, 'rollback restores the pre-migration state');
assert.equal(migration.scanWardrobeMigration(source, character).length, 1, 'scan result equals the state before the attempt');
// C. Fractional transforms: rounded half away from zero, clamped, scale left alone.
let snapped = structuredClone({LayerTranslationX: {'': 12.5, A: -12.5, B: 7}, LayerTranslationY: {'': -6.5}, LayerScaleX: {'': 1.25},
  LayerRotation: {'': 200.4}, TranslationX: 0.4, TranslationY: -0.4, Rotation: 33.5, ScaleX: 1.5, OverridePriority: 5.5});
let snapResult = snapFractionalTransforms(snapped);
assert.deepEqual(plain(snapped), {LayerTranslationX: {'': 13, A: -13, B: 7}, LayerTranslationY: {'': -7}, LayerScaleX: {'': 1.25},
  LayerRotation: {'': 180}, TranslationX: 0, TranslationY: 0, Rotation: 34, ScaleX: 1.5, OverridePriority: 6});
assert.ok(Object.is(snapped.TranslationY, 0), 'no negative zero');
assert.equal(snapResult.count, 3, 'layers "" and A plus the whole item are counted once each; B was already an integer');
assert.deepEqual(plain(snapResult.fields).sort(), ['LayerRotation', 'LayerTranslationX', 'LayerTranslationY', 'OverridePriority', 'Rotation', 'TranslationX', 'TranslationY'].sort());
assert.equal(snapFractionalTransforms({LayerTranslationX: {'': 12}, Rotation: 5, OverridePriority: 3}).count, 0, 'integers are not counted');
assert.equal(snapFractionalTransforms({LayerTranslationX: {'': 900}}).count, 1);
assert.deepEqual(plain(snapFractionalTransforms({LayerTranslationX: 'AQID', OverridePriority: {Example: 1.5}})), {count: 1, fields: ['OverridePriority']}, 'compressed maps are skipped');
assert.equal(snapFractionalTransforms(null).count, 0);
asset = originalAsset;
// The user's jewelry set: -6.5 on many layers.
const jewelry = Object.fromEntries(Array.from({length: 29}, (_, i) => [`Layer${i}`, -6.5]));
asset = {...originalAsset, Layer: Object.keys(jewelry).map(Name => ({Name}))};
plan = scan({LayerTranslationY: jewelry});
assert.equal(plan.length, 1);
assert.equal(plan[0].parts[0].kind, 'convertible');
assert.equal(plan[0].parts[0].layers, 29);
assert.ok(Object.values(plan[0].after[0].Property.LayerTranslationY).every(v => v === -7));
for (const mode of ['migrate', 'discard']) {
  outfit = plain(migration.buildWardrobeMigrationOutfit(plan[0], character, () => mode));
  assert.equal(migration.scanWardrobeMigration(source, character).length, 0, `${mode} fixes fractions for good`);
}
outfit = plain(plan[0].before);
assert.equal(migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'skip')[0].Property.LayerTranslationY.Layer0, -6.5);
asset = originalAsset;
// Order: legacy key move, then LayerOverrides, then rounding. A conflict is not rounded unless discarded.
plan = scan({LayerTranslationX: {Example: 4.5}, TranslationX: 1.5});
assert.deepEqual(plain(plan[0].after[0].Property), {LayerTranslationX: {'': 5}, TranslationX: 2});
plan = scan({LayerTranslationX: {Example: 4.5, '': 1}, TranslationX: 1.5});
assert.equal(plan[0].parts[0].kind, 'conflict');
assert.equal(migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'migrate')[0].Property.TranslationX, 1.5);
assert.deepEqual(plain(migration.buildWardrobeMigrationOutfit(plan[0], character, () => 'discard')[0].Property), {LayerTranslationX: {'': 1}, TranslationX: 2});
// Fractional values without a known asset can still be rounded.
asset = null;
plan = scan({TranslationX: 1.5});
assert.equal(plan[0].parts[0].kind, 'convertible');
assert.equal(plan[0].after[0].Property.TranslationX, 2);
asset = originalAsset;
// A failed origin lookup is not "nothing to convert": the item must stay untouched and unlisted
// (never half-migrated, never offered for discarding), and the failure must be reported.
{
  asset = originalAsset;
  const legacy = {TranslationX: 5, LayerOverrides: [{DrawingLeft: {'': 50}}]};
  assert.equal(scan(legacy).length, 1, 'baseline: the legacy transform is listed when origins resolve');
  originFails = true;
  reported.length = 0;
  assert.equal(scan(legacy).length, 0, 'a failed origin lookup leaves the item unlisted');
  assert.ok(reported.some(label => String(label).includes('cannot resolve layer origins')), 'and reports why');
  // Native key renames happen before the lookup; they must not be offered as a finished migration.
  assert.equal(scan({...maps, LayerOverrides: [{DrawingLeft: 50}]}).length, 0, 'no partial migration when origins fail');
  // The apply step keeps the untouched entry instead of throwing or half-writing it.
  originFails = false;
  const planned = scan(legacy);
  originFails = true;
  const rebuilt = migration.buildWardrobeMigrationOutfit(planned[0], character, () => 'migrate');
  assert.deepEqual(plain(rebuilt), plain(planned[0].before), 'build keeps the original entry when origins fail');
  originFails = false;
}
console.log('R132 unnamed layer editing, migrations, conflicts, idempotence, persistence and R133 compressed-map checks passed.');
