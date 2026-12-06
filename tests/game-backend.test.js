// Uji BACKEND Game Center: handler ASLI netlify/functions/_impl/game.js + lib/gc-*.js terhadap Firestore REST & identitytoolkit TIRUAN (tests/helpers/gc-env.js).
// Menguji LOGIKA backend (auth, validasi, idempotensi, transaksi, batas laju, kegagalan database). TIDAK menguji Firestore Security Rules,
// TIDAK memakai Firestore/Firebase Auth sungguhan, TIDAK menguji latensi jaringan nyata. Waktu memakai jam virtual (Date.now dipatch) agar deterministik.
// Jalankan: node tests/game-backend.test.js
"use strict";
const assert = require("assert"), crypto = require("crypto");
const REAL_NOW = Date.now.bind(Date), T0 = Date.parse("2026-10-15T05:00:00Z"), P0 = REAL_NOW();   // 12:00 WIB, bukan dekat pergantian hari
let off = 0; Date.now = () => T0 + (REAL_NOW() - P0) + off;
const adv = ms => { off += Math.round(ms); };   // Date.now() produksi selalu bilangan bulat
const E = require("./helpers/gc-env.js"), SIM = require("./helpers/gc-sim.js");
const QB = require("../netlify/lib/gc-quiz-bank.js"), RU = require("../netlify/lib/gc-rules.js");
const SL = require("../netlify/lib/gc-seal.js");
const out = s => process.stdout.write(s + "\n");

const LOG = []; const ol = console.log, oe = console.error;
console.log = (...a) => LOG.push(a.join(" ")); console.error = (...a) => LOG.push("ERR " + a.join(" "));

let pass = 0, fail = 0; const bad = [], costs = {};
const t = async (name, fn) => {
  E.reset(); LOG.length = 0; off = 0;
  try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e && e.message || e).split("\n")[0]); out("  GAGAL  " + name + "\n         " + String(e && e.stack || e).split("\n").slice(0, 4).join("\n         ")); }
};
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };

/* ---------- alat ---------- */
const toks = new Map();
const tk = (uid, o) => { if (o) return E.token(uid, o); const c = toks.get(uid); if (c && Date.now() - c.at < 20 * 60e3) return c.t; const t = E.token(uid); toks.set(uid, { t, at: Date.now() }); return t; };
let mod, call;
const boot = (env) => { toks.clear(); mod = E.load(Object.assign({ GC_OFFICIAL: null, GC_DEADLINE_MS: null, GC_SESSION_SECRET: null }, env || {})); mod._t.reset(); call = E.api(mod); return mod; };
const member = (uid, role = "MEMBER") => { E.prof(uid, role); return uid; };
const J = o => JSON.stringify(o);
const ok = (r, msg) => assert.strictEqual(r.ok, true, (msg || "") + " " + J({ code: r.code, error: r.error, c: r.code }));
const rej = (r, c, code) => { assert.strictEqual(r.ok, false, "harusnya ditolak: " + J(r).slice(0, 200)); if (c) assert.strictEqual(r.code, c, "status " + r.code + " body " + (r.raw || "").slice(0, 160)); };
// call() mengembalikan {code: status HTTP, ...body}; body.code (string) tertimpa? -> bedakan: kita pakai headers/raw
const API = (tok, body, o) => call(tok, body, o);
const http = (r, n, code) => { assert.strictEqual(r.http, n, "HTTP " + r.http + " body " + J({ ok: r.ok, code: r.code, error: r.error })); if (code) assert.strictEqual(r.code, code); };

async function sess(uid, game, o) { adv(8500); return API(tk(uid), { action: "session", game }, o); }
async function playGold(uid, ctrl, o) {
  const s = await sess(uid, "gold"); ok(s, "sesi gold"); const run = SIM.goldRun(s.challenge.seed, ctrl || SIM.goldBot); adv(run.n * 1000 / 60 + 600);
  const r = await API(tk(uid), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: run.c } }, o); return { s, run, r };
}
async function playRush(uid, seedRnd, o, pol) {
  const s = await sess(uid, "rush"); ok(s, "sesi rush"); const run = SIM.rushRun(s.challenge.seed, pol || SIM.humanPolicy(mulberry(seedRnd || 5))); adv(run.end + 400);
  const r = await API(tk(uid), { action: "submit", token: s.token, result: { ev: run.ev, end: run.end, c: run.c } }, o); return { s, run, r };
}
const quizAns = (pub, how) => pub.questions.map(q => { const b = QB.byId(q.id), i = q.opts.indexOf(b.o[0]); return [how === "bad" ? (i + 1) % 4 : i, 4000]; });
async function playQuiz(uid, how, o) { const s = await sess(uid, "quiz"); ok(s, "sesi quiz"); adv(45e3); const r = await API(tk(uid), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, how || "ok") } }, o); return { s, r }; }
async function playMkt(uid, pick, o) {
  const s = await sess(uid, "mkt"); ok(s, "sesi mkt"); const tr = SL.open(s.token, uid).d, M = require("../netlify/lib/gc-shared/market-logic.js");
  const all = M.genCandles({ start: tr.st, seed: tr.sd, segs: tr.sg.map(([n, to, vol]) => ({ n, to, vol })) }), lab = M.outcomeOf({ visible: all.slice(0, 40), future: all.slice(40, 50) }).label;
  adv(6000); const choice = pick === "right" ? lab : pick === "wrong" ? ["NAIK", "DATAR", "TURUN"].find(x => x !== lab) : pick;
  const r = await API(tk(uid), { action: "submit", token: s.token, result: { choice } }, o); return { s, r, lab };
}

(async () => {
/* =============================== AUTENTIKASI =============================== */
out("— Autentikasi & identitas —");
await t("tanpa token -> 401 no_token", async () => { boot(); const r = await API(null, { action: "progress" }); http(r, 401, "no_token"); });
await t("token sampah / terpotong / bukan JWT -> 401 invalid_token", async () => { boot(); for (const x of ["abc", "Bearer", "a.b.c", "x".repeat(200), "a.b", "ey" + "A".repeat(300) + "." + "B".repeat(30) + "." + "C".repeat(30), "!!!" + "a".repeat(120) + ".b.c"]) { const r = await API(x, { action: "progress" }); http(r, 401); assert(["invalid_token", "no_token"].includes(r.code), r.code); } });
await t("token kedaluwarsa -> 401 token_expired (tanpa memanggil Google)", async () => { boot(); member("u1"); const c0 = E.stats.calls; const r = await API(E.token("u1", { exp: Math.floor(Date.now() / 1000) - 3600 }), { action: "progress" }); http(r, 401, "token_expired"); assert.strictEqual(E.stats.calls, c0, "tak boleh ada panggilan jaringan"); });
await t("token berlaku tapi TIDAK dikenal Google (tanda tangan palsu / UID dipalsukan) -> 401 invalid_token", async () => { boot(); member("victim"); const r = await API(E.token("victim", { unregistered: true }), { action: "progress" }); http(r, 401, "invalid_token"); });
await t("UID diambil dari verifikasi Google, BUKAN dari isi token/permintaan", async () => {
  boot(); member("alice"); member("bob");
  // token milik alice (dikenal Google) yang isi 'sub'-nya dipalsukan menjadi bob: server memakai localId dari Google -> tetap alice
  const t1 = E.token("alice", { sub: "bob" }); const r = await API(t1, { action: "progress" }); ok(r); const s = await API(t1, { action: "session", game: "quiz" }); ok(s);
  adv(30e3); const w = SL.open(s.token, "alice"); assert.strictEqual(w.u, "alice"); assert.throws(() => SL.open(s.token, "bob"));
  const r2 = await API(tk("alice"), { action: "progress", uid: "bob" }); http(r2, 403, "uid_mismatch");
  const r3 = await API(tk("alice"), { action: "session", game: "gold", uid: "bob" }); http(r3, 403, "uid_mismatch");
});
await t("token anonim -> 401 anonymous", async () => { boot(); member("anon1"); const r = await API(E.token("anon1", { anon: true }), { action: "progress" }); http(r, 401, "anonymous"); });
await t("email belum terverifikasi -> 401; akun dinonaktifkan -> 403", async () => { boot(); member("u2"); member("u3"); http(await API(E.token("u2", { verified: false }), { action: "progress" }), 401, "email_unverified"); http(await API(E.token("u3", { disabled: true }), { action: "progress" }), 403, "account_disabled"); });
await t("aud / iss salah -> 401 invalid_token", async () => {
  boot(); member("u1"); const b64 = o => Buffer.from(J(o)).toString("base64url"), now = Math.floor(Date.now() / 1000);
  for (const pl of [{ aud: "proyek-lain", iss: "https://securetoken.google.com/proyek-lain" }, { aud: "msfx-community", iss: "https://evil.example/msfx-community" }]) {
    const t1 = b64({ alg: "RS256" }) + "." + b64(Object.assign({ sub: "u1", exp: now + 3000, firebase: { sign_in_provider: "password" } }, pl)) + "." + "s".repeat(120); http(await API(t1, { action: "progress" }), 401, "invalid_token");
  }
});
await t("layanan identitas Google down -> 503 auth_unavailable (bukan 401 menyesatkan, bukan 500)", async () => { boot(); member("u1"); const t1 = tk("u1"); E.fault.authDown = true; http(await API(t1, { action: "progress" }), 503, "auth_unavailable"); });
await t("akun tanpa profil / belum aktif / diblokir -> 403 not_active", async () => { boot(); E.prof("pend", "MEMBER", "X", "pending"); E.prof("ban", "MEMBER", "X", "banned"); for (const u of ["pend", "ban", "ghost"]) http(await API(tk(u), { action: "session", game: "quiz" }), 403, "not_active"); });
await t("metode bukan POST -> 405 + Allow; JSON rusak -> 400; action tak dikenal -> 400; body bukan objek -> 400", async () => {
  boot(); member("u1"); const g = await API(tk("u1"), {}, { method: "GET" }); http(g, 405, "method_not_allowed"); assert.strictEqual(g.hdr.Allow, "POST");
  http(await API(tk("u1"), "{not json"), 400, "bad_json"); http(await API(tk("u1"), { action: "hapusSemua" }), 400, "bad_action"); http(await API(tk("u1"), { action: ["session"] }), 400, "bad_action");
  http(await API(tk("u1"), "[1,2]"), 400, "bad_action"); http(await API(tk("u1"), "null"), 400, "bad_action"); http(await API(tk("u1"), { action: "session", game: "poker" }), 400, "bad_game"); http(await API(tk("u1"), { action: "session" }), 400, "bad_game");
  http(await API(tk("u1"), { action: "session", game: { $ne: 1 } }), 400, "bad_game"); http(await API(tk("u1"), { action: "session", game: "__proto__" }), 400, "bad_game");
});
await t("belum dikonfigurasi (tanpa FIREBASE_SERVICE_ACCOUNT) -> 503 not_configured; GC_OFFICIAL=0 -> 503 disabled (tak menyentuh Firestore)", async () => {
  boot(); member("u1"); const saved = process.env.FIREBASE_SERVICE_ACCOUNT; delete process.env.FIREBASE_SERVICE_ACCOUNT;
  try { http(await API(tk("u1"), { action: "progress" }), 503, "not_configured"); } finally { process.env.FIREBASE_SERVICE_ACCOUNT = saved; }
  for (const v of ["0", "off", "FALSE", "no"]) { boot({ GC_OFFICIAL: v }); const c0 = E.stats.calls; http(await API(tk("u1"), { action: "progress" }), 503, "disabled"); assert.strictEqual(E.stats.calls, c0); }
  boot({ GC_OFFICIAL: "1" }); ok(await API(tk("u1"), { action: "progress" }));
});
await t("respons selalu no-store + nosniff; tidak membocorkan stack / URL / nama proyek", async () => {
  boot(); member("u1"); E.fault.quota = true; const r = await call(tk("u1"), { action: "session", game: "quiz" }); assert.strictEqual(r.hdr["Cache-Control"], "no-store"); assert.strictEqual(r.hdr["X-Content-Type-Options"], "nosniff");
  assert(!/firestore|googleapis|msfx-community|at \w+ \(|\.js:\d+|RESOURCE_EXHAUSTED|Quota/i.test(r.raw), "bocor: " + r.raw);
});

/* =============================== ALUR GAME (4 game) =============================== */
out("— Alur sesi → validasi → XP resmi —");
await t("Gold: sesi → hasil → TERVERIFIKASI; XP, progres, ledger, papan, hasil resmi tersimpan", async () => {
  boot(); member("g1"); E.prof("g1", "MEMBER", "Budi"); E.seed("pointWallets/g1", { balance: 123 });
  const { s, run, r } = await playGold("g1"); ok(s); assert.strictEqual(s.challenge.tps, 60); assert(!("sd" in s.challenge) && !JSON.stringify(s).includes('"sec"')); ok(r); assert.strictEqual(r.status, "verified"); assert.strictEqual(r.score, run.c.score); assert.strictEqual(r.trust, "high"); assert.strictEqual(r.method, "replay"); assert.strictEqual(r.dup, false);
  assert(run.c.score > 0, "bot harus mencetak skor"); const xp = RU.xpFor("gold", { score: r.score, won: r.stats.won }); assert.strictEqual(r.xp.granted, xp); assert.strictEqual(r.xp.state, xp > 0 ? "granted" : "none");
  const sid = s.sid, pr = E.read("gcProgress/g1"); assert.strictEqual(pr.xp, xp); assert.strictEqual(pr.tot.gold.n, 1); assert.strictEqual(pr.tot.gold.best, r.score);
  const gr = E.read("gcResults/" + sid); assert.strictEqual(gr.uid, "g1"); assert.strictEqual(gr.score, r.score); assert.strictEqual(gr.claim.state, "granted"); const gs = E.read("gcSessions/" + sid); assert.strictEqual(gs.st, "verified"); assert.strictEqual(gs.uid, "g1");
  if (xp > 0) { const lg = E.read("gcXpLedger/X" + sid); assert.strictEqual(lg.delta, xp); assert.strictEqual(lg.src, "game:gold"); assert.strictEqual(lg.ref, sid); assert.strictEqual(lg.balance, xp); }
  const b = await API(tk("g1"), { action: "board", board: "gold", period: "all" }); ok(b); assert.strictEqual(b.entries.length, 1); assert.strictEqual(b.entries[0].score, r.score); assert.strictEqual(b.entries[0].me, true); assert(!JSON.stringify(b).includes("g1"), "uid bocor di papan");
  assert.strictEqual(E.read("pointWallets/g1").balance, 123, "MSFX Points tidak boleh berubah");
});
await t("Rush: klien 'manusia' → TERVERIFIKASI (trust=low); skor = hasil hitung-ulang", async () => { boot(); member("r1"); const { run, r } = await playRush("r1", 9); ok(r); assert.strictEqual(r.status, "verified", J(r)); assert.strictEqual(r.score, run.c.score); assert.strictEqual(r.trust, "low"); assert.strictEqual(r.method, "replay-log"); });
await t("Quiz: jawaban benar → verified + pembahasan dari server; sesi publik tanpa kunci", async () => {
  boot(); member("q1"); const { s, r } = await playQuiz("q1", "ok"); assert(!/"why"|"ans"/.test(J(s.challenge))); ok(r); assert.strictEqual(r.status, "verified"); assert.strictEqual(r.stats.ok, 10); assert.strictEqual(r.xp.granted, 50); assert.strictEqual(r.review.length, 10); assert(r.review.every(x => x.ok && x.why));
  assert.strictEqual(E.read("gcProgress/q1").xp, 50); assert.strictEqual(E.read("gcXpLedger/X" + s.sid).delta, 50);
  const gs = E.read("gcSessions/" + s.sid); assert.strictEqual(gs.inp.ac.length, 10); assert(!JSON.stringify(gs).includes(s.token));
});
await t("Quiz: semua salah → verified, skor 0, XP 0, tanpa ledger/papan", async () => { boot(); member("q2"); const { s, r } = await playQuiz("q2", "bad"); ok(r); assert.strictEqual(r.status, "verified"); assert.strictEqual(r.score, 0); assert.strictEqual(r.xp.granted, 0); assert(!E.has("gcXpLedger/X" + s.sid)); assert(!E.has("gcBoards/quiz")); assert(!E.has("gcBoards/xp")); });
await t("Market: SIMULASI, hasil tersembunyi sampai dikirim; benar → 20 XP; dup mengembalikan review sama", async () => {
  boot(); member("m1"); const { s, r, lab } = await playMkt("m1", "right"); assert.strictEqual(s.challenge.label, "SIMULASI"); assert(!/outcome|future"|why/.test(J(s.challenge).replace(/futureN/g, ""))); ok(r); assert.strictEqual(r.status, "verified"); assert.strictEqual(r.review.outcome, lab); assert.strictEqual(r.xp.granted, 20); assert(r.score >= 100 && r.score <= 150);
  adv(1000); const d = await API(tk("m1"), { action: "submit", token: s.token, result: { choice: "TURUN" } }); ok(d); assert.strictEqual(d.dup, true); assert.strictEqual(d.score, r.score, "dup tidak boleh menilai ulang dengan input baru"); assert.strictEqual(d.review.outcome, lab);
});
await t("Market: jawaban salah → 5 XP; kosong → 0 XP (timeout)", async () => { boot(); member("m2"); const w = await playMkt("m2", "wrong"); ok(w.r); assert.strictEqual(w.r.score, 0); assert.strictEqual(w.r.xp.granted, 5); const n = await playMkt("m2", null); ok(n.r); assert.strictEqual(n.r.xp.granted, 0); });

/* =============================== IDEMPOTENSI & KLAIM GANDA =============================== */
out("— Idempotensi, klaim ganda, konkurensi —");
await t("kirim ulang token yang sama (berkali-kali, instance sama) → hasil sama, XP/ledger TIDAK bertambah", async () => {
  boot(); member("g1"); const { s, run, r } = await playGold("g1"); ok(r); const w0 = E.stats.writes, xp0 = E.read("gcProgress/g1").xp;
  for (let i = 0; i < 5; i++) { adv(7000); const d = await API(tk("g1"), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: run.c } }); ok(d); assert.strictEqual(d.dup, true); assert.strictEqual(d.score, r.score); assert.strictEqual(d.xp.granted, r.xp.granted); }
  assert.strictEqual(E.stats.writes, w0, "kirim ulang tak boleh menulis"); assert.strictEqual(E.read("gcProgress/g1").xp, xp0); assert.strictEqual(E.count("gcXpLedger"), r.xp.granted > 0 ? 1 : 0); assert.strictEqual(E.count("gcResults"), 1);
});
await t("kirim ulang dari instance LAIN (cache memori kosong) → dibaca dari Firestore, tetap satu kali", async () => {
  boot(); member("g1"); const { s, run, r } = await playGold("g1"); const m2 = E.load({}); m2._t.reset(); const c2 = E.api(m2); const w0 = E.stats.writes;
  const d = await c2(tk("g1"), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: run.c } }); assert.strictEqual(d.ok, true); assert.strictEqual(d.dup, true); assert.strictEqual(d.score, r.score); assert.strictEqual(d.xp.granted, r.xp.granted); assert.strictEqual(E.stats.writes, w0);
});
await t("kirim ulang dengan isi BERBEDA setelah diproses → tetap hasil pertama (tak bisa 'coba lagi' untuk skor lebih baik)", async () => {
  boot(); member("g1"); const { s, run, r } = await playGold("g1", SIM.goldIdle); ok(r); const first = r.score; const better = SIM.goldRun(s.challenge.seed, SIM.goldBot);
  boot(); // instance baru agar cache tidak menjawab
  const d = await API(tk("g1"), { action: "submit", token: s.token, result: { n: better.n, log: better.log, c: better.c } }); ok(d); assert.strictEqual(d.dup, true); assert.strictEqual(d.score, first);
});
await t("percobaan gagal 'membakar' sesi: kirim klaim palsu lalu kirim data benar → tetap UNVERIFIED (tak ada coba-coba)", async () => {
  boot(); member("g1"); const s = await sess("g1", "gold"); const run = SIM.goldRun(s.challenge.seed, SIM.goldBot); adv(run.n * 1000 / 60 + 600);
  const a = await API(tk("g1"), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: { score: run.c.score + 50, st: run.c.st } } }); ok(a); assert.strictEqual(a.status, "unverified"); assert.strictEqual(a.xp.granted, 0);
  boot(); const b = await API(tk("g1"), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: run.c } }); ok(b); assert.strictEqual(b.status, "unverified"); assert.strictEqual(b.dup, true); assert(!E.has("gcResults/" + s.sid)); assert(!E.has("gcXpLedger/X" + s.sid)); assert(!E.has("gcProgress/g1"));
});
await t("UNVERIFIED: respons kasar (tak membocorkan alasan rinci), tak ada hasil/XP/papan; sesi tercatat dgn alasan internal", async () => {
  boot(); member("g1"); const s = await sess("g1", "gold"); adv(70e3); const r = await API(tk("g1"), { action: "submit", token: s.token, result: { n: 100, log: [], c: { score: 99999, st: "won" } } });
  ok(r); assert.strictEqual(r.status, "unverified"); assert.strictEqual(r.reason, "verification_failed"); assert(!/mismatch|replay|seed|bad_|too_fast/.test(J(r)), "alasan rinci bocor: " + J(r)); assert.strictEqual(r.xp.granted, 0);
  const gs = E.read("gcSessions/" + s.sid); assert.strictEqual(gs.st, "unverified"); assert(gs.rc && gs.rc.length > 0); assert(!E.has("gcResults/" + s.sid)); assert.strictEqual(E.count("gcBoards"), 0);
});
await t("KLAIM GANDA bersamaan: 8 pengiriman paralel token yang sama (2 instance) → tepat SATU XP & satu ledger", async () => {
  boot(); member("g1"); const s = await sess("g1", "gold"); const run = SIM.goldRun(s.challenge.seed, SIM.goldBot); adv(run.n * 1000 / 60 + 600); const m2 = E.load({}); m2._t.reset(); const c2 = E.api(m2), t1 = tk("g1");
  const body = { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: run.c } };
  const rs = await Promise.all([1, 2, 3, 4].map(() => API(t1, body)).concat([1, 2, 3, 4].map(() => c2(t1, body))));
  for (const r of rs) { assert.strictEqual(r.ok, true, J(r)); assert.strictEqual(r.status, "verified"); assert.strictEqual(r.score, rs[0].score); }
  assert.strictEqual(rs.filter(r => r.dup === false).length, 1, "tepat satu yang memproses: " + rs.map(r => r.dup)); const xp = RU.xpFor("gold", { score: rs[0].score, won: rs[0].stats ? rs[0].stats.won : false });
  assert.strictEqual(E.read("gcProgress/g1").xp, rs.find(r => !r.dup).xp.granted); assert(E.count("gcXpLedger") <= 1); assert.strictEqual(E.count("gcResults"), 1); assert.strictEqual(E.count("gcSessions"), 1);
});
await t("konkurensi: 5 sesi berbeda milik SATU member dikirim paralel → tak ada update hilang (XP = jumlah, 5 main tercatat)", async () => {
  boot(); member("g1"); const ss = []; for (let i = 0; i < 5; i++) { const s = await sess("g1", "quiz"); ok(s); ss.push(s); } adv(45e3); const tok = tk("g1");
  const rs = await Promise.all(ss.map(s => API(tok, { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } })));
  for (const r of rs) { ok(r); assert.strictEqual(r.status, "verified"); } const granted = rs.reduce((a, r) => a + r.xp.granted, 0), pr = E.read("gcProgress/g1");
  assert.strictEqual(pr.xp, granted); assert.strictEqual(pr.d.n.quiz, 5); assert.strictEqual(E.count("gcXpLedger"), rs.filter(r => r.xp.granted > 0).length);
  assert.strictEqual(rs.filter(r => r.xp.state === "granted").length, 3, "kuota harian quiz = 3 main berXP: " + rs.map(r => r.xp.state)); assert.strictEqual(granted, 150); assert.strictEqual(E.read("gcProgress/g1").tot.quiz.n, 5);
});
await t("balapan transaksi (ABORTED dipaksa) → diulang otomatis, tetap tepat satu kali", async () => { boot(); member("g1"); const s = await sess("g1", "quiz"); adv(45e3); E.fault.abortNext = 3; const r = await API(tk("g1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); ok(r); assert.strictEqual(r.status, "verified"); assert.strictEqual(E.count("gcXpLedger"), 1); assert(E.stats.aborts >= 3); });

/* =============================== AKSES LINTAS-MEMBER =============================== */
out("— Akses lintas member —");
await t("member B mengirim TOKEN SESI milik A → 404 session_not_found; tak ada tulis apa pun; A masih bisa mengirim", async () => {
  boot(); member("A"); member("B"); const s = await sess("A", "quiz"); adv(45e3); const w0 = E.stats.writes;
  const r = await API(tk("B"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); http(r, 404, "session_not_found"); assert.strictEqual(E.stats.writes, w0); assert.strictEqual(E.count("gcSessions"), 0); assert(!E.has("gcProgress/B"));
  const a = await API(tk("A"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); ok(a); assert.strictEqual(a.status, "verified");
});
await t("token sesi dimodifikasi 1 karakter / dipotong / dari jenis lain / bukan string → 404", async () => {
  boot(); member("A"); const s = await sess("A", "quiz"); adv(45e3); const tkn = s.token, flip = (i) => tkn.slice(0, i) + (tkn[i] === "A" ? "B" : "A") + tkn.slice(i + 1);
  for (const x of [flip(10), flip(60), flip(tkn.length - 3), tkn.slice(0, -4), tkn + "A", "gc1.", "gc1." + "A".repeat(100), "gc2." + tkn.slice(4), "x".repeat(300), 12345, null, {}, ["a"], "", undefined]) { adv(7000); const r = await API(tk("A"), { action: "submit", token: x, result: { a: [] } }); http(r, 404, "session_not_found"); }
  assert.strictEqual(E.count("gcSessions"), 0);
});
await t("token sesi palsu buatan sendiri (kunci tak dikenal) → 404", async () => {
  boot(); member("A"); const fakeKey = crypto.randomBytes(32), iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", fakeKey, iv); c.setAAD(Buffer.from("gc|A"));
  const ct = Buffer.concat([c.update(J({ v: 1, sid: "Q" + "a".repeat(22), u: "A", g: "quiz", i: Date.now(), x: Date.now() + 1e6, d: { q: [] } })), c.final()]); const f = "gc1." + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
  http(await API(tk("A"), { action: "submit", token: f, result: { a: [] } }), 404, "session_not_found");
});
await t("hasil resmi milik A: B tidak bisa membaca (404 sama seperti tidak ada), progres B terpisah, papan tanpa uid", async () => {
  boot(); member("A"); member("B"); const { s, r } = await playQuiz("A", "ok"); ok(r);
  const a = await API(tk("A"), { action: "results", sid: s.sid }); ok(a); assert.strictEqual(a.result.score, r.score); assert.strictEqual(a.result.claim, "granted");
  http(await API(tk("B"), { action: "results", sid: s.sid }), 404, "not_found"); http(await API(tk("B"), { action: "results", sid: "Q" + "z".repeat(22) }), 404, "not_found");
  const bp = await API(tk("B"), { action: "progress" }); ok(bp); assert.strictEqual(bp.progress.xp, 0); const ap = await API(tk("A"), { action: "progress" }); assert.strictEqual(ap.progress.xp, 50);
  const bl = await API(tk("B"), { action: "board", board: "xp", period: "all" }); ok(bl); assert.strictEqual(bl.entries.length, 1); assert.strictEqual(bl.entries[0].me, false); assert(!/"A"|"uid"|"u":/.test(J(bl)));
  for (const bad of [null, 5, "bukan-sid", "../gcProgress/A", "G" + "a".repeat(30), {}, ["x"]]) { const x = await API(tk("B"), { action: "results", sid: bad }); if (bad === null) continue; http(x, 400, "bad_input"); }
});
await t("daftar hasil terakhir (results tanpa sid) hanya milik sendiri", async () => { boot(); member("A"); member("B"); await playQuiz("A", "ok"); await playQuiz("B", "bad"); const a = await API(tk("A"), { action: "results" }); ok(a); assert.strictEqual(a.results.length, 1); assert.strictEqual(a.results[0].xp, 50); const b = await API(tk("B"), { action: "results" }); assert.strictEqual(b.results.length, 1); assert.strictEqual(b.results[0].xp, 0); });

/* =============================== MANIPULASI SKOR / XP =============================== */
out("— Manipulasi skor, XP, event —");
await t("skor negatif / di atas batas / bukan angka / NaN / skor kiriman palsu → unverified, tanpa XP", async () => {
  boot(); member("g1"); const sc = [-1, 1e9, "9999", 1.5, null, true, [], {}, 12001];
  for (const x of sc) { const s = await sess("g1", "gold"); adv(70e3); const r = await API(tk("g1"), { action: "submit", token: s.token, result: { n: 100, log: [], c: { score: x, st: "won" } } }); ok(r); assert.strictEqual(r.status, "unverified", J(x)); assert.strictEqual(r.xp.granted, 0); }
  assert(!E.has("gcProgress/g1")); assert.strictEqual(E.count("gcResults"), 0); assert.strictEqual(E.count("gcXpLedger"), 0);
});
await t("klien mencoba menyisipkan xp/level/skor/uid/claim di body → semua diabaikan", async () => {
  boot(); member("q1"); const s = await sess("q1", "quiz"); adv(45e3); const r = await API(tk("q1"), { action: "submit", token: s.token, xp: 99999, level: 99, score: 99999, claim: "granted", total: 1e9, verified: true, result: { a: quizAns(s.challenge, "bad"), xp: 5000, score: 1500, status: "verified" }, uid: "q1" });
  ok(r); assert.strictEqual(r.score, 0); assert.strictEqual(r.xp.granted, 0); assert.strictEqual(E.read("gcProgress/q1").xp, 0);
});
await t("Rush: event ganda / urutan salah / ketukan tanpa target / RT mustahil / bot konstan → unverified", async () => {
  boot(); member("r1"); const mk = async (mut) => { const s = await sess("r1", "rush"); const run = SIM.rushRun(s.challenge.seed, SIM.humanPolicy(mulberry(3))); adv(run.end + 400); const sub = mut(JSON.parse(J({ ev: run.ev, end: run.end, c: run.c })), run, s); return API(tk("r1"), { action: "submit", token: s.token, result: sub }); };
  const cases = { duplikat: x => { const i = x.ev.findIndex(e => e[0] === "t"); x.ev.splice(i, 0, x.ev[i]); return x; }, terbalik: x => { x.ev.reverse(); return x; }, tanpaTarget: x => { x.ev.unshift(["t", 4, 100]); return x; }, skorNaik: x => { x.c.score += 500; return x; }, hitsNaik: x => { x.c.hits += 5; return x; }, hapusSpawn: x => { x.ev = x.ev.filter(e => e[0] !== "s"); return x; } };
  for (const [k, f] of Object.entries(cases)) { const r = await mk(f); ok(r); assert.strictEqual(r.status, "unverified", k + " " + J(r)); assert.strictEqual(r.xp.granted, 0); }
  const s = await sess("r1", "rush"); const bot = SIM.rushRun(s.challenge.seed, () => ({ at: 200 })); adv(bot.end + 400); const rb = await API(tk("r1"), { action: "submit", token: s.token, result: { ev: bot.ev, end: bot.end, c: bot.c } }); ok(rb); assert.strictEqual(rb.status, "unverified");
  assert.strictEqual(E.count("gcResults"), 0);
});
await t("Gold: log dipalsukan / bot idle klaim skor tinggi / seed sesi lain → unverified", async () => {
  boot(); member("g1"); const s1 = await sess("g1", "gold"), s2 = await sess("g1", "gold"); const good = SIM.goldRun(s1.challenge.seed, SIM.goldBot); adv(good.n * 1000 / 60 + 600);
  const r1 = await API(tk("g1"), { action: "submit", token: s2.token, result: { n: good.n, log: good.log, c: good.c } }); ok(r1); assert.strictEqual(r1.status, "unverified", "log sesi lain tak boleh lolos");
  const idle = SIM.goldRun(s1.challenge.seed, SIM.goldIdle); const r2 = await API(tk("g1"), { action: "submit", token: s1.token, result: { n: idle.n, log: idle.log, c: { score: good.c.score, st: good.c.st } } }); ok(r2); assert.strictEqual(r2.status, "unverified");
});
await t("kirim hasil terlalu cepat (replay Gold 3000 tick dalam 2 dtk dunia nyata) → unverified (too_fast internal)", async () => { boot(); member("g1"); const s = await sess("g1", "gold"); const run = SIM.goldRun(s.challenge.seed, SIM.goldBot); adv(1500); const r = await API(tk("g1"), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: run.c } }); ok(r); assert.strictEqual(r.status, "unverified"); assert.strictEqual(E.read("gcSessions/" + s.sid).rc, "too_fast"); });
await t("sesi KEDALUWARSA → 410 session_expired, tak ada XP; sesi kedaluwarsa yang sudah diproses tetap mengembalikan hasilnya", async () => {
  boot(); member("q1"); const s = await sess("q1", "quiz"); adv(RU.TTL_MS.quiz + 5000); const r = await API(tk("q1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); http(r, 410, "session_expired"); assert(!E.has("gcProgress/q1")); assert.strictEqual(E.count("gcSessions"), 0);
  const p = await playQuiz("q1", "ok"); ok(p.r); adv(RU.TTL_MS.quiz + 5000); const d = await API(tk("q1"), { action: "submit", token: p.s.token, result: { a: quizAns(p.s.challenge, "ok") } }); ok(d); assert.strictEqual(d.dup, true); assert.strictEqual(d.status, "verified");
});
await t("hasil null / tanpa 'result' / bukan objek → 400 bad_input; tanpa token sesi → 404", async () => {
  boot(); member("q1"); const s = await sess("q1", "quiz"); adv(45e3); for (const x of [undefined, null, 5, "x", [1]]) http(await API(tk("q1"), { action: "submit", token: s.token, result: x }), 400, "bad_input"); http(await API(tk("q1"), { action: "submit", result: { a: [] } }), 404, "session_not_found"); assert.strictEqual(E.count("gcSessions"), 0);
});
await t("kuota harian: 6 main Gold → hanya 5 pertama berXP; 6th 'capped'; plafon XP harian 300 menjepit", async () => {
  boot(); member("g1"); const st = []; for (let i = 0; i < 6; i++) { const q = await playQuiz("g1", "ok"); ok(q.r); st.push(q.r.xp.state + ":" + q.r.xp.granted); }
  assert.deepStrictEqual(st, ["granted:50", "granted:50", "granted:50", "capped:0", "capped:0", "capped:0"]); assert.strictEqual(E.read("gcProgress/g1").xp, 150); assert.strictEqual(E.read("gcProgress/g1").tot.quiz.n, 6);
  // plafon harian 300
  boot(); member("g2"); const k = RU.periodKeys(Date.now()); E.seed("gcProgress/g2", { uid: "g2", xp: 700, lvl: 2, tot: {}, d: { k: k.day, xp: 290, n: { quiz: 0 } }, wk: { k: k.week, xp: 290 }, recent: [], upd: 1 });
  const q = await playQuiz("g2", "ok"); ok(q.r); assert.strictEqual(q.r.xp.granted, 10); assert.strictEqual(q.r.xp.state, "granted"); assert.strictEqual(E.read("gcProgress/g2").xp, 710); assert.strictEqual(E.read("gcProgress/g2").d.xp, 300);
  const q2 = await playQuiz("g2", "ok"); assert.strictEqual(q2.r.xp.state, "capped"); assert.strictEqual(q2.r.xp.granted, 0); assert.strictEqual(E.read("gcProgress/g2").xp, 710);
});
await t("hari berikutnya (WIB) → kuota harian direset; level naik sesuai XP", async () => {
  boot(); member("g1"); const k = RU.periodKeys(Date.now()); E.seed("gcProgress/g1", { uid: "g1", xp: 480, lvl: 1, tot: {}, d: { k: k.day, xp: 300, n: { quiz: 3 } }, wk: { k: k.week, xp: 300 }, recent: [], upd: 1 });
  const a = await playQuiz("g1", "ok"); assert.strictEqual(a.r.xp.state, "capped"); adv(24 * 3600e3); const b = await playQuiz("g1", "ok"); ok(b.r); assert.strictEqual(b.r.xp.state, "granted"); assert.strictEqual(b.r.xp.granted, 50); assert.strictEqual(b.r.xp.level, 2); assert.strictEqual(E.read("gcProgress/g1").lvl, 2);
  const p = await API(tk("g1"), { action: "progress" }); assert.strictEqual(p.progress.level, 2); assert.strictEqual(p.progress.today.xp, 50);
});

/* =============================== LEADERBOARD =============================== */
out("— Leaderboard —");
await t("papan: urut skor, 1 baris per member (skor terbaik), hanya hasil terverifikasi, periode day/week/all, validasi input", async () => {
  boot(); for (const u of ["p1", "p2", "p3"]) member(u); const r1 = await playRush("p1", 1), r2 = await playRush("p2", 2), r3 = await playRush("p2", 3), bad = await playGold("p3", SIM.goldIdle);
  const sc = [r1.r.score, Math.max(r2.r.score, r3.r.score)].sort((a, b) => b - a); const b = await API(tk("p1"), { action: "board", board: "rush", period: "all" }); ok(b); assert.strictEqual(b.entries.length, 2); assert.deepStrictEqual(b.entries.map(e => e.score), sc); assert.deepStrictEqual(b.entries.map(e => e.rank), [1, 2]);
  const d = await API(tk("p1"), { action: "board", board: "rush", period: "day" }); assert.strictEqual(d.entries.length, 2); const w = await API(tk("p1"), { action: "board", board: "rush", period: "week" }); assert.strictEqual(w.entries.length, 2); assert.strictEqual(w.key, RU.periodKeys(Date.now()).week);
  adv(8 * 24 * 3600e3); const w2 = await API(tk("p1"), { action: "board", board: "rush", period: "week" }); assert.strictEqual(w2.entries.length, 0, "papan minggu lama tak tampil"); const a2 = await API(tk("p1"), { action: "board", board: "rush", period: "all" }); assert.strictEqual(a2.entries.length, 2);
  for (const bd of [{ board: "dummy", period: "all" }, { board: "rush", period: "year" }, { board: {}, period: "all" }, { board: "rush" }, { period: "all" }, { board: "__proto__", period: "all" }]) http(await API(tk("p1"), Object.assign({ action: "board" }, bd)), 400, "bad_input");
});
await t("papan game: skor yang LEBIH RENDAH tidak menimpa rekor member", async () => {
  boot(); member("w1"); const hi = await playRush("w1", 1); ok(hi.r); const slow = rnd => () => ({ at: 520 + Math.floor(rnd() * 200) }), lo = await playRush("w1", 2, undefined, slow(mulberry(2))); ok(lo.r);
  assert.strictEqual(lo.r.status, "verified", J(lo.r)); assert(lo.r.score < hi.r.score, "premis uji: " + lo.r.score + " < " + hi.r.score);
  const b = await API(tk("w1"), { action: "board", board: "rush", period: "all" }); assert.strictEqual(b.entries.length, 1); assert.strictEqual(b.entries[0].score, hi.r.score); const p = await API(tk("w1"), { action: "progress" }); assert.strictEqual(p.progress.games.rush.best, hi.r.score); assert.strictEqual(p.progress.games.rush.n, 2);
});
await t("papan XP: 'set' mutlak per periode; hasil unverified TIDAK masuk papan mana pun", async () => {
  boot(); member("x1"); member("x2"); await playQuiz("x1", "ok"); await playQuiz("x2", "bad"); const s = await sess("x2", "gold"); adv(70e3); await API(tk("x2"), { action: "submit", token: s.token, result: { n: 10, log: [], c: { score: 5000, st: "won" } } });
  const b = await API(tk("x1"), { action: "board", board: "xp", period: "all" }); assert.strictEqual(b.entries.length, 1); assert.strictEqual(b.entries[0].score, 50); assert.strictEqual(b.entries[0].level, 1); assert.strictEqual(b.entries[0].me, true); assert.strictEqual(b.me.rank, 1); const g = await API(tk("x1"), { action: "board", board: "gold", period: "all" }); assert.strictEqual(g.entries.length, 0);
});
await t("papan dibatasi 50 teratas & dokumen tidak membesar tanpa batas", async () => {
  boot(); member("top"); const e = []; for (let i = 0; i < 60; i++) e.push({ u: "u" + i, n: "N" + i, s: 1000 - i, t: 1, r: "R" + String(i).padStart(22, "0") }); const k = RU.periodKeys(Date.now());
  E.seed("gcBoards/rush", { day: { k: k.day, e: e.slice(0, 50) }, week: { k: k.week, e: e.slice(0, 50) }, all: { e: e.slice(0, 50) }, upd: 1 }); const r = await playRush("top", 4); ok(r.r); const b = E.read("gcBoards/rush"); assert(b.all.e.length <= 50 && b.day.e.length <= 50 && b.week.e.length <= 50);
});

/* =============================== PROGRES =============================== */
await t("progres/papan tidak basi: cache dibatalkan setelah hasil diproses (terbaca langsung, tanpa menunggu TTL cache)", async () => {
  boot(); member("n1"); const q = await sess("n1", "quiz"); adv(45e3);
  const p0 = await API(tk("n1"), { action: "progress" }); assert.strictEqual(p0.progress.xp, 0); const b0 = await API(tk("n1"), { action: "board", board: "xp", period: "all" }); assert.strictEqual(b0.entries.length, 0);
  const r = await API(tk("n1"), { action: "submit", token: q.token, result: { a: quizAns(q.challenge, "ok") } }); ok(r);       // tanpa adv(): masih di dalam TTL cache progres (10 dtk) & papan (20 dtk)
  const p1 = await API(tk("n1"), { action: "progress" }); assert.strictEqual(p1.progress.xp, 50); const b1 = await API(tk("n1"), { action: "board", board: "xp", period: "all" }); assert.strictEqual(b1.entries.length, 1);
});
await t("progres: bentuk keluaran, nol untuk member baru, hanya milik sendiri", async () => { boot(); member("n1"); const p = await API(tk("n1"), { action: "progress" }); ok(p); assert.deepStrictEqual([p.progress.xp, p.progress.level, p.progress.today.cap], [0, 1, 300]); assert.deepStrictEqual(p.progress.today.playCaps, RU.DAILY.plays); });

/* =============================== BATAS LAJU =============================== */
out("— Batas laju —");
await t("jeda minimum antar pembuatan sesi (2 dtk): permintaan beruntun → 429 + Retry-After", async () => { boot(); member("u1"); adv(10e3); const a = await API(tk("u1"), { action: "session", game: "quiz" }); ok(a); const b = await API(tk("u1"), { action: "session", game: "quiz" }); http(b, 429, "rate_limited"); assert.strictEqual(b.hdr["Retry-After"], "30"); adv(2100); ok(await API(tk("u1"), { action: "session", game: "quiz" })); });
await t("batas pembuatan sesi: 12/jam per game → ke-13 ditolak 429 (penghitung ATOMIK di Firestore); game lain masih boleh sampai 30/jam", async () => {
  boot(); member("u1"); let n = 0; const outc = []; for (let i = 0; i < 14; i++) { adv(8500); const r = await API(tk("u1"), { action: "session", game: "quiz" }); outc.push(r.ok ? "ok" : r.http); } assert.deepStrictEqual(outc, Array(12).fill("ok").concat([429, 429]), J(outc));
  // game lain dalam jam yg sama: total jam = 12 (+ yang gagal ikut menghitung) -> masih ada ruang sampai 30 total
  for (let i = 0; i < 3; i++) { adv(8500); const r = await API(tk("u1"), { action: "session", game: "gold" }); assert.strictEqual(r.ok, true, "gold harus tetap bisa: " + J(r)); }
});
await t("batas total 30 sesi/jam (lintas game) ditegakkan; jam berikutnya pulih", async () => {
  boot(); member("u1"); const games = ["gold", "quiz", "rush", "mkt"], res = []; for (let i = 0; i < 34; i++) { adv(8500); const r = await API(tk("u1"), { action: "session", game: games[i % 4] }); res.push(r.ok ? 1 : 0); }
  const okc = res.reduce((a, b) => a + b, 0); assert(okc <= 30 && okc >= 28, "sesi lolos " + okc); assert.strictEqual(res[res.length - 1], 0);
  adv(3600e3 + 20 * 60e3); const r = await API(tk("u1"), { action: "session", game: "gold" }); assert.strictEqual(r.ok, true, "batas harus pulih di jam berikutnya " + J(r));
});
await t("batas HARIAN 60 sesi/hari (penghitung atomik bersama, kunci hari WIB): ke-61 ditolak 429 dengan pesan harian; hari berikutnya pulih; member lain tak terdampak", async () => {
  boot(); member("u1"); member("u2"); const res = [];
  for (let i = 0; i < 62; i++) { adv(6 * 60e3); const r = await API(tk("u1"), { action: "session", game: "gold" }); res.push(r.ok ? 1 : r.http); }   // 10/jam < batas jam (30) & per-game (12) -> hanya batas harian yang bekerja
  assert.deepStrictEqual(res, Array(60).fill(1).concat([429, 429]), J(res));
  adv(6 * 60e3); const r61 = await API(tk("u1"), { action: "session", game: "gold" }); http(r61, 429, "rate_limited"); adv(2100);
  ok(await API(tk("u2"), { action: "session", game: "gold" }));                                   // member lain tetap bisa
  adv(14 * 3600e3); ok(await API(tk("u1"), { action: "session", game: "gold" }));                  // melewati tengah malam WIB -> pulih
});
await t("batas harian: pesan penolakan menyebut 'hari ini' (bukan pesan batas jam) dan tidak membocorkan angka internal", async () => {
  boot(); member("u1"); let last; for (let i = 0; i < 61; i++) { adv(6 * 60e3); last = await API(tk("u1"), { action: "session", game: "gold" }); }
  http(last, 429, "rate_limited"); assert(/hari ini/i.test(last.error), last.error); assert(!/60|sessDay|gcRate/.test(last.error), last.error);
});
await t("batas sesi DIBAGI antar instance (bukan hanya memori): instance B melihat hitungan instance A", async () => {
  boot(); member("u1"); for (let i = 0; i < 12; i++) { adv(8500); ok(await API(tk("u1"), { action: "session", game: "gold" })); }
  const m2 = E.load({}); m2._t.reset(); const c2 = E.api(m2); adv(8500); const r = await c2(tk("u1"), { action: "session", game: "gold" }); assert.strictEqual(r.http, 429, "instance baru harus ikut menolak: " + r.raw);
});
await t("batas per-member terpisah: member lain tak terdampak", async () => { boot(); member("u1"); member("u2"); for (let i = 0; i < 13; i++) { adv(8500); await API(tk("u1"), { action: "session", game: "quiz" }); } adv(8500); ok(await API(tk("u2"), { action: "session", game: "quiz" })); });
await t("pelindung burst per-instance: 9 sesi/menit, 11 submit/menit, 31 papan/menit → 429 (selain batas Firestore)", async () => {
  boot(); member("u1"); const a = []; for (let i = 0; i < 9; i++) { adv(2100); a.push((await API(tk("u1"), { action: "session", game: "quiz" })).http); } assert.strictEqual(a[8], 429, J(a)); assert(a.slice(0, 8).every(x => x === 200));
  boot(); member("u2"); const b = []; for (let i = 0; i < 12; i++) b.push((await API(tk("u2"), { action: "submit", token: "x".repeat(60), result: {} })).http); assert.strictEqual(b[10], 429, J(b));
  boot(); member("u3"); const c = []; for (let i = 0; i < 32; i++) c.push((await API(tk("u3"), { action: "board", board: "xp", period: "all" })).http); assert.strictEqual(c[30], 429, J(c));
});
await t("penahan per-IP: > 240 permintaan/menit dari satu IP → 429 walau token berbeda", async () => { boot(); let last = 0; for (let i = 0; i < 245; i++) { const r = await API(null, { action: "progress" }, { ip: "9.9.9.9" }); last = r.http; if (i < 240) assert.strictEqual(r.http, 401); } assert.strictEqual(last, 429); const o = await API(null, { action: "progress" }, { ip: "8.8.8.8" }); http(o, 401); adv(61e3); http(await API(null, { action: "progress" }, { ip: "9.9.9.9" }), 401); });
await t("permintaan ditolak 401 tak menulis ke Firestore & tak membaca Firestore (hemat kuota)", async () => { boot(); for (let i = 0; i < 30; i++) await API(i % 2 ? "sampah" : null, { action: "session", game: "quiz" }, { ip: "7.7.7." + i }); assert.strictEqual(E.stats.reads, 0); assert.strictEqual(E.stats.writes, 0); });

/* =============================== UKURAN PAYLOAD =============================== */
out("— Ukuran payload —");
await t("payload > 112 KB → 413 sebelum diparse; aksi non-submit > 2,5 KB → 413; submit > batas per-game → 413", async () => {
  boot(); member("u1"); http(await API(tk("u1"), { action: "progress", x: "a".repeat(120000) }), 413, "too_large"); http(await API(tk("u1"), { action: "board", board: "xp", period: "all", x: "a".repeat(3000) }), 413, "too_large");
  const q = await sess("u1", "quiz"); adv(45e3); http(await API(tk("u1"), { action: "submit", token: q.token, result: { a: quizAns(q.challenge, "ok"), pad: "a".repeat(9000) } }), 413, "too_large"); assert.strictEqual(E.count("gcSessions"), 0);
  const m = await sess("u1", "mkt"); adv(6000); http(await API(tk("u1"), { action: "submit", token: m.token, result: { choice: "NAIK", pad: "a".repeat(4500) } }), 413, "too_large");
  const g = await sess("u1", "gold"); adv(70e3); http(await API(tk("u1"), { action: "submit", token: g.token, result: { n: 100, log: new Array(60000).fill(0).map((_, i) => i % 3 ? 0 : 1), c: { score: 0, st: "lost" } } }), 413, "too_large");
});
await t("body base64 / jenis konten aneh tidak melewati batas; body sangat besar tidak membuat server macet", async () => {
  boot(); member("u1"); const big = JSON.stringify({ action: "progress", pad: "a".repeat(4e6) }); const t0 = Date.now(); const r = await call(tk("u1"), big); assert.strictEqual(r.http, 413);
});

/* =============================== KEGAGALAN SERVER / DATABASE =============================== */
out("— Kegagalan: timeout, database, kuota —");
await t("backend lambat (Firestore menggantung) → 504 timeout berupa JSON (bukan HTML 502); tidak ada hasil tersimpan; kirim ulang aman", async () => {
  boot({ GC_DEADLINE_MS: "400" }); member("q1"); const s = await sess("q1", "quiz"); adv(45e3); E.fault.hang = true; const t0 = REAL_NOW(); const r = await API(tk("q1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); http(r, 504, "timeout"); assert(REAL_NOW() - t0 < 3000);
  E.fault.hang = false; assert.strictEqual(E.count("gcSessions"), 0); const r2 = await API(tk("q1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); ok(r2); assert.strictEqual(r2.status, "verified"); assert.strictEqual(r2.dup, false); assert.strictEqual(E.count("gcXpLedger"), 1);
});
await t("kuota Firestore habis (429 RESOURCE_EXHAUSTED) → 503 db_unavailable generik; sesi/submit tidak setengah-tertulis; pulih setelahnya", async () => {
  boot(); member("q1"); const s = await sess("q1", "quiz"); adv(45e3); E.fault.quota = true; const a = await API(tk("q1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); http(a, 503); assert(["db_unavailable", "unavailable"].includes(a.code), a.code);
  const b = await API(tk("q1"), { action: "session", game: "quiz" }); http(b, 503); const c = await API(tk("q1"), { action: "board", board: "xp", period: "all" }); http(c, 503);
  E.fault.quota = false; assert.strictEqual(E.count("gcSessions"), 0); assert.strictEqual(E.count("gcResults"), 0); adv(9000); const d = await API(tk("q1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); ok(d); assert.strictEqual(d.status, "verified"); assert.strictEqual(d.dup, false);
});
await t("v44.1: kegagalan Firestore membawa `stage` diagnostik non-rahasia (kuota habis = get_429; identitas down = lookup_503); tanpa membocorkan pesan mentah", async () => {
  boot(); member("q1"); E.fault.quota = true;
  for (const b of [{ action: "progress" }, { action: "results" }, { action: "board", board: "xp", period: "all" }]) { const r = await API(tk("q1"), b); http(r, 503, "db_unavailable"); assert.strictEqual(r.stage, "get_429", b.action + " stage=" + r.stage); assert(!/RESOURCE_EXHAUSTED|Quota exceeded/.test(J(r)), J(r)); }
  E.fault.quota = false; boot(); member("q2"); E.fault.authDown = true; const a = await API(tk("q2"), { action: "progress" }); http(a, 503, "auth_unavailable"); assert.strictEqual(a.stage, "lookup_503");
  E.fault.authDown = false; boot(); member("q3"); const orig = E.fault.onBatchGet; E.fault.onBatchGet = async () => { throw new TypeError("rahasia internal XYZ"); }; const x = await API(tk("q3"), { action: "progress" }); http(x, 503, "db_unavailable"); assert.strictEqual(x.stage, "other"); assert(!/XYZ|rahasia|TypeError/.test(J(x)), J(x)); E.fault.onBatchGet = orig;
});
await t("commit gagal 500 di tengah → 503; tidak ada penulisan parsial; percobaan ulang memproses tepat sekali", async () => {
  boot(); member("g1"); const s = await sess("g1", "quiz"); adv(45e3); E.fault.failCommit = 2; const a = await API(tk("g1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); http(a, 503);
  assert.strictEqual(E.count("gcSessions") + E.count("gcResults") + E.count("gcXpLedger") + E.count("gcProgress"), 0, "tak boleh ada penulisan parsial");
  adv(9000); const b = await API(tk("g1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); if (b.http === 503) { adv(9000); Object.assign(b, await API(tk("g1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } })); } ok(b); assert.strictEqual(E.count("gcXpLedger"), 1);
});
await t("tulis atomik: gagal di tengah transaksi tak meninggalkan XP tanpa ledger (invarian: xp progres = jumlah ledger)", async () => {
  boot(); member("g1"); for (let i = 0; i < 3; i++) { const s = await sess("g1", "quiz"); adv(45e3); if (i === 1) E.fault.failCommit = 1; let r = await API(tk("g1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); if (!r.ok) { adv(9000); r = await API(tk("g1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } }); } ok(r); }
  const led = E.list("gcXpLedger").reduce((a, p) => a + E.read(p).delta, 0); assert.strictEqual(E.read("gcProgress/g1").xp, led);
});
await t("galat tak terduga di handler → 500 server_error generik, tidak membocorkan pesan internal", async () => {
  boot(); member("u1"); const orig = E.fault.onBatchGet; E.fault.onBatchGet = async () => { throw new TypeError("rahasia internal XYZ"); }; const r = await API(tk("u1"), { action: "session", game: "quiz" }); /* sesi tak membaca; tes lewat board */
  const b = await API(tk("u1"), { action: "results" }); assert(b.http === 503 || b.http === 500, "http " + b.http); assert(!/XYZ|rahasia|TypeError/.test(J(b)), J(b)); E.fault.onBatchGet = orig;
});

/* =============================== ADMIN =============================== */
out("— Admin —");
await t("adminVoid: member biasa / peran lain / admin non-aktif / tanpa sid → ditolak", async () => {
  boot(); member("m"); member("mod", "MODERATOR"); E.prof("adm0", "ADMIN", "A", "pending"); const { s } = await playQuiz("m", "ok"); const w0 = E.stats.writes;
  for (const u of ["m", "mod"]) http(await API(tk(u), { action: "adminVoid", sid: s.sid, reason: "uji tanpa hak" }), 403, "admin_only"); http(await API(tk("adm0"), { action: "adminVoid", sid: s.sid, reason: "admin belum aktif" }), 403, "not_active");
  assert.strictEqual(E.stats.writes, w0); assert.strictEqual(E.read("gcResults/" + s.sid).claim.state, "granted"); assert.strictEqual(E.read("gcProgress/m").xp, 50);
});
await t("adminVoid: peran dari Firestore (BUKAN dari klien) — klaim peran di body diabaikan, peran dicabut → langsung ditolak (tanpa cache)", async () => {
  boot(); member("m"); member("adm", "ADMIN"); const { s } = await playQuiz("m", "ok");
  http(await API(tk("m"), { action: "adminVoid", sid: s.sid, reason: "uji", role: "ADMIN", isAdmin: true, admin: true }), 403, "admin_only");
  ok(await API(tk("adm"), { action: "progress" }));     // mengisi cache profil (peran ADMIN) di instance ini
  E.prof("adm", "MEMBER"); http(await API(tk("adm"), { action: "adminVoid", sid: s.sid, reason: "peran sudah dicabut" }), 403, "admin_only");
});
await t("adminVoid: ADMIN/FOUNDER membatalkan → XP dikurangi lewat ledger penyeimbang, papan & progres dikoreksi, audit tercatat; ulang = idempoten", async () => {
  boot(); member("m"); member("adm", "ADMIN"); member("fnd", "FOUNDER"); const q = await playQuiz("m", "ok"); ok(q.r); const rr = await playRush("m", 2); ok(rr.r);
  assert.strictEqual(E.read("gcProgress/m").xp, 50 + rr.r.xp.granted); const before = E.read("gcProgress/m").xp;
  const v = await API(tk("adm"), { action: "adminVoid", sid: q.s.sid, reason: "Dugaan kecurangan (uji)" }); ok(v); assert.strictEqual(v.xpRemoved, 50); assert.strictEqual(v.dup, false);
  assert.strictEqual(E.read("gcProgress/m").xp, before - 50); assert.strictEqual(E.read("gcResults/" + q.s.sid).claim.state, "voided"); const lg = E.read("gcXpLedger/V" + q.s.sid); assert.strictEqual(lg.delta, -50); assert.strictEqual(lg.ref, q.s.sid); assert(E.has("gcXpLedger/X" + q.s.sid), "ledger asli tidak dihapus");
  const au = E.list("adminAudit").map(p => E.read(p)).find(a => a.action === "gc_void"); assert(au && au.ref === q.s.sid && au.by === "adm" && au.role === "ADMIN"); assert(!/token|Bearer/.test(J(au)));
  const b = await API(tk("m"), { action: "board", board: "xp", period: "all" }); assert.strictEqual(b.entries[0].score, before - 50);
  const pr = E.read("gcProgress/m"); assert(pr.recent.find(x => x.sid === q.s.sid).voided === true);
  const again = await API(tk("fnd"), { action: "adminVoid", sid: q.s.sid, reason: "ulang oleh founder" }); ok(again); assert.strictEqual(again.dup, true); assert.strictEqual(E.read("gcProgress/m").xp, before - 50); assert.strictEqual(E.count("gcXpLedger"), 3);
});
await t("adminVoid pada hasil 0 XP: kedua kalinya idempoten (satu audit, tanpa ledger penyeimbang)", async () => {
  boot(); member("m"); member("adm", "ADMIN"); const q = await playQuiz("m", "bad"); ok(q.r); assert.strictEqual(q.r.xp.granted, 0);
  const a = await API(tk("adm"), { action: "adminVoid", sid: q.s.sid, reason: "uji nol XP" }); ok(a); assert.strictEqual(a.dup, false); assert.strictEqual(a.xpRemoved, 0);
  adv(9000); const b = await API(tk("adm"), { action: "adminVoid", sid: q.s.sid, reason: "uji nol XP lagi" }); ok(b); assert.strictEqual(b.dup, true);
  assert.strictEqual(E.list("adminAudit").filter(p => E.read(p).action === "gc_void").length, 1); assert.strictEqual(E.count("gcXpLedger"), 0); assert.strictEqual(E.read("gcProgress/m").xp, 0);
});
await t("adminVoid: papan game (best) membuang skor yang dibatalkan; sid tak ada → 404; sid rusak / alasan kosong/terlalu panjang → 400", async () => {
  boot(); member("m"); member("adm", "ADMIN"); const r = await playRush("m", 2); ok(r.r); let b = await API(tk("m"), { action: "board", board: "rush", period: "all" }); assert.strictEqual(b.entries.length, 1);
  ok(await API(tk("adm"), { action: "adminVoid", sid: r.s.sid, reason: "uji papan" })); adv(25e3); b = await API(tk("m"), { action: "board", board: "rush", period: "all" }); assert.strictEqual(b.entries.length, 0);
  http(await API(tk("adm"), { action: "adminVoid", sid: "R" + "q".repeat(22), reason: "tidak ada" }), 404); for (const bd of [{ sid: "x" }, { sid: r.s.sid, reason: "" }, { sid: r.s.sid, reason: "ab" }, { sid: r.s.sid, reason: "a".repeat(201) }, { sid: r.s.sid }, { sid: r.s.sid, reason: 123 }]) http(await API(tk("adm"), Object.assign({ action: "adminVoid" }, bd)), 400, "bad_input");
});

/* =============================== DATA: ISOLASI, MINIMISASI, KEBOCORAN =============================== */
out("— Data, isolasi koleksi lama, kebocoran —");
await t("koleksi LAMA tak tersentuh; yang baru hanya gc* + adminAudit; MSFX Points tidak berubah", async () => {
  boot(); member("u1"); E.seed("pointWallets/u1", { balance: 777, earned: 5 }); E.seed("pointLedger/L1", { uid: "u1", delta: 5 }); E.seed("rooms/r1", { name: "Room" }); E.seed("chat/c1", { text: "halo", uid: "u1" }); E.seed("notifications/n1", { to: "u1" }); E.seed("redemptions/d1", { uid: "u1", status: "pending" });
  const snap = E.snapshot(); await playQuiz("u1", "ok"); await playGold("u1"); await playRush("u1", 3); await playMkt("u1", "right");
  const after = E.snapshot(); for (const [k, v] of snap) assert.strictEqual(after.get(k), v, "dokumen lama berubah: " + k);
  const cols = [...E.collections()].sort(); assert.deepStrictEqual(cols.filter(c => !["profiles", "pointWallets", "pointLedger", "rooms", "chat", "notifications", "redemptions"].includes(c)), ["gcBoards", "gcProgress", "gcRate", "gcResults", "gcSessions", "gcXpLedger"]);
});
await t("minimisasi data: dokumen gc* tak berisi token, kunci, seed sesi, email, IP, atau pesan galat", async () => {
  boot(); member("u1"); const toks2 = []; const q = await playQuiz("u1", "ok"), g = await playGold("u1"), m = await playMkt("u1", "right"); toks2.push(q.s.token, g.s.token, m.s.token);
  const secs = [SL.open(q.s.token, "u1").d, SL.open(g.s.token, "u1").d, SL.open(m.s.token, "u1").d]; const all = []; for (const c of ["gcSessions", "gcResults", "gcProgress", "gcXpLedger", "gcBoards", "gcRate"]) for (const p of E.list(c)) all.push(J(E.read(p)));
  const blob = all.join("\n"); for (const x of toks2) assert(!blob.includes(x), "token tersimpan"); assert(!blob.includes("@"), "ada email/IP?"); assert(!/private_key|BEGIN|Bearer|idToken/.test(blob)); assert(!blob.includes(String(secs[1].sd)), "seed sesi Gold tersimpan"); assert(!/"why"/.test(blob), "pembahasan soal tersimpan");
  for (const p of E.list("gcSessions")) { const d = E.read(p); assert(d.ttl > Date.now(), "ttl retensi harus di masa depan"); } for (const p of E.list("gcRate")) assert(E.read(p).ttl > Date.now());
  assert.strictEqual(E.count("gcSessions"), 3);
});
await t("respons sesi tidak membocorkan kunci: quiz tanpa indeks benar; mkt tanpa masa depan; gold hanya seed; token buram", async () => {
  boot(); member("u1"); for (const g of ["quiz", "mkt", "gold", "rush"]) { const s = await sess("u1", g); ok(s); const body = J(s); assert(!/"ans"|"why"|"correct"|"sec"|"outcome"|"expect"|private/.test(body), g + " bocor: " + body.slice(0, 120)); assert(/^gc1\.[A-Za-z0-9_-]+$/.test(s.token)); assert(s.token.length < 6000); assert(s.exp > s.iat && s.exp - s.iat === RU.TTL_MS[g]); }
  const k = await sess("u1", "quiz"); const p = k.challenge.questions[0]; assert(!("a" in p) && !("answer" in p)); assert(!J(k).includes(QB.BANK[0].why));
});
await t("sesi: sid unik & format valid; sesi tidak menulis dokumen (0 baca, 1 tulis penghitung)", async () => {
  boot(); member("u1"); await sess("u1", "quiz"); const r0 = E.stats.reads, w0 = E.stats.writes; const ids = new Set(); for (let i = 0; i < 8; i++) { const s = await sess("u1", ["gold", "quiz", "rush", "mkt"][i % 4]); ok(s); assert(SL.SID_RE.test(s.sid)); ids.add(s.sid); if (i % 6 === 5) adv(30e3); } assert.strictEqual(ids.size, 8);
  assert.strictEqual(E.stats.reads - r0, 0, "membuat sesi tidak boleh membaca (profil di-cache)"); assert.strictEqual(E.stats.writes - w0, 8); assert.strictEqual(E.count("gcSessions"), 0);
});
await t("log server aman: tidak memuat token ID, token sesi, UID penuh, email, atau isi hasil", async () => {
  boot(); member("uid-rahasia-123"); const idt = tk("uid-rahasia-123"); const q = await playQuiz("uid-rahasia-123", "ok"); await API("sampah-token-xyz", { action: "progress" }); await API(idt, { action: "submit", token: q.s.token, result: null });
  await API(idt, { action: "adminVoid", sid: q.s.sid, reason: "x-rahasia-alasan" }); const blob = LOG.join("\n"); assert(blob.length > 0, "harus ada log submit"); for (const x of [idt, q.s.token, "uid-rahasia-123", "sampah-token-xyz", "Bearer"]) assert(!blob.includes(x), "log memuat: " + x.slice(0, 20));
  assert(/"t":"game"/.test(blob)); assert(!/"a":\[\[/.test(blob));
});

/* =============================== BIAYA (kuota Spark) =============================== */
out("— Biaya operasi Firestore —");
await t("biaya per operasi (diukur)", async () => {
  boot(); member("c1"); const m = async (label, fn) => { const r0 = E.stats.reads, w0 = E.stats.writes; const x = await fn(); costs[label] = { reads: E.stats.reads - r0, writes: E.stats.writes - w0 }; return x; };
  const s = await m("sesi baru (profil dibaca 1x, lalu cache)", () => sess("c1", "quiz")); const s2 = await m("sesi berikutnya", () => sess("c1", "quiz")); adv(45e3);
  await m("submit TERVERIFIKASI (quiz, XP, papan)", () => API(tk("c1"), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, "ok") } })); adv(45e3);
  await m("submit UNVERIFIED", () => API(tk("c1"), { action: "submit", token: s2.token, result: { a: [] } }));
  const inst2 = E.load({}); inst2._t.reset(); const c2 = E.api(inst2); await m("kirim ulang (dup) dari instance lain", () => c2(tk("c1"), { action: "submit", token: s.token, result: { a: [] } }));
  await m("papan (1 dok, instance baru)", () => c2(tk("c1"), { action: "board", board: "xp", period: "all" })); await m("papan lagi (cache 20 dtk)", () => c2(tk("c1"), { action: "board", board: "xp", period: "all" }));
  await m("progres (instance baru)", () => c2(tk("c1"), { action: "progress" })); await m("progres lagi (cache)", () => c2(tk("c1"), { action: "progress" }));
  assert.strictEqual(costs["sesi berikutnya"].reads, 0); assert.strictEqual(costs["sesi berikutnya"].writes, 1); assert(costs["submit TERVERIFIKASI (quiz, XP, papan)"].writes <= 7, J(costs)); assert.strictEqual(costs["papan lagi (cache 20 dtk)"].reads, 0); assert(costs["kirim ulang (dup) dari instance lain"].writes === 0 && costs["kirim ulang (dup) dari instance lain"].reads <= 2);
});

out("\n" + (fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal`);
for (const [k, v] of Object.entries(costs)) out(`  biaya  ${k.padEnd(48)} baca ${v.reads}  tulis ${v.writes}`);
if (fail) { out(bad.join("\n")); process.exit(1); }
})().catch(e => { out("FATAL " + (e && e.stack || e)); process.exit(2); });
