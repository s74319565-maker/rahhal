-- Click-outs to partners. No IP address or personal data is stored.
CREATE TABLE IF NOT EXISTS clicks (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  provider TEXT,
  seller TEXT,
  kind TEXT,
  amount REAL,
  currency TEXT,
  route TEXT
);
CREATE INDEX IF NOT EXISTS idx_clicks_ts ON clicks (ts);

-- Price alerts, owned by an anonymous random device id.
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  depart TEXT NOT NULL,
  ret TEXT,
  cabin TEXT NOT NULL,
  created INTEGER NOT NULL,
  last_price REAL,
  currency TEXT,
  checked INTEGER,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_alerts_device ON alerts (device);
CREATE INDEX IF NOT EXISTS idx_alerts_due ON alerts (active, depart, checked);

CREATE TABLE IF NOT EXISTS price_history (
  alert_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  price REAL NOT NULL,
  PRIMARY KEY (alert_id, ts)
);
