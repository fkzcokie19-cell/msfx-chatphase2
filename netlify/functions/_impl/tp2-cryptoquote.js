'use strict';
/**
 * GET /.netlify/functions/cryptoquote?symbol=BINANCE:BTCUSDT
 *
 * Menggantikan panggilan langsung browser → finnhub.io yang sebelumnya
 * membawa FINNHUB_KEY di dalam HTML (DIRECTIVE §4: secret tidak boleh ada
 * di client). Key sekarang hanya di env var FINNHUB_API_KEY.
 *
 * Kontrak: { ok:true, symbol, price, changePercent, previousClose,
 *            provider:'Finnhub', dataStatus, providerTimestamp }
 *
 * Catatan free tier Finnhub: endpoint /quote hanya andal untuk simbol
 * crypto (BINANCE:*) dan saham US. Forex/metal OANDA:* butuh plan berbayar
 * → sengaja TIDAK dimasukkan allowlist, supaya tidak ada modul yang
 * mengira dapat data forex dari sini.
 */

const { fetchJson } = require('../_lib/http');
const { withCache } = require('../_lib/cache');
const { ok, fail, guard } = require('../_lib/respond');

const FH_QUOTE = 'https://finnhub.io/api/v1/quote';

const ALLOWED_SYMBOLS = new Set([
  'BINANCE:BTCUSDT',
  'BINANCE:ETHUSDT',
  'BINANCE:SOLUSDT',
  'BINANCE:XRPUSDT',
  'BINANCE:BNBUSDT',
]);

const TTL_MS = 45 * 1000;

async function fetchFinnhubQuote(symbol, apiKey) {
  const url = `${FH_QUOTE}?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(apiKey)}`;
  const d = await fetchJson(url, { timeoutMs: 8000, retries: 1 });

  const price = Number(d && d.c);
  const prev = Number(d && d.pc);

  // Finnhub membalas 200 dengan semua nol untuk simbol yang tidak didukung
  // plan saat ini. Itu BUKAN harga nol — itu "tidak tersedia".
  if (!Number.isFinite(price) || (price === 0 && prev === 0)) {
    throw new Error(
      `${symbol}: Finnhub tidak mengembalikan harga (kemungkinan simbol tidak didukung free tier)`
    );
  }

  return {
    symbol,
    price,
    previousClose: Number.isFinite(prev) && prev !== 0 ? prev : null,
    changePercent: Number.isFinite(prev) && prev !== 0 ? ((price - prev) / prev) * 100 : null,
    high: Number.isFinite(Number(d.h)) ? Number(d.h) : null,
    low: Number.isFinite(Number(d.l)) ? Number(d.l) : null,
    providerTimestamp: Number.isFinite(Number(d.t)) && Number(d.t) > 0
      ? new Date(Number(d.t) * 1000).toISOString()
      : null,
    fetchedAt: new Date().toISOString(),
  };
}

const handler = async (event) => {
  const symbol = String((event.queryStringParameters || {}).symbol || '').trim().toUpperCase();
  if (!symbol) return fail(event, 400, 'Parameter "symbol" wajib diisi.');
  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return fail(event, 400, `Symbol "${symbol}" tidak ada di allowlist server.`, {
      allowed: [...ALLOWED_SYMBOLS],
    });
  }

  const apiKey = process.env.FINNHUB_API_KEY;
  if (!apiKey) {
    return fail(event, 503, 'FINNHUB_API_KEY belum diset di environment Netlify.', {
      dataStatus: 'NOT CONFIGURED',
    });
  }

  let result;
  try {
    result = await withCache(
      'cryptoquote:' + symbol,
      TTL_MS,
      () => fetchFinnhubQuote(symbol, apiKey),
      15 * 60 * 1000
    );
  } catch (err) {
    return fail(event, err.status === 429 ? 429 : 502, err, { dataStatus: 'UNAVAILABLE', symbol });
  }

  const v = result.value;
  const ageMs = Date.now() - new Date(v.fetchedAt).getTime();
  return ok(
    event,
    {
      ...v,
      provider: 'Finnhub',
      dataStatus: result.stale ? 'STALE' : ageMs < 90 * 1000 ? 'LIVE' : 'DELAYED',
    },
    { cached: result.cached, ageMs, stale: result.stale, ttlMs: TTL_MS }
  );
};

exports.handler = guard(handler, { requireAuth: true, requireFeature: 'market_data', capacity: 30, refillPerSec: 0.5 });
exports._internal = { ALLOWED_SYMBOLS, fetchFinnhubQuote };
