# Uji MUTASI MSFX Store v47.1 (Staging Validation): pesanan WARISAN v46, alat tools/store-legacy-orders.js, pembersihan tenggat basi.
# Merusak kode SATU PER SATU pada salinan project, lalu memastikan tes yang relevan GAGAL (mutasi "terdeteksi"). Mutasi yang LOLOS = celah tes -> exit code 1.
# Jalankan dari root project: python3 tests/store-mutation-s5.py
#   ONLY=L,T,U  kelompok (L = lib/backend, T = alat migrasi, U = UI Chromium);  M=L1,T3  memilih nomor;  DRY=1  hanya memeriksa bahwa semua pola mutasi unik/ada.
#   MSFX_V46_DIR=/path/hasil-ekstrak-ZIP-v46  (opsional) menyertakan uji handler v46 ASLI/rollback pada tes yang dijalankan; tanpa itu bagian tersebut DILEWATI.
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ONLY = set((os.environ.get('ONLY') or 'L,T,U').split(',')); PICK = set(filter(None, (os.environ.get('M') or '').split(','))); DRY = os.environ.get('DRY') == '1'
V46 = os.environ.get('MSFX_V46_DIR', '')
BL = (f'MSFX_V46_DIR={V46} ' if V46 else '') + 'node tests/store-legacy.test.js'
UI = 'python3 tests/store-legacy-ui.test.py'
PAYL, PAYS, TOOL, UIJS = 'netlify/lib/st-pay.js', 'netlify/lib/st-pay-store.js', 'tools/store-legacy-orders.js', 'store/st-pay.js'
MUT = [
 ('L1', 'isLegacy selalu false (pesanan warisan tidak dikenali)', PAYL, 'const isLegacy = d => !!d && d.status === "pending_payment" &&', 'const isLegacy = d => false && !!d && d.status === "pending_payment" &&', BL),
 ('L2', 'submitProof: bukti untuk pesanan warisan diterima lagi', PAYS, 'if (PY.isLegacy(o)) throw new StErr(409, "legacy_order"', 'if (false) throw new StErr(409, "legacy_order"', BL),
 ('L3', 'tampilan: canUpload tidak lagi mengecualikan pesanan warisan', PAYL, ' && !isLegacy(d), legacy: isLegacy(d),', ', legacy: isLegacy(d),', BL),
 ('L4', 'tampilan: bendera legacy tidak pernah dikirim ke klien', PAYL, ', legacy: isLegacy(d),', ', legacy: false,', BL),
 ('L5', 'closeOrder: penjaga prasyarat dari pemanggil diabaikan (alat bisa membatalkan pesanan yang kini punya pembayaran)', PAYS, 'if (typeof p.guard === "function" && !p.guard(o)) return', 'if (false) return', BL),
 ('L6', 'sapuan: tenggat basi pada pesanan tertutup tidak dibersihkan (kandidat basi menutupi pesanan jatuh tempo)', PAYS, 'writes.push(wUnset(op, ["dueAt"]));', '', BL),
 ('L7', 'sapuan: tenggat dibuang juga dari pesanan yang MASIH terbuka', PAYS, 'if (!PY.OPEN.includes(o.status) && o.dueAt !== undefined && o.dueAt !== null) writes.push', 'if (o.dueAt !== undefined && o.dueAt !== null) writes.push', BL),
 ('T1', 'alat: pemindaian ikut memilih pesanan v47 biasa (bukan hanya warisan)', TOOL, 'const legacy = rows.filter(PY.isLegacy)', 'const legacy = rows', BL),
 ('T2', 'alat: pengaman penulisan ke PRODUKSI dihapus', TOOL, 'a.cmd === "cancel" && a.apply && a.project === PROD_PID && env.MSFX_ALLOW_PROD_WRITE !== PROD_OK', 'false', BL),
 ('T3', 'alat: simulasi (tanpa --apply) ikut menulis', TOOL, 'if (a.cmd === "cancel" && a.apply) {', 'if (a.cmd === "cancel") {', BL),
 ('T4', 'alat: uid & nama pembeli tidak disamarkan pada laporan', TOOL, 'const mask = (s, keep) => { s = String(s || ""); return s ? s.slice(0, keep) + "…" : ""; };', 'const mask = (s, keep) => String(s || "");', BL),
 ('T5', 'alat: --project tidak dicocokkan dengan project_id service account', TOOL, 'if (sa.project_id !== a.project) throw new Refuse(', 'if (false) throw new Refuse(', BL),
 ('T6', 'alat: --project tidak dicocokkan dengan proyek yang tertanam di lib', TOOL, 'if (X.PID !== a.project) throw new Refuse(', 'if (false) throw new Refuse(', BL),
 ('T7', 'alat: --only diabaikan (semua warisan dibatalkan)', TOOL, 'const pick = a.only ? legacy.filter(o => a.only.includes(o.id)) : legacy;', 'const pick = legacy;', BL),
 ('T8', 'alat: penjaga transaksi tidak diteruskan ke closeOrder', TOOL, 'guard: d => lib.PY.isLegacy(d) && lib.PY.pstat(d) === "none" && !(Array.isArray(d.pay) && d.pay.length) });', '});', BL),
 ('T9', 'alat: --limit diabaikan', TOOL, 'const todo = sc.selected.slice(0, a.limit);', 'const todo = sc.selected;', BL),
 ('T10', 'alat: kegagalan sebagian tidak tercermin pada kode keluar', TOOL, 'code: res.failed.length ? 3 : 0', 'code: 0', BL),
 ('T11', "alat: 'report --apply' diterima (perintah baca-saja bisa diminta menulis)", TOOL, 'if (a.cmd === "report" && a.apply) throw new Refuse(', 'if (false) throw new Refuse(', BL),
 ('T12', 'alat: id yang bukan warisan tidak dilaporkan sebagai tidak ditemukan', TOOL, 'const missing = a.only ? a.only.filter(id => !legacy.some(o => o.id === id)) : [];', 'const missing = [];', BL),
 ('T13', 'alat: alasan pembatalan tidak dibatasi panjangnya', TOOL, 'if (a.reason.length < 5 || a.reason.length > 200) throw new Refuse(', 'if (false) throw new Refuse(', BL),
 ('U1', 'UI: pesan "Pesanan lama / Jangan mentransfer" dihapus', UIJS, "if (!t) return h + (o.legacy ?", "if (!t) return h + (false ?", UI),
 ('U2', 'UI: form unggah bukti tetap ditampilkan untuk pesanan warisan', UIJS, 'instr(o) + (o.legacy ? "" : uploadBox(o, false))', 'instr(o) + uploadBox(o, false)', UI),
]
tmp = tempfile.mkdtemp(prefix='stmut5-')
def fresh():
    d = tempfile.mkdtemp(prefix='stm-', dir=tmp)
    shutil.copytree(ROOT, d + '/p', ignore=shutil.ignore_patterns('.git', 'shots*', '__pycache__', '*.zip', 'node_modules')); return d + '/p'
lolos, terdeteksi, rusak = [], [], []
def check_syntax(fp, rel):
    if rel.startswith('store/') and rel.endswith('.js'): return subprocess.run(['node', '--input-type=module', '--check'], input=open(fp, encoding='utf-8').read(), capture_output=True, text=True).returncode == 0
    if rel.endswith('.js'): return subprocess.run(['node', '--check', fp], capture_output=True, text=True).returncode == 0
    return True
if not V46 and not DRY: print('CATATAN: MSFX_V46_DIR tidak diset -> bagian "v46 asli/rollback" pada tes DILEWATI; mutasi yang hanya terdeteksi di bagian itu akan terlihat LOLOS.', flush=True)
for mid, desc, f, a, b, cmd in MUT:
    if mid[0] not in ONLY or (PICK and mid not in PICK): continue
    p = fresh(); fp = os.path.join(p, f); s = open(fp, encoding='utf-8').read()
    if s.count(a) != 1: rusak.append((mid, f'pola ditemukan {s.count(a)}x (harus 1x)')); print(f'RUSAK      {mid}: pola mutasi tidak unik/ada ({s.count(a)}x) — {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    open(fp, 'w', encoding='utf-8').write(s.replace(a, b))
    if not check_syntax(fp, f): rusak.append((mid, 'sintaks rusak')); print(f'RUSAK      {mid}: mutasi membuat sintaks rusak — {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    if DRY: print(f'POLA OK    {mid}: {desc}', flush=True); shutil.rmtree(p, ignore_errors=True); continue
    r = subprocess.run(cmd, shell=True, cwd=p, capture_output=True, text=True, timeout=900)
    if r.returncode != 0: terdeteksi.append(mid); print(f'TERDETEKSI {mid}: {desc}', flush=True)
    else: lolos.append(mid); print(f'LOLOS      {mid}: {desc}  <-- CELAH TES', flush=True)
    shutil.rmtree(p, ignore_errors=True)
shutil.rmtree(tmp, ignore_errors=True)
print(f'\nMutasi: {len(terdeteksi)} terdeteksi, {len(lolos)} lolos, {len(rusak)} pola rusak' + (' (DRY: tes tidak dijalankan)' if DRY else ''))
sys.exit(1 if (lolos or rusak) else 0)
