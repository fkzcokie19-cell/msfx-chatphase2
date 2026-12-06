// MSFX STORE 2.0 (Stage 4) — pengaturan toko untuk ADMIN: (1) rekening BCA resmi untuk transfer manual + batas jam bayar (hanya FOUNDER yang boleh MENYIMPAN; ADMIN hanya melihat),
// (2) opsi ongkos kirim datar (ADMIN/FOUNDER). TIDAK ADA nilai bawaan: kosong sampai admin mengisi. Validasi final & otorisasi di SERVER; layar ini hanya formulir.
import { esc, ic, wib } from "./st-util.js";

const P0 = () => ({ cfg: null, loading: false, err: null, f: null, busy: false, msg: "", errs: {} });
const S0 = () => ({ cfg: null, loading: false, err: null, rows: null, busy: false, msg: "", errs: {}, top: "" });
const rowOf = o => ({ id: o.id || "", label: o.label || "", fee: String(o.feeIdr == null ? "" : o.feeIdr), note: o.note || "", active: o.active !== false });

export function createSetup(ctx) {
  const { S } = ctx;
  const U = S.su = { pay: P0(), ship: S0() };
  const repaint = v => { if (ctx.top().v === v) ctx.paint("keep"); };   // paint("keep"): layar formulir (paycfg/shipcfg) dikecualikan dari gambar-ulang latar belakang, jadi gambar ulang akibat aksi sendiri harus memaksa

  /* ---------- rekening BCA ---------- */
  async function loadPay(force) {
    const p = U.pay; if (p.loading) return; if (p.cfg && !force) return;
    p.loading = true; p.err = null; const g = S.gen; repaint("paycfg");
    try { const r = await ctx.call("adminPayCfg", {}); if (g !== S.gen) return; p.cfg = r.cfg; p.f = { number: r.cfg.number || "", name: r.cfg.name || "", branch: r.cfg.branch || "", note: r.cfg.note || "", hours: String(r.cfg.deadlineHours || 24) }; p.errs = {}; p.msg = ""; }
    catch (e) { if (g !== S.gen) return; p.err = { code: e.code, msg: e.message, stage: e.stage }; }
    finally { if (g === S.gen) { p.loading = false; repaint("paycfg"); } }
  }
  const fl = (id, label, inner, hint, err) => `<div class="sx-fl"><label for="${id}">${label}</label>${inner}${hint ? `<small>${hint}</small>` : ""}<small class="sx-err" role="alert">${esc(err || "")}</small></div>`;
  function payBody() {
    const p = U.pay;
    if (p.err && !p.cfg) return ctx.errState(p.err, "su-pay-retry");
    if (!p.cfg) return '<div class="sx-skel s" style="margin-top:14px;min-height:160px"></div><div class="sx-skel s" style="margin-top:10px;min-height:160px"></div>';
    const c = p.cfg, f = p.f, ro = !c.canEdit;
    let h = `<div class="sx-note"><b>Rekening untuk transfer manual.</b> Data ini <b>ditampilkan ke pembeli</b> pada pesanan baru (disimpan sebagai snapshot di pesanan). Isi hanya rekening <b>BCA resmi Admin MSFX</b>. Aplikasi tidak menyediakan nomor rekening bawaan.</div>`;
    h += c.ready ? `<div class="sx-note ok" role="status">${ic("check")}<span><b>Siap.</b> BCA ${esc(c.number)} a.n. ${esc(c.name)} · batas bayar ${c.deadlineHours} jam${c.updatedAt ? " · diubah " + esc(wib(c.updatedAt)) : ""}.</span></div>` : '<div class="sx-note warn" role="status"><b>Belum dikonfigurasi.</b> Selama kosong, pembeli <b>tidak bisa membuat pesanan</b> (pembayaran belum tersedia).</div>';
    if (ro) return h + '<div class="sx-note">Hanya <b>FOUNDER</b> yang dapat mengubah rekening pembayaran. Anda dapat melihat konfigurasi saat ini.</div>';
    h += `<form id="sxu-pay" novalidate autocomplete="off"><div class="sx-fm">`;
    h += fl("sxu-number", "Nomor rekening BCA", `<input id="sxu-number" name="number" type="text" inputmode="numeric" autocomplete="off" maxlength="30" value="${esc(f.number)}" aria-invalid="${p.errs.number ? "true" : "false"}">`, "6–20 digit angka. Spasi/strip diabaikan. Ketik ulang dengan teliti.", p.errs.number);
    h += fl("sxu-name", "Nama pemilik rekening", `<input id="sxu-name" name="name" type="text" maxlength="60" autocomplete="off" value="${esc(f.name)}" aria-invalid="${p.errs.name ? "true" : "false"}">`, "Sesuai buku tabungan.", p.errs.name);
    h += fl("sxu-branch", "Cabang (opsional)", `<input id="sxu-branch" name="branch" type="text" maxlength="60" autocomplete="off" value="${esc(f.branch)}">`, "", p.errs.branch);
    h += fl("sxu-hours", "Batas waktu pembayaran (jam)", `<input id="sxu-hours" name="hours" type="text" inputmode="numeric" maxlength="3" autocomplete="off" value="${esc(f.hours)}" aria-invalid="${p.errs.deadlineHours ? "true" : "false"}">`, "1–168. Bawaan 24 jam sejak pesanan dibuat (waktu server). Berlaku untuk pesanan BARU.", p.errs.deadlineHours);
    h += fl("sxu-note", "Catatan untuk pembeli (opsional)", `<textarea id="sxu-note" name="note" rows="2" maxlength="300">${esc(f.note)}</textarea>`, "Mis. petunjuk berita transfer. Maks 300 karakter.", p.errs.note);
    h += `</div><div class="sx-note warn" role="alert" ${p.msg ? "" : "hidden"}>${esc(p.msg)}</div><div class="sx-cta"><button class="sx-btn sx-gold sx-blk" type="submit"${p.busy ? " disabled" : ""}>${p.busy ? "Menyimpan…" : c.ready ? "Simpan Perubahan" : "Simpan Rekening"}</button></div><p class="sx-hint">Perubahan tidak mengubah instruksi pada pesanan yang sudah dibuat. Tercatat di audit (nomor dimasker).</p></form>`;
    return h;
  }
  async function savePay() {
    const p = U.pay, c = p.cfg; if (!c || p.busy || !c.canEdit) return; const f = p.f, errs = {};
    const no = String(f.number).replace(/[\s-]/g, ""); if (!/^[0-9]{6,20}$/.test(no)) errs.number = "Nomor rekening harus 6–20 digit angka.";
    if (f.name.trim().length < 2 || f.name.trim().length > 60) errs.name = "Nama pemilik 2–60 karakter.";
    const hrs = /^[0-9]{1,3}$/.test(String(f.hours).trim()) ? +f.hours : NaN; if (!(hrs >= 1 && hrs <= 168)) errs.deadlineHours = "Batas waktu 1–168 jam (bilangan bulat).";
    if (Object.keys(errs).length) { p.errs = errs; p.msg = "Periksa kolom yang ditandai."; repaint("paycfg"); return; }
    if (!(await ctx.confirmBox({ title: "Simpan rekening pembayaran?", text: `BCA ${no}\na.n. ${f.name.trim()}\nBatas bayar ${hrs} jam.\nPembeli akan melihat data ini pada pesanan baru. Pastikan benar-benar rekening resmi Admin MSFX.`, ok: "Ya, Simpan" }))) return;
    p.busy = true; p.msg = ""; p.errs = {}; const g = S.gen; repaint("paycfg");
    try {
      const r = await ctx.call("adminPayCfgSave", { expectV: c.v, cfg: { number: no, name: f.name.trim(), branch: f.branch.trim(), note: f.note.trim(), deadlineHours: hrs } }); if (g !== S.gen) return;
      p.cfg = r.cfg; p.f = { number: r.cfg.number, name: r.cfg.name, branch: r.cfg.branch || "", note: r.cfg.note || "", hours: String(r.cfg.deadlineHours) }; ctx.toast("Rekening pembayaran disimpan.");
    } catch (e) {
      if (g !== S.gen) return; p.msg = e.message || "Gagal menyimpan.";
      if (e.field) p.errs[e.field] = e.message; if (e.code === "conflict") { ctx.toast(e.message); loadPay(true); }
    } finally { if (g === S.gen) { p.busy = false; repaint("paycfg"); } }
  }

  /* ---------- ongkos kirim ---------- */
  async function loadShip(force) {
    const s = U.ship; if (s.loading) return; if (s.cfg && !force) return;
    s.loading = true; s.err = null; const g = S.gen; repaint("shipcfg");
    try { const r = await ctx.call("adminShipCfg", {}); if (g !== S.gen) return; s.cfg = r.cfg; s.rows = r.cfg.options.map(rowOf); s.errs = {}; s.top = ""; }
    catch (e) { if (g !== S.gen) return; s.err = { code: e.code, msg: e.message, stage: e.stage }; }
    finally { if (g === S.gen) { s.loading = false; repaint("shipcfg"); } }
  }
  function shipBody() {
    const s = U.ship;
    if (s.err && !s.cfg) return ctx.errState(s.err, "su-ship-retry");
    if (!s.cfg) return '<div class="sx-skel s" style="margin-top:14px;min-height:160px"></div>';
    let h = '<div class="sx-note"><b>Ongkos kirim datar per opsi.</b> Diisi admin; <b>tidak ada tarif bawaan</b> dan tidak ada ongkir gratis yang diasumsikan. Isi 0 hanya bila memang gratis/ambil di tempat. Berlaku untuk pesanan BARU berisi barang fisik/campuran; total dihitung ulang server. Aplikasi ini <b>tidak</b> terhubung ke tarif kurir mana pun.</div>';
    h += s.cfg.options.length ? `<div class="sx-note ok" role="status">${ic("check")}<span><b>Siap.</b> ${s.cfg.options.filter(o => o.active).length} opsi aktif.</span></div>` : '<div class="sx-note warn" role="status"><b>Belum dikonfigurasi.</b> Selama kosong, pesanan berisi barang fisik tidak bisa dibuat (produk digital tidak terpengaruh).</div>';
    h += `<form id="sxu-ship" novalidate autocomplete="off">`;
    h += s.rows.map((r, i) => `<div class="sx-vr" data-i="${i}"><div class="sx-fl"><label for="sxu-sl-${i}">Nama opsi ${i + 1}</label><input id="sxu-sl-${i}" data-k="label" data-i="${i}" type="text" maxlength="40" autocomplete="off" value="${esc(r.label)}" placeholder="mis. Kurir reguler"></div>
      <div class="sx-fl"><label for="sxu-sf-${i}">Tarif (Rp, bilangan bulat)</label><input id="sxu-sf-${i}" data-k="fee" data-i="${i}" type="text" inputmode="numeric" maxlength="9" autocomplete="off" value="${esc(r.fee)}" placeholder="mis. 15000"></div>
      <div class="sx-fl"><label for="sxu-sn-${i}">Catatan (opsional)</label><input id="sxu-sn-${i}" data-k="note" data-i="${i}" type="text" maxlength="100" autocomplete="off" value="${esc(r.note)}"></div>
      <label class="sx-ck"><input type="checkbox" data-k="active" data-i="${i}"${r.active ? " checked" : ""}> Aktif (ditawarkan ke pembeli)</label>
      <small class="sx-err" role="alert">${esc(s.errs[i] || "")}</small><button class="sx-btn sx-ghost sx-sm" type="button" data-act="su-ship-del" data-i="${i}">${ic("trash")}Hapus opsi</button></div>`).join("");
    h += `<button class="sx-btn sx-line sx-sm sx-blk" type="button" data-act="su-ship-add" style="margin-top:12px"${s.rows.length >= 10 ? " disabled" : ""}>${ic("plus")}Tambah Opsi (${s.rows.length}/10)</button>`;
    h += `<div class="sx-note warn" role="alert" ${s.top ? "" : "hidden"}>${esc(s.top)}</div><div class="sx-cta"><button class="sx-btn sx-gold sx-blk" type="submit"${s.busy ? " disabled" : ""}>${s.busy ? "Menyimpan…" : "Simpan Ongkos Kirim"}</button></div><p class="sx-hint">Perubahan tidak mengubah ongkir pada pesanan yang sudah dibuat. Opsi yang dihapus tidak bisa dipilih lagi oleh keranjang lama.</p></form>`;
    return h;
  }
  async function saveShip() {
    const s = U.ship, c = s.cfg; if (!c || s.busy) return; const errs = {}, seen = new Set(), options = [];
    s.rows.forEach((r, i) => {
      const label = r.label.trim(), fee = /^[0-9]{1,8}$/.test(r.fee.trim()) ? +r.fee.trim() : NaN;
      if (label.length < 2 || label.length > 40) errs[i] = "Nama opsi 2–40 karakter."; else if (seen.has(label.toLowerCase())) errs[i] = "Nama opsi sama dengan opsi lain."; else if (!Number.isInteger(fee) || fee < 0 || fee > 10000000) errs[i] = "Tarif harus bilangan bulat 0–10.000.000."; else if (r.note.trim().length > 100) errs[i] = "Catatan maks 100 karakter.";
      seen.add(label.toLowerCase()); const o = { label, feeIdr: fee, note: r.note.trim(), active: r.active }; if (r.id) o.id = r.id; options.push(o);
    });
    if (Object.keys(errs).length) { s.errs = errs; s.top = "Periksa opsi yang ditandai."; repaint("shipcfg"); return; }
    if (!options.length && c.options.length && !(await ctx.confirmBox({ title: "Kosongkan semua opsi ongkir?", text: "Pembeli tidak akan bisa membuat pesanan berisi barang fisik sampai Anda mengisi opsi lagi.", ok: "Ya, Kosongkan", danger: true }))) return;
    s.busy = true; s.top = ""; s.errs = {}; const g = S.gen; repaint("shipcfg");
    try { const r = await ctx.call("adminShipCfgSave", { expectV: c.v, options }); if (g !== S.gen) return; s.cfg = r.cfg; s.rows = r.cfg.options.map(rowOf); ctx.toast("Ongkos kirim disimpan."); }
    catch (e) { if (g !== S.gen) return; s.top = e.message || "Gagal menyimpan."; if (e.code === "conflict") { ctx.toast(e.message); loadShip(true); } }
    finally { if (g === S.gen) { s.busy = false; repaint("shipcfg"); } }
  }

  /* ---------- peristiwa ---------- */
  function act(a, t) {
    switch (a) {
      case "su-pay": ctx.nav("paycfg"); loadPay(true); return true;
      case "su-ship": ctx.nav("shipcfg"); loadShip(true); return true;
      case "su-pay-retry": loadPay(true); return true;
      case "su-ship-retry": loadShip(true); return true;
      case "su-ship-add": if (U.ship.rows && U.ship.rows.length < 10) { U.ship.rows.push(rowOf({})); U.ship.rows[U.ship.rows.length - 1].active = true; ctx.paint("keep"); } return true;
      case "su-ship-del": if (U.ship.rows) { U.ship.rows.splice(+t.dataset.i, 1); U.ship.errs = {}; ctx.paint("keep"); } return true;
    }
    return false;
  }
  function onInput(e) {
    const t = e.target, id = (t && t.id) || ""; if (!id.startsWith("sxu-")) return false;
    if (U.pay.f && ["sxu-number", "sxu-name", "sxu-branch", "sxu-hours", "sxu-note"].includes(id)) { U.pay.f[id.slice(4)] = t.value; return true; }
    if (U.ship.rows && t.dataset && t.dataset.k) { const r = U.ship.rows[+t.dataset.i]; if (r) r[t.dataset.k] = t.type === "checkbox" ? t.checked : t.value; return true; }
    return false;
  }
  function onSubmit(e) {
    const id = e.target && e.target.id;
    if (id === "sxu-pay") { e.preventDefault(); savePay(); return true; }
    if (id === "sxu-ship") { e.preventDefault(); saveShip(); return true; }
    return false;
  }
  function reset() { U.pay = P0(); U.ship = S0(); }
  return { payBody, shipBody, act, onInput, onSubmit, reset, loadPay, loadShip };
}
