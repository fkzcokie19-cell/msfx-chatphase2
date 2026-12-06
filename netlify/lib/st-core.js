// MSFX STORE 2.0 (Stage 2–4) — inti backend Store: galat terstruktur, penahan laju, identitas (ID token Firebase diverifikasi ke Google) dan peran member.
// Hanya backend (service account lewat fsx.js). Tidak ada sistem autentikasi kedua: konvensi SAMA dengan game.js / points.js.
// Disalin (bukan di-import) dari game.js agar Game Center tidak ikut terpengaruh bila berubah — fsx.js tetap satu-satunya kode bersama.
"use strict";
const crypto = require("crypto");
const X = require("./fsx.js");

class StErr extends Error { constructor(c, code, message, field, data) { super(message); this.c = c; this.code = code; if (field) this.field = field; if (data) this.data = data; } }   // data = tambahan JSON untuk klien (mis. kuotasi keranjang pada 409)
const ADMINS = ["FOUNDER", "ADMIN"], SKEW = 60e3;
const ON = new Set(["1", "on", "true", "yes"]);
// Saklar STORE_V2 (default MATI): hanya "1/on/true/yes" yang membuka Store untuk semua member. Nilai lain (kosong, 0, off, salah ketik) = tertutup untuk member;
// FOUNDER/ADMIN tetap bisa masuk (mode pratinjau) agar katalog bisa diisi sebelum dibuka.
const isOpen = () => ON.has(String(process.env.STORE_V2 || "").trim().toLowerCase());
// Saklar STORE_UPLOAD (default MATI): menampilkan tombol unggah gambar di editor admin. Hanya boleh dinyalakan SETELAH Firebase Storage aktif dan Storage Rules usulan dipublikasikan
// (lihat storage-rules-v46-USULAN.txt). Tidak memberi izin apa pun: izin tulis ke Storage ditentukan Storage Rules, bukan saklar ini.
const uploadOn = () => ON.has(String(process.env.STORE_UPLOAD || "").trim().toLowerCase());

/* ---------- penahan laju DALAM MEMORI (lapisan pertama; per instance) ---------- */
const hits = new Map(), blocked = new Map();
function lim(key, max, ms, now) {
  const b = blocked.get(key); if (b && b > now) return false;
  let h = hits.get(key); if (!h || h.r <= now) { h = { n: 0, r: now + ms }; hits.set(key, h); }
  if (++h.n > max) { blocked.set(key, h.r); return false; }
  if (hits.size > 8000) { for (const [k, v] of hits) if (v.r <= now) hits.delete(k); if (hits.size > 8000) hits.clear(); }
  return true;
}
const h8 = uid => crypto.createHash("sha256").update(String(uid)).digest("hex").slice(0, 8);

/* ---------- cache sederhana (hemat kuota baca Firestore) ---------- */
const cached = (m, k, ttl, now) => { const v = m.get(k); return v && v.t + ttl > now ? v.v : undefined; };
const put = (m, k, v, now, cap = 3000) => { if (m.size > cap) m.clear(); m.set(k, { t: now, v }); };

/* ---------- kegagalan database -> 503 generik (pesan mentah tidak pernah dikirim ke klien) ---------- */
// `stage` = petunjuk diagnostik NON-rahasia untuk pemilik situs, mis. "get_429" = baca ditolak karena kuota Firestore habis.
const stageOf = m => { m = String(m || ""); const k = /^(oauth|get|query|begin|commit|rate)\b/.exec(m); if (!k) return "other"; const s = /^\S+ (\d{3})\b/.exec(m); return k[1] + (s ? "_" + s[1] : ""); };
async function db(fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof StErr || e instanceof X.Err) throw e;
    console.error("[store] db", String(e && e.message).slice(0, 80));
    const g = new StErr(503, "db_unavailable", "Layanan Store sedang tidak tersedia. Coba lagi nanti."); g.stage = stageOf(e && e.message); throw g;
  }
}

/* ---------- identitas ---------- */
function peek(tok) {   // penyaring kasar SEBELUM memanggil Google (bukan dasar kepercayaan)
  if (typeof tok !== "string" || tok.length < 100 || tok.length > 4096) return null;
  const p = tok.split("."); if (p.length !== 3 || !p.every(x => /^[A-Za-z0-9_-]+$/.test(x))) return null;
  try { return JSON.parse(Buffer.from(p[1], "base64url").toString("utf8")); } catch { return null; }
}
async function who(event, now) {
  const hd = event.headers || {}, idt = String(hd.authorization || hd.Authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!idt) throw new StErr(401, "no_token", "Masuk dulu.");
  const b = peek(idt); if (!b) throw new StErr(401, "invalid_token", "Sesi login tidak valid. Masuk ulang.");
  if (!(b.exp * 1000 > now - SKEW)) throw new StErr(401, "token_expired", "Sesi login kedaluwarsa. Masuk ulang.");
  if (b.aud !== X.PID || b.iss !== "https://securetoken.google.com/" + X.PID) throw new StErr(401, "invalid_token", "Sesi login tidak valid. Masuk ulang.");
  if (b.firebase && b.firebase.sign_in_provider === "anonymous") throw new StErr(401, "anonymous", "Akun anonim tidak diizinkan.");
  let lk, j;
  const down = stage => Object.assign(new StErr(503, "auth_unavailable", "Verifikasi login sementara tidak tersedia. Coba lagi."), { stage });
  try { lk = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${X.API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) }); j = await lk.json(); }
  catch { throw down("lookup_net"); }
  if (lk.status >= 500 || lk.status === 429) throw down("lookup_" + lk.status);
  const us = lk.ok && j && Array.isArray(j.users) ? j.users[0] : null;
  if (!us || !us.localId) throw new StErr(401, "invalid_token", "Sesi login tidak valid. Masuk ulang.");
  if (us.disabled) throw new StErr(403, "account_disabled", "Akun dinonaktifkan.");
  if (!us.emailVerified) throw new StErr(401, "email_unverified", "Email belum terverifikasi.");
  return { uid: us.localId };
}

/* ---------- peran dari Firestore (sumber tepercaya), BUKAN dari klien ---------- */
const profC = new Map();
async function member(uid, now, fresh) {
  let p = fresh ? undefined : cached(profC, uid, 120e3, now);
  if (p === undefined) { p = (await db(() => X.get(`profiles/${uid}`))) || null; put(profC, uid, p, now); }
  if (!p || p.status !== "active") throw new StErr(403, "not_active", "Akun belum aktif.");
  return { uid, role: String(p.role || "").toUpperCase(), status: p.status, name: String(p.name || "Member").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 30) || "Member" };
}
const isAdmin = m => ADMINS.includes(m.role);
const isFounder = m => m.role === "FOUNDER";          // Stage 4: hanya FOUNDER yang boleh mengubah rekening pembayaran

const reset = () => { hits.clear(); blocked.clear(); profC.clear(); };
module.exports = { StErr, ADMINS, isOpen, uploadOn, lim, h8, cached, put, db, stageOf, who, member, isAdmin, isFounder, reset };
