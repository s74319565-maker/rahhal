// Sayro identity: three bars like the teeth of the letter «س», the lowest one in
// turquoise (the cheapest fare), with the sun rising over it.
import { raw, html } from './html.js';

export const BRAND = { ar: 'سَيرو', en: 'Sayro', tagline: 'قارن، وسِر' };

export function logoMark(size = 36, label = '') {
  return raw(`<svg class="logo" width="${size}" height="${size}" viewBox="0 0 48 48" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true" focusable="false"'}><rect width="48" height="48" rx="13" fill="#0B1F33"/><rect x="11" y="18" width="6.5" height="20" rx="3.25" fill="#fff" opacity=".92"/><rect x="20.75" y="27" width="6.5" height="11" rx="3.25" fill="#14B8A6"/><rect x="30.5" y="13" width="6.5" height="25" rx="3.25" fill="#fff" opacity=".92"/><circle cx="24" cy="19.5" r="3.4" fill="#FF6B3D"/></svg>`);
}

export function wordmark(size = 36) {
  return html`<span class="wordmark">${logoMark(size)}<span class="wm-t"><b>${BRAND.ar}</b><small>${BRAND.en}</small></span></span>`;
}
