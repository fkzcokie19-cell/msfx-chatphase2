'use strict';
/**
 * Server statis + MOCK Netlify Functions, untuk pengujian browser.
 *
 * Dipakai tests/integration/browser.js. Fungsinya dua:
 *  1. menyajikan index.html lewat http:// (bukan file://) supaya perilakunya
 *     sama seperti di Netlify (fetch relatif, localStorage, CSP);
 *  2. mengembalikan respons /.netlify/functions/* yang BENTUKNYA SAMA dengan
 *     function sungguhan — sehingga uji ini sekaligus memeriksa KONTRAK
 *     antara frontend dan function (nama field, tipe, status).
 *
 * Mode respons bisa diatur lewat env MOCK_MODE:
 *   ok        — semua function sukses (default)
 *   nokey     — env var belum diset (503 / errors terisi)
 *   down      — semua function error (502)
 *
 * Jalankan sendiri: node tests/integration/server.js  (port 8787)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const PORT = parseInt(process.env.PORT || '8787', 10);
const DEFAULT_MODE = process.env.MOCK_MODE || 'ok';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const nowIso = () => new Date().toISOString();
const meta = () => ({ cached: false, ageSeconds: 0, stale: false, ttlSeconds: 60, servedAt: nowIso() });

const QUOTES = {
  'EUR/USD': 1.1379, 'GBP/USD': 1.33, 'USD/JPY': 163.68,
  'WTI/USD': 79.5, 'BRENT/USD': 84.1, 'SPX': 7650.3,
  'XAU/USD': 4151.6, 'NDX': 24100, 'VIX': 17.4, 'US10Y': 4.05, 'US2Y': 3.35,
};

function fnResponse(name, qs, modeOverride) {
  const MODE = modeOverride || DEFAULT_MODE;
  if (MODE === 'down') return [502, { ok: false, error: 'mock: provider down', dataStatus: 'UNAVAILABLE', servedAt: nowIso() }];

  if (name === 'quote') {
    const sym = String(qs.get('symbol') || '').toUpperCase();
    if (!sym) return [400, { ok: false, error: 'Parameter "symbol" wajib diisi.' }];
    if (!(sym in QUOTES)) return [400, { ok: false, error: `Symbol "${sym}" tidak ada di allowlist server.` }];
    if (MODE === 'nokey') return [503, { ok: false, error: 'TWELVE_DATA_API_KEY belum diset di environment Netlify.', dataStatus: 'NOT CONFIGURED' }];
    const px = QUOTES[sym];
    return [200, {
      ok: true, symbol: sym, price: px, changePercent: 0.21, previousClose: px * 0.9979,
      currency: 'USD', isMarketOpen: true, provider: 'Twelve Data',
      providerTimestamp: nowIso(), fetchedAt: nowIso(), dataStatus: 'LIVE',
      instrumentNote: 'mock', meta: meta(),
    }];
  }

  if (name === 'cryptoquote') {
    const sym = String(qs.get('symbol') || '').toUpperCase();
    const allowed = ['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'BINANCE:SOLUSDT'];
    if (!allowed.includes(sym)) return [400, { ok: false, error: `Symbol "${sym}" tidak ada di allowlist server.` }];
    if (MODE === 'nokey') return [503, { ok: false, error: 'FINNHUB_API_KEY belum diset di environment Netlify.', dataStatus: 'NOT CONFIGURED' }];
    const px = sym.includes('BTC') ? 63930 : sym.includes('ETH') ? 1880 : 76.93;
    return [200, {
      ok: true, symbol: sym, price: px, previousClose: px * 0.997, changePercent: 0.3,
      high: px * 1.01, low: px * 0.99, providerTimestamp: nowIso(), fetchedAt: nowIso(),
      provider: 'Finnhub', dataStatus: 'LIVE', meta: meta(),
    }];
  }

  if (name === 'news') {
    if (MODE === 'nokey') {
      return [200, {
        ok: true, topic: qs.get('topic') || 'forex', count: 1,
        items: [{ title: 'Google News RSS masih jalan tanpa API key', link: 'https://example.test/a', source: 'Example Wire', publishedAt: nowIso(), provider: 'Google News RSS' }],
        providers: ['Google News RSS'], sourceErrors: { finnhub: 'FINNHUB_API_KEY belum diset' },
        dataStatus: 'LIVE FEED', note: 'mock', meta: meta(),
      }];
    }
    const t = qs.get('topic') || 'forex';
    const items = [
      { title: 'Gold holds gains as traders weigh Fed path', link: 'https://example.test/1', source: 'Example Wire', publishedAt: nowIso(), provider: 'Finnhub' },
      { title: 'Dollar steadies ahead of CPI release', link: 'https://example.test/2', source: 'Example Daily', publishedAt: new Date(Date.now() - 36e5).toISOString(), provider: 'Google News RSS' },
      { title: 'FOMC minutes show split on inflation outlook', link: 'https://example.test/3', source: 'Example Post', publishedAt: new Date(Date.now() - 72e5).toISOString(), provider: 'Finnhub' },
    ];
    return [200, { ok: true, topic: t, count: items.length, items, providers: ['Finnhub', 'Google News RSS'], sourceErrors: {}, dataStatus: 'LIVE FEED', note: 'mock', meta: meta() }];
  }

  if (name === 'intelfeed') {
    if (MODE === 'nokey') {
      return [200, {
        ok: true, releases: {}, calendar: [], ecb: null,
        errors: { releases: 'FRED_API_KEY belum diset di environment Netlify', calendar: 'FRED_API_KEY belum diset di environment Netlify' },
        builtAt: nowIso(), dataStatus: 'UNAVAILABLE', notes: [], meta: meta(),
      }];
    }
    const mk = (v, prev, ref, units, series) => ({ value: v, prev, refDate: ref, prevRefDate: ref, units, series, label: series, source: 'mock via FRED', dataStatus: 'OFFICIAL (FRED)' });
    return [200, {
      ok: true,
      releases: {
        CPI: mk(3.1, 3.4, '2026-09-01', 'percent_change_yoy', 'CPIAUCSL'),
        PCE: mk(2.6, 2.7, '2026-08-01', 'percent_change_yoy', 'PCEPI'),
        NFP: mk(57, 129, '2026-09-01', 'change_thousands', 'PAYEMS'),
        UNRATE: mk(4.2, 4.3, '2026-09-01', 'level', 'UNRATE'),
        DGS10: mk(4.05, 4.02, '2026-10-15', 'level', 'DGS10'),
        DGS2: mk(3.35, 3.38, '2026-10-15', 'level', 'DGS2'),
        FEDUP: mk(3.75, 3.75, '2026-10-15', 'level', 'DFEDTARU'),
        FEDLO: mk(3.5, 3.5, '2026-10-15', 'level', 'DFEDTARL'),
        FEDTARGET: { lower: 3.5, upper: 3.75, label: '3.50–3.75%', refDate: '2026-10-15', source: 'mock', dataStatus: 'OFFICIAL (FRED)' },
      },
      calendar: [
        { country: 'US', title: 'CPI (Consumer Price Index)', releaseName: 'Consumer Price Index', date: '2026-11-12T12:30:00Z', dateOnly: '2026-11-12', timeIsEstimated: true, impact: 'high', forecast: null, previous: null, scheduleStatus: 'OFFICIAL', source: 'FRED release dates (ALFRED)' },
        { country: 'US', title: 'Employment Situation (NFP & Unemployment)', releaseName: 'Employment Situation', date: '2026-11-06T12:30:00Z', dateOnly: '2026-11-06', timeIsEstimated: true, impact: 'high', forecast: null, previous: null, scheduleStatus: 'OFFICIAL', source: 'FRED release dates (ALFRED)' },
      ],
      ecb: { mainRefinancingRate: 2.15, refDate: '2026-10-15', source: 'mock ECB', dataStatus: 'OFFICIAL (ECB)' },
      errors: {}, builtAt: nowIso(), dataStatus: 'OFFICIAL', notes: [], meta: meta(),
    }];
  }

  if (name === 'fedwatch') {
    const cal = [
      ['2026-01-28', 'Jan 2026', '27–28 Januari 2026', false, 'OFFICIAL_SCHEDULED'],
      ['2026-10-28', 'Okt 2026', '27–28 Oktober 2026', false, 'OFFICIAL_SCHEDULED'],
      ['2026-12-09', 'Des 2026', '8–9 Desember 2026', true, 'OFFICIAL_SCHEDULED'],
      ['2027-01-27', 'Jan 2027', '26–27 Januari 2027', false, 'OFFICIAL_TENTATIVE'],
      ['2028-01-26', 'Jan 2028', '25–26 Januari 2028', false, 'OFFICIAL_ANNOUNCED'],
    ];
    const target = MODE === 'nokey' ? null : { lower: 3.5, upper: 3.75, label: '3.50–3.75%', refDate: '2026-10-15', source: 'mock', dataStatus: 'OFFICIAL' };
    return [200, {
      ok: true,
      meetings: cal.map(([id, label, dateFull, sep, st]) => ({
        id, label, dateFull, decisionDate: id, hasSEP: sep, scheduleStatus: st,
        isPast: new Date(id + 'T23:59:59Z').getTime() < Date.now(),
        probabilities: null, futuresPrice: null,
        currentTarget: target ? target.label : null, probabilityStatus: 'NOT AVAILABLE',
      })),
      upcoming: [], coverage: {
        requestedThrough: 2030, officialThrough: 2027, partial: 2028, unpublished: [2029, 2030],
        years: [
          { year: 2028, status: 'PARTIALLY_PUBLISHED', note: 'Hanya rapat 25–26 Januari 2028 yang sudah diumumkan Federal Reserve.' },
          { year: 2029, status: 'NOT_PUBLISHED', note: 'Federal Reserve belum mempublikasikan kalender FOMC 2029.' },
          { year: 2030, status: 'NOT_PUBLISHED', note: 'Federal Reserve belum mempublikasikan kalender FOMC 2030.' },
        ],
        source: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', retrievedAt: '2026-10-16',
      },
      currentTarget: target,
      probabilities: null,
      probabilitySource: 'NOT AVAILABLE',
      probabilityReason: 'Implied probability memerlukan harga 30-Day Fed Funds futures (CME ZQ).',
      ratePathProxy: MODE === 'nokey' ? null : {
        label: 'RATE PATH PROXY (US2Y vs Fed target midpoint)', direction: 'EASING_EXPECTED',
        spreadBp: -27, us2y: 3.35, us2yRefDate: '2026-10-15', targetMidpoint: 3.625,
        method: 'mock', isProbability: false,
        limitations: ['BUKAN implied probability CME FedWatch.', 'Hanya arah agregat ~2 tahun.', 'Mengandung term premium.'],
      },
      errors: MODE === 'nokey' ? { currentTarget: 'FRED_API_KEY belum diset' } : {},
      builtAt: nowIso(),
      dataStatus: 'PARTIALLY AVAILABLE',
      dataStatusDetail: 'mock',
      meta: meta(),
    }];
  }

  if (name === 'entitlement') {
    // Role yang disajikan mock bisa diatur lewat env MOCK_ROLE supaya uji
    // browser bisa memeriksa tampilan member vs premium vs admin.
    const role = modeOverride === 'noauth' ? null : (process.env.MOCK_ROLE || 'member');
    if (!role) return [401, { ok: false, error: 'Perlu login.', code: 'no_token', authRequired: true }];

    /* Kebijakan diambil dari modul ASLI, tidak disalin ke sini.
       Sebelumnya blok ini punya salinan RANK+POLICY sendiri. Akibatnya uji
       browser menguji kebijakan tiruan, bukan kebijakan yang benar-benar
       dijalankan di produksi — begitu keduanya berbeda (dan itu baru saja
       terjadi saat gate premium dimatikan), tesnya jadi hijau untuk hal
       yang salah. Sekarang satu sumber kebenaran, sama seperti runtime. */
    const ent = require('../../../netlify/functions/_lib/entitlements');
    const features = ent.grantsFor(role);
    return [200, {
      ok: true, uid: 'testuid1', email: 'tester@msfx.test', emailVerified: true,
      role, roleLabel: ent.ROLE_LABEL[role] || role, roleSource: 'custom_claim', roleWarning: null,
      openAccess: ent.openAccessEnabled(),
      effectiveRole: ent.effectiveRole(role),
      openAccessTier: ent.OPEN_ACCESS_TIER,
      adminOnlyFeatures: ent.ADMIN_ONLY_FEATURES,
      accessNote: ent.openAccessEnabled()
        ? 'Gate premium internal Terminal dimatikan untuk tahap pengujian mandiri (TERMINAL_OPEN_ACCESS). Role asli Anda tidak diubah. Fitur admin tetap khusus admin, dan akun yang dinonaktifkan tetap tidak memiliki akses.'
        : 'Kebijakan membership normal berlaku.',
      features, policy: ent.FEATURE_POLICY, validRoles: ent.VALID_ROLES,
      note: 'mock', meta: meta(),
    }];
  }

  if (name === 'health') {
    /* `auth.projectId` ikut ditiru supaya panel diagnostik bisa diuji
       membandingkan project browser vs server. Default-nya cocok dengan
       config frontend; env MOCK_SERVER_PROJECT_ID dipakai uji untuk
       mensimulasikan env var Netlify yang masih menunjuk project lama —
       kegagalan migrasi yang paling sering terjadi dan paling menyesatkan
       gejalanya (login sukses, semua data 401). */
    const serverPid = process.env.MOCK_SERVER_PROJECT_ID || 'msfx-terminal-pro2';
    return [200, {
      ok: true, service: 'mock', node: process.version, functions: [], env: [],
      missingRequired: [], ready: MODE === 'ok', cache: {},
      auth: {
        enforced: true,
        projectIdConfigured: serverPid !== '',
        projectId: serverPid || null,
        warning: null,
      },
      meta: meta(),
    }];
  }

  return [404, { ok: false, error: 'function tidak dikenal: ' + name }];
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = decodeURIComponent(u.pathname);

  const fnMatch = p.match(/^\/(?:\.netlify\/functions|api)\/([a-z]+)$/i);
  if (fnMatch) {
    const [code, body] = fnResponse(fnMatch[1].toLowerCase(), u.searchParams);
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
    return;
  }

  const rel = p === '/' ? '/index.html' : p;
  const file = path.join(ROOT, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404');
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log(`mock server: http://127.0.0.1:${PORT} (MOCK_MODE=${DEFAULT_MODE})`));
}

module.exports = { server, PORT, fnResponse };
