// Sayro identity: a dune that is also the road, the teal stretch is the best
// fare found, and the sun rises over it. «قارن، وسِر».
import { raw, html } from './html.js';

export const BRAND = { ar: 'سَيرو', en: 'SAYRO', tagline: 'قارن، وسِر' };

let n = 0;
const uid = () => 'sy' + (n++).toString(36);

/** App-icon tile: works on light and dark grounds. */
export function logoMark(size = 36, label = '') {
  const id = uid();
  const body = `<rect width="120" height="120" rx="28" fill="#0E2A44"/><g transform="translate(17 36) scale(.72)">
  <defs><linearGradient id="sgi" x1="4" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#F7F3EE"/><stop offset=".35" stop-color="#F7F3EE"/><stop offset=".62" stop-color="#14CDB2"/><stop offset="1" stop-color="#11B5A0"/></linearGradient></defs>
  <path fill="url(#sgi)" d="M4 51 C18 44 28 28 40 22 C49 18 55 24 61 32 C67 40 74 45 84 41 L98 35 L98 55 C86 59 76 61 68 57 C60 53 55 46 48 44 C40 42 32 50 22 56 L9 58 C3 58 0 54 4 51 Z"/>
  <path fill="#F7F3EE" d="M72 49 C82 44 90 25 104 23 C111 22 116 26 116 33 L116 50 C116 53 114 55 111 55 L84 55 C79 55 75 53 72 49 Z"/>
  <circle cx="61" cy="13" r="10" fill="#FF7A3D"/>
</g>`.replace(/sgi/g, id);
  return raw(`<svg class="logo" width="${size}" height="${size}" viewBox="0 0 120 120" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true" focusable="false"'}>${body}</svg>`);
}

/** The full-colour dune mark for light grounds. */
export function duneMark(width = 120) {
  const id = uid();
  const body = `<defs><linearGradient id="sg" x1="4" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">    <stop offset="0" stop-color="#0E2A44"/><stop offset=".35" stop-color="#0E4F5C"/><stop offset=".62" stop-color="#14CDB2"/><stop offset="1" stop-color="#11B5A0"/></linearGradient></defs>  <path fill="url(#sg)" d="M4 51 C18 44 28 28 40 22 C49 18 55 24 61 32 C67 40 74 45 84 41 L98 35 L98 55 C86 59 76 61 68 57 C60 53 55 46 48 44 C40 42 32 50 22 56 L9 58 C3 58 0 54 4 51 Z"/>  <path fill="#0E2A44" d="M72 49 C82 44 90 25 104 23 C111 22 116 26 116 33 L116 50 C116 53 114 55 111 55 L84 55 C79 55 75 53 72 49 Z"/>  <circle cx="61" cy="13" r="10" fill="#FF7A3D"/>`.replace(/sg"/g, id + '"').replace(/#sg\)/g, '#' + id + ')');
  return raw(`<svg class="dune" width="${width}" height="${Math.round(width * 64 / 120)}" viewBox="0 0 120 64" aria-hidden="true" focusable="false">${body}</svg>`);
}

export function wordmark(size = 36) {
  return html`<span class="wordmark">${logoMark(size)}<span class="wm-t"><b>${BRAND.ar}</b><small>${BRAND.en}</small></span></span>`;
}
