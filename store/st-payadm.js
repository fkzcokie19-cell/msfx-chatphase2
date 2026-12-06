// MSFX STORE 2.0 (Stage 4) — panel ADMIN untuk verifikasi pembayaran & penyelesaian pesanan: lihat bukti, setujui (wajib isi jumlah yang BENAR-BENAR diterima di rekening), tolak (alasan wajib),
// Diproses/Dikirim/Selesai, batal, buka kembali (bukti terlambat), selesaikan tanda periksa, aktivasi/pencabutan hak akses. Semua keputusan ada di SERVER (peran dibaca segar dari Firestore, status
// divalidasi di backend); tombol di sini hanya kenyamanan. Tidak ada persetujuan otomatis. Tidak ada resi/tracking buatan: kurir & resi hanya dari isian admin.
import { esc, idr, ic, wib } from "./st-util.js";

const REVIEW = { late_payment_proof: "Bukti transfer masuk SETELAH pesanan ditutup (batal/kedaluwarsa). Cocokkan dengan mutasi: bila dana masuk, buka kembali pesanan atau kembalikan dana secara manual.",
  overpaid: "Jumlah diterima LEBIH BESAR dari total pesanan. Selisih perlu dikembalikan/ditangani manual.", cancelled_with_proof: "Pesanan dibatalkan padahal ada bukti transfer. Pastikan dana dikembalikan bila sudah masuk.",
  cancelled_after_payment: "Pesanan dibatalkan SETELAH pembayaran disetujui. Dana perlu dikembalikan secara manual (di luar aplikasi).", expired_with_proof: "Pesanan kedaluwarsa saat ada bukti transfer. Periksa mutasi rekening." };
const PST = { none: "Belum ada bukti", pending: "Menunggu verifikasi", approved: "Disetujui", rejected: "Ditolak", dismissed: "Ditutup (tanpa dana)" };
const KIND = { digital: "Produk digital", academy: "Academy", membership: "Membership", service: "Layanan" };
const blank = () => ({ recv: "", note: "", courier: "", resi: "" });

// "165000", "165.000", "Rp 165.000" -> 165000. Koma/desimal/teks lain -> null (jumlah transfer harus bilangan bulat Rupiah).
export function parseIdr(v) {
  const s = String(v == null ? "" : v).trim().replace(/^rp\.?\s*/i, "").replace(/\s/g, "");
  if (/^[0-9]{1,10}$/.test(s)) return +s;
  if (/^[0-9]{1,3}(\.[0-9]{3})+$/.test(s) && s.length <= 14) return +s.replace(/\./g, "");
  return null;
}
const reasonOk = s => typeof s === "string" && s.trim().length >= 3 && s.trim().length <= 200;

export function createPayAdm(ctx) {
  const { S } = ctx;
  const A = S.pa = { f: blank(), busy: "", err: "", proof: { oid: "", pid: "", loading: false, data: "", err: "", meta: null }, oid: "" };
  const O = () => S.ord, cur = () => O().acur;
  const order = () => cur().order;
  const repaint = () => ctx.paintIf("adorder");
  const resetFor = id => { A.f = blank(); A.busy = ""; A.err = ""; A.proof = { oid: "", pid: "", loading: false, data: "", err: "", meta: null }; A.oid = id; };

  /* ---------- tampilan ---------- */
  function proofRows(o) {
    const l = Array.isArray(o.proofs) ? o.proofs : []; if (!l.length) return '<p class="sx-hint">Belum ada bukti transfer dari pembeli.</p>';
    return `<ul class="sx-pl">${l.slice().reverse().map(x => `<li><div><b>${esc(PST[x.status] || x.status)}</b>${x.late ? ' <span class="sx-ost bad">terlambat</span>' : ""}<small>${esc(wib(x.at))}${x.receivedIdr != null ? " · diterima " + esc(idr(x.receivedIdr)) : ""}</small>${x.reason ? `<small>Alasan: ${esc(x.reason)}</small>` : ""}</div><button class="sx-btn sx-line sx-sm" type="button" data-act="pa-proof" data-p="${esc(x.id)}">${A.proof.pid === x.id && A.proof.data ? "Sembunyikan" : "Lihat"}</button></li>`).join("")}</ul>`;
  }
  function viewer(o) {
    const v = A.proof; if (v.oid !== o.id || !v.pid) return "";
    if (v.loading) return '<div class="sx-skel s" style="margin-top:10px;min-height:160px"></div>';
    if (v.err) return `<div class="sx-note warn" role="alert">${esc(v.err)}</div>`;
    if (!/^[A-Za-z0-9+/=]+$/.test(v.data || "")) return "";
    const m = v.meta || {};
    return `<figure class="sx-fig"><img class="sx-pf" id="sxa-img" src="data:image/jpeg;base64,${v.data}" alt="Bukti transfer dari pembeli (gambar tidak membuktikan dana masuk)"><figcaption>${m.w && m.h ? esc(m.w + "×" + m.h + " px") : ""}${m.bytes ? " · " + esc(Math.round(m.bytes / 1024) + " KB") : ""}${m.at ? " · diunggah " + esc(wib(m.at)) : ""}<br><b>Gambar ini bukan bukti dana masuk.</b> Cocokkan dengan mutasi rekening BCA sebelum menyetujui.</figcaption></figure>`;
  }
  function verifyForm(o) {
    const acts = o.actions || []; if (!acts.includes("approve") && !acts.includes("reject")) return "";
    const busy = !!A.busy;
    return `<div class="sx-vf"><h4>Verifikasi Pembayaran</h4>
      <p class="sx-hint">Total pesanan: <b>${esc(idr(o.totalIdr) || "")}</b>. Isi jumlah yang <b>benar-benar tercatat masuk</b> di mutasi rekening untuk pesanan ini. Kurang dari total → tidak bisa disetujui; lebih → disetujui dan ditandai untuk diperiksa.</p>
      <div class="sx-fl"><label for="sxa-recv">Jumlah diterima di rekening (Rp)</label><input id="sxa-recv" type="text" inputmode="numeric" autocomplete="off" placeholder="mis. ${esc(String(o.totalIdr))}" value="${esc(A.f.recv)}"><button class="sx-btn sx-ghost sx-sm" type="button" data-act="pa-fill" style="margin-top:6px;align-self:flex-start">Sama dengan total</button></div>
      <div class="sx-cta" style="flex-direction:row;gap:10px"><button class="sx-btn sx-gold" type="button" data-act="pa-approve" style="flex:1"${busy ? " disabled" : ""}>${A.busy === "approve" ? "Memproses…" : "Setujui"}</button><button class="sx-btn sx-dng" type="button" data-act="pa-reject" style="flex:1"${busy ? " disabled" : ""}>${A.busy === "reject" ? "Memproses…" : "Tolak"}</button></div></div>`;
  }
  function fulfil(o) {
    const acts = o.actions || [], busy = !!A.busy; let h = "";
    if (acts.includes("processing")) h += `<button class="sx-btn sx-line sx-blk" type="button" data-act="pa-adv" data-to="processing"${busy ? " disabled" : ""}>Tandai Diproses</button>`;
    if (acts.includes("shipped")) h += `<div class="sx-vf"><h4>Tandai Dikirim</h4><p class="sx-hint">Isi data pengiriman yang <b>sebenarnya</b>. Nomor resi boleh kosong bila belum ada; pembeli hanya melihat apa yang Anda isi (tanpa tautan pelacakan buatan).</p>
      <div class="sx-fl"><label for="sxa-courier">Kurir / metode pengiriman</label><input id="sxa-courier" type="text" maxlength="40" autocomplete="off" value="${esc(A.f.courier)}"></div>
      <div class="sx-fl"><label for="sxa-resi">Nomor resi (opsional)</label><input id="sxa-resi" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" value="${esc(A.f.resi)}"></div>
      <button class="sx-btn sx-line sx-blk" type="button" data-act="pa-adv" data-to="shipped" style="margin-top:10px"${busy ? " disabled" : ""}>${ic("truck")}Tandai Dikirim</button></div>`;
    if (acts.includes("completed")) h += `<button class="sx-btn sx-gold sx-blk" type="button" data-act="pa-adv" data-to="completed"${busy ? " disabled" : ""}>Tandai Selesai</button>`;
    return h;
  }
  function panel(o) {
    const acts = o.actions || [], busy = !!A.busy, pay = o.payment || {}; let h = "";
    if (o.reviewFlag) {
      const rv = o.review || {};
      h += `<div class="sx-note warn" role="alert"><b>Perlu diperiksa admin.</b><br>${esc(REVIEW[rv.reason] || "Ada catatan yang perlu diperiksa.")}${acts.includes("resolve") ? `<div class="sx-fl" style="margin-top:10px"><label for="sxa-note">Catatan pemeriksaan (wajib, 3–200 karakter)</label><input id="sxa-note" type="text" maxlength="200" autocomplete="off" value="${esc(A.f.note)}"></div><button class="sx-btn sx-ghost sx-sm" type="button" data-act="pa-resolve" style="margin-top:8px"${busy ? " disabled" : ""}>Tandai Selesai Diperiksa</button>` : ""}</div>`;
    } else if (o.review && o.review.resolved) h += `<div class="sx-note">Pemeriksaan selesai ${esc(wib(o.review.resolved.at))}: ${esc(o.review.resolved.note)}</div>`;
    h += `<section class="sx-pay adm" aria-labelledby="sxa-h"><h3 id="sxa-h">${ic("shield")}Pembayaran</h3>
      <dl class="sx-acc">${`<div><dt>Status bukti</dt><dd>${esc(PST[pay.status] || pay.status || "—")}</dd></div>`}<div><dt>Total</dt><dd><b>${esc(idr(o.totalIdr) || "")}</b></dd></div>${pay.receivedIdr != null ? `<div><dt>Diterima</dt><dd>${esc(idr(pay.receivedIdr))}</dd></div>` : ""}${o.expiresAt && (o.status === "pending_payment" || o.status === "rejected") ? `<div><dt>Batas bayar</dt><dd>${esc(wib(o.expiresAt))}${o.overdue ? " <b class=\"sx-late\">(lewat; menunggu sapuan sistem)</b>" : ""}</dd></div>` : ""}</dl>`;
    if (o.payTo) h += `<p class="sx-hint">Rekening pada pesanan ini (snapshot): BCA <b class="sx-mono">${esc(o.payTo.number)}</b> a.n. ${esc(o.payTo.name)}</p>`;
    h += proofRows(o) + viewer(o) + verifyForm(o);
    if (A.err) h += `<div class="sx-note warn" role="alert">${esc(A.err)}</div>`;
    h += "</section>";
    const f = fulfil(o);
    if (f) h += `<section class="sx-pay adm"><h3>${ic("truck")}Penyelesaian Pesanan</h3><div class="sx-cta" style="margin-top:8px">${f}</div></section>`;
    let ex = "";
    if (acts.includes("reopen")) ex += `<button class="sx-btn sx-line sx-blk" type="button" data-act="pa-reopen"${busy ? " disabled" : ""}>Buka Kembali Pesanan (bukti terlambat)</button>`;
    if (acts.includes("cancel")) ex += `<button class="sx-btn sx-dng sx-blk" type="button" data-act="pa-cancel"${busy ? " disabled" : ""}>${A.busy === "cancel" ? "Membatalkan…" : "Batalkan Pesanan (Admin)"}</button>`;
    if (ex) h += `<div class="sx-cta">${ex}</div>`;
    return h;
  }
  function ents(o) {
    const l = Array.isArray(o.ents) ? o.ents : []; if (!l.length) return "";
    const paid = ["paid", "processing", "shipped", "completed"].includes(o.status), busy = !!A.busy;
    return `<div class="sx-sec" style="margin-top:16px"><h3 style="font-size:17px">Hak Akses (digital / Academy / membership)</h3></div><div class="sx-cl">${l.map(e => `<div class="sx-ci sm"><div class="sx-m"><b>${esc(e.name)}</b>${e.variantLabel ? `<span class="sx-vl">${esc(e.variantLabel)}</span>` : ""}<small>${esc(KIND[e.kind] || "Produk digital")} · <b class="sx-es ${esc(e.status)}">${esc(e.statusLabel)}</b></small>${e.note ? `<small>Catatan: ${esc(e.note)}</small>` : ""}${e.revokedReason ? `<small>Dicabut: ${esc(e.revokedReason)}</small>` : ""}
      <div class="sx-acts2">${e.status === "pending" && paid ? `<button class="sx-btn sx-line sx-sm" type="button" data-act="pa-grant" data-id="${esc(e.id)}"${busy ? " disabled" : ""}>Tandai Aktif</button>` : ""}${e.status !== "revoked" ? `<button class="sx-btn sx-ghost sx-sm" type="button" data-act="pa-revoke" data-id="${esc(e.id)}"${busy ? " disabled" : ""}>Cabut</button>` : ""}</div></div></div>`).join("")}</div>
      <p class="sx-hint">“Tandai Aktif” hanya mencatat bahwa Anda sudah memenuhi/mengirim akses ke pembeli di luar aplikasi. Hosting berkas unduhan belum tersedia; aplikasi tidak mengirim berkas apa pun.</p>`;
  }
  function timeline(o) {
    const h = Array.isArray(o.history) ? o.history : []; if (!h.length) return "";
    return `<div class="sx-sec" style="margin-top:16px"><h3 style="font-size:17px">Riwayat Status</h3></div><ol class="sx-tl">${h.slice().reverse().map(x => `<li><b>${esc(x.label)}</b><small>${esc(wib(x.at))} · ${x.by === "admin" ? "admin" + (x.uid ? " " + esc(String(x.uid).slice(0, 6)) + "…" : "") : x.by === "system" ? "sistem" : "pembeli"}</small>${x.note ? `<span>${esc(x.note)}</span>` : ""}</li>`).join("")}</ol>`;
  }

  /* ---------- aksi ---------- */
  function fail(e, o) {
    A.err = e.message || "Gagal."; ctx.toast(A.err);
    if (["bad_transition", "proof_changed", "conflict", "not_cancellable", "not_found", "stock_short"].includes(e.code) && o && e.code !== "stock_short") ctx.or().loadAdmOrder(o.id);
  }
  // Jalankan satu aksi admin: tandai sibuk, panggil server, perbarui detail & daftar (status baru dari JAWABAN SERVER), lalu gambar ulang.
  async function run(kind, action, body, okMsg, o, stale) {
    if (A.busy) return; A.busy = kind; A.err = ""; const g = S.gen, id = o.id; repaint();
    try {
      const r = await ctx.call(action, body); if (g !== S.gen) return;
      ctx.py().sync(r.now); A.f = blank(); ctx.or().setAdm(r.order); if (cur().id === id) cur().order = r.order;
      if (kind === "approve" || kind === "reject") A.proof = { oid: "", pid: "", loading: false, data: "", err: "", meta: null };
      if (stale) ctx.stale(); ctx.toast(r.dup ? "Sudah dilakukan sebelumnya (tidak ada perubahan)." : okMsg);
    } catch (e) { if (g !== S.gen) return; fail(e, o); }
    finally { if (g === S.gen) { A.busy = ""; repaint(); } }
  }
  async function viewProof(pid) {
    const o = order(); if (!o) return; const v = A.proof;
    if (v.oid === o.id && v.pid === pid && (v.data || v.loading)) { A.proof = { oid: "", pid: "", loading: false, data: "", err: "", meta: null }; repaint(); return; }
    A.proof = { oid: o.id, pid, loading: true, data: "", err: "", meta: null }; const g = S.gen; repaint();
    try { const r = await ctx.call("adminProof", { id: o.id, proofId: pid }); if (g !== S.gen) return; A.proof = { oid: o.id, pid, loading: false, data: typeof r.data === "string" ? r.data : "", err: "", meta: r.proof || null }; }
    catch (e) { if (g !== S.gen) return; A.proof = { oid: o.id, pid, loading: false, data: "", err: e.message, meta: null }; }
    finally { if (g === S.gen) repaint(); }
  }
  async function approve() {
    const o = order(); if (!o || A.busy || !o.payment || !o.payment.proofId) return;
    const n = parseIdr(A.f.recv);
    if (n === null || n < 1) { A.err = "Isi jumlah yang diterima sebagai angka bulat Rupiah (mis. 165000 atau 165.000)."; repaint(); focus("sxa-recv"); return; }
    if (n < o.totalIdr) { A.err = `Jumlah diterima (${idr(n)}) kurang dari total (${idr(o.totalIdr)}). Pesanan tidak bisa disetujui; tolak bukti dengan alasan atau hubungi pembeli.`; repaint(); return; }
    const dig = (o.items || []).some(i => i.fulfillment !== "physical");
    if (!(await ctx.confirmBox({ title: "Setujui pembayaran ini?", text: `${o.no}\nTotal ${idr(o.totalIdr)} · diterima ${idr(n)}${n > o.totalIdr ? "\nLebih bayar: pesanan ditandai untuk diperiksa." : ""}\nPastikan dana BENAR-BENAR masuk di mutasi rekening BCA. Setelah disetujui pesanan berstatus Dibayar${dig ? " dan hak akses digital dibuat (menunggu pemenuhan Anda)" : ""}. Tercatat di audit.`, ok: "Ya, Setujui" }))) return;
    await run("approve", "adminPayApprove", { id: o.id, proofId: o.payment.proofId, receivedIdr: n }, "Pembayaran disetujui. Pesanan berstatus Dibayar.", o, false);
  }
  async function reject() {
    const o = order(); if (!o || A.busy || !o.payment || !o.payment.proofId) return;
    const reason = await ctx.confirmBox({ title: "Tolak bukti transfer?", text: `${o.no}\nPembeli melihat alasan ini dan boleh mengunggah bukti baru. Bukti lama tetap tersimpan.`, ok: "Tolak Bukti", danger: true, ask: { label: "Alasan penolakan (wajib, 3–200 karakter)", max: 200 } });
    if (reason === null || reason === false) return;
    if (!reasonOk(reason)) { A.err = "Alasan penolakan wajib diisi (3–200 karakter)."; repaint(); ctx.toast(A.err); return; }
    await run("reject", "adminPayReject", { id: o.id, proofId: o.payment.proofId, reason: reason.trim() }, "Bukti ditolak. Pembeli diminta mengunggah ulang.", o, false);
  }
  async function advance(to) {
    const o = order(); if (!o || A.busy) return; const body = { id: o.id, to };
    if (to === "shipped") {
      const c = A.f.courier.trim(), r = A.f.resi.trim();
      if (c.length < 2 || c.length > 40) { A.err = "Isi kurir / metode pengiriman (2–40 karakter)."; repaint(); focus("sxa-courier"); return; }
      if (r && (r.length < 4 || r.length > 40 || !/^[A-Za-z0-9._\/-]+$/.test(r))) { A.err = "Nomor resi 4–40 karakter: huruf, angka, titik, garis miring, strip."; repaint(); focus("sxa-resi"); return; }
      body.courier = c; if (r) body.trackingNo = r;
    }
    const t = { processing: "Tandai pesanan Diproses?", shipped: "Tandai pesanan Dikirim?", completed: "Tandai pesanan Selesai?" }[to];
    if (!(await ctx.confirmBox({ title: t, text: `${o.no}\nPembeli akan melihat status baru${to === "shipped" ? " beserta kurir" + (body.trackingNo ? " dan nomor resi" : "") + " yang Anda isi" : ""}. Tercatat di audit.`, ok: "Ya, Lanjutkan" }))) return;
    await run("adv", "adminOrderAdvance", body, "Status pesanan diperbarui.", o, false);
  }
  async function cancel() {
    const o = order(); if (!o || A.busy) return; const money = o.payment && (o.payment.status === "pending" || o.payment.status === "approved");
    const reason = await ctx.confirmBox({ title: "Batalkan pesanan ini (admin)?", text: `${o.no}\nStok yang ditahan dikembalikan. Pembeli melihat status Dibatalkan beserta alasan.${money ? "\nAda bukti/pembayaran tercatat: catatan TIDAK dihapus, pesanan ditandai untuk diperiksa (dana perlu dikembalikan manual bila sudah masuk)." : ""}`, ok: "Batalkan Pesanan", danger: true, ask: { label: money ? "Alasan (wajib, 3–200 karakter)" : "Alasan (opsional, maks 200 karakter)", max: 200 } });
    if (reason === null || reason === false) return;
    const rs = typeof reason === "string" ? reason.trim() : "";
    if ((money || rs) && !reasonOk(rs)) { A.err = "Alasan 3–200 karakter" + (money ? " wajib diisi karena ada pembayaran/bukti." : "."); repaint(); ctx.toast(A.err); return; }
    await run("cancel", "adminOrderCancel", rs ? { id: o.id, reason: rs } : { id: o.id }, "Pesanan dibatalkan.", o, true);
  }
  async function reopen() {
    const o = order(); if (!o || A.busy) return;
    const note = await ctx.confirmBox({ title: "Buka kembali pesanan?", text: `${o.no}\nHanya bila dana benar-benar masuk. Stok ditahan lagi (gagal bila stok sudah habis). Pesanan kembali ke Menunggu Verifikasi dan harus disetujui seperti biasa.`, ok: "Buka Kembali", ask: { label: "Catatan (wajib, 3–200 karakter)", max: 200 } });
    if (note === null || note === false) return;
    if (!reasonOk(note)) { A.err = "Catatan wajib diisi (3–200 karakter)."; repaint(); ctx.toast(A.err); return; }
    await run("reopen", "adminOrderReopen", { id: o.id, note: note.trim() }, "Pesanan dibuka kembali (Menunggu Verifikasi).", o, true);
  }
  async function resolve() {
    const o = order(); if (!o || A.busy) return; const n = A.f.note.trim();
    if (!reasonOk(n)) { A.err = "Catatan pemeriksaan wajib diisi (3–200 karakter)."; repaint(); focus("sxa-note"); return; }
    await run("resolve", "adminReviewResolve", { id: o.id, note: n }, "Pemeriksaan ditandai selesai.", o, false);
  }
  async function entAct(kind, id) {
    const o = order(); if (!o || A.busy) return; const e = (o.ents || []).find(x => x.id === id); if (!e) return;
    let body, action, msg;
    if (kind === "grant") {
      const note = await ctx.confirmBox({ title: "Tandai hak akses aktif?", text: `${e.name}\nCatat bahwa Anda sudah memenuhi/mengirim akses ini ke pembeli (di luar aplikasi). Aplikasi tidak mengirim berkas apa pun.`, ok: "Tandai Aktif", ask: { label: "Catatan pemenuhan (opsional, maks 200)", max: 200 } });
      if (note === null || note === false) return; body = { id }; if (typeof note === "string" && note.trim()) body.note = note.trim(); action = "adminEntGrant"; msg = "Hak akses ditandai aktif.";
    } else {
      const reason = await ctx.confirmBox({ title: "Cabut hak akses?", text: `${e.name}\nTidak bisa diaktifkan lagi (buat pesanan baru bila perlu).`, ok: "Cabut", danger: true, ask: { label: "Alasan (wajib, 3–200 karakter)", max: 200 } });
      if (reason === null || reason === false) return; if (!reasonOk(reason)) { A.err = "Alasan wajib diisi (3–200 karakter)."; repaint(); ctx.toast(A.err); return; }
      body = { id, reason: reason.trim() }; action = "adminEntRevoke"; msg = "Hak akses dicabut.";
    }
    A.busy = "ent"; A.err = ""; const g = S.gen; repaint();
    try { const r = await ctx.call(action, body); if (g !== S.gen) return; ctx.toast(r.dup ? "Tidak ada perubahan." : msg); await ctx.or().loadAdmOrder(o.id); }
    catch (er) { if (g !== S.gen) return; fail(er, o); }
    finally { if (g === S.gen) { A.busy = ""; repaint(); } }
  }
  const focus = id => { const e = S.root && S.root.querySelector("#" + id); if (e) { try { e.focus(); } catch {} } };

  /* ---------- peristiwa ---------- */
  function act(a, t) {
    switch (a) {
      case "pa-proof": viewProof(t.dataset.p); return true;
      case "pa-fill": { const o = order(); if (o) { A.f.recv = String(o.totalIdr); repaint(); } return true; }
      case "pa-approve": approve(); return true;
      case "pa-reject": reject(); return true;
      case "pa-adv": advance(t.dataset.to); return true;
      case "pa-cancel": cancel(); return true;
      case "pa-reopen": reopen(); return true;
      case "pa-resolve": resolve(); return true;
      case "pa-grant": entAct("grant", t.dataset.id); return true;
      case "pa-revoke": entAct("revoke", t.dataset.id); return true;
    }
    return false;
  }
  function onInput(e) {
    const id = e.target && e.target.id; if (!id || !id.startsWith("sxa-")) return false;
    const k = { "sxa-recv": "recv", "sxa-note": "note", "sxa-courier": "courier", "sxa-resi": "resi" }[id]; if (k) A.f[k] = e.target.value; return true;
  }
  function reset() { resetFor(""); }
  return { panel, ents, timeline, act, onInput, resetFor, reset };
}
