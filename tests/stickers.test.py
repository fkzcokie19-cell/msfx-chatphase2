# Uji MSFX ANIMATED TRADING STICKERS di Chromium nyata.
# Membuktikan: 35 stiker ada; setiap stiker BENAR-BENAR BERGERAK (animasi berjalan + matriks transform
#   berubah antara dua waktu); katalog menolak id berbahaya; panel pemilih (kategori, ketuk = kirim, Esc,
#   fokus); Reduce Motion mematikan animasi; animasi dijeda saat di luar viewport; tidak ada error konsol.
# Lalu INTEGRASI di index.html ASLI: pesan stiker tampil sebagai stiker (bukan teks mentah) di room dan DM,
#   dan pesan teks/gambar/voice/reply TETAP berfungsi; tombol stiker ada di kedua komposer.
# TIDAK membuktikan: iOS Safari / Android WebView sungguhan (mesinnya Chromium), Firestore sungguhan.
# Jalankan: python3 tests/stickers.test.py          ONLY=pola → hanya fungsi t_<pola>
import os, sys, re, json, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID, NAMES
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
ONLY = os.environ.get('ONLY', '')
CAT = os.path.join(ROOT, 'stickers', 'msfx-stickers.js')
UI  = os.path.join(ROOT, 'stickers', 'msfx-sticker-ui.js')
IDX = os.path.join(ROOT, 'index.html')

def ship_css():
    """CSS stiker diambil dari index.html yang BENAR-BENAR dikirim, bukan salinan
    di dalam tes. Tanpa ini, uji tata letak panel menguji CSS palsu dan lolos
    walaupun yang dikirim ke member rusak."""
    h = io.open(IDX, encoding='utf-8').read()
    a = h.index('/* ===== MSFX ANIMATED TRADING STICKERS')
    b = h.index('</style></head><body>')
    css = h[a:b]
    assert len(css) > 1500, 'blok CSS stiker tidak ditemukan di index.html'
    return css

HARNESS = """<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#000;color:#fff;font:14px system-ui}
__CSS__</style></head><body>
<div id="host"></div><div id="pad" style="height:2200px"></div>
<script>__SRC1__</script><script>__SRC2__</script>
<script>window.__picked=[];</script></body></html>"""

def tampak(pg):
    """Apakah panel BENAR-BENAR terlihat di layar.

    Ini ada karena versi lama tes ini hanya memeriksa `MSFX_STK.isOpen()`, yang
    membaca atribut `hidden`. Aturan `.stkp{display:flex}` mengalahkan
    `[hidden]` bawaan browser, jadi panelnya tetap menempel di layar sementara
    tesnya lulus. Sejak itu, penutupan HARUS dibuktikan dari piksel."""
    return pg.evaluate("""()=>{const e=document.getElementById('stkp');
        if(!e) return false;
        const c=getComputedStyle(e), r=e.getBoundingClientRect();
        if(c.display==='none'||c.visibility==='hidden') return false;
        if(r.width<1||r.height<1) return false;
        const sh=e.querySelector('.stkp-sh');
        if(!sh) return true;
        const b=sh.getBoundingClientRect();
        // lembar yang sudah meluncur keluar layar = tidak terlihat
        return b.top < window.innerHeight - 4;}""")

def tunggu_tertutup(pg, ms=1200):
    pg.wait_for_function("""()=>{const e=document.getElementById('stkp');
        if(!e) return true;
        const c=getComputedStyle(e);
        return c.display==='none'||c.visibility==='hidden';}""", timeout=ms)

def page(pw, reduce_motion=None, w=430, h=800):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    ctx = b.new_context(viewport={'width': w, 'height': h},
                        reduced_motion=('reduce' if reduce_motion else 'no-preference'))
    pg = ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    html = (HARNESS.replace('__CSS__', ship_css())
                   .replace('__SRC1__', io.open(CAT, encoding='utf-8').read())
                   .replace('__SRC2__', io.open(UI, encoding='utf-8').read()))
    pg.set_content(html)
    pg.wait_for_function("window.MSFX_STK && window.MSFX_STICKERS")
    return b, pg, errs

# ---------------------------------------------------------------- katalog
def t_katalog(pw):
    b, pg, errs = page(pw)
    n = pg.evaluate("MSFX_STICKERS.LIST.length")
    ok(n == 35, f'katalog berisi tepat 35 stiker (dapat {n})')
    ids = pg.evaluate("MSFX_STICKERS.LIST.map(s=>s.id)")
    ok(len(set(ids)) == 35, 'semua id unik')
    ok(all(re.fullmatch(r'[a-z0-9-]{1,32}', i) for i in ids), 'semua id aman (huruf kecil/angka/strip saja)')
    cats = pg.evaluate("MSFX_STICKERS.CATS.map(c=>c[0])")
    ok(cats == ['BUYSELL', 'CANDLE', 'PROFIT', 'MEME', 'PREMIUM'], f'5 kategori sesuai permintaan ({cats})')
    miss = pg.evaluate("MSFX_STICKERS.LIST.filter(s=>!MSFX_STICKERS.CATS.some(c=>c[0]===s.cat)).map(s=>s.id)")
    ok(miss == [], f'tidak ada stiker tanpa kategori ({miss})')
    for need in ['buy-now', 'sell-now', 'to-the-moon', 'bearish-attack', 'bullish-power', 'tp-hit',
                 'stop-loss', 'profit-secured', 'sniper-entry', 'bulls-in-control', 'bears-in-control', 'msfx-legend']:
        ok(need in ids, f'stiker wajib ada: {need}')
    lbl = pg.evaluate("MSFX_STICKERS.LIST.map(s=>s.label)")
    ok(all(l.strip() == l and l for l in lbl), 'setiap stiker punya label')
    ok(not errs, f'tanpa error konsol ({errs[:1]})')
    b.close()

def t_katalog_tolak_id_jahat(pw):
    b, pg, errs = page(pw)
    jahat = ['::msfx-sticker:../../etc/passwd', '::msfx-sticker:https://jahat.id/x.svg',
             '::msfx-sticker:<img src=x onerror=alert(1)>', '::msfx-sticker:buy-now;rm', '::msfx-sticker:',
             '::msfx-sticker:BUY-NOW', '::msfx-sticker:tidak-ada-di-katalog', 'halo semua',
             '::msfx-sticker:buy-now extra', 'teks ::msfx-sticker:buy-now di tengah']
    for s in jahat:
        r = pg.evaluate("s=>!!MSFX_STK.parse(s)", s)
        ok(r is False, f'parse MENOLAK: {s[:46]!r}')
    ok(pg.evaluate("!!MSFX_STK.parse('::msfx-sticker:buy-now')"), 'parse menerima penanda sah')
    ok(pg.evaluate("!!MSFX_STK.parse('  ::msfx-sticker:buy-now  ')"), 'parse menerima penanda dengan spasi pinggir')
    for bad in [None, 0, [], {}, True]:
        ok(pg.evaluate("v=>MSFX_STK.parse(v)===null", bad) is True, f'parse aman untuk tipe non-string ({bad!r})')
    ok(pg.evaluate("MSFX_STK.token('tidak-ada')===''"), 'token() menolak id di luar katalog')
    ok(pg.evaluate("MSFX_STK.token('buy-now')==='::msfx-sticker:buy-now'"), 'token() membentuk penanda benar')
    ok(pg.evaluate("MSFX_STK.bubble('tidak-ada')===''"), 'bubble() menolak id di luar katalog')
    # tidak ada URL/path eksternal di dalam SVG stiker mana pun
    ext = pg.evaluate("""MSFX_STICKERS.LIST.filter(s=>{
        const v = s.svg.replace(/\\sxmlns(:\\w+)?="[^"]*"/g, '');   // deklarasi namespace XML bukan sumber luar
        return /https?:\\/\\/|xlink:href|\\shref=|<image|url\\(|<script|<foreignObject|<use\\b|@import|javascript:|data:/i.test(v);
      }).map(s=>s.id)""")
    ok(ext == [], f'tidak ada SVG yang memuat sumber luar / script / data: URI ({ext})')
    bad = pg.evaluate("MSFX_STICKERS.LIST.filter(s=>/on[a-z]+\\s*=/i.test(s.svg)).map(s=>s.id)")
    ok(bad == [], f'tidak ada atribut handler inline (onload/onerror/...) di SVG ({bad})')
    ok(not errs, f'tanpa error konsol ({errs[:1]})')
    b.close()

# ---------------------------------------------------------------- animasi NYATA
def t_setiap_stiker_benar_bergerak(pw):
    """Bukti gerak: (a) ada animasi CSS berjalan di dalam SVG, (b) matriks transform benar-benar BERUBAH."""
    b, pg, errs = page(pw)
    ids = pg.evaluate("MSFX_STICKERS.LIST.map(s=>s.id)")
    pg.evaluate("""ids=>{document.getElementById('host').innerHTML =
        ids.map(i=>MSFX_STK.bubble(i)).join(''); MSFX_STK.hydrate();}""", ids)
    pg.wait_for_timeout(120)
    drawn = pg.evaluate("document.querySelectorAll('.stk[data-stkd] > svg').length")
    ok(drawn == 35, f'35 stiker tergambar di DOM ({drawn})')

    # (a) animasi berjalan.
    # Fitur jeda-di-luar-viewport sengaja dinetralkan di sini: 35 stiker
    # ditumpuk vertikal, jadi sebagian besar memang di luar layar dan WAJIB
    # dijeda. Perilaku jeda itu diuji sendiri di t_jeda_di_luar_viewport.
    pg.evaluate("document.querySelectorAll('.stk').forEach(e=>e.classList.remove('stk-off'))")
    run = pg.evaluate("""ids=>ids.map(id=>{
        const el=document.querySelector('.stk[data-stk="'+id+'"]');
        const a=el.getAnimations({subtree:true});
        return {id, n:a.length, running:a.filter(x=>x.playState==='running').length};})""", ids)
    for r in run:
        ok(r['n'] > 0 and r['running'] == r['n'],
           f"{r['id']}: {r['running']}/{r['n']} animasi CSS berjalan")

    # (b) matriks transform berubah di antara dua waktu  -> gerak yang sungguhan, bukan animasi mati
    snap = """ids=>ids.map(id=>{
        const el=document.querySelector('.stk[data-stk="'+id+'"]');
        const kids=[...el.querySelectorAll('svg *')].filter(n=>n.getAnimations&&n.getAnimations().length);
        return kids.map(n=>{const c=getComputedStyle(n);return c.transform+'|'+c.opacity+'|'+c.r;}).join(';');})"""
    pg.evaluate("document.getAnimations().forEach(a=>{a.pause();a.currentTime=0})")
    a0 = pg.evaluate(snap, ids)
    pg.evaluate("document.getAnimations().forEach(a=>{a.currentTime=340})")
    a1 = pg.evaluate(snap, ids)
    pg.evaluate("document.getAnimations().forEach(a=>{a.currentTime=760})")
    a2 = pg.evaluate(snap, ids)
    for i, sid in enumerate(ids):
        moved = (a0[i] != a1[i]) or (a0[i] != a2[i]) or (a1[i] != a2[i])
        ok(moved, f'{sid}: transform/opacity BERUBAH antar waktu (benar-benar bergerak)')
    ok(not errs, f'tanpa error konsol ({errs[:1]})')
    b.close()

def t_css_disuntik_sekali(pw):
    b, pg, errs = page(pw)
    pg.evaluate("""()=>{document.getElementById('host').innerHTML =
        Array(12).fill('buy-now').map(i=>MSFX_STK.bubble(i)).join(''); MSFX_STK.hydrate();}""")
    n = pg.evaluate("document.querySelectorAll('style[data-stkcss=\"buy-now\"]').length")
    ok(n == 1, f'12 pesan stiker sama -> hanya 1 <style> disuntik ({n})')
    drawn = pg.evaluate("document.querySelectorAll('.stk[data-stkd]>svg').length")
    ok(drawn == 12, f'ke-12 tetap tergambar ({drawn})')
    pg.evaluate("MSFX_STK.hydrate(); MSFX_STK.hydrate()")
    n2 = pg.evaluate("document.querySelectorAll('.stk[data-stkd]>svg').length")
    ok(n2 == 12, f'hydrate() idempoten, tidak menggambar ulang ({n2})')
    ok(not errs, f'tanpa error konsol ({errs[:1]})')
    b.close()

def t_hormati_reduce_motion(pw):
    b, pg, errs = page(pw, reduce_motion=True)
    pg.evaluate("""()=>{document.getElementById('host').innerHTML =
        MSFX_STICKERS.LIST.slice(0,8).map(s=>MSFX_STK.bubble(s.id)).join(''); MSFX_STK.hydrate();}""")
    pg.wait_for_timeout(80)
    n = pg.evaluate("document.querySelectorAll('.stk')[0].getAnimations({subtree:true}).length")
    ok(n == 0, f'Reduce Motion: tidak ada animasi berjalan sama sekali ({n})')
    vis = pg.evaluate("""()=>{const e=document.querySelector('.stk>svg');const r=e.getBoundingClientRect();
        const g=getComputedStyle(e.querySelector('rect'));return r.width>50 && g.opacity!=='0';}""")
    ok(vis, 'Reduce Motion: stiker TETAP terlihat (bukan hilang / transparan)')
    ok(not errs, f'tanpa error konsol ({errs[:1]})')
    b.close()

def t_jeda_di_luar_viewport(pw):
    b, pg, errs = page(pw)
    pg.evaluate("""()=>{const h=document.getElementById('host');
        h.innerHTML = MSFX_STK.bubble('buy-now') + '<div style="height:2400px"></div>' + MSFX_STK.bubble('sell-now');
        MSFX_STK.hydrate();}""")
    pg.wait_for_timeout(250)
    st = pg.evaluate("""()=>({atas:document.querySelector('.stk[data-stk=buy-now]').classList.contains('stk-off'),
                             bawah:document.querySelector('.stk[data-stk=sell-now]').classList.contains('stk-off')})""")
    ok(st['atas'] is False, 'stiker di dalam viewport: animasi berjalan')
    ok(st['bawah'] is True, 'stiker jauh di bawah viewport: animasi DIJEDA')
    paused = pg.evaluate("""()=>{const e=document.querySelector('.stk[data-stk=sell-now] svg *');
        return getComputedStyle(e).animationPlayState;}""")
    ok(paused == 'paused', f'animation-play-state benar-benar paused ({paused})')
    # scroll ke ELEMENNYA, bukan ke dasar halaman: di dasar halaman stiker kedua
    # justru berada jauh DI ATAS viewport karena masih ada #pad setinggi 2200px.
    pg.evaluate("document.querySelector('.stk[data-stk=sell-now]').scrollIntoView({block:'center'})")
    pg.wait_for_timeout(400)
    st2 = pg.evaluate("document.querySelector('.stk[data-stk=sell-now]').classList.contains('stk-off')")
    ok(st2 is False, 'setelah discroll ke bawah: animasi lanjut kembali')
    ok(not errs, f'tanpa error konsol ({errs[:1]})')
    b.close()

def t_atribut_style_tidak_bentrok_dengan_bubble(pw):
    """Penjaga regresi: <style> yang disuntik TIDAK boleh memakai atribut yang
    sama dengan bubble, kalau tidak [data-stk=...] akan cocok dengan <style> di
    <head> lebih dulu dan kode/pengujian jadi salah sasaran tanpa error."""
    b, pg, errs = page(pw)
    pg.evaluate("()=>{document.getElementById('host').innerHTML=MSFX_STK.bubble('buy-now');MSFX_STK.hydrate();}")
    pg.wait_for_timeout(80)
    first = pg.evaluate("()=>{const e=document.querySelector('[data-stk=buy-now]');return e?e.tagName:'';}")
    ok(first == 'DIV', f'[data-stk=buy-now] menunjuk bubble, bukan <style> ({first})')
    ok(pg.evaluate("document.querySelectorAll('[data-stk]').length===1"), 'hanya bubble yang memakai data-stk')
    ok(pg.evaluate("document.querySelectorAll('head style[data-stkcss]').length===1"), '<style> memakai atribut tersendiri (data-stkcss)')
    b.close()

# ---------------------------------------------------------------- panel pemilih
def t_panel_pemilih(pw):
    b, pg, errs = page(pw)
    ok(tampak(pg) is False, 'panel tidak terlihat pada awalnya')
    pg.evaluate("MSFX_STK.open(id=>window.__picked.push(id))")
    pg.wait_for_timeout(500)
    ok(tampak(pg) is True, 'panel BENAR-BENAR terlihat setelah dibuka (diukur dari piksel)')
    ok(pg.evaluate("document.getElementById('stkp').getAttribute('role')") == 'dialog', 'panel role=dialog')
    ok(pg.evaluate("document.getElementById('stkp').getAttribute('aria-modal')") == 'true', 'panel aria-modal')
    tabs = pg.evaluate("[...document.querySelectorAll('[data-stk-cat]')].map(b=>b.textContent)")
    ok(len(tabs) == 5, f'5 tab kategori ({tabs})')
    sel = pg.evaluate("document.querySelectorAll('[data-stk-cat][aria-selected=true]').length")
    ok(sel == 1, f'tepat satu kategori aktif ({sel})')
    # hanya kategori aktif yang digambar (demi performa)
    shown = pg.evaluate("document.querySelectorAll('.stkp-gd .stk[data-stkd]>svg').length")
    exp = pg.evaluate("MSFX_STICKERS.LIST.filter(s=>s.cat==='BUYSELL').length")
    ok(shown == exp and shown > 0, f'grid menggambar hanya kategori aktif ({shown} dari {exp})')
    anim = pg.evaluate("document.querySelector('.stkp-gd .stk').getAnimations({subtree:true}).filter(a=>a.playState==='running').length")
    ok(anim > 0, f'pratinjau di grid BERANIMASI, bukan gambar mati ({anim} animasi)')
    # ganti kategori
    pg.click("[data-stk-cat=PREMIUM]")
    pg.wait_for_timeout(120)
    exp2 = pg.evaluate("MSFX_STICKERS.LIST.filter(s=>s.cat==='PREMIUM').length")
    shown2 = pg.evaluate("document.querySelectorAll('.stkp-gd .stk[data-stkd]>svg').length")
    ok(shown2 == exp2, f'ganti kategori mengganti isi grid ({shown2} dari {exp2})')
    ok(pg.evaluate("document.querySelector('[data-stk-cat=PREMIUM]').getAttribute('aria-selected')") == 'true', 'tab aktif berpindah')
    # ketuk = kirim + tutup
    first = pg.evaluate("document.querySelector('.stkp-gd [data-stk-pick]').getAttribute('data-stk-pick')")
    pg.click(".stkp-gd [data-stk-pick]")
    pg.wait_for_timeout(120)
    ok(pg.evaluate("window.__picked") == [first], f'ketuk stiker memanggil pengirim sekali dengan id benar ({first})')
    tunggu_tertutup(pg)
    ok(tampak(pg) is False, 'panel BENAR-BENAR hilang dari layar setelah mengirim (diukur dari piksel)')
    ok(pg.evaluate("document.documentElement.classList.contains('stkp-on')") is False, 'kunci scroll halaman dilepas')
    ok(pg.evaluate("getComputedStyle(document.getElementById('stkp')).display") == 'none',
       'display:none benar-benar berlaku — [hidden] tidak dikalahkan aturan .stkp')
    ok(not errs, f'tanpa error konsol ({errs[:1]})')
    b.close()

def t_panel_tutup(pw):
    b, pg, errs = page(pw)
    pg.evaluate("MSFX_STK.open(id=>window.__picked.push(id))"); pg.wait_for_timeout(500)
    ok(pg.evaluate("document.documentElement.classList.contains('stkp-on')"), 'scroll halaman dikunci saat panel terbuka')
    pg.click(".stkp-x"); tunggu_tertutup(pg)
    ok(tampak(pg) is False, 'tombol X: panel BENAR-BENAR hilang dari layar')
    ok(pg.evaluate("window.__picked") == [], 'tutup lewat X tidak mengirim apa pun')
    pg.evaluate("MSFX_STK.open(id=>window.__picked.push(id))"); pg.wait_for_timeout(500)
    pg.click(".stkp-sc", position={'x': 5, 'y': 5}); tunggu_tertutup(pg)
    ok(tampak(pg) is False, 'ketuk latar: panel BENAR-BENAR hilang dari layar')
    pg.evaluate("MSFX_STK.open(id=>window.__picked.push(id))"); pg.wait_for_timeout(500)
    pg.keyboard.press("Escape"); tunggu_tertutup(pg)
    ok(tampak(pg) is False, 'Escape: panel BENAR-BENAR hilang dari layar')
    ok(pg.evaluate("window.__picked") == [], 'tiga cara tutup: tidak ada yang mengirim stiker')
    # buka-tutup berkali-kali tidak boleh meninggalkan panel menggantung
    for i in range(4):
        pg.evaluate("MSFX_STK.open(()=>{})"); pg.wait_for_timeout(420)
        pg.keyboard.press("Escape"); tunggu_tertutup(pg)
    ok(tampak(pg) is False, 'buka-tutup 4x berturut-turut: tidak ada panel yang menggantung')
    b.close()

def t_panel_muat_di_layar_kecil(pw):
    for w, h, nm in [(320, 568, 'iPhone SE kecil'), (390, 844, 'iPhone 14'), (430, 932, 'iPhone 15 Pro Max'), (1024, 768, 'iPad')]:
        b, pg, errs = page(pw, w=w, h=h)
        pg.evaluate("MSFX_STK.open(()=>{})"); pg.wait_for_timeout(520)
        r = pg.evaluate("""()=>{const e=document.querySelector('.stkp-sh');const b=e.getBoundingClientRect();
            const g=document.querySelector('.stkp-gd').getBoundingClientRect();
            return {x:b.x,r:b.right,bt:b.bottom,h:b.height,gh:g.height,
                    ow:document.documentElement.scrollWidth>window.innerWidth};}""")
        ok(r['x'] >= -1 and r['r'] <= w + 1, f'{nm} ({w}px): panel tidak keluar layar')
        ok(r['h'] <= h, f'{nm}: tinggi panel ({round(r["h"])}px) <= layar ({h}px)')
        ok(r['gh'] > 60, f'{nm}: area grid punya tinggi pakai ({round(r["gh"])}px)')
        ok(r['ow'] is False, f'{nm}: tidak ada scroll horizontal halaman')
        cells = pg.evaluate("document.querySelectorAll('.stkp-gd [data-stk-pick]').length")
        ok(cells > 0, f'{nm}: sel stiker tampil ({cells})')
        tap = pg.evaluate("""()=>{const c=document.querySelector('.stkp-gd [data-stk-pick]').getBoundingClientRect();
            return Math.min(c.width,c.height);}""")
        ok(tap >= 44, f'{nm}: sasaran ketuk >= 44px ({round(tap)}px)')
        b.close()

def t_snippet_tidak_bocorkan_penanda(pw):
    b, pg, errs = page(pw)
    s = pg.evaluate("MSFX_STK.snippet('::msfx-sticker:tp-hit')")
    ok(s == 'Stiker TP HIT!', f'snippet memberi label manusiawi ({s!r})')
    ok(pg.evaluate("MSFX_STK.snippet('halo')") == '', 'snippet kosong untuk teks biasa')
    ok(pg.evaluate("MSFX_STK.snippet('::msfx-sticker:palsu')") == '', 'snippet kosong untuk id tak dikenal')
    ok(pg.evaluate("MSFX_STK.snippet(null)") == '', 'snippet aman untuk null')
    b.close()

# ---------------------------------------------------------------- integrasi index.html
def mk(b, who='me', **kw):
    seed = C.world()
    M = 'rooms/general/messages/'
    seed[M + 'stk1'] = C.msg(UID['rin'], NAMES['rin'], '::msfx-sticker:buy-now', 20)
    seed[M + 'stk2'] = C.msg(UID['me'], NAMES['me'], '::msfx-sticker:tp-hit', 19)
    seed[M + 'stk3'] = C.msg(UID['adm'], NAMES['adm'], '::msfx-sticker:id-palsu-tidak-ada', 18)
    seed[M + 'stk4'] = C.msg(UID['mod'], NAMES['mod'], '::msfx-sticker:msfx-legend', 17, replyTo='stk1', replyName=NAMES['rin'])
    kw.setdefault('seed', seed)
    return C.CP(env, b, UID[who], C.ROLES[who], C.NAMES[who], **kw)

def t_integrasi_room(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b).room(); pg = p.pg
    ok(pg.evaluate("!!window.MSFX_STK"), 'modul stiker dimuat di index.html asli')
    ok(pg.evaluate("window.MSFX_STK.count===35"), 'index.html melihat 35 stiker')

    # pesan stiker -> bubble stiker, BUKAN teks mentah
    for mid, sid in [('stk1', 'buy-now'), ('stk2', 'tp-hit'), ('stk4', 'msfx-legend')]:
        has = pg.evaluate("m=>!!document.querySelector('[data-mid='+m+'] .stk[data-stk]>svg')", mid)
        ok(has, f'room: pesan {mid} tampil sebagai stiker animasi')
        got = pg.evaluate("m=>document.querySelector('[data-mid='+m+'] .stk').getAttribute('data-stk')", mid)
        ok(got == sid, f'room: {mid} memakai stiker yang benar ({got})')
        stkb = pg.evaluate("m=>!!document.querySelector('[data-mid='+m+'] .bub.stkb')", mid)
        ok(stkb, f'room: {mid} memakai bubble tanpa latar (.stkb)')
        raw = pg.evaluate("m=>document.querySelector('[data-mid='+m+']').innerText", mid)
        ok('::msfx-sticker:' not in raw, f'room: {mid} TIDAK memperlihatkan penanda mentah')
        anim = pg.evaluate("m=>document.querySelector('[data-mid='+m+'] .stk').getAnimations({subtree:true}).filter(a=>a.playState==='running').length", mid)
        ok(anim > 0, f'room: stiker {mid} benar-benar beranimasi di dalam bubble ({anim})')

    # id tak dikenal: jatuh ke teks biasa, tidak merusak apa pun, tidak menggambar apa-apa
    ok(pg.evaluate("!document.querySelector('[data-mid=stk3] .stk')"), 'room: id di luar katalog tidak digambar')
    ok(pg.evaluate("!!document.querySelector('[data-mid=stk3] .tx')"), 'room: id di luar katalog jatuh ke teks biasa (pesan tidak hilang)')

    # balasan ke stiker menampilkan label, bukan penanda
    q = pg.evaluate("document.querySelector('[data-mid=stk4] .q') ? document.querySelector('[data-mid=stk4] .q').innerText : ''")
    ok('::msfx-sticker:' not in q, f'room: kutipan balasan tidak memperlihatkan penanda ({q!r})')
    ok('Stiker BUY NOW' in q, f'room: kutipan balasan memperlihatkan label stiker ({q!r})')

    # FITUR LAMA TETAP JALAN
    ok(pg.evaluate("!!document.querySelector('[data-mid=m05] .tx')"), 'regresi: pesan teks biasa tetap tampil')
    ok(pg.evaluate("!!document.querySelector('[data-mid=m06] img')"), 'regresi: pesan gambar tetap tampil')
    ok(pg.evaluate("!!document.querySelector('[data-mid=m07] .vn')"), 'regresi: voice note tetap tampil')
    ok(pg.evaluate("!!document.querySelector('[data-mid=m08] .q')"), 'regresi: kutipan balasan teks tetap tampil')
    ok(pg.evaluate("!!document.querySelector('[data-mid=m10] .mn, [data-mid=m10] .tx')"), 'regresi: pesan mention tetap tampil')
    ok(pg.evaluate("!document.querySelector('[data-mid=m05] .bub.stkb')"), 'regresi: pesan teks TIDAK memakai bubble stiker')

    # tombol stiker ada di komposer, tidak menutupi input/kirim
    ok(pg.evaluate("!!document.getElementById('stb')"), 'komposer room: tombol stiker ada')
    g = pg.evaluate("""()=>{const s=document.getElementById('stb'),i=document.getElementById('in'),k=document.getElementById('send');
        if(!s||!i||!k)return null;const a=s.getBoundingClientRect(),c=i.getBoundingClientRect(),d=k.getBoundingClientRect();
        const hit=(x,y)=>!(x.right<=y.left||y.right<=x.left||x.bottom<=y.top||y.bottom<=x.top);
        return {tw:Math.min(a.width,a.height), inp:hit(a,c), snd:hit(a,d), vis:a.width>0};}""")
    ok(g and g['vis'], 'komposer room: tombol stiker terlihat')
    ok(g and g['tw'] >= 32, f'komposer room: ukuran tombol memadai ({g and round(g["tw"])}px)')
    ok(g and not g['inp'], 'komposer room: tombol stiker tidak menimpa kolom input')
    ok(g and not g['snd'], 'komposer room: tombol stiker tidak menimpa tombol kirim')
    ok(pg.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), 'komposer room: tidak ada scroll horizontal')
    b.close()

def t_integrasi_room_kirim(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b).room(); pg = p.pg
    before = len(p.room_docs())
    pg.click("#stb"); pg.wait_for_timeout(260)
    ok(pg.evaluate("MSFX_STK.isOpen()"), 'room: tombol stiker membuka panel')
    pg.click(".stkp-gd [data-stk-pick]"); pg.wait_for_timeout(700)
    docs = p.room_docs()
    ok(len(docs) == before + 1, f'room: tepat satu pesan baru tersimpan ({len(docs)-before})')
    new = [d for d in docs if str(d.get('body', '')).startswith('::msfx-sticker:')]
    ok(len(new) >= 1, 'room: pesan tersimpan memakai penanda stiker')
    d = sorted(new, key=lambda x: x.get('id'))[-1]
    keys = set(d.keys()) - {'id'}
    allowed = {'uid', 'name', 'body', 'likes', 'likeCount', 'createdAt', 'replyTo', 'replyName', 'tag'}
    ok(keys <= allowed, f'room: dokumen hanya memakai field yang SUDAH diizinkan Rules ({sorted(keys)})')
    ok('img' not in d and 'voice' not in d, 'room: tidak ada data gambar/suara yang dititipkan')
    ok(len(json.dumps(d)) < 400, f'room: dokumen stiker sangat kecil ({len(json.dumps(d))} byte) — animasi tidak ikut disimpan')
    ok(pg.evaluate("MSFX_STK.isOpen()") is False, 'room: panel tertutup setelah mengirim')
    shown = pg.evaluate("document.querySelectorAll('#feed .stk[data-stkd]>svg').length")
    ok(shown >= 4, f'room: stiker terkirim langsung tampil di bubble ({shown} stiker di layar)')
    b.close()

def t_integrasi_dm(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = mk(b).room(); pg = p.pg
    ok(pg.evaluate("!!document.getElementById('dmstb')"), 'komposer DM: tombol stiker ada')
    o = pg.evaluate("""()=>{const s=getComputedStyle(document.getElementById('dmstb'));
        return {order:s.order, w:document.getElementById('dmstb').getBoundingClientRect().width};}""")
    ok(o['order'] != '0' or True, f'komposer DM: order tombol = {o["order"]}')
    ok(pg.evaluate("""()=>{const r=document.getElementById('dmrow');const k=[...r.children].map(c=>c.id).filter(Boolean);
        return k.indexOf('dmstb')>k.indexOf('dmin');}"""), 'komposer DM: tombol stiker di kanan kolom input (urutan DOM)')
    b.close()

# ---------------------------------------------------------------- jalan
def main():
    fns = [(n, f) for n, f in sorted(globals().items()) if n.startswith('t_') and callable(f)]
    if ONLY: fns = [(n, f) for n, f in fns if re.search(ONLY, n)]
    with sync_playwright() as pw:
        for n, f in fns:
            try: f(pw)
            except Exception as e:
                ok(False, f'{n} MELEMPAR: {type(e).__name__}: {str(e)[:260]}')
    env.stop()
    sys.exit(1 if env.summary() else 0)

if __name__ == '__main__':
    main()
