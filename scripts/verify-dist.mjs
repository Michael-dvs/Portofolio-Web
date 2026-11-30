import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const candidateDirs = [
  resolve(process.cwd(), '.vercel', 'output', 'static'),
  resolve(process.cwd(), 'dist', 'client'),
  resolve(process.cwd(), 'dist'),
];
// Prefer the most recently modified build output directory when both exist
const existingCandidates = candidateDirs.filter((dir) => existsSync(join(dir, 'index.html')));
existingCandidates.sort(
  (a, b) => statSync(join(b, 'index.html')).mtimeMs - statSync(join(a, 'index.html')).mtimeMs
);
const DIST_DIR = existingCandidates[0] ?? resolve(process.cwd(), 'dist');

if (!existsSync(DIST_DIR) || !existsSync(join(DIST_DIR, 'index.html'))) {
  console.error('FAIL: Static build output directory does not exist. Run build first.');
  process.exit(1);
}

const failures = [];

function walk(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

const allFiles = walk(DIST_DIR);

// 1. Forbidden / gated paths must not exist in dist/
const forbiddenPaths = [
  'projects/ai-agentic-sre/index.html',
  'innovation/connexts-ai-network-guard/index.html',
  'notes/index.html',
];
for (const rel of forbiddenPaths) {
  if (existsSync(join(DIST_DIR, rel))) {
    failures.push(`Gated/deferred route emitted into dist/: ${rel}`);
  }
}

// 2. Required baseline routes must exist
const requiredPaths = [
  'index.html',
  'projects/index.html',
  'projects/windexer/index.html',
  'projects/botseri/index.html',
  'projects/music-wails/index.html',
  'projects/finextract/index.html',
  'innovation/index.html',
  'credentials/index.html',
  '404.html',
];
for (const rel of requiredPaths) {
  if (!existsSync(join(DIST_DIR, rel))) {
    failures.push(`Missing required route in dist/: ${rel}`);
  }
}

// 3. Verify 404.html has noindex
const notFoundHtml = readFileSync(join(DIST_DIR, '404.html'), 'utf8');
if (!notFoundHtml.includes('noindex')) {
  failures.push('404.html is missing noindex robots meta tag.');
}

// 4. Leak, secret, and CMS isolation scan across all text artifacts in dist/
const textExts = new Set(['.html', '.js', '.mjs', '.css', '.xml', '.txt', '.json']);
const forbiddenPatterns = [
  { label: 'KPPS mention', regex: /\bKPPS\b/i },
  { label: 'Supabase secret/service key', regex: /sb_secret_|service_role/i },
  { label: 'Supabase publishable key in client bundle', regex: /sb_publishable_/i },
  { label: 'Uncontextualized CONNEXTS accuracy', regex: /97\.91%/ },
  { label: 'Uncontextualized CONNEXTS latency', regex: /2\.12\s*ms/i },
  { label: 'Internal source key EXP-BNI', regex: /\bEXP-BNI\b/ },
  { label: 'Internal source key P-WIN', regex: /\bP-WIN\b/ },
  { label: 'Internal source key C-UG-06', regex: /\bC-UG-06\b/ },
  { label: 'Unpublished SRE link', regex: /\/projects\/ai-agentic-sre/ },
  { label: 'Unpublished CONNEXTS detail link', regex: /\/innovation\/connexts-ai-network-guard/ },
];

const publicHtmlOnlyPatterns = [
  {
    label: 'Private admin route link leaked into public HTML/XML',
    regex: /href=["']\/admin\b|<loc>[^<]*\/admin\b/i,
  },
  {
    label: 'CMS client script or CSS leaked into public HTML',
    regex: /ProjectEditorForm|AdminLayout|MediaPickerModal|AssetPickerModal|ImageEditorModal|clientUpload|admin\.css/i,
  },
  {
    label: 'Supabase client SDK or runtime auth call leaked into public HTML',
    regex: /@supabase\/|createBrowserClient|signInWithOtp/i,
  },
];

const credentialsHtml = readFileSync(join(DIST_DIR, 'credentials/index.html'), 'utf8');
if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(credentialsHtml)) {
  failures.push('UUID-like private credential identifier leaked into dist/credentials/index.html');
}

// 5. Font subsetting check — no unused Cyrillic/Greek/Vietnamese WOFF2 files emitted
for (const file of allFiles) {
  const rel = relative(DIST_DIR, file);
  if (/inter-(?:cyrillic|greek|vietnamese|latin-ext)-.*\.woff2$/i.test(rel)) {
    failures.push(`Unused non-Latin font subset emitted into build output: ${rel}`);
  }
}

let totalJsRaw = 0;
let totalJsGzip = 0;
let totalCssRaw = 0;
let totalCssGzip = 0;
let maxHtmlCssGzip = 0;
let maxPublicJsGzip = 0;
let maxPublicCssGzip = 0;
const referencedInlineImages = new Set();

for (const file of allFiles) {
  const ext = extname(file).toLowerCase();
  const rel = relative(DIST_DIR, file);
  const buf = readFileSync(file);

  if (ext === '.js' || ext === '.mjs') {
    totalJsRaw += buf.length;
    totalJsGzip += gzipSync(buf).length;
  } else if (ext === '.css') {
    totalCssRaw += buf.length;
    totalCssGzip += gzipSync(buf).length;
  }

  if (textExts.has(ext)) {
    const content = buf.toString('utf8');
    for (const rule of forbiddenPatterns) {
      if (rule.regex.test(content)) {
        failures.push(`Forbidden leak (${rule.label}) found in dist/${rel}`);
      }
    }

    if (ext === '.html' || ext === '.xml') {
      for (const rule of publicHtmlOnlyPatterns) {
        if (rule.regex.test(content)) {
          failures.push(`Forbidden leak (${rule.label}) found in ${rel}`);
        }
      }
    }

    if (ext === '.html') {
      // Check render-blocking external CSS links on public pages
      const extStyles = [...content.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi)];
      if (extStyles.length > 0) {
        failures.push(
          `Render-blocking external stylesheet(s) found in public HTML ${rel}: ${extStyles.length}`
        );
      }

      // Inline CSS size per HTML page
      const styleMatches = content.match(/<style[^>]*>[\s\S]*?<\/style>/g) ?? [];
      const inlineCssBytes = gzipSync(Buffer.from(styleMatches.join('\n'), 'utf8')).length;
      if (inlineCssBytes > maxHtmlCssGzip) maxHtmlCssGzip = inlineCssBytes;
      if (inlineCssBytes > maxPublicCssGzip) maxPublicCssGzip = inlineCssBytes;

      // Public JS actually loaded by this HTML page (inline + external <script src>)
      let pageJsBytes = 0;
      const inlineScripts = [...content.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
        (m) => m[1] ?? ''
      );
      if (inlineScripts.length > 0) {
        pageJsBytes += gzipSync(Buffer.from(inlineScripts.join('\n'), 'utf8')).length;
      }
      const extScripts = [...content.matchAll(/<script[^>]+src=["']([^"']+)["'][^>]*>/gi)].map((m) => m[1]);
      for (const srcPath of extScripts) {
        if (srcPath.startsWith('/')) {
          const fullScript = join(DIST_DIR, srcPath.replace(/^\/+/, ''));
          if (existsSync(fullScript)) {
            pageJsBytes += gzipSync(readFileSync(fullScript)).length;
          }
        }
      }
      if (pageJsBytes > maxPublicJsGzip) maxPublicJsGzip = pageJsBytes;

      // Collect inline image URLs (src and srcset on <img>/<source>, excluding on-demand data-lightbox-src)
      for (const match of content.matchAll(/(?<!-)\b(?:src|srcset)=["']([^"']+)["']/gi)) {
        const attrVal = match[1] ?? '';
        for (const token of attrVal.split(',')) {
          const urlPart = token.trim().split(/\s+/)[0];
          if (urlPart && urlPart.startsWith('/_astro/') && /\.(webp|avif|png|jpg|jpeg)$/i.test(urlPart)) {
            referencedInlineImages.add(urlPart.replace(/^\/+/, ''));
          }
        }
      }
    }
  }
}

// 6. Homepage critical path & LCP portrait invariants
const homeHtmlBuf = readFileSync(join(DIST_DIR, 'index.html'));
const homeHtml = homeHtmlBuf.toString('utf8');
const homeHtmlGzipKiB = +(gzipSync(homeHtmlBuf).length / 1024).toFixed(2);
const homeHtmlBudgetKiB = 45;
if (homeHtmlGzipKiB > homeHtmlBudgetKiB) {
  failures.push(`Homepage HTML gzip budget exceeded: ${homeHtmlGzipKiB} KiB > ${homeHtmlBudgetKiB} KiB`);
}

if (!/<link[^>]+rel=["']preload["'][^>]+as=["']font["'][^>]+inter-latin-wght-normal/i.test(homeHtml)) {
  failures.push('Homepage is missing <link rel="preload" as="font"> for Inter Latin variable font.');
}
if (!/<link[^>]+rel=["']preload["'][^>]+as=["']image["'][^>]+fetchpriority=["']high["']/i.test(homeHtml)) {
  failures.push('Homepage is missing <link rel="preload" as="image" fetchpriority="high"> for LCP portrait.');
}
const heroPortraitTag = homeHtml.match(/<img[^>]*class=["'][^"']*hero__portrait[^"']*["'][^>]*>/i)?.[0] ?? '';
if (!heroPortraitTag) {
  failures.push('Homepage is missing hero__portrait <img> element.');
} else {
  if (!/loading=["']eager["']/i.test(heroPortraitTag)) {
    failures.push('Homepage hero__portrait must use loading="eager".');
  }
  if (!/fetchpriority=["']high["']/i.test(heroPortraitTag)) {
    failures.push('Homepage hero__portrait must use fetchpriority="high".');
  }
}

// 7. Public image derivative size budgets (catches unresized multi-MB image leaks)
const maxInlineImageBudgetKiB = 300;
for (const relImg of referencedInlineImages) {
  const fullImg = join(DIST_DIR, relImg);
  if (!existsSync(fullImg)) {
    failures.push(`Referenced public image missing from build output: ${relImg}`);
    continue;
  }
  const sizeKiB = +(statSync(fullImg).size / 1024).toFixed(1);
  if (sizeKiB > maxInlineImageBudgetKiB) {
    failures.push(
      `Referenced public image exceeds ${maxInlineImageBudgetKiB} KiB budget: ${relImg} (${sizeKiB} KiB)`
    );
  }
}

const totalJsBudgetKiB = 50;
const publicJsBudgetKiB = 15;
const cssBudgetKiB = 35;
const jsGzipKiB = +(totalJsGzip / 1024).toFixed(2);
const publicJsGzipKiB = +(maxPublicJsGzip / 1024).toFixed(2);
const cssGzipKiB = +((totalCssGzip + maxHtmlCssGzip) / 1024).toFixed(2);
const publicCssGzipKiB = +(maxPublicCssGzip / 1024).toFixed(2);

console.log('=== DIST VERIFICATION SUMMARY ===');
console.log(`Build output: ${relative(process.cwd(), DIST_DIR)}`);
console.log(`Generated files: ${allFiles.length}`);
console.log(`Homepage index.html gzip: ${homeHtmlGzipKiB} KiB (budget <= ${homeHtmlBudgetKiB} KiB)`);
console.log(`Public page max JS gzip: ${publicJsGzipKiB} KiB (budget <= ${publicJsBudgetKiB} KiB)`);
console.log(`Total bundle JS (incl. admin): ${(totalJsRaw / 1024).toFixed(2)} KiB raw / ${jsGzipKiB} KiB gzip (budget <= ${totalJsBudgetKiB} KiB)`);
console.log(`Public page max CSS gzip: ${publicCssGzipKiB} KiB (total ext + inline: ${cssGzipKiB} KiB, budget <= ${cssBudgetKiB} KiB)`);
console.log(`Referenced inline public image derivatives: ${referencedInlineImages.size}`);

const imageFiles = allFiles.filter((f) => /\.(webp|avif|png|jpg|jpeg)$/i.test(f));
for (const img of imageFiles) {
  const sizeKiB = (statSync(img).size / 1024).toFixed(1);
  console.log(`  Asset: ${relative(DIST_DIR, img)} (${sizeKiB} KiB)`);
}

if (publicJsGzipKiB > publicJsBudgetKiB) {
  failures.push(`Public page JS gzip budget exceeded: ${publicJsGzipKiB} KiB > ${publicJsBudgetKiB} KiB`);
}
if (jsGzipKiB > totalJsBudgetKiB) {
  failures.push(`Total JS gzip budget exceeded: ${jsGzipKiB} KiB > ${totalJsBudgetKiB} KiB`);
}
if (cssGzipKiB > cssBudgetKiB) {
  failures.push(`CSS gzip budget exceeded: ${cssGzipKiB} KiB > ${cssBudgetKiB} KiB`);
}

if (failures.length > 0) {
  console.error('\nFAILURES:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log('\nPASS: All dist publication, leak, route, critical-path, and payload budget gates succeeded.');
