# Tes MOBILE (EMULASI) MSFX Store v47.1: profil perangkat iPhone & Android (UA, DPR, layar sentuh, viewport) dijalankan di CHROMIUM — checkout, unggah bukti transfer
# (PNG tangkapan layar, JPEG foto kamera 12 MP, WebP, berkas buruk), navigasi tab, orientasi lanskap, verifikasi admin di ponsel, tata letak & target sentuh.
# Jalankan dari root project: python3 tests/store-mobile-ui.test.py   ONLY=flow,upload,layout,admin,nav,probe   SHOTS=1 -> tests/store/shots5/
# >>> INI BUKAN iPhone Safari/WebView/APK NYATA. Mesin render = Chromium (bukan WebKit), tidak ada papan ketik virtual, kamera, pustaka foto, HEIC, safe-area notch, gestur geser-kembali, atau
# >>> pembatasan memori iOS. Hasil: bukti perilaku KODE KLIEN di viewport/sentuh/UA perangkat; perangkat nyata tetap NOT TESTED (lihat STAGING-RUNBOOK-v47.1.md, bagian D6).
import base64, io, os, sys, time, traceback
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import stui
from stui import Env, P, metrics, covered
from playwright.sync_api import sync_playwright
import numpy as np
from PIL import Image
stui.SHOT_DIR = os.path.join(stui.ROOT, 'tests', 'store', 'shots5'); os.makedirs(stui.SHOT_DIR, exist_ok=True)
ONLY = set((os.environ.get('ONLY') or 'flow,upload,layout,admin,nav,probe').split(','))
E = Env(); ok = E.ok
_k = [0]
def key(): _k[0] += 1; return f'e2e47m-key-{_k[0]}-{int(time.time()*1000)%100000}'
FOUNDER, ADM = 'e2e-founder', 'e2e-adm47m'
SHIP = {'name': 'Penerima Uji', 'phone': '081234567890', 'address': 'Jl. Uji Coba No. 1, RT 01/RW 02', 'city': 'Kota Uji', 'postal': '12345'}

# ---- fixture gambar (sintetis; BUKAN dokumen nyata) ----
_rng = np.random.default_rng(7)
def _shot(w, h):
    a = np.full((h, w, 3), 245, np.uint8)
    for i in range(0, h, 90): a[i:i + 40, 60:w - 60] = _rng.integers(20, 200, (min(40, h - i), w - 120, 3), dtype=np.uint8)
    return Image.fromarray(a)
def _enc(im, fmt, **kw): b = io.BytesIO(); im.save(b, fmt, **kw); return b.getvalue()
IMGS = {}
def fixture(kind):
    if kind in IMGS: return IMGS[kind]
    if kind == 'png-screenshot': d = _enc(_shot(1170, 2532), 'PNG'); n = 'screenshot.png'; m = 'image/png'
    elif kind == 'jpeg-camera':
        x = np.linspace(0, 255, 4032, dtype=np.uint8)[None, :, None] * np.ones((3024, 1, 3), np.uint8)
        x = (x.astype(np.int16) + _rng.integers(-14, 14, (3024, 4032, 3))).clip(0, 255).astype(np.uint8); d = _enc(Image.fromarray(x), 'JPEG', quality=88); n = 'IMG_0001.JPG'; m = 'image/jpeg'
    elif kind == 'webp': d = _enc(_shot(1080, 1920), 'WEBP', quality=80); n = 'bukti.webp'; m = 'image/webp'
    elif kind == 'tiny': d = _enc(Image.new('RGB', (100, 100), (200, 30, 30)), 'PNG'); n = 'kecil.png'; m = 'image/png'
    elif kind == 'heic': d = b'\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic' + os.urandom(4000); n = 'IMG_0002.HEIC'; m = 'image/heic'
    elif kind == 'text-as-jpg': d = b'ini bukan gambar sama sekali' * 200; n = 'bukti.jpg'; m = 'image/jpeg'
    elif kind == 'huge': d = b'\x89PNG\r\n\x1a\n' + b'\x00' * (13 * 1024 * 1024); n = 'besar.png'; m = 'image/png'
    else: raise KeyError(kind)
    IMGS[kind] = {'name': n, 'mimeType': m, 'buffer': d}; return IMGS[kind]

def setup(ship=True):
    E.ctl(reset=True, bare=False, user={'uid': 'u-buy', 'role': 'MEMBER'}, flag='1', upload=None, payship={'pay': True, 'ship': True} if ship else None)
    out = E.seed([{'name': 'UJI Kaos Mobile', 'category': 'merch', 'fulfillment': 'physical', 'priceIdr': 100000, 'stock': 30, 'maxQty': 5, 'publish': True},
                  {'name': 'UJI Terminal Mobile', 'category': 'terminal', 'fulfillment': 'digital', 'priceIdr': 150000, 'publish': True}])
    assert all('id' in x for x in out), out; return {'kaos': out[0]['id'], 'term': out[1]['id']}
def order_api(uid, lines, total, ship=False):
    b = {'action': 'orderCreate', 'key': key(), 'lines': lines, 'expectTotal': total}
    if ship: b['ship'] = SHIP; b['shipOpt'] = 's1'
    r = E.asu(uid, b); assert r.get('ok'), r; return r['order']
def L(pid, qty=1): return {'pid': pid, 'vid': None, 'qty': qty, 'seen': None}
def doc(oid): return E.raw('storeOrders/' + oid)
def goto_orders(p): p.pg.tap('[data-act=orders]'); p.pg.wait_for_selector('.sx-oc, .sx-state', timeout=6000); p.pg.wait_for_timeout(200)
def open_order(p, idx=0): p.pg.tap(f'.sx-oc >> nth={idx}'); p.pg.wait_for_selector('.sx-ohd', timeout=6000); p.pg.wait_for_timeout(300)
def adm_orders(p):
    pg = p.pg; pg.tap('[data-act=admin]'); pg.wait_for_selector('.sx-adrow, .sx-state, [data-act=ad-orders]', timeout=6000); pg.tap('[data-act=ad-orders]'); pg.wait_for_selector('.sx-oc, .sx-state', timeout=6000); pg.wait_for_timeout(250)
def posts_of(p, action): return [q for q in p.posts if q.get('action') == action]
def screen_ok(tag, p, who, scroll=True):
    m = metrics(p.pg); w = m['iw']
    ok(m['doc'] <= w and m['sc'] <= m['scw'] + 1 and m['pg'] <= m['pgw'] + 1, f'{tag}/{who}: tanpa gulir horizontal (doc {m["doc"]}/{w}, konten {m["pg"]}/{m["pgw"]})')
    ok(not m['bad'], f'{tag}/{who}: semua target sentuh >= 44px ({m["bad"][:3]})')
    if scroll: c = covered(p.pg); ok(c['lastBottom'] <= c['scBottom'] + 1 and c['scBottom'] <= c['navTop'] + 1, f'{tag}/{who}: konten terakhir terjangkau di atas bilah navigasi (ujung {round(c["lastBottom"])}, area {round(c["scBottom"])}, nav {round(c["navTop"])})')

DEVICES = ['iPhone SE', 'iPhone 13', 'iPhone 13 landscape', 'Pixel 7', 'Galaxy S5', 'Galaxy S24']
def ctx_of(pw, name, **extra): d = dict(pw.devices[name]); d.update(extra); return d

# ====================================================================== ALUR LENGKAP per perangkat
def t_flow(b, pw):
    for name in ('iPhone 13', 'Pixel 7', 'iPhone SE'):
        ids = setup(); p = P(E, b, 'u-buy', 'MEMBER', ctx=ctx_of(pw, name)); pg = p.pg; tag = f'flow[{name}]'
        ua = pg.evaluate('navigator.userAgent'); ok(('iPhone' in ua) == name.startswith('iPhone') and pg.evaluate("matchMedia('(pointer:coarse)').matches"), f'{tag}/profil: UA {"iPhone" if name.startswith("iPhone") else "Android"} + pointer:coarse aktif')
        # keranjang -> checkout fisik lewat UI sentuh
        pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", [f'msfx_st_cart_v1:u-buy', [L(ids['kaos'], 2)]]); p.reload(); p.store('.sx-ban')
        pg.tap('.sx-top [data-act=cart]'); pg.wait_for_selector('.sx-cl', timeout=5000); pg.wait_for_timeout(500); screen_ok(tag, p, 'keranjang')
        pg.wait_for_selector('[data-act=c-checkout]:not([disabled])', timeout=5000); pg.tap('[data-act=c-checkout]'); pg.wait_for_selector('#sxc', timeout=5000); pg.wait_for_timeout(250)
        for k, v in SHIP.items(): pg.fill(f'#sxc-{k}', v)
        pg.tap('.sx-rd >> nth=0'); pg.wait_for_timeout(200); screen_ok(tag, p, 'checkout')
        pg.tap('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=8000); pg.wait_for_timeout(300); oid = max((i.split('/')[-1] for i in E.state()['orderIds']), key=lambda i: doc(i).get('createdAt') or 0)
        ok(doc(oid)['status'] == 'pending_payment' and doc(oid)['payTo']['number'] == '0123456789', f'{tag}/pesanan: dibuat lewat sentuh; status menunggu pembayaran; snapshot rekening FIXTURE')
        screen_ok(tag, p, 'detail-pesanan'); p.shot(f'{name.replace(" ", "")}-detail')
        # unggah bukti: tangkapan layar PNG besar -> diperkecil di perangkat -> terkirim
        pg.set_input_files('#sxp-file', fixture('png-screenshot')); pg.wait_for_selector('.sx-sel', timeout=15000); screen_ok(tag, p, 'pratinjau-bukti', scroll=False)
        pg.tap('[data-act=p-send]'); pg.wait_for_selector('.sx-pay.wait', timeout=20000)
        sent = posts_of(p, 'proofSubmit'); ok(len(sent) == 1, f'{tag}/kirim: tepat 1 permintaan proofSubmit')
        raw = base64.b64decode(sent[0]['image']); ok(raw[:3] == b'\xff\xd8\xff' and raw[-2:] == b'\xff\xd9', f'{tag}/jpeg: gambar yang dikirim adalah JPEG utuh (SOI + EOI) — hasil olahan perangkat dari PNG {len(fixture("png-screenshot")["buffer"])//1024} KB')
        ok(len(raw) <= 410 * 1024 and len(sent[0]['image']) < 660000, f'{tag}/ukuran: {len(raw)//1024} KB (<= ±400 KB), badan base64 {len(sent[0]["image"])//1024} KB (< batas 660000 B)')
        d = doc(oid); ok(d['status'] == 'awaiting_verification' and 'terverifikasi' not in p.txt('.sx-pay.wait').lower().replace('menunggu verifikasi', ''), f'{tag}/status: Menunggu Verifikasi (bukan Dibayar); server mengonfirmasi awaiting_verification')
        screen_ok(tag, p, 'menunggu-verifikasi'); p.shot(f'{name.replace(" ", "")}-menunggu')
        p.clean(tag); p.close()

# ====================================================================== UNGGAHAN: format & kasus buruk
def t_upload(b, pw):
    ids = setup(); name = 'iPhone 13'; tag = f'upload[{name}]'
    good = [('png-screenshot', 'PNG tangkapan layar 1170x2532'), ('jpeg-camera', 'JPEG kamera 12 MP 4032x3024'), ('webp', 'WebP 1080x1920')]
    oids = [order_api('u-buy', [L(ids['term'])], 150000)['id'] for _ in range(3)]
    p = P(E, b, 'u-buy', 'MEMBER', ctx=ctx_of(pw, name)); pg = p.pg; p.store('.sx-ban'); goto_orders(p)
    for i, (kind, label) in enumerate(good):
        goto_orders(p) if pg.locator('.sx-oc').count() == 0 else None
        pg.evaluate("document.getElementById('sx-sc').scrollTop=0")
        # pesanan ke-i dari daftar terbaru: cari yang masih pending_payment
        pg.tap('.sx-oc >> nth=' + str(i) if pg.locator('.sx-oc').count() > i else '.sx-oc >> nth=0'); pg.wait_for_selector('.sx-ohd', timeout=6000); pg.wait_for_timeout(250)
        if pg.locator('#sxp-file').count() == 0: pg.go_back() if False else None; goto_orders(p); pg.tap('.sx-oc >> nth=0'); pg.wait_for_selector('.sx-ohd'); pg.wait_for_timeout(250)
        pg.set_input_files('#sxp-file', fixture(kind)); pg.wait_for_selector('.sx-sel', timeout=20000); pg.tap('[data-act=p-send]'); pg.wait_for_selector('.sx-pay.wait', timeout=25000)
        n = len(posts_of(p, 'proofSubmit')); raw = base64.b64decode(posts_of(p, 'proofSubmit')[-1]['image'])
        ok(raw[:3] == b'\xff\xd8\xff' and raw[-2:] == b'\xff\xd9' and len(raw) <= 410 * 1024, f'{tag}/{label}: diterima & dikirim sebagai JPEG utuh {len(raw)//1024} KB')
        pg.tap('[data-act=back]') if pg.locator('[data-act=back]').count() else None; pg.wait_for_timeout(200); goto_orders(p) if pg.locator('.sx-oc').count() == 0 else None
    done = sum(1 for o in oids if doc(o)['status'] == 'awaiting_verification'); ok(done == 3, f'{tag}/server: 3 bukti (PNG, JPEG kamera, WebP) tercatat pada 3 pesanan berbeda ({done}/3)')
    p.clean(tag + '/baik'); p.close()
    # kasus buruk: pesan galat jelas dalam bahasa Indonesia, tombol kirim tetap mati, TIDAK ada permintaan ke server
    oid = order_api('u-buy', [L(ids['term'])], 150000)['id']
    bad = [('tiny', 'terlalu kecil', 'gambar 100x100'), ('heic', 'Hanya gambar JPEG, PNG, atau WebP', 'HEIC (isi bukan JPEG/PNG/WebP)'), ('text-as-jpg', 'Hanya gambar JPEG, PNG, atau WebP', 'teks bernama .jpg'), ('huge', 'terlalu besar', 'berkas 13 MB')]
    p = P(E, b, 'u-buy', 'MEMBER', ctx=ctx_of(pw, name)); pg = p.pg; p.store('.sx-ban'); goto_orders(p); open_order(p)
    for kind, expect, label in bad:
        # Berkas divalidasi di perangkat SAAT "Kirim Bukti Transfer" diketuk (pratinjau muncul lebih dulu); galat harus jelas dan tidak ada permintaan ke server.
        before = len(posts_of(p, 'proofSubmit')); pg.set_input_files('#sxp-file', fixture(kind)); pg.wait_for_selector('[data-act=p-send]:not([disabled])', timeout=6000); pg.tap('[data-act=p-send]'); pg.wait_for_selector('.sx-upb .sx-note.warn[role=alert]', timeout=8000); pg.wait_for_timeout(300)
        t = p.txt('.sx-upb')
        ok(expect in t and len(posts_of(p, 'proofSubmit')) == before, f'{tag}/{label}: ditolak di perangkat saat kirim, pesan jelas ("{expect}"), tanpa permintaan ke server')
    ok(doc(oid)['status'] == 'pending_payment' and E.state().get('counts', {}).get('storeProofs', 0) == 0 if isinstance(E.state(), dict) and 'counts' in E.state() else doc(oid)['status'] == 'pending_payment', f'{tag}/server: pesanan tetap menunggu pembayaran setelah semua berkas buruk ditolak')
    p.clean(tag + '/buruk'); p.close()

# ====================================================================== TATA LETAK per perangkat
def t_layout(b, pw):
    ids = setup(); o1 = order_api('u-buy', [L(ids['kaos'], 2)], 2 * 100000 + 15000, ship=True)
    for name in DEVICES:
        tag = f'layout[{name}]'; p = P(E, b, 'u-buy', 'MEMBER', ctx=ctx_of(pw, name)); pg = p.pg; p.store('.sx-ban'); screen_ok(tag, p, 'beranda-store')
        goto_orders(p); screen_ok(tag, p, 'daftar-pesanan'); open_order(p); screen_ok(tag, p, 'detail-pesanan')
        ok('Transfer ke Rekening BCA' in p.txt() and 'REKENING UJI MSFX' in p.txt() and pg.locator('[data-act=p-pick]').count() == 1, f'{tag}/konten: instruksi transfer + tombol pilih bukti tampil lengkap')
        p.shot(f'{name.replace(" ", "")}-layout'); p.clean(tag); p.close()

# ====================================================================== ADMIN di ponsel
def t_admin(b, pw):
    ids = setup(); o = order_api('u-buy', [L(ids['term'])], 150000)
    buyer = P(E, b, 'u-buy', 'MEMBER', ctx=ctx_of(pw, 'Pixel 7')); bp = buyer.pg; buyer.store('.sx-ban'); goto_orders(buyer); open_order(buyer)
    bp.set_input_files('#sxp-file', fixture('jpeg-camera')); bp.wait_for_selector('.sx-sel', timeout=20000); bp.tap('[data-act=p-send]'); bp.wait_for_selector('.sx-pay.wait', timeout=25000); buyer.close()
    E.ctl(user={'uid': ADM, 'role': 'ADMIN'}); a = P(E, b, ADM, 'ADMIN', ctx=ctx_of(pw, 'iPhone 13')); pg = a.pg; a.store('.sx-ban'); adm_orders(a); screen_ok('admin[iPhone 13]', a, 'daftar-admin')
    pg.tap('[data-act=ao-flt][data-v=awaiting_verification]') if pg.locator('[data-act=ao-flt][data-v=awaiting_verification]').count() else None; pg.wait_for_timeout(300)
    pg.tap('.sx-oc >> nth=0'); pg.wait_for_selector('.sx-ohd', timeout=6000); pg.wait_for_selector('[data-act=pa-approve]', timeout=8000); pg.wait_for_timeout(600)
    screen_ok('admin[iPhone 13]', a, 'verifikasi'); a.shot('iPhone13-admin-verifikasi')
    pg.fill('#sxa-recv', '150000'); pg.tap('[data-act=pa-approve]'); pg.wait_for_selector('.sx-ov', timeout=4000); pg.tap('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Dibayar')", timeout=8000)
    ok(doc(o['id'])['status'] == 'paid', 'admin[iPhone 13]/setujui: admin menyetujui lewat sentuh di ponsel -> status paid (server)')
    a.clean('admin[iPhone 13]'); a.close()

# ====================================================================== NAVIGASI antar tab
def t_nav(b, pw):
    ids = setup(); o = order_api('u-buy', [L(ids['term'])], 150000)
    for name in ('iPhone 13', 'Pixel 7'):
        tag = f'nav[{name}]'; p = P(E, b, 'u-buy', 'MEMBER', ctx=ctx_of(pw, name)); pg = p.pg; p.store('.sx-ban'); goto_orders(p); open_order(p)
        tabs = pg.eval_on_selector_all('#bnav [data-tab]', 'e=>e.map(x=>x.dataset.tab)'); ok('store' in tabs and len(tabs) >= 3, f'{tag}/tab: bilah navigasi punya Store + tab lain {tabs}')
        # P2: 'terminal' dikecualikan — membukanya memanggil identity bridge
        # yang tidak di-stub oleh harness Store ini, dan yang diuji di sini
        # adalah "navigasi Store tetap berfungsi", bukan alur Terminal
        # (itu ada di tests/p2-nav-ui.test.py). Nama tab juga di-dedupe karena
        # Pribadi & Room sama-sama ber-data-tab="chats".
        cand = []
        for t in tabs:
            if t not in ('store', 'terminal') and t not in cand: cand.append(t)
        for tname in cand[:3]:
            sel = '#bnav [data-tab=chats][data-nseg=dm]' if tname == 'chats' else f'#bnav [data-tab={tname}]'
            pg.tap(sel); pg.wait_for_timeout(400); ok(p.tab() == tname, f'{tag}/pindah: tab "{tname}" aktif')
        pg.tap('#bnav [data-tab=store]'); pg.wait_for_selector('.sx .sx-pg, .sx .sx-ohd, .sx .sx-ban', timeout=6000); ok(p.tab() == 'store', f'{tag}/kembali: tab Store aktif lagi tanpa layar kosong')
        goto_orders(p) if pg.locator('.sx-oc').count() == 0 and pg.locator('[data-act=orders]').count() else None; ok(pg.locator('.sx-oc, .sx-ohd, .sx-ban').count() > 0, f'{tag}/isi: Store menampilkan konten (bukan blank)')
        # tombol Kembali dalam aplikasi
        open_order(p) if pg.locator('.sx-oc').count() else None; pg.tap('[data-act=back]') if pg.locator('[data-act=back]').count() else None; pg.wait_for_timeout(300)
        ok(pg.locator('.sx-oc, .sx-state, .sx-pg').count() > 0, f'{tag}/kembali-app: tombol Kembali di app membawa ke daftar')
        # tombol Back PERANGKAT / gestur geser-kembali (v48: dikoreksi — Store memakai riwayat aplikasi lewat MSFX_STX.push/back; di v47.1 pengamatan ini keliru karena dicek SETELAH kembali ke akar)
        goto_orders(p) if pg.locator('.sx-oc').count() == 0 and pg.locator('[data-act=orders]').count() else None
        open_order(p) if pg.locator('.sx-oc').count() else None
        deep = pg.evaluate("window.MSFX_ST && window.MSFX_ST.deep()"); st0 = pg.evaluate("history.state && history.state.msfxChat || 0")
        ok(deep is True and st0 == 1, f'{tag}/riwayat: layar dalam Store (detail pesanan) mendorong SATU entri riwayat aplikasi (deep={deep}, msfxChat={st0})')
        pg.go_back(); pg.wait_for_timeout(500)
        ok(pg.locator('.sx-ohd').count() == 0 and pg.locator('.sx-oc').count() > 0 and p.tab() == 'store', f'{tag}/back-perangkat-1: go_back() menutup detail pesanan dan kembali ke DAFTAR pesanan (bukan keluar dari aplikasi) — Chromium; perangkat nyata NOT TESTED')
        pg.go_back(); pg.wait_for_timeout(500)
        ok(pg.evaluate("window.MSFX_ST.deep()") is False and pg.locator('.sx-ban').count() > 0 and p.tab() == 'store', f'{tag}/back-perangkat-2: go_back() kedua kembali ke beranda Store (satu entri riwayat per lapisan Store, dipasang ulang selama masih ada layar dalam)')
        p.clean(tag); p.close()

# ====================================================================== PROBE PERANGKAT (tools/device-probe.html)
def t_probe(b, pw):
    import json as _j
    setup()
    for name in ('iPhone 13', 'Pixel 7'):
        tag = f'probe[{name}]'; ctx = b.new_context(**ctx_of(pw, name)); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(E.BASE + '/tools/device-probe.html'); pg.wait_for_selector('#run'); pg.tap('#run'); pg.wait_for_function("document.getElementById('out').textContent.includes('version.json')", timeout=8000)
        r = _j.loads(pg.inner_text('#out')); c = r['cek']
        ok(c['fungsi Store tanpa login']['nilai'].startswith('HTTP 401') and c['fungsi Store tanpa login']['status'] == 'ok', f'{tag}/fungsi: Store tanpa login dijawab 401 ({c["fungsi Store tanpa login"]["nilai"]})')
        ok(('iPhone' in c['userAgent']['nilai']) == name.startswith('iPhone') and 'coarse=true' in c['sentuh']['nilai'], f'{tag}/lingkungan: UA + sentuh terbaca')
        pg.set_input_files('#f', fixture('png-screenshot')); pg.wait_for_function("JSON.parse(document.getElementById('out').textContent).gambar.length>=1", timeout=20000)
        g = _j.loads(pg.inner_text('#out'))['gambar'][-1]; ok(g['status'] == 'OK' and g['jpegUtuh'] is True and g['isi'] == 'png', f'{tag}/gambar-baik: PNG tangkapan layar -> JPEG utuh ({g.get("hasil")})')
        pg.set_input_files('#f', fixture('heic')); pg.wait_for_function("JSON.parse(document.getElementById('out').textContent).gambar.length>=2", timeout=20000)
        g = _j.loads(pg.inner_text('#out'))['gambar'][-1]; ok('HEIC' in g['isi'] and g['status'] == 'GAGAL', f'{tag}/gambar-HEIC: terdeteksi sebagai HEIC dan dilaporkan GAGAL ({g.get("isi")})')
        ok(not errs, f'{tag}: tidak ada pageerror {errs[:2]}'); ctx.close()

TESTS = [('flow', t_flow), ('upload', t_upload), ('layout', t_layout), ('admin', t_admin), ('nav', t_nav), ('probe', t_probe)]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, fn in TESTS:
            if name not in ONLY: continue
            print(f'--- {name} ---', flush=True)
            try: fn(b, pw)
            except Exception as e:
                ok(False, f'{name}: EXCEPTION {type(e).__name__}: {str(e)[:600]}'); traceback.print_exc(limit=6)
        b.close()
finally:
    E.stop()
sys.exit(1 if E.summary() else 0)
