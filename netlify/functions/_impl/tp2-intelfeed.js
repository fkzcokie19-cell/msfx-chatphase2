'use strict';
/**
 * GET /.netlify/functions/intelfeed
 *
 * Satu endpoint agregat untuk Macro / Fundamental / MSFX Intel:
 *
 *   {
 *     ok: true,
 *     releases: {                     // angka makro AKTUAL dari sumber resmi
 *       CPI:    { value, prev, refDate, units, series, source },
 *       PCE:    {...}, NFP: {...}, UNRATE: {...},
 *       FEDTARGET: { lower, upper, refDate },
 *       DGS10:  {...}, DGS2: {...}
 *     },
 *     calendar: [                     // JADWAL RESMI rilis (bukan forecast)
 *       { country:'US', title, date, impact, forecast:null, previous:null,
 *         scheduleStatus:'OFFICIAL', source:'FRED release dates' }
 *     ],
 *     ecb: { mainRefinancingRate, refDate } | null,
 *     errors: { ... }                 // per-sumber, transparan
 *   }
 *
 * PRINSIP (DIRECTIVE §9):
 *  - Angka makro HANYA dari sumber resmi (FRED = Federal Reserve Bank of
 *    St. Louis, yang me-mirror BLS/BEA/Board of Governors; ECB Data Portal).
 *  - FRED TIDAK menyediakan consensus forecast. Jadi `forecast` SELALU null
 *    di sini — bukan diisi angka tebakan. Modul "surprise vs forecast" di
 *    frontend otomatis tidak aktif untuk entri ini (lihat surprise(): butuh
 *    estimate != null), dan itu memang perilaku yang benar.
 *  - Semua nilai disertai refDate (periode acuan) supaya tidak terlihat
 *    seperti data real-time padahal data bulanan.
 */

const { fetchJson } = require('../_lib/http');
const { withCache } = require('../_lib/cache');
const { ok, fail, guard } = require('../_lib/respond');

const FRED = 'https://api.stlouisfed.org/fred';
const TTL_MS = 30 * 60 * 1000; // data makro bulanan/harian — 30 menit lebih dari cukup
const STALE_MS = 6 * 60 * 60 * 1000;

/**
 * Seri FRED yang dipakai.
 *  units=pc1 → percent change from year ago (YoY %)
 *  units=chg → change from previous period (PAYEMS dalam ribuan orang)
 *  units=lin → level apa adanya
 * Frontend (relDriver) mengharapkan: CPI/PCE dalam persen, NFP dalam ribuan,
 * UNRATE dalam persen. Unit di bawah dipilih supaya cocok dengan itu.
 */
const SERIES = {
  CPI:    { id: 'CPIAUCSL',  units: 'pc1', label: 'CPI YoY %',            origin: 'BLS via FRED' },
  PCE:    { id: 'PCEPI',     units: 'pc1', label: 'PCE Price Index YoY %', origin: 'BEA via FRED' },
  NFP:    { id: 'PAYEMS',    units: 'chg', label: 'Nonfarm Payrolls Δ (ribu)', origin: 'BLS via FRED' },
  UNRATE: { id: 'UNRATE',    units: 'lin', label: 'Unemployment Rate %',  origin: 'BLS via FRED' },
  DGS10:  { id: 'DGS10',     units: 'lin', label: 'US 10Y Treasury Yield %', origin: 'US Treasury via FRED' },
  DGS2:   { id: 'DGS2',      units: 'lin', label: 'US 2Y Treasury Yield %',  origin: 'US Treasury via FRED' },
  FEDUP:  { id: 'DFEDTARU',  units: 'lin', label: 'Fed Funds Target Upper %', origin: 'Fed Board via FRED' },
  FEDLO:  { id: 'DFEDTARL',  units: 'lin', label: 'Fed Funds Target Lower %', origin: 'Fed Board via FRED' },
};

/** Rilis FRED yang dianggap high/medium impact untuk pasar FX/Gold. */
const IMPACT_RULES = [
  { re: /consumer price index/i,                   impact: 'high',   title: 'CPI (Consumer Price Index)' },
  { re: /employment situation/i,                   impact: 'high',   title: 'Employment Situation (NFP & Unemployment)' },
  { re: /personal income and outlays/i,            impact: 'high',   title: 'Personal Income & Outlays (PCE)' },
  { re: /gross domestic product/i,                 impact: 'high',   title: 'GDP' },
  { re: /producer price index/i,                   impact: 'medium', title: 'PPI (Producer Price Index)' },
  { re: /retail sales|advance monthly sales/i,     impact: 'medium', title: 'Retail Sales' },
  { re: /job openings/i,                           impact: 'medium', title: 'JOLTS Job Openings' },
  { re: /industrial production/i,                  impact: 'medium', title: 'Industrial Production' },
  { re: /h\.4\.1|factors affecting reserve/i,      impact: 'medium', title: 'Fed Balance Sheet (H.4.1)' },
  { re: /beige book/i,                             impact: 'medium', title: 'FOMC Beige Book' },
];

function classifyRelease(name) {
  const r = IMPACT_RULES.find((x) => x.re.test(name));
  return r ? { impact: r.impact, title: r.title } : null;
}

function num(v) {
  if (v === '.' || v == null || v === '') return null; // FRED memakai "." untuk missing
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

async function fredSeries(key, apiKey) {
  const s = SERIES[key];
  const url =
    `${FRED}/series/observations?series_id=${s.id}` +
    `&api_key=${encodeURIComponent(apiKey)}&file_type=json` +
    `&units=${s.units}&sort_order=desc&limit=6`;
  const j = await fetchJson(url, { timeoutMs: 9000, retries: 1 });
  const obs = (j && j.observations) || [];
  const valid = obs.map((o) => ({ date: o.date, value: num(o.value) })).filter((o) => o.value !== null);
  if (!valid.length) throw new Error(`${s.id}: tidak ada observasi valid dari FRED`);
  return {
    value: valid[0].value,
    prev: valid.length > 1 ? valid[1].value : null,
    refDate: valid[0].date,
    prevRefDate: valid.length > 1 ? valid[1].date : null,
    units: s.units === 'pc1' ? 'percent_change_yoy' : s.units === 'chg' ? 'change_thousands' : 'level',
    series: s.id,
    label: s.label,
    source: s.origin,
    dataStatus: 'OFFICIAL (FRED)',
  };
}

async function fredCalendar(apiKey) {
  const today = new Date();
  const start = new Date(today.getTime() - 7 * 86400000).toISOString().slice(0, 10);
  const end = new Date(today.getTime() + 45 * 86400000).toISOString().slice(0, 10);
  const url =
    `${FRED}/releases/dates?api_key=${encodeURIComponent(apiKey)}&file_type=json` +
    `&realtime_start=${start}&realtime_end=${end}` +
    `&include_release_dates_with_no_data=true&sort_order=asc&limit=1000`;
  const j = await fetchJson(url, { timeoutMs: 10000, retries: 1 });
  const rows = (j && j.release_dates) || [];

  const out = [];
  const seen = new Set();
  for (const r of rows) {
    const c = classifyRelease(String(r.release_name || ''));
    if (!c) continue;
    // FRED hanya memberi tanggal (bukan jam). Rilis BLS/BEA standar 08:30 ET.
    // Ditandai timeIsEstimated:true supaya tidak diklaim sebagai jam resmi.
    const dedupKey = c.title + '|' + r.date;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push({
      country: 'US',
      title: c.title,
      releaseName: r.release_name,
      date: r.date + 'T12:30:00Z', // 08:30 ET = 12:30/13:30 UTC tergantung DST
      dateOnly: r.date,
      timeIsEstimated: true,
      impact: c.impact,
      forecast: null, // FRED tidak menyediakan consensus — JANGAN dikarang
      previous: null,
      scheduleStatus: 'OFFICIAL',
      source: 'FRED release dates (ALFRED)',
    });
  }
  return out.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

/** ECB Main Refinancing Operations rate — gratis, tanpa API key. */
async function ecbMrr() {
  const url =
    'https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.MRR_FR.LEV' +
    '?lastNObservations=1&format=jsondata';
  const j = await fetchJson(url, { timeoutMs: 9000, retries: 1 });
  const ds = j && j.dataSets && j.dataSets[0];
  const series = ds && ds.series && Object.values(ds.series)[0];
  const obsObj = series && series.observations;
  if (!obsObj) throw new Error('ECB: struktur dataSets tidak dikenali');
  const idx = Object.keys(obsObj)[0];
  const value = num(obsObj[idx] && obsObj[idx][0]);
  if (value === null) throw new Error('ECB: nilai observasi tidak numerik');
  let refDate = null;
  try {
    const dim = j.structure.dimensions.observation[0].values;
    refDate = dim[parseInt(idx, 10)] ? dim[parseInt(idx, 10)].id : null;
  } catch (e) { /* refDate opsional */ }
  return {
    mainRefinancingRate: value,
    refDate,
    source: 'ECB Data Portal (FM/D.U2.EUR.4F.KR.MRR_FR.LEV)',
    dataStatus: 'OFFICIAL (ECB)',
  };
}

async function build() {
  const apiKey = process.env.FRED_API_KEY;
  const errors = {};
  const releases = {};
  let calendar = [];
  let ecb = null;

  if (!apiKey) {
    errors.releases = 'FRED_API_KEY belum diset di environment Netlify';
    errors.calendar = 'FRED_API_KEY belum diset di environment Netlify';
  } else {
    const keys = Object.keys(SERIES);
    const settled = await Promise.allSettled(keys.map((k) => fredSeries(k, apiKey)));
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') releases[keys[i]] = s.value;
      else errors['series:' + keys[i]] = s.reason && s.reason.message;
    });

    // Gabungkan target range Fed jadi satu objek yang enak dipakai UI.
    if (releases.FEDUP && releases.FEDLO) {
      releases.FEDTARGET = {
        lower: releases.FEDLO.value,
        upper: releases.FEDUP.value,
        label: `${releases.FEDLO.value.toFixed(2)}–${releases.FEDUP.value.toFixed(2)}%`,
        refDate: releases.FEDUP.refDate,
        source: 'Fed Board of Governors via FRED (DFEDTARL/DFEDTARU)',
        dataStatus: 'OFFICIAL (FRED)',
      };
    }

    try {
      calendar = await fredCalendar(apiKey);
    } catch (e) {
      errors.calendar = e.message;
    }
    if (!Object.keys(releases).length) errors.releases = 'semua seri FRED gagal';
  }

  try {
    ecb = await ecbMrr();
  } catch (e) {
    errors.ecb = e.message;
  }

  return { releases, calendar, ecb, errors, builtAt: new Date().toISOString() };
}

const handler = async (event) => {
  let result;
  try {
    result = await withCache('intelfeed:v1', TTL_MS, build, STALE_MS);
  } catch (err) {
    return fail(event, 502, err, { dataStatus: 'UNAVAILABLE' });
  }
  const v = result.value;
  const anyData = Object.keys(v.releases).length > 0 || v.calendar.length > 0 || v.ecb;

  return ok(
    event,
    {
      releases: v.releases,
      calendar: v.calendar,
      ecb: v.ecb,
      errors: v.errors,
      builtAt: v.builtAt,
      dataStatus: !anyData ? 'UNAVAILABLE' : result.stale ? 'STALE' : 'OFFICIAL',
      notes: [
        'Semua angka berasal dari sumber resmi (FRED / ECB Data Portal), bukan estimasi internal.',
        'forecast = null karena FRED tidak menyediakan consensus forecast. Tidak ada angka forecast yang dibuat sendiri.',
        'Jam pada calendar[].date adalah perkiraan (08:30 ET standar rilis BLS/BEA); FRED hanya memberi tanggal. Lihat timeIsEstimated.',
      ],
    },
    { cached: result.cached, ageMs: result.ageMs, stale: result.stale, ttlMs: TTL_MS }
  );
};

exports.handler = guard(handler, { requireAuth: true, requireFeature: 'macro_data', capacity: 15, refillPerSec: 0.15 });
exports._internal = { SERIES, classifyRelease, num, IMPACT_RULES };
