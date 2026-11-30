import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { formatHttpError, parseApiResponse } from '@/lib/admin/clientUpload';
import { normalizeLogoOrIconAsset } from '@/lib/admin/assetNormalization';
import {
  MAX_DECODED_PIXELS,
  MAX_IMAGE_DIMENSION,
  PRIVATE_MAX_BYTES,
  validateAndProcessUpload,
} from '@/lib/admin/fileValidation';

async function createSampleTransparentPng(width = 400, height = 200): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      {
        input: await sharp({
          create: {
            width: Math.round(width * 0.5),
            height: Math.round(height * 0.5),
            channels: 4,
            background: { r: 34, g: 57, b: 111, alpha: 1 },
          },
        })
          .png()
          .toBuffer(),
        left: Math.round(width * 0.25),
        top: Math.round(height * 0.25),
      },
    ])
    .png()
    .toBuffer();
}

describe('Upload Error Handling & HTTP Response Parsing', () => {
  it('handles HTTP 413 plain-text "Request Entity Too Large" without JSON SyntaxError', async () => {
    const res = new Response('Request Entity Too Large', {
      status: 413,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
    const parsed = await parseApiResponse(res);
    expect(parsed.ok).toBe(false);
    expect(parsed.status).toBe(413);
    expect(parsed.error).toContain('exceeds the supported upload size limit');
    expect(parsed.error).not.toContain('Unexpected token');
  });

  it('handles HTML 502/500 gateway pages and 401/403/415 statuses cleanly', async () => {
    const html502 = new Response('<html><body>502 Bad Gateway</body></html>', {
      status: 502,
      headers: { 'content-type': 'text/html' },
    });
    const p502 = await parseApiResponse(html502);
    expect(p502.ok).toBe(false);
    expect(p502.error).toContain('Server or image processing failed');

    expect(formatHttpError(401, '')).toContain('session has expired');
    expect(formatHttpError(403, '')).toContain('permission');
    expect(formatHttpError(415, '')).toContain('Unsupported media format');
  });

  it('parses structured JSON errors cleanly when provided by the API', async () => {
    const res = new Response(JSON.stringify({ error: 'Alt text is required.' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
    const parsed = await parseApiResponse(res);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toBe('Alt text is required.');
  });
});

describe('Non-Destructive Image Processing Pipeline', () => {
  it('applies canonical cropRect accurately and preserves alpha transparency in WebP and PNG', async () => {
    const orig = await createSampleTransparentPng(400, 200);
    const out = await normalizeLogoOrIconAsset({
      originalBuffer: orig,
      detectedMime: 'image/png',
      appearance: {
        mode: 'photo',
        autoTrim: false,
        cropRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
        rotation: 0,
        flipX: false,
        flipY: false,
      },
      outputFormat: 'webp',
    });

    expect(out.mime).toBe('image/webp');
    expect(out.width).toBe(320);
    expect(out.height).toBe(160);
    const meta = await sharp(out.buffer).metadata();
    expect(meta.hasAlpha).toBe(true);
  });

  it('applies 90-degree rotation and flips non-destructively', async () => {
    const orig = await createSampleTransparentPng(400, 200);
    const rotated = await normalizeLogoOrIconAsset({
      originalBuffer: orig,
      detectedMime: 'image/png',
      appearance: {
        mode: 'photo',
        autoTrim: false,
        rotation: 90,
        flipX: true,
        flipY: false,
        cropRect: null,
      },
      outputFormat: 'png',
    });

    expect(rotated.width).toBe(200);
    expect(rotated.height).toBe(400);
  });

  it('disables autoTrim in photo mode but trims excess transparent outer margin in logo mode', async () => {
    const orig = await createSampleTransparentPng(400, 200);
    const photoOut = await normalizeLogoOrIconAsset({
      originalBuffer: orig,
      detectedMime: 'image/png',
      appearance: { mode: 'photo', autoTrim: true },
      outputFormat: 'png',
    });
    expect(photoOut.width).toBe(400);
    expect(photoOut.height).toBe(200);

    const logoOut = await normalizeLogoOrIconAsset({
      originalBuffer: orig,
      detectedMime: 'image/png',
      appearance: { mode: 'logo', autoTrim: true },
      outputFormat: 'png',
    });
    expect(logoOut.width).toBeLessThan(260);
    expect(logoOut.height).toBeLessThan(160);
  });

  it('enforces explicit upload size and dimension/pixel guardrails', async () => {
    expect(PRIVATE_MAX_BYTES).toBe(50 * 1024 * 1024);
    expect(MAX_IMAGE_DIMENSION).toBe(12000);
    expect(MAX_DECODED_PIXELS).toBe(64_000_000);

    const fakeBuf = Buffer.from('not a real image file at all');
    await expect(
      validateAndProcessUpload(fakeBuf, 'fake.png', 'image/png')
    ).rejects.toThrow(/Unsupported or unrecognized file format/i);
  });

  it('caps portrait derivatives at <= 1200px while preserving aspect ratio and transparency', async () => {
    const tallPortrait = await createSampleTransparentPng(1400, 2400);
    const out = await normalizeLogoOrIconAsset({
      originalBuffer: tallPortrait,
      detectedMime: 'image/png',
      appearance: { mode: 'photo', autoTrim: false },
      outputFormat: 'webp',
      assetKind: 'portrait',
    });
    expect(out.height).toBeLessThanOrEqual(1200);
    expect(out.width).toBeLessThanOrEqual(700);
    const meta = await sharp(out.buffer).metadata();
    expect(meta.hasAlpha).toBe(true);
  });
});
