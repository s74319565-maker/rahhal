import { html, cx, icon, money, plural, demoNote } from './common.js';
import { raw } from '../core/html.js';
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

// Duotone category icons in brand colours (teal body, orange accent).
const CAT_IC = {
  plane: raw('<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><path d="M44 8.5c-1.6-1.6-4.3-1.5-6 .2l-7.6 7.6L11 10.6l-3.6 3.6 15.4 9.3-7.4 7.4-6.1-1-2.8 2.8 7.4 3.8 3.8 7.4 2.8-2.8-1-6.1 7.4-7.4 9.3 15.4 3.6-3.6-5.7-19.4L43.8 14.5c1.7-1.7 1.8-4.4.2-6Z" fill="#12b8a3"/><path d="M30.4 16.3 11 10.6l-3.6 3.6 15.4 9.3Z" fill="#0b7a75"/><circle cx="40" cy="38" r="5" fill="#ff7a3d"/></svg>'),
  bed: raw('<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><rect x="4" y="22" width="40" height="13" rx="4" fill="#12b8a3"/><path d="M8 22v-8a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v8Z" fill="#0b7a75"/><rect x="11" y="15" width="11" height="7" rx="3" fill="#ff7a3d"/><rect x="26" y="15" width="11" height="7" rx="3" fill="#ff7a3d" opacity=".7"/><rect x="6" y="35" width="4" height="5" rx="1.5" fill="#0b7a75"/><rect x="38" y="35" width="4" height="5" rx="1.5" fill="#0b7a75"/></svg>'),
  tag: raw('<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><path d="M6 24.5V9a3 3 0 0 1 3-3h15.5a3 3 0 0 1 2.1.9l15.6 15.6a3 3 0 0 1 0 4.2L26.7 42.2a3 3 0 0 1-4.2 0L6.9 26.6a3 3 0 0 1-.9-2.1Z" fill="#12b8a3"/><circle cx="15" cy="15" r="4" fill="#fff"/><path d="M20 32 32 20" stroke="#ff7a3d" stroke-width="4" stroke-linecap="round"/></svg>'),
  bell: raw('<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><path d="M24 5a13 13 0 0 0-13 13v8.5L7 33v3h34v-3l-4-6.5V18A13 13 0 0 0 24 5Z" fill="#12b8a3"/><path d="M18 38a6 6 0 0 0 12 0Z" fill="#0b7a75"/><circle cx="36" cy="11" r="6" fill="#ff7a3d"/></svg>'),
};

function cats(f) {
  const nAlerts = isLive() ? S.serverAlerts.list.length : S.localAlerts.length;
  return html`<nav class="cats" aria-label="الأقسام">
    <div role="tablist" aria-label="نوع البحث" class="cats-tabs">
      <button role="tab" id="tab-f" aria-selected="${f}" aria-controls="search-panel" class="${cx('cat', f && 'on')}" data-action="setMode" data-v="flights">${CAT_IC.plane}<span>الطيران</span></button>
      <button role="tab" id="tab-h" aria-selected="${!f}" aria-controls="search-panel" class="${cx('cat', !f && 'on')}" data-action="setMode" data-v="hotels">${CAT_IC.bed}<span>الفنادق</span></button>
    </div>
    <button type="button" class="cat" data-action="scrollTo" data-v="feed-h">${CAT_IC.tag}<span>العروض</span></button>
    <a class="cat" href="#/alerts">${CAT_IC.bell}<span>تنبيه السعر</span>${nAlerts ? html`<i class="cat-n">${nAlerts}</i>` : ''}</a>
  </nav>`;
}

function perks() {
  return html`<section class="perks" aria-labelledby="perks-h">
    <div class="perks-h"><span class="perks-ic">${icon('shield', 22)}</span><h2 id="perks-h">ليش تبحث في سَيرو؟</h2></div>
    <div class="tickets" tabindex="0" role="region" aria-label="مزايا سَيرو">
      <div class="ticket"><span class="tk-i">${icon('plane', 18)}</span><span class="tk-b"><small>رحلات الطيران</small><b>قارن عدة مواقع</b></span></div>
      <div class="ticket"><span class="tk-i">${icon('bed', 18)}</span><span class="tk-b"><small>الفنادق</small><b>بدون رسوم منّا</b></span></div>
      <div class="ticket"><span class="tk-i">${icon('bell', 18)}</span><span class="tk-b"><small>تنبيه السعر</small><b>مجاني</b></span></div>
    </div>
  </section>`;
}

const shortRange = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? fmtDate(a, { day: 'numeric' }) : fmtDate(a, { day: 'numeric', month: 'short' })) + ' – ' + fmtDate(b, { day: 'numeric', month: 'short' });

function flightCard(c, from, d1, d2, live, tall) {
  const q = { trip: 'rt', from, to: c, date: d1, ret: d2, adt: 1, chd: 0, inf: 0, cabin: 'eco', legs: [{ from, to: c, date: d1 }, { from: c, to: from, date: d2 }] };
  const price = live ? null : cached('f' + from + c + d1, () => Math.min(...mockFlights(q, S.today).map((o) => o.sellers[0].perAdult)));
  return html`<a class="fcard" href="${buildHash('flights', null, flightQueryToParams(q))}">
    <span class="${cx('fc-art', tall && 'tall')}">${art('dest' + c, WATERY.has(c))}<span class="fc-loc">${icon('pin', 13)} ${AP[c].city}</span><span class="fc-kind">${icon('plane', 13)} طيران</span></span>
    <span class="fc-b"><b>${AP[from].city} ← ${AP[c].city}</b>
    <span class="muted xs">ذهاب وعودة · ${shortRange(d1, d2)}</span>
    ${price ? html`<span class="fc-p"><small>من</small> ${money(price)}</span>` : html`<span class="fc-go">شاهد الأسعار ${icon('fwd', 14)}</span>`}</span>
  </a>`;
}

function hotelCard(c, d1, d2, live, tall) {
  const q = { city: c, in: d1, out: d2, rooms: 1, adt: 2, chd: 0, nights: 2 };
  const price = live ? null : cached('h' + c + d1, () => Math.min(...mockHotels(q, S.today).map((h) => h.offers[0].perAdult)));
  return html`<a class="fcard" href="${buildHash('hotels', null, hotelQueryToParams(q))}">
    <span class="${cx('fc-art', tall && 'tall')}">${art('city' + c, WATERY.has(c))}<span class="fc-loc">${icon('pin', 13)} ${AP[c].city}</span><span class="fc-kind">${icon('bed', 13)} فنادق</span></span>
    <span class="fc-b"><b>فنادق ${AP[c].city}</b>
    <span class="muted xs">${AP[c].country} · ليلتان لشخصين</span>
    ${price ? html`<span class="fc-p"><small>الليلة من</small> ${money(price)}</span>` : html`<span class="fc-go">شاهد الفنادق ${icon('fwd', 14)}</span>`}</span>
  </a>`;
}

function feed() {
  const from = S.fq.from;
  const live = isLive();
  const d1 = addDays(S.today, 14);
  const fl = DEALS.filter((c) => AP[c].cityCode !== AP[from].cityCode).slice(0, 6);
  const ho = ['DXB', 'IST', 'MLE', 'CAI', 'LHR', 'KUL'];
  const items = [];
  for (let i = 0; i < 6; i++) {
    const tallA = i % 2 === 0;
    const a = () => flightCard(fl[i], from, d1, addDays(S.today, 21), live, tallA);
    const b = () => hotelCard(ho[i], d1, addDays(S.today, 16), live, !tallA);
    // Same order in both tabs: switching tabs then only re-renders the form, not 12 cards (ISS-036).
    items.push(a(), b());
  }
  const col1 = items.filter((_, i) => i % 2 === 0);
  const col2 = items.filter((_, i) => i % 2 === 1);
  return html`<section class="sec" aria-labelledby="feed-h"><div class="sec-h"><h2 id="feed-h" tabindex="-1">إلهام لسفرتك الجاية</h2><p>أسعار تبدأ بعد أسبوعين · اضغط أي بطاقة وتبحث مباشرة</p></div>
    <div class="masonry"><div class="mcol">${col1}</div><div class="mcol">${col2}</div></div></section>`;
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
      <div class="hero-k">${wordmark(38)}<span class="tagline">${BRAND.tagline}</span></div>
      <h1 class="hero-t">${f ? 'وين ودّك تسافر؟' : 'دوّر على فندقك بأرخص سعر'}</h1>
    </section>
    ${cats(f)}
    <div class="scard" id="search-panel" role="tabpanel" aria-labelledby="${f ? 'tab-f' : 'tab-h'}">${f ? flightForm() : hotelForm()}</div>
    ${isLive() ? '' : demoNote('نسخة تجريبية: الأسعار والشركات وهمية إلى أن يُربط الخادم بمزودي الأسعار.')}
    ${perks()}
    ${recent()}
    ${feed()}`;
}
