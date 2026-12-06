# Uji TAUTAN PERMANEN ROOM (direct link / deep link) + tombol Bagikan.
#
# APA YANG DIBUKTIKAN
#   - ?room=<id> membuka room itu langsung, bukan halaman Chats
#   - tautannya bertahan melewati alur masuk: dibuka tanpa login -> layar masuk
#     -> setelah masuk, room-nya yang terbuka (parameter tidak hilang)
#   - room khusus staf TETAP ditolak walau dibuka lewat tautan langsung
#     (tautan = jalur navigasi, BUKAN bukti autentikasi)
#   - tombol Bagikan menghasilkan URL permanen yang benar, memakai Web Share
#     API bila ada, jatuh ke clipboard, lalu ke salin-manual
#   - URL yang dibagikan tidak memuat token/kredensial apa pun
#
# APA YANG TIDAK DIBUKTIKAN DI SINI
#   - Firestore Security Rules sungguhan (lihat chat-rules.test.js + emulator
#     yang masih NOT TESTED). Di sini Firestore adalah tiruan di memori, jadi
#     penolakan room staf yang diuji adalah penolakan SISI KLIEN.
#   - Safari/WebView iPhone sungguhan.
#
# Jalankan: python3 tests/room-link.test.py
import os, sys, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok

def mk(b, who='me', **kw):
    kw.setdefault('seed', C.world())
    return C.CP(env, b, UID[who], C.ROLES[who], C.NAMES[who], **kw)

def vis(pg, sel):
    return pg.evaluate("""s=>{const e=document.querySelector(s); if(!e) return false;
      const r=e.getBoundingClientRect(), c=getComputedStyle(e);
      return r.width>0&&r.height>0&&c.display!=='none'&&c.visibility!=='hidden';}""", sel)

print("\n" + "=" * 68)
print("UJI TAUTAN PERMANEN ROOM + BAGIKAN")
print("=" * 68)

with sync_playwright() as pw:
    b = pw.chromium.launch(args=C.CHROME_ARGS)

    # ---------------------------------------------------------------- A
    print("\n--- A. tautan langsung saat sudah masuk ---")
    p = mk(b, query='?room=general'); pg = p.pg
    pg.wait_for_selector('#v-app.inchat', timeout=9000); pg.wait_for_timeout(600)
    # Nama tampilan room 'general' kini "Diskusi Eksklusif"; id-nya tidak diubah
    # supaya tautan yang sudah beredar tetap sah.
    ok('Diskusi Eksklusif' in pg.inner_text('#rname'),
       f"?room=general langsung membuka room-nya (judul: {pg.inner_text('#rname')!r})")
    ok(pg.evaluate("document.getElementById('v-app').classList.contains('inchat')"),
       'masuk ke tampilan room, bukan berhenti di daftar Chats')
    ok('room=general' in pg.url, 'URL tetap memuat ?room=general setelah room terbuka (refresh tetap ke sini)')
    p.ctx.close()

    # room lain lewat tautan yang sama bentuknya
    p = mk(b, query='?room=forex'); pg = p.pg
    pg.wait_for_selector('#v-app.inchat', timeout=9000); pg.wait_for_timeout(500)
    ok('Forex' in pg.inner_text('#rname'), 'pola tautan yang sama bekerja untuk room lain (?room=forex)')
    p.ctx.close()

    # id room yang tidak ada tidak boleh membuat aplikasi rusak
    p = mk(b, query='?room=tidak-ada-room-ini'); pg = p.pg
    pg.wait_for_timeout(2200)
    ok(not p.errs, f'id room tak dikenal tidak menimbulkan error halaman ({p.errs[:1]})')
    p.ctx.close()

    # ---------------------------------------------------------------- B
    print("\n--- B. tautan bertahan melewati alur masuk ---")
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), login=False)
    pg = p.pg
    # Stub Firebase bawaan harness SELALU menyediakan user, jadi keadaan "belum
    # masuk" harus dibuat sendiri: user disimpan dulu lalu dikosongkan sebelum
    # halaman boot. Skrip init berjalan berurutan, jadi yang ini jalan setelah
    # skrip milik chatfs yang membuat __STUB.
    pg.add_init_script("if(window.__STUB){window.__SAVED_USER=window.__STUB.user;window.__STUB.user=null;}")
    pg.goto(env.BASE + '/index.html?room=general')
    pg.wait_for_timeout(1200)
    ok(vis(pg, '#v-auth') or vis(pg, '#aform'),
       'belum masuk -> berhenti di layar masuk, BUKAN langsung ke room')
    ok('room=general' in pg.url, 'parameter room tidak hilang saat layar masuk ditampilkan')
    ok(not vis(pg, '#v-app'), 'room TIDAK bocor ke pengguna yang belum masuk')
    # Masuk: kembalikan user lalu picu onAuthStateChanged seperti Firebase asli.
    pg.evaluate("()=>{window.__STUB.user=window.__SAVED_USER;window.__authcb&&window.__authcb(window.__STUB.user);}")
    pg.wait_for_timeout(400)
    landed = False
    try:
        pg.wait_for_selector('#v-app.inchat', timeout=9000); pg.wait_for_timeout(500)
        landed = 'Diskusi Eksklusif' in pg.inner_text('#rname')
    except Exception:
        landed = False
    ok(landed, 'setelah masuk, pengguna dikembalikan ke room tujuan tautan (bukan ke Chats)')
    p.ctx.close()

    # ---------------------------------------------------------------- C
    print("\n--- C. tautan BUKAN bukti autentikasi ---")
    p = mk(b, query='?room=journal'); pg = p.pg   # journal = STAFF_ROOMS
    pg.wait_for_timeout(2400)
    composer_open = vis(pg, '#inp') or vis(pg, '#send')
    ok(not composer_open,
       'member biasa membuka tautan room staf (?room=journal) TIDAK mendapat hak posting')
    p.ctx.close()

    # ---------------------------------------------------------------- D
    print("\n--- D. tombol Bagikan ---")
    p = mk(b).room(); pg = p.pg
    ok(vis(pg, '#rshare'), 'tombol Bagikan tampil di header room')
    bx = pg.evaluate("()=>{const r=document.getElementById('rshare').getBoundingClientRect();return{w:r.width,h:r.height};}")
    ok(bx['w'] >= 40 and bx['h'] >= 40, f"target sentuh tombol Bagikan >= 40px ({round(bx['w'])}x{round(bx['h'])})")

    # URL permanennya diambil dari PERILAKU tombolnya (lewat Web Share API yang
    # disadap), bukan dengan memanggil fungsi internal. Yang diuji jadi apa yang
    # benar-benar sampai ke pengguna, bukan detail implementasi.
    pg.evaluate("""()=>{window.__shared=null;
      navigator.share = async (d)=>{window.__shared=d;};}""")
    pg.click('#rshare'); pg.wait_for_timeout(350)
    sh = pg.evaluate("window.__shared")
    ok(sh is not None, 'Web Share API dipakai lebih dulu saat tersedia')
    url = (sh or {}).get('url', '')

    ok(url.endswith('?room=general'), f'URL permanen berakhiran ?room=general ({url})')
    ok(url.startswith('http'), 'URL permanen absolut (bisa ditempel ke WhatsApp/Telegram)')
    ok('index.html' not in url, 'URL bersih tanpa index.html')
    ok(not re.search(r'token|idToken|apikey|api_key|password|secret|uid=', url, re.I),
       'URL TIDAK memuat token, kredensial, atau uid')
    ok(sh is not None and 'Diskusi Eksklusif' in (sh.get('title', '') + sh.get('text', '')),
       'konten share menyebut nama room')

    # Pengguna membatalkan share -> bukan kegagalan, tidak ada pesan apa pun
    pg.evaluate("""()=>{const e=new Error('batal'); e.name='AbortError';
      navigator.share = async ()=>{throw e;};}""")
    pg.click('#rshare'); pg.wait_for_timeout(350)
    ok(not vis(pg, '.shr'), 'share dibatalkan pengguna -> tidak memunculkan pesan apa pun')

    # Tanpa Web Share API -> clipboard
    pg.evaluate("""()=>{delete navigator.share; window.__copied=null;
      Object.defineProperty(navigator,'clipboard',{configurable:true,
        value:{writeText:async t=>{window.__copied=t;}}});}""")
    pg.click('#rshare'); pg.wait_for_timeout(350)
    cp = pg.evaluate("window.__copied")
    ok(cp is not None and cp.endswith('?room=general'), 'tanpa Web Share API -> URL disalin ke clipboard')
    ok(vis(pg, '.shr'), 'ada umpan balik terlihat setelah disalin (bukan diam-diam)')

    # Clipboard ditolak -> URL ditampilkan agar bisa disalin manual
    pg.evaluate("""()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,
        value:{writeText:async ()=>{throw new Error('ditolak');}}});}""")
    pg.click('#rshare'); pg.wait_for_timeout(350)
    ok(vis(pg, '.shr'), 'clipboard ditolak -> tetap ada jalan keluar yang terlihat')
    txt = pg.inner_text('.shr')
    ok('?room=general' in txt, 'URL-nya ditampilkan utuh untuk disalin manual (tombol bukan dekorasi)')
    p.ctx.close()

    # ---------------------------------------------------------------- E
    print("\n--- E. lebar layar ---")
    for w in (390, 768, 1024):
        p = mk(b, w=w, h=800).room(); pg = p.pg
        ok(vis(pg, '#rshare'), f'{w}px: tombol Bagikan terlihat')
        p.ctx.close()

    b.close()

print("\n" + "=" * 68)
print("TAUTAN PERMANEN ROOM")
print("=" * 68)
fails = env.summary()
env.stop()
if fails: sys.exit(1)
