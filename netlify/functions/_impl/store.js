// MSFX STORE 2.0 (Stage 4) — backend Store: katalog produk (varian/fitur/spesifikasi) + kuotasi keranjang (+ongkir) + pesanan (idempoten, stok ditahan transaksional, batas bayar 24 jam) +
// pembayaran TRANSFER MANUAL BCA (bukti transfer, verifikasi/penolakan admin dengan alasan, status Diproses/Dikirim/Selesai, kedaluwarsa, entitlement terpisah) + editor katalog admin + tab Rewards (baca saja).
// Mengikuti konvensi proyek (game.js / points.js): POST + JSON {action, ...}, Authorization: Bearer <Firebase ID token>, identitas diverifikasi ke Google
// (identitytoolkit) — TIDAK ada sistem auth kedua. Peran dibaca dari profiles/{uid}.role di server; klien tidak pernah dipercaya untuk peran, harga, ongkir, status, atau hak akses.
// SATU-SATUNYA jalur tulis untuk storeCatalog/storeMeta/storeOrders/storeProofs/storeEntitlements. Tidak menyentuh points.js, pointWallets, pointLedger, redemptions, atau storeProducts (hanya membaca dua yang terakhir untuk tab Rewards).
// Env: FIREBASE_SERVICE_ACCOUNT (sudah ada). Saklar: STORE_UPLOAD (default MATI; tombol unggah gambar produk), STORE_V2 (default MATI; "1" = terbuka untuk semua member; selain itu hanya FOUNDER/ADMIN yang bisa masuk sebagai pratinjau).
// Stage 4 SENGAJA belum punya: penukaran MSFX Points saat checkout, file/akses unduhan digital (hosting belum diputuskan), kurir/tracking otomatis, diskon, IB. Pembayaran SELALU diverifikasi manual oleh admin.
"use strict";
const C = require("../../lib/st-core.js"), S = require("../../lib/st-store.js"), R = require("../../lib/st-rules.js"), X = require("../../lib/fsx.js"), PY = require("../../lib/st-pay.js"), P = require("../../lib/st-pay-store.js");
const { StErr } = C;

const ACTIONS = ["config", "catalog", "item", "rewards", "cart", "orderCreate", "orders", "order", "orderCancel", "proofSubmit", "proof", "entitlements",
  "adminList", "adminSave", "adminStatus", "adminOrders", "adminOrder", "adminOrderCancel", "adminProof", "adminPayApprove", "adminPayReject", "adminOrderAdvance", "adminOrderReopen", "adminReviewResolve",
  "adminEntGrant", "adminEntRevoke", "adminPayCfg", "adminPayCfgSave", "adminShipCfg", "adminShipCfgSave"];
const ADMIN_ACTIONS = new Set(["adminList", "adminSave", "adminStatus", "adminOrders", "adminOrder", "adminOrderCancel", "adminProof", "adminPayApprove", "adminPayReject", "adminOrderAdvance", "adminOrderReopen", "adminReviewResolve",
  "adminEntGrant", "adminEntRevoke", "adminPayCfg", "adminPayCfgSave", "adminShipCfg", "adminShipCfgSave"]);
const SOFT = { config: [30, 60e3], catalog: [30, 60e3], item: [60, 60e3], rewards: [20, 60e3], cart: [40, 60e3], orderCreate: [10, 60e3], orders: [30, 60e3], order: [60, 60e3], orderCancel: [20, 60e3], proofSubmit: [8, 600e3], proof: [20, 60e3], entitlements: [20, 60e3],
  adminList: [20, 60e3], adminSave: [30, 60e3], adminStatus: [30, 60e3], adminOrders: [30, 60e3], adminOrder: [60, 60e3], adminOrderCancel: [30, 60e3], adminProof: [40, 60e3], adminPayApprove: [30, 60e3], adminPayReject: [30, 60e3], adminOrderAdvance: [30, 60e3],
  adminOrderReopen: [20, 60e3], adminReviewResolve: [20, 60e3], adminEntGrant: [30, 60e3], adminEntRevoke: [30, 60e3], adminPayCfg: [20, 60e3], adminPayCfgSave: [10, 60e3], adminShipCfg: [20, 60e3], adminShipCfgSave: [10, 60e3] };
const BODY = { adminSave: 20000, cart: 4000, orderCreate: 6000, adminShipCfgSave: 6000, proofSubmit: 660000 }, SMALL_BODY = 2500, MAX_BODY = 20000, HARD_BODY = 680000;
const META_TTL = 15e3, REWARDS_TTL = 60e3;

const J = (c, o, h) => ({ statusCode: c, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, h || {}), body: JSON.stringify(o) });

/* ---------- cache baca per instance (hemat kuota Spark) ---------- */
// Katalog dibaca ulang dari Firestore HANYA bila nomor revisi (storeMeta/catalog) berubah. Nomor revisi dicek paling sering tiap META_TTL.
let metaC = null, catC = null, rewC = null;
const clearCache = () => { metaC = null; catC = null; rewC = null; };
async function revision(now) {
  if (metaC && metaC.t + META_TTL > now) return metaC.m;
  const m = await S.getMeta(); metaC = { t: now, m }; return m;
}
async function catalog(now) {   // -> { rev, list: [dokumen terbit + id] } (disajikan dari cache bila revisi sama)
  const m = await revision(now);
  if (catC && catC.rev === m.rev) return catC;
  const docs = m.rev === 0 ? [] : await S.listPublished();
  catC = { rev: m.rev, docs: new Map(docs.map(d => [d.id, d])), list: R.sortList(docs.map(d => R.publicView(d, d.id, false))) };
  return catC;
}

const me = u => ({ name: u.name });
const CATS = R.CATS.map(([k, l]) => ({ k, l })), FULFILL = R.FULFILL.map(([k, l]) => ({ k, l }));

/* ---------- aksi ---------- */
const A = {
  // Probe ringan (tanpa baca produk): status saklar, peran, daftar kategori. Dipakai deploy-check & klien.
  async config(u, b, ctx) {
    const open = C.isOpen(), admin = C.isAdmin(u), cf = await P.cfgs(ctx.now), o = { open, admin, preview: !open && admin, cats: CATS, me: me(u), pay: { ready: PY.payReady(cf.pay), deadlineHours: PY.payHours(cf.pay) }, ship: { ready: PY.shipOpts(cf.ship).length > 0 }, upload: { ready: admin && C.uploadOn() } };
    if (admin) {
      Object.assign(o, { founder: C.isFounder(u), limits: { maxProducts: R.LIM.maxProducts, images: R.LIM.images, name: R.LIM.name, summary: R.LIM.summary, desc: R.LIM.desc, badge: R.LIM.badge, price: R.LIM.price, stock: R.LIM.stock, variants: R.LIM.variants, label: R.LIM.label, features: R.LIM.features, feat: R.LIM.feat, specs: R.LIM.specs, specK: R.LIM.specK, specV: R.LIM.specV, maxQty: R.LIM.maxQtyCap }, fulfillments: FULFILL });
      const sw = await P.getSweep(); o.sweep = sw ? { at: R.ms(sw.at), expired: sw.expired || 0, errors: sw.errors || 0 } : null;   // jejak proses kedaluwarsa terjadwal (null = belum pernah berjalan)
    }
    return o;
  },

  // Katalog terbit (ringkas, tanpa deskripsi panjang). `rev` dari klien -> notModified bila belum berubah (hemat payload & baca).
  async catalog(u, b, ctx) {
    if (b.rev !== undefined && (!Number.isInteger(b.rev) || b.rev < 0)) throw new StErr(400, "bad_input", "Revisi tidak valid.");
    const c = await catalog(ctx.now), open = C.isOpen(), admin = C.isAdmin(u);   // kesiapan pembayaran/ongkir TIDAK dibaca di sini (hemat baca Firestore): klien memakai `config` dan `cart`
    const base = { open, admin, preview: !open && admin, cats: CATS, fulfillments: admin ? FULFILL : undefined, rev: c.rev, me: me(u) };
    if (b.rev === c.rev) return Object.assign(base, { notModified: true });
    return Object.assign(base, { items: c.list, count: c.list.length });
  },

  // Detail satu produk TERBIT (dengan deskripsi). Produk draft/arsip = 404, juga bagi admin (admin melihat draf lewat adminList).
  async item(u, b, ctx) {
    const id = R.needId(b.id); await catalog(ctx.now);
    let d = catC && catC.docs.get(id);
    if (!d) { d = await S.getOne(id); if (d) d.id = id; }
    if (!d || d.status !== "published") throw new StErr(404, "not_found", "Produk tidak ditemukan.");
    return { item: R.publicView(d, id, true), rev: catC ? catC.rev : 0 };
  },

  // Tab Rewards (BACA SAJA): saldo poin milik sendiri + hadiah poin aktif. Penukaran tetap lewat points.js (tab Store lama) — dibangun ulang di Stage 6.
  async rewards(u, b, ctx) {
    if (!rewC || rewC.t + REWARDS_TTL <= ctx.now) {
      const all = await S.listRewards();
      rewC = { t: ctx.now, items: all.filter(p => p.active === true && Number.isInteger(p.price)).map(p => ({ id: p.id, name: String(p.name || "").slice(0, 80), desc: String(p.desc || "").slice(0, 200), image: R.imageOk(p.image) ? p.image : "", category: String(p.category || "").slice(0, 40), points: p.price, soldOut: !(Number.isInteger(p.stock) && p.stock > 0) }))
        .sort((x, y) => x.points - y.points || (x.id < y.id ? -1 : 1)).slice(0, 60) };
    }
    return { wallet: await S.getWallet(u.uid), items: rewC.items };
  },

  // Kuotasi keranjang: harga/ketersediaan/total dihitung dari katalog TERBIT di server (klien hanya mengirim {pid, vid, qty, seen}). Stage 4: + opsi ongkir (bila ada barang fisik) & kesiapan pembayaran. Tidak ada tulis.
  // Catatan: angka stok pada cache katalog bisa tertinggal sampai nomor revisi berubah; keputusan akhir selalu di orderCreate (baca segar di transaksi).
  async cart(u, b, ctx) {
    const lines = R.cleanLines(b.lines, { min: 0 }), cf = await P.cfgs(ctx.now), opts = PY.shipOpts(cf.ship), pay = { ready: PY.payReady(cf.pay), deadlineHours: PY.payHours(cf.pay) };
    if (!lines.length) return { lines: [], subtotalIdr: 0, count: 0, ship: false, blocking: false, shipOptions: [], shipReady: true, pay };
    const c = await catalog(ctx.now), q = R.quote(lines, c.docs);
    return Object.assign(q, { shipOptions: q.ship ? opts.map(PY.shipPub) : [], shipReady: !q.ship || opts.length > 0, pay });
  },

  // Buat pesanan (status pending_payment, batas bayar dari pengaturan admin, default 24 jam). Total = subtotal + ongkir dihitung ulang di server; `expectTotal` hanya pembanding (beda -> 409 price_changed + kuotasi baru). Idempoten via `key`.
  async orderCreate(u, b, ctx) {
    const key = R.needKey(b.key), lines = R.cleanLines(b.lines);
    if (typeof b.expectTotal !== "number" || !Number.isInteger(b.expectTotal) || b.expectTotal < 0) throw new StErr(400, "bad_input", "Total yang dilihat tidak valid.", "expectTotal");
    if (b.shipOpt !== undefined && b.shipOpt !== null && typeof b.shipOpt !== "string") throw new StErr(400, "bad_input", "Metode pengiriman tidak valid.", "ship_opt");
    const sw = await P.sweepSoft(ctx.now); if (sw.changed) clearCache();                // bebaskan stok pesanan yang sudah lewat batas bayar sebelum memeriksa stok
    const r = await S.createOrder({ u, key, lines, expectTotal: b.expectTotal, shipIn: b.ship, shipOptIn: b.shipOpt, noteIn: b.note, now: ctx.now, open: C.isOpen() });
    if (r.changed) clearCache();
    return { dup: r.dup, order: PY.orderView(r.doc, r.id, false, ctx.now) };
  },
  async orders(u, b, ctx) {
    const l = (await S.listUserOrders(u.uid, 50)).sort((x, y) => x.id < y.id ? -1 : 1);   // id berawalan waktu terbalik -> menaik = terbaru dulu
    return { items: l.map(d => PY.orderSummary(d, d.id, false, ctx.now)), max: 50 };
  },
  async order(u, b, ctx) {
    const id = R.needId(b.id), d = await S.getOrder(id);
    if (!d || d.uid !== u.uid) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");   // milik orang lain = 404 (tidak membocorkan keberadaan)
    const o = PY.orderView(d, id, false, ctx.now);
    if (PY.PAID.includes(d.status)) o.ents = (await P.listOrderEnts(d, id)).map(e => PY.entView(e, e.id, false));
    return { order: o };
  },
  async orderCancel(u, b, ctx) {
    const id = R.needId(b.id), r = await P.closeOrder({ id, to: "cancelled", by: "user", uid: u.uid, reason: "Dibatalkan oleh pembeli", now: ctx.now });
    if (r.changed) clearCache();
    return { dup: r.dup, order: PY.orderView(r.doc, id, false, ctx.now) };
  },

  // Unggah bukti transfer (JPEG hasil olahan klien, divalidasi ULANG di server: isi, ukuran, dimensi). Status menjadi "Menunggu Verifikasi" — BUKAN dibayar. Bukti tidak pernah menandai pesanan lunas.
  async proofSubmit(u, b, ctx) {
    const id = R.needId(b.id), buf = PY.decodeB64(b.image), info = PY.inspectJpeg(buf);
    if (!info.ok) throw new StErr(400, "bad_input", PY.PROOF_ERR[info.why] || "Berkas bukti tidak valid.", "image");
    const r = await P.submitProof({ u, id, buf, info, now: ctx.now });
    return { dup: r.dup, late: !!r.late, order: PY.orderView(r.doc, id, false, ctx.now) };
  },
  async proof(u, b, ctx) {   // gambar bukti terbaru milik SENDIRI (pesanan orang lain = 404)
    const id = R.needId(b.id), d = await S.getOrder(id);
    if (!d || d.uid !== u.uid || !d.payment || !d.payment.proofId) throw new StErr(404, "not_found", "Bukti tidak ditemukan.");
    const x = await P.readProof(id, d, d.payment.proofId); return { proof: x.meta, mime: "image/jpeg", data: x.data };
  },
  async entitlements(u, b, ctx) {
    const l = (await P.listMyEnts(u.uid)).sort((x, y) => (R.ms(y.createdAt) - R.ms(x.createdAt)) || (x.id < y.id ? -1 : 1));
    return { items: l.map(e => PY.entView(e, e.id, false)) };
  },

  /* ----- admin (peran dicek ulang dari Firestore, bukan dari klien) ----- */
  async adminList(u, b, ctx) {
    const docs = await S.listAll(), rev = (await S.getMeta()).rev;
    return { rev, items: R.sortList(docs.map(d => R.adminView(d, d.id))), max: R.LIM.maxProducts };
  },
  async adminSave(u, b, ctx) {
    const key = R.needKey(b.key), id = b.id === undefined || b.id === null ? undefined : R.needId(b.id), fields = R.clean(b.product);
    if (id && !Number.isInteger(b.expectV)) throw new StErr(400, "bad_input", "Versi produk (expectV) wajib saat mengubah.", "expectV");
    const r = await S.saveProduct({ u, key, id, expectV: b.expectV, fields, now: ctx.now });
    clearCache(); return { dup: r.dup, item: R.adminView(r.doc, r.id), rev: r.rev };
  },
  async adminStatus(u, b, ctx) {
    const key = R.needKey(b.key), id = R.needId(b.id);
    if (typeof b.to !== "string" || !R.STATUSES.includes(b.to)) throw new StErr(400, "bad_input", "Status tidak valid.", "to");
    if (!Number.isInteger(b.expectV)) throw new StErr(400, "bad_input", "Versi produk (expectV) wajib.", "expectV");
    const r = await S.setStatus({ u, id, to: b.to, key, expectV: b.expectV, now: ctx.now });
    clearCache(); return { dup: r.dup, item: R.adminView(r.doc, r.id), rev: r.rev };
  },
  async adminOrders(u, b, ctx) {
    const flt = b.filter === undefined || b.filter === null ? "all" : b.filter;
    if (!["all", "awaiting_verification", "review"].includes(flt)) throw new StErr(400, "bad_input", "Filter tidak valid.", "filter");
    const sw = await P.sweepSoft(ctx.now); if (sw.changed) clearCache();
    const l = (await P.listAdminOrders(flt, 100)).sort((x, y) => x.id < y.id ? -1 : 1), swp = await P.getSweep();   // jejak sapuan terjadwal (null = belum pernah berjalan) -> admin bisa melihat apakah penjadwal Netlify bekerja
    return { items: l.map(d => PY.orderSummary(d, d.id, true, ctx.now)), max: 100, filter: flt, sweep: swp ? { at: R.ms(swp.at), expired: swp.expired || 0, errors: swp.errors || 0 } : null };
  },
  async adminOrder(u, b, ctx) {
    const id = R.needId(b.id), d = await S.getOrder(id);
    if (!d) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    const o = PY.orderView(d, id, true, ctx.now); o.ents = (await P.listOrderEnts(d, id)).map(e => PY.entView(e, e.id, true));
    return { order: o };
  },
  async adminProof(u, b, ctx) {
    const id = R.needId(b.id), pid = needProofId(b.proofId), d = await S.getOrder(id);
    if (!d) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");
    const x = await P.readProof(id, d, pid); return { proof: x.meta, mime: "image/jpeg", data: x.data };
  },
  async adminPayApprove(u, b, ctx) {
    const id = R.needId(b.id), proofId = needProofId(b.proofId);
    if (typeof b.receivedIdr !== "number" || !Number.isInteger(b.receivedIdr) || b.receivedIdr < 1 || b.receivedIdr > 1e10) throw new StErr(400, "bad_input", "Isi jumlah yang benar-benar diterima di rekening (angka bulat Rupiah).", "receivedIdr");
    const r = await P.approve({ u, id, proofId, receivedIdr: b.receivedIdr, now: ctx.now });
    return { dup: r.dup, order: await adminOut(r.doc, id, ctx) };
  },
  async adminPayReject(u, b, ctx) {
    const id = R.needId(b.id), proofId = needProofId(b.proofId), reason = PY.reasonOf(b.reason, "Alasan penolakan", "reason");
    const r = await P.reject({ u, id, proofId, reason, now: ctx.now });
    return { dup: r.dup, order: await adminOut(r.doc, id, ctx) };
  },
  async adminOrderCancel(u, b, ctx) {
    const id = R.needId(b.id), reason = b.reason === undefined || b.reason === null || b.reason === "" ? "" : PY.reasonOf(b.reason, "Alasan", "reason");
    const r = await P.closeOrder({ id, to: "cancelled", by: "admin", actor: u, reason, now: ctx.now });
    if (r.changed) clearCache();
    return { dup: r.dup, order: await adminOut(r.doc, id, ctx) };
  },
  async adminOrderAdvance(u, b, ctx) {
    const id = R.needId(b.id);
    if (typeof b.to !== "string" || !["processing", "shipped", "completed"].includes(b.to)) throw new StErr(400, "bad_input", "Status tujuan tidak valid.", "to");
    const tracking = b.to === "shipped" ? PY.cleanTracking(b) : undefined, note = b.note === undefined || b.note === null || b.note === "" ? "" : R.one(b.note, 0, 200, "Catatan", "note");
    const r = await P.advance({ u, id, to: b.to, tracking, note, now: ctx.now });
    return { dup: r.dup, order: await adminOut(r.doc, id, ctx) };
  },
  async adminOrderReopen(u, b, ctx) {
    const id = R.needId(b.id), note = PY.reasonOf(b.note, "Catatan", "note"), r = await P.reopen({ u, id, note, now: ctx.now });
    if (r.changed) clearCache();
    return { dup: r.dup, order: await adminOut(r.doc, id, ctx) };
  },
  async adminReviewResolve(u, b, ctx) {
    const id = R.needId(b.id), note = PY.reasonOf(b.note, "Catatan pemeriksaan", "note"), r = await P.resolveReview({ u, id, note, now: ctx.now });
    return { dup: r.dup, order: await adminOut(r.doc, id, ctx) };
  },
  async adminEntGrant(u, b, ctx) {
    const id = R.needId(b.id), note = b.note === undefined || b.note === null || b.note === "" ? "" : R.one(b.note, 0, 200, "Catatan pemenuhan", "note"), r = await P.grantEnt({ u, id, note, now: ctx.now });
    return { dup: r.dup, ent: PY.entView(r.ent, r.id, true) };
  },
  async adminEntRevoke(u, b, ctx) {
    const id = R.needId(b.id), reason = PY.reasonOf(b.reason, "Alasan pencabutan", "reason"), r = await P.revokeEnt({ u, id, reason, now: ctx.now });
    return { dup: r.dup, ent: PY.entView(r.ent, r.id, true) };
  },
  async adminPayCfg(u, b, ctx) { const cf = await P.cfgs(ctx.now, true); return { cfg: PY.payCfgView(cf.pay, C.isFounder(u)) }; },
  async adminPayCfgSave(u, b, ctx) {
    if (!C.isFounder(u)) throw new StErr(403, "founder_only", "Rekening pembayaran hanya bisa diubah oleh FOUNDER.");
    if (!Number.isInteger(b.expectV) || b.expectV < 0) throw new StErr(400, "bad_input", "Versi pengaturan (expectV) wajib.", "expectV");
    const doc = await P.savePayCfg({ u, expectV: b.expectV, cfg: PY.cleanPayCfg(b.cfg), now: ctx.now });
    return { cfg: PY.payCfgView(doc, true) };
  },
  async adminShipCfg(u, b, ctx) { const cf = await P.cfgs(ctx.now, true); return { cfg: PY.shipCfgView(cf.ship) }; },
  async adminShipCfgSave(u, b, ctx) {
    if (!Number.isInteger(b.expectV) || b.expectV < 0) throw new StErr(400, "bad_input", "Versi pengaturan (expectV) wajib.", "expectV");
    const doc = await P.saveShipCfg({ u, expectV: b.expectV, options: PY.cleanShipOpts(b.options), now: ctx.now });
    return { cfg: PY.shipCfgView(doc) };
  }
};
const needProofId = v => { if (typeof v !== "string" || !/^[0-9a-f]{32}$/.test(v)) throw new StErr(400, "bad_input", "ID bukti tidak valid.", "proofId"); return v; };
async function adminOut(d, id, ctx) { const o = PY.orderView(d, id, true, ctx.now); o.ents = (await P.listOrderEnts(d, id)).map(e => PY.entView(e, e.id, true)); return o; }

exports.handler = async event => {
  const t0 = Date.now(), ctx = { now: t0 }; let action = "", uid = "";
  const done = (c, o, h) => { if (c >= 400 && c !== 401 && c !== 429 && !(o && o.code === "disabled")) console.log(JSON.stringify({ t: "store", a: action, c, ms: Date.now() - t0, u: uid ? C.h8(uid) : "", rc: (o && o.code) || "" })); return J(c, o, h); };
  try {
    if (event.httpMethod !== "POST") return done(405, { ok: false, code: "method_not_allowed", error: "POST only" }, { Allow: "POST" });
    if (!process.env.FIREBASE_SERVICE_ACCOUNT) return done(503, { ok: false, code: "not_configured", error: "Store belum dikonfigurasi di server." });
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : String(event.body || "");
    // Badan > 20 KB hanya boleh untuk unggah bukti (aksi diperiksa dari potongan awal/akhir sebelum JSON di-parse); batas per aksi diperiksa lagi setelah parse.
    if (raw.length > HARD_BODY || (raw.length > MAX_BODY && !/"action"\s*:\s*"proofSubmit"/.test(raw.slice(0, 400) + raw.slice(-400)))) return done(413, { ok: false, code: "too_large", error: "Data terlalu besar." });
    const ip = String((event.headers && (event.headers["x-nf-client-connection-ip"] || event.headers["x-forwarded-for"])) || "unknown").split(",")[0].trim();
    if (!C.lim("ip:" + ip, 240, 60e3, t0)) return done(429, { ok: false, code: "rate_limited", error: "Terlalu banyak permintaan. Coba lagi sebentar." }, { "Retry-After": "30" });
    let b; try { b = JSON.parse(raw || "{}"); } catch { return done(400, { ok: false, code: "bad_json", error: "Format permintaan tidak valid." }); }
    if (!b || typeof b !== "object" || Array.isArray(b) || typeof b.action !== "string" || !ACTIONS.includes(b.action)) return done(400, { ok: false, code: "bad_action", error: "Permintaan tidak valid." });
    action = b.action; if (raw.length > (BODY[action] || SMALL_BODY)) return done(413, { ok: false, code: "too_large", error: "Data terlalu besar." });
    // Batas waktu server < batas Netlify (10 dtk): gagal dengan JSON yang jelas, bukan HTML 502. Semua aksi idempoten, jadi klien aman mengirim ulang.
    let tm; const dl = new Promise((_, rej) => { tm = setTimeout(() => rej(new StErr(504, "timeout", "Server terlalu lama merespons. Coba lagi.")), +process.env.STORE_DEADLINE_MS || 8500); });
    const run = async () => {
      const au = await C.who(event, t0); uid = au.uid;
      const [mx, ms] = SOFT[action]; if (!C.lim(action + ":" + au.uid, mx, ms, t0)) throw new StErr(429, "rate_limited", "Terlalu cepat. Tunggu sebentar.");
      const u = await C.member(au.uid, t0, ADMIN_ACTIONS.has(action));      // aksi admin: peran dibaca SEGAR dari Firestore (tanpa cache)
      if (ADMIN_ACTIONS.has(action) && !C.isAdmin(u)) throw new StErr(403, "admin_only", "Hanya admin yang berwenang.");
      if (!C.isOpen() && !C.isAdmin(u)) throw new StErr(503, "disabled", "Store belum dibuka.");
      return A[action](u, b, ctx);
    };
    let res; try { res = await Promise.race([run(), dl]); } finally { clearTimeout(tm); }
    return done(200, Object.assign({ ok: true, now: Date.now() }, res));
  } catch (e) {
    if (e instanceof StErr) return done(e.c, Object.assign({ ok: false, code: e.code, error: e.message }, e.field ? { field: e.field } : {}, e.data && typeof e.data === "object" ? e.data : {}, /^[a-z]+(_\d{3}|_net)?$/.test(e.stage || "") ? { stage: e.stage } : {}), e.c === 429 ? { "Retry-After": "30" } : undefined);
    if (e instanceof X.Err) return done(e.c >= 500 ? 503 : e.c, { ok: false, code: e.c === 404 ? "not_found" : e.c === 409 ? "conflict" : "unavailable", error: e.c === 404 ? "Data tidak ditemukan." : e.c === 409 ? "Permintaan bentrok. Coba lagi." : "Layanan sibuk. Coba lagi." });
    console.error("[store] error", action, String(e && e.message).slice(0, 120));
    return done(500, { ok: false, code: "server_error", error: "Terjadi kesalahan server. Coba lagi." });
  }
};
exports._t = { reset() { C.reset(); clearCache(); P.resetSoft(); } };
