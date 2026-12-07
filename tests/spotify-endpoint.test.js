// Uji endpoint /.netlify/functions/spotify — pencarian lagu untuk MSFX Music Room (v49).
//
// Yang dibuktikan suite ini:
//   * Client Secret Spotify TIDAK pernah muncul di respons mana pun, termasuk pesan error.
//   * Bukan proxy terbuka: tanpa ID token Community yang sah -> 401; email belum terverifikasi -> 401.
//   * `preview_url` Spotify TIDAK diteruskan ke klien (supaya tak ada jalan memutar audio di luar Embed resmi).
//   * Cache DIBAGI seluruh member: pencarian kata kunci sama tidak memanggil Spotify dua kali.
//   * Kuota dijaga: 429 dari Spotify dihormati (Retry-After) dan tidak ditembak ulang lebih cepat.
//   * Kredensial belum diset -> 503 not_configured (bukan diam-diam mengarang hasil).
//
// Jaringan DITIRU seluruhnya (identitytoolkit + accounts.spotify.com + api.spotify.com).
// Tidak ada panggilan nyata, tidak ada kuota Spotify yang terpakai.
//
// Jalankan: node tests/spotify-endpoint.test.js
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");

const FN = path.join(__dirname, "..", "netlify", "functions", "_impl", "spotify.js");
let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

const SECRET = "SECRET-SPOTIFY-JANGAN-BOCOR-98765";
const CLIENT = "CLIENT-ID-SPOTIFY-55555";
let calls, mode, realFetch, hdrs = [];

function fresh() {
  delete require.cache[require.resolve(FN)];
  delete require.cache[require.resolve(path.join(__dirname, "..", "netlify", "lib", "fsrest.js"))];
  return require(FN);
}
const TRACK = (id, name) => ({
  id, name, explicit: false, duration_ms: 214000,
  artists: [{ name: "Artis Satu" }, { name: "Artis Dua" }],
  album: { name: "Album Uji", images: [{ url: "https://i.scdn.co/image/besar", width: 640 }, { url: "https://i.scdn.co/image/sedang", width: 300 }] },
  preview_url: "https://p.scdn.co/mp3-preview/RAHASIA-PREVIEW",
});

function installFetch() {
  realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("spotify.com")) hdrs.push((init && init.headers) || {});
    // text() ikut disediakan: jalur token membaca text() lalu JSON.parse, supaya balasan HTML
    // (mis. saat Spotify memblokir) tidak terbaca sebagai galat jaringan yang menyesatkan.
    const res = (status, obj, headers) => ({
      ok: status >= 200 && status < 300, status,
      json: async () => obj,
      text: async () => (typeof obj === "string" ? obj : JSON.stringify(obj)),
      headers: { get: (k) => (headers || {})[String(k).toLowerCase()] || null },
    });
    if (u.includes("identitytoolkit")) {
      if (mode.auth === "bad") return res(400, { error: {} });
      if (mode.auth === "unverified") return res(200, { users: [{ localId: "u1", emailVerified: false }] });
      return res(200, { users: [{ localId: "u1", emailVerified: true }] });
    }
    if (u.includes("accounts.spotify.com")) {
      if (mode.token === "bad") return res(400, { error: "invalid_client", error_description: "Invalid client: " + CLIENT });
      if (mode.token === "down") throw new Error("ECONNRESET");
      return res(200, { access_token: "AKSES-SEMENTARA-XYZ", expires_in: 3600, token_type: "Bearer" });
    }
    if (u.includes("api.spotify.com")) {
      if (mode.search === "429") return res(429, { error: { status: 429 } }, { "retry-after": "17" });
      if (mode.search === "down") throw new Error("ETIMEDOUT");
      if (mode.search === "garbage") return res(200, { nope: true });
      if (mode.search === "html") return { ok: false, status: 403, json: async () => { throw new SyntaxError("Unexpected token <"); },
        text: async () => "<html><head><title>403 Forbidden</title></head><body>no</body></html>",
        headers: { get: () => null } };
      if (mode.search === "empty") return { ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); },
        text: async () => "", headers: { get: () => null } };
      return res(200, { tracks: { items: [TRACK("abc123", "Lagu Pertama"), TRACK("def456", "Lagu Kedua"), null] } });
    }
    throw new Error("host tak terduga di uji: " + u);
  };
}
const ev = (q, o = {}) => ({
  httpMethod: "GET",
  queryStringParameters: Object.assign({ q }, o.qp || {}),
  headers: Object.assign({ authorization: o.noAuth ? "" : "Bearer ID-TOKEN-MEMBER", "x-nf-client-connection-ip": o.ip || "1.2.3.4" }, o.headers || {}),
});
const call = async (fn, q, o) => { const r = await fn.handler(ev(q, o)); return { code: r.statusCode, body: JSON.parse(r.body), headers: r.headers }; };
const leaks = (r) => JSON.stringify(r).includes(SECRET) || JSON.stringify(r).includes(CLIENT);

(async () => {
  installFetch();
  process.env.FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || "AIzaUJI";

  // ---- A. kredensial belum diset ----
  { calls = []; mode = {}; delete process.env.SPOTIFY_CLIENT_ID; delete process.env.SPOTIFY_CLIENT_SECRET;
    const fn = fresh(); const r = await call(fn, "daft punk");
    ok(r.code === 503 && r.body.code === "not_configured", "A1 kredensial belum diset -> 503 not_configured (bukan hasil karangan)");
    ok(!calls.some(u => u.includes("api.spotify.com")), "A2 tanpa kredensial, Spotify tidak dipanggil sama sekali"); }

  process.env.SPOTIFY_CLIENT_ID = CLIENT;
  process.env.SPOTIFY_CLIENT_SECRET = SECRET;

  // ---- B. identitas ----
  { calls = []; mode = {}; const fn = fresh();
    const r1 = await call(fn, "jazz", { noAuth: true });
    ok(r1.code === 401 && !calls.some(u => u.includes("spotify.com")), "B1 tanpa token -> 401 dan Spotify tidak dipanggil");
    calls = []; mode = { auth: "unverified" };
    const r2 = await call(fn, "jazz");
    ok(r2.code === 401 && !calls.some(u => u.includes("spotify.com")), "B2 email belum terverifikasi -> 401 dan Spotify tidak dipanggil");
    calls = []; mode = { auth: "bad" };
    const r3 = await call(fn, "jazz");
    ok(r3.code === 401, "B3 token ditolak identitytoolkit -> 401"); }

  // ---- C. kueri ----
  { mode = {}; const fn = fresh();
    ok((await call(fn, "")).code === 400, "C1 kueri kosong -> 400");
    ok((await call(fn, "x".repeat(81))).code === 400, "C2 kueri > 80 huruf -> 400");
    const r = await fn.handler(Object.assign(ev("jazz"), { httpMethod: "POST" }));
    ok(r.statusCode === 405, "C3 selain GET -> 405"); }

  // ---- D. pencarian berhasil & bentuk data ----
  { calls = []; hdrs = []; mode = {}; const fn = fresh();
    const r = await call(fn, "Lagu Uji");
    ok(r.code === 200 && r.body.ok === true && r.body.tracks.length === 2, "D1 pencarian berhasil -> 2 lagu (entri null dibuang)");
    const t = r.body.tracks[0];
    ok(t.id === "abc123" && t.name === "Lagu Pertama" && t.artist === "Artis Satu, Artis Dua" && t.album === "Album Uji",
      "D2 metadata lagu dipetakan benar (judul, artis gabungan, album)");
    ok(t.img === "https://i.scdn.co/image/sedang", "D3 sampul memakai ukuran sedang (>=160px), bukan yang terbesar");
    ok(t.url === "https://open.spotify.com/track/abc123" && t.ms === 214000 && t.explicit === false, "D4 tautan Spotify, durasi, dan penanda explicit ikut");
    ok(t.hasPreview === true && !("preview_url" in t) && !JSON.stringify(r.body).includes("p.scdn.co"),
      "D5 preview_url TIDAK diteruskan ke klien (hanya penanda hasPreview) -> audio hanya bisa lewat Embed resmi");
    ok(!leaks(r.body), "D6 respons sukses tidak memuat Client ID maupun Secret");
    // D7-D8: setiap permintaan ke Spotify menyatakan ingin JSON dan menyebut dirinya.
    // Tanpa Accept, galat bisa kembali sebagai HTML dan muncul di sisi kita sebagai SyntaxError tanpa petunjuk.
    ok(hdrs.length >= 2 && hdrs.every(h => h.Accept === "application/json"),
      "D7 permintaan token DAN pencarian sama-sama menyatakan Accept: application/json");
    ok(hdrs.every(h => typeof h["User-Agent"] === "string" && h["User-Agent"].indexOf("MSFX") === 0),
      "D8 setiap permintaan menyertakan User-Agent yang jelas"); }

  // ---- E. cache bersama (hemat kuota) ----
  { calls = []; mode = {}; const fn = fresh();
    await call(fn, "hemat kuota");
    const n1 = calls.filter(u => u.includes("api.spotify.com")).length;
    const r2 = await call(fn, "HEMAT KUOTA", { ip: "9.9.9.9" });                 // member lain, beda huruf besar/kecil
    const n2 = calls.filter(u => u.includes("api.spotify.com")).length;
    ok(n1 === 1 && n2 === 1 && r2.body.cached === true, "E1 kata kunci sama dari member lain dilayani cache bersama (Spotify dipanggil 1x)");
    const n3before = calls.filter(u => u.includes("accounts.spotify.com")).length;
    await call(fn, "kueri lain");
    const n3after = calls.filter(u => u.includes("accounts.spotify.com")).length;
    ok(n3before === n3after, "E2 token aplikasi dipakai ulang dari memori (tidak minta token baru tiap pencarian)"); }

  // ---- F. kegagalan provider ----
  { calls = []; mode = { search: "429" }; const fn = fresh();
    const r = await call(fn, "kena limit");
    ok(r.code === 429 && r.headers["Retry-After"] === "17", "F1 429 Spotify diteruskan dengan Retry-After dari provider");
    calls = [];
    const r2 = await call(fn, "kena limit");
    ok(!calls.some(u => u.includes("api.spotify.com")), "F2 selama masa tunggu, Spotify TIDAK ditembak ulang");
    mode = { search: "down" }; const fn2 = fresh();
    const r3 = await call(fn2, "provider mati");
    ok(r3.code === 502 && !leaks(r3.body), "F3 provider tak terjangkau -> 502 tanpa membocorkan kredensial");
    mode = { search: "garbage" }; const fn3 = fresh();
    ok((await call(fn3, "respons aneh")).code === 502, "F4 respons tidak berbentuk -> 502 (bukan daftar kosong yang menyesatkan)"); }

  // ---- F2. label langkah pada kegagalan (supaya bisa dibedakan saat memperbaiki) ----
  { calls = []; mode = { token: "down" }; const fn = fresh();
    const r = await call(fn, "token mati");
    ok(r.code === 502 && typeof r.body.code === "string" && r.body.code.indexOf("token_") === 0,
      "F5 gagal di langkah token diberi label token_* (dapat: " + r.body.code + ")");
    ok(!leaks(r.body), "F6 label langkah tidak membocorkan kredensial");
    mode = { search: "down" }; const fn2 = fresh();
    const r2 = await call(fn2, "pencarian mati");
    ok(r2.body.code && r2.body.code.indexOf("search_") === 0,
      "F7 gagal di langkah pencarian diberi label search_* (dapat: " + r2.body.code + ")");
    mode = { search: "garbage" }; const fn3 = fresh();
    const r3 = await call(fn3, "balasan aneh");
    ok(r3.body.code === "search_http_200", "F8 balasan tidak berbentuk diberi label beserta status HTTP"); }

  // ---- F3. balasan bukan JSON HARUS menyebut status HTTP, bukan menyamar jadi galat jaringan ----
  // Ini kegagalan nyata yang sempat terjadi di produksi: Spotify membalas badan bukan-JSON,
  // r.json() melempar SyntaxError di dalam try pengambilan, dan statusnya hilang.
  { mode = { search: "html" }; const fn = fresh();
    const r = await call(fn, "balasan html");
    ok(r.body.code === "search_body_403", "F9 balasan HTML -> search_body_403 (status terbaca, bukan search_net_SyntaxError)");
    ok(String(r.body.error).indexOf("403") >= 0, "F10 pesan menyebut status HTTP-nya");
    ok(!leaks(r.body), "F11 cuplikan badan tidak membocorkan kredensial");
    mode = { search: "empty" }; const fn2 = fresh();
    const r2 = await call(fn2, "badan kosong");
    ok(r2.body.code === "search_body_200" && String(r2.body.error).indexOf("badan kosong") >= 0,
      "F12 badan kosong dilaporkan apa adanya beserta statusnya"); }

  // ---- G. kredensial salah ----
  { calls = []; mode = { token: "bad" }; const fn = fresh();
    const r = await call(fn, "kredensial salah");
    ok(r.code === 503 && r.body.code === "bad_credentials", "G1 kredensial ditolak Spotify -> 503 bad_credentials");
    ok(!leaks(r.body), "G2 pesan penolakan Spotify TIDAK diteruskan mentah (bisa memuat Client ID)");
    mode = { token: "down" }; const fn2 = fresh();
    ok((await call(fn2, "token mati")).code === 502, "G3 endpoint token tak terjangkau -> 502"); }

  // ---- H. rate limit per IP ----
  { mode = {}; const fn = fresh();
    let limited = false;
    for (let i = 0; i < 24; i++) { const r = await call(fn, "banjir " + i, { ip: "7.7.7.7" }); if (r.code === 429) { limited = true; break; } }
    ok(limited, "H1 permintaan beruntun dari satu IP akhirnya kena rate limit 429"); }

  global.fetch = realFetch;
  console.log("\n====================================================================");
  console.log(`UJI ENDPOINT SPOTIFY — ${pass} lulus, ${fail} gagal`);
  console.log("====================================================================");
  if (fail) { fails.forEach((m) => console.log(" - " + m)); process.exit(1); }
})();
