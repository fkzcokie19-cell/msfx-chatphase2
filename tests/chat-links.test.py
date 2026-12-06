# Uji TAUTAN yang bisa diklik di dalam pesan (room + chat pribadi), di Chromium nyata.
# Membuktikan: tautan Google Meet/Zoom/biasa jadi <a> yang benar; domain telanjang tanpa "https://"
#   tetap dikenali; tanda baca akhir kalimat tidak ikut tertelan; skema berbahaya TIDAK PERNAH
#   jadi href; percobaan XSS lewat isi pesan tidak menghasilkan elemen/atribut; @mention tetap utuh;
#   teks Indonesia biasa (harga, jam) tidak salah dikira tautan; tautan panjang tidak melebarkan chat.
# Jalankan: python3 tests/chat-links.test.py        ONLY=pola → hanya fungsi t_<pola>
import os, sys, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID, NAMES
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
ONLY = os.environ.get('ONLY', '')

# (teks pesan, harus jadi tautan?, href yang diharapkan)
KASUS = [
    ('https://meet.google.com/abc-defg-hij', True,  'https://meet.google.com/abc-defg-hij'),
    ('meet.google.com/abc-defg-hij',         True,  'https://meet.google.com/abc-defg-hij'),
    ('www.zoom.us/j/9876543210',             True,  'https://www.zoom.us/j/9876543210'),
    ('https://zoom.us/j/123?pwd=xY9',        True,  'https://zoom.us/j/123?pwd=xY9'),
    ('http://contoh.id/halaman',             True,  'http://contoh.id/halaman'),
    ('tradingview.com/chart/XAUUSD',         True,  'https://tradingview.com/chart/XAUUSD'),
    # tanda baca akhir kalimat TIDAK ikut
    ('Join di meet.google.com/xyz-abcd-efg.', True, 'https://meet.google.com/xyz-abcd-efg'),
    ('Linknya (meet.google.com/aaa-bbbb-ccc)', True, 'https://meet.google.com/aaa-bbbb-ccc'),
    # BUKAN tautan
    ('javascript:alert(1)',                  False, None),
    ('data:text/html,<h1>x</h1>',            False, None),
    ('Harga emas Rp1.500.000 hari ini',      False, None),
    ('Meeting jam 19.30 ya pak',             False, None),
    ('Halo semua apa kabar',                 False, None),
]

XSS = [
    '<img src=x onerror=alert(1)>',
    '<script>alert(1)</script>',
    'javascript:alert(1)',
    'https://ok.com/" onmouseover="alert(1)',
    "https://ok.com/' onfocus='alert(1)",
    'meet.google.com/x"><script>alert(1)</script>',
    '<a href="javascript:alert(1)">klik</a>',
]

def seed_pesan(teks_list, who='rin'):
    s = C.world(); M = 'rooms/general/messages/'
    for i, t in enumerate(teks_list):
        s[M + 'lk%02d' % i] = C.msg(UID[who], NAMES[who], t, 30 - i)
    return s

def mk(b, seed, **kw):
    return C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=seed, **kw)

def t_room_tautan(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b, seed_pesan([k[0] for k in KASUS])).room(); pg = p.pg
    for i, (teks, jadi, href) in enumerate(KASUS):
        sel = '[data-mid=lk%02d]' % i
        a = pg.evaluate("""s=>{const e=document.querySelector(s+' a');
            return e?{href:e.getAttribute('href'),t:e.textContent,tgt:e.getAttribute('target'),rel:e.getAttribute('rel')}:null;}""", sel)
        if jadi:
            ok(a is not None, f'room: jadi tautan — {teks[:42]!r}')
            if a:
                ok(a['href'] == href, f'room: href benar ({a["href"]!r} vs {href!r})')
                ok(a['tgt'] == '_blank', 'room: tautan dibuka di tab baru')
                ok('noopener' in (a['rel'] or ''), 'room: rel=noopener terpasang')
                ok(not a['t'].endswith(('.', ',', ')')), f'room: tanda baca akhir tidak ikut ({a["t"]!r})')
        else:
            ok(a is None, f'room: BUKAN tautan — {teks[:42]!r} (dapat {a})')
        # teks pesannya harus tetap utuh terbaca
        txt = pg.evaluate("s=>{const e=document.querySelector(s+' .tx');return e?e.textContent:'';}", sel)
        inti = teks.rstrip('.').strip()
        ok(inti.split()[0] in txt, f'room: isi pesan tetap terbaca ({txt[:40]!r})')
    b.close()

def t_room_xss(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b, seed_pesan(XSS)).room(); pg = p.pg
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    # Dibungkus fungsi dengan sengaja: kalau ditulis sebagai rangkaian pernyataan,
    # nilai balik evaluate() adalah fungsi alert yang baru dipasang, dan proses
    # serialisasi Playwright ikut menyentuhnya — pencacahnya naik jadi 1 bahkan
    # untuk pesan polos. Versi pertama tes ini tertipu oleh itu.
    pg.evaluate("()=>{ window.__xss=0; window.alert=function(){ window.__xss++; }; }")
    pg.wait_for_timeout(300)
    for i, teks in enumerate(XSS):
        sel = '[data-mid=lk%02d]' % i
        # Diperiksa pada ISI PESAN saja (.tx). Versi pertama tes ini memeriksa
        # seluruh bubble dan ikut menghitung <svg> ikon avatar, jadi SEMUA kasus
        # "gagal" padahal escaping-nya benar — tes yang menuduh tanpa dasar.
        bad = pg.evaluate("""s=>{const b=document.querySelector(s);
            if(!b) return 'pesan hilang';
            const e=b.querySelector('.tx');
            if(!e) return 'isi pesan tidak dirender';
            if(e.querySelector('script,img,iframe,object,embed,svg,style,link')) return 'elemen disuntikkan ke isi pesan';
            const as=[...e.querySelectorAll('a')];
            for(const a of as){
              const h=(a.getAttribute('href')||'').toLowerCase().trim();
              if(h && !/^https?:\\/\\//.test(h)) return 'href skema berbahaya: '+h;
              for(const at of a.attributes) if(/^on/i.test(at.name)) return 'atribut handler: '+at.name;
            }
            for(const el of e.querySelectorAll('*')) for(const at of el.attributes)
              if(/^on/i.test(at.name)) return 'handler di '+el.tagName;
            return '';}""", sel)
        ok(bad == '', f'XSS ditolak — {teks[:46]!r} ({bad})')
    ok(pg.evaluate("window.__xss|0") == 0, 'tidak ada alert() yang berhasil dijalankan')
    ok(errs == [], f'tanpa error halaman ({errs[:1]})')
    b.close()

def t_mention_tetap_utuh(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    s = C.world(); M = 'rooms/general/messages/'
    s[M + 'mx1'] = C.msg(UID['adm'], NAMES['adm'], 'Halo @Uji Member join meet.google.com/aaa-bbbb-ccc ya', 20,
                         mentions=[UID['me']], mnames=[NAMES['me']])
    p = mk(b, s).room(); pg = p.pg
    ok(pg.evaluate("!!document.querySelector('[data-mid=mx1] .at')"), 'mention tetap disorot saat ada tautan')
    a = pg.evaluate("()=>{const e=document.querySelector('[data-mid=mx1] a');return e?e.getAttribute('href'):null;}")
    ok(a == 'https://meet.google.com/aaa-bbbb-ccc', f'tautan tetap jadi di pesan yang sama ({a})')
    ok(pg.evaluate("!document.querySelector('[data-mid=mx1] a .at')"), 'mention TIDAK bocor ke dalam tautan')
    b.close()

def t_tautan_panjang_tidak_melebarkan(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    panjang = 'https://meet.google.com/' + 'a' * 150
    p = mk(b, seed_pesan([panjang])).room(); pg = p.pg
    ok(pg.evaluate("!!document.querySelector('[data-mid=lk00] a')"), 'tautan sangat panjang tetap jadi tautan')
    g = pg.evaluate("""()=>({ow:document.documentElement.scrollWidth>window.innerWidth+1,
        fw:document.querySelector('#feed').scrollWidth>document.querySelector('#feed').clientWidth+1,
        br:document.querySelector('[data-mid=lk00] a').getBoundingClientRect().right,
        vw:window.innerWidth})""")
    ok(g['ow'] is False, 'tautan panjang tidak membuat halaman bisa digeser menyamping')
    ok(g['fw'] is False, 'tautan panjang tidak membuat daftar chat bisa digeser menyamping')
    ok(g['br'] <= g['vw'] + 1, f'tautan tidak keluar layar (kanan {round(g["br"])} <= {g["vw"]})')
    b.close()

def t_klik_tidak_ditelan_bubble(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b, seed_pesan(['meet.google.com/aaa-bbbb-ccc'])).room(); pg = p.pg
    ok(pg.evaluate("""()=>{const h=document.querySelector('#feed');
        return !!h;}"""), 'feed ada')
    # penangan klik bubble WAJIB mengecualikan <a>, kalau tidak ketukan jadi "pilih pesan"
    src = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    m = re.search(r'\$\("#feed"\)\.addEventListener\("click"[^\n]*', src)
    ok(m is not None and re.search(r'closest\("[^"]*\ba\b[^"]*"\)', m.group(0)) is not None,
       'room: klik pada <a> dikecualikan dari penangan bubble')
    m2 = re.search(r'\$\("#dmfeed"\)\.onclick[^\n]*', src)
    ok(m2 is not None and 'closest("a")' in m2.group(0),
       'DM: klik pada <a> dikecualikan dari penangan bubble')
    b.close()

def t_dm_memakai_fungsi_yang_sama(pw):
    src = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    ok('const lnk = t => linkify(t)' in src, 'DM memakai linkify() yang sama, bukan regex sendiri')
    ok(src.count('function linkify(') == 1, 'hanya ADA SATU implementasi linkify (tidak bercabang dua perilaku)')
    ok('https?:\\/\\/[^\\s<]+/g, u =>' not in src, 'regex tautan lama di DM sudah dibuang')

def main():
    fns = [(n, f) for n, f in sorted(globals().items()) if n.startswith('t_') and callable(f)]
    if ONLY: fns = [(n, f) for n, f in fns if re.search(ONLY, n)]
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
