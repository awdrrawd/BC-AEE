import bcAeeModSdk from '@/modsdk';
import {sanitizeFreeDrawProperties, sanitizeHideOverride, sanitizeLayerOverrides} from '@/core/propertySanitize';
import {DRAW_ASSET, DRAW_GROUPS} from '@/components/mask-system/constants';
import {drawImageSource} from '@/components/mask-system/freeDraw/drawSource';
import {readDrawRef} from '@/components/mask-system/freeDraw/spsDrawing';

/**
 * BC-R135-COMPAT
 *
 * ItemPropertiesValidate() is wired into ExtendedItemInit(), ValidationSanitizeProperties() (every
 * received appearance) and ItemPropertiesDecompress(). R134 dropped every field without a PropertyData
 * entry, which erased AEE's LayerOverrides, wceOverrideHide and the Free Draw board fields
 * (CustomDraw, CustomDrawSPS, OffsetX, OffsetY, MaskPriority).
 *
 * R135 instead copies such fields through unchanged (a TODO in BC says it may become an error once
 * PropertyData is complete). Nothing is lost any more, but nothing is checked either, and the source
 * can be another player's appearance. So after the native validation we always replace these fields
 * with the result of our own sanitizers (core/propertySanitize.ts), and delete them when they do not
 * pass. The Free Draw fields are handled for AEE's own board assets only.
 *
 * Remove when: PropertyData gains validated entries for these fields.
 */
const FREE_DRAW_KEYS = ['CustomDraw', 'CustomDrawSPS', 'OffsetX', 'OffsetY', 'MaskPriority'] as const;

export function installPropertyCompatHooks() {
  bcAeeModSdk.hookFunction('ItemPropertiesValidate', 5, (args, next) => {
    const ret = next(args);
    try {
      const source = args[0] as Record<string, unknown> | null | undefined;
      const family = (args[1] as {Group?: {Family?: string}} | undefined)?.Group?.Family ?? 'Female3DCG';
      const value = ret?.value as Record<string, unknown> | undefined;
      if (!value || !source || typeof source !== 'object') return ret;

      if (source.LayerOverrides !== undefined || value.LayerOverrides !== undefined) {
        const layers = sanitizeLayerOverrides(source.LayerOverrides);
        if (layers) value.LayerOverrides = layers;
        else delete value.LayerOverrides;
      }
      if (source.wceOverrideHide !== undefined || value.wceOverrideHide !== undefined) {
        const hide = sanitizeHideOverride(source.wceOverrideHide, name => !!AssetGroupGet(family as IAssetFamily, name as AssetGroupName));
        if (hide) value.wceOverrideHide = hide;
        else delete value.wceOverrideHide;
      }

      const asset = args[1] as {Name?: string; Group?: {Name?: string}} | undefined;
      if (asset?.Name === DRAW_ASSET && DRAW_GROUPS.includes(asset.Group?.Name as never)) {
        const restored = sanitizeFreeDrawProperties(source, {
          isDrawSource: v => drawImageSource(v) !== null,
          readSpsRef: props => readDrawRef(props) as unknown as Record<string, unknown> | null,
        });
        for (const key of FREE_DRAW_KEYS) {
          if (key in restored) value[key] = restored[key];
          else delete value[key];
        }
      }
    } catch (error) {
      console.warn('[AEE] ItemPropertiesValidate compat restore failed:', error);
    }
    return ret;
  });
}
