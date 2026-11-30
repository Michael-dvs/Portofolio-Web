import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

export interface PreloadImageHint {
  href?: string;
  imageSrcSet?: string;
  imageSizes?: string;
  type?: string;
}

const ALLOWLISTED_SUPABASE_PUBLIC_PREFIX =
  'https://fjzwxziydzloptrdhfwa.supabase.co/storage/v1/object/public/';

export interface StaticImageOptions {
  src: ImageMetadata | string;
  widths?: number[];
  sizes?: string;
  width?: number | null;
  height?: number | null;
  quality?: number;
  avif?: boolean;
  avifQuality?: number;
  mimeType?: string | null;
}

export interface ResolvedStaticImage {
  mode: 'optimized' | 'raw';
  src: string;
  webpSrcSet?: string;
  avifSrcSet?: string;
  sizes?: string;
  width?: number;
  height?: number;
  preloadHint: PreloadImageHint | null;
}

export function canBundleRemoteRasterUrl(src: ImageMetadata | string, mimeType?: string | null): boolean {
  if (typeof src !== 'string') return false;
  const isSvg = mimeType === 'image/svg+xml' || /\.svg(?:$|\?)/i.test(src);
  if (isSvg) return false;
  return src.startsWith(ALLOWLISTED_SUPABASE_PUBLIC_PREFIX);
}

function normalizeCandidateWidths(widths: number[] | undefined, intrinsicWidth?: number): number[] | undefined {
  if (!widths || widths.length === 0) return undefined;
  const uniqueSorted = Array.from(
    new Set(widths.filter((w) => Number.isFinite(w) && w > 0).map((w) => Math.round(w)))
  ).sort((a, b) => a - b);
  if (uniqueSorted.length === 0) return undefined;
  if (!intrinsicWidth || intrinsicWidth <= 0) return uniqueSorted;

  const nonUpscaled = uniqueSorted.filter((w) => w <= intrinsicWidth);
  if (nonUpscaled.length > 0) return nonUpscaled;
  return [Math.round(intrinsicWidth)];
}

export async function resolveStaticImageMedia(
  options: StaticImageOptions
): Promise<ResolvedStaticImage> {
  const {
    src,
    widths,
    sizes,
    width,
    height,
    quality = 84,
    avif = false,
    avifQuality = 72,
    mimeType,
  } = options;

  const isLocalAsset = typeof src !== 'string';
  const canBundleRemote = canBundleRemoteRasterUrl(src, mimeType);
  const hasExplicitDims =
    typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0;

  if (!isLocalAsset && !canBundleRemote) {
    return {
      mode: 'raw',
      src,
      width: hasExplicitDims ? Math.round(width) : undefined,
      height: hasExplicitDims ? Math.round(height) : undefined,
      preloadHint: null,
    };
  }

  const origW = isLocalAsset ? src.width : hasExplicitDims ? Math.round(width) : undefined;
  const origH = isLocalAsset ? src.height : hasExplicitDims ? Math.round(height) : undefined;
  const effectiveWidths = normalizeCandidateWidths(widths, origW);

  // Clamp fallback src width to the largest requested candidate so Astro never emits unresized multi-MB fallbacks
  let targetW = origW;
  let targetH = origH;
  if (effectiveWidths && effectiveWidths.length > 0) {
    const maxCandidate = effectiveWidths[effectiveWidths.length - 1]!;
    if (origW && origH && origW > maxCandidate) {
      targetW = maxCandidate;
      targetH = Math.max(1, Math.round((origH / origW) * maxCandidate));
    } else if (!origW) {
      targetW = maxCandidate;
    }
  }

  const buildImageOptions = (format: 'webp' | 'avif', q: number) => {
    if (isLocalAsset) {
      return {
        src,
        width: targetW,
        height: targetH,
        widths: effectiveWidths,
        format,
        quality: q,
      };
    }
    if (targetW && targetH) {
      return {
        src,
        width: targetW,
        height: targetH,
        widths: effectiveWidths,
        format,
        quality: q,
      };
    }
    return {
      src,
      inferSize: true as const,
      widths: effectiveWidths,
      format,
      quality: q,
    };
  };

  const webpResult = await getImage(buildImageOptions('webp', quality));
  const webpSrcSet = webpResult.srcSet.attribute || undefined;

  let avifSrcSet: string | undefined;
  if (avif) {
    const avifResult = await getImage(buildImageOptions('avif', avifQuality));
    avifSrcSet = avifResult.srcSet.attribute || avifResult.src;
  }

  const outWidth =
    typeof webpResult.attributes.width === 'number'
      ? webpResult.attributes.width
      : targetW;
  const outHeight =
    typeof webpResult.attributes.height === 'number'
      ? webpResult.attributes.height
      : targetH;

  const preloadHint: PreloadImageHint = avifSrcSet
    ? {
        imageSrcSet: avifSrcSet,
        imageSizes: sizes,
        type: 'image/avif',
      }
    : webpSrcSet
      ? {
          imageSrcSet: webpSrcSet,
          imageSizes: sizes,
          type: 'image/webp',
        }
      : {
          href: webpResult.src,
          type: 'image/webp',
        };

  return {
    mode: 'optimized',
    src: webpResult.src,
    webpSrcSet,
    avifSrcSet,
    sizes,
    width: outWidth,
    height: outHeight,
    preloadHint,
  };
}

/**
 * Generates a single crisp high-resolution WebP URL for on-demand lightbox inspection
 * (only fetched when the visitor explicitly clicks to open the lightbox).
 */
export async function resolveLightboxImageUrl(params: {
  src: ImageMetadata | string;
  width?: number | null;
  height?: number | null;
  maxWidth?: number;
  quality?: number;
  mimeType?: string | null;
}): Promise<string> {
  const { src, width, height, maxWidth = 1440, quality = 86, mimeType } = params;
  const isLocalAsset = typeof src !== 'string';
  const canBundleRemote = canBundleRemoteRasterUrl(src, mimeType);

  if (!isLocalAsset && !canBundleRemote) {
    return src;
  }

  const origW = isLocalAsset ? src.width : width ?? undefined;
  const origH = isLocalAsset ? src.height : height ?? undefined;
  const targetW = origW ? Math.min(Math.round(origW), maxWidth) : maxWidth;
  const targetH = origW && origH ? Math.max(1, Math.round((origH / origW) * targetW)) : undefined;

  const img = await getImage(
    isLocalAsset
      ? { src, width: targetW, height: targetH, format: 'webp', quality }
      : targetH
        ? { src, width: targetW, height: targetH, format: 'webp', quality }
        : { src, inferSize: true, width: targetW, format: 'webp', quality }
  );
  return img.src;
}
