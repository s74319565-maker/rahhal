// Owner dashboard. The token is kept for this tab only (sessionStorage) and sent
// as a bearer header; the worker compares it in constant time.
import { CONFIG } from './config.js';
import { html } from './core/html.js';
import { money } from './core/format.js';

const $ = (s) => document.querySelector(s);
const KEY = 'rahhal-admin-token';

function bar(label, n, max) {
  return html`<div class="pbar"><span>${label}</span><span class="trk"><i style="width:${max ? Math.round(n / max * 100) : 0}%"></i></span><b>${n}</b></div>`;
}

async function load(token) {
  $('#err').textContent = '';
  if (!CONFIG.apiBase) { $('#err').textContent = 'الخادم غير مربوط بعد (API_BASE فارغ).'; return; }
  let res;
  try {
    res = await fetch(CONFIG.apiBase + '/admin/stats?days=30', { headers: { authorization: 'Bearer ' + token }, credentials: 'omit' });
  } catch {
    $('#err').textContent = 'تعذّر الوصول إلى الخادم.';
    return;
  }
  if (res.status === 401) { sessionStorage.removeItem(KEY); $('#err').textContent = 'الرمز غير صحيح.'; return; }
  if (!res.ok) { $('#err').textContent = 'خطأ من الخادم (' + res.status + ').'; return; }
  sessionStorage.setItem(KEY, token);
  const d = await res.json();
  const maxDay = Math.max(1, ...d.byDay.map((x) => x.clicks));
  const maxSeller = Math.max(1, ...d.bySeller.map((x) => x.clicks));
  $('#out').innerHTML = String(html`
    <section class="card pad"><h2 class="card-h">آخر ${d.days} يوماً</h2>
      <div class="kp"><div><small>تحويلات للشركاء</small><b>${d.totals.clicks}</b></div>
      <div><small>قيمة العروض المحوّلة</small><b>${money(d.totals.value)}</b></div>
      <div><small>عمولة تقديرية</small><b>${money(d.totals.estimate)}</b></div></div>
      <p class="muted xs">التقدير: نسبة تحويل ${(d.assumptions.conversion * 100).toFixed(1)}٪، عمولة طيران ${(d.assumptions.flight * 100).toFixed(2)}٪ وفنادق ${(d.assumptions.hotel * 100).toFixed(2)}٪. الأرقام الفعلية في تقارير الشركاء، طابقها برقم النقرة (SubID).</p></section>
    <section class="card pad"><h2 class="card-h">حسب اليوم</h2>${d.byDay.map((x) => bar(x.day, x.clicks, maxDay))}</section>
    <section class="card pad"><h2 class="card-h">حسب موقع الحجز</h2>${d.bySeller.map((x) => bar(x.seller, x.clicks, maxSeller))}</section>
    <section class="card pad"><h2 class="card-h">التنبيهات النشطة</h2><p class="price">${d.alerts}</p></section>`);
}

$('#login').addEventListener('submit', (e) => {
  e.preventDefault();
  load($('#token').value.trim());
});
const saved = sessionStorage.getItem(KEY);
if (saved) load(saved);
