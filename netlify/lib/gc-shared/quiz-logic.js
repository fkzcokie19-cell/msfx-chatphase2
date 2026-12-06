// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/quiz-logic.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// TRADING QUIZ — logika murni (tanpa DOM). Pengacakan pertanyaan & pilihan TANPA mengubah kunci jawaban. Dites di Node.
const { shuffle } = require("./util.js");

const CFG = Object.freeze({ COUNT: 10, SECONDS: 20, BASE: 100, SPEED_MAX: 50 });

/* validasi bank pertanyaan (dipakai tes agar data baru tidak merusak kuis) */
function validateBank(bank, cats) {
  const errs = [], ids = new Set();
  bank.forEach((q, i) => {
    const w = "pertanyaan #" + i + " (" + q.id + ")";
    if (!q.id || ids.has(q.id)) errs.push(w + ": id kosong/duplikat"); ids.add(q.id);
    if (!cats[q.cat]) errs.push(w + ": kategori tidak dikenal");
    if (!q.q || q.q.length < 10) errs.push(w + ": teks pertanyaan terlalu pendek");
    if (!Array.isArray(q.o) || q.o.length !== 4) errs.push(w + ": harus tepat 4 pilihan");
    else {
      if (new Set(q.o.map(x => x.trim().toLowerCase())).size !== 4) errs.push(w + ": pilihan duplikat");
      if (q.o.some(x => !x || /^(semua|tidak ada)\b.*(benar|salah)/i.test(x.trim()))) errs.push(w + ": pilihan 'semua/tidak ada yang benar' dilarang (rusak saat diacak)");
    }
    if (!(Number.isInteger(q.a) && q.a >= 0 && q.a < 4)) errs.push(w + ": indeks jawaban tidak valid");
    if (!q.why || q.why.length < 20) errs.push(w + ": penjelasan wajib ada");
  });
  return errs;
}

/* acak pilihan; kunci dilacak lewat IDENTITAS pilihan, bukan posisi. Mengembalikan {id,cat,q,opts:[teks],ans,why} */
function shuffleQuestion(q, rnd = Math.random) {
  const items = q.o.map((t, i) => ({ t, ok: i === q.a })), sh = shuffle(items, rnd);
  return { id: q.id, cat: q.cat, q: q.q, opts: sh.map(x => x.t), ans: sh.findIndex(x => x.ok), why: q.why };
}

/* satu ronde: `count` pertanyaan, seimbang antar kategori (round-robin), urutan & pilihan diacak */
function buildRound(bank, cats, count = CFG.COUNT, rnd = Math.random) {
  const keys = Object.keys(cats), pools = keys.map(k => shuffle(bank.filter(q => q.cat === k), rnd)).filter(p => p.length);
  const out = []; let guard = 0;
  while (out.length < count && pools.some(p => p.length) && guard++ < 1000) for (const p of pools) { if (p.length && out.length < count) out.push(p.shift()); }
  return shuffle(out, rnd).map(q => shuffleQuestion(q, rnd));
}

/* skor jawaban: benar = 100 + bonus kecepatan (maks 50, proporsional sisa waktu); salah/habis waktu = 0 */
function scoreAnswer(correct, timeLeft, limit = CFG.SECONDS) {
  if (!correct) return 0;
  const f = Math.max(0, Math.min(1, timeLeft / limit));
  return CFG.BASE + Math.round(CFG.SPEED_MAX * f);
}

/* rangkuman ronde dari daftar jawaban [{ok, chosen, pts, took}] */
function summarize(ans) {
  const n = ans.length, ok = ans.filter(a => a.ok).length, score = ans.reduce((s, a) => s + (a.pts || 0), 0);
  const acc = n ? Math.round(ok / n * 100) : 0, timeouts = ans.filter(a => a.chosen < 0).length;
  const avg = n ? ans.reduce((s, a) => s + (a.took || 0), 0) / n : 0;
  const level = acc >= 80 ? "Mahir" : acc >= 50 ? "Menengah" : "Pemula";
  return { n, ok, wrong: n - ok - timeouts, timeouts, score, acc, avg, level };
}
module.exports = { CFG, validateBank, shuffleQuestion, buildRound, scoreAnswer, summarize };
