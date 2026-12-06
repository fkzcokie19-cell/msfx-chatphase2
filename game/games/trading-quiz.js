// TRADING QUIZ — kuis pilihan ganda (edukasi). Logika & bank soal: quiz-logic.js, quiz-data.js. File ini = tampilan + input + siklus hidup.
// Mode LATIHAN: bank soal publik di perangkat, umpan balik langsung per soal, hasil hanya LOKAL.
// Mode RESMI (Tahap 4): soal & KUNCI ada di server (bank resmi terpisah, kunci tidak pernah dikirim ke perangkat). Jawaban dikirim di akhir; penilaian & pembahasan
// kembali dari server setelah selesai (tidak per soal — kompromi agar kunci tidak bocor sebelum dijawab).
import { createShell, store, ready } from "./core.js";
import { createOfficial } from "./official.js";
import { BANK, CATS } from "./quiz-data.js";
import * as Q from "./quiz-logic.js";
import { esc, fmtNum } from "./util.js";

const LET = ["A", "B", "C", "D"];

export async function start(ctx) {
  await ready;
  const S = createShell({ host: ctx.host, id: "quiz", title: "Trading Quiz", snd: ctx.snd, setSnd: ctx.setSnd, exit: ctx.exit, api: ctx.api });
  const off = createOfficial(S, "quiz");
  S.hud.innerHTML = [["SKOR", "score", "0"], ["BENAR", "ok", "0"], ["SOAL", "n", "–"]].map(([l, k, v]) => `<div class="gx-hs"><small>${l}</small><b data-h="${k}">${v}</b></div>`).join("");
  S.stage.innerHTML = `<div class="tq-root"><div class="tq-in" id="tq-in"></div></div>`;
  const box = S.stage.querySelector("#tq-in"), H = k => S.hud.querySelector(`[data-h="${k}"]`);

  let round = [], idx = 0, answers = [], phase = "intro", deadline = 0, remain = Q.CFG.SECONDS, timerId = null, sess = null, offAns = [];

  const hud = () => { const s = Q.summarize(answers); H("score").textContent = sess ? "–" : fmtNum(s.score); H("ok").textContent = sess ? "–" : s.ok; H("n").textContent = round.length ? Math.min(idx + 1, round.length) + "/" + round.length : "–"; };
  const stopTimer = () => { if (timerId != null) { S.stopEvery(timerId); timerId = null; } };
  function paintTimer() {
    const f = Math.max(0, remain / Q.CFG.SECONDS), bar = box.querySelector(".tq-tm i"), t = box.querySelector(".tq-tm span");
    if (bar) { bar.style.width = (f * 100) + "%"; bar.className = f < 0.25 ? "is-lo" : ""; } if (t) t.textContent = Math.ceil(remain);
  }
  function startTimer() {
    stopTimer(); deadline = performance.now() + remain * 1000;
    timerId = S.every(() => { remain = Math.max(0, (deadline - performance.now()) / 1000); paintTimer(); if (remain <= 0) answer(-1); }, 100);
    paintTimer();
  }

  function renderQ() {
    const q = round[idx]; remain = Q.CFG.SECONDS; phase = "ask";
    box.innerHTML = `<div class="tq-prog"><span class="tq-pt">Pertanyaan ${idx + 1} dari ${round.length}</span><span class="tq-cat">${esc(q.catName || CATS[q.cat])}</span></div>
      <div class="tq-bar" role="progressbar" aria-label="Kemajuan kuis" aria-valuemin="0" aria-valuemax="${round.length}" aria-valuenow="${idx}"><i style="width:${idx / round.length * 100}%"></i></div>
      <div class="tq-tm" role="timer" aria-label="Sisa waktu"><i style="width:100%"></i><span>${Q.CFG.SECONDS}</span></div>
      <h3 class="tq-q" id="tq-q">${esc(q.q)}</h3>
      <div class="tq-opts" role="group" aria-labelledby="tq-q">${q.opts.map((t, i) => `<button class="tq-o" type="button" data-i="${i}"><b>${LET[i]}</b><span>${esc(t)}</span></button>`).join("")}</div>
      <div class="tq-fb" hidden></div>
      <p class="tq-disc">Materi edukasi umum. Bukan saran investasi dan tidak menjamin profit trading.</p>`;
    S.setPausable(true); hud(); startTimer(); box.parentElement.scrollTop = 0;
  }
  function answer(i) {
    if (phase !== "ask") return; stopTimer(); phase = "feedback"; S.setPausable(false);
    if (sess) return answerOfficial(i);
    const q = round[idx], ok = i === q.ans, left = Math.max(0, remain), pts = Q.scoreAnswer(ok, left);
    answers.push({ id: q.id, ok, chosen: i, pts, took: Math.min(Q.CFG.SECONDS, Q.CFG.SECONDS - left) });
    box.querySelectorAll(".tq-o").forEach((b, k) => { b.disabled = true; if (k === q.ans) b.classList.add("is-ok"); else if (k === i) b.classList.add("is-bad"); });
    const last = idx + 1 >= round.length, fb = box.querySelector(".tq-fb");
    const head = i < 0 ? ["is-to", "Waktu habis"] : ok ? ["is-ok", "Benar! +" + pts + " poin"] : ["is-bad", "Kurang tepat"];
    fb.className = "tq-fb " + head[0]; fb.hidden = false;
    fb.innerHTML = `<div class="tq-fbh" role="status">${esc(head[1])}</div><p><b>Jawaban benar: ${LET[q.ans]}. ${esc(q.opts[q.ans])}</b></p><p>${esc(q.why)}</p><button class="gx-btn" type="button" data-next>${last ? "Lihat Hasil" : "Pertanyaan Berikutnya"}</button>`;
    S.sfx(ok ? "ok" : "bad"); hud();
    const nb = fb.querySelector("[data-next]"); try { nb.focus({ preventScroll: true }); } catch {} fb.scrollIntoView && fb.scrollIntoView({ block: "nearest" });
  }
  /* mode Resmi: tidak ada umpan balik benar/salah (kunci ada di server). Waktu menjawab dicatat dalam ms (0..20000) untuk diperiksa server. */
  function answerOfficial(i) {
    const left = Math.max(0, remain), ms = i < 0 ? Q.CFG.SECONDS * 1000 : Math.max(0, Math.min(Q.CFG.SECONDS * 1000, Math.round((Q.CFG.SECONDS - left) * 1000)));
    offAns.push([i, ms]); answers.push({ id: round[idx].id, ok: false, chosen: i, pts: 0, took: ms / 1000 });
    box.querySelectorAll(".tq-o").forEach((b, k) => { b.disabled = true; if (k === i) b.classList.add("tq-pick"); });
    const last = idx + 1 >= round.length, fb = box.querySelector(".tq-fb");
    fb.className = "tq-fb is-to"; fb.hidden = false;
    fb.innerHTML = `<div class="tq-fbh" role="status">${i < 0 ? "Waktu habis — dicatat" : "Jawaban dicatat"}</div><p>Mode Resmi: benar/salah dan pembahasan tampil setelah semua soal selesai dinilai server.</p><button class="gx-btn" type="button" data-next>${last ? "Selesai & Kirim" : "Pertanyaan Berikutnya"}</button>`;
    S.sfx("tap"); hud();
    const nb = fb.querySelector("[data-next]"); try { nb.focus({ preventScroll: true }); } catch {} fb.scrollIntoView && fb.scrollIntoView({ block: "nearest" });
  }
  function next() { if (phase !== "feedback") return; idx++; if (idx >= round.length) finish(); else renderQ(); }
  S.on(box, "click", e => {
    const o = e.target.closest(".tq-o"); if (o && !o.disabled) return answer(+o.dataset.i);
    if (e.target.closest("[data-next]")) next();
  });
  S.on(document, "keydown", e => {
    if (phase === "ask") { const k = e.key.toLowerCase(), n = "1234".indexOf(k) >= 0 ? "1234".indexOf(k) : "abcd".indexOf(k); if (k.length === 1 && n >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); answer(n); } }
    else if (phase === "feedback" && (e.key === "Enter") && !(document.activeElement && document.activeElement.tagName === "BUTTON")) { e.preventDefault(); next(); }
  });

  function showIntro() {
    phase = "intro"; sess = null; offAns = []; S.setPausable(false); stopTimer(); round = []; idx = 0; answers = []; hud(); box.innerHTML = '<p class="tq-disc" style="margin:22px 0">Siap menguji pengetahuan pasarmu?</p>';
    S.intro({ title: "Trading Quiz", tag: "Candlestick · Support & Resistance · Tren · Risk Management · Dasar Forex & XAUUSD",
      how: [`<b>${Q.CFG.COUNT} pertanyaan</b> pilihan ganda, diacak dari 5 topik.`, `Tiap pertanyaan punya batas waktu <b>${Q.CFG.SECONDS} detik</b>. Jawaban cepat memberi bonus (maks +${Q.CFG.SPEED_MAX}).`,
        "Benar = 100 poin + bonus kecepatan. Salah atau waktu habis = 0.", "Setelah menjawab kamu melihat jawaban benar dan penjelasan singkat.", "Keyboard: tombol 1-4 atau A-D untuk menjawab."],
      note: "Materi hanya untuk edukasi. Bukan saran investasi dan tidak menjamin profit trading. Hasil hanya tersimpan di perangkat ini.",
      noteOfficial: "Mode Resmi: soal resmi & kunci jawaban ada di server. Jawabanmu dinilai server di akhir (tanpa umpan balik per soal); pembahasan tampil setelah selesai. Hanya hasil terverifikasi yang memberi XP (maks 300 XP/hari, 3 kuis berXP/hari). Materi edukasi, bukan saran investasi.", start: "Mulai Kuis" }, () => begin());
  }
  function begin() {
    stopTimer(); if (off.on) return beginOfficial();
    S.hide(); sess = null; offAns = []; round = Q.buildRound(BANK, CATS, Q.CFG.COUNT); idx = 0; answers = []; renderQ();
  }
  async function beginOfficial() {
    phase = "wait"; S.setPausable(false); sess = null; offAns = []; round = []; idx = 0; answers = []; hud();
    const d = await off.begin({ retry: beginOfficial, practice: () => { sess = null; begin(); }, back: showIntro });
    if (!d || S.dead) return;
    sess = d; offAns = []; answers = []; idx = 0;
    round = d.challenge.questions.map(q => ({ id: q.id, cat: q.cat, catName: q.catName, q: q.q, opts: q.opts, ans: -1, why: "" }));
    S.hide(); renderQ();
  }
  function finish() {
    phase = "over"; S.setPausable(false); stopTimer(); hud();
    if (sess) return finishOfficial();
    const sm = Q.summarize(answers), r = store.add("quiz", { score: sm.score, ok: sm.ok, n: sm.n });
    const list = answers.map((a, i) => { const q = round[i]; return `<li class="${a.ok ? "is-ok" : "is-bad"}"><b aria-label="${a.ok ? "Benar" : a.chosen < 0 ? "Waktu habis" : "Salah"}">${a.ok ? "✓" : "✗"}</b><div><p>${i + 1}. ${esc(q.q)}</p>
      <small>Jawabanmu: ${a.chosen < 0 ? "tidak menjawab (waktu habis)" : esc(LET[a.chosen] + ". " + q.opts[a.chosen])}</small><small>Jawaban benar: ${esc(LET[q.ans] + ". " + q.opts[q.ans])}</small><small class="tq-w">${esc(q.why)}</small></div></li>`; }).join("");
    S.sfx(sm.acc >= 50 ? "win" : "lose");
    S.result({ cls: sm.acc >= 50 ? "won" : "lost", title: sm.acc >= 80 ? "Hebat!" : sm.acc >= 50 ? "Bagus!" : "Terus berlatih!", score: fmtNum(sm.score), isNew: r.isNew,
      rows: [["Benar", sm.ok + " dari " + sm.n], ["Salah", sm.wrong], ["Waktu habis", sm.timeouts], ["Akurasi", sm.acc + "%"], ["Rata-rata waktu menjawab", sm.avg.toFixed(1) + " dtk"], ["Tingkat pemahaman (latihan)", sm.level], ["Rekor lokal", fmtNum(r.best)]],
      extra: `<h4 class="tq-sh">Ringkasan jawaban</h4><ol class="tq-sum">${list}</ol>`, againLabel: "Ulangi Kuis" }, { again: () => begin() });
  }
  /* mode Resmi: skor/benar-salah/pembahasan HANYA dari server. Sebelum server menjawab, layar hanya menampilkan ringkasan jawaban yang dikirim. */
  function finishOfficial() {
    const mine = sess, n = round.length, payload = { a: offAns.map(x => [x[0], x[1]]) }, acts = () => Object.assign({ again: () => begin() }, off.acts());
    const draw = d => {
      const st = d && d.stats, rv = d && d.review || [];
      const list = rv.length ? rv.map((x, i) => { const q = round[i], a = answers[i]; return `<li class="${x.ok ? "is-ok" : "is-bad"}"><b aria-label="${x.ok ? "Benar" : a.chosen < 0 ? "Waktu habis" : "Salah"}">${x.ok ? "✓" : "✗"}</b><div><p>${i + 1}. ${esc(q.q)}</p>
        <small>Jawabanmu: ${a.chosen < 0 ? "tidak menjawab (waktu habis)" : esc(LET[a.chosen] + ". " + q.opts[a.chosen])}</small><small>Jawaban benar: ${esc(LET[x.ans] + ". " + q.opts[x.ans])}</small><small class="tq-w">${esc(x.why)}</small></div></li>`; }).join("") : "";
      S.result({ cls: st && st.ok / st.n >= 0.5 ? "won" : st ? "lost" : "", title: st ? (st.ok / st.n >= 0.8 ? "Hebat!" : st.ok / st.n >= 0.5 ? "Bagus!" : "Terus berlatih!") : "Kuis selesai", official: mine.sid,
        score: st ? fmtNum(d.score) : "–", scoreLabel: st ? "Skor resmi (diverifikasi server)" : "Skor (menunggu penilaian server)",
        rows: st ? [["Benar", st.ok + " dari " + st.n], ["Salah", st.wrong], ["Waktu habis", st.to], ["Rata-rata waktu menjawab", st.avg.toFixed(1) + " dtk"]] : [["Soal dijawab", n + " dari " + n]],
        extra: list ? `<h4 class="tq-sh">Ringkasan jawaban</h4><ol class="tq-sum">${list}</ol>` : "", againLabel: "Ulangi Kuis" }, acts());
    };
    S.sfx("win"); draw(null);
    off.submit(mine, payload, { verified: d => { if (S.cardIs(mine.sid)) draw(d); }, unverified: () => { S.scoreSet("Skor tidak resmi", "–", mine.sid); } });
  }
  function pause() { if (phase !== "ask") return; remain = Math.max(0, (deadline - performance.now()) / 1000); stopTimer(); phase = "pause"; S.setPausable(false); S.pauseMenu({ resume, again: () => begin() }); }
  function resume() { if (phase !== "pause") return; S.hide(); phase = "ask"; S.setPausable(true); startTimer(); }
  S.onPause = pause;
  S.onHidden = () => { if (phase === "ask") pause(); };
  S.el.__g = { get official() { return !!sess; }, get offAns() { return offAns; }, get round() { return round; }, get idx() { return idx; }, get answers() { return answers; }, get phase() { return phase; }, get timerRunning() { return timerId != null; }, begin, pause, resume };
  showIntro(); S.paintSnd();
  return {
    esc() { if (S.dead) return; if (phase === "ask") pause(); else if (phase === "pause") resume(); else ctx.exit(); },
    destroy() { S.destroy(); }
  };
}
