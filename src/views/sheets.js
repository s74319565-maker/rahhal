import { html, cx, icon, money, plural, airlineBadge } from './common.js';
import { S } from '../state.js';
import { AIRPORTS, AP, POPULAR, HOTEL_CITIES } from '../../shared/airports.js';
import { airlineName } from '../../shared/airlines.js';
import { CABINS } from '../../shared/query.js';
import { fmtDate, fmtMonth, addMonths, daysInMonth, weekday, diffDays } from '../../shared/time.js';
import { BUCKETS, applyFlightFilters, maxStops, depBucket } from './flights.js';
import { applyHotelFilters, perNight } from './hotels.js';
import { priceOf } from './common.js';
import { logoMark } from '../core/brand.js';

function wrap(title, body, foot = '', full = false) {
  return html`<div class="scrim${S.sheet.shown ? ' still' : ''}" data-action="scrim">
    <div class="${cx('sheet', full && 'full')}" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1">
      <div class="sheet-h"><button class="iconbtn light" data-action="closeSheet" aria-label="إغلاق">${icon('close', 18)}</button><h2 id="sheet-title">${title}</h2></div>
      ${body}${foot ? html`<div class="sheet-f">${foot}</div>` : ''}
    </div></div>`;
}

export function airportList(term, kind) {
  const t = term.trim().toLowerCase();
  let codes = kind === 'city' ? HOTEL_CITIES : AIRPORTS.map((a) => a.c);
  let head = '';
  if (!t) {
    head = kind === 'city' ? 'كل الوجهات' : 'الأكثر بحثاً';
    if (kind !== 'city') codes = [...POPULAR, ...codes.filter((c) => !POPULAR.includes(c))];
  } else {
    codes = codes.filter((c) => {
      const a = AP[c];
      return [a.city, a.country, a.name, a.c, a.en].join(' ').toLowerCase().includes(t);
    });
  }
  if (!codes.length) return html`<p class="empty-s">ما لقينا «${term}». جرّب اسم المدينة بالعربي أو الإنجليزي، أو رمز المطار.</p>`;
  return html`${head ? html`<p class="lh">${head}</p>` : ''}<ul class="aplist" role="listbox" aria-label="النتائج">${codes.map((c) => {
    const a = AP[c];
    return html`<li><button class="aprow" role="option" data-action="pickPlace" data-v="${c}">
      <span class="row-i">${icon(kind === 'city' ? 'bed' : 'plane', 18)}</span>
      <span class="row-t"><b>${a.city}، ${a.country}</b><small>${kind === 'city' ? a.en : a.name}</small></span>
      ${kind === 'city' ? '' : html`<span class="cc">${a.c}</span>`}</button></li>`;
  })}</ul>`;
}

function placeSheet() {
  const sh = S.sheet;
  const title = sh.type === 'city' ? 'اختر الوجهة' : sh.which === 'from' ? 'السفر من' : 'السفر إلى';
  return wrap(title, html`<div class="sheet-search"><label class="srch">${icon('search', 18)}<span class="sr-only">ابحث عن مدينة أو مطار</span>
      <input id="place-q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="المدينة أو المطار" value="${sh.term || ''}"></label></div>
    <div class="sheet-b" id="place-list">${airportList(sh.term || '', sh.type)}</div>`, '', true);
}

function calSheet() {
  const sh = S.sheet;
  const isHotel = sh.mode === 'hotel';
  const first = S.today.slice(0, 7);
  const L = isHotel ? ['الوصول', 'المغادرة'] : ['الذهاب', 'العودة'];
  let months = '';
  for (let m = 0; m < sh.months; m++) {
    const ym = addMonths(first, m);
    const n = daysInMonth(ym);
    const priced = !isHotel && sh.from && sh.to ? S.cal[`${sh.from}|${sh.to}|${ym}`] : null;
    const days = priced && priced.status === 'done' ? priced.days : null;
    const vals = days ? Object.values(days).sort((a, b) => a - b) : [];
    const cheap = vals.length ? vals[Math.floor(vals.length / 3)] : 0;
    let cells = '';
    for (let i = 0; i < weekday(ym + '-01'); i++) cells += '<span></span>';
    let body = html``;
    for (let d = 1; d <= n; d++) {
      const date = ym + '-' + String(d).padStart(2, '0');
      const past = diffDays(S.today, date) < 0;
      const tooFar = diffDays(S.today, date) > 360 || (isHotel && sh.start && !sh.end && diffDays(sh.start, date) > 30);
      const inRange = sh.start && sh.end && date > sh.start && date < sh.end;
      const price = days ? days[date] : undefined;
      body = html`${body}<button class="${cx('day', date === sh.start && 'st', date === sh.end && 'en', inRange && 'in', date === S.today && 'today')}" data-action="pickDay" data-v="${date}" ${past || tooFar ? 'disabled' : ''}
        aria-label="${fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' }) + (price ? '، ' + money(price) : '')}" aria-pressed="${date === sh.start || date === sh.end}">${d}${!isHotel && !past ? html`<small class="${cx(price != null && price <= cheap && 'lo')}">${price != null ? (price >= 1000 ? (price / 1000).toFixed(1) + 'k' : price) : ''}</small>` : ''}</button>`;
    }
    months = html`${months}<section class="calm" aria-label="${fmtMonth(ym)}"><h3>${fmtMonth(ym)}${priced && priced.status === 'loading' ? html` <span class="spin sm" aria-hidden="true"></span>` : ''}</h3><div class="calg">${html([cells])}${body}</div></section>`;
  }
  const pickingEnd = !sh.single && sh.start && !sh.end;
  const sum = sh.single
    ? html`<div class="calsum one"><div class="on"><small>${L[0]}</small><b>${sh.start ? fmtDate(sh.start) : '—'}</b></div></div>`
    : html`<div class="calsum"><div class="${cx(!pickingEnd && 'on')}"><small>${L[0]}</small><b>${sh.start ? fmtDate(sh.start) : '—'}</b></div><div class="${cx(pickingEnd && 'on')}"><small>${L[1]}</small><b>${sh.end ? fmtDate(sh.end) : 'اختر التاريخ'}</b></div></div>`;
  const ok = sh.single ? Boolean(sh.start) : Boolean(sh.start && sh.end);
  const note = isHotel ? (sh.start && sh.end ? plural.nights(diffDays(sh.start, sh.end)) : 'اختر الوصول ثم المغادرة')
    : 'السعر التقريبي لرحلة ذهاب لشخص واحد. الأخضر أرخص.';
  return wrap(isHotel ? 'تواريخ الإقامة' : 'تاريخ السفر', html`${sum}
    <div class="calw" aria-hidden="true">${['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'].map((d) => html`<span>${d}</span>`)}</div>
    <div class="sheet-b">${months}${sh.months < 12 ? html`<button class="btn ghost wide" data-action="moreMonths">أظهر أشهراً أكثر</button>` : ''}</div>`,
  html`<span class="sheet-note">${note}</span><button class="cta inline" data-action="confirmDates" ${ok ? '' : 'disabled'}>تأكيد</button>`, true);
}

function stepper(key, label, sub, val, min, max) {
  return html`<div class="stp"><div><b id="lbl-${key}">${label}</b><small>${sub}</small></div>
    <div class="stp-c" role="group" aria-labelledby="lbl-${key}">
      <button data-action="step" data-k="${key}" data-d="-1" ${val <= min ? 'disabled' : ''} aria-label="${'أنقص ' + label}">${icon('minus', 16)}</button>
      <output aria-live="polite">${val}</output>
      <button data-action="step" data-k="${key}" data-d="1" ${val >= max ? 'disabled' : ''} aria-label="${'زد ' + label}">${icon('plus', 16)}</button></div></div>`;
}

function paxSheet() {
  const d = S.sheet.draft;
  return wrap('المسافرون والدرجة', html`<div class="sheet-b">
    ${stepper('adt', 'البالغون', '12 سنة فأكثر', d.adt, 1, 9 - d.chd)}
    ${stepper('chd', 'الأطفال', 'من سنتين إلى 11 سنة', d.chd, 0, 9 - d.adt)}
    ${stepper('inf', 'الرضّع', 'أقل من سنتين، في الحضن', d.inf, 0, d.adt)}
    <h3 class="fh">درجة السفر</h3><div class="chips" role="radiogroup" aria-label="درجة السفر">${Object.entries(CABINS).map(([k, v]) =>
      html`<button role="radio" aria-checked="${d.cabin === k}" class="${cx('chip', d.cabin === k && 'on')}" data-action="setDraft" data-k="cabin" data-v="${k}">${v}</button>`)}</div>
    <p class="muted xs">الحد الأقصى 9 مسافرين، ورضيع واحد لكل بالغ.</p></div>`,
  html`<button class="cta" data-action="applyPax">تم · ${plural.pax(d.adt + d.chd + d.inf)}</button>`);
}

function guestsSheet() {
  const d = S.sheet.draft;
  return wrap('الغرف والضيوف', html`<div class="sheet-b">
    ${stepper('rooms', 'الغرف', 'غرفة لكل بالغ كحد أقصى', d.rooms, 1, Math.min(5, d.adt))}
    ${stepper('adt', 'البالغون', '18 سنة فأكثر', d.adt, d.rooms, 16)}
    ${stepper('chd', 'الأطفال', 'أقل من 18 سنة', d.chd, 0, 8)}
    ${d.chd ? html`<div class="ages"><p class="muted xs" id="ages-h">عمر كل طفل عند تاريخ الوصول، لأن الفنادق تسعّر الأطفال حسب العمر.</p>
      <div class="ages-g">${d.ages.map((a, i) => html`<label class="age"><span>الطفل ${i + 1}</span>
        <select data-age="${i}" aria-describedby="ages-h" ${a === '' ? html`aria-invalid="true"` : ''}><option value="" ${a === '' ? 'selected' : ''}>اختر العمر</option>${Array.from({ length: 18 }, (_, n) => html`<option value="${n}" ${a === n ? 'selected' : ''}>${n === 0 ? 'أقل من سنة' : n === 1 ? 'سنة' : n === 2 ? 'سنتان' : n + (n <= 10 ? ' سنوات' : ' سنة')}</option>`)}</select></label>`)}</div>
      ${S.sheet.err ? html`<p class="form-err" role="alert">${S.sheet.err}</p>` : ''}</div>` : ''}</div>`,
  html`<button class="cta" data-action="applyGuests">تم</button>`);
}

function flightFiltersSheet() {
  const d = S.sheet.draft;
  const all = S.flights.offers;
  const count = applyFlightFilters(all, d).length;
  const minP = (pred) => {
    const l = all.filter(pred);
    return l.length ? money(Math.min(...l.map(priceOf)), l[0].currency) : '—';
  };
  const prices = all.map(priceOf);
  const lo = Math.floor(Math.min(...prices));
  const hi = Math.ceil(Math.max(...prices));
  const mp = d.max || hi;
  const als = [...new Set(all.map((o) => o.airline.code))];
  const on = (arr, v) => arr.includes(v);
  return wrap('الفلاتر', html`<div class="sheet-b">
    <h3 class="fh">التوقفات</h3><div class="chips">${[0, 1, 2].map((n) => html`<button class="${cx('chip', on(d.stops, n) && 'on')}" aria-pressed="${on(d.stops, n)}" data-action="draftToggle" data-k="stops" data-v="${n}">${n === 2 ? 'توقفان أو أكثر' : plural.stops(n)}<small>${minP((o) => maxStops(o) === n)}</small></button>`)}</div>
    <h3 class="fh">وقت الإقلاع (رحلة الذهاب)</h3><div class="tgrid">${BUCKETS.map(([k, t, r, ic]) => html`<button class="${cx('chip', on(d.times, k) && 'on')}" aria-pressed="${on(d.times, k)}" data-action="draftToggle" data-k="times" data-v="${k}">${icon(ic, 20)}<span>${t}<small>${r} · ${minP((o) => depBucket(o) === k)}</small></span></button>`)}</div>
    <h3 class="fh"><label for="fmax">أقصى سعر</label></h3>
    <input class="range" id="fmax" type="range" min="${lo}" max="${hi}" step="5" value="${mp}" data-draft="max" aria-valuetext="${money(mp)}">
    <div class="rangel"><span>${money(lo)}</span><b id="fmax-l">حتى ${money(mp)}</b></div>
    <h3 class="fh">الأمتعة والشروط</h3>
    <button class="${cx('chk', d.bag && 'on')}" role="checkbox" aria-checked="${d.bag}" data-action="draftFlag" data-k="bag"><span class="bx">${icon('check', 14)}</span>تشمل حقيبة مشحونة</button>
    <button class="${cx('chk', d.refund && 'on')}" role="checkbox" aria-checked="${d.refund}" data-action="draftFlag" data-k="refund"><span class="bx">${icon('check', 14)}</span>قابلة للاسترداد</button>
    <h3 class="fh">شركات الطيران</h3>${als.map((c) => {
      const o = all.find((x) => x.airline.code === c);
      return html`<button class="${cx('chk', on(d.al, c) && 'on')}" role="checkbox" aria-checked="${on(d.al, c)}" data-action="draftToggle" data-k="al" data-v="${c}"><span class="bx">${icon('check', 14)}</span>${airlineBadge(c, 26)}<span class="grow">${airlineName(c, o.airline.name)}</span><span class="muted xs">${minP((x) => x.airline.code === c)}</span></button>`;
    })}
  </div>`, html`<button class="btn ghost" data-action="resetDraft">مسح</button><button class="cta inline grow" id="filters-go" data-action="applyFilters">عرض ${count} رحلة</button>`);
}

function hotelFiltersSheet() {
  const d = S.sheet.draft;
  const all = S.hotels.hotels;
  const n = S.hotels.q.nights;
  const count = applyHotelFilters(all, d, n).length;
  const prices = all.map((h) => perNight(h, n));
  const lo = Math.floor(Math.min(...prices));
  const hi = Math.ceil(Math.max(...prices));
  const mp = d.max || hi;
  return wrap('فلاتر الفنادق', html`<div class="sheet-b">
    <h3 class="fh">التصنيف</h3><div class="chips">${[2, 3, 4, 5].map((s) => html`<button class="${cx('chip', d.stars.includes(s) && 'on')}" aria-pressed="${d.stars.includes(s)}" data-action="draftToggle" data-k="stars" data-v="${s}">${s} ${icon('star', 13)}</button>`)}</div>
    <h3 class="fh">تقييم النزلاء</h3><div class="chips" role="radiogroup" aria-label="تقييم النزلاء">${[[0, 'الكل'], [7, '7+'], [8, '8+'], [9, '9+']].map(([v, t]) => html`<button role="radio" aria-checked="${d.score === v}" class="${cx('chip', d.score === v && 'on')}" data-action="setDraft" data-k="score" data-v="${v}">${t}</button>`)}</div>
    <h3 class="fh"><label for="hmax">أقصى سعر لليلة</label></h3>
    <input class="range" id="hmax" type="range" min="${lo}" max="${hi}" step="5" value="${mp}" data-draft="max">
    <div class="rangel"><span>${money(lo)}</span><b id="fmax-l">حتى ${money(mp)}</b></div>
    <h3 class="fh">خيارات</h3>
    <button class="${cx('chk', d.cancel && 'on')}" role="checkbox" aria-checked="${d.cancel}" data-action="draftFlag" data-k="cancel"><span class="bx">${icon('check', 14)}</span>إلغاء مجاني</button>
    <button class="${cx('chk', d.bf && 'on')}" role="checkbox" aria-checked="${d.bf}" data-action="draftFlag" data-k="bf"><span class="bx">${icon('check', 14)}</span>الإفطار متاح</button>
  </div>`, html`<button class="btn ghost" data-action="resetDraft">مسح</button><button class="cta inline grow" id="filters-go" data-action="applyFilters">عرض ${count} فندق</button>`);
}

export function sheetView() {
  if (!S.sheet) return '';
  const t = S.sheet.type;
  if (t === 'airport' || t === 'city') return placeSheet();
  if (t === 'cal') return calSheet();
  if (t === 'pax') return paxSheet();
  if (t === 'guests') return guestsSheet();
  if (t === 'ff') return flightFiltersSheet();
  if (t === 'hf') return hotelFiltersSheet();
  return '';
}

export function overlayView() {
  const r = S.overlay;
  if (!r) return '';
  const initial = r.seller.replace(/^ال/, '').charAt(0);
  let body;
  if (r.demo) {
    body = html`<h2 id="ov-title">هذا عرض تجريبي</h2><p class="muted">في التشغيل الفعلي يفتح هنا موقع الحجز برابط الإحالة الخاص بك، ويكمل المسافر الحجز والدفع هناك.</p>`;
  } else if (!r.url) {
    body = html`<h2 id="ov-title">الحجز غير متاح لهذا العرض</h2><p class="muted">هذا المزوّد يعمل في بيئة اختبار ولا يوفر صفحة حجز. جرّب عرضاً آخر.</p>`;
  } else {
    body = html`<h2 id="ov-title">${r.opened ? 'فتحنا موقع ' + r.seller : 'افتح موقع ' + r.seller}</h2>
      <p class="muted">${r.opened ? 'إذا ما انفتحت الصفحة، اضغط الزر.' : 'المتصفح منع فتح النافذة تلقائياً.'} تكمل الحجز والدفع في موقعهم.</p>
      <a class="cta" href="${r.url}" target="_blank" rel="noopener noreferrer sponsored" data-action="closeOverlay">${icon('ext', 18)} افتح ${r.seller}</a>`;
  }
  return html`<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="ov-title" tabindex="-1">
    <div class="hop" aria-hidden="true"><span class="plogo lg brand">${logoMark(58)}</span><span class="dots"><i></i><i></i><i></i></span><span class="plogo lg">${initial}</span></div>
    ${body}<p class="muted sm">${r.title}</p><div class="price">${money(r.price, r.currency)}</div>
    <p class="muted xs">لا نضيف أي رسوم. السعر النهائي يحدده موقع الحجز.</p>
    <button class="btn ghost" data-action="closeOverlay">رجوع إلى سَيرو</button></div>`;
}
