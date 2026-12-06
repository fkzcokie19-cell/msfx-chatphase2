'use strict';
/**
 * Unit + integration test untuk Netlify Functions MSFX Terminal Pro2.
 *
 * TANPA dependensi npm sama sekali (sengaja) — cukup `node tests/unit/run.js`
 * atau `npm test`. `fetch` global di-stub supaya tidak memukul provider
 * sungguhan, sehingga test ini deterministik dan tidak menghabiskan kuota
 * API key.
 *
 * Untuk uji provider SUNGGUHAN (butuh API key nyata), pakai
 * `node tests/integration/providers.js` — itu memang memanggil jaringan.
 */

const assert = require('node:assert/strict');
const path = require('path');

/* Suite ini menguji JALUR DATA function (parsing provider, cache, status,
   kejujuran label) — bukan autentikasi. Sejak v2.2 seluruh endpoint data
   memerlukan Firebase ID token yang sah, jadi tanpa baris di bawah setiap
   test akan berhenti di 401 sebelum sampai ke logika yang sedang diuji.

   Autentikasi & otorisasi punya suite tersendiri dengan kriptografi
   sungguhan: tests/unit/role-auth.js (42 kasus, termasuk percobaan
   pemalsuan role). Keduanya dijalankan oleh `npm test`. */
process.env.REQUIRE_AUTH = 'false';

/* PHASE 2: Terminal tidak lagi punya Netlify site sendiri. Function-nya
   dipasang pada site Community dengan prefix `tp2-` untuk menghindari bentrok
   nama `news` (Community punya function `news` sendiri = AI News Predictor).
   Satu titik penyesuaian: helper FN di bawah. */
const P2_ROOT = path.join(__dirname, '..', '..', '..');
const TP2_PREFIXED = new Set([
  'quote.js', 'cryptoquote.js', 'news.js', 'intelfeed.js',
  'fedwatch.js', 'entitlement.js', 'health.js',
]);
const FN = (name) =>
  path.join(P2_ROOT, 'netlify', 'functions', TP2_PREFIXED.has(name) ? 'tp2-' + name : name);

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed++;
    failures.push({ name, message: (err && err.message) || String(err) });
    console.log('  ✗ ' + name + '\n      ' + ((err && err.message) || err));
  }
}
function section(t) {
  console.log('\n' + t);
}

// ---------------------------------------------------------------- stub fetch
const realFetch = global.fetch;
let fetchLog = [];
let fetchPlan = [];

/**
 * plan: array of { match:RegExp|string, status?, json?, text?, contentType?,
 *                  delayMs?, throws? } — dipakai berurutan untuk URL yang cocok.
 */
function stubFetch(plan) {
  fetchPlan = plan.slice();
  fetchLog = [];
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    fetchLog.push(u);
    const i = fetchPlan.findIndex((p) =>
      p.match instanceof RegExp ? p.match.test(u) : u.includes(p.match)
    );
    if (i === -1) throw new Error('STUB: tidak ada rencana respons untuk ' + u);
    const p = fetchPlan[i];
    if (p.once !== false) fetchPlan.splice(i, 1);
    if (p.delayMs) {
      await new Promise((r, rej) => {
        const t = setTimeout(r, p.delayMs);
        if (init.signal) init.signal.addEventListener('abort', () => { clearTimeout(t); const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
      });
    }
    if (p.throws) throw new Error(p.throws);
    const body = p.text != null ? p.text : JSON.stringify(p.json ?? {});
    return {
      ok: (p.status ?? 200) >= 200 && (p.status ?? 200) < 300,
      status: p.status ?? 200,
      headers: new Map([['content-type', p.contentType ?? 'application/json']]),
      get: null,
      text: async () => body,
    };
  };
  // Map tidak punya .get(name) case-insensitive seperti Headers; bungkus.
  const origFetch = global.fetch;
  global.fetch = async (url, init) => {
    const res = await origFetch(url, init);
    const m = res.headers;
    res.headers = { get: (k) => m.get(String(k).toLowerCase()) ?? null };
    return res;
  };
}
function restoreFetch() {
  global.fetch = realFetch;
}

function freshRequire(mod) {
  const p = require.resolve(mod);
  delete require.cache[p];
  return require(mod);
}
function resetAll() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes(path.join('netlify', 'functions'))) delete require.cache[k];
  }
}

const EVENT = (qs = {}, extra = {}) => ({
  httpMethod: 'GET',
  queryStringParameters: qs,
  headers: { 'x-nf-client-connection-ip': '203.0.113.' + Math.floor(Math.random() * 250) },
  ...extra,
});
const bodyOf = (res) => JSON.parse(res.body);

(async () => {
  // =========================================================================
  section('A. _lib/http.js — timeout, retry, redaksi secret');

  await test('fetchJson mem-parse JSON yang valid', async () => {
    resetAll();
    const { fetchJson } = freshRequire(FN('_lib/http.js'));
    stubFetch([{ match: 'example.test', json: { a: 1 } }]);
    const j = await fetchJson('https://example.test/x');
    assert.equal(j.a, 1);
    restoreFetch();
  });

  await test('retry pada HTTP 500 lalu berhasil (error sementara)', async () => {
    resetAll();
    const { fetchJson } = freshRequire(FN('_lib/http.js'));
    stubFetch([
      { match: 'example.test', status: 500, text: 'boom' },
      { match: 'example.test', json: { ok: 1 } },
    ]);
    const j = await fetchJson('https://example.test/x', { retries: 2, baseDelayMs: 1 });
    assert.equal(j.ok, 1);
    assert.equal(fetchLog.length, 2, 'harus mencoba 2x');
    restoreFetch();
  });

  await test('TIDAK retry pada HTTP 401 (error permanen)', async () => {
    resetAll();
    const { fetchJson } = freshRequire(FN('_lib/http.js'));
    stubFetch([{ match: 'example.test', status: 401, text: 'nope', once: false }]);
    await assert.rejects(() => fetchJson('https://example.test/x', { retries: 3, baseDelayMs: 1 }));
    assert.equal(fetchLog.length, 1, 'tidak boleh retry 401');
    restoreFetch();
  });

  await test('timeout memicu error, bukan menggantung', async () => {
    resetAll();
    const { fetchJson } = freshRequire(FN('_lib/http.js'));
    stubFetch([{ match: 'slow.test', delayMs: 300, json: {}, once: false }]);
    await assert.rejects(
      () => fetchJson('https://slow.test/x', { timeoutMs: 40, retries: 0 }),
      /timeout/
    );
    restoreFetch();
  });

  await test('respons non-JSON ditolak (bukan di-parse paksa)', async () => {
    resetAll();
    const { fetchJson } = freshRequire(FN('_lib/http.js'));
    stubFetch([{ match: 'html.test', text: '<html>rate limited</html>', contentType: 'text/html' }]);
    await assert.rejects(() => fetchJson('https://html.test/x', { retries: 0 }), /bukan JSON/);
    restoreFetch();
  });

  await test('redact() menyembunyikan token/apikey dari URL', async () => {
    resetAll();
    const { redact } = freshRequire(FN('_lib/http.js'));
    const r = redact('https://finnhub.io/api/v1/quote?symbol=X&token=SUPERSECRET123');
    assert.ok(!r.includes('SUPERSECRET123'), 'token masih terlihat: ' + r);
    assert.ok(r.includes('REDACTED'));
    const r2 = redact('https://api.twelvedata.com/quote?symbol=X&apikey=ABCD1234');
    assert.ok(!r2.includes('ABCD1234'));
  });

  await test('pesan error provider tidak membawa API key', async () => {
    resetAll();
    const { fetchJson } = freshRequire(FN('_lib/http.js'));
    stubFetch([{ match: 'finnhub', status: 403, text: 'forbidden', once: false }]);
    try {
      await fetchJson('https://finnhub.io/api/v1/quote?symbol=X&token=LEAKME999', { retries: 0 });
      throw new Error('seharusnya gagal');
    } catch (e) {
      assert.ok(!String(e.message).includes('LEAKME999'), 'key bocor di error: ' + e.message);
    }
    restoreFetch();
  });

  // =========================================================================
  section('B. _lib/cache.js — TTL, dedup, stale-on-error');

  await test('hit cache dalam TTL: producer hanya dipanggil 1x', async () => {
    resetAll();
    const cache = freshRequire(FN('_lib/cache.js'));
    let calls = 0;
    const prod = async () => { calls++; return { v: calls }; };
    const r1 = await cache.withCache('k1', 5000, prod);
    const r2 = await cache.withCache('k1', 5000, prod);
    assert.equal(calls, 1);
    assert.equal(r1.cached, false);
    assert.equal(r2.cached, true);
    assert.equal(r2.value.v, 1);
  });

  await test('TTL kedaluwarsa: producer dipanggil lagi', async () => {
    resetAll();
    const cache = freshRequire(FN('_lib/cache.js'));
    let calls = 0;
    const prod = async () => { calls++; return calls; };
    await cache.withCache('k2', 20, prod);
    await new Promise((r) => setTimeout(r, 45));
    await cache.withCache('k2', 20, prod);
    assert.equal(calls, 2);
  });

  await test('dedup: 5 request bersamaan = 1 panggilan provider', async () => {
    resetAll();
    const cache = freshRequire(FN('_lib/cache.js'));
    let calls = 0;
    const prod = async () => { calls++; await new Promise((r) => setTimeout(r, 30)); return calls; };
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => cache.withCache('k3', 5000, prod)));
    assert.equal(calls, 1, 'provider dipanggil ' + calls + 'x, harusnya 1x');
    assert.ok(all.every((r) => r.value === 1));
  });

  await test('producer gagal + ada data lama: kembalikan stale:true (bukan data palsu)', async () => {
    resetAll();
    const cache = freshRequire(FN('_lib/cache.js'));
    await cache.withCache('k4', 20, async () => ({ price: 100 }), 60000);
    await new Promise((r) => setTimeout(r, 40));
    const r = await cache.withCache('k4', 20, async () => { throw new Error('provider down'); }, 60000);
    assert.equal(r.stale, true);
    assert.equal(r.value.price, 100);
    assert.match(r.error, /provider down/);
  });

  await test('producer gagal tanpa data lama: error dilempar (tidak mengarang nilai)', async () => {
    resetAll();
    const cache = freshRequire(FN('_lib/cache.js'));
    await assert.rejects(
      () => cache.withCache('k5', 1000, async () => { throw new Error('down'); }, 60000),
      /down/
    );
  });

  // =========================================================================
  section('C. _lib/respond.js — rate limit, method guard, CORS');

  await test('rate limit: request ke-N+1 dari IP sama ditolak 429', async () => {
    resetAll();
    const { guard } = freshRequire(FN('_lib/respond.js'));
    const h = guard(async (e) => ({ statusCode: 200, body: '{}' }), { capacity: 3, refillPerSec: 0 });
    const ev = { httpMethod: 'GET', headers: { 'x-nf-client-connection-ip': '198.51.100.7' }, queryStringParameters: {} };
    assert.equal((await h(ev)).statusCode, 200);
    assert.equal((await h(ev)).statusCode, 200);
    assert.equal((await h(ev)).statusCode, 200);
    const blocked = await h(ev);
    assert.equal(blocked.statusCode, 429);
    assert.ok(blocked.headers['Retry-After']);
  });

  await test('method POST ditolak 405 (proxy hanya GET)', async () => {
    resetAll();
    const { guard } = freshRequire(FN('_lib/respond.js'));
    const h = guard(async () => ({ statusCode: 200, body: '{}' }));
    const res = await h({ httpMethod: 'POST', headers: {}, queryStringParameters: {} });
    assert.equal(res.statusCode, 405);
  });

  await test('exception di handler jadi 502 tanpa membocorkan stack', async () => {
    resetAll();
    const { guard } = freshRequire(FN('_lib/respond.js'));
    const h = guard(async () => { throw new Error('internal detail xyz'); });
    const res = await h(EVENT());
    assert.equal(res.statusCode, 502);
    assert.ok(!res.body.includes('at Object'), 'stack trace bocor');
  });

  await test('tanpa ALLOWED_ORIGINS: tidak ada header CORS (bukan open proxy)', async () => {
    resetAll();
    delete process.env.ALLOWED_ORIGINS;
    const { corsHeaders } = freshRequire(FN('_lib/respond.js'));
    const h = corsHeaders({ headers: { origin: 'https://situs-asing.test' } });
    assert.deepEqual(h, {});
  });

  await test('dengan ALLOWED_ORIGINS: hanya origin terdaftar yang dapat header', async () => {
    resetAll();
    process.env.ALLOWED_ORIGINS = 'https://msfx-terminal-pro2.netlify.app';
    const { corsHeaders } = freshRequire(FN('_lib/respond.js'));
    assert.equal(
      corsHeaders({ headers: { origin: 'https://msfx-terminal-pro2.netlify.app' } })['Access-Control-Allow-Origin'],
      'https://msfx-terminal-pro2.netlify.app'
    );
    assert.deepEqual(corsHeaders({ headers: { origin: 'https://jahat.test' } }), {});
    delete process.env.ALLOWED_ORIGINS;
  });

  // =========================================================================
  section('D. quote.js — Twelve Data proxy');

  await test('tanpa parameter symbol: 400', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    const res = await handler(EVENT({}));
    assert.equal(res.statusCode, 400);
  });

  await test('symbol di luar allowlist ditolak 400 (anti penyalahgunaan kuota)', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    const res = await handler(EVENT({ symbol: 'AAPL' }));
    assert.equal(res.statusCode, 400);
    assert.match(bodyOf(res).error, /allowlist/);
  });

  await test('env var belum diset: 503 NOT CONFIGURED (bukan angka palsu)', async () => {
    resetAll();
    delete process.env.TWELVE_DATA_API_KEY;
    const { handler } = freshRequire(FN('quote.js'));
    const res = await handler(EVENT({ symbol: 'EUR/USD' }));
    assert.equal(res.statusCode, 503);
    assert.equal(bodyOf(res).dataStatus, 'NOT CONFIGURED');
  });

  await test('respons sukses: harga + changePercent + dataStatus LIVE', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    stubFetch([{ match: 'twelvedata', json: {
      symbol: 'EUR/USD', close: '1.1379', previous_close: '1.1300',
      percent_change: '0.69911', timestamp: Math.floor(Date.now() / 1000), currency: 'USD',
    } }]);
    const res = await handler(EVENT({ symbol: 'EUR/USD' }));
    const b = bodyOf(res);
    assert.equal(res.statusCode, 200);
    assert.equal(b.ok, true);
    assert.equal(b.price, 1.1379);
    assert.ok(Math.abs(b.changePercent - 0.69911) < 1e-6);
    assert.equal(b.dataStatus, 'LIVE');
    assert.equal(b.provider, 'Twelve Data');
    restoreFetch();
  });

  await test('changePercent dihitung dari previous_close kalau provider tidak mengirimnya', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    stubFetch([{ match: 'twelvedata', json: { symbol: 'XAU/USD', close: '4100', previous_close: '4000' } }]);
    const b = bodyOf(await handler(EVENT({ symbol: 'XAU/USD' })));
    assert.ok(Math.abs(b.changePercent - 2.5) < 1e-9, 'dapat ' + b.changePercent);
    restoreFetch();
  });

  await test('changePercent null (bukan 0) kalau tidak ada data pembanding', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    stubFetch([{ match: 'twelvedata', json: { symbol: 'VIX', close: '18.2' } }]);
    const b = bodyOf(await handler(EVENT({ symbol: 'VIX' })));
    assert.equal(b.changePercent, null, 'harus null, bukan 0 palsu');
    restoreFetch();
  });

  await test('Twelve Data balas status:error (HTTP 200) tetap dianggap gagal', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    stubFetch([{ match: 'twelvedata', json: { code: 403, status: 'error', message: 'upgrade your plan' }, once: false }]);
    const res = await handler(EVENT({ symbol: 'SPX' }));
    const b = bodyOf(res);
    assert.equal(b.ok, false);
    assert.equal(b.dataStatus, 'UNAVAILABLE');
    assert.match(b.error, /plan Twelve Data/);
    restoreFetch();
  });

  await test('kuota habis (429) diteruskan sebagai 429, bukan data tebakan', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    stubFetch([{ match: 'twelvedata', status: 429, text: 'limit', once: false }]);
    const res = await handler(EVENT({ symbol: 'GBP/USD' }));
    assert.equal(res.statusCode, 429);
    assert.equal(bodyOf(res).ok, false);
    restoreFetch();
  });

  await test('request kedua dilayani dari cache (meta.cached=true, hemat kuota)', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'TEST_TD_KEY';
    const { handler } = freshRequire(FN('quote.js'));
    stubFetch([{ match: 'twelvedata', json: { symbol: 'USD/JPY', close: '163.68', previous_close: '163.80' }, once: false }]);
    const b1 = bodyOf(await handler(EVENT({ symbol: 'USD/JPY' })));
    const b2 = bodyOf(await handler(EVENT({ symbol: 'USD/JPY' })));
    assert.equal(b1.meta.cached, false);
    assert.equal(b2.meta.cached, true);
    assert.equal(fetchLog.length, 1, 'provider dipukul ' + fetchLog.length + 'x');
    restoreFetch();
  });

  await test('API key TIDAK muncul di body respons apa pun', async () => {
    resetAll();
    process.env.TWELVE_DATA_API_KEY = 'SECRET_TD_KEY_XYZ';
    const { handler } = freshRequire(FN('quote.js'));
    stubFetch([{ match: 'twelvedata', json: { symbol: 'EUR/USD', close: '1.1', previous_close: '1.0' } }]);
    const res = await handler(EVENT({ symbol: 'EUR/USD' }));
    assert.ok(!res.body.includes('SECRET_TD_KEY_XYZ'), 'API key bocor ke client!');
    restoreFetch();
  });

  await test('allowlist quote.js tidak memuat simbol OANDA berbayar', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('quote.js'));
    const list = [..._internal.ALLOWED_SYMBOLS];
    assert.ok(!list.some((s) => s.startsWith('OANDA:')));
    assert.equal(_internal.statusFromAge(1000), 'LIVE');
    assert.equal(_internal.statusFromAge(5 * 60 * 1000), 'DELAYED');
    assert.equal(_internal.statusFromAge(60 * 60 * 1000), 'STALE');
  });

  // =========================================================================
  section('E. cryptoquote.js — Finnhub proxy');

  await test('simbol forex OANDA ditolak (free tier Finnhub tidak mendukungnya)', async () => {
    resetAll();
    process.env.FINNHUB_API_KEY = 'TEST_FH';
    const { handler } = freshRequire(FN('cryptoquote.js'));
    const res = await handler(EVENT({ symbol: 'OANDA:XAU_USD' }));
    assert.equal(res.statusCode, 400);
  });

  await test('Finnhub balas c=0 & pc=0 → "tidak tersedia", BUKAN harga 0', async () => {
    resetAll();
    process.env.FINNHUB_API_KEY = 'TEST_FH';
    const { handler } = freshRequire(FN('cryptoquote.js'));
    stubFetch([{ match: 'finnhub', json: { c: 0, pc: 0, h: 0, l: 0, t: 0 }, once: false }]);
    const b = bodyOf(await handler(EVENT({ symbol: 'BINANCE:BTCUSDT' })));
    assert.equal(b.ok, false);
    assert.equal(b.dataStatus, 'UNAVAILABLE');
    restoreFetch();
  });

  await test('quote crypto sukses menghitung changePercent dari previous close', async () => {
    resetAll();
    process.env.FINNHUB_API_KEY = 'TEST_FH';
    const { handler } = freshRequire(FN('cryptoquote.js'));
    stubFetch([{ match: 'finnhub', json: { c: 103, pc: 100, h: 104, l: 99, t: Math.floor(Date.now() / 1000) } }]);
    const b = bodyOf(await handler(EVENT({ symbol: 'BINANCE:ETHUSDT' })));
    assert.equal(b.price, 103);
    assert.ok(Math.abs(b.changePercent - 3) < 1e-9);
    assert.equal(b.provider, 'Finnhub');
    restoreFetch();
  });

  // =========================================================================
  section('F. news.js — tanpa headline karangan');

  await test('stripTags membuang HTML & entity, safeUrl menolak javascript:', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('news.js'));
    assert.equal(_internal.stripTags('<b>Gold</b> &amp; USD<script>x</script>'), 'Gold & USD x');
    assert.equal(_internal.safeUrl('javascript:alert(1)'), null);
    assert.equal(_internal.safeUrl('https://ok.test/a'), 'https://ok.test/a');
  });

  await test('validTs menolak timestamp kosong dan masa depan jauh', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('news.js'));
    assert.equal(_internal.validTs(''), null);
    assert.equal(_internal.validTs('bukan tanggal'), null);
    assert.equal(_internal.validTs(Date.now() + 10 * 86400000), null);
    assert.ok(_internal.validTs(Date.now() - 3600000));
  });

  await test('dedupe menggabungkan judul mirip & mencatat sumber tambahan', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('news.js'));
    const out = _internal.dedupe([
      { title: 'Gold price jumps after Federal Reserve holds rates steady', source: 'Reuters' },
      { title: 'Gold price jumps after Federal Reserve holds rates steady today', source: 'Bloomberg' },
      { title: 'Oil slides on inventory build', source: 'CNBC' },
    ]);
    assert.equal(out.length, 2);
    assert.deepEqual(out[0].alsoReportedBy, ['Bloomberg']);
  });

  await test('item tanpa pubDate DIBUANG (tidak diberi timestamp tebakan)', async () => {
    resetAll();
    process.env.FINNHUB_API_KEY = 'TEST_FH';
    const { handler } = freshRequire(FN('news.js'));
    stubFetch([
      { match: 'finnhub.io/api/v1/news', json: [
        { headline: 'Valid headline about gold', url: 'https://x.test/1', source: 'Reuters', datetime: Math.floor(Date.now() / 1000) },
        { headline: 'Tanpa tanggal', url: 'https://x.test/2', source: 'X', datetime: 0 },
      ] },
      { match: 'news.google.com', status: 500, text: 'err', once: false },
    ]);
    const b = bodyOf(await handler(EVENT({ topic: 'gold' })));
    assert.equal(b.ok, true);
    assert.equal(b.items.length, 1);
    assert.equal(b.items[0].title, 'Valid headline about gold');
    assert.ok(b.sourceErrors.googleNewsRss);
    restoreFetch();
  });

  await test('SEMUA sumber gagal → ok:false UNAVAILABLE (tidak ada fallback karangan)', async () => {
    resetAll();
    process.env.FINNHUB_API_KEY = 'TEST_FH';
    const { handler } = freshRequire(FN('news.js'));
    stubFetch([
      { match: 'finnhub.io/api/v1/news', status: 403, text: 'no', once: false },
      { match: 'news.google.com', status: 503, text: 'no', once: false },
    ]);
    const res = await handler(EVENT({ topic: 'macro' }));
    const b = bodyOf(res);
    assert.equal(b.ok, false);
    assert.equal(b.dataStatus, 'UNAVAILABLE');
    assert.ok(!res.body.toLowerCase().includes('bloomberg'), 'ada headline cache karangan');
    restoreFetch();
  });

  await test('RSS Google News diparse server-side (bukan via proxy CORS pihak ketiga)', async () => {
    resetAll();
    delete process.env.FINNHUB_API_KEY;
    const { handler } = freshRequire(FN('news.js'));
    const pub = new Date(Date.now() - 3600000).toUTCString();
    stubFetch([{ match: 'news.google.com', contentType: 'application/xml', text:
      `<rss><channel><item><title>Gold holds gains ahead of CPI - Reuters</title>` +
      `<link>https://news.test/a</link><pubDate>${pub}</pubDate></item></channel></rss>` }]);
    const b = bodyOf(await handler(EVENT({ topic: 'gold' })));
    assert.equal(b.items[0].source, 'Reuters');
    assert.equal(b.items[0].title, 'Gold holds gains ahead of CPI');
    assert.ok(!fetchLog.some((u) => u.includes('allorigins')), 'masih lewat proxy CORS publik');
    restoreFetch();
  });

  // =========================================================================
  section('G. intelfeed.js — data makro resmi, forecast tidak dikarang');

  await test('classifyRelease mengenali rilis high impact', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('intelfeed.js'));
    assert.equal(_internal.classifyRelease('Consumer Price Index').impact, 'high');
    assert.equal(_internal.classifyRelease('Employment Situation').impact, 'high');
    assert.equal(_internal.classifyRelease('Personal Income and Outlays').impact, 'high');
    assert.equal(_internal.classifyRelease('Producer Price Index').impact, 'medium');
    assert.equal(_internal.classifyRelease('Random Regional Survey'), null);
  });

  await test('num() memperlakukan "." FRED sebagai missing (null), bukan 0', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('intelfeed.js'));
    assert.equal(_internal.num('.'), null);
    assert.equal(_internal.num(''), null);
    assert.equal(_internal.num('3.12'), 3.12);
  });

  await test('tanpa FRED_API_KEY: errors terisi, tidak ada angka makro palsu', async () => {
    resetAll();
    delete process.env.FRED_API_KEY;
    const { handler } = freshRequire(FN('intelfeed.js'));
    stubFetch([{ match: 'ecb.europa.eu', status: 500, text: 'x', once: false }]);
    const b = bodyOf(await handler(EVENT()));
    assert.deepEqual(b.releases, {});
    assert.match(b.errors.releases, /FRED_API_KEY/);
    assert.equal(b.dataStatus, 'UNAVAILABLE');
    restoreFetch();
  });

  await test('seri FRED diparse; forecast di calendar SELALU null', async () => {
    resetAll();
    process.env.FRED_API_KEY = 'TEST_FRED';
    const { handler } = freshRequire(FN('intelfeed.js'));
    stubFetch([
      { match: /series_id=CPIAUCSL/, json: { observations: [
        { date: '2026-09-01', value: '3.10' }, { date: '2026-08-01', value: '3.40' }] } },
      { match: /series_id=PCEPI/, json: { observations: [{ date: '2026-08-01', value: '2.60' }, { date: '2026-07-01', value: '2.70' }] } },
      { match: /series_id=PAYEMS/, json: { observations: [{ date: '2026-09-01', value: '57' }, { date: '2026-08-01', value: '129' }] } },
      { match: /series_id=UNRATE/, json: { observations: [{ date: '2026-09-01', value: '4.2' }, { date: '2026-08-01', value: '4.3' }] } },
      { match: /series_id=DGS10/, json: { observations: [{ date: '2026-10-15', value: '4.05' }, { date: '2026-10-14', value: '.' }] } },
      { match: /series_id=DGS2/, json: { observations: [{ date: '2026-10-15', value: '3.35' }] } },
      { match: /series_id=DFEDTARU/, json: { observations: [{ date: '2026-10-15', value: '3.75' }] } },
      { match: /series_id=DFEDTARL/, json: { observations: [{ date: '2026-10-15', value: '3.50' }] } },
      { match: /releases\/dates/, json: { release_dates: [
        { release_id: 10, release_name: 'Consumer Price Index', date: '2026-10-13' },
        { release_id: 50, release_name: 'Employment Situation', date: '2026-11-06' },
        { release_id: 999, release_name: 'Obscure Survey', date: '2026-10-20' },
      ] } },
      { match: 'ecb.europa.eu', json: {
        dataSets: [{ series: { '0:0:0:0:0:0:0': { observations: { 0: [2.15] } } } }],
        structure: { dimensions: { observation: [{ values: [{ id: '2026-10-15' }] }] } },
      } },
    ]);
    const b = bodyOf(await handler(EVENT()));
    assert.equal(b.ok, true);
    assert.equal(b.releases.CPI.value, 3.1);
    assert.equal(b.releases.CPI.prev, 3.4);
    assert.equal(b.releases.CPI.refDate, '2026-09-01');
    assert.equal(b.releases.NFP.value, 57);
    assert.equal(b.releases.FEDTARGET.label, '3.50–3.75%');
    assert.equal(b.releases.DGS10.value, 4.05, 'nilai "." harus dilewati');
    assert.equal(b.ecb.mainRefinancingRate, 2.15);
    assert.equal(b.calendar.length, 2, 'rilis obscure harus difilter');
    assert.ok(b.calendar.every((c) => c.forecast === null), 'ada forecast yang dikarang!');
    assert.ok(b.calendar.every((c) => c.scheduleStatus === 'OFFICIAL'));
    assert.ok(b.calendar.every((c) => c.timeIsEstimated === true), 'jam harus ditandai estimasi');
    restoreFetch();
  });

  await test('sebagian seri gagal: yang berhasil tetap tersaji + error per-seri transparan', async () => {
    resetAll();
    process.env.FRED_API_KEY = 'TEST_FRED';
    const { handler } = freshRequire(FN('intelfeed.js'));
    stubFetch([
      { match: /series_id=CPIAUCSL/, json: { observations: [{ date: '2026-09-01', value: '3.10' }] } },
      { match: /series_id=/, status: 500, text: 'down', once: false },
      { match: /releases\/dates/, status: 500, text: 'down', once: false },
      { match: 'ecb.europa.eu', status: 500, text: 'down', once: false },
    ]);
    const b = bodyOf(await handler(EVENT()));
    assert.equal(b.releases.CPI.value, 3.1);
    assert.ok(Object.keys(b.errors).some((k) => k.startsWith('series:')));
    assert.ok(b.errors.calendar);
    restoreFetch();
  });

  // =========================================================================
  section('H. fedwatch.js — jadwal resmi vs probabilitas yang TIDAK tersedia');

  await test('jadwal FOMC 2026 = 8 rapat, status OFFICIAL_SCHEDULED', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('fedwatch.js'));
    const y2026 = _internal.FOMC_CALENDAR.filter((m) => m.id.startsWith('2026'));
    assert.equal(y2026.length, 8);
    assert.ok(y2026.every((m) => m.status === 'OFFICIAL_SCHEDULED'));
    // tanggal keputusan resmi (hari ke-2 rapat)
    assert.deepEqual(y2026.map((m) => m.id), [
      '2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17',
      '2026-07-29', '2026-09-16', '2026-10-28', '2026-12-09',
    ]);
  });

  await test('jadwal 2027 = 8 rapat, DITANDAI tentative (sesuai Fed)', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('fedwatch.js'));
    const y = _internal.FOMC_CALENDAR.filter((m) => m.id.startsWith('2027'));
    assert.equal(y.length, 8);
    assert.ok(y.every((m) => m.status === 'OFFICIAL_TENTATIVE'));
  });

  await test('2028 hanya 1 tanggal; 2029 & 2030 TIDAK ADA tanggal karangan', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('fedwatch.js'));
    assert.equal(_internal.FOMC_CALENDAR.filter((m) => m.id.startsWith('2028')).length, 1);
    assert.equal(_internal.FOMC_CALENDAR.filter((m) => m.id.startsWith('2029')).length, 0);
    assert.equal(_internal.FOMC_CALENDAR.filter((m) => m.id.startsWith('2030')).length, 0);
  });

  await test('probabilities null + alasan jelas (bukan persen karangan)', async () => {
    resetAll();
    process.env.FRED_API_KEY = 'TEST_FRED';
    const { handler } = freshRequire(FN('fedwatch.js'));
    stubFetch([
      { match: /series_id=DFEDTARU/, json: { observations: [{ date: '2026-10-15', value: '3.75' }] } },
      { match: /series_id=DFEDTARL/, json: { observations: [{ date: '2026-10-15', value: '3.50' }] } },
      { match: /series_id=DGS2/, json: { observations: [{ date: '2026-10-15', value: '3.20' }] } },
    ]);
    const b = bodyOf(await handler(EVENT()));
    assert.equal(b.probabilities, null);
    assert.equal(b.probabilitySource, 'NOT AVAILABLE');
    assert.match(b.probabilityReason, /Fed Funds futures/);
    assert.ok(b.meetings.every((m) => m.probabilities === null));
    assert.ok(b.meetings.every((m) => m.probabilityStatus === 'NOT AVAILABLE'));
    assert.equal(b.currentTarget.label, '3.50–3.75%');
    assert.deepEqual(b.coverage.unpublished, [2029, 2030]);
    assert.equal(b.coverage.officialThrough, 2027);
    restoreFetch();
  });

  await test('ratePathProxy berlabel PROXY, isProbability=false, ada keterbatasan', async () => {
    resetAll();
    const { _internal } = freshRequire(FN('fedwatch.js'));
    const p = _internal.buildRatePathProxy(
      { lower: 3.5, upper: 3.75 },
      { value: 3.0, date: '2026-10-15' }
    );
    assert.equal(p.isProbability, false);
    assert.equal(p.direction, 'EASING_EXPECTED');
    assert.equal(p.spreadBp, -62); // (3.00 - 3.625) * 100 = -62.5 → Math.round = -62
    assert.ok(p.limitations.length >= 3);
    assert.match(p.label, /PROXY/);

    const p2 = _internal.buildRatePathProxy({ lower: 3.5, upper: 3.75 }, { value: 4.2, date: 'x' });
    assert.equal(p2.direction, 'TIGHTENING_EXPECTED');
    const p3 = _internal.buildRatePathProxy({ lower: 3.5, upper: 3.75 }, { value: 3.65, date: 'x' });
    assert.equal(p3.direction, 'NEUTRAL');
    assert.equal(_internal.buildRatePathProxy(null, { value: 1, date: 'x' }), null);
  });

  await test('filter ?meeting= mengembalikan satu rapat saja', async () => {
    resetAll();
    process.env.FRED_API_KEY = 'TEST_FRED';
    const { handler } = freshRequire(FN('fedwatch.js'));
    stubFetch([
      { match: /series_id=DFEDTARU/, json: { observations: [{ date: '2026-10-15', value: '3.75' }] } },
      { match: /series_id=DFEDTARL/, json: { observations: [{ date: '2026-10-15', value: '3.50' }] } },
      { match: /series_id=DGS2/, json: { observations: [{ date: '2026-10-15', value: '3.20' }] } },
    ]);
    const b = bodyOf(await handler(EVENT({ meeting: '2026-12-09' })));
    assert.equal(b.meetings.length, 1);
    assert.equal(b.meetings[0].id, '2026-12-09');
    assert.equal(b.meetings[0].hasSEP, true);
    const bad = bodyOf(await handler(EVENT({ meeting: 'besok' })));
    assert.equal(bad.ok, false);
    restoreFetch();
  });

  await test('tanpa FRED_API_KEY: jadwal tetap tersaji, target rate NOT CONNECTED', async () => {
    resetAll();
    delete process.env.FRED_API_KEY;
    const { handler } = freshRequire(FN('fedwatch.js'));
    const b = bodyOf(await handler(EVENT()));
    assert.equal(b.ok, true);
    assert.ok(b.meetings.length >= 17);
    assert.equal(b.currentTarget, null);
    assert.match(b.errors.currentTarget, /FRED_API_KEY/);
    assert.match(b.dataStatusDetail, /NOT CONNECTED/);
  });

  // =========================================================================
  section('I. health.js — diagnostik tanpa membocorkan nilai env');

  await test('health melaporkan configured:boolean, bukan nilai key', async () => {
    resetAll();
    process.env.FINNHUB_API_KEY = 'RAHASIA_FH_123';
    delete process.env.FRED_API_KEY;
    const { handler } = freshRequire(FN('health.js'));
    const res = await handler(EVENT());
    const b = bodyOf(res);
    assert.ok(!res.body.includes('RAHASIA_FH_123'), 'nilai env bocor!');
    const fh = b.env.find((e) => e.name === 'FINNHUB_API_KEY');
    assert.equal(fh.configured, true);
    assert.equal(b.env.find((e) => e.name === 'FRED_API_KEY').configured, false);
    assert.ok(b.missingRequired.includes('FRED_API_KEY'));
    assert.equal(b.ready, false);
  });

  restoreFetch();

  console.log('\n' + '='.repeat(68));
  console.log(`UNIT TEST NETLIFY FUNCTIONS — ${passed} lulus, ${failed} gagal`);
  console.log('='.repeat(68));
  if (failed) {
    console.log('\nGAGAL:');
    failures.forEach((f) => console.log(' - ' + f.name + ': ' + f.message));
    process.exit(1);
  }
})().catch((err) => {
  console.error('\nFATAL:', err);
  process.exit(1);
});
