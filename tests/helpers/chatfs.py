# Perkakas uji browser untuk CHAT MSFX (v48). index.html ASLI dimuat di Chromium; Firestore = TIRUAN di memori (chat-fs-fake.js), modul Firebase lain = stub (fbstub.py),
# endpoint /.netlify/functions/* = dicatat & dijawab tiruan oleh rute Playwright. BUKAN Firestore/Security Rules/FCM/Netlify sungguhan, BUKAN iPhone/WebView sungguhan.
# Semua data = FIXTURE UJI. Penolakan izin hanya DISIMULASIKAN lewat hook window.__FS.deny (bukan bukti perilaku Rules).
import json, os, sys, threading, http.server, socketserver, functools, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fbstub
ROOT = os.path.dirname(os.path.dirname(HERE))
SHOT_DIR = os.path.join(ROOT, 'tests', 'chat', 'shots'); os.makedirs(SHOT_DIR, exist_ok=True)
SHOTS = os.environ.get('SHOTS') == '1'
FAKE_FS = open(os.path.join(HERE, 'chat-fs-fake.js'), encoding='utf-8').read()
CHROME_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required']
NOW = int(time.time() * 1000)
MIN = 60000

class _Q(socketserver.ThreadingTCPServer): allow_reuse_address = True; daemon_threads = True
class _H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

import datetime as _dt
def _mid(): return int(_dt.datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp() * 1000)
def tms(ago_min):
    """Waktu 'hari ini' (zona waktu lokal): NOW - ago_min, tetapi tidak pernah sebelum 00:01 hari ini (aman dijalankan dekat tengah malam)."""
    return max(NOW - int(ago_min * MIN), _mid() + 60000)
def at(days_ago, hh=12, mm=0):
    """Jam dinding lokal hh:mm pada hari (hari ini - days_ago)."""
    d = _dt.datetime.now().replace(hour=hh, minute=mm, second=0, microsecond=0) - _dt.timedelta(days=days_ago); return int(d.timestamp() * 1000)
def ts(ms): return {'__ts': int(ms)}
def prof(name, role='MEMBER', status='active', photo='', **kw): return dict({'name': name, 'role': role, 'status': status, 'photo': photo, 'joinedAt': ts(NOW - 40 * 86400000), 'lastSeen': ts(NOW - 2 * MIN)}, **kw)
def msg(uid, name, body, ago_min, **kw):
    """ago_min: menit yang lalu (bila hasilnya jatuh sebelum hari ini, dipakai tms()); gunakan msg_at(...) untuk waktu absolut."""
    d = {'uid': uid, 'name': name, 'body': body, 'likes': [], 'likeCount': 0, 'createdAt': ts(tms(ago_min))}; d.update(kw); return d
def msg_at(uid, name, body, ms, **kw):
    d = {'uid': uid, 'name': name, 'body': body, 'likes': [], 'likeCount': 0, 'createdAt': ts(ms)}; d.update(kw); return d

def tiny_jpeg(w=320, h=200, color=(212, 175, 55)):
    """JPEG data: URI kecil (dibuat dengan Chromium-agnostik: PNG tak dipakai di room karena Rules meminta JPEG, jadi hasilkan JPEG sederhana lewat Pillow bila ada)."""
    import base64, io
    try:
        from PIL import Image
        im = Image.new('RGB', (w, h), color); buf = io.BytesIO(); im.save(buf, 'JPEG', quality=70)
        return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='

class Env:
    def __init__(s):
        s.results = []
        s.srv = _Q(('127.0.0.1', 0), functools.partial(_H, directory=ROOT)); s.port = s.srv.server_address[1]; s.BASE = f'http://127.0.0.1:{s.port}'
        threading.Thread(target=s.srv.serve_forever, daemon=True).start()
        s.NAMES = fbstub.names_of(open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read())
    def stop(s):
        try: s.srv.shutdown(); s.srv.server_close()
        except Exception: pass
    def ok(s, c, m): s.results.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m, flush=True)
    def summary(s):
        f = [m for c, m in s.results if not c]
        print(f'\n{len(s.results) - len(f)} lulus, {len(f)} gagal dari {len(s.results)}')
        for m in f: print('GAGAL: ' + m)
        return len(f)

class CP:
    """Satu halaman chat (login sebagai uid). pushes = POST ke /.netlify/functions/push (badan JSON + header Authorization)."""
    def __init__(s, env, b, uid, role='MEMBER', name='Uji Member', w=390, h=844, ctx=None, seed=None, room=None, query='', theme=None, push_status=200, perms=None, login=True):
        s.env, s.uid, s.role, s.name = env, uid, role, name
        s.errs, s.cons, s.pushes, s.reqs = [], [], [], []
        s.push_status = push_status
        if ctx: w = ctx['viewport']['width']
        s.w = w; mob = w < 760
        kw = dict(ctx) if ctx else dict(viewport={'width': w, 'height': h}, is_mobile=mob, has_touch=mob, device_scale_factor=2 if (mob and SHOTS) else 1)
        if perms is not False: kw['permissions'] = perms or ['microphone', 'camera']
        s.ctx = b.new_context(**kw); s.pg = pg = s.ctx.new_page()
        pg.on('pageerror', lambda e: s.errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and s.cons.append(m.text))
        def route(r):
            u = r.request.url; s.reqs.append(u)
            if 'gstatic.com/firebasejs' in u:
                f = u.split('/')[-1]
                return r.fulfill(status=200, content_type='application/javascript', body=FAKE_FS if f == 'firebase-firestore.js' else fbstub.module(env.NAMES, f))
            if u.startswith(env.BASE):
                if '/.netlify/functions/push' in u:
                    try: bd = json.loads(r.request.post_data or '{}')
                    except Exception: bd = {}
                    s.pushes.append({'body': bd, 'auth': r.request.headers.get('authorization', '')})
                    return r.fulfill(status=s.push_status, content_type='application/json', body=json.dumps({'ok': True, 'sent': 1}))
                if '/.netlify/' in u: return r.fulfill(status=200, content_type='application/json', body='{}')
                return r.continue_()
            return r.abort()
        pg.route('**/*', route)
        seed = dict(seed or {}); seed.setdefault('profiles/' + uid, prof(name, role))
        init = ("try{sessionStorage.setItem('msfx_splash','1')}catch(e){};window.__SEED=%s;window.__STUB={writes:[],role:%s,name:%s,user:{uid:%s,displayName:%s,email:'t@x.id',emailVerified:true,getIdToken:async()=>'TOKEN-'+%s}};"
                % (json.dumps(seed), json.dumps(role), json.dumps(name), json.dumps(uid), json.dumps(name), json.dumps(uid)))
        if theme: init += "try{localStorage.setItem('msfx_theme_%s','%s');localStorage.setItem('msfx_theme_last','%s')}catch(e){};" % (uid, theme, theme)
        pg.add_init_script(init)
        if login:
            pg.goto(env.BASE + '/index.html' + query); pg.wait_for_selector('#v-app.on, #v-app:not([hidden])', timeout=12000); pg.wait_for_timeout(700)
    def room(s, r='general', wait=700):
        if not s.pg.is_visible(f'#tabs button.rm[data-r={r}]'):
            # Sejak pembersihan header Phase 2, perpindahan Pribadi/Room di ponsel
            # dilakukan lewat bottom nav; toggle di .tph hanya tersisa pada layar
            # >=760px karena di sana tidak ada bottom nav yang menduplikasinya.
            # Helper ini mengikuti jalur yang BENAR-BENAR dipakai pengguna di tiap
            # ukuran layar, bukan jalur yang kebetulan masih ada di DOM.
            if s.pg.is_visible('#bnav [data-nseg=room]'):
                s.pg.click('#bnav [data-nseg=room]')
            else:
                s.pg.click('.tph .seg [data-seg=room]')
            s.pg.wait_for_timeout(250)
        s.pg.click(f'#tabs button.rm[data-r={r}]'); s.pg.wait_for_selector('#v-app.inchat', timeout=6000); s.pg.wait_for_timeout(wait); return s
    # --- bantuan ---
    def fs(s, expr, arg=None): return s.pg.evaluate("(a)=>{const F=window.__FS;" + expr + "}", arg)
    def doc(s, path): return s.pg.evaluate("p=>{const d=window.__FS.d.get(p);return d===undefined?null:JSON.parse(JSON.stringify(d,(k,v)=>v&&v.m!==undefined&&v.toMillis?{__ts:v.m}:v))}", path)
    def room_docs(s, room='general'): return s.pg.evaluate("r=>[...window.__FS.d.entries()].filter(([k])=>k.startsWith('rooms/'+r+'/messages/')).map(([k,v])=>({id:k.split('/').pop(),...JSON.parse(JSON.stringify(v,(kk,vv)=>vv&&vv.m!==undefined&&vv.toMillis?{__ts:vv.m}:vv))}))", room)
    def writes(s): return s.pg.evaluate("window.__FS.writes.map(w=>({op:w.op,path:w.path,data:w.data}))")
    def deny(s, js): s.pg.evaluate("f=>{window.__FS.deny=new Function('i',f)}", js)   # js: corps de fonction yang menerima i={op,path,data,prev}; return true -> permission-denied
    def shot(s, name):
        if SHOTS: s.pg.screenshot(path=os.path.join(SHOT_DIR, name + '.png'))
    def clean(s, tag):
        s.env.ok(not s.errs, f'{tag}: tidak ada pageerror {s.errs[:2]}'); s.env.ok(not s.cons, f'{tag}: tidak ada console.error {s.cons[:2]}')
    def close(s): s.ctx.close()

# ---- dunia uji bersama (FIXTURE) ----
UID = dict(me='uMe0000000000000000001', adm='uAdm000000000000000002', mod='uMod000000000000000004', ad2='uAd2000000000000000005', rin='uRin000000000000000006', rn2='uRn2000000000000000007', off='uOff000000000000000008')
NAMES = dict(me='Uji Member', adm='Aldo Founder', mod='Budi Moderator', ad2='Citra Admin', rin='Rina Trader', rn2='Rina Trader', off='Doni Nonaktif')
# v49: 'me' kini VIP, bukan MEMBER. Alasannya bukan kosmetik: room 'general'
# (di UI: "Diskusi Eksklusif") dikunci VIP ke atas, sedangkan seluruh suite
# chat memakai room itu sebagai panggung ujinya. Pengguna uji harus menjadi
# peserta SAH room tersebut, kalau tidak yang teruji hanyalah gerbang akses —
# bukan tata letak bubble, mention, dan media yang memang jadi sasarannya.
# Gerbang aksesnya sendiri diuji terpisah di tests/room-access.test.py.
ROLES = dict(me='VIP', adm='FOUNDER', mod='MODERATOR', ad2='ADMIN', rin='MEMBER', rn2='MEMBER', off='MEMBER')
def people():
    d = {}
    for k in UID:
        d['profiles/' + UID[k]] = prof(NAMES[k], ROLES[k], status='suspended' if k == 'off' else 'active', nameLower=NAMES[k].lower(), bio='bio-' + k, **({'username': 'rina'} if k == 'rin' else {'username': 'rina2'} if k == 'rn2' else {}))
    return d
VOICE = 'data:audio/webm;base64,GkXfowEAAAAAAAAfQoaBAUL3gQFC8oEEQvOBCEKChHdlYm1Ch4EEQoWBAhhTgGcBAAAAAAAB'
def world(extra=None):
    """Isi room general: kemarin (disematkan), hari ini (teks/foto/voice/balasan/mention/legacy). Mengembalikan seed siap pakai."""
    s = people(); M = 'rooms/general/messages/'
    s[M + 'm00'] = msg_at(UID['adm'], NAMES['adm'], 'Aturan room: fokus analisis, tanpa sinyal berbayar. Hati-hati scam.', at(3, 9, 5), pinned=True)
    s[M + 'm01'] = msg_at(UID['rin'], NAMES['rin'], 'Selamat pagi, XAUUSD masih range?', at(1, 10, 0))
    s[M + 'm02'] = msg_at(UID['mod'], NAMES['mod'], 'Reminder NFP malam ini.', at(1, 20, 30))
    s[M + 'm03'] = msg(UID['rin'], NAMES['rin'], 'Setuju.', 90); s[M + 'm04'] = msg(UID['rin'], NAMES['rin'], 'Saya tunggu breakout dulu.', 89)
    s[M + 'm05'] = msg(UID['me'], NAMES['me'], 'Pesan saya sendiri yang cukup panjang supaya membungkus lebih dari satu baris di layar ponsel kecil dan kita bisa memeriksa tata letaknya.', 80)
    s[M + 'm06'] = msg(UID['adm'], NAMES['adm'], 'Cek chart ini', 70, img=tiny_jpeg(480, 300))
    s[M + 'm07'] = msg(UID['mod'], NAMES['mod'], '', 60, voice=VOICE, dur=12)
    s[M + 'm08'] = msg(UID['me'], NAMES['me'], 'Terima kasih pak', 50, replyTo='m06', replyName=NAMES['adm'])
    s[M + 'm09'] = msg(UID['rin'], NAMES['rin'], 'Teks_tanpa_spasi_' + 'x' * 120, 40)
    s[M + 'm10'] = msg(UID['adm'], NAMES['adm'], 'Halo @Uji Member cek DM', 30, mentions=[UID['me']], mnames=[NAMES['me']])
    s[M + 'm11'] = msg(UID['mod'], NAMES['mod'], 'Lama: @rina tolong cek (gaya lama tanpa UID)', 25)
    s[M + 'm12'] = msg(UID['rin'], NAMES['rin'], 'Tes @Doni Nonaktif dan UID rusak @Hantu', 20, mentions=[UID['off'], 'bukan-uid!'], mnames=[NAMES['off'], 'Hantu'])
    if extra: s.update(extra)
    return s
