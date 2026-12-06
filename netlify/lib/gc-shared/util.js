// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/util.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// MSFX GAME CENTER — utilitas murni (tanpa DOM, tanpa jaringan). Dipakai logika game & dites di Node.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// PRNG deterministik (mulberry32) agar spawn/skenario dapat diuji ulang dengan seed yang sama.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fisher–Yates; mengembalikan salinan (tidak mengubah array asal).
function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad2 = n => (n < 10 ? "0" : "") + n;
const fmtClock = sec => { const s = Math.max(0, Math.ceil(sec)); return Math.floor(s / 60) + ":" + pad2(s % 60); };
const fmtNum = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const lerp = (a, b, t) => a + (b - a) * t;
module.exports = { clamp, mulberry32, shuffle, esc, pad2, fmtClock, fmtNum, lerp };
