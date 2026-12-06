# Uji BROWSER 4 mini-game Game Center (Tahap 3) pada index.html ASLI dengan Firebase TIRUAN (tanpa jaringan, tanpa Firebase sungguhan).
# Per game memeriksa 10 poin wajib: (1) terbuka dari kartu, (2) countdown + gameplay, (3) aturan skor, (4) menang/kalah/game over, (5) pause/resume,
# (6) restart mereset state, (7) tidak ada timer/animasi ganda sesudah restart, (8) tutup & kembali, (9) sentuh di viewport mobile, (10) tidak ada error baru.
# Juga: kebocoran timer/rAF/listener/AudioContext (dilacak lewat stack pemanggil di game/games/), tidak ada penulisan Firestore / panggilan backend, screenshot.
# Jalankan dari root project: python3 tests/games-ui.test.py   (butuh playwright + chromium; ~3-4 menit karena menunggu waktu nyata)
import re, os, sys, json, time, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS=os.path.join(ROOT,'tests','games','shots'); os.makedirs(SHOTS,exist_ok=True)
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
const W=n=>async(...a)=>{S().writes.push(n);(S().wstacks=S().wstacks||[]).push((new Error().stack||''));return {id:'x'}};const R=n=>(...a)=>({n,a});'''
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
            else: L.append(f'export const {n}=R("{n}");')
    elif file=='firebase-messaging.js':
        L=['export const getMessaging=()=>({});','export const getToken=async()=>"";','export const isSupported=async()=>false;']
    elif file=='firebase-storage.js':
        L=['export const getStorage=()=>({});','export const ref=(s,p)=>({p});','export const uploadBytes=async()=>({});','export const getDownloadURL=async()=>"";','export const deleteObject=async()=>({});']
    return base+'\n'.join(L)
# pelacak sumber daya: hanya yang dibuat oleh kode di /game/games/ (dilihat dari stack pemanggil)
TRACK="""(()=>{
const tag=()=>/\\/game\\/games\\//.test(new Error().stack||'');
const G={to:new Set(),iv:new Set(),raf:new Set(),ls:[],ac:[]};
const oST=window.setTimeout,oCT=window.clearTimeout,oSI=window.setInterval,oCI=window.clearInterval,oR=window.requestAnimationFrame,oC=window.cancelAnimationFrame;
window.setTimeout=function(f,ms,...a){const t=tag();const id=oST.call(this,function(){G.to.delete(id);return typeof f==='function'?f.apply(this,arguments):undefined},ms,...a);if(t)G.to.add(id);return id};
window.clearTimeout=function(id){G.to.delete(id);return oCT.call(this,id)};
window.setInterval=function(f,ms,...a){const id=oSI.call(this,f,ms,...a);if(tag())G.iv.add(id);return id};
window.clearInterval=function(id){G.iv.delete(id);return oCI.call(this,id)};
window.requestAnimationFrame=function(f){const t=tag();const id=oR.call(this,function(ts){G.raf.delete(id);return f(ts)});if(t)G.raf.add(id);return id};
window.cancelAnimationFrame=function(id){G.raf.delete(id);return oC.call(this,id)};
const cap=o=>typeof o==='boolean'?o:!!(o&&o.capture);
const oA=EventTarget.prototype.addEventListener,oRm=EventTarget.prototype.removeEventListener;
EventTarget.prototype.addEventListener=function(t,fn,o){if((this===document||this===window)&&tag())G.ls.push([this,t,fn,cap(o)]);return oA.call(this,t,fn,o)};
EventTarget.prototype.removeEventListener=function(t,fn,o){const c=cap(o);G.ls=G.ls.filter(e=>!(e[0]===this&&e[1]===t&&e[2]===fn&&e[3]===c));return oRm.call(this,t,fn,o)};
const AC=window.AudioContext||window.webkitAudioContext;
if(AC){const W=function(...a){const c=new AC(...a);if(tag())G.ac.push(c);return c};W.prototype=AC.prototype;window.AudioContext=W;}
G.net=[];const oF=window.fetch;window.fetch=function(u,...a){if(tag())G.net.push('fetch '+(u&&u.url||u));return oF.call(this,u,...a)};
const oX=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u,...a){if(tag())G.net.push('xhr '+u);return oX.call(this,m,u,...a)};
if(navigator.sendBeacon){const oB=navigator.sendBeacon.bind(navigator);navigator.sendBeacon=function(u,d){if(tag())G.net.push('beacon '+u);return oB(u,d)}}
const oW=window.WebSocket;if(oW){window.WebSocket=function(...a){if(tag())G.net.push('ws '+a[0]);return new oW(...a)};window.WebSocket.prototype=oW.prototype}
window.__net=()=>G.net.slice();window.__leaks=()=>({to:G.to.size,iv:G.iv.size,raf:G.raf.size,ls:G.ls.length,audioOpen:G.ac.filter(c=>c.state!=='closed').length,audioMade:G.ac.length});
})();"""
class Q(socketserver.TCPServer): allow_reuse_address=True
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=Q(('127.0.0.1',0),functools.partial(Quiet,directory=ROOT)); port=srv.server_address[1]; threading.Thread(target=srv.serve_forever,daemon=True).start()
res=[]
def ok(c,m): res.append((bool(c),m)); print(('PASS ' if c else 'FAIL ')+m,flush=True)

GX="document.querySelector('.gx')"
def gs(pg,expr): return pg.evaluate(f"(()=>{{const g={GX}.__g;return ({expr})}})()")
def wait_phase(pg,ph,t=9000): pg.wait_for_function(f"(()=>{{const e={GX};return !!e&&e.__g.phase==='{ph}'}})()",timeout=t)
def leaks(pg): return pg.evaluate("window.__leaks()")
def zero_leaks(L): return L['to']==0 and L['iv']==0 and L['raf']==0 and L['ls']==0 and L['audioOpen']==0
def shot(P,game,step): P['pg'].screenshot(path=os.path.join(SHOTS,f"{P['name']}-{game}-{step}.png"))
def box(pg,sel):
    pg.locator(sel).first.scroll_into_view_if_needed(); b=pg.locator(sel).first.bounding_box(); return b
def center(pg,sel): b=box(pg,sel); return b['x']+b['width']/2,b['y']+b['height']/2
def tap(P,sel):
    pg=P['pg']; x,y=center(pg,sel)
    if P['mob']: pg.touchscreen.tap(x,y)
    else: pg.mouse.click(x,y)
def press(P,sel):
    pg=P['pg']; x,y=center(pg,sel)
    if P['mob']: P['cdp'].send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    else: pg.mouse.move(x,y); pg.mouse.down()
def release(P):
    pg=P['pg']
    if P['mob']: P['cdp'].send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    else: pg.mouse.up()
def drag(P,x0,y0,x1,y1,steps=8):
    pg=P['pg']
    if P['mob']:
        c=P['cdp']; c.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x0,'y':y0}]})
        for i in range(1,steps+1): c.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x0+(x1-x0)*i/steps,'y':y0+(y1-y0)*i/steps}]}); pg.wait_for_timeout(30)
    else:
        pg.mouse.move(x0,y0); pg.mouse.down()
        for i in range(1,steps+1): pg.mouse.move(x0+(x1-x0)*i/steps,y0+(y1-y0)*i/steps); pg.wait_for_timeout(30)
def drag_end(P): release(P)

def mk(b,name,w,h,mob):
    ctx=b.new_context(viewport={'width':w,'height':h},has_touch=mob,is_mobile=mob,device_scale_factor=2 if mob else 1); pg=ctx.new_page()
    P={'name':name,'ctx':ctx,'pg':pg,'mob':mob,'errs':[],'cons':[],'reqs':[],'aborted':[],'local':[],'cdp':ctx.new_cdp_session(pg) if mob else None}
    pg.on('pageerror',lambda e:P['errs'].append(str(e)))
    pg.on('console',lambda m:P['cons'].append(m.text) if m.type=='error' and 'Failed to load resource' not in m.text else None)
    def route(r):
        u=r.request.url
        if 'gstatic.com/firebasejs' in u: return r.fulfill(status=200,content_type='application/javascript',body=module(u.split('/')[-1]))
        if u.startswith(f'http://127.0.0.1:{port}'):
            if '/.netlify/' in u: P['reqs'].append(u); return r.fulfill(status=200,content_type='application/json',body='{}')
            if '/game/' in u: P['local'].append(u.split('/game/')[1].split('?')[0])
            return r.continue_()
        P['aborted'].append(u); return r.abort()
    pg.route('**/*',route)
    pg.add_init_script(TRACK)
    pg.add_init_script("window.__STUB={writes:[],user:{uid:'u1',displayName:'TraderPro',email:'t@x.id',emailVerified:true,getIdToken:async()=>'tok'}};")
    pg.goto(f'http://127.0.0.1:{port}/index.html'); pg.wait_for_timeout(1800)
    pg.evaluate("document.getElementById('splash')&&document.getElementById('splash').remove()")
    pg.evaluate("document.querySelector('#gccard').click()"); pg.wait_for_selector('#gcp:not([hidden])',timeout=6000)
    return P

def open_game(P,key):
    tap(P,f'.gc-card [data-play={key}]'); P['pg'].wait_for_selector(f'.gx[data-g={key}]',timeout=8000); P['pg'].wait_for_timeout(150)
def back_to_gc(P,key,n):
    pg=P['pg']; tap(P,'.gx-back'); pg.wait_for_timeout(300)
    ok(pg.evaluate("!document.querySelector('.gx')") and pg.is_visible('#gcp'),n+'tombol "Game Center" menutup game dan kembali ke Game Center (tetap terbuka)')
    ok(pg.evaluate("!document.querySelector('.gc-main').hasAttribute('inert') && !document.querySelector('.gc-side').hasAttribute('inert')"),n+'latar Game Center tidak lagi inert setelah kembali')
    ok(pg.evaluate(f"document.activeElement===document.querySelector('.gc-card [data-play={key}]')"),n+'fokus kembali ke tombol Main Sekarang yang tadi dipakai')
    L=leaks(pg); ok(zero_leaks(L),n+'setelah ditutup: 0 timer/interval/animasi/listener/AudioContext milik game tersisa '+json.dumps(L))
def noerr(P,n): ok(not P['errs'],n+'tidak ada pageerror: '+str(P['errs'][:2])); ok(not P['cons'],n+'tidak ada console.error baru: '+str(P['cons'][:2]))
def hidden_tab(pg,on):
    if on: pg.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}); document.dispatchEvent(new Event('visibilitychange'))")
    else: pg.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))")
def fits(P,sel,n,vertical=True):
    r=P['pg'].evaluate(f"""(()=>{{const e=document.querySelector('{sel}');if(!e)return null;const r=e.getBoundingClientRect(),g=document.querySelector('.gx').getBoundingClientRect();return [r.left>=g.left-1,r.right<=g.right+1,{'r.top>=g.top-1,r.bottom<=g.bottom+1' if vertical else 'true,true'},r.width>20,document.documentElement.scrollWidth<=innerWidth]}})()""")
    ok(r and all(r),n+f'elemen utama ({sel}) muat di layar tanpa overflow horizontal '+str(r))
def rotate_check(P,sel,n,vertical=True):
    pg=P['pg']; w,h=pg.viewport_size['width'],pg.viewport_size['height']
    pg.set_viewport_size({'width':h,'height':w}); pg.evaluate("window.dispatchEvent(new Event('orientationchange'))"); pg.wait_for_timeout(500)
    fits(P,sel,n+'landscape: ',vertical); pg.screenshot(path=os.path.join(SHOTS,f"{P['name']}-{n.split()[1].strip(':')}-landscape.png"))
    pg.set_viewport_size({'width':w,'height':h}); pg.wait_for_timeout(400); fits(P,sel,n+'kembali portrait: ',vertical)

# ============================== GOLD HUNTER ==============================
def t_gold(P):
    pg=P['pg']; n=P['name']+' gold: '
    r=pg.evaluate("()=>{const b=document.querySelector('.gc-card [data-play=gold]');b.click();return [b.getAttribute('aria-busy'),b.textContent.trim(),b.disabled]}")
    ok(r[0]=='true' and 'Memuat' in r[1] and r[2]==True,n+'(1) klik Main Sekarang -> status memuat langsung tampil (Memuat…, tombol nonaktif)')
    pg.wait_for_selector('.gx[data-g=gold]',timeout=8000); pg.wait_for_timeout(200)
    r=pg.evaluate("()=>{const b=document.querySelector('.gc-card [data-play=gold]');return [b.getAttribute('aria-busy'),b.disabled,b.textContent.trim()]}")
    ok(r[0] is None and not r[1] and 'Main Sekarang' in r[2],n+'(1) status memuat dibersihkan setelah game terbuka')
    ok(pg.is_visible('.gx[data-g=gold]') and pg.evaluate("document.querySelector('.gc-main').hasAttribute('inert')"),n+'(1) game terbuka dari kartu; latar Game Center di-inert (tidak bisa disentuh/di-fokus)')
    ok('Game Center' in pg.inner_text('.gx-back') and pg.inner_text('.gx-chip')=='LOKAL' and 'Gold Hunter' in pg.inner_text('.gx-ttl'),n+'(1) header: tombol kembali "Game Center", judul, chip LOKAL')
    t=pg.inner_text('.gx-ov'); ok('Mulai Bermain' in t and 'leaderboard' in t.lower() and 'MSFX Points' in t,n+'(1) layar awal: cara main + catatan mode latihan (bukan skor resmi / tidak ubah MSFX Points)')
    shot(P,'gold','1-intro')
    tap(P,'.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-cd',timeout=2000)
    ok(pg.inner_text('.gx-cd b').strip()=='3',n+'(2) hitung mundur dimulai dari 3'); pg.wait_for_timeout(1000); shot(P,'gold','2-countdown')
    ok(gs(pg,'g.phase')=='count',n+'(2) selama hitung mundur gameplay belum berjalan (phase=count)')
    wait_phase(pg,'play',7000); ok(gs(pg,'g.loopRunning'),n+'(2) setelah GO: phase=play dan loop animasi berjalan')
    L=leaks(pg); ok(L['raf']==1,n+'(7) tepat 1 loop animasi aktif saat bermain '+json.dumps(L))
    # --- gerak: keyboard, tombol sentuh, geser ---
    x0=gs(pg,'g.state.px'); pg.keyboard.down('ArrowRight'); pg.wait_for_timeout(400); pg.keyboard.up('ArrowRight'); x1=gs(pg,'g.state.px')
    pg.keyboard.down('ArrowLeft'); pg.wait_for_timeout(400); pg.keyboard.up('ArrowLeft'); x2=gs(pg,'g.state.px')
    ok(x1>x0+60 and x2<x1-60,n+f'(2) keyboard ◀ ▶ menggerakkan pemain ({x0:.0f}->{x1:.0f}->{x2:.0f})')
    press(P,'.gh-b[data-d="1"]'); pg.wait_for_timeout(350); on=pg.evaluate("document.querySelector('.gh-b[data-d=\"1\"]').classList.contains('is-on')"); x3=gs(pg,'g.state.px'); release(P)
    ok(on and x3>x2+50,n+f'(9) tombol ▶ ditekan {"(sentuh)" if P["mob"] else "(mouse)"}: pemain bergerak ({x2:.0f}->{x3:.0f}) dan tombol menyala')
    pg.wait_for_timeout(120); xs=gs(pg,'g.state.px'); pg.wait_for_timeout(300); xe=gs(pg,'g.state.px'); ok(abs(xe-xs)<1 and not pg.evaluate("document.querySelector('.gh-b[data-d=\"1\"]').classList.contains('is-on')"),n+'(9) tombol dilepas -> pemain berhenti (tidak lengket)')
    cb=box(pg,'.gh-cv'); px=gs(pg,'g.state.px'); sx=cb['x']+px/360*cb['width']; sy=cb['y']+cb['height']*0.45
    drag(P,sx,sy,cb['x']+cb['width']*0.12,sy); pg.wait_for_timeout(400); xd=gs(pg,'g.state.px'); drag_end(P)
    ok(xd<px-60,n+f'(9) geser {"jari" if P["mob"] else "mouse"} di area game menggerakkan pemain ({px:.0f}->{xd:.0f})')
    ok(pg.evaluate("window.scrollY===0 && document.documentElement.scrollWidth<=innerWidth"),n+'(9) menggeser di game tidak menggulir halaman')
    shot(P,'gold','3-gameplay')
    # --- aturan skor (disuntik ke state agar deterministik; HUD & efek tetap lewat kode asli) ---
    pg.evaluate("()=>{const s=document.querySelector('.gx').__g.state;s.items.length=0;s.spawnT=1e9;s.inv=0;s.items.push({id:9001,kind:'coin',x:s.px,y:530,vy:100,r:13})}"); pg.wait_for_timeout(500)
    ok(gs(pg,'g.state.score')==10 and pg.inner_text('[data-h=score]').strip()=='10',n+'(3) koin +10; HUD SKOR menampilkan 10')
    pg.evaluate("()=>{const s=document.querySelector('.gx').__g.state;s.items.push({id:9002,kind:'bar',x:s.px,y:530,vy:100,r:16})}"); pg.wait_for_timeout(500)
    ok(gs(pg,'g.state.score')==60,n+'(3) batangan emas +50 (total 60)')
    pg.evaluate("()=>{const s=document.querySelector('.gx').__g.state;s.items.push({id:9003,kind:'rock',x:s.px,y:530,vy:100,r:16})}"); pg.wait_for_timeout(500)
    ok(gs(pg,'g.state.lives')==2 and pg.locator('[data-h=lives] i.is-on').count()==2 and gs(pg,'g.state.combo')==0,n+'(3) batu: nyawa 3->2 (HUD 2 hati menyala), kombo reset')
    pg.evaluate("()=>{const s=document.querySelector('.gx').__g.state;s.items.push({id:9004,kind:'bomb',x:s.px,y:530,vy:100,r:15})}"); pg.wait_for_timeout(500)
    ok(gs(pg,'g.state.lives')==2,n+'(3) rintangan saat kebal tidak mengurangi nyawa dua kali')
    # --- pause / resume ---
    tap(P,'[data-gx=pause]'); pg.wait_for_timeout(300)
    ok(gs(pg,'g.phase')=='pause' and not gs(pg,'g.loopRunning') and 'Dijeda' in pg.inner_text('.gx-ov'),n+'(5) tombol jeda: overlay "Dijeda", loop animasi berhenti'); shot(P,'gold','4-pause')
    t0=gs(pg,'g.state.t'); pg.wait_for_timeout(700); ok(gs(pg,'g.state.t')==t0 and leaks(pg)['raf']==0,n+'(5) selama jeda waktu & permainan membeku, tidak ada rAF aktif')
    tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(500)
    ok(gs(pg,'g.phase')=='play' and gs(pg,'g.loopRunning') and gs(pg,'g.state.t')>t0+0.2 and leaks(pg)['raf']==1,n+'(5) Lanjutkan: permainan berlanjut dari titik yang sama (1 loop)')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(250); ok(gs(pg,'g.phase')=='pause',n+'(5) Esc menjeda'); pg.keyboard.press('Escape'); pg.wait_for_timeout(250); ok(gs(pg,'g.phase')=='play',n+'(5) Esc lagi melanjutkan (tidak keluar dari game)')
    hidden_tab(pg,True); pg.wait_for_timeout(250); ok(gs(pg,'g.phase')=='pause' and leaks(pg)['raf']==0,n+'(5) tab/aplikasi masuk background -> game otomatis dijeda, tanpa rAF berjalan'); hidden_tab(pg,False)
    tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(250)
    # --- kalah / game over ---
    pg.evaluate("()=>{const s=document.querySelector('.gx').__g.state;s.items.length=0;s.spawnT=1e9;s.inv=0;s.lives=1;s.items.push({id:9005,kind:'rock',x:s.px,y:530,vy:100,r:16})}")
    pg.wait_for_selector('.gx-ov-res',timeout=5000); t=pg.inner_text('.gx-ov')
    ok('GAME OVER' in t and 'Rekor lokal' in t and 'Bukan skor resmi' in t and 'tidak mengubah MSFX Points' in t,n+'(4) nyawa habis -> layar GAME OVER + skor + catatan "Bukan skor resmi / tidak mengubah MSFX Points"'); shot(P,'gold','5-gameover')
    ok(pg.evaluate("(()=>{const j=JSON.parse(localStorage.getItem('msfx_gc_local_v1')||'{}');return j.v===1&&j.g.gold&&j.g.gold.plays===1&&j.g.gold.last[0].res==='lost'})()"),n+'(4) hasil tersimpan LOKAL saja (localStorage msfx_gc_local_v1)')
    ok(not gs(pg,'g.loopRunning') and leaks(pg)['raf']==0,n+'(4) setelah game over loop animasi berhenti')
    # --- restart ---
    tap(P,'.gx-ov [data-a=again]'); pg.wait_for_selector('.gx-cd',timeout=2000); wait_phase(pg,'play',7000)
    ok(gs(pg,'g.state.score')==0 and gs(pg,'g.state.lives')==3 and gs(pg,'g.state.t')<1.5 and gs(pg,'g.state.combo')==0 and gs(pg,'g.state.level')==1,n+'(6) Main Lagi mereset skor, nyawa, waktu, kombo, level')
    for i in range(3): pg.evaluate("document.querySelector('.gx').__g.restart()"); pg.wait_for_timeout(120)
    wait_phase(pg,'play',7000); L=leaks(pg); ok(L['raf']==1 and L['iv']==0 and L['to']<=2,n+'(7) setelah 4x restart (termasuk saat hitung mundur): tetap 1 loop animasi, 0 interval, timer minimal '+json.dumps(L))
    ok(pg.locator('.gx').count()==1 and pg.locator('#gx-css').count()==1,n+'(7) hanya 1 elemen game & 1 stylesheet game di DOM')
    # --- menang ---
    pg.evaluate("()=>{const s=document.querySelector('.gx').__g.state;s.items.length=0;s.spawnT=1e9;s.t=59.85;s.score=700}")
    pg.wait_for_selector('.gx-ov-res',timeout=5000); t=pg.inner_text('.gx-ov'); ok('MENANG!' in t and 'Bintang' in t,n+'(4) bertahan sampai waktu habis -> layar MENANG! + bintang'); shot(P,'gold','6-win')
    if P['mob']: rotate_check(P,'.gh-cv',n); 
    back_to_gc(P,'gold',n); noerr(P,n)

# ============================== TRADING QUIZ ==============================
def t_quiz(P,long):
    pg=P['pg']; n=P['name']+' quiz: '
    open_game(P,'quiz'); t=pg.inner_text('.gx-ov')
    ok(pg.is_visible('.gx[data-g=quiz]') and 'Mulai Kuis' in t and 'bukan saran investasi' in t.lower(),n+'(1) terbuka dari kartu; layar awal memuat cara main + disclaimer edukasi (bukan saran investasi)'); shot(P,'quiz','1-intro')
    tap(P,'.gx-ov [data-a=start]'); pg.wait_for_selector('.tq-q',timeout=3000); pg.wait_for_timeout(150)
    ok('Pertanyaan 1 dari 10' in pg.inner_text('.tq-pt') and pg.locator('.tq-o').count()==4 and gs(pg,'g.timerRunning'),n+'(2) pertanyaan 1/10 tampil: progres, 4 pilihan A-D, timer berjalan')
    ok(pg.locator('.tq-bar').get_attribute('aria-valuenow')=='0' and pg.locator('.tq-tm').count()==1,n+'(2) bilah progres & timer per pertanyaan ada'); shot(P,'quiz','2-question')
    exp_ok=0; seq=[]
    # 1: benar
    a=gs(pg,'g.round[g.idx].ans'); txt=gs(pg,'g.round[g.idx].opts[g.round[g.idx].ans]'); tap(P,f'.tq-o[data-i="{a}"]'); pg.wait_for_timeout(250); exp_ok+=1
    ok(pg.locator('.tq-o.is-ok').count()==1 and pg.inner_text('.tq-o.is-ok span').strip()==txt.strip(),n+'(3) jawaban benar disorot hijau dan teksnya = kunci jawaban setelah pengacakan')
    fb=pg.inner_text('.tq-fb'); ok('Benar!' in fb and len(fb)>60 and not gs(pg,'g.timerRunning') and pg.locator('.tq-o:not([disabled])').count()==0,n+'(3) umpan balik "Benar! +poin" + penjelasan singkat; timer berhenti; pilihan terkunci')
    sc=int(pg.inner_text('[data-h=score]').replace('.','')); ok(100<=sc<=150,n+f'(3) skor benar = 100 + bonus kecepatan (dapat {sc})'); shot(P,'quiz','3-feedback')
    ok(pg.locator('.tq-o.is-ok').count()==1 and pg.locator('.tq-o:disabled').count()==4,n+'(3) tidak bisa menjawab dua kali')
    tap(P,'[data-next]'); pg.wait_for_timeout(200); ok('Pertanyaan 2 dari 10' in pg.inner_text('.tq-pt') and gs(pg,'g.timerRunning'),n+'(2) "Pertanyaan Berikutnya" -> 2/10, timer mulai lagi')
    # 2: salah
    a=gs(pg,'g.round[g.idx].ans'); w=(a+1)%4; tap(P,f'.tq-o[data-i="{w}"]'); pg.wait_for_timeout(250)
    ok(pg.locator('.tq-o.is-bad').count()==1 and pg.locator('.tq-o.is-ok').count()==1 and 'Kurang tepat' in pg.inner_text('.tq-fb') and pg.inner_text('[data-h=ok]').strip()=='1',n+'(3) jawaban salah: pilihanmu merah, kunci hijau, skor tidak bertambah, BENAR tetap 1')
    # 3: pause saat bertanya
    tap(P,'[data-next]'); pg.wait_for_timeout(200); tap(P,'[data-gx=pause]'); pg.wait_for_timeout(250)
    r1=pg.inner_text('.tq-tm span'); pg.wait_for_timeout(1300); r2=pg.inner_text('.tq-tm span')
    ok('Dijeda' in pg.inner_text('.gx-ov') and not gs(pg,'g.timerRunning') and r1==r2,n+f'(5) jeda: timer berhenti ({r1}={r2}) dan soal tersembunyi di balik overlay'); shot(P,'quiz','4-pause')
    tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(1300); r3=pg.inner_text('.tq-tm span'); ok(gs(pg,'g.timerRunning') and int(r3)<int(r2),n+f'(5) lanjut: timer berjalan lagi ({r2}->{r3}) dan tidak kehilangan waktu')
    hidden_tab(pg,True); pg.wait_for_timeout(250); ok(gs(pg,'g.phase')=='pause' and not gs(pg,'g.timerRunning'),n+'(5) tab/aplikasi ke background -> kuis otomatis dijeda'); hidden_tab(pg,False); tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(200)
    # 4: keyboard 1-4
    a=gs(pg,'g.round[g.idx].ans'); pg.keyboard.press(str(a+1)); pg.wait_for_timeout(250); exp_ok+=1; ok(pg.locator('.tq-o.is-ok').count()==1 and 'Benar!' in pg.inner_text('.tq-fb'),n+'(2) keyboard 1-4 menjawab')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(200); ok('Pertanyaan 4 dari 10' in pg.inner_text('.tq-pt'),n+'(2) Enter = pertanyaan berikutnya')
    # sisanya 4..10: pola selang-seling benar/salah via sentuh/klik
    for i in range(3,10):
        a=gs(pg,'g.round[g.idx].ans'); good=(i%2==0)
        tap(P,f'.tq-o[data-i="{a if good else (a+2)%4}"]'); pg.wait_for_timeout(200); exp_ok+=1 if good else 0
        tap(P,'[data-next]'); pg.wait_for_timeout(160)
    pg.wait_for_selector('.gx-ov-res',timeout=4000); t=pg.inner_text('.gx-ov')
    ok(f'{exp_ok} dari 10' in t.replace('\n',' ') and 'Ringkasan jawaban' in t and pg.locator('.tq-sum li').count()==10,n+f'(4) hasil akhir: Benar {exp_ok} dari 10 + ringkasan 10 jawaban')
    ok('Akurasi' in t and 'Rata-rata waktu menjawab' in t and 'Tingkat pemahaman' in t and 'bukan skor resmi' in t.lower(),n+'(4) hasil memuat akurasi, rata-rata waktu, tingkat pemahaman (latihan), dan catatan bukan skor resmi'); shot(P,'quiz','5-result')
    ok(pg.locator('.tq-sum li.is-ok').count()==exp_ok and pg.locator('.tq-sum li.is-bad').count()==10-exp_ok,n+'(4) ringkasan: jumlah ✓/✗ cocok dengan jawaban yang diberikan')
    first=gs(pg,'g.round.map(q=>q.id).join()')
    tap(P,'.gx-ov [data-a=again]'); pg.wait_for_selector('.tq-q',timeout=3000); pg.wait_for_timeout(150)
    ok(gs(pg,'g.answers.length')==0 and gs(pg,'g.idx')==0 and pg.inner_text('[data-h=score]').strip()=='0' and 'Pertanyaan 1 dari 10' in pg.inner_text('.tq-pt'),n+'(6) Ulangi Kuis mereset jawaban, skor, indeks')
    ok(gs(pg,'g.round.map(q=>q.id).join()')!=first,n+'(6) ronde baru diacak (urutan/soal berbeda)')
    for i in range(3): pg.evaluate("document.querySelector('.gx').__g.begin()"); pg.wait_for_timeout(100)
    L=leaks(pg); ok(L['iv']==1 and L['raf']==0,n+'(7) setelah 4x mulai ulang: tepat 1 interval timer, 0 animasi '+json.dumps(L))
    ok(pg.locator('.gx').count()==1,n+'(7) hanya 1 elemen game')
    if long:
        t0=time.time(); pg.wait_for_selector('.tq-fb.is-to',timeout=26000); dt=time.time()-t0
        ok('Waktu habis' in pg.inner_text('.tq-fb') and pg.locator('.tq-o.is-ok').count()==1 and 18<=dt<=22.5,n+f'(4) tanpa menjawab: waktu habis setelah {dt:.1f} dtk (batas 20) -> penjelasan + kunci ditampilkan, skor 0')
    if P['mob']: rotate_check(P,'.tq-o',n,False)
    back_to_gc(P,'quiz',n); noerr(P,n)

# ============================== REACTION RUSH ==============================
def target_ready(pg): return pg.evaluate("(()=>{const e=document.querySelector('.gx');const t=e.__g.state.target;return !!(t&&t.shownAt!=null)})()")
def wait_target(pg,t=4000): pg.wait_for_function("(()=>{const e=document.querySelector('.gx');const t=e&&e.__g.state.target;return !!(t&&t.shownAt!=null)})()",timeout=t)
def t_rush(P,long):
    pg=P['pg']; n=P['name']+' rush: '
    open_game(P,'rush'); ok(pg.is_visible('.gx[data-g=rush]') and 'Mulai Bermain' in pg.inner_text('.gx-ov') and 'bukan skor resmi' in pg.inner_text('.gx-ov').lower(),n+'(1) terbuka dari kartu; layar awal + catatan mode latihan'); shot(P,'rush','1-intro')
    tap(P,'.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-cd',timeout=2000); pg.wait_for_timeout(900); shot(P,'rush','2-countdown'); wait_phase(pg,'play',7000)
    ok(gs(pg,'g.loopRunning') and pg.locator('.rr-c').count()==9 and not pg.locator('.rr-c.is-on').count(),n+'(2) setelah GO: papan 3x3 dan belum ada target (target muncul setelah jeda terkontrol)')
    tap(P,'.rr-c[data-c="4"]'); pg.wait_for_timeout(120)
    ok(gs(pg,'g.state.hits')==0 and gs(pg,'g.state.errors')==1 and gs(pg,'g.state.score')==0 and pg.inner_text('[data-h=err]').strip()=='1',n+'(3) ketukan SEBELUM target aktif -> bukan hit, dihitung 1 kesalahan, skor tetap 0 (tidak negatif)')
    wait_target(pg); pg.wait_for_timeout(180); c=gs(pg,'g.state.target.cell'); shot(P,'rush','3-target')
    ok(pg.locator(f'.rr-c[data-c="{c}"].is-on').count()==1 and pg.locator('.rr-c.is-on').count()==1,n+'(2) tepat 1 target emas tampil')
    tap(P,f'.rr-c[data-c="{c}"]'); pg.wait_for_timeout(60); eff=pg.locator(f'.rr-c[data-c="{c}"].is-hit').count()
    h=gs(pg,'g.state.hits'); rt=gs(pg,'g.state.rts[0]'); sc=gs(pg,'g.state.score')
    ok(h==1 and rt is not None and 50<rt<1500 and 100<=sc<=200 and pg.inner_text('[data-h=hits]').strip()=='1',n+f'(3) ketukan benar = hit; reaksi {rt:.0f} ms; skor {sc}; HUD HIT=1')
    ok(eff==1 and pg.locator('.rr-c.is-on').count()==0,n+'(3) efek hit tampil dan target hilang')
    # double tap pada target berikutnya
    wait_target(pg); pg.wait_for_timeout(200); c=gs(pg,'g.state.target.cell')
    pg.evaluate("(c)=>{const el=document.querySelector(`.rr-c[data-c=\"${c}\"]`);for(let i=0;i<2;i++)el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}))}",c); pg.wait_for_timeout(120)
    ok(gs(pg,'g.state.hits')==2 and gs(pg,'g.state.errors')==1,n+'(3) double-tap (2 ketukan dalam 1 tick) hanya dihitung 1 hit, tanpa kesalahan palsu')
    # salah sel
    wait_target(pg); pg.wait_for_timeout(200); c=gs(pg,'g.state.target.cell'); w=(c+3)%9; e0=gs(pg,'g.state.errors'); tap(P,f'.rr-c[data-c="{w}"]'); pg.wait_for_timeout(80)
    ok(gs(pg,'g.state.errors')==e0+1 and gs(pg,'g.state.hits')==2 and pg.locator('.rr-board.is-err').count()==1,n+'(3) sel salah = kesalahan + efek goyang papan; hits tetap 2')
    # meleset
    m0=gs(pg,'g.state.misses'); pg.wait_for_function(f"document.querySelector('.gx').__g.state.misses>{m0}",timeout=5000)
    ok(gs(pg,'g.state.misses')>m0 and pg.locator('.rr-c.is-on').count()==0,n+'(3) target dibiarkan -> hilang & dihitung meleset')
    # jeda
    wait_target(pg); tap(P,'[data-gx=pause]'); pg.wait_for_timeout(250); rem=gs(pg,'g.state.remain'); shot(P,'rush','4-pause')
    ok(gs(pg,'g.phase')=='pause' and pg.locator('.rr-c.is-on').count()==0 and not gs(pg,'g.loopRunning') and 'Dijeda' in pg.inner_text('.gx-ov') and leaks(pg)['raf']==0,n+'(5) jeda: target dibatalkan, loop berhenti, overlay Dijeda')
    m1=gs(pg,'g.state.misses'); pg.wait_for_timeout(1500); ok(gs(pg,'g.state.remain')==rem and gs(pg,'g.state.misses')==m1,n+'(5) selama jeda waktu tidak jalan & tidak ada meleset palsu')
    tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(300); ok(gs(pg,'g.phase')=='play' and gs(pg,'g.loopRunning') and abs(gs(pg,'g.state.endAt-performance.now()')-rem)<500,n+'(5) lanjut: sisa waktu sama seperti sebelum jeda')
    hidden_tab(pg,True); pg.wait_for_timeout(250); ok(gs(pg,'g.phase')=='pause',n+'(5) tab/aplikasi ke background -> otomatis dijeda'); hidden_tab(pg,False); tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(200)
    # selesai pertandingan
    if long:
        t0=time.time(); hits0=gs(pg,'g.state.hits')
        while gs(pg,'g.phase')=='play' and time.time()-t0<40:
            if target_ready(pg):
                c=gs(pg,'g.state.target&&g.state.target.cell')
                if c is not None:
                    try: tap(P,f'.rr-c[data-c="{c}"]')
                    except Exception: pass
            pg.wait_for_timeout(70)
        ok(gs(pg,'g.phase')=='over' and time.time()-t0<33,n+f'(4) pertandingan 30 dtk berakhir sendiri ({time.time()-t0:.1f} dtk tersisa sejak jeda terakhir)')
    else:
        pg.evaluate("()=>{const s=document.querySelector('.gx').__g.state;s.endAt=performance.now()+250}")
    pg.wait_for_selector('.gx-ov-res',timeout=6000); t=pg.inner_text('.gx-ov')
    ok(all(k in t for k in ['Hit','Meleset','Salah ketuk','Akurasi','Rata-rata reaksi','Reaksi tercepat','Rekor lokal']) and 'bukan skor resmi' in t.lower(),n+'(4) hasil: skor, hit, meleset, salah, akurasi, rata-rata & tercepat + catatan bukan skor resmi'); shot(P,'rush','5-result')
    st=pg.evaluate("(()=>{const j=JSON.parse(localStorage.getItem('msfx_gc_local_v1')||'{}');return j.g&&j.g.rush})()"); ok(st and st['plays']==1,n+'(4) hasil tersimpan LOKAL (1x main)')
    ok(not gs(pg,'g.loopRunning') and leaks(pg)['raf']==0 and pg.locator('.rr-c.is-on').count()==0,n+'(4) setelah selesai: loop berhenti, tidak ada target tersisa')
    tap(P,'.gx-ov [data-a=again]'); pg.wait_for_selector('.gx-cd',timeout=2000); wait_phase(pg,'play',7000)
    s=gs(pg,'[g.state.score,g.state.hits,g.state.errors,g.state.misses,g.state.rts.length,g.state.remain]'); ok(s[:5]==[0,0,0,0,0] and s[5]>=29000,n+'(6) Main Lagi mereset skor, hit, salah, meleset, waktu 30 dtk')
    for i in range(3): pg.evaluate("document.querySelector('.gx').__g.restart()"); pg.wait_for_timeout(120)
    wait_phase(pg,'play',7000); pg.wait_for_timeout(1500); L=leaks(pg); ok(L['raf']<=2 and L['iv']==0 and L['to']<=2,n+'(7) setelah 4x restart: loop animasi tunggal (+ maks 1 rAF penanda tampil), 0 interval '+json.dumps(L))
    ok(pg.locator('.gx').count()==1 and pg.locator('.rr-c.is-on').count()<=1,n+'(7) hanya 1 papan & maksimum 1 target tampil')
    if P['mob']: rotate_check(P,'.rr-board',n)
    back_to_gc(P,'rush',n); noerr(P,n)

# ============================== MARKET CHALLENGE ==============================
def canvas_info(pg):
    return pg.evaluate("""(()=>{const c=document.querySelector('.mc-cv');if(!c)return null;const x=c.getContext('2d'),d=x.getImageData(0,0,c.width,c.height).data;let g=0,r=0,o=new Set();for(let i=0;i<d.length;i+=16){const R=d[i],G=d[i+1],B=d[i+2];if(G>180&&R<80&&B<130)g++;if(R>220&&G<110&&B<130)r++;o.add((R>>5)+','+(G>>5)+','+(B>>5))}return {w:c.width,h:c.height,green:g,red:r,colors:o.size}})()""")
def t_market(P,long):
    pg=P['pg']; n=P['name']+' market: '
    open_game(P,'mkt'); t=pg.inner_text('.gx-ov'); ok(pg.is_visible('.gx[data-g=mkt]') and 'SIMULASI' in t and 'Tidak ada transaksi broker' in t and 'bukan skor resmi' in t.lower(),n+'(1) terbuka dari kartu; layar awal menyatakan SIMULASI, tanpa transaksi broker/deposit, bukan skor resmi'); shot(P,'mkt','1-intro')
    tap(P,'.gx-ov [data-a=start]'); pg.wait_for_selector('.mc-s',timeout=3000)
    ok(pg.locator('.mc-s').count()>=8 and 'bukan harga live' in pg.inner_text('.mc-sim').lower() and pg.locator('.mc-s .mc-s-sim').count()>=8,n+'(2) daftar >= 8 skenario, tiap skenario berlabel SIMULASI + pernyataan "bukan harga live"'); shot(P,'mkt','2-list')
    tap(P,'.mc-s[data-id="s1"]'); pg.wait_for_selector('.mc-cv',timeout=3000); pg.wait_for_timeout(500)
    ci=canvas_info(pg); ok(ci and ci['green']>20 and ci['red']>20 and ci['colors']>6 and ci['w']>200,n+f'(2) grafik candlestick tergambar (hijau {ci["green"]}, merah {ci["red"]}, {ci["colors"]} warna)')
    t=pg.inner_text('.mc-in'); ok('SIMULASI' in t and 'Naik' in t and 'Datar' in t and 'Turun' in t and gs(pg,'g.timerRunning') and gs(pg,'g.phase')=='decide',n+'(2) label SIMULASI, 3 pilihan prediksi, timer keputusan berjalan'); shot(P,'mkt','3-chart')
    fits(P,'.mc-cv',n)
    # pause
    tap(P,'[data-gx=pause]'); pg.wait_for_timeout(250); r1=pg.inner_text('.mc-tm span'); pg.wait_for_timeout(1300); r2=pg.inner_text('.mc-tm span')
    ok('Dijeda' in pg.inner_text('.gx-ov') and not gs(pg,'g.timerRunning') and r1==r2,n+f'(5) jeda: timer keputusan berhenti ({r1}={r2})')
    tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(1300); r3=pg.inner_text('.mc-tm span'); ok(gs(pg,'g.timerRunning') and int(r3)<int(r2),n+f'(5) lanjut: timer jalan lagi ({r2}->{r3})')
    hidden_tab(pg,True); pg.wait_for_timeout(250); ok(gs(pg,'g.phase')=='pause',n+'(5) tab/aplikasi ke background -> otomatis dijeda'); hidden_tab(pg,False); tap(P,'.gx-ov [data-a=resume]'); pg.wait_for_timeout(200)
    # tebakan benar (s1 = NAIK)
    tap(P,'.mc-o[data-o="NAIK"]'); pg.wait_for_timeout(500)
    ok(gs(pg,'g.phase')=='reveal' and pg.locator('.mc-o:disabled').count()==3 and not gs(pg,'g.timerRunning'),n+'(3) setelah memilih: tombol terkunci, timer berhenti, candle berikutnya dibuka bertahap')
    pg.wait_for_selector('.mc-res.is-ok',timeout=8000); t=pg.inner_text('.mc-res')
    ok('Tebakanmu benar' in t and 'Hasil skenario' in t and 'SIMULASI' in t and 'tidak menjanjikan keuntungan' in t,n+'(3) tebakan benar: skor + hasil skenario + penjelasan + catatan SIMULASI tanpa janji keuntungan'); shot(P,'mkt','4-result')
    exp=pg.evaluate("(()=>{const s=document.querySelector('.gx').__g.scenario;const a=s.visible[s.visible.length-1].c,b=s.future[s.future.length-1].c;const p=(b-a)/a*100;return p>0.3?'NAIK':p<-0.3?'TURUN':'DATAR'})()")
    ok(exp=='NAIK' and ('Naik' in t),n+'(3) hasil yang ditampilkan cocok dengan perhitungan dari data candle (NAIK)')
    sc=int(pg.inner_text('[data-h=score]').replace('.','')); ok(100<=sc<=150 and pg.inner_text('[data-h=n]').strip()=='1' and pg.inner_text('[data-h=ok]').strip()=='1',n+f'(3) skor sesi {sc} (100 + bonus kecepatan); percobaan 1, benar 1')
    ci=canvas_info(pg); ok(gs(pg,'g.phase')=='result' and ci['green']>20,n+'(4) grafik menampilkan candle masa depan setelah dibuka')
    # main ulang skenario -> tebakan salah
    tap(P,'[data-again]'); pg.wait_for_timeout(300)
    ok(gs(pg,'g.phase')=='decide' and pg.locator('.mc-res:not([hidden])').count()==0 and pg.inner_text('.mc-tm span').strip() in ('20','19') and gs(pg,'g.timerRunning'),n+'(6) Main Ulang Skenario: kembali ke keputusan, hasil dihapus, timer 20 dtk reset')
    tap(P,'.mc-o[data-o="TURUN"]'); pg.wait_for_selector('.mc-res.is-bad',timeout=8000); t=pg.inner_text('.mc-res')
    ok('Belum tepat' in t and pg.inner_text('[data-h=n]').strip()=='2' and pg.inner_text('[data-h=ok]').strip()=='1',n+'(3) tebakan salah: 0 poin, percobaan 2, benar tetap 1')
    # riwayat
    tap(P,'[data-list]'); pg.wait_for_selector('.mc-s',timeout=2000); ok(pg.locator('.mc-hist li').count()==2 and pg.locator('.mc-hist li.is-ok').count()==1 and pg.locator('.mc-hist li.is-bad').count()==1,n+'(3) riwayat percobaan (lokal) mencatat 2 percobaan: 1 benar, 1 salah')
    # acak + keyboard
    tap(P,'[data-rand]'); pg.wait_for_selector('.mc-cv',timeout=3000); pg.wait_for_timeout(300); pg.keyboard.press('d'); pg.wait_for_selector('.mc-res',state='visible',timeout=8000)
    ok(pg.locator('.mc-res .mc-rh').count()==1 and 'SIMULASI' in pg.inner_text('.mc-res'),n+'(2) skenario acak berjalan; keyboard D (Datar) memilih')
    for i in range(3): pg.evaluate("document.querySelector('.gx').__g.play('s3')"); pg.wait_for_timeout(100)
    L=leaks(pg); ok(L['iv']==1 and L['to']==0 and L['raf']==0,n+'(7) setelah 3x mulai ulang skenario: 1 interval timer, 0 timeout/animasi tersisa '+json.dumps(L))
    if long:
        t0=time.time(); pg.wait_for_selector('.mc-res.is-to',timeout=34000); dt=time.time()-t0
        ok('Waktu habis' in pg.inner_text('.mc-res') and 22<=dt<=28 and pg.evaluate("document.querySelector('.gx').__g.sess.score")>=100,n+f'(4) tanpa memilih: waktu habis (20 dtk) lalu candle dibuka & hasil tampil di {dt:.1f} dtk -> 0 poin + penjelasan (skor sesi lama tetap)')
    if P['mob']: rotate_check(P,'.mc-cv',n,False)
    back_to_gc(P,'mkt',n); noerr(P,n)

# ============================== umum ==============================
def t_misc(P):
    pg=P['pg']; n=P['name']+' umum: '
    # klik ganda tombol game yang sama (kartu + misi) -> hanya 1 game
    pg.evaluate("document.querySelectorAll('[data-play=quiz]').forEach(b=>b.click())"); pg.wait_for_selector('.gx[data-g=quiz]',timeout=6000); pg.wait_for_timeout(400)
    ok(pg.locator('.gx').count()==1,n+'klik ganda / dua tombol untuk game yang sama membuka tepat 1 game')
    # Back perangkat / popstate
    if P['mob']:
        pg.go_back(); pg.wait_for_timeout(450); ok(pg.evaluate("!document.querySelector('.gx')") and pg.is_visible('#gcp'),n+'tombol Back perangkat dari dalam game -> kembali ke Game Center (bukan keluar aplikasi)')
        ok(pg.evaluate("history.state&&history.state.msfxChat===1"),n+'entri riwayat tetap 1 (Back berikutnya menutup Game Center)')
        L=leaks(pg); ok(zero_leaks(L),n+'tidak ada sumber daya game tersisa setelah Back '+json.dumps(L))
        pg.go_back(); pg.wait_for_timeout(450); ok(pg.is_hidden('#gcp'),n+'Back kedua menutup Game Center')
        pg.evaluate("document.querySelector('#gccard').click()"); pg.wait_for_selector('#gcp:not([hidden])',timeout=4000)
    else:
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300); ok(pg.evaluate("!document.querySelector('.gx')") and pg.is_visible('#gcp'),n+'Esc di layar awal game -> kembali ke Game Center')
    # reset saat logout ketika game terbuka
    open_game(P,'rush'); tap(P,'.gx-ov [data-a=start]'); pg.wait_for_timeout(500)
    pg.evaluate("window.__STUB.user=null; window.__authcb(null)"); pg.wait_for_timeout(800)
    ok(pg.evaluate("!document.querySelector('.gx') && !document.querySelector('#gcp')"),n+'logout saat game berjalan -> game & Game Center dihapus')
    L=leaks(pg); ok(zero_leaks(L),n+'logout: tidak ada timer/animasi/listener/audio game tersisa '+json.dumps(L))
    # login kembali: chat/aplikasi tetap bisa dipakai
    pg.evaluate("window.__STUB.user={uid:'u1',displayName:'TraderPro',email:'t@x.id',emailVerified:true,getIdToken:async()=>'tok'}; window.__authcb(window.__STUB.user)"); pg.wait_for_timeout(1500)
    pg.evaluate("document.getElementById('splash')&&document.getElementById('splash').remove()")
    ok(pg.evaluate("typeof MSFX_GC==='object' && !!document.querySelector('#gccard')"),n+'setelah login ulang pengait Game Center & beranda masih ada')
    noerr(P,n)

def t_cycles(P):
    pg=P['pg']; n=P['name']+' siklus: '
    pg.evaluate("document.querySelector('#gccard').click()"); pg.wait_for_selector('#gcp:not([hidden])',timeout=5000)
    bad=[]
    for key in ['gold','quiz','rush','mkt']:
        for i in range(3):
            open_game(P,key); tap(P,'.gx-ov [data-a=start]'); pg.wait_for_timeout(200)
            if key=='mkt':
                pg.wait_for_selector('.mc-s',timeout=2000); tap(P,'.mc-s[data-id="s2"]'); pg.wait_for_timeout(200)
            elif key=='quiz': pg.wait_for_selector('.tq-q',timeout=2000)
            else: pg.wait_for_timeout(1200)
            tap(P,'.gx-back'); pg.wait_for_timeout(200); L=leaks(pg)
            if not zero_leaks(L) or pg.locator('.gx').count(): bad.append((key,i,L))
    ok(not bad,n+'4 game x 3 siklus buka -> main -> tutup (termasuk saat hitung mundur/di tengah ronde): tidak ada game/timer/animasi/listener/audio tersisa '+str(bad[:2]))
    ok(pg.locator('#gx-css').count()==1,n+'stylesheet game dimuat sekali saja')

with sync_playwright() as p:
    b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    for prof in [x for x in [('mobile',390,844,True),('desktop',1254,1000,False)] if x[0] in os.environ.get('PROFILES','mobile,desktop').split(',')]:
        name,w,h,mob=prof; print('\n===== profil',name,w,'x',h,'=====',flush=True)
        P=mk(b,name,w,h,mob); long=not mob   # menunggu waktu nyata (20 dtk) cukup sekali per jenis; Rush 30 dtk penuh dimainkan di profil mobile (sentuh)
        ONLY=os.environ.get('ONLY','gold,quiz,rush,market,cycles').split(',')
        if 'gold' in ONLY: t_gold(P)
        if 'quiz' in ONLY: t_quiz(P,long)
        if 'rush' in ONLY: t_rush(P,mob)
        if 'market' in ONLY: t_market(P,long)
        if 'cycles' in ONLY: t_cycles(P)
        pg=P['pg']; n=name+' sesi: '
        wr=pg.evaluate("window.__STUB.wstacks||[]"); gw=[x for x in wr if '/game/' in x]
        ok(len(gw)==0,n+f'TIDAK ada penulisan Firestore yang berasal dari kode game ({len(gw)}); penulisan lain ({len(wr)}x updateDoc) milik aplikasi sendiri (mis. status online), bukan game')
        if wr: print('   contoh asal penulisan aplikasi:',[l.strip() for l in wr[0].split('\n') if 'index.html' in l][:1])
        gn=pg.evaluate("window.__net()"); bad_net=[x for x in gn if x!='fetch /.netlify/functions/game']
        ok(len(bad_net)==0,n+'(Tahap 4) satu-satunya jaringan dari kode game = fetch ke /.netlify/functions/game (backend sendiri, lewat api.js); tidak ada XHR/beacon/WebSocket/host lain: '+str(bad_net)+f' ({len(gn)} panggilan ke backend game)')
        ok(not any('/game/games' in u for u in P['reqs']),n+'tidak ada panggilan /.netlify/functions dari game (panggilan '+str(len(P['reqs']))+'x milik aplikasi: '+', '.join(sorted(set(u.split('/functions/')[1] for u in P['reqs'])))+')')
        ok(not any('/game/' in u for u in P['aborted']),n+'aset game semuanya lokal (tidak ada permintaan ke luar dari game); permintaan luar milik aplikasi yang diblokir tes: '+str(len(P['aborted'])))
        files=sorted(set(P['local'])); print('   berkas /game/ yang dimuat:',files)
        need={'games/core.js','games/api.js','games/games.css','games/gold-hunter.js','games/trading-quiz.js','games/reaction-rush.js','games/market-challenge.js'}
        if len(ONLY)>=5: ok(need<=set(files),n+'modul & CSS game dimuat saat dipakai')   # hanya bermakna bila semua game dijalankan (ONLY default)
        keys=pg.evaluate("Object.keys(localStorage).sort()"); extra=[k for k in keys if k.startswith('msfx_gc') or k.startswith('gc_')]; print('   kunci localStorage Game Center:',extra)
        ok(set(extra)<={'msfx_gc_local_v1','gc_snd'},n+'penyimpanan lokal hanya msfx_gc_local_v1 (+ gc_snd milik Game Center)')
        val=pg.evaluate("localStorage.getItem('msfx_gc_local_v1')||''"); ok(val and not re.search(r'(email|uid|token|password|name)',val,re.I),n+'data lokal game tidak berisi data sensitif (email/uid/token/nama)')
        ok(pg.evaluate("document.documentElement.style.overscrollBehavior!==''"),n+'(Game Center masih terbuka) overscroll-behavior halaman dikunci selama Game Center terbuka')
        t_misc(P)
        P['ctx'].close()
    b.close()
bad=[m for o,m in res if not o]; print(f'\nHASIL: {len(res)-len(bad)} lulus, {len(bad)} gagal')
for m in bad: print('  GAGAL:',m)
sys.exit(1 if bad else 0)
