import { html, cx, icon, money, plural, demoNote } from './common.js';
import { S } from '../state.js';
import { AP } from '../../shared/airports.js';
import { CABINS, paxCount } from '../../shared/query.js';
import { fmtDate, addDays, diffDays } from '../../shared/time.js';
import { isLive } from '../config.js';
import { mockFlights, mockHotels } from '../data/mock.js';
import { art, WATERY } from './art.js';
import { wordmark, BRAND } from '../core/brand.js';
import { buildHash } from '../core/router.js';
import { flightQueryToParams, hotelQueryToParams } from '../../shared/query.js';

const memo = new Map();
const cached = (k, fn) => { if (!memo.has(k)) memo.set(k, fn()); return memo.get(k); };
const DEALS = ['DXB', 'IST', 'CAI', 'TBS', 'KUL', 'MLE', 'LHR', 'BKK', 'SJJ', 'BEY', 'JED', 'RUH'];

function field({ action, attrs = '', ic, k, v, s }) {
  return html`<button type="button" class="fld" data-action="${action}" ${attrs}>
    <span class="fld-i">${icon(ic, 18)}</span>
    <span class="fld-t"><span class="k">${k}</span><span class="v">${v}</span>${s ? html`<span class="s">${s}</span>` : ''}</span>
  </button>`;
}

const dateField = (action, k, d, attrs = '') =>
  field({ action, attrs, ic: 'cal', k, v: fmtDate(d, { day: 'numeric', month: 'long' }), s: fmtDate(d, { weekday: 'long' }) });

function apField(which, code, idx) {
  const a = AP[code];
  const attrs = html`data-which="${which}"${idx != null ? html` data-leg="${idx}"` : ''}`;
  return field({ action: 'openAirport', attrs, ic: which === 'from' ? 'dot' : 'pin', k: which === 'from' ? 'من' : 'إلى', v: html`${a.city} <em>${a.c}</em>`, s: a.name });
}

function flightForm() {
  const q = S.fq;
  const trips = [['rt', 'ذهاب وعودة'], ['ow', 'ذهاب فقط'], ['mc', 'متعددة المدن']];
  const tripTabs = html`<div class="pills" role="radiogroup" aria-label="نوع الرحلة">${trips.map(([k, t]) =>
    html`<button type="button" role="radio" aria-checked="${q.trip === k}" class="${cx('pill', q.trip === k && 'on')}" data-action="setTrip" data-v="${k}">${t}</button>`)}</div>`;

  let body;
  if (q.trip === 'mc') {
    body = html`${q.legs.map((l, i) => html`<fieldset class="mc-leg"><legend>الرحلة ${i + 1}</legend>
      <div class="od">${apField('from', l.from, i)}${apField('to', l.to, i)}</div>
      <div class="row2">${dateField('openCal', 'التاريخ', l.date, html`data-leg="${i}"`)}
      ${q.legs.length > 2 ? html`<button type="button" class="btn ghost sm" data-action="removeLeg" data-leg="${i}">حذف</button>` : ''}</div>
    </fieldset>`)}
    ${q.legs.length < 5 ? html`<button type="button" class="btn ghost" data-action="addLeg">${icon('plus', 16)} أضف رحلة</button>` : ''}`;
  } else {
    body = html`<div class="od">
        ${apField('from', q.from)}${apField('to', q.to)}
        <button type="button" class="swap" data-action="swap" aria-label="بدّل المغادرة والوصول">${icon('swap')}</button>
      </div>
      <div class="grid2">
        ${dateField('openCal', 'الذهاب', q.date)}
        ${q.trip === 'rt' ? dateField('openCal', 'العودة', q.ret) : field({ action: 'addReturn', ic: 'plus', k: 'العودة', v: 'أضف عودة', s: 'اختياري' })}
      </div>`;
  }
  return html`<form class="search" data-form="flights" novalidate>
    ${tripTabs}${body}
    ${field({ action: 'openPax', ic: 'user', k: 'المسافرون والدرجة', v: `${plural.pax(paxCount(q))} · ${CABINS[q.cabin]}` })}
    <p class="form-err" role="alert">${S.formError || ''}</p>
    <button class="cta" type="submit">${icon('search', 20)} ابحث عن رحلات</button>
  </form>`;
}

function hotelForm() {
  const q = S.hq;
  const a = AP[q.city];
  const n = diffDays(q.in, q.out);
  return html`<form class="search" data-form="hotels" novalidate>
    ${field({ action: 'openCity', ic: 'pin', k: 'الوجهة', v: a.city, s: a.country })}
    <div class="grid2">
      ${dateField('openHotelCal', 'الوصول', q.in)}
      ${dateField('openHotelCal', 'المغادرة · ' + plural.nights(n), q.out)}
    </div>
    ${field({ action: 'openGuests', ic: 'user', k: 'الغرف والضيوف', v: `${plural.rooms(q.rooms)} · ${plural.guests(q.adt + q.chd)}` })}
    <p class="form-err" role="alert">${S.formError || ''}</p>
    <button class="cta" type="submit">${icon('search', 20)} ابحث عن فنادق</button>
  </form>`;
}

function deals() {
  const from = S.fq.from;
  const d1 = addDays(S.today, 14);
  const d2 = addDays(S.today, 21);
  const live = isLive();
  const cards = DEALS.filter((c) => AP[c].cityCode !== AP[from].cityCode).slice(0, 8).map((c) => {
    const q = { trip: 'rt', from, to: c, date: d1, ret: d2, adt: 1, chd: 0, inf: 0, cabin: 'eco', legs: [{ from, to: c, date: d1 }, { from: c, to: from, date: d2 }] };
    const price = live ? null : cached('f' + from + c + d1, () => Math.min(...mockFlights(q, S.today).map((o) => o.sellers[0].perAdult)));
    return html`<a class="deal" href="${buildHash('flights', null, flightQueryToParams(q))}">
      <span class="deal-art">${art('dest' + c, WATERY.has(c))}</span>
      <span class="deal-b"><b>${AP[c].city}</b>
      <span class="muted xs">${price ? html`ذهاب وعودة من <strong class="good">${money(price)}</strong>` : 'شاهد أرخص الأسعار'}</span>
      <span class="muted xs">${fmtDate(d1, { day: 'numeric', month: 'short' })} – ${fmtDate(d2, { day: 'numeric', month: 'short' })}</span></span>
    </a>`;
  });
  return html`<section class="sec" aria-labelledby="deals-h"><div class="sec-h"><h2 id="deals-h">وجهات من ${AP[from].city}</h2><p>رحلة أسبوع تبدأ بعد أسبوعين</p></div>
    <div class="hscroll" role="list">${cards}</div></section>`;
}

function hotelDeals() {
  const d1 = addDays(S.today, 14);
  const d2 = addDays(S.today, 16);
  const live = isLive();
  const cards = ['DXB', 'IST', 'MLE', 'CAI', 'LHR', 'KUL', 'TBS', 'JED'].map((c) => {
    const q = { city: c, in: d1, out: d2, rooms: 1, adt: 2, chd: 0, nights: 2 };
    const price = live ? null : cached('h' + c + d1, () => Math.min(...mockHotels(q, S.today).map((h) => h.offers[0].perAdult)));
    return html`<a class="deal" href="${buildHash('hotels', null, hotelQueryToParams(q))}">
      <span class="deal-art">${art('city' + c, WATERY.has(c))}</span>
      <span class="deal-b"><b>${AP[c].city}</b><span class="muted xs">${price ? html`الليلة من <strong class="good">${money(price)}</strong>` : 'شاهد الفنادق'}</span><span class="muted xs">${AP[c].country}</span></span>
    </a>`;
  });
  return html`<section class="sec" aria-labelledby="hdeals-h"><div class="sec-h"><h2 id="hdeals-h">وجهات رائجة</h2><p>ليلتان تبدأ بعد أسبوعين</p></div><div class="hscroll" role="list">${cards}</div></section>`;
}

function recent() {
  const m = S.mode === 'flights' ? 'f' : 'h';
  const list = S.recent.filter((x) => x.mode === m).slice(0, 4);
  if (!list.length) return '';
  return html`<section class="sec" aria-labelledby="recent-h"><div class="sec-h"><h2 id="recent-h">عمليات البحث الأخيرة</h2>
    <button class="link" data-action="clearRecent">مسح</button></div>
    <div class="list">${list.map((x) => {
      const p = x.params;
      const t = m === 'f' ? (p.trip === 'mc' ? 'رحلة متعددة المدن' : `${AP[p.from]?.city || ''} ← ${AP[p.to]?.city || ''}`) : `فنادق ${AP[p.city]?.city || ''}`;
      const sub = m === 'f' ? (p.date ? fmtDate(p.date) + (p.ret ? ' – ' + fmtDate(p.ret) : '') : '') : `${fmtDate(p.in)} – ${fmtDate(p.out)}`;
      return html`<a class="row" href="${buildHash(m === 'f' ? 'flights' : 'hotels', null, p)}"><span class="row-i">${icon('hist', 18)}</span><span class="row-t"><b>${t}</b><span class="muted xs">${sub}</span></span>${icon('fwd', 16)}</a>`;
    })}</div></section>`;
}

export function homeView() {
  const f = S.mode === 'flights';
  return html`<section class="hero">
      <svg class="hero-deco" viewBox="0 0 400 260" preserveAspectRatio="xMinYMin meet" aria-hidden="true"><circle cx="64" cy="112" r="24" fill="#ff7a3d"/></svg><svg class="hero-dunes" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path class="d1" d="M0 120 L0 80 C60 40 120 50 170 78 C220 104 260 60 320 46 C360 38 390 50 400 60 L400 120 Z"/><path class="d2" d="M0 120 L0 104 C80 88 140 96 200 108 C260 118 300 84 360 80 C380 79 392 84 400 88 L400 120 Z"/></svg>
      <div class="hero-k">${wordmark(38)}<span class="tagline">${BRAND.tagline}</span></div>
      <h1 class="hero-t">${f ? 'وين ودّك تسافر؟' : 'دوّر على فندقك بأرخص سعر'}</h1>
      <div class="seg" role="tablist" aria-label="نوع البحث">
        <button role="tab" id="tab-f" aria-selected="${f}" aria-controls="search-panel" class="${cx(f && 'on')}" data-action="setMode" data-v="flights">${icon('plane', 17)} طيران</button>
        <button role="tab" id="tab-h" aria-selected="${!f}" aria-controls="search-panel" class="${cx(!f && 'on')}" data-action="setMode" data-v="hotels">${icon('bed', 18)} فنادق</button>
      </div>
    </section>
    <div class="scard" id="search-panel" role="tabpanel" aria-labelledby="${f ? 'tab-f' : 'tab-h'}">${f ? flightForm() : hotelForm()}</div>
    ${isLive() ? '' : demoNote('نسخة تجريبية: الأسعار والشركات وهمية إلى أن يُربط الخادم بمزودي الأسعار.')}
    ${f ? deals() : hotelDeals()}
    ${recent()}
    <section class="sec why" aria-label="مزايا سَيرو">
      <div><b>نقارن لك</b><span>أسعار عدة مواقع في شاشة واحدة</span></div>
      <div><b>بدون رسوم</b><span>تدفع سعر الموقع نفسه</span></div>
      <div><b>تنبيه السعر</b><span>نراقب السعر بدلاً منك</span></div>
    </section>`;
}
