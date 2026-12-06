// Uji BACKEND MSFX Store 2.0 (Stage 3): skema produk (varian/fitur/spesifikasi), kuotasi keranjang, pesanan (idempotensi, stok transaksional, snapshot), Pesanan Saya,
// pembatalan, otorisasi admin & isolasi data. Handler ASLI netlify/functions/_impl/store.js + lib/st-*.js terhadap Firestore REST & identitytoolkit TIRUAN (tests/helpers/st-env.js).
// BUKAN Firestore sungguhan, BUKAN Security Rules, BUKAN Netlify. Semua data = FIXTURE UJI (hanya di memori proses). Jalankan: node tests/store-orders.test.js
"use strict";
// Penjaga harness: bila proses berhenti sebelum ringkasan akhir tercetak (mis. satu tes macet menunggu sesuatu yang tak pernah datang), keluar dengan kode GAGAL, bukan 0.
let __selesai = false; process.on("exit", () => { if (!__selesai) { process.exitCode = 1; process.stderr.write("\nGAGAL: pengujian berhenti sebelum selesai (ada tes yang macet / tidak pernah selesai)\n"); } });

const assert = require("assert");
const REAL_NOW = Date.now.bind(Date), T0 = Date.parse("2026-10-15T05:00:00Z"), P0 = REAL_NOW();
let off = 0, autoAdv = true; Date.now = () => T0 + (REAL_NOW() - P0) + off;
const adv = ms => { off += Math.round(ms); };
const E = require("./helpers/st-env.js"), RU = require("../netlify/lib/st-rules.js");
const out = s => process.stdout.write(s + "\n");
const LOG = []; console.log = (...a) => LOG.push(a.join(" ")); console.error = (...a) => LOG.push("ERR " + a.join(" "));

let pass = 0, fail = 0; const bad = [];
const t = async (name, fn) => {
  E.reset(); LOG.length = 0; off = 0; autoAdv = true;
  try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e && e.message || e).split("\n")[0]); out("  GAGAL  " + name + "\n         " + String(e && e.stack || e).split("\n").slice(0, 4).join("\n         ")); }
};
const toks = new Map(), tk = (uid, o) => { if (o) return E.token(uid, o); const c = toks.get(uid); if (c && Date.now() - c.at < 20 * 60e3) return c.t; const x = E.token(uid); toks.set(uid, { t: x, at: Date.now() }); return x; };
let mod, call;
// Stage 4: pesanan butuh rekening BCA & (untuk barang fisik) opsi ongkir yang diisi admin. Di tes Stage 3 ini keduanya disemai sebagai FIXTURE (rekening fiktif; opsi s1 = ongkir 0 'fixture Stage 3')
// supaya angka lama (total = subtotal) tetap berlaku. Perilaku Stage 4 (ongkir, bukti, verifikasi) diuji di tests/store-pay.test.js.
const seedPayShip = () => { const now = Date.now(); E.seed("storeMeta/payment", { bank: "BCA", number: "0123456789", name: "REKENING UJI MSFX", branch: "", note: "", deadlineHours: 24, v: 1, updatedAt: new Date(now), updatedBy: "fixture" });
  E.seed("storeMeta/shipping", { options: [{ id: "s1", label: "Fixture Stage 3 (ongkir 0)", feeIdr: 0, note: "", active: true }], sseq: 1, v: 1, updatedAt: new Date(now), updatedBy: "fixture" }); };
const boot = env => { toks.clear(); mod = E.load(Object.assign({ STORE_V2: "1", STORE_DEADLINE_MS: null }, env || {}, { __bare: undefined })); if (!(env && env.__bare)) seedPayShip(); mod._t.reset(); call = E.api(mod); return mod; };
const user = (uid, role = "MEMBER") => { E.prof(uid, role); return uid; };
const J = o => JSON.stringify(o);
const A = (uid, body, o) => call(tk(uid), body, o);
const ok = (r, msg) => assert.strictEqual(r.ok, true, (msg || "") + " " + J({ http: r.http, code: r.code, error: r.error, field: r.field }));
const no = (r, http, code) => { assert.strictEqual(r.ok, false, "harusnya ditolak: " + (r.raw || "").slice(0, 200)); if (http) assert.strictEqual(r.http, http, "HTTP " + r.http + " " + (r.raw || "").slice(0, 160)); if (code) assert.strictEqual(r.code, code, "code " + r.code + " " + (r.error || "")); };
let kn = 0; const K = () => "key-" + (++kn) + "-" + Math.random().toString(36).slice(2, 10);
const P = o => Object.assign({ name: "Produk Uji A", category: "terminal", fulfillment: "digital", priceIdr: 150000, summary: "Ringkasan uji", desc: "Deskripsi uji", images: [], badge: "", featured: false, sortOrder: 0, stock: null }, o);
const save = (uid, product, o) => A(uid, Object.assign({ action: "adminSave", key: K(), product }, o || {}));
const status = (uid, id, to, v, o) => A(uid, Object.assign({ action: "adminStatus", key: K(), id, to, expectV: v }, o || {}));
const mk = async (uid, over, pub) => { const r = await save(uid, P(Object.assign({ maxQty: 50 }, over))); ok(r, "buat"); if (pub) { const s = await status(uid, r.item.id, "published", r.item.v); ok(s, "terbitkan"); return s.item; } return r.item; };
const cat = (uid, extra) => A(uid, Object.assign({ action: "catalog" }, extra || {}));
const L = (...a) => a.map(([pid, qty, vid, seen]) => ({ pid, vid: vid || null, qty, seen: seen === undefined ? null : seen }));
const cart = (uid, lines) => A(uid, { action: "cart", lines });
const ord = (uid, lines, total, extra, k) => (autoAdv && adv(7000), A(uid, Object.assign({ action: "orderCreate", key: k || K(), lines, expectTotal: total }, extra && extra.ship && extra.shipOpt === undefined ? Object.assign({ shipOpt: "s1" }, extra) : extra || {})));
const SH = { name: "Penerima Uji", phone: "081234567890", address: "Jl. Uji Coba No. 1, RT 01/RW 02", city: "Kota Uji", postal: "12345" };
const V = o => Object.assign({ label: "M", priceIdr: 100000, stock: 5 }, o);
const stockOf = id => E.read("storeCatalog/" + id).stock;
const vstock = (id, vid) => E.read("storeCatalog/" + id).variants.find(v => v.id === vid).stock;
const rev = () => (E.read("storeMeta/catalog") || {}).rev || 0;
const ids = col => E.list(col).map(p => p.split("/")[1]);
const snapOf = cols => { const m = new Map(); for (const [k, v] of E.snapshot()) { const c = k.slice(E.ROOT.length + 1).split("/")[0]; if (cols.includes(c)) m.set(k, v); } return m; };
const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
const OWN = ["storeCatalog", "storeMeta", "adminAudit", "storeOrders", "storeIdem"];
const others = () => { const m = new Map(); for (const [k, v] of E.snapshot()) { const c = k.slice(E.ROOT.length + 1).split("/")[0]; if (!OWN.includes(c)) m.set(k, v); } return m; };

(async () => {
/* =============================== SKEMA PRODUK =============================== */
out("— Skema produk (varian, fitur, spesifikasi, batas jumlah) —");
await t("varian: ID ditetapkan SERVER (v1, v2…), urutan terjaga, harga & stok per varian; harga/stok produk harus kosong bila ada varian", async () => {
  boot(); const a = user("adm", "ADMIN");
  const r = await save(a, P({ name: "Kaos Uji", category: "merch", fulfillment: "physical", priceIdr: null, variants: [V({ label: "S", stock: 2 }), V({ label: "M", priceIdr: 110000, stock: null }), V({ label: "L", priceIdr: null, stock: 0 })] })); ok(r);
  assert.deepStrictEqual(r.item.variants.map(v => v.id), ["v1", "v2", "v3"]); assert.deepStrictEqual(r.item.variants.map(v => v.label), ["S", "M", "L"]);
  assert.strictEqual(E.read("storeCatalog/" + r.item.id).vseq, 3);
  no(await save(a, P({ variants: [V({})], priceIdr: 5000 })), 400, "bad_input"); assert.strictEqual((await save(a, P({ variants: [V({})], priceIdr: 5000 }))).field, "priceIdr");
  const s = await save(a, P({ variants: [V({})], priceIdr: null, stock: 3 })); no(s, 400, "bad_input"); assert.strictEqual(s.field, "stock");
  assert.strictEqual(E.count("storeCatalog"), 1);
});
await t("varian: validasi (label kosong/ganda/panjang, harga desimal/0/teks, stok negatif/teks, field tak dikenal, >20, bukan array, ID klien tak dikenal/ganda)", async () => {
  boot(); const a = user("adm", "ADMIN"); const bd = async (variants, msg) => { const r = await save(a, P({ priceIdr: null, variants })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "variants", msg); assert.match(r.error, /^Varian \d+: |maksimal|harus/, msg); };
  await bd([V({ label: "" })], "label kosong"); await bd([V({ label: "   " })], "label spasi"); await bd([V({ label: "x".repeat(41) })], "label 41");
  await bd([V({ label: "Besar" }), V({ label: "besar" })], "label ganda (tanpa peduli huruf besar)"); await bd([V({ priceIdr: 1.5 })], "desimal"); await bd([V({ priceIdr: 0 })], "nol"); await bd([V({ priceIdr: "1000" })], "teks");
  await bd([V({ priceIdr: 1e9 + 1 })], "terlalu besar"); await bd([V({ stock: -1 })], "stok negatif"); await bd([V({ stock: "5" })], "stok teks"); await bd([V({ stock: 2.5 })], "stok desimal");
  await bd([Object.assign(V({}), { status: "paid" })], "field tak dikenal"); await bd(Array.from({ length: 21 }, (_, i) => V({ label: "V" + i })), ">20"); await bd("bukan array", "bukan array"); await bd([null], "null"); await bd([[1]], "array");
  await bd([Object.assign(V({}), { id: "v9" })], "ID tak dikenal pada produk baru");
  await bd([Object.assign(V({ label: "A" }), { id: "x1" }), V({ label: "B" })], "ID format salah"); assert.strictEqual(E.count("storeCatalog"), 0);
  const ok20 = await save(a, P({ priceIdr: null, variants: Array.from({ length: 20 }, (_, i) => V({ label: "V" + i })) })); ok(ok20); assert.strictEqual(ok20.item.variants.length, 20);
});
await t("varian: ID stabil saat ubah; varian dihapus TIDAK dipakai ulang (vseq); ID tak dikenal/ganda ditolak; stok per varian bisa diubah admin", async () => {
  boot(); const a = user("adm", "ADMIN"); const r = await save(a, P({ priceIdr: null, variants: [V({ label: "S" }), V({ label: "M" }), V({ label: "L" })] })); ok(r); let it = r.item; const [v1, v2, v3] = it.variants;
  // hapus M, ubah label S, tambah XL -> id baru v4 (bukan v2)
  const u = await save(a, P({ priceIdr: null, variants: [{ id: v1.id, label: "Small", priceIdr: 90000, stock: 9 }, { id: v3.id, label: "L", priceIdr: 100000, stock: 5 }, { label: "XL", priceIdr: 120000, stock: 1 }] }), { id: it.id, expectV: it.v }); ok(u);
  assert.deepStrictEqual(u.item.variants.map(v => v.id), ["v1", "v3", "v4"]); assert.strictEqual(u.item.variants[0].label, "Small"); assert.strictEqual(u.item.variants[0].stock, 9);
  const w = await save(a, P({ priceIdr: null, variants: [{ id: "v2", label: "Hantu", priceIdr: 1000, stock: 1 }] }), { id: it.id, expectV: u.item.v }); no(w, 400, "bad_input"); assert.strictEqual(w.field, "variants");   // v2 sudah pensiun
  const x = await save(a, P({ priceIdr: null, variants: [{ id: "v1", label: "A", priceIdr: 1000, stock: 1 }, { id: "v1", label: "B", priceIdr: 1000, stock: 1 }] }), { id: it.id, expectV: u.item.v }); no(x, 400, "bad_input");
  const y = await save(a, P({ priceIdr: null, variants: [{ label: "Baru", priceIdr: 5000, stock: 1 }] }), { id: it.id, expectV: u.item.v }); ok(y); assert.strictEqual(y.item.variants[0].id, "v5");
});
await t("fitur, spesifikasi, batas jumlah: validasi & bawaan (fisik=10, selain itu=1); admin bisa mengubah 1–50", async () => {
  boot(); const a = user("adm", "ADMIN");
  const d = await save(a, P({})); ok(d); assert.strictEqual(d.item.maxQty, 1); assert.deepStrictEqual(d.item.features, []); assert.deepStrictEqual(d.item.specs, []);
  const ph = await save(a, P({ category: "merch", fulfillment: "physical" })); ok(ph); assert.strictEqual(ph.item.maxQty, 10);
  const mx = await save(a, P({ fulfillment: "mixed" })); assert.strictEqual(mx.item.maxQty, 10);
  const ok1 = await save(a, P({ maxQty: 3, features: ["Fitur satu", "Fitur dua"], specs: [{ k: "Platform", v: "MT5" }, { k: "Lisensi", v: "Sesuai paket" }] })); ok(ok1); assert.strictEqual(ok1.item.maxQty, 3); assert.deepStrictEqual(ok1.item.features, ["Fitur satu", "Fitur dua"]); assert.strictEqual(ok1.item.specs[1].v, "Sesuai paket");
  for (const q of [0, 51, -1, 2.5, "3"]) { const r = await save(a, P({ maxQty: q })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "maxQty"); }
  for (const f of [["x"], Array.from({ length: 11 }, (_, i) => "Fitur " + i), ["a".repeat(121)], "bukan array", [5]]) { const r = await save(a, P({ features: f })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "features"); }
  for (const s of [[{ k: "", v: "x" }], [{ k: "a", v: "" }], [{ k: "a".repeat(31), v: "x" }], [{ k: "a", v: "b".repeat(81) }], [{ k: "a", v: "b", z: 1 }], Array.from({ length: 13 }, (_, i) => ({ k: "K" + i, v: "V" })), [["a", "b"]], "x"]) { const r = await save(a, P({ specs: s })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "specs"); }
});
await t("tampilan member: katalog tanpa varian/stok; item memuat varian (soldOut/buy), fitur, spesifikasi; harga = termurah (priceFrom); admin melihat stok angka per varian", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1");
  const p = await mk(a, { name: "Kaos Uji", category: "merch", fulfillment: "physical", priceIdr: null, features: ["Bahan uji"], specs: [{ k: "Warna", v: "Hitam" }], variants: [V({ label: "S", priceIdr: 90000, stock: 0 }), V({ label: "M", priceIdr: 100000, stock: 4 }), V({ label: "L", priceIdr: null, stock: 4 })] }, true);
  const c = await cat(m); ok(c); const it = c.items[0]; assert.strictEqual(it.priceIdr, 90000); assert.strictEqual(it.priceFrom, true); assert.strictEqual(it.hasVariants, true); assert.strictEqual(it.purchasable, true); assert.strictEqual(it.soldOut, false); assert.strictEqual(it.ship, true);
  assert(!("variants" in it) && !("features" in it) && !("specs" in it), "daftar katalog ringkas"); assert(!c.raw.includes('"stock"'), "stok tidak bocor di katalog");
  const d = await A(m, { action: "item", id: p.id }); ok(d); assert(!d.raw.includes('"stock"'), "stok tidak bocor di detail"); assert(!d.raw.includes("vseq"));
  assert.deepStrictEqual(d.item.variants.map(v => [v.label, v.soldOut, v.buy]), [["S", true, false], ["M", false, true], ["L", false, false]]); assert.deepStrictEqual(d.item.features, ["Bahan uji"]); assert.deepStrictEqual(d.item.specs, [{ k: "Warna", v: "Hitam" }]);
  const ad = await A(a, { action: "adminList" }); ok(ad); assert.deepStrictEqual(ad.items[0].variants.map(v => v.stock), [0, 4, 4]);
  const all0 = await mk(a, { name: "Semua Habis", priceIdr: null, variants: [V({ stock: 0 })] }, true); const c2 = await cat(m); assert.strictEqual(c2.items.find(x => x.id === all0.id).soldOut, true); assert.strictEqual(c2.items.find(x => x.id === all0.id).purchasable, false);
});
await t("struktur untuk SEMUA jenis produk (digital, EA/indikator, terminal, merchandise, Academy, membership, bundling) tersimpan & terbaca utuh — data uji, bukan produk resmi", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1");
  const cases = [
    { name: "UJI Digital", category: "ea", fulfillment: "digital", priceIdr: 1000 },
    { name: "UJI Terminal", category: "terminal", fulfillment: "digital", priceIdr: null, variants: [V({ label: "Paket A", priceIdr: 2000, stock: null }), V({ label: "Paket B", priceIdr: 3000, stock: null })], features: ["Fitur uji 1"], specs: [{ k: "Uji", v: "Ya" }] },
    { name: "UJI Merch", category: "merch", fulfillment: "physical", priceIdr: null, variants: [V({ label: "S / Hitam", priceIdr: 4000, stock: 3 }), V({ label: "M / Putih", priceIdr: 4000, stock: 2 })] },
    { name: "UJI Academy", category: "academy", fulfillment: "service", priceIdr: null, variants: [V({ label: "Program uji", priceIdr: 5000, stock: 10 })] },
    { name: "UJI Membership", category: "membership", fulfillment: "membership", priceIdr: null, variants: [V({ label: "1 bulan uji", priceIdr: 6000, stock: null }), V({ label: "3 bulan uji", priceIdr: 15000, stock: null })] },
    { name: "UJI Bundling", category: "bundle", fulfillment: "mixed", priceIdr: 7000, features: ["Isi uji A", "Isi uji B"], stock: 5 }];
  for (const c of cases) { const it = await mk(a, c, true); const d = await A(m, { action: "item", id: it.id }); ok(d); assert.strictEqual(d.item.category, c.category); assert.strictEqual(d.item.fulfillment, c.fulfillment); assert.strictEqual(d.item.ship, c.fulfillment === "physical" || c.fulfillment === "mixed"); assert.strictEqual(d.item.hasVariants, !!c.variants); assert.strictEqual(d.item.purchasable, true); }
  assert.strictEqual((await cat(m)).items.length, 6);
});
await t("gambar hasil unggah Storage: hanya storage:storeImages/<folder>/<berkas>.jpg; png/path lain/traversal/folder pendek/skema campur ditolak", async () => {
  boot(); const a = user("adm", "ADMIN"), good = "storage:storeImages/Pabc123/aB3_-xyz90.jpg";
  const r = await save(a, P({ images: [good, "https://cdn.contoh.co/x.png", "/store/img/a.jpg"] })); ok(r); assert.deepStrictEqual(r.item.images, [good, "https://cdn.contoh.co/x.png", "/store/img/a.jpg"]);
  for (const u of ["storage:storeImages/Pabc123/aB3_-xyz90.png", "storage:other/Pabc123/aB3_-xyz90.jpg", "storage:storeImages/../x/aB3_-xyz90.jpg", "storage:storeImages/abc/aB3_-xyz90.jpg", "storage:storeImages/Pabc123/short.jpg", "storage:storeImages/Pabc123/a/b/aB3_-xyz90.jpg", "storage:/storeImages/Pabc123/aB3_-xyz90.jpg", "storage:storeImages/Pabc123/aB3_-xyz90.jpg ", "gs://bucket/storeImages/Pabc123/aB3_-xyz90.jpg", "storage:storeImages/Pabc123/aB3_xyz90.jpg\n"]) { const x = await save(a, P({ images: [u] })); no(x, 400, "bad_input"); assert.strictEqual(x.field, "images", u); }
  assert.strictEqual(RU.imageOk(good), true); assert.strictEqual(RU.imageOk("storage:storeImages/Pabc123/aB3_-xyz90.jpg?x=1"), false);
  const m = user("m1"); await status(a, r.item.id, "published", r.item.v); const c = await cat(m); assert.strictEqual(c.items[0].images[0], good);   // rujukan (bukan URL bertoken) yang disimpan & dikirim
});

await t("saklar unggah gambar STORE_UPLOAD: bawaan MATI; hanya admin yang melihat ready:true; member selalu ready:false; nilai aneh = mati (saklar bukan izin Storage)", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); assert.deepStrictEqual((await A(a, { action: "config" })).upload, { ready: false });
  for (const v of ["0", "off", "", "yes please", "2"]) { boot({ STORE_UPLOAD: v }); user("adm", "ADMIN"); assert.strictEqual((await A(a, { action: "config" })).upload.ready, false, v); }
  boot({ STORE_UPLOAD: "1" }); user("adm", "ADMIN"); user("m1"); assert.deepStrictEqual((await A(a, { action: "config" })).upload, { ready: true }); assert.deepStrictEqual((await A(m, { action: "config" })).upload, { ready: false });
  boot({ STORE_UPLOAD: "true", STORE_V2: null }); user("adm", "ADMIN"); assert.strictEqual((await A(a, { action: "config" })).upload.ready, true);
});

/* =============================== KERANJANG (KUOTASI) =============================== */
out("— Keranjang: kuotasi di server —");
await t("harga & total dihitung SERVER; harga yang 'dilihat' klien (seen) tidak memengaruhi total; klien tidak bisa menyisipkan harga/total", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p1 = await mk(a, { name: "Satu", priceIdr: 10000 }, true), p2 = await mk(a, { name: "Dua", priceIdr: 25000, fulfillment: "physical", category: "merch" }, true);
  const r = await cart(m, L([p1.id, 1, null, 1], [p2.id, 3, null, 25000])); ok(r); assert.strictEqual(r.subtotalIdr, 10000 + 75000); assert.strictEqual(r.count, 4); assert.strictEqual(r.ship, true); assert.strictEqual(r.blocking, false);
  assert.deepStrictEqual(r.lines.map(l => [l.unitIdr, l.lineIdr, l.priceChanged, l.ok]), [[10000, 10000, true, true], [25000, 75000, false, true]]);   // seen=1 palsu -> hanya menandai "harga berubah"
  for (const extra of [{ unitIdr: 1 }, { price: 1 }, { total: 1 }, { lineIdr: 1 }, { stock: 99 }, { status: "published" }]) no(await cart(m, [Object.assign({ pid: p1.id, qty: 1 }, extra)]), 400, "bad_input");
  const e = await cart(m, []); ok(e); assert.strictEqual(e.subtotalIdr, 0); assert.strictEqual(E.count("storeOrders"), 0);
});
await t("produk diarsipkan / draft / tidak ada -> unavailable & memblokir; subtotal hanya baris yang sah", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const good = await mk(a, { priceIdr: 5000 }, true), arch = await mk(a, { name: "Arsip", priceIdr: 7000 }, true), dr = await mk(a, { name: "Draft", priceIdr: 8000 });
  ok(await status(a, arch.id, "archived", arch.v));
  const r = await cart(m, L([good.id, 2], [arch.id, 1], [dr.id, 1], ["P-tidak-ada", 1])); ok(r); assert.deepStrictEqual(r.lines.map(l => [l.ok, l.issues[0]]), [[true, undefined], [false, "unavailable"], [false, "unavailable"], [false, "unavailable"]]);
  assert.strictEqual(r.subtotalIdr, 10000); assert.strictEqual(r.blocking, true); assert(!r.raw.includes("Arsip") && !r.raw.includes("Draft"), "nama produk tak terbit tidak bocor");
});
await t("stok habis, melebihi stok, melebihi batas per pesanan, varian tidak valid, tanpa harga", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1");
  const sold = await mk(a, { name: "Habis", priceIdr: 1000, stock: 0 }, true), low = await mk(a, { name: "Sisa Dua", priceIdr: 1000, stock: 2, maxQty: 5 }, true), lim = await mk(a, { name: "Batas Tiga", priceIdr: 1000, maxQty: 3 }, true), nop = await mk(a, { name: "Tanpa Harga", priceIdr: null }, true);
  const vp = await mk(a, { name: "Berpilihan", priceIdr: null, variants: [V({ label: "A", stock: 1 })] }, true), plain = await mk(a, { name: "Biasa", priceIdr: 1000 }, true);
  const r = await cart(m, L([sold.id, 1], [low.id, 3], [lim.id, 4], [nop.id, 1], [vp.id, 1], [vp.id, 1, "v99"], [plain.id, 1, "v1"], [plain.id, 2]));
  ok(r); const is = r.lines.map(l => l.issues[0] || "ok"); assert.deepStrictEqual(is, ["sold_out", "qty_over_stock", "qty_over_limit", "no_price", "variant_invalid", "variant_invalid", "variant_invalid", "ok"]);
  assert.strictEqual(r.lines[1].avail, 2); assert.strictEqual(r.lines[2].avail, 3); assert.strictEqual(r.lines[7].lineIdr, 2000);
  const ok1 = await cart(m, L([vp.id, 1, "v1"])); assert.strictEqual(ok1.lines[0].ok, true); assert.strictEqual(ok1.lines[0].variantLabel, "A");
  const s2 = await cart(m, L([vp.id, 2, "v1"])); assert.strictEqual(s2.lines[0].issues[0], "qty_over_stock");
});
await t("perubahan harga terdeteksi: seen berbeda -> priceChanged; setelah admin mengubah harga kuotasi memakai harga BARU", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 10000 }, true);
  assert.strictEqual((await cart(m, L([p.id, 1, null, 10000]))).lines[0].priceChanged, false);
  const u = await save(a, P({ priceIdr: 12000, maxQty: 50 }), { id: p.id, expectV: p.v }); ok(u);   // admin menulis -> cache instance dibersihkan
  const r = await cart(m, L([p.id, 2, null, 10000])); assert.strictEqual(r.lines[0].unitIdr, 12000); assert.strictEqual(r.lines[0].priceChanged, true); assert.strictEqual(r.subtotalIdr, 24000);
});
await t("validasi baris: jumlah 0/negatif/desimal/teks/>99, >20 baris, ID buruk, field asing; baris ganda digabung; tanpa token ditolak", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, maxQty: 50 }, true);
  for (const q of [0, -1, 1.5, "2", 100, null, undefined, NaN, Infinity]) no(await cart(m, [{ pid: p.id, qty: q }]), 400, "bad_input");
  for (const bad of ["../x", "a b", "x".repeat(41), "", 5, null]) no(await cart(m, [{ pid: bad, qty: 1 }]), 400, "bad_input");
  no(await cart(m, [{ pid: p.id, qty: 1, vid: "x" }]), 400, "bad_input"); no(await cart(m, [{ pid: p.id, qty: 1, seen: -1 }]), 400, "bad_input"); no(await cart(m, [{ pid: p.id, qty: 1, seen: 1.5 }]), 400, "bad_input");
  no(await cart(m, Array.from({ length: 21 }, () => ({ pid: p.id, qty: 1 }))), 400, "bad_input"); no(await cart(m, "lines"), 400, "bad_input"); no(await cart(m, [null]), 400, "bad_input"); no(await cart(m, [[]]), 400, "bad_input");
  const g = await cart(m, [{ pid: p.id, qty: 2 }, { pid: p.id, qty: 3 }]); ok(g); assert.strictEqual(g.lines.length, 1); assert.strictEqual(g.lines[0].qty, 5); assert.strictEqual(g.subtotalIdr, 5000);
  const big = await cart(m, Array.from({ length: 20 }, (_, i) => ({ pid: p.id + (i ? "x" + i : ""), qty: 1 }))); ok(big);
  no(await call(null, { action: "cart", lines: [] }), 401, "no_token");
});

/* =============================== PESANAN =============================== */
out("— Pesanan: pembuatan, snapshot, total di server —");
await t("pesanan dibuat: pending_payment, ID unik berawalan waktu terbalik, nomor MSFX-yymmdd-…, snapshot item, total server, ongkir null; stok ditahan; pemilik bisa membacanya", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { name: "Alat Uji", priceIdr: 20000, stock: 10, images: ["https://cdn.contoh.co/a.png"] }, true), q = await mk(a, { name: "Layanan Uji", priceIdr: 5000, fulfillment: "service", category: "academy" }, true);
  const r0 = rev(); const r = await ord(m, L([p.id, 3], [q.id, 1]), 65000); ok(r); const o = r.order;
  assert.strictEqual(r.dup, false); assert.strictEqual(o.status, "pending_payment"); assert.strictEqual(o.statusLabel, "Menunggu Pembayaran"); assert.match(o.id, /^O[0-9a-z]{9}[0-9a-f]{6}$/); assert.match(o.no, /^MSFX-261015-[A-HJKMNP-Z2-9]{5}$/);
  assert.strictEqual(o.subtotalIdr, 65000); assert.strictEqual(o.totalIdr, 65000); assert.strictEqual(o.shippingIdr, null); assert.strictEqual(o.needsShipping, false); assert.strictEqual(o.ship, null); assert.strictEqual(o.canCancel, true); assert.strictEqual(o.pv, false);
  assert.deepStrictEqual(o.items.map(i => [i.name, i.qty, i.unitIdr, i.lineIdr]), [["Alat Uji", 3, 20000, 60000], ["Layanan Uji", 1, 5000, 5000]]); assert.strictEqual(o.items[0].image, "https://cdn.contoh.co/a.png");
  assert.strictEqual(stockOf(p.id), 7); assert.strictEqual(rev(), r0, "stok berkurang tanpa mengubah status HABIS -> nomor revisi katalog tidak naik");
  const raw = E.read("storeOrders/" + o.id); assert.strictEqual(raw.uid, m); assert.strictEqual(raw.items[0].held, true); assert.strictEqual(raw.items[1].held, false);   // stok terlacak ditahan; tak terbatas tidak
  for (const k of ["paid", "access", "download", "license", "token", "discount"]) assert(!(k in raw), "tidak boleh ada field " + k);
  assert.strictEqual(raw.payment.status, "none", "Stage 4: ada objek payment, tetapi status 'none' sampai admin menyetujui bukti"); assert.strictEqual(raw.payment.n, 0);   // DIUBAH SENGAJA di Stage 4 (Stage 3: tidak ada field payment)
  const g = await A(m, { action: "order", id: o.id }); ok(g); assert.strictEqual(g.order.no, o.no); const l = await A(m, { action: "orders" }); ok(l); assert.strictEqual(l.items.length, 1); assert.strictEqual(l.items[0].qty, 4); assert.strictEqual(l.items[0].first, "Alat Uji");
  for (const w of ['"held"', '"sig"', '"uid"', '"buyer":'])   // Stage 4: kata "buyer" muncul sebagai LABEL PERAN di riwayat status (by:"buyer"), bukan nama pembeli -> yang dilarang adalah KUNCI buyer assert(!r.raw.includes(w) && !g.raw.includes(w), "bocor di tampilan member: " + w);
  assert.strictEqual(E.count("storeIdem"), 1);
});
await t("klien TIDAK bisa menyetel harga/total/status/diskon/uid/pembayaran: field itu diabaikan; expectTotal salah -> 409 price_changed (tidak dipakai sebagai total)", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 20000 }, true);
  const r = await ord(m, L([p.id, 2]), 40000, { totalIdr: 1, subtotalIdr: 1, status: "paid", discount: 99, discountIdr: 99999, uid: "orang-lain", paid: true, payment: { status: "ok" }, shippingIdr: 0, access: true, price: 1, role: "ADMIN" }); ok(r);
  assert.strictEqual(r.order.totalIdr, 40000); assert.strictEqual(r.order.status, "pending_payment"); const raw = E.read("storeOrders/" + r.order.id); assert.strictEqual(raw.uid, m); assert.strictEqual(raw.shippingIdr, null); assert(!("discount" in raw) && !("paid" in raw) && raw.payment.status === "none" && !("access" in raw));
  for (const w of [1, 39999, 40001, 0]) { const x = await ord(m, L([p.id, 2]), w); no(x, 409, "price_changed"); assert.strictEqual(x.quote.subtotalIdr, 40000); }
  for (const w of [-1, 1.5, "40000", null, undefined, NaN]) no(await ord(m, L([p.id, 2]), w), 400, "bad_input");
  assert.strictEqual(E.count("storeOrders"), 1); assert.strictEqual(stockOf(p.id), null);
});
await t("perubahan harga antara keranjang dan checkout: 409 + kuotasi baru; konfirmasi total baru -> sukses; snapshot memakai harga saat order & TIDAK berubah saat admin mengubah harga lagi", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 10000 }, true);
  const u = await save(a, P({ priceIdr: 15000, maxQty: 50 }), { id: p.id, expectV: p.v }); ok(u);
  const x = await ord(m, L([p.id, 2, null, 10000]), 20000); no(x, 409, "price_changed"); assert.strictEqual(x.quote.lines[0].unitIdr, 15000); assert.strictEqual(x.quote.lines[0].priceChanged, true); assert.strictEqual(E.count("storeOrders"), 0);
  const y = await ord(m, L([p.id, 2, null, 15000]), 30000); ok(y); assert.strictEqual(y.order.items[0].unitIdr, 15000);
  ok(await save(a, P({ priceIdr: 99000, maxQty: 50 }), { id: p.id, expectV: u.item.v }));
  const g = await A(m, { action: "order", id: y.order.id }); assert.strictEqual(g.order.items[0].unitIdr, 15000); assert.strictEqual(g.order.totalIdr, 30000);   // snapshot
});
await t("stok habis / kuantitas melebihi stok / stok tepat habis: ditolak tanpa efek; qty = stok berhasil lalu produk HABIS (revisi naik, katalog member langsung HABIS)", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"), m2 = user("m2"); const p0 = await mk(a, { name: "Nol", priceIdr: 1000, stock: 0 }, true), p3 = await mk(a, { name: "Tiga", priceIdr: 1000, stock: 3, maxQty: 5 }, true);
  const before = snapOf(OWN);
  let x = await ord(m, L([p0.id, 1]), 1000); no(x, 409, "cart_invalid"); assert.strictEqual(x.quote.lines[0].issues[0], "sold_out");
  x = await ord(m, L([p3.id, 4]), 4000); no(x, 409, "cart_invalid"); assert.strictEqual(x.quote.lines[0].issues[0], "qty_over_stock"); assert.strictEqual(x.quote.lines[0].avail, 3);
  assert(same(before, snapOf(OWN)), "penolakan tidak boleh mengubah data apa pun");
  const r0 = rev(); const y = await ord(m, L([p3.id, 3]), 3000); ok(y); assert.strictEqual(stockOf(p3.id), 0); assert.strictEqual(rev(), r0 + 1, "HABIS berubah -> revisi katalog naik");
  const c = await cat(m2); assert.strictEqual(c.items.find(i => i.id === p3.id).soldOut, true); assert.strictEqual(c.items.find(i => i.id === p3.id).purchasable, false);
  no(await ord(m2, L([p3.id, 1]), 1000), 409, "cart_invalid");
});
await t("produk diarsipkan / dijadikan draft setelah masuk keranjang -> 409 cart_invalid (unavailable), tanpa pesanan dan tanpa perubahan stok", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 5 }, true); ok(await status(a, p.id, "archived", p.v));
  const x = await ord(m, L([p.id, 1]), 1000); no(x, 409, "cart_invalid"); assert.strictEqual(x.quote.lines[0].issues[0], "unavailable"); assert.strictEqual(E.count("storeOrders"), 0); assert.strictEqual(stockOf(p.id), 5);
});
await t("varian: stok per varian berkurang sendiri-sendiri; varian tidak valid/dihapus ditolak; varian tanpa harga/habis tidak bisa dibeli; total memakai harga varian", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { name: "Kaos", category: "merch", fulfillment: "physical", priceIdr: null, variants: [V({ label: "S", priceIdr: 90000, stock: 2 }), V({ label: "M", priceIdr: 100000, stock: 5 }), V({ label: "L", priceIdr: null, stock: 5 }), V({ label: "XL", priceIdr: 120000, stock: 0 })] }, true);
  const [s, mm, l, xl] = p.variants;
  const r = await ord(m, L([p.id, 2, s.id], [p.id, 1, mm.id]), 280000, { ship: SH }); ok(r); assert.strictEqual(vstock(p.id, s.id), 0); assert.strictEqual(vstock(p.id, mm.id), 4); assert.strictEqual(vstock(p.id, l.id), 5);
  assert.deepStrictEqual(r.order.items.map(i => [i.variantLabel, i.qty, i.unitIdr]), [["S", 2, 90000], ["M", 1, 100000]]);
  for (const [vid, code] of [[l.id, "no_price"], [xl.id, "sold_out"], ["v99", "variant_invalid"], [null, "variant_invalid"], [s.id, "sold_out"]]) { const x = await ord(m, L([p.id, 1, vid]), 100000, { ship: SH }); no(x, 409, "cart_invalid"); assert.strictEqual(x.quote.lines[0].issues[0], code, String(vid)); }
  assert.strictEqual(E.count("storeOrders"), 1);
});
await t("kuantitas tidak valid -> 400 (0, negatif, desimal, teks, null, >99, keranjang kosong, >20 baris, baris asing); melebihi batas per pesanan -> 409; tidak ada tulis", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, maxQty: 2 }, true); const before = snapOf(OWN);
  for (const q of [0, -1, 1.5, "1", null, 100, 1000]) no(await ord(m, [{ pid: p.id, qty: q }], 1000), 400, "bad_input");
  no(await ord(m, [], 0), 400, "bad_input"); no(await ord(m, Array.from({ length: 21 }, () => ({ pid: p.id, qty: 1 })), 1000), 400, "bad_input"); no(await ord(m, [{ pid: p.id, qty: 1, unitIdr: 1 }], 1000), 400, "bad_input"); no(await ord(m, "x", 0), 400, "bad_input");
  const x = await ord(m, L([p.id, 3]), 3000); no(x, 409, "cart_invalid"); assert.strictEqual(x.quote.lines[0].issues[0], "qty_over_limit"); assert(same(before, snapOf(OWN)));
  for (const k of [undefined, null, "", "pendek", "x".repeat(81), "spasi spasi spasi", 12345678]) no(await A(m, { action: "orderCreate", key: k, lines: L([p.id, 1]), expectTotal: 1000 }), 400, "bad_input");
});
await t("alamat pengiriman: wajib & divalidasi untuk barang fisik/campuran; layanan/digital: alamat DIABAIKAN (tidak disimpan); catatan ≤200", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const ph = await mk(a, { name: "Fisik", category: "merch", fulfillment: "physical", priceIdr: 10000, stock: 50 }, true), dg = await mk(a, { name: "Digital", priceIdr: 5000 }, true), mx = await mk(a, { name: "Campur", category: "bundle", fulfillment: "mixed", priceIdr: 7000 }, true);
  const f = async (ship, field) => { const r = await ord(m, L([ph.id, 1]), 10000, { ship, shipOpt: "s1" }); no(r, 400, "bad_input"); assert.strictEqual(r.field, field, J(ship) + " -> " + r.error); };
  await f(undefined, "ship_name"); await f(null, "ship_name"); await f("x", "ship_name"); await f(Object.assign({}, SH, { name: "A" }), "ship_name"); await f(Object.assign({}, SH, { phone: "abc12345" }), "ship_phone"); await f(Object.assign({}, SH, { phone: "123" }), "ship_phone");
  await f(Object.assign({}, SH, { address: "pendek" }), "ship_address"); await f(Object.assign({}, SH, { city: "" }), "ship_city"); await f(Object.assign({}, SH, { postal: "123" }), "ship_postal"); await f(Object.assign({}, SH, { postal: 12345 }), "ship_postal"); await f(Object.assign({}, SH, { email: "x@y.z" }), "ship_name");
  assert.strictEqual(E.count("storeOrders"), 0); assert.strictEqual(stockOf(ph.id), 50);
  const good = await ord(m, L([ph.id, 2]), 20000, { ship: Object.assign({}, SH, { postal: "" }), note: "Kirim sore hari" }); ok(good); assert.strictEqual(good.order.needsShipping, true); assert.strictEqual(good.order.ship.city, "Kota Uji"); assert.strictEqual(good.order.note, "Kirim sore hari"); assert.strictEqual(good.order.shippingIdr, 0, "Stage 4: ongkir = tarif opsi yang dipilih (fixture 0); Stage 3: null"); assert.strictEqual(good.order.shipOpt.id, "s1"); assert.strictEqual(good.order.totalIdr, 20000);
  const d = await ord(m, L([dg.id, 1]), 5000, { ship: SH }); ok(d); assert.strictEqual(d.order.needsShipping, false); assert.strictEqual(d.order.ship, null); assert.strictEqual(E.read("storeOrders/" + d.order.id).ship, null);
  const mix = await ord(m, L([mx.id, 1]), 7000); no(mix, 400, "bad_input");
  const n = await ord(m, L([dg.id, 1]), 5000, { note: "x".repeat(201) }); no(n, 400, "bad_input"); assert.strictEqual(n.field, "note");
});

out("— Pesanan: idempotensi, balapan, kegagalan, batas —");
await t("idempotensi: kunci sama dikirim ulang -> pesanan SAMA, stok berkurang SEKALI, dup:true; kunci sama dengan isi berbeda -> 409 key_reused; kunci beda -> pesanan baru", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 10, maxQty: 5 }, true); const k = K();
  const r1 = await ord(m, L([p.id, 2]), 2000, null, k); ok(r1); assert.strictEqual(r1.dup, false); const r2 = await ord(m, L([p.id, 2]), 2000, null, k); ok(r2); assert.strictEqual(r2.dup, true); assert.strictEqual(r2.order.id, r1.order.id); assert.strictEqual(r2.order.no, r1.order.no);
  assert.strictEqual(E.count("storeOrders"), 1); assert.strictEqual(stockOf(p.id), 8);
  no(await ord(m, L([p.id, 3]), 3000, null, k), 409, "key_reused"); assert.strictEqual(stockOf(p.id), 8);
  const other = user("m2"); const ro = await ord(other, L([p.id, 2]), 2000, null, k); ok(ro); assert.strictEqual(ro.dup, false); assert.notStrictEqual(ro.order.id, r1.order.id);   // kunci yang sama milik pengguna lain = pesanan terpisah milik pengguna lain
  assert.strictEqual(E.count("storeOrders"), 2); assert.strictEqual(stockOf(p.id), 6);
  const r3 = await ord(m, L([p.id, 2]), 2000); ok(r3); assert.notStrictEqual(r3.order.id, r1.order.id); assert.strictEqual(E.count("storeOrders"), 3); assert.strictEqual(stockOf(p.id), 4);
});
await t("idempotensi paralel: 6 permintaan serentak dengan kunci sama -> tepat 1 pesanan, stok berkurang sekali; semua balasan menunjuk pesanan yang sama", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 10, maxQty: 5 }, true); const k = K();
  const rs = await Promise.all(Array.from({ length: 6 }, () => ord(m, L([p.id, 2]), 2000, null, k)));
  for (const r of rs) ok(r); assert.strictEqual(new Set(rs.map(r => r.order.id)).size, 1); assert.strictEqual(rs.filter(r => !r.dup).length, 1); assert.strictEqual(E.count("storeOrders"), 1); assert.strictEqual(E.count("storeIdem"), 1); assert.strictEqual(stockOf(p.id), 8);
});
await t("balapan stok terakhir: stok 3, 6 pembeli serentak (kunci berbeda) -> tepat 3 berhasil, 3 ditolak; stok akhir 0 (tidak negatif); tidak ada pesanan ganda", async () => {
  boot(); const a = user("adm", "ADMIN"); const p = await mk(a, { priceIdr: 1000, stock: 3 }, true); const us = Array.from({ length: 6 }, (_, i) => user("buyer" + i));
  const rs = await Promise.all(us.map(u => ord(u, L([p.id, 1]), 1000)));
  const okN = rs.filter(r => r.ok).length, fail = rs.filter(r => !r.ok); assert.strictEqual(okN, 3, J(rs.map(r => r.code))); for (const f of fail) { assert.strictEqual(f.http, 409); assert.strictEqual(f.code, "cart_invalid"); assert.strictEqual(f.quote.lines[0].issues[0], "sold_out"); }
  assert.strictEqual(stockOf(p.id), 0); assert.strictEqual(E.count("storeOrders"), 3); assert.strictEqual(new Set(rs.filter(r => r.ok).map(r => r.order.id)).size, 3);
});
await t("balapan satu pembeli, dua kunci serentak untuk 1 stok tersisa: hanya satu pesanan", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 1 }, true);
  const rs = await Promise.all([ord(m, L([p.id, 1]), 1000), ord(m, L([p.id, 1]), 1000)]); assert.strictEqual(rs.filter(r => r.ok).length, 1); assert.strictEqual(stockOf(p.id), 0); assert.strictEqual(E.count("storeOrders"), 1);
});
await t("kegagalan backend: commit gagal -> 503 tanpa pesanan/penanda/stok setengah jadi, kirim ulang kunci yang sama berhasil SEKALI; kuota Firestore habis -> 503 db_unavailable; Firestore menggantung -> 504", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 5 }, true); const k = K(), before = snapOf(OWN);
  E.fault.failCommit = 1; const x = await ord(m, L([p.id, 2]), 2000, null, k); no(x, 503, "db_unavailable"); assert(same(before, snapOf(OWN)), "tidak ada tulis setengah jadi"); assert.strictEqual(E.count("storeOrders"), 0); assert.strictEqual(E.count("storeIdem"), 0);
  const y = await ord(m, L([p.id, 2]), 2000, null, k); ok(y); assert.strictEqual(y.dup, false); assert.strictEqual(stockOf(p.id), 3); assert.strictEqual(E.count("storeOrders"), 1);
  E.fault.quota = true; const z = await ord(m, L([p.id, 1]), 1000); no(z, 503, "db_unavailable"); assert.match(z.stage || "", /get_429|query_429/); E.fault.quota = false; assert.strictEqual(stockOf(p.id), 3);
  boot({ STORE_DEADLINE_MS: "300" }); user("m1"); E.fault.hang = true; const h = await ord(m, L([p.id, 1]), 1000); no(h, 504, "timeout"); E.fault.hang = false; assert.strictEqual(stockOf(p.id), 3);
});
await t("tabrakan transaksi (ABORTED) diulang otomatis; hasil tetap benar (1 pesanan, stok berkurang sekali)", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 5 }, true); E.fault.abortNext = 2;
  const r = await ord(m, L([p.id, 1]), 1000); ok(r); assert.strictEqual(E.count("storeOrders"), 1); assert.strictEqual(stockOf(p.id), 4);
});
await t("batas pesanan menunggu pembayaran (5): ke-6 ditolak 409 too_many_pending; pengiriman ulang kunci lama tetap dijawab; batal satu -> bisa lagi; dibatalkan tidak dihitung", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000 }, true); const rs = []; const k0 = K();
  for (let i = 0; i < 5; i++) { adv(1000); const r = await ord(m, L([p.id, 1]), 1000, null, i === 0 ? k0 : undefined); ok(r); rs.push(r.order); }
  const x = await ord(m, L([p.id, 1]), 1000); no(x, 409, "too_many_pending"); assert.strictEqual(E.count("storeOrders"), 5);
  const dup = await ord(m, L([p.id, 1]), 1000, null, k0); ok(dup); assert.strictEqual(dup.dup, true);   // replay tidak terhalang batas
  ok(await A(m, { action: "orderCancel", id: rs[2].id })); ok(await ord(m, L([p.id, 1]), 1000)); no(await ord(m, L([p.id, 1]), 1000), 409, "too_many_pending");
  const m2 = user("m2"); ok(await ord(m2, L([p.id, 1]), 1000));   // batas per pengguna
});
await t("toko tertutup (STORE_V2 mati): member tidak bisa mengeluarkan kuotasi/pesanan (503 disabled); admin boleh (pratinjau) dan pesanan ditandai pv=true", async () => {
  boot({ STORE_V2: null }); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 4 }, true);
  for (const b of [{ action: "cart", lines: L([p.id, 1]) }, { action: "orderCreate", key: K(), lines: L([p.id, 1]), expectTotal: 1000 }, { action: "orders" }, { action: "order", id: "Oabc" }, { action: "orderCancel", id: "Oabc" }]) no(await A(m, b), 503, "disabled");
  const r = await ord(a, L([p.id, 1]), 1000); ok(r); assert.strictEqual(r.order.pv, true); assert.strictEqual(E.count("storeOrders"), 1); assert.strictEqual(stockOf(p.id), 3);
});

/* =============================== AKSES, OTORISASI =============================== */
out("— Autentikasi & akses pesanan —");
await t("tanpa autentikasi: SEMUA aksi Stage 3 ditolak 401 (tanpa token, token sampah, kedaluwarsa, anonim, email belum terverifikasi)", async () => {
  boot(); const a = user("adm", "ADMIN"); const p = await mk(a, { priceIdr: 1000 }, true);
  const acts = [{ action: "cart", lines: L([p.id, 1]) }, { action: "orderCreate", key: K(), lines: L([p.id, 1]), expectTotal: 1000 }, { action: "orders" }, { action: "order", id: "Oabc" }, { action: "orderCancel", id: "Oabc" }, { action: "adminOrders" }, { action: "adminOrder", id: "Oabc" }, { action: "adminOrderCancel", id: "Oabc" }];
  const before = snapOf(OWN);
  for (const b of acts) { no(await call(null, b), 401, "no_token"); no(await call("sampah", b), 401, "invalid_token"); no(await call(E.token("x", { exp: Math.floor(Date.now() / 1000) - 3600 }), b), 401, "token_expired"); no(await call(E.token("x", { anon: true }), b), 401, "anonymous"); no(await call(E.token("x", { verified: false }), b), 401, "email_unverified"); }
  assert(same(before, snapOf(OWN)));
});
await t("akses pesanan pengguna LAIN: baca -> 404, batal -> 404 (tanpa efek), daftar hanya milik sendiri; member tidak bisa aksi admin pesanan (403) dan tidak melihat ID/uid orang lain", async () => {
  boot(); const a = user("adm", "ADMIN"), u1 = user("u1"), u2 = user("u2"), u3 = user("u3"); const p = await mk(a, { priceIdr: 1000, stock: 10 }, true);
  const o1 = (await ord(u1, L([p.id, 2]), 2000)).order, o2 = (await ord(u2, L([p.id, 1]), 1000)).order; assert.strictEqual(stockOf(p.id), 7);
  no(await A(u2, { action: "order", id: o1.id }), 404, "not_found"); no(await A(u2, { action: "orderCancel", id: o1.id }), 404, "not_found"); no(await A(u3, { action: "order", id: o1.id }), 404, "not_found");
  assert.strictEqual(E.read("storeOrders/" + o1.id).status, "pending_payment"); assert.strictEqual(stockOf(p.id), 7);
  const l2 = await A(u2, { action: "orders" }); ok(l2); assert.deepStrictEqual(l2.items.map(i => i.id), [o2.id]); assert(!l2.raw.includes(o1.id) && !l2.raw.includes("u1"), "tidak bocor"); assert.deepStrictEqual((await A(u3, { action: "orders" })).items, []);
  for (const b of [{ action: "adminOrders" }, { action: "adminOrder", id: o1.id }, { action: "adminOrderCancel", id: o1.id, reason: "x" }]) { const r = await A(u2, b); no(r, 403, "admin_only"); assert(!r.raw.includes(o1.no)); }
  assert.strictEqual(E.read("storeOrders/" + o1.id).status, "pending_payment");
  for (const id of ["../x", "a/b", "x".repeat(41), "", 5]) no(await A(u1, { action: "order", id }), 400, "bad_input");
  no(await A(u1, { action: "order", id: "O000000000ffffff" }), 404, "not_found");
});
await t("Pesanan Saya: terbaru dulu, batas 50, ringkasan TANPA alamat/telepon; detail memuat alamat hanya untuk pemilik", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { name: "Uji Fisik", category: "merch", fulfillment: "physical", priceIdr: 1000 }, true); const made = [];
  for (let i = 0; i < 4; i++) { adv(5000); const r = await ord(m, L([p.id, 1]), 1000, { ship: SH }); ok(r); made.push(r.order.id); ok(await A(m, { action: "orderCancel", id: r.order.id })); }
  const l = await A(m, { action: "orders" }); ok(l); assert.deepStrictEqual(l.items.map(i => i.id), made.slice().reverse()); assert.strictEqual(l.max, 50);
  for (const w of ["Jl. Uji", "081234567890", "Penerima Uji"]) assert(!l.raw.includes(w), "ringkasan tidak boleh memuat " + w);
  const d = await A(m, { action: "order", id: made[0] }); assert.strictEqual(d.order.ship.address, SH.address);
  const old = E.read("storeOrders/" + made[0]); for (let i = 0; i < 52; i++) E.seed("storeOrders/O" + String(i).padStart(9, "0") + "zzzzzz", Object.assign({}, old, { no: "MSFX-X-" + i }));
  const l2 = await A(m, { action: "orders" }); assert.strictEqual(l2.items.length, 50);
});

/* =============================== PEMBATALAN =============================== */
out("— Pembatalan & admin —");
await t("batal (pemilik): status cancelled, stok KEMBALI (hanya baris yang ditahan), revisi naik bila HABIS pulih; batal ganda idempoten (stok tidak dua kali); batal setelah stok diubah jadi 'tak terbatas' tidak galat", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 2, maxQty: 5 }, true), q = await mk(a, { name: "Tak Terbatas", priceIdr: 500 }, true);
  const o = (await ord(m, L([p.id, 2], [q.id, 3]), 3500)).order; assert.strictEqual(stockOf(p.id), 0); const r0 = rev();
  const c = await A(m, { action: "orderCancel", id: o.id }); ok(c); assert.strictEqual(c.dup, false); assert.strictEqual(c.order.status, "cancelled"); assert.strictEqual(c.order.canCancel, false); assert.strictEqual(c.order.cancel.by, "user"); assert.strictEqual(stockOf(p.id), 2); assert.strictEqual(rev(), r0 + 1); assert.strictEqual(E.read("storeCatalog/" + q.id).stock, null);
  const c2 = await A(m, { action: "orderCancel", id: o.id }); ok(c2); assert.strictEqual(c2.dup, true); assert.strictEqual(stockOf(p.id), 2);
  const o2 = (await ord(m, L([p.id, 1]), 1000)).order; const pv = (await A(a, { action: "adminList" })).items.find(i => i.id === p.id); ok(await save(a, P({ name: "Produk Uji A", priceIdr: 1000, stock: null, maxQty: 5 }), { id: p.id, expectV: pv.v }));
  ok(await A(m, { action: "orderCancel", id: o2.id })); assert.strictEqual(E.read("storeCatalog/" + p.id).stock, null);
});
await t("batal mengembalikan stok per VARIAN; varian yang sudah dihapus admin atau produk yang diarsipkan tidak membuat galat", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: null, variants: [V({ label: "S", stock: 3 }), V({ label: "M", stock: 3 })] }, true); const [s, mm] = p.variants;
  const o = (await ord(m, L([p.id, 2, s.id], [p.id, 1, mm.id]), 300000)).order; assert.strictEqual(vstock(p.id, s.id), 1); assert.strictEqual(vstock(p.id, mm.id), 2);
  const cur = (await A(a, { action: "adminList" })).items.find(i => i.id === p.id); ok(await save(a, P({ priceIdr: null, variants: [{ id: mm.id, label: "M", priceIdr: 100000, stock: 2 }] }), { id: p.id, expectV: cur.v }));   // S dihapus
  ok(await A(m, { action: "orderCancel", id: o.id })); assert.strictEqual(vstock(p.id, mm.id), 3); assert.strictEqual(E.read("storeCatalog/" + p.id).variants.length, 1);
  const p2 = await mk(a, { name: "Akan Diarsipkan", priceIdr: 100, stock: 4 }, true); const o2 = (await ord(m, L([p2.id, 2]), 200)).order; ok(await status(a, p2.id, "archived", (await A(a, { action: "adminList" })).items.find(i => i.id === p2.id).v));
  ok(await A(m, { action: "orderCancel", id: o2.id })); assert.strictEqual(stockOf(p2.id), 4);
});
await t("status selain menunggu pembayaran tidak bisa dibatalkan (409 not_cancellable) — kerangka untuk Stage 4; pesanan tak ada -> 404", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 5 }, true); const o = (await ord(m, L([p.id, 1]), 1000)).order;
  const raw = E.read("storeOrders/" + o.id); E.seed("storeOrders/" + o.id, Object.assign({}, raw, { status: "completed", stockRestored: false }));   // Stage 4: 'paid' kini boleh dibatalkan ADMIN (dengan alasan); status akhir 'completed' tidak
  no(await A(m, { action: "orderCancel", id: o.id }), 409, "not_cancellable"); no(await A(a, { action: "adminOrderCancel", id: o.id }), 409, "not_cancellable"); assert.strictEqual(stockOf(p.id), 4); assert.strictEqual(E.read("storeOrders/" + o.id).status, "completed");
  no(await A(m, { action: "orderCancel", id: "O000000000ffffff" }), 404, "not_found");
});
await t("admin: adminOrders melihat semua pesanan (pembeli, uji/pv); adminOrder memuat alamat; adminOrderCancel mengembalikan stok & tercatat di audit; peran dibaca SEGAR (admin diturunkan -> ditolak)", async () => {
  boot(); const a = user("adm", "ADMIN"), u1 = user("u1"), u2 = user("u2"); const p = await mk(a, { name: "Fisik", category: "merch", fulfillment: "physical", priceIdr: 1000, stock: 9 }, true);
  const o1 = (await ord(u1, L([p.id, 2]), 2000, { ship: SH })).order; adv(1000); const o2 = (await ord(u2, L([p.id, 3]), 3000, { ship: SH })).order; assert.strictEqual(stockOf(p.id), 4);
  const l = await A(a, { action: "adminOrders" }); ok(l); assert.deepStrictEqual(l.items.map(i => i.id), [o2.id, o1.id]); assert.strictEqual(l.items[0].uid, "u2"); assert(l.items[0].buyer); assert(!l.raw.includes("081234567890"), "daftar admin tanpa telepon/alamat");
  const d = await A(a, { action: "adminOrder", id: o1.id }); ok(d); assert.strictEqual(d.order.ship.phone, SH.phone); assert.strictEqual(d.order.uid, "u1");
  const c = await A(a, { action: "adminOrderCancel", id: o1.id, reason: "Stok uji dikembalikan" }); ok(c); assert.strictEqual(c.order.cancel.by, "admin"); assert.strictEqual(c.order.cancel.reason, "Stok uji dikembalikan"); assert.strictEqual(stockOf(p.id), 6);
  const au = E.list("adminAudit").map(n => E.read(n)).filter(x => x.action === "store.order.cancel"); assert.strictEqual(au.length, 1); assert.strictEqual(au[0].by, "adm"); assert.strictEqual(au[0].ref, o1.id);
  no(await A(a, { action: "adminOrderCancel", id: o2.id, reason: "x".repeat(201) }), 400, "bad_input"); no(await A(a, { action: "adminOrder", id: "O000000000ffffff" }), 404, "not_found");
  E.prof("adm", "MEMBER"); no(await A(a, { action: "adminOrders" }), 403, "admin_only"); no(await A(a, { action: "adminOrderCancel", id: o2.id }), 403, "admin_only"); assert.strictEqual(E.read("storeOrders/" + o2.id).status, "pending_payment");
});
await t("editor admin yang usang tidak menimpa stok yang berubah karena pesanan: adminSave dengan versi lama -> 409 conflict; stok tetap; setelah memuat ulang berhasil", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { priceIdr: 1000, stock: 10 }, true); const stale = p.v;
  ok(await ord(m, L([p.id, 4]), 4000)); assert.strictEqual(stockOf(p.id), 6);
  no(await save(a, P({ priceIdr: 1000, stock: 10, name: "Nama Baru" }), { id: p.id, expectV: stale }), 409, "conflict"); assert.strictEqual(stockOf(p.id), 6);
  const cur = (await A(a, { action: "adminList" })).items.find(i => i.id === p.id); assert.strictEqual(cur.stock, 6); ok(await save(a, P({ priceIdr: 1000, stock: cur.stock, name: "Nama Baru" }), { id: p.id, expectV: cur.v })); assert.strictEqual(stockOf(p.id), 6);
});
await t("cache katalog instance lain: setelah HABIS berubah karena pesanan, instance dengan cache usang melihat perubahan setelah TTL revisi (15 dtk)", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"), m2 = user("m2"); const p = await mk(a, { priceIdr: 1000, stock: 1 }, true);
  const c0 = await cat(m2); assert.strictEqual(c0.items[0].soldOut, false);
  const rB = await ord(m, L([p.id, 1]), 1000); ok(rB);   // instance yang sama membersihkan cache sendiri
  const c1 = await cat(m2); assert.strictEqual(c1.items[0].soldOut, true); assert(c1.rev > c0.rev);
});

/* =============================== ISOLASI & KEAMANAN =============================== */
out("— Isolasi koleksi & keamanan —");
await t("aksi Stage 3 hanya menyentuh storeCatalog, storeMeta, adminAudit, storeOrders, storeIdem; poin, dompet, ledger, redemptions, profil, Game Center identik", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); E.seed("pointWallets/m1", { available: 1200, held: 100 }); E.seed("pointLedger/L1", { uid: "m1", delta: 5 }); E.seed("redemptions/R1", { uid: "m1", status: "pending" }); E.seed("gcProgress/m1", { xp: 77 }); E.seed("storeProducts/SP1", { name: "Hadiah", price: 500, active: true, stock: 3 });
  const before = others(); const p = await mk(a, { priceIdr: 1000, stock: 5 }, true); const o = (await ord(m, L([p.id, 1]), 1000)).order; await A(m, { action: "orders" }); await A(m, { action: "order", id: o.id }); await cart(m, L([p.id, 1])); await A(m, { action: "rewards" }); await A(m, { action: "orderCancel", id: o.id }); await A(a, { action: "adminOrders" });
  assert(same(before, others()), "koleksi lain berubah!"); const cols = [...E.collections()].filter(c => !["profiles", "pointWallets", "pointLedger", "redemptions", "gcProgress", "storeProducts"].includes(c)).sort(); assert.deepStrictEqual(cols, ["adminAudit", "storeCatalog", "storeIdem", "storeMeta", "storeOrders"]);
});
await t("tidak ada jalur pembayaran/akses: aksi 'pay', 'download', 'adminOrderPay', 'verify' tidak ada (400 bad_action); status pesanan hanya yang didefinisikan Stage 4 (tanpa 'paid' otomatis)", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); for (const act of ["pay", "payment", "download", "access", "verify", "adminOrderPay", "adminOrderStatus", "setStatus", "orderPay"]) { no(await A(m, { action: act }), 400, "bad_action"); no(await A(a, { action: act }), 400, "bad_action"); }
  assert.deepStrictEqual(Object.keys(require("../netlify/lib/st-pay.js").STATUS).sort(), ["awaiting_verification", "cancelled", "completed", "expired", "paid", "pending_payment", "processing", "rejected", "shipped"]); const cfg = await A(m, { action: "config" }); ok(cfg); assert.deepStrictEqual(cfg.pay, { ready: true, deadlineHours: 24 }, "fixture rekening; tanpa fixture ready=false");
});
await t("log server aman: tanpa token, UID penuh, alamat, telepon, atau isi pesanan", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const p = await mk(a, { name: "Fisik", category: "merch", fulfillment: "physical", priceIdr: 1000 }, true);
  await ord(m, L([p.id, 1]), 999, { ship: SH }); await ord(m, L([p.id, 1]), 1000, { ship: { name: "A" } }); await A(m, { action: "order", id: "Ox" }); E.fault.failCommit = 1; await ord(m, L([p.id, 1]), 1000, { ship: SH });
  const log = LOG.join("\n"); for (const w of [tk("m1"), "m1\"", SH.phone, SH.address, "Penerima Uji", "Fisik"]) assert(!log.includes(w), "bocor di log: " + w);
});
await t("badan permintaan: orderCreate >6000 B dan cart >4000 B -> 413; aksi kecil >2500 B -> 413", async () => {
  boot(); const m = user("m1"); no(await A(m, { action: "orderCreate", key: K(), lines: [], expectTotal: 0, note: "x".repeat(6100) }), 413, "too_large"); no(await A(m, { action: "cart", lines: [], pad: "x".repeat(4100) }), 413, "too_large"); no(await A(m, { action: "orders", pad: "x".repeat(2600) }), 413, "too_large");
});
await t("rate limit per member: orderCreate 10/mnt -> 429 + Retry-After; pengguna lain tidak terdampak", async () => {
  boot(); autoAdv = false; const a = user("adm", "ADMIN"), m = user("m1"), o = user("o1"); const p = await mk(a, { priceIdr: 1000 }, true); let last;
  for (let i = 0; i < 11; i++) last = await ord(m, L([p.id, 1]), 999); no(last, 429, "rate_limited"); assert.strictEqual(last.hdr["Retry-After"], "30"); no(await ord(m, L([p.id, 1]), 1000), 429, "rate_limited"); ok(await ord(o, L([p.id, 1]), 1000));
});

/* =============================== ATURAN MURNI =============================== */
out("— Aturan murni (st-rules) —");
await t("quote()/cleanLines(): bilangan bulat; baris ganda digabung; urutan terjaga; subtotal tidak melampaui batas aman", async () => {
  const d1 = { status: "published", name: "A", category: "ea", fulfillment: "digital", priceIdr: 1e9, stock: null, maxQty: 50, images: [] };
  const q = RU.quote(RU.cleanLines([{ pid: "a", qty: 50 }, { pid: "b", qty: 50 }]), new Map([["a", d1], ["b", d1]])); assert.strictEqual(q.subtotalIdr, 1e11); assert(Number.isSafeInteger(q.subtotalIdr)); assert.strictEqual(q.count, 100);
  assert.deepStrictEqual(RU.cleanLines([{ pid: "a", qty: 60 }, { pid: "a", qty: 60 }]), [{ pid: "a", vid: null, qty: 99, seen: null }]);
  assert.strictEqual(RU.effMaxQty({ fulfillment: "physical" }), 10); assert.strictEqual(RU.effMaxQty({ fulfillment: "service" }), 1); assert.strictEqual(RU.effMaxQty({ fulfillment: "service", maxQty: 7 }), 7); assert.strictEqual(RU.effMaxQty({ fulfillment: "service", maxQty: 500 }), 50);
  assert.strictEqual(RU.soldOut({ stock: 0 }), true); assert.strictEqual(RU.soldOut({ stock: null }), false); assert.strictEqual(RU.soldOut({ variants: [{ stock: 0 }, { stock: null }] }), false); assert.strictEqual(RU.purchasable({ priceIdr: null }), false); assert.strictEqual(RU.purchasable({ priceIdr: 1 }), true);
  assert.throws(() => RU.cleanShip({ name: "Ab", phone: "08123456789", address: "alamat lengkap ok", city: "Kota", postal: "1234" }), /5 angka/);
});

__selesai = true; out("\n" + (fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal`);
if (fail) { out(bad.join("\n")); process.exit(1); }
})().catch(e => { out("FATAL " + (e && e.stack || e)); process.exit(2); });
