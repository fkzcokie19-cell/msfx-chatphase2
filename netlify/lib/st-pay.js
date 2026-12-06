// MSFX STORE 2.0 (Stage 4) — aturan MURNI (tanpa I/O) untuk pembayaran transfer manual BCA, mesin status pesanan, ongkos kirim, bukti transfer, dan entitlement.
// Dipakai backend (store.js, st-pay-store.js) dan tes. Prinsip: server satu-satunya penentu; status/jumlah/hak akses TIDAK PERNAH diterima dari klien.
// TIDAK ADA data bawaan: nomor rekening, nama pemilik, tarif ongkir, dan jam batas bayar berasal dari pengaturan admin (Firestore storeMeta/payment & storeMeta/shipping).
// Pembayaran = transfer manual yang diverifikasi admin. Tidak ada Virtual Account, tidak ada "terverifikasi otomatis", tidak ada simulasi pembayaran sukses.
"use strict";
const crypto = require("crypto");
const { StErr } = require("./st-core.js");
const R = require("./st-rules.js");

const H = 3600e3;
const PAY = { bank: "BCA", defHours: 24, minHours: 1, maxHours: 168, rejectGraceMs: 6 * H, maxProofs: 5,
  proofMaxBytes: 450 * 1024, proofMinBytes: 1500, proofB64Max: 620000, edgeMin: 200, edgeMax: 4096,
  numMin: 6, numMax: 20, nameMin: 2, nameMax: 60, branchMax: 60, noteMax: 300, reason: [3, 200], ships: 10, shipLabel: 40, shipNote: 100, shipFee: 10000000,
  courier: [2, 40], resi: [4, 40], sweepLimit: 50, history: 40 };

/* ===================== status pesanan & transisi ===================== */
const STATUS = { pending_payment: "Menunggu Pembayaran", awaiting_verification: "Menunggu Verifikasi", rejected: "Pembayaran Ditolak", paid: "Dibayar", processing: "Diproses", shipped: "Dikirim", completed: "Selesai", cancelled: "Dibatalkan", expired: "Kedaluwarsa" };
const STATUS_KEYS = Object.keys(STATUS);
const PAYLBL = { none: "Belum ada bukti transfer", pending: "Menunggu verifikasi admin", approved: "Terverifikasi admin", rejected: "Bukti ditolak admin", dismissed: "Ditutup admin" };
// asal -> tujuan -> pelaku yang BERHAK (buyer = pemilik pesanan, admin = FOUNDER/ADMIN, system = proses kedaluwarsa terpercaya).
const MOVES = {
  pending_payment: { awaiting_verification: ["buyer"], cancelled: ["buyer", "admin"], expired: ["system"] },
  awaiting_verification: { paid: ["admin"], rejected: ["admin"], cancelled: ["admin"] },
  rejected: { awaiting_verification: ["buyer"], cancelled: ["buyer", "admin"], expired: ["system"] },
  paid: { processing: ["admin"], completed: ["admin"], cancelled: ["admin"] },
  processing: { shipped: ["admin"], completed: ["admin"], cancelled: ["admin"] },
  shipped: { completed: ["admin"] },
  cancelled: { awaiting_verification: ["admin"] },    // dibuka kembali: hanya bila ada bukti terlambat (lihat canMove)
  expired: { awaiting_verification: ["admin"] }
};
const OPEN = ["pending_payment", "rejected"];            // belum ada pembayaran yang sah & stok masih ditahan; tenggat berlaku
const HOLD = ["pending_payment", "rejected", "awaiting_verification", "paid", "processing", "shipped"];   // stok masih ditahan untuk pesanan ini
const PAID = ["paid", "processing", "shipped", "completed"];                                               // pembayaran sudah diverifikasi admin
const CLOSED = ["cancelled", "expired"];
const pstat = o => (o && o.payment && o.payment.status) || "none";
// v47.1: pesanan WARISAN v46 = menunggu pembayaran tetapi dibuat sebelum Stage 4 (tanpa snapshot rekening payTo dan tanpa tenggat dueAt). Tidak punya rekening tujuan & ongkir final, jadi
// TIDAK boleh menerima bukti transfer; satu-satunya jalan: dibatalkan (stok kembali) lalu pembeli memesan ulang. Pesanan v47 selalu punya payTo (checkout menolak bila rekening belum diatur).
const isLegacy = d => !!d && d.status === "pending_payment" && !(d.payTo && typeof d.payTo === "object") && typeof d.dueAt !== "number";
function canMove(o, to, actor) {
  const row = MOVES[o.status]; if (!row || !row[to] || !row[to].includes(actor)) return false;
  const phys = o.needsShipping === true;
  if (to === "shipped" && !phys) return false;                                      // resi/pengiriman hanya untuk barang fisik
  if (to === "completed" && phys && o.status !== "shipped") return false;           // barang fisik: selesai hanya setelah Dikirim
  if (to === "awaiting_verification" && CLOSED.includes(o.status)) return actor === "admin" && pstat(o) === "pending";   // dibuka kembali hanya bila ada bukti terlambat yang menunggu
  return true;
}
const needMove = (o, to, actor) => { if (!canMove(o, to, actor)) throw new StErr(409, "bad_transition", `Pesanan berstatus ${STATUS[o.status] || o.status} tidak bisa diubah menjadi ${STATUS[to] || to}.`); };
// Tindakan admin yang SAAT INI sah untuk pesanan (hanya petunjuk tampilan; server memeriksa ulang di setiap aksi).
function adminActions(o) {
  const a = []; const mv = t => canMove(o, t, "admin");
  if (o.status === "awaiting_verification") a.push("approve", "reject");
  if (mv("processing")) a.push("processing"); if (mv("shipped")) a.push("shipped"); if (mv("completed")) a.push("completed");
  if (CLOSED.includes(o.status) && mv("awaiting_verification")) a.push("reopen");
  if (mv("cancelled")) a.push("cancel");
  if (o.reviewFlag === true) a.push("resolve");
  return a;
}

/* ===================== validasi teks ===================== */
const bad = (m, f) => new StErr(400, "bad_input", m, f);
const reasonOf = (v, label, field, optional) => { if (optional && (v === undefined || v === null || v === "")) return ""; return R.one(v, PAY.reason[0], PAY.reason[1], label || "Alasan", field || "reason"); };

/* ===================== pengaturan rekening BCA (hanya FOUNDER yang boleh menulis) ===================== */
function cleanPayCfg(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) throw bad("Data pengaturan tidak valid.");
  for (const k of Object.keys(p)) if (!["number", "name", "branch", "note", "deadlineHours"].includes(k)) throw bad("Field tidak dikenal.", "_");
  if (typeof p.number !== "string") throw bad("Nomor rekening harus berupa teks angka (bukan angka, agar nol di depan tidak hilang).", "number");
  const number = p.number.replace(/[\s-]/g, ""); if (!/^[0-9]+$/.test(number) || number.length < PAY.numMin || number.length > PAY.numMax) throw bad(`Nomor rekening harus ${PAY.numMin}–${PAY.numMax} digit angka.`, "number");
  const name = R.one(p.name, PAY.nameMin, PAY.nameMax, "Nama pemilik rekening", "name");
  const branch = p.branch === undefined || p.branch === null ? "" : R.one(p.branch, 0, PAY.branchMax, "Cabang", "branch");
  const note = p.note === undefined || p.note === null ? "" : R.one(p.note, 0, PAY.noteMax, "Catatan instruksi", "note");
  const hours = p.deadlineHours === undefined || p.deadlineHours === null ? PAY.defHours : R.intIn(p.deadlineHours, PAY.minHours, PAY.maxHours, "Batas waktu pembayaran (jam)", "deadlineHours");
  return { bank: PAY.bank, number, name, branch, note, deadlineHours: hours };
}
const payReady = c => !!(c && typeof c.number === "string" && /^[0-9]{6,20}$/.test(c.number) && typeof c.name === "string" && c.name.length >= PAY.nameMin);
const payHours = c => c && Number.isInteger(c.deadlineHours) && c.deadlineHours >= PAY.minHours && c.deadlineHours <= PAY.maxHours ? c.deadlineHours : PAY.defHours;
const maskNo = n => typeof n === "string" && n.length > 4 ? "••••" + n.slice(-4) : "••••";
const payToOf = c => ({ bank: PAY.bank, number: c.number, name: c.name, branch: c.branch || "", note: c.note || "" });   // snapshot ke pesanan
const payCfgView = (c, canEdit) => ({ ready: payReady(c), bank: PAY.bank, number: c && c.number || "", name: c && c.name || "", branch: c && c.branch || "", note: c && c.note || "", deadlineHours: payHours(c), v: c && Number.isInteger(c.v) ? c.v : 0, updatedAt: c ? R.ms(c.updatedAt) : 0, canEdit: !!canEdit });

/* ===================== pengaturan ongkos kirim (admin; tarif DATAR per opsi yang diisi admin — tidak ada tarif bawaan) ===================== */
const SID_RE = /^s[0-9]{1,5}$/;
function cleanShipOpts(v) {
  if (!Array.isArray(v) || v.length > PAY.ships) throw bad(`Opsi pengiriman maksimal ${PAY.ships}.`, "options");
  const out = [], seenL = new Set(), seenId = new Set();
  v.forEach((x, i) => {
    try {
      if (!x || typeof x !== "object" || Array.isArray(x)) throw bad("data tidak valid.", "options");
      for (const k of Object.keys(x)) if (!["id", "label", "feeIdr", "note", "active"].includes(k)) throw bad("field tidak dikenal.", "options");
      const o = {};
      if (x.id !== undefined && x.id !== null) { if (typeof x.id !== "string" || !SID_RE.test(x.id)) throw bad("ID tidak valid.", "options"); if (seenId.has(x.id)) throw bad("ID ganda.", "options"); seenId.add(x.id); o.id = x.id; }
      o.label = R.one(x.label, 2, PAY.shipLabel, "Nama opsi", "options"); const lk = o.label.toLowerCase(); if (seenL.has(lk)) throw bad("nama opsi sama dengan opsi lain.", "options"); seenL.add(lk);
      if (typeof x.feeIdr !== "number" || !Number.isInteger(x.feeIdr) || x.feeIdr < 0 || x.feeIdr > PAY.shipFee) throw bad(`Tarif harus bilangan bulat 0–${PAY.shipFee} (isi 0 hanya bila memang gratis).`, "options");
      o.feeIdr = x.feeIdr;
      o.note = x.note === undefined || x.note === null ? "" : R.one(x.note, 0, PAY.shipNote, "Catatan", "options");
      if (x.active !== undefined && typeof x.active !== "boolean") throw bad("status aktif harus ya/tidak.", "options");
      o.active = x.active !== false; out.push(o);
    } catch (e) { if (e instanceof StErr) throw bad(`Opsi ${i + 1}: ${e.message}`, "options"); throw e; }
  });
  return out;
}
// ID opsi stabil & tidak dipakai ulang (penghitung sseq) — sama dengan varian produk: pesanan lama menyimpan snapshot, keranjang baru tidak bisa menunjuk opsi yang sudah dihapus.
function assignShipIds(opts, cur) {
  const old = new Set(((cur && cur.options) || []).map(o => o.id)); let seq = Math.max(cur && Number.isInteger(cur.sseq) ? cur.sseq : 0, ...[...old].map(id => +String(id).slice(1) || 0), 0);
  const out = opts.map((o, i) => { if (o.id !== undefined) { if (!old.has(o.id)) throw bad(`Opsi ${i + 1}: ID tidak dikenal. Muat ulang lalu ulangi.`, "options"); return o; } seq += 1; return Object.assign({ id: "s" + seq }, o); });
  return { options: out.map(o => ({ id: o.id, label: o.label, feeIdr: o.feeIdr, note: o.note, active: o.active })), sseq: seq };
}
const shipOpts = c => (c && Array.isArray(c.options) ? c.options : []).filter(o => o && SID_RE.test(o.id) && Number.isInteger(o.feeIdr) && o.feeIdr >= 0 && o.active !== false);
const shipPub = o => ({ id: o.id, label: o.label, feeIdr: o.feeIdr, note: o.note || "" });
const shipCfgView = c => ({ options: ((c && c.options) || []).map(o => ({ id: o.id, label: o.label, feeIdr: o.feeIdr, note: o.note || "", active: o.active !== false })), v: c && Number.isInteger(c.v) ? c.v : 0, updatedAt: c ? R.ms(c.updatedAt) : 0 });

/* ===================== bukti transfer: validasi di SERVER (klien tidak dipercaya) ===================== */
// Basis-64 ketat -> Buffer. Bentuk lain (data: URI, spasi, karakter asing) ditolak.
function decodeB64(s) {
  if (typeof s !== "string" || !s.length || s.length > PAY.proofB64Max || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) throw bad("Berkas bukti tidak valid.", "image");
  return Buffer.from(s, "base64");
}
// Pemeriksaan isi JPEG tanpa dependensi: tanda awal/akhir, penanda SOF (ukuran piksel), jumlah komponen. Hasil olahan canvas klien selalu lolos; berkas lain (PNG/HTML/SVG/PDF/polyglot) tidak.
function inspectJpeg(b) {
  const no = why => ({ ok: false, why });
  if (!Buffer.isBuffer(b) || b.length < PAY.proofMinBytes) return no("too_small");
  if (b.length > PAY.proofMaxBytes) return no("too_big");
  if (!(b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)) return no("not_jpeg");
  if (!(b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9)) return no("truncated");
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return no("corrupt");
    while (i < b.length && b[i] === 0xff) i++;
    const m = b[i++];
    if (m === 0xd9 || m === 0xda) return no("corrupt");                               // akhir/awal data tanpa SOF
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8) || m === 0x00) continue;
    if (i + 2 > b.length) return no("corrupt");
    const len = b.readUInt16BE(i); if (len < 2 || i + len > b.length) return no("corrupt");
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) {                                      // baseline / extended / progressive (yang didukung semua peramban)
      if (len < 8) return no("corrupt");
      const h = b.readUInt16BE(i + 3), w = b.readUInt16BE(i + 5), comps = b[i + 7];
      if (b[i + 2] !== 8 || (comps !== 1 && comps !== 3)) return no("corrupt");
      if (Math.min(w, h) < PAY.edgeMin) return no("small_dim");
      if (Math.max(w, h) > PAY.edgeMax) return no("big_dim");
      return { ok: true, w, h };
    }
    if (m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return no("unsupported");
    i += len;
  }
  return no("corrupt");
}
const proofIdOf = buf => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 32);   // ID dokumen bukti = hash isi -> bukti yang sama persis TIDAK bisa dipakai dua kali (create-only)
const PROOF_ERR = { not_jpeg: "Berkas bukan gambar JPEG yang valid. Pilih ulang gambar bukti transfer.", truncated: "Berkas gambar rusak atau terpotong.", corrupt: "Berkas gambar rusak.", too_big: `Ukuran gambar terlalu besar (maksimal ${PAY.proofMaxBytes / 1024} KB setelah dikompres).`, too_small: "Berkas terlalu kecil untuk berupa bukti transfer.", small_dim: `Gambar terlalu kecil (sisi terpendek minimal ${PAY.edgeMin} px).`, big_dim: "Dimensi gambar terlalu besar.", unsupported: "Jenis JPEG ini tidak didukung." };

/* ===================== pengiriman (resi diisi admin HANYA bila datanya benar-benar ada) ===================== */
function cleanTracking(b) {
  const courier = R.one(b.courier, PAY.courier[0], PAY.courier[1], "Kurir / metode pengiriman", "courier");
  let no = b.trackingNo === undefined || b.trackingNo === null || b.trackingNo === "" ? "" : R.one(b.trackingNo, PAY.resi[0], PAY.resi[1], "Nomor resi", "trackingNo");
  if (no && !/^[A-Za-z0-9._\/-]+$/.test(no)) throw bad("Nomor resi hanya boleh huruf, angka, titik, garis miring, strip.", "trackingNo");
  return { courier, trackingNo: no };
}

/* ===================== tampilan keluar ===================== */
const ms = R.ms;
const itemView = i => ({ pid: i.pid, vid: i.vid || null, name: i.name, variantLabel: i.variantLabel || "", fulfillment: i.fulfillment, grantRole: i.grantRole || "", unitIdr: i.unitIdr, qty: i.qty, lineIdr: i.lineIdr, image: R.imageOk(i.image) ? i.image : "" });
const count = d => (Array.isArray(d.items) ? d.items : []).reduce((a, i) => a + (Number.isInteger(i.qty) ? i.qty : 0), 0);
const historyView = (h, admin) => (Array.isArray(h) ? h : []).map(x => { const o = { at: ms(x.at), to: x.to, label: STATUS[x.to] || x.to, by: x.by === "admin" || x.by === "system" ? x.by : "buyer" }; if (x.note) o.note = String(x.note).slice(0, 200); if (admin && x.uid) o.uid = x.uid; return o; });
const isOpen = d => OPEN.includes(d.status);
function trackingView(d) { const t = d.tracking && typeof d.tracking === "object" ? d.tracking : null; return t ? { courier: t.courier || "", trackingNo: t.trackingNo || "", at: ms(t.at) } : null; }

// Pemilik (admin=false) tidak pernah melihat uid admin, catatan internal, atau alasan pemeriksaan. Admin melihat semuanya (kecuali isi gambar bukti: lewat aksi khusus).
function orderView(d, id, admin, now) {
  const st = d.status, p = d.payment && typeof d.payment === "object" ? d.payment : { status: "none", n: 0 }, expiresAt = ms(d.expiresAt) || null;
  const o = { id, no: d.no, status: st, statusLabel: STATUS[st] || st, items: (Array.isArray(d.items) ? d.items : []).map(itemView), subtotalIdr: d.subtotalIdr, shippingIdr: Number.isInteger(d.shippingIdr) ? d.shippingIdr : null, totalIdr: d.totalIdr,
    needsShipping: d.needsShipping === true, ship: d.ship && typeof d.ship === "object" ? { name: d.ship.name, phone: d.ship.phone, address: d.ship.address, city: d.ship.city, postal: d.ship.postal || "" } : null,
    shipOpt: d.shipOpt && typeof d.shipOpt === "object" ? { id: d.shipOpt.id, label: d.shipOpt.label, feeIdr: d.shipOpt.feeIdr } : null, note: d.note || "",
    createdAt: ms(d.createdAt), updatedAt: ms(d.updatedAt), expiresAt, overdue: isOpen(d) && !!expiresAt && typeof now === "number" && now > expiresAt,
    cancel: d.cancel && typeof d.cancel === "object" ? { by: d.cancel.by, at: ms(d.cancel.at), reason: d.cancel.reason || "" } : null,
    payment: { status: p.status || "none", label: PAYLBL[p.status || "none"] || p.status, n: Number.isInteger(p.n) ? p.n : 0, proofId: p.proofId || null, submittedAt: ms(p.submittedAt) || null, decidedAt: ms(p.decidedAt) || null, reason: p.status === "rejected" ? (p.reason || "") : "", late: p.late === true },
    tracking: trackingView(d), history: historyView(d.history, admin), pv: d.pv === true,
    canCancel: isOpen(d), canUpload: (isOpen(d) || st === "expired") && (!Number.isInteger(p.n) || p.n < PAY.maxProofs) && !isLegacy(d), legacy: isLegacy(d),
    underReview: d.reviewFlag === true || (CLOSED.includes(st) && (p.status === "pending" || p.status === "approved")) };
  if (["pending_payment", "rejected", "awaiting_verification"].includes(st) || admin) o.payTo = d.payTo && typeof d.payTo === "object" ? { bank: d.payTo.bank, number: d.payTo.number, name: d.payTo.name, branch: d.payTo.branch || "", note: d.payTo.note || "" } : null;
  if (admin) {
    o.uid = d.uid; o.buyer = d.buyer || ""; o.actions = adminActions(d); o.reviewFlag = d.reviewFlag === true;
    o.review = d.review && typeof d.review === "object" ? { reason: d.review.reason || "", at: ms(d.review.at), resolved: d.review.resolved && typeof d.review.resolved === "object" ? { at: ms(d.review.resolved.at), note: d.review.resolved.note || "", by: d.review.resolved.by || "" } : null } : null;
    o.proofs = (Array.isArray(d.pay) ? d.pay : []).map(x => ({ id: x.id, at: ms(x.at), status: x.status, late: x.late === true, decidedAt: ms(x.decidedAt) || null, reason: x.reason || "", receivedIdr: Number.isInteger(x.receivedIdr) ? x.receivedIdr : null }));
    o.payment.receivedIdr = Number.isInteger(p.receivedIdr) ? p.receivedIdr : null;
  }
  return o;
}
function orderSummary(d, id, admin, now) {
  const it = Array.isArray(d.items) ? d.items : [], f = it[0] || {}, expiresAt = ms(d.expiresAt) || null;
  const o = { id, no: d.no, status: d.status, statusLabel: STATUS[d.status] || d.status, totalIdr: d.totalIdr, qty: count(d), lines: it.length, first: f.name || "", image: R.imageOk(f.image) ? f.image : "", needsShipping: d.needsShipping === true, createdAt: ms(d.createdAt), pv: d.pv === true,
    expiresAt: isOpen(d) ? expiresAt : null, overdue: isOpen(d) && !!expiresAt && typeof now === "number" && now > expiresAt, payStatus: pstat(d) };
  if (admin) { o.uid = d.uid; o.buyer = d.buyer || ""; o.reviewFlag = d.reviewFlag === true; }
  return o;
}

/* ===================== entitlement (hak akses produk digital/Academy/membership) ===================== */
// Dibuat SERVER saat admin menyetujui pembayaran. Status awal "pending" (menunggu pemenuhan oleh admin). TIDAK ada file/tautan akses di sini:
// hosting file digital belum diputuskan pemilik (konfigurasi kosong). `access` selalu tertutup sampai tahap pemenuhan dibangun & disetujui.
const ENT_STATUS = { pending: "Menunggu pemenuhan admin", active: "Aktif", revoked: "Dicabut" };
const entKind = (it) => it.fulfillment === "membership" ? "membership" : it.category === "academy" ? "academy" : it.fulfillment === "service" ? "service" : "digital";
const needsEnt = it => it && it.fulfillment !== "physical";
const entIdOf = (oid, idx) => oid + "_" + idx;
function entitlementDocs(o, oid, now) {
  const out = [];
  (o.items || []).forEach((it, idx) => { if (!needsEnt(it)) return; out.push([entIdOf(oid, idx), { oid, uid: o.uid, idx, pid: it.pid, vid: it.vid || null, name: it.name, variantLabel: it.variantLabel || "", kind: entKind(it), qty: it.qty, status: "pending", createdAt: now, activatedAt: null, activatedBy: null, note: "", revokedAt: null, revokedReason: "", access: null }]); });
  return out;
}
const entIdsOf = (o, oid) => (o.items || []).map((it, idx) => needsEnt(it) ? entIdOf(oid, idx) : null).filter(Boolean);
const entView = (e, id, admin) => { const o = { id, oid: e.oid, pid: e.pid, name: e.name, variantLabel: e.variantLabel || "", kind: e.kind, qty: e.qty, status: e.status, statusLabel: ENT_STATUS[e.status] || e.status, createdAt: ms(e.createdAt), activatedAt: ms(e.activatedAt) || null, note: e.status === "active" ? e.note || "" : "", access: { available: false, reason: "file_hosting_not_configured" } }; if (admin) { o.uid = e.uid; o.revokedAt = ms(e.revokedAt) || null; o.revokedReason = e.revokedReason || ""; } return o; };

module.exports = { PAY, H, STATUS, STATUS_KEYS, PAYLBL, MOVES, OPEN, HOLD, PAID, CLOSED, canMove, needMove, adminActions, reasonOf, cleanPayCfg, payReady, payHours, maskNo, isLegacy, payToOf, payCfgView,
  cleanShipOpts, assignShipIds, shipOpts, shipPub, shipCfgView, SID_RE, decodeB64, inspectJpeg, proofIdOf, PROOF_ERR, cleanTracking, orderView, orderSummary, ENT_STATUS, entitlementDocs, entIdsOf, entView, needsEnt, pstat, isOpen };
