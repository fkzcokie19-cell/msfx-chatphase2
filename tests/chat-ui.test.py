# Uji tampilan & perilaku CHAT ROOM v48 (index.html ASLI di Chromium; Firestore = tiruan di memori; push = rute tiruan).
# Membuktikan sisi KLIEN: tata letak bubble/timestamp/tanggal/grup, header, composer (lampiran kiri · input tengah · voice/kirim kanan), aksi pesan, banner pin + hak sematkan (di UI), navigasi.
# TIDAK membuktikan: Security Rules sebenarnya (lihat chat-rules.test.js + emulator NOT TESTED), iPhone Safari/WebView, papan ketik virtual nyata, safe-area/notch nyata, Firestore/FCM sungguhan.
# Jalankan: python3 tests/chat-ui.test.py      (SHOTS=1 → simpan screenshot ke tests/chat/shots)      ONLY=pola → hanya fungsi t_<pola>
import os, sys, re, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import chatfs as C
from chatfs import UID, NAMES
from playwright.sync_api import sync_playwright
env = C.Env(); ok = env.ok
ONLY = os.environ.get('ONLY', '')
def B(pw): return pw.chromium.launch(args=C.CHROME_ARGS)
def mk(b, who='me', **kw):
    kw.setdefault('seed', C.world()); return C.CP(env, b, UID[who], C.ROLES[who], C.NAMES[who], **kw)
def box(pg, sel): return pg.evaluate("s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right,b:r.bottom}}", sel)
def act(pg, mid, which):
    """Munculkan aksi pesan lalu klik tombol: desktop = hover; layar sentuh = ketuk baris footer bubble."""
    if pg.viewport_size['width'] < 760:
        sel = pg.evaluate("m=>document.querySelector('[data-mid='+m+']').classList.contains('sel')", mid)
        if not sel: pg.tap(f'[data-mid={mid}] .bub .ft'); pg.wait_for_timeout(200)
    else: pg.hover(f'[data-mid={mid}] .bub'); pg.wait_for_timeout(150)
    pg.click(f'[data-mid={mid}] [{which}]')
def vis(pg, sel): return pg.evaluate("s=>{const e=document.querySelector(s);if(!e)return false;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.display!=='none'&&c.visibility!=='hidden'}", sel)

def t_layout(b):
    p = mk(b).room(); pg = p.pg
    ok('Chats' not in pg.inner_text('#rname') and 'Diskusi Eksklusif' in pg.inner_text('#rname'), 'header: nama room tampil')
    sub = pg.inner_text('#rsub'); ok(re.search(r'\d+ member', sub) is not None, f'header: subtitle jumlah member/online ({sub!r})')
    ok(not vis(pg, '.ch .live') and not vis(pg, '.ch .badge'), 'header: chip LIVE/ACTIVE disembunyikan (ringkas)')
    h = box(pg, '.ch'); ok(h and h['h'] <= 66, f'header ringkas (tinggi {h and round(h["h"])}px)')
    ok(all(box(pg, s)['w'] >= 40 and box(pg, s)['h'] >= 40 for s in ('#back', '#sbtn', '#bell', '#cjoin')), 'header: target sentuh tombol >= 40px')
    pb = box(pg, '#pinbar'); ok(pb is not None and vis(pg, '#pinbar') and abs(pb['y'] - h['b']) <= 1.5, 'banner pin tepat di bawah header')
    # bubble pertama dalam kelompok: avatar + nama + badge peran
    mod = pg.evaluate("""()=>{const m=[...document.querySelectorAll('#feed .m')].find(x=>x.dataset.mid==='m02');return m?{av:!!m.querySelector('.av[data-pf]'),nm:(m.querySelector('.h b')||{}).textContent,h:(m.querySelector('.h')||{}).textContent}:null}""")
    ok(mod and mod['av'] and mod['nm'] == NAMES['mod'] and 'MODERATOR' in mod['h'], f'bubble: avatar + nama + badge peran MODERATOR {mod}')
    adm = pg.evaluate("""()=>{const m=document.querySelector('#feed .m[data-mid="m10"]');return m.querySelector('.h .vbadge')?1:0}""")
    ok(adm == 1, 'bubble: centang verified untuk Founder tetap tampil')
    # timestamp kanan-bawah di SETIAP jenis bubble
    kinds = {'teks': 'm03', 'teks panjang': 'm05', 'foto': 'm06', 'voice': 'm07', 'balasan': 'm08', 'tanpa spasi': 'm09', 'mention': 'm10', 'lama': 'm11'}
    for k, mid in kinds.items():
        r = pg.evaluate("""mid=>{const m=document.querySelector('#feed .m[data-mid="'+mid+'"]');if(!m)return null;const b=m.querySelector('.bub').getBoundingClientRect(),t=m.querySelector('.ft .mt');if(!t)return {no:1};const r=t.getBoundingClientRect();return {txt:t.textContent,dr:b.right-r.right,db:b.bottom-r.bottom,inb:r.right<=b.right+0.5&&r.bottom<=b.bottom+0.5&&r.left>=b.left&&r.top>=b.top}}""", mid)
        ok(r and r.get('txt') and re.fullmatch(r'\d\d:\d\d', r['txt']) and r['inb'] and r['dr'] <= 22 and r['db'] <= 14, f'timestamp kanan-bawah ({k}): {r}')
    # pemisah tanggal
    dv = pg.eval_on_selector_all('#feed .dv span', 'e=>e.map(x=>x.textContent.trim())')
    ok(dv[-1] == 'Hari ini' and 'Kemarin' in dv and len(dv) >= 3 and re.search(r'\d{4}', dv[0]) is not None, f'pemisah tanggal: {dv}')
    # pengelompokan: m04 mengikuti m03 (pengirim sama <5 menit) → .g tanpa nama; m03 bukan
    g = pg.evaluate("""()=>({g4:document.querySelector('[data-mid=m04]').classList.contains('g'),h4:!!document.querySelector('[data-mid=m04] .h'),g3:document.querySelector('[data-mid=m03]').classList.contains('g'),sp:!!document.querySelector('[data-mid=m04] .sp'),mine:document.querySelector('[data-mid=m05]').classList.contains('mine'),notm:!document.querySelector('[data-mid=m03]').classList.contains('mine')})""")
    ok(g['g4'] and not g['h4'] and not g['g3'] and g['sp'] and g['mine'] and g['notm'], f'pengelompokan & sisi pesan sendiri/orang lain {g}')
    # tidak ada overflow horizontal, teks tanpa spasi membungkus dalam bubble
    ov = pg.evaluate("""()=>{const f=document.getElementById('feed'),b=document.querySelector('[data-mid=m09] .bub').getBoundingClientRect(),fr=f.getBoundingClientRect();return {sw:f.scrollWidth,cw:f.clientWidth,doc:document.documentElement.scrollWidth,iw:innerWidth,inside:b.right<=fr.right+0.5&&b.left>=fr.left-0.5}}""")
    ok(ov['sw'] <= ov['cw'] + 1 and ov['doc'] <= ov['iw'] and ov['inside'], f'tanpa overflow horizontal (teks tanpa spasi) {ov}')
    # foto: proporsional, keterangan di dalam bubble yang sama
    im = pg.evaluate("""()=>{const i=document.querySelector('[data-mid=m06] .pic');const r=i.getBoundingClientRect();return {ratio:r.width/r.height,nat:i.naturalWidth/i.naturalHeight,cap:!!i.closest('.bub').querySelector('.tx'),h:r.height}}""")
    ok(abs(im['ratio'] - im['nat']) / im['nat'] < 0.03 and im['cap'] and im['h'] <= 0.52 * 844 + 2, f'foto proporsional + keterangan dalam bubble {im}')
    # composer
    a, i_, v = box(pg, '#att'), box(pg, '#in'), box(pg, '#vnb')
    ok(a and i_ and v and a['x'] < i_['x'] < v['x'] and a['r'] <= i_['x'] and i_['r'] <= v['x'], f'composer: lampiran KIRI · input TENGAH · voice KANAN {round(a["x"])}<{round(i_["x"])}<{round(v["x"])}')
    ok(not vis(pg, '#send') and vis(pg, '#vnb'), 'composer kosong: tombol voice tampil, tombol kirim tersembunyi')
    ok(all(box(pg, s)['w'] >= 43.5 and box(pg, s)['h'] >= 43.5 for s in ('#att', '#vnb')) and box(pg, '#in')['h'] >= 43.5, 'composer: target sentuh >= 44px')
    pg.fill('#in', 'Halo'); pg.dispatch_event('#in', 'input'); pg.wait_for_timeout(100)
    ok(vis(pg, '#send') and not vis(pg, '#vnb'), 'mengetik: tombol kirim menggantikan voice (posisi kanan sama)')
    s2 = box(pg, '#send'); ok(abs(s2['x'] - v['x']) <= 1, 'tombol kirim menempati posisi tombol voice')
    pg.fill('#in', ''); pg.dispatch_event('#in', 'input'); pg.wait_for_timeout(80)
    ok(vis(pg, '#vnb') and not vis(pg, '#send'), 'kolom dikosongkan: voice kembali')
    # teks panjang di composer: tumbuh sampai batas, tombol tetap terlihat, tidak menutupi
    pg.fill('#in', ('baris panjang untuk menguji composer ' * 14)); pg.dispatch_event('#in', 'input'); pg.wait_for_timeout(200)
    ib = box(pg, '#in'); ok(60 < ib['h'] <= 136 and box(pg, '#send')['b'] <= 844 and box(pg, '#send')['w'] >= 43.5, f'composer teks panjang: tinggi {round(ib["h"])}px (maks 132) & kirim tetap terlihat')
    p.shot('layout-m-dark'); p.clean('layout'); p.close()

def t_light(b):
    p = mk(b, theme='light').room(); pg = p.pg
    lum = lambda c: pg.evaluate("c=>{const m=c.match(/[\\d.]+/g).map(Number);const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2])}", c)
    col = pg.evaluate("()=>[getComputedStyle(document.querySelector('[data-mid=m03] .tx')).color,getComputedStyle(document.body).backgroundColor,getComputedStyle(document.querySelector('[data-mid=m03] .bub')).backgroundColor]")
    ok(lum(col[0]) < 0.15, f'tema terang: teks gelap {col[0]}')
    ratio = (max(lum(col[0]), lum('rgb(255,255,255)')) + .05) / (min(lum(col[0]), lum('rgb(255,255,255)')) + .05)
    ok(ratio >= 7, f'tema terang: kontras teks vs bubble putih {ratio:.1f}:1')
    ok(pg.evaluate("document.documentElement.dataset.theme") == 'light', 'tema terang aktif')
    mt = pg.evaluate("()=>getComputedStyle(document.querySelector('[data-mid=m03] .mt')).color"); ok(lum(mt) < 0.3, f'tema terang: timestamp terbaca {mt}')
    ov = pg.evaluate("()=>document.documentElement.scrollWidth<=innerWidth"); ok(ov, 'tema terang: tanpa overflow')
    p.shot('layout-m-light'); p.clean('light'); p.close()
    q = mk(b, w=1254, h=900, theme='dark').room(); pg = q.pg
    f = box(pg, '#feed'); rows = pg.evaluate("()=>[...document.querySelectorAll('#feed .m')].map(m=>{const r=m.getBoundingClientRect();return [r.x,r.right]})")
    ok(max(r[1] - r[0] for r in rows) <= 722, 'desktop: kolom pesan dibatasi (<= 720px) agar bubble sendiri tidak terlalu jauh')
    mine = pg.evaluate("()=>{const r=document.querySelector('[data-mid=m05] .bub').getBoundingClientRect();return r.right}")
    ok(mine < 1254 - 100, f'desktop: bubble sendiri tidak menempel tepi kanan / tertutup tombol MSFX AI (kanan={round(mine)})')
    ok(box(pg, '#att')['x'] < box(pg, '#in')['x'] < box(pg, '#vnb')['x'], 'desktop: urutan composer sama')
    q.shot('layout-d-dark'); q.clean('desktop'); q.close()

def t_tools(b):
    p = mk(b, w=1254, h=900).room(); pg = p.pg
    op = lambda mid: pg.evaluate("m=>getComputedStyle(document.querySelector('[data-mid='+m+'] .tools')).opacity", mid)
    ok(op('m03') == '0', 'desktop: aksi pesan tersembunyi saat tidak di-hover')
    pg.hover('[data-mid=m03] .bub'); pg.wait_for_timeout(250); ok(op('m03') == '1', 'desktop: aksi pesan muncul saat hover')
    pg.click('[data-mid=m03] [data-rp]'); pg.wait_for_timeout(150)
    ok(pg.is_visible('#rep') and 'Rina Trader' in pg.inner_text('#rep'), 'balas: kutipan tampil di composer')
    pg.fill('#in', 'Siap'); pg.dispatch_event('#in', 'input'); pg.click('#send'); pg.wait_for_timeout(500)
    d = [x for x in p.room_docs() if x.get('body') == 'Siap']
    ok(len(d) == 1 and d[0].get('replyTo') == 'm03' and d[0].get('replyName') == 'Rina Trader' and d[0]['uid'] == UID['me'], f'balas terkirim dengan replyTo/replyName {d and d[0].get("replyTo")}')
    # reaksi
    pg.hover('[data-mid=m04] .bub'); pg.click('[data-mid=m04] [data-pk]'); pg.wait_for_selector('.pick button'); pg.click('.pick [data-rx$="|fire"]'); pg.wait_for_timeout(300)
    m4 = p.doc('rooms/general/messages/m04'); ok(UID['me'] in (m4.get('reactions') or {}).get('fire', []), 'reaksi 🔥 tersimpan')
    ok(pg.locator('[data-mid=m04] .chip.on, [data-mid=m04] .chip').count() >= 1, 'reaksi tampil sebagai chip')
    # edit (prompt) & hapus (confirm) pesan sendiri
    pg.once('dialog', lambda dlg: dlg.accept('Pesan diedit')); pg.hover('[data-mid=m05] .bub'); pg.click('[data-mid=m05] [data-ed]'); pg.wait_for_timeout(400)
    m5 = p.doc('rooms/general/messages/m05'); ok(m5['body'] == 'Pesan diedit' and m5.get('editedAt'), 'edit pesan sendiri'); ok('diedit' in pg.inner_text('[data-mid=m05] .ft'), 'label "diedit" tampil di footer bubble')
    pg.once('dialog', lambda dlg: dlg.accept()); pg.hover('[data-mid=m08] .bub'); pg.click('[data-mid=m08] [data-dl]'); pg.wait_for_timeout(400)
    ok(p.doc('rooms/general/messages/m08') is None, 'hapus pesan sendiri')
    # member biasa tidak melihat hapus pesan orang lain / pin
    ok(pg.locator('[data-mid=m03] [data-dl]').count() == 0 and pg.locator('[data-pn]').count() == 0, 'member: tanpa tombol hapus pesan orang lain & tanpa tombol sematkan')
    p.clean('tools'); p.close()
    # layar sentuh: aksi tersembunyi sampai bubble diketuk
    t = mk(b).room(); pg = t.pg
    hh = lambda mid: pg.evaluate("m=>document.querySelector('[data-mid='+m+'] .tools').getBoundingClientRect().height", mid)
    ok(hh('m03') < 2, 'sentuh: aksi pesan tersembunyi secara bawaan')
    pg.tap('[data-mid=m03] .tx'); pg.wait_for_timeout(250); ok(hh('m03') > 20 and pg.evaluate("document.querySelector('[data-mid=m03]').classList.contains('sel')"), 'sentuh: ketuk bubble menampilkan aksi')
    pg.tap('[data-mid=m04] .tx'); pg.wait_for_timeout(250); ok(hh('m03') < 2 and hh('m04') > 20, 'sentuh: hanya satu pesan terpilih')
    pg.tap('[data-mid=m04] .tx'); pg.wait_for_timeout(250); ok(hh('m04') < 2, 'sentuh: ketuk lagi menyembunyikan')
    pg.tap('[data-mid=m03] .tx'); pg.wait_for_timeout(200)
    bs = pg.eval_on_selector_all('[data-mid=m03] .tools button', 'e=>e.map(x=>{const r=x.getBoundingClientRect();return [r.width,r.height]})')
    ok(bs and all(w >= 34 and h >= 34 for w, h in bs), f'sentuh: tombol aksi cukup besar {bs}')
    t.shot('tools-m'); t.clean('tools-touch'); t.close()

def t_roles(b):
    for who, can in (('adm', True), ('ad2', True), ('mod', False), ('me', False)):
        p = mk(b, who).room(); pg = p.pg
        n = pg.locator('[data-pn]').count(); x = pg.locator('#pinbar .pn-x').count()
        ok((n > 0) == can and (x > 0) == can, f'{C.ROLES[who]}: tombol sematkan/lepas sematan {"ada" if can else "tidak ada"} (pn={n}, x={x})')
        if who == 'mod': ok(pg.locator('[data-mid=m03] [data-dl]').count() == 1, 'MODERATOR: tetap boleh menghapus pesan (hak lama tidak berubah)')
        p.close()

def t_pin(b):
    p = mk(b, 'adm', w=390).room(); pg = p.pg
    ok(vis(pg, '#pinbar') and 'Pesan disematkan' in pg.inner_text('#pinbar') and NAMES['adm'] in pg.inner_text('#pinbar') and 'Aturan room' in pg.inner_text('#pinbar'), 'banner: judul + nama pengirim + cuplikan')
    # tap banner → lompat ke pesan asal
    pg.evaluate("document.getElementById('feed').scrollTop=document.getElementById('feed').scrollHeight"); pg.wait_for_timeout(150)
    pg.click('#pinbar .pn-b'); pg.wait_for_timeout(500)
    r = pg.evaluate("""()=>{const e=document.querySelector('[data-mid=m00]'),f=document.getElementById('feed').getBoundingClientRect(),b=e.getBoundingClientRect();return {inview:b.top>=f.top-2&&b.bottom<=f.bottom+2,flash:e.classList.contains('flash')}}""")
    ok(r['inview'] and r['flash'], f'tap banner: lompat ke pesan asal + sorot {r}')
    # sematkan pesan kedua (foto) → 2 pin, label 1/2, urutan terbaru dulu
    act(pg, 'm06', 'data-pn'); pg.wait_for_timeout(500)
    ok(p.doc('rooms/general/messages/m06').get('pinned') is True, 'sematkan: field pinned=true tertulis')
    t = pg.inner_text('#pinbar'); ok('1/2' in t and 'Cek chart' in t, f'banner multi-pin: 1/2 dan pin terbaru (foto) tampil lebih dulu ({t!r})')
    ok(pg.locator('[data-mid=m06] .h .pn').count() == 1, 'pesan tersemat diberi penanda pin pada bubble')
    pg.click('#pinbar .pn-b'); pg.wait_for_timeout(300); ok('2/2' in pg.inner_text('#pinbar'), 'tap banner berpindah ke pin berikutnya (2/2)')
    pg.click('#pinbar .pn-b'); pg.wait_for_timeout(300); ok('1/2' in pg.inner_text('#pinbar'), 'siklus kembali ke 1/2')
    # lepas sematan lewat ✕ banner
    pg.click('#pinbar .pn-x'); pg.wait_for_timeout(500); left = [x for x in p.room_docs() if x.get('pinned')]
    ok(len(left) == 1 and 'Pesan disematkan' in pg.inner_text('#pinbar') and '/2' not in pg.inner_text('#pinbar'), f'✕ banner melepas satu sematan (tersisa {len(left)})')
    # lepas lewat tombol pada pesan
    act(pg, left[0]['id'], 'data-pn'); pg.wait_for_timeout(500)
    ok(not [x for x in p.room_docs() if x.get('pinned')] and not vis(pg, '#pinbar'), 'semua sematan lepas → banner hilang')
    p.clean('pin'); p.close()
    # penolakan (simulasi Rules): pin ditolak → toast, dokumen tidak berubah
    q = mk(b, 'adm').room(); pg = q.pg; q.deny("return i.op==='update' && i.data && 'pinned' in i.data")
    act(pg, 'm03', 'data-pn'); pg.wait_for_timeout(500)
    ok(q.doc('rooms/general/messages/m03').get('pinned') is None, 'penolakan server (disimulasikan): dokumen tidak berubah')
    ok(pg.evaluate("document.getElementById('cxt')&&document.getElementById('cxt').classList.contains('on')") and 'Founder/Admin' in pg.inner_text('#cxt'), 'penolakan: pemberitahuan jelas ke pengguna')
    q.clean('pin-deny'); q.close()

def t_pin_member(b):
    p = mk(b, 'me').room(); pg = p.pg
    ok(vis(pg, '#pinbar') and pg.locator('#pinbar .pn-x').count() == 0, 'member: banner terlihat, tanpa tombol lepas sematan')
    pg.evaluate("document.getElementById('feed').scrollTop=document.getElementById('feed').scrollHeight"); pg.click('#pinbar .pn-b'); pg.wait_for_timeout(400)
    ok(pg.evaluate("document.querySelector('[data-mid=m00]').classList.contains('flash')"), 'member: tap banner melompat ke pesan')
    p.clean('pin-member'); p.close()

def t_pin_old(b):
    # pin sangat lama: 80 pesan baru > jendela 30 → pesan belum termuat; tap banner memuat & melompat; pesan terhapus → pemberitahuan
    ex = {}; base = C.at(5, 8, 0)
    ex['rooms/general/messages/old00'] = C.msg_at(UID['adm'], NAMES['adm'], 'PESAN LAMA DISEMATKAN', base, pinned=True)
    for i in range(1, 90): ex[f'rooms/general/messages/old{i:02d}'] = C.msg_at(UID['rin'] if i % 2 else UID['mod'], NAMES['rin'] if i % 2 else NAMES['mod'], f'riwayat {i}', base + i * 60000)
    w = C.world(ex); w.pop('rooms/general/messages/m00')
    p = mk(b, 'me', seed=w).room(); pg = p.pg
    ok(pg.locator('[data-mid=old00]').count() == 0, 'pin lama: belum termuat di daftar awal')
    reads0 = pg.evaluate("window.__FS.reads"); pg.click('#pinbar .pn-b'); pg.wait_for_timeout(900)
    ok(pg.locator('[data-mid=old00]').count() == 1, 'pin lama: termuat setelah tap banner')
    ok(pg.evaluate("document.querySelector('[data-mid=old00]').classList.contains('flash')"), 'pin lama: pesan disorot & di-scroll ke tengah')
    ok(pg.evaluate("window.__FS.reads") - reads0 <= 4, f'pin lama: satu kali muat terbatas (query tambahan {pg.evaluate("window.__FS.reads") - reads0})')
    p.clean('pin-old'); p.close()
    q = mk(b, 'me').room(); pg = q.pg
    pg.evaluate("window.__FS.d.delete('rooms/general/messages/m00'); window.__FS.L.forEach(l=>l.emit())"); pg.wait_for_timeout(500)
    ok(not vis(pg, '#pinbar'), 'pesan tersemat dihapus → banner hilang (tanpa sisa)')
    q.clean('pin-del'); q.close()

def t_pin_rooms(b):
    ex = {'rooms/gold/messages/g1': C.msg(UID['adm'], NAMES['adm'], 'Pin khusus room Gold', 30, pinned=True), 'rooms/gold/messages/g2': C.msg(UID['rin'], NAMES['rin'], 'obrolan gold', 20)}
    p = mk(b, 'me', seed=C.world(ex)).room(); pg = p.pg
    ok('Aturan room' in pg.inner_text('#pinbar'), 'room General: pin General')
    pg.click('#back'); pg.wait_for_timeout(500); p.room('gold')
    ok('Pin khusus room Gold' in pg.inner_text('#pinbar') and 'Aturan room' not in pg.inner_text('#pinbar'), 'pindah ke Gold: banner mengikuti room')
    pg.click('#back'); pg.wait_for_timeout(500); p.room('forex')
    ok(not vis(pg, '#pinbar'), 'room tanpa pin: banner tidak tampil')
    p.clean('pin-rooms'); p.close()

def t_nav(b):
    p = mk(b, 'me').room(); pg = p.pg
    pg.fill('#in', 'draft general'); pg.dispatch_event('#in', 'input')
    st = pg.evaluate("history.state && history.state.msfxChat || 0"); ok(st == 1, 'masuk room menambah satu entri riwayat')
    pg.go_back(); pg.wait_for_timeout(500)
    ok(not pg.evaluate("document.getElementById('v-app').classList.contains('inchat')"), 'tombol Back perangkat menutup room (kembali ke daftar)')
    p.room('gold')
    ok(pg.input_value('#in') == '', 'pindah room: draf room lain tidak terbawa')
    pg.click('#back'); pg.wait_for_timeout(450); p.room('general')
    ok(pg.input_value('#in') == 'draft general', 'kembali ke room: draf tersimpan per room')
    # scroll & muat pesan lama (45 pesan > jendela 30)
    ex = {f'rooms/gold/messages/h{i:02d}': C.msg_at(UID['rin'], NAMES['rin'], f'gold {i}', C.at(2, 8, 0) + i * 60000) for i in range(45)}
    q = mk(b, 'me', seed=C.world(ex)).room('gold', 800); pg = q.pg
    n0 = pg.locator('#feed .m').count(); ok(n0 == 30, f'jendela awal 30 pesan ({n0})')
    pg.evaluate("document.getElementById('feed').scrollTop=0"); pg.wait_for_timeout(900)
    n1 = pg.locator('#feed .m').count(); ok(n1 == 45, f'scroll ke atas memuat pesan lama ({n1})')
    first = pg.evaluate("()=>{const f=document.getElementById('feed').getBoundingClientRect(),m=document.querySelector('[data-mid=h14]');return m.getBoundingClientRect().top>=f.top}")
    ok(first, 'posisi baca tidak loncat setelah memuat pesan lama')
    q.clean('nav-scroll'); q.close(); p.clean('nav'); p.close()

def t_states(b):
    # error muat & pemisah: listener gagal → pesan jelas; offline/online banner tetap milik aplikasi
    p = mk(b, 'me', login=True); pg = p.pg
    pg.evaluate("window.__FS.deny=null")
    p.room(); ok(pg.locator('#feed .m').count() > 0, 'room termuat')
    p.close()
    q = mk(b, 'me', seed={}); pg = q.pg; q.room('forex', 500)
    ok('Belum ada pesan' in pg.inner_text('#feed'), 'room kosong: keadaan kosong tampil')
    q.clean('states'); q.close()

def t_viewport_dan_room_chart(b):
    """Tinggi layar saat papan ketik muncul, dan ruang gambar room chart."""
    IX = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'index.html'), encoding='utf-8').read()
    fit = IX.split("function fit() {")[1].split("\n}")[0]
    ok("h < ih * 0.35" in fit,
       'tinggi viewport yang tidak masuk akal DIABAIKAN — dulu dilatch, aplikasi menyusut jadi secuil layar')
    ok("let h = vv ? vv.height : ih" in fit, 'tinggi dihitung dari visualViewport bila tersedia')
    ok("ih - h > 120" in fit, 'deteksi papan ketik memakai tinggi yang sudah dibersihkan')
    ok('["focusin", "focusout"]' in IX and "setTimeout(fit, 700)" in IX,
       'diukur ulang setelah animasi papan ketik selesai, bukan sekali saja')
    ok('vv.addEventListener("scroll", re)' in IX, 'geseran viewport ikut memicu pengukuran ulang')

    ok('#feed.chartmode{overflow:hidden' in IX, 'room chart: #feed tidak ikut menggulir')
    ok('touch-action:none' in IX.split('#feed.chartmode{')[1].split('}')[0],
       'tarikan jari sampai utuh ke chart, tidak direbut gulir halaman')
    ok('#feed.chartmode #tvc{height:100%' in IX, 'chart memakai seluruh tinggi room')
    # Chart kini hidup di wadah PERMANEN (#tvhost) di luar #feed supaya gambar
    # mapping tidak hilang tiap pindah room. Yang dijaga tetap sama: chart
    # memakai seluruh ruang room, dan room lain kembali bisa digulir.
    ok('id="tvhost"' in IX, 'chart punya wadah permanen di luar daftar pesan')
    ok('#feed.chart-off{display:none}' in IX, 'daftar pesan disembunyikan saat chart tampil')
    ok('function chartShow(' in IX, 'chart ditampilkan/disembunyikan, bukan dibangun ulang')
    ok('h.querySelector("#tvc")' in IX, 'chart tidak dibangun dua kali')
    ok(re.search(r'F\.classList\.remove\("chartmode", "chart-off"\)', IX) is not None,
       'kelas DILEPAS saat pindah room — kalau tidak, room lain ikut tidak bisa digulir')
    ok('min-height:440px' not in IX, 'batas tinggi 440px yang menyempitkan area gambar sudah dibuang')

with sync_playwright() as pw:


    b = B(pw)
    for name, fn in list(globals().items()):
        if name.startswith('t_') and (not ONLY or re.search(ONLY, name[2:])):
            print('==', name, flush=True); fn(b)
    b.close()
env.stop(); sys.exit(1 if env.summary() else 0)
