// MSFX Music Room — pencarian lagu Spotify (Netlify Function).
//
// MENGAPA FUNCTION INI ADA
// ============================================================================
// Spotify Web API memakai Client ID + Client SECRET. Secret itu TIDAK BOLEH
// pernah ada di browser: siapa pun yang membuka view-source akan memilikinya
// dan bisa memakai kuota akun Anda. Pelajaran yang sama dengan B-1 (Finnhub)
// dan B-8 (Twelve Data) — di sana key sempat tersaji ke setiap pengunjung.
// Jadi di sini secret hanya ada di env var server, dan browser memanggil
// endpoint ini.
//
// APA YANG FUNCTION INI LAKUKAN DAN TIDAK LAKUKAN
//   LAKUKAN    : mencari METADATA lagu (judul, artis, album, sampul, durasi).
//   TIDAK      : mengunduh, menyimpan, mem-proxy, atau menyiarkan audio.
//                Tidak ada satu byte audio yang lewat di sini.
// Pemutaran terjadi di PERANGKAT MASING-MASING member lewat Spotify Embed
// (iframe open.spotify.com). Itu satu-satunya jalur yang diizinkan Spotify
// tanpa Premium per pendengar: member yang login Spotify Premium di browser
// yang sama mendengar lagu penuh, member lain mendengar pratinjau 30 detik.
// Itu perilaku Spotify sendiri — bukan batasan yang kita buat, dan tidak bisa
// dilewati tanpa melanggar ketentuan mereka.
//
// `preview_url` SENGAJA TIDAK DITERUSKAN ke klien, supaya tidak ada jalan
// memutar audio Spotify di luar Embed resmi.
//
// YANG DIJAGA
//   - wajib ID token Community yang sah + email terverifikasi (bukan proxy terbuka)
//   - panjang kueri dibatasi, jumlah hasil dibatasi
//   - rate limit per IP
//   - cache hasil pencarian DIBAGI seluruh member (hemat kuota Spotify)
//   - token akses Spotify dan nilai secret tidak pernah ikut di respons maupun pesan error
"use strict";

const { API_KEY } = require("../../lib/fsrest.js");

const MAX_Q = 80;                      // kueri lebih panjang dari ini hampir pasti salah tempel
const MAX_LIMIT = 10;
const CACHE_MS = 10 * 60 * 1000;       // metadata lagu praktis tidak berubah; cache lama = hemat kuota
const FAIL_MS = 45 * 1000;             // setelah provider gagal, jangan tembak lagi secepat itu
const MARKET = "ID";                   // ketersediaan & pratinjau mengikuti pasar Indonesia
// User-Agent yang jelas + Accept JSON. Dua-duanya sengaja dinyatakan:
//   * Tanpa Accept, sebagian lapisan di depan API membalas halaman HTML saat terjadi galat,
//     dan itu muncul di sisi kita sebagai SyntaxError tanpa petunjuk apa pun.
//   * Permintaan tanpa User-Agent yang berarti kadang disaring sebagai lalu lintas bot.
// Tidak ada yang rahasia di sini: hanya nama aplikasi.
const UA = "MSFXMusicRoom/1.0 (+https://msfx-chatphase2.netlify.app)";
const JSON_HEADERS = { Accept: "application/json", "User-Agent": UA };

const cache = new Map();               // kueri ternormalisasi -> { body, exp }
const fails = new Map();               // kueri ternormalisasi -> exp
const buckets = new Map();             // ip -> { tokens, last }
let tok = null;                        // { access, exp } — hanya di memori, tidak pernah ke klien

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

/* Client Credentials: token aplikasi (bukan token pengguna Spotify). Cukup untuk METADATA/pencarian,
   dan memang TIDAK bisa dipakai memutar audio — itu konsisten dengan desain di atas. */
/* Kegagalan DIBERI LABEL per langkah. Tanpa ini, setiap masalah tampil sebagai "Spotify tidak
   terjangkau" dan tidak ada cara memisahkan habis waktu, DNS/TLS gagal, atau Spotify menolak —
   padahal perbaikannya berbeda-beda. Label hanya memuat nama galat dan kode status HTTP:
   keduanya tidak membocorkan apa pun tentang kredensial. */
function stepErr(code, why) { const e = new Error(why); e.code = code; e.why = why; return e; }

async function appToken() {
  if (tok && tok.exp > Date.now() + 60000) return tok.access;
  // Nilai env var di-trim: menempel lewat UI sering ikut membawa spasi atau baris baru di ujung,
  // dan itu membuat Spotify menolak kredensial yang sebenarnya benar.
  const id = String(process.env.SPOTIFY_CLIENT_ID || "").trim();
  const sec = String(process.env.SPOTIFY_CLIENT_SECRET || "").trim();
  if (!id || !sec) throw stepErr("not_configured", "no_env");
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 12000);
  let r;
  try {
    r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", signal: ctrl.signal,
      headers: Object.assign({
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: "Basic " + Buffer.from(id + ":" + sec).toString("base64"),
      }, JSON_HEADERS),
      body: "grant_type=client_credentials",
    });
  } catch (e) {
    clearTimeout(t);
    const nm = (e && e.name) || "Error";
    throw stepErr("provider", nm === "AbortError" ? "token_timeout" : "token_net_" + nm);
  }
  clearTimeout(t);
  let j = null;
  try { j = JSON.parse(await r.text()); } catch (e) { j = null; }   // Spotify kadang membalas HTML saat diblokir
  if (!r.ok || !j || typeof j.access_token !== "string") {
    // Pesan Spotify TIDAK diteruskan mentah: kalau kredensial salah, isinya bisa menyebut client id.
    if (r.status === 400 || r.status === 401) throw stepErr("bad_credentials", "token_http_" + r.status);
    throw stepErr("provider", j ? "token_http_" + r.status : "token_body_" + r.status);
  }
  tok = { access: j.access_token, exp: Date.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000 };
  return tok.access;
}

/* Bentuk ringkas yang dikirim ke klien. Tidak ada preview_url, tidak ada URI internal selain id lagu
   (id itu memang diperlukan Embed untuk memutar). */
function shape(t) {
  const imgs = (t.album && Array.isArray(t.album.images) ? t.album.images : []).slice().sort((a, b) => (a.width || 0) - (b.width || 0));
  const img = imgs.find(x => (x.width || 0) >= 160) || imgs[imgs.length - 1] || null;
  return {
    id: String(t.id || ""),
    name: String(t.name || "").slice(0, 120),
    artist: (Array.isArray(t.artists) ? t.artists : []).map(a => String(a.name || "")).filter(Boolean).join(", ").slice(0, 120),
    album: String((t.album && t.album.name) || "").slice(0, 120),
    img: img && typeof img.url === "string" ? img.url : "",
    ms: Number(t.duration_ms) || 0,
    explicit: t.explicit === true,
    hasPreview: typeof t.preview_url === "string" && t.preview_url.length > 0,   // hanya penanda; URL-nya tidak dikirim
    url: "https://open.spotify.com/track/" + String(t.id || ""),
  };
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

  // --- cache bersama -------------------------------------------------------
  const key = q.toLowerCase() + "|" + limit;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return json(200, Object.assign({}, hit.body, { cached: true }));
  if ((fails.get(key) || 0) > Date.now()) {
    if (hit) return json(200, Object.assign({}, hit.body, { cached: true, stale: true }));
    return json(503, { ok: false, error: "Pencarian lagu sementara tidak tersedia." });
  }

  // --- token aplikasi ------------------------------------------------------
  let access;
  try {
    access = await appToken();
  } catch (e) {
    if (e.code === "not_configured") return json(503, {
      ok: false, code: "not_configured",
      error: "SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET belum diset di environment Netlify.",
    });
    if (e.code === "bad_credentials") return json(503, {
      ok: false, code: "bad_credentials",
      error: "Kredensial Spotify ditolak. Periksa Client ID dan Client Secret di Netlify.",
    });
    fails.set(key, Date.now() + FAIL_MS);
    return json(502, { ok: false, code: e.why || "token_fail", error: "Spotify tidak terjangkau saat meminta token (" + (e.why || "?") + ")." });
  }

  // --- pencarian -----------------------------------------------------------
  // PENGAMBILAN dan PEMBACAAN BADAN dipisah dengan sengaja. Digabung, balasan yang bukan JSON
  // (badan kosong atau halaman HTML) melempar SyntaxError dari dalam try yang sama dan tertangkap
  // sebagai "galat jaringan" — kode status HTTP-nya hilang, padahal justru itu yang menjelaskan
  // apa yang terjadi. Itu persis yang menyembunyikan sebab kegagalan sebelumnya.
  let r;
  try {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 12000);
    r = await fetch(
      "https://api.spotify.com/v1/search?type=track&market=" + MARKET +
      "&limit=" + limit + "&q=" + encodeURIComponent(q),
      { signal: ctrl.signal, headers: Object.assign({ Authorization: "Bearer " + access }, JSON_HEADERS) }
    );
    clearTimeout(t);
  } catch (e) {
    fails.set(key, Date.now() + FAIL_MS);
    if (hit) return json(200, Object.assign({}, hit.body, { cached: true, stale: true }));
    const nm = (e && e.name) || "Error";
    const why = nm === "AbortError" ? "search_timeout" : "search_net_" + nm;
    return json(502, { ok: false, code: why, error: "Spotify tidak terjangkau saat mencari lagu (" + why + ")." });
  }

  let raw = "", j = null;
  try { raw = await r.text(); } catch (e) { raw = ""; }
  try { j = raw ? JSON.parse(raw) : null; } catch (e) { j = null; }
  if (j === null) {
    // Badan balasan Spotify TIDAK memuat kredensial kita (hanya pesan galat milik mereka), jadi
    // cuplikan pendeknya aman ditampilkan dan sangat menentukan saat menelusuri masalah.
    fails.set(key, Date.now() + FAIL_MS);
    if (hit) return json(200, Object.assign({}, hit.body, { cached: true, stale: true }));
    const peek = raw.replace(/\s+/g, " ").slice(0, 70);
    return json(502, { ok: false, code: "search_body_" + r.status,
      error: "Spotify membalas bukan JSON (HTTP " + r.status + (raw ? ", isi: " + peek : ", badan kosong") + ")." });
  }

  if (r.status === 401) { tok = null; fails.set(key, Date.now() + 5000); return json(503, { ok: false, error: "Sesi Spotify kedaluwarsa. Coba lagi." }); }
  if (r.status === 429) {
    const ra = Math.min(600, Math.max(1, parseInt(r.headers.get("Retry-After"), 10) || 30));
    fails.set(key, Date.now() + ra * 1000);
    if (hit) return json(200, Object.assign({}, hit.body, { cached: true, stale: true }));
    return json(429, { ok: false, error: "Kuota pencarian Spotify tercapai. Coba lagi sebentar." }, { "Retry-After": String(ra) });
  }
  if (!r.ok || !j || !j.tracks || !Array.isArray(j.tracks.items)) {
    fails.set(key, Date.now() + FAIL_MS);
    if (hit) return json(200, Object.assign({}, hit.body, { cached: true, stale: true }));
    return json(502, { ok: false, code: "search_http_" + r.status, error: "Spotify menolak pencarian (HTTP " + r.status + ")." });
  }

  const body = { ok: true, q, tracks: j.tracks.items.filter(t => t && t.id).map(shape), ts: Date.now() };
  cache.set(key, { body, exp: Date.now() + CACHE_MS });
  fails.delete(key);
  if (cache.size > 800) cache.clear();
  return json(200, Object.assign({}, body, { cached: false }));
};

// Dipakai uji: kosongkan cache & token antar kasus.
exports._resetForTests = () => { cache.clear(); fails.clear(); buckets.clear(); tok = null; };
