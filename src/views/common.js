import { html, raw, cx } from '../core/html.js';
import { icon } from '../core/icons.js';
import { money, dur, plural } from '../core/format.js';
import { clock, dayShift, minutesBetween, localYmd, localHour, fmtDate } from '../../shared/time.js';
import { AP, tzOf } from '../../shared/airports.js';
import { airlineName, airlineColor } from '../../shared/airlines.js';
import { S } from '../state.js';
import { ERROR_TEXT } from '../data/api.js';

export const cityOf = (c) => (AP[c] ? AP[c].city : c);

export function topBar({ title, sub, back = true, actions = '' }) {
  return html`<header class="bar">
    ${back ? html`<button class="iconbtn" data-action="back" aria-label="رجوع">${icon('back')}</button>` : ''}
    <div class="bar-t"><h1>${title}</h1>${sub ? html`<p>${sub}</p>` : ''}</div>
    ${actions}
  </header>`;
}

export function emptyState({ ic = 'info', title, text = '', action = '' }) {
  return html`<div class="empty"><span class="empty-i">${icon(ic, 28)}</span><strong>${title}</strong>${text ? html`<p>${text}</p>` : ''}${action}</div>`;
}

export function errorBox(err, retryAction) {
  const code = err && err.code ? err.code : 'http';
  const text = ERROR_TEXT[code] || ERROR_TEXT.http;
  return emptyState({
    ic: code === 'offline' ? 'wifiOff' : 'warn',
    title: 'ما قدرنا نكمل البحث',
    text,
    action: retryAction ? html`<button class="btn" data-action="${retryAction}">${icon('refresh', 18)} حاول مرة ثانية</button>` : '',
  });
}

export function demoNote(text = 'هذه بيانات تجريبية: الشركات والمواقع والأسعار غير حقيقية.') {
  return html`<p class="note demo">${icon('info', 16)} ${text}</p>`;
}

export const priceOf = (o) => (S.settings.priceMode === 'total' ? o.total : o.perAdult);
export const priceLabel = (pax, approx = false) => (S.settings.priceMode === 'total' && pax > 1 ? (approx ? 'الإجمالي التقريبي' : 'الإجمالي') : 'للشخص');

export function airlineBadge(code, size = 34) {
  return html`<span class="alogo" style="--c:${airlineColor(code)};--s:${size}px" aria-hidden="true">${code}</span>`;
}

export function displayAirline(o) {
  return airlineName(o.airline.code, o.airline.name);
}

/** Connection facts the traveller must know before buying. */
export function layovers(slice) {
  const out = [];
  for (let i = 0; i < slice.segments.length - 1; i++) {
    const a = slice.segments[i];
    const b = slice.segments[i + 1];
    const min = minutesBetween(a.arr, b.dep);
    const tz = tzOf(a.to);
    const overnight = localYmd(a.arr, tz) !== localYmd(b.dep, tzOf(b.from)) || localHour(a.arr, tz) < 5;
    out.push({ at: a.to, next: b.from, min, airportChange: a.to !== b.from, overnight, long: min >= 360, short: min < 60 });
  }
  return out;
}

export function sliceWarnings(slice) {
  const ls = layovers(slice);
  const w = [];
  if (ls.some((l) => l.airportChange)) w.push('تغيير مطار');
  if (ls.some((l) => l.overnight)) w.push('توقف ليلي');
  if (ls.some((l) => l.long)) w.push('توقف طويل');
  if (ls.some((l) => l.short)) w.push('وقت توقف قصير');
  return w;
}

export function sliceRow(s, code) {
  const shift = dayShift(s.dep, tzOf(s.from), s.arr, tzOf(s.to));
  const dots = s.stops ? Array.from({ length: s.stops }, (_, i) => html`<i style="inset-inline-start:${Math.round((i + 1) / (s.stops + 1) * 100)}%"></i>`) : '';
  const warn = sliceWarnings(s);
  return html`<div class="leg">
    ${airlineBadge(code)}
    <div class="leg-l">
      <div><b class="tm">${clock(s.dep, tzOf(s.from))}</b><span class="code">${s.from}</span></div>
      <div class="leg-m">
        <span>${dur(s.duration)}</span>
        <span class="track">${dots}</span>
        <span class="${s.stops ? 'stops' : 'direct'}">${s.stops ? plural.stops(s.stops) + (s.via.length ? ' · ' + s.via.join('، ') : '') : 'مباشرة'}</span>
      </div>
      <div class="end"><b class="tm">${clock(s.arr, tzOf(s.to))}${shift ? html`<sup>${shift > 0 ? '+' : ''}${shift}</sup>` : ''}</b><span class="code">${s.to}</span></div>
    </div>
  </div>${warn.length ? html`<div class="warns">${warn.map((x) => html`<span>${icon('warn', 13)} ${x}</span>`)}</div>` : ''}`;
}

export function heartBtn(kind, id, label) {
  const on = S.saved.some((x) => x.id === id);
  return html`<button class="${cx('heart', on && 'on')}" data-action="toggleSave" data-kind="${kind}" data-id="${id}" aria-pressed="${on}" aria-label="${on ? 'إزالة من المحفوظات' : 'حفظ ' + label}">${icon('heart', 18, on)}</button>`;
}

/** Book button. Live offers without a booking link are disabled and say why; demo offers explain they are demo. */
export function bookBtn(item, offer, i, cls = 'btn sm') {
  if (item.demo || offer.go) return html`<button class="${cls}" data-action="book" data-i="${i}">${cls.includes('cta') ? 'احجز الآن' : 'احجز'}</button>`;
  return html`<button class="${cls} na" disabled aria-describedby="na-${i}">غير متاح للحجز</button><span class="sr-only" id="na-${i}">المزوّد لم يرسل رابط حجز لهذا العرض</span>`;
}

export const noLinkNote = (it, list) => (!it.demo && list.every((o) => !o.go)
  ? html`<p class="note warn" role="note">${icon('info', 16)} الحجز غير متاح حالياً لهذا العرض: المزوّد الحالي لا يوفر رابط حجز. تظهر الأسعار للمقارنة فقط.</p>` : '');

export function flightCard(o, tags, pax, href) {
  const p = priceOf(o);
  return html`<article class="card fc" data-key="${o.id}">
    <a class="cover" href="${href}" aria-label="${'تفاصيل رحلة ' + displayAirline(o) + ' بسعر ' + money(p, o.currency)}"></a>
    <div class="fc-top">
      <div class="tags">${tags.map((t) => html`<span class="tag ${t[0]}">${t[1]}</span>`)}${o.approx ? html`<span class="tag soft">سعر تقريبي</span>` : ''}</div>
      ${heartBtn('flight', o.id, 'الرحلة')}
    </div>
    ${o.slices.map((s) => sliceRow(s, o.airline.code))}
    <div class="fc-foot">
      <div class="muted xs">${displayAirline(o)}${o.bags.checked > 0 ? html` · ${icon('bag', 13)} ${o.bags.checked} كجم` : o.bags.pieces > 0 ? html` · ${icon('bag', 13)} ${o.bags.pieces === 1 ? 'حقيبة مشحونة' : o.bags.pieces + ' حقائب'}` : o.bags.checked === 0 || o.bags.pieces === 0 ? ' · بدون حقيبة مشحونة' : ''}${o.refundable === true ? ' · قابلة للاسترداد' : ''}</div>
      <div class="end"><div class="price">${money(p, o.currency)}</div><div class="muted xs">${priceLabel(pax, o.approx)} · ${o.sellers.length === 1 ? o.sellers[0].name : plural.results(o.sellers.length, 'موقع واحد', 'موقعان', 'مواقع', 'موقعاً')}</div></div>
    </div>
  </article>`;
}

export function stars(n) {
  return n ? html`<span class="stars" aria-label="${n + ' نجوم'}">${'★'.repeat(n)}</span>` : '';
}

export function dateRange(a, b) {
  return b ? `${fmtDate(a)} – ${fmtDate(b)}` : fmtDate(a);
}

export { html, raw, cx, icon, money, dur, plural };
