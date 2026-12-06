// MSFX GAME CENTER (Tahap 4) — pembuatan tantangan & VALIDASI hasil per game. Fungsi murni (tanpa jaringan/database), mudah diuji.
// Prinsip: skor resmi SELALU dihitung ulang oleh server dari data yang bisa diverifikasi; angka skor kiriman klien hanya dipakai sebagai
// pemeriksaan kecocokan (claim), bukan sumber kebenaran. Hasil yang tidak bisa dibuktikan -> "unverified" (tidak ada XP/leaderboard).
//   gold  : replay deterministik penuh (seed dari server + log input per tick) memakai gold-logic.js yang SAMA dengan klien.
//   rush  : replay urutan panggilan logika (spawn/shown/tap/miss/pause) + batas mekanis + kewajaran waktu reaksi (TIDAK bisa membuktikan manusia).
//   quiz  : soal & kunci hanya di server (token tersegel); jawaban dinilai server.
//   mkt   : skenario SIMULASI dibangkitkan server (acak kripto), hasil tersembunyi sampai pilihan dikirim; waktu keputusan diukur SERVER.
//   pat   : replay deterministik penuh (papan diacak dari seed server + log ketukan) memakai pattern-logic.js yang SAMA dengan klien.
//   rsk   : replay deterministik penuh (8 jalur harga dibangkitkan dari seed server sebelum pemain beraksi + log aksi per tick) memakai risk-logic.js yang SAMA dengan klien.
"use strict";
const S = require("./gc-seal.js"), RU = require("./gc-rules.js"), QB = require("./gc-quiz-bank.js");
const G = require("./gc-shared/gold-logic.js"), R = require("./gc-shared/rush-logic.js"), Q = require("./gc-shared/quiz-logic.js"), M = require("./gc-shared/market-logic.js"), MD = require("./gc-shared/market-data.js");
const P = require("./gc-shared/pattern-logic.js"), RK = require("./gc-shared/risk-logic.js");

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const un = (rc, extra) => Object.assign({ status: "unverified", rc }, extra || {});
const round = (v, d) => { const p = Math.pow(10, d); return Math.round(v * p) / p; };

/* ===================== GOLD HUNTER ===================== */
const TICK = 1 / 60, MAX_TICKS = 3800;
const gold = {
  maxBody: 110000,
  create() { const sd = S.rndSeed(); return { pub: { seed: sd, tps: 60 }, sec: { sd } }; },
  // sub: { n: jumlah tick, log: [gap,dir,tx, ...], c: { score, st:"won"|"lost" } }
  verify(sec, sub, ctx) {
    if (!sub || typeof sub !== "object" || !Array.isArray(sub.log) || !sub.c || typeof sub.c !== "object") return un("bad_shape");
    const n = sub.n, log = sub.log, c = sub.c;
    if (!isInt(n, 1, MAX_TICKS) || log.length % 3 !== 0 || log.length > 3 * MAX_TICKS || !isInt(c.score, 0, 1e7) || (c.st !== "won" && c.st !== "lost")) return un("bad_shape");
    const at = [], dirs = [], txs = []; let cum = 0;
    for (let i = 0; i < log.length; i += 3) {
      const gap = log[i], dir = log[i + 1], tx = log[i + 2];
      if (!isInt(gap, 0, MAX_TICKS) || !(dir === -1 || dir === 0 || dir === 1) || !isInt(tx, -1, G.CFG.W)) return un("bad_log");
      if (i > 0 && gap === 0) return un("bad_log");          // klien hanya mencatat SATU perubahan per tick
      cum += gap; if (cum >= n) return un("bad_log");        // perubahan input harus terjadi sebelum game berakhir
      at.push(cum); dirs.push(dir); txs.push(tx);
    }
    const s = G.createGold(sec.sd); let e = 0, dir = 0, tx = -1, k = 0;
    while (s.status === "play" && k < MAX_TICKS) {
      while (e < at.length && at[e] === k) { dir = dirs[e]; tx = txs[e]; e++; }
      G.step(s, TICK, dir, tx < 0 ? null : tx); k++;
    }
    const claimed = { score: c.score };
    if (s.status === "play") return un("no_end", { claimed });
    if (k !== n || s.status !== c.st || s.score !== c.score) return un("claim_mismatch", { claimed });
    if (ctx.elapsed < (k * 1000) / 60 - 1500) return un("too_fast", { claimed });          // simulasi tidak boleh lebih cepat dari waktu nyata sejak sesi dibuat
    if (s.score > RU.MAX_SCORE.gold) return un("over_cap", { claimed });
    return { status: "verified", score: s.score, method: "replay", trust: "high",
      stats: { lvl: s.level, coins: s.coins, bars: s.bars, hits: s.hits, combo: s.bestCombo, won: s.status === "won", ticks: k } };
  }
};

/* ===================== REACTION RUSH ===================== */
// Slack hanya toleransi jitter frame/jaringan; tidak memberi keuntungan skor (waktu reaksi dihitung dari selisih shown→tap yang dicatat klien).
const RUSH = { SPAWN_SLACK: 2000, SHOWN_SLACK: 1000, END_SLACK: 2500, JITTER: 60, MAX_EV: 700, MAX_PAUSES: 20, MAX_T: 400000 };
const rush = {
  maxBody: 40000,
  create() { const sd = S.rndSeed(); return { pub: { seed: sd, duration: R.CFG.DURATION }, sec: { sd } }; },
  // sub: { ev: [["s",cell,t],["w",t],["t",cell,t],["m",cell,t],["p",t],["r",t]...], end: t, c: { score, hits, miss, err } }
  // Urutan = URUTAN PEMROSESAN di klien; t = argumen `now` (ms, relatif terhadap begin) yang dipakai klien pada panggilan itu.
  verify(sec, sub, ctx) {
    if (!sub || typeof sub !== "object" || !Array.isArray(sub.ev) || !sub.c || typeof sub.c !== "object" || !isInt(sub.end, 1, RUSH.MAX_T)) return un("bad_shape");
    const c = sub.c; if (!isInt(c.score, 0, 1e7) || !isInt(c.hits, 0, 1e4) || !isInt(c.miss, 0, 1e4) || !isInt(c.err, 0, 1e4) || sub.ev.length > RUSH.MAX_EV) return un("bad_shape");
    const claimed = { score: c.score };
    const s = R.createRush(sec.sd); R.begin(s, 0);
    let last = 0, pauses = 0, done = false;
    for (const e of sub.ev) {
      if (done || !Array.isArray(e)) return un("bad_log", { claimed });
      const k = e[0]; let t, cell = -1;
      if (k === "s" || k === "t" || k === "m") { if (e.length !== 3 || !isInt(e[1], 0, R.CFG.CELLS - 1)) return un("bad_log", { claimed }); cell = e[1]; t = e[2]; }
      else if (k === "w" || k === "p" || k === "r") { if (e.length !== 2) return un("bad_log", { claimed }); t = e[1]; }
      else return un("bad_log", { claimed });
      if (!isInt(t, 0, RUSH.MAX_T) || t < last - RUSH.JITTER) return un("bad_order", { claimed });
      last = Math.max(last, t);
      if (k === "s") {
        if (s.status !== "run" || s.target) return un("bad_spawn", { claimed });
        const due = s.nextSpawnAt; if (t - due > RUSH.SPAWN_SLACK) return un("bad_spawn_time", { claimed });
        const sp = R.tick(s, t).find(x => x.type === "spawn"); if (!sp || sp.cell !== cell) return un("bad_cell", { claimed });
      } else if (k === "m") {
        const tg = s.target; if (s.status !== "run" || !tg || tg.shownAt == null) return un("bad_miss", { claimed });
        if (t - tg.expireAt > RUSH.SPAWN_SLACK) return un("bad_miss_time", { claimed });
        const ms = R.tick(s, t).find(x => x.type === "miss"); if (!ms || ms.cell !== cell) return un("bad_miss", { claimed });
      } else if (k === "w") {
        const tg = s.target; if (s.status !== "run" || !tg || tg.shownAt != null) return un("bad_shown", { claimed });
        if (t < tg.spawnAt || t - tg.spawnAt > RUSH.SHOWN_SLACK) return un("bad_shown_time", { claimed });
        R.shown(s, t);
      } else if (k === "t") {
        const r = R.tap(s, cell, t); if (r.type === "ignored") return un("bad_tap", { claimed });     // (ketukan < MIN_REACT sudah dihitung "early" oleh logika bersama)
      } else if (k === "p") { if (s.status !== "run" || ++pauses > RUSH.MAX_PAUSES) return un("bad_pause", { claimed }); R.pause(s, t); }
      else if (k === "r") { if (s.status !== "pause") return un("bad_pause", { claimed }); R.resume(s, t); }
    }
    if (s.status !== "run") return un("no_end", { claimed });
    if (sub.end < s.endAt || sub.end - s.endAt > RUSH.END_SLACK || sub.end < last - RUSH.JITTER) return un("bad_end", { claimed });
    if (!R.tick(s, sub.end).some(x => x.type === "done") || s.status !== "done") return un("no_end", { claimed });
    if (s.score !== c.score || s.hits !== c.hits || s.misses !== c.miss || s.errors !== c.err) return un("claim_mismatch", { claimed });
    if (ctx.elapsed < sub.end - 1000) return un("too_fast", { claimed });
    if (s.score > RU.MAX_SCORE.rush) return un("over_cap", { claimed });
    // Kewajaran waktu reaksi. Waktu diukur di perangkat pemain sehingga TIDAK bisa membuktikan bahwa pemainnya manusia; ini hanya menyaring pola mustahil.
    const rts = s.rts, n = rts.length, mean = n ? rts.reduce((a, b) => a + b, 0) / n : 0, sd = n ? Math.sqrt(rts.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n) : 0;
    if (n >= 8 && mean < 140) return un("rt_suspicious", { claimed });
    if (n >= 8 && sd < 10) return un("rt_robotic", { claimed });
    return { status: "verified", score: s.score, method: "replay-log", trust: "low",
      stats: { hits: s.hits, miss: s.misses, err: s.errors, avg: Math.round(mean), best: n ? Math.min(...rts) : 0 } };
  }
};

/* ===================== TRADING QUIZ ===================== */
const QMIN_MS = 1000;
const quiz = {
  maxBody: 8000,
  create() {
    const rd = QB.buildRound(Q.CFG.COUNT);
    return { pub: { seconds: Q.CFG.SECONDS, count: rd.length, questions: rd.map(r => ({ id: r.q.id, cat: r.q.cat, catName: QB.CATS[r.q.cat], q: r.q.q, opts: r.perm.map(i => r.q.o[i]) })) },
      sec: { q: rd.map(r => [r.q.id, r.perm.join(""), r.ans]) } };
  },
  // sub: { a: [[pilihan(-1..3), ms], ...] } — pilihan = indeks pada urutan TAMPIL; -1 = waktu habis
  verify(sec, sub, ctx) {
    if (!sub || typeof sub !== "object" || !Array.isArray(sub.a) || sub.a.length !== sec.q.length) return un("bad_shape");
    let sumT = 0, ok = 0, to = 0, score = 0; const review = [];
    for (let i = 0; i < sec.q.length; i++) {
      const a = sub.a[i]; if (!Array.isArray(a) || a.length !== 2 || !isInt(a[0], -1, 3) || !isInt(a[1], 0, Q.CFG.SECONDS * 1000)) return un("bad_shape");
      const [id, , ans] = sec.q[i], q = QB.byId(id); if (!q) return un("bank_changed");
      const c = a[0], t = c < 0 ? Q.CFG.SECONDS * 1000 : Math.max(QMIN_MS, a[1]), correct = c === ans;
      sumT += t; if (c < 0) to++; if (correct) ok++;
      const pts = correct ? Q.scoreAnswer(true, (Q.CFG.SECONDS * 1000 - t) / 1000) : 0; score += pts;
      review.push({ ans, why: q.why, ok: correct, pts });
    }
    const claimed = {};
    if (sumT > ctx.elapsed + 3000) return un("time_inconsistent", { claimed });        // waktu menjawab yang diklaim tidak boleh melebihi waktu nyata sejak sesi dibuat
    if (ctx.elapsed < sec.q.length * QMIN_MS) return un("too_fast", { claimed });
    if (score > RU.MAX_SCORE.quiz) return un("over_cap", { claimed });
    return { status: "verified", score, method: "server-key", trust: "medium", review,
      stats: { n: sec.q.length, ok, to, wrong: sec.q.length - ok - to, avg: round(sumT / sec.q.length / 1000, 1) } };
  }
};

/* ===================== MARKET CHALLENGE ===================== */
// Skenario SIMULASI: kerangka cerita dari market-data.js (publik), tetapi setiap sesi memakai seed acak kriptografis, skala harga, derau, dan
// target segmen yang diacak server -> hasil tersembunyi tidak dapat diturunkan dari data publik. Judul/penjelasan baru dibuka setelah pilihan dikirim.
const mktBuild = base => { const sp = { start: base.start, seed: base.seed, segs: base.segs }; return sp; };
function mktInstance() {
  for (let i = 0; i < 60; i++) {
    const base = MD.SPECS[S.rndInt(0, MD.SPECS.length)], f = 0.6 + S.rndFloat(), vf = 0.85 + S.rndFloat() * 0.3, j = () => 1 + (S.rndFloat() - 0.5) * 0.0024;
    const spec = { start: round(base.start * f, 2), seed: S.rndSeed(), segs: base.segs.map(g => ({ n: g.n, to: round(g.to * f * j(), 2), vol: round(g.vol * vf, 3) })) };
    const all = M.genCandles(spec), out = M.outcomeOf({ visible: all.slice(0, M.CFG.VISIBLE), future: all.slice(M.CFG.VISIBLE, M.CFG.VISIBLE + M.CFG.FUTURE) });
    if (out.label !== base.expect || Math.abs(Math.abs(out.pct) - M.CFG.THR) < 0.08) continue;    // penjelasan harus konsisten dengan data & tidak mepet ambang
    return { base, spec };
  }
  const base = MD.SPECS[S.rndInt(0, MD.SPECS.length)]; return { base, spec: mktBuild(base) };      // cadangan: skenario Tahap 3 yang sudah terbukti konsisten
}
const mktSpec = sec => ({ start: sec.st, seed: sec.sd, segs: sec.sg.map(([n, to, vol]) => ({ n, to, vol })) });
const mkt = {
  maxBody: 4000,
  create() {
    const { base, spec } = mktInstance(), all = M.genCandles(spec);
    return { pub: { label: MD.LABEL, title: "Skenario " + MD.LABEL, level: base.level, seconds: M.CFG.SECONDS, thr: M.CFG.THR, visible: all.slice(0, M.CFG.VISIBLE), futureN: M.CFG.FUTURE },
      sec: { sp: base.id, st: spec.start, sd: spec.seed, sg: spec.segs.map(g => [g.n, g.to, g.vol]) } };
  },
  // sub: { choice: "NAIK"|"DATAR"|"TURUN"|null }
  verify(sec, sub, ctx) {
    if (!sub || typeof sub !== "object" || !(sub.choice === null || ["NAIK", "DATAR", "TURUN"].includes(sub.choice))) return un("bad_shape");
    const base = MD.SPECS.find(x => x.id === sec.sp); if (!base || !Array.isArray(sec.sg)) return un("bad_session");
    const all = M.genCandles(mktSpec(sec)), sc = { visible: all.slice(0, M.CFG.VISIBLE), future: all.slice(M.CFG.VISIBLE, M.CFG.VISIBLE + M.CFG.FUTURE) }, out = M.outcomeOf(sc);
    if (ctx.elapsed < 800) return un("too_fast", { claimed: {} });
    const lat = ctx.elapsed - 1500, late = lat > (M.CFG.SECONDS + 2) * 1000, choice = late ? null : sub.choice;   // waktu keputusan = waktu SERVER (kurangi toleransi jaringan)
    const left = Math.max(0, M.CFG.SECONDS - Math.max(0, lat) / 1000), g = M.grade(choice, out.label, left);
    return { status: "verified", score: g.pts, method: "server-scenario", trust: "high",
      stats: { ok: g.ok, timeout: !choice, choice: choice || "", outcome: out.label, pct: round(out.pct, 2), scn: base.id },
      review: { title: base.title, level: base.level, why: base.why, outcome: out.label, pct: round(out.pct, 2), future: sc.future } };
  }
};

/* ===================== PATTERN MATCH ===================== */
// Papan diacak server dari seed, lalu SELURUH ketukan pemain diputar ulang dengan pattern-logic.js yang sama dengan klien: skor resmi selalu
// hasil hitung-ulang server. Batas jujur: susunan kartu ikut diketahui perangkat pemain (kartu harus digambar setelah dibuka), jadi replay
// membuktikan skor berasal dari urutan ketukan yang dikirim, bukan membuktikan pemainnya manusia — sama seperti seed Gold Hunter.
// Jeda minimum antar-ketukan (120 ms) + kunci kartu salah (700 ms) membatasi kecepatan satu putaran, dan too_fast menolak hasil yang
// lebih cepat dari waktu nyata sejak sesi dibuat.
const PAT = { MAX_EV: 260, JITTER: 60, END_SLACK: 1200, MAX_T: 200000 };   // END_SLACK hanya menyerap bolak-balik jaringan (buat sesi -> kirim hasil):
                                                                           // harus JAUH di bawah durasi tercepat satu papan tuntas (16 x MIN_GAP = 1920 ms),
                                                                           // kalau tidak pemeriksaan too_fast tidak pernah menolak apa pun.
const pat = {
  maxBody: 24000,
  create() { const sd = S.rndSeed(); return { pub: { seed: sd, pairs: P.CFG.PAIRS, cards: P.CARDS, duration: P.CFG.DURATION }, sec: { sd } }; },
  // sub: { ev: [[kartu, t], ...], end: t, c: { score, st:"won"|"lost", m: pasangan benar, x: tebakan salah } }
  verify(sec, sub, ctx) {
    if (!sub || typeof sub !== "object" || !Array.isArray(sub.ev) || !sub.c || typeof sub.c !== "object") return un("bad_shape");
    const c = sub.c;
    if (!isInt(c.score, 0, 1e7) || !isInt(c.m, 0, P.CFG.PAIRS) || !isInt(c.x, 0, 1e4) || (c.st !== "won" && c.st !== "lost")) return un("bad_shape");
    if (sub.ev.length > PAT.MAX_EV || !isInt(sub.end, 0, PAT.MAX_T)) return un("bad_shape");
    const claimed = { score: c.score };
    const s = P.createPattern(sec.sd); P.begin(s, 0);
    let last = 0;
    for (const e of sub.ev) {
      if (!Array.isArray(e) || e.length !== 2) return un("bad_log", { claimed });
      const i = e[0], t = e[1];
      if (!isInt(i, 0, P.CARDS - 1) || !isInt(t, 0, PAT.MAX_T)) return un("bad_log", { claimed });
      if (t < last - PAT.JITTER) return un("bad_order", { claimed });
      last = Math.max(last, t);
      P.flip(s, i, t);
    }
    if (sub.end < last - PAT.JITTER) return un("bad_order", { claimed });
    P.settle(s, sub.end);
    if (s.status === "run") return un("no_end", { claimed });
    const st = P.stats(s);
    if (s.status !== c.st || s.score !== c.score || st.matches !== c.m || st.misses !== c.x) return un("claim_mismatch", { claimed });
    if (ctx.elapsed < sub.end - PAT.END_SLACK) return un("too_fast", { claimed });
    if (s.score > RU.MAX_SCORE.pat) return un("over_cap", { claimed });
    return { status: "verified", score: s.score, method: "replay", trust: "high",
      stats: { score: s.score, pairs: st.matches, misses: st.misses, flips: st.flips, acc: st.acc, perfect: st.perfect, won: st.won, secs: round(st.used / 1000, 1) } };
  }
};

/* ===================== RISK GUARD ===================== */
// Delapan jalur harga dibangkitkan SEKALI dari seed server saat createRisk(), sebelum pemain beraksi, sehingga aksi pemain tidak pernah
// menggeser aliran angka acak dan replay selalu bit-identik. Log = [gap, aksi] per tick, bentuk yang sama dengan Gold Hunter.
// Maksimum satu aksi per tick (gap 0 hanya untuk entri pertama), aksi harus terjadi sebelum permainan berakhir, dan too_fast menolak
// permainan yang disimulasikan lebih cepat dari 10 tick per detik.
const RSK = { MAX_LOG: 120, SLACK_MS: 1500 };
const rsk = {
  maxBody: 20000,
  create() { const sd = S.rndSeed(); return { pub: { seed: sd, rounds: RK.CFG.ROUNDS, tps: RK.CFG.TPS, roundTicks: RK.CFG.ROUND_TICKS, start: RK.CFG.START, margin: RK.CFG.MARGIN }, sec: { sd } }; },
  // sub: { n: jumlah tick, log: [gap, aksi, ...] (aksi 1 = potong, 2 = separuh), c: { score, st:"won"|"lost" } }
  verify(sec, sub, ctx) {
    if (!sub || typeof sub !== "object" || !Array.isArray(sub.log) || !sub.c || typeof sub.c !== "object") return un("bad_shape");
    const n = sub.n, log = sub.log, c = sub.c;
    if (!isInt(n, 1, RK.MAX_TICKS) || log.length % 2 !== 0 || log.length > 2 * RSK.MAX_LOG) return un("bad_shape");
    if (!isInt(c.score, 0, 1e7) || (c.st !== "won" && c.st !== "lost")) return un("bad_shape");
    const claimed = { score: c.score };
    const at = [], acts = []; let cum = 0;
    for (let i = 0; i < log.length; i += 2) {
      const gap = log[i], a = log[i + 1];
      if (!isInt(gap, 0, RK.MAX_TICKS) || (a !== 1 && a !== 2)) return un("bad_log", { claimed });
      if (i > 0 && gap === 0) return un("bad_log", { claimed });            // klien hanya mencatat SATU aksi per tick
      cum += gap; if (cum > n) return un("bad_log", { claimed });            // aksi tidak boleh melewati tick terakhir yang dimainkan
                                                                              // (cum === n sah: itu aksi POTONG yang MENGAKHIRI permainan di tick terakhir;
                                                                              //  bila permainan justru berakhir karena step, aksi itu tak terpakai dan tertangkap oleh pemeriksaan e < at.length)
      at.push(cum); acts.push(a);
    }
    const s = RK.createRisk(sec.sd); RK.begin(s);
    let e = 0, k = 0;
    while (s.status === "play" && k < RK.MAX_TICKS) {
      while (e < at.length && at[e] === k) { RK.act(s, acts[e] === 1 ? "cut" : "half"); e++; }
      if (s.status !== "play") break;
      RK.step(s); k++;
    }
    if (s.status === "play") return un("no_end", { claimed });
    if (e < at.length) return un("bad_log", { claimed });                   // ada aksi yang tidak pernah terpakai -> log tidak konsisten
    const st = RK.stats(s);
    if (k !== n || s.status !== c.st || st.score !== c.score) return un("claim_mismatch", { claimed });
    if (ctx.elapsed < (k * 1000) / RK.CFG.TPS - RSK.SLACK_MS) return un("too_fast", { claimed });
    if (st.score > RU.MAX_SCORE.rsk) return un("over_cap", { claimed });
    return { status: "verified", score: st.score, method: "replay", trust: "high",
      stats: { score: st.score, eq: st.eq, pnl: st.pnl, rounds: st.rounds, cut: st.cut, stopped: st.stopped, held: st.held, won: st.won, ticks: k } };
  }
};

const GAMES = { gold, quiz, rush, mkt, pat, rsk };
module.exports = { GAMES, RUSH, TICK, MAX_TICKS, QMIN_MS, PAT, RSK, mktInstance };
