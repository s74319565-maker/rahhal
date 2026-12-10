// End-to-end harness: serves the app and the real Worker code from one local HTTPS origin.
// Suppliers (Travelpayouts, LiteAPI, push services) are simulated in-process and every
// request to them is recorded, so tests can assert exactly what the Worker sent.
// Test-only. Nothing here runs in production.
import https from 'node:https';
import { readFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

export const ROOT = resolve(process.env.SAYRO_ROOT || join(fileURLToPath(import.meta.url), '../../..'));
const require = createRequire(import.meta.url);
export const pw = require(process.env.PW_MODULE || 'playwright');
export const BROWSER = process.env.BROWSER || 'chromium';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

function cert() {
  const dir = join(tmpdir(), 'sayro-e2e-cert');
  if (!existsSync(join(dir, 'key.pem'))) {
    mkdirSync(dir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'), '-days', '3', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  }
  return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
}

/** Minimal D1 over node:sqlite so the Worker's real SQL runs on a real engine. */
export async function makeD1() {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const dir = join(ROOT, 'worker/migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) db.exec(readFileSync(join(dir, f), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((x) => ({ ...x })) }),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
  });
  return {
    raw: db,
    prepare: (sql) => stmt(sql),
    batch: async (list) => { db.exec('BEGIN'); try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}

const ymd = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

/** Supplier simulator. `mode` switches behaviour; `calls` records every outbound request. */
export function makeSuppliers() {
  const sup = { mode: 'ok', tpPrice: 600, calls: [] };
  sup.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const body = init.body ? String(init.body instanceof Uint8Array ? Buffer.from(init.body).toString('base64') : init.body) : '';
    sup.calls.push({ host: u.hostname, path: u.pathname + u.search, method: init.method || 'GET', headers: Object.fromEntries(new Headers(init.headers || {})), body, raw: init.body });
    if (u.hostname.endsWith('push.test')) return new Response(null, { status: sup.mode === 'push-gone' ? 410 : 201 });
    if (sup.mode === 'fail') return new Response('{}', { status: 500 });
    if (sup.mode === 'ratelimit-supplier') return new Response('{}', { status: 429, headers: { 'retry-after': '30' } });
    if (u.hostname === 'api.travelpayouts.com') {
      const p = u.searchParams; const dep = p.get('departure_at') || ymd(20); const ret = p.get('return_at');
      if (u.pathname.includes('grouped_prices')) return Response.json({ success: true, data: {} });
      const rows = Array.from({ length: 6 }, (_, i) => ({ origin: p.get('origin'), destination: p.get('destination'), origin_airport: p.get('origin'), destination_airport: p.get('destination'), price: sup.tpPrice + i * 37, airline: ['SV', 'XY', 'F3'][i % 3], flight_number: String(100 + i), departure_at: `${dep}T0${i}:15:00+03:00`, return_at: ret ? `${ret}T1${i}:30:00+04:00` : undefined, transfers: i % 2, return_transfers: 0, duration: 200, duration_to: 125 + i * 20, duration_back: ret ? 130 : undefined, link: `/search/${p.get('origin')}${p.get('destination')}?t=${i}` }));
      if (sup.mode === 'garbage-row') rows.unshift(null, {}, { price: 'x' });
      return Response.json({ success: true, currency: 'sar', data: rows });
    }
    if (u.hostname === 'api.liteapi.travel') {
      if (u.pathname.includes('/data/')) return Response.json({ data: u.pathname.includes('reviews') ? [] : { hotelImages: [], hotelDescription: 'Test' } });
      return Response.json({ data: [{ hotelId: 'lp1', roomTypes: [{ offerId: 'o1', offerRetailRate: { amount: 900, currency: 'SAR' }, rates: [{ name: 'Standard', boardName: 'Room Only', cancellationPolicies: { refundableTag: 'NRFN' } }] }] }], hotels: [{ id: 'lp1', name: 'Test Hotel', stars: 4, rating: 8.1, review_count: 120, address: 'X', latitude: 25.2, longitude: 55.3 }] });
    }
    throw new Error('unexpected network call ' + u.hostname);
  };
  return sup;
}

/**
 * Starts the app on https://localhost:<port>. With live=true the same origin also serves the
 * Worker routes (/api, /go, /admin) and config.js points the app at it.
 */
export async function startApp({ live = false, env: extraEnv = {}, config = {} } = {}) {
  const sup = makeSuppliers();
  let env = null; let worker = null; const logs = [];
  if (live) {
    globalThis.fetch = sup.fetch;
    worker = (await import(pathToFileURL(join(ROOT, 'worker/src/index.js')).href + '?t=' + Date.now())).default;
    const unlimited = { limit: async () => ({ success: true }) };
    env = { RL: unlimited, RL_WRITE: unlimited, LINK_SECRET: 'e2e-link-secret-0123456789abcdef', ADMIN_TOKEN: 'e2e-admin-token-0123456789abcdef', TP_TOKEN: 'tp', TP_MARKER: '777', CURRENCY: 'SAR', DB: await makeD1(), ...extraEnv };
  }
  const server = https.createServer(cert(), async (req, res) => {
    try {
      const url = new URL(req.url, 'https://localhost');
      if (live && (/^\/(api|admin)\//.test(url.pathname) || url.pathname === '/go')) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const headers = { ...req.headers, 'cf-connecting-ip': req.headers['x-test-ip'] || '127.0.0.1' };
        const r = new Request('https://localhost' + req.url, { method: req.method, headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(chunks) });
        const origLog = console.log; const origWarn = console.warn; const origErr = console.error;
        console.log = console.warn = console.error = (...a) => logs.push(a.map(String).join(' '));
        let out;
        try { out = await worker.fetch(r, env, { waitUntil: (p) => p.catch(() => {}) }); } finally { console.log = origLog; console.warn = origWarn; console.error = origErr; }
        res.writeHead(out.status, Object.fromEntries(out.headers)); res.end(Buffer.from(await out.arrayBuffer()));
        return;
      }
      let p = decodeURIComponent(url.pathname); if (p.endsWith('/')) p += 'index.html';
      const file = join(server.docroot, p);
      if (!file.startsWith(server.docroot) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      let body = readFileSync(file);
      if (live && p === '/src/config.js') body = Buffer.from(String(body).replace("const injected = '__API_BASE__';", `const injected = 'https://localhost:${server.address().port}';`).replace(/const injectedConfig = \{\};/, `const injectedConfig = ${JSON.stringify(config)};`));
      res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  server.docroot = ROOT;
  await new Promise((r) => server.listen(0, 'localhost', r));
  const base = `https://localhost:${server.address().port}/`;
  if (live) env.ALLOWED_ORIGINS = base.slice(0, -1);
  return {
    base, sup, env, logs, server,
    useDocroot(dir) { server.docroot = resolve(dir); },
    async cron() { const p = []; await worker.scheduled({}, env, { waitUntil: (x) => p.push(x) }); await Promise.all(p); },
    close: () => new Promise((r) => server.close(r)),
  };
}

export async function launch(opts = {}, launchOpts = {}) {
  const browser = await pw[BROWSER].launch({ args: BROWSER === 'chromium' ? ['--ignore-certificate-errors'] : [], ...launchOpts });
  const newPage = async (ctxOpts = {}) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, ...opts, ...ctxOpts });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(String(e)));
    return { ctx, page };
  };
  return { browser, newPage, close: () => browser.close() };
}

export const settle = (page, ms = 900) => page.waitForTimeout(ms);
export { ymd };
