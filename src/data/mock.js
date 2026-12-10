// Offline demo supplier. It returns the same shape as the live API so the whole
// app can be tried without keys. Airlines, sites and prices here are invented,
// and every offer carries demo: true so the UI can say so.

import { AP, km, HOTEL_CITIES } from '../../shared/airports.js';
import { rng, hash, shuffle, pick } from '../core/random.js';
import { zonedToUtc, addDays, diffDays, weekday, daysInMonth } from '../../shared/time.js';
import { paxWeight } from '../../shared/query.js';

export const DEMO_AIRLINES = [
  { code: 'R1', name: 'المدار للطيران (تجريبي)', pm: 1.05 },
  { code: 'N2', name: 'نجد إيرويز (تجريبي)', pm: 0.93 },
  { code: 'K3', name: 'الخليج الأزرق (تجريبي)', pm: 1.08 },
  { code: 'S4', name: 'صفوة إير (تجريبي)', pm: 0.86 },
  { code: 'W5', name: 'وادي للطيران (تجريبي)', pm: 0.97 },
  { code: 'B6', name: 'بحر الشرق (تجريبي)', pm: 1.0 },
];
const SELLERS = ['نجمة السفر', 'مدار ترافل', 'أفق للحجوزات', 'بوابة المسافر', 'تذكرة بلس'];
const NOTES = ['تأكيد فوري', 'دعم بالعربي', 'الدفع بمدى', 'تقسيط متاح', 'رسوم بطاقة محتملة'];
const HUBS = ['DOH', 'DXB', 'AUH', 'BAH', 'IST', 'CAI', 'AMM', 'KWI', 'MCT'];
const PLANES = ['A320neo', 'A321neo', 'B737 MAX', 'B787-9', 'A330-300', 'A350-900'];
const CABIN_MULT = { eco: 1, prem: 1.7, biz: 3.4, first: 5.6 };

const flyMin = (a, b) => Math.round(km(AP[a], AP[b]) / 790 * 60 + 30);

function dayFactor(a, b, date, today) {
  const r = rng('d|' + a + b + date);
  let f = 0.8 + r() * 0.42;
  const wd = weekday(date);
  if (wd === 4 || wd === 5) f += 0.1;
  const lead = diffDays(today, date);
  if (lead < 7) f += 0.2;
  else if (lead < 14) f += 0.08;
  return f;
}

function genSlice(r, leg, al) {
  const d = km(AP[leg.from], AP[leg.to]);
  const want = d < 1500 ? (r() < 0.82 ? 0 : 1) : d < 3500 ? (r() < 0.5 ? 0 : r() < 0.85 ? 1 : 2) : (r() < 0.28 ? 0 : r() < 0.8 ? 1 : 2);
  const via = [];
  for (let g = 0; via.length < want && g < 40; g++) {
    const h = pick(HUBS, r);
    if (AP[h].cityCode !== AP[leg.from].cityCode && AP[h].cityCode !== AP[leg.to].cityCode && !via.includes(h)) via.push(h);
  }
  const startMin = 30 + Math.floor(r() * 92) * 15;
  let t = zonedToUtc(leg.date, startMin, AP[leg.from].tz);
  const dep = t;
  const segments = [];
  let from = leg.from;
  const stopsAt = [...via, leg.to];
  for (let i = 0; i < stopsAt.length; i++) {
    const to = stopsAt[i];
    const m = flyMin(from, to) + Math.floor(r() * 4) * 5;
    segments.push({
      from, to, dep: new Date(t).toISOString(), arr: new Date(t + m * 6e4).toISOString(), duration: m,
      flight: `${al.code} ${100 + Math.floor(r() * 880)}`, carrier: al.code, carrierName: al.name, aircraft: pick(PLANES, r),
    });
    t += m * 6e4;
    if (i < stopsAt.length - 1) {
      t += (50 + Math.floor(r() * 16) * 15) * 6e4;
      // Istanbul connections sometimes switch airports, which the UI must flag.
      from = to === 'IST' && r() < 0.3 ? 'SAW' : to;
    }
  }
  return {
    from: leg.from, to: leg.to, dep: new Date(dep).toISOString(), arr: new Date(t).toISOString(),
    duration: Math.round((t - dep) / 6e4), stops: via.length, via, segments,
  };
}

export function mockFlights(q, today) {
  const key = JSON.stringify([q.legs, q.cabin]);
  const r = rng('f|' + key);
  const n = 12 + Math.floor(r() * 7);
  const weight = paxWeight(q);
  const offers = [];
  for (let i = 0; i < n; i++) {
    const al = pick(DEMO_AIRLINES, r);
    const slices = q.legs.map((leg) => genSlice(r, leg, al));
    const bag = q.cabin !== 'eco' || r() < 0.7;
    let per = 0;
    slices.forEach((s, k) => {
      const leg = q.legs[k];
      per += (110 + km(AP[leg.from], AP[leg.to]) * 0.15) * dayFactor(leg.from, leg.to, leg.date, today)
        * (1 - s.stops * 0.1) * (0.88 + r() * 0.34) * al.pm * (k ? 0.92 : 1);
    });
    per = Math.max(95, Math.round((per * CABIN_MULT[q.cabin] * (bag ? 1 : 0.88)) / 5) * 5);
    const sr = rng('s|' + key + i);
    const sellers = shuffle(SELLERS, sr).slice(0, 3 + Math.floor(sr() * 3)).map((name, k) => {
      const p = k === 0 ? per : Math.round(per * (1.01 + sr() * 0.09) / 5) * 5;
      return { id: 'demo' + k, name: name + ' (تجريبي)', perAdult: p, total: Math.round(p * weight), currency: 'SAR', go: null, note: pick(NOTES, sr) };
    });
    offers.push({
      id: 'demo-' + hash(key + i).toString(36), provider: 'demo', demo: true,
      airline: { code: al.code, name: al.name }, slices, sellers,
      bags: { carry: 7, checked: bag ? 23 : 0 }, refundable: r() < 0.35, changeable: r() < 0.6,
    });
  }
  return offers;
}

/** Cheapest one-way economy fare per day for a month, for the price calendar. */
export function mockCalendar(from, to, ym, today) {
  const out = {};
  const days = daysInMonth(ym);
  for (let d = 1; d <= days; d++) {
    const date = ym + '-' + String(d).padStart(2, '0');
    if (diffDays(today, date) < 0) continue;
    const q = { trip: 'ow', legs: [{ from, to, date }], cabin: 'eco', adt: 1, chd: 0, inf: 0 };
    out[date] = Math.min(...mockFlights(q, today).map((o) => o.sellers[0].perAdult));
  }
  return out;
}

const HN1 = ['فندق', 'منتجع', 'أجنحة', 'نُزل', 'دار', 'قصر'];
const HN2 = ['الريم', 'النخلة', 'المرسى', 'اللؤلؤة', 'السحاب', 'الواحة', 'الفيروز', 'القمرية', 'الشراع', 'الياقوت', 'الغيمة', 'المرجان', 'السوسن', 'الأفق', 'الكرز', 'النجمة'];
const AREAS = ['وسط المدينة', 'الواجهة البحرية', 'الحي التجاري', 'قرب المطار', 'المنطقة التاريخية', 'حي الحدائق'];
const AMEN = ['واي فاي مجاني', 'مسبح', 'موقف سيارات', 'مركز لياقة', 'سبا', 'مطعم', 'نقل من المطار', 'مطبخ صغير', 'غرف عائلية'];
const ROOMS = ['غرفة قياسية', 'غرفة ديلوكس مزدوجة', 'غرفة بسريرين', 'جناح جونيور', 'غرفة عائلية', 'جناح بإطلالة'];
const CITY_FACTOR = { DXB: 1.35, JED: 1, RUH: 1.05, MED: 1.1, DOH: 1.2, IST: 0.9, CAI: 0.6, LHR: 1.9, CDG: 1.8, KUL: 0.55, BKK: 0.5, MLE: 2.4, TBS: 0.55 };

export function mockHotels(q, today) {
  const city = HOTEL_CITIES.includes(q.city) ? q.city : 'DXB';
  const r = rng('h|' + city);
  const f = dayFactor(city, 'H', q.in, today);
  const names = shuffle(HN2, r);
  return names.map((nm, i) => {
    const stars = 2 + Math.floor(r() * 4);
    const base = (110 + stars * stars * 38) * (CITY_FACTOR[city] || 0.9) * (0.85 + r() * 0.4);
    const night = Math.round(base * f * q.rooms / 5) * 5;
    const cancel = r() < 0.6;
    const breakfast = r() < 0.45;
    const area = pick(AREAS, r);
    const amenities = shuffle(AMEN, r).slice(0, 4 + Math.floor(r() * 3));
    const lat = AP[city].lat + (r() - 0.5) * 0.12;
    const lng = AP[city].lon + (r() - 0.5) * 0.12;
    const sr = rng('ho|' + city + i + q.in + q.rooms);
    const offers = shuffle(SELLERS, sr).slice(0, 3 + Math.floor(sr() * 3)).map((name, k) => {
      const pn = k === 0 ? night : Math.round(night * (1.01 + sr() * 0.12) / 5) * 5;
      return {
        id: 'demo' + k, name: name + ' (تجريبي)', total: pn * q.nights, perAdult: pn, currency: 'SAR', go: null,
        room: pick(ROOMS, sr), board: breakfast || sr() < 0.2 ? 'الإفطار مشمول' : 'بدون وجبات',
        refundable: cancel && sr() < 0.85,
      };
    });
    return {
      id: 'demo-' + city + i, provider: 'demo', demo: true,
      name: pick(HN1, r) + ' ' + nm + ' (تجريبي)', stars, rating: Math.min(9.7, +(6.5 + stars * 0.45 + r() * 1.4).toFixed(1)),
      reviews: 0, address: area + '، ' + AP[city].city, lat, lng, photo: '', amenities, offers,
    };
  });
}

export const mockNights = (q) => diffDays(q.in, q.out);
export { addDays };
