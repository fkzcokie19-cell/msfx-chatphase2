# Tes E2E BROWSER dasbor Game Center RESMI (Tahap 5). Jalankan dari root project: python3 tests/gc-dashboard.test.py   (butuh node, playwright + chromium)
# Dasbor ASLI (game/gc.js) di Chromium -> fetch ke server uji (tests/helpers/gc-e2e-server.js) -> handler backend ASLI (netlify/functions/_impl/game.js) di atas Firestore & identitas TIRUAN.
# Data member lain / riwayat disiapkan lewat /__play (handler asli + jam virtual), BUKAN data karangan di sisi klien.
# BUKAN Netlify, BUKAN Firestore sungguhan, BUKAN Security Rules, BUKAN iPhone/WebView sungguhan. Skenario Gold/Rush berjalan dalam waktu nyata (±60-90 dtk per ronde).
# Catatan: jam server uji = jam nyata + geseran maju; tes ini mengandaikan tidak dijalankan tepat saat pergantian hari WIB (00:00).
# ONLY=fresh,data,claim,loss,tabs,void,games,fail,user,lb,mobile,long   (default: semua; "long" = Gold/Rush sungguhan)
import json, os, re, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', 'gc', 'shots'); os.makedirs(SHOTS, exist_ok=True)
ONLY = set((os.environ.get('ONLY') or 'fresh,data,claim,loss,tabs,void,games,fail,user,lb,mobile,long').split(','))
res = []
def ok(c, m): res.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m, flush=True)

srv = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'helpers', 'gc-e2e-server.js'), '0'], stdout=subprocess.PIPE, text=True, cwd=ROOT)
port = int(srv.stdout.readline().split()[1]); BASE = f'http://127.0.0.1:{port}'
def post(path, **kw): return json.loads(urllib.request.urlopen(urllib.request.Request(BASE + path, data=json.dumps(kw).encode(), headers={'Content-Type': 'application/json'}, method='POST')).read() or b'{}')
def ctl(**kw): post('/__ctl', **kw)
def play(user, name, plays): return post('/__play', user=user, name=name, plays=plays)
def void(sid): return post('/__void', sid=sid)
def state(uid): return json.loads(urllib.request.urlopen(BASE + '/__state?uid=' + uid).read())
def raw(path): return json.loads(urllib.request.urlopen(BASE + '/__raw?path=' + path).read())
def calls(st, act): return [e for e in st['log'] if e['action'] == act]
def xp_in(t):
    m = re.search(r'\+(\d[\d.]*) xp', t, re.I); return int(m.group(1).replace('.', '')) if m else 0
ALLOWED_REQ = {'progress': {'action'}, 'results': {'action'}, 'board': {'action', 'board', 'period'}, 'claim': {'action', 'kind', 'id'}, 'session': {'action', 'game'}, 'submit': {'action', 'token', 'result'}}
MIS = {'d_gold': 20, 'd_quiz': 30, 'd_rush': 25, 'd_mkt': 15}

class D:
    """Satu halaman dasbor. Merekam semua permintaan/respons ke backend game."""
    def __init__(s, b, uid, name=None, mob=False, plan=None, tokenMode='ok', off=False, w=None, h=None, open_=True, settle=True, ctx=None, reset=True):
        s.uid, s.mob, s.reqs, s.resps, s.errs, s.cons, s.direct = uid, mob, [], [], [], [], []
        if reset: ctl(reset=True, user=uid, plan=plan or {}, tokenMode=tokenMode, off=off, **({'name': name} if name else {}))
        s.own = ctx is None
        s.ctx = ctx or b.new_context(viewport={'width': w or (390 if mob else 1254), 'height': h or (844 if mob else 900)}, has_touch=mob, is_mobile=mob)
        s.pg = pg = s.ctx.new_page()
        pg.on('pageerror', lambda e: s.errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and s.cons.append(m.text))
        def rq(r):
            if '/.netlify/functions/game' in r.url:
                try: s.reqs.append(json.loads(r.post_data or '{}'))
                except Exception: s.reqs.append({'_bad': True})
        def rs(r):
            if '/.netlify/functions/game' in r.url:
                try: j = json.loads(r.text())
                except Exception: j = None
                try: a = json.loads(r.request.post_data or '{}').get('action')
                except Exception: a = '?'
                s.resps.append((a, r.status, j))
        pg.on('request', rq); pg.on('response', rs)
        pg.goto(BASE + '/tests/gc/harness-official.html'); pg.wait_for_function('!!window.MSFX_GC')
        if open_:
            s.open()
            if settle: s.settle()
    def open(s): s.pg.evaluate('MSFX_GC.open()'); s.pg.wait_for_selector('#gcp:not([hidden])', timeout=8000)
    def settle(s, timeout=12000):
        s.pg.wait_for_function("!!document.querySelector('#gcp')&&!document.querySelector('#gcp .is-load')", timeout=timeout)
    def txt(s, sel='#gcp'): return s.pg.inner_text(sel).lower()      # inner_text mengikuti CSS text-transform -> bandingkan huruf-kecil
    def n(s, sel): return s.pg.locator(sel).count()
    def acts(s, a): return [r for r in s.reqs if r.get('action') == a]
    def xp(s):
        t = s.pg.inner_text('.gc-sts .gc-st:nth-child(1) span').strip(); return None if not t.replace('.', '').isdigit() else int(t.replace('.', ''))
    def shot(s, name): s.pg.screenshot(path=os.path.join(SHOTS, f'dash-{"mobile" if s.mob else "desktop"}-{name}.png'))
    def toast(s): return s.pg.inner_text('#gc-toast').lower() if s.pg.is_visible('#gc-toast') else ''
    def wait_toast(s, sub, timeout=5000):
        try: s.pg.wait_for_function("t=>{const e=document.getElementById('gc-toast');return !!e&&!e.hidden&&e.textContent.toLowerCase().includes(t)}", arg=sub.lower(), timeout=timeout)
        except Exception as e: print('   (toast yang tampil:', repr(s.toast()), ')'); raise
    def st(s): return state(s.uid)
    def lose_next(s, action, process=True):   # respons permintaan berikutnya untuk `action` HILANG di jaringan (server sudah memprosesnya) - tanpa percobaan ulang otomatis peramban
        flag = {'n': 0}
        def h(route):
            try: a = json.loads(route.request.post_data or '{}').get('action')
            except Exception: a = None
            if a == action and not flag['n']: flag['n'] = 1; (route.fetch() if process else None); route.abort('connectionreset')
            else: route.continue_()
        s.pg.route('**/.netlify/functions/game', h)
    def tokfetch(s, body):   # permintaan LANGSUNG ke backend (melewati UI) memakai token member ini - meniru klien nakal / pengiriman ganda (dicatat terpisah di s.direct, bukan s.reqs milik UI)
        n = len(s.reqs); r = s._tokfetch(body); s.pg.wait_for_timeout(60); s.direct += s.reqs[n:]; del s.reqs[n:]; return r
    def _tokfetch(s, body):
        return s.pg.evaluate("async b=>{const t=await window.MSFX_GCX.token(false);const r=await fetch('/.netlify/functions/game',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify(b)});let j=null;try{j=await r.json()}catch{}return {status:r.status,j}}", body)
    def clean(s, tag): ok(not s.errs, f'{tag}: tidak ada pageerror {s.errs[:2]}'); ok(not s.cons, f'{tag}: tidak ada console.error {s.cons[:2]}')
    def close(s):
        if s.own: s.ctx.close()
def reqs_ok(d, tag):
    bad = [r for r in d.reqs if not set(r.keys()) <= ALLOWED_REQ.get(r.get('action'), set())]
    ok(not bad, f'{tag}: klien HANYA mengirim kunci yang diizinkan (tanpa skor/XP/UID sebagai kebenaran): {bad[:2] if bad else "bersih"} ({len(d.reqs)} permintaan)')
def forbidden(t): return [w for w in ('demo', 'contoh', 'dummy', 'satriapro', 'bayu', 'lorem') if w in t]

# ======================================================================================================================
# v49: jumlah misi/achievement dibaca langsung dari katalog gc-quests.js supaya tes tidak pecah tiap katalog tumbuh.
_CAT = json.loads(subprocess.run(['node', '-e',
    'const q=require("./netlify/lib/gc-quests.js");const r=require("./netlify/lib/gc-rules.js");'
    'process.stdout.write(JSON.stringify({m:q.MISSIONS.length,a:q.ACHIEVEMENTS.length,g:r.GAMES.length}))'],
    capture_output=True, text=True, check=True).stdout)
NMIS, NACH, NGAME = _CAT['m'], _CAT['a'], _CAT['g']


def t_fresh(b):
    plan = {a: [{'mode': 'ok', 'delay': 900}] for a in ('progress', 'results', 'board')}
    d = D(b, 'dash-fresh', name='Fresh Member', plan=plan, w=1254, h=2100, settle=False); pg = d.pg; t = d.txt()
    ok(d.n('#gcp .is-load') >= 4 and 'memuat' in t and d.xp() is None, 'fresh: SEBELUM server menjawab -> semua panel "Memuat…" (XP "—"), tidak ada angka/nama contoh')
    ok(d.n('#gcp .gc-r') == 0 and d.n('#gcp .gc-h') == 0 and d.n('#gcp .gc-claim') == 0 and d.n('#gcp .gc-m') == 0 and d.n('#gcp .gc-a') == 0, 'fresh: saat memuat tidak ada baris leaderboard / riwayat / misi / achievement / tombol klaim')
    d.settle(); t = d.txt(); s = d.st()
    ok(not forbidden(t) and d.n('#gcp .gc-demo') == 0 and 'demo' not in t, 'fresh: tidak ada label DEMO / data contoh di seluruh dasbor ' + str(forbidden(t)))
    ok('lv. 1' in t and '0 / 500 xp' in t and d.xp() == 0 and 'level player' in t, 'fresh: member baru: Lv. 1, 0 / 500 XP, XP 0 (dari server)')
    ok(d.n('#gc-msn .gc-m') == NMIS and d.n('#gc-msn .gc-claim') == 0 and d.n('#gc-msn [data-play]') == NMIS and all(f'0/{x}' in t for x in ('1', '3')), f'fresh: {NMIS} misi harian, semua 0/target dengan tombol "Mulai", tanpa tombol Klaim')
    ok(d.n('#gc-ach .gc-a') == NACH and d.n('#gc-ach .gc-claim') == 0 and f'0/{NACH}' in t, f'fresh: {NACH} achievement terkunci, 0/{NACH}, tanpa Klaim')
    ok('belum ada peringkat' in d.txt('#gc-lbb') and d.n('#gcp .gc-r') == 0, 'fresh: leaderboard kosong -> "Belum ada peringkat" (bukan nama karangan)')
    ok('belum ada riwayat resmi' in d.txt('#gc-hst'), 'fresh: riwayat kosong -> "Belum ada riwayat resmi"')
    ok('belum main' in d.txt('.gc-recs') and 'hari ini: 0 / 300 xp' in d.txt('.gc-recs'), 'fresh: rekor "Belum main" ×4, kuota hari ini 0 / 300 XP')
    ok([len(d.acts(a)) for a in ('progress', 'results', 'board')] == [1, 1, 1] and len(d.reqs) == 3, f'fresh: saat dibuka tepat 1x progress, 1x results, 1x board (total {len(d.reqs)})')
    reqs_ok(d, 'fresh'); ok(s['results'] == 0 and s['ledger'] == 0 and s['sessions'] == 0, 'fresh: membuka dasbor TIDAK menulis hasil/ledger/sesi di server')
    d.shot('fresh')
    pg.click('#gc-msn [data-play=quiz]'); pg.wait_for_selector('.gx[data-g=quiz]', timeout=8000); ok(d.n('.gx[data-g=quiz]') == 1, 'fresh: tombol "Mulai" pada misi Kuis membuka game Trading Quiz (navigasi lama tetap jalan)')
    pg.keyboard.press('Escape'); pg.wait_for_function("!document.querySelector('.gx')", timeout=5000); ok(d.n('#gcp') == 1 and pg.is_visible('#gcp'), 'fresh: Esc dari game kembali ke dasbor')
    d.clean('fresh'); d.close()

def t_data(b):
    play('dash-rani', 'Rani', [{'game': 'quiz'}, {'game': 'mkt'}, {'game': 'rush'}])
    play('dash-lia', 'Lia', [{'game': 'gold'}, {'game': 'quiz', 'how': 'bad'}])
    mine = play('dash-me', 'Mira', [{'game': 'gold'}, {'game': 'mkt', 'how': 'wrong'}, {'game': 'quiz'}])
    ctl(seed={'path': 'pointWallets/dash-me', 'data': {'balance': 777, 'tag': 'poin-komunitas'}})
    others = {u: state(u) for u in ('dash-rani', 'dash-lia')}
    d = D(b, 'dash-me', w=1254, h=2100); pg = d.pg; s = d.st(); pr = s['progress']; t = d.txt()
    ok(pr['xp'] > 0 and d.xp() == pr['xp'], f'data: XP di dasbor ({d.xp()}) = XP di server ({pr["xp"]})')
    lvl = 1 + pr['xp'] // 500
    ok(f'lv. {lvl}' in t and f'{pr["xp"] % 500} / 500 xp' in t, f'data: level & progres level dihitung dari XP server (Lv. {lvl}, {pr["xp"] % 500}/500)')
    cells = {c.split('\n')[0].lower(): c.lower() for c in [x.inner_text() for x in pg.locator('.gc-rc').all()]}; nm = {'gold': 'gold hunter', 'quiz': 'trading quiz', 'rush': 'reaction rush', 'mkt': 'market challenge'}
    good = True
    for g, row in pr['tot'].items():
        c = cells.get(nm[g], ''); good &= (str(row['best']) in c.replace('.', '') or row['best'] == 0) and (f'{row["n"]}× resmi' in c)
    ok(good and 'belum main' not in cells[nm['gold']] and 'belum main' in cells[nm['rush']], 'data: rekor per game = skor terbaik & jumlah main di server; game yang belum dimainkan = "Belum main"')
    dm = pr['dm']; exp_claim = {'d_gold': dm.get('g', 0) >= 1, 'd_quiz': dm.get('q', 0) >= 3, 'd_rush': dm.get('r', 0) >= 1, 'd_mkt': dm.get('m', 0) >= 1}
    got = {k: d.n(f'#gcc-{k}') == 1 for k in MIS}
    ok(got == exp_claim and exp_claim['d_gold'] and exp_claim['d_mkt'], f'data: tombol Klaim misi = misi yang selesai menurut penghitung server ({got})')
    ok(d.n('#gcc-first_play') == 1 and d.n('#gcc-all_rounder') == 0, 'data: achievement First Play bisa diklaim; All-Rounder (3/4 game) belum')
    docs = sorted(x['score'] for x in s['resultDocs']); rows = [x.inner_text().lower() for x in pg.locator('#gc-hst .gc-h').all()]
    ok(len(rows) == len(docs) == 3 and sorted(int(re.sub(r'\D', '', r.split('\n')[-2]) or 0) for r in rows) == docs, f'data: riwayat = hasil resmi tersimpan ({len(docs)} baris; skor UI = skor di server)')
    ok(all('terverifikasi' in r for r in rows) and 'gold hunter' in ' '.join(rows) and 'market challenge' in ' '.join(rows), 'data: setiap baris riwayat berlabel Terverifikasi + nama game')
    board = raw('gcBoards/xp'); ent = [(e['n'], e['s']) for e in board['day']['e']]
    ui = [(x.inner_text().lower().split('\n')) for x in pg.locator('#gc-lbb .gc-r').all()]
    ui_sc = [int(re.sub(r'\D', '', u[-1])) for u in ui]; srv_sc = [sc for _, sc in ent][:10]
    ok(ui_sc == srv_sc and ui_sc == sorted(ui_sc, reverse=True) and len(ui) == len(ent) == 3, f'data: leaderboard XP harian = isi papan di server, urut menurun (skor {ui_sc})')
    ok(any('mira' in ' '.join(u) for u in ui) and d.n('#gc-lbb .gc-r.is-me') == 1 and 'kamu' in d.txt('#gc-lbb .gc-r.is-me'), 'data: baris milik sendiri ditandai "Kamu" (dari flag server, bukan UID dari klien)')
    ok(f'peringkat kamu: #{[i for i, u in enumerate(ui) if "kamu" in " ".join(u)][0] + 1}' in d.txt('#gc-lbb'), 'data: ringkasan "Peringkat kamu" sesuai urutan')
    # kebocoran data member lain
    bodies = json.dumps([r for _, _, r in d.resps]); html = pg.evaluate('document.documentElement.outerHTML')
    ok(not any(u in bodies or u in html for u in ('dash-rani', 'dash-lia')), 'data: UID member lain tidak muncul di respons server maupun DOM')
    sids_other = {x for u in others for x in [y['sid'] for y in []]}   # (sid tersimpan tidak diekspos di state; periksa lewat kunci respons)
    bres = [r for a, _, r in d.resps if a == 'board']; keys = set()
    for r in bres:
        for e in r['entries']: keys |= set(e.keys())
        keys |= set(r.keys()) - {'board', 'period', 'key', 'entries', 'me', 'updatedAt', 'ok'}
    ok(keys <= {'rank', 'name', 'score', 'level', 'me'}, f'data: baris leaderboard dari server hanya berisi rank/name/score/level/me (tanpa uid/foto/email): {sorted(keys)}')
    rr = [r for a, _, r in d.resps if a == 'results'][0]['results']
    ok(len(rr) == 3 and all(set(x.keys()) <= {'sid', 'game', 'score', 'xp', 'at', 'trust', 'voided'} for x in rr), 'data: respons riwayat hanya hasil MILIK SENDIRI (3) dengan kunci terbatas')
    ok(s['wallet'] == {'balance': 777, 'tag': 'poin-komunitas'} and state('dash-me')['wallet'] == s['wallet'], 'data: dompet MSFX Points tidak berubah oleh dasbor (XP Game Center terpisah)')
    ok(d.st()['progress']['xp'] == pr['xp'] and all(state(u)['progress']['xp'] == others[u]['progress']['xp'] for u in others), 'data: membuka dasbor tidak mengubah XP siapa pun (hanya membaca)')
    reqs_ok(d, 'data'); d.shot('data'); d.clean('data'); d.close()

def t_claim(b):
    play('dash-c1', 'Clara', [{'game': 'gold'}, {'game': 'mkt'}]); ctl(seed={'path': 'pointWallets/dash-c1', 'data': {'balance': 1500}})
    d = D(b, 'dash-c1', w=1254, h=2100); pg = d.pg; s0 = d.st(); x0 = s0['progress']['xp']; wal = s0['wallet']; day = None
    ok(d.n('#gcc-d_gold') == 1 and d.n('#gcc-d_mkt') == 1 and d.n('#gcc-first_play') == 1 and d.n('.gc-claim') == 3, 'claim: 2 misi + 1 achievement bisa diklaim (3 tombol Klaim)')
    d.shot('claim-1-sebelum')
    pg.click('#gcc-d_mkt'); d.wait_toast('+15 xp'); pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=6000)
    s = d.st(); cl = d.acts('claim')
    ok(len(cl) == 1 and cl[0] == {'action': 'claim', 'kind': 'mission', 'id': 'd_mkt'}, f'claim: klik 1x -> tepat 1 permintaan, isi HANYA {{kind,id}} (tanpa XP/skor/UID): {cl}')
    ok(s['progress']['xp'] == x0 + 15 and d.xp() == x0 + 15, f'claim: XP server +15 ({x0}->{s["progress"]["xp"]}) dan dasbor menampilkan XP server ({d.xp()})')
    ids = [i for i in s['ledgerIds'] if i.startswith('M')]
    ok(len(ids) == 1 and re.fullmatch(r'M\d{8}_dash-c1_d_mkt', ids[0]), f'claim: 1 baris ledger ber-ID tetap (penjaga klaim ganda): {ids}')
    ok('diklaim' in d.txt('#gc-msn .is-claimed') and d.n('#gcc-d_mkt') == 0, 'claim: baris misi berubah jadi "Diklaim ✓" tanpa tombol Klaim')
    ok(s['wallet'] == wal, 'claim: dompet MSFX Points TIDAK berubah (XP Game Center terpisah dari MSFX Points/Store/hadiah komunitas)')
    ok(len(d.acts('board')) >= 2 and ('kamu' in d.txt('#gc-lbb')) and str(x0 + 15) in d.txt('#gc-lbb').replace('.', ''), 'claim: leaderboard dimuat ulang dan menampilkan XP baru milik sendiri')
    # klik ganda: dua klik asli Playwright + 8 klik DOM beruntun
    n0 = len(d.acts('claim')); pg.click('#gcc-d_gold', click_count=3); pg.wait_for_function("document.querySelectorAll('#gc-msn .is-claimed').length==2", timeout=6000)
    ok(len(d.acts('claim')) - n0 == 1 and d.st()['progress']['xp'] == x0 + 35, f'claim: klik tiga kali beruntun -> 1 permintaan, XP sekali (+20): {d.st()["progress"]["xp"]}')
    n0 = len(d.acts('claim')); pg.evaluate("(()=>{const b=document.getElementById('gcc-first_play');for(let i=0;i<8;i++)b&&b.click()})()")
    pg.wait_for_function("document.querySelector('#gc-ach .gc-a:first-child .is-done')", timeout=6000)
    ok(len(d.acts('claim')) - n0 == 1 and d.st()['progress']['xp'] == x0 + 55, f'claim: 8 klik DOM beruntun pada achievement -> 1 permintaan, XP sekali (+20): {d.st()["progress"]["xp"]}')
    # submit ulang LANGSUNG ke server (melewati UI) -> dup, tanpa XP ganda
    r1 = d.tokfetch({'action': 'claim', 'kind': 'mission', 'id': 'd_mkt'}); r2 = d.tokfetch({'action': 'claim', 'kind': 'achievement', 'id': 'first_play'})
    ok(r1['j']['dup'] is True and r2['j']['dup'] is True and d.st()['progress']['xp'] == x0 + 55, 'claim: klaim ulang langsung ke server (UI dilewati) -> dup:true, XP tetap (tidak ada hadiah ganda)')
    # klaim sesuatu yang belum selesai / tidak dikenal -> ditolak, tanpa XP
    bad = [d.tokfetch({'action': 'claim', 'kind': 'mission', 'id': 'd_rush'}), d.tokfetch({'action': 'claim', 'kind': 'achievement', 'id': 'quiz_master'}), d.tokfetch({'action': 'claim', 'kind': 'mission', 'id': 'x_nope'}), d.tokfetch({'action': 'claim', 'kind': 'achievement', 'id': 'first_play', 'xp': 9999, 'uid': 'dash-rani'})]
    ok([x['status'] for x in bad[:3]] == [409, 409, 400] and d.st()['progress']['xp'] == x0 + 55 and bad[3]['status'] == 403 and (bad[3]['j'] or {}).get('code') == 'uid_mismatch', f'claim: misi belum selesai (409), achievement belum selesai (409), id tak dikenal (400), UID palsu -> 403 uid_mismatch: {[x["status"] for x in bad]}')
    # setelah reload penuh status klaim bertahan
    pg.evaluate('MSFX_GC.close(true)'); d.open(); d.settle()
    ok(d.n('#gcp .gc-claim') == 0 and d.n('#gc-msn .is-claimed') == 2 and d.xp() == x0 + 55 and len(d.st()['ledgerIds']) == len(s['ledgerIds']) + 2, 'claim: buka ulang dasbor -> status "Diklaim" bertahan, tidak ada tombol Klaim, XP stabil, ledger tidak bertambah lagi')
    ok(d.st()['wallet'] == wal, 'claim: dompet MSFX Points tetap utuh sesudah semua klaim'); d.shot('claim-2-sesudah'); reqs_ok(d, 'claim'); d.clean('claim'); d.close()
    # 6 permintaan klaim paralel dari klien nakal (UI dilewati) -> tepat satu yang memberi XP
    play('dash-c2', 'Cici', [{'game': 'mkt'}]); d = D(b, 'dash-c2', settle=False, open_=False); x1 = state('dash-c2')['progress']['xp']
    out = d.pg.evaluate("async()=>{const t=await window.MSFX_GCX.token(false);const f=()=>fetch('/.netlify/functions/game',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({action:'claim',kind:'mission',id:'d_mkt'})}).then(async r=>({s:r.status,j:await r.json().catch(()=>null)}));return Promise.all([f(),f(),f(),f(),f(),f()])}")
    s2 = state('dash-c2'); fresh = [o for o in out if o['s'] == 200 and o['j'] and o['j'].get('dup') is False]
    ok(len(fresh) == 1 and all(o['s'] in (200, 409) for o in out) and s2['progress']['xp'] == x1 + 15 and len([i for i in s2['ledgerIds'] if i.startswith('M')]) == 1, f'claim: 6 klaim PARALEL -> tepat 1 yang berhasil, XP +15 sekali, 1 ledger (status: {[o["s"] for o in out]})'); d.close()

def t_loss(b):
    # A: klaim diproses server, respons hilang (diputus di jaringan) -> dasbor memuat ulang & menampilkan kebenaran server
    play('dash-l1', 'Lina', [{'game': 'mkt'}]); d = D(b, 'dash-l1'); pg = d.pg; x0 = d.st()['progress']['xp']
    d.lose_next('claim'); pg.click('#gcc-d_mkt'); d.wait_toast('koneksi terputus', 8000); pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=8000)
    s = d.st(); sub = calls(s, 'claim')
    ok(len(sub) == 1 and sub[0].get('status') == 200 and s['progress']['xp'] == x0 + 15, 'loss/A: server memproses klaim tetapi respons hilang -> XP +15 sekali; UI memberi tahu "koneksi terputus" lalu memuat ulang')
    ok('diklaim' in d.txt('#gc-msn .is-claimed') and d.xp() == x0 + 15 and d.n('#gcc-d_mkt') == 0, 'loss/A: dasbor menampilkan "Diklaim ✓" dan XP server (bukan tebakan klien); tombol tidak tertinggal "Mengklaim…"')
    r = d.tokfetch({'action': 'claim', 'kind': 'mission', 'id': 'd_mkt'}); ok(r['j']['dup'] is True and d.st()['progress']['xp'] == x0 + 15 and len([i for i in d.st()['ledgerIds'] if i.startswith('M')]) == 1, 'loss/A: pengiriman ulang -> dup:true, tetap 1 ledger & XP sekali'); d.clean('loss/A'); d.close()
    # A2: server memutus koneksi sesudah memproses (mode "drop"). Chromium dapat mengulang POST sendiri pada koneksi yang terputus -> server menjawab dup; keduanya harus berakhir sama: XP sekali
    play('dash-l1b', 'Lino', [{'game': 'mkt'}]); d = D(b, 'dash-l1b'); pg = d.pg; x0 = d.st()['progress']['xp']
    ctl(plan={'claim': ['drop', 'ok']}); pg.click('#gcc-d_mkt'); pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=8000); pg.wait_for_timeout(300); s = d.st()
    ok(s['progress']['xp'] == x0 + 15 and len([i for i in s['ledgerIds'] if i.startswith('M')]) == 1 and d.xp() == x0 + 15 and ('koneksi terputus' in d.toast() or 'sudah pernah diklaim' in d.toast()), f'loss/A2: koneksi diputus server saat klaim ({len(calls(s, "claim"))} permintaan masuk; toast: "{d.toast()[:40]}") -> XP sekali, 1 ledger, tampilan = server'); d.clean('loss/A2'); d.close()
    # B: respons klaim hilang DAN pemuatan ulang progres gagal -> panel menampilkan GAGAL (bukan data lama/karangan); "Coba lagi" memulihkan
    play('dash-l2', 'Lani', [{'game': 'mkt'}]); d = D(b, 'dash-l2'); pg = d.pg; x0 = d.st()['progress']['xp']
    d.lose_next('claim'); ctl(plan={'progress': ['500', {'mode': 'ok', 'delay': 300}]}); pg.click('#gcc-d_mkt'); pg.wait_for_selector('#gc-msn .is-err', timeout=9000); t = d.txt()
    ok('misi harian gagal dimuat' in d.txt('#gc-msn') and 'achievement gagal dimuat' in d.txt('#gc-ach') and 'tidak dapat dimuat' in d.txt('#gc-prof') and d.n('#gcp .gc-claim') == 0, 'loss/B: pemuatan ulang gagal -> misi/achievement/profil menampilkan "gagal dimuat" (tanpa tombol Klaim & tanpa angka lama)')
    ok('server sedang sibuk' in d.txt('#gc-msn') and d.n('#gc-msn .gc-retry') == 1, 'loss/B: pesan ramah (tanpa istilah teknis) + tombol Coba lagi'); d.shot('loss-B-gagal')
    pg.click('#gc-msn .gc-retry'); pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=8000)
    ok(d.xp() == x0 + 15 and d.st()['progress']['xp'] == x0 + 15, 'loss/B: Coba lagi -> pulih, "Diklaim ✓", XP server +15 sekali'); d.clean('loss/B'); d.close()
    # C: klaim gagal sebelum diproses (502) -> tombol aktif lagi, tidak ada XP; klik ulang berhasil
    play('dash-l3', 'Lara', [{'game': 'mkt'}]); d = D(b, 'dash-l3'); pg = d.pg; x0 = d.st()['progress']['xp']
    ctl(plan={'claim': ['500', 'ok']}); pg.click('#gcc-d_mkt'); d.wait_toast('sibuk', 8000); pg.wait_for_selector('#gcc-d_mkt:not([disabled])', timeout=6000)
    ok(d.st()['progress']['xp'] == x0 and len([i for i in d.st()['ledgerIds'] if i.startswith('M')]) == 0 and d.n('#gcc-d_mkt') == 1, 'loss/C: 502 saat klaim -> tidak ada XP/ledger; tombol Klaim aktif lagi (tidak macet "Mengklaim…")')
    pg.click('#gcc-d_mkt'); pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=8000); ok(d.st()['progress']['xp'] == x0 + 15, 'loss/C: klik ulang -> berhasil, XP +15 sekali'); d.clean('loss/C'); d.close()

def t_tabs(b):
    play('dash-t1', 'Tari', [{'game': 'mkt'}]); d1 = D(b, 'dash-t1'); x0 = d1.st()['progress']['xp']
    d2 = D(b, 'dash-t1', ctx=d1.ctx, reset=False); ok(d1.n('#gcc-d_mkt') == 1 and d2.n('#gcc-d_mkt') == 1, 'tabs: dua tab sama-sama menampilkan tombol Klaim')
    d1.pg.click('#gcc-d_mkt'); d1.pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=6000); d1.pg.evaluate("document.title='t1'")
    d2.pg.click('#gcc-d_mkt'); d2.wait_toast('sudah pernah diklaim', 6000); d2.pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=6000)
    s = state('dash-t1')
    ok(s['progress']['xp'] == x0 + 15 and len([i for i in s['ledgerIds'] if i.startswith('M')]) == 1 and d2.xp() == x0 + 15, f'tabs: klaim dari tab lama (basi) -> "sudah pernah diklaim", XP sekali (+15), 1 ledger; tab 2 ikut menampilkan data server ({d2.xp()})')
    d1.clean('tabs/1'); d2.clean('tabs/2'); d2.close(); d1.close()

def t_void(b):
    out = play('dash-v1', 'Vina', [{'game': 'mkt'}]); sid = out[0]['sid']; d = D(b, 'dash-v1'); pg = d.pg
    ok(d.n('#gcc-d_mkt') == 1 and d.n('#gcc-first_play') == 1 and d.xp() > 0, 'void: sebelum dibatalkan: misi Market & First Play bisa diklaim')
    r = void(sid); ok(r.get('ok') is True, f'void: admin membatalkan hasil (lewat adminVoid asli): {r.get("ok")}')
    x_after_void = state('dash-v1')['progress']['xp']; ok(x_after_void == 0, 'void: XP permainan dicabut -> 0')
    pg.click('#gcc-d_mkt'); d.wait_toast('belum bisa diklaim', 6000); pg.wait_for_selector('#gc-msn [data-play=mkt]', timeout=6000)
    s = state('dash-v1')
    ok(s['progress']['xp'] == 0 and not [i for i in s['ledgerIds'] if i.startswith('M')], 'void: klaim dari layar basi ditolak server (409 syarat belum terpenuhi) -> tidak ada XP, tidak ada ledger klaim')
    ok(d.n('#gcc-d_mkt') == 0 and d.n('#gc-msn [data-play=mkt]') == 1 and d.n('#gcc-first_play') == 0 and d.xp() == 0, 'void: dasbor memuat ulang -> misi kembali "Mulai", First Play terkunci lagi, XP 0')
    ok('dibatalkan' in d.txt('#gc-hst') and 'xp dicabut' in d.txt('#gc-hst'), 'void: riwayat menandai hasil "Dibatalkan" / "XP dicabut"'); d.clean('void'); d.close()

def quiz_play(d, n=10, wait=1100):
    pg = d.pg; pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.tq-q', timeout=9000)
    for i in range(n):
        pg.wait_for_timeout(wait); pg.click(f'.tq-o[data-i="{i % 4}"]'); pg.wait_for_selector('[data-next]', timeout=3000); pg.click('[data-next]')
def open_game(d, game):
    pg = d.pg; pg.click(f'.gc-card [data-play={game}]'); pg.wait_for_selector(f'.gx[data-g={game}]', timeout=8000)
    pg.wait_for_function("(()=>{const b=document.querySelector('[data-a=m-official]');return !!b&&!/Memeriksa/.test(b.textContent)})()", timeout=6000)
def leave_game(d):
    d.pg.click('.gx-ov [data-a=exit]'); d.pg.wait_for_function("!document.querySelector('.gx')", timeout=6000)

def t_games(b):
    # --- Market (UI sungguhan): hasil TERVERIFIKASI memperbarui dasbor ---
    d = D(b, 'dash-g1', name='Gani', plan={'submit': [{'mode': 'ok', 'delay': 600}]}); pg = d.pg; ok(d.xp() == 0, 'games/market: dasbor awal XP 0')
    open_game(d, 'mkt'); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.mc-cv', timeout=9000); pg.wait_for_timeout(1300); pg.click('.mc-o[data-o=NAIK]'); pg.wait_for_selector('.gx-sub.is-ok', timeout=25000)
    got = xp_in(d.txt('.gx-ov')); pg.wait_for_function("(()=>{const e=document.querySelector('.gc-sts .gc-st span');return e&&e.textContent.trim()!=='0'&&e.textContent.trim()!=='—'})()", timeout=8000); s = d.st()
    ok(got in (5, 20) and d.xp() == s['progress']['xp'] == got, f'games/market: XP di layar game (+{got}) = XP di dasbor ({d.xp()}) = XP server ({s["progress"]["xp"]}) — dasbor diperbarui otomatis di balik game')
    pg.wait_for_function("document.querySelector('#gcc-d_mkt')", timeout=6000)
    ok(d.n('#gcc-d_mkt') == 1 and d.n('#gcc-first_play') == 1 and 'market challenge' in d.txt('#gc-hst') and 'kamu' in d.txt('#gc-lbb'), 'games/market: misi Market selesai (Klaim), First Play terbuka, riwayat berisi hasil, leaderboard memuat nama sendiri')
    ok(len(d.acts('progress')) == 2 and len(d.acts('results')) == 2, f'games/market: pemuatan ulang dasbor setelah verifikasi = tepat 1x progress + 1x results tambahan ({len(d.acts("progress"))}/{len(d.acts("results"))})')
    leave_game(d); d.shot('games-market'); d.clean('games/market'); d.close()
    # --- Kuis: hasil terverifikasi ---
    d = D(b, 'dash-g2', name='Gita', plan={'submit': [{'mode': 'ok', 'delay': 800}]}); pg = d.pg; open_game(d, 'quiz'); quiz_play(d); pg.wait_for_selector('.gx-sub.is-ok', timeout=20000)
    t = d.txt('.gx-ov'); n = int(re.search(r'benar\s+(\d+) dari 10', t).group(1)); exp = n * 4 + (10 if n == 10 else 0)
    pg.wait_for_timeout(1200); s = d.st(); pr = s['progress']; qm = d.txt('#gc-msn .gc-m:nth-child(2)')
    ok(xp_in(t) == exp == pr['xp'] == d.xp(), f'games/quiz: benar {n}/10 -> XP {exp} = XP game = XP server = XP dasbor ({d.xp()})')
    ok(f'{min(3, n)}/3' in qm and (d.n('#gcc-d_quiz') == (1 if n >= 3 else 0)), f'games/quiz: misi "Jawab 3 pertanyaan" = {min(3, n)}/3 (dihitung server dari jawaban benar) ; Klaim tersedia = {n >= 3}')
    ok(d.n('#gcc-first_play') == 1 and (d.n('#gc-ach .gc-a:nth-child(3) .gc-claim') == (1 if n == 10 else 0)), f'games/quiz: First Play bisa diklaim; Perfect Score hanya bila 10/10 (n={n})')
    leave_game(d); d.clean('games/quiz'); d.close()
    # --- Kuis DIMANIPULASI: tidak lolos verifikasi -> tidak ada XP, misi, achievement, leaderboard, riwayat ---
    d = D(b, 'dash-g3', name='Gala', plan={'submit': [{'mode': 'ok', 'tamper': True}]}); pg = d.pg; open_game(d, 'quiz'); quiz_play(d); pg.wait_for_selector('.gx-sub.is-bad', timeout=20000); pg.wait_for_timeout(1500)
    s = d.st(); t = d.txt()
    ok(s['results'] == 0 and s['ledger'] == 0 and not (s['progress'] or {}).get('xp') and d.xp() == 0, 'games/quiz-dimanipulasi: server 0 hasil / 0 ledger / XP 0; dasbor tetap XP 0')
    pr = (s['progress'] or {}); ok(not pr.get('c') and not pr.get('dm', {}).get('q') and d.n('#gcp .gc-claim') == 0 and '0/3' in d.txt('#gc-msn .gc-m:nth-child(2)') and '0/1' in d.txt('#gc-ach .gc-a:first-child'), 'games/quiz-dimanipulasi: penghitung misi/achievement tidak bergerak (0/3, First Play 0/1), tidak ada tombol Klaim')
    ok('gala' not in d.txt('#gc-lbb') and d.n('#gc-lbb .gc-r.is-me') == 0 and 'belum ada riwayat resmi' in d.txt('#gc-hst'), 'games/quiz-dimanipulasi: tidak masuk leaderboard dan tidak ada baris riwayat')
    ok(len(d.acts('progress')) == 1 and len(d.acts('results')) == 1, 'games/quiz-dimanipulasi: hasil tak terverifikasi tidak memicu pemuatan ulang dasbor (1x progress, 1x results)')
    raw_b = raw('gcBoards/xp'); ok(not raw_b or all(e.get('u') != 'dash-g3' for per in ('day', 'week', 'all') for e in ((raw_b.get(per) or {}).get('e') or [])), 'games/quiz-dimanipulasi: papan XP di penyimpanan tidak memuat uid ini')
    leave_game(d); d.clean('games/quiz-dimanipulasi'); d.close()

def t_fail(b):
    # a. backend belum terpasang (404)
    d = D(b, 'dash-f1', off=True); pg = d.pg; t = d.txt()
    ok(d.n('#gcp .is-err') == 4 and t.count('belum tersedia') >= 4 and d.xp() is None and 'mode resmi sedang tidak tersedia' in t, 'fail/off: backend 404 -> 4 panel "belum tersedia" + pesan jelas; XP "—"')
    ok(not forbidden(t) and d.n('#gcp .gc-r') == 0 and d.n('#gcp .gc-h') == 0 and d.n('#gcp .gc-claim') == 0 and d.n('#gcp .gc-m') == 0, 'fail/off: tidak ada data palsu (nama/angka/riwayat/misi/Klaim) saat backend mati'); d.shot('fail-off')
    ok(d.n('#gcp .gc-retry') >= 3, 'fail/off: tombol "Coba lagi" tersedia'); ctl(off=False); pg.click('#gc-msn .gc-retry'); d.settle()
    ok(d.n('#gcp .is-err') == 0 and d.xp() == 0 and d.n('#gc-msn .gc-m') == NMIS, 'fail/off: backend kembali + "Coba lagi" -> semua panel pulih'); d.clean('fail/off'); d.close()
    # b. progress 500 saja -> panel independen
    d = D(b, 'dash-f2', plan={'progress': ['500']}); pg = d.pg
    ok(d.n('#gc-msn .is-err') == 1 and d.n('#gc-ach .is-err') == 1 and d.n('#gc-lbb .is-err') == 0 and d.n('#gc-hst .is-err') == 0 and 'gagal dimuat' in d.txt('#gc-msn'), 'fail/progress-500: misi+achievement+profil "gagal dimuat"; leaderboard & riwayat tetap termuat (panel independen)')
    ok(not forbidden(d.txt()) and d.xp() is None and 'tidak dapat dimuat' in d.txt('#gc-prof'), 'fail/progress-500: profil menampilkan "Tidak dapat dimuat" (bukan 0/angka karangan)')
    ok('kode: http 502' in d.txt('#gc-msn') and d.txt('#gc-msn').count('·') == 0, 'fail/progress-500: gateway 502 non-JSON -> "Kode: HTTP 502" (tanpa kode server karena memang tidak ada)')
    pg.click('#gc-msn .gc-retry'); d.settle(); ok(d.n('#gcp .is-err') == 0 and d.xp() == 0, 'fail/progress-500: Coba lagi -> pulih'); d.clean('fail/progress-500'); d.close()
    # b2. Kode diagnostik (v44.1): layar harus memberi tahu pemilik situs APA yang gagal, tanpa membuka log. Kuota Firestore habis = 503 db_unavailable + stage get_429.
    dbq = {'mode': 'json', 'status': 503, 'json': {'ok': False, 'code': 'db_unavailable', 'stage': 'get_429', 'error': 'Layanan hasil resmi sedang tidak tersedia. Coba lagi nanti.'}}
    d = D(b, 'dash-f2b', plan={'progress': [dbq], 'results': [dbq], 'board': [dbq]}); pg = d.pg; t = d.txt()
    ok(d.n('#gcp .is-err') == 4 and t.count('kode: http 503 · db_unavailable · get_429') >= 3 and 'server sedang sibuk' in t and d.n('#gcp .gc-ecode') >= 3, 'fail/kode: 503 db_unavailable + stage get_429 -> pesan ramah + "Kode: HTTP 503 · db_unavailable · get_429" di tiap panel yang gagal'); d.shot('fail-kode')
    ok(not forbidden(t) and d.xp() is None and d.n('#gcp .gc-claim') == 0, 'fail/kode: tetap tanpa data palsu / tombol Klaim')
    pg.click('#gc-msn .gc-retry'); d.settle(); ok(d.n('#gcp .is-err') == 0 and d.n('#gcp .gc-ecode') == 0 and d.xp() == 0, 'fail/kode: Coba lagi -> pulih dan kode hilang'); d.clean('fail/kode'); d.close()
    mm = {'mode': 'text', 'status': 502, 'text': '{"errorType":"Runtime.ImportModuleError","errorMessage":"Error: Cannot find module \'../lib/gc-quests.js\'\\nRequire stack:\\n- /var/task/netlify/functions/_impl/game.js"}'}
    d = D(b, 'dash-f2c', plan={'progress': [mm], 'results': [mm], 'board': [mm]}); t = d.txt()
    ok(d.n('#gcp .is-err') == 4 and 'kode: http 502 · module_missing' in t and 'gc-quests' not in t and 'require stack' not in t, 'fail/kode: 502 "Cannot find module" (file fungsi belum ter-upload) -> "Kode: HTTP 502 · module_missing"; isi mentah galat TIDAK ditampilkan'); d.clean('fail/kode-modul'); d.close()
    xs = {'mode': 'json', 'status': 503, 'json': {'ok': False, 'code': 'db_unavailable', 'stage': '<img src=x onerror=alert(1)>', 'error': 'x'}}
    d = D(b, 'dash-f2d', plan={'progress': [xs]}); pg = d.pg
    ok(d.txt('#gc-msn').count('kode: http 503 · db_unavailable') == 1 and 'onerror' not in d.txt('#gc-msn') and d.n('#gc-msn img') == 0, 'fail/kode: stage yang bukan kata aman diabaikan (tidak ada HTML/skrip tersisip)'); d.clean('fail/kode-xss'); d.close()
    # c. board terputus (respons hilang)
    d = D(b, 'dash-f3', open_=False); pg = d.pg; d.lose_next('board', process=False); d.open(); d.settle()
    ok(d.n('#gc-lbb .is-err') == 1 and 'leaderboard gagal dimuat' in d.txt('#gc-lbb') and 'tidak dapat terhubung' in d.txt('#gc-lbb') and d.n('#gc-msn .is-err') == 0 and d.xp() == 0, 'fail/board-drop: leaderboard "gagal dimuat" (koneksi), panel lain tetap tampil')
    pg.click('#gc-lbb .gc-retry'); d.settle(); ok(d.n('#gcp .is-err') == 0, 'fail/board-drop: Coba lagi -> leaderboard pulih'); d.clean('fail/board-drop'); d.close()
    # d. belum login (tidak ada token): nol panggilan ke server
    d = D(b, 'dash-f4', open_=False); pg = d.pg; pg.evaluate("window.MSFX_GCX.token=async()=>null"); d.open(); d.settle(); t = d.txt()
    ok(len(d.reqs) == 0 and d.n('#gcp .is-err') == 4 and 'sesi login berakhir' in t and d.xp() is None and not forbidden(t), f'fail/belum-login: token tidak ada -> 0 permintaan ke server, panel "gagal dimuat: Sesi login berakhir", tanpa data ({len(d.reqs)} permintaan)'); d.clean('fail/belum-login'); d.close()
    # e. token kedaluwarsa -> disegarkan sekali per panggilan -> sukses
    d = D(b, 'dash-f5', tokenMode='expired-first'); s = d.st(); exp = [e for e in s['log'] if e['status'] == 401 and e.get('code') == 'token_expired']
    ok(d.n('#gcp .is-err') == 0 and d.xp() == 0 and len(exp) >= 3 and len([t for t in s['tok'] if t['force']]) >= 3, f'fail/token-kedaluwarsa: server menolak token lama (401 x{len(exp)}), klien menyegarkan token lalu mengulang -> dasbor tetap termuat'); d.clean('fail/token-kedaluwarsa'); d.close()
    # f. token mati total -> galat sopan, jumlah panggilan terbatas
    d = D(b, 'dash-f6', tokenMode='dead'); s = d.st()
    ok(d.n('#gcp .is-err') == 4 and 'sesi login berakhir' in d.txt() and len(s['log']) <= 6 and d.xp() is None and not forbidden(d.txt()), f'fail/token-mati: token tak bisa diperbarui -> 4 panel galat "Sesi login berakhir"; panggilan terbatas ({len(s["log"])} <= 6), tidak ada loop'); d.clean('fail/token-mati'); d.close()
    # g. token mati saat klaim
    play('dash-f7', 'Fani', [{'game': 'mkt'}]); d = D(b, 'dash-f7'); pg = d.pg; x0 = d.st()['progress']['xp']; ctl(tokenMode='dead'); pg.click('#gcc-d_mkt'); d.wait_toast('sesi login berakhir', 8000); pg.wait_for_selector('#gc-msn .is-err', timeout=8000)
    s = d.st(); ok(s['progress']['xp'] == x0 and not [i for i in s['ledgerIds'] if i.startswith('M')] and len(s['log']) <= 12, 'fail/token-mati-saat-klaim: klaim ditolak -> tidak ada XP/ledger; panggilan terbatas'); ok(d.xp() is None and d.n('#gcp .gc-claim') == 0, 'fail/token-mati-saat-klaim: dasbor tidak menampilkan data basi sebagai benar (panel galat)')
    ctl(tokenMode='ok'); pg.click('#gc-msn .gc-retry'); pg.wait_for_selector('#gcc-d_mkt', timeout=8000); pg.click('#gcc-d_mkt'); pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=8000); ok(d.st()['progress']['xp'] == x0 + 15, 'fail/token-mati-saat-klaim: login pulih -> Coba lagi -> klaim berhasil sekali'); d.clean('fail/token-mati-saat-klaim'); d.close()
    # h. 429 (batas) pada progress -> pesan server ramah
    d = D(b, 'dash-f8', plan={'progress': [{'mode': 'json', 'status': 429, 'json': {'ok': False, 'code': 'rate_limited', 'error': 'Terlalu banyak permintaan. Coba lagi sebentar.'}}]}); ok('terlalu banyak permintaan' in d.txt('#gc-msn') and d.n('#gc-msn .gc-retry') == 1, 'fail/429: pesan ramah dari server tampil + Coba lagi'); d.close()
    # i. 403 tidak diizinkan -> pesan baku, tanpa Coba lagi, detail server tidak bocor
    d = D(b, 'dash-f9', plan={'progress': [{'mode': 'json', 'status': 403, 'json': {'ok': False, 'code': 'not_member', 'error': 'detail internal rahasia'}}]}); ok('belum diizinkan' in d.txt('#gc-msn') and 'rahasia' not in d.txt() and d.n('#gc-msn .gc-retry') == 0, 'fail/403: pesan baku, tanpa Coba lagi, detail internal server tidak bocor'); d.close()

def t_user(b):
    play('dash-u1', 'Ulil', [{'game': 'gold'}, {'game': 'mkt'}])
    # pergantian akun: data akun A tidak boleh terlihat di akun B (termasuk balasan lambat milik A yang datang terlambat)
    d = D(b, 'dash-u1', plan={'progress': [{'mode': 'ok', 'delay': 1500}]}, settle=False); pg = d.pg; pg.wait_for_timeout(200)
    pg.evaluate('MSFX_GC.reset()'); ok(d.n('#gcp') == 0, 'user: logout -> overlay dihapus (reset)')
    ctl(user='dash-u2', name='Umar', plan={}); d.open(); d.settle(); t = d.txt()
    ok(d.xp() == 0 and d.n('#gcc-d_gold') == 0 and 'gold hunter' not in d.txt('#gc-hst') and 'belum ada riwayat resmi' in d.txt('#gc-hst'), 'user: akun B (baru) -> XP 0, tanpa klaim / riwayat milik A')
    pg.wait_for_timeout(1800); ok(d.xp() == 0 and d.n('#gcc-d_gold') == 0 and d.n('#gc-msn .gc-claim') == 0, 'user: balasan LAMBAT milik akun A (datang setelah ganti akun) tidak menimpa tampilan akun B')
    ok(d.n('#gc-lbb .gc-r.is-me') == 0 and 'ulil' in d.txt('#gc-lbb') if d.n('#gc-lbb .gc-r') else d.n('#gc-lbb .gc-r.is-me') == 0, 'user: leaderboard menampilkan A sebagai orang lain, tanpa penanda "Kamu" pada akun B')
    ok(not any('dash-u1' in json.dumps(r) for _, _, r in d.resps if r), 'user: tidak ada UID akun A di respons yang diterima akun B'); d.clean('user'); d.close()

def t_lb(b):
    for i in range(12): play(f'dash-lb{i:02d}', f'Pemain{i:02d}', [{'game': 'mkt'}] + ([{'game': 'mkt'}] if i % 2 == 0 else []))
    play('dash-lbg', 'Gadis', [{'game': 'gold'}])
    d = D(b, 'dash-lb00', w=1254, h=2100); pg = d.pg
    N = len(raw('gcBoards/xp')['day']['e'])   # jumlah pemain di papan XP harian pada server uji ini (bisa > 13 bila grup tes lain berjalan lebih dulu pada server yang sama)
    ok(N >= 13 and d.n('#gc-lbb .gc-r') == 10 and f'lihat semua ({N})' in d.txt('#gcm-lb'), f'lb: {N} pemain di papan server -> 10 baris + tombol "Lihat semua ({N})" ({d.n("#gc-lbb .gc-r")} baris)')
    pg.click('#gcm-lb'); ok(d.n('#gc-lbb .gc-r') == N and pg.get_attribute('#gcm-lb', 'aria-expanded') == 'true' and 'ringkas' in d.txt('#gcm-lb'), f'lb: "Lihat semua" -> seluruh {N} baris; tombol berubah "Ringkas"')
    pg.click('#gcm-lb'); ok(d.n('#gc-lbb .gc-r') == 10, 'lb: "Ringkas" -> kembali 10 baris'); sc = [int(re.sub(r'\D', '', x.inner_text().split('\n')[-1])) for x in pg.locator('#gc-lbb .gc-r').all()]
    ok(sc == sorted(sc, reverse=True) and sc[0] > sc[-1], f'lb: urut menurun dari server ({sc[:4]}…)')
    n0 = len(d.acts('board')); pg.click('#gct-week'); pg.wait_for_function("document.getElementById('gct-week').getAttribute('aria-selected')==='true'"); pg.wait_for_function("!document.querySelector('#gc-lbb .is-load')"); n1 = len(d.acts('board'))
    ok(n1 - n0 == 1 and d.acts('board')[-1] == {'action': 'board', 'board': 'xp', 'period': 'week'}, 'lb: tab Mingguan -> tepat 1 permintaan board (xp/week)')
    pg.click('#gct-all'); pg.wait_for_function("!document.querySelector('#gc-lbb .is-load')"); n2 = len(d.acts('board')); pg.click('#gct-week'); pg.wait_for_timeout(200); pg.click('#gct-all'); pg.wait_for_timeout(200)
    ok(len(d.acts('board')) == n2, 'lb: bolak-balik ke tab yang sudah dimuat (< 15 dtk) memakai cache klien -> 0 permintaan tambahan')
    pg.click('#gcb-gold'); pg.wait_for_function("!document.querySelector('#gc-lbb .is-load')"); t = d.txt('#gc-lbb')
    gold = [e['n'] for e in (raw('gcBoards/gold') or {}).get('all', {}).get('e', [])][:10]
    ok(d.acts('board')[-1]['board'] == 'gold' and 'gadis' in [x.lower() for x in gold] and 'gadis' in t and 'skor terbaik' in t and 'pemain00' not in t and d.n('#gc-lbb .gc-r') == len(gold), f'lb: papan Gold = isi papan Gold di server ({len(gold)} pemain; hanya yang bermain Gold, mis. Gadis; tanpa pemain Market-saja), subjudul "Skor terbaik"')
    pg.click('#gcb-xp'); pg.wait_for_function("!document.querySelector('#gc-lbb .is-load')")
    pg.focus('#gct-week'); pg.keyboard.press('ArrowRight'); pg.wait_for_function("document.getElementById('gct-all').getAttribute('aria-selected')==='true'")
    ok(pg.evaluate("document.activeElement.id")== 'gct-all', 'lb: tombol panah kanan memindah tab periode + fokus mengikuti (aksesibilitas keyboard)')
    pg.focus('#gcb-xp'); pg.keyboard.press('ArrowLeft'); pg.wait_for_function("document.getElementById('gcb-rush').getAttribute('aria-selected')==='true'"); ok(True, 'lb: panah kiri dari tab pertama membungkus ke tab terakhir (Rush)')
    pg.click('#gcb-rush'); pg.wait_for_function("!document.querySelector('#gc-lbb .is-load')"); rush = (raw('gcBoards/rush') or {}).get('all', {}).get('e', [])
    ok(('belum ada peringkat' in d.txt('#gc-lbb')) if not rush else (d.n('#gc-lbb .gc-r') == min(10, len(rush))), f'lb: papan Rush mengikuti server ({len(rush)} entri): kosong -> "Belum ada peringkat", ada -> jumlah baris sama')
    reqs_ok(d, 'lb'); d.shot('lb'); d.clean('lb'); d.close()

def t_mobile(b):
    play('dash-mb', 'Mobi', [{'game': 'gold'}, {'game': 'mkt'}, {'game': 'quiz'}, {'game': 'rush'}])
    for i in range(3): play(f'dash-mo{i}', f'Rival{i}', [{'game': 'mkt'}])
    d = D(b, 'dash-mb', mob=True, h=844); pg = d.pg
    W = lambda: pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth, document.getElementById('gc-scroll').scrollWidth, document.getElementById('gc-scroll').clientWidth]")
    sw, iw, ssw, scw = W()
    ok(sw <= iw + 1 and ssw <= scw + 1, f'mobile390: tidak ada overflow horizontal (halaman {sw}/{iw}, area gulir {ssw}/{scw})')
    out = pg.evaluate("(()=>{const w=innerWidth;return [...document.querySelectorAll('#gcp .gc-pnl,#gcp .gc-prof,#gcp .gc-recs,#gcp .gc-lb,#gcp .gc-m,#gcp .gc-a,#gcp .gc-r,#gcp .gc-h,#gcp .gc-claim')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left<-1||r.right>w+1)}).map(e=>e.className)})()")
    ok(not out, f'mobile390: semua panel/baris/tombol berada di dalam layar 390 px: {out[:4]}')
    sm = pg.evaluate("[...document.querySelectorAll('#gcp .gc-claim')].map(e=>Math.round(e.getBoundingClientRect().height))")
    ok(sm and min(sm) >= 32, f'mobile390: tombol Klaim cukup besar untuk disentuh (tinggi px: {sm})')
    x0 = d.st()['progress']['xp']; pg.tap('#gcc-d_mkt'); d.wait_toast('+15 xp', 6000); pg.wait_for_function("document.querySelector('#gc-msn .is-claimed')", timeout=6000)
    ok(len(d.acts('claim')) == 1 and d.st()['progress']['xp'] == x0 + 15, 'mobile390: ketuk Klaim (sentuhan) -> 1 permintaan, XP +15 sekali')
    pg.set_viewport_size({'width': 390, 'height': 2600}); pg.wait_for_timeout(250); d.shot('full'); pg.set_viewport_size({'width': 390, 'height': 844})
    sw, iw, ssw, scw = W(); ok(sw <= iw + 1 and ssw <= scw + 1, 'mobile390: tetap tanpa overflow setelah klaim')
    pg.tap('.gc-burger'); pg.wait_for_timeout(300); ok(pg.evaluate("document.getElementById('gcp').classList.contains('gc-dr')"), 'mobile390: menu samping (burger) tetap berfungsi'); d.shot('menu')
    d.clean('mobile390'); d.close()
    d = D(b, 'dash-mf', mob=True, off=True); sw, iw = d.pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth]"); ok(sw <= iw + 1 and d.n('#gcp .is-err') == 4, f'mobile390: keadaan galat (backend mati) muat tanpa overflow ({sw}/{iw})'); d.shot('error'); d.clean('mobile390/off'); d.close()

def t_long(b):
    # --- Gold sungguhan (±60-90 dtk, kendali keyboard) ---
    d = D(b, 'dash-lg1', name='Gito'); pg = d.pg; open_game(d, 'gold'); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-cd', timeout=9000)
    t0 = time.time(); keys = ['ArrowLeft', 'ArrowRight']; i = 0
    while time.time() - t0 < 90 and not pg.locator('.gx-ov-res').count():
        k = keys[i % 2]; pg.keyboard.down(k); pg.wait_for_timeout(350 + (i * 37) % 200); pg.keyboard.up(k); pg.wait_for_timeout(120); i += 1
    pg.wait_for_selector('.gx-sub.is-ok, .gx-sub.is-bad, .gx-sub.is-warn', timeout=25000); okv = pg.locator('.gx-sub.is-ok').count() == 1; t = d.txt('.gx-ov'); pg.wait_for_timeout(1500); s = d.st(); pr = s['progress'] or {}
    ok(okv and s['results'] == 1, f'long/gold: ronde nyata ({time.time()-t0:.0f} dtk) terverifikasi server, 1 hasil')
    ok(d.xp() == (pr.get('xp') or 0) == xp_in(t) and d.xp() > 0, f'long/gold: XP di dasbor ({d.xp()}) = XP server = XP di layar game (+{xp_in(t)})')
    ok(d.n('#gcc-d_gold') == 1 and d.n('#gcc-first_play') == 1 and 'gold hunter' in d.txt('#gc-hst') and 'kamu' in d.txt('#gc-lbb'), 'long/gold: misi Gold selesai (Klaim), First Play terbuka, riwayat + leaderboard terisi')
    _cells = [x.inner_text().lower() for x in pg.locator('.gc-rc').all()]
    rec = next((c for c in _cells if 'gold' in c), _cells[0] if _cells else '')   # v49: dicari dari nama, bukan indeks 0 ok(str(s['resultDocs'][0]['score']) in rec.replace('.', ''), f'long/gold: rekor Gold di dasbor = skor server ({s["resultDocs"][0]["score"]})'); leave_game(d); d.clean('long/gold'); d.close()
    # --- Gold dimanipulasi: skor klaim dinaikkan -> tidak ada efek apa pun di dasbor ---
    d = D(b, 'dash-lg2', name='Gina', plan={'submit': [{'mode': 'ok', 'tamper': True}]}); pg = d.pg; open_game(d, 'gold'); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-cd', timeout=9000)
    t0 = time.time(); i = 0
    while time.time() - t0 < 90 and not pg.locator('.gx-ov-res').count():
        k = keys[i % 2]; pg.keyboard.down(k); pg.wait_for_timeout(350 + (i * 37) % 200); pg.keyboard.up(k); pg.wait_for_timeout(120); i += 1
    pg.wait_for_selector('.gx-sub.is-bad', timeout=25000); pg.wait_for_timeout(1500); s = d.st()
    ok(s['results'] == 0 and s['ledger'] == 0 and d.xp() == 0 and d.n('#gcp .gc-claim') == 0 and 'gina' not in d.txt('#gc-lbb') and 'belum ada riwayat resmi' in d.txt('#gc-hst') and 'belum main' in d.txt('.gc-recs'), 'long/gold-dimanipulasi: skor dinaikkan klien -> ditolak; dasbor: XP 0, tanpa Klaim, tidak di leaderboard, tanpa riwayat, rekor "Belum main"')
    leave_game(d); d.clean('long/gold-dimanipulasi'); d.close()
    # --- Rush sungguhan (±35-60 dtk) ---
    d = D(b, 'dash-lr1', name='Rudi'); pg = d.pg; open_game(d, 'rush'); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-cd', timeout=9000)
    import random; rnd = random.Random(7); JS = "(()=>{const e=document.querySelector('.gx');const g=e&&e.__g;const t=g&&g.state&&g.state.target;return t&&t.shownAt!=null?t.cell:null})()"; t0 = time.time()
    while time.time() - t0 < 70 and not pg.locator('.gx-ov-res').count():
        c = pg.evaluate(JS)
        if c is None: pg.wait_for_timeout(35); continue
        pg.wait_for_timeout(rnd.randint(230, 480))
        if pg.evaluate(JS) == c:
            try: pg.click(f'.rr-c[data-c="{c}"]', timeout=800)
            except Exception: pass
        pg.wait_for_timeout(60)
    pg.wait_for_selector('.gx-sub.is-ok, .gx-sub.is-bad, .gx-sub.is-warn', timeout=25000); okv = pg.locator('.gx-sub.is-ok').count() == 1; t = d.txt('.gx-ov'); pg.wait_for_timeout(1500); s = d.st(); pr = s['progress'] or {}
    ok(okv and s['results'] == 1 and d.xp() == (pr.get('xp') or 0) == xp_in(t), f'long/rush: ronde nyata ({time.time()-t0:.0f} dtk) terverifikasi; XP dasbor ({d.xp()}) = XP server = XP game (+{xp_in(t)})')
    sc = s['resultDocs'][0]['score']; ok('reaction rush' in d.txt('#gc-hst') and str(sc) in d.txt('.gc-recs').replace('.', '') and (d.n('#gcc-d_rush') == (1 if sc >= 100 else 0)), f'long/rush: riwayat + rekor Rush = skor server ({sc}); misi "skor 100" = {"selesai" if sc >= 100 else "belum"} (dihitung server)'); leave_game(d); d.clean('long/rush'); d.close()

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
        try:
            for k, fn in (('fresh', t_fresh), ('data', t_data), ('claim', t_claim), ('loss', t_loss), ('tabs', t_tabs), ('void', t_void), ('games', t_games), ('fail', t_fail), ('user', t_user), ('lb', t_lb), ('mobile', t_mobile), ('long', t_long)):
                if k in ONLY: fn(b)
        finally:
            b.close(); srv.terminate()
    bad = [m for o, m in res if not o]; print(f'\nHASIL: {len(res)-len(bad)} lulus, {len(bad)} gagal')
    for m in bad: print('  GAGAL:', m)
    sys.exit(1 if bad else 0)
main()
