// Display names for common carriers. Live data supplies codes; names fill in.
export const AIRLINE_NAMES = {
  SV: 'الخطوط السعودية', XY: 'طيران ناس', F3: 'طيران أديل', RV: 'طيران الرياض', EK: 'طيران الإمارات',
  QR: 'الخطوط القطرية', EY: 'الاتحاد للطيران', GF: 'طيران الخليج', KU: 'الخطوط الكويتية',
  WY: 'الطيران العُماني', OV: 'طيران السلام', MS: 'مصر للطيران', RJ: 'الملكية الأردنية',
  ME: 'طيران الشرق الأوسط', TK: 'الخطوط التركية', PC: 'طيران بيغاسوس', FZ: 'فلاي دبي',
  G9: 'العربية للطيران', J9: 'طيران الجزيرة', BA: 'الخطوط البريطانية', AF: 'الخطوط الفرنسية',
  LH: 'لوفتهانزا', LX: 'السويسرية', OS: 'النمساوية', KL: 'كيه إل إم', AZ: 'إيتا إيرويز',
  IB: 'أيبيريا', MH: 'الخطوط الماليزية', TG: 'الخطوط التايلاندية', SQ: 'الخطوط السنغافورية',
  GA: 'الخطوط الإندونيسية', UL: 'السريلانكية', '6E': 'إنديغو', AI: 'طيران الهند', PK: 'الباكستانية',
  BG: 'بيمان', ET: 'الإثيوبية', KQ: 'الكينية', AT: 'الملكية المغربية', TU: 'الخطوط التونسية',
  J2: 'أزال', A9: 'جورجيان إيرويز', KE: 'الكورية', NH: 'إيه إن إيه', JL: 'الخطوط اليابانية',
  AA: 'أمريكان', UA: 'يونايتد', DL: 'دلتا', ZZ: 'دافل إيرويز (اختبار)',
};

export const airlineName = (code, fallback) => AIRLINE_NAMES[code] || fallback || code;

/** Stable brand-ish color per code for the badge; not an airline's real livery. */
export function airlineColor(code) {
  let h = 0;
  for (const ch of String(code)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 36%)`;
}
