import {reportOnce} from '@/core/reportError';
// Access to BC's image caches (R133+).
//
// `GLDrawImageCache` keeps GL texture data and `DrawImageCache` keeps ImageBitmaps.
// Both are `ImageCache` instances whose `get(url)` returns a `CachedImage`
// (state machine + `.data`). `DrawGetImage` returns an ImageBitmap (or undefined
// while loading) and `GLDrawLoadTextureAlphaMask` reads mask images from
// `DrawImageCache`.

type AnyRecord = Record<string, unknown>;
const win = globalThis as unknown as AnyRecord;

/** The subset of BC's `CachedImage` that this module relies on. */
interface CachedImageLike {
  state: string;
  data: unknown;
  lastUsed: number;
  isLoaded(): boolean;
  isLoading(): boolean;
  isDoneLoading(): boolean;
}

/** The subset of BC's `ImageCache` that this module relies on. */
interface ImageCacheLike {
  cache: Map<string, unknown>;
  has(url: string): boolean;
  get(url: string): CachedImageLike;
}

/**
 * An image BC can draw. At runtime this is an `ImageBitmap`; the type stays
 * `HTMLImageElement` because AEE also feeds its own generated <img> elements
 * through the same paths. Both expose `width`/`height` and work with
 * `CanvasRenderingContext2D#drawImage`; only `naturalWidth/Height` are missing
 * on bitmaps, and every caller already falls back to `width/height`.
 */
export type BcDrawable = HTMLImageElement;

function imageCache(name: 'DrawImageCache' | 'GLDrawImageCache'): ImageCacheLike | undefined {
  const cache = win[name] as Partial<ImageCacheLike> | undefined;
  return cache && typeof cache.has === 'function' && typeof cache.get === 'function'
    ? cache as ImageCacheLike : undefined;
}

function nowMs(): number {
  try { return typeof CommonTime === 'function' ? CommonTime() : Date.now(); } catch { return Date.now(); }
}

/**
 * The decoded pixels of an already-loaded image, or null when it isn't ready.
 *
 * Reads DrawImageCache. Note `ImageCache#get` starts loading unknown URLs,
 * so the first call for a URL returns null and a later one succeeds.
 */
export function getLoadedImage(url: string): BcDrawable | null {
  const entry = imageCache('DrawImageCache')?.get(url);
  return entry?.isLoaded() && entry.data ? entry.data as BcDrawable : null;
}

/**
 * True while BC is still loading `url` into one of its draw caches.
 * Unknown URLs (never requested, or already purged) are NOT pending.
 */
export function isImagePending(url: string): boolean {
  for (const name of ['GLDrawImageCache', 'DrawImageCache'] as const) {
    const cache = imageCache(name);
    if (cache?.has(url) && !cache.get(url).isDoneLoading()) return true;
  }
  return false;
}

/** Marker for entries we put into BC's cache ourselves. */
const SEEDED = Symbol('aeeSeeded');

/**
 * Make `DrawImageCache.get(url)` return `image` (once decoded).
 *
 * `GLDrawLoadTextureAlphaMask` reads mask layers straight from DrawImageCache,
 * so this is the only place to inject our generated mask images. The entry is
 * a duck-typed `CachedImage` whose `unload()` is a no-op on purpose: BC's own
 * dispose callback calls `bitmap.close()`, which an <img> does not have.
 * BC's periodic purge may drop the entry; callers simply seed again on the
 * next build.
 */
export function seedDrawImage(url: string, image: HTMLImageElement): void {
  const cache = imageCache('DrawImageCache');
  if (!cache) return;
  const ready = image.complete && image.naturalWidth > 0;
  const state = ready ? 'loaded' : 'loading';
  const existing = cache.cache.get(url) as (CachedImageLike & {[SEEDED]?: boolean; unload?: () => void}) | undefined;
  if (existing && !existing[SEEDED]) {
    try { existing.unload?.(); } catch (error) { reportOnce('seedDrawImage: unloading the previous cache entry threw', error); }
  }
  const entry = {
    [SEEDED]: true,
    cache, url, state,
    data: ready ? image : null,
    lastUsed: nowMs(),
    _generation: 0,
    async _load() { /* already provided by us */ },
    unload() { /* keep: see doc comment */ },
    _dispose() { /* keep */ },
    isAsset() { return false; },
    isLoaded() { return this.state === 'loaded'; },
    isLoading() { return this.state === 'loading'; },
    isDoneLoading() { return this.state === 'loaded'; },
    isFailing() { return false; },
  };
  cache.cache.set(url, entry);
}

/** Upload an <img> into a GL texture and record its size. */
export function uploadImageToTexture(
  gl: WebGL2RenderingContext | WebGLRenderingContext,
  image: HTMLImageElement,
  info: {width: number; height: number; texture: WebGLTexture},
): void {
  info.width = image.width;
  info.height = image.height;
  gl.bindTexture(gl.TEXTURE_2D, info.texture);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  } catch (error) {
    if (error instanceof Error && error.name === 'SecurityError') {
      console.error(`[AEE] Failed to upload image "${image.src.slice(0, 64)}":`, error);
    } else {
      throw error;
    }
  }
}
