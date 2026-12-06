// Uji BACKEND MSFX Store 2.0 (Stage 2): handler ASLI netlify/functions/_impl/store.js + lib/st-*.js terhadap Firestore REST & identitytoolkit TIRUAN (tests/helpers/st-env.js).
// Menguji LOGIKA backend (auth, saklar, otorisasi admin, validasi, idempotensi, transaksi, bentrok versi, cache baca, kegagalan database).
// TIDAK menguji Firestore Security Rules, TIDAK memakai Firestore/Firebase Auth sungguhan, TIDAK menguji latensi/kuota nyata. Semua data di sini adalah FIXTURE UJI (hanya di memori).
// Jalankan: node tests/store-backend.test.js
"use strict";
// Penjaga harness: bila proses berhenti sebelum ringkasan akhir tercetak (mis. satu tes macet menunggu sesuatu yang tak pernah datang), keluar dengan kode GAGAL, bukan 0.
let __selesai = false; process.on("exit", () => { if (!__selesai) { process.exitCode = 1; process.stderr.write("\nGAGAL: pengujian berhenti sebelum selesai (ada tes yang macet / tidak pernah selesai)\n"); } });

const assert = require("assert");
const REAL_NOW = Date.now.bind(Date), T0 = Date.parse("2026-10-15T05:00:00Z"), P0 = REAL_NOW();
let off = 0; Date.now = () => T0 + (REAL_NOW() - P0) + off;
const adv = ms => { off += Math.round(ms); };
const E = require("./helpers/st-env.js"), RU = require("../netlify/lib/st-rules.js");
const out = s => process.stdout.write(s + "\n");
const LOG = []; const oe = console.error; console.log = (...a) => LOG.push(a.join(" ")); console.error = (...a) => LOG.push("ERR " + a.join(" "));

let pass = 0, fail = 0; const bad = [];
const t = async (name, fn) => {
  E.reset(); LOG.length = 0; off = 0;
  try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e && e.message || e).split("\n")[0]); out("  GAGAL  " + name + "\n         " + String(e && e.stack || e).split("\n").slice(0, 4).join("\n         ")); }
};
const toks = new Map(), tk = (uid, o) => { if (o) return E.token(uid, o); const c = toks.get(uid); if (c && Date.now() - c.at < 20 * 60e3) return c.t; const x = E.token(uid); toks.set(uid, { t: x, at: Date.now() }); return x; };
let mod, call;
const boot = env => { toks.clear(); mod = E.load(Object.assign({ STORE_V2: "1", STORE_DEADLINE_MS: null }, env || {})); mod._t.reset(); call = E.api(mod); return mod; };
const user = (uid, role = "MEMBER") => { E.prof(uid, role); return uid; };
const J = o => JSON.stringify(o);
const A = (uid, body, o) => call(tk(uid), body, o);
const ok = (r, msg) => assert.strictEqual(r.ok, true, (msg || "") + " " + J({ http: r.http, code: r.code, error: r.error }));
const no = (r, http, code) => { assert.strictEqual(r.ok, false, "harusnya ditolak: " + (r.raw || "").slice(0, 200)); if (http) assert.strictEqual(r.http, http, "HTTP " + r.http + " " + (r.raw || "").slice(0, 160)); if (code) assert.strictEqual(r.code, code, "code " + r.code); };
let kn = 0; const K = () => "key-" + (++kn) + "-" + Math.random().toString(36).slice(2, 10);
const P = (o) => Object.assign({ name: "Produk Uji A", category: "terminal", fulfillment: "digital", priceIdr: 150000, summary: "Ringkasan uji", desc: "Deskripsi uji\nbaris dua", images: [], badge: "", featured: false, sortOrder: 0, stock: null }, o);
const save = (uid, product, o) => A(uid, Object.assign({ action: "adminSave", key: K(), product }, o || {}));
const status = (uid, id, to, v, o) => A(uid, Object.assign({ action: "adminStatus", key: K(), id, to, expectV: v }, o || {}));
const mk = async (uid, over, pub) => { const r = await save(uid, P(over)); ok(r, "buat"); if (pub) { const s = await status(uid, r.item.id, "published", r.item.v); ok(s, "terbitkan"); return s.item; } return r.item; };
const cat = (uid, extra) => A(uid, Object.assign({ action: "catalog" }, extra || {}));
const nonStore = () => { const keep = new Set(["storeCatalog", "storeMeta", "adminAudit"]); const m = new Map(); for (const [k, v] of E.snapshot()) { const col = k.slice(E.ROOT.length + 1).split("/")[0]; if (!keep.has(col)) m.set(k, v); } return m; };
const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

(async () => {
/* =============================== AKSES DASAR =============================== */
out("— Akses & identitas —");
await t("hanya POST: GET -> 405", async () => { boot(); no(await call(null, {}, { method: "GET" }), 405, "method_not_allowed"); });
await t("tanpa FIREBASE_SERVICE_ACCOUNT -> 503 not_configured (tanpa membocorkan apa pun)", async () => {
  boot(); const sv = process.env.FIREBASE_SERVICE_ACCOUNT; delete process.env.FIREBASE_SERVICE_ACCOUNT;
  try { const r = await call(null, { action: "config" }); no(r, 503, "not_configured"); assert(!/private|BEGIN|client_email/i.test(r.raw)); } finally { process.env.FIREBASE_SERVICE_ACCOUNT = sv; }
});
await t("tanpa token / token sampah / kedaluwarsa / tak dikenal Google / email belum verifikasi / anonim -> 401; akun disabled -> 403", async () => {
  boot(); user("u1");
  no(await call(null, { action: "catalog" }), 401, "no_token"); no(await call("sampah", { action: "catalog" }), 401, "invalid_token");
  no(await call(tk("u1", { exp: Math.floor(Date.now() / 1000) - 3600 }), { action: "catalog" }), 401, "token_expired");
  no(await call(tk("u1", { unregistered: true }), { action: "catalog" }), 401, "invalid_token");
  no(await call(tk("u1", { verified: false }), { action: "catalog" }), 401, "email_unverified");
  no(await call(tk("u1", { anon: true }), { action: "catalog" }), 401, "anonymous");
  no(await call(tk("u1", { disabled: true }), { action: "catalog" }), 403, "account_disabled");
  assert.strictEqual(E.count("storeCatalog") + E.count("storeMeta"), 0);
});
await t("token milik proyek Firebase LAIN (aud/iss salah) ditolak 401 invalid_token walau lookup akan mengenalinya (pertahanan berlapis)", async () => {
  boot(); user("u1");
  no(await call(tk("u1", { aud: "proyek-lain" }), { action: "catalog" }), 401, "invalid_token");
  no(await call(tk("u1", { iss: "https://securetoken.google.com/proyek-lain" }), { action: "catalog" }), 401, "invalid_token");
  ok(await call(tk("u1", { aud: process.env.MSFX_TEST_PID || "msfx-community" }), { action: "catalog" }));
});
await t("profil tidak ada / belum aktif -> 403 not_active", async () => { boot(); E.prof("pend", "MEMBER", "X", "pending"); no(await A("pend", { action: "catalog" }), 403, "not_active"); no(await A("tanpaprofil", { action: "catalog" }), 403, "not_active"); });
await t("JSON rusak -> 400; action tak dikenal / 'constructor' / '__proto__' / bukan objek -> 400", async () => {
  boot(); user("u1");
  no(await A("u1", "{bukan json"), 400, "bad_json"); no(await A("u1", { action: "nope" }), 400, "bad_action"); no(await A("u1", { action: "constructor" }), 400, "bad_action");
  no(await A("u1", { action: "__proto__" }), 400, "bad_action"); no(await A("u1", "[1,2]"), 400, "bad_action"); no(await A("u1", "null"), 400, "bad_action"); no(await A("u1", {}), 400, "bad_action");
});
await t("batas ukuran body: aksi biasa 2500, adminSave 20000, global 20000 -> 413", async () => {
  boot(); user("u1"); user("adm", "ADMIN");
  no(await A("u1", { action: "catalog", pad: "x".repeat(2600) }), 413, "too_large");
  no(await A("adm", { action: "adminSave", key: K(), product: P({ desc: "d".repeat(3999) }), pad: "x".repeat(20100) }), 413, "too_large");
  const big = await A("adm", { action: "adminSave", key: K(), product: P({ desc: "d".repeat(4000) }) }); ok(big, "deskripsi 4000 karakter muat (body < 20000)");
});
await t("rate limit per member (catalog 30/mnt) -> 429 + Retry-After; member lain tidak terdampak", async () => {
  boot(); user("u1"); user("u2"); let last; for (let i = 0; i < 31; i++) last = await A("u1", { action: "catalog" }, { ip: "9.9.9." + i });
  no(last, 429, "rate_limited"); assert(last.hdr["Retry-After"]); ok(await A("u2", { action: "catalog" }, { ip: "9.9.8.1" }));
});
await t("rate limit per IP (240/mnt) -> 429", async () => { boot(); user("u1"); let last; for (let i = 0; i < 241; i++) last = await call(null, { action: "catalog" }, { ip: "7.7.7.7" }); no(last, 429, "rate_limited"); });
await t("batas waktu server: Firestore menggantung -> 504 timeout JSON (bukan menggantung)", async () => {
  boot({ STORE_DEADLINE_MS: "150" }); user("u1"); const tkn = tk("u1"); E.fault.hang = true; const t0 = Date.now(); const r = await call(tkn, { action: "catalog" }); E.fault.hang = false;
  no(r, 504, "timeout"); assert(Date.now() - t0 < 3000, "harus cepat gagal");
});
await t("tidak ada kebocoran: galat tidak memuat stack/path/kunci", async () => {
  boot(); user("u1"); E.fault.quota = true; const r = await A("u1", { action: "catalog" }); E.fault.quota = false;
  assert(!/at .*\.js|node_modules|Error:|private_key|RESOURCE_EXHAUSTED|googleapis/i.test(r.raw), r.raw);
});

/* =============================== SAKLAR STORE_V2 =============================== */
out("— Saklar STORE_V2 —");
await t("tanpa STORE_V2: member 503 disabled (config & catalog), admin masuk sebagai PRATINJAU", async () => {
  boot({ STORE_V2: null }); user("m"); user("adm", "ADMIN");
  no(await A("m", { action: "config" }), 503, "disabled"); no(await A("m", { action: "catalog" }), 503, "disabled"); no(await A("m", { action: "item", id: "x" }), 503, "disabled"); no(await A("m", { action: "rewards" }), 503, "disabled");
  const c = await A("adm", { action: "config" }); ok(c); assert.strictEqual(c.open, false); assert.strictEqual(c.preview, true); assert.strictEqual(c.admin, true);
  const k = await cat("adm"); ok(k); assert.strictEqual(k.preview, true);
});
await t("hanya 1/on/true/yes yang membuka; 0/off/false/kosong/salah ketik tetap tertutup", async () => {
  for (const v of ["1", "on", "TRUE", " yes "]) { boot({ STORE_V2: v }); user("m"); ok(await A("m", { action: "config" }), "terbuka untuk " + v); }
  for (const v of ["0", "off", "false", "", "maybe", "2", "enable"]) { boot({ STORE_V2: v }); user("m"); no(await A("m", { action: "config" }), 503, "disabled"); }
});
await t("terbuka: member melihat config tanpa data admin; admin melihat limit & jenis pemenuhan", async () => {
  boot(); user("m"); user("adm", "FOUNDER"); const a = await A("m", { action: "config" }); ok(a); assert.strictEqual(a.admin, false); assert.strictEqual(a.preview, false); assert.strictEqual(a.limits, undefined); assert.strictEqual(a.fulfillments, undefined);
  assert.deepStrictEqual(a.cats.map(c => c.k), RU.CAT_KEYS); const b = await A("adm", { action: "config" }); assert.strictEqual(b.admin, true); assert(b.limits && b.limits.maxProducts === 300); assert(b.fulfillments.length === 5);
});

/* =============================== OTORISASI ADMIN =============================== */
out("— Otorisasi admin (di backend) —");
await t("member / VIP / ANALYST / MODERATOR tidak bisa adminList/adminSave/adminStatus -> 403 & tidak ada tulis", async () => {
  boot(); const before = E.snapshot().size; const a = user("adm", "ADMIN"); const p = await mk(a, {});
  for (const role of ["MEMBER", "VIP", "PREMIUM", "ANALYST", "MODERATOR", ""]) {
    const u = user("x-" + role, role);
    no(await A(u, { action: "adminList" }), 403, "admin_only"); no(await save(u, P({})), 403, "admin_only"); no(await status(u, p.id, "published", p.v), 403, "admin_only");
  }
  assert.strictEqual(E.count("storeCatalog"), 1); assert.strictEqual(E.read(`storeCatalog/${p.id}`).status, "draft"); assert(E.snapshot().size > before);
});
await t("klien tidak bisa mengaku admin: field role/uid/admin di body diabaikan", async () => {
  boot(); const m = user("m1"); no(await A(m, { action: "adminSave", key: K(), product: P({}), role: "ADMIN", admin: true, uid: "adm" }), 403, "admin_only");
  no(await A(m, { action: "adminList", role: "FOUNDER" }), 403, "admin_only"); assert.strictEqual(E.count("storeCatalog"), 0);
});
await t("peran admin dibaca SEGAR tiap aksi admin: admin yang diturunkan langsung ditolak (tanpa cache 2 menit)", async () => {
  boot(); const a = user("adm", "ADMIN"); ok(await save(a, P({}))); E.seed("profiles/adm", { role: "MEMBER", status: "active", name: "X" }); no(await save(a, P({ name: "Produk Uji B" })), 403, "admin_only");
  E.seed("profiles/adm", { role: "ADMIN", status: "suspended", name: "X" }); no(await save(a, P({ name: "Produk Uji C" })), 403, "not_active"); assert.strictEqual(E.count("storeCatalog"), 1);
});
await t("FOUNDER dan ADMIN sama-sama berwenang; admin yang akunnya disabled di Auth ditolak", async () => {
  boot(); ok(await save(user("f", "FOUNDER"), P({}))); ok(await save(user("a", "ADMIN"), P({ name: "Produk Uji B" }))); no(await call(tk("a", { disabled: true }), { action: "adminSave", key: K(), product: P({}) }), 403, "account_disabled");
});

/* =============================== VALIDASI =============================== */
out("— Validasi input —");
await t("nama: kosong, 1 huruf, >80, bukan teks, hanya spasi/kontrol -> 400 field=name; tidak ada tulis", async () => {
  boot(); const a = user("adm", "ADMIN");
  for (const name of ["", "a", "x".repeat(81), 123, null, undefined, "   ", "\u0000\u0001 ", ["a"], { a: 1 }]) { const r = await save(a, P({ name })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "name", J(name)); }
  assert.strictEqual(E.count("storeCatalog"), 0); assert.strictEqual(E.count("storeMeta"), 0);
});
await t("kategori & jenis pemenuhan hanya dari daftar tetap", async () => {
  boot(); const a = user("adm", "ADMIN");
  for (const category of ["", "TERMINAL", "hack", "constructor", 1, null, undefined]) no(await save(a, P({ category })), 400, "bad_input");
  for (const fulfillment of ["", "Digital", "x", 7, null, undefined]) no(await save(a, P({ fulfillment })), 400, "bad_input");
  for (const k of RU.CAT_KEYS) ok(await save(a, P({ category: k, name: "Uji " + k })));
});
await t("harga: harus bilangan bulat 1..1.000.000.000 atau kosong (belum ditetapkan); desimal/teks/negatif/nol/Infinity ditolak", async () => {
  boot(); const a = user("adm", "ADMIN");
  for (const priceIdr of [1.5, "150000", "1e5", -1, 0, 1e10, 1000000001, true, [1], {}, "Rp 1.000"]) { const r = await save(a, P({ priceIdr })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "priceIdr"); }
  no(await A(a, `{"action":"adminSave","key":"${K()}","product":{"name":"Uji X","category":"ea","fulfillment":"digital","priceIdr":1e999}}`), 400, "bad_input");
  for (const priceIdr of [1, 150000, 1000000000, null, undefined]) { const r = await save(a, P({ priceIdr, name: "Uji " + J(priceIdr) })); ok(r); assert.strictEqual(r.item.priceIdr, priceIdr == null ? null : priceIdr); }
});
await t("stok: kosong = tidak dibatasi; bilangan bulat 0..1.000.000; selain itu ditolak", async () => {
  boot(); const a = user("adm", "ADMIN");
  for (const stock of [-1, 1.2, "5", 1000001, true]) no(await save(a, P({ stock })), 400, "bad_input");
  for (const stock of [0, 5, 1000000, null, undefined]) { const r = await save(a, P({ stock, name: "Uji s" + J(stock) })); ok(r); assert.strictEqual(r.item.stock, stock == null ? null : stock); }
});
await t("gambar: hanya https publik atau /store/img/*.{png,jpg,jpeg,webp,avif,gif}; javascript:, data:, http:, //, traversal, IP, localhost, kredensial, spasi, >8 ditolak", async () => {
  boot(); const a = user("adm", "ADMIN");
  const badImgs = ["javascript:alert(1)", "data:image/png;base64,AAA", "http://cdn.example.com/a.png", "//cdn.example.com/a.png", "/etc/passwd", "/store/img/../secret.png", "/store/img//x.png", "/store/img/x.svg", "/store/img/x.png?x=1", "/store/img/",
    "https://127.0.0.1/a.png", "https://localhost/a.png", "https://10.0.0.1/a.png", "https://user:pw@cdn.example.com/a.png", "https://cdn example.com/a.png", "https://cdn.example.com/a b.png", 'https://cdn.example.com/a".png', "https://intranet.local/a.png", "ftp://x.com/a.png", "", " https://cdn.example.com/a.png", 5, null, {}, "https://" + "a".repeat(500) + ".com/x.png"];
  for (const u of badImgs) { const r = await save(a, P({ images: [u] })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "images", J(u)); }
  no(await save(a, P({ images: "https://cdn.example.com/a.png" })), 400, "bad_input"); no(await save(a, P({ images: Array.from({ length: 9 }, (_, i) => `https://cdn.example.com/${i}.png`) })), 400, "bad_input");
  const good = ["https://cdn.example.com/a.png", "https://images.example.co.id/p/1.JPG?x=1&y=2", "/store/img/terminal-pro.webp", "/store/img/sub/x_1-2.avif"];
  const r = await save(a, P({ images: good.concat(good[0]) })); ok(r); assert.deepStrictEqual(r.item.images, good, "duplikat dibuang, urutan dipertahankan");
});
await t("field tak dikenal/berbahaya ditolak: status, v, createdBy, updatedBy, lastKey, id, __proto__, uid", async () => {
  boot(); const a = user("adm", "ADMIN");
  for (const k of ["status", "v", "createdBy", "updatedBy", "lastKey", "id", "uid", "createdAt", "rating", "reviews", "sold", "price"]) { const r = await save(a, Object.assign(P({}), { [k]: "published" })); no(r, 400, "bad_input"); assert.strictEqual(r.field, "_"); }
  no(await A(a, `{"action":"adminSave","key":"${K()}","product":{"name":"Uji X","category":"ea","fulfillment":"digital","__proto__":{"status":"published"},"constructor":1}}`), 400, "bad_input");
  for (const product of [null, 5, "x", [], undefined]) no(await A(a, { action: "adminSave", key: K(), product }), 400, "bad_input");
  assert.strictEqual(E.count("storeCatalog"), 0); assert.strictEqual(({}).status, undefined, "prototype tidak tercemar");
});
await t("lain-lain: unggulan harus boolean; urutan bilangan bulat ±9999; ringkasan ≤160; lencana ≤20; deskripsi ≤4000", async () => {
  boot(); const a = user("adm", "ADMIN");
  for (const featured of ["true", 1, "yes"]) no(await save(a, P({ featured })), 400, "bad_input"); for (const sortOrder of [1.5, "3", 10000, -10000]) no(await save(a, P({ sortOrder })), 400, "bad_input");
  no(await save(a, P({ summary: "s".repeat(161) })), 400, "bad_input"); no(await save(a, P({ badge: "b".repeat(21) })), 400, "bad_input"); no(await save(a, P({ desc: "d".repeat(4001) })), 400, "bad_input");
  const r = await save(a, P({ featured: true, sortOrder: -9999, summary: "s".repeat(160), badge: "b".repeat(20) })); ok(r); assert.strictEqual(r.item.featured, true); assert.strictEqual(r.item.sortOrder, -9999);
});
await t("normalisasi teks: spasi dirapikan, karakter kontrol & pengecoh arah (bidi) dibuang; HTML TIDAK diubah (klien yang meng-escape)", async () => {
  boot(); const a = user("adm", "ADMIN"); const r = await save(a, P({ name: "  Produk \u0000Uji‮   Z\n  ", summary: "a\t\tb", desc: "baris1\r\nbaris2\u0007\n\n" })); ok(r);
  assert.strictEqual(r.item.name, "Produk Uji Z"); assert.strictEqual(r.item.summary, "a b"); assert.strictEqual(r.item.desc, "baris1\nbaris2");
  const x = await save(a, P({ name: "<img src=x onerror=alert(1)>", desc: "<script>alert(1)</script>" })); ok(x); assert.strictEqual(x.item.name, "<img src=x onerror=alert(1)>");
});
await t("kunci idempotensi & id wajib valid", async () => {
  boot(); const a = user("adm", "ADMIN");
  for (const key of [undefined, null, "", "pendek", "x".repeat(81), "spasi spasi spasi", "a/b/c/d/e/f", 12345678]) no(await A(a, { action: "adminSave", key, product: P({}) }), 400, "bad_input");
  for (const id of ["a/b", "../x", "x".repeat(41), "a b", 5, ""]) no(await A(a, { action: "adminSave", key: K(), id, expectV: 1, product: P({}) }), 400);
  no(await A(a, { action: "adminStatus", key: K(), id: "../x", to: "published", expectV: 1 }), 400, "bad_input"); assert.strictEqual(E.count("storeCatalog"), 0);
});

/* =============================== BUAT / UBAH =============================== */
out("— Buat / ubah produk —");
await t("buat: status draft, v=1, meta rev=1 n=1, audit tercatat (by, role, aksi); klien tidak bisa menentukan status/pembuat", async () => {
  boot(); const a = user("adm", "ADMIN"); const r = await save(a, P({ name: "Terminal Uji" })); ok(r); assert.strictEqual(r.dup, false); assert.strictEqual(r.item.status, "draft"); assert.strictEqual(r.item.v, 1);
  const d = E.read(`storeCatalog/${r.item.id}`); assert.strictEqual(d.status, "draft"); assert.strictEqual(d.createdBy, "adm"); assert.strictEqual(d.updatedBy, "adm"); assert(d.createdAt > 0);
  const m = E.read("storeMeta/catalog"); assert.strictEqual(m.rev, 1); assert.strictEqual(m.n, 1);
  const au = E.list("adminAudit").map(E.read); assert.strictEqual(au.length, 1); assert.strictEqual(au[0].action, "store.product.create"); assert.strictEqual(au[0].by, "adm"); assert.strictEqual(au[0].role, "ADMIN"); assert(/Terminal Uji/.test(au[0].detail)); assert.strictEqual(au[0].ref, r.item.id);
  assert.strictEqual(E.stats.writes, 3, "1 produk + 1 meta + 1 audit dalam satu commit");
});
await t("idempoten: kunci sama dikirim ulang (klik ganda / respons hilang) -> 1 produk, dup:true, rev tidak naik", async () => {
  boot(); const a = user("adm", "ADMIN"), key = K(), body = { action: "adminSave", key, product: P({}) };
  const r1 = await A(a, body), r2 = await A(a, body), r3 = await A(a, body); ok(r1); ok(r2); ok(r3); assert.strictEqual(r1.dup, false); assert.strictEqual(r2.dup, true); assert.strictEqual(r3.dup, true);
  assert.strictEqual(r1.item.id, r2.item.id); assert.strictEqual(E.count("storeCatalog"), 1); assert.strictEqual(E.read("storeMeta/catalog").n, 1); assert.strictEqual(E.read("storeMeta/catalog").rev, 1); assert.strictEqual(E.count("adminAudit"), 1);
});
await t("balapan: 8 permintaan paralel dengan kunci sama -> tepat 1 produk; 8 kunci berbeda paralel -> 8 produk, n=8, rev=8 (transaksi ABORTED diulang)", async () => {
  boot(); const a = user("adm", "ADMIN"), key = K(); const rs = await Promise.all(Array.from({ length: 8 }, () => A(a, { action: "adminSave", key, product: P({}) }))); rs.forEach(r => ok(r));
  assert.strictEqual(E.count("storeCatalog"), 1); assert.strictEqual(new Set(rs.map(r => r.item.id)).size, 1); assert.strictEqual(rs.filter(r => !r.dup).length, 1); assert.strictEqual(E.read("storeMeta/catalog").n, 1);
  const rs2 = await Promise.all(Array.from({ length: 8 }, (_, i) => save(a, P({ name: "Paralel " + i })))); rs2.forEach(r => ok(r));
  assert.strictEqual(E.count("storeCatalog"), 9); assert.strictEqual(E.read("storeMeta/catalog").n, 9); assert.strictEqual(E.read("storeMeta/catalog").rev, 9); assert.strictEqual(E.count("adminAudit"), 9);
});
await t("ubah: expectV wajib; versi salah -> 409 conflict & dokumen TIDAK berubah; versi benar -> v naik, status & pembuat tetap, audit update", async () => {
  boot(); const a = user("adm", "ADMIN"), b = user("adm2", "FOUNDER"); const p = await mk(a, {}, true); assert.strictEqual(p.status, "published");
  no(await A(a, { action: "adminSave", key: K(), id: p.id, product: P({ name: "Baru" }) }), 400, "bad_input");
  const before = J(E.read(`storeCatalog/${p.id}`)); const c = await A(a, { action: "adminSave", key: K(), id: p.id, expectV: p.v - 1, product: P({ name: "Baru" }) }); no(c, 409, "conflict"); assert.strictEqual(J(E.read(`storeCatalog/${p.id}`)), before);
  const r = await A(b, { action: "adminSave", key: K(), id: p.id, expectV: p.v, product: P({ name: "Nama Baru", priceIdr: 175000 }) }); ok(r); assert.strictEqual(r.item.v, p.v + 1); assert.strictEqual(r.item.name, "Nama Baru"); assert.strictEqual(r.item.priceIdr, 175000);
  const d = E.read(`storeCatalog/${p.id}`); assert.strictEqual(d.status, "published", "ubah data tidak mengubah status"); assert.strictEqual(d.createdBy, "adm"); assert.strictEqual(d.updatedBy, "adm2"); assert.strictEqual(typeof d.createdAt, "number");
  const au = E.list("adminAudit").map(E.read).find(x => x.action === "store.product.update"); assert(au && au.by === "adm2" && /150000->175000/.test(au.detail));
});
await t("dua admin mengubah dari versi yang sama bersamaan: tepat satu menang, satu 409 (tidak saling menimpa diam-diam)", async () => {
  boot(); const a = user("adm", "ADMIN"), b = user("adm2", "ADMIN"); const p = await mk(a, {});
  const [r1, r2] = await Promise.all([save(a, P({ name: "Dari A" }), { id: p.id, expectV: p.v }), save(b, P({ name: "Dari B" }), { id: p.id, expectV: p.v })]);
  assert.strictEqual([r1, r2].filter(r => r.ok).length, 1, J([r1.code, r2.code])); assert.strictEqual([r1, r2].filter(r => r.http === 409).length, 1); assert.strictEqual(E.read(`storeCatalog/${p.id}`).v, p.v + 1);
});
await t("ubah dengan kunci yang sama (kirim ulang) -> dup:true tanpa konflik palsu; produk tak ada -> 404", async () => {
  boot(); const a = user("adm", "ADMIN"); const p = await mk(a, {}); const key = K(), body = { action: "adminSave", key, id: p.id, expectV: p.v, product: P({ name: "Satu Kali" }) };
  const r1 = await A(a, body), r2 = await A(a, body); ok(r1); ok(r2); assert.strictEqual(r2.dup, true); assert.strictEqual(E.read(`storeCatalog/${p.id}`).v, p.v + 1); assert.strictEqual(E.list("adminAudit").map(E.read).filter(x => x.action === "store.product.update").length, 1);
  no(await A(a, { action: "adminSave", key: K(), id: "Ptidakada", expectV: 1, product: P({}) }), 404, "not_found");
});
await t("katalog penuh: batas 300 produk -> 409 catalog_full (tidak membuat dokumen ke-301)", async () => {
  boot(); const a = user("adm", "ADMIN"); E.seed("storeMeta/catalog", { rev: 5, n: 300 }); const r = await save(a, P({})); no(r, 409, "catalog_full"); assert.strictEqual(E.count("storeCatalog"), 0);
});

/* =============================== STATUS TERBIT =============================== */
out("— Status terbit —");
await t("alur: draft -> published -> draft -> archived -> draft; archived tidak bisa langsung published (bad_transition); audit per aksi", async () => {
  boot(); const a = user("adm", "ADMIN"); let p = await mk(a, {}); const go = async (to) => { const r = await status(a, p.id, to, p.v); if (r.ok) p = r.item; return r; };
  ok(await go("published")); assert.strictEqual(p.status, "published"); ok(await go("draft")); ok(await go("published")); ok(await go("archived")); assert.strictEqual(p.status, "archived");
  no(await go("published"), 409, "bad_transition"); ok(await go("draft")); assert.strictEqual(p.status, "draft");
  const acts = E.list("adminAudit").map(E.read).map(x => x.action).sort(); assert.deepStrictEqual(acts, ["store.product.archive", "store.product.create", "store.product.publish", "store.product.publish", "store.product.restore", "store.product.unpublish"]);
  assert.strictEqual(E.read("storeMeta/catalog").rev, 6, "setiap perubahan menaikkan rev (buat + 5 perubahan status)");
});
await t("status: nilai tak valid / expectV hilang / versi usang -> ditolak; kunci sama -> idempoten; status sama -> no-op tanpa tulis", async () => {
  boot(); const a = user("adm", "ADMIN"); const p = await mk(a, {});
  for (const to of ["PUBLISHED", "deleted", "", 5, null, undefined]) no(await status(a, p.id, to, p.v), 400, "bad_input");
  no(await A(a, { action: "adminStatus", key: K(), id: p.id, to: "published" }), 400, "bad_input"); no(await status(a, p.id, "published", p.v + 5), 409, "conflict"); no(await status(a, "Ptidakada", "published", 1), 404, "not_found");
  const key = K(), r1 = await A(a, { action: "adminStatus", key, id: p.id, to: "published", expectV: p.v }), r2 = await A(a, { action: "adminStatus", key, id: p.id, to: "published", expectV: p.v }); ok(r1); ok(r2); assert.strictEqual(r2.dup, true);
  const w0 = E.stats.writes; const r3 = await status(a, p.id, "published", r1.item.v); ok(r3); assert.strictEqual(r3.dup, true); assert.strictEqual(E.stats.writes, w0, "status sama: tanpa tulis");
});
await t("terbitkan paralel oleh 2 admin dari versi sama: satu menang, rev naik tepat sekali", async () => {
  boot(); const a = user("adm", "ADMIN"), b = user("adm2", "ADMIN"); const p = await mk(a, {}); const rev0 = E.read("storeMeta/catalog").rev;
  const rs = await Promise.all([status(a, p.id, "published", p.v), status(b, p.id, "published", p.v)]); assert.strictEqual(rs.filter(r => r.ok && !r.dup).length, 1, J(rs.map(r => [r.http, r.code, r.dup]))); assert.strictEqual(E.read("storeMeta/catalog").rev, rev0 + 1);
});

/* =============================== KATALOG MEMBER =============================== */
out("— Katalog untuk member —");
await t("member hanya melihat produk TERBIT; draft & arsip tidak pernah muncul; tampilan publik tanpa stok angka/status/uid/versi", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const pub = await mk(a, { name: "Terbit Satu", stock: 7, badge: "Baru", featured: true }, true); const dr = await mk(a, { name: "Masih Draft" }); const ar = await mk(a, { name: "Diarsipkan" }, true); ok(await status(a, ar.id, "archived", ar.v));
  const r = await cat(m); ok(r); assert.strictEqual(r.items.length, 1); const it = r.items[0]; assert.strictEqual(it.id, pub.id); assert.strictEqual(it.name, "Terbit Satu");
  // Daftar ini SENGAJA persis: setiap field baru harus lewat sini supaya tidak
  // ada data internal yang tanpa sengaja ikut terbit. Okt 2026 menambah
  // `grantRole` — role yang diberikan paket membership; itu memang harus
  // terlihat pembeli, karena itulah yang ia beli. TETAP tanpa stok/status/versi.
  assert.deepStrictEqual(Object.keys(it).sort(), ["badge", "category", "featured", "fulfillment", "grantRole", "hasVariants", "id", "images", "maxQty", "name", "priceFrom", "priceIdr", "purchasable", "ship", "soldOut", "sortOrder", "summary", "updatedAt"]);
  assert.strictEqual(it.grantRole, "", "produk non-membership tidak pernah membawa grantRole");
  const blob = r.raw; for (const w of ['"stock"', '"status"', '"v"', "updatedBy", "createdBy", "lastKey", "vseq", '"variants"', dr.id, ar.id, '"adm"', '"desc"']) assert(!blob.includes(w), "bocor: " + w);
  assert.strictEqual(it.soldOut, false); assert.strictEqual(r.admin, false); assert.strictEqual(r.fulfillments, undefined);
});
await t("soldOut=true bila stok 0; stok tidak ditampilkan; stok kosong = tidak habis", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); await mk(a, { name: "Habis", stock: 0 }, true); await mk(a, { name: "Ada", stock: 3 }, true); await mk(a, { name: "Bebas", stock: null }, true);
  const r = await cat(m); const by = Object.fromEntries(r.items.map(i => [i.name, i.soldOut])); assert.deepStrictEqual(by, { Habis: true, Ada: false, Bebas: false });
});
await t("urutan: sortOrder naik, lalu terbaru diubah; harga kosong tampil null (bukan 0)", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); await mk(a, { name: "Uji C", sortOrder: 5, priceIdr: null }, true); await mk(a, { name: "Uji A", sortOrder: -3 }, true); await mk(a, { name: "Uji B", sortOrder: 0 }, true);
  const r = await cat(m); assert.deepStrictEqual(r.items.map(i => i.name), ["Uji A", "Uji B", "Uji C"]); assert.strictEqual(r.items[2].priceIdr, null);
});
await t("katalog kosong: tanpa produk -> items [] dan TIDAK membaca koleksi produk (hanya meta)", async () => {
  boot(); const m = user("m1"); const r = await cat(m); ok(r); assert.deepStrictEqual(r.items, []); assert.strictEqual(r.rev, 0); assert(E.stats.reads <= 2, "baca: " + E.stats.reads);
});
await t("rev & notModified: klien dengan rev terbaru tidak menerima ulang item; rev usang menerima katalog baru; rev tidak valid -> 400", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); await mk(a, { name: "P1" }, true); const r1 = await cat(m); ok(r1); const r2 = await cat(m, { rev: r1.rev }); ok(r2); assert.strictEqual(r2.notModified, true); assert.strictEqual(r2.items, undefined);
  await mk(a, { name: "P2" }, true); const r3 = await cat(m, { rev: r1.rev }); ok(r3); assert.strictEqual(r3.notModified, undefined); assert.strictEqual(r3.items.length, 2); assert(r3.rev > r1.rev);
  for (const rev of [-1, 1.5, "3", null]) no(await cat(m, { rev }), 400, "bad_input");
});
await t("cache baca: panggilan berulang dalam 15 dtk = 0 baca; setelah TTL cukup 1 baca meta bila rev sama; admin menulis -> instance yang sama langsung segar", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); for (let i = 0; i < 5; i++) await mk(a, { name: "P" + i }, true); mod._t.reset();
  await cat(m); const r1 = E.stats.reads; assert(r1 >= 6, "dingin: meta + 5 produk + profil, aktual " + r1);
  const r0 = E.stats.reads; for (let i = 0; i < 10; i++) await cat(m); assert.strictEqual(E.stats.reads - r0, 0, "panggilan berulang dalam TTL tidak membaca");
  adv(16e3); const r2 = E.stats.reads; await cat(m); assert.strictEqual(E.stats.reads - r2, 1, "lewat TTL: hanya 1 baca (meta), katalog dari cache");
  await mk(a, { name: "P-baru" }, true); const r3 = await cat(m); assert.strictEqual(r3.items.length, 6, "setelah admin menulis, katalog segar di instance yang sama");
});
await t("instance lain yang cache-nya usang: setelah TTL meta, rev baru terdeteksi dan katalog dibaca ulang", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); await mk(a, { name: "P1" }, true); mod._t.reset(); ok(await cat(m));
  const mod2 = E.load({ STORE_V2: "1" }); mod2._t.reset(); const call2 = E.api(mod2); await mk(a, { name: "P2" }, true);   // tulis lewat instance #2
  const r = await call2(tk(m), { action: "catalog" }); ok(r); assert.strictEqual(r.items.length, 2);
  mod = E.load({ STORE_V2: "1" }); call = E.api(mod); /* kembalikan ke instance baru untuk tes berikutnya */
});
await t("item: detail produk terbit memuat deskripsi; draft/arsip/tidak ada/ID berbahaya -> 404/400, juga untuk admin", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); const pub = await mk(a, { name: "Detail", desc: "Isi deskripsi panjang" }, true), dr = await mk(a, { name: "Draft" });
  const r = await A(m, { action: "item", id: pub.id }); ok(r); assert.strictEqual(r.item.desc, "Isi deskripsi panjang"); assert.strictEqual(r.item.name, "Detail"); assert(!/"stock"|"status"|updatedBy/.test(r.raw));
  no(await A(m, { action: "item", id: dr.id }), 404, "not_found"); no(await A(a, { action: "item", id: dr.id }), 404, "not_found"); no(await A(m, { action: "item", id: "Ptidakada" }), 404, "not_found");
  for (const id of ["../x", "a/b", "", 5, null, undefined]) no(await A(m, { action: "item", id }), 400, "bad_input");
});
await t("pratinjau admin: draft terlihat di adminList (lengkap dengan stok, status, versi), tidak di katalog", async () => {
  boot({ STORE_V2: null }); const a = user("adm", "ADMIN"); const dr = await mk(a, { name: "Draft Uji", stock: 4 }); const l = await A(a, { action: "adminList" }); ok(l); assert.strictEqual(l.items.length, 1); const it = l.items[0];
  assert.strictEqual(it.status, "draft"); assert.strictEqual(it.stock, 4); assert.strictEqual(it.v, 1); assert.strictEqual(it.id, dr.id); assert.strictEqual(it.desc, "Deskripsi uji\nbaris dua"); const c = await cat(a); assert.deepStrictEqual(c.items, []);
});

/* =============================== REWARDS (BACA SAJA) =============================== */
out("— Tab Rewards (baca saja) —");
await t("saldo = milik pemanggil saja; hadiah aktif saja; tanpa field internal; storeProducts/pointWallets TIDAK berubah", async () => {
  boot(); user("m1"); user("m2");
  E.seed("pointWallets/m1", { available: 2450, held: 100, earned: 3000, spent: 450 }); E.seed("pointWallets/m2", { available: 7, held: 0 });
  E.seed("storeProducts/r1", { name: "Hadiah A", desc: "d", image: "https://cdn.example.com/a.png", category: "digital", terms: "syarat rahasia", price: 500, stock: 3, perUser: 1, active: true, updatedBy: "uA" });
  E.seed("storeProducts/r2", { name: "Hadiah Habis", price: 900, stock: 0, active: true }); E.seed("storeProducts/r3", { name: "Nonaktif", price: 100, stock: 9, active: false }); E.seed("storeProducts/r4", { name: "Gambar jahat", image: "javascript:alert(1)", price: 50, stock: 1, active: true });
  const before = nonStore(); const r = await A("m1", { action: "rewards" }); ok(r); assert.deepStrictEqual(r.wallet, { available: 2450, held: 100 });
  assert.deepStrictEqual(r.items.map(i => i.name), ["Gambar jahat", "Hadiah A", "Hadiah Habis"]); const byN = Object.fromEntries(r.items.map(i => [i.name, i]));
  assert.strictEqual(byN["Hadiah A"].points, 500); assert.strictEqual(byN["Hadiah A"].soldOut, false); assert.strictEqual(byN["Hadiah Habis"].soldOut, true); assert.strictEqual(byN["Gambar jahat"].image, "");
  for (const w of ["perUser", "terms", "updatedBy", "uA", "syarat rahasia", "m2", "earned", "spent", '"stock"']) assert(!r.raw.includes(w), "bocor: " + w);
  assert.strictEqual((await A("m2", { action: "rewards" })).wallet.available, 7); assert(same(before, nonStore()), "koleksi lama tidak boleh berubah");
});
await t("dompet belum ada -> 0/0 (bukan galat); tidak membuat dokumen", async () => { boot(); user("baru"); const r = await A("baru", { action: "rewards" }); ok(r); assert.deepStrictEqual(r.wallet, { available: 0, held: 0 }); assert.strictEqual(E.count("pointWallets"), 0); });

/* =============================== ISOLASI & KEGAGALAN =============================== */
out("— Isolasi koleksi lama & kegagalan —");
await t("seluruh aksi Store hanya menyentuh storeCatalog, storeMeta, adminAudit; koleksi lain (profil, poin, redemption, game) identik", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1");
  E.seed("pointWallets/m1", { available: 10, held: 0 }); E.seed("pointLedger/L1", { uid: "m1", dAvail: 10 }); E.seed("redemptions/R1", { uid: "m1", status: "PENDING" }); E.seed("storeProducts/r1", { name: "H", price: 5, stock: 1, active: true }); E.seed("gcProgress/m1", { xp: 5 }); E.seed("competitions/c1", { title: "x" });
  const before = nonStore(); const p = await mk(a, { name: "X1" }, true); await save(a, P({ name: "X2" }), { id: p.id, expectV: p.v + 1 }); await status(a, p.id, "archived", p.v + 1); await A(a, { action: "adminList" }); await cat(m); await A(m, { action: "rewards" }); await A(m, { action: "item", id: p.id });
  assert(same(before, nonStore()), "koleksi lama berubah!"); assert.deepStrictEqual([...E.collections()].filter(c => !["profiles", "pointWallets", "pointLedger", "redemptions", "storeProducts", "gcProgress", "competitions"].includes(c)).sort(), ["adminAudit", "storeCatalog", "storeMeta"]);
});
await t("kuota Firestore habis (429): katalog dingin -> 503 db_unavailable + stage get_429/query_429, tanpa pesan mentah; pulih setelah kuota kembali", async () => {
  boot(); const a = user("adm", "ADMIN"), m = user("m1"); await mk(a, { name: "Prod P" }, true); const tkn = tk(m); mod._t.reset();
  E.fault.quota = true; const r = await call(tkn, { action: "catalog" }); no(r, 503, "db_unavailable"); assert(/^(get|query)_429$/.test(r.stage), "stage " + r.stage); assert(!/RESOURCE|googleapis|quota/i.test(r.raw));
  E.fault.quota = false; const r2 = await call(tkn, { action: "catalog" }); ok(r2); assert.strictEqual(r2.items.length, 1);
});
await t("gagal commit saat simpan -> 503 dan TIDAK ada produk/meta/audit setengah jadi; kirim ulang kunci yang sama berhasil sekali", async () => {
  boot(); const a = user("adm", "ADMIN"), key = K(), body = { action: "adminSave", key, product: P({}) }; const tkn = tk(a); await call(tkn, { action: "adminList" });
  E.fault.failCommit = 1; const r = await call(tkn, body); no(r, 503); assert.strictEqual(E.count("storeCatalog"), 0); assert.strictEqual(E.count("storeMeta"), 0); assert.strictEqual(E.count("adminAudit"), 0);
  const r2 = await call(tkn, body), r3 = await call(tkn, body); ok(r2); ok(r3); assert.strictEqual(r3.dup, true); assert.strictEqual(E.count("storeCatalog"), 1);
});
await t("layanan verifikasi login mati -> 503 auth_unavailable (+stage), bukan 401 yang menyesatkan", async () => {
  boot(); user("m1"); const tkn = tk("m1"); E.fault.authDown = true; const r = await call(tkn, { action: "catalog" }); E.fault.authDown = false; no(r, 503, "auth_unavailable"); assert(/^lookup_/.test(r.stage), r.stage);
});
await t("log server aman: tanpa token, UID penuh, email, atau isi produk", async () => {
  boot(); const a = user("uid-rahasia-123", "ADMIN"); const idt = tk(a); await call(idt, { action: "adminSave", key: K(), product: P({ name: "Nama-Produk-Rahasia", priceIdr: 0.5 }) }); await call("sampah-token-xyz", { action: "catalog" }); await call(idt, { action: "adminList" });
  const blob = LOG.join("\n"); for (const w of [idt, "uid-rahasia-123", "Nama-Produk-Rahasia", "sampah-token-xyz"]) assert(!blob.includes(w), "log memuat " + w.slice(0, 12)); assert(/"t":"store"/.test(blob));
});

/* =============================== ATURAN MURNI =============================== */
out("— Aturan murni (st-rules) —");
await t("imageOk: matriks URL", async () => {
  for (const u of ["https://a.co/x.png", "https://cdn.a.co/x", "/store/img/a.jpg", "/store/img/d/e-f_g.WEBP"]) assert.strictEqual(RU.imageOk(u), true, u);
  for (const u of ["http://a.co/x.png", "javascript:1", "data:image/png;base64,AA", "//a.co/x.png", "/store/img/../x.png", "/store/img/x.php", "https://a/x.png", "https://[::1]/x.png", "https://a.co/x y.png", "", null]) assert.strictEqual(RU.imageOk(u), false, String(u));
});

__selesai = true; out("\n" + (fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal`);
if (fail) { out(bad.join("\n")); process.exit(1); }
})().catch(e => { out("FATAL " + (e && e.stack || e)); process.exit(2); });
