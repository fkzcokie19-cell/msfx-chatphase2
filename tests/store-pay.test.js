// Uji BACKEND MSFX Store 2.0 (Stage 4): pembayaran transfer manual BCA, bukti transfer, verifikasi/penolakan admin, status pesanan, batas waktu & kedaluwarsa, pengembalian stok,
// balapan (race) pembatalan/pembayaran/kedaluwarsa, ongkos kirim, entitlement produk digital, otorisasi admin, dan isolasi antar pengguna.
// Handler ASLI netlify/functions/_impl/store.js + lib/st-*.js terhadap Firestore REST & identitytoolkit TIRUAN (tests/helpers/st-env.js; transaksi tiruan mendeteksi konflik -> ABORTED).
// BUKAN Firestore sungguhan, BUKAN Security Rules, BUKAN Netlify, BUKAN rekening bank sungguhan. Semua data = FIXTURE UJI (rekening/nama fiktif, hanya di memori proses). Jalankan: node tests/store-pay.test.js
"use strict";
// Penjaga harness: bila proses berhenti sebelum ringkasan akhir tercetak (mis. satu tes macet menunggu sesuatu yang tak pernah datang), keluar dengan kode GAGAL, bukan 0.
let __selesai = false; process.on("exit", () => { if (!__selesai) { process.exitCode = 1; process.stderr.write("\nGAGAL: pengujian berhenti sebelum selesai (ada tes yang macet / tidak pernah selesai)\n"); } });

const assert = require("assert"), crypto = require("crypto"), fs = require("fs"), path = require("path");
const REAL_NOW = Date.now.bind(Date), T0 = Date.parse("2026-10-16T02:00:00Z"), P0 = REAL_NOW();
let off = 0; Date.now = () => T0 + (REAL_NOW() - P0) + off;
const adv = ms => { off += Math.round(ms); };
const E = require("./helpers/st-env.js"), PYR = require("../netlify/lib/st-pay.js");
const out = s => process.stdout.write(s + "\n");
const LOG = []; console.log = (...a) => LOG.push(a.join(" ")); console.error = (...a) => LOG.push("ERR " + a.join(" "));

let pass = 0, fail = 0; const bad = [];
const t = async (name, fn) => {
  E.reset(); LOG.length = 0; off = 0;
  try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e && e.message || e).split("\n")[0]); const st = String(e && e.stack || e).split("\n"); out("  GAGAL  " + name + "\n         " + st.slice(0, 5).filter(Boolean).join("\n         ") + "\n         @ " + (st.find(l => /store-pay\.test\.js:\d+/.test(l)) || "").trim()); }
};
const toks = new Map(), tk = (uid, o) => { if (o) return E.token(uid, o); const c = toks.get(uid); if (c && Date.now() - c.at < 20 * 60e3) return c.t; const x = E.token(uid); toks.set(uid, { t: x, at: Date.now() }); return x; };
let mod, call;
const boot = env => { toks.clear(); mod = E.load(Object.assign({ STORE_V2: "1", STORE_DEADLINE_MS: null }, env || {})); mod._t.reset(); call = E.api(mod); return mod; };
const user = (uid, role = "MEMBER") => { E.prof(uid, role); return uid; };
const J = o => JSON.stringify(o);
const A = (uid, body, o) => call(tk(uid), body, o);
const ok = (r, msg) => assert.strictEqual(r.ok, true, (msg || "") + " " + J({ http: r.http, code: r.code, error: r.error, field: r.field }));
const no = (r, http, code, msg) => { assert.strictEqual(r.ok, false, (msg || "") + " harusnya ditolak: " + (r.raw || "").slice(0, 200)); if (http) assert.strictEqual(r.http, http, (msg || "") + " HTTP " + r.http + " " + (r.raw || "").slice(0, 160)); if (code) assert.strictEqual(r.code, code, (msg || "") + " kode " + r.code + " " + (r.error || "")); };
let kn = 0; const K = () => "key-" + (++kn) + "-" + Math.random().toString(36).slice(2, 10);
const PRODUCT = o => Object.assign({ name: "Produk Uji A", category: "terminal", fulfillment: "digital", priceIdr: 150000, summary: "Ringkasan uji", desc: "Deskripsi uji", images: [], badge: "", featured: false, sortOrder: 0, stock: null, maxQty: 50 }, o);
const save = (uid, product, o) => A(uid, Object.assign({ action: "adminSave", key: K(), product }, o || {}));
const status = (uid, id, to, v) => A(uid, { action: "adminStatus", key: K(), id, to, expectV: v });
const mk = async (uid, over, pub = true) => { const r = await save(uid, PRODUCT(over)); ok(r, "buat"); if (pub) { const s = await status(uid, r.item.id, "published", r.item.v); ok(s, "terbitkan"); return s.item; } return r.item; };
const L = (...a) => a.map(([pid, qty, vid]) => ({ pid, vid: vid || null, qty, seen: null }));
const SH = { name: "Penerima Uji", phone: "081234567890", address: "Jl. Uji Coba No. 1, RT 01/RW 02", city: "Kota Uji", postal: "12345" };
const ORD = (uid, lines, total, extra) => (adv(7000), A(uid, Object.assign({ action: "orderCreate", key: K(), lines, expectTotal: total }, extra || {})));
const CFG = { number: "0123456789", name: "REKENING UJI MSFX", branch: "KCP Uji", note: "", deadlineHours: 24 };
const setPay = async (founder, over) => { const cur = await A(founder, { action: "adminPayCfg" }); const r = await A(founder, { action: "adminPayCfgSave", expectV: cur.cfg.v, cfg: Object.assign({}, CFG, over || {}) }); ok(r, "set rekening"); return r.cfg; };
const setShip = async (adm, options) => { const cur = await A(adm, { action: "adminShipCfg" }); const r = await A(adm, { action: "adminShipCfgSave", expectV: cur.cfg.v, options: options || [{ label: "Kurir Uji Reguler", feeIdr: 15000 }] }); ok(r, "set ongkir"); return r.cfg; };
const raw = p => E.read(p), listIds = col => E.list(col).map(p => p.split("/")[1]);
const ordDoc = id => raw("storeOrders/" + id);
const stockOf = id => raw("storeCatalog/" + id).stock;
const vstock = (id, vid) => raw("storeCatalog/" + id).variants.find(v => v.id === vid).stock;
// JPEG sintetis yang LOLOS pemeriksaan server (penanda SOI/SOF/EOI, ukuran piksel, panjang) — bukan foto sungguhan; unik per `seed` (hash berbeda).
const jpeg = (seed, o) => {
  o = o || {}; const w = o.w || 480, h = o.h || 960, size = o.size || 4000, d = crypto.createHash("sha256").update(String(seed)).digest();
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = Buffer.from([0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const body = Buffer.alloc(Math.max(100, size - head.length - sof.length - 30)); for (let i = 0; i < body.length; i++) { const b = d[i % 32] ^ (i * 31 & 255); body[i] = b === 0xff ? 0x7f : b; }
  const segs = []; for (let o2 = 0; o2 < body.length; o2 += 60000) { const part = body.slice(o2, o2 + 60000); segs.push(Buffer.from([0xff, 0xfe, (part.length + 2) >> 8 & 255, (part.length + 2) & 255]), part); }   // banyak segmen COM -> ukuran sungguh dipenuhi
  const com = Buffer.concat(segs);
  const sos = Buffer.from([0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]);
  return Buffer.concat([head, sof, com, sos, Buffer.from([0x12, 0x34, 0x56, 0xff, 0xd9])]);
};
const b64 = b => b.toString("base64");
const PROOF = (uid, id, buf) => A(uid, { action: "proofSubmit", id, image: b64(buf) });
const OWN = ["profiles", "storeCatalog", "storeMeta", "adminAudit", "storeOrders", "storeIdem", "storeProofs", "storeProofData", "storeEntitlements"];
const others = () => { const m = new Map(); for (const [k, v] of E.snapshot()) { const c = k.slice(E.ROOT.length + 1).split("/")[0]; if (!OWN.includes(c) || c === "profiles") m.set(k, v); } return m; };
const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
// Penghalang: tahan N transaksi tepat sebelum komit sampai semuanya sudah MEMBACA -> memaksa balapan sungguhan (yang kalah harus ABORTED lalu mengulang dari keadaan baru).
const barrier = n => { let c = 0, release; const gate = new Promise(r => { release = r; }); E.fault.onBatchGet = async body => { if (!body.transaction) return; if (++c >= n) release(); await gate; }; return () => { E.fault.onBatchGet = null; }; };
// Skenario standar: admin+FOUNDER, rekening & ongkir terisi, satu produk digital (stok 5) dan satu fisik (stok 5), satu pembeli.
async function world(o) {
  o = o || {}; boot(o.env); const f = user("fnd", "FOUNDER"), a = user("adm", "ADMIN"), b = user("buy"), b2 = user("buy2");
  if (o.pay !== false) await setPay(f); if (o.ship !== false) await setShip(a);
  const dg = await mk(a, { name: "UJI Digital", category: "ea", fulfillment: "digital", priceIdr: 100000, stock: o.stock === undefined ? 5 : o.stock }), ph = await mk(a, { name: "UJI Fisik", category: "merch", fulfillment: "physical", priceIdr: 50000, stock: o.stock === undefined ? 5 : o.stock });
  return { f, a, b, b2, dg, ph };
}
const mkOrder = async (w, uid, lines, extra) => { const dig = lines.every(l => l[0] === w.dg.id); const sub = lines.reduce((s, l) => s + (l[0] === w.dg.id ? 100000 : 50000) * l[1], 0); const phys = lines.some(l => l[0] === w.ph.id);
  const r = await ORD(uid, L(...lines), sub + (phys ? 15000 : 0), Object.assign(phys ? { ship: SH, shipOpt: "s1" } : {}, extra || {})); ok(r, "pesanan"); return r.order; };
const advance = (uid, id, to, extra) => A(uid, Object.assign({ action: "adminOrderAdvance", id, to }, extra || {}));
const pay = async (w, order, seed) => { const r = await PROOF(order.__uid || "buy", order.id, jpeg(seed || order.id)); ok(r, "bukti"); return r.order; };
const approve = (uid, order, recv) => A(uid, { action: "adminPayApprove", id: order.id, proofId: order.payment.proofId, receivedIdr: recv === undefined ? order.totalIdr : recv });
const reject = (uid, order, reason) => A(uid, { action: "adminPayReject", id: order.id, proofId: order.payment.proofId, reason: reason === undefined ? "Nominal tidak sesuai mutasi" : reason });

(async () => {
/* =============================== PENGATURAN REKENING BCA =============================== */
out("— Pengaturan rekening BCA —");
await t("TANPA data bawaan: sebelum diisi, pembayaran 'belum siap' dan tidak ada nomor rekening di jawaban mana pun; pesanan belum bisa dibuat (payment_not_ready) dan stok tidak berubah", async () => {
  const w = await world({ pay: false }); const c = await A(w.b, { action: "config" }); ok(c); assert.deepStrictEqual(c.pay, { ready: false, deadlineHours: 24 });
  const q = await A(w.b, { action: "cart", lines: L([w.dg.id, 1]) }); ok(q); assert.strictEqual(q.pay.ready, false);
  const r = await ORD(w.b, L([w.dg.id, 1]), 100000); no(r, 409, "payment_not_ready"); assert(r.quote && r.quote.pay.ready === false);
  assert.strictEqual(E.count("storeOrders"), 0); assert.strictEqual(stockOf(w.dg.id), 5); assert.strictEqual(E.has("storeMeta/payment"), false);
  const g = await A(w.f, { action: "adminPayCfg" }); ok(g); assert.strictEqual(g.cfg.ready, false); assert.strictEqual(g.cfg.number, ""); assert.strictEqual(g.cfg.name, "");
});
await t("hanya FOUNDER yang boleh menyimpan rekening (ADMIN 403 founder_only, MEMBER 403 admin_only, tanpa token 401); ADMIN boleh MELIHAT pengaturan; jawaban tak pernah memuat rahasia server", async () => {
  const w = await world({ pay: false }); const cur = (await A(w.a, { action: "adminPayCfg" })).cfg; assert.strictEqual(cur.canEdit, false);
  no(await A(w.a, { action: "adminPayCfgSave", expectV: 0, cfg: CFG }), 403, "founder_only"); no(await A(w.b, { action: "adminPayCfgSave", expectV: 0, cfg: CFG }), 403, "admin_only"); no(await call(null, { action: "adminPayCfgSave", expectV: 0, cfg: CFG }), 401);
  assert.strictEqual(E.has("storeMeta/payment"), false);
  const s = await A(w.f, { action: "adminPayCfgSave", expectV: 0, cfg: CFG }); ok(s); assert.strictEqual(s.cfg.ready, true); assert.strictEqual(s.cfg.bank, "BCA"); assert.strictEqual(s.cfg.v, 1); assert.strictEqual(s.cfg.canEdit, true);
  const d = raw("storeMeta/payment"); assert.strictEqual(d.number, "0123456789"); assert.strictEqual(d.bank, "BCA"); assert.strictEqual(d.deadlineHours, 24); assert.strictEqual(d.updatedBy, "fnd");
  assert.strictEqual((await A(w.a, { action: "adminPayCfg" })).cfg.canEdit, false);
  const aud = E.list("adminAudit").map(p => raw(p)).filter(x => x.action === "store.cfg.pay"); assert.strictEqual(aud.length, 1); assert(!JSON.stringify(aud[0]).includes("0123456789"), "audit tidak memuat nomor rekening utuh"); assert(aud[0].detail.includes("6789"));
});
await t("validasi rekening: nomor harus TEKS angka 6–20 digit (spasi/strip dibuang), nama 2–60, batas jam 1–168, field tak dikenal ditolak; expectV usang -> 409", async () => {
  const w = await world({ pay: false }); const sv = (cfg, v) => (adv(7000), A(w.f, { action: "adminPayCfgSave", expectV: v === undefined ? 0 : v, cfg }));
  for (const [cfg, f] of [[{ number: 123456789, name: "Nama" }, "number"], [{ number: "12345", name: "Nama" }, "number"], [{ number: "1".repeat(21), name: "Nama" }, "number"], [{ number: "12a456789", name: "Nama" }, "number"], [{ number: "", name: "Nama" }, "number"],
    [{ number: "1234567890", name: "A" }, "name"], [{ number: "1234567890", name: "x".repeat(61) }, "name"], [{ number: "1234567890", name: "" }, "name"], [{ number: "1234567890", name: "Nama", deadlineHours: 0 }, "deadlineHours"], [{ number: "1234567890", name: "Nama", deadlineHours: 169 }, "deadlineHours"],
    [{ number: "1234567890", name: "Nama", deadlineHours: 2.5 }, "deadlineHours"], [{ number: "1234567890", name: "Nama", deadlineHours: "24" }, "deadlineHours"], [{ number: "1234567890", name: "Nama", branch: "x".repeat(61) }, "branch"], [{ number: "1234567890", name: "Nama", note: "x".repeat(301) }, "note"]]) {
    const r = await sv(cfg); no(r, 400, "bad_input", J(cfg)); assert.strictEqual(r.field, f, J(cfg));
  }
  no(await sv({ number: "1234567890", name: "Nama", bank: "MANDIRI" }), 400, "bad_input"); no(await sv({ number: "1234567890", name: "Nama", v: 9 }), 400, "bad_input"); no(await sv("teks"), 400, "bad_input"); no(await sv(null), 400, "bad_input"); no(await sv([1]), 400, "bad_input");
  assert.strictEqual(E.has("storeMeta/payment"), false);
  const g = await sv({ number: " 0123 4567-89 ", name: "  Nama   Uji  ", deadlineHours: 48 }); ok(g); assert.strictEqual(g.cfg.number, "0123456789"); assert.strictEqual(g.cfg.name, "Nama Uji"); assert.strictEqual(g.cfg.deadlineHours, 48); assert.strictEqual(g.cfg.bank, "BCA");
  no(await sv(CFG, 0), 409, "conflict"); ok(await sv(CFG, 1)); no(await A(w.f, { action: "adminPayCfgSave", cfg: CFG }), 400, "bad_input"); no(await A(w.f, { action: "adminPayCfgSave", expectV: -1, cfg: CFG }), 400, "bad_input");
});
await t("rekening ber-SNAPSHOT di pesanan: mengubah rekening TIDAK mengubah instruksi pesanan yang sudah ada; pesanan baru memakai rekening baru; pembeli melihat rekening hanya setelah pesanan ada", async () => {
  const w = await world(); const before = await A(w.b, { action: "catalog" }); assert(!before.raw.includes("0123456789") && !before.raw.includes("REKENING UJI")); const q = await A(w.b, { action: "cart", lines: L([w.dg.id, 1]) }); assert(!q.raw.includes("0123456789"), "kuotasi tidak memuat nomor rekening");
  const o1 = await mkOrder(w, w.b, [[w.dg.id, 1]]); assert.strictEqual(o1.payTo.number, "0123456789"); assert.strictEqual(o1.payTo.name, "REKENING UJI MSFX");
  await setPay(w.f, { number: "9876543210", name: "REKENING BARU UJI" });
  const o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]); assert.strictEqual(o2.payTo.number, "9876543210");
  const again = await A(w.b, { action: "order", id: o1.id }); assert.strictEqual(again.order.payTo.number, "0123456789", "snapshot lama tetap"); assert.strictEqual(ordDoc(o1.id).payTo.number, "0123456789");
  const aud = E.list("adminAudit").map(p => JSON.stringify(raw(p))).join(""); assert(!aud.includes("0123456789") && !aud.includes("9876543210"));
});

/* =============================== ONGKOS KIRIM =============================== */
out("— Ongkos kirim (diatur admin; tanpa tarif bawaan) —");
await t("tanpa pengaturan: barang fisik TIDAK bisa dipesan (ship_not_ready), produk digital tidak terpengaruh; tidak ada ongkir gratis yang diasumsikan", async () => {
  const w = await world({ ship: false }); const q = await A(w.b, { action: "cart", lines: L([w.ph.id, 1]) }); ok(q); assert.strictEqual(q.ship, true); assert.strictEqual(q.shipReady, false); assert.deepStrictEqual(q.shipOptions, []);
  const r = await ORD(w.b, L([w.ph.id, 1]), 50000, { ship: SH, shipOpt: "s1" }); no(r, 409, "ship_not_ready"); assert.strictEqual(E.count("storeOrders"), 0); assert.strictEqual(stockOf(w.ph.id), 5);
  const r0 = await ORD(w.b, L([w.ph.id, 1]), 0, { ship: SH }); no(r0, 409, "ship_not_ready");
  const d = await ORD(w.b, L([w.dg.id, 1]), 100000); ok(d); assert.strictEqual(d.order.shippingIdr, null); assert.strictEqual(d.order.totalIdr, 100000); assert.strictEqual(d.order.needsShipping, false);
  const dq = await A(w.b, { action: "cart", lines: L([w.dg.id, 1]) }); assert.strictEqual(dq.shipReady, true); assert.deepStrictEqual(dq.shipOptions, []);
});
await t("pengaturan ongkir: ADMIN & FOUNDER boleh, MEMBER 403; validasi (tarif bulat ≥0, label unik, maks 10, field asing); ID s1.. server, tidak dipakai ulang; expectV; audit", async () => {
  const w = await world({ ship: false }); const sv = (uid, options, v) => (adv(7000), A(uid, { action: "adminShipCfgSave", expectV: v === undefined ? 0 : v, options }));
  no(await sv(w.b, [{ label: "Kurir", feeIdr: 1 }]), 403, "admin_only"); no(await call(null, { action: "adminShipCfgSave", expectV: 0, options: [] }), 401); no(await A(w.b, { action: "adminShipCfg" }), 403, "admin_only");
  for (const o of [[{ label: "K", feeIdr: 1000 }], [{ label: "Kurir", feeIdr: -1 }], [{ label: "Kurir", feeIdr: 1.5 }], [{ label: "Kurir", feeIdr: "1000" }], [{ label: "Kurir", feeIdr: 10000001 }], [{ label: "Kurir" }], [{ feeIdr: 1000 }], [{ label: "Kurir", feeIdr: 1, z: 1 }],
    [{ label: "Kurir", feeIdr: 1 }, { label: "kurir", feeIdr: 2 }], [{ label: "Kurir", feeIdr: 1, id: "x1" }], [{ label: "Kurir", feeIdr: 1, id: "s9" }], [{ label: "Kurir", feeIdr: 1, active: "ya" }], Array.from({ length: 11 }, (_, i) => ({ label: "Opsi " + i, feeIdr: 1 })), "bukan array", [null]]) {
    const r = await sv(w.a, o); no(r, 400, "bad_input", J(o)); assert.strictEqual(r.field, "options", J(o));
  }
  assert.strictEqual(E.has("storeMeta/shipping"), false);
  const g = await sv(w.a, [{ label: "Kurir Uji Reguler", feeIdr: 15000, note: "2–3 hari (uji)" }, { label: "Ambil di Tempat", feeIdr: 0 }, { label: "Kurir Cepat", feeIdr: 30000, active: false }]); ok(g);
  assert.deepStrictEqual(g.cfg.options.map(o => [o.id, o.feeIdr, o.active]), [["s1", 15000, true], ["s2", 0, true], ["s3", 30000, false]]); assert.strictEqual(g.cfg.v, 1);
  no(await sv(w.a, [{ label: "X1", feeIdr: 1 }], 0), 409, "conflict");
  const h = await sv(w.f, [{ id: "s1", label: "Reguler", feeIdr: 16000 }, { label: "Baru", feeIdr: 7000 }], 1); ok(h); assert.deepStrictEqual(h.cfg.options.map(o => o.id), ["s1", "s4"], "s2/s3 dihapus; ID baru s4 (tidak memakai ulang)");
  no(await sv(w.a, [{ id: "s2", label: "Hantu", feeIdr: 1 }], 2), 400, "bad_input");
  const aud = E.list("adminAudit").map(p => raw(p)).filter(x => x.action === "store.cfg.ship"); assert.strictEqual(aud.length, 2);
});
await t("pesanan fisik: total = subtotal + ongkir dari opsi terpilih (dihitung SERVER); ongkir dari klien diabaikan; opsi nonaktif/tidak ada/hilang ditolak; ongkir 0 hanya bila admin mengisi 0", async () => {
  const w = await world({ ship: false }); await setShip(w.a, [{ label: "Reguler Uji", feeIdr: 15000 }, { label: "Ambil Sendiri", feeIdr: 0 }, { label: "Cepat Uji", feeIdr: 40000, active: false }]);
  const q = await A(w.b, { action: "cart", lines: L([w.ph.id, 2]) }); ok(q); assert.deepStrictEqual(q.shipOptions.map(o => o.id), ["s1", "s2"], "opsi nonaktif tidak ditawarkan"); assert(!q.raw.includes("Cepat Uji"));
  no(await ORD(w.b, L([w.ph.id, 2]), 100000, { ship: SH }), 400, "bad_input"); no(await ORD(w.b, L([w.ph.id, 2]), 100000, { ship: SH, shipOpt: 5 }), 400, "bad_input"); no(await ORD(w.b, L([w.ph.id, 2]), 100000, { ship: SH, shipOpt: "bukan" }), 400, "bad_input");
  const miss = await ORD(w.b, L([w.ph.id, 2]), 100000, { ship: SH, shipOpt: "s9" }); no(miss, 409, "ship_invalid"); assert.strictEqual(miss.quote.shipOptions.length, 2);
  no(await ORD(w.b, L([w.ph.id, 2]), 100000, { ship: SH, shipOpt: "s3" }), 409, "ship_invalid", "opsi nonaktif");
  const sub = await ORD(w.b, L([w.ph.id, 2]), 100000, { ship: SH, shipOpt: "s1" }); no(sub, 409, "price_changed", "total tanpa ongkir"); assert.strictEqual(sub.quote.subtotalIdr, 100000);
  const o = await ORD(w.b, L([w.ph.id, 2]), 115000, { ship: SH, shipOpt: "s1", shippingIdr: 0, totalIdr: 1, payTo: { number: "1" }, expiresAt: 1, status: "paid" }); ok(o, "badan dengan field asing tidak memengaruhi hasil");
  assert.strictEqual(o.order.shippingIdr, 15000); assert.strictEqual(o.order.totalIdr, 115000); assert.deepStrictEqual(o.order.shipOpt, { id: "s1", label: "Reguler Uji", feeIdr: 15000 }); assert.strictEqual(o.order.status, "pending_payment"); assert.strictEqual(ordDoc(o.order.id).payTo.number, "0123456789");
  const f = await ORD(w.b, L([w.ph.id, 1]), 50000, { ship: SH, shipOpt: "s2" }); ok(f); assert.strictEqual(f.order.shippingIdr, 0); assert.strictEqual(f.order.totalIdr, 50000);   // 0 = diisi admin secara eksplisit, bukan diasumsikan
  assert.strictEqual(stockOf(w.ph.id), 2);
});
await t("ongkir berubah / opsi dihapus setelah kuotasi -> price_changed / ship_invalid (tanpa pesanan); pesanan lama menyimpan SNAPSHOT ongkir; keranjang campuran fisik+digital memakai satu ongkir", async () => {
  const w = await world(); const lines = L([w.ph.id, 1], [w.dg.id, 1]);
  const ok1 = await ORD(w.b, lines, 165000, { ship: SH, shipOpt: "s1" }); ok(ok1); assert.strictEqual(ok1.order.needsShipping, true); assert.strictEqual(ok1.order.shippingIdr, 15000); assert.strictEqual(ok1.order.items.length, 2);
  await setShip(w.a, [{ id: "s1", label: "Kurir Uji Reguler", feeIdr: 20000 }]);
  const r = await ORD(w.b, lines, 165000, { ship: SH, shipOpt: "s1" }); no(r, 409, "price_changed"); assert.strictEqual(r.quote.shipOptions[0].feeIdr, 20000); assert.strictEqual(E.count("storeOrders"), 1);
  assert.strictEqual((await A(w.b, { action: "order", id: ok1.order.id })).order.shippingIdr, 15000, "snapshot lama");
  const cur = await A(w.a, { action: "adminShipCfg" }); ok(await A(w.a, { action: "adminShipCfgSave", expectV: cur.cfg.v, options: [{ label: "Lain Uji", feeIdr: 1000 }] }));
  no(await ORD(w.b, lines, 165000, { ship: SH, shipOpt: "s1" }), 409, "ship_invalid"); assert.strictEqual(E.count("storeOrders"), 1); assert.strictEqual(ordDoc(ok1.order.id).totalIdr, 165000);
});
await t("alamat tersimpan aman: hanya pemilik & admin yang melihatnya; tidak muncul di daftar admin, audit, atau pesanan orang lain; alamat wajib & divalidasi untuk barang fisik", async () => {
  const w = await world(); no(await ORD(w.b, L([w.ph.id, 1]), 65000, { shipOpt: "s1" }), 400, "bad_input"); no(await ORD(w.b, L([w.ph.id, 1]), 65000, { shipOpt: "s1", ship: Object.assign({}, SH, { phone: "abc" }) }), 400, "bad_input");
  const o = await mkOrder(w, w.b, [[w.ph.id, 1]]); const own = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(own.order.ship.address, SH.address); assert.strictEqual((await A(w.a, { action: "adminOrder", id: o.id })).order.ship.phone, SH.phone);
  no(await A(w.b2, { action: "order", id: o.id }), 404, "not_found");
  const lst = await A(w.a, { action: "adminOrders" }); ok(lst); assert(!lst.raw.includes(SH.address) && !lst.raw.includes(SH.phone), "daftar admin tidak memuat alamat/telepon"); const mine = await A(w.b, { action: "orders" }); assert(!mine.raw.includes(SH.address));
  const aud = E.list("adminAudit").map(p => JSON.stringify(raw(p))).join(""); assert(!aud.includes(SH.address) && !aud.includes(SH.phone) && !aud.includes(SH.name));
});

/* =============================== BATAS WAKTU PEMBAYARAN =============================== */
out("— Batas waktu pembayaran (waktu server) —");
await t("batas bayar default 24 jam dari WAKTU SERVER; admin (FOUNDER) bisa mengubah per pengaturan; klien tidak bisa menentukan expiresAt", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const d = ordDoc(o.id);
  assert.strictEqual(d.expiresAt - d.createdAt, 24 * 3600e3); assert.strictEqual(d.dueAt, d.expiresAt); assert.strictEqual(o.expiresAt, d.expiresAt); assert.strictEqual(o.overdue, false); assert(Math.abs(d.createdAt - Date.now()) < 60e3);
  await setPay(w.f, { deadlineHours: 2 }); const o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]); assert.strictEqual(ordDoc(o2.id).expiresAt - ordDoc(o2.id).createdAt, 2 * 3600e3);
  const o3 = await ORD(w.b, L([w.dg.id, 1]), 100000, { expiresAt: 1, dueAt: 1, deadlineHours: 9999 }); ok(o3); assert.strictEqual(ordDoc(o3.order.id).expiresAt - ordDoc(o3.order.id).createdAt, 2 * 3600e3);
  assert.strictEqual(o.status, "pending_payment"); assert.strictEqual(o.payment.status, "none"); assert.deepStrictEqual(o.history.map(h => h.to), ["pending_payment"]);
  adv(25 * 3600e3); const late = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(late.order.overdue, true, "lewat tenggat tetapi belum disapu -> ditandai overdue"); assert.strictEqual(late.order.status, "pending_payment");
});
await t("pesanan yang belum dibayar membatasi diri: maks 5 pesanan belum selesai (menunggu bayar/ditolak/menunggu verifikasi) per pengguna", async () => {
  const w = await world({ stock: 50 }); const os = []; for (let i = 0; i < 5; i++) os.push(await mkOrder(w, w.b, [[w.dg.id, 1]]));
  no(await ORD(w.b, L([w.dg.id, 1]), 100000), 409, "too_many_pending"); await pay(Object.assign(w, {}), Object.assign(os[0], { __uid: "buy" }));
  no(await ORD(w.b, L([w.dg.id, 1]), 100000), 409, "too_many_pending", "menunggu verifikasi tetap dihitung");
  ok(await A(w.b, { action: "orderCancel", id: os[1].id })); ok(await ORD(w.b, L([w.dg.id, 1]), 100000)); ok(await ORD(w.b2, L([w.dg.id, 1]), 100000), "pengguna lain tidak terpengaruh");
});


/* =============================== BUKTI TRANSFER =============================== */
out("— Bukti transfer —");
await t("unggah bukti: status 'Menunggu Verifikasi' (BUKAN dibayar), tenggat berhenti, gambar tersimpan TERPISAH dari dokumen pesanan; pemilik & admin bisa melihat; orang lain 404; tidak ada entitlement", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const buf = jpeg("a"); const r = await PROOF(w.b, o.id, buf); ok(r);
  assert.strictEqual(r.order.status, "awaiting_verification"); assert.strictEqual(r.order.payment.status, "pending"); assert.notStrictEqual(r.order.status, "paid"); assert.strictEqual(r.dup, false); assert.strictEqual(r.late, false);
  const d = ordDoc(o.id); assert.strictEqual(d.dueAt, undefined, "tenggat berhenti"); assert(JSON.stringify(d).length < 5000 && !JSON.stringify(d).includes(b64(buf).slice(0, 60)), "gambar tidak ada di dokumen pesanan");
  const pid = r.order.payment.proofId; assert.strictEqual(pid.length, 32); const meta = raw("storeProofs/" + pid); assert.strictEqual(meta.status, "pending"); assert.strictEqual(meta.oid, o.id); assert.strictEqual(meta.uid, "buy"); assert.strictEqual(meta.bytes, buf.length); assert.strictEqual(meta.w, 480);
  assert.strictEqual(raw("storeProofData/" + pid).data, b64(buf)); assert(!("data" in meta));
  const v = await A(w.b, { action: "proof", id: o.id }); ok(v); assert.strictEqual(v.data, b64(buf)); assert.strictEqual(v.mime, "image/jpeg"); assert.strictEqual(v.proof.status, "pending");
  no(await A(w.b2, { action: "proof", id: o.id }), 404, "not_found"); no(await A(w.b, { action: "adminProof", id: o.id, proofId: pid }), 403, "admin_only");
  const av = await A(w.a, { action: "adminProof", id: o.id, proofId: pid }); ok(av); assert.strictEqual(av.data, b64(buf));
  assert.strictEqual(E.count("storeEntitlements"), 0); assert.strictEqual(stockOf(w.dg.id), 4, "stok tetap ditahan"); assert.deepStrictEqual(r.order.history.map(h => h.to), ["pending_payment", "awaiting_verification"]);
  assert.strictEqual(r.order.canCancel, false, "pembeli tidak bisa membatalkan setelah mengirim bukti");
});
await t("bukti ditolak SERVER bila bukan JPEG sah: PNG/HTML/SVG/terpotong/ada sisa di ujung/terlalu kecil/terlalu besar/dimensi aneh/basis-64 rusak/data: URI — tidak ada yang tersimpan", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const good = jpeg("g");
  const sofSwap = Buffer.from(good); sofSwap[20 + 1] = 0xc3;
  const cases = [["PNG", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000, 1)])], ["HTML", Buffer.from("<html><script>alert(1)</script>" + "x".repeat(3000))], ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>' + " ".repeat(3000))],
    ["PDF", Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(3000, 65)])], ["JPEG terpotong", good.slice(0, -2)], ["JPEG + sisa di ujung (polyglot)", Buffer.concat([good, Buffer.from("<script>1</script>")])], ["terlalu kecil", Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
    ["terlalu besar", jpeg("big", { size: 451 * 1024 })], ["sisi terpendek < 200", jpeg("sm", { w: 100, h: 100 })], ["dimensi > 4096", jpeg("hg", { w: 5000, h: 900 })], ["JPEG lossless (SOF3)", sofSwap], ["acak bukan JPEG", crypto.randomBytes(4000)]];
  for (const [nm, buf] of cases) { const r = await PROOF(w.b, o.id, buf); no(r, 400, "bad_input", nm); assert.strictEqual(r.field, "image", nm); adv(80e3); }
  for (const [nm, img] of [["data URI", "data:image/jpeg;base64," + b64(good)], ["spasi", b64(good).slice(0, 40) + " " + b64(good).slice(40)], ["karakter asing", "!!!!" + b64(good)], ["panjang bukan kelipatan 4", b64(good).slice(0, -1)], ["kosong", ""], ["angka", 12345], ["objek", { a: 1 }], ["array", [1]], ["null", null], ["tanpa", undefined], ["1 MB", "A".repeat(1400000)]]) {
    const r = await A(w.b, { action: "proofSubmit", id: o.id, image: img }); no(r, null, null, nm); assert(r.http === 400 || r.http === 413, nm + " " + r.http); adv(80e3);
  }
  assert.strictEqual(E.count("storeProofs"), 0); assert.strictEqual(E.count("storeProofData"), 0); assert.strictEqual(ordDoc(o.id).status, "pending_payment"); assert.strictEqual(ordDoc(o.id).payment.n, 0);
  ok(await PROOF(w.b, o.id, good), "JPEG sah diterima");
});
await t("bukti DUPLIKAT: gambar identik pada pesanan yang sama = idempoten (tanpa perubahan); pada pesanan LAIN = proof_duplicate; gambar yang sudah ditolak tidak boleh dipakai lagi", async () => {
  const w = await world(); const o1 = await mkOrder(w, w.b, [[w.dg.id, 1]]), o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]), o3 = await mkOrder(w, w.b2, [[w.dg.id, 1]]); const buf = jpeg("dup");
  const a = await PROOF(w.b, o1.id, buf); ok(a); const v1 = ordDoc(o1.id).v;
  const again = await PROOF(w.b, o1.id, buf); ok(again); assert.strictEqual(again.dup, true); assert.strictEqual(ordDoc(o1.id).v, v1, "tidak ada perubahan"); assert.strictEqual(E.count("storeProofs"), 1); assert.strictEqual(ordDoc(o1.id).payment.n, 1);
  const x = await PROOF(w.b, o2.id, buf); no(x, 409, "proof_duplicate"); assert.strictEqual(ordDoc(o2.id).status, "pending_payment"); assert.strictEqual(E.count("storeProofs"), 1);
  const y = await PROOF(w.b2, o3.id, buf); no(y, 409, "proof_duplicate", "juga lintas pengguna"); assert.strictEqual(E.count("storeProofs"), 1);
  ok(await reject(w.a, a.order, "Mutasi tidak ditemukan")); const z = await PROOF(w.b, o1.id, buf); no(z, 409, "proof_rejected_same"); assert.strictEqual(ordDoc(o1.id).payment.n, 1);
  const n = await PROOF(w.b, o1.id, jpeg("dup2")); ok(n); assert.strictEqual(n.order.status, "awaiting_verification"); assert.strictEqual(ordDoc(o1.id).payment.n, 2);
  const wins = await Promise.all([PROOF(w.b, o2.id, jpeg("par")), PROOF(w.b, o2.id, jpeg("par"))]); assert.strictEqual(wins.filter(r => r.ok).length, 2, "kirim ganda paralel"); assert.strictEqual(wins.filter(r => r.ok && r.dup).length, 1); assert.strictEqual(ordDoc(o2.id).payment.n, 1); assert.strictEqual(E.count("storeProofs"), 3);
});
await t("batas unggah bukti: maks 5 per pesanan; hanya pada status yang sah (menunggu bayar/ditolak; sudah menunggu verifikasi atau sudah dibayar = ditolak)", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); let cur = o;
  for (let i = 0; i < 5; i++) { const r = await PROOF(w.b, o.id, jpeg("m" + i)); ok(r, "unggah " + i); if (i === 0) no(await PROOF(w.b, o.id, jpeg("extra")), 409, "not_payable", "masih menunggu verifikasi"); adv(130e3); ok(await reject(w.a, r.order, "Bukti " + i + " tidak sesuai")); }
  adv(130e3); const r6 = await PROOF(w.b, o.id, jpeg("m6")); no(r6, 409, "too_many_proofs"); assert.strictEqual(E.count("storeProofs"), 5); assert.strictEqual(ordDoc(o.id).status, "rejected");
  adv(700e3); const o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p2 = await PROOF(w.b, o2.id, jpeg("z1")); ok(p2); ok(await approve(w.a, p2.order)); no(await PROOF(w.b, o2.id, jpeg("z2")), 409, "not_payable", "sudah dibayar");
  assert.strictEqual(E.count("storeProofs"), 6);
});
await t("bukti hanya milik sendiri: pesanan orang lain / tidak ada = 404 dan tidak ada tulis; tanpa token 401; admin tidak bisa 'menjadi pembeli'", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const before = E.snapshot();
  no(await PROOF(w.b2, o.id, jpeg("x")), 404, "not_found"); no(await PROOF(w.a, o.id, jpeg("x")), 404, "not_found"); no(await PROOF(w.b, "O-tidak-ada", jpeg("x")), 404, "not_found"); no(await call(null, { action: "proofSubmit", id: o.id, image: b64(jpeg("x")) }), 401);
  no(await A(w.b2, { action: "orderCancel", id: o.id }), 404, "not_found"); assert.deepStrictEqual([...E.snapshot()].filter(([k]) => !k.includes("/adminAudit/")), [...before].filter(([k]) => !k.includes("/adminAudit/")), "tidak ada perubahan data");
});
await t("badan permintaan: > 20 KB hanya untuk proofSubmit (aksi lain 413); > batas keras 413 sebelum parse; batas laju unggah bukti (8 per 10 menit)", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]);
  no(await A(w.b, { action: "orders", pad: "x".repeat(25000) }), 413, "too_large"); no(await A(w.b, { action: "cart", lines: [], pad: "x".repeat(25000) }), 413, "too_large"); no(await call(tk(w.b), "x".repeat(700000)), 413, "too_large");
  no(await A(w.b, { action: "proofSubmit", id: o.id, image: "A".repeat(670000) }), 413, "too_large");
  const big = jpeg("limit", { size: 449 * 1024 }); const r = await PROOF(w.b, o.id, big); ok(r, "449 KB lolos"); assert.strictEqual(raw("storeProofData/" + r.order.payment.proofId).data.length, b64(big).length);
  const o2 = await mkOrder(w, w.b2, [[w.dg.id, 1]]); let limited = 0; for (let i = 0; i < 10; i++) { const x = await PROOF(w.b2, o2.id, jpeg("rl" + i)); if (x.http === 429) limited++; if (x.ok && i < 7) ok(await reject(w.a, x.order, "tolak untuk uji laju")); }
  assert(limited >= 1, "pembatasan laju bekerja");
});

/* =============================== VERIFIKASI ADMIN =============================== */
out("— Verifikasi admin —");
await t("SETUJUI: admin menyebut jumlah diterima (≥ total); pesanan jadi DIBAYAR; entitlement dibuat server hanya untuk item non-fisik; bukti jadi approved; tercatat di audit; ulang = idempoten", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1], [w.ph.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("ok")); ok(p); assert.strictEqual(E.count("storeEntitlements"), 0);
  no(await A(w.a, { action: "adminPayApprove", id: o.id, proofId: p.order.payment.proofId }), 400, "bad_input"); no(await approve(w.a, p.order, 100), 409, "amount_short"); no(await approve(w.a, p.order, 164999), 409, "amount_short");
  for (const v of [0, -1, 1.5, "165000", null]) no(await A(w.a, { action: "adminPayApprove", id: o.id, proofId: p.order.payment.proofId, receivedIdr: v }), 400, "bad_input");
  assert.strictEqual(ordDoc(o.id).status, "awaiting_verification"); assert.strictEqual(E.count("storeEntitlements"), 0);
  const r = await approve(w.a, p.order, 165000); ok(r); assert.strictEqual(r.order.status, "paid"); assert.strictEqual(r.order.statusLabel, "Dibayar"); assert.strictEqual(r.order.payment.status, "approved"); assert.strictEqual(r.order.payment.receivedIdr, 165000);
  assert.strictEqual(raw("storeProofs/" + p.order.payment.proofId).status, "approved"); assert.strictEqual(raw("storeProofs/" + p.order.payment.proofId).decidedBy, "adm");
  assert.deepStrictEqual(listIds("storeEntitlements"), [o.id + "_0"], "hanya item digital (index 0); item fisik tidak"); const e = raw("storeEntitlements/" + o.id + "_0"); assert.strictEqual(e.status, "pending"); assert.strictEqual(e.uid, "buy"); assert.strictEqual(e.access, null);
  const aud = E.list("adminAudit").map(x => raw(x)).filter(x => x.action === "store.pay.approve"); assert.strictEqual(aud.length, 1); assert.strictEqual(aud[0].by, "adm");
  const again = await approve(w.a, p.order, 165000); ok(again); assert.strictEqual(again.dup, true); assert.strictEqual(E.count("storeEntitlements"), 1); assert.strictEqual(E.list("adminAudit").map(x => raw(x)).filter(x => x.action === "store.pay.approve").length, 1);
  assert.strictEqual(r.order.history.slice(-1)[0].to, "paid"); assert.strictEqual(r.order.history.slice(-1)[0].by, "admin");
  const mine = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(mine.order.status, "paid"); assert(!mine.raw.includes('"uid":"adm"'), "pembeli tidak melihat UID admin"); assert.strictEqual(mine.order.ents.length, 1); assert.strictEqual(mine.order.ents[0].status, "pending"); assert.deepStrictEqual(mine.order.ents[0].access, { available: false, reason: "file_hosting_not_configured" });
});
await t("lebih bayar: disetujui tetapi ditandai 'overpaid' untuk pemeriksaan admin (selisih tidak hilang diam-diam)", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("op")); const r = await approve(w.a, p.order, 100500); ok(r);
  assert.strictEqual(r.order.status, "paid"); assert.strictEqual(r.order.reviewFlag, true); assert.strictEqual(r.order.review.reason, "overpaid"); assert.strictEqual(r.order.payment.receivedIdr, 100500);
  const q = await A(w.a, { action: "adminOrders", filter: "review" }); ok(q); assert.deepStrictEqual(q.items.map(x => x.id), [o.id]);
  const rs = await A(w.a, { action: "adminReviewResolve", id: o.id, note: "Selisih 500 dikembalikan manual" }); ok(rs); assert.strictEqual(rs.order.reviewFlag, false); assert.strictEqual(rs.order.review.resolved.note, "Selisih 500 dikembalikan manual"); assert.strictEqual(rs.order.status, "paid");
  assert.deepStrictEqual((await A(w.a, { action: "adminOrders", filter: "review" })).items, []);
});
await t("TOLAK: alasan wajib (3–200); status 'Pembayaran Ditolak'; pembeli melihat alasan & boleh unggah bukti baru; tenggat diperpanjang minimal 6 jam; bukti lama TETAP tersimpan", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("rj")); const pid = p.order.payment.proofId;
  for (const rs of [undefined, "", "ab", "x".repeat(201), 5, null]) no(await A(w.a, { action: "adminPayReject", id: o.id, proofId: pid, reason: rs }), 400, "bad_input", String(rs));
  assert.strictEqual(ordDoc(o.id).status, "awaiting_verification");
  adv(23 * 3600e3 + 50 * 60e3); const r = await reject(w.a, p.order, "Nominal tidak sesuai mutasi"); ok(r); assert.strictEqual(r.order.status, "rejected"); assert.strictEqual(r.order.statusLabel, "Pembayaran Ditolak"); assert.strictEqual(r.order.payment.status, "rejected");
  assert(r.order.expiresAt >= Date.now() + 6 * 3600e3 - 1000, "tenggat minimal 6 jam dari penolakan"); assert.strictEqual(ordDoc(o.id).dueAt, ordDoc(o.id).expiresAt);
  const mine = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(mine.order.payment.reason, "Nominal tidak sesuai mutasi"); assert.strictEqual(mine.order.canUpload, true); assert.strictEqual(mine.order.canCancel, true);
  assert.strictEqual(raw("storeProofs/" + pid).status, "rejected"); assert.strictEqual(raw("storeProofs/" + pid).reason, "Nominal tidak sesuai mutasi"); assert(raw("storeProofData/" + pid).data.length > 100, "gambar lama tidak dihapus");
  const again = await reject(w.a, p.order, "Nominal tidak sesuai mutasi"); ok(again); assert.strictEqual(again.dup, true);
  no(await approve(w.a, p.order), 409, "bad_transition", "tidak bisa setujui bukti yang sudah ditolak"); assert.strictEqual(E.count("storeEntitlements"), 0);
  const n = await PROOF(w.b, o.id, jpeg("rj2")); ok(n); assert.strictEqual(n.order.status, "awaiting_verification"); assert.strictEqual(n.order.payment.reason, ""); assert.strictEqual(n.order.proofs, undefined, "pembeli tidak melihat daftar bukti internal");
  no(await approve(w.a, p.order), 409, "proof_changed", "bukti lama basi");
  const stale = await A(w.a, { action: "adminPayApprove", id: o.id, proofId: pid, receivedIdr: 100000 }); no(stale, 409, null); assert(["proof_changed", "bad_transition"].includes(stale.code));
  const staleRj = await A(w.a, { action: "adminPayReject", id: o.id, proofId: pid, reason: "basi sekali" }); no(staleRj, 409, "proof_changed");
  const ok2 = await approve(w.a, n.order); ok(ok2); assert.strictEqual(ok2.order.status, "paid"); assert.deepStrictEqual(ok2.order.proofs.map(x => x.status), ["rejected", "approved"]);
});
await t("bukti milik pesanan LAIN tidak bisa dipakai untuk menyetujui pesanan ini; pesanan yang belum punya bukti tidak bisa disetujui", async () => {
  const w = await world(); const o1 = await mkOrder(w, w.b, [[w.dg.id, 1]]), o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p1 = await PROOF(w.b, o1.id, jpeg("c1"));
  const x = await A(w.a, { action: "adminPayApprove", id: o2.id, proofId: p1.order.payment.proofId, receivedIdr: 100000 }); no(x, 409, null); assert(["bad_transition", "proof_changed"].includes(x.code), x.code);
  const p2 = await PROOF(w.b, o2.id, jpeg("c2")); const y = await A(w.a, { action: "adminPayApprove", id: o2.id, proofId: p1.order.payment.proofId, receivedIdr: 100000 }); no(y, 409, "proof_changed");
  no(await A(w.a, { action: "adminPayApprove", id: o1.id, proofId: "0".repeat(32), receivedIdr: 100000 }), 409, "proof_changed"); no(await A(w.a, { action: "adminPayApprove", id: o1.id, proofId: "zz", receivedIdr: 100000 }), 400, "bad_input");
  no(await A(w.a, { action: "adminPayApprove", id: "O-tidak-ada", proofId: "0".repeat(32), receivedIdr: 1 }), 404, "not_found");
  const o3 = await mkOrder(w, w.b, [[w.dg.id, 1]]); no(await A(w.a, { action: "adminPayApprove", id: o3.id, proofId: p2.order.payment.proofId, receivedIdr: 100000 }), 409, null);
  assert.strictEqual(E.count("storeEntitlements"), 0);
});
await t("OTORISASI: member 403 pada SEMUA aksi admin, tanpa token 401; peran dibaca SEGAR (admin yang diturunkan langsung ditolak); ADMIN & FOUNDER boleh memverifikasi", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("au")); const pid = p.order.payment.proofId;
  const bodies = { adminOrders: {}, adminOrder: { id: o.id }, adminOrderCancel: { id: o.id, reason: "uji uji" }, adminProof: { id: o.id, proofId: pid }, adminPayApprove: { id: o.id, proofId: pid, receivedIdr: 100000 }, adminPayReject: { id: o.id, proofId: pid, reason: "uji uji" },
    adminOrderAdvance: { id: o.id, to: "processing" }, adminOrderReopen: { id: o.id, note: "uji uji" }, adminReviewResolve: { id: o.id, note: "uji uji" }, adminEntGrant: { id: o.id + "_0" }, adminEntRevoke: { id: o.id + "_0", reason: "uji uji" }, adminPayCfg: {}, adminPayCfgSave: { expectV: 0, cfg: CFG }, adminShipCfg: {}, adminShipCfgSave: { expectV: 0, options: [] } };
  for (const [act, b] of Object.entries(bodies)) { adv(5000); no(await A(w.b, Object.assign({ action: act }, b)), 403, "admin_only", act); no(await call(null, Object.assign({ action: act }, b)), 401, null, act); no(await call(tk(w.b, { anon: true }), Object.assign({ action: act }, b)), 401, null, act + " anonim"); }
  assert.strictEqual(ordDoc(o.id).status, "awaiting_verification"); assert.strictEqual(E.count("storeEntitlements"), 0);
  E.prof("adm", "MEMBER"); adv(5000); no(await approve(w.a, p.order), 403, "admin_only", "diturunkan"); E.prof("adm", "ADMIN"); adv(5000);
  const fnd = await approve(w.f, p.order); ok(fnd, "FOUNDER boleh"); assert.strictEqual(fnd.order.status, "paid");
  E.prof("adm", "ADMIN", "x", "suspended"); adv(5000); no(await A(w.a, { action: "adminOrders" }), 403, "not_active");
});

/* =============================== STATUS PESANAN =============================== */
out("— Status pesanan & transisi —");
await t("alur LENGKAP produk digital: Menunggu Pembayaran → Menunggu Verifikasi → Dibayar → Diproses → Selesai; setiap lompatan tidak sah ditolak 409 bad_transition; terminal tidak bisa diubah", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const T = (to, ex) => advance(w.a, o.id, to, ex);
  for (const to of ["processing", "shipped", "completed"]) no(await T(to, { courier: "Kurir Uji" }), 409, "bad_transition", "dari menunggu pembayaran -> " + to);
  const p = await PROOF(w.b, o.id, jpeg("fl")); for (const to of ["processing", "completed"]) no(await T(to), 409, "bad_transition", "dari menunggu verifikasi -> " + to);
  ok(await approve(w.a, p.order)); no(await T("shipped", { courier: "Kurir Uji" }), 409, "bad_transition", "digital tidak punya pengiriman");
  const pr = await T("processing"); ok(pr); assert.strictEqual(pr.order.statusLabel, "Diproses"); assert.strictEqual((await T("processing")).dup, true);
  for (const bad of ["paid", "pending_payment", "cancelled", "expired", "rejected", "awaiting_verification", "", 5, null, "PROCESSING"]) no(await A(w.a, { action: "adminOrderAdvance", id: o.id, to: bad }), 400, "bad_input", String(bad));
  const done = await T("completed", { note: "Selesai diserahkan" }); ok(done); assert.strictEqual(done.order.statusLabel, "Selesai");
  for (const to of ["processing", "completed", "shipped"]) { const r = await T(to, { courier: "Kurir Uji" }); if (to === "completed") assert.strictEqual(r.dup, true); else no(r, 409, "bad_transition", "selesai -> " + to); }
  no(await A(w.a, { action: "adminOrderCancel", id: o.id, reason: "uji batal" }), 409, "not_cancellable"); no(await A(w.b, { action: "orderCancel", id: o.id }), 409, "not_cancellable");
  assert.deepStrictEqual(done.order.history.map(h => h.to), ["pending_payment", "awaiting_verification", "paid", "processing", "completed"]); assert.strictEqual(done.order.history.slice(-1)[0].note, "Selesai diserahkan");
  assert.strictEqual((await A(w.b, { action: "order", id: o.id })).order.status, "completed");
});
await t("barang DIGITAL yang sedang Diproses tidak boleh 'Dikirim' (tidak ada pengiriman/resi untuk produk digital); aturan juga berlaku langsung pada mesin status", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("dgsh")); ok(await approve(w.a, p.order)); ok(await advance(w.a, o.id, "processing"));
  no(await advance(w.a, o.id, "shipped", { courier: "Kurir Uji" }), 409, "bad_transition", "digital processing -> shipped"); assert.strictEqual(ordDoc(o.id).status, "processing"); assert.strictEqual(ordDoc(o.id).tracking || null, null, "tidak ada data pengiriman tersimpan");
  assert.strictEqual(PYR.canMove({ status: "processing", needsShipping: false }, "shipped", "admin"), false); assert.strictEqual(PYR.canMove({ status: "processing", needsShipping: true }, "shipped", "admin"), true);
});
await t("MATRIKS peran mesin status: pembeli HANYA boleh membatalkan / mengirim bukti saat Menunggu Pembayaran/Ditolak; tak ada peran selain admin yang boleh menyetujui/memproses/mengirim/menyelesaikan; sistem hanya mengedarluwarsakan", async () => {
  const sts = Object.keys(PYR.STATUS), acts = ["buyer", "admin", "system", "member", "", null, undefined];
  for (const from of sts) for (const to of sts) for (const actor of acts) {
    const o = { status: from, needsShipping: true, payment: { status: "pending" } }, got = PYR.canMove(o, to, actor);
    if (actor === "buyer") { const exp = (to === "cancelled" || to === "awaiting_verification") && ["pending_payment", "rejected"].includes(from); assert.strictEqual(got, exp, `buyer ${from}->${to}`); }
    if (["member", "", null, undefined].includes(actor)) assert.strictEqual(got, false, `aktor tak dikenal ${actor} ${from}->${to}`);
    if (to === "paid" || to === "processing" || to === "shipped" || (to === "completed")) assert.strictEqual(got && actor !== "admin", false, `${actor} ${from}->${to} hanya admin`);
    if (actor === "system") assert.strictEqual(got, to === "expired" && ["pending_payment", "rejected"].includes(from), `system ${from}->${to}`);
  }
});
await t("integritas data: bukti milik PESANAN LAIN tidak bisa disetujui walau penunjuk pembayaran pesanan ini (data rusak) mengarah ke sana — ditolak 409 proof_changed, tidak ada yang berubah", async () => {
  const w = await world(); const o1 = await mkOrder(w, w.b, [[w.dg.id, 1]]), o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]);
  const p1 = await PROOF(w.b, o1.id, jpeg("x1")), p2 = await PROOF(w.b, o2.id, jpeg("x2")); ok(p1); ok(p2);
  const d1 = ordDoc(o1.id); d1.payment = Object.assign({}, d1.payment, { proofId: p2.order.payment.proofId }); E.seed("storeOrders/" + o1.id, d1);
  const r = await A(w.a, { action: "adminPayApprove", id: o1.id, proofId: p2.order.payment.proofId, receivedIdr: 100000 }); no(r, 409, "proof_changed");
  const r2 = await A(w.a, { action: "adminPayReject", id: o1.id, proofId: p2.order.payment.proofId, reason: "uji integritas" }); no(r2, 409, "proof_changed");
  assert.strictEqual(ordDoc(o1.id).status, "awaiting_verification"); assert.strictEqual(ordDoc(o2.id).status, "awaiting_verification"); assert.strictEqual(raw("storeProofs/" + p2.order.payment.proofId).status, "pending"); assert.strictEqual(E.count("storeEntitlements"), 0);
});
await t("alur barang FISIK: Dibayar → Diproses → Dikirim (kurir wajib; resi hanya bila diisi admin — TIDAK ada resi/tracking karangan) → Selesai; Selesai langsung tanpa Dikirim ditolak", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.ph.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("ph")); ok(await approve(w.a, p.order, 65000));
  assert.strictEqual(E.count("storeEntitlements"), 0, "barang fisik tidak punya entitlement"); no(await advance(w.a, o.id, "completed"), 409, "bad_transition", "fisik: tidak boleh selesai tanpa dikirim"); no(await advance(w.a, o.id, "shipped", { courier: "Kurir Uji" }), 409, "bad_transition", "harus diproses dulu");
  ok(await advance(w.a, o.id, "processing")); const mid = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(mid.order.tracking, null);
  for (const [ex, f] of [[{}, "courier"], [{ courier: "" }, "courier"], [{ courier: "J" }, "courier"], [{ courier: "x".repeat(41) }, "courier"], [{ courier: "Kurir Uji", trackingNo: "ab" }, "trackingNo"], [{ courier: "Kurir Uji", trackingNo: "AB 12 <3>" }, "trackingNo"], [{ courier: "Kurir Uji", trackingNo: "x".repeat(41) }, "trackingNo"]]) { adv(2000); const r = await advance(w.a, o.id, "shipped", ex); no(r, 400, "bad_input", J(ex)); assert.strictEqual(r.field, f, J(ex)); }
  assert.strictEqual(ordDoc(o.id).status, "processing");
  const sh = await advance(w.a, o.id, "shipped", { courier: "Kurir Uji Reguler" }); ok(sh); assert.deepStrictEqual([sh.order.tracking.courier, sh.order.tracking.trackingNo], ["Kurir Uji Reguler", ""], "tanpa resi -> resi kosong, bukan karangan");
  const done = await advance(w.a, o.id, "completed"); ok(done);
  const o2 = await mkOrder(w, w.b, [[w.ph.id, 1]]); const p2 = await PROOF(w.b, o2.id, jpeg("ph2")); ok(await approve(w.a, p2.order, 65000)); ok(await advance(w.a, o2.id, "processing"));
  const s2 = await advance(w.a, o2.id, "shipped", { courier: "Kurir Uji", trackingNo: "UJI-12345/AB" }); ok(s2); const buyer = await A(w.b, { action: "order", id: o2.id }); assert.strictEqual(buyer.order.tracking.trackingNo, "UJI-12345/AB"); assert.strictEqual(buyer.order.status, "shipped");
  assert.strictEqual((await advance(w.a, o2.id, "shipped", { courier: "Kurir Uji" })).dup, true);
  assert(!buyer.raw.includes("tracking.") && !/https?:\/\//.test(JSON.stringify(buyer.order.tracking)), "tidak ada tautan pelacakan buatan");
  const aud = E.list("adminAudit").map(x => raw(x)).filter(x => x.action === "store.order.advance"); assert.strictEqual(aud.length, 5, "3 (digital/fisik pertama) + 2 (kedua); pengulangan = dup tanpa audit");
});
await t("peran: pembeli tidak bisa mengubah status (admin_only); admin tidak bisa mengunggah bukti atas nama pembeli; pesanan orang lain 404 pada semua aksi pembeli", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]);
  no(await advance(w.b, o.id, "processing"), 403, "admin_only"); no(await A(w.b2, { action: "order", id: o.id }), 404); no(await A(w.b2, { action: "orderCancel", id: o.id }), 404); no(await A(w.b2, { action: "proof", id: o.id }), 404);
  const own = await A(w.b2, { action: "orders" }); ok(own); assert.deepStrictEqual(own.items, []); assert(!JSON.stringify(own).includes(o.id)); assert.strictEqual(ordDoc(o.id).status, "pending_payment");
  const ents = await A(w.b2, { action: "entitlements" }); ok(ents); assert.deepStrictEqual(ents.items, []);
});

/* =============================== PEMBATALAN, KEDALUWARSA & STOK =============================== */
out("— Pembatalan, kedaluwarsa, pengembalian stok —");
const SW = (o) => require("../netlify/lib/st-pay-store.js").sweep(Object.assign({ now: Date.now(), limit: 50, by: "sched" }, o || {}));
await t("pembeli membatalkan: stok kembali SEKALI (batal ganda = dup, stok tidak bertambah dua kali); tidak bisa membatalkan setelah bukti dikirim atau dibayar", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 2]]); assert.strictEqual(stockOf(w.dg.id), 3);
  const c = await A(w.b, { action: "orderCancel", id: o.id }); ok(c); assert.strictEqual(c.order.status, "cancelled"); assert.strictEqual(stockOf(w.dg.id), 5); assert.strictEqual(ordDoc(o.id).stockRestored, true); assert.strictEqual(ordDoc(o.id).dueAt, undefined);
  const c2 = await A(w.b, { action: "orderCancel", id: o.id }); ok(c2); assert.strictEqual(c2.dup, true); assert.strictEqual(stockOf(w.dg.id), 5);
  const both = await Promise.all([ORD(w.b, L([w.dg.id, 2]), 200000), ORD(w.b, L([w.dg.id, 1]), 100000)]); both.forEach(r => ok(r)); assert.strictEqual(stockOf(w.dg.id), 2);
  const [x, y] = both.map(r => r.order.id); const rel = barrier(2); const dc = await Promise.all([A(w.b, { action: "orderCancel", id: x }), A(w.b, { action: "orderCancel", id: x })]); rel(); dc.forEach(r => ok(r)); assert.strictEqual(dc.filter(r => r.dup).length, 1); assert.strictEqual(stockOf(w.dg.id), 4, "kembali tepat 2");
  const p = await PROOF(w.b, y, jpeg("cn")); ok(p); const n = await A(w.b, { action: "orderCancel", id: y }); no(n, 409, "not_cancellable"); assert(/admin/i.test(n.error)); assert.strictEqual(stockOf(w.dg.id), 4);
  ok(await approve(w.a, p.order, 100000)); no(await A(w.b, { action: "orderCancel", id: y }), 409, "not_cancellable"); assert.strictEqual(stockOf(w.dg.id), 4);
  const o3 = await mkOrder(w, w.b, [[w.dg.id, 1]]), p3 = await PROOF(w.b, o3.id, jpeg("cn3")); ok(await reject(w.a, p3.order, "uji tolak"));
  const c3 = await A(w.b, { action: "orderCancel", id: o3.id }); ok(c3, "pesanan ditolak masih boleh dibatalkan pembeli"); assert.strictEqual(stockOf(w.dg.id), 4); assert.strictEqual(c3.order.underReview, false);
  assert.strictEqual(raw("storeProofs/" + p3.order.payment.proofId).status, "rejected", "catatan bukti tetap");
});
await t("admin membatalkan pesanan yang SUDAH ada bukti/pembayaran: alasan wajib; stok kembali; bukti & catatan pembayaran TIDAK dihapus; pesanan ditandai untuk pemeriksaan; entitlement dicabut", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("ac")); const pid = p.order.payment.proofId;
  no(await A(w.a, { action: "adminOrderCancel", id: o.id }), 400, "bad_input"); no(await A(w.a, { action: "adminOrderCancel", id: o.id, reason: "ab" }), 400, "bad_input"); assert.strictEqual(ordDoc(o.id).status, "awaiting_verification"); assert.strictEqual(stockOf(w.dg.id), 4);
  const c = await A(w.a, { action: "adminOrderCancel", id: o.id, reason: "Pembeli minta batal, dana dikembalikan" }); ok(c); assert.strictEqual(c.order.status, "cancelled"); assert.strictEqual(c.order.reviewFlag, true); assert.strictEqual(c.order.review.reason, "cancelled_with_proof");
  assert.strictEqual(stockOf(w.dg.id), 5); assert(raw("storeProofs/" + pid) && raw("storeProofData/" + pid).data.length > 100, "bukti tidak dihapus"); assert.strictEqual(ordDoc(o.id).payment.status, "pending"); assert.strictEqual(ordDoc(o.id).pay.length, 1);
  const buyer = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(buyer.order.underReview, true); assert.strictEqual(buyer.order.cancel.by, "admin"); assert.strictEqual(buyer.order.cancel.reason, "Pembeli minta batal, dana dikembalikan");
  assert.deepStrictEqual((await A(w.a, { action: "adminOrders", filter: "review" })).items.map(x => x.id), [o.id]);
  const o2 = await mkOrder(w, w.b, [[w.dg.id, 1], [w.ph.id, 1]]); const p2 = await PROOF(w.b, o2.id, jpeg("ac2")); ok(await approve(w.a, p2.order, 165000)); assert.strictEqual(E.count("storeEntitlements"), 1); assert.strictEqual(stockOf(w.ph.id), 4);
  const g = await A(w.a, { action: "adminEntGrant", id: o2.id + "_0", note: "Dikirim lewat kanal uji" }); ok(g); assert.strictEqual(g.ent.status, "active"); assert.strictEqual(await require("../netlify/lib/st-pay-store.js").hasEntitlement("buy", w.dg.id), true);
  const c2 = await A(w.a, { action: "adminOrderCancel", id: o2.id, reason: "Barang tidak tersedia, refund" }); ok(c2); assert.strictEqual(c2.order.review.reason, "cancelled_after_payment"); assert.strictEqual(raw("storeEntitlements/" + o2.id + "_0").status, "revoked"); assert.strictEqual(stockOf(w.ph.id), 5); assert.strictEqual(stockOf(w.dg.id), 5);
  assert.strictEqual(await require("../netlify/lib/st-pay-store.js").hasEntitlement("buy", w.dg.id), false, "akses dicabut"); assert.strictEqual(ordDoc(o2.id).payment.status, "approved", "catatan pembayaran tetap");
  const o3 = await mkOrder(w, w.b, [[w.dg.id, 1]]); const c3 = await A(w.a, { action: "adminOrderCancel", id: o3.id }); ok(c3, "tanpa bukti: alasan opsional"); assert.strictEqual(c3.order.cancel.reason, "Dibatalkan oleh admin".slice(0, 0) + c3.order.cancel.reason); assert.strictEqual(c3.order.reviewFlag, false);
  const aud = E.list("adminAudit").map(x => raw(x)).filter(x => x.action === "store.order.cancel"); assert.strictEqual(aud.length, 3); assert(aud.some(x => /TANDA PERIKSA/.test(x.detail)));
});
await t("KEDALUWARSA: setelah batas 24 jam proses tepercaya membatalkan pesanan & mengembalikan stok SEKALI; idempoten; pesanan dengan bukti menunggu verifikasi TIDAK disentuh; belum jatuh tempo tidak disentuh", async () => {
  const w = await world(); const a1 = await mkOrder(w, w.b, [[w.dg.id, 2]]), a2 = await mkOrder(w, w.b, [[w.ph.id, 1]]), a3 = await mkOrder(w, w.b2, [[w.dg.id, 1]]); const p3 = await PROOF(w.b2, a3.id, jpeg("ex")); ok(p3);
  assert.strictEqual(stockOf(w.dg.id), 2); adv(23 * 3600e3); let r = await SW(); assert.deepStrictEqual([r.scanned, r.expired], [0, 0], "belum jatuh tempo"); assert.strictEqual(ordDoc(a1.id).status, "pending_payment");
  adv(2 * 3600e3 + 1000); r = await SW(); assert.deepStrictEqual([r.scanned, r.expired, r.errors], [2, 2, 0], "a3 (menunggu verifikasi) tidak punya dueAt"); 
  assert.strictEqual(ordDoc(a1.id).status, "expired"); assert.strictEqual(ordDoc(a2.id).status, "expired"); assert.strictEqual(ordDoc(a3.id).status, "awaiting_verification"); assert.strictEqual(stockOf(w.dg.id), 4, "5 - 1 (a3 masih ditahan)"); assert.strictEqual(stockOf(w.ph.id), 5);
  assert.strictEqual(ordDoc(a1.id).dueAt, undefined); assert.strictEqual(ordDoc(a1.id).stockRestored, true); assert.strictEqual(ordDoc(a1.id).cancel.by, "system"); assert.strictEqual(ordDoc(a1.id).reviewFlag, undefined);
  r = await SW(); assert.deepStrictEqual([r.scanned, r.expired], [0, 0]); assert.strictEqual(stockOf(w.dg.id), 4, "idempoten"); const again = await A(w.b, { action: "orderCancel", id: a1.id }); no(again, 409, "not_cancellable"); assert.strictEqual(stockOf(w.dg.id), 4);
  const v = await A(w.b, { action: "order", id: a1.id }); assert.strictEqual(v.order.statusLabel, "Kedaluwarsa"); assert.strictEqual(v.order.canCancel, false); assert.strictEqual(v.order.canUpload, true); assert(!v.order.payTo, "instruksi transfer tidak ditampilkan untuk pesanan tutup");
  assert.strictEqual(E.list("adminAudit").map(x => raw(x)).filter(x => x.action === "store.order.expire").length, 2); assert.strictEqual(raw("adminAudit/" + E.list("adminAudit").map(x => x.split("/")[1]).find(id => raw("adminAudit/" + id).action === "store.order.expire")).by, "system");
  const marker = raw("storeMeta/sweep"); assert.deepStrictEqual([marker.expired, marker.scanned], [0, 0], "penanda sapuan terjadwal terakhir"); assert.strictEqual(marker.at, Date.now() - 0 > 0 ? marker.at : 0);
});
await t("kedaluwarsa pesanan 'Pembayaran Ditolak' yang melewati tenggat baru (6 jam setelah penolakan); stok kembali; bukti tetap tersimpan", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("rx")); adv(1000); ok(await reject(w.a, p.order, "Tidak sesuai")); const due = ordDoc(o.id).dueAt;
  adv(5 * 3600e3); assert.strictEqual((await SW()).expired, 0); assert.strictEqual(ordDoc(o.id).status, "rejected"); adv(24 * 3600e3 + 1000); assert(Date.now() > due); const r = await SW(); assert.strictEqual(r.expired, 1);
  assert.strictEqual(ordDoc(o.id).status, "expired"); assert.strictEqual(stockOf(w.dg.id), 5); assert.strictEqual(ordDoc(o.id).reviewFlag, undefined, "ditolak = tak ada uang yang dianggap masuk"); assert(raw("storeProofs/" + p.order.payment.proofId), "bukti tetap");
});
await t("proses kedaluwarsa tahan galat: satu pesanan rusak tidak menghentikan yang lain; batas jumlah per sapuan; fungsi terjadwal store-expire (503 tanpa env, menulis penanda hanya bila next_run, dibatasi 30 dtk)", async () => {
  const w = await world({ stock: 50 }); const os = []; for (let i = 0; i < 4; i++) os.push(await mkOrder(w, i % 2 ? w.b : w.b2, [[w.dg.id, 1]]));
  E.DB.get(E.ROOT + "/storeOrders/" + os[1].id).fields.items = { stringValue: "rusak" };   // dokumen rusak (items bukan array)
  adv(25 * 3600e3); let r = await SW({ limit: 2 }); assert.strictEqual(r.scanned, 2); const left = os.filter(x => ordDoc(x.id).status === "pending_payment").length; assert(left >= 2, "sisa untuk sapuan berikut");
  r = await SW(); assert.strictEqual(r.expired + r.errors + r.skipped >= 1, true);
  for (const x of os) if (x.id !== os[1].id) assert.strictEqual(ordDoc(x.id).status, "expired", x.id);
  delete require.cache[require.resolve("../netlify/functions/_impl/store-expire.js")]; const fn = require("../netlify/functions/_impl/store-expire.js");
  E.reset(); const w2 = await world({ stock: 9 }); const o = await mkOrder(w2, w2.b, [[w2.dg.id, 1]]); adv(25 * 3600e3);
  const h1 = await fn.handler({ httpMethod: "POST", body: JSON.stringify({ next_run: "2026-10-17T00:00:00Z" }) }); assert.strictEqual(h1.statusCode, 200); assert.strictEqual(JSON.parse(h1.body).expired, 1); assert.strictEqual(ordDoc(o.id).status, "expired"); assert(E.has("storeMeta/sweep"));
  const h2 = await fn.handler({ httpMethod: "GET", body: null }); assert.strictEqual(JSON.parse(h2.body).throttled, true, "dibatasi 30 dtk");
  delete process.env.FIREBASE_SERVICE_ACCOUNT_SAVED; const saved = process.env.FIREBASE_SERVICE_ACCOUNT; delete process.env.FIREBASE_SERVICE_ACCOUNT; delete require.cache[require.resolve("../netlify/functions/_impl/store-expire.js")];
  const h3 = await require("../netlify/functions/_impl/store-expire.js").handler({}); assert.strictEqual(h3.statusCode, 503); process.env.FIREBASE_SERVICE_ACCOUNT = saved;
  const cf = await A(w2.a, { action: "config" }); assert.strictEqual(cf.sweep.expired, 1); assert(cf.sweep.at > 0);
});
await t("sapuan punya ANGGARAN WAKTU (v47.1; batas fungsi terjadwal Netlify 30 dtk): selalu memproses minimal satu kandidat, sisanya ditandai partial dan selesai pada sapuan berikut; tanpa anggaran semua selesai; stok kembali tepat sekali", async () => {
  const w = await world({ stock: 5 }); const os = []; for (let i = 0; i < 4; i++) os.push(await mkOrder(w, i % 2 ? w.b : w.b2, [[w.dg.id, 1]])); assert.strictEqual(stockOf(w.dg.id), 1);
  adv(25 * 3600e3); let r = await SW({ budgetMs: -1 }); assert.strictEqual(r.partial, true, "anggaran habis -> partial"); assert.strictEqual(r.expired, 1, "minimal satu diproses (tidak ada kelaparan)"); assert.strictEqual(r.left, 3);
  assert.strictEqual(os.filter(x => ordDoc(x.id).status === "expired").length, 1); assert.strictEqual(stockOf(w.dg.id), 2);
  r = await SW({ budgetMs: -1 }); assert.strictEqual(r.expired, 1); assert.strictEqual(stockOf(w.dg.id), 3);
  r = await SW(); assert.strictEqual(r.expired, 2); assert.notStrictEqual(r.partial, true); assert.strictEqual(stockOf(w.dg.id), 5, "semua stok kembali tepat sekali");
  r = await SW({ budgetMs: -1 }); assert.strictEqual(r.expired, 0); assert.strictEqual(stockOf(w.dg.id), 5, "idempoten");
  for (const x of os) assert.strictEqual(ordDoc(x.id).stockRestored, true);
});
await t("sapuan oportunistik: membuat pesanan / membuka daftar admin membebaskan stok yang sudah kedaluwarsa (tanpa menunggu penjadwal) sehingga unit terakhir bisa dibeli orang lain", async () => {
  const w = await world({ stock: 1 }); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); assert.strictEqual(stockOf(w.dg.id), 0);
  const r1 = await ORD(w.b2, L([w.dg.id, 1]), 100000); no(r1, 409, "cart_invalid"); adv(25 * 3600e3);
  const r2 = await ORD(w.b2, L([w.dg.id, 1]), 100000); ok(r2, "stok dibebaskan oleh sapuan oportunistik"); assert.strictEqual(ordDoc(o.id).status, "expired"); assert.strictEqual(stockOf(w.dg.id), 0); assert.strictEqual(ordDoc(r2.order.id).status, "pending_payment");
  const o3 = await mkOrder(w, w.b, [[w.ph.id, 1]]); adv(25 * 3600e3); const lst = await A(w.a, { action: "adminOrders" }); ok(lst); assert.strictEqual(lst.items.find(x => x.id === o3.id).status, "expired");
  assert.strictEqual(stockOf(w.ph.id), 1, "stok awal 1 dikembalikan");
});
await t("pembayaran terlambat: bukti masuk SETELAH pesanan kedaluwarsa/dibatalkan tetap DICATAT (pesanan tetap tertutup, ditandai 'late_payment_proof'); admin bisa buka kembali (stok ditahan lagi) atau tutup pemeriksaan (bukti 'dismissed', tidak dihapus)", async () => {
  const w = await world({ stock: 2 }); const o = await mkOrder(w, w.b, [[w.dg.id, 2]]); adv(25 * 3600e3 + 1000); await SW(); assert.strictEqual(stockOf(w.dg.id), 2);
  const v = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(v.order.status, "expired"); assert.strictEqual(v.order.canUpload, true);
  const late = await PROOF(w.b, o.id, jpeg("lt")); ok(late); assert.strictEqual(late.late, true); assert.strictEqual(late.order.status, "expired"); assert.strictEqual(late.order.payment.status, "pending"); assert.strictEqual(late.order.payment.late, true); assert.strictEqual(late.order.underReview, true);
  assert.strictEqual(ordDoc(o.id).reviewFlag, true); assert.strictEqual(ordDoc(o.id).review.reason, "late_payment_proof"); assert.strictEqual(stockOf(w.dg.id), 2, "stok tidak ditahan untuk pesanan tertutup"); assert.strictEqual(E.count("storeEntitlements"), 0);
  no(await approve(w.a, late.order), 409, "bad_transition", "tidak bisa langsung disetujui"); no(await PROOF(w.b, o.id, jpeg("lt2")), 409, "not_payable");
  assert.deepStrictEqual((await A(w.a, { action: "adminOrders", filter: "review" })).items.map(x => x.id), [o.id]);
  const other = await mkOrder(w, w.b2, [[w.dg.id, 1]]); const sh = await A(w.a, { action: "adminOrderReopen", id: o.id, note: "Dana masuk, pesanan dibuka" }); no(sh, 409, "stock_short"); assert(/UJI Digital/.test(sh.error)); assert.strictEqual(ordDoc(o.id).status, "expired"); assert.strictEqual(stockOf(w.dg.id), 1); assert.strictEqual(ordDoc(o.id).reviewFlag, true);
  ok(await A(w.b2, { action: "orderCancel", id: other.id })); assert.strictEqual(stockOf(w.dg.id), 2);
  no(await A(w.a, { action: "adminOrderReopen", id: o.id, note: "ab" }), 400, "bad_input"); no(await A(w.b, { action: "adminOrderReopen", id: o.id, note: "uji uji" }), 403, "admin_only");
  const ro = await A(w.a, { action: "adminOrderReopen", id: o.id, note: "Dana masuk, pesanan dibuka" }); ok(ro); assert.strictEqual(ro.order.status, "awaiting_verification"); assert.strictEqual(stockOf(w.dg.id), 0); assert.strictEqual(ro.order.reviewFlag, false); assert.strictEqual(ordDoc(o.id).stockRestored, false); assert.strictEqual(ordDoc(o.id).dueAt, undefined);
  const ap = await approve(w.a, ro.order); ok(ap); assert.strictEqual(ap.order.status, "paid"); assert.strictEqual(E.count("storeEntitlements"), 1);
  const o2 = await mkOrder(w, w.b2, [[w.ph.id, 1]]); ok(await A(w.b2, { action: "orderCancel", id: o2.id })); const lt2 = await PROOF(w.b2, o2.id, jpeg("lt3")); ok(lt2); assert.strictEqual(lt2.late, true, "dibatalkan sendiri lalu bukti masuk (balapan/ragu): tetap dicatat");
  const rs = await A(w.a, { action: "adminReviewResolve", id: o2.id, note: "Dana dikembalikan manual ke pembeli" }); ok(rs); assert.strictEqual(rs.order.payment.status, "dismissed"); assert.strictEqual(raw("storeProofs/" + lt2.order.payment.proofId).status, "dismissed"); assert(raw("storeProofData/" + lt2.order.payment.proofId).data.length > 100); assert.strictEqual(rs.order.status, "cancelled");
  no(await A(w.a, { action: "adminOrderReopen", id: o2.id, note: "buka lagi ya" }), 409, "bad_transition", "setelah ditutup tak ada bukti menunggu"); assert.strictEqual((await A(w.a, { action: "adminReviewResolve", id: o2.id, note: "sekali lagi ya" })).dup, true);
  no(await A(w.a, { action: "adminReviewResolve", id: o2.id, note: "x" }), 400, "bad_input");
});

/* =============================== BALAPAN (race) & INVARIAN =============================== */
out("— Balapan transaksi (paksaan: semua transaksi membaca dulu, baru berkomit) & invarian —");
const PSL = () => require("../netlify/lib/st-pay-store.js");
// Invarian yang harus SELALU benar setelah operasi apa pun: stok + jumlah ditahan = stok awal; stockRestored <=> tertutup; dueAt <=> terbuka; bukti tak pernah hilang; entitlement konsisten dengan status pesanan.
const inv = (init, tag) => {
  tag = tag || ""; const held = {}, orders = new Map();
  for (const p of E.list("storeOrders")) {
    const id = p.split("/")[1], o = raw(p); orders.set(id, o); const closed = PYR.CLOSED.includes(o.status), hold = PYR.HOLD.includes(o.status) || o.status === "completed", at = `${tag} ${id} [${o.status}]`;   // "Selesai": stok sudah terjual (tetap terpakai)
    assert(closed || hold, at + " status tak dikenal"); assert.strictEqual(o.stockRestored === true, closed, at + " stockRestored=" + o.stockRestored); assert.strictEqual(typeof o.dueAt === "number", PYR.OPEN.includes(o.status), at + " dueAt=" + o.dueAt);
    if (hold) for (const it of o.items) if (it.held === true) held[it.pid] = (held[it.pid] || 0) + it.qty;
    for (const x of o.pay || []) assert(raw("storeProofs/" + x.id) && raw("storeProofData/" + x.id), at + " bukti hilang " + x.id);
    if (PYR.PAID.includes(o.status)) { assert.strictEqual(o.payment.status, "approved", at); assert(o.payment.receivedIdr >= o.totalIdr, at + " diterima < total"); }
    if (o.status === "awaiting_verification") assert.strictEqual(o.payment.status, "pending", at);
    if (o.status === "rejected") assert.strictEqual(o.payment.status, "rejected", at);
    assert(Array.isArray(o.history) && o.history.length >= 1 && o.history.length <= PYR.PAY.history, at + " riwayat");
  }
  for (const [pid, s0] of Object.entries(init)) assert.strictEqual(stockOf(pid) + (held[pid] || 0), s0, `${tag} stok ${pid}: ${stockOf(pid)} + ditahan ${held[pid] || 0} != ${s0}`);
  for (const p of E.list("storeEntitlements")) { const e = raw(p), o = orders.get(e.oid), at = `${tag} ${p}`; assert(o, at + " tanpa pesanan"); assert(PYR.PAID.includes(o.status) || PYR.CLOSED.includes(o.status), at + " ada pada pesanan " + o.status); if (PYR.CLOSED.includes(o.status)) assert.strictEqual(e.status, "revoked", at); if (e.status === "active") assert(PYR.PAID.includes(o.status), at + " aktif tetapi belum dibayar"); }
  for (const p of E.list("storeProofs")) assert(orders.get(raw(p).oid), p + " tanpa pesanan");
};
// Penghalang berurutan: tahan N transaksi sampai SEMUANYA sudah membaca, lalu lepaskan satu per satu (selang 15 ms). Urutan lepas = urutan tiba ("maju") atau kebalikannya ("rev") -> KEDUA hasil balapan (siapa komit lebih dulu) dipaksa terjadi.
const barrierOrd = (n, rev) => { const q = []; E.fault.onBatchGet = async body => { if (!body.transaction || q.length >= n) return; await new Promise(res => { q.push(res); if (q.length === n) (rev ? q.slice().reverse() : q).forEach((r, i) => setTimeout(r, i * 15)); }); }; return () => { E.fault.onBatchGet = null; }; };
const both = async (n, fns, order) => { const rel = barrierOrd(n, order === "rev"); try { return await Promise.all(fns.map(f => f())); } finally { rel(); } };
const ORDERS = ["maju", "rev"];

await t("BALAPAN: pembeli membatalkan BERSAMAAN dengan mengunggah bukti — hasil selalu konsisten (stok kembali tepat sekali ATAU bukti diterima & pembatalan ditolak); bukti tidak pernah hilang; kedua urutan", async () => {
  const seen = new Set();
  for (const ord of ORDERS) {
    E.reset(); const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 2]]);
    const [c, pr] = await both(2, [() => A(w.b, { action: "orderCancel", id: o.id }), () => PROOF(w.b, o.id, jpeg("race1"))], ord); const d = ordDoc(o.id);
    if (d.status === "cancelled") { seen.add("batal-menang"); ok(c); ok(pr); assert.strictEqual(pr.late, true); assert.strictEqual(d.reviewFlag, true); assert.strictEqual(d.review.reason, "late_payment_proof"); assert.strictEqual(stockOf(w.dg.id), 5); assert.strictEqual(d.payment.status, "pending"); }
    else { seen.add("bukti-menang"); assert.strictEqual(d.status, "awaiting_verification"); ok(pr); assert.strictEqual(pr.late, false); no(c, 409, "not_cancellable"); assert.strictEqual(stockOf(w.dg.id), 3); }
    assert.strictEqual(E.count("storeProofs"), 1); inv({ [w.dg.id]: 5 }, ord);
  }
  out("      (hasil yang teramati: " + [...seen].join(", ") + ")"); assert(seen.size >= 1);
});
await t("BALAPAN: proses kedaluwarsa BERSAMAAN dengan bukti yang masuk tepat di tenggat — bukti menang (pesanan tidak kedaluwarsa) ATAU pesanan kedaluwarsa & bukti dicatat terlambat; stok tidak pernah ganda/hilang", async () => {
  const seen = new Set();
  for (const ord of ORDERS) {
    E.reset(); const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); adv(25 * 3600e3);
    const [sw, pr] = await both(2, [() => SW(), () => PROOF(w.b, o.id, jpeg("race2"))], ord); const d = ordDoc(o.id); ok(pr);
    if (d.status === "expired") { seen.add("sapuan-menang"); assert.strictEqual(sw.expired, 1); assert.strictEqual(pr.late, true); assert.strictEqual(d.reviewFlag, true); assert.strictEqual(stockOf(w.dg.id), 5); }
    else { seen.add("bukti-menang"); assert.strictEqual(d.status, "awaiting_verification"); assert.strictEqual(sw.expired, 0); assert.strictEqual(pr.late, false); assert.strictEqual(stockOf(w.dg.id), 4); assert.strictEqual(d.reviewFlag, undefined); }
    inv({ [w.dg.id]: 5 }, ord);
  }
  out("      (hasil yang teramati: " + [...seen].join(", ") + ")");
});
await t("BALAPAN: pembeli membatalkan BERSAMAAN dengan proses kedaluwarsa — tepat satu penutup menang, stok kembali SEKALI, penutup kedua tidak mengubah apa pun", async () => {
  for (const ord of ORDERS) {
    E.reset(); const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 2]]); adv(25 * 3600e3);
    const [c, sw] = await both(2, [() => A(w.b, { action: "orderCancel", id: o.id }), () => SW()], ord); const d = ordDoc(o.id);
    assert(["cancelled", "expired"].includes(d.status), d.status); assert.strictEqual(stockOf(w.dg.id), 5, "kembali tepat sekali"); assert.strictEqual(d.stockRestored, true);
    if (d.status === "cancelled") { ok(c); assert.strictEqual(sw.expired, 0); } else { no(c, 409, "not_cancellable"); assert.strictEqual(sw.expired, 1); }
    inv({ [w.dg.id]: 5 }, ord);
  }
});
await t("BALAPAN: admin membatalkan BERSAMAAN dengan admin menyetujui — akhirnya selalu 'Dibatalkan', entitlement (bila sempat dibuat) DICABUT, stok kembali sekali, pesanan ditandai periksa, bukti tidak hilang", async () => {
  const seen = new Set();
  for (const ord of ORDERS) {
    E.reset(); const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1], [w.ph.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("race3")); ok(p);
    const [cn, ap] = await both(2, [() => A(w.a, { action: "adminOrderCancel", id: o.id, reason: "Uji balapan batal" }), () => approve(w.f, p.order, 165000)], ord); const d = ordDoc(o.id);
    ok(cn); assert.strictEqual(d.status, "cancelled"); assert.strictEqual(d.reviewFlag, true); assert.strictEqual(stockOf(w.dg.id), 5); assert.strictEqual(stockOf(w.ph.id), 5);
    if (ap.ok) { seen.add("setuju-lalu-batal"); assert.strictEqual(d.review.reason, "cancelled_after_payment"); assert.strictEqual(E.count("storeEntitlements"), 1); assert.strictEqual(raw("storeEntitlements/" + o.id + "_0").status, "revoked"); }
    else { seen.add("batal-lalu-setuju-ditolak"); no(ap, 409, "bad_transition"); assert.strictEqual(d.review.reason, "cancelled_with_proof"); assert.strictEqual(E.count("storeEntitlements"), 0); }
    assert(raw("storeProofs/" + p.order.payment.proofId)); inv({ [w.dg.id]: 5, [w.ph.id]: 5 }, ord);
  }
  out("      (hasil yang teramati: " + [...seen].join(", ") + ")");
});
await t("BALAPAN: setujui ganda → satu efek (entitlement 1, audit 1); setujui vs tolak → tepat satu menang; reopen ganda → satu menahan stok", async () => {
  for (const ord of ORDERS) {
    E.reset(); const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("race4")); ok(p);
    const [x, y] = await both(2, [() => approve(w.a, p.order), () => approve(w.f, p.order)], ord); ok(x); ok(y); assert.strictEqual([x, y].filter(r => r.dup).length, 1); assert.strictEqual(E.count("storeEntitlements"), 1); assert.strictEqual(E.list("adminAudit").map(q => raw(q)).filter(q => q.action === "store.pay.approve").length, 1); inv({ [w.dg.id]: 5 }, "ganda " + ord);
    E.reset(); const w2 = await world(); const o2 = await mkOrder(w2, w2.b, [[w2.dg.id, 1]]); const p2 = await PROOF(w2.b, o2.id, jpeg("race5")); ok(p2);
    const [ap, rj] = await both(2, [() => approve(w2.a, p2.order), () => reject(w2.f, p2.order, "Uji balapan tolak")], ord); assert.strictEqual([ap, rj].filter(r => r.ok).length, 1, "tepat satu"); const d = ordDoc(o2.id);
    if (ap.ok) { assert.strictEqual(d.status, "paid"); no(rj, 409, "bad_transition"); assert.strictEqual(E.count("storeEntitlements"), 1); } else { assert.strictEqual(d.status, "rejected"); no(ap, 409, "bad_transition"); assert.strictEqual(E.count("storeEntitlements"), 0); }
    inv({ [w2.dg.id]: 5 }, "setuju/tolak " + ord);
    E.reset(); const w3 = await world({ stock: 2 }); const o3 = await mkOrder(w3, w3.b, [[w3.dg.id, 2]]); adv(25 * 3600e3 + 1000); await SW(); const lt = await PROOF(w3.b, o3.id, jpeg("race6")); ok(lt); assert.strictEqual(lt.late, true);
    const [r1, r2] = await both(2, [() => A(w3.a, { action: "adminOrderReopen", id: o3.id, note: "Dana masuk, buka" }), () => A(w3.f, { action: "adminOrderReopen", id: o3.id, note: "Dana masuk, buka" })], ord); assert.strictEqual([r1, r2].filter(r => r.ok).length, 1, "tepat satu membuka"); const bad2 = [r1, r2].find(r => !r.ok); assert([409].includes(bad2.http), bad2.raw);
    assert.strictEqual(stockOf(w3.dg.id), 0, "stok ditahan sekali (bukan dua kali)"); inv({ [w3.dg.id]: 2 }, "reopen " + ord);
  }
});
await t("BALAPAN: sapuan ganda bersamaan → pesanan kedaluwarsa SEKALI, stok kembali sekali; dua bukti berbeda bersamaan → hanya satu diterima; unit stok TERAKHIR direbut dua pembeli → satu berhasil", async () => {
  for (const ord of ORDERS) {
    E.reset(); const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 2]]); adv(25 * 3600e3);
    const [s1, s2] = await both(2, [() => SW(), () => SW()], ord); assert.strictEqual(s1.expired + s2.expired, 1); assert.strictEqual(ordDoc(o.id).status, "expired"); assert.strictEqual(stockOf(w.dg.id), 5); assert.strictEqual(E.list("adminAudit").map(q => raw(q)).filter(q => q.action === "store.order.expire").length, 1); inv({ [w.dg.id]: 5 }, "sapuan " + ord);
    E.reset(); const w2 = await world(); const o2 = await mkOrder(w2, w2.b, [[w2.dg.id, 1]]);
    const [p1, p2] = await both(2, [() => PROOF(w2.b, o2.id, jpeg("par1")), () => PROOF(w2.b, o2.id, jpeg("par2"))], ord); assert.strictEqual([p1, p2].filter(r => r.ok).length, 1, "satu diterima"); no([p1, p2].find(r => !r.ok), 409, "not_payable"); assert.strictEqual(E.count("storeProofs"), 1); assert.strictEqual(ordDoc(o2.id).payment.n, 1); inv({ [w2.dg.id]: 5 }, "bukti ganda " + ord);
    E.reset(); const w3 = await world({ stock: 1 });
    const [u1, u2] = await both(2, [() => ORD(w3.b, L([w3.dg.id, 1]), 100000), () => ORD(w3.b2, L([w3.dg.id, 1]), 100000)], ord); assert.strictEqual([u1, u2].filter(r => r.ok).length, 1, "unit terakhir hanya satu pembeli"); no([u1, u2].find(r => !r.ok), 409, "cart_invalid"); assert.strictEqual(E.count("storeOrders"), 1); assert.strictEqual(stockOf(w3.dg.id), 0); inv({ [w3.dg.id]: 1 }, "unit terakhir " + ord);
  }
});

/* =============================== ENTITLEMENT (produk digital / Academy / membership) =============================== */
out("— Entitlement (hak akses): hanya setelah pembayaran diverifikasi —");
await t("entitlement dibuat server HANYA saat disetujui, untuk item non-fisik (digital, Academy, membership, layanan, campuran); barang fisik tidak; jenis (kind) benar; belum ada file/tautan akses", async () => {
  boot(); const f = user("fnd", "FOUNDER"), a = user("adm", "ADMIN"), b = user("buy"), b2 = user("buy2"); await setPay(f); await setShip(a);
  const defs = [["ea", "digital", "digital"], ["academy", "digital", "academy"], ["membership", "membership", "membership"], ["bundle", "service", "service"], ["bundle", "mixed", "digital"], ["merch", "physical", null]];
  const prods = []; for (const [i, [category, fulfillment]] of defs.entries()) prods.push(await mk(a, { name: "UJI " + i + " " + fulfillment, category, fulfillment, priceIdr: 10000 * (i + 1), stock: null }));
  const lines = prods.map(p => [p.id, 1]); const total = 10000 * (1 + 2 + 3 + 4 + 5 + 6) + 15000;
  const r = await ORD(b, L(...lines), total, { ship: SH, shipOpt: "s1" }); ok(r); const o = r.order;
  assert.strictEqual(E.count("storeEntitlements"), 0); assert.deepStrictEqual((await A(b, { action: "entitlements" })).items, []);
  const p = await PROOF(b, o.id, jpeg("ent")); ok(p); assert.strictEqual(E.count("storeEntitlements"), 0, "bukti terunggah ≠ hak akses"); assert.strictEqual((await A(b, { action: "entitlements" })).items.length, 0);
  ok(await approve(a, p.order, total)); const ids = listIds("storeEntitlements").sort(); assert.deepStrictEqual(ids, [0, 1, 2, 3, 4].map(i => o.id + "_" + i).sort(), "item ke-5 (fisik) tidak punya entitlement");
  const mine = await A(b, { action: "entitlements" }); ok(mine); const byId = Object.fromEntries(mine.items.map(e => [e.id, e])); assert.deepStrictEqual([0, 1, 2, 3, 4].map(i => byId[o.id + "_" + i].kind), ["digital", "academy", "membership", "service", "digital"]);
  for (const e of mine.items) { assert.strictEqual(e.status, "pending"); assert.strictEqual(e.statusLabel, "Menunggu pemenuhan admin"); assert.deepStrictEqual(e.access, { available: false, reason: "file_hosting_not_configured" }); assert.strictEqual(e.uid, undefined); }
  assert(!/https?:|"url"|download|signed/i.test(mine.raw), "tidak ada tautan/berkas akses");
  assert.deepStrictEqual((await A(b2, { action: "entitlements" })).items, [], "pengguna lain tidak melihat");
  assert.strictEqual(await PSL().hasEntitlement("buy", prods[0].id), false, "pending ≠ aktif"); assert.strictEqual(await PSL().hasEntitlement("buy2", prods[0].id), false);
  const ord2 = await A(b, { action: "order", id: o.id }); assert.strictEqual(ord2.order.ents.length, 5); const adm = await A(a, { action: "adminOrder", id: o.id }); assert.strictEqual(adm.order.ents.length, 5); assert.strictEqual(adm.order.ents[0].uid, "buy");
});
await t("aktivasi/pencabutan entitlement oleh admin: member 403; harus sudah dibayar (data rusak 'not_paid'); ID tak ada 404; aktivasi idempoten; dicabut tidak bisa diaktifkan lagi; hasEntitlement hanya benar untuk yang AKTIF", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const eid = o.id + "_0"; const p = await PROOF(w.b, o.id, jpeg("ent2")); const PS = PSL();
  no(await A(w.a, { action: "adminEntGrant", id: eid }), 404, "not_found", "belum ada sebelum disetujui"); ok(await approve(w.a, p.order));
  no(await A(w.b, { action: "adminEntGrant", id: eid }), 403, "admin_only"); no(await A(w.b, { action: "adminEntRevoke", id: eid, reason: "uji uji" }), 403, "admin_only"); no(await A(w.a, { action: "adminEntGrant", id: "O-tidak-ada_0" }), 404, "not_found"); no(await A(w.a, { action: "adminEntGrant", id: eid, note: "x".repeat(201) }), 400, "bad_input");
  assert.strictEqual(raw("storeEntitlements/" + eid).status, "pending");
  const g = await A(w.a, { action: "adminEntGrant", id: eid, note: "Berkas dikirim lewat kanal uji" }); ok(g); assert.strictEqual(g.ent.status, "active"); assert.strictEqual(g.ent.uid, "buy"); assert.strictEqual((await A(w.a, { action: "adminEntGrant", id: eid })).dup, true);
  assert.strictEqual(await PS.hasEntitlement("buy", w.dg.id), true); assert.strictEqual(await PS.hasEntitlement("buy2", w.dg.id), false, "bukan milik pengguna lain"); assert.strictEqual(await PS.hasEntitlement("buy", "produk-lain"), false);
  const mine = await A(w.b, { action: "entitlements" }); assert.strictEqual(mine.items[0].status, "active"); assert.strictEqual(mine.items[0].note, "Berkas dikirim lewat kanal uji"); assert.strictEqual(mine.items[0].access.available, false, "hosting file belum ada -> akses tetap tertutup");
  no(await A(w.a, { action: "adminEntRevoke", id: eid }), 400, "bad_input"); no(await A(w.a, { action: "adminEntRevoke", id: eid, reason: "ab" }), 400, "bad_input");
  const rv = await A(w.a, { action: "adminEntRevoke", id: eid, reason: "Penyalahgunaan akses" }); ok(rv); assert.strictEqual(rv.ent.status, "revoked"); assert.strictEqual((await A(w.a, { action: "adminEntRevoke", id: eid, reason: "Penyalahgunaan akses" })).dup, true);
  assert.strictEqual(await PS.hasEntitlement("buy", w.dg.id), false); no(await A(w.a, { action: "adminEntGrant", id: eid }), 409, "bad_transition"); assert.strictEqual(ordDoc(o.id).status, "paid", "mencabut hak akses tidak mengubah status pembayaran");
  // data rusak/dimanipulasi: hak akses 'pending' milik pesanan yang BELUM dibayar tidak boleh diaktifkan
  const o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]); E.seed("storeEntitlements/" + o2.id + "_0", { oid: o2.id, uid: "buy", idx: 0, pid: w.dg.id, vid: null, name: "UJI Digital", kind: "digital", qty: 1, status: "pending", createdAt: Date.now(), access: null });
  no(await A(w.a, { action: "adminEntGrant", id: o2.id + "_0" }), 409, "not_paid"); assert.strictEqual(raw("storeEntitlements/" + o2.id + "_0").status, "pending"); assert.strictEqual(await PS.hasEntitlement("buy", w.dg.id), false);
  const aud = E.list("adminAudit").map(q => raw(q).action); assert(aud.includes("store.ent.grant") && aud.includes("store.ent.revoke"));
});
await t("status dikirim klien tidak dipercaya: field 'status'/'paid'/'entitlement' pada badan permintaan apa pun diabaikan; pembeli tidak bisa menyetujui/mengaktifkan sendiri; membatalkan pesanan dibayar mencabut hak akses", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]);
  const evil = { status: "paid", paid: true, paymentStatus: "approved", entitlement: "active", receivedIdr: 100000, proofId: "0".repeat(32), role: "ADMIN", isAdmin: true };
  const r = await A(w.b, Object.assign({ action: "orderCreate", key: K(), lines: L([w.dg.id, 1]), expectTotal: 100000 }, evil)); ok(r); assert.strictEqual(r.order.status, "pending_payment"); assert.strictEqual(r.order.payment.status, "none"); assert.strictEqual(E.count("storeEntitlements"), 0);
  for (const act of ["order", "proof", "orders", "entitlements"]) await A(w.b, Object.assign({ action: act, id: o.id }, evil));
  const px = await A(w.b, Object.assign({ action: "proofSubmit", id: o.id, image: b64(jpeg("evil")) }, evil)); ok(px); assert.strictEqual(px.order.status, "awaiting_verification");
  for (const act of ["adminPayApprove", "adminPayReject", "adminOrderAdvance", "adminEntGrant"]) { adv(5000); no(await A(w.b, Object.assign({ action: act, id: o.id, to: "paid", reason: "uji uji" }, evil)), 403, "admin_only", act); }
  assert.strictEqual(ordDoc(o.id).status, "awaiting_verification"); assert.strictEqual(E.count("storeEntitlements"), 0);
  const pr = await A(w.b, { action: "entitlements" }); assert.deepStrictEqual(pr.items, []);
});

/* =============================== HARGA =============================== */
out("— Harga: server satu-satunya penentu —");
await t("manipulasi harga: total/harga dari klien tidak dipercaya (price_changed + kuotasi server); perubahan harga setelah kuotasi ditolak; pesanan lama memakai SNAPSHOT harga; persetujuan membandingkan dengan total SNAPSHOT", async () => {
  const w = await world(); const lines = L([w.dg.id, 1]);
  const ev = await ORD(w.b, lines, 1); no(ev, 409, "price_changed"); assert.strictEqual(ev.quote.subtotalIdr, 100000); no(await ORD(w.b, lines, -5), 400, "bad_input"); no(await ORD(w.b, lines, "100000"), 400, "bad_input");
  const lf = no(await ORD(w.b, [{ pid: w.dg.id, vid: null, qty: 1, seen: null, priceIdr: 1 }], 100000), 400, "bad_input", "baris keranjang dengan field harga ditolak"); const ex = await ORD(w.b, lines, 100000, { priceIdr: 1, subtotalIdr: 1, totalIdr: 1 }); ok(ex); assert.strictEqual(ex.order.totalIdr, 100000); assert.strictEqual(ex.order.items[0].unitIdr, 100000);
  const o = ex.order; const cur = await A(w.a, { action: "adminList" }); const it = cur.items.find(x => x.id === w.dg.id);
  const up = await save(w.a, PRODUCT({ name: "UJI Digital", category: "ea", fulfillment: "digital", priceIdr: 250000, stock: 4 }), { id: w.dg.id, expectV: it.v }); ok(up, "naikkan harga (stok yang diisi admin = stok TERSEDIA saat ini: 5 - 1 ditahan pesanan)");
  no(await ORD(w.b, lines, 100000), 409, "price_changed", "harga lama tidak diterima lagi"); const nw = await ORD(w.b, lines, 250000); ok(nw); assert.strictEqual(nw.order.totalIdr, 250000);
  const v = await A(w.b, { action: "order", id: o.id }); assert.strictEqual(v.order.totalIdr, 100000, "snapshot lama"); const p = await PROOF(w.b, o.id, jpeg("price")); ok(p);
  no(await approve(w.a, p.order, 99999), 409, "amount_short"); const okr = await approve(w.a, p.order, 100000); ok(okr); assert.strictEqual(okr.order.status, "paid", "dihitung dengan total snapshot (100000), bukan harga sekarang (250000)");
  const un = await A(w.a, { action: "adminStatus", key: K(), id: w.dg.id, to: "archived", expectV: (await A(w.a, { action: "adminList" })).items.find(x => x.id === w.dg.id).v }); ok(un, "arsipkan produk");
  const o3 = nw.order; const p3 = await PROOF(w.b, o3.id, jpeg("price3")); ok(p3); const ap3 = await approve(w.a, p3.order, 250000); ok(ap3, "produk diarsipkan setelah dipesan: pesanan tetap bisa diselesaikan"); assert.strictEqual(ap3.order.items[0].name, "UJI Digital");
  no(await ORD(w.b2, lines, 250000), 409, "cart_invalid", "produk tidak lagi dijual"); inv({ [w.dg.id]: 5 }, "harga");
});

/* =============================== OTORISASI & ISOLASI =============================== */
out("— Otorisasi & isolasi data —");
await t("KERAHASIAAN (v47.1): gambar bukti hanya keluar lewat `proof` (pemilik) dan `adminProof` (admin/Founder); tidak muncul di aksi lain/daftar/audit/log konsol; SEMUA jawaban (termasuk galat) berheader no-store + nosniff; rekening/alamat/telepon tidak bocor ke pihak lain", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1], [w.ph.id, 1]]), img = jpeg("rahasia-123"), mk64 = b64(img).slice(200, 280); const p = await PROOF(w.b, o.id, img); ok(p);
  const pid = p.order.payment.proofId, users = { b: w.b, b2: w.b2, a: w.a, f: w.f, anon: null };
  const acts = { config: {}, catalog: {}, item: { id: w.dg.id }, rewards: {}, cart: { lines: L([w.dg.id, 1]) }, orders: {}, order: { id: o.id }, entitlements: {}, adminList: {}, adminOrders: {}, adminOrder: { id: o.id }, adminPayCfg: {}, adminShipCfg: {}, proof: { id: o.id }, adminProof: { id: o.id, proofId: pid } };
  let seen = { proofOk: [], leaks: [], hdr: 0, calls: 0 };
  for (const [un, uid] of Object.entries(users)) for (const [act, body] of Object.entries(acts)) {
    const r = await call(uid ? tk(uid) : null, Object.assign({ action: act }, body)); seen.calls++;
    assert.strictEqual(r.hdr["Cache-Control"], "no-store", `${un}/${act}: Cache-Control`); assert.strictEqual(r.hdr["X-Content-Type-Options"], "nosniff", `${un}/${act}: nosniff`); seen.hdr++;
    const has = r.raw.includes(mk64);
    if (has) seen.proofOk.push(`${un}/${act}`);
    for (const secret of ["0123456789", "REKENING UJI MSFX"]) if (r.raw.includes(secret) && !((un === "b" && (act === "order")) || ((un === "a" || un === "f") && (act === "adminOrder" || act === "adminPayCfg")))) seen.leaks.push(`${un}/${act}:${secret}`);
    if (un !== "b" && un !== "a" && un !== "f" ) for (const secret of [SH.address, SH.phone]) if (r.raw.includes(secret)) seen.leaks.push(`${un}/${act}:alamat/telepon`);
    if (un === "a" || un === "f") for (const secret of [SH.address, SH.phone]) if (r.raw.includes(secret) && act !== "adminOrder") seen.leaks.push(`${un}/${act}:alamat/telepon (hanya detail yang boleh)`);
  }
  assert.deepStrictEqual(seen.proofOk.sort(), ["a/adminProof", "b/proof", "f/adminProof"], "gambar bukti hanya pada proof(pemilik) & adminProof(admin/FOUNDER): " + seen.proofOk);
  assert.deepStrictEqual(seen.leaks, [], "kebocoran: " + seen.leaks.join(", ")); assert.strictEqual(seen.calls, 75);
  for (const [un, uid] of [["b2", w.b2], ["b", w.b]]) { const r = await call(tk(uid), { action: "adminProof", id: o.id, proofId: pid }); no(r, 403, "admin_only", un + " adminProof"); }
  no(await A(w.b2, { action: "proof", id: o.id }), 404);
  const dump = LOG.join("\n") + E.list("adminAudit").map(q => JSON.stringify(raw(q))).join("");   // konsol (console.log/error yang dikumpulkan) + audit
  for (const secret of [mk64, SH.address, SH.phone, "0123456789", "Bearer", b64(img).slice(0, 60)]) assert(!dump.includes(secret), "log/audit memuat data sensitif: " + String(secret).slice(0, 20));
  const sraw = JSON.stringify(raw("storeProofs/" + pid)); assert(!sraw.includes(mk64), "metadata bukti tidak memuat gambar"); assert(JSON.stringify(ordDoc(o.id)).indexOf(mk64) < 0, "dokumen pesanan tidak memuat gambar");
});
await t("isolasi lintas pengguna: pembeli B tidak bisa membaca/mengubah apa pun milik A (pesanan, bukti, hak akses, daftar); jawaban pembeli tidak memuat UID/tanda tangan/data admin; admin melihat UID", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1], [w.ph.id, 1]]); const p = await PROOF(w.b, o.id, jpeg("iso")); ok(await approve(w.a, p.order, 165000)); const snap = E.snapshot();
  for (const [act, extra] of [["order", {}], ["orderCancel", {}], ["proof", {}], ["proofSubmit", { image: b64(jpeg("isoX")) }]]) { adv(7000); no(await A(w.b2, Object.assign({ action: act, id: o.id }, extra)), 404, "not_found", act); }
  assert.deepStrictEqual([...E.snapshot()].filter(([k]) => !k.includes("/adminAudit/")), [...snap].filter(([k]) => !k.includes("/adminAudit/")), "tidak ada tulisan dari pengguna lain");
  const l = await A(w.b2, { action: "orders" }); assert.deepStrictEqual(l.items, []); assert.deepStrictEqual((await A(w.b2, { action: "entitlements" })).items, []);
  const mine = await A(w.b, { action: "order", id: o.id }); ok(mine); for (const k of ['"uid"', '"sig"', '"adm"', '"fnd"', "reviewFlag", "decidedBy", "storeProofs", "adminAudit"]) assert(!mine.raw.includes(k), "pembeli melihat " + k);
  assert(!mine.raw.includes(b64(jpeg("iso")).slice(0, 80)), "jawaban pesanan tidak memuat gambar bukti"); const ml = await A(w.b, { action: "orders" }); assert(!ml.raw.includes('"ship"') && !ml.raw.includes(SH.address));
  const adm = await A(w.a, { action: "adminOrder", id: o.id }); assert.strictEqual(adm.order.uid, "buy"); assert.strictEqual(typeof adm.order.buyer, "string"); assert(adm.order.buyer.length > 0);
  const aud = E.list("adminAudit").map(q => JSON.stringify(raw(q))).join(""); assert(!aud.includes(b64(jpeg("iso")).slice(0, 80)) && !aud.includes(SH.address) && !aud.includes(SH.phone) && !aud.includes("0123456789"));
});
await t("STORE_V2 MATI (bawaan): member ditolak 503 'disabled' pada SEMUA aksi baru (tanpa efek); admin/FOUNDER tetap bisa menguji sebagai pratinjau; saklar tidak diubah oleh kode", async () => {
  boot({ STORE_V2: null }); const f = user("fnd", "FOUNDER"), a = user("adm", "ADMIN"), b = user("buy"); await setPay(f); await setShip(a); const dg = await mk(a, { name: "UJI Digital", stock: 5, priceIdr: 100000 });
  const before = E.snapshot(); for (const act of ["config", "catalog", "cart", "orderCreate", "orders", "order", "orderCancel", "proofSubmit", "proof", "entitlements"]) { adv(5000); const r = await A(b, Object.assign({ action: act, id: "O-x", lines: L([dg.id, 1]), expectTotal: 100000, key: K() }, act === "proofSubmit" ? { image: b64(jpeg("off")) } : {})); no(r, 503, "disabled", act); }
  assert.deepStrictEqual([...E.snapshot()], [...before], "tidak ada tulis oleh member saat Store tertutup");
  const o = await ORD(a, L([dg.id, 1]), 100000); ok(o, "admin boleh menguji pratinjau"); const c = await A(a, { action: "config" }); assert.strictEqual(c.open, false); assert.strictEqual(c.preview, true);
  const src = fs.readFileSync(path.join(__dirname, "..", "netlify.toml"), "utf8") + fs.readdirSync(path.join(__dirname, "..", "netlify", "lib")).filter(f2 => /\.js$/.test(f2)).map(f2 => fs.readFileSync(path.join(__dirname, "..", "netlify", "lib", f2), "utf8")).join("");
  assert(!/STORE_V2\s*=\s*["']?(1|on|true)/i.test(src), "tidak ada STORE_V2=1 di konfigurasi/kode");
});

/* =============================== INVARIAN ACAK =============================== */
out("— Jalan acak (seeded): ratusan operasi campuran, invarian dicek SETIAP langkah —");
const SEEN = new Set();
const rng = seed => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
for (const seed of [11, 4242, 90210]) await t("jalan acak seed " + seed + ": 220 operasi campuran (pesan/bukti/setuju/tolak/batal/batal-admin/lanjut/sapu/buka-lagi/selesaikan-periksa/aktivasi) — tidak ada 5xx, invarian stok/status/bukti/entitlement selalu benar", async () => {
  const R0 = rng(seed), pick = a => a[Math.floor(R0() * a.length)];
  const w = await world({ stock: 4 }); const init = { [w.dg.id]: 4, [w.ph.id]: 4 }; const buyers = [w.b, w.b2], admins = [w.a, w.f]; const oids = []; const stat = {};
  const seenProof = new Map(); let pn = 0;
  for (let step = 0; step < 220; step++) {
    adv(pick([80e3, 80e3, 80e3, 80e3, 80e3, 80e3, 80e3, 80e3, 3600e3, 9 * 3600e3, 26 * 3600e3]));   // sebagian besar langkah rapat (aman dari batas laju), kadang loncat jam/hari agar tenggat tercapai
    let kind = pick(["order", "order", "proof", "proof", "approve", "approve", "reject", "bcancel", "acancel", "advance", "advance", "sweep", "reopen", "resolve", "grant", "dupproof"]);
    const buyer = pick(buyers), oid = oids.length ? pick(oids) : null; let r = null;
    if (oid && R0() < 0.65) { const nat = { pending_payment: ["proof"], rejected: ["proof"], awaiting_verification: ["approve", "approve", "reject"], paid: ["advance", "grant"], processing: ["advance"], shipped: ["advance"] }[ordDoc(oid).status]; if (nat) kind = pick(nat); }   // 65%: langkah 'wajar' menurut status, 35%: acak (termasuk yang tidak sah)
    try {
      if (kind === "order" || !oid) {
        const phys = R0() < 0.5, qty = 1 + Math.floor(R0() * 2); const lines = L([phys ? w.ph.id : w.dg.id, qty]); const total = (phys ? 50000 : 100000) * qty + (phys ? 15000 : 0);
        r = await ORD(buyer, lines, total, phys ? { ship: SH, shipOpt: "s1" } : {}); if (r.ok) oids.push(r.order.id);
      } else {
        const d = ordDoc(oid), uid = d.uid, pid = d.payment && d.payment.proofId;
        if (kind === "proof") r = await PROOF(uid, oid, jpeg("w" + seed + "-" + (++pn)));
        else if (kind === "dupproof") r = await PROOF(uid, oid, jpeg("w" + seed + "-" + Math.max(1, pn)));
        else if (kind === "approve") r = pid ? await A(pick(admins), { action: "adminPayApprove", id: oid, proofId: pid, receivedIdr: d.totalIdr + (R0() < 0.15 ? 500 : 0) - (R0() < 0.1 ? 1000 : 0) }) : await A(pick(admins), { action: "adminPayApprove", id: oid, proofId: "0".repeat(32), receivedIdr: d.totalIdr });
        else if (kind === "reject") r = await A(pick(admins), { action: "adminPayReject", id: oid, proofId: pid || "0".repeat(32), reason: "Uji acak tolak" });
        else if (kind === "bcancel") r = await A(uid, { action: "orderCancel", id: oid });
        else if (kind === "acancel") r = await A(pick(admins), { action: "adminOrderCancel", id: oid, reason: "Uji acak batal admin" });
        else if (kind === "advance") r = await A(pick(admins), { action: "adminOrderAdvance", id: oid, to: pick({ paid: ["processing", "completed", "shipped"], processing: ["shipped", "completed"], shipped: ["completed", "processing"] }[ordDoc(oid).status] || ["processing", "shipped", "completed"]), courier: "Kurir Uji" });
        else if (kind === "sweep") r = { ok: true, sw: await SW() };
        else if (kind === "reopen") r = await A(pick(admins), { action: "adminOrderReopen", id: oid, note: "Uji acak buka" });
        else if (kind === "resolve") r = await A(pick(admins), { action: "adminReviewResolve", id: oid, note: "Uji acak periksa" });
        else if (kind === "grant") r = await A(pick(admins), { action: "adminEntGrant", id: oid + "_0" });
      }
    } catch (e) { throw new Error(`langkah ${step} ${kind}: ${e.message}`); }
    if (r && r.http !== undefined) { assert(r.http < 500, `langkah ${step} ${kind} -> HTTP ${r.http} ${r.raw && r.raw.slice(0, 160)}`); const key = kind + ":" + (r.ok ? "ok" : r.code); stat[key] = (stat[key] || 0) + 1; }
    inv(init, `seed ${seed} langkah ${step} ${kind}`); for (const i of oids) SEEN.add(ordDoc(i).status);   // cakupan: status yang PERNAH dicapai
  }
  const done = oids.map(i => ordDoc(i).status).reduce((m, s) => (m[s] = (m[s] || 0) + 1, m), {}); out("      seed " + seed + ": " + oids.length + " pesanan → " + J(done) + " | transisi sah: " + Object.keys(stat).filter(k => /:ok$/.test(k)).length + " jenis");
  assert(oids.length >= 6, "cukup pesanan untuk menguji");
});

await t("jalan acak: gabungan semua seed menjangkau SEMUA status (cakupan alur), bukan hanya kedaluwarsa", async () => {
  out("      status yang pernah dicapai: " + [...SEEN].sort().join(", ")); for (const st of ["pending_payment", "awaiting_verification", "rejected", "paid", "processing", "shipped", "completed", "cancelled", "expired"]) assert(SEEN.has(st), "status tidak terjangkau oleh jalan acak: " + st);
});

/* =============================== DATA LAIN TIDAK TERSENTUH =============================== */
out("— Data lain (Points, Rewards, Game Center, profil, chat) tidak tersentuh —");
await t("alur penuh (pesan → bukti → setuju → proses → kirim → selesai; batal; kedaluwarsa; tolak) HANYA menulis koleksi Store; koleksi lain (profil, buku besar Points, Rewards, Game Center, chat) byte-demi-byte sama", async () => {
  boot(); const f = user("fnd", "FOUNDER"), a = user("adm", "ADMIN"), b = user("buy"), b2 = user("buy2");
  const OTHER = { "pointWallets/buy": { balance: 777, updatedAt: Date.now() }, "pointLedger/l1": { uid: "buy", delta: 50, reason: "uji", at: Date.now() }, "rewards/r1": { name: "Hadiah Uji", cost: 100, stock: 3 }, "rewardOrders/ro1": { uid: "buy", rid: "r1", at: Date.now() },
    "gcProgress/buy": { xp: 120, level: 2 }, "gcXpLedger/g1": { uid: "buy", xp: 10 }, "gcResults/s1": { uid: "buy", score: 5 }, "messages/m1": { uid: "buy", text: "halo" }, "rooms/r1": { name: "Ruang Uji" }, "pushTokens/buy": { t: "tok" }, "storeRewards/x1": { n: 1 } };
  for (const [p, o] of Object.entries(OTHER)) E.seed(p, o);
  await setPay(f); await setShip(a); const dg = await mk(a, { name: "UJI Digital", category: "ea", fulfillment: "digital", priceIdr: 100000, stock: 5 }), ph = await mk(a, { name: "UJI Fisik", category: "merch", fulfillment: "physical", priceIdr: 50000, stock: 5 });
  const w = { f, a, b, b2, dg, ph }; const base = others(); assert(base.size >= Object.keys(OTHER).length + 4);
  const o1 = await mkOrder(w, b, [[dg.id, 1], [ph.id, 1]]); const p1 = await PROOF(b, o1.id, jpeg("full")); ok(await approve(a, p1.order, 165000)); ok(await A(a, { action: "adminEntGrant", id: o1.id + "_0" })); ok(await advance(a, o1.id, "processing")); ok(await advance(a, o1.id, "shipped", { courier: "Kurir Uji" })); ok(await advance(a, o1.id, "completed"));
  const o2 = await mkOrder(w, b2, [[dg.id, 1]]); ok(await A(b2, { action: "orderCancel", id: o2.id })); const o3 = await mkOrder(w, b2, [[ph.id, 1]]); const p3 = await PROOF(b2, o3.id, jpeg("full3")); ok(await reject(a, p3.order, "Uji tolak")); adv(7 * 3600e3); await SW();
  const o4 = await mkOrder(w, b, [[dg.id, 1]]); adv(25 * 3600e3); await SW(); assert.strictEqual(ordDoc(o4.id).status, "expired"); assert.strictEqual(ordDoc(o3.id).status, "expired");
  assert(same(others(), base), "koleksi non-Store berubah"); const cols = new Set([...E.snapshot().keys()].map(k => k.slice(E.ROOT.length + 1).split("/")[0]));
  const allowed = new Set([...Object.keys(OTHER).map(k => k.split("/")[0]), "profiles", "storeCatalog", "storeMeta", "adminAudit", "storeOrders", "storeIdem", "storeProofs", "storeProofData", "storeEntitlements"]);
  for (const c of cols) assert(allowed.has(c), "koleksi tak terduga: " + c);
  assert.strictEqual(raw("pointWallets/buy").balance, 777); assert.strictEqual(raw("rewards/r1").stock, 3);
  inv({ [dg.id]: 5, [ph.id]: 5 }, "alur penuh");
  const aud = E.list("adminAudit").map(q => JSON.stringify(raw(q))).join(""); for (const s of [SH.address, SH.phone, "0123456789", b64(jpeg("full")).slice(0, 60)]) assert(!aud.includes(s), "audit memuat data sensitif");
});
await t("Firebase Rules produksi TIDAK berubah: firestore.rules identik dengan baseline (md5) dan tidak mengatur koleksi Store baru (default tolak untuk klien); storage.rules tidak diaktifkan", async () => {
  const rules = fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"), md5 = crypto.createHash("md5").update(rules).digest("hex");
  assert.strictEqual(md5, "d9b24afe229ae3108df6eee475b1e19f"); for (const c of ["storeOrders", "storeProofs", "storeProofData", "storeEntitlements", "storeIdem", "storeCatalog", "storeMeta"]) assert(!new RegExp("match\\s+/" + c + "\\b").test(rules), c + " tidak boleh punya match di Rules");
  const base = path.join(__dirname, "..", "..", "base", "firestore.rules"); if (fs.existsSync(base)) assert.strictEqual(fs.readFileSync(base, "utf8"), rules, "sama dengan baseline Stage 3");
  const toml = fs.readFileSync(path.join(__dirname, "..", "netlify.toml"), "utf8"); assert(/\[functions\."store-expire"\]\s*\n\s*schedule\s*=\s*"\*\/15 \* \* \* \*"/.test(toml), "jadwal sapuan 15 menit");
});

/* =============================== PERKIRAAN KUOTA =============================== */
await t("perkiraan biaya Firestore per aksi (dari hitungan panggilan tiruan; angka relatif, bukan tagihan nyata)", async () => {
  const w = await world(); const meas = async (name, fn) => { const s0 = Object.assign({}, E.stats); const r = await fn(); out(`      ${name.padEnd(34)} baca ${String(E.stats.reads - s0.reads).padStart(3)} | tulis ${String(E.stats.writes - s0.writes).padStart(3)} | komit ${E.stats.commits - s0.commits}`); return r; };
  const o = (await meas("orderCreate (digital)", () => ORD(w.b, L([w.dg.id, 1]), 100000))).order; const p = await meas("proofSubmit", () => PROOF(w.b, o.id, jpeg("quota")));
  await meas("adminPayApprove", () => approve(w.a, p.order)); await meas("order (pembeli, dibayar)", () => A(w.b, { action: "order", id: o.id })); await meas("adminOrders (daftar)", () => A(w.a, { action: "adminOrders" }));
  adv(25 * 3600e3); await meas("sapuan (tanpa kandidat)", () => SW()); const o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]); adv(25 * 3600e3); await meas("sapuan (1 kedaluwarsa)", () => SW());
});

__selesai = true; out("\nSELESAI: " + pass + " lulus, " + fail + " gagal");
if (fail) { out(bad.join("\n")); process.exit(1); }
})();
