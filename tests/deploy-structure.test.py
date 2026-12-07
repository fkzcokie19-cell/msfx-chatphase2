# Tes STRUKTUR DEPLOY (lokal, statis): memeriksa bahwa project bisa dibaca Netlify sebagaimana mestinya.
# BUKAN tes build Netlify (bundler asli Netlify tidak dijalankan). Jalankan: python3 tests/deploy-structure.test.py [root-project]
import os, re, sys, hashlib, tomllib
ROOT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
res = []
def ok(c, m): res.append((bool(c), m)); print(('PASS ' if c else 'FAIL ') + m)
md5 = lambda p: hashlib.md5(open(os.path.join(ROOT, p), 'rb').read()).hexdigest()
BUILTIN = set('crypto fs path http https url util os zlib stream buffer events querystring assert child_process tls net dns'.split())
cfg = tomllib.load(open(os.path.join(ROOT, 'netlify.toml'), 'rb'))

# 1. konfigurasi
fdir = cfg.get('functions', {}).get('directory')
ok(fdir == 'netlify/functions', f'netlify.toml: [functions].directory = {fdir!r}')
ok(os.path.isdir(os.path.join(ROOT, fdir or 'x')), 'direktori Functions ada relatif terhadap root project (root = folder yang di-upload)')
ok('publish' not in cfg.get('build', {}) and 'command' not in cfg.get('build', {}), 'tidak ada build.command / build.publish (situs statis di root, tanpa langkah build)')
ok(cfg.get('build', {}).get('environment', {}).get('NODE_VERSION') == '20', 'NODE_VERSION = 20 (fetch global tersedia)')
ok(os.path.isfile(os.path.join(ROOT, 'index.html')), 'index.html ada di root (folder publish default)')
ok(re.search(r'\[functions\."news-tick"\]\s*\n\s*schedule\s*=\s*"\*/10 \* \* \* \*"', open(os.path.join(ROOT, 'netlify.toml'), encoding='utf-8').read()), 'jadwal news-tick tetap */10 menit')
ok(cfg['functions'].get('news-tick', {}).get('schedule') == '*/10 * * * *', 'TOML ter-parse: functions."news-tick".schedule benar')
ok(cfg['functions'].get('store-expire', {}).get('schedule') == '*/15 * * * *', 'TOML ter-parse: functions."store-expire".schedule = */15 menit (v47)')

# 2. file fungsi
fdirp = os.path.join(ROOT, fdir)
# Migrasi runtime 18 Okt 2026. Tata letaknya sekarang dua lapis:
#
#   netlify/functions/<n>.mjs        entri runtime modern (ESM)
#   netlify/functions/_impl/<n>.js   logika asli (CommonJS), tidak diubah
#
# KENAPA INI DIJAGA DI SINI: satu berkas `.js` yang nyasar ke AKAR
# netlify/functions/ akan berjalan di Lambda compatibility mode, dan itu
# memberlakukan kembali batas "total env var <= 4096 byte" untuk SELURUH
# deploy — bukan hanya untuk function itu. Gejalanya bukan function yang
# rusak, melainkan deploy yang gagal total dengan pesan yang tidak
# menyebut berkas mana penyebabnya. Itu persis kegagalan 18 Okt 2026.
implp = os.path.join(fdirp, '_impl')
files = sorted(f for f in os.listdir(implp) if f.endswith('.js'))
entries = sorted(f for f in os.listdir(fdirp) if f.endswith('.mjs'))
stray_js = sorted(f for f in os.listdir(fdirp) if f.endswith('.js'))
ok(stray_js == [], f'TIDAK ada .js di akar netlify/functions — satu saja mengembalikan batas 4 KB env var untuk seluruh deploy: {stray_js}')
ok(entries == [f[:-3] + '.mjs' for f in files],
   f'setiap implementasi punya tepat satu entri .mjs, dan sebaliknya: {sorted(set(entries) ^ set(f[:-3] + ".mjs" for f in files))}')
for e in entries:
    src = open(os.path.join(fdirp, e), encoding='utf-8').read()
    base = e[:-4]
    ok('export default toModern(impl.handler)' in src and f"from './_impl/{base}.js'" in src
       and "from './_lib/modern.mjs'" in src,
       f'{e}: entri tipis baku (impor _impl/{base}.js + adaptor, lalu export default) — bukan logika yang disalin')
    ok('exports.handler' not in src, f'{e}: tidak memakai exports.handler (itu akan memaksa Lambda compatibility mode lagi)')
# P2: + terminal-session.js (identity bridge) + 7 function Terminal berprefix
# tp2-. Prefix itu WAJIB: nama `news` ada di kedua proyek dengan isi berbeda
# (Community = AI News Predictor, Terminal = Finnhub news), jadi tanpa prefix
# salah satu menimpa yang lain saat deploy.
COMMUNITY_FN = ['ai.js', 'companion.js', 'game.js', 'market.js', 'news-tick.js', 'news.js', 'points.js', 'push.js', 'recruit.js', 'store-expire.js', 'store.js', 'turn.js', 'welcome.js', 'youtube.js']   # v50: spotify -> youtube (pencarian lagu Music Room; metadata saja, tanpa audio)   # P2: + market.js (proxy harga; menggantikan API key yang dulu di-hard-code di index.html)
P2_FN = ['terminal-session.js']
TP2_FN = ['tp2-cryptoquote.js', 'tp2-entitlement.js', 'tp2-fedwatch.js', 'tp2-health.js', 'tp2-intelfeed.js', 'tp2-news.js', 'tp2-quote.js']
EXPECT = sorted(COMMUNITY_FN + P2_FN + TP2_FN)
ok(files == EXPECT, f'file fungsi lengkap: {files}')
# Function Community LAMA harus utuh — tidak satu pun hilang atau berganti nama.
ok(all(f in files for f in COMMUNITY_FN), f'function Community utuh ({len(COMMUNITY_FN)} berkas): {[f for f in COMMUNITY_FN if f not in files]}')
# Nama `news` Community tidak boleh tertimpa oleh versi Terminal.
ok('news.js' in files and 'tp2-news.js' in files, 'news.js (Community) dan tp2-news.js (Terminal) hidup berdampingan — tidak saling menimpa')
# Subfolder: HANYA yang berawalan underscore (Netlify mengabaikannya sebagai
# endpoint). Subfolder lain akan diperlakukan sebagai function dan itu tidak
# pernah disengaja di repo ini.
subdirs = [f for f in os.listdir(fdirp) if os.path.isdir(os.path.join(fdirp, f))]
ok(all(f.startswith('_') for f in subdirs), f'subfolder netlify/functions hanya yang berawalan underscore (bukan endpoint): {subdirs}')
ok(sorted(subdirs) in ([], ['_lib'], ['_impl', '_lib']), f'subfolder hanya _lib (modul bersama) dan _impl (logika function): {subdirs}')
for f in files:
    src = open(os.path.join(implp, f), 'rb').read()
    # `exports.handler = async ...` ATAU `exports.handler = guard(...)`:
    # keduanya CommonJS dan keduanya dipakai di repo ini. Yang TIDAK boleh
    # adalah sintaks ESM `export const handler`, karena runtime function di
    # sini CommonJS.
    ok(re.search(rb'exports\.handler\s*=', src), f'{f}: mengekspor exports.handler (CommonJS, sesuai runtime)')
    ok(not re.search(rb'^\s*export\s+(const|default|function)\s', src, re.M), f'{f}: tidak memakai sintaks ESM export')
    ok(not src.startswith(b'\xef\xbb\xbf') and b'\r\n' not in src, f'{f}: tanpa BOM / CRLF')

# 3. penelusuran require (meniru yang dilakukan bundler): semua relatif harus ada (case-sensitive) di dalam project, bare hanya builtin
def requires(path):
    s = open(path, encoding='utf-8').read(); return re.findall(r'require\(\s*["\']([^"\']+)["\']\s*\)', s)
def resolve(frm, spec):
    base = os.path.normpath(os.path.join(os.path.dirname(frm), spec)); 
    for c in (base, base + '.js', os.path.join(base, 'index.js')):
        if os.path.isfile(c) and os.path.realpath(c).startswith(ROOT) and os.path.basename(c) in os.listdir(os.path.dirname(c)): return c
    return None
closure = {}
for f in files:
    seen, stack, bare, bad = set(), [os.path.join(implp, f)], set(), []
    while stack:
        cur = stack.pop()
        if cur in seen: continue
        seen.add(cur)
        for spec in requires(cur):
            if spec.startswith('.'):
                r = resolve(cur, spec)
                if r: stack.append(r)
                else: bad.append((os.path.relpath(cur, ROOT), spec))
            else: bare.add(spec)
    closure[f] = sorted(os.path.relpath(x, ROOT) for x in seen)
    ok(not bad, f'{f}: semua require relatif ter-resolve ({len(seen)} file dalam closure) {bad or ""}')
    ok(bare <= BUILTIN, f'{f}: dependensi bare hanya modul bawaan Node {sorted(bare)} -> tidak butuh package.json/node_modules')
ok({'netlify/lib/gc-quests.js', 'netlify/lib/gc-store.js', 'netlify/lib/gc-rules.js'} <= set(closure['game.js']), 'game.js: closure memuat gc-quests.js (Tahap 5) + gc-store.js + gc-rules.js (harus ikut terbit)')
ok({'netlify/lib/st-core.js', 'netlify/lib/st-rules.js', 'netlify/lib/st-store.js', 'netlify/lib/fsx.js'} <= set(closure['store.js']), 'store.js (v45): closure memuat st-core/st-rules/st-store + fsx (harus ikut terbit)')
ok({'netlify/lib/st-pay.js', 'netlify/lib/st-pay-store.js', 'netlify/lib/st-core.js', 'netlify/lib/st-store.js', 'netlify/lib/fsx.js'} <= set(closure['store.js']), 'store.js (v47): closure memuat st-pay + st-pay-store (pembayaran manual) (harus ikut terbit)')
ok({'netlify/lib/st-pay-store.js', 'netlify/lib/st-pay.js', 'netlify/lib/fsx.js'} <= set(closure['store-expire.js']), 'store-expire.js (v47): closure memuat st-pay-store + st-pay + fsx (harus ikut terbit)')
ok('netlify/lib/news-core.js' in closure['news.js'] and 'netlify/lib/fsrest.js' in closure['news.js'], 'news.js: closure memuat news-core.js & fsrest.js (harus ikut terbit)')
ok(set(closure['news.js']) >= {'netlify/lib/news-engine.js', 'netlify/lib/news-providers.js'}, 'news.js: closure transitif memuat news-engine.js & news-providers.js')
# require dinamis di news-core (news-demo) tetap literal -> terlacak bundler
nc = open(os.path.join(ROOT, 'netlify/lib/news-core.js'), encoding='utf-8').read()
ok(re.search(r'require\("\./news-demo"\)', nc), 'news-core.js: require("./news-demo") berupa string literal (terlacak bundler)')
ok(True, 'catatan: tidak ada package.json di project; ini sah selama semua dependensi bare adalah modul bawaan Node (diperiksa di atas)')

# 4. file statis pendukung deploy
for p in ('version.json', 'deploy-check.html', 'game/gc-loader.js', 'game/gc.js', 'game/gc.css', '404.html', 'game/games/core.js', 'game/games/api.js', 'game/games/official.js', 'game/games/games.css', 'game/games/gold-hunter.js', 'game/games/trading-quiz.js', 'game/games/reaction-rush.js', 'game/games/market-challenge.js', 'store/st-loader.js', 'store/st.js', 'store/st.css', 'store/st-api.js', 'store/st-util.js', 'store/st-admin.js', 'store/st-cart.js', 'store/st-orders.js', 'store/st-img.js', 'storage-rules-v46-USULAN.txt', 'firebase-messaging-sw.js', 'manifest.webmanifest'):
    ok(os.path.isfile(os.path.join(ROOT, p)) and os.path.getsize(os.path.join(ROOT, p)) > 0, f'file statis ada & tidak kosong: {p}')
import json
import re
# v49: dulu dikunci 'v48' secara tetap, jadi harus disunting setiap rilis. Yang perlu dijaga adalah
# version.json punya penanda versi berbentuk vNN dan cocok dengan CHANGELOG rilis ini — bukan nomornya.
_v = json.load(open(os.path.join(ROOT, 'version.json')))['version']
ok(re.match(r'^v\d+$', str(_v)) is not None, f'version.json punya penanda versi berbentuk vNN: {_v}')
ok(os.path.isfile(os.path.join(ROOT, f'CHANGELOG-{_v}.md')), f'CHANGELOG untuk versi terpasang ada: CHANGELOG-{_v}.md')

# 5. regresi: berkas yang TIDAK boleh berubah
# firestore.rules (v44 = v43 = USULAN, belum di-deploy; v44 hanya mengganti baris header): isi lama harus utuh. Buang baris header + blok gc* (di paling bawah) -> HARUS identik byte-per-byte dengan v38/v40/v42.
rl = open(os.path.join(ROOT, 'firestore.rules'), 'rb').read().decode('utf-8')
hd = rl.index('\n') + 1
b0 = rl.index('\n\n    // ===== v43: MSFX GAME CENTER')
b1 = rl.index('\n', rl.index('match /gcRate/'))
ok(rl.startswith('// MSFX Firestore Rules v44 = v43 TANPA perubahan aturan'), 'firestore.rules: header v44 ada (baris pertama) dan menyatakan TIDAK ada perubahan aturan dari v43')
# v49: acuan diperbarui karena gerbang room per role (canEnter), room baru
# 'umum' + 'eksklusif', voice note di 'umum', dan role bawaan pendaftar PUBLIC.
# Penjaga ini tetap berlaku penuh untuk perubahan tak disengaja berikutnya.
ok(hashlib.md5((rl[hd:b0] + rl[b1:]).encode('utf-8')).hexdigest() == '54e9573eab12939a0bb74b28fbafbac1', 'firestore.rules: tanpa header+blok gc*, isinya IDENTIK byte-per-byte dengan acuan v49 (md5 54e9573e…) -> aturan lama tidak berubah')
blk = rl[b0:b1]
ok(len(re.findall(r'match /gc\w+/\{\w+\}', blk)) == 6, 'firestore.rules: tepat 6 koleksi gc* di blok v43 (Tahap 5 tidak menambah koleksi)')
ok(all(re.search(r'match /' + c + r'/\{\w+\}\s*\{ allow read: if admin\(\); allow write: if false; \}', blk) for c in ('gcSessions', 'gcResults', 'gcProgress', 'gcXpLedger', 'gcBoards')), 'firestore.rules: gcSessions/gcResults/gcProgress/gcXpLedger/gcBoards — klien TIDAK bisa menulis (write: if false), baca hanya admin')
ok(re.search(r'match /gcRate/\{id\}\s*\{ allow read, write: if false; \}', blk) is not None, 'firestore.rules: gcRate tertutup penuh')
ok(not re.search(r'allow (create|update|delete)|if true|request\.auth\s*!=\s*null\s*;', blk), 'firestore.rules: blok v43 tidak punya izin create/update/delete maupun "if true"')
# netlify.toml: identik dengan v40/v42 di luar blok v43 (redirect /netlify/* -> 404)
nt = open(os.path.join(ROOT, 'netlify.toml'), 'rb').read()
# P2: netlify.toml DITULIS ULANG (satu site menyajikan Community + Terminal),
# jadi hash byte v40/v42 tidak berlaku lagi. Yang diperiksa sekarang adalah
# SIFAT-nya, bukan byte-nya — dan setiap sifat yang dulu dijaga hash tetap
# diperiksa satu per satu di bawah.
ok(b'# v43 (Tahap 4)' in nt, 'netlify.toml: blok penjelasan v43 (pelindung kode server) masih ada')

rd = cfg.get('redirects', [])
rd_by_from = {r.get('from'): r for r in rd}

# (a) Pelindung kode server: WAJIB ada, 404, force.
r_netlify = rd_by_from.get('/netlify/*')
ok(r_netlify is not None and r_netlify.get('status') == 404 and r_netlify.get('force') is True and r_netlify.get('to') == '/404.html',
   'netlify.toml: /netlify/* -> /404.html (404, force) — kode server & kunci jawaban tidak tersaji statis')

# (b) P2: sumber Terminal (Rules, docs, tests) juga tidak boleh tersaji statis.
r_tsrc = rd_by_from.get('/terminal-src/*')
ok(r_tsrc is not None and r_tsrc.get('status') == 404 and r_tsrc.get('force') is True and r_tsrc.get('to') == '/404.html',
   'netlify.toml: /terminal-src/* -> /404.html (404, force) — Rules & tes Terminal tidak tersaji statis')

# (c) Tidak ada redirect yang justru MEMBUKA jalan ke kode server.
bad_to = [r for r in rd if re.match(r'^/(netlify|terminal-src)/', str(r.get('to') or ''))]
ok(not bad_to, f'tidak ada redirect yang mengarah ke kode server: {bad_to}')

# (d) Allowlist: setiap redirect harus salah satu yang memang disengaja.
ALLOWED_FROM = {'/netlify/*', '/terminal-src/*', '/terminal',
                '/api/tp2/quote', '/api/tp2/cryptoquote', '/api/tp2/news',
                '/api/tp2/intelfeed', '/api/tp2/fedwatch', '/api/tp2/health'}
unexpected = sorted(set(rd_by_from) - ALLOWED_FROM)
ok(not unexpected, f'tidak ada redirect di luar daftar yang disengaja: {unexpected}')

# (e) Alias /api/tp2/* hanya boleh menunjuk function tp2-* (bukan function Community).
api_bad = [r for f_, r in rd_by_from.items() if f_.startswith('/api/') and not str(r.get('to') or '').startswith('/.netlify/functions/tp2-')]
ok(not api_bad, f'alias /api/tp2/* hanya menunjuk function tp2-*: {api_bad}')

# (f) Scheduler Community tidak boleh hilang (sudah diperiksa di bagian 1,
#     diulang di sini sebagai penjaga eksplisit terhadap penulisan ulang toml).
ok(cfg['functions'].get('news-tick', {}).get('schedule') == '*/10 * * * *'
   and cfg['functions'].get('store-expire', {}).get('schedule') == '*/15 * * * *',
   'netlify.toml ditulis ulang TANPA menghilangkan scheduler Community')

# (g) CSP Terminal TIDAK boleh berlaku ke seluruh situs. Kalau di-scope ke
#     /*, daftar host ketat Terminal akan memblokir host yang dipakai
#     Community (TURN metered.ca untuk voice call) dan merusak fitur lama.
csp_all = [h for h in cfg.get('headers', []) if h.get('for') == '/*' and 'Content-Security-Policy' in (h.get('values') or {})]
ok(not csp_all, 'netlify.toml: tidak ada Content-Security-Policy yang di-scope ke /* (CSP Terminal harus khusus /terminal/*)')
h_term = [h for h in cfg.get('headers', []) if h.get('for') == '/terminal/*']
ok(len(h_term) == 1 and 'Content-Security-Policy' in h_term[0]['values'], 'netlify.toml: CSP ada dan khusus /terminal/*')
ok("frame-ancestors 'self'" in h_term[0]['values']['Content-Security-Policy'], "netlify.toml: CSP /terminal/* memuat frame-ancestors 'self' (Community boleh meng-iframe, situs lain tidak)")
ok(h_term[0]['values'].get('X-Frame-Options') == 'SAMEORIGIN', 'netlify.toml: X-Frame-Options SAMEORIGIN untuk /terminal/*')

# (h) Respons function tidak boleh di-cache (entitlement & sesi harus akurat per request).
h_fn = [h for h in cfg.get('headers', []) if h.get('for') == '/.netlify/functions/*']
ok(len(h_fn) == 1 and h_fn[0]['values'].get('Cache-Control') == 'no-store', 'netlify.toml: /.netlify/functions/* Cache-Control no-store')
ok(os.path.isfile(os.path.join(ROOT, '404.html')) and b'netlify' not in open(os.path.join(ROOT, '404.html'), 'rb').read().lower(), '404.html ada dan tidak membocorkan apa pun')

# 5b. v45 (Store 2.0, Stage 2): header cache modul Store + integrasi minimal di index.html
hs = [h for h in cfg.get('headers', []) if h.get('for') == '/store/*']
ok(len(hs) == 1 and hs[0]['values'].get('Cache-Control') == 'no-cache', 'netlify.toml: /store/* Cache-Control no-cache (modul lazy selalu cek versi baru)')
ix = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
# P2 (TAHAP 2): tab "Chats" dipecah menjadi Pribadi (seg=dm) dan Room
# (seg=room) — keduanya ber-data-tab="chats" dan memakai mekanisme data-seg
# yang sudah ada — lalu tab Terminal ditambahkan. Story/Member/Store/Profile
# TETAP dan urutannya tidak berubah.
navblk = ix[ix.index('<nav id="bnav"'):ix.index('</nav>', ix.index('<nav id="bnav"'))]
navtabs = re.findall(r'<button type="button" data-tab="(\w+)"', navblk)
ok(navtabs == ['chats', 'chats', 'terminal', 'stories', 'members', 'store', 'profile'],
   f'index.html: navigasi utama = Pribadi, Room, Terminal, Stories, Members, Store, Profile: {navtabs}')
ok(re.findall(r'data-nseg="(\w+)"', navblk) == ['dm', 'room'],
   'index.html: dua tombol chats dibedakan data-nseg dm/room (memakai mekanisme data-seg yang sudah ada)')
ok(all(t in navtabs for t in ('stories', 'members', 'store', 'profile')),
   'index.html: tab lama Stories/Members/Store/Profile tidak ada yang hilang')
ok('id="nbc"' in navblk, 'index.html: lencana belum-dibaca DM tetap ada di tombol Pribadi')
# Panel Terminal: iframe same-origin, dimuat LAZY (tidak ada src di markup).
ok('id="t-terminal"' in ix and 'id="tp2-wrap"' in ix and 'id="tp2-gate"' in ix,
   'index.html: panel #t-terminal + wrap + gate terpasang')
ok(not re.search(r'<iframe[^>]*src="/terminal', ix),
   'index.html: iframe Terminal TIDAK di-hard-code di markup (dimuat lazy, dan tidak dimuat sama sekali bila akses ditolak)')
ok('terminal-session' in ix, 'index.html: memanggil bridge /.netlify/functions/terminal-session')
ok("ev.origin !== location.origin" in ix, 'index.html: postMessage memeriksa origin')
ok('<script src="store/st-loader.js" defer></script>' in ix and 'id="t-store"' in ix and 'window.MSFX_STX' in ix, 'index.html: loader Store + #t-store + jembatan MSFX_STX terpasang')
ok(not re.search(r'(?:src|href)="store/st\.(?:js|css)', ix), 'index.html: st.js/st.css TIDAK dimuat langsung (hanya lewat loader lazy)')
ok(not any(re.search(rb'(?i)\b(rating|ulasan|review)\b[^\n]{0,40}\b[0-9]\.[0-9]\b', open(os.path.join(ROOT, 'store', f), 'rb').read()) for f in os.listdir(os.path.join(ROOT, 'store')) if f.endswith(('.js', '.css'))), 'store/: tidak ada rating/ulasan angka bawaan di kode')

# 5c. v46 (Store 2.0, Stage 3): Storage Rules HANYA usulan (tidak ada berkas yang otomatis diterapkan), jembatan Storage terbatas, fungsi store memuat modul pesanan
ok(not any(os.path.exists(os.path.join(ROOT, f)) for f in ('storage.rules', 'firebase.json', '.firebaserc')), 'v46: TIDAK ada storage.rules / firebase.json / .firebaserc (Storage Rules hanya usulan terpisah, tidak bisa ikut ter-deploy tanpa sengaja)')
ok(open(os.path.join(ROOT, 'firestore.rules'), 'rb').read().count(b'storeOrders') == 0 and open(os.path.join(ROOT, 'firestore.rules'), 'rb').read().count(b'storeIdem') == 0, 'v46: firestore.rules tidak menyentuh koleksi pesanan (storeOrders/storeIdem hanya lewat server)')
import hashlib
# v49: acuan diperbarui bersama perubahan validRoom() di atas (room 'umum').
ok(hashlib.md5(open(os.path.join(ROOT, 'firestore.rules'), 'rb').read()).hexdigest() == 'd9b24afe229ae3108df6eee475b1e19f', 'v49: firestore.rules identik byte-per-byte dengan acuan v49 (md5 d9b24afe…)')
sr = open(os.path.join(ROOT, 'storage-rules-v46-USULAN.txt'), encoding='utf-8').read()
ok('storeImages' in sr and 'allow get' in sr and 'allow create' in sr and 'allow list: if false' in sr and 'allow update: if false' in sr, 'v46: usulan Storage Rules memuat storeImages (get untuk akun terverifikasi, list/update ditutup, create/delete admin) — blok untuk digabung')
ixs = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
ok(ixs.count('firebase-storage.js') >= 1 and 'storage:' in ixs[ixs.index('window.MSFX_STX'):ixs.index('window.MSFX_STX') + 6000], 'v46: jembatan MSFX_STX.storage ada di index.html (Storage SDK dimuat malas lewat jembatan)')

# 6. tidak ada rahasia
SEC = [rb'-----BEGIN [A-Z ]*PRIVATE KEY-----', rb'"private_key"\s*:', rb'sk-ant-[A-Za-z0-9_-]{20,}', rb'AKIA[0-9A-Z]{16}', rb'ghp_[A-Za-z0-9]{20,}', rb'"client_email"\s*:\s*"[^"]*gserviceaccount', rb'FIREBASE_SERVICE_ACCOUNT\s*=\s*[\'"{]']
hits = []
for d, _, fs in os.walk(ROOT):
    for f in fs:
        if f.endswith(('.png', '.zip')): continue
        b = open(os.path.join(d, f), 'rb').read()
        for pat in SEC:
            if re.search(pat, b): hits.append((os.path.relpath(os.path.join(d, f), ROOT), pat.decode()[:30]))
ok(not hits, f'tidak ada private key / service account / token rahasia di dalam paket {hits}')
ok(not [f for d, _, fs in os.walk(ROOT) for f in fs if f in ('.env', 'serviceAccount.json', 'service-account.json') or f.endswith('.pem')], 'tidak ada file .env / serviceAccount / .pem')
# ---------------------------------------------------------------------------
# Daftar room di index.html HARUS cocok dengan validRoom() di firestore.rules
# ---------------------------------------------------------------------------
# Menambah room di index.html saja membuat room-nya TAMPIL tetapi setiap pesan
# ditolak Rules — dan penolakannya tidak menyebutkan sebabnya, jadi gejalanya
# terlihat seperti "chat rusak" alih-alih "room belum didaftarkan". Pemeriksaan
# statis ini menangkapnya sebelum deploy.
#
# `NOMSG` dikecualikan: room itu memang tidak menyimpan pesan (chart, aipred),
# jadi ia sengaja TIDAK ada di validRoom().
_rooms_js = re.search(r'const ROOMS\s*=\s*\[(.*?)\];', ix, re.S)
ok(_rooms_js is not None, 'daftar ROOMS ditemukan di index.html')
if _rooms_js:
    html_rooms = set(re.findall(r'\["([a-z0-9_-]+)"', _rooms_js.group(1)))
    _nomsg = set(re.findall(r'"([a-z0-9_-]+)"', (re.search(r'NOMSG\s*=\s*\[(.*?)\]', ix, re.S) or re.match('', '')).group(1) if re.search(r'NOMSG\s*=\s*\[(.*?)\]', ix, re.S) else ''))
    rl = open(os.path.join(ROOT, 'firestore.rules'), encoding='utf-8').read()
    _vr = re.search(r'function validRoom\(r\)\s*\{[^}]*?\[(.*?)\]', rl, re.S)
    ok(_vr is not None, 'validRoom() ditemukan di firestore.rules')
    if _vr:
        rules_rooms = set(re.findall(r"'([a-z0-9_-]+)'", _vr.group(1)))
        perlu = html_rooms - _nomsg
        kurang = sorted(perlu - rules_rooms)
        lebih = sorted(rules_rooms - perlu)
        ok(not kurang, f'setiap room berpesan di index.html terdaftar di validRoom() — belum terdaftar: {kurang}')
        ok(not lebih, f'validRoom() tidak memuat room yang sudah tidak ada di index.html — berlebih: {lebih}')
        ok('umum' in html_rooms and 'umum' in rules_rooms, 'room "umum" (Diskusi Umum) terdaftar di KEDUA tempat')

bad = [m for o, m in res if not o]; print(f'\nHASIL: {len(res) - len(bad)} lulus, {len(bad)} gagal'); sys.exit(1 if bad else 0)
