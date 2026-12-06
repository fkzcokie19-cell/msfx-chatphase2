// MARKET CHALLENGE — latihan membaca grafik dengan skenario SIMULASI. Data: market-data.js, logika: market-logic.js (murni, dites di Node).
// Semua harga fiktif ("unit SIM"), bukan harga live. Tanpa transaksi broker, tanpa deposit, tanpa janji keuntungan.
// Mode LATIHAN: skenario dibangun di perangkat (tanpa jaringan), hasil hanya LOKAL.
// Mode RESMI (Tahap 4): skenario SIMULASI diacak & dibuat server; hasil (candle berikutnya, jawaban, penjelasan) disembunyikan di server sampai pilihanmu dikirim; waktu keputusan diukur SERVER,
// jadi jeda dinonaktifkan. Tetap simulasi: tanpa transaksi broker/uang sungguhan.
import { createShell, store, ready } from "./core.js";
import { createOfficial } from "./official.js";
import { SPECS, LABEL } from "./market-data.js";
import * as M from "./market-logic.js";
import { esc, fmtNum } from "./util.js";

const NAME = { NAIK: "Naik", DATAR: "Datar", TURUN: "Turun" };

export async function start(ctx) {
  await ready;
  const S = createShell({ host: ctx.host, id: "mkt", title: "Market Challenge", snd: ctx.snd, setSnd: ctx.setSnd, exit: ctx.exit, api: ctx.api });
  const off = createOfficial(S, "mkt");
  S.hud.innerHTML = [["SKOR SESI", "score", "0"], ["PERCOBAAN", "n", "0"], ["BENAR", "ok", "0"]].map(([l, k, v]) => `<div class="gx-hs"><small>${l}</small><b data-h="${k}">${v}</b></div>`).join("");
  S.stage.innerHTML = `<div class="mc-root"><div class="mc-in" id="mc-in"></div></div>`;
  const box = S.stage.querySelector("#mc-in"), scroller = S.stage.querySelector(".mc-root"), H = k => S.hud.querySelector(`[data-h="${k}"]`);

  let osess = null, rid = 0;
  let phase = "intro", sc = null, revealN = 0, choice = null, remain = M.CFG.SECONDS, deadline = 0, timerId = null, revT = null, ro = null;
  const sess = { score: 0, n: 0, ok: 0 };
  let cv = null, cx = null;

  const hud = () => { H("score").textContent = fmtNum(sess.score); H("n").textContent = sess.n; H("ok").textContent = sess.ok; };
  const stopTimer = () => { if (timerId != null) { S.stopEvery(timerId); timerId = null; } };
  function paintTimer() {
    const f = Math.max(0, remain / M.CFG.SECONDS), bar = box.querySelector(".mc-tm i"), t = box.querySelector(".mc-tm span");
    if (bar) { bar.style.width = (f * 100) + "%"; bar.className = f < 0.25 ? "is-lo" : ""; } if (t) t.textContent = Math.ceil(remain);
  }
  function startTimer() {
    stopTimer(); deadline = performance.now() + remain * 1000;
    timerId = S.every(() => { remain = Math.max(0, (deadline - performance.now()) / 1000); paintTimer(); if (remain <= 0) decide(null); }, 100); paintTimer();
  }

  /* ---------- daftar skenario + riwayat ---------- */
  function histHTML() {
    const L = store.last("mkt");
    if (!L.length) return '<p class="mc-empty">Belum ada percobaan. Pilih skenario untuk mulai.</p>';
    return `<ol class="mc-hist">${L.map(h => { const s = SPECS.find(x => x.id === h.id); return `<li class="${h.ok ? "is-ok" : "is-bad"}"><b aria-label="${h.ok ? "Benar" : "Tidak tepat"}">${h.ok ? "✓" : "✗"}</b><div><span>${esc(s ? s.title : h.id)}</span><small>Tebakan: ${h.choice ? NAME[h.choice] : "— (waktu habis)"} · Hasil: ${NAME[h.outcome] || h.outcome}</small></div><em>${h.score ? "+" + h.score : "0"}</em></li>`; }).join("")}</ol>`;
  }
  function showList() {
    cancelAll(); phase = "list"; S.setPausable(false); S.hide(); sc = null; cv = null; cx = null;
    box.innerHTML = `<div class="mc-sim"><b>${LABEL}</b><span>Semua harga di game ini fiktif (unit SIM). Bukan harga live, bukan saran investasi, tanpa transaksi.</span></div>
      <h3 class="mc-h">Pilih Skenario</h3>
      <div class="mc-list">${SPECS.map(s => `<button class="mc-s" type="button" data-id="${s.id}"><span class="mc-s-t">${esc(s.title)}</span><span class="mc-s-m"><i class="mc-lv mc-lv-${s.level.toLowerCase()}">${s.level}</i><i class="mc-s-sim">${LABEL}</i></span></button>`).join("")}</div>
      <div class="gx-btns"><button class="gx-btn" type="button" data-rand>Skenario Acak</button></div>
      <h3 class="mc-h">Riwayat Percobaan <small>(tersimpan di perangkat ini)</small></h3>${histHTML()}`;
    hud(); scroller.scrollTop = 0;
  }

  /* ---------- grafik ---------- */
  function resizeCv() {
    if (!cv) return; const r = cv.getBoundingClientRect(); if (!r.width || !r.height) return; const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } draw();
  }
  function draw() {
    if (!cv || !sc) return; const c = cx, dpr = cv.width / cv.getBoundingClientRect().width || 1, W = cv.width / dpr, Ht = cv.height / dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, Ht);
    const data = sc.visible.concat(sc.future.slice(0, revealN)), b = M.bounds(data), pad = (b.hi - b.lo) * 0.1 || 1, lo = b.lo - pad, hi = b.hi + pad;
    const pl = 8, pr = 46, pt = 24, pb = 14, slots = M.CFG.VISIBLE + M.CFG.FUTURE, sw = (W - pl - pr) / slots, bw = Math.max(2, sw * 0.62), y = p => pt + (hi - p) / (hi - lo) * (Ht - pt - pb);
    const g = c.createLinearGradient(0, 0, 0, Ht); g.addColorStop(0, "#0e1846"); g.addColorStop(1, "#080d2c"); c.fillStyle = g; c.fillRect(0, 0, W, Ht);
    const fx = pl + M.CFG.VISIBLE * sw; c.fillStyle = "rgba(122,60,255,.10)"; c.fillRect(fx, pt - 6, slots * sw - M.CFG.VISIBLE * sw, Ht - pt - pb + 6);
    c.strokeStyle = "rgba(160,140,255,.5)"; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(fx, pt - 6); c.lineTo(fx, Ht - pb); c.stroke(); c.setLineDash([]);
    c.font = "10px Arial"; c.textAlign = "left"; c.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) { const p = lo + (hi - lo) * i / 4, yy = y(p); c.strokeStyle = "rgba(96,124,255,.16)"; c.beginPath(); c.moveTo(pl, yy); c.lineTo(W - pr, yy); c.stroke(); c.fillStyle = "#8f9bcb"; c.fillText(p.toFixed(1), W - pr + 5, yy); }
    data.forEach((k, i) => {
      const x = pl + i * sw + sw / 2, up = k.c >= k.o, col = up ? "#20d46b" : "#ff4058";
      c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 1.3; c.beginPath(); c.moveTo(x, y(k.h)); c.lineTo(x, y(k.l)); c.stroke();
      const t = y(Math.max(k.o, k.c)), h = Math.max(1.5, Math.abs(y(k.o) - y(k.c))); c.fillRect(x - bw / 2, t, bw, h);
    });
    const lc = sc.visible[sc.visible.length - 1].c; c.strokeStyle = "rgba(255,211,77,.7)"; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(pl, y(lc)); c.lineTo(W - pr, y(lc)); c.stroke(); c.setLineDash([]);
    c.fillStyle = "#ffd34d"; c.textAlign = "left"; c.fillText(lc.toFixed(1), W - pr + 5, y(lc) - 8);
    if (revealN === 0) { const zx = fx + (slots * sw - M.CFG.VISIBLE * sw) / 2; c.fillStyle = "rgba(220,225,255,.85)"; c.font = "bold 12px Arial"; c.textAlign = "center"; c.fillText("Apa yang", zx, Ht / 2 - 8); c.fillText("terjadi?", zx, Ht / 2 + 8); }
    c.save(); c.translate(W / 2 - 20, Ht / 2 + 10); c.rotate(-0.28); c.font = "900 38px Arial"; c.textAlign = "center"; c.fillStyle = "rgba(255,255,255,.055)"; c.fillText(LABEL, 0, 0); c.restore();
    c.font = "bold 10.5px Arial"; c.textAlign = "left"; c.fillStyle = "#cdd5ff"; c.fillText("GOLD-SIM · H1 · " + LABEL + " (bukan harga live)", pl + 2, 11);
  }

  /* ---------- main ---------- */
  function cancelAll() { stopTimer(); if (revT != null) { S.cancel(revT); revT = null; } if (ro) { ro.disconnect(); ro = null; } }
  function play(id) {
    cancelAll(); rid++; osess = null; const spec = SPECS.find(s => s.id === id) || SPECS[0]; sc = M.build(spec); mount();
  }
  /* mode Resmi: skenario dari server (hanya 40 candle terlihat; candle masa depan & jawaban belum ada di perangkat) */
  async function startOfficial() {
    cancelAll(); rid++; osess = null; sc = null; phase = "wait"; S.setPausable(false);
    const d = await off.begin({ retry: startOfficial, practice: () => showList(), back: showIntro });
    if (!d || S.dead) return;
    const c = d.challenge; osess = d; sc = { id: "srv", title: c.title, level: c.level, visible: c.visible, future: [], why: "" }; mount();
  }
  function mount() {
    revealN = 0; choice = null; remain = M.CFG.SECONDS; phase = "decide"; S.hide();
    const a = sc.visible[0].c, z = sc.visible[sc.visible.length - 1].c;
    box.innerHTML = `<div class="mc-top"><div><b>${esc(sc.title)}</b><small>${sc.level} · skenario ${LABEL}</small></div><span class="mc-sm">${LABEL}</span></div>
      <div class="mc-ch"><canvas class="mc-cv" role="img" aria-label="Grafik candlestick ${LABEL}: ${sc.visible.length} candle, harga simulasi bergerak dari ${a.toFixed(1)} ke ${z.toFixed(1)}."></canvas></div>
      <div class="mc-tm" role="timer" aria-label="Sisa waktu keputusan"><i style="width:100%"></i><span>${M.CFG.SECONDS}</span></div>
      <p class="mc-q" id="mc-q">Setelah ${M.CFG.FUTURE} candle berikutnya, apakah harga penutupan akan lebih tinggi (di atas +${M.CFG.THR}%), lebih rendah (di bawah −${M.CFG.THR}%), atau relatif datar (dalam ±${M.CFG.THR}%)?</p>
      <div class="mc-act" role="group" aria-labelledby="mc-q">${M.OPTIONS.map(([k, l, ic]) => `<button class="mc-o ${k.toLowerCase()}" type="button" data-o="${k}"><i aria-hidden="true">${ic}</i><span>${l}</span></button>`).join("")}</div>
      <div class="mc-res" hidden></div>`;
    cv = box.querySelector(".mc-cv"); cx = cv.getContext("2d"); S.setPausable(!osess); scroller.scrollTop = 0;
    if (typeof ResizeObserver !== "undefined") { ro = new ResizeObserver(() => resizeCv()); ro.observe(cv.parentElement); }
    resizeCv(); startTimer();
  }
  function decide(o) {
    if (phase !== "decide") return; stopTimer(); const left = Math.max(0, remain); choice = o; phase = "reveal"; S.setPausable(false); S.sfx("tap");
    box.querySelectorAll(".mc-o").forEach(b => { b.disabled = true; if (b.dataset.o === o) b.classList.add("is-pick"); });
    box.querySelector(".mc-tm").style.opacity = ".4";
    if (osess) return decideOfficial();
    const out = M.outcomeOf(sc); let n = 0;
    const stepR = () => { n++; revealN = n; draw(); S.sfx("tap"); revT = S.later(n < M.CFG.FUTURE ? stepR : () => settle(left, out), n < M.CFG.FUTURE ? 300 : 600); };
    revT = S.later(stepR, 350);
  }
  /* ---- mode Resmi: kirim pilihan -> server menilai -> candle berikutnya dibuka dari data server ---- */
  const reveal = total => new Promise(res => { let n = 0; const stepR = () => { n++; revealN = n; draw(); S.sfx("tap"); revT = S.later(n < total ? stepR : res, n < total ? 300 : 600); }; revT = S.later(stepR, 350); });
  const SIMNOTE = `${LABEL}: data fiktif untuk latihan membaca grafik. Hasil di sini tidak memprediksi harga nyata, tidak menjanjikan keuntungan, dan tidak ada transaksi.`;
  function decideOfficial() {
    const mine = osess, my = rid, pick = choice, acts = () => Object.assign({ again: () => startOfficial() }, off.acts());
    S.result({ title: "Tebakanmu terkirim", score: "–", scoreLabel: "Skor (menunggu server)", official: mine.sid, againLabel: "Main Lagi (skenario baru)",
      rows: [["Tebakanmu", pick ? NAME[pick] : "— (waktu habis)"], ["Skenario", sc.title + " · " + LABEL]], extra: `<p class="gx-note">${esc(SIMNOTE)}</p>` }, acts());
    off.submit(mine, { choice: pick || null }, {
      verified: async d => {
        if (my !== rid || !S.cardIs(mine.sid)) return;
        const rv = d.review; sc.future = rv.future; S.hide();
        await reveal(rv.future.length); if (my !== rid || S.dead) return;
        const okk = !!d.stats.ok; sess.n++; sess.score += d.score; if (okk) sess.ok++; hud(); S.sfx(okk ? "ok" : "bad");
        S.result({ cls: okk ? "won" : "lost", title: !pick ? "Waktu habis, tidak ada tebakan" : okk ? "Tebakanmu benar!" : "Belum tepat", official: mine.sid, score: fmtNum(d.score), scoreLabel: "Skor resmi (diverifikasi server)", againLabel: "Main Lagi (skenario baru)",
          rows: [["Hasil skenario", NAME[rv.outcome] + " (" + M.fmtPct(rv.pct) + ")"], ["Tebakanmu", pick ? NAME[pick] : "—"], ["Skenario", rv.title + " · " + rv.level + " · " + LABEL]],
          extra: `<p class="gx-note">${esc(rv.why)}</p><p class="gx-note">${esc(SIMNOTE)}</p>` }, acts());
      },
      unverified: () => { S.scoreSet("Skor tidak resmi", "–", mine.sid); }
    });
  }
  function settle(left, out) {
    revT = null; phase = "result"; const g = M.grade(choice, out.label, left);
    sess.n++; sess.score += g.pts; if (g.ok) sess.ok++;
    store.add("mkt", { score: g.pts, id: sc.id, choice: choice || "", outcome: out.label, ok: g.ok });
    hud(); S.sfx(g.ok ? "ok" : "bad");
    const res = box.querySelector(".mc-res"), head = !choice ? ["is-to", "Waktu habis, tidak ada tebakan"] : g.ok ? ["is-ok", "Tebakanmu benar! +" + g.pts + " poin"] : ["is-bad", "Belum tepat, +0 poin"];
    res.hidden = false; res.className = "mc-res " + head[0];
    res.innerHTML = `<div class="mc-rh" role="status">${esc(head[1])}</div>
      <p>Hasil skenario: <b>${NAME[out.label]} (${M.fmtPct(out.pct)})</b> · Tebakanmu: <b>${choice ? NAME[choice] : "—"}</b></p><p>${esc(sc.why)}</p>
      <p class="gx-note">${LABEL}: data fiktif untuk latihan membaca grafik. Hasil di sini tidak memprediksi harga nyata, tidak menjanjikan keuntungan, dan tidak ada transaksi.</p>
      <div class="gx-btns col"><button class="gx-btn" type="button" data-again>Main Ulang Skenario Ini</button><button class="gx-btn alt" type="button" data-list>Pilih Skenario Lain</button></div>`;
    box.querySelector(".mc-act").hidden = true; box.querySelector(".mc-tm").hidden = true; box.querySelector(".mc-q").hidden = true;
    try { res.querySelector("[data-again]").focus({ preventScroll: true }); } catch {} res.scrollIntoView && res.scrollIntoView({ block: "nearest" });
  }
  S.on(box, "click", e => {
    const s = e.target.closest(".mc-s"), o = e.target.closest(".mc-o");
    if (s) return play(s.dataset.id); if (e.target.closest("[data-rand]")) return play(SPECS[Math.floor(Math.random() * SPECS.length)].id);
    if (o && !o.disabled) return decide(o.dataset.o); if (e.target.closest("[data-again]")) return play(sc.id); if (e.target.closest("[data-list]")) return showList();
  });
  S.on(document, "keydown", e => {
    if (phase !== "decide" || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(), m = { n: "NAIK", u: "NAIK", d: "DATAR", t: "TURUN", "1": "NAIK", "2": "DATAR", "3": "TURUN" }[k];
    if (m) { e.preventDefault(); decide(m); }
  });
  S.on(window, "resize", resizeCv); S.on(window, "orientationchange", () => S.later(resizeCv, 200));

  function showIntro() {
    phase = "intro"; rid++; osess = null; S.setPausable(false); cancelAll(); box.innerHTML = ""; hud();
    S.intro({ title: "Market Challenge", tag: "Latihan membaca grafik dengan harga virtual (SIMULASI).",
      how: [`Setiap skenario menampilkan <b>${M.CFG.VISIBLE} candle</b> harga <b>${LABEL}</b> (fiktif, bukan harga live).`, `Tebak arah ${M.CFG.FUTURE} candle berikutnya: <b>Naik</b>, <b>Datar</b>, atau <b>Turun</b> (ambang ±${M.CFG.THR}%).`,
        `Kamu punya <b>${M.CFG.SECONDS} detik</b>. Benar = 100 poin + bonus kecepatan (maks +${M.CFG.SPEED_MAX}); salah atau waktu habis = 0.`, "Setelah memilih, candle berikutnya dibuka satu per satu dan kamu mendapat penjelasan singkat.", "Keyboard: N / D / T atau tombol 1-2-3."],
      note: "Tidak ada transaksi broker, deposit, atau uang sungguhan, dan tidak ada janji keuntungan. Hasil hanya tersimpan di perangkat ini dan bukan skor resmi.",
      noteOfficial: "Mode Resmi: skenario SIMULASI diacak server (bukan harga live, tanpa transaksi broker/uang sungguhan). Waktu keputusan diukur server sehingga jeda dinonaktifkan. Hanya hasil terverifikasi yang memberi XP (maks 300 XP/hari, 6 permainan berXP/hari).",
      start: "Pilih Skenario", startOfficial: "Mulai Skenario Resmi" }, () => off.on ? startOfficial() : showList());
  }
  function pause() { if (phase !== "decide" || osess) return; remain = Math.max(0, (deadline - performance.now()) / 1000); stopTimer(); phase = "pause"; S.setPausable(false); S.pauseMenu({ resume, again: () => play(sc.id) }); }
  function resume() { if (phase !== "pause") return; S.hide(); phase = "decide"; S.setPausable(true); startTimer(); }
  S.onPause = pause; S.onHidden = () => { if (phase === "decide" && !osess) pause(); };      // mode Resmi: waktu diukur server, tidak ada jeda
  S.cleanup(() => cancelAll());
  S.el.__g = { get official() { return !!osess; }, get phase() { return phase; }, get scenario() { return sc; }, get sess() { return sess; }, get timerRunning() { return timerId != null; }, play, pause, resume };
  showIntro(); S.paintSnd();
  return {
    esc() { if (S.dead) return; if (phase === "decide") pause(); else if (phase === "pause") resume(); else if (phase === "result" || phase === "reveal") { if (osess) showIntro(); else showList(); } else ctx.exit(); },
    destroy() { S.destroy(); }
  };
}
