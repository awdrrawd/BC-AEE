// Per-character image-provider and mask-shape composites. Both decode each
// character's own Property.CustomDraw/SPS reference; the provider supplies the
// result to the real Vis or Mask companion layer.

import type {AnyProps} from './types';
import {
  PROP_KEY, MASK_IMG_W, MASK_IMG_H, MASK_COMPOSITE_CACHE_SIZE, OVERLAY_IMAGE_CACHE_SIZE,
} from '../constants';
import {MaskImageProviders, TRANSPARENT_DATAURL, bustMaskTexture, getBuildingChar} from '../masking';
import {LRUCache} from '../lruCache';
import {slots, getActiveSession, isSessionPreviewReady, slotComposite, findSlotItem} from './slots';
import {isSlotMasked} from './maskToggle';
import {safeCurrentCharacter} from './currentCharacter';
import {settings} from '@/core/settings';
import {cachedSpsDrawUrl} from './spsDrawing';
import {drawImageSource} from './drawSource';
import {reportOnce} from '@/core/reportError';

// Mask companion shape. During a GL build it must be the BUILDING character's
// drawing (so remote players get their own mask). While locally editing this
// slot, use the live board canvas; otherwise the cached 500×1000 composite of
// that character's Property.CustomDraw (built by renderOverlay).
// The source this character's slot should draw: a valid embedded drawing, else its (already hash-checked) SPS
// drawing. An invalid embedded value never blocks a valid SPS reference sitting next to it.
function overlaySource(p: AnyProps | undefined): string | null {
  const embedded = p?.[PROP_KEY];
  if (typeof embedded === 'string' && embedded && drawImageSource(embedded)) return embedded;
  return cachedSpsDrawUrl(p);
}

slots.forEach((slot) => {
  const drawingImage = () => {
    if (!settings.enableFreeDraw.get()) return TRANSPARENT_DATAURL;
    const cur = safeCurrentCharacter();
    const C = getBuildingChar() || cur;
    const session = getActiveSession();
    if (isSessionPreviewReady(session) && session.slot === slot && C === session.character) {
      return slotComposite(slot);
    }
    const item = C ? findSlotItem(C, slot) : null;
    const p = item?.Property as AnyProps | undefined;
    const source = overlaySource(p);
    if (!source) return TRANSPARENT_DATAURL;
    const offX = (p!.OffsetX as number) || 0, offY = (p!.OffsetY as number) || 0;
    return getOrBuildMaskComposite(source, offX, offY) ?? TRANSPARENT_DATAURL;
  };
  MaskImageProviders[slot.maskAsset] = drawingImage;
  // Vis and Mask are mutually exclusive worn states, so the same source can be
  // supplied directly without any artificial URL/cache namespace.
  MaskImageProviders[`/${slot.visGroup}/${slot.visAsset}`] = drawingImage;
});

const overlayImgCache = new LRUCache<string, HTMLImageElement>(OVERLAY_IMAGE_CACHE_SIZE);

// Once a (remote) drawing finishes decoding, mirror the local-player path: bust
// the combined-mask cache and reload every rendered character so their mask
// shape + visible overlay appear on the very next build. Without this, remote
// characters relied on an incidental redraw happening to run AFTER the async
// decode — which is exactly why "自己沒問題、看別人不穩定": the local player got a
// guaranteed CharacterLoadCanvas on load (ensureSlotCanvasFromProperty), remote
// players got nothing. Runs once per distinct drawing, so the cost is trivial.
function refreshMaskConsumers() {
  setTimeout(() => {
    try {
      bustMaskTexture();
      if (typeof CharacterLoadCanvas !== 'function') return;
      const seen = new Set<number>();
      const list: Character[] = [];
      if (typeof Player !== 'undefined' && Player) list.push(Player);
      if (typeof ChatRoomCharacter !== 'undefined' && Array.isArray(ChatRoomCharacter)) list.push(...ChatRoomCharacter);
      for (const C of list) {
        const key = C?.MemberNumber;
        if (key != null) { if (seen.has(key)) continue; seen.add(key); }
        try { CharacterLoadCanvas(C); } catch (error) { reportOnce('free draw overlay: rebuild canvas', error); }
      }
    } catch (error) { reportOnce('free draw overlay: rebuild character list', error); }
  }, 0);
}

function getOverlayImage(compressed: string): HTMLImageElement {
  let img = overlayImgCache.get(compressed);
  if (!img) {
    img = new Image();
    overlayImgCache.set(compressed, img);
    img.addEventListener('load', refreshMaskConsumers);
    // Only png/webp data URLs ever reach img.src; an invalid source stays an empty (never-loading) image.
    const safe = drawImageSource(compressed);
    if (safe) img.src = safe;
  }
  return img;
}

// 500×1000 mask composites (drawing at its offset), keyed by drawing+offset.
// Content-keyed (changes on every edit), so bounded with LRU eviction rather
// than left to accumulate one entry per edit ever made in the session.
const maskCompositeCache = new LRUCache<string, string>(MASK_COMPOSITE_CACHE_SIZE);
// Exact content identity prevents same-length PNG/LZ payloads with common
// headers from returning another edit's or character's cached mask.
const maskKey = (compressed: string, offX: number, offY: number) => `${offX}|${offY}|${compressed}`;
function getMaskComposite(compressed: string, offX: number, offY: number): string | null {
  return maskCompositeCache.get(maskKey(compressed, offX, offY)) ?? null;
}
// Returns true if newly built.
function ensureMaskComposite(compressed: string, offX: number, offY: number, img: HTMLImageElement): boolean {
  const key = maskKey(compressed, offX, offY);
  if (maskCompositeCache.has(key)) return false;
  const c = document.createElement('canvas');
  c.width = MASK_IMG_W; c.height = MASK_IMG_H;
  c.getContext('2d')!.drawImage(img, offX, offY, MASK_IMG_W, MASK_IMG_H);
  maskCompositeCache.set(key, c.toDataURL('image/png'));
  return true;
}

// Mask shape for the provider: the cached composite, or — if it's missing
// because the drawing hasn't been built by renderOverlay yet OR was evicted from
// the LRU in a busy room — build it synchronously right here as long as the
// image has decoded. Previously the provider returned TRANSPARENT whenever the
// composite wasn't cached, so a remote drawing whose composite hadn't been built
// (or got evicted) rendered with NO mask even though the drawing itself showed —
// the "可以畫圖卻無法遮罩 / 看別人不穩定" symptom. On the first decode the image
// isn't ready yet (returns null → transparent this frame); img.onload then fires
// refreshMaskConsumers to rebuild, so it appears on the next build.
function getOrBuildMaskComposite(compressed: string, offX: number, offY: number): string | null {
  const cached = getMaskComposite(compressed, offX, offY);
  if (cached) return cached;
  const img = getOverlayImage(compressed);
  if (!img.complete || !img.naturalWidth) return null; // still decoding — onload will rebuild
  ensureMaskComposite(compressed, offX, offY, img);
  return getMaskComposite(compressed, offX, offY);
}

export function renderOverlay(C: Character | null) {
  if (!settings.enableFreeDraw.get()) return;
  if (!C || !Array.isArray(C.Appearance)) return;
  const session = getActiveSession();
  for (const slot of slots) {
    const item = findSlotItem(C, slot);
    if (!item) continue;
    const p = item.Property as AnyProps | undefined;
    const source = overlaySource(p);
    const offX = (p?.OffsetX as number) || 0, offY = (p?.OffsetY as number) || 0;
    const editingThis = isSessionPreviewReady(session) && session.slot === slot && C === session.character;

    // Build this character's mask-shape composite (needed by the mask provider,
    // for masked characters too). Skip while locally editing (live shape used).
    if (source && !editingThis) {
      const img = getOverlayImage(source);
      if (img.complete && img.naturalWidth) {
        const fresh = ensureMaskComposite(source, offX, offY, img);
        if (fresh && isSlotMasked(C, slot) && typeof CharacterLoadCanvas === 'function') {
          setTimeout(() => { try { CharacterLoadCanvas(C); } catch (error) { reportOnce('free draw overlay: rebuild masked canvas', error); } }, 0); // rebuild now the shape exists
        }
      }
    }
  }
}
