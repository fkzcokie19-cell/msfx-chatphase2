// MSFX STORE 2.0 (Stage 2–4) — akses Firestore khusus Store (hanya backend; service account). Pola transaksi fsx.js (sama dengan game/recruit).
// Koleksi BARU (tidak menyentuh koleksi lama; Firestore Rules TIDAK berubah — path tanpa `match` otomatis ditolak untuk klien, hanya service account yang bisa membaca/menulis):
//   storeCatalog/{pid}   produk uang (digital, merch, academy, membership, bundle). TERPISAH dari storeProducts (hadiah poin) agar tab Store lama & points.js tidak tersentuh.
//   storeMeta/catalog    {rev, n, updatedAt}: nomor revisi katalog + jumlah dokumen. Naik di TRANSAKSI YANG SAMA dengan setiap perubahan produk (atomik).
//                        Klien/instance cukup 1 baca ini untuk tahu apakah katalog berubah -> hemat kuota Spark (tanpa listener realtime).
// Dibaca (hanya baca, tidak ditulis): storeProducts (hadiah poin), pointWallets/{uid} (saldo) — untuk tab Rewards.
// Ditulis tambahan: adminAudit/{id} (jejak aksi admin, format SAMA dengan points.js).
// STAGE 3 — koleksi BARU (juga hanya service account; Rules tidak berubah, path tanpa `match` ditolak untuk klien):
//   storeOrders/{oid}   pesanan. ID = "O" + waktu TERBALIK (base36, 9 digit) + acak -> urutan nama menaik = pesanan TERBARU dulu (tanpa indeks komposit Firestore).
//   storeIdem/{iid}     penanda idempotensi pembuatan pesanan (create-only): iid = hash(uid:kunci) -> kirim ulang kunci yang sama TIDAK membuat pesanan/stok ganda.
// STAGE 4 — pesanan kini membawa batas bayar (expiresAt/dueAt, waktu SERVER), snapshot rekening (payTo), opsi ongkir terpilih, dan riwayat status. Koleksi/dokumen baru
// (storeProofs, storeEntitlements, storeMeta/payment, storeMeta/shipping, storeMeta/sweep) dikelola st-pay-store.js; semuanya hanya service account (Rules tidak berubah).
"use strict";
const crypto = require("crypto");
const X = require("./fsx.js"), { StErr, db } = require("./st-core.js"), R = require("./st-rules.js"), PY = require("./st-pay.js");
const COL = "storeCatalog", META = "storeMeta/catalog";

const pidFor = (uid, key) => "P" + crypto.createHash("sha256").update(uid + ":" + key).digest("hex").slice(0, 19);   // ID turunan dari kunci idempotensi -> kirim ulang tidak membuat produk ganda
const auditW = (u, action, ref, detail, now) => { const id = "A" + crypto.randomBytes(10).toString("hex"); return X.wCreate(`adminAudit/${id}`, { id, action, ref: String(ref || "").slice(0, 90), by: u.uid, role: u.role, detail: String(detail || "").slice(0, 400), at: new Date(now) }); };

const asDate = (ms, fb) => typeof ms === "number" && ms > 0 ? new Date(ms) : fb;   // fsx.obj mengembalikan timestamp sebagai angka (ms); tulis ulang sebagai timestamp agar tipe field tidak berubah
const getMeta = () => db(async () => { const m = await X.get(META); return m ? { rev: m.rev || 0, n: m.n || 0 } : { rev: 0, n: 0 }; });

// runQuery tanpa filter (daftar koleksi), batas keras agar biaya baca terukur.
async function listCol(col, limit) {
  const r = await X.fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: col }], limit } }) });
  const j = await r.json().catch(() => null); if (!r.ok || !Array.isArray(j)) throw new Error("query " + r.status);
  return j.filter(x => x.document).map(x => ({ id: x.document.name.split("/").pop(), ...X.obj(x.document) }));
}
const listPublished = () => db(() => X.query(COL, "status", "published", null, R.LIM.maxProducts));
const listAll = () => db(() => listCol(COL, R.LIM.maxProducts));
const getOne = id => db(() => X.get(`${COL}/${id}`));

const listRewards = () => db(() => listCol("storeProducts", 100));
const getWallet = uid => db(async () => { const w = await X.get(`pointWallets/${uid}`); return { available: (w && w.available) || 0, held: (w && w.held) || 0 }; });

/* ---------- simpan produk (buat / ubah): SATU transaksi atomik ---------- */
// p: { u:{uid,role}, key, id?, expectV?, fields (hasil R.clean), now }
// Buat: ID turunan dari (uid, key) -> kirim ulang = {dup:true}. Ubah: wajib expectV (versi yang dilihat admin) -> bentrok = 409, tidak menimpa diam-diam.
async function saveProduct(p) {
  const { u, key, now } = p, create = !p.id, pid = create ? pidFor(u.uid, key) : p.id, path = `${COL}/${pid}`, d = new Date(now);
  const run = () => X.tx(async (get, writes) => {
    const r = await get([path, META]), cur = r[path], meta = r[META] || { rev: 0, n: 0 };
    if (create) {
      if (cur) return { dup: true, doc: cur, id: pid, rev: meta.rev || 0 };
      if ((meta.n || 0) >= R.LIM.maxProducts) throw new StErr(409, "catalog_full", `Katalog penuh (maksimal ${R.LIM.maxProducts} produk). Arsipkan produk lama atau hubungi pengembang.`);
      const vv = R.assignVariantIds(p.fields.variants, null);
      const doc = Object.assign({}, p.fields, { variants: vv.variants, vseq: vv.vseq, status: "draft", v: 1, createdAt: d, createdBy: u.uid, updatedAt: d, updatedBy: u.uid, lastKey: key }), rev = (meta.rev || 0) + 1;
      writes.push(X.wCreate(path, doc), X.wSet(META, { rev, n: (meta.n || 0) + 1, updatedAt: d }), auditW(u, "store.product.create", pid, `${doc.name} | ${doc.category} | harga ${doc.priceIdr == null ? "-" : doc.priceIdr}`, now));
      return { dup: false, doc, id: pid, rev };
    }
    if (!cur) throw new StErr(404, "not_found", "Produk tidak ditemukan.");
    if (cur.lastKey === key) return { dup: true, doc: cur, id: pid, rev: meta.rev || 0 };     // permintaan yang sama sudah berhasil sebelumnya
    if (p.expectV !== cur.v) throw new StErr(409, "conflict", "Produk sudah diubah di tempat lain. Muat ulang lalu ulangi perubahan.");
    const vv = R.assignVariantIds(p.fields.variants, cur);
    const doc = Object.assign({}, cur, p.fields, { variants: vv.variants, vseq: vv.vseq, v: (cur.v || 1) + 1, createdAt: asDate(cur.createdAt, d), updatedAt: d, updatedBy: u.uid, lastKey: key }), rev = (meta.rev || 0) + 1;
    writes.push(X.wSet(path, doc), X.wSet(META, { rev, n: meta.n || 0, updatedAt: d }), auditW(u, "store.product.update", pid, `${doc.name} | harga ${cur.priceIdr == null ? "-" : cur.priceIdr}->${doc.priceIdr == null ? "-" : doc.priceIdr} | v${doc.v}`, now));
    return { dup: false, doc, id: pid, rev };
  });
  return db(async () => { try { return await run(); } catch (e) { if (create && e instanceof X.Err && e.c === 409) return run(); throw e; } });   // 409 = balapan pada ID yang sama: ulang & jatuh ke jalur dup
}

/* ---------- ubah status terbit: SATU transaksi atomik ---------- */
const ACTION_OF = { published: "publish", draft: "unpublish", archived: "archive" };
async function setStatus(p) {
  const { u, id, to, key, now } = p, path = `${COL}/${id}`, d = new Date(now);
  return db(() => X.tx(async (get, writes) => {
    const r = await get([path, META]), cur = r[path], meta = r[META] || { rev: 0, n: 0 };
    if (!cur) throw new StErr(404, "not_found", "Produk tidak ditemukan.");
    if (cur.lastKey === key) return { dup: true, doc: cur, id, rev: meta.rev || 0 };
    if (p.expectV !== cur.v) throw new StErr(409, "conflict", "Produk sudah diubah di tempat lain. Muat ulang lalu ulangi.");
    if (cur.status === to) return { dup: true, doc: cur, id, rev: meta.rev || 0 };
    if (!(R.TRANSITIONS[cur.status] || []).includes(to)) throw new StErr(409, "bad_transition", `Status ${cur.status} tidak bisa langsung menjadi ${to}.`);
    const doc = Object.assign({}, cur, { status: to, v: (cur.v || 1) + 1, createdAt: asDate(cur.createdAt, d), updatedAt: d, updatedBy: u.uid, lastKey: key }), rev = (meta.rev || 0) + 1;
    const act = to === "draft" && cur.status === "archived" ? "restore" : ACTION_OF[to];
    writes.push(X.wSet(path, doc), X.wSet(META, { rev, n: meta.n || 0, updatedAt: d }), auditW(u, "store.product." + act, id, `${doc.name} | ${cur.status}->${to}`, now));
    return { dup: false, doc, id, rev };
  }));
}

/* ===================== STAGE 3: pesanan (stok ditahan secara transaksional; pembayaran/akses digital BELUM ada) ===================== */
const ORD = "storeOrders", IDEM = "storeIdem";
const sha = x => crypto.createHash("sha256").update(x).digest("hex");
const B36 = Math.pow(36, 9);
const newOid = now => "O" + (B36 - 1 - now).toString(36).padStart(9, "0") + crypto.randomBytes(3).toString("hex");   // waktu terbalik -> urutan nama menaik = terbaru dulu
const B32 = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";                                                                      // tanpa I L O 0 1 (mudah salah baca)
function orderNo(now) {
  const w = new Date(now + 7 * 3600e3), p2 = n => String(n).padStart(2, "0"), rb = crypto.randomBytes(5);          // tanggal WIB
  return "MSFX-" + p2(w.getUTCFullYear() % 100) + p2(w.getUTCMonth() + 1) + p2(w.getUTCDate()) + "-" + [...rb].map(b => B32[b % B32.length]).join("");
}
const linesSig = lines => sha(lines.map(l => `${l.pid}|${l.vid || ""}|${l.qty}`).sort().join(";")).slice(0, 24);
const getOrder = id => db(() => X.get(`${ORD}/${id}`));
const listUserOrders = (uid, limit) => db(() => X.query(ORD, "uid", uid, null, limit));     // urutan nama menaik = terbaru dulu
const listAllOrders = limit => db(() => listCol(ORD, limit));
const cloneDoc = d => JSON.parse(JSON.stringify(d));

// Terapkan perubahan stok ke salinan kerja dokumen produk. dir=-1: tahan (pesanan baru); dir=+1: kembalikan (batal). Mengembalikan true bila stok terlacak (bukan "tak terbatas").
function applyStock(doc, vid, qty, dir) {
  if (vid) { const v = (doc.variants || []).find(x => x.id === vid); if (v && Number.isInteger(v.stock)) { v.stock = Math.min(R.LIM.stock, Math.max(0, v.stock + dir * qty)); return true; } return false; }
  if (Number.isInteger(doc.stock)) { doc.stock = Math.min(R.LIM.stock, Math.max(0, doc.stock + dir * qty)); return true; }
  return false;
}
// Tulis dokumen produk yang stoknya berubah (naik versi `v` agar editor admin yang usang dapat 409 — stok tidak pernah tertimpa diam-diam; `updatedAt` TIDAK diubah agar urutan "Terbaru" tidak bergeser).
// Nomor revisi katalog hanya naik bila status HABIS berubah (cache tampilan segar) — bukan pada setiap pesanan.
function stockWrites(work, orig, meta, d, writes) {
  let flips = 0;
  for (const [pid, doc] of work) {
    const o = orig.get(pid); if (!o) continue;
    if (R.soldOut(o) !== R.soldOut(doc)) flips++;
    writes.push(X.wSet(`${COL}/${pid}`, Object.assign(doc, { v: (o.v || 1) + 1, createdAt: asDate(o.createdAt, d), updatedAt: asDate(o.updatedAt, d) })));
  }
  if (flips) writes.push(X.wSet(META, { rev: (meta.rev || 0) + 1, n: meta.n || 0, updatedAt: d }));
  return flips > 0;
}

const PAYCFG = "storeMeta/payment", SHIPCFG = "storeMeta/shipping";
const UNPAID = ["pending_payment", "rejected", "awaiting_verification"];   // pesanan yang belum selesai dibayar/diverifikasi (menahan stok) — dibatasi per pengguna

// p: { u:{uid,role,name}, key, lines (hasil R.cleanLines), expectTotal (subtotal + ongkir yang dilihat pembeli), shipIn, shipOptIn, noteIn, now, open }
// Semua angka (harga, ongkir, total, batas bayar) dihitung di SINI dalam satu transaksi dari dokumen segar; klien hanya mengirim niat.
async function createOrder(p) {
  const { u, key, lines, expectTotal, shipIn, shipOptIn, noteIn, now } = p;
  const iid = "I" + sha(u.uid + ":order:" + key).slice(0, 24), sig = linesSig(lines);
  const replay = async idem => {
    if (idem.uid !== u.uid || idem.sig !== sig) throw new StErr(409, "key_reused", "Kunci permintaan sudah dipakai untuk isi pesanan yang berbeda. Muat ulang halaman lalu ulangi.");
    const o = await getOrder(idem.oid); if (!o) throw new StErr(503, "db_unavailable", "Pesanan sedang diproses. Coba lagi sebentar.");
    return { dup: true, doc: o, id: idem.oid, changed: false };
  };
  const prior = await db(() => X.get(`${IDEM}/${iid}`)); if (prior) return replay(prior);                      // kirim ulang -> pesanan yang sama
  const mine = await listUserOrders(u.uid, 20);
  if (mine.filter(o => UNPAID.includes(o.status)).length >= R.LIM.pending) throw new StErr(409, "too_many_pending", `Anda masih punya ${R.LIM.pending} pesanan yang belum selesai dibayar atau belum diverifikasi. Selesaikan atau batalkan salah satunya dulu.`);
  const oid = newOid(now), no = orderNo(now), d = new Date(now), pids = [...new Set(lines.map(l => l.pid))];
  const out = await db(() => X.tx(async (get, writes) => {
    const ip = `${IDEM}/${iid}`, r = await get([ip, META, PAYCFG, SHIPCFG, ...pids.map(id => `${COL}/${id}`)]);
    if (r[ip]) return { idem: r[ip] };
    const meta = r[META] || { rev: 0, n: 0 }, orig = new Map(pids.map(id => [id, r[`${COL}/${id}`] || null])), q = R.quote(lines, orig), opts = PY.shipOpts(r[SHIPCFG]);
    const qx = Object.assign(q, { shipOptions: opts.map(PY.shipPub), shipReady: !q.ship || opts.length > 0, pay: { ready: PY.payReady(r[PAYCFG]), deadlineHours: PY.payHours(r[PAYCFG]) } });
    if (q.blocking) throw new StErr(409, "cart_invalid", "Ada produk di keranjang yang tidak bisa dibeli saat ini. Periksa keranjang lalu ulangi.", undefined, { quote: qx });
    if (!PY.payReady(r[PAYCFG])) throw new StErr(409, "payment_not_ready", "Pembayaran transfer BCA belum dikonfigurasi admin, jadi pesanan belum bisa dibuat. Coba lagi nanti.", undefined, { quote: qx });
    let fee = null, shipOpt = null;
    if (q.ship) {
      if (!opts.length) throw new StErr(409, "ship_not_ready", "Ongkos kirim belum dikonfigurasi admin, jadi pesanan berisi barang fisik belum bisa dibuat.", undefined, { quote: qx });
      if (typeof shipOptIn !== "string" || !PY.SID_RE.test(shipOptIn)) throw new StErr(400, "bad_input", "Pilih metode pengiriman.", "ship_opt");
      const o = opts.find(x => x.id === shipOptIn); if (!o) throw new StErr(409, "ship_invalid", "Metode pengiriman yang dipilih sudah tidak tersedia. Pilih ulang.", undefined, { quote: qx });
      fee = o.feeIdr; shipOpt = { id: o.id, label: o.label, feeIdr: o.feeIdr };
    }
    const total = q.subtotalIdr + (fee || 0);
    if (total !== expectTotal) throw new StErr(409, "price_changed", "Harga, ongkir, atau total berubah sejak terakhir Anda lihat. Periksa ringkasan terbaru lalu konfirmasi lagi.", undefined, { quote: qx });
    const ship = q.ship ? R.cleanShip(shipIn) : null, note = R.cleanNote(noteIn), work = new Map();
    const items = q.lines.map(l => {
      let w = work.get(l.pid); if (!w) { w = cloneDoc(orig.get(l.pid)); work.set(l.pid, w); }
      const held = applyStock(w, l.vid, l.qty, -1);
      /* grantRole diambil dari DOKUMEN PRODUK (w), bukan dari baris penawaran
         yang asalnya dari permintaan klien. Nilainya dibekukan di pesanan saat
         ini juga, jadi mengubah katalog nanti tidak mengubah hak pesanan yang
         sudah terlanjur dibuat — ke atas maupun ke bawah. */
      const gr = (w && typeof w.grantRole === "string" && R.GRANT_ROLES.includes(w.grantRole) && w.fulfillment === "membership") ? w.grantRole : "";
      return { pid: l.pid, vid: l.vid, name: l.name, variantLabel: l.variantLabel || "", category: l.category, fulfillment: l.fulfillment, grantRole: gr, unitIdr: l.unitIdr, qty: l.qty, lineIdr: l.lineIdr, image: l.image || "", held };
    });
    const changed = new Map([...work].filter(([pid, w]) => JSON.stringify(w) !== JSON.stringify(orig.get(pid)))), exp = now + PY.payHours(r[PAYCFG]) * PY.H;
    const doc = { no, uid: u.uid, buyer: u.name, status: "pending_payment", items, subtotalIdr: q.subtotalIdr, shippingIdr: fee, totalIdr: total, needsShipping: q.ship, ship, shipOpt, note, pv: p.open === false, createdAt: d, updatedAt: d, v: 1, sig, cancel: null,
      expiresAt: exp, dueAt: exp, payTo: PY.payToOf(r[PAYCFG]), payment: { status: "none", n: 0, proofId: null }, pay: [], history: [{ at: now, to: "pending_payment", by: "buyer" }], tracking: null, stockRestored: false };
    writes.push(X.wCreate(`${ORD}/${oid}`, doc), X.wCreate(ip, { oid, uid: u.uid, sig, at: d }));
    const bump = stockWrites(changed, orig, meta, d, writes);
    return { doc, bump };
  }));
  if (out.idem) return replay(out.idem);
  return { dup: false, doc: out.doc, id: oid, changed: out.bump };
}

module.exports = { COL, META, ORD, IDEM, PAYCFG, SHIPCFG, UNPAID, pidFor, getMeta, listPublished, listAll, getOne, listRewards, getWallet, saveProduct, setStatus, createOrder, getOrder, listUserOrders, listAllOrders, newOid, orderNo,
  // dipakai st-pay-store.js (satu sumber kebenaran untuk stok & audit)
  auditW, asDate, cloneDoc, applyStock, stockWrites, listCol, sha };
