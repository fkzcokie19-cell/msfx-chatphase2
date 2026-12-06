# Uji integrasi UI Game Center pada index.html ASLI dengan Firebase TIRUAN (tanpa jaringan, tanpa Firebase sungguhan).
# Memeriksa: pengait (kartu beranda, baris Profil), navigasi sidebar, tombol Back, reset saat logout, TIDAK ada penulisan Firestore dari Game Center, dan (Tahap 5) dasbor HANYA memanggil
# endpoint backend game (progress/results/board) dan, bila backend gagal/tidak tersedia, menampilkan status gagal — tanpa data contoh & tanpa label DEMO. (Pengujian dasbor penuh dengan backend sungguhan: tests/gc-dashboard.test.py)
# Jalankan dari root project: python3 tests/gc-ui.test.py   (butuh playwright + chromium)
import re, os, sys, json, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML=open(os.path.join(ROOT,'index.html'),encoding='utf-8').read()
names={}
for lst,url in re.findall(r'import\s*\{([^}]*)\}\s*from\s*"(https://www\.gstatic\.com/firebasejs/10\.12\.0/[^"]+)"',HTML,re.S):
    for n in lst.split(','):
        n=n.strip().split(' as ')[0].strip()
        if n: names.setdefault(url.split('/')[-1],set()).add(n)
WRITES=['setDoc','updateDoc','addDoc','deleteDoc','runTransaction','writeBatch']
def module(file):
    ex=names.get(file,set()); L=[]
    base='''const S=()=>window.__STUB;const snap=(docs=[])=>({docs,size:docs.length,empty:!docs.length,forEach:f=>docs.forEach(f),docChanges:()=>[]});
const W=n=>async(...a)=>{S().writes.push(n);return {id:'x'}};const R=n=>(...a)=>({n,a});'''
    if file=='firebase-app.js': L=['export const initializeApp=()=>({});','export const getApps=()=>[{}];','export const getApp=()=>({});']
    elif file=='firebase-auth.js':
        L=['export const getAuth=()=>({get currentUser(){return window.__STUB.user}});',
           'export const onAuthStateChanged=(a,cb)=>{window.__authcb=cb;setTimeout(()=>cb(window.__STUB.user),30);return()=>{}};']
        for n in ex-{'getAuth','onAuthStateChanged'}: L.append(f'export const {n}=async()=>({{user:window.__STUB.user}});')
    elif file=='firebase-firestore.js':
        for n in ex:
            if n in WRITES: L.append(f'export const {n}=W("{n}");')
            elif n=='getDocs': L.append('export const getDocs=async()=>snap();')
            elif n=='getDoc': L.append('export const getDoc=async r=>r.c==="profiles"?{exists:()=>true,id:r.id,data:()=>({name:"TraderPro",role:"MEMBER",status:"active"})}:{exists:()=>false,id:r.id,data:()=>undefined};')
            elif n=='getCountFromServer': L.append('export const getCountFromServer=async()=>({data:()=>({count:0})});')
            elif n=='onSnapshot': L.append('export const onSnapshot=()=>()=>{};')
            elif n=='doc': L.append('export const doc=(db,c,id)=>({c,id,n:c});')
            elif n=='collection': L.append('export const collection=(db,c)=>({n:c});')
            elif n=='serverTimestamp': L.append('export const serverTimestamp=()=>({__ts:1});')
            elif n=='Timestamp': L.append('export class Timestamp{static fromMillis(m){const t=new Timestamp();t.m=m;return t}static now(){return Timestamp.fromMillis(Date.now())}toMillis(){return this.m}}')
            elif n in('initializeFirestore','getFirestore'): L.append(f'export const {n}=()=>({{}});')
            elif n in('arrayUnion','arrayRemove','increment','deleteField','orderBy','limit','where','startAfter','endBefore','limitToLast','query','documentId'): L.append(f'export const {n}=R("{n}");')
            else: L.append(f'export const {n}=R("{n}");')
    elif file=='firebase-messaging.js':
        L=['export const getMessaging=()=>({});','export const getToken=async()=>"";','export const isSupported=async()=>false;']
    elif file=='firebase-storage.js':
        L=['export const getStorage=()=>({});','export const ref=(s,p)=>({p});','export const uploadBytes=async()=>({});','export const getDownloadURL=async()=>"";','export const deleteObject=async()=>({});']
    return base+'\n'.join(L)
class Q(socketserver.TCPServer): allow_reuse_address=True
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory=ROOT)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
H=functools.partial(Quiet,directory=ROOT)
srv=Q(('127.0.0.1',0),H); port=srv.server_address[1]; threading.Thread(target=srv.serve_forever,daemon=True).start()
res=[]; bodies=[]
def ok(c,m): res.append((bool(c),m)); print(('PASS ' if c else 'FAIL ')+m)
with sync_playwright() as p:
    b=p.chromium.launch()
    def mk(w,h,mob):
        ctx=b.new_context(viewport={'width':w,'height':h},has_touch=mob,is_mobile=mob); pg=ctx.new_page(); errs=[]; reqs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        def route(r):
            u=r.request.url
            if 'gstatic.com/firebasejs' in u:
                f=u.split('/')[-1]; return r.fulfill(status=200,content_type='application/javascript',body=module(f))
            if u.startswith(f'http://127.0.0.1:{port}'):
                if '/.netlify/' in u: reqs.append(u); bodies.append(r.request.post_data or ''); return r.fulfill(status=200,content_type='application/json',body='{}')
                return r.continue_()
            return r.abort()
        pg.route('**/*',route)
        pg.add_init_script("window.__STUB={writes:[],user:{uid:'u1',displayName:'TraderPro',email:'t@x.id',emailVerified:true,getIdToken:async()=>'tok'}};")
        pg.goto(f'http://127.0.0.1:{port}/index.html'); return ctx,pg,errs,reqs
    # ---------- desktop ----------
    ctx,pg,errs,reqs=mk(1254,1254,False)
    try: pg.wait_for_selector('#v-app.on, #v-app:not([hidden])',timeout=8000)
    except Exception as e: pass
    pg.wait_for_timeout(1500); pg.evaluate("document.getElementById('splash')&&document.getElementById('splash').remove()")
    ok(pg.evaluate("!!document.querySelector('#gccard')"),'kartu #gccard ada di beranda')
    ok(pg.evaluate("typeof window.MSFX_GC==='object' && typeof window.MSFX_GCX==='object'"),'loader & jembatan MSFX_GC/MSFX_GCX terpasang')
    pg.wait_for_timeout(800); pg.evaluate("window.__STUB.writes.length=0"); reqs.clear(); bodies.clear()
    pg.evaluate("document.querySelector('#gccard').click()"); pg.wait_for_selector('#gcp:not([hidden])',timeout=5000)
    ok(True,'klik kartu membuka overlay #gcp')
    ok(pg.inner_text('.gc-pn b')=='TraderPro','nama pemain diambil dari akun (TraderPro)')
    ok(pg.evaluate("MSFX_GC.isOpen()"),'isOpen() true')
    # Tahap 3: "Main Sekarang" membuka game sungguhan (bukan lagi modal Coming Soon)
    pg.click('[data-play=quiz]'); pg.wait_for_selector('.gx[data-g=quiz]',timeout=5000)
    ok(pg.is_visible('.gx[data-g=quiz]') and pg.is_hidden('.gc-mb'),'Main Sekarang -> membuka game Trading Quiz (bukan modal Coming Soon)')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    ok(pg.evaluate("!document.querySelector('.gx')") and pg.is_visible('#gcp'),'Esc dari layar awal game kembali ke daftar Game Center (Game Center tetap terbuka)')
    # Tahap 5: backend tiruan hanya menjawab {} (bukan respons sah) -> panel menampilkan GAGAL/belum tersedia, BUKAN data karangan, dan tidak ada label DEMO
    txt=pg.inner_text('#gcp').lower()
    ok('demo' not in txt and 'contoh' not in txt,'dasbor: tidak ada label DEMO / "contoh" di UI')
    ok(pg.evaluate("document.querySelectorAll('#gcp .gc-demo').length")==0,'dasbor: elemen .gc-demo sudah tidak ada')
    ok(('gagal' in txt or 'belum tersedia' in txt or 'tidak tersedia' in txt) and 'satriapro' not in txt and 'rani' not in txt,'backend tak valid -> status gagal/belum tersedia, tanpa nama/angka karangan')
    ok(pg.evaluate("document.querySelectorAll('#gcp .gc-lb .gc-r').length")==0,'leaderboard: tidak ada baris peringkat tanpa data server')
    import json as _j
    acts=sorted(_j.loads(b or '{}').get('action','?') for b in bodies)
    ok(acts==['board','progress','results'],'saat dibuka: tepat 1x progress + 1x results + 1x board (tidak ada panggilan lain): '+str(acts))
    ok(all(set(_j.loads(b).keys())<= {'action','board','period'} for b in bodies if b),'klien tidak mengirim skor/XP/UID: kunci body hanya action/board/period: '+str(bodies))
    pg.click('[data-act=reload]') if pg.query_selector('[data-act=reload]') else None
    pg.wait_for_timeout(400); ok(pg.query_selector('#gcp') is not None,'tombol coba lagi tidak merusak dasbor')
    # modal Coming Soon masih dipakai untuk Pengaturan (fitur belum ada)
    pg.click('[data-act=gear]'); ok(pg.is_visible('.gc-mb') and 'Coming Soon' in pg.inner_text('.gc-mb'),'Pengaturan -> modal Coming Soon (fitur belum ada)')
    pg.keyboard.press('Escape'); ok(pg.is_hidden('.gc-mb') and pg.is_visible('#gcp'),'Esc menutup modal saja')
    # tab leaderboard (Mingguan): berpindah tab + meminta papan dari server (bukan data lokal)
    n0=len(bodies); pg.click('#gct-week'); pg.wait_for_timeout(300)
    ok(pg.get_attribute('#gct-week','aria-selected')=='true','tab Mingguan terpilih')
    ok(any('"period":"week"' in b for b in bodies[n0:]),'tab Mingguan meminta papan week ke server')
    # sound toggle
    pg.click('#gc-snd'); ok(pg.get_attribute('#gc-snd','aria-pressed')=='false','toggle suara berubah')
    pg.wait_for_timeout(300)
    ok(pg.evaluate("window.__STUB.writes.length")==0,'Game Center: TIDAK ada penulisan Firestore saat dibuka + modal + tab + toggle suara: '+str(pg.evaluate("window.__STUB.writes")))
    ok(all(u.endswith('/.netlify/functions/game') for u in reqs),'Game Center: semua panggilan jaringan hanya ke /.netlify/functions/game: '+str(set(reqs)))
    # sidebar -> Profil
    pg.click('[data-nav=me]'); pg.wait_for_timeout(300)
    ok(pg.is_hidden('#gcp') and pg.get_attribute('#v-app','data-tab')=='profile','sidebar Profil menutup Game Center dan membuka tab Profil')
    ok(pg.evaluate("!!document.querySelector('#pr_gc')"),'baris #pr_gc ada di tab Profil')
    pg.click('#pr_gc'); pg.wait_for_selector('#gcp:not([hidden])',timeout=3000); ok(True,'baris Profil membuka Game Center')
    pg.click('[data-act=back]'); pg.wait_for_timeout(300); ok(pg.is_hidden('#gcp'),'tombol kembali menutup Game Center (desktop)')
    pg.evaluate("MSFX_GC.open()"); pg.wait_for_selector('#gcp:not([hidden])'); pg.click('[data-nav=dm]'); pg.wait_for_timeout(300)
    ok(pg.is_hidden('#gcp') and pg.get_attribute('#v-app','data-seg')=='dm','sidebar Private Chat membuka segmen DM')
    # reset saat logout
    pg.evaluate("MSFX_GC.open()"); pg.wait_for_selector('#gcp:not([hidden])')
    pg.evaluate("window.__STUB.user=null; window.__authcb(null)"); pg.wait_for_timeout(600)
    ok(pg.evaluate("!document.querySelector('#gcp')"),'logout menghapus overlay Game Center (reset)')
    ok(not errs,'tidak ada pageerror: '+str(errs[:3])); ctx.close()
    # ---------- mobile: tombol Back perangkat ----------
    ctx,pg,errs,reqs=mk(390,844,True); pg.wait_for_timeout(1800); pg.evaluate("document.getElementById('splash')&&document.getElementById('splash').remove()")
    pg.evaluate("document.querySelector('#gccard').click()"); pg.wait_for_selector('#gcp:not([hidden])',timeout=5000)
    ok(pg.evaluate("history.state&&history.state.msfxChat===1"),'mobile: open memasang 1 entri riwayat (pola EVT)')
    pg.go_back(); pg.wait_for_timeout(400); ok(pg.is_hidden('#gcp'),'mobile: tombol Back perangkat menutup Game Center')
    ok(pg.evaluate("window.scrollX===0 && document.documentElement.scrollWidth<=innerWidth"),'mobile: tidak ada overflow horizontal di halaman')
    ok(not errs,'mobile: tidak ada pageerror: '+str(errs[:3])); ctx.close(); b.close()
bad=[m for o,m in res if not o]; print(f'\nHASIL: {len(res)-len(bad)} lulus, {len(bad)} gagal'); sys.exit(1 if bad else 0)
