import { defineConfig } from 'astro/config';

const siteUrl = process.env.SITE_URL?.trim();

export default defineConfig({
  output: 'static',
  trailingSlash: 'never',
  ...(siteUrl ? { site: siteUrl } : {}),
  build: {
    format: 'directory',
    inlineStylesheets: 'auto',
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
