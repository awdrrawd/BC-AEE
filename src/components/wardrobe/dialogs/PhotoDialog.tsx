import {useEffect, useRef, useState} from 'react';
import {Clipboard, Download, X} from '@/components/wardrobe/icons/Icons';
import {t} from '@/i18n/i18n';
import cn from '@/util/cn';
import {showToast} from '@/util/toast';
import {bundleAppearance, wearBundle} from '@/util/appearanceBundle';
import {CHARACTER_HEIGHT, CHARACTER_WIDTH, drawCharacterTo} from '@/util/characterCanvas';
import {getTargetCharacter} from '@/core/wardrobeStore';
import {downloadBlob} from '@/core/wardrobeFile';
import {
  backgroundColorValue,
  backgroundDisplayName,
  backgroundUrl,
  isColorBackground,
} from '@/util/wardrobeBackground';
import {BACKGROUND_CHOICES, backgroundChoiceLabel} from '@/components/wardrobe/dialogs/backgroundChoices';
import {settings} from '@/core/settings';
import {POSES, getPoseIconUrl} from '@/controllers/viewController';
import {Button} from '@/components/ui/Button';
import {ColorInput, Select} from '@/components/ui/Fields';
import {Dialog} from '@/components/ui/Dialog';
import {clearAppearance} from '@/util/appearanceItems';

type BgMode = 'color' | 'transparent' | 'image';
type PhotoTab = 'background' | 'pose';

const OUTPUT_SCALE = 3;   // 1500 x 3000
const PREVIEW_SCALE = 0.4; // 200 x 400
const IMAGE_CHOICES = BACKGROUND_CHOICES.filter(choice => choice.type === 'image' && choice.path);

let photoSerial = 0;

interface BgOption {
  value: string;
  label: string;
}

// The photo starts from the current wardrobe background, then follows whatever the user picks here.
function initialPhotoBackground() {
  const current = settings.wardrobeBgImage.get();
  const options: BgOption[] = IMAGE_CHOICES.map(choice => ({value: choice.path!, label: backgroundChoiceLabel(choice)}));
  if (isColorBackground(current)) {
    return {mode: 'color' as BgMode, color: backgroundColorValue(current), path: options[0]?.value ?? '', options};
  }
  // An image/url/uploaded background — expose it as the selected option so it renders straight away.
  if (!options.some(option => option.value === current)) {
    options.unshift({value: current, label: backgroundDisplayName()});
  }
  return {mode: 'image' as BgMode, color: '#ffffff', path: current, options};
}

function drawCover(ctx: CanvasRenderingContext2D, image: HTMLImageElement, w: number, h: number) {
  const scale = Math.max(w / image.width, h / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

export function PhotoDialog({onClose}: { onClose: () => void }) {
  const [initial] = useState(initialPhotoBackground);
  const [tab, setTab] = useState<PhotoTab>('background');
  const [bgMode, setBgMode] = useState<BgMode>(initial.mode);
  const [bgColor, setBgColor] = useState(initial.color);
  const [bgPath, setBgPath] = useState(initial.path);
  const [poseIndex, setPoseIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const charRef = useRef<Character | null>(null);
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const renderRef = useRef<(ctx: CanvasRenderingContext2D, scale: number) => void>(() => {});

  // Build a throwaway copy of the target so rendering never touches the real character.
  useEffect(() => {
    const source = getTargetCharacter();
    const character = CharacterLoadSimple(`AeePhoto-${++photoSerial}`);
    charRef.current = character;
    try {
      clearAppearance(character);
      for (const entry of bundleAppearance(source.Appearance)) wearBundle(character, entry);
      CharacterRefresh(character, false, false);
      CharacterLoadCanvas(character);
    } catch (error) {
      console.warn('🐈‍⬛ [AEE] Failed to prepare the photo character', error);
    }

    let frame = requestAnimationFrame(function paint() {
      const canvas = previewRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) renderRef.current(ctx, PREVIEW_SCALE);
      frame = requestAnimationFrame(paint);
    });

    return () => {
      cancelAnimationFrame(frame);
      const character = charRef.current;
      if (character) {
        CharacterDelete(character, false);
        character.Canvas = null;
        character.CanvasBlink = null;
        clearAppearance(character);
      }
      charRef.current = null;
    };
  }, []);

  // Re-pose the throwaway photo character only — the real character on stage is never touched.
  const applyPhotoPose = (index: number) => {
    const pose = POSES[index];
    const character = charRef.current;
    if (!pose || !character) return;
    try {
      CharacterSetActivePose(character, pose.name);
      CharacterRefresh(character, false, false);
      setPoseIndex(index);
    } catch (error) {
      console.warn('🐈‍⬛ [AEE] Failed to apply the photo pose', error);
    }
  };

  // Load the chosen wardrobe background image for compositing.
  useEffect(() => {
    if (bgMode !== 'image' || !bgPath) {
      bgImageRef.current = null;
      return;
    }
    const url = backgroundUrl(bgPath);
    if (!url) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      bgImageRef.current = image;
    };
    image.onerror = () => {
      bgImageRef.current = null;
    };
    image.src = url;
  }, [bgMode, bgPath]);

  function render(ctx: CanvasRenderingContext2D, scale: number) {
    const w = CHARACTER_WIDTH * scale;
    const h = CHARACTER_HEIGHT * scale;
    ctx.clearRect(0, 0, w, h);
    if (bgMode === 'color') {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, w, h);
    } else if (bgMode === 'image' && bgImageRef.current) {
      drawCover(ctx, bgImageRef.current, w, h);
    }
    if (charRef.current) drawCharacterTo(ctx, charRef.current, scale, {blink: false});
  }

  renderRef.current = render; // keep the preview loop pointed at the latest settings

  const buildBlob = (): Promise<Blob | null> => new Promise(resolve => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = CHARACTER_WIDTH * OUTPUT_SCALE;
      canvas.height = CHARACTER_HEIGHT * OUTPUT_SCALE;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      render(ctx, OUTPUT_SCALE);
      canvas.toBlob(resolve, 'image/png');
    } catch (error) {
      console.warn('🐈‍⬛ [AEE] Failed to render the photo', error);
      resolve(null);
    }
  });

  const fileName = () => {
    const date = new Date().toISOString().slice(0, 10);
    const name = (getTargetCharacter().Name || Player?.Name || 'player').replace(/[^\w-]/g, '') || 'player';
    return `aee-photo-${name}-${date}.png`;
  };

  const saveImage = async () => {
    setBusy(true);
    const blob = await buildBlob();
    setBusy(false);
    if (!blob) {
      showToast(t('wardrobe-photo-failed'));
      return;
    }
    downloadBlob(fileName(), blob);
    showToast(t('wardrobe-photo-saved'));
  };

  const copyImage = async () => {
    setBusy(true);
    const blob = await buildBlob();
    if (!blob || typeof ClipboardItem === 'undefined') {
      setBusy(false);
      if (blob) {
        downloadBlob(fileName(), blob); // clipboard images unsupported — fall back to a download
        showToast(t('wardrobe-photo-saved'));
      } else {
        showToast(t('wardrobe-photo-failed'));
      }
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
      showToast(t('wardrobe-photo-copied'));
    } catch (error) {
      console.warn('🐈‍⬛ [AEE] Failed to copy the photo', error);
      downloadBlob(fileName(), blob);
      showToast(t('wardrobe-photo-saved'));
    } finally {
      setBusy(false);
    }
  };

  const modeButton = (mode: BgMode, label: string) => <Button
    density="stage"
    className="h-11 flex-1"
    selected={bgMode === mode}
    onClick={() => setBgMode(mode)}
  >{label}</Button>;

  const tabButton = (value: PhotoTab, label: string) => <Button
    density="stage"
    className="h-11 flex-1"
    selected={tab === value}
    onClick={() => setTab(value)}
  >{label}</Button>;

  return <Dialog onDismiss={onClose} className="h-[660px] w-[860px] p-8">
    <header className="mb-5 flex shrink-0 items-center justify-between">
      <h1 className="text-[32px] text-[#f0eee4]">{t('wardrobe-photo-title')}</h1>
      <Button density="stage"
              className="h-9 w-9"
              onClick={onClose}
              icon={<X className="h-8 w-8"/>}
              aria-label={t('wardrobe-cancel')}
      />
    </header>

    <div className="flex min-h-0 flex-1 gap-6">
      <div
        className="shrink-0 self-start overflow-hidden rounded-lg bg-[repeating-conic-gradient(#3a3a44_0%_25%,#2a2a32_0%_50%)] bg-size-[16px_16px]"
      >
        <canvas
          ref={previewRef}
          width={CHARACTER_WIDTH * PREVIEW_SCALE}
          height={CHARACTER_HEIGHT * PREVIEW_SCALE}
          className="block"
        />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
        <div className="flex shrink-0 gap-2">
          {tabButton('background', t('wardrobe-photo-bg'))}
          {tabButton('pose', t('wardrobe-photo-pose'))}
        </div>

        {tab === 'background' ? <section className="flex shrink-0 flex-col gap-2">
          <div className="flex gap-2">
            {modeButton('color', t('wardrobe-photo-bg-solid'))}
            {modeButton('transparent', t('wardrobe-photo-bg-transparent'))}
            {modeButton('image', t('wardrobe-photo-bg-image'))}
          </div>

          {bgMode === 'color' ? <div className="flex items-center gap-3">
            <ColorInput className="h-11 w-24" value={bgColor} ariaLabel={t('wardrobe-photo-bg-solid')}
                        onColorChange={setBgColor}/>
            <span className="font-mono text-[20px] uppercase text-white/60">{bgColor}</span>
          </div> : null}

          {bgMode === 'image' ? <Select density="stage" className="w-full" value={bgPath}
                                        ariaLabel={t('wardrobe-photo-bg-image')} onValueChange={setBgPath}>
            {initial.options.map(option => <option key={option.value} value={option.value}>
              {option.label}
            </option>)}
          </Select> : null}
        </section> : null}

        {tab === 'pose' ? <section className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="aee-scroll grid min-h-0 flex-1 auto-rows-min grid-cols-4 content-start gap-2 overflow-y-auto pr-1">
            {POSES.map((pose, index) => <button
              key={pose.name}
              type="button"
              data-aee-tooltip={t(pose.labelKey)}
              onClick={() => applyPhotoPose(index)}
              className={cn(
                'flex flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-1.5 transition',
                poseIndex === index
                  ? 'border-(--aee-accent) bg-(--aee-accent-22)'
                  : 'border-white/10 bg-white/5 hover:border-(--aee-accent) hover:bg-(--aee-accent-22)',
              )}
            >
              <img className="block h-14 w-14 object-contain" src={getPoseIconUrl(pose.name)} alt={pose.name}
                   onError={event => {
                     (event.currentTarget as HTMLImageElement).style.display = 'none';
                   }}/>
              <span
                className="w-full overflow-hidden text-ellipsis whitespace-nowrap px-0.5 text-center text-[12px] text-zinc-300">{t(pose.labelKey)}</span>
            </button>)}
          </div>
        </section> : null}

        <div className={cn('mt-auto flex shrink-0 flex-col gap-2', busy && 'pointer-events-none opacity-60')}>
          <Button density="stage" className="h-12" onClick={() => void saveImage()}
                  icon={<Download className="h-5 w-5"/>}>{t('wardrobe-photo-save-image')}</Button>
          <Button density="stage" className="h-12" onClick={() => void copyImage()}
                  icon={<Clipboard className="h-5 w-5"/>}>{t('wardrobe-photo-save-clipboard')}</Button>
        </div>
      </div>
    </div>
  </Dialog>;
}
