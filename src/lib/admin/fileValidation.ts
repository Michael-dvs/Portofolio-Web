import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const ALLOWED_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'application/pdf',
] as const;

export type AllowedUploadMime = (typeof ALLOWED_UPLOAD_MIMES)[number];

export const PRIVATE_MAX_BYTES = 15 * 1024 * 1024; // 15 MiB
export const PUBLIC_MAX_BYTES = 10 * 1024 * 1024; // 10 MiB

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
    case 'application/pdf':
      return 'pdf';
  }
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
  maxBytes = PRIVATE_MAX_BYTES
): Promise<ValidatedUploadFile> {
  if (inputBuffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (inputBuffer.length > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File exceeds the ${limitMb} MB size limit.`);
  }

  // Explicitly block SVG/HTML/script signatures even if renamed
  const headText = inputBuffer.subarray(0, 256).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    throw new Error('SVG, XML, HTML, and script uploads are not permitted through the media uploader.');
  }

  const detectedMime = detectMimeFromMagicBytes(inputBuffer);
  if (!detectedMime) {
    throw new Error('Unsupported or unrecognized file format. Allowed formats: JPEG, PNG, WebP, AVIF, PDF.');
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

  // Image: validate via sharp, orient per EXIF, strip sensitive EXIF/GPS metadata
  const pipeline = sharp(inputBuffer, { failOn: 'error' }).rotate();
  const metadata = await pipeline.metadata();

  if (!metadata.width || !metadata.height) {
    throw new Error('Image dimensions could not be verified.');
  }
  if (metadata.width > 12000 || metadata.height > 12000) {
    throw new Error('Image dimensions exceed the maximum allowed size (12000px).');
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
  detectedMime: AllowedUploadMime
): Promise<{ buffer: Buffer; mime: AllowedUploadMime; extension: string; checksum: string }> {
  if (detectedMime === 'application/pdf') {
    const checksum = createHash('sha256').update(inputBuffer).digest('hex');
    return { buffer: inputBuffer, mime: 'application/pdf', extension: 'pdf', checksum };
  }

  const outBuffer = await sharp(inputBuffer)
    .rotate()
    .resize({ width: 2200, height: 2200, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 86 })
    .toBuffer();

  const checksum = createHash('sha256').update(outBuffer).digest('hex');
  return {
    buffer: outBuffer,
    mime: 'image/webp',
    extension: 'webp',
    checksum,
  };
}
