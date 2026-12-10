// Deterministic pseudo-random helpers for the offline demo data.

export function hash(s) {
  let a = 2166136261;
  for (const ch of String(s)) a = Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0;
  return a;
}

export function rng(seed) {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, r) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const pick = (arr, r) => arr[Math.floor(r() * arr.length)];
