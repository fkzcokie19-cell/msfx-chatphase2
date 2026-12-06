// MSFX Market Hub — proxy harga spot (Netlify Function).
//
// MENGAPA FUNCTION INI ADA
// ============================================================================
// Sebelumnya index.html memuat `const TD_KEY = "..."` dan memanggil
// api.twelvedata.com LANGSUNG DARI BROWSER. Akibatnya key itu tersaji ke
// setiap pengunjung situs — siapa pun yang membuka view-source memilikinya,
// dan bisa menghabiskan kuota akun Anda. Netlify secrets scanning menangkapnya
// pada deploy Phase 2 (nilai yang sama juga dipasang sebagai env var).
//
// Sekarang key hanya ada di env var `TWELVE_DATA_API_KEY` (server), dan
// browser memanggil endpoint ini.
//
// KEUNTUNGAN KEDUA YANG LEBIH BESAR DARIPADA SOAL KEY: KUOTA.
// Twelve Data gratis = 800 panggilan/hari, 8/menit — untuk SATU akun, dibagi
// SELURUH member. Cache di browser (localStorage, 7 menit) bersifat
// per-perangkat, jadi 30 member online berarti sampai 30 panggilan tiap 7
// menit dan kuota habis dalam hitungan jam. Cache di sini dipakai bersama
// semua orang: maksimum ~205 panggilan/hari berapa pun jumlah membernya.
//
// YANG DIJAGA
//   - wajib ID token Community yang sah + email terverifikasi (bukan proxy terbuka)
//   - simbol dibatasi allowlist (tidak bisa dipakai sebagai proxy Twelve Data umum)
//   - rate limit per IP
//   - nilai API key tidak pernah ikut di respons maupun pesan error
"use strict";

const { API_KEY } = require("../../lib/fsrest.js");

// Simbol yang boleh diminta. Menambah simbol = tambah baris di sini.
// Tanpa allowlist, endpoint ini menjadi proxy Twelve Data umum yang memakai
// kuota Anda untuk permintaan siapa pun.
const ALLOWED = new Set(["XAU/USD"]);

// Harus sama dengan MAXAGE di MARKET_PROVIDER (index.html) agar klien tidak
// meminta lebih sering daripada yang dilayani cache ini.
const CACHE_MS = 7 * 60 * 1000;
// Setelah provider gagal, jangan coba lagi secepat itu — kegagalan beruntun
// tetap memakan kuota.
const FAIL_MS = 60 * 1000;

const cache = new Map();   // symbol -> { body, exp }
const fails = new Map();   // symbol -> exp
const buckets = new Map(); // ip -> { tokens, last }

function rateLimit(ip) {
  const now = Date.now(), b = buckets.get(ip) || { tokens: 12, last: now };
  b.tokens = Math.min(12, b.tokens + ((now - b.last) / 1000) * 0.2);
  b.last = now;
  if (b.tokens < 1) { buckets.set(ip, b); return false; }
  b.tokens -= 1; buckets.set(ip, b);
  if (buckets.size > 5000) buckets.clear();
  return true;
}

const clientIp = (e) => String(
  (e.headers && (e.headers["x-nf-client-connection-ip"] || e.headers["x-forwarded-for"])) || ""
).split(",")[0].trim() || "unknown";

const json = (code, obj) => ({
  statusCode: code,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  },
  body: JSON.stringify(obj),
});

exports.handler = async (event) => {
  if (event.httpMethod && event.httpMethod !== "GET") {
    return json(405, { ok: false, error: "GET only" });
  }
  if (!rateLimit(clientIp(event))) {
    return json(429, { ok: false, error: "Terlalu banyak permintaan." });
  }

  const symbol = ((event.queryStringParameters || {}).symbol || "").trim();
  if (!ALLOWED.has(symbol)) {
    // Sebutkan simbol yang diizinkan — ini bukan informasi sensitif, dan
    // memudahkan diagnosis ketika ada simbol baru yang lupa didaftarkan.
    return json(400, { ok: false, error: "Simbol tidak diizinkan.", allowed: [...ALLOWED] });
  }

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
  const hit = cache.get(symbol);
  if (hit && hit.exp > Date.now()) {
    return json(200, { ...hit.body, cached: true });
  }
  const failUntil = fails.get(symbol) || 0;
  if (failUntil > Date.now()) {
    // Sajikan data basi kalau ada — lebih baik daripada kosong, dan jujur
    // ditandai `stale` supaya UI bisa menampilkannya apa adanya.
    if (hit) return json(200, { ...hit.body, cached: true, stale: true });
    return json(503, { ok: false, error: "Data pasar sementara tidak tersedia." });
  }

  const key = process.env.TWELVE_DATA_API_KEY;
  if (!key) {
    return json(503, {
      ok: false,
      error: "TWELVE_DATA_API_KEY belum diset di environment Netlify.",
      code: "not_configured",
    });
  }

  // --- panggil provider ----------------------------------------------------
  let j;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(
      "https://api.twelvedata.com/quote?symbol=" + encodeURIComponent(symbol) + "&apikey=" + encodeURIComponent(key),
      { signal: ctrl.signal }
    );
    clearTimeout(t);
    j = await r.json();
  } catch (e) {
    fails.set(symbol, Date.now() + FAIL_MS);
    if (hit) return json(200, { ...hit.body, cached: true, stale: true });
    // Pesan error provider TIDAK diteruskan mentah — URL-nya memuat API key.
    return json(502, { ok: false, error: "Provider tidak terjangkau." });
  }

  if (!j || j.status === "error" || j.code) {
    fails.set(symbol, Date.now() + FAIL_MS);
    if (hit) return json(200, { ...hit.body, cached: true, stale: true });
    // `j.message` dari Twelve Data aman (tidak memuat key), tapi dipotong.
    return json(502, {
      ok: false,
      error: "Provider menolak permintaan.",
      detail: String((j && j.message) || "").slice(0, 120),
    });
  }

  const price = parseFloat(j.close);
  const change = parseFloat(j.change);
  const percent = parseFloat(j.percent_change);
  if (!isFinite(price)) {
    fails.set(symbol, Date.now() + FAIL_MS);
    if (hit) return json(200, { ...hit.body, cached: true, stale: true });
    return json(502, { ok: false, error: "Harga tidak terbaca dari provider." });
  }

  const body = {
    ok: true,
    symbol,
    price,
    change: isFinite(change) ? change : null,
    percentChange: isFinite(percent) ? percent : null,
    ts: Date.now(),
  };
  cache.set(symbol, { body, exp: Date.now() + CACHE_MS });
  fails.delete(symbol);
  return json(200, { ...body, cached: false });
};

// Dipakai uji: kosongkan cache antar kasus.
exports._resetForTests = () => { cache.clear(); fails.clear(); buckets.clear(); };
