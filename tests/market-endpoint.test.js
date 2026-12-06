// Uji endpoint /.netlify/functions/market — proxy harga spot Market Hub.
//
// Menutup temuan: API key Twelve Data dulu di-hard-code di index.html dan
// dipanggil langsung dari browser. Suite ini membuktikan penggantinya tidak
// mengulang kesalahan yang sama: bukan proxy terbuka, tidak membocorkan key,
// dan benar-benar menghemat kuota lewat cache bersama.
//
// Jaringan DITIRU seluruhnya (identitytoolkit + Twelve Data). Tidak ada
// panggilan nyata, tidak ada kuota yang terpakai.
//
// Jalankan: node tests/market-endpoint.test.js
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");

const FN = path.join(__dirname, "..", "netlify", "functions", "_impl", "market.js");
let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

function fresh() {
  delete require.cache[require.resolve(FN)];
  delete require.cache[require.resolve(path.join(__dirname, "..", "netlify", "lib", "fsrest.js"))];
  return require(FN);
}

const KEY = "KEY-RAHASIA-JANGAN-BOCOR-123456";
let calls, mode, realFetch;

function installFetch() {
  realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    calls.push(u);
    const res = (status, obj) => ({ ok: status >= 200 && status < 300, status, json: async () => obj });
    if (u.includes("identitytoolkit")) {
      if (mode.auth === "bad") return res(400, { error: {} });
      if (mode.auth === "unverified") return res(200, { users: [{ localId: "u1", emailVerified: false }] });
      return res(200, { users: [{ localId: "u1", emailVerified: true }] });
    }
    if (u.includes("twelvedata.com")) {
      if (mode.td === "throw") throw new Error("network down");
      if (mode.td === "error") return res(200, { status: "error", code: 429, message: "limit reached" });
      if (mode.td === "nan") return res(200, { close: "bukan-angka" });
      return res(200, { close: "4123.45", change: "12.30", percent_change: "0.30" });
    }
    throw new Error("fetch tak terduga: " + u);
  };
}

const EV = (opts = {}) => ({
  httpMethod: opts.method || "GET",
  headers: Object.assign(
    { "x-nf-client-connection-ip": opts.ip || ("10.1.1." + Math.floor(Math.random() * 250 + 1)) },
    opts.token === null ? {} : { authorization: "Bearer " + (opts.token || "ID-TOKEN-UJI") }
  ),
  queryStringParameters: "symbol" in opts ? (opts.symbol === null ? {} : { symbol: opts.symbol }) : { symbol: "XAU/USD" },
});

const body = (r) => JSON.parse(r.body);

(async function run() {
  console.log("\n====================================================================");
  console.log("UJI ENDPOINT MARKET — proxy harga spot Community");
  console.log("====================================================================\n");

  installFetch();
  process.env.TWELVE_DATA_API_KEY = KEY;

  const reset = (m = {}) => { calls = []; mode = Object.assign({ auth: "ok", td: "ok" }, m); };

  // ---------------------------------------------------------------- A. akses
  console.log("--- A. bukan proxy terbuka ---");

  reset();
  {
    const h = fresh().handler;
    const r = await h(EV({ token: null }));
    ok(r.statusCode === 401, "tanpa Authorization -> 401");
    ok(!calls.some((u) => u.includes("twelvedata")), "provider TIDAK dipanggil untuk permintaan tanpa token");
  }

  reset({ auth: "bad" });
  {
    const r = await fresh().handler(EV());
    ok(r.statusCode === 401, "token ditolak Google -> 401");
    ok(!calls.some((u) => u.includes("twelvedata")), "provider tidak dipanggil saat token tidak sah");
  }

  reset({ auth: "unverified" });
  {
    const r = await fresh().handler(EV());
    ok(r.statusCode === 401, "email belum terverifikasi -> 401");
    ok(!calls.some((u) => u.includes("twelvedata")), "provider tidak dipanggil untuk email belum terverifikasi");
  }

  reset();
  {
    const r = await fresh().handler(EV({ method: "POST" }));
    ok(r.statusCode === 405, "metode selain GET -> 405");
  }

  // ------------------------------------------------------------- B. allowlist
  console.log("\n--- B. allowlist simbol (tidak bisa jadi proxy Twelve Data umum) ---");

  for (const bad of ["EUR/USD", "AAPL", "../../etc", "", null]) {
    reset();
    const r = await fresh().handler(EV({ symbol: bad }));
    ok(r.statusCode === 400, `simbol "${bad}" ditolak 400`);
    ok(!calls.some((u) => u.includes("twelvedata")), `simbol "${bad}": kuota tidak terpakai`);
  }

  reset();
  {
    const r = await fresh().handler(EV({ symbol: "XAU/USD" }));
    ok(r.statusCode === 200, "simbol XAU/USD diizinkan");
  }

  // ------------------------------------------------------------- C. hasil
  console.log("\n--- C. bentuk jawaban ---");

  reset();
  {
    const b = body(await fresh().handler(EV()));
    ok(b.ok === true && b.symbol === "XAU/USD", "ok:true + simbol dikembalikan");
    ok(b.price === 4123.45, "price diparse sebagai angka: " + b.price);
    ok(b.change === 12.3, "change diparse: " + b.change);
    ok(b.percentChange === 0.3, "percentChange diparse: " + b.percentChange);
    ok(typeof b.ts === "number", "ada stempel waktu");
    ok(b.cached === false, "panggilan pertama bukan dari cache");
  }

  // ------------------------------------------------- D. cache = hemat kuota
  console.log("\n--- D. cache bersama (inti penghematan kuota) ---");

  reset();
  {
    const h = fresh().handler;
    await h(EV({ ip: "1.1.1.1" }));
    const n1 = calls.filter((u) => u.includes("twelvedata")).length;
    // Member BERBEDA (IP berbeda) meminta hal yang sama.
    const r2 = await h(EV({ ip: "2.2.2.2" }));
    const r3 = await h(EV({ ip: "3.3.3.3" }));
    const n2 = calls.filter((u) => u.includes("twelvedata")).length;
    ok(n1 === 1, "panggilan pertama menghubungi provider sekali");
    ok(n2 === 1, "dua member berikutnya dilayani cache — provider TIDAK dipanggil lagi");
    ok(body(r2).cached === true && body(r3).cached === true, "jawaban ditandai cached:true");
    ok(body(r2).price === 4123.45, "data dari cache tetap benar");
  }

  // --------------------------------------------------- E. kegagalan provider
  console.log("\n--- E. kegagalan provider ---");

  reset({ td: "error" });
  {
    const r = await fresh().handler(EV());
    ok(r.statusCode === 502, "provider menolak -> 502");
    ok(!r.body.includes(KEY), "API key TIDAK ikut di respons");
  }

  reset({ td: "throw" });
  {
    const r = await fresh().handler(EV());
    ok(r.statusCode === 502, "provider tidak terjangkau -> 502");
    ok(!r.body.includes(KEY), "API key tidak bocor lewat pesan error jaringan");
    ok(!/apikey=/.test(r.body), "URL provider (yang memuat key) tidak ikut di respons");
  }

  // Data basi lebih baik daripada kosong — dan ditandai jujur.
  reset();
  {
    const h = fresh().handler;
    await h(EV({ ip: "4.4.4.4" }));             // isi cache
    mode.td = "throw";                           // provider mati
    // Lewati masa cache supaya benar-benar mencoba provider lagi.
    const mod = fresh();                         // instance baru = cache kosong
    const r = await mod.handler(EV({ ip: "4.4.4.4" }));
    ok(r.statusCode === 502, "tanpa cache + provider mati -> 502, bukan data karangan");
  }

  reset({ td: "nan" });
  {
    const r = await fresh().handler(EV());
    ok(r.statusCode === 502, "harga tidak terbaca -> 502 (tidak mengarang angka)");
  }

  // ------------------------------------------------------ F. konfigurasi
  console.log("\n--- F. konfigurasi & batas ---");

  reset();
  {
    const prev = process.env.TWELVE_DATA_API_KEY;
    delete process.env.TWELVE_DATA_API_KEY;
    const r = await fresh().handler(EV());
    process.env.TWELVE_DATA_API_KEY = prev;
    ok(r.statusCode === 503 && body(r).code === "not_configured",
      "env var belum diset -> 503 not_configured (bukan 500 misterius)");
  }

  reset();
  {
    const h = fresh().handler;
    let limited = false;
    for (let i = 0; i < 20; i++) {
      const r = await h(EV({ ip: "9.9.9.9" }));
      if (r.statusCode === 429) { limited = true; break; }
    }
    ok(limited, "rate limit per IP bekerja");
  }

  reset();
  {
    const r = await fresh().handler(EV());
    ok(r.headers["Cache-Control"] === "no-store", "respons tidak boleh di-cache CDN");
    ok(r.headers["X-Content-Type-Options"] === "nosniff", "nosniff terpasang");
  }

  // -------------------------------------------- G. key tidak ada di sumber
  console.log("\n--- G. tidak ada key di berkas yang dikirim ke browser ---");
  {
    const fs = require("node:fs");
    const ROOT = path.join(__dirname, "..");
    const idx = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    ok(!/const\s+TD_KEY/.test(idx), "index.html tidak lagi memuat konstanta API key");
    ok(!idx.includes("api.twelvedata.com"), "index.html tidak memanggil provider langsung");
    ok(idx.includes("/.netlify/functions/market"), "index.html memanggil endpoint proxy");
    ok(/Authorization["']?\s*:\s*["']Bearer/.test(idx), "panggilan proxy membawa Authorization");
    // Pemindai rahasia Netlify membandingkan NILAI env var dengan berkas.
    ok(!idx.includes(KEY), "nilai key uji tidak ada di index.html");
  }

  global.fetch = realFetch;
  console.log("\n====================================================================");
  console.log(`UJI ENDPOINT MARKET — ${pass} lulus, ${fail} gagal`);
  console.log("====================================================================");
  if (fail) { fails.forEach((m) => console.log(" - " + m)); process.exit(1); }
})();
