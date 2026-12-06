// MSFX STORE 2.0 (Stage 4) — proses kedaluwarsa TERPERCAYA (netlify.toml: [functions."store-expire"] schedule, tiap 15 menit).
// Membatalkan pesanan yang melewati batas bayar (waktu SERVER) dan mengembalikan stok secara atomik & idempoten. Pesanan dengan bukti transfer yang menunggu verifikasi TIDAK disentuh.
// v47.1: anggaran waktu 18 dtk (batas fungsi terjadwal Netlify = 30 dtk); sisa kandidat dilanjutkan eksekusi berikutnya (urut dueAt). Aman bila dipanggil berulang/berbarengan (setiap pesanan diproses di transaksinya sendiri, status diperiksa ulang) dan dibatasi 1 kali per 30 detik per instance.
// Penanda "terakhir berjalan" (storeMeta/sweep) hanya ditulis bila badan permintaan memuat next_run (bentuk pemanggilan terjadwal Netlify). Ini PETUNJUK, bukan bukti kriptografis.
"use strict";
const P = require("../../lib/st-pay-store.js");
let last = 0;
exports.handler = async event => {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return { statusCode: 503, body: JSON.stringify({ ok: false, code: "not_configured" }) };
  const now = Date.now(); if (now - last < 30e3) return { statusCode: 200, body: JSON.stringify({ ok: true, throttled: true }) };
  last = now;
  let sched = false; try { sched = !!JSON.parse((event && event.body) || "{}").next_run; } catch {}
  try { const r = await P.sweep({ now, limit: 50, by: sched ? "sched" : "lazy", budgetMs: 18e3 }); console.log("store-expire", JSON.stringify(r)); return { statusCode: 200, body: JSON.stringify(Object.assign({ ok: true }, r)) }; }
  catch (e) { console.error("store-expire", String(e && e.message).slice(0, 100)); return { statusCode: 500, body: JSON.stringify({ ok: false, code: "server_error" }) }; }
};
