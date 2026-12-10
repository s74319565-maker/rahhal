// The deploy workflow swaps the placeholder below for the repository variable API_BASE
// (the address of the Cloudflare Worker). Left as-is, the app runs on demo data.
const injected = '__API_BASE__';

// Optional build-time values (scripts/build.mjs): public contact details and the site URL.
const injectedConfig = {};
const str = (v, re) => (typeof v === 'string' && re.test(v) ? v : '');

export const CONFIG = Object.freeze({
  apiBase: /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/i.test(injected) ? injected.replace(/\/$/, '') : '',
  currency: 'SAR',
  version: '2.2.0',
  contactEmail: str(injectedConfig.contactEmail, /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i),
  contactPhone: str(injectedConfig.contactPhone, /^\+?[0-9 ]{7,16}$/),
  company: str(injectedConfig.company, /^[^<>]{2,120}$/),
  companyReg: str(injectedConfig.companyReg, /^[^<>]{2,60}$/),
});

export const isLive = () => CONFIG.apiBase !== '';
