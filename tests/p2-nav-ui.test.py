# Uji NAVIGASI TERPADU + protokol identity bridge di sisi Community (Phase 2).
#
# index.html ASLI dimuat di Chromium dengan harness chat yang sudah ada
# (Firestore tiruan + stub Firebase + rute Playwright). Yang diuji:
#   - TAHAP 2: Pribadi · Room · Terminal, dan Story/Member/Store/Profile utuh
#   - perpindahan antar bagian tanpa reload penuh
#   - TAHAP 8 butir 3: member tanpa izin -> iframe Terminal TIDAK dimuat
#   - TAHAP 8 butir 4: member dengan izin -> iframe dimuat + sesi dikirim
#   - protokol postMessage: permintaan sesi, token Community, keluar
#   - pemeriksaan origin pada pesan masuk
#
# YANG TIDAK DIUJI DI SINI, dan sengaja: halaman Terminal Pro2 yang
# SEBENARNYA tidak dimuat. Rute Playwright menggantinya dengan halaman stub
# kecil yang bicara protokol yang sama. Alasannya: Terminal memakai Firebase
# compat SDK dari CDN yang di-stub harness ini hanya untuk SDK modular, jadi
# memuat halaman aslinya akan menguji stub, bukan integrasi. Sisi Terminal
# diuji terpisah (syntax-check, role-auth, bridge-token), dan alur
# end-to-end sungguhan ditandai BLOCKED di docs/TEST-REPORT-P2.md.
#
# Jalankan: python3 tests/p2-nav-ui.test.py
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import chatfs as C
from chatfs import CP, UID, NAMES
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
def B(pw): return pw.chromium.launch(args=C.CHROME_ARGS)

# Halaman stub yang menggantikan /terminal/index.html. Bicara protokol yang
# sama seperti Terminal sungguhan, dan mencatat apa yang diterimanya.
TERM_STUB = """<!doctype html><html><head><meta charset="utf-8"><title>STUB Terminal</title></head>
<body><div id="log">stub</div><script>
  window.__got = [];
  addEventListener('message', function (ev) {
    if (ev.origin !== location.origin) { window.__got.push({ bad_origin: ev.origin }); return; }
    window.__got.push(ev.data);
    document.getElementById('log').textContent = JSON.stringify(window.__got);
  });
  parent.postMessage({ type: 'MSFX_TP2_REQ_SESSION' }, location.origin);
  window.reqCtoken  = function () { parent.postMessage({ type: 'MSFX_TP2_REQ_CTOKEN' }, location.origin); };
  window.reqSignout = function () { parent.postMessage({ type: 'MSFX_TP2_REQ_SIGNOUT' }, location.origin); };
</script></body></html>"""

OK_SESSION = {
    'ok': True, 'customToken': 'CT-fixture-aaaa', 'expiresIn': 300,
    'terminalUid': 'c_' + UID['me'], 'role': 'vip', 'roleLabel': 'VIP',
    'communityRole': 'VIP', 'features': {'market_data': True, 'ai_auto_signal': True, 'admin_panel': False},
    'openAccess': False, 'accessNote': None,
}
DENY_MEMBER = {
    'ok': False, 'code': 'tier_too_low',
    'error': 'MSFX Terminal Pro2 tersedia untuk member VIP, PRIORITY, dan staf MSFX. Role Anda saat ini: MEMBER.',
    'communityRole': 'MEMBER',
}

def wire(p, session=None, status=200):
    """Pasang rute khusus SETELAH halaman dimuat (rute terakhir menang)."""
    calls = []
    def r_session(route):
        try: body = route.request.post_data or ''
        except Exception: body = ''
        calls.append({'auth': route.request.headers.get('authorization', ''), 'body': body,
                      'method': route.request.method})
        route.fulfill(status=status, content_type='application/json',
                      body=json.dumps(session if session is not None else OK_SESSION))
    p.pg.route('**/functions/terminal-session', r_session)
    p.pg.route('**/terminal/index.html', lambda route: route.fulfill(
        status=200, content_type='text/html; charset=utf-8', body=TERM_STUB))
    return calls

def labels(pg):
    # Lencana belum-dibaca (#nbc) ikut di dalam tombol Pribadi, jadi teksnya
    # dibuang dulu — yang diuji di sini nama tabnya, bukan jumlah pesan.
    return pg.eval_on_selector_all('#bnav button', '''b=>b.map(x=>{
        const c=x.cloneNode(true); c.querySelectorAll('.nb').forEach(n=>n.remove());
        return c.textContent.trim();
    })''')

ACTIVE_JS = '''e=>e.map(x=>{
    const c=x.cloneNode(true); c.querySelectorAll('.nb').forEach(n=>n.remove());
    return c.textContent.trim();
})'''

def state(pg):
    return pg.evaluate("()=>{const a=document.getElementById('v-app');return {tab:a.dataset.tab,seg:a.dataset.seg}}")

def frame_count(pg):
    return pg.eval_on_selector_all('#t-terminal iframe', 'e=>e.length')


def main():
    with sync_playwright() as pw:
        b = B(pw)
        # ──────────────────────────────────────────── A. struktur navigasi ──
        print('\n--- A. struktur navigasi (TAHAP 2) ---')
        p = CP(env, b, UID['me'], 'VIP', NAMES['me'], w=1280, h=900, seed=C.world())
        pg = p.pg
        ok(labels(pg) == ['Pribadi', 'Room', 'Terminal', 'Stories', 'Members', 'Store', 'Profile'],
           f'nav: Pribadi · Room · Terminal · Stories · Members · Store · Profile {labels(pg)}')
        ok(pg.eval_on_selector_all('#bnav [data-tab]', 'e=>e.map(x=>x.dataset.tab+":"+(x.dataset.nseg||""))')
           == ['chats:dm', 'chats:room', 'terminal:', 'stories:', 'members:', 'store:', 'profile:'],
           'nav: Pribadi/Room memakai data-seg yang sudah ada (chats:dm / chats:room)')
        ok(pg.is_visible('#bnav [data-tab=store]') and pg.is_visible('#bnav [data-tab=profile]'),
           'nav: tab lama Store & Profile tidak hilang')

        # satu tombol aktif saja
        pg.click('#bnav [data-tab=chats][data-nseg=room]'); pg.wait_for_timeout(300)
        on = pg.eval_on_selector_all('#bnav button.on', ACTIVE_JS)
        ok(on == ['Room'], f'nav: hanya SATU tombol aktif saat Room dipilih {on}')
        ok(state(pg) == {'tab': 'chats', 'seg': 'room'}, f'nav: Room -> data-seg=room {state(pg)}')

        pg.click('#bnav [data-tab=chats][data-nseg=dm]'); pg.wait_for_timeout(300)
        on = pg.eval_on_selector_all('#bnav button.on', ACTIVE_JS)
        ok(on == ['Pribadi'], f'nav: hanya SATU tombol aktif saat Pribadi dipilih {on}')
        ok(state(pg) == {'tab': 'chats', 'seg': 'dm'} and pg.is_visible('#t-chats'),
           'nav: Pribadi -> data-seg=dm dan panel chat pribadi tampil')

        # ─────────────────────────────── B. tanpa reload penuh (TAHAP 2) ──
        print('\n--- B. perpindahan tanpa reload penuh ---')
        pg.evaluate("()=>{window.__navmark='utuh'}")
        wire(p)   # izinkan tab Terminal
        for sel in ['#bnav [data-tab=stories]', '#bnav [data-tab=members]',
                    '#bnav [data-tab=terminal]', '#bnav [data-tab=chats][data-nseg=room]',
                    '#bnav [data-tab=profile]', '#bnav [data-tab=chats][data-nseg=dm]']:
            pg.click(sel); pg.wait_for_timeout(350)
        ok(pg.evaluate("()=>window.__navmark") == 'utuh',
           'perpindahan Pribadi/Room/Terminal/Story/Member/Profile TIDAK memuat ulang halaman')

        p.clean('nav-desktop')
        p.close()

        # ───────────────── C. member tanpa izin (TAHAP 8 butir 3) ──────────
        print('\n--- C. member tanpa izin membuka Terminal ---')
        p = CP(env, b, UID['me'], 'MEMBER', NAMES['me'], w=390, h=844, seed=C.world())
        pg = p.pg
        calls = wire(p, session=DENY_MEMBER, status=403)
        pg.click('#bnav [data-tab=terminal]'); pg.wait_for_timeout(900)
        ok(len(calls) == 1 and calls[0]['method'] == 'POST',
           f'bridge dipanggil tepat sekali dengan POST {calls}')
        ok(calls[0]['auth'].startswith('Bearer '),
           'bridge dipanggil dengan Authorization: Bearer <ID token Community>')
        ok(frame_count(pg) == 0,
           'DITOLAK -> iframe Terminal TIDAK dibuat (1,3 MB tidak diunduh untuk akun yang tidak berhak)')
        gate = pg.inner_text('#t-terminal #tp2-gate')
        ok('VIP' in gate or 'PRIORITY' in gate,
           f'alasan penolakan dijelaskan ke member, bukan layar kosong: {gate[:80]!r}')
        ok(pg.is_visible('#t-terminal') and not pg.is_visible('#t-chats'),
           'panel Terminal tampil (berisi penjelasan), panel lain tersembunyi')
        # kembali ke tab lain tetap berfungsi setelah penolakan
        pg.click('#bnav [data-tab=chats][data-nseg=dm]'); pg.wait_for_timeout(300)
        ok(pg.is_visible('#t-chats'), 'setelah penolakan, kembali ke Pribadi tetap berfungsi')
        p.clean('tolak-mobile')
        p.close()

        # ───────────────── D. member dengan izin (TAHAP 8 butir 4) ─────────
        print('\n--- D. member dengan izin membuka Terminal ---')
        p = CP(env, b, UID['me'], 'VIP', NAMES['me'], w=390, h=844, seed=C.world())
        pg = p.pg
        calls = wire(p, session=OK_SESSION)
        pg.click('#bnav [data-tab=terminal]'); pg.wait_for_timeout(1200)
        ok(len(calls) == 1, f'bridge dipanggil tepat sekali {len(calls)}')
        ok(frame_count(pg) == 1, 'DIIZINKAN -> iframe Terminal dibuat tepat satu kali')
        src = pg.eval_on_selector('#t-terminal iframe', 'e=>e.getAttribute("src")')
        ok(src == '/terminal/index.html', f'iframe menunjuk /terminal/index.html (same-origin) {src!r}')
        ok(pg.eval_on_selector('#t-terminal #tp2-gate', 'e=>e.hasAttribute("hidden")'),
           'panel penjelasan disembunyikan saat Terminal siap')

        # protokol: stub Terminal meminta sesi, Community mengirimkannya
        fr = pg.frame_locator('#t-terminal iframe')
        pg.wait_for_timeout(600)
        got = pg.frames[-1].evaluate("()=>window.__got") if len(pg.frames) > 1 else []
        kinds = [g.get('type') for g in got if isinstance(g, dict)]
        ok('MSFX_TP2_SESSION' in kinds, f'Terminal menerima MSFX_TP2_SESSION {kinds}')
        sess = next((g for g in got if isinstance(g, dict) and g.get('type') == 'MSFX_TP2_SESSION'), {})
        ok(sess.get('customToken') == 'CT-fixture-aaaa', 'custom token diteruskan ke Terminal')
        ok(isinstance(sess.get('communityToken'), str) and sess.get('communityToken'),
           'ID token Community diteruskan (untuk validasi ulang izin ≤60 detik)')
        ok('role' not in sess and 'features' not in sess,
           'pesan TIDAK memuat role/features — izin diputuskan server, bukan dikirim lewat postMessage')
        ok(not any(isinstance(g, dict) and 'bad_origin' in g for g in got),
           'tidak ada pesan dari origin lain yang sampai')

        # permintaan token Community berikutnya dijawab
        pg.frames[-1].evaluate("()=>window.reqCtoken()"); pg.wait_for_timeout(500)
        got2 = pg.frames[-1].evaluate("()=>window.__got")
        ok(any(isinstance(g, dict) and g.get('type') == 'MSFX_TP2_CTOKEN' and g.get('communityToken')
               for g in got2), 'permintaan MSFX_TP2_REQ_CTOKEN dijawab dengan token segar')

        # membuka tab lain lalu kembali: iframe TIDAK dibuat ulang
        pg.click('#bnav [data-tab=members]'); pg.wait_for_timeout(300)
        pg.click('#bnav [data-tab=terminal]'); pg.wait_for_timeout(500)
        ok(frame_count(pg) == 1, 'kembali ke tab Terminal tidak membuat iframe kedua')
        ok(len(calls) <= 2, f'kembali ke Terminal tidak memanggil bridge berulang tanpa perlu ({len(calls)})')

        # keluar dari Terminal diteruskan ke Community
        n_frames_before = frame_count(pg)
        pg.frames[-1].evaluate("()=>window.reqSignout()"); pg.wait_for_timeout(600)
        ok(frame_count(pg) == 0 and n_frames_before == 1,
           'MSFX_TP2_REQ_SIGNOUT -> iframe dilepas (sesi Terminal adalah turunan sesi Community)')

        p.clean('izin-mobile')
        p.close()

        # ───────────── E. pemeriksaan origin & sumber pesan ────────────────
        print('\n--- E. pemeriksaan origin pesan masuk ---')
        p = CP(env, b, UID['me'], 'VIP', NAMES['me'], w=1280, h=900, seed=C.world())
        pg = p.pg
        calls = wire(p, session=OK_SESSION)
        pg.click('#bnav [data-tab=terminal]'); pg.wait_for_timeout(1000)
        before = len(calls)
        # Pesan palsu dari jendela ini sendiri (bukan dari contentWindow iframe)
        pg.evaluate("()=>{window.postMessage({type:'MSFX_TP2_REQ_SESSION'},location.origin)}")
        pg.wait_for_timeout(500)
        ok(len(calls) == before,
           'pesan MSFX_TP2_REQ_SESSION yang BUKAN dari iframe Terminal diabaikan (tidak memanggil bridge)')
        pg.evaluate("()=>{window.postMessage({type:'MSFX_TP2_REQ_SIGNOUT'},location.origin)}")
        pg.wait_for_timeout(400)
        ok(frame_count(pg) == 1, 'permintaan keluar dari sumber tidak sah diabaikan (iframe tetap)')
        p.clean('origin-desktop')
        p.close()

        b.close()
    return 0


main()
env.stop()
sys.exit(1 if env.summary() else 0)
