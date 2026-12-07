// Uji endpoint /.netlify/functions/youtube — pencarian lagu untuk MSFX Music Room (v50).
//
// Yang dibuktikan suite ini:
//   * YOUTUBE_API_KEY TIDAK pernah muncul di respons mana pun, termasuk pesan error.
//   * Bukan proxy terbuka: tanpa ID token Community yang sah -> 401; email belum terverifikasi -> 401.
//   * Tidak ada URL media (googlevideo.com) yang diteruskan — hanya id video + metadata tampilan.
//   * Video yang TIDAK BISA DITANAM, privat, siaran langsung, lebih dari 1 jam, atau diblokir di
//     wilayah ID disaring di server, bukan dibiarkan jadi kotak hitam di layar member.
//   * Bentuk hasil tetap muat di batas Rules v51 (trackId <= 40, img <= 300, ms <= 3.600.000),
//     sehingga Rules TIDAK perlu diubah saat pindah dari Spotify ke YouTube.
//   * Cache DUA LAPIS bekerja: kata kunci sama tidak memanggil search.list dua kali.
//   * Kuota dijaga: `search.list` hanya 100/hari, jadi anggaran harian menahan sebelum habis,
//     dan balasan quotaExceeded dari YouTube dijawab 429 dengan Retry-After.
//   * Kegagalan Firestore (lapis cache) TIDAK mematikan pencarian — hanya menghilangkan hematnya.
//   * Balasan bukan-JSON tetap membawa kode status HTTP-nya (pelajaran dari bug Spotify 403:
//     JSON.parse di dalam try yang sama menelan status dan menyesatkan diagnosis).
//   * Key belum diset -> 503 not_configured (bukan diam-diam mengarang hasil).
//
// Jaringan DITIRU seluruhnya (identitytoolkit + googleapis/youtube + oauth2 + firestore).
// Tidak ada panggilan nyata, tidak ada kuota YouTube yang terpakai.
//
// Jalankan: node tests/youtube-endpoint.test.js
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");

const FN = path.join(__dirname, "..", "netlify", "functions", "_impl", "youtube.js");
const FSREST = path.join(__dirname, "..", "netlify", "lib", "fsrest.js");
let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

const KEY = "KUNCI-YOUTUBE-JANGAN-BOCOR-98765";
let calls, mode, realFetch, store;

/* Kunci RSA SUNGGUHAN untuk service account tiruan.
   fsrest.js menandatangani JWT dengan crypto.createSign(...).sign(private_key). Dengan kunci
   karangan seperti "x", sign() MELEMPAR, lalu dua jalur cache Firestore gagal diam-diam dan
   suite ini akan tampak membuktikan hal yang tidak diujinya. Kunci dibuat sekali di sini;
   tanda tangannya toh diterima oleh endpoint oauth2 yang ditiru. */
const RSA = require("node:crypto").generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const SA = JSON.stringify({ client_email: "uji@msfx.test", private_key: RSA.privateKey });

function fresh() {
  delete require.cache[require.resolve(FN)];
  delete require.cache[require.resolve(FSREST)];
  return require(FN);
}

/* ---------- data tiruan ---------- */
const SITEM = id => ({ id: { kind: "youtube#video", videoId: id }, snippet: { title: "Judul " + id, channelTitle: "Kanal " + id } });
function VITEM(id, o) {
  o = o || {};
  return {
    id,
    snippet: {
      title: o.title || ("Judul " + id), channelTitle: o.channel || ("Kanal " + id),
      liveBroadcastContent: o.live || "none",
      thumbnails: { default: { url: "https://i.ytimg.com/vi/" + id + "/default.jpg" }, medium: { url: "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg" } },
    },
    contentDetails: Object.assign({ duration: o.dur || "PT3M34S" }, o.region ? { regionRestriction: o.region } : {}),
    status: { embeddable: o.embeddable === undefined ? true : o.embeddable, privacyStatus: o.privacy || "public" },
  };
}

function installFetch() {
  realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    calls.push(u);
    const res = (status, obj, headers) => ({
      ok: status >= 200 && status < 300, status,
      json: async () => obj,
      text: async () => (typeof obj === "string" ? obj : JSON.stringify(obj)),
      headers: { get: k => (headers || {})[String(k).toLowerCase()] || null },
    });

    if (u.includes("identitytoolkit")) {
      if (mode.auth === "bad") return res(400, { error: {} });
      if (mode.auth === "unverified") return res(200, { users: [{ localId: "u1", emailVerified: false }] });
      return res(200, { users: [{ localId: "u1", emailVerified: true }] });
    }
    if (u.includes("oauth2.googleapis.com")) {
      if (mode.fs === "down") throw new Error("ECONNRESET");
      return res(200, { access_token: "SA-TOKEN", expires_in: 3600 });
    }
    if (u.includes("firestore.googleapis.com")) {
      if (mode.fs === "down") throw new Error("ECONNRESET");
      const m = /documents\/(.+?)(\?|$)/.exec(u);
      const key = m ? decodeURIComponent(m[1]) : "";
      if (init && init.method === "PATCH") { store[key] = JSON.parse(init.body).fields; return res(200, {}); }
      if (!store[key]) return res(404, {});
      return res(200, { fields: store[key] });
    }
    if (u.includes("/youtube/v3/search")) {
      if (mode.search === "down") throw new Error("ETIMEDOUT");
      if (mode.search === "html") return res(403, "<html><title>403</title><body>Forbidden</body></html>");
      if (mode.search === "quota") return res(403, { error: { errors: [{ reason: "quotaExceeded" }], code: 403 } });
      if (mode.search === "badkey") return res(400, { error: { errors: [{ reason: "keyInvalid" }], code: 400, message: "API key not valid: " + KEY } });
      if (mode.search === "empty") return res(200, { items: [] });
      return res(200, { items: (mode.searchIds || ["aaa", "bbb", "ccc"]).map(SITEM) });
    }
    if (u.includes("/youtube/v3/videos")) {
      if (mode.detail === "down") throw new Error("ETIMEDOUT");
      if (mode.detail === "quota") return res(403, { error: { errors: [{ reason: "quotaExceeded" }], code: 403 } });
      return res(200, { items: mode.detailItems || [VITEM("aaa"), VITEM("bbb"), VITEM("ccc")] });
    }
    throw new Error("host tak ditiru: " + u);
  };
}
const restoreFetch = () => { global.fetch = realFetch; };

function reset(m) {
  calls = []; store = {}; mode = Object.assign({ auth: "good" }, m || {});
  process.env.YOUTUBE_API_KEY = KEY;
  process.env.FIREBASE_SERVICE_ACCOUNT = SA;
}
const ev = (q, extra) => Object.assign({
  httpMethod: "GET", queryStringParameters: Object.assign({ q: q === undefined ? "lagu uji" : q }, (extra && extra.qs) || {}),
  headers: Object.assign({ authorization: "Bearer IDTOKEN" }, (extra && extra.headers) || {}),
}, (extra && extra.ev) || {});
const run = async (fn, q, extra) => { const r = await fn.handler(ev(q, extra)); return { r, b: JSON.parse(r.body) }; };
const nSearch = () => calls.filter(u => u.includes("/youtube/v3/search")).length;

(async () => {
  installFetch();

  // ===================== A. KERAHASIAAN KEY =====================
  {
    reset(); let fn = fresh();
    const { b } = await run(fn, "sabrina carpenter");
    ok(!JSON.stringify(b).includes(KEY), "A1 nilai API key tidak muncul di respons sukses");

    reset({ search: "badkey" }); fn = fresh();
    const bad = await run(fn, "apa saja");
    ok(bad.r.statusCode === 503 && bad.b.code === "bad_key", "A2 key ditolak -> 503 bad_key");
    ok(!JSON.stringify(bad.b).includes(KEY), "A3 nilai key TIDAK diteruskan walau YouTube menyebutnya di pesan galat");
    ok(/YOUTUBE_API_KEY/.test(bad.b.error), "A4 pesan menyebut NAMA env var (petunjuk perbaikan), bukan nilainya");

    const src = require("node:fs").readFileSync(FN, "utf8");
    ok(/process\.env\.YOUTUBE_API_KEY/.test(src), "A5 key dibaca dari process.env, tidak ditulis di berkas");
    ok(!new RegExp(KEY).test(src), "A6 tidak ada key literal di sumber");

    reset(); fn = fresh();
    const { b: b2 } = await run(fn, "lagu");
    ok(!/googlevideo\.com/.test(JSON.stringify(b2)), "A7 tidak ada URL media googlevideo.com yang diteruskan");
    ok(b2.tracks.every(t => Object.keys(t).every(k => k !== "preview_url" && k !== "media")), "A8 tidak ada field URL media pada hasil");
  }

  // ===================== B. GERBANG IDENTITAS =====================
  {
    reset(); let fn = fresh();
    const noTok = await fn.handler(ev("lagu", { headers: { authorization: "" } }));
    ok(noTok.statusCode === 401, "B1 tanpa ID token -> 401");
    ok(nSearch() === 0, "B2 tanpa token: YouTube tidak dipanggil sama sekali");

    reset({ auth: "bad" }); fn = fresh();
    const badTok = await run(fn, "lagu");
    ok(badTok.r.statusCode === 401, "B3 ID token ditolak -> 401");

    reset({ auth: "unverified" }); fn = fresh();
    const unv = await run(fn, "lagu");
    ok(unv.r.statusCode === 401, "B4 email belum terverifikasi -> 401");
    ok(nSearch() === 0, "B5 email belum terverifikasi: kuota YouTube tidak terpakai");
  }

  // ===================== C. VALIDASI MASUKAN =====================
  {
    reset(); const fn = fresh();
    const post = await fn.handler(Object.assign(ev("lagu"), { httpMethod: "POST" }));
    ok(post.statusCode === 405, "C1 metode selain GET -> 405");

    const empty = await run(fn, "");
    ok(empty.r.statusCode === 400, "C2 kueri kosong -> 400");

    const longq = await run(fn, "x".repeat(81));
    ok(longq.r.statusCode === 400, "C3 kueri > 80 karakter -> 400");

    const spaces = await run(fn, "   ");
    ok(spaces.r.statusCode === 400, "C4 kueri hanya spasi -> 400");

    reset(); const fn2 = fresh();
    await run(fn2, "lagu", { qs: { limit: "999" } });
    const su = calls.find(u => u.includes("/youtube/v3/search"));
    const mr = Number(new URL(su).searchParams.get("maxResults"));
    ok(mr <= 10, "C5 limit berlebih dijepit ke batas aman (maxResults " + mr + " <= 10)");
  }

  // ===================== D. BELUM DIKONFIGURASI =====================
  {
    reset(); delete process.env.YOUTUBE_API_KEY; const fn = fresh();
    const { r, b } = await run(fn, "lagu");
    ok(r.statusCode === 503 && b.code === "not_configured", "D1 key belum diset -> 503 not_configured");
    ok(/YOUTUBE_API_KEY/.test(b.error), "D2 pesan menyebut env var yang harus diisi");
    ok(nSearch() === 0, "D3 key belum diset: tidak menembak YouTube");
    ok(b.ok === false && !b.tracks, "D4 tidak mengarang hasil kosong yang terbaca seperti sukses");
  }

  // ===================== E. HASIL & PENYARINGAN =====================
  {
    reset(); let fn = fresh();
    const { r, b } = await run(fn, "lagu uji");
    ok(r.statusCode === 200 && b.ok === true, "E1 jalur normal -> 200 ok");
    ok(b.tracks.length === 3, "E2 tiga hasil diteruskan");
    const t = b.tracks[0];
    ok(t.id === "aaa" && t.name === "Judul aaa" && t.artist === "Kanal aaa", "E3 id/judul/kanal dipetakan benar");
    ok(t.ms === 214000, "E4 durasi PT3M34S -> 214000 ms");
    ok(/i\.ytimg\.com/.test(t.img), "E5 sampul memakai thumbnail YouTube");
    ok(t.hasPreview === true, "E6 ditandai lagu penuh (bukan pratinjau terpotong)");

    const su = calls.find(u => u.includes("/youtube/v3/search"));
    const sp = new URL(su).searchParams;
    ok(sp.get("videoEmbeddable") === "true", "E7 minta HANYA video yang boleh ditanam");
    ok(sp.get("videoCategoryId") === "10", "E8 dibatasi kategori Music");
    ok(sp.get("type") === "video", "E9 type=video (wajib agar dua filter di atas berlaku)");
    ok(sp.get("regionCode") === "ID", "E10 ketersediaan mengikuti pasar Indonesia");

    // penyaringan satu per satu
    const cases = [
      ["E11 video tidak boleh ditanam disaring", { embeddable: false }],
      ["E12 video privat disaring", { privacy: "private" }],
      ["E13 siaran langsung disaring (durasi tidak tetap)", { live: "live" }],
      ["E14 durasi > 1 jam disaring (batas Rules, bukan dipotong)", { dur: "PT1H0M1S" }],
      ["E15 durasi nol/tak terbaca disaring", { dur: "bukan-durasi" }],
      ["E16 diblokir di ID disaring", { region: { blocked: ["ID", "SG"] } }],
      ["E17 allowed tanpa ID disaring", { region: { allowed: ["US", "JP"] } }],
    ];
    for (const [label, bad] of cases) {
      reset({ searchIds: ["aaa", "bbb"], detailItems: [VITEM("aaa", bad), VITEM("bbb")] });
      fn = fresh();
      const got = await run(fn, "lagu " + label);
      ok(got.b.tracks.length === 1 && got.b.tracks[0].id === "bbb", label);
    }

    reset({ searchIds: ["aaa", "bbb", "ccc"], detailItems: [VITEM("aaa"), VITEM("bbb"), VITEM("ccc")] });
    fn = fresh();
    const lim = await run(fn, "lagu", { qs: { limit: "2" } });
    ok(lim.b.tracks.length === 2, "E18 limit dihormati pada hasil akhir");

    reset({ search: "empty" }); fn = fresh();
    const none = await run(fn, "kata kunci tanpa hasil");
    ok(none.r.statusCode === 200 && none.b.ok === true && none.b.tracks.length === 0, "E19 nol hasil -> 200 ok dengan daftar kosong, bukan error");
    ok(!calls.some(u => u.includes("/youtube/v3/videos")), "E20 nol hasil: videos.list tidak dipanggil (hemat unit)");

    reset({ searchIds: ["aaa"], detailItems: [VITEM("aaa", { dur: "PT1H2M3S" })] }); fn = fresh();
    const longv = await run(fn, "mix panjang");
    ok(longv.b.tracks.length === 0, "E21 video 1 jam 2 menit disaring (di atas batas Rules)");
  }

  // ===================== F. CACHE DUA LAPIS =====================
  {
    reset(); let fn = fresh();
    const a = await run(fn, "lagu sama");
    const after1 = nSearch();
    const b2 = await run(fn, "lagu sama");
    ok(nSearch() === after1, "F1 kueri sama: search.list TIDAK dipanggil dua kali");
    ok(b2.b.cached === true, "F2 panggilan kedua ditandai cached");
    ok(a.b.cached === false, "F3 panggilan pertama ditandai bukan cached");
    ok(JSON.stringify(a.b.tracks) === JSON.stringify(b2.b.tracks), "F4 isi dari cache identik");

    const c = await run(fn, "LAGU SAMA");
    ok(nSearch() === after1, "F5 beda huruf besar/kecil tetap kena cache yang sama");

    const d = await run(fn, "lagu sama", { qs: { limit: "3" } });
    ok(nSearch() > after1, "F6 limit berbeda = kunci cache berbeda (tidak menyajikan jumlah yang salah)");

    // lapis 2: cache Firestore bertahan walau memori hilang (cold start / deploy)
    reset(); fn = fresh();
    await run(fn, "bertahan lintas deploy");
    const spent = nSearch();
    const keys = Object.keys(store).filter(k => k.startsWith("musicCache/q"));
    ok(keys.length === 1, "F7 hasil ikut disimpan ke cache Firestore");
    const saved = store;                               // simpan isi Firestore
    const fn2 = fresh();                               // modul baru = memori kosong, seperti cold start
    store = saved; calls = [];
    const warm = await run(fn2, "bertahan lintas deploy");
    ok(nSearch() === 0, "F8 setelah cold start: dilayani cache Firestore, kuota search TIDAK terpakai");
    ok(warm.b.shared === true && warm.b.cached === true, "F9 ditandai berasal dari cache bersama");
    ok(warm.b.tracks.length === 3, "F10 isi dari cache Firestore utuh");
    ok(spent === 1, "F11 keseluruhan hanya satu panggilan search.list untuk dua cold start");
  }

  // ===================== G. KUOTA =====================
  {
    reset({ search: "quota" }); let fn = fresh();
    const q = await run(fn, "kuota habis");
    ok(q.r.statusCode === 429 && q.b.code === "quota", "G1 quotaExceeded dari YouTube -> 429 code quota");
    ok(q.r.headers["Retry-After"], "G2 429 membawa Retry-After");
    ok(!/tidak terjangkau/i.test(q.b.error), "G3 kuota habis TIDAK disamakan dengan gangguan jaringan");
    ok(/kuota/i.test(q.b.error), "G4 pesan menyebut kuota apa adanya");

    // anggaran harian menahan SEBELUM kuota YouTube benar-benar habis
    reset(); fn = fresh();
    const day = new Date(Date.now() - 8 * 3600000).toISOString().slice(0, 10);
    store["musicCache/_budget"] = { day: { stringValue: day }, n: { integerValue: "90" } };
    const stop = await run(fn, "anggaran sudah habis");
    ok(stop.r.statusCode === 429 && stop.b.code === "budget", "G5 anggaran harian tercapai -> 429 code budget");
    ok(nSearch() === 0, "G6 anggaran tercapai: search.list tidak ditembak lagi");
    ok(/100\/hari|100 \/hari|kuota/i.test(stop.b.error), "G7 pesan menjelaskan batas harian");

    reset(); fn = fresh();
    store["musicCache/_budget"] = { day: { stringValue: "1999-01-01" }, n: { integerValue: "90" } };
    const newday = await run(fn, "hari baru");
    ok(newday.r.statusCode === 200, "G8 penghitung hari lain tidak menahan hari ini (anggaran direset per hari)");

    reset(); fn = fresh();
    await run(fn, "catat pemakaian");
    const bud = store["musicCache/_budget"];
    ok(!!(bud && bud.n && Number(bud.n.integerValue || bud.n.doubleValue) === 1), "G9 pemakaian search dicatat ke Firestore");

    reset(); fn = fresh();
    await run(fn, "sekali");
    const n1 = Number((store["musicCache/_budget"] || { n: {} }).n.integerValue || 0);
    await run(fn, "sekali");                          // kena cache
    const n2 = Number((store["musicCache/_budget"] || { n: {} }).n.integerValue || 0);
    ok(n1 === 1 && n2 === 1, "G10 hasil dari cache TIDAK menambah pemakaian kuota");
  }

  // ===================== H. KETAHANAN =====================
  {
    reset({ search: "down" }); let fn = fresh();
    const down = await run(fn, "jaringan mati");
    ok(down.r.statusCode === 502, "H1 pencarian gagal jaringan -> 502");
    ok(/search_net_|search_timeout/.test(down.b.code || ""), "H2 kegagalan DIBERI LABEL langkahnya (" + down.b.code + ")");

    reset({ search: "html" }); fn = fresh();
    const html = await run(fn, "balasan html");
    ok(html.r.statusCode === 502, "H3 balasan bukan-JSON -> 502");
    ok(/403/.test(html.b.code || ""), "H4 KODE STATUS HTTP ikut terbawa (" + html.b.code + ") — pelajaran bug Spotify");
    ok(!JSON.stringify(html.b).includes(KEY), "H5 cuplikan badan tidak membocorkan key");

    reset({ detail: "down" }); fn = fresh();
    const det = await run(fn, "durasi gagal");
    ok(det.r.statusCode === 502 && /detail_/.test(det.b.code || ""), "H6 kegagalan videos.list dilabeli terpisah (" + det.b.code + ")");

    // Firestore mati: pencarian HARUS tetap jalan, hanya kehilangan hematnya
    reset({ fs: "down" }); fn = fresh();
    const nofs = await run(fn, "firestore mati");
    ok(nofs.r.statusCode === 200 && nofs.b.ok === true, "H7 Firestore tidak terjangkau: pencarian TETAP berhasil");
    ok(nofs.b.tracks.length === 3, "H8 hasil utuh walau cache bersama gagal");

    reset(); delete process.env.FIREBASE_SERVICE_ACCOUNT; fn = fresh();
    const nosa = await run(fn, "tanpa service account");
    ok(nosa.r.statusCode === 200 && nosa.b.ok === true, "H9 tanpa FIREBASE_SERVICE_ACCOUNT: pencarian tetap jalan");

    // rate limit per IP
    reset(); fn = fresh();
    let got429 = false;
    for (let i = 0; i < 14; i++) {
      const r = await fn.handler(ev("kueri " + i, { headers: { "x-nf-client-connection-ip": "9.9.9.9" } }));
      if (r.statusCode === 429) { got429 = true; break; }
    }
    ok(got429, "H10 rate limit per IP menahan penyalahgunaan");
  }

  // ===================== I. PARSER DURASI ISO 8601 =====================
  {
    const m = fresh()._isoMs;
    ok(m("PT3M34S") === 214000, "I1 PT3M34S -> 214000");
    ok(m("PT1H2M3S") === 3723000, "I2 PT1H2M3S -> 3723000");
    ok(m("PT45S") === 45000, "I3 PT45S -> 45000");
    ok(m("PT2H") === 7200000, "I4 PT2H -> 7200000");
    ok(m("PT4M") === 240000, "I5 PT4M -> 240000");
    ok(m("P1DT1H") === 90000000, "I6 P1DT1H -> 90000000 (akan disaring karena > 1 jam)");
    ok(m("") === 0 && m(null) === 0 && m("bukan") === 0, "I7 masukan tak terbaca -> 0 (disaring, bukan dianggap 0 detik yang valid)");
    ok(m("PT3M34.5S") === 214500, "I8 detik berdesimal terbaca");
  }

  // ===================== J. TETAP MUAT DI RULES v51 =====================
  // Ini yang membuat migrasi Spotify -> YouTube TIDAK memerlukan Rules baru.
  {
    reset({
      searchIds: ["aaaaaaaaaaa"],
      detailItems: [VITEM("aaaaaaaaaaa", { title: "T".repeat(400), channel: "K".repeat(400), dur: "PT59M59S" })],
    });
    const fn = fresh();
    const { b } = await run(fn, "batas rules");
    const t = b.tracks[0];
    ok(t.id.length <= 40, "J1 trackId " + t.id.length + " karakter <= 40 (mrStr trackId)");
    ok(t.name.length <= 160, "J2 judul " + t.name.length + " <= 160 (mrStr trackName)");
    ok(t.artist.length <= 160, "J3 kanal " + t.artist.length + " <= 160 (mrStr trackArtist)");
    ok(t.img.length <= 300, "J4 sampul " + t.img.length + " <= 300 (mrStr trackImg)");
    ok(t.ms >= 0 && t.ms <= 3600000, "J5 durasi " + t.ms + " dalam 0..3.600.000 (trackMs)");
    ok(Number.isFinite(t.ms), "J6 durasi angka terbatas (bukan NaN yang akan ditolak Rules)");

    const rules = require("node:fs").readFileSync(path.join(__dirname, "..", "firestore-rules-v51-MUSIC-USULAN.txt"), "utf8");
    /* Yang penting BUKAN kata "Spotify" di komentar, melainkan apakah ADA ATURAN yang
       terikat ke satu penyedia. Komentar tidak dieksekusi Firestore; kalau baris logikanya
       netral, Rules yang sudah di-deploy tetap benar dan TIDAK perlu di-paste ulang. */
    const logic = rules.split("\n").filter(l => !/^\s*\/\//.test(l) && l.trim());
    ok(!logic.some(l => /spotify|youtube/i.test(l)), "J7 tidak ada BARIS ATURAN yang menyebut penyedia — netral sumber, tidak perlu deploy ulang");
    ok(logic.length > 700, "J8a berkas Rules utuh (" + logic.length + " baris aturan, v50 tidak hilang)");
    ok(/match \/musicRooms\/\{rid\}/.test(rules) && /match \/callPrefs/.test(rules), "J8b blok Music DAN blok v50 (/callPrefs) dua-duanya masih ada");
    ok(/mrStr\(d\.trackId, 40\)/.test(rules), "J8 batas trackId di Rules masih 40 seperti yang diuji di atas");

    // id dokumen cache harus lolos safePath() fsrest ([A-Za-z0-9_-/] saja)
    const cid = fn._cacheId("judul dengan spasi & tanda / aneh?", 8);
    ok(/^[A-Za-z0-9_\-]+$/.test(cid), "J9 id cache aman sebagai path Firestore (" + cid.slice(0, 24) + "…)");
    ok(cid.length <= 121, "J10 id cache tidak melewati batas panjang id dokumen");
  }

  // ===================== K. KLIEN MEMAKAI ENDPOINT BARU =====================
  {
    const fsx = require("node:fs");
    const mr = fsx.readFileSync(path.join(__dirname, "..", "music", "mr.js"), "utf8");
    ok(/functions\/youtube\?/.test(mr), "K1 klien memanggil /.netlify/functions/youtube");
    ok(!/functions\/spotify/.test(mr), "K2 tidak ada sisa panggilan ke endpoint spotify");
    ok(!fsx.existsSync(path.join(__dirname, "..", "netlify", "functions", "spotify.mjs")), "K3 function spotify sudah dihapus");
    ok(!fsx.existsSync(path.join(__dirname, "..", "netlify", "functions", "_impl", "spotify.js")), "K4 impl spotify sudah dihapus");
    ok(/YOUTUBE_API_KEY/.test(mr), "K5 klien menyebut env var yang benar saat belum dikonfigurasi");
    ok(/iframe_api/.test(mr), "K6 klien memakai IFrame Player API resmi");
    ok(!/googlevideo|ytdl|audio-only|audioOnly/i.test(mr), "K7 tidak ada upaya mengambil audio di luar pemutar resmi");
    ok(/playsinline/.test(mr), "K8 playsinline diset (tanpa ini iOS memaksa layar penuh)");
    ok(/seekTo/.test(mr), "K9 sinkron posisi memakai seekTo yang terdokumentasi");
  }

  restoreFetch();
  console.log("\n====================================================================");
  console.log("UJI ENDPOINT YOUTUBE (v50) — " + pass + " lulus, " + fail + " gagal");
  if (fail) { console.log("GAGAL:"); fails.forEach(f => console.log("  - " + f)); }
  console.log("====================================================================");
  process.exit(fail ? 1 : 0);
})().catch(e => { restoreFetch(); console.error("GALAT SUITE:", e); process.exit(1); });
