// Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on every screen, light and dark, and writes JSON.
// Usage: node tests/a11y/axe.mjs out.json   (needs playwright and axe-core installed)
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startApp, launch, settle, ymd } from '../e2e/harness.mjs';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const D1 = ymd(20); const D2 = ymd(27);
const FQ = `#/flights?trip=rt&from=RUH&to=DXB&date=${D1}&ret=${D2}&adt=1&cabin=eco`;
const HQ = `#/hotels?city=DXB&in=${D1}&out=${ymd(22)}&rooms=1&adt=2`;
const app = await startApp({ live: true });
const B = await launch();
const out = { ranAt: new Date().toISOString(), axe: require('axe-core/package.json').version, pages: [] };
const targets = [['home', '#/'], ['home-hotels', '#/?mode=hotels'], ['flights', FQ], ['flight-detail', 'click:' + FQ], ['hotels', HQ], ['hotel-detail', 'clickh:' + HQ], ['saved', '#/saved'], ['alerts', '#/alerts'], ['settings', '#/settings'], ['privacy', 'privacy.html'], ['admin', 'admin.html'], ['guests-sheet', 'sheet:#/']];
for (const scheme of ['light', 'dark']) {
  for (const [name, t] of targets) {
    // bypassCSP only lets the test inject axe-core; the app's own CSP blocks inline scripts (as it should).
    const { ctx, page } = await B.newPage({ colorScheme: scheme, bypassCSP: true });
    const [kind, h] = t.includes(':') && !t.startsWith('#') && !t.endsWith('.html') ? t.split(/:(.+)/) : ['go', t];
    await page.goto(app.base + h); await settle(page, 1500);
    if (kind === 'click') { await page.click('a.cover'); await settle(page); }
    if (kind === 'clickh') { await page.click('a[href^="#/hotel/"]'); await settle(page, 1500); }
    if (kind === 'sheet') { await page.click('#tab-h'); await page.click('[data-action=openGuests]'); await page.click('[data-action=step][data-k="chd"][data-d="1"]'); await settle(page, 400); }
    await page.addScriptTag({ path: axePath });
    const r = await page.evaluate(async () => {
      const res = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
      return { violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, tags: v.tags.filter((x) => x.startsWith('wcag')), help: v.help, nodes: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) })), passes: res.passes.length, incomplete: res.incomplete.map((v) => v.id) };
    });
    out.pages.push({ name, scheme, ...r });
    console.log(scheme.padEnd(5), name.padEnd(14), 'violations:', r.violations.map((v) => `${v.id}(${v.impact},${v.nodes})`).join(' ') || 'none');
    await ctx.close();
  }
}
await B.close(); await app.close();
writeFileSync(process.argv[2] || 'axe.json', JSON.stringify(out, null, 1));
