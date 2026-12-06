# Perkakas bersama untuk tes browser MSFX Store Stage 3 (tests/store-shop-ui.test.py). Pola sama dengan tests/store-ui.test.py (Stage 2).
# index.html ASLI + store/* ASLI di Chromium; Firebase sisi klien = TIRUAN (fbstub.py); panggilan /.netlify/functions/store -> handler backend ASLI di atas Firestore tiruan (st-e2e-server.js).
# BUKAN Netlify, BUKAN Firestore/Storage sungguhan, BUKAN Security Rules, BUKAN iPhone/WebView sungguhan. Semua data = FIXTURE UJI ("UJI ...").
import json, os, struct, subprocess, sys, urllib.request, zlib
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fbstub
ROOT = os.path.dirname(os.path.dirname(HERE))
SHOT_DIR = os.path.join(ROOT, 'tests', 'store', 'shots3'); os.makedirs(SHOT_DIR, exist_ok=True)
SHOTS = os.environ.get('SHOTS') == '1'

def png(w, h, rgb=(200, 150, 40)):
    """PNG polos (tanpa pustaka tambahan) untuk uji unggah gambar."""
    row = b'\x00' + bytes(rgb) * w
    raw = zlib.compress(row * h, 6)
    def chunk(t, d): c = struct.pack('>I', len(d)) + t + d; return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', raw) + chunk(b'IEND', b'')

class Env:
    def __init__(s):
        s.results = []
        s.srv = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'helpers', 'st-e2e-server.js'), '0'], stdout=subprocess.PIPE, text=True, cwd=ROOT)
        s.port = int(s.srv.stdout.readline().split()[1]); s.BASE = f'http://127.0.0.1:{s.port}'
        s.NAMES = fbstub.names_of(open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read())
    def stop(s): s.srv.terminate()
    def ok(s, c, m): s.results.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m, flush=True)
    def post(s, path, obj): return json.loads(urllib.request.urlopen(urllib.request.Request(s.BASE + path, data=json.dumps(obj).encode(), headers={'Content-Type': 'application/json'}, method='POST')).read() or b'{}')
    def get(s, path): return json.loads(urllib.request.urlopen(s.BASE + path).read())
    def ctl(s, **kw):
        # Stage 4: pesanan butuh rekening & opsi ongkir (diisi admin). Setelah reset otomatis diisi FIXTURE uji (ongkir Rp 0 agar total Stage 3 tidak berubah); bare=True -> kosong (uji "belum dikonfigurasi").
        bare = kw.pop('bare', False)
        if kw.get('reset') and not bare and 'payship' not in kw: kw['payship'] = {'pay': True, 'ship': [{'label': 'UJI Ongkir 0', 'feeIdr': 0, 'note': 'fixture uji'}]}
        return s.post('/__ctl', kw)
    def patch(s, path, patch): return s.post('/__patch', {'path': path, 'patch': patch})
    def legacy(s, oid): return s.post('/__legacy', {'id': oid})
    def sweep(s, now=None): return s.post('/__sweep', {'now': now} if now else {})
    def state(s): return s.get('/__state')
    def raw(s, path): return s.get('/__raw?path=' + path)
    def calls(s, act): return [e for e in s.state()['log'] if e['action'] == act]
    def seed(s, products): return s.post('/__seed', {'products': products})
    def asu(s, uid, body, role='MEMBER'): return s.post('/__as', dict(body, uid=uid, role=role))
    def summary(s):
        f = [m for c, m in s.results if not c]
        print(f'\n{len(s.results) - len(f)} lulus, {len(f)} gagal dari {len(s.results)}')
        for m in f: print('GAGAL: ' + m)
        return len(f)

class P:
    """Satu halaman aplikasi (login sebagai uid/role). errs = pageerror; cons = console.error; posts = badan JSON yang dikirim ke fungsi store."""
    def __init__(s, env, b, uid, role, w=390, h=844, name='Uji Member', ctx=None):
        # ctx: argumen new_context siap pakai (mis. playwright.devices['iPhone 13']) untuk emulasi perangkat (UA, DPR, sentuh, viewport). Mesin tetap Chromium.
        s.env = env; s.errs, s.cons, s.reqs, s.posts, s.imgs = [], [], [], [], []; s.uid = uid
        if ctx: w = ctx['viewport']['width']
        s.w = w
        mob = w < 760
        s.ctx = b.new_context(**ctx) if ctx else b.new_context(viewport={'width': w, 'height': h}, is_mobile=mob, has_touch=mob, device_scale_factor=2 if (mob and SHOTS) else 1)
        s.pg = pg = s.ctx.new_page()
        pg.on('pageerror', lambda e: s.errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and s.cons.append(m.text))
        def on_req(r):
            s.reqs.append(r.url)
            if r.url.endswith('/.netlify/functions/store') and r.method == 'POST':
                try: s.posts.append(json.loads(r.post_data or '{}'))
                except Exception: pass
        pg.on('request', on_req)
        PNG = png(64, 64)
        def route(r):
            u = r.request.url
            if 'gstatic.com/firebasejs' in u: return r.fulfill(status=200, content_type='application/javascript', body=fbstub.module(env.NAMES, u.split('/')[-1]))
            if u.startswith('https://firebasestorage.googleapis.com/'): s.imgs.append(u); return r.fulfill(status=200, content_type='image/png', body=PNG)
            if u.startswith(env.BASE): return r.continue_()
            return r.abort()
        pg.route('**/*', route)
        pg.add_init_script(fbstub.init_script(uid, role, name))
        pg.goto(env.BASE + '/index.html'); pg.wait_for_selector('#bnav', state='visible', timeout=12000); pg.wait_for_timeout(500)
    def store(s, wait='.sx-pg'):
        s.pg.click('#bnav [data-tab=store]'); s.pg.wait_for_selector('.sx ' + wait, timeout=9000); s.pg.wait_for_timeout(250); return s
    def txt(s, sel='.sx'): return s.pg.inner_text(sel)
    def tab(s): return s.pg.evaluate("document.getElementById('v-app').dataset.tab")
    def names(s): return s.pg.eval_on_selector_all('.sx-card .sx-nm', 'e=>e.map(x=>x.textContent.trim())')
    def toast(s):
        s.pg.wait_for_selector('#sx-tt:not([hidden])', timeout=3000); return s.txt('#sx-tt')
    def badge(s): return s.pg.evaluate("(()=>{const b=document.querySelector('.sx-top .sx-cb');return b&&!b.hidden?b.textContent.trim():''})()")
    def reload(s):
        s.pg.reload(); s.pg.wait_for_selector('#bnav', state='visible', timeout=12000); s.pg.wait_for_timeout(400)
    def api(s, body, token=True):
        """Memanggil fungsi store dari dalam halaman (token pengguna halaman ini, atau tanpa token) -> {status, json}."""
        return s.pg.evaluate("""async([b,t])=>{const h={'Content-Type':'application/json'};if(t)h.Authorization='Bearer '+await window.MSFX_STX.token();const r=await fetch('/.netlify/functions/store',{method:'POST',headers:h,body:JSON.stringify(b)});let j=null;try{j=await r.json()}catch(e){}return {status:r.status,json:j}}""", [body, token])
    def shot(s, name):
        if SHOTS: s.pg.screenshot(path=os.path.join(SHOT_DIR, name + '.png'))
    def clean(s, tag):
        s.env.ok(not s.errs, f'{tag}: tidak ada pageerror {s.errs[:2]}'); s.env.ok(not s.cons, f'{tag}: tidak ada console.error {s.cons[:2]}')
    def close(s): s.ctx.close()

def metrics(pg):
    return pg.evaluate("""()=>{const bad=[];const sx=document.querySelector('.sx');const vis=e=>{const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&cs.display!=='none'};
      sx.querySelectorAll('button,select,input:not([type=checkbox]):not([type=radio]):not([type=hidden]),textarea,[role=tab],label.sx-rd,label.sx-ck').forEach(e=>{if(!vis(e))return;const r=e.getBoundingClientRect();if(e.closest('.sx-th')||e.closest('.sx-ims'))return;if(r.height<43.5||r.width<43.5)bad.push((e.className||e.tagName)+':'+Math.round(r.width)+'x'+Math.round(r.height))});
      const sc=document.getElementById('sx-sc'),pgx=document.getElementById('sx-bd');return {n:[...sx.querySelectorAll('button,select,input,textarea')].filter(vis).length,doc:document.documentElement.scrollWidth,iw:innerWidth,sc:sc.scrollWidth,scw:sc.clientWidth,pg:pgx.scrollWidth,pgw:pgx.clientWidth,bad}}""")

def covered(pg):
    return pg.evaluate("""()=>{const sc=document.getElementById('sx-sc');sc.scrollTop=sc.scrollHeight;const nav=document.getElementById('bnav').getBoundingClientRect();const bd=document.getElementById('sx-bd');let last=null;for(const c of bd.children){if(c.getBoundingClientRect().height>0)last=c}const s=sc.getBoundingClientRect();return {navTop:nav.top,scBottom:s.bottom,lastBottom:last?last.getBoundingClientRect().bottom:0}}""")
