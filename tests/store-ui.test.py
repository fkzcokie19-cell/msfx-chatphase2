# Tes E2E BROWSER MSFX Store 2.0 (Stage 2). Jalankan dari root project: python3 tests/store-ui.test.py   (butuh node, playwright + chromium)
# index.html ASLI + store/* ASLI dimuat di Chromium. Firebase (auth/firestore sisi klien) = TIRUAN (tests/helpers/fbstub.py). Panggilan ke /.netlify/functions/store
# diteruskan ke handler backend ASLI (netlify/functions/_impl/store.js) di atas Firestore & identitytoolkit TIRUAN (tests/helpers/st-e2e-server.js).
# BUKAN Netlify, BUKAN Firestore sungguhan, BUKAN Security Rules, BUKAN iPhone/WebView sungguhan. Semua data = FIXTURE UJI ("UJI ...") di memori proses uji.
# ONLY=nav,closed,empty,catalog,xss,admin,errors,layout,rewards,life,desktop  (default: semua)   SHOTS=1 -> simpan screenshot ke tests/store/shots/
import json, os, re, subprocess, sys, urllib.request
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import fbstub
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT_DIR = os.path.join(ROOT, 'tests', 'store', 'shots'); os.makedirs(SHOT_DIR, exist_ok=True)
SHOTS = os.environ.get('SHOTS') == '1'
ONLY = set((os.environ.get('ONLY') or 'nav,closed,empty,catalog,xss,admin,errors,layout,rewards,life,desktop').split(','))
res = []
def ok(c, m): res.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m, flush=True)

srv = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'helpers', 'st-e2e-server.js'), '0'], stdout=subprocess.PIPE, text=True, cwd=ROOT)
port = int(srv.stdout.readline().split()[1]); BASE = f'http://127.0.0.1:{port}'
HTML = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read(); NAMES = fbstub.names_of(HTML)
def post(path, obj): return json.loads(urllib.request.urlopen(urllib.request.Request(BASE + path, data=json.dumps(obj).encode(), headers={'Content-Type': 'application/json'}, method='POST')).read() or b'{}')
def get(path): return json.loads(urllib.request.urlopen(BASE + path).read())
def ctl(**kw): return post('/__ctl', kw)
def state(): return get('/__state')
def raw(path): return get('/__raw?path=' + path)
def calls(act, st=None): return [e for e in (st or state())['log'] if e['action'] == act]
def seed(products): return post('/__seed', {'products': products})

class P:
    """Satu halaman aplikasi (login sebagai uid/role). errs = galat halaman; cons = console.error (di luar kegagalan muat sumber eksternal yang sengaja diblokir)."""
    def __init__(s, b, uid, role, w=390, h=844, name='Uji Member', route_img=False):
        s.errs, s.cons, s.reqs = [], [], []; s.w = w; s.uid = uid
        mob = w < 760
        s.ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=mob, has_touch=mob, device_scale_factor=2 if (mob and SHOTS) else 1)
        s.pg = pg = s.ctx.new_page()
        pg.on('pageerror', lambda e: s.errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and s.cons.append(m.text))
        pg.on('request', lambda r: s.reqs.append(r.url))
        def route(r):
            u = r.request.url
            if 'gstatic.com/firebasejs' in u: return r.fulfill(status=200, content_type='application/javascript', body=fbstub.module(NAMES, u.split('/')[-1]))
            if u.startswith(BASE): return r.continue_()
            return r.abort()
        pg.route('**/*', route)
        pg.add_init_script(fbstub.init_script(uid, role, name))
        pg.goto(BASE + '/index.html'); pg.wait_for_selector('#bnav', state='visible', timeout=12000); pg.wait_for_timeout(500)
    def store(s, wait='.sx-pg'):
        s.pg.click('#bnav [data-tab=store]'); s.pg.wait_for_selector('.sx ' + wait, timeout=9000); s.pg.wait_for_timeout(250); return s
    def txt(s, sel='.sx'): return s.pg.inner_text(sel)
    def tab(s): return s.pg.evaluate("document.getElementById('v-app').dataset.tab")
    def names(s): return s.pg.eval_on_selector_all('.sx-card .sx-nm', 'e=>e.map(x=>x.textContent.trim())')
    def shot(s, name):
        if SHOTS: s.pg.screenshot(path=os.path.join(SHOT_DIR, name + '.png'))
    def clean(s, tag):
        ok(not s.errs, f'{tag}: tidak ada pageerror {s.errs[:2]}'); ok(not s.cons, f'{tag}: tidak ada console.error {s.cons[:2]}')
    def close(s): s.ctx.close()

CATS = ['terminal', 'ea', 'academy', 'merch']
def fixtures14():
    L = []
    for i in range(1, 15):
        L.append({'name': f'UJI Produk {i:02d}', 'category': CATS[i % 4], 'priceIdr': None if i % 5 == 0 else i * 10000, 'summary': f'Ringkasan uji {i}', 'desc': f'Deskripsi uji {i}\nbaris kedua', 'featured': i in (2, 3), 'sortOrder': i, 'stock': 0 if i == 7 else None, 'badge': 'UJI' if i == 1 else '', 'publish': True})
    L.append({'name': 'UJI Draft Saja', 'category': 'membership', 'priceIdr': 1000})
    L.append({'name': 'UJI Arsip Saja', 'category': 'bundle', 'priceIdr': 2000, 'status': 'archived'})
    return L

def t_nav(b):
    ctl(reset=True, user={'uid': 'u-nav', 'role': 'MEMBER'}, flag='1')
    p = P(b, 'u-nav', 'MEMBER'); pg = p.pg
    # P2 (TAHAP 2): tab "Chats" dipecah menjadi Pribadi + Room, lalu tab
    # Terminal ditambahkan. Yang penting bagi Store: tombol Store tetap ada,
    # pada urutan yang sama relatif terhadap Stories/Members/Profile, dan
    # masih bisa membuka Store.
    labels = pg.eval_on_selector_all('#bnav button', 'b=>b.map(x=>x.textContent.trim())')
    ok(labels == ['Pribadi', 'Room', 'Terminal', 'Stories', 'Members', 'Store', 'Profile'], f'nav: 7 tab — Pribadi, Room, Terminal, Stories, Members, Store, Profile: {labels}')
    ok('Store' in labels and labels.index('Store') == len(labels) - 2, 'nav: tombol Store tetap ada, tepat sebelum Profile')
    ok(pg.eval_on_selector_all('#bnav [data-tab=store]', 'b=>b.length') == 1, 'nav: tepat satu tombol data-tab=store')
    ok(not any('/store/st.js' in u or '/store/st.css' in u for u in p.reqs) and any('/store/st-loader.js' in u for u in p.reqs), 'nav: LAZY — hanya st-loader.js (kecil) dimuat saat start; st.js/st.css/halaman Store belum diunduh')
    ok(not calls('catalog'), 'nav: belum ada panggilan backend Store sebelum tab Store dibuka')
    # P2: dua tombol ber-data-tab="chats" (Pribadi & Room), jadi selectornya
    # dibuat eksplisit agar tidak bergantung pada tombol mana yang terpilih.
    for tb, sel in [('stories', '#t-stories'), ('members', '#t-members'), ('profile', '#t-profile'), ('chats', '#t-chats')]:
        nav_sel = '#bnav [data-tab=chats][data-nseg=dm]' if tb == 'chats' else f'#bnav [data-tab={tb}]'
        pg.click(nav_sel); pg.wait_for_timeout(250)
        ok(p.tab() == tb and pg.is_visible(sel) and not pg.is_visible('#t-store'), f'nav: tab {tb} tetap berfungsi, Store tersembunyi')
    p.store(); ok(p.tab() == 'store' and pg.is_visible('#t-store') and not pg.is_visible('#t-profile') and not pg.is_visible('#t-chats'), 'nav: tab Store tampil, tab lain tersembunyi')
    ok(any('/store/st.js' in u for u in p.reqs) and any('/store/st.css' in u for u in p.reqs) and len(calls('catalog')) >= 1, 'nav: setelah Store dibuka -> st.js + st.css diunduh & backend dipanggil')
    ok(calls('catalog')[0]['auth'] == 'Bearer ', 'nav: permintaan membawa Authorization: Bearer <ID token Firebase> (tanpa auth kedua)')
    pg.click('#bnav [data-tab=profile]'); pg.wait_for_timeout(200); n = len(calls('catalog')); pg.click('#bnav [data-tab=store]'); pg.wait_for_timeout(600)
    ok(len(calls('catalog')) <= n + 0, 'nav: kembali ke Store <30 dtk tidak memanggil backend lagi (hemat kuota)')
    p.clean('nav'); p.close()

def t_closed(b):
    seed_ = lambda: seed([{'name': 'UJI Produk Tertutup', 'category': 'terminal', 'priceIdr': 5000, 'publish': True}])
    ctl(reset=True, user={'uid': 'u-adm0', 'role': 'ADMIN'}, flag='1'); seed_()
    ctl(user={'uid': 'u-mem0', 'role': 'MEMBER'}, flag='0', clearLog=True)
    p = P(b, 'u-mem0', 'MEMBER'); pg = p.pg; p.store()
    pg.wait_for_function("document.querySelector('.sx-state')", timeout=6000); t = p.txt()
    ok('Store belum dibuka' in t and 'UJI Produk Tertutup' not in t and pg.locator('.sx-card').count() == 0 and not pg.locator('[data-act=admin]').count(), 'closed: saklar STORE_V2 mati -> member melihat "Store belum dibuka", TANPA produk & tanpa menu admin')
    c = calls('catalog'); ok(c and c[0]['status'] == 503 and c[0]['code'] == 'disabled', 'closed: server menjawab 503 disabled (bukan data) untuk member'); p.shot('04-store-ditutup'); p.clean('closed'); p.close()
    ctl(user={'uid': 'u-adm1', 'role': 'ADMIN'}, clearLog=True)
    a = P(b, 'u-adm1', 'ADMIN'); a.store('.sx-card')
    t = a.txt(); ok('Mode pratinjau admin' in t and 'UJI Produk Tertutup' in t and a.pg.locator('[data-act=admin]').count() >= 1, 'closed: admin tetap bisa masuk (pratinjau) — banner pratinjau + produk + menu Kelola Katalog'); a.clean('closed/admin'); a.close()

def t_empty(b):
    ctl(reset=True, user={'uid': 'u-emp', 'role': 'MEMBER'}, flag='1')
    p = P(b, 'u-emp', 'MEMBER'); pg = p.pg; p.store(); pg.wait_for_selector('.sx-state', timeout=6000); t = p.txt()
    ok('Belum ada produk' in t and 'Rp' not in t and pg.locator('.sx-card').count() == 0, 'empty: katalog kosong -> keadaan kosong jelas; TIDAK ada produk/harga bawaan')
    ok(pg.locator('[data-act=admin]').count() == 0 and pg.locator('[data-act=all]').count() >= 1, 'empty: member tidak melihat menu admin')
    ok(not re.search(r'rating|ulasan|review|★|⭐|terjual|diskon|bintang', t, re.I), 'empty: tidak ada rating/ulasan/klaim palsu pada Beranda')
    p.shot('01-beranda-kosong')
    pg.click('[data-act=all]'); pg.wait_for_selector('#sx-res .sx-state', timeout=4000)
    ok('Belum ada produk' in p.txt() and pg.locator('.sx-chips').count() == 0, 'empty: Marketplace kosong -> keadaan kosong, tanpa chip kategori'); p.shot('02-marketplace-kosong'); p.clean('empty'); p.close()

def t_catalog(b):
    ctl(reset=True, user={'uid': 'u-cat', 'role': 'MEMBER'}, flag='1'); out = seed(fixtures14()); ok(all('id' in x for x in out), f'catalog: 16 fixture dibuat lewat backend ASLI ({len(out)})')
    p = P(b, 'u-cat', 'MEMBER'); pg = p.pg; p.store('.sx-card')
    t = p.txt(); ok('Produk Unggulan' in t and p.names() == ['UJI Produk 02', 'UJI Produk 03'], f'catalog/home: "Produk Unggulan" hanya berisi produk featured ({p.names()})')
    ok('UJI Draft Saja' not in t and 'UJI Arsip Saja' not in t, 'catalog/home: draft & arsip TIDAK tampil ke member')
    ok(not re.search(r'rating|ulasan|review|★|⭐|terjual|diskon|bintang', t, re.I), 'catalog/home: tidak ada rating/ulasan/klaim palsu')
    ok('Explore Sekarang' in p.txt('.sx-ban') and 'MSFX STORE' in p.txt('.sx-ban'), 'catalog/home: banner MSFX STORE + tombol "Explore Sekarang" (mengikuti referensi)')
    p.shot('03-beranda-produk')
    pg.click('[data-act=all]'); pg.wait_for_selector('#sx-res .sx-grid', timeout=4000)
    ok(len(p.names()) == 12 and 'Muat lebih banyak (2)' in p.txt(), f'catalog/market: 12 produk pertama + tombol "Muat lebih banyak (2)" ({len(p.names())})')
    chips = pg.eval_on_selector_all('.sx-chips button', 'e=>e.map(x=>x.textContent.trim())'); ok(chips == ['Semua', 'Terminal', 'EA & Indicator', 'Academy', 'Merchandise'], f'catalog/market: chip hanya untuk kategori yang punya produk terbit — {chips}')
    pg.click('[data-act=more]'); pg.wait_for_timeout(200); ok(len(p.names()) == 14 and pg.locator('[data-act=more]').count() == 0, 'catalog/market: "Muat lebih banyak" menampilkan semua 14, tombol hilang')
    pg.click('.sx-chips [data-k=ea]'); pg.wait_for_timeout(150); n = p.names(); ok(n and all(x in ('UJI Produk 01', 'UJI Produk 05', 'UJI Produk 09', 'UJI Produk 13') for x in n) and len(n) == 4, f'catalog/filter: kategori EA -> hanya produk EA ({n})')
    pg.click('.sx-chips [data-k=all]'); pg.fill('#sx-q', 'produk 11'); pg.wait_for_timeout(400); ok(p.names() == ['UJI Produk 11'] and '1 produk' in p.txt('#sx-cnt'), f'catalog/search: "produk 11" -> 1 hasil ({p.names()})')
    pg.fill('#sx-q', 'zzz-tidak-ada'); pg.wait_for_timeout(400); ok('Tidak ada produk yang cocok' in p.txt() and pg.locator('[data-act=reset]').count() == 1, 'catalog/search: tanpa hasil -> keadaan "tidak cocok" + Reset filter')
    pg.click('[data-act=reset]'); pg.wait_for_timeout(200); ok(len(p.names()) == 12 and pg.input_value('#sx-q') == '', 'catalog/search: Reset filter mengembalikan semua')
    pg.select_option('#sx-sort', 'pasc'); pg.wait_for_timeout(150); pg.click('[data-act=more]'); pg.wait_for_timeout(150); n = p.names()
    ok(n[:3] == ['UJI Produk 01', 'UJI Produk 02', 'UJI Produk 03'] and set(n[-2:]) == {'UJI Produk 05', 'UJI Produk 10'}, f'catalog/sort: harga terendah — berharga naik dulu, TANPA harga paling akhir ({n[:3]}…{n[-2:]})')
    pg.select_option('#sx-sort', 'pdesc'); pg.wait_for_timeout(150); pg.click('[data-act=more]'); pg.wait_for_timeout(150); n = p.names(); ok(n[0] == 'UJI Produk 14' and set(n[-2:]) == {'UJI Produk 05', 'UJI Produk 10'}, f'catalog/sort: harga tertinggi — mulai Produk 14, tanpa harga di akhir ({n[:2]}…{n[-2:]})')
    pg.select_option('#sx-sort', 'az'); pg.wait_for_timeout(150); n = p.names(); ok(n == sorted(n), 'catalog/sort: Nama A–Z terurut')
    pg.select_option('#sx-sort', 'feat'); pg.fill('#sx-q', 'produk 0'); pg.wait_for_timeout(400)
    ok(p.names()[:2] == ['UJI Produk 02', 'UJI Produk 03'], f'catalog/sort: Unggulan -> featured dulu ({p.names()[:3]})')
    prices = pg.eval_on_selector_all('.sx-card', 'e=>e.map(x=>[x.querySelector(".sx-nm").textContent.trim(),(x.querySelector(".sx-price")||{}).textContent.trim()])')
    d = dict(prices); ok(d.get('UJI Produk 01') == 'Rp 10.000' and d.get('UJI Produk 05') == 'Harga segera diumumkan', f'catalog/harga: format "Rp 10.000"; tanpa harga -> "Harga segera diumumkan" (bukan 0/angka karangan) — {d.get("UJI Produk 01")} / {d.get("UJI Produk 05")}')
    pg.fill('#sx-q', 'produk 07'); pg.wait_for_timeout(400); ok(pg.locator('.sx-sold').count() == 1 and 'HABIS' in p.txt('.sx-sold'), 'catalog/stok: stok 0 -> label "HABIS" (angka stok tidak dikirim ke member)')
    p.shot('05-marketplace-produk')
    # detail
    pg.fill('#sx-q', 'produk 01'); pg.wait_for_timeout(400); pg.click('.sx-open'); pg.wait_for_selector('.sx-dt', timeout=4000); pg.wait_for_selector('.sx-desc', timeout=4000); t = p.txt()
    ok('UJI Produk 01' in t and 'Rp 10.000' in t and 'Deskripsi uji 1' in t and 'EA & Indicator' in t, 'catalog/detail: nama, harga, deskripsi lengkap (dari backend), kategori')
    ok(p.txt('.sx-top .sx-ttl') == 'UJI Produk 01', 'catalog/detail: judul header = nama produk')
    # Stage 3 (perubahan SENGAJA terhadap Stage 2): tombol keranjang kini AKTIF untuk produk berharga; catatan jujur tentang pembayaran tetap ada.
    ok(pg.get_attribute('.sx-cta [data-act=d-add]', 'aria-disabled') is None and 'Pembelian belum dibuka' not in t and 'Menunggu Pembayaran' in t, 'catalog/detail (Stage 3): tombol keranjang AKTIF untuk produk berharga + catatan jujur "Menunggu Pembayaran" (tanpa klaim pembayaran otomatis)')
    pg.click('.sx-cta [data-act=d-add]'); pg.wait_for_selector('#sx-tt:not([hidden])', timeout=2000); ok('Ditambahkan' in p.txt('#sx-tt') and p.txt('.sx-top .sx-cb') == '1', 'catalog/detail (Stage 3): tambah ke keranjang -> toast + lencana keranjang = 1')
    ok(not re.search(r'rating|ulasan|review|★|⭐|terjual|diskon|bintang|video', t, re.I), 'catalog/detail: tidak ada rating/ulasan/video palsu'); p.shot('06-detail-produk')
    # navigasi back (header + tombol Back perangkat)
    pg.click('.sx-top [data-act=back]'); pg.wait_for_selector('#sx-q', timeout=3000); ok(pg.input_value('#sx-q') == 'produk 01' and p.names() == ['UJI Produk 01'], 'catalog/back: tombol Kembali -> Marketplace dengan pencarian tetap')
    pg.click('.sx-open'); pg.wait_for_selector('.sx-dt', timeout=3000); pg.go_back(); pg.wait_for_selector('#sx-q', timeout=3000); ok(p.tab() == 'store', 'catalog/back: tombol Back PERANGKAT (history) dari detail -> Marketplace, tetap di Store')
    pg.go_back(); pg.wait_for_selector('.sx-ban', timeout=3000); ok(p.tab() == 'store' and pg.locator('.sx-ban').count() == 1, 'catalog/back: Back lagi -> Beranda Store (tidak keluar aplikasi)')
    # gambar rusak -> placeholder
    p.clean('catalog'); p.close()
    ctl(reset=True, user={'uid': 'u-img', 'role': 'MEMBER'}, flag='1'); seed([{'name': 'UJI Gambar Rusak', 'category': 'terminal', 'priceIdr': 7000, 'images': ['https://img.invalid.example/uji.jpg'], 'publish': True}])
    q = P(b, 'u-img', 'MEMBER'); q.store('.sx-card'); q.pg.wait_for_timeout(700)
    ok(q.pg.locator('.sx-card .sx-ph').count() == 1 and q.pg.locator('.sx-card img[data-cat]').count() == 0, 'catalog/gambar: URL gambar gagal dimuat -> otomatis diganti placeholder "SEGERA HADIR" (tidak ada ikon gambar rusak)'); q.clean('catalog/img'); q.close()

def t_xss(b):
    ctl(reset=True, user={'uid': 'u-xss', 'role': 'MEMBER'}, flag='1')
    seed([{'name': '<img src=x onerror="window.__xss=1"> UJI', 'category': 'terminal', 'priceIdr': 1000, 'summary': '"><script>window.__xss=2</script>', 'desc': '<b onmouseover="window.__xss=3">tebal</b>\n<img src=y onerror="window.__xss=4">', 'badge': '<i>x</i>', 'publish': True}])
    p = P(b, 'u-xss', 'MEMBER'); pg = p.pg; p.store('.sx-card'); pg.wait_for_timeout(300)
    ok(pg.evaluate('window.__xss === undefined') and pg.locator('.sx-card img[onerror]').count() == 0 and '<img src=x' in p.txt('.sx-card .sx-nm'), 'xss: nama/ringkasan/lencana dengan HTML & skrip tampil sebagai TEKS, tidak dieksekusi')
    pg.click('.sx-open'); pg.wait_for_selector('.sx-desc', timeout=4000); pg.wait_for_timeout(300)
    ok(pg.evaluate('window.__xss === undefined') and pg.locator('.sx-desc b, .sx-desc img').count() == 0 and '<b onmouseover' in p.txt('.sx-desc'), 'xss: deskripsi dengan HTML tampil sebagai teks (tanpa elemen b/img)'); p.clean('xss'); p.close()
    ctl(user={'uid': 'u-xadm', 'role': 'ADMIN'}); a = P(b, 'u-xadm', 'ADMIN'); a.store('[data-act=admin]'); a.pg.click('[data-act=admin]'); a.pg.wait_for_selector('.sx-adrow', timeout=4000); a.pg.click('[data-act=adm-edit]'); a.pg.wait_for_selector('#sxf', timeout=3000)
    ok(a.pg.input_value('#sxf-name').startswith('<img src=x') and a.pg.evaluate('window.__xss === undefined') and a.pg.locator('#sxf img[onerror]').count() == 0, 'xss: formulir admin mengisi nilai berisi HTML sebagai nilai (di-escape), tidak dieksekusi'); a.clean('xss/admin'); a.close()

def fill_form(pg, **v):
    for k, val in v.items():
        sel = '#sxf-' + k
        if k == 'featured': pg.set_checked(sel, bool(val))
        elif k in ('category', 'fulfillment'): pg.select_option(sel, val)
        else: pg.fill(sel, str(val))

def t_admin(b):
    ctl(reset=True, user={'uid': 'u-adm', 'role': 'ADMIN', 'name': 'Admin Uji'}, flag='1')
    # member tidak melihat apa pun dari admin & server menolak panggilan admin
    ctl(user={'uid': 'u-m', 'role': 'MEMBER'}); m = P(b, 'u-m', 'MEMBER'); m.store('.sx-state')
    ok(m.pg.locator('[data-act=admin]').count() == 0, 'admin: member TIDAK melihat menu Kelola Katalog')
    r = m.pg.evaluate("""async()=>{const t=await window.MSFX_STX.token();const r=await fetch('/.netlify/functions/store',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({action:'adminSave',key:'kkkkkkkk-1',product:{name:'Peretasan',category:'terminal',fulfillment:'digital'}})});return [r.status,(await r.json()).code]}""")
    ok(r == [403, 'admin_only'] and state()['catalog'] == 0, f'admin: member memanggil adminSave LANGSUNG ke server -> {r}, tidak ada produk tersimpan (otorisasi di backend, bukan di UI)'); m.close()
    ctl(user={'uid': 'u-adm', 'role': 'ADMIN', 'name': 'Admin Uji'}, clearLog=True)
    a = P(b, 'u-adm', 'ADMIN'); pg = a.pg; a.store('[data-act=admin]'); pg.click('[data-act=admin]'); pg.wait_for_selector('.sx-state', timeout=5000)
    ok('Katalog masih kosong' in a.txt() and 'Tidak ada produk bawaan' in a.txt() and len(calls('adminList')) == 1, 'admin: daftar admin dimuat dari backend (adminList) — kosong, tanpa produk bawaan'); a.shot('07-admin-kosong')
    pg.click('[data-act=adm-new]'); pg.wait_for_selector('#sxf', timeout=3000); a.shot('08-admin-form')
    ok(pg.evaluate("getComputedStyle(document.getElementById('sxf-featured')).appearance") != 'none' and pg.evaluate("document.getElementById('sxf-featured').offsetWidth") == 22, 'admin/form: kotak centang "Unggulan" tampil sebagai kontrol native 22px (tidak dihapus oleh reset CSS)')
    pg.click('#sxf-save'); pg.wait_for_timeout(200); ok(pg.get_attribute('#sxf-name', 'aria-invalid') == 'true' and 'minimal 2' in a.txt('#sxe-name'), 'admin/form: nama kosong -> galat per-kolom, tidak mengirim ke server')
    ok(not calls('adminSave'), 'admin/form: validasi klien mencegah permintaan kosong')
    fill_form(pg, name='UJI Produk Baru', priceIdr='12.5'); pg.click('#sxf-save'); pg.wait_for_timeout(200); ok(pg.get_attribute('#sxf-priceIdr', 'aria-invalid') == 'true' and not calls('adminSave'), 'admin/form: harga "12.5" ditolak (hanya angka bulat) — tidak ada pembulatan diam-diam')
    fill_form(pg, priceIdr='150000', images='javascript:alert(1)'); pg.click('#sxf-save'); pg.wait_for_selector('#sxe-images:not(:empty)', timeout=4000)
    ok(pg.get_attribute('#sxf-images', 'aria-invalid') == 'true' and calls('adminSave')[-1]['status'] == 400 and state()['catalog'] == 0, 'admin/form: URL gambar berbahaya ditolak SERVER (400) dan ditampilkan pada kolom gambar')
    fill_form(pg, images='https://img.invalid.example/a.jpg', summary='Ringkasan uji', desc='Deskripsi uji', category='ea', fulfillment='digital', badge='UJI', stock='5', featured=True, sortOrder='3')
    pg.click('#sxf-save'); pg.wait_for_selector('.sx-adrow', timeout=6000); st = state(); doc = list(st['audit'])
    ok(st['catalog'] == 1 and st['meta']['rev'] == 1 and any(x['action'] == 'store.product.create' for x in st['audit']), 'admin/buat: produk TERSIMPAN di backend (storeCatalog=1, rev=1) + jejak audit store.product.create')
    pid = [n for n in [x['ref'] for x in st['audit']] if n][0]; d = raw('storeCatalog/' + pid)
    ok(d['status'] == 'draft' and d['priceIdr'] == 150000 and d['name'] == 'UJI Produk Baru' and d['category'] == 'ea' and d['stock'] == 5 and d['featured'] is True and d['v'] == 1, f'admin/buat: dokumen sesuai input; status DRAFT; v=1 ({d["status"]},{d["priceIdr"]},{d["v"]})')
    ok('draft' in a.txt('.sx-adrow').lower() and 'Rp 150.000' in a.txt('.sx-adrow'), 'admin/buat: daftar menampilkan produk Draft'); a.shot('09-admin-daftar')
    # member belum melihat draf
    ctl(user={'uid': 'u-m2', 'role': 'MEMBER'}); m2 = P(b, 'u-m2', 'MEMBER'); m2.store('.sx-state'); ok(m2.pg.locator('.sx-card').count() == 0, 'admin/draft: member TIDAK melihat produk Draft'); m2.close()
    ctl(user={'uid': 'u-adm', 'role': 'ADMIN'})
    # terbitkan (konfirmasi)
    pg.click('[data-act=adm-st][data-to=published]'); pg.wait_for_selector('.sx-ov', timeout=3000); ok('Terbitkan produk?' in a.txt('.sx-ov'), 'admin/terbit: dialog konfirmasi tampil'); a.shot('10-admin-konfirmasi')
    pg.click('.sx-ov [data-d="0"]'); pg.wait_for_timeout(200); ok(not calls('adminStatus') and 'draft' in a.txt('.sx-adrow').lower(), 'admin/terbit: Batal -> tidak ada perubahan di server')
    pg.click('[data-act=adm-st][data-to=published]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.querySelector('.sx-adrow .sx-st.published')", timeout=5000)
    ok(raw('storeCatalog/' + pid)['status'] == 'published' and raw('storeCatalog/' + pid)['v'] == 2 and state()['meta']['rev'] == 2, 'admin/terbit: status published di backend, v=2, rev=2')
    ctl(user={'uid': 'u-m3', 'role': 'MEMBER'}); m3 = P(b, 'u-m3', 'MEMBER'); m3.store('.sx-card'); ok(m3.names() == ['UJI Produk Baru'] and 'Rp 150.000' in m3.txt(), 'admin/terbit: member kini melihat produk (nama & harga dari backend)'); m3.close()
    ctl(user={'uid': 'u-adm', 'role': 'ADMIN'})
    # ubah + bentrok versi
    pg.click('[data-act=adm-edit]'); pg.wait_for_selector('#sxf', timeout=3000); fill_form(pg, name='UJI Produk Baru (2)', priceIdr='175000');
    r2 = post('/__admin', {'action': 'adminSave', 'id': pid, 'expectV': 2, 'product': {'name': 'Diubah admin kedua', 'category': 'ea', 'fulfillment': 'digital', 'priceIdr': 111}}); ok(r2.get('ok'), 'admin/bentrok: admin kedua mengubah produk lebih dulu (server asli)')
    pg.click('#sxf-save'); pg.wait_for_selector('#sxf-top:not([hidden])', timeout=5000); ok('diubah di tempat lain' in a.txt('#sxf-top') and raw('storeCatalog/' + pid)['name'] == 'Diubah admin kedua', 'admin/bentrok: simpan dengan versi lama -> DITOLAK (409), perubahan admin kedua tidak tertimpa'); a.shot('11-admin-bentrok')
    pg.click('.sx-top [data-act=back]'); pg.wait_for_selector('.sx-adrow', timeout=3000); pg.click('[data-act=adm-reload]'); pg.wait_for_function("document.querySelector('.sx-adrow .sx-m b').textContent==='Diubah admin kedua'", timeout=5000)
    pg.click('[data-act=adm-edit]'); pg.wait_for_selector('#sxf'); fill_form(pg, name='UJI Produk Final', priceIdr='175000'); pg.click('#sxf-save'); pg.wait_for_selector('.sx-adrow', timeout=5000)
    d = raw('storeCatalog/' + pid); ok(d['name'] == 'UJI Produk Final' and d['priceIdr'] == 175000 and d['v'] == 4 and d['status'] == 'published', f'admin/ubah: setelah muat ulang, simpan berhasil (v={d["v"]}, harga {d["priceIdr"]}); status tetap terbit')
    ok(any(x['action'] == 'store.product.update' for x in state()['audit']), 'admin/ubah: audit store.product.update tercatat')
    # arsip & pulihkan
    pg.click('[data-act=adm-st][data-to=archived]'); pg.wait_for_selector('.sx-ov'); ok('Arsipkan produk?' in a.txt('.sx-ov') and 'Tidak ada yang dihapus' in a.txt('.sx-ov'), 'admin/arsip: dialog menjelaskan data tidak dihapus'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.querySelector('.sx-adrow .sx-st.archived')", timeout=5000)
    ctl(user={'uid': 'u-m4', 'role': 'MEMBER'}); m4 = P(b, 'u-m4', 'MEMBER'); m4.store('.sx-state'); ok(m4.pg.locator('.sx-card').count() == 0 and state()['catalog'] == 1, 'admin/arsip: produk hilang dari member; dokumen TETAP ada di backend (tidak dihapus)'); m4.close(); ctl(user={'uid': 'u-adm', 'role': 'ADMIN'})
    pg.click('[data-act=adm-st][data-to=draft]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.querySelector('.sx-adrow .sx-st.draft')", timeout=5000); ok(raw('storeCatalog/' + pid)['status'] == 'draft', 'admin/pulihkan: arsip -> Draft')
    p_ok = a.pg.locator('.sx-adrow').count() == 1; ok(p_ok, 'admin: tidak ada produk ganda di daftar'); a.clean('admin'); a.close()
    # idempotensi ujung-ke-ujung: 502 lalu ulang; respons hilang (server memproses, koneksi diputus) lalu ulang
    for mode, nm in (('500', 'gagal-502'), ('drop', 'respons-hilang')):
        ctl(reset=True, user={'uid': 'u-adm', 'role': 'ADMIN'}, flag='1', plan={'adminSave': [mode]}); a = P(b, 'u-adm', 'ADMIN'); pg = a.pg; a.store('[data-act=admin]'); pg.click('[data-act=admin]'); pg.wait_for_selector('.sx-state'); pg.click('[data-act=adm-new]'); pg.wait_for_selector('#sxf')
        fill_form(pg, name='UJI Idempoten', priceIdr='1000'); pg.click('#sxf-save'); pg.wait_for_selector('#sxf-top:not([hidden]), .sx-adrow', timeout=8000)
        if pg.locator('#sxf-top:not([hidden])').count():
            ok('aman menekan Simpan' in a.txt('#sxf-top'), f'admin/idempoten/{nm}: galat sementara -> pesan jelas + aman diulang ({a.txt("#sxf-top")[:60]})')
            pg.click('#sxf-save'); pg.wait_for_selector('.sx-adrow', timeout=6000)
        else: ok(nm == 'respons-hilang', f'admin/idempoten/{nm}: Chromium mengulang otomatis POST pada koneksi terputus; server tetap idempoten')
        ks = [e['key'] for e in calls('adminSave')]
        ok(len(ks) >= 2 and len(set(ks)) == 1 and state()['catalog'] == 1 and a.pg.locator('.sx-adrow').count() == 1, f'admin/idempoten/{nm}: {len(ks)} permintaan dengan KUNCI sama -> hanya 1 produk di backend ({state()["catalog"]})'); a.clean('admin/' + nm); a.close()

def t_errors(b):
    ctl(reset=True, user={'uid': 'u-err', 'role': 'MEMBER'}, flag='1'); seed([{'name': 'UJI Produk Galat', 'category': 'terminal', 'priceIdr': 9000, 'publish': True}])
    ctl(plan={'catalog': ['500', 'ok']}, clearLog=True); p = P(b, 'u-err', 'MEMBER'); pg = p.pg; p.store('.sx-state.err')
    ok('Gagal memuat' in p.txt() and pg.locator('[data-act=retry]').count() == 1 and pg.locator('.sx-card').count() == 0, 'errors: backend 502 (HTML) -> keadaan galat + tombol Coba lagi (bukan layar kosong/JSON mentah)'); p.shot('12-galat-server')
    pg.click('[data-act=retry]'); pg.wait_for_selector('.sx-card', timeout=5000); ok('UJI Produk Galat' in p.txt(), 'errors: Coba lagi -> pulih dan menampilkan produk'); p.clean('errors/502'); p.close()
    ctl(plan={'catalog': ['drop']}, clearLog=True); p = P(b, 'u-err', 'MEMBER'); p.store('.sx-state.err'); ok('Tidak ada koneksi' in p.txt(), 'errors: koneksi terputus -> pesan "Tidak ada koneksi"'); p.close()
    ctl(plan={}, off=True, clearLog=True); p = P(b, 'u-err', 'MEMBER'); p.store('.sx-state.err'); ok('belum terpasang' in p.txt(), 'errors: fungsi Store belum dipasang (404) -> pesan jelas (bukan "kesalahan" samar)'); p.close(); ctl(off=False)
    ctl(plan={'catalog': [{'mode': 'json', 'status': 503, 'json': {'ok': False, 'code': 'db_unavailable', 'stage': 'get_429', 'error': 'Layanan sibuk. Coba lagi.'}}]}); p = P(b, 'u-err', 'MEMBER'); p.store('.sx-state.err')
    ok('Kode: get_429' in p.txt(), 'errors: kuota Firestore (db_unavailable/get_429) -> kode diagnosis tampil (tanpa data sensitif)'); p.close()
    # data tersimpan (cache sesi) + gagal memperbarui -> data lama tetap tampil + catatan
    ctl(plan={}, clearLog=True); p = P(b, 'u-err', 'MEMBER'); pg = p.pg; p.store('.sx-card'); ok(len(calls('catalog')) == 1, 'cache: kunjungan pertama = 1 panggilan katalog')
    ctl(plan={'catalog': ['500']}); pg.reload(); pg.wait_for_selector('#bnav', state='visible', timeout=12000); p.store('.sx-card'); pg.wait_for_timeout(700)
    ok('UJI Produk Galat' in p.txt() and 'Menampilkan data tersimpan' in p.txt(), 'cache: data tersimpan (sessionStorage) tampil dulu; kegagalan memperbarui -> catatan, bukan layar kosong')
    rv = [e for e in calls('catalog') if e.get('rev') is not None]; ok(rv and rv[-1]['rev'] >= 1, 'cache: pembaruan memakai nomor revisi (rev) -> server cukup membalas notModified bila tidak berubah')
    # (galat halaman dicek di akhir skenario cache)
    ctl(plan={}, clearLog=True); pg.reload(); pg.wait_for_selector('#bnav', state='visible', timeout=12000); p.store('.sx-card'); pg.wait_for_timeout(700)
    c = calls('catalog'); ok(c and c[-1].get('nm') is True and 'UJI Produk Galat' in p.txt(), 'cache: katalog tidak berubah -> server menjawab notModified (tanpa mengunduh ulang seluruh produk), tampilan tetap')
    p.clean('errors/cache'); p.close()

def metrics(pg):
    return pg.evaluate("""()=>{const bad=[];const sx=document.querySelector('.sx');const vis=e=>{const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&cs.display!=='none'};
      sx.querySelectorAll('button,select,input:not([type=checkbox]):not([type=hidden]),textarea,[role=tab]').forEach(e=>{if(!vis(e)||e.disabled&&false)return;const r=e.getBoundingClientRect();if(e.closest('.sx-th')||e.closest('.sx-ims'))return;if(r.height<43.5||r.width<43.5)bad.push((e.className||e.tagName)+':'+Math.round(r.width)+'x'+Math.round(r.height))});
      const sc=document.getElementById('sx-sc'),pgx=document.getElementById('sx-bd');return {n:[...sx.querySelectorAll('button,select,input,textarea')].filter(vis).length,doc:document.documentElement.scrollWidth,iw:innerWidth,sc:sc.scrollWidth,scw:sc.clientWidth,pg:pgx.scrollWidth,pgw:pgx.clientWidth,bad}}""")
def covered(pg):   # konten terakhir tidak tertutup bilah navigasi bawah
    return pg.evaluate("""()=>{const sc=document.getElementById('sx-sc');sc.scrollTop=sc.scrollHeight;const nav=document.getElementById('bnav').getBoundingClientRect();const bd=document.getElementById('sx-bd');let last=null;for(const c of bd.children){if(c.getBoundingClientRect().height>0)last=c}const s=sc.getBoundingClientRect();return {navTop:nav.top,scBottom:s.bottom,lastBottom:last?last.getBoundingClientRect().bottom:0}}""")

def t_layout(b):
    ctl(reset=True, user={'uid': 'u-lay', 'role': 'ADMIN'}, flag='1'); seed(fixtures14()[:14])
    for w in (360, 390, 430, 768):
        p = P(b, 'u-lay', 'ADMIN', w=w, h=800 if w < 760 else 900); pg = p.pg; p.store('.sx-card'); tag = f'layout/{w}px'
        views = [('beranda', None), ('marketplace', lambda: pg.click('[data-act=all]')), ('detail', lambda: (pg.click('.sx-open'), pg.wait_for_selector('.sx-dt'))), ('admin', lambda: (pg.click('.sx-top [data-act=back]'), pg.wait_for_selector('#sx-q'), pg.click('.sx-top [data-act=back]'), pg.wait_for_selector('.sx-ban'), pg.click('[data-act=admin]'), pg.wait_for_selector('.sx-adrow'))), ('form', lambda: (pg.click('[data-act=adm-new]'), pg.wait_for_selector('#sxf')))]
        for nm, fn in views:
            if fn: fn()
            pg.wait_for_timeout(350); m = metrics(pg)
            ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and m['pg'] <= m['pgw'], f'{tag}/{nm}: tanpa scroll horizontal (dokumen {m["doc"]}/{m["iw"]}, area {m["sc"]}/{m["scw"]})')
            ok(not m['bad'] and m['n'] >= 3, f'{tag}/{nm}: semua target sentuh ≥ 44×44 px ({m["n"]} elemen diperiksa) {m["bad"][:4]}')
            if nm in ('beranda', 'marketplace', 'admin'):
                c = covered(pg); ok(c['lastBottom'] <= c['scBottom'] + 1 and c['scBottom'] <= c['navTop'] + 1, f'{tag}/{nm}: konten terakhir bisa digulir ke atas bilah navigasi (bawah {c["lastBottom"]:.0f} ≤ nav {c["navTop"]:.0f})')
        p.clean(tag); p.close()
    p = P(b, 'u-lay', 'ADMIN', w=360); p.store('.sx-sc5'); t = p.pg.evaluate("[...document.querySelectorAll('.sx-sc5 button')].map(b=>{const s=[...b.querySelectorAll('span')].filter(x=>x.offsetParent&&getComputedStyle(x).display!=='none').pop();const r=b.getBoundingClientRect();const q=s.getBoundingClientRect();return [s.textContent,Math.round(r.left),Math.round(r.right),Math.round(q.left),Math.round(q.right)]})")
    ok(all(x[3] >= x[1] and x[4] <= x[2] for x in t), f'layout/360px: label pintasan kategori tidak keluar dari kotaknya {t}'); p.close()

def t_rewards(b):
    ctl(reset=True, user={'uid': 'u-rw', 'role': 'MEMBER', 'name': 'Uji Poin'}, flag='1')
    post('/__raw_seed', {'path': 'pointWallets/u-rw', 'data': {'uid': 'u-rw', 'available': 1200, 'held': 100}})
    post('/__raw_seed', {'path': 'storeProducts/R1', 'data': {'name': 'UJI Hadiah Poin', 'desc': 'Hadiah uji', 'category': 'uji', 'price': 500, 'stock': 3, 'active': True}})
    post('/__raw_seed', {'path': 'storeProducts/R2', 'data': {'name': 'UJI Hadiah Nonaktif', 'price': 100, 'stock': 3, 'active': False}})
    before = (raw('pointWallets/u-rw'), raw('storeProducts/R1'))
    p = P(b, 'u-rw', 'MEMBER'); pg = p.pg; p.store('.sx-ban'); pg.click('[data-act=short][data-k=rewards]'); pg.wait_for_selector('.sx-wal', timeout=5000); t = p.txt()
    ok('1.200' in t and 'Tertahan: 100 poin' in t and 'UJI Hadiah Poin' in t and '500 poin' in t and 'UJI Hadiah Nonaktif' not in t, 'rewards: saldo & hadiah AKTIF dibaca dari backend (hadiah nonaktif disembunyikan)'); p.shot('13-rewards')
    pg.click('[data-act=rw-redeem] >> nth=0'); pg.wait_for_selector('#cmp:not([hidden])', timeout=4000); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.querySelector('#cmp .cxtabs .on').dataset.tab") == 'store', 'rewards: "Tukar Poin" membuka halaman MSFX Store LAMA (sistem poin tidak diubah) pada tab Store')
    ok(before == (raw('pointWallets/u-rw'), raw('storeProducts/R1')) and not any(a in ('adminSave',) for a in [e['action'] for e in state()['log']]), 'rewards: Stage 2 hanya MEMBACA pointWallets/storeProducts (dokumen tidak berubah)'); p.clean('rewards'); p.close()

def t_life(b):
    ctl(reset=True, user={'uid': 'u-life', 'role': 'MEMBER'}, flag='1'); seed([{'name': 'UJI Siklus', 'category': 'terminal', 'priceIdr': 3000, 'publish': True}])
    p = P(b, 'u-life', 'MEMBER'); pg = p.pg; p.store('.sx-card'); ok(pg.evaluate("Object.keys(sessionStorage).some(k=>k.startsWith('msfx_st_v1:'))"), 'life: cache sesi dibuat saat Store dibuka')
    pg.evaluate("window.__authcb(null)"); pg.wait_for_timeout(600)
    ok(pg.evaluate("document.getElementById('t-store').childElementCount") == 0 and not pg.evaluate("Object.keys(sessionStorage).some(k=>k.startsWith('msfx_st_v1:'))"), 'life: logout -> tampilan Store dikosongkan & cache sesi dihapus (tidak bocor ke akun lain)'); p.clean('life'); p.close()

def t_desktop(b):
    ctl(reset=True, user={'uid': 'u-dk', 'role': 'ADMIN'}, flag='1'); seed(fixtures14()[:14])
    p = P(b, 'u-dk', 'ADMIN', w=1280, h=860); pg = p.pg; p.store('.sx-card'); m = metrics(pg)
    ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and not m['bad'], f'desktop/1280: Beranda tanpa overflow horizontal & target sentuh ≥ 44px {m["bad"][:3]}'); p.shot('14-desktop-beranda')
    pg.click('[data-act=all]'); pg.wait_for_selector('#sx-res .sx-grid'); cols = pg.evaluate("getComputedStyle(document.querySelector('.sx-grid')).gridTemplateColumns.split(' ').length"); ok(cols == 4, f'desktop/1280: grid Marketplace 4 kolom ({cols})'); p.shot('15-desktop-marketplace')
    pg.keyboard.press('Escape'); pg.wait_for_selector('.sx-ban', timeout=3000); ok(True, 'desktop: tombol Escape kembali satu tingkat'); p.clean('desktop'); p.close()

TESTS = [('nav', t_nav), ('closed', t_closed), ('empty', t_empty), ('catalog', t_catalog), ('xss', t_xss), ('admin', t_admin), ('errors', t_errors), ('layout', t_layout), ('rewards', t_rewards), ('life', t_life), ('desktop', t_desktop)]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, fn in TESTS:
            if name not in ONLY: continue
            print(f'--- {name} ---', flush=True)
            try: fn(b)
            except Exception as e:
                import traceback; ok(False, f'{name}: EXCEPTION {type(e).__name__}: {str(e)[:300]}'); traceback.print_exc(limit=3)
        b.close()
finally:
    srv.terminate()
fails = [m for c, m in res if not c]
print(f'\n{len(res) - len(fails)} lulus, {len(fails)} gagal dari {len(res)}')
sys.exit(1 if fails else 0)
