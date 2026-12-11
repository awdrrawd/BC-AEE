import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Runs src/core/bcImageCache.ts against simulated BC globals (ImageCache / CachedImage).
const source = ts.transpileModule(
  fs.readFileSync(new URL('../src/core/bcImageCache.ts', import.meta.url), 'utf8'),
  {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}},
).outputText;

function load(globals) {
  const exports = {};
  const context = vm.createContext({exports, require: () => ({reportOnce() {}}), Date, console, Symbol, Map, Array, Error, CommonTime: () => Date.now(), ...globals});
  vm.runInContext(source, context);
  return {mod: exports, context};
}
const img = (width, complete = true) => ({width, height: width, naturalWidth: complete ? width : 0, complete, src: 'x'});

// ---------------------------------------------------------------- ImageCache
class CachedImage {
  constructor(cache, url) { this.cache = cache; this.url = url; this.state = 'uncached'; this.data = null; this.lastUsed = 0; }
  async _load() { if (this.state === 'uncached') this.state = 'loading'; }
  unload() { this.data?.close(); this.data = null; this.state = 'uncached'; }
  isLoaded() { return this.state === 'loaded'; }
  isLoading() { return this.state === 'loading'; }
  isDoneLoading() { return this.state === 'loaded' || this.state === 'failed'; }
}
class ImageCache {
  constructor() { this.cache = new Map(); }
  has(url) { return !!this.cache.get(url); }
  get(url) {
    let image = this.cache.get(url);
    if (!image) { image = new CachedImage(this, url); this.cache.set(url, image); }
    image._load();
    return image;
  }
  delete(url) { const known = this.cache.get(url); if (!known) return; known.unload(); this.cache.delete(url); }
}
{
  const drawCache = new ImageCache();
  const {mod} = load({DrawImageCache: drawCache, GLDrawImageCache: new ImageCache()});

  assert.equal(mod.isImagePending('x.png'), false, 'unknown URL is not pending');
  assert.equal(mod.getLoadedImage('x.png'), null, 'first lookup only starts the load');
  assert.equal(mod.isImagePending('x.png'), true);
  const entry = drawCache.cache.get('x.png');
  entry.state = 'loaded'; entry.data = {width: 80, close() {}};
  assert.equal(mod.getLoadedImage('x.png').width, 80, 'ImageBitmap is returned once loaded');
  assert.equal(mod.isImagePending('x.png'), false);

  // Injecting a generated mask: BC reads DrawImageCache.get(url) → isLoaded()/data.
  const mask = img(256);
  mod.seedDrawImage('mask.png', mask);
  const seeded = drawCache.get('mask.png');
  assert.equal(seeded.isLoaded(), true);
  assert.equal(seeded.data, mask);
  assert.doesNotThrow(() => drawCache.delete('mask.png'), 'BC purge must not call bitmap.close() on an <img>');
  assert.equal(drawCache.has('mask.png'), false);

  // Not decoded yet → BC sees "not loaded" (empty mask for this frame), then flips once decoded.
  const late = img(0, false);
  mod.seedDrawImage('late.png', late);
  assert.equal(drawCache.get('late.png').isLoaded(), false);
  Object.assign(late, {complete: true, naturalWidth: 64, width: 64});
  mod.seedDrawImage('late.png', late);
  assert.equal(drawCache.get('late.png').isLoaded(), true);

  // Seeding over a real entry frees its bitmap first.
  const real = drawCache.get('real.png');
  let closed = false;
  real.state = 'loaded'; real.data = {close() { closed = true; }};
  mod.seedDrawImage('real.png', mask);
  assert.equal(closed, true);
}

// Texture upload records the image size and binds the texture before uploading.
{
  const {mod} = load({});
  const calls = [];
  const gl = {TEXTURE_2D: 3553, RGBA: 6408, UNSIGNED_BYTE: 5121,
    bindTexture: (...a) => calls.push(['bind', ...a]), texImage2D: (...a) => calls.push(['tex', ...a])};
  const info = {width: 1, height: 1, texture: 'T'};
  mod.uploadImageToTexture(gl, img(64), info);
  assert.deepEqual([info.width, info.height], [64, 64]);
  assert.deepEqual(calls.map(c => c[0]), ['bind', 'tex']);
}

console.log('BC image-cache access (ImageCache lookups, seeding, texture upload) passed.');
