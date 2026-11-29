import type { APIRoute } from 'astro';

export const GET: APIRoute = () => {
  const siteUrl = process.env.SITE_URL?.trim().replace(/\/+$/, '');

  const body = siteUrl
    ? `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin\n\nSitemap: ${siteUrl}/sitemap.xml\n`
    : `User-agent: *\nDisallow: /\n`;

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
