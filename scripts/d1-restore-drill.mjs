#!/usr/bin/env node
// Restore drill for the D1 schema (ISS-010): builds a database from the migrations, fills it,
// exports it to SQL (same shape as `wrangler d1 export`: schema + INSERTs), restores the dump into a
// fresh database and verifies every table's row count and content checksum.
//   node scripts/d1-restore-drill.mjs [dump.sql]     (with a path: restore and verify a real export)
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const MIG = join(dirname(fileURLToPath(import.meta.url)), '../worker/migrations');
const tables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all().map((r) => r.name);
const fingerprint = (db) => Object.fromEntries(tables(db).map((t) => {
  const rows = db.prepare(`SELECT * FROM "${t}" ORDER BY 1, 2`).all();
  return [t, { rows: rows.length, sha: createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 16) }];
}));
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
export function dump(db) {
  const out = [];
  for (const r of db.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name").all()) out.push(r.sql + ';');
  for (const t of tables(db)) for (const row of db.prepare(`SELECT * FROM "${t}"`).all()) out.push(`INSERT INTO "${t}" (${Object.keys(row).map((k) => `"${k}"`).join(',')}) VALUES (${Object.values(row).map(q).join(',')});`);
  return out.join('\n');
}

export function drill(sqlDump) {
  let src;
  if (!sqlDump) {
    src = new DatabaseSync(':memory:');
    for (const f of readdirSync(MIG).filter((x) => x.endsWith('.sql')).sort()) src.exec(readFileSync(join(MIG, f), 'utf8'));
    const now = Date.now();
    for (let i = 0; i < 200; i++) {
      src.prepare('INSERT INTO clicks (id, ts, provider, seller, kind, amount, currency, route, token_hash) VALUES (?,?,?,?,?,?,?,?,?)').run('c' + i, now - i * 1000, 'tp', "O'Brien Travel", i % 2 ? 'hotel' : 'flight', 100 + i, 'SAR', 'RUH-DXB', 'h' + i);
      src.prepare('INSERT INTO alerts (id, device, origin, destination, depart, ret, cabin, created, last_price, currency, active) VALUES (?,?,?,?,?,?,?,?,?,?,1)').run('a' + i, 'd' + (i % 7), 'RUH', 'DXB', '2027-01-10', null, 'eco', now, 500 + i, 'SAR');
      src.prepare('INSERT INTO price_history (alert_id, ts, price) VALUES (?,?,?)').run('a' + i, now, 500 + i);
    }
    src.prepare("INSERT INTO events_daily (day, kind, n) VALUES ('2026-12-10', 'search_flight', 42)").run();
    sqlDump = dump(src);
  }
  const restored = new DatabaseSync(':memory:');
  restored.exec(sqlDump);
  const a = src ? fingerprint(src) : null; const b = fingerprint(restored);
  return { ok: !a || JSON.stringify(a) === JSON.stringify(b), source: a, restored: b, bytes: sqlDump.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = drill(process.argv[2] ? readFileSync(process.argv[2], 'utf8') : undefined);
  console.log(JSON.stringify(r, null, 1));
  process.exit(r.ok ? 0 : 1);
}
