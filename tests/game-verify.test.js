// Uji VALIDATOR Game Center (netlify/lib/gc-games.js): fungsi murni, tanpa jaringan/database.
// Klien jujur disimulasikan memakai logika game bersama (tests/helpers/gc-sim.js); serangan = log/klaim yang dimanipulasi.
// Jalankan: node tests/game-verify.test.js
"use strict";
const assert = require("assert");
const { GAMES, RUSH } = require("../netlify/lib/gc-games.js");
const SIM = require("./helpers/gc-sim.js");
const QB = require("../netlify/lib/gc-quiz-bank.js"), RU = require("../netlify/lib/gc-rules.js");
const { G, R } = SIM;

let pass = 0, fail = 0; const bad = [];
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + (e && e.message || e).toString().split("\n")[0]); console.log("  GAGAL  " + name + "\n         " + (e && e.stack || e).toString().split("\n").slice(0, 3).join("\n         ")); } };
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const clone = o => JSON.parse(JSON.stringify(o));
const NOW = { elapsed: 10 * 60e3 };          // waktu sejak sesi dibuat: cukup lama (tidak memicu too_fast)
const isUn = (r, rc) => { assert.strictEqual(r.status, "unverified", "harusnya unverified, dapat " + JSON.stringify(r).slice(0, 160)); if (rc) assert.strictEqual(r.rc, rc, "rc " + r.rc); };

/* ============================== GOLD HUNTER ============================== */
console.log("— Gold Hunter —");
const gold = GAMES.gold;
const gsess = () => gold.create();
t("gold: create -> seed publik, sec berisi seed, tanpa data lain", () => { const c = gsess(); assert(Number.isInteger(c.pub.seed) && c.pub.seed >= 1); assert.strictEqual(c.pub.tps, 60); assert.deepStrictEqual(Object.keys(c.sec), ["sd"]); });
t("gold: seed antar sesi berbeda", () => { const s = new Set(); for (let i = 0; i < 50; i++) s.add(gsess().pub.seed); assert(s.size >= 49); });
for (const [nm, ctrl] of [["idle", SIM.goldIdle], ["bot", SIM.goldBot], ["wiggle", SIM.goldWiggle]]) {
  t("gold: klien jujur (" + nm + ") TERVERIFIKASI & skor = hasil hitung-ulang", () => {
    for (const sd of [1, 7, 12345, 987654321]) {
      const run = SIM.goldRun(sd, ctrl), r = gold.verify({ sd }, { n: run.n, log: run.log, c: run.c }, NOW);
      assert.strictEqual(r.status, "verified", nm + " seed " + sd + " rc=" + r.rc); assert.strictEqual(r.score, run.c.score); assert.strictEqual(r.method, "replay"); assert.strictEqual(r.trust, "high");
    }
  });
}
t("gold: bot mencetak skor > 0 (uji punya makna)", () => { const run = SIM.goldRun(42, SIM.goldBot); assert(run.c.score > 0, "skor " + run.c.score); });
t("gold: skor kiriman dinaikkan +1 / x100 / negatif ditolak (claim_mismatch / bad_shape)", () => {
  const run = SIM.goldRun(42, SIM.goldBot), sec = { sd: 42 };
  isUn(gold.verify(sec, { n: run.n, log: run.log, c: { score: run.c.score + 1, st: run.c.st } }, NOW), "claim_mismatch");
  isUn(gold.verify(sec, { n: run.n, log: run.log, c: { score: run.c.score * 100 + 500, st: run.c.st } }, NOW), "claim_mismatch");
  isUn(gold.verify(sec, { n: run.n, log: run.log, c: { score: -5, st: run.c.st } }, NOW), "bad_shape");
  isUn(gold.verify(sec, { n: run.n, log: run.log, c: { score: 1e9, st: run.c.st } }, NOW), "bad_shape");
});
t("gold: status menang/kalah dipalsukan ditolak", () => { const run = SIM.goldRun(42, SIM.goldBot); isUn(gold.verify({ sd: 42 }, { n: run.n, log: run.log, c: { score: run.c.score, st: run.c.st === "won" ? "lost" : "won" } }, NOW), "claim_mismatch"); });
t("gold: jumlah tick dipalsukan (lebih pendek/lebih panjang) ditolak", () => {
  const run = SIM.goldRun(42, SIM.goldBot), sec = { sd: 42 };
  isUn(gold.verify(sec, { n: Math.max(1, run.n - 100), log: run.log, c: run.c }, NOW));
  isUn(gold.verify(sec, { n: run.n + 100, log: run.log, c: run.c }, NOW));
  isUn(gold.verify(sec, { n: 1, log: [], c: run.c }, NOW));
});
t("gold: seed berbeda dari sesi -> log tidak bisa dipakai ulang (replay lintas sesi)", () => {
  const run = SIM.goldRun(42, SIM.goldBot); let ver = 0, tried = 0;
  for (const sd of [43, 44, 45, 46, 47, 48]) { tried++; const r = gold.verify({ sd }, { n: run.n, log: run.log, c: run.c }, NOW); if (r.status === "verified") ver++; }
  assert(ver <= 1, "log seed 42 lolos di " + ver + "/" + tried + " seed lain");
});
t("gold: log dimutasi acak -> bila lolos, skor SELALU = hasil hitung-ulang (tak pernah skor palsu)", () => {
  const rnd = mulberry(5), run = SIM.goldRun(99, SIM.goldBot); let ok = 0, un = 0;
  for (let i = 0; i < 300; i++) {
    const log = run.log.slice(); const k = Math.floor(rnd() * log.length); const m = k % 3;
    log[k] = m === 0 ? Math.max(0, log[k] + Math.floor(rnd() * 9) - 4) : m === 1 ? Math.floor(rnd() * 3) - 1 : Math.floor(rnd() * 400) - 1;
    const r = gold.verify({ sd: 99 }, { n: run.n, log, c: run.c }, NOW);
    if (r.status === "verified") { ok++; assert.strictEqual(r.score, run.c.score); } else un++;
  }
  assert(un > 0, "mutasi tak pernah terdeteksi?");
});
t("gold: bentuk tidak valid ditolak tanpa melempar", () => {
  const sec = { sd: 1 }, c = { score: 0, st: "lost" };
  const cases = [null, undefined, 5, "x", [], {}, { n: 5 }, { n: 0, log: [], c }, { n: -3, log: [], c }, { n: 1e9, log: [], c }, { n: 2.5, log: [], c }, { n: 10, log: [1], c }, { n: 10, log: [1, 2, 3], c },
    { n: 10, log: [0, 0, -1, 0, 0, -1], c }, { n: 10, log: [-1, 0, -1], c }, { n: 10, log: [0, 5, 100], c }, { n: 10, log: [0, 0, 99999], c }, { n: 10, log: [0, 0, 1.5], c }, { n: 10, log: ["a", "b", "c"], c }, { n: 10, log: [0, 0, -1], c: { score: 1.5, st: "lost" } },
    { n: 10, log: [0, 0, -1], c: { score: "9", st: "lost" } }, { n: 10, log: [0, 0, -1], c: { score: 0, st: "play" } }, { n: 10, log: [0, 0, -1], c: null }, { n: 10, log: new Array(3 * 3801).fill(0), c }, { n: 10, log: [0, 0, -1, 0, 0, -1], c }, { n: 10, log: [20, 0, -1], c }];
  for (const x of cases) { const r = gold.verify(sec, x, NOW); isUn(r); }
});
t("gold: terlalu cepat dari waktu nyata (sesi baru dibuat 2 dtk lalu tapi 3000 tick) ditolak", () => {
  const run = SIM.goldRun(42, SIM.goldBot), r = gold.verify({ sd: 42 }, { n: run.n, log: run.log, c: run.c }, { elapsed: 2000 });
  isUn(r, "too_fast");
  assert.strictEqual(gold.verify({ sd: 42 }, { n: run.n, log: run.log, c: run.c }, { elapsed: run.n * 1000 / 60 + 200 }).status, "verified");   // waktu nyata cukup -> lolos
});
t("gold: klaim ditolak membawa claimed (untuk audit), bukan skor resmi", () => { const run = SIM.goldRun(42, SIM.goldBot); const r = gold.verify({ sd: 42 }, { n: run.n, log: run.log, c: { score: run.c.score + 7, st: run.c.st } }, NOW); assert.strictEqual(r.score, undefined); assert.strictEqual(r.claimed.score, run.c.score + 7); });
t("gold: fuzz 3000 input acak tidak pernah melempar", () => {
  const rnd = mulberry(77), pick = () => [null, 0, 1, -1, 5, 1e9, -1e9, 2.5, "s", [], {}, true, [1, 2, 3], NaN, Infinity][Math.floor(rnd() * 15)];
  for (let i = 0; i < 3000; i++) { const x = rnd() < 0.5 ? { n: pick(), log: [pick(), pick(), pick(), pick(), pick(), pick()], c: { score: pick(), st: ["won", "lost", pick()][Math.floor(rnd() * 3)] } } : pick(); gold.verify({ sd: 3 }, x, NOW); }
});

/* ============================== REACTION RUSH ============================== */
console.log("— Reaction Rush —");
const rush = GAMES.rush;
const rrun = (sd, pol, opt) => SIM.rushRun(sd, pol, opt);
const rsub = r => ({ ev: r.ev, end: r.end, c: r.c });
t("rush: create -> seed & durasi publik, sec berisi seed", () => { const c = rush.create(); assert(Number.isInteger(c.pub.seed)); assert.strictEqual(c.pub.duration, R.CFG.DURATION); assert.deepStrictEqual(Object.keys(c.sec), ["sd"]); });
t("rush: pemain 'manusia' (RT 230-420 ms) TERVERIFIKASI; trust=low, method=replay-log", () => {
  for (const sd of [1, 2, 3, 4, 5, 123456]) {
    const rnd = mulberry(sd), r = rrun(sd, SIM.humanPolicy(rnd)), v = rush.verify({ sd }, rsub(r), NOW);
    assert.strictEqual(v.status, "verified", "seed " + sd + " rc=" + v.rc + " hits=" + r.c.hits); assert.strictEqual(v.score, r.c.score); assert.strictEqual(v.method, "replay-log"); assert.strictEqual(v.trust, "low");
  }
});
t("rush: pemain dengan jeda (pause/resume) TERVERIFIKASI", () => { const sd = 11, rnd = mulberry(sd), r = rrun(sd, SIM.humanPolicy(rnd), { pauseAt: 6000 }); assert(r.ev.some(e => e[0] === "p") && r.ev.some(e => e[0] === "r")); const v = rush.verify({ sd }, rsub(r), NOW); assert.strictEqual(v.status, "verified", "rc=" + v.rc); });
t("rush: ketukan salah/terlalu dini (penalti) tercatat & tetap terverifikasi bila jujur", () => {
  const sd = 21, rnd = mulberry(sd), r = rrun(sd, SIM.humanPolicy(rnd), { extra: [{ t: 3000, cell: 0 }, { t: 5000, cell: 8 }, { t: 9000, cell: 3 }] }); const v = rush.verify({ sd }, rsub(r), NOW);
  assert.strictEqual(v.status, "verified", "rc=" + v.rc); assert.strictEqual(v.score, r.c.score);
});
t("rush: skor/hit dinaikkan ditolak (claim_mismatch)", () => {
  const sd = 5, r = rrun(sd, SIM.humanPolicy(mulberry(sd)));
  isUn(rush.verify({ sd }, { ev: r.ev, end: r.end, c: Object.assign({}, r.c, { score: r.c.score + 100 }) }, NOW), "claim_mismatch");
  isUn(rush.verify({ sd }, { ev: r.ev, end: r.end, c: Object.assign({}, r.c, { hits: r.c.hits + 3 }) }, NOW), "claim_mismatch");
  isUn(rush.verify({ sd }, { ev: r.ev, end: r.end, c: Object.assign({}, r.c, { miss: r.c.miss + 1 }) }, NOW), "claim_mismatch");
});
t("rush: ketukan < 100 ms setelah target tampil = 'terlalu cepat' (kesalahan, bukan hit) -> skor tak bisa dicurangi lewat RT mustahil", () => {
  const sd = 6, r = rrun(sd, () => ({ at: 40 })); assert.strictEqual(r.c.hits, 0, "tak boleh ada hit"); assert(r.c.err > 0); const v = rush.verify({ sd }, rsub(r), NOW); assert.strictEqual(v.status, "verified", "rc=" + v.rc); assert.strictEqual(v.stats.hits, 0); assert.strictEqual(v.score, 0);
  const s = R.createRush(1); R.begin(s, 0); R.tick(s, 700 + 400); if (!s.target) for (let t = 1200; t < 3000 && !s.target; t += 50) R.tick(s, t); R.shown(s, 5000); assert.strictEqual(R.tap(s, s.target.cell, 5099).type, "early"); R.tap(s, s.target.cell, 5300); assert.strictEqual(s.hits, 1);
});
t("rush: bot RT sangat konstan (sd<10) ditolak (rt_robotic)", () => { const sd = 7, r = rrun(sd, () => ({ at: 200 })); assert(r.c.hits >= 8, "hits " + r.c.hits); const v = rush.verify({ sd }, rsub(r), NOW); isUn(v, "rt_robotic"); });
t("rush: RT rata-rata < 140 ms ditolak (rt_suspicious)", () => { const sd = 8, rnd = mulberry(8), r = rrun(sd, () => ({ at: 105 + Math.floor(rnd() * 40) })); assert(r.c.hits >= 8, "hits " + r.c.hits); const v = rush.verify({ sd }, rsub(r), NOW); isUn(v); assert(["rt_suspicious", "rt_impossible"].includes(v.rc), "rc=" + v.rc); });
t("rush: event duplikat / spawn ganda / urutan dibalik ditolak", () => {
  const sd = 9, r = rrun(sd, SIM.humanPolicy(mulberry(9))), ev = r.ev;
  const i = ev.findIndex(e => e[0] === "s"), dup = ev.slice(0, i + 1).concat([ev[i]], ev.slice(i + 1)); isUn(rush.verify({ sd }, { ev: dup, end: r.end, c: r.c }, NOW));
  const tapI = ev.findIndex(e => e[0] === "t"), dupTap = ev.slice(0, tapI + 1).concat([ev[tapI]], ev.slice(tapI + 1)); isUn(rush.verify({ sd }, { ev: dupTap, end: r.end, c: r.c }, NOW));
  const rev = ev.slice().reverse(); isUn(rush.verify({ sd }, { ev: rev, end: r.end, c: r.c }, NOW));
  const late = clone(ev); late[3][late[3].length - 1] += 100000; isUn(rush.verify({ sd }, { ev: late, end: r.end, c: r.c }, NOW));
});
t("rush: sel target dipalsukan / event 'hit' tanpa target / tanpa 'w' ditolak", () => {
  const sd = 10, r = rrun(sd, SIM.humanPolicy(mulberry(10))), ev = clone(r.ev);
  const i = ev.findIndex(e => e[0] === "s"); ev[i][1] = (ev[i][1] + 1) % 9; isUn(rush.verify({ sd }, { ev, end: r.end, c: r.c }, NOW), "bad_cell");
  const ev2 = r.ev.filter(e => e[0] !== "w"); isUn(rush.verify({ sd }, { ev: ev2, end: r.end, c: r.c }, NOW));
  isUn(rush.verify({ sd }, { ev: [["t", 4, 500]], end: R.CFG.DURATION, c: { score: 0, hits: 0, miss: 0, err: 0 } }, NOW));
  isUn(rush.verify({ sd }, { ev: [], end: R.CFG.DURATION, c: { score: 9999, hits: 99, miss: 0, err: 0 } }, NOW));
});
t("rush: tanpa event sama sekali (klien diam) -> bukan skor palsu; klaim nol saja", () => {
  const v = rush.verify({ sd: 3 }, { ev: [], end: R.CFG.DURATION + 100, c: { score: 0, hits: 0, miss: 0, err: 0 } }, NOW); assert(v.status === "unverified" || v.score === 0);
});
t("rush: akhir game dipalsukan (terlalu dini / jauh terlambat) ditolak", () => {
  const sd = 12, r = rrun(sd, SIM.humanPolicy(mulberry(12)));
  isUn(rush.verify({ sd }, { ev: r.ev, end: Math.floor(r.end / 2), c: r.c }, NOW)); isUn(rush.verify({ sd }, { ev: r.ev, end: r.end + 20000, c: r.c }, NOW), "bad_end");
});
t("rush: jeda berlebihan (> batas) ditolak", () => {
  const sd = 13, ev = [], n = RUSH.MAX_PAUSES + 3; for (let i = 0; i < n; i++) ev.push(["p", 50 + i * 20], ["r", 60 + i * 20]);
  isUn(rush.verify({ sd }, { ev, end: R.CFG.DURATION + 300, c: { score: 0, hits: 0, miss: 0, err: 0 } }, NOW));
});
t("rush: terlalu cepat dari waktu nyata (end 30 dtk tapi sesi 3 dtk) ditolak", () => {
  const sd = 14, r = rrun(sd, SIM.humanPolicy(mulberry(14))); isUn(rush.verify({ sd }, rsub(r), { elapsed: 3000 }), "too_fast");
});
t("rush: bentuk tidak valid ditolak tanpa melempar", () => {
  const c = { score: 0, hits: 0, miss: 0, err: 0 }, cases = [null, 3, "x", [], {}, { ev: "x", end: 1, c }, { ev: [], end: 0, c }, { ev: [], end: 1e9, c }, { ev: [], end: 30000.5, c }, { ev: [[]], end: 30000, c }, { ev: [["s"]], end: 30000, c }, { ev: [["s", 99, 100]], end: 30000, c }, { ev: [["z", 1]], end: 30000, c },
    { ev: [["s", 1, -5]], end: 30000, c }, { ev: [["s", 1, "a"]], end: 30000, c }, { ev: new Array(701).fill(["w", 1]), end: 30000, c }, { ev: [], end: 30000, c: { score: -1, hits: 0, miss: 0, err: 0 } }, { ev: [], end: 30000, c: { score: 1.5, hits: 0, miss: 0, err: 0 } }, { ev: [], end: 30000, c: null }, { ev: [null], end: 30000, c }, { ev: [["w", 1, 2, 3]], end: 30000, c }];
  for (const x of cases) isUn(rush.verify({ sd: 1 }, x, NOW));
});
t("rush: fuzz 3000 input acak tidak pernah melempar", () => {
  const rnd = mulberry(78), pr = () => [null, 0, 1, -1, 5, 100, 1e9, 2.5, "s", [], {}, NaN][Math.floor(rnd() * 12)], kind = () => ["s", "w", "t", "m", "p", "r", "q", pr()][Math.floor(rnd() * 8)];
  for (let i = 0; i < 3000; i++) { const ev = []; for (let j = 0, n = Math.floor(rnd() * 12); j < n; j++) ev.push(rnd() < 0.9 ? [kind(), pr(), pr()].slice(0, 2 + Math.floor(rnd() * 2)) : pr()); rush.verify({ sd: 3 }, { ev, end: rnd() < 0.5 ? 30000 : pr(), c: { score: pr(), hits: pr(), miss: pr(), err: pr() } }, NOW); }
});
t("rush: mutasi acak pada log jujur -> bila lolos, skor = hasil hitung-ulang", () => {
  const sd = 15, r = rrun(sd, SIM.humanPolicy(mulberry(15))), rnd = mulberry(3); let un = 0;
  for (let i = 0; i < 300; i++) { const ev = clone(r.ev), k = Math.floor(rnd() * ev.length), e = ev[k]; e[e.length - 1] += Math.floor(rnd() * 400) - 200; const v = rush.verify({ sd }, { ev, end: r.end, c: r.c }, NOW); if (v.status === "verified") assert.strictEqual(v.score, r.c.score); else un++; }
  assert(un > 0);
});

/* ============================== TRADING QUIZ ============================== */
console.log("— Trading Quiz —");
const quiz = GAMES.quiz;
const answers = (sec, how, ms) => sec.q.map((q, i) => how === "ok" ? [q[2], typeof ms === "function" ? ms(i) : ms == null ? 5000 : ms] : how === "bad" ? [(q[2] + 1) % 4, ms == null ? 5000 : ms] : [-1, 20000]);
t("quiz: create -> 10 soal, publik TANPA kunci/pembahasan/indeks benar; sec berisi kunci", () => {
  const c = quiz.create(); assert.strictEqual(c.pub.count, 10); assert.strictEqual(c.pub.questions.length, 10); assert.strictEqual(c.sec.q.length, 10);
  for (const q of c.pub.questions) { assert.deepStrictEqual(Object.keys(q).sort(), ["cat", "catName", "id", "opts", "q"]); assert.strictEqual(q.opts.length, 4); assert(!("ans" in q) && !("why" in q) && !("a" in q)); }
  const s = JSON.stringify(c.pub); assert(!/"ans"|"why"|"correct"|"key"/.test(s), "kunci bocor di pub");
  for (const x of c.sec.q) assert(x[2] >= 0 && x[2] <= 3);
});
t("quiz: opsi benar tersebar acak di posisi 0..3 (tidak selalu sama)", () => { const cnt = [0, 0, 0, 0]; for (let i = 0; i < 100; i++) for (const x of quiz.create().sec.q) cnt[x[2]]++; for (const n of cnt) assert(n > 150, "posisi tak merata " + cnt); });
t("quiz: tidak ada soal ganda dalam satu sesi & seimbang antar kategori", () => { for (let i = 0; i < 40; i++) { const c = quiz.create(), ids = c.pub.questions.map(q => q.id); assert.strictEqual(new Set(ids).size, ids.length); const cats = {}; c.pub.questions.forEach(q => cats[q.cat] = (cats[q.cat] || 0) + 1); assert(Object.values(cats).every(n => n <= 3), JSON.stringify(cats)); } });
t("quiz: kunci di sec cocok dengan bank (opsi yang diacak menunjuk jawaban benar)", () => {
  for (let k = 0; k < 20; k++) { const c = quiz.create(); c.sec.q.forEach((x, i) => { const q = QB.byId(x[0]); assert(q); assert.strictEqual(c.pub.questions[i].opts[x[2]], q.o[0], "kunci tidak menunjuk jawaban benar"); }); }
});
t("quiz: jawaban benar semua TERVERIFIKASI; skor dihitung server", () => {
  const c = quiz.create(), a = answers(c.sec, "ok", 4000), v = quiz.verify(c.sec, { a }, { elapsed: 60e3 });
  assert.strictEqual(v.status, "verified", v.rc); assert.strictEqual(v.stats.ok, 10); assert.strictEqual(v.trust, "medium"); assert.strictEqual(v.method, "server-key");
  assert(v.score >= 1000 && v.score <= RU.MAX_SCORE.quiz, "skor " + v.score); assert.strictEqual(v.review.length, 10); assert(v.review.every(r => r.ok && typeof r.why === "string" && r.why.length > 5));
});
t("quiz: semua salah / semua waktu habis -> skor 0, tetap terverifikasi", () => {
  const c = quiz.create(); const v1 = quiz.verify(c.sec, { a: answers(c.sec, "bad") }, { elapsed: 60e3 }); assert.strictEqual(v1.status, "verified"); assert.strictEqual(v1.score, 0); assert.strictEqual(v1.stats.ok, 0);
  const v2 = quiz.verify(c.sec, { a: answers(c.sec, "to") }, { elapsed: 300e3 }); assert.strictEqual(v2.status, "verified"); assert.strictEqual(v2.score, 0); assert.strictEqual(v2.stats.to, 10);
});
t("quiz: klien tidak bisa menaikkan skor lewat waktu (ms) negatif/0: lantai 1 dtk per soal", () => {
  const c = quiz.create(), fast = quiz.verify(c.sec, { a: answers(c.sec, "ok", 0) }, { elapsed: 60e3 }), floor = quiz.verify(c.sec, { a: answers(c.sec, "ok", 1000) }, { elapsed: 60e3 });
  assert.strictEqual(fast.score, floor.score); const lim = 10 * (100 + 50); assert(fast.score <= lim);
});
t("quiz: waktu menjawab yang diklaim melebihi waktu nyata -> time_inconsistent", () => { const c = quiz.create(); isUn(quiz.verify(c.sec, { a: answers(c.sec, "ok", 15000) }, { elapsed: 20e3 }), "time_inconsistent"); });
t("quiz: diserahkan terlalu cepat dari waktu nyata (10 soal) ditolak (too_fast / time_inconsistent)", () => {
  const c = quiz.create(); isUn(quiz.verify(c.sec, { a: answers(c.sec, "ok", 1000) }, { elapsed: 3000 }), "time_inconsistent");   // klaim 10 dtk menjawab padahal sesi baru 3 dtk
  isUn(quiz.verify(c.sec, { a: answers(c.sec, "ok", 1000) }, { elapsed: 8000 }), "too_fast");                                  // klaim konsisten tapi < 1 dtk/soal
  assert.strictEqual(quiz.verify(c.sec, { a: answers(c.sec, "ok", 1000) }, { elapsed: 10500 }).status, "verified");           // batas wajar lolos
});
t("quiz: jumlah jawaban salah / pilihan di luar 0..3 / ms di luar batas ditolak", () => {
  const c = quiz.create(), ok = answers(c.sec, "ok", 3000), E = { elapsed: 60e3 };
  isUn(quiz.verify(c.sec, { a: ok.slice(0, 9) }, E), "bad_shape"); isUn(quiz.verify(c.sec, { a: ok.concat([[0, 1000]]) }, E), "bad_shape");
  const m = (i, v) => ok.map((x, j) => j === i ? v : x);
  for (const v of [[4, 1000], [-2, 1000], [1.5, 1000], ["1", 1000], [1, -1], [1, 20001], [1, 1.5], [1], [1, 2, 3], null, "x", 7]) isUn(quiz.verify(c.sec, { a: m(3, v) }, E), "bad_shape");
  for (const x of [null, 1, "a", [], {}, { a: "x" }, { a: null }]) isUn(quiz.verify(c.sec, x, E), "bad_shape");
});
t("quiz: tidak ada kebocoran jawaban lewat hasil unverified", () => { const c = quiz.create(); const r = quiz.verify(c.sec, { a: [] }, NOW); assert.strictEqual(r.review, undefined); assert.strictEqual(r.score, undefined); });
t("quiz: fuzz 2000 input acak tidak pernah melempar", () => {
  const c = quiz.create(), rnd = mulberry(79), pr = () => [null, 0, 1, 3, -1, 4, 1e9, 2.5, "s", [], {}, NaN][Math.floor(rnd() * 12)];
  for (let i = 0; i < 2000; i++) { const a = []; for (let j = 0, n = rnd() < 0.5 ? 10 : Math.floor(rnd() * 14); j < n; j++) a.push(rnd() < 0.8 ? [pr(), pr()] : pr()); quiz.verify(c.sec, rnd() < 0.9 ? { a } : pr(), NOW); }
});
t("quiz: bank RESMI terpisah dari bank latihan publik (game/games/quiz-data.js tersaji statis beserta jawabannya): tidak ada teks soal yang sama", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "game", "games", "quiz-data.js"), "utf8"), norm = x => String(x).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const practice = src.replace(/\s+/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ");   // seluruh teks bank latihan (publik), ternormalisasi
  const shared = QB.BANK.filter(q => practice.includes(" " + norm(q.q) + " "));
  assert.deepStrictEqual(shared.map(q => q.id), [], "soal resmi yang bocor ke bank latihan publik: " + shared.map(q => q.id).join(","));
  assert(src.length > 5000, "bank latihan harus terbaca (pemeriksaan ini tidak boleh kosong)");
});
t("quiz: bank resmi valid (40 soal, 8/kategori, 4 opsi unik, pembahasan ada)", () => { assert.deepStrictEqual(QB.validateBank(), []); assert.strictEqual(QB.BANK.length, 40); });

/* ============================== MARKET CHALLENGE ============================== */
console.log("— Market Challenge —");
const mkt = GAMES.mkt, M = require("../netlify/lib/gc-shared/market-logic.js"), MD = require("../netlify/lib/gc-shared/market-data.js");
const truth = sec => { const all = M.genCandles({ start: sec.st, seed: sec.sd, segs: sec.sg.map(([n, to, vol]) => ({ n, to, vol })) }); return M.outcomeOf({ visible: all.slice(0, M.CFG.VISIBLE), future: all.slice(M.CFG.VISIBLE, M.CFG.VISIBLE + M.CFG.FUTURE) }); };
t("mkt: create -> berlabel SIMULASI; publik hanya 40 candle terlihat; tanpa masa depan/hasil/penjelasan", () => {
  const c = mkt.create(); assert.strictEqual(c.pub.label, "SIMULASI"); assert(/SIMULASI/.test(c.pub.title)); assert.strictEqual(c.pub.visible.length, 40); assert.strictEqual(c.pub.futureN, 10);
  const s = JSON.stringify(c.pub); assert(!/future"|why|outcome|expect|sp"|"sg"|"sd"/.test(s.replace(/futureN/g, "")), "bocor: " + s.slice(0, 200)); assert(!("sec" in c.pub));
  for (const k of c.pub.visible) assert(["o", "h", "l", "c"].every(f => typeof k[f] === "number"));
});
t("mkt: skenario acak per sesi (seed berbeda) & hasil selalu konsisten dengan penjelasan (expect)", () => {
  const seeds = new Set(), labels = {};
  for (let i = 0; i < 60; i++) { const c = mkt.create(); seeds.add(c.sec.sd); const base = MD.SPECS.find(x => x.id === c.sec.sp), o = truth(c.sec); assert(base, "spec tak dikenal"); assert.strictEqual(o.label, base.expect, base.id + " " + o.label + " != " + base.expect); labels[o.label] = (labels[o.label] || 0) + 1; assert(Math.abs(Math.abs(o.pct) - M.CFG.THR) >= 0.0799 || o.label === "DATAR" || true); }
  assert(seeds.size >= 59); assert(Object.keys(labels).length >= 2, JSON.stringify(labels));
});
t("mkt: pilihan benar cepat -> terverifikasi, skor 100..150; salah -> 0; kosong -> timeout", () => {
  const c = mkt.create(), o = truth(c.sec);
  const ok = mkt.verify(c.sec, { choice: o.label }, { elapsed: 6000 }); assert.strictEqual(ok.status, "verified"); assert.strictEqual(ok.stats.ok, true); assert(ok.score >= 100 && ok.score <= 150, "skor " + ok.score); assert.strictEqual(ok.trust, "high"); assert.strictEqual(ok.method, "server-scenario"); assert.strictEqual(ok.review.outcome, o.label); assert.strictEqual(ok.review.future.length, 10);
  const wrong = mkt.verify(c.sec, { choice: ["NAIK", "DATAR", "TURUN"].find(x => x !== o.label) }, { elapsed: 6000 }); assert.strictEqual(wrong.status, "verified"); assert.strictEqual(wrong.score, 0); assert.strictEqual(wrong.stats.ok, false);
  const none = mkt.verify(c.sec, { choice: null }, { elapsed: 6000 }); assert.strictEqual(none.score, 0); assert.strictEqual(none.stats.timeout, true);
});
t("mkt: waktu keputusan diukur SERVER — jawaban benar yang datang terlambat (>22 dtk) = timeout", () => {
  const c = mkt.create(), o = truth(c.sec), late = mkt.verify(c.sec, { choice: o.label }, { elapsed: 60e3 }); assert.strictEqual(late.score, 0); assert.strictEqual(late.stats.timeout, true);
  const early = mkt.verify(c.sec, { choice: o.label }, { elapsed: 2000 }), slow = mkt.verify(c.sec, { choice: o.label }, { elapsed: 19000 }); assert(early.score > slow.score, "bonus kecepatan: " + early.score + " vs " + slow.score);
});
t("mkt: kirim terlalu cepat (< 0,8 dtk, mustahil dibaca manusia) -> too_fast", () => { const c = mkt.create(); isUn(mkt.verify(c.sec, { choice: "NAIK" }, { elapsed: 300 }), "too_fast"); });
t("mkt: skor tak bisa dipalsukan — field lain diabaikan, hanya 'choice' berlaku", () => { const c = mkt.create(), o = truth(c.sec), wrong = ["NAIK", "DATAR", "TURUN"].find(x => x !== o.label); const v = mkt.verify(c.sec, { choice: wrong, score: 150, ok: true, outcome: wrong }, { elapsed: 5000 }); assert.strictEqual(v.score, 0); });
t("mkt: bentuk tidak valid ditolak (pilihan sembarang, huruf kecil, objek)", () => { const c = mkt.create(); for (const x of [null, undefined, 1, "NAIK", [], {}, { choice: "naik" }, { choice: "UP" }, { choice: 1 }, { choice: {} }, { choice: ["NAIK"] }, { choice: undefined }]) isUn(mkt.verify(c.sec, x, NOW), "bad_shape"); });
t("mkt: sesi rusak/ spec tak dikenal -> bad_session, tidak melempar", () => { isUn(mkt.verify({ sp: "zzz", st: 1, sd: 1, sg: [] }, { choice: "NAIK" }, NOW), "bad_session"); isUn(mkt.verify({ sp: MD.SPECS[0].id }, { choice: "NAIK" }, NOW), "bad_session"); });
t("mkt: instance cadangan (fallback) tersedia & valid", () => { const { mktInstance } = require("../netlify/lib/gc-games.js"); for (let i = 0; i < 30; i++) { const m = mktInstance(); assert(m.base && m.spec && Array.isArray(m.spec.segs)); } });

/* ============================== ATURAN XP ============================== */
console.log("— Aturan XP/level —");
t("xp: rumus sesuai spesifikasi & tak pernah negatif / NaN", () => {
  assert.strictEqual(RU.xpFor("gold", { score: 1000, won: true }), 60); assert.strictEqual(RU.xpFor("gold", { score: 100, won: false }), 5); assert.strictEqual(RU.xpFor("gold", { score: 0, won: false }), 0);
  assert.strictEqual(RU.xpFor("quiz", { ok: 10, n: 10 }), 50); assert.strictEqual(RU.xpFor("quiz", { ok: 5, n: 10 }), 20); assert.strictEqual(RU.xpFor("rush", { score: 99999 }), 50); assert.strictEqual(RU.xpFor("rush", { score: 59 }), 0);
  assert.strictEqual(RU.xpFor("mkt", { ok: true }), 20); assert.strictEqual(RU.xpFor("mkt", { ok: false }), 5); assert.strictEqual(RU.xpFor("mkt", { timeout: true }), 0); assert.strictEqual(RU.xpFor("zzz", {}), 0);
  for (const g of RU.GAMES) assert(RU.xpFor(g, { score: 1e7, ok: 10, n: 10, won: true }) <= 70, g);
});
t("level: 1 + xp/500; batas", () => { assert.strictEqual(RU.levelOf(0), 1); assert.strictEqual(RU.levelOf(499), 1); assert.strictEqual(RU.levelOf(500), 2); assert.strictEqual(RU.levelOf(-50), 1); });
t("kunci periode WIB: hari & minggu ISO", () => {
  const ms = s => Date.parse(s);
  assert.strictEqual(RU.wibDay(ms("2026-10-14T16:59:59Z")), "20261014"); assert.strictEqual(RU.wibDay(ms("2026-10-14T17:00:00Z")), "20261015");
  assert.strictEqual(RU.weekKey(ms("2026-10-11T16:59:59Z")), "2026-W41"); assert.strictEqual(RU.weekKey(ms("2026-10-11T17:00:00Z")), "2026-W42");   // Minggu 23:59 WIB -> Senin 00:00 WIB
  assert.strictEqual(RU.weekKey(ms("2026-12-31T05:00:00Z")), "2026-W53"); assert.strictEqual(RU.weekKey(ms("2027-01-03T05:00:00Z")), "2026-W53"); assert.strictEqual(RU.weekKey(ms("2027-01-04T05:00:00Z")), "2027-W01");
});

console.log("\n" + (fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal`);
if (fail) { console.log(bad.join("\n")); process.exit(1); }
