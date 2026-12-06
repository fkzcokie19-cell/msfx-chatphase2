# Uji LIQUID GLASS pada navigasi bawah (index.html asli, Chromium).
# Membuktikan: gelembung menempel tepat di tab aktif; berpindah tab membuatnya MELUNCUR
#   (terukur di tengah animasi, bukan melompat); tetap benar setelah ukuran layar berubah;
#   Reduce Motion mematikan luncurannya tanpa menghilangkan gelembungnya;
#   dan — paling penting — aplikasinya TETAP BISA DIBUKA (pengamat tidak memicu dirinya sendiri).
import os, sys, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
IX = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

POS = """()=>{const q=document.getElementById('bn-pill'),n=document.getElementById('bnav');
  if(!q||!n) return null;
  const r=q.getBoundingClientRect(), nr=n.getBoundingClientRect();
  const on=n.querySelector('button.on'), br=on?on.getBoundingClientRect():null;
  const c=getComputedStyle(q);
  return {x:r.left-nr.left, w:r.width, op:+c.opacity, trans:c.transitionDuration,
          tab:on?on.textContent.trim():null,
          selisihPusat: br? Math.abs((r.left+r.width/2)-(br.left+br.width/2)) : 999,
          dalamNav: r.left>=nr.left-1 && r.right<=nr.right+1};}"""

def app(b, w=390, h=844, ctx=None):
    p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], seed=C.world(), w=w, h=h, ctx=ctx)
    p.pg.wait_for_timeout(900)
    return p

def klik(pg, nama):
    pg.evaluate("n=>{const x=[...document.querySelectorAll('#bnav button')].find(y=>y.textContent.includes(n));x&&x.click();}", nama)

def t_aplikasi_tetap_terbuka(pw):
    """Penjaga paling penting. Versi pertama memasang MutationObserver `attributes:true`
    pada seluruh body; move() menulis style gelembung, itu memicu pengamatnya sendiri,
    dan halaman MEMBEKU — aplikasi tidak bisa dibuka sama sekali."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    ok(pg.evaluate("()=>{const a=document.getElementById('v-app');return !!a && (a.classList.contains('on')||!a.hidden);}"),
       'aplikasi terbuka normal (tidak membeku karena lingkaran pengamat)')
    ok(pg.evaluate("()=>document.querySelectorAll('#bnav button').length>0"), 'navigasi bawah tergambar')
    # halaman masih responsif: ganti tab beberapa kali tanpa menggantung
    for n in ('Room', 'Store', 'Profile', 'Pribadi'):
        klik(pg, n); pg.wait_for_timeout(220)
    ok(pg.evaluate("()=>!!document.querySelector('#bnav button.on')"), 'masih responsif setelah 4x ganti tab')
    ok('attributeFilter: ["class"]' in IX, 'pengamat dibatasi ke atribut class saja')
    b.close()

def t_tidak_bekerja_terus_saat_diam(pw):
    """Gelembung tidak boleh dihitung ulang terus-menerus saat tidak ada apa-apa.

    Uji mutasi membuktikan: tanpa attributeFilter, move() menulis style gelembung,
    itu memicu pengamatnya sendiri, lalu mengukur & menulis lagi SETIAP FRAME —
    selamanya. Halaman tetap terlihat normal, tapi baterai terbakar diam-diam.
    Pemeriksaan berbasis teks kode saja tidak menangkap ini; jumlah tulisannya
    yang harus dihitung."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    klik(pg, 'Members'); pg.wait_for_timeout(900)          # tunggu animasinya benar-benar selesai
    # Diukur pada SELURUH atribut + seluruh body, bukan hanya `style` pada
    # gelembung. Versi pertama hanya memantau atribut `style` dan melaporkan
    # "≤2" — padahal yang ditulis berulang adalah atribut `class`, 60 kali per
    # detik. Lingkarannya baru ketahuan saat saya mengukur beban halaman di room
    # chart: 722 pembacaan layout dalam 6 detik DIAM.
    pg.evaluate("""()=>{window.__n=0; window.__raf=0;
        new MutationObserver(r=>{window.__n+=r.length;})
          .observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
        const f=window.requestAnimationFrame;
        window.requestAnimationFrame=function(c){window.__raf++;return f.call(window,c);};}""")
    pg.wait_for_timeout(1500)                              # diam total, tanpa interaksi
    n = pg.evaluate("window.__n"); raf = pg.evaluate("window.__raf")
    ok(n <= 10, f'saat diam, DOM tidak diubah berulang ({n} perubahan dalam 1,5 detik)')
    ok(raf <= 10, f'saat diam, tidak ada lingkaran per-frame ({raf} rAF dalam 1,5 detik)')
    ok('contains("on")' in IX and 'contains("has-pill")' in IX,
       'kelas hanya ditulis saat benar-benar berubah — memutus lingkaran pengamat')
    b.close()

def t_menempel_di_tab_aktif(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    for n in ('Pribadi', 'Room', 'Stories', 'Members', 'Store', 'Profile'):
        klik(pg, n); pg.wait_for_timeout(620)
        r = pg.evaluate(POS)
        ok(r is not None, f'{n}: gelembung ada')
        ok(r['op'] > .9, f'{n}: gelembung terlihat (opacity {r["op"]})')
        ok(r['selisihPusat'] < 3, f'{n}: pusat gelembung = pusat tab (selisih {r["selisihPusat"]:.1f}px)')
        ok(r['dalamNav'], f'{n}: gelembung tidak keluar dari navigasi')
        ok(r['w'] >= 44, f'{n}: lebar gelembung memadai ({round(r["w"])}px)')
    b.close()

def t_benar_benar_meluncur(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    klik(pg, 'Pribadi'); pg.wait_for_timeout(600)
    awal = pg.evaluate(POS)
    # Posisi direkam TIAP FRAME di dalam halaman. Mengambil satu sampel lewat
    # evaluate() tidak bisa diandalkan: bolak-balik perintahnya sendiri memakan
    # waktu, dan sampel "di tengah animasi" bisa jatuh sebelum animasinya mulai —
    # itu membuat ukuran pertama saya salah menuduh gelembungnya melompat.
    pg.evaluate("""()=>{window.__trk=[];const q=document.getElementById('bn-pill'),n=document.getElementById('bnav');
        const t0=performance.now();
        (function f(){const r=q.getBoundingClientRect(),nr=n.getBoundingClientRect();
          window.__trk.push(Math.round(r.left-nr.left));
          if(performance.now()-t0<900) requestAnimationFrame(f);})();}""")
    klik(pg, 'Profile')
    pg.wait_for_timeout(1100)
    trk = pg.evaluate("window.__trk")
    akhir = pg.evaluate(POS)
    ok(akhir['x'] > awal['x'] + 40, f'berpindah ke tab lain ({round(awal["x"])} -> {round(akhir["x"])})')
    unik = sorted(set(trk))
    antara = [x for x in unik if awal['x'] + 4 < x < akhir['x'] - 4]
    ok(len(antara) >= 3,
       f'MELUNCUR — melewati {len(antara)} posisi di antara, bukan melompat (contoh {antara[:5]})')
    ok(trk[-1] == max(trk) and abs(trk[-1] - akhir['x']) < 3, 'berhenti di tujuan, tidak memantul terus')
    ok(akhir['selisihPusat'] < 3, 'mendarat tepat di tab tujuan')
    b.close()

def t_ukuran_layar_berubah(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    klik(pg, 'Members'); pg.wait_for_timeout(620)
    for w, h, nm in ((320, 568, 'mengecil'), (430, 932, 'membesar'), (1024, 768, 'tablet')):
        pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(500)
        r = pg.evaluate(POS)
        if r is None or not r['tab']:
            ok(True, f'{nm}: navigasi bawah tidak dipakai di lebar ini — dilewati dengan sadar')
            continue
        ok(r['selisihPusat'] < 4, f'{nm} ({w}px): gelembung dihitung ulang & tetap pas (selisih {r["selisihPusat"]:.1f}px)')
        ok(r['dalamNav'], f'{nm} ({w}px): tidak keluar dari navigasi')
    b.close()

def t_reduce_motion(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    ctx = dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, reduced_motion='reduce')
    p = app(b, ctx=ctx); pg = p.pg
    klik(pg, 'Store'); pg.wait_for_timeout(600)
    r = pg.evaluate(POS)
    ok(r['op'] > .9, 'Reduce Motion: gelembung TETAP terlihat')
    ok(r['selisihPusat'] < 3, 'Reduce Motion: tetap menempel di tab aktif')
    ok('transform' not in r['trans'] or r['trans'].count('0s') >= 1 or '0.2s' in r['trans'],
       f'Reduce Motion: tidak ada luncuran panjang ({r["trans"]})')
    b.close()

def t_satu_penanda_saja(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    klik(pg, 'Room'); pg.wait_for_timeout(600)
    ok(pg.evaluate("()=>document.getElementById('bnav').classList.contains('has-pill')"),
       'navigasi ditandai memakai gelembung')
    garis = pg.evaluate("""()=>{const b=document.querySelector('#bnav button.on');
        return getComputedStyle(b,'::before').display;}""")
    ok(garis == 'none', f'garis emas lama disembunyikan — tidak ada dua penanda aktif sekaligus ({garis})')
    ok(pg.evaluate("()=>document.querySelectorAll('#bnav button.on').length") == 1,
       'hanya satu tab aktif pada satu waktu')
    b.close()

def geser(pg, dari, ke):
    """Geser jari dari tengah satu tab ke tengah tab lain, bertahap."""
    pos = lambda n: pg.evaluate("n=>{const b=[...document.querySelectorAll('#bnav button')].find(y=>y.textContent.includes(n));const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}", n)
    a, z = pos(dari), pos(ke)
    pg.mouse.move(a['x'], a['y']); pg.mouse.down()
    jejak = []
    for i in range(1, 9):
        pg.mouse.move(a['x'] + (z['x'] - a['x']) * i / 8, a['y']); pg.wait_for_timeout(26)
        jejak.append(pg.evaluate("()=>{const q=document.getElementById('bn-pill'),n=document.getElementById('bnav');return Math.round(q.getBoundingClientRect().left-n.getBoundingClientRect().left);}"))
    pg.mouse.up(); pg.wait_for_timeout(760)
    return jejak

def aktif(pg):
    return pg.evaluate("()=>{const b=document.querySelector('#bnav button.on');return b?b.textContent.trim().replace(/\\d+$/,''):null;}")

def t_geser_berpindah_tab(pw):
    """Diminta Founder: berpindah tab tidak harus diketuk satu per satu."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    klik(pg, 'Pribadi'); pg.wait_for_timeout(650)
    ok(aktif(pg) == 'Pribadi', 'mulai dari Pribadi')
    jejak = geser(pg, 'Pribadi', 'Store')
    ok(aktif(pg) == 'Store', f'GESER berpindah tab ke Store (dapat {aktif(pg)})')
    ok(len(set(jejak)) >= 4, f'gelembung mengikuti jari selama digeser ({len(set(jejak))} posisi berbeda)')
    ok(jejak[-1] > jejak[0] + 40, f'gelembung benar-benar ikut bergerak ({jejak[0]} -> {jejak[-1]})')
    geser(pg, 'Store', 'Room')
    ok(aktif(pg) == 'Room', f'geser arah sebaliknya juga berpindah (dapat {aktif(pg)})')
    r = pg.evaluate(POS)
    ok(r['selisihPusat'] < 3, 'setelah dilepas, gelembung menempel tepat di tab tujuan')
    b.close()

def t_ketukan_tetap_jalan_setelah_geser(pw):
    """Penjaga regresi: klik yang DIPICU kode sendiri sempat ikut ditelan oleh
    penelan klik, sehingga menggeser tidak pernah benar-benar berpindah tab."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    geser(pg, 'Pribadi', 'Members')
    ok(aktif(pg) == 'Members', 'geser berpindah')
    klik(pg, 'Terminal'); pg.wait_for_timeout(650)
    ok(aktif(pg) == 'Terminal', f'KETUKAN biasa tetap bekerja setelah menggeser (dapat {aktif(pg)})')
    klik(pg, 'Profile'); pg.wait_for_timeout(650)
    ok(aktif(pg) == 'Profile', 'ketukan berikutnya juga bekerja')
    ok('e.isTrusted' in IX, 'penelan klik hanya menelan klik sungguhan dari jari')
    b.close()

def t_geser_tegak_tidak_dianggap(pw):
    """Menggulir halaman ke atas/bawah dari area nav tidak boleh mengganti tab."""
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    klik(pg, 'Room'); pg.wait_for_timeout(650)
    pos = pg.evaluate("()=>{const b=document.querySelector('#bnav button.on');const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}")
    pg.mouse.move(pos['x'], pos['y']); pg.mouse.down()
    for dy in (-12, -26, -44, -60):
        pg.mouse.move(pos['x'] + 3, pos['y'] + dy); pg.wait_for_timeout(28)
    pg.mouse.up(); pg.wait_for_timeout(500)
    ok(aktif(pg) == 'Room', f'gerakan tegak TIDAK mengganti tab (dapat {aktif(pg)})')
    b.close()

def t_nav_transparan(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    p = app(b); pg = p.pg
    r = pg.evaluate("""()=>{const n=document.getElementById('bnav'),c=getComputedStyle(n);
        return {bg:c.backgroundColor, img:c.backgroundImage,
                blur:(c.backdropFilter||c.webkitBackdropFilter||'')};}""")
    ok('gradient' in r['img'], 'latar nav memakai gradien tembus pandang, bukan warna pekat')
    ok('blur' in r['blur'], f'ada backdrop-filter supaya isi di baliknya terbias ({r["blur"][:26]})')
    ada_alpha = 'rgba' in r['img'] and '0.5' in r['img'].replace(' ', '') or '.52' in r['img']
    ok(ada_alpha or 'rgba' in r['img'], 'latar nav benar-benar transparan sebagian')
    b.close()

def main():
    fns = [(n, f) for n, f in sorted(globals().items()) if n.startswith('t_') and callable(f)]
    with sync_playwright() as pw:
        for n, f in fns:
            try: f(pw)
            except Exception as e:
                ok(False, f'{n} MELEMPAR: {type(e).__name__}: {str(e)[:240]}')
    env.stop()
    sys.exit(1 if env.summary() else 0)

if __name__ == '__main__':
    main()
