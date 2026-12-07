# Tes browser: halaman deploy-check.html membedakan 3 skenario (semua fungsi 404 / hanya news gagal memuat modul / semua normal) dan
# overlay ?aipdiag=1 di index.html menampilkan penyebab tanpa membocorkan token. Jalankan: python3 tests/deploy-check.test.py
import os, sys, json, io, re, threading, http.server, socketserver, functools, importlib.util
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(socketserver.TCPServer): allow_reuse_address = True
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = Q(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT)); port = srv.server_address[1]; threading.Thread(target=srv.serve_forever, daemon=True).start()
res = []
def ok(c, m): res.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m)
FN = ['news', 'ai', 'push', 'points', 'recruit', 'turn', 'game', 'store']
def check(b, behavior, guard=lambda: (404, '<html>404</html>')):
    ctx = b.new_context(); pg = ctx.new_page(); calls = []
    def route(r):
        u = r.request.url
        if '/.netlify/functions/' in u:
            name = u.split('/.netlify/functions/')[1].split('?')[0]; calls.append((name, r.request.method, r.request.headers.get('authorization')))
            s, body = behavior(name, r.request.method); return r.fulfill(status=s, content_type='application/json', body=body)
        if '/netlify/lib/' in u: calls.append(('static:' + u.split('/netlify/')[1].split('?')[0], r.request.method, r.request.headers.get('authorization'))); s, body = guard(); return r.fulfill(status=s, content_type='text/html' if s == 404 else 'text/javascript', body=body)
        return r.continue_()
    pg.route('**/*', route); pg.goto(f'http://127.0.0.1:{port}/deploy-check.html')
    pg.wait_for_function("document.querySelectorAll('#out .card').length >= 15", timeout=8000); pg.wait_for_timeout(300)
    v = pg.inner_text('#verdict'); out = pg.inner_text('#out'); ctx.close(); return v, out, calls
with sync_playwright() as p:
    b = p.chromium.launch()
    v, out, calls = check(b, lambda n, m: (404, '<html>Not Found</html>'))
    ok('SEMUA fungsi' in v and 'CARA DEPLOY' in v, 'skenario A (semua 404): vonis = masalah cara deploy')
    ok(out.count('404 TIDAK TERBIT') == 8, 'skenario A: delapan fungsi (termasuk game & store) ditandai 404 TIDAK TERBIT')
    ok(not any(c[0] == 'news-tick' for c in calls), 'news-tick (terjadwal) TIDAK pernah dipanggil oleh halaman pemeriksa')
    ok(all(not c[2] for c in calls) and all(c[1] == 'GET' for c in calls if c[0] not in ('game', 'store')), 'semua probe tanpa header Authorization/token; semuanya GET kecuali probe konfigurasi game & store (POST tanpa token)')
    v, out, _ = check(b, lambda n, m: (502, json.dumps({'errorMessage': "Cannot find module '../lib/fsrest'", 'errorType': 'Runtime.ImportModuleError'})) if n == 'news' else (405, '{"error":"POST only"}'))
    ok('Sebagian fungsi bermasalah: news' in v and '../lib' in v, 'skenario B (news gagal memuat modul): vonis menunjuk news & pemaketan ../lib')
    ok("Cannot find module '../lib/fsrest'" in out and '502 GAGAL DIMUAT' in out, 'skenario B: pesan modul hilang ditampilkan')
    v, out, _ = check(b, lambda n, m: (401, '{"error":"no token"}') if (n == 'turn' or (n in ('game', 'store') and m == 'POST')) else (405, '{"error":"POST only"}'))
    ok('Semua fungsi terbit' in v and '?aipdiag=1' in v, 'skenario C (normal): vonis = terbit; mengarahkan ke ?aipdiag=1')
    # Dibaca DARI version.json, tidak dipaku. Versi yang dipaku membuat uji ini gagal
    # pada setiap rilis — dan itu memang yang terjadi: berkas ini masih memaku 'v48'
    # sampai v50, sehingga rilis v49 ikut membawa kegagalan ini tanpa disadari.
    _vj = json.load(io.open(os.path.join(ROOT, 'version.json'), encoding='utf-8'))
    ok(_vj['name'] in out, "version.json terbaca halaman pemeriksa (%s)" % _vj['name'])
    # PENJAGA BARU (v50): cap BUILD di index.html HARUS sama dengan build di version.json.
    # Kalau beda, verCheck() menyimpulkan halaman ini basi dan memasang spanduk
    # "Versi baru MSFX tersedia." YANG TIDAK PERNAH HILANG — memuat ulang tidak
    # mengubah BUILD yang tertanam di dokumen. Spanduk itu juga menutupi tombol di
    # bagian atas layar. Kesalahan ini NYATA TERJADI saat menaikkan v49 -> v50
    # (version.json dicap ulang, index.html tidak) dan hanya tertangkap oleh uji UI
    # Store yang kliknya terhalang spanduk. Dijaga di sini supaya tidak terulang.
    _idx = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    _m = re.search(r'const BUILD = "([^"]+)"', _idx)
    ok(bool(_m), 'index.html memuat cap BUILD')
    ok(bool(_m) and _m.group(1) == _vj['build'],
       'cap BUILD index.html == build version.json (%s vs %s) — kalau beda, spanduk "versi baru" muncul selamanya'
       % (_m.group(1) if _m else '?', _vj['build']))
    ok('store: konfigurasi' in out and 'STORE_V2' in out and 'store/st-loader.js (Store)' in out and 'store/st.css (Store)' in out and 'store/st-cart.js (Store)' in out and 'store/st-orders.js (Store)' in out and 'store/st-img.js (Store)' in out and 'store/st-pay.js (Store)' in out and 'store/st-payadm.js (Store)' in out and 'store/st-setup.js (Store)' in out, 'skenario C: probe backend Store (POST tanpa token -> 401) + file modul store/ dilaporkan; saklar STORE_V2 dijelaskan')
    ok('AKTIF' in out and 'menolak permintaan tanpa login' in out, 'skenario C: probe konfigurasi game (POST tanpa token -> 401) -> "AKTIF"')
    ok('404 TERTUTUP' in out and any(c[0] == 'static:lib/gc-quiz-bank.js' for c in _), 'skenario C: pelindung kode server memeriksa /netlify/lib/gc-quiz-bank.js -> 404 TERTUTUP')
    v, out, _ = check(b, lambda n, m: (503, '{"ok":false,"code":"not_configured"}') if (n == 'game' and m == 'POST') else (405, '{"error":"POST only"}'))
    ok('BELUM DIKONFIGURASI' in out and 'Mode Latihan tetap berjalan' in out, 'skenario D: game 503 not_configured -> peringatan jelas, Mode Latihan tetap berjalan')
    v, out, _ = check(b, lambda n, m: (503, '{"ok":false,"code":"not_configured"}') if (n == 'store' and m == 'POST') else (405, '{"error":"POST only"}'))
    ok('FIREBASE_SERVICE_ACCOUNT belum terbaca di fungsi store' in out, 'skenario D3: store 503 not_configured -> peringatan jelas')
    v, out, _ = check(b, lambda n, m: (503, '{"ok":false,"code":"disabled"}') if (n == 'game' and m == 'POST') else (405, '{"error":"POST only"}'))
    ok('DINONAKTIFKAN' in out and 'GC_OFFICIAL' in out, 'skenario D2: GC_OFFICIAL mati (503 disabled) -> dilaporkan sebagai sengaja dinonaktifkan')
    v, out, _ = check(b, lambda n, m: (405, '{"error":"POST only"}'), guard=lambda: (200, 'module.exports = { a: 0 };'))
    ok('TERBUKA' in out and 'BAHAYA' in out, 'skenario E: file kode server tersaji publik (200 berisi JS) -> pelindung menandai TERBUKA / BAHAYA')
    # ---- overlay ?aipdiag=1 pada index.html asli
    spec = importlib.util.spec_from_file_location('t', os.path.join(ROOT, 'tests', 'aip-room.test.py')); t = importlib.util.module_from_spec(spec); spec.loader.exec_module(t)
    def overlay(role, news, wait=1800):
        r = t.run(b, role, news, '', query='?aipdiag=1'); pg = r['pg']; pg.wait_for_timeout(wait)
        txt = pg.evaluate("(document.getElementById('aipdiag')||{}).innerText||''"); r['txt'] = txt; return r
    A = lambda **k: {'status': 200, 'body': {'ok': True, **k}}
    r = overlay('FOUNDER', A(audience='off', allowed=False, admin=True, why='audience_off', role='FOUNDER'))
    ok('Alasan server: audience_off' in r['txt'] and 'allowed / admin: false / true' in r['txt'] and 'Room aipred di daftar: ya' in r['txt'] and 'Role (versi server): FOUNDER' in r['txt'], 'overlay: Founder + audiens off -> alasan, role, allowed/admin & status room tampil'); r['ctx'].close()
    r = overlay('FOUNDER', A(audience='internal', allowed=False, admin=False, why='role_not_permitted', role='founder'))
    ok('Alasan server: role_not_permitted' in r['txt'] and 'Role (versi server): founder' in r['txt'] and 'Room aipred di daftar: tidak' in r['txt'], 'overlay: role "founder" huruf kecil terlihat jelas sebagai penyebab (server menolak)'); r['ctx'].close()
    r = overlay('FOUNDER', {'status': 404, 'body': {}}); ok('HTTP: 404' in r['txt'] and 'Tahap: access_failed' in r['txt'] and 'Room aipred di daftar: tidak' in r['txt'], 'overlay: fungsi 404 -> HTTP 404 / access_failed terlihat'); r['ctx'].close()
    r = overlay('FOUNDER', 'badjson'); ok('respons bukan JSON' in r['txt'], 'overlay: HTTP 200 berisi HTML -> terdiagnosis "respons bukan JSON"'); r['ctx'].close()
    r = overlay('FOUNDER', A(audience='internal', allowed=True, admin=True, why='allowed', role='FOUNDER'))
    ok('SECRET-ID-TOKEN' not in r['txt'] and 'Authorization' not in r['txt'], 'overlay tidak memuat ID token'); r['ctx'].close()
    # tanpa parameter: overlay TIDAK muncul
    r = t.run(b, 'FOUNDER', A(audience='internal', allowed=True, admin=True, why='allowed', role='FOUNDER'), ''); r['pg'].wait_for_timeout(800)
    ok(r['pg'].evaluate("!document.getElementById('aipdiag')"), 'tanpa ?aipdiag=1 overlay tidak muncul (pengguna biasa tidak terganggu)'); r['ctx'].close()
    b.close()
bad = [m for o, m in res if not o]; print(f'\nHASIL: {len(res) - len(bad)} lulus, {len(bad)} gagal'); sys.exit(1 if bad else 0)
