// Issue regression suite: one test per audited issue that can be checked in a browser.
// Each test encodes the CORRECT behaviour, so it fails on the audited baseline and passes after the fix.
// Run: node --test tests/e2e/   (BROWSER=chromium|firefox|webkit, PW_MODULE=path/to/playwright)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { startApp, launch, settle, ymd, ROOT, BROWSER } from './harness.mjs';
import { CONTRAST_PROBE } from './probes.mjs';

const D1 = ymd(20); const D2 = ymd(27);
const FQ = `#/flights?trip=rt&from=RUH&to=DXB&date=${D1}&ret=${D2}&adt=1&cabin=eco`;
const HQ = (n = 2, extra = '') => `#/hotels?city=DXB&in=${D1}&out=${ymd(20 + n)}&rooms=1&adt=2${extra}`;
let demo; let live; let B;

before(async () => {
  demo = await startApp();
  live = await startApp({ live: true, env: { VAPID_PUBLIC_KEY: process.env.TEST_VAPID_PUB || '', VAPID_PRIVATE_KEY: process.env.TEST_VAPID_PRIV || '', VAPID_SUBJECT: 'mailto:ops@example.test' } });
  B = await launch();
});
after(async () => { await B.close(); await demo.close(); await live.close(); });

async function open(app, hash, ctxOpts) {
  const { ctx, page } = await B.newPage(ctxOpts);
  await page.goto(app.base + hash); await settle(page, 1200);
  return { ctx, page };
}

test('ISS-004 ARIA state attributes carry true/false (never empty) on every main screen', async () => {
  const bad = [];
  for (const h of ['#/', FQ, '#/settings', '#/saved']) {
    const { ctx, page } = await open(demo, h);
    bad.push(...await page.evaluate((hh) => [...document.querySelectorAll('[aria-selected],[aria-checked],[aria-pressed],[aria-expanded],[aria-current]')]
      .filter((e) => { const a = ['aria-selected', 'aria-checked', 'aria-pressed', 'aria-expanded', 'aria-current'].find((x) => e.hasAttribute(x)); const v = e.getAttribute(a); return a === 'aria-current' ? !['page', 'step', 'location', 'date', 'time', 'true', 'false'].includes(v) : !['true', 'false', 'mixed'].includes(v); })
      .map((e) => hh + ' ' + e.outerHTML.slice(0, 80)), h));
    await ctx.close();
  }
  assert.deepEqual(bad, []);
});

test('ISS-005 cached fares are marked approximate, including the multi-passenger total', async () => {
  const { ctx, page } = await open(live, FQ.replace('adt=1', 'adt=2&chd=1'));
  await page.evaluate(() => localStorage.setItem('rahhal:v2:settings', JSON.stringify({ theme: 'system', priceMode: 'total' })));
  await page.reload(); await settle(page, 1500);
  const cards = await page.$$eval('.card.fc', (els) => els.map((e) => e.innerText));
  assert.ok(cards.length > 0, 'results rendered');
  assert.ok(cards.every((t) => t.includes('سعر تقريبي')), 'tag on every card');
  assert.ok(cards.every((t) => t.includes('الإجمالي التقريبي')), 'total labelled approximate: ' + cards[0]);
  await page.click('a.cover'); await settle(page);
  assert.match(await page.locator('main').innerText(), /من عمليات بحث حديثة/);
  await ctx.close();
});

test('ISS-006 hotel search asks each child age and sends it to the supplier', async () => {
  const { ctx, page } = await open(live, '#/');
  await page.click('#tab-h'); await page.click('[data-action=openGuests]'); await settle(page, 300);
  await page.click('[data-action=step][data-k="chd"][data-d="1"]'); await settle(page, 200);
  const sel = page.locator('select[data-age="0"]');
  assert.equal(await sel.count(), 1, 'age selector for child 1');
  await sel.selectOption('3');
  await page.click('[data-action=applyGuests]'); await settle(page, 300);
  live.sup.calls.length = 0;
  await page.click('form[data-form=hotels] button.cta'); await settle(page, 1800);
  assert.match(page.url(), /ages=3/);
  const call = live.sup.calls.find((c) => c.host === 'api.liteapi.travel' && c.path.includes('rates'));
  assert.deepEqual(JSON.parse(call.body).occupancies[0].children, [3]);
  await ctx.close();
});

test('ISS-008 build script stamps a fresh service-worker version on every build', () => {
  const out1 = mkdtempSync(join(tmpdir(), 'b1-')); const out2 = mkdtempSync(join(tmpdir(), 'b2-'));
  assert.ok(existsSync(join(ROOT, 'scripts/build.mjs')), 'scripts/build.mjs exists');
  execFileSync('node', [join(ROOT, 'scripts/build.mjs'), '--out', out1, '--version', 'aaaaaaa1']);
  execFileSync('node', [join(ROOT, 'scripts/build.mjs'), '--out', out2, '--version', 'bbbbbbb2']);
  assert.match(readFileSync(join(out1, 'sw.js'), 'utf8'), /const VERSION = 'sayro-aaaaaaa1'/);
  assert.match(readFileSync(join(out2, 'sw.js'), 'utf8'), /const VERSION = 'sayro-bbbbbbb2'/);
});

test('ISS-012 no text below WCAG AA contrast on key screens, light and dark', async () => {
  const fails = [];
  for (const scheme of ['light', 'dark']) {
    for (const h of ['#/', FQ, '#/settings']) {
      const { ctx, page } = await open(demo, h, { colorScheme: scheme });
      fails.push(...(await page.evaluate(`(${CONTRAST_PROBE})()`)).map((f) => `${scheme} ${h.slice(0, 12)} ${f}`));
      await ctx.close();
    }
    const { ctx, page } = await open(demo, HQ(), { colorScheme: scheme });
    await page.click('a[href^="#/hotel/"]'); await settle(page);
    fails.push(...(await page.evaluate(`(${CONTRAST_PROBE})()`)).map((f) => `${scheme} hotel ${f}`));
    await ctx.close();
  }
  assert.deepEqual(fails, []);
});

test('ISS-018 hotel detail has no layout shift above 0.1', { skip: BROWSER !== 'chromium' && 'layout-shift API is Chromium-only' }, async () => {
  const { ctx, page } = await open(demo, HQ());
  const href = await page.getAttribute('a[href^="#/hotel/"]', 'href');
  await page.goto(demo.base + 'index.html?cls=1' + href); await settle(page, 2500);
  const cls = await page.evaluate(() => new Promise((r) => { let s = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) s += e.value; }).observe({ type: 'layout-shift', buffered: true }); setTimeout(() => r(s), 300); }));
  assert.ok(cls < 0.1, 'CLS ' + cls);
  await ctx.close();
});

test('ISS-023 dead booking buttons (ISS-002 UI side): an offer without a booking link is not presented as bookable', async () => {
  const { ctx, page } = await open(live, HQ());
  await page.click('a[href^="#/hotel/"]'); await settle(page, 1500);
  const btn = page.locator('[data-action=book]').first();
  const disabled = await btn.isDisabled().catch(() => true);
  const txt = await page.locator('main').innerText();
  assert.ok(disabled || !(await btn.count()), 'book button disabled when no link');
  assert.match(txt, /الحجز غير متاح/);
  await ctx.close();
});

test('ISS-029 night counts use correct Arabic grammar (1, 2, 3, 11)', async () => {
  const seen = [];
  for (const n of [1, 2, 3, 11]) {
    const { ctx, page } = await open(demo, HQ(n));
    seen.push(await page.locator('main').innerText());
    await ctx.close();
  }
  const all = seen.join('\n');
  assert.doesNotMatch(all, /لـ ليلتان|لـ ليلة|\b[12] ليالٍ/);
  assert.match(seen[1], /لليلتين/);
});

test('ISS-030 Latin flight data is isolated with <bdi> in the segment line', async () => {
  const { ctx, page } = await open(demo, FQ);
  await page.click('a.cover'); await settle(page);
  assert.ok(await page.locator('main bdi').count() > 0);
  await ctx.close();
});

test('ISS-031 #/?mode=hotels opens the hotels tab on a fresh load', async () => {
  const { ctx, page } = await open(demo, '#/?mode=hotels');
  assert.match(await page.locator('h1').innerText(), /فندق/);
  await ctx.close();
});

test('ISS-032 a saved trip whose date passed is flagged as expired', async () => {
  const { ctx, page } = await open(demo, FQ);
  await page.locator('[data-action=toggleSave]').first().click(); await settle(page, 200);
  await page.evaluate(() => { const k = 'rahhal:v2:saved'; localStorage.setItem(k, localStorage.getItem(k).replace(/20\d\d-\d\d-\d\d/g, '2025-01-01')); });
  await page.goto(page.url().split('#')[0] + '#/saved'); await page.reload(); await settle(page);
  assert.match(await page.locator('main').innerText(), /انتهى/);
  await ctx.close();
});

test('ISS-033 live region resets on navigation; hotel names are H2; heading text is spaced', async () => {
  const { ctx, page } = await open(demo, FQ);
  await page.evaluate(() => { location.hash = '#/saved'; }); await settle(page, 500);
  assert.equal(await page.locator('#live').textContent(), '');
  await page.goto(demo.base + HQ()); await settle(page);
  assert.ok(await page.locator('main h2').count() >= 3, 'hotel names are h2');
  assert.equal(await page.locator('main h3').count(), 0);
  await page.goto(demo.base + FQ); await settle(page); await page.click('a.cover'); await settle(page);
  const h2 = await page.$$eval('main h2', (els) => els.map((e) => e.textContent));
  assert.ok(h2.every((t) => !/[^\s·]\d+س/.test(t)), h2.join(' | '));
  await ctx.close();
});

test('ISS-039 landscape phone shows the search form in the first screen', async () => {
  const { ctx, page } = await open(demo, '#/', { viewport: { width: 844, height: 390 } });
  const bottom = await page.locator('#search-panel .fld').first().evaluate((e) => e.getBoundingClientRect().bottom);
  assert.ok(bottom <= 390, 'first search field bottom ' + bottom);
  await ctx.close();
});

test('ISS-040 trip-type pills stay on one line at 320px', async () => {
  const { ctx, page } = await open(demo, '#/', { viewport: { width: 320, height: 700 } });
  const tops = await page.$$eval('.pills .pill', (els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))]);
  assert.equal(tops.length, 1, 'rows: ' + tops);
  await ctx.close();
});

test('ISS-043 privacy page is readable offline', { skip: BROWSER === 'firefox' && 'Firefox blocks SW on self-signed certs' }, async () => {
  const { ctx, page } = await open(demo, '#/');
  await settle(page, 2500); await page.reload(); await settle(page, 1500);
  await ctx.setOffline(true);
  await page.goto(demo.base + 'privacy.html').catch(() => {}); await settle(page, 800);
  const h1 = await page.locator('h1').first().innerText().catch(() => '');
  await ctx.setOffline(false);
  assert.match(h1, /الخصوصية/);
  await ctx.close();
});

test('ISS-019 delete-my-data reports failure honestly when the server cannot delete', async () => {
  // Service workers blocked so page.route() sees every request in WebKit/Firefox too.
  const { ctx, page } = await open(live, FQ, { serviceWorkers: 'block' });
  await page.locator('[data-action=toggleAlert]').first().click(); await settle(page, 800);
  await page.goto(live.base + '#/settings'); await settle(page, 800);
  await page.route('**/api/alerts**', (r) => (r.request().method() === 'DELETE' ? r.fulfill({ status: 503, body: '{}' }) : r.continue()));
  await page.evaluate(() => { window.__toasts = []; new MutationObserver(() => window.__toasts.push(document.getElementById('toast').textContent)).observe(document.getElementById('toast'), { childList: true, characterData: true, subtree: true }); });
  await page.click('[data-action=wipeData]'); await page.click('[data-action=wipeData]'); await settle(page, 400);
  const toasts = await page.evaluate(() => window.__toasts.join(' | '));
  assert.doesNotMatch(toasts, /حذفنا بياناتك/); assert.match(toasts, /ما قدرنا نحذف/);
  await ctx.close();
});

test('ISS-021 build emits robots.txt, sitemap.xml, canonical and absolute og:image', () => {
  const out = mkdtempSync(join(tmpdir(), 'seo-'));
  execFileSync('node', [join(ROOT, 'scripts/build.mjs'), '--out', out, '--version', 'seo00001', '--site', 'https://example.github.io/rahhal/']);
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  assert.ok(existsSync(join(out, 'robots.txt')) && existsSync(join(out, 'sitemap.xml')));
  assert.match(html, /<link rel="canonical" href="https:\/\/example\.github\.io\/rahhal\/"/);
  assert.match(html, /og:image" content="https:\/\/example\.github\.io\/rahhal\/images\/og\.jpg"/);
});

test('ISS-037 app modules are preloaded (no request waterfall)', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok((html.match(/rel="modulepreload"/g) || []).length >= 10);
});

test('ISS-035 colours outside the token block stay within a small, justified set', () => {
  const css = readFileSync(join(ROOT, 'styles/app.css'), 'utf8');
  // Token blocks: every :root{…} rule (light, dark media query and the explicit dark theme).
  const rest = css.replace(/:root[^{]*\{[^}]*\}/g, '');
  const lits = [...new Set((rest.match(/#[0-9a-fA-F]{3,8}\b/g) || []).map((x) => x.toLowerCase()))].filter((x) => !['#fff', '#ffffff', '#000'].includes(x));
  assert.ok(lits.length <= 3, 'literal colours outside tokens: ' + lits.join(' '));
});

test('ISS-007 price-drop alert reaches the user as a push notification (service worker)', { skip: BROWSER !== 'chromium' && 'CDP push delivery is Chromium-only' }, async () => {
  // New headless Chromium: the old headless shell always denies the notifications permission.
  const NB = await launch({}, { channel: 'chromium' });
  const { ctx, page } = await NB.newPage({ permissions: ['notifications'] });
  await page.goto(live.base + '#/'); await settle(page, 2500); await page.reload(); await settle(page, 1200);
  const cdp = await ctx.newCDPSession(page);
  const regs = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => regs.push(...e.registrations));
  await cdp.send('ServiceWorker.enable'); await settle(page, 800);
  const reg = regs.find((r) => !r.isDeleted);
  assert.ok(reg, 'service worker registered');
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: live.base.slice(0, -1), registrationId: reg.registrationId, data: JSON.stringify({ title: 'نزل السعر: الرياض ← دبي', body: 'من 700 إلى 560 ر.س', url: '#/alerts' }) });
  await settle(page, 1500);
  const n = await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((x) => x.title + '|' + x.body));
  assert.ok(n.some((t) => t.includes('نزل السعر') && t.includes('560')), JSON.stringify(n));
  await NB.close();
});
