// MSFX RISK GUARD — game manajemen risiko. Logika & penilaian: risk-logic.js (murni, dites di Node). File ini = tampilan + input + siklus hidup.
// Mode LATIHAN: tanpa Firebase / jaringan; hasil hanya LOKAL, bukan skor resmi.
// Mode RESMI: seed dari server membangkitkan 8 jalur harga SEBELUM pemain beraksi; setiap aksi dicatat sebagai [jarak tick, kode aksi] lalu
// server memutar ulang permainan dengan berkas logika yang sama. Jam permainan dihitung dalam TICK (10/detik), bukan jam dinding, jadi
// menjeda permainan tidak pernah merusak verifikasi — server hanya menolak permainan yang dimainkan LEBIH CEPAT dari 10 tick/detik.
// Angka di game ini SIMULASI, bukan harga pasar nyata, dan bukan sinyal beli/jual.
import { createShell, store, ready } from "./core.js";
import { createOfficial } from "./official.js";
import * as R from "./risk-logic.js";
import { clamp, esc, fmtNum } from "./util.js";

const TICK_MS = 1000 / R.CFG.TPS;
const money = v => (v < 0 ? "−" : "") + "$" + fmtNum(Math.abs(v));
const signed = v => (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + fmtNum(Math.abs(v));

export async function start(ctx) {
  await ready;
  const S = createShell({ host: ctx.host, id: "rsk", title: "Risk Guard", snd: ctx.snd, setSnd: ctx.setSnd, exit: ctx.exit, api: ctx.api });
  const off = createOfficial(S, "rsk");
  S.hud.innerHTML = [["EKUITAS", "eq", money(R.CFG.START)], ["RONDE", "rd", "1/" + R.CFG.ROUNDS], ["P/L RONDE", "pl", "$0"], ["LOT", "lot", "1,00"], ["STOP", "stop", "–"]]
    .map(([l, k, v]) => `<div class="gx-hs"><small>${l}</small><b data-h="${k}">${v}</b></div>`).join("");
  S.stage.innerHTML = `<div class="rg-root">
    <div class="rg-top"><span class="rg-side" data-r="side">BUY</span><span class="rg-meta" data-r="meta">Ronde 1 · lot 1,00</span><b class="rg-pl" data-r="plb">$0</b></div>
    <div class="rg-chart"><svg viewBox="0 0 320 140" preserveAspectRatio="none" aria-hidden="true">
      <path class="rg-fill" data-r="fill" d=""></path><polyline class="rg-line" data-r="line" points=""></polyline>
      <line class="rg-entry" data-r="entry" x1="10" x2="310" y1="70" y2="70"></line>
      <line class="rg-stopl" data-r="stopl" x1="10" x2="310" y1="130" y2="130"></line>
      <circle class="rg-dot" data-r="dot" cx="10" cy="70" r="3.5"></circle></svg>
      <span class="rg-tag rg-tag-e" data-r="etag">ENTRY</span><span class="rg-tag rg-tag-s" data-r="stag">STOP OUT</span></div>
    <div class="rg-eqbar"><i data-r="eqfill"></i><u data-r="eqmark" title="Batas margin call"></u></div>
    <div class="rg-acts">
      <button class="rg-b rg-cut" type="button" data-a="cut">POTONG<small>tutup posisi</small></button>
      <button class="rg-b rg-half" type="button" data-a="half">SEPARUH<small>tutup 0,50 lot</small></button>
    </div>
    <p class="rg-hint" data-r="hint" role="status" aria-live="polite">Baca arah harga. Potong kalau melawan posisimu.</p>
    <div class="rg-log" data-r="log" aria-label="Riwayat ronde"></div></div>`;
  const Q = s => S.stage.querySelector(`[data-r="${s}"]`);
  const el = { side: Q("side"), meta: Q("meta"), plb: Q("plb"), fill: Q("fill"), line: Q("line"), entry: Q("entry"), stopl: Q("stopl"), dot: Q("dot"),
    etag: Q("etag"), stag: Q("stag"), eqfill: Q("eqfill"), eqmark: Q("eqmark"), hint: Q("hint"), log: Q("log") };
  const acts = [...S.stage.querySelectorAll(".rg-b")];
  const H = k => S.hud.querySelector(`[data-h="${k}"]`), cache = {};
  const setH = (k, v) => { if (cache[k] !== v) { cache[k] = v; H(k).textContent = v; } };

  let st = R.createRisk(1), phase = "intro", cancelCd = null, sess = null, rec = null;
  let gk = 0, lastActK = -1, acc = 0, scale = null, rows = [];
  const newRec = () => ({ log: [] });

  el.eqmark.style.left = (R.CFG.MARGIN / (R.CFG.START * 1.6) * 100) + "%";

  function roundScale(reset) {
    if (reset || !scale) scale = { lo: Infinity, hi: -Infinity };
    return scale;
  }
  /* harga di mana rugi berjalan menyentuh −RISK_CAP (garis stop out). Bergerak naik perlahan karena biaya menahan ikut menggerus ruang rugi. */
  function stopPrice() {
    const p = st.pos; if (!p) return null;
    const unit = p.dir * R.CFG.LOT_VALUE * p.lots; if (!unit) return null;
    return p.entry + (-R.CFG.RISK_CAP - p.realized + p.cost + p.carry) / unit;
  }
  function paintChart() {
    const pos = st.pos; if (!pos) return;
    const path = st.rounds[st.r].path, n = st.t, sp = stopPrice(), sc = roundScale(false);
    for (let i = Math.max(0, n - 1); i <= n; i++) { sc.lo = Math.min(sc.lo, path[i]); sc.hi = Math.max(sc.hi, path[i]); }
    sc.lo = Math.min(sc.lo, pos.entry, sp == null ? Infinity : sp); sc.hi = Math.max(sc.hi, pos.entry, sp == null ? -Infinity : sp);
    const pad = Math.max(1.2, (sc.hi - sc.lo) * 0.12), lo = sc.lo - pad, hi = sc.hi + pad, span = Math.max(0.5, hi - lo);
    const X = i => 10 + (i / R.CFG.ROUND_TICKS) * 300, Y = v => 130 - ((v - lo) / span) * 120;
    let pts = "";
    for (let i = 0; i <= n; i++) pts += (i ? " " : "") + X(i).toFixed(1) + "," + Y(path[i]).toFixed(1);
    el.line.setAttribute("points", pts);
    el.fill.setAttribute("d", n > 0 ? `M${X(0).toFixed(1)},${Y(pos.entry).toFixed(1)} L${pts.replace(/ /g, " L")} L${X(n).toFixed(1)},${Y(pos.entry).toFixed(1)} Z` : "");
    const ye = Y(pos.entry).toFixed(1); el.entry.setAttribute("y1", ye); el.entry.setAttribute("y2", ye); el.etag.style.top = ye + "px";
    if (sp == null) { el.stopl.style.display = "none"; el.stag.style.display = "none"; }
    else { const ys = clamp(Y(sp), 2, 138).toFixed(1); el.stopl.style.display = ""; el.stag.style.display = ""; el.stopl.setAttribute("y1", ys); el.stopl.setAttribute("y2", ys); el.stag.style.top = ys + "px"; }
    el.dot.setAttribute("cx", X(n).toFixed(1)); el.dot.setAttribute("cy", Y(path[n]).toFixed(1));
    const good = R.pl(st) >= 0;
    el.line.classList.toggle("is-up", good); el.line.classList.toggle("is-dn", !good);
    el.fill.classList.toggle("is-up", good); el.fill.classList.toggle("is-dn", !good);
  }
  function paint() {
    const pos = st.pos, p = R.pl(st);
    setH("eq", money(st.eq)); setH("rd", Math.min(st.r + 1, R.CFG.ROUNDS) + "/" + R.CFG.ROUNDS);
    setH("pl", pos ? signed(Math.round(p)) : "–"); setH("lot", pos ? pos.lots.toFixed(2).replace(".", ",") : "–");
    setH("stop", pos ? money(Math.round(R.CFG.RISK_CAP + p)) : "–");
    if (pos) {
      el.side.textContent = pos.dir > 0 ? "BUY" : "SELL"; el.side.className = "rg-side " + (pos.dir > 0 ? "is-buy" : "is-sell");
      el.meta.textContent = `Ronde ${st.r + 1} · lot ${pos.lots.toFixed(2).replace(".", ",")} · masuk ${pos.entry.toFixed(2)}`;
      el.plb.textContent = signed(Math.round(p)); el.plb.className = "rg-pl " + (p >= 0 ? "is-up" : "is-dn");
      paintChart();
    }
    el.eqfill.style.width = clamp(st.eq / (R.CFG.START * 1.6) * 100, 0, 100) + "%";
    el.eqfill.className = st.eq >= R.CFG.START ? "is-up" : st.eq <= R.CFG.MARGIN + 800 ? "is-danger" : "is-dn";
    const half = st.pos && st.pos.lots > 0.5;
    acts.forEach(b => { const on = phase === "play" && st.status === "play" && (b.dataset.a !== "half" || half); b.disabled = !on; });
  }
  function logRow(e) {
    const why = e.why === "cut" ? "dipotong" : e.why === "stop" ? "stop out" : "ditahan";
    rows.unshift(`<span class="${e.pl >= 0 ? "is-up" : "is-dn"}"><b>R${e.round || st.log.length}</b> ${signed(Math.round(e.pl))} <small>${why}</small></span>`);
    el.log.innerHTML = rows.slice(0, 8).join("");
  }
  function onEvent(e) {
    if (e.type === "half") { S.sfx("ok"); el.hint.textContent = "Separuh ditutup. Sisa 0,50 lot masih berjalan."; return; }
    if (e.type === "ignored") return;
    const closed = st.log[st.log.length - 1];
    if (closed) logRow({ pl: closed.pl, why: closed.why, round: closed.r });
    if (e.type === "margin") { S.sfx("lose"); el.hint.textContent = "Margin call. Ekuitas jatuh ke batas."; finish(); return; }
    if (e.type === "clear") { S.sfx("win"); el.hint.textContent = "Delapan ronde dilewati."; finish(); return; }
    scale = null; roundScale(true);
    S.sfx(closed && closed.pl >= 0 ? "bar" : "hit");
    el.hint.textContent = e.why === "stop" ? `Stop out ronde ${closed.r}. Ronde ${e.round}: ${e.dir > 0 ? "BUY" : "SELL"}.`
      : `Ronde ${e.round}: posisi ${e.dir > 0 ? "BUY" : "SELL"} dibuka.`;
    paint();
  }
  function stepOnce() { const ev = R.step(st); gk++; for (const e of ev) onEvent(e); }
  const loop = S.loop(dt => {
    acc += dt * 1000;
    let guard = 0;
    while (acc >= TICK_MS && st.status === "play" && phase === "play" && guard++ < 20) { acc -= TICK_MS; stepOnce(); }
    if (st.status === "play") paint();
  });
  /* satu aksi per tick: aturan ini juga berlaku di mode latihan supaya perilaku permainan identik dengan yang diputar ulang server */
  function doAct(kind) {
    if (phase !== "play" || st.status !== "play" || !st.pos) return;
    if (gk <= lastActK) { el.hint.textContent = "Satu aksi per tick — tunggu sekejap."; return; }
    const r = R.act(st, kind);
    if (r.type === "ignored") return;
    if (rec) rec.log.push(lastActK < 0 ? gk : gk - lastActK, kind === "cut" ? 1 : 2);
    lastActK = gk;
    onEvent(r); paint();
  }
  S.on(S.stage, "click", e => { const b = e.target.closest(".rg-b"); if (b && !b.disabled) doAct(b.dataset.a); });
  S.on(document, "keydown", e => {
    if (phase !== "play" || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "x" || k === "c") { e.preventDefault(); doAct("cut"); }
    else if (k === "h" || k === "s") { e.preventDefault(); doAct("half"); }
  });

  function showIntro() {
    phase = "intro"; sess = null; rec = null; S.setPausable(false); st = R.createRisk(1); gk = 0; lastActK = -1; acc = 0; scale = null; rows = []; el.log.innerHTML = "";
    paint(); el.hint.textContent = "Baca arah harga. Potong kalau melawan posisimu.";
    S.intro({ title: "Risk Guard", tag: "Lindungi modal, lewati 8 ronde.",
      how: [`Modal awal <b>${money(R.CFG.START)}</b>. Setiap ronde satu posisi BUY atau SELL dibuka otomatis dan harga bergerak sampai ${R.CFG.ROUND_TICKS / R.CFG.TPS} detik.`,
        `Tiap ronde punya kecenderungan arah yang bisa dibaca dari pergerakan awal. <b>POTONG</b> menutup posisi sekarang, <b>SEPARUH</b> menutup 0,50 lot (sekali per ronde), diam berarti menahan sampai ronde habis.`,
        `Rugi berjalan menyentuh <b>−${money(R.CFG.RISK_CAP)}</b> = stop out paksa plus biaya slippage ${money(R.CFG.SLIP)}. Menahan posisi juga kena biaya swap tiap tick.`,
        `Ekuitas turun ke <b>${money(R.CFG.MARGIN)}</b> = <b>margin call</b> dan permainan berakhir di situ.`,
        `Lewati ${R.CFG.ROUNDS} ronde untuk bonus. Skor dari laba yang tersisa, ronde yang dilewati, dan keberhasilan menuntaskan. Keyboard: X potong, H separuh.`],
      note: "Angka di game ini simulasi, bukan harga pasar nyata dan bukan sinyal beli/jual. Mode latihan: hasil hanya tersimpan di perangkat ini.",
      noteOfficial: "Mode Resmi: kedelapan jalur harga dibangkitkan server dari seed sebelum kamu beraksi, lalu seluruh aksimu diputar ulang server. Jam permainan dihitung dalam tick, jadi menjeda tidak merusak verifikasi. Hanya hasil terverifikasi yang memberi XP (maks 300 XP/hari).",
      start: "Mulai Bermain" }, () => startRound());
  }
  function startRound() {
    if (cancelCd) { cancelCd(); cancelCd = null; } loop.stop();
    if (off.on) return startOfficial();
    beginRound(null);
  }
  async function startOfficial() {
    phase = "wait"; S.setPausable(false); sess = null; rec = null; el.hint.textContent = "Menyiapkan sesi…";
    const d = await off.begin({ retry: startOfficial, practice: () => beginRound(null), back: showIntro });
    if (!d || S.dead) return;
    beginRound(d);
  }
  function beginRound(d) {
    sess = d || null; rec = d ? newRec() : null;
    st = R.createRisk(d ? d.challenge.seed : (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0 || 1);
    R.begin(st); gk = 0; lastActK = -1; acc = 0; scale = null; rows = []; el.log.innerHTML = "";
    phase = "count"; S.setPausable(false); S.hide(); paint(); el.hint.textContent = "Bersiap…";
    cancelCd = S.countdown(() => {
      cancelCd = null; phase = "play"; S.setPausable(true);
      el.hint.textContent = `Ronde 1: posisi ${st.pos.dir > 0 ? "BUY" : "SELL"} dibuka.`;
      paint(); loop.start();
    });
  }
  /* jeda aman untuk game ini: jam permainan berbasis TICK, bukan jam dinding, jadi hasil tetap bisa diverifikasi setelah dilanjutkan */
  function pause() {
    if (phase !== "play") return; phase = "pause"; loop.stop(); acc = 0; S.setPausable(false); paint();
    S.pauseMenu({ resume, again: () => startRound() });
  }
  function resume() { if (phase !== "pause") return; S.hide(); phase = "play"; acc = 0; S.setPausable(true); paint(); loop.start(); }
  function finish() {
    if (phase !== "play") return; phase = "over"; loop.stop(); S.setPausable(false); paint();
    const sm = R.stats(st), won = sm.won, score = sm.score;
    const r = store.add("rsk", { score: score, eq: sm.eq, rounds: sm.rounds }), offl = !!(sess && rec), mine = sess;
    acts.forEach(b => { b.disabled = true; });
    S.result({ cls: won ? "won" : "", title: won ? (sm.pnl > 0 ? "Modal selamat dan tumbuh!" : "Delapan ronde dilewati") : "Margin call",
      score: fmtNum(score), isNew: offl ? false : r.isNew, scoreLabel: offl ? "Skor lokal (belum resmi)" : "Skor", official: offl ? mine.sid : false,
      rows: [["Ekuitas akhir", money(sm.eq)], ["Laba / rugi", signed(Math.round(sm.pnl))], ["Ronde dilewati", sm.rounds + " / " + R.CFG.ROUNDS],
        ["Dipotong sendiri", sm.cut], ["Kena stop out", sm.stopped], ["Ditahan sampai habis", sm.held], ["Rekor lokal", fmtNum(r.best)]],
      extra: `<p class="gx-note">${won ? "Memotong rugi lebih awal membuat ronde yang melawan posisi jadi murah." : "Posisi yang melawan arah dan dibiarkan terlalu lama adalah penyebab margin call paling umum."}</p>` },
      Object.assign({ again: () => startRound() }, off.acts()));
    if (offl) off.submit(sess, { n: gk, log: rec.log, c: { score: score, st: st.status } },
      { verified: d => S.scoreSet("Skor resmi (diverifikasi server)", fmtNum(d.score), mine.sid) });
  }
  S.onPause = pause;
  S.onHidden = () => { if (phase === "play") pause(); else if (phase === "count") { if (cancelCd) { cancelCd(); cancelCd = null; } showIntro(); } };
  S.el.__g = { get state() { return st; }, get phase() { return phase; }, get official() { return !!sess; }, get rec() { return rec; }, get ticks() { return gk; }, restart: startRound, pause, resume, act: doAct, get loopRunning() { return loop.running; } };
  showIntro(); S.paintSnd();
  return {
    esc() { if (S.dead) return; if (phase === "play") pause(); else if (phase === "pause") resume(); else ctx.exit(); },
    destroy() { S.destroy(); }
  };
}
