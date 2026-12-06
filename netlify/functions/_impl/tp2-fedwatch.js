'use strict';
/**
 * GET /.netlify/functions/fedwatch[?meeting=2026-10-28]
 *
 * Dua hal yang HARUS dipisahkan dan tidak pernah dicampur (DIRECTIVE §10):
 *
 *  1. JADWAL RAPAT FOMC → tersedia & resmi. Sumber: Federal Reserve Board,
 *     halaman "FOMC Meeting calendars and information"
 *     https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
 *     Status per 16 Oktober 2026 (diverifikasi langsung dari halaman itu):
 *       - 2026 : 8 rapat, terjadwal.
 *       - 2027 : 8 rapat, dipublikasikan sebagai "Future Year" dan oleh Fed
 *                sendiri disebut tentative sampai dikonfirmasi pada rapat
 *                sebelumnya.
 *       - 2028 : HANYA satu tanggal yang sudah diumumkan (25–26 Januari 2028).
 *       - 2029 & 2030 : BELUM DIPUBLIKASIKAN oleh Federal Reserve.
 *     Karena itu dashboard TIDAK diisi tanggal rapat 2028–2030 karangan.
 *     Tahun-tahun itu dikembalikan dengan scheduleStatus 'NOT_PUBLISHED'
 *     supaya UI bisa menampilkan batasnya secara eksplisit.
 *
 *  2. PROBABILITAS SUKU BUNGA (CME FedWatch style) → implied probability
 *     dihitung dari harga 30-Day Fed Funds futures (ZQ) di CME. CME tidak
 *     menyediakan feed gratis untuk ini, dan tidak ada provider free tier
 *     yang dievaluasi (Finnhub, Twelve Data) yang menyediakan kontrak ZQ.
 *     Maka: probabilities = null, probabilitySource = 'NOT AVAILABLE',
 *     dengan alasan yang jelas. TIDAK ada angka persen yang dikarang.
 *
 *     Kalau suatu saat tersedia provider futures, isi env var
 *     FEDFUNDS_FUTURES_PROVIDER + FEDFUNDS_FUTURES_API_KEY dan
 *     implementasikan fetchFuturesCurve() — kontrak respons sudah disiapkan.
 *
 * Sebagai pengganti yang JUJUR (bukan probabilitas palsu), function ini
 * mengembalikan `ratePathProxy`: arah ekspektasi kebijakan yang diturunkan
 * dari spread US 2Y Treasury yield terhadap titik tengah target Fed saat
 * ini — metode yang terdokumentasi, berlabel PROXY, tanpa angka persen
 * per-rapat.
 */

const { fetchJson } = require('../_lib/http');
const { withCache } = require('../_lib/cache');
const { ok, fail, guard } = require('../_lib/respond');

const FRED = 'https://api.stlouisfed.org/fred';
const TTL_MS = 15 * 60 * 1000;
const STALE_MS = 6 * 60 * 60 * 1000;

const FOMC_SOURCE_URL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
const FOMC_SOURCE_RETRIEVED = '2026-10-16';

/**
 * id = hari keputusan (hari terakhir rapat), konvensi yang sama dengan
 * FOMC_MEETINGS di frontend. sep = rilis Summary of Economic Projections.
 */
const FOMC_CALENDAR = [
  // ---- 2026: terjadwal ----
  { id: '2026-01-28', days: '27–28 Januari 2026',  sep: false, status: 'OFFICIAL_SCHEDULED' },
  { id: '2026-03-18', days: '17–18 Maret 2026',    sep: true,  status: 'OFFICIAL_SCHEDULED' },
  { id: '2026-04-29', days: '28–29 April 2026',    sep: false, status: 'OFFICIAL_SCHEDULED' },
  { id: '2026-06-17', days: '16–17 Juni 2026',     sep: true,  status: 'OFFICIAL_SCHEDULED' },
  { id: '2026-07-29', days: '28–29 Juli 2026',     sep: false, status: 'OFFICIAL_SCHEDULED' },
  { id: '2026-09-16', days: '15–16 September 2026',sep: true,  status: 'OFFICIAL_SCHEDULED' },
  { id: '2026-10-28', days: '27–28 Oktober 2026',  sep: false, status: 'OFFICIAL_SCHEDULED' },
  { id: '2026-12-09', days: '8–9 Desember 2026',   sep: true,  status: 'OFFICIAL_SCHEDULED' },
  // ---- 2027: dipublikasikan Fed sebagai future year / tentative ----
  { id: '2027-01-27', days: '26–27 Januari 2027',  sep: false, status: 'OFFICIAL_TENTATIVE' },
  { id: '2027-03-17', days: '16–17 Maret 2027',    sep: true,  status: 'OFFICIAL_TENTATIVE' },
  { id: '2027-04-28', days: '27–28 April 2027',    sep: false, status: 'OFFICIAL_TENTATIVE' },
  { id: '2027-06-09', days: '8–9 Juni 2027',       sep: true,  status: 'OFFICIAL_TENTATIVE' },
  { id: '2027-07-28', days: '27–28 Juli 2027',     sep: false, status: 'OFFICIAL_TENTATIVE' },
  { id: '2027-09-15', days: '14–15 September 2027',sep: true,  status: 'OFFICIAL_TENTATIVE' },
  { id: '2027-10-27', days: '26–27 Oktober 2027',  sep: false, status: 'OFFICIAL_TENTATIVE' },
  { id: '2027-12-08', days: '7–8 Desember 2027',   sep: true,  status: 'OFFICIAL_TENTATIVE' },
  // ---- 2028: hanya satu tanggal yang sudah diumumkan ----
  { id: '2028-01-26', days: '25–26 Januari 2028',  sep: false, status: 'OFFICIAL_ANNOUNCED' },
];

/** Tahun yang diminta Founder (s/d 2030) tapi jadwalnya belum ada. */
const UNPUBLISHED_YEARS = [
  { year: 2028, status: 'PARTIALLY_PUBLISHED', publishedCount: 1, expectedCount: 8,
    note: 'Hanya rapat 25–26 Januari 2028 yang sudah diumumkan Federal Reserve. Tujuh rapat lainnya belum dipublikasikan.' },
  { year: 2029, status: 'NOT_PUBLISHED', publishedCount: 0, expectedCount: 8,
    note: 'Federal Reserve belum mempublikasikan kalender FOMC 2029. Tidak ada tanggal yang diisi agar tidak membuat jadwal fiktif.' },
  { year: 2030, status: 'NOT_PUBLISHED', publishedCount: 0, expectedCount: 8,
    note: 'Federal Reserve belum mempublikasikan kalender FOMC 2030. Tidak ada tanggal yang diisi agar tidak membuat jadwal fiktif.' },
];

const MONTH_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function label(id) {
  const [y, m] = id.split('-');
  return MONTH_ID[parseInt(m, 10) - 1] + ' ' + y;
}

function num(v) {
  if (v === '.' || v == null || v === '') return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

async function fredLatest(seriesId, apiKey) {
  const url =
    `${FRED}/series/observations?series_id=${seriesId}` +
    `&api_key=${encodeURIComponent(apiKey)}&file_type=json&sort_order=desc&limit=8`;
  const j = await fetchJson(url, { timeoutMs: 9000, retries: 1 });
  const obs = ((j && j.observations) || [])
    .map((o) => ({ date: o.date, value: num(o.value) }))
    .filter((o) => o.value !== null);
  if (!obs.length) throw new Error(seriesId + ': tidak ada observasi valid');
  return obs[0];
}

/**
 * Proxy arah kebijakan dari spread US2Y vs titik tengah target Fed.
 * Ini BUKAN probabilitas CME. Yang dikembalikan hanya arah + besaran
 * spread dalam basis poin, plus keterbatasannya.
 */
function buildRatePathProxy(target, dgs2) {
  if (!target || !dgs2) return null;
  const mid = (target.lower + target.upper) / 2;
  const spreadBp = Math.round((dgs2.value - mid) * 100);
  let direction = 'NEUTRAL';
  if (spreadBp <= -25) direction = 'EASING_EXPECTED';
  else if (spreadBp >= 25) direction = 'TIGHTENING_EXPECTED';
  return {
    label: 'RATE PATH PROXY (US2Y vs Fed target midpoint)',
    direction,
    spreadBp,
    us2y: dgs2.value,
    us2yRefDate: dgs2.date,
    targetMidpoint: mid,
    method:
      'US 2Y Treasury yield dikurangi titik tengah target Fed Funds. Yield 2Y mencerminkan rata-rata ekspektasi suku bunga kebijakan selama ~2 tahun, jadi spread negatif = pasar memperkirakan pelonggaran, positif = pengetatan.',
    isProbability: false,
    limitations: [
      'BUKAN implied probability CME FedWatch dan tidak bisa dibandingkan angkanya.',
      'Hanya arah agregat ~2 tahun, tidak bisa dipecah per rapat FOMC.',
      'Mengandung term premium dan faktor likuiditas, bukan murni ekspektasi suku bunga.',
      'DGS2 adalah data penutupan harian (FRED), bukan intraday.',
    ],
  };
}

async function build() {
  const apiKey = process.env.FRED_API_KEY;
  const errors = {};
  let target = null;
  let dgs2 = null;

  if (!apiKey) {
    errors.currentTarget = 'FRED_API_KEY belum diset — suku bunga target Fed saat ini tidak bisa diambil dari sumber resmi.';
  } else {
    const [up, lo, two] = await Promise.allSettled([
      fredLatest('DFEDTARU', apiKey),
      fredLatest('DFEDTARL', apiKey),
      fredLatest('DGS2', apiKey),
    ]);
    if (up.status === 'fulfilled' && lo.status === 'fulfilled') {
      target = {
        lower: lo.value.value,
        upper: up.value.value,
        label: `${lo.value.value.toFixed(2)}–${up.value.value.toFixed(2)}%`,
        refDate: up.value.date,
        source: 'Federal Reserve Board via FRED (DFEDTARL / DFEDTARU)',
        dataStatus: 'OFFICIAL',
      };
    } else {
      errors.currentTarget =
        (up.reason && up.reason.message) || (lo.reason && lo.reason.message) || 'gagal mengambil target rate';
    }
    if (two.status === 'fulfilled') dgs2 = two.value;
    else errors.us2y = two.reason && two.reason.message;
  }

  const nowMs = Date.now();
  const meetings = FOMC_CALENDAR.map((m) => ({
    id: m.id,
    label: label(m.id),
    dateFull: m.days,
    decisionDate: m.id,
    hasSEP: m.sep,
    scheduleStatus: m.status,
    isPast: new Date(m.id + 'T23:59:59Z').getTime() < nowMs,
    // Dua field di bawah SENGAJA null — lihat header file.
    probabilities: null,
    futuresPrice: null,
    currentTarget: target ? target.label : null,
    probabilityStatus: 'NOT AVAILABLE',
  }));

  return {
    meetings,
    upcoming: meetings.filter((m) => !m.isPast).slice(0, 12),
    coverage: {
      requestedThrough: 2030,
      officialThrough: 2027,
      partial: 2028,
      unpublished: [2029, 2030],
      years: UNPUBLISHED_YEARS,
      source: FOMC_SOURCE_URL,
      retrievedAt: FOMC_SOURCE_RETRIEVED,
      note:
        'Jadwal rapat hanya diisi sampai yang benar-benar dipublikasikan Federal Reserve. 2029–2030 kosong secara sengaja.',
    },
    currentTarget: target,
    probabilities: null,
    probabilitySource: 'NOT AVAILABLE',
    probabilityReason:
      'Implied probability memerlukan harga 30-Day Fed Funds futures (CME ZQ). CME tidak menyediakan feed gratis, dan provider free tier yang dievaluasi (Finnhub, Twelve Data) tidak menyediakan kontrak tersebut. Tidak ada angka probabilitas yang dibuat sendiri.',
    ratePathProxy: buildRatePathProxy(target, dgs2),
    errors,
    builtAt: new Date().toISOString(),
  };
}

const handler = async (event) => {
  let result;
  try {
    result = await withCache('fedwatch:v2', TTL_MS, build, STALE_MS);
  } catch (err) {
    return fail(event, 502, err, { dataStatus: 'UNAVAILABLE' });
  }

  const v = result.value;
  const wanted = String((event.queryStringParameters || {}).meeting || '').trim();
  let payload = v;
  if (wanted) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(wanted)) return fail(event, 400, 'Parameter "meeting" harus format YYYY-MM-DD.');
    const one = v.meetings.find((m) => m.id === wanted);
    payload = { ...v, meetings: one ? [one] : [], requestedMeeting: wanted, meetingFound: !!one };
  }

  return ok(
    event,
    {
      ...payload,
      dataStatus: v.currentTarget ? (result.stale ? 'STALE' : 'PARTIALLY AVAILABLE') : 'PARTIALLY AVAILABLE',
      dataStatusDetail:
        'Jadwal rapat: OFFICIAL. Suku bunga target saat ini: ' +
        (v.currentTarget ? 'OFFICIAL (FRED).' : 'NOT CONNECTED.') +
        ' Probabilitas per rapat: NOT AVAILABLE (lihat probabilityReason).',
    },
    { cached: result.cached, ageMs: result.ageMs, stale: result.stale, ttlMs: TTL_MS }
  );
};

exports.handler = guard(handler, { requireAuth: true, requireFeature: 'macro_data', capacity: 20, refillPerSec: 0.2 });
exports._internal = { FOMC_CALENDAR, UNPUBLISHED_YEARS, label, buildRatePathProxy, num };
