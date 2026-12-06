# CATATAN STAGE 4: pernyataan yang sengaja diubah ditandai 'DIUBAH SENGAJA (Stage 4)'. Tes ini dijalankan ulang di v47 (lihat TEST-REPORT-v47).
# Tes E2E BROWSER MSFX Store 2.0 (Stage 3): detail produk + varian, keranjang, checkout, Pesanan Saya, editor admin (varian/unggah/pesanan masuk), tata letak 360–768 px.
# Jalankan dari root project: python3 tests/store-shop-ui.test.py   (butuh node, playwright + chromium).   ONLY=detail,cart,states,checkout,orders,admin,layout   SHOTS=1 -> tests/store/shots3/
# index.html ASLI + store/* ASLI di Chromium. Firebase (auth/firestore/storage sisi KLIEN) = TIRUAN (tests/helpers/fbstub.py). /.netlify/functions/store -> handler backend ASLI di atas Firestore & identitytoolkit TIRUAN.
# BUKAN Netlify, BUKAN Firestore/Storage sungguhan, BUKAN Security Rules, BUKAN iPhone/WebView sungguhan. Semua data = FIXTURE UJI ("UJI ...") di memori proses uji.
import json, os, re, sys, time, traceback
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import stui
from stui import Env, P, png, metrics, covered
from playwright.sync_api import sync_playwright
ONLY = set((os.environ.get('ONLY') or 'detail,cart,states,checkout,orders,admin,layout').split(','))
E = Env(); ok = E.ok
_k = [0]
def key(): _k[0] += 1; return f'e2e3-key-{_k[0]}-{int(time.time()*1000)%100000}'
ADM = 'e2e-adm'

def fx():
    return [
      {'name': 'UJI Kaos', 'category': 'merch', 'fulfillment': 'physical', 'priceIdr': None, 'maxQty': 5, 'publish': True, 'summary': 'Kaos uji', 'desc': 'Deskripsi kaos uji',
       'features': ['Bahan uji 1', '<script>window.__xss=1</script>'], 'specs': [{'k': 'Warna', 'v': 'Hitam'}, {'k': 'Bahan', 'v': '<img src=x onerror=window.__xss=2>'}],
       'variants': [{'label': 'S', 'priceIdr': 90000, 'stock': 2}, {'label': 'M', 'priceIdr': 100000, 'stock': 5}, {'label': 'XL', 'priceIdr': 120000, 'stock': 0}]},
      {'name': 'UJI Terminal', 'category': 'terminal', 'fulfillment': 'digital', 'priceIdr': 150000, 'publish': True},
      {'name': 'UJI Habis', 'category': 'ea', 'priceIdr': 1000, 'stock': 0, 'publish': True},
      {'name': 'UJI Tanpa Harga', 'category': 'academy', 'fulfillment': 'service', 'publish': True},
      {'name': 'UJI Satu Varian', 'category': 'membership', 'fulfillment': 'membership', 'priceIdr': None, 'publish': True, 'variants': [{'label': '1 bulan uji', 'priceIdr': 50000, 'stock': None}]},
    ]
def seed_fx():
    out = E.seed(fx()); assert all('id' in x for x in out), out
    return dict(zip(['kaos', 'term', 'habis', 'nop', 'satu'], out))

def modify(pid, **over):
    """Admin kedua mengubah produk lewat handler ASLI (adminList -> adminSave dengan versi terkini). Mengembalikan item baru."""
    it = next(x for x in E.asu(ADM, {'action': 'adminList'}, 'ADMIN')['items'] if x['id'] == pid)
    prod = {k: it[k] for k in ['name', 'category', 'fulfillment', 'priceIdr', 'summary', 'desc', 'images', 'badge', 'featured', 'sortOrder', 'stock', 'variants', 'maxQty', 'features', 'specs']}; prod.update(over)
    r = E.asu(ADM, {'action': 'adminSave', 'key': key(), 'id': pid, 'expectV': it['v'], 'product': prod}, 'ADMIN'); assert r.get('ok'), r
    return r['item']
def set_status(pid, to):
    it = next(x for x in E.asu(ADM, {'action': 'adminList'}, 'ADMIN')['items'] if x['id'] == pid)
    r = E.asu(ADM, {'action': 'adminStatus', 'key': key(), 'id': pid, 'to': to, 'expectV': it['v']}, 'ADMIN'); assert r.get('ok'), r
def order_as(uid, lines, total, ship=None):
    b = {'action': 'orderCreate', 'key': key(), 'lines': lines, 'expectTotal': total}
    if ship: b['ship'] = ship; b['shipOpt'] = E.asu(ADM, {'action': 'adminShipCfg'}, 'ADMIN')['cfg']['options'][0]['id']   # Stage 4: barang fisik wajib memilih opsi ongkir (fixture ongkir Rp 0 dari E.ctl(reset))
    return E.asu(uid, b)
SHIP = {'name': 'Penerima Uji', 'phone': '081234567890', 'address': 'Jl. Uji Coba No. 1, RT 01/RW 02', 'city': 'Kota Uji', 'postal': '12345'}
def L(pid, qty=1, vid=None): return {'pid': pid, 'vid': vid, 'qty': qty, 'seen': None}

def open_product(p, name):
    pg = p.pg
    if pg.locator('.sx-ban').count(): pg.click('[data-act=all]'); pg.wait_for_selector('#sx-q')
    pg.fill('#sx-q', name); pg.wait_for_timeout(380); pg.click('.sx-open >> nth=0'); pg.wait_for_selector('.sx-dt'); pg.wait_for_selector('.sx-cta [data-act=d-add]'); pg.wait_for_timeout(150)
def open_cart(p):
    p.pg.click('.sx-top [data-act=cart]'); p.pg.wait_for_selector('.sx-cl, .sx-state', timeout=5000); p.pg.wait_for_timeout(500)
def back(p, sel='.sx-ban'):
    p.pg.click('.sx-top [data-act=back]'); p.pg.wait_for_timeout(250)
def to_market(p):
    pg = p.pg
    for _ in range(6):
        if pg.locator('#sx-q').count(): return
        if pg.locator('.sx-ban [data-act=all], [data-act=all]').count() and pg.locator('.sx-ban').count(): pg.click('[data-act=all]'); pg.wait_for_timeout(250); continue
        if pg.locator('.sx-top [data-act=back]').count(): pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(250)
    pg.wait_for_selector('#sx-q', timeout=4000)
def to_home(p):
    pg = p.pg
    for _ in range(8):
        if pg.locator('.sx-ban').count(): return
        if pg.locator('.sx-top [data-act=back]').count(): pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(250)
    pg.wait_for_selector('.sx-ban', timeout=3000)
def pay_buttons(pg):
    return pg.eval_on_selector_all('.sx button', "e=>e.map(b=>b.textContent.trim()).filter(t=>/bayar|transfer|bukti|download|unduh|lisensi|akses|lacak|resi|tracking/i.test(t))")

# ====================================================================== DETAIL
def t_detail(b):
    E.ctl(reset=True, user={'uid': 'u-d', 'role': 'MEMBER'}, flag='1', upload=None); ids = seed_fx(); kv = {v['label']: v['id'] for v in ids['kaos']['variants']}
    p = P(E, b, 'u-d', 'MEMBER'); pg = p.pg; p.store('.sx-card'); pg.click('[data-act=all]'); pg.wait_for_selector('#sx-res .sx-grid'); pg.fill('#sx-q', 'uji kaos'); pg.wait_for_timeout(400)
    ok('mulai' in p.txt('.sx-card') and 'Rp 90.000' in p.txt('.sx-card'), 'detail/kartu: produk bervarian menampilkan harga TERMURAH dengan awalan "mulai" (Rp 90.000)')
    p.pg.click('.sx-open'); pg.wait_for_selector('.sx-vars'); pg.wait_for_timeout(200); t = p.txt()
    labels = pg.eval_on_selector_all('.sx-vo span', 'e=>e.map(x=>x.textContent.trim())'); ok(labels == ['S', 'M', 'XL'], f'detail/varian: pilihan varian dari backend ({labels})')
    ok(pg.get_attribute(f'[data-v={kv["XL"]}]', 'aria-disabled') == 'true' and 'Habis' in p.txt(f'[data-v={kv["XL"]}]'), 'detail/varian: varian habis ditandai (aria-disabled + "Habis")')
    ok('mulai' in p.txt('.sx-big') and 'Rp 90.000' in p.txt('.sx-big'), 'detail/harga: sebelum memilih varian -> "mulai Rp 90.000"')
    ok('Bahan uji 1' in t and 'Warna' in t and 'Hitam' in t and 'Fitur' in t and 'Spesifikasi' in t, 'detail: fitur & spesifikasi tampil dari backend')
    ok(pg.evaluate('window.__xss') is None and pg.locator('.sx-feat script, .sx-spec img').count() == 0 and '<script>window.__xss=1</script>' in p.txt('.sx-feat') and '<img src=x' in p.txt('.sx-spec'), 'detail/xss: fitur & spesifikasi berisi tag HTML tampil sebagai TEKS (tidak dijalankan)')
    ok(not re.search(r'rating|ulasan|review|★|⭐|terjual|diskon|bintang', t, re.I), 'detail: tidak ada rating/ulasan/klaim palsu')
    pg.click('[data-act=d-add]'); ok('Pilih varian' in p.toast() and p.badge() == '', 'detail/varian: tambah tanpa memilih varian -> ditolak "Pilih varian…", keranjang tidak berubah')
    pg.click(f'[data-v={kv["XL"]}]', force=True); ok('habis' in p.toast().lower(), 'detail/varian: mengetuk varian habis -> pesan jelas, tidak terpilih'); ok(pg.locator('.sx-vo.on').count() == 0, 'detail/varian: varian habis tidak bisa dipilih')
    pg.click(f'[data-v={kv["M"]}]'); pg.wait_for_timeout(120); ok(pg.get_attribute(f'[data-v={kv["M"]}]', 'aria-checked') == 'true' and 'Rp 100.000' in p.txt('.sx-big') and 'mulai' not in p.txt('.sx-big'), 'detail/varian: memilih M -> harga berganti Rp 100.000 (tanpa "mulai")')
    for _ in range(4): pg.click('[data-act=d-inc]')
    ok(p.txt('.sx-qty output') == '5' and pg.is_disabled('[data-act=d-inc]') and 'maks 5' in p.txt('.sx-qrow'), 'detail/jumlah: naik sampai batas per pesanan (5), tombol + nonaktif, keterangan "maks 5"')
    pg.click('[data-act=d-dec]'); pg.click('[data-act=d-dec]'); ok(p.txt('.sx-qty output') == '3', 'detail/jumlah: tombol − bekerja'); pg.click('[data-act=d-add]'); ok('Ditambahkan' in p.toast() and p.badge() == '3', 'detail/keranjang: M × 3 ditambahkan, lencana = 3')
    ok(pay_buttons(pg) == [], 'detail: tidak ada tombol bayar/unduh/akses/lacak'); p.shot('01-detail-varian')
    back(p); pg.fill('#sx-q', 'uji habis'); pg.wait_for_timeout(400); pg.click('.sx-open'); pg.wait_for_selector('.sx-dt'); pg.wait_for_timeout(300)
    ok(pg.is_disabled('[data-act=d-add]') and pg.is_disabled('[data-act=d-buy]') and 'Produk habis' in p.txt(), 'detail/habis: tombol keranjang & beli NONAKTIF + keterangan "Produk habis"')
    back(p); pg.fill('#sx-q', 'tanpa harga'); pg.wait_for_timeout(400); pg.click('.sx-open'); pg.wait_for_selector('.sx-dt'); pg.wait_for_timeout(300)
    ok(pg.is_disabled('[data-act=d-add]') and 'Harga segera diumumkan' in p.txt('.sx-big') and 'Harga belum ditetapkan' in p.txt(), 'detail/tanpa harga: tombol NONAKTIF; "Harga segera diumumkan" (bukan 0)')
    back(p); pg.fill('#sx-q', 'satu varian'); pg.wait_for_timeout(400); pg.click('.sx-open'); pg.wait_for_selector('.sx-vars'); pg.wait_for_timeout(300)
    ok(pg.locator('.sx-vo.on').count() == 1 and pg.is_enabled('[data-act=d-add]'), 'detail/satu varian: satu-satunya varian yang bisa dibeli otomatis terpilih')
    p.clean('detail'); p.close()

# ====================================================================== KERANJANG
def t_cart(b):
    E.ctl(reset=True, user={'uid': 'u-c', 'role': 'MEMBER'}, flag='1', upload=None); ids = seed_fx(); kv = {v['label']: v['id'] for v in ids['kaos']['variants']}
    xs = E.seed([{'name': '<img src=x onerror="window.__xss=9">UJI XSS', 'category': 'ea', 'priceIdr': 7000, 'publish': True}])[0]
    p = P(E, b, 'u-c', 'MEMBER'); pg = p.pg; p.store('.sx-card'); open_cart(p)
    ok('Keranjang masih kosong' in p.txt() and pg.locator('[data-act=c-checkout]').count() == 0, 'cart/kosong: keadaan kosong + ajakan menjelajah (tanpa tombol checkout)'); p.shot('02-keranjang-kosong')
    back(p); pg.click('[data-act=all]'); pg.wait_for_selector('#sx-q'); pg.fill('#sx-q', 'uji terminal'); pg.wait_for_timeout(400)
    pg.click('.sx-cart'); ok('Ditambahkan' in p.toast() and p.badge() == '1', 'cart/kartu: tombol keranjang kartu (produk tanpa varian) menambah langsung, lencana = 1')
    pg.fill('#sx-q', 'uji kaos'); pg.wait_for_timeout(400); pg.click('.sx-cart'); pg.wait_for_selector('.sx-vars', timeout=4000); ok('Pilih varian' in p.toast(), 'cart/kartu: produk bervarian -> membuka detail untuk memilih varian (tidak menambah diam-diam)')
    pg.click(f'[data-v={kv["M"]}]'); pg.click('[data-act=d-inc]'); pg.click('[data-act=d-add]'); ok(p.badge() == '3', 'cart: Terminal×1 + Kaos M×2 -> lencana 3')
    pg.click('[data-act=d-dec]'); pg.click(f'[data-v={kv["S"]}]'); pg.click('[data-act=d-add]'); ok(p.badge() == '4', 'cart: varian berbeda (S) = baris terpisah; lencana 4')
    pg.click(f'[data-v={kv["M"]}]'); pg.click('[data-act=d-add]'); ok(p.badge() == '5', 'cart: menambah M lagi = jumlah baris M naik (digabung), bukan baris ganda')
    open_cart(p); rows = pg.locator('.sx-cl > .sx-ci').count(); t = p.txt()
    ok(rows == 3 and 'UJI Terminal' in t and 'Rp 150.000' in t, f'cart: 3 baris (Terminal, Kaos M, Kaos S) ({rows}); harga satuan dari server')
    ok('Rp 300.000' in t and 'Rp 540.000' in t, 'cart: total baris M×3 = Rp 300.000; subtotal = Rp 540.000 (dihitung SERVER)')
    posts = [x for x in p.posts if x.get('action') == 'cart']; last = posts[-1]
    ok(all(set(l.keys()) <= {'pid', 'vid', 'qty', 'seen'} for l in last['lines']) and set(last.keys()) <= {'action', 'lines'}, f'cart/kirim: klien hanya mengirim pid/vid/qty/seen — tanpa harga/total ({sorted(last["lines"][0].keys())})')
    ok(pg.is_disabled('[data-act=c-inc][data-i="0"]'), 'cart/jumlah: produk digital (batas 1) -> tombol + nonaktif'); p.shot('03-keranjang')
    n0 = len([x for x in p.posts if x.get('action') == 'cart'])
    pg.click('[data-act=c-inc][data-i="1"]'); pg.wait_for_timeout(1200)
    ok('Rp 640.000' in p.txt(), 'cart/jumlah: mengubah jumlah -> subtotal dihitung ulang server'); ok(len([x for x in p.posts if x.get('action') == 'cart']) > n0, 'cart/jumlah: perubahan memicu kuotasi ulang ke server')
    pg.click('[data-act=c-rm][data-i="0"]'); pg.wait_for_timeout(900); ok('UJI Terminal' not in p.txt('.sx-cl'), 'cart/hapus: item dihapus dari keranjang')
    pg.click('[data-act=c-clear]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="0"]'); pg.wait_for_timeout(200); ok(pg.locator('.sx-cl > .sx-ci').count() == 2, 'cart/kosongkan: Batal pada konfirmasi -> isi tetap')
    pg.click('[data-act=c-clear]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_timeout(300); ok('Keranjang masih kosong' in p.txt() and p.badge() == '', 'cart/kosongkan: Ya -> keranjang kosong, lencana hilang')
    # persistensi + sanitasi penyimpanan lokal
    to_market(p); pg.fill('#sx-q', 'uji terminal'); pg.wait_for_timeout(400); pg.click('.sx-cart'); p.toast()
    p.reload(); p.store('.sx-ban'); ok(p.badge() == '1', 'cart/simpan: isi keranjang bertahan setelah muat ulang halaman (per akun)')
    stored = pg.evaluate("JSON.parse(localStorage.getItem('msfx_st_cart_v1:u-c'))"); keys = set(k for l in stored['lines'] for k in l)
    ok(keys <= {'pid', 'vid', 'qty', 'seen', 'nm', 'vl', 'im', 'cat'} and not (keys & {'price', 'priceIdr', 'total', 'unitIdr', 'lineIdr', 'status', 'access'}), f'cart/simpan: penyimpanan lokal tidak memuat harga total/status/akses ({sorted(keys)})')
    tid = ids['term']['id']
    pg.evaluate("""t=>localStorage.setItem('msfx_st_cart_v1:u-c',JSON.stringify({v:1,lines:[{pid:'../x',qty:1},{pid:'P1',qty:9999},{pid:t,vid:'bad!',qty:1},{pid:t,qty:2,price:1,unitIdr:1,total:1,status:'paid'},{pid:'<img>',qty:1}]}))""", tid)
    p.reload(); p.store('.sx-ban'); open_cart(p); ok(pg.locator('.sx-cl > .sx-ci').count() == 1 and 'Rp 150.000' in p.txt('.sx-cl') and 'Rp 1' not in p.txt('.sx-cl').replace('Rp 150', ''), 'cart/tamper: isi lokal rusak/palsu disaring (hanya baris sah); harga tetap dari server (bukan price:1)')
    last = [x for x in p.posts if x.get('action') == 'cart'][-1]; ok(all(set(l.keys()) <= {'pid', 'vid', 'qty', 'seen'} for l in last['lines']), 'cart/tamper: field palsu (price/unitIdr/total/status) TIDAK ikut dikirim ke server')
    # XSS nama produk
    pg.evaluate("""t=>localStorage.setItem('msfx_st_cart_v1:u-c',JSON.stringify({v:1,lines:[{pid:t,qty:1}]}))""", xs['id']); p.reload(); p.store('.sx-ban'); open_cart(p)
    ok(pg.evaluate('window.__xss') is None and pg.locator('.sx-cl img[onerror]').count() == 0 and '<img src=x' in p.txt('.sx-cl'), 'cart/xss: nama produk berisi HTML tampil sebagai teks, tidak dieksekusi')
    ok(pay_buttons(pg) == [], 'cart: tidak ada tombol bayar/unduh/akses'); p.clean('cart'); p.close()

# ====================================================================== KONDISI BERUBAH (harga, arsip, stok, varian)
def cart_page(b, uid, lines_fn):
    E.ctl(user={'uid': uid, 'role': 'MEMBER'}); p = P(E, b, uid, 'MEMBER'); p.store('.sx-ban')
    p.pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", [f'msfx_st_cart_v1:{uid}', lines_fn()]); p.reload(); p.store('.sx-ban'); open_cart(p); return p
def t_states(b):
    E.ctl(reset=True, user={'uid': 'u-s0', 'role': 'MEMBER'}, flag='1', upload=None); ids = seed_fx(); kv = {v['label']: v['id'] for v in ids['kaos']['variants']}; K, T = ids['kaos']['id'], ids['term']['id']
    base = lambda: [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}, {'pid': K, 'vid': kv['M'], 'qty': 3, 'seen': 100000}]
    p = cart_page(b, 'u-s1', base); pg = p.pg; ok('Rp 450.000' in p.txt() and pg.is_enabled('[data-act=c-checkout]'), 'states/awal: keranjang sehat -> subtotal Rp 450.000, checkout aktif'); p.close()
    modify(T, priceIdr=160000)
    p = cart_page(b, 'u-s2', base); pg = p.pg; t = p.txt()
    ok('Harga berubah dari Rp 150.000' in t and 'Rp 160.000' in t and 'Rp 460.000' in t, 'states/harga: harga naik -> peringatan "Harga berubah dari Rp 150.000", harga & subtotal BARU dari server (Rp 460.000)'); p.shot('04-keranjang-harga-berubah'); p.close()
    modify(K, name='UJI Kaos', category='merch', fulfillment='physical', priceIdr=None, maxQty=5, variants=[{'id': v['id'], 'label': v['label'], 'priceIdr': v['priceIdr'], 'stock': (1 if v['label'] == 'M' else v['stock'])} for v in E.asu(ADM, {'action': 'adminList'}, 'ADMIN')['items'] if v['id'] == K for v in v['variants']])
    p = cart_page(b, 'u-s3', base); pg = p.pg; t = p.txt()
    ok('Stok tersisa 1' in t and pg.is_disabled('[data-act=c-checkout]') and 'Sesuaikan jadi 1' in t, 'states/stok: jumlah melebihi stok -> "Stok tersisa 1", checkout NONAKTIF, tombol "Sesuaikan jadi 1"'); p.shot('05-keranjang-stok')
    pg.click('[data-act=c-adjust]'); pg.wait_for_timeout(1000); ok('Stok tersisa' not in p.txt() and pg.is_enabled('[data-act=c-checkout]'), 'states/stok: "Sesuaikan" -> jumlah jadi 1, masalah hilang, checkout aktif'); p.close()
    modify(T, stock=0)
    p = cart_page(b, 'u-s4', base); ok('Stok habis' in p.txt() and p.is_dis if False else ('Stok habis' in p.txt() and p.pg.is_disabled('[data-act=c-checkout]')), 'states/habis: stok 0 -> "Stok habis", checkout nonaktif'); p.close()
    modify(T, stock=None)
    set_status(K, 'archived')
    p = cart_page(b, 'u-s5', base); pg = p.pg; t = p.txt()
    ok('sudah tidak tersedia' in t and pg.is_disabled('[data-act=c-checkout]'), 'states/arsip: produk diarsipkan -> "sudah tidak tersedia", checkout NONAKTIF'); ok('Produk' in p.txt('.sx-ci.bad') and pg.locator('[data-act=c-dropbad]').count() == 1, 'states/arsip: nama produk arsip tidak bocor dari server (hanya "Produk"/data lokal) + tombol hapus item tak tersedia')
    pg.click('[data-act=c-dropbad]'); pg.wait_for_timeout(1000); ok(pg.locator('.sx-cl > .sx-ci').count() == 1 and pg.is_enabled('[data-act=c-checkout]'), 'states/arsip: "Hapus item yang tidak tersedia" -> sisa keranjang sehat, checkout aktif'); p.close()
    set_status(K, 'draft'); set_status(K, 'published')
    cur = next(x for x in E.asu(ADM, {'action': 'adminList'}, 'ADMIN')['items'] if x['id'] == K)
    modify(K, variants=[{'id': v['id'], 'label': v['label'], 'priceIdr': v['priceIdr'], 'stock': v['stock']} for v in cur['variants'] if v['label'] != 'M'])
    p = cart_page(b, 'u-s6', base); ok('Varian ini sudah tidak tersedia' in p.txt() and p.pg.is_disabled('[data-act=c-checkout]'), 'states/varian: varian dihapus admin -> "Varian ini sudah tidak tersedia" (ID tidak dipakai ulang untuk varian lain), checkout nonaktif'); p.clean('states'); p.close()

# ====================================================================== CHECKOUT & PESANAN
def fill_ship(pg, **o):
    f = dict(name='Penerima Uji', phone='081234567890', address='Jl. Uji Coba No. 1, RT 01/RW 02', city='Kota Uji', postal='12345'); f.update(o)
    for k, v in f.items(): pg.fill(f'#sxc-{k}', v)
def to_checkout(p):
    p.pg.wait_for_selector('[data-act=c-checkout]:not([disabled])', timeout=5000); p.pg.click('[data-act=c-checkout]'); p.pg.wait_for_selector('#sxc', timeout=5000); p.pg.wait_for_timeout(250)
def cp(b, uid, lines):
    E.ctl(user={'uid': uid, 'role': 'MEMBER'}); p = P(E, b, uid, 'MEMBER'); p.store('.sx-ban')
    p.pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", [f'msfx_st_cart_v1:{uid}', lines]); p.reload(); p.store('.sx-ban'); open_cart(p); return p
def t_checkout(b):
    E.ctl(reset=True, user={'uid': 'u-co0', 'role': 'MEMBER'}, flag='1', upload=None); ids = seed_fx(); kv = {v['label']: v['id'] for v in ids['kaos']['variants']}; K, T = ids['kaos']['id'], ids['term']['id']
    # --- barang fisik: alamat wajib
    p = cp(b, 'u-co1', [{'pid': K, 'vid': kv['M'], 'qty': 2, 'seen': 100000}]); pg = p.pg; to_checkout(p); t = p.txt()
    ok(pg.locator('#sxc-name').count() == 1 and 'Alamat Pengiriman' in t and 'Metode Pengiriman' in t and 'UJI Ongkir 0' in t and 'belum dihitung' not in t and 'Rp 200.000' in t, 'checkout/fisik: formulir alamat + metode pengiriman dari admin (fixture ongkir Rp 0, terpilih otomatis karena hanya satu); total Rp 200.000')   # DIUBAH SENGAJA (Stage 4): dulu "belum dihitung"; kini ongkir dipilih dari opsi yang diisi admin; p.shot('06-checkout')
    ok('belum berarti Anda membayar' in t and 'Menunggu Pembayaran' in t and 'secara manual (bukan otomatis)' in t and pg.locator('#sxp-file, [data-act=p-send]').count() == 0, 'checkout: catatan jujur "belum berarti Anda membayar" + verifikasi manual; belum ada form unggah bukti di layar checkout')   # DIUBAH SENGAJA (Stage 4)
    n0 = len(E.calls('orderCreate')); pg.click('#sxc-go'); pg.wait_for_timeout(300)
    ok(len(E.calls('orderCreate')) == n0 and pg.get_attribute('#sxc-name', 'aria-invalid') == 'true' and p.txt('#sxce-name') and p.txt('#sxce-phone') and p.txt('#sxce-address') and p.txt('#sxce-city'), 'checkout/validasi: formulir kosong -> galat per kolom, TIDAK ada permintaan ke server')
    fill_ship(pg, phone='abc'); pg.click('#sxc-go'); pg.wait_for_timeout(300); ok('Nomor telepon tidak valid' in p.txt('#sxce-phone'), 'checkout/validasi: telepon salah -> pesan di kolom telepon')
    fill_ship(pg); pg.fill('#sxc-note', 'Kirim sore'); pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=6000); t = p.txt()
    ok('Pesanan berhasil dibuat' in t and 'Menunggu Pembayaran' in t and re.search(r'MSFX-\d{6}-[A-Z0-9]{5}', t) and 'Rp 200.000' in t and 'Kota Uji' in t and 'Kirim sore' in t, 'checkout/sukses: layar pesanan — nomor MSFX-…, status Menunggu Pembayaran, total, alamat, catatan'); p.shot('08-pesanan-baru')
    ok('Transfer ke Rekening BCA' in t and 'REKENING UJI MSFX' in t and 'tidak diverifikasi otomatis' in t and 'Unggah Bukti Transfer' in t and pg.locator('.sx a[href]').count() == 0, 'pesanan: instruksi transfer BCA dari konfigurasi admin (fixture) + penjelasan verifikasi manual; tidak ada tautan keluar/tracking')   # DIUBAH SENGAJA (Stage 4): dulu "Pembayaran di aplikasi belum tersedia"
    st = E.state(); oid = st['orderIds'][0].split('/')[-1]; od = E.raw('storeOrders/' + oid); cat = E.raw('storeCatalog/' + K)
    ok(st['orders'] == 1 and od['status'] == 'pending_payment' and od['uid'] == 'u-co1' and od['totalIdr'] == 200000 and od['items'][0]['unitIdr'] == 100000 and od['items'][0]['variantLabel'] == 'M', 'checkout/backend: 1 pesanan, pending_payment, milik pemohon, total & snapshot item dari SERVER')
    ok(next(v for v in cat['variants'] if v['id'] == kv['M'])['stock'] == 3, 'checkout/backend: stok varian M berkurang 5 -> 3 (ditahan)')
    po = [x for x in p.posts if x.get('action') == 'orderCreate'][-1]
    ok(set(po.keys()) <= {'action', 'key', 'lines', 'expectTotal', 'note', 'ship', 'shipOpt'} and all(set(l) <= {'pid', 'vid', 'qty', 'seen'} for l in po['lines']) and isinstance(po['expectTotal'], int), f'checkout/kirim: badan permintaan hanya {sorted(po.keys())} — tanpa harga satuan/status/diskon/pembayaran')
    ok(p.badge() == '' and pg.evaluate("JSON.parse(localStorage.getItem('msfx_st_cart_v1:u-co1')).lines.length") == 0, 'checkout/sukses: keranjang dikosongkan (lencana hilang, penyimpanan lokal kosong)')
    pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(300); ok(pg.locator('.sx-ban').count() == 1 or pg.locator('#sx-q').count() == 1, 'checkout/navigasi: Kembali dari pesanan baru -> halaman Store sebelum keranjang (bukan kembali ke checkout lama)'); p.close()
    # --- digital: tanpa alamat
    p = cp(b, 'u-co2', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p)
    ok(pg.locator('#sxc-name').count() == 0 and 'tidak perlu alamat' in p.txt(), 'checkout/digital: tanpa barang fisik -> tidak ada formulir alamat'); pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=6000)
    po = [x for x in p.posts if x.get('action') == 'orderCreate'][-1]; ok('ship' not in po and 'Alamat Pengiriman' not in p.txt(), 'checkout/digital: permintaan tanpa alamat; pesanan tanpa alamat'); p.close()
    # --- harga berubah antara layar checkout dan tombol
    p = cp(b, 'u-co3', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p); n0 = E.state()['orders']
    modify(T, priceIdr=175000); pg.click('#sxc-go'); pg.wait_for_selector('.sx-note.warn', timeout=6000); t = p.txt()
    ok('Harga atau ongkir berubah' in t and 'Rp 175.000' in t and E.state()['orders'] == n0, 'checkout/harga: harga berubah saat tombol ditekan -> pesanan TIDAK dibuat; total baru Rp 175.000 ditampilkan'); p.shot('07-checkout-harga-berubah')
    pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=6000); ok('Rp 175.000' in p.txt() and E.state()['orders'] == n0 + 1, 'checkout/harga: konfirmasi ulang -> pesanan dibuat dengan harga BARU'); p.close()
    # --- produk diarsipkan saat checkout
    modify(T, priceIdr=150000); p = cp(b, 'u-co4', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p); n0 = E.state()['orders']; set_status(T, 'archived'); pg.click('#sxc-go'); pg.wait_for_selector('.sx-cl', timeout=6000); pg.wait_for_timeout(400)
    ok('sudah tidak tersedia' in p.txt() and E.state()['orders'] == n0 and pg.locator('#sxc').count() == 0, 'checkout/arsip: produk diarsipkan -> kembali ke keranjang dengan penjelasan; tidak ada pesanan'); p.close(); set_status(T, 'draft'); set_status(T, 'published')
    # --- koneksi putus SETELAH server memproses: kirim ulang = pesanan sama (idempoten)
    p = cp(b, 'u-co5', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p); n0 = E.state()['orders']; E.ctl(plan={'orderCreate': ['cut']}, clearLog=True)
    pg.click('#sxc-go'); pg.wait_for_selector('#sxc-top:not([hidden])', timeout=8000); t = p.txt('#sxc-top')
    ok('Tidak ada koneksi' in t and 'Aman menekan' in t, 'checkout/jaringan: koneksi putus -> pesan + "Aman menekan Buat Pesanan lagi"'); ok(E.state()['orders'] == n0 + 1, 'checkout/jaringan: server sudah memproses 1 pesanan walau klien tidak menerima jawaban')
    pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=6000); st = E.state(); oc = [x for x in st['log'] if x['action'] == 'orderCreate']
    ok(st['orders'] == n0 + 1 and len(oc) == 2 and oc[0]['key'] == oc[1]['key'] and oc[1]['dup'] is True and 'sudah pernah dibuat' in p.txt(), 'checkout/idempoten: kirim ulang dengan KUNCI SAMA -> pesanan yang sama (dup:true), tidak ada pesanan ganda'); p.close()
    # --- soket diputus sebelum ada jawaban: Chromium mengulang POST sendiri -> tetap satu pesanan
    p = cp(b, 'u-co5b', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p); n0 = E.state()['orders']; E.ctl(plan={'orderCreate': ['drop']}, clearLog=True)
    pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=8000); oc = [x for x in E.state()['log'] if x['action'] == 'orderCreate']
    ok(E.state()['orders'] == n0 + 1 and len(oc) >= 1 and len({x['key'] for x in oc}) == 1, f'checkout/idempoten: soket putus sebelum jawaban (peramban mengulang POST sendiri, {len(oc)} permintaan, 1 kunci) -> tetap 1 pesanan'); p.close()
    # --- ketuk dua kali
    p = cp(b, 'u-co6', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p); n0 = E.state()['orders']; E.ctl(plan={'orderCreate': [{'mode': 'ok', 'delay': 500}]}, clearLog=True)
    pg.dblclick('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=6000); ok(len(E.calls('orderCreate')) == 1 and E.state()['orders'] == n0 + 1, 'checkout/dobel-ketuk: tombol dinonaktifkan saat memproses -> hanya 1 permintaan, 1 pesanan'); p.close()
    # --- backend gagal (502 HTML)
    p = cp(b, 'u-co7', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p); n0 = E.state()['orders']; E.ctl(plan={'orderCreate': ['500']}, clearLog=True)
    pg.click('#sxc-go'); pg.wait_for_selector('#sxc-top:not([hidden])', timeout=6000); ok(E.state()['orders'] == n0 and 'Respons server' in p.txt('#sxc-top') and pg.locator('#sxc-go').is_enabled(), 'checkout/gagal: server 502 -> pesan jelas, TIDAK ada pesanan, tombol aktif lagi (bukan layar kosong)')
    pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=6000); ok(E.state()['orders'] == n0 + 1, 'checkout/gagal: coba lagi -> berhasil, tepat 1 pesanan'); p.close()
    # --- batas pesanan menunggu pembayaran
    E.ctl(user={'uid': 'u-co8', 'role': 'MEMBER'})
    for _ in range(5): r = order_as('u-co8', [L(T)], 150000); assert r.get('ok'), r
    p = cp(b, 'u-co8', [{'pid': T, 'vid': None, 'qty': 1, 'seen': 150000}]); pg = p.pg; to_checkout(p); pg.click('#sxc-go'); pg.wait_for_selector('#sxc-top:not([hidden])', timeout=6000); pg.wait_for_timeout(300)
    ok('belum selesai dibayar' in p.txt('#sxc-top').lower() and pg.locator('[data-act=c-toorders]').count() == 1, 'checkout/batas: 5 pesanan menunggu pembayaran -> pesan jelas + tombol "Lihat Pesanan Saya"')
    pg.click('[data-act=c-toorders]'); pg.wait_for_selector('.sx-oc', timeout=5000); ok(pg.locator('.sx-oc').count() == 5, 'checkout/batas: "Lihat Pesanan Saya" membuka daftar (5 pesanan)'); p.clean('checkout'); p.close()

# ====================================================================== PESANAN SAYA
def t_orders(b):
    E.ctl(reset=True, user={'uid': 'u-o1', 'role': 'MEMBER'}, flag='1', upload=None); ids = seed_fx(); K, T = ids['kaos']['id'], ids['term']['id']; kv = {v['label']: v['id'] for v in ids['kaos']['variants']}
    p = P(E, b, 'u-o1', 'MEMBER'); pg = p.pg; p.store('.sx-ban'); pg.click('[data-act=orders]'); pg.wait_for_selector('.sx-state', timeout=5000)
    ok('Belum ada pesanan' in p.txt(), 'orders/kosong: akun tanpa pesanan -> keadaan kosong (tanpa pesanan contoh)'); p.shot('09-pesanan-kosong'); p.close()
    o1 = order_as('u-o1', [L(T)], 150000)['order']; time.sleep(0.05); o2 = order_as('u-o1', [L(K, 2, kv['M'])], 200000, SHIP)['order']
    other = order_as('u-o2', [L(T)], 150000)['order']
    E.ctl(user={'uid': 'u-o1', 'role': 'MEMBER'}); p = P(E, b, 'u-o1', 'MEMBER'); pg = p.pg; p.store('.sx-ban'); pg.click('[data-act=orders]'); pg.wait_for_selector('.sx-oc', timeout=5000); t = p.txt()
    nos = pg.eval_on_selector_all('.sx-oc .sx-m b', 'e=>e.map(x=>x.textContent.trim())'); ok(nos == [o2['no'], o1['no']], f'orders/daftar: terbaru dulu ({nos})')
    ok(t.count('Menunggu Pembayaran') >= 2 and 'WIB' in t and 'Rp 200.000' in t and 'Rp 150.000' in t and other['no'] not in t, 'orders/daftar: status, tanggal WIB, total; pesanan akun LAIN tidak tampil'); ok('Jl. Uji Coba' not in t and '081234567890' not in t, 'orders/daftar: ringkasan tanpa alamat/telepon'); p.shot('10-pesanan-saya')
    pg.click('.sx-oc >> nth=0'); pg.wait_for_selector('.sx-ohd'); t = p.txt(); ok(o2['no'] in t and 'Jl. Uji Coba' in t and 'Kota Uji' in t and 'UJI Ongkir 0' in t and 'belum dihitung' not in t, 'orders/detail: nomor, snapshot item, alamat (hanya pemilik), ongkir = snapshot opsi admin')   # DIUBAH SENGAJA (Stage 4); p.shot('11-detail-pesanan')
    pg.click('[data-act=o-cancel]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="0"]'); pg.wait_for_timeout(250); ok(len(E.calls('orderCancel')) == 0 and 'Batalkan Pesanan' in p.txt(), 'orders/batal: Batal pada konfirmasi -> tidak ada permintaan, pesanan tetap')
    stock0 = next(v for v in E.raw('storeCatalog/' + K)['variants'] if v['id'] == kv['M'])['stock']
    pg.click('[data-act=o-cancel]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Stok yang ditahan sudah dikembalikan')", timeout=6000)
    ok('Dibatalkan' in p.txt() and pg.locator('[data-act=o-cancel]').count() == 0, 'orders/batal: status Dibatalkan, tombol batal hilang'); stock1 = next(v for v in E.raw('storeCatalog/' + K)['variants'] if v['id'] == kv['M'])['stock']
    ok(stock1 == stock0 + 2 and E.raw('storeOrders/' + o2['id'])['status'] == 'cancelled', f'orders/batal: stok varian dikembalikan ({stock0} -> {stock1}) di backend')
    pg.click('[data-act=o-all]'); pg.wait_for_selector('.sx-oc'); ok('Dibatalkan' in p.txt('.sx-oc >> nth=0'), 'orders/daftar: status terbaru (Dibatalkan) tampil setelah batal')
    # akses silang & tanpa autentikasi (dipanggil dari halaman pengguna u-o1)
    r = p.api({'action': 'order', 'id': other['id']}); ok(r['status'] == 404 and r['json']['code'] == 'not_found' and other['no'] not in json.dumps(r['json']), 'orders/akses: membaca pesanan AKUN LAIN -> 404 (tidak membocorkan isi)')
    r = p.api({'action': 'orderCancel', 'id': other['id']}); ok(r['status'] == 404 and E.raw('storeOrders/' + other['id'])['status'] == 'pending_payment', 'orders/akses: membatalkan pesanan akun LAIN -> 404, status tidak berubah')
    r = p.api({'action': 'orders'}); ok(other['id'] not in json.dumps(r['json']), 'orders/akses: daftar hanya milik sendiri')
    for act in ('adminOrders',): r = p.api({'action': act}); ok(r['status'] == 403, f'orders/akses: member memanggil {act} -> 403')
    r = p.api({'action': 'adminOrder', 'id': o1['id']}); ok(r['status'] == 403, 'orders/akses: member memanggil adminOrder -> 403')
    r = p.api({'action': 'adminOrderCancel', 'id': o1['id']}); ok(r['status'] == 403 and E.raw('storeOrders/' + o1['id'])['status'] == 'pending_payment', 'orders/akses: member memanggil adminOrderCancel -> 403, pesanan tetap')
    bad = [(a, p.api({'action': a, **kw}, token=False)['status']) for a, kw in [('cart', {'lines': []}), ('orderCreate', {'key': 'k' * 10, 'lines': [L(T)], 'expectTotal': 1}), ('orders', {}), ('order', {'id': o1['id']}), ('orderCancel', {'id': o1['id']}), ('adminOrders', {}), ('adminOrder', {'id': o1['id']}), ('adminOrderCancel', {'id': o1['id']})]]
    ok(all(s == 401 for _, s in bad), f'orders/auth: SEMUA aksi tanpa token -> 401 ({bad})'); ok(E.state()['orders'] == 3, 'orders/auth: permintaan tanpa token tidak membuat/mengubah pesanan'); p.close()
    # gagal memuat daftar
    E.ctl(user={'uid': 'u-o1', 'role': 'MEMBER'}); p = P(E, b, 'u-o1', 'MEMBER'); pg = p.pg; p.store('.sx-ban'); E.ctl(plan={'orders': ['500']}); pg.click('[data-act=orders]'); pg.wait_for_selector('.sx-state.err', timeout=5000)
    ok('Respons server' in p.txt() and pg.locator('[data-act=o-retry]').count() == 1 and pg.locator('.sx-oc').count() == 0, 'orders/gagal: server 502 -> keadaan galat + Coba lagi (tanpa pesanan palsu)'); pg.click('[data-act=o-retry]'); pg.wait_for_selector('.sx-oc', timeout=5000); ok(True, 'orders/gagal: Coba lagi -> daftar pulih')
    # XSS nama produk di pesanan
    xs = E.seed([{'name': '<img src=x onerror="window.__xss=7">UJI XSS2', 'category': 'ea', 'priceIdr': 3000, 'publish': True}])[0]; ox = order_as('u-o1', [L(xs['id'])], 3000)['order']
    pg.click('[data-act=o-retry]') if pg.locator('[data-act=o-retry]').count() else None; pg.go_back() if False else None
    p.reload(); p.store('.sx-ban'); pg.click('[data-act=orders]'); pg.wait_for_selector('.sx-oc'); pg.click('.sx-oc >> nth=0'); pg.wait_for_selector('.sx-ohd')
    ok(pg.evaluate('window.__xss') is None and pg.locator('.sx-ci img[onerror]').count() == 0 and '<img src=x' in p.txt('.sx-cl'), 'orders/xss: nama produk berisi HTML tampil sebagai teks di detail pesanan'); p.clean('orders'); p.close()

# ====================================================================== ADMIN
def adm_open_form(p):
    pg = p.pg; pg.click('[data-act=admin]'); pg.wait_for_selector('.sx-adrow, .sx-state', timeout=5000); pg.click('[data-act=adm-new]'); pg.wait_for_selector('#sxf')
def t_admin(b):
    E.ctl(reset=True, user={'uid': 'u-adm', 'role': 'ADMIN', 'name': 'Admin Uji'}, flag='1', upload=None)
    p = P(E, b, 'u-adm', 'ADMIN'); pg = p.pg; p.store('.sx-ban'); adm_open_form(p)
    ok('belum aktif' in p.txt('#sxf') and pg.locator('[data-act=adm-up]').count() == 0, 'admin/unggah: STORE_UPLOAD mati -> tombol unggah TIDAK ada + penjelasan jujur (gunakan URL https://)')
    pg.fill('#sxf-name', 'UJI Admin Kaos'); pg.select_option('#sxf-category', 'merch'); pg.select_option('#sxf-fulfillment', 'physical'); pg.fill('#sxf-priceIdr', '5000')
    pg.click('[data-act=adm-vadd]'); pg.click('[data-act=adm-vadd]'); ok(pg.locator('.sx-vr').count() == 2 and pg.input_value('#sxf-name') == 'UJI Admin Kaos' and pg.input_value('#sxf-category') == 'merch', 'admin/varian: tambah varian tidak menghapus isian lain')
    pg.fill('#sxf-vl-0', 'Ukuran S'); pg.fill('#sxf-vp-0', '90000'); pg.fill('#sxf-vs-0', '3'); pg.fill('#sxf-vl-1', 'Ukuran M'); pg.fill('#sxf-vp-1', '100000'); pg.fill('#sxf-vs-1', '')
    pg.fill('#sxf-features', 'Fitur uji satu\nFitur uji dua'); pg.fill('#sxf-specs', 'Warna | Hitam\nBahan | Katun uji'); pg.fill('#sxf-maxQty', '4'); pg.evaluate("document.getElementById('sxf-vl-0').scrollIntoView({block:'start'})"); pg.evaluate("document.getElementById('sx-sc').scrollTop-=120"); pg.wait_for_timeout(150); p.shot('12-admin-varian')
    n0 = len(E.calls('adminSave')); pg.fill('#sxf-specs', 'tanpa pemisah'); pg.click('#sxf-save'); pg.wait_for_timeout(300)
    ok(len(E.calls('adminSave')) == n0 and 'Label | Nilai' in p.txt('#sxe-specs'), 'admin/validasi: spesifikasi tanpa "|" -> galat di kolom, tidak ada permintaan')
    pg.fill('#sxf-specs', 'Warna | Hitam\nBahan | Katun uji'); pg.fill('#sxf-vl-1', 'ukuran s'); pg.click('#sxf-save'); pg.wait_for_selector('#sxe-variants:not(:empty)', timeout=5000)
    ok('label sama' in p.txt('#sxe-variants') and len(E.calls('adminSave')) == n0 + 1 and E.state()['catalog'] == 0, 'admin/validasi: label varian ganda ditolak SERVER (pesan di kolom varian), tidak ada produk tersimpan')
    pg.fill('#sxf-vl-1', 'Ukuran M'); pg.click('#sxf-save'); pg.wait_for_selector('.sx-adrow', timeout=6000); t = p.txt()
    ok('2 varian' in t and 'mulai Rp 90.000' in t and 'Draft' in t, 'admin/simpan: produk bervarian tersimpan sebagai Draft; daftar menampilkan "2 varian" & harga mulai')
    sv = [x for x in p.posts if x.get('action') == 'adminSave'][-1]['product']
    ok(sv['priceIdr'] is None and sv['stock'] is None and all('id' not in v for v in sv['variants']) and sv['maxQty'] == 4 and sv['features'] == ['Fitur uji satu', 'Fitur uji dua'] and sv['specs'][1] == {'k': 'Bahan', 'v': 'Katun uji'}, 'admin/kirim: harga produk (5000) dikosongkan otomatis karena ada varian; varian baru tanpa ID (server yang menetapkan)')
    adm = E.asu('e2e-x', {'action': 'adminList'}, 'ADMIN')['items'][0]; pid = adm['id']
    ok([v['id'] for v in adm['variants']] == ['v1', 'v2'] and adm['variants'][0]['stock'] == 3 and adm['variants'][1]['stock'] is None and adm['maxQty'] == 4 and adm['status'] == 'draft', 'admin/backend: ID varian v1,v2 ditetapkan server; stok/harga per varian; draf')
    pg.click(f'[data-act=adm-edit][data-id="{pid}"]'); pg.wait_for_selector('#sxf'); ok(pg.input_value('#sxf-vl-0') == 'Ukuran S' and pg.input_value('#sxf-vp-1') == '100000' and pg.input_value('#sxf-maxQty') == '4' and 'Bahan | Katun uji' in pg.input_value('#sxf-specs'), 'admin/ubah: varian, batas jumlah, fitur, spesifikasi terisi dari backend')
    pg.click('[data-act=adm-vdel][data-i="1"]'); pg.click('[data-act=adm-vadd]'); pg.fill('#sxf-vl-1', 'Ukuran L'); pg.fill('#sxf-vp-1', '110000'); pg.fill('#sxf-vl-0', 'Small'); pg.click('#sxf-save'); pg.wait_for_selector('.sx-adrow', timeout=6000)
    adm = E.asu('e2e-x', {'action': 'adminList'}, 'ADMIN')['items'][0]; ok([(v['id'], v['label']) for v in adm['variants']] == [('v1', 'Small'), ('v3', 'Ukuran L')], f'admin/ubah: ID v1 dipertahankan (ganti label), v2 dihapus TIDAK dipakai ulang -> varian baru = v3 ({[(v["id"], v["label"]) for v in adm["variants"]]})')
    p.clean('admin/varian'); p.close()
    # --- unggah gambar (STORE_UPLOAD=1)
    E.ctl(upload='1', user={'uid': 'u-adm', 'role': 'ADMIN'}); p = P(E, b, 'u-adm', 'ADMIN'); pg = p.pg; p.store('.sx-ban'); adm_open_form(p); pg.wait_for_selector('[data-act=adm-up]', timeout=5000)
    ok(pg.locator('[data-act=adm-up]').count() == 1, 'admin/unggah: STORE_UPLOAD=1 -> tombol "Unggah gambar" tampil (admin saja)'); pg.fill('#sxf-name', 'UJI Gambar'); pg.fill('#sxf-priceIdr', '1000')
    up = lambda: pg.evaluate('(window.__STUB.uploads||[]).length')
    pg.set_input_files('#sxf-file', {'name': 'catatan.png', 'mimeType': 'image/png', 'buffer': b'ini bukan gambar sama sekali'}); pg.wait_for_function("document.querySelector('#sxf-upst').textContent.trim().length>0", timeout=5000)
    ok('Hanya gambar' in p.txt('#sxf-upst') and up() == 0, 'admin/unggah: berkas teks bernama .png ditolak berdasarkan ISI (byte-ajaib), tidak ada unggahan')
    pg.set_input_files('#sxf-file', {'name': 'kecil.png', 'mimeType': 'image/png', 'buffer': png(100, 100)}); pg.wait_for_function("document.querySelector('#sxf-upst').textContent.includes('terlalu kecil')", timeout=5000); ok(up() == 0, 'admin/unggah: gambar 100×100 ditolak ("terlalu kecil"), tidak ada unggahan')
    big = b'\x89PNG\r\n\x1a\n' + b'0' * (13 * 1024 * 1024); pg.set_input_files('#sxf-file', {'name': 'besar.png', 'mimeType': 'image/png', 'buffer': big}); pg.wait_for_function("document.querySelector('#sxf-upst').textContent.includes('terlalu besar')", timeout=8000); ok(up() == 0, 'admin/unggah: berkas 13 MB ditolak sebelum diproses, tidak ada unggahan')
    pg.set_input_files('#sxf-file', {'name': 'rusak.jpg', 'mimeType': 'image/jpeg', 'buffer': b'\xff\xd8\xff\xe0' + b'garbage' * 50}); pg.wait_for_function("document.querySelector('#sxf-upst').textContent.includes('tidak bisa dibaca')", timeout=6000); ok(up() == 0, 'admin/unggah: JPEG rusak (header benar, isi sampah) ditolak "tidak bisa dibaca", tidak ada unggahan')
    pg.evaluate("window.__STUB.upFail='storage/unauthorized'"); pg.set_input_files('#sxf-file', {'name': 'ok.png', 'mimeType': 'image/png', 'buffer': png(300, 300)}); pg.wait_for_function("document.querySelector('#sxf-upst').textContent.includes('Storage Rules')", timeout=8000)
    ok('Ditolak Storage Rules' in p.txt('#sxf-upst') and pg.input_value('#sxf-images') == '', 'admin/unggah: Storage menolak (unauthorized) -> pesan jelas tentang Rules; tidak ada rujukan gambar ditambahkan (gagal tertutup)')
    pg.evaluate("window.__STUB.upFail=null"); pg.set_input_files('#sxf-file', {'name': 'ok.png', 'mimeType': 'image/png', 'buffer': png(300, 300)}); pg.wait_for_function("document.querySelector('#sxf-upst').textContent.includes('terunggah')", timeout=8000)
    u = pg.evaluate('window.__STUB.uploads'); ref = pg.input_value('#sxf-images').strip()
    ok(len(u) == 1 and re.fullmatch(r'storeImages/N[A-Za-z0-9_-]{11}/[A-Za-z0-9_-]{20}\.jpg', u[0]['p']) and u[0]['type'] == 'image/jpeg' and 0 < u[0]['size'] < 1.6e6, f'admin/unggah: sukses — path acak storeImages/<folder>/<20 acak>.jpg, tipe image/jpeg, ukuran {u[0]["size"] if u else "?"} B')
    ok(ref == 'storage:' + u[0]['p'], 'admin/unggah: yang masuk ke produk hanya RUJUKAN path (storage:…), bukan URL bertoken'); pg.wait_for_selector('#sxf-pv img[src^="https://firebasestorage.googleapis.com/"]', timeout=5000); ok(True, 'admin/unggah: pratinjau memuat gambar lewat getDownloadURL'); pg.evaluate("document.getElementById('sxf-file').parentElement.scrollIntoView({block:'center'})"); pg.wait_for_timeout(200); p.shot('13-admin-unggah')
    pg.click('#sxf-save'); pg.wait_for_selector('.sx-adrow', timeout=6000); gim = [x for x in E.asu('e2e-x', {'action': 'adminList'}, 'ADMIN')['items'] if x['name'] == 'UJI Gambar'][0]
    ok(gim['images'] == [ref] and not (pg.evaluate('window.__STUB.deletes') or []), 'admin/unggah: produk tersimpan dengan rujukan gambar; berkas yang dipakai TIDAK dihapus')
    adm_id = gim['id']; pg.click(f'[data-act=adm-st][data-id="{adm_id}"][data-to=published]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_timeout(500)
    to_market(p); pg.wait_for_selector('#sx-res .sx-grid'); pg.wait_for_selector('.sx-img img[src^="https://firebasestorage.googleapis.com/"]', timeout=6000); ok(len(p.imgs) >= 1, 'admin/unggah: katalog menampilkan gambar Storage (rujukan -> URL diminta klien per sesi)')
    to_home(p); adm_open_form(p); ok(pg.locator('[data-act=adm-up]').count() == 1, 'admin/unggah: tombol unggah TETAP ada setelah katalog dimuat ulang (publikasi memicu muat ulang; bendera upload tidak hilang)'); pg.set_input_files('#sxf-file', {'name': 'dua.png', 'mimeType': 'image/png', 'buffer': png(260, 260)}); pg.wait_for_function("document.querySelector('#sxf-upst').textContent.includes('terunggah')", timeout=8000)
    ref2 = 'storage:' + pg.evaluate('window.__STUB.uploads')[-1]['p']; pg.click('#sxf-form [data-act=back], .sx-fm [data-act=back]'); pg.wait_for_timeout(600)
    ok(ref2[8:] in (pg.evaluate('window.__STUB.deletes') or []), 'admin/unggah: Batal setelah unggah -> berkas yatim DIHAPUS dari Storage (tidak menumpuk)'); p.clean('admin/unggah'); p.close()
    # --- member tidak punya akses admin
    E.ctl(user={'uid': 'u-mem', 'role': 'MEMBER'}); p = P(E, b, 'u-mem', 'MEMBER'); pg = p.pg; p.store('.sx-ban'); ok(pg.locator('[data-act=admin]').count() == 0 and pg.locator('[data-act=adm-new]').count() == 0, 'admin/akses: member tidak melihat menu admin')
    r = p.api({'action': 'adminSave', 'key': key(), 'product': {'name': 'UJI Retas', 'category': 'ea', 'fulfillment': 'digital'}}); ok(r['status'] == 403 and E.get('/__state')['catalog'] == 2, 'admin/akses: member memanggil adminSave langsung -> 403, katalog tidak berubah')
    p.close()
    # --- pesanan masuk
    E.ctl(reset=True, user={'uid': 'u-adm', 'role': 'ADMIN', 'name': 'Admin Uji'}, flag='1', upload=None); ids = seed_fx(); K = ids['kaos']['id']; kv = {v['label']: v['id'] for v in ids['kaos']['variants']}
    o1 = order_as('u-buy', [L(K, 2, kv['M'])], 200000, SHIP)['order']; st0 = next(v for v in E.raw('storeCatalog/' + K)['variants'] if v['id'] == kv['M'])['stock']
    p = P(E, b, 'u-adm', 'ADMIN'); pg = p.pg; p.store('.sx-ban'); pg.click('[data-act=admin]'); pg.wait_for_selector('.sx-adrow'); pg.click('[data-act=ad-orders]'); pg.wait_for_selector('.sx-oc', timeout=5000); t = p.txt()
    ok(o1['no'] in t and 'Pembeli:' in t and 'Menunggu Pembayaran' in t and '081234567890' not in t and 'Jl. Uji Coba' not in t, 'admin/pesanan: daftar pesanan masuk (nomor, pembeli, status) tanpa telepon/alamat'); p.shot('14-admin-pesanan')
    pg.click('.sx-oc'); pg.wait_for_selector('.sx-ohd'); t = p.txt(); ok('Jl. Uji Coba' in t and '081234567890' in t and 'u-buy' in t, 'admin/pesanan: detail memuat alamat & telepon & UID pembeli')
    pg.click('[data-act=pa-cancel]'); pg.wait_for_selector('.sx-ov #sx-ask'); pg.fill('#sx-ask', 'Alasan uji admin'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Alasan uji admin')", timeout=6000)
    od = E.raw('storeOrders/' + o1['id']); st1 = next(v for v in E.raw('storeCatalog/' + K)['variants'] if v['id'] == kv['M'])['stock']
    ok(od['status'] == 'cancelled' and od['cancel']['by'] == 'admin' and od['cancel']['reason'] == 'Alasan uji admin' and st1 == st0 + 2, f'admin/pesanan: batal oleh admin -> status cancelled, alasan tersimpan, stok dikembalikan ({st0}->{st1})')
    ok(any(a.get('action') == 'store.order.cancel' and a.get('by') == 'u-adm' for a in E.state()['audit']), 'admin/pesanan: pembatalan tercatat di audit'); r = E.asu('u-buy', {'action': 'order', 'id': o1['id']}); ok('Alasan uji admin' in json.dumps(r) and r['order']['cancel']['by'] == 'admin', 'admin/pesanan: pembeli melihat status Dibatalkan + alasan'); p.clean('admin/pesanan'); p.close()

# ====================================================================== TATA LETAK
def t_layout(b):
    E.ctl(reset=True, user={'uid': 'u-lay', 'role': 'MEMBER'}, flag='1', upload='1'); ids = seed_fx(); K, T = ids['kaos']['id'], ids['term']['id']; kv = {v['label']: v['id'] for v in ids['kaos']['variants']}
    xs = E.seed([{'name': 'UJI-Panjang-Tanpa-Spasi-Untuk-Menguji-Pemotongan-Teks-Di-Keranjang-Pesanan-X', 'category': 'ea', 'priceIdr': 1250000, 'publish': True}])[0]
    order_as('u-lay', [L(T)], 150000); order_as('u-lay', [L(K, 1, kv['S'])], 90000, SHIP)
    lines = [{'pid': K, 'vid': kv['M'], 'qty': 2, 'seen': 100000}, {'pid': T, 'vid': None, 'qty': 1, 'seen': 140000}, {'pid': xs['id'], 'vid': None, 'qty': 1, 'seen': 1250000}]
    for w in (360, 390, 430, 768):
        tag = f'layout3/{w}px'; E.ctl(user={'uid': 'u-lay', 'role': 'MEMBER'}); p = P(E, b, 'u-lay', 'MEMBER', w=w, h=800 if w < 760 else 900); pg = p.pg; p.store('.sx-ban')
        pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", ['msfx_st_cart_v1:u-lay', lines]); p.reload(); p.store('.sx-ban')
        def chk(nm, scroll=False):
            pg.wait_for_timeout(450); m = metrics(pg)
            ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and m['pg'] <= m['pgw'], f'{tag}/{nm}: tanpa scroll horizontal (dok {m["doc"]}/{m["iw"]}, area {m["sc"]}/{m["scw"]})')
            ok(not m['bad'] and m['n'] >= 2, f'{tag}/{nm}: semua target sentuh ≥ 44×44 px ({m["n"]} elemen) {m["bad"][:4]}')
            if scroll: c = covered(pg); ok(c['lastBottom'] <= c['scBottom'] + 1 and c['scBottom'] <= c['navTop'] + 1, f'{tag}/{nm}: konten terakhir bisa digulir ke atas bilah navigasi ({c["lastBottom"]:.0f} ≤ {c["navTop"]:.0f})')
        pg.click('[data-act=all]'); pg.wait_for_selector('#sx-q'); pg.fill('#sx-q', 'uji kaos'); pg.wait_for_timeout(400); pg.click('.sx-open'); pg.wait_for_selector('.sx-vars'); pg.wait_for_timeout(300); chk('detail-varian', True)
        open_cart(p); chk('keranjang', True); pg.wait_for_selector('[data-act=c-checkout]:not([disabled])', timeout=5000); to_checkout(p); chk('checkout', True)
        pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(200); pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(200); pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(200)
        if pg.locator('.sx-ban').count() == 0: pg.click('.sx-top [data-act=back]'); pg.wait_for_selector('.sx-ban', timeout=3000)
        pg.click('[data-act=orders]'); pg.wait_for_selector('.sx-oc'); chk('pesanan-saya', True); pg.click('.sx-oc >> nth=1'); pg.wait_for_selector('.sx-ohd'); chk('detail-pesanan', True)
        p.clean(tag); p.close()
    E.ctl(user={'uid': 'u-ladm', 'role': 'ADMIN'}); order_as('u-lay', [L(T)], 150000)
    for w in (360, 390, 430, 768):
        tag = f'layout3/{w}px'; p = P(E, b, 'u-ladm', 'ADMIN', w=w, h=800 if w < 760 else 900); pg = p.pg; p.store('.sx-ban'); adm_open_form(p)
        pg.click('[data-act=adm-vadd]'); pg.click('[data-act=adm-vadd]'); pg.fill('#sxf-vl-0', 'Varian A dengan label cukup panjang untuk uji'); pg.wait_for_timeout(300); m = metrics(pg)
        ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and not m['bad'], f'{tag}/admin-form-varian+unggah: tanpa overflow & target sentuh ≥ 44px {m["bad"][:4]}')
        pg.click('.sx-fm [data-act=back]'); pg.wait_for_timeout(300); pg.click('[data-act=ad-orders]'); pg.wait_for_selector('.sx-oc', timeout=5000); pg.wait_for_timeout(300); m = metrics(pg)
        ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and not m['bad'], f'{tag}/admin-pesanan: tanpa overflow & target sentuh ≥ 44px {m["bad"][:4]}'); p.clean(tag + '/admin'); p.close()

TESTS = [('detail', t_detail), ('cart', t_cart), ('states', t_states), ('checkout', t_checkout), ('orders', t_orders), ('admin', t_admin), ('layout', t_layout)]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, fn in TESTS:
            if name not in ONLY: continue
            print(f'--- {name} ---', flush=True)
            try: fn(b)
            except Exception as e:
                ok(False, f'{name}: EXCEPTION {type(e).__name__}: {str(e)[:400]}'); traceback.print_exc(limit=4)
        b.close()
finally:
    E.stop()
sys.exit(1 if E.summary() else 0)
