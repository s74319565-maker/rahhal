import { html, cx, icon, money, plural, topBar, emptyState, errorBox, demoNote, heartBtn, stars, cityOf, bookBtn, noLinkNote } from './common.js';
import { S } from '../state.js';
import { AP } from '../../shared/airports.js';
import { hotelQueryToParams } from '../../shared/query.js';
import { fmtDate } from '../../shared/time.js';
import { scoreLabel } from '../core/format.js';
import { safeUrl } from '../core/html.js';
import { buildHash } from '../core/router.js';
import { art } from './art.js';

const csv = (v) => (v ? String(v).split(',').filter(Boolean) : []);

export function readHotelFilters(q) {
  return {
    sort: ['rec', 'cheap', 'score'].includes(q.sort) ? q.sort : 'rec',
    stars: csv(q.stars).map(Number).filter((n) => n >= 1 && n <= 5),
    score: [0, 7, 8, 9].includes(Number(q.score)) ? Number(q.score) : 0,
    max: Number(q.max) > 0 ? Number(q.max) : 0,
    cancel: q.cancel === '1',
    bf: q.bf === '1',
    view: q.view === 'map' ? 'map' : 'list',
  };
}
export const hotelFilterCount = (f) => f.stars.length + (f.score ? 1 : 0) + (f.max ? 1 : 0) + (f.cancel ? 1 : 0) + (f.bf ? 1 : 0);
export const perNight = (h, nights) => h.total / nights;

export function applyHotelFilters(list, f, nights) {
  return list.filter((h) => (!f.stars.length || f.stars.includes(h.stars)) && (h.rating ?? 0) >= f.score
    && (!f.max || perNight(h, nights) <= f.max) && (!f.cancel || h.refundable) && (!f.bf || h.breakfast));
}

export function sortHotels(list, f, nights) {
  const maxP = Math.max(1, ...list.map((h) => perNight(h, nights)));
  const rec = (h) => (h.rating ?? 6) * 1.2 - perNight(h, nights) / maxP * 4 + (h.refundable ? 0.4 : 0) + h.stars * 0.15;
  const cmp = f.sort === 'cheap' ? (a, b) => a.total - b.total : f.sort === 'score' ? (a, b) => (b.rating ?? 0) - (a.rating ?? 0) : (a, b) => rec(b) - rec(a);
  return [...list].sort(cmp);
}

function photo(h, cls = '') {
  return h.photo
    ? html`<img class="${cx('ph', cls)}" src="${safeUrl(h.photo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : art(h.id);
}

function scoreBadge(h) {
  if (h.rating == null) return '';
  return html`<span class="score"><span>${scoreLabel(h.rating)}${h.reviews ? html`<small>${h.reviews.toLocaleString('en-US')} تقييم</small>` : ''}</span><b>${h.rating.toFixed(1)}</b></span>`;
}

export function hotelCard(h, q, href) {
  const n = q.nights;
  return html`<article class="card hc" data-key="${h.id}">
    <a class="cover" href="${href}" aria-label="${h.name + '، ' + money(perNight(h, n), h.currency) + ' لليلة'}"></a>
    <div class="hc-ph">${photo(h)}${heartBtn('hotel', h.id, 'الفندق')}${h.refundable ? html`<span class="ribbon">إلغاء مجاني متاح</span>` : ''}</div>
    <div class="hc-b">
      <div class="hc-r"><div><h2 class="hc-n">${h.name}</h2>${stars(h.stars)}</div>${scoreBadge(h)}</div>
      ${h.address ? html`<p class="loc">${icon('pin', 13)} ${h.address}</p>` : ''}
      ${h.amenities.length ? html`<div class="chips-s">${h.amenities.slice(0, 3).map((a) => html`<span>${a}</span>`)}${h.breakfast ? html`<span>الإفطار متاح</span>` : ''}</div>` : ''}
      <div class="fc-foot"><span class="muted xs">${plural.results(h.offers.length, 'عرض واحد', 'عرضان', 'عروض', 'عرضاً')}</span>
        <div class="end"><div class="price">${money(perNight(h, n), h.currency)} <small>/ ليلة</small></div><div class="muted xs">${money(h.total, h.currency)} ${plural.forNights(n)}</div></div></div>
    </div>
  </article>`;
}

export function hotelResultsView() {
  const R = S.hotels;
  const q = R.q;
  if (!q) return html`${topBar({ title: 'الفنادق' })}${emptyState({ ic: 'warn', title: 'رابط البحث غير صالح', text: R.error?.message || '', action: html`<a class="btn" href="#/">ابحث من جديد</a>` })}`;
  const f = readHotelFilters(S.route.q);
  const sub = `${fmtDate(q.in)} – ${fmtDate(q.out)} · ${plural.nights(q.nights)} · ${plural.rooms(q.rooms)} · ${plural.guests(q.adt + q.chd)}`;
  const actions = html`<button class="iconbtn" data-action="share" aria-label="مشاركة البحث">${icon('share', 18)}</button><button class="iconbtn" data-action="editSearch" aria-label="تعديل البحث">${icon('edit', 18)}</button>`;
  const head = topBar({ title: 'فنادق ' + cityOf(q.city), sub, actions });
  if (R.status === 'loading' || R.status === 'idle') {
    return html`${head}<div class="progress" role="progressbar" aria-label="جاري البحث"><i></i></div><p class="loading-t"><span class="spin" aria-hidden="true"></span>نقارن أسعار الغرف…</p>
      <div class="list-pad">${Array.from({ length: 3 }, () => html`<div class="skel tall" aria-hidden="true"></div>`)}</div>`;
  }
  if (R.status === 'error') return html`${head}${errorBox(R.error, 'retryHotels')}`;
  const list = sortHotels(applyHotelFilters(R.hotels, f, q.nights), f, q.nights);
  const fc = hotelFilterCount(f);
  const href = (h) => buildHash('hotel', h.id, hotelQueryToParams(q));
  return html`${head}<div class="results">
    <div class="tools" role="toolbar" aria-label="أدوات النتائج">
      <button class="${cx('tool', fc && 'on')}" data-action="openHotelFilters">${icon('filter', 16)} الفلاتر${fc ? html` <span class="n">${fc}</span>` : ''}</button>
      ${[['rec', 'موصى به'], ['cheap', 'الأرخص'], ['score', 'الأعلى تقييماً']].map(([k, t]) => html`<button class="${cx('tool', f.sort === k && 'on')}" aria-pressed="${f.sort === k}" data-action="setFilter" data-k="sort" data-v="${k}">${t}</button>`)}
      <button class="${cx('tool', f.cancel && 'on')}" aria-pressed="${f.cancel}" data-action="setFilter" data-k="cancel" data-v="${f.cancel ? '' : '1'}">إلغاء مجاني</button>
      <button class="tool" data-action="setFilter" data-k="view" data-v="${f.view === 'map' ? '' : 'map'}">${icon(f.view === 'map' ? 'list' : 'map', 16)} ${f.view === 'map' ? 'القائمة' : 'الخريطة'}</button>
    </div>
    ${R.demo ? demoNote() : ''}${R.sandbox ? html`<p class="note">${icon('info', 16)} بيئة اختبار المزوّد: الأسعار تجريبية ولا يتم حجز فعلي.</p>` : ''}
    <p class="count">${list.length} من ${R.hotels.length} فندق · السعر لكل ليلة شامل الضرائب</p>
    ${f.view === 'map' ? html`<div class="map" id="hotel-map" data-keep role="region" aria-label="خريطة الفنادق"></div>
      <p class="muted xs map-attr">الخريطة: OpenStreetMap. اضغط على السعر لفتح الفندق.</p>` : ''}
    <div class="list-pad">${list.length ? list.map((h) => hotelCard(h, q, href(h)))
      : emptyState({ ic: 'filter', title: R.hotels.length ? 'ما فيه فنادق تطابق الفلاتر' : 'ما لقينا فنادق متاحة', action: R.hotels.length ? html`<button class="btn" data-action="clearFilters">مسح الفلاتر</button>` : '' })}</div>
    <p class="disc">سَيرو يقارن الأسعار ولا يبيع الغرف. تكمل الحجز والدفع في موقع الحجز، وقد نحصل منه على عمولة دون أي تكلفة عليك.</p>
  </div>`;
}

export function hotelDetailView() {
  const R = S.hotels;
  const q = R.q;
  const back = topBar({ title: 'الفندق' });
  if (!q) return html`${back}${emptyState({ ic: 'warn', title: 'الرابط غير صالح', action: html`<a class="btn" href="#/">ابحث من جديد</a>` })}`;
  if (R.status === 'loading' || R.status === 'idle') {
    return html`<div class="himg skel-img" aria-hidden="true"><div class="over"><button class="iconbtn solid" data-action="back" aria-label="رجوع">${icon('back')}</button></div></div>
      <div class="progress" role="progressbar" aria-label="جاري التحميل"><i></i></div><div class="detail"><div class="skel tall"></div><div class="skel"></div></div>`;
  }
  if (R.status === 'error') return html`${back}${errorBox(R.error, 'retryHotels')}`;
  const h = R.hotels.find((x) => x.id === S.route.id);
  if (!h) return html`${back}${emptyState({ ic: 'warn', title: 'الفندق غير متاح لهذه التواريخ', action: html`<a class="btn" href="${buildHash('hotels', null, hotelQueryToParams(q))}">النتائج الحالية</a>` })}`;
  const d = S.details[h.id];
  const dd = d && d.status === 'done' ? d.data : null;
  const imgs = dd && dd.images.length ? dd.images : h.photo ? [h.photo] : [];
  const best = h.offers[0];
  const mapUrl = h.lat != null ? `https://www.openstreetmap.org/?mlat=${h.lat}&mlon=${h.lng}#map=16/${h.lat}/${h.lng}` : '';
  return html`<div class="himg">
      ${imgs.length ? html`<div class="gallery" tabindex="0" aria-label="صور الفندق">${imgs.map((u, i) => html`<img src="${safeUrl(u)}" alt="${'صورة ' + (i + 1) + ' من ' + imgs.length}" loading="${i ? 'lazy' : 'eager'}" referrerpolicy="no-referrer">`)}</div>` : art(h.id)}
      <div class="over"><button class="iconbtn solid" data-action="back" aria-label="رجوع">${icon('back')}</button>
        <span class="over-r"><button class="iconbtn solid" data-action="share" aria-label="مشاركة">${icon('share', 18)}</button>${heartBtn('hotel', h.id, 'الفندق')}</span></div>
      ${imgs.length > 1 ? html`<span class="gcount">${imgs.length} صور</span>` : ''}
    </div>
    <div class="detail">
      ${h.demo ? demoNote() : ''}${noLinkNote(h, h.offers)}
      <section class="card pad">${stars(h.stars)}<h1 class="hname">${h.name}</h1>
        ${h.address ? html`<p class="loc">${icon('pin', 14)} ${h.address}${mapUrl ? html` · <a href="${safeUrl(mapUrl)}" target="_blank" rel="noopener noreferrer">افتح في الخريطة ${icon('ext', 13)}</a>` : ''}</p>` : ''}
        ${h.rating != null ? html`<div class="scorebox"><span class="sbadge">${h.rating.toFixed(1)}</span><div><b>${scoreLabel(h.rating)}</b><div class="muted xs">${h.reviews ? h.reviews.toLocaleString('en-US') + ' تقييم من النزلاء' : 'تقييم النزلاء'}</div></div></div>` : ''}
      </section>
      <section class="card pad"><h2 class="card-h">إقامتك</h2>
        <p>${fmtDate(q.in, { weekday: 'long', day: 'numeric', month: 'long' })} ← ${fmtDate(q.out, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <p class="muted xs">${plural.nights(q.nights)} · ${plural.rooms(q.rooms)} · ${plural.guests(q.adt + q.chd)}${dd && dd.checkin ? ` · الدخول ${dd.checkin} · الخروج ${dd.checkout}` : ''}</p></section>
      <section class="card pad" aria-labelledby="rooms-h"><h2 class="card-h" id="rooms-h">الغرف والأسعار<small>${plural.results(h.offers.length, 'عرض واحد', 'عرضان', 'عروض', 'عرضاً')}</small></h2>
        ${h.offers.map((o, i) => html`<div class="offer">
          <span class="plogo" aria-hidden="true">${o.name.replace(/^ال/, '').charAt(0)}</span>
          <div class="offer-t"><b>${o.room || 'غرفة'}</b><span>${o.name}${o.board ? ' · ' + o.board : ''}</span>
            <div>${o.refundable === true ? html`<span class="okchip">إلغاء مجاني</span>` : o.refundable === false ? html`<span class="nochip">غير قابل للاسترداد</span>` : ''}</div></div>
          <div class="offer-p">${i === 0 ? html`<span class="best-l">أفضل سعر</span>` : ''}<b>${money(o.total / q.nights, o.currency)}</b><span class="muted xs">${money(o.total, o.currency)} للإقامة</span>
          ${bookBtn(h, o, i, cx('btn sm', i && 'soft'))}</div></div>`)}
      </section>
      ${h.amenities.length || (dd && dd.facilities.length) ? html`<section class="card pad"><h2 class="card-h">المرافق</h2><ul class="amen">${(dd && dd.facilities.length ? dd.facilities : h.amenities).map((a) => html`<li>${icon('check', 16)} ${a}</li>`)}</ul></section>` : ''}
      ${dd && dd.description ? html`<section class="card pad"><h2 class="card-h">عن الفندق</h2><p class="desc" dir="auto">${dd.description}</p></section>` : ''}
      <section class="card pad" aria-labelledby="rev-h"><h2 class="card-h" id="rev-h">آراء النزلاء</h2>
        ${d && d.status === 'loading' ? html`<p class="muted">جاري تحميل الآراء…</p>`
          : dd && dd.reviews.length ? dd.reviews.map((r) => html`<article class="review"><div class="review-h">${r.score != null ? html`<span class="sbadge sm">${r.score}</span>` : ''}<b dir="auto">${r.headline || 'رأي نزيل'}</b><span class="muted xs">${r.name}${r.date ? ' · ' + r.date : ''}</span></div>
              ${r.pros ? html`<p dir="auto"><span class="good">+</span> ${r.pros}</p>` : ''}${r.cons ? html`<p dir="auto"><span class="bad">−</span> ${r.cons}</p>` : ''}</article>`)
          : html`<p class="muted">${h.demo ? 'آراء النزلاء تظهر مع البيانات الحقيقية.' : 'ما فيه آراء متاحة لهذا الفندق.'}</p>`}
      </section>
      <p class="disc">السعر النهائي والشروط يحددها موقع الحجز. قد نحصل على عمولة دون أي تكلفة إضافية عليك.</p>
    </div>
    <div class="stickybar"><div><span class="muted xs">لليلة لدى ${best.name}</span><div class="price">${money(best.total / q.nights, best.currency)}</div></div>
      ${bookBtn(h, best, 0, 'cta inline')}</div>`;
}

export { AP };
