// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/market-logic.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// MARKET CHALLENGE — logika murni. Dataset = SIMULASI (dibangkitkan deterministik dari spesifikasi + seed), BUKAN harga live/historis nyata.
// Jawaban benar SELALU dihitung dari data (classify), bukan dari label tulisan tangan. Dites di Node.
const { mulberry32 } = require("./util.js");

const CFG = Object.freeze({
  VISIBLE: 40, FUTURE: 10,    // 40 candle terlihat; 10 candle berikutnya disembunyikan sampai keputusan diambil
  THR: 0.3,                   // ambang (%) : > +0,3% = NAIK; < −0,3% = TURUN; selain itu DATAR
  SECONDS: 20,                // batas waktu mengambil keputusan
  BASE: 100, SPEED_MAX: 50    // skor: benar = 100 + bonus kecepatan (maks 50); salah/habis waktu = 0
});
const OPTIONS = Object.freeze([["NAIK", "Naik", "▲"], ["DATAR", "Datar", "▬"], ["TURUN", "Turun", "▼"]]);
const r2 = v => Math.round(v * 100) / 100;

/* spec: { start, seed, segs:[{n, to, vol}] }  vol = amplitudo derau (% dari harga). Mengembalikan array {o,h,l,c}. */
function genCandles(spec) {
  const rnd = mulberry32(spec.seed); let prev = spec.start, from = spec.start; const out = [];
  for (const seg of spec.segs) {
    for (let i = 1; i <= seg.n; i++) {
      const target = from + (seg.to - from) * i / seg.n, v = seg.vol / 100;
      const c = target * (1 + (rnd() - 0.5) * 2 * v), o = prev, ext = (0.3 + rnd() * 0.7) * v * target;
      const h = Math.max(o, c) + ext * (0.4 + rnd()), l = Math.min(o, c) - ext * (0.4 + rnd());
      out.push({ o: r2(o), h: r2(h), l: r2(l), c: r2(c)}); prev = r2(c);
    }
    from = seg.to;
  }
  return out;
}
function build(spec) {
  const all = genCandles(spec);
  return { id: spec.id, title: spec.title, level: spec.level, why: spec.why, expect: spec.expect, visible: all.slice(0, CFG.VISIBLE), future: all.slice(CFG.VISIBLE, CFG.VISIBLE + CFG.FUTURE) };
}
const changePct = (visible, future) => { const a = visible[visible.length - 1].c, b = future[future.length - 1].c; return (b - a) / a * 100; };
const classify = (pct, thr = CFG.THR) => pct > thr ? "NAIK" : pct < -thr ? "TURUN" : "DATAR";
const outcomeOf = sc => { const p = changePct(sc.visible, sc.future); return { pct: p, label: classify(p) }; };
function grade(choice, outcome, timeLeft, limit = CFG.SECONDS) {
  if (!choice) return { ok: false, pts: 0 };                        // waktu habis / tidak memilih
  const ok = choice === outcome; if (!ok) return { ok, pts: 0 };
  return { ok, pts: CFG.BASE + Math.round(CFG.SPEED_MAX * Math.max(0, Math.min(1, timeLeft / limit))) };
}
function bounds(candles) { let lo = Infinity, hi = -Infinity; for (const k of candles) { if (k.l < lo) lo = k.l; if (k.h > hi) hi = k.h; } return { lo, hi }; }
const fmtPct = p => (p > 0 ? "+" : "") + p.toFixed(2).replace(".", ",") + "%";
module.exports = { CFG, OPTIONS, genCandles, build, changePct, classify, outcomeOf, grade, bounds, fmtPct };
