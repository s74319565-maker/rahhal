// The one shape every flight and hotel offer has, whoever supplied it.
// sanitize* functions drop anything malformed instead of letting it reach the UI.

const CODE3 = /^[A-Z]{3}$/;
const CARRIER = /^[A-Z0-9]{2}$/;
const TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const str = (v, max = 120) => (v == null ? '' : String(v).slice(0, max));
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const isoOk = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const boolOrNull = (v) => (v === true || v === false ? v : null);

function sanitizeSeller(s) {
  if (!s || typeof s !== 'object') return null;
  const total = num(s.total);
  if (total == null || total <= 0) return null;
  return {
    id: str(s.id, 40),
    name: str(s.name, 60),
    total,
    perAdult: num(s.perAdult),
    currency: CODE3.test(s.currency) ? s.currency : 'SAR',
    go: typeof s.go === 'string' && s.go.length < 4000 && TOKEN.test(s.go) ? s.go : null,
    note: str(s.note, 80),
    room: str(s.room, 100),
    board: str(s.board, 60),
    refundable: boolOrNull(s.refundable),
  };
}

function sanitizeSegment(g) {
  if (!g || !CODE3.test(g.from) || !CODE3.test(g.to) || !isoOk(g.dep) || !isoOk(g.arr)) return null;
  return {
    from: g.from, to: g.to, dep: g.dep, arr: g.arr,
    duration: num(g.duration) ?? Math.round((Date.parse(g.arr) - Date.parse(g.dep)) / 6e4),
    flight: str(g.flight, 12), carrier: CARRIER.test(g.carrier) ? g.carrier : '',
    carrierName: str(g.carrierName, 60), aircraft: str(g.aircraft, 40),
  };
}

function sanitizeSlice(s) {
  if (!s || !CODE3.test(s.from) || !CODE3.test(s.to) || !isoOk(s.dep) || !isoOk(s.arr)) return null;
  const segments = Array.isArray(s.segments) ? s.segments.slice(0, 6).map(sanitizeSegment) : [];
  if (segments.some((x) => x === null)) return null;
  return {
    from: s.from, to: s.to, dep: s.dep, arr: s.arr,
    duration: num(s.duration) ?? Math.round((Date.parse(s.arr) - Date.parse(s.dep)) / 6e4),
    stops: Math.max(0, Math.min(4, Math.round(num(s.stops) ?? Math.max(0, segments.length - 1)))),
    via: Array.isArray(s.via) ? s.via.filter((c) => CODE3.test(c)).slice(0, 4) : [],
    segments,
  };
}

export function sanitizeFlightOffer(o) {
  if (!o || typeof o !== 'object' || typeof o.id !== 'string') return null;
  const slices = Array.isArray(o.slices) ? o.slices.slice(0, 5).map(sanitizeSlice) : [];
  if (!slices.length || slices.some((s) => s === null)) return null;
  const sellers = (Array.isArray(o.sellers) ? o.sellers : []).slice(0, 12).map(sanitizeSeller).filter(Boolean);
  if (!sellers.length) return null;
  sellers.sort((a, b) => a.total - b.total);
  const code = CARRIER.test(o.airline?.code) ? o.airline.code : '';
  return {
    id: str(o.id, 160),
    provider: str(o.provider, 20),
    airline: { code, name: str(o.airline?.name, 60) },
    slices,
    sellers,
    total: sellers[0].total,
    perAdult: sellers[0].perAdult ?? sellers[0].total,
    currency: sellers[0].currency,
    bags: { carry: num(o.bags?.carry), checked: num(o.bags?.checked), pieces: num(o.bags?.pieces) },
    refundable: boolOrNull(o.refundable),
    changeable: boolOrNull(o.changeable),
    approx: o.approx === true,
    demo: o.demo === true,
  };
}

export function sanitizeHotel(h) {
  if (!h || typeof h !== 'object' || typeof h.id !== 'string') return null;
  const offers = (Array.isArray(h.offers) ? h.offers : []).slice(0, 12).map(sanitizeSeller).filter(Boolean);
  if (!offers.length) return null;
  offers.sort((a, b) => a.total - b.total);
  const lat = num(h.lat);
  const lng = num(h.lng);
  return {
    id: str(h.id, 60),
    provider: str(h.provider, 20),
    name: str(h.name, 120),
    stars: Math.max(0, Math.min(5, Math.round(num(h.stars) ?? 0))),
    rating: num(h.rating) != null ? Math.max(0, Math.min(10, num(h.rating))) : null,
    reviews: Math.max(0, Math.round(num(h.reviews) ?? 0)),
    address: str(h.address, 160),
    lat: lat != null && Math.abs(lat) <= 90 ? lat : null,
    lng: lng != null && Math.abs(lng) <= 180 ? lng : null,
    photo: typeof h.photo === 'string' && /^https:\/\//.test(h.photo) ? h.photo.slice(0, 500) : '',
    amenities: (Array.isArray(h.amenities) ? h.amenities : []).slice(0, 12).map((a) => str(a, 40)),
    offers,
    total: offers[0].total,
    currency: offers[0].currency,
    refundable: offers.some((x) => x.refundable === true),
    breakfast: offers.some((x) => /breakfast|إفطار|BB|BI/i.test(x.board)),
    demo: h.demo === true,
  };
}

export function sanitizeList(list, fn) {
  return (Array.isArray(list) ? list : []).map(fn).filter(Boolean);
}
