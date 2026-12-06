# Uji MSFX CALL PERSONALIZATION — 8 animasi, 5 tema, getar, saklar animasi.
# Membuktikan: katalog lengkap & menolak id asing; KEDELAPAN animasi benar-benar BERGERAK;
#   tema mengganti warna sungguhan; panel pengaturan bisa dibuka & memilih langsung terasa;
#   nama penelepon TETAP TAJAM di atas hiasan apa pun; Reduce Motion mematikan gerak tanpa
#   menghilangkan tampilan; saklar animasi benar-benar mematikan hiasan.
import os, sys, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
IX = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
FX = io.open(os.path.join(ROOT, 'calls', 'msfx-call-style.js'), encoding='utf-8').read()

SHOW = """([st,nm,dur])=>{const b=document.getElementById('pcall');
  document.getElementById('pc-av').textContent='A';
  document.getElementById('pc-name').textContent=nm;
  document.getElementById('pc-st').textContent=st==='active'?'Tersambung':'Panggilan suara masuk…';
  document.getElementById('pc-dur').textContent=dur||'';
  const sh=(i,o)=>{const e=document.getElementById(i); if(e) e.hidden=!o;};
  const inc=st==='incoming';
  sh('pc-accept',inc); sh('pc-reject',inc); sh('pc-end',!inc);
  sh('pc-mute',st==='active'); sh('pc-spk',st==='active'); sh('pc-cam',0); sh('pc-flip',0); sh('pc-dur',st==='active');
  b.removeAttribute('data-mode'); b.classList.toggle('pc-live',st==='active'); b.hidden=false; return true;}"""

def app(b, w=390, h=844, ctx=None):
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=w, h=h, ctx=ctx)
    p.pg.wait_for_timeout(550)
    return p

def pasang(pg, anim):
    pg.evaluate("""a=>{const b=document.getElementById('pcall'),h=document.getElementById('pc-fx');
        b.setAttribute('data-anim',a); b.setAttribute('data-fx','on'); h.innerHTML=MSFX_CALLFX.layers(a);}""", anim)
    pg.wait_for_timeout(220)

def t_katalog(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    ok(pg.evaluate("!!window.MSFX_CALLFX"), 'modul personalisasi termuat')
    ids = pg.evaluate("MSFX_CALLFX.ANIM.map(a=>a.id)")
    ok(len(ids) == 8, f'tepat 8 animasi ({len(ids)})')
    ok('ios-minimal' in ids, 'iOS Minimal tersedia sebagai pilihan resmi')
    ok(len(set(ids)) == 8, 'semua id animasi unik')
    th = pg.evaluate("MSFX_CALLFX.THEME.map(t=>t.id)")
    ok(len(th) == 5, f'tepat 5 tema ({len(th)})')
    for bad in ['../x', 'https://jahat.id', 'tidak-ada', '', None, 9]:
        ok(pg.evaluate("v=>MSFX_CALLFX.ANIM.some(a=>a.id===MSFX_CALLFX.validAnim(v))", bad) is True,
           f'animasi asing {bad!r} jatuh ke bawaan')
        ok(pg.evaluate("v=>MSFX_CALLFX.THEME.some(t=>t.id===MSFX_CALLFX.validTheme(v))", bad) is True,
           f'tema asing {bad!r} jatuh ke bawaan')
    ok(pg.evaluate("MSFX_CALLFX.layers('tidak-ada').length>0"), 'id asing tetap menghasilkan hiasan bawaan')
    b.close()

def t_delapan_animasi_bergerak(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    pg.evaluate(SHOW, ['active', 'Ariessulistyo', '00:12']); pg.wait_for_timeout(250)
    for a in pg.evaluate("MSFX_CALLFX.ANIM.map(x=>x.id)"):
        pasang(pg, a)
        n = pg.evaluate("document.querySelectorAll('#pc-fx *').length")
        ok(n > 0, f'{a}: hiasan tergambar ({n} elemen)')
        jalan = pg.evaluate("""()=>[...document.querySelectorAll('#pc-fx *')]
            .filter(e=>e.getAnimations().some(x=>x.playState==='running')).length""")
        ok(jalan > 0, f'{a}: ada animasi berjalan ({jalan}/{n})')
        # bukti gerak: bentuknya BERUBAH antar waktu, bukan animasi yang mati
        pg.evaluate("document.getAnimations().forEach(x=>{x.pause();x.currentTime=0})")
        s0 = pg.evaluate("()=>[...document.querySelectorAll('#pc-fx *')].map(e=>{const c=getComputedStyle(e);return c.transform+c.opacity}).join('|')")
        pg.evaluate("document.getAnimations().forEach(x=>{x.currentTime=900})")
        s1 = pg.evaluate("()=>[...document.querySelectorAll('#pc-fx *')].map(e=>{const c=getComputedStyle(e);return c.transform+c.opacity}).join('|')")
        ok(s0 != s1, f'{a}: BENAR-BENAR bergerak (bentuk berubah antar waktu)')
        pg.evaluate("document.getAnimations().forEach(x=>x.play())")
    b.close()

def t_nama_tetap_terbaca(pw):
    """Penjaga regresi: `backdrop-filter` pada cincin kaca sempat MEMBURAMKAN nama
    penelepon di belakangnya. Yang dijaga bukan posisi, tapi keterbacaannya."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    pg.evaluate(SHOW, ['active', 'Ariessulistyo', '00:12']); pg.wait_for_timeout(250)
    for a in pg.evaluate("MSFX_CALLFX.ANIM.map(x=>x.id)"):
        pasang(pg, a)
        r = pg.evaluate("""()=>{const nm=document.getElementById('pc-name');
            const fx=[...document.querySelectorAll('#pc-fx *')];
            const blur=fx.some(e=>{const c=getComputedStyle(e);
              return (c.backdropFilter&&c.backdropFilter!=='none')||(c.webkitBackdropFilter&&c.webkitBackdropFilter!=='none');});
            const atas=fx.every(e=>!(nm.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING));
            return {blur, atas, op:getComputedStyle(nm).opacity};}""")
        ok(r['blur'] is False, f'{a}: tidak ada backdrop-filter yang memburamkan nama')
        ok(r['atas'] is True, f'{a}: nama dilukis DI ATAS hiasan')
        ok(float(r['op']) > .9, f'{a}: nama tidak transparan ({r["op"]})')
    b.close()

def t_tema_mengubah_warna(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    pg.evaluate(SHOW, ['active', 'Ariessulistyo', '00:12']); pasang(pg, 'golden-ring')
    warna = {}
    for t in pg.evaluate("MSFX_CALLFX.THEME.map(x=>x.id)"):
        pg.evaluate("t=>document.getElementById('pcall').setAttribute('data-theme',t)", t); pg.wait_for_timeout(180)
        warna[t] = pg.evaluate("()=>getComputedStyle(document.getElementById('pcall')).getPropertyValue('--cx').trim()")
        ok(bool(warna[t]), f'tema {t}: warna aksen terpasang ({warna[t]})')
    ok(len(set(warna.values())) == 5, f'kelima tema benar-benar BERBEDA warnanya ({warna})')
    b.close()

def t_saklar_animasi(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    pg.evaluate(SHOW, ['active', 'Ariessulistyo', '00:12']); pasang(pg, 'particle')
    ok(pg.evaluate("()=>getComputedStyle(document.getElementById('pc-fx')).display!=='none'"), 'hiasan tampil saat dinyalakan')
    pg.evaluate("()=>document.getElementById('pcall').setAttribute('data-fx','off')"); pg.wait_for_timeout(180)
    ok(pg.evaluate("()=>getComputedStyle(document.getElementById('pc-fx')).display==='none'"),
       'saklar animasi MATI benar-benar menyembunyikan hiasan')
    b.close()

def t_reduce_motion(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    ctx = dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, reduced_motion='reduce')
    p = app(b, ctx=ctx); pg = p.pg
    pg.evaluate(SHOW, ['active', 'Ariessulistyo', '00:12'])
    for a in ('golden-ring', 'particle', 'liquid-orbit'):
        pasang(pg, a)
        n = pg.evaluate("()=>[...document.querySelectorAll('#pc-fx *')].filter(e=>e.getAnimations().length).length")
        ok(n == 0, f'Reduce Motion / {a}: tidak ada animasi berjalan ({n})')
        tampak = pg.evaluate("()=>{const e=document.querySelector('#pc-fx *');const r=e.getBoundingClientRect();return r.width>10;}")
        ok(tampak, f'Reduce Motion / {a}: hiasan TETAP terlihat, hanya diam')
    b.close()

def t_panel_personalisasi(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    for w, h, nm in ((390, 844, 'iPhone'), (320, 568, 'layar kecil')):
        p = app(b, w=w, h=h); pg = p.pg
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.evaluate("()=>{const x=[...document.querySelectorAll('#bnav button')].find(y=>/Profile/i.test(y.textContent));x&&x.click();}")
        pg.wait_for_timeout(420); pg.click('#pr_rt'); pg.wait_for_timeout(520)
        ok(pg.evaluate("()=>/CALL PERSONALIZATION/i.test(document.getElementById('pm').textContent)"),
           f'{nm}: panel MSFX Call Personalization terbuka')
        ok(pg.evaluate("document.querySelectorAll('[data-pick-anim]').length") == 8, f'{nm}: 8 pilihan animasi tampil')
        ok(pg.evaluate("document.querySelectorAll('[data-pick-theme]').length") == 5, f'{nm}: 5 pilihan tema tampil')
        ok(pg.evaluate("document.querySelectorAll('[name=rtpick]').length") == 5, f'{nm}: 5 nada dering tetap ada')
        ok(pg.evaluate("!!document.getElementById('rt_vib') && !!document.getElementById('rt_fx')"),
           f'{nm}: saklar getar & animasi ada')
        ok(pg.evaluate("!!document.getElementById('rt_reset')"), f'{nm}: tombol kembali ke bawaan ada')
        ok(pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), f'{nm}: tidak ada scroll menyamping')
        # memilih animasi langsung mengubah layar panggilan
        pg.click("[data-pick-anim='liquid-orbit']"); pg.wait_for_timeout(300)
        ok(pg.evaluate("()=>document.getElementById('pcall').getAttribute('data-anim')") == 'liquid-orbit',
           f'{nm}: memilih animasi LANGSUNG terpasang ke layar panggilan')
        pg.click("[data-pick-theme='ocean']"); pg.wait_for_timeout(300)
        ok(pg.evaluate("()=>document.getElementById('pcall').getAttribute('data-theme')") == 'ocean',
           f'{nm}: memilih tema LANGSUNG terpasang')
        ok(pg.evaluate("()=>document.querySelector('[data-pick-anim=liquid-orbit]').getAttribute('aria-pressed')") == 'true',
           f'{nm}: pilihan aktif ditandai untuk pembaca layar')
        if nm == 'iPhone':
            pg.screenshot(path='/tmp/claude-0/-home-claude/920f005f-4a27-5959-a9e4-9433f85c384c/scratchpad/panel-personalisasi.png')
        ok(errs == [], f'{nm}: tanpa error halaman ({errs[:1]})')
        p.ctx.close()
    b.close()

def t_atribut_tidak_bentrok(pw):
    """Penjaga regresi: overlay #pcall memakai data-anim & data-theme. Kalau
    tombol pemilih memakai nama yang SAMA, querySelector menunjuk overlay lebih
    dulu dan kode/tes salah sasaran tanpa error apa pun."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    pg.evaluate("()=>{const x=[...document.querySelectorAll('#bnav button')].find(y=>/Profile/i.test(y.textContent));x&&x.click();}")
    pg.wait_for_timeout(420); pg.click('#pr_rt'); pg.wait_for_timeout(500)
    ok(pg.evaluate("()=>{const e=document.querySelector('[data-pick-anim]');return e&&e.tagName==='BUTTON';}"),
       '[data-pick-anim] menunjuk tombol pemilih, bukan overlay panggilan')
    ok(pg.evaluate("()=>document.querySelectorAll('#pm [data-anim]').length===0"),
       'panel tidak memakai atribut yang sama dengan overlay')
    b.close()

def t_rules_dan_kode():
    R = io.open(os.path.join(ROOT, 'firestore-rules-v50-USULAN.txt'), encoding='utf-8').read()
    ok("hasOnly(['ringtone','vol','on','anim','theme','vibrate','fx','mini','updatedAt'])" in R,
       'Rules callPrefs mengizinkan field personalisasi baru')
    ok("d.anim is string && d.anim.size() <= 40" in R, 'Rules membatasi panjang id animasi')
    ok('request.auth.uid == uid' in R, 'tetap hanya pemilik yang boleh menulis')
    ok('paintCall()' in IX, 'animasi dipasang ulang tiap layar panggilan dibuka')
    ok('navigator.vibrate' in IX, 'getar dipakai hanya bila perangkat mendukung')
    ok('vibStop' in IX and 'clearInterval(vibTimer)' in IX, 'getar dihentikan — tidak dibiarkan berdenyut terus')
    ok('backdrop-filter' not in FX, 'modul katalog tidak memaksa efek berat')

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
