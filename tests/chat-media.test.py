# Uji LAMPIRAN · FOTO · VOICE NOTE · composer room & chat pribadi v48 (index.html ASLI di Chromium; Firestore = tiruan di memori; perangkat mikrofon = perangkat palsu Chromium).
# Membuktikan sisi KLIEN di Chromium: menu lampiran hanya berisi yang benar-benar berfungsi, foto (kompres, proporsi, keterangan, galat, coba lagi), voice note (rekam → pratinjau → putar → kirim/hapus,
# izin ditolak, gagal kirim → coba lagi sungguhan), urutan composer room & DM. Video/dokumen di room TIDAK ADA (room tanpa Firebase Storage) → tidak ada tombol palsunya.
# TIDAK membuktikan: iPhone Safari/WebView (WebKit tidak tersedia di lingkungan ini), codec audio nyata di iOS, papan ketik virtual nyata, Firestore/Storage sungguhan.
# Jalankan: python3 tests/chat-media.test.py      (SHOTS=1 → screenshot)      ONLY=pola → hanya fungsi t_<pola>
import os, sys, re, io, json, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import chatfs as C
from chatfs import UID, NAMES
from playwright.sync_api import sync_playwright
from PIL import Image
env = C.Env(); ok = env.ok
TMP = tempfile.mkdtemp(prefix='msfx-cx-')   # berkas gambar uji sementara
ONLY = os.environ.get('ONLY', '')
DESK = dict(viewport={'width': 1280, 'height': 800}, is_mobile=False, has_touch=False)
IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
def B(pw): return pw.chromium.launch(args=C.CHROME_ARGS)
def mk(b, who='me', seed=None, **kw):
    kw.setdefault('seed', seed if seed is not None else C.world()); return C.CP(env, b, UID[who], C.ROLES[who], C.NAMES[who], **kw)
def desk(b, who='me', seed=None, **kw):
    kw['ctx'] = dict(DESK, permissions=['microphone', 'camera']); return mk(b, who, seed, **kw)
def newest(p, room='general', uid=None):
    d = [x for x in p.room_docs(room) if (uid or UID['me']) == x.get('uid')]; d.sort(key=lambda x: x['createdAt']['__ts']); return d[-1] if d else None
def vis(pg, sel): return pg.evaluate("s=>{const e=document.querySelector(s);if(!e)return false;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.display!=='none'&&c.visibility!=='hidden'&&!e.hidden}", sel)
def box(pg, sel): return pg.evaluate("s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right,b:r.bottom}}", sel)
def jpeg(w, h, kind='grad'):
    im = Image.new('RGB', (w, h)); px = im.load()
    for y in range(0, h):
        for x in range(0, w): px[x, y] = ((x * 255) // w, (y * 255) // h, 120)
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=85); return buf.getvalue()
def tap(p, sel): (p.pg.click if p.w >= 760 else p.pg.tap)(sel)
def mic_spy(pg):
    """Catat semua stream mikrofon agar bisa dipastikan trek dilepas (lampu mikrofon mati) setelah kirim/batal/hapus."""
    pg.evaluate("""()=>{window.__streams=[];const o=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{const s=await o(c);window.__streams.push(s);return s}}""")
def mic_live(pg): return pg.evaluate("()=>window.__streams.flatMap(s=>s.getTracks()).filter(t=>t.readyState==='live').length")
def mic_n(pg): return pg.evaluate("()=>window.__streams.length")

def t_attach(b):
    p = desk(b).room(); pg = p.pg
    ok(not vis(pg, '#attm'), 'menu lampiran tertutup di awal')
    pg.click('#att'); pg.wait_for_timeout(150)
    labels = pg.eval_on_selector_all('#attm button:not([hidden])', 'e=>e.map(x=>x.textContent.trim())')
    ok(vis(pg, '#attm') and labels == ['Foto / Galeri'], f'desktop: hanya item yang BENAR-BENAR berfungsi (tanpa Video/Dokumen palsu): {labels}')
    ok(pg.get_attribute('#att', 'aria-expanded') == 'true' and pg.get_attribute('#attm', 'role') == 'menu', 'aksesibilitas: aria-expanded + role=menu')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100); ok(not vis(pg, '#attm') and pg.evaluate("document.activeElement.id") == 'att', 'Escape menutup menu & fokus kembali ke tombol lampiran')
    pg.click('#att'); pg.click('#feed', position={'x': 40, 'y': 40}); pg.wait_for_timeout(120); ok(not vis(pg, '#attm'), 'klik di luar menutup menu')
    pg.click('#att'); pg.wait_for_timeout(100)
    with pg.expect_file_chooser(timeout=3000) as fc: pg.click('#attg')
    ok(fc.value.is_multiple() is False, 'Foto/Galeri membuka pemilih berkas (gambar)'); ok(not vis(pg, '#attm'), 'menu menutup setelah memilih')
    ok(pg.get_attribute('#file', 'accept') == 'image/*', 'pemilih hanya menerima gambar (sesuai kemampuan room)')
    p.shot('chat-attach-menu-desktop'); p.clean('attach'); p.close()
    m = mk(b).room(); pg = m.pg; pg.tap('#att'); pg.wait_for_timeout(150)
    labels = pg.eval_on_selector_all('#attm button:not([hidden])', 'e=>e.map(x=>x.textContent.trim())')
    ok(labels == ['Foto / Galeri', 'Kamera'], f'layar sentuh: Foto/Galeri + Kamera ({labels})')
    ok(pg.get_attribute('#cam', 'capture') == 'environment' and pg.get_attribute('#cam', 'accept') == 'image/*', 'Kamera memakai input capture (kamera belakang) khusus gambar')
    bx = box(pg, '#attm'); ok(bx['x'] >= 0 and bx['r'] <= 390 and bx['y'] >= 0 and all(x['h'] >= 43.5 for x in pg.eval_on_selector_all('#attm button:not([hidden])', 'e=>e.map(x=>({h:x.getBoundingClientRect().height}))')), f'menu di dalam layar, target >= 44px {bx}')
    m.shot('chat-attach-menu-mobile'); m.clean('attach-mobile'); m.close()
    q = mk(b).room('profit'); pg = q.pg; pg.tap('#att'); pg.wait_for_timeout(150)
    ok('Format profit' in pg.eval_on_selector_all('#attm button:not([hidden])', 'e=>e.map(x=>x.textContent.trim())'), 'room Pamer Profit: item "Format profit" tersedia')
    pg.tap('#pfb'); pg.wait_for_timeout(150); ok(pg.input_value('#in').startswith('Market Setup #'), 'item "Format profit" mengisi templat ke input')
    ok(not vis(pg, '#vnb') and vis(pg, '#send'), 'room tanpa voice (Pamer Profit): tombol kirim di kanan, tidak ada tombol voice palsu')
    q.clean('attach-profit'); q.close()

def t_image(b):
    ok_p = os.path.join(TMP, 'land.jpg'); open(ok_p, 'wb').write(jpeg(1600, 900))
    p = desk(b).room(); pg = p.pg; n0 = len(p.room_docs())
    pg.set_input_files('#file', ok_p); pg.wait_for_selector('#pv #pvi[src^="data:image/jpeg"]', timeout=6000)
    ok(vis(pg, '#pv') and pg.inner_text('#pvt') == 'Foto siap dikirim' and 'KB' in pg.inner_text('#pvs'), f'pratinjau foto + ukuran terkompres ({pg.inner_text("#pvs")!r})')
    ok(vis(pg, '#send') and not vis(pg, '#vnb') and pg.get_attribute('#in', 'placeholder') == 'Tambahkan keterangan…', 'ada foto → tombol kirim menggantikan voice; placeholder keterangan')
    d = pg.evaluate("()=>{const i=document.getElementById('pvi');return {w:i.naturalWidth,h:i.naturalHeight}}")
    ok(max(d['w'], d['h']) <= 900 and abs(d['w'] / d['h'] - 16 / 9) < 0.02, f'kompresi: sisi terpanjang <= 900px, rasio dipertahankan {d}')
    pg.fill('#in', 'Keterangan chart H1'); pg.click('#send'); pg.wait_for_timeout(500); doc = newest(p)
    ok(len(p.room_docs()) == n0 + 1 and doc['img'].startswith('data:image/jpeg;base64,') and len(doc['img']) < 400000 and doc['body'] == 'Keterangan chart H1', f'foto + keterangan terkirim dalam SATU pesan ({len(doc["img"])} char)')
    ok(not vis(pg, '#pv') and pg.input_value('#in') == '', 'pratinjau & input bersih setelah kirim')
    r = pg.evaluate("id=>{const m=document.querySelector('[data-mid='+id+']'),b=m.querySelector('.bub'),i=m.querySelector('.pic'),t=m.querySelector('.tx'),f=m.querySelector('.ft .mt');const br=b.getBoundingClientRect(),ir=i.getBoundingClientRect();return {cap:t&&t.textContent,inb:ir.left>=br.left-.5&&ir.right<=br.right+.5,ratio:ir.width/ir.height,nat:i.naturalWidth/i.naturalHeight,time:f&&f.textContent}}", doc['id'])
    ok(r['cap'] == 'Keterangan chart H1' and r['inb'] and abs(r['ratio'] - r['nat']) / r['nat'] < 0.03 and re.fullmatch(r'\d\d:\d\d', r['time'] or ''), f'bubble: foto proporsional + keterangan + jam di dalam bubble {r}')
    # tombol melayang MSFX AI (desktop) tidak boleh menutupi kontrol composer / pratinjau
    pg2 = desk(b).room().pg; pg2.set_input_files('#file', ok_p); pg2.wait_for_selector('#pv #pvi[src^="data:image/jpeg"]', timeout=6000)
    hit = pg2.evaluate("()=>['#pvx','#send','#att','#in'].map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return [s,t===e||e.contains(t)]})")
    ok(all(x[1] for x in hit), f'desktop: tombol melayang MSFX AI tidak menutupi Batal/Kirim/Lampiran/Input {hit}')
    pg2.fill('#in', 'baris\n' * 8); pg2.dispatch_event('#in', 'input'); pg2.wait_for_timeout(250)
    hit = pg2.evaluate("()=>['#pvx','#send','#att'].map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return [s,t===e||e.contains(t)]})")
    ok(all(x[1] for x in hit) and box(pg2, '#in')['h'] <= 122, f'input multi-baris (tinggi {round(box(pg2, "#in")["h"])}px, maks 120): kontrol tetap bisa diketuk {hit}')
    p.shot('chat-image-desktop'); pg2.context.close(); p.clean('image'); p.close()
    # rasio berbeda di ponsel
    sizes = {'potret': (1000, 2000), 'panorama': (3000, 600), 'persegi': (800, 800)}
    for nm, (w, h) in sizes.items():
        fp = os.path.join(TMP, nm + '.jpg'); open(fp, 'wb').write(jpeg(w, h))
        m = mk(b).room(); pg = m.pg; pg.set_input_files('#file', fp); pg.wait_for_selector('#pv #pvi[src^="data:image/jpeg"]', timeout=6000); pg.tap('#send'); pg.wait_for_timeout(500); doc = newest(m)
        r = pg.evaluate("id=>{const m=document.querySelector('[data-mid='+id+']'),i=m.querySelector('.pic'),f=document.getElementById('feed').getBoundingClientRect(),r=i.getBoundingClientRect(),b=m.querySelector('.bub').getBoundingClientRect();return {ratio:r.width/r.height,nat:i.naturalWidth/i.naturalHeight,h:r.height,w:r.width,fw:f.width,inb:r.right<=b.right+.5&&r.left>=b.left-.5,ov:document.documentElement.scrollWidth<=innerWidth}}", doc['id'])
        ok(abs(r['ratio'] - r['nat']) / r['nat'] < 0.03 and r['h'] <= 0.52 * 844 + 2 and r['inb'] and r['ov'], f'mobile {nm} {w}×{h}: proporsional, tinggi <= 52% layar, tanpa overflow {r}')
        if nm == 'potret': m.shot('chat-image-mobile-portrait')
        m.clean('image-' + nm); m.close()

def t_image_err(b):
    p = desk(b).room(); pg = p.pg; base = len(p.room_docs())
    pg.set_input_files('#file', files=[{'name': 'x.jpg', 'mimeType': 'text/plain', 'buffer': b'bukan gambar'}]); pg.wait_for_timeout(500)
    ok('Gambar tidak bisa diproses' in pg.inner_text('#serr') and not vis(pg, '#pv'), f'berkas bukan gambar → galat jelas, pratinjau ditutup ({pg.inner_text("#serr")!r})')
    pg.set_input_files('#file', files=[{'name': 'rusak.jpg', 'mimeType': 'image/jpeg', 'buffer': b'\xff\xd8\xff\xe0garbage' * 20}]); pg.wait_for_timeout(700)
    ok('Gambar tidak bisa diproses' in pg.inner_text('#serr') and not vis(pg, '#pv'), 'gambar rusak → galat jelas, tidak macet')
    ok(len(p.room_docs()) == base, 'tidak ada pesan terkirim dari input yang gagal')
    # gagal kirim → foto tetap tersimpan → tombol "Coba lagi" benar-benar mengirim ulang (satu pesan, tanpa dobel)
    fp = os.path.join(TMP, 'err.jpg'); open(fp, 'wb').write(jpeg(800, 600)); n0 = len(p.room_docs())
    pg.set_input_files('#file', fp); pg.wait_for_selector('#pv #pvi[src^="data:image/jpeg"]', timeout=6000)
    pg.evaluate("()=>{window.__FS.deny=new Function('i',\"return i.op==='create'&&i.path.startsWith('rooms/')\")}")
    pg.fill('#in', 'ket'); pg.click('#send'); pg.wait_for_timeout(500)
    ok('gagal terkirim' in pg.inner_text('#serr') and vis(pg, '#pv') and 'Gagal terkirim' in pg.inner_text('#pvs') and pg.input_value('#in') == 'ket', f'gagal kirim: galat + foto & keterangan TETAP ada ({pg.inner_text("#pvs")!r})')
    ok(len(p.room_docs()) == n0 and pg.locator('#serr .lnk').count() == 1 and not pg.is_disabled('#send'), 'tidak ada pesan terkirim; tombol Coba lagi tersedia; tombol kirim aktif lagi')
    pg.evaluate("window.__FS.deny=null"); pg.click('#serr .lnk'); pg.wait_for_timeout(600); d = newest(p)
    ok(len(p.room_docs()) == n0 + 1 and d['body'] == 'ket' and d['img'].startswith('data:image/jpeg') and not vis(pg, '#pv'), '"Coba lagi" mengirim foto + keterangan yang sama (satu pesan)')
    # batalkan pratinjau
    pg.set_input_files('#file', fp); pg.wait_for_selector('#pv #pvi[src^="data:image/jpeg"]', timeout=6000); pg.click('#pvx'); pg.wait_for_timeout(150)
    ok(not vis(pg, '#pv') and vis(pg, '#vnb') and not vis(pg, '#send'), 'Batal pada pratinjau → composer kembali (voice di kanan)')
    p.clean('image-err'); p.close()

def t_voice(b):
    p = desk(b).room(); pg = p.pg; mic_spy(pg); n0 = len(p.room_docs())
    a, i_, v = box(pg, '#att'), box(pg, '#in'), box(pg, '#vnb')
    ok(a['x'] < i_['x'] < v['x'] and v['w'] >= 43.5 and v['h'] >= 43.5, 'voice di KANAN, lampiran KIRI, input tengah; target >= 44px')
    pg.click('#vnb'); pg.wait_for_selector('#vrec:not([hidden])', timeout=5000); pg.wait_for_timeout(1500)
    ok(vis(pg, '#vrec') and not vis(pg, '#crow') and mic_n(pg) == 1 and mic_live(pg) == 1, 'rekam: bilah rekam tampil, composer biasa tersembunyi, mikrofon aktif (1 stream)')
    t = pg.inner_text('#vrt'); ok(re.fullmatch(r'0:0[1-3] / 0:45', t) is not None, f'timer berjalan + batas 0:45 ({t!r})')
    bars = pg.evaluate("()=>{const w=document.getElementById('vrw');return {n:w.childElementCount,hs:[...w.children].map(x=>parseFloat(x.style.height)||0)}}"); ok(bars['n'] == 38 and all(h >= 4 for h in bars['hs']), f'gelombang langsung: 38 batang (bukan-iOS) tinggi {min(bars["hs"]):.0f}-{max(bars["hs"]):.0f}px')
    ok(all(box(pg, s)['w'] >= 43.5 and box(pg, s)['h'] >= 43.5 for s in ('#vrx', '#vrs')) and box(pg, '#vrec')['h'] >= 44, 'tombol batal & selesai >= 44px')
    p.shot('chat-voice-record-desktop')
    pg.click('#vrs'); pg.wait_for_selector('#vprev:not([hidden])', timeout=6000); pg.wait_for_timeout(300)
    ok(vis(pg, '#vprev') and not vis(pg, '#vrec') and mic_live(pg) == 0, 'selesai → pratinjau tampil, mikrofon DILEPAS')
    dur = pg.inner_text('#vpd'); ok(re.fullmatch(r'0:0[1-4]', dur) is not None, f'pratinjau: durasi {dur}')
    pg.click('#vpp'); pg.wait_for_timeout(500); lbl = pg.get_attribute('#vpp', 'aria-label')
    ok(lbl == 'Jeda pratinjau', f'pratinjau diputar (tombol berubah menjadi Jeda) {lbl!r}')
    pg.click('#vpp'); pg.wait_for_timeout(250); ok(pg.get_attribute('#vpp', 'aria-label') == 'Putar pratinjau', 'jeda pratinjau bekerja')
    p.shot('chat-voice-preview-desktop')
    ok(len(p.room_docs()) == n0, 'belum ada pesan terkirim sebelum konfirmasi kirim')
    pg.click('#vps'); pg.wait_for_timeout(700); d = newest(p)
    ok(len(p.room_docs()) == n0 + 1 and d['voice'].startswith('data:audio/') and ';base64,' in d['voice'] and d['body'] == '' and 1 <= d['dur'] <= 5 and len(d['voice']) < 390000, f'terkirim: {d["voice"][:30]}… dur={d["dur"]} ({len(d["voice"])} char)')
    ok(not vis(pg, '#vprev') and vis(pg, '#crow') and pg.inner_text('#serr') == '', 'composer kembali normal, tanpa galat')
    r = pg.evaluate("id=>{const m=document.querySelector('[data-mid='+id+']');return {vn:!!m.querySelector('.vn'),t:m.querySelector('.ft .mt').textContent,dur:m.querySelector('.vn span').textContent}}", d['id'])
    ok(r['vn'] and re.fullmatch(r'\d\d:\d\d', r['t']) and re.fullmatch(r'0:0\d', r['dur']), f'bubble voice: pemutar + durasi + jam {r}')
    ok(any(x['body'].get('kind') == 'room' and x['body'].get('mid') == d['id'] for x in p.pushes), 'push room dikirim untuk voice note')
    # putar di feed
    pg.click(f'[data-mid={d["id"]}] .vnp'); pg.wait_for_timeout(500); ok(pg.inner_text(f'[data-mid={d["id"]}] .vnp') == '⏸', 'putar voice note di feed → tombol jeda')
    pg.click(f'[data-mid={d["id"]}] .vnp'); pg.wait_for_timeout(200); ok(pg.inner_text(f'[data-mid={d["id"]}] .vnp') == '▶', 'jeda voice note di feed')
    # batalkan saat merekam
    pg.click('#vnb'); pg.wait_for_selector('#vrec:not([hidden])'); pg.wait_for_timeout(700); pg.click('#vrx'); pg.wait_for_timeout(400)
    ok(not vis(pg, '#vrec') and not vis(pg, '#vprev') and vis(pg, '#crow') and mic_live(pg) == 0 and len(p.room_docs()) == n0 + 1, 'batal saat merekam: tidak ada pratinjau/pesan, mikrofon dilepas')
    # hapus dari pratinjau
    pg.click('#vnb'); pg.wait_for_selector('#vrec:not([hidden])'); pg.wait_for_timeout(1200); pg.click('#vrs'); pg.wait_for_selector('#vprev:not([hidden])'); pg.click('#vpx'); pg.wait_for_timeout(300)
    ok(not vis(pg, '#vprev') and vis(pg, '#crow') and len(p.room_docs()) == n0 + 1 and mic_live(pg) == 0, 'hapus di pratinjau: tidak ada pesan, composer kembali')
    # terlalu pendek
    pg.click('#vnb'); pg.wait_for_selector('#vrec:not([hidden])'); pg.wait_for_timeout(120); pg.click('#vrs'); pg.wait_for_timeout(500)
    ok('terlalu pendek' in pg.inner_text('#serr') and not vis(pg, '#vprev') and len(p.room_docs()) == n0 + 1 and mic_live(pg) == 0, f'rekaman < 1 dtk ditolak dengan pesan jelas ({pg.inner_text("#serr")!r})')
    # tidak bisa merekam sambil membalas
    pg.hover('[data-mid=m06] .bub'); pg.click('[data-mid=m06] [data-rp]'); pg.click('#vnb'); pg.wait_for_timeout(250)
    ok('Batalkan balasan' in pg.inner_text('#serr') and not vis(pg, '#vrec'), 'sedang membalas → voice ditolak dengan petunjuk')
    p.clean('voice'); p.close()

def t_voice_fail(b):
    p = desk(b).room(); pg = p.pg; mic_spy(pg); n0 = len(p.room_docs())
    pg.evaluate("()=>{const e=new Error('x');e.name='NotAllowedError';navigator.mediaDevices.getUserMedia=async()=>{throw e}}")
    pg.click('#vnb'); pg.wait_for_timeout(400)
    ok('Izin mikrofon ditolak' in pg.inner_text('#serr') and not vis(pg, '#vrec') and vis(pg, '#crow'), f'izin mikrofon ditolak → petunjuk jelas, composer utuh ({pg.inner_text("#serr")!r})')
    pg.evaluate("()=>{const e=new Error('x');e.name='NotFoundError';navigator.mediaDevices.getUserMedia=async()=>{throw e}}")
    pg.click('#vnb'); pg.wait_for_timeout(300); ok(pg.inner_text('#serr') != '' and 'ditolak' not in pg.inner_text('#serr'), f'mikrofon tidak ada → pesan berbeda & jelas ({pg.inner_text("#serr")!r})')
    p.close()
    q = desk(b).room(); pg = q.pg; mic_spy(pg)
    pg.click('#vnb'); pg.wait_for_selector('#vrec:not([hidden])'); pg.wait_for_timeout(1300); pg.click('#vrs'); pg.wait_for_selector('#vprev:not([hidden])')
    pg.evaluate("()=>{window.__FS.deny=new Function('i',\"return i.op==='create'&&i.path.startsWith('rooms/')\")}")
    pg.click('#vps'); pg.wait_for_timeout(600)
    ok('Voice note gagal terkirim' in pg.inner_text('#serr') and vis(pg, '#vprev') and not pg.is_disabled('#vps') and len(q.room_docs()) == n0, f'gagal kirim: galat + pratinjau TETAP ada + tombol kirim aktif ({pg.inner_text("#serr")!r})')
    ok(pg.locator('#serr .lnk').count() == 1, 'tombol "Coba lagi" tersedia')
    pg.evaluate("window.__FS.deny=null"); pg.click('#serr .lnk'); pg.wait_for_timeout(700)
    ok(len(q.room_docs()) == n0 + 1 and newest(q).get('voice', '').startswith('data:audio/') and not vis(pg, '#vprev'), '"Coba lagi" benar-benar mengirim voice note (satu pesan; bukan tombol mati)')
    ok(pg.inner_text('#serr') == '' and mic_live(pg) == 0, 'galat dibersihkan; mikrofon dilepas')
    q.clean('voice-fail'); q.close()

def t_voice_mobile(b):
    p = mk(b).room(); pg = p.pg; mic_spy(pg); n0 = len(p.room_docs())
    pg.tap('#vnb'); pg.wait_for_selector('#vrec:not([hidden])', timeout=5000); pg.wait_for_timeout(1300)
    bb = box(pg, '#vrec'); ok(bb['x'] >= 0 and bb['r'] <= 390 and bb['h'] >= 44, f'mobile: bilah rekam di dalam layar {bb}')
    p.shot('chat-voice-record-mobile'); pg.tap('#vrs'); pg.wait_for_selector('#vprev:not([hidden])', timeout=6000)
    bb = box(pg, '#vprev'); ok(bb['x'] >= 0 and bb['r'] <= 390 and all(box(pg, s)['w'] >= 43.5 for s in ('#vpx', '#vpp', '#vps')), f'mobile: pratinjau muat & target >= 44px {bb}')
    p.shot('chat-voice-preview-mobile'); pg.tap('#vps'); pg.wait_for_timeout(700)
    ok(len(p.room_docs()) == n0 + 1 and newest(p)['voice'].startswith('data:audio/'), 'mobile (sentuh): rekam → pratinjau → kirim')
    ov = pg.evaluate("()=>document.documentElement.scrollWidth<=innerWidth"); ok(ov, 'tanpa overflow horizontal'); p.clean('voice-mobile'); p.close()
    # jalur iOS (UA iPhone di Chromium — BUKAN WebKit): gelombang langsung dimatikan, hanya timer + penanda rekam; pratinjau memakai batang datar
    q = C.CP(env, b, UID['me'], 'MEMBER', NAMES['me'], ctx=dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=IOS_UA, permissions=['microphone', 'camera']), seed=C.world()).room(); pg = q.pg; mic_spy(pg)
    pg.tap('#vnb'); pg.wait_for_selector('#vrec:not([hidden])', timeout=5000); pg.wait_for_timeout(1300)
    hs = pg.evaluate("()=>[...document.getElementById('vrw').children].map(x=>parseFloat(x.style.height)||0)"); ok(max(hs) <= 4.5, f'jalur iOS (UA): tidak memakai AnalyserNode (batang datar {max(hs):.1f}px) — perilaku nyata di iPhone NOT TESTED')
    pg.tap('#vrs'); pg.wait_for_selector('#vprev:not([hidden])', timeout=6000); pg.tap('#vps'); pg.wait_for_timeout(700)
    ok(newest(q)['voice'].startswith('data:audio/') and mic_live(pg) == 0, 'jalur iOS (UA): rekam → kirim tetap berjalan, mikrofon dilepas')
    q.clean('voice-ios-ua'); q.close()

def t_dm(b):
    cid = '_'.join(sorted([UID['me'], UID['adm']]))
    seed = C.world({'conversations/' + cid: {'members': sorted([UID['me'], UID['adm']]), 'lastText': 'Halo juga', 'lastFrom': UID['adm'], 'lastType': 'text', 'lastAt': C.ts(C.NOW - 5 * C.MIN), 'createdAt': C.ts(C.NOW - 86400000), 'unread': {UID['me']: 0, UID['adm']: 0}, 'readAt': {}, 'deliveredAt': {}, 'typing': {}},
                    'conversations/%s/messages/d1' % cid: {'uid': UID['adm'], 'type': 'text', 'body': 'Halo juga', 'createdAt': C.ts(C.NOW - 5 * C.MIN)}})
    for who, ctx in (('mobile', None), ('desktop', dict(DESK, permissions=['microphone', 'camera']))):
        p = mk(b, seed=seed, ctx=ctx) if ctx else mk(b, seed=seed); pg = p.pg; pg.wait_for_timeout(500)
        pg.click(f'#dmlist [data-c="{cid}"]') if who == 'desktop' else pg.tap(f'#dmlist [data-c="{cid}"]'); pg.wait_for_selector('#v-app.indm', timeout=6000); pg.wait_for_timeout(500)
        a, i_, e_, v, s = (box(pg, x) for x in ('#dmatt', '#dmin', '#dmemob', '#dmvn', '#dmsend'))
        ok(a['x'] < i_['x'] and i_['r'] <= e_['x'] + 1 and e_['x'] < v['x'], f'DM {who}: lampiran KIRI · input TENGAH · emoji · voice KANAN (x: {round(a["x"])}<{round(i_["x"])}<{round(e_["x"])}<{round(v["x"])})')
        # Invarian yang sebenarnya penting: urutan fokus (DOM) harus sama dengan
        # urutan yang DILIHAT pengguna. Dihitung dari posisi nyata, bukan dari
        # daftar tetap — supaya menambah tombol baru tidak membuat tes ini
        # "gagal" padahal urutannya benar, dan tetap menangkap kalau salah.
        baris = pg.evaluate("""()=>[...document.querySelectorAll('#dmrow > *')]
            .filter(e=>e.id && e.getBoundingClientRect().width>0)
            .map(e=>({id:e.id, x:e.getBoundingClientRect().x}))""")
        dom = [e['id'] for e in baris]
        lihat = [e['id'] for e in sorted(baris, key=lambda e: e['x'])]
        ok(dom == lihat, f'DM {who}: urutan DOM = urutan visual (tab/pembaca layar) DOM={dom} visual={lihat}')
        ok('dmstb' in dom, f'DM {who}: tombol stiker ada di baris komposer {dom}')
        ok(vis(pg, '#dmvn') and box(pg, '#dmvn')['w'] >= 43.5 and box(pg, '#dmatt')['w'] >= 43.5 and i_['h'] >= 43.5, f'DM {who}: voice tampil saat kosong; target >= 44px')
        pg.fill('#dmin', 'Halo'); pg.dispatch_event('#dmin', 'input'); pg.wait_for_timeout(150)
        ok(not vis(pg, '#dmvn') and vis(pg, '#dmsend'), f'DM {who}: ada teks → tombol kirim menggantikan voice')
        n0 = pg.evaluate("()=>[...window.__FS.d.keys()].filter(k=>k.startsWith('conversations/%s/messages/')).length" % cid)
        pg.click('#dmsend') if who == 'desktop' else pg.tap('#dmsend'); pg.wait_for_timeout(600)
        n1 = pg.evaluate("()=>[...window.__FS.d.keys()].filter(k=>k.startsWith('conversations/%s/messages/')).length" % cid)
        ok(n1 == n0 + 1 and pg.input_value('#dmin') == '', f'DM {who}: kirim teks tetap berfungsi (DM lama tidak rusak)')
        ts_ = pg.evaluate("()=>[...document.querySelectorAll('#dmfeed .dmm, #dmfeed [data-id]')].length"); ok(ts_ >= 2, f'DM {who}: pesan lama & baru tampil ({ts_})')
        if who == 'desktop':   # pratinjau lampiran DM tidak tertutup tombol melayang MSFX AI
            fp = os.path.join(TMP, 'dm.jpg'); open(fp, 'wb').write(jpeg(640, 480)); pg.set_input_files('#dmfile', fp); pg.wait_for_selector('#dmpv', state='visible', timeout=6000); pg.wait_for_timeout(400)
            hit = pg.evaluate("()=>['#dmpvx','#dmsend','#dmatt'].map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return [s,t===e||e.contains(t)]})")
            ok(all(x[1] for x in hit), f'DM desktop: pratinjau lampiran & tombol tidak tertutup MSFX AI {hit}')
        p.shot(f'chat-dm-composer-{who}'); p.clean('dm-' + who); p.close()

with sync_playwright() as pw:
    b = B(pw)
    for name, fn in list(globals().items()):
        if name.startswith('t_') and (not ONLY or re.search(ONLY, name[2:])):
            print('==', name, flush=True); fn(b)
    b.close()
env.stop(); sys.exit(1 if env.summary() else 0)
