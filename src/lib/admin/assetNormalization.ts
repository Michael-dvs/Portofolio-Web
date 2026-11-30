import { createHash } from 'node:crypto';
import sharp from 'sharp';
import {
  type AssetAppearanceSettings,
  type DetectedArtworkBbox,
  normalizeAppearanceSettings,
} from '@/lib/content/opticalSizing';
import {
  type AllowedUploadMime,
  MAX_DECODED_PIXELS,
  validateAndSanitizeSvg,
} from './fileValidation';

export interface NormalizedAssetOutput {
  buffer: Buffer;
  mime: AllowedUploadMime;
  extension: string;
  checksum: string;
  width: number;
  height: number;
  detectedBbox: DetectedArtworkBbox | null;
}

const MAX_NORMALIZED_LOGO_DIMENSION = 1200;
const MAX_NORMALIZED_PORTRAIT_DIMENSION = 1200;
const MAX_NORMALIZED_PHOTO_DIMENSION = 2200;

/**
 * Check whether all 4 corners of an RGBA image are transparent or share a uniform
 * opaque background color (within tolerance) so we only trim genuine outer margins
 * and never crop into full-bleed artwork or intentional white brand elements.
 */
async function inspectCornerBackground(
  imgBuffer: Buffer
): Promise<{ mode: 'transparent' | 'uniform' | 'none'; bg?: { r: number; g: number; b: number; alpha: number } }> {
  const { data, info } = await sharp(imgBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  if (w < 4 || h < 4) return { mode: 'none' };

  const sampleAt = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    return {
      r: data[idx] ?? 0,
      g: data[idx + 1] ?? 0,
      b: data[idx + 2] ?? 0,
      a: data[idx + 3] ?? 255,
    };
  };

  const corners = [
    sampleAt(0, 0),
    sampleAt(w - 1, 0),
    sampleAt(0, h - 1),
    sampleAt(w - 1, h - 1),
  ];

  // 1. Transparent outer margin
  if (corners.every((c) => c.a <= 12)) {
    return { mode: 'transparent', bg: { r: 0, g: 0, b: 0, alpha: 0 } };
  }

  // 2. Conservative uniform opaque margin (e.g. white or solid studio backdrop on all 4 corners)
  const ref = corners[0]!;
  const uniformOpaque = corners.every(
    (c) =>
      c.a >= 245 &&
      Math.abs(c.r - ref.r) <= 10 &&
      Math.abs(c.g - ref.g) <= 10 &&
      Math.abs(c.b - ref.b) <= 10
  );
  if (uniformOpaque) {
    return { mode: 'uniform', bg: { r: ref.r, g: ref.g, b: ref.b, alpha: 1 } };
  }

  return { mode: 'none' };
}

/**
 * Safely normalize a raster logo or icon:
 * - Preserves original buffer untouched (non-destructive).
 * - Applies manual crop ratios if specified.
 * - Otherwise applies conservative automatic transparent/uniform margin trimming when autoTrim is enabled.
 * - Retains a small proportional safety margin (~3%, clamped 2..12px).
 * - Never distorts aspect ratio or upscales low-resolution artwork.
 */
async function normalizeRasterLogoOrIcon(
  originalBuffer: Buffer,
  settings: ReturnType<typeof normalizeAppearanceSettings>,
  outputFormat: 'png' | 'webp',
  assetKind?: string | null
): Promise<NormalizedAssetOutput> {
  // 1. Start from untouched original: auto-orient per EXIF (strips EXIF/GPS), then apply user rotation & flips
  let transformPipeline = sharp(originalBuffer, {
    failOn: 'error',
    limitInputPixels: MAX_DECODED_PIXELS,
  }).rotate();

  if (settings.rotation) {
    transformPipeline = transformPipeline.rotate(settings.rotation);
  }
  if (settings.flipX) {
    transformPipeline = transformPipeline.flop();
  }
  if (settings.flipY) {
    transformPipeline = transformPipeline.flip();
  }

  let workingBuf = await transformPipeline.ensureAlpha().png().toBuffer();
  const postTransformMeta = await sharp(workingBuf).metadata();
  const origW = postTransformMeta.width ?? 1;
  const origH = postTransformMeta.height ?? 1;

  let curW = origW;
  let curH = origH;
  let detectedBbox: DetectedArtworkBbox = {
    left: 0,
    top: 0,
    width: origW,
    height: origH,
    originalWidth: origW,
    originalHeight: origH,
    trimmed: false,
  };

  // 2. Apply canonical visual crop rectangle (0..1 fractions relative to post-rotation/flip image)
  if (settings.cropRect) {
    const left = Math.min(origW - 8, Math.max(0, Math.round(origW * settings.cropRect.x)));
    const top = Math.min(origH - 8, Math.max(0, Math.round(origH * settings.cropRect.y)));
    const cropW = Math.min(origW - left, Math.max(8, Math.round(origW * settings.cropRect.width)));
    const cropH = Math.min(origH - top, Math.max(8, Math.round(origH * settings.cropRect.height)));

    if (left + cropW <= origW && top + cropH <= origH) {
      workingBuf = await sharp(workingBuf)
        .extract({ left, top, width: cropW, height: cropH })
        .png()
        .toBuffer();
      curW = cropW;
      curH = cropH;
      detectedBbox = {
        left,
        top,
        width: cropW,
        height: cropH,
        originalWidth: origW,
        originalHeight: origH,
        trimmed: true,
      };
    }
  } else if (settings.crop) {
    // Legacy percentage margin crop fallback
    const left = Math.round(origW * settings.crop.left);
    const top = Math.round(origH * settings.crop.top);
    const right = Math.round(origW * settings.crop.right);
    const bottom = Math.round(origH * settings.crop.bottom);
    const cropW = Math.max(8, origW - left - right);
    const cropH = Math.max(8, origH - top - bottom);

    if (left + cropW <= origW && top + cropH <= origH) {
      workingBuf = await sharp(workingBuf)
        .extract({ left, top, width: cropW, height: cropH })
        .png()
        .toBuffer();
      curW = cropW;
      curH = cropH;
      detectedBbox = {
        left,
        top,
        width: cropW,
        height: cropH,
        originalWidth: origW,
        originalHeight: origH,
        trimmed: true,
      };
    }
  } else if (settings.autoTrim && settings.mode !== 'photo') {
    // 3. Conservative automatic outer whitespace trimming (Mode B logos/icons only)
    const cornerInfo = await inspectCornerBackground(workingBuf);
    if (cornerInfo.mode !== 'none' && cornerInfo.bg) {
      try {
        const trimmed = await sharp(workingBuf)
          .trim({
            background: cornerInfo.bg,
            threshold: cornerInfo.mode === 'transparent' ? 10 : 12,
          })
          .png()
          .toBuffer({ resolveWithObject: true });

        const trimW = trimmed.info.width;
        const trimH = trimmed.info.height;
        const areaRatio = (trimW * trimH) / (origW * origH);
        const savedMargin =
          origW - trimW >= Math.max(4, origW * 0.04) || origH - trimH >= Math.max(4, origH * 0.04);

        if (trimW >= 8 && trimH >= 8 && areaRatio >= 0.015 && savedMargin) {
          const pad = Math.min(12, Math.max(2, Math.round(Math.max(trimW, trimH) * 0.03)));
          workingBuf = await sharp(trimmed.data)
            .extend({
              top: pad,
              bottom: pad,
              left: pad,
              right: pad,
              background: cornerInfo.bg,
            })
            .png()
            .toBuffer();

          curW = trimW + pad * 2;
          curH = trimH + pad * 2;
          detectedBbox = {
            left: Math.abs(trimmed.info.trimOffsetLeft ?? 0),
            top: Math.abs(trimmed.info.trimOffsetTop ?? 0),
            width: trimW,
            height: trimH,
            originalWidth: origW,
            originalHeight: origH,
            trimmed: true,
          };
        }
      } catch {
        // Retain original safely
      }
    }
  }

  // 4. Context-aware resize (never upscale) & compression preserving alpha transparency
  const maxDim =
    assetKind === 'portrait'
      ? MAX_NORMALIZED_PORTRAIT_DIMENSION
      : settings.mode === 'photo'
        ? MAX_NORMALIZED_PHOTO_DIMENSION
        : MAX_NORMALIZED_LOGO_DIMENSION;
  const webpQuality = settings.mode === 'photo' ? 88 : 92;

  const finalPipeline = sharp(workingBuf).resize({
    width: maxDim,
    height: maxDim,
    fit: 'inside',
    withoutEnlargement: true,
  });

  let outBuffer: Buffer;
  let mime: AllowedUploadMime;
  let extension: string;
  if (outputFormat === 'webp') {
    outBuffer = await finalPipeline.webp({ quality: webpQuality, alphaQuality: 100 }).toBuffer();
    mime = 'image/webp';
    extension = 'webp';
  } else {
    outBuffer = await finalPipeline.png({ compressionLevel: 9 }).toBuffer();
    mime = 'image/png';
    extension = 'png';
  }

  const outMeta = await sharp(outBuffer).metadata();
  const checksum = createHash('sha256').update(outBuffer).digest('hex');

  return {
    buffer: outBuffer,
    mime,
    extension,
    checksum,
    width: outMeta.width ?? curW,
    height: outMeta.height ?? curH,
    detectedBbox,
  };
}

/**
 * Safely normalize a sanitized SVG vector logo or icon WITHOUT rasterizing it:
 * - Re-validates SVG security.
 * - Adjusts viewBox for manual crop or excessive outer whitespace (detected via a fast raster probe).
 * - Preserves crisp vector paths and colors 100%.
 */
async function normalizeSvgLogoOrIcon(
  originalBuffer: Buffer,
  settings: ReturnType<typeof normalizeAppearanceSettings>
): Promise<NormalizedAssetOutput> {
  const sanitized = validateAndSanitizeSvg(originalBuffer);
  let svgText = sanitized.buffer.toString('utf8');

  const vbMatch = svgText.match(
    /\bviewBox\s*=\s*["']\s*([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)[\s,]+(\d*\.?\d+)[\s,]+(\d*\.?\d+)\s*["']/i
  );

  let finalW = sanitized.width ?? 24;
  let finalH = sanitized.height ?? 24;
  let detectedBbox: DetectedArtworkBbox | null = null;

  if (vbMatch) {
    const vbX = Number(vbMatch[1]);
    const vbY = Number(vbMatch[2]);
    const vbW = Number(vbMatch[3]);
    const vbH = Number(vbMatch[4]);

    if (Number.isFinite(vbX) && Number.isFinite(vbY) && vbW > 0 && vbH > 0) {
      let nextX = vbX;
      let nextY = vbY;
      let nextW = vbW;
      let nextH = vbH;
      let changed = false;

      if (settings.crop) {
        nextX = vbX + vbW * settings.crop.left;
        nextY = vbY + vbH * settings.crop.top;
        nextW = Math.max(1, vbW * (1 - settings.crop.left - settings.crop.right));
        nextH = Math.max(1, vbH * (1 - settings.crop.top - settings.crop.bottom));
        changed = true;
      } else if (settings.autoTrim) {
        try {
          // Rasterize a small probe solely to measure excess viewBox whitespace
          const probeSize = 256;
          const probePng = await sharp(sanitized.buffer, { density: 144 })
            .resize({ width: probeSize, height: probeSize, fit: 'inside' })
            .ensureAlpha()
            .png()
            .toBuffer();
          const probeMeta = await sharp(probePng).metadata();
          const pW = probeMeta.width ?? probeSize;
          const pH = probeMeta.height ?? probeSize;

          const trimmed = await sharp(probePng)
            .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 10 })
            .png()
            .toBuffer({ resolveWithObject: true });

          const tW = trimmed.info.width;
          const tH = trimmed.info.height;
          const offL = Math.abs(trimmed.info.trimOffsetLeft ?? 0);
          const offT = Math.abs(trimmed.info.trimOffsetTop ?? 0);

          const savedEnough =
            pW - tW >= Math.max(6, pW * 0.1) || pH - tH >= Math.max(6, pH * 0.1);
          if (tW >= 4 && tH >= 4 && savedEnough) {
            const padX = vbW * (tW / pW) * 0.03;
            const padY = vbH * (tH / pH) * 0.03;
            nextX = Math.max(vbX, vbX + (offL / pW) * vbW - padX);
            nextY = Math.max(vbY, vbY + (offT / pH) * vbH - padY);
            nextW = Math.min(vbW - (nextX - vbX), (tW / pW) * vbW + padX * 2);
            nextH = Math.min(vbH - (nextY - vbY), (tH / pH) * vbH + padY * 2);
            changed = true;
          }
        } catch {
          // Keep original viewBox untouched if probe fails
        }
      }

      if (changed && nextW > 0 && nextH > 0) {
        const fmt = (n: number) => String(Math.round(n * 100) / 100);
        const newVb = `${fmt(nextX)} ${fmt(nextY)} ${fmt(nextW)} ${fmt(nextH)}`;
        svgText = svgText.replace(
          /\bviewBox\s*=\s*["'][^"']*["']/i,
          `viewBox="${newVb}"`
        );
        finalW = Math.max(1, Math.round(nextW));
        finalH = Math.max(1, Math.round(nextH));
        detectedBbox = {
          left: Math.round(nextX - vbX),
          top: Math.round(nextY - vbY),
          width: finalW,
          height: finalH,
          originalWidth: Math.round(vbW),
          originalHeight: Math.round(vbH),
          trimmed: true,
        };
      }
    }
  }

  const outBuffer = Buffer.from(svgText, 'utf8');
  const checksum = createHash('sha256').update(outBuffer).digest('hex');

  return {
    buffer: outBuffer,
    mime: 'image/svg+xml',
    extension: 'svg',
    checksum,
    width: finalW,
    height: finalH,
    detectedBbox,
  };
}

/**
 * Main entry point: normalize any uploaded logo or icon (raster or SVG) non-destructively.
 */
export async function normalizeLogoOrIconAsset(params: {
  originalBuffer: Buffer;
  detectedMime: AllowedUploadMime;
  appearance?: AssetAppearanceSettings | null;
  outputFormat?: 'png' | 'webp';
  assetKind?: string | null;
}): Promise<NormalizedAssetOutput> {
  const settings = normalizeAppearanceSettings(params.appearance);
  if (params.detectedMime === 'image/svg+xml') {
    return normalizeSvgLogoOrIcon(params.originalBuffer, settings);
  }
  return normalizeRasterLogoOrIcon(
    params.originalBuffer,
    settings,
    params.outputFormat ?? 'png',
    params.assetKind
  );
}
