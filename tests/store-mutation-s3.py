# Uji MUTASI MSFX Store 2.0 (Stage 3: katalog bervarian, keranjang, pesanan, unggah gambar): merusak kode SATU PER SATU pada salinan project, lalu memastikan tes yang relevan GAGAL (mutasi "terdeteksi").
# Tujuan: membuktikan tes tidak lulus secara hampa. Mutasi yang LOLOS (tes tetap hijau) = celah tes -> exit code 1.
# Jalankan dari root project: python3 tests/store-mutation-s3.py        (butuh node, playwright + chromium; ONLY=O,S untuk memilih kelompok; M=O3,S2 untuk memilih nomor)
# Salinan ada di direktori sementara; file project asli TIDAK diubah.
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ONLY = set((os.environ.get('ONLY') or 'O,S').split(',')); PICK = set(filter(None, (os.environ.get('M') or '').split(',')))
# (id, deskripsi, file, cari, ganti, perintah uji)
BO = 'node tests/store-orders.test.js'
def ui(only): return f'ONLY={only} python3 tests/store-shop-ui.test.py'
MUT = [
 # ---- O: backend pesanan/keranjang (tes: store-orders.test.js, mock Firestore) ----
 ('O1', 'backend: total yang dilihat klien (expectTotal) tidak lagi dibandingkan -> harga basi lolos', 'netlify/lib/st-store.js', 'if (total !== expectTotal) throw', 'if (false) throw', BO),
 ('O2', 'backend: stok tidak dikurangi saat pesanan dibuat', 'netlify/lib/st-store.js', 'const held = applyStock(w, l.vid, l.qty, -1);', 'const held = false;', BO),
 ('O3', 'backend: penanda idempotensi tidak ditulis -> kirim ulang membuat pesanan ganda', 'netlify/lib/st-store.js', 'writes.push(X.wCreate(`${ORD}/${oid}`, doc), X.wCreate(ip, { oid, uid: u.uid, sig, at: d }));', 'writes.push(X.wCreate(`${ORD}/${oid}`, doc));', BO),
 ('O4', 'backend: pesanan milik pengguna LAIN bisa dibaca (cek pemilik dihapus)', 'netlify/functions/_impl/store.js', 'if (!d || d.uid !== u.uid) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");', 'if (!d) throw new StErr(404, "not_found", "Pesanan tidak ditemukan.");', BO),
 ('O5', 'backend: pesanan milik pengguna LAIN bisa dibatalkan (cek pemilik dihapus)', 'netlify/lib/st-pay-store.js', 'if (!o || (p.uid && o.uid !== p.uid)) throw', 'if (!o) throw', BO),
 ('O6', 'backend: produk draf/arsip bisa dibeli (status published tidak diperiksa)', 'netlify/lib/st-rules.js', 'if (!d || d.status !== "published") { r.issues.push("unavailable");', 'if (!d) { r.issues.push("unavailable");', BO),
 ('O7', 'backend: batas jumlah/stok diabaikan', 'netlify/lib/st-rules.js', 'if (l.qty > lim) r.issues.push(', 'if (false) r.issues.push(', BO),
 ('O8', 'backend: harga yang dilihat klien (seen) dipakai sebagai harga tagihan', 'netlify/lib/st-rules.js', 'r.ok = true; r.lineIdr = r.unitIdr * l.qty;', 'r.ok = true; r.lineIdr = (Number.isInteger(l.seen) ? l.seen : r.unitIdr) * l.qty;', BO),
 ('O9', 'backend: batas pesanan menunggu pembayaran dihapus', 'netlify/lib/st-store.js', 'if (mine.filter(o => UNPAID.includes(o.status)).length >= R.LIM.pending) throw', 'if (false) throw', BO),
 ('O10', 'backend: pembatalan tidak mengembalikan stok', 'netlify/lib/st-pay-store.js', 'applyStock(w, it.vid, it.qty, +1);', 'applyStock(w, it.vid, it.qty, 0);', BO),
 ('O11', 'backend: aksi admin pesanan terbuka untuk member (cek peran dihapus)', 'netlify/functions/_impl/store.js', 'if (ADMIN_ACTIONS.has(action) && !C.isAdmin(u)) throw new StErr(403, "admin_only", "Hanya admin yang berwenang.");', '', BO),
 ('O12', 'backend: alamat pengiriman tidak divalidasi untuk barang fisik', 'netlify/lib/st-store.js', 'const ship = q.ship ? R.cleanShip(shipIn) : null,', 'const ship = null,', BO),
 ('O13', 'backend: varian tidak valid pada produk tanpa varian diterima', 'netlify/lib/st-rules.js', 'else if (l.vid) r.issues.push("variant_invalid");', 'else if (false) r.issues.push("variant_invalid");', BO),
 ('O14', 'backend: stok habis tidak memblokir pesanan', 'netlify/lib/st-rules.js', 'else if (isSold(stock)) r.issues.push("sold_out");', 'else if (false) r.issues.push("sold_out");', BO),
 ('O15', 'backend: kunci idempotensi yang sama dengan isi berbeda diterima (key_reused dihapus)', 'netlify/lib/st-store.js', 'if (idem.uid !== u.uid || idem.sig !== sig) throw new StErr(409, "key_reused"', 'if (false) throw new StErr(409, "key_reused"', BO),
 ('O16', 'backend: akun dengan email belum terverifikasi diterima', 'netlify/lib/st-core.js', 'if (!us.emailVerified) throw new StErr(401, "email_unverified", "Email belum terverifikasi.");', '', 'node tests/store-backend.test.js'),
 ('O17', 'backend: akun anonim diterima', 'netlify/lib/st-core.js', 'if (b.firebase && b.firebase.sign_in_provider === "anonymous") throw new StErr(401, "anonymous", "Akun anonim tidak diizinkan.");', '', 'node tests/store-backend.test.js'),
 ('O18', 'backend: token dengan audience proyek lain diterima', 'netlify/lib/st-core.js', 'if (b.aud !== X.PID || b.iss !== "https://securetoken.google.com/" + X.PID) throw', 'if (false) throw', 'node tests/store-backend.test.js'),
 # ---- S: UI toko (tes: store-shop-ui.test.py, Chromium + backend asli di atas Firestore tiruan) ----
 ('S1', 'UI: badan pesanan ikut membawa harga satuan dari klien', 'store/st-cart.js', 'return { pid: l.pid, vid: l.vid, qty: l.qty, seen: x && Number.isInteger(x.unitIdr) ? x.unitIdr : null }; }), expectTotal', 'return { pid: l.pid, vid: l.vid, qty: l.qty, unitIdr: 1, seen: x && Number.isInteger(x.unitIdr) ? x.unitIdr : null }; }), expectTotal', ui('checkout')),
 ('S2', 'UI: kunci idempotensi dibuat baru setiap kirim (kirim ulang = pesanan ganda)', 'store/st-cart.js', 'if (o && o.sig === s && typeof o.key === "string" && Date.now() - o.at < 30 * 60e3) return o.key;', '', ui('checkout')),
 ('S3', 'UI: keranjang tidak dikosongkan setelah pesanan sukses', 'store/st-cart.js', 'co.busy = false; dropAttempt(); C.lines = []; C.q = null;', 'co.busy = false; dropAttempt(); C.q = null;', ui('checkout')),
 ('S4', 'UI: penyaringan isi keranjang lokal dihapus (isian palsu ikut dikirim)', 'store/st-cart.js', 'if (!l || typeof l.pid !== "string" || !PID.test(l.pid) || (l.vid != null && (typeof l.vid !== "string" || !VID.test(l.vid)))) continue;', 'if (!l) continue;', ui('cart')),
 ('S5', 'UI: escape HTML dimatikan (XSS di keranjang/pesanan/detail)', 'store/st-util.js', 'export const esc = s => String(s == null ? "" : s).replace(/[&<>"\'`]/g, c => ESC[c]);', 'export const esc = s => String(s == null ? "" : s);', ui('cart,orders,detail')),
 ('S6', 'UI: pembatalan pesanan tanpa konfirmasi', 'store/st-orders.js', 'if (!(await ctx.confirmBox({ title: "Batalkan pesanan?"', 'if (false && !(await ctx.confirmBox({ title: "Batalkan pesanan?"', ui('orders')),
 ('S7', 'UI: varian tidak wajib dipilih (DUA penjaga independen dilepas: detail + keranjang)', 'store/st.js', 'if (it.hasVariants && !d.vid) { toast("Pilih varian terlebih dahulu.");', 'if (false) { toast("Pilih varian terlebih dahulu.");', ui('detail'), [('store/st-cart.js', 'if (!v) return { ok: false, msg: "Pilih varian terlebih dahulu." };\n      if (!v.buy) return { ok: false, msg: v.soldOut ? "Varian ini habis." : "Harga varian ini belum ditetapkan." };\n      unit = v.priceIdr; vl = v.label;', 'if (!v) { vid = null; unit = p.priceIdr; } else { if (!v.buy) return { ok: false, msg: v.soldOut ? "Varian ini habis." : "Harga varian ini belum ditetapkan." }; unit = v.priceIdr; vl = v.label; }')]),
 ('S8', 'UI: varian habis bisa dipilih', 'store/st.js', 'if (!v.buy) return toast(v.soldOut ? "Varian ini habis." : "Harga varian ini belum ditetapkan.");', '', ui('detail')),
 ('S9', 'UI: unggah tidak memeriksa isi berkas (byte-ajaib)', 'store/st-img.js', 'if (!kind) throw fail("Hanya gambar JPEG, PNG, atau WebP', 'if (false) throw fail("Hanya gambar JPEG, PNG, atau WebP', ui('admin')),
 ('S10', 'UI: batas ukuran berkas 12 MB dihapus', 'store/st-img.js', 'if (file.size > lim.inMax) throw', 'if (false) throw', ui('admin')),
 ('S11', 'UI: batas dimensi minimum gambar dihapus', 'store/st-img.js', 'if (Math.min(sw, sh) < lim.minEdge) throw', 'if (false) throw', ui('admin')),
 ('S12', 'UI: berkas yatim hasil unggah tidak dibersihkan saat batal', 'store/st-admin.js', 'function cleanupUploads(f, keep) { for (const ref of f.uploaded.splice(0)) if (!keep.has(ref)) remove(ref); }', 'function cleanupUploads(f, keep) { }', ui('admin')),
 ('S13', 'UI: tombol unggah tampil walau STORE_UPLOAD mati', 'store/st-admin.js', 'const a = A(); if (!(S.cfg && S.cfg.upload)) return', 'const a = A(); if (false) return', ui('admin')),
 ('S14', 'UI: target sentuh stepper jumlah dikecilkan', 'store/st.css', '.sx-qty button{', '.sx-qty button{max-width:32px;max-height:32px;', ui('layout')),
 # S15 (Stage 3: catatan 'pembayaran belum tersedia') DIHAPUS di v47: layar itu sengaja diganti instruksi transfer manual; kejujuran klaim pembayaran kini dijaga U1/U2/U15 (store-mutation-s4.py).
 ('S16', 'UI: konfirmasi kosongkan keranjang dilewati', 'store/st-cart.js', 'if (!(await ctx.confirmBox({ title: "Kosongkan keranjang?"', 'if (false && !(await ctx.confirmBox({ title: "Kosongkan keranjang?"', ui('cart')),
]
tmp = tempfile.mkdtemp(prefix='stmut-')
def fresh():
    d = tempfile.mkdtemp(prefix='stm-', dir=tmp)
    shutil.copytree(ROOT, d + '/p', ignore=shutil.ignore_patterns('.git', 'shots', '__pycache__', '*.zip', 'node_modules')); return d + '/p'
# baseline: tes HARUS hijau pada salinan tak dimutasi
lolos, terdeteksi, rusak = [], [], []
for mid, desc, f, a, b, cmd, *more in MUT:
    if mid[0] not in ONLY or (PICK and mid not in PICK): continue
    p = fresh(); fp = os.path.join(p, f); s = open(fp, encoding='utf-8').read()
    if s.count(a) != 1: rusak.append((mid, f'pola ditemukan {s.count(a)}x (harus 1x)')); print(f'RUSAK     {mid}: pola mutasi tidak unik/ada ({s.count(a)}x) — {desc}', flush=True); continue
    open(fp, 'w', encoding='utf-8').write(s.replace(a, b))
    bad2 = False
    for (f2, a2, b2) in (more[0] if more else []):   # mutasi ganda: dua penjaga independen dilepas bersamaan
        fp2 = os.path.join(p, f2); s2 = open(fp2, encoding='utf-8').read()
        if s2.count(a2) != 1: rusak.append((mid, f'pola tambahan {f2} ditemukan {s2.count(a2)}x')); print(f'RUSAK     {mid}: pola tambahan tidak unik ({s2.count(a2)}x)', flush=True); bad2 = True; break
        open(fp2, 'w', encoding='utf-8').write(s2.replace(a2, b2))
        if f2.endswith('.js'):
            sx2 = subprocess.run(['node', '--input-type=module', '--check'], input=open(fp2, encoding='utf-8').read(), capture_output=True, text=True)
            if sx2.returncode != 0: rusak.append((mid, 'sintaks rusak (tambahan)')); print(f'RUSAK     {mid}: mutasi tambahan membuat sintaks rusak', flush=True); bad2 = True; break
    if bad2: shutil.rmtree(p, ignore_errors=True); continue
    if f.endswith('.js'):   # mutasi yang membuat sintaks rusak BUKAN bukti tes bagus (tes gagal karena crash) -> tandai RUSAK
        sx = subprocess.run(['node', '--input-type=module', '--check'] if f.startswith('store/') else ['node', '--check', fp], input=open(fp, encoding='utf-8').read() if f.startswith('store/') else None, capture_output=True, text=True)
        if sx.returncode != 0: rusak.append((mid, 'sintaks rusak')); print(f'RUSAK     {mid}: mutasi membuat sintaks rusak — {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    if os.environ.get('DRY') == '1': print(f'POLA OK    {mid}: {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue   # DRY=1: hanya periksa pola (tes tidak dijalankan)
    r = subprocess.run(cmd, shell=True, cwd=p, capture_output=True, text=True, timeout=420)
    if r.returncode != 0: terdeteksi.append(mid); print(f'TERDETEKSI {mid}: {desc}', flush=True)
    else: lolos.append(mid); print(f'LOLOS      {mid}: {desc}  <-- CELAH TES', flush=True)
    shutil.rmtree(p, ignore_errors=True)
shutil.rmtree(tmp, ignore_errors=True)
print(f'\nMutasi: {len(terdeteksi)} terdeteksi, {len(lolos)} lolos, {len(rusak)} pola rusak')
sys.exit(1 if (lolos or rusak) else 0)
