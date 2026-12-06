# Tes E2E BROWSER MSFX Store 2.0 (Stage 4): transfer manual BCA, unggah bukti, menunggu verifikasi, verifikasi admin (setujui/tolak), penyelesaian pesanan, kedaluwarsa,
# pengaturan rekening & ongkir, tata letak 360–1024 px, kejujuran teks (tanpa klaim verifikasi otomatis / tracking palsu).
# Jalankan dari root project: python3 tests/store-pay-ui.test.py   (butuh node, playwright + chromium).   ONLY=checkout,proof,admin,reject,expire,cancel,access,setup,honest,xss,layout   SHOTS=1 -> tests/store/shots4/
# index.html ASLI + store/* ASLI di Chromium. Firebase sisi KLIEN = TIRUAN (tests/helpers/fbstub.py). /.netlify/functions/store -> handler backend ASLI di atas Firestore TIRUAN (st-e2e-server.js).
# BUKAN Netlify, BUKAN Firestore/Storage sungguhan, BUKAN Security Rules, BUKAN iPhone/WebView sungguhan. Semua data = FIXTURE UJI. Rekening "0123456789 a.n. REKENING UJI MSFX" adalah FIXTURE, bukan rekening resmi.
import base64, json, os, random, re, struct, sys, time, traceback, zlib
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import stui
from stui import Env, P, metrics, covered
from playwright.sync_api import sync_playwright
stui.SHOT_DIR = os.path.join(stui.ROOT, 'tests', 'store', 'shots4'); os.makedirs(stui.SHOT_DIR, exist_ok=True)
ONLY = set((os.environ.get('ONLY') or 'checkout,proof,admin,reject,expire,cancel,access,setup,honest,xss,layout').split(','))
E = Env(); ok = E.ok
_k = [0]
def key(): _k[0] += 1; return f'e2e4-key-{_k[0]}-{int(time.time()*1000)%100000}'
FOUNDER, ADM = 'e2e-founder', 'e2e-adm4'
SHIP = {'name': 'Penerima Uji', 'phone': '081234567890', 'address': 'Jl. Uji Coba No. 1, RT 01/RW 02', 'city': 'Kota Uji', 'postal': '12345'}
ACC, ACCNAME = '0123456789', 'REKENING UJI MSFX'

def noisy_png(w, h, seed=1, amp=26):
    """PNG RGB gradien + derau deterministik: sulit dikompres sehingga JPEG hasil olahan klien mendekati batas 400 KB (menguji loop kualitas)."""
    r = random.Random(seed); raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            raw += bytes((max(0, min(255, c + r.randint(-amp, amp))) for c in (x * 255 // w, y * 255 // h, (x + y) * 255 // (w + h))))
    def chunk(t, d): c = struct.pack('>I', len(d)) + t + d; return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(raw), 6)) + chunk(b'IEND', b'')
IMG = {}
def img(seed, w=640, h=480):
    k = (seed, w, h)
    if k not in IMG: IMG[k] = noisy_png(w, h, seed)
    return {'name': f'bukti-{seed}.png', 'mimeType': 'image/png', 'buffer': IMG[k]}

def fx():
    return [{'name': 'UJI Kaos Bayar', 'category': 'merch', 'fulfillment': 'physical', 'priceIdr': 100000, 'stock': 5, 'maxQty': 5, 'publish': True},
            {'name': 'UJI Terminal Bayar', 'category': 'terminal', 'fulfillment': 'digital', 'priceIdr': 150000, 'publish': True},
            {'name': 'UJI Kelas Bayar', 'category': 'academy', 'fulfillment': 'service', 'priceIdr': 250000, 'publish': True}]
def setup(ship=None, bare=False, user=('u-buy', 'MEMBER')):
    r = E.ctl(reset=True, bare=bare, user={'uid': user[0], 'role': user[1]}, flag='1', upload=None, **({'payship': {'pay': True, 'ship': ship}} if ship else {}))
    if ship: assert (r.get('pay') or {}).get('ok') and (r.get('ship') or {}).get('ok'), f'setup fixture gagal: {r}'
    out = E.seed(fx()); assert all('id' in x for x in out), out
    return dict(zip(['kaos', 'term', 'kelas'], [x['id'] for x in out]))
def L(pid, qty=1): return {'pid': pid, 'vid': None, 'qty': qty, 'seen': None}
def shipcfg(): return E.asu(FOUNDER, {'action': 'adminShipCfg'}, 'FOUNDER')['cfg']['options']
def order_api(uid, lines, total, opt=None):
    b = {'action': 'orderCreate', 'key': key(), 'lines': lines, 'expectTotal': total}
    if opt: b['shipOpt'] = opt; b['ship'] = SHIP
    r = E.asu(uid, b); assert r.get('ok'), r; return r['order']
def doc(oid): return E.raw('storeOrders/' + oid)
def newest():
    """ID pesanan TERBARU (urutan daftar dokumen tiruan tidak dijamin = urutan dibuat)."""
    return max((i.split('/')[-1] for i in E.state()['orderIds']), key=lambda i: doc(i).get('createdAt') or 0)
def stock(pid): return E.raw('storeCatalog/' + pid)['stock']
def adm_call(body): return E.asu(ADM, dict(body, key=key()) if body['action'] in ('adminPayApprove', 'adminPayReject', 'adminOrderAdvance', 'adminOrderCancel', 'adminOrderReopen', 'adminReviewResolve', 'adminEntGrant', 'adminEntRevoke') else body, 'ADMIN')

def goto_orders(p):
    p.pg.click('[data-act=orders]'); p.pg.wait_for_selector('.sx-oc, .sx-state', timeout=6000); p.pg.wait_for_timeout(200)
def open_order(p, idx=0):
    p.pg.click(f'.sx-oc >> nth={idx}'); p.pg.wait_for_selector('.sx-ohd', timeout=6000); p.pg.wait_for_timeout(250)
def ui_order(p, lines, opt_label=None):
    """Membuat pesanan lewat UI sungguhan (keranjang lokal -> checkout -> Buat Pesanan)."""
    pg = p.pg; uid = p.uid
    pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", [f'msfx_st_cart_v1:{uid}', lines]); p.reload(); p.store('.sx-ban')
    pg.click('.sx-top [data-act=cart]'); pg.wait_for_selector('.sx-cl', timeout=5000); pg.wait_for_timeout(500)
    pg.wait_for_selector('[data-act=c-checkout]:not([disabled])', timeout=5000); pg.click('[data-act=c-checkout]'); pg.wait_for_selector('#sxc', timeout=5000); pg.wait_for_timeout(250)
    if pg.locator('#sxc-name').count():
        for k, v in SHIP.items(): pg.fill(f'#sxc-{k}', v)
        if opt_label: pg.click(f'.sx-rd:has-text("{opt_label}")')
    pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=8000); pg.wait_for_timeout(250)
def adm_orders(p):
    pg = p.pg; pg.click('[data-act=admin]'); pg.wait_for_selector('.sx-adrow, .sx-state, [data-act=ad-orders]', timeout=6000); pg.click('[data-act=ad-orders]'); pg.wait_for_selector('.sx-oc, .sx-state', timeout=6000); pg.wait_for_timeout(250)
def clip(p): return p.pg.evaluate('navigator.clipboard.readText()')
def top(p): p.pg.evaluate("document.getElementById('sx-sc').scrollTop=0"); p.pg.wait_for_timeout(150)
def mid(p, sel): p.pg.evaluate("s=>{const e=document.querySelector(s);if(e)e.scrollIntoView({block:'center'})}", sel); p.pg.wait_for_timeout(150)
def b64_of(p):
    x = [q for q in p.posts if q.get('action') == 'proofSubmit']; return x[-1]['image'] if x else ''
def rows_text(p): return p.txt('.sx-pg')
BAD_CLAIMS = re.compile(r'terverifikasi otomatis|otomatis terverifikasi|dibayar otomatis|lunas otomatis|pembayaran berhasil|pembayaran diterima otomatis|gratis ongkir|estimasi tiba|lacak paket|cek resi|jne|j&t|sicepat|anteraja|ninja|midtrans|xendit|qris|virtual account', re.I)

# ====================================================================== CHECKOUT: ongkir, total, rekening belum diatur
def t_checkout(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 15000, 'note': 'Fixture uji'}, {'label': 'UJI Kilat', 'feeIdr': 30000}])
    opts = shipcfg(); ok(len(opts) == 2 and opts[0]['id'] != opts[1]['id'], f'checkout/siap: 2 opsi ongkir dari admin (ID server {[o["id"] for o in opts]})')
    p = P(E, b, 'u-buy', 'MEMBER'); pg = p.pg; pg.evaluate("1"); p.store('.sx-ban')
    pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", ['msfx_st_cart_v1:u-buy', [{'pid': ids['kaos'], 'vid': None, 'qty': 2, 'seen': 100000}]]); p.reload(); p.store('.sx-ban')
    pg.click('.sx-top [data-act=cart]'); pg.wait_for_selector('.sx-cl', timeout=5000); pg.wait_for_timeout(500); t = p.txt()
    ok('Rp 200.000' in t and 'dipilih saat checkout' in t, 'checkout/keranjang: subtotal Rp 200.000; ongkir "dipilih saat checkout" (belum ditebak)')
    pg.click('[data-act=c-checkout]'); pg.wait_for_selector('#sxc'); pg.wait_for_timeout(300); t = p.txt()
    ok(pg.locator('.sx-rd').count() == 2 and pg.locator('.sx-rd input:checked').count() == 0, 'checkout/ongkir: 2 pilihan dari admin, TIDAK ada yang terpilih otomatis bila lebih dari satu')
    ok('Rp 15.000' in p.txt('.sx-rd >> nth=0') and 'Rp 30.000' in p.txt('.sx-rd >> nth=1') and 'belum dihitung' not in t, 'checkout/ongkir: tarif tampil persis seperti isian admin; tidak ada kalimat "belum dihitung"')
    n0 = len(E.calls('orderCreate'))
    for k, v in SHIP.items(): pg.fill(f'#sxc-{k}', v)
    pg.click('#sxc-go'); pg.wait_for_timeout(350)
    ok(len(E.calls('orderCreate')) == n0 and 'Pilih metode pengiriman' in p.txt('#sxce-opt'), 'checkout/ongkir: tanpa memilih metode -> galat di kolom, TIDAK ada permintaan ke server')
    pg.click('.sx-rd:has-text("UJI Kilat")'); pg.wait_for_timeout(200)
    ok('Rp 230.000' in p.txt('#sxc-sum') and 'Rp 30.000' in p.txt('#sxc-sum'), 'checkout/total: memilih Kilat -> ongkir Rp 30.000, total Rp 230.000 (subtotal + ongkir)')
    pg.click('.sx-rd:has-text("UJI Reguler")'); pg.wait_for_timeout(200); ok('Rp 215.000' in p.txt('#sxc-sum'), 'checkout/total: ganti ke Reguler -> total Rp 215.000')
    p.shot('01-checkout-ongkir')
    pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=8000); pg.wait_for_timeout(300); t = p.txt()
    po = [x for x in p.posts if x.get('action') == 'orderCreate'][-1]
    ok(po.get('shipOpt') == opts[0]['id'] and po['expectTotal'] == 215000 and 'ongkir' not in json.dumps(po).lower().replace('shipopt', ''), f'checkout/kirim: klien mengirim ID opsi ({po.get("shipOpt")}) + expectTotal; server yang menghitung')
    oid = newest(); d = doc(oid)
    ok(d['totalIdr'] == 215000 and d['subtotalIdr'] == 200000 and d['shippingIdr'] == 15000 and d['shipOpt']['label'] == 'UJI Reguler' and d['status'] == 'pending_payment', f'checkout/backend: total Rp 215.000 = 200.000 + ongkir 15.000, snapshot opsi, pending_payment')
    ok(d['payTo']['number'] == ACC and d['payTo']['name'] == ACCNAME and d['expiresAt'] - d['createdAt'] >= 24 * 3600 * 1000 - 5000 if isinstance(d.get('createdAt'), (int, float)) else d['payTo']['number'] == ACC, 'checkout/backend: snapshot rekening pada pesanan; batas bayar 24 jam dari waktu server')
    ok('Menunggu Pembayaran' in t and 'Transfer ke Rekening BCA' in t and ACC in t and ACCNAME in t and 'Rp 215.000' in t, 'checkout/sukses: layar pesanan memuat instruksi BCA (nomor, nama, jumlah)'); p.shot('02-instruksi-transfer')
    # harga berubah (admin menaikkan ongkir) -> checkout menolak, total baru ditampilkan, pesanan tidak dibuat
    p.close()
    # --- harga ongkir berubah setelah layar checkout dibuka
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 15000}]); p = P(E, b, 'u-buy', 'MEMBER'); pg = p.pg; p.store('.sx-ban')
    pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", ['msfx_st_cart_v1:u-buy', [{'pid': ids['kaos'], 'vid': None, 'qty': 1, 'seen': 100000}]]); p.reload(); p.store('.sx-ban')
    pg.click('.sx-top [data-act=cart]'); pg.wait_for_selector('.sx-cl'); pg.wait_for_timeout(500); pg.click('[data-act=c-checkout]'); pg.wait_for_selector('#sxc'); pg.wait_for_timeout(300)
    ok(pg.locator('.sx-rd input:checked').count() == 1 and 'Rp 115.000' in p.txt('#sxc-sum'), 'checkout/ongkir: HANYA satu opsi -> otomatis terpilih (bukan "gratis"), total Rp 115.000')
    for k, v in SHIP.items(): pg.fill(f'#sxc-{k}', v)
    cur = E.asu(FOUNDER, {'action': 'adminShipCfg'}, 'FOUNDER')['cfg']; E.asu(FOUNDER, {'action': 'adminShipCfgSave', 'expectV': cur['v'], 'options': [{'id': cur['options'][0]['id'], 'label': 'UJI Reguler', 'feeIdr': 20000, 'note': '', 'active': True}]}, 'FOUNDER')
    n0 = E.state()['orders']; pg.click('#sxc-go'); pg.wait_for_selector('.sx-note.warn', timeout=6000); pg.wait_for_timeout(300); t = p.txt()
    ok(E.state()['orders'] == n0 and 'Rp 120.000' in t and ('berubah' in t.lower()), 'checkout/ongkir-berubah: admin menaikkan ongkir -> pesanan TIDAK dibuat; total baru Rp 120.000 ditampilkan untuk dikonfirmasi')
    pg.click('#sxc-go'); pg.wait_for_selector('.sx-ohd', timeout=8000); ok(doc(newest())['totalIdr'] == 120000, 'checkout/ongkir-berubah: konfirmasi ulang -> pesanan dengan total BARU Rp 120.000'); p.close()
    # --- produk digital: tanpa alamat, tanpa ongkir
    p = P(E, b, 'u-buy', 'MEMBER'); ui_order(p, [{'pid': ids['term'], 'vid': None, 'qty': 1, 'seen': 150000}]); d = doc(newest())
    ok(d['totalIdr'] == 150000 and not d.get('shippingIdr') and d['needsShipping'] is False, 'checkout/digital: tanpa barang fisik -> tanpa alamat & ongkir; total = harga produk'); p.close()
    # --- rekening belum dikonfigurasi
    ids = setup(bare=True, ship=None); p = P(E, b, 'u-buy', 'MEMBER'); pg = p.pg; p.store('.sx-ban')
    pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", ['msfx_st_cart_v1:u-buy', [{'pid': ids['term'], 'vid': None, 'qty': 1, 'seen': 150000}]]); p.reload(); p.store('.sx-ban')
    pg.click('.sx-top [data-act=cart]'); pg.wait_for_selector('.sx-cl'); pg.wait_for_timeout(500); pg.click('[data-act=c-checkout]'); pg.wait_for_selector('#sxc'); pg.wait_for_timeout(300); t = p.txt()
    ok(('belum' in t.lower() and 'rekening' in t.lower()) and pg.is_disabled('#sxc-go'), 'checkout/rekening-kosong: rekening belum diatur admin -> pemberitahuan jujur + tombol Buat Pesanan NONAKTIF'); p.shot('03-rekening-belum-diatur')
    r = p.api({'action': 'orderCreate', 'key': key(), 'lines': [L(ids['term'])], 'expectTotal': 150000}); ok(r['status'] in (409, 503) and r['json'].get('code') == 'payment_not_ready' and E.state()['orders'] == 0, f'checkout/rekening-kosong: server juga menolak (payment_not_ready {r["status"]}); tidak ada pesanan'); p.close()
    # --- barang fisik tanpa opsi ongkir (rekening ada)
    ids = setup(bare=True); E.ctl(payship={'pay': True}); p = P(E, b, 'u-buy', 'MEMBER'); pg = p.pg; p.store('.sx-ban')
    pg.evaluate("([k,l])=>localStorage.setItem(k,JSON.stringify({v:1,lines:l}))", ['msfx_st_cart_v1:u-buy', [{'pid': ids['kaos'], 'vid': None, 'qty': 1, 'seen': 100000}]]); p.reload(); p.store('.sx-ban')
    pg.click('.sx-top [data-act=cart]'); pg.wait_for_selector('.sx-cl'); pg.wait_for_timeout(500); pg.click('[data-act=c-checkout]'); pg.wait_for_selector('#sxc'); pg.wait_for_timeout(300); t = p.txt()
    ok('ongkos kirim' in t.lower() and pg.is_disabled('#sxc-go') and 'gratis' not in t.lower(), 'checkout/ongkir-kosong: barang fisik tanpa opsi ongkir -> pemberitahuan + tombol nonaktif; TIDAK diasumsikan gratis')
    p.clean('checkout'); p.close()

# ====================================================================== BUKTI TRANSFER (pembeli)
def t_proof(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 15000}]); p = P(E, b, 'u-buy', 'MEMBER'); pg = p.pg
    p.ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=E.BASE); p.store('.sx-ban')
    ui_order(p, [{'pid': ids['kaos'], 'vid': None, 'qty': 1, 'seen': 100000}]); oid = newest(); t = p.txt()
    ok(pg.locator('[data-cd]').count() == 1 and 'Sisa waktu' in p.txt('[data-cd]') and pg.get_attribute('[data-cd]', 'role') == 'timer', 'proof/hitung-mundur: batas bayar + hitung mundur (role=timer) tampil')
    pg.click('[data-act=p-copy][data-v=no]'); pg.wait_for_timeout(250); ok(clip(p) == ACC and 'disalin' in p.toast(), 'proof/salin: nomor rekening tersalin ke clipboard persis'); pg.click('[data-act=p-copy][data-v=amt]'); pg.wait_for_timeout(250); ok(clip(p) == '115000', 'proof/salin: jumlah transfer tersalin sebagai angka murni (115000)')
    ok(pg.is_disabled('[data-act=p-send]') and 'Dibayar' not in p.txt('.sx-ohd') and 'Terverifikasi' not in t, 'proof/awal: tombol kirim nonaktif sebelum memilih gambar; belum ada status "Dibayar"')
    # berkas bukan gambar
    n0 = len([q for q in p.posts if q.get('action') == 'proofSubmit'])
    pg.set_input_files('#sxp-file', {'name': 'catatan.txt', 'mimeType': 'text/plain', 'buffer': b'bukan gambar'}); pg.wait_for_timeout(300)
    ok('Pilih berkas gambar' in p.txt() and pg.is_disabled('[data-act=p-send]'), 'proof/jenis: berkas teks ditolak di klien, tombol kirim tetap nonaktif')
    pg.set_input_files('#sxp-file', {'name': 'palsu.png', 'mimeType': 'image/png', 'buffer': b'ini bukan PNG sama sekali' * 20}); pg.wait_for_timeout(300); pg.click('[data-act=p-send]'); pg.wait_for_timeout(900)
    ok(len([q for q in p.posts if q.get('action') == 'proofSubmit']) == n0 and 'Hanya gambar' in p.txt(), 'proof/isi: berkas bernama .png tetapi isinya bukan gambar ditolak dari ISI (byte-ajaib); TIDAK ada permintaan ke server')
    pg.set_input_files('#sxp-file', {'name': 'kecil.png', 'mimeType': 'image/png', 'buffer': noisy_png(120, 90, 3)}); pg.wait_for_timeout(200); pg.click('[data-act=p-send]'); pg.wait_for_timeout(900)
    ok('terlalu kecil' in p.txt() and len([q for q in p.posts if q.get('action') == 'proofSubmit']) == n0, 'proof/ukuran-kecil: gambar 120×90 ditolak ("terlalu kecil") sebelum dikirim')
    # gambar sah, besar -> diperkecil jadi JPEG ≤ 400 KB
    pg.set_input_files('#sxp-file', img(11, 900, 700)); pg.wait_for_selector('.sx-sel img'); ok(pg.is_enabled('[data-act=p-send]') and 'KB' in p.txt('.sx-sel'), 'proof/pilih: pratinjau gambar + ukuran tampil, tombol kirim aktif'); p.shot('04-pilih-bukti')
    pg.click('[data-act=p-send]'); pg.wait_for_selector('.sx-pay.wait', timeout=15000); pg.wait_for_timeout(300)
    raw = base64.b64decode(b64_of(p)); ok(raw[:3] == b'\xff\xd8\xff' and raw[-2:] == b'\xff\xd9' and 0 < len(raw) <= 450 * 1024, f'proof/olah: klien mengirim JPEG utuh (FFD8…FFD9) {len(raw)//1024} KB ≤ 450 KB walau PNG asli {len(IMG[(11,900,700)])//1024} KB')
    pr = [q for q in p.posts if q.get('action') == 'proofSubmit'][-1]; ok(set(pr.keys()) <= {'action', 'id', 'image', 'key'} and 'status' not in pr and 'paid' not in json.dumps({k: v for k, v in pr.items() if k != 'image'}).lower(), f'proof/kirim: badan hanya {sorted(pr.keys())} — klien tidak mengirim status/pembayaran')
    d = doc(oid); t = p.txt()
    ok(d['status'] == 'awaiting_verification' and d['payment']['status'] == 'pending' and d['payment']['n'] == 1, 'proof/backend: status awaiting_verification, bukti pending, n=1 (BUKAN paid)')
    ok('Menunggu Verifikasi' in t and 'secara manual' in t and 'Dibayar' not in p.txt('.sx-ohd') and pg.locator('[data-act=o-cancel]').count() == 0, 'proof/menunggu: tampil "Menunggu Verifikasi Admin" + penjelasan manual; BUKAN Dibayar; tombol batal hilang'); p.shot('05-menunggu-verifikasi')
    ok(pg.locator('[data-cd]').count() == 0, 'proof/menunggu: hitung mundur batas bayar hilang setelah bukti diterima')
    pg.click('[data-act=p-view]'); pg.wait_for_selector('.sx-pf', timeout=6000); ok(pg.get_attribute('.sx-pf', 'src').startswith('data:image/jpeg;base64,/9j/'), 'proof/lihat: pembeli dapat melihat bukti sendiri (dari server)')
    p.reload(); p.store('.sx-ban'); goto_orders(p); ok('Menunggu Verifikasi' in p.txt('.sx-oc'), 'proof/daftar: status "Menunggu Verifikasi" di Pesanan Saya setelah muat ulang')
    # bukti ganda: kirim ulang melalui API dgn gambar identik -> tidak ada catatan ganda
    n_px = E.raw('storeOrders/' + oid)['payment']['n']; r = p.api({'action': 'proofSubmit', 'id': oid, 'image': b64_of(p), 'key': key()}); d = doc(oid)
    ok(d['payment']['n'] == n_px and (r['json'].get('dup') is True or r['status'] in (200, 409)), f'proof/ganda: gambar identik dikirim ulang -> tidak membuat catatan baru (n tetap {d["payment"]["n"]}, HTTP {r["status"]} dup={r["json"].get("dup")})')
    # tidak bisa mengirim bukti untuk pesanan orang lain
    r = E.asu('u-lain', {'action': 'proofSubmit', 'id': oid, 'image': b64_of(p), 'key': key()}); ok(r.get('ok') is False and r.get('http') in (403, 404) and doc(oid)['payment']['n'] == 1, 'proof/silang: akun LAIN mengirim bukti ke pesanan ini -> ditolak, tidak ada perubahan')
    p.clean('proof'); p.close()
    # --- jaringan putus setelah server memproses: kirim ulang aman
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 0}]); p = P(E, b, 'u-buy', 'MEMBER'); pg = p.pg; p.store('.sx-ban'); ui_order(p, [{'pid': ids['term'], 'vid': None, 'qty': 1, 'seen': 150000}]); oid = newest()
    E.ctl(plan={'proofSubmit': ['cut']}, clearLog=True); pg.set_input_files('#sxp-file', img(21)); pg.wait_for_selector('.sx-sel'); pg.click('[data-act=p-send]'); pg.wait_for_selector('.sx-note.warn', timeout=15000); t = p.txt()
    ok('Aman mengirim ulang' in t and doc(oid)['payment']['n'] == 1, 'proof/jaringan: jawaban terpotong -> pesan "Aman mengirim ulang"; server sudah mencatat 1 bukti')
    pg.click('[data-act=p-send]'); pg.wait_for_function("document.body.innerText.includes('Menunggu Verifikasi Admin')", timeout=15000); ok(doc(oid)['payment']['n'] == 1, 'proof/jaringan: kirim ulang gambar yang sama -> tetap 1 catatan bukti (idempoten)'); p.close()

# ====================================================================== ADMIN: verifikasi & penyelesaian
def t_admin(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 15000}]); E.ctl(user={'uid': 'u-buy', 'role': 'MEMBER'})
    buyer = P(E, b, 'u-buy', 'MEMBER'); ui_order(buyer, [{'pid': ids['kaos'], 'vid': None, 'qty': 2, 'seen': 100000}, {'pid': ids['term'], 'vid': None, 'qty': 1, 'seen': 150000}]); oid = newest()
    ok(doc(oid)['totalIdr'] == 365000, 'admin/awal: pesanan campuran fisik + digital total Rp 365.000'); st0 = stock(ids['kaos'])
    buyer.pg.set_input_files('#sxp-file', img(31)); buyer.pg.wait_for_selector('.sx-sel'); buyer.pg.click('[data-act=p-send]'); buyer.pg.wait_for_selector('.sx-pay.wait', timeout=15000)
    # Pembayaran BELUM sah: hak akses digital belum ada
    ok(doc(oid)['status'] == 'awaiting_verification' and not [k for k in E.state()['audit'] if False], 'admin/belum-sah: setelah unggah, pesanan masih menunggu verifikasi')
    ents = E.asu('u-buy', {'action': 'entitlements'}); ok(not any(e.get('status') == 'active' for e in (ents.get('items') or ents.get('ents') or [])), 'admin/akses-digital: belum ada hak akses aktif sebelum admin menyetujui')
    # admin membuka daftar, filter, detail
    E.ctl(user={'uid': ADM, 'role': 'ADMIN', 'name': 'Admin Uji'}); a = P(E, b, ADM, 'ADMIN'); pg = a.pg; a.store('.sx-ban'); adm_orders(a)
    ok('Perlu Verifikasi' in a.txt() and a.txt('.sx-oc').count('Menunggu Verifikasi') >= 1, 'admin/daftar: pesanan menunggu verifikasi tampil di daftar admin'); a.shot('06-admin-daftar')
    pg.click('[data-act=ao-flt][data-v=verif]'); pg.wait_for_selector('.sx-oc', timeout=6000); ok(pg.locator('.sx-oc').count() == 1, 'admin/filter: "Perlu Verifikasi" dicari di server -> 1 pesanan')
    pg.click('.sx-oc'); pg.wait_for_selector('.sx-ohd'); pg.wait_for_timeout(300); t = a.txt()
    ok('Pembayaran' in t and ('Menunggu verifikasi' in t) and 'Rp 365.000' in t and f'BCA {ACC}' in t.replace('\n', ' '), 'admin/detail: panel pembayaran memuat total, status bukti, dan snapshot rekening pada pesanan')
    pg.click('[data-act=pa-proof]'); pg.wait_for_selector('#sxa-img', timeout=6000); ok('bukan bukti dana masuk' in a.txt('.sx-fig').lower(), 'admin/bukti: gambar bukti tampil dengan peringatan "bukan bukti dana masuk" — wajib cocokkan mutasi rekening'); a.shot('07-admin-verifikasi')
    ok(pg.locator('[data-act=pa-adv]').count() == 0, 'admin/urutan: tombol Diproses/Dikirim/Selesai BELUM tampil sebelum pembayaran disetujui')
    # validasi jumlah
    n0 = len(E.calls('adminPayApprove')); pg.click('[data-act=pa-approve]'); pg.wait_for_timeout(300); ok('Isi jumlah' in a.txt('.sx-pay.adm') and len(E.calls('adminPayApprove')) == n0, 'admin/setujui: tanpa jumlah diterima -> galat, tidak ada permintaan')
    pg.fill('#sxa-recv', '300.000'); pg.click('[data-act=pa-approve]'); pg.wait_for_timeout(300); ok('kurang dari total' in a.txt('.sx-pay.adm') and len(E.calls('adminPayApprove')) == n0, 'admin/setujui: jumlah kurang dari total (Rp 300.000 < 365.000) ditolak di klien; server juga menolak (diuji di backend)')
    r = adm_call({'action': 'adminPayApprove', 'id': oid, 'proofId': doc(oid)['payment']['proofId'], 'receivedIdr': 300000}); ok(r.get('ok') is False and doc(oid)['status'] == 'awaiting_verification', f'admin/setujui: server menolak jumlah kurang ({r.get("code")}); status tetap menunggu')
    pg.fill('#sxa-recv', 'abc'); pg.click('[data-act=pa-approve]'); pg.wait_for_timeout(250); ok('angka bulat' in a.txt('.sx-pay.adm'), 'admin/setujui: jumlah bukan angka ditolak')
    pg.click('[data-act=pa-fill]'); ok(pg.input_value('#sxa-recv') == '365000', 'admin/setujui: "Sama dengan total" mengisi 365000')
    pg.click('[data-act=pa-approve]'); pg.wait_for_selector('.sx-ov'); ok('mutasi rekening BCA' in a.txt('.sx-ov'), 'admin/setujui: dialog konfirmasi mengingatkan cek mutasi rekening'); pg.click('.sx-ov [data-d="0"]'); pg.wait_for_timeout(200); ok(doc(oid)['status'] == 'awaiting_verification', 'admin/setujui: Batal pada dialog -> tidak ada perubahan')
    pg.click('[data-act=pa-approve]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Dibayar')", timeout=8000); pg.wait_for_timeout(300)
    d = doc(oid); ok(d['status'] == 'paid' and d['payment']['status'] == 'approved' and d['payment']['receivedIdr'] == 365000, 'admin/setujui: backend — status paid, bukti approved, jumlah diterima 365000')
    ok(any(x.get('action') == 'store.pay.approve' for x in E.state()['audit']), 'admin/audit: persetujuan tercatat di audit (tanpa data pribadi)'); a.shot('08-admin-dibayar')
    ok(pg.locator('[data-act=pa-adv][data-to=processing]').count() == 1 and pg.locator('[data-act=pa-adv][data-to=completed]').count() == 0, 'admin/urutan: setelah Dibayar hanya "Tandai Diproses" yang tersedia')
    ents = [e for e in (adm_call({'action': 'adminOrder', 'id': oid}).get('order') or {}).get('ents', [])]; ok(len(ents) >= 1 and all(e['status'] == 'pending' for e in ents), f'admin/akses-digital: hak akses dibuat PENDING ({len(ents)}) — belum aktif sampai admin memenuhi')
    ok('Hak Akses' in a.txt() and pg.locator('[data-act=pa-grant]').count() >= 1, 'admin/akses-digital: tombol "Tandai Aktif" tersedia setelah pembayaran disetujui')
    # buyer melihat Dibayar
    buyer.pg.click('[data-act=o-refresh]'); buyer.pg.wait_for_function("document.body.innerText.includes('Pembayaran Terverifikasi Admin')", timeout=8000); ok('Dibayar' in buyer.txt('.sx-ohd') and buyer.pg.locator('[data-act=p-send]').count() == 0, 'admin/pembeli: pembeli melihat "Pembayaran Terverifikasi Admin" setelah refresh; tidak ada unggah bukti lagi'); buyer.shot('09-pembeli-dibayar')
    # selesai untuk pesanan fisik: Diproses -> Dikirim (kurir wajib) -> Selesai
    pg.click('[data-act=pa-adv][data-to=processing]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Diproses')", timeout=8000); pg.wait_for_timeout(300)
    ok(doc(oid)['status'] == 'processing', 'admin/diproses: status processing')
    pg.fill('#sxa-courier', ''); pg.click('[data-act=pa-adv][data-to=shipped]'); pg.wait_for_timeout(250); ok('kurir' in a.txt('.sx-pay.adm').lower() and doc(oid)['status'] == 'processing', 'admin/dikirim: kurir wajib diisi; tanpa kurir tidak ada perubahan')
    pg.fill('#sxa-courier', 'UJI Kurir Internal'); pg.fill('#sxa-resi', 'AB 12'); pg.click('[data-act=pa-adv][data-to=shipped]'); pg.wait_for_timeout(250); ok('Nomor resi 4' in a.txt('.sx-pay.adm') and doc(oid)['status'] == 'processing', 'admin/dikirim: nomor resi pendek ditolak')
    pg.fill('#sxa-resi', ''); pg.click('[data-act=pa-adv][data-to=shipped]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Dikirim')", timeout=8000); pg.wait_for_timeout(300)
    d = doc(oid); ok(d['status'] == 'shipped' and d['tracking']['courier'] == 'UJI Kurir Internal' and not d['tracking'].get('trackingNo'), 'admin/dikirim: status shipped; resi KOSONG tidak dikarang (hanya yang diisi admin)')
    buyer.pg.click('[data-act=o-refresh]'); buyer.pg.wait_for_function("document.body.innerText.includes('UJI Kurir Internal')", timeout=8000); bt = buyer.txt()
    ok('Nomor resi belum diisi admin' in bt and buyer.pg.locator('.sx a[href]').count() == 0 and not BAD_CLAIMS.search(bt), 'admin/pembeli-resi: pembeli melihat kurir isian admin + "Nomor resi belum diisi admin"; TIDAK ada tautan pelacakan'); buyer.shot('10-pembeli-dikirim')
    pg.click('[data-act=pa-adv][data-to=completed]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.querySelector('.sx-ost.done')", timeout=8000)
    ok(doc(oid)['status'] == 'completed', 'admin/selesai: status completed')
    # hak akses: tandai aktif
    pg.click('[data-act=pa-grant] >> nth=0'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Aktif')", timeout=8000); pg.wait_for_timeout(300)
    ok(any(e['status'] == 'active' for e in adm_call({'action': 'adminOrder', 'id': oid})['order']['ents']), 'admin/akses-digital: "Tandai Aktif" -> hak akses aktif tercatat oleh admin (aplikasi tidak mengirim berkas)')
    ok('belum tersedia' in a.txt().lower() and pg.locator('.sx a[download]').count() == 0, 'admin/akses-digital: tidak ada tombol/tautan unduh; teks jujur hosting berkas belum tersedia')
    ok(stock(ids['kaos']) == st0, f'admin/stok: pesanan yang dibayar mempertahankan stok terpotong ({st0})')
    # nomor resi HANYA bila diisi admin: pesanan kedua dikirim DENGAN resi -> pembeli melihatnya sebagai teks biasa (tanpa tautan pelacakan buatan)
    ui_order(buyer, [{'pid': ids['kaos'], 'vid': None, 'qty': 1, 'seen': 100000}], 'UJI Reguler'); o2 = newest()
    buyer.pg.set_input_files('#sxp-file', img(33)); buyer.pg.wait_for_selector('.sx-sel'); buyer.pg.click('[data-act=p-send]'); buyer.pg.wait_for_selector('.sx-pay.wait', timeout=15000)
    r = adm_call({'action': 'adminPayApprove', 'id': o2, 'proofId': doc(o2)['payment']['proofId'], 'receivedIdr': doc(o2)['totalIdr']}); ok(r.get('ok'), 'admin/resi-isi: pesanan kedua disetujui')
    r = adm_call({'action': 'adminOrderAdvance', 'id': o2, 'to': 'processing'}); r = adm_call({'action': 'adminOrderAdvance', 'id': o2, 'to': 'shipped', 'courier': 'UJI Kurir Internal', 'trackingNo': 'UJI-12345/AB'}); ok(r.get('ok') and doc(o2)['status'] == 'shipped', 'admin/resi-isi: dikirim dengan resi isian admin')
    buyer.pg.click('[data-act=o-refresh]'); buyer.pg.wait_for_function("document.body.innerText.includes('UJI-12345/AB')", timeout=8000); bt = buyer.txt()
    ok('Nomor resi: UJI-12345/AB' in bt and buyer.pg.locator('.sx a[href]').count() == 0 and not BAD_CLAIMS.search(bt), 'admin/pembeli-resi-isi: nomor resi isian admin tampil sebagai TEKS; tidak ada tautan pelacakan/"Lacak paket"')
    a.clean('admin'); buyer.clean('admin/pembeli'); a.close(); buyer.close()

# ====================================================================== TOLAK + unggah ulang
def t_reject(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 0}]); buyer = P(E, b, 'u-buy', 'MEMBER'); ui_order(buyer, [{'pid': ids['term'], 'vid': None, 'qty': 1, 'seen': 150000}]); oid = newest(); bp = buyer.pg
    bp.set_input_files('#sxp-file', img(41)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_selector('.sx-pay.wait', timeout=15000); first_b64 = b64_of(buyer)
    E.ctl(user={'uid': ADM, 'role': 'ADMIN'}); a = P(E, b, ADM, 'ADMIN'); pg = a.pg; a.store('.sx-ban'); adm_orders(a); pg.click('.sx-oc'); pg.wait_for_selector('.sx-ohd'); pg.wait_for_timeout(300)
    n0 = len(E.calls('adminPayReject')); pg.click('[data-act=pa-reject]'); pg.wait_for_selector('.sx-ov #sx-ask'); pg.fill('#sx-ask', 'ab'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_timeout(400)
    ok(len(E.calls('adminPayReject')) == n0 and doc(oid)['status'] == 'awaiting_verification', 'reject/alasan-wajib: alasan terlalu pendek (2 huruf) -> tidak dikirim, status tetap')
    pg.click('[data-act=pa-reject]'); pg.wait_for_selector('.sx-ov #sx-ask'); pg.fill('#sx-ask', 'Nominal pada bukti tidak sesuai'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Pembayaran Ditolak')", timeout=8000)
    d = doc(oid); ok(d['status'] == 'rejected' and d['payment']['reason'] == 'Nominal pada bukti tidak sesuai' and d['payment']['status'] == 'rejected', 'reject/backend: status rejected + alasan tercatat; bukti lama tetap tersimpan'); a.shot('11-admin-ditolak')
    buyer.pg.click('[data-act=o-refresh]'); bp.wait_for_function("document.body.innerText.includes('Nominal pada bukti tidak sesuai')", timeout=8000); t = buyer.txt()
    ok('Pembayaran Ditolak' in t and 'Unggah Ulang Bukti Transfer' in t and 'Bukti sebelumnya ditolak admin' in t and 'Alasan: Nominal pada bukti tidak sesuai' in t and bp.locator('[data-cd]').count() == 1, 'reject/pembeli: alasan penolakan tampil (teks alasan dari admin), form unggah ulang tersedia, batas bayar masih berjalan'); buyer.shot('12-pembeli-ditolak')
    bp.set_input_files('#sxp-file', img(41)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_function("document.querySelectorAll('.sx-upb .sx-note.warn').length >= 2", timeout=15000); t = buyer.txt()
    ok(doc(oid)['payment']['n'] == 1 and doc(oid)['status'] == 'rejected' and ('sama' in t.lower() or 'ditolak' in t.lower()), 'reject/ganda: gambar yang SAMA dengan bukti yang ditolak tidak diterima lagi; tidak ada catatan baru')
    bp.set_input_files('#sxp-file', img(42)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_selector('.sx-pay.wait', timeout=15000)
    d = doc(oid); ok(d['status'] == 'awaiting_verification' and d['payment']['n'] == 2, 'reject/ulang: gambar BARU diterima -> kembali Menunggu Verifikasi (bukti ke-2)')
    pg.click('[data-act=o-refresh]') if pg.locator('[data-act=o-refresh]').count() else None; a.pg.reload(); a.store('.sx-ban'); adm_orders(a); pg.click('.sx-oc'); pg.wait_for_selector('.sx-ohd'); pg.wait_for_timeout(300)
    ok(pg.locator('.sx-pl li').count() == 2 and 'Ditolak' in a.txt('.sx-pl') and 'Alasan: Nominal pada bukti tidak sesuai' in a.txt('.sx-pl'), 'reject/admin: riwayat bukti — 2 bukti, yang lama berstatus Ditolak + alasan')
    pg.fill('#sxa-recv', '150000'); pg.click('[data-act=pa-approve]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Dibayar')", timeout=8000); ok(doc(oid)['status'] == 'paid', 'reject/admin: bukti kedua disetujui -> paid')
    # state machine di server tidak bisa dilompati
    r = adm_call({'action': 'adminOrderAdvance', 'id': oid, 'to': 'shipped', 'courier': 'UJI Kurir'}); ok(r.get('ok') is False and r.get('code') in ('bad_transition', 'bad_input') and doc(oid)['status'] == 'paid', f'reject/transisi: pesanan DIGITAL paid -> shipped ditolak server ({r.get("http")} {r.get("code")}); status tetap paid')
    r = adm_call({'action': 'adminOrderAdvance', 'id': oid, 'to': 'paid'}); ok(r.get('ok') is False and doc(oid)['status'] == 'paid', f'reject/transisi: mundur/ulang ke paid ditolak ({r.get("code")})')
    a.clean('reject'); buyer.clean('reject/pembeli'); a.close(); buyer.close()

# ====================================================================== KEDALUWARSA
def t_expire(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 0}]); buyer = P(E, b, 'u-buy', 'MEMBER'); bp = buyer.pg
    ui_order(buyer, [{'pid': ids['kaos'], 'vid': None, 'qty': 2, 'seen': 100000}], 'UJI Reguler'); oid = newest(); ok(stock(ids['kaos']) == 3, 'expire/awal: stok ditahan 5 -> 3')
    # hitung mundur nyata (patch batas ke 75 dtk lagi, lihat teks berubah)
    now = int(time.time() * 1000); E.patch('storeOrders/' + oid, {'expiresAt': now + 75000, 'dueAt': now + 75000}); buyer.pg.click('[data-act=o-refresh]'); bp.wait_for_function("document.querySelector('[data-cd]') && /\\d+ mnt \\d\\d dtk/.test(document.querySelector('[data-cd]').textContent)", timeout=8000); bp.wait_for_timeout(400)
    t1 = buyer.txt('[data-cd]'); bp.evaluate("document.querySelector('[data-cd]').dataset.mark = 'sama'"); bp.wait_for_timeout(2300); t2 = buyer.txt('[data-cd]'); same = bp.evaluate("document.querySelector('[data-cd]').dataset.mark === 'sama'"); ok(t1 != t2 and same and re.search(r'\d+ mnt \d\d dtk', t2), f'expire/hitung-mundur: teks berubah tiap detik oleh pewaktu pada elemen yang SAMA (tanpa gambar-ulang layar) ("{t1}" -> "{t2}")'); buyer.shot('13-hitung-mundur')
    # lewat batas: tampil "Batas waktu terlewat", tetapi pesanan BELUM dibatalkan sampai proses server berjalan
    E.patch('storeOrders/' + oid, {'expiresAt': now - 5000, 'dueAt': now - 5000}); buyer.pg.click('[data-act=o-refresh]'); bp.wait_for_function("document.body.innerText.includes('Batas waktu terlewat')", timeout=8000); t = buyer.txt()
    ok(doc(oid)['status'] == 'pending_payment' and stock(ids['kaos']) == 3, 'expire/lewat: setelah batas lewat, status di server MASIH pending sampai proses kedaluwarsa berjalan (klien tidak membatalkan sendiri)'); buyer.shot('14-batas-terlewat')
    sw = E.sweep(); ok(sw.get('expired', 0) == 1, f'expire/sweep: proses server menutup 1 pesanan ({sw})')
    d = doc(oid); ok(d['status'] == 'expired' and stock(ids['kaos']) == 5, f'expire/backend: status expired; stok dikembalikan 3 -> {stock(ids["kaos"])}')
    sw2 = E.sweep(); ok(sw2.get('expired', 0) == 0 and stock(ids['kaos']) == 5, 'expire/idempoten: sweep kedua tidak mengembalikan stok lagi (tetap 5)')
    buyer.pg.click('[data-act=o-refresh]'); bp.wait_for_function("document.body.innerText.includes('Kedaluwarsa')", timeout=8000); t = buyer.txt()
    ok('Kedaluwarsa' in buyer.txt('.sx-ohd') and bp.locator('[data-act=o-cancel]').count() == 0 and 'Sudah Terlanjur Transfer' in t, 'expire/pembeli: status Kedaluwarsa; tombol batal hilang; tersedia jalur "Sudah Terlanjur Transfer?" (catatan pembayaran tidak dihapus)'); buyer.shot('15-kedaluwarsa')
    # bukti terlambat -> dicatat, ditandai untuk admin, pesanan TIDAK otomatis aktif
    bp.set_input_files('#sxp-file', img(51)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_function("document.body.innerText.includes('Sedang diperiksa admin')", timeout=15000)
    d = doc(oid); ok(d['status'] == 'expired' and d.get('reviewFlag') is True and d['payment']['n'] == 1 and stock(ids['kaos']) == 5, 'expire/bukti-terlambat: bukti disimpan, pesanan TETAP expired, ditandai perlu diperiksa, stok tidak ditahan lagi')
    E.ctl(user={'uid': ADM, 'role': 'ADMIN'}); a = P(E, b, ADM, 'ADMIN'); pg = a.pg; a.store('.sx-ban'); adm_orders(a); pg.click('[data-act=ao-flt][data-v=review]'); pg.wait_for_selector('.sx-oc', timeout=6000); pg.click('.sx-oc'); pg.wait_for_selector('.sx-ohd'); pg.wait_for_timeout(300)
    ok('Perlu diperiksa admin' in a.txt() and 'SETELAH pesanan ditutup' in a.txt() and pg.locator('[data-act=pa-reopen]').count() == 1, 'expire/admin: tanda "Perlu diperiksa" + penjelasan + tombol Buka Kembali'); a.shot('16-admin-bukti-terlambat')
    pg.click('[data-act=pa-reopen]'); pg.wait_for_selector('.sx-ov #sx-ask'); pg.fill('#sx-ask', 'Dana masuk di mutasi'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Menunggu Verifikasi')", timeout=8000)
    d = doc(oid); ok(d['status'] == 'awaiting_verification' and stock(ids['kaos']) == 3, 'expire/buka-kembali: admin membuka kembali -> Menunggu Verifikasi dan stok ditahan lagi (5 -> 3)')
    pg.fill('#sxa-recv', '200000'); pg.click('[data-act=pa-approve]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Dibayar')", timeout=8000); ok(doc(oid)['status'] == 'paid', 'expire/buka-kembali: lalu disetujui seperti biasa -> paid')
    a.clean('expire'); buyer.clean('expire/pembeli'); a.close(); buyer.close()
    # --- bukti sudah masuk SEBELUM batas: sweep tidak menyentuh
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 0}]); buyer = P(E, b, 'u-buy', 'MEMBER'); ui_order(buyer, [{'pid': ids['term'], 'vid': None, 'qty': 1, 'seen': 150000}]); oid = newest()
    buyer.pg.set_input_files('#sxp-file', img(61)); buyer.pg.wait_for_selector('.sx-sel'); buyer.pg.click('[data-act=p-send]'); buyer.pg.wait_for_selector('.sx-pay.wait', timeout=15000)
    now = int(time.time() * 1000); E.patch('storeOrders/' + oid, {'expiresAt': now - 60000}); sw = E.sweep(); ok(doc(oid)['status'] == 'awaiting_verification', f'expire/verifikasi: pesanan yang sudah ada bukti (menunggu verifikasi) TIDAK dikedaluwarsakan oleh sweep ({sw})'); buyer.close()

# ====================================================================== BATAL OLEH PEMBELI
def t_cancel(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 0}]); buyer = P(E, b, 'u-buy', 'MEMBER'); bp = buyer.pg
    ui_order(buyer, [{'pid': ids['kaos'], 'vid': None, 'qty': 3, 'seen': 100000}], 'UJI Reguler'); oid = newest(); ok(stock(ids['kaos']) == 2, 'cancel/awal: stok ditahan 5 -> 2')
    ok(bp.locator('[data-act=o-cancel]').count() == 1, 'cancel/tombol: pesanan menunggu pembayaran dapat dibatalkan pembeli')
    bp.click('[data-act=o-cancel]'); bp.wait_for_selector('.sx-ov'); bp.click('.sx-ov [data-d="1"]'); bp.wait_for_function("document.body.innerText.includes('Dibatalkan')", timeout=8000); bp.wait_for_timeout(300)
    d = doc(oid); ok(d['status'] == 'cancelled' and stock(ids['kaos']) == 5, f'cancel/backend: status cancelled; stok kembali 2 -> {stock(ids["kaos"])}')
    ok(bp.locator('[data-act=p-send]').count() == 0 or 'Sudah Terlanjur Transfer' in buyer.txt(), 'cancel/tampilan: tidak ada form unggah biasa untuk pesanan yang dibatalkan (hanya jalur "terlanjur transfer")')
    r = E.asu('u-buy', {'action': 'orderCancel', 'id': oid, 'key': key()}); ok(stock(ids['kaos']) == 5, f'cancel/idempoten: batal kedua tidak mengembalikan stok lagi (tetap 5; {r.get("code") or "ok"})')
    # tidak bisa batal setelah ada bukti
    ui_order(buyer, [{'pid': ids['term'], 'vid': None, 'qty': 1, 'seen': 150000}]); oid2 = E.state()['orderIds'][-1].split('/')[-1] if False else [x for x in E.state()['orderIds'] if x.split('/')[-1] != oid][0].split('/')[-1]
    bp.set_input_files('#sxp-file', img(71)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_selector('.sx-pay.wait', timeout=15000)
    r = buyer.api({'action': 'orderCancel', 'id': oid2, 'key': key()}); ok(r['status'] in (409, 403) and doc(oid2)['status'] == 'awaiting_verification', f'cancel/ada-bukti: pembeli membatalkan via API saat bukti sudah dikirim -> ditolak ({r["status"]} {r["json"].get("code")})'); buyer.clean('cancel'); buyer.close()

# ====================================================================== AKSES
def t_access(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 0}]); o = order_api('u-buy', [L(ids['term'])], 150000); oid = o['id']
    p = P(E, b, 'u-lain', 'MEMBER'); pg = p.pg; E.ctl(user={'uid': 'u-lain', 'role': 'MEMBER'}); p.store('.sx-ban')
    r = p.api({'action': 'order', 'id': oid}); ok(r['status'] == 404 and ACC not in json.dumps(r['json']), 'akses/silang: membaca pesanan akun LAIN -> 404 tanpa membocorkan rekening/isi')
    r = p.api({'action': 'proof', 'id': oid}); ok(r['status'] in (403, 404), f'akses/silang: membaca bukti akun LAIN -> {r["status"]}')
    for act, extra in [('adminOrders', {}), ('adminOrder', {'id': oid}), ('adminProof', {'id': oid, 'proofId': 'a' * 32}), ('adminPayApprove', {'id': oid, 'proofId': 'a' * 32, 'receivedIdr': 150000}), ('adminPayReject', {'id': oid, 'proofId': 'a' * 32, 'reason': 'uji'}),
                       ('adminOrderAdvance', {'id': oid, 'to': 'processing'}), ('adminOrderCancel', {'id': oid}), ('adminOrderReopen', {'id': oid, 'note': 'uji'}), ('adminReviewResolve', {'id': oid, 'note': 'uji'}), ('adminEntGrant', {'id': 'x' * 8}), ('adminEntRevoke', {'id': 'x' * 8, 'reason': 'uji'}),
                       ('adminPayCfg', {}), ('adminPayCfgSave', {'expectV': 0, 'cfg': {'number': '999888777', 'name': 'PENYUSUP', 'deadlineHours': 24}}), ('adminShipCfg', {}), ('adminShipCfgSave', {'expectV': 0, 'options': [{'label': 'x', 'feeIdr': 0}]})]:
        r = p.api(dict({'action': act, 'key': key()}, **extra)); ok(r['status'] == 403, f'akses/member: {act} -> 403 (peran dicek di SERVER) [{r["status"]}]')
    ok(doc(oid)['status'] == 'pending_payment' and E.raw('storeMeta/payment')['number'] == ACC, 'akses/member: tidak ada perubahan pada pesanan maupun rekening setelah semua percobaan')
    ok(pg.locator('[data-act=admin]').count() == 0 and pg.locator('[data-act=ad-orders]').count() == 0, 'akses/member: menu admin tidak tampil di UI (kenyamanan saja; penjagaan sebenarnya di server)')
    r = p.api({'action': 'proofSubmit', 'id': oid, 'image': 'AAAA', 'key': key()}, token=False); ok(r['status'] == 401, 'akses/tanpa-token: proofSubmit tanpa login -> 401')
    # ADMIN (bukan FOUNDER) tidak boleh mengubah rekening
    E.ctl(user={'uid': ADM, 'role': 'ADMIN'}); a = P(E, b, ADM, 'ADMIN'); a.store('.sx-ban')
    r = a.api({'action': 'adminPayCfgSave', 'expectV': 1, 'cfg': {'number': '999888777', 'name': 'PENYUSUP', 'deadlineHours': 24}}); ok(r['status'] == 403 and r['json'].get('code') == 'founder_only' and E.raw('storeMeta/payment')['number'] == ACC, f'akses/admin: ADMIN (bukan FOUNDER) mengubah rekening -> 403 founder_only; rekening tetap {ACC}')
    r = a.api({'action': 'adminPayCfg'}); ok(r['status'] == 200 and r['json']['cfg'].get('canEdit') is False, 'akses/admin: ADMIN boleh MELIHAT pengaturan rekening (tanpa hak ubah)')
    # pembeli tidak melihat daftar pesanan orang lain dan tidak mengisi payTo sendiri
    r = a.api({'action': 'orderCreate', 'key': key(), 'lines': [L(ids['term'])], 'expectTotal': 150000, 'payTo': {'number': '1', 'name': 'x'}, 'status': 'paid', 'totalIdr': 1}); d = doc(r['json']['order']['id']) if r['json'].get('ok') else None
    ok(r['status'] in (200, 400) and (d is None or (d['payTo']['number'] == ACC and d['status'] == 'pending_payment' and d['totalIdr'] == 150000)), f'akses/tamper: payTo/status/total dari klien diabaikan atau ditolak ({r["status"]}); snapshot tetap dari server')
    a.close(); p.clean('akses'); p.close()

# ====================================================================== PENGATURAN (rekening & ongkir)
def t_setup(b):
    ids = setup(bare=True, ship=None, user=(FOUNDER, 'FOUNDER'))
    f = P(E, b, FOUNDER, 'FOUNDER', name='Founder Uji'); pg = f.pg; f.store('.sx-ban'); pg.click('[data-act=admin]'); pg.wait_for_selector('[data-act=su-pay]', timeout=6000)
    pg.click('[data-act=su-pay]'); pg.wait_for_selector('#sxu-pay', timeout=6000); pg.wait_for_timeout(300); t = f.txt()
    ok('Belum dikonfigurasi' in t or 'belum' in t.lower(), 'setup/rekening: kosong -> keadaan "belum dikonfigurasi" (tidak ada nomor rekening bawaan)'); ok(pg.input_value('#sxu-pay input[name=number], #sxu-number') == '', 'setup/rekening: kolom nomor kosong — tidak ada nilai rekaan'); f.shot('17-setup-rekening-kosong')
    sel = lambda k: f'#sxu-{k}'
    pg.fill(sel('number'), '12ab34'); pg.fill(sel('name'), 'Admin MSFX Uji'); pg.click('#sxu-pay [type=submit]'); pg.wait_for_timeout(400); ok(len(E.calls('adminPayCfgSave')) == 0 and pg.locator('#sxu-pay .sx-err:not(:empty)').count() >= 1, 'setup/rekening: nomor berisi huruf ditolak di klien (tanpa permintaan)')
    pg.fill(sel('number'), '0123456789'); pg.fill(sel('name'), 'REKENING UJI MSFX'); pg.fill(sel('branch'), 'KCP Uji'); pg.click('#sxu-pay [type=submit]'); pg.wait_for_selector('.sx-ov'); ok('0123456789' in f.txt('.sx-ov') and 'rekening resmi' in f.txt('.sx-ov'), 'setup/rekening: dialog konfirmasi menampilkan nomor yang akan dipublikasikan ke pembeli'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Siap')", timeout=8000)
    c = E.raw('storeMeta/payment'); ok(c['number'] == '0123456789' and c['name'] == 'REKENING UJI MSFX' and c.get('bank') == 'BCA', 'setup/rekening: FOUNDER menyimpan -> tersimpan di backend (bank dikunci BCA)'); ok(any(x.get('action') == 'store.cfg.pay' or 'pay' in str(x.get('action')) for x in E.state()['audit']), 'setup/audit: perubahan rekening tercatat di audit')
    ok('0123456789' not in json.dumps([x for x in E.state()['audit']]), 'setup/audit: nomor rekening TIDAK ditulis penuh di audit'); f.shot('18-setup-rekening')
    pg.click('.sx-top [data-act=back]'); pg.wait_for_selector('[data-act=su-ship]'); pg.click('[data-act=su-ship]'); pg.wait_for_selector('#sxu-ship', timeout=6000); pg.wait_for_timeout(250)
    ok('tidak ada tarif bawaan' in f.txt().lower() and pg.locator('.sx-vr').count() == 0, 'setup/ongkir: kosong awal — tidak ada tarif bawaan')
    pg.click('[data-act=su-ship-add]'); pg.fill('#sxu-sl-0', 'UJI Reguler'); pg.fill('#sxu-sf-0', '15.000'); pg.click('#sxu-ship [type=submit]'); pg.wait_for_timeout(400); ok(len(E.calls('adminShipCfgSave')) == 0 and pg.locator('#sxu-ship .sx-err:not(:empty)').count() >= 1, 'setup/ongkir: tarif "15.000" (bukan bilangan bulat polos) ditolak di klien')
    pg.fill('#sxu-sf-0', '15000'); pg.click('[data-act=su-ship-add]'); pg.fill('#sxu-sl-1', 'UJI Reguler'); pg.fill('#sxu-sf-1', '0'); pg.click('#sxu-ship [type=submit]'); pg.wait_for_timeout(400); ok('sama' in f.txt('#sxu-ship').lower() and len(E.calls('adminShipCfgSave')) == 0, 'setup/ongkir: nama opsi ganda ditolak')
    pg.fill('#sxu-sl-1', 'UJI Ambil Sendiri'); pg.click('#sxu-ship [type=submit]'); pg.wait_for_function("document.body.innerText.includes('2 opsi aktif')", timeout=8000)
    o = E.raw('storeMeta/shipping')['options']; ok([(x['label'], x['feeIdr']) for x in o] == [('UJI Reguler', 15000), ('UJI Ambil Sendiri', 0)] and o[0]['id'] != o[1]['id'], f'setup/ongkir: 2 opsi tersimpan; ongkir 0 hanya karena admin mengisinya ({[(x["id"], x["label"], x["feeIdr"]) for x in o]})'); f.shot('19-setup-ongkir')
    # pesanan lama tidak berubah oleh perubahan ongkir
    o1 = order_api('u-buy', [L(ids['kaos'])], 115000, o[0]['id']); cur = E.asu(FOUNDER, {'action': 'adminShipCfg'}, 'FOUNDER')['cfg']
    E.asu(FOUNDER, {'action': 'adminShipCfgSave', 'expectV': cur['v'], 'options': [{'id': o[0]['id'], 'label': 'UJI Reguler', 'feeIdr': 25000, 'note': '', 'active': True}]}, 'FOUNDER'); ok(doc(o1['id'])['shippingIdr'] == 15000 and doc(o1['id'])['totalIdr'] == 115000, 'setup/snapshot: ongkir diubah admin SETELAH pesanan dibuat -> pesanan lama tetap Rp 15.000 (snapshot)'); f.clean('setup'); f.close()
    # ADMIN: hanya baca
    E.ctl(user={'uid': ADM, 'role': 'ADMIN'}); a = P(E, b, ADM, 'ADMIN'); pg = a.pg; a.store('.sx-ban'); pg.click('[data-act=admin]'); pg.wait_for_selector('[data-act=su-pay]', timeout=6000); pg.click('[data-act=su-pay]'); pg.wait_for_selector('.sx-pg', timeout=6000); pg.wait_for_timeout(400); t = a.txt()
    ok(pg.locator('#sxu-pay [type=submit]').count() == 0 and 'FOUNDER' in t and '0123456789' in t.replace(' ', ''), 'setup/admin: ADMIN melihat rekening tetapi tanpa tombol simpan; ada penjelasan hanya FOUNDER yang dapat mengubah'); a.shot('20-setup-rekening-admin'); a.clean('setup/admin'); a.close()

# ====================================================================== KEJUJURAN TEKS
def t_honest(b):
    ids = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 15000}]); buyer = P(E, b, 'u-buy', 'MEMBER'); bp = buyer.pg; seen = {}
    def scan(name):
        t = buyer.txt('.sx'); seen[name] = t; m = BAD_CLAIMS.search(t); ok(not m, f'jujur/{name}: tanpa klaim terlarang (verifikasi otomatis / tracking / kurir / gateway / QRIS) {m.group(0) if m else ""}')
        ok(bp.locator('.sx a[href]').count() == 0, f'jujur/{name}: tidak ada tautan keluar (tracking/pembayaran) di layar Store')
    ui_order(buyer, [{'pid': ids['kaos'], 'vid': None, 'qty': 1, 'seen': 100000}, {'pid': ids['kelas'], 'vid': None, 'qty': 1, 'seen': 250000}]); scan('instruksi'); oid = newest()
    ok('tidak diverifikasi otomatis' in seen['instruksi'].lower() and 'mutasi rekening secara manual' in seen['instruksi'].lower(), 'jujur/instruksi: menyatakan verifikasi MANUAL oleh admin, bukan otomatis')
    bp.set_input_files('#sxp-file', img(81)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_selector('.sx-pay.wait', timeout=15000); scan('menunggu')
    r = adm_call({'action': 'adminOrder', 'id': oid}); pid = r['order']['payment']['proofId']; adm_call({'action': 'adminPayApprove', 'id': oid, 'proofId': pid, 'receivedIdr': 365000}); bp.click('[data-act=o-refresh]'); bp.wait_for_function("document.body.innerText.includes('Pembayaran Terverifikasi Admin')", timeout=8000); scan('dibayar')
    ok('belum tersedia' in seen['dibayar'].lower() and 'Unduh' not in seen['dibayar'], 'jujur/akses-digital: pembeli diberi tahu hosting berkas belum tersedia; tidak ada tombol unduh')
    ok('Data pengiriman (kurir/resi) akan tampil di sini hanya bila admin mengisinya' in seen['dibayar'], 'jujur/pengiriman: tidak ada resi/kurir/estimasi sebelum admin mengisi'); buyer.clean('jujur'); buyer.close()

# ====================================================================== XSS: semua teks dari admin/pembeli tampil sebagai TEKS
XS = lambda n: f'<img src=x onerror=window.__xss={n}>'
def t_xss(b):
    ids = setup(ship=[{'label': 'UJI ' + XS(1)[:20], 'feeIdr': 0, 'note': XS(2)}])
    cur = E.asu(FOUNDER, {'action': 'adminPayCfg'}, 'FOUNDER')['cfg']
    r = E.asu(FOUNDER, {'action': 'adminPayCfgSave', 'expectV': cur['v'], 'cfg': {'number': ACC, 'name': 'UJI ' + XS(3), 'branch': XS(4), 'note': XS(5), 'deadlineHours': 24}}, 'FOUNDER'); ok(r.get('ok'), f'xss/siapkan: rekening dengan HTML tersimpan sebagai teks mentah ({r.get("code")})')
    E.ctl(user={'uid': 'u-buy', 'role': 'MEMBER', 'name': 'Pembeli ' + XS(6)})
    buyer = P(E, b, 'u-buy', 'MEMBER', name='Pembeli ' + XS(6)); bp = buyer.pg; buyer.store('.sx-ban')
    ui_order(buyer, [{'pid': ids['kaos'], 'vid': None, 'qty': 1, 'seen': 100000}]); oid = newest(); t = buyer.txt()
    ok('<img src=x' in t and bp.evaluate('window.__xss') is None and bp.locator('.sx img[onerror], .sx [onerror]').count() == 0, 'xss/instruksi: nama/cabang/catatan rekening & opsi ongkir berisi HTML tampil sebagai TEKS (tidak dieksekusi)')
    bp.set_input_files('#sxp-file', img(101)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_selector('.sx-pay.wait', timeout=15000)
    E.ctl(user={'uid': ADM, 'role': 'ADMIN', 'name': 'Admin Uji'}); a = P(E, b, ADM, 'ADMIN'); ap = a.pg; a.store('.sx-ban'); adm_orders(a); ap.click('.sx-oc'); ap.wait_for_selector('.sx-ohd'); ap.wait_for_timeout(300)
    ok(ap.evaluate('window.__xss') is None and ap.locator('.sx [onerror]').count() == 0 and '<img src=x' in a.txt('.sx-pg'), 'xss/admin: nama pembeli & snapshot rekening berisi HTML tampil sebagai teks di panel admin')
    pid = doc(oid)['payment']['proofId']; r = adm_call({'action': 'adminPayReject', 'id': oid, 'proofId': pid, 'reason': 'Salah ' + XS(7)}); ok(r.get('ok'), 'xss/siapkan: alasan penolakan berisi HTML tersimpan sebagai teks')
    bp.click('[data-act=o-refresh]'); bp.wait_for_function("document.body.innerText.includes('Salah <img')", timeout=8000); ok(bp.evaluate('window.__xss') is None and bp.locator('.sx [onerror]').count() == 0, 'xss/ditolak: alasan penolakan berisi HTML tampil sebagai TEKS di sisi pembeli')
    ap.click('[data-act=o-refresh]') if ap.locator('[data-act=o-refresh]').count() else None; a.pg.reload(); a.store('.sx-ban'); adm_orders(a); ap.click('.sx-oc'); ap.wait_for_selector('.sx-ohd'); ap.wait_for_timeout(300)
    ok(ap.evaluate('window.__xss') is None and ap.locator('.sx [onerror]').count() == 0 and 'Salah <img' in a.txt('.sx-pl'), 'xss/admin-bukti: alasan penolakan di riwayat bukti admin tampil sebagai TEKS')
    # kurir berisi HTML: server menolak atau menyimpan sebagai teks; UI tidak mengeksekusi
    bp.set_input_files('#sxp-file', img(102)); bp.wait_for_selector('.sx-sel'); bp.click('[data-act=p-send]'); bp.wait_for_selector('.sx-pay.wait', timeout=15000)
    pid = doc(oid)['payment']['proofId']; adm_call({'action': 'adminPayApprove', 'id': oid, 'proofId': pid, 'receivedIdr': 100000}); adm_call({'action': 'adminOrderAdvance', 'id': oid, 'to': 'processing'})
    r = adm_call({'action': 'adminOrderAdvance', 'id': oid, 'to': 'shipped', 'courier': 'Kurir ' + XS(8), 'trackingNo': 'AB1234'}); bp.click('[data-act=o-refresh]'); bp.wait_for_timeout(1200)
    ok(bp.evaluate('window.__xss') is None and bp.locator('.sx [onerror]').count() == 0, f'xss/kurir: nama kurir berisi HTML ({"disimpan sebagai teks" if r.get("ok") else "ditolak server: " + str(r.get("code"))}) tidak dieksekusi di layar pembeli')
    a.clean('xss/admin'); buyer.clean('xss/pembeli'); a.close(); buyer.close()

# ====================================================================== TATA LETAK
def t_layout(b):
    ids = setup(ship=[{'label': 'UJI Reguler dengan nama sangat panjang', 'feeIdr': 15000, 'note': 'Catatan opsi ongkir yang agak panjang untuk uji tata letak'}, {'label': 'UJI Kilat', 'feeIdr': 30000}])
    E.ctl(payship={'pay': {'number': '0123456789012345', 'name': 'REKENING UJI MSFX DENGAN NAMA PANJANG', 'branch': 'KCP Uji', 'note': 'Catatan admin uji: transfer sebelum batas waktu.', 'deadlineHours': 24}})
    for w in (360, 390, 430, 768, 1024):
        uid = f'u-lay{w}'; E.ctl(user={'uid': uid, 'role': 'MEMBER'}); o1 = order_api(uid, [L(ids['kaos'], 1)], 130000, shipcfg()[1]['id']); o2 = order_api(uid, [L(ids['term'])], 150000)
        tag = f'layout4/{w}px'; p = P(E, b, uid, 'MEMBER', w=w, h=800 if w < 760 else 900); pg = p.pg; p.store('.sx-ban')
        def chk(nm, scroll=True):
            pg.wait_for_timeout(450); m = metrics(pg)
            ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and m['pg'] <= m['pgw'], f'{tag}/{nm}: tanpa scroll horizontal (dok {m["doc"]}/{m["iw"]})')
            ok(not m['bad'] and m['n'] >= 2, f'{tag}/{nm}: semua target sentuh ≥ 44×44 px ({m["n"]} elemen) {m["bad"][:4]}')
            if scroll: c = covered(pg); ok(c['lastBottom'] <= c['scBottom'] + 1 and c['scBottom'] <= c['navTop'] + 1, f'{tag}/{nm}: konten terakhir terjangkau di atas bilah navigasi')
        goto_orders(p); chk('daftar-pesanan'); open_order(p, 1); chk('instruksi-transfer'); top(p); p.shot(f'21-instruksi-{w}'); mid(p, '.sx-upb'); p.shot(f'21b-unggah-{w}')
        pg.set_input_files('#sxp-file', img(91 + w, 700, 500)); pg.wait_for_selector('.sx-sel'); chk('bukti-dipilih'); mid(p, '.sx-sel'); p.shot(f'22-bukti-dipilih-{w}')
        pg.click('[data-act=p-send]'); pg.wait_for_selector('.sx-pay.wait', timeout=20000); chk('menunggu-verifikasi'); top(p); p.shot(f'23-menunggu-{w}')
        pg.click('.sx-top [data-act=back]'); pg.wait_for_selector('.sx-oc', timeout=6000); open_order(p, 0); chk('instruksi-transfer-digital')
        p.clean(tag); p.close()
    ids2 = setup(ship=[{'label': 'UJI Reguler', 'feeIdr': 15000}]); o = order_api('u-lay', [L(ids2['kaos'])], 115000, shipcfg()[0]['id']); E.ctl(user={'uid': ADM, 'role': 'ADMIN'})
    for w in (360, 390, 768, 1024):
        tag = f'layout4/{w}px'; a = P(E, b, ADM, 'ADMIN', w=w, h=800 if w < 760 else 900); pg = a.pg; a.store('.sx-ban'); adm_orders(a); pg.click('.sx-oc'); pg.wait_for_selector('.sx-ohd'); pg.wait_for_timeout(400); m = metrics(pg)
        ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and not m['bad'], f'{tag}/admin-detail-pembayaran: tanpa overflow & target sentuh ≥ 44px {m["bad"][:4]}'); top(a); a.shot(f'24-admin-detail-{w}')
        pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(300); pg.click('.sx-top [data-act=back]'); pg.wait_for_timeout(300); pg.click('[data-act=su-ship]'); pg.wait_for_selector('#sxu-ship', timeout=6000); pg.wait_for_timeout(300); m = metrics(pg)
        ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] and not m['bad'], f'{tag}/admin-ongkir: tanpa overflow & target sentuh ≥ 44px {m["bad"][:4]}'); a.clean(tag + '/admin'); a.close()

TESTS = [('checkout', t_checkout), ('proof', t_proof), ('admin', t_admin), ('reject', t_reject), ('expire', t_expire), ('cancel', t_cancel), ('access', t_access), ('setup', t_setup), ('honest', t_honest), ('xss', t_xss), ('layout', t_layout)]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, fn in TESTS:
            if name not in ONLY: continue
            print(f'--- {name} ---', flush=True)
            try: fn(b)
            except Exception as e:
                ok(False, f'{name}: EXCEPTION {type(e).__name__}: {str(e)[:500]}'); traceback.print_exc(limit=5)
        b.close()
finally:
    E.stop()
sys.exit(1 if E.summary() else 0)
