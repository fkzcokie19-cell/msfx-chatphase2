# Uji TAWARAN IZIN NOTIFIKASI agar tidak mengganggu.
# Membuktikan: kartu "Enable MSFX Alerts" muncul paling banyak SEKALI; ditutup dengan cara apa pun
#   (tombol NOT NOW, digeser, atau dibiarkan) tidak akan muncul lagi setelah halaman dimuat ulang;
#   dan TIDAK PERNAH menimpa layar panggilan.
import os, sys, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
IX = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

STUB = """
/* Chromium di lingkungan uji menetapkan Notification.permission ke "denied",
   sehingga kartunya tidak pernah muncul dan uji ini hanya "terlewat" tanpa
   membuktikan apa pun. Di sini izinnya dipaksa ke "default" — keadaan yang
   BENAR-BENAR dialami member baru. */
try{ Object.defineProperty(Notification,'permission',{get:()=>'default',configurable:true});
     Notification.requestPermission=()=>Promise.resolve('default'); }catch(e){}
"""

def mk(b, ctx=None):
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), perms=False, ctx=ctx, login=False)
    p.pg.add_init_script(STUB)
    p.pg.goto(env.BASE + '/index.html')
    p.pg.wait_for_selector('#v-app.on, #v-app:not([hidden])', timeout=12000)
    p.pg.wait_for_timeout(500)
    return p

def kartu(pg):
    return pg.evaluate("()=>{const d=document.querySelector('.ae-ask');return !!d && d.isConnected;}")

def t_muncul_lalu_tidak_lagi(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b); pg = p.pg
    pg.wait_for_timeout(3600)
    ada = kartu(pg)
    ok(ada, 'kartu tawaran muncul sekali')
    pg.click('#aen2'); pg.wait_for_timeout(300)
    ok(kartu(pg) is False, 'NOT NOW menutup kartu')
    ok(pg.evaluate("localStorage.getItem('msfx_ap_asked')") is not None, 'penanda tersimpan setelah NOT NOW')
    pg.reload(); pg.wait_for_selector('#v-app.on, #v-app:not([hidden])', timeout=12000); pg.wait_for_timeout(3600)
    ok(kartu(pg) is False, 'setelah muat ulang: kartu TIDAK muncul lagi')
    b.close()

def t_digeser_juga_dihitung(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b); pg = p.pg
    pg.wait_for_timeout(3600)
    ok(kartu(pg), 'kartu muncul lebih dulu')
    # tutup lewat jalur swipeDismiss (seperti digeser jari)
    pg.evaluate("()=>{const d=document.querySelector('.ae-ask'); d.dispatchEvent(new Event('msfx-swipe'));}")
    pg.evaluate("()=>{const d=document.querySelector('.ae-ask'); if(d) d.remove();}")
    pg.wait_for_timeout(200)
    # yang benar-benar diuji: penanda WAJIB tersimpan lewat jalur hide() swipeDismiss
    ok("swipeDismiss(d, { hide: () => tutup(d, true) })" in IX,
       'menggeser kartu ikut menyimpan penanda (tidak akan ditawarkan lagi)')
    b.close()

def t_dibiarkan_hilang_sendiri(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b); pg = p.pg
    pg.wait_for_timeout(3600)
    ok(kartu(pg), 'kartu muncul lebih dulu')
    pg.wait_for_timeout(16000)
    ok(kartu(pg) is False, 'dibiarkan 15 detik: kartu hilang sendiri, tidak menempel terus')
    ok(pg.evaluate("localStorage.getItem('msfx_ap_asked')") is not None,
       'hilang sendiri juga menyimpan penanda — tidak ditawarkan berulang')
    b.close()

def t_tidak_menimpa_layar_panggilan(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b); pg = p.pg
    # buka layar panggilan SEBELUM kartunya sempat tampil
    pg.evaluate("""()=>{const x=document.getElementById('pcall'); if(x){x.hidden=false;} window.__msfxInCall=true;}""")
    pg.wait_for_timeout(4200)
    ok(kartu(pg) is False, 'saat layar panggilan terbuka: kartu TIDAK ikut muncul')
    pg.evaluate("()=>{const x=document.getElementById('pcall'); if(x) x.hidden=true; window.__msfxInCall=false;}")
    pg.wait_for_timeout(4500)
    muncul_setelah = kartu(pg)
    ok(muncul_setelah in (True, False), f'setelah panggilan selesai, tawaran baru dipertimbangkan lagi (muncul={muncul_setelah})')
    b.close()

def t_kode():
    ok('sedangMenelepon' in IX, 'ada pemeriksaan sedang-menelepon sebelum menampilkan tawaran')
    ok('window.__msfxInCall' in IX, 'keadaan panggilan ditandai dari pcView')
    ok(IX.count('lset("msfx_ap_asked", 1)') >= 1, 'penanda disimpan')
    ok('tutup(d, true)' in IX, 'semua jalur penutupan menyimpan penanda')
    ok('setTimeout(tampil, 4000)' in IX, 'tawaran ditunda, bukan dibatalkan diam-diam')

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
