// MSFX STORE 2.0 (Stage 2–3) — editor katalog admin (varian, fitur, spesifikasi, batas jumlah, unggah gambar ke Firebase Storage). NYATA: semua baca/tulis lewat backend (adminList / adminSave / adminStatus di store.js).
// Otorisasi ada di SERVER (peran dibaca segar dari profiles/{uid}.role); layar ini hanya disembunyikan dari non-admin demi kenyamanan, bukan pengamanan.
// Tidak ada data contoh, harga bawaan, atau produk bawaan: yang tampil hanya yang tersimpan di Firestore lewat editor ini.
import { esc, idr, ic, pic, imgOk, newKey } from "./st-util.js";
import { hydrate, prepare, upload, remove, newFolder } from "./st-img.js";

const ST_LBL = { draft: "Draft", published: "Terbit", archived: "Arsip" };
// Cadangan bila daftar dari server belum sampai (mis. admin membuka editor sebelum katalog selesai dimuat). Server tetap menjadi penentu nilai yang sah.
const CAT_DEF = [{ k: "terminal", l: "Terminal" }, { k: "ea", l: "EA & Indicator" }, { k: "academy", l: "Academy" }, { k: "merch", l: "Merchandise" }, { k: "membership", l: "Membership" }, { k: "bundle", l: "Bundling" }];
const FUL_DEF = [{ k: "digital", l: "Produk digital" }, { k: "physical", l: "Barang fisik" }, { k: "service", l: "Layanan" }, { k: "membership", l: "Membership" }, { k: "mixed", l: "Campuran" }];

export function createAdmin(ctx) {
  const { S } = ctx;
  const A = () => S.adm;
  const fresh = () => ({ loading: false, err: null, items: null, rev: 0, max: 300, flt: "all", form: null, attempt: null, pend: null, busy: false, at: 0, formErr: "", fieldErr: {}, up: false, upMsg: "" });
  S.adm = fresh();

  const label = (list, k) => { const f = (list || []).find(x => x.k === k); return f ? f.l : k; };

  /* ---------- muat daftar (server: adminList; peran dicek ulang di sana) ---------- */
  async function load(force) {
    const a = A(); if (a.loading) return;
    if (!force && a.items && Date.now() - a.at < 20000) return;
    a.loading = true; a.err = null; const g = S.gen; if (S.stack[S.stack.length - 1].v === "admin") ctx.paint();
    try { const r = await ctx.call("adminList", {}); if (g !== S.gen) return; a.items = r.items || []; a.rev = r.rev || 0; a.max = r.max || 300; a.at = Date.now(); }
    catch (e) { if (g !== S.gen) return; a.err = { code: e.code, msg: e.message, stage: e.stage }; }
    finally { if (g === S.gen) { a.loading = false; ctx.paint(); } }
  }

  /* ---------- daftar ---------- */
  function listBody() {
    const a = A(), items = a.items || [], cnt = k => items.filter(x => x.status === k).length;
    let h = `<div class="sx-note"><b>Mode admin.</b> Perubahan disimpan ke server dan tercatat di audit. Produk <b>Terbit</b> tampil ke member dalam ±15 detik. ${S.cfg && S.cfg.preview ? '<br><b>Store belum dibuka untuk member</b> (STORE_V2 mati) — hanya admin yang melihat katalog ini.' : ""}</div>
      <div class="sx-cta" style="flex-direction:row;margin-top:12px"><button class="sx-btn sx-gold sx-sm" type="button" data-act="adm-new" style="flex:1">${ic("plus")}Produk Baru</button><button class="sx-btn sx-ghost sx-sm" type="button" data-act="adm-reload" aria-label="Muat ulang daftar">${ic("refresh")}</button></div>
      <button class="sx-btn sx-line sx-sm sx-blk" type="button" data-act="ad-orders" style="margin-top:10px">${ic("receipt")}Pesanan Masuk &amp; Verifikasi Pembayaran</button>
      <div class="sx-cta" style="flex-direction:row;margin-top:10px"><button class="sx-btn sx-ghost sx-sm" type="button" data-act="su-pay" style="flex:1">${ic("shield")}Rekening BCA</button><button class="sx-btn sx-ghost sx-sm" type="button" data-act="su-ship" style="flex:1">${ic("truck")}Ongkos Kirim</button></div>`;
    if (a.err && !a.items) return h + ctx.errState(a.err, "adm-reload");
    if (a.loading && !a.items) return h + '<div class="sx-skel s" style="margin-top:12px"></div><div class="sx-skel s" style="margin-top:10px"></div><div class="sx-skel s" style="margin-top:10px"></div>';
    if (a.err) h += `<div class="sx-note warn" role="alert">${esc(a.err.msg)}</div>`;
    h += `<div class="sx-chips sx-wrap" role="group" aria-label="Filter status">${[["all", "Semua", items.length], ["draft", "Draft", cnt("draft")], ["published", "Terbit", cnt("published")], ["archived", "Arsip", cnt("archived")]].map(([k, l, n]) => `<button type="button" data-act="adm-flt" data-v="${k}" class="${a.flt === k ? "on" : ""}" aria-pressed="${a.flt === k}">${l} (${n})</button>`).join("")}</div>
      <p class="sx-note" style="margin-top:8px">${items.length} / ${a.max} produk · revisi katalog ${a.rev}</p>`;
    const rows = items.filter(x => a.flt === "all" || x.status === a.flt);
    if (!items.length) return h + `<div class="sx-state">${ic("box")}<b>Katalog masih kosong</b><p>Belum ada produk. Tekan “Produk Baru” untuk membuat draf pertama. Tidak ada produk bawaan.</p></div>`;
    if (!rows.length) return h + `<div class="sx-state">${ic("box")}<b>Tidak ada produk berstatus ini</b></div>`;
    return h + rows.map(row).join("");
  }
  function row(p) {
    const vp = (p.variants || []).map(v => v.priceIdr).filter(Number.isInteger), price = (vp.length ? "mulai " + idr(Math.min(...vp)) : idr(p.priceIdr)) || "Harga segera diumumkan", acts = [`<button class="sx-btn sx-line sx-sm" type="button" data-act="adm-edit" data-id="${esc(p.id)}">Edit</button>`];
    if (p.status === "draft") acts.push(`<button class="sx-btn sx-gold sx-sm" type="button" data-act="adm-st" data-to="published" data-id="${esc(p.id)}">Terbitkan</button>`, `<button class="sx-btn sx-ghost sx-sm" type="button" data-act="adm-st" data-to="archived" data-id="${esc(p.id)}">Arsipkan</button>`);
    else if (p.status === "published") acts.push(`<button class="sx-btn sx-ghost sx-sm" type="button" data-act="adm-st" data-to="draft" data-id="${esc(p.id)}">Jadikan Draft</button>`, `<button class="sx-btn sx-ghost sx-sm" type="button" data-act="adm-st" data-to="archived" data-id="${esc(p.id)}">Arsipkan</button>`);
    else acts.push(`<button class="sx-btn sx-gold sx-sm" type="button" data-act="adm-st" data-to="draft" data-id="${esc(p.id)}">Pulihkan ke Draft</button>`);
    return `<div class="sx-adrow" data-id="${esc(p.id)}"><div class="sx-t">${pic(p.images && p.images[0], p.category, "")}</div><div class="sx-m"><b>${esc(p.name)}</b><span class="sx-st ${esc(p.status)}">${ST_LBL[p.status] || esc(p.status)}</span><small>${esc(label(S.cfg && S.cfg.cats, p.category))} · ${esc(price)}${(p.variants || []).length ? " · " + p.variants.length + " varian" : p.stock != null ? " · stok " + p.stock : ""} · v${p.v}</small><div class="sx-adact">${acts.join("")}</div></div></div>`;
  }

  /* ---------- formulir ---------- */
  const vrow = v => ({ id: v.id || "", label: v.label || "", price: v.priceIdr == null ? "" : String(v.priceIdr), stock: v.stock == null ? "" : String(v.stock) });
  const specLine = x => x.k + " | " + x.v;
  function openForm(id) {
    const a = A(); let p = null;
    if (id) { p = (a.items || []).find(x => x.id === id); if (!p) return ctx.toast("Produk tidak ditemukan. Muat ulang daftar."); }
    const d = p ? { name: p.name, category: p.category, fulfillment: p.fulfillment, priceIdr: p.priceIdr == null ? "" : String(p.priceIdr), summary: p.summary, desc: p.desc || "", images: (p.images || []).join("\n"), badge: p.badge, featured: p.featured, sortOrder: String(p.sortOrder || 0), stock: p.stock == null ? "" : String(p.stock),
        variants: (p.variants || []).map(vrow), maxQty: p.maxQty == null ? "" : String(p.maxQty), features: (p.features || []).join("\n"), specs: (p.specs || []).map(specLine).join("\n") }
      : { name: "", category: (S.cfg && S.cfg.cats && S.cfg.cats[0] && S.cfg.cats[0].k) || "terminal", fulfillment: "digital", priceIdr: "", summary: "", desc: "", images: "", badge: "", featured: false, sortOrder: "0", stock: "", variants: [], maxQty: "", features: "", specs: "" };
    a.form = p ? { id: p.id, v: p.v, status: p.status, d, folder: p.id, uploaded: [] } : { id: "", v: 0, status: "draft", d, folder: newFolder(), uploaded: [] };
    a.formErr = ""; a.fieldErr = {}; a.attempt = null; a.up = false; a.upMsg = ""; ctx.nav("edit");
  }
  const fld = (name, lbl, inner, hint, req) => `<div class="sx-fl"><label for="sxf-${name}">${lbl}${req ? ' <span class="req">*</span>' : ""}</label>${inner}${hint ? `<small>${hint}</small>` : ""}<small class="sx-err" id="sxe-${name}" role="alert"></small></div>`;
  const varRow = (v, i) => `<div class="sx-vr" data-i="${i}"><div class="sx-fl"><label for="sxf-vl-${i}">Label varian ${i + 1}</label><input id="sxf-vl-${i}" type="text" maxlength="40" value="${esc(v.label)}" placeholder="mis. Ukuran M / 1 bulan"></div>
    <div class="sx-two"><div class="sx-fl"><label for="sxf-vp-${i}">Harga (Rp)</label><input id="sxf-vp-${i}" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="10" value="${esc(v.price)}" placeholder="angka bulat"></div><div class="sx-fl"><label for="sxf-vs-${i}">Stok</label><input id="sxf-vs-${i}" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="7" value="${esc(v.stock)}" placeholder="tanpa batas"></div></div>
    <button class="sx-btn sx-ghost sx-sm" type="button" data-act="adm-vdel" data-i="${i}" aria-label="Hapus varian ${i + 1}">${ic("trash")}Hapus varian</button></div>`;
  function uploadBlock(lim) {
    const a = A(); if (!(S.cfg && S.cfg.upload)) return `<div class="sx-note" style="margin-top:8px">Unggah gambar <b>belum aktif</b>: butuh Firebase Storage aktif, Storage Rules usulan dipasang, dan variabel <code>STORE_UPLOAD=1</code>. Sementara itu pakai URL <code>https://</code> di atas.</div>`;
    return `<div class="sx-up"><input id="sxf-file" type="file" accept="image/jpeg,image/png,image/webp" hidden tabindex="-1" aria-hidden="true"><button class="sx-btn sx-line sx-sm" type="button" data-act="adm-up"${a.up ? " disabled" : ""}>${ic("upload")}${a.up ? "Memproses…" : "Unggah gambar"}</button><small id="sxf-upst" role="status" aria-live="polite">${esc(a.upMsg)}</small></div><small class="sx-hint">JPEG/PNG/WebP, maks 12 MB. Diubah ke JPEG ≤ 1,5 MB dan metadata dihapus. Disimpan di Firebase Storage (path acak); hanya rujukan yang tersimpan di produk.</small>`;
  }
  function formBody() {
    const a = A(), f = a.form, d = f.d, lim = (S.cfg && S.cfg.limits) || {}, cats = S.cfg && S.cfg.cats && S.cfg.cats.length ? S.cfg.cats : CAT_DEF, fulf = S.cfg && S.cfg.fulfillments && S.cfg.fulfillments.length ? S.cfg.fulfillments : FUL_DEF;
    const opt = (list, v) => list.map(o => `<option value="${esc(o.k)}"${o.k === v ? " selected" : ""}>${esc(o.l)}</option>`).join("");
    const hasV = d.variants.length > 0;
    return `<form class="sx-fm" id="sxf" novalidate autocomplete="off">
      ${f.id ? `<div class="sx-note">Mengubah produk · status saat ini: <b>${ST_LBL[f.status] || esc(f.status)}</b> · versi ${f.v}. Status diubah dari daftar.</div>` : '<div class="sx-note">Produk baru disimpan sebagai <b>Draft</b> (belum tampil ke member). Terbitkan dari daftar setelah siap.</div>'}
      <div class="sx-note warn" id="sxf-top" role="alert" ${a.formErr ? "" : "hidden"}>${esc(a.formErr)}</div>
      ${fld("name", "Nama produk", `<input id="sxf-name" name="name" type="text" maxlength="${lim.name || 80}" value="${esc(d.name)}" enterkeyhint="next">`, "", 1)}
      <div class="sx-two">${fld("category", "Kategori", `<select id="sxf-category" name="category">${opt(cats, d.category)}</select>`, "", 1)}${fld("fulfillment", "Jenis", `<select id="sxf-fulfillment" name="fulfillment">${opt(fulf, d.fulfillment)}</select>`, "", 1)}</div>
      ${fld("priceIdr", "Harga (Rupiah, angka bulat)", `<input id="sxf-priceIdr" name="priceIdr" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="10" value="${esc(d.priceIdr)}" placeholder="Kosong = Harga segera diumumkan"${hasV ? " disabled" : ""}>`, hasV ? "Harga diatur per varian (kolom ini dikosongkan)." : "Tulis angka tanpa titik/koma, mis. 150000. Tidak ada harga bawaan.")}
      ${fld("stock", "Stok (opsional)", `<input id="sxf-stock" name="stock" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="7" value="${esc(d.stock)}" placeholder="Kosong = tanpa batas"${hasV ? " disabled" : ""}>`, hasV ? "Stok diatur per varian." : "0 = tampil “Habis”. Stok berkurang otomatis saat pesanan dibuat dan kembali bila pesanan dibatalkan. Mengubah stok di sini menimpa angka itu.")}
      <div class="sx-fl"><span class="l">Varian (opsional)</span><small>Contoh: ukuran, lisensi, durasi. Bila ada varian, harga &amp; stok produk di atas dikosongkan. Hapus varian = pembeli yang membawanya di keranjang diberi tahu “varian tidak tersedia”.</small>
        <div id="sxf-vars">${d.variants.map(varRow).join("")}</div>
        <button class="sx-btn sx-line sx-sm" type="button" data-act="adm-vadd"${d.variants.length >= (lim.variants || 20) ? " disabled" : ""}>${ic("plus")}Tambah varian</button><small class="sx-err" id="sxe-variants" role="alert"></small></div>
      ${fld("maxQty", "Batas jumlah per pesanan", `<input id="sxf-maxQty" name="maxQty" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" value="${esc(d.maxQty)}" placeholder="Kosong = bawaan">`, `1–${lim.maxQty || 50}. Kosong = bawaan teknis (barang fisik/campuran 10, selain itu 1).`)}
      ${fld("summary", "Ringkasan (kartu)", `<input id="sxf-summary" name="summary" type="text" maxlength="${lim.summary || 160}" value="${esc(d.summary)}">`)}
      ${fld("desc", "Deskripsi (halaman detail)", `<textarea id="sxf-desc" name="desc" rows="5" maxlength="${lim.desc || 4000}">${esc(d.desc)}</textarea>`, "Teks biasa. Jangan menulis klaim hasil trading, rating, atau ulasan.")}
      ${fld("features", "Fitur (satu per baris)", `<textarea id="sxf-features" name="features" rows="3" maxlength="1500" placeholder="Satu fitur per baris">${esc(d.features)}</textarea>`, `Maksimal ${lim.features || 10} baris, 2–${lim.feat || 120} karakter. Tulis hanya fitur yang benar-benar ada.`)}
      ${fld("specs", "Spesifikasi (Label | Nilai)", `<textarea id="sxf-specs" name="specs" rows="3" maxlength="1500" placeholder="Platform | MT5">${esc(d.specs)}</textarea>`, `Satu baris per spesifikasi, dipisah tanda | . Maksimal ${lim.specs || 12} baris.`)}
      ${fld("images", "Gambar (satu rujukan/URL per baris)", `<textarea id="sxf-images" name="images" rows="3" maxlength="4000" placeholder="https://… atau /store/img/nama.jpg">${esc(d.images)}</textarea>`, `Maksimal ${lim.images || 8}. https://, /store/img/…, atau hasil unggah (storage:storeImages/…). Kosong = penampung “SEGERA HADIR”.`)}
      ${uploadBlock(lim)}
      <div class="sx-ims" id="sxf-pv" aria-live="polite"></div>
      <div class="sx-two">${fld("badge", "Lencana (opsional)", `<input id="sxf-badge" name="badge" type="text" maxlength="${lim.badge || 20}" value="${esc(d.badge)}">`)}${fld("sortOrder", "Urutan (kecil dulu)", `<input id="sxf-sortOrder" name="sortOrder" type="text" inputmode="text" maxlength="6" value="${esc(d.sortOrder)}">`)}</div>
      <label class="sx-chk"><input id="sxf-featured" name="featured" type="checkbox"${d.featured ? " checked" : ""}> <span>Tampilkan sebagai Produk Unggulan</span></label>
      <div class="sx-cta"><button class="sx-btn sx-gold sx-blk" type="submit" id="sxf-save" data-act="adm-save"${a.busy ? " disabled" : ""}>${a.busy ? "Menyimpan…" : f.id ? "Simpan Perubahan" : "Simpan sebagai Draft"}</button><button class="sx-btn sx-ghost sx-blk" type="button" data-act="back"${a.busy ? " disabled" : ""}>Batal</button></div>
    </form>`;
  }
  const el = id => S.root && S.root.querySelector("#" + id);
  function imgPreview() {
    const box = el("sxf-pv"), ta = el("sxf-images"); if (!box || !ta) return;
    const urls = ta.value.split("\n").map(s => s.trim()).filter(Boolean).slice(0, 12);
    box.innerHTML = urls.map(u => imgOk(u) ? `<div>${pic(u, "", "")}</div>` : `<div class="bad" title="URL tidak valid"></div>`).join(""); hydrate(box);
  }
  // Baca DOM -> f.d (teks mentah, tanpa validasi) supaya tambah/hapus varian tidak menghilangkan isian lain.
  function syncDom() {
    const f = A().form; if (!f) return; const g = n => { const e = el("sxf-" + n); return e ? e.value : null; }, d = f.d;
    for (const n of ["name", "category", "fulfillment", "priceIdr", "summary", "desc", "images", "badge", "sortOrder", "stock", "maxQty", "features", "specs"]) { const v = g(n); if (v !== null) d[n] = v; }
    const fe = el("sxf-featured"); if (fe) d.featured = fe.checked;
    d.variants = d.variants.map((v, i) => { const l = g("vl-" + i), p = g("vp-" + i), s2 = g("vs-" + i); return Object.assign({}, v, { label: l === null ? v.label : l, price: p === null ? v.price : p, stock: s2 === null ? v.stock : s2 }); });
  }
  // Baca form -> objek produk. Hanya parsing bentuk (angka). Aturan isi (panjang, kategori, URL) ditegakkan SERVER; galatnya ditampilkan per-field.
  function collect() {
    syncDom(); const d = A().form.d, errs = {}, p = {};
    p.name = d.name.trim(); p.category = d.category; p.fulfillment = d.fulfillment;
    const num = (v, re, msg, key) => { v = String(v).trim(); if (v === "") return null; if (re.test(v)) return Number(v); errs[key] = msg; return null; };
    p.priceIdr = num(d.priceIdr, /^\d{1,10}$/, "Hanya angka bulat tanpa titik/koma, mis. 150000.", "priceIdr");
    p.summary = d.summary.trim(); p.desc = d.desc;
    p.images = d.images.split("\n").map(s => s.trim()).filter(Boolean);
    p.badge = d.badge.trim();
    const so = d.sortOrder.trim(); if (so === "") p.sortOrder = 0; else if (/^-?\d{1,5}$/.test(so)) p.sortOrder = Number(so); else errs.sortOrder = "Angka bulat, mis. 0, 1, -1.";
    p.stock = num(d.stock, /^\d{1,7}$/, "Hanya angka bulat ≥ 0 atau kosong.", "stock");
    p.maxQty = num(d.maxQty, /^\d{1,2}$/, "Angka bulat 1–50 atau kosong.", "maxQty");
    p.featured = !!d.featured;
    p.features = d.features.split("\n").map(s => s.trim()).filter(Boolean);
    p.specs = []; for (const line of d.specs.split("\n").map(s => s.trim()).filter(Boolean)) { const k = line.indexOf("|"); if (k < 1 || !line.slice(k + 1).trim()) { errs.specs = "Setiap baris harus berbentuk “Label | Nilai”."; break; } p.specs.push({ k: line.slice(0, k).trim(), v: line.slice(k + 1).trim() }); }
    p.variants = [];
    d.variants.forEach((v, i) => {
      if (errs.variants) return; const lbl = v.label.trim(); if (!lbl) { errs.variants = `Varian ${i + 1}: label wajib diisi.`; return; }
      const pr = String(v.price).trim(), st = String(v.stock).trim(); let price = null, stock = null;
      if (pr !== "") { if (/^\d{1,10}$/.test(pr)) price = Number(pr); else { errs.variants = `Varian ${i + 1}: harga hanya angka bulat.`; return; } }
      if (st !== "") { if (/^\d{1,7}$/.test(st)) stock = Number(st); else { errs.variants = `Varian ${i + 1}: stok hanya angka bulat ≥ 0 atau kosong.`; return; } }
      const o = { label: lbl, priceIdr: price, stock }; if (v.id) o.id = v.id; p.variants.push(o);
    });
    if (p.variants.length) { p.priceIdr = null; p.stock = null; delete errs.priceIdr; delete errs.stock; d.priceIdr = ""; d.stock = ""; }   // dengan varian, harga & stok produk tidak dipakai (server menolak bila terisi)
    if (p.name.length < 2) errs.name = "Nama minimal 2 karakter.";
    return { p, errs };
  }
  function showErrs(errs, top) {
    S.root.querySelectorAll(".sx-err").forEach(e => { e.textContent = ""; }); S.root.querySelectorAll("#sxf [aria-invalid]").forEach(e => e.removeAttribute("aria-invalid"));
    let first = null;
    for (const k of Object.keys(errs)) { const e = el("sxe-" + k), i = el("sxf-" + k) || (k === "variants" ? el("sxf-vl-0") : null); if (e) e.textContent = errs[k]; if (i) { i.setAttribute("aria-invalid", "true"); if (!first) first = i; } }
    const t = el("sxf-top"); if (t) { t.textContent = top || ""; t.hidden = !top; }
    if (first) { try { first.focus({ preventScroll: false }); } catch {} } else if (top && t) { try { t.scrollIntoView({ block: "center" }); } catch {} }
  }
  const keepRefs = images => new Set(images.filter(u => typeof u === "string" && u.startsWith("storage:")));
  // Hapus berkas hasil unggah yang TIDAK dipakai (dibatalkan / dihapus dari daftar sebelum disimpan). Hanya berkas yang diunggah di sesi formulir ini; gambar produk tersimpan tidak pernah dihapus otomatis.
  function cleanupUploads(f, keep) { for (const ref of f.uploaded.splice(0)) if (!keep.has(ref)) remove(ref); }
  function discard() { const f = A().form; if (f) cleanupUploads(f, new Set()); A().form = null; }
  async function save() {
    const a = A(), f = a.form; if (!f || a.busy || a.up) return;
    const { p, errs } = collect(); if (Object.keys(errs).length) { showErrs(errs, "Periksa kolom yang ditandai."); return; }
    const sig = JSON.stringify([f.id, f.v, p]); if (!a.attempt || a.attempt.sig !== sig) a.attempt = { sig, key: newKey() };   // kunci sama hanya bila isi persis sama (pengulangan setelah gagal sementara)
    a.busy = true; showErrs({}, ""); const btn = el("sxf-save"); if (btn) { btn.disabled = true; btn.textContent = "Menyimpan…"; }
    const g = S.gen;
    try {
      const r = await ctx.call("adminSave", { key: a.attempt.key, id: f.id || undefined, expectV: f.id ? f.v : undefined, product: p });
      if (g !== S.gen) return;
      a.attempt = null; a.formErr = ""; a.busy = false; upsert(r.item); a.rev = r.rev; ctx.stale(); cleanupUploads(f, keepRefs(p.images));
      ctx.toast(f.id ? "Perubahan disimpan." : "Produk disimpan sebagai Draft."); if (ctx.top().v === "edit") { a.form = null; ctx.back(); }
    } catch (e) {
      if (g !== S.gen) return; a.busy = false;
      if (e.code === "conflict") { a.attempt = null; a.formErr = "Produk sudah diubah di tempat lain (termasuk stok yang berubah karena pesanan). Muat ulang daftar lalu ulangi perubahan Anda."; }
      else if (e.field) { a.attempt = null; a.formErr = ""; ctx.paint("keep"); showErrs({ [e.field === "_" ? "name" : e.field]: e.message }, e.field === "_" ? e.message : "Periksa kolom yang ditandai."); return; }
      else if (e.code === "catalog_full") { a.attempt = null; a.formErr = e.message; }
      else if (e.retry) a.formErr = e.message + " Anda aman menekan Simpan lagi (permintaan yang sama tidak membuat produk ganda).";
      else { a.attempt = null; a.formErr = e.message; }
      ctx.paint("keep"); const t = el("sxf-top"); if (t) { try { t.scrollIntoView({ block: "center" }); } catch {} }
    }
  }
  function upsert(it) { const a = A(); if (!it) return; const i = (a.items || []).findIndex(x => x.id === it.id); if (!a.items) a.items = []; if (i < 0) a.items.unshift(it); else a.items[i] = it; a.items.sort((x, y) => (x.sortOrder - y.sortOrder) || (y.updatedAt - x.updatedAt) || (x.id < y.id ? -1 : 1)); a.at = Date.now(); }

  /* ---------- unggah gambar ---------- */
  function setUp(msg, busy) { const a = A(); a.upMsg = msg || ""; a.up = !!busy; const st = el("sxf-upst"); if (st) st.textContent = a.upMsg; const b = S.root && S.root.querySelector('[data-act="adm-up"]'); if (b) { b.disabled = a.up; b.lastChild && (b.lastChild.nodeType === 3 ? (b.lastChild.nodeValue = a.up ? "Memproses…" : "Unggah gambar") : 0); } const sv = el("sxf-save"); if (sv && !a.busy) sv.disabled = a.up; }
  async function onFile(file) {
    const a = A(), f = a.form; if (!f || a.up) return; const lim = (S.cfg && S.cfg.limits) || {};
    syncDom(); const cur = f.d.images.split("\n").map(s => s.trim()).filter(Boolean);
    if (cur.length >= (lim.images || 8)) { setUp(`Maksimal ${lim.images || 8} gambar. Hapus satu baris dulu.`, false); return; }
    setUp("Memeriksa gambar…", true); const g = S.gen;
    try {
      const r = await prepare(file); if (g !== S.gen || A().form !== f) return;
      setUp(`Mengunggah (${Math.round(r.blob.size / 1024)} KB, ${r.w}×${r.h})…`, true);
      const ref = await upload(r.blob, f.folder); if (g !== S.gen) { remove(ref); return; }
      if (A().form !== f) { remove(ref); return; }
      f.uploaded.push(ref); syncDom(); f.d.images = (f.d.images.trim() ? f.d.images.replace(/\s+$/, "") + "\n" : "") + ref;
      const ta = el("sxf-images"); if (ta) ta.value = f.d.images; imgPreview(); setUp("Gambar terunggah. Simpan produk untuk memakainya.", false);
    } catch (e) { if (g !== S.gen) return; setUp((e && e.message) || "Unggah gagal.", false); }
  }

  /* ---------- ubah status (terbit / draft / arsip) ---------- */
  async function setStatus(id, to) {
    const a = A(), p = (a.items || []).find(x => x.id === id); if (!p || a.busy) return;
    const T = { published: ["Terbitkan produk?", "Produk akan tampil ke semua member" + (S.cfg && S.cfg.preview ? " (setelah Store dibuka — saat ini hanya admin yang melihat)" : "") + ".", "Terbitkan"], draft: [p.status === "archived" ? "Pulihkan ke Draft?" : "Jadikan Draft?", p.status === "archived" ? "Produk kembali ke Draft (belum tampil ke member)." : "Produk disembunyikan dari member dan kembali ke Draft.", p.status === "archived" ? "Pulihkan" : "Jadikan Draft"], archived: ["Arsipkan produk?", "Produk disembunyikan dari member. Data tetap tersimpan dan bisa dipulihkan. Tidak ada yang dihapus.", "Arsipkan"] }[to];
    let extra = ""; if (to === "published") { const w = []; if (p.priceIdr == null) w.push("belum punya harga (akan tampil “Harga segera diumumkan”)"); if (!p.images || !p.images.length) w.push("belum punya gambar (tampil penampung “SEGERA HADIR”)"); if (w.length) extra = " Catatan: produk ini " + w.join(" dan ") + "."; }
    if (!(await ctx.confirmBox({ title: T[0], text: T[1] + extra + "\n\n" + p.name, ok: T[2], danger: to === "archived" }))) return;
    if (!a.pend || a.pend.id !== id || a.pend.to !== to || a.pend.v !== p.v) a.pend = { id, to, v: p.v, key: newKey() };
    a.busy = true; const g = S.gen; ctx.busyUi(true);
    try { const r = await ctx.call("adminStatus", { key: a.pend.key, id, to, expectV: p.v }); if (g !== S.gen) return; a.pend = null; upsert(r.item); a.rev = r.rev; ctx.stale(); ctx.toast(to === "published" ? "Produk diterbitkan." : to === "archived" ? "Produk diarsipkan." : "Produk menjadi Draft."); }
    catch (e) {
      if (g !== S.gen) return;
      if (e.code === "conflict" || e.code === "bad_transition" || e.code === "not_found") { a.pend = null; ctx.toast(e.message + " Daftar dimuat ulang."); a.busy = false; await load(true); return; }
      if (!e.retry) a.pend = null; ctx.toast(e.message);
    } finally { if (g === S.gen) { a.busy = false; ctx.busyUi(false); ctx.paint(); } }
  }

  /* ---------- penanganan klik admin (dipanggil st.js; true = ditangani) ---------- */
  function act(a, t) {
    const A_ = A();
    switch (a) {
      case "adm-new": openForm(""); return true;
      case "adm-edit": openForm(t.dataset.id); return true;
      case "adm-reload": load(true); return true;
      case "adm-flt": A_.flt = t.dataset.v; ctx.paint(); return true;
      case "adm-st": setStatus(t.dataset.id, t.dataset.to); return true;
      case "adm-save": return true;   // submit ditangani onSubmit
      case "adm-vadd": { syncDom(); const f = A_.form; if (f.d.variants.length < ((S.cfg && S.cfg.limits && S.cfg.limits.variants) || 20)) { f.d.variants.push({ id: "", label: "", price: "", stock: "" }); ctx.paint("keep"); const i = f.d.variants.length - 1, e = el("sxf-vl-" + i); if (e) { try { e.focus(); } catch {} } } return true; }
      case "adm-vdel": { syncDom(); A_.form.d.variants.splice(+t.dataset.i, 1); ctx.paint("keep"); return true; }
      case "adm-up": { const inp = el("sxf-file"); if (inp && !A_.up) { inp.value = ""; inp.click(); } return true; }
    }
    return false;
  }
  function onSubmit(e) { if (e.target && e.target.id === "sxf") { e.preventDefault(); save(); return true; } return false; }
  function onInput(e) { if (e.target && e.target.id === "sxf-images") { imgPreview(); return true; } return false; }
  function onChange(e) { if (e.target && e.target.id === "sxf-file") { const f = e.target.files && e.target.files[0]; if (f) onFile(f); return true; } return false; }
  function afterPaint() { if (S.stack[S.stack.length - 1].v === "edit") imgPreview(); }
  function reset() { S.adm = fresh(); }

  return { load, listBody, formBody, act, onSubmit, onInput, onChange, afterPaint, reset, openForm, discard };
}
