// GOLD HUNTER — arcade (canvas 2D). Logika di gold-logic.js (murni, dites di Node); file ini = tampilan + input + siklus hidup.
// Mode LATIHAN: tanpa Firebase / jaringan; hasil hanya LOKAL (core.store), bukan skor resmi.
// Mode RESMI (Tahap 4): sesi + seed dari server; permainan berjalan dengan langkah tetap 1/60 dtk dan input direkam, lalu server MEMUTAR ULANG seluruh permainan
// (logika gold-logic.js yang sama) untuk menghitung skor. Skor yang dikirim klien hanya pembanding, bukan sumber kebenaran.
import { createShell, store, ready } from "./core.js";
import { createOfficial } from "./official.js";
import * as L from "./gold-logic.js";
import { fmtClock, fmtNum, mulberry32 } from "./util.js";

const TICK = 1 / 60, MAX_TICKS = 3800;   // harus sama dengan server (netlify/lib/gc-games.js)
const ARROW = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? "m14 5-7 7 7 7" : "m10 5 7 7-7 7"}"/></svg>`;

export async function start(ctx) {
  await ready;
  const S = createShell({ host: ctx.host, id: "gold", title: "Gold Hunter", snd: ctx.snd, setSnd: ctx.setSnd, exit: ctx.exit, api: ctx.api });
  const off = createOfficial(S, "gold");
  S.stage.innerHTML = `<div class="gh-wrap"><canvas class="gh-cv" role="img" aria-label="Area permainan Gold Hunter"></canvas></div>
    <div class="gh-ctl"><button class="gh-b" type="button" data-d="-1" aria-label="Geser ke kiri">${ARROW(-1)}</button><button class="gh-b" type="button" data-d="1" aria-label="Geser ke kanan">${ARROW(1)}</button></div>`;
  S.hud.innerHTML = [["SKOR", "score", "0"], ["NYAWA", "lives", ""], ["WAKTU", "time", "1:00"], ["LEVEL", "level", "1"], ["KOMBO", "combo", "x1"]]
    .map(([l, k, v]) => `<div class="gx-hs"><small>${l}</small><b data-h="${k}">${v}</b></div>`).join("");
  const wrap = S.stage.querySelector(".gh-wrap"), cv = S.stage.querySelector(".gh-cv"), cx = cv.getContext("2d"), ctl = S.stage.querySelector(".gh-ctl");
  const H = k => S.hud.querySelector(`[data-h="${k}"]`), hudCache = {};
  const setH = (k, v, html) => { if (hudCache[k] !== v) { hudCache[k] = v; const e = H(k); if (html) e.innerHTML = v; else e.textContent = v; } };

  let sess = null, rec = null, acc = 0;
  let st = L.createGold(1), phase = "intro", k = 1, scale = 1, keyL = false, keyR = false, btnDir = 0, drag = null, ptr = null, cancelCd = null, bgT = 0, lastSeed = 0;
  const fx = { parts: [], texts: [], shake: 0, flash: 0, banner: null };
  const stars = (() => { const r = mulberry32(7); return Array.from({ length: 36 }, () => [r() * L.CFG.W, r() * L.CFG.H, 0.6 + r() * 1.4, 0.3 + r() * 0.6]); })();
  const skyline = (() => { const r = mulberry32(11); return Array.from({ length: 9 }, (_, i) => ({ x: 8 + i * 40, h: 60 + r() * 120, g: r() > 0.45, w: 14 })); })();

  /* ---------- ukuran kanvas (resize / rotasi) ---------- */
  function resize() {
    const r = wrap.getBoundingClientRect(); if (!r.width || !r.height) return;
    scale = Math.min(r.width / L.CFG.W, r.height / L.CFG.H);
    const cw = Math.max(1, Math.floor(L.CFG.W * scale)), ch = Math.max(1, Math.floor(L.CFG.H * scale)), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = cw + "px"; cv.style.height = ch + "px"; cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); k = cv.width / L.CFG.W;
    render();
  }
  S.on(window, "resize", resize); S.on(window, "orientationchange", () => S.later(resize, 200));
  if (typeof ResizeObserver !== "undefined") { const ro = new ResizeObserver(() => resize()); ro.observe(wrap); S.cleanup(() => ro.disconnect()); }

  /* ---------- input: geser (pointer), tombol sentuh, keyboard ---------- */
  const lx = e => { const r = cv.getBoundingClientRect(); return (e.clientX - r.left) / r.width * L.CFG.W; };
  S.on(cv, "pointerdown", e => { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch {} ptr = e.pointerId; drag = lx(e); });
  S.on(cv, "pointermove", e => { if (ptr === e.pointerId && drag != null) drag = lx(e); });
  const up = e => { if (ptr === e.pointerId) { ptr = null; drag = null; } };
  S.on(cv, "pointerup", up); S.on(cv, "pointercancel", up); S.on(cv, "lostpointercapture", up);
  S.on(cv, "contextmenu", e => e.preventDefault());
  ctl.querySelectorAll(".gh-b").forEach(b => {
    const d = +b.dataset.d, rel = () => { if (btnDir === d) btnDir = 0; b.classList.remove("is-on"); };
    S.on(b, "pointerdown", e => { e.preventDefault(); btnDir = d; b.classList.add("is-on"); try { b.setPointerCapture(e.pointerId); } catch {} });
    S.on(b, "pointerup", rel); S.on(b, "pointercancel", rel); S.on(b, "lostpointercapture", rel); S.on(b, "contextmenu", e => e.preventDefault());
  });
  const isL = e => e.key === "ArrowLeft" || e.key === "a" || e.key === "A", isR = e => e.key === "ArrowRight" || e.key === "d" || e.key === "D";
  S.on(document, "keydown", e => {
    if (isL(e)) { keyL = true; e.preventDefault(); } else if (isR(e)) { keyR = true; e.preventDefault(); }
    else if ((e.key === "p" || e.key === "P") && !e.repeat) { togglePause(); } else if (e.key === " " && phase === "play") e.preventDefault();
  });
  S.on(document, "keyup", e => { if (isL(e)) keyL = false; else if (isR(e)) keyR = false; });
  S.on(window, "blur", () => { keyL = keyR = false; btnDir = 0; });
  const clearInput = () => { keyL = keyR = false; btnDir = 0; drag = null; ptr = null; ctl.querySelectorAll(".gh-b").forEach(b => b.classList.remove("is-on")); };

  /* ---------- efek ---------- */
  const spark = (x, y, color, n) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 40 + Math.random() * 140; fx.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 0.5 + Math.random() * 0.3, max: 0.8, color, s: 1.5 + Math.random() * 2.5 }); } };
  const ftext = (x, y, txt, color) => fx.texts.push({ x, y, txt, color, life: 0.9 });
  const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };
  function fxStep(dt) {
    for (const p of fx.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
    fx.parts = fx.parts.filter(p => p.life > 0);
    for (const t of fx.texts) { t.life -= dt; t.y -= 38 * dt; } fx.texts = fx.texts.filter(t => t.life > 0);
    fx.shake = Math.max(0, fx.shake - dt); fx.flash = Math.max(0, fx.flash - dt * 1.6);
    if (fx.banner) { fx.banner.life -= dt; if (fx.banner.life <= 0) fx.banner = null; }
  }
  function drain() {
    for (const e of st.events) {
      if (e.type === "coin") { spark(e.x, e.y, "#ffd34d", 7); ftext(e.x, e.y - 10, "+" + e.v, e.mult > 1 ? "#7ad0ff" : "#ffe27a"); S.sfx("coin"); }
      else if (e.type === "bar") { spark(e.x, e.y, "#fff07a", 14); ftext(e.x, e.y - 10, "+" + e.v, "#fff07a"); S.sfx("bar"); }
      else if (e.type === "life") { spark(e.x, e.y, "#ff5a7a", 10); ftext(e.x, e.y - 10, "+1 ♥", "#ff8aa0"); S.sfx("life"); }
      else if (e.type === "hit") { fx.shake = 0.35; fx.flash = 0.55; spark(e.x, e.y, e.kind === "bomb" ? "#ff8a1f" : "#b8bfd8", 16); S.sfx("hit"); buzz(60); }
      else if (e.type === "level") { fx.banner = { txt: "LEVEL " + e.level, life: 1.3 }; S.sfx("level"); }
      else if (e.type === "won") finish("won");
      else if (e.type === "lost") finish("lost");
    }
    st.events.length = 0;
  }

  /* ---------- gambar ---------- */
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  function drawItem(c, it, t) {
    const x = it.x, y = it.y, r = it.r;
    if (it.kind === "coin") {
      const sq = 0.25 + 0.75 * Math.abs(Math.cos(t * 5 + it.id)), w = r * sq;
      c.fillStyle = "#b4600a"; c.beginPath(); c.ellipse(x, y, w + 1.5, r + 1.5, 0, 0, 6.283); c.fill();
      const g = c.createLinearGradient(x, y - r, x, y + r); g.addColorStop(0, "#fff07a"); g.addColorStop(0.5, "#ffc21f"); g.addColorStop(1, "#e07a00");
      c.fillStyle = g; c.beginPath(); c.ellipse(x, y, w, r, 0, 0, 6.283); c.fill();
      if (sq > 0.55) { c.fillStyle = "#b4600a"; c.font = "bold " + Math.round(r * 1.1) + "px Arial"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("$", x, y + 1); }
    } else if (it.kind === "bar") {
      c.fillStyle = "#8a5200"; c.beginPath(); c.moveTo(x - 20, y + 11); c.lineTo(x - 13, y - 11); c.lineTo(x + 13, y - 11); c.lineTo(x + 20, y + 11); c.closePath(); c.fill();
      const g = c.createLinearGradient(x, y - 10, x, y + 10); g.addColorStop(0, "#fff7a0"); g.addColorStop(1, "#e8a010");
      c.fillStyle = g; c.beginPath(); c.moveTo(x - 18, y + 9); c.lineTo(x - 11.5, y - 9); c.lineTo(x + 11.5, y - 9); c.lineTo(x + 18, y + 9); c.closePath(); c.fill();
      c.fillStyle = "rgba(255,255,255,.6)"; c.fillRect(x - 8, y - 6, 12, 3);
      c.fillStyle = "#a86400"; c.font = "bold 9px Arial"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("AU", x, y + 3);
    } else if (it.kind === "heart") {
      c.fillStyle = "#ff3b5f"; c.beginPath(); c.moveTo(x, y + 12); c.bezierCurveTo(x - 20, y - 2, x - 12, y - 16, x, y - 6); c.bezierCurveTo(x + 12, y - 16, x + 20, y - 2, x, y + 12); c.fill();
      c.fillStyle = "rgba(255,255,255,.55)"; c.beginPath(); c.ellipse(x - 6, y - 6, 3, 2, -0.6, 0, 6.283); c.fill();
    } else {
      c.save(); c.shadowColor = "rgba(255,60,80,.9)"; c.shadowBlur = 10;
      if (it.kind === "rock") {
        c.fillStyle = "#7d849e"; c.beginPath(); c.moveTo(x - 15, y + 8); c.lineTo(x - 11, y - 9); c.lineTo(x + 2, y - 15); c.lineTo(x + 14, y - 6); c.lineTo(x + 15, y + 9); c.closePath(); c.fill(); c.shadowBlur = 0;
        c.fillStyle = "#59607a"; c.beginPath(); c.moveTo(x + 2, y - 15); c.lineTo(x + 14, y - 6); c.lineTo(x + 15, y + 9); c.lineTo(x + 3, y + 3); c.closePath(); c.fill();
        c.strokeStyle = "#3b4058"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x - 6, y - 4); c.lineTo(x + 1, y + 4); c.stroke();
      } else {
        c.fillStyle = "#1a1d2e"; c.beginPath(); c.arc(x, y + 2, r - 1, 0, 6.283); c.fill(); c.shadowBlur = 0;
        c.strokeStyle = "#ff4a5e"; c.lineWidth = 2; c.stroke();
        c.fillStyle = "rgba(255,255,255,.35)"; c.beginPath(); c.ellipse(x - 5, y - 3, 4, 2.5, -0.6, 0, 6.283); c.fill();
        c.strokeStyle = "#c8a46a"; c.lineWidth = 2; c.beginPath(); c.moveTo(x + 2, y - 12); c.quadraticCurveTo(x + 8, y - 20, x + 13, y - 17); c.stroke();
        c.fillStyle = Math.sin(t * 30) > 0 ? "#ffd34d" : "#ff7a1f"; c.beginPath(); c.arc(x + 13, y - 17, 3, 0, 6.283); c.fill();
      }
      c.restore();
    }
  }
  function drawPlayer(c, px, t, inv) {
    const y = L.CFG.PY, bob = Math.sin(t * 10) * 1.2;
    c.save(); if (inv > 0 && Math.floor(inv * 12) % 2 === 0) c.globalAlpha = 0.35;
    c.fillStyle = "#2b63d8"; rr(c, px - 14, y + 30 + bob, 28, 24, 8); c.fill();
    c.fillStyle = "#ffc21f"; c.fillRect(px - 6, y + 30 + bob, 4, 16); c.fillRect(px + 2, y + 30 + bob, 4, 16);
    c.fillStyle = "#ffcf9e"; c.beginPath(); c.arc(px, y + 28 + bob, 11, 0, 6.283); c.fill();
    c.fillStyle = "#3a2a1a"; c.fillRect(px - 5, y + 27 + bob, 2.6, 2.6); c.fillRect(px + 3, y + 27 + bob, 2.6, 2.6);
    c.strokeStyle = "#a8522a"; c.lineWidth = 1.6; c.beginPath(); c.arc(px, y + 31 + bob, 4, 0.2, Math.PI - 0.2); c.stroke();
    c.fillStyle = "#ffc21f"; c.beginPath(); c.arc(px, y + 24 + bob, 12, Math.PI, 0); c.closePath(); c.fill();
    c.fillStyle = "#e69400"; c.fillRect(px - 13, y + 23 + bob, 26, 3);
    c.fillStyle = "#fff6b0"; c.beginPath(); c.arc(px, y + 15 + bob, 3.2, 0, 6.283); c.fill();
    c.strokeStyle = "#2b63d8"; c.lineWidth = 4; c.lineCap = "round"; c.beginPath(); c.moveTo(px - 12, y + 36 + bob); c.lineTo(px - 21, y + 14); c.moveTo(px + 12, y + 36 + bob); c.lineTo(px + 21, y + 14); c.stroke();
    const g = c.createLinearGradient(px, y + 8, px, y + 20); g.addColorStop(0, "#fff07a"); g.addColorStop(1, "#d9780a");
    c.fillStyle = g; c.beginPath(); c.moveTo(px - 27, y + 10); c.lineTo(px + 27, y + 10); c.lineTo(px + 20, y + 19); c.lineTo(px - 20, y + 19); c.closePath(); c.fill();
    c.strokeStyle = "#8a4a00"; c.lineWidth = 1.5; c.stroke();
    c.restore();
  }
  function render() {
    const c = cx, W = L.CFG.W, Hh = L.CFG.H, t = st.t;
    c.setTransform(k, 0, 0, k, 0, 0); c.save();
    if (fx.shake > 0) { const m = fx.shake * 16; c.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m); }
    const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, "#1a0f55"); g.addColorStop(0.62, "#2a1a86"); g.addColorStop(1, "#0b1237");
    c.fillStyle = g; c.fillRect(-20, -20, W + 40, Hh + 40);
    c.fillStyle = "#fff"; for (const s of stars) { c.globalAlpha = s[3] * (0.6 + 0.4 * Math.sin(bgT * 2 + s[0])); c.fillRect(s[0], (s[1] + bgT * 6 * s[2]) % Hh, s[2], s[2]); } c.globalAlpha = 1;
    for (const b of skyline) { const col = b.g ? "rgba(32,212,107,.14)" : "rgba(255,64,88,.14)"; c.fillStyle = col; c.fillRect(b.x, Hh - 12 - b.h, b.w, b.h); c.fillRect(b.x + b.w / 2 - 1, Hh - 12 - b.h - 14, 2, b.h + 28); }
    c.fillStyle = "#4a2a0a"; c.fillRect(0, Hh - 12, W, 12); c.fillStyle = "#ffc21f"; c.fillRect(0, Hh - 12, W, 2);
    for (const it of st.items) drawItem(c, it, bgT);
    drawPlayer(c, st.px, bgT, st.inv);
    for (const p of fx.parts) { c.globalAlpha = Math.max(0, Math.min(1, p.life / p.max)); c.fillStyle = p.color; c.beginPath(); c.arc(p.x, p.y, p.s, 0, 6.283); c.fill(); } c.globalAlpha = 1;
    c.font = "bold 16px Arial"; c.textAlign = "center"; c.textBaseline = "middle";
    for (const tx of fx.texts) { c.globalAlpha = Math.min(1, tx.life * 2); c.fillStyle = "rgba(0,0,0,.55)"; c.fillText(tx.txt, tx.x + 1, tx.y + 1); c.fillStyle = tx.color; c.fillText(tx.txt, tx.x, tx.y); } c.globalAlpha = 1;
    if (fx.banner) { c.globalAlpha = Math.min(1, fx.banner.life); c.font = "900 34px Arial"; c.lineWidth = 6; c.strokeStyle = "#2a1000"; c.strokeText(fx.banner.txt, W / 2, 150); c.fillStyle = "#ffc21f"; c.fillText(fx.banner.txt, W / 2, 150); c.globalAlpha = 1; }
    c.restore();
    if (fx.flash > 0) { c.fillStyle = `rgba(255,40,60,${Math.min(0.5, fx.flash) * 0.6})`; c.fillRect(0, 0, W, Hh); }
  }
  function hud() {
    setH("score", fmtNum(st.score)); setH("time", fmtClock(st.timeLeft)); setH("level", String(st.level));
    setH("combo", "x" + L.multiplier(st.combo) + (st.combo > 1 ? " · " + st.combo : ""));
    setH("lives", Array.from({ length: L.CFG.LIVES }, (_, i) => `<i class="${i < st.lives ? "is-on" : ""}">♥</i>`).join(""), true);
    if (hudCache.livesLbl !== st.lives) { hudCache.livesLbl = st.lives; H("lives").setAttribute("aria-label", st.lives + " nyawa"); }
  }

  /* ---------- alur permainan ---------- */
  const loop = S.loop(dt => {
    bgT += dt;
    if (phase === "play") { const dir = (keyR ? 1 : 0) - (keyL ? 1 : 0) || btnDir; if (rec) stepOfficial(dt, dir); else L.step(st, dt, dir, drag); drain(); }
    fxStep(dt); render(); hud();
  });
  /* ---------- mode RESMI: langkah tetap 1/60 dtk + perekam input (dikirim ke server untuk diputar ulang) ---------- */
  function stepOfficial(dt, dir) {
    acc += dt;
    for (let g = 0; g < 4 && acc >= TICK - 1e-9 && st.status === "play" && rec.n < MAX_TICKS; g++) {
      const tx = drag == null ? -1 : Math.max(0, Math.min(L.CFG.W, Math.round(drag)));   // posisi dibulatkan: yang dimainkan = yang direkam
      if (dir !== rec.ld || tx !== rec.lt) { rec.log.push(rec.n - rec.lc, dir, tx); rec.lc = rec.n; rec.ld = dir; rec.lt = tx; }
      rec.n++; L.step(st, TICK, dir, tx < 0 ? null : tx); acc -= TICK;
    }
    if (acc > 4 * TICK) acc = 0;
  }
  function showIntro() {
    sess = null; rec = null; acc = 0;
    phase = "intro"; S.setPausable(false); clearInput();
    S.intro({ title: "Gold Hunter", tag: "Tangkap emas, hindari rintangan.",
      how: ["<b>Geser</b> jari/mouse di area game, atau pakai tombol ◀ ▶ / tombol panah / A-D.",
        "Tangkap <b>koin</b> (+10) dan <b>batangan emas</b> (+50). Koleksi beruntun menaikkan pengali poin hingga x3.",
        "Hindari <b>batu</b> dan <b>bom</b>. Kamu punya 3 nyawa; ♥ menambah 1 nyawa.",
        "Bertahan <b>60 detik</b> untuk menang. Level naik tiap 12 detik dan permainan makin cepat.",
        "Jeda: tombol ⏸ di atas, atau tombol P / Esc."],
      note: "Mode latihan: skor hanya tersimpan di perangkat ini, tidak masuk leaderboard, dan tidak mengubah MSFX Points.",
      noteOfficial: "Mode Resmi: gerakanmu direkam dan diputar ulang server untuk memverifikasi skor. Hanya skor terverifikasi yang resmi dan memberi XP (maks 300 XP/hari, 5 permainan berXP/hari). Jeda tetap boleh; XP terpisah dari MSFX Points.", start: "Mulai Bermain" }, () => startRound());
    render(); hud();
  }
  function startRound(seed) {
    if (cancelCd) { cancelCd(); cancelCd = null; }
    if (seed == null && off.on) return startOfficial();
    beginRound(seed, null);
  }
  async function startOfficial() {
    loop.stop(); clearInput(); phase = "wait"; S.setPausable(false); sess = null; rec = null;
    const d = await off.begin({ retry: startOfficial, practice: () => beginRound(null, null), back: showIntro });
    if (!d || S.dead) return;
    beginRound(d.challenge.seed, d);
  }
  function beginRound(seed, official) {
    lastSeed = seed != null ? seed : ((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0) || 1;
    sess = official || null; rec = official ? { n: 0, log: [], ld: 0, lt: -1, lc: 0 } : null; acc = 0;
    st = L.createGold(lastSeed); fx.parts = []; fx.texts = []; fx.shake = 0; fx.flash = 0; fx.banner = null; clearInput();
    phase = "count"; S.setPausable(false); S.hide(); loop.start(); render(); hud();
    cancelCd = S.countdown(() => { cancelCd = null; phase = "play"; S.setPausable(true); });
  }
  function pause() {
    if (phase !== "play") return; phase = "pause"; clearInput(); loop.stop(); render();
    S.pauseMenu({ resume, again: () => startRound() });
  }
  function resume() { if (phase !== "pause") return; S.hide(); acc = 0; phase = "play"; loop.start(); }
  function togglePause() { if (phase === "play") pause(); else if (phase === "pause") resume(); }
  function finish(kind) {
    if (phase === "over") return; phase = "over"; clearInput(); S.setPausable(false); S.sfx(kind === "won" ? "win" : "lose");
    S.later(() => {
      loop.stop(); render(); hud();
      const n = L.stars(st), r = store.add("gold", { score: st.score, level: st.level, res: kind }), offl = !!(sess && rec), mine = sess;
      S.result({ cls: kind, title: kind === "won" ? "MENANG!" : "GAME OVER", score: fmtNum(st.score), isNew: offl ? false : r.isNew, scoreLabel: offl ? "Skor lokal (belum resmi)" : "Skor", official: offl ? mine.sid : false,
        rows: [["Level dicapai", st.level], ["Koin", st.coins], ["Batangan emas", st.bars], ["Kombo terbaik", st.bestCombo], ["Waktu bertahan", Math.floor(st.t) + " dtk"],
          ["Bintang", kind === "won" ? "★".repeat(n) + "☆".repeat(3 - n) : "–"], ["Rekor lokal", fmtNum(r.best)]] }, Object.assign({ again: () => startRound() }, off.acts()));
      if (offl) off.submit(sess, { n: rec.n, log: rec.log, c: { score: st.score, st: kind } }, { verified: d => S.scoreSet("Skor resmi (diverifikasi server)", fmtNum(d.score), mine.sid) });
    }, 650);
  }
  S.onPause = togglePause;
  S.onHidden = () => { if (phase === "play") pause(); else if (phase === "count") { if (cancelCd) { cancelCd(); cancelCd = null; } loop.stop(); showIntro(); } };
  S.el.__g = { get state() { return st; }, get phase() { return phase; }, get seed() { return lastSeed; }, get official() { return !!sess; }, get rec() { return rec; }, restart: startRound, pause, resume, get loopRunning() { return loop.running; } };
  showIntro(); resize(); S.paintSnd();
  return {
    esc() { if (S.dead) return; if (phase === "play") pause(); else if (phase === "pause") resume(); else ctx.exit(); },
    destroy() { S.destroy(); }
  };
}
