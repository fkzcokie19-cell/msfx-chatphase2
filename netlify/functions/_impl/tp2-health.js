'use strict';
/**
 * GET /.netlify/functions/health
 *
 * Diagnostik deployment. Hanya melaporkan APAKAH sebuah env var terisi
 * (boolean) — TIDAK PERNAH nilainya, tidak pernah sebagian nilainya, dan
 * tidak pernah panjangnya (panjang key bisa membantu penebak).
 *
 * Dipakai untuk: memastikan konfigurasi Netlify benar setelah deploy,
 * tanpa harus membuka log atau menebak kenapa modul tertentu kosong.
 */

const { ok, guard } = require('../_lib/respond');
const cache = require('../_lib/cache');

const EXPECTED = [
  { name: 'FIREBASE_PROJECT_ID', required: true,  usedBy: ['entitlement', 'semua endpoint data'], purpose: 'Memverifikasi Firebase ID token (iss/aud) & membaca role. TANPA INI seluruh endpoint data menolak 401' },
  { name: 'TWELVE_DATA_API_KEY', required: true,  usedBy: ['quote'],                 purpose: 'Forex/metal/index spot quote' },
  { name: 'FINNHUB_API_KEY',     required: true,  usedBy: ['cryptoquote', 'news'],   purpose: 'Crypto quote + news feed' },
  { name: 'FRED_API_KEY',        required: true,  usedBy: ['intelfeed', 'fedwatch'], purpose: 'Data makro resmi + jadwal rilis + Fed target rate' },
  { name: 'ALLOWED_ORIGINS',     required: false, usedBy: ['semua'],                 purpose: 'Batasi origin yang boleh memakai function (CORS)' },
  { name: 'REQUIRE_AUTH',        required: false, usedBy: ['semua endpoint data'],   purpose: 'Default true. Set "false" HANYA untuk debugging lokal — mematikannya menjadikan endpoint data open proxy' },
  { name: 'FEDFUNDS_FUTURES_API_KEY', required: false, usedBy: ['fedwatch'],         purpose: 'Opsional, untuk implied probability FOMC bila nanti ada provider futures' },
];

const has = (n) => Boolean(process.env[n] && String(process.env[n]).trim());

const handler = async (event) => {
  const env = EXPECTED.map((e) => ({
    name: e.name,
    configured: Boolean(process.env[e.name] && String(process.env[e.name]).trim()),
    required: e.required,
    usedBy: e.usedBy,
    purpose: e.purpose,
  }));

  const missingRequired = env.filter((e) => e.required && !e.configured).map((e) => e.name);

  const authOn = String(process.env.REQUIRE_AUTH || 'true').toLowerCase() !== 'false';

  return ok(event, {
    /* PHASE 2: label layanan TIDAK lagi memuat nama project Firebase.
       Dua alasan:
         1. Project yang sebenarnya dipakai sudah dilaporkan terpisah di
            bawah (dari env var), jadi menyebutnya di label hanya duplikasi
            yang bisa menyimpang.
         2. Bundel STAGING mengganti pengenal project; label yang
            di-hard-code membuat endpoint health situs staging tetap
            melaporkan nama project produksi — menyesatkan saat diagnosis.
            Diuji di tests/staging-bundle.test.js. */
    service: 'msfx-terminal-functions',
    node: process.version,
    /* Nama function di sini tanpa prefix `tp2-` karena ini nama MODUL
       (quote, news, …). Jalur HTTP-nya /.netlify/functions/tp2-<nama>. */
    functions: ['quote', 'cryptoquote', 'news', 'intelfeed', 'fedwatch', 'entitlement', 'health'],
    httpPrefix: 'tp2-',
    env,
    missingRequired,
    ready: missingRequired.length === 0,
    auth: {
      enforced: authOn,
      projectIdConfigured: Boolean(process.env.FIREBASE_PROJECT_ID),
      /* Nilai projectId ikut dikirim — SENGAJA, dan ini bukan kebocoran:
         projectId sudah ada di dalam index.html yang dikirim ke setiap
         browser (ia identifier publik, bukan kredensial).

         Gunanya: kegagalan migrasi Firebase yang paling sering terjadi
         adalah frontend sudah menunjuk project baru sementara env var
         FIREBASE_PROJECT_ID di Netlify masih project lama. Gejalanya
         menyesatkan — login di browser BERHASIL (itu ditangani Firebase
         langsung), tetapi setiap endpoint data membalas 401 karena klaim
         `aud` pada token tidak cocok. Tanpa nilai ini, panel diagnostik
         tidak punya cara membandingkan keduanya dan pemilik harus menebak.

         Yang TIDAK pernah dikirim dari sini: nilai API key provider, token
         Telegram, maupun isi env var lain — hanya status boolean-nya. */
      projectId: process.env.FIREBASE_PROJECT_ID || null,
      // Peringatan ini sengaja keras: endpoint data tanpa auth = proxy
      // terbuka yang memakai kuota API Anda.
      warning: authOn ? null : 'REQUIRE_AUTH=false — SELURUH endpoint data terbuka untuk publik. Jangan dipakai di produksi.',
    },
    /* PHASE 2 — status identity bridge.
       ----------------------------------------------------------------
       Dilaporkan TERPISAH dari `env` dan `ready` di atas, dan itu
       disengaja: `ready` sudah punya arti yang dipakai panel diagnostik
       lama ("endpoint data Terminal siap"). Menyelipkan variabel bridge
       ke dalamnya akan mengubah arti field yang sudah dipakai, dan
       membuat Terminal yang sehat terlihat rusak hanya karena bridge
       belum dikonfigurasi.

       KENAPA BLOK INI ADA SAMA SEKALI:
       Saat TERMINAL_SERVICE_ACCOUNT kosong, pengguna melihat 503
       "blocker I-1". Pesan itu benar, tetapi TIDAK bisa membedakan dua
       sebab yang penanganannya berlawanan:
         a. variabelnya memang belum diisi di Netlify, atau
         b. variabelnya sudah diisi, tapi deploy yang sedang berjalan
            dibuat SEBELUM variabel itu disimpan — Netlify hanya
            membacakan env var ke function pada deploy baru.
       Tanpa endpoint ini, (b) terlihat persis seperti (a) dan pemilik
       situs hanya bisa menebak. `deploy.id` di bawah menutup celah itu:
       kalau id-nya tidak berubah setelah "Trigger deploy", deploy barunya
       memang belum jadi.

       YANG TIDAK PERNAH DIKIRIM: nilai service account, sebagiannya,
       maupun panjangnya. Panjang kunci membantu penebak dan tidak
       membantu diagnosis. Hanya boolean. */
    bridge: {
      terminalServiceAccount: has('TERMINAL_SERVICE_ACCOUNT'),
      firebaseServiceAccount: has('FIREBASE_SERVICE_ACCOUNT'),
      // Identifier project bukan kredensial — keduanya sudah ada di
      // index.html yang dikirim ke setiap browser.
      communityProjectId: process.env.COMMUNITY_PROJECT_ID || 'msfx-community (default)',
      terminalProjectId: process.env.TERMINAL_PROJECT_ID || null,
      openAccess: String(process.env.TERMINAL_OPEN_ACCESS || 'false').toLowerCase() === 'true',
      ready: has('TERMINAL_SERVICE_ACCOUNT'),
      hint: has('TERMINAL_SERVICE_ACCOUNT')
        ? null
        : 'TERMINAL_SERVICE_ACCOUNT kosong DI DEPLOY INI. Kalau di dashboard Netlify variabelnya sudah ada: (1) scope-nya harus mencakup Functions dan context Production, (2) jalankan Trigger deploy — env var hanya terbaca oleh deploy baru, (3) pastikan deploy terakhir berstatus Published, bukan Failed.',
    },
    /* Penanda deploy. Dipakai untuk satu hal: memastikan yang sedang
       berjalan adalah deploy yang baru, bukan build lama yang masih
       tersaji karena deploy terakhir gagal. */
    deploy: {
      id: process.env.DEPLOY_ID || null,
      context: process.env.CONTEXT || null,
    },
    cache: cache.stats(),
    warning:
      missingRequired.length
        ? 'Beberapa env var wajib belum diset — modul terkait akan menampilkan NOT CONFIGURED, bukan data palsu.'
        : null,
  });
};

// SENGAJA tidak memerlukan auth: endpoint ini dipakai untuk mendiagnosis
// deployment (termasuk saat autentikasi sendiri yang bermasalah). Isinya
// hanya boolean "terisi/tidak" — tidak pernah nilai env var, tidak ada data
// pengguna, tidak ada data pasar.
exports.handler = guard(handler, { capacity: 10, refillPerSec: 0.2 });
