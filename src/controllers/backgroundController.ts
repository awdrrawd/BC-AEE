import bcAeeModSdk from '@/modsdk';
import {getCanvas, getCanvasRect} from '@/core/bc';
import {mutateState} from '@/core/store';
import {runtime} from '@/core/runtime';
import {getViewSettings, getViewSettingsContext} from '@/core/viewSettings';
import {darken, hexToRgb, rgba} from '@/util/color';
import {clamp} from '@/util/math';
import {openColorPicker} from '@/controllers/uiController';
import {reportOnce} from '@/core/reportError';
import {
  deleteBackgroundBlob,
  imageFileToWebp,
  localBackgroundId,
  localBackgroundUrl,
  readBackgroundBlob,
  writeBackgroundBlob,
} from '@/core/backgroundImageStore';

export function setBgEnabled(enabled: boolean) {
  getViewSettings().bgEnabled.set(enabled);
  saveBgAndRefresh();
}

export function setBgColor(color: string) {
  getViewSettings().bgColor.set(color);
  saveBgAndRefresh();
}

export function setGridEnabled(enabled: boolean) {
  getViewSettings().bgGridEnabled.set(enabled);
  saveBgAndRefresh();
}

export function setGridMode(mode: 'line' | 'checker') {
  getViewSettings().bgGridMode.set(mode);
  saveBgAndRefresh();
}

export function setGridColor(color: string) {
  getViewSettings().bgGridColor.set(color);
  saveBgAndRefresh();
}

export function setGridPx(px: number) {
  getViewSettings().bgGridPx.set(clamp(px || 35, 5, 200));
  saveBgAndRefresh();
}

export function setGridLayer(layer: 'below' | 'above') {
  getViewSettings().bgGridLayer.set(layer);
  saveBgAndRefresh();
}

export function setBgImageEnabled(enabled: boolean) {
  const view = getViewSettings();
  view.bgImgEnabled.set(enabled);
  if (enabled && view.bgImgUrl.get() && runtime.bgImageUrl !== view.bgImgUrl.get()) loadBgImage(view.bgImgUrl.get());
  saveBgAndRefresh();
}

export function setBgImageUrl(url: string) {
  const previousLocalId = localBackgroundId(getViewSettings().bgImgUrl.get());
  getViewSettings().bgImgUrl.set(url);
  mutateState(draft => {
    draft.bg.imageLoaded = false;
  });
  if (previousLocalId && previousLocalId !== localBackgroundId(url)) {
    deleteBackgroundBlob(previousLocalId).catch(error => console.warn('[AEE] Failed to delete background image', error));
  }
  if (url) void loadBgImage(url);
  else {
    if (runtime.bgImageObjectUrl) URL.revokeObjectURL(runtime.bgImageObjectUrl);
    runtime.bgImageEl = null;
    runtime.bgImageUrl = null;
    runtime.bgImageObjectUrl = null;
    saveBgAndRefresh();
  }
}

function currentBackgroundStorageId() {
  return getViewSettingsContext() === 'crafting' ? 'crafting' : 'appearance';
}

export async function setBgImageFile(file: File): Promise<void> {
  if (!file.type.startsWith('image/')) throw new Error('The selected file is not an image');
  const id = currentBackgroundStorageId();
  const blob = await imageFileToWebp(file, 0.95);
  await writeBackgroundBlob(id, blob);
  setBgImageUrl(localBackgroundUrl(id));
}

export function openBgSettings(open?: boolean) {
  mutateState(draft => {
    draft.bg.settingsOpen = open ?? !draft.bg.settingsOpen;
  });
}

export function moveBgSettings(left: number, top: number) {
  mutateState(draft => {
    draft.bg.panelLeft = left;
    draft.bg.panelTop = top;
  });
}

export function openBgColorPicker(kind: 'solid' | 'grid') {
  const view = getViewSettings();
  const initial = kind === 'solid' ? view.bgColor.get() : view.bgGridColor.get();
  openColorPicker(initial, hex => {
    if (kind === 'solid') setBgColor(hex);
    else setGridColor(hex);
  });
}

export function saveBgAndRefresh() {
  const view = getViewSettings();
  const needHook = view.bgEnabled.get() || view.bgGridEnabled.get() || (view.bgImgEnabled.get() && !!view.bgImgUrl.get());
  if (needHook) applyBgHook();
  else removeBgHook();
  try {
    const character = CharacterAppearanceSelection || (CurrentScreen === 'Crafting' ? CraftingPreview : null);
    if (character) CharacterLoadCanvas?.(character);
  } catch (error) {
    // Ignore refresh errors while changing screens.
    reportOnce('background: refresh canvas', error);
  }
}

export async function loadBgImage(url: string) {
  if (runtime.bgImageObjectUrl) {
    URL.revokeObjectURL(runtime.bgImageObjectUrl);
    runtime.bgImageObjectUrl = null;
  }
  runtime.bgImageEl = null;
  runtime.bgImageUrl = url || null;
  mutateState(draft => {
    draft.bg.imageLoaded = false;
  });
  if (!url) return;
  const img = new Image();
  const localId = localBackgroundId(url);
  let source = url;
  if (localId) {
    const blob = await readBackgroundBlob(localId).catch(error => {
      reportOnce('Background image could not be read from IndexedDB', error);
      return null;
    });
    if (runtime.bgImageUrl !== url) return;
    if (!blob) {
      mutateState(draft => { draft.bg.imageLoaded = false; });
      return;
    }
    source = URL.createObjectURL(blob);
    runtime.bgImageObjectUrl = source;
  } else {
    img.crossOrigin = 'anonymous';
  }
  img.onload = () => {
    if (runtime.bgImageUrl !== url) return;
    runtime.bgImageEl = img;
    mutateState(draft => {
      draft.bg.imageLoaded = true;
    });
    saveBgAndRefresh();
  };
  img.onerror = () => {
    if (runtime.bgImageUrl !== url) return;
    runtime.bgImageEl = null;
    mutateState(draft => {
      draft.bg.imageLoaded = false;
    });
  };
  img.src = source;
}

export function drawBgGrid(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, forceLayer?: 'below' | 'above') {
  const view = getViewSettings();
  if (!view.bgGridEnabled.get()) return;
  const layer = forceLayer || view.bgGridLayer.get();
  if (!layer) return;
  ctx.save();
  const rgb = hexToRgb(view.bgGridColor.get() || '#ffffff');
  const opacity = view.bgGridOpacity.get();
  // Every fourth line is drawn a little stronger, so the grid reads at a glance.
  const color = rgba(rgb, opacity);
  const color2 = rgba(rgb, Math.min(1, opacity + 0.15));
  const px = view.bgGridPx.get() || 35;
  const bigPx = px * 4;

  if (view.bgGridMode.get() === 'line') {
    ctx.lineWidth = 1;
    ctx.strokeStyle = color;
    for (let x = 0; x < canvas.width; x += px) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += px) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
    ctx.strokeStyle = color2;
    ctx.lineWidth = 1.5;
    for (let x = 0; x < canvas.width; x += bigPx) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += bigPx) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  } else {
    for (let x = 0; x < canvas.width; x += px) {
      for (let y = 0; y < canvas.height; y += px) {
        const even = (Math.floor(x / px) + Math.floor(y / px)) % 2 === 0;
        ctx.fillStyle = even ? color : rgba(darken(rgb, 60), opacity);
        ctx.fillRect(x, y, px, px);
      }
    }
  }
  ctx.restore();
}

// R133 decodes images to ImageBitmap (DrawImageCache), which has no `.src`, so the
// drawImage hook below can no longer recognise the background by its URL. R133
// draws every room background through DrawRoomBackground(url, ...), so remember
// that URL while it runs and let the drawImage hook use it instead.
let roomBackgroundUrl: string | null = null;
let roomBackgroundHooked = false;

export function installRoomBackgroundHook() {
  if (roomBackgroundHooked || typeof DrawRoomBackground !== 'function') return;
  roomBackgroundHooked = true;
  bcAeeModSdk.hookFunction('DrawRoomBackground' as never, 5, ((args: unknown[], next: (a: unknown[]) => unknown) => {
    roomBackgroundUrl = typeof args[0] === 'string' ? args[0] : null;
    try {
      return next(args);
    } finally {
      roomBackgroundUrl = null;
    }
  }) as never);
}

export function applyBgHook() {
  installRoomBackgroundHook();
  if (runtime.originalCanvasDrawImage) return;
  const originalDrawImage = CanvasRenderingContext2D.prototype.drawImage;
  runtime.originalCanvasDrawImage = originalDrawImage;

  CanvasRenderingContext2D.prototype.drawImage = function (img: CanvasImageSource, ...rest: unknown[]) {
    const drawOriginal = () => Reflect.apply(originalDrawImage, this, [img, ...rest]);
    // This wraps every 2D drawImage on the page, so leave immediately outside the two screens
    // we handle instead of reading img.src (a URL-resolving getter) for each call.
    if (CurrentScreen !== 'Appearance' && CurrentScreen !== 'Crafting') return drawOriginal();
    // R132: <img>.src. R133: ImageBitmap has no src, use the URL DrawRoomBackground is drawing.
    const source = roomBackgroundUrl ?? ('src' in img && typeof img.src === 'string' ? img.src : '');
    const isViewBackground = CurrentScreen === 'Appearance' && source.includes('Backgrounds/Dressing')
      || CurrentScreen === 'Crafting' && source.includes('Backgrounds/CraftingWorkshop');
    if (isViewBackground) {
      const canvas = this.canvas;
      if (canvas?.width > 0 && canvas?.height > 0) {
        const view = getViewSettings();
        const imageUrl = view.bgImgUrl.get();
        if (view.bgImgEnabled.get() && imageUrl && runtime.bgImageUrl !== imageUrl) loadBgImage(imageUrl);
        this.save();
        const solid = view.bgEnabled.get();
        const image = view.bgImgEnabled.get() && runtime.bgImageUrl === imageUrl && runtime.bgImageEl?.complete;
        const hasBg = solid || image;
        if (!hasBg && !view.bgGridEnabled.get()) {
          this.restore();
          return drawOriginal();
        }
        if (solid) {
          this.fillStyle = view.bgColor.get();
          this.fillRect(0, 0, canvas.width, canvas.height);
        }
        if (image) {
          originalDrawImage.call(this, runtime.bgImageEl!, 0, 0, runtime.bgImageEl!.width, runtime.bgImageEl!.height, 0, 0, canvas.width, canvas.height);
        }
        if (!hasBg) drawOriginal();
        if (view.bgGridLayer.get() === 'below') drawBgGrid(this, canvas, 'below');
        this.restore();
        return;
      }
    }
    return drawOriginal();
  } as typeof CanvasRenderingContext2D.prototype.drawImage;
}

export function removeBgHook() {
  if (!runtime.originalCanvasDrawImage) return;
  CanvasRenderingContext2D.prototype.drawImage = runtime.originalCanvasDrawImage;
  runtime.originalCanvasDrawImage = null;
}

export function drawAboveGridIfNeeded() {
  const view = getViewSettings();
  if (!view.bgGridEnabled.get() || view.bgGridLayer.get() !== 'above'
    || (CurrentScreen !== 'Appearance' && CurrentScreen !== 'Crafting')) return;
  const canvas = getCanvas();
  const ctx = canvas?.getContext('2d');
  if (canvas && ctx) drawBgGrid(ctx, canvas, 'above');
}

export function syncViewBackground() {
  const view = getViewSettings();
  const imageUrl = view.bgImgUrl.get();
  if (view.bgImgEnabled.get() && imageUrl && runtime.bgImageUrl !== imageUrl) loadBgImage(imageUrl);
  if (view.bgEnabled.get() || view.bgGridEnabled.get() || (view.bgImgEnabled.get() && !!imageUrl)) applyBgHook();
  else removeBgHook();
}

export function defaultBgSettingsPosition() {
  const rect = getCanvasRect();
  if (!rect) return {left: 360, top: 120};
  return {
    left: rect.left + rect.width * 0.38,
    top: rect.top + rect.height * 0.15,
  };
}
