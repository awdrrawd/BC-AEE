/**
 * BC-R135-COMPAT
 *
 * R135 changed DrawCharacter's fifth parameter from `IsHeightResizeAllowed?: boolean` into an options
 * object (`{respectHeightRatio, destCanvas, drawAvatar, drawName, drawArousalMeter, ...}`). The old
 * `(C, X, Y, Zoom, boolean, destCanvas)` form is still accepted, so callers can use either one:
 * AppearanceRun and DialogDraw now pass the object, older callers and other mods still pass a boolean.
 *
 * Reading `args[4] === true` therefore breaks for the object form: `{drawZones: true}` is not `true`,
 * so AEE used HeightRatio 1 for a character BC draws with its real HeightRatio, and the free-draw
 * overlay and the layer picker landed in the wrong place. This helper reads both forms the way BC does.
 *
 * Remove when: BC drops the legacy boolean signature and every AEE caller can read the options directly.
 */
export interface DrawCharacterView {
  /** BC's `respectHeightRatio` (defaults to true; an explicit false or any other falsy non-undefined value means 1). */
  respectHeightRatio: boolean;
  /** False when the character is drawn onto something other than the main canvas (previews, snapshots). */
  onMainCanvas: boolean;
  /** False for calls that only draw the name, meter or overlay. */
  drawAvatar: boolean;
}

function isOptionsObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveDrawCharacterArgs(args: readonly unknown[]): DrawCharacterView {
  const options = args[4];
  if (isOptionsObject(options)) {
    const destCanvas = options.destCanvas ?? undefined;
    return {
      respectHeightRatio: options.respectHeightRatio === undefined ? true : !!options.respectHeightRatio,
      onMainCanvas: destCanvas === undefined || destCanvas === MainCanvas,
      drawAvatar: options.drawAvatar === undefined ? true : !!options.drawAvatar,
    };
  }
  const legacyCanvas = args[5];
  return {
    respectHeightRatio: options === undefined ? true : !!options,
    onMainCanvas: legacyCanvas === undefined || legacyCanvas === null || legacyCanvas === MainCanvas,
    drawAvatar: true,
  };
}
