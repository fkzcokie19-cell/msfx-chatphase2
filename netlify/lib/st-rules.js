// MSFX STORE 2.0 (Stage 3) — aturan & validasi katalog, keranjang, dan pesanan (fungsi MURNI, tanpa I/O). Dipakai backend (store.js) dan tes.
// Prinsip: server adalah satu-satunya penentu. Daftar putih field, tipe ketat (bilangan bulat, bukan teks), batas panjang, URL gambar aman.
// Harga, stok, diskon, status pembayaran, dan hak akses TIDAK PERNAH diterima dari klien: total dihitung ulang di server dari dokumen produk terkini.
// Tidak ada harga/fitur/paket bawaan: semua isi katalog berasal dari admin lewat backend.
"use strict";
const { StErr } = require("./st-core.js");

// Kategori = kunci tetap (dipakai filter & pintasan). Label hanya tampilan. Kategori tanpa produk terbit tidak muncul sebagai filter di klien.
const CATS = [["terminal", "Terminal"], ["ea", "EA & Indicator"], ["academy", "Academy"], ["merch", "Merchandise"], ["membership", "Membership"], ["bundle", "Bundling"]];
const CAT_KEYS = CATS.map(c => c[0]);
const FULFILL = [["digital", "Produk digital"], ["physical", "Barang fisik"], ["service", "Layanan"], ["membership", "Membership"], ["mixed", "Campuran"]];
const FULFILL_KEYS = FULFILL.map(c => c[0]);
/* Role yang boleh DIBERIKAN oleh pembelian. Sengaja TIDAK memuat MEMBER,
   PUBLIC, maupun role staf (MODERATOR ke atas): membeli tidak boleh pernah
   menjadi jalan memperoleh hak moderasi atau admin, berapa pun harganya.
   Urut dari rendah ke tinggi — urutan ini dipakai untuk memastikan role hanya
   NAIK, tidak pernah turun. */
const GRANT_ROLES = ["PREMIUM", "PRIVATE", "VIP", "PRIORITY"];
const STATUSES = ["draft", "published", "archived"];
const TRANSITIONS = { draft: ["published", "archived"], published: ["draft", "archived"], archived: ["draft"] };
const LIM = { nameMin: 2, name: 80, summary: 160, desc: 4000, badge: 20, images: 8, imgLen: 500, price: 1e9, stock: 1e6, sort: 9999, maxProducts: 300,
  variants: 20, label: 40, features: 10, feat: 120, specs: 12, specK: 30, specV: 80, maxQtyCap: 50,
  lines: 20, qtyIn: 99, note: 200, pending: 5 };
const EDITABLE = ["name", "category", "fulfillment", "priceIdr", "summary", "desc", "images", "badge", "featured", "sortOrder", "stock", "variants", "maxQty", "features", "specs", "grantRole"];

const bad = (msg, field, data) => new StErr(400, "bad_input", msg, field, data);
const BIDI = [0x2028, 0x2029, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069].map(c => String.fromCharCode(c)).join("");   // pemisah baris Unicode + pengecoh arah teks (bidi)
const CTL = new RegExp("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f" + BIDI + "]", "g");   // + karakter kontrol
const one = (v, lo, hi, label, field) => {
  if (typeof v !== "string") throw bad(label + " harus berupa teks.", field);
  const s = v.replace(CTL, "").replace(/\s+/g, " ").trim();
  if (s.length < lo || s.length > hi) throw bad(lo ? `${label} harus ${lo}–${hi} karakter.` : `${label} maksimal ${hi} karakter.`, field);
  return s;
};
const multi = (v, hi, label, field) => {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw bad(label + " harus berupa teks.", field);
  const s = v.replace(CTL, "").replace(/\r\n?/g, "\n").trim();
  if (s.length > hi) throw bad(`${label} maksimal ${hi} karakter.`, field);
  return s;
};
const intIn = (v, lo, hi, label, field) => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi) throw bad(`${label} harus bilangan bulat ${lo}–${hi}.`, field);
  return v;
};

// Gambar: (a) HTTPS publik, (b) berkas statis di repo (/store/img/...), atau (c) rujukan Firebase Storage "storage:storeImages/<folder>/<berkas>.jpg"
// yang dibuat editor admin (diunggah klien; hanya admin yang boleh menulis ke path itu menurut Storage Rules usulan). Tidak boleh data:, javascript:, http:, kredensial, localhost/IP, spasi, tanda kutip.
const STORAGE_REF = /^storage:storeImages\/[A-Za-z0-9_-]{4,40}\/[A-Za-z0-9_-]{8,48}\.jpg$/;
function imageOk(u) {
  if (typeof u !== "string" || !u || u.length > LIM.imgLen || /[\s"'<>\\`]/.test(u)) return false;
  if (u.startsWith("storage:")) return STORAGE_REF.test(u);
  if (u.startsWith("/store/img/")) return /^\/store\/img\/[A-Za-z0-9._\-/]{1,200}\.(png|jpe?g|webp|avif|gif)$/i.test(u) && !/\.\.|\/\//.test(u.slice(1));
  let x; try { x = new URL(u); } catch { return false; }
  return x.protocol === "https:" && !x.username && !x.password && x.hostname.includes(".") && !/^\d{1,3}(\.\d{1,3}){3}$/.test(x.hostname) && !/^(localhost|.*\.local|.*\.internal)$/i.test(x.hostname);
}

/* ---------- jenis pemenuhan -> aturan pembelian ---------- */
const needsShip = f => f === "physical" || f === "mixed";               // butuh alamat pengiriman (ongkir BELUM dikonfigurasi -> shippingIdr null)
const defMaxQty = f => needsShip(f) ? 10 : 1;                            // bawaan teknis; admin bisa mengubah per produk (1–50)
const effMaxQty = d => Number.isInteger(d.maxQty) && d.maxQty >= 1 ? Math.min(d.maxQty, LIM.maxQtyCap) : defMaxQty(d.fulfillment);
const isSold = s => Number.isInteger(s) && s <= 0;                       // stok terlacak & habis (null = tak terbatas)
const variantsOf = d => Array.isArray(d.variants) ? d.variants : [];

/* ---------- varian / fitur / spesifikasi ---------- */
const VID_RE = /^v[0-9]{1,5}$/;
function cleanVariants(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > LIM.variants) throw bad(`Varian maksimal ${LIM.variants}.`, "variants");
  const out = [], seenL = new Set(), seenId = new Set();
  v.forEach((x, i) => {
    try {
      if (!x || typeof x !== "object" || Array.isArray(x)) throw bad("data tidak valid.", "variants");
      for (const k of Object.keys(x)) if (!["id", "label", "priceIdr", "stock"].includes(k)) throw bad("field tidak dikenal.", "variants");
      const o = {};
      if (x.id !== undefined && x.id !== null) {
        if (typeof x.id !== "string" || !VID_RE.test(x.id)) throw bad("ID tidak valid.", "variants");
        if (seenId.has(x.id)) throw bad("ID ganda.", "variants"); seenId.add(x.id); o.id = x.id;
      }
      o.label = one(x.label, 1, LIM.label, "Label", "variants");
      const lk = o.label.toLowerCase(); if (seenL.has(lk)) throw bad("label sama dengan varian lain.", "variants"); seenL.add(lk);
      o.priceIdr = x.priceIdr === undefined || x.priceIdr === null ? null : intIn(x.priceIdr, 1, LIM.price, "Harga", "variants");
      o.stock = x.stock === undefined || x.stock === null ? null : intIn(x.stock, 0, LIM.stock, "Stok", "variants");
      out.push(o);
    } catch (e) { if (e instanceof StErr) throw bad(`Varian ${i + 1}: ${e.message}`, "variants"); throw e; }
  });
  return out;
}
// ID varian stabil & tidak dipakai ulang (penghitung vseq di dokumen): keranjang yang menunjuk varian terhapus -> "varian tidak valid", bukan menunjuk varian lain.
function assignVariantIds(vs, cur) {
  const old = new Set(variantsOf(cur || {}).map(v => v.id));
  let seq = Math.max(cur && Number.isInteger(cur.vseq) ? cur.vseq : 0, ...[...old].map(id => +String(id).slice(1) || 0), 0);
  const out = vs.map((v, i) => {
    if (v.id !== undefined) { if (!old.has(v.id)) throw bad(`Varian ${i + 1}: ID varian tidak dikenal. Muat ulang lalu ulangi.`, "variants"); return Object.assign({}, v); }
    seq += 1; return Object.assign({ id: "v" + seq }, v);
  });
  return { variants: out.map(v => ({ id: v.id, label: v.label, priceIdr: v.priceIdr, stock: v.stock })), vseq: seq };
}
function cleanFeatures(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > LIM.features) throw bad(`Fitur maksimal ${LIM.features} baris.`, "features");
  return v.map((s, i) => { try { return one(s, 2, LIM.feat, "Fitur", "features"); } catch (e) { if (e instanceof StErr) throw bad(`Fitur ${i + 1}: ${e.message}`, "features"); throw e; } });
}
function cleanSpecs(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > LIM.specs) throw bad(`Spesifikasi maksimal ${LIM.specs} baris.`, "specs");
  return v.map((x, i) => {
    try {
      if (!x || typeof x !== "object" || Array.isArray(x)) throw bad("data tidak valid.", "specs");
      for (const k of Object.keys(x)) if (k !== "k" && k !== "v") throw bad("field tidak dikenal.", "specs");
      return { k: one(x.k, 1, LIM.specK, "Label", "specs"), v: one(x.v, 1, LIM.specV, "Nilai", "specs") };
    } catch (e) { if (e instanceof StErr) throw bad(`Spesifikasi ${i + 1}: ${e.message}`, "specs"); throw e; }
  });
}

// Normalisasi input admin -> objek field yang boleh disimpan (SELALU lengkap: field yang tidak dikirim mengambil nilai bawaan, bukan nilai lama).
// status/v/vseq/createdAt/updatedBy... TIDAK pernah berasal dari klien: field tak dikenal ditolak.
function clean(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) throw bad("Data produk tidak valid.");
  for (const k of Object.keys(p)) if (!EDITABLE.includes(k)) throw bad("Field tidak dikenal: " + (/^[A-Za-z0-9_]{1,30}$/.test(k) ? k : "?"), "_");
  const o = {};
  o.name = one(p.name, LIM.nameMin, LIM.name, "Nama", "name");
  if (typeof p.category !== "string" || !CAT_KEYS.includes(p.category)) throw bad("Kategori tidak valid.", "category");
  o.category = p.category;
  if (typeof p.fulfillment !== "string" || !FULFILL_KEYS.includes(p.fulfillment)) throw bad("Jenis pemenuhan tidak valid.", "fulfillment");
  o.fulfillment = p.fulfillment;
  /* Kenaikan role hanya masuk akal untuk produk membership. Diikat ke jenis
     pemenuhan supaya tidak ada barang fisik atau layanan yang diam-diam
     menaikkan role pembelinya. */
  if (p.grantRole === undefined || p.grantRole === null || p.grantRole === "") o.grantRole = "";
  else {
    if (typeof p.grantRole !== "string" || !GRANT_ROLES.includes(p.grantRole))
      throw bad("Role yang diberikan tidak valid. Pilih salah satu: " + GRANT_ROLES.join(", ") + ".", "grantRole");
    if (o.fulfillment !== "membership")
      throw bad("Hanya produk Membership yang boleh menaikkan role pembeli.", "grantRole");
    o.grantRole = p.grantRole;
  }
  o.priceIdr = p.priceIdr === undefined || p.priceIdr === null ? null : intIn(p.priceIdr, 1, LIM.price, "Harga", "priceIdr");
  o.summary = p.summary === undefined || p.summary === null ? "" : one(p.summary, 0, LIM.summary, "Ringkasan", "summary");
  o.desc = multi(p.desc, LIM.desc, "Deskripsi", "desc");
  if (p.images === undefined || p.images === null) o.images = [];
  else {
    if (!Array.isArray(p.images) || p.images.length > LIM.images) throw bad(`Gambar maksimal ${LIM.images} URL.`, "images");
    const seen = new Set(); o.images = [];
    for (const u of p.images) {
      if (!imageOk(u)) throw bad("Gambar harus https://, /store/img/nama.jpg, atau hasil unggah (storage:storeImages/…).", "images");
      if (!seen.has(u)) { seen.add(u); o.images.push(u); }
    }
  }
  o.badge = p.badge === undefined || p.badge === null ? "" : one(p.badge, 0, LIM.badge, "Lencana", "badge");
  if (p.featured !== undefined && typeof p.featured !== "boolean") throw bad("Unggulan harus ya/tidak.", "featured");
  o.featured = p.featured === true;
  o.sortOrder = p.sortOrder === undefined || p.sortOrder === null ? 0 : intIn(p.sortOrder, -LIM.sort, LIM.sort, "Urutan", "sortOrder");
  o.stock = p.stock === undefined || p.stock === null ? null : intIn(p.stock, 0, LIM.stock, "Stok", "stock");
  o.variants = cleanVariants(p.variants);
  o.maxQty = p.maxQty === undefined || p.maxQty === null ? defMaxQty(o.fulfillment) : intIn(p.maxQty, 1, LIM.maxQtyCap, "Batas jumlah per pesanan", "maxQty");
  o.features = cleanFeatures(p.features);
  o.specs = cleanSpecs(p.specs);
  if (o.variants.length) {
    if (o.priceIdr !== null) throw bad("Harga ditetapkan per varian. Kosongkan harga produk.", "priceIdr");
    if (o.stock !== null) throw bad("Stok ditetapkan per varian. Kosongkan stok produk.", "stock");
  }
  return o;
}

/* ---------- harga / stok / ketersediaan (dari dokumen produk) ---------- */
const unitPrices = d => { const vs = variantsOf(d); return (vs.length ? vs.map(v => v.priceIdr) : [d.priceIdr]).filter(Number.isInteger); };
function soldOut(d) { const vs = variantsOf(d); return vs.length ? vs.every(v => isSold(v.stock)) : isSold(d.stock); }
const canBuyV = v => Number.isInteger(v.priceIdr) && !isSold(v.stock);
function purchasable(d) { const vs = variantsOf(d); return vs.length ? vs.some(canBuyV) : Number.isInteger(d.priceIdr) && !isSold(d.stock); }

/* ---------- tampilan keluar ---------- */
const ms = x => typeof x === "number" ? x : x instanceof Date ? x.getTime() : 0;
// Tampilan member: tanpa stok angka (hanya soldOut), tanpa uid/status/versi internal.
function publicView(d, id, detail) {
  const pr = unitPrices(d), vs = variantsOf(d);
  const o = { id, name: d.name, category: d.category, fulfillment: d.fulfillment, priceIdr: pr.length ? Math.min(...pr) : null, priceFrom: pr.length > 1 && Math.max(...pr) > Math.min(...pr), summary: d.summary || "", images: Array.isArray(d.images) ? d.images.filter(imageOk) : [],
    badge: d.badge || "", featured: d.featured === true, sortOrder: Number.isInteger(d.sortOrder) ? d.sortOrder : 0, soldOut: soldOut(d), purchasable: purchasable(d), hasVariants: vs.length > 0, ship: needsShip(d.fulfillment), maxQty: effMaxQty(d), grantRole: typeof d.grantRole === "string" && GRANT_ROLES.includes(d.grantRole) ? d.grantRole : "", updatedAt: ms(d.updatedAt) };
  if (detail) {
    o.desc = d.desc || "";
    o.features = Array.isArray(d.features) ? d.features.filter(x => typeof x === "string") : [];
    o.specs = Array.isArray(d.specs) ? d.specs.filter(x => x && typeof x.k === "string" && typeof x.v === "string").map(x => ({ k: x.k, v: x.v })) : [];
    o.variants = vs.map(v => ({ id: v.id, label: v.label, priceIdr: Number.isInteger(v.priceIdr) ? v.priceIdr : null, soldOut: isSold(v.stock), buy: canBuyV(v) }));
  }
  return o;
}
// Tampilan admin: semua field yang bisa diedit + status, versi (untuk deteksi bentrok), stok angka, jejak.
function adminView(d, id) {
  const vs = variantsOf(d);
  return Object.assign(publicView(d, id, true), { status: d.status, v: Number.isInteger(d.v) ? d.v : 1, stock: Number.isInteger(d.stock) ? d.stock : null, priceIdr: Number.isInteger(d.priceIdr) ? d.priceIdr : null, priceFrom: false,
    variants: vs.map(v => ({ id: v.id, label: v.label, priceIdr: Number.isInteger(v.priceIdr) ? v.priceIdr : null, stock: Number.isInteger(v.stock) ? v.stock : null })), maxQty: effMaxQty(d), createdAt: ms(d.createdAt), updatedBy: d.updatedBy || "" });
}
const sortList = a => a.slice().sort((x, y) => (x.sortOrder - y.sortOrder) || (y.updatedAt - x.updatedAt) || (x.id < y.id ? -1 : 1));

const KEY_RE = /^[A-Za-z0-9:_-]{8,80}$/, ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const needKey = k => { if (typeof k !== "string" || !KEY_RE.test(k)) throw bad("Kunci idempotensi tidak valid.", "key"); return k; };
const needId = k => { if (typeof k !== "string" || !ID_RE.test(k)) throw bad("ID tidak valid.", "id"); return k; };

/* ---------- keranjang & kuotasi (harga/stok SELALU dari dokumen produk, bukan dari klien) ---------- */
// Baris dari klien: {pid, vid?, qty, seen?}. `seen` = harga satuan yang terakhir DILIHAT pengguna (hanya untuk mendeteksi perubahan harga; tidak pernah dipakai menghitung).
function cleanLines(raw, o) {
  const min = o && o.min === 0 ? 0 : 1;
  if (!Array.isArray(raw) || raw.length < min || raw.length > LIM.lines) throw bad(min ? `Keranjang berisi 1–${LIM.lines} baris.` : `Maksimal ${LIM.lines} baris.`, "lines");
  const out = [], at = new Map();
  for (const x of raw) {
    if (!x || typeof x !== "object" || Array.isArray(x)) throw bad("Baris keranjang tidak valid.", "lines");
    for (const k of Object.keys(x)) if (!["pid", "vid", "qty", "seen"].includes(k)) throw bad("Baris keranjang memuat field tak dikenal.", "lines");
    if (typeof x.pid !== "string" || !ID_RE.test(x.pid)) throw bad("ID produk tidak valid.", "lines");
    if (x.vid !== undefined && x.vid !== null && (typeof x.vid !== "string" || !VID_RE.test(x.vid))) throw bad("ID varian tidak valid.", "lines");
    if (typeof x.qty !== "number" || !Number.isInteger(x.qty) || x.qty < 1 || x.qty > LIM.qtyIn) throw bad(`Jumlah harus bilangan bulat 1–${LIM.qtyIn}.`, "lines");
    if (x.seen !== undefined && x.seen !== null && (typeof x.seen !== "number" || !Number.isInteger(x.seen) || x.seen < 0 || x.seen > LIM.price)) throw bad("Harga terlihat tidak valid.", "lines");
    const vid = x.vid || null, k = x.pid + "|" + (vid || ""), i = at.get(k);
    if (i !== undefined) { out[i].qty = Math.min(LIM.qtyIn, out[i].qty + x.qty); continue; }   // baris ganda digabung
    at.set(k, out.length); out.push({ pid: x.pid, vid, qty: x.qty, seen: x.seen === undefined ? null : x.seen });
  }
  return out;
}
// docs: Map pid -> dokumen (atau undefined/null bila tidak ada). Hanya dokumen berstatus "published" yang bisa dibeli.
function quote(lines, docs) {
  const out = []; let subtotal = 0, count = 0, ship = false, blocking = false;
  for (const l of lines) {
    const d = docs.get(l.pid), r = { pid: l.pid, vid: l.vid, qty: l.qty, ok: false, issues: [], seen: l.seen, priceChanged: false };
    if (!d || d.status !== "published") { r.issues.push("unavailable"); out.push(r); blocking = true; continue; }
    r.name = d.name; r.category = d.category; r.fulfillment = d.fulfillment; r.ship = needsShip(d.fulfillment); r.image = (Array.isArray(d.images) ? d.images.filter(imageOk)[0] : "") || ""; r.maxQty = effMaxQty(d);
    const vs = variantsOf(d); let unit = null, stock = null, v = null;
    if (vs.length) { v = vs.find(x => x.id === l.vid); if (!v) r.issues.push("variant_invalid"); else { r.variantLabel = v.label; unit = v.priceIdr; stock = v.stock; } }
    else if (l.vid) r.issues.push("variant_invalid");
    else { unit = d.priceIdr; stock = d.stock; }
    if (!r.issues.length) {
      if (!Number.isInteger(unit)) r.issues.push("no_price");
      else if (isSold(stock)) r.issues.push("sold_out");
      else {
        const lim = Number.isInteger(stock) ? Math.min(r.maxQty, stock) : r.maxQty; r.avail = lim;
        if (l.qty > lim) r.issues.push(Number.isInteger(stock) && stock < r.maxQty && l.qty > stock ? "qty_over_stock" : "qty_over_limit");
      }
    }
    if (Number.isInteger(unit)) { r.unitIdr = unit; r.priceChanged = l.seen !== null && l.seen !== unit; }
    if (r.issues.length) { blocking = true; out.push(r); continue; }
    r.ok = true; r.lineIdr = r.unitIdr * l.qty; subtotal += r.lineIdr; count += l.qty; if (r.ship) ship = true; out.push(r);
  }
  return { lines: out, subtotalIdr: subtotal, count, ship, blocking };
}

/* ---------- alamat pengiriman & catatan (hanya bila keranjang berisi barang fisik) ---------- */
const PHONE_RE = /^\+?[0-9][0-9 ()-]{6,18}[0-9]$/;
function cleanShip(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) throw bad("Alamat pengiriman wajib diisi untuk barang fisik.", "ship_name");
  for (const k of Object.keys(s)) if (!["name", "phone", "address", "city", "postal"].includes(k)) throw bad("Field alamat tidak dikenal.", "ship_name");
  const o = {};
  o.name = one(s.name, 2, 60, "Nama penerima", "ship_name");
  const ph = one(s.phone, 8, 20, "Nomor telepon", "ship_phone"); if (!PHONE_RE.test(ph)) throw bad("Nomor telepon tidak valid (angka, boleh diawali +).", "ship_phone"); o.phone = ph;
  o.address = one(s.address, 10, 300, "Alamat", "ship_address");
  o.city = one(s.city, 2, 60, "Kota/Kabupaten", "ship_city");
  if (s.postal === undefined || s.postal === null || s.postal === "") o.postal = "";
  else { const pc = one(s.postal, 0, 10, "Kode pos", "ship_postal"); if (!/^[0-9]{5}$/.test(pc)) throw bad("Kode pos harus 5 angka.", "ship_postal"); o.postal = pc; }
  return o;
}
const cleanNote = v => v === undefined || v === null ? "" : one(v, 0, LIM.note, "Catatan", "note");

module.exports = { GRANT_ROLES, CATS, CAT_KEYS, FULFILL, FULFILL_KEYS, STATUSES, TRANSITIONS, LIM, EDITABLE, clean, cleanVariants, cleanFeatures, cleanSpecs, assignVariantIds, imageOk, publicView, adminView, sortList, needKey, needId,
  needsShip, defMaxQty, effMaxQty, isSold, soldOut, purchasable, variantsOf, cleanLines, quote, cleanShip, cleanNote, one, intIn, ms };
