# Uji integrasi room "MSFX AI News Predictor" (aipred) pada index.html ASLI dengan Firebase TIRUAN dan endpoint /.netlify/functions/news TIRUAN.
# Membuktikan sisi KLIEN: kapan room muncul/tidak di daftar room, dan bahwa kegagalan endpoint terdiagnosis jelas (tanpa membocorkan token).
# Jalankan dari root project: python3 tests/aip-room.test.py   (butuh playwright + chromium)
import re, os, sys, json, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
names = {}
for lst, url in re.findall(r'import\s*\{([^}]*)\}\s*from\s*"(https://www\.gstatic\.com/firebasejs/10\.12\.0/[^"]+)"', HTML, re.S):
    for n in lst.split(','):
        n = n.strip().split(' as ')[0].strip()
        if n: names.setdefault(url.split('/')[-1], set()).add(n)
WRITES = ['setDoc', 'updateDoc', 'addDoc', 'deleteDoc', 'runTransaction', 'writeBatch']
def module(file):
    ex = names.get(file, set()); L = []
    base = '''const S=()=>window.__STUB;const snap=(docs=[])=>({docs,size:docs.length,empty:!docs.length,forEach:f=>docs.forEach(f),docChanges:()=>[]});
const W=n=>async(...a)=>{S().writes.push(n);return {id:'x'}};const R=n=>(...a)=>({n,a});'''
    if file == 'firebase-app.js': L = ['export const initializeApp=()=>({});', 'export const getApps=()=>[{}];', 'export const getApp=()=>({});']
    elif file == 'firebase-auth.js':
        L = ['export const getAuth=()=>({get currentUser(){return window.__STUB.user}});',
             'export const onAuthStateChanged=(a,cb)=>{window.__authcb=cb;setTimeout(()=>cb(window.__STUB.user),30);return()=>{}};']
        for n in ex - {'getAuth', 'onAuthStateChanged'}: L.append(f'export const {n}=async()=>({{user:window.__STUB.user}});')
    elif file == 'firebase-firestore.js':
        for n in ex:
            if n in WRITES: L.append(f'export const {n}=W("{n}");')
            elif n == 'getDocs': L.append('export const getDocs=async()=>snap();')
            elif n == 'getDoc': L.append('export const getDoc=async r=>r.c==="profiles"?{exists:()=>true,id:r.id,data:()=>({name:"TraderPro",role:window.__STUB.role,status:"active"})}:{exists:()=>false,id:r.id,data:()=>undefined};')
            elif n == 'getCountFromServer': L.append('export const getCountFromServer=async()=>({data:()=>({count:0})});')
            elif n == 'onSnapshot': L.append('export const onSnapshot=()=>()=>{};')
            elif n == 'doc': L.append('export const doc=(db,c,id)=>({c,id,n:c});')
            elif n == 'collection': L.append('export const collection=(db,c)=>({n:c});')
            elif n == 'serverTimestamp': L.append('export const serverTimestamp=()=>({__ts:1});')
            elif n == 'Timestamp': L.append('export class Timestamp{static fromMillis(m){const t=new Timestamp();t.m=m;return t}static now(){return Timestamp.fromMillis(Date.now())}toMillis(){return this.m}}')
            elif n in ('initializeFirestore', 'getFirestore'): L.append(f'export const {n}=()=>({{}});')
            else: L.append(f'export const {n}=R("{n}");')
    elif file == 'firebase-messaging.js':
        L = ['export const getMessaging=()=>({});', 'export const getToken=async()=>"";', 'export const isSupported=async()=>false;']
    elif file == 'firebase-storage.js':
        L = ['export const getStorage=()=>({});', 'export const ref=(s,p)=>({p});', 'export const uploadBytes=async()=>({});', 'export const getDownloadURL=async()=>"";', 'export const deleteObject=async()=>({});']
    return base + '\n'.join(L)
class Q(socketserver.TCPServer): allow_reuse_address = True
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = Q(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT)); port = srv.server_address[1]; threading.Thread(target=srv.serve_forever, daemon=True).start()
res = []
def ok(c, m): res.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m)

def run(b, role, news, label, query=''):
    """news = dict(status=int, body=dict) | 'abort' | 'badjson'. Mengembalikan state halaman setelah login."""
    ctx = b.new_context(viewport={'width': 1254, 'height': 1000}); pg = ctx.new_page(); errs = []; logs = []; reqs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: logs.append((m.type, m.text)))
    def route(r):
        u = r.request.url
        if 'gstatic.com/firebasejs' in u:
            return r.fulfill(status=200, content_type='application/javascript', body=module(u.split('/')[-1]))
        if u.startswith(f'http://127.0.0.1:{port}'):
            if '/.netlify/functions/news' in u:
                try: bd = json.loads(r.request.post_data or '{}')
                except Exception: bd = {}
                reqs.append({'action': bd.get('action'), 'auth': r.request.headers.get('authorization', '')})
                if news == 'abort': return r.abort()
                if news == 'badjson': return r.fulfill(status=200, content_type='text/html', body='<html>Not Found</html>')
                s = news
                if isinstance(news, list): s = news.pop(0) if len(news) > 1 else news[0]   # urutan respons (untuk uji pemulihan)
                return r.fulfill(status=s['status'], content_type='application/json', body=json.dumps(s['body']))
            if '/.netlify/' in u: return r.fulfill(status=200, content_type='application/json', body='{}')
            return r.continue_()
        return r.abort()
    pg.route('**/*', route)
    pg.add_init_script("window.__STUB={writes:[],role:%s,user:{uid:'u1',displayName:'TraderPro',email:'t@x.id',emailVerified:true,getIdToken:async()=>'SECRET-ID-TOKEN-123'}};" % json.dumps(role))
    pg.goto(f'http://127.0.0.1:{port}/index.html{query}')
    try: pg.wait_for_selector('#v-app.on, #v-app:not([hidden])', timeout=8000)
    except Exception: pass
    pg.wait_for_timeout(1500)
    st = pg.evaluate("""() => ({ inRooms: [...document.querySelectorAll('#tabs button.rm')].some(b => b.dataset.r === 'aipred'),
        tabCount: document.querySelectorAll('#tabs button.rm').length, live: (document.querySelector('.ch .live')||{}).textContent || '' })""")
    st.update(errs=errs, logs=logs, reqs=reqs, pg=pg, ctx=ctx); return st

if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch()
        A = lambda **k: {'status': 200, 'body': {'ok': True, **k}}
        def go(role, news):
            r = run(b, role, news, ''); return r
        def done(r): r['ctx'].close()
        # 1. Founder/Admin: endpoint sukses -> room terlihat (audiens internal / off)
        for role in ('FOUNDER', 'ADMIN'):
            for aud in ('internal', 'off'):
                r = go(role, A(audience=aud, allowed=(aud == 'internal'), admin=True, why='allowed' if aud == 'internal' else 'audience_off', role=role))
                ok(r['inRooms'], f'{role}, audiens {aud}: room aipred muncul di daftar'); ok(not r['errs'], f'{role}/{aud}: tidak ada pageerror {r["errs"][:2]}')
                if aud == 'off':   # buka room: panel audiens tampil, data ditolak server (403) -> pesan jelas, bukan kosong
                    pg = r['pg']; pg.evaluate("document.querySelector('#tabs button.rm[data-r=aipred]').click()"); pg.wait_for_timeout(700)
                    t = pg.evaluate("(document.querySelector('#aip')||{}).innerText||''")
                    ok('Panel internal' in t and 'Simpan audiens' in t, f'{role}/off: room terbuka & panel pengaturan audiens tersedia')
                done(r)
        # 2. Member/VIP: server bilang tidak berhak -> room TIDAK ada, hitungan room tidak berubah
        for role, aud, al in [('MEMBER', 'internal', False), ('MEMBER', 'off', False), ('VIP', 'internal', False), ('MEMBER', 'vip', False), ('VIP', 'vip', True), ('MEMBER', 'all', True)]:
            r = go(role, A(audience=aud, allowed=al, admin=False, why='allowed' if al else 'role_not_permitted', role=role))
            ok(r['inRooms'] == al, f'{role}, audiens {aud}: room {"muncul" if al else "TIDAK muncul"} (mengikuti keputusan server)')
            # Jumlah tab bergantung role, dan itu disengaja. Okt 2026: MEMBER
            # dibatasi ke room dasar saja. Angkanya tetap di-hard-code agar room
            # yang hilang atau bertambah tanpa sengaja langsung ketahuan.
            #   16 = seluruh room, untuk PREMIUM ke atas
            #    2 = 'umum' + 'profit', untuk MEMBER
            n = 2 if role == 'MEMBER' else 16
            if not al: ok(r['tabCount'] == n and f'LIVE · {n} ROOMS' in r['live'], f'{role}/{aud}: daftar room & hitungan sesuai role (harap {n}, dapat {r["tabCount"]})')
            done(r)
        # 3. Klien TIDAK memaksa room tampil: role di profil FOUNDER tetapi server menolak (allowed=false, admin=false)
        r = go('FOUNDER', A(audience='internal', allowed=False, admin=False, why='role_not_permitted', role='Founder'))
        ok(not r['inRooms'], 'role klien FOUNDER tapi server menolak -> room tidak dipaksa tampil'); done(r)
        # 4. Kegagalan endpoint terdiagnosis jelas
        for lab, news, http in [('HTTP 500', {'status': 500, 'body': {'error': 'server error'}}, 500), ('HTTP 401', {'status': 401, 'body': {'error': 'invalid token'}}, 401),
                                ('HTTP 404 (fungsi tidak ter-deploy)', {'status': 404, 'body': {}}, 404), ('respons bukan JSON', 'badjson', 200), ('jaringan putus', 'abort', 0)]:
            r = go('FOUNDER', news); pg = r['pg']
            if lab in ('HTTP 500', 'jaringan putus'): pg.wait_for_timeout(5500)   # menunggu percobaan ulang (1,5 dtk + 3 dtk)
            warn = [t for ty, t in r['logs'] if t.startswith('[AIP]')]
            ok(any('[AIP] panggilan access gagal' in t for t in warn), f'{lab}: console memuat "[AIP] panggilan access gagal" -> {warn[:1]}')
            ok(not r['inRooms'], f'{lab}: room tidak tampil (tidak dipaksa)')
            n = len([q for q in r['reqs'] if q['action'] == 'access'])
            if lab == 'HTTP 500': ok(n == 3, f'{lab}: gangguan sementara dicoba ulang 3x (aktual {n})')
            if lab in ('HTTP 401', 'HTTP 404 (fungsi tidak ter-deploy)'): ok(n == 1, f'{lab}: penolakan 4xx tidak diulang (aktual {n})')
            leak = [t for ty, t in r['logs'] if 'SECRET-ID-TOKEN' in t]; ok(not leak, f'{lab}: ID token tidak muncul di console'); done(r)
        # 5. Pulih sendiri: 500 lalu sukses pada percobaan ke-2 -> room muncul
        r = go('FOUNDER', [{'status': 500, 'body': {}}, A(audience='off', allowed=False, admin=True, why='audience_off', role='FOUNDER')]); r['pg'].wait_for_timeout(2500)
        ok(r['pg'].evaluate("!![...document.querySelectorAll('#tabs button.rm')].find(b=>b.dataset.r==='aipred')"), 'gagal sekali lalu pulih: room muncul tanpa reload'); done(r)
        b.close()
    bad = [m for o, m in res if not o]; print(f'\nHASIL: {len(res) - len(bad)} lulus, {len(bad)} gagal'); sys.exit(1 if bad else 0)
