import { html, cx, icon, money, topBar, emptyState, flightCard, cityOf, dateRange } from './common.js';
import { hotelCard } from './hotels.js';
import { S } from '../state.js';
import { CABINS } from '../../shared/query.js';
import { fmtInstant, diffDays, isValidYmd } from '../../shared/time.js';
import { buildHash } from '../core/router.js';
import { isLive, CONFIG } from '../config.js';
import { ERROR_TEXT } from '../data/api.js';

export function savedView() {
  const f = S.savedTab === 'flight';
  const all = S.saved;
  const list = all.filter((x) => x.kind === S.savedTab);
  const nf = all.filter((x) => x.kind === 'flight').length;
  return html`${topBar({ title: 'المحفوظات', back: false })}
    <div class="segl" role="tablist" aria-label="نوع المحفوظات">
      <button role="tab" aria-selected="${f}" class="${cx(f && 'on')}" data-action="savedTab" data-v="flight">رحلات (${nf})</button>
      <button role="tab" aria-selected="${!f}" class="${cx(!f && 'on')}" data-action="savedTab" data-v="hotel">فنادق (${all.length - nf})</button>
    </div>
    <div class="list-pad">${list.length ? list.map((x) => {
      const href = buildHash(x.kind, x.id, x.params);
      const head = x.kind === 'flight'
        ? `${cityOf(x.params.from || x.snapshot.slices?.[0]?.from)} ← ${cityOf(x.params.to || x.snapshot.slices?.[0]?.to)} · ${x.params.date ? dateRange(x.params.date, x.params.ret) : ''}`
        : `${dateRange(x.params.in, x.params.out)}`;
      const start = x.kind === 'flight' ? x.params.date || x.params.legs?.split('~')[0]?.split('.')[2] : x.params.in;
      const expired = isValidYmd(start) && diffDays(S.today, start) < 0;
      if (expired) {
        const again = x.kind === 'flight' ? buildHash('home', null, { mode: 'flights' }) : buildHash('home', null, { mode: 'hotels' });
        return html`<article class="card pad expired"><p class="saved-h"><span class="badge-x">انتهى</span> ${head}</p>
          <p class="muted xs">تاريخ هذه ${x.kind === 'flight' ? 'الرحلة' : 'الإقامة'} مضى، فلا يمكن حجزها. ابحث بتاريخ جديد.</p>
          <div class="btnrow"><a class="btn ghost" href="${again}">ابحث بتاريخ جديد</a><button class="btn ghost" data-action="toggleSave" data-kind="${x.kind}" data-id="${x.id}">إزالة</button></div></article>`;
      }
      return html`<p class="saved-h">${head} · ${x.kind === 'flight' ? 'سعر الشخص' : 'سعر الليلة'} وقت الحفظ ${money(x.price, x.snapshot.currency)}</p>
        ${x.kind === 'flight' ? flightCard(x.snapshot, [], 1, href) : hotelCard(x.snapshot, { nights: isValidYmd(x.params.in) && isValidYmd(x.params.out) ? Math.max(1, diffDays(x.params.in, x.params.out)) : 1 }, href)}`;
    }) : emptyState({ ic: 'heart', title: 'ما حفظت شيء للحين', text: `اضغط على القلب في أي ${f ? 'رحلة' : 'فندق'} لترجع له بسرعة. عند فتحه نجيب السعر الحالي.`, action: html`<a class="btn" href="#/">ابدأ البحث</a>` })}</div>`;
}

function spark(history, currency) {
  const pts = history.map((h) => Number(h.price)).filter(Number.isFinite);
  if (pts.length < 2) return html`<p class="muted xs">نسجّل السعر كل بضع ساعات. يظهر الرسم بعد قراءتين.</p>`;
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const W = 220;
  const H = 44;
  const xy = pts.map((p, i) => [i / (pts.length - 1) * W, H - 4 - (p - lo) / (hi - lo || 1) * (H - 8)]);
  const line = xy.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
  const down = pts[pts.length - 1] <= pts[0];
  const last = xy[xy.length - 1];
  return html`<div class="spark"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${'تغير السعر من ' + money(pts[0], currency) + ' إلى ' + money(pts[pts.length - 1], currency)}">
    <polygon points="0,${H} ${line} ${W},${H}" class="${down ? 'g-fill' : 'b-fill'}"/><polyline points="${line}" class="${down ? 'g-line' : 'b-line'}"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.5" class="${down ? 'g-dot' : 'b-dot'}"/></svg>
    <span class="muted xs">أقل ${money(lo, currency)} · أعلى ${money(hi, currency)}</span></div>`;
}

export function alertsView() {
  const head = topBar({ title: 'تنبيهات الأسعار', back: false });
  const intro = html`<p class="lead">نفحص سعر كل رحلة تراقبها كل 6 ساعات ونسجّله، وتشوف هنا هل نزل أو ارتفع.</p>`;
  if (!isLive()) {
    return html`${head}${intro}<div class="list-pad">${S.localAlerts.length ? S.localAlerts.map((a) => html`<article class="card pad alert">
        <div class="alert-h"><div><b>${cityOf(a.q.from)} ← ${cityOf(a.q.to)}</b><p class="muted xs">${dateRange(a.q.date, a.q.ret)} · ${CABINS[a.q.cabin]}</p></div>
        <button class="iconbtn light" data-action="deleteAlert" data-id="${a.id}" aria-label="حذف التنبيه">${icon('close', 16)}</button></div>
        <p>السعر عند التفعيل: <b>${money(a.price)}</b></p>
        <p class="muted xs">في النسخة التجريبية لا نسجّل تغيّر الأسعار. سجل الأسعار الحقيقي يبدأ بعد ربط الخادم.</p>
        <a class="btn ghost" href="${buildHash('flights', null, a.params)}">اعرض الرحلات</a></article>`)
      : emptyState({ ic: 'bell', title: 'ما عندك تنبيهات', text: 'فعّل «نبّهني إذا نزل السعر» من صفحة نتائج الرحلات.', action: html`<a class="btn" href="#/">ابحث عن رحلة</a>` })}</div>`;
  }
  const A = S.serverAlerts;
  const P = S.push;
  const pushCard = html`<section class="card pad push-card" aria-labelledby="push-h"><h2 class="card-h" id="push-h">${icon('bell', 18)} إشعارات نزول السعر</h2>
    ${P.state === 'on' ? html`<p>مفعّلة على هذا الجهاز. نرسل لك إشعاراً إذا نزل سعر أي رحلة تراقبها 3% أو أكثر.</p><button class="btn ghost" data-action="disablePush" ${P.busy ? 'disabled' : ''}>أوقف الإشعارات</button>`
      : P.state === 'available' ? html`<p class="muted">نفحص الأسعار كل 6 ساعات. فعّل الإشعارات ليصلك تنبيه حتى والتطبيق مقفل.</p><button class="btn" data-action="enablePush" ${P.busy ? 'disabled' : ''}>فعّل الإشعارات</button>`
        : P.state === 'denied' ? html`<p class="muted">الإشعارات مرفوضة في إعدادات المتصفح لهذا الموقع. فعّلها من إعدادات المتصفح ثم ارجع هنا. إلى ذلك الحين تشوف التغيّرات في هذه الصفحة.</p>`
          : P.state === 'unsupported' ? html`<p class="muted">متصفحك لا يدعم الإشعارات. على iPhone أضف سَيرو إلى الشاشة الرئيسية أولاً. إلى ذلك الحين تشوف التغيّرات في هذه الصفحة.</p>`
            : P.state === 'off-server' ? html`<p class="muted">الإشعارات غير مفعّلة في الخادم حالياً. تشوف تغيّرات الأسعار في هذه الصفحة.</p>`
              : html`<p class="muted">جاري التحقق من الإشعارات…</p>`}
  </section>`;
  if (A.status === 'loading' || A.status === 'idle') return html`${head}${intro}${pushCard}<div class="list-pad"><div class="skel"></div></div>`;
  if (A.status === 'error') return html`${head}${emptyState({ ic: 'warn', title: 'ما قدرنا نجيب التنبيهات', text: ERROR_TEXT[A.error?.code] || ERROR_TEXT.http, action: html`<button class="btn" data-action="loadAlerts">حاول مرة ثانية</button>` })}`;
  return html`${head}${intro}${pushCard}<div class="list-pad">${A.list.length ? A.list.map((a) => {
    const h = Array.isArray(a.history) ? a.history : [];
    const first = h.length ? h[0].price : a.last_price;
    const cur = a.last_price;
    const pct = first && cur ? Math.round((cur - first) / first * 100) : 0;
    const params = { trip: a.ret ? 'rt' : 'ow', from: a.from, to: a.to, date: a.date, ret: a.ret || '', adt: 1, cabin: a.cabin };
    return html`<article class="card pad alert" data-key="${a.id}">
      <div class="alert-h"><div><b>${cityOf(a.from)} ← ${cityOf(a.to)}</b><p class="muted xs">${dateRange(a.date, a.ret)} · ${CABINS[a.cabin] || ''}</p></div>
      <button class="iconbtn light" data-action="deleteAlert" data-id="${a.id}" aria-label="حذف التنبيه">${icon('close', 16)}</button></div>
      <div class="alert-p"><div class="price">${cur ? money(cur, a.currency) : '—'}</div>${pct ? html`<span class="${cx('trend', pct < 0 ? 'down' : 'up')}">${pct > 0 ? '+' : ''}${pct}%</span>` : ''}
        <span class="muted xs">${a.checked ? 'آخر فحص ' + fmtInstant(a.checked) : 'بانتظار أول فحص'}</span></div>
      ${spark(h, a.currency)}
      <a class="btn ghost" href="${buildHash('flights', null, params)}">اعرض الرحلات</a></article>`;
  }) : emptyState({ ic: 'bell', title: 'ما عندك تنبيهات', text: 'فعّل «نبّهني إذا نزل السعر» من صفحة نتائج الرحلات.', action: html`<a class="btn" href="#/">ابحث عن رحلة</a>` })}</div>`;
}

export function settingsView() {
  const t = S.settings.theme;
  const hl = S.health;
  const status = !isLive() ? 'بيانات تجريبية (الخادم غير مربوط)'
    : !hl ? 'جاري الفحص…' : hl.down ? 'الخادم لا يستجيب حالياً'
      : `متصل · الطيران: ${hl.flights.length ? hl.flights.join('، ') : 'لا يوجد مزوّد'} · الفنادق: ${hl.hotels.length ? hl.hotels.join('، ') : 'لا يوجد مزوّد'}`;
  return html`${topBar({ title: 'الإعدادات', back: false })}
    <div class="detail">
      <section class="card pad"><h2 class="card-h">المظهر</h2>
        <div class="segl" role="radiogroup" aria-label="المظهر">${[['system', 'حسب الجهاز'], ['light', 'فاتح'], ['dark', 'داكن']].map(([k, l]) =>
          html`<button role="radio" aria-checked="${t === k}" class="${cx(t === k && 'on')}" data-action="setTheme" data-v="${k}">${l}</button>`)}</div></section>
      <section class="card pad"><h2 class="card-h">عرض الأسعار</h2>
        <div class="segl" role="radiogroup" aria-label="عرض الأسعار">${[['per', 'للشخص'], ['total', 'إجمالي المسافرين']].map(([k, l]) =>
          html`<button role="radio" aria-checked="${S.settings.priceMode === k}" class="${cx(S.settings.priceMode === k && 'on')}" data-action="setPriceMode" data-v="${k}">${l}</button>`)}</div>
        <p class="muted xs">العملة: ريال سعودي. بعض المزودين يرجعون عملة أخرى وتظهر برمزها.</p></section>
      <section class="card pad"><h2 class="card-h">مصدر البيانات</h2><p>${status}</p>${isLive() ? html`<p class="muted xs">${CONFIG.apiBase}</p>` : ''}</section>
      <section class="card pad"><h2 class="card-h">خصوصيتك</h2>
        <p class="muted">نحفظ محفوظاتك وعمليات بحثك على جهازك فقط. التنبيهات تُحفظ في الخادم برقم عشوائي لجهازك، بلا اسم أو بريد.</p>
        <div class="btnrow"><a class="btn ghost" href="privacy.html">سياسة الخصوصية والشروط</a>
        <button class="btn danger" data-action="wipeData">احذف بياناتي</button></div></section>
      ${CONFIG.contactEmail || CONFIG.contactPhone ? html`<section class="card pad" aria-labelledby="contact-h"><h2 class="card-h" id="contact-h">تواصل معنا</h2>
        <p class="muted">لأي سؤال عن سَيرو أو بياناتك. أسئلة الحجز والإلغاء والاسترداد يجيب عليها موقع الحجز الذي حجزت منه.</p>
        <div class="btnrow">${CONFIG.contactEmail ? html`<a class="btn ghost" href="${'mailto:' + CONFIG.contactEmail}">${icon('mail', 16)} <bdi dir="ltr">${CONFIG.contactEmail}</bdi></a>` : ''}${CONFIG.contactPhone ? html`<a class="btn ghost" href="${'tel:' + CONFIG.contactPhone.replace(/\s/g, '')}"><bdi dir="ltr">${CONFIG.contactPhone}</bdi></a>` : ''}</div>
        ${CONFIG.company ? html`<p class="muted xs">${CONFIG.company}${CONFIG.companyReg ? ' · ' + CONFIG.companyReg : ''}</p>` : ''}</section>` : ''}
      <section class="card pad"><h2 class="card-h">عن سَيرو</h2>
        <p class="muted">سَيرو يقارن أسعار الطيران والفنادق ويحوّلك لموقع الحجز. لا نبيع التذاكر ولا نستلم أي دفعة، وقد نحصل على عمولة من موقع الحجز دون أي تكلفة إضافية عليك.</p>
        <p class="muted xs">الإصدار ${CONFIG.version}</p></section>
    </div>`;
}
