// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/pattern-logic.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// MSFX PATTERN MATCH — logika murni. Semua fungsi menerima `now` (ms, jam monoton) sehingga dapat diuji dengan waktu palsu. Dites di Node.
// Papan diacak dari SEED yang dibuat server, lalu seluruh ketukan pemain diputar ulang server memakai berkas ini (lihat gc-games.js).
// Batas jujur: susunan kartu ikut diketahui perangkat pemain (kartu harus digambar setelah dibuka), jadi replay membuktikan skor benar-benar
// berasal dari urutan ketukan yang dikirim — BUKAN membuktikan pemainnya manusia. Jeda minimum antar-ketukan + kunci kartu salah membatasi
// kecepatan maksimum satu putaran, dan server tetap menolak hasil yang lebih cepat dari waktu nyata (lihat pemeriksaan too_fast).
const { mulberry32, shuffle } = require("./util.js");

const CFG = Object.freeze({
  PAIRS: 8,                 // 8 pasang = 16 kartu (papan 4x4)
  KINDS: 10,                // 10 pola tersedia; 8 dipilih acak per sesi
  DURATION: 90000,          // batas waktu 90 detik
  LOCK: 700,                // dua kartu yang tidak cocok tetap terbuka 700 ms (tidak bisa menekan kartu lain selama itu)
  MIN_GAP: 120,             // ketukan < 120 ms setelah ketukan sah sebelumnya diabaikan (cegah double tap tak sengaja)
  MATCH: 100,               // poin per pasangan benar
  PENALTY: 20,              // pengurang skor per tebakan salah (skor tidak pernah < 0)
  TIME_BONUS: 5,            // poin per detik sisa, hanya bila papan tuntas
  PERFECT: 200              // bonus bila tuntas tanpa satu pun tebakan salah
});
const CARDS = CFG.PAIRS * 2;

function createPattern(seed = 1) {
  const rnd = mulberry32((seed >>> 0) || 1);
  const pick = shuffle(Array.from({ length: CFG.KINDS }, (_, i) => i), rnd).slice(0, CFG.PAIRS);
  const deck = shuffle(pick.concat(pick), rnd);
  return { board: deck, kinds: pick.slice(), status: "idle", endAt: 0, remain: CFG.DURATION, score: 0,
    matches: 0, misses: 0, flips: 0, open: [], done: deck.map(() => false), lockUntil: 0, lastFlipAt: -1e9 };
}
function begin(s, now) {
  s.status = "run"; s.endAt = now + CFG.DURATION; s.remain = CFG.DURATION;
  s.open = []; s.lockUntil = 0; s.lastFlipAt = -1e9; return s;
}
const timeLeft = (s, now) => s.status === "run" ? Math.max(0, s.endAt - now) : s.remain;

function finish(s, now, st) {
  s.status = st; s.remain = Math.max(0, s.endAt - now); s.open = []; s.lockUntil = 0;
  if (st === "won") { s.score += Math.ceil(s.remain / 1000) * CFG.TIME_BONUS; if (s.misses === 0) s.score += CFG.PERFECT; }
  return s;
}
/* selesaikan yang bergantung waktu: kunci kartu salah berakhir, waktu habis. IDEMPOTEN — server boleh memanggilnya kapan saja. */
function settle(s, now) {
  const ev = [];
  if (s.status !== "run") return ev;
  if (s.lockUntil && now >= s.lockUntil) { const back = s.open.slice(); s.open = []; s.lockUntil = 0; ev.push({ type: "back", cards: back }); }
  if (now >= s.endAt) { finish(s, now, "lost"); ev.push({ type: "done", won: false }); }
  return ev;
}
/* buka kartu ke-i pada waktu `now`. Hasil: ignored | open | match | miss */
function flip(s, i, now) {
  settle(s, now);
  if (s.status !== "run") return { type: "ignored", why: "over" };
  if (!Number.isInteger(i) || i < 0 || i >= s.board.length) return { type: "ignored", why: "range" };
  if (now - s.lastFlipAt < CFG.MIN_GAP) return { type: "ignored", why: "fast" };
  if (s.lockUntil) return { type: "ignored", why: "lock" };
  if (s.done[i]) return { type: "ignored", why: "cleared" };
  if (s.open.indexOf(i) >= 0) return { type: "ignored", why: "same" };
  s.lastFlipAt = now; s.flips++; s.open.push(i);
  if (s.open.length < 2) return { type: "open", card: i, kind: s.board[i] };
  const a = s.open[0], b = s.open[1];
  if (s.board[a] === s.board[b]) {
    s.done[a] = true; s.done[b] = true; s.matches++; s.score += CFG.MATCH; s.open = [];
    const won = s.matches >= CFG.PAIRS;
    if (won) finish(s, now, "won");
    return { type: "match", cards: [a, b], kind: s.board[a], won };
  }
  s.misses++; s.score = Math.max(0, s.score - CFG.PENALTY); s.lockUntil = now + CFG.LOCK;
  return { type: "miss", cards: [a, b], kinds: [s.board[a], s.board[b]], until: s.lockUntil };
}
function stats(s) {
  const pairsFound = s.matches, tries = s.matches + s.misses;
  return { score: s.score, matches: pairsFound, misses: s.misses, flips: s.flips,
    acc: tries ? Math.round(pairsFound / tries * 100) : 0,
    perfect: s.status === "won" && s.misses === 0, won: s.status === "won",
    used: Math.max(0, CFG.DURATION - s.remain) };
}
module.exports = { CFG, CARDS, createPattern, begin, timeLeft, settle, flip, stats };
