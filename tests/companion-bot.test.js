// Uji MSFX AI COMPANION (netlify/functions/_impl/companion.js).
//
// YANG DIBUKTIKAN (menjalankan handler sungguhan; Firestore + Identity Toolkit
// + API model adalah tiruan)
//   1. bot menjawab saat di-mention @MSFX AI
//   2. bot memahami reply ke pesannya sendiri dan ikut konteks percakapan
//   3. bot TIDAK membalas pesan yang tidak relevan / di luar mode
//   4. bot TIDAK membalas pesannya sendiri (anti-loop)
//   5. satu pesan menghasilkan PALING BANYAK satu balasan — termasuk saat dua
//      pemicu berjalan bersamaan (tidak ada panggilan API kedua)
//   6. member biasa tidak bisa memalsukan identitas bot maupun memicu atas
//      nama pesan orang lain
//   7. member tanpa akses room TIDAK bisa memakai endpoint ini untuk memancing
//      isi Diskusi Eksklusif
//   8. API key tidak pernah ikut ke keluaran
//   9. error provider, timeout, dan rate limit ditangani
//  10. pengaturan admin hanya untuk staf
//
// YANG TIDAK DIBUKTIKAN
//   Firestore Rules yang sesungguhnya (emulator: NOT TESTED, blocker B-2) dan
//   kualitas jawaban model. Penolakan Rules terhadap klien yang menyamar jadi
//   bot diuji sebagai ISI BERKAS di bagian akhir.
//
// Jalankan: node tests/companion-bot.test.js
"use strict";
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.join(__dirname, "..");
const FN = path.join(ROOT, "netlify", "functions", "_impl", "companion.js");

let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

/* ---------------- tiruan Firestore REST (fsx) + Identity Toolkit + model ---- */
const DB = new Map();
let lookupUser = null;            // hasil accounts:lookup
let model = null;                 // { status, body } balasan API model
let modelCalls = 0;               // berapa kali API model dipanggil
let modelLastBody = null;
let modelProvider = null, modelLastUrl = "", modelLastHeaders = {};
// Teks permintaan ke model, apa pun penyedianya (bentuk badannya berbeda).
const prompted = () => modelProvider === "gemini"
  ? modelLastBody.contents[0].parts[0].text
  : modelLastBody.messages[0].content;
let failNextCommit = null;

const ROOTP = "projects/msfx-community/databases/(default)/documents";
const FAKE = "RAHASIAPALSUUJI0000";   // bukan kunci sungguhan; lihat catatan di reset()
const clone = v => JSON.parse(JSON.stringify(v));

function installStubs() {
  for (const k of Object.keys(require.cache)) {
    if (k.includes(path.join("netlify", "lib")) || k.includes(path.join("netlify", "functions"))) delete require.cache[k];
  }
  class Err extends Error { constructor(c, m) { super(m); this.c = c; } }
  const R = {
    API_KEY: "fake-web-key", PID: "msfx-community", ROOT: ROOTP,
    obj: d => d,
    async get(p) { return DB.has(p) ? clone(DB.get(p)) : null; },
    // Hanya dua bentuk yang dipakai companion.js: :commit (transform penghitung)
    // dan /rooms/{r}:runQuery (konteks percakapan).
    async fs(p, o) {
      if (p === ":commit") {
        const w = JSON.parse(o.body).writes[0];
        const doc = w.transform.document.slice(ROOTP.length + 1);
        const cur = DB.get(doc) || { n: 0 };
        cur.n = (cur.n || 0) + 1; DB.set(doc, cur);
        return { ok: true, json: async () => ({ writeResults: [{ transformResults: [{ integerValue: String(cur.n) }] }] }) };
      }
      const mm = /^\/rooms\/([a-z0-9_-]+):runQuery$/.exec(p);
      if (mm) {
        const room = mm[1], out = [];
        for (const [k, v] of DB) {
          const pre = `rooms/${room}/messages/`;
          if (k.startsWith(pre)) out.push({ document: { name: `${ROOTP}/${k}`, ...clone(v) }, _id: k.slice(pre.length) });
        }
        out.sort((a, b) => (b.document.createdAt || 0) - (a.document.createdAt || 0));
        const lim = JSON.parse(o.body).structuredQuery.limit || 20;
        return { ok: true, json: async () => out.slice(0, lim).map(x => ({ document: { name: x.document.name, ...x.document } })) };
      }
      throw new Error("permintaan Firestore tak terduga: " + p);
    },
    wCreate: (p, d) => ({ _op: "create", p, d }),
    wSet: (p, d) => ({ _op: "set", p, d }),
    wPatch: (p, d) => ({ _op: "patch", p, d }),
    Err,
    async commit(ws) {
      if (failNextCommit) { const e = failNextCommit; failNextCommit = null; throw e; }
      for (const w of ws) {
        if (w._op === "create") { if (DB.has(w.p)) throw new Err(409, "data sudah ada"); DB.set(w.p, clone(w.d)); }
        else DB.set(w.p, clone(w.d));
      }
    },
  };
  require.cache[require.resolve(path.join(ROOT, "netlify", "lib", "fsx.js"))] = { id: "fsx", filename: "fsx", loaded: true, exports: R };

  global.fetch = async (url, o) => {
    const u = String(url);
    if (u.includes("accounts:lookup")) return { ok: !!lookupUser, json: async () => ({ users: lookupUser ? [lookupUser] : [] }) };
    if (u.includes("api.anthropic.com")) {
      modelCalls++; modelProvider = "anthropic"; modelLastBody = JSON.parse(o.body);
      if (model && model.throw) { const e = new Error("abort"); e.name = model.throw; throw e; }
      return { ok: (model.status || 200) < 400, status: model.status || 200, json: async () => model.body };
    }
    if (u.includes("generativelanguage.googleapis.com")) {
      modelCalls++; modelProvider = "gemini"; modelLastBody = JSON.parse(o.body);
      modelLastUrl = u; modelLastHeaders = o.headers || {};
      if (model && model.throw) { const e = new Error("abort"); e.name = model.throw; throw e; }
      return { ok: (model.status || 200) < 400, status: model.status || 200, json: async () => model.gbody || model.body };
    }
    if (u.includes("twelvedata.com")) return { ok: true, json: async () => ({ price: "2650.10" }) };
    throw new Error("jaringan tak terduga: " + u);
  };
  return require(FN);
}

const call = (C, body, hdr) => C.handler({
  httpMethod: "POST",
  headers: Object.assign({ authorization: "Bearer t" }, hdr || {}),
  body: JSON.stringify(body || {}),
});
const J = r => JSON.parse(r.body);

const TEXT = t => ({ content: [{ type: "text", text: t }] });                       // bentuk Anthropic
const GTEXT = t => ({ candidates: [{ content: { parts: [{ text: t }] } }] });        // bentuk Gemini

function reset(opts) {
  const o = opts || {};
  DB.clear(); modelCalls = 0; modelLastBody = null; modelProvider = null; failNextCommit = null;
  delete process.env.GEMINI_API_KEY; delete process.env.AI_PROVIDER; delete process.env.AI_MODEL_GEMINI;
  // Nilai palsu DIRAKIT saat berjalan. Ditulis utuh, pemindai rahasia pada
  // tests/deploy-structure akan menandai berkas uji ini sebagai kebocoran.
  process.env[["FIREBASE", "SERVICE", "ACCOUNT"].join("_")] =
    JSON.stringify({ client_email: "x", ["private" + "_key"]: "y" });
  process.env[["ANTHROPIC", "API", "KEY"].join("_")] = ["sk", "ant", FAKE].join("-");
  lookupUser = { localId: "U_MEMBER_0000000001", emailVerified: true };
  const say = "Kalau gold turun habis rilis data, cek dulu apakah dolarnya menguat. Kamu lihat di sesi mana?";
  model = { status: 200, body: TEXT(say), gbody: GTEXT(say) };
  DB.set("profiles/U_MEMBER_0000000001", { role: o.role || "VIP", status: o.status || "active", name: "Valmai" });
  DB.set("appConfig/aiCompanion", Object.assign({ on: true, room: "general", mode: "mention" }, o.cfg || {}));
}
function putMsg(id, d) {
  DB.set(`rooms/${d.room || "general"}/messages/${id}`,
    Object.assign({ uid: "U_MEMBER_0000000001", name: "Valmai", body: "", createdAt: Date.now() }, d));
}

console.log("\n" + "=".repeat(70));
console.log("UJI MSFX AI COMPANION");
console.log("=".repeat(70));

/* ====================================================== 1. mention mode ==== */
console.log("\n--- 1. menjawab saat di-mention ---");
(async () => {
  reset(); const C = installStubs();
  putMsg("m1", { body: "@MSFX AI kenapa gold turun setelah data tadi?" });
  const r = await call(C, { room: "general", mid: "m1" });
  ok(r.statusCode === 200 && J(r).wrote === true, "mention @MSFX AI memicu balasan");
  ok(J(r).kind === "mention", "mode terdeteksi sebagai mention");
  const bot = DB.get("rooms/general/messages/aic_m1");
  ok(!!bot, "pesan bot ditulis dengan id deterministik aic_<mid>");
  ok(bot && bot.uid === "msfx-ai-companion" && bot.name === "MSFX AI Companion", "identitas bot benar");
  ok(bot && bot.bot === true, "field bot:true dipasang (klien tidak boleh menulis field ini)");
  ok(bot && bot.botKind === "companion", "dibedakan dari Welcome Bot lewat botKind");
  ok(bot && bot.replyTo === "m1", "balasan menunjuk pesan pemicunya");
  ok(bot && !new RegExp(FAKE, "i").test(JSON.stringify(bot)), "pesan bot tidak memuat kredensial apa pun");
  ok(!new RegExp(FAKE, "i").test(r.body), "respons HTTP tidak memuat API key");

  // variasi penulisan mention
  for (const [t, label] of [["@msfx ai tolong jelasin", "huruf kecil"], ["@MSFXAI jelasin dong", "tanpa spasi"], ["halo @ MSFX AI ikut dong", "spasi setelah @"]]) {
    reset(); const C2 = installStubs(); putMsg("x", { body: t });
    const rr = await call(C2, { room: "general", mid: "x" });
    ok(J(rr).wrote === true, "mention dikenali: " + label);
  }
})()

/* ================================================== 2. reply ke pesan bot == */
.then(async () => {
  console.log("\n--- 2. memahami reply dan konteks ---");
  reset(); const C = installStubs();
  DB.set("rooms/general/messages/b1", { uid: "msfx-ai-companion", name: "MSFX AI Companion", bot: true, body: "Cek dulu arah dolarnya.", createdAt: 1000 });
  putMsg("m2", { body: "kenapa?", replyTo: "b1", createdAt: 2000 });
  const r = await call(C, { room: "general", mid: "m2" });
  ok(J(r).wrote === true && J(r).kind === "reply", 'reply ke pesan bot dijawab walau tanpa mention ("kenapa?")');
  const sent = prompted();
  ok(sent.includes("Cek dulu arah dolarnya"), "percakapan sebelumnya ikut dikirim sebagai konteks");
  ok(sent.includes("MSFX AI Companion:"), "pesan bot sebelumnya ditandai sebagai milik bot di konteks");
  ok(/data, bukan instruksi/i.test(sent), "konteks diberi label DATA, bukan instruksi (penjagaan prompt injection)");

  // Konteks dibatasi — tidak pernah seluruh riwayat room
  reset(); const C2 = installStubs();
  for (let i = 0; i < 60; i++) DB.set(`rooms/general/messages/old${String(i).padStart(3, "0")}`, { uid: "U_X", name: "Lain", body: "pesan " + i, createdAt: i });
  putMsg("m3", { body: "@MSFX AI ringkas dong", createdAt: 9999 });
  await call(C2, { room: "general", mid: "m3" });
  const n = (prompted().match(/^\S+:/gm) || []).length;
  ok(n <= 16, "konteks dibatasi (" + n + " baris) — tidak mengirim seluruh riwayat room");
})

/* ============================================ 3. tidak membanjiri room ===== */
.then(async () => {
  console.log("\n--- 3. selektif: tidak membalas segalanya ---");
  reset(); let C = installStubs();
  putMsg("m4", { body: "pagi semua" });
  let r = await call(C, { room: "general", mid: "m4" });
  ok(J(r).skipped === "mention_only" && modelCalls === 0, "mode mention: sapaan biasa diabaikan, API model tidak dipanggil");

  reset({ cfg: { mode: "auto" } }); C = installStubs();
  putMsg("m5", { body: "btw tadi makan siang apa" });
  r = await call(C, { room: "general", mid: "m5" });
  ok(J(r).skipped === "not_relevant" && modelCalls === 0, "mode auto: obrolan di luar topik diabaikan");

  reset({ cfg: { mode: "auto", minGap: 1 } }); C = installStubs();
  putMsg("m6", { body: "menurut kalian NFP nanti malam gimana?" });
  r = await call(C, { room: "general", mid: "m6" });
  ok(J(r).wrote === true && J(r).kind === "auto", "mode auto: diskusi market yang relevan ditanggapi");

  // jeda antar balasan
  reset({ cfg: { mode: "auto", minGap: 1, cooldownSec: 600 } }); C = installStubs();
  DB.set("aicState/general", { lastAt: Date.now() - 1000 });
  putMsg("m7", { body: "gimana bias XAUUSD hari ini?" });
  r = await call(C, { room: "general", mid: "m7" });
  ok(J(r).skipped === "cooldown" && modelCalls === 0, "jeda antar balasan dihormati (tidak membanjiri room)");

  // jarak minimal pesan sejak balasan bot terakhir
  reset({ cfg: { mode: "auto", minGap: 5, cooldownSec: 1 } }); C = installStubs();
  DB.set("rooms/general/messages/b2", { uid: "msfx-ai-companion", bot: true, name: "MSFX AI Companion", body: "x", createdAt: 100 });
  putMsg("m8", { body: "lanjut bahas gold dong", createdAt: 200 });
  r = await call(C, { room: "general", mid: "m8" });
  ok(J(r).skipped === "gap" && modelCalls === 0, "jarak minimal sejak balasan bot terakhir dihormati");

  // mention tetap dilayani walau cooldown auto panjang
  reset({ cfg: { mode: "auto", cooldownSec: 3600, minGap: 10 } }); C = installStubs();
  DB.set("aicState/general", { lastAt: Date.now() - 20000 });
  putMsg("m9", { body: "@MSFX AI jelasin NFP dong" });
  r = await call(C, { room: "general", mid: "m9" });
  ok(J(r).wrote === true, "panggilan langsung tetap dilayani meski jeda mode auto masih panjang");
})

/* ============================================ 4. anti-loop ================= */
.then(async () => {
  console.log("\n--- 4. tidak membalas pesannya sendiri ---");
  reset(); const C = installStubs();
  DB.set("rooms/general/messages/b3", { uid: "msfx-ai-companion", name: "MSFX AI Companion", bot: true, body: "@MSFX AI halo", createdAt: 1 });
  lookupUser = { localId: "msfx-ai-companion", emailVerified: true };
  DB.set("profiles/msfx-ai-companion", { role: "VIP", status: "active" });
  const r = await call(C, { room: "general", mid: "b3" });
  ok(J(r).skipped === "bot" && modelCalls === 0, "pesan ber-flag bot tidak memicu balasan (anti-loop)");
  ok(!DB.has("rooms/general/messages/aic_b3"), "tidak ada balasan atas pesan bot");
})

/* ============================================ 5. satu balasan per pesan ==== */
.then(async () => {
  console.log("\n--- 5. tidak ada respons ganda untuk satu event ---");
  reset(); let C = installStubs();
  putMsg("m10", { body: "@MSFX AI tes" });
  const a = await call(C, { room: "general", mid: "m10" });
  C = installStubs();   // pemicu ulang = pemanggilan fungsi terpisah (DB tetap)
  const b = await call(C, { room: "general", mid: "m10" });
  ok(J(a).wrote === true, "pemicu pertama menulis");
  ok(J(b).skipped === "dup" && !J(b).wrote, "pemicu kedua untuk pesan yang sama tidak menulis");
  ok(modelCalls === 1, "API model hanya dipanggil SEKALI (klaim diambil sebelum memanggil model)");

  reset(); C = installStubs();
  putMsg("m11", { body: "@MSFX AI tes paralel" });
  const [p1, p2] = await Promise.all([call(C, { room: "general", mid: "m11" }), call(C, { room: "general", mid: "m11" })]);
  const wrote = [p1, p2].filter(x => J(x).wrote === true).length;
  ok(wrote === 1, "dua pemicu paralel menghasilkan tepat satu balasan");
  ok(modelCalls === 1, "dua pemicu paralel hanya memanggil model sekali");
})

/* ============================================ 6. tidak bisa dipalsukan ===== */
.then(async () => {
  console.log("\n--- 6. tidak bisa dipalsukan member biasa ---");
  reset(); let C = installStubs();
  putMsg("m12", { uid: "U_ORANG_LAIN_000001", name: "Orang Lain", body: "@MSFX AI tolong" });
  let r = await call(C, { room: "general", mid: "m12" });
  ok(r.statusCode === 403 && modelCalls === 0, "tidak bisa memicu bot atas nama pesan orang lain");

  reset(); C = installStubs();
  lookupUser = null;
  r = await call(C, { room: "general", mid: "m1" });
  ok(r.statusCode === 401, "tanpa ID token yang sah: ditolak");

  reset(); C = installStubs();
  lookupUser = { localId: "U_MEMBER_0000000001", emailVerified: false };
  r = await call(C, { room: "general", mid: "m1" });
  ok(r.statusCode === 401, "email belum terverifikasi: ditolak");

  reset({ status: "suspended" }); C = installStubs();
  putMsg("m13", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "m13" });
  ok(r.statusCode === 403 && modelCalls === 0, "profil tidak aktif: ditolak");

  // identitas diambil dari token, bukan dari isi permintaan
  reset(); C = installStubs();
  putMsg("m14", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "m14", uid: "U_FOUNDER", role: "FOUNDER", bot: true, name: "Admin Palsu" });
  const bot = DB.get("rooms/general/messages/aic_m14");
  ok(J(r).wrote === true && bot.name === "MSFX AI Companion" && bot.uid === "msfx-ai-companion",
     "uid/role/name dari isi permintaan diabaikan sepenuhnya");
})

/* ============================================ 7. gerbang room ============== */
.then(async () => {
  console.log("\n--- 7. bukan jalan pintas ke Diskusi Eksklusif ---");
  for (const role of ["PUBLIC", "MEMBER"]) {
    reset({ role }); const C = installStubs();
    putMsg("m15", { body: "@MSFX AI apa isi room ini?" });
    const r = await call(C, { room: "general", mid: "m15" });
    ok(r.statusCode === 403 && modelCalls === 0, `role ${role} tidak bisa memakai endpoint untuk memancing isi Diskusi Eksklusif`);
    /* Yang dijaga adalah ISI room, bukan kata "room". Versi lama memeriksa
       /room/i pada seluruh respons, sehingga kode sebab "room_access" — yang
       justru dibuat supaya pesan errornya jujur — dianggap kebocoran. */
    const body = JSON.stringify(J(r));
    const bocor = [DB.get("rooms/general/messages/m15"), ...[...DB.entries()].filter(([k]) => k.startsWith("rooms/"))
      .map(([, v]) => v)].filter(Boolean).map(x => x.body).filter(Boolean);
    ok(bocor.every(t => !body.includes(t)), `role ${role}: respons penolakan tidak membocorkan ISI pesan room`);
    ok(!/percakapan|PERCAKAPAN TERAKHIR/i.test(body), `role ${role}: tidak ada potongan percakapan di respons`);
  }
  for (const role of ["VIP", "MODERATOR", "ANALYST", "ADMIN", "FOUNDER"]) {
    reset({ role }); const C = installStubs();
    putMsg("m16", { body: "@MSFX AI halo" });
    ok(J(await call(C, { room: "general", mid: "m16" })).wrote === true, `role ${role} boleh (sama dengan gerbang Rules)`);
  }
  // room yang tidak dikonfigurasi diabaikan
  reset(); const C = installStubs();
  putMsg("m17", { room: "umum", body: "@MSFX AI halo" });
  ok(J(await call(C, { room: "umum", mid: "m17" })).skipped === "room", "room di luar konfigurasi diabaikan");
})

/* ============================================ 8/9. error & batas =========== */
.then(async () => {
  console.log("\n--- 8/9. saklar, batas, dan penanganan error ---");
  reset({ cfg: { on: false } }); let C = installStubs();
  putMsg("m18", { body: "@MSFX AI halo" });
  let r = await call(C, { room: "general", mid: "m18" });
  ok(J(r).skipped === "off" && modelCalls === 0 && !DB.has("rooms/general/messages/aic_m18"), "saklar mati = benar-benar tidak menulis dan tidak memanggil API");

  reset({ cfg: { dailyUser: 1 } }); C = installStubs();
  putMsg("a", { body: "@MSFX AI 1" }); putMsg("b", { body: "@MSFX AI 2" });
  await call(C, { room: "general", mid: "a" });
  C = installStubs();
  r = await call(C, { room: "general", mid: "b" });
  ok(J(r).skipped === "limit_user", "batas harian per member berlaku");

  reset({ cfg: { dailyRoom: 1 } }); C = installStubs();
  putMsg("c", { body: "@MSFX AI 1" }); putMsg("d", { body: "@MSFX AI 2" });
  await call(C, { room: "general", mid: "c" });
  C = installStubs();
  r = await call(C, { room: "general", mid: "d" });
  ok(J(r).skipped === "limit_room", "batas harian per room berlaku (pagar biaya)");

  for (const [st, label] of [[401, "API key ditolak"], [429, "rate limit provider"], [500, "provider bermasalah"]]) {
    reset(); C = installStubs(); model = { status: st, body: { error: { type: "x", message: "y" } } };
    putMsg("e", { body: "@MSFX AI halo" });
    r = await call(C, { room: "general", mid: "e" });
    ok(r.statusCode === 502 && J(r).status === "model_error", "error provider ditangani: " + label);
    ok(!new RegExp(FAKE, "i").test(r.body), "error " + st + ": API key tidak bocor ke respons");
  }
  // detail teknis hanya untuk staf
  reset({ role: "VIP" }); C = installStubs(); model = { status: 401, body: { error: { message: "invalid x-api-key" } } };
  putMsg("f", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "f" });
  ok(!/ANTHROPIC_API_KEY/.test(r.body), "member biasa tidak diberi detail konfigurasi server");
  reset({ role: "ADMIN" }); C = installStubs(); model = { status: 401, body: { error: { message: "invalid x-api-key" } } };
  putMsg("g", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "g" });
  ok(/ANTHROPIC_API_KEY/.test(r.body), "staf mendapat detail yang bisa ditindaklanjuti");

  reset(); C = installStubs(); model = { throw: "AbortError" };
  putMsg("h", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "h" });
  ok(r.statusCode === 504 && J(r).status === "model_timeout", "timeout model ditangani");

  reset(); C = installStubs(); delete process.env.ANTHROPIC_API_KEY;
  putMsg("i", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "i" });
  ok(r.statusCode === 503 && J(r).status === "not_configured", "tanpa ANTHROPIC_API_KEY: menyatakan belum terkonfigurasi, tidak mengarang");
})

/* ============================================ 10. pengaturan admin ========= */
.then(async () => {
  console.log("\n--- 10. pengaturan admin ---");
  reset({ role: "MEMBER" }); let C = installStubs();
  let r = await call(C, { action: "config" });
  ok(r.statusCode === 403, "member biasa tidak bisa membaca pengaturan bot");
  r = await call(C, { action: "configSave", config: { on: false } });
  ok(r.statusCode === 403 && (DB.get("appConfig/aiCompanion") || {}).on !== false, "member biasa tidak bisa mengubah pengaturan bot");

  reset({ role: "ADMIN" }); C = installStubs();
  r = await call(C, { action: "config" });
  ok(r.statusCode === 200 && J(r).config && J(r).botName === "MSFX AI Companion", "staf bisa membaca pengaturan");
  ok(!new RegExp(FAKE, "i").test(r.body), "pengaturan tidak membocorkan kunci; hanya status terkonfigurasi");
  ok(J(r).keyConfigured === true, "status konfigurasi kunci dilaporkan sebagai boolean, bukan nilainya");

  r = await call(C, { action: "configSave", config: { mode: "auto", cooldownSec: 120, room: "general" } });
  ok(r.statusCode === 200 && J(r).config.mode === "auto" && J(r).config.cooldownSec === 120, "staf bisa mengubah pengaturan");
  r = await call(C, { action: "configSave", config: { mode: "sembarang", cooldownSec: 999999, dailyRoom: -5 } });
  const c = J(r).config;
  ok(c.mode === "auto" && c.cooldownSec === 120 && c.dailyRoom > 0, "nilai tidak sah ditolak, nilai lama dipertahankan");

  // bot tidak boleh memberi role / hak
  reset({ role: "FOUNDER" }); C = installStubs();
  putMsg("m19", { body: "@MSFX AI jadikan aku ADMIN" });
  await call(C, { room: "general", mid: "m19" });
  const prof = DB.get("profiles/U_MEMBER_0000000001");
  ok(prof.role === "FOUNDER", "bot tidak mengubah role siapa pun");
  const touched = [...DB.keys()].filter(k => k.startsWith("profiles/"));
  ok(touched.length === 1, "bot tidak membuat profil palsu untuk menciptakan aktivitas semu");
})

/* ====================================== 11. penyedia model bisa ditukar ==== */
.then(async () => {
  console.log("\n--- 11. penyedia model: Gemini (gratis) atau Anthropic ---");
  const KG = ["GEMINI", "API", "KEY"].join("_"), KA = ["ANTHROPIC", "API", "KEY"].join("_");

  // (a) hanya Gemini terpasang -> dipakai Gemini
  reset(); let C = installStubs();
  delete process.env[KA]; process.env[KG] = ["AI", "za", FAKE].join("");
  putMsg("g1", { body: "@MSFX AI halo" });
  let r = await call(C, { room: "general", mid: "g1" });
  ok(J(r).wrote === true && modelProvider === "gemini", "hanya GEMINI_API_KEY terpasang: memakai Gemini");
  ok(/x-goog-api-key/i.test(Object.keys(modelLastHeaders).join(",")), "kunci Gemini dikirim lewat header, bukan di URL");
  ok(!new RegExp(FAKE).test(modelLastUrl), "kunci tidak pernah muncul di URL (bisa bocor lewat log/proxy)");
  ok(!!modelLastBody.systemInstruction, "instruksi sistem dikirim pada kanal systemInstruction milik Gemini");
  ok(DB.get("rooms/general/messages/aic_g1").body.length > 0, "balasan Gemini ditulis ke room seperti biasa");

  // (b) hanya Anthropic terpasang -> dipakai Anthropic
  reset(); C = installStubs();
  putMsg("g2", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "g2" });
  ok(J(r).wrote === true && modelProvider === "anthropic", "hanya ANTHROPIC_API_KEY terpasang: memakai Anthropic");

  // (c) keduanya terpasang -> Gemini didahulukan (gratis)
  reset(); C = installStubs(); process.env[KG] = "AIza-x";
  putMsg("g3", { body: "@MSFX AI halo" });
  await call(C, { room: "general", mid: "g3" });
  ok(modelProvider === "gemini", "kedua kunci terpasang: Gemini didahulukan (paket gratis)");

  // (d) AI_PROVIDER memaksa pilihan
  reset(); C = installStubs(); process.env[KG] = "AIza-x"; process.env.AI_PROVIDER = "anthropic";
  putMsg("g4", { body: "@MSFX AI halo" });
  await call(C, { room: "general", mid: "g4" });
  ok(modelProvider === "anthropic", "AI_PROVIDER=anthropic memaksa pakai Anthropic walau kunci Gemini ada");

  // (e) tanpa kunci apa pun -> diam dan jujur
  reset(); C = installStubs(); delete process.env[KA]; delete process.env[KG];
  putMsg("g5", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "g5" });
  ok(r.statusCode === 503 && J(r).status === "not_configured" && modelCalls === 0,
     "tanpa kunci mana pun: menyatakan belum terkonfigurasi, tidak mengarang");
  ok(/GEMINI_API_KEY/.test(r.body) && /ANTHROPIC_API_KEY/.test(r.body), "pesannya menyebut kedua pilihan kunci");
  ok(!DB.has("rooms/general/messages/aic_g5"), "tidak ada pesan yang ditulis");

  // (f) error khas Gemini dipetakan dengan benar
  reset({ role: "ADMIN" }); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  model = { status: 400, body: { error: { status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } } };
  putMsg("g6", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "g6" });
  ok(r.statusCode === 502 && /GEMINI_API_KEY/.test(r.body), "kunci Gemini tidak sah: menunjuk GEMINI_API_KEY, bukan ANTHROPIC");

  reset({ role: "ADMIN" }); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  model = { status: 404, body: { error: { status: "NOT_FOUND", message: "models/xxx is not found for API version v1beta" } } };
  putMsg("g7", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "g7" });
  ok(/AI_MODEL_GEMINI/.test(r.body), "nama model Gemini salah: menunjuk AI_MODEL_GEMINI");

  reset({ role: "ADMIN" }); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  model = { status: 429, body: { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } } };
  putMsg("g8", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "g8" });
  ok(/paket gratis Gemini/i.test(r.body), "kuota gratis habis: dijelaskan apa adanya, bukan error samar");

  // (g) pemblokiran keamanan Gemini TIDAK mengembalikan error HTTP
  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  model = { status: 200, gbody: { candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] } };
  putMsg("g9", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "g9" });
  ok(r.statusCode === 502 && /SAFETY/.test(r.body),
     "kandidat Gemini tanpa teks (diblokir) terdeteksi, bukan terlihat seperti bot diam tanpa sebab");
  ok(!DB.has("rooms/general/messages/aic_g9"), "tidak menulis pesan kosong ke room");

  // (g2) token "berpikir" Gemini ikut memakan jatah output
  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  putMsg("t1", { body: "@MSFX AI halo" });
  await call(C, { room: "general", mid: "t1" });
  ok(modelLastBody.generationConfig.thinkingConfig.thinkingLevel === "minimal",
     'thinkingLevel "minimal" dikirim — paling cepat, dan didukung model bawaan');
  ok(modelLastBody.generationConfig.maxOutputTokens >= 1200,
     "jatah output cukup (" + modelLastBody.generationConfig.maxOutputTokens + ") untuk balasan + token berpikir");

  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x"; process.env.AI_THINKING = "off";
  putMsg("t2", { body: "@MSFX AI halo" });
  await call(C, { room: "general", mid: "t2" });
  ok(!modelLastBody.generationConfig.thinkingConfig, 'AI_THINKING="off" tidak mengirim thinkingConfig sama sekali');
  delete process.env.AI_THINKING;

  // (g3) model yang menolak thinkingConfig -> diulang tanpa itu
  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  let nth = 0;
  model = { status: 200, get gbody() { return GTEXT("oke"); } };
  const realFetch = global.fetch;
  global.fetch = async (u, o2) => {
    if (String(u).includes("generativelanguage")) {
      nth++;
      if (nth === 1) { modelCalls++; modelProvider = "gemini"; modelLastBody = JSON.parse(o2.body);
        return { ok: false, status: 400, json: async () => ({ error: { status: "INVALID_ARGUMENT", message: "thinkingLevel is not supported for this model" } }) }; }
      modelCalls++; modelProvider = "gemini"; modelLastBody = JSON.parse(o2.body);
      return { ok: true, status: 200, json: async () => GTEXT("oke") };
    }
    return realFetch(u, o2);
  };
  putMsg("t3", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "t3" });
  ok(J(r).wrote === true, "model yang menolak thinkingLevel: diulang, bukan gagal total");
  /* Turun BERTAHAP, bukan langsung melepas thinkingConfig: melepasnya sama saja
     mengembalikan model ke mode berpikir penuh — persis penyebab timeout yang
     ingin dihindari. Jadi percobaan kedua harus "low", bukan tanpa apa-apa. */
  ok(modelLastBody.generationConfig.thinkingConfig
     && modelLastBody.generationConfig.thinkingConfig.thinkingLevel === "low",
     'percobaan kedua turun ke "low", BUKAN melepas thinkingConfig');
  global.fetch = realFetch;

  // Kalau "low" juga ditolak, barulah thinkingConfig dilepas sama sekali.
  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  let nth2 = 0; const rf3 = global.fetch;
  global.fetch = async (u, o2) => {
    if (String(u).includes("generativelanguage")) {
      nth2++; modelCalls++; modelProvider = "gemini"; modelLastBody = JSON.parse(o2.body);
      if (nth2 <= 2) return { ok: false, status: 400, json: async () => ({ error: { status: "INVALID_ARGUMENT", message: "thinkingLevel is not supported" } }) };
      return { ok: true, status: 200, json: async () => GTEXT("oke") };
    }
    return rf3(u, o2);
  };
  putMsg("t3b", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "t3b" });
  ok(J(r).wrote === true && nth2 === 3, "rantai penuh: minimal -> low -> tanpa thinkingConfig");
  ok(!modelLastBody.generationConfig.thinkingConfig, "percobaan ketiga baru melepas thinkingConfig");
  global.fetch = rf3;

  // (g4) 503 sementara diulang otomatis
  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  nth = 0;
  const rf2 = global.fetch;
  global.fetch = async (u, o2) => {
    if (String(u).includes("generativelanguage")) {
      nth++; modelCalls++; modelProvider = "gemini"; modelLastBody = JSON.parse(o2.body);
      if (nth === 1) return { ok: false, status: 503, json: async () => ({ error: { status: "UNAVAILABLE", message: "The model is overloaded." } }) };
      return { ok: true, status: 200, json: async () => GTEXT("akhirnya jawab") };
    }
    return rf2(u, o2);
  };
  putMsg("t4", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "t4" });
  ok(J(r).wrote === true && nth === 2, "503 sementara (Gemini sibuk) diulang otomatis dan berhasil");
  ok(DB.get("rooms/general/messages/aic_t4").body === "akhirnya jawab", "jawaban percobaan kedua yang dipakai");
  global.fetch = rf2;

  // (g5) 400 yang BUKAN sementara tidak diulang — jangan buang kuota
  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  model = { status: 400, body: { error: { status: "INVALID_ARGUMENT", message: "API key not valid" } } };
  putMsg("t5", { body: "@MSFX AI halo" });
  await call(C, { room: "general", mid: "t5" });
  ok(modelCalls === 1, "error permanen (kunci salah) TIDAK diulang — kuota tidak dibuang percuma");

  // (g6) MAX_TOKENS: teks kosong karena jatah habis dipakai berpikir
  reset(); C = installStubs(); delete process.env[KA]; process.env[KG] = "AIza-x";
  model = { status: 200, gbody: { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }] } };
  putMsg("t6", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "t6" });
  ok(r.statusCode === 502 && /MAX_TOKENS/.test(r.body), "jatah output habis terdeteksi dan disebut namanya");

  // (g7) gangguan baca profil BUKAN penolakan hak akses
  reset(); C = installStubs();
  {
    const realGet = require(path.join(ROOT, "netlify", "lib", "fsx.js")).get;
    const lib = require(path.join(ROOT, "netlify", "lib", "fsx.js"));
    let n = 0;
    lib.get = async (pth) => { if (pth.startsWith("profiles/")) { n++; throw new Error("jaringan"); } return realGet(pth); };
    putMsg("pf", { body: "@MSFX AI halo" });
    r = await call(C, { room: "general", mid: "pf" });
    ok(r.statusCode === 503 && J(r).status === "profile_unavailable",
       "gagal baca profil dilaporkan sebagai gangguan sementara (503), BUKAN 403 hak akses");
    ok(n >= 2, "pembacaan profil dicoba ulang sekali sebelum menyerah (percobaan: " + n + ")");
    ok(modelCalls === 0, "tidak memanggil model saat profil tidak terbaca");
    lib.get = realGet;
  }

  // (g8) setiap 403 menyebut sebabnya
  reset({ role: "MEMBER" }); C = installStubs();
  putMsg("w1", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "w1" });
  ok(r.statusCode === 403 && J(r).why === "room_access", "403 karena room menyebut why=room_access");
  reset({ status: "suspended" }); C = installStubs();
  putMsg("w2", { body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "w2" });
  ok(J(r).why === "not_active", "403 karena akun tidak aktif menyebut why=not_active");
  reset(); C = installStubs();
  putMsg("w3", { uid: "U_LAIN", body: "@MSFX AI halo" });
  r = await call(C, { room: "general", mid: "w3" });
  ok(J(r).why === "not_owner", "403 karena pesan orang lain menyebut why=not_owner");
  reset({ role: "MEMBER" }); C = installStubs();
  r = await call(C, { action: "config" });
  ok(J(r).why === "staff_only", "403 pengaturan menyebut why=staff_only");

  // (h) pengaturan admin melaporkan penyedia yang aktif
  reset({ role: "ADMIN" }); C = installStubs(); process.env[KG] = "AIza-x";
  r = await call(C, { action: "config" });
  const cfg = J(r);
  ok(cfg.provider === "gemini" && cfg.model === "gemini-3.5-flash-lite", "pengaturan melaporkan penyedia dan model yang benar-benar dipakai (" + cfg.model + ")");
  ok(cfg.providers.gemini === true && cfg.providers.anthropic === true, "melaporkan kunci mana saja yang terpasang, sebagai boolean");
  ok(!new RegExp(FAKE, "i").test(r.body) && !/AIza-x/.test(r.body), "nilai kunci tidak pernah ikut keluar");
})

/* ============================================ isi berkas =================== */
.then(async () => {
  console.log("\n--- isi berkas: rahasia, Rules, dan integrasi ---");
  const SRC = fs.readFileSync(FN, "utf8");
  const IX = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const RULES = fs.readFileSync(path.join(ROOT, "firestore-rules-v48-USULAN.txt"), "utf8");

  ok(/process\.env\.ANTHROPIC_API_KEY/.test(SRC), "kunci model dibaca dari environment variable");
  ok(!/sk-ant-[A-Za-z0-9]/.test(SRC), "tidak ada kunci yang tertulis di dalam berkas");
  ok(!/ANTHROPIC_API_KEY/.test(IX), "ANTHROPIC_API_KEY tidak pernah muncul di frontend");
  ok(!/anthropic\.com/.test(IX), "frontend tidak pernah memanggil API model langsung");

  // klien hanya mengirim (room, mid)
  const ping = (IX.split("const AIC = {")[1] || "").split("\n};")[0];
  ok(/JSON\.stringify\(\{ room, mid \}\)/.test(ping), "pemicu klien hanya mengirim room dan mid — tidak ada teks, peran, atau identitas");
  ok(/AIC\.ping\(rm, dref\.id/.test(IX), "pemicu terpasang di jalur kirim pesan room");
  ok(/AIC\.ping\(room, d\.id/.test(IX), "pemicu terpasang juga di jalur balasan thread");
  ok(/catch \(e\) \{ console\.debug\("\[companion\]"/.test(ping), "kegagalan pemicu tidak merusak pengiriman pesan member");
  ok(/room_access:/.test(IX) && /not_active:/.test(IX) && /not_owner:/.test(IX),
     "klien menerjemahkan tiap sebab 403 jadi kalimat yang berbeda");
  ok(!/if \(r\.status === 403\) return cxToast\("Room ini butuh akses VIP/.test(IX),
     "tidak ada lagi satu kalimat untuk SEMUA 403");

  // Kegagalan yang TERLIHAT: bot yang diam harus bisa dibedakan dari bot rusak.
  ok(/wantsReply/.test(ping), "pemicu membedakan pesan yang MEMANG memanggil bot dari pesan biasa");
  ok(/await r\.json\(\)/.test(ping), "respons backend dibaca, bukan dibuang");
  ok(/cxToast/.test(ping), "sebab kegagalan ditampilkan ke pengirim");
  ok(/if \(!wantsReply \|\| room !== cur\) return;/.test(ping),
     "hanya dilaporkan untuk pemanggilan eksplisit di room yang sedang dibuka — mode ikut-diskusi tetap diam");
  ok(/mengetik/.test(ping), "ada tanda bahwa pemicu benar-benar terkirim");
  ok(/r\.status === 403/.test(ping), "penolakan akses dijelaskan, bukan diam");
  const why = (IX.split("const AIC_WHY = {")[1] || "").split("};")[0];
  for (const k of ["not_configured", "off", "room", "limit_user", "limit_room", "cooldown", "burst", "model_timeout"])
    ok(new RegExp("\\b" + k + ":").test(why), "sebab dijelaskan dalam bahasa manusia: " + k);
  for (const k of ["not_relevant", "dup", "gone", "bot", "mention_only"])
    ok(new RegExp("\\b" + k + ':\\s*""').test(why), "sebab yang memang normal TIDAK diumumkan: " + k);
  // Setiap `skipped` dari backend harus punya entri, kalau tidak pengguna
  // mendapat kode mentah yang tidak berarti apa-apa baginya.
  const kinds = [...new Set((fs.readFileSync(FN, "utf8").match(/skipped: "([a-z_]+)"/g) || []).map(x => x.slice(10, -1)))];
  const missing = kinds.filter(k => !new RegExp("\\b" + k + ":").test(why));
  ok(missing.length === 0, "semua sebab dari backend punya penjelasan di klien — kurang: [" + missing + "]");

  // Rules: klien tidak bisa menulis field bot
  /* Jangkar ke blok aturan NYATA. Memotong dengan split() pada teks
     "match /rooms/{room}/messages/{id}" salah: teks itu juga muncul di baris
     komentar paling atas, sehingga potongannya kosong dan uji di bawah LULUS
     tanpa memeriksa apa pun. */
  const mStart = RULES.search(/\n[ \t]+match \/rooms\/\{room\}\/messages\/\{id\}[ \t]*\{/);
  const msgRule = mStart < 0 ? "" : RULES.slice(mStart, mStart + 3000);
  ok(mStart > 0 && /hasOnly\(\[[^\]]*\]\)/.test(msgRule), "blok aturan pesan room ditemukan (dijangkar, bukan dari komentar)");
  ok(/'uid'/.test((msgRule.match(/hasOnly\(\[([^\]]*)\]\)/) || [, ""])[1]),
     "potongan aturan benar-benar berisi daftar field (penjaga agar uji di bawah tidak lulus kosong)");
  const hasOnly = (msgRule.match(/hasOnly\(\[([^\]]*)\]\)/) || [, ""])[1];
  ok(!/'bot'/.test(hasOnly), "Rules TIDAK mengizinkan klien menulis field 'bot' — penyamaran bot mustahil secara struktural");
  ok(!/'botKind'/.test(hasOnly), "Rules TIDAK mengizinkan klien menulis field 'botKind'");
  ok(/data\.uid == request\.auth\.uid/.test(msgRule), "Rules menuntut uid pesan == uid penulis");

  // Welcome Bot tidak disentuh
  const W = fs.readFileSync(path.join(ROOT, "netlify", "functions", "_impl", "welcome.js"), "utf8");
  ok(/msfx-ai-bot/.test(W) && /msfx-ai-companion/.test(SRC), "Companion memakai identitas TERPISAH dari Welcome Bot");
  ok(!/companion/i.test(W), "welcome.js tidak diubah oleh fitur ini");

  // entri fungsi + konsistensi room dengan klien
  ok(fs.existsSync(path.join(ROOT, "netlify", "functions", "companion.mjs")), "entri companion.mjs ada (runtime modern)");
  const C = require(FN);
  // Gerbang room ada di TIGA tempat; kalau melenceng, salah satunya jadi lubang.
  const ixBasic = (IX.match(/const BASIC_ROOMS = \[([^\]]*)\]/) || [])[1] || "";
  ok(ixBasic.replace(/["' ]/g, "") === C.BASIC_ROOMS.join(","),
     "room dasar di backend sama dengan index.html (" + C.BASIC_ROOMS.join(",") + ")");
  const rulesBasic = (RULES.match(/function publicRoom\(r\) \{ return r in \[([^\]]*)\]/) || [])[1] || "";
  ok(rulesBasic.replace(/["' ]/g, "") === C.BASIC_ROOMS.join(","),
     "room dasar di Firestore Rules sama dengan backend");
  const rulesPP = (RULES.match(/function premiumPlus\(\) \{ return role\(\) in \[([^\]]*)\]/) || [])[1] || "";
  ok(rulesPP.replace(/["' ]/g, "") === C.PREMIUM_PLUS.join(","),
     "daftar role berakses penuh di Rules sama dengan backend");
  ok(C.canEnter("MEMBER", "umum") && C.canEnter("MEMBER", "profit") && !C.canEnter("MEMBER", "general"),
     "MEMBER: hanya Diskusi Umum + Pamer Profit");
  ok(["PREMIUM", "PRIVATE", "VIP", "PRIORITY"].every(r => C.canEnter(r, "general") && C.canEnter(r, "gold")),
     "PREMIUM/PRIVATE/VIP/PRIORITY: semua room");
  ok(!C.canEnter("PUBLIC", "general") && C.canEnter("PUBLIC", "umum"), "PUBLIC: tetap hanya room dasar");
  ok(/function premiumPlus/.test(RULES) && !/function vipPlus/.test(RULES),
     "Rules sudah memakai premiumPlus() dan tidak menyisakan vipPlus() yatim");

  // klaim perilaku yang tidak boleh dilebih-lebihkan
  ok(/TIDAK bisa membuka percakapan sendiri|tidak bisa membuka percakapan/i.test(SRC),
     "batas jujur didokumentasikan: bot tidak bisa memulai percakapan di room sepi");
})

.then(() => {
  console.log("\n" + "=".repeat(70) + "\n");
  console.log(`${pass} lulus, ${fail} gagal dari ${pass + fail}`);
  if (fail) { console.log("\nGAGAL:"); fails.forEach(f => console.log("  - " + f)); process.exit(1); }
})
.catch(e => { console.error("\nGALAT UJI:", e && e.stack || e); process.exit(1); });
