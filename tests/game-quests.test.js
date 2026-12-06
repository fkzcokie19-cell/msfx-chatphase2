// Uji TAHAP 5 — misi harian, achievement, klaim hadiah XP, rekor & integrasi papan: modul murni netlify/lib/gc-quests.js + handler ASLI game.js
// terhadap Firestore REST & identitytoolkit TIRUAN (tests/helpers/gc-env.js). TIDAK menguji Security Rules, Firestore sungguhan, atau Netlify. Waktu = jam virtual.
// Jalankan: node tests/game-quests.test.js
"use strict";
const assert = require("assert");
const REAL_NOW = Date.now.bind(Date), T0 = Date.parse("2026-10-15T05:00:00Z"), P0 = REAL_NOW();   // 12:00 WIB
let off = 0; Date.now = () => T0 + (REAL_NOW() - P0) + off;
const adv = ms => { off += Math.round(ms); };
const E = require("./helpers/gc-env.js"), SIM = require("./helpers/gc-sim.js");
const QB = require("../netlify/lib/gc-quiz-bank.js"), RU = require("../netlify/lib/gc-rules.js"), QU = require("../netlify/lib/gc-quests.js"), SL = require("../netlify/lib/gc-seal.js");
const out = s => process.stdout.write(s + "\n");
const LOG = []; console.log = (...a) => LOG.push(a.join(" ")); console.error = (...a) => LOG.push("ERR " + a.join(" "));

let pass = 0, fail = 0; const bad = [];
const t = async (name, fn) => {
  E.reset(); LOG.length = 0; off = 0;
  try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e && e.message || e).split("\n")[0]); out("  GAGAL  " + name + "\n         " + String(e && e.stack || e).split("\n").slice(0, 4).join("\n         ")); }
};
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };

/* ---------- alat (sama dengan game-backend.test.js) ---------- */
const toks = new Map();
const tk = (uid, o) => { if (o) return E.token(uid, o); const c = toks.get(uid); if (c && Date.now() - c.at < 20 * 60e3) return c.t; const t = E.token(uid); toks.set(uid, { t, at: Date.now() }); return t; };
let mod, call;
const boot = env => { toks.clear(); mod = E.load(Object.assign({ GC_OFFICIAL: null, GC_DEADLINE_MS: null, GC_SESSION_SECRET: null }, env || {})); mod._t.reset(); call = E.api(mod); return mod; };
const member = (uid, role = "MEMBER", name) => { E.prof(uid, role, name || "Nama-" + uid); return uid; };
const J = o => JSON.stringify(o);
const API = (tok, body, o) => call(tok, body, o);
const ok = (r, msg) => assert.strictEqual(r.ok, true, (msg || "") + " " + J({ code: r.code, error: r.error, http: r.http }));
const http = (r, n, code) => { assert.strictEqual(r.http, n, "HTTP " + r.http + " body " + J({ ok: r.ok, code: r.code, error: r.error })); if (code) assert.strictEqual(r.code, code); };
const sess = async (uid, game) => { adv(8500); return API(tk(uid), { action: "session", game }); };
async function playGold(uid, ctrl) { const s = await sess(uid, "gold"); ok(s); const run = SIM.goldRun(s.challenge.seed, ctrl || SIM.goldBot); adv(run.n * 1000 / 60 + 600); const r = await API(tk(uid), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: run.c } }); return { s, run, r }; }
async function playGoldTampered(uid) { const s = await sess(uid, "gold"); ok(s); const run = SIM.goldRun(s.challenge.seed, SIM.goldBot); adv(run.n * 1000 / 60 + 600); const r = await API(tk(uid), { action: "submit", token: s.token, result: { n: run.n, log: run.log, c: Object.assign({}, run.c, { score: run.c.score + 5000 }) } }); return { s, run, r }; }
async function playRush(uid, seedRnd) { const s = await sess(uid, "rush"); ok(s); const run = SIM.rushRun(s.challenge.seed, SIM.humanPolicy(mulberry(seedRnd || 5))); adv(run.end + 400); const r = await API(tk(uid), { action: "submit", token: s.token, result: { ev: run.ev, end: run.end, c: run.c } }); return { s, run, r }; }
const quizAns = (pub, how) => pub.questions.map(q => { const b = QB.byId(q.id), i = q.opts.indexOf(b.o[0]); return [how === "bad" ? (i + 1) % 4 : i, 4000]; });
async function playQuiz(uid, how) { const s = await sess(uid, "quiz"); ok(s); adv(45e3); const r = await API(tk(uid), { action: "submit", token: s.token, result: { a: quizAns(s.challenge, how || "ok") } }); return { s, r }; }
async function playMkt(uid, pick) {
  const s = await sess(uid, "mkt"); ok(s); const tr = SL.open(s.token, uid).d, M = require("../netlify/lib/gc-shared/market-logic.js");
  const all = M.genCandles({ start: tr.st, seed: tr.sd, segs: tr.sg.map(([n, to, vol]) => ({ n, to, vol })) }), lab = M.outcomeOf({ visible: all.slice(0, 40), future: all.slice(40, 50) }).label;
  adv(6000); const choice = pick === "right" ? lab : pick === "wrong" ? ["NAIK", "DATAR", "TURUN"].find(x => x !== lab) : pick;
  const r = await API(tk(uid), { action: "submit", token: s.token, result: { choice } }); return { s, r, lab };
}
const prog = async uid => { const r = await API(tk(uid), { action: "progress" }); ok(r); return r.progress; };
const claim = (uid, kind, id, o) => API(tk(uid), { action: "claim", kind, id }, o);
const mis = (p, id) => p.missions.find(x => x.id === id), ach = (p, id) => p.achievements.find(x => x.id === id);
const DAY = "20261015";

(async () => {
/* =============================== MODUL MURNI =============================== */
out("— Definisi & fungsi murni (gc-quests.js) —");
await t("definisi: id unik, target/xp bilangan bulat > 0, hanya karakter aman, tiap game punya misi, hadiah kecil terhadap batas harian", async () => {
  const ids = [...QU.MISSIONS.map(m => m.id), ...QU.ACHIEVEMENTS.map(a => a.id)]; assert.strictEqual(new Set(ids).size, ids.length);
  for (const d of [...QU.MISSIONS, ...QU.ACHIEVEMENTS]) { assert(/^[a-z_]{1,32}$/.test(d.id)); assert(Number.isInteger(d.target) && d.target > 0 && Number.isInteger(d.xp) && d.xp > 0, d.id); assert(d.name && d.desc); }
  assert.deepStrictEqual(QU.MISSIONS.map(m => m.game).sort(), [...RU.GAMES].sort(), "tiap game punya satu misi harian");
  assert(QU.MISSIONS.reduce((a, m) => a + m.xp, 0) <= RU.DAILY.xpCap, "total hadiah misi per hari tidak melebihi batas XP harian");
});
await t("contrib: hanya dari hasil server; nilai ganjil/NaN/negatif tidak menambah; ambang Rush & Speedster tepat", async () => {
  assert.deepStrictEqual(QU.contrib("gold", 500, { won: true }), { day: { g: 1 }, life: { p: 1, gw: 1 } });
  assert.deepStrictEqual(QU.contrib("gold", 0, { won: false }), { day: { g: 1 }, life: { p: 1 } });
  assert.deepStrictEqual(QU.contrib("gold", 10, { won: "true" }), { day: { g: 1 }, life: { p: 1 } }, "won harus boolean true");
  assert.deepStrictEqual(QU.contrib("quiz", 100, { n: 10, ok: 10 }), { day: { q: 10 }, life: { p: 1, qok: 10, qp: 1 } });
  assert.deepStrictEqual(QU.contrib("quiz", 0, { n: 10, ok: 0 }), { day: {}, life: { p: 1 } }, "semua salah = tidak ada kemajuan kuis, bukan 'sempurna'");
  assert.deepStrictEqual(QU.contrib("quiz", 0, { n: 0, ok: 0 }), { day: {}, life: { p: 1 } }, "n=0 bukan sempurna");
  assert.deepStrictEqual(QU.contrib("quiz", 5, { n: 10, ok: 7 }), { day: { q: 7 }, life: { p: 1, qok: 7 } });
  assert.deepStrictEqual(QU.contrib("rush", 99, { hits: 20, avg: 300 }).day, {}); assert.deepStrictEqual(QU.contrib("rush", 100, { hits: 20, avg: 300 }).day, { r: 1 });
  assert.strictEqual(QU.contrib("rush", 100, { hits: 8, avg: 499 }).life.rf, 1); assert.strictEqual(QU.contrib("rush", 100, { hits: 8, avg: 500 }).life.rf, undefined); assert.strictEqual(QU.contrib("rush", 100, { hits: 7, avg: 200 }).life.rf, undefined); assert.strictEqual(QU.contrib("rush", 100, { hits: 20, avg: 0 }).life.rf, undefined, "avg 0 (tanpa data) bukan reaksi cepat");
  assert.deepStrictEqual(QU.contrib("mkt", 20, { timeout: false }).day, { m: 1 }); assert.deepStrictEqual(QU.contrib("mkt", 0, { timeout: true }).day, {}); assert.deepStrictEqual(QU.contrib("mkt", 0, {}).day, {}, "tanpa data timeout = tidak dihitung");
  for (const bad of [NaN, -5, Infinity, "9", null, undefined]) { const c = QU.contrib("quiz", bad, { n: 10, ok: bad }); assert.deepStrictEqual(c.day, {}); }
  assert.deepStrictEqual(QU.contrib("poker", 1, {}), { day: {}, life: { p: 1 } });
});
await t("addTo: tidak pernah di bawah 0, field lain dipertahankan, tidak mengubah objek asal; pengurangan = kebalikan penambahan", async () => {
  const b = { k: "20261015", g: 1, cl: { d_gold: 5 } }, a = QU.addTo(b, { g: 2, q: 3 }, 1); assert.deepStrictEqual(a, { k: "20261015", g: 3, q: 3, cl: { d_gold: 5 } }); assert.strictEqual(b.g, 1);
  assert.deepStrictEqual(QU.addTo(a, { g: 2, q: 3 }, -1), { k: "20261015", g: 1, q: 0, cl: { d_gold: 5 } }); assert.strictEqual(QU.addTo({ g: 1 }, { g: 5 }, -1).g, 0); assert.deepStrictEqual(QU.addTo(undefined, { p: 1 }, 1), { p: 1 });
});
await t("missionsView: hari lain dianggap kosong; nilai dibatasi target; 'done' tidak bisa dipalsukan lewat field lain", async () => {
  const now = T0, p = { dm: { k: DAY, g: 5, q: 2, cl: {} } };
  const v = QU.missionsView(p, now); assert.strictEqual(mis({ missions: v }, "d_gold").value, 1); assert.strictEqual(mis({ missions: v }, "d_gold").done, true); assert.strictEqual(mis({ missions: v }, "d_quiz").value, 2); assert.strictEqual(mis({ missions: v }, "d_quiz").done, false);
  const old = QU.missionsView({ dm: { k: "20261014", g: 5, cl: { d_gold: 1 } } }, now); assert(old.every(m => m.value === 0 && !m.done && !m.claimed), "kemarin tidak berlaku hari ini");
  assert(QU.missionsView({}, now).every(m => !m.done) && QU.missionsView(undefined, now).length === QU.MISSIONS.length);
  assert(!("key" in v[0]), "tidak membocorkan nama penghitung internal");
});
await t("achievementsView: first_play & all_rounder diturunkan dari rekor lama (tot) juga; klaim membuat 'done' stabil", async () => {
  const p = { tot: { gold: { n: 2 }, quiz: { n: 1 }, rush: { n: 0 } } }, v = QU.achievementsView(p); assert.strictEqual(ach({ achievements: v }, "first_play").done, true); assert.strictEqual(ach({ achievements: v }, "all_rounder").value, 2); assert.strictEqual(ach({ achievements: v }, "all_rounder").done, false);
  const c = QU.achievementsView({ c: { qok: 12 }, acl: { gold_champ: 1 } }); assert.strictEqual(ach({ achievements: c }, "quiz_master").value, 10, "nilai dibatasi target"); assert.strictEqual(ach({ achievements: c }, "gold_champ").done, true); assert.strictEqual(ach({ achievements: c }, "gold_champ").claimed, true);
});
await t("stateOf: id/kind tak dikenal -> null (termasuk nama prototipe & path)", async () => {
  for (const [k, i] of [["mission", "d_x"], ["achievement", "d_gold"], ["mission", "first_play"], ["xx", "d_gold"], ["mission", "__proto__"], ["mission", "constructor"], ["mission", "../d_gold"], ["mission", 5], ["mission", null], [undefined, undefined], ["bonus", "first_play"], ["bonus", "d_gold"], ["Mission", "d_gold"]]) assert.strictEqual(QU.stateOf(k, i, {}, T0), null, k + ":" + i);
  assert.strictEqual(QU.stateOf("mission", "d_gold", {}, T0).done, false);
});
await t("ledgerId: misi per hari, achievement sekali seumur akun; tidak bentrok dengan X<sid>/V<sid>", async () => {
  assert.strictEqual(QU.ledgerId("mission", "u1", "d_gold", DAY), "M20261015_u1_d_gold"); assert.strictEqual(QU.ledgerId("achievement", "u1", "first_play", DAY), "A_u1_first_play"); assert.notStrictEqual(QU.ledgerId("mission", "u1", "d_gold", "20261016"), QU.ledgerId("mission", "u1", "d_gold", DAY));
  assert(!/^[XV]/.test(QU.ledgerId("mission", "u1", "d_gold", DAY)) && !/^[XV]/.test(QU.ledgerId("achievement", "u1", "first_play", DAY)));
});
await t("nextReset: 00:00 WIB berikutnya; tepat di tengah malam -> 24 jam lagi", async () => {
  assert.strictEqual(new Date(QU.nextReset(T0)).toISOString(), "2026-10-15T17:00:00.000Z");        // 00:00 WIB 16 Okt
  assert.strictEqual(new Date(QU.nextReset(Date.parse("2026-10-15T16:59:59Z"))).toISOString(), "2026-10-15T17:00:00.000Z");
  assert.strictEqual(new Date(QU.nextReset(Date.parse("2026-10-15T17:00:00Z"))).toISOString(), "2026-10-16T17:00:00.000Z");
});

/* =============================== ALUR TERHUBUNG =============================== */
out("— Misi & achievement dari hasil terverifikasi —");
await t("member baru: progres kosong, semua misi/achievement 0, tidak ada yang bisa diklaim; bentuk respons tidak membocorkan field internal", async () => {
  boot(); member("n1"); const p = await prog("n1"); assert.strictEqual(p.xp, 0); assert.strictEqual(p.missions.length, QU.MISSIONS.length); assert.strictEqual(p.achievements.length, QU.ACHIEVEMENTS.length);
  assert(p.missions.every(m => m.value === 0 && !m.done && !m.claimed) && p.achievements.every(a => a.value === 0 && !a.done && !a.claimed));
  assert.strictEqual(new Date(p.missionsResetAt).toISOString(), "2026-10-15T17:00:00.000Z"); assert.deepStrictEqual(p.games, {}); assert.strictEqual(p.today.bonus, 0);
  assert(!/"bs"|"dm"|"acl"|"key"|"uid"/.test(J(p)), "bocor: " + J(p).slice(0, 300));
});
await t("Market benar -> misi d_mkt selesai (respons submit memuat 'quests'); klaim +15 XP SEKALI; ledger, profil, papan XP konsisten; MSFX Points tak berubah", async () => {
  boot(); member("m1", "MEMBER", "Mira"); E.seed("pointWallets/m1", { balance: 77 }); E.seed("pointLedger/p1", { uid: "m1", delta: 77 });
  const { s, r } = await playMkt("m1", "right"); ok(r); assert.strictEqual(r.status, "verified"); assert.deepStrictEqual(r.quests.missions.map(x => x.id), ["d_mkt"]); assert.deepStrictEqual(r.quests.achievements.map(x => x.id), ["first_play"]);
  let p = await prog("m1"); assert.strictEqual(mis(p, "d_mkt").done, true); assert.strictEqual(mis(p, "d_mkt").claimed, false); assert.strictEqual(p.xp, 20);
  const c = await claim("m1", "mission", "d_mkt"); ok(c); assert.strictEqual(c.dup, false); assert.strictEqual(c.claim.xp, 15); assert.strictEqual(c.xp.total, 35); assert.strictEqual(c.xp.level, 1);
  p = await prog("m1"); assert.strictEqual(p.xp, 35); assert.strictEqual(mis(p, "d_mkt").claimed, true); assert.strictEqual(p.today.xp, 20, "XP permainan harian tidak berubah"); assert.strictEqual(p.today.bonus, 15);
  const lg = E.read("gcXpLedger/M" + DAY + "_m1_d_mkt"); assert.deepStrictEqual([lg.uid, lg.delta, lg.src, lg.ref, lg.balance], ["m1", 15, "mission:d_mkt", DAY, 35]);
  const pr = E.read("gcProgress/m1"); assert.strictEqual(pr.xp, 35); assert.strictEqual(pr.lvl, 1); assert(Number.isInteger(pr.dm.cl.d_mkt) && pr.dm.cl.d_mkt > 0, "waktu klaim tercatat"); assert.strictEqual(pr.dm.k, DAY);
  for (const per of ["day", "week", "all"]) { const b = await API(tk("m1"), { action: "board", board: "xp", period: per }); ok(b); assert.strictEqual(b.entries[0].score, 35, per); assert.strictEqual(b.entries[0].name, "Mira"); assert.strictEqual(b.me.rank, 1); }
  assert.strictEqual(E.read("pointWallets/m1").balance, 77); assert.strictEqual(E.count("pointLedger"), 1); assert.strictEqual(E.count("pointWallets"), 1);
  const cols = E.collections(); for (const c2 of cols) assert(/^(profiles|pointWallets|pointLedger|gc[A-Z][A-Za-z]*)$/.test(c2), "koleksi tak terduga: " + c2);
  assert(!cols.has("gcClaims") && !cols.has("gcMissions") && !cols.has("gcAchievements"), "tidak ada koleksi baru");
});
await t("klaim ULANG (berurutan, 5x) -> dup:true, XP/ledger/papan tidak bertambah, tanpa tulis ke Firestore", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); ok(await claim("m1", "mission", "d_mkt")); const w0 = E.stats.writes, xp0 = E.read("gcProgress/m1").xp, ledgers = E.count("gcXpLedger");
  for (let i = 0; i < 5; i++) { adv(1000); const c = await claim("m1", "mission", "d_mkt"); ok(c); assert.strictEqual(c.dup, true); assert.strictEqual(c.claim.xp, 15); assert.strictEqual(c.xp.total, xp0); }
  assert.strictEqual(E.stats.writes, w0, "klaim ulang tidak boleh menulis"); assert.strictEqual(E.read("gcProgress/m1").xp, xp0); assert.strictEqual(E.count("gcXpLedger"), ledgers);
});
await t("klaim ULANG dari instance LAIN (respons hilang -> klien kirim ulang ke instance berbeda) -> tetap sekali", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); ok(await claim("m1", "mission", "d_mkt")); const xp0 = E.read("gcProgress/m1").xp;
  const m2 = E.load({}); m2._t.reset(); const c2 = E.api(m2); const c = await c2(tk("m1"), { action: "claim", kind: "mission", id: "d_mkt" }); assert.strictEqual(c.ok, true); assert.strictEqual(c.dup, true); assert.strictEqual(E.read("gcProgress/m1").xp, xp0);
});
await t("pertahanan berlapis: penanda 'sudah diklaim' hilang -> ledger tetap mencegah XP ganda (misi & achievement)", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); ok(await claim("m1", "mission", "d_mkt")); ok(await claim("m1", "achievement", "first_play"));
  const pr = E.read("gcProgress/m1"), x0 = pr.xp; delete pr.dm.cl; delete pr.acl; E.seed("gcProgress/m1", pr); adv(11e3);   // simulasi penanda hilang (mis. dokumen progres ditimpa)
  const p = await prog("m1"); assert.strictEqual(mis(p, "d_mkt").claimed, false, "penanda memang hilang");
  const c1 = await claim("m1", "mission", "d_mkt"), c2 = await claim("m1", "achievement", "first_play"); ok(c1); ok(c2); assert.strictEqual(c1.dup, true); assert.strictEqual(c2.dup, true); assert.strictEqual(E.read("gcProgress/m1").xp, x0, "tidak ada XP ganda");
});
await t("pertahanan berlapis: ledger hilang -> penanda di progres tetap mencegah XP ganda", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); ok(await claim("m1", "mission", "d_mkt")); ok(await claim("m1", "achievement", "first_play"));
  const x0 = E.read("gcProgress/m1").xp; E.DB.delete(E.ROOT + "/gcXpLedger/M" + DAY + "_m1_d_mkt"); E.DB.delete(E.ROOT + "/gcXpLedger/A_m1_first_play"); adv(11e3);
  const c1 = await claim("m1", "mission", "d_mkt"), c2 = await claim("m1", "achievement", "first_play"); ok(c1); ok(c2); assert.strictEqual(c1.dup, true); assert.strictEqual(c2.dup, true); assert.strictEqual(E.read("gcProgress/m1").xp, x0);
});
await t("penulisan ledger klaim bersifat CREATE-ONLY (precondition exists:false) dan sekali commit atomik berisi progres+ledger+papan", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); const cap = []; const f0 = global.fetch;
  global.fetch = async (url, o) => { if (String(url).endsWith(":commit") && o && o.body) cap.push(JSON.parse(o.body)); return f0(url, o); };
  try { ok(await claim("m1", "mission", "d_mkt")); } finally { global.fetch = f0; }
  assert.strictEqual(cap.length, 1, "satu commit saja"); const w = cap[0].writes; assert(cap[0].transaction, "dalam transaksi"); const names = w.map(x => (x.update ? x.update.name : x.delete).split("/documents/")[1]).sort();
  assert.deepStrictEqual(names, ["gcBoards/xp", "gcProgress/m1", "gcXpLedger/M" + DAY + "_m1_d_mkt"]); const lw = w.find(x => x.update.name.includes("gcXpLedger")); assert.deepStrictEqual(lw.currentDocument, { exists: false });
  assert(!names.some(n => /^(pointWallets|pointLedger|redemptions|profiles)\//.test(n)), "tidak menyentuh MSFX Points / profil");
});
await t("claimReward langsung (lapisan store) menolak kind/id tak dikenal tanpa menulis", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); const ST = require("../netlify/lib/gc-store.js"), w0 = E.stats.writes;
  for (const [kind, id] of [["bonus", "first_play"], ["bonus", "d_mkt"], ["mission", "first_play"], ["achievement", "zzz"], [undefined, undefined]]) { let e = null; try { await ST.claimReward({ uid: "m1", name: "X", kind, id, now: Date.now() }); } catch (x) { e = x; } assert(e && e.c === 400 && e.code === "bad_input", kind + ":" + id); }
  assert.strictEqual(E.stats.writes, w0);
});
await t("klaim BERSAMAAN (6 permintaan paralel, satu instance) -> tepat 1 yang memberi XP, lainnya dup", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); const xp0 = E.read("gcProgress/m1").xp, tok = tk("m1");
  const rs = await Promise.all(Array.from({ length: 6 }, () => API(tok, { action: "claim", kind: "mission", id: "d_mkt" })));
  rs.forEach(r => ok(r)); assert.strictEqual(rs.filter(r => !r.dup).length, 1, J(rs.map(r => r.dup))); assert.strictEqual(E.read("gcProgress/m1").xp, xp0 + 15); assert.strictEqual(E.count("gcXpLedger"), 2);   // 1 hasil game + 1 klaim
});
await t("klaim BERSAMAAN lintas instance (dua handler) -> tepat 1 yang memberi XP", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); const xp0 = E.read("gcProgress/m1").xp, tok = tk("m1"), m2 = E.load({}); m2._t.reset(); const c2 = E.api(m2);
  // E.load memuat ulang modul: gunakan pasangan (mod lama dengan call lama) dan (m2 dengan c2) berbarengan
  const rs = await Promise.all([API(tok, { action: "claim", kind: "mission", id: "d_mkt" }), c2(tok, { action: "claim", kind: "mission", id: "d_mkt" }), API(tok, { action: "claim", kind: "mission", id: "d_mkt" }), c2(tok, { action: "claim", kind: "mission", id: "d_mkt" })]);
  rs.forEach(r => ok(r)); assert.strictEqual(rs.filter(r => !r.dup).length, 1); assert.strictEqual(E.read("gcProgress/m1").xp, xp0 + 15);
});
await t("balapan tingkat Firestore: ABORTED berulang tetap berakhir benar (satu klaim)", async () => {
  boot(); member("m1"); await playMkt("m1", "right"); const xp0 = E.read("gcProgress/m1").xp; E.fault.abortNext = 2;
  const c = await claim("m1", "mission", "d_mkt"); ok(c); assert.strictEqual(c.dup, false); assert.strictEqual(E.read("gcProgress/m1").xp, xp0 + 15); assert.strictEqual(E.count("gcXpLedger"), 2);
});
await t("klaim sebelum syarat terpenuhi -> 409 not_ready, tanpa tulis apa pun (tidak ada ledger/XP)", async () => {
  boot(); member("n1"); const w0 = E.stats.writes;
  for (const id of ["d_gold", "d_quiz", "d_rush", "d_mkt"]) http(await claim("n1", "mission", id), 409, "not_ready");
  for (const a of QU.ACHIEVEMENTS) http(await claim("n1", "achievement", a.id), 409, "not_ready");
  assert.strictEqual(E.stats.writes, w0); assert.strictEqual(E.count("gcXpLedger"), 0); assert.strictEqual(E.has("gcProgress/n1"), false);
});
await t("progres sebagian (Kuis 2 dari 3 benar... via Market timeout) tidak cukup: Market TIMEOUT tidak menyelesaikan misi", async () => {
  boot(); member("m2"); const { r } = await playMkt("m2", null); ok(r); assert.strictEqual(r.status, "verified"); assert.strictEqual(r.xp.granted, 0); assert.deepStrictEqual(r.quests.missions, []);
  const p = await prog("m2"); assert.strictEqual(mis(p, "d_mkt").value, 0); http(await claim("m2", "mission", "d_mkt"), 409, "not_ready"); assert.strictEqual(ach(p, "first_play").done, true, "bermain resmi tetap dihitung untuk First Play");
});
await t("Market SALAH tetap 'keputusan resmi' -> misi selesai (syaratnya mengambil keputusan, bukan menang)", async () => {
  boot(); member("m3"); const { r } = await playMkt("m3", "wrong"); ok(r); assert.deepStrictEqual(r.quests.missions.map(x => x.id), ["d_mkt"]); ok(await claim("m3", "mission", "d_mkt"));
});
await t("Gold: satu hasil terverifikasi -> d_gold selesai; menang menambah gold_champ; klaim sekali", async () => {
  boot(); member("g1"); const { r } = await playGold("g1"); ok(r); assert.strictEqual(r.status, "verified"); assert(r.quests.missions.some(x => x.id === "d_gold"));
  const p = await prog("g1"); assert.strictEqual(mis(p, "d_gold").done, true); assert.strictEqual(ach(p, "gold_champ").value, r.stats.won ? 1 : 0);
  const c = await claim("g1", "mission", "d_gold"); ok(c); assert.strictEqual(c.claim.xp, 20); assert.strictEqual(c.dup, false); assert.strictEqual((await claim("g1", "mission", "d_gold")).dup, true);
});
await t("Rush: misi 'skor 100' hanya bila skor server >= 100; Speedster mengikuti rata-rata reaksi server", async () => {
  boot(); member("r1"); const { r } = await playRush("r1", 9); ok(r); assert.strictEqual(r.status, "verified"); const p = await prog("r1");
  assert.strictEqual(mis(p, "d_rush").done, r.score >= 100); assert.strictEqual(ach(p, "speedster").value, r.stats.hits >= 8 && r.stats.avg > 0 && r.stats.avg < 500 ? 1 : 0);
  if (!mis(p, "d_rush").done) http(await claim("r1", "mission", "d_rush"), 409, "not_ready"); else ok(await claim("r1", "mission", "d_rush"));
});
await t("Kuis sempurna -> d_quiz, quiz_master, perfect_quiz, first_play selesai; klaim semuanya = XP tepat, masing-masing sekali; level naik karena XP total", async () => {
  boot(); member("q1"); const { r } = await playQuiz("q1", "ok"); ok(r); assert.strictEqual(r.xp.granted, 50);
  assert.deepStrictEqual(r.quests.missions.map(x => x.id), ["d_quiz"]); assert.deepStrictEqual(r.quests.achievements.map(x => x.id).sort(), ["first_play", "perfect_quiz", "quiz_master"]);
  let want = 50; for (const [k, id, xp] of [["mission", "d_quiz", 30], ["achievement", "first_play", 20], ["achievement", "quiz_master", 50], ["achievement", "perfect_quiz", 40]]) { const c = await claim("q1", k, id); ok(c, id); assert.strictEqual(c.claim.xp, xp); want += xp; assert.strictEqual(c.xp.total, want); }
  assert.strictEqual(want, 190); assert.strictEqual((await prog("q1")).xp, 190);
  for (const [k, id] of [["mission", "d_quiz"], ["achievement", "first_play"], ["achievement", "quiz_master"], ["achievement", "perfect_quiz"]]) { const c = await claim("q1", k, id); assert.strictEqual(c.dup, true, id); }
  assert.strictEqual((await prog("q1")).xp, 190); assert.strictEqual(E.count("gcXpLedger"), 5);
});
await t("Kuis semua salah: verified tapi TIDAK ada kemajuan kuis (d_quiz/quiz_master/perfect_quiz 0); first_play tetap tercatat", async () => {
  boot(); member("q2"); const { r } = await playQuiz("q2", "bad"); ok(r); assert.strictEqual(r.status, "verified"); assert.deepStrictEqual(r.quests.missions, []); assert.deepStrictEqual(r.quests.achievements.map(x => x.id), ["first_play"]);
  const p = await prog("q2"); assert.strictEqual(mis(p, "d_quiz").value, 0); assert.strictEqual(ach(p, "quiz_master").value, 0); assert.strictEqual(ach(p, "perfect_quiz").value, 0);
});
await t("All-Rounder: butuh keempat game resmi; klaim 60 XP sekali; hasil lama tidak diulang saat main lagi", async () => {
  boot(); member("a1"); await playGold("a1"); await playQuiz("a1", "ok"); let p = await prog("a1"); assert.strictEqual(ach(p, "all_rounder").value, 2); http(await claim("a1", "achievement", "all_rounder"), 409, "not_ready");
  await playRush("a1", 3); await playMkt("a1", "right"); p = await prog("a1"); assert.strictEqual(ach(p, "all_rounder").done, true); const x0 = p.xp, c = await claim("a1", "achievement", "all_rounder"); ok(c); assert.strictEqual(c.claim.xp, 60); assert.strictEqual((await prog("a1")).xp, x0 + 60);
  await playMkt("a1", "right"); const c2 = await claim("a1", "achievement", "all_rounder"); assert.strictEqual(c2.dup, true);
});
await t("pergantian hari WIB: misi di-reset; misi kemarin tak bisa diklaim; hari baru bisa klaim lagi (ledger terpisah); achievement TIDAK bisa diklaim lagi", async () => {
  boot(); member("d1"); await playMkt("d1", "right"); ok(await claim("d1", "achievement", "first_play")); let p = await prog("d1"); assert.strictEqual(mis(p, "d_mkt").done, true);
  adv(24 * 3600e3); p = await prog("d1"); assert(p.missions.every(m => !m.done && !m.claimed && m.value === 0), "misi direset"); http(await claim("d1", "mission", "d_mkt"), 409, "not_ready");
  await playMkt("d1", "right"); p = await prog("d1"); assert.strictEqual(mis(p, "d_mkt").done, true); ok(await claim("d1", "mission", "d_mkt"));
  assert(E.has("gcXpLedger/M20261016_d1_d_mkt") && !E.has("gcXpLedger/M20261015_d1_d_mkt")); assert.strictEqual((await claim("d1", "achievement", "first_play")).dup, true);
});
await t("misi yang selesai tapi belum diklaim saat tengah malam: klaim ditolak (kedaluwarsa), tanpa XP", async () => {
  boot(); member("d2"); await playMkt("d2", "right"); adv(12 * 3600e3 + 1000); const xp0 = (await prog("d2")).xp; http(await claim("d2", "mission", "d_mkt"), 409, "not_ready"); assert.strictEqual((await prog("d2")).xp, xp0);
});

/* =============================== HASIL TIDAK TERVERIFIKASI =============================== */
out("— Hasil gagal verifikasi tidak memberi apa pun —");
await t("Gold dimanipulasi (klaim skor +5000) -> unverified: 0 XP, 0 kemajuan misi/achievement, tidak masuk papan, klaim ditolak, dokumen progres TIDAK dibuat", async () => {
  boot(); member("c1"); const { r } = await playGoldTampered("c1"); ok(r); assert.strictEqual(r.status, "unverified"); assert.strictEqual(r.xp.granted, 0); assert.strictEqual(r.quests, undefined);
  assert.strictEqual(E.has("gcProgress/c1"), false); assert.strictEqual(E.count("gcResults"), 0); assert.strictEqual(E.count("gcXpLedger"), 0); assert.strictEqual(E.has("gcBoards/gold"), false); assert.strictEqual(E.has("gcBoards/xp"), false);
  const p = await prog("c1"); assert.strictEqual(p.xp, 0); assert(p.missions.every(m => m.value === 0 && !m.done) && p.achievements.every(a => a.value === 0 && !a.done), "tidak ada kemajuan");
  http(await claim("c1", "mission", "d_gold"), 409, "not_ready"); http(await claim("c1", "achievement", "first_play"), 409, "not_ready");
  const h = await API(tk("c1"), { action: "results" }); ok(h); assert.deepStrictEqual(h.results, []);
  for (const per of ["day", "week", "all"]) for (const b of ["xp", "gold"]) { const bd = await API(tk("c1"), { action: "board", board: b, period: per }); ok(bd); assert.strictEqual(bd.entries.length, 0); }
});
await t("hasil unverified SETELAH ada kemajuan sah: kemajuan sah tidak berubah (tidak naik, tidak turun)", async () => {
  boot(); member("c2"); await playMkt("c2", "right"); const before = J(E.read("gcProgress/c2")); const bx = await prog("c2"); await playGoldTampered("c2");
  assert.strictEqual(J(E.read("gcProgress/c2")), before, "dokumen progres tidak boleh tersentuh oleh hasil unverified"); const after = await prog("c2"); assert.deepStrictEqual(after.missions, bx.missions); assert.deepStrictEqual(after.achievements, bx.achievements); assert.strictEqual(after.xp, bx.xp);
});
await t("sesi kedaluwarsa / token palsu / sesi milik orang lain -> tidak ada kemajuan", async () => {
  boot(); member("e1"); member("e2"); const s = await sess("e1", "mkt"); adv(11 * 60e3); const r = await API(tk("e1"), { action: "submit", token: s.token, result: { choice: "NAIK" } }); assert.notStrictEqual(r.http, 200); assert.strictEqual(E.has("gcProgress/e1"), false);
  const s2 = await sess("e1", "mkt"); adv(6000); const r2 = await API(tk("e2"), { action: "submit", token: s2.token, result: { choice: "NAIK" } }); assert.strictEqual(r2.http, 404); assert.strictEqual(E.has("gcProgress/e2"), false); assert.strictEqual(E.has("gcProgress/e1"), false);
});

/* =============================== AUTENTIKASI KLAIM =============================== */
out("— Autentikasi & masukan klaim —");
await t("klaim tanpa token -> 401; token kedaluwarsa -> 401; anonim -> 401; UID palsu di body -> 403; akun tak aktif -> 403", async () => {
  boot(); member("u1"); await playMkt("u1", "right");
  http(await API(null, { action: "claim", kind: "mission", id: "d_mkt" }), 401, "no_token");
  http(await API(E.token("u1", { exp: Math.floor(Date.now() / 1000) - 3600 }), { action: "claim", kind: "mission", id: "d_mkt" }), 401, "token_expired");
  http(await API(E.token("u1", { anon: true }), { action: "claim", kind: "mission", id: "d_mkt" }), 401, "anonymous");
  http(await API(tk("u1"), { action: "claim", kind: "mission", id: "d_mkt", uid: "orang-lain" }), 403, "uid_mismatch");
  E.prof("pend", "MEMBER", "X", "pending"); http(await API(tk("pend"), { action: "claim", kind: "mission", id: "d_mkt" }), 403, "not_active");
  assert.strictEqual(E.count("gcXpLedger"), 1, "hanya ledger hasil game; tidak ada klaim yang lolos"); assert.strictEqual((await prog("u1")).xp, 20);
});
await t("masukan klaim jahat: kind/id aneh, tipe salah, path traversal, prototipe -> 400 dan tanpa tulis", async () => {
  boot(); member("u1"); await playMkt("u1", "right"); const w0 = E.stats.writes;
  for (const [kind, id] of [["mission", "d_x"], ["achievement", "d_mkt"], ["mission", "first_play"], ["bonus", "d_mkt"], ["mission", "../gcProgress/u1"], ["mission", "d_mkt/../x"], ["mission", "__proto__"], ["mission", "D_MKT"], ["mission", "d_mkt "], ["mission", ""], ["mission", "a".repeat(40)], ["mission", 5], ["mission", { $ne: 1 }], ["mission", ["d_mkt"]], [{ x: 1 }, "d_mkt"], [["mission"], "d_mkt"], [null, null], [undefined, undefined], ["__proto__", "d_mkt"]]) {
    adv(6000); const r = await API(tk("u1"), { action: "claim", kind, id }); http(r, 400, "bad_input");
  }
  assert.strictEqual(E.stats.writes, w0); assert.strictEqual((await prog("u1")).xp, 20);
});
await t("batas laju klaim: > 12/menit -> 429 rate_limited (hanya membatasi kecepatan, tak menggandakan hadiah)", async () => {
  boot(); member("u1"); await playMkt("u1", "right"); let n429 = 0; for (let i = 0; i < 16; i++) { const r = await claim("u1", "mission", "d_mkt"); if (r.http === 429) { n429++; assert.strictEqual(r.code, "rate_limited"); } }
  assert(n429 >= 3, "n429=" + n429); assert.strictEqual(E.read("gcProgress/u1").xp, 35);
});
await t("kegagalan Firestore saat klaim (kuota 429 / commit gagal) -> 503, tidak ada tulis sebagian; ulang berhasil SEKALI", async () => {
  boot(); member("f1"); await playMkt("f1", "right"); const xp0 = E.read("gcProgress/f1").xp, l0 = E.count("gcXpLedger");
  E.fault.quota = true; const e1 = await claim("f1", "mission", "d_mkt"); http(e1, 503); E.fault.quota = false; assert.strictEqual(E.read("gcProgress/f1").xp, xp0); assert.strictEqual(E.count("gcXpLedger"), l0);
  E.fault.failCommit = 1; const e2 = await claim("f1", "mission", "d_mkt"); http(e2, 503); assert.strictEqual(E.read("gcProgress/f1").xp, xp0); assert.strictEqual(E.count("gcXpLedger"), l0);
  for (const e of [e1, e2]) assert(!/firestore|googleapis|msfx-community|RESOURCE_EXHAUSTED|at \w+ \(/i.test(e.raw), "bocor: " + e.raw);
  const c = await claim("f1", "mission", "d_mkt"); ok(c); assert.strictEqual(c.dup, false); assert.strictEqual(E.read("gcProgress/f1").xp, xp0 + 15); assert.strictEqual(E.count("gcXpLedger"), l0 + 1);
});

/* =============================== PRIVASI / KEBOCORAN =============================== */
out("— Tidak ada kebocoran data antar member —");
await t("kemajuan & klaim milik A tidak terlihat/terpengaruh B; papan tanpa UID; hasil milik A tidak bisa dibaca B", async () => {
  boot(); member("alice", "MEMBER", "Alice"); member("bob", "MEMBER", "Bob"); const { s, r } = await playMkt("alice", "right"); ok(r); ok(await claim("alice", "mission", "d_mkt"));
  const pb = await prog("bob"); assert.strictEqual(pb.xp, 0); assert(pb.missions.every(m => !m.done && !m.claimed)); http(await claim("bob", "mission", "d_mkt"), 409, "not_ready"); http(await claim("bob", "achievement", "first_play"), 409, "not_ready");
  const hb = await API(tk("bob"), { action: "results" }); ok(hb); assert.deepStrictEqual(hb.results, []); http(await API(tk("bob"), { action: "results", sid: s.sid }), 404, "not_found");
  const bd = await API(tk("bob"), { action: "board", board: "xp", period: "all" }); ok(bd); assert.strictEqual(bd.entries.length, 1); assert.strictEqual(bd.entries[0].name, "Alice"); assert.strictEqual(bd.entries[0].me, false); assert.strictEqual(bd.me, null);
  assert(!/alice"|"u"|uid|M2026|gcXp|d_mkt/.test(J(bd).replace(/Alice/g, "")), "papan membocorkan: " + J(bd));
  assert(!J(pb).includes("alice") && !J(hb).includes("alice"));
  // klaim Bob dengan sid/uid orang lain di body tidak berpengaruh (uid selalu dari token)
  http(await API(tk("bob"), { action: "claim", kind: "mission", id: "d_mkt", uid: "alice" }), 403, "uid_mismatch");
});
await t("data Game Center tidak menyentuh koleksi aplikasi lain (profiles tidak berubah; hanya gc*)", async () => {
  boot(); member("z1"); const prof0 = J(E.read("profiles/z1")); const snap0 = E.snapshot(); await playMkt("z1", "right"); await claim("z1", "mission", "d_mkt"); await claim("z1", "achievement", "first_play");
  assert.strictEqual(J(E.read("profiles/z1")), prof0); const snap1 = E.snapshot(); for (const [k, v] of snap1) if (snap0.get(k) !== v) assert(/\/(gc[A-Za-z]+)\//.test(k), "dokumen non-gc berubah: " + k);
});

/* =============================== XP, PAPAN, LEVEL =============================== */
out("— XP bonus terpisah dari batas harian; papan & level konsisten —");
await t("hadiah klaim TIDAK memakan batas XP harian permainan (xpCap) dan tetap masuk total XP/level/papan", async () => {
  boot(); member("x1", "MEMBER", "Xena"); for (let i = 0; i < 3; i++) { const { r } = await playQuiz("x1", "ok"); ok(r); if (i < 3) assert.strictEqual(r.xp.state, "granted"); }   // 3 x 50 = 150 XP permainan
  for (const [k, id] of [["mission", "d_quiz"], ["achievement", "first_play"], ["achievement", "quiz_master"], ["achievement", "perfect_quiz"]]) ok(await claim("x1", k, id));   // +140 bonus
  const p = await prog("x1"); assert.strictEqual(p.today.xp, 150); assert.strictEqual(p.today.bonus, 140); assert.strictEqual(p.xp, 290); assert.strictEqual(p.level, 1);
  const { r } = await playMkt("x1", "right"); assert.strictEqual(r.xp.granted, 20, "XP permainan tetap normal setelah klaim bonus"); assert.strictEqual(r.xp.dayXp, 170);
  const b = await API(tk("x1"), { action: "board", board: "xp", period: "day" }); assert.strictEqual(b.entries[0].score, 310); const ba = await API(tk("x1"), { action: "board", board: "xp", period: "all" }); assert.strictEqual(ba.entries[0].score, 310); assert.strictEqual((await prog("x1")).xp, 310);
});
await t("level naik karena hadiah: 500 XP -> Level 2; level tampil di papan", async () => {
  boot(); member("l1"); E.seed("gcProgress/l1", { uid: "l1", xp: 490, lvl: 1, tot: { mkt: { n: 5, best: 20, last: 1 } }, d: { k: DAY, xp: 100, n: { mkt: 5 } }, wk: { k: "2026-W42", xp: 100 }, recent: [], upd: 1 });
  await playMkt("l1", "right"); const x0 = (await prog("l1")).xp; ok(await claim("l1", "mission", "d_mkt")); const p = await prog("l1"); assert.strictEqual(p.xp, x0 + 15); assert(p.xp >= 500 && p.level === 2, J(p).slice(0, 200));
  const b = await API(tk("l1"), { action: "board", board: "xp", period: "all" }); assert.strictEqual(b.entries[0].level, 2);
});
await t("progres lama (tanpa field Tahap 5) tetap utuh saat hasil baru / klaim: xp, rekor, recent, d, wk dipertahankan", async () => {
  boot(); member("o1"); const old = { uid: "o1", xp: 120, lvl: 1, tot: { gold: { n: 3, best: 900, last: 5 } }, d: { k: DAY, xp: 40, n: { gold: 2 } }, wk: { k: "2026-W42", xp: 120 }, recent: [{ sid: "G" + "a".repeat(22), g: "gold", s: 900, xp: 40, at: 5, tr: "high" }], upd: 5, futureField: { keep: 1 } };
  E.seed("gcProgress/o1", old); const p0 = await prog("o1"); assert.strictEqual(ach({ achievements: p0.achievements }, "first_play").done, true, "diturunkan dari rekor lama");
  await playMkt("o1", "right"); ok(await claim("o1", "mission", "d_mkt")); const pr = E.read("gcProgress/o1");
  assert.strictEqual(pr.futureField.keep, 1); assert.strictEqual(pr.tot.gold.best, 900); assert.strictEqual(pr.tot.gold.n, 3); assert.strictEqual(pr.tot.mkt.n, 1); assert.strictEqual(pr.xp, 120 + 20 + 15); assert.strictEqual(pr.recent.length, 2); assert.strictEqual(pr.d.n.gold, 2); assert.strictEqual(pr.d.bx, 15);
});
await t("rekor: naik hanya bila lebih tinggi; 'bs' menunjuk hasil pemegang rekor; respons progress tanpa 'bs'", async () => {
  boot(); member("k1"); const a = await playQuiz("k1", "ok"); let pr = E.read("gcProgress/k1"); assert.strictEqual(pr.tot.quiz.best, a.r.score); assert.strictEqual(pr.tot.quiz.bs, a.s.sid);
  const b = await playQuiz("k1", "bad"); pr = E.read("gcProgress/k1"); assert.strictEqual(pr.tot.quiz.best, a.r.score); assert.strictEqual(pr.tot.quiz.bs, a.s.sid); assert.strictEqual(pr.tot.quiz.n, 2);
  const p = await prog("k1"); assert.deepStrictEqual(Object.keys(p.games.quiz).sort(), ["best", "last", "n"]);
});

/* =============================== PEMBATALAN ADMIN =============================== */
out("— Pembatalan hasil oleh admin mencabut kemajuan & rekor —");
await t("void hasil yang menyelesaikan misi (belum diklaim): misi/achievement kembali belum selesai, rekor dikoreksi, papan bersih", async () => {
  boot(); member("adm", "ADMIN"); member("v1"); const a = await playMkt("v1", "right"); ok(a.r); let p = await prog("v1"); assert.strictEqual(mis(p, "d_mkt").done, true);
  const r = await API(tk("adm"), { action: "adminVoid", sid: a.s.sid, reason: "uji pembatalan" }); ok(r); p = await prog("v1");
  assert.strictEqual(p.xp, 0); assert.strictEqual(mis(p, "d_mkt").done, false); assert.strictEqual(ach(p, "first_play").done, false); assert.strictEqual(p.games.mkt.n, 0); assert.strictEqual(p.games.mkt.best, 0); http(await claim("v1", "mission", "d_mkt"), 409, "not_ready");
  const b = await API(tk("v1"), { action: "board", board: "xp", period: "all" }); assert.strictEqual(b.entries.length, 0); const d = await API(tk("adm"), { action: "adminVoid", sid: a.s.sid, reason: "ulang" }); ok(d); assert.strictEqual(d.dup, true);
});
await t("void: hadiah yang SUDAH diklaim tidak ditarik; XP hasil ditarik; rekor turun ke hasil sah terbaik berikutnya", async () => {
  boot(); member("adm", "ADMIN"); member("v2"); const a = await playQuiz("v2", "bad"); const b = await playQuiz("v2", "ok"); ok(a.r); ok(b.r); ok(await claim("v2", "mission", "d_quiz"));
  let p = await prog("v2"); const best0 = p.games.quiz.best; assert.strictEqual(best0, b.r.score); const x0 = p.xp;
  ok(await API(tk("adm"), { action: "adminVoid", sid: b.s.sid, reason: "uji" })); p = await prog("v2"); assert.strictEqual(p.games.quiz.best, a.r.score, "rekor = hasil sah terbaik berikutnya"); assert.strictEqual(p.games.quiz.n, 1);
  assert.strictEqual(p.xp, x0 - 50, "hanya XP hasil yang ditarik"); assert.strictEqual(mis(p, "d_quiz").claimed, true, "hadiah yang sudah diklaim tidak ditarik"); assert.strictEqual((await claim("v2", "mission", "d_quiz")).dup, true);
  for (const per of ["day", "week", "all"]) { const bd = await API(tk("v2"), { action: "board", board: "xp", period: per }); ok(bd); assert.strictEqual(bd.entries[0].score, p.xp, "papan XP (" + per + ") = XP profil termasuk bonus yang sudah diklaim"); }
});

/* =============================== BIAYA =============================== */
await t("biaya Firestore terukur: progress 1 baca (cache), klaim 3 baca/3 tulis, klaim ulang 2 baca/0 tulis", async () => {
  boot(); member("b1"); await playMkt("b1", "right"); adv(11e3); E.stats.reads = 0; E.stats.writes = 0; await prog("b1"); const r1 = E.stats.reads; assert.strictEqual(r1, 1, "progress = 1 baca");
  E.stats.reads = 0; E.stats.writes = 0; ok(await claim("b1", "mission", "d_mkt")); out("   biaya klaim: " + E.stats.reads + " baca / " + E.stats.writes + " tulis"); assert(E.stats.reads <= 4 && E.stats.writes === 3, E.stats.reads + "/" + E.stats.writes);
  E.stats.reads = 0; E.stats.writes = 0; await claim("b1", "mission", "d_mkt"); assert.strictEqual(E.stats.writes, 0); assert(E.stats.reads <= 3);
});

out(`\nHASIL: ${pass} lulus, ${fail} gagal`); if (fail) { out("GAGAL:\n  " + bad.join("\n  ")); process.exit(1); }
})();
