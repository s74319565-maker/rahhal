// Responses, CORS and request guards for the API worker.

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'cross-origin',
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

/** Per-IP rate limit through the Workers rate-limiting binding when configured. */
export async function rateLimit(env, key) {
  if (!env.RL || typeof env.RL.limit !== 'function') return true;
  try {
    const { success } = await env.RL.limit({ key });
    return success;
  } catch {
    return true;
  }
}
