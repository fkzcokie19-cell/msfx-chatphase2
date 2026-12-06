// MSFX STORE 2.0 (Stage 2–4) — modul Store (dimuat malas oleh store/st-loader.js). Beranda + Marketplace + detail produk (varian, fitur, spesifikasi) + keranjang + checkout + Pesanan Saya + tab Rewards (baca saja) + editor katalog admin.
// Data SELALU dari backend (/.netlify/functions/store). Tidak ada produk/harga/ulasan bawaan. Harga/stok/total dihitung ulang server; Pembayaran = transfer manual BCA yang diverifikasi ADMIN (Stage 4; tidak ada verifikasi otomatis). Tidak ada tracking buatan; akses unduhan digital belum tersedia.
// Identitas & navigasi aplikasi lewat jembatan window.MSFX_STX (dipasang index.html). Semua CSS berawalan sx- (store/st.css). Teks dari server/admin SELALU di-escape.
import { esc, idr, num, imgOk, ic, ph, pic, BANNER_ART, debounce } from "./st-util.js";
import { call, cacheGet, cacheSet, cacheClear } from "./st-api.js";
import { createAdmin } from "./st-admin.js";
import { createCart } from "./st-cart.js";
import { createOrders } from "./st-orders.js";
import { createPay } from "./st-pay.js";
import { createPayAdm } from "./st-payadm.js";
import { createSetup } from "./st-setup.js";
import { hydrate, clearUrls } from "./st-img.js";

const X = () => window.MSFX_STX || {};
const CAT_FB = { terminal: "Terminal", ea: "EA & Indicator", academy: "Academy", merch: "Merchandise", membership: "Membership", bundle: "Bundling" };
const FUL_FB = { digital: "Produk digital", physical: "Barang fisik", service: "Layanan", membership: "Membership", mixed: "Campuran" };
const SHORTS = [["terminal", "Terminal"], ["ea", "EA & Indicator"], ["academy", "Academy"], ["merch", "Merchandise"], ["rewards", "Rewards"]];
const SORTS = [["feat", "Unggulan"], ["new", "Terbaru"], ["pasc", "Harga terendah"], ["pdesc", "Harga tertinggi"], ["az", "Nama A–Z"]];
const SHORT_ALT = { merch: "Merch" };   // label pendek hanya untuk layar sangat sempit (<380px) agar tidak terpotong
const PAGE = 12, STALE = 30000, HOME_N = 8;

const S = { gen: 0, uid: "", root: null, stack: [{ v: "home" }], cfg: null, items: null, rev: -1, loading: null, err: null, at: 0, q: "", cat: "all", sort: "feat", shown: PAGE, mtab: "market",
  detail: { id: "", base: null, item: null, loading: false, err: null, gi: 0, vid: null, qty: 1 }, rw: { loading: false, err: null, data: null, at: 0 }, scr: {}, offNotif: null, tt: 0, ov: null, adm: null };
let AD = null, CT = null, OR = null, PY = null, PA = null, SU = null;   // editor admin (st-admin.js; S.adm), keranjang+checkout (st-cart.js; S.cart), pesanan (st-orders.js; S.ord), pembayaran pembeli (st-pay.js; S.pay), verifikasi admin (st-payadm.js; S.pa), pengaturan rekening/ongkir (st-setup.js; S.su)
const top = () => S.stack[S.stack.length - 1];
const $ = s => S.root && S.root.querySelector(s);
const catL = k => { const c = S.cfg && S.cfg.cats && S.cfg.cats.find(x => x.k === k); return c ? c.l : CAT_FB[k] || k; };
const fulL = k => { const c = S.cfg && S.cfg.fulfillments && S.cfg.fulfillments.find(x => x.k === k); return c ? c.l : FUL_FB[k] || k; };
const roleHint = () => { try { const r = X().role && X().role(); return r === "FOUNDER" || r === "ADMIN"; } catch { return false; } };
const isAdm = () => S.cfg ? !!S.cfg.admin : roleHint();
const closed = () => !!(S.err && S.err.code === "disabled");
const DIAC = new RegExp("[" + String.fromCharCode(0x300) + "-" + String.fromCharCode(0x36f) + "]", "g");
const norm = s => String(s || "").normalize("NFKD").replace(DIAC, "").toLowerCase();

/* ================= komponen tampilan ================= */
const badge = () => { let n = ""; try { n = X().notif ? String(X().notif() || "") : ""; } catch {} return `<i class="sx-bd" ${n ? "" : "hidden"}>${esc(n)}</i>`; };
const okAv = u => typeof u === "string" && u.length < 400000 && (/^https:\/\//.test(u) || /^data:image\/(png|jpe?g|webp|gif);base64,/.test(u));
function avatar() {
  let m = {}; try { m = (X().me && X().me()) || {}; } catch {}
  const nm = String(m.name || "Member"), l = esc(nm.trim().slice(0, 1).toUpperCase() || "M");
  return `<button class="sx-ib" type="button" data-act="profile" aria-label="Profil saya"><span class="sx-av">${okAv(m.photo) ? `<img src="${esc(m.photo)}" alt="" referrerpolicy="no-referrer">` : l}</span></button>`;
}
const cartBtn = () => { const n = CT ? CT.count() : 0; return `<button class="sx-ib" type="button" data-act="cart" aria-label="Keranjang${n ? ", " + n + " item" : ""}">${ic("cart")}<i class="sx-bd sx-cb" ${n ? "" : "hidden"}>${n > 99 ? "99+" : n}</i></button>`; };
const bellBtn = () => `<button class="sx-ib" type="button" data-act="bell" aria-label="Notifikasi">${ic("bell")}${badge()}</button>`;
const backBtn = () => `<button class="sx-ib" type="button" data-act="back" aria-label="Kembali">${ic("back")}</button>`;

function header(t) {
  if (t.v === "home") return `<div class="sx-top"><div class="sx-in"><div class="sx-brand"><img src="icon-192.png" alt="" width="36" height="36"><b>MSFX</b></div>${cartBtn()}${bellBtn()}${avatar()}</div></div>`;
  const dn = S.detail && (S.detail.item || S.detail.base), T = { market: "MSFX Store", detail: dn ? esc(dn.name) : "Detail Produk", admin: "Kelola Katalog", edit: S.adm && S.adm.form && S.adm.form.id ? "Ubah Produk" : "Produk Baru", cart: "Keranjang", checkout: "Checkout", orders: "Pesanan Saya", order: "Detail Pesanan", adorders: "Pesanan Masuk", adorder: "Detail Pesanan", paycfg: "Rekening BCA", shipcfg: "Ongkos Kirim" }[t.v] || "Store";
  const right = t.v === "market" ? cartBtn() + bellBtn() : t.v === "detail" || t.v === "orders" ? cartBtn() : "";
  return `<div class="sx-top"><div class="sx-in"><div class="sx-lg">${backBtn()}</div><div class="sx-ttl" role="heading" aria-level="1">${T}</div><div class="sx-rg">${right}</div></div></div>`;
}

const priceH = (p, cls) => { const s = idr(p.priceIdr); return s ? `<span class="${cls || "sx-price"}">${p.priceFrom ? '<small class="sx-fr">mulai </small>' : ""}${esc(s)}</span>` : `<span class="${cls || "sx-price"} nop">Harga segera diumumkan</span>`; };
// Tombol keranjang kartu: produk tanpa varian yang bisa dibeli -> tambah langsung; produk bervarian -> buka detail untuk memilih; tidak bisa dibeli -> nonaktif (alasan jujur).
function cardCart(p) {
  if (p.hasVariants && p.purchasable) return `<button class="sx-cart" type="button" data-act="addq" data-id="${esc(p.id)}" aria-label="Pilih varian ${esc(p.name)}"><i>${ic("plus")}</i></button>`;
  if (!p.purchasable) return `<button class="sx-cart" type="button" data-act="addq" data-id="${esc(p.id)}" aria-disabled="true" aria-label="${p.soldOut ? "Habis" : "Belum bisa dibeli"}: ${esc(p.name)}"><i>${ic("cart")}</i></button>`;
  return `<button class="sx-cart" type="button" data-act="addq" data-id="${esc(p.id)}" aria-label="Tambah ${esc(p.name)} ke keranjang"><i>${ic("cart")}</i></button>`;
}
function card(p) {
  return `<article class="sx-card"><button class="sx-open" type="button" data-act="open" data-id="${esc(p.id)}" aria-label="${esc(p.name)}${idr(p.priceIdr) ? ", " + esc(idr(p.priceIdr)) : ", harga segera diumumkan"}${p.soldOut ? ", habis" : ""}">
    <div class="sx-img">${pic(p.images[0], p.category, "")}${p.badge ? `<span class="sx-bdg">${esc(p.badge)}</span>` : ""}${p.soldOut ? '<span class="sx-sold">HABIS</span>' : ""}</div>
    <div class="sx-ct"><div class="sx-nm">${esc(p.name)}</div>${p.summary ? `<div class="sx-sub">${esc(p.summary)}</div>` : '<div class="sx-sub">' + esc(catL(p.category)) + "</div>"}</div></button>
    <div class="sx-pr">${priceH(p)}${cardCart(p)}</div></article>`;
}
const skeleton = n => `<div class="sx-grid" aria-hidden="true">${'<div class="sx-skel"></div>'.repeat(n)}</div>`;
const closedState = () => `<div class="sx-state" role="status">${ic("lock")}<b>Store belum dibuka</b><p>MSFX Store sedang disiapkan dan belum dibuka untuk member.</p></div>`;
function errState(e, act) {
  if (e && e.code === "disabled") return closedState();
  const net = e && e.code === "net";
  return `<div class="sx-state err" role="alert">${ic(net ? "wifi" : "alert")}<b>${net ? "Tidak ada koneksi" : "Gagal memuat"}</b><p>${esc((e && e.msg) || "Terjadi kesalahan.")}</p>${e && (e.stage || e.code) ? `<small>Kode: ${esc(e.stage || e.code)}</small>` : ""}${act ? `<button class="sx-btn sx-gold sx-sm" type="button" data-act="${act}">Coba lagi</button>` : ""}</div>`;
}
const emptyCatalog = () => `<div class="sx-state">${ic("box")}<b>Belum ada produk</b><p>Katalog sedang disiapkan. Produk akan tampil di sini setelah diterbitkan.</p>${isAdm() ? '<button class="sx-btn sx-line sx-sm" type="button" data-act="admin">Kelola Katalog</button>' : ""}</div>`;
const staleNote = () => S.err && S.items ? `<div class="sx-note warn" role="status">Menampilkan data tersimpan. Gagal memperbarui: ${esc(S.err.msg)} <button class="sx-btn sx-ghost sx-sm" type="button" data-act="retry" style="margin-top:8px;min-height:44px">Coba lagi</button></div>` : "";
const previewNote = () => S.cfg && S.cfg.preview ? '<div class="sx-note"><b>Mode pratinjau admin.</b> Store belum dibuka untuk member (saklar STORE_V2 mati); hanya admin yang melihat halaman ini.</div>' : "";

/* ----- Beranda ----- */
function homeBody() {
  if (closed()) return closedState();
  const items = S.items;
  let h = previewNote();
  if (isAdm()) h += `<button class="sx-btn sx-line sx-blk sx-sm" type="button" data-act="admin" style="margin-top:12px">${ic("gear")}Kelola Katalog (Admin)</button>`;
  h += `<div class="sx-sb"><input id="sx-hq" type="search" readonly data-act="gosearch" placeholder="Cari produk di MSFX Store" aria-label="Cari produk" enterkeyhint="search">${ic("search")}</div>`;
  h += `<div class="sx-ban"><small>MSFX TRADE CIRCLE</small><h2>MSFX STORE</h2><p>Terminal · EA &amp; Indicator · Academy · Merchandise · Rewards</p><button class="sx-btn sx-gold" type="button" data-act="all">Explore Sekarang ${ic("chev", 'style="width:18px;height:18px"')}</button>${BANNER_ART}</div>`;
  h += `<nav class="sx-sc5" aria-label="Kategori">${SHORTS.map(([k, l]) => { const full = k === "rewards" ? l : catL(k), alt = SHORT_ALT[k]; return `<button type="button" data-act="short" data-k="${k}" aria-label="${esc(full)}">${ic(k)}<span>${alt ? `<span class="sx-lf">${esc(full)}</span><span class="sx-ls" aria-hidden="true">${esc(alt)}</span>` : esc(full)}</span></button>`; }).join("")}</nav>`;
  h += `<button class="sx-lnk" type="button" data-act="orders">${ic("receipt")}<span><b>Pesanan Saya</b><small>Lihat status pesanan Anda</small></span>${ic("chev")}</button>`;
  if (S.err && !items) return h + errState(S.err, "retry");
  if (!items) return h + `<div class="sx-sec"><h3>Produk</h3></div>${skeleton(2)}`;
  h += staleNote();
  if (!items.length) return h + emptyCatalog();
  const feat = items.filter(p => p.featured).slice(0, HOME_N), latest = items.slice().sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1)).slice(0, HOME_N), list = feat.length ? feat : latest;
  return h + `<div class="sx-sec"><h3>${feat.length ? "Produk Unggulan" : "Produk Terbaru"}</h3><button type="button" data-act="all">Lihat Semua ${ic("chev", 'style="width:16px;height:16px"')}</button></div><div class="sx-rowx">${list.map(card).join("")}</div>`;
}

/* ----- Marketplace ----- */
function filtered() {
  let l = S.items || []; const base = l;
  if (S.cat !== "all") l = l.filter(p => p.category === S.cat);
  const q = norm(S.q).trim(); if (q) l = l.filter(p => norm(p.name + " " + p.summary).includes(q));
  const idx = new Map(base.map((p, i) => [p.id, i])), cmpP = (a, b, d) => { const x = a.priceIdr, y = b.priceIdr; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return d * (x - y); };
  l = l.slice();
  if (S.sort === "feat") l.sort((a, b) => (b.featured - a.featured) || (idx.get(a.id) - idx.get(b.id)));
  else if (S.sort === "new") l.sort((a, b) => (b.updatedAt - a.updatedAt) || (idx.get(a.id) - idx.get(b.id)));
  else if (S.sort === "pasc") l.sort((a, b) => cmpP(a, b, 1) || (idx.get(a.id) - idx.get(b.id)));
  else if (S.sort === "pdesc") l.sort((a, b) => cmpP(a, b, -1) || (idx.get(a.id) - idx.get(b.id)));
  else l.sort((a, b) => a.name.localeCompare(b.name, "id") || (idx.get(a.id) - idx.get(b.id)));
  return l;
}
function resHtml() {
  const items = S.items;
  if (S.err && !items) return errState(S.err, "retry");
  if (!items) return skeleton(4);
  if (!items.length) return emptyCatalog();
  const l = filtered(), n = l.length, vis = l.slice(0, S.shown);
  if (!n) return `<div class="sx-state">${ic("search")}<b>Tidak ada produk yang cocok</b><p>Coba kata kunci lain atau ubah kategori.</p><button class="sx-btn sx-line sx-sm" type="button" data-act="reset">Reset filter</button></div>`;
  return `<div class="sx-grid">${vis.map(card).join("")}</div>${n > S.shown ? `<div class="sx-more"><button class="sx-btn sx-line" type="button" data-act="more">Muat lebih banyak (${n - S.shown})</button></div>` : ""}`;
}
const cntTxt = () => { if (!S.items) return ""; const n = filtered().length; return `${n} produk`; };
function marketBody() {
  if (closed()) return closedState();
  const seg = `<div class="sx-seg" role="tablist" aria-label="Jenis"><button type="button" role="tab" data-act="mtab" data-k="market" class="${S.mtab === "market" ? "on" : ""}" aria-selected="${S.mtab === "market"}">Marketplace</button><button type="button" role="tab" data-act="mtab" data-k="rewards" class="${S.mtab === "rewards" ? "on" : ""}" aria-selected="${S.mtab === "rewards"}">Rewards Store</button></div>`;
  if (S.mtab === "rewards") return previewNote() + seg + rewardsBody();
  const used = new Set((S.items || []).map(p => p.category)), cats = ((S.cfg && S.cfg.cats) || []).filter(c => used.has(c.k));
  const chips = cats.length ? `<div class="sx-chips" role="group" aria-label="Kategori"><button type="button" data-act="cat" data-k="all" class="${S.cat === "all" ? "on" : ""}" aria-pressed="${S.cat === "all"}">Semua</button>${cats.map(c => `<button type="button" data-act="cat" data-k="${esc(c.k)}" class="${S.cat === c.k ? "on" : ""}" aria-pressed="${S.cat === c.k}">${esc(c.l)}</button>`).join("")}</div>` : "";
  return previewNote() + seg + `<div class="sx-sb"><input id="sx-q" type="search" value="${esc(S.q)}" maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Cari produk" aria-label="Cari produk">${ic("search")}<button class="sx-x" type="button" data-act="clearq" aria-label="Hapus pencarian"${S.q ? "" : " hidden"}>${ic("x", 'style="width:18px;height:18px"')}</button></div>`
    + chips + `<div class="sx-tool"><span class="sx-cnt" id="sx-cnt" aria-live="polite">${cntTxt()}</span><select id="sx-sort" aria-label="Urutkan">${SORTS.map(([k, l]) => `<option value="${k}"${S.sort === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>`
    + staleNote() + `<div id="sx-res">${resHtml()}</div>`;
}

/* ----- Rewards (BACA SAJA; penukaran tetap di sistem poin lama) ----- */
function rewardsBody() {
  const r = S.rw; let h = "";
  if (r.err && !r.data) return h + errState(r.err, "rw-retry");
  if (!r.data) return h + '<div class="sx-skel s" style="margin-top:14px;min-height:92px"></div>' + skeleton(2);
  const w = r.data.wallet || { available: 0, held: 0 }, items = r.data.items || [];
  h += `<div class="sx-wal"><div class="sx-coin" aria-hidden="true">MP</div><div><small>Saldo MSFX Points</small><b>${num(w.available)}</b><span>Tertahan: ${num(w.held)} poin</span></div></div>`;
  h += `<div class="sx-cta" style="flex-direction:row"><button class="sx-btn sx-gold sx-sm" type="button" data-act="rw-redeem" style="flex:1">Tukar Poin</button><button class="sx-btn sx-ghost sx-sm" type="button" data-act="rw-hist" style="flex:1">Riwayat Poin</button></div>`;
  h += '<p class="sx-note">Penukaran poin diproses di halaman MSFX Store yang sudah ada (tidak ada perubahan pada sistem poin).</p>';
  if (r.err) h += `<div class="sx-note warn" role="status">Gagal memperbarui: ${esc(r.err.msg)}</div>`;
  if (!items.length) return h + `<div class="sx-state">${ic("rewards")}<b>Belum ada hadiah poin aktif</b><p>Hadiah akan tampil di sini setelah admin mengaktifkannya.</p></div>`;
  return h + `<div class="sx-sec"><h3>Hadiah Poin</h3></div><div class="sx-grid">${items.map(p => `<article class="sx-card"><div class="sx-img">${pic(p.image, "rewards", "")}${p.soldOut ? '<span class="sx-sold">HABIS</span>' : ""}</div><div class="sx-ct"><div class="sx-nm">${esc(p.name)}</div>${p.desc ? `<div class="sx-sub">${esc(p.desc)}</div>` : ""}</div><div class="sx-pr"><span class="sx-pts">${num(p.points)} poin</span></div><div style="padding:0 12px 12px"><button class="sx-btn sx-line sx-sm sx-rw" type="button" data-act="rw-redeem"${p.soldOut ? ' disabled aria-disabled="true"' : ""}>${p.soldOut ? "Habis" : "Tukar"}</button></div></article>`).join("")}</div>`;
}

/* ----- Detail ----- */
const selVar = (p, vid) => (p.variants || []).find(v => v.id === vid) || null;
function buyBlock(d, p) {
  const it = d.item;
  if (!it) return d.err ? "" : '<div class="sx-skel s" style="margin-top:14px;min-height:96px"></div>';
  const vs = it.variants || [], sel = it.hasVariants ? selVar(it, d.vid) : null;
  let h = "";
  if (it.hasVariants) {
    h += `<div class="sx-vs"><div class="sx-vh"><b id="sx-vlbl">Pilih varian</b>${sel ? `<span>${esc(sel.label)}</span>` : '<span class="req">wajib dipilih</span>'}</div><div class="sx-vars" role="radiogroup" aria-labelledby="sx-vlbl">${vs.map(v => `<button type="button" role="radio" aria-checked="${v.id === d.vid}" data-act="d-var" data-v="${esc(v.id)}" class="sx-vo${v.id === d.vid ? " on" : ""}${v.buy ? "" : " off"}"${v.buy ? "" : ' aria-disabled="true"'}><span>${esc(v.label)}</span><small>${v.soldOut ? "Habis" : Number.isInteger(v.priceIdr) ? esc(idr(v.priceIdr)) : "Harga segera diumumkan"}</small></button>`).join("")}</div></div>`;
  }
  const max = Math.max(1, it.maxQty || 1), q = Math.min(Math.max(1, d.qty || 1), max);
  if (it.purchasable && max > 1) h += `<div class="sx-qrow"><span>Jumlah</span><div class="sx-qty" role="group" aria-label="Jumlah"><button type="button" data-act="d-dec" aria-label="Kurangi jumlah"${q <= 1 ? " disabled" : ""}>${ic("minus")}</button><output aria-live="polite">${q}</output><button type="button" data-act="d-inc" aria-label="Tambah jumlah"${q >= max ? " disabled" : ""}>${ic("plus")}</button></div><small>maks ${max} per pesanan</small></div>`;
  const can = it.purchasable;
  h += `<div class="sx-cta"><button class="sx-btn sx-line sx-blk" type="button" data-act="d-add"${can ? "" : ' disabled aria-disabled="true"'}>${ic("cart")}Tambah ke Keranjang</button><button class="sx-btn sx-gold sx-blk" type="button" data-act="d-buy"${can ? "" : ' disabled aria-disabled="true"'}>Beli Sekarang</button></div>`;
  if (!can) h += `<p class="sx-note" role="status">${it.soldOut ? "<b>Produk habis.</b> Belum bisa dipesan." : "<b>Harga belum ditetapkan.</b> Produk belum bisa dipesan."}</p>`;
  else h += `<p class="sx-note">Harga dan stok dicek ulang oleh server saat pesanan dibuat. Pembayaran <b>belum</b> dilakukan di tahap ini: pesanan berstatus <b>Menunggu Pembayaran</b> dan diverifikasi admin secara manual.${it.ship ? " Barang fisik: alamat diminta saat checkout; ongkos kirim belum dikonfigurasi." : ""}</p>`;
  return h;
}
function detailBody() {
  if (closed()) return closedState();
  const d = S.detail, p = d.item || d.base;
  if (d.err && !p) return errState(d.err, d.err.code === "not_found" ? "" : "detail-retry") + `<div class="sx-cta"><button class="sx-btn sx-ghost sx-blk" type="button" data-act="back">Kembali</button></div>`;
  if (!p) return skeleton(1);
  const imgs = (p.images || []).filter(imgOk), gi = Math.min(d.gi || 0, Math.max(0, imgs.length - 1));
  const gal = `<div class="sx-gal">${imgs.length ? pic(imgs[gi], p.category, p.name) : ph(p.category)}${p.badge ? `<span class="sx-bdg">${esc(p.badge)}</span>` : ""}</div>${imgs.length > 1 ? `<div class="sx-th">${imgs.map((u, i) => `<button type="button" data-act="thumb" data-i="${i}" class="${i === gi ? "on" : ""}" aria-label="Gambar ${i + 1}">${pic(u, p.category, "")}</button>`).join("")}</div>` : ""}`;
  const sel = d.item && d.item.hasVariants ? selVar(d.item, d.vid) : null, shown = sel ? sel.priceIdr : p.priceIdr, idrS = idr(shown), from = !sel && p.priceFrom;
  const feats = d.item && d.item.features && d.item.features.length ? `<div class="sx-blk2"><h3>Fitur</h3><ul class="sx-feat">${d.item.features.map(f => `<li>${ic("check")}<span>${esc(f)}</span></li>`).join("")}</ul></div>` : "";
  const specs = d.item && d.item.specs && d.item.specs.length ? `<div class="sx-blk2"><h3>Spesifikasi</h3><dl class="sx-spec">${d.item.specs.map(x => `<div><dt>${esc(x.k)}</dt><dd>${esc(x.v)}</dd></div>`).join("")}</dl></div>` : "";
  const info = `<div class="sx-info"><h2>${esc(p.name)}</h2><div class="sx-tags"><span class="sx-tag">${esc(catL(p.category))}</span><span class="sx-tag">${esc(fulL(p.fulfillment))}</span>${p.soldOut ? '<span class="sx-tag dn">Habis</span>' : ""}</div>
    <div class="${idrS ? "sx-big" : "sx-big nop"}">${idrS ? (from ? '<small class="sx-fr">mulai </small>' : "") + esc(idrS) : "Harga segera diumumkan"}</div>${p.summary ? `<p class="sx-sum">${esc(p.summary)}</p>` : ""}
    ${d.item ? (d.item.desc ? `<div class="sx-desc">${esc(d.item.desc)}</div>` : "") : d.err ? `<div class="sx-note warn" role="status">Deskripsi lengkap gagal dimuat: ${esc(d.err.msg)} <button class="sx-btn sx-ghost sx-sm" type="button" data-act="detail-retry" style="margin-top:8px">Coba lagi</button></div>` : '<div class="sx-skel s" style="margin-top:14px;min-height:96px"></div>'}
    ${feats}${specs}${buyBlock(d, p)}</div>`;
  return `<div class="sx-dt">${gal}${info}</div>`;
}

/* ----- bodyHtml / paint ----- */
function bodyHtml(t) {
  if (t.v === "home") return homeBody();
  if (t.v === "market") return marketBody();
  if (t.v === "detail") return detailBody();
  if (t.v === "cart") return CT.cartBody();
  if (t.v === "checkout") return CT.checkoutBody();
  if (t.v === "orders") return OR.listBody();
  if (t.v === "order") return OR.orderBody();
  if (!isAdm()) return `<div class="sx-state err" role="alert">${ic("lock")}<b>Khusus admin</b><p>Anda tidak memiliki akses ke halaman ini.</p></div>`;
  if (t.v === "admin") return AD.listBody();
  if (t.v === "edit") return AD.formBody();
  if (t.v === "adorders") return OR.adListBody();
  if (t.v === "adorder") return OR.adOrderBody();
  if (t.v === "paycfg") return SU.payBody();
  if (t.v === "shipcfg") return SU.shipBody();
  return "";
}
const keyOf = t => t.v + (t.id ? ":" + t.id : "");
function paint(force) {
  if (!S.root) return;
  const t = top(); if (!force && (t.v === "edit" || t.v === "checkout" || t.v === "paycfg" || t.v === "shipcfg")) return;   // pembaruan latar belakang tidak boleh menimpa isian formulir
  if (!force && t.v === "order" && PY && PY.picking()) return;   // pemilih berkas bukti transfer sedang terbuka (iOS): jangan ganti <input type=file>
  const sc = $("#sx-sc"), keep = sc ? sc.scrollTop : 0, hq = $("#sx-q"), focused = hq && document.activeElement === hq, sel = focused ? [hq.selectionStart, hq.selectionEnd] : null;
  $("#sx-hd").innerHTML = header(t); $("#sx-bd").innerHTML = bodyHtml(t);
  if (sc) sc.scrollTop = force === "restore" ? (S.scr[keyOf(t)] || 0) : force === "keep" ? keep : force ? 0 : keep;
  if (focused) { const q = $("#sx-q"); if (q) { try { q.focus({ preventScroll: true }); q.setSelectionRange(sel[0], sel[1]); } catch {} } }
  if (AD) AD.afterPaint();
  if (CT) CT.afterPaint();
  if (PY) PY.afterPaint();
  hydrate(S.root);
}
function paintRes() { const r = $("#sx-res"); if (!r) return; r.innerHTML = resHtml(); hydrate(r); const c = $("#sx-cnt"); if (c) c.textContent = cntTxt(); const x = S.root.querySelector(".sx-x"); if (x) x.hidden = !S.q; }

/* ================= navigasi ================= */
function nav(v, extra) {
  const sc = $("#sx-sc"); if (sc) S.scr[keyOf(top())] = sc.scrollTop;
  const was = S.stack.length > 1; S.stack.push(Object.assign({ v }, extra)); if (!was) { try { X().push && X().push(); } catch {} }
  paint(true); focusSc();
}
// Ganti tumpukan teratas (keranjang/checkout) dengan layar baru TANPA menambah entri riwayat aplikasi (entri riwayat sudah ada dari navigasi sebelumnya).
function replaceTop(v, extra) {
  const sc = $("#sx-sc"); if (sc) S.scr[keyOf(top())] = sc.scrollTop;
  let popped = 0; while (S.stack.length > 1 && (top().v === "checkout" || top().v === "cart")) { S.stack.pop(); popped++; }
  if (!popped) return nav(v, extra);
  S.stack.push(Object.assign({ v }, extra)); paint(true); focusSc();
}
function go(v) {
  if (v === "orders") { if (top().v === "orders") { OR.loadList(true); return; } OR.openList(); }
}
const focusSc = () => { const sc = $("#sx-sc"); if (sc) { try { sc.focus({ preventScroll: true }); } catch {} } };
function back() {
  if (S.stack.length < 2) return;
  if (S.adm && S.adm.busy && top().v === "edit") { toast("Sedang menyimpan…"); return; }
  if (top().v === "edit" && S.adm && AD) AD.discard();
  S.stack.pop(); paint("restore"); focusSc();
  if (top().v === "market" && S.mtab === "rewards") loadRewards(false);
}
const backUi = () => { try { if (X().back) return X().back(); } catch {} back(); };   // lewat riwayat aplikasi (tombol Back perangkat konsisten); jatuh ke back() bila jembatan tak ada

/* ================= data ================= */
function refresh(force) {
  if (S.loading) return S.loading;
  const g = S.gen, body = S.items && S.rev >= 0 && !force ? { rev: S.rev } : {};
  if (!S.items) { S.err = null; paint(); }
  S.loading = call("catalog", body).then(r => {
    if (g !== S.gen) return;
    S.cfg = { open: r.open, admin: !!r.admin, preview: !!r.preview, cats: Array.isArray(r.cats) ? r.cats : [], fulfillments: r.fulfillments, limits: S.cfg && S.cfg.limits, upload: S.cfg && S.cfg.upload, me: r.me };
    if (!r.notModified) S.items = Array.isArray(r.items) ? r.items : [];
    S.rev = Number.isInteger(r.rev) ? r.rev : 0; S.err = null; S.at = Date.now(); cacheSet(S.uid, { rev: S.rev, items: S.items, cats: S.cfg.cats, at: S.at });
    if (S.cfg.admin && !S.cfg.limits) loadCfg();
  }).catch(e => {
    if (g !== S.gen) return;
    S.err = { code: e.code, msg: e.message, stage: e.stage };
    if (e.code === "disabled") { S.items = null; S.rev = -1; cacheClear(); }
  }).then(() => { if (g === S.gen) { S.loading = null; paint(); } });
  return S.loading;
}
async function loadCfg() {   // batas & jenis pemenuhan untuk formulir admin (hanya dikirim server ke admin)
  const g = S.gen; try { const r = await call("config", {}); if (g !== S.gen) return; S.cfg = Object.assign({}, S.cfg, { limits: r.limits, upload: !!(r.upload && r.upload.ready), fulfillments: r.fulfillments || (S.cfg && S.cfg.fulfillments) }); } catch {}
}
async function loadRewards(force) {
  const r = S.rw; if (r.loading) return; if (!force && r.data && Date.now() - r.at < STALE) return;
  r.loading = true; r.err = null; const g = S.gen; if (!r.data) paintIf("market");
  try { const x = await call("rewards", {}); if (g !== S.gen) return; r.data = { wallet: x.wallet, items: x.items }; r.at = Date.now(); }
  catch (e) { if (g !== S.gen) return; r.err = { code: e.code, msg: e.message, stage: e.stage }; if (e.code === "disabled") S.err = r.err; }
  finally { if (g === S.gen) { r.loading = false; paintIf("market"); } }
}
function paintIf(v) { if (top().v === v) paint(); }
function openItem(id) {
  const base = (S.items || []).find(p => p.id === id) || null; S.detail = { id, base, item: null, loading: true, err: null, gi: 0, vid: null, qty: 1 }; nav("detail", { id }); loadDetail();
}
async function loadDetail() {
  const d = S.detail, id = d.id, g = S.gen; d.loading = true; d.err = null;
  try { const r = await call("item", { id }); if (g !== S.gen || S.detail.id !== id) return; d.item = r.item; const bv = (r.item.variants || []).filter(v => v.buy); if (r.item.hasVariants && bv.length === 1) d.vid = bv[0].id; d.qty = 1; }
  catch (e) { if (g !== S.gen || S.detail.id !== id) return; d.err = { code: e.code, msg: e.message, stage: e.stage }; if (e.code === "disabled") S.err = d.err; }
  finally { if (g === S.gen && S.detail.id === id) { d.loading = false; paintIf("detail"); } }
}

/* ================= dialog & toast ================= */
function toast(m) { const t = $("#sx-tt"); if (!t) return; t.textContent = m; t.hidden = false; clearTimeout(S.tt); S.tt = setTimeout(() => { t.hidden = true; }, 2800); }
function confirmBox(o) {
  return new Promise(res => {
    if (S.ov) { S.ov.done(false); }
    const ov = document.createElement("div"); ov.className = "sx-ov"; ov.setAttribute("role", "alertdialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-labelledby", "sx-dt");
    const ask = o.ask ? `<div class="sx-fl" style="margin-top:12px"><label for="sx-ask">${esc(o.ask.label)}</label><textarea id="sx-ask" rows="2" maxlength="${+o.ask.max || 200}"></textarea></div>` : "";
    ov.innerHTML = `<div class="sx-dlg"><h3 id="sx-dt">${esc(o.title)}</h3><p style="white-space:pre-line">${esc(o.text)}</p>${ask}<div class="sx-acts"><button class="sx-btn sx-ghost" type="button" data-d="0">Batal</button><button class="sx-btn ${o.danger ? "sx-dng" : "sx-gold"}" type="button" data-d="1">${esc(o.ok)}</button></div></div>`;
    const done = v => { if (!S.ov) return; S.ov = null; if (o.ask) { const a = ov.querySelector("#sx-ask"); v = v ? (a ? a.value : "") : null; } ov.remove(); res(v); };   // dengan kolom isian: ya -> teks, batal -> null
    ov.addEventListener("click", e => { const b = e.target.closest("[data-d]"); if (b) done(b.dataset.d === "1"); else if (e.target === ov) done(false); });
    S.root.appendChild(ov); S.ov = { ov, done };
    try { ov.querySelector("[data-d='0']").focus({ preventScroll: true }); } catch {}
  });
}

/* ================= peristiwa ================= */
function onClick(e) {
  const t = e.target.closest("[data-act]"); if (!t || !S.root.contains(t) || S.ov) return;
  const a = t.dataset.act;
  if (a === "gosearch") return gosearch();
  if (a === "cart" && (top().v === "cart" || top().v === "checkout")) return;
  if (AD.act(a, t) || OR.act(a, t) || CT.act(a, t) || PY.act(a, t) || PA.act(a, t) || SU.act(a, t)) return;
  switch (a) {
    case "addq": return addQuick(t.dataset.id);
    case "d-var": { const v = S.detail.item && selVar(S.detail.item, t.dataset.v); if (!v) return; if (!v.buy) return toast(v.soldOut ? "Varian ini habis." : "Harga varian ini belum ditetapkan."); S.detail.vid = v.id; return paint("keep"); }
    case "d-dec": S.detail.qty = Math.max(1, (S.detail.qty || 1) - 1); return paint("keep");
    case "d-inc": { const max = (S.detail.item && S.detail.item.maxQty) || 1; if ((S.detail.qty || 1) >= max) return toast(`Maksimal ${max} per pesanan.`); S.detail.qty = (S.detail.qty || 1) + 1; return paint("keep"); }
    case "d-add": return addFromDetail(false);
    case "d-buy": return addFromDetail(true);
    case "bell": try { X().bell && X().bell(); } catch {} return;
    case "profile": try { X().profile && X().profile(); } catch {} return;
    case "back": return backUi();
    case "open": return openItem(t.dataset.id);
    case "all": S.cat = "all"; S.mtab = "market"; S.q = ""; S.shown = PAGE; return nav("market");
    case "short": S.q = ""; S.shown = PAGE; if (t.dataset.k === "rewards") { S.mtab = "rewards"; S.cat = "all"; nav("market"); loadRewards(true); } else { S.mtab = "market"; S.cat = t.dataset.k; nav("market"); } return;
    case "mtab": if (S.mtab !== t.dataset.k) { S.mtab = t.dataset.k; paint(); if (S.mtab === "rewards") loadRewards(true); } return;
    case "cat": S.cat = t.dataset.k; S.shown = PAGE; return paint();
    case "more": S.shown += PAGE; return paintRes();
    case "reset": S.q = ""; S.cat = "all"; S.shown = PAGE; return paint();
    case "clearq": { S.q = ""; const q = $("#sx-q"); if (q) { q.value = ""; try { q.focus(); } catch {} } S.shown = PAGE; return paintRes(); }
    case "thumb": S.detail.gi = +t.dataset.i || 0; return paint();
    case "retry": return refresh(true);
    case "detail-retry": return loadDetail().then(() => {});
    case "rw-retry": return loadRewards(true);
    case "rw-redeem": try { X().rewards && X().rewards("store"); } catch {} return;
    case "rw-hist": try { X().rewards && X().rewards("pts"); } catch {} return;
    case "admin": AD.load(false); return nav("admin");
  }
}
function addQuick(id) {
  const p = (S.items || []).find(x => x.id === id); if (!p) return;
  if (!p.purchasable) return toast(p.soldOut ? "Produk ini habis." : "Harga produk belum ditetapkan.");
  if (p.hasVariants) { toast("Pilih varian terlebih dahulu."); return openItem(p.id); }
  toast(CT.add(p, null, 1).msg);
}
function addFromDetail(buy) {
  const d = S.detail, it = d.item; if (!it) return toast("Detail produk belum selesai dimuat.");
  if (it.hasVariants && !d.vid) { toast("Pilih varian terlebih dahulu."); const v = S.root.querySelector(".sx-vars"); if (v) { try { v.scrollIntoView({ block: "center" }); } catch {} } return; }
  const r = CT.add(it, it.hasVariants ? d.vid : null, d.qty || 1); if (!r.ok) return toast(r.msg);
  if (buy) CT.buyNow(); else toast(r.msg);
}
function gosearch() { S.mtab = "market"; S.cat = "all"; S.shown = PAGE; nav("market"); const q = $("#sx-q"); if (q) { try { q.focus(); } catch {} } }
const onSearch = debounce(() => { S.shown = PAGE; paintRes(); }, 180);
function onInput(e) {
  if (e.target.id === "sx-q") { S.q = e.target.value; const x = S.root.querySelector(".sx-x"); if (x) x.hidden = !S.q; return onSearch(); }
  if (CT && CT.onInput(e)) return;
  if (PA && PA.onInput(e)) return;
  if (SU && SU.onInput(e)) return;
  AD.onInput(e);
}
function onChange(e) { if (e.target.id === "sx-sort") { S.sort = e.target.value; S.shown = PAGE; paintRes(); return; } if (PY && PY.onChange(e)) return; if (CT && CT.onChange(e)) return; if (SU && SU.onInput(e)) return; if (AD) AD.onChange(e); }
// Escape (desktop): dengarkan di document (fokus bisa di body setelah tampilan diganti). Hanya aktif saat tab Store terlihat dan tidak ada lapisan aplikasi lain di atasnya.
function onKey(e) {
  if (e.key !== "Escape" || e.defaultPrevented || !S.root) return;
  const app = document.getElementById("v-app"), open = id => { const x = document.getElementById(id); return !!x && !x.hidden; };
  if (!app || app.dataset.tab !== "store" || open("pm") || open("lb") || open("cmp") || open("evp") || open("rcp")) return;
  if (S.ov) { e.preventDefault(); return S.ov.done(false); }
  if (S.stack.length > 1) { e.preventDefault(); backUi(); }
}
function onImgErr(e) {
  const i = e.target; if (!i || i.tagName !== "IMG" || i.dataset.cat === undefined) return;
  const box = i.closest(".sx-ims > div"); if (box) box.classList.add("bad");
  i.outerHTML = ph(i.dataset.cat);
}
function updBadge() { if (CT) CT.updBadge(); let n = ""; try { n = X().notif ? String(X().notif() || "") : ""; } catch {} if (!S.root) return; S.root.querySelectorAll(".sx-bd:not(.sx-cb)").forEach(b => { b.textContent = n; b.hidden = !n; }); }

/* ================= siklus hidup ================= */
function fail(e) { if (e && e.code === "disabled") { S.err = { code: e.code, msg: e.message, stage: e.stage }; paint(true); } }
function orderDone(order, dup) { OR.openOrder(order.id, true, order, dup); }
function ctx() {
  return { S, call, toast, confirmBox, paint, paintIf, nav, back, top, errState, closed, closedHtml: closedState, fail, replaceTop, go, orderDone, py: () => PY, pa: () => PA, or: () => OR, stale: () => { S.at = 0; if (!S.root) return; const g = S.gen, go = () => { if (g === S.gen && S.root) refresh(false); }; if (S.loading) S.loading.then(go); else go(); }, busyUi: on => { const b = S.root && S.root.querySelector("#sxf-save"); if (b) b.disabled = on; } };
}
function mount(el, uid) {
  S.uid = uid; S.gen++; S.stack = [{ v: "home" }]; S.items = null; S.rev = -1; S.err = null; S.loading = null; S.cfg = null; S.at = 0; S.q = ""; S.cat = "all"; S.sort = "feat"; S.shown = PAGE; S.mtab = "market"; S.rw = { loading: false, err: null, data: null, at: 0 }; S.scr = {};
  el.textContent = "";
  const r = document.createElement("div"); r.className = "sx"; r.setAttribute("role", "region"); r.setAttribute("aria-label", "MSFX Store");
  r.innerHTML = '<div id="sx-hd"></div><div class="sx-sc" id="sx-sc" tabindex="-1"><div class="sx-pg" id="sx-bd"></div></div><div class="sx-toast" id="sx-tt" role="status" aria-live="polite" hidden></div>';
  el.appendChild(r); S.root = r;
  const cx = ctx(); AD = createAdmin(cx); CT = createCart(cx); PY = createPay(cx); PA = createPayAdm(cx); SU = createSetup(cx); OR = createOrders(cx);
  r.addEventListener("click", onClick); r.addEventListener("input", onInput); r.addEventListener("change", onChange); document.addEventListener("keydown", onKey); r.addEventListener("error", onImgErr, true);
  r.addEventListener("submit", e => { if (AD.onSubmit(e) || CT.onSubmit(e) || SU.onSubmit(e)) return; e.preventDefault(); });
  const ch = cacheGet(uid); if (ch) { S.items = ch.items; S.rev = ch.rev; S.cfg = { open: true, admin: roleHint(), preview: false, cats: ch.cats || [], fulfillments: undefined, limits: undefined }; }
  try { S.offNotif = X().onNotif ? X().onNotif(updBadge) : null; } catch { S.offNotif = null; }
  paint(true); refresh(false);
}
export function open(el) {
  const uid = (X().uid && X().uid()) || ""; if (!uid || !el) return;
  if (S.uid && S.uid !== uid) reset();
  if (!S.root || !el.contains(S.root)) { mount(el, uid); return; }
  updBadge(); if (CT) CT.reload();
  if (!S.loading && (Date.now() - S.at > STALE || S.err)) refresh(false);
  if (top().v === "market" && S.mtab === "rewards") loadRewards(false);
  if (top().v === "admin" && AD) AD.load(false);
}
export function reset() {
  S.gen++; clearTimeout(S.tt); if (S.ov) { try { S.ov.done(false); } catch {} }
  try { S.offNotif && S.offNotif(); } catch {} S.offNotif = null; document.removeEventListener("keydown", onKey);
  if (AD) AD.reset(); AD = null; if (CT) CT.reset(); CT = null; if (OR) OR.reset(); OR = null; if (PY) PY.reset(); PY = null; if (PA) PA.reset(); PA = null; if (SU) SU.reset(); SU = null; clearUrls();
  if (S.root && S.root.parentNode) S.root.parentNode.removeChild(S.root);
  S.root = null; S.uid = ""; S.stack = [{ v: "home" }]; S.items = null; S.rev = -1; S.err = null; S.loading = null; S.cfg = null; S.adm = null; cacheClear();
}
export const deep = () => !!S.root && S.stack.length > 1;
export { back };
