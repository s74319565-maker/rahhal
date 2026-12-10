// D1 access. Every query is parameterized; nothing user-supplied is ever
// concatenated into SQL.

export const hasDb = (env) => Boolean(env.DB && typeof env.DB.prepare === 'function');

/** Logs a click once per signed token. Returns true when this is the token's first click. */
export async function logClick(env, c) {
  if (!hasDb(env)) return false;
  const r = await env.DB.prepare('INSERT OR IGNORE INTO clicks (id, ts, provider, seller, kind, amount, currency, route, token_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(c.id, c.ts, c.provider, c.seller, c.kind, c.amount, c.currency, c.route, c.tokenHash).run();
  return Boolean(r.meta && r.meta.changes);
}

/** Aggregate daily counter (no personal data). */
export async function bump(env, kind, now = Date.now()) {
  if (!hasDb(env)) return;
  const day = new Date(now).toISOString().slice(0, 10);
  await env.DB.prepare('INSERT INTO events_daily (day, kind, n) VALUES (?, ?, 1) ON CONFLICT(day, kind) DO UPDATE SET n = n + 1').bind(day, kind).run();
}

export async function logAdmin(env, ok, now = Date.now()) {
  if (!hasDb(env)) return;
  await env.DB.prepare('INSERT INTO admin_log (ts, ok) VALUES (?, ?)').bind(now, ok ? 1 : 0).run();
}

export async function savePush(env, device, s, now = Date.now()) {
  await env.DB.prepare('INSERT INTO push_subs (device, endpoint, p256dh, auth, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT(device) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, created = excluded.created')
    .bind(device, s.endpoint, s.p256dh, s.auth, now).run();
}
export async function getPush(env, device) {
  return env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE device = ?').bind(device).first();
}
export async function deletePush(env, device) {
  const r = await env.DB.prepare('DELETE FROM push_subs WHERE device = ?').bind(device).run();
  return r.meta ? r.meta.changes : 0;
}

/** Deletes every alert, its price history and the push subscription of one device. */
export async function deleteDevice(env, device) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM price_history WHERE alert_id IN (SELECT id FROM alerts WHERE device = ?)').bind(device),
    env.DB.prepare('DELETE FROM alerts WHERE device = ?').bind(device),
    env.DB.prepare('DELETE FROM push_subs WHERE device = ?').bind(device),
  ]);
}

export async function listAlerts(env, device) {
  const { results } = await env.DB.prepare(
    'SELECT id, origin AS "from", destination AS "to", depart AS date, ret, cabin, created, last_price, currency, checked FROM alerts WHERE device = ? AND active = 1 ORDER BY created DESC LIMIT 20',
  ).bind(device).all();
  const ids = results.map((r) => r.id);
  const hist = {};
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    const h = await env.DB.prepare(`SELECT alert_id, ts, price FROM price_history WHERE alert_id IN (${marks}) ORDER BY ts`).bind(...ids).all();
    for (const row of h.results) (hist[row.alert_id] ||= []).push({ ts: row.ts, price: row.price });
  }
  return results.map((r) => ({ ...r, history: (hist[r.id] || []).slice(-60) }));
}

export async function countAlerts(env, device) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM alerts WHERE device = ? AND active = 1').bind(device).first();
  return r ? r.n : 0;
}

/**
 * Inserts an alert only while the device has fewer than `max` active alerts, in ONE statement,
 * so concurrent requests cannot exceed the cap (ISS-026). Returns false when the cap is reached.
 */
export async function insertAlert(env, a, max = 20) {
  const r = await env.DB.prepare('INSERT INTO alerts (id, device, origin, destination, depart, ret, cabin, created, last_price, currency, active) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1 WHERE (SELECT COUNT(*) FROM alerts WHERE device = ? AND active = 1) < ?')
    .bind(a.id, a.device, a.from, a.to, a.date, a.ret, a.cabin, a.created, a.price, a.currency, a.device, max).run();
  if (!r.meta || !r.meta.changes) return false;
  if (a.price != null) {
    await env.DB.prepare('INSERT INTO price_history (alert_id, ts, price) VALUES (?, ?, ?)').bind(a.id, a.created, a.price).run();
  }
  return true;
}

export async function deleteAlert(env, device, id) {
  const r = await env.DB.prepare('DELETE FROM alerts WHERE id = ? AND device = ?').bind(id, device).run();
  await env.DB.prepare('DELETE FROM price_history WHERE alert_id = ? AND NOT EXISTS (SELECT 1 FROM alerts WHERE id = ?)').bind(id, id).run();
  return r.meta ? r.meta.changes : 0;
}

export async function dueAlerts(env, today, limit = 60) {
  const { results } = await env.DB.prepare(
    'SELECT id, device, origin AS "from", destination AS "to", depart AS date, ret, cabin, last_price, currency FROM alerts WHERE active = 1 AND depart >= ? ORDER BY COALESCE(checked, 0) ASC LIMIT ?',
  ).bind(today, limit).all();
  return results;
}

export async function recordPrice(env, id, ts, price, currency) {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO price_history (alert_id, ts, price) VALUES (?, ?, ?)').bind(id, ts, price),
    env.DB.prepare('UPDATE alerts SET last_price = ?, currency = ?, checked = ? WHERE id = ?').bind(price, currency, ts, id),
  ]);
}

export async function markChecked(env, id, ts) {
  await env.DB.prepare('UPDATE alerts SET checked = ? WHERE id = ?').bind(ts, id).run();
}

export async function housekeeping(env, today, now) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM price_history WHERE alert_id IN (SELECT id FROM alerts WHERE depart < ?)').bind(today),
    env.DB.prepare('DELETE FROM alerts WHERE depart < ?').bind(today),
    env.DB.prepare('DELETE FROM clicks WHERE ts < ?').bind(now - 180 * 864e5),
    env.DB.prepare('DELETE FROM push_subs WHERE device NOT IN (SELECT device FROM alerts WHERE active = 1) AND created < ?').bind(now - 30 * 864e5),
    env.DB.prepare('DELETE FROM admin_log WHERE ts < ?').bind(now - 365 * 864e5),
    env.DB.prepare('DELETE FROM events_daily WHERE day < ?').bind(new Date(now - 400 * 864e5).toISOString().slice(0, 10)),
  ]);
}

export async function stats(env, sinceTs) {
  const byDay = await env.DB.prepare(
    "SELECT strftime('%Y-%m-%d', ts / 1000, 'unixepoch') AS day, COUNT(*) AS clicks FROM clicks WHERE ts >= ? GROUP BY day ORDER BY day DESC",
  ).bind(sinceTs).all();
  const bySeller = await env.DB.prepare('SELECT seller, COUNT(*) AS clicks FROM clicks WHERE ts >= ? GROUP BY seller ORDER BY clicks DESC LIMIT 20').bind(sinceTs).all();
  const byKind = await env.DB.prepare('SELECT kind, COUNT(*) AS clicks, COALESCE(SUM(amount), 0) AS value FROM clicks WHERE ts >= ? GROUP BY kind').bind(sinceTs).all();
  const alerts = await env.DB.prepare('SELECT COUNT(*) AS n FROM alerts WHERE active = 1').first();
  const day = new Date(sinceTs).toISOString().slice(0, 10);
  const funnel = await env.DB.prepare('SELECT kind, SUM(n) AS n FROM events_daily WHERE day >= ? GROUP BY kind').bind(day).all();
  const push = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subs').first();
  const adminFails = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_log WHERE ok = 0 AND ts >= ?').bind(sinceTs).first();
  return { byDay: byDay.results, bySeller: bySeller.results, byKind: byKind.results, alerts: alerts ? alerts.n : 0,
    funnel: Object.fromEntries(funnel.results.map((r) => [r.kind, r.n])), pushSubscribers: push ? push.n : 0, adminFailedLogins: adminFails ? adminFails.n : 0 };
}
