// MSFX STORE 2.0 (Stage 3–4) — "Pesanan Saya" (daftar + detail + batal) dan pesanan masuk untuk admin. NYATA: semua data dari backend (orders / order / orderCancel / adminOrders / adminOrder).
// Akses dibatasi di SERVER: pengguna hanya bisa membaca/membatalkan pesanannya sendiri (pesanan orang lain = 404); layar admin hanya kenyamanan, bukan pengamanan.
// Stage 4: status lengkap (Menunggu Pembayaran → Menunggu Verifikasi → Dibayar → Diproses → Dikirim → Selesai; Ditolak/Dibatalkan/Kedaluwarsa), instruksi transfer BCA & unggah bukti (st-pay.js),
// panel verifikasi admin (st-payadm.js). Status hanya ditampilkan dari jawaban server; klien tidak pernah menentukan status/pembayaran.
import { esc, idr, ic, pic, wib } from "./st-util.js";

const STALE = 20000;
const LBL = { pending_payment: "Menunggu Pembayaran", awaiting_verification: "Menunggu Verifikasi", rejected: "Pembayaran Ditolak", paid: "Dibayar", processing: "Diproses", shipped: "Dikirim", completed: "Selesai", cancelled: "Dibatalkan", expired: "Kedaluwarsa" };
const CLS = { pending_payment: "pending", awaiting_verification: "verify", rejected: "bad", paid: "ok", processing: "ok", shipped: "ok", completed: "done", cancelled: "cancelled", expired: "cancelled" };
const GRP = { pay: ["pending_payment", "rejected"], verify: ["awaiting_verification"], active: ["paid", "processing", "shipped"], done: ["completed"], closed: ["cancelled", "expired"] };
const BFLT = [["all", "Semua"], ["pay", "Perlu Dibayar"], ["verify", "Diverifikasi"], ["active", "Diproses"], ["done", "Selesai"], ["closed", "Ditutup"]];
const AFLT = [["all", "Semua"], ["verif", "Perlu Verifikasi"], ["review", "Perlu Diperiksa"], ["pay", "Belum Dibayar"], ["active", "Dibayar/Diproses"], ["done", "Selesai"], ["closed", "Batal/Kedaluwarsa"]];
const SRV = { verif: "awaiting_verification", review: "review" };      // filter yang dijalankan di SERVER (indeks field tunggal); sisanya disaring di klien dari 100 pesanan terbaru
const chip = (s, l) => `<span class="sx-ost ${CLS[s] || "other"}">${esc(l || LBL[s] || s)}</span>`;
const inGrp = (k, st) => k === "all" || (GRP[k] || []).includes(st);

export function createOrders(ctx) {
  const { S } = ctx;
  const O = S.ord = { list: { items: null, loading: false, err: null, at: 0, flt: "all" }, cur: { id: "", order: null, loading: false, err: null, busy: false, fresh: false, dup: false }, adm: { items: null, loading: false, err: null, at: 0, flt: "all", srv: "all", sweep: undefined }, acur: { id: "", order: null, loading: false, err: null, busy: false } };
  const err = e => ({ code: e.code, msg: e.message, stage: e.stage });
  const py = () => ctx.py(), pa = () => ctx.pa();

  /* ---------- muat ---------- */
  async function loadList(force) {
    const l = O.list; if (l.loading) return; if (!force && l.items && Date.now() - l.at < STALE) return;
    l.loading = true; l.err = null; const g = S.gen; if (!l.items) ctx.paintIf("orders");
    try { const r = await ctx.call("orders", {}); if (g !== S.gen) return; py().sync(r.now); l.items = Array.isArray(r.items) ? r.items : []; l.at = Date.now(); }
    catch (e) { if (g !== S.gen) return; l.err = err(e); if (e.code === "disabled") ctx.fail(e); }
    finally { if (g === S.gen) { l.loading = false; ctx.paintIf("orders"); } }
  }
  async function loadOrder(id, force) {
    const c = O.cur; if (c.loading && c.id === id) return;
    c.id = id; if (force || !c.order || c.order.id !== id) c.order = c.order && c.order.id === id ? c.order : null; c.loading = true; c.err = null; const g = S.gen; ctx.paintIf("order");
    try { const r = await ctx.call("order", { id }); if (g !== S.gen || c.id !== id) return; py().sync(r.now); c.order = r.order; mark(O.list.items, r.order); }
    catch (e) { if (g !== S.gen || c.id !== id) return; c.err = err(e); if (e.code === "disabled") ctx.fail(e); }
    finally { if (g === S.gen && c.id === id) { c.loading = false; ctx.paintIf("order"); } }
  }
  // Daftar yang sudah di-cache langsung memakai status baru (tanpa menunggu muat ulang): tidak ada kilasan status lama.
  function mark(items, o) { if (!Array.isArray(items) || !o) return; for (const x of items) if (x.id === o.id) { x.status = o.status; x.statusLabel = o.statusLabel; if (o.payment) x.payStatus = o.payment.status; if (typeof o.reviewFlag === "boolean") x.reviewFlag = o.reviewFlag; } }
  async function cancel() {
    const c = O.cur, o = c.order; if (!o || c.busy || !o.canCancel) return;
    if (!(await ctx.confirmBox({ title: "Batalkan pesanan?", text: `${o.no}\nPesanan dibatalkan dan stok yang ditahan dikembalikan. Tindakan ini tidak bisa diurungkan; Anda bisa membuat pesanan baru.\nJangan batalkan bila Anda sudah mentransfer.`, ok: "Batalkan Pesanan", danger: true }))) return;
    c.busy = true; const g = S.gen; ctx.paintIf("order");
    try { const r = await ctx.call("orderCancel", { id: o.id }); if (g !== S.gen) return; py().sync(r.now); c.order = r.order; c.fresh = false; O.list.at = 0; mark(O.list.items, r.order); ctx.stale(); ctx.toast(r.dup ? "Pesanan sudah dibatalkan sebelumnya." : "Pesanan dibatalkan."); }
    catch (e) { if (g !== S.gen) return; if (e.code === "not_cancellable") { ctx.toast(e.message); loadOrder(o.id, true); } else ctx.toast(e.message); }
    finally { if (g === S.gen) { c.busy = false; ctx.paintIf("order"); } }
  }

  /* ---------- tampilan: daftar ---------- */
  function ocard(o) {
    const more = o.lines > 1 ? ` +${o.lines - 1} lainnya` : "", open = o.status === "pending_payment" || o.status === "rejected";
    const due = open && o.expiresAt ? `<small class="${o.overdue ? "sx-late" : ""}">${o.overdue ? "Batas bayar terlewat" : "Bayar sebelum " + esc(wib(o.expiresAt))}</small>` : "";
    return `<button class="sx-oc" type="button" data-act="${o.adm ? "ao-open" : "o-open"}" data-id="${esc(o.id)}" aria-label="Pesanan ${esc(o.no)}, ${esc(o.statusLabel || LBL[o.status] || o.status)}, ${esc(idr(o.totalIdr) || "")}">
      <div class="sx-t">${pic(o.image, "", "")}</div><div class="sx-m"><b>${esc(o.no)}</b>${chip(o.status, o.statusLabel)}${o.reviewFlag ? '<span class="sx-ost bad">Perlu diperiksa</span>' : ""}${o.pv ? '<span class="sx-ost other">Uji admin</span>' : ""}<small>${esc(o.first || "Pesanan")}${esc(more)} · ${o.qty} item</small>${o.adm && o.buyer ? `<small>Pembeli: ${esc(o.buyer)}</small>` : ""}${due}<small>${esc(wib(o.createdAt))}</small></div><div class="sx-ot">${esc(idr(o.totalIdr) || "")}</div></button>`;
  }
  function listBody() {
    if (ctx.closed()) return ctx.closedHtml();
    const l = O.list;
    if (l.err && !l.items) return ctx.errState(l.err, "o-retry");
    if (!l.items) return '<div class="sx-skel s" style="margin-top:14px;min-height:84px"></div><div class="sx-skel s" style="margin-top:10px;min-height:84px"></div><div class="sx-skel s" style="margin-top:10px;min-height:84px"></div>';
    let h = '<p class="sx-note">Pembayaran lewat <b>transfer manual BCA</b> dan <b>diverifikasi admin secara manual</b> (bukan otomatis). Status “Dibayar” baru muncul setelah admin menyetujui bukti transfer Anda.</p>';
    if (l.err) h += `<div class="sx-note warn" role="alert">Gagal memperbarui: ${esc(l.err.msg)} <button class="sx-btn sx-ghost sx-sm" type="button" data-act="o-retry" style="margin-top:8px">Coba lagi</button></div>`;
    if (!l.items.length) return h + `<div class="sx-state">${ic("receipt")}<b>Belum ada pesanan</b><p>Pesanan yang Anda buat dari keranjang akan muncul di sini.</p><button class="sx-btn sx-gold sx-sm" type="button" data-act="all">Jelajahi Produk</button></div>`;
    const cnt = k => l.items.filter(x => inGrp(k, x.status)).length;
    h += `<div class="sx-chips sx-wrap" role="group" aria-label="Filter status">${BFLT.map(([k, t]) => `<button type="button" data-act="o-flt" data-v="${k}" class="${l.flt === k ? "on" : ""}" aria-pressed="${l.flt === k}">${t} (${cnt(k)})</button>`).join("")}</div>`;
    const rows = l.items.filter(x => inGrp(l.flt, x.status));
    if (!rows.length) return h + '<div class="sx-state"><b>Tidak ada pesanan pada kelompok ini</b></div>';
    return h + `<div class="sx-ol">${rows.map(ocard).join("")}</div>`;
  }

  /* ---------- tampilan: detail ---------- */
  function itemRow(i) { return `<div class="sx-ci sm"><div class="sx-t">${pic(i.image, "", "")}</div><div class="sx-m"><b>${esc(i.name)}</b>${i.variantLabel ? `<span class="sx-vl">${esc(i.variantLabel)}</span>` : ""}<div class="sx-ln"><small>${i.qty} × ${esc(idr(i.unitIdr) || "—")}</small><span class="sx-lt">${esc(idr(i.lineIdr) || "")}</span></div></div></div>`; }
  function head(o, adm) {
    let h = `<div class="sx-ohd"><div><small>Nomor pesanan</small><b>${esc(o.no)}</b></div>${chip(o.status, o.statusLabel)}</div><p class="sx-note" style="margin-top:8px">Dibuat ${esc(wib(o.createdAt))}${o.pv ? " · <b>pesanan uji admin</b> (dibuat saat Store belum dibuka)" : ""}</p>`;
    if (adm) h += `<div class="sx-note"><b>Pembeli:</b> ${esc(o.buyer || "—")}<br><small>UID: ${esc(o.uid || "")}</small></div>`;
    return h;
  }
  function detail(o, adm) {
    let h = `<div class="sx-sec" style="margin-top:16px"><h3 style="font-size:17px">Item (snapshot saat dipesan)</h3></div><div class="sx-cl">${o.items.map(itemRow).join("")}</div>`;
    const ship = o.needsShipping ? (Number.isInteger(o.shippingIdr) ? esc(idr(o.shippingIdr)) + (o.shipOpt ? ` <small>(${esc(o.shipOpt.label)})</small>` : "") : "belum dihitung") : "tidak ada";
    h += `<div class="sx-sum2"><div><span>Subtotal</span><b>${esc(idr(o.subtotalIdr) || "")}</b></div><div><span>Ongkos kirim</span><em>${ship}</em></div><div class="tot"><span>Total</span><b>${esc(idr(o.totalIdr) || "")}</b></div></div>`;
    if (o.needsShipping && o.ship) h += `<div class="sx-sec" style="margin-top:16px"><h3 style="font-size:17px">Alamat Pengiriman</h3></div><div class="sx-addr"><b>${esc(o.ship.name)}</b><span>${esc(o.ship.phone)}</span><span>${esc(o.ship.address)}</span><span>${esc(o.ship.city)}${o.ship.postal ? " " + esc(o.ship.postal) : ""}</span></div>`;
    if (o.note) h += `<div class="sx-note"><b>Catatan:</b> ${esc(o.note)}</div>`;
    return h;
  }
  function closedNote(o) {
    if ((o.status !== "cancelled" && o.status !== "expired") || !o.cancel) return "";
    const by = o.cancel.by === "admin" ? "oleh admin" : o.cancel.by === "system" ? "otomatis oleh sistem" : "oleh pembeli";
    return `<div class="sx-note warn" role="status"><b>${o.status === "expired" ? "Kedaluwarsa" : "Dibatalkan"}</b> ${by}${o.cancel.at ? " pada " + esc(wib(o.cancel.at)) : ""}.${o.cancel.reason && o.cancel.by !== "buyer" && o.cancel.by !== "user" ? "<br>Alasan: " + esc(o.cancel.reason) : ""}<br>Stok yang ditahan sudah dikembalikan. Catatan pembayaran (bila ada) tidak dihapus.</div>`;
  }
  function orderBody() {
    if (ctx.closed()) return ctx.closedHtml();
    const c = O.cur, o = c.order;
    if (c.err && !o) return ctx.errState(c.err, c.err.code === "not_found" ? "" : "o-retry-one") + `<div class="sx-cta"><button class="sx-btn sx-ghost sx-blk" type="button" data-act="back">Kembali</button></div>`;
    if (!o) return '<div class="sx-skel s" style="margin-top:14px;min-height:120px"></div><div class="sx-skel s" style="margin-top:10px;min-height:160px"></div>';
    let h = "";
    if (c.fresh) h += `<div class="sx-note ok" role="status">${ic("check")}<span><b>${c.dup ? "Pesanan ini sudah pernah dibuat." : "Pesanan berhasil dibuat."}</b> ${c.dup ? "Permintaan ganda diabaikan, tidak ada pesanan baru." : "Belum dibayar: ikuti petunjuk transfer di bawah, lalu unggah bukti."}</span></div>`;
    if (c.err) h += `<div class="sx-note warn" role="alert">Gagal memperbarui: ${esc(c.err.msg)}</div>`;
    h += head(o, false) + closedNote(o) + py().block(o) + detail(o, false) + py().entBlock(o) + py().timeline(o);
    h += '<div class="sx-cta">';
    if (o.canCancel) h += `<button class="sx-btn sx-dng sx-blk" type="button" data-act="o-cancel"${c.busy ? " disabled" : ""}>${c.busy ? "Membatalkan…" : "Batalkan Pesanan"}</button>`;
    h += `<button class="sx-btn sx-ghost sx-blk" type="button" data-act="o-refresh"${c.loading ? " disabled" : ""}>${ic("refresh")}Perbarui Status</button><button class="sx-btn sx-ghost sx-blk" type="button" data-act="o-all">Semua Pesanan Saya</button></div>`;
    return h;
  }

  /* ---------- admin: pesanan masuk ---------- */
  async function loadAdm(force) {
    const a = O.adm; if (a.loading) return; if (!force && a.items && Date.now() - a.at < STALE) return;
    a.loading = true; a.err = null; const g = S.gen, srv = a.srv; if (!a.items) ctx.paintIf("adorders");
    try { const r = await ctx.call("adminOrders", srv === "all" ? {} : { filter: SRV[srv] }); if (g !== S.gen || srv !== a.srv) return; py().sync(r.now); a.items = (Array.isArray(r.items) ? r.items : []).map(x => Object.assign({ adm: true }, x)); a.sweep = r.sweep || null; a.at = Date.now(); }
    catch (e) { if (g !== S.gen) return; a.err = err(e); }
    finally { if (g === S.gen) { a.loading = false; ctx.paintIf("adorders"); } }
  }
  async function loadAdmOrder(id) {
    const c = O.acur; c.id = id; c.order = null; c.loading = true; c.err = null; const g = S.gen; pa().resetFor(id); ctx.paintIf("adorder");
    try { const r = await ctx.call("adminOrder", { id }); if (g !== S.gen || c.id !== id) return; py().sync(r.now); c.order = r.order; }
    catch (e) { if (g !== S.gen || c.id !== id) return; c.err = err(e); }
    finally { if (g === S.gen && c.id === id) { c.loading = false; ctx.paintIf("adorder"); } }
  }
  function adListBody() {
    const a = O.adm;
    let h = '<div class="sx-note"><b>Mode admin.</b> Daftar pesanan terbaru (maks 100). “Perlu Verifikasi” dan “Perlu Diperiksa” dicari langsung di server. Alamat dan telepon hanya terlihat di detail. Pembayaran hanya sah setelah Anda memverifikasi mutasi rekening secara manual.</div>';
    h += `<div class="sx-chips sx-wrap" role="group" aria-label="Filter pesanan">${AFLT.map(([k, l]) => `<button type="button" data-act="ao-flt" data-v="${k}" class="${a.flt === k ? "on" : ""}" aria-pressed="${a.flt === k}">${l}${a.items && !SRV[k] ? " (" + a.items.filter(x => inGrp(k, x.status)).length + ")" : ""}</button>`).join("")}</div>`;
    if (a.err && !a.items) return h + ctx.errState(a.err, "ao-retry");
    if (!a.items) return h + '<div class="sx-skel s" style="margin-top:12px;min-height:84px"></div><div class="sx-skel s" style="margin-top:10px;min-height:84px"></div>';
    if (a.err) h += `<div class="sx-note warn" role="alert">${esc(a.err.msg)}</div>`;
    h += a.sweep ? `<p class="sx-hint">Proses kedaluwarsa terjadwal terakhir tercatat ${esc(wib(a.sweep.at))} (${a.sweep.expired} pesanan ditutup${a.sweep.errors ? ", " + a.sweep.errors + " galat" : ""}).</p>` : '<p class="sx-hint">Proses kedaluwarsa <b>terjadwal</b> belum pernah tercatat berjalan. Pesanan lewat batas bayar tetap dibersihkan saat ada pesanan baru / daftar ini dibuka, tetapi penjadwal Netlify perlu diverifikasi setelah deploy.</p>';
    const rows = SRV[a.flt] || a.flt === "all" ? a.items : a.items.filter(x => inGrp(a.flt, x.status));
    if (!a.items.length) return h + `<div class="sx-state">${ic("receipt")}<b>${SRV[a.flt] ? "Tidak ada pesanan yang cocok" : "Belum ada pesanan"}</b></div>`;
    if (!rows.length) return h + `<div class="sx-state"><b>Tidak ada pesanan pada kelompok ini</b><p>Hanya 100 pesanan terbaru yang disaring di sini.</p></div>`;
    return h + `<div class="sx-ol">${rows.map(ocard).join("")}</div>`;
  }
  function adOrderBody() {
    const c = O.acur, o = c.order;
    if (c.err && !o) return ctx.errState(c.err, "") + `<div class="sx-cta"><button class="sx-btn sx-ghost sx-blk" type="button" data-act="back">Kembali</button></div>`;
    if (!o) return '<div class="sx-skel s" style="margin-top:14px;min-height:120px"></div><div class="sx-skel s" style="margin-top:10px;min-height:160px"></div>';
    return head(o, true) + closedNote(o) + pa().panel(o) + detail(o, true) + pa().ents(o) + pa().timeline(o);
  }

  /* ---------- peristiwa ---------- */
  function act(a, t) {
    switch (a) {
      case "orders": ctx.go("orders"); return true;
      case "o-all": ctx.go("orders"); return true;
      case "o-open": openOrder(t.dataset.id, false); return true;
      case "o-retry": loadList(true); return true;
      case "o-retry-one": loadOrder(O.cur.id, true); return true;
      case "o-refresh": loadOrder(O.cur.id, true); return true;
      case "o-cancel": cancel(); return true;
      case "o-flt": O.list.flt = t.dataset.v; ctx.paint("keep"); return true;
      case "ad-orders": ctx.nav("adorders"); loadAdm(true); return true;
      case "ao-open": ctx.nav("adorder", { id: t.dataset.id }); loadAdmOrder(t.dataset.id); return true;
      case "ao-retry": loadAdm(true); return true;
      case "ao-flt": { const a2 = O.adm, k = t.dataset.v, srv = SRV[k] ? k : "all", chg = srv !== a2.srv; a2.flt = k; if (chg) { a2.srv = srv; a2.items = null; a2.at = 0; ctx.paint("keep"); loadAdm(true); } else ctx.paint("keep"); return true; }
    }
    return false;
  }
  function openOrder(id, fresh, order, dup) {
    const c = O.cur; c.id = id; c.order = order || null; c.err = null; c.fresh = !!fresh; c.dup = !!dup; c.busy = false;
    if (fresh) ctx.replaceTop("order", { id }); else ctx.nav("order", { id });
    if (!order) loadOrder(id, true); else { O.list.at = 0; }
  }
  function openList() { ctx.nav("orders"); loadList(true); }
  function setAdm(order) { const c = O.acur; if (order && c.id === order.id) c.order = order; O.adm.at = 0; mark(O.adm.items, order); }
  function reset() { O.list = { items: null, loading: false, err: null, at: 0, flt: "all" }; O.cur = { id: "", order: null, loading: false, err: null, busy: false, fresh: false, dup: false }; O.adm = { items: null, loading: false, err: null, at: 0, flt: "all", srv: "all", sweep: undefined }; O.acur = { id: "", order: null, loading: false, err: null, busy: false }; }
  return { listBody, orderBody, adListBody, adOrderBody, act, openOrder, openList, loadList, loadOrder, loadAdmOrder, loadAdm, setAdm, reset, invalidate: () => { O.list.at = 0; } };
}
