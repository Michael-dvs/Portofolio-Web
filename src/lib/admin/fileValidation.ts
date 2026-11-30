import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const ALLOWED_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'application/pdf',
] as const;

export type AllowedUploadMime = (typeof ALLOWED_UPLOAD_MIMES)[number];

export const PRIVATE_MAX_BYTES = 50 * 1024 * 1024; // 50 MiB (matches portfolio-private bucket)
export const PUBLIC_MAX_BYTES = 10 * 1024 * 1024; // 10 MiB (matches portfolio-public bucket)
export const SVG_MAX_BYTES = 512 * 1024; // 512 KiB for vector icons/logos
export const MAX_IMAGE_DIMENSION = 12000; // px per side
export const MAX_DECODED_PIXELS = 64_000_000; // 64 megapixels max decoded pixel budget

export interface ValidatedUploadFile {
  detectedMime: AllowedUploadMime;
  extension: string;
  buffer: Buffer;
  sizeBytes: number;
  checksum: string;
  width: number | null;
  height: number | null;
  safeFilename: string;
  isImage: boolean;
}

/**
 * Inspect actual binary magic bytes rather than trusting file extension or Content-Type header.
 */
export function detectMimeFromMagicBytes(buf: Buffer): AllowedUploadMime | null {
  if (buf.length < 12) return null;

  // PDF: %PDF-
  if (
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // AVIF: ISO Base Media File Format ftyp box with avif / avis brand
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return 'image/avif';
    }
  }

  return null;
}

export function mimeToExtension(mime: AllowedUploadMime): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    case 'image/svg+xml':
      return 'svg';
    case 'application/pdf':
      return 'pdf';
  }
}

export interface SanitizedSvgResult {
  buffer: Buffer;
  width: number | null;
  height: number | null;
}

/**
 * Strictly validate and sanitize uploaded SVG icons/logos.
 * Rejects any script, event handler, foreignObject, external reference, XXE/DOCTYPE,
 * data URI, or active/embedded content. Uploaded SVGs are always delivered via <img>,
 * never injected inline into HTML.
 */
export function validateAndSanitizeSvg(inputBuffer: Buffer): SanitizedSvgResult {
  if (inputBuffer.length === 0) {
    throw new Error('Uploaded SVG file is empty.');
  }
  if (inputBuffer.length > SVG_MAX_BYTES) {
    throw new Error('SVG icon/logo exceeds the 512 KB size limit.');
  }
  if (inputBuffer.includes(0)) {
    throw new Error('SVG file contains invalid binary null bytes.');
  }

  let raw = inputBuffer.toString('utf8').replace(/^\uFEFF/, '').trim();

  // Reject DOCTYPE / ENTITY / processing instructions like xml-stylesheet before stripping
  if (/<!\s*doctype\b/i.test(raw) || /<!\s*entity\b/i.test(raw) || /<\?\s*xml-stylesheet\b/i.test(raw)) {
    throw new Error('Unsafe SVG rejected: DOCTYPE, XML entities, and external stylesheets are not permitted.');
  }

  // Strip XML declaration and comments cleanly
  raw = raw
    .replace(/^\s*<\?xml\b[^?]*\?>\s*/i, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  if (!/^<svg\b/i.test(raw) || !/<\/svg>\s*$/i.test(raw)) {
    throw new Error('Invalid SVG document: file must contain a single root <svg> element.');
  }

  // Reject disallowed executable, embedded, or active SVG/HTML elements
  const forbiddenElementPattern =
    /<\s*(script|foreignobject|iframe|object|embed|applet|meta|link|base|form|input|button|textarea|audio|video|handler|set|animate|animatemotion|animatetransform|discard)\b/i;
  if (forbiddenElementPattern.test(raw)) {
    throw new Error(
      'Unsafe SVG rejected: scripts, foreignObject, animations, and embedded active elements are not permitted.'
    );
  }

  // Reject inline event handlers (onload=, onclick=, onerror=, etc.)
  if (/\s+on[a-z0-9_-]+\s*=/i.test(raw)) {
    throw new Error('Unsafe SVG rejected: inline event handler attributes are not permitted.');
  }

  // Reject dangerous URI schemes and CSS expressions
  if (/(javascript|vbscript|data)\s*:/i.test(raw)) {
    throw new Error('Unsafe SVG rejected: javascript:, vbscript:, and data: URIs are not permitted.');
  }
  if (/@import\b|expression\s*\(|behavior\s*:|-moz-binding\s*:/i.test(raw)) {
    throw new Error('Unsafe SVG rejected: dynamic CSS rules and @import are not permitted.');
  }

  // Reject external href / xlink:href (allow only internal #id fragment refs)
  const hrefMatches = raw.matchAll(/\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi);
  for (const match of hrefMatches) {
    const val = (match[1] ?? match[2] ?? '').trim();
    if (val && !val.startsWith('#')) {
      throw new Error('Unsafe SVG rejected: external href references are not permitted.');
    }
  }

  // Reject external url(...) references (allow only internal url(#id))
  const urlMatches = raw.matchAll(/url\(\s*['"]?([^)'"]+)['"]?\s*\)/gi);
  for (const match of urlMatches) {
    const val = (match[1] ?? '').trim();
    if (val && !val.startsWith('#')) {
      throw new Error('Unsafe SVG rejected: external url() references are not permitted.');
    }
  }

  // Ensure standard SVG namespace is present so browsers render <img src="...svg"> reliably
  const openTagMatch = raw.match(/^<svg\b[^>]*>/i);
  if (!openTagMatch) {
    throw new Error('Invalid SVG root element.');
  }
  const openTag = openTagMatch[0];
  let sanitized = raw;
  if (!/\bxmlns\s*=/i.test(openTag)) {
    sanitized = openTag.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"') + raw.slice(openTag.length);
  }

  // Extract dimensions from viewBox or numeric width/height attributes
  let width: number | null = null;
  let height: number | null = null;
  const vbMatch = openTag.match(/\bviewBox\s*=\s*["']\s*[-+]?\d*\.?\d+[\s,]+[-+]?\d*\.?\d+[\s,]+(\d*\.?\d+)[\s,]+(\d*\.?\d+)\s*["']/i);
  if (vbMatch) {
    const vbW = Math.round(Number(vbMatch[1]));
    const vbH = Math.round(Number(vbMatch[2]));
    if (Number.isFinite(vbW) && vbW > 0 && Number.isFinite(vbH) && vbH > 0) {
      width = vbW;
      height = vbH;
    }
  }
  if (!width || !height) {
    const wMatch = openTag.match(/\bwidth\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
    const hMatch = openTag.match(/\bheight\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
    if (wMatch && hMatch) {
      const w = Math.round(Number(wMatch[1]));
      const h = Math.round(Number(hMatch[1]));
      if (w > 0 && h > 0) {
        width = w;
        height = h;
      }
    }
  }

  return {
    buffer: Buffer.from(sanitized, 'utf8'),
    width,
    height,
  };
}

export function sanitizeBaseFilename(originalName: string): string {
  const withoutPath = originalName.split(/[\\/]/).pop() ?? 'asset';
  const withoutExt = withoutPath.replace(/\.[^.]+$/, '');
  const slug = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'asset';
}

export function buildVersionedObjectPath(
  category: string,
  baseName: string,
  checksum: string,
  extension: string
): string {
  const safeCat = category.replace(/[^a-z0-9_-]/g, '') || 'misc';
  const hash8 = checksum.slice(0, 10);
  return `${safeCat}/${baseName}-${hash8}.${extension}`;
}

/**
 * Validate uploaded bytes, enforce MIME + size limits, strip EXIF metadata from images,
 * extract verified dimensions, and compute SHA-256 checksum.
 */
export async function validateAndProcessUpload(
  inputBuffer: Buffer,
  originalFilename: string,
  claimedMime: string | null,
  maxBytes = PRIVATE_MAX_BYTES,
  options?: { allowSvg?: boolean }
): Promise<ValidatedUploadFile> {
  if (inputBuffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (inputBuffer.length > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File exceeds the ${limitMb} MB size limit.`);
  }

  const headText = inputBuffer
    .subarray(0, 512)
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  // Always block HTML and raw scripts
  if (
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    throw new Error('HTML and script uploads are not permitted.');
  }

  // Handle SVG uploads (strictly sanitized, only when allowSvg is enabled for icons/logos)
  const looksLikeSvg =
    headText.startsWith('<svg') ||
    (headText.startsWith('<?xml') && inputBuffer.subarray(0, 2048).toString('utf8').toLowerCase().includes('<svg'));

  if (looksLikeSvg) {
    if (!options?.allowSvg) {
      throw new Error(
        'SVG uploads are only permitted for icon and logo assets. Select an icon or logo category to upload a sanitized SVG.'
      );
    }
    if (claimedMime && claimedMime !== 'application/octet-stream') {
      const normalizedClaim = claimedMime.toLowerCase().split(';')[0]?.trim();
      if (normalizedClaim !== 'image/svg+xml') {
        throw new Error(
          `File content (image/svg+xml) does not match declared MIME type (${normalizedClaim}).`
        );
      }
    }
    const sanitized = validateAndSanitizeSvg(inputBuffer);
    const safeBase = sanitizeBaseFilename(originalFilename);
    const checksum = createHash('sha256').update(sanitized.buffer).digest('hex');
    return {
      detectedMime: 'image/svg+xml',
      extension: 'svg',
      buffer: sanitized.buffer,
      sizeBytes: sanitized.buffer.length,
      checksum,
      width: sanitized.width,
      height: sanitized.height,
      safeFilename: `${safeBase}.svg`,
      isImage: true,
    };
  }

  if (headText.startsWith('<?xml')) {
    throw new Error('Non-SVG XML uploads are not permitted.');
  }

  const detectedMime = detectMimeFromMagicBytes(inputBuffer);
  if (!detectedMime) {
    throw new Error(
      options?.allowSvg
        ? 'Unsupported or unrecognized file format. Allowed formats: SVG (sanitized), PNG, WebP, AVIF, JPEG.'
        : 'Unsupported or unrecognized file format. Allowed formats: JPEG, PNG, WebP, AVIF, PDF.'
    );
  }

  if (claimedMime && claimedMime !== 'application/octet-stream') {
    const normalizedClaim = claimedMime.toLowerCase().split(';')[0]?.trim();
    const compatible =
      normalizedClaim === detectedMime ||
      (normalizedClaim === 'image/jpg' && detectedMime === 'image/jpeg');
    if (!compatible) {
      throw new Error(
        `File content (${detectedMime}) does not match declared MIME type (${normalizedClaim}).`
      );
    }
  }

  const safeBase = sanitizeBaseFilename(originalFilename);
  const ext = mimeToExtension(detectedMime);

  if (detectedMime === 'application/pdf') {
    const checksum = createHash('sha256').update(inputBuffer).digest('hex');
    return {
      detectedMime,
      extension: ext,
      buffer: inputBuffer,
      sizeBytes: inputBuffer.length,
      checksum,
      width: null,
      height: null,
      safeFilename: `${safeBase}.${ext}`,
      isImage: false,
    };
  }

  // Image: validate via sharp with decoded pixel cap, orient per EXIF, strip sensitive EXIF/GPS metadata
  const pipeline = sharp(inputBuffer, {
    failOn: 'error',
    limitInputPixels: MAX_DECODED_PIXELS,
  }).rotate();
  const metadata = await pipeline.metadata();

  if (!metadata.width || !metadata.height) {
    throw new Error('Image dimensions could not be verified.');
  }
  if (metadata.width > MAX_IMAGE_DIMENSION || metadata.height > MAX_IMAGE_DIMENSION) {
    throw new Error(`Image dimensions exceed the maximum allowed size (${MAX_IMAGE_DIMENSION}px).`);
  }
  if (metadata.width * metadata.height > MAX_DECODED_PIXELS) {
    throw new Error('Image total pixel count exceeds the supported 64 megapixel limit.');
  }

  // Re-encode in its native format without EXIF metadata to strip GPS/camera metadata
  let cleanedBuffer: Buffer;
  if (detectedMime === 'image/jpeg') {
    cleanedBuffer = await pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  } else if (detectedMime === 'image/png') {
    cleanedBuffer = await pipeline.png({ compressionLevel: 9 }).toBuffer();
  } else if (detectedMime === 'image/webp') {
    cleanedBuffer = await pipeline.webp({ quality: 88 }).toBuffer();
  } else {
    cleanedBuffer = await pipeline.avif({ quality: 80 }).toBuffer();
  }

  const finalMeta = await sharp(cleanedBuffer).metadata();
  const checksum = createHash('sha256').update(cleanedBuffer).digest('hex');

  return {
    detectedMime,
    extension: ext,
    buffer: cleanedBuffer,
    sizeBytes: cleanedBuffer.length,
    checksum,
    width: finalMeta.width ?? metadata.width,
    height: finalMeta.height ?? metadata.height,
    safeFilename: `${safeBase}.${ext}`,
    isImage: true,
  };
}

/**
 * Produce an optimized public-ready WebP derivative (preserving PNG transparency if needed).
 */
export async function optimizeForPublicDelivery(
  inputBuffer: Buffer,
  detectedMime: AllowedUploadMime,
  options?: { kind?: string | null }
): Promise<{ buffer: Buffer; mime: AllowedUploadMime; extension: string; checksum: string }> {
  if (detectedMime === 'application/pdf') {
    const checksum = createHash('sha256').update(inputBuffer).digest('hex');
    return { buffer: inputBuffer, mime: 'application/pdf', extension: 'pdf', checksum };
  }

  if (detectedMime === 'image/svg+xml') {
    const sanitized = validateAndSanitizeSvg(inputBuffer);
    const checksum = createHash('sha256').update(sanitized.buffer).digest('hex');
    return {
      buffer: sanitized.buffer,
      mime: 'image/svg+xml',
      extension: 'svg',
      checksum,
    };
  }

  const maxDim = options?.kind === 'portrait' ? 1200 : 2200;
  const outBuffer = await sharp(inputBuffer, { limitInputPixels: MAX_DECODED_PIXELS })
    .rotate()
    .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 88, alphaQuality: 100 })
    .toBuffer();

  const checksum = createHash('sha256').update(outBuffer).digest('hex');
  return {
    buffer: outBuffer,
    mime: 'image/webp',
    extension: 'webp',
    checksum,
  };
}
