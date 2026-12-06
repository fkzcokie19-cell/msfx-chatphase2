// Uji LOGIKA 4 mini-game Game Center (Tahap 3) — murni Node, tanpa browser/jaringan/Firebase.
// Modul game adalah ES module tanpa package.json bertipe module, jadi tes menyalin game/games/*.js ke folder sementara dengan {"type":"module"}.
// Jalankan: node tests/games-logic.test.js
const fs = require("fs"), os = require("os"), path = require("path"), { pathToFileURL } = require("url");
const SRC = path.join(__dirname, "..", "game", "games");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "msfx-games-"));
fs.writeFileSync(path.join(tmp, "package.json"), '{"type":"module"}');
for (const f of fs.readdirSync(SRC)) if (f.endsWith(".js")) fs.copyFileSync(path.join(SRC, f), path.join(tmp, f));
const imp = f => import(pathToFileURL(path.join(tmp, f)).href);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m); } };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

(async () => {
  const U = await imp("util.js"), G = await imp("gold-logic.js"), Q = await imp("quiz-logic.js"), QD = await imp("quiz-data.js"),
    R = await imp("rush-logic.js"), M = await imp("market-logic.js"), MD = await imp("market-data.js");

  /* ================= util ================= */
  { const r1 = U.mulberry32(5), r2 = U.mulberry32(5); const a = [r1(), r1(), r1()], b = [r2(), r2(), r2()];
    ok(JSON.stringify(a) === JSON.stringify(b) && a.every(x => x >= 0 && x < 1), "util: PRNG deterministik (seed sama = urutan sama) dan dalam [0,1)");
    const arr = [1, 2, 3, 4, 5, 6], sh = U.shuffle(arr, U.mulberry32(3));
    ok(arr.join() === "1,2,3,4,5,6" && sh.slice().sort().join() === arr.join(), "util: shuffle tidak mengubah array asal dan hanya permutasi");
    ok(U.fmtNum(1234567) === "1.234.567" && U.fmtClock(75) === "1:15" && U.fmtClock(5) === "0:05", "util: format angka & jam");
    ok(U.esc('<a href="x">&\'') === "&lt;a href=&quot;x&quot;&gt;&amp;&#39;", "util: esc menetralkan HTML"); }

  /* ================= GOLD HUNTER ================= */
  const C = G.CFG;
  const mk = (seed = 1) => { const s = G.createGold(seed); s.spawnT = 1e9; return s; };      // tanpa spawn acak -> uji terkontrol
  const itemAt = (s, kind, x, y, vy = 0) => s.items.push({ id: s.id++, kind, x, y, vy, r: G.ITEM[kind].r });
  { const a = G.createGold(7), b = G.createGold(7); for (let i = 0; i < 600; i++) { G.step(a, 1 / 60, i % 90 < 45 ? 1 : -1); G.step(b, 1 / 60, i % 90 < 45 ? 1 : -1); }
    ok(JSON.stringify([a.score, a.lives, a.px, a.items.length, a.t]) === JSON.stringify([b.score, b.lives, b.px, b.items.length, b.t]), "gold: simulasi deterministik (seed + input sama = hasil sama)"); }
  { const s = mk(); itemAt(s, "coin", s.px, C.PY + 25); G.step(s, 1 / 60);
    ok(s.score === 10 && s.combo === 1 && s.coins === 1 && s.items.length === 0 && s.events.some(e => e.type === "coin"), "gold: koin yang menyentuh pemain = +10, kombo 1, item hilang"); }
  { const s = mk(); itemAt(s, "bar", s.px, C.PY + 25); G.step(s, 1 / 60); ok(s.score === 50 && s.bars === 1, "gold: batangan emas = +50"); }
  { const s = mk(); s.combo = 10; itemAt(s, "coin", s.px, C.PY + 25); G.step(s, 1 / 60); ok(s.score === 20, "gold: kombo 10 beruntun -> pengali x2"); s.combo = 20; itemAt(s, "coin", s.px, C.PY + 25); G.step(s, 1 / 60); ok(s.score === 20 + 30, "gold: kombo 20 -> pengali x3"); ok(G.multiplier(9) === 1 && G.multiplier(10) === 2 && G.multiplier(19) === 2 && G.multiplier(20) === 3 && G.multiplier(99) === 3, "gold: tabel pengali kombo benar (maks x3)"); }
  { const s = mk(); itemAt(s, "coin", 20, C.PY + 25); s.px = C.W - 40; G.step(s, 1 / 60); ok(s.score === 0 && s.items.length === 1, "gold: koin jauh dari pemain tidak terambil"); }
  { const s = mk(); s.combo = 5; itemAt(s, "rock", s.px, C.PY + 25); G.step(s, 1 / 60);
    ok(s.lives === 2 && s.hits === 1 && s.combo === 0 && s.inv > 1.3 && s.events.some(e => e.type === "hit"), "gold: batu = -1 nyawa, kombo reset, kebal sementara");
    itemAt(s, "bomb", s.px, C.PY + 25); G.step(s, 1 / 60); ok(s.lives === 2, "gold: saat kebal, rintangan berikutnya tidak mengurangi nyawa lagi (tak ada double-hit)");
    itemAt(s, "coin", s.px, C.PY + 25); G.step(s, 1 / 60); ok(s.score === 10, "gold: saat kebal pemain tetap bisa mengambil koin"); }
  { const s = mk(); s.inv = 0; for (let i = 0; i < 3; i++) { s.inv = 0; itemAt(s, "rock", s.px, C.PY + 25); G.step(s, 1 / 60); }
    ok(s.lives === 0 && s.status === "lost" && s.events.some(e => e.type === "lost"), "gold: nyawa habis -> status lost + event lost");
    const t = s.t, sc = s.score; G.step(s, 1); ok(s.t === t && s.score === sc && s.status === "lost", "gold: setelah game over step() tidak mengubah state apa pun"); }
  { const s = mk(); s.lives = 2; itemAt(s, "heart", s.px, C.PY + 25); G.step(s, 1 / 60); ok(s.lives === 3, "gold: hati menambah 1 nyawa");
    itemAt(s, "heart", s.px, C.PY + 25); G.step(s, 1 / 60); ok(s.lives === 3 && s.score === 25, "gold: hati saat nyawa penuh = +25 poin (nyawa tetap maks 3)"); }
  { const s = mk(); itemAt(s, "coin", s.px, C.PY - 400, 900); let got = false; for (let i = 0; i < 40 && !got; i++) { G.step(s, 0.25); got = s.coins > 0 || s.items.length === 0; }
    ok(s.coins === 1, "gold: frame lambat (dt 0,25 dtk) tidak membuat item menembus pemain (sub-step)"); }
  { const s = mk(); s.px = 100; G.step(s, 0.1, 0, 300); ok(s.px <= 100 + C.DRAG_SPEED * 0.1 + 1e-6 && s.px > 100, "gold: geser jari dibatasi kecepatan maksimum");
    const t = mk(); for (let i = 0; i < 400; i++) G.step(t, 1 / 60, -1); ok(near(t.px, C.PW / 2), "gold: pemain tidak keluar batas kiri"); for (let i = 0; i < 600; i++) G.step(t, 1 / 60, 1); ok(near(t.px, C.W - C.PW / 2), "gold: pemain tidak keluar batas kanan"); }
  { const s = mk(); const ev = []; for (let i = 0; i < 61 * 60; i++) { G.step(s, 1 / 60); ev.push(...s.events.splice(0)); if (s.status !== "play") break; }
    ok(s.status === "won" && s.timeLeft === 0 && ev.some(e => e.type === "won") && near(s.t, C.ROUND, 0.02), "gold: bertahan sampai waktu habis (tanpa rintangan) = MENANG tepat di 60 dtk");
    ok([12, 24, 36, 48].every((sec, i) => ev.find(e => e.type === "level" && e.level === i + 2)), "gold: event level 2..5 muncul"); }
  { const L = [1, 2, 3, 4, 5]; let mono = true;
    for (let i = 1; i < L.length; i++) if (!(G.fallSpeed(L[i]) > G.fallSpeed(L[i - 1]) && G.spawnGap(L[i]) <= G.spawnGap(L[i - 1]) && G.badChance(L[i]) >= G.badChance(L[i - 1]))) mono = false;
    ok(mono, "gold: kesulitan naik monoton tiap level (kecepatan jatuh naik, jeda spawn turun, peluang rintangan naik)");
    ok(G.badChance(99) <= 0.4 && G.spawnGap(99) >= 0.5 && G.levelOf(0) === 1 && G.levelOf(11.9) === 1 && G.levelOf(12) === 2 && G.levelOf(9999) === C.MAX_LEVEL, "gold: batas atas kesulitan & level terjaga"); }
  /* pemain buatan (bot) memakai kecepatan keyboard — bukti game MUNGKIN dimenangkan, bukan jaminan keseimbangan */
  function bot(s) {
    const hb = G.hitbox(s.px), halfW = (C.PW - 14) / 2, bad = s.items.filter(i => i.kind === "rock" || i.kind === "bomb");
    const win = it => { const t1 = (C.PY + 10 - it.r - it.y) / it.vy, t2 = (C.PY + C.PH + it.r - it.y) / it.vy; return [t1, t2]; };
    const unsafe = x => { const tm = Math.abs(x - s.px) / C.SPEED;
      return bad.some(it => { const [t1, t2] = win(it); if (t2 < 0) return false; const wide = Math.abs(x - it.x) < it.r + halfW + 8; if (wide && t1 < tm + 0.7 && t2 > Math.max(0, tm - 0.1)) return true;
        const lo = Math.min(s.px, x), hi = Math.max(s.px, x); if (it.x + it.r + halfW >= lo && it.x - it.r - halfW <= hi) { const tc = Math.abs(it.x - s.px) / C.SPEED; if (tc >= t1 - 0.15 && tc <= t2 + 0.15) return true; } return false; }); };
    let best = null, bs = -1e9;
    for (const it of s.items) { if (it.kind === "rock" || it.kind === "bomb") continue; const [, t2] = win(it), tm = Math.abs(it.x - s.px) / C.SPEED; if (t2 < tm + 0.05) continue; if (unsafe(it.x)) continue;
      const v = (it.kind === "bar" ? 50 : it.kind === "heart" && s.lives < 3 ? 70 : 10) / (0.3 + tm) ; if (v > bs) { bs = v; best = it.x; } }
    if (best == null) { for (let d = 0; d <= C.W; d += 24) for (const sg of [1, -1]) { const x = Math.max(C.PW / 2, Math.min(C.W - C.PW / 2, s.px + sg * d)); if (!unsafe(x)) return x; } return s.px; }
    return best;
  }
  { let wins = 0, scores = [], N = 40;
    for (let seed = 1; seed <= N; seed++) { const s = G.createGold(seed); for (let f = 0; f < 62 * 60 && s.status === "play"; f++) { const tx = bot(s), d = tx - s.px; G.step(s, 1 / 60, Math.abs(d) < 5 ? 0 : Math.sign(d)); s.events.length = 0; } if (s.status === "won") { wins++; scores.push(s.score); } }
    scores.sort((a, b) => a - b); console.log("   (info) bot menang " + wins + "/" + N + ", skor menang median " + (scores[scores.length >> 1] || 0) + ", maks " + (scores[scores.length - 1] || 0));
    ok(wins >= N * 0.4, "gold: pemain buatan dengan informasi sempurna (kecepatan keyboard) menang >= 40% dari 40 seed -> game dapat dimenangkan (bukan ukuran keseimbangan untuk manusia)"); }
  { let lost = 0; for (let seed = 1; seed <= 30; seed++) { const s = G.createGold(seed); for (let f = 0; f < 62 * 60 && s.status === "play"; f++) G.step(s, 1 / 60); if (s.status === "lost") lost++; }
    ok(lost >= 3, "gold: pemain diam kalah di sebagian seed (" + lost + "/30) -> kondisi game over bisa tercapai"); }
  { ok(G.stars({ status: "lost", score: 5000 }) === 0 && G.stars({ status: "won", score: 0 }) === 0 && G.stars({ status: "won", score: 350 }) === 1 && G.stars({ status: "won", score: 650 }) === 2 && G.stars({ status: "won", score: 1000 }) === 3, "gold: bintang hanya diberikan bila menang, sesuai ambang skor"); }
  { let fin = true; for (let seed = 1; seed <= 20; seed++) { const s = G.createGold(seed); for (let f = 0; f < 4000 && s.status === "play"; f++) { G.step(s, 1 / 30, f % 120 < 60 ? 1 : -1); if (![s.px, s.score, s.timeLeft].every(Number.isFinite) || s.score < 0 || s.lives < 0 || s.lives > 3) fin = false; } }
    ok(fin, "gold: state selalu valid (angka terbatas, skor >= 0, nyawa 0..3) pada 20 seed"); }

  /* ================= TRADING QUIZ ================= */
  const BANK = QD.BANK, CATS = QD.CATS;
  { const errs = Q.validateBank(BANK, CATS); ok(errs.length === 0, "quiz: bank soal valid (4 pilihan unik, penjelasan ada, tanpa 'semua benar')" + (errs.length ? " -> " + errs.slice(0, 3).join("; ") : ""));
    ok(BANK.length >= 40 && Object.keys(CATS).sort().join() === "candle,fx,risk,sr,trend", "quiz: >= 40 soal dan 5 kategori yang diminta (candlestick, S/R, tren, risk, forex/XAUUSD)");
    ok(Object.keys(CATS).every(k => BANK.filter(q => q.cat === k).length >= 8), "quiz: tiap kategori >= 8 soal");
    const bad = Q.validateBank([{ id: "x", cat: "candle", q: "Pertanyaan contoh yang cukup panjang?", o: ["a", "b", "c", "Semua jawaban benar"], a: 0, why: "Penjelasan yang cukup panjang untuk lolos." }], CATS);
    ok(bad.length > 0, "quiz: validator menolak pilihan 'semua jawaban benar'");
    ok(Q.validateBank([{ id: "x", cat: "zzz", q: "pendek", o: ["a", "a", "b"], a: 9, why: "" }], CATS).length >= 5, "quiz: validator menangkap data rusak (kategori, teks, pilihan, indeks, penjelasan)");
    const txt = JSON.stringify(BANK).toLowerCase(); ok(!/(pasti (untung|profit|cuan)|dijamin (untung|profit)|jaminan (untung|profit)|100% (profit|untung))/.test(txt), "quiz: tidak ada klaim profit pasti pada materi"); }
  { let keyOK = true, permOK = true; const pos = [0, 0, 0, 0];
    const stream = U.mulberry32(20261015);   // satu aliran PRNG (seperti Math.random) -> menguji keseragaman pengacakan, bukan korelasi seed
    for (const q of BANK) for (let seed = 1; seed <= 60; seed++) { const sq = Q.shuffleQuestion(q, stream);
      if (sq.opts[sq.ans] !== q.o[q.a]) keyOK = false; if (sq.opts.slice().sort().join("|") !== q.o.slice().sort().join("|")) permOK = false; pos[sq.ans]++; }
    ok(keyOK, "quiz: setelah diacak, kunci jawaban SELALU menunjuk teks jawaban benar yang sama (" + BANK.length * 60 + " pengacakan)");
    ok(permOK, "quiz: pilihan hasil acak = permutasi dari pilihan asli (tidak ada yang hilang/dobel)");
    const tot = pos.reduce((a, b) => a + b, 0); ok(pos.every(p => p / tot > 0.18 && p / tot < 0.32), "quiz: posisi jawaban benar tersebar merata A-D (" + pos.map(p => Math.round(p / tot * 100) + "%").join("/") + ")"); }
  { const r = Q.buildRound(BANK, CATS, 10, U.mulberry32(11)); ok(r.length === 10 && new Set(r.map(q => q.id)).size === 10, "quiz: satu ronde = 10 soal unik");
    const per = {}; r.forEach(q => per[q.cat] = (per[q.cat] || 0) + 1); ok(Object.keys(CATS).every(k => per[k] === 2), "quiz: ronde seimbang 2 soal per kategori");
    const a = Q.buildRound(BANK, CATS, 10, U.mulberry32(1)).map(q => q.id).join(), b = Q.buildRound(BANK, CATS, 10, U.mulberry32(2)).map(q => q.id).join(); ok(a !== b, "quiz: urutan soal berbeda untuk seed berbeda (diacak)");
    ok(Q.buildRound(BANK, CATS, 10, U.mulberry32(9)).map(q => q.id).join() === Q.buildRound(BANK, CATS, 10, U.mulberry32(9)).map(q => q.id).join(), "quiz: seed sama = ronde sama (dapat diuji)");
    const all = Q.buildRound(BANK, CATS, 999, U.mulberry32(2)); ok(all.length === BANK.length && new Set(all.map(q => q.id)).size === BANK.length, "quiz: permintaan melebihi bank -> dibatasi jumlah bank, tanpa duplikat");
    ok(r.every(q => q.opts.length === 4 && q.ans >= 0 && q.ans < 4 && q.why.length > 10), "quiz: tiap soal ronde punya 4 pilihan, kunci valid, penjelasan"); }
  { ok(Q.scoreAnswer(true, 20) === 150 && Q.scoreAnswer(true, 0) === 100 && Q.scoreAnswer(true, 10) === 125, "quiz: skor benar = 100 + bonus kecepatan (maks 50)");
    ok(Q.scoreAnswer(false, 20) === 0 && Q.scoreAnswer(true, -5) === 100 && Q.scoreAnswer(true, 99) === 150, "quiz: salah = 0; waktu di luar batas di-clamp");
    const s = Q.summarize([{ ok: true, chosen: 1, pts: 150, took: 2 }, { ok: false, chosen: 2, pts: 0, took: 5 }, { ok: false, chosen: -1, pts: 0, took: 20 }, { ok: true, chosen: 0, pts: 100, took: 20 }]);
    ok(s.n === 4 && s.ok === 2 && s.wrong === 1 && s.timeouts === 1 && s.score === 250 && s.acc === 50 && near(s.avg, 11.75) && s.level === "Menengah", "quiz: ringkasan hasil (benar/salah/waktu habis/skor/akurasi/rata-rata) tepat");
    ok(Q.summarize([]).acc === 0 && Q.summarize([]).level === "Pemula", "quiz: ringkasan ronde kosong tidak error"); }

  /* ================= REACTION RUSH ================= */
  { // (Tahap 4) batas refleks manusia: ketukan < MIN_REACT setelah target tampil = kesalahan ('early'), bukan hit; tepat di MIN_REACT = hit
    const mk = () => { const s = R.createRush(5); R.begin(s, 1000); let t = 1000, ev; do { t += 16; ev = R.tick(s, t); } while (!ev.some(e => e.type === "spawn") && t < 5000); return { s, t, cell: ev.find(e => e.type === "spawn").cell }; };
    const a = mk(); R.shown(a.s, a.t); const ra = R.tap(a.s, a.cell, a.t + R.CFG.MIN_REACT - 1);
    ok(R.CFG.MIN_REACT === 100 && ra.type === "early" && a.s.hits === 0 && a.s.errors === 1, "rush: ketukan < 100 ms setelah target tampil (di bawah refleks manusia) = 'early', bukan hit");
    const b = mk(); R.shown(b.s, b.t); const rb = R.tap(b.s, b.cell, b.t + R.CFG.MIN_REACT);
    ok(rb.type === "hit" && b.s.hits === 1, "rush: ketukan tepat di batas 100 ms masih sah (hit)"); }
  { const s = R.createRush(5); R.begin(s, 1000); let t = 1000, ev;
    do { t += 16; ev = R.tick(s, t); } while (!ev.some(e => e.type === "spawn") && t < 5000);
    const sp = ev.find(e => e.type === "spawn"); ok(!!sp && s.target && s.target.shownAt == null, "rush: target muncul terkontrol (jeda acak), status awal 'belum tampil'");
    const other = (sp.cell + 1) % 9; const r0 = R.tap(s, sp.cell, t + 5);
    ok(r0.type === "early" && s.hits === 0 && s.errors === 1, "rush: ketukan SEBELUM target tampil (dicat) tidak dihitung hit -> 'early' + 1 kesalahan");
    ok(s.score === 0, "rush: skor tidak turun di bawah 0"); R.shown(s, t + 10);
    const r1 = R.tap(s, other, t + 400); ok(r1.type === "wrong" && s.errors === 2 && s.hits === 0, "rush: sel yang salah = kesalahan, bukan hit");
    ok(R.tap(s, sp.cell, t + 450).type === "ignored" && s.hits === 0, "rush: ketukan <120 ms setelah ketukan sebelumnya diabaikan (anti double-tap)");
    const r2 = R.tap(s, sp.cell, t + 600); ok(r2.type === "hit" && near(r2.rt, 590) && s.hits === 1 && s.score === r2.pts, "rush: ketukan benar = hit; waktu reaksi dihitung sejak target tampil (590 ms)");
    ok(R.tap(s, sp.cell, t + 650).type === "ignored" && s.hits === 1, "rush: ketukan ganda cepat setelah hit diabaikan, hit tidak ganda"); }
  { const s = R.createRush(5); R.begin(s, 0); let t = 0, ev; do { t += 16; ev = R.tick(s, t); } while (!ev.some(e => e.type === "spawn")); R.shown(s, t); const c = s.target.cell, exp = s.target.expireAt;
    const r = R.tap(s, c, exp + 30); ok(r.type !== "hit" && s.hits === 0, "rush: ketukan SETELAH target kedaluwarsa bukan hit");
    const s2 = R.createRush(6); R.begin(s2, 0); let t2 = 0, e2; do { t2 += 16; e2 = R.tick(s2, t2); } while (!e2.some(e => e.type === "spawn")); R.shown(s2, t2); let miss = null, tt = s2.target.expireAt - 5; while (!miss && tt < 20000) { tt += 16; miss = R.tick(s2, tt).find(e => e.type === "miss"); }
    ok(!!miss && s2.misses === 1 && s2.target == null, "rush: target dibiarkan -> hilang dan dihitung meleset (1)"); }
  { ok(R.hitScore(0) === 200 && R.hitScore(200) === 200 && R.hitScore(1000) === 100 && R.hitScore(5000) === 100 && R.hitScore(600) === 150, "rush: skor per hit 100..200 menurut kecepatan");
    ok(R.windowMs(0) === R.CFG.WIN_START && R.windowMs(9999) === R.CFG.WIN_MIN && R.windowMs(10) < R.windowMs(5), "rush: jendela target makin pendek seiring hit, ada batas bawah"); }
  { const s = R.createRush(8); R.begin(s, 0); let t = 0, hits = 0, spawns = 0, same = false, prev = -1;
    while (t < R.CFG.DURATION + 100 && s.status === "run") { t += 16; for (const e of R.tick(s, t)) { if (e.type === "spawn") { spawns++; if (e.cell === prev) same = true; prev = e.cell; R.shown(s, t + 16); } }
      if (s.target && s.target.shownAt != null && t >= s.target.shownAt + 300) { if (R.tap(s, s.target.cell, t).type === "hit") hits++; } }
    ok(s.status === "done" && s.remain === 0, "rush: pertandingan berakhir tepat di 30 dtk (status done)");
    ok(hits >= 15 && hits === s.hits && !same && s.rts.length === hits, "rush: simulasi 30 dtk menghasilkan hit wajar (" + hits + ") dan tidak pernah memunculkan sel sama dua kali beruntun");
    const before = s.hits; ok(R.tap(s, 0, t + 10).type === "ignored" && s.hits === before, "rush: ketukan setelah selesai diabaikan");
    const sm = R.stats(s); ok(sm.acc === Math.round(s.hits / (s.hits + s.misses + s.errors) * 100) && sm.best <= sm.avg, "rush: akurasi = hit/(hit+meleset+salah); tercepat <= rata-rata"); }
  { const s = R.createRush(9); R.begin(s, 0); let t = 0, e; do { t += 16; e = R.tick(s, t); } while (!e.some(x => x.type === "spawn")); R.shown(s, t); const rem0 = s.endAt - t; R.pause(s, t);
    ok(s.status === "pause" && s.target == null && s.misses === 0 && near(s.remain, rem0), "rush: jeda membekukan sisa waktu dan membatalkan target TANPA menghitung meleset");
    ok(R.tick(s, t + 99999).length === 0 && R.tap(s, 0, t + 99999).type === "ignored", "rush: saat jeda waktu tidak berjalan & ketukan diabaikan");
    R.resume(s, t + 50000); ok(s.status === "run" && near(s.endAt - (t + 50000), rem0), "rush: lanjut -> sisa waktu sama persis (tidak ada waktu hilang selama jeda)"); }
  { const s = R.createRush(3); R.begin(s, 0); let n = 0; for (let t = 0; t < R.CFG.DURATION; t += 16) for (const e of R.tick(s, t)) if (e.type === "spawn" && t >= R.CFG.DURATION - R.CFG.END_GUARD) n++; ok(n === 0, "rush: tidak ada target baru di 300 ms terakhir"); }

  /* ================= MARKET CHALLENGE ================= */
  { ok(MD.LABEL === "SIMULASI" && MD.SPECS.length >= 8, "market: dataset berlabel SIMULASI, >= 8 skenario");
    ok(new Set(MD.SPECS.map(s => s.id)).size === MD.SPECS.length && new Set(MD.SPECS.map(s => s.title)).size === MD.SPECS.length, "market: id & judul skenario unik");
    let ohlc = true, shape = true, cons = true, det = true; const labels = {};
    for (const sp of MD.SPECS) { const a = M.build(sp), b = M.build(sp); if (JSON.stringify(a) !== JSON.stringify(b)) det = false;
      if (a.visible.length !== M.CFG.VISIBLE || a.future.length !== M.CFG.FUTURE) shape = false;
      for (const k of a.visible.concat(a.future)) if (!(k.h >= Math.max(k.o, k.c) && k.l <= Math.min(k.o, k.c) && k.l > 0 && [k.o, k.h, k.l, k.c].every(Number.isFinite))) ohlc = false;
      const o = M.outcomeOf(a); labels[o.label] = (labels[o.label] || 0) + 1; if (o.label !== sp.expect) { cons = false; console.log("   ! " + sp.id + " expect " + sp.expect + " dapat " + o.label + " " + o.pct.toFixed(3)); }
      if (Math.abs(Math.abs(o.pct) - M.CFG.THR) < 0.05 && o.label !== "DATAR") cons = cons && true; }
    ok(det, "market: candle dibangkitkan deterministik dari spesifikasi + seed"); ok(shape, "market: tiap skenario = 40 candle terlihat + 10 tersembunyi");
    ok(ohlc, "market: semua candle valid (high >= open/close >= low > 0, angka terbatas)");
    ok(cons, "market: hasil yang DIHITUNG dari data cocok dengan penjelasan (`expect`) pada semua skenario"); ok(["NAIK", "DATAR", "TURUN"].every(k => labels[k] >= 2), "market: tiap jawaban (naik/datar/turun) muncul >= 2 skenario (" + JSON.stringify(labels) + ")");
    ok(MD.SPECS.every(sp => /SIM|simulasi|fiktif/i.test(MD.LABEL) && sp.why && sp.why.length > 60), "market: tiap skenario punya penjelasan edukatif");
    ok(!/(pasti (untung|profit|cuan)|dijamin|jaminan profit|100% (profit|untung))/i.test(JSON.stringify(MD.SPECS.map(s => s.why))), "market: penjelasan tidak menjanjikan profit"); }
  { ok(M.classify(0.31) === "NAIK" && M.classify(0.3) === "DATAR" && M.classify(-0.3) === "DATAR" && M.classify(-0.31) === "TURUN" && M.classify(0) === "DATAR", "market: ambang klasifikasi ±0,3% (batas = datar)");
    const vis = [{ o: 1, h: 1, l: 1, c: 100 }], fut = [{ o: 1, h: 1, l: 1, c: 101 }]; ok(near(M.changePct(vis, fut), 1), "market: perubahan % dari close terakhir terlihat ke close terakhir masa depan");
    ok(M.grade("NAIK", "NAIK", 20).pts === 150 && M.grade("NAIK", "NAIK", 0).pts === 100 && M.grade("NAIK", "NAIK", 10).pts === 125, "market: benar = 100 + bonus kecepatan");
    ok(M.grade("NAIK", "TURUN", 20).pts === 0 && !M.grade("NAIK", "TURUN", 20).ok && M.grade(null, "NAIK", 0).pts === 0 && !M.grade(null, "NAIK", 5).ok, "market: salah / waktu habis = 0 poin");
    const b = M.bounds([{ l: 2, h: 5 }, { l: 1, h: 4 }]); ok(b.lo === 1 && b.hi === 5, "market: batas harga grafik");
    ok(M.fmtPct(1.234) === "+1,23%" && M.fmtPct(-0.5) === "-0,50%", "market: format persen Indonesia"); }

  /* ================= kebijakan sumber ================= */
  { let leaks = [], logicDom = [];
    for (const f of fs.readdirSync(SRC).filter(x => x.endsWith(".js"))) { const t = fs.readFileSync(path.join(SRC, f), "utf8");
      const code = t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      const allowNet = f === "api.js";     // Tahap 4: hanya api.js yang boleh bicara jaringan, dan hanya ke backend sendiri
      if (/firebase|firestore|XMLHttpRequest|sendBeacon|WebSocket|setDoc|addDoc|updateDoc/i.test(code)) leaks.push(f);
      else if (/\bfetch\s*\(|\/\.netlify\//i.test(code) && !allowNet) leaks.push(f);
      if (allowNet && (code.match(/https?:\/\/[^\s"'`]+/g) || []).length) leaks.push(f + "(host luar)");
      if (allowNet && (code.match(/\/\.netlify\/functions\/[a-z0-9_-]+/gi) || []).some(u => u !== "/.netlify/functions/game")) leaks.push(f + "(endpoint lain)");
      if (/-logic\.js$|util\.js$|-data\.js$/.test(f) && /\b(document|window|localStorage|requestAnimationFrame)\b/.test(code)) logicDom.push(f); }
    ok(leaks.length === 0, "kebijakan: kode game TIDAK memakai Firebase/Firestore/XHR/WebSocket; fetch hanya di api.js dan hanya ke /.netlify/functions/game" + (leaks.length ? " -> " + leaks : ""));
    ok(logicDom.length === 0, "kebijakan: berkas logika/data murni (tanpa DOM/penyimpanan) -> dapat diuji di Node" + (logicDom.length ? " -> " + logicDom : "")); }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error("ERROR tes:", e); process.exit(2); });
