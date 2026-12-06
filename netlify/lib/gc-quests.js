// MSFX GAME CENTER (Tahap 5) — misi harian & achievement. FUNGSI MURNI (tanpa jaringan/database), dipakai gc-store.js (transaksi) dan game.js (tampilan).
// Prinsip:
//   * Kemajuan HANYA bertambah dari hasil yang sudah LOLOS verifikasi server (gc-store.commitResult, di dalam transaksi yang sama dengan skor/XP).
//     Hasil tidak terverifikasi tidak pernah sampai ke modul ini. Angka dari klien tidak pernah dipakai.
//   * Status (selesai / bisa diklaim) SELALU dihitung ulang dari penghitung tersimpan; tidak ada flag "selesai" yang dikirim klien.
//   * Hadiah = XP Game Center (TERPISAH dari MSFX Points / MSFX Store / hadiah komunitas). Klaim satu kali lewat dokumen ledger ber-ID tetap (lihat ledgerId).
// Penghitung tersimpan di dokumen gcProgress/{uid} (tidak ada koleksi baru):
//   dm = { k: "20261015", g, q, r, m, pt, rg, cl: { <idMisi>: waktuKlaim } }   misi HARI INI (hari WIB); direset otomatis saat k berubah
//   c  = { p, gw, qok, qp, rf, ppf, rgw }                                penghitung achievement seumur akun
//   acl = { <idAchievement>: waktuKlaim }                               achievement yang sudah diklaim
"use strict";
const RU = require("./gc-rules.js");

const DAY_MS = 86400e3, WIB_MS = 7 * 3600e3;
const RUSH_MIN_HITS = 8, SPEED_MS = 500;       // Speedster: ronde Rush dengan ≥ 8 ketukan sah dan rata-rata reaksi < 500 ms
const n0 = v => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

// key = nama penghitung di dm. Teks (name/desc) tampil apa adanya di UI; syarat dihitung oleh contrib() di bawah.
const MISSIONS = [
  { id: "d_gold", game: "gold", key: "g", target: 1, xp: 20, name: "Main 1x Gold Hunter", desc: "Selesaikan 1 pertandingan resmi (terverifikasi)" },
  { id: "d_quiz", game: "quiz", key: "q", target: 3, xp: 30, name: "Jawab 3 pertanyaan Trading Quiz", desc: "Jawab 3 soal dengan benar di kuis resmi" },
  { id: "d_rush", game: "rush", key: "r", target: 1, xp: 25, name: "Capai skor 100 di Reaction Rush", desc: "Satu ronde resmi dengan skor minimal 100" },
  { id: "d_mkt", game: "mkt", key: "m", target: 1, xp: 15, name: "Selesaikan 1x Market Challenge", desc: "Ambil 1 keputusan resmi sebelum waktu habis" },
  { id: "d_pat", game: "pat", key: "pt", target: 1, xp: 20, name: "Tuntaskan 1 papan Pattern Match", desc: "Cocokkan seluruh 8 pasangan sebelum waktu habis" },
  { id: "d_rsk", game: "rsk", key: "rg", target: 1, xp: 25, name: "Lewati 8 ronde Risk Guard", desc: "Selesaikan 8 ronde resmi tanpa kena margin call" }];

const life = p => (p && p.c) || {};
const playsOf = p => RU.GAMES.reduce((s, g) => s + n0(p && p.tot && p.tot[g] && p.tot[g].n), 0);
const kinds = p => RU.GAMES.filter(g => n0(p && p.tot && p.tot[g] && p.tot[g].n) > 0).length;
// icon: indeks lambang (0..2) pada sprite UI. val(): nilai saat ini dari data tersimpan.
const ACHIEVEMENTS = [
  { id: "first_play", icon: 0, target: 1, xp: 20, name: "First Play", desc: "Selesaikan 1 game resmi", val: p => Math.max(n0(life(p).p), playsOf(p)) },
  { id: "quiz_master", icon: 1, target: 10, xp: 50, name: "Quiz Master", desc: "Jawab 10 soal kuis resmi dengan benar", val: p => n0(life(p).qok) },
  { id: "perfect_quiz", icon: 1, target: 1, xp: 40, name: "Perfect Score", desc: "Raih nilai sempurna di Trading Quiz", val: p => n0(life(p).qp) },
  { id: "gold_champ", icon: 0, target: 3, xp: 40, name: "Gold Champion", desc: "Menangkan 3 ronde Gold Hunter", val: p => n0(life(p).gw) },
  { id: "speedster", icon: 2, target: 3, xp: 40, name: "Speedster", desc: "3 ronde Reaction Rush dengan reaksi rata-rata < 0,5 dtk", val: p => n0(life(p).rf) },
  { id: "all_rounder", icon: 2, target: 4, xp: 60, name: "All-Rounder", desc: "Mainkan 4 game berbeda secara resmi", val: p => kinds(p) },
  { id: "pattern_pro", icon: 1, target: 3, xp: 40, name: "Pattern Pro", desc: "Tuntaskan 3 papan Pattern Match tanpa satu pun tebakan salah", val: p => n0(life(p).ppf) },
  { id: "risk_guardian", icon: 0, target: 3, xp: 50, name: "Risk Guardian", desc: "Lewati 8 ronde Risk Guard 3x tanpa margin call", val: p => n0(life(p).rgw) }];

/* Kontribusi SATU hasil terverifikasi. score & st = hasil hitung-ulang server (bukan kiriman klien). Hanya angka bulat > 0 yang dikembalikan. */
function contrib(game, score, st) {
  st = st || {}; const day = {}, lf = { p: 1 };
  if (game === "gold") { day.g = 1; if (st.won === true) lf.gw = 1; }
  else if (game === "quiz") { const ok = n0(st.ok); if (ok) { day.q = ok; lf.qok = ok; } if (n0(st.n) > 0 && st.ok === st.n) lf.qp = 1; }
  else if (game === "rush") { if (n0(score) >= 100) day.r = 1; if (n0(st.hits) >= RUSH_MIN_HITS && n0(st.avg) > 0 && st.avg < SPEED_MS) lf.rf = 1; }
  else if (game === "mkt") { if (st.timeout === false) day.m = 1; }
  else if (game === "pat") { if (st.won === true) { day.pt = 1; if (st.perfect === true) lf.ppf = 1; } }
  else if (game === "rsk") { if (st.won === true) { day.rg = 1; lf.rgw = 1; } }
  return { day, life: lf };
}
/* base + sign*inc, tidak pernah di bawah 0; field lain pada base dipertahankan. */
function addTo(base, inc, sign) {
  const o = Object.assign({}, base), s = sign === -1 ? -1 : 1;
  for (const k of Object.keys(inc || {})) o[k] = Math.max(0, n0(o[k]) + s * n0(inc[k]));
  return o;
}

const wibDay = now => RU.wibDay(now);
const nextReset = now => Math.floor((now + WIB_MS) / DAY_MS) * DAY_MS + DAY_MS - WIB_MS;   // 00:00 WIB berikutnya (ms epoch)

/* Tampilan misi HARI INI (progress.dm dari hari lain dianggap kosong). */
function missionsView(prog, now) {
  const dm = prog && prog.dm && prog.dm.k === wibDay(now) ? prog.dm : {};
  return MISSIONS.map(m => {
    const raw = n0(dm[m.key]), claimed = !!(dm.cl && dm.cl[m.id]);
    return { id: m.id, game: m.game, name: m.name, desc: m.desc, xp: m.xp, target: m.target, value: Math.min(m.target, raw), done: raw >= m.target || claimed, claimed };
  });
}
function achievementsView(prog) {
  const acl = (prog && prog.acl) || {};
  return ACHIEVEMENTS.map(a => {
    const raw = a.val(prog || {}), claimed = !!acl[a.id];
    return { id: a.id, icon: a.icon, name: a.name, desc: a.desc, xp: a.xp, target: a.target, value: Math.min(a.target, raw), done: raw >= a.target || claimed, claimed };
  });
}
const snapshot = (prog, now) => ({ missions: missionsView(prog, now), achievements: achievementsView(prog) });
/* Yang BARU selesai pada satu hasil: done false -> true. */
function newlyDone(before, after) {
  const pick = (b, a) => a.filter((x, i) => x.done && !b[i].done).map(x => ({ id: x.id, name: x.name, xp: x.xp }));
  return { missions: pick(before.missions, after.missions), achievements: pick(before.achievements, after.achievements) };
}

const KINDS = ["mission", "achievement"];
/* Status satu hadiah untuk klaim: null bila tidak dikenal. */
function stateOf(kind, id, prog, now) {
  if (!KINDS.includes(kind) || typeof id !== "string") return null;
  const v = (kind === "mission" ? missionsView(prog, now) : achievementsView(prog)).find(x => x.id === id);
  return v ? { id: v.id, xp: v.xp, name: v.name, done: v.done, claimed: v.claimed } : null;
}
/* ID dokumen ledger = penjaga klaim ganda (create-only). Misi: per hari WIB; achievement: sekali seumur akun. Awalan M/A tidak bentrok dengan X<sid>/V<sid>. */
const ledgerId = (kind, uid, id, day) => (kind === "mission" ? `M${day}_${uid}_${id}` : `A_${uid}_${id}`);

module.exports = { MISSIONS, ACHIEVEMENTS, KINDS, RUSH_MIN_HITS, SPEED_MS, contrib, addTo, missionsView, achievementsView, snapshot, newlyDone, stateOf, ledgerId, nextReset, n0 };
