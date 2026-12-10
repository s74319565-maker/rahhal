// Hash router: every screen has a shareable URL and the browser/Android back
// button walks the history like a native app.

export function parseHash(hash) {
  const h = String(hash || '').replace(/^#/, '');
  const qi = h.indexOf('?');
  const path = qi < 0 ? h : h.slice(0, qi);
  const qs = qi < 0 ? '' : h.slice(qi + 1);
  const parts = path.split('/').filter(Boolean);
  const q = {};
  for (const [k, v] of new URLSearchParams(qs)) q[k] = v;
  let id = null;
  if (parts[1]) {
    try { id = decodeURIComponent(parts[1]); } catch { id = null; }
  }
  return { name: parts[0] || 'home', id, q };
}

export function buildHash(name, id, q) {
  let p = '#/' + (name === 'home' ? '' : name);
  if (id) p += '/' + encodeURIComponent(id);
  const entries = Object.entries(q || {}).filter(([, v]) => v !== '' && v != null && v !== false);
  const s = new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
  return s ? p + '?' + s : p;
}

export function navigate(name, id, q, { replace = false } = {}) {
  const target = buildHash(name, id, q);
  if (target === location.hash) return false;
  if (replace) history.replaceState(history.state, '', target);
  else location.hash = target;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
  return true;
}
