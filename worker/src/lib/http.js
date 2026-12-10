// Responses, CORS and request guards for the API worker.
import { localLimit, log } from './ops.js';

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

export function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
}

export function corsHeaders(req, env) {
  const origin = req.headers.get('origin');
  const list = allowedOrigins(env);
  if (!origin || !list.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
    'access-control-max-age': '600',
    vary: 'origin',
  };
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extra },
  });
}

export const fail = (error, status, message = '') => json({ error, message }, status);

export class HttpError extends Error {
  constructor(code, status, message = '') {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}

export async function readJson(req, maxBytes = 4096) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new HttpError('invalid_query', 413, 'body too large');
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError('invalid_query', 413, 'body too large');
  try { return JSON.parse(text); } catch { throw new HttpError('invalid_query', 400, 'invalid json'); }
}

/** Constant-time string comparison for secrets. */
export function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

export const clientIp = (req) => req.headers.get('cf-connecting-ip') || 'unknown';

/**
 * Per-IP rate limit through a Workers rate-limiting binding. If the binding is missing or
 * throws, a per-isolate limiter with the same budget takes over: the API is never left unlimited.
 */
export const READ_LIMIT = 300; // per IP per minute; must match the RL binding in wrangler.toml
export async function rateLimit(env, key, binding = 'RL', limit = READ_LIMIT) {
  const rl = env[binding];
  if (!rl || typeof rl.limit !== 'function') {
    if (!rateLimit.warned) { rateLimit.warned = true; log(env.ENVIRONMENT === 'production' ? 'error' : 'warn', 'ratelimit_binding_missing', { binding }); }
    return localLimit(binding + ':' + key, limit);
  }
  try {
    const { success } = await rl.limit({ key });
    return success;
  } catch (e) {
    log('error', 'ratelimit_failed', { binding, err: String(e).slice(0, 120) });
    return localLimit(binding + ':' + key, limit);
  }
}
