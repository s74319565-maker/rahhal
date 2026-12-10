// Travelpayouts / Aviasales Data API: cached fares found by Aviasales users in the
// last days, plus affiliate deep links that pay commission on bookings.
// Docs: https://support.travelpayouts.com/hc/en-us/articles/203956163

import { paxWeight } from '../../../shared/query.js';
import { SupplierLimited } from '../lib/ops.js';
import { hash } from '../../../src/core/random.js';

const BASE = 'https://api.travelpayouts.com/aviasales/v3';
// Load tests point suppliers at a local simulator. Never honoured in production.
const base = (env) => (env.SUPPLIER_BASE_OVERRIDE && env.ENVIRONMENT !== 'production' ? env.SUPPLIER_BASE_OVERRIDE + '/aviasales/v3' : BASE);
const CODE3 = /^[A-Z]{3}$/;

export const tpEnabled = (env) => Boolean(env.TP_TOKEN);

async function call(env, path, params, fetchFn, signal) {
  const url = `${base(env)}/${path}?${new URLSearchParams(params)}`;
  const res = await fetchFn(url, { headers: { 'X-Access-Token': env.TP_TOKEN, accept: 'application/json' }, signal });
  if (res.status === 429) throw new SupplierLimited('travelpayouts', Number(res.headers.get('retry-after')) || 60);
  if (!res.ok) throw new Error(`travelpayouts ${res.status}`);
  const j = await res.json();
  if (j && j.success === false) throw new Error('travelpayouts error: ' + String(j.error || '').slice(0, 80));
  return j;
}

const addMin = (iso, min) => new Date(Date.parse(iso) + min * 6e4).toISOString();

export function deepLink(env, link) {
  if (typeof link !== 'string' || !link.startsWith('/')) return null;
  const u = new URL('https://www.aviasales.com' + link);
  if (env.TP_MARKER) u.searchParams.set('marker', env.TP_MARKER);
  return u.href;
}

/** One Data API row -> the shared offer shape (sellers get signed tokens later). */
export function normalizeTp(d, q, currency, env) {
  if (!d || typeof d !== 'object' || !d.departure_at || !Number.isFinite(Number(d.price)) || Number.isNaN(Date.parse(d.departure_at))) return null;
  if (d.return_at && Number.isNaN(Date.parse(d.return_at))) return null;
  const from = CODE3.test(d.origin_airport) ? d.origin_airport : d.origin;
  const to = CODE3.test(d.destination_airport) ? d.destination_airport : d.destination;
  const durTo = Number(d.duration_to || (d.return_at ? 0 : d.duration) || 0);
  if (!durTo) return null;
  const dep = new Date(d.departure_at).toISOString();
  const slices = [{ from, to, dep, arr: addMin(dep, durTo), duration: durTo, stops: Number(d.transfers) || 0, via: [], segments: [] }];
  if (d.return_at && Number(d.duration_back)) {
    const rdep = new Date(d.return_at).toISOString();
    slices.push({ from: to, to: from, dep: rdep, arr: addMin(rdep, Number(d.duration_back)), duration: Number(d.duration_back), stops: Number(d.return_transfers) || 0, via: [], segments: [] });
  }
  const per = Math.round(Number(d.price));
  return {
    id: 'tp-' + hash([d.airline, d.flight_number, d.departure_at, d.return_at, per].join('|')).toString(36),
    provider: 'travelpayouts',
    airline: { code: String(d.airline || '').toUpperCase(), name: '' },
    slices,
    approx: true,
    bags: { carry: null, checked: null },
    refundable: null,
    changeable: null,
    sellers: [{ id: 'aviasales', name: 'Aviasales', perAdult: per, total: Math.round(per * paxWeight(q)), currency, url: deepLink(env, d.link) }],
  };
}

export async function tpFlights(env, q, fetchFn = fetch, signal) {
  if (q.trip === 'mc') return { offers: [], warning: 'مصدر Aviasales لا يدعم الرحلات متعددة المدن.' };
  const currency = String(env.CURRENCY || 'SAR').toUpperCase();
  const params = {
    origin: q.from, destination: q.to, departure_at: q.date, currency: currency.toLowerCase(), market: env.TP_MARKET || 'sa',
    sorting: 'price', limit: '30', unique: 'false', direct: 'false', one_way: q.trip === 'rt' ? 'false' : 'true',
  };
  if (q.trip === 'rt') params.return_at = q.ret;
  const j = await call(env, 'prices_for_dates', params, fetchFn, signal);
  const cur = String(j.currency || currency).toUpperCase();
  const offers = (Array.isArray(j.data) ? j.data : [])
    .filter((d) => d && typeof d === 'object' && String(d.departure_at || '').slice(0, 10) === q.date && (q.trip !== 'rt' || String(d.return_at || '').slice(0, 10) === q.ret))
    .map((d) => normalizeTp(d, q, cur, env)).filter(Boolean);
  return { offers };
}

/** Cheapest fare per departure day in a month, for the price calendar. */
export async function tpCalendar(env, from, to, ym, fetchFn = fetch, signal) {
  const currency = String(env.CURRENCY || 'SAR').toLowerCase();
  const j = await call(env, 'grouped_prices', { origin: from, destination: to, departure_at: ym, group_by: 'departure_at', currency, market: env.TP_MARKET || 'sa' }, fetchFn, signal);
  const days = {};
  for (const [date, v] of Object.entries(j.data || {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Number(v && v.price))) days[date] = Math.round(Number(v.price));
  }
  return days;
}

/** Lowest current fare for a price alert. */
export async function tpLowest(env, a, fetchFn = fetch) {
  const q = { trip: a.ret ? 'rt' : 'ow', from: a.from, to: a.to, date: a.date, ret: a.ret || '', adt: 1, chd: 0, inf: 0, cabin: a.cabin };
  const { offers } = await tpFlights(env, q, fetchFn);
  if (!offers.length) return null;
  const best = offers.reduce((x, y) => (y.sellers[0].perAdult < x.sellers[0].perAdult ? y : x));
  return { price: best.sellers[0].perAdult, currency: best.sellers[0].currency };
}
