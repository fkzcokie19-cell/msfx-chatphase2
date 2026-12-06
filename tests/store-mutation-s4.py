# Uji MUTASI MSFX Store 2.0 (Stage 4: transfer manual BCA, bukti transfer, verifikasi admin, kedaluwarsa, ongkos kirim): merusak kode SATU PER SATU pada salinan project,
# lalu memastikan tes yang relevan GAGAL (mutasi "terdeteksi"). Tujuan: membuktikan tes tidak lulus secara hampa. Mutasi yang LOLOS (tes tetap hijau) = celah tes -> exit code 1.
# Jalankan dari root project: python3 tests/store-mutation-s4.py
#   ONLY=B,U  memilih kelompok (B = backend/tiruan Firestore, U = UI/Chromium);  M=B1,U3  memilih nomor;  DRY=1  hanya memeriksa bahwa semua pola mutasi unik/ada (tanpa menjalankan tes).
# Salinan ada di direktori sementara; file project asli TIDAK diubah. (Mutasi ganda = dua penjaga independen dilepas bersamaan.)
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ONLY = set((os.environ.get('ONLY') or 'B,U').split(',')); PICK = set(filter(None, (os.environ.get('M') or '').split(','))); DRY = os.environ.get('DRY') == '1'
BP = 'node tests/store-pay.test.js'
def ui(only): return f'ONLY={only} python3 tests/store-pay-ui.test.py'
PAYS, PAYL = 'netlify/lib/st-pay-store.js', 'netlify/lib/st-pay.js'
MUT = [
 # ---- B: backend (tes: store-pay.test.js, Firestore & identitas TIRUAN; handler ASLI) ----
 ('B1', 'approve: jumlah diterima kurang dari total tetap disetujui', PAYS, 'if (p.receivedIdr < o.totalIdr) throw new StErr(409, "amount_short"', 'if (false) throw new StErr(409, "amount_short"', BP),
 ('B2', 'approve: mesin status dilewati (pesanan apa pun bisa di-"paid"-kan)', PAYS, 'PY.needMove(o, "paid", "admin");', '', BP),
 ('B3', 'approve: bukti milik PESANAN LAIN diterima (pengikatan bukti-ke-pesanan dihapus)', PAYS, 'PY.needMove(o, "paid", "admin");\n    if (!pr || pr.oid !== id ||', 'PY.needMove(o, "paid", "admin");\n    if (!pr ||', BP),
 ('B4', 'approve ganda tidak idempoten (jalur dup dihapus)', PAYS, 'if (PY.PAID.includes(o.status) && PY.pstat(o) === "approved" && o.payment.proofId === proofId) return { dup: true', 'if (false) return { dup: true', BP),
 ('B5', 'approve: lebih bayar tidak ditandai untuk diperiksa admin', PAYS, 'if (over) { patch.reviewFlag = true; patch.review = { reason: "overpaid", at: now }; }', 'if (over) { }', BP),
 ('B6', 'tolak: alasan penolakan tidak lagi wajib', 'netlify/functions/_impl/store.js', 'reason = PY.reasonOf(b.reason, "Alasan penolakan", "reason");', 'reason = PY.reasonOf(b.reason, "Alasan penolakan", "reason", true);', BP),
 ('B7', 'unggah bukti: pembeli bisa mengunggah ke pesanan ORANG LAIN (cek pemilik dihapus)', PAYS, 'if (!o || o.uid !== u.uid) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");\n    if (ex) {', 'if (!o) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");\n    if (ex) {', BP),
 ('B8', 'unggah bukti: gambar yang sama boleh dipakai di pesanan lain (duplikat lintas pesanan)', PAYS, 'if (ex.oid !== id) throw new StErr(409, "proof_duplicate"', 'if (false) throw new StErr(409, "proof_duplicate"', BP),
 ('B9', 'unggah bukti: gambar yang SAMA dengan bukti yang ditolak diterima lagi', PAYS, 'if (ex.status === "rejected") throw new StErr(409, "proof_rejected_same"', 'if (false) throw new StErr(409, "proof_rejected_same"', BP),
 ('B10', 'unggah bukti: batas jumlah unggahan dihapus', PAYS, 'if (n >= PY.PAY.maxProofs) throw', 'if (false) throw', BP),
 ('B11', 'bukti terlambat (pesanan sudah ditutup) tidak ditandai untuk admin', PAYS, 'if (late) { patch.reviewFlag = true; patch.review = { reason: "late_payment_proof", at: now };', 'if (late) { patch.reviewFlag = false; patch.review = { reason: "late_payment_proof", at: now };', BP),
 ('B12', 'bukti diterima TANPA memeriksa isi JPEG (inspeksi gambar dilewati)', 'netlify/functions/_impl/store.js', 'if (!info.ok) throw new StErr(400, "bad_input", PY.PROOF_ERR[info.why] || "Berkas bukti tidak valid.", "image");', '', BP),
 ('B13', 'pembatalan/kedaluwarsa tidak mengembalikan stok', PAYS, 'applyStock(w, it.vid, it.qty, +1); }', 'applyStock(w, it.vid, it.qty, 0); }', BP),
 ('B14', 'sweep: pesanan dengan bukti menunggu verifikasi / belum jatuh tempo ikut dikedaluwarsakan (periksa ulang konflik dihapus)', PAYS, 'if (!PY.OPEN.includes(o.status) || !(typeof o.dueAt === "number" && o.dueAt <= now) || PY.pstat(o) === "pending") {', 'if (false) {', BP),   # v47.1: blok skipped kini berisi pembersihan dueAt basi
 ('B15', 'pembeli dapat membatalkan sendiri setelah bukti dikirim (aturan peran di mesin status dilonggarkan)', PAYL, 'awaiting_verification: { paid: ["admin"], rejected: ["admin"], cancelled: ["admin"] },', 'awaiting_verification: { paid: ["admin"], rejected: ["admin"], cancelled: ["admin", "buyer"] },', BP),
 ('B16', 'barang digital bisa "dikirim" (aturan fisik/digital di mesin status dihapus)', PAYL, 'if (to === "shipped" && !phys) return false;', '', BP),
 ('B17', 'barang fisik bisa langsung Selesai tanpa Dikirim', PAYL, 'if (to === "completed" && phys && o.status !== "shipped") return false;', '', BP),
 ('B18', 'aksi admin pembayaran terbuka untuk member (cek peran dihapus)', 'netlify/functions/_impl/store.js', 'if (ADMIN_ACTIONS.has(action) && !C.isAdmin(u)) throw new StErr(403, "admin_only", "Hanya admin yang berwenang.");', '', BP),
 ('B19', 'ADMIN (bukan FOUNDER) boleh mengubah rekening (DUA penjaga independen dilepas)', 'netlify/functions/_impl/store.js', 'if (!C.isFounder(u)) throw new StErr(403, "founder_only", "Rekening pembayaran hanya bisa diubah oleh FOUNDER.");', '', BP, [(PAYS, 'if (u.role !== "FOUNDER") throw new StErr(403, "founder_only", "Rekening pembayaran hanya bisa diubah oleh FOUNDER.");', '')]),
 ('B20', 'hak akses digital dapat diaktifkan sebelum pembayaran disetujui', PAYS, 'if (!o || !PY.PAID.includes(o.status) || PY.pstat(o) !== "approved") throw new StErr(409, "not_paid"', 'if (false) throw new StErr(409, "not_paid"', BP),
 ('B21', 'total pesanan tidak dicocokkan dengan total yang dilihat pembeli (harga/ongkir basi lolos)', 'netlify/lib/st-store.js', 'if (total !== expectTotal) throw new StErr(409, "price_changed"', 'if (false) throw new StErr(409, "price_changed"', BP),
 ('B22', 'ongkir dianggap gratis (tarif admin diabaikan)', 'netlify/lib/st-store.js', 'fee = o.feeIdr; shipOpt = { id: o.id, label: o.label, feeIdr: o.feeIdr };', 'fee = 0; shipOpt = { id: o.id, label: o.label, feeIdr: 0 };', BP),
 ('B23', 'pesanan boleh dibuat walau rekening belum dikonfigurasi', 'netlify/lib/st-store.js', 'if (!PY.payReady(r[PAYCFG])) throw new StErr(409, "payment_not_ready"', 'if (false) throw new StErr(409, "payment_not_ready"', BP),
 ('B24', 'batas bayar bukan 24 jam / konfigurasi (tenggat tidak dihitung dari jam server)', 'netlify/lib/st-store.js', 'exp = now + PY.payHours(r[PAYCFG]) * PY.H;', 'exp = now + 7 * 86400e3;', BP),
 ('B25', 'buka kembali pesanan tanpa memeriksa stok (stok negatif)', PAYS, 'if (short.length) throw new StErr(409, "stock_short"', 'if (false) throw new StErr(409, "stock_short"', BP),
 ('B26', 'status "paid" bisa diisi dari klien: pembeli diizinkan memindahkan status (aktor buyer ke paid)', PAYL, 'awaiting_verification: { paid: ["admin"],', 'awaiting_verification: { paid: ["admin", "buyer"],', BP),
 ('B27', 'pesanan orang lain dapat dibaca lewat aksi bukti (cek pemilik dihapus)', 'netlify/functions/_impl/store.js', 'if (!d || d.uid !== u.uid || !d.payment || !d.payment.proofId) throw new StErr(404, "not_found", "Bukti tidak ditemukan.");', 'if (!d || !d.payment || !d.payment.proofId) throw new StErr(404, "not_found", "Bukti tidak ditemukan.");', BP),
 ('B28', 'jadwal penjemputan kedaluwarsa dihapus dari netlify.toml', 'netlify.toml', '[functions."store-expire"]\n  schedule = "*/15 * * * *"', '[functions."store-expire"]', BP),
 ('B29', 'v47.1 sapuan: anggaran waktu diabaikan (sapuan terjadwal bisa melewati batas 30 dtk Netlify)', PAYS, 'if (budget !== null && i > 0 && Date.now() - t0 > budget)', 'if (false)', BP),
 ('B30', 'v47.1 sapuan: anggaran habis sebelum kandidat pertama (kelaparan: tidak ada kemajuan)', PAYS, 'if (budget !== null && i > 0 && Date.now() - t0 > budget)', 'if (budget !== null && Date.now() - t0 > budget)', BP),
 ('B31', 'v47.1 kerahasiaan: jawaban API tidak lagi berheader Cache-Control: no-store (bukti/alamat bisa tersimpan di cache perantara)', 'netlify/functions/_impl/store.js', '"Cache-Control": "no-store", ', '', BP),
 ('B32', 'v47.1 kerahasiaan: header Authorization (token) ikut tercatat di log galat', 'netlify/functions/_impl/store.js', 'rc: (o && o.code) || "" }))', 'rc: (o && o.code) || "", h: String(event.headers && (event.headers.authorization || event.headers.Authorization)) }))', BP),
 # ---- U: UI (tes: store-pay-ui.test.py, Chromium + handler backend ASLI di atas Firestore tiruan) ----
 ('U1', 'UI: pernyataan "tidak diverifikasi otomatis" diganti klaim verifikasi otomatis', 'store/st-pay.js', 'Pembayaran tidak diverifikasi otomatis. Unggahan gambar saja tidak menandai pesanan lunas.', 'Pembayaran terverifikasi otomatis setelah unggah.', ui('honest,proof')),
 ('U2', 'UI: keadaan menunggu verifikasi ditampilkan sebagai terverifikasi', 'store/st-pay.js', 'Menunggu Verifikasi Admin</h3>', 'Pembayaran Terverifikasi Admin</h3>', ui('proof,admin')),
 ('U3', 'UI: setujui pembayaran tanpa dialog konfirmasi', 'store/st-payadm.js', 'if (!(await ctx.confirmBox({ title: "Setujui pembayaran ini?"', 'if (false && !(await ctx.confirmBox({ title: "Setujui pembayaran ini?"', ui('admin')),
 ('U4', 'UI: jumlah diterima kurang dari total tidak dicegah di klien', 'store/st-payadm.js', 'if (n < o.totalIdr) { A.err =', 'if (false) { A.err =', ui('admin')),
 ('U5', 'UI: alasan penolakan 1–2 huruf diterima', 'store/st-payadm.js', 'const reasonOk = s => typeof s === "string" && s.trim().length >= 3', 'const reasonOk = s => typeof s === "string" && s.trim().length >= 0', ui('reject')),
 ('U6', 'UI: gambar bukti dikirim apa adanya (tanpa olah ulang jadi JPEG kecil)', 'store/st-pay.js', 'const pr = await prepare(P.sel.file, PROOF_LIM); if (g !== S.gen) return;', 'const pr = { blob: P.sel.file }; if (g !== S.gen) return;', ui('proof')),
 ('U7', 'UI: tombol salin nomor rekening menyalin nilai lain', 'store/st-pay.js', 'copy(o.payTo.number, "Nomor rekening")', 'copy(o.payTo.number + "0", "Nomor rekening")', ui('proof')),
 ('U8', 'UI: ADMIN (bukan FOUNDER) melihat formulir ubah rekening', 'store/st-setup.js', 'const c = p.cfg, f = p.f, ro = !c.canEdit;', 'const c = p.cfg, f = p.f, ro = false;', ui('setup')),
 ('U9', 'UI: metode pengiriman tidak wajib dipilih di klien (tanpa pilihan tetap dikirim ke server)', 'store/st-cart.js', 'if (!sel) errs.opt = "Pilih metode pengiriman.";', 'if (false) errs.opt = "Pilih metode pengiriman.";', ui('checkout')),
 ('U10', 'UI: resi/tautan pelacakan dikarang (pembeli melihat tautan "Lacak")', 'store/st-pay.js', '"Nomor resi: <b class=\\"sx-mono\\">" + esc(t.trackingNo) + "</b>"', '"<a href=\\"https://example.com/track/" + esc(t.trackingNo) + "\\">Lacak paket</a>"', ui('admin')),
 ('U11', 'UI: hitung mundur tidak berjalan (teks tidak diperbarui tiap detik)', 'store/st-pay.js', 'if (!P.tm) P.tm = setInterval(tick, 1000); tick();', 'tick();', ui('expire')),
 ('U12', 'UI: target sentuh tombol Salin dikecilkan', 'store/st.css', '.sx-cp{display:inline-flex;align-items:center;gap:6px;min-height:44px;min-width:44px;', '.sx-cp{display:inline-flex;align-items:center;gap:6px;min-height:28px;min-width:28px;', ui('layout')),
 ('U13', 'UI: teks dinamis tidak di-escape (nama rekening/alasan/kurir)', 'store/st-util.js', 'export const esc = s => String(s == null ? "" : s).replace(/[&<>"\'`]/g, c => ESC[c]);', 'export const esc = s => String(s == null ? "" : s);', ui('xss')),
 ('U14', 'UI: bukti ditolak: alasan tidak ditampilkan ke pembeli', 'store/st-pay.js', 'Alasan: ${esc(o.payment.reason)}', 'Alasan: -', ui('reject')),
 ('U15', 'UI: tombol Perbarui/status pembeli menampilkan "Dibayar" setelah bukti dikirim (status dari klien)', 'store/st-pay.js', 'if (st === "awaiting_verification") return waiting(o);', 'if (st === "awaiting_verification") return paidInfo(o);', ui('proof')),
]
tmp = tempfile.mkdtemp(prefix='stmut4-')
def fresh():
    d = tempfile.mkdtemp(prefix='stm-', dir=tmp)
    shutil.copytree(ROOT, d + '/p', ignore=shutil.ignore_patterns('.git', 'shots*', '__pycache__', '*.zip', 'node_modules')); return d + '/p'
lolos, terdeteksi, rusak = [], [], []
def check_syntax(fp, rel):
    if rel.startswith('store/') and rel.endswith('.js'): return subprocess.run(['node', '--input-type=module', '--check'], input=open(fp, encoding='utf-8').read(), capture_output=True, text=True).returncode == 0
    if rel.endswith('.js'): return subprocess.run(['node', '--check', fp], capture_output=True, text=True).returncode == 0
    return True
for mid, desc, f, a, b, cmd, *more in MUT:
    if mid[0] not in ONLY or (PICK and mid not in PICK): continue
    p = fresh(); fp = os.path.join(p, f); s = open(fp, encoding='utf-8').read()
    if s.count(a) != 1: rusak.append((mid, f'pola ditemukan {s.count(a)}x (harus 1x)')); print(f'RUSAK      {mid}: pola mutasi tidak unik/ada ({s.count(a)}x) — {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    open(fp, 'w', encoding='utf-8').write(s.replace(a, b)); bad2 = False
    for (f2, a2, b2) in (more[0] if more else []):
        fp2 = os.path.join(p, f2); s2 = open(fp2, encoding='utf-8').read()
        if s2.count(a2) != 1: rusak.append((mid, f'pola tambahan {f2} ditemukan {s2.count(a2)}x')); print(f'RUSAK      {mid}: pola tambahan tidak unik ({s2.count(a2)}x)', flush=True); bad2 = True; break
        open(fp2, 'w', encoding='utf-8').write(s2.replace(a2, b2))
        if not check_syntax(fp2, f2): rusak.append((mid, 'sintaks rusak (tambahan)')); print(f'RUSAK      {mid}: mutasi tambahan membuat sintaks rusak', flush=True); bad2 = True; break
    if bad2: shutil.rmtree(p, ignore_errors=True); continue
    if not check_syntax(fp, f): rusak.append((mid, 'sintaks rusak')); print(f'RUSAK      {mid}: mutasi membuat sintaks rusak — {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    if DRY: print(f'POLA OK    {mid}: {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    r = subprocess.run(cmd, shell=True, cwd=p, capture_output=True, text=True, timeout=900)
    if r.returncode != 0: terdeteksi.append(mid); print(f'TERDETEKSI {mid}: {desc}', flush=True)
    else: lolos.append(mid); print(f'LOLOS      {mid}: {desc}  <-- CELAH TES', flush=True)
    shutil.rmtree(p, ignore_errors=True)
shutil.rmtree(tmp, ignore_errors=True)
print(f'\nMutasi: {len(terdeteksi)} terdeteksi, {len(lolos)} lolos, {len(rusak)} pola rusak' + (' (DRY: tes tidak dijalankan)' if DRY else ''))
sys.exit(1 if (lolos or rusak) else 0)
