// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/rush-logic.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// REACTION RUSH — logika murni. Semua fungsi menerima `now` (ms, jam monoton) sehingga dapat diuji dengan waktu palsu. Dites di Node.
const { clamp, mulberry32 } = require("./util.js");

const CFG = Object.freeze({
  DURATION: 30000,            // pertandingan 30 detik
  CELLS: 9,                   // papan 3x3
  GAP_MIN: 350, GAP_MAX: 900, // jeda acak antar-target (terkontrol; tidak pernah seketika)
  WIN_START: 1400, WIN_MIN: 650, WIN_STEP: 40,   // lama target terlihat: makin pendek seiring jumlah hit
  DEBOUNCE: 120,              // ketukan < 120 ms setelah ketukan sah sebelumnya diabaikan (cegah double tap tak sengaja)
  PENALTY: 30,                // pengurang skor untuk ketukan salah/terlalu cepat (skor tidak pernah < 0)
  END_GUARD: 300,             // tidak ada target baru pada 300 ms terakhir
  MIN_REACT: 100              // (v43) ketukan < 100 ms setelah target tampil = di bawah batas refleks manusia -> dihitung "terlalu cepat" (kesalahan), bukan hit
});
const windowMs = hits => Math.max(CFG.WIN_MIN, CFG.WIN_START - CFG.WIN_STEP * hits);
const hitScore = rt => 100 + Math.round(100 * clamp((1000 - rt) / 800, 0, 1));   // rt<=200ms: 200 poin; rt>=1000ms: 100 poin

function createRush(seed = 1) {
  return { rnd: mulberry32(seed), status: "idle", endAt: 0, remain: CFG.DURATION, score: 0, hits: 0, misses: 0, errors: 0, rts: [],
    target: null, nextSpawnAt: 0, lastTapAt: -1e9, lastCell: -1 };
}
const gap = s => CFG.GAP_MIN + s.rnd() * (CFG.GAP_MAX - CFG.GAP_MIN);

function begin(s, now) { s.status = "run"; s.endAt = now + CFG.DURATION; s.remain = CFG.DURATION; s.nextSpawnAt = now + 600 + s.rnd() * 400; s.target = null; s.lastTapAt = -1e9; return s; }
const timeLeft = (s, now) => s.status === "run" ? Math.max(0, s.endAt - now) : s.remain;

/* target baru: dibuat "tertunda" (shownAt = null) sampai tampilan benar-benar menggambarnya (lihat shown()) */
function spawn(s, now) {
  let c; do { c = Math.floor(s.rnd() * CFG.CELLS); } while (c === s.lastCell && CFG.CELLS > 1);
  s.lastCell = c; s.target = { cell: c, spawnAt: now, shownAt: null, expireAt: null }; return { type: "spawn", cell: c };
}
/* dipanggil tampilan SETELAH target digambar; sejak saat ini target sah diketuk dan waktu reaksi dihitung */
function shown(s, now) {
  const t = s.target; if (!t || t.shownAt != null) return false;
  t.shownAt = now; t.expireAt = now + windowMs(s.hits); return true;
}
/* maju waktu: selesai / target kedaluwarsa (= meleset) / target baru. Mengembalikan daftar event. */
function tick(s, now) {
  const ev = []; if (s.status !== "run") return ev;
  if (now >= s.endAt) { s.status = "done"; s.remain = 0; s.target = null; ev.push({ type: "done" }); return ev; }
  const t = s.target;
  if (t && t.shownAt != null && now >= t.expireAt) { s.misses++; s.target = null; s.nextSpawnAt = now + gap(s); ev.push({ type: "miss", cell: t.cell }); }
  if (!s.target && now >= s.nextSpawnAt && now < s.endAt - CFG.END_GUARD) ev.push(spawn(s, now));
  return ev;
}
/* ketukan pada sel `cell` pada waktu `now`. Hasil: hit | wrong | early | ignored */
function tap(s, cell, now) {
  if (s.status !== "run" || now >= s.endAt) return { type: "ignored" };
  if (now - s.lastTapAt < CFG.DEBOUNCE) return { type: "ignored" };
  const t = s.target;
  if (t && t.shownAt != null && now > t.expireAt) { tick(s, now); }                 // sudah kedaluwarsa: tidak boleh jadi hit
  const tg = s.target; s.lastTapAt = now;
  if (!tg || tg.shownAt == null || now < tg.shownAt + CFG.MIN_REACT) { s.errors++; s.score = Math.max(0, s.score - CFG.PENALTY); return { type: "early" }; }   // sebelum target aktif (atau < MIN_REACT sesudahnya) ≠ hit
  if (cell !== tg.cell) { s.errors++; s.score = Math.max(0, s.score - CFG.PENALTY); return { type: "wrong" }; }
  const rt = Math.max(0, now - tg.shownAt), pts = hitScore(rt);
  s.hits++; s.rts.push(rt); s.score += pts; s.target = null; s.nextSpawnAt = now + gap(s);
  return { type: "hit", rt, pts, cell };
}
/* jeda (mis. tab ke background): sisa waktu dibekukan, target yang sedang tampil dibatalkan TANPA dihitung meleset */
function pause(s, now) { if (s.status !== "run") return s; s.remain = Math.max(0, s.endAt - now); s.status = "pause"; s.target = null; return s; }
function resume(s, now) { if (s.status !== "pause") return s; s.status = "run"; s.endAt = now + s.remain; s.nextSpawnAt = now + 700; s.lastTapAt = -1e9; return s; }
function stats(s) {
  const tot = s.hits + s.misses + s.errors, avg = s.rts.length ? s.rts.reduce((a, b) => a + b, 0) / s.rts.length : 0;
  return { acc: tot ? Math.round(s.hits / tot * 100) : 0, avg, best: s.rts.length ? Math.min(...s.rts) : 0, hits: s.hits, misses: s.misses, errors: s.errors, score: s.score };
}
module.exports = { CFG, windowMs, hitScore, createRush, begin, timeLeft, shown, tick, tap, pause, resume, stats };
