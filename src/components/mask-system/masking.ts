// Shared image injection + cache busting for every mask (single glove + the
// three free-draw masks). Ported from the userscript's section 0.

import bcAeeModSdk from '@/modsdk';
import {NAKED_DATAURL} from './assets';
import {LRUCache} from './lruCache';
import {installTransformedMaskHooks} from './transformedMasks';
import {refreshCharactersForLegacyImage, seedDrawImage, setLegacyGlImage, uploadImageToTexture, usesImageCache} from '@/core/bcImageCompat';
import {reportOnce} from '@/core/reportError';
import {
  DRAW_GROUP_PREFIX,
  MASK_IMAGE_CACHE_SIZE,
  MASK_TEXTURE_CACHE_SIZE,
  SG_MASK_GROUP,
  isDrawMaskGroupName,
} from './constants';

type MaskProvider = string | (() => string);

// providers[key] = dataURL string or () => dataURL; matched with url.includes(key).
export const MaskImageProviders: Record<string, MaskProvider> = {};

// BC adds `textureCache` / `maskCache` onto the GL context; not in the WebGL types.
type BCGLContext = (WebGL2RenderingContext | WebGLRenderingContext) & {
  textureCache?: Map<string, {width: number; height: number; texture: WebGLTexture}>;
  maskCache?: Map<string, unknown>;
};

let LastGL: BCGLContext | null = null;
// BC draw functions may become available at different points during startup.
// Track each hook independently so one early function cannot make us skip the
// other two permanently.
let glLoadImageHooked = false;
let drawGetImageHooked = false;
let glAppearanceBuildHooked = false;
let maskSeedHooked = false;

function transparentPx(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c.toDataURL('image/png');
}
export const TRANSPARENT_DATAURL = transparentPx();

type TexInfo = {width: number; height: number; texture: WebGLTexture; ready?: boolean};

// Content-keyed caches. A given mask image is decoded once and every later
// bind is SYNCHRONOUS — no transparent frame, no async
// `DrawRefreshCharacterForImage` rebuild loop, i.e. no flicker. Each distinct
// image (per-character drawing / glove side) gets its own persistent texture, so
// characters never collide on BC's URL-keyed cache. (Only the COMBINED mask is
// re-computed per build — see the GLDrawAppearanceBuild hook.)
//
// Both caches are keyed by CONTENT (dataURL), which changes on every edit, so
// they're bounded with LRU eviction rather than left to grow forever over a
// long session. Eviction only drops the oldest entry once the cap is
// exceeded, so an active edit's own entries are never at risk of being the
// one evicted (it's always the most-recently-touched).
const ourImageCache = new LRUCache<string, HTMLImageElement>(MASK_IMAGE_CACHE_SIZE);
const ourTexCache = new WeakMap<BCGLContext, LRUCache<string, TexInfo>>();

function texCacheFor(gl: BCGLContext): LRUCache<string, TexInfo> {
  let m = ourTexCache.get(gl);
  if (!m) {
    // Evicted textures must be released on the GPU, not just dropped from the
    // JS-side map, or every distinct drawing ever shown leaks a WebGLTexture.
    m = new LRUCache<string, TexInfo>(MASK_TEXTURE_CACHE_SIZE, (_key, ti) => {
      try { gl.deleteTexture(ti.texture); } catch (error) { reportOnce('masking: gl.deleteTexture threw', error); }
    });
    ourTexCache.set(gl, m);
  }
  return m;
}
// R133 removed DrawRefreshCharacterForImage. On R133 the mask is only ever
// built once the image is ready, so flag every character that wears one of our
// masks for a redraw instead.
function refreshCharactersAfterDecode(img: HTMLImageElement) {
  try {
    if (!usesImageCache()) { refreshCharactersForLegacyImage(img); return; }
    for (const c of Character) if (characterUsesOurMasks(c)) c.MustDraw = true;
  } catch (error) { reportOnce('mask: flag characters after decode', error); }
}

function ensureDecoded(dataUrl: string): HTMLImageElement {
  let img = ourImageCache.get(dataUrl);
  if (!img) {
    img = new Image();
    ourImageCache.set(dataUrl, img);
    // Fires once per NEW image; the ensuing rebuild binds synchronously.
    img.addEventListener('load', () => refreshCharactersAfterDecode(img!));
    img.addEventListener('error', () => console.error('[AEE Mask] 遮罩圖片載入失敗'));
    img.src = dataUrl;
  }
  return img;
}

// Resolve the dataURL for one of OUR mask URLs, or null if `url` is not ours.
function resolveMaskDataUrl(url: string): string | null {
  let dataUrl: string | null = null;
  for (const name in MaskImageProviders) {
    if (url.includes(name)) {
      const p = MaskImageProviders[name];
      // A throwing provider must NOT propagate: this runs inside the mask
      // build → an uncaught throw here takes down the whole
      // character draw (screen fails to load). Swallow → transparent fallback.
      try {
        dataUrl = typeof p === 'function' ? p() : p;
      } catch (e) {
        console.error('[AEE Mask] 遮罩 provider 例外，改用透明：', e);
        dataUrl = TRANSPARENT_DATAURL;
      }
      if (dataUrl) break;
    }
  }
  return dataUrl;
}

// R133 only. GLDrawLoadTextureAlphaMask no longer goes through GLDrawLoadImage;
// it reads each mask layer from DrawImageCache. Put our per-content images
// there before BC looks. Entries are re-seeded on every build, so BC purging
// them is harmless; until the <img> has decoded BC just gets an empty mask for
// that frame and the character is redrawn on load.
function seedMaskLayersHook(args: [BCGLContext, number, number, number, number, TextureAlphaMask[] | undefined],
                            next: (a: typeof args) => unknown) {
  LastGL = args[0];
  const layers = args[5];
  if (Array.isArray(layers)) {
    for (const layer of layers) {
      const url = layer?.Url;
      if (typeof url !== 'string') continue;
      const dataUrl = resolveMaskDataUrl(url);
      if (dataUrl) seedDrawImage(url, ensureDecoded(dataUrl));
    }
  }
  return next(args);
}

// GLDrawLoadImage hook: return our per-content injected texture for mask URLs.
// (R132: mask path. R133: only reached if one of our URLs is drawn as a normal layer.)
function glLoadImageHook(args: [BCGLContext, string], next: (a: [BCGLContext, string]) => unknown) {
  const gl = args[0], url = args[1];
  LastGL = gl;

  // BC can call GLDrawLoadImage with a non-string url (e.g. a temp-canvas name
  // that resolved to null); never assume `.includes` exists → pass straight
  // through so we don't crash the whole draw.
  if (typeof url !== 'string') return next(args);

  const dataUrl = resolveMaskDataUrl(url);
  if (!dataUrl) return next(args); // not our asset → original flow

  const cache = texCacheFor(gl);
  const img = ensureDecoded(dataUrl);
  // GLDrawLoadTextureAlphaMask 會繞過我們的回傳值，直接讀取原生的
  // GLDrawImageCache 來判斷圖片是否已就緒（img.width/height）。
  // 我們沒呼叫 next()，原生 GLDrawLoadImage 不會幫我們寫入這個 cache，
  // 必須自己補上，否則 GLDrawImageCache.get(url) 會是 undefined 而炸掉。
  // 無條件覆蓋：這裡的 url 只會匹配到「我們自己的遮罩資產」，img 一定是我們
  // 解好的正確內容。若用 !has 當守衛，一旦某次競態下原生先塞了一張 404/壞圖
  // （width 0），之後就永遠不會被覆蓋 → 遮罩靜默失效。
  // (R132 only — R133's ImageCache has no `set`, and its mask path is fed by
  // seedMaskLayersHook instead.)
  if (!usesImageCache()) setLegacyGlImage(url, img);
  let ti = cache.get(dataUrl);
  if (ti) {
    if (!ti.ready && img.complete && img.naturalWidth) { // deferred upload once decoded
      gl.bindTexture(gl.TEXTURE_2D, ti.texture);
      uploadImageToTexture(gl, img, ti);
      ti.ready = true;
    }
    return ti;
  }

  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  ti = {width: 1, height: 1, texture: tex};
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  if (img.complete && img.naturalWidth) {
    uploadImageToTexture(gl, img, ti);
    ti.ready = true;
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  }
  cache.set(dataUrl, ti);
  return ti;
}

// Does this character wear any of OUR masks (single glove / free-draw masks)?
function characterUsesOurMasks(C: Character | null): boolean {
  if (!C || !Array.isArray(C.Appearance)) return false;
  return C.Appearance.some(it => {
    const n = it?.Asset?.Group?.Name as string | undefined;
    return n === SG_MASK_GROUP || (typeof n === 'string' && isDrawMaskGroupName(n));
  });
}

// Clear ONLY the combined-mask cache (keeps source textures), forcing BC to
// re-combine this build from our per-content source textures.
function clearMaskCaches() {
  try {
    if (LastGL?.maskCache) LastGL.maskCache.clear();
    if (typeof GLDrawCanvas !== 'undefined' && GLDrawCanvas && GLDrawCanvas.getContext) {
      const gl2 = (GLDrawCanvas.getContext('webgl2') || GLDrawCanvas.getContext('webgl')) as BCGLContext | null;
      if (gl2 && gl2 !== LastGL && gl2.maskCache) gl2.maskCache.clear();
    }
  } catch (error) { reportOnce('mask: clear GL mask caches', error); }
}

// 2D item-menu preview thumbnails go through DrawGetImage. We inject our own
// preview image when a URL matches a registered rule. Free-draw groups show the
// naked-space preview; single glove shows the glove picture ONLY for its base
// item thumbnail (its 6 typed options stay text-only).
export interface PreviewRule {
  match: (src: string) => boolean;
  url: () => string;
}
const previewRules: PreviewRule[] = [
  {match: (src) => src.includes(DRAW_GROUP_PREFIX), url: () => NAKED_DATAURL}, // ItemCanvas1/2/3 (hidden *Mask groups have no preview)
];
export function addPreviewRule(rule: PreviewRule) { previewRules.push(rule); }

const previewImgCache = new Map<string, HTMLImageElement>();

function drawGetImageHook(args: [string], next: (a: [string]) => unknown) {
  const src = args[0];
  if (typeof src === 'string' && src.indexOf('Preview') >= 0) {
    for (const rule of previewRules) {
      if (rule.match(src)) {
        let im = previewImgCache.get(src);
        if (!im) { im = new Image(); im.src = rule.url(); previewImgCache.set(src, im); }
        // R133's DrawGetImage returns undefined until an image is ready and
        // callers just test truthiness; R132 callers expect an <img> always.
        if (usesImageCache() && !(im.complete && im.naturalWidth > 0)) return undefined;
        return im;
      }
    }
  }
  return next(args);
}

// Which character BC is currently building the GL canvas for. Mask providers
// read this so each character gets ITS OWN mask shape (BC caches textures by
// URL globally, so we bust + reload per build). Null outside a build.
let buildingChar: Character | null = null;
export function getBuildingChar(): Character | null { return buildingChar; }

export function installImageHooks(): boolean {
  installTransformedMaskHooks();
  if (!glLoadImageHooked && typeof GLDrawLoadImage === 'function') {
    bcAeeModSdk.hookFunction('GLDrawLoadImage', 10, glLoadImageHook as never);
    glLoadImageHooked = true;
  }
  if (!maskSeedHooked && usesImageCache() && typeof GLDrawLoadTextureAlphaMask === 'function') {
    bcAeeModSdk.hookFunction('GLDrawLoadTextureAlphaMask', 10, seedMaskLayersHook as never);
    maskSeedHooked = true;
  }
  if (!drawGetImageHooked && typeof DrawGetImage === 'function') {
    bcAeeModSdk.hookFunction('DrawGetImage', 10, drawGetImageHook as never);
    drawGetImageHooked = true;
  }
  // Track the character being built; for characters that use our masks, force a
  // per-character re-combine (source textures stay cached → no flicker).
  if (!glAppearanceBuildHooked && typeof GLDrawAppearanceBuild === 'function') {
    bcAeeModSdk.hookFunction('GLDrawAppearanceBuild', 6, (args, next) => {
      const C = (args as unknown as [Character])[0] ?? null;
      buildingChar = C;
      if (characterUsesOurMasks(C)) clearMaskCaches();
      try { return next(args); } finally { buildingChar = null; }
    });
    glAppearanceBuildHooked = true;
  }
  return glLoadImageHooked && drawGetImageHooked && glAppearanceBuildHooked;
}

// Force a mask re-combine after content changed (edit / glove switch). Source
// textures are content-keyed and stay cached (LRU-bounded, see ourTexCache
// above) so the re-bind is synchronous as long as the entry hasn't been
// evicted; a rare eviction just costs one extra async decode/upload cycle.
export function bustMaskTexture() {
  clearMaskCaches();
}
