import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const candidateDirs = [
  resolve(process.cwd(), '.vercel', 'output', 'static'),
  resolve(process.cwd(), 'dist', 'client'),
  resolve(process.cwd(), 'dist'),
];
const DIST_DIR = candidateDirs.find((dir) => existsSync(join(dir, 'index.html'))) ?? resolve(process.cwd(), 'dist');

if (!existsSync(DIST_DIR)) {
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

// 4. Leak & secret scan across all text artifacts in dist/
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
  { label: 'Private admin route link leaked into public HTML/XML', regex: /href=["']\/admin\b|<loc>[^<]*\/admin\b/i },
  { label: 'CMS client script leaked into public HTML', regex: /ProjectEditorForm|AdminLayout|MediaPickerModal|admin\.css/i },
];

const credentialsHtml = readFileSync(join(DIST_DIR, 'credentials/index.html'), 'utf8');
if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(credentialsHtml)) {
  failures.push('UUID-like private credential identifier leaked into dist/credentials/index.html');
}

let totalJsRaw = 0;
let totalJsGzip = 0;
let totalCssRaw = 0;
let totalCssGzip = 0;
let maxHtmlCssGzip = 0;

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
      const styleMatches = content.match(/<style[^>]*>[\s\S]*?<\/style>/g) ?? [];
      const inlineCssBytes = gzipSync(Buffer.from(styleMatches.join('\n'), 'utf8')).length;
      if (inlineCssBytes > maxHtmlCssGzip) maxHtmlCssGzip = inlineCssBytes;
    }
  }
}

const jsBudgetKiB = 50;
const cssBudgetKiB = 35;
const jsGzipKiB = +(totalJsGzip / 1024).toFixed(2);
const cssGzipKiB = +((totalCssGzip + maxHtmlCssGzip) / 1024).toFixed(2);

console.log('=== DIST VERIFICATION SUMMARY ===');
console.log(`Generated files: ${allFiles.length}`);
console.log(`Total first-party JS: ${(totalJsRaw / 1024).toFixed(2)} KiB raw / ${jsGzipKiB} KiB gzip (budget <= ${jsBudgetKiB} KiB)`);
console.log(`CSS (external + max inline): ${(totalCssRaw / 1024).toFixed(2)} KiB ext raw / ${cssGzipKiB} KiB gzip (budget <= ${cssBudgetKiB} KiB)`);

const imageFiles = allFiles.filter((f) => /\.(webp|avif|png|jpg|jpeg)$/i.test(f));
for (const img of imageFiles) {
  const sizeKiB = (statSync(img).size / 1024).toFixed(1);
  console.log(`  Asset: ${relative(DIST_DIR, img)} (${sizeKiB} KiB)`);
}

if (jsGzipKiB > jsBudgetKiB) {
  failures.push(`JS gzip budget exceeded: ${jsGzipKiB} KiB > ${jsBudgetKiB} KiB`);
}
if (cssGzipKiB > cssBudgetKiB) {
  failures.push(`CSS gzip budget exceeded: ${cssGzipKiB} KiB > ${cssBudgetKiB} KiB`);
}

if (failures.length > 0) {
  console.error('\nFAILURES:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log('\nPASS: All dist publication, leak, route, and payload budget gates succeeded.');
