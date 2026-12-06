# Uji TOMBOL MSFX AI YANG BISA DIGESER (index.html asli, Chromium).
# Membuktikan: ketukan biasa TETAP membuka panel; geseran memindahkan tombol dan TIDAK
#   ikut membuka panel; setelah dilepas menempel ke tepi terdekat; posisi diingat setelah
#   muat ulang; tidak pernah terlempar ke luar layar saat ukuran layar berubah;
#   tombol tetap tersembunyi saat modal terbuka.
import os, sys, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok

def app(b, w=390, h=844, ctx=None):
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=w, h=h, ctx=ctx)
    p.pg.wait_for_timeout(500)
    return p

def box(pg):
    return pg.evaluate("""()=>{const f=document.getElementById('mai-fab');const r=f.getBoundingClientRect();
        return {x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2,
                vis:getComputedStyle(f).display!=='none'};}""")

def drag(pg, to_x, to_y):
    b0 = box(pg)
    pg.mouse.move(b0['cx'], b0['cy'])
    pg.mouse.down()
    for i in range(1, 7):                       # beberapa langkah: gerakan nyata, bukan lompatan
        pg.mouse.move(b0['cx'] + (to_x - b0['cx']) * i / 6, b0['cy'] + (to_y - b0['cy']) * i / 6)
        pg.wait_for_timeout(25)
    pg.mouse.up(); pg.wait_for_timeout(300)

def t_ketukan_tetap_membuka_panel(pw):
    # Penanda terbuka = kelas `mai-open` pada elemen #mai-root (BUKAN <html>,
    # dan BUKAN atribut hidden pada #mai-pn yang memang selalu false). Dua
    # ukuran pertama saya salah alamat dan sempat menuduh ada regresi yang
    # sebenarnya tidak ada.
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    ok(box(pg)['vis'], 'tombol MSFX AI terlihat')
    pg.click('#mai-fab'); pg.wait_for_timeout(450)
    ok(pg.evaluate("()=>{const r=document.getElementById('mai-root');return !!r&&r.classList.contains('mai-open');}"),
       'ketukan biasa MEMBUKA panel MSFX AI')
    b.close()

def t_geser_memindahkan_dan_tidak_membuka(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    awal = box(pg)
    drag(pg, 60, 300)
    akhir = box(pg)
    ok(abs(akhir['x'] - awal['x']) > 20 or abs(akhir['y'] - awal['y']) > 20,
       f'geseran BENAR-BENAR memindahkan tombol ({round(awal["x"])},{round(awal["y"])} -> {round(akhir["x"])},{round(akhir["y"])})')
    ok(pg.evaluate("()=>{const r=document.getElementById('mai-root');return !r||!r.classList.contains('mai-open');}"),
       'geseran TIDAK ikut membuka panel')
    ok(pg.evaluate("()=>!document.getElementById('mai-fab').classList.contains('mai-drag')"),
       'kelas penanda sedang-digeser dilepas setelah jari diangkat')
    # setelah digeser, ketukan biasa harus tetap bekerja
    pg.click('#mai-fab'); pg.wait_for_timeout(450)
    ok(pg.evaluate("()=>{const r=document.getElementById('mai-root');return !!r&&r.classList.contains('mai-open');}"),
       'setelah digeser, ketukan berikutnya tetap membuka panel')
    b.close()

def t_menempel_ke_tepi(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    W = pg.evaluate("innerWidth")
    drag(pg, W * 0.42, 420)                       # lepas sedikit di kiri tengah
    r = box(pg)
    ok(r['x'] <= 16, f'dilepas di kiri -> MENEMPEL ke tepi kiri (x={round(r["x"])})')
    drag(pg, W * 0.62, 420)                       # lepas sedikit di kanan tengah
    r2 = box(pg)
    ok(r2['x'] + r2['w'] >= W - 16, f'dilepas di kanan -> MENEMPEL ke tepi kanan (kanan={round(r2["x"]+r2["w"])} dari {W})')
    b.close()

def t_tidak_pernah_keluar_layar(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    W = pg.evaluate("innerWidth"); H = pg.evaluate("innerHeight")
    for tx, ty, nm in [(-500, -500, 'jauh ke kiri atas'), (W + 500, H + 500, 'jauh ke kanan bawah'),
                       (W + 500, -500, 'kanan atas'), (-500, H + 500, 'kiri bawah')]:
        drag(pg, tx, ty)
        r = box(pg)
        ok(r['x'] >= -1 and r['y'] >= -1 and r['x'] + r['w'] <= W + 1 and r['y'] + r['h'] <= H + 1,
           f'{nm}: tombol tetap di dalam layar ({round(r["x"])},{round(r["y"])})')
        ok(pg.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),
           f'{nm}: tidak menyebabkan scroll menyamping')
    b.close()

def t_tidak_keluar_layar_SAAT_digeser(pw):
    """Diukur DI TENGAH geseran, bukan hanya setelah dilepas.

    Uji mutasi membuktikan: menghapus penjepitan batas layar tetap lolos kalau
    hanya posisi akhir yang diperiksa, karena saat dilepas tombolnya memang
    ditempelkan ulang ke tepi. Yang bisa rusak adalah tombol yang hilang di luar
    layar selama jari masih menekan."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    W = pg.evaluate("innerWidth"); H = pg.evaluate("innerHeight")
    b0 = box(pg)
    pg.mouse.move(b0['cx'], b0['cy']); pg.mouse.down()
    buruk = []
    for tx, ty in [(-400, 200), (W + 400, 200), (200, -400), (200, H + 400)]:
        pg.mouse.move(tx, ty); pg.wait_for_timeout(60)
        r = box(pg)
        if r['x'] < -1 or r['y'] < -1 or r['x'] + r['w'] > W + 1 or r['y'] + r['h'] > H + 1:
            buruk.append((round(tx), round(ty), round(r['x']), round(r['y'])))
    pg.mouse.up(); pg.wait_for_timeout(250)
    ok(buruk == [], f'tombol TETAP di dalam layar selama digeser ke luar batas ({buruk})')
    r2 = box(pg)
    ok(r2['x'] >= -1 and r2['x'] + r2['w'] <= W + 1, 'posisi akhir juga di dalam layar')
    b.close()

def t_posisi_diingat(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    drag(pg, 40, 260)
    r1 = box(pg)
    simpan = pg.evaluate("localStorage.getItem('msfx_fab_pos')")
    ok(simpan and 'side' in simpan, f'posisi disimpan ({simpan})')
    pg.reload(); pg.wait_for_selector('#v-app.on, #v-app:not([hidden])', timeout=12000); pg.wait_for_timeout(900)
    r2 = box(pg)
    ok(abs(r2['x'] - r1['x']) < 6 and abs(r2['y'] - r1['y']) < 24,
       f'posisi DIINGAT setelah muat ulang ({round(r1["x"])},{round(r1["y"])} -> {round(r2["x"])},{round(r2["y"])})')
    b.close()

def t_ubah_ukuran_layar(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    drag(pg, 40, 700)
    pg.set_viewport_size({'width': 320, 'height': 480}); pg.wait_for_timeout(400)
    W = pg.evaluate("innerWidth"); H = pg.evaluate("innerHeight"); r = box(pg)
    ok(r['x'] >= -1 and r['y'] >= -1 and r['x'] + r['w'] <= W + 1 and r['y'] + r['h'] <= H + 1,
       f'layar mengecil: tombol dihitung ulang & tetap terlihat ({round(r["x"])},{round(r["y"])} di {W}x{H})')
    pg.set_viewport_size({'width': 1024, 'height': 768}); pg.wait_for_timeout(400)
    W2 = pg.evaluate("innerWidth"); r2 = box(pg)
    ok(r2['x'] + r2['w'] <= W2 + 1, f'layar membesar: tetap di dalam layar (kanan={round(r2["x"]+r2["w"])} dari {W2})')
    b.close()

def t_tetap_tersembunyi_saat_modal(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    drag(pg, 40, 300)
    pg.evaluate("()=>{const x=[...document.querySelectorAll('#bnav button')].find(y=>/Profile/i.test(y.textContent));x&&x.click();}")
    pg.wait_for_timeout(400); pg.click('#pr_rt'); pg.wait_for_timeout(450)
    ok(box(pg)['vis'] is False, 'tombol yang sudah digeser TETAP tersembunyi saat modal terbuka')
    pg.click('#pmx'); pg.wait_for_timeout(450)
    ok(box(pg)['vis'] is True, 'muncul lagi setelah modal ditutup')
    b.close()

def t_kode():
    IX = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    ok('touch-action:none' in IX, 'touch-action:none dipasang — kalau tidak, layar yang tergulir, bukan tombol yang bergeser')
    ok('setPointerCapture' in IX, 'pointer ditangkap supaya geseran tidak lepas saat jari keluar tombol')
    ok('stopImmediatePropagation' in IX, 'klik sesudah geseran ditelan supaya panel tidak ikut terbuka')
    ok('msfx_fab_pos' in IX, 'posisi disimpan per perangkat')
    ok('orientationchange' in IX, 'posisi dihitung ulang saat layar diputar')

def main():
    fns = [(n, f) for n, f in sorted(globals().items()) if n.startswith('t_') and callable(f)]
    with sync_playwright() as pw:
        for n, f in fns:
            try:
                f(pw) if f.__code__.co_argcount else f()
            except Exception as e:
                ok(False, f'{n} MELEMPAR: {type(e).__name__}: {str(e)[:240]}')
    env.stop()
    sys.exit(1 if env.summary() else 0)

if __name__ == '__main__':
    main()
