// Uji dua game baru Game Center v49 — PATTERN MATCH dan RISK GUARD.
// Dua lapis: (1) logika murni yang dipakai BERSAMA klien & server, (2) verifikasi server di gc-games.js.
// Fokusnya bukan "kodenya jalan", tapi janji-janji yang membuat skor resmi bisa dipercaya:
//   * replay server menghasilkan angka yang sama persis dengan yang dihitung klien;
//   * skor yang dipalsukan, log yang dikarang, dan hasil yang dikirim terlalu cepat DITOLAK;
//   * aksi pemain Risk Guard tidak pernah menggeser aliran angka acak (kalau tidak, replay mustahil);
//   * game-nya benar-benar menguji keterampilan (menahan membabi buta kalah dari memotong rugi).
// Tanpa jaringan, tanpa database. Jalankan: node tests/games-v49.test.js
"use strict";
const path = require("node:path");
const P = require(path.join(__dirname, "..", "netlify", "lib", "gc-shared", "pattern-logic.js"));
const RK = require(path.join(__dirname, "..", "netlify", "lib", "gc-shared", "risk-logic.js"));
const { GAMES } = require(path.join(__dirname, "..", "netlify", "lib", "gc-games.js"));
const RU = require(path.join(__dirname, "..", "netlify", "lib", "gc-rules.js"));
const QS = require(path.join(__dirname, "..", "netlify", "lib", "gc-quests.js"));

let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

/* ---------- pembantu: memainkan Pattern Match seperti klien ---------- */
function patPlay(seed, gap, misses) {
  const s = P.createPattern(seed); P.begin(s, 0);
  const pos = {}; s.board.forEach((k, i) => { (pos[k] = pos[k] || []).push(i); });
  const ev = []; let t = 0;
  const tap = i => { t += gap; ev.push([i, t]); P.flip(s, i, t); };
  for (let m = 0; m < (misses || 0); m++) {       // tebakan salah yang disengaja: dua kartu beda jenis
    const a = s.board.findIndex((k, i) => !s.done[i]);
    const b = s.board.findIndex((k, i) => !s.done[i] && i !== a && k !== s.board[a]);
    if (a < 0 || b < 0) break;
    tap(a); tap(b); t += P.CFG.LOCK;              // tunggu kunci kartu salah berakhir
  }
  for (const k of Object.keys(pos)) for (const i of pos[k]) if (!s.done[i]) tap(i);
  return { s, ev, end: t, c: { score: s.score, st: s.status, m: s.matches, x: s.misses } };
}
const patReplay = (seed, ev, end) => {
  const s = P.createPattern(seed); P.begin(s, 0);
  for (const [i, t] of ev) P.flip(s, i, t);
  P.settle(s, end); return s;
};
/* ---------- pembantu: memainkan Risk Guard seperti klien ---------- */
function rskPlay(seed, policy) {
  const s = RK.createRisk(seed); RK.begin(s);
  const log = []; let gk = 0, lastK = -1;
  while (s.status === "play" && gk < RK.MAX_TICKS) {
    const a = policy(s, gk);
    if (a && gk > lastK) { const r = RK.act(s, a); if (r.type !== "ignored") { log.push(lastK < 0 ? gk : gk - lastK, a === "cut" ? 1 : 2); lastK = gk; } }
    if (s.status !== "play") break;
    RK.step(s); gk++;
  }
  const st = RK.stats(s);
  return { s, st, sub: { n: gk, log, c: { score: st.score, st: s.status } } };
}
const HOLD = () => null;
const CUTLOSS = s => RK.pl(s) <= -400 ? "cut" : null;

/* ===================== A. PATTERN MATCH — logika ===================== */
{
  const a = P.createPattern(4242), b = P.createPattern(4242), c = P.createPattern(4243);
  ok(a.board.join() === b.board.join(), "A1 papan deterministik dari seed yang sama");
  ok(a.board.join() !== c.board.join(), "A2 seed berbeda -> papan berbeda");
  ok(a.board.length === P.CARDS && P.CARDS === P.CFG.PAIRS * 2, "A3 jumlah kartu = 2x jumlah pasangan");
  const counts = {}; a.board.forEach(k => { counts[k] = (counts[k] || 0) + 1; });
  const vals = Object.values(counts);
  ok(vals.length === P.CFG.PAIRS && vals.every(v => v === 2), "A4 setiap pola muncul TEPAT dua kali (tidak ada kartu kembar tiga)");
  ok(Math.max(...a.board) < P.CFG.KINDS, "A5 nomor pola selalu di dalam katalog");
}
{
  const s = P.createPattern(7); P.begin(s, 0);
  const other = s.board.findIndex((k, i) => i > 0 && k !== s.board[0]);
  ok(P.flip(s, 0, 200).type === "open", "A6 kartu pertama terbuka");
  ok(P.flip(s, 1, 260).why === "fast", "A7 ketukan < 120 ms diabaikan (cegah double tap)");
  ok(P.flip(s, other, 400).type === "miss" && s.score === 0, "A8 dua pola berbeda = tebakan salah, skor tidak pernah di bawah 0");
  ok(P.flip(s, 2, 600).why === "lock", "A9 selama kunci 700 ms, kartu lain tidak bisa dibuka");
  ok(P.flip(s, 2, 1200).type === "open", "A10 setelah kunci berakhir, permainan lanjut");
}
{
  const r = patPlay(999, 150, 0);
  ok(r.s.status === "won" && r.s.misses === 0, "A11 semua pasangan ditemukan -> status won tanpa tebakan salah");
  const expect = P.CFG.PAIRS * P.CFG.MATCH + Math.ceil(r.s.remain / 1000) * P.CFG.TIME_BONUS + P.CFG.PERFECT;
  ok(r.s.score === expect, "A12 skor = pasangan + bonus waktu + bonus sempurna (" + r.s.score + ")");
  const rp = patReplay(999, r.ev, r.end);
  ok(rp.status === r.s.status && rp.score === r.s.score && rp.matches === r.s.matches,
    "A13 REPLAY dari seed + log menghasilkan angka identik (dasar verifikasi server)");
  const m2 = patPlay(999, 150, 2);
  ok(m2.s.misses === 2 && m2.s.status === "won" && !P.stats(m2.s).perfect, "A14 dengan tebakan salah: tetap bisa tuntas, tapi bonus sempurna hilang");
  ok(m2.s.score < expect, "A15 tebakan salah menurunkan skor");
  const to = P.createPattern(5); P.begin(to, 0); P.flip(to, 0, 200);
  ok(P.settle(to, P.CFG.DURATION + 1).some(e => e.type === "done") && to.status === "lost" && to.score === 0,
    "A16 waktu habis -> lost, tanpa bonus apa pun");
}
/* ===================== B. PATTERN MATCH — verifikasi server ===================== */
{
  const sec = { sd: 31337 }, r = patPlay(31337, 160, 1);
  const v = GAMES.pat.verify(sec, { ev: r.ev, end: r.end, c: r.c }, { elapsed: r.end + 500 });
  ok(v.status === "verified" && v.score === r.s.score, "B1 hasil jujur -> verified, skor = hitung-ulang server");
  ok(v.method === "replay" && v.trust === "high", "B2 metode replay, kepercayaan tinggi");
  ok(v.stats.pairs === r.s.matches && v.stats.misses === r.s.misses, "B3 statistik server dari replay, bukan kiriman klien");
  const bad = c => GAMES.pat.verify(sec, { ev: r.ev, end: r.end, c: Object.assign({}, r.c, c) }, { elapsed: r.end + 500 });
  ok(bad({ score: r.c.score + 300 }).rc === "claim_mismatch", "B4 skor dipalsukan -> claim_mismatch");
  ok(bad({ m: r.c.m - 1 }).rc === "claim_mismatch", "B5 jumlah pasangan dipalsukan -> claim_mismatch");
  ok(bad({ m: P.CFG.PAIRS + 1 }).rc === "bad_shape", "B5b pasangan di luar rentang yang mungkin -> bad_shape (ditolak sebelum replay)");
  ok(bad({ x: 0 }).rc === "claim_mismatch", "B6 tebakan salah disembunyikan -> claim_mismatch");
  ok(bad({ st: "run" }).rc === "bad_shape", "B7 status 'run' tidak pernah sah dikirim");
  ok(GAMES.pat.verify(sec, { ev: r.ev, end: r.end, c: r.c }, { elapsed: 10 }).rc === "too_fast",
    "B8 dikirim lebih cepat dari waktu nyata -> too_fast");
  ok(GAMES.pat.verify(sec, { ev: [[99, 150]], end: 150, c: r.c }, { elapsed: 5000 }).rc === "bad_log",
    "B9 nomor kartu di luar papan -> bad_log");
  ok(GAMES.pat.verify(sec, { ev: [[0, 900], [1, 100]], end: 900, c: r.c }, { elapsed: 5000 }).rc === "bad_order",
    "B10 waktu ketukan mundur -> bad_order");
  const cut4 = r.ev.slice(0, 4);
  const half = { ev: cut4, end: cut4[cut4.length - 1][1] + 50, c: { score: 300, st: "won", m: 3, x: 0 } };
  ok(GAMES.pat.verify(sec, half, { elapsed: 5000 }).rc === "no_end", "B11 klaim tuntas padahal log belum selesai -> no_end");
  const fast = patPlay(31337, P.CFG.MIN_GAP, 0);
  ok(fast.s.score <= RU.MAX_SCORE.pat, "B12 plafon mekanis MAX_SCORE.pat (" + RU.MAX_SCORE.pat + ") di atas skor tercepat yang mungkin (" + fast.s.score + ")");
  ok(RU.xpFor("pat", v.stats) <= 50, "B13 XP Pattern Match dibatasi (maks 50)");
}
/* ===================== C. RISK GUARD — logika ===================== */
{
  const a = RK.createRisk(888), b = RK.createRisk(888);
  ok(JSON.stringify(a.rounds) === JSON.stringify(b.rounds), "C1 kedelapan jalur harga deterministik dari seed");
  ok(a.rounds.length === RK.CFG.ROUNDS && a.rounds.every(r => r.path.length === RK.CFG.ROUND_TICKS + 1),
    "C2 seluruh jalur dibangkitkan DI MUKA (8 ronde x 101 titik)");
  // Properti paling penting: aksi pemain tidak boleh menggeser aliran angka acak.
  const h = rskPlay(888, HOLD), c = rskPlay(888, CUTLOSS);
  ok(JSON.stringify(h.s.rounds) === JSON.stringify(c.s.rounds),
    "C3 aksi pemain TIDAK menggeser jalur harga (syarat mutlak agar replay server mungkin)");
  ok(a.eq === RK.CFG.START && a.status === "idle", "C4 ekuitas awal dan status awal benar");
}
{
  const s = RK.createRisk(888); RK.begin(s);
  ok(s.status === "play" && s.pos && s.pos.lots === 1, "C5 begin() membuka ronde pertama dengan lot penuh");
  ok(Math.abs(RK.pl(s) + RK.CFG.SPREAD * RK.CFG.LOT_VALUE) < 1e-9, "C6 di tick 0, rugi = biaya masuk (spread) saja");
  const before = RK.pl(s); RK.step(s);
  ok(s.pos.carry > 0, "C7 menahan posisi menambah biaya swap tiap tick");
  ok(RK.act(s, "half").type === "half" && s.pos.lots === 0.5, "C8 SEPARUH menutup setengah posisi");
  ok(RK.act(s, "half").type === "ignored", "C9 SEPARUH hanya bisa sekali per ronde");
  const r = RK.act(s, "cut");
  ok(["closed", "margin", "clear"].includes(r.type) && s.log.length === 1 && s.log[0].why === "cut",
    "C10 POTONG menutup posisi dan tercatat di riwayat ronde");
}
{
  // stop out: cari seed yang benar-benar menyentuh batas saat ditahan
  let stopped = null;
  for (let sd = 1; sd <= 200 && !stopped; sd++) { const o = rskPlay(sd, HOLD); if (o.st.stopped > 0) stopped = o; }
  ok(stopped, "C11 menahan posisi bisa berujung stop out paksa (ada seed yang membuktikannya)");
  if (stopped) {
    const st = stopped.s.log.find(l => l.why === "stop");
    ok(st && st.pl <= -(RK.CFG.RISK_CAP), "C12 ronde yang kena stop out merugi minimal sebesar batas risiko + slippage (" + (st && st.pl) + ")");
  }
  let margin = null;
  for (let sd = 1; sd <= 400 && !margin; sd++) { const o = rskPlay(sd, HOLD); if (o.s.status === "lost") margin = o; }
  ok(margin, "C13 margin call benar-benar bisa terjadi (bukan ancaman kosong)");
  if (margin) {
    ok(margin.s.eq <= RK.CFG.MARGIN, "C14 margin call terjadi tepat saat ekuitas menyentuh batas");
    ok(margin.st.rounds < RK.CFG.ROUNDS, "C15 permainan berakhir di tengah, bukan diteruskan");
  }
}
{
  // Keterampilan harus berarti: memotong rugi mengalahkan menahan membabi buta di banyak seed.
  const N = 300;
  let holdWin = 0, cutWin = 0, holdEq = 0, cutEq = 0;
  for (let sd = 1; sd <= N; sd++) {
    const h = rskPlay(sd, HOLD), c = rskPlay(sd, CUTLOSS);
    if (h.s.status === "won") holdWin++; if (c.s.status === "won") cutWin++;
    holdEq += h.st.eq; cutEq += c.st.eq;
  }
  ok(cutWin > holdWin + N * 0.15, `C16 memotong rugi jauh lebih sering selamat (${cutWin}/${N} vs ${holdWin}/${N})`);
  ok(cutEq / N > RK.CFG.START && holdEq / N < RK.CFG.START,
    `C17 memotong rugi rata-rata UNTUNG (${Math.round(cutEq / N)}), menahan membabi buta rata-rata BUNTUNG (${Math.round(holdEq / N)})`);
  ok(holdWin > 0 && holdWin < N, "C18 menahan bukan selalu kalah dan bukan selalu menang (ada ketidakpastian nyata)");
}
{
  const o = rskPlay(4242, CUTLOSS);
  ok(o.st.score === RK.finalScore(o.s), "C19 skor akhir dari finalScore(), bukan angka terpisah");
  const big = RK.createRisk(1); big.status = "won"; big.eq = RK.CFG.START + 999999; big.ended = RK.CFG.ROUNDS;
  ok(RK.finalScore(big) === RK.CFG.GAIN_CAP + RK.CFG.ROUNDS * 20 + 100,
    "C20 komponen laba pada skor dibatasi GAIN_CAP (tidak ada skor tak terbatas)");
  ok(RK.finalScore(big) <= RU.MAX_SCORE.rsk, "C21 skor maksimum mungkin masih di bawah plafon MAX_SCORE.rsk (" + RU.MAX_SCORE.rsk + ")");
}
/* ===================== D. RISK GUARD — verifikasi server ===================== */
{
  const seed = 4242, sec = { sd: seed }, o = rskPlay(seed, CUTLOSS);
  const v = GAMES.rsk.verify(sec, o.sub, { elapsed: o.sub.n * 100 });
  ok(v.status === "verified" && v.score === o.st.score, "D1 hasil jujur -> verified, skor = hitung-ulang server");
  ok(v.method === "replay" && v.trust === "high", "D2 metode replay, kepercayaan tinggi");
  ok(v.stats.ticks === o.sub.n && v.stats.rounds === o.st.rounds, "D3 statistik server dari replay");
  const mod = patch => GAMES.rsk.verify(sec, Object.assign({}, o.sub, patch), { elapsed: o.sub.n * 100 });
  ok(mod({ c: { score: o.st.score + 250, st: o.s.status } }).rc === "claim_mismatch", "D4 skor dipalsukan -> claim_mismatch");
  ok(mod({ c: { score: o.st.score, st: o.s.status === "won" ? "lost" : "won" } }).rc === "claim_mismatch", "D5 status dipalsukan -> claim_mismatch");
  ok(mod({ n: o.sub.n + 50 }).rc === "claim_mismatch", "D6 jumlah tick dipalsukan -> claim_mismatch");
  ok(GAMES.rsk.verify(sec, o.sub, { elapsed: 300 }).rc === "too_fast", "D7 disimulasikan lebih cepat dari 10 tick/detik -> too_fast");
  ok(mod({ log: [o.sub.n + 20, 1] }).rc === "bad_log", "D8 aksi melewati tick terakhir -> bad_log");
  ok(mod({ log: [1, 9] }).rc === "bad_log", "D9 kode aksi tak dikenal -> bad_log");
  ok(mod({ log: [0, 1, 0, 1] }).rc === "bad_log", "D10 dua aksi pada tick yang sama -> bad_log");
  // aksi yang tidak pernah terpakai (permainan sudah berakhir karena step) harus tertangkap
  const hold = rskPlay(seed, HOLD);
  ok(GAMES.rsk.verify(sec, { n: hold.sub.n, log: [hold.sub.n, 1], c: hold.sub.c }, { elapsed: hold.sub.n * 100 }).status === "unverified",
    "D11 log berisi aksi yang tidak pernah terpakai -> ditolak");
  /* Konvensi pemanggilan yang dipakai gc-store.js: skor resmi disuntikkan dari res.score,
     bukan diambil dari stats. Uji ini mengikat konvensi itu supaya tidak berubah diam-diam. */
  const xpArg = Object.assign({}, v.stats, { score: v.score });
  const xp = RU.xpFor("rsk", xpArg);
  ok(Number.isFinite(xp) && xp > 0 && xp <= 55, "D12 XP Risk Guard terhitung dan dibatasi maks 55 (dapat " + xp + ")");
  ok(Number.isFinite(RU.xpFor("rsk", v.stats)), "D13 XP tetap angka walau stats dipakai langsung (stats memuat score sendiri)");
  const xpPat = RU.xpFor("pat", Object.assign({}, GAMES.pat.verify({ sd: 31337 }, { ev: patPlay(31337, 160, 0).ev, end: patPlay(31337, 160, 0).end, c: patPlay(31337, 160, 0).c }, { elapsed: 99999 }).stats));
  ok(Number.isFinite(xpPat) && xpPat > 0 && xpPat <= 50, "D14 XP Pattern Match terhitung dan dibatasi maks 50 (dapat " + xpPat + ")");
}
/* ===================== E. pendaftaran & katalog ===================== */
{
  ok(RU.GAMES.includes("pat") && RU.GAMES.includes("rsk"), "E1 kedua game terdaftar di gc-rules");
  ok(RU.NAMES.pat === "Pattern Match" && RU.NAMES.rsk === "Risk Guard", "E2 nama tampilan terdaftar");
  ok(RU.DAILY.plays.pat > 0 && RU.DAILY.plays.rsk > 0, "E3 batas permainan berXP harian diset untuk keduanya");
  ok(RU.TTL_MS.pat > 0 && RU.TTL_MS.rsk > 0, "E4 umur sesi diset untuk keduanya");
  ok(!!GAMES.pat && !!GAMES.rsk, "E5 kedua game punya pembuat tantangan + verifikator di gc-games");
  const cp = QS.contrib("pat", 1000, { won: true, perfect: true });
  ok(cp.day.pt === 1 && cp.life.ppf === 1, "E6 hasil Pattern Match menyumbang misi harian + achievement");
  const cr = QS.contrib("rsk", 400, { won: true });
  ok(cr.day.rg === 1 && cr.life.rgw === 1, "E7 hasil Risk Guard menyumbang misi harian + achievement");
  ok(QS.contrib("pat", 1000, { won: false }).day.pt === undefined, "E8 papan yang tidak tuntas tidak menyumbang misi");
  ok(QS.contrib("rsk", 100, { won: false }).day.rg === undefined, "E9 Risk Guard yang kena margin call tidak menyumbang misi");
  ok(QS.MISSIONS.some(m => m.game === "pat") && QS.MISSIONS.some(m => m.game === "rsk"), "E10 ada misi harian untuk kedua game");
  ok(QS.ACHIEVEMENTS.some(a => a.id === "pattern_pro") && QS.ACHIEVEMENTS.some(a => a.id === "risk_guardian"), "E11 ada achievement untuk kedua game");
  const ar = QS.ACHIEVEMENTS.find(a => a.id === "all_rounder");
  ok(ar && ar.target === 4, "E12 target All-Rounder tetap 4 game (kemajuan member lama tidak hangus)");
}
console.log("\n====================================================================");
console.log(`UJI GAME v49 (PATTERN MATCH + RISK GUARD) — ${pass} lulus, ${fail} gagal`);
console.log("====================================================================");
if (fail) { fails.forEach(m => console.log(" - " + m)); process.exit(1); }
