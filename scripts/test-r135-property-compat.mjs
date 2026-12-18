import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// BC-R135-COMPAT: ItemPropertiesValidate() copies fields without a PropertyData entry through unvalidated
// (R134 deleted them). Checks that the hook always replaces AEE's fields with sanitized copies, drops invalid
// ones, and still restores them if a BC version deletes them.
const compile = file => ts.transpileModule(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;

function load(file, extra = {}, requires = {}) {
  const exports = {};
  const context = vm.createContext({exports, console, Object, Array, Number, JSON, Set, ...extra,
    require: name => requires[name] ?? assert.fail(`unexpected import ${name}`)});
  vm.runInContext(compile(file), context);
  return exports;
}
const plain = value => JSON.parse(JSON.stringify(value));

// ------------------------------------------------------------------ sanitizers
const {sanitizeLayerOverrides, sanitizeHideOverride, sanitizeFreeDrawProperties} = load('src/core/propertySanitize.ts', {}, {'@/core/reportError': {reportOnce() {}, ignoreParseError() {}}});
const groups = new Set(['Bra', 'Panties', 'Cloth']);

{
  const good = [{SkewX: 0.2, FlipX: true, MirrorCopy: true, MirrorCopyAxisX: 0.5, DrawingLeft: {'': 12}}, {}, null];
  assert.deepEqual(plain(sanitizeLayerOverrides(good)), [good[0], {}, {}], 'valid data survives, holes become {}');

  assert.equal(sanitizeLayerOverrides('x'), null);
  assert.equal(sanitizeLayerOverrides({0: {}}), null, 'object instead of array');
  assert.equal(sanitizeLayerOverrides(Array(200).fill({})), null, 'too many layers');

  const dirty = sanitizeLayerOverrides([{
    SkewX: 'a', ScaleX: Infinity, Opacity: 5, Rotation: NaN, FlipX: 1, DrawingTop: {'': 'x'},
    DrawingLeft: {'': 3, evil: {a: 1}}, nested: {a: 1}, fn: () => 1, ok: 7, str: 'hi', long: 'x'.repeat(100),
  }]);
  assert.deepEqual(plain(dirty), [{DrawingLeft: {'': 3}, ok: 7, str: 'hi'}], 'bad values and nested data are dropped');

  const proto = JSON.parse('[{"__proto__": {"polluted": 1}, "constructor": 1, "SkewX": 1}]');
  const cleaned = sanitizeLayerOverrides(proto);
  assert.deepEqual(plain(cleaned), [{SkewX: 1}]);
  assert.equal(({}).polluted, undefined, 'no prototype pollution');

  const big = Array.from({length: 128}, () => Object.fromEntries(Array.from({length: 40}, (_, i) => [`k${i}`.padEnd(60, 'x'), 'y'.repeat(60)])));
  assert.equal(sanitizeLayerOverrides(big), null, 'oversized payload is rejected');
}

{
  const exists = name => groups.has(name);
  assert.deepEqual(plain(sanitizeHideOverride(['Bra', 'Bra', 'Panties'], exists)), ['Bra', 'Panties']);
  assert.deepEqual(plain(sanitizeHideOverride([], exists)), [], 'empty (hide nothing) is a legitimate override');
  for (const bad of [['Nope'], 'Bra', [{x: 1}], Array(200).fill('Bra'), null, undefined, {length: 1}]) {
    assert.equal(sanitizeHideOverride(bad, exists), null);
  }
}

// ------------------------------------------------------------------ free draw fields
const drawDeps = {
  isDrawSource: v => typeof v === 'string' && v.startsWith('OK:'),
  readSpsRef: props => {
    const r = props.CustomDrawSPS;
    return Number.isInteger(r?.o) && typeof r?.r === 'string' && /^[a-f0-9]{64}$/.test(r.r) ? {o: r.o, s: 0, r: r.r, m: 'image/png', u: String(r.u)} : null;
  },
};
const goodRef = {o: 7, s: 0, r: 'a'.repeat(64), m: 'image/png', u: 'x'};

{
  const board = {CustomDraw: 'OK:abc', CustomDrawSPS: goodRef, OffsetX: -12.5, OffsetY: 40, MaskPriority: 55, PluginCustom: 1};
  const kept = sanitizeFreeDrawProperties(board, drawDeps);
  assert.deepEqual(plain(kept), {CustomDraw: 'OK:abc', CustomDrawSPS: goodRef, OffsetX: -12.5, OffsetY: 40, MaskPriority: 55});
  assert.notEqual(kept.CustomDrawSPS, board.CustomDrawSPS, 'SPS reference is a copy');

  assert.deepEqual(plain(sanitizeFreeDrawProperties({CustomDraw: 'http://evil/x.png', OffsetX: '5', OffsetY: Infinity, MaskPriority: 100}, drawDeps)), {CustomDrawSPS: null},
    'foreign URL, non-numbers and out-of-range priority are dropped (only the baseline SPS value remains)');
  assert.deepEqual(plain(sanitizeFreeDrawProperties({CustomDraw: 'OK:x'.padEnd(10), MaskPriority: 1.5, OffsetX: 99999}, drawDeps)), {CustomDraw: 'OK:x'.padEnd(10), CustomDrawSPS: null});
  assert.deepEqual(plain(sanitizeFreeDrawProperties({CustomDrawSPS: 'str'}, drawDeps)), {CustomDraw: ''});
  assert.deepEqual(plain(sanitizeFreeDrawProperties({CustomDrawSPS: {o: -1, r: 'zz'}}, drawDeps)), {CustomDraw: ''});
  assert.deepEqual(plain(sanitizeFreeDrawProperties(null, drawDeps)), {});
  // Regression: BC's NoArch.Init() re-adds every baseline key that is `=== undefined` and reports an update,
  // which ValidationSanitizeProperties() treats as an invalid bundle (endless re-push loop). The baseline
  // values must therefore survive validation.
  assert.deepEqual(plain(sanitizeFreeDrawProperties({CustomDraw: ''}, drawDeps)), {CustomDraw: '', CustomDrawSPS: null}, 'baseline-valued fields are kept');
  assert.deepEqual(plain(sanitizeFreeDrawProperties({}, drawDeps)), {CustomDraw: '', CustomDrawSPS: null}, 'missing fields resolve to the baseline');
  assert.deepEqual(plain(sanitizeFreeDrawProperties({CustomDraw: 'OK:abc', CustomDrawSPS: null}, drawDeps)), {CustomDraw: 'OK:abc', CustomDrawSPS: null}, 'embedded drawing keeps a null SPS baseline');
  assert.deepEqual(plain(sanitizeFreeDrawProperties({CustomDraw: '', CustomDrawSPS: goodRef}, drawDeps)), {CustomDraw: '', CustomDrawSPS: goodRef}, 'SPS drawing keeps an empty embedded baseline');
}

// ------------------------------------------------------------------ hook
// R135: unregistered fields come back as the very same, unchecked references.
const passThrough = source => () => ({value: {TranslationX: 1, ...source}, status: 'ok', errorDescriptions: {}});

function install() {
  const hooks = new Map();
  const sdk = {hookFunction: (name, priority, fn) => hooks.set(name, {priority, fn})};
  const mod = load('src/hooks/propertyCompatHooks.ts', {
    AssetGroupGet: (_family, name) => (groups.has(name) ? {Name: name} : null),
  }, {'@/modsdk': {default: sdk}, '@/core/propertySanitize': {sanitizeLayerOverrides, sanitizeHideOverride, sanitizeFreeDrawProperties},
    '@/components/mask-system/constants': {DRAW_ASSET: 'DrawingBoard', DRAW_GROUPS: ['ItemCanvas1', 'ItemCanvas2', 'ItemCanvas3']},
    '@/components/mask-system/freeDraw/drawSource': {drawImageSource: v => (drawDeps.isDrawSource(v) ? v : null)},
    '@/components/mask-system/freeDraw/spsDrawing': {readDrawRef: drawDeps.readSpsRef}});
  mod.installPropertyCompatHooks();
  return hooks;
}

{
  const hooks = install();
  assert.equal(hooks.size, 1);
  const {fn} = hooks.get('ItemPropertiesValidate');
  // BC deleting unregistered fields (R134) must still be repaired.
  const dropped = () => ({value: {TranslationX: 1}, status: 'ok', errorDescriptions: {}});

  const source = {TranslationX: 1, LayerOverrides: [{SkewX: 0.3, FlipY: true}], wceOverrideHide: ['Bra'], PluginCustom: 1};
  const ret = fn([source, {Group: {Family: 'Female3DCG'}}], dropped);
  assert.deepEqual(plain(ret.value), {TranslationX: 1, LayerOverrides: [{SkewX: 0.3, FlipY: true}], wceOverrideHide: ['Bra']});
  assert.equal(ret.value.PluginCustom, undefined, 'fields AEE does not own stay dropped');
  assert.notEqual(ret.value.LayerOverrides, source.LayerOverrides, 'restored data is a copy, not the source reference');
  assert.notEqual(ret.value.wceOverrideHide, source.wceOverrideHide);

  // Hostile input is not restored.
  const hostile = fn([{LayerOverrides: 'x', wceOverrideHide: ['Nope']}, {}], dropped);
  assert.equal(hostile.value.LayerOverrides, undefined);
  assert.equal(hostile.value.wceOverrideHide, undefined);

  // R135: BC passes the raw fields through. They are replaced by sanitized copies, never kept as they were.
  const raw = {TranslationX: 1, LayerOverrides: [{SkewX: 0.3, FlipY: true, Shared: 'ok', Evil: {deep: 1}}], wceOverrideHide: ['Bra', 'Bra'], PluginCustom: 1};
  const passed = fn([raw, {Group: {Family: 'Female3DCG'}}], passThrough(raw));
  assert.deepEqual(plain(passed.value.LayerOverrides), [{SkewX: 0.3, FlipY: true, Shared: 'ok'}], 'nested unknown keys are stripped, flat ones (shared with LSCG) kept');
  assert.deepEqual(plain(passed.value.wceOverrideHide), ['Bra'], 'duplicates are removed');
  assert.notEqual(passed.value.LayerOverrides, raw.LayerOverrides, 'sanitized copy, not the source reference');
  assert.equal(passed.value.PluginCustom, 1, 'fields AEE does not own are left to BC');
  const badRaw = {LayerOverrides: 'x', wceOverrideHide: ['Nope']};
  const bad = fn([badRaw, {}], passThrough(badRaw));
  assert.equal('LayerOverrides' in bad.value, false, 'invalid pass-through data is deleted');
  assert.equal('wceOverrideHide' in bad.value, false, 'a list naming an unknown group is rejected as a whole');

  // Degenerate inputs never throw.
  assert.doesNotThrow(() => fn([null, {}], dropped));
  assert.doesNotThrow(() => fn([source, undefined], () => undefined));
  assert.doesNotThrow(() => fn([source, {}], () => ({value: null})));
}
// Free Draw boards: restored for AEE's own assets only.
{
  const {fn} = install().get('ItemPropertiesValidate');
  const dropped = () => ({value: {TranslationX: 1}, status: 'ok', errorDescriptions: {}});
  const board = {CustomDraw: 'OK:abc', CustomDrawSPS: goodRef, OffsetX: 3, OffsetY: -4, MaskPriority: 20, TranslationX: 1};
  const asset = group => ({Name: 'DrawingBoard', Group: {Name: group, Family: 'Female3DCG'}});

  for (const group of ['ItemCanvas1', 'ItemCanvas2', 'ItemCanvas3']) {
    const ret = fn([board, asset(group)], dropped);
    assert.deepEqual(plain(ret.value), {TranslationX: 1, CustomDraw: 'OK:abc', CustomDrawSPS: goodRef, OffsetX: 3, OffsetY: -4, MaskPriority: 20}, `${group} drawing survives validation`);
  }
  // Same field names on someone else's asset are none of our business.
  assert.deepEqual(plain(fn([board, asset('ItemArms')], dropped).value), {TranslationX: 1});
  assert.deepEqual(plain(fn([board, {Name: 'Other', Group: {Name: 'ItemCanvas1'}}], dropped).value), {TranslationX: 1});
  // Hostile payload on our asset: nothing unsafe is restored.
  const hostile = fn([{CustomDraw: 'http://evil/x.png', OffsetX: 'a', MaskPriority: 500}, asset('ItemCanvas1')], dropped);
  assert.deepEqual(plain(hostile.value), {TranslationX: 1, CustomDrawSPS: null});
  // R135 passes the raw board through: hostile fields are removed, good ones are kept as copies.
  const rawBoard = {CustomDraw: 'http://evil/x.png', OffsetX: 'a', OffsetY: 5, MaskPriority: 500};
  const passed = fn([rawBoard, asset('ItemCanvas1')], passThrough(rawBoard));
  assert.deepEqual(plain(passed.value), {TranslationX: 1, OffsetY: 5, CustomDrawSPS: null});
  const goodBoard = fn([board, asset('ItemCanvas1')], passThrough(board));
  assert.deepEqual(plain(goodBoard.value), {TranslationX: 1, CustomDraw: 'OK:abc', CustomDrawSPS: goodRef, OffsetX: 3, OffsetY: -4, MaskPriority: 20});
  assert.notEqual(goodBoard.value.CustomDrawSPS, board.CustomDrawSPS);
  assert.doesNotThrow(() => fn([board, undefined], dropped));
}
// End-to-end regression of the "Invalid appearance update bundle" loop: replay BC's
// ExtendedItemInit() = ItemPropertiesValidate() + NoArch.Init() for a DrawingBoard. Init() re-adds each
// baseline key that is `=== undefined` and returns true; ValidationSanitizeProperties() then flags the
// whole appearance as invalid, the player re-pushes it, the server echoes it back, and so on forever.
{
  const {fn} = install().get('ItemPropertiesValidate');
  const asset = {Name: 'DrawingBoard', Group: {Name: 'ItemCanvas1', Family: 'Female3DCG'}};
  const baseline = {CustomDraw: '', CustomDrawSPS: null, OffsetX: 0, OffsetY: 0, MaskPriority: 99};
    // R135 hands the unregistered fields through untouched; AEE has to clean them.
  const bcValidate = property => () => ({value: {...property}, status: 'ok', errorDescriptions: {}});
  const extendedItemInit = property => {
    const value = fn([property, asset], bcValidate(property)).value;
    let update = false;
    for (const [name, v] of Object.entries(baseline)) {
      if (value[name] === undefined) { update = true; value[name] = v; }
    }
    return {update, value};
  };

  const states = {
    'empty board': {},
    'baseline board': {...baseline},
    'embedded drawing': {...baseline, CustomDraw: 'OK:abc'},
    'SPS drawing': {...baseline, CustomDrawSPS: goodRef},
    'moved board': {...baseline, CustomDraw: 'OK:abc', OffsetX: 12, OffsetY: -8, MaskPriority: 40},
  };
  for (const [label, property] of Object.entries(states)) {
    // A never-initialized board ({}) legitimately gets its offsets/priority filled in once; every board that
    // already carries the baseline keys, and any board that was initialized before, must stay "unmodified".
    const first = extendedItemInit(property);
    if (label !== 'empty board') assert.equal(first.update, false, `${label}: a valid board must not be reported as modified`);
    const second = extendedItemInit(first.value);
    assert.equal(second.update, false, `${label}: an initialized board must not be reported as modified again`);
    assert.deepEqual(plain(second.value), plain(first.value), `${label}: stable across loads`);
  }
  // A genuinely invalid drawing is still reported once, then settles on the sanitized board.
  const hostile = extendedItemInit({...baseline, CustomDraw: 'http://evil/x.png'});
  assert.equal(hostile.update, true, 'hostile CustomDraw is still reported as invalid');
  assert.equal(extendedItemInit(hostile.value).update, false, 'and the sanitized board is stable afterwards');
}
console.log('r135 property compat: ok');
