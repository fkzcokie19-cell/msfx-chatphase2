'use strict';
/**
 * GET /.netlify/functions/quote?symbol=EUR/USD
 *
 * Proxy server-side ke Twelve Data. API key HANYA ada di env var Netlify
 * (TWELVE_DATA_API_KEY) dan tidak pernah dikirim ke browser.
 *
 * Kontrak respons (dipakai fetchTwelveDataQuote() di index.html — JANGAN
 * diubah tanpa menyesuaikan frontend):
 *   { ok:true, symbol, price, changePercent, previousClose, provider,
 *     dataStatus, providerTimestamp, meta:{cached, ageSeconds, stale, ...} }
 *   { ok:false, error }
 *
 * Catatan kejujuran data (DIRECTIVE §6):
 *  - Twelve Data free tier = 8 request/menit, 800/hari. Kalau kuota habis
 *    provider balas 429 dan function ini mengembalikan ok:false (atau data
 *    cache dengan stale:true), BUKAN angka tebakan.
 *  - `dataStatus` diisi dari umur data: LIVE (<90s), DELAYED (<15m),
 *    STALE (lebih tua) — frontend memakai ini untuk badge.
 *  - Instrumen forex/metal/index di Twelve Data adalah harga SPOT/indeks
 *    dari agregator, bukan feed broker CFD atau futures. Jangan dicampur.
 */

const { fetchJson } = require('../_lib/http');
const { withCache } = require('../_lib/cache');
const { ok, fail, guard } = require('../_lib/respond');

const TD_BASE = 'https://api.twelvedata.com/quote';

/**
 * Allowlist simbol. Proxy tanpa allowlist = siapa pun bisa memakai kuota
 * API key kita untuk simbol apa pun (DIRECTIVE §4: jangan bangun proxy
 * publik tanpa validasi input).
 */
const ALLOWED_SYMBOLS = new Set([
  // forex
  'EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'USD/CHF', 'USD/CAD', 'NZD/USD',
  // metal & energi (spot, via Twelve Data)
  'XAU/USD', 'XAG/USD', 'WTI/USD', 'BRENT/USD',
  // index & yield / vol (ketersediaan free tier TIDAK dijamin — lihat docs)
  'SPX', 'NDX', 'VIX', 'DXY', 'US10Y', 'US2Y',
]);

// TTL per kelas instrumen. Forex/metal bergerak cepat; yield & index makro
// tidak perlu sesering itu. Tujuannya: hemat kuota 8 req/menit.
function ttlFor(symbol) {
  if (['US10Y', 'US2Y'].includes(symbol)) return 5 * 60 * 1000;
  if (['SPX', 'NDX', 'VIX', 'DXY'].includes(symbol)) return 3 * 60 * 1000;
  return 60 * 1000;
}

function statusFromAge(ageMs) {
  if (ageMs < 90 * 1000) return 'LIVE';
  if (ageMs < 15 * 60 * 1000) return 'DELAYED';
  return 'STALE';
}

function num(v) {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
}

async function fetchTwelveData(symbol, apiKey) {
  const url = `${TD_BASE}?symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`;
  const data = await fetchJson(url, { timeoutMs: 8000, retries: 1 });

  // Twelve Data membalas HTTP 200 dengan {status:'error'} untuk banyak kasus
  // (simbol tidak ada, butuh plan berbayar, kuota habis). Harus dicek.
  if (data && (data.status === 'error' || data.code >= 400)) {
    const msg = data.message || 'Twelve Data error';
    const e = new Error(
      /plan|upgrade|not available/i.test(msg)
        ? `${symbol}: tidak tersedia di plan Twelve Data saat ini (${msg})`
        : `${symbol}: ${msg}`
    );
    e.providerCode = data.code || null;
    throw e;
  }

  const price = num(data && (data.close ?? data.price));
  if (price === null) {
    throw new Error(`${symbol}: respons Twelve Data tanpa harga numerik yang valid`);
  }

  const previousClose = num(data.previous_close);
  // Pakai percent_change provider kalau ada; kalau tidak, hitung dari
  // previous_close. Kalau dua-duanya tidak ada → null (bukan 0 palsu).
  let changePercent = num(data.percent_change);
  if (changePercent === null && previousClose) {
    changePercent = ((price - previousClose) / previousClose) * 100;
  }

  const tsSec = num(data.timestamp);
  return {
    symbol: data.symbol || symbol,
    price,
    changePercent,
    previousClose,
    currency: data.currency || null,
    exchange: data.exchange || null,
    isMarketOpen: typeof data.is_market_open === 'boolean' ? data.is_market_open : null,
    providerTimestamp: tsSec ? new Date(tsSec * 1000).toISOString() : null,
    fetchedAt: new Date().toISOString(),
  };
}

const handler = async (event) => {
  const symbol = String((event.queryStringParameters || {}).symbol || '').trim().toUpperCase();

  if (!symbol) return fail(event, 400, 'Parameter "symbol" wajib diisi.');
  if (symbol.length > 12) return fail(event, 400, 'Symbol tidak valid.');
  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return fail(event, 400, `Symbol "${symbol}" tidak ada di allowlist server.`, {
      allowed: [...ALLOWED_SYMBOLS],
    });
  }

  const apiKey = process.env.TWELVE_DATA_API_KEY;
  if (!apiKey) {
    return fail(event, 503, 'TWELVE_DATA_API_KEY belum diset di environment Netlify.', {
      dataStatus: 'NOT CONFIGURED',
    });
  }

  const ttl = ttlFor(symbol);
  let result;
  try {
    result = await withCache(
      'quote:' + symbol,
      ttl,
      () => fetchTwelveData(symbol, apiKey),
      30 * 60 * 1000 // boleh sajikan data lama s/d 30 menit, DITANDAI stale
    );
  } catch (err) {
    return fail(event, err.status === 429 ? 429 : 502, err, { dataStatus: 'UNAVAILABLE', symbol });
  }

  const v = result.value;
  const ageMs = Date.now() - new Date(v.fetchedAt).getTime();

  return ok(
    event,
    {
      symbol: v.symbol,
      price: v.price,
      changePercent: v.changePercent,
      previousClose: v.previousClose,
      currency: v.currency,
      isMarketOpen: v.isMarketOpen,
      provider: 'Twelve Data',
      providerTimestamp: v.providerTimestamp,
      fetchedAt: v.fetchedAt,
      dataStatus: result.stale ? 'STALE' : statusFromAge(ageMs),
      instrumentNote: 'Harga spot/indeks dari agregator Twelve Data — bukan feed broker CFD atau futures.',
    },
    { cached: result.cached, ageMs, stale: result.stale, ttlMs: ttl }
  );
};

// Twelve Data free tier: 8 req/menit. Rate limit per IP dibuat lebih ketat
// dari itu supaya satu client tidak menghabiskan kuota untuk semua user.
// requireAuth: endpoint ini memakai kuota API key MSFX. Tanpa autentikasi,
// siapa pun di internet bisa memanggilnya dan menghabiskan kuota Anda —
// itulah definisi open proxy. requireFeature 'market_data' = terbuka untuk
// semua member yang login (lihat _lib/entitlements.js).
exports.handler = guard(handler, { requireAuth: true, requireFeature: 'market_data', capacity: 20, refillPerSec: 0.25 });
exports._internal = { ALLOWED_SYMBOLS, ttlFor, statusFromAge, fetchTwelveData };
