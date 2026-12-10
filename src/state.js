// Application state. Views read it; only main.js actions write it.

import { createStore, valid } from './core/store.js';
import { todayYmd, addDays, diffDays, isValidYmd } from '../shared/time.js';
import { defaultFlightQuery, defaultHotelQuery } from '../shared/query.js';
import { isIata } from '../shared/airports.js';

export const store = createStore();
store.migrate();

const today = todayYmd();

function newDevice() {
  const id = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  store.set('device', id);
  return id;
}

/** Keeps a remembered search usable: valid airports, and dates moved forward if they passed. */
export function freshenFlight(f) {
  const d = defaultFlightQuery(today);
  if (!f) return d;
  const q = { ...d, ...f };
  if (!isIata(q.from) || !isIata(q.to)) { q.from = d.from; q.to = d.to; }
  if (!isValidYmd(q.date) || diffDays(today, q.date) < 0) {
    const len = isValidYmd(q.ret) && isValidYmd(f.date) ? Math.max(1, diffDays(f.date, q.ret)) : 5;
    q.date = addDays(today, 7);
    q.ret = addDays(q.date, len);
  }
  if (!isValidYmd(q.ret) || diffDays(q.date, q.ret) < 0) q.ret = addDays(q.date, 5);
  if (!Array.isArray(q.legs) || q.legs.length < 2 || !q.legs.every((l) => isIata(l.from) && isIata(l.to) && isValidYmd(l.date))) q.legs = d.legs;
  q.legs = q.legs.map((l, i) => (diffDays(today, l.date) < 0 ? { ...l, date: addDays(today, 7 + i * 4) } : l));
  return q;
}

export function freshenHotel(h) {
  const d = defaultHotelQuery(today);
  if (!h) return d;
  const q = { ...d, ...h };
  if (!isIata(q.city)) q.city = d.city;
  if (!isValidYmd(q.in) || diffDays(today, q.in) < 0) {
    const n = isValidYmd(h.in) && isValidYmd(h.out) ? Math.min(30, Math.max(1, diffDays(h.in, h.out))) : 3;
    q.in = addDays(today, 7);
    q.out = addDays(q.in, n);
  }
  if (!isValidYmd(q.out) || diffDays(q.in, q.out) < 1) q.out = addDays(q.in, 3);
  if (!Array.isArray(q.ages) || q.ages.length !== q.chd) { q.chd = 0; q.ages = []; }
  return q;
}

export const S = {
  today,
  route: { name: 'home', id: null, q: {} },
  mode: 'flights',
  fq: freshenFlight(store.get('lastFlight', valid.lastFlight, null)),
  hq: freshenHotel(store.get('lastHotel', valid.lastHotel, null)),
  flights: { key: null, status: 'idle', offers: [], error: null, demo: false, warnings: [], sources: [] },
  hotels: { key: null, status: 'idle', hotels: [], error: null, demo: false },
  details: {},
  cal: {},
  sheet: null,
  overlay: null,
  settings: store.get('settings', valid.settings, { theme: 'system', priceMode: 'per' }),
  saved: store.get('saved', valid.saved, []),
  recent: store.get('recent', valid.recent, []),
  localAlerts: store.get('localAlerts', valid.localAlerts, []),
  serverAlerts: { status: 'idle', list: [], error: null },
  device: store.get('device', valid.device, null) || newDevice(),
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  health: null,
  push: { state: 'unknown', busy: false },
  savedTab: 'flight',
};

export function persist(key) {
  const map = { saved: S.saved, recent: S.recent, localAlerts: S.localAlerts, settings: S.settings, lastFlight: S.fq, lastHotel: S.hq };
  store.set(key, map[key]);
}
