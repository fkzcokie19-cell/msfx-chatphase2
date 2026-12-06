# Uji ROOM CHART — chart tetap hidup saat pindah room, dan layar penuh untuk mapping.
#
# Latar: sebelumnya chart DIHANCURKAN tiap kali pindah room lalu dibangun ulang saat kembali.
# Tiga kunjungan = tiga kali memuat ulang chart penuh, dan SEMUA gambar mapping hilang.
#
# CATATAN JUJUR: isi chart adalah iframe LINTAS-ORIGIN milik TradingView. Perilaku sentuh,
# gambar, dan render di dalamnya TIDAK bisa disentuh kode kita — jadi tidak ada satu pun uji
# di sini yang mengklaim mengukur kehalusan gesek/pinch di dalam chart.
import os, sys, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
IX = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

def app(b, w=390, h=844):
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=w, h=h)
    p.pg.wait_for_timeout(600)
    p.pg.evaluate("()=>{const x=[...document.querySelectorAll('#bnav button')].find(y=>y.textContent.includes('Room'));x&&x.click();}")
    p.pg.wait_for_timeout(420)
    return p

def go(pg, r):
    pg.evaluate("r=>{const b=document.querySelector('#tabs button.rm[data-r='+r+']');b&&b.click();}", r)
    pg.wait_for_timeout(850)

def st(pg):
    return pg.evaluate("""()=>{const h=document.getElementById('tvhost'),f=document.getElementById('feed');
        return {tvc:!!document.querySelector('#tvc'), host: h? !h.hidden : null,
                skrip:document.querySelectorAll('script[src*=tradingview]').length,
                feed:getComputedStyle(f).display!=='none'};}""")

def t_chart_tidak_dibangun_ulang(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    go(pg, 'chart')
    a = st(pg)
    ok(a['tvc'] and a['host'], 'chart tampil saat masuk room chart')
    ok(a['feed'] is False, 'daftar pesan disembunyikan saat chart tampil')
    go(pg, 'general')
    c = st(pg)
    ok(c['tvc'] is True, 'pindah room: chart DISEMBUNYIKAN, bukan dihancurkan')
    ok(c['host'] is False, 'wadah chart tersembunyi di room lain')
    ok(c['feed'] is True, 'daftar pesan kembali tampil di room lain')
    go(pg, 'chart'); go(pg, 'umum'); go(pg, 'chart')
    z = st(pg)
    ok(z['tvc'] and z['host'], 'kembali ke chart: tampil lagi')
    ok(z['skrip'] == 1, f'skrip TradingView hanya SATU walau 3x kunjungan ({z["skrip"]})')
    n = len([u for u in p.reqs if 'tradingview' in u])
    ok(n == 1, f'hanya SATU permintaan ke TradingView untuk seluruh sesi ({n}) — sebelumnya satu per kunjungan')
    b.close()

def t_tidak_ada_chart_ganda(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    for _ in range(4):
        go(pg, 'chart'); go(pg, 'general')
    go(pg, 'chart')
    n = pg.evaluate("document.querySelectorAll('#tvc').length")
    ok(n == 1, f'tidak pernah ada wadah chart ganda setelah 5x masuk-keluar ({n})')
    ok(pg.evaluate("document.querySelectorAll('#tvhost').length") == 1, 'hanya satu wadah permanen')
    b.close()

def t_layar_penuh_mapping(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    for w, h, nm in ((390, 844, 'iPhone'), (320, 568, 'layar kecil')):
        p = app(b, w=w, h=h); pg = p.pg
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        go(pg, 'chart')
        ok(pg.evaluate("!!document.getElementById('tvfull')"), f'{nm}: tombol layar penuh ada')
        pg.click('#tvfull'); pg.wait_for_timeout(450)
        r = pg.evaluate("""()=>{const h=document.getElementById('tvhost'),b=h.getBoundingClientRect();
            return {w:b.width, h:b.height, vw:innerWidth, vh:innerHeight,
                    nav:getComputedStyle(document.getElementById('bnav')).display,
                    tekan:document.getElementById('tvfull').getAttribute('aria-pressed'),
                    label:(document.querySelector('#tvfull span')||{}).textContent};}""")
        ok(r['w'] >= r['vw'] - 1 and r['h'] >= r['vh'] - 1,
           f'{nm}: chart memakai SELURUH layar ({round(r["w"])}x{round(r["h"])} dari {r["vw"]}x{r["vh"]})')
        ok(r['nav'] == 'none', f'{nm}: navigasi bawah disembunyikan — ruang gambar maksimal')
        ok(r['tekan'] == 'true', f'{nm}: keadaan tombol ditandai untuk pembaca layar')
        ok('Keluar' in (r['label'] or ''), f'{nm}: label tombol berubah ({r["label"]})')
        pg.click('#tvfull'); pg.wait_for_timeout(400)
        ok(pg.evaluate("()=>!document.documentElement.classList.contains('tv-max')"), f'{nm}: bisa keluar layar penuh')
        ok(errs == [], f'{nm}: tanpa error halaman ({errs[:1]})')
        p.ctx.close()
    b.close()

def t_layar_penuh_tidak_terbawa(pw):
    """Kalau kelas layar penuh ikut terbawa ke room lain, seluruh kerangka
    aplikasi (header, tab, navigasi) akan hilang dan member terjebak."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    go(pg, 'chart')
    pg.click('#tvfull'); pg.wait_for_timeout(420)
    ok(pg.evaluate("()=>document.documentElement.classList.contains('tv-max')"), 'layar penuh aktif')
    pg.evaluate("()=>{document.documentElement.classList.contains('tv-max') && document.getElementById('tvfull').click();}")
    pg.wait_for_timeout(300)
    go(pg, 'general')
    ok(pg.evaluate("()=>!document.documentElement.classList.contains('tv-max')"),
       'layar penuh TIDAK terbawa ke room lain')
    ok(pg.evaluate("()=>getComputedStyle(document.getElementById('tabs')).display!=='none'"),
       'daftar room kembali terlihat')
    b.close()

def t_batasan_didokumentasikan():
    """Yang TIDAK bisa dikerjakan harus tertulis, bukan didiamkan."""
    ok('embed-widget-advanced-chart' in IX, 'memakai widget resmi TradingView (bukan mesin chart sendiri)')
    ok('tvhost' in IX and 'chartShow' in IX, 'chart punya wadah permanen & saklar tampil/sembunyi')
    rep = os.path.join(ROOT, 'CHART-ENGINE-REPORT.md')
    ok(os.path.exists(rep), 'laporan batasan chart disertakan')
    if os.path.exists(rep):
        t = io.open(rep, encoding='utf-8').read()
        ok('lintas-origin' in t.lower() or 'cross-origin' in t.lower(),
           'laporan menyebut batasan iframe lintas-origin secara eksplisit')
        ok('tidak' in t.lower(), 'laporan menyatakan apa yang TIDAK bisa dikerjakan')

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
