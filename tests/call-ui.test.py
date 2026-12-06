# Uji TAMPILAN LAYAR PANGGILAN (suara) di index.html asli, Chromium.
# Membuktikan: tiga keadaan (memanggil / masuk / tersambung) tampil dengan tombol yang BENAR,
#   tombol tersembunyi TIDAK memakan tempat, bar tombol tidak pernah keluar layar di 320/390/
#   430/1024px, tiap tombol punya ikon + keterangan, gelombang suara BERGERAK sungguhan,
#   dan Reduce Motion mematikannya tanpa menghilangkan tampilannya.
import os, sys, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
IX = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

SHOW = """([st,nm,dur])=>{
  const b=document.getElementById('pcall');
  document.getElementById('pc-av').textContent='V';
  document.getElementById('pc-name').textContent=nm;
  document.getElementById('pc-st').textContent=st==='incoming'?'Panggilan masuk…':st==='active'?'Tersambung':'Memanggil…';
  document.getElementById('pc-dur').textContent=dur||'';
  const sh=(id,on)=>{const e=document.getElementById(id); if(e) e.hidden=!on;};
  const inc = st==='incoming';
  sh('pc-accept',inc); sh('pc-reject',inc);
  sh('pc-end',!inc); sh('pc-mute',st==='active'); sh('pc-spk',st==='active');
  sh('pc-cam',false); sh('pc-flip',false); sh('pc-dur',st==='active');
  b.removeAttribute('data-mode'); b.classList.toggle('pc-live', st==='active');
  b.hidden=false; return true;}"""

HARAP = {'outgoing': ['pc-end'], 'incoming': ['pc-reject', 'pc-accept'],
         'active': ['pc-mute', 'pc-spk', 'pc-end']}

def t_tiga_keadaan_di_semua_lebar(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    for w, h, nm in ((320, 568, 'kecil'), (390, 844, 'iPhone'), (430, 932, 'iPhone besar'), (1024, 1366, 'iPad')):
        p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=w, h=h)
        pg = p.pg; pg.wait_for_timeout(420)
        for st in ('outgoing', 'incoming', 'active'):
            pg.evaluate(SHOW, [st, 'VALMAI', '00:08']); pg.wait_for_timeout(260)
            r = pg.evaluate("""()=>{const bar=document.querySelector('#pcall .pc-act').getBoundingClientRect();
                const bs=[...document.querySelectorAll('#pcall .pc-b')].filter(x=>getComputedStyle(x).display!=='none');
                return {left:bar.left, right:bar.right, vw:innerWidth,
                        tombol:bs.map(x=>x.id),
                        ikon:bs.every(x=>!!x.querySelector('svg')),
                        label:bs.every(x=>{const t=x.querySelector('.pc-t');return !!t && t.textContent.trim().length>0;}),
                        ketuk:Math.min(...bs.map(x=>{const q=x.querySelector('svg').getBoundingClientRect();return Math.min(q.width,q.height);})),
                        ow:document.documentElement.scrollWidth>innerWidth+1};}""")
            ok(r['tombol'] == HARAP[st], f'{nm}/{st}: tombol yang tampil benar ({r["tombol"]})')
            ok(r['left'] >= -1 and r['right'] <= r['vw'] + 1,
               f'{nm}/{st}: bar tombol tidak keluar layar ({round(r["left"])}..{round(r["right"])} dari {r["vw"]})')
            ok(r['ow'] is False, f'{nm}/{st}: tidak ada scroll menyamping')
            ok(r['ikon'] is True, f'{nm}/{st}: setiap tombol punya ikon')
            ok(r['label'] is True, f'{nm}/{st}: setiap tombol punya keterangan')
            ok(r['ketuk'] >= 44, f'{nm}/{st}: sasaran ketuk >= 44px ({round(r["ketuk"])}px)')
        p.ctx.close()
    b.close()

def t_tombol_tersembunyi_tidak_makan_tempat(pw):
    """Penjaga regresi: `display:flex` pada .pc-b mengalahkan `[hidden]`, dan
    tombol yang seharusnya tak terlihat tetap memakan tempat sampai bar tombolnya
    meluber keluar layar. Persis yang sempat terjadi saat tampilan ini dibuat."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=390, h=844)
    pg = p.pg; pg.wait_for_timeout(420)
    pg.evaluate(SHOW, ['active', 'VALMAI', '00:08']); pg.wait_for_timeout(260)
    sisa = pg.evaluate("""()=>[...document.querySelectorAll('#pcall .pc-b')]
        .filter(x=>x.hidden && getComputedStyle(x).display!=='none').map(x=>x.id)""")
    ok(sisa == [], f'tombol ber-atribut hidden benar-benar tidak dirender ({sisa})')
    ok("#pcall:not([data-mode=\"video\"]) .pc-b[hidden]{display:none}" in IX,
       'penjaga [hidden] ada di CSS')
    b.close()

def _pakai_gelombang(pg):
    """Gelombang kini SALAH SATU dari 8 animasi yang bisa dipilih member, dan
    hidup di dalam lapisan #pc-fx — bukan lagi elemen tetap .pc-wave."""
    pg.evaluate("""()=>{const b=document.getElementById('pcall'),h=document.getElementById('pc-fx');
        b.setAttribute('data-anim','live-wave'); b.setAttribute('data-fx','on');
        h.innerHTML=window.MSFX_CALLFX?MSFX_CALLFX.layers('live-wave'):'';}""")
    pg.wait_for_timeout(220)

def t_gelombang_bergerak(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=390, h=844)
    pg = p.pg; pg.wait_for_timeout(420)
    pg.evaluate(SHOW, ['active', 'VALMAI', '00:08']); pg.wait_for_timeout(300)
    _pakai_gelombang(pg)
    n = pg.evaluate("document.querySelectorAll('#pcall .fx-w i').length")
    ok(n >= 20, f'gelombang punya cukup batang ({n})')
    jalan = pg.evaluate("""()=>[...document.querySelectorAll('#pcall .fx-w i')]
        .filter(e=>e.getAnimations().some(a=>a.playState==='running')).length""")
    ok(jalan == n, f'semua batang gelombang BERANIMASI ({jalan}/{n})')
    pg.evaluate("document.getAnimations().forEach(a=>{a.pause();a.currentTime=0})")
    a0 = pg.evaluate("()=>[...document.querySelectorAll('#pcall .fx-w i')].map(e=>getComputedStyle(e).transform).join('|')")
    pg.evaluate("document.getAnimations().forEach(a=>{a.currentTime=600})")
    a1 = pg.evaluate("()=>[...document.querySelectorAll('#pcall .fx-w i')].map(e=>getComputedStyle(e).transform).join('|')")
    ok(a0 != a1, 'gelombang BENAR-BENAR berubah bentuk antar waktu, bukan diam')
    # saat belum tersambung iramanya berbeda
    # irama "memanggil" vs "tersambung" kini diatur lewat kelas pc-live
    ok('pc-live' in IX, 'keadaan tersambung ditandai agar hiasan bisa dibedakan')
    b.close()

def t_reduce_motion(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    ctx = dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, reduced_motion='reduce')
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), ctx=ctx)
    pg = p.pg; pg.wait_for_timeout(420)
    pg.evaluate(SHOW, ['active', 'VALMAI', '00:08']); pg.wait_for_timeout(260)
    _pakai_gelombang(pg)
    n = pg.evaluate("""()=>[...document.querySelectorAll('#pcall .fx-w i')]
        .filter(e=>e.getAnimations().length).length""")
    ok(n == 0, f'Reduce Motion: gelombang tidak beranimasi sama sekali ({n})')
    tampak = pg.evaluate("""()=>{const e=document.querySelector('#pcall .fx-w i');
        const r=e.getBoundingClientRect();return r.height>4 && getComputedStyle(e).opacity!=='0';}""")
    ok(tampak, 'Reduce Motion: gelombang TETAP terlihat (tidak hilang)')
    b.close()

def t_mode_video_tidak_diubah():
    ok('#pcall[data-mode="video"] .pc-fx{display:none}' in IX,
       'mode video tidak ikut memakai hiasan (tata letaknya berbeda)')
    ok('#pcall[data-mode="video"] .pc-b{' in IX, 'aturan tombol mode video masih utuh')
    ok(':not([data-mode="video"])' in IX, 'tampilan baru dibatasi ke mode non-video')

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
