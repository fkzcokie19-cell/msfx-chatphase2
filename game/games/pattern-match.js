// MSFX PATTERN MATCH — cocokkan pasangan pola candlestick sambil membaca nama & artinya. Logika & penilaian: pattern-logic.js (murni, dites di Node).
// File ini = tampilan + input + siklus hidup. Katalog pola & gambar SVG: pattern-data.js (klien saja).
// Mode LATIHAN: tanpa Firebase / jaringan; hasil hanya LOKAL, bukan skor resmi.
// Mode RESMI: papan diacak dari seed server; setiap ketukan SAH dicatat sebagai [kartu, ms bulat sejak mulai] — nilai yang SAMA yang dipakai
// logika — lalu server memutar ulang urutan itu dengan berkas logika yang sama. Batas jujur: susunan kartu ikut diketahui perangkat pemain,
// jadi replay membuktikan skor berasal dari ketukan yang dikirim, bukan membuktikan pemainnya manusia.
import { createShell, store, ready } from "./core.js";
import { createOfficial } from "./official.js";
import * as P from "./pattern-logic.js";
import { PATTERNS, BIAS, byId, patternSVG } from "./pattern-data.js";
import { esc, fmtNum } from "./util.js";

export async function start(ctx) {
  await ready;
  const S = createShell({ host: ctx.host, id: "pat", title: "Pattern Match", snd: ctx.snd, setSnd: ctx.setSnd, exit: ctx.exit, api: ctx.api });
  const off = createOfficial(S, "pat");
  S.hud.innerHTML = [["WAKTU", "time", "1:30"], ["SKOR", "score", "0"], ["PASANGAN", "pairs", "0/" + P.CFG.PAIRS], ["SALAH", "miss", "0"], ["AKURASI", "acc", "–"]]
    .map(([l, k, v]) => `<div class="gx-hs"><small>${l}</small><b data-h="${k}">${v}</b></div>`).join("");
  S.stage.innerHTML = `<div class="pm-root"><div class="pm-board" role="group" aria-label="Papan 16 kartu pola candlestick">${Array.from({ length: P.CARDS }, (_, i) =>
    `<button class="pm-c" type="button" data-c="${i}" aria-label="Kartu ${i + 1}, tertutup"><span class="pm-in"><span class="pm-bk" aria-hidden="true"><i></i></span><span class="pm-ft" aria-hidden="true"></span></span></button>`).join("")}</div>
    <div class="pm-learn" id="pm-learn" role="status" aria-live="polite"><b>Buka dua kartu untuk mencari pasangan pola yang sama.</b></div></div>`;
  const board = S.stage.querySelector(".pm-board"), cards = [...board.querySelectorAll(".pm-c")], learn = S.stage.querySelector("#pm-learn");
  const H = k => S.hud.querySelector(`[data-h="${k}"]`), cache = {};
  const setH = (k, v) => { if (cache[k] !== v) { cache[k] = v; H(k).textContent = v; } };

  let st = P.createPattern(1), phase = "intro", cancelCd = null, sess = null, rec = null;
  /* jam permainan: mode Resmi = bilangan bulat ms sejak mulai (dicatat & diputar ulang server); latihan = performance.now() */
  const now = () => rec ? Math.round(performance.now() - rec.t0) : performance.now();
  const newRec = () => ({ t0: performance.now(), ev: [], last: 0, end: 0, add(e) { this.ev.push(e); if (e[1] > this.last) this.last = e[1]; } });
  const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); };

  function hud(t) {
    const sm = P.stats(st);
    setH("time", clock(st.status === "run" ? P.timeLeft(st, t) : st.remain));
    setH("score", fmtNum(st.score)); setH("pairs", st.matches + "/" + P.CFG.PAIRS); setH("miss", String(st.misses));
    setH("acc", st.matches + st.misses ? sm.acc + "%" : "–");
  }
  /* gambar wajah kartu sekali saja saat pertama dibuka (16 SVG tidak dibangun di muka) */
  function face(i) {
    const c = cards[i], ft = c.querySelector(".pm-ft");
    if (!ft.dataset.on) { const p = byId(st.board[i]); ft.dataset.on = "1"; ft.dataset.bias = p.bias; ft.innerHTML = patternSVG(p) + `<em>${esc(p.name)}</em>`; }
    return c;
  }
  function openCard(i) { const c = face(i); c.classList.add("is-open"); c.setAttribute("aria-label", "Kartu " + (i + 1) + ", " + byId(st.board[i]).name); }
  function closeCard(i) { const c = cards[i]; c.classList.remove("is-open", "is-bad"); c.setAttribute("aria-label", "Kartu " + (i + 1) + ", tertutup"); }
  function resetBoard() { cards.forEach((c, i) => { c.classList.remove("is-open", "is-done", "is-bad", "is-hit"); c.disabled = false; const ft = c.querySelector(".pm-ft"); ft.innerHTML = ""; delete ft.dataset.on; delete ft.dataset.bias; c.setAttribute("aria-label", "Kartu " + (i + 1) + ", tertutup"); }); }
  function say(html) { learn.innerHTML = html; }
  const nameOf = k => esc(byId(k).name);

  function doFlip(i) {
    if (phase !== "play") return;
    let t = now();
    if (rec) t = Math.max(Math.round(t), rec.last);               // bulat & tidak pernah mundur dari catatan terakhir
    const r = P.flip(st, i, t);
    if (r.type === "ignored") { if (r.why === "lock") { board.classList.add("is-lock"); S.later(() => board.classList.remove("is-lock"), 200); } return; }
    if (rec) rec.add([i, t]);
    if (r.type === "open") { openCard(i); S.sfx("tap"); }
    else if (r.type === "match") {
      openCard(i);
      const p = byId(r.kind);
      r.cards.forEach(x => { const c = cards[x]; c.classList.add("is-done", "is-hit"); c.disabled = true; S.later(() => c.classList.remove("is-hit"), 420); });
      say(`<b class="pm-ok">${esc(p.name)} · ${esc(BIAS[p.bias] || "")}</b><span>${esc(p.note)}</span>`);
      S.sfx(r.won ? "win" : "coin");
    } else if (r.type === "miss") {
      openCard(i);
      r.cards.forEach(x => cards[x].classList.add("is-bad"));
      say(`<b class="pm-no">Bukan pasangan</b><span>${nameOf(r.kinds[0])} dan ${nameOf(r.kinds[1])} adalah pola yang berbeda. −${P.CFG.PENALTY} poin.</span>`);
      S.sfx("bad");
    }
    hud(t);
    if (st.status !== "run") finish();
  }
  const loop = S.loop(() => {
    const t = now(), ev = P.settle(st, t);
    for (const e of ev) {
      if (e.type === "back") e.cards.forEach(closeCard);
      else if (e.type === "done") { hud(t); finish(); return; }
    }
    hud(t);
  });

  S.on(board, "pointerdown", e => {
    const c = e.target.closest(".pm-c"); if (!c) return; e.preventDefault(); doFlip(+c.dataset.c);
  });
  S.on(board, "click", e => {   // klik yang berasal dari keyboard (Enter/Spasi) punya detail 0 -> tidak ada pointerdown sebelumnya
    const c = e.target.closest(".pm-c"); if (!c || e.detail !== 0) return; doFlip(+c.dataset.c);
  });
  S.on(board, "contextmenu", e => e.preventDefault());

  function showIntro() {
    phase = "intro"; sess = null; rec = null; S.setPausable(false); st = P.createPattern(1); resetBoard(); hud(0);
    say("<b>Buka dua kartu untuk mencari pasangan pola yang sama.</b>");
    S.intro({ title: "Pattern Match", tag: "Hafalkan posisi, kenali polanya.",
      how: [`Papan ${P.CARDS} kartu berisi <b>${P.CFG.PAIRS} pasang</b> pola candlestick. Buka dua kartu untuk mencari pasangan yang sama.`,
        `Pasangan benar: <b>+${P.CFG.MATCH} poin</b> dan nama serta arti polanya ditampilkan. Tebakan salah: <b>−${P.CFG.PENALTY} poin</b> (skor tidak pernah di bawah 0).`,
        `Dua kartu yang tidak cocok tetap terbuka ${P.CFG.LOCK} ms — baca dulu polanya sebelum tertutup lagi.`,
        `Tuntaskan papan untuk bonus waktu <b>+${P.CFG.TIME_BONUS} poin per detik sisa</b>, plus <b>+${P.CFG.PERFECT}</b> bila tanpa satu pun tebakan salah.`,
        "Batas waktu 90 detik. Jika aplikasi ke background, permainan otomatis dijeda. Keyboard: Tab lalu Enter."],
      note: "Mode latihan: hasil hanya tersimpan di perangkat ini dan bukan skor resmi.",
      noteOfficial: "Mode Resmi: papan diacak server dan seluruh ketukanmu diputar ulang server. Susunan kartu ikut diketahui perangkatmu, jadi replay membuktikan skor berasal dari ketukan yang dikirim — bukan membuktikan pemainnya manusia. Hanya hasil terverifikasi yang memberi XP (maks 300 XP/hari).",
      start: "Mulai Bermain" }, () => startRound());
  }
  function startRound() {
    if (cancelCd) { cancelCd(); cancelCd = null; } loop.stop();
    if (off.on) return startOfficial();
    beginRound(null);
  }
  async function startOfficial() {
    phase = "wait"; S.setPausable(false); sess = null; rec = null; say("<b>Menyiapkan sesi…</b>");
    const d = await off.begin({ retry: startOfficial, practice: () => beginRound(null), back: showIntro });
    if (!d || S.dead) return;
    beginRound(d);
  }
  function beginRound(d) {
    sess = d || null; rec = null;
    st = P.createPattern(d ? d.challenge.seed : (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0 || 1);
    resetBoard(); phase = "count"; S.setPausable(false); S.hide(); hud(0); say("<b>Bersiap…</b>");
    cancelCd = S.countdown(() => {
      cancelCd = null; phase = "play";
      if (sess) { rec = newRec(); P.begin(st, 0); } else P.begin(st, now());
      S.setPausable(true); say("<b>Cari pasangannya!</b>"); loop.start();
    });
  }
  /* Jeda: papan ditutup kembali dan SELURUH putaran dibatalkan, karena membekukan waktu akan membuat catatan waktu tidak lagi cocok
     dengan jam server. Di mode Resmi jeda = batal (tidak ada hasil yang dikirim); di latihan jeda hanya menawarkan ulang/keluar. */
  function pause() {
    if (phase !== "play") return; const t = now();
    phase = "pause"; loop.stop(); S.setPausable(false); hud(t);
    S.show(`<div class="gx-card"><div class="gx-ihd"><h3>Dijeda</h3><p>Pattern Match berjalan dengan jam yang dicocokkan server, jadi putaran ini dibatalkan dan tidak ada hasil yang dikirim.</p></div>
      <div class="gx-btns col"><button class="gx-btn" type="button" data-a="again">Mulai Putaran Baru</button><button class="gx-btn alt" type="button" data-a="exit">Kembali ke Game Center</button></div></div>`,
      { again: () => startRound(), exit: () => ctx.exit() });
  }
  function finish() {
    if (phase !== "play") return; phase = "over"; loop.stop(); S.setPausable(false);
    const t = now(); if (rec) rec.end = Math.max(Math.round(t), rec.last);
    const sm = P.stats(st), won = st.status === "won";
    hud(t); if (!won) setH("time", "0:00");
    const r = store.add("pat", { score: st.score, pairs: st.matches, miss: st.misses }), offl = !!(sess && rec), mine = sess;
    S.sfx(won ? "win" : "lose");
    say(won ? `<b class="pm-ok">Papan tuntas!</b><span>${sm.perfect ? "Tanpa satu pun tebakan salah." : st.misses + " tebakan salah."}</span>` : `<b class="pm-no">Waktu habis</b><span>${st.matches} dari ${P.CFG.PAIRS} pasangan terkumpul.</span>`);
    S.result({ cls: won ? "won" : "", title: won ? (sm.perfect ? "Sempurna!" : "Papan tuntas!") : "Waktu habis",
      score: fmtNum(st.score), isNew: offl ? false : r.isNew, scoreLabel: offl ? "Skor lokal (belum resmi)" : "Skor", official: offl ? mine.sid : false,
      rows: [["Pasangan benar", st.matches + " / " + P.CFG.PAIRS], ["Tebakan salah", st.misses], ["Kartu dibuka", st.flips],
        ["Akurasi", (st.matches + st.misses ? sm.acc : 0) + "%"], ["Waktu terpakai", Math.round(sm.used / 1000) + " dtk"],
        ["Bonus sempurna", sm.perfect ? "+" + P.CFG.PERFECT : "–"], ["Rekor lokal", fmtNum(r.best)]] },
      Object.assign({ again: () => startRound() }, off.acts()));
    if (offl) off.submit(sess, { ev: rec.ev, end: rec.end, c: { score: st.score, st: st.status, m: st.matches, x: st.misses } },
      { verified: d => S.scoreSet("Skor resmi (diverifikasi server)", fmtNum(d.score), mine.sid) });
  }
  S.onPause = pause;
  S.onHidden = () => { if (phase === "play") pause(); else if (phase === "count") { if (cancelCd) { cancelCd(); cancelCd = null; } showIntro(); } };
  S.el.__g = { get state() { return st; }, get phase() { return phase; }, get official() { return !!sess; }, get rec() { return rec; }, restart: startRound, pause, flip: doFlip, get loopRunning() { return loop.running; }, patterns: PATTERNS.length };
  showIntro(); S.paintSnd();
  return {
    esc() { if (S.dead) return; if (phase === "play") pause(); else ctx.exit(); },
    destroy() { S.destroy(); }
  };
}
