// MSFX TURN credentials (Netlify Function).
// Kunci TURN HANYA ada di Environment Variables Netlify, tidak pernah di frontend.
//
// DUA PENYEDIA DIDUKUNG. Yang dipakai ditentukan dari env var yang terisi:
//
//   A) Cloudflare Realtime TURN  (DIUTAMAKAN bila terisi)
//        CF_TURN_KEY_ID      — id TURN key dari dashboard Cloudflare
//        CF_TURN_KEY_SECRET  — secret-nya
//
//   B) Open Relay — TURN gratis, TANPA akun & TANPA kartu (opsional, nyalakan sendiri)
//        OPENRELAY=1         — nyalakan
//        OPENRELAY_HOST      — opsional, kalau penyedianya mengganti host
//        OPENRELAY_SECRET    — opsional, kalau penyedianya mengganti secret
//
//   C) Metered
//        METERED_DOMAIN      — mis. namaapp.metered.live
//        METERED_API_KEY
//
// Keluarannya SELALU berbentuk ARRAY server ICE ([{urls,username,credential},…]),
// bentuk yang sudah dibaca frontend. Mengganti penyedia TIDAK mengubah frontend.
const crypto = require("crypto");
const API_KEY = "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4";   // Firebase Web API key (publik, sama dengan push.js) — hanya untuk verifikasi token
const CF_TTL = 86400;                                        // 24 jam (maks Cloudflare 172800)
const OR_TTL = 43200;                                        // 12 jam
const OR_HOST_DEF = "staticauth.openrelay.metered.ca";
const OR_SECRET_DEF = "openrelayprojectsecret";

/* Chrome dan Firefox MEMBLOKIR port 53, jadi URL itu harus dibuang sebelum
   dikirim ke browser. Kalau dibiarkan, ia hanya menambah kandidat yang pasti
   gagal dan memperlambat pemeriksaan ICE. */
const dropBlocked = u => !/:53(\?|$)/.test(String(u));

async function cloudflare(id, secret) {
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate`, {
    method: "POST",
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl: CF_TTL })
  });
  if (!r.ok) return { code: 502, body: { error: "turn upstream " + r.status } };
  const j = await r.json().catch(() => null);
  const s = j && j.iceServers;
  if (!s || !s.urls) return { code: 502, body: { error: "turn upstream kosong" } };
  const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(dropBlocked);
  if (!urls.length) return { code: 502, body: { error: "turn upstream tanpa URL terpakai" } };
  return { code: 200, body: [{ urls, username: s.username, credential: s.credential }] };
}

/* Open Relay (TURN gratis dari Metered) memakai "static auth secret": kredensial
   TIDAK diminta lewat API, melainkan dihitung sendiri di server memakai skema
   TURN REST API — username = "<kedaluwarsa>:<id>", credential = HMAC-SHA1 dari
   username memakai secret bersama. Karena dihitung lokal, tidak perlu akun,
   tidak perlu API key, dan tidak perlu kartu.

   JUJUR: nilai host & secret di bawah berasal dari halaman Open Relay milik
   Metered dan BELUM diverifikasi dengan alokasi sungguhan. Karena itu ia hanya
   aktif kalau dinyalakan sendiri lewat env var, dan hasilnya bisa langsung
   dibuktikan lewat ?calldiag=1 — kalau alokasinya gagal, diagnostik akan
   mengatakannya apa adanya. Host & secret bisa ditimpa lewat env var kalau
   penyedianya mengubah nilainya, tanpa menyentuh kode. */
function openRelay(host, secret) {
  const user = (Math.floor(Date.now() / 1000) + OR_TTL) + ":msfx";
  const cred = crypto.createHmac("sha1", secret).update(user).digest("base64");
  return { code: 200, body: [{
    urls: [`turn:${host}:80`, `turn:${host}:80?transport=tcp`, `turn:${host}:443`, `turns:${host}:443?transport=tcp`],
    username: user, credential: cred }] };
}

async function metered(dom, key) {
  const r = await fetch(`https://${dom}/api/v1/turn/credentials?apiKey=${encodeURIComponent(key)}`);
  if (!r.ok) return { code: 502, body: { error: "turn upstream " + r.status } };
  const l = await r.json().catch(() => null);
  return { code: 200, body: Array.isArray(l) ? l : [] };
}

exports.handler = async event => {
  const h = { "Content-Type": "application/json", "Cache-Control": "no-store" }, out = (c, b) => ({ statusCode: c, headers: h, body: JSON.stringify(b) });
  try {
    const idt = (event.headers.authorization || "").replace(/^Bearer /, ""); if (!idt) return out(401, { error: "no token" });
    const lk = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) });
    const u = ((await lk.json()).users || [])[0]; if (!lk.ok || !u || !u.emailVerified) return out(401, { error: "invalid token" });

    const cfId = process.env.CF_TURN_KEY_ID, cfSec = process.env.CF_TURN_KEY_SECRET;
    if (cfId && cfSec) { const r = await cloudflare(cfId, cfSec); return out(r.code, r.body); }

    /* Didahulukan daripada Metered: kalau ini sampai dinyalakan, artinya Metered
       memang sedang tidak bisa dipakai. */
    if (/^(1|true|ya)$/i.test(String(process.env.OPENRELAY || ""))) {
      const r = openRelay(process.env.OPENRELAY_HOST || OR_HOST_DEF, process.env.OPENRELAY_SECRET || OR_SECRET_DEF);
      return out(r.code, r.body);
    }

    const dom = process.env.METERED_DOMAIN, key = process.env.METERED_API_KEY;
    if (dom && key && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(dom)) { const r = await metered(dom, key); return out(r.code, r.body); }

    return out(503, { error: "TURN belum dikonfigurasi" });
  } catch (e) { return out(500, { error: "turn error" }); }
};
