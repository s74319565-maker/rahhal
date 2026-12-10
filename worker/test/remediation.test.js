// Regression tests for the post-audit remediation of the Worker. Each test reproduces an audited
// defect (fails on commit b2634b2) and asserts the corrected behaviour.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import worker, { isDrop } from '../src/index.js';
import { signToken } from '../src/lib/sign.js';
import { encryptPayload, vapidHeader, cleanSubscription, b64u, unb64u } from '../src/lib/webpush.js';
import { resetCircuits, resetLocalLimits } from '../src/lib/ops.js';
import { makeD1 } from './d1.js';

const ORIGIN = 'https://app.example';
const SECRET = 'test-link-secret-0123456789abcdef';
const ADMIN = 'test-admin-token-0123456789abcdef';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const D1 = day(20); const D2 = day(27);
const DEV_A = '11111111-1111-4111-8111-111111111111';

function rl(limit) { const m = new Map(); return { limit: async ({ key }) => { const n = (m.get(key) || 0) + 1; m.set(key, n); return { success: n <= limit }; } }; }
const env = (x = {}) => ({ ALLOWED_ORIGINS: ORIGIN, LINK_SECRET: SECRET, ADMIN_TOKEN: ADMIN, TP_TOKEN: 't', TP_MARKER: '999', DB: makeD1(), RL: rl(1e9), RL_WRITE: rl(1e9), ...x });
const row = (o = {}) => ({ origin: 'RUH', destination: 'DXB', price: 812, airline: 'XY', flight_number: '1', departure_at: D1 + 'T08:10:00+03:00', return_at: D2 + 'T20:00:00+04:00', transfers: 0, duration_to: 125, duration_back: 125, link: '/s?t=1', ...o });
let calls = [];
let supplier = () => Response.json({ success: true, data: [row(), row({ price: 900, flight_number: '2' })] });
globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return supplier(String(url), init); };

async function call(method, path, { e, body, headers = {}, ip = '1.1.1.1', origin = ORIGIN } = {}) {
  const h = new Headers({ 'cf-connecting-ip': ip, ...headers }); if (origin) h.set('origin', origin);
  const waits = [];
  const res = await worker.fetch(new Request('https://api.test' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* text */ }
  return { status: res.status, headers: res.headers, data, text };
}
const FQ = `/api/flights?trip=rt&from=RUH&to=DXB&date=${D1}&ret=${D2}&adt=1`;
const alertBody = (o = {}) => ({ device: DEV_A, from: 'RUH', to: 'DXB', date: D1, ret: D2, cabin: 'eco', ...o });

beforeEach(() => { calls = []; resetCircuits(); resetLocalLimits(); supplier = () => Response.json({ success: true, data: [row(), row({ price: 900, flight_number: '2' })] }); });

test('ISS-028 API sends HSTS and answers a wrong method with 405 + Allow', async () => {
  const e = env();
  const h = await call('GET', '/api/health', { e });
  assert.match(h.headers.get('strict-transport-security') || '', /max-age=31536000/);
  const r = await call('POST', FQ, { e, body: {} });
  assert.equal(r.status, 405); assert.equal(r.headers.get('allow'), 'GET');
});

test('ISS-045 read budget is 300/min per IP (shared carrier IPs); wrangler.toml matches the code', async () => {
  const { READ_LIMIT } = await import('../src/lib/http.js');
  const toml = (await import('node:fs')).readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.equal(READ_LIMIT, 300);
  assert.match(toml, /name = "RL"\ntype = "ratelimit"\nnamespace_id = "1001"\nsimple = \{ limit = 300, period = 60 \}/);
});

test('ISS-013 a missing or failing rate-limit binding still limits (per-isolate fallback)', async () => {
  const missing = env({ RL: undefined });
  let n429 = 0; for (let i = 0; i < 310; i++) if ((await call('GET', '/api/health', { e: missing, ip: '7.7.7.7' })).status === 429) n429++;
  assert.equal(n429, 10);
  resetLocalLimits();
  const broken = env({ RL: { limit: async () => { throw new Error('down'); } } });
  n429 = 0; for (let i = 0; i < 310; i++) if ((await call('GET', '/api/health', { e: broken, ip: '8.8.8.8' })).status === 429) n429++;
  assert.equal(n429, 10);
});

test('ISS-014 alert creation has its own per-IP write budget', async () => {
  const e = env({ RL_WRITE: rl(10) });
  let created = 0; for (let i = 0; i < 30; i++) if ((await call('POST', '/api/alerts', { e, body: alertBody({ device: crypto.randomUUID() }) })).status === 201) created++;
  assert.equal(created, 10);
});

test('ISS-026 concurrent creates cannot exceed 20 alerts per device', async () => {
  const e = env();
  await Promise.all(Array.from({ length: 30 }, (_, i) => call('POST', '/api/alerts', { e, body: alertBody({ date: day(10 + i), ret: '' }) })));
  assert.equal(e.DB.raw.prepare('SELECT COUNT(*) n FROM alerts').get().n, 20);
});

test('ISS-019 DELETE /api/alerts?device= removes every alert, history and push subscription of the device', async () => {
  const e = env({ VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'y', VAPID_SUBJECT: 'mailto:a@b.c' });
  for (let i = 0; i < 3; i++) await call('POST', '/api/alerts', { e, body: alertBody({ date: day(10 + i), ret: '' }) });
  e.DB.raw.prepare("INSERT INTO push_subs VALUES (?, 'https://fcm.googleapis.com/x', 'k', 'a', 1)").run(DEV_A);
  const r = await call('DELETE', '/api/alerts?device=' + DEV_A, { e });
  assert.equal(r.status, 200);
  for (const t of ['alerts', 'price_history', 'push_subs']) assert.equal(e.DB.raw.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 0, t);
});

test('ISS-025 replaying one click-out token redirects but is counted once', async () => {
  const e = env();
  const t = await signToken({ u: 'https://www.aviasales.com/search/X?marker=999', p: 'tp', s: 'Aviasales', a: 812, c: 'SAR', k: 'flight', r: 'RUH-DXB', e: Date.now() + 3600e3 }, SECRET);
  for (let i = 0; i < 25; i++) assert.equal((await call('GET', '/go?t=' + t, { e })).status, 302);
  assert.equal(e.DB.raw.prepare('SELECT COUNT(*) n FROM clicks').get().n, 1);
  assert.equal(e.DB.raw.prepare("SELECT n FROM events_daily WHERE kind = 'clickout_flight'").get().n, 1);
});

test('ISS-015 malformed supplier rows are dropped instead of failing the whole search', async () => {
  supplier = () => Response.json({ success: true, data: [null, {}, 5, row({ price: 'x' }), row({ departure_at: 'nope' }), row({ duration_to: 0 }), row()] });
  const r = await call('GET', FQ, { e: env() });
  assert.equal(r.status, 200); assert.equal(r.data.offers.length, 1);
});

test('ISS-016 circuit breaker stops hammering a failing supplier; supplier 429 maps to provider_busy', async () => {
  supplier = () => new Response('{}', { status: 500 });
  const e = env();
  for (let i = 0; i < 6; i++) await call('GET', `/api/flights?trip=ow&from=RUH&to=DXB&date=${day(30 + i)}`, { e });
  assert.equal(calls.length, 3, 'calls stop after 3 consecutive failures');
  resetCircuits(); calls = [];
  supplier = () => new Response('{}', { status: 429, headers: { 'retry-after': '30' } });
  const r = await call('GET', `/api/flights?trip=ow&from=RUH&to=DXB&date=${day(40)}`, { e });
  assert.equal(r.status, 503); assert.equal(r.data.error, 'provider_busy'); assert.ok(r.headers.get('retry-after'));
});

test('ISS-016 identical concurrent searches share one supplier call', async () => {
  let release; supplier = () => new Promise((r) => { release = () => r(Response.json({ success: true, data: [row()] })); });
  const e = env();
  const p = Promise.all(Array.from({ length: 5 }, () => call('GET', FQ, { e })));
  await new Promise((r) => setTimeout(r, 30)); release();
  const out = await p;
  assert.ok(out.every((r) => r.status === 200)); assert.equal(calls.length, 1);
});

test('ISS-041 the "cached prices" warning is not shown when Aviasales failed', async () => {
  supplier = (u) => (u.includes('duffel') ? Response.json({ data: { offers: [] } }) : new Response('{}', { status: 500 }));
  const r = await call('GET', FQ, { e: env({ DUFFEL_TOKEN: 'duffel_test_x' }) });
  assert.equal(r.status, 200); assert.ok(!r.data.warnings.some((w) => w.includes('محفوظة')));
});

test('ISS-042 / ISS-023 production never falls back to sandbox hotels or Duffel test data', async () => {
  const e = env({ ENVIRONMENT: 'production', DUFFEL_TOKEN: 'duffel_test_x' });
  const h = await call('GET', '/api/health', { e });
  assert.deepEqual(h.data.providers, { flights: ['Aviasales'], hotels: [] });
  const r = await call('GET', `/api/hotels?city=DXB&in=${D1}&out=${D2}&rooms=1&adt=2`, { e });
  assert.equal(r.status, 503); assert.equal(r.data.error, 'no_provider');
});

test('ISS-006 hotel searches require one valid age per child and send those ages', async () => {
  supplier = () => Response.json({ data: [], hotels: [] });
  const e = env();
  assert.equal((await call('GET', `/api/hotels?city=DXB&in=${D1}&out=${D2}&rooms=1&adt=2&chd=2`, { e })).status, 400);
  assert.equal((await call('GET', `/api/hotels?city=DXB&in=${D1}&out=${D2}&rooms=1&adt=2&chd=2&ages=3,18`, { e })).status, 400);
  const ok = await call('GET', `/api/hotels?city=DXB&in=${D1}&out=${D2}&rooms=1&adt=2&chd=2&ages=0,11`, { e });
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(calls.at(-1).init.body).occupancies, [{ adults: 2, children: [0, 11] }]);
});

test('ISS-020 aggregate funnel counters reach the admin stats; ISS-038 admin attempts are logged', async () => {
  const e = env();
  await call('GET', FQ, { e });
  await call('GET', '/admin/stats', { e, headers: { authorization: 'Bearer nope' } });
  const s = await call('GET', '/admin/stats', { e, headers: { authorization: 'Bearer ' + ADMIN } });
  assert.equal(s.data.funnel.search_flight, 1); assert.equal(s.data.adminFailedLogins, 1);
  assert.equal(e.DB.raw.prepare('SELECT COUNT(*) n FROM admin_log').get().n, 2);
});

test('ISS-009 health reports per-component checks and fails (503) when a critical one is down', async () => {
  const good = await call('GET', '/api/health', { e: env() });
  assert.equal(good.status, 200); assert.equal(good.data.checks.database, true);
  const bad = await call('GET', '/api/health', { e: env({ DB: undefined }) });
  assert.equal(bad.status, 503); assert.equal(bad.data.checks.database, false);
});

// ---------- ISS-007 Web Push ----------
function receiver() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } }, auth };
}
/** Independent RFC 8291 decryption with node:crypto (not the Worker's WebCrypto code). */
function decrypt(body, r) {
  const salt = body.subarray(0, 16); const idlen = body[20]; const asPub = body.subarray(21, 21 + idlen); const ct = body.subarray(21 + idlen);
  const shared = r.ecdh.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, r.auth, Buffer.concat([Buffer.from('WebPush: info\0'), r.ecdh.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(pt[pt.length - 1], 2, 'last-record delimiter');
  return pt.subarray(0, pt.length - 1).toString('utf8');
}
function vapidEnv() {
  const k = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = k.privateKey.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
  return { keyObj: k.publicKey, VAPID_PUBLIC_KEY: b64u(pub), VAPID_PRIVATE_KEY: jwk.d, VAPID_SUBJECT: 'mailto:ops@example.test' };
}

test('ISS-007 payload encryption interoperates with an independent RFC 8291 decryptor', async () => {
  const r = receiver();
  const body = await encryptPayload(cleanSubscription(r.sub), 'نزل السعر ✈');
  assert.equal(decrypt(Buffer.from(body), r), 'نزل السعر ✈');
});

test('ISS-007 VAPID header is a valid ES256 JWT for the push service origin', async () => {
  const v = vapidEnv();
  const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', v);
  const [, t, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
  const [hd, pl, sig] = t.split('.');
  assert.equal(JSON.parse(Buffer.from(pl, 'base64url')).aud, 'https://fcm.googleapis.com');
  assert.equal(k, v.VAPID_PUBLIC_KEY);
  assert.ok(crypto.verify('sha256', Buffer.from(hd + '.' + pl), { key: v.keyObj, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('ISS-007 push endpoints are restricted to known push services (no SSRF)', () => {
  const r = receiver();
  for (const ep of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x']) {
    assert.equal(cleanSubscription({ ...r.sub, endpoint: ep }), null, ep);
  }
  assert.ok(cleanSubscription(r.sub));
  assert.ok(cleanSubscription({ ...r.sub, endpoint: 'https://web.push.apple.com/x' }));
});

test('ISS-007 cron sends one encrypted push when an alert price drops, none when it rises', async () => {
  const v = vapidEnv(); const r = receiver();
  const e = env({ VAPID_PUBLIC_KEY: v.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: v.VAPID_PRIVATE_KEY, VAPID_SUBJECT: v.VAPID_SUBJECT });
  supplier = (u) => (u.startsWith('https://fcm') ? new Response(null, { status: 201 }) : Response.json({ success: true, data: [row({ price: 700 })] }));
  await call('POST', '/api/alerts', { e, body: alertBody() });
  assert.equal((await call('POST', '/api/push', { e, body: { device: DEV_A, subscription: r.sub } })).status, 201);
  supplier = (u) => (u.startsWith('https://fcm') ? new Response(null, { status: 201 }) : Response.json({ success: true, data: [row({ price: 560 })] }));
  calls = [];
  const w = []; await worker.scheduled({}, e, { waitUntil: (p) => w.push(p) }); await Promise.all(w);
  const pushes = calls.filter((c) => c.url.startsWith('https://fcm'));
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].init.headers['content-encoding'], 'aes128gcm');
  const msg = JSON.parse(decrypt(Buffer.from(pushes[0].init.body), r));
  assert.match(msg.title, /نزل السعر/); assert.match(msg.body, /700.*560/);
  supplier = (u) => (u.startsWith('https://fcm') ? new Response(null, { status: 201 }) : Response.json({ success: true, data: [row({ price: 900 })] }));
  calls = []; const w2 = []; e.DB.raw.prepare('UPDATE alerts SET checked = 0').run();
  await worker.scheduled({}, e, { waitUntil: (p) => w2.push(p) }); await Promise.all(w2);
  assert.equal(calls.filter((c) => c.url.startsWith('https://fcm')).length, 0);
});

test('ISS-007 an expired subscription (410) is deleted', async () => {
  const v = vapidEnv(); const r = receiver();
  const e = env({ ...v, keyObj: undefined });
  supplier = (u) => (u.startsWith('https://fcm') ? new Response(null, { status: 410 }) : Response.json({ success: true, data: [row({ price: 700 })] }));
  await call('POST', '/api/alerts', { e, body: alertBody() });
  await call('POST', '/api/push', { e, body: { device: DEV_A, subscription: r.sub } });
  supplier = (u) => (u.startsWith('https://fcm') ? new Response(null, { status: 410 }) : Response.json({ success: true, data: [row({ price: 500 })] }));
  const w = []; await worker.scheduled({}, e, { waitUntil: (p) => w.push(p) }); await Promise.all(w);
  assert.equal(e.DB.raw.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 0);
});

test('ISS-007 drop threshold: at least 3% and 10 currency units', () => {
  assert.equal(isDrop(700, 560), true); assert.equal(isDrop(700, 690), false); assert.equal(isDrop(200, 193), false); assert.equal(isDrop(700, 900), false);
  assert.deepEqual([...unb64u(b64u(new Uint8Array([1, 2, 250])))], [1, 2, 250]);
});

test('load-test supplier override is ignored in production', async () => {
  await call('GET', FQ, { e: env({ SUPPLIER_BASE_OVERRIDE: 'http://127.0.0.1:9100', ENVIRONMENT: 'production' }) });
  assert.ok(calls.every((c) => c.url.startsWith('https://api.travelpayouts.com/')));
  calls = [];
  await call('GET', FQ.replace(D1, day(21)), { e: env({ SUPPLIER_BASE_OVERRIDE: 'http://127.0.0.1:9100', ENVIRONMENT: 'loadtest' }) });
  assert.ok(calls[0].url.startsWith('http://127.0.0.1:9100/aviasales/v3/'));
});
