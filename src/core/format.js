// Display helpers: money, durations and Arabic number agreement.

const SYMBOLS = { SAR: 'ر.س', AED: 'د.إ', QAR: 'ر.ق', KWD: 'د.ك', BHD: 'د.ب', OMR: 'ر.ع', EGP: 'ج.م', USD: '$', EUR: '€', GBP: '£' };

export function money(amount, currency = 'SAR') {
  if (!Number.isFinite(Number(amount))) return '—';
  const n = Math.round(Number(amount)).toLocaleString('en-US');
  const c = String(currency || '').toUpperCase();
  return n + ' ' + (SYMBOLS[c] || c);
}

export function dur(min) {
  if (!Number.isFinite(min) || min < 0) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h + 'س' + (m ? ' ' + m + 'د' : '');
}

/** Arabic noun forms for 1, 2, 3–10 and 11+. */
function agree(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return n + ' ' + few;
  return n + ' ' + many;
}

export const plural = {
  pax: (n) => agree(n, 'مسافر واحد', 'مسافران', 'مسافرين', 'مسافراً'),
  nights: (n) => agree(n, 'ليلة واحدة', 'ليلتان', 'ليالٍ', 'ليلة'),
  rooms: (n) => agree(n, 'غرفة', 'غرفتان', 'غرف', 'غرفة'),
  guests: (n) => agree(n, 'ضيف', 'ضيفان', 'ضيوف', 'ضيفاً'),
  results: (n, w1, w2, wFew, wMany) => agree(n, w1, w2, wFew, wMany),
  /** "for N nights" with the preposition attached: لليلة واحدة، لليلتين، لـ3 ليالٍ، لـ11 ليلة. */
  forNights: (n) => (n === 1 ? 'لليلة واحدة' : n === 2 ? 'لليلتين' : 'لـ' + agree(n, '', '', 'ليالٍ', 'ليلة')),
  stops: (n) => (n === 0 ? 'مباشرة' : n === 1 ? 'توقف واحد' : n === 2 ? 'توقفان' : n + ' توقفات'),
};

export function scoreLabel(s) {
  if (s >= 9) return 'استثنائي';
  if (s >= 8.5) return 'ممتاز';
  if (s >= 8) return 'رائع جداً';
  if (s >= 7) return 'جيد جداً';
  if (s >= 6) return 'جيد';
  return 'مقبول';
}
