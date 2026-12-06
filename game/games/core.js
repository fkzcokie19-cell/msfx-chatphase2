// MSFX GAME CENTER — inti bersama 4 mini-game (Tahap 3).
// Isi: shell UI (header, HUD, overlay intro/countdown/jeda/hasil), pengelola siklus hidup (timer/rAF/listener/audio dibersihkan saat game ditutup),
// efek suara WebAudio, dan penyimpanan hasil LOKAL (localStorage di perangkat ini).
// Mode LATIHAN (default bila backend resmi tidak tersedia): TIDAK memakai Firebase, TIDAK memanggil jaringan, TIDAK menulis Firestore, TIDAK menyentuh MSFX Points/XP/leaderboard.
// Mode RESMI (Tahap 4, hanya bila ctx.api tersedia & server siap): hasil dikirim ke backend untuk diverifikasi; skor/XP resmi HANYA yang dikembalikan server (lihat official.js).
import { esc } from "./util.js";

const KEY = "msfx_gc_local_v1";
const ICO = {
  back: '<path d="m15 5-7 7 7 7"/>',
  snd: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>'
};
const ico = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;

/* stylesheet game dimuat lazy sekali saja; `ready` selesai saat CSS siap (atau gagal/timeout 3 dtk) */
export const ready = new Promise(res => {
  try {
    if (document.getElementById("gx-css")) return res();
    const l = document.createElement("link");
    l.id = "gx-css"; l.rel = "stylesheet"; l.href = new URL("./games.css?v=2", import.meta.url).href;
    const tm = setTimeout(res, 3000); l.onload = l.onerror = () => { clearTimeout(tm); res(); };
    document.head.appendChild(l);
  } catch { res(); }
});

/* ---------- hasil LOKAL (bukan skor resmi) ---------- */
export const store = {
  read() { try { const j = JSON.parse(localStorage.getItem(KEY) || "{}"); return j && j.v === 1 && j.g && typeof j.g === "object" ? j : { v: 1, g: {} }; } catch { return { v: 1, g: {} }; } },
  best(g) { return (this.read().g[g] || {}).best || 0; },
  plays(g) { return (this.read().g[g] || {}).plays || 0; },
  last(g) { return (this.read().g[g] || {}).last || []; },
  add(g, e) {
    const d = this.read(), s = d.g[g] || { best: 0, plays: 0, last: [] }, prev = s.best || 0;
    s.best = Math.max(prev, e.score | 0); s.plays = (s.plays || 0) + 1;
    s.last = [Object.assign({ t: Date.now() }, e)].concat(s.last || []).slice(0, 10); d.g[g] = s;
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {}
    return { best: s.best, prev, isNew: (e.score | 0) > prev && (e.score | 0) > 0, plays: s.plays };
  }
};

/* ---------- efek suara (opsional; mengikuti tombol suara Game Center) ---------- */
const TONES = {
  tick: [[660, .05, "sine", .09]],
  coin: [[880, .06, "square", .06], [1320, .09, "square", .06]],
  bar: [[660, .06, "square", .07], [990, .07, "square", .07], [1480, .12, "square", .07]],
  life: [[523, .08, "triangle", .12], [784, .14, "triangle", .12]],
  hit: [[170, .16, "sawtooth", .12], [110, .22, "sawtooth", .12]],
  level: [[523, .09, "triangle", .12], [659, .09, "triangle", .12], [784, .14, "triangle", .12]],
  win: [[523, .1, "triangle", .13], [659, .1, "triangle", .13], [784, .1, "triangle", .13], [1047, .24, "triangle", .13]],
  lose: [[392, .15, "triangle", .13], [330, .15, "triangle", .13], [262, .32, "triangle", .13]],
  ok: [[660, .08, "sine", .12], [880, .13, "sine", .12]],
  bad: [[220, .22, "sawtooth", .08]],
  tap: [[520, .05, "sine", .1]]
};

/* ---------- shell ---------- */
export function createShell(o) {
  let dead = false, audio = null, ovActs = {};
  const timers = new Set(), ints = new Set(), loops = [], cleans = [];
  const el = document.createElement("div");
  el.className = "gx"; el.dataset.g = o.id; el.tabIndex = -1;
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", o.title);
  el.innerHTML = `<header class="gx-top">
    <button class="gx-back" type="button" data-gx="exit" aria-label="Kembali ke Game Center">${ico("back")}<span>Game Center</span></button>
    <h2 class="gx-ttl">${esc(o.title)}</h2>
    <span class="gx-chip" data-gx-chip title="Mode latihan: hasil hanya tersimpan di perangkat ini dan BUKAN skor resmi.">LOKAL</span>
    <button class="gx-ib" type="button" data-gx="snd" aria-label="Suara" aria-pressed="true"></button>
    <button class="gx-ib" type="button" data-gx="pause" aria-label="Jeda" hidden>${ico("pause")}</button>
  </header>
  <div class="gx-hud" aria-live="off"></div>
  <main class="gx-stage"></main>
  <div class="gx-ov" hidden></div>`;
  o.host.appendChild(el);
  const $ = s => el.querySelector(s);
  /* ---- mode permainan: LATIHAN (lokal) / RESMI (diverifikasi server). Mode Resmi hanya ditawarkan bila klien API ada DAN server menjawab siap. ---- */
  const PREF = "gc_mode", api = o.api && typeof o.api.probe === "function" ? o.api : null;
  const prefGet = () => { try { return localStorage.getItem(PREF); } catch { return null; } };
  let mode = "practice", avail = api ? null : { ok: false, kind: "off" }, probeDone = !api, picked = false, curIntro = null;
  const OFFICIAL_NOTE = "Mode Resmi: hasil dikirim ke server untuk diverifikasi. Hanya hasil yang lolos verifikasi yang dihitung sebagai skor resmi dan memberi XP (XP terpisah dari MSFX Points). Tidak ada hadiah uang.";
  function paintChip() {
    const c = $("[data-gx-chip]"); if (!c) return; const off = mode === "official";
    c.textContent = off ? "RESMI" : "LOKAL"; c.classList.toggle("is-official", off);
    c.title = off ? "Mode Resmi: hasil dikirim ke server dan hanya yang terverifikasi dihitung sebagai skor resmi." : "Mode latihan: hasil hanya tersimpan di perangkat ini dan BUKAN skor resmi.";
  }
  function paintMode() {
    if (dead) return; paintChip();
    const bo = S.ov.querySelector('[data-a="m-official"]'), bp = S.ov.querySelector('[data-a="m-practice"]'); if (S.ov.hidden || !bo || !bp) return;
    const okOff = !!(avail && avail.ok), chk = !probeDone, nt = S.ov.querySelector("[data-gx-note]"), mn = S.ov.querySelector("[data-gx-mnote]");
    bo.disabled = !okOff; bo.classList.toggle("is-on", mode === "official"); bp.classList.toggle("is-on", mode !== "official");
    bo.setAttribute("aria-checked", String(mode === "official")); bp.setAttribute("aria-checked", String(mode !== "official"));
    bo.querySelector("small").textContent = chk ? "Memeriksa server…" : okOff ? "Diverifikasi server · bisa dapat XP" : "Tidak tersedia";
    if (nt && curIntro) nt.textContent = mode === "official" ? (curIntro.noteOfficial || OFFICIAL_NOTE) : (curIntro.note || "");
    const sb = S.ov.querySelector('[data-a="start"]'); if (sb && curIntro && !sb.disabled) sb.textContent = mode === "official" ? (curIntro.startOfficial || curIntro.start || "Mulai") : (curIntro.start || "Mulai");
    if (mn) {
      const p = okOff && avail.progress; mn.hidden = false;
      mn.textContent = mode === "official" ? (p && p.today ? `Hari ini: ${p.today.xp} / ${p.today.cap} XP · Level ${p.level}` : "") : (!chk && !okOff ? (avail && avail.message ? avail.message + " Kamu tetap bisa berlatih." : "") : "");
      mn.hidden = !mn.textContent;
    }
  }
  const settle = new Promise(res => {
    if (!api) return res();
    const tm = setTimeout(res, 2500), fin = r => { clearTimeout(tm); avail = r || { ok: false, kind: "network" }; probeDone = true; if (avail.ok && !picked && prefGet() !== "practice") mode = "official"; paintMode(); res(); };
    try { api.probe().then(fin, () => fin(null)); } catch { fin(null); }
  });
  const S = {
    el, stage: $(".gx-stage"), hud: $(".gx-hud"), ov: $(".gx-ov"), onPause: null, onHidden: null, api,
    get dead() { return dead; },
    get mode() { return mode; },
    /* ganti mode secara terprogram (mis. "Main Latihan" setelah mode Resmi gagal); tidak mengubah preferensi tersimpan */
    setMode(m) { mode = m === "official" && avail && avail.ok ? "official" : "practice"; paintChip(); },
    snd: () => { try { return !!o.snd(); } catch { return true; } },
    /* --- pendaftaran sumber daya: semuanya dibersihkan di destroy() --- */
    on(target, type, fn, opts) { target.addEventListener(type, fn, opts); cleans.push(() => target.removeEventListener(type, fn, opts)); },
    later(fn, ms) { const id = setTimeout(() => { timers.delete(id); if (!dead) fn(); }, ms); timers.add(id); return id; },
    cancel(id) { if (id != null) { clearTimeout(id); timers.delete(id); } },
    every(fn, ms) { const id = setInterval(() => { if (!dead) fn(); }, ms); ints.add(id); return id; },
    stopEvery(id) { if (id != null) { clearInterval(id); ints.delete(id); } },
    /* loop rAF tunggal: start() idempoten (tidak pernah ada dua loop), dt dalam detik, dibatasi 0,05 */
    loop(fn) {
      let id = 0, last = 0, run = false;
      const tick = t => { if (!run || dead) return; const dt = last ? Math.min(0.05, Math.max(0, (t - last) / 1000)) : 0; last = t; id = requestAnimationFrame(tick); fn(dt, t); };
      const L = { start() { if (run || dead) return; run = true; last = 0; id = requestAnimationFrame(tick); }, stop() { run = false; if (id) cancelAnimationFrame(id); id = 0; }, get running() { return run; } };
      loops.push(L); return L;
    },
    cleanup(fn) { cleans.push(fn); },
    /* --- overlay --- */
    show(html, acts, cls) {
      if (dead) return; ovActs = acts || {};
      S.ov.className = "gx-ov" + (cls ? " " + cls : ""); S.ov.innerHTML = html; S.ov.hidden = false; S.ov.scrollTop = 0;
      const b = S.ov.querySelector("[data-a]"); if (b) { try { b.focus({ preventScroll: true }); } catch {} }
    },
    hide() { ovActs = {}; S.ov.hidden = true; S.ov.innerHTML = ""; try { el.focus({ preventScroll: true }); } catch {} },
    get overlayOpen() { return !S.ov.hidden; },
    intro(d, onStart) {
      curIntro = d;
      const togg = api ? `<div class="gx-mode" role="radiogroup" aria-label="Mode permainan">
          <button class="gx-mb" type="button" role="radio" data-a="m-official" aria-checked="false"><b>Resmi</b><small>Memeriksa server…</small></button>
          <button class="gx-mb" type="button" role="radio" data-a="m-practice" aria-checked="true"><b>Latihan</b><small>Hanya di perangkat ini</small></button></div>
        <p class="gx-mnote" data-gx-mnote role="status" hidden></p>` : "";
      const run = async () => {
        if (api && !probeDone) { const b = S.ov.querySelector('[data-a="start"]'); if (b) b.disabled = true; await settle; if (dead) return; }
        onStart();
      };
      S.show(`<div class="gx-card"><div class="gx-ihd"><h3>${esc(d.title)}</h3><p>${esc(d.tag || "")}</p></div>
        <ul class="gx-how">${d.how.map(t => `<li>${t}</li>`).join("")}</ul>
        ${togg}<p class="gx-note" data-gx-note>${esc(d.note || "")}</p>
        <p class="gx-best">${S.bestLine(o.id)}</p>
        <div class="gx-btns"><button class="gx-btn" type="button" data-a="start">${esc(d.start || "Mulai")}</button></div></div>`,
        { start: api ? run : onStart, "m-official": () => { if (avail && avail.ok) { picked = true; mode = "official"; try { localStorage.setItem(PREF, "official"); } catch {} paintMode(); } }, "m-practice": () => { picked = true; mode = "practice"; try { localStorage.setItem(PREF, "practice"); } catch {} paintMode(); } });
      paintMode();
    },
    bestLine(g) { const b = store.best(g), n = store.plays(g); return n ? `Rekor lokal di perangkat ini: <b>${b}</b> · ${n}× bermain` : "Belum ada rekor lokal di perangkat ini."; },
    /* hitung mundur 3-2-1-GO; mengembalikan fungsi pembatal */
    countdown(done, n = 3) {
      let i = n, t = null, stopped = false;
      const step = () => {
        if (dead || stopped) return;
        if (i > 0) { S.show(`<div class="gx-cd" role="status" aria-live="assertive"><b>${i}</b><small>Bersiap…</small></div>`, null, "gx-ov-cd"); S.sfx("tick"); i--; t = S.later(step, 800); }
        else { S.show('<div class="gx-cd is-go" role="status" aria-live="assertive"><b>GO!</b></div>', null, "gx-ov-cd"); S.sfx("level"); t = S.later(() => { if (!stopped) { S.hide(); done(); } }, 450); }
      };
      step();
      return () => { stopped = true; S.cancel(t); };
    },
    pauseMenu(acts) {
      S.show(`<div class="gx-card"><div class="gx-ihd"><h3>Dijeda</h3><p>Permainan berhenti sampai kamu melanjutkan.</p></div>
        <div class="gx-btns col"><button class="gx-btn" type="button" data-a="resume">Lanjutkan</button><button class="gx-btn alt" type="button" data-a="again">Ulangi dari awal</button><button class="gx-btn alt" type="button" data-a="exit">Kembali ke Game Center</button></div></div>`,
        Object.assign({ exit: () => o.exit() }, acts));
    },
    /* layar hasil. r: {cls,title,score,rows:[[label,nilai]],extra,note,official}, acts: {again, ...}
       r.official = true -> hasil MODE RESMI: ada panel status pengiriman [data-sub] (diisi official.js); skor yang tampil adalah skor LOKAL sampai server memverifikasi. */
    result(r, acts) {
      const off = !!r.official, sid = typeof r.official === "string" ? r.official : "";
      S.show(`<div class="gx-card gx-res"><div class="gx-rt${r.cls ? " is-" + esc(r.cls) : ""}">${esc(r.title)}</div>
        <div class="gx-rs"><small>${esc(r.scoreLabel || "Skor")}</small><b>${esc(r.score)}</b>${r.isNew ? '<em>Rekor lokal baru!</em>' : ""}</div>
        ${off ? `<div class="gx-sub is-pending" data-sub data-sid="${esc(sid)}" role="status" aria-live="polite"></div>` : ""}
        <dl class="gx-rows">${(r.rows || []).map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>
        ${r.extra || ""}
        ${off ? "" : `<p class="gx-note">${esc(r.note || "Mode latihan: hasil ini hanya tersimpan di perangkat ini. Bukan skor resmi, belum masuk leaderboard, dan tidak mengubah MSFX Points.")}</p>`}
        <div class="gx-btns col"><button class="gx-btn" type="button" data-a="again">${esc(r.againLabel || "Main Lagi")}</button>${(r.buttons || []).map(([k, l]) => `<button class="gx-btn alt" type="button" data-a="${esc(k)}">${esc(l)}</button>`).join("")}<button class="gx-btn alt" type="button" data-a="exit">Kembali ke Game Center</button></div></div>`,
        Object.assign({ exit: () => o.exit() }, acts), "gx-ov-res");
    },
    /* panel status pengiriman (hanya hasil mode Resmi). `sid` = sesi pemilik panel: jawaban terlambat untuk sesi lama TIDAK menimpa layar hasil sesi lain.
       Mengembalikan false bila layar hasil sudah diganti/ditutup. */
    cardIs(sid) { const e = S.ov && !S.ov.hidden && S.ov.querySelector("[data-sub]"); return !dead && !!e && (!sid || e.dataset.sid === sid); },
    subSet(html, cls, sid) { if (!S.cardIs(sid)) return false; const e = S.ov.querySelector("[data-sub]"); e.className = "gx-sub " + (cls || ""); e.innerHTML = html; return true; },
    /* perbarui angka skor besar pada layar hasil (mis. dari skor LOKAL menjadi skor RESMI dari server) */
    scoreSet(label, value, sid) { if (!S.cardIs(sid)) return false; const e = S.ov.querySelector(".gx-rs"); if (!e) return false; const l = e.querySelector("small"), b = e.querySelector("b"); if (l && label != null) l.textContent = label; if (b && value != null) b.textContent = value; const em = e.querySelector("em"); if (em) em.remove(); return true; },
    setPausable(on) { const b = $('[data-gx="pause"]'); if (b) b.hidden = !on; },
    paintSnd() { const b = $('[data-gx="snd"]'); if (!b) return; const on = S.snd(); b.innerHTML = ico(on ? "snd" : "mute"); b.setAttribute("aria-pressed", String(on)); b.title = on ? "Suara aktif" : "Suara mati"; },
    sfx(name) {
      if (dead || !S.snd()) return;
      try {
        const A = window.AudioContext || window.webkitAudioContext, T = TONES[name]; if (!A || !T) return;
        audio = audio || new A(); const c = audio; if (c.state === "suspended") c.resume().catch(() => {});
        let t = c.currentTime;
        for (const [f, d, type, v] of T) {
          const os = c.createOscillator(), g = c.createGain(); os.type = type || "sine"; os.frequency.value = f;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v || .1, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + d);
          os.connect(g); g.connect(c.destination); os.start(t); os.stop(t + d + .03); t += d * .8;
        }
      } catch {}
    },
    destroy() {
      if (dead) return; dead = true;
      loops.forEach(l => l.stop()); timers.forEach(clearTimeout); ints.forEach(clearInterval); timers.clear(); ints.clear();
      cleans.splice(0).reverse().forEach(f => { try { f(); } catch {} });
      try { audio && audio.close && audio.close(); } catch {} audio = null;
      el.remove();
    }
  };
  /* tombol header */
  S.on(el, "click", e => {
    const g = e.target.closest("[data-gx]"), a = e.target.closest("[data-a]");
    if (g) { const k = g.dataset.gx; if (k === "exit") return o.exit(); if (k === "snd") { try { o.setSnd(!S.snd()); } catch {} return S.paintSnd(); } if (k === "pause") return S.onPause && S.onPause(); }
    if (a && S.ov.contains(a) && ovActs[a.dataset.a]) { e.preventDefault(); ovActs[a.dataset.a](); }
  });
  /* aplikasi masuk background / tab disembunyikan -> game menjeda dirinya */
  S.on(document, "visibilitychange", () => { if (document.hidden && S.onHidden) S.onHidden(); });
  S.on(window, "pagehide", () => { if (S.onHidden) S.onHidden(); });
  S.paintSnd();
  return S;
}
