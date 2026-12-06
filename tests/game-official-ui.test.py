# Tes E2E BROWSER mode RESMI Game Center (Tahap 4). Jalankan dari root project: python3 tests/game-official-ui.test.py   (butuh node, playwright + chromium)
# Menjalankan game ASLI di Chromium -> fetch ke server uji (tests/helpers/gc-e2e-server.js) -> handler backend ASLI (netlify/functions/_impl/game.js)
# di atas Firestore & identitas TIRUAN. Gangguan (502, respons hilang, hang, token kedaluwarsa, hasil dimanipulasi) disuntik oleh server uji.
# BUKAN Netlify, BUKAN Firestore sungguhan, BUKAN Security Rules, BUKAN iPhone/WebView sungguhan. Hasil pada skenario waktu-nyata (Gold 60 dtk, Rush 30 dtk) bergantung pada kecepatan mesin uji.
# ONLY=quiz,market,session,token,off,gold,rush,mobile  (default: semua)
import json, os, random, re, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', 'gc', 'shots'); os.makedirs(SHOTS, exist_ok=True)
ONLY = set((os.environ.get('ONLY') or 'quiz,market,session,token,off,gold,rush,mobile').split(','))
res = []
def ok(c, m): res.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m, flush=True)

srv = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'helpers', 'gc-e2e-server.js'), '0'], stdout=subprocess.PIPE, text=True, cwd=ROOT)
port = int(srv.stdout.readline().split()[1]); BASE = f'http://127.0.0.1:{port}'
def ctl(**kw): urllib.request.urlopen(urllib.request.Request(BASE + '/__ctl', data=json.dumps(kw).encode(), headers={'Content-Type': 'application/json'}, method='POST')).read()
def state(uid): return json.loads(urllib.request.urlopen(BASE + '/__state?uid=' + uid).read())
def calls(st, act): return [e for e in st['log'] if e['action'] == act]

class Run:
    def __init__(s, b, name, uid, game, plan=None, tokenMode='ok', off=False, mob=False):
        s.name, s.uid, s.game, s.mob = name, uid, game, mob; s.errs, s.cons = [], []
        ctl(reset=True, user=uid, plan=plan or {}, tokenMode=tokenMode, off=off)
        s.ctx = b.new_context(viewport={'width': 390, 'height': 844} if mob else {'width': 1254, 'height': 900}, has_touch=mob, is_mobile=mob)
        s.pg = pg = s.ctx.new_page()
        pg.on('pageerror', lambda e: s.errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and s.cons.append(m.text))
        pg.goto(BASE + '/tests/gc/harness-official.html'); pg.wait_for_function('!!window.MSFX_GC'); pg.evaluate('MSFX_GC.open()')
        pg.wait_for_selector(f'.gc-card [data-play={game}]', timeout=8000); pg.click(f'.gc-card [data-play={game}]'); pg.wait_for_selector(f'.gx[data-g={game}]', timeout=8000)
    def settled(s):   # probe selesai (tombol Resmi aktif ATAU "Tidak tersedia")
        s.pg.wait_for_function("(()=>{const b=document.querySelector('[data-a=m-official]');return !!b&&!/Memeriksa/.test(b.textContent)})()", timeout=6000)
    def txt(s, sel='.gx-ov'): return s.pg.inner_text(sel).lower()      # inner_text mengikuti CSS text-transform (huruf besar) -> bandingkan huruf-kecil
    def shot(s, step): s.pg.screenshot(path=os.path.join(SHOTS, f'official-{"mobile" if s.mob else "desktop"}-{s.game}-{step}.png'))
    def st(s): return state(s.uid)
    def clean(s, tag): ok(not s.errs, f'{s.name}: tidak ada pageerror {s.errs[:2]}'); ok(not s.cons, f'{s.name}: tidak ada console.error {s.cons[:2]}')
    def close(s): s.ctx.close()
def xp_in(t):
    m = re.search(r'\+(\d[\d.]*) xp', t, re.I); return int(m.group(1).replace('.', '')) if m else 0

# ---------------- Market: alur singkat, dipakai untuk skenario gangguan ----------------
def mkt_pick(r, pick='NAIK', wait=1300):
    pg = r.pg; pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.mc-cv', timeout=9000); pg.wait_for_timeout(wait); pg.click(f'.mc-o[data-o={pick}]')

def t_market(b):
    # --- M1: jalur normal + status bertahap (LOKAL -> MENUNGGU -> RESMI) ---
    r = Run(b, 'market/normal', 'e2e-m0', 'mkt', plan={'submit': [{'mode': 'ok', 'delay': 1800}]}); pg = r.pg; r.settled()
    ok(r.txt('.gx-chip') == 'resmi' and pg.get_attribute('[data-a=m-official]', 'aria-checked') == 'true', 'market/normal: server siap -> mode RESMI terpilih otomatis, chip RESMI')
    ok('mulai skenario resmi' in r.txt('[data-a=start]') and 'simulasi' in r.txt() and 'hari ini: 0 / 300 xp' in r.txt('[data-gx-mnote]'), 'market/normal: layar awal Resmi: tombol "Mulai Skenario Resmi", label SIMULASI, kuota XP hari ini ditampilkan')
    r.shot('1-intro-resmi'); mkt_pick(r)
    pg.wait_for_selector('.gx-sub.is-pending', timeout=6000); t = r.txt()
    ok('menunggu verifikasi' in t and 'lokal' in t and not re.search(r'\+\d+ xp', t, re.I) and pg.locator('.gx-xp').count() == 0 and 'skor (menunggu server)' in t, 'market/normal: SEBELUM server menjawab -> "Menunggu verifikasi", skor berlabel menunggu, TIDAK ada XP yang tampil'); r.shot('2-menunggu')
    pg.wait_for_selector('.gx-sub.is-ok', timeout=25000); t = r.txt(); s = r.st(); pr = s['progress'] or {}
    ok('skor resmi terverifikasi' in t and 'skor resmi (diverifikasi server)' in t and 'simulasi' in t and 'hasil skenario' in t, 'market/normal: setelah verifikasi -> panel TERVERIFIKASI, skor resmi dari server, hasil skenario + label SIMULASI')
    ok(s['results'] == 1 and len(calls(s, 'session')) == 1 and len(calls(s, 'submit')) == 1 and s['sessions'] == 1, f'market/normal: server memproses tepat 1 sesi / 1 submit / 1 hasil ({s["sessions"]}/{len(calls(s,"submit"))}/{s["results"]})')
    xp = xp_in(t); ok(xp in (5, 20) and pr.get('xp') == xp and s['ledger'] == 1, f'market/normal: XP di layar (+{xp}) = XP di server ({pr.get("xp")}) = 1 baris ledger; XP bukan hitungan klien')
    ok(s['resultDocs'] and s['resultDocs'][0]['score'] == int(re.sub(r'\D', '', pg.inner_text('.gx-rs b') or '0')), 'market/normal: skor besar di layar = skor tersimpan di server (hasil hitung ulang server)'); r.shot('3-terverifikasi'); r.clean('x'); r.close()

    # --- M2: gagal sementara -> percobaan otomatis ke-2 berhasil ---
    r = Run(b, 'market/retry-otomatis', 'e2e-m1', 'mkt', plan={'submit': ['500', {'mode': 'ok', 'delay': 1800}]}); pg = r.pg; r.settled(); mkt_pick(r)   # percobaan 2 ditunda agar keadaan "Mencoba lagi" dapat diamati deterministik
    pg.wait_for_function("document.querySelector('.gx-sub')&&/Mencoba lagi \\(2\\/3\\)/.test(document.querySelector('.gx-sub').textContent)", timeout=8000)
    ok(True, 'market/retry-otomatis: 502 pada percobaan 1 -> panel menampilkan "Mencoba lagi (2/3)" (skor tetap LOKAL, tanpa XP)')
    pg.wait_for_selector('.gx-sub.is-ok', timeout=25000); s = r.st(); t = r.txt()
    ok(len(calls(s, 'submit')) == 2 and s['results'] == 1 and s['ledger'] == 1 and (s['progress'] or {}).get('xp') == xp_in(t), f'market/retry-otomatis: 2 permintaan submit, 1 hasil, 1 ledger, XP sekali ({(s["progress"] or {}).get("xp")})'); r.clean('x'); r.close()

    # --- M3: semua percobaan gagal -> panel galat + "Kirim ulang" (klik berulang cepat) ---
    r = Run(b, 'market/gagal-kirim', 'e2e-m2', 'mkt', plan={'submit': ['500', '500', '500', 'ok']}); pg = r.pg; r.settled(); mkt_pick(r)
    pg.wait_for_selector('.gx-sub.is-warn', timeout=15000); t = r.txt(); s = r.st()
    ok('belum terkirim' in t and 'belum tersimpan sebagai skor resmi' in t and not re.search(r'\+\d+ xp', t, re.I) and pg.locator('[data-a=retry]').count() == 1 and s['results'] == 0 and s['ledger'] == 0 and 'skor (belum terkirim)' in t and 'menunggu' not in t.split('belum terkirim')[0], 'market/gagal-kirim: 3 percobaan gagal -> panel "Belum terkirim", label skor ikut berubah (bukan "menunggu server"), jelas BUKAN skor resmi, tanpa XP, tombol Kirim ulang; server: 0 hasil, 0 ledger'); r.shot('4-gagal-kirim')
    n0 = len(calls(s, 'submit')); pg.evaluate("(()=>{const o=document.querySelector('.gx-ov');for(let i=0;i<8;i++){const b=o.querySelector('[data-a=retry]');if(b)b.click()}})()")
    pg.wait_for_selector('.gx-sub.is-ok', timeout=25000); s = r.st()
    ok(n0 == 3 and len(calls(s, 'submit')) == 4 and s['results'] == 1 and s['ledger'] == 1, f'market/gagal-kirim: 8x klik "Kirim ulang" cepat -> tepat 1 permintaan tambahan (total {len(calls(s,"submit"))}), 1 hasil, 1 ledger')
    r.clean('x'); r.close()

    # --- M4: respons hilang (server sudah memproses) -> kirim ulang -> TIDAK ada XP ganda ---
    r = Run(b, 'market/respons-hilang', 'e2e-m3', 'mkt', plan={'submit': ['drop', 'ok']}); pg = r.pg; r.settled(); mkt_pick(r)
    pg.wait_for_selector('.gx-sub.is-ok', timeout=25000); s = r.st(); t = r.txt(); sub = calls(s, 'submit'); pr = s['progress'] or {}
    ok(len(sub) == 2 and sub[0].get('dropped') and sub[0].get('st') == 'verified' and sub[1].get('dup') is True, f'market/respons-hilang: percobaan 1 diproses server tapi responsnya hilang; percobaan 2 dijawab sebagai duplikat (dup={sub[1].get("dup")})')
    ok('sudah pernah diproses' in t and s['results'] == 1 and s['ledger'] == 1 and pr.get('xp') == xp_in(t) and xp_in(t) in (5, 20), f'market/respons-hilang: XP hanya SEKALI (+{xp_in(t)} = XP server {pr.get("xp")}), 1 hasil, 1 ledger; UI memberi tahu "sudah pernah diproses"'); r.clean('x'); r.close()

    # --- M5: pemain menutup game saat menunggu server -> tidak ada galat, server tetap memproses sekali ---
    r = Run(b, 'market/tutup-saat-menunggu', 'e2e-m4', 'mkt', plan={'submit': [{'mode': 'ok', 'delay': 2200}]}); pg = r.pg; r.settled(); mkt_pick(r)
    pg.wait_for_selector('.gx-sub.is-pending', timeout=6000); pg.click('.gx-ov [data-a=exit]'); pg.wait_for_timeout(300)
    ok(pg.locator('.gx').count() == 0, 'market/tutup-saat-menunggu: game ditutup saat menunggu verifikasi')
    pg.wait_for_timeout(3500); s = r.st()
    ok(s['results'] == 1 and pg.locator('.gx').count() == 0 and pg.locator('.gx-sub').count() == 0, 'market/tutup-saat-menunggu: jawaban terlambat tidak menggambar apa pun di layar; server tetap memproses 1 hasil')
    pg.click('.gc-card [data-play=mkt]'); pg.wait_for_selector('.gx[data-g=mkt]'); r.settled(); ok(pg.locator('.gx-sub').count() == 0 and 'mulai skenario resmi' in r.txt('[data-a=start]'), 'market/tutup-saat-menunggu: membuka game lagi -> layar awal bersih (tanpa sisa panel lama)')
    r.clean('x'); r.close()


def t_session(b):
    # --- S1: sesi gagal (502) -> kartu galat -> "Coba lagi" berhasil -> main sampai terverifikasi ---
    r = Run(b, 'sesi/502-lalu-ulang', 'e2e-s1', 'mkt', plan={'session': ['500', 'ok']}); pg = r.pg; r.settled(); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-wait [data-a=practice]', timeout=8000); t = r.txt()
    ok('mode resmi belum bisa dimulai' in t and 'server sedang sibuk' in t and 'belum ada hasil yang dikirim' in t and pg.locator('[data-a=retry]').count() == 1 and pg.locator('[data-a=practice]').count() == 1 and pg.locator('[data-a=back]').count() == 1, 'sesi/502: kartu galat jelas (tanpa istilah teknis) + Coba lagi / Main Latihan / Kembali; tidak ada hasil terkirim'); r.shot('5-sesi-gagal')
    ok(len(calls(r.st(), 'submit')) == 0 and r.st()['sessions'] == 0, 'sesi/502: tidak ada submit, tidak ada sesi tercatat di server')
    pg.click('[data-a=retry]'); pg.wait_for_selector('.mc-cv', timeout=9000); pg.wait_for_timeout(1300); pg.click('.mc-o[data-o=NAIK]'); pg.wait_for_selector('.gx-sub.is-ok', timeout=25000)
    s = r.st(); ok(len(calls(s, 'session')) == 2 and s['sessions'] == 1 and s['results'] == 1, 'sesi/502: "Coba lagi" -> sesi dibuat, main, terverifikasi (2 panggilan sesi, 1 sesi tercatat, 1 hasil)'); r.clean('x'); r.close()

    # --- S2: sesi gagal -> "Main Latihan (lokal)" -> murni lokal, tidak ada submit ---
    r = Run(b, 'sesi/ke-latihan', 'e2e-s2', 'mkt', plan={'session': ['500']}); pg = r.pg; r.settled(); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-wait [data-a=practice]', timeout=8000); pg.click('[data-a=practice]')
    pg.wait_for_selector('.mc-s', timeout=5000); ok(r.txt('.gx-chip') == 'lokal', 'sesi/ke-latihan: "Main Latihan" -> chip LOKAL, daftar skenario latihan')
    pg.click('.mc-s[data-id="s1"]'); pg.wait_for_selector('.mc-cv'); pg.wait_for_timeout(500); pg.click('.mc-o[data-o=NAIK]'); pg.wait_for_selector('.mc-res', state='visible', timeout=12000); s = r.st()
    ok(pg.locator('.gx-sub').count() == 0 and len(calls(s, 'submit')) == 0 and s['results'] == 0 and s['ledger'] == 0, 'sesi/ke-latihan: selesai main latihan -> tidak ada panel resmi, 0 submit, 0 hasil, 0 XP (murni lokal)'); r.clean('x'); r.close()

    # --- S3: sesi macet (tidak dijawab) -> batas waktu klien -> kartu "terlalu lama" -> coba lagi berhasil ---
    r = Run(b, 'sesi/timeout', 'e2e-s3', 'mkt', plan={'session': ['hang', 'ok']}); pg = r.pg; r.settled(); t0 = time.time(); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-wait [data-a=retry]', timeout=16000); dt = time.time() - t0
    ok(9 <= dt <= 13 and 'terlalu lama merespons' in r.txt(), f'sesi/timeout: server tidak menjawab -> klien berhenti menunggu setelah ~10 dtk ({dt:.1f} dtk) dan menampilkan "terlalu lama merespons" + Coba lagi')
    pg.click('[data-a=retry]'); pg.wait_for_selector('.mc-cv', timeout=9000); ok(True, 'sesi/timeout: Coba lagi -> sesi dibuat dan game berjalan'); r.clean('x'); r.close()

    # --- S4: 429 (batas penggunaan) & 403 (tidak diizinkan) pada sesi; 410 (kedaluwarsa) pada submit ---
    r = Run(b, 'sesi/429', 'e2e-s4', 'mkt', plan={'session': [{'mode': 'json', 'status': 429, 'json': {'ok': False, 'code': 'rate_limited', 'error': 'Terlalu banyak sesi. Coba lagi sebentar.'}}]}); pg = r.pg; r.settled(); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-wait [data-a=practice]', timeout=8000)
    ok('terlalu banyak sesi' in r.txt() and pg.locator('[data-a=retry]').count() == 1, 'sesi/429: pesan ramah dari server tampil, tombol Coba lagi tersedia'); r.close()
    r = Run(b, 'sesi/403', 'e2e-s5', 'mkt', plan={'session': [{'mode': 'json', 'status': 403, 'json': {'ok': False, 'code': 'not_member', 'error': 'detail internal rahasia'}}]}); pg = r.pg; r.settled(); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-wait [data-a=practice]', timeout=8000)
    ok('belum diizinkan' in r.txt() and 'rahasia' not in r.txt() and pg.locator('[data-a=retry]').count() == 0, 'sesi/403: pesan baku (detail server tidak dibocorkan ke layar), TANPA tombol Coba lagi (bukan galat sementara)'); r.close()
    r = Run(b, 'submit/410', 'e2e-s6', 'mkt', plan={'submit': [{'mode': 'json', 'status': 410, 'json': {'ok': False, 'code': 'expired', 'error': 'x'}}]}); pg = r.pg; r.settled(); mkt_pick(r); pg.wait_for_selector('.gx-sub.is-warn', timeout=10000); t = r.txt(); s = r.st()
    ok('sesi kedaluwarsa' in t and pg.locator('[data-a=retry]').count() == 0 and len(calls(s, 'submit')) == 1 and 'skor tidak resmi' in t and not re.search(r'\+\d+ xp', t, re.I), 'submit/410: sesi kedaluwarsa -> panel jelas, TANPA Kirim ulang (sia-sia), tidak diulang otomatis, tanpa XP'); r.clean('x'); r.close()

def t_token(b):
    # --- T1: token kedaluwarsa -> klien menyegarkan token SEKALI per panggilan lalu berhasil (probe, sesi, submit) ---
    r = Run(b, 'token/kedaluwarsa', 'e2e-t1', 'mkt', tokenMode='expired-first'); pg = r.pg; r.settled(); mkt_pick(r); pg.wait_for_selector('.gx-sub.is-ok', timeout=25000); s = r.st()
    exp = [e for e in s['log'] if e['status'] == 401 and e.get('code') == 'token_expired']; forced = [t for t in s['tok'] if t['force']]
    ok(len(exp) >= 3 and len(forced) >= 3 and s['results'] == 1, f'token/kedaluwarsa: server menolak token lama (401 token_expired x{len(exp)}), klien meminta token baru (x{len(forced)}) dan mengulang -> tetap terverifikasi, 1 hasil'); r.clean('x'); r.close()
    # --- T2: token tidak bisa diperbarui -> mode Resmi tidak ditawarkan, bukan error mentah; latihan tetap bisa ---
    r = Run(b, 'token/mati', 'e2e-t2', 'mkt', tokenMode='dead'); pg = r.pg; r.settled(); t = r.txt()
    ok(pg.is_disabled('[data-a=m-official]') and 'tidak tersedia' in t and r.txt('.gx-chip') == 'lokal' and 'sesi login berakhir' in r.txt('[data-gx-mnote]') and 'kamu tetap bisa berlatih' in r.txt('[data-gx-mnote]'), 'token/mati: Resmi nonaktif ("Tidak tersedia"), chip LOKAL, pesan "Sesi login berakhir… tetap bisa berlatih"')
    pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.mc-s', timeout=5000); s = r.st(); ok(len(calls(s, 'session')) == 0 and len(calls(s, 'submit')) == 0, 'token/mati: Mulai -> langsung mode latihan, 0 panggilan sesi/submit'); r.shot('6-token-mati'); r.clean('x'); r.close()

def t_off(b):
    r = Run(b, 'backend-mati', 'e2e-o1', 'mkt', off=True); pg = r.pg; r.settled(); t = r.txt()
    ok(pg.is_disabled('[data-a=m-official]') and 'tidak tersedia' in t and r.txt('.gx-chip') == 'lokal' and 'mode resmi sedang tidak tersedia' in r.txt('[data-gx-mnote]'), 'backend-mati: fungsi belum terpasang (404) -> Resmi "Tidak tersedia", chip LOKAL, pesan jelas; TIDAK berpura-pura tersimpan'); r.shot('7-backend-mati')
    pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.mc-s', timeout=5000); pg.click('.mc-s[data-id="s1"]'); pg.wait_for_selector('.mc-cv'); pg.wait_for_timeout(500); pg.click('.mc-o[data-o=NAIK]'); pg.wait_for_selector('.mc-res', state='visible', timeout=12000); s = r.st()
    ok(set(e['action'] for e in s['log']) <= {'progress', 'results', 'board'} and pg.locator('.gx-sub').count() == 0, 'backend-mati: bermain latihan sampai selesai -> hanya pemuatan dasbor (progress/results/board, semua ditolak 404) yang pernah dikirim; tidak ada sesi/submit; tidak ada panel resmi'); r.clean('x'); r.close()
    # server ada tetapi dinonaktifkan lewat GC_OFFICIAL (503 disabled): sama, pesan khusus
    r = Run(b, 'backend-nonaktif', 'e2e-o2', 'mkt', plan={'progress': [{'mode': 'json', 'status': 503, 'json': {'ok': False, 'code': 'disabled', 'error': 'Game resmi sedang dinonaktifkan. Mode latihan tetap tersedia.'}}]}); pg = r.pg; r.settled()
    ok(pg.is_disabled('[data-a=m-official]') and r.txt('.gx-chip') == 'lokal' and 'tidak tersedia' in r.txt('[data-gx-mnote]'), 'backend-nonaktif: saklar GC_OFFICIAL (503 disabled) -> Resmi nonaktif, latihan tetap bisa'); r.clean('x'); r.close()

# ---------------- Kuis ----------------
def quiz_play(r, n=10, wait=1100):
    pg = r.pg; pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.tq-q', timeout=9000)
    for i in range(n):
        pg.wait_for_timeout(wait); pg.click(f'.tq-o[data-i="{i % 4}"]'); pg.wait_for_selector('[data-next]', timeout=3000)
        if i == 0: r.fb1 = r.txt('.tq-fb'); r.mark1 = pg.locator('.tq-o.is-ok').count() + pg.locator('.tq-o.is-bad').count()
        pg.click('[data-next]')

def t_quiz(b):
    r = Run(b, 'kuis/terverifikasi', 'e2e-q1', 'quiz', plan={'submit': [{'mode': 'ok', 'delay': 1500}]}); pg = r.pg; bodies = []
    def cap(rs):
        try:
            if '/functions/game' in rs.url: bodies.append((json.loads(rs.request.post_data or '{}').get('action'), rs.text()))
        except Exception: pass
    pg.on('response', cap); r.settled()
    ok(r.txt('.gx-chip') == 'resmi' and 'kunci jawaban ada di server' in r.txt('[data-gx-note]'), 'kuis/terverifikasi: mode Resmi terpilih; catatan menjelaskan kunci jawaban ada di server & tanpa umpan balik per soal'); r.shot('1-intro-resmi')
    quiz_play(r)
    ses = [json.loads(t) for a, t in bodies if a == 'session']; qs = ses[0]['challenge']['questions'] if ses else []
    def allkeys(o):
        if isinstance(o, dict): return set(o.keys()).union(*[allkeys(v) for v in o.values()]) if o else set()
        if isinstance(o, list): return set().union(*[allkeys(v) for v in o]) if o else set()
        return set()
    bad = allkeys(ses) & {'ans', 'a', 'answer', 'why', 'key', 'keys', 'correct', 'ok', 'review'} - {'ok'}
    ok(len(qs) == 10 and all(set(q.keys()) <= {'id', 'cat', 'catName', 'q', 'opts'} for q in qs) and not bad, f'kuis/terverifikasi: respons sesi berisi 10 soal TANPA kunci jawaban / pembahasan (kunci JSON hanya id, kategori, soal, pilihan; terlarang ditemukan: {sorted(bad)})')
    ok('jawaban dicatat' in r.fb1 and r.mark1 == 0, 'kuis/terverifikasi: setelah menjawab TIDAK ada benar/salah (tidak ada kunci di perangkat) — hanya "Jawaban dicatat"')
    pg.wait_for_selector('.gx-sub.is-pending, .gx-sub.is-ok', timeout=8000)
    pg.wait_for_selector('.gx-sub.is-ok', timeout=15000); t = r.txt(); s = r.st(); pr = s['progress'] or {}
    n = int(re.search(r'benar\s+(\d+) dari 10', t).group(1)); exp = n * 4 + (10 if n == 10 else 0)
    ok(xp_in(t) == exp == (pr.get('xp') or 0) and s['results'] == 1 and s['ledger'] == (1 if exp > 0 else 0), f'kuis/terverifikasi: benar {n}/10 -> XP {exp} = XP di layar = XP di server ({pr.get("xp")}); 1 hasil; ledger {s["ledger"]}')
    ok('skor resmi (diverifikasi server)' in t and pg.locator('.tq-sum li').count() == 10 and 'jawaban benar:' in t, 'kuis/terverifikasi: skor resmi + pembahasan 10 soal baru muncul SETELAH server menilai'); r.shot('3-terverifikasi')
    ok(s['resultDocs'] and str(s['resultDocs'][0]['score']) in re.sub(r'[.\s]', '', pg.inner_text('.gx-rs b')), 'kuis/terverifikasi: skor besar di layar = skor hitungan server')
    pg.click('.gx-ov [data-a=again]'); pg.wait_for_function("document.querySelector('.gx-ov').hidden", timeout=9000); ok(pg.locator('.gx-sub').count() == 0 and len(calls(r.st(), 'session')) == 2 and r.st()['sessions'] == 1, 'kuis/terverifikasi: "Ulangi Kuis" -> sesi BARU dibuat (2 panggilan sesi; dokumen sesi baru ditulis hanya saat submit = 1), layar hasil lama bersih'); r.clean('x'); r.close()

    # tidak lolos verifikasi (klien dimanipulasi) -> tidak ada skor resmi / XP
    r = Run(b, 'kuis/tidak-terverifikasi', 'e2e-q2', 'quiz', plan={'submit': [{'mode': 'ok', 'tamper': True}]}); pg = r.pg; r.settled(); quiz_play(r)
    pg.wait_for_selector('.gx-sub.is-bad', timeout=15000); t = r.txt(); s = r.st(); sd = s['sessionDocs']
    ok('tidak dapat diverifikasi' in t and 'tidak dihitung' in t and not re.search(r'\+\d+ xp', t, re.I) and 'skor tidak resmi' in t and pg.locator('.gx-xp').count() == 0, 'kuis/tidak-terverifikasi: hasil dimanipulasi -> panel "Tidak dapat diverifikasi", skor "tidak resmi", tanpa XP'); r.shot('4-tidak-terverifikasi')
    ok(s['results'] == 0 and s['ledger'] == 0 and not (s['progress'] or {}).get('xp') and len(sd) == 1 and sd[0]['st'] == 'unverified' and sd[0]['rc'], f'kuis/tidak-terverifikasi: server: 0 hasil resmi, 0 ledger, XP 0; sesi dicatat "unverified" (alasan internal: {sd[0]["rc"] if sd else None})')
    pg.click('.gx-ov [data-a=again]'); pg.wait_for_function("document.querySelector('.gx-ov').hidden", timeout=9000); ok(len(calls(r.st(), 'session')) == 2, 'kuis/tidak-terverifikasi: sesi lama sudah terpakai; "Ulangi" membuat sesi baru (2 panggilan sesi)'); r.clean('x'); r.close()

def t_mobile(b):
    r = Run(b, 'mobile/kuis', 'e2e-q3', 'quiz', mob=True, plan={'submit': [{'mode': 'ok', 'delay': 1500}]}); pg = r.pg; r.settled(); r.shot('1-intro-resmi')
    W = lambda: pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    sw, iw = W(); inside = pg.evaluate("(()=>{const w=innerWidth;return [...document.querySelectorAll('.gx-mode .gx-mb,.gx-chip,[data-a=start]')].every(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=-1&&r.right<=w+1})})()")
    ok(sw <= iw + 1 and inside, f'mobile/kuis: layar awal (toggle Resmi/Latihan, chip, tombol) muat lebar 390 tanpa overflow ({sw}/{iw})')
    quiz_play(r); pg.wait_for_selector('.gx-sub.is-pending', timeout=8000); r.shot('2-menunggu'); pg.wait_for_selector('.gx-sub.is-ok', timeout=15000); r.shot('3-terverifikasi')
    sw, iw = W(); inside = pg.evaluate("(()=>{const w=innerWidth,e=document.querySelector('.gx-sub'),r=e.getBoundingClientRect();return r.left>=0&&r.right<=w+1&&r.width>200})()")
    ok(sw <= iw + 1 and inside, f'mobile/kuis: panel status resmi muat di layar 390 px tanpa overflow horizontal ({sw}/{iw})'); r.clean('x'); r.close()

def t_mobile_market(b):
    r = Run(b, 'mobile/market', 'e2e-m9', 'mkt', mob=True, plan={'submit': [{'mode': 'ok', 'delay': 1500}]}); pg = r.pg; r.settled(); r.shot('1-intro-resmi'); mkt_pick(r)
    pg.wait_for_selector('.gx-sub.is-pending', timeout=8000); r.shot('2-menunggu'); pg.wait_for_selector('.gx-sub.is-ok', timeout=25000); r.shot('3-terverifikasi')
    sw, iw = pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth]"); inside = pg.evaluate("(()=>{const w=innerWidth,r=document.querySelector('.gx-sub').getBoundingClientRect();return r.left>=0&&r.right<=w+1&&r.width>200})()")
    ok(sw <= iw + 1 and inside and 'skor resmi terverifikasi' in r.txt(), f'mobile/market: kartu hasil resmi (grafik SIMULASI + panel status) muat di 390 px tanpa overflow ({sw}/{iw})'); r.clean('x'); r.close()

# ---------------- Gold & Rush (waktu nyata) ----------------
def t_gold(b, tamper=False):
    nm = 'gold/' + ('dimanipulasi' if tamper else 'terverifikasi'); uid = 'e2e-g2' if tamper else 'e2e-g1'
    r = Run(b, nm, uid, 'gold', plan={'submit': [{'mode': 'ok', 'tamper': tamper}]}); pg = r.pg; r.settled()
    ok(r.txt('.gx-chip') == 'resmi', nm + ': mode Resmi terpilih (chip RESMI)'); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-cd', timeout=9000)
    t0 = time.time(); keys = ['ArrowLeft', 'ArrowRight']; i = 0
    while time.time() - t0 < 85 and not pg.locator('.gx-ov-res').count():
        k = keys[i % 2]; pg.keyboard.down(k); pg.wait_for_timeout(350 + (i * 37) % 200); pg.keyboard.up(k); pg.wait_for_timeout(120); i += 1
    ok(pg.locator('.gx-ov-res').count() == 1, f'{nm}: ronde selesai ({time.time()-t0:.0f} dtk, kendali keyboard)'); r.shot('1-hasil')
    pg.wait_for_selector('.gx-sub.is-ok, .gx-sub.is-bad, .gx-sub.is-warn', timeout=20000); t = r.txt(); s = r.st(); pr = s['progress'] or {}; sub = calls(s, 'submit')
    if not tamper:
        ok(pg.locator('.gx-sub.is-ok').count() == 1 and 'skor resmi terverifikasi' in t and s['results'] == 1, f'{nm}: server memutar ulang log permainan -> terverifikasi (trust tinggi), 1 hasil')
        sc = s['resultDocs'][0]['score'] if s['resultDocs'] else None; local = int(re.sub(r'\D', '', pg.inner_text('.gx-rs b')) or '0')
        ok(sc is not None and sc == local, f'{nm}: skor di layar ({local}) = skor hasil putar-ulang server ({sc})')
        won = pg.locator('.gx-rt.is-won').count() == 1; exp = None if sc is None else min(60, sc // 20) + (10 if won else 0)
        ok(exp is not None and xp_in(t) == exp == (pr.get('xp') or 0), f'{nm}: XP di layar (+{xp_in(t)}) = XP server ({pr.get("xp")}) = min(60, skor {sc}/20) + {"10 (menang)" if won else "0 (kalah)"} = {exp}')
    else:
        ok(pg.locator('.gx-sub.is-bad').count() == 1 and 'tidak dapat diverifikasi' in t and not re.search(r'\+\d+ xp', t, re.I) and s['results'] == 0 and s['ledger'] == 0, f'{nm}: skor klaim dinaikkan +5000 -> server menolak (tidak terverifikasi), 0 hasil, 0 XP; alasan: {s["sessionDocs"][0]["rc"] if s["sessionDocs"] else None}')
    r.clean('x'); r.close()

def t_rush(b):
    nm = 'rush/terverifikasi'; r = Run(b, nm, 'e2e-r1', 'rush'); pg = r.pg; r.settled(); pg.click('.gx-ov [data-a=start]'); pg.wait_for_selector('.gx-cd', timeout=9000)
    t0 = time.time(); rnd = random.Random(7); JS = "(()=>{const e=document.querySelector('.gx');const g=e&&e.__g;const t=g&&g.state&&g.state.target;return t&&t.shownAt!=null?t.cell:null})()"
    while time.time() - t0 < 60 and not pg.locator('.gx-ov-res').count():
        c = pg.evaluate(JS)
        if c is None: pg.wait_for_timeout(35); continue
        pg.wait_for_timeout(rnd.randint(230, 480))
        if pg.evaluate(JS) == c:
            try: pg.click(f'.rr-c[data-c="{c}"]', timeout=800)
            except Exception: pass
        pg.wait_for_timeout(60)
    ok(pg.locator('.gx-ov-res').count() == 1, f'{nm}: pertandingan 30 dtk selesai ({time.time()-t0:.0f} dtk)'); r.shot('1-hasil')
    pg.wait_for_selector('.gx-sub.is-ok, .gx-sub.is-bad, .gx-sub.is-warn', timeout=20000); t = r.txt(); s = r.st(); pr = s['progress'] or {}
    ok(pg.locator('.gx-sub.is-ok').count() == 1 and s['results'] == 1, f'{nm}: log kejadian diperiksa server -> terverifikasi, 1 hasil')
    ok('kepercayaan verifikasi: rendah' in t and 'diukur di perangkatmu' in t, f'{nm}: UI JUJUR — kepercayaan "Rendah" karena waktu reaksi diukur di perangkat')
    sc = s['resultDocs'][0]['score'] if s['resultDocs'] else None
    ok(sc is not None and xp_in(t) == (pr.get('xp') or 0) == min(50, sc // 60), f'{nm}: XP di layar (+{xp_in(t)}) = XP server ({pr.get("xp")}) = min(50, skor {sc}/60)'); r.clean('x'); r.close()

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
        try:
            if 'market' in ONLY: t_market(b)
            if 'session' in ONLY: t_session(b)
            if 'token' in ONLY: t_token(b)
            if 'off' in ONLY: t_off(b)
            if 'quiz' in ONLY: t_quiz(b)
            if 'mobile' in ONLY: t_mobile(b); t_mobile_market(b)
            if 'gold' in ONLY: t_gold(b); t_gold(b, tamper=True)
            if 'rush' in ONLY: t_rush(b)
        finally:
            b.close(); srv.terminate()
    bad = [m for o, m in res if not o]; print(f'\nHASIL: {len(res)-len(bad)} lulus, {len(bad)} gagal')
    for m in bad: print('  GAGAL:', m)
    sys.exit(1 if bad else 0)
main()
