// MSFX STORE 2.0 (Stage 4) — akses Firestore untuk pembayaran transfer manual BCA, bukti transfer, verifikasi admin, status pesanan, kedaluwarsa, ongkir, dan entitlement.
// Hanya backend (service account lewat fsx.js, pola transaksi SAMA dengan Stage 3). Firestore Rules TIDAK berubah: semua koleksi di bawah tanpa `match` -> ditolak untuk klien.
//   storeOrders/{oid}          (Stage 3) + Stage 4: expiresAt/dueAt (ms, waktu SERVER), payTo (snapshot rekening), shipOpt, payment{status,n,proofId,...}, pay[] (riwayat bukti, TANPA gambar),
//                              history[] (log status), tracking, stockRestored, reviewFlag/review (tanda pemeriksaan admin). Waktu baru disimpan sebagai bilangan bulat ms (bukan timestamp).
//   storeProofs/{pid}          metadata bukti transfer (kecil). pid = 32 hex pertama SHA-256 isi gambar -> dokumen create-only = penjaga bukti duplikat. TIDAK PERNAH dihapus.
//   storeProofData/{pid}       isi gambar JPEG (base64, ≤ ~600 KB) — dipisah agar transaksi verifikasi tidak membaca/menulis gambar. Bukan di Firebase Storage (Rules Storage tidak dibutuhkan).
//   storeEntitlements/{oid_n}  hak akses produk digital/Academy/membership. Dibuat server saat pembayaran DISETUJUI admin; status awal "pending"; tidak ada file/tautan akses.
//   storeMeta/payment          pengaturan rekening BCA + jam batas bayar (hanya FOUNDER yang menulis). storeMeta/shipping  opsi ongkir datar (admin). storeMeta/sweep  jejak proses kedaluwarsa.
"use strict";
const X = require("./fsx.js"), { StErr, db } = require("./st-core.js"), R = require("./st-rules.js"), PY = require("./st-pay.js"), S = require("./st-store.js");
const { ORD, COL, META, PAYCFG, SHIPCFG, auditW, asDate, cloneDoc, stockWrites, applyStock } = S;
const PRF = "storeProofs", PRD = "storeProofData", ENT = "storeEntitlements", SWEEP = "storeMeta/sweep";
const SYS = { uid: "system", role: "SYSTEM" };

/* ---------- kenaikan role dari pembelian membership ----------
   DIJALANKAN HANYA saat admin menyetujui pembayaran, di dalam transaksi yang
   sama dengan perubahan status pesanan. Tiga pagar yang tidak bisa dilewati:
     1. Hanya NAIK. Role yang sudah lebih tinggi tidak pernah diturunkan oleh
        pembelian paket yang lebih murah.
     2. Tidak pernah menyentuh role STAF (MODERATOR ke atas). Membeli tidak
        boleh jadi jalan memperoleh hak moderasi atau admin.
     3. Sumbernya pesanan, bukan permintaan klien: `grantRole` sudah dibekukan
        di item pesanan saat checkout, dari dokumen produk.
   Hasilnya dicatat di pesanan (`roleGrant`) sehingga idempoten: persetujuan
   ulang atas pesanan yang sama tidak mengulang apa pun. */
const ROLE_ORDER = ["PUBLIC", "MEMBER", "PREMIUM", "PRIVATE", "VIP", "PRIORITY"];
const STAFF_ROLES = ["MODERATOR", "ANALYST", "ADMIN", "FOUNDER"];
const roleRank = r => ROLE_ORDER.indexOf(String(r || "").toUpperCase());
// Role tertinggi yang dijanjikan pesanan ini.
function targetRole(o) {
  let best = "", bestRank = -1;
  (o.items || []).forEach(it => {
    const g = String((it && it.grantRole) || "").toUpperCase();
    if (!R.GRANT_ROLES.includes(g)) return;
    const k = roleRank(g); if (k > bestRank) { bestRank = k; best = g; }
  });
  return best;
}

/* ---------- pembantu ---------- */
// Dokumen pesanan baru dari yang lama: naik versi, tulis ulang createdAt/updatedAt sebagai timestamp (fsx.obj mengembalikan ms), tambah baris riwayat. undefined = field dihapus.
function nextDoc(o, patch, now, h) {
  const d = new Date(now), doc = Object.assign({}, o, patch, { v: (o.v || 1) + 1, createdAt: asDate(o.createdAt, d), updatedAt: d });
  doc.history = (Array.isArray(o.history) ? o.history : []).concat(h ? [Object.assign({ at: now }, h)] : []).slice(-PY.PAY.history);
  return doc;
}
const getRaw = path => db(() => X.get(path));
// Satu query dengan filter (EQUAL / LESS_THAN_OR_EQUAL) dan urutan opsional pada field yang sama; hanya indeks field tunggal (otomatis) yang dibutuhkan.
async function queryRaw(col, f, orderField, limit) {
  const sq = { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: f.field }, op: f.op, value: f.value } }, limit };
  if (orderField) sq.orderBy = [{ field: { fieldPath: orderField }, direction: "ASCENDING" }];
  const r = await X.fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: sq }) });
  const j = await r.json().catch(() => null); if (!r.ok || !Array.isArray(j)) throw new Error("query " + r.status);
  return j.filter(x => x.document).map(x => ({ id: x.document.name.split("/").pop(), ...X.obj(x.document) }));
}
const wUnset = (path, fields) => ({ update: { name: `${X.ROOT}/${path}`, fields: {} }, updateMask: { fieldPaths: fields }, currentDocument: { exists: true } });   // hapus field tertentu saja (REST: field ada di mask, tidak ada di update)
const sysAudit = (action, ref, detail, now) => auditW(SYS, action, ref, detail, now);

/* ===================== pengaturan (rekening BCA, ongkir) ===================== */
let cfgC = null;
const clearCfg = () => { cfgC = null; };
async function cfgs(now, fresh) {                         // cache per instance 15 dtk (hanya untuk tampilan/kuotasi; keputusan akhir selalu dari baca segar dalam transaksi)
  if (!fresh && cfgC && cfgC.t + 15e3 > now) return cfgC;
  const m = await db(() => X.getMany([PAYCFG, SHIPCFG])); cfgC = { t: now, pay: m[PAYCFG] || null, ship: m[SHIPCFG] || null }; return cfgC;
}
const getSweep = () => getRaw(SWEEP);

async function savePayCfg(p) {      // p: { u, expectV, cfg (hasil PY.cleanPayCfg), now }
  const { u, now } = p, d = new Date(now);
  if (u.role !== "FOUNDER") throw new StErr(403, "founder_only", "Rekening pembayaran hanya bisa diubah oleh FOUNDER.");
  const out = await db(() => X.tx(async (get, writes) => {
    const cur = await get(PAYCFG), v = cur && Number.isInteger(cur.v) ? cur.v : 0;
    if (p.expectV !== v) throw new StErr(409, "conflict", "Pengaturan sudah diubah di tempat lain. Muat ulang lalu ulangi.");
    const doc = Object.assign({}, p.cfg, { v: v + 1, updatedAt: d, updatedBy: u.uid });
    writes.push(X.wSet(PAYCFG, doc), auditW(u, "store.cfg.pay", "payment", `${PY.PAY.bank} ${PY.maskNo(doc.number)} | ${doc.name} | batas ${doc.deadlineHours} jam | v${doc.v}`, now));
    return doc;
  }));
  clearCfg(); return out;
}
async function saveShipCfg(p) {     // p: { u, expectV, options (hasil PY.cleanShipOpts), now }
  const { u, now } = p, d = new Date(now);
  const out = await db(() => X.tx(async (get, writes) => {
    const cur = await get(SHIPCFG), v = cur && Number.isInteger(cur.v) ? cur.v : 0;
    if (p.expectV !== v) throw new StErr(409, "conflict", "Pengaturan sudah diubah di tempat lain. Muat ulang lalu ulangi.");
    const ids = PY.assignShipIds(p.options, cur), doc = { options: ids.options, sseq: ids.sseq, v: v + 1, updatedAt: d, updatedBy: u.uid };
    writes.push(X.wSet(SHIPCFG, doc), auditW(u, "store.cfg.ship", "shipping", `${doc.options.length} opsi (${doc.options.filter(o => o.active).length} aktif) | v${doc.v}`, now));
    return doc;
  }));
  clearCfg(); return out;
}

/* ===================== tutup pesanan: batal (pembeli/admin) & kedaluwarsa (sistem) ===================== */
// Stok dikembalikan di TRANSAKSI YANG SAMA dengan perubahan status, dan hanya sekali (stockRestored). Pembayaran/bukti TIDAK PERNAH dihapus: bila ada uang yang mungkin sudah masuk,
// pesanan ditandai reviewFlag untuk pemeriksaan admin. p: { id, to: "cancelled"|"expired", by: "user"|"admin"|"system", uid? (pemilik), actor? (admin), reason, now }
async function closeOrder(p) {
  const { id, to, by, now } = p, actor = by === "user" ? "buyer" : by, d = new Date(now), op = `${ORD}/${id}`;
  return db(() => X.tx(async (get, writes) => {
    const o = await get(op);
    if (!o || (p.uid && o.uid !== p.uid)) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    if (o.status === to) return { dup: true, doc: o, id, changed: false };
    if (typeof p.guard === "function" && !p.guard(o)) return { skipped: true, doc: o, id, changed: false };   // v47.1: prasyarat dari pemanggil, diperiksa DI DALAM transaksi (alat migrasi: hanya pesanan warisan tanpa uang)
    if (by === "system") {   // periksa ulang konflik: hanya yang MASIH terbuka, benar-benar lewat tenggat (waktu server), dan tanpa bukti yang menunggu verifikasi
      if (!PY.OPEN.includes(o.status) || !(typeof o.dueAt === "number" && o.dueAt <= now) || PY.pstat(o) === "pending") {
        // v47.1: tenggat BASI pada pesanan yang sudah tidak terbuka (mis. dibatalkan oleh kode v46 setelah rollback, yang tidak membersihkan dueAt) dibuang agar tidak memenuhi daftar kandidat sapuan selamanya.
        if (!PY.OPEN.includes(o.status) && o.dueAt !== undefined && o.dueAt !== null) writes.push(wUnset(op, ["dueAt"]));
        return { skipped: true, doc: o, id, changed: false };
      }
    } else if (!PY.canMove(o, to, actor)) {
      throw new StErr(409, "not_cancellable", actor === "buyer" && o.status === "awaiting_verification" ? "Bukti pembayaran sudah dikirim dan sedang diverifikasi admin. Hubungi admin bila ingin membatalkan."
        : actor === "buyer" && PY.PAID.includes(o.status) ? "Pesanan sudah dibayar. Hubungi admin bila ada masalah." : "Pesanan ini tidak bisa dibatalkan.");
    }
    const ps = PY.pstat(o), money = ps === "pending" || ps === "approved";
    let reason = String(p.reason || "").slice(0, 200);
    if (actor === "admin" && money && !p.reason) throw new StErr(400, "bad_input", "Alasan wajib diisi karena pesanan ini sudah ada pembayaran/bukti.", "reason");
    const held = (o.items || []).filter(i => i.held === true && o.stockRestored !== true), pids = [...new Set(held.map(i => i.pid))], entIds = ps === "approved" ? PY.entIdsOf(o, id) : [];
    const r = await get([META, ...pids.map(x => `${COL}/${x}`), ...entIds.map(x => `${ENT}/${x}`)]), meta = r[META] || { rev: 0, n: 0 };
    const orig = new Map(pids.map(x => [x, r[`${COL}/${x}`] || null])), work = new Map();
    for (const it of held) { const cur = orig.get(it.pid); if (!cur) continue; let w = work.get(it.pid); if (!w) { w = cloneDoc(cur); work.set(it.pid, w); } applyStock(w, it.vid, it.qty, +1); }
    const changed = new Map([...work].filter(([pid, w]) => JSON.stringify(w) !== JSON.stringify(orig.get(pid))));
    const patch = { status: to, cancel: { by: by === "user" ? "user" : by, at: now, reason }, dueAt: undefined, stockRestored: true };
    if (money) { patch.reviewFlag = true; patch.review = { reason: ps === "approved" ? "cancelled_after_payment" : by === "system" ? "expired_with_proof" : "cancelled_with_proof", at: now }; }
    const doc = nextDoc(o, patch, now, { to, by: actor, uid: actor === "admin" ? p.actor.uid : undefined, note: reason || undefined });
    writes.push(X.wSet(op, doc));
    for (const eid of entIds) { const e = r[`${ENT}/${eid}`]; if (e && e.status !== "revoked") writes.push(X.wPatch(`${ENT}/${eid}`, { status: "revoked", revokedAt: now, revokedReason: reason || "Pesanan ditutup" })); }
    const bump = stockWrites(changed, orig, meta, d, writes);
    if (by === "admin") writes.push(auditW(p.actor, "store.order.cancel", id, `${o.no} | ${o.status}->cancelled | ${reason || "-"}${money ? " | TANDA PERIKSA" : ""}`, now));
    if (by === "system") writes.push(sysAudit("store.order.expire", id, `${o.no} | ${o.status}->expired | stok dikembalikan`, now));
    return { dup: false, doc, id, changed: bump };
  }));
}

/* ===================== bukti transfer ===================== */
// p: { u, id, buf (Buffer JPEG tervalidasi), info {w,h}, now }. Bukti tidak pernah dihapus. Bukti identik: pesanan sama -> idempoten; pesanan lain -> proof_duplicate.
async function submitProof(p) {
  const { u, id, buf, info, now } = p, pid = PY.proofIdOf(buf), op = `${ORD}/${id}`, pp = `${PRF}/${pid}`, pd = `${PRD}/${pid}`;
  return db(() => X.tx(async (get, writes) => {
    const r = await get([op, pp]), o = r[op], ex = r[pp];
    if (!o || o.uid !== u.uid) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    if (ex) {
      if (ex.oid !== id) throw new StErr(409, "proof_duplicate", "Gambar bukti ini sudah pernah dipakai pada pesanan lain. Unggah bukti transfer yang sesuai untuk pesanan ini.");
      if (ex.status === "rejected") throw new StErr(409, "proof_rejected_same", "Bukti ini sudah ditolak admin. Unggah bukti transfer yang baru dan benar.");
      return { dup: true, doc: o, id, changed: false };
    }
    if (PY.isLegacy(o)) throw new StErr(409, "legacy_order", "Pesanan ini dibuat sebelum sistem pembayaran transfer BCA yang baru dan tidak memiliki rekening tujuan. Batalkan pesanan ini lalu buat pesanan baru.");
    const pay = o.payment && typeof o.payment === "object" ? o.payment : { status: "none", n: 0 }, n = Number.isInteger(pay.n) ? pay.n : 0, late = PY.CLOSED.includes(o.status);
    if (!late && !PY.OPEN.includes(o.status)) throw new StErr(409, "not_payable", o.status === "awaiting_verification" ? "Bukti sebelumnya masih menunggu verifikasi admin." : "Pesanan ini sudah dibayar atau sedang diproses.");
    if (n >= PY.PAY.maxProofs) throw new StErr(409, "too_many_proofs", `Batas ${PY.PAY.maxProofs} kali unggah bukti untuk pesanan ini sudah tercapai. Hubungi admin.`);
    if (late && pay.status === "pending") throw new StErr(409, "not_payable", "Bukti sebelumnya masih diperiksa admin.");
    if (late && pay.status === "approved") throw new StErr(409, "not_payable", "Pembayaran untuk pesanan ini sudah tercatat. Hubungi admin.");
    const meta = { oid: id, uid: u.uid, status: "pending", late, bytes: buf.length, w: info.w, h: info.h, at: now };
    const entry = { id: pid, at: now, status: "pending", late: late || undefined };
    const patch = { payment: { status: "pending", n: n + 1, proofId: pid, submittedAt: now, late: late || undefined }, pay: (Array.isArray(o.pay) ? o.pay : []).concat([entry]) };
    let h;
    if (late) { patch.reviewFlag = true; patch.review = { reason: "late_payment_proof", at: now }; h = { to: o.status, by: "buyer", note: "bukti transfer diterima setelah pesanan ditutup" }; }
    else { patch.status = "awaiting_verification"; patch.dueAt = undefined; h = { to: "awaiting_verification", by: "buyer" }; }
    const doc = nextDoc(o, patch, now, h);
    writes.push(X.wCreate(pp, meta), X.wCreate(pd, { oid: id, data: buf.toString("base64") }), X.wSet(op, doc));
    return { dup: false, doc, id, changed: false, late };
  }));
}
async function readProof(oid, o, proofId) {   // gambar bukti untuk pemilik (bukti terbaru) / admin (bukti mana pun milik pesanan itu)
  const e = (o.pay || []).find(x => x.id === proofId); if (!e) throw new StErr(404, "not_found", "Bukti tidak ditemukan.");
  const m = await db(() => X.getMany([`${PRF}/${proofId}`, `${PRD}/${proofId}`])), meta = m[`${PRF}/${proofId}`], dat = m[`${PRD}/${proofId}`];
  if (!meta || !dat || meta.oid !== oid) throw new StErr(404, "not_found", "Bukti tidak ditemukan.");
  return { meta: { id: proofId, status: meta.status, late: meta.late === true, at: R.ms(meta.at), bytes: meta.bytes, w: meta.w, h: meta.h, decidedAt: R.ms(meta.decidedAt) || null, reason: meta.reason || "", receivedIdr: Number.isInteger(meta.receivedIdr) ? meta.receivedIdr : null }, data: dat.data };
}

/* ===================== keputusan admin atas bukti ===================== */
// Setuju: wajib menyebut jumlah yang DITERIMA di rekening (receivedIdr) dan >= total pesanan. Entitlement digital dibuat di transaksi yang sama.
async function approve(p) {   // p: { u, id, proofId, receivedIdr, now }
  const { u, id, proofId, now } = p, op = `${ORD}/${id}`, pp = `${PRF}/${proofId}`;
  return db(() => X.tx(async (get, writes) => {
    const r = await get([op, pp]), o = r[op], pr = r[pp];
    if (!o) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    if (PY.PAID.includes(o.status) && PY.pstat(o) === "approved" && o.payment.proofId === proofId) return { dup: true, doc: o, id, changed: false };
    PY.needMove(o, "paid", "admin");
    if (!pr || pr.oid !== id || pr.status !== "pending" || !o.payment || o.payment.proofId !== proofId) throw new StErr(409, "proof_changed", "Bukti pada pesanan ini sudah berubah. Muat ulang lalu periksa bukti terbaru.");
    if (p.receivedIdr < o.totalIdr) throw new StErr(409, "amount_short", `Jumlah diterima (${p.receivedIdr}) kurang dari total pesanan (${o.totalIdr}). Tolak bukti dengan alasan, atau hubungi pembeli.`);
    const over = p.receivedIdr > o.totalIdr;
    const pay = (o.pay || []).map(x => x.id === proofId ? Object.assign({}, x, { status: "approved", decidedAt: now, receivedIdr: p.receivedIdr }) : x);
    const patch = { status: "paid", payment: Object.assign({}, o.payment, { status: "approved", decidedAt: now, receivedIdr: p.receivedIdr, reason: undefined }), pay };
    if (over) { patch.reviewFlag = true; patch.review = { reason: "overpaid", at: now }; }
    /* Kenaikan role dihitung SEBELUM dokumen dibuat, supaya catatannya ikut
       masuk ke dokumen yang sama — bukan ditambal belakangan dengan menindih
       writes[0], yang akan diam-diam salah kalau urutan tulis berubah. */
    const want = targetRole(o);
    let grant = null;
    if (want && !o.roleGrant) {
      const pf = await get(`profiles/${o.uid}`);
      const cur = String((pf && pf.role) || "MEMBER").toUpperCase();
      if (!pf) grant = { skipped: "no_profile" };
      else if (STAFF_ROLES.includes(cur)) grant = { skipped: "staff", from: cur };            // jangan pernah mengutak-atik role staf
      else if (roleRank(cur) >= roleRank(want)) grant = { skipped: "not_higher", from: cur };  // sudah setara atau lebih tinggi
      else grant = { from: cur, to: want, at: now, by: u.uid };
      patch.roleGrant = grant;
    }
    const doc = nextDoc(o, patch, now, { to: "paid", by: "admin", uid: u.uid });
    writes.push(X.wSet(op, doc), X.wPatch(pp, { status: "approved", decidedAt: now, decidedBy: u.uid, receivedIdr: p.receivedIdr }));
    if (grant && !grant.skipped) {
      writes.push(X.wPatch(`profiles/${o.uid}`, { role: grant.to }));
      writes.push(auditW(u, "store.role.grant", id, `${o.no} | ${o.uid} | ${grant.from} -> ${grant.to}`, now));
    } else if (grant) {
      writes.push(auditW(u, "store.role.skip", id, `${o.no} | ${o.uid} | ${grant.skipped}${grant.from ? " | " + grant.from : ""}`, now));
    }
    for (const [eid, e] of PY.entitlementDocs(o, id, now)) writes.push(X.wCreate(`${ENT}/${eid}`, e));
    writes.push(auditW(u, "store.pay.approve", id, `${o.no} | total ${o.totalIdr} | diterima ${p.receivedIdr}${over ? " | LEBIH BAYAR" : ""}`, now));

    return { dup: false, doc, id, changed: false, roleGrant: grant };
  }));
}
async function reject(p) {    // p: { u, id, proofId, reason, now }
  const { u, id, proofId, now } = p, op = `${ORD}/${id}`, pp = `${PRF}/${proofId}`;
  return db(() => X.tx(async (get, writes) => {
    const r = await get([op, pp]), o = r[op], pr = r[pp];
    if (!o) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    if (o.status === "rejected" && o.payment && o.payment.proofId === proofId && pr && pr.status === "rejected") return { dup: true, doc: o, id, changed: false };
    PY.needMove(o, "rejected", "admin");
    if (!pr || pr.oid !== id || pr.status !== "pending" || !o.payment || o.payment.proofId !== proofId) throw new StErr(409, "proof_changed", "Bukti pada pesanan ini sudah berubah. Muat ulang lalu periksa bukti terbaru.");
    const exp = Math.max(typeof o.expiresAt === "number" ? o.expiresAt : 0, now + PY.PAY.rejectGraceMs);   // pembeli diberi waktu minimal untuk mengunggah bukti baru
    const pay = (o.pay || []).map(x => x.id === proofId ? Object.assign({}, x, { status: "rejected", decidedAt: now, reason: p.reason }) : x);
    const doc = nextDoc(o, { status: "rejected", expiresAt: exp, dueAt: exp, payment: Object.assign({}, o.payment, { status: "rejected", decidedAt: now, reason: p.reason }), pay }, now, { to: "rejected", by: "admin", uid: u.uid, note: p.reason });
    writes.push(X.wSet(op, doc), X.wPatch(pp, { status: "rejected", decidedAt: now, decidedBy: u.uid, reason: p.reason }), auditW(u, "store.pay.reject", id, `${o.no} | ${p.reason}`, now));
    return { dup: false, doc, id, changed: false };
  }));
}

/* ===================== status lanjutan (Diproses / Dikirim / Selesai) ===================== */
async function advance(p) {   // p: { u, id, to, tracking? ({courier, trackingNo}), note?, now }
  const { u, id, to, now } = p, op = `${ORD}/${id}`;
  return db(() => X.tx(async (get, writes) => {
    const o = await get(op); if (!o) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    if (o.status === to) return { dup: true, doc: o, id, changed: false };
    PY.needMove(o, to, "admin");
    const patch = { status: to };
    if (to === "shipped") patch.tracking = { courier: p.tracking.courier, trackingNo: p.tracking.trackingNo, at: now, by: u.uid };
    const doc = nextDoc(o, patch, now, { to, by: "admin", uid: u.uid, note: p.note || undefined });
    writes.push(X.wSet(op, doc), auditW(u, "store.order.advance", id, `${o.no} | ${o.status}->${to}${to === "shipped" ? " | " + p.tracking.courier + (p.tracking.trackingNo ? " | resi " + p.tracking.trackingNo : " | tanpa resi") : ""}`, now));
    return { dup: false, doc, id, changed: false };
  }));
}

/* ===================== buka kembali (pesanan ditutup tetapi ada bukti terlambat) & tutup pemeriksaan ===================== */
async function reopen(p) {    // p: { u, id, note, now } — menahan stok lagi bila cukup; bila tidak -> 409 stock_short (pesanan tetap ditutup)
  const { u, id, now } = p, d = new Date(now), op = `${ORD}/${id}`;
  return db(() => X.tx(async (get, writes) => {
    const o = await get(op); if (!o) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    PY.needMove(o, "awaiting_verification", "admin");
    const pids = [...new Set((o.items || []).map(i => i.pid))], r = await get([META, ...pids.map(x => `${COL}/${x}`)]), meta = r[META] || { rev: 0, n: 0 };
    const orig = new Map(pids.map(x => [x, r[`${COL}/${x}`] || null])), work = new Map(), short = [];
    const items = (o.items || []).map(it => {
      const cur = orig.get(it.pid); if (!cur) { short.push(it.name); return it; }
      let w = work.get(it.pid); if (!w) { w = cloneDoc(cur); work.set(it.pid, w); }
      const vs = R.variantsOf(w), v = it.vid ? vs.find(x => x.id === it.vid) : null, stock = it.vid ? (v ? v.stock : undefined) : w.stock;
      if (it.vid && !v) { short.push(it.name); return it; }
      if (Number.isInteger(stock) && stock < it.qty) { short.push(it.name); return it; }
      return Object.assign({}, it, { held: applyStock(w, it.vid, it.qty, -1) });
    });
    if (short.length) throw new StErr(409, "stock_short", `Stok tidak cukup untuk membuka kembali pesanan: ${[...new Set(short)].join(", ")}. Tangani di luar aplikasi (mis. pengembalian dana).`);
    const changed = new Map([...work].filter(([pid, w]) => JSON.stringify(w) !== JSON.stringify(orig.get(pid))));
    const review = Object.assign({}, o.review, { resolved: { at: now, note: "Pesanan dibuka kembali: " + (p.note || ""), by: u.uid } });
    const doc = nextDoc(o, { status: "awaiting_verification", items, cancel: null, stockRestored: false, reviewFlag: undefined, review, dueAt: undefined }, now, { to: "awaiting_verification", by: "admin", uid: u.uid, note: "dibuka kembali: " + (p.note || "") });
    writes.push(X.wSet(op, doc), auditW(u, "store.order.reopen", id, `${o.no} | ${o.status}->awaiting_verification | ${p.note || "-"}`, now));
    const bump = stockWrites(changed, orig, meta, d, writes);
    return { dup: false, doc, id, changed: bump };
  }));
}
async function resolveReview(p) {   // p: { u, id, note, now } — tutup tanda pemeriksaan. Bukti terlambat yang masih menunggu ditandai "dismissed" (TIDAK dihapus).
  const { u, id, now } = p, op = `${ORD}/${id}`;
  return db(() => X.tx(async (get, writes) => {
    const o = await get(op); if (!o) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    if (o.reviewFlag !== true) return { dup: true, doc: o, id, changed: false };
    const dismiss = PY.CLOSED.includes(o.status) && PY.pstat(o) === "pending", proofId = o.payment && o.payment.proofId;
    const patch = { reviewFlag: undefined, review: Object.assign({}, o.review, { resolved: { at: now, note: p.note, by: u.uid } }) };
    if (dismiss) { patch.payment = Object.assign({}, o.payment, { status: "dismissed", decidedAt: now }); patch.pay = (o.pay || []).map(x => x.id === proofId ? Object.assign({}, x, { status: "dismissed", decidedAt: now, reason: p.note }) : x); }
    const doc = nextDoc(o, patch, now, { to: o.status, by: "admin", uid: u.uid, note: "pemeriksaan selesai: " + p.note });
    writes.push(X.wSet(op, doc), auditW(u, "store.review.resolve", id, `${o.no} | ${o.review && o.review.reason || "-"} | ${p.note}`, now));
    if (dismiss && proofId) writes.push(X.wPatch(`${PRF}/${proofId}`, { status: "dismissed", decidedAt: now, decidedBy: u.uid, reason: p.note }));
    return { dup: false, doc, id, changed: false };
  }));
}

/* ===================== entitlement ===================== */
const listMyEnts = uid => db(() => X.query(ENT, "uid", uid, null, 50));
const listOrderEnts = (o, oid) => db(async () => { const ids = PY.entIdsOf(o, oid); if (!ids.length) return []; const m = await X.getMany(ids.map(i => `${ENT}/${i}`)); return ids.filter(i => m[`${ENT}/${i}`]).map(i => ({ id: i, ...m[`${ENT}/${i}`] })); });
// Penjaga untuk tahap akses file nanti: HANYA membaca entitlement di server (bukan status dari klien). Aktif = disetujui admin + pesanan terbayar + belum dicabut.
async function hasEntitlement(uid, pid) { const l = await listMyEnts(uid); return l.some(e => e.pid === pid && e.status === "active"); }
async function grantEnt(p) {  // p: { u, id (eid), note, now }
  const { u, id, now } = p, ep = `${ENT}/${id}`;
  return db(() => X.tx(async (get, writes) => {
    const e = await get(ep); if (!e) throw new StErr(404, "not_found", "Hak akses tidak ditemukan.");
    const o = await get(`${ORD}/${e.oid}`);
    if (e.status === "active") return { dup: true, ent: e, id };
    if (e.status !== "pending") throw new StErr(409, "bad_transition", "Hak akses ini sudah dicabut dan tidak bisa diaktifkan lagi. Buat pesanan baru.");
    if (!o || !PY.PAID.includes(o.status) || PY.pstat(o) !== "approved") throw new StErr(409, "not_paid", "Hak akses hanya bisa diaktifkan setelah pembayaran diverifikasi.");
    writes.push(X.wPatch(ep, { status: "active", activatedAt: now, activatedBy: u.uid, note: p.note || "" }), auditW(u, "store.ent.grant", id, `${o.no} | ${e.name}${p.note ? " | " + p.note : ""}`, now));
    return { dup: false, ent: Object.assign({}, e, { status: "active", activatedAt: now, note: p.note || "" }), id };
  }));
}
async function revokeEnt(p) { // p: { u, id, reason, now }
  const { u, id, now } = p, ep = `${ENT}/${id}`;
  return db(() => X.tx(async (get, writes) => {
    const e = await get(ep); if (!e) throw new StErr(404, "not_found", "Hak akses tidak ditemukan.");
    if (e.status === "revoked") return { dup: true, ent: e, id };
    writes.push(X.wPatch(ep, { status: "revoked", revokedAt: now, revokedReason: p.reason }), auditW(u, "store.ent.revoke", id, `${e.oid} | ${e.name} | ${p.reason}`, now));
    return { dup: false, ent: Object.assign({}, e, { status: "revoked", revokedAt: now, revokedReason: p.reason }), id };
  }));
}

/* ===================== daftar admin ===================== */
async function listAdminOrders(filter, limit) {
  if (filter === "awaiting_verification") return db(() => X.query(ORD, "status", "awaiting_verification", null, limit));
  if (filter === "review") return db(() => queryRaw(ORD, { field: "reviewFlag", op: "EQUAL", value: { booleanValue: true } }, null, limit));
  return S.listAllOrders(limit);
}

/* ===================== proses kedaluwarsa tepercaya ===================== */
// Dipanggil (1) fungsi terjadwal store-expire (netlify.toml, tiap 15 menit), (2) secara oportunistik saat pesanan dibuat / admin membuka daftar (dibatasi 1x/menit per instance).
// Setiap pesanan diproses di transaksinya SENDIRI (periksa ulang konflik) -> satu kegagalan tidak menghentikan yang lain; pemanggilan ganda aman (idempoten).
async function sweep(o) {     // o: { now, limit, by: "sched"|"lazy", budgetMs? } — budgetMs: batas waktu dinding (v47.1); selalu memproses MINIMAL satu kandidat (tidak ada kelaparan), sisanya dilanjutkan sapuan berikutnya
  const now = o.now, limit = Math.min(o.limit || 25, PY.PAY.sweepLimit);
  const cands = await db(() => queryRaw(ORD, { field: "dueAt", op: "LESS_THAN_OR_EQUAL", value: { integerValue: String(now) } }, "dueAt", limit));
  const res = { scanned: cands.length, expired: 0, skipped: 0, errors: 0, changed: false }, t0 = Date.now(), budget = Number.isFinite(o.budgetMs) ? o.budgetMs : null;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i]; if (budget !== null && i > 0 && Date.now() - t0 > budget) { res.partial = true; res.left = cands.length - i; break; }
    try { const r = await closeOrder({ id: c.id, to: "expired", by: "system", reason: "Batas waktu pembayaran terlewati", now }); if (r.skipped) res.skipped++; else if (!r.dup) { res.expired++; res.changed = res.changed || r.changed; } }
    catch (e) { res.errors++; console.error("[store] sweep", c.id, String(e && e.message).slice(0, 80)); }
  }
  if (o.by === "sched") { try { await db(() => X.commit([X.wSet(SWEEP, { at: now, expired: res.expired, scanned: res.scanned, skipped: res.skipped, errors: res.errors })])); } catch {} }
  return res;
}
let lastSoft = 0;
async function sweepSoft(now) { if (now - lastSoft < 60e3) return { throttled: true, changed: false }; lastSoft = now; try { return await sweep({ now, limit: 10, by: "lazy", budgetMs: 1500 }); } catch { return { failed: true, changed: false }; } }
const resetSoft = () => { lastSoft = 0; clearCfg(); };

module.exports = { PRF, PRD, ENT, SWEEP, cfgs, clearCfg, getSweep, savePayCfg, saveShipCfg, closeOrder, submitProof, readProof, approve, reject, advance, reopen, resolveReview, listMyEnts, listOrderEnts, hasEntitlement, grantEnt, revokeEnt, listAdminOrders, sweep, sweepSoft, resetSoft, queryRaw };
