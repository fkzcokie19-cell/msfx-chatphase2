// REACTION RUSH — game kecepatan reaksi. Logika & penilaian: rush-logic.js (murni, dites di Node). File ini = tampilan + input + siklus hidup.
// Mode LATIHAN: tanpa Firebase / jaringan; hasil hanya LOKAL, bukan skor resmi.
// Mode RESMI (Tahap 4): seed dari server; setiap pemanggilan logika (spawn/shown/tap/miss/jeda) dicatat dengan waktu BULAT (ms sejak mulai) — nilai yang SAMA yang dipakai
// logika — lalu server memutar ulang urutan itu. Batas jujur: waktu diukur di perangkat pemain, jadi server hanya bisa mengecek kewajaran, bukan membuktikan manusia (kepercayaan "rendah").
import { createShell, store, ready } from "./core.js";
import { createOfficial } from "./official.js";
import * as R from "./rush-logic.js";
import { fmtNum } from "./util.js";

export async function start(ctx) {
  await ready;
  const S = createShell({ host: ctx.host, id: "rush", title: "Reaction Rush", snd: ctx.snd, setSnd: ctx.setSnd, exit: ctx.exit, api: ctx.api });
  const off = createOfficial(S, "rush");
  S.hud.innerHTML = [["WAKTU", "time", "0:30"], ["SKOR", "score", "0"], ["HIT", "hits", "0"], ["SALAH", "err", "0"], ["AKURASI", "acc", "–"]].map(([l, k, v]) => `<div class="gx-hs"><small>${l}</small><b data-h="${k}">${v}</b></div>`).join("");
  S.stage.innerHTML = `<div class="rr-root"><div class="rr-board" role="group" aria-label="Papan target 3 kali 3">${Array.from({ length: R.CFG.CELLS }, (_, i) => `<button class="rr-c" type="button" data-c="${i}" aria-label="Sel ${i + 1}"><i class="rr-t" aria-hidden="true"></i></button>`).join("")}</div>
    <p class="rr-hint" id="rr-hint">Ketuk target emas secepat mungkin</p></div>`;
  const board = S.stage.querySelector(".rr-board"), cells = [...board.querySelectorAll(".rr-c")], hint = S.stage.querySelector("#rr-hint");
  const H = k => S.hud.querySelector(`[data-h="${k}"]`), cache = {};
  const setH = (k, v) => { if (cache[k] !== v) { cache[k] = v; H(k).textContent = v; } };

  let st = R.createRush(1), phase = "intro", cancelCd = null, pendingShown = null, avgNow = 0, sess = null, rec = null;
  /* jam permainan: mode Resmi = bilangan bulat ms sejak mulai (dicatat & diputar ulang server); latihan = performance.now() seperti semula */
  const now = () => rec ? Math.round(performance.now() - rec.t0) : performance.now();
  const newRec = () => ({ t0: performance.now(), ev: [], last: 0, end: 0, add(e) { this.ev.push(e); const t = e[e.length - 1]; if (t > this.last) this.last = t; } });
  const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return "0:" + (s < 10 ? "0" : "") + s; };

  function hud(t) {
    const sm = R.stats(st);
    setH("time", clock(st.status === "run" ? R.timeLeft(st, t) : st.remain)); setH("score", fmtNum(st.score)); setH("hits", String(st.hits)); setH("err", String(st.misses + st.errors));
    setH("acc", st.hits + st.misses + st.errors ? sm.acc + "%" : "–");
  }
  function clearTarget() { cells.forEach(c => c.classList.remove("is-on")); pendingShown = null; }
  function fxCell(i, cls, txt) {
    const c = cells[i]; if (!c) return; c.classList.add(cls); S.later(() => c.classList.remove(cls), 380);
    if (txt) { const e = document.createElement("em"); e.className = "rr-f"; e.textContent = txt; c.appendChild(e); S.later(() => e.remove(), 800); }
  }
  function boardErr() { board.classList.add("is-err"); S.later(() => board.classList.remove("is-err"), 260); }

  /* tampilkan target, lalu tandai "sudah terlihat" setelah benar-benar dicat (2x rAF) -> baru sah diketuk */
  function showTarget(i) {
    cells[i].classList.add("is-on"); const tgt = st.target;
    pendingShown = requestAnimationFrame(() => { pendingShown = requestAnimationFrame(() => { pendingShown = null; if (!S.dead && st.target === tgt) { const t = now(); if (R.shown(st, t) && rec) rec.add(["w", t]); } }); });
  }
  const loop = S.loop(() => {
    const t = now(); const ev = R.tick(st, t);
    for (const e of ev) {
      if (e.type === "spawn") { if (rec) rec.add(["s", e.cell, t]); showTarget(e.cell); }
      else if (e.type === "miss") { if (rec) rec.add(["m", e.cell, t]); cells[e.cell].classList.remove("is-on"); fxCell(e.cell, "is-miss", "Terlewat"); S.sfx("bad"); }
      else if (e.type === "done") { if (rec) rec.end = t; finish(); return; }
    }
    hud(t);
  });

  /* ketukan: pointerdown (tanpa jeda 300 ms ala click). Waktu memakai e.timeStamp bila setara performance.now() */
  S.on(board, "pointerdown", e => {
    const c = e.target.closest(".rr-c"); e.preventDefault(); if (!c || phase !== "play") return;
    let t = e.timeStamp; const pn = performance.now(); if (!(t > 0 && t < 1e11)) t = pn; if (t > pn + 50) t = pn;
    if (rec) t = Math.max(Math.round(t - rec.t0), rec.last - 50);       // bulat; tidak lebih awal dari catatan terakhir (toleransi urutan di server 60 ms)
    const r = R.tap(st, +c.dataset.c, t), i = +c.dataset.c;
    if (rec && r.type !== "ignored") rec.add(["t", i, t]);
    if (r.type === "hit") { cells[i].classList.remove("is-on"); fxCell(i, "is-hit", "+" + r.pts + " · " + Math.round(r.rt) + " ms"); S.sfx("coin"); }
    else if (r.type === "wrong" || r.type === "early") { fxCell(i, "is-miss", r.type === "early" ? "Terlalu cepat" : "Salah"); boardErr(); S.sfx("hit"); try { navigator.vibrate && navigator.vibrate(40); } catch {} }
    hud(t);
  });
  S.on(board, "contextmenu", e => e.preventDefault());
  S.on(document, "keydown", e => {   // keyboard (desktop): tombol 1-9 = sel papan menurut urutan baca (kiri ke kanan, atas ke bawah)
    if (phase !== "play" || !/^[1-9]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); cells[+e.key - 1].dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  });

  function showIntro() {
    phase = "intro"; sess = null; rec = null; S.setPausable(false); clearTarget(); st = R.createRush(1); hud(0);
    S.intro({ title: "Reaction Rush", tag: "Uji kecepatan dan akurasimu.",
      how: ["Target emas muncul di salah satu dari 9 sel. <b>Ketuk secepat mungkin</b>.", "Waktu reaksi dihitung sejak target benar-benar tampil. Makin cepat, makin tinggi poin (100–200).",
        "Ketuk sel yang salah atau saat belum ada target = <b>kesalahan</b> (−30 poin, tidak dihitung hit).", "Target yang dibiarkan terlalu lama menghilang dan dihitung meleset. Target makin cepat hilang seiring skormu.",
        "Pertandingan 30 detik. Jika aplikasi ke background, permainan otomatis dijeda. Keyboard: tombol 1-9."],
      note: "Mode latihan: hasil hanya tersimpan di perangkat ini dan bukan skor resmi.",
      noteOfficial: "Mode Resmi: urutan target & ketukanmu dicatat dan dicek server. Waktu reaksi diukur di perangkatmu, jadi verifikasinya berkepercayaan RENDAH (server hanya memeriksa kewajaran). Hanya hasil terverifikasi yang memberi XP (maks 300 XP/hari, 5 permainan berXP/hari).", start: "Mulai Bermain" }, () => startRound());
  }
  function startRound() {
    if (cancelCd) { cancelCd(); cancelCd = null; } loop.stop(); clearTarget();
    if (off.on) return startOfficial();
    beginRound(null);
  }
  async function startOfficial() {
    phase = "wait"; S.setPausable(false); sess = null; rec = null; hint.textContent = "Menyiapkan sesi…";
    const d = await off.begin({ retry: startOfficial, practice: () => beginRound(null), back: showIntro });
    if (!d || S.dead) return;
    beginRound(d);
  }
  function beginRound(d) {
    sess = d || null; rec = null;
    st = R.createRush(d ? d.challenge.seed : (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0 || 1); phase = "count"; S.setPausable(false); S.hide(); hud(0); hint.textContent = "Bersiap…";
    cancelCd = S.countdown(() => { cancelCd = null; phase = "play"; if (sess) { rec = newRec(); R.begin(st, 0); } else R.begin(st, now()); S.setPausable(true); hint.textContent = "Ketuk target emas!"; loop.start(); });
  }
  function pause() {
    if (phase !== "play") return; const t = now(); R.pause(st, t); if (rec) rec.add(["p", t]); phase = "pause"; loop.stop(); clearTarget(); S.setPausable(false); hud(t);
    S.pauseMenu({ resume, again: () => startRound() });
  }
  function resume() { if (phase !== "pause") return; S.hide(); const t = now(); R.resume(st, t); if (rec) rec.add(["r", t]); phase = "play"; S.setPausable(true); loop.start(); }
  function finish() {
    if (phase !== "play") return; phase = "over"; loop.stop(); clearTarget(); S.setPausable(false); hud(0); setH("time", "0:00"); hint.textContent = "Selesai";
    const sm = R.stats(st), r = store.add("rush", { score: st.score, hits: st.hits, acc: sm.acc }), offl = !!(sess && rec), mine = sess;
    S.sfx(st.hits ? "win" : "lose");
    S.result({ cls: st.hits >= 10 ? "won" : "", title: sm.avg && sm.avg < 450 ? "Refleks kilat!" : "Selesai!", score: fmtNum(st.score), isNew: offl ? false : r.isNew, scoreLabel: offl ? "Skor lokal (belum resmi)" : "Skor", official: offl ? mine.sid : false,
      rows: [["Hit", st.hits], ["Meleset (target hilang)", st.misses], ["Salah ketuk", st.errors], ["Akurasi", sm.acc + "%"], ["Rata-rata reaksi", st.hits ? Math.round(sm.avg) + " ms" : "–"], ["Reaksi tercepat", st.hits ? Math.round(sm.best) + " ms" : "–"], ["Rekor lokal", fmtNum(r.best)]] }, Object.assign({ again: () => startRound() }, off.acts()));
    if (offl) off.submit(sess, { ev: rec.ev, end: rec.end, c: { score: st.score, hits: st.hits, miss: st.misses, err: st.errors } }, { verified: d => S.scoreSet("Skor resmi (diverifikasi server)", fmtNum(d.score), mine.sid) });
  }
  S.onPause = pause;
  S.onHidden = () => { if (phase === "play") pause(); else if (phase === "count") { if (cancelCd) { cancelCd(); cancelCd = null; } showIntro(); } };
  S.cleanup(() => { if (pendingShown) cancelAnimationFrame(pendingShown); });
  S.el.__g = { get state() { return st; }, get phase() { return phase; }, get official() { return !!sess; }, get rec() { return rec; }, restart: startRound, pause, resume, get loopRunning() { return loop.running; } };
  showIntro(); S.paintSnd();
  return {
    esc() { if (S.dead) return; if (phase === "play") pause(); else if (phase === "pause") resume(); else ctx.exit(); },
    destroy() { S.destroy(); }
  };
}
