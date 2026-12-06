// MSFX WELCOME BOT — backend tepercaya.
// ============================================================================
// APA INI
//   Mengirim SATU pesan sambutan atas nama "MSFX AI Bot" ke room penyambutan
//   ketika seorang member baru selesai mendaftar.
//
//   Ini BUKAN AI percakapan. Ia tidak memanggil model bahasa dan tidak membalas
//   apa pun. Ia menyusun satu pesan dari template yang bisa diubah admin, lalu
//   menuliskannya satu kali. Penamaan "AI Bot" mengikuti identitas yang diminta
//   Founder; kemampuannya sengaja dinyatakan apa adanya di sini supaya tidak
//   ada yang mengira ada percakapan AI di baliknya. MSFX AI yang sesungguhnya
//   (tanya-jawab) ada di ai.js dan TIDAK tersambung ke sini.
//
// KENAPA DI BACKEND, BUKAN DI KLIEN
//   Pesan ini memakai identitas yang bukan milik siapa pun yang memanggilnya.
//   Firestore Rules menolak setiap pesan yang `uid`-nya bukan uid penulisnya,
//   jadi klien SECARA STRUKTURAL tidak bisa menulis pesan sebagai bot — bahkan
//   bila ia memalsukan isi permintaan. Hanya service account yang bisa, dan
//   kuncinya tidak pernah meninggalkan server.
//
// KENAPA ROOM PENYAMBUTANNYA "umum", BUKAN "general"
//   Sejak v49, room 'general' bernama "Diskusi Eksklusif" dan dikunci VIP ke
//   atas. Pendaftar baru berrole PUBLIC — mereka tidak bisa MEMBACA room itu.
//   Menyambut seseorang di ruangan yang tidak bisa ia lihat sama saja dengan
//   tidak menyambutnya. Room penyambutan tetap bisa diubah admin lewat config.
//
// ANTI-GANDA (dua lapis, keduanya atomik)
//   1. Penanda `welcomes/{uid}` dibuat dengan create-only: percobaan kedua
//      mendapat 409 dan berhenti.
//   2. Id pesan sambutannya DETERMINISTIK (`welcome_<uid>`), juga create-only.
//      Jadi walaupun lapis pertama entah bagaimana lolos — retry, reconnect,
//      dua permintaan paralel, fungsi dijalankan ulang — pesan kedua tetap
//      mustahil ditulis. Tidak ada jendela balapan baca-lalu-tulis di sini.
"use strict";

const R = require("../../lib/fsrest.js");

const BOT_UID = "msfx-ai-bot";
const BOT_NAME = "MSFX AI Bot";
const CFG_PATH = "appConfig/welcomeBot";
const DEFAULT_ROOM = "umum";
const MAX_AGE_MS = 7 * 24 * 3600e3;   // sambutan hanya untuk akun yang mendaftar <= 7 hari lalu
const ADMINS = ["FOUNDER", "ADMIN"];
const MAX_TEXT = 1500;

/* Template bawaan. Dipakai hanya bila admin belum pernah menyimpan teksnya.
   {name} diganti nama profil, {link} diganti tautan permanen room. */
const DEFAULT_TEXT =
  "Welcome to MSFX Private Community! 🔥\n\n" +
  "Halo {name}, selamat datang di komunitas MSFX. Silakan perkenalkan diri di room ini, " +
  "ikuti diskusi market, dan manfaatkan room yang tersedia sesuai akses membership kamu.\n\n" +
  "Tetap disiplin, jaga etika diskusi, dan trade dengan risk management yang baik.\n\n" +
  "— MSFX AI Bot";

const J = (c, o) => ({
  statusCode: c,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  body: JSON.stringify(o),
});

/** Verifikasi ID token Firebase lewat Identity Toolkit (pola yang sama dengan push.js/market.js). */
async function verify(idToken) {
  const lk = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${R.API_KEY}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) }
  );
  const u = ((await lk.json()).users || [])[0];
  if (!lk.ok || !u || !u.localId) return null;
  // emailVerified diwajibkan: tanpa itu, satu alamat email palsu bisa memicu
  // pesan bot berkali-kali dengan akun-akun baru.
  if (!u.emailVerified) return null;
  return { uid: String(u.localId) };
}

async function readCfg() {
  let c = null;
  try { c = await R.get(CFG_PATH); } catch (e) { c = null; }
  return {
    enabled: !(c && c.enabled === false),           // default: aktif
    room: (c && typeof c.room === "string" && /^[a-z0-9_-]{1,32}$/.test(c.room)) ? c.room : DEFAULT_ROOM,
    text: (c && typeof c.text === "string" && c.text.trim()) ? c.text.slice(0, MAX_TEXT) : DEFAULT_TEXT,
  };
}

/** Tautan permanen room — memakai parameter ?room= yang sudah jadi routing aplikasi. */
const roomLink = (origin, room) => `${origin}/?room=${encodeURIComponent(room)}`;

const handler = async (event) => {
  if (event.httpMethod !== "POST") return J(405, { ok: false, error: "POST only" });
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    return J(503, { ok: false, code: "not_configured", error: "Welcome bot belum dikonfigurasi di server." });
  }

  const h = event.headers || {};
  const raw = String(h.authorization || h.Authorization || "");
  const idToken = raw.startsWith("Bearer ") ? raw.slice(7).trim() : "";
  if (!idToken) return J(401, { ok: false, error: "Token tidak ada." });

  let me;
  try { me = await verify(idToken); } catch (e) { return J(502, { ok: false, error: "Verifikasi identitas gagal." }); }
  if (!me) return J(401, { ok: false, error: "Token tidak sah." });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (e) { return J(400, { ok: false, error: "Format permintaan tidak valid." }); }
  const action = String(body.action || "welcome");

  // ---------- pengaturan admin ----------
  if (action === "config" || action === "configSave") {
    let prof = null;
    try { prof = await R.get("profiles/" + me.uid); } catch (e) { prof = null; }
    // Peran dibaca dari profiles (sumber tepercaya), BUKAN dari isi permintaan.
    if (!prof || ADMINS.indexOf(String(prof.role || "")) < 0) {
      return J(403, { ok: false, error: "Khusus admin." });
    }
    if (action === "config") return J(200, { ok: true, config: await readCfg(), botName: BOT_NAME, defaultText: DEFAULT_TEXT });

    const cfg = await readCfg();
    const next = {
      enabled: typeof body.enabled === "boolean" ? body.enabled : cfg.enabled,
      room: (typeof body.room === "string" && /^[a-z0-9_-]{1,32}$/.test(body.room)) ? body.room : cfg.room,
      text: (typeof body.text === "string" && body.text.trim()) ? body.text.trim().slice(0, MAX_TEXT) : cfg.text,
      updatedAt: new Date(),
      updatedBy: me.uid,
    };
    await R.set(CFG_PATH, next);
    return J(200, { ok: true, config: { enabled: next.enabled, room: next.room, text: next.text } });
  }

  if (action !== "welcome") return J(400, { ok: false, error: "Aksi tidak dikenal." });

  // ---------- sambutan ----------
  const cfg = await readCfg();
  if (!cfg.enabled) return J(200, { ok: true, skipped: "disabled" });

  let prof = null;
  try { prof = await R.get("profiles/" + me.uid); } catch (e) { prof = null; }
  if (!prof) return J(404, { ok: false, error: "Profil belum ada." });

  /* Pagar usia akun. Penanda create-only saja tidak cukup: member lama belum
     punya penanda, jadi satu permintaan dari klien lama akan menyambut mereka
     seolah baru mendaftar — 54 orang sekaligus. Sambutan hanya untuk akun yang
     memang baru. */
  const joinedAt = typeof prof.joinedAt === "number" ? prof.joinedAt : Date.parse(prof.joinedAt || "") || 0;
  if (joinedAt && Date.now() - joinedAt > MAX_AGE_MS) return J(200, { ok: true, skipped: "too_old" });

  // Lapis 2: penanda create-only.
  let first;
  try { first = await R.create("welcomes/" + me.uid, { at: new Date(), room: cfg.room }); }
  catch (e) { return J(502, { ok: false, error: "Gagal mencatat sambutan." }); }
  if (!first) return J(200, { ok: true, skipped: "already" });

  const origin = String(h.origin || h.Origin || "").replace(/\/+$/, "") || "";
  const nama = String(prof.name || "Member").slice(0, 30);
  const body2 = cfg.text
    .split("{name}").join(nama)
    .split("{link}").join(origin ? roomLink(origin, cfg.room) : "")
    .slice(0, MAX_TEXT);

  // Lapis 3: id pesan deterministik, juga create-only.
  let wrote;
  try {
    wrote = await R.create(`rooms/${cfg.room}/messages/welcome_${me.uid}`, {
      uid: BOT_UID, name: BOT_NAME, body: body2,
      bot: true,                 // penanda ini TIDAK ada di daftar field yang
                                 // boleh ditulis klien pada Rules, jadi member
                                 // biasa tidak bisa menyamar jadi bot.
      likes: [], likeCount: 0, createdAt: new Date(),
    });
  } catch (e) { return J(502, { ok: false, error: "Gagal mengirim sambutan." }); }

  return J(200, { ok: true, sent: wrote === true, room: cfg.room, skipped: wrote ? undefined : "already" });
};

exports.handler = handler;
exports.BOT_UID = BOT_UID;
exports.BOT_NAME = BOT_NAME;
exports.DEFAULT_TEXT = DEFAULT_TEXT;
exports.DEFAULT_ROOM = DEFAULT_ROOM;
