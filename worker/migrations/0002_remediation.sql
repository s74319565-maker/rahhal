-- Post-audit remediation (2026-12). Additive only: no existing data is changed.

-- ISS-007: one Web Push subscription per anonymous device (endpoint host is allowlisted in code).
CREATE TABLE IF NOT EXISTS push_subs (
  device TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created INTEGER NOT NULL
);

-- ISS-025: one logged click per signed token (replays still redirect, but are not counted twice).
ALTER TABLE clicks ADD COLUMN token_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_clicks_token ON clicks (token_hash);

-- ISS-020: aggregate funnel counters per day. No user, device or IP data.
CREATE TABLE IF NOT EXISTS events_daily (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
);

-- ISS-038: admin access audit (time and outcome only).
CREATE TABLE IF NOT EXISTS admin_log (
  ts INTEGER NOT NULL,
  ok INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_log_ts ON admin_log (ts);
