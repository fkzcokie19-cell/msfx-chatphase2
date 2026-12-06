'use strict';
/**
 * VERIFIKASI PROVIDER SUNGGUHAN — jalankan SETELAH deploy (atau lokal dengan
 * API key nyata di environment).
 *
 * Ini SATU-SATUNYA skrip di repo ini yang benar-benar memukul jaringan
 * provider. Semua test lain memakai respons yang disimulasikan supaya
 * deterministik dan tidak menghabiskan kuota.
 *
 * Dua cara pakai:
 *
 *  A. Uji endpoint provider LANGSUNG (butuh API key di environment):
 *       export TWELVE_DATA_API_KEY=...  FINNHUB_API_KEY=...  FRED_API_KEY=...
 *       node tests/integration/providers.js
 *
 *  B. Uji SITUS YANG SUDAH DI-DEPLOY (tanpa perlu key di mesin Anda —
 *     ini cara yang direkomendasikan karena sekaligus membuktikan env var
 *     Netlify sudah benar):
 *       node tests/integration/providers.js https://msfx-terminal-pro2.netlify.app
 *
 * Skrip ini TIDAK PERNAH mencetak nilai API key.
 */

const SITE = process.argv[2] ? process.argv[2].replace(/\/$/, '') : null;
const TIMEOUT = 15000;

let pass = 0, fail = 0, skip = 0;
const rows = [];

function redact(u) {
  return String(u).replace(/([?&](?:token|apikey|api_key)=)[^&]+/gi, '$1REDACTED');
}

async function hit(label, url, check, { optional = false } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'MSFX-Terminal-Pro2/verify' } });
    clearTimeout(t);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* mungkin XML/HTML */ }
    const ms = Date.now() - started;
    const verdict = check({ status: res.status, json, text });
    if (verdict === true) {
      pass++; rows.push([label, 'OK', res.status, ms + 'ms', '']);
      console.log(`  ✓ ${label} — HTTP ${res.status}, ${ms}ms`);
    } else {
      if (optional) { skip++; rows.push([label, 'SKIP', res.status, ms + 'ms', String(verdict)]); console.log(`  ○ ${label} — ${verdict}`); }
      else { fail++; rows.push([label, 'GAGAL', res.status, ms + 'ms', String(verdict)]); console.log(`  ✗ ${label} — HTTP ${res.status}: ${verdict}`); }
    }
  } catch (e) {
    clearTimeout(t);
    const msg = (e && e.name === 'AbortError') ? `timeout >${TIMEOUT}ms` : (e.message || String(e));
    if (optional) { skip++; console.log(`  ○ ${label} — ${msg}`); rows.push([label, 'SKIP', '-', '-', msg]); }
    else { fail++; console.log(`  ✗ ${label} — ${msg}`); rows.push([label, 'GAGAL', '-', '-', msg]); }
  }
}

function needKey(name) {
  const v = process.env[name];
  if (!v) { skip++; console.log(`  ○ (lewat) ${name} belum diset di environment`); return null; }
  return v;
}

(async () => {
  console.log(SITE
    ? `VERIFIKASI PROVIDER lewat situs ter-deploy: ${SITE}\n`
    : 'VERIFIKASI PROVIDER langsung (butuh API key di environment)\n');

  if (SITE) {
    // ---------------- Mode B: lewat Netlify Functions ----------------
    console.log('A. Konfigurasi');
    await hit('health — semua env var wajib terisi', `${SITE}/.netlify/functions/health`,
      ({ json }) => {
        if (!json || json.ok !== true) return 'respons tidak ok';
        if (!json.ready) return 'env var belum lengkap: ' + (json.missingRequired || []).join(', ');
        return true;
      });

    console.log('\nB. Harga');
    for (const sym of ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD']) {
      await hit(`quote ${sym}`, `${SITE}/.netlify/functions/quote?symbol=${encodeURIComponent(sym)}`,
        ({ json }) => {
          if (!json) return 'bukan JSON';
          if (json.ok !== true) return json.error || 'ok:false';
          if (typeof json.price !== 'number' || !(json.price > 0)) return 'price tidak valid: ' + json.price;
          if (!['LIVE', 'DELAYED', 'STALE'].includes(json.dataStatus)) return 'dataStatus: ' + json.dataStatus;
          return true;
        });
    }
    for (const sym of ['SPX', 'NDX', 'VIX', 'US10Y', 'US2Y']) {
      await hit(`quote ${sym} (opsional — sering butuh plan berbayar)`,
        `${SITE}/.netlify/functions/quote?symbol=${encodeURIComponent(sym)}`,
        ({ json }) => (json && json.ok === true && typeof json.price === 'number') ? true
          : 'tidak tersedia di plan ini: ' + ((json && json.error) || '?'),
        { optional: true });
    }
    await hit('cryptoquote BTC', `${SITE}/.netlify/functions/cryptoquote?symbol=BINANCE:BTCUSDT`,
      ({ json }) => (json && json.ok === true && json.price > 0) ? true : ((json && json.error) || 'gagal'));

    console.log('\nC. Keamanan proxy');
    await hit('quote menolak simbol di luar allowlist', `${SITE}/.netlify/functions/quote?symbol=AAPL`,
      ({ status, json }) => (status === 400 && json && /allowlist/i.test(json.error || '')) ? true : 'seharusnya ditolak 400');
    await hit('cryptoquote menolak OANDA (berbayar)', `${SITE}/.netlify/functions/cryptoquote?symbol=OANDA:XAU_USD`,
      ({ status }) => status === 400 ? true : 'seharusnya ditolak 400');

    console.log('\nD. Makro');
    await hit('intelfeed — seri FRED terisi', `${SITE}/.netlify/functions/intelfeed`,
      ({ json }) => {
        if (!json || json.ok !== true) return 'respons tidak ok';
        const r = json.releases || {};
        const need = ['CPI', 'NFP', 'UNRATE', 'FEDTARGET'];
        const missing = need.filter((k) => !r[k]);
        if (missing.length) return 'seri hilang: ' + missing.join(',') + ' — errors: ' + JSON.stringify(json.errors || {});
        if (!Array.isArray(json.calendar) || !json.calendar.length) return 'kalender kosong';
        const withForecast = json.calendar.filter((c) => c.forecast !== null);
        if (withForecast.length) return 'ADA forecast yang terisi — seharusnya selalu null';
        return true;
      });
    await hit('intelfeed — ECB MRR', `${SITE}/.netlify/functions/intelfeed`,
      ({ json }) => (json && json.ecb && typeof json.ecb.mainRefinancingRate === 'number')
        ? true : 'ECB tidak terisi: ' + JSON.stringify((json && json.errors && json.errors.ecb) || ''), { optional: true });

    await hit('fedwatch — jadwal + probabilitas jujur', `${SITE}/.netlify/functions/fedwatch`,
      ({ json }) => {
        if (!json || json.ok !== true) return 'respons tidak ok';
        if (!Array.isArray(json.meetings) || json.meetings.length < 17) return 'jadwal kurang: ' + (json.meetings || []).length;
        if (json.probabilities !== null) return 'probabilities HARUS null (tidak ada sumber gratis)';
        if (json.probabilitySource !== 'NOT AVAILABLE') return 'probabilitySource: ' + json.probabilitySource;
        if (!json.currentTarget) return 'currentTarget kosong — FRED_API_KEY bermasalah?';
        if (!json.coverage || !Array.isArray(json.coverage.unpublished)) return 'coverage tidak lengkap';
        return true;
      });

    console.log('\nE. Berita');
    await hit('news forex — ada item dengan timestamp', `${SITE}/.netlify/functions/news?topic=forex&limit=8`,
      ({ json }) => {
        if (!json || json.ok !== true) return (json && json.error) || 'gagal';
        if (!json.items.length) return 'tidak ada item';
        const bad = json.items.filter((i) => !i.publishedAt || !i.title || !i.link);
        if (bad.length) return bad.length + ' item tanpa timestamp/judul/link';
        return true;
      });

    console.log('\nF. Kebocoran secret pada respons');
    for (const fn of ['quote?symbol=EUR/USD', 'cryptoquote?symbol=BINANCE:BTCUSDT', 'intelfeed', 'fedwatch', 'news?topic=forex', 'health']) {
      await hit(`${fn.split('?')[0]} tidak membocorkan key`, `${SITE}/.netlify/functions/${fn}`,
        ({ text }) => {
          const keys = ['TWELVE_DATA_API_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY']
            .map((n) => process.env[n]).filter(Boolean);
          const leaked = keys.filter((k) => text.includes(k));
          if (leaked.length) return 'API KEY BOCOR DI RESPONS';
          if (/apikey=[A-Za-z0-9]{10,}|token=[A-Za-z0-9]{10,}/i.test(text)) return 'ada query string berisi key';
          return true;
        });
    }

  } else {
    // ---------------- Mode A: langsung ke provider ----------------
    console.log('A. Tanpa API key');
    await hit('gold-api.com — XAU spot', 'https://api.gold-api.com/price/XAU',
      ({ json }) => (json && Number(json.price) > 0) ? true : 'price tidak valid');
    await hit('Binance futures — premiumIndex BTC', 'https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT',
      ({ json }) => (json && json.markPrice) ? true : 'markPrice tidak ada', { optional: true });
    await hit('ECB Data Portal — MRR', 'https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.MRR_FR.LEV?lastNObservations=1&format=jsondata',
      ({ json }) => (json && json.dataSets) ? true : 'struktur tidak dikenali', { optional: true });
    await hit('Google News RSS', 'https://news.google.com/rss/search?q=gold%20price&hl=en-US&gl=US&ceid=US:en',
      ({ text }) => /<item>/.test(text) ? true : 'tidak ada <item>', { optional: true });

    console.log('\nB. Butuh API key');
    const td = needKey('TWELVE_DATA_API_KEY');
    if (td) {
      for (const sym of ['EUR/USD', 'XAU/USD']) {
        await hit(`Twelve Data ${sym}`, `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(sym)}&apikey=${td}`,
          ({ json }) => {
            if (!json) return 'bukan JSON';
            if (json.status === 'error') return json.message;
            return Number(json.close) > 0 ? true : 'close tidak valid';
          });
      }
      for (const sym of ['SPX', 'US10Y']) {
        await hit(`Twelve Data ${sym} (opsional)`, `https://api.twelvedata.com/quote?symbol=${sym}&apikey=${td}`,
          ({ json }) => (json && json.status !== 'error' && Number(json.close) > 0) ? true
            : ((json && json.message) || 'tidak tersedia'), { optional: true });
      }
    }
    const fh = needKey('FINNHUB_API_KEY');
    if (fh) {
      await hit('Finnhub BTC quote', `https://finnhub.io/api/v1/quote?symbol=BINANCE:BTCUSDT&token=${fh}`,
        ({ json }) => (json && Number(json.c) > 0) ? true : 'c=0 (simbol tidak didukung plan ini)');
      await hit('Finnhub news forex', `https://finnhub.io/api/v1/news?category=forex&token=${fh}`,
        ({ json }) => (Array.isArray(json) && json.length) ? true : 'kosong');
      await hit('Finnhub economic calendar (diharapkan GAGAL di free tier)',
        `https://finnhub.io/api/v1/calendar/economic?from=2026-10-01&to=2026-10-31&token=${fh}`,
        ({ status }) => (status === 401 || status === 403)
          ? true
          : `HTTP ${status} — ternyata tersedia; kalau begitu plan Anda berbayar`, { optional: true });
    }
    const fred = needKey('FRED_API_KEY');
    if (fred) {
      for (const [id, units] of [['CPIAUCSL', 'pc1'], ['PAYEMS', 'chg'], ['DFEDTARU', 'lin'], ['DGS2', 'lin']]) {
        await hit(`FRED ${id}`, `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${fred}&file_type=json&units=${units}&sort_order=desc&limit=3`,
          ({ json }) => {
            const obs = json && json.observations;
            if (!Array.isArray(obs) || !obs.length) return 'tidak ada observasi';
            const val = obs.find((o) => o.value !== '.');
            return val ? true : 'semua observasi kosong (".")';
          });
      }
      await hit('FRED release dates', `https://api.stlouisfed.org/fred/releases/dates?api_key=${fred}&file_type=json&limit=20&sort_order=asc`,
        ({ json }) => (json && Array.isArray(json.release_dates) && json.release_dates.length) ? true : 'kosong');
    }
  }

  console.log('\n' + '='.repeat(68));
  console.log(`VERIFIKASI PROVIDER — ${pass} OK, ${fail} gagal, ${skip} dilewat/opsional`);
  console.log('='.repeat(68));
  if (fail) {
    console.log('\nYang gagal harus ditindaklanjuti sebelum modul terkait dianggap LIVE VERIFIED.');
    console.log('Perbarui docs/MODULE_STATUS.md sesuai hasil nyata ini.');
  }
  process.exit(fail ? 1 : 0);
})();
