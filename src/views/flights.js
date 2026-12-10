import { bookBtn, noLinkNote } from './common.js';
import { html, cx, icon, money, dur, plural, topBar, emptyState, errorBox, demoNote, flightCard, layovers, airlineBadge, displayAirline, priceOf, priceLabel, cityOf, dateRange } from './common.js';
import { S } from '../state.js';
import { AP, tzOf } from '../../shared/airports.js';
import { CABINS, paxCount, flightQueryToParams } from '../../shared/query.js';
import { clock, fmtDate, addDays, diffDays, localHour, dayShift } from '../../shared/time.js';
import { buildHash } from '../core/router.js';

export const BUCKETS = [['night', 'ليلاً', '00–06', 'moon'], ['morning', 'صباحاً', '06–12', 'sunrise'], ['noon', 'ظهراً', '12–18', 'sun'], ['evening', 'مساءً', '18–24', 'sunset']];
const bucketOf = (h) => (h < 6 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'noon' : 'evening');
const csv = (v) => (v ? String(v).split(',').filter(Boolean) : []);

export function readFlightFilters(q) {
  return {
    sort: ['best', 'cheap', 'fast'].includes(q.sort) ? q.sort : 'best',
    stops: csv(q.stops).map(Number).filter((n) => [0, 1, 2].includes(n)),
    times: csv(q.times).filter((t) => BUCKETS.some((b) => b[0] === t)),
    al: csv(q.al).filter((c) => /^[A-Z0-9]{2}$/.test(c)),
    max: Number(q.max) > 0 ? Number(q.max) : 0,
    bag: q.bag === '1',
    refund: q.refund === '1',
  };
}
export function filterCount(f) {
  return f.stops.length + f.times.length + f.al.length + (f.max ? 1 : 0) + (f.bag ? 1 : 0) + (f.refund ? 1 : 0);
}

export const totalDuration = (o) => o.slices.reduce((a, s) => a + s.duration, 0);
export const maxStops = (o) => Math.min(2, Math.max(...o.slices.map((s) => s.stops)));
export const depBucket = (o) => bucketOf(localHour(o.slices[0].dep, tzOf(o.slices[0].from)));

export function applyFlightFilters(list, f) {
  return list.filter((o) =>
    (!f.stops.length || f.stops.includes(maxStops(o)))
    && (!f.times.length || f.times.includes(depBucket(o)))
    && (!f.al.length || f.al.includes(o.airline.code))
    && (!f.max || priceOf(o) <= f.max)
    && (!f.bag || o.bags.checked > 0 || o.bags.pieces > 0)
    && (!f.refund || o.refundable === true));
}

export function rankFlights(list) {
  if (!list.length) return { sc: () => 0 };
  const mp = Math.min(...list.map(priceOf));
  const md = Math.min(...list.map(totalDuration));
  const sc = (o) => priceOf(o) / mp + 0.6 * totalDuration(o) / md + (o.bags.checked > 0 || o.bags.pieces > 0 ? 0 : 0.08) + (o.slices.some((s) => layovers(s).some((l) => l.airportChange)) ? 0.25 : 0);
  const by = (fn) => list.reduce((a, b) => (fn(b) < fn(a) ? b : a));
  return { cheap: by(priceOf), fast: by(totalDuration), best: by(sc), sc };
}

export function sortFlights(list, f, rk) {
  const cmp = f.sort === 'cheap' ? (a, b) => priceOf(a) - priceOf(b) : f.sort === 'fast' ? (a, b) => totalDuration(a) - totalDuration(b) : (a, b) => rk.sc(a) - rk.sc(b);
  return [...list].sort(cmp);
}

function routeTitle(q) {
  if (q.trip === 'mc') return q.legs.map((l) => cityOf(l.from)).concat(cityOf(q.legs[q.legs.length - 1].to)).join(' ← ');
  return `${cityOf(q.from)} ← ${cityOf(q.to)}`;
}
function routeSub(q) {
  const d = q.trip === 'mc' ? `${fmtDate(q.legs[0].date)} – ${fmtDate(q.legs[q.legs.length - 1].date)}` : dateRange(q.date, q.trip === 'rt' ? q.ret : '');
  return `${d} · ${plural.pax(paxCount(q))} · ${CABINS[q.cabin]}`;
}

function dateStrip(q, rest) {
  if (q.trip === 'mc') return '';
  const days = [-3, -2, -1, 0, 1, 2, 3].map((o) => addDays(q.date, o)).filter((d) => diffDays(S.today, d) >= 0);
  const priceFor = (d) => {
    const m = S.cal[`${q.from}|${q.to}|${d.slice(0, 7)}`];
    return m && m.status === 'done' ? m.days[d] : undefined;
  };
  const prices = days.map(priceFor);
  const known = prices.filter((p) => p != null);
  const lo = known.length ? Math.min(...known) : null;
  return html`<nav class="datestrip" aria-label="أسعار الأيام القريبة${q.trip === 'rt' ? ' (رحلة الذهاب)' : ''}">${days.map((d, i) => {
    const shift = diffDays(q.date, d);
    const params = { ...flightQueryToParams({ ...q, date: d, ret: q.trip === 'rt' ? addDays(q.ret, shift) : '' }), ...rest };
    return html`<a class="${cx('ds', d === q.date && 'on', prices[i] != null && prices[i] === lo && 'lo')}" href="${buildHash('flights', null, params)}" ${d === q.date ? html`aria-current="date"` : ''}>
      <small>${fmtDate(d)}</small><b>${prices[i] != null ? money(prices[i]) : '—'}</b></a>`;
  })}</nav>`;
}

export function resultsView() {
  const R = S.flights;
  const q = R.q;
  if (!q) return html`${topBar({ title: 'نتائج البحث' })}${emptyState({ ic: 'warn', title: 'رابط البحث غير صالح', text: R.error?.message || '', action: html`<a class="btn" href="#/">ابحث من جديد</a>` })}`;
  const f = readFlightFilters(S.route.q);
  const rest = Object.fromEntries(Object.entries(S.route.q).filter(([k]) => ['sort', 'stops', 'times', 'al', 'max', 'bag', 'refund'].includes(k)));
  const pax = paxCount(q);
  const actions = html`<button class="iconbtn" data-action="share" aria-label="مشاركة البحث">${icon('share', 18)}</button><button class="iconbtn" data-action="editSearch" aria-label="تعديل البحث">${icon('edit', 18)}</button>`;
  const head = html`${topBar({ title: routeTitle(q), sub: routeSub(q), actions })}${dateStrip(q, rest)}`;

  if (R.status === 'loading' || R.status === 'idle') {
    return html`${head}<div class="progress" role="progressbar" aria-label="جاري البحث"><i></i></div>
      <p class="loading-t"><span class="spin" aria-hidden="true"></span>نقارن الأسعار من مزودي الرحلات…</p>
      <div class="list-pad">${Array.from({ length: 5 }, () => html`<div class="skel" aria-hidden="true"></div>`)}</div>`;
  }
  if (R.status === 'error') return html`${head}${errorBox(R.error, 'retryFlights')}`;

  const list = applyFlightFilters(R.offers, f);
  const rk = rankFlights(list);
  const sorted = sortFlights(list, f, rk);
  const fc = filterCount(f);
  const direct = f.stops.length === 1 && f.stops[0] === 0;
  const alertOn = S.alertKeys?.has(alertKeyOf(q));
  const sorts = [['best', 'الأفضل'], ['cheap', 'الأرخص'], ['fast', 'الأسرع']];
  const tags = (o) => [rk.best === o && ['best', 'الأفضل'], rk.cheap === o && ['cheap', 'الأرخص'], rk.fast === o && ['fast', 'الأسرع']].filter(Boolean);
  const detailHref = (o) => buildHash('flight', o.id, { ...flightQueryToParams(q) });

  return html`${head}
    <div class="results">
      <div class="sorts" role="group" aria-label="ترتيب النتائج">${sorts.map(([k, t]) => {
        const o = rk[k];
        return html`<button class="${cx('sort', f.sort === k && 'on')}" aria-pressed="${f.sort === k}" data-action="setFilter" data-k="sort" data-v="${k}">
          <small>${t}</small><b>${o ? money(priceOf(o), o.currency) : '—'}</b><small>${o ? dur(totalDuration(o)) : ''}</small></button>`;
      })}</div>
      <div class="tools" role="toolbar" aria-label="أدوات النتائج">
        <button class="${cx('tool', fc && 'on')}" data-action="openFlightFilters">${icon('filter', 16)} الفلاتر${fc ? html` <span class="n">${fc}</span>` : ''}</button>
        <button class="${cx('tool', direct && 'on')}" aria-pressed="${direct}" data-action="toggleDirect">مباشرة فقط</button>
        <button class="${cx('tool', f.bag && 'on')}" aria-pressed="${f.bag}" data-action="setFilter" data-k="bag" data-v="${f.bag ? '' : '1'}">${icon('bag', 15)} مع حقيبة</button>
        ${pax > 1 ? html`<button class="tool" data-action="togglePriceMode">${S.settings.priceMode === 'total' ? 'عرض سعر الشخص' : 'عرض الإجمالي'}</button>` : ''}
        ${q.trip !== 'mc' ? html`<button class="${cx('tool', alertOn && 'on')}" aria-pressed="${Boolean(alertOn)}" data-action="toggleAlert">${icon('bell', 15)} ${alertOn ? 'نراقب السعر' : S.push.state === 'on' ? 'نبّهني إذا نزل السعر' : 'راقب السعر'}</button>` : ''}
      </div>
      ${R.demo ? demoNote() : ''}
      ${(R.warnings || []).map((w) => html`<p class="note">${icon('info', 16)} ${w}</p>`)}
      <p class="count">${list.length} من ${R.offers.length} · ${priceLabel(pax) === 'الإجمالي' ? 'الأسعار إجمالية لكل المسافرين' : 'السعر للشخص البالغ'} شامل الضرائب${R.offers.some((o) => o.approx) ? ' · الأسعار الموسومة «تقريبي» من عمليات بحث حديثة' : ''}</p>
      <div class="list-pad">${sorted.length ? sorted.map((o) => flightCard(o, tags(o), pax, detailHref(o)))
        : R.offers.length ? emptyState({ ic: 'filter', title: 'ما فيه رحلات تطابق الفلاتر', text: 'خفّف الفلاتر لتظهر خيارات أكثر.', action: html`<button class="btn" data-action="clearFilters">مسح الفلاتر</button>` })
          : emptyState({ ic: 'plane', title: 'ما لقينا رحلات لهذا البحث', text: 'جرّب تاريخاً قريباً من شريط الأيام أو وجهة قريبة.' })}</div>
      <p class="disc">سَيرو يقارن الأسعار ولا يبيع التذاكر. تحجز وتدفع في موقع الحجز، وقد نحصل منه على عمولة دون أي تكلفة عليك. ${R.sources?.length ? 'المصادر: ' + R.sources.join('، ') : ''}</p>
    </div>`;
}

export const alertKeyOf = (q) => [q.from, q.to, q.date, q.trip === 'rt' ? q.ret : '', q.cabin].join('|');

function sliceDetail(s, title, code, name) {
  const ls = layovers(s);
  const header = html`<h2 class="card-h">${title} · ${fmtDate(localDate(s.dep, s.from))}<small><span class="sr-only">، </span>${dur(s.duration)} · ${plural.stops(s.stops)}</small></h2>`;
  if (!s.segments.length) {
    const shift = dayShift(s.dep, tzOf(s.from), s.arr, tzOf(s.to));
    return html`<section class="card pad">${header}
      <div class="tl"><div class="tl-p"><b class="tm">${clock(s.dep, tzOf(s.from))}</b><span>${cityOf(s.from)} (${s.from})<small>${AP[s.from]?.name || ''}</small></span></div>
      <div class="tl-m">${airlineBadge(code, 24)} ${name}${s.via.length ? ' · عبر ' + s.via.map(cityOf).join('، ') : ''}</div>
      <div class="tl-p"><b class="tm">${clock(s.arr, tzOf(s.to))}${shift ? html`<sup>+${shift}</sup>` : ''}</b><span>${cityOf(s.to)} (${s.to})<small>${AP[s.to]?.name || ''}</small></span></div></div>
      <p class="muted xs">تفاصيل الرحلات الفرعية ومدة كل توقف تظهر في موقع الحجز.</p></section>`;
  }
  return html`<section class="card pad">${header}${s.segments.map((g, i) => {
    const p1 = dayShift(s.dep, tzOf(s.from), g.dep, tzOf(g.from));
    const p2 = dayShift(s.dep, tzOf(s.from), g.arr, tzOf(g.to));
    const l = ls[i];
    return html`<div class="tl">
      <div class="tl-p"><b class="tm">${clock(g.dep, tzOf(g.from))}${p1 ? html`<sup>+${p1}</sup>` : ''}</b><span>${cityOf(g.from)} (${g.from})<small>${AP[g.from]?.name || ''}</small></span></div>
      <div class="tl-m">${airlineBadge(g.carrier || code, 24)} ${g.carrierName || name} · <bdi dir="ltr">${g.flight}</bdi>${g.aircraft ? html` · <bdi dir="ltr">${g.aircraft}</bdi>` : ''} · ${dur(g.duration)}</div>
      <div class="tl-p"><b class="tm">${clock(g.arr, tzOf(g.to))}${p2 ? html`<sup>+${p2}</sup>` : ''}</b><span>${cityOf(g.to)} (${g.to})<small>${AP[g.to]?.name || ''}</small></span></div>
    </div>${l ? html`<div class="${cx('lay', (l.airportChange || l.short) && 'bad')}">${icon('clock', 16)}
      <span>توقف ${dur(l.min)} في ${cityOf(l.at)}${l.airportChange ? html` · <b>تنتقل من ${l.at} إلى ${l.next}</b>، احسب وقت التنقل بين المطارين` : ''}${l.overnight ? ' · توقف ليلي' : ''}${l.short ? ' · الوقت قصير' : ''}${l.long ? ' · توقف طويل' : ''}</span></div>` : ''}`;
  })}</section>`;
}

const localDate = (iso, code) => new Intl.DateTimeFormat('en-CA', { timeZone: tzOf(code), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

function condRow(ok, yes, no, unknown) {
  if (ok === true) return html`<li class="ok">${icon('check', 18)} ${yes}</li>`;
  if (ok === false) return html`<li class="no">${icon('close', 18)} ${no}</li>`;
  return html`<li class="unk">${icon('info', 18)} ${unknown}</li>`;
}

export function flightDetailView() {
  const R = S.flights;
  const q = R.q;
  const back = topBar({ title: 'تفاصيل الرحلة' });
  if (!q) return html`${back}${emptyState({ ic: 'warn', title: 'الرابط غير صالح', action: html`<a class="btn" href="#/">ابحث من جديد</a>` })}`;
  if (R.status === 'loading' || R.status === 'idle') return html`${back}<div class="progress"><i></i></div><div class="list-pad"><div class="skel tall"></div></div>`;
  if (R.status === 'error') return html`${back}${errorBox(R.error, 'retryFlights')}`;
  const o = R.offers.find((x) => x.id === S.route.id);
  if (!o) {
    return html`${back}${emptyState({ ic: 'warn', title: 'العرض لم يعد متاحاً', text: 'الأسعار تتغير باستمرار. ارجع للنتائج لتشوف العروض الحالية.',
      action: html`<a class="btn" href="${buildHash('flights', null, flightQueryToParams(q))}">النتائج الحالية</a>` })}`;
  }
  const pax = paxCount(q);
  const names = q.trip === 'rt' ? ['الذهاب', 'العودة'] : o.slices.map((_, i) => (q.trip === 'mc' ? 'الرحلة ' + (i + 1) : 'الذهاب'));
  const best = o.sellers[0];
  const actions = html`<button class="iconbtn" data-action="share" aria-label="مشاركة الرحلة">${icon('share', 18)}</button>
    <button class="${cx('iconbtn', S.saved.some((x) => x.id === o.id) && 'on')}" data-action="toggleSave" data-kind="flight" data-id="${o.id}" aria-label="حفظ الرحلة">${icon('heart', 18, S.saved.some((x) => x.id === o.id))}</button>`;
  return html`${topBar({ title: routeTitle(q), sub: routeSub(q), actions })}
    <div class="detail">
      ${o.demo ? demoNote() : ''}${noLinkNote(o, o.sellers)}
      ${o.approx ? html`<p class="note">${icon('info', 16)} السعر من عمليات بحث حديثة وقد يتغير. السعر النهائي يظهر في موقع الحجز.</p>` : ''}
      ${o.slices.map((s, i) => sliceDetail(s, names[i], o.airline.code, displayAirline(o)))}
      <section class="card pad"><h2 class="card-h">الأمتعة والشروط</h2><ul class="conds">
        ${o.bags.carry ? html`<li class="ok">${icon('check', 18)} حقيبة يد ${o.bags.carry} كجم</li>` : html`<li class="unk">${icon('info', 18)} حقيبة اليد حسب شروط الشركة</li>`}
        ${o.bags.pieces != null && o.bags.checked == null
          ? condRow(o.bags.pieces > 0, `${o.bags.pieces === 1 ? 'حقيبة مشحونة واحدة' : o.bags.pieces + ' حقائب مشحونة'} مشمولة (الوزن حسب الشركة)`, 'الحقيبة المشحونة غير مشمولة', '')
          : condRow(o.bags.checked == null ? null : o.bags.checked > 0, `حقيبة مشحونة ${o.bags.checked} كجم مشمولة`, 'الحقيبة المشحونة غير مشمولة', 'الحقيبة المشحونة تظهر في موقع الحجز')}
        ${condRow(o.refundable, 'قابلة للاسترداد قبل السفر (قد تُطبق رسوم)', 'غير قابلة للاسترداد', 'شروط الاسترداد تظهر في موقع الحجز')}
        ${condRow(o.changeable, 'يمكن تغيير الموعد (قد تُطبق رسوم)', 'لا يمكن تغيير الموعد', 'شروط التعديل تظهر في موقع الحجز')}
      </ul></section>
      <section class="card pad" aria-labelledby="sellers-h"><h2 class="card-h" id="sellers-h">قارن مواقع الحجز<small><span class="sr-only">، </span>${plural.results(o.sellers.length, 'موقع واحد', 'موقعان', 'مواقع', 'موقعاً')}</small></h2>
        ${o.sellers.map((s, i) => html`<div class="offer">
          <span class="plogo" aria-hidden="true">${s.name.replace(/^ال/, '').charAt(0)}</span>
          <div class="offer-t"><b>${s.name}</b><span>${s.note || (s.go ? 'تكمل الحجز في موقعهم' : 'بدون رابط حجز في هذه البيئة')}</span></div>
          <div class="offer-p">${i === 0 ? html`<span class="best-l">أفضل سعر</span>` : ''}<b>${money(S.settings.priceMode === 'total' ? s.total : (s.perAdult ?? s.total), s.currency)}</b>
          ${bookBtn(o, s, i, cx('btn sm', i && 'soft'))}</div>
        </div>`)}
        ${pax > 1 ? html`<p class="muted xs">الإجمالي التقريبي لـ ${plural.pax(pax)}: ${money(best.total, best.currency)}</p>` : ''}
      </section>
      <p class="disc">سَيرو لا يبيع التذاكر ولا يستلم أي دفعة. تكمل الحجز والدفع في الموقع الذي تختاره، وقد نحصل منه على عمولة دون أي تكلفة إضافية عليك.</p>
    </div>
    <div class="stickybar"><div><span class="muted xs">أفضل سعر لدى ${best.name}</span><div class="price">${money(priceOf(o), o.currency)}</div></div>
      ${bookBtn(o, best, 0, 'cta inline')}</div>`;
}
