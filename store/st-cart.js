// MSFX STORE 2.0 (Stage 3–4) — keranjang + checkout (klien). Keranjang = daftar niat beli di perangkat (localStorage per akun); HARGA, STOK, VARIAN, dan TOTAL selalu dihitung ulang
// oleh server (aksi "cart" untuk kuotasi, "orderCreate" untuk pesanan). Angka di layar hanyalah tampilan jawaban server; yang dikirim ke server hanya {pid, vid, qty, seen}.
// Stage 4: ongkos kirim = opsi yang diisi admin (dipilih pembeli, dihitung ulang server); pesanan berstatus "Menunggu Pembayaran" lalu transfer manual BCA + verifikasi admin (st-pay.js). Tidak ada pembayaran di layar ini.
import { esc, idr, ic, pic, newKey, debounce } from "./st-util.js";

const LS = "msfx_st_cart_v1:", AT = "msfx_st_att_v1:", MAXL = 20, QMAX = 99;
const PID = /^[A-Za-z0-9_-]{1,40}$/, VID = /^v[0-9]{1,5}$/;
const ISS = { unavailable: () => "Produk ini sudah tidak tersedia.", variant_invalid: () => "Varian ini sudah tidak tersedia.", no_price: () => "Harga produk belum ditetapkan.", sold_out: () => "Stok habis.", qty_over_stock: l => `Stok tersisa ${l.avail}.`, qty_over_limit: l => `Maksimal ${l.avail} per pesanan.` };
const lk = (pid, vid) => pid + "|" + (vid || "");
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
const FIELDS = [["name", "Nama penerima", "text", "name"], ["phone", "Nomor telepon / WhatsApp", "tel", "tel"], ["address", "Alamat lengkap", "area", "street-address"], ["city", "Kota / Kabupaten", "text", "address-level2"], ["postal", "Kode pos (opsional)", "text", "postal-code"]];

export function createCart(ctx) {
  const { S } = ctx;
  const C = S.cart = { lines: [], q: null, qSig: "", qErr: null, loading: false, qn: 0, co: { f: { name: "", phone: "", address: "", city: "", postal: "" }, opt: "", note: "", err: "", errAct: "", fieldErr: {}, busy: false, notice: "" } };
  const cartKey = () => LS + S.uid;

  /* ---------- penyimpanan lokal (aman bila localStorage diblokir: tetap jalan di memori selama sesi) ---------- */
  function load() {
    let o = null; try { o = JSON.parse(localStorage.getItem(cartKey())); } catch {}
    const out = [], seen = new Set();
    for (const l of o && o.v === 1 && Array.isArray(o.lines) ? o.lines : []) {
      if (!l || typeof l.pid !== "string" || !PID.test(l.pid) || (l.vid != null && (typeof l.vid !== "string" || !VID.test(l.vid)))) continue;
      const qty = l.qty, k = lk(l.pid, l.vid); if (!Number.isInteger(qty) || qty < 1 || qty > QMAX || seen.has(k) || out.length >= MAXL) continue; seen.add(k);
      out.push({ pid: l.pid, vid: l.vid || null, qty, seen: Number.isInteger(l.seen) && l.seen >= 0 ? l.seen : null, nm: str(l.nm, 80), vl: str(l.vl, 40), im: str(l.im, 500), cat: str(l.cat, 20) });
    }
    C.lines = out;
  }
  function save() { try { localStorage.setItem(cartKey(), JSON.stringify({ v: 1, lines: C.lines })); } catch {} }
  const sig = () => JSON.stringify(C.lines.map(l => [l.pid, l.vid, l.qty]));
  const inSync = () => !!C.q && C.qSig === sig();
  const count = () => C.lines.reduce((a, l) => a + l.qty, 0);
  const qline = l => C.q && C.q.lines.find(x => x.pid === l.pid && (x.vid || null) === (l.vid || null));
  const repaint = () => { const v = ctx.top().v; if (v === "cart" || v === "checkout") ctx.paint("keep"); };
  const updBadge = () => { if (!S.root) return; const n = count(); S.root.querySelectorAll(".sx-cb").forEach(b => { b.textContent = n > 99 ? "99+" : String(n); b.hidden = !n; }); };

  /* ---------- operasi keranjang ---------- */
  // p = produk (daftar/detail). vid = id varian atau null. Mengembalikan {ok, msg}.
  function add(p, vid, qty) {
    if (!p || typeof p.id !== "string" || !PID.test(p.id)) return { ok: false, msg: "Produk tidak valid." };
    qty = Number.isInteger(qty) && qty >= 1 ? qty : 1;
    let unit = p.priceIdr, vl = "";
    if (p.hasVariants) {
      const v = (p.variants || []).find(x => x.id === vid); if (!v) return { ok: false, msg: "Pilih varian terlebih dahulu." };
      if (!v.buy) return { ok: false, msg: v.soldOut ? "Varian ini habis." : "Harga varian ini belum ditetapkan." };
      unit = v.priceIdr; vl = v.label;
    } else { vid = null; if (!p.purchasable) return { ok: false, msg: p.soldOut ? "Produk ini habis." : "Harga produk ini belum ditetapkan." }; }
    const max = Math.min(QMAX, Number.isInteger(p.maxQty) && p.maxQty >= 1 ? p.maxQty : 1), cur = C.lines.find(l => l.pid === p.id && (l.vid || null) === (vid || null));
    if (cur) { if (cur.qty >= max) return { ok: false, msg: `Maksimal ${max} per pesanan. Sudah ada di keranjang.` }; const n = Math.min(max, cur.qty + qty); cur.qty = n; cur.seen = Number.isInteger(unit) ? unit : cur.seen; }
    else {
      if (C.lines.length >= MAXL) return { ok: false, msg: `Keranjang penuh (maksimal ${MAXL} baris).` };
      C.lines.push({ pid: p.id, vid: vid || null, qty: Math.min(max, qty), seen: Number.isInteger(unit) ? unit : null, nm: str(p.name, 80), vl: str(vl, 40), im: str((p.images || [])[0], 500), cat: str(p.category, 20) });
    }
    save(); C.q = null; updBadge(); return { ok: true, msg: qty > 1 && !cur && qty > max ? `Ditambahkan (dibatasi ${max}).` : "Ditambahkan ke keranjang." };
  }
  const quoteSoon = debounce(() => { quote(true); }, 350);
  function setQty(i, n) {
    const l = C.lines[i]; if (!l) return; n = Math.max(1, Math.min(QMAX, n | 0));
    const ql = qline(l), lim = ql && Number.isInteger(ql.avail) ? ql.avail : QMAX;
    if (n > l.qty && n > lim) { ctx.toast(ql && ql.issues.includes("qty_over_stock") ? `Stok tersisa ${lim}.` : `Maksimal ${lim} per pesanan.`); return; }
    if (n === l.qty) return; l.qty = n; save(); updBadge(); C.qErr = null; C.loading = true; repaint(); quoteSoon();
  }
  function removeAt(i) { C.lines.splice(i, 1); save(); updBadge(); C.q = C.lines.length ? C.q : null; C.qSig = ""; if (C.lines.length) { C.loading = true; quoteSoon(); } else C.loading = false; repaint(); }
  async function clearAll() {
    if (!C.lines.length) return;
    if (!(await ctx.confirmBox({ title: "Kosongkan keranjang?", text: "Semua item di keranjang akan dihapus dari perangkat ini.", ok: "Kosongkan", danger: true }))) return;
    C.lines = []; C.q = null; C.qSig = ""; C.loading = false; save(); updBadge(); repaint(); ctx.toast("Keranjang dikosongkan.");
  }
  function dropBad() {
    const bad = new Set((C.q ? C.q.lines : []).filter(x => x.issues.some(c => c === "unavailable" || c === "variant_invalid")).map(x => lk(x.pid, x.vid)));
    C.lines = C.lines.filter(l => !bad.has(lk(l.pid, l.vid))); save(); updBadge(); C.q = C.lines.length ? C.q : null; C.qSig = ""; C.loading = !!C.lines.length; repaint(); if (C.lines.length) quote(true);
  }
  function adjust(i) { const l = C.lines[i], ql = l && qline(l); if (!ql || !Number.isInteger(ql.avail) || ql.avail < 1) return; l.qty = ql.avail; save(); updBadge(); C.loading = true; repaint(); quote(true); }

  /* ---------- kuotasi dari server ---------- */
  function applyQuote(q, forSig) {
    C.q = q; C.qSig = forSig; C.qErr = null;
    for (const x of q.lines) { const l = C.lines.find(y => y.pid === x.pid && (y.vid || null) === (x.vid || null)); if (l && x.name) { l.nm = str(x.name, 80); l.vl = str(x.variantLabel, 40); l.im = str(x.image, 500); l.cat = str(x.category, 20); } }
    save();
  }
  async function quote(force) {
    if (!C.lines.length) { C.q = null; C.qSig = ""; C.loading = false; repaint(); return; }
    if (!force && inSync()) return;
    const n = ++C.qn, g = S.gen, s = sig(); C.loading = true; C.qErr = null;
    try {
      const r = await ctx.call("cart", { lines: C.lines.map(l => ({ pid: l.pid, vid: l.vid, qty: l.qty, seen: l.seen })) });
      if (g !== S.gen || n !== C.qn) return; applyQuote(r, s);
    } catch (e) { if (g !== S.gen || n !== C.qn) return; C.qErr = { code: e.code, msg: e.message, stage: e.stage }; }
    finally { if (g === S.gen && n === C.qn) { C.loading = false; repaint(); } }
  }

  /* ---------- tampilan: keranjang ---------- */
  const emptyState = () => `<div class="sx-state">${ic("cart")}<b>Keranjang masih kosong</b><p>Tambahkan produk dari Marketplace. Harga dan stok diperiksa ulang oleh server saat checkout.</p><button class="sx-btn sx-gold sx-sm" type="button" data-act="all">Jelajahi Produk</button></div>`;
  function row(l, i, q) {
    const issues = q ? q.issues : [], bad = issues.length > 0, name = (q && q.name) || l.nm || "Produk";
    const lim = q && Number.isInteger(q.avail) ? q.avail : QMAX, vl = (q && q.variantLabel) || l.vl;
    let price = "";
    if (q && Number.isInteger(q.unitIdr)) price = `<span class="sx-price">${esc(idr(q.unitIdr))}</span>${q.priceChanged && Number.isInteger(l.seen) ? ` <span class="sx-chg" role="status">Harga berubah dari ${esc(idr(l.seen))}</span>` : ""}`;
    else if (!q && C.loading) price = '<span class="sx-price nop">Memeriksa harga…</span>';
    const note = issues.map(c => `<div class="sx-iss" role="alert">${ic("alert")}<span>${esc((ISS[c] || (() => "Item tidak bisa dibeli."))(q))}</span></div>`).join("");
    const fix = issues.some(c => c === "qty_over_stock" || c === "qty_over_limit") && q && q.avail >= 1 ? `<button class="sx-btn sx-line sx-sm" type="button" data-act="c-adjust" data-i="${i}">Sesuaikan jadi ${q.avail}</button>` : "";
    return `<div class="sx-ci${bad ? " bad" : ""}" data-i="${i}"><div class="sx-t">${pic(((q && q.image) || l.im), (q && q.category) || l.cat, "")}</div>
      <div class="sx-m"><b>${esc(name)}</b>${vl ? `<span class="sx-vl">${esc(vl)}</span>` : ""}<div>${price}</div>${note}${fix}
        <div class="sx-ln"><div class="sx-qty" role="group" aria-label="Jumlah ${esc(name)}"><button type="button" data-act="c-dec" data-i="${i}" aria-label="Kurangi jumlah"${l.qty <= 1 ? " disabled" : ""}>${ic("minus")}</button><output aria-live="polite">${l.qty}</output><button type="button" data-act="c-inc" data-i="${i}" aria-label="Tambah jumlah"${l.qty >= lim ? " disabled" : ""}>${ic("plus")}</button></div>
        <span class="sx-lt">${q && Number.isInteger(q.lineIdr) ? esc(idr(q.lineIdr)) : ""}</span></div></div>
      <button class="sx-rm" type="button" data-act="c-rm" data-i="${i}" aria-label="Hapus ${esc(name)} dari keranjang">${ic("trash")}</button></div>`;
  }
  const summary = () => {
    const q = C.q, ok = inSync();
    const sub = ok ? esc(idr(q.subtotalIdr)) : '<span class="sx-sk">menghitung…</span>', n = ok ? q.count : count();
    return `<div class="sx-sum2"><div><span>Ringkasan (${n} item, ${C.lines.length} baris)</span></div><div><span>Subtotal</span><b>${sub}</b></div>${ok && q.ship ? "<div><span>Ongkos kirim</span><em>dipilih saat checkout</em></div>" : ""}</div>`;
  };
  function cartBody() {
    if (ctx.closed()) return ctx.closedHtml();
    if (!C.lines.length) return emptyState();
    const q = C.q, ok = inSync(), hasBad = ok && q.blocking, dead = ok && q.lines.some(x => x.issues.some(c => c === "unavailable" || c === "variant_invalid"));
    let h = "";
    if (C.qErr && !q) h += ctx.errState(C.qErr, "c-retry");
    else if (C.qErr) h += `<div class="sx-note warn" role="alert">Gagal memperbarui harga: ${esc(C.qErr.msg)} <button class="sx-btn sx-ghost sx-sm" type="button" data-act="c-retry" style="margin-top:8px">Coba lagi</button></div>`;
    if (hasBad) h += '<div class="sx-note warn" role="alert"><b>Ada item bermasalah.</b> Perbaiki atau hapus item yang ditandai sebelum checkout.</div>';
    h += `<div class="sx-cl" aria-busy="${C.loading}">${C.lines.map((l, i) => row(l, i, qline(l))).join("")}</div>`;
    if (dead) h += '<button class="sx-btn sx-ghost sx-sm sx-blk" type="button" data-act="c-dropbad" style="margin-top:10px">Hapus item yang tidak tersedia</button>';
    h += summary();
    h += `<p class="sx-note">Harga, stok, ongkir, dan total dihitung ulang oleh server saat pesanan dibuat. Pembayaran <b>tidak</b> dilakukan di sini: setelah pesanan dibuat, Anda mendapat petunjuk transfer manual ke rekening BCA, dan pesanan lunas setelah <b>diverifikasi admin</b>.</p>`;
    h += `<div class="sx-cta"><button class="sx-btn sx-gold sx-blk" type="button" data-act="c-checkout"${ok && !hasBad && !C.loading ? "" : ' disabled aria-disabled="true"'}>Lanjut ke Checkout</button><button class="sx-btn sx-ghost sx-blk" type="button" data-act="c-clear">Kosongkan Keranjang</button></div>`;
    return h;
  }

  /* ---------- tampilan: checkout ---------- */
  const fl = (name, lbl, inner, hint) => `<div class="sx-fl"><label for="sxc-${name}">${lbl}</label>${inner}${hint ? `<small>${hint}</small>` : ""}<small class="sx-err" id="sxce-${name}" role="alert">${esc(C.co.fieldErr[name] || "")}</small></div>`;
  function shipForm() {
    const f = C.co.f;
    return `<div class="sx-sec" style="margin-top:20px"><h3 style="font-size:17px">Alamat Pengiriman</h3></div><div class="sx-fm" style="margin-top:6px">${FIELDS.map(([k, l, t, ac]) => fl(k, l,
      t === "area" ? `<textarea id="sxc-${k}" name="${k}" rows="3" maxlength="300" autocomplete="${ac}" aria-invalid="${C.co.fieldErr[k] ? "true" : "false"}">${esc(f[k])}</textarea>`
        : `<input id="sxc-${k}" name="${k}" type="${t === "tel" ? "tel" : "text"}" maxlength="${k === "phone" ? 20 : k === "postal" ? 5 : 60}" ${k === "postal" ? 'inputmode="numeric" pattern="[0-9]*"' : k === "phone" ? 'inputmode="tel"' : ""} autocomplete="${ac}" value="${esc(f[k])}" aria-invalid="${C.co.fieldErr[k] ? "true" : "false"}">`, k === "address" ? "Nama jalan, nomor, RT/RW, kelurahan, kecamatan." : "")).join("")}</div>`;
  }
  const optsOf = q => (q && Array.isArray(q.shipOptions)) ? q.shipOptions : [];
  const selOpt = q => optsOf(q).find(o => o.id === C.co.opt) || null;
  // Total = subtotal (server) + ongkir dari opsi terpilih (server). Belum memilih -> total belum final.
  function totals(q) { const fee = !q.ship ? 0 : (selOpt(q) ? selOpt(q).feeIdr : null); return { fee, total: fee === null ? null : q.subtotalIdr + fee }; }
  function sumHtml(q) {
    const t = totals(q);
    return `<div><span>Subtotal (${q.count} item)</span><b>${esc(idr(q.subtotalIdr))}</b></div><div><span>Ongkos kirim</span><em>${!q.ship ? "tidak ada" : t.fee === null ? "pilih metode pengiriman" : esc(idr(t.fee))}</em></div><div class="tot"><span>${t.total === null ? "Total (belum termasuk ongkir)" : "Total"}</span><b>${esc(idr(t.total === null ? q.subtotalIdr : t.total))}</b></div>`;
  }
  function shipOptBlock(q) {
    const o = optsOf(q); if (!q.ship || !o.length) return "";
    return `<div class="sx-sec" style="margin-top:20px"><h3 style="font-size:17px">Metode Pengiriman</h3></div><div class="sx-fl" role="radiogroup" aria-label="Metode pengiriman">${o.map(x => `<label class="sx-rd"><input type="radio" name="shipopt" id="sxc-so-${esc(x.id)}" value="${esc(x.id)}"${C.co.opt === x.id ? " checked" : ""}><span><b>${esc(x.label)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ""}</span><em>${esc(idr(x.feeIdr) || "")}</em></label>`).join("")}<small class="sx-err" id="sxce-opt" role="alert">${esc(C.co.fieldErr.opt || "")}</small></div>`;
  }
  function checkoutBody() {
    if (ctx.closed()) return ctx.closedHtml();
    const co = C.co, q = C.q, ok = inSync();
    if (!C.lines.length) return emptyState();
    if (!ok) return (C.qErr ? ctx.errState(C.qErr, "c-retry") : '<div class="sx-skel s" style="margin-top:14px;min-height:120px"></div><div class="sx-skel s" style="margin-top:10px"></div>');
    let h = "";
    if (co.notice) h += `<div class="sx-note warn" role="alert">${esc(co.notice)}</div>`;
    if (q.blocking) h += '<div class="sx-note warn" role="alert"><b>Ada item yang tidak bisa dibeli.</b> Kembali ke keranjang untuk memperbaikinya.</div><div class="sx-cta"><button class="sx-btn sx-gold sx-blk" type="button" data-act="c-tocart">Kembali ke Keranjang</button></div>';
    h += `<div class="sx-sec" style="margin-top:16px"><h3 style="font-size:17px">Ringkasan Pesanan</h3></div><div class="sx-cl">${q.lines.map(x => `<div class="sx-ci sm${x.issues.length ? " bad" : ""}"><div class="sx-t">${pic(x.image, x.category, "")}</div><div class="sx-m"><b>${esc(x.name || "Produk")}</b>${x.variantLabel ? `<span class="sx-vl">${esc(x.variantLabel)}</span>` : ""}<div class="sx-ln"><small>${x.qty} × ${Number.isInteger(x.unitIdr) ? esc(idr(x.unitIdr)) : "—"}</small><span class="sx-lt">${Number.isInteger(x.lineIdr) ? esc(idr(x.lineIdr)) : ""}</span></div>${x.issues.map(c => `<div class="sx-iss" role="alert">${ic("alert")}<span>${esc((ISS[c] || (() => "Tidak bisa dibeli."))(x))}</span></div>`).join("")}</div></div>`).join("")}</div>`;
    if (q.blocking) return h;
    if (co.opt && !selOpt(q)) co.opt = "";                                   // opsi yang dipilih sudah tidak ditawarkan server
    if (q.ship && !co.opt && optsOf(q).length === 1) co.opt = optsOf(q)[0].id;   // satu-satunya opsi: terpilih (tarifnya tetap ditampilkan jelas)
    const payOk = !!(q.pay && q.pay.ready), shipOk = !q.ship || q.shipReady !== false && optsOf(q).length > 0;
    if (!payOk) h += '<div class="sx-note warn" role="alert"><b>Pembayaran transfer belum diaktifkan admin.</b> Pesanan belum bisa dibuat sampai rekening pembayaran dikonfigurasi. Coba lagi nanti.</div>';
    if (q.ship && !shipOk) h += '<div class="sx-note warn" role="alert"><b>Ongkos kirim belum diatur admin.</b> Pesanan berisi barang fisik belum bisa dibuat. Produk digital/layanan tidak terpengaruh.</div>';
    h += `<form id="sxc" novalidate autocomplete="on">`;
    h += q.ship ? shipForm() + shipOptBlock(q) : '<p class="sx-note">Pesanan ini tidak berisi barang fisik, jadi tidak perlu alamat pengiriman.</p>';
    h += fl("note", "Catatan untuk penjual (opsional)", `<textarea id="sxc-note" name="note" rows="2" maxlength="200">${esc(co.note)}</textarea>`, "Maksimal 200 karakter. Jangan menulis kata sandi atau data kartu.");
    h += `<div class="sx-sum2" id="sxc-sum" style="margin-top:16px">${sumHtml(q)}</div>`;
    h += `<p class="sx-note"><b>Menekan tombol di bawah belum berarti Anda membayar.</b> Pesanan dibuat berstatus <b>Menunggu Pembayaran</b> dan stok ditahan selama <b>${(q.pay && q.pay.deadlineHours) || 24} jam</b>. Setelah itu Anda melihat nomor rekening BCA, jumlah transfer, dan cara mengunggah bukti. Pembayaran sah setelah <b>admin memverifikasi secara manual</b> (bukan otomatis). Pesanan yang tidak dibayar sampai batas waktu dibatalkan otomatis dan stok dikembalikan. Akses produk digital baru diberikan setelah pembayaran terverifikasi.</p>`;
    h += `<div class="sx-note warn" id="sxc-top" role="alert" ${co.err ? "" : "hidden"}>${esc(co.err)}${co.errAct === "orders" ? ' <button class="sx-btn sx-ghost sx-sm" type="button" data-act="c-toorders" style="margin-top:8px">Lihat Pesanan Saya</button>' : ""}</div>`;
    h += `<div class="sx-cta"><button class="sx-btn sx-gold sx-blk" type="submit" id="sxc-go" data-act="c-place"${co.busy || !payOk || !shipOk ? " disabled" : ""}>${co.busy ? "Membuat pesanan…" : "Buat Pesanan"}</button><button class="sx-btn sx-ghost sx-blk" type="button" data-act="back"${co.busy ? " disabled" : ""}>Kembali</button></div></form>`;
    return h;
  }

  /* ---------- buat pesanan ---------- */
  const el = id => S.root && S.root.querySelector("#" + id);
  function readForm() { const f = C.co.f; for (const [k] of FIELDS) { const e = el("sxc-" + k); if (e) f[k] = e.value; } const n = el("sxc-note"); if (n) C.co.note = n.value; }
  function showFieldErrs(errs, top, act) {
    C.co.fieldErr = errs; C.co.err = top || ""; C.co.errAct = act || "";
    S.root.querySelectorAll(".sx-err").forEach(e => { e.textContent = ""; }); S.root.querySelectorAll("#sxc [aria-invalid=true]").forEach(e => e.setAttribute("aria-invalid", "false"));
    let first = null;
    for (const k of Object.keys(errs)) { const e = el("sxce-" + k), i = el("sxc-" + k); if (e) e.textContent = errs[k]; if (i) { i.setAttribute("aria-invalid", "true"); if (!first) first = i; } }
    const t = el("sxc-top");
    if (act) { ctx.paint("keep"); const t2 = el("sxc-top"); if (t2) { try { t2.scrollIntoView({ block: "center" }); } catch {} } return; }   // tombol aksi ikut digambar ulang (isian terjaga: tersimpan di C.co)
    if (t) { t.textContent = top || ""; t.hidden = !top; }
    if (first) { try { first.focus(); } catch {} } else if (top && t) { try { t.scrollIntoView({ block: "center" }); } catch {} }
  }
  const attempt = s => { try { const o = JSON.parse(sessionStorage.getItem(AT + S.uid)); if (o && o.sig === s && typeof o.key === "string" && Date.now() - o.at < 30 * 60e3) return o.key; } catch {} const key = newKey(); try { sessionStorage.setItem(AT + S.uid, JSON.stringify({ sig: s, key, at: Date.now() })); } catch {} return key; };
  const dropAttempt = () => { try { sessionStorage.removeItem(AT + S.uid); } catch {} };
  function validateShip() {
    const f = C.co.f, e = {};
    if (f.name.trim().length < 2) e.name = "Nama penerima minimal 2 karakter.";
    if (!/^\+?[0-9][0-9 ()-]{6,18}[0-9]$/.test(f.phone.trim())) e.phone = "Nomor telepon tidak valid (angka, boleh diawali +).";
    if (f.address.trim().length < 10) e.address = "Alamat minimal 10 karakter.";
    if (f.city.trim().length < 2) e.city = "Kota/Kabupaten wajib diisi.";
    if (f.postal.trim() && !/^[0-9]{5}$/.test(f.postal.trim())) e.postal = "Kode pos harus 5 angka.";
    return e;
  }
  async function place() {
    const co = C.co; if (co.busy || !inSync() || C.q.blocking) return;
    readForm(); const q = C.q;
    if (!(q.pay && q.pay.ready)) { showFieldErrs({}, "Pembayaran transfer belum diaktifkan admin. Pesanan belum bisa dibuat."); return; }
    if (q.ship) { const errs = validateShip(), sel = selOpt(q); if (!sel) errs.opt = "Pilih metode pengiriman."; if (Object.keys(errs).length) { showFieldErrs(errs, "Periksa kolom yang ditandai."); return; } }
    const tt = totals(q);
    const body = { lines: C.lines.map(l => { const x = qline(l); return { pid: l.pid, vid: l.vid, qty: l.qty, seen: x && Number.isInteger(x.unitIdr) ? x.unitIdr : null }; }), expectTotal: tt.total, note: co.note.trim() };
    if (q.ship) { body.ship = { name: co.f.name.trim(), phone: co.f.phone.trim(), address: co.f.address.trim(), city: co.f.city.trim(), postal: co.f.postal.trim() }; body.shipOpt = co.opt; }
    body.key = attempt(JSON.stringify([body.lines.map(l => [l.pid, l.vid, l.qty]), body.expectTotal, body.ship || null, body.shipOpt || null, body.note]));
    co.busy = true; co.notice = ""; showFieldErrs({}, ""); const b = el("sxc-go"); if (b) { b.disabled = true; b.textContent = "Membuat pesanan…"; }
    const g = S.gen, s0 = sig();
    try {
      const r = await ctx.call("orderCreate", body);
      if (g !== S.gen) return;
      co.busy = false; dropAttempt(); C.lines = []; C.q = null; C.qSig = ""; C.loading = false; co.note = ""; save(); updBadge();
      ctx.orderDone(r.order, !!r.dup);
    } catch (e) {
      if (g !== S.gen) return; co.busy = false;
      if (e.quote && ["price_changed", "cart_invalid", "ship_invalid", "payment_not_ready", "ship_not_ready"].includes(e.code)) {
        applyQuote(e.quote, s0); dropAttempt();
        if (e.code === "price_changed") { const t2 = totals(C.q); co.notice = `Harga atau ongkir berubah. ${t2.total !== null ? "Total sekarang " + idr(t2.total) + "." : "Pilih metode pengiriman untuk melihat total."} Periksa kembali, lalu tekan Buat Pesanan.`; ctx.paint("keep"); return; }
        if (e.code === "ship_invalid") { co.opt = ""; co.notice = "Metode pengiriman yang Anda pilih sudah tidak tersedia. Pilih ulang."; ctx.paint("keep"); return; }
        if (e.code === "payment_not_ready" || e.code === "ship_not_ready") { co.notice = e.message; ctx.paint("keep"); return; }
        ctx.toast(e.message); if (ctx.top().v === "checkout") ctx.back(); else ctx.paint("keep"); return;
      }
      if (e.code === "disabled") { ctx.fail(e); return; }
      if (e.code === "too_many_pending") { dropAttempt(); showFieldErrs({}, e.message, "orders"); return; }
      if (e.field && /^(ship_|note)/.test(e.field)) { dropAttempt(); showFieldErrs({ [e.field.replace(/^ship_/, "")]: e.message }, "Periksa kolom yang ditandai."); resetBtn(); return; }
      if (e.code === "key_reused") dropAttempt();
      showFieldErrs({}, e.retry ? e.message + " Aman menekan Buat Pesanan lagi: permintaan yang sama tidak membuat pesanan ganda." : e.message); resetBtn();
    }
  }
  const resetBtn = () => { const b = el("sxc-go"); if (b) { b.disabled = false; b.textContent = "Buat Pesanan"; } };

  /* ---------- peristiwa ---------- */
  function openCart() { load(); updBadge(); ctx.nav("cart"); quote(true); }
  function openCheckout() {
    if (!inSync() || C.q.blocking || C.loading) { ctx.toast("Tunggu pemeriksaan harga selesai."); return; }
    for (const l of C.lines) { const x = qline(l); if (x && Number.isInteger(x.unitIdr)) l.seen = x.unitIdr; }   // harga terbaru sudah dilihat pengguna (layar checkout menampilkan total)
    save(); C.co.notice = ""; C.co.err = ""; C.co.fieldErr = {}; ctx.nav("checkout"); quote(true);
  }
  function buyNow() { C.co.notice = ""; C.co.err = ""; C.co.fieldErr = {}; ctx.nav("checkout"); quote(true); }   // "Beli Sekarang": item sudah masuk keranjang; checkout menampilkan SELURUH isi keranjang
  function act(a, t) {
    const i = +t.dataset.i;
    switch (a) {
      case "cart": openCart(); return true;
      case "c-inc": setQty(i, C.lines[i] ? C.lines[i].qty + 1 : 1); return true;
      case "c-dec": setQty(i, C.lines[i] ? C.lines[i].qty - 1 : 1); return true;
      case "c-rm": removeAt(i); return true;
      case "c-clear": clearAll(); return true;
      case "c-dropbad": dropBad(); return true;
      case "c-adjust": adjust(i); return true;
      case "c-retry": quote(true); return true;
      case "c-checkout": openCheckout(); return true;
      case "c-tocart": ctx.replaceTop("cart"); quote(true); return true;
      case "c-toorders": ctx.go("orders"); return true;
      case "c-place": return true;   // submit ditangani onSubmit
    }
    return false;
  }
  function onSubmit(e) { if (e.target && e.target.id === "sxc") { e.preventDefault(); place(); return true; } return false; }
  function onInput(e) {
    const id = e.target && e.target.id; if (!id || !id.startsWith("sxc-")) return false;
    const k = id.slice(4); if (k === "note") C.co.note = e.target.value; else if (k in C.co.f) C.co.f[k] = e.target.value;
    return true;
  }
  // Pilihan metode pengiriman: hanya ringkasan total yang diperbarui (tanpa menggambar ulang formulir -> fokus & isian tidak hilang).
  function onChange(e) {
    const t = e.target; if (!t || t.name !== "shipopt") return false;
    C.co.opt = t.value; if (C.co.fieldErr) C.co.fieldErr.opt = "";
    const q = C.q, sm = el("sxc-sum"), er = el("sxce-opt"); if (q && sm) sm.innerHTML = sumHtml(q); if (er) er.textContent = ""; return true;
  }
  function reload() { load(); updBadge(); }
  function reset() { quoteSoon.cancel(); C.lines = []; C.q = null; C.qSig = ""; C.qn++; C.co.opt = ""; updBadge(); }
  load(); updBadge();
  return { count, add, buyNow, quote, cartBody, checkoutBody, act, onSubmit, onInput, onChange, reload, reset, updBadge, openCart, inSync, lines: () => C.lines, afterPaint: updBadge };
}
