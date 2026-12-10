// Duffel flight search: full itineraries with segments, baggage and fare
// conditions. A test token (duffel_test_...) is free and returns sandbox data.
// Docs: https://duffel.com/docs/api/offer-requests

import { localIsoToUtc, parseIsoDuration, minutesBetween } from '../../../shared/time.js';
import { tzOf } from '../../../shared/airports.js';
import { SupplierLimited } from '../lib/ops.js';

const CABIN = { eco: 'economy', prem: 'premium_economy', biz: 'business', first: 'first' };

export const duffelIsTest = (env) => String(env.DUFFEL_TOKEN || '').startsWith('duffel_test_');
/** Test-mode Duffel data never reaches production users (ISS-023): its offers cannot be bought. */
export const duffelEnabled = (env) => Boolean(env.DUFFEL_TOKEN) && !(env.ENVIRONMENT === 'production' && duffelIsTest(env));

function passengers(q) {
  return [
    ...Array.from({ length: q.adt }, () => ({ type: 'adult' })),
    ...Array.from({ length: q.chd }, () => ({ age: 8 })),
    ...Array.from({ length: q.inf }, () => ({ type: 'infant_without_seat' })),
  ];
}

function toUtc(local, place) {
  const tz = (place && place.time_zone) || tzOf(place && place.iata_code);
  return localIsoToUtc(local, tz);
}

export function normalizeDuffel(o, q, env) {
  if (!o || !Array.isArray(o.slices) || !o.slices.length) return null;
  const slices = o.slices.map((s) => {
    const segs = (s.segments || []).map((g) => {
      const dep = toUtc(g.departing_at, g.origin);
      const arr = toUtc(g.arriving_at, g.destination);
      return {
        from: g.origin?.iata_code, to: g.destination?.iata_code, dep, arr,
        duration: parseIsoDuration(g.duration) ?? minutesBetween(dep, arr),
        flight: `${g.marketing_carrier?.iata_code || ''} ${g.marketing_carrier_flight_number || ''}`.trim(),
        carrier: g.marketing_carrier?.iata_code || '', carrierName: g.marketing_carrier?.name || '', aircraft: g.aircraft?.name || '',
      };
    });
    if (!segs.length) return null;
    return {
      from: s.origin?.iata_code || segs[0].from, to: s.destination?.iata_code || segs[segs.length - 1].to,
      dep: segs[0].dep, arr: segs[segs.length - 1].arr,
      duration: parseIsoDuration(s.duration) ?? minutesBetween(segs[0].dep, segs[segs.length - 1].arr),
      stops: segs.length - 1, via: segs.slice(0, -1).map((g) => g.to), segments: segs,
    };
  });
  if (slices.some((s) => !s)) return null;
  const bags = o.slices[0]?.segments?.[0]?.passengers?.[0]?.baggages || [];
  const checked = bags.filter((b) => b.type === 'checked').reduce((n, b) => n + (Number(b.quantity) || 0), 0);
  const carry = bags.some((b) => b.type === 'carry_on' && Number(b.quantity) > 0);
  const total = Number(o.total_amount);
  if (!Number.isFinite(total)) return null;
  const pax = q.adt + q.chd + q.inf;
  const cond = (k) => (o.conditions && o.conditions[k] ? Boolean(o.conditions[k].allowed) : null);
  return {
    id: 'df-' + String(o.id).replace(/[^A-Za-z0-9_]/g, '').slice(0, 60),
    provider: 'duffel',
    airline: { code: o.owner?.iata_code || '', name: o.owner?.name || '' },
    slices,
    bags: { carry: carry ? 7 : null, checked: null, pieces: checked },
    refundable: cond('refund_before_departure'),
    changeable: cond('change_before_departure'),
    approx: false,
    sellers: [{
      id: 'duffel', name: duffelIsTest(env) ? 'Duffel (بيئة اختبار)' : 'Duffel',
      total: Math.round(total), perAdult: Math.round(total / Math.max(1, pax)), currency: String(o.total_currency || 'USD').toUpperCase(),
      note: duffelIsTest(env) ? 'بيانات اختبار، بدون حجز فعلي' : '', url: null,
    }],
  };
}

export async function duffelFlights(env, q, fetchFn = fetch, signal) {
  const body = {
    data: {
      slices: q.legs.map((l) => ({ origin: l.from, destination: l.to, departure_date: l.date })),
      passengers: passengers(q),
      cabin_class: CABIN[q.cabin] || 'economy',
      max_connections: 2,
    },
  };
  const res = await fetchFn('https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=15000', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.DUFFEL_TOKEN}`, 'duffel-version': 'v2', 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (res.status === 429) throw new SupplierLimited('duffel', Number(res.headers.get('retry-after')) || 60);
  if (!res.ok) throw new Error(`duffel ${res.status}`);
  const j = await res.json();
  const offers = (j?.data?.offers || [])
    .filter((o) => o && typeof o === 'object')
    .sort((a, b) => Number(a.total_amount) - Number(b.total_amount))
    .slice(0, 50)
    .map((o) => normalizeDuffel(o, q, env))
    .filter(Boolean);
  return { offers, warning: duffelIsTest(env) ? 'جزء من النتائج من بيئة اختبار Duffel وليست أسعاراً حقيقية.' : '' };
}
