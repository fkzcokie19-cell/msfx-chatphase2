#!/usr/bin/env node
// MSFX Store v47.1 — alat PESANAN WARISAN v46 (pending_payment tanpa rekening tujuan & tenggat).
//
// Latar belakang: pesanan yang dibuat oleh Store v46 (Stage 3) tidak punya snapshot rekening (payTo) dan tenggat bayar (dueAt). Pesanan seperti itu:
//   - menahan stok selamanya (penyapu kedaluwarsa hanya mencari dueAt),
//   - tidak punya rekening tujuan / ongkir final, sehingga v47.1 MENOLAK bukti transfernya (409 legacy_order),
//   - ikut dihitung pada batas "terlalu banyak pesanan menunggu pembayaran" milik pembeli.
// Prosedur aman: LAPORKAN dulu (baca-saja), lalu BATALKAN lewat jalur yang sama dengan pembatalan admin (closeOrder: stok kembali di transaksi yang sama, idempoten, jejak audit).
// Alat ini TIDAK menghapus dokumen, TIDAK menyentuh bukti/pembayaran/poin/ledger, dan hanya membatalkan pesanan yang MASIH warisan & tanpa uang di dalam transaksinya.
//
// Pemakaian (butuh FIREBASE_SERVICE_ACCOUNT milik proyek TUJUAN):
//   node tools/store-legacy-orders.js report --project <id-proyek>                 # baca-saja (default)
//   node tools/store-legacy-orders.js cancel --project <id-proyek>                 # SIMULASI (dry-run), tidak menulis
//   node tools/store-legacy-orders.js cancel --project <id-proyek> --apply         # menulis
// Opsi: --only oid1,oid2   --limit N (default 100, maks 400)   --reason "teks"   --json   --lib <folder netlify/lib> (untuk pohon staging hasil make-staging-bundle)
// Pengaman: --project WAJIB sama dengan project_id service account DAN dengan proyek yang tertanam di lib (fsx.js). Menulis ke proyek PRODUKSI (msfx-community) ditolak
//           kecuali MSFX_ALLOW_PROD_WRITE=YA-FOUNDER-SUDAH-MENYETUJUI diset secara sadar. Kode keluar: 0 sukses, 2 ditolak/salah pakai, 3 ada pesanan gagal.
"use strict";
const path = require("path");
const PROD_PID = "msfx-community", PROD_OK = "YA-FOUNDER-SUDAH-MENYETUJUI";
const DEFAULT_REASON = "Migrasi v47: pesanan dibuat sebelum sistem pembayaran transfer BCA yang baru dan tidak memiliki rekening tujuan. Silakan buat pesanan baru.";
const ACTOR = { uid: "system:migrasi-v47", role: "SYSTEM", name: "Migrasi v47" };
const ID_RE = /^[A-Za-z0-9_-]{6,60}$/;

class Refuse extends Error { constructor(m) { super(m); this.refuse = true; } }

function parseArgs(argv) {
  const a = { cmd: "", project: "", apply: false, json: false, only: null, limit: 100, reason: DEFAULT_REASON, lib: path.join(__dirname, "..", "netlify", "lib") };
  const rest = argv.slice(); a.cmd = rest.shift() || "";
  while (rest.length) {
    const k = rest.shift();
    if (k === "--apply") a.apply = true; else if (k === "--json") a.json = true;
    else if (k === "--project") a.project = rest.shift() || "";
    else if (k === "--only") a.only = String(rest.shift() || "").split(",").map(x => x.trim()).filter(Boolean);
    else if (k === "--limit") a.limit = Number(rest.shift());
    else if (k === "--reason") a.reason = String(rest.shift() || "");
    else if (k === "--lib") a.lib = path.resolve(rest.shift() || "");
    else throw new Refuse("opsi tidak dikenal: " + k);
  }
  if (!["report", "cancel"].includes(a.cmd)) throw new Refuse("perintah harus 'report' atau 'cancel'");
  if (!a.project) throw new Refuse("--project <id-proyek> wajib");
  if (!Number.isInteger(a.limit) || a.limit < 1 || a.limit > 400) throw new Refuse("--limit harus bilangan bulat 1..400");
  if (a.only) { if (!a.only.length) throw new Refuse("--only kosong"); for (const id of a.only) if (!ID_RE.test(id)) throw new Refuse("id pesanan tidak valid: " + id.slice(0, 30)); }
  if (a.reason.length < 5 || a.reason.length > 200) throw new Refuse("--reason harus 5..200 karakter");
  if (a.cmd === "report" && a.apply) throw new Refuse("'report' bersifat baca-saja; --apply hanya untuk 'cancel'");
  return a;
}

function load(libDir) {
  const X = require(path.join(libDir, "fsx.js")), P = require(path.join(libDir, "st-pay-store.js")), PY = require(path.join(libDir, "st-pay.js"));
  return { X, P, PY };
}
function checkProject(a, X, env) {
  let sa; try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || ""); } catch { throw new Refuse("FIREBASE_SERVICE_ACCOUNT kosong / bukan JSON"); }
  if (!sa || typeof sa.project_id !== "string") throw new Refuse("service account tidak memuat project_id");
  if (sa.project_id !== a.project) throw new Refuse(`--project (${a.project}) tidak sama dengan project_id service account (${sa.project_id})`);
  if (X.PID !== a.project) throw new Refuse(`--project (${a.project}) tidak sama dengan proyek yang tertanam di lib (${X.PID}). Untuk staging, arahkan --lib ke pohon hasil make-staging-bundle.`);
  if (a.cmd === "cancel" && a.apply && a.project === PROD_PID && env.MSFX_ALLOW_PROD_WRITE !== PROD_OK) throw new Refuse(`menulis ke proyek PRODUKSI (${PROD_PID}) ditolak. Butuh persetujuan eksplisit Founder; setelah itu set MSFX_ALLOW_PROD_WRITE=${PROD_OK}`);
}

const mask = (s, keep) => { s = String(s || ""); return s ? s.slice(0, keep) + "…" : ""; };
const iso = v => { const t = v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const idr = n => Number.isInteger(n) ? "Rp" + n.toLocaleString("id-ID") : "—";

async function scan(a, lib, now) {
  const { X, PY } = lib;
  const rows = await X.query("storeOrders", "status", "pending_payment", null, 500);
  const legacy = rows.filter(PY.isLegacy).sort((p, q) => (p.id < q.id ? -1 : 1));
  const pick = a.only ? legacy.filter(o => a.only.includes(o.id)) : legacy;
  const missing = a.only ? a.only.filter(id => !legacy.some(o => o.id === id)) : [];
  const stock = new Map();
  const list = pick.map(o => {
    const held = (Array.isArray(o.items) ? o.items : []).filter(i => i && i.held === true);
    for (const i of held) { const k = i.pid + (i.vid ? "#" + i.vid : ""); stock.set(k, (stock.get(k) || 0) + (Number.isInteger(i.qty) ? i.qty : 0)); }
    const created = iso(o.createdAt);
    return { id: o.id, no: o.no || "", createdAt: created, ageDays: created ? Math.floor((now - Date.parse(created)) / 864e5) : null, uid: mask(o.uid, 6), buyer: mask(o.buyer, 1), preview: o.pv === true,
      items: (Array.isArray(o.items) ? o.items : []).map(i => `${i.name || i.pid} ×${i.qty}${i.held === true ? "" : " (stok tidak ditahan)"}`), totalIdr: Number.isInteger(o.totalIdr) ? o.totalIdr : null,
      needsShipping: o.needsShipping === true, hasProof: !!(o.payment && o.payment.status && o.payment.status !== "none") || (Array.isArray(o.pay) && o.pay.length > 0) };
  });
  return { total: rows.length, truncated: rows.length >= 500, legacyAll: legacy.length, selected: list, missing, stockHeld: [...stock].map(([k, qty]) => ({ key: k, qty })).sort((p, q) => (p.key < q.key ? -1 : 1)) };
}

async function run(argv, env, io) {
  env = env || process.env; io = io || { out: s => process.stdout.write(s + "\n") };
  const a = parseArgs(argv), lib = load(a.lib); checkProject(a, lib.X, env);
  const now = Date.now(), sc = await scan(a, lib, now), res = { project: a.project, mode: a.cmd === "report" ? "report" : a.apply ? "cancel-apply" : "cancel-dryrun", at: new Date(now).toISOString(), scanned: sc.total, truncated: sc.truncated, legacyFound: sc.legacyAll, selected: sc.selected.length, missing: sc.missing, orders: sc.selected, stockHeld: sc.stockHeld, cancelled: [], skipped: [], failed: [] };
  if (a.cmd === "cancel" && a.apply) {
    const todo = sc.selected.slice(0, a.limit);
    for (const o of todo) {
      try {
        const r = await lib.P.closeOrder({ id: o.id, to: "cancelled", by: "admin", actor: ACTOR, reason: a.reason, now: Date.now(), guard: d => lib.PY.isLegacy(d) && lib.PY.pstat(d) === "none" && !(Array.isArray(d.pay) && d.pay.length) });
        if (r.skipped) res.skipped.push({ id: o.id, why: "bukan lagi warisan/ada pembayaran — tidak disentuh" }); else if (r.dup) res.skipped.push({ id: o.id, why: "sudah dibatalkan" }); else res.cancelled.push(o.id);
      } catch (e) { res.failed.push({ id: o.id, why: String(e && e.message || e).slice(0, 120) }); }
    }
    res.leftover = sc.selected.length - todo.length;
  }
  if (a.json) io.out(JSON.stringify(res, null, 2)); else io.out(render(res, a));
  return { res, code: res.failed.length ? 3 : 0 };
}

function render(r, a) {
  const L = [];
  L.push(`=== MSFX Store — pesanan warisan v46 | proyek: ${r.project} | mode: ${r.mode} | ${r.at} ===`);
  L.push(`Pesanan pending_payment dipindai: ${r.scanned}${r.truncated ? " (BATAS 500 tercapai — mungkin ada lagi; jalankan ulang setelah pembatalan)" : ""} | warisan v46: ${r.legacyFound} | dipilih: ${r.selected}`);
  if (r.missing.length) L.push(`Tidak ditemukan sebagai warisan (diabaikan): ${r.missing.join(", ")}`);
  for (const o of r.orders) L.push(`- ${o.id}  ${o.no}  umur ${o.ageDays == null ? "?" : o.ageDays + " hari"}  ${idr(o.totalIdr)}  uid ${o.uid}  pembeli ${o.buyer}  ${o.needsShipping ? "fisik" : "digital"}${o.preview ? "  [pratinjau-admin]" : ""}${o.hasProof ? "  [ADA JEJAK BUKTI — periksa manual]" : ""}\n    ${o.items.join("; ")}`);
  if (r.stockHeld.length) L.push("Stok yang ditahan pesanan-pesanan ini (kembali saat dibatalkan): " + r.stockHeld.map(s => `${s.key}=${s.qty}`).join(", "));
  if (r.mode === "report") L.push("Baca-saja: tidak ada yang ditulis. Untuk simulasi pembatalan: 'cancel' tanpa --apply.");
  else if (r.mode === "cancel-dryrun") L.push(`SIMULASI: ${Math.min(r.selected, a.limit)} pesanan AKAN dibatalkan dengan alasan: "${a.reason}". Tidak ada yang ditulis. Tambahkan --apply untuk menjalankan.`);
  else { L.push(`Dibatalkan: ${r.cancelled.length} | dilewati: ${r.skipped.length} | gagal: ${r.failed.length}${r.leftover ? " | sisa (di luar --limit): " + r.leftover : ""}`); for (const s of r.skipped) L.push(`  lewati ${s.id}: ${s.why}`); for (const f of r.failed) L.push(`  GAGAL ${f.id}: ${f.why}`); }
  return L.join("\n");
}

module.exports = { run, parseArgs, DEFAULT_REASON, PROD_PID, PROD_OK };
if (require.main === module) {
  run(process.argv.slice(2)).then(({ code }) => process.exit(code), e => { console.error((e && e.refuse ? "DITOLAK: " : "GALAT: ") + String(e && e.message || e).slice(0, 300)); process.exit(e && e.refuse ? 2 : 1); });
}
