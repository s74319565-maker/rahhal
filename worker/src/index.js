// Rahhal API worker (Cloudflare Workers).
//   GET  /api/health                 which suppliers are connected
//   GET  /api/flights?...            merged flight offers (Travelpayouts + Duffel)
//   GET  /api/calendar?from&to&month cheapest fare per day
//   GET  /api/hotels?...             hotel rates (LiteAPI)
//   GET  /api/hotel?id               hotel photos, description, reviews
//   GET  /go?t=TOKEN                 signed, logged redirect to a partner
//   GET|POST|DELETE /api/alerts      price alerts per anonymous device
//   GET  /admin/stats                owner statistics (Bearer ADMIN_TOKEN)
//   cron                              re-prices alerts, clears old data

import { json, fail, corsHeaders, allowedOrigins, HttpError, readJson, safeEqual, clientIp, rateLimit } from './lib/http.js';
import { signToken, verifyToken, hostAllowed } from './lib/sign.js';
import * as db from './lib/db.js';
import { tpEnabled, tpFlights, tpCalendar, tpLowest } from './providers/travelpayouts.js';
import { duffelEnabled, duffelFlights } from './providers/duffel.js';
import { liteHotels, liteHotelDetails, liteIsSandbox } from './providers/liteapi.js';
import { validateFlightQuery, validateHotelQuery, flightQueryToParams, hotelQueryToParams, CABINS } from '../../shared/query.js';
import { isIata } from '../../shared/airports.js';
import { isValidYmd } from '../../shared/time.js';

const DEVICE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const LINK_TTL = 2 * 3600e3;

/** "Today" a little behind UTC so travellers in later time zones are never rejected. */
const serverToday = (now = Date.now()) => new Date(now - 14 * 3600e3).toISOString().slice(0, 10);

function withTimeout(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

async function cached(key, ttlSec, produce) {
  const cache = globalThis.caches && globalThis.caches.default;
  const req = new Request('https://cache.rahhal.internal/' + encodeURIComponent(key));
  if (cache) {
    const hit = await cache.match(req);
    if (hit) return hit.json();
  }
  const value = await produce();
  if (cache) {
    try {
      await cache.put(req, new Response(JSON.stringify(value), { headers: { 'cache-control': `public, max-age=${ttlSec}`, 'content-type': 'application/json' } }));
    } catch { /* cache is best-effort */ }
  }
  return value;
}

/** Replaces each seller's raw partner URL with a signed, short-lived token. */
async function signSellers(items, env, kind, route) {
  const now = Date.now();
  for (const it of items) {
    for (const s of it.sellers || it.offers || []) {
      if (s.url && env.LINK_SECRET && hostAllowed(s.url, env)) {
        s.go = await signToken({ u: s.url, p: it.provider, s: s.name, a: s.total, c: s.currency, k: kind, r: route, e: now + LINK_TTL }, env.LINK_SECRET);
      } else s.go = null;
      delete s.url;
    }
  }
  return items;
}

async function flights(url, env) {
  const v = validateFlightQuery(Object.fromEntries(url.searchParams), serverToday());
  if (!v.ok) throw new HttpError('invalid_query', 400, v.error);
  const q = v.q;
  const sources = [];
  if (tpEnabled(env)) sources.push(['Aviasales', (signal) => tpFlights(env, q, fetch, signal)]);
  if (duffelEnabled(env)) sources.push(['Duffel', (signal) => duffelFlights(env, q, fetch, signal)]);
  if (!sources.length) throw new HttpError('no_provider', 503);
  const key = 'f|' + JSON.stringify(flightQueryToParams(q));
  const data = await cached(key, 600, async () => {
    const settled = await Promise.allSettled(sources.map(([, run]) => run(withTimeout(22000))));
    const offers = [];
    const warnings = [];
    const used = [];
    settled.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        offers.push(...r.value.offers);
        used.push(sources[i][0]);
        if (r.value.warning) warnings.push(r.value.warning);
      } else {
        warnings.push(`تعذّر جلب الأسعار من ${sources[i][0]} هذه المرة.`);
        console.warn('provider failed', sources[i][0], String(r.reason).slice(0, 200));
      }
    });
    if (!used.length) throw new HttpError('provider_error', 502);
    if (tpEnabled(env) && q.trip !== 'mc' && offers.filter((o) => o.provider === 'travelpayouts').length < 3) {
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
  const days = await cached(`c|${from}|${to}|${month}`, 3600, () => tpCalendar(env, from, to, month, fetch, withTimeout(12000)));
  return json({ days });
}

async function hotels(url, env) {
  const v = validateHotelQuery(Object.fromEntries(url.searchParams), serverToday());
  if (!v.ok) throw new HttpError('invalid_query', 400, v.error);
  const q = v.q;
  const data = await cached('h|' + JSON.stringify(hotelQueryToParams(q)), 900, async () => {
    let list;
    try {
      list = await liteHotels(env, q, fetch, withTimeout(25000));
    } catch (e) {
      console.warn('liteapi failed', String(e).slice(0, 200));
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
  const data = await cached('hd|' + id, 86400, () => liteHotelDetails(env, id, fetch, withTimeout(15000)));
  return json(data);
}

async function go(url, env, ctx) {
  const p = await verifyToken(url.searchParams.get('t'), env.LINK_SECRET || '');
  if (!p || !hostAllowed(p.u, env)) {
    return new Response('هذا الرابط انتهى أو غير صالح. ارجع إلى رحّال وابحث من جديد.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const id = crypto.randomUUID();
  const dest = new URL(p.u);
  if (dest.hostname.endsWith('aviasales.com')) dest.searchParams.set('sub_id', id.replace(/-/g, ''));
  const click = { id, ts: Date.now(), provider: String(p.p || '').slice(0, 20), seller: String(p.s || '').slice(0, 60), kind: p.k === 'hotel' ? 'hotel' : 'flight', amount: Number(p.a) || null, currency: String(p.c || '').slice(0, 3), route: String(p.r || '').slice(0, 20) };
  ctx.waitUntil(db.logClick(env, click).catch((e) => console.warn('click log failed', String(e))));
  return new Response(null, { status: 302, headers: { location: dest.href, 'cache-control': 'no-store', 'referrer-policy': 'strict-origin' } });
}

function requireDevice(v) {
  if (typeof v !== 'string' || !DEVICE.test(v)) throw new HttpError('invalid_query', 400, 'device');
  return v;
}

async function alerts(req, url, env) {
  if (!db.hasDb(env)) throw new HttpError('no_provider', 503, 'database not configured');
  if (req.method === 'GET') {
    const device = requireDevice(url.searchParams.get('device'));
    return json({ alerts: await db.listAlerts(env, device) });
  }
  if (req.method === 'POST') {
    const b = await readJson(req);
    const device = requireDevice(b.device);
    const v = validateFlightQuery({ trip: b.ret ? 'rt' : 'ow', from: b.from, to: b.to, date: b.date, ret: b.ret || '', cabin: CABINS[b.cabin] ? b.cabin : 'eco' }, serverToday());
    if (!v.ok) throw new HttpError('invalid_query', 400, v.error);
    if (await db.countAlerts(env, device) >= 20) throw new HttpError('invalid_query', 400, 'الحد الأقصى 20 تنبيهاً');
    let first = null;
    if (tpEnabled(env)) { try { first = await tpLowest(env, { ...v.q, ret: v.q.ret }); } catch { first = null; } }
    const a = { id: crypto.randomUUID(), device, from: v.q.from, to: v.q.to, date: v.q.date, ret: v.q.ret || null, cabin: v.q.cabin, created: Date.now(), price: first ? first.price : null, currency: first ? first.currency : null };
    await db.insertAlert(env, a);
    return json({ id: a.id }, 201);
  }
  if (req.method === 'DELETE') {
    const device = requireDevice(url.searchParams.get('device'));
    const id = decodeURIComponent(url.pathname.split('/')[3] || '');
    if (!DEVICE.test(id)) throw new HttpError('invalid_query', 400);
    const n = await db.deleteAlert(env, device, id);
    return n ? json({ ok: true }) : fail('not_found', 404);
  }
  throw new HttpError('http', 405);
}

async function adminStats(req, url, env) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 16 || !safeEqual(token, env.ADMIN_TOKEN)) return fail('unauthorized', 401);
  if (!db.hasDb(env)) throw new HttpError('no_provider', 503);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
  const s = await db.stats(env, Date.now() - days * 864e5);
  const conv = Number(env.CONVERSION_RATE || 0.06);
  const rate = { flight: Number(env.COMMISSION_FLIGHT || 0.011), hotel: Number(env.COMMISSION_HOTEL || 0.05) };
  const clicks = s.byKind.reduce((n, k) => n + k.clicks, 0);
  const value = s.byKind.reduce((n, k) => n + k.value, 0);
  const estimate = s.byKind.reduce((n, k) => n + k.value * conv * (rate[k.kind] || 0), 0);
  return json({ days, totals: { clicks, value, estimate }, byDay: s.byDay, bySeller: s.bySeller, alerts: s.alerts, assumptions: { conversion: conv, ...rate } });
}

function health(env) {
  const flightsP = [];
  if (tpEnabled(env)) flightsP.push('Aviasales');
  if (duffelEnabled(env)) flightsP.push(String(env.DUFFEL_TOKEN).startsWith('duffel_test_') ? 'Duffel (اختبار)' : 'Duffel');
  return json({
    ok: true,
    providers: { flights: flightsP, hotels: [liteIsSandbox(env) ? 'LiteAPI (اختبار)' : 'LiteAPI'] },
    database: db.hasDb(env),
    clickout: Boolean(env.LINK_SECRET && env.TP_MARKER),
  });
}

async function route(req, env, ctx) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const origin = req.headers.get('origin');

  if (req.method === 'OPTIONS') {
    const h = corsHeaders(req, env);
    return new Response(null, { status: h['access-control-allow-origin'] ? 204 : 403, headers: h });
  }
  if (path === '/go' && req.method === 'GET') {
    if (!(await rateLimit(env, 'go:' + clientIp(req)))) return fail('rate_limited', 429);
    return go(url, env, ctx);
  }
  if (path.startsWith('/api/') || path.startsWith('/admin/')) {
    if (origin && !allowedOrigins(env).includes(origin)) return fail('forbidden', 403);
    if (!(await rateLimit(env, 'api:' + clientIp(req)))) return fail('rate_limited', 429);
  }
  if (path === '/api/health') return health(env);
  if (path === '/api/flights' && req.method === 'GET') return flights(url, env);
  if (path === '/api/calendar' && req.method === 'GET') return calendar(url, env);
  if (path === '/api/hotels' && req.method === 'GET') return hotels(url, env);
  if (path === '/api/hotel' && req.method === 'GET') return hotelInfo(url, env);
  if (path === '/api/alerts' || path.startsWith('/api/alerts/')) return alerts(req, url, env);
  if (path === '/admin/stats' && req.method === 'GET') return adminStats(req, url, env);
  if (path === '/') return json({ name: 'rahhal-api', ok: true });
  return fail('not_found', 404);
}

async function runAlerts(env) {
  if (!db.hasDb(env)) return;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  await db.housekeeping(env, today, now);
  if (!tpEnabled(env)) return;
  const due = await db.dueAlerts(env, today, 60);
  for (let i = 0; i < due.length; i += 6) {
    await Promise.all(due.slice(i, i + 6).map(async (a) => {
      try {
        const r = await tpLowest(env, a);
        if (r) await db.recordPrice(env, a.id, now, r.price, r.currency);
        else await db.markChecked(env, a.id, now);
      } catch (e) {
        console.warn('alert check failed', a.id, String(e).slice(0, 120));
      }
    }));
  }
}

export default {
  async fetch(req, env, ctx) {
    let res;
    try {
      res = await route(req, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) res = fail(e.code, e.status, e.message);
      else {
        console.error('unhandled', e && e.stack ? e.stack : String(e));
        res = fail('http', 500);
      }
    }
    const cors = corsHeaders(req, env);
    if (!Object.keys(cors).length || res.status === 302) return res;
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runAlerts(env));
  },
};

export { serverToday, isValidYmd };
