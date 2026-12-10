// HTTP client for the Sayro API worker: timeouts, cancellation, one retry on
// transient failures, and errors the UI can explain in plain Arabic.

import { CONFIG } from '../config.js';

export class ApiError extends Error {
  constructor(code, status = 0, detail = '') {
    super(code);
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export const ERROR_TEXT = {
  offline: 'أنت غير متصل بالإنترنت. تحقق من الاتصال وحاول مرة ثانية.',
  timeout: 'المزوّد تأخر في الرد. حاول مرة ثانية بعد قليل.',
  network: 'تعذّر الوصول إلى الخادم. حاول مرة ثانية.',
  rate_limited: 'طلبات كثيرة خلال وقت قصير. انتظر دقيقة ثم حاول.',
  invalid_query: 'بيانات البحث غير صحيحة.',
  no_provider: 'لم يُربط أي مزوّد أسعار بالخادم بعد.',
  provider_error: 'المزوّد رجّع خطأ. جرّب تاريخاً أو وجهة أخرى.',
  provider_busy: 'مزوّد الأسعار مشغول الآن. حاول بعد دقيقة.',
  not_found: 'العرض انتهى أو لم يعد متاحاً.',
  http: 'حصل خطأ غير متوقع. حاول مرة ثانية.',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function once(path, { method, body, signal, timeout, allowStatus = [] }) {
  const ctrl = new AbortController();
  let reason = '';
  const timer = setTimeout(() => { reason = 'timeout'; ctrl.abort(); }, timeout);
  const onAbort = () => { reason = 'cancel'; ctrl.abort(); };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(CONFIG.apiBase + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      credentials: 'omit',
      referrerPolicy: 'strict-origin-when-cross-origin',
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok && !allowStatus.includes(res.status)) {
      const code = res.status === 429 ? 'rate_limited' : (data && typeof data.error === 'string' && ERROR_TEXT[data.error] ? data.error : 'http');
      throw new ApiError(code, res.status, data && typeof data.message === 'string' ? data.message.slice(0, 200) : '');
    }
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (reason === 'cancel') throw new ApiError('cancelled');
    if (reason === 'timeout') throw new ApiError('timeout');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('offline');
    throw new ApiError('network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function request(path, { method = 'GET', body, signal, timeout = 25000, allowStatus } = {}) {
  try {
    return await once(path, { method, body, signal, timeout, allowStatus });
  } catch (e) {
    // One retry for transient failures, but never when the server says a supplier is busy:
    // retrying would only add load to a supplier that is already rate limiting us (ISS-016).
    const transient = e.code === 'network' || e.code === 'timeout' || ((e.status === 502 || e.status === 504) && e.code !== 'provider_busy');
    if (method !== 'GET' || !transient || signal?.aborted) throw e;
    await sleep(800);
    return once(path, { method, body, signal, timeout, allowStatus });
  }
}

export const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])).toString();
