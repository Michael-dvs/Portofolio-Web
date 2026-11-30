# Public Portfolio Performance Architecture & Benchmarks

## Overview

The public Michael-dvs portfolio uses a **static-first** Astro 5 delivery model (`output: 'static'` with `@astrojs/vercel` default adapter and `@astrojs/node` standalone verification adapter) while keeping the private CMS (`/admin/**`, `/api/admin/**`) strictly on-demand (`export const prerender = false`).

Public routes execute **zero runtime Supabase database queries**, initialize **zero authentication clients**, and load **zero administrative JavaScript or CSS bundles**. All CMS client chunks (`ImageEditorModal`, `MediaPickerModal`, `AssetPickerModal`, `ProjectEditorForm`, `clientUpload`, etc.) are completely isolated from public HTML.

## Key Optimizations Implemented

### 1. Critical Rendering Path (`astro.config.mjs`, `src/layouts/BaseLayout.astro`, `src/styles/fonts.css`)
- **Zero render-blocking external CSS:** Switched `build.inlineStylesheets` to `'always'`. Total homepage CSS is `10.55 KiB` gzipped (well below the `35 KiB` budget), eliminating 5 separate external stylesheet round-trips on cold visits.
- **Latin-only Inter Variable font + metric-matched fallback:** Replaced the full `@fontsource-variable/inter` CSS bundle (which emitted 7 unicode-range `@font-face` blocks and 6 unused Cyrillic/Greek/Vietnamese WOFF2 files) with `src/styles/fonts.css` loading only `inter-latin-wght-normal.woff2` (`47.35 KiB`) plus a metric-adjusted `Inter Fallback` face (`ascent-override`, `descent-override`, `size-adjust`) to prevent layout shift during font swap.
- **Direct font & LCP image preloading:** `BaseLayout.astro` emits `<link rel="preload" as="font" type="font/woff2" crossorigin="anonymous">` for Inter Latin and a single route-specific `<link rel="preload" as="image" fetchpriority="high">` for above-the-fold LCP visuals (homepage hero portrait, `/projects` lead cover, `/projects/[slug]` hero screenshot, `/innovation` lead photo).
- **Streaming-safe hero layout stability (`CLS = 0`):** Moved `.hero__backdrop` after `.hero__grid` in `HeroSection.astro` DOM order (`z-index: 0` behind `z-index: 1`) so bottom-anchored mobile backdrop surfaces cannot shift during slow streamed HTML paints.
- **Hero ambient animation battery hygiene:** `HeroSection.astro` suspends `.hero__arc-drift` GPU transforms both when scrolled offscreen (`IntersectionObserver`) and when the tab is hidden (`visibilitychange`), while honoring `prefers-reduced-motion: reduce`.
- **Lossless inline brand SVG cleanup:** `BrandLogo.astro` strips Inkscape/Illustrator metadata, `<metadata>`, `<sodipodi:namedview>`, and unreferenced `<defs>` from inline brand SVGs (`bni-logo.svg`, `ibm-logo.svg`) without altering vector paths.

### 2. Responsive Image Pipeline (`src/lib/assets/staticImage.ts`, `src/components/shared/StaticImage.astro`)
- **AVIF + WebP `<picture>` delivery for portrait & UI visuals:** Serves alpha-transparent AVIF derivatives with WebP fallback for the hero portrait (`widths: [300, 404, 540, 620, 808]`, `sizes: "(max-width: 959px) min(74vw, 300px), 404px"`) and clean project UI renders/covers. Noisy photographic captures retain WebP where empirically smaller.
- **Clamped fallback derivatives:** Clamps fallback `src` widths to the largest requested candidate width while preserving exact intrinsic aspect ratios, eliminating multi-megabyte unresized fallback images (`1.3 MiB`, `1.1 MiB`, `452 KiB`, `265 KiB`) from `_astro/`.
- **Priority & on-demand zoom separation:** Below-the-fold images set `loading="lazy"` and `fetchpriority="low"`, while lightbox triggers pass an on-demand `data-lightbox-src` (`<= 1440w` / `<= 1200w` WebP) loaded only when a visitor opens the lightbox. Above-the-fold project and institution emblems use `loading="eager"`.

### 3. Delivery, Caching & Selective Prefetching (`vercel.json`, `astro.config.mjs`)
- **CDN cache headers (`vercel.json`):** Fingerprinted `/_astro/*` assets use `public, max-age=31536000, immutable`; `/favicon.svg` uses `public, max-age=86400, stale-while-revalidate=604800`; public HTML retains instant-freshness revalidation compatible with the Vercel Deploy Hook publishing workflow.
- **Strict CMS non-caching:** `/admin`, `/admin/*`, and `/api/admin/*` enforce `Cache-Control: no-store, no-cache, must-revalidate, private`, `X-Robots-Tag: noindex, nofollow, noarchive`, and `X-Frame-Options: DENY` at both middleware and CDN config layers.
- **Selective intent-based prefetching:** Enabled Astro `prefetch: { prefetchAll: false, defaultStrategy: 'hover' }` and annotated only high-probability internal public links (`/projects`, `/projects/[slug]`, `/innovation`, `/credentials`) with `data-astro-prefetch`. Administrative links, external URLs, and PDF downloads are never prefetched.

## Measured Before-and-After Benchmarks

Test environment: macOS, Google Chrome 158.0.8127.37, production static output served via pre-compressed Brotli/gzip Vercel-equivalent local server (`127.0.0.1`) and standalone Node server (`dist/server/entry.mjs`). Medians from 5 Playwright runs per scenario and 3 official Lighthouse 13.6.0 runs per preset.

### Lighthouse 13.6.0 (Homepage `/`)

| Metric | Desktop Baseline | Desktop Optimized | Delta | Mobile Baseline | Mobile Optimized | Delta |
| --- | --- | --- | --- | --- | --- | --- |
| Performance Score | 100 | 100 | 0 | 96 | **100** | **+4** |
| Accessibility Score | 100 | 100 | 0 | 100 | 100 | 0 |
| Best Practices Score | 100 | 100 | 0 | 100 | 100 | 0 |
| FCP | 283 ms | **215 ms** | -68 ms (-24.0%) | 1,051 ms | **751 ms** | **-300 ms (-28.5%)** |
| LCP | 444 ms | **403 ms** | -41 ms (-9.2%) | 2,776 ms | **1,727 ms** | **-1,049 ms (-37.8%)** |
| Speed Index | 283 ms | **215 ms** | -68 ms (-24.0%) | 1,051 ms | **751 ms** | **-300 ms (-28.5%)** |
| TBT | 0 ms | 0 ms | 0 ms | 0 ms | 24 ms | +24 ms (budget <= 100 ms) |
| CLS | 0 | 0 | 0 | 0 | 0 | 0 |
| Total Transfer | 257.41 KiB | **233.86 KiB** | -23.55 KiB (-9.1%) | 368.63 KiB | **267.42 KiB** | **-101.21 KiB (-27.5%)** |

### Playwright 5-Run Median Benchmarks (CDN Compressed Mode, Homepage `/`)

| Scenario / Metric | Baseline | Optimized | Delta |
| --- | --- | --- | --- |
| Desktop Cold (1440×900, DPR 2) — FCP / LCP | 80 ms / 80 ms | **60 ms / 60 ms** | -25.0% |
| Desktop Cold — Initial Transfer / Requests | 212.30 KiB / 10 | **166.48 KiB / 6** | -21.6% / -40% |
| Desktop Warm — FCP / LCP / Transfer | 84 ms / 84 ms / 27.97 KiB | **52 ms / 52 ms / 34.01 KiB** | -38.1% LCP |
| Mobile Slow 4G + 4x CPU Cold (390×844, DPR 2) — FCP | 616 ms | **400 ms** | **-216 ms (-35.1%)** |
| Mobile Slow 4G + 4x CPU Cold — LCP | 1,308 ms | **888 ms** | **-420 ms (-32.1%)** |
| Mobile Slow 4G + 4x CPU Cold — Hero Portrait Transfer | 120.18 KiB (808w WebP) | **49.13 KiB (620w AVIF)** | **-59.1%** |
| Mobile Slow 4G + 4x CPU Cold — Initial Transfer / Requests | 207.09 KiB / 9 | **133.29 KiB / 5** | **-35.6% / -44%** |
| Mobile Slow 4G + 4x CPU Cold — TBT / CLS | 14 ms / 0 | **0 ms / 0** | -14 ms / 0 |
| Mobile Slow 4G + 4x CPU Warm — FCP / LCP | 256 ms / 348 ms | **236 ms / 272 ms** | -21.8% LCP |

> Note: Lab metrics and Lighthouse TBT are not field Core Web Vitals (p75 LCP/INP/CLS require real-user telemetry). Interaction responsiveness measured via browser click-to-paint instrumentation on the Showcase disclosure and mobile menu stayed at 22–28 ms median.

## Regression Protection

- **Build-time gates (`npm run verify:dist` -> `scripts/verify-dist.mjs`):**
  - Rejects external render-blocking stylesheets in public HTML.
  - Rejects CMS scripts, admin CSS, or Supabase client SDK references in public HTML.
  - Enforces public-page max JS `<= 15 KiB` gzip (measured: `3.05 KiB`), total JS `<= 50 KiB` gzip (`30.60 KiB`), CSS `<= 35 KiB` gzip (`10.55 KiB`), and homepage `index.html` `<= 45 KiB` gzip (`43.80 KiB`).
  - Verifies Inter Latin font preload, LCP hero portrait preload, `loading="eager"`, `fetchpriority="high"`, zero unused non-Latin font subsets, and inline public image derivative sizes `<= 300 KiB`.
- **Browser regression tests (`tests/e2e/performance-budgets.spec.ts`):**
  - Verifies zero runtime Supabase DB/Auth requests and zero CMS assets across all public routes.
  - Verifies hero portrait preloading, decoding, and `CLS <= 0.05` on desktop and mobile.
  - Verifies `/admin/login` retains `Cache-Control: no-store` and `X-Robots-Tag: noindex`.
