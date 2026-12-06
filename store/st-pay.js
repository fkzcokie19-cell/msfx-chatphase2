// MSFX STORE 2.0 (Stage 4) — pembayaran transfer manual BCA, sisi PEMBELI: instruksi transfer (rekening dari pengaturan admin, snapshot di pesanan), hitung mundur batas bayar (waktu SERVER),
// unggah bukti transfer, status & riwayat pesanan, resi (hanya bila admin mengisinya), hak akses produk digital. SEMUA data dari backend; tidak ada data rekening/ongkir bawaan di sini.
// Prinsip jujur: bukti transfer ≠ pembayaran. Status "Dibayar" hanya muncul setelah ADMIN memverifikasi mutasi rekening secara manual. Tidak ada verifikasi otomatis, tidak ada tracking buatan.
import { esc, idr, ic, wib, dur } from "./st-util.js";
import { prepare, toB64, PROOF_LIM } from "./st-img.js";

const KIND = { digital: "Produk digital", academy: "Academy", membership: "Membership", service: "Layanan" };
const MAXP = 5;

export function createPay(ctx) {
  const { S } = ctx;
  const P = S.pay = { sel: null, busy: false, msg: "", err: "", skew: 0, tm: 0, pick: 0, view: { oid: "", loading: false, data: "", err: "" } };
  const O = () => S.ord;
  const now = () => Date.now() + P.skew;
  const sync = serverNow => { if (typeof serverNow === "number" && isFinite(serverNow)) P.skew = serverNow - Date.now(); };   // koreksi jam perangkat -> hitung mundur mengikuti jam server
  const cdText = exp => { const left = exp - now(); return left > 0 ? "Sisa waktu " + dur(left) : "Batas waktu terlewat"; };
  const cd = exp => `<b class="sx-cd" data-cd="1" data-exp="${+exp || 0}" role="timer">${esc(cdText(+exp || 0))}</b>`;
  const clearSel = () => { if (P.sel && P.sel.url) { try { URL.revokeObjectURL(P.sel.url); } catch {} } P.sel = null; };

  /* ---------- salin ---------- */
  async function copy(text, what) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ctx.toast(what + " disalin."); return; } } catch {}
    try {
      const t = document.createElement("textarea"); t.value = text; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px"; document.body.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
      const ok = document.execCommand("copy"); t.remove(); ctx.toast(ok ? what + " disalin." : "Salin manual: " + text);
    } catch { ctx.toast("Salin manual: " + text); }
  }

  /* ---------- blok tampilan ---------- */
  const row = (k, v, extra) => `<div${extra ? ` class="${extra}"` : ""}><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
  function instr(o) {
    const t = o.payTo;
    let h = `<section class="sx-pay" aria-labelledby="sxp-h"><h3 id="sxp-h">${ic("shield")}Transfer ke Rekening BCA</h3>`;
    if (!t) return h + (o.legacy ? '<div class="sx-note warn" role="alert"><b>Pesanan lama.</b> Pesanan ini dibuat sebelum sistem pembayaran transfer BCA yang baru dan tidak memiliki rekening tujuan. <b>Jangan mentransfer.</b> Batalkan pesanan ini, lalu buat pesanan baru.</div>' : '<div class="sx-note warn" role="alert">Data rekening untuk pesanan ini tidak tersedia. Hubungi admin sebelum mentransfer.</div>') + '</section>';
    h += `<dl class="sx-acc">${row("Bank", esc(t.bank || "BCA"))}${row("Nomor rekening", `<b class="sx-mono">${esc(t.number)}</b><button class="sx-cp" type="button" data-act="p-copy" data-v="no" aria-label="Salin nomor rekening">${ic("copy")}Salin</button>`)}${row("Atas nama", esc(t.name))}${t.branch ? row("Cabang", esc(t.branch)) : ""}${row("Jumlah transfer", `<b class="sx-amt">${esc(idr(o.totalIdr) || "")}</b><button class="sx-cp" type="button" data-act="p-copy" data-v="amt" aria-label="Salin jumlah transfer">${ic("copy")}Salin</button>`, "amt")}</dl>`;
    if (t.note) h += `<div class="sx-note"><b>Catatan dari admin:</b> ${esc(t.note)}</div>`;
    if (o.expiresAt) h += `<div class="sx-dl${o.overdue ? " late" : ""}">${ic("clock")}<div><small>Batas pembayaran</small><b>${esc(wib(o.expiresAt))}</b><span>${cd(o.expiresAt)}</span></div></div>`;
    h += `<ol class="sx-stp"><li>Transfer <b>tepat ${esc(idr(o.totalIdr) || "")}</b> ke rekening di atas lewat m-banking/ATM/internet banking.</li><li>Simpan bukti transfer (screenshot atau foto struk).</li><li>Unggah bukti di bawah ini.</li><li>Admin mencocokkan dengan <b>mutasi rekening secara manual</b>. Status berubah menjadi <b>Dibayar</b> setelah admin menyetujui.</li></ol>`;
    h += `<p class="sx-hint">Pembayaran tidak diverifikasi otomatis. Unggahan gambar saja tidak menandai pesanan lunas.</p>`;
    return h + "</section>";
  }
  function selBox() {
    const s = P.sel; if (!s) return "";
    return `<div class="sx-sel"><img src="${esc(s.url)}" alt="Pratinjau bukti transfer yang dipilih"><div><b>${esc(s.name)}</b><small>${esc(Math.max(1, Math.round(s.size / 1024)) + " KB")} · akan diperkecil di perangkat ini sebelum dikirim</small></div><button class="sx-ib" type="button" data-act="p-unsel" aria-label="Batalkan pilihan gambar">${ic("x")}</button></div>`;
  }
  function uploadBox(o, late) {
    const left = MAXP - (o.payment ? o.payment.n : 0), rej = o.status === "rejected" && o.payment && o.payment.reason;
    let h = `<section class="sx-upb" aria-labelledby="sxp-u"><h3 id="sxp-u">${ic("upload")}${late ? "Sudah Terlanjur Transfer?" : rej ? "Unggah Ulang Bukti Transfer" : "Unggah Bukti Transfer"}</h3>`;
    if (rej) h += `<div class="sx-note warn" role="alert"><b>Bukti sebelumnya ditolak admin.</b><br>Alasan: ${esc(o.payment.reason)}<br><small>Unggah bukti transfer yang benar. Gambar yang sama tidak bisa dikirim lagi.</small></div>`;
    if (late) h += `<div class="sx-note">Pesanan ini sudah ditutup dan stok dikembalikan. Bila Anda <b>sudah mentransfer</b>, unggah buktinya: admin akan memeriksa secara manual dan menghubungi Anda. Pesanan <b>tidak otomatis aktif kembali</b>.</div>`;
    h += `<p class="sx-hint">Foto/screenshot bukti transfer (JPEG, PNG, atau WebP). Gambar diperkecil otomatis di perangkat (maks ±400 KB) dan diperiksa ulang oleh server.</p>`;
    h += `<input type="file" id="sxp-file" accept="image/*" hidden tabindex="-1" aria-hidden="true"><button class="sx-btn sx-line sx-blk" type="button" data-act="p-pick"${P.busy ? " disabled aria-disabled=\"true\"" : ""}>${ic("image")}${P.sel ? "Ganti Gambar" : "Pilih Gambar Bukti"}</button>${selBox()}`;
    if (P.err) h += `<div class="sx-note warn" role="alert">${esc(P.err)}</div>`;
    if (P.msg) h += `<div class="sx-note" role="status">${esc(P.msg)}</div>`;
    h += `<div class="sx-cta"><button class="sx-btn sx-gold sx-blk" type="button" data-act="p-send"${P.sel && !P.busy ? "" : ' disabled aria-disabled="true"'}>${P.busy ? "Mengirim…" : "Kirim Bukti Transfer"}</button></div>`;
    h += `<small class="sx-hint">Kesempatan unggah tersisa: ${Math.max(0, left)} dari ${MAXP}. Mengirim ulang gambar yang sama aman (tidak membuat catatan ganda).</small></section>`;
    return h;
  }
  function viewer(o) {
    const v = P.view; if (v.oid !== o.id) return "";
    if (v.loading) return '<div class="sx-skel s" style="margin-top:10px;min-height:120px"></div>';
    if (v.err) return `<div class="sx-note warn" role="alert">${esc(v.err)}</div>`;
    return /^[A-Za-z0-9+/=]+$/.test(v.data || "") ? `<img class="sx-pf" src="data:image/jpeg;base64,${v.data}" alt="Bukti transfer yang Anda kirim">` : "";
  }
  function waiting(o) {
    const p = o.payment;
    return `<section class="sx-pay wait" aria-labelledby="sxp-w"><h3 id="sxp-w">${ic("clock")}Menunggu Verifikasi Admin</h3><p>Bukti transfer Anda diterima${p.submittedAt ? " " + esc(wib(p.submittedAt)) : ""}. Admin mencocokkan dengan <b>mutasi rekening secara manual</b>; status berubah menjadi <b>Dibayar</b> hanya setelah admin menyetujui. Tidak ada verifikasi otomatis.</p>
      <div class="sx-note">Jumlah yang harus sesuai: <b>${esc(idr(o.totalIdr) || "")}</b>${o.payTo ? ` ke BCA ${esc(o.payTo.number)} a.n. ${esc(o.payTo.name)}` : ""}.</div>
      <div class="sx-cta" style="flex-direction:row;flex-wrap:wrap"><button class="sx-btn sx-line sx-sm" type="button" data-act="p-view" style="flex:1">${ic("image")}Lihat Bukti Saya</button><button class="sx-btn sx-ghost sx-sm" type="button" data-act="o-refresh" style="flex:1">${ic("refresh")}Perbarui Status</button></div>${viewer(o)}
      <p class="sx-hint">Pesanan tidak bisa dibatalkan sendiri setelah bukti dikirim. Hubungi admin bila perlu membatalkan.</p></section>`;
  }
  function paidInfo(o) {
    const p = o.payment, t = o.tracking;
    let h = `<section class="sx-pay ok" aria-labelledby="sxp-p"><h3 id="sxp-p">${ic("check")}Pembayaran Terverifikasi Admin</h3><p>Admin memverifikasi pembayaran${p.decidedAt ? " pada " + esc(wib(p.decidedAt)) : ""}.${o.status === "paid" ? " Pesanan menunggu diproses." : o.status === "processing" ? " Pesanan sedang diproses." : o.status === "completed" ? " Pesanan selesai." : ""}</p>`;
    if (o.needsShipping && (o.status === "shipped" || o.status === "completed")) {
      h += t ? `<div class="sx-note">${ic("truck")}<span>Dikirim lewat <b>${esc(t.courier)}</b>.<br>${t.trackingNo ? "Nomor resi: <b class=\"sx-mono\">" + esc(t.trackingNo) + "</b>" : "Nomor resi belum diisi admin."}${t.at ? "<br><small>Dicatat " + esc(wib(t.at)) + "</small>" : ""}</span></div>` : '<div class="sx-note">Admin belum mengisi data pengiriman.</div>';
    } else if (o.needsShipping && o.status !== "completed") h += '<div class="sx-note">Data pengiriman (kurir/resi) akan tampil di sini hanya bila admin mengisinya.</div>';
    return h + "</section>";
  }
  function closedPay(o) {
    let h = "";
    if (o.underReview) h += '<div class="sx-note warn" role="status"><b>Sedang diperiksa admin.</b> Ada bukti transfer atau pembayaran yang tercatat pada pesanan ini. Admin akan menghubungi Anda bila diperlukan; catatan pembayaran tidak dihapus.</div>';
    if (o.canUpload) h += uploadBox(o, true);
    return h;
  }
  function entBlock(o) {
    const l = Array.isArray(o.ents) ? o.ents : []; if (!l.length) return "";
    return `<div class="sx-sec" style="margin-top:16px"><h3 style="font-size:17px">Akses Produk Digital / Layanan</h3></div><div class="sx-cl">${l.map(e => `<div class="sx-ci sm"><div class="sx-m"><b>${esc(e.name)}</b>${e.variantLabel ? `<span class="sx-vl">${esc(e.variantLabel)}</span>` : ""}<small>${esc(KIND[e.kind] || "Produk digital")} · <b class="sx-es ${esc(e.status)}">${esc(e.statusLabel)}</b></small>${e.note ? `<small>Catatan admin: ${esc(e.note)}</small>` : ""}</div></div>`).join("")}</div><p class="sx-hint">Berkas/akses dikirim atau diaktifkan oleh admin setelah pembayaran terverifikasi. Hosting berkas unduhan di aplikasi ini <b>belum tersedia</b>, jadi belum ada tombol unduh.</p>`;
  }
  function timeline(o) {
    const h = Array.isArray(o.history) ? o.history : []; if (!h.length) return "";
    return `<div class="sx-sec" style="margin-top:16px"><h3 style="font-size:17px">Riwayat Status</h3></div><ol class="sx-tl">${h.slice().reverse().map(x => `<li><b>${esc(x.label)}</b><small>${esc(wib(x.at))} · ${x.by === "admin" ? "admin" : x.by === "system" ? "sistem" : "Anda"}</small>${x.note ? `<span>${esc(x.note)}</span>` : ""}</li>`).join("")}</ol>`;
  }
  // Kotak status/pembayaran di detail pesanan (pembeli).
  function block(o) {
    const st = o.status;
    if (st === "pending_payment" || st === "rejected") return instr(o) + (o.legacy ? "" : uploadBox(o, false));   // v47.1: pesanan warisan v46 tidak punya rekening tujuan -> tanpa form unggah
    if (st === "awaiting_verification") return waiting(o);
    if (st === "cancelled" || st === "expired") return closedPay(o);
    return paidInfo(o);
  }

  /* ---------- aksi ---------- */
  async function send() {
    const oo = O(), o = oo && oo.cur.order; if (!o || P.busy || !P.sel) return;
    P.busy = true; P.err = ""; P.msg = "Memproses gambar…"; const g = S.gen; ctx.paintIf("order");
    try {
      const pr = await prepare(P.sel.file, PROOF_LIM); if (g !== S.gen) return;
      P.msg = "Mengirim bukti…"; ctx.paintIf("order");
      const b64 = await toB64(pr.blob); if (g !== S.gen) return;
      const r = await ctx.call("proofSubmit", { id: o.id, image: b64 }); if (g !== S.gen) return;
      sync(r.now); oo.cur.order = r.order; oo.cur.fresh = false; oo.list.at = 0; clearSel(); P.view = { oid: "", loading: false, data: "", err: "" };
      if (oo.list.items) for (const x of oo.list.items) if (x.id === r.order.id) { x.status = r.order.status; x.statusLabel = r.order.statusLabel; }
      ctx.toast(r.dup ? "Bukti ini sudah terkirim sebelumnya." : r.late ? "Bukti diterima. Pesanan sudah ditutup, admin akan memeriksa secara manual." : "Bukti terkirim. Menunggu verifikasi admin.");
    } catch (e) {
      if (g !== S.gen) return;
      P.err = e && e.code === "image" ? e.message : (e && e.message) || "Gagal mengirim bukti.";
      if (e && (e.code === "not_payable" || e.code === "too_many_proofs" || e.code === "not_found")) ctx.or().loadOrder(o.id, true);
      if (e && e.code === "proof_duplicate" || e && e.code === "proof_rejected_same") clearSel();
      if (e && e.retry) P.err += " Aman mengirim ulang: gambar yang sama tidak membuat catatan ganda.";
    } finally { if (g === S.gen) { P.busy = false; P.msg = ""; ctx.paintIf("order"); } }
  }
  async function viewProof() {
    const oo = O(), o = oo && oo.cur.order; if (!o) return; const v = P.view;
    if (v.oid === o.id && (v.data || v.loading)) { P.view = { oid: "", loading: false, data: "", err: "" }; ctx.paintIf("order"); return; }   // tombol bergantian: tampil/sembunyi
    P.view = { oid: o.id, loading: true, data: "", err: "" }; const g = S.gen; ctx.paintIf("order");
    try { const r = await ctx.call("proof", { id: o.id }); if (g !== S.gen) return; sync(r.now); P.view = { oid: o.id, loading: false, data: typeof r.data === "string" ? r.data : "", err: "" }; }
    catch (e) { if (g !== S.gen) return; P.view = { oid: o.id, loading: false, data: "", err: e.message }; }
    finally { if (g === S.gen) ctx.paintIf("order"); }
  }
  function onFile(f) {
    P.pick = 0; clearSel(); P.err = ""; P.msg = "";
    if (!f) { ctx.paintIf("order"); return; }
    if (typeof f.type === "string" && f.type && !/^image\//.test(f.type)) { P.err = "Pilih berkas gambar (JPEG, PNG, atau WebP)."; ctx.paintIf("order"); return; }
    let url = ""; try { url = URL.createObjectURL(f); } catch {}
    P.sel = { file: f, url, name: String(f.name || "bukti-transfer").slice(0, 60), size: f.size || 0 }; ctx.paintIf("order");
  }

  /* ---------- peristiwa ---------- */
  function act(a, t) {
    const o = O() && O().cur.order;
    switch (a) {
      case "p-copy": if (o && o.payTo) { if (t.dataset.v === "no") copy(o.payTo.number, "Nomor rekening"); else copy(String(o.totalIdr), "Jumlah transfer"); } return true;
      case "p-pick": { const f = S.root && S.root.querySelector("#sxp-file"); if (f && !P.busy) { try { f.value = ""; } catch {} P.pick = Date.now(); f.click(); } return true; }
      case "p-send": P.pick = 0; send(); return true;
      case "p-unsel": clearSel(); P.err = ""; ctx.paintIf("order"); return true;
      case "p-view": viewProof(); return true;
    }
    return false;
  }
  function onChange(e) { if (e.target && e.target.id === "sxp-file") { onFile(e.target.files && e.target.files[0]); return true; } return false; }

  /* ---------- hitung mundur: hanya memperbarui teks elemen [data-cd] (tanpa menggambar ulang layar) ---------- */
  function tick() {
    if (!S.root) { stop(); return; }
    const els = S.root.querySelectorAll("[data-cd]"); if (!els.length) { stop(); return; }
    els.forEach(e => { const exp = +e.dataset.exp, late = exp - now() <= 0; e.textContent = cdText(exp); e.classList.toggle("late", late); const bx = e.closest(".sx-dl"); if (bx) bx.classList.toggle("late", late); });
  }
  function stop() { if (P.tm) { clearInterval(P.tm); P.tm = 0; } }
  function afterPaint() { if (!S.root) return; if (S.root.querySelector("[data-cd]")) { if (!P.tm) P.tm = setInterval(tick, 1000); tick(); } else stop(); }
  // Selama pemilih berkas (galeri/kamera) terbuka, gambar-ulang LATAR BELAKANG layar pesanan ditahan: di iOS, elemen <input type=file> yang diganti saat pemilih terbuka membuat pilihan hilang.
  const picking = () => P.pick > 0 && Date.now() - P.pick < 90000;
  function reset() { stop(); clearSel(); P.pick = 0; P.busy = false; P.msg = ""; P.err = ""; P.skew = 0; P.view = { oid: "", loading: false, data: "", err: "" }; }
  return { block, entBlock, timeline, act, onChange, afterPaint, sync, reset, cd, cdText, picking };
}
