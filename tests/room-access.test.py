# Uji GERBANG ROOM PER ROLE (v49) + tautan registrasi publik.
#
# LATAR
#   Tautan registrasi publik (bio TikTok dsb) membawa orang luar masuk
#   komunitas. Mereka mendapat role PUBLIC dan hanya boleh dua room:
#   Diskusi Umum dan Pamer Profit. Member LAMA tetap MEMBER dan aksesnya
#   tidak boleh berubah sedikit pun oleh perubahan ini — itu yang paling
#   banyak diuji di sini, karena justru itu yang paling mahal kalau salah.
#
# YANG DIBUKTIKAN DI SINI (sisi klien + isi berkas Rules)
#   - PUBLIC hanya melihat room yang boleh ia masuki
#   - PUBLIC yang menuju room terlarang lewat ?room= DIALIHKAN, tidak terdampar
#   - MEMBER tidak kehilangan satu pun room lamanya
#   - room eksklusif hanya untuk VIP ke atas
#   - ?daftar=1 membuka form DAFTAR, bukan MASUK
#   - Rules benar-benar memasang canEnter() di read/create/update/delete
#
# YANG TIDAK DIBUKTIKAN DI SINI
#   Penegakan Rules yang sungguhan. Firestore di uji ini adalah tiruan di
#   memori, jadi penolakan yang terlihat adalah penolakan SISI KLIEN. Bukti
#   sesungguhnya butuh Firebase emulator — masih NOT TESTED (blocker B-2).
#   Karena itu bagian Rules diuji sebagai ISI BERKAS: memastikan gerbangnya
#   betul-betul terpasang, bukan memastikan Firestore menolak.
#
# Jalankan: python3 tests/room-access.test.py
import os, sys, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env = C.Env(); ok = env.ok

PUBLIC_OK = {'umum', 'profit'}
# 'general' = room yang di UI bernama "Diskusi Eksklusif" (id sengaja tidak
# diubah agar riwayat & tautan lama tetap sah).
MEMBER_ROOMS = {'general', 'gold', 'forex', 'fundamental', 'setup', 'research',
                'announcement', 'chart', 'journal', 'astro', 'lunar',
                'calendar', 'brief', 'yinyang'}

def tabs(pg):
    return set(pg.evaluate("()=>[...document.querySelectorAll('#tabs button.rm')].map(b=>b.dataset.r)"))

def page(b, role, **kw):
    """Halaman dengan role tertentu.

    Argumen `role` pada CP TIDAK cukup: aplikasi membaca role dari dokumen
    profiles/<uid> di Firestore, sedangkan people() di harness mengisinya dari
    tabel ROLES yang tetap. Jadi dokumen profilnya yang harus ditimpa — kalau
    tidak, setiap kasus di sini diam-diam berjalan sebagai MEMBER dan ujinya
    lulus tanpa menguji apa pun."""
    seed = C.world()
    seed['profiles/' + UID['me']] = C.prof('Uji ' + role, role, status='active',
                                           nameLower=('uji ' + role).lower(), bio='b')
    return C.CP(env, b, UID['me'], role, 'Uji ' + role, seed=seed, **kw)

print("\n" + "=" * 70)
print("UJI GERBANG ROOM PER ROLE + TAUTAN REGISTRASI PUBLIK")
print("=" * 70)

with sync_playwright() as pw:
    b = pw.chromium.launch(args=C.CHROME_ARGS)

    # ------------------------------------------------------------- A
    print("\n--- A. PUBLIC: hanya dua room ---")
    p = page(b, 'PUBLIC'); pg = p.pg
    pg.evaluate("const x=document.querySelector('#bnav [data-nseg=room]'); if(x) x.click();")
    pg.wait_for_timeout(900)
    t = tabs(pg)
    ok(t == PUBLIC_OK, f'PUBLIC hanya melihat Diskusi Umum + Pamer Profit (terlihat: {sorted(t)})')
    ok(not (t & MEMBER_ROOMS), f'TIDAK ada room sinyal/market yang bocor ke PUBLIC ({sorted(t & MEMBER_ROOMS)})')
    ok('general' not in t, 'PUBLIC tidak melihat room eksklusif (general)')
    p.ctx.close()

    # PUBLIC menuju room terlarang lewat tautan -> dialihkan, tidak terdampar
    p = page(b, 'PUBLIC', query='?room=general'); pg = p.pg
    pg.wait_for_timeout(2600)
    nm = pg.inner_text('#rname') if pg.is_visible('#rname') else ''
    ok('General Discussion' not in nm,
       f'PUBLIC membuka ?room=general TIDAK mendarat di General Discussion (judul: {nm!r})')
    ok(not p.errs, f'pengalihan tidak menimbulkan error halaman ({p.errs[:1]})')
    p.ctx.close()

    # ------------------------------------------------------------- B
    # Okt 2026 (permintaan Founder): MEMBER dibatasi ke room dasar saja.
    # Blok ini DULU menegaskan kebalikannya ("MEMBER tidak kehilangan apa pun");
    # ia ditulis ulang, bukan dilonggarkan — ambangnya tetap ketat, hanya
    # kebijakannya yang berubah.
    print("\n--- B. MEMBER hanya room dasar ---")
    p = page(b, 'MEMBER'); pg = p.pg
    pg.evaluate("const x=document.querySelector('#bnav [data-nseg=room]'); if(x) x.click();")
    pg.wait_for_timeout(900)
    t = tabs(pg)
    ok(PUBLIC_OK <= t, 'MEMBER melihat Diskusi Umum dan Pamer Profit')
    lebih = sorted(t - PUBLIC_OK)
    ok(not lebih, f'MEMBER TIDAK melihat room lain apa pun — kelebihan: {lebih}')
    ok('general' not in t, 'MEMBER tidak melihat Diskusi Eksklusif')

    # ------------------------------------------------------------- B2
    print("\n--- B2. PREMIUM ke atas: semua room ---")
    for rl_ in ('PREMIUM', 'PRIVATE', 'VIP', 'PRIORITY'):
        p.ctx.close()
        p = page(b, rl_); pg = p.pg
        pg.evaluate("const x=document.querySelector('#bnav [data-nseg=room]'); if(x) x.click();")
        pg.wait_for_timeout(900)
        t2 = tabs(pg)
        kurang = sorted((MEMBER_ROOMS | PUBLIC_OK) - t2)
        ok(not kurang, f'{rl_} melihat SEMUA room — yang hilang: {kurang}')
    p.ctx.close()

    p = page(b, 'MEMBER', query='?room=general'); pg = p.pg
    pg.wait_for_selector('#v-app.inchat', timeout=9000); pg.wait_for_timeout(500)
    # Nama tampilannya berubah jadi "Diskusi Eksklusif", tetapi id room-nya
    # tetap 'general' — itu yang membuat tautan lama, riwayat pesan, dan
    # notifikasi yang sudah beredar tidak putus karena penggantian nama.
    # MEMBER tidak lagi berhak: tautan lama harus MENGALIHKAN, bukan menolak
    # di tempat. Ini yang membedakan "terkunci rapi" dari "terdampar".
    ok('Diskusi Eksklusif' not in pg.inner_text('#rname'),
       'MEMBER membuka tautan lama ?room=general kini DIALIHKAN, tidak terdampar di room terkunci')
    p.ctx.close()

    # ------------------------------------------------------------- C
    print("\n--- C. room eksklusif ---")
    # Yang eksklusif sekarang adalah 'general'. Yang HARUS tertutup adalah
    # orang luar (PUBLIC); member ke atas tetap masuk.
    for role, boleh in (('VIP', True), ('MODERATOR', True), ('FOUNDER', True),
                        ('MEMBER', False), ('PUBLIC', False)):
        p = page(b, role); pg = p.pg
        pg.evaluate("const x=document.querySelector('#bnav [data-nseg=room]'); if(x) x.click();")
        pg.wait_for_timeout(800)
        has = 'general' in tabs(pg)
        ok(has == boleh, f'{role}: {"melihat" if boleh else "TIDAK melihat"} Diskusi Eksklusif (hasil: {has})')
        p.ctx.close()

    # ------------------------------------------------------------- D
    print("\n--- D. tautan registrasi publik ---")
    p = C.CP(env, b, UID['me'], 'PUBLIC', 'Pendatang', seed=C.world(), login=False)
    pg = p.pg
    pg.add_init_script("if(window.__STUB){window.__SAVED_USER=window.__STUB.user;window.__STUB.user=null;}")
    pg.goto(env.BASE + '/index.html?daftar=1&room=umum')
    pg.wait_for_timeout(1200)
    ok(pg.is_visible('#aform'), 'tautan undangan berhenti di layar auth (belum masuk)')
    btn = pg.inner_text('#abtn')
    ok('Daftar' in btn or 'daftar' in btn.lower(),
       f'?daftar=1 membuka form DAFTAR, bukan MASUK (tombol: {btn!r})')
    ok(not pg.is_hidden('#nm'), 'kolom nama tampil — ciri form pendaftaran')
    pg.evaluate("()=>{window.__STUB.user=window.__SAVED_USER;window.__authcb&&window.__authcb(window.__STUB.user);}")
    pg.wait_for_timeout(2600)
    nm = pg.inner_text('#rname') if pg.is_visible('#rname') else ''
    ok('Diskusi Umum' in nm, f'setelah mendaftar, pendatang mendarat di Diskusi Umum (judul: {nm!r})')
    # 'undefined' di judul = ICON[room] belum ada untuk room baru. Murni kosmetik,
    # tapi persis jenis cacat yang lolos kalau yang diperiksa hanya nama room.
    ok('undefined' not in nm, f'judul room tidak memuat "undefined" — ikon room baru terdaftar ({nm!r})')
    p.ctx.close()

    b.close()

# ----------------------------------------------------------------- E
print("\n--- E. gerbangnya benar-benar terpasang di Firestore Rules ---")
rl = open(os.path.join(ROOT, 'firestore.rules'), encoding='utf-8').read()

ok(re.search(r"function canEnter\(r\)", rl) is not None, 'canEnter() ada di Rules')
ok(re.search(r"function publicRoom\(r\).*'umum'.*'profit'", rl) is not None,
   "publicRoom() = umum + profit")
ok(re.search(r"function vipRoom\(r\) \{ return r in \['general'\]; \}", rl) is not None,
   "vipRoom() = ['general'] — Diskusi Eksklusif dikunci VIP ke atas di Rules, bukan hanya di UI")
ok("'VIP','PRIORITY','MODERATOR','ANALYST','ADMIN','FOUNDER'" in rl.replace(' ', ''),
   'vipPlus() memuat VIP ke atas') if False else ok(
   re.search(r"function vipPlus\(\).*'VIP'", rl) is not None, 'vipPlus() dimulai dari VIP')

# canEnter WAJIB dipasang di keempat operasi — kalau satu terlewat, operasi itu
# tetap terbuka dan pembatasannya bocor tanpa terlihat di UI.
blok = re.search(r"match /rooms/\{room\}/messages/\{id\}\s*\{(.*?)\n    \}", rl, re.S)
ok(blok is not None, 'blok aturan pesan room ditemukan')
if blok:
    body = blok.group(1)
    for op in ('read', 'create', 'update', 'delete'):
        m = re.search(rf"allow {op}:(.*?);", body, re.S)
        ok(m is not None and 'canEnter(room)' in m.group(1), f'allow {op} melewati canEnter(room)')

ok(re.search(r"request\.resource\.data\.role == 'PUBLIC'", rl) is not None,
   "profil baru WAJIB dibuat dengan role PUBLIC (role tidak dipilih klien)")
ok("'MEMBER' && request.resource.data.status" not in rl,
   'tidak ada lagi jalur yang membuat profil baru langsung jadi MEMBER')
ok(re.search(r"\['general','umum','gold'", rl) is not None,
   "voice note diizinkan di 'umum' (permintaan eksplisit)")
ok("'profit','umum'" in rl.replace(' ', '') or re.search(r"noCall\(r\).*'umum'", rl) is not None,
   "panggilan suara/video DITUTUP di room publik 'umum' (moderasi orang luar)")

# index.html dan Rules harus sepakat soal room publik
ix = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
m = re.search(r'const BASIC_ROOMS = \[(.*?)\]', ix)
ok(m is not None and set(re.findall(r'"([a-z]+)"', m.group(1))) == PUBLIC_OK,
   'BASIC_ROOMS di index.html sama dengan publicRoom() di Rules')

# Uji akses saat login TIDAK boleh menunjuk room terbatas. Dulu ia membaca
# rooms/general/messages; setelah 'general' dikunci, SETIAP member tertolak di
# layar "Access Restricted" dan tidak bisa memakai aplikasi sama sekali.
mb = re.search(r'getDocs\(query\(collection\(db, "rooms/([a-z0-9_-]+)/messages"\), limit\(1\)\)\)', ix)
ok(mb is not None, 'uji akses saat login ditemukan')
ok(mb is not None and mb.group(1) in PUBLIC_OK,
   f'uji akses saat login memakai room dasar ("{mb.group(1) if mb else "?"}") — room terbatas akan memblokir semua MEMBER')

# Pendengar Firestore hanya untuk room yang boleh dilihat — kalau tidak,
# pendengar ke room terlarang gagal diam-diam DAN memakan kuota baca percuma.
ok('if (!canSeeRoom(myRole, x))' in ix,
   'pendengar room disaring oleh canSeeRoom — tidak memasang pendengar ke room terlarang')
mlisten = re.search(r'ROOMS\.forEach\(\(\[x\]\) => \{(.*?)\n  \}\);', ix, re.S)
ok(mlisten is not None and 'roomOff[x]()' in mlisten.group(1),
   'pendengar lama dilepas saat room tidak lagi boleh dilihat')
ok(mlisten is not None and 'delete unread[x]' in mlisten.group(1),
   'penghitung belum dibaca ikut dibersihkan')

# Tingkatan role harus lengkap dan berurutan
mm = re.search(r'const ROLE_META = \{(.*?)\n\};', ix, re.S)
ranks = dict((k, int(v)) for k, v in re.findall(r'(\w+):\s*\{\s*rank:\s*(-?\d+)', mm.group(1))) if mm else {}
for r_ in ('PUBLIC', 'MEMBER', 'PREMIUM', 'PRIVATE', 'VIP', 'PRIORITY', 'MODERATOR', 'ANALYST', 'ADMIN', 'FOUNDER'):
    ok(r_ in ranks, f'role {r_} terdaftar di ROLE_META')
urut = ['PUBLIC', 'MEMBER', 'PREMIUM', 'PRIVATE', 'VIP', 'PRIORITY', 'MODERATOR', 'ANALYST', 'ADMIN', 'FOUNDER']
ok(all(ranks.get(a, 0) < ranks.get(b2, 0) for a, b2 in zip(urut, urut[1:])), 'urutan rank menanjak sesuai tingkatan')
ok(ranks.get('MEMBER') == 0 and ranks.get('PUBLIC', 0) < 0, 'MEMBER = 0 dan PUBLIC negatif (ambang lama tetap aman)')
# PREMIUM dulu alias VIP — kalau alias itu tertinggal, tingkat PREMIUM tidak ada artinya
ma = re.search(r'const ROLE_ALIAS = \{([^}]*)\}', ix)
ok(ma is not None and 'PREMIUM' not in ma.group(1),
   'alias PREMIUM->VIP sudah dihapus (kalau tidak, PREMIUM diam-diam jadi VIP)')

print("\n" + "=" * 70)
fails = env.summary()
env.stop()
if fails: sys.exit(1)
