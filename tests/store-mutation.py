# Uji MUTASI MSFX Store 2.0 (Stage 2; mutasi Stage 3 ada di tests/store-mutation-s3.py. v46: B5 disesuaikan, U2 dihapus karena tombol keranjang kini nyata): merusak kode SATU PER SATU pada salinan project, lalu memastikan tes yang relevan GAGAL (mutasi "terdeteksi").
# Tujuan: membuktikan tes tidak lulus secara hampa. Mutasi yang LOLOS (tes tetap hijau) = celah tes -> exit code 1.
# Jalankan dari root project: python3 tests/store-mutation.py        (butuh node, playwright + chromium; ~6-8 menit; ONLY=B,U untuk memilih kelompok; M=B3,U2 untuk memilih nomor)
# Salinan ada di direktori sementara; file project asli TIDAK diubah.
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ONLY = set((os.environ.get('ONLY') or 'B,U').split(',')); PICK = set(filter(None, (os.environ.get('M') or '').split(',')))
# (id, deskripsi, file, cari, ganti, perintah uji)
BE = 'node tests/store-backend.test.js'
def ui(only): return f'ONLY={only} python3 tests/store-ui.test.py'
MUT = [
 ('B1', 'backend: pemeriksaan peran admin dihapus (member bisa adminSave)', 'netlify/functions/_impl/store.js', 'if (ADMIN_ACTIONS.has(action) && !C.isAdmin(u)) throw new StErr(403, "admin_only", "Hanya admin yang berwenang.");', '', BE),
 ('B2', 'backend: saklar STORE_V2 diabaikan (member selalu masuk)', 'netlify/functions/_impl/store.js', 'if (!C.isOpen() && !C.isAdmin(u)) throw new StErr(503, "disabled", "Store belum dibuka.");', '', BE),
 ('B3', 'backend: deteksi permintaan ulang (lastKey) pada ubah dihapus', 'netlify/lib/st-store.js', 'if (cur.lastKey === key) return { dup: true, doc: cur, id: pid, rev: meta.rev || 0 };     // permintaan yang sama sudah berhasil sebelumnya', '', BE),
 ('B4', 'backend: pemeriksaan versi (expectV) pada ubah dihapus -> menimpa diam-diam', 'netlify/lib/st-store.js', 'if (p.expectV !== cur.v) throw new StErr(409, "conflict", "Produk sudah diubah di tempat lain. Muat ulang lalu ulangi perubahan.");', '', BE),
 ('B5', 'backend: stok angka bocor ke tampilan member', 'netlify/lib/st-rules.js', 'updatedAt: ms(d.updatedAt) };\n  if (detail) {', 'updatedAt: ms(d.updatedAt), stock: d.stock };\n  if (detail) {', BE),
 ('B6', 'backend: URL http:// (tanpa TLS) lolos validasi gambar', 'netlify/lib/st-rules.js', 'return x.protocol === "https:" &&', 'return (x.protocol === "https:" || x.protocol === "http:") &&', BE),
 ('B7', 'backend: detail produk draft/arsip bisa dibuka member', 'netlify/functions/_impl/store.js', 'if (!d || d.status !== "published") throw new StErr(404', 'if (!d) throw new StErr(404', BE),
 ('B8', 'backend: katalog member memuat SEMUA status (draft ikut tampil)', 'netlify/lib/st-store.js', 'const listPublished = () => db(() => X.query(COL, "status", "published", null, R.LIM.maxProducts));', 'const listPublished = () => db(() => listCol(COL, R.LIM.maxProducts));', BE),
 ('B9', 'backend: field tak dikenal (mis. status/price lain) diterima dari klien', 'netlify/lib/st-rules.js', 'for (const k of Object.keys(p)) if (!EDITABLE.includes(k)) throw bad("Field tidak dikenal: " + (/^[A-Za-z0-9_]{1,30}$/.test(k) ? k : "?"), "_");', '', BE),
 ('B10', 'backend: audit pembuatan produk tidak lagi tercatat sebagai store.product.create', 'netlify/lib/st-store.js', 'auditW(u, "store.product.create"', 'auditW(u, "x.create"', BE),
 ('B11', 'backend: batas katalog penuh dihapus', 'netlify/lib/st-store.js', 'if ((meta.n || 0) >= R.LIM.maxProducts) throw', 'if (false) throw', BE),
 ('B12', 'backend: harga desimal/negatif lolos (validasi bilangan bulat dilonggarkan)', 'netlify/lib/st-rules.js', 'if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi)', 'if (typeof v !== "number" || v < lo || v > hi)', BE),
 ('B13', 'backend: nomor revisi katalog tidak naik saat ubah status (cache klien basi)', 'netlify/lib/st-store.js', 'writes.push(X.wSet(path, doc), X.wSet(META, { rev, n: meta.n || 0, updatedAt: d }), auditW(u, "store.product." + act', 'writes.push(X.wSet(path, doc), X.wSet(META, { rev: meta.rev || 0, n: meta.n || 0, updatedAt: d }), auditW(u, "store.product." + act', BE),
 ('U1', 'UI: escape HTML dimatikan (XSS)', 'store/st-util.js', 'export const esc = s => String(s == null ? "" : s).replace(/[&<>"\'`]/g, c => ESC[c]);', 'export const esc = s => String(s == null ? "" : s);', ui('xss')),
 ('U3', 'UI: konfirmasi terbit/arsip dilewati', 'store/st-admin.js', 'if (!(await ctx.confirmBox(', 'if (false && !(await ctx.confirmBox(', ui('admin')),
 ('U4', 'UI: target sentuh tombol ikon dikecilkan (36px)', 'store/st.css', '.sx-ib{position:relative;width:44px;height:44px;', '.sx-ib{position:relative;width:36px;height:36px;', ui('layout')),
 ('U5', 'UI: tab Store tidak membuka modul (hook go() dihapus)', 'index.html', 'if (tab === "store") { try { window.MSFX_ST && window.MSFX_ST.open(); } catch {} }', '', ui('nav')),
 ('U6', 'UI: header Authorization tidak dikirim', 'store/st-api.js', ', Authorization: "Bearer " + tk }', ' }', ui('nav')),
 ('U7', 'UI: menu admin terlihat oleh semua member', 'store/st.js', 'const isAdm = () => S.cfg ? !!S.cfg.admin : roleHint();', 'const isAdm = () => true;', ui('empty')),
 ('U8', 'UI: expectV tidak dikirim saat ubah (bentrok tak terdeteksi)', 'store/st-admin.js', 'expectV: f.id ? f.v : undefined, product: p', 'expectV: undefined, product: p', ui('admin')),
 ('U9', 'UI: gambar rusak tidak diganti placeholder', 'store/st.js', 'document.addEventListener("keydown", onKey); r.addEventListener("error", onImgErr, true);', 'document.addEventListener("keydown", onKey);', ui('catalog')),
 ('U10', 'UI: chip kategori tampil untuk kategori tanpa produk', 'store/st.js', '.filter(c => used.has(c.k));', '.filter(c => true);', ui('catalog')),
 ('U11', 'UI: produk tanpa harga diurutkan paling awal pada "harga terendah"', 'store/st.js', 'if (x == null) return 1; if (y == null) return -1;', 'if (x == null) return -1; if (y == null) return 1;', ui('catalog')),
 ('U12', 'UI: format Rupiah memakai koma', 'store/st-util.js', 'return "Rp " + String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ".");', 'return "Rp " + String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",");', ui('catalog')),
 ('U13', 'UI: logout tidak mengosongkan Store / cache sesi', 'index.html', 'try { window.MSFX_ST && window.MSFX_ST.reset(); } catch {}', '', ui('life')),
 ('U14', 'UI: pemuatan ulang tidak memakai nomor revisi (selalu unduh penuh)', 'store/st.js', 'const g = S.gen, body = S.items && S.rev >= 0 && !force ? { rev: S.rev } : {};', 'const g = S.gen, body = {};', ui('errors')),
]
tmp = tempfile.mkdtemp(prefix='stmut-')
def fresh():
    d = tempfile.mkdtemp(prefix='stm-', dir=tmp)
    shutil.copytree(ROOT, d + '/p', ignore=shutil.ignore_patterns('.git', 'shots', '__pycache__', '*.zip', 'node_modules')); return d + '/p'
# baseline: tes HARUS hijau pada salinan tak dimutasi
lolos, terdeteksi, rusak = [], [], []
for mid, desc, f, a, b, cmd in MUT:
    if mid[0] not in ONLY or (PICK and mid not in PICK): continue
    p = fresh(); fp = os.path.join(p, f); s = open(fp, encoding='utf-8').read()
    if s.count(a) != 1: rusak.append((mid, f'pola ditemukan {s.count(a)}x (harus 1x)')); print(f'RUSAK     {mid}: pola mutasi tidak unik/ada ({s.count(a)}x) — {desc}', flush=True); continue
    open(fp, 'w', encoding='utf-8').write(s.replace(a, b))
    if f.endswith('.js'):   # mutasi yang membuat sintaks rusak BUKAN bukti tes bagus (tes gagal karena crash) -> tandai RUSAK
        sx = subprocess.run(['node', '--input-type=module', '--check'] if f.startswith('store/') else ['node', '--check', fp], input=open(fp, encoding='utf-8').read() if f.startswith('store/') else None, capture_output=True, text=True)
        if sx.returncode != 0: rusak.append((mid, 'sintaks rusak')); print(f'RUSAK     {mid}: mutasi membuat sintaks rusak — {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    r = subprocess.run(cmd, shell=True, cwd=p, capture_output=True, text=True, timeout=420)
    if r.returncode != 0: terdeteksi.append(mid); print(f'TERDETEKSI {mid}: {desc}', flush=True)
    else: lolos.append(mid); print(f'LOLOS      {mid}: {desc}  <-- CELAH TES', flush=True)
    shutil.rmtree(p, ignore_errors=True)
shutil.rmtree(tmp, ignore_errors=True)
print(f'\nMutasi: {len(terdeteksi)} terdeteksi, {len(lolos)} lolos, {len(rusak)} pola rusak')
sys.exit(1 if (lolos or rusak) else 0)
