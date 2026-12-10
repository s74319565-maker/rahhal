// Safe HTML templating: every interpolated value is escaped unless it is a Raw
// produced by html`` itself or by raw() for markup we generate (icons, SVG art).

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function escape(value) {
  return String(value ?? '').replace(/[&<>"'`]/g, (c) => ESC[c]);
}

export class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

/** Mark trusted markup. Never pass data that came from an API or from storage. */
export const raw = (s) => new Raw(String(s));

function flatten(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(flatten).join('');
  return escape(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += flatten(values[i]) + strings[i + 1];
  return new Raw(out);
}

/** Only http(s) URLs may reach href/src. Anything else becomes an inert '#'. */
export function safeUrl(u) {
  try {
    const url = new URL(String(u));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '#';
  } catch {
    return '#';
  }
}

/** Joins class names, skipping falsy entries. */
export const cx = (...xs) => xs.filter(Boolean).join(' ');
