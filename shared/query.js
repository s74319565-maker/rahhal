// Search parameters are validated the same way in the browser and in the API
// worker, so a hand-edited link or a forged request cannot reach a supplier.

import { AP, isIata } from './airports.js';
import { isValidYmd, diffDays, addDays } from './time.js';

export const CABINS = { eco: 'اقتصادية', prem: 'اقتصادية مميزة', biz: 'رجال أعمال', first: 'الأولى' };
export const MAX_AHEAD_DAYS = 360;
export const MAX_PAX = 9;

const int = (v, min, max, dflt) => {
  if (v === undefined || v === null || v === '') return dflt;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
};

function dateOk(d, today) {
  return isValidYmd(d) && diffDays(today, d) >= 0 && diffDays(today, d) <= MAX_AHEAD_DAYS;
}

/** Multi-city legs travel in the URL as RUH.DXB.2026-12-20~DXB.IST.2026-12-24 */
export function parseLegs(s) {
  if (typeof s !== 'string' || !s) return [];
  return s.split('~').slice(0, 5).map((p) => {
    const [from, to, date] = p.split('.');
    return { from, to, date };
  });
}
export const serializeLegs = (legs) => legs.map((l) => `${l.from}.${l.to}.${l.date}`).join('~');

/**
 * Returns { ok: true, q } with a normalized query, or { ok: false, error } in Arabic.
 * Input is a flat record of strings (URL query) or the same shape with numbers.
 */
export function validateFlightQuery(input, today) {
  const trip = ['rt', 'ow', 'mc'].includes(input.trip) ? input.trip : 'rt';
  const adt = int(input.adt, 1, MAX_PAX, 1);
  const chd = int(input.chd, 0, MAX_PAX, 0);
  const inf = int(input.inf, 0, MAX_PAX, 0);
  const cabin = CABINS[input.cabin] ? input.cabin : 'eco';
  if ([adt, chd, inf].some(Number.isNaN)) return { ok: false, error: 'عدد المسافرين غير صحيح' };
  if (adt + chd > MAX_PAX) return { ok: false, error: 'الحد الأقصى 9 مسافرين' };
  if (inf > adt) return { ok: false, error: 'رضيع واحد كحد أقصى لكل بالغ' };

  let legs;
  if (trip === 'mc') {
    legs = Array.isArray(input.legs) ? input.legs : parseLegs(input.legs);
    if (legs.length < 2) return { ok: false, error: 'الرحلة متعددة المدن تحتاج مسارين على الأقل' };
  } else {
    legs = [{ from: input.from, to: input.to, date: input.date }];
    if (trip === 'rt') legs.push({ from: input.to, to: input.from, date: input.ret });
  }
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    if (!isIata(l.from) || !isIata(l.to)) return { ok: false, error: 'اختر مطاراً من القائمة' };
    if (AP[l.from].cityCode === AP[l.to].cityCode) return { ok: false, error: 'اختر وجهتين مختلفتين' };
    if (!dateOk(l.date, today)) return { ok: false, error: 'التاريخ يجب أن يكون بين اليوم و360 يوماً قادمة' };
    if (i > 0 && diffDays(legs[i - 1].date, l.date) < 0) return { ok: false, error: 'تواريخ الرحلات يجب أن تكون بالترتيب' };
  }
  const q = { trip, adt, chd, inf, cabin, legs: legs.map((l) => ({ from: l.from, to: l.to, date: l.date })) };
  q.from = legs[0].from;
  q.to = legs[0].to;
  q.date = legs[0].date;
  q.ret = trip === 'rt' ? legs[1].date : '';
  return { ok: true, q };
}

export function flightQueryToParams(q) {
  const p = { trip: q.trip, adt: q.adt, chd: q.chd || '', inf: q.inf || '', cabin: q.cabin };
  if (q.trip === 'mc') p.legs = serializeLegs(q.legs);
  else Object.assign(p, { from: q.from, to: q.to, date: q.date, ret: q.trip === 'rt' ? q.ret : '' });
  return p;
}

export const flightKey = (q) => JSON.stringify(flightQueryToParams(q));

/** Child ages travel as "3,10" (0–17 each). Returns an array, or null when malformed. */
export function parseAges(v, count) {
  const list = Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).split(',');
  const ages = list.map((a) => (a === '' || a == null ? NaN : Number(a)));
  if (ages.length !== count || ages.some((a) => !Number.isInteger(a) || a < 0 || a > 17)) return null;
  return ages;
}

export function validateHotelQuery(input, today) {
  const city = input.city;
  const rooms = int(input.rooms, 1, 5, 1);
  const adt = int(input.adt, 1, 16, 2);
  const chd = int(input.chd, 0, 8, 0);
  if (!isIata(city)) return { ok: false, error: 'اختر مدينة من القائمة' };
  if ([rooms, adt, chd].some(Number.isNaN) || rooms > adt) return { ok: false, error: 'عدد الغرف أو الضيوف غير صحيح' };
  const ages = parseAges(input.ages, chd);
  if (!ages) return { ok: false, error: 'اختر عمر كل طفل (من 0 إلى 17 سنة)' };
  if (!dateOk(input.in, today) || !isValidYmd(input.out)) return { ok: false, error: 'تاريخ الوصول غير صحيح' };
  const nights = diffDays(input.in, input.out);
  if (nights < 1 || nights > 30) return { ok: false, error: 'مدة الإقامة من ليلة إلى 30 ليلة' };
  return { ok: true, q: { city: AP[city].cityCode, in: input.in, out: input.out, rooms, adt, chd, ages, nights } };
}

export const hotelQueryToParams = (q) => ({ city: q.city, in: q.in, out: q.out, rooms: q.rooms, adt: q.adt, chd: q.chd || '', ages: q.chd ? (q.ages || []).join(',') : '' });
export const hotelKey = (q) => JSON.stringify(hotelQueryToParams(q));

/** Fresh default dates relative to today. */
export function defaultFlightQuery(today) {
  return { trip: 'rt', from: 'RUH', to: 'DXB', date: addDays(today, 10), ret: addDays(today, 15), adt: 1, chd: 0, inf: 0, cabin: 'eco',
    legs: [{ from: 'RUH', to: 'DXB', date: addDays(today, 10) }, { from: 'DXB', to: 'IST', date: addDays(today, 14) }] };
}
export function defaultHotelQuery(today) {
  return { city: 'DXB', in: addDays(today, 10), out: addDays(today, 13), rooms: 1, adt: 2, chd: 0, ages: [] };
}

/** Rough cost weight of non-adult passengers for estimated totals. */
export const paxWeight = (q) => q.adt + q.chd * 0.75 + q.inf * 0.1;
export const paxCount = (q) => q.adt + q.chd + q.inf;
