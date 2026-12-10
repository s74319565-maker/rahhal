// Operations helpers: structured logs, a per-isolate circuit breaker, request coalescing,
// and a per-isolate fallback rate limiter.

/** One JSON line per event, so Workers Logs / Logpush can filter by level, event and request id. */
export function log(level, event, fields = {}) {
  const line = JSON.stringify({ level, event, ts: new Date().toISOString(), ...fields });
  if (level === 'error') console.error(line); else if (level === 'warn') console.warn(line); else console.log(line);
}

/**
 * Circuit breaker per supplier and isolate: after `threshold` consecutive failures the supplier is
 * skipped for `coolMs`, then one trial request is let through (half-open).
 */
const circuits = new Map();
export function circuit(name, { threshold = 3, coolMs = 30000 } = {}) {
  const c = circuits.get(name) || { fails: 0, openUntil: 0 };
  circuits.set(name, c);
  return {
    get open() { return c.openUntil > Date.now(); },
    success() { c.fails = 0; c.openUntil = 0; },
    failure() { c.fails += 1; if (c.fails >= threshold) { c.openUntil = Date.now() + coolMs; log('warn', 'circuit_open', { supplier: name, coolMs }); } },
  };
}
export const resetCircuits = () => circuits.clear();

/** Identical concurrent requests in one isolate share one supplier call. */
const inflight = new Map();
export function coalesce(key, run) {
  if (inflight.has(key)) return inflight.get(key);
  const p = Promise.resolve().then(run).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Fallback limiter used only when the platform limiter is missing or failing. */
const windows = new Map();
export function localLimit(key, limit, periodMs = 60000, now = Date.now()) {
  const w = windows.get(key);
  if (!w || now - w.start >= periodMs) { windows.set(key, { start: now, n: 1 }); return true; }
  w.n += 1;
  if (windows.size > 5000) windows.clear();
  return w.n <= limit;
}
export const resetLocalLimits = () => windows.clear();

/** Thrown by a supplier adapter when the supplier answered 429. */
export class SupplierLimited extends Error {
  constructor(name, retryAfter) { super(name + ' rate limited'); this.retryAfter = retryAfter; }
}
