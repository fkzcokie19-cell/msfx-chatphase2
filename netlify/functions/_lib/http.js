'use strict';
/**
 * HTTP helper bersama untuk semua Netlify Function MSFX Terminal Pro2.
 *
 * Yang ditangani di sini (sesuai FINAL MASTER ENGINEERING DIRECTIVE §6):
 *  - timeout per request (AbortController)
 *  - retry terbatas + exponential backoff HANYA untuk error sementara
 *    (429 / 5xx / network), TIDAK untuk 4xx permanen (401/403/404)
 *  - validasi content-type sebelum JSON.parse
 *  - tidak pernah melog nilai API key
 *
 * Tidak ada dependensi eksternal — Node 20/22 di Netlify sudah punya
 * global fetch + AbortController.
 */

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_RETRIES = 2;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Buang query-string secret dari URL sebelum masuk log/pesan error. */
function redact(url) {
  try {
    const u = new URL(String(url));
    const SECRET_PARAMS = ['token', 'apikey', 'api_key', 'key', 'access_key', 'auth'];
    for (const p of [...u.searchParams.keys()]) {
      if (SECRET_PARAMS.includes(p.toLowerCase())) u.searchParams.set(p, 'REDACTED');
    }
    return u.origin + u.pathname + (u.search ? u.search : '');
  } catch (e) {
    return '[unparseable-url]';
  }
}

function isTransient(status) {
  return status === 408 || status === 425 || status === 429 || (status >= 500 && status <= 599);
}

/**
 * fetch dengan timeout + retry terbatas.
 * @returns {Promise<{ok:boolean, status:number, headers:Headers, text:string}>}
 */
async function fetchWithRetry(url, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    baseDelayMs = 350,
    ...init
  } = options;

  let lastErr = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      clearTimeout(timer);
      const text = await res.text();

      if (!res.ok && isTransient(res.status) && attempt < retries) {
        lastErr = new Error('HTTP ' + res.status);
        // Hormati Retry-After kalau provider mengirimnya (umum pada 429).
        const ra = parseInt(res.headers.get('retry-after') || '', 10);
        const wait = Number.isFinite(ra) && ra > 0 && ra <= 10
          ? ra * 1000
          : baseDelayMs * Math.pow(2, attempt);
        await sleep(wait);
        continue;
      }

      return { ok: res.ok, status: res.status, headers: res.headers, text };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      const aborted = err && (err.name === 'AbortError' || /abort/i.test(String(err.message)));
      if (attempt < retries) {
        await sleep(baseDelayMs * Math.pow(2, attempt));
        continue;
      }
      throw new Error(
        (aborted ? 'timeout setelah ' + timeoutMs + 'ms' : 'network error: ' + (err.message || err)) +
          ' → ' + redact(url)
      );
    }
  }

  throw new Error(((lastErr && lastErr.message) || 'request gagal') + ' → ' + redact(url));
}

/** fetchWithRetry + parse JSON dengan validasi content-type. */
async function fetchJson(url, options = {}) {
  const res = await fetchWithRetry(url, options);
  const ctype = (res.headers.get('content-type') || '').toLowerCase();

  if (!res.ok) {
    const hint =
      res.status === 401 || res.status === 403
        ? ' (API key salah/tidak punya akses endpoint ini — cek env var & plan provider)'
        : res.status === 429
        ? ' (rate limit provider terlampaui)'
        : '';
    const err = new Error('HTTP ' + res.status + hint + ' → ' + redact(url));
    err.status = res.status;
    err.bodySnippet = res.text.slice(0, 200);
    throw err;
  }

  if (!ctype.includes('json') && !res.text.trim().startsWith('{') && !res.text.trim().startsWith('[')) {
    const err = new Error(
      'respons bukan JSON (content-type: ' + (ctype || 'kosong') + ') → ' + redact(url)
    );
    err.bodySnippet = res.text.slice(0, 200);
    throw err;
  }

  try {
    return JSON.parse(res.text);
  } catch (e) {
    const err = new Error('JSON parse error → ' + redact(url));
    err.bodySnippet = res.text.slice(0, 200);
    throw err;
  }
}

/** fetchWithRetry yang mengembalikan text mentah (untuk RSS/XML). */
async function fetchText(url, options = {}) {
  const res = await fetchWithRetry(url, options);
  if (!res.ok) {
    const err = new Error('HTTP ' + res.status + ' → ' + redact(url));
    err.status = res.status;
    throw err;
  }
  return res.text;
}

module.exports = { fetchWithRetry, fetchJson, fetchText, redact, isTransient, sleep };
