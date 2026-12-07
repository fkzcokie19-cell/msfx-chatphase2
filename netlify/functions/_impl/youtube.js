// MSFX Music Room — pencarian lagu YouTube (Netlify Function).
//
// MENGAPA PINDAH DARI SPOTIFY
// ============================================================================
// Spotify Web API menolak melayani dengan HTTP 403 "Active premium subscription
// required for the owner of the app". Itu syarat akun Spotify, bukan cacat kode:
// tidak ada baris yang bisa mengatasinya. Dan bahkan kalau dibayar, Spotify Embed
// hanya memberi pratinjau 30 detik kepada pendengar yang bukan Premium — jadi
// mayoritas member komunitas tetap tidak dapat lagu penuh.
//
// YouTube tidak punya syarat itu: satu API key gratis, dan SEMUA member dapat
// lagu penuh. Pemutarnya (IFrame Player API) juga menyediakan seekTo() yang
// terdokumentasi, sehingga sinkron DJ justru lebih akurat daripada sebelumnya —
// pada Spotify Embed, seek tidak dijamin ada dan sering harus dipasrahkan.
//
// API KEY TETAP DI SERVER
// ============================================================================
// Key YouTube ada di env var server dan TIDAK pernah dikirim ke browser.
// Pelajaran yang sama dengan B-1 (Finnhub) dan B-8 (Twelve Data), di mana key
// sempat tersaji ke setiap pengunjung lewat view-source. Browser memanggil
// endpoint ini; endpoint ini yang memegang key.
//
// APA YANG FUNCTION INI LAKUKAN DAN TIDAK LAKUKAN
//   LAKUKAN : mencari METADATA video musik (judul, kanal, sampul, durasi).
//   TIDAK   : mengunduh, menyimpan, mem-proxy, atau mengekstrak audio.
//             Tidak ada satu byte media yang lewat di sini.
// Pemutaran terjadi di perangkat masing-masing member lewat IFrame Player resmi.
// Ketentuan YouTube mewajibkan pemutarnya TERLIHAT — tidak boleh disembunyikan
// untuk memutar audio saja. Klien mematuhi itu: kotak pemutar selalu tampak.
//
// KUOTA — INI BATAS YANG PALING MENGIKAT
// ============================================================================
// `search.list` punya ember kuota SENDIRI: 100 panggilan per hari, terpisah dari
// 10.000 unit untuk endpoint lain. Jadi pencarian adalah sumber daya langka,
// dan cache di sini bukan hiasan — tanpanya 100 pencarian habis dalam sehari.
//   lapis 1: cache memori (cepat, tapi hilang saat function dingin / deploy)
//   lapis 2: cache Firestore (BERTAHAN antar cold start, deploy, dan hari)
// `videos.list` (untuk durasi) hanya 1 unit dari ember 10.000 — praktis gratis.
//
// YANG DIJAGA
//   - wajib ID token Community yang sah + email terverifikasi (bukan proxy terbuka)
//   - panjang kueri dibatasi, jumlah hasil dibatasi
//   - rate limit per IP
//   - cache DIBAGI seluruh member, dua lapis
//   - penjaga anggaran harian supaya kuota tidak habis tanpa peringatan
//   - nilai API key tidak pernah ikut di respons maupun pesan error
"use strict";

const { API_KEY } = require("../../lib/fsrest.js");
const fs = require("../../lib/fsrest.js");

const MAX_Q = 80;                        // kueri lebih panjang dari ini hampir pasti salah tempel
const MAX_LIMIT = 10;
const CACHE_MS = 6 * 60 * 60 * 1000;     // metadata video praktis tidak berubah; cache lama = hemat kuota
const FS_CACHE_MS = 30 * 24 * 60 * 60 * 1000;  // cache Firestore boleh jauh lebih lama
const FAIL_MS = 45 * 1000;               // setelah provider gagal, jangan tembak lagi secepat itu
const REGION = "ID";                     // ketersediaan mengikuti pasar Indonesia
const MUSIC_CAT = "10";                  // kategori "Music" di YouTube
const MAX_MS = 3600000;                  // Rules membatasi trackMs <= 1 jam; lebih panjang dibuang, bukan dipotong
const SEARCH_BUDGET = 90;                // dari 100/hari; sisanya sengaja disisakan sebagai bantalan
const UA = "MSFXMusicRoom/1.0 (+https://msfx-chatphase2.netlify.app)";
const JSON_HEADERS = { Accept: "application/json", "User-Agent": UA };
const YT = "https://www.googleapis.com/youtube/v3";

const cache = new Map();                 // kueri ternormalisasi -> { body, exp }
const fails = new Map();                 // kueri ternormalisasi -> exp
const buckets = new Map();               // ip -> { tokens, last }
let budget = { day: "", n: 0, exp: 0 };  // cermin anggaran harian di memori

function rateLimit(ip) {
  const now = Date.now(), b = buckets.get(ip) || { tokens: 10, last: now };
  b.tokens = Math.min(10, b.tokens + ((now - b.last) / 1000) * 0.25);
  b.last = now;
  if (b.tokens < 1) { buckets.set(ip, b); return false; }
  b.tokens -= 1; buckets.set(ip, b);
  if (buckets.size > 5000) buckets.clear();
  return true;
}
const clientIp = (e) => String(
  (e.headers && (e.headers["x-nf-client-connection-ip"] || e.headers["x-forwarded-for"])) || ""
).split(",")[0].trim() || "unknown";

const json = (code, obj, extra) => ({
  statusCode: code,
  headers: Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  }, extra || {}),
  body: JSON.stringify(obj),
});

/* Kegagalan DIBERI LABEL per langkah. Tanpa ini setiap masalah tampil sebagai "YouTube tidak
   terjangkau" dan tidak ada cara memisahkan habis waktu, DNS/TLS gagal, kuota habis, atau key
   ditolak — padahal perbaikannya berbeda-beda. Label hanya memuat nama galat dan kode status
   HTTP: keduanya tidak membocorkan apa pun tentang API key. */
function stepErr(code, why) { const e = new Error(why); e.code = code; e.why = why; return e; }

const ytKey = () => String(process.env.YOUTUBE_API_KEY || "").trim();   // ditrim: tempel lewat UI sering ikut spasi/baris baru

/* ---------- kunci cache ---------- */
// Dipakai sebagai ID dokumen Firestore, jadi harus lolos safePath() di fsrest.js
// ([A-Za-z0-9_-/] saja). Kueri bebas diubah ke bentuk aman lewat base64url.
const cacheId = (q, limit) =>
  "q" + Buffer.from(q.toLowerCase() + "|" + limit + "|" + REGION, "utf8").toString("base64url").slice(0, 120);

/* ---------- anggaran harian ---------- */
// Hari memakai zona Pasifik karena kuota YouTube direset tengah malam Pacific Time.
function ptDay() {
  return new Date(Date.now() - 8 * 3600000).toISOString().slice(0, 10);
}
/* CATATAN JUJUR: baca-ubah-tulis ini TIDAK atomik, jadi dua pencarian yang tiba bersamaan bisa
   tercatat sebagai satu. Itu sebabnya anggaran dipasang di 90, bukan 100 — selisih kecil tertampung
   oleh bantalan. Penjaga sebenarnya tetap balasan YouTube sendiri (403 quotaExceeded), yang
   ditangani terpisah di bawah dengan pesan yang jelas. Penghitung ini hanya peringatan dini,
   dan tidak diklaim lebih dari itu. */
async function budgetLeft() {
  const day = ptDay();
  if (budget.day === day && budget.exp > Date.now()) return Math.max(0, SEARCH_BUDGET - budget.n);
  let n = 0;
  try {
    const d = await fs.get("musicCache/_budget");
    if (d && d.day === day) n = Number(d.n) || 0;
  } catch (e) { /* Firestore tidak terjangkau: jangan memblokir pencarian karena penghitungnya gagal */ }
  budget = { day, n, exp: Date.now() + 60000 };
  return Math.max(0, SEARCH_BUDGET - n);
}
async function budgetSpend() {
  const day = ptDay();
  budget = { day, n: (budget.day === day ? budget.n : 0) + 1, exp: Date.now() + 60000 };
  try { await fs.set("musicCache/_budget", { day, n: budget.n, at: new Date() }); } catch (e) {}
}

/* ---------- cache Firestore ---------- */
async function fsCacheGet(id) {
  try {
    const d = await fs.get("musicCache/" + id);
    if (!d || !d.json) return null;
    if (Number(d.exp) <= Date.now()) return null;
    const b = JSON.parse(String(d.json));
    return b && b.ok === true && Array.isArray(b.tracks) ? b : null;
  } catch (e) { return null; }
}
async function fsCacheSet(id, body) {
  // Disimpan sebagai satu string JSON, bukan array dokumen: satu tulis, satu baca, dan bentuknya
  // tidak perlu divalidasi Rules karena hanya service account yang menyentuh koleksi ini.
  try { await fs.set("musicCache/" + id, { json: JSON.stringify(body), exp: Date.now() + FS_CACHE_MS, at: new Date() }); } catch (e) {}
}

/* ---------- durasi ISO 8601 ---------- */
// YouTube mengirim durasi sebagai PT#H#M#S. Hanya tiga satuan itu yang mungkin muncul untuk video.
function isoMs(s) {
  const m = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(String(s || ""));
  if (!m) return 0;
  const d = Number(m[1] || 0), h = Number(m[2] || 0), mi = Number(m[3] || 0), se = Number(m[4] || 0);
  return Math.round(((d * 24 + h) * 3600 + mi * 60 + se) * 1000);
}

/* Bentuk ringkas yang dikirim ke klien. Hanya id video + metadata tampilan; tidak ada URL media. */
function shape(v, dur) {
  const sn = v.snippet || {}, th = sn.thumbnails || {};
  const pick = th.medium || th.high || th.default || null;
  return {
    id: String(v.id || ""),
    name: String(sn.title || "").slice(0, 120),
    artist: String(sn.channelTitle || "").slice(0, 120),
    album: "",                                   // YouTube tidak punya album; kolom disisakan agar bentuknya tetap
    img: pick && typeof pick.url === "string" ? pick.url : "",
    ms: dur,
    explicit: false,                             // YouTube tidak menandai ini lewat API
    hasPreview: true,                            // lagu penuh untuk semua pendengar — tidak ada pratinjau terpotong
    url: "https://www.youtube.com/watch?v=" + String(v.id || ""),
  };
}

async function ytGet(path, qs, label) {
  const u = new URL(YT + path);
  for (const k of Object.keys(qs)) u.searchParams.set(k, qs[k]);
  u.searchParams.set("key", ytKey());
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 12000);
  let r;
  try {
    r = await fetch(u.toString(), { signal: ctrl.signal, headers: JSON_HEADERS });
  } catch (e) {
    clearTimeout(t);
    const nm = (e && e.name) || "Error";
    throw stepErr("provider", nm === "AbortError" ? label + "_timeout" : label + "_net_" + nm);
  }
  clearTimeout(t);
  // PENGAMBILAN dan PEMBACAAN BADAN dipisah dengan sengaja. Digabung, balasan yang bukan JSON
  // (badan kosong atau halaman HTML) melempar SyntaxError dari dalam try yang sama dan tertangkap
  // sebagai "galat jaringan" — kode status HTTP-nya hilang, padahal justru itu yang menjelaskan
  // apa yang terjadi. Itu persis yang menyembunyikan sebab kegagalan pada Spotify sebelumnya.
  let raw = "", j = null;
  try { raw = await r.text(); } catch (e) { raw = ""; }
  try { j = raw ? JSON.parse(raw) : null; } catch (e) { j = null; }
  if (j === null) {
    const peek = raw.replace(/\s+/g, " ").slice(0, 70);
    throw stepErr("provider", label + "_body_" + r.status + (peek ? ":" + peek : ""));
  }
  if (!r.ok) {
    // Galat YouTube berlabel: `reason` memisahkan kuota habis dari key salah dari key dibatasi.
    const errs = (j.error && Array.isArray(j.error.errors) ? j.error.errors : []);
    const reason = String((errs[0] && errs[0].reason) || "").trim();
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded" || reason === "rateLimitExceeded") {
      throw stepErr("quota", label + "_" + reason);
    }
    if (r.status === 400 || r.status === 403) throw stepErr("bad_key", label + "_http_" + r.status + (reason ? "_" + reason : ""));
    throw stepErr("provider", label + "_http_" + r.status);
  }
  return j;
}

exports.handler = async (event) => {
  if (event.httpMethod && event.httpMethod !== "GET") return json(405, { ok: false, error: "GET only" });
  if (!rateLimit(clientIp(event))) return json(429, { ok: false, error: "Terlalu banyak permintaan. Tunggu sebentar." });

  const qp = event.queryStringParameters || {};
  const q = String(qp.q || "").trim().replace(/\s+/g, " ");
  if (!q) return json(400, { ok: false, error: "Kata kunci pencarian kosong." });
  if (q.length > MAX_Q) return json(400, { ok: false, error: "Kata kunci terlalu panjang." });
  const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(qp.limit, 10) || 8));

  // --- identitas: harus member Community yang sah -------------------------
  const idt = String((event.headers || {}).authorization || "").replace(/^Bearer /i, "").trim();
  if (!idt) return json(401, { ok: false, error: "Perlu login." });
  try {
    const lk = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) }
    );
    const u = ((await lk.json()).users || [])[0];
    if (!lk.ok || !u || !u.emailVerified) return json(401, { ok: false, error: "Token tidak sah." });
  } catch (e) {
    return json(502, { ok: false, error: "Verifikasi identitas gagal." });
  }

  if (!ytKey()) return json(503, {
    ok: false, code: "not_configured",
    error: "YOUTUBE_API_KEY belum diset di environment Netlify.",
  });

  // --- lapis 1: cache memori ----------------------------------------------
  const id = cacheId(q, limit);
  const hit = cache.get(id);
  if (hit && hit.exp > Date.now()) return json(200, Object.assign({}, hit.body, { cached: true }));
  if ((fails.get(id) || 0) > Date.now()) {
    if (hit) return json(200, Object.assign({}, hit.body, { cached: true, stale: true }));
    return json(503, { ok: false, error: "Pencarian lagu sementara tidak tersedia." });
  }

  // --- lapis 2: cache Firestore (bertahan antar cold start & deploy) -------
  const fsHit = await fsCacheGet(id);
  if (fsHit) {
    cache.set(id, { body: fsHit, exp: Date.now() + CACHE_MS });
    return json(200, Object.assign({}, fsHit, { cached: true, shared: true }));
  }

  // --- penjaga anggaran harian --------------------------------------------
  const left = await budgetLeft();
  if (left <= 0) return json(429, {
    ok: false, code: "budget",
    error: "Kuota pencarian YouTube hari ini sudah terpakai (100/hari). Lagu yang sudah pernah dicari tetap bisa dipakai, dan kuota pulih tengah malam waktu Pasifik.",
  }, { "Retry-After": "3600" });

  // --- pencarian -----------------------------------------------------------
  let sr;
  try {
    sr = await ytGet("/search", {
      part: "snippet", type: "video", videoEmbeddable: "true", videoCategoryId: MUSIC_CAT,
      regionCode: REGION, maxResults: String(Math.min(MAX_LIMIT, limit + 4)), q,
      safeSearch: "none", order: "relevance",
    }, "search");
    await budgetSpend();
  } catch (e) {
    if (e.code === "bad_key") return json(503, {
      ok: false, code: "bad_key",
      error: "YouTube menolak API key (" + (e.why || "?") + "). Periksa YOUTUBE_API_KEY di Netlify, dan pastikan YouTube Data API v3 sudah diaktifkan.",
    });
    if (e.code === "quota") {
      await budgetSpend();
      return json(429, { ok: false, code: "quota", error: "Kuota pencarian YouTube habis untuk hari ini. Kuota pulih tengah malam waktu Pasifik." }, { "Retry-After": "3600" });
    }
    fails.set(id, Date.now() + FAIL_MS);
    return json(502, { ok: false, code: e.why || "search_fail", error: "YouTube tidak terjangkau saat mencari lagu (" + (e.why || "?") + ")." });
  }

  const ids = (Array.isArray(sr.items) ? sr.items : [])
    .map(it => it && it.id && it.id.videoId ? String(it.id.videoId) : "")
    .filter(Boolean);
  if (!ids.length) {
    const empty = { ok: true, q, tracks: [], ts: Date.now() };
    cache.set(id, { body: empty, exp: Date.now() + CACHE_MS });
    await fsCacheSet(id, empty);
    return json(200, Object.assign({}, empty, { cached: false }));
  }

  // --- durasi + kelayakan tanam -------------------------------------------
  // search.list TIDAK mengirim durasi, jadi satu panggilan videos.list menyusul. Biayanya 1 unit
  // dari ember 10.000 — praktis gratis dibanding search yang dibatasi 100/hari.
  let vr;
  try {
    vr = await ytGet("/videos", { part: "snippet,contentDetails,status", id: ids.join(","), maxResults: "50" }, "detail");
  } catch (e) {
    if (e.code === "quota") return json(429, { ok: false, code: "quota", error: "Kuota YouTube habis untuk hari ini." }, { "Retry-After": "3600" });
    fails.set(id, Date.now() + FAIL_MS);
    return json(502, { ok: false, code: e.why || "detail_fail", error: "YouTube tidak terjangkau saat mengambil durasi (" + (e.why || "?") + ")." });
  }

  const tracks = [];
  for (const v of (Array.isArray(vr.items) ? vr.items : [])) {
    if (!v || !v.id) continue;
    const st = v.status || {}, cd = v.contentDetails || {};
    // Video yang tidak boleh ditanam akan muncul sebagai kotak hitam di pemutar, jadi dibuang di sini
    // alih-alih dibiarkan sampai ke layar member.
    if (st.embeddable === false) continue;
    if (st.privacyStatus && st.privacyStatus !== "public") continue;
    // Siaran langsung tidak punya durasi tetap dan tidak bisa disamakan posisinya.
    if (v.snippet && v.snippet.liveBroadcastContent && v.snippet.liveBroadcastContent !== "none") continue;
    const ms = isoMs(cd.duration);
    if (!ms || ms > MAX_MS) continue;             // Rules membatasi 1 jam; dipotong akan membuat sinkron salah
    const rr = cd.regionRestriction || null;
    if (rr && Array.isArray(rr.blocked) && rr.blocked.indexOf(REGION) >= 0) continue;
    if (rr && Array.isArray(rr.allowed) && rr.allowed.indexOf(REGION) < 0) continue;
    tracks.push(shape(v, ms));
    if (tracks.length >= limit) break;
  }

  const body = { ok: true, q, tracks, ts: Date.now() };
  cache.set(id, { body, exp: Date.now() + CACHE_MS });
  await fsCacheSet(id, body);
  fails.delete(id);
  if (cache.size > 800) cache.clear();
  return json(200, Object.assign({}, body, { cached: false }));
};

// Dipakai uji: kosongkan cache & anggaran antar kasus.
exports._resetForTests = () => { cache.clear(); fails.clear(); buckets.clear(); budget = { day: "", n: 0, exp: 0 }; };
exports._isoMs = isoMs;
exports._cacheId = cacheId;
