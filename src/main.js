// Controller: routing, data loading, and every user action.

import { html } from './core/html.js';
import { morph } from './core/morph.js';
import { parseHash, buildHash, navigate } from './core/router.js';
import { icon } from './core/icons.js';
import { wordmark } from './core/brand.js';
import { money, plural } from './core/format.js';
import { S, store, persist } from './state.js';
import { isLive } from './config.js';
import * as data from './data/index.js';
import { validateFlightQuery, validateHotelQuery, flightKey, hotelKey, flightQueryToParams, hotelQueryToParams } from '../shared/query.js';
import { addDays, diffDays, addMonths } from '../shared/time.js';
import { AP } from '../shared/airports.js';
import { homeView } from './views/home.js';
import { resultsView, flightDetailView, readFlightFilters, alertKeyOf, applyFlightFilters } from './views/flights.js';
import { hotelResultsView, hotelDetailView, readHotelFilters, applyHotelFilters, perNight } from './views/hotels.js';
import { savedView, alertsView, settingsView } from './views/account.js';
import { sheetView, overlayView, airportList } from './views/sheets.js';
import { emptyState, priceOf, cityOf } from './views/common.js';

const $ = (s) => document.querySelector(s);
const mainEl = $('#main');
const layerEl = $('#layer');
let flightCtrl = null;
let hotelCtrl = null;
let lastFocus = null;

/* ---------------- rendering ---------------- */

const VIEWS = {
  home: homeView, flights: resultsView, flight: flightDetailView, hotels: hotelResultsView, hotel: hotelDetailView,
  saved: savedView, alerts: alertsView, settings: settingsView,
};
const TITLES = { home: 'سَيرو', flights: 'نتائج الرحلات', flight: 'تفاصيل الرحلة', hotels: 'الفنادق', hotel: 'الفندق', saved: 'المحفوظات', alerts: 'التنبيهات', settings: 'الإعدادات' };
const ROOT = ['home', 'saved', 'alerts', 'settings'];

function navView() {
  const tabs = [['home', '#/', 'الرئيسية', 'home'], ['saved', '#/saved', 'المحفوظات', 'heart'], ['alerts', '#/alerts', 'التنبيهات', 'bell'], ['settings', '#/settings', 'الإعدادات', 'user']];
  const cur = ROOT.includes(S.route.name) ? S.route.name : null;
  const count = { saved: S.saved.length, alerts: isLive() ? S.serverAlerts.list.length : S.localAlerts.length };
  return tabs.map(([k, href, t, ic]) => html`<a href="${href}" class="${k === cur ? 'on' : ''}" ${k === cur ? html`aria-current="page"` : ''}>${icon(ic, 22, k === cur && ic === 'heart')}<span>${t}</span>${count[k] ? html`<span class="n" aria-label="${count[k] + ' عنصر'}">${count[k]}</span>` : ''}</a>`);
}

function render() {
  const view = VIEWS[S.route.name];
  const offline = S.online ? '' : html`<p class="offline" role="status">${icon('wifiOff', 16)} أنت غير متصل. المحفوظات متاحة، والبحث يحتاج اتصال.</p>`;
  morph(mainEl, html`${offline}${view ? view() : emptyState({ ic: 'warn', title: 'الصفحة غير موجودة', action: html`<a class="btn" href="#/">الرئيسية</a>` })}`);
  morph($('#tabbar'), html`${navView()}`);
  morph($('#topnav'), html`<a class="brand" href="#/" aria-label="سَيرو SAYRO، الصفحة الرئيسية">${wordmark(34)}</a><nav aria-label="التنقل">${navView()}</nav>`);
  document.body.classList.toggle('has-tabs', ROOT.includes(S.route.name));
  renderLayer();
  mountMap();
}

function renderLayer() {
  morph(layerEl, html`${sheetView()}${overlayView()}`);
  const dlg = layerEl.querySelector('[role="dialog"]');
  document.body.classList.toggle('locked', Boolean(dlg));
  if (S.sheet && !S.sheet.shown) {
    S.sheet.shown = true;
    const target = layerEl.querySelector('#place-q') || dlg;
    setTimeout(() => {
      target?.focus({ preventScroll: true });
      layerEl.querySelector('.day.st')?.scrollIntoView({ block: 'center' });
    }, 30);
  }
  if (S.overlay && !S.overlay.shown) {
    S.overlay.shown = true;
    setTimeout(() => layerEl.querySelector('.overlay')?.focus(), 30);
  }
}

function announce(text) {
  const el = $('#live');
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 50);
}

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ---------------- data loading ---------------- */

function ensureCal(from, to, ym) {
  const key = `${from}|${to}|${ym}`;
  if (S.cal[key] && S.cal[key].status !== 'error') return;
  S.cal[key] = { status: 'loading', days: {} };
  data.priceCalendar(from, to, ym).then((days) => { S.cal[key] = { status: 'done', days }; render(); })
    .catch(() => { S.cal[key] = { status: 'error', days: {} }; });
}

function rememberSearch(mode, params) {
  const k = JSON.stringify(params);
  S.recent = [{ mode, params }, ...S.recent.filter((x) => JSON.stringify(x.params) !== k)].slice(0, 10);
  persist('recent');
}

function ensureFlights(q, force = false) {
  const v = validateFlightQuery(q, S.today);
  if (!v.ok) {
    S.flights = { key: null, q: null, status: 'error', offers: [], error: { code: 'invalid_query', message: v.error } };
    return;
  }
  const key = flightKey(v.q);
  if (!force && S.flights.key === key && S.flights.status !== 'error') return;
  flightCtrl?.abort();
  flightCtrl = new AbortController();
  S.flights = { key, q: v.q, status: 'loading', offers: [], error: null, demo: !isLive(), warnings: [], sources: [] };
  S.fq = { ...S.fq, ...v.q, ret: v.q.ret || addDays(v.q.date, 5), legs: v.q.trip === 'mc' ? v.q.legs : S.fq.legs };
  persist('lastFlight');
  rememberSearch('f', flightQueryToParams(v.q));
  if (v.q.trip !== 'mc') {
    ensureCal(v.q.from, v.q.to, addDays(v.q.date, -3).slice(0, 7));
    ensureCal(v.q.from, v.q.to, addDays(v.q.date, 3).slice(0, 7));
  }
  data.searchFlights(v.q, flightCtrl.signal).then((res) => {
    if (S.flights.key !== key) return;
    S.flights = { ...S.flights, ...res, status: 'done' };
    const n = applyFlightFilters(res.offers, readFlightFilters(S.route.q)).length;
    announce(`${n} رحلة متاحة`);
    render();
  }).catch((e) => {
    if (e.code === 'cancelled' || S.flights.key !== key) return;
    S.flights = { ...S.flights, status: 'error', error: e };
    render();
  });
}

function ensureHotels(q, force = false) {
  const v = validateHotelQuery(q, S.today);
  if (!v.ok) {
    S.hotels = { key: null, q: null, status: 'error', hotels: [], error: { code: 'invalid_query', message: v.error } };
    return;
  }
  const key = hotelKey(v.q);
  if (!force && S.hotels.key === key && S.hotels.status !== 'error') return;
  hotelCtrl?.abort();
  hotelCtrl = new AbortController();
  S.hotels = { key, q: v.q, status: 'loading', hotels: [], error: null, demo: !isLive() };
  S.hq = { city: v.q.city, in: v.q.in, out: v.q.out, rooms: v.q.rooms, adt: v.q.adt, chd: v.q.chd, ages: v.q.ages };
  persist('lastHotel');
  rememberSearch('h', hotelQueryToParams(v.q));
  data.searchHotels(v.q, hotelCtrl.signal).then((res) => {
    if (S.hotels.key !== key) return;
    S.hotels = { ...S.hotels, ...res, status: 'done' };
    announce(`${applyHotelFilters(res.hotels, readHotelFilters(S.route.q), v.q.nights).length} فندق متاح`);
    render();
  }).catch((e) => {
    if (e.code === 'cancelled' || S.hotels.key !== key) return;
    S.hotels = { ...S.hotels, status: 'error', error: e };
    render();
  });
}

function ensureDetails(id) {
  if (!id || S.details[id]) return;
  S.details[id] = { status: 'loading' };
  data.hotelDetails(id).then((d) => { S.details[id] = { status: 'done', data: d }; render(); })
    .catch(() => { S.details[id] = { status: 'done', data: { images: [], description: '', facilities: [], reviews: [] } }; render(); });
}

function loadAlerts() {
  if (!isLive()) return;
  S.serverAlerts = { ...S.serverAlerts, status: S.serverAlerts.list.length ? 'done' : 'loading' };
  data.listAlerts(S.device).then((list) => {
    S.serverAlerts = { status: 'done', list, error: null };
    syncAlertKeys();
    render();
  }).catch((e) => { S.serverAlerts = { ...S.serverAlerts, status: 'error', error: e }; render(); });
}

function syncAlertKeys() {
  S.alertKeys = new Set(isLive()
    ? S.serverAlerts.list.map((a) => [a.from, a.to, a.date, a.ret || '', a.cabin].join('|'))
    : S.localAlerts.map((a) => alertKeyOf(a.q)));
}

/* ---------------- price-drop notifications ---------------- */

const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol === 'https:';

/** Works out whether this device can receive, has, or refused price-drop notifications. */
async function refreshPush() {
  if (!isLive()) { S.push.state = 'demo'; return; }
  if (!pushSupported()) { S.push.state = 'unsupported'; return; }
  if (!S.health) S.health = await data.health();
  if (!S.health.push || !S.health.vapidPublicKey) { S.push.state = 'off-server'; return; }
  if (Notification.permission === 'denied') { S.push.state = 'denied'; return; }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  S.push.state = sub ? 'on' : 'available';
}

const b64uToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function enablePush() {
  if (S.push.busy) return;
  S.push.busy = true; render();
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { S.push.state = perm === 'denied' ? 'denied' : 'available'; return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(S.health.vapidPublicKey) });
    await data.subscribePush(S.device, sub.toJSON());
    S.push.state = 'on';
    toast('فعّلنا إشعارات نزول السعر على هذا الجهاز');
  } catch {
    toast('ما قدرنا نفعّل الإشعارات. حاول مرة ثانية.');
  } finally {
    S.push.busy = false; render();
  }
}

async function disablePush() {
  S.push.busy = true; render();
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    await data.unsubscribePush(S.device);
    if (sub) await sub.unsubscribe();
    S.push.state = 'available';
    toast('أوقفنا الإشعارات على هذا الجهاز');
  } catch {
    toast('ما قدرنا نوقف الإشعارات. حاول مرة ثانية.');
  } finally {
    S.push.busy = false; render();
  }
}

/* ---------------- routing ---------------- */

let histIdx = 0;
let firstRoute = true;
const scrollMem = new Map();

function onRoute() {
  let state = history.state;
  if (!state || typeof state.idx !== 'number') {
    state = { idx: ++histIdx };
    history.replaceState(state, '');
  }
  const goingBack = state.idx < histIdx;
  histIdx = state.idx;
  const r = parseHash(location.hash);
  const prevName = S.route.name;
  S.route = r;
  S.sheet = null;
  S.overlay = null;
  S.formError = '';
  if (r.name === 'flights' || r.name === 'flight') ensureFlights(r.q);
  if (r.name === 'hotels' || r.name === 'hotel') ensureHotels(r.q);
  if (r.name === 'hotel') ensureDetails(r.id);
  if (r.name === 'alerts') { loadAlerts(); refreshPush().then(render).catch(() => {}); }
  if (r.name === 'settings' && !S.health) data.health().then((h) => { S.health = h; render(); });
  if (r.name === 'home' && (prevName !== 'home' || firstRoute) && r.q.mode) S.mode = r.q.mode === 'hotels' ? 'hotels' : 'flights';
  firstRoute = false;
  if (prevName !== r.name) $('#live').textContent = '';
  document.title = (TITLES[r.name] || 'سَيرو') + (r.name === 'home' ? ' · قارن أسعار الطيران والفنادق' : ' · سَيرو');
  render();
  const y = goingBack ? scrollMem.get(state.idx) || 0 : 0;
  window.scrollTo(0, y);
  if (prevName !== r.name) mainEl.focus({ preventScroll: true });
}

function setQuery(patch, replace = true) {
  const q = { ...S.route.q, ...patch };
  for (const k of Object.keys(q)) if (q[k] === '' || q[k] == null) delete q[k];
  navigate(S.route.name, S.route.id, q, { replace });
}

/* ---------------- sheets ---------------- */

function openSheet(sheet) {
  lastFocus = document.activeElement;
  S.sheet = { ...sheet, shown: false };
  history.pushState({ ...history.state, sheet: true }, '');
  renderLayer();
}

/** Closes the sheet, waits for its history entry to pop, then runs fn. */
function closeSheetThen(fn) {
  S.sheet = null;
  if (history.state && history.state.sheet) {
    window.addEventListener('popstate', () => setTimeout(fn, 0), { once: true });
    history.back();
  } else fn();
}

function closeSheet(fromPop = false) {
  if (!S.sheet) return;
  S.sheet = null;
  if (!fromPop && history.state && history.state.sheet) history.back();
  render();
  lastFocus?.focus?.({ preventScroll: true });
}

/* ---------------- actions ---------------- */

const currentItem = () => (S.route.name === 'flight'
  ? S.flights.offers.find((o) => o.id === S.route.id)
  : S.hotels.hotels.find((h) => h.id === S.route.id));

function toggleSave(kind, id) {
  const i = S.saved.findIndex((x) => x.id === id);
  if (i >= 0) {
    S.saved.splice(i, 1);
    toast('أزلناه من المحفوظات');
  } else {
    const item = kind === 'flight' ? S.flights.offers.find((o) => o.id === id) : S.hotels.hotels.find((h) => h.id === id);
    if (!item) return;
    const params = kind === 'flight' ? flightQueryToParams(S.flights.q) : hotelQueryToParams(S.hotels.q);
    const price = kind === 'flight' ? item.perAdult : perNight(item, S.hotels.q.nights);
    S.saved.unshift({ kind, id, params, snapshot: item, price, savedAt: Date.now() });
    S.saved = S.saved.slice(0, 100);
    toast('انحفظ في المحفوظات');
  }
  persist('saved');
  render();
}

async function toggleAlert() {
  const q = S.flights.q;
  if (!q) return;
  const key = alertKeyOf(q);
  if (!isLive()) {
    const i = S.localAlerts.findIndex((a) => alertKeyOf(a.q) === key);
    if (i >= 0) { S.localAlerts.splice(i, 1); toast('أوقفنا التنبيه'); }
    else {
      const price = Math.min(...S.flights.offers.map((o) => o.perAdult));
      S.localAlerts.unshift({ id: String(Date.now()), q: { from: q.from, to: q.to, date: q.date, ret: q.trip === 'rt' ? q.ret : '', cabin: q.cabin }, params: flightQueryToParams(q), price });
      S.localAlerts = S.localAlerts.slice(0, 20);
      toast('فعّلنا التنبيه');
    }
    persist('localAlerts');
    syncAlertKeys();
    render();
    return;
  }
  try {
    const existing = S.serverAlerts.list.find((a) => [a.from, a.to, a.date, a.ret || '', a.cabin].join('|') === key);
    if (existing) { await data.deleteAlert(S.device, existing.id); toast('أوقفنا التنبيه'); }
    else {
      await data.createAlert(S.device, q);
      toast(S.push.state === 'on' ? 'بنراقب السعر ونرسل لك إشعاراً إذا نزل' : 'بنراقب السعر. فعّل الإشعارات من صفحة التنبيهات ليصلك تنبيه إذا نزل');
    }
    S.serverAlerts.list = await data.listAlerts(S.device);
    syncAlertKeys();
    render();
  } catch (e) {
    toast(e.code === 'rate_limited' ? 'طلبات كثيرة، حاول بعد دقيقة' : 'ما قدرنا نحدّث التنبيه، حاول مرة ثانية');
  }
}

function book(i) {
  const it = currentItem();
  if (!it) return;
  const isFlight = S.route.name === 'flight';
  const s = (isFlight ? it.sellers : it.offers)[Number(i)];
  if (!s) return;
  const title = isFlight
    ? `${cityOf(S.flights.q.from)} ← ${cityOf(S.flights.q.to)}`
    : `${it.name} · ${plural.nights(S.hotels.q.nights)}`;
  const price = isFlight ? (S.settings.priceMode === 'total' ? s.total : s.perAdult ?? s.total) : s.total;
  const ov = { seller: s.name, price, currency: s.currency, title, demo: it.demo, url: s.go ? data.goUrl(s.go) : '', shown: false, opened: false };
  if (ov.url) {
    window.open(ov.url, '_blank', 'noopener,noreferrer');
    ov.opened = true;
  }
  lastFocus = document.activeElement;
  S.overlay = ov;
  renderLayer();
}

async function share() {
  const url = location.href;
  const title = document.title;
  try {
    if (navigator.share) { await navigator.share({ title, url }); return; }
    await navigator.clipboard.writeText(url);
    toast('نسخنا الرابط');
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    toast('ما قدرنا نشارك الرابط');
  }
}

function legIndex(el) {
  return el.dataset.leg != null ? Number(el.dataset.leg) : null;
}

const A = {
  skip: () => mainEl.focus(),
  back: () => (history.length > 1 && history.state && history.state.idx > 1 ? history.back() : navigate('home')),
  scrollTo: (el) => { const t = document.getElementById(el.dataset.v); if (t) { t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); t.focus({ preventScroll: true }); } },
  setMode: (el) => { S.mode = el.dataset.v; S.formError = ''; render(); },
  setTrip: (el) => {
    S.fq.trip = el.dataset.v;
    if (S.fq.trip === 'rt' && diffDays(S.fq.date, S.fq.ret) < 0) S.fq.ret = addDays(S.fq.date, 5);
    persist('lastFlight');
    render();
  },
  swap: () => { [S.fq.from, S.fq.to] = [S.fq.to, S.fq.from]; persist('lastFlight'); render(); },
  addReturn: () => { S.fq.trip = 'rt'; S.fq.ret = addDays(S.fq.date, 5); render(); A.openCal({ dataset: {} }); },
  addLeg: () => {
    const last = S.fq.legs[S.fq.legs.length - 1];
    S.fq.legs = [...S.fq.legs, { from: last.to, to: last.from, date: addDays(last.date, 3) }];
    persist('lastFlight');
    render();
  },
  removeLeg: (el) => { S.fq.legs = S.fq.legs.filter((_, i) => i !== Number(el.dataset.leg)); persist('lastFlight'); render(); },
  openAirport: (el) => openSheet({ type: 'airport', which: el.dataset.which, leg: legIndex(el), term: '' }),
  openCity: () => openSheet({ type: 'city', term: '' }),
  pickPlace: (el) => {
    const c = el.dataset.v;
    const sh = S.sheet;
    if (sh.type === 'city') S.hq.city = c;
    else if (sh.leg != null) {
      const l = S.fq.legs[sh.leg];
      l[sh.which] = c;
      if (sh.which === 'to' && S.fq.legs[sh.leg + 1] && sh.leg + 1 < S.fq.legs.length) S.fq.legs[sh.leg + 1].from = S.fq.legs[sh.leg + 1].from || c;
    } else {
      const other = sh.which === 'from' ? 'to' : 'from';
      if (AP[S.fq[other]].cityCode === AP[c].cityCode) S.fq[other] = S.fq[sh.which];
      S.fq[sh.which] = c;
    }
    persist(sh.type === 'city' ? 'lastHotel' : 'lastFlight');
    closeSheet();
  },
  openCal: (el) => {
    const leg = legIndex(el);
    const q = S.fq;
    const sheet = leg != null
      ? { type: 'cal', mode: 'leg', leg, single: true, start: q.legs[leg].date, end: null, from: q.legs[leg].from, to: q.legs[leg].to, months: 4 }
      : { type: 'cal', mode: 'flight', single: q.trip !== 'rt', start: q.date, end: q.trip === 'rt' ? q.ret : null, from: q.from, to: q.to, months: 4 };
    openSheet(sheet);
    for (let m = 0; m < 4; m++) ensureCal(sheet.from, sheet.to, addMonths(S.today.slice(0, 7), m));
  },
  openHotelCal: () => openSheet({ type: 'cal', mode: 'hotel', single: false, start: S.hq.in, end: S.hq.out, months: 4 }),
  moreMonths: () => {
    const sh = S.sheet;
    const from = sh.months;
    sh.months = Math.min(12, sh.months + 4);
    if (sh.mode !== 'hotel') for (let m = from; m < sh.months; m++) ensureCal(sh.from, sh.to, addMonths(S.today.slice(0, 7), m));
    renderLayer();
  },
  pickDay: (el) => {
    const d = el.dataset.v;
    const sh = S.sheet;
    if (sh.single) sh.start = d;
    else if (!sh.start || sh.end || d < sh.start || (sh.mode === 'hotel' && d === sh.start)) { sh.start = d; sh.end = null; }
    else sh.end = d;
    renderLayer();
  },
  confirmDates: () => {
    const sh = S.sheet;
    if (sh.mode === 'hotel') { S.hq.in = sh.start; S.hq.out = sh.end; persist('lastHotel'); }
    else if (sh.mode === 'leg') {
      S.fq.legs[sh.leg].date = sh.start;
      for (let i = sh.leg + 1; i < S.fq.legs.length; i++) if (S.fq.legs[i].date < S.fq.legs[i - 1].date) S.fq.legs[i].date = S.fq.legs[i - 1].date;
      persist('lastFlight');
    } else { S.fq.date = sh.start; if (!sh.single) S.fq.ret = sh.end; persist('lastFlight'); }
    closeSheet();
  },
  openPax: () => openSheet({ type: 'pax', draft: { adt: S.fq.adt, chd: S.fq.chd, inf: S.fq.inf, cabin: S.fq.cabin } }),
  openGuests: () => openSheet({ type: 'guests', draft: { rooms: S.hq.rooms, adt: S.hq.adt, chd: S.hq.chd, ages: [...(S.hq.ages || [])].slice(0, S.hq.chd) } }),
  step: (el) => {
    const d = S.sheet.draft;
    const k = el.dataset.k;
    d[k] += Number(el.dataset.d);
    if (S.sheet.type === 'pax') d.inf = Math.min(d.inf, d.adt);
    else {
      d.rooms = Math.min(d.rooms, d.adt);
      d.ages = Array.from({ length: d.chd }, (_, i) => (d.ages[i] ?? ''));
      S.sheet.err = '';
    }
    renderLayer();
  },
  setDraft: (el) => {
    const v = el.dataset.v;
    S.sheet.draft[el.dataset.k] = el.dataset.k === 'score' ? Number(v) : v;
    renderLayer();
  },
  applyPax: () => { Object.assign(S.fq, S.sheet.draft); persist('lastFlight'); closeSheet(); },
  applyGuests: () => {
    const d = S.sheet.draft;
    if (d.ages.some((a) => a === '')) { S.sheet.err = 'اختر عمر كل طفل'; renderLayer(); layerEl.querySelector('select[aria-invalid="true"]')?.focus(); return; }
    Object.assign(S.hq, d);
    persist('lastHotel');
    closeSheet();
  },
  openFlightFilters: () => openSheet({ type: 'ff', draft: readFlightFilters(S.route.q) }),
  openHotelFilters: () => openSheet({ type: 'hf', draft: readHotelFilters(S.route.q) }),
  draftToggle: (el) => {
    const d = S.sheet.draft;
    const k = el.dataset.k;
    const v = k === 'stops' || k === 'stars' ? Number(el.dataset.v) : el.dataset.v;
    d[k] = d[k].includes(v) ? d[k].filter((x) => x !== v) : [...d[k], v];
    renderLayer();
  },
  draftFlag: (el) => { const d = S.sheet.draft; d[el.dataset.k] = !d[el.dataset.k]; renderLayer(); },
  resetDraft: () => {
    S.sheet.draft = S.sheet.type === 'ff'
      ? { ...readFlightFilters({}), sort: S.sheet.draft.sort }
      : { ...readHotelFilters({}), sort: S.sheet.draft.sort, view: S.sheet.draft.view };
    renderLayer();
  },
  applyFilters: () => {
    const d = S.sheet.draft;
    const patch = S.sheet.type === 'ff'
      ? { stops: d.stops.join(','), times: d.times.join(','), al: d.al.join(','), max: d.max || '', bag: d.bag ? '1' : '', refund: d.refund ? '1' : '' }
      : { stars: d.stars.join(','), score: d.score || '', max: d.max || '', cancel: d.cancel ? '1' : '', bf: d.bf ? '1' : '' };
    closeSheetThen(() => { setQuery(patch); window.scrollTo(0, 0); });
  },
  setFilter: (el) => setQuery({ [el.dataset.k]: el.dataset.v }),
  toggleDirect: () => {
    const f = readFlightFilters(S.route.q);
    setQuery({ stops: f.stops.length === 1 && f.stops[0] === 0 ? '' : '0' });
  },
  clearFilters: () => {
    const keep = S.route.name === 'flights'
      ? ['trip', 'from', 'to', 'date', 'ret', 'adt', 'chd', 'inf', 'cabin', 'legs', 'sort']
      : ['city', 'in', 'out', 'rooms', 'adt', 'chd', 'sort', 'view'];
    navigate(S.route.name, S.route.id, Object.fromEntries(Object.entries(S.route.q).filter(([k]) => keep.includes(k))), { replace: true });
  },
  togglePriceMode: () => { S.settings.priceMode = S.settings.priceMode === 'total' ? 'per' : 'total'; persist('settings'); render(); },
  setPriceMode: (el) => { S.settings.priceMode = el.dataset.v; persist('settings'); render(); },
  setTheme: (el) => { S.settings.theme = el.dataset.v; persist('settings'); applyTheme(); render(); },
  toggleSave: (el) => toggleSave(el.dataset.kind, el.dataset.id),
  toggleAlert,
  deleteAlert: async (el) => {
    const id = el.dataset.id;
    if (!isLive()) {
      S.localAlerts = S.localAlerts.filter((a) => a.id !== id);
      persist('localAlerts');
      syncAlertKeys();
      render();
      return;
    }
    try {
      await data.deleteAlert(S.device, id);
      S.serverAlerts.list = S.serverAlerts.list.filter((a) => a.id !== id);
      syncAlertKeys();
      render();
    } catch { toast('ما قدرنا نحذف التنبيه، حاول مرة ثانية'); }
  },
  loadAlerts,
  enablePush,
  disablePush,
  book: (el) => book(el.dataset.i),
  share,
  editSearch: () => {
    S.mode = S.route.name === 'flights' ? 'flights' : 'hotels';
    navigate('home');
  },
  retryFlights: () => ensureFlights(S.route.q, true) || render(),
  retryHotels: () => ensureHotels(S.route.q, true) || render(),
  savedTab: (el) => { S.savedTab = el.dataset.v; render(); },
  clearRecent: () => { S.recent = S.recent.filter((x) => x.mode !== (S.mode === 'flights' ? 'f' : 'h')); persist('recent'); render(); },
  wipeData: async (el) => {
    if (!S.wipeArmed) {
      S.wipeArmed = true;
      el.textContent = 'اضغط مرة ثانية لتأكيد الحذف';
      setTimeout(() => { S.wipeArmed = false; render(); }, 5000);
      return;
    }
    S.wipeArmed = false;
    if (isLive()) {
      try {
        await data.unsubscribePush(S.device).catch(() => {});
        await data.deleteAllAlerts(S.device);
      } catch {
        // Keep the device id so the user can retry; never claim a deletion that did not happen.
        toast('ما قدرنا نحذف تنبيهاتك من الخادم. تحقق من الاتصال وحاول مرة ثانية.');
        render();
        return;
      }
    }
    ['saved', 'recent', 'localAlerts', 'lastFlight', 'lastHotel', 'settings', 'device'].forEach((k) => store.remove(k));
    toast(isLive() ? 'حذفنا بياناتك من هذا الجهاز ومن الخادم' : 'حذفنا بياناتك من هذا الجهاز');
    setTimeout(() => location.replace(location.pathname), 600);
  },
  closeSheet: () => closeSheet(),
  closeOverlay: () => { S.overlay = null; renderLayer(); lastFocus?.focus?.({ preventScroll: true }); },
};

/* ---------------- events ---------------- */

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = A[el.dataset.action];
  if (!fn) return;
  if (el.tagName === 'A' && el.dataset.action === 'closeOverlay') { setTimeout(() => A.closeOverlay(), 0); return; }
  if (el.dataset.action === 'scrim') { if (e.target === el) closeSheet(); return; }
  e.preventDefault();
  fn(el, e);
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const kind = e.target.dataset.form;
  if (kind === 'flights') {
    const v = validateFlightQuery(S.fq, S.today);
    if (!v.ok) { S.formError = v.error; render(); return; }
    navigate('flights', null, flightQueryToParams(v.q));
  } else if (kind === 'hotels') {
    const v = validateHotelQuery(S.hq, S.today);
    if (!v.ok) { S.formError = v.error; render(); return; }
    navigate('hotels', null, hotelQueryToParams(v.q));
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.matches('select[data-age]') && S.sheet && S.sheet.type === 'guests') {
    S.sheet.draft.ages[Number(t.dataset.age)] = t.value === '' ? '' : Number(t.value);
    S.sheet.err = '';
    renderLayer();
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'place-q' && S.sheet) {
    S.sheet.term = t.value;
    morph($('#place-list'), airportList(t.value, S.sheet.type));
  } else if (t.dataset.draft === 'max' && S.sheet) {
    const d = S.sheet.draft;
    const v = Number(t.value);
    d.max = v >= Number(t.max) ? 0 : v;
    $('#fmax-l').textContent = 'حتى ' + money(v);
    t.setAttribute('aria-valuetext', money(v));
    const n = S.sheet.type === 'ff' ? applyFlightFilters(S.flights.offers, d).length : applyHotelFilters(S.hotels.hotels, d, S.hotels.q.nights).length;
    $('#filters-go').textContent = `عرض ${n} ${S.sheet.type === 'ff' ? 'رحلة' : 'فندق'}`;
  }
});

document.addEventListener('keydown', (e) => {
  const dlg = layerEl.querySelector('[role="dialog"]');
  if (!dlg) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (S.overlay) A.closeOverlay(); else closeSheet();
    return;
  }
  if (e.key !== 'Tab') return;
  const f = [...dlg.querySelectorAll('a[href],button:not([disabled]),input,[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0];
  const last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

window.addEventListener('popstate', (e) => {
  if (S.sheet && !(e.state && e.state.sheet)) closeSheet(true);
});
window.addEventListener('hashchange', onRoute);
window.addEventListener('scroll', () => { scrollMem.set(histIdx, window.scrollY); }, { passive: true });
window.addEventListener('online', () => { S.online = true; render(); });
window.addEventListener('offline', () => { S.online = false; render(); });

/* ---------------- theme, map, service worker ---------------- */

function applyTheme() {
  document.documentElement.dataset.theme = S.settings.theme;
}

let leafletPromise = null;
let mapState = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    // Official Leaflet 1.9.4 build with the integrity hashes published on leafletjs.com (ISS-022).
    css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
    css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
    css.crossOrigin = 'anonymous';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
    s.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
    s.crossOrigin = 'anonymous';
    s.onload = () => resolve(window.L);
    s.onerror = () => { leafletPromise = null; reject(new Error('leaflet')); };
    document.head.appendChild(s);
  });
  return leafletPromise;
}

function mountMap() {
  const el = document.getElementById('hotel-map');
  if (!el) { if (mapState) { mapState.map.remove(); mapState = null; } return; }
  const q = S.hotels.q;
  const list = applyHotelFilters(S.hotels.hotels, readHotelFilters(S.route.q), q.nights).filter((h) => h.lat != null);
  const sig = list.map((h) => h.id).join(',');
  if (mapState && mapState.el === el && mapState.sig === sig) return;
  loadLeaflet().then((L) => {
    if (!document.body.contains(el)) return;
    if (!mapState || mapState.el !== el) {
      mapState?.map.remove();
      const map = L.map(el, { zoomControl: true, attributionControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
      mapState = { el, map, layer: L.layerGroup().addTo(map), sig: '' };
    }
    mapState.layer.clearLayers();
    mapState.sig = sig;
    const pts = [];
    for (const h of list) {
      const label = document.createElement('a');
      label.className = 'pin-price';
      label.href = buildHash('hotel', h.id, hotelQueryToParams(q));
      label.textContent = money(perNight(h, q.nights), h.currency);
      label.setAttribute('aria-label', h.name);
      const m = L.marker([h.lat, h.lng], { icon: L.divIcon({ className: 'pin-wrap', html: label, iconSize: null }) });
      mapState.layer.addLayer(m);
      pts.push([h.lat, h.lng]);
    }
    if (pts.length) mapState.map.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
    else mapState.map.setView([AP[q.city].lat, AP[q.city].lon], 11);
  }).catch(() => { el.textContent = 'تعذّر تحميل الخريطة. تحقق من الاتصال.'; });
}

applyTheme();
syncAlertKeys();
if (isLive()) { loadAlerts(); refreshPush().catch(() => {}); }
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (!location.hash) history.replaceState({ idx: ++histIdx }, '', '#/');
onRoute();

export { priceOf, buildHash };
