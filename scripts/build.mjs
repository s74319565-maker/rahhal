#!/usr/bin/env node
// Builds the static site into an output folder (used by .github/workflows/pages.yml).
// Every substitution is checked: if a placeholder is missing the build fails instead of
// silently shipping a stale service worker or an unconfigured app (ISS-008).
//
//   node scripts/build.mjs --out _site --version <sha> [--api https://api…] [--site https://…/]
//                          [--contact-email a@b.c] [--contact-phone "+966…"] [--company "…"] [--company-reg "…"]
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : '']] : acc), []));
const out = args.out || '_site';
const version = String(args.version || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40);
if (!version) throw new Error('--version is required (use the commit SHA)');
const api = args.api || '';
const site = args.site || '';
if (api && !/^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/i.test(api)) throw new Error('--api must be an https URL');
if (site && !/^https:\/\/[a-z0-9.-]+(\/[\w./-]*)?\/$/i.test(site)) throw new Error('--site must be an https URL ending with /');

const COPY = ['index.html', 'privacy.html', 'admin.html', 'manifest.webmanifest', 'sw.js', 'styles', 'src', 'shared', 'icons', 'images'];
const EXCLUDE = ['images/logo-full.png']; // brand-book asset, never loaded by the app (ISS-043)

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const p of COPY) cpSync(join(ROOT, p), join(out, p), { recursive: true });
for (const p of EXCLUDE) rmSync(join(out, p), { force: true });

function edit(file, fn) {
  const path = join(out, file);
  const before = readFileSync(path, 'utf8');
  const after = fn(before);
  if (after === before) throw new Error(`build: expected substitution in ${file} did not happen`);
  writeFileSync(path, after);
}
const replaceOnce = (s, from, to, what) => {
  if (!s.includes(from)) throw new Error(`build: placeholder not found: ${what}`);
  return s.replace(from, to);
};

// 1. Service worker cache name changes on every deploy, so clients pick up new code.
edit('sw.js', (s) => replaceOnce(s, "const VERSION = 'sayro-dev';", `const VERSION = 'sayro-${version}';`, 'sw.js VERSION'));

// 2. API address and public build-time values.
const injected = {};
for (const [k, a] of [['contactEmail', 'contact-email'], ['contactPhone', 'contact-phone'], ['company', 'company'], ['companyReg', 'company-reg']]) if (args[a]) injected[k] = args[a];
if (api || Object.keys(injected).length) {
  edit('src/config.js', (s) => {
    let r = s;
    if (api) r = replaceOnce(r, "const injected = '__API_BASE__';", `const injected = '${api.replace(/\/$/, '')}';`, 'config API base');
    if (Object.keys(injected).length) r = replaceOnce(r, 'const injectedConfig = {};', `const injectedConfig = ${JSON.stringify(injected)};`, 'config injectedConfig');
    return r;
  });
}

// 3. Content-Security-Policy: allow network calls to the API origin only.
if (api) {
  const origin = new URL(api).origin;
  edit('index.html', (s) => replaceOnce(s, "connect-src 'self' https:", `connect-src 'self' ${origin}`, 'index CSP'));
  edit('admin.html', (s) => replaceOnce(s, 'connect-src https:', `connect-src ${origin}`, 'admin CSP'));
}

// 4. Search engines and link previews need absolute URLs (ISS-021).
if (site) {
  edit('index.html', (s) => {
    let r = replaceOnce(s, '<meta property="og:image" content="images/og.jpg">', `<meta property="og:image" content="${site}images/og.jpg">\n<meta property="og:url" content="${site}">\n<meta property="og:type" content="website">\n<meta property="og:locale" content="ar_SA">\n<link rel="canonical" href="${site}">`, 'og:image');
    const ld = { '@context': 'https://schema.org', '@type': 'WebSite', name: 'سَيرو', alternateName: 'Sayro', url: site, inLanguage: 'ar' };
    r = replaceOnce(r, '</head>', `<script type="application/ld+json">${JSON.stringify(ld)}</script>\n</head>`, 'head end');
    return r;
  });
  edit('privacy.html', (s) => replaceOnce(s, '</head>', `<link rel="canonical" href="${site}privacy.html">\n</head>`, 'privacy head'));
  writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /admin.html\nSitemap: ${site}sitemap.xml\n`);
  const day = new Date().toISOString().slice(0, 10);
  writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${site}</loc><lastmod>${day}</lastmod></url>\n  <url><loc>${site}privacy.html</loc><lastmod>${day}</lastmod></url>\n</urlset>\n`);
}

if (!existsSync(join(out, 'index.html'))) throw new Error('build: index.html missing');
console.log(`built ${out} · sw sayro-${version}${api ? ' · api ' + api : ' · demo data'}${site ? ' · site ' + site : ''}`);
