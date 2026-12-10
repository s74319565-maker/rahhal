// LiteAPI (Nuitée) hotel rates. A sandbox key is published in LiteAPI's docs and
// is used when LITEAPI_KEY is not set, so hotel search works on first deploy.
// Docs: https://docs.nuitee.com/reference/post_hotels-rates

import { AP } from '../../../shared/airports.js';

const BASE = 'https://api.liteapi.travel/v3.0';
// Load tests point suppliers at a local simulator. Never honoured in production.
const base = (env) => (env.SUPPLIER_BASE_OVERRIDE && env.ENVIRONMENT !== 'production' ? env.SUPPLIER_BASE_OVERRIDE + '/v3.0' : BASE);
import { SupplierLimited } from '../lib/ops.js';

export const PUBLIC_SANDBOX_KEY = 'sand_c0155ab8-c683-4f26-8f94-b5e92c5797b9';

/** In production the public sandbox key is never used as a silent fallback (ISS-042). */
export const liteKey = (env) => env.LITEAPI_KEY || (env.ENVIRONMENT === 'production' ? '' : PUBLIC_SANDBOX_KEY);
export const liteEnabled = (env) => Boolean(liteKey(env));
export const liteIsSandbox = (env) => /^sand/.test(liteKey(env));

function headers(env, json = false) {
  const h = { 'X-API-Key': liteKey(env), accept: 'application/json' };
  if (json) h['content-type'] = 'application/json';
  return h;
}

/** Spreads adults and children over rooms as evenly as possible. */
export function occupancies(q) {
  const rooms = [];
  for (let i = 0; i < q.rooms; i++) rooms.push({ adults: 0, children: [] });
  for (let i = 0; i < q.adt; i++) rooms[i % q.rooms].adults++;
  // Ages come from the validated query (one per child); suppliers price children by age.
  for (let i = 0; i < q.chd; i++) rooms[i % q.rooms].children.push(q.ages[i]);
  return rooms;
}

const amountOf = (x) => {
  const v = Array.isArray(x) ? x[0] : x;
  return v && Number.isFinite(Number(v.amount)) ? { amount: Number(v.amount), currency: String(v.currency || '').toUpperCase() } : null;
};

export function bookingUrl(env, hotelId, q) {
  const t = env.HOTEL_BOOKING_URL;
  if (!t) return null;
  const vals = { hotelId, checkin: q.in, checkout: q.out, adults: q.adt, children: q.chd, rooms: q.rooms };
  return t.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(vals[k] ?? ''));
}

export function normalizeLite(j, q, env) {
  const info = Object.fromEntries((Array.isArray(j?.hotels) ? j.hotels : []).filter((h) => h && h.id).map((h) => [h.id, h]));
  const out = [];
  for (const d of Array.isArray(j?.data) ? j.data : []) {
    if (!d || typeof d !== 'object' || !d.hotelId) continue;
    const h = info[d.hotelId] || {};
    const offers = [];
    for (const rt of d.roomTypes || []) {
      const r0 = (rt.rates || [])[0] || {};
      const amt = amountOf(rt.offerRetailRate) || amountOf(r0.retailRate && r0.retailRate.total);
      if (!amt) continue;
      const tag = r0.cancellationPolicies && r0.cancellationPolicies.refundableTag;
      offers.push({
        id: String(rt.offerId || '').slice(0, 40), name: env.HOTEL_SELLER_NAME || 'LiteAPI',
        total: Math.round(amt.amount), perAdult: Math.round(amt.amount / q.nights), currency: amt.currency || 'SAR',
        room: r0.name || '', board: r0.boardName || '', refundable: tag === 'RFN' ? true : tag === 'NRFN' ? false : null,
        url: bookingUrl(env, d.hotelId, q),
      });
    }
    if (!offers.length) continue;
    offers.sort((a, b) => a.total - b.total);
    out.push({
      id: String(d.hotelId), provider: 'liteapi', name: h.name || String(d.hotelId), stars: h.stars, rating: h.rating,
      reviews: h.review_count, address: h.address, lat: h.latitude, lng: h.longitude, photo: h.main_photo, amenities: [],
      offers: offers.slice(0, 8),
    });
  }
  return out;
}

export async function liteHotels(env, q, fetchFn = fetch, signal) {
  const city = AP[q.city];
  const body = {
    checkin: q.in, checkout: q.out, currency: String(env.CURRENCY || 'SAR').toUpperCase(), guestNationality: env.GUEST_NATIONALITY || 'SA',
    occupancies: occupancies(q), cityName: city.en, countryCode: city.cc, limit: 40, timeout: 12, includeHotelData: true, maxRatesPerHotel: 8,
  };
  const res = await fetchFn(`${base(env)}/hotels/rates`, { method: 'POST', headers: headers(env, true), body: JSON.stringify(body), signal });
  if (res.status === 204) return [];
  if (res.status === 429) throw new SupplierLimited('liteapi', Number(res.headers.get('retry-after')) || 60);
  if (!res.ok) throw new Error(`liteapi ${res.status}`);
  return normalizeLite(await res.json(), q, env);
}

const stripTags = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();

export async function liteHotelDetails(env, id, fetchFn = fetch, signal) {
  const [info, rev] = await Promise.allSettled([
    fetchFn(`${base(env)}/data/hotel?${new URLSearchParams({ hotelId: id, timeout: '8' })}`, { headers: headers(env), signal }).then((r) => (r.ok ? r.json() : null)),
    fetchFn(`${base(env)}/data/reviews?${new URLSearchParams({ hotelId: id, limit: '10', timeout: '6' })}`, { headers: headers(env), signal }).then((r) => (r.ok ? r.json() : null)),
  ]);
  const d = (info.status === 'fulfilled' && info.value && info.value.data) || {};
  const reviews = (rev.status === 'fulfilled' && rev.value && Array.isArray(rev.value.data)) ? rev.value.data : [];
  return {
    description: stripTags(d.hotelDescription).slice(0, 3000),
    images: (d.hotelImages || []).map((im) => im && (im.urlHd || im.url)).filter((u) => typeof u === 'string' && u.startsWith('https://')).slice(0, 20),
    facilities: (d.hotelFacilities || []).filter((f) => typeof f === 'string').slice(0, 30),
    checkin: d.checkinCheckoutTimes?.checkin || '',
    checkout: d.checkinCheckoutTimes?.checkout || '',
    reviews: reviews.slice(0, 10).map((r) => ({
      score: r.averageScore, name: r.name, country: r.country, date: String(r.date || '').slice(0, 10),
      headline: r.headline, pros: r.pros, cons: r.cons,
    })),
  };
}
