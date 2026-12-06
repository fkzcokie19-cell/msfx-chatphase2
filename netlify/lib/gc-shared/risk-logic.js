// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/risk-logic.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// MSFX RISK GUARD — logika murni. Game manajemen risiko: 8 ronde, satu posisi per ronde, pemain memilih POTONG / SEPARUH / TAHAN.
// Deterministik penuh: SELURUH jalur harga 8 ronde dibangkitkan sekali saat createRisk() dari seed server, SEBELUM pemain beraksi.
// Konsekuensinya aksi pemain tidak pernah menggeser aliran angka acak, sehingga server bisa memutar ulang permainan dengan berkas ini (gc-games.js).
// Angka harga di sini SIMULASI (indeks internal mulai 2000), bukan harga pasar nyata dan tidak diambil dari provider mana pun.
// Keterampilan yang diuji: tiap ronde punya kecenderungan arah (drift) yang bisa dibaca dari pergerakan awal. Ronde yang berlawanan arah posisi
// akan rugi besar bila dibiarkan sampai akhir, jadi memotong rugi lebih awal adalah keputusan yang benar — menahan semuanya akan kena margin call.
// Batas jujur: jalur harga ikut diketahui perangkat pemain, jadi replay membuktikan skor benar-benar berasal dari aksi yang dikirim —
// BUKAN membuktikan pemainnya manusia. Server tetap menolak hasil yang lebih cepat dari waktu nyata (pemeriksaan too_fast).
const { clamp, mulberry32 } = require("./util.js");

const CFG = Object.freeze({
  START: 10000,             // ekuitas awal (simulasi)
  MARGIN: 7500,             // ekuitas <= ini -> margin call, permainan berakhir
  ROUNDS: 8,
  TPS: 10,                  // 10 tick per detik -> satu ronde maksimum 10 detik, satu permainan maksimum 80 detik
  ROUND_TICKS: 100,
  LOT_VALUE: 120,           // nilai 1,00 pergerakan harga untuk lot penuh
  MAX_STEP: 1.6,            // pergerakan harga maksimum per tick
  SPREAD: 0.4,              // biaya masuk posisi (dalam harga), dibebankan sekali per ronde
  HOLD: 1.2,                // biaya menahan posisi per tick untuk lot penuh (swap) — menahan terus ada harganya
  RISK_CAP: 1200,           // rugi berjalan <= -1200 -> broker menutup paksa (stop out)
  SLIP: 100,                // biaya tambahan saat kena stop out (slippage)
  ENTRY: 2000,              // harga pembukaan setiap ronde
  GAIN_CAP: 900             // batas komponen skor dari laba (pagar skor, bukan pagar laba)
});
const MAX_TICKS = CFG.ROUNDS * CFG.ROUND_TICKS;
const r2 = v => Math.round(v * 100) / 100;

function createRisk(seed = 1) {
  const rnd = mulberry32((seed >>> 0) || 1), rounds = [];
  for (let i = 0; i < CFG.ROUNDS; i++) {
    const dir = rnd() < 0.5 ? -1 : 1;                 // 1 = BUY, -1 = SELL
    const drift = (rnd() * 2 - 1) * 0.12;             // kecenderungan arah ronde ini (bisa dibaca dari pergerakan awal)
    const vol = 0.3 + rnd() * 0.4;                    // volatilitas ronde ini
    const path = [CFG.ENTRY];
    let p = CFG.ENTRY;
    for (let t = 0; t < CFG.ROUND_TICKS; t++) { p += clamp(drift + (rnd() * 2 - 1) * vol, -CFG.MAX_STEP, CFG.MAX_STEP); path.push(Math.round(p * 1000) / 1000); }
    rounds.push({ dir: dir, drift: drift, vol: vol, path: path });
  }
  return { rounds: rounds, status: "idle", eq: CFG.START, r: 0, t: 0, pos: null, log: [], cut: 0, stopped: 0, held: 0, ended: 0 };
}
function openRound(s) {
  const rd = s.rounds[s.r];
  s.t = 0;
  s.pos = { dir: rd.dir, entry: rd.path[0], lots: 1, realized: 0, carry: 0, cost: CFG.SPREAD * CFG.LOT_VALUE };
  return { type: "open", round: s.r + 1, dir: rd.dir };
}
function begin(s) { if (s.status !== "idle") return s; s.status = "play"; openRound(s); return s; }
const price = s => s.pos ? s.rounds[s.r].path[s.t] : 0;
const lots = s => s.pos ? s.pos.lots : 0;
/* rugi/laba BERJALAN ronde ini: bagian yang sudah direalisasi lewat SEPARUH + posisi terbuka − biaya masuk − biaya menahan */
function pl(s) {
  if (!s.pos) return 0;
  const p = s.rounds[s.r].path[s.t];
  return s.pos.realized + (p - s.pos.entry) * s.pos.dir * CFG.LOT_VALUE * s.pos.lots - s.pos.cost - s.pos.carry;
}
const drawdown = s => Math.max(0, CFG.START - s.eq);

function settleRound(s, why) {
  const got = pl(s) - (why === "stop" ? CFG.SLIP : 0);
  s.eq = r2(s.eq + got); s.pos = null;
  s.log.push({ r: s.r + 1, pl: r2(got), why: why });
  if (why === "cut") s.cut++; else if (why === "stop") s.stopped++; else s.held++;
  if (s.eq <= CFG.MARGIN) { s.status = "lost"; s.ended = s.r + 1; return { type: "margin", pl: r2(got), round: s.r + 1 }; }
  s.r++;
  if (s.r >= CFG.ROUNDS) { s.status = "won"; s.ended = CFG.ROUNDS; return { type: "clear", pl: r2(got), round: CFG.ROUNDS }; }
  const op = openRound(s);
  return { type: "closed", pl: r2(got), why: why, round: op.round, dir: op.dir };
}
/* maju satu tick harga. Mengembalikan daftar event (kosong bila ronde masih berjalan). */
function step(s) {
  const ev = [];
  if (s.status !== "play" || !s.pos) return ev;
  s.t++; s.pos.carry += CFG.HOLD * s.pos.lots;
  if (pl(s) <= -CFG.RISK_CAP) { ev.push(settleRound(s, "stop")); return ev; }
  if (s.t >= CFG.ROUND_TICKS) { ev.push(settleRound(s, "end")); return ev; }
  return ev;
}
/* aksi pemain. "cut" = tutup posisi sekarang; "half" = tutup separuh (sekali per ronde, sisanya tetap jalan). */
function act(s, kind) {
  if (s.status !== "play" || !s.pos) return { type: "ignored" };
  if (kind === "cut") return settleRound(s, "cut");
  if (kind === "half") {
    if (s.pos.lots <= 0.5) return { type: "ignored" };
    const p = s.rounds[s.r].path[s.t];
    s.pos.realized += (p - s.pos.entry) * s.pos.dir * CFG.LOT_VALUE * 0.5;
    s.pos.lots = 0.5;
    return { type: "half", pl: r2(pl(s)) };
  }
  return { type: "ignored" };
}
function finalScore(s) {
  if (s.status !== "won" && s.status !== "lost") return 0;
  return Math.min(CFG.GAIN_CAP, Math.round(Math.max(0, s.eq - CFG.START) / 10)) + s.ended * 20 + (s.status === "won" ? 100 : 0);
}
function stats(s) {
  return { eq: r2(s.eq), pnl: r2(s.eq - CFG.START), rounds: s.ended, cut: s.cut, stopped: s.stopped, held: s.held,
    won: s.status === "won", score: finalScore(s) };
}
module.exports = { CFG, MAX_TICKS, createRisk, begin, price, lots, pl, drawdown, step, act, finalScore, stats };
