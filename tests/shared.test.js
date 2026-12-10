import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escape, html, raw, safeUrl } from '../src/core/html.js';
import { parseHash, buildHash } from '../src/core/router.js';
import { createStore, valid } from '../src/core/store.js';
import { zonedToUtc, clock, dayShift, localIsoToUtc, parseIsoDuration, addDays, diffDays, isValidYmd, addMonths, daysInMonth } from '../shared/time.js';
import { validateFlightQuery, validateHotelQuery, flightQueryToParams, parseLegs, serializeLegs } from '../shared/query.js';
import { sanitizeFlightOffer, sanitizeHotel } from '../shared/model.js';
import { mockFlights, mockHotels, mockCalendar } from '../src/data/mock.js';
import { money, plural } from '../src/core/format.js';

const TODAY = '2026-12-10';

test('html escapes every interpolation unless marked raw', () => {
  assert.equal(escape(`<img src=x onerror="a('b')">`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;');
  const evil = '<script>alert(1)</script>';
  assert.equal(String(html`<p title="${evil}">${evil}</p>`), '<p title="&lt;script&gt;alert(1)&lt;/script&gt;">&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(String(html`<b>${raw('<i>ok</i>')}</b>`), '<b><i>ok</i></b>');
  assert.equal(String(html`${[1, '<', null, false]}`), '1&lt;');
});

test('safeUrl allows only http(s)', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '#');
  assert.equal(safeUrl('data:text/html,hi'), '#');
  assert.equal(safeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
});

test('router round-trips names, ids and query', () => {
  const h = buildHash('flight', 'tp-a/b', { from: 'RUH', to: 'DXB', empty: '', no: false });
  assert.equal(h, '#/flight/tp-a%2Fb?from=RUH&to=DXB');
  assert.deepEqual(parseHash(h), { name: 'flight', id: 'tp-a/b', q: { from: 'RUH', to: 'DXB' } });
  assert.deepEqual(parseHash(''), { name: 'home', id: null, q: {} });
  assert.equal(parseHash('#/x/%E0%A4%A').id, null);
});

test('store ignores corrupted and invalid data and migrates v1 keys', () => {
  const mem = new Map([['rahhal-saved', '[1]'], ['rahhal:v2:saved', '{not json'], ['rahhal:v2:settings', '{"theme":"neon"}']]);
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k),
    key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
  };
  const s = createStore(storage);
  assert.deepEqual(s.get('saved', valid.saved, []), []);
  assert.deepEqual(s.get('settings', valid.settings, { theme: 'system' }), { theme: 'system' });
  s.migrate();
  assert.equal(mem.has('rahhal-saved'), false);
  s.set('settings', { theme: 'dark', priceMode: 'total' });
  assert.equal(s.get('settings', valid.settings, null).theme, 'dark');
});

test('time zones: wall clock to UTC and back', () => {
  const utc = zonedToUtc('2026-12-20', 23 * 60 + 30, 'Asia/Riyadh');
  assert.equal(new Date(utc).toISOString(), '2026-12-20T20:30:00.000Z');
  assert.equal(clock(new Date(utc).toISOString(), 'Asia/Dubai'), '00:30');
  assert.equal(localIsoToUtc('2026-07-01T10:00:00', 'Europe/London'), '2026-07-01T09:00:00.000Z');
  assert.equal(dayShift('2026-12-20T20:30:00Z', 'Asia/Riyadh', '2026-12-20T22:00:00Z', 'Asia/Riyadh'), 1);
  assert.equal(dayShift('2026-12-20T20:30:00Z', 'Asia/Riyadh', '2026-12-20T22:00:00Z', 'Europe/London'), 0);
  assert.equal(parseIsoDuration('PT2H35M'), 155);
  assert.equal(parseIsoDuration('P1DT1H'), 1500);
});

test('calendar date helpers', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(diffDays('2026-12-30', '2027-01-02'), 3);
  assert.equal(isValidYmd('2026-02-30'), false);
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(daysInMonth('2028-02'), 29);
});

test('flight query validation', () => {
  const ok = validateFlightQuery({ trip: 'rt', from: 'RUH', to: 'DXB', date: '2026-12-20', ret: '2026-12-25', adt: '2', chd: '1', inf: '1', cabin: 'biz' }, TODAY);
  assert.equal(ok.ok, true);
  assert.equal(ok.q.legs.length, 2);
  assert.equal(validateFlightQuery({ trip: 'rt', from: 'RUH', to: 'DXB', date: '2026-12-20', ret: '2026-12-19' }, TODAY).ok, false);
  assert.equal(validateFlightQuery({ trip: 'ow', from: 'RUH', to: 'RUH', date: '2026-12-20' }, TODAY).ok, false);
  assert.equal(validateFlightQuery({ trip: 'ow', from: 'IST', to: 'SAW', date: '2026-12-20' }, TODAY).ok, false, 'same city');
  assert.equal(validateFlightQuery({ trip: 'ow', from: 'RUH', to: 'XXX', date: '2026-12-20' }, TODAY).ok, false);
  assert.equal(validateFlightQuery({ trip: 'ow', from: 'RUH', to: 'DXB', date: '2026-12-01' }, TODAY).ok, false, 'past');
  assert.equal(validateFlightQuery({ trip: 'ow', from: 'RUH', to: 'DXB', date: '2026-12-20', adt: '1', inf: '2' }, TODAY).ok, false, 'infants');
  assert.equal(validateFlightQuery({ trip: 'ow', from: 'RUH', to: 'DXB', date: '2026-12-20', adt: '1e1' }, TODAY).ok, false);
  const legs = 'RUH.DXB.2026-12-20~DXB.IST.2026-12-24~IST.RUH.2026-12-30';
  const mc = validateFlightQuery({ trip: 'mc', legs }, TODAY);
  assert.equal(mc.ok, true);
  assert.equal(serializeLegs(parseLegs(legs)), legs);
  assert.equal(flightQueryToParams(mc.q).legs, legs);
  assert.equal(validateFlightQuery({ trip: 'mc', legs: 'RUH.DXB.2026-12-24~DXB.IST.2026-12-20' }, TODAY).ok, false, 'order');
});

test('hotel query validation', () => {
  const ok = validateHotelQuery({ city: 'SAW', in: '2026-12-20', out: '2026-12-23', rooms: '1', adt: '2' }, TODAY);
  assert.equal(ok.ok, true);
  assert.equal(ok.q.city, 'IST');
  assert.equal(ok.q.nights, 3);
  assert.equal(validateHotelQuery({ city: 'DXB', in: '2026-12-20', out: '2026-12-20' }, TODAY).ok, false);
  assert.equal(validateHotelQuery({ city: 'DXB', in: '2026-12-20', out: '2027-02-20' }, TODAY).ok, false);
  assert.equal(validateHotelQuery({ city: 'DXB', in: '2026-12-20', out: '2026-12-22', rooms: '3', adt: '2' }, TODAY).ok, false);
});

test('sanitizers drop malformed offers and unsafe values', () => {
  assert.equal(sanitizeFlightOffer({ id: 'x', slices: [], sellers: [] }), null);
  const o = sanitizeFlightOffer({
    id: 'a', provider: 'p', airline: { code: 'SV', name: 'x'.repeat(500) },
    slices: [{ from: 'RUH', to: 'DXB', dep: '2026-12-20T05:00:00Z', arr: '2026-12-20T07:00:00Z', stops: 0, segments: [] }],
    sellers: [{ name: 'B', total: 900, currency: 'SAR', go: 'javascript:alert(1)' }, { name: 'A', total: 800, currency: 'SAR', go: 'abc.def' }],
  });
  assert.equal(o.total, 800);
  assert.equal(o.sellers[0].go, 'abc.def');
  assert.equal(o.sellers[1].go, null);
  assert.equal(o.airline.name.length, 60);
  const h = sanitizeHotel({ id: 'h', name: 'n', photo: 'http://insecure/x.jpg', lat: 999, offers: [{ name: 's', total: 100 }] });
  assert.equal(h.photo, '');
  assert.equal(h.lat, null);
});

test('demo data is deterministic and passes the sanitizer', () => {
  const q = validateFlightQuery({ trip: 'rt', from: 'RUH', to: 'LHR', date: '2026-12-20', ret: '2026-12-27', adt: '2' }, TODAY).q;
  const a = mockFlights(q, TODAY);
  const b = mockFlights(q, TODAY);
  assert.deepEqual(a, b);
  assert.ok(a.length >= 12);
  for (const o of a) {
    const s = sanitizeFlightOffer(o);
    assert.ok(s, 'offer valid');
    for (const sl of s.slices) assert.ok(Date.parse(sl.arr) > Date.parse(sl.dep));
    assert.equal(s.sellers[0].total, Math.round(s.sellers[0].perAdult * 2));
  }
  const hq = validateHotelQuery({ city: 'DXB', in: '2026-12-20', out: '2026-12-23' }, TODAY).q;
  for (const h of mockHotels(hq, TODAY)) assert.ok(sanitizeHotel(h));
  const cal = mockCalendar('RUH', 'DXB', '2026-12', TODAY);
  assert.equal(Object.keys(cal)[0], '2026-12-10');
});

test('formatting', () => {
  assert.equal(money(1234.4, 'SAR'), '1,234 ر.س');
  assert.equal(money(50, 'GBP'), '50 £');
  assert.equal(plural.nights(2), 'ليلتان');
  assert.equal(plural.pax(11), '11 مسافراً');
});
