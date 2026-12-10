// Signed click-out tokens. Search results carry a token, never a raw partner URL,
// and /go only redirects tokens this worker signed, to hosts on the allowlist.

const enc = new TextEncoder();

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const keys = new Map();
async function hmacKey(secret) {
  if (!keys.has(secret)) {
    keys.set(secret, crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']));
  }
  return keys.get(secret);
}

export async function signToken(payload, secret) {
  if (!secret || secret.length < 16) throw new Error('LINK_SECRET missing or too short');
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body));
  return body + '.' + b64url(new Uint8Array(sig));
}

export async function verifyToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 4000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
  const [body, sig] = token.split('.');
  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64url(sig), enc.encode(body));
  } catch {
    return null;
  }
  if (!ok) return null;
  let p;
  try { p = JSON.parse(new TextDecoder().decode(fromB64url(body))); } catch { return null; }
  if (!p || typeof p !== 'object' || typeof p.u !== 'string' || !(p.e > now)) return null;
  return p;
}

export function hostAllowed(url, env) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  const list = ['aviasales.com', 'www.aviasales.com', ...String(env.EXTRA_ALLOWED_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean)];
  if (env.HOTEL_BOOKING_URL) {
    try { list.push(new URL(env.HOTEL_BOOKING_URL.replace(/\{\w+\}/g, 'x')).hostname); } catch { /* ignore malformed template */ }
  }
  return list.includes(u.hostname);
}
