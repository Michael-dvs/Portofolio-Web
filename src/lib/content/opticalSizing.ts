export type AssetRenderContext =
  | 'experience'
  | 'education'
  | 'innovation'
  | 'credential'
  | 'skill'
  | 'project_logo'
  | 'picker';

export interface AssetCropMargins {
  top: number; // 0..0.45 fraction
  right: number;
  bottom: number;
  left: number;
}

export interface DetectedArtworkBbox {
  left: number;
  top: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  trimmed: boolean;
}

export interface AssetAppearanceSettings {
  autoTrim?: boolean;
  opticalScale?: number; // 0.6..1.4
  alignX?: 'left' | 'center' | 'right';
  alignY?: 'top' | 'center' | 'bottom';
  crop?: AssetCropMargins | null;
  detectedBbox?: DetectedArtworkBbox | null;
}

export interface ContextSizingPreset {
  maxWidth: number;
  maxHeight: number;
  squareHeight: number;
  wideHeight: number;
  defaultAlignX: 'left' | 'center' | 'right';
}

export const CONTEXT_SIZING_PRESETS: Record<AssetRenderContext, ContextSizingPreset> = {
  experience: {
    maxWidth: 144,
    maxHeight: 48,
    squareHeight: 36,
    wideHeight: 28,
    defaultAlignX: 'left',
  },
  education: {
    maxWidth: 144,
    maxHeight: 48,
    squareHeight: 40,
    wideHeight: 30,
    defaultAlignX: 'left',
  },
  innovation: {
    maxWidth: 144,
    maxHeight: 48,
    squareHeight: 34,
    wideHeight: 26,
    defaultAlignX: 'left',
  },
  credential: {
    maxWidth: 96,
    maxHeight: 32,
    squareHeight: 26,
    wideHeight: 20,
    defaultAlignX: 'left',
  },
  skill: {
    maxWidth: 28,
    maxHeight: 28,
    squareHeight: 24,
    wideHeight: 22,
    defaultAlignX: 'center',
  },
  project_logo: {
    maxWidth: 72,
    maxHeight: 64,
    squareHeight: 56,
    wideHeight: 40,
    defaultAlignX: 'left',
  },
  picker: {
    maxWidth: 64,
    maxHeight: 48,
    squareHeight: 36,
    wideHeight: 28,
    defaultAlignX: 'center',
  },
};

export interface ComputedOpticalBox {
  width: number;
  height: number;
  maxWidth: number;
  maxHeight: number;
  alignX: 'left' | 'center' | 'right';
  alignY: 'top' | 'center' | 'bottom';
  objectPosition: string;
}

export function clampOpticalScale(raw: number | undefined | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  return Math.min(1.4, Math.max(0.6, Math.round(raw * 100) / 100));
}

export function normalizeAppearanceSettings(
  raw: unknown,
  defaultAlignX: 'left' | 'center' | 'right' = 'left'
): Required<Pick<AssetAppearanceSettings, 'autoTrim' | 'opticalScale' | 'alignX' | 'alignY'>> & {
  crop: AssetCropMargins | null;
  detectedBbox: DetectedArtworkBbox | null;
} {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const alignX =
    obj.alignX === 'left' || obj.alignX === 'center' || obj.alignX === 'right'
      ? obj.alignX
      : defaultAlignX;
  const alignY =
    obj.alignY === 'top' || obj.alignY === 'center' || obj.alignY === 'bottom'
      ? obj.alignY
      : 'center';

  let crop: AssetCropMargins | null = null;
  if (obj.crop && typeof obj.crop === 'object') {
    const c = obj.crop as Record<string, unknown>;
    const top = Math.min(0.45, Math.max(0, Number(c.top) || 0));
    const right = Math.min(0.45, Math.max(0, Number(c.right) || 0));
    const bottom = Math.min(0.45, Math.max(0, Number(c.bottom) || 0));
    const left = Math.min(0.45, Math.max(0, Number(c.left) || 0));
    if (top + bottom < 0.85 && left + right < 0.85 && (top > 0 || right > 0 || bottom > 0 || left > 0)) {
      crop = {
        top: Math.round(top * 1000) / 1000,
        right: Math.round(right * 1000) / 1000,
        bottom: Math.round(bottom * 1000) / 1000,
        left: Math.round(left * 1000) / 1000,
      };
    }
  }

  return {
    autoTrim: obj.autoTrim === undefined ? true : Boolean(obj.autoTrim),
    opticalScale: clampOpticalScale(typeof obj.opticalScale === 'number' ? obj.opticalScale : 1),
    alignX,
    alignY,
    crop,
    detectedBbox:
      obj.detectedBbox && typeof obj.detectedBbox === 'object'
        ? (obj.detectedBbox as DetectedArtworkBbox)
        : null,
  };
}

/**
 * Compute optical CSS pixel dimensions for any logo or icon without distorting aspect ratio
 * or relying on CSS transform scaling.
 *
 * Horizontal wordmarks receive calibrated lower height than square/circular emblems so their
 * perceived visual weight harmonizes across the page (e.g. 3:1 LePKom at ~84x28 next to
 * 3.45:1 BNI at ~83x24 and 1:1 Gunadarma at 36x36).
 */
export function computeOpticalBox(params: {
  width: number | null | undefined;
  height: number | null | undefined;
  context: AssetRenderContext;
  appearance?: AssetAppearanceSettings | null;
  isVector?: boolean;
}): ComputedOpticalBox {
  const preset = CONTEXT_SIZING_PRESETS[params.context];
  const norm = normalizeAppearanceSettings(params.appearance, preset.defaultAlignX);
  const scale = norm.opticalScale;

  const intrinsicW = params.width && params.width > 0 ? params.width : 1;
  const intrinsicH = params.height && params.height > 0 ? params.height : 1;
  const aspect = Math.min(8, Math.max(0.2, intrinsicW / intrinsicH));

  // Interpolate target height smoothly between square/tall emblems (aspect <= 1.2)
  // and wide horizontal wordmarks (aspect >= 2.2)
  const t = Math.min(1, Math.max(0, (aspect - 1.2) / 1.0));
  const baseHeight = preset.squareHeight + (preset.wideHeight - preset.squareHeight) * t;

  let targetHeight = baseHeight * scale;
  let targetWidth = targetHeight * aspect;

  // Prevent excessive upscaling of low-resolution raster images (> 2x intrinsic)
  if (!params.isVector && params.width && params.height) {
    const maxRasterW = params.width * 2;
    const maxRasterH = params.height * 2;
    if (targetWidth > maxRasterW || targetHeight > maxRasterH) {
      const downFactor = Math.min(maxRasterW / targetWidth, maxRasterH / targetHeight);
      targetWidth *= downFactor;
      targetHeight *= downFactor;
    }
  }

  // Clamp cleanly within context layout boundaries while preserving exact aspect ratio
  const effectiveMaxW = preset.maxWidth;
  const effectiveMaxH = preset.maxHeight;
  if (targetWidth > effectiveMaxW) {
    const factor = effectiveMaxW / targetWidth;
    targetWidth = effectiveMaxW;
    targetHeight *= factor;
  }
  if (targetHeight > effectiveMaxH) {
    const factor = effectiveMaxH / targetHeight;
    targetHeight = effectiveMaxH;
    targetWidth *= factor;
  }

  const width = Math.max(12, Math.round(targetWidth * 10) / 10);
  const height = Math.max(12, Math.round(targetHeight * 10) / 10);

  return {
    width,
    height,
    maxWidth: effectiveMaxW,
    maxHeight: effectiveMaxH,
    alignX: norm.alignX,
    alignY: norm.alignY,
    objectPosition: `${norm.alignX} ${norm.alignY}`,
  };
}
