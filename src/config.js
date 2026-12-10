// The deploy workflow swaps the placeholder below for the repository variable API_BASE
// (the address of the Cloudflare Worker). Left as-is, the app runs on demo data.
const injected = '__API_BASE__';

export const CONFIG = Object.freeze({
  apiBase: /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/i.test(injected) ? injected.replace(/\/$/, '') : '',
  currency: 'SAR',
  version: '2.0.0',
});

export const isLive = () => CONFIG.apiBase !== '';
