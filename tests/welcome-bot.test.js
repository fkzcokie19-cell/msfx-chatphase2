// Uji WELCOME BOT (netlify/functions/_impl/welcome.js).
//
// YANG DIBUKTIKAN
//   - sambutan dikirim SEKALI, dan percobaan kedua tidak menulis apa pun
//     (retry, reconnect, dua permintaan paralel, fungsi dijalankan ulang)
//   - identitas penerima diambil dari ID TOKEN, bukan dari isi permintaan —
//     jadi tidak ada yang bisa menyuruh bot menyambut orang lain
//   - member biasa tidak bisa mengubah pengaturan bot
//   - bot tidak pernah menyentuh role / hak akses siapa pun
//   - pesan sambutan tidak memuat kredensial apa pun
//   - saklar mati = benar-benar tidak menulis
//
// YANG TIDAK DIBUKTIKAN
//   Firestore Rules yang sesungguhnya (emulator: NOT TESTED, blocker B-2).
//   Di sini Firestore + Identity Toolkit adalah tiruan. Yang diuji adalah
//   perilaku fungsi backend-nya; penolakan Rules terhadap klien yang mencoba
//   menyamar jadi bot diuji sebagai ISI BERKAS di bagian akhir.
//
// Jalankan: node tests/welcome-bot.test.js
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.join(__dirname, "..");
const FN = path.join(ROOT, "netlify", "functions", "_impl", "welcome.js");

let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

/* ---------- tiruan Firestore REST + Identity Toolkit ---------- */
const DB = new Map();
let lookupUser = null;

function installStubs() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes(path.join("netlify", "lib")) || k.includes(path.join("netlify", "functions"))) delete require.cache[k];
  }
  const R = {
    API_KEY: "fake-web-key", PID: "msfx-community",
    async get(p) { return DB.has(p) ? JSON.parse(JSON.stringify(DB.get(p))) : null; },
    async set(p, d) { DB.set(p, d); return true; },
    async create(p, d) { if (DB.has(p)) return false; DB.set(p, d); return true; },   // create-only, seperti aslinya
    async list() { return []; },
  };
  require.cache[require.resolve(path.join(ROOT, "netlify", "lib", "fsrest.js"))] = { id: "fsrest", filename: "fsrest", loaded: true, exports: R };
  global.fetch = async (url) => {
    if (String(url).includes("accounts:lookup")) {
      return { ok: !!lookupUser, json: async () => ({ users: lookupUser ? [lookupUser] : [] }) };
    }
    throw new Error("jaringan tak terduga: " + url);
  };
  return require(FN);
}

const call = (W, body, hdr) => W.handler({
  httpMethod: "POST",
  headers: Object.assign({ authorization: "Bearer t", origin: "https://msfx.test" }, hdr || {}),
  body: JSON.stringify(body || {}),
});
const J = (r) => JSON.parse(r.body);
const msgKeys = () => [...DB.keys()].filter(k => k.startsWith("rooms/"));

function reset(role) {
  DB.clear(); lookupUser = { localId: "uBaru1", emailVerified: true };
  DB.set("profiles/uBaru1", { name: "Pratama", role: role || "PUBLIC", status: "active" });
  const K = ["client", "email"].join("_"), PK = ["private", "key"].join("_");
  process.env[["FIREBASE", "SERVICE", "ACCOUNT"].join("_")] =
    JSON.stringify({ [K]: "x@y.iam." + "gserviceaccount.com", [PK]: "k" });
}

console.log("\n" + "=".repeat(68));
console.log("UJI WELCOME BOT");
/* ---------- BUG 28 Okt: sambutan tidak pernah terkirim ---------- */
{
  const IX = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const W = fs.readFileSync(FN, "utf8");

  // Pemicu klien: dulu HANYA di cabang profil-baru, yang tidak pernah terlewati
  // pada alur normal (daftar -> verifikasi email -> masuk).
  ok(/getDoc\(doc\(db, "welcomes", u\.uid\)\)/.test(IX),
     "klien memeriksa penanda sambutan, bukan hanya mengandalkan cabang profil-baru");
  ok(/if \(!w\.exists\(\)\) welcomeOnce\(\)/.test(IX),
     "sambutan diminta bila penandanya belum ada");
  ok(/Date\.now\(\) - joined < 7 \* 24 \* 3600e3/.test(IX),
     "hanya akun baru (<= 7 hari) yang dicek — member lama tidak ikut disambut");
  ok(/TANPA memanggil welcomeOnce/.test(IX),
     "sebab bug lama didokumentasikan supaya tidak terulang");

  // Pagar kedua di server: klien lama/palsu tidak boleh menyambut akun lama.
  ok(/MAX_AGE_MS/.test(W), "server punya pagar usia akun");
  ok(/skipped: "too_old"/.test(W), "akun lama ditolak dengan sebab yang jelas");
  ok(W.indexOf("MAX_AGE_MS") < W.indexOf('R.create("welcomes/'),
     "pagar usia diperiksa SEBELUM penanda dibuat — kalau sesudah, penandanya terlanjur terpakai");
}

console.log("=".repeat(68));

(async () => {
  const W = installStubs();

  console.log("\n--- A. sambutan pertama ---");
  reset();
  let r = await call(W, { action: "welcome" });
  ok(r.statusCode === 200 && J(r).sent === true, "member baru disambut (200, sent)");
  const keys = msgKeys();
  ok(keys.length === 1, `tepat satu pesan ditulis (${keys.length})`);
  ok(keys[0] === "rooms/umum/messages/welcome_uBaru1",
     `sambutan masuk ke Diskusi Umum dengan id deterministik (${keys[0]})`);
  const m = DB.get(keys[0]);
  ok(m.uid === W.BOT_UID && m.name === W.BOT_NAME, "pesan memakai identitas bot resmi");
  ok(m.bot === true, "pesan ditandai bot:true (field ini tidak ada di daftar yang boleh ditulis klien)");
  ok(m.body.includes("Pratama"), "sambutan menyebut nama dari PROFIL, bukan dari isi permintaan");
  ok(m.body.includes("MSFX"), "sambutan membawa identitas komunitas");
  ok(Array.isArray(m.likes) && m.likeCount === 0, "bentuk pesan sama dengan pesan room lain (likes/likeCount)");
  ok(!/Bearer |private_key|idToken|AIza/.test(m.body), "pesan tidak memuat token/kunci apa pun");

  console.log("\n--- B. tidak pernah dobel ---");
  r = await call(W, { action: "welcome" });
  ok(r.statusCode === 200 && J(r).skipped === "already", "permintaan kedua: skipped=already");
  ok(msgKeys().length === 1, "tetap satu pesan setelah permintaan kedua");

  // hapus penanda lapis pertama -> lapis kedua (id pesan deterministik) harus menahan
  DB.delete("welcomes/uBaru1");
  r = await call(W, { action: "welcome" });
  ok(msgKeys().length === 1,
     "penanda dihapus pun TIDAK ada pesan kedua — id pesan deterministik jadi penjaga lapis dua");
  ok(J(r).sent !== true, "lapis dua melaporkan tidak mengirim");

  // dua permintaan paralel
  reset();
  const both = await Promise.all([call(W, { action: "welcome" }), call(W, { action: "welcome" })]);
  ok(msgKeys().length === 1, "dua permintaan paralel tetap menghasilkan satu pesan");
  ok(both.filter(x => J(x).sent === true).length === 1, "tepat satu yang melaporkan sent");

  console.log("\n--- C. identitas tidak bisa dipalsukan ---");
  reset();
  DB.set("profiles/uKorban", { name: "Korban", role: "MEMBER", status: "active" });
  r = await call(W, { action: "welcome", uid: "uKorban", name: "Bukan Saya", body: "teks palsu" });
  const k = msgKeys()[0];
  ok(k === "rooms/umum/messages/welcome_uBaru1",
     "uid dari isi permintaan DIABAIKAN — yang disambut tetap pemilik token");
  ok(!DB.get(k).body.includes("teks palsu"), "teks dari klien tidak masuk ke pesan");
  ok(!DB.get(k).body.includes("Bukan Saya"), "nama dari klien tidak masuk ke pesan");

  reset(); lookupUser = null;
  r = await call(W, { action: "welcome" });
  ok(r.statusCode === 401 && msgKeys().length === 0, "token tidak sah -> 401, tidak menulis apa pun");

  reset(); lookupUser = { localId: "uBaru1", emailVerified: false };
  r = await call(W, { action: "welcome" });
  ok(r.statusCode === 401 && msgKeys().length === 0,
     "email belum terverifikasi -> 401 (mencegah pemicuan berulang pakai email palsu)");

  console.log("\n--- D. bot tidak memberi hak apa pun ---");
  reset();
  await call(W, { action: "welcome" });
  ok(DB.get("profiles/uBaru1").role === "PUBLIC", "role penerima TIDAK berubah setelah disambut");
  const touched = [...DB.keys()].filter(x => x.startsWith("profiles/"));
  ok(touched.length === 1 && DB.get("profiles/uBaru1").status === "active",
     "bot tidak menyentuh profil siapa pun selain membacanya");

  console.log("\n--- E. pengaturan admin ---");
  reset("MEMBER");
  r = await call(W, { action: "configSave", enabled: false });
  ok(r.statusCode === 403, "member biasa TIDAK bisa mengubah pengaturan bot (403)");
  r = await call(W, { action: "config" });
  ok(r.statusCode === 403, "member biasa tidak bisa membaca pengaturan lewat endpoint admin");

  reset("ADMIN");
  r = await call(W, { action: "config" });
  ok(r.statusCode === 200 && J(r).config.enabled === true, "admin bisa membaca pengaturan (bawaan: aktif)");
  r = await call(W, { action: "configSave", enabled: false });
  ok(r.statusCode === 200 && J(r).config.enabled === false, "admin bisa mematikan sambutan");

  // saklar mati -> benar-benar tidak menulis
  lookupUser = { localId: "uBaru2", emailVerified: true };
  DB.set("profiles/uBaru2", { name: "Dina", role: "PUBLIC", status: "active" });
  const before = msgKeys().length;
  r = await call(W, { action: "welcome" });
  ok(J(r).skipped === "disabled" && msgKeys().length === before,
     "saklar mati = tidak ada pesan ditulis sama sekali");

  reset("ADMIN");
  r = await call(W, { action: "configSave", text: "Halo {name}, mampir ke {link} ya" });
  ok(r.statusCode === 200, "admin bisa mengganti teks sambutan tanpa mengubah kode");
  lookupUser = { localId: "uBaru3", emailVerified: true };
  DB.set("profiles/uBaru3", { name: "Rudi", role: "PUBLIC", status: "active" });
  await call(W, { action: "welcome" });
  const custom = DB.get("rooms/umum/messages/welcome_uBaru3").body;
  ok(custom.startsWith("Halo Rudi,"), `template admin dipakai & {name} diganti (${custom.slice(0, 24)}…)`);
  ok(custom.includes("https://msfx.test/?room=umum"),
     "{link} diganti tautan permanen room yang memakai routing ?room= yang sudah ada");

  reset("ADMIN");
  r = await call(W, { action: "configSave", room: "../../../etc" });
  ok(J(r).config.room === "umum", "nama room yang tidak sah ditolak, tidak dipakai mentah sebagai jalur");

  console.log("\n--- F. hal-hal dasar ---");
  reset();
  r = await W.handler({ httpMethod: "GET", headers: {}, body: null });
  ok(r.statusCode === 405, "GET ditolak 405");
  r = await W.handler({ httpMethod: "POST", headers: {}, body: "{}" });
  ok(r.statusCode === 401, "tanpa header Authorization -> 401");
  reset();
  r = await call(W, { action: "entah" });
  ok(r.statusCode === 400 && msgKeys().length === 0, "aksi tidak dikenal -> 400, tidak menulis");
  reset(); DB.delete("profiles/uBaru1");
  r = await call(W, { action: "welcome" });
  ok(r.statusCode === 404 && msgKeys().length === 0, "profil belum ada -> 404, tidak menulis");
  reset(); delete process.env[["FIREBASE", "SERVICE", "ACCOUNT"].join("_")];
  r = await call(W, { action: "welcome" });
  ok(r.statusCode === 503 && !/private|key/i.test(r.body),
     "service account belum diset -> 503 tanpa membocorkan apa pun");

  console.log("\n--- G. Rules & klien: bot tidak bisa ditiru ---");
  const rl = fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8");
  const ix = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const blok = /match \/rooms\/\{room\}\/messages\/\{id\}\s*\{([\s\S]*?)\n    \}/.exec(rl);
  ok(!!blok, "blok aturan pesan room ditemukan");
  const create = /allow create:([\s\S]*?)allow update:/.exec(blok[1])[1];
  ok(/request\.resource\.data\.uid == request\.auth\.uid/.test(create),
     "Rules mewajibkan uid pesan = uid penulis -> klien tidak bisa menulis sebagai bot");
  const hasOnly = /keys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/.exec(create)[1];
  ok(!hasOnly.includes("'bot'"),
     "'bot' TIDAK ada di daftar field yang boleh ditulis klien -> penanda bot mustahil dipalsukan dari peramban");
  ok(/match \/welcomes\/\{uid\}[\s\S]{0,160}allow write: if false/.test(rl),
     "koleksi penanda sambutan tertutup untuk semua klien (tidak bisa dihapus agar disambut ulang)");
  ok(/appConfig\/\{id\}[\s\S]{0,200}allow write: if false/.test(rl),
     "pengaturan bot tidak bisa ditulis langsung dari klien, bahkan oleh admin");
  ok(/id in \['aiNews','welcomeBot'\]/.test(rl), "pengaturan bot boleh DIBACA klien (untuk panel admin)");
  ok(/class="rb botb"/.test(ix), "klien menampilkan chip BOT");
  ok(/botm/.test(ix), "pesan bot dibedakan secara visual dari pesan member");
  ok(!/msfx-ai-bot/.test(ix), "uid bot tidak ditanam di klien — identitasnya milik server");

  console.log("\n" + "=".repeat(68));
  console.log(`WELCOME BOT — ${pass} lulus, ${fail} gagal`);
  console.log("=".repeat(68));
  if (fail) { fails.forEach(m => console.log(" - " + m)); process.exit(1); }
})();
