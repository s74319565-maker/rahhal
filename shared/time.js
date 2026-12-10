// Calendar dates are plain 'YYYY-MM-DD' strings. Instants are ISO strings in UTC.
// Every displayed clock time is formatted in the airport's own time zone.

const pad = (n) => String(n).padStart(2, '0');
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayYmd(now = new Date()) {
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
}

export function isValidYmd(s) {
  if (!DATE_RE.test(String(s))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

const toUtcNoon = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12);
};

export function addDays(s, n) {
  const t = new Date(toUtcNoon(s) + n * 864e5);
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}

export const diffDays = (a, b) => Math.round((toUtcNoon(b) - toUtcNoon(a)) / 864e5);

export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1);
}

export function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export const weekday = (s) => new Date(toUtcNoon(s)).getUTCDay();

const dtfCache = new Map();
function dtf(locale, opts) {
  const k = locale + JSON.stringify(opts);
  if (!dtfCache.has(k)) dtfCache.set(k, new Intl.DateTimeFormat(locale, opts));
  return dtfCache.get(k);
}

/** Minutes the zone is ahead of UTC at a given instant. */
export function tzOffsetMin(tz, utcMs) {
  const parts = dtf('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
  return Math.round((asUtc - utcMs) / 6e4);
}

/** Wall-clock time in a zone ('YYYY-MM-DD' + minutes after midnight) -> UTC ms. */
export function zonedToUtc(ymd, minutes, tz) {
  const [y, m, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d) + minutes * 6e4;
  const off = tzOffsetMin(tz, guess);
  let utc = guess - off * 6e4;
  const off2 = tzOffsetMin(tz, utc);
  if (off2 !== off) utc = guess - off2 * 6e4;
  return utc;
}

/** 'YYYY-MM-DDTHH:MM[:SS]' wall clock in tz -> ISO UTC string. */
export function localIsoToUtc(local, tz) {
  const [date, time = '00:00'] = String(local).split('T');
  const [h, mi] = time.split(':').map(Number);
  return new Date(zonedToUtc(date, h * 60 + mi, tz)).toISOString();
}

export function localYmd(iso, tz) {
  return dtf('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

export function clock(iso, tz) {
  return dtf('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

export function localHour(iso, tz) {
  return Number(clock(iso, tz).slice(0, 2));
}

/** Calendar days between departure and arrival, each read in its own zone. */
export function dayShift(depIso, depTz, arrIso, arrTz) {
  return diffDays(localYmd(depIso, depTz), localYmd(arrIso, arrTz));
}

export const minutesBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 6e4);

/** ISO-8601 duration like PT2H35M or P1DT1H -> minutes. */
export function parseIsoDuration(s) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(String(s || ''));
  if (!m) return null;
  return (Number(m[1] || 0) * 24 + Number(m[2] || 0)) * 60 + Number(m[3] || 0);
}

const AR = 'ar-u-nu-latn';
export function fmtDate(ymd, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return dtf(AR, { ...opts, timeZone: 'UTC', calendar: 'gregory' }).format(new Date(toUtcNoon(ymd)));
}
export function fmtMonth(ym) {
  return dtf(AR, { month: 'long', year: 'numeric', timeZone: 'UTC', calendar: 'gregory' })
    .format(new Date(toUtcNoon(ym + '-01')));
}
export function fmtInstant(ms) {
  return dtf(AR, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', calendar: 'gregory' }).format(new Date(ms));
}
