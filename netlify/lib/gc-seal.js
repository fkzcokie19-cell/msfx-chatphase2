// MSFX GAME CENTER (Tahap 4) — sesi game TERSEGEL.
// Sesi tidak disimpan di database saat dibuat (hemat tulis Firestore, tidak ada dokumen yatim). Server mengembalikan token buram:
// AES-256-GCM(JSON sesi) dengan AAD = uid pemilik. Klien tidak bisa membaca isinya (kunci jawaban kuis, seed server, skenario) dan tidak bisa
// mengubahnya (tag GCM). Token milik member lain TIDAK bisa dibuka oleh uid yang berbeda (AAD tidak cocok).
// Kunci diturunkan (HKDF-SHA256) dari GC_SESSION_SECRET bila diisi, jika tidak dari private key service account yang sudah ada.
"use strict";
const crypto = require("crypto");

class GcErr extends Error { constructor(c, code, m) { super(m || code); this.c = c; this.code = code; } }
const b64u = b => Buffer.from(b).toString("base64url");
const PREFIX = "gc1.", MAX_TOKEN = 6000;

let memo = { src: "", key: null };
function secretSource() {
  const e = process.env.GC_SESSION_SECRET;
  if (e && e.length >= 24) return e;
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (sa) { try { const j = JSON.parse(sa); if (j && typeof j.private_key === "string" && j.private_key.length > 200) return "sa:" + j.private_key; } catch { /* ditangani di bawah */ } }
  return "";
}
function key() {
  const s = secretSource(); if (!s) throw new GcErr(503, "not_configured", "Game resmi belum dikonfigurasi di server.");
  if (memo.src !== s) memo = { src: s, key: Buffer.from(crypto.hkdfSync("sha256", Buffer.from(s), Buffer.from("msfx-gc-v1-salt"), Buffer.from("msfx-gc-session-seal"), 32)) };
  return memo.key;
}

function seal(payload, uid) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from("gc|" + uid));
  const ct = Buffer.concat([c.update(JSON.stringify(payload), "utf8"), c.final()]);
  return PREFIX + b64u(Buffer.concat([iv, c.getAuthTag(), ct]));
}
// Melempar GcErr(404,"session_not_found") untuk SEMUA kegagalan (palsu, rusak, milik orang lain) agar tidak membocorkan alasan.
function open(token, uid) {
  const bad = () => new GcErr(404, "session_not_found", "Sesi tidak ditemukan.");
  if (typeof token !== "string" || token.length < 40 || token.length > MAX_TOKEN || !token.startsWith(PREFIX) || !/^[A-Za-z0-9_-]+$/.test(token.slice(PREFIX.length))) throw bad();
  let buf; try { buf = Buffer.from(token.slice(PREFIX.length), "base64url"); } catch { throw bad(); }
  if (buf.length < 12 + 16 + 2) throw bad();
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12)); d.setAAD(Buffer.from("gc|" + uid)); d.setAuthTag(buf.subarray(12, 28));
    const o = JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8"));
    if (!o || typeof o !== "object" || o.u !== uid) throw bad();
    return o;
  } catch (e) { if (e instanceof GcErr && e.code === "not_configured") throw e; throw bad(); }
}

const PFX = { gold: "G", quiz: "Q", rush: "R", mkt: "M" };
const newSid = game => (PFX[game] || "X") + b64u(crypto.randomBytes(16));
const SID_RE = /^[GQRMX][A-Za-z0-9_-]{22}$/;
// Angka acak kriptografis (bukan Math.random) untuk seed, pengacakan soal, dan skenario.
const rndFloat = () => crypto.randomBytes(6).readUIntBE(0, 6) / 281474976710656;
const rndInt = (lo, hi) => crypto.randomInt(lo, hi);          // [lo, hi)
const rndSeed = () => crypto.randomInt(1, 4294967296);        // uint32 ≥ 1
const shuffleCrypto = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };

module.exports = { GcErr, seal, open, newSid, SID_RE, rndFloat, rndInt, rndSeed, shuffleCrypto, _secretSource: secretSource };
