// Uji PESANAN WARISAN v46 + alat tools/store-legacy-orders.js + ROLLBACK v47 -> v46 (Staging Validation, v47.1).
// Handler ASLI netlify/functions/_impl/store.js + lib/st-*.js + alat migrasi terhadap Firestore REST & identitytoolkit TIRUAN (tests/helpers/st-env.js). BUKAN Firestore sungguhan, BUKAN Netlify,
// BUKAN rekening bank sungguhan. Semua data = FIXTURE UJI (uid/nama/rekening fiktif, hanya di memori proses).
// Pesanan warisan dibuat dengan membuat pesanan lewat API v47 (stok sungguh ditahan) lalu MELUCUTI field khusus Stage 4 sehingga bentuknya sama dengan dokumen v46.
// Bila MSFX_V46_DIR menunjuk ke hasil ekstrak ZIP v46, uji tambahan memakai handler v46 ASLI: (a) bentuk dokumen warisan dibandingkan dengan dokumen v46 sungguhan, (b) rollback v47->v46->v47.
// Tanpa MSFX_V46_DIR, uji (a)/(b) DILEWATI (dilaporkan sebagai DILEWATI, bukan lulus). Jalankan: node tests/store-legacy.test.js   atau   MSFX_V46_DIR=/path/v46 node tests/store-legacy.test.js
"use strict";
// Penjaga harness: bila proses berhenti sebelum ringkasan akhir tercetak (mis. satu tes macet menunggu sesuatu yang tak pernah datang), keluar dengan kode GAGAL, bukan 0.
let __selesai = false; process.on("exit", () => { if (!__selesai) { process.exitCode = 1; process.stderr.write("\nGAGAL: pengujian berhenti sebelum selesai (ada tes yang macet / tidak pernah selesai)\n"); } });

const assert = require("assert"), crypto = require("crypto"), fs = require("fs"), path = require("path");
const REAL_NOW = Date.now.bind(Date), T0 = Date.parse("2026-10-16T02:00:00Z"), P0 = REAL_NOW();
let off = 0; Date.now = () => T0 + (REAL_NOW() - P0) + off;
const adv = ms => { off += Math.round(ms); };
const E = require("./helpers/st-env.js"), PYR = require("../netlify/lib/st-pay.js"), TOOL = require("../tools/store-legacy-orders.js");
const V46 = process.env.MSFX_V46_DIR ? path.resolve(process.env.MSFX_V46_DIR) : "";
const out = s => process.stdout.write(s + "\n");
const LOG = []; console.log = (...a) => LOG.push(a.join(" ")); console.error = (...a) => LOG.push("ERR " + a.join(" "));

let pass = 0, fail = 0, skip = 0; const bad = [];
const t = async (name, fn) => {
  E.reset(); LOG.length = 0; off = 0; E.fault.onBatchGet = null;
  try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e && e.message || e).split("\n")[0]); const st = String(e && e.stack || e).split("\n"); out("  GAGAL  " + name + "\n         " + st.slice(0, 5).filter(Boolean).join("\n         ")); }
};
const tv46 = async (name, fn) => { if (!V46) { skip++; out("  DILEWATI  " + name + "   (MSFX_V46_DIR tidak diset)"); return; } return t(name, fn); };
const toks = new Map(), tk = uid => { const c = toks.get(uid); if (c && Date.now() - c.at < 20 * 60e3) return c.t; const x = E.token(uid); toks.set(uid, { t: x, at: Date.now() }); return x; };
let mod, call;
const boot = (env, root) => { toks.clear(); mod = root ? E.loadFrom(root, Object.assign({ STORE_V2: "1", STORE_DEADLINE_MS: null }, env || {})) : E.load(Object.assign({ STORE_V2: "1", STORE_DEADLINE_MS: null }, env || {})); mod._t.reset(); call = E.api(mod); return mod; };
const user = (uid, role = "MEMBER") => { E.prof(uid, role); return uid; };
const J = o => JSON.stringify(o);
const A = (uid, body, o) => call(tk(uid), body, o);
const ok = (r, msg) => assert.strictEqual(r.ok, true, (msg || "") + " " + J({ http: r.http, code: r.code, error: r.error, field: r.field }));
const no = (r, http, code, msg) => { assert.strictEqual(r.ok, false, (msg || "") + " harusnya ditolak: " + (r.raw || "").slice(0, 200)); if (http) assert.strictEqual(r.http, http, (msg || "") + " HTTP " + r.http + " " + (r.raw || "").slice(0, 160)); if (code) assert.strictEqual(r.code, code, (msg || "") + " kode " + r.code); };
let kn = 0; const K = () => "key-" + (++kn) + "-" + Math.random().toString(36).slice(2, 10);
const PRODUCT = o => Object.assign({ name: "Produk Uji A", category: "terminal", fulfillment: "digital", priceIdr: 150000, summary: "Ringkasan uji", desc: "Deskripsi uji", images: [], badge: "", featured: false, sortOrder: 0, stock: null, maxQty: 50 }, o);
const mk = async (uid, over) => { const r = await A(uid, { action: "adminSave", key: K(), product: PRODUCT(over) }); ok(r, "buat"); const s = await A(uid, { action: "adminStatus", key: K(), id: r.item.id, to: "published", expectV: r.item.v }); ok(s, "terbitkan"); return s.item; };
const L = (...a) => a.map(([pid, qty, vid]) => ({ pid, vid: vid || null, qty, seen: null }));
const SH = { name: "Penerima Uji", phone: "081234567890", address: "Jl. Uji Coba No. 1, RT 01/RW 02", city: "Kota Uji", postal: "12345" };
const CFG = { number: "0123456789", name: "REKENING UJI MSFX", branch: "KCP Uji", note: "", deadlineHours: 24 };
const setPay = async f => { const cur = await A(f, { action: "adminPayCfg" }); ok(await A(f, { action: "adminPayCfgSave", expectV: cur.cfg.v, cfg: CFG }), "set rekening"); };
const setShip = async a => { const cur = await A(a, { action: "adminShipCfg" }); ok(await A(a, { action: "adminShipCfgSave", expectV: cur.cfg.v, options: [{ label: "Kurir Uji Reguler", feeIdr: 15000 }] }), "set ongkir"); };
const raw = p => E.read(p), stockOf = id => raw("storeCatalog/" + id).stock;
const jpeg = seed => { const d = crypto.createHash("sha256").update(String(seed)).digest(); const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]); const sof = Buffer.from([0xff, 0xc0, 0, 17, 8, 960 >> 8, 960 & 255, 480 >> 8, 480 & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]); const body = Buffer.alloc(3000); for (let i = 0; i < body.length; i++) { const b = d[i % 32] ^ (i * 31 & 255); body[i] = b === 0xff ? 0x7f : b; } const com = Buffer.concat([Buffer.from([0xff, 0xfe, (body.length + 2) >> 8 & 255, (body.length + 2) & 255]), body]); const sos = Buffer.from([0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]); return Buffer.concat([head, sof, com, sos, Buffer.from([0x12, 0x34, 0x56, 0xff, 0xd9])]); };
const snap = () => E.snapshot();
const sameMap = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
const diffKeys = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
const barrier = n => { let c = 0, release; const gate = new Promise(r => { release = r; }); const tm = setTimeout(() => release(), 2500); tm.unref && tm.unref(); /* jaga-jaga: jangan menunggu selamanya bila pihak kedua tak pernah memulai transaksi */ E.fault.onBatchGet = async body => { if (!body.transaction) return; if (++c >= n) release(); await gate; }; return () => { E.fault.onBatchGet = null; }; };

const BUYER = "uid-pembeli-aaaa1111", BUYER2 = "uid-pembeli-bbbb2222";
async function world(o) {
  o = o || {}; boot(o.env, o.root); const f = user("fnd", "FOUNDER"), a = user("adm", "ADMIN"), b = user(BUYER), b2 = user(BUYER2);
  if (o.root) return { f, a, b, b2 };
  await setPay(f); await setShip(a);
  const dg = await mk(a, { name: "UJI Digital", fulfillment: "digital", priceIdr: 100000, stock: o.stock === undefined ? 20 : o.stock }), ph = await mk(a, { name: "UJI Fisik", category: "merch", fulfillment: "physical", priceIdr: 50000, stock: o.stock === undefined ? 20 : o.stock });
  return { f, a, b, b2, dg, ph };
}
const mkOrder = async (w, uid, lines) => { const phys = lines.some(l => l[0] === w.ph.id); const sub = lines.reduce((s, l) => s + (l[0] === w.dg.id ? 100000 : 50000) * l[1], 0);
  adv(7000); const r = await A(uid, Object.assign({ action: "orderCreate", key: K(), lines: L(...lines), expectTotal: sub + (phys ? 15000 : 0) }, phys ? { ship: SH, shipOpt: "s1" } : {})); ok(r, "pesanan"); return r.order; };
// Lucuti field khusus Stage 4 -> bentuk dokumen v46 (Stage 3). Stok TETAP tertahan (itulah inti masalah pesanan warisan).
const V47_ONLY = ["shipOpt", "expiresAt", "dueAt", "payTo", "payment", "pay", "history", "tracking", "stockRestored", "reviewFlag", "review"];
const toV46 = id => { const d = E.DB.get(`${E.ROOT}/storeOrders/${id}`); assert(d, "dokumen tidak ada"); for (const k of V47_ONLY) delete d.fields[k]; d.fields.shippingIdr = { nullValue: null }; d.fields.totalIdr = d.fields.subtotalIdr; return id; };
const legacy = async (w, uid, lines) => toV46((await mkOrder(w, uid, lines)).id);
const toolEnv = extra => Object.assign({}, process.env, extra || {});
const runTool = async (argv, extra) => { const lines = []; const r = await TOOL.run(argv, toolEnv(extra), { out: s => lines.push(s) }); return Object.assign(r, { text: lines.join("\n") }); };
const PID = () => JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT).project_id;
const APPLY_OK = { MSFX_ALLOW_PROD_WRITE: TOOL.PROD_OK };
const refused = async (argv, extra, re) => { let err = null; try { await runTool(argv, extra); } catch (e) { err = e; } assert(err && err.refuse, "harusnya DITOLAK, malah: " + (err ? err.message : "lolos")); if (re) assert(re.test(err.message), "pesan: " + err.message); return err; };

(async () => {
/* =============================== v47 TERHADAP PESANAN WARISAN =============================== */
out("— v47 terhadap pesanan warisan —");
await t("bentuk dokumen warisan = dokumen v46 (tanpa payTo/dueAt/payment/history), stok tertahan", async () => {
  const w = await world(); const before = stockOf(w.dg.id); const id = await legacy(w, w.b, [[w.dg.id, 2]]); const d = raw("storeOrders/" + id);
  for (const k of V47_ONLY) assert(!(k in d), "masih ada " + k);
  assert.strictEqual(d.status, "pending_payment"); assert.strictEqual(d.shippingIdr, null); assert.strictEqual(d.totalIdr, d.subtotalIdr); assert(d.items.every(i => i.held === true));
  assert.strictEqual(stockOf(w.dg.id), before - 2); assert.strictEqual(PYR.isLegacy(d), true);
});
await t("tampilan: pemilik & admin melihat legacy:true, tanpa rekening/tenggat, tidak bisa unggah, BISA dibatalkan; admin hanya punya aksi 'cancel'", async () => {
  const w = await world(); const id = await legacy(w, w.b, [[w.dg.id, 1]]);
  const o = await A(w.b, { action: "order", id }); ok(o); assert.strictEqual(o.order.legacy, true); assert.strictEqual(o.order.payTo, null); assert.strictEqual(o.order.expiresAt, null); assert.strictEqual(o.order.canUpload, false); assert.strictEqual(o.order.canCancel, true); assert.strictEqual(o.order.status, "pending_payment");
  const ad = await A(w.a, { action: "adminOrder", id }); ok(ad); assert.strictEqual(ad.order.legacy, true); assert.deepStrictEqual(ad.order.actions, ["cancel"]);
  const lst = await A(w.b, { action: "orders" }); ok(lst); assert(JSON.stringify(lst).includes(id));
});
await t("pesanan v47 BIASA (menunggu/ditolak/menunggu verifikasi/dibayar/kedaluwarsa) TIDAK dianggap warisan", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); assert.strictEqual(PYR.isLegacy(raw("storeOrders/" + o.id)), false); assert.strictEqual((await A(w.b, { action: "order", id: o.id })).order.legacy, false);
  const up = await A(w.b, { action: "proofSubmit", id: o.id, image: jpeg("x1").toString("base64") }); ok(up); assert.strictEqual(PYR.isLegacy(raw("storeOrders/" + o.id)), false);
  const f = (await A(w.a, { action: "adminOrder", id: o.id })).order; ok(await A(w.a, { action: "adminPayApprove", id: o.id, proofId: f.payment.proofId, receivedIdr: f.totalIdr })); assert.strictEqual(PYR.isLegacy(raw("storeOrders/" + o.id)), false);
  for (const st of ["rejected", "awaiting_verification", "paid", "expired", "cancelled"]) assert.strictEqual(PYR.isLegacy({ status: st }), false, st);
  assert.strictEqual(PYR.isLegacy({ status: "pending_payment", payTo: { number: "1" } }), false); assert.strictEqual(PYR.isLegacy({ status: "pending_payment", dueAt: 5 }), false); assert.strictEqual(PYR.isLegacy(null), false);
});
await t("bukti transfer untuk pesanan warisan DITOLAK server (409 legacy_order): tidak ada bukti/gambar tertulis, pesanan & stok tidak berubah", async () => {
  const w = await world(); const id = await legacy(w, w.b, [[w.dg.id, 1]]); const s0 = snap();
  no(await A(w.b, { action: "proofSubmit", id, image: jpeg("lg1").toString("base64") }), 409, "legacy_order", "unggah bukti");
  assert(sameMap(s0, snap()), "ada data berubah: " + diffKeys(s0, snap()).join(","));
  assert.strictEqual(E.count("storeProofs"), 0); assert.strictEqual(E.count("storeProofData"), 0);
});
await t("penyapu kedaluwarsa TIDAK pernah menyentuh pesanan warisan (tanpa dueAt) walau setahun lewat; stok tetap tertahan", async () => {
  const w = await world(); const id = await legacy(w, w.b, [[w.dg.id, 3]]); const held = stockOf(w.dg.id), s0 = snap();
  adv(365 * 864e5); const r = await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) }); assert.strictEqual(r.statusCode, 200);
  const j = JSON.parse(r.body); assert.strictEqual(j.expired, 0); assert.strictEqual(raw("storeOrders/" + id).status, "pending_payment"); assert.strictEqual(stockOf(w.dg.id), held);
  const d = diffKeys(s0, snap()).filter(k => !/storeMeta\/sweep$/.test(k)); assert.deepStrictEqual(d, [], "berubah: " + d.join(","));
});
await t("pembeli membatalkan pesanan warisan: stok kembali TEPAT sekali; ulang -> dup (stok tidak bertambah lagi)", async () => {
  const w = await world(); const s = stockOf(w.dg.id); const id = await legacy(w, w.b, [[w.dg.id, 4]]); assert.strictEqual(stockOf(w.dg.id), s - 4);
  const r = await A(w.b, { action: "orderCancel", id, key: K() }); ok(r); assert.strictEqual(r.order.status, "cancelled"); assert.strictEqual(stockOf(w.dg.id), s);
  const r2 = await A(w.b, { action: "orderCancel", id, key: K() }); ok(r2); assert.strictEqual(stockOf(w.dg.id), s, "stok ganda"); assert.strictEqual(raw("storeOrders/" + id).status, "cancelled");
});
await t("admin membatalkan pesanan warisan fisik: stok kembali, audit tercatat; pembeli lain tidak bisa membatalkan pesanan orang", async () => {
  const w = await world(); const s = stockOf(w.ph.id); const id = await legacy(w, w.b, [[w.ph.id, 2]]); assert.strictEqual(stockOf(w.ph.id), s - 2);
  no(await A(w.b2, { action: "orderCancel", id, key: K() }), 404, "not_found", "pembeli lain");
  const r = await A(w.a, { action: "adminOrderCancel", id, key: K(), reason: "Pesanan lama" }); ok(r); assert.strictEqual(stockOf(w.ph.id), s); assert.strictEqual(raw("storeOrders/" + id).status, "cancelled");
  assert(E.list("adminAudit").some(p => /store\.order\.cancel/.test(J(raw(p)))), "audit tak tercatat");
});
await t("pesanan warisan ikut dihitung pada batas pesanan menunggu pembayaran (5): checkout baru ditolak sampai dibatalkan", async () => {
  const w = await world({ stock: 50 }); const ids = []; for (let i = 0; i < 5; i++) ids.push(await legacy(w, w.b, [[w.dg.id, 1]]));
  adv(7000); no(await A(w.b, { action: "orderCreate", key: K(), lines: L([w.dg.id, 1]), expectTotal: 100000 }), 409, "too_many_pending", "batas");
  ok(await A(w.b, { action: "orderCancel", id: ids[0], key: K() })); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); assert(o.id);
});
await t("pesanan v46 yang SUDAH dibatalkan (cancelled, stok sudah dikembalikan v46): v47 tidak mengembalikan stok lagi; batal ulang oleh pembeli/admin = dup; penyapu mengabaikan", async () => {
  const w = await world(); const s = stockOf(w.dg.id); const id = await legacy(w, w.b, [[w.dg.id, 2]]);
  // meniru v46.cancelOrder: status cancelled + stok dikembalikan; TANPA stockRestored
  const d = E.DB.get(`${E.ROOT}/storeOrders/${id}`); d.fields.status = { stringValue: "cancelled" }; const c = E.DB.get(`${E.ROOT}/storeCatalog/${w.dg.id}`); c.fields.stock = { integerValue: String(s) };
  ok(await A(w.b, { action: "orderCancel", id, key: K() })); ok(await A(w.a, { action: "adminOrderCancel", id, key: K(), reason: "ulang" }));
  adv(30 * 864e5); await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) });
  assert.strictEqual(stockOf(w.dg.id), s, "stok ganda"); assert.strictEqual(raw("storeOrders/" + id).status, "cancelled");
});
await t("pesanan lain pembeli (v47 biasa) tidak terpengaruh ketika pesanan warisannya dibatalkan", async () => {
  const w = await world(); const lg = await legacy(w, w.b, [[w.dg.id, 1]]), nw = await mkOrder(w, w.b, [[w.dg.id, 1]]); const before = JSON.stringify(raw("storeOrders/" + nw.id));
  ok(await A(w.b, { action: "orderCancel", id: lg, key: K() })); assert.strictEqual(JSON.stringify(raw("storeOrders/" + nw.id)), before);
});

/* =============================== ALAT tools/store-legacy-orders.js =============================== */
out("— alat migrasi/pembatalan —");
const mixed = async () => {   // 2 warisan (digital+fisik, pembeli berbeda), 1 pesanan v47 biasa, 1 pesanan v47 sudah ada bukti
  const w = await world({ stock: 30 }); const l1 = await legacy(w, w.b, [[w.dg.id, 2]]), l2 = await legacy(w, w.b2, [[w.ph.id, 3]]), n1 = await mkOrder(w, w.b, [[w.dg.id, 1]]), n2 = await mkOrder(w, w.b2, [[w.dg.id, 1]]);
  ok(await A(w.b2, { action: "proofSubmit", id: n2.id, image: jpeg("mx").toString("base64") })); return Object.assign(w, { l1, l2, n1, n2 });
};
await t("report: BACA-SAJA (tidak ada yang berubah), hanya pesanan warisan, uid/pembeli disamarkan, stok tertahan dijumlah", async () => {
  const w = await mixed(); const s0 = snap(); const r = await runTool(["report", "--project", PID()]);
  assert(sameMap(s0, snap()), "report menulis data: " + diffKeys(s0, snap()).join(",")); assert.strictEqual(r.code, 0); assert.strictEqual(r.res.mode, "report");
  assert.deepStrictEqual(r.res.orders.map(o => o.id).sort(), [w.l1, w.l2].sort()); assert.strictEqual(r.res.legacyFound, 2); assert.strictEqual(r.res.scanned, 3);   // 3 berstatus pending_payment (n2 sudah awaiting_verification -> tidak ikut)
  assert(!r.text.includes(BUYER) && !r.text.includes(BUYER2) && !/Nama-uid-pembeli/.test(r.text), "PII tidak disamarkan"); assert(r.text.includes("uid-pe…"));
  const held = Object.fromEntries(r.res.stockHeld.map(s => [s.key, s.qty])); assert.strictEqual(held[w.dg.id], 2); assert.strictEqual(held[w.ph.id], 3);
});
await t("report --json: JSON valid & berisi struktur yang dijanjikan; tanpa gambar bukti/rekening/uid utuh", async () => {
  await mixed(); const r = await runTool(["report", "--project", PID(), "--json"]); const j = JSON.parse(r.text);
  assert.strictEqual(j.mode, "report"); assert(Array.isArray(j.orders) && j.orders.length === 2); assert(!r.text.includes(BUYER)); assert(!/0123456789|REKENING UJI/.test(r.text), "rekening bocor"); assert(!/"image"|base64/.test(r.text));
});
await t("cancel TANPA --apply = SIMULASI: tidak ada penulisan sama sekali", async () => {
  await mixed(); const s0 = snap(); const w0 = E.stats.writes; const r = await runTool(["cancel", "--project", PID()]); assert.strictEqual(r.res.mode, "cancel-dryrun"); assert(sameMap(s0, snap())); assert.strictEqual(E.stats.writes, w0); assert(/SIMULASI/.test(r.text)); assert.strictEqual(r.res.cancelled.length, 0);
});
await t("cancel --apply pada proyek PRODUKSI tanpa izin eksplisit Founder DITOLAK (tidak ada penulisan)", async () => {
  await mixed(); assert.strictEqual(PID(), TOOL.PROD_PID, "uji ini mengandaikan proyek tiruan = produksi"); const s0 = snap();
  await refused(["cancel", "--project", PID(), "--apply"], { MSFX_ALLOW_PROD_WRITE: undefined }, /PRODUKSI/); await refused(["cancel", "--project", PID(), "--apply"], { MSFX_ALLOW_PROD_WRITE: "ya" }, /PRODUKSI/); await refused(["cancel", "--project", PID(), "--apply"], { MSFX_ALLOW_PROD_WRITE: "1" }, /PRODUKSI/);
  assert(sameMap(s0, snap()));
});
await t("cancel --apply (izin ada): semua warisan batal, stok kembali tepat, alasan & audit tercatat; pesanan v47, poin, profil, bukti TIDAK tersentuh; ulang = 0 (idempoten)", async () => {
  const w = await mixed(); const s0 = snap(), dg0 = stockOf(w.dg.id), ph0 = stockOf(w.ph.id); const n1 = JSON.stringify(raw("storeOrders/" + w.n1.id)), n2 = JSON.stringify(raw("storeOrders/" + w.n2.id));
  const r = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK); assert.strictEqual(r.code, 0); assert.deepStrictEqual(r.res.cancelled.sort(), [w.l1, w.l2].sort());
  for (const id of [w.l1, w.l2]) { const d = raw("storeOrders/" + id); assert.strictEqual(d.status, "cancelled"); assert.strictEqual(d.cancel.reason, TOOL.DEFAULT_REASON); assert.strictEqual(d.cancel.by, "admin"); assert.strictEqual(d.stockRestored, true); assert(Array.isArray(d.history) && d.history.some(h => h.to === "cancelled")); }
  assert.strictEqual(stockOf(w.dg.id), dg0 + 2); assert.strictEqual(stockOf(w.ph.id), ph0 + 3);
  assert.strictEqual(JSON.stringify(raw("storeOrders/" + w.n1.id)), n1, "pesanan v47 biasa berubah"); assert.strictEqual(JSON.stringify(raw("storeOrders/" + w.n2.id)), n2, "pesanan v47 dengan bukti berubah");
  const changed = diffKeys(s0, snap()).map(k => k.slice(E.ROOT.length + 1).split("/")[0]); const allowed = new Set(["storeOrders", "storeCatalog", "storeMeta", "adminAudit"]); for (const c of changed) assert(allowed.has(c), "koleksi tak terduga berubah: " + c);
  assert(!changed.includes("pointWallets") && !changed.includes("pointLedger") && !changed.includes("storeProofs") && !changed.includes("storeProofData") && !changed.includes("profiles"));
  const aud = E.list("adminAudit").map(p => raw(p)).filter(a => a.action === "store.order.cancel"); assert.strictEqual(aud.length, 2); assert(aud.every(a => a.by === "system:migrasi-v47" && a.role === "SYSTEM"));
  const s1 = snap(), r2 = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK); assert.strictEqual(r2.res.selected, 0); assert.strictEqual(r2.res.cancelled.length, 0); assert(sameMap(s1, snap()), "jalan ulang menulis");
});
await t("pembeli bisa memesan lagi dengan alur baru setelah pesanan warisannya dibatalkan alat (batas 5 tidak lagi penuh)", async () => {
  const w = await world({ stock: 50 }); for (let i = 0; i < 5; i++) await legacy(w, w.b, [[w.dg.id, 1]]); adv(7000); no(await A(w.b, { action: "orderCreate", key: K(), lines: L([w.dg.id, 1]), expectTotal: 100000 }), 409, "too_many_pending");
  await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); assert(raw("storeOrders/" + o.id).dueAt > Date.now() && raw("storeOrders/" + o.id).payTo.number === CFG.number);
});
await t("proyek tidak cocok DITOLAK: --project != project_id service account; --project != proyek tertanam di lib; tanpa SA / SA bukan JSON", async () => {
  await mixed(); const s0 = snap();
  await refused(["report", "--project", "proyek-lain"], null, /tidak sama dengan project_id/); await refused(["report", "--project", PID()], { FIREBASE_SERVICE_ACCOUNT: "bukan json" }, /bukan JSON/); await refused(["report", "--project", PID()], { FIREBASE_SERVICE_ACCOUNT: "" }, /kosong/);
  await refused(["report", "--project", PID()], { FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: "x@y" }) }, /project_id/);
  await refused(["report", "--project", "proyek-lain"], { FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: "proyek-lain" }) }, /tertanam di lib/);
  assert(sameMap(s0, snap()));
});
await t("argumen tidak valid DITOLAK: perintah/opsi tak dikenal, report --apply, --project kosong, --limit di luar rentang, --reason pendek, --only tidak valid", async () => {
  for (const [argv, re] of [[[], /perintah/], [["hapus", "--project", "x"], /perintah/], [["report"], /--project/], [["report", "--project", "x", "--apply"], /baca-saja/], [["report", "--project", "x", "--bebas"], /tidak dikenal/],
    [["cancel", "--project", "x", "--limit", "0"], /--limit/], [["cancel", "--project", "x", "--limit", "9999"], /--limit/], [["cancel", "--project", "x", "--limit", "abc"], /--limit/], [["cancel", "--project", "x", "--reason", "x"], /--reason/], [["cancel", "--project", "x", "--only", "a/../b"], /tidak valid/], [["cancel", "--project", "x", "--only", ","], /kosong/]])
    await refused(argv, null, re);
});
await t("--only: hanya id yang disebut; id v47 biasa / id ngawur dilaporkan 'tidak ditemukan sebagai warisan' dan TIDAK disentuh", async () => {
  const w = await mixed(); const n1 = JSON.stringify(raw("storeOrders/" + w.n1.id)); const r = await runTool(["cancel", "--project", PID(), "--apply", "--only", [w.l1, w.n1.id, "OidNgawur0001"].join(",")], APPLY_OK);
  assert.deepStrictEqual(r.res.cancelled, [w.l1]); assert.deepStrictEqual(r.res.missing.sort(), [w.n1.id, "OidNgawur0001"].sort()); assert.strictEqual(raw("storeOrders/" + w.l2).status, "pending_payment"); assert.strictEqual(JSON.stringify(raw("storeOrders/" + w.n1.id)), n1);
});
await t("--limit: hanya N pesanan diproses, sisa dilaporkan; jalan berikutnya menyelesaikan sisanya tanpa stok ganda", async () => {
  const w = await world({ stock: 40 }); const s = stockOf(w.dg.id); for (let i = 0; i < 3; i++) await legacy(w, i % 2 ? w.b2 : w.b, [[w.dg.id, 2]]); assert.strictEqual(stockOf(w.dg.id), s - 6);
  const r = await runTool(["cancel", "--project", PID(), "--apply", "--limit", "2"], APPLY_OK); assert.strictEqual(r.res.cancelled.length, 2); assert.strictEqual(r.res.leftover, 1); assert.strictEqual(stockOf(w.dg.id), s - 2);
  const r2 = await runTool(["cancel", "--project", PID(), "--apply", "--limit", "2"], APPLY_OK); assert.strictEqual(r2.res.cancelled.length, 1); assert.strictEqual(stockOf(w.dg.id), s);
});
await t("kegagalan sebagian (komit gagal untuk 1 pesanan): kode keluar 3, pesanan lain tetap dibatalkan, jalan ulang menyelesaikan, stok tidak ganda", async () => {
  const w = await world({ stock: 40 }); const s = stockOf(w.dg.id); for (let i = 0; i < 3; i++) await legacy(w, w.b, [[w.dg.id, 1]]);
  E.fault.failCommit = 1; const r = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK); E.fault.failCommit = 0;
  assert.strictEqual(r.code, 3); assert.strictEqual(r.res.failed.length, 1); assert.strictEqual(r.res.cancelled.length, 2); assert.strictEqual(stockOf(w.dg.id), s - 1);
  const r2 = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK); assert.strictEqual(r2.code, 0); assert.strictEqual(r2.res.cancelled.length, 1); assert.strictEqual(stockOf(w.dg.id), s);
});
await t("penjaga di dalam transaksi: pesanan warisan yang ternyata punya jejak pembayaran DILEWATI (tidak dibatalkan, stok tetap) dan ditandai di laporan", async () => {
  const w = await world(); const id = await legacy(w, w.b, [[w.dg.id, 1]]); const d = E.DB.get(`${E.ROOT}/storeOrders/${id}`);
  d.fields.payment = E.enc({ status: "pending", n: 1, proofId: "PxTEST" }); d.fields.pay = E.enc([{ id: "PxTEST", at: 1, status: "pending" }]);
  const held = stockOf(w.dg.id); const r = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK);
  assert(/ADA JEJAK BUKTI/.test(r.text)); assert.deepStrictEqual(r.res.cancelled, []); assert.strictEqual(r.res.skipped.length, 1); assert.strictEqual(raw("storeOrders/" + id).status, "pending_payment"); assert.strictEqual(stockOf(w.dg.id), held);
});
await t("balapan: pembeli membatalkan sendiri BERSAMAAN dengan alat -> stok kembali tepat sekali, status akhir cancelled", async () => {
  const w = await world(); const s = stockOf(w.dg.id); const id = await legacy(w, w.b, [[w.dg.id, 3]]); const free = barrier(2);
  const [a, b] = await Promise.all([A(w.b, { action: "orderCancel", id, key: K() }), runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK)]); free();
  ok(a); assert.strictEqual(b.code, 0); assert.strictEqual(raw("storeOrders/" + id).status, "cancelled"); assert.strictEqual(stockOf(w.dg.id), s, "stok ganda/hilang: " + stockOf(w.dg.id) + " vs " + s);
  assert.strictEqual(E.list("adminAudit").map(p => raw(p)).filter(x => x.action === "store.order.cancel").length <= 1, true);
});
await t("balapan: alat BERSAMAAN dengan penyapu terjadwal pada campuran pesanan -> setiap pesanan ditangani sekali; invarian stok terjaga", async () => {
  const w = await mixed(); adv(3 * 864e5); const hold0 = stockOf(w.dg.id) + stockOf(w.ph.id); const free = barrier(2);
  const [a, b] = await Promise.all([runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK), require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) })]); free();
  assert.strictEqual(a.code, 0); assert.strictEqual(b.statusCode, 200);
  assert.strictEqual(raw("storeOrders/" + w.l1).status, "cancelled"); assert.strictEqual(raw("storeOrders/" + w.l2).status, "cancelled"); assert.strictEqual(raw("storeOrders/" + w.n1.id).status, "expired"); assert.strictEqual(raw("storeOrders/" + w.n2.id).status, "awaiting_verification");
  assert.strictEqual(stockOf(w.dg.id) + stockOf(w.ph.id), hold0 + 2 + 3 + 1);   // l1(2)+l2(3)+n1(1) kembali; n2 (bukti menunggu verifikasi) TETAP menahan
});
await t("tidak ada rahasia di keluaran/log alat & handler: tanpa private_key, rekening, token, gambar bukti", async () => {
  await mixed(); const r1 = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK), r2 = await runTool(["report", "--project", PID(), "--json"]); const all = r1.text + r2.text + LOG.join("\n");
  assert(!/PRIVATE KEY|private_key|Bearer |client_email/.test(all)); assert(!/0123456789|REKENING UJI/.test(r1.text + r2.text));
});

/* =============================== PEMBERSIHAN TENGGAT BASI (dasar rollback) =============================== */
out("— sapuan: tenggat basi —");
await t("tenggat basi pada pesanan yang sudah tidak terbuka (mis. dibatalkan kode v46 setelah rollback) dibuang oleh sapuan; tidak mengubah status/stok; dokumen lain utuh", async () => {
  const w = await world(); const s = stockOf(w.dg.id); const o = await mkOrder(w, w.b, [[w.dg.id, 2]]);
  // meniru v46.cancelOrder pada dokumen v47: status cancelled + stok kembali, dueAt & field lain TETAP
  const d = E.DB.get(`${E.ROOT}/storeOrders/${o.id}`); d.fields.status = { stringValue: "cancelled" }; E.DB.get(`${E.ROOT}/storeCatalog/${w.dg.id}`).fields.stock = { integerValue: String(s) };
  assert(typeof raw("storeOrders/" + o.id).dueAt === "number"); adv(3 * 864e5); const before = raw("storeOrders/" + o.id);
  const r = JSON.parse((await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) })).body); assert.strictEqual(r.expired, 0); assert.strictEqual(r.skipped, 1);
  const after = raw("storeOrders/" + o.id); assert(!("dueAt" in after), "dueAt basi masih ada"); const strip = x => { const c = Object.assign({}, x); delete c.dueAt; return JSON.stringify(c); }; assert.strictEqual(strip(after), strip(before)); assert.strictEqual(stockOf(w.dg.id), s);
  delete require.cache[require.resolve("../netlify/functions/_impl/store-expire.js")]; adv(60e3); const r2 = JSON.parse((await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) })).body); assert.strictEqual(r2.scanned, 0, "masih jadi kandidat");
});
await t("tenggat basi TIDAK dibuang dari pesanan yang masih terbuka tetapi belum jatuh tempo, maupun dari pesanan terbuka yang jatuh tempo (itu dikedaluwarsakan normal)", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const due = raw("storeOrders/" + o.id).dueAt; adv(60e3);
  await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) }); assert.strictEqual(raw("storeOrders/" + o.id).dueAt, due); assert.strictEqual(raw("storeOrders/" + o.id).status, "pending_payment");
  delete require.cache[require.resolve("../netlify/functions/_impl/store-expire.js")]; adv(25 * 3600e3); const r = JSON.parse((await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) })).body); assert.strictEqual(r.expired, 1); assert.strictEqual(raw("storeOrders/" + o.id).status, "expired");
});
await t("pesanan TERBUKA yang jatuh tempo tetapi ada bukti menunggu (keadaan janggal) dilewati dan tenggatnya TIDAK dibuang (hanya pesanan yang sudah tidak terbuka dibersihkan)", async () => {
  const w = await world(); const o = await mkOrder(w, w.b, [[w.dg.id, 1]]); const d = E.DB.get(`${E.ROOT}/storeOrders/${o.id}`); d.fields.payment = E.enc({ status: "pending", n: 1, proofId: "PxTEST" });
  const due = raw("storeOrders/" + o.id).dueAt, held = stockOf(w.dg.id); adv(3 * 864e5); const r = JSON.parse((await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) })).body);
  assert.strictEqual(r.expired, 0); assert.strictEqual(r.skipped, 1); assert.strictEqual(raw("storeOrders/" + o.id).dueAt, due, "dueAt dibuang"); assert.strictEqual(raw("storeOrders/" + o.id).status, "pending_payment"); assert.strictEqual(stockOf(w.dg.id), held);
});
await t("kandidat basi (>= batas 50 per sapuan) tidak membuat pesanan yang benar-benar jatuh tempo kelaparan: setelah dibersihkan, pesanan jatuh tempo ikut diproses", async () => {
  const w = await world(); const base = await mkOrder(w, w.b, [[w.dg.id, 1]]); const src = E.DB.get(`${E.ROOT}/storeOrders/${base.id}`), due0 = raw("storeOrders/" + base.id).dueAt;
  const clone = (id, status, dueAt) => { const f = JSON.parse(JSON.stringify(src.fields)); f.status = { stringValue: status }; f.dueAt = { integerValue: String(dueAt) }; E.DB.set(`${E.ROOT}/storeOrders/${id}`, { fields: f, ver: 1 }); };
  for (let i = 0; i < 51; i++) clone("Ostale" + String(i).padStart(3, "0"), "cancelled", due0 - 10000 + i);   // 51 pesanan "dibatalkan v46" dengan dueAt basi, LEBIH TUA dari pesanan nyata
  adv(3 * 864e5); let last, first;
  for (let i = 0; i < 3; i++) { delete require.cache[require.resolve("../netlify/functions/_impl/store-expire.js")]; adv(60e3); last = JSON.parse((await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) })).body); if (!i) first = last; }
  assert.strictEqual(first.scanned, 50, "sapuan pertama dibatasi 50 kandidat"); assert.strictEqual(raw("storeOrders/" + base.id).status, "expired", "pesanan jatuh tempo kelaparan");
  for (let i = 0; i < 51; i++) assert(!("dueAt" in raw("storeOrders/Ostale" + String(i).padStart(3, "0"))), "dueAt basi tersisa"); assert.strictEqual(last.scanned, 0);
});

/* =============================== BANDING DENGAN v46 ASLI + ROLLBACK (butuh MSFX_V46_DIR) =============================== */
out("— v46 asli: bentuk dokumen & rollback —");
const v46World = async () => {   // produk + pesanan dibuat oleh handler v46 ASLI
  boot(null, V46); const a = user("adm", "ADMIN"), b = user(BUYER), b2 = user(BUYER2); user("fnd", "FOUNDER");
  const r = await A(a, { action: "adminSave", key: K(), product: PRODUCT({ name: "UJI v46", stock: 10 }) }); ok(r, "v46 simpan"); const s = await A(a, { action: "adminStatus", key: K(), id: r.item.id, to: "published", expectV: r.item.v }); ok(s, "v46 terbit");
  return { a, b, b2, pid: r.item.id };
};
const v46Order = async (w, uid, qty, price) => { const r = await A(uid, { action: "orderCreate", key: K(), lines: L([w.pid, qty]), expectTotal: (price || 150000) * qty }); ok(r, "v46 pesan"); return r.order.id; };
await tv46("fidelitas fixture: dokumen warisan buatan alat uji memiliki himpunan field & tipe yang SAMA dengan dokumen yang ditulis handler v46 ASLI", async () => {
  const w = await v46World(); const real = raw("storeOrders/" + await v46Order(w, w.b, 1));
  boot(); const f = user("fnd", "FOUNDER"), a = user("adm", "ADMIN"); await setPay(f); await setShip(a);
  const dg = await mk(a, { name: "UJI Digital", priceIdr: 100000, stock: 20 }); const o = await A(w.b, { action: "orderCreate", key: K(), lines: L([dg.id, 1]), expectTotal: 100000 }); ok(o); toV46(o.order.id); const mine = raw("storeOrders/" + o.order.id);
  assert.deepStrictEqual(Object.keys(mine).sort(), Object.keys(real).sort()); for (const k of Object.keys(real)) assert.strictEqual(Object.prototype.toString.call(mine[k]), Object.prototype.toString.call(real[k]), "tipe " + k);
  assert.deepStrictEqual(Object.keys(mine.items[0]).sort(), Object.keys(real.items[0]).sort());
});
await tv46("pesanan yang dibuat handler v46 ASLI diperlakukan sebagai warisan oleh v47.1: bukti ditolak, alat membatalkan, stok kembali", async () => {
  const w = await v46World(); const id1 = await v46Order(w, w.b, 2), id2 = await v46Order(w, w.b2, 1); const s = raw("storeCatalog/" + w.pid).stock; assert.strictEqual(s, 7);
  boot(); user("fnd", "FOUNDER");   // roll-forward ke v47.1
  assert.strictEqual(PYR.isLegacy(raw("storeOrders/" + id1)), true); no(await A(w.b, { action: "proofSubmit", id: id1, image: jpeg("v46a").toString("base64") }), 409, "legacy_order");
  const r = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK); assert.deepStrictEqual(r.res.cancelled.sort(), [id1, id2].sort()); assert.strictEqual(raw("storeCatalog/" + w.pid).stock, 10);
});
await tv46("ROLLBACK v47 -> v46 -> v47: data utuh, tidak ada stok ganda; v46 tak dapat memproses status Stage 4 (dicatat), dapat membatalkan pesanan menunggu; sapuan v47 membersihkan sisa tenggat", async () => {
  const w = await world({ stock: 10 }); const o1 = await mkOrder(w, w.b, [[w.dg.id, 1]]), o2 = await mkOrder(w, w.b, [[w.dg.id, 1]]), o3 = await mkOrder(w, w.b, [[w.dg.id, 1]]), o4 = await mkOrder(w, w.b2, [[w.dg.id, 1]]);
  for (const o of [o2, o3]) ok(await A(w.b, { action: "proofSubmit", id: o.id, image: jpeg("rb" + o.id).toString("base64") }));
  const f2 = (await A(w.a, { action: "adminOrder", id: o2.id })).order, f3 = (await A(w.a, { action: "adminOrder", id: o3.id })).order;
  ok(await A(w.a, { action: "adminPayApprove", id: o2.id, proofId: f2.payment.proofId, receivedIdr: f2.totalIdr })); ok(await A(w.a, { action: "adminPayReject", id: o3.id, proofId: f3.payment.proofId, reason: "Nominal tidak sesuai" }));
  const proofsBefore = JSON.stringify([...E.list("storeProofs"), ...E.list("storeProofData")].sort().map(p => raw(p))); const paid0 = JSON.stringify(raw("storeOrders/" + o2.id)), stock0 = stockOf(w.dg.id); assert.strictEqual(stock0, 6);
  // ---- ROLLBACK: handler v46 ----
  boot(null, V46);
  const v = await A(w.b, { action: "order", id: o2.id }); ok(v); assert.strictEqual(v.order.status, "paid"); assert.strictEqual(v.order.canCancel, false);   // v46 menampilkan status mentah (tidak punya label) tetapi tidak error
  const v3 = await A(w.b, { action: "order", id: o3.id }); ok(v3); assert.strictEqual(v3.order.canCancel, false);
  no(await A(w.b, { action: "orderCancel", id: o3.id, key: K() }), 409, "not_cancellable", "v46 batal ditolak"); no(await A(w.a, { action: "adminOrderCancel", id: o2.id, key: K(), reason: "uji" }), 409, "not_cancellable", "v46 admin batal dibayar");
  no(await A(w.b, { action: "proofSubmit", id: o1.id, image: "AAAA" }), 400, "bad_action", "v46 tak punya proofSubmit"); no(await A(w.a, { action: "adminPayApprove", id: o2.id, proofId: "x", receivedIdr: 1 }), 400, "bad_action", "v46 tak punya verifikasi");
  ok(await A(w.b, { action: "orderCancel", id: o1.id, key: K() })); assert.strictEqual(stockOf(w.dg.id), stock0 + 1);   // v46 membatalkan pesanan menunggu & mengembalikan stok
  assert.strictEqual(JSON.stringify(raw("storeOrders/" + o2.id)), paid0, "pesanan dibayar berubah oleh v46");
  assert.strictEqual(JSON.stringify([...E.list("storeProofs"), ...E.list("storeProofData")].sort().map(p => raw(p))), proofsBefore, "bukti berubah");
  const v46new = await v46Order({ pid: w.dg.id }, w.b2, 1, 100000);   // pesanan baru oleh v46 setelah rollback = warisan (v47.1 harus mengenalinya)
  assert.strictEqual(stockOf(w.dg.id), stock0 + 1 - 1);
  // ---- ROLL-FORWARD: v47.1 ----
  boot(); toks.clear(); user("fnd", "FOUNDER");
  ok(await A(w.b, { action: "orderCancel", id: o1.id, key: K() })); assert.strictEqual(stockOf(w.dg.id), stock0, "stok ganda setelah roll-forward");
  adv(3 * 864e5); const r = JSON.parse((await require("../netlify/functions/_impl/store-expire.js").handler({ body: JSON.stringify({ next_run: "x" }) })).body); assert.strictEqual(r.errors, 0);
  assert.strictEqual(raw("storeOrders/" + o1.id).status, "cancelled"); assert(!("dueAt" in raw("storeOrders/" + o1.id)), "dueAt basi tersisa"); assert.strictEqual(raw("storeOrders/" + o3.id).status, "expired"); assert.strictEqual(raw("storeOrders/" + o4.id).status, "expired");
  assert.strictEqual(JSON.stringify(raw("storeOrders/" + o2.id)), paid0); const held = 2;   // o2 dibayar menahan 1; pesanan baru v46 (warisan) menahan 1 sampai alat dijalankan
  assert.strictEqual(10 - stockOf(w.dg.id), held, "invarian stok: " + stockOf(w.dg.id));
  assert.strictEqual(PYR.isLegacy(raw("storeOrders/" + v46new)), true); const rr = await runTool(["cancel", "--project", PID(), "--apply"], APPLY_OK); assert.deepStrictEqual(rr.res.cancelled, [v46new]); assert.strictEqual(stockOf(w.dg.id), 9);
});
await tv46("paket v46 tidak memuat fungsi terjadwal store-expire / jadwalnya: mengembalikan kode ke v46 otomatis mematikan penjadwal", async () => {
  assert(!fs.existsSync(path.join(V46, "netlify", "functions", "store-expire.js"))); const toml = fs.readFileSync(path.join(V46, "netlify.toml"), "utf8"); assert(!/store-expire/.test(toml)); assert(/news-tick/.test(toml));
  assert(/\[functions\."store-expire"\]/.test(fs.readFileSync(path.join(__dirname, "..", "netlify.toml"), "utf8")));
});

__selesai = true; out((fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal, ${skip} dilewati   (tiruan: bukan Firestore/Netlify sungguhan)`);
if (fail) { out(bad.join("\n")); process.exit(1); }
})().catch(e => { out("GALAT FATAL: " + (e && e.stack || e)); process.exit(1); });
