#!/usr/bin/env python3
# Uji MUTASI untuk tes chat v48: menyalin pohon proyek ke direktori sementara, menyisipkan SATU cacat sengaja ke index.html / push.js, lalu menjalankan tes yang seharusnya menangkapnya.
# Tes dianggap SEHAT hanya bila tiap mutasi membuat tes GAGAL (kode keluar != 0). Mutasi yang lolos = tes terlalu longgar. Pola yang tidak ditemukan tepat satu kali = mutasi usang (dilaporkan GAGAL).
# Tidak menyentuh pohon asli. Pakai: python3 tests/chat-mutation.py [--jobs N] [--only pola]
import os, re, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = sys.argv[1:]; JOBS = int(args[args.index('--jobs') + 1]) if '--jobs' in args else 3; ONLY = args[args.index('--only') + 1] if '--only' in args else ''
UI, MEN, MED, PUSH = ('python3', 'tests/chat-ui.test.py'), ('python3', 'tests/chat-mention.test.py'), ('python3', 'tests/chat-media.test.py'), ('node', 'tests/mention-push.test.js')
H = 'index.html'; P = 'netlify/functions/_impl/push.js'
# (nama, berkas, pola, pengganti, tes, ONLY)
M = [
 ('jam bubble dihapus', H, '<span class="mt">${t}</span>', '', UI, 'layout'),
 ('badge peran dihapus', H, '${roleBadge(m.uid)}', '', UI, 'layout'),
 ('pemisah tanggal selalu "Hari ini"', H, 'return k === 0 ? "Hari ini"', 'return true ? "Hari ini"', UI, 'layout'),
 ('composer: tombol lampiran dipindah ke kanan', H, '.dmf #dmatt{order:0}', '#crow .attw{order:9}.dmf #dmatt{order:0}', UI, 'layout'),
 ('banner sematan disembunyikan', H, 'bar.hidden = false;', 'bar.hidden = true;', UI, 'pin$'),
 ('semua orang melihat tombol sematkan', H, 'const canPin = () => myRole === "FOUNDER" || myRole === "ADMIN";', 'const canPin = () => true;', UI, 'pin_member|roles'),
 ('lompat ke sematan lama tidak memuat pesan lama', H, 'if (st && !st.map.has(mid) && ts && st.cursor && !st.done) {', 'if (false) {', UI, 'pin_old'),
 ('mention tidak menyimpan UID', H, 'msg.mentions = mn.ids; msg.mnames = mn.nms;', '', MEN, 'send'),
 ('dropdown menawarkan diri sendiri', H, 'if (p.id !== me && (p.status || "active") === "active" && p.name) pool.set(p.id, p);', 'if ((p.status || "active") === "active" && p.name) pool.set(p.id, p);', MEN, 'dropdown'),
 ('dropdown menawarkan akun nonaktif', H, 'if (p.id !== me && (p.status || "active") === "active" && p.name) pool.set(p.id, p);', 'if (p.id !== me && p.name) pool.set(p.id, p);', MEN, 'dropdown'),
 ('fallback Rules lama dimatikan', H, 'e && e.code === "permission-denied" && msg.mentions', 'false && msg.mentions', MEN, 'fallback'),
 ('nama mention tidak di-escape (XSS)', H, 'tabindex="0"${cn}>@${esc(r.nm)}</span>', 'tabindex="0"${cn}>@${r.nm}</span>', MEN, 'render'),
 ('mention akun nonaktif memakai class global .off', H, '<span class="at gone" title="Akun tidak tersedia">', '<span class="at off" title="Akun tidak tersedia">', MEN, 'render'),
 ('balasan menimpa mention (notifikasi ganda/hilang)', H, 'id !== u.uid) t.set(id, "mention");', 'id !== u.uid && !t.has(id)) t.set(id, "mention");', MEN, 'notify'),
 ('balasan ikut mengirim push room', H, 'if (!msg.replyTo) AE.notify(null, "room"', 'if (true) AE.notify(null, "room"', MEN, 'notify'),
 ('push mention tidak dikirim', H, 'if (msg.mentions) AE.notify(null, "mention"', 'if (false) AE.notify(null, "mention"', MEN, 'notify'),
 ('mikrofon tidak dilepas setelah rekam', H, 'v.st.getTracks().forEach(t => t.stop()); cmpMode("")', 'cmpMode("")', MED, 'voice$'),
 ('"Coba lagi" voice note kembali menjadi tombol mati', H, 'sendErr(t, vpSend)', 'sendErr(t)', MED, 'voice_fail'),
 ('menu lampiran memuat item palsu "Video"', H, '<button type="button" role="menuitem" id="attg">', '<button type="button" role="menuitem">Video</button><button type="button" role="menuitem" id="attg">', MED, 'attach'),
 ('tombol melayang AI menutupi pratinjau foto', H, '@media (min-width:760px){#chat footer #pv,.dmf #dmpv{margin-right:88px}}', '', MED, 'image$'),
 ('push: pengirim ikut dipilih sebagai penerima', P, 'MENT_ID.test(x) && x !== self', 'MENT_ID.test(x)', PUSH, ''),
 ('push: akun tidak aktif ikut menerima', P, 'pf[i] && pf[i].status === "active"', 'pf[i]', PUSH, ''),
 ('push: pengirim tidak diverifikasi sebagai pemilik pesan (mention)', P, 'if (m.uid !== u.localId || Date.now() - (m.createdAt || 0) > 600000) return out(403, "not allowed");\n      const ids', 'if (Date.now() - (m.createdAt || 0) > 600000) return out(403, "not allowed");\n      const ids', PUSH, ''),
 ('push: preferensi mention diabaikan', P, 'mTo.includes(t.uid) && t.p.push !== 0 && t.p.mention !== 0', 'mTo.includes(t.uid) && t.p.push !== 0', PUSH, ''),
 ('push room tidak mengecualikan yang di-mention', P, ' && !(kind === "room" && mSkip.has(t.uid) && t.p.mention !== 0)', '', PUSH, ''),
 ('push: batas 5 UID dihapus', P, '.slice(0, 5) : []', ' : []', PUSH, ''),
]
if ONLY: M = [m for m in M if re.search(ONLY, m[0])]
COPY = ['index.html', 'firebase-messaging-sw.js', 'firestore.rules', 'firestore-rules-v48-USULAN.txt', 'netlify', 'tests', 'version.json']
def run(m):
    name, f, pat, rep, (exe, test), only = m; d = tempfile.mkdtemp(prefix='msfx-mut-')
    try:
        for c in COPY:
            s, t = os.path.join(ROOT, c), os.path.join(d, c)
            shutil.copytree(s, t, ignore=shutil.ignore_patterns('__pycache__', 'shots', 'shots3', 'shots4', 'shots5', 'store')) if os.path.isdir(s) else shutil.copy(s, t)
        src = open(os.path.join(d, f), encoding='utf-8').read(); n = src.count(pat)
        if n != 1: return name, 'USANG', f'pola ditemukan {n}x (harus 1x)'
        open(os.path.join(d, f), 'w', encoding='utf-8').write(src.replace(pat, rep))
        env = dict(os.environ);
        if only: env['ONLY'] = only
        r = subprocess.run([exe, test], cwd=d, env=env, capture_output=True, text=True, timeout=900)
        out = (r.stdout or '') + (r.stderr or ''); fails = [l for l in out.splitlines() if l.startswith('FAIL') or 'GAGAL' in l or '✘' in l]
        return name, ('TERTANGKAP' if r.returncode != 0 else 'LOLOS'), (fails[0][:110] if fails else (out.strip().splitlines() or [''])[-1][:110])
    except subprocess.TimeoutExpired: return name, 'TERTANGKAP', 'timeout (dianggap gagal)'
    finally: shutil.rmtree(d, ignore_errors=True)
res = []
with ThreadPoolExecutor(JOBS) as ex:
    for name, st, info in ex.map(run, M): res.append((name, st)); print(f'{st:10} {name:62} {info}', flush=True)
caught = sum(1 for _, s in res if s == 'TERTANGKAP'); bad = [n for n, s in res if s != 'TERTANGKAP']
print(f'\nMUTASI: {caught}/{len(res)} tertangkap' + (' | LOLOS/USANG: ' + '; '.join(bad) if bad else '')); sys.exit(1 if bad else 0)
