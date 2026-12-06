// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/gold-logic.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// GOLD HUNTER — logika murni (tanpa DOM). step() deterministik: sama seed + sama input = sama hasil. Dites di Node.
const { clamp, mulberry32 } = require("./util.js");

const CFG = Object.freeze({
  W: 360, H: 600,                 // koordinat logis lapangan (dirender skala ke kanvas)
  PW: 54, PH: 54, PY: 600 - 54 - 12,
  SPEED: 340,                     // px/dtk (keyboard / tombol sentuh)
  DRAG_SPEED: 1200,               // px/dtk maksimum saat digeser jari/mouse
  LIVES: 3, ROUND: 60,            // 60 detik; bertahan sampai waktu habis = MENANG
  LEVEL_S: 12, MAX_LEVEL: 5,      // naik level tiap 12 dtk
  INV: 1.4,                       // detik kebal setelah terkena rintangan
  MAX_DT: 1 / 60                  // sub-step simulasi (mencegah tembus saat frame lambat)
});
const ITEM = Object.freeze({
  coin: { r: 13, value: 10, bad: false },
  bar: { r: 16, value: 50, bad: false },     // batangan emas (bonus)
  heart: { r: 14, value: 0, bad: false },    // +1 nyawa (maks 3); jika penuh = +25 poin
  rock: { r: 16, value: 0, bad: true },      // rintangan
  bomb: { r: 15, value: 0, bad: true }       // rintangan, jatuh lebih cepat
});
const STAR_AT = Object.freeze([0, 350, 650, 1000]);   // ambang skor bintang 1/2/3 (hanya bila MENANG)

const levelOf = elapsed => Math.min(CFG.MAX_LEVEL, 1 + Math.floor(elapsed / CFG.LEVEL_S));
const fallSpeed = L => 140 + 30 * (L - 1);
const spawnGap = L => Math.max(0.5, 0.9 - 0.1 * (L - 1));
const badChance = L => Math.min(0.4, 0.16 + 0.055 * (L - 1));
const multiplier = combo => 1 + Math.min(2, Math.floor(combo / 10));   // x1, x2 (10 koleksi beruntun), x3 (20)

/* tabrakan lingkaran (item) vs persegi panjang (hitbox pemain) */
function circleRect(cx, cy, r, rx, ry, rw, rh) {
  const nx = clamp(cx, rx, rx + rw), ny = clamp(cy, ry, ry + rh), dx = cx - nx, dy = cy - ny;
  return dx * dx + dy * dy <= r * r;
}
const hitbox = px => ({ x: px - CFG.PW / 2 + 7, y: CFG.PY + 10, w: CFG.PW - 14, h: CFG.PH - 10 });

function createGold(seed = 1) {
  return { rnd: mulberry32(seed), t: 0, timeLeft: CFG.ROUND, level: 1, score: 0, lives: CFG.LIVES, px: CFG.W / 2, items: [], spawnT: 0.6, inv: 0,
    status: "play", combo: 0, bestCombo: 0, coins: 0, bars: 0, hits: 0, id: 1, events: [] };
}

function spawn(s) {
  const L = s.level; let kind;
  if (s.rnd() < badChance(L)) kind = s.rnd() < 0.3 + 0.08 * (L - 1) ? "bomb" : "rock";
  else { const q = s.rnd(); kind = q < 0.07 ? "bar" : (q < 0.12 && s.lives < CFG.LIVES) ? "heart" : "coin"; }
  const def = ITEM[kind], m = def.r + 6, x = m + s.rnd() * (CFG.W - 2 * m);
  const vy = fallSpeed(L) * (kind === "bomb" ? 1.15 : kind === "bar" ? 1.1 : 1) * (0.9 + 0.2 * s.rnd());
  s.items.push({ id: s.id++, kind, x, y: -def.r, vy, r: def.r });
}

function collect(s, it) {   // true = item habis dipakai (dihapus)
  if (it.kind === "coin" || it.kind === "bar") {
    const m = multiplier(s.combo), v = ITEM[it.kind].value * m;
    s.score += v; s.combo++; s.bestCombo = Math.max(s.bestCombo, s.combo);
    if (it.kind === "coin") s.coins++; else s.bars++;
    s.events.push({ type: it.kind, x: it.x, y: it.y, v, mult: m }); return true;
  }
  if (it.kind === "heart") {
    if (s.lives < CFG.LIVES) { s.lives++; s.events.push({ type: "life", x: it.x, y: it.y }); }
    else { s.score += 25; s.events.push({ type: "coin", x: it.x, y: it.y, v: 25, mult: 1 }); }
    return true;
  }
  if (s.inv > 0) return false;                       // kebal: rintangan lewat tanpa efek
  s.lives--; s.hits++; s.combo = 0; s.inv = CFG.INV;
  s.events.push({ type: "hit", x: it.x, y: it.y, kind: it.kind });
  if (s.lives <= 0) { s.lives = 0; s.status = "lost"; s.events.push({ type: "lost" }); }
  return true;
}

function sub(s, dt, dir, target) {
  s.t += dt; s.timeLeft = Math.max(0, CFG.ROUND - s.t);
  const L = levelOf(s.t); if (L > s.level) { s.level = L; s.events.push({ type: "level", level: L }); }
  if (target != null) { const d = target - s.px, m = CFG.DRAG_SPEED * dt; s.px += Math.abs(d) <= m ? d : Math.sign(d) * m; }
  else if (dir) s.px += dir * CFG.SPEED * dt;
  s.px = clamp(s.px, CFG.PW / 2, CFG.W - CFG.PW / 2);
  if (s.inv > 0) s.inv = Math.max(0, s.inv - dt);
  s.spawnT -= dt;
  while (s.spawnT <= 0) { spawn(s); s.spawnT += spawnGap(s.level) * (0.8 + 0.4 * s.rnd()); }
  const hb = hitbox(s.px), keep = [];
  for (const it of s.items) {
    it.y += it.vy * dt;
    if (s.status === "play" && circleRect(it.x, it.y, it.r, hb.x, hb.y, hb.w, hb.h) && collect(s, it)) continue;
    if (it.y - it.r > CFG.H) continue;               // lolos ke bawah
    keep.push(it);
  }
  s.items = keep;
  if (s.status === "play" && s.t >= CFG.ROUND) { s.status = "won"; s.timeLeft = 0; s.events.push({ type: "won" }); }
}

/* dir: -1/0/1 (keyboard/tombol), target: x logis (geser jari/mouse) atau null */
function step(s, dt, dir = 0, target = null) {
  if (s.status !== "play") return s;
  let rem = clamp(dt, 0, 0.25);
  while (rem > 1e-9 && s.status === "play") { const h = Math.min(rem, CFG.MAX_DT); sub(s, h, dir, target); rem -= h; }
  return s;
}
const stars = s => s.status !== "won" ? 0 : s.score >= STAR_AT[3] ? 3 : s.score >= STAR_AT[2] ? 2 : s.score >= STAR_AT[1] ? 1 : 0;
module.exports = { CFG, ITEM, STAR_AT, levelOf, fallSpeed, spawnGap, badChance, multiplier, circleRect, hitbox, createGold, step, stars };
