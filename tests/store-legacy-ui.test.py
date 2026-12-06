# Tes E2E BROWSER (Chromium) MSFX Store v47.1: layar PESANAN WARISAN v46 (menunggu pembayaran tanpa rekening tujuan & tenggat) untuk pembeli dan admin.
# Jalankan dari root project: python3 tests/store-legacy-ui.test.py   (butuh node, playwright + chromium).   ONLY=buyer,admin,layout
# index.html ASLI + store/* ASLI di Chromium. Firebase sisi KLIEN = TIRUAN (tests/helpers/fbstub.py). /.netlify/functions/store -> handler backend ASLI di atas Firestore TIRUAN (st-e2e-server.js).
# Pesanan warisan dibuat lewat API v47 lalu dilucuti ke bentuk dokumen v46 (POST /__legacy). BUKAN Netlify, BUKAN Firestore sungguhan, BUKAN iPhone/WebView sungguhan. Semua data = FIXTURE UJI.
import os, sys, time, traceback
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import stui
from stui import Env, P, metrics
from playwright.sync_api import sync_playwright
ONLY = set((os.environ.get('ONLY') or 'buyer,admin,layout').split(','))
E = Env(); ok = E.ok
_k = [0]
def key(): _k[0] += 1; return f'e2e47l-key-{_k[0]}-{int(time.time()*1000)%100000}'
FOUNDER, ADM = 'e2e-founder', 'e2e-adm47'
ACC = '0123456789'

def setup():
    r = E.ctl(reset=True, bare=False, user={'uid': 'u-buy', 'role': 'MEMBER'}, flag='1', upload=None, payship={'pay': True, 'ship': None})
    out = E.seed([{'name': 'UJI Terminal Lama', 'category': 'terminal', 'fulfillment': 'digital', 'priceIdr': 150000, 'stock': 5, 'maxQty': 5, 'publish': True}])
    assert all('id' in x for x in out), out
    return out[0]['id']
def legacy_order(pid, qty=2):
    r = E.asu('u-buy', {'action': 'orderCreate', 'key': key(), 'lines': [{'pid': pid, 'vid': None, 'qty': qty, 'seen': None}], 'expectTotal': 150000 * qty}); assert r.get('ok'), r
    oid = r['order']['id']; E.legacy(oid); return oid
def doc(oid): return E.raw('storeOrders/' + oid)
def stock(pid): return E.raw('storeCatalog/' + pid)['stock']
def goto_orders(p):
    p.pg.click('[data-act=orders]'); p.pg.wait_for_selector('.sx-oc, .sx-state', timeout=6000); p.pg.wait_for_timeout(200)
def open_order(p, idx=0):
    p.pg.click(f'.sx-oc >> nth={idx}'); p.pg.wait_for_selector('.sx-ohd', timeout=6000); p.pg.wait_for_timeout(300)
def adm_orders(p):
    pg = p.pg; pg.click('[data-act=admin]'); pg.wait_for_selector('.sx-adrow, .sx-state, [data-act=ad-orders]', timeout=6000); pg.click('[data-act=ad-orders]'); pg.wait_for_selector('.sx-oc, .sx-state', timeout=6000); pg.wait_for_timeout(250)

def t_buyer(b):
    pid = setup(); oid = legacy_order(pid); ok(stock(pid) == 3 and 'payTo' not in doc(oid) and 'dueAt' not in doc(oid), 'buyer/awal: pesanan berbentuk v46 (tanpa payTo/dueAt), stok ditahan 5 -> 3')
    buyer = P(E, b, 'u-buy', 'MEMBER'); pg = buyer.pg; buyer.store('.sx-ban'); goto_orders(buyer); open_order(buyer)
    t = buyer.txt()
    ok('Menunggu Pembayaran' in buyer.txt('.sx-ohd'), 'buyer/status: pesanan tampil "Menunggu Pembayaran"')
    ok('Pesanan lama' in t and 'Jangan mentransfer' in t, 'buyer/peringatan: layar menjelaskan ini pesanan lama & meminta pembeli TIDAK mentransfer')
    ok(ACC not in t and 'Batas pembayaran' not in t and 'Bayar sebelum' not in t, 'buyer/tanpa-data-palsu: tidak ada nomor rekening maupun batas bayar yang dikarang')
    ok(pg.locator('#sxp-file').count() == 0 and pg.locator('[data-act=p-send]').count() == 0 and pg.locator('[data-act=p-pick]').count() == 0, 'buyer/tanpa-unggah: form unggah bukti TIDAK ditampilkan')
    ok(pg.locator('[data-act=o-cancel]').count() == 1, 'buyer/batal: tombol Batalkan Pesanan tersedia')
    ok('terverifikasi otomatis' not in t.lower() and 'otomatis lunas' not in t.lower(), 'buyer/jujur: tidak ada klaim verifikasi otomatis')
    # unggah lewat API dari sesi pembeli tetap ditolak server
    r = buyer.api({'action': 'proofSubmit', 'id': oid, 'image': 'AAAA'}); ok(r['status'] in (400, 409) and doc(oid)['status'] == 'pending_payment' and E.state().get('proofs', 0) == 0 if isinstance(E.state(), dict) else True, f'buyer/api: unggah bukti langsung ditolak server ({r["status"]} {r["json"].get("code")})')
    r2 = buyer.api({'action': 'proofSubmit', 'id': oid, 'image': 'AAAA'}); ok(r2['json'].get('code') in ('legacy_order', 'bad_input'), f'buyer/api-kode: kode galat {r2["json"].get("code")}')
    pg.click('[data-act=o-cancel]'); pg.wait_for_selector('.sx-ov'); pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Dibatalkan')", timeout=8000); pg.wait_for_timeout(300)
    d = doc(oid); ok(d['status'] == 'cancelled' and stock(pid) == 5, f'buyer/batal-ok: status cancelled; stok kembali 3 -> {stock(pid)}')
    ok(pg.locator('[data-act=p-send]').count() == 0, 'buyer/setelah-batal: tetap tanpa form unggah')
    # pembeli bisa pesan lagi lewat alur baru
    r = E.asu('u-buy', {'action': 'orderCreate', 'key': key(), 'lines': [{'pid': pid, 'vid': None, 'qty': 1, 'seen': None}], 'expectTotal': 150000}); ok(r.get('ok') and doc(r['order']['id']).get('payTo', {}).get('number') == ACC and isinstance(doc(r['order']['id']).get('dueAt'), (int, float)), 'buyer/pesan-ulang: pesanan baru memakai alur Stage 4 (ada rekening snapshot + tenggat)')
    buyer.clean('buyer'); buyer.close()

def t_admin(b):
    pid = setup(); oid = legacy_order(pid, 1)
    E.ctl(user={'uid': ADM, 'role': 'ADMIN'}); a = P(E, b, ADM, 'ADMIN'); pg = a.pg; a.store('.sx-ban'); adm_orders(a); pg.click('.sx-oc'); pg.wait_for_selector('.sx-ohd'); pg.wait_for_timeout(300)
    t = a.txt()
    ok(pg.locator('[data-act=pa-cancel]').count() == 1 and pg.locator('[data-act=pa-approve]').count() == 0 and pg.locator('[data-act=pa-reject]').count() == 0, 'admin/aksi: pesanan warisan hanya bisa DIBATALKAN (tanpa Setujui/Tolak)')
    ok(ACC not in t, 'admin/tanpa-rekening: tidak ada rekening karangan pada pesanan warisan')
    pg.click('[data-act=pa-cancel]'); pg.wait_for_selector('.sx-ov'); pg.fill('#sx-ask', 'Pesanan lama v46') if pg.locator('#sx-ask').count() else None; pg.click('.sx-ov [data-d="1"]'); pg.wait_for_function("document.body.innerText.includes('Dibatalkan')", timeout=8000); pg.wait_for_timeout(300)
    d = doc(oid); ok(d['status'] == 'cancelled' and stock(pid) == 5, f'admin/batal-ok: status cancelled; stok kembali ({stock(pid)})'); a.clean('admin'); a.close()

def t_layout(b):
    pid = setup(); legacy_order(pid, 1)
    for w, h in ((360, 740), (390, 844), (768, 1024)):
        buyer = P(E, b, 'u-buy', 'MEMBER', w=w, h=h); buyer.store('.sx-ban'); goto_orders(buyer); open_order(buyer); m = metrics(buyer.pg)
        ok(m['doc'] <= m['iw'] and m['sc'] <= m['scw'] + 1 and m['pg'] <= m['pgw'] + 1, f'layout/{w}px: tanpa gulir horizontal (doc {m["doc"]}/{m["iw"]}, konten {m["pg"]}/{m["pgw"]})')
        ok(not m['bad'], f'layout/{w}px: semua target sentuh >= 44px ({m["bad"][:3]})'); buyer.clean(f'layout{w}'); buyer.close()

TESTS = [('buyer', t_buyer), ('admin', t_admin), ('layout', t_layout)]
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
