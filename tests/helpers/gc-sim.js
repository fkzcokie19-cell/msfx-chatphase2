// Simulator "klien jujur" untuk tes: menghasilkan log yang SAMA formatnya dengan yang dicatat game di browser, memakai logika bersama (netlify/lib/gc-shared).
// Dipakai tes backend. (Tes browser memakai game ASLI di Chromium dan mengirim log aslinya ke handler ASLI.)
"use strict";
const path = require("path");
const sh = f => require(path.join(__dirname, "..", "..", "netlify", "lib", "gc-shared", f));
const G = sh("gold-logic.js"), R = sh("rush-logic.js");

/* ---------- Gold Hunter: ctrl(state, tick) -> {dir, tx} ---------- */
function goldRun(seed, ctrl, maxTicks = 3800) {
  const s = G.createGold(seed), log = []; let ld = 0, lt = -1, lc = 0, k = 0;
  while (s.status === "play" && k < maxTicks) {
    const c = ctrl(s, k) || {}, dir = c.dir || 0, tx = c.tx == null ? -1 : Math.max(0, Math.min(G.CFG.W, Math.round(c.tx)));
    if (dir !== ld || tx !== lt) { log.push(k - lc, dir, tx); lc = k; ld = dir; lt = tx; }
    G.step(s, 1 / 60, dir, tx < 0 ? null : tx); k++;
  }
  return { n: k, log, c: { score: s.score, st: s.status }, s };
}
const goldIdle = () => ({ dir: 0, tx: null });
// "bot" mengejar item baik terdekat yang masih bisa dicapai & menghindari rintangan (informasi sempurna)
const goldBot = (s) => {
  let best = null, bd = 1e9;
  for (const it of s.items) { if (it.y < 0) continue; const bad = G.ITEM[it.kind].bad, d = (G.CFG.PY - it.y) / it.vy + Math.abs(it.x - s.px) / 400; if (!bad && d < bd) { bd = d; best = it; } }
  let tx = best ? best.x : G.CFG.W / 2;
  for (const it of s.items) if (G.ITEM[it.kind].bad && it.y > G.CFG.PY - 140 && it.y < G.CFG.PY + 20 && Math.abs(it.x - tx) < 40) tx = it.x > tx ? tx - 55 : tx + 55;
  return { tx };
};
const goldWiggle = (s, k) => ({ dir: Math.floor(k / 40) % 2 ? 1 : -1 });

/* ---------- Reaction Rush: meniru loop klien (frame 16 ms, shown setelah 2 frame) ----------
   policy(info) -> null | {at: ms relatif sejak shown, cell?}  ; extras: ketukan tambahan [{t, cell}] */
function rushRun(seed, policy, opt = {}) {
  const T0 = opt.t0 == null ? 10000 : opt.t0, FR = opt.frame || 16, s = R.createRush(seed), ev = []; R.begin(s, T0);
  let t = T0, pend = null, tapAt = null, tapCell = 0, endT = 0, guard = 0, extra = (opt.extra || []).slice().sort((a, b) => a.t - b.t);
  const pauseAt = opt.pauseAt == null ? null : opt.pauseAt; let paused = false, pausedDone = false;
  while (guard++ < 5000) {
    t += FR; const rel = t - T0;
    if (pauseAt != null && !pausedDone && !paused && rel >= pauseAt) { R.pause(s, t); ev.push(["p", rel]); paused = true; pend = null; tapAt = null; continue; }
    if (paused) { if (rel >= pauseAt + 1500) { R.resume(s, t); ev.push(["r", rel]); paused = false; pausedDone = true; } continue; }
    for (const e of R.tick(s, t)) {
      if (e.type === "spawn") { ev.push(["s", e.cell, rel]); pend = { f: 2, tg: s.target }; }
      else if (e.type === "miss") { ev.push(["m", e.cell, rel]); tapAt = null; }
      else if (e.type === "done") { endT = rel; }
    }
    if (endT) break;
    if (pend && --pend.f <= 0) { if (s.target === pend.tg) { R.shown(s, t); ev.push(["w", rel]); const p = policy({ cell: s.target.cell, hits: s.hits, rnd: opt.rnd }); tapAt = p ? t + p.at : null; tapCell = p && p.cell != null ? p.cell : s.target.cell; } pend = null; }
    while (extra.length && extra[0].t <= rel) { const x = extra.shift(), r = R.tap(s, x.cell, t); if (r.type !== "ignored") ev.push(["t", x.cell, rel]); }
    if (tapAt != null && t >= tapAt) { const r = R.tap(s, tapCell, t); if (r.type !== "ignored") ev.push(["t", tapCell, rel]); tapAt = null; }
  }
  return { ev, end: endT, c: { score: s.score, hits: s.hits, miss: s.misses, err: s.errors }, s };
}
// pemain manusia kira-kira: waktu reaksi acak 230–420 ms, kadang tidak menekan
const humanPolicy = (rnd) => info => rnd() < 0.08 ? null : { at: 230 + Math.floor(rnd() * 190) };

module.exports = { goldRun, goldIdle, goldBot, goldWiggle, rushRun, humanPolicy, G, R };
