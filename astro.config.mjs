import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import node from '@astrojs/node';

const siteUrl = process.env.SITE_URL?.trim();
const adapterMode = (process.env.ASTRO_ADAPTER?.trim() || 'vercel').toLowerCase();

export default defineConfig({
  output: 'static',
  adapter:
    adapterMode === 'node'
      ? node({ mode: 'standalone' })
      : vercel({
          imageService: false,
        }),
  trailingSlash: 'never',
  ...(siteUrl ? { site: siteUrl } : {}),
  // Astro's default checkOrigin compares against static `site` and rejects multipart/DELETE on
  // Vercel preview URLs & localhost. Stricter same-origin CSRF enforcement (all methods & content
  // types, respecting Host/x-forwarded-host) is handled in src/middleware.ts.
  security: {
    checkOrigin: false,
  },
  prefetch: {
    prefetchAll: false,
    defaultStrategy: 'hover',
  },
  build: {
    format: 'directory',
    inlineStylesheets: 'always',
  },
  image: {
    domains: ['fjzwxziydzloptrdhfwa.supabase.co'],
  },
  vite: {
    build: {
      sourcemap: false,
    },
  },
});
