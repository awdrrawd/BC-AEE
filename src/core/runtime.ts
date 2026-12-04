import type {MirrorCopyFlags, PendingTransform, PickerContext} from '@/core/types';

type ColorPickerLiveChange = (hex: string, preview?: boolean) => void;
/**
 * Puts the colour being edited back to the game's own default. `hex` is the resulting colour when it is a plain
 * hex value, or null when the game keeps a non-hex value such as `Default`.
 */
export type ColorPickerReset = () => { hex: string | null; opacityPct: number } | null;
type HoverFlashData = { item: Item; overrides: Map<number, number> };

export interface Runtime {
  currentRenderChar: Character | null;
  itemColorChar: Character | null;
  itemColorItem: Item | null;
  itemColorDirty: boolean;
  pickerContext: PickerContext | null;
  colorPickerLiveChange: ColorPickerLiveChange | null;
  colorPickerReset: ColorPickerReset | null;
  colorPickerInitialHex: string;
  colorPickerAlpha: number;
  offsetPreview: { x: number; y: number } | null;
  hoverLayerIdx: string | null;
  panelHoverLayerIdx: string | null;
  hoverCooldownUntil: number;
  hoverHighlightAnimFrame: number | null;
  hoverHighlightStartTime: number | null;
  hoverFlashData: HoverFlashData | null;
  hoverCharFlashData: HoverFlashData | null;
  hoverCharCharacter: Character | null;
  hoverCharActive: boolean;
  hoverCharGroup: string | null;
  hoverCharHiddenGroup: Set<string>;
  hoverCharAnimFrame: number | null;
  hoverCharTimer: number | null;
  hoverCharStartTime: number | null;
  hoverTryOnActive: boolean;
  hoverTryOnGroup: AssetGroupName | null;
  hoverTryOnAsset: string | null;
  hoverTryOnBackup: Item | null;
  hoverTryOnRestraint: boolean;
  hoverTryOnCharacter: Character | null;
  pendingTransform: PendingTransform | null;
  pendingTransformApplied: number;
  activeSkewTransform: PendingTransform | null;
  mirrorCopyFlags: MirrorCopyFlags | null;
  lastMatrixData: Float32Array | null;
  lastMatrixLocation: WebGLUniformLocation | null;
  lastGl: WebGL2RenderingContext | null;
  originalUniformMatrix4fv: typeof WebGL2RenderingContext.prototype.uniformMatrix4fv | null;
  originalDrawArrays: typeof WebGL2RenderingContext.prototype.drawArrays | null;
  bgImageEl: HTMLImageElement | null;
  bgImageUrl: string | null;
  bgImageObjectUrl: string | null;
  originalCanvasDrawImage: typeof CanvasRenderingContext2D.prototype.drawImage | null;
  inAppearanceRun: boolean;
  currentDrawLayerItem: Item | null;
  currentDrawLayerIndex: number | null;
  /** Set only while an asset's AfterDraw hook runs (canvas-drawn layers such as text). */
  afterDrawContext: { item: Item; layerName: string; layerIndex: number } | null;
  hideRestraints: boolean;
}

export const runtime: Runtime = {
  currentRenderChar: null,
  itemColorChar: null,
  itemColorItem: null,
  itemColorDirty: false,
  pickerContext: null,
  colorPickerLiveChange: null,
  colorPickerReset: null,
  colorPickerInitialHex: '#FFFFFF',
  colorPickerAlpha: 255,
  offsetPreview: null,
  hoverLayerIdx: null,
  panelHoverLayerIdx: null,
  hoverCooldownUntil: 0,
  hoverHighlightAnimFrame: null,
  hoverHighlightStartTime: null,
  hoverFlashData: null,
  hoverCharFlashData: null,
  hoverCharCharacter: null,
  hoverCharActive: false,
  hoverCharGroup: null,
  hoverCharHiddenGroup: new Set<string>(),
  hoverCharAnimFrame: null,
  hoverCharTimer: null,
  hoverCharStartTime: null,
  hoverTryOnActive: false,
  hoverTryOnGroup: null,
  hoverTryOnAsset: null,
  hoverTryOnBackup: null,
  hoverTryOnRestraint: false,
  hoverTryOnCharacter: null,
  pendingTransform: null,
  pendingTransformApplied: 0,
  activeSkewTransform: null,
  mirrorCopyFlags: null,
  lastMatrixData: null,
  lastMatrixLocation: null,
  lastGl: null,
  originalUniformMatrix4fv: null,
  originalDrawArrays: null,
  bgImageEl: null,
  bgImageUrl: null,
  bgImageObjectUrl: null,
  originalCanvasDrawImage: null,
  inAppearanceRun: false,
  currentDrawLayerItem: null,
  currentDrawLayerIndex: null,
  afterDrawContext: null,
  hideRestraints: false,
};
