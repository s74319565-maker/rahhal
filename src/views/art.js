// Generated skyline used where no licensed photo exists (demo data, missing photos).
import { raw } from '../core/html.js';
import { rng, hash } from '../core/random.js';

const PAL = [
  ['#ffb47a', '#c2577f', '#3a2b5c'], ['#8fd3f4', '#3a7bd5', '#1e3a5f'], ['#ffd89b', '#e07a5f', '#3d405b'],
  ['#a8e6cf', '#3b8686', '#1f4e5f'], ['#f9c5d1', '#9b5de5', '#2d1e4f'], ['#fde2a7', '#f4845f', '#5a3e36'],
];
const cache = new Map();

export function art(seed, water = false) {
  const k = seed + '|' + water;
  if (cache.has(k)) return cache.get(k);
  const r = rng('a|' + seed);
  const p = PAL[Math.floor(r() * PAL.length)];
  const id = 'g' + hash(k).toString(36);
  let s = `<svg class="art" viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="1" stop-color="${p[1]}"/></linearGradient></defs><rect width="400" height="220" fill="url(#${id})"/><circle cx="${(60 + r() * 280) | 0}" cy="${(48 + r() * 40) | 0}" r="${(18 + r() * 16) | 0}" fill="#fff" opacity=".5"/>`;
  let x = -10;
  while (x < 410) { const w = 24 + r() * 40, h = 40 + r() * 70; s += `<rect x="${x | 0}" y="${(196 - h) | 0}" width="${w | 0}" height="${h | 0}" fill="${p[2]}" opacity=".32"/>`; x += w + 4; }
  x = -6;
  while (x < 410) {
    const w = 30 + r() * 48, h = 50 + r() * 105, top = 220 - h;
    s += `<rect x="${x | 0}" y="${top | 0}" width="${w | 0}" height="${h | 0}" fill="${p[2]}" opacity=".88"/>`;
    for (let wy = top + 10; wy < 205; wy += 15) for (let wx = x + 6; wx < x + w - 8; wx += 12) if (r() < 0.3) s += `<rect x="${wx | 0}" y="${wy | 0}" width="5" height="6" fill="#ffe7a1" opacity=".8"/>`;
    x += w + 7;
  }
  if (water) s += `<rect y="200" width="400" height="20" fill="${p[1]}" opacity=".75"/>`;
  s += '</svg>';
  const out = raw(s);
  cache.set(k, out);
  return out;
}

export const WATERY = new Set(['DXB', 'JED', 'DOH', 'MCT', 'MLE', 'BEY', 'IST', 'AUH', 'BAH', 'KWI', 'DMM', 'HKT', 'DPS', 'HRG', 'SSH', 'BCN', 'CMB', 'SIN']);
