#!/usr/bin/env python3
# Penjalan regresi MSFX: menjalankan SEMUA tes lokal (tiruan/statis/Chromium) dan mencetak tabel PASS/FAIL. Tes EMULATOR tidak dijalankan di sini (butuh Java + Firebase CLI) -> dilaporkan "TIDAK DIJALANKAN".
# Pakai: python3 tests/run-regression.py [--only polanama] [--jobs N]     Opsional: MSFX_V46_DIR=/path/hasil-ekstrak-ZIP-v46 (menyertakan uji handler v46 ASLI + rollback pada store-legacy.test.js)
# BUKAN uji Firebase/Netlify/perangkat nyata: seluruh hasil = tiruan (mock) / statis / Chromium dengan Firebase klien dipalsukan.
import glob, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
args = sys.argv[1:]; ONLY = args[args.index('--only') + 1] if '--only' in args else ''; JOBS = int(args[args.index('--jobs') + 1]) if '--jobs' in args else 2
files = sorted(glob.glob('tests/*.test.js') + glob.glob('tests/*.test.py'))
emu = [f for f in files if '.emulator.' in f]; run = [f for f in files if f not in emu and (not ONLY or re.search(ONLY, f))]
def go(f):
    cmd = ['node', f] if f.endswith('.js') else ['python3', f]; t = time.time()
    try: r = subprocess.run(cmd, capture_output=True, text=True, timeout=1500); out = (r.stdout or '') + (r.stderr or ''); rc = r.returncode
    except subprocess.TimeoutExpired as e: out = 'TIMEOUT'; rc = 124
    m = re.findall(r'(\d+) (?:lulus|passed)[, ]+(\d+) (?:gagal|failed)', out); n = (int(m[-1][0]), int(m[-1][1])) if m else None
    return f, rc, n, round(time.time() - t), out
res = []
with ThreadPoolExecutor(JOBS) as ex:
    for f, rc, n, sec, out in ex.map(go, run):
        st = 'PASS' if rc == 0 and (n is None or n[1] == 0) else 'FAIL'; res.append((f, st, n, sec))
        print(f'{st:5} {f:44} {("%d lulus, %d gagal" % n) if n else "(tanpa hitungan)":24} {sec:4}s', flush=True)
        if st == 'FAIL': print('\n'.join(out.splitlines()[-25:]), flush=True)
for f in emu: print(f'TIDAK DIJALANKAN {f}   (butuh Firebase emulator + Java; NOT TESTED)')
tot = sum(n[0] for _, _, n, _ in res if n); bad = [f for f, st, _, _ in res if st == 'FAIL']
print(f'\nTOTAL: {len(res)} berkas, {tot} kasus lulus, {len(bad)} berkas GAGAL' + (': ' + ', '.join(bad) if bad else '')); sys.exit(1 if bad else 0)
