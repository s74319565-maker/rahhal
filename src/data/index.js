// One entry point for data. With an API address configured it talks to the
// worker; otherwise it serves the offline demo. Either way the UI gets
// sanitized offers of the same shape.

import { isLive, CONFIG } from '../config.js';
import { request, qs, ApiError } from './api.js';
import { mockFlights, mockCalendar, mockHotels } from './mock.js';
import { sanitizeFlightOffer, sanitizeHotel, sanitizeList } from '../../shared/model.js';
import { flightQueryToParams, hotelQueryToParams } from '../../shared/query.js';
import { todayYmd } from '../../shared/time.js';

const delay = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new ApiError('cancelled')); }, { once: true });
});

export async function searchFlights(q, signal) {
  if (!isLive()) {
    await delay(700, signal);
    return { offers: sanitizeList(mockFlights(q, todayYmd()), sanitizeFlightOffer), sources: ['demo'], demo: true };
  }
  const data = await request('/api/flights?' + qs(flightQueryToParams(q)), { signal });
  return {
    offers: sanitizeList(data?.offers, sanitizeFlightOffer),
    sources: Array.isArray(data?.sources) ? data.sources.map(String).slice(0, 5) : [],
    warnings: Array.isArray(data?.warnings) ? data.warnings.map((w) => String(w).slice(0, 160)).slice(0, 5) : [],
    demo: false,
  };
}

const calCache = new Map();
export async function priceCalendar(from, to, ym, signal) {
  const key = [from, to, ym, isLive()].join('|');
  if (calCache.has(key)) return calCache.get(key);
  let days = {};
  if (!isLive()) days = mockCalendar(from, to, ym, todayYmd());
  else {
    const data = await request('/api/calendar?' + qs({ from, to, month: ym }), { signal, timeout: 15000 });
    for (const [d, p] of Object.entries(data?.days || {})) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Number(p))) days[d] = Number(p);
    }
  }
  calCache.set(key, days);
  return days;
}

export async function searchHotels(q, signal) {
  if (!isLive()) {
    await delay(700, signal);
    return { hotels: sanitizeList(mockHotels(q, todayYmd()), sanitizeHotel), demo: true };
  }
  const data = await request('/api/hotels?' + qs(hotelQueryToParams(q)), { signal });
  return { hotels: sanitizeList(data?.hotels, sanitizeHotel), demo: false, sandbox: data?.sandbox === true };
}

export async function hotelDetails(id, signal) {
  if (!isLive() || id.startsWith('demo-')) return { images: [], description: '', facilities: [], reviews: [], checkin: '', checkout: '' };
  const d = await request('/api/hotel?' + qs({ id }), { signal, timeout: 15000 });
  const s = (v, n) => (v == null ? '' : String(v).slice(0, n));
  return {
    description: s(d?.description, 3000),
    images: (Array.isArray(d?.images) ? d.images : []).filter((u) => typeof u === 'string' && u.startsWith('https://')).slice(0, 20),
    facilities: (Array.isArray(d?.facilities) ? d.facilities : []).map((f) => s(f, 50)).slice(0, 30),
    checkin: s(d?.checkin, 10),
    checkout: s(d?.checkout, 10),
    reviews: (Array.isArray(d?.reviews) ? d.reviews : []).slice(0, 10).map((r) => ({
      score: Number.isFinite(Number(r?.score)) ? Number(r.score) : null,
      name: s(r?.name, 40), country: s(r?.country, 4), date: s(r?.date, 10),
      headline: s(r?.headline, 140), pros: s(r?.pros, 600), cons: s(r?.cons, 600),
    })),
  };
}

/** Builds the click-out address for a signed offer token from the API. */
export const goUrl = (token) => `${CONFIG.apiBase}/go?t=${encodeURIComponent(token)}`;

/* Price alerts live on the server, keyed by an unguessable per-device id. */
export async function listAlerts(device) {
  const d = await request('/api/alerts?' + qs({ device }));
  return Array.isArray(d?.alerts) ? d.alerts : [];
}
export async function createAlert(device, q) {
  return request('/api/alerts', { method: 'POST', body: { device, from: q.from, to: q.to, date: q.date, ret: q.trip === 'rt' ? q.ret : '', cabin: q.cabin } });
}
export async function deleteAllAlerts(device) {
  return request('/api/alerts?' + qs({ device }), { method: 'DELETE' });
}
export async function deleteAlert(device, id) {
  return request('/api/alerts/' + encodeURIComponent(id) + '?' + qs({ device }), { method: 'DELETE' });
}

export async function health() {
  if (!isLive()) return { live: false };
  try {
    const d = await request('/api/health', { timeout: 8000, allowStatus: [503] });
    return { live: true, degraded: d?.ok === false, flights: d?.providers?.flights || [], hotels: d?.providers?.hotels || [], push: d?.push === true, vapidPublicKey: typeof d?.vapidPublicKey === 'string' ? d.vapidPublicKey : '' };
  } catch {
    return { live: true, down: true };
  }
}

/* Web Push: one subscription per device, used only for price-drop alerts. */
export async function subscribePush(device, subscription) {
  return request('/api/push', { method: 'POST', body: { device, subscription } });
}
export async function unsubscribePush(device) {
  return request('/api/push?' + qs({ device }), { method: 'DELETE' });
}
