# Uji SISTEM NADA DERING PANGGILAN di Chromium nyata.
# Membuktikan: 5 berkas audio BENAR-BENAR ADA & bisa dimuat (bukan tombol pratinjau palsu);
#   katalog menolak id asing; dering berbunyi HANYA saat panggilan masuk dan BERHENTI saat
#   dijawab/ditolak/selesai; pratinjau terpisah dari dering; volume & saklar bekerja;
#   audio tidak bocor (tidak ada yang tertinggal berbunyi setelah panggilan berakhir).
# Jalankan: python3 tests/ringtone.test.py
import os, sys, re, io, json
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
IX = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
ENG = io.open(os.path.join(ROOT, 'ringtones', 'msfx-ringtones.js'), encoding='utf-8').read()
RDIR = os.path.join(ROOT, 'ringtones')

# ---------------------------------------------------------- berkas audio nyata
def t_berkas_audio_nyata():
    """Syarat eksplisit: 'Jangan membuat tombol preview palsu atau mengandalkan
    file audio yang tidak tersedia.' Jadi keberadaan & isinya diperiksa."""
    ids = re.findall(r'file:\s*"([^"]+)"', ENG)
    ok(len(ids) == 5, f'katalog menyebut tepat 5 berkas ({len(ids)})')
    for f in ids:
        p = os.path.join(RDIR, f)
        ada = os.path.exists(p)
        ok(ada, f'berkas audio ADA: {f}')
        if ada:
            n = os.path.getsize(p)
            ok(n > 8000, f'{f}: berukuran wajar ({n//1024} KB), bukan berkas kosong')
            ok(n < 400000, f'{f}: tidak kelewat besar untuk dimuat di HP ({n//1024} KB)')
            with open(p, 'rb') as fh: head = fh.read(3)
            ok(head[:3] == b'ID3' or head[:2] == b'\xff\xfb' or head[:2] == b'\xff\xf3',
               f'{f}: benar-benar berkas MP3 (header {head!r})')

def t_tidak_disimpan_di_firestore():
    ok('ringtones/' in IX, 'aset dilayani sebagai berkas statis, bukan dari Firestore')
    ok(not re.search(r'data:audio/[^"\']{200,}', ENG), 'tidak ada audio ditanam sebagai data URI raksasa')
    ok('ringtone' in IX and 'vol' in IX and 'callPrefs' in IX, 'yang disimpan hanya preferensi, bukan audionya')

# ---------------------------------------------------------- perilaku di browser
HARNESS = """<!doctype html><meta charset=utf-8><body>
<script>%s</script>
<script>
 window.__ev=[]; window.__els=[];
 /* new Audio() membuat elemen yang TIDAK menempel di DOM, jadi
    document.querySelectorAll('audio') selalu kosong. Elemen yang benar-benar
    dipakai mesin dering ditangkap di sini lewat kait play()/pause(), sekaligus
    mencatat urutannya supaya kebocoran audio bisa DIBUKTIKAN, bukan ditebak. */
 const _p=HTMLMediaElement.prototype.play, _s=HTMLMediaElement.prototype.pause;
 const keep=e=>{ if(window.__els.indexOf(e)<0) window.__els.push(e); };
 HTMLMediaElement.prototype.play=function(){keep(this);window.__ev.push('play:'+(this.src.split('/').pop()));return _p.apply(this,arguments);};
 HTMLMediaElement.prototype.pause=function(){keep(this);window.__ev.push('pause:'+(this.src.split('/').pop()));return _s.apply(this,arguments);};
 window.__aud=()=>window.__els;
</script></body>"""

def page(pw):
    """Halaman uji dilayani dari server lokal proyek, BUKAN origin palsu.
    Dengan begitu `ringtones/*.mp3` diambil lewat HTTP sungguhan dari berkas
    yang benar-benar akan ikut ter-deploy — bukan dari tiruan."""
    b = pw.chromium.launch(args=C.CHROME_ARGS + ['--autoplay-policy=no-user-gesture-required'])
    pg = b.new_context().new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    url = env.BASE + '/__ringtest.html'
    pg.route(url, lambda r: r.fulfill(status=200, content_type='text/html; charset=utf-8',
                                      body=HARNESS % ENG))
    pg.goto(url)
    pg.wait_for_function("window.MSFX_RING")
    return b, pg, errs

def t_katalog_dan_validasi(pw):
    b, pg, errs = page(pw)
    n = pg.evaluate("MSFX_RING.LIST.length")
    ok(n == 5, f'5 pilihan nada dering ({n})')
    nama = pg.evaluate("MSFX_RING.LIST.map(r=>r.name)")
    for w in ["MSFX Signature Gold", "MSFX Cyber Pulse", "MSFX Cinematic", "MSFX Digital Ring", "MSFX Classic Ring"]:
        ok(w in nama, f'nada dering wajib ada: {w}')
    # id asing WAJIB jatuh ke bawaan, bukan menghasilkan URL yang tidak ada
    for bad in ["../../x", "https://jahat.id/a.mp3", "tidak-ada", "", None, 7]:
        u = pg.evaluate("v=>MSFX_RING.urlOf(v)", bad)
        ok(u.startswith("ringtones/msfx-") and u.endswith(".mp3"),
           f'id asing {bad!r} -> jatuh ke bawaan ({u})')
    ok(pg.evaluate("MSFX_RING.valid('tidak-ada')") == pg.evaluate("MSFX_RING.DEFAULT_ID"),
       'id tak dikenal dipetakan ke nada bawaan')
    ok(not errs, f'tanpa error ({errs[:1]})')
    b.close()

def t_dering_berbunyi_dan_berhenti(pw):
    b, pg, errs = page(pw)
    pg.evaluate("MSFX_RING.setPrefs({id:'classic-ring',vol:0.5,on:true})")
    pg.evaluate("MSFX_RING.startRing()")
    pg.wait_for_timeout(400)
    ok(pg.evaluate("MSFX_RING.isRinging()") is True, 'dering BERBUNYI saat panggilan masuk')
    ok(pg.evaluate("MSFX_RING.isBlocked()") is False, 'audio tidak diblokir di lingkungan uji')
    st = pg.evaluate("""()=>{const a=[...document.querySelectorAll('audio')].concat([]);
        return {loop:MSFX_RING.isRinging(), ev:window.__ev.slice()};}""")
    ok(any(e.startswith('play:msfx-classic') for e in st['ev']), f'berkas yang dipilih yang diputar ({st["ev"][:2]})')
    waktu = pg.evaluate("()=>{const a=__aud().find(x=>!x.paused);return a?a.currentTime:0;}")
    ok(waktu > 0, f'audio benar-benar berjalan (currentTime={waktu:.2f})')
    ok(pg.evaluate("()=>{const a=__aud().find(x=>!x.paused);return !!a&&a.loop;}"),
       'dering BERULANG selama panggilan masih berdering')
    pg.evaluate("MSFX_RING.stopRing()")
    pg.wait_for_timeout(150)
    ok(pg.evaluate("MSFX_RING.isRinging()") is False, 'dering BERHENTI saat dihentikan')
    ok(pg.evaluate("()=>__aud().every(a=>a.paused)"),
       'tidak ada satu pun audio yang tertinggal berbunyi')
    t1 = pg.evaluate("()=>__aud()[0].currentTime")
    pg.wait_for_timeout(400)
    t2 = pg.evaluate("()=>__aud()[0].currentTime")
    ok(abs(t2 - t1) < 0.05, f'setelah berhenti, audio TIDAK diam-diam jalan lagi ({t1:.2f}->{t2:.2f})')
    ok(not errs, f'tanpa error ({errs[:1]})')
    b.close()

def t_saklar_dan_volume(pw):
    b, pg, errs = page(pw)
    pg.evaluate("MSFX_RING.setPrefs({on:false})")
    r = pg.evaluate("MSFX_RING.startRing()")
    pg.wait_for_timeout(200)
    ok(r is False and pg.evaluate("MSFX_RING.isRinging()") is False, 'saklar MATI: dering tidak berbunyi sama sekali')
    pg.evaluate("MSFX_RING.setPrefs({on:true,vol:0.25})")
    pg.evaluate("MSFX_RING.startRing()")
    pg.wait_for_timeout(250)
    v = pg.evaluate("()=>{const a=__aud().find(x=>!x.paused);return a?a.volume:-1;}")
    ok(abs(v - 0.25) < 0.01, f'volume dering mengikuti pengaturan ({v})')
    pg.evaluate("MSFX_RING.setPrefs({vol:0.9})")
    v2 = pg.evaluate("()=>{const a=__aud().find(x=>!x.paused);return a?a.volume:-1;}")
    ok(abs(v2 - 0.9) < 0.01, f'volume berubah saat sedang berdering ({v2})')
    # mematikan saklar saat berdering harus langsung menghentikannya
    pg.evaluate("MSFX_RING.setPrefs({on:false})")
    pg.wait_for_timeout(150)
    ok(pg.evaluate("MSFX_RING.isRinging()") is False, 'mematikan saklar saat berdering langsung menghentikan suara')
    for bad in [-5, 9, "x", None]:
        pg.evaluate("v=>MSFX_RING.setPrefs({vol:v})", bad)
        vv = pg.evaluate("MSFX_RING.getPrefs().vol")
        ok(0 <= vv <= 1, f'volume tidak sah {bad!r} dijepit ke rentang sah ({vv})')
    ok(not errs, f'tanpa error ({errs[:1]})')
    b.close()

def t_pratinjau_terpisah_dari_dering(pw):
    b, pg, errs = page(pw)
    pg.evaluate("MSFX_RING.setPrefs({on:true,vol:.6,id:'cinematic'})")
    pg.evaluate("MSFX_RING.startRing()"); pg.wait_for_timeout(300)
    pg.evaluate("MSFX_RING.preview('cyber-pulse')"); pg.wait_for_timeout(300)
    ok(pg.evaluate("MSFX_RING.isRinging()") is True, 'pratinjau TIDAK memotong dering panggilan masuk')
    ok(pg.evaluate("MSFX_RING.isPreviewing()") is True, 'pratinjau berbunyi')
    ok(pg.evaluate("()=>__aud().filter(a=>!a.paused).length") == 2,
       'dering & pratinjau memakai elemen audio TERPISAH')
    pg.evaluate("MSFX_RING.stopPreview()"); pg.wait_for_timeout(150)
    ok(pg.evaluate("MSFX_RING.isPreviewing()") is False, 'pratinjau bisa dihentikan')
    ok(pg.evaluate("MSFX_RING.isRinging()") is True, 'menghentikan pratinjau tidak ikut mematikan dering')
    ok(pg.evaluate("()=>__aud().filter(a=>!a.loop).length>=1"), 'pratinjau tidak berulang')
    ok(pg.evaluate("MSFX_RING.preview('classic-ring') && true"), 'pratinjau bisa berganti nada')
    pg.evaluate("MSFX_RING.stopRing(); MSFX_RING.stopPreview()"); pg.wait_for_timeout(150)
    ok(pg.evaluate("()=>__aud().every(a=>a.paused)"), 'semua audio berhenti bersih')
    ok(not errs, f'tanpa error ({errs[:1]})')
    b.close()

def t_keadaan_panggilan_menyetir_dering(pw):
    """INI uji yang sebenarnya menjaga syarat utama: dering berbunyi HANYA saat
    panggilan masuk, dan BERHENTI saat dijawab / ditolak / dibatalkan / selesai.

    Versi pertama berkas ini hanya mencocokkan teks kode, dan uji mutasi
    membuktikan penghapusan stopRing() LOLOS tanpa ketahuan. Sekarang
    perilakunya yang dijalankan."""
    b, pg, errs = page(pw)
    pg.evaluate("MSFX_RING.setPrefs({on:true,vol:.5,id:'classic-ring'})")

    pg.evaluate("MSFX_RING.applyCallState('incoming')"); pg.wait_for_timeout(260)
    ok(pg.evaluate("MSFX_RING.isRinging()") is True, 'keadaan "incoming" -> dering BERBUNYI')

    # setiap jalan keluar panggilan WAJIB menghentikan dering
    for st in ['active', 'outgoing', None, 'ended', 'rejected', 'cancelled']:
        pg.evaluate("MSFX_RING.applyCallState('incoming')"); pg.wait_for_timeout(180)
        ok(pg.evaluate("MSFX_RING.isRinging()") is True, f'siap: berdering sebelum diuji "{st}"')
        pg.evaluate("s=>MSFX_RING.applyCallState(s)", st); pg.wait_for_timeout(160)
        ok(pg.evaluate("MSFX_RING.isRinging()") is False, f'keadaan "{st}" -> dering BERHENTI')
        ok(pg.evaluate("()=>__aud().every(a=>a.paused)"), f'keadaan "{st}" -> tidak ada audio tersisa')

    # panggilan masuk kedua saat masih berdering tidak boleh menumpuk suara
    pg.evaluate("MSFX_RING.applyCallState('incoming')"); pg.wait_for_timeout(150)
    before = pg.evaluate("__aud().filter(a=>!a.paused).length")
    pg.evaluate("MSFX_RING.applyCallState('incoming')"); pg.wait_for_timeout(150)
    after = pg.evaluate("__aud().filter(a=>!a.paused).length")
    ok(before == 1 and after == 1, f'panggilan masuk beruntun tidak menumpuk suara ({before} -> {after})')
    pg.evaluate("MSFX_RING.applyCallState(null)"); pg.wait_for_timeout(150)
    ok(pg.evaluate("MSFX_RING.isRinging()") is False, 'keadaan akhir bersih')
    ok(not errs, f'tanpa error ({errs[:1]})')
    b.close()

def t_panggilan_beruntun_tidak_bocor(pw):
    """Syarat: 'Tangani beberapa panggilan masuk, perubahan status, dan koneksi
    yang terputus tanpa audio bocor atau berulang.'"""
    b, pg, errs = page(pw)
    pg.evaluate("MSFX_RING.setPrefs({on:true,vol:.5})")
    for i in range(5):
        pg.evaluate("MSFX_RING.startRing()"); pg.wait_for_timeout(120)
        pg.evaluate("MSFX_RING.startRing()")   # panggilan kedua saat masih berdering
        pg.wait_for_timeout(80)
        pg.evaluate("MSFX_RING.stopRing()"); pg.wait_for_timeout(80)
    n = pg.evaluate("__aud().length")
    ok(n <= 2, f'5 putaran panggilan tidak menumpuk elemen audio ({n} elemen)')
    ok(pg.evaluate("()=>__aud().every(a=>a.paused)"), 'tidak ada audio tersisa berbunyi')
    ok(pg.evaluate("MSFX_RING.isRinging()") is False, 'keadaan akhir: tidak berdering')
    ok(not errs, f'tanpa error ({errs[:1]})')
    b.close()

# ---------------------------------------------------------- integrasi di index.html
def t_integrasi_satu_titik():
    ok('RING.onCallState(state)' in IX, 'dering dipicu dari pcView() — satu titik keadaan panggilan')
    ok('r.applyCallState(state)' in IX, 'keputusannya didelegasikan ke mesin dering (bisa diuji perilakunya)')
    i = IX.index('function pcView(state) {')
    blok = IX[i:i + 900]
    ok('RING.onCallState' in blok, 'pemicu ada DI DALAM pcView, bukan di tempat lain')
    # Dicocokkan ke BARIS KODE-nya, bukan teks "if (!box) return" yang kebetulan
    # juga muncul di dalam komentar penjelas di atasnya.
    ok(blok.index('RING.onCallState') < blok.index('const box = pcEl("pcall")'),
       'dering dihentikan walau elemen overlay tidak ada (sebelum early-return)')
    ok('state === "incoming"' in IX, 'dering HANYA untuk panggilan masuk, bukan panggilan keluar')
    ok('pcView(null)' in IX, 'ada jalur selesai panggilan yang memanggil pcView(null) -> dering berhenti')

def t_preferensi_dan_rules():
    ok('callPrefs' in IX, 'preferensi disimpan per pengguna di Firestore')
    R = io.open(os.path.join(ROOT, 'firestore-rules-v50-USULAN.txt'), encoding='utf-8').read()
    i = R.find('match /callPrefs/{uid}')
    ok(i > 0, 'Rules callPrefs disertakan dalam berkas Rules')
    blok = R[i:i + 400]
    ok('request.auth.uid == uid' in blok, 'HANYA pemilik yang boleh menulis preferensinya sendiri')
    ok(blok.count('request.auth.uid == uid') >= 3, 'baca, tulis, dan hapus semuanya dibatasi ke pemilik')
    ok('rtOk(' in blok, 'isi dokumen divalidasi')
    # Daftar field bertambah seiring MSFX Call Personalization; yang DIJAGA tetap
    # sama: daftarnya TERTUTUP, tidak bisa dititipi field sembarangan.
    import re as _re
    # Dicari DI DALAM fungsi rtOk saja — berkas Rules memuat banyak hasOnly milik
    # koleksi lain, dan pencarian pertama-ketemu akan salah sasaran.
    _rt = R[R.index('function rtOk('):]
    _m = _re.search(r"hasOnly\(\[([^\]]*)\]\)", _rt)
    ok(_m is not None, 'Rules callPrefs memakai hasOnly (daftar field tertutup)')
    _f = [x.strip().strip("'") for x in (_m.group(1) if _m else '').split(',')]
    for _w in ['ringtone', 'vol', 'on', 'updatedAt']:
        ok(_w in _f, f'field inti nada dering tetap diizinkan: {_w}')
    ok(len(_f) <= 12, f'daftar field tetap ringkas, bukan dibuka lebar ({len(_f)})')
    ok('d.vol >= 0 && d.vol <= 1' in R, 'volume divalidasi di Rules, bukan hanya di klien')
    ok('localStorage' in IX and 'msfx_ring_' in IX, 'ada cadangan lokal bila Rules belum terbit')

def t_iOS_dan_autoplay():
    ok('MSFX_RING.unlock()' in IX, 'kunci autoplay dibuka lewat gesture pengguna')
    ok('ringUnl' in IX, 'dibuka sekali saja, tidak di setiap ketukan')
    ok('playsinline' in ENG, 'audio memakai playsinline (iOS tidak merebut layar)')
    ok('isBlocked' in ENG and 'onBlocked' in ENG, 'ada jalur cadangan bila browser memblokir autoplay')
    ok('a.loop = !!loop' in ENG or 'loop' in ENG, 'perulangan dikendalikan eksplisit')

def t_panel_di_aplikasi_asli(pw):
    """Panel diuji di index.html ASLI, di dua lebar layar.

    Dibuat karena versi pertama panel ini TAMPAK benar di kode tetapi menumpuk
    ke bawah di layar: `.card label{flex-direction:column}` punya spesifisitas
    lebih tinggi daripada `.rt-r`. Hanya pengukuran dari piksel yang
    menangkapnya."""
    from chatfs import UID
    b = pw.chromium.launch(args=C.CHROME_ARGS + ['--autoplay-policy=no-user-gesture-required'])
    for w, h, nm in ((390, 844, 'iPhone'), (320, 568, 'layar kecil')):
        p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=w, h=h)
        pg = p.pg; errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.wait_for_timeout(500)
        pg.evaluate("()=>{const x=[...document.querySelectorAll('#bnav button')].find(y=>/Profile/i.test(y.textContent));x&&x.click();}")
        pg.wait_for_timeout(400)
        ok(pg.evaluate("!!document.getElementById('pr_rt')"), f'{nm}: menu nada dering ada di halaman profil')
        pg.click('#pr_rt'); pg.wait_for_timeout(500)
        ok(pg.evaluate("!document.getElementById('pm').hidden"), f'{nm}: panel terbuka')
        ok(pg.evaluate("document.querySelectorAll('[name=rtpick]').length") == 5, f'{nm}: 5 pilihan tampil')
        ok(pg.evaluate("document.querySelectorAll('[data-prev]').length") == 5, f'{nm}: tiap nada punya tombol dengar')
        ok(pg.evaluate("!!document.getElementById('rt_vol') && !!document.getElementById('rt_on')"),
           f'{nm}: ada pengatur volume dan saklar nyala/mati')
        g = pg.evaluate("""()=>{const r=[...document.querySelectorAll('.rt-r')];
            /* "Sejajar" diukur dari posisi MENDATAR + tumpang-tindih tegak, BUKAN
               dari selisih tepi atas: di layar sempit keterangannya membungkus
               dua baris, jadi tepi atasnya memang berbeda walau letaknya
               bersebelahan. Ukuran pertama saya menuduh tanpa dasar karena itu. */
            const bad=r.filter(x=>{const s=x.querySelector('span'),k=x.querySelector('.rt-c');
              if(!s||!k) return true;
              const a=s.getBoundingClientRect(), c=k.getBoundingClientRect();
              const diKanan = c.left >= a.right - 2;
              const tumpang = Math.min(a.bottom,c.bottom) - Math.max(a.top,c.top) > 4;
              return !(diKanan && tumpang);});
            const f=document.querySelector('.mai-fab');
            const tap=Math.min(...[...document.querySelectorAll('[data-prev]')].map(e=>{const b=e.getBoundingClientRect();return Math.min(b.width,b.height);}));
            return {menumpuk:bad.length, ow:document.documentElement.scrollWidth>window.innerWidth+1,
                    fab:!!f&&getComputedStyle(f).display!=='none', tap};}""")
        ok(g['menumpuk'] == 0, f'{nm}: keterangan & kendali SEJAJAR, tidak menumpuk ({g["menumpuk"]} baris bermasalah)')
        ok(g['ow'] is False, f'{nm}: tidak ada scroll menyamping')
        ok(g['fab'] is False, f'{nm}: tombol MSFX AI tidak menutupi panel')
        ok(g['tap'] >= 24, f'{nm}: tombol dengar cukup besar untuk diketuk ({round(g["tap"])}px)')
        # pratinjau benar-benar memutar berkas
        pg.click('[data-prev="cinematic"]'); pg.wait_for_timeout(600)
        ok(pg.evaluate("MSFX_RING.isPreviewing()") is True, f'{nm}: tombol Dengar BENAR-BENAR memutar audio')
        pg.click('#rt_stop'); pg.wait_for_timeout(200)
        ok(pg.evaluate("MSFX_RING.isPreviewing()") is False, f'{nm}: pratinjau bisa dihentikan')
        # menutup panel tidak boleh meninggalkan audio berbunyi
        pg.click('[data-prev="cyber-pulse"]'); pg.wait_for_timeout(400)
        pg.click('#pmx'); pg.wait_for_timeout(300)
        ok(pg.evaluate("MSFX_RING.isPreviewing()") is False, f'{nm}: menutup panel menghentikan pratinjau')
        ok(pg.evaluate("()=>{const f=document.querySelector('.mai-fab');return !f||getComputedStyle(f).display!=='none';}"),
           f'{nm}: tombol MSFX AI kembali setelah panel ditutup')
        ok(errs == [], f'{nm}: tanpa error halaman ({errs[:1]})')
        p.ctx.close()
    b.close()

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
