import type { APIRoute } from 'astro';
import { getSiteContent } from '@/lib/content/loader';
import { buildRouteManifest } from '@/lib/content/routes';

export const GET: APIRoute = async () => {
  const siteUrl = process.env.SITE_URL?.trim().replace(/\/+$/, '');
  const content = await getSiteContent();
  const manifest = buildRouteManifest(content);

  if (!siteUrl) {
    // Do not fabricate a production domain when SITE_URL is not configured
    const previewXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n`;
    return new Response(previewXml, {
      headers: { 'Content-Type': 'application/xml; charset=utf-8' },
    });
  }

  const urls = manifest.allPublishedPaths
    .map((path) => {
      const loc = path === '/' ? `${siteUrl}/` : `${siteUrl}${path}`;
      return `  <url>\n    <loc>${loc}</loc>\n  </url>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
