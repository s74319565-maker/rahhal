// Sayro API worker (Cloudflare Workers).
//   GET  /api/health                 which suppliers are connected, database and push status
//   GET  /api/flights?...            merged flight offers (Travelpayouts + Duffel)
//   GET  /api/calendar?from&to&month cheapest fare per day
//   GET  /api/hotels?...             hotel rates (LiteAPI)
//   GET  /api/hotel?id               hotel photos, description, reviews
//   GET  /go?t=TOKEN                 signed, logged redirect to a partner
//   GET|POST|DELETE /api/alerts      price alerts per anonymous device (DELETE without id = all)
//   POST|DELETE /api/push            Web Push subscription per anonymous device
//   GET  /admin/stats                owner statistics (Bearer ADMIN_TOKEN)
//   cron                             re-prices alerts, notifies price drops, clears old data

import { json, fail, corsHeaders, allowedOrigins, HttpError, readJson, safeEqual, clientIp, rateLimit } from './lib/http.js';
import { signToken, verifyToken, hostAllowed } from './lib/sign.js';
import * as db from './lib/db.js';
import { log, circuit, coalesce, SupplierLimited } from './lib/ops.js';
import { cleanSubscription, vapidConfigured, sendPush } from './lib/webpush.js';
import { tpEnabled, tpFlights, tpCalendar, tpLowest } from './providers/travelpayouts.js';
import { duffelEnabled, duffelFlights, duffelIsTest } from './providers/duffel.js';
import { liteHotels, liteHotelDetails, liteIsSandbox, liteEnabled } from './providers/liteapi.js';
import { validateFlightQuery, validateHotelQuery, flightQueryToParams, hotelQueryToParams, CABINS } from '../../shared/query.js';
import { isIata, AP } from '../../shared/airports.js';
import { isValidYmd } from '../../shared/time.js';

const DEVICE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const LINK_TTL = 2 * 3600e3;
const MAX_ALERTS = 20;
/** A price drop worth a notification: at least 3% and 10 units of currency. */
export const isDrop = (prev, now) => prev > 0 && now > 0 && now <= prev * 0.97 && prev - now >= 10;

/** "Today" a little behind UTC so travellers in later time zones are never rejected. */
const serverToday = (now = Date.now()) => new Date(now - 14 * 3600e3).toISOString().slice(0, 10);

function withTimeout(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

async function cached(key, ttlSec, produce) {
  const cache = globalThis.caches && globalThis.caches.default;
  const req = new Request('https://cache.sayro.internal/' + encodeURIComponent(key));
  if (cache) {
    const hit = await cache.match(req);
    if (hit) return hit.json();
  }
  // Identical concurrent searches in this isolate share one supplier call (ISS-016).
  return coalesce(key, async () => {
    const value = await produce();
    if (cache) {
      try {
        await cache.put(req, new Response(JSON.stringify(value), { headers: { 'cache-control': `public, max-age=${ttlSec}`, 'content-type': 'application/json' } }));
      } catch { /* cache is best-effort */ }
    }
    return value;
  });
}

const sha256hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const track = (ctx, env, kind) => ctx.waitUntil(db.bump(env, kind).catch((e) => log('warn', 'bump_failed', { kind, err: String(e).slice(0, 80) })));

/** Replaces each seller's raw partner URL with a signed, short-lived token. */
async function signSellers(items, env, kind, route) {
  const now = Date.now();
  for (const it of items) {
    for (const s of it.sellers || it.offers || []) {
      if (s.url && env.LINK_SECRET && hostAllowed(s.url, env)) {
        s.go = await signToken({ u: s.url, p: it.provider, s: s.name, a: s.total, c: s.currency, k: kind, r: route, e: now + LINK_TTL, n: crypto.randomUUID() }, env.LINK_SECRET);
      } else s.go = null;
      delete s.url;
    }
  }
  return items;
}

/** Runs one supplier behind its circuit breaker. */
async function guarded(name, run) {
  const c = circuit(name);
  if (c.open) throw new HttpError('provider_busy', 503, name + ' circuit open');
  try {
    const out = await run();
    c.success();
    return out;
  } catch (e) {
    c.failure();
    throw e;
  }
}

async function flights(url, env, ctx) {
  const v = validateFlightQuery(Object.fromEntries(url.searchParams), serverToday());
  if (!v.ok) throw new HttpError('invalid_query', 400, v.error);
  const q = v.q;
  const sources = [];
  if (tpEnabled(env)) sources.push(['Aviasales', (signal) => guarded('travelpayouts', () => tpFlights(env, q, fetch, signal))]);
  if (duffelEnabled(env)) sources.push(['Duffel', (signal) => guarded('duffel', () => duffelFlights(env, q, fetch, signal))]);
  if (!sources.length) throw new HttpError('no_provider', 503);
  track(ctx, env, 'search_flight');
  const key = 'f|' + JSON.stringify(flightQueryToParams(q));
  const data = await cached(key, 600, async () => {
    const settled = await Promise.allSettled(sources.map(([, run]) => run(withTimeout(22000))));
    const offers = [];
    const warnings = [];
    const used = [];
    let limited = 0;
    settled.forEach((r, i) => {
      const name = sources[i][0];
      if (r.status === 'fulfilled') {
        offers.push(...r.value.offers);
        used.push(name);
        if (r.value.warning) warnings.push(r.value.warning);
        return;
      }
      const busy = r.reason instanceof SupplierLimited || (r.reason instanceof HttpError && r.reason.code === 'provider_busy');
      if (busy) limited += 1;
      warnings.push(busy ? `${name} مشغول حالياً، النتائج منه غير متاحة لدقائق.` : `تعذّر جلب الأسعار من ${name} هذه المرة.`);
      log('warn', 'provider_failed', { provider: name, busy, err: String(r.reason).slice(0, 200) });
    });
    if (!used.length) throw limited ? new HttpError('provider_busy', 503) : new HttpError('provider_error', 502);
    if (used.includes('Aviasales') && q.trip !== 'mc' && offers.filter((o) => o.provider === 'travelpayouts').length < 3) {
      warnings.push('أسعار Aviasales محفوظة من عمليات بحث حديثة، وقد تظهر عروض أكثر في موقعهم.');
    }
    await signSellers(offers, env, 'flight', `${q.from}-${q.to}`);
    return { offers, sources: used, warnings, currency: env.CURRENCY || 'SAR' };
  });
  return json(data);
}

async function calendar(url, env) {
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const month = url.searchParams.get('month') || '';
  if (!isIata(from) || !isIata(to) || !/^\d{4}-\d{2}$/.test(month)) throw new HttpError('invalid_query', 400);
  if (!tpEnabled(env)) return json({ days: {} });
  const days = await cached(`c|${from}|${to}|${month}`, 3600, () => guarded('travelpayouts', () => tpCalendar(env, from, to, month, fetch, withTimeout(12000))));
  return json({ days });
}

async function hotels(url, env, ctx) {
  const v = validateHotelQuery(Object.fromEntries(url.searchParams), serverToday());
  if (!v.ok) throw new HttpError('invalid_query', 400, v.error);
  if (!liteEnabled(env)) throw new HttpError('no_provider', 503);
  const q = v.q;
  track(ctx, env, 'search_hotel');
  const data = await cached('h|' + JSON.stringify(hotelQueryToParams(q)), 900, async () => {
    let list;
    try {
      list = await guarded('liteapi', () => liteHotels(env, q, fetch, withTimeout(25000)));
    } catch (e) {
      log('warn', 'provider_failed', { provider: 'LiteAPI', err: String(e).slice(0, 200) });
      if (e instanceof SupplierLimited || (e instanceof HttpError && e.code === 'provider_busy')) throw new HttpError('provider_busy', 503);
      throw new HttpError('provider_error', 502);
    }
    await signSellers(list, env, 'hotel', q.city);
    return { hotels: list, sandbox: liteIsSandbox(env) };
  });
  return json(data);
}

async function hotelInfo(url, env) {
  const id = url.searchParams.get('id') || '';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new HttpError('invalid_query', 400);
  if (!liteEnabled(env)) throw new HttpError('no_provider', 503);
  const data = await cached('hd|' + id, 86400, () => liteHotelDetails(env, id, fetch, withTimeout(15000)));
  return json(data);
}

async function go(url, env, ctx) {
  const t = url.searchParams.get('t');
  const p = await verifyToken(t, env.LINK_SECRET || '');
  if (!p || !hostAllowed(p.u, env)) {
    return new Response('هذا الرابط انتهى أو غير صالح. ارجع إلى سَيرو وابحث من جديد.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }
  const id = crypto.randomUUID();
  const dest = new URL(p.u);
  if (dest.hostname.endsWith('aviasales.com')) dest.searchParams.set('sub_id', id.replace(/-/g, ''));
  const click = { id, ts: Date.now(), provider: String(p.p || '').slice(0, 20), seller: String(p.s || '').slice(0, 60), kind: p.k === 'hotel' ? 'hotel' : 'flight', amount: Number(p.a) || null, currency: String(p.c || '').slice(0, 3), route: String(p.r || '').slice(0, 20), tokenHash: await sha256hex(t) };
  // A replayed token still redirects, but only its first use is counted (ISS-025).
  ctx.waitUntil(db.logClick(env, click).then((first) => first && db.bump(env, 'clickout_' + click.kind)).catch((e) => log('warn', 'click_log_failed', { err: String(e).slice(0, 120) })));
  return new Response(null, { status: 302, headers: { location: dest.href, 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' } });
}

function requireDevice(v) {
  if (typeof v !== 'string' || !DEVICE.test(v)) throw new HttpError('invalid_query', 400, 'device');
  return v;
}

async function alerts(req, url, env) {
  if (!db.hasDb(env)) throw new HttpError('no_provider', 503, 'database not configured');
  const id = decodeURIComponent(url.pathname.split('/')[3] || '');
  if (req.method === 'GET' && !id) {
    const device = requireDevice(url.searchParams.get('device'));
    return json({ alerts: await db.listAlerts(env, device) });
  }
  if (req.method === 'POST' && !id) {
    // Writes have their own, smaller budget per IP (ISS-014): creating alerts costs supplier quota.
    if (!(await rateLimit(env, 'alertw:' + clientIp(req), 'RL_WRITE', 10))) return fail('rate_limited', 429);
    const b = await readJson(req);
    const device = requireDevice(b.device);
    const v = validateFlightQuery({ trip: b.ret ? 'rt' : 'ow', from: b.from, to: b.to, date: b.date, ret: b.ret || '', cabin: CABINS[b.cabin] ? b.cabin : 'eco' }, serverToday());
    if (!v.ok) throw new HttpError('invalid_query', 400, v.error);
    if (await db.countAlerts(env, device) >= MAX_ALERTS) throw new HttpError('invalid_query', 400, 'الحد الأقصى 20 تنبيهاً');
    let first = null;
    if (tpEnabled(env)) { try { first = await guarded('travelpayouts', () => tpLowest(env, { ...v.q, ret: v.q.ret })); } catch { first = null; } }
    const a = { id: crypto.randomUUID(), device, from: v.q.from, to: v.q.to, date: v.q.date, ret: v.q.ret || null, cabin: v.q.cabin, created: Date.now(), price: first ? first.price : null, currency: first ? first.currency : null };
    if (!(await db.insertAlert(env, a, MAX_ALERTS))) throw new HttpError('invalid_query', 400, 'الحد الأقصى 20 تنبيهاً');
    return json({ id: a.id }, 201);
  }
  if (req.method === 'DELETE') {
    const device = requireDevice(url.searchParams.get('device'));
    if (!id) { await db.deleteDevice(env, device); return json({ ok: true }); }
    if (!DEVICE.test(id)) throw new HttpError('invalid_query', 400);
    const n = await db.deleteAlert(env, device, id);
    return n ? json({ ok: true }) : fail('not_found', 404);
  }
  return methodNotAllowed(id ? 'DELETE' : 'GET, POST, DELETE');
}

async function push(req, url, env) {
  if (!db.hasDb(env)) throw new HttpError('no_provider', 503, 'database not configured');
  if (req.method === 'POST') {
    if (!vapidConfigured(env)) throw new HttpError('no_provider', 503, 'push not configured');
    if (!(await rateLimit(env, 'pushw:' + clientIp(req), 'RL_WRITE', 10))) return fail('rate_limited', 429);
    const b = await readJson(req);
    const device = requireDevice(b.device);
    const s = cleanSubscription(b.subscription, env);
    if (!s) throw new HttpError('invalid_query', 400, 'subscription');
    await db.savePush(env, device, s);
    return json({ ok: true }, 201);
  }
  if (req.method === 'DELETE') {
    await db.deletePush(env, requireDevice(url.searchParams.get('device')));
    return json({ ok: true });
  }
  return methodNotAllowed('POST, DELETE');
}

async function adminStats(req, url, env) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const ok = Boolean(env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 16 && safeEqual(token, env.ADMIN_TOKEN));
  if (db.hasDb(env)) await db.logAdmin(env, ok).catch(() => {});
  if (!ok) { log('warn', 'admin_denied', {}); return fail('unauthorized', 401); }
  if (!db.hasDb(env)) throw new HttpError('no_provider', 503);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
  const s = await db.stats(env, Date.now() - days * 864e5);
  const conv = Number(env.CONVERSION_RATE || 0.06);
  const rate = { flight: Number(env.COMMISSION_FLIGHT || 0.011), hotel: Number(env.COMMISSION_HOTEL || 0.05) };
  const clicks = s.byKind.reduce((n, k) => n + k.clicks, 0);
  const value = s.byKind.reduce((n, k) => n + k.value, 0);
  const estimate = s.byKind.reduce((n, k) => n + k.value * conv * (rate[k.kind] || 0), 0);
  return json({ days, totals: { clicks, value, estimate }, byDay: s.byDay, bySeller: s.bySeller, alerts: s.alerts, funnel: s.funnel, pushSubscribers: s.pushSubscribers, adminFailedLogins: s.adminFailedLogins, assumptions: { conversion: conv, ...rate } });
}

async function health(env) {
  const flightsP = [];
  if (tpEnabled(env)) flightsP.push('Aviasales');
  if (duffelEnabled(env)) flightsP.push(duffelIsTest(env) ? 'Duffel (اختبار)' : 'Duffel');
  let dbOk = false;
  if (db.hasDb(env)) { try { dbOk = Boolean(await env.DB.prepare('SELECT 1 AS ok').first()); } catch { dbOk = false; } }
  const checks = { database: dbOk, linkSigning: Boolean(env.LINK_SECRET && String(env.LINK_SECRET).length >= 16), affiliateMarker: Boolean(env.TP_MARKER), flights: flightsP.length > 0, hotels: liteEnabled(env), push: vapidConfigured(env) };
  const ok = checks.database && checks.linkSigning && checks.flights;
  return json({
    ok,
    environment: env.ENVIRONMENT || 'development',
    providers: { flights: flightsP, hotels: liteEnabled(env) ? [liteIsSandbox(env) ? 'LiteAPI (اختبار)' : 'LiteAPI'] : [] },
    database: dbOk,
    clickout: Boolean(env.LINK_SECRET && env.TP_MARKER),
    push: checks.push,
    vapidPublicKey: checks.push ? env.VAPID_PUBLIC_KEY : '',
    checks,
  }, ok ? 200 : 503);
}

function methodNotAllowed(allow) {
  return json({ error: 'method_not_allowed', message: '' }, 405, { allow });
}

const ROUTES = {
  '/api/health': ['GET'], '/api/flights': ['GET'], '/api/calendar': ['GET'], '/api/hotels': ['GET'], '/api/hotel': ['GET'], '/admin/stats': ['GET'],
};

async function route(req, env, ctx) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const origin = req.headers.get('origin');

  if (req.method === 'OPTIONS') {
    const h = corsHeaders(req, env);
    return new Response(null, { status: h['access-control-allow-origin'] ? 204 : 403, headers: h });
  }
  if (path === '/go') {
    if (req.method !== 'GET') return methodNotAllowed('GET');
    if (!(await rateLimit(env, 'go:' + clientIp(req)))) return fail('rate_limited', 429);
    return go(url, env, ctx);
  }
  if (path.startsWith('/api/') || path.startsWith('/admin/')) {
    if (origin && !allowedOrigins(env).includes(origin)) return fail('forbidden', 403);
    if (!(await rateLimit(env, 'api:' + clientIp(req)))) return fail('rate_limited', 429);
  }
  if (ROUTES[path] && !ROUTES[path].includes(req.method)) return methodNotAllowed(ROUTES[path].join(', '));
  if (path === '/api/health') return health(env);
  if (path === '/api/flights') return flights(url, env, ctx);
  if (path === '/api/calendar') return calendar(url, env);
  if (path === '/api/hotels') return hotels(url, env, ctx);
  if (path === '/api/hotel') return hotelInfo(url, env);
  if (path === '/api/alerts' || path.startsWith('/api/alerts/')) return alerts(req, url, env);
  if (path === '/api/push') return push(req, url, env);
  if (path === '/admin/stats') return adminStats(req, url, env);
  if (path === '/') return json({ name: 'sayro-api', ok: true });
  return fail('not_found', 404);
}

async function notifyDrop(env, a, price, currency) {
  if (!vapidConfigured(env)) return;
  const sub = await db.getPush(env, a.device);
  if (!sub) return;
  const city = (c) => (AP[c] ? AP[c].city : c);
  const message = { title: `نزل السعر: ${city(a.from)} ← ${city(a.to)}`, body: `من ${Math.round(a.last_price)} إلى ${Math.round(price)} ${currency || ''}`.trim(), url: '#/alerts', tag: 'alert-' + a.id };
  const r = await sendPush(sub, message, env);
  if (r === 'gone') await db.deletePush(env, a.device);
  log(r === 'error' ? 'warn' : 'info', 'push_sent', { result: r, alert: a.id });
}

async function runAlerts(env) {
  if (!db.hasDb(env)) return;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  await db.housekeeping(env, today, now);
  if (!tpEnabled(env)) return;
  const due = await db.dueAlerts(env, today, 60);
  let failed = 0;
  for (let i = 0; i < due.length; i += 6) {
    await Promise.all(due.slice(i, i + 6).map(async (a) => {
      try {
        const r = await tpLowest(env, a);
        if (r) {
          await db.recordPrice(env, a.id, now, r.price, r.currency);
          if (a.last_price != null && isDrop(a.last_price, r.price)) await notifyDrop(env, a, r.price, r.currency);
        } else await db.markChecked(env, a.id, now);
      } catch (e) {
        failed += 1;
        log('warn', 'alert_check_failed', { alert: a.id, err: String(e).slice(0, 120) });
      }
    }));
  }
  log(failed && failed === due.length ? 'error' : 'info', 'cron_alerts', { due: due.length, failed });
}

export default {
  async fetch(req, env, ctx) {
    const rid = crypto.randomUUID().slice(0, 8);
    let res;
    try {
      res = await route(req, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) res = fail(e.code, e.status, e.message);
      else {
        log('error', 'unhandled', { rid, path: new URL(req.url).pathname, err: e && e.stack ? String(e.stack).slice(0, 800) : String(e) });
        res = fail('http', 500);
      }
    }
    if (res.status >= 500) log('warn', 'http_5xx', { rid, status: res.status, path: new URL(req.url).pathname });
    const cors = corsHeaders(req, env);
    const out = new Response(res.body, res);
    out.headers.set('x-request-id', rid);
    if (res.status === 503 && !out.headers.get('retry-after')) out.headers.set('retry-after', '30');
    if (res.status !== 302) for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runAlerts(env).catch((e) => log('error', 'cron_failed', { err: String(e).slice(0, 300) })));
  },
};

export { serverToday, isValidYmd };
