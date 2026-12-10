// D1 access. Every query is parameterized; nothing user-supplied is ever
// concatenated into SQL.

export const hasDb = (env) => Boolean(env.DB && typeof env.DB.prepare === 'function');

export async function logClick(env, c) {
  if (!hasDb(env)) return;
  await env.DB.prepare('INSERT INTO clicks (id, ts, provider, seller, kind, amount, currency, route) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(c.id, c.ts, c.provider, c.seller, c.kind, c.amount, c.currency, c.route).run();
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

export async function insertAlert(env, a) {
  await env.DB.prepare('INSERT INTO alerts (id, device, origin, destination, depart, ret, cabin, created, last_price, currency, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)')
    .bind(a.id, a.device, a.from, a.to, a.date, a.ret, a.cabin, a.created, a.price, a.currency).run();
  if (a.price != null) {
    await env.DB.prepare('INSERT INTO price_history (alert_id, ts, price) VALUES (?, ?, ?)').bind(a.id, a.created, a.price).run();
  }
}

export async function deleteAlert(env, device, id) {
  const r = await env.DB.prepare('DELETE FROM alerts WHERE id = ? AND device = ?').bind(id, device).run();
  await env.DB.prepare('DELETE FROM price_history WHERE alert_id = ? AND NOT EXISTS (SELECT 1 FROM alerts WHERE id = ?)').bind(id, id).run();
  return r.meta ? r.meta.changes : 0;
}

export async function dueAlerts(env, today, limit = 60) {
  const { results } = await env.DB.prepare(
    'SELECT id, origin AS "from", destination AS "to", depart AS date, ret, cabin FROM alerts WHERE active = 1 AND depart >= ? ORDER BY COALESCE(checked, 0) ASC LIMIT ?',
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
  ]);
}

export async function stats(env, sinceTs) {
  const byDay = await env.DB.prepare(
    "SELECT strftime('%Y-%m-%d', ts / 1000, 'unixepoch') AS day, COUNT(*) AS clicks FROM clicks WHERE ts >= ? GROUP BY day ORDER BY day DESC",
  ).bind(sinceTs).all();
  const bySeller = await env.DB.prepare('SELECT seller, COUNT(*) AS clicks FROM clicks WHERE ts >= ? GROUP BY seller ORDER BY clicks DESC LIMIT 20').bind(sinceTs).all();
  const byKind = await env.DB.prepare('SELECT kind, COUNT(*) AS clicks, COALESCE(SUM(amount), 0) AS value FROM clicks WHERE ts >= ? GROUP BY kind').bind(sinceTs).all();
  const alerts = await env.DB.prepare('SELECT COUNT(*) AS n FROM alerts WHERE active = 1').first();
  return { byDay: byDay.results, bySeller: bySeller.results, byKind: byKind.results, alerts: alerts ? alerts.n : 0 };
}
