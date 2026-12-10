// Local persistence with a version prefix and a validator per key: corrupted or
// tampered data is ignored instead of crashing the app.

const PREFIX = 'rahhal:v2:';

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    const k = PREFIX + '__probe';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    const mem = new Map();
    return {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
      key: (i) => [...mem.keys()][i] ?? null,
      get length() { return mem.size; },
    };
  }
}

export function createStore(storage = safeStorage()) {
  return {
    get(key, validate, fallback) {
      try {
        const raw = storage.getItem(PREFIX + key);
        if (raw == null) return fallback;
        const v = JSON.parse(raw);
        return validate(v) ? v : fallback;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        storage.setItem(PREFIX + key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      try { storage.removeItem(PREFIX + key); } catch { /* storage unavailable */ }
    },
    /** Drops data written by version 1 (keys 'rahhal-*'), which held demo-only records. */
    migrate() {
      try {
        const old = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith('rahhal-')) old.push(k);
        }
        old.forEach((k) => storage.removeItem(k));
      } catch { /* nothing to migrate */ }
    },
  };
}

/* ---- validators ---- */
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v, max = 200) => typeof v === 'string' && v.length <= max;

export const valid = {
  settings: (v) => isObj(v) && ['system', 'light', 'dark'].includes(v.theme) && ['per', 'total'].includes(v.priceMode ?? 'per'),
  device: (v) => isStr(v, 64) && /^[a-f0-9-]{36}$/.test(v),
  lastFlight: (v) => isObj(v) && isStr(v.trip, 3),
  lastHotel: (v) => isObj(v) && isStr(v.city, 3),
  recent: (v) => Array.isArray(v) && v.length <= 10 && v.every((x) => isObj(x) && ['f', 'h'].includes(x.mode) && isObj(x.params)),
  saved: (v) => Array.isArray(v) && v.length <= 100 && v.every((x) =>
    isObj(x) && ['flight', 'hotel'].includes(x.kind) && isStr(x.id, 160) && isObj(x.params) && isObj(x.snapshot) && Number.isFinite(x.savedAt)),
  localAlerts: (v) => Array.isArray(v) && v.length <= 20 && v.every((x) => isObj(x) && isStr(x.id, 64) && isObj(x.q) && Number.isFinite(x.price)),
};
