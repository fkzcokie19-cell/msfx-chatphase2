// MSFX GAME CENTER (Tahap 4) — aturan resmi yang ditetapkan SERVER: batas, XP, level, kunci periode. Fungsi murni (tanpa jaringan).
// XP Game Center TERPISAH dari MSFX Points: modul ini tidak menyentuh pointWallets/pointLedger/redemptions.
"use strict";

const GAMES = ["gold", "quiz", "rush", "mkt", "pat", "rsk"];
const NAMES = { gold: "Gold Hunter", quiz: "Trading Quiz", rush: "Reaction Rush", mkt: "Market Challenge", pat: "Pattern Match", rsk: "Risk Guard" };
const TTL_MS = { gold: 15 * 60e3, quiz: 30 * 60e3, rush: 10 * 60e3, mkt: 10 * 60e3, pat: 15 * 60e3, rsk: 15 * 60e3 };   // umur sesi sejak dibuat
// Batas laju (ditegakkan lewat penghitung atomik Firestore bersama). Per member per jam WIB.
const LIMIT = { sessHour: 30, sessHourGame: 12, sessDay: 60, minGapMs: 2000 };   // sessDay: pagar kuota tulis Spark — satu akun tak bisa menghabiskan kuota harian proyek
const DAILY = { xpCap: 300, plays: { gold: 5, quiz: 3, rush: 5, mkt: 6, pat: 5, rsk: 4 } };                // XP & jumlah main yang dihargai XP per hari WIB
const LEVEL_XP = 500, BOARD_TOP = 50, RECENT = 20, SESSION_RETENTION_DAYS = 90, RESULT_RETENTION_DAYS = 400, RATE_RETENTION_DAYS = 3;
const MAX_SCORE = { gold: 12000, quiz: 1500, rush: 12000, mkt: 150, pat: 1600, rsk: 1200 };                     // batas mekanis mutlak (pagar terakhir, di atas hasil replay)

// XP dihitung dari hasil TERVERIFIKASI server (bukan angka kiriman klien).
function xpFor(game, st) {
  if (game === "gold") return Math.min(60, Math.floor(st.score / 20)) + (st.won ? 10 : 0);
  if (game === "quiz") return st.ok * 4 + (st.n > 0 && st.ok === st.n ? 10 : 0);
  if (game === "rush") return Math.min(50, Math.floor(st.score / 60));
  if (game === "mkt") return st.timeout ? 0 : st.ok ? 20 : 5;
  if (game === "pat") return Math.min(40, Math.floor(st.score / 35)) + (st.perfect ? 10 : 0);
  if (game === "rsk") return Math.min(45, Math.floor(st.score / 12)) + (st.won ? 10 : 0);
  return 0;
}
const levelOf = xp => 1 + Math.floor(Math.max(0, xp) / LEVEL_XP);

const WIB = 7 * 3600e3;
const wibDay = ts => new Date(ts + WIB).toISOString().slice(0, 10).replace(/-/g, "");     // 20261015
const wibHour = ts => String(new Date(ts + WIB).getUTCHours()).padStart(2, "0");
function weekKey(ts) {   // minggu ISO (Senin–Minggu) menurut WIB, mis. "2026-W42"
  const d = new Date(ts + WIB), t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3);   // Kamis pada minggu ini menentukan tahun ISO
  const y = t.getUTCFullYear(), j = new Date(Date.UTC(y, 0, 4));
  const wk = 1 + Math.round(((t - j) / 86400e3 - 3 + ((j.getUTCDay() + 6) % 7)) / 7);
  return y + "-W" + String(wk).padStart(2, "0");
}
const periodKeys = ts => ({ day: wibDay(ts), week: weekKey(ts) });

module.exports = { GAMES, NAMES, TTL_MS, LIMIT, DAILY, LEVEL_XP, BOARD_TOP, RECENT, SESSION_RETENTION_DAYS, RESULT_RETENTION_DAYS, RATE_RETENTION_DAYS, MAX_SCORE, xpFor, levelOf, wibDay, wibHour, weekKey, periodKeys };
