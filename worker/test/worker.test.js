import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { signToken, verifyToken, hostAllowed } from '../src/lib/sign.js';
import { normalizeTp } from '../src/providers/travelpayouts.js';
import { normalizeDuffel } from '../src/providers/duffel.js';
import { normalizeLite, occupancies, bookingUrl } from '../src/providers/liteapi.js';
import { safeEqual } from '../src/lib/http.js';

const ORIGIN = 'https://s74319565-maker.github.io';
const SECRET = 'test-secret-0123456789abcdef';

function fakeDb() {
  const runs = [];
  const stmt = (sql) => ({
    sql, args: [],
    bind(...a) { this.args = a; return this; },
    async run() { runs.push({ sql, args: this.args }); return { meta: { changes: 1 } }; },
    async all() { return { results: [] }; },
    async first() { return { n: 0 }; },
  });
  return { runs, prepare: stmt, batch: async (list) => { for (const s of list) await s.run(); return []; } };
}

const ctx = () => {
  const waits = [];
  return { waits, waitUntil: (p) => waits.push(p) };
};
const env = (over = {}) => ({ ALLOWED_ORIGINS: ORIGIN, LINK_SECRET: SECRET, CURRENCY: 'SAR', TP_MARKET: 'sa', ...over });
const call = (path, init = {}, e = env(), c = ctx()) => worker.fetch(new Request('https://api.example' + path, init), e, c);

// Dates relative to now so tests stay valid over time.
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; });
afterEach(() => { globalThis.fetch = realFetch; });

test('tokens: round trip, tamper and expiry', async () => {
  const t = await signToken({ u: 'https://www.aviasales.com/search/X', e: Date.now() + 1000 }, SECRET);
  assert.equal((await verifyToken(t, SECRET)).u, 'https://www.aviasales.com/search/X');
  const [b, s] = t.split('.');
  assert.equal(await verifyToken(b + 'x.' + s, SECRET), null);
  assert.equal(await verifyToken(t, 'another-secret-0123456789'), null);
  const old = await signToken({ u: 'https://www.aviasales.com/', e: Date.now() - 1 }, SECRET);
  assert.equal(await verifyToken(old, SECRET), null);
  assert.equal(await verifyToken('../../etc', SECRET), null);
});

test('click-out host allowlist', () => {
  assert.equal(hostAllowed('https://www.aviasales.com/search', {}), true);
  assert.equal(hostAllowed('http://www.aviasales.com/search', {}), false);
  assert.equal(hostAllowed('https://evil.example/', {}), false);
  assert.equal(hostAllowed('https://www.aviasales.com.evil.example/', {}), false);
  assert.equal(hostAllowed('https://book.example/h/1', { HOTEL_BOOKING_URL: 'https://book.example/h/{hotelId}' }), true);
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
});

test('Travelpayouts rows normalize with local offsets and affiliate links', () => {
  const q = { trip: 'rt', adt: 2, chd: 0, inf: 0 };
  const o = normalizeTp({
    origin: 'RUH', destination: 'DXB', origin_airport: 'RUH', destination_airport: 'DXB', price: 610, airline: 'xy', flight_number: '211',
    departure_at: '2026-12-20T06:45:00+03:00', return_at: '2026-12-25T21:10:00+04:00', transfers: 0, return_transfers: 1,
    duration: 260, duration_to: 115, duration_back: 145, link: '/search/RUH2012DXB25121?t=abc',
  }, q, 'SAR', { TP_MARKER: '12345' });
  assert.equal(o.slices[0].dep, '2026-12-20T03:45:00.000Z');
  assert.equal(o.slices[0].arr, '2026-12-20T05:40:00.000Z');
  assert.equal(o.slices[1].stops, 1);
  assert.equal(o.airline.code, 'XY');
  assert.equal(o.sellers[0].total, 1220);
  assert.equal(o.sellers[0].url, 'https://www.aviasales.com/search/RUH2012DXB25121?t=abc&marker=12345');
});

test('Duffel offers keep segments, local times and conditions', () => {
  const o = normalizeDuffel({
    id: 'off_123', total_amount: '900.50', total_currency: 'GBP', owner: { iata_code: 'ZZ', name: 'Duffel Airways' },
    conditions: { refund_before_departure: { allowed: false }, change_before_departure: { allowed: true } },
    slices: [{
      origin: { iata_code: 'LHR' }, destination: { iata_code: 'DXB' }, duration: 'PT9H',
      segments: [
        { origin: { iata_code: 'LHR', time_zone: 'Europe/London' }, destination: { iata_code: 'IST', time_zone: 'Europe/Istanbul' }, departing_at: '2026-12-20T08:00:00', arriving_at: '2026-12-20T14:00:00', duration: 'PT3H', marketing_carrier: { iata_code: 'ZZ', name: 'Duffel Airways' }, marketing_carrier_flight_number: '10', passengers: [{ baggages: [{ type: 'checked', quantity: 1 }, { type: 'carry_on', quantity: 1 }] }] },
        { origin: { iata_code: 'SAW', time_zone: 'Europe/Istanbul' }, destination: { iata_code: 'DXB', time_zone: 'Asia/Dubai' }, departing_at: '2026-12-20T17:00:00', arriving_at: '2026-12-20T22:00:00', duration: 'PT4H', marketing_carrier: { iata_code: 'ZZ', name: 'Duffel Airways' }, marketing_carrier_flight_number: '11' },
      ],
    }],
  }, { adt: 1, chd: 0, inf: 0 }, { DUFFEL_TOKEN: 'duffel_test_x' });
  assert.equal(o.slices[0].segments[0].dep, '2026-12-20T08:00:00.000Z');
  assert.equal(o.slices[0].segments[1].arr, '2026-12-20T18:00:00.000Z');
  assert.deepEqual(o.slices[0].via, ['IST']);
  assert.equal(o.bags.pieces, 1);
  assert.equal(o.refundable, false);
  assert.equal(o.changeable, true);
  assert.equal(o.sellers[0].total, 901);
});

test('LiteAPI rates normalize both offerRetailRate shapes', () => {
  const q = { nights: 2, in: '2026-12-20', out: '2026-12-22', adt: 2, chd: 0, rooms: 1 };
  const list = normalizeLite({
    data: [
      { hotelId: 'lp1', roomTypes: [{ offerId: 'a', offerRetailRate: { amount: 800, currency: 'SAR' }, rates: [{ name: 'Deluxe', boardName: 'Breakfast', cancellationPolicies: { refundableTag: 'RFN' } }] },
        { offerId: 'b', offerRetailRate: [{ amount: 600, currency: 'SAR' }], rates: [{ name: 'Standard', cancellationPolicies: { refundableTag: 'NRFN' } }] }] },
      { hotelId: 'lp2', roomTypes: [{ offerId: 'c', rates: [{ name: 'Room', retailRate: { total: [{ amount: 300, currency: 'SAR' }] } }] }] },
      { hotelId: 'lp3', roomTypes: [{ offerId: 'd' }] },
    ],
    hotels: [{ id: 'lp1', name: 'Hotel One', stars: 4, rating: 8.7, review_count: 120, latitude: 25.2, longitude: 55.3, main_photo: 'https://img/x.jpg' }],
  }, q, { HOTEL_BOOKING_URL: 'https://book.example/h/{hotelId}?in={checkin}' });
  assert.equal(list.length, 2);
  assert.equal(list[0].offers[0].total, 600);
  assert.equal(list[0].offers[0].refundable, false);
  assert.equal(list[0].offers[1].refundable, true);
  assert.equal(list[0].offers[0].url, 'https://book.example/h/lp1?in=2026-12-20');
  assert.equal(list[1].name, 'lp2');
  // Was children: [8] (hard-coded age, ISS-006). Ages now come from the validated query.
  assert.deepEqual(occupancies({ rooms: 2, adt: 3, chd: 2, ages: [5, 12] }), [{ adults: 2, children: [5] }, { adults: 1, children: [12] }]);
  assert.equal(bookingUrl({}, 'x', q), null);
});

test('health reports connected providers', async () => {
  const r = await call('/api/health', { headers: { origin: ORIGIN } }, env({ TP_TOKEN: 't', DUFFEL_TOKEN: 'duffel_test_1' }));
  const j = await r.json();
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
  assert.deepEqual(j.providers.flights, ['Aviasales', 'Duffel (اختبار)']);
  assert.deepEqual(j.providers.hotels, ['LiteAPI (اختبار)']);
});

test('foreign origins are refused', async () => {
  const r = await call('/api/health', { headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});

test('flight search validates input and needs a provider', async () => {
  assert.equal((await call('/api/flights?trip=ow&from=RUH&to=RUH&date=' + day(5))).status, 400);
  const r = await call('/api/flights?trip=ow&from=RUH&to=DXB&date=' + day(5));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, 'no_provider');
});

test('flight search merges providers and signs click-out tokens', async () => {
  const d = day(5);
  globalThis.fetch = async (url) => {
    assert.ok(String(url).startsWith('https://api.travelpayouts.com/aviasales/v3/prices_for_dates?'));
    return new Response(JSON.stringify({ success: true, currency: 'sar', data: [
      { origin: 'RUH', destination: 'DXB', origin_airport: 'RUH', destination_airport: 'DXB', price: 420, airline: 'XY', flight_number: '1', departure_at: d + 'T08:00:00+03:00', transfers: 0, duration: 110, duration_to: 110, link: '/search/RUH' + d.slice(8, 10) + d.slice(5, 7) + 'DXB1?t=z' },
      { origin: 'RUH', destination: 'DXB', price: 380, airline: 'SV', departure_at: day(6) + 'T08:00:00+03:00', duration_to: 110, link: '/search/x' },
    ] }), { headers: { 'content-type': 'application/json' } });
  };
  const e = env({ TP_TOKEN: 't', TP_MARKER: '999' });
  const r = await call(`/api/flights?trip=ow&from=RUH&to=DXB&date=${d}&adt=1`, {}, e);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.offers.length, 1, 'other dates are filtered out');
  const s = j.offers[0].sellers[0];
  assert.equal(s.url, undefined, 'raw partner URL never reaches the browser');
  assert.match(s.go, /^[\w-]+\.[\w-]+$/);

  const c = ctx();
  const db = fakeDb();
  const go = await call('/go?t=' + s.go, {}, { ...e, DB: db }, c);
  assert.equal(go.status, 302);
  const loc = new URL(go.headers.get('location'));
  assert.equal(loc.hostname, 'www.aviasales.com');
  assert.equal(loc.searchParams.get('marker'), '999');
  assert.match(loc.searchParams.get('sub_id'), /^[a-f0-9]{30,32}$/);
  await Promise.all(c.waits);
  assert.match(db.runs[0].sql, /^INSERT OR IGNORE INTO clicks/); // ISS-025: one counted click per token
  assert.equal(db.runs[0].args[5], 420);
});

test('tampered click-out links are refused', async () => {
  const r = await call('/go?t=abc.def');
  assert.equal(r.status, 410);
  const forged = await signToken({ u: 'https://evil.example/', e: Date.now() + 1e5 }, SECRET);
  assert.equal((await call('/go?t=' + forged)).status, 410);
});

test('admin needs the token', async () => {
  assert.equal((await call('/admin/stats')).status, 401);
  assert.equal((await call('/admin/stats', { headers: { authorization: 'Bearer wrong' } }, env({ ADMIN_TOKEN: 'x'.repeat(20) }))).status, 401);
});

test('alerts validate the device id and route', async () => {
  const e = env({ DB: fakeDb() });
  assert.equal((await call('/api/alerts?device=nope', {}, e)).status, 400);
  const dev = '0b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
  assert.equal((await call('/api/alerts?device=' + dev, {}, e)).status, 200);
  const bad = await call('/api/alerts', { method: 'POST', body: JSON.stringify({ device: dev, from: 'RUH', to: 'RUH', date: day(5) }) }, e);
  assert.equal(bad.status, 400);
  const good = await call('/api/alerts', { method: 'POST', body: JSON.stringify({ device: dev, from: 'RUH', to: 'DXB', date: day(5), cabin: 'eco' }) }, e);
  assert.equal(good.status, 201);
  const big = await call('/api/alerts', { method: 'POST', body: 'x'.repeat(5000) }, e);
  assert.equal(big.status, 413);
});
