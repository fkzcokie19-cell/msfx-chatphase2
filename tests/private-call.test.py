# Uji PANGGILAN SUARA PRIBADI 1-LAWAN-1 (v49).
#
# YANG DIBUKTIKAN DI SINI
#   - gerbang keamanannya benar-benar terpasang di Firestore Rules: peserta
#     diturunkan dari id dokumen (uidA_uidB), pemblokiran diperiksa dua arah,
#     hanya penerima yang boleh menjawab, riwayat tidak bisa dihapus
#   - signaling dibatasi ke dua peserta dan hanya kind offer/answer/ice
#   - kredensial TURN tidak pernah ada di frontend
#   - tombol panggil ada di header percakapan, dan overlay-nya tersembunyi
#     sampai ada panggilan
#   - fitur call room yang lama TIDAK tersentuh
#
# YANG TIDAK DIBUKTIKAN DI SINI — dan ini batas yang nyata
#   Audio dua arah sungguhan, ICE/TURN menembus jaringan seluler, perilaku
#   iPhone Safari/WebView, dan panggilan antar dua perangkat. Semua itu butuh
#   dua perangkat nyata dengan mikrofon; lingkungan uji ini headless dan tidak
#   punya keduanya. Penegakan Rules yang sesungguhnya juga belum teruji
#   (emulator: NOT TESTED, blocker B-2) — di sini Rules diuji sebagai ISI
#   BERKAS, bukan sebagai perilaku Firestore.
#
# Jalankan: python3 tests/private-call.test.py
import os, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import chatfs as C
from chatfs import UID
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env = C.Env(); ok = env.ok
RULES = open(os.path.join(ROOT, 'firestore.rules'), encoding='utf-8').read()
IX = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

def blok(pat):
    m = re.search(pat + r'\s*\{(.*?)\n    \}', RULES, re.S)
    return m.group(1) if m else ''

print("\n" + "=" * 70)
print("UJI PANGGILAN SUARA PRIBADI 1-LAWAN-1")
print("=" * 70)

# ------------------------------------------------------------------ A
print("\n--- A. gerbang keamanan di Rules ---")
call = blok(r'match /dmCalls/\{cid\}')
sig = blok(r'match /dmCalls/\{cid\}/signals/\{sid\}')
ok(bool(call), 'blok aturan dmCalls ditemukan')
ok(bool(sig), 'blok aturan signaling ditemukan')

ok('inPair(cid)' in call, 'akses dibatasi ke dua peserta yang diturunkan dari id dokumen')
ok(re.search(r"function callPair\(cid\).*cid\.split\('_'\)", RULES) is not None,
   "peserta diambil dari cid `uidA_uidB` — tanpa get() tambahan, tidak bisa diakali")
ok('callAllowed(cid)' in call, 'pemblokiran diperiksa sebelum panggilan dimulai')
ok(RULES.count('blocks/$(callPeer(cid))/users/$(request.auth.uid)') == 1
   and RULES.count('blocks/$(request.auth.uid)/users/$(callPeer(cid))') == 1,
   'pemblokiran diperiksa DUA ARAH (pemblokir maupun yang diblokir)')

m = re.search(r'allow read:(.*?);', call, re.S)
ok(m and 'request.auth.uid' in m.group(1)
   and 'resource.data.to' in m.group(1) and 'resource.data.from' in m.group(1),
   'allow read hanya untuk dua peserta (dicocokkan dari isi dokumen, bukan id)')
m = re.search(r'allow create:(.*?);', call, re.S)
ok(m and 'callAllowed(cid)' in m.group(1) and 'ringFields(cid)' in m.group(1),
   'allow create menuntut izin + bentuk dokumen yang sah')
ok("request.resource.data.from == request.auth.uid" in RULES,
   'pemanggil tidak bisa mengaku sebagai orang lain')
ok("resource.data.to == request.auth.uid" in call,
   'hanya PENERIMA yang boleh menjawab/menolak')
ok(re.search(r'allow delete: if false', call) is not None,
   'riwayat panggilan tidak bisa dihapus sepihak oleh peserta')

ok("request.resource.data.kind in ['offer','answer','ice']" in sig,
   'signaling dibatasi ke offer/answer/ice saja')
ok('resource.data.to == request.auth.uid' in sig, 'signal hanya terbaca oleh tujuannya')
ok('size() < 20000' in sig, 'ukuran payload signaling dibatasi')
ok('allow update: if false' in sig, 'signal tidak bisa diubah setelah dikirim')

# `ringFields` memakai cid sebagai ARGUMEN — wildcard {cid} tidak terlihat dari
# scope luar, dan kalau salah, Rules tidak akan ter-compile sama sekali.
ok(re.search(r'function ringFields\(cid\)', RULES) is not None,
   'ringFields menerima cid sebagai argumen (wildcard tidak bocor ke scope luar)')
ok(re.search(r'function ringFields\(\)', RULES) is None,
   'tidak ada versi ringFields tanpa argumen yang akan gagal compile')

# ------------------------------------------------------------------ B
print("\n--- B. rahasia tidak ada di frontend ---")
ok('/.netlify/functions/turn' in IX, 'kredensial TURN diambil dari backend')
ok(not re.search(r'apiKey=(?!API_KEY_ANDA)[A-Za-z0-9_\-]{8,}', IX),
   'tidak ada NILAI apiKey TURN di frontend (placeholder di komentar tidak dihitung)')
ok(not re.search(r'["\']turns?:[^"\']+["\']', IX),
   'tidak ada URL turn:/turns: berkredensial yang ditanam di frontend')
ok(not re.search(r'credential\s*:\s*["\'][^"\']{6,}', IX),
   'tidak ada field credential TURN berisi nilai di frontend')

# ------------------------------------------------------------------ C
print("\n--- C. fitur call room lama tidak tersentuh ---")
ok('function joinCall(' in IX, 'joinCall (call mesh per-room) masih ada')
ok("CALL_ROOMS = [" in IX, 'daftar room yang boleh call masih ada')
ok(blok(r'match /calls/\{room\}/peers/\{uid\}') != '', 'aturan call room lama masih ada')
ok('dmCalls' not in blok(r'match /calls/\{room\}/peers/\{uid\}'),
   'aturan call room tidak tercampur dengan panggilan pribadi')

# ------------------------------------------------------------------ D
print("\n--- D. perilaku klien ---")
ok('pcCid = (a, b) => [a, b].sort().join("_")' in IX,
   'id panggilan memakai skema yang sama dengan id percakapan (terurut)')
ok('peerUid === u.uid' in IX, 'menelepon diri sendiri dicegah di klien')
ok('if (pc) {' in IX and 'cegah sesi ganda' in IX, 'sesi panggilan ganda dicegah')
ok('getTracks().forEach((t) => t.stop())' in IX,
   'mikrofon dilepas saat panggilan selesai (lampu mic harus mati)')
ok('c.unsubDoc && c.unsubDoc()' in IX and 'c.unsubSig && c.unsubSig()' in IX,
   'listener Firestore dilepas saat panggilan selesai (tidak menumpuk)')
ok('c.pc.close()' in IX, 'koneksi WebRTC ditutup saat panggilan selesai')
ok('deleteDoc(d.ref)' in IX, 'signal yang sudah diproses dihapus (tidak diproses dua kali)')
ok('PC_RING_MS' in IX and '60000' in IX, 'ada batas waktu dering -> tak terjawab')
ok('echoCancellation: true' in IX and 'noiseSuppression: true' in IX,
   'mikrofon diminta dengan peredam gema & derau (mencegah echo)')
ok('micErr(e)' in IX, 'izin mikrofon ditolak -> pesan yang menjelaskan, bukan diam')
ok('Memanggil…' in IX and 'Panggilan masuk…' in IX and 'Tersambung' in IX
   and 'Panggilan ditolak' in IX and 'Tidak terjawab' in IX and 'Panggilan berakhir' in IX,
   'seluruh status panggilan punya teksnya sendiri')
ok('CallKit' in IX, 'batasan iOS (tidak bisa membangunkan aplikasi tertutup) ditulis di kode')

# ------------------------------------------------------------------ E
print("\n--- Dx. jebakan & umpan balik ---")
ok("duration.value(2, 'm')" in RULES,
   'panggilan yang tersangkut di status ringing bisa ditimpa setelah 2 menit — tanpa ini dua orang yang sama tidak akan pernah bisa menelepon lagi')
ok("resource.data.startedAt < request.time" in RULES,
   'syarat tersangkut memakai waktu server, bukan klaim klien')
# Pesan panggilan tidak boleh ditulis ke #serr: elemen itu ada di dalam panel
# chat ROOM, yang tersembunyi saat pengguna berada di chat pribadi.
i = IX.index('async function pcStart(')
j = IX.index('pcEl("pc-cam") && (pcEl("pc-cam").onclick')
ok('callMsg(' not in IX[i:j],
   'modul panggilan tidak memakai callMsg (#serr tersembunyi saat di chat pribadi -> error tak terlihat)')
ok('function pcMsg(' in IX, 'ada jalur pesan panggilan yang selalu terlihat')
ok('shareNote(t)' in IX, 'saat overlay tertutup, pesan tampil sebagai pil melayang (posisi fixed)')

print("\n--- Dn. notifikasi panggilan ---")
PUSH = open(os.path.join(ROOT, 'netlify', 'functions', '_impl', 'push.js'), encoding='utf-8').read()
ok('"call"' in PUSH and 'kind === "call"' in PUSH, 'push mengenal jenis "call"')
ok('if (k.from !== u.localId) return out(403' in PUSH,
   'hanya PEMANGGIL yang bisa memicu notifikasi panggilan')
ok('if (k.status !== "ringing") return out(200, "skip")' in PUSH,
   'panggilan yang sudah dijawab/berakhir tidak mengirim notifikasi')
ok('startedAt || 0) > 60000' in PUSH, 'dokumen panggilan basi tidak bisa dipakai ulang untuk mengirim notifikasi')
ok('blocks/${dmTo}/users/${u.localId}' in PUSH, 'yang memblokir tidak menerima notifikasi panggilan')
ok('key = `call_${cid}_${k.startedAt' in PUSH, 'kunci anti-duplikat memuat waktu mulai -> satu panggilan, satu notifikasi')
ok('kind: "call", cid' in IX, 'klien meminta notifikasi dengan menyebut cid saja')
ok(re.search(r'kind: "call"[\s\S]{0,200}catch', IX) is not None,
   'kegagalan notifikasi tidak menggagalkan panggilan')
ok('CallKit' in PUSH, 'batas iOS (tidak bisa membangunkan aplikasi tertutup) ditulis juga di sisi server')

ok('kind === "call" ? (t.uid === dmTo' in PUSH,
   'notifikasi panggilan HANYA ke lawan bicara — tanpa cabang ini ia jatuh ke penyaring umum dan tersiar ke seluruh komunitas')
ok(PUSH.count('t.uid !== u.localId && t.p.push !== 0 && t.p[need] !== 0') == 1
   and 'call' not in PUSH.split('t.uid !== u.localId && t.p.push !== 0')[0][-80:],
   'penyaring siaran umum tidak lagi menangkap jenis panggilan')

print("\n--- De. kegagalan harus terlihat ---")
ok('() => {}\n  );' not in IX[IX.index('function pcListenSignals'):IX.index('async function pcStart(')],
   'error signaling tidak ditelan diam-diam')
ok('Panggilan masuk tidak bisa dipantau' in IX,
   'gagal memantau panggilan masuk dilaporkan — tanpa ini, telepon tidak pernah berdering tanpa petunjuk apa pun')
ok('Rules dmCalls belum ter-publish' in IX,
   'penyebab paling sering (Rules belum publish) disebut langsung di pesannya')
ok('Status panggilan tidak terbaca' in IX, 'error pembacaan status panggilan dilaporkan')

ok('where("to", "==", u.uid))' in IX and 'where("status", "==", "ringing")' not in IX,
   'pendengar panggilan masuk memakai SATU penyaring — dua penyaking kesamaan bisa menuntut composite index, dan tanpa index itu telepon tidak pernah berdering')

print("\n--- Dq. pendengar harus bisa membaca ---")
ok('resource.data.to == request.auth.uid || resource.data.from == request.auth.uid' in RULES,
   'syarat baca panggilan berbasis isi dokumen -> cocok dengan query where(to==saya); syarat berbasis id bisa membuat query ditolak dan telepon tidak pernah berdering')
ok('allow read: if active() && inPair(cid);' not in RULES,
   'tidak ada lagi syarat baca yang hanya mengandalkan id dokumen')
ok('if (pc && !pc.t0)' in IX,
   'sesi tersangkut dibersihkan — kalau tidak, ia memblokir SEMUA panggilan masuk berikutnya tanpa gejala')

print("\n--- Dk. mengangkat dari notifikasi ---")
SW = open(os.path.join(ROOT, 'firebase-messaging-sw.js'), encoding='utf-8').read()
ok('kind: "call"' in PUSH, 'push menandai notifikasi panggilan dengan kind=call')
ok('d.kind === "call"' in SW, 'service worker membedakan notifikasi panggilan dari pesan biasa')
ok('{ action: "accept", title: "Terima" }' in SW and '{ action: "reject", title: "Tolak" }' in SW,
   'notifikasi panggilan membawa tombol Terima/Tolak (Android; iOS mengabaikannya tanpa error)')
ok('requireInteraction: d.prio === "URGENT" || call' in SW,
   'notifikasi panggilan bertahan, tidak hilang sendiri')
ok('{ call: cid, act }' in SW, 'ketukan notifikasi panggilan mengirim perintah panggilan, bukan "buka percakapan"')
ok('"?call=" + cid' in SW, 'aplikasi yang tertutup dibuka langsung ke layar angkat telepon')
ok('function pcFromNotif(' in IX, 'klien punya penangan khusus untuk ketukan notifikasi panggilan')
ok('e.data.call' in IX, 'pesan dari service worker ditangani sebagai panggilan lebih dulu')
ok('qp.get("call")' in IX, 'parameter ?call= dibaca saat aplikasi dibuka dari notifikasi')
ok('qp.delete("call")' in IX, 'parameter dibersihkan setelah dipakai (muat ulang tidak memicu ulang)')
ok('Panggilan sudah berakhir atau tidak terjawab' in IX,
   'kalau panggilan sudah lewat, pengguna diberi tahu alih-alih menunggu selamanya')
ok('getDoc(doc(db, "dmCalls", cid))' in IX,
   'ketukan notifikasi MEMBACA dokumen panggilan langsung — tidak menunggu pendengar query, sehingga tombol angkat tetap bekerja walau query bermasalah')
ok('Tidak bisa membuka panggilan: Rules dmCalls belum ter-publish' in IX,
   'kalau pembacaan ditolak, sebabnya disebut langsung')
ok(IX.index('getDoc(doc(db, "dmCalls", cid))') < IX.index('function pcWatchIncoming'),
   'jalur notifikasi berdiri sendiri, tidak bergantung pada pendengar')

print("\n--- Dv. panggilan video ---")
ok("request.resource.data.video is bool" in RULES,
   'jenis panggilan (video) WAJIB ada di dokumen -> penerima tahu sebelum menjawab')
ok("'video'" in re.search(r'function ringFields\(cid\).*?hasOnly\(\[(.*?)\]\)', RULES, re.S).group(1),
   "field video masuk daftar yang boleh ditulis")
ok('let pcFace = "user"' in IX and "facingMode: pcFace" in IX,
   'panggilan video mulai dari kamera depan (bisa dibalik ke belakang saat panggilan berjalan)')
ok(re.search(r'width: \{ ideal: 640 \}', IX) is not None,
   'resolusi dibatasi — panggilan seluler lebih sering gagal karena bitrate daripada ketajaman')
ok('pcEl("pc-cam")' in IX, 'ada tombol kamera on/off saat panggilan video')
ok('getVideoTracks()[0]' in IX, 'tombol kamera mematikan track video, bukan menutup panggilan')
ok('playsinline' in IX, 'video memakai playsinline — tanpa itu iOS membajak ke pemutar layar penuh')
ok(IX.count('id="pc-local"') == 1 and 'muted' in re.search(r'<video id="pc-local"[^>]*>', IX).group(0),
   'pratinjau diri sendiri selalu bisu (mencegah suara sendiri terdengar balik)')
ok('const other = vid ? pcEl("pc-audio") : pcEl("pc-remote")' in IX,
   'stream tidak dipasang ke <audio> DAN <video> sekaligus (mencegah audio dobel)')
ok('"pc-audio", "pc-remote", "pc-local"' in IX,
   'semua elemen media dilepas saat selesai — <video> yang menahan srcObject bisa membuat kamera tetap menyala')
# Kamera BERMASALAH (tidak ada / dipakai aplikasi lain) -> turun jadi panggilan
# suara. Kamera DITOLAK pengguna -> berhenti, karena permintaan kedua hanya
# memunculkan dialog izin kedua beruntun. Keduanya diputuskan di satu tempat,
# acquireCallMedia, yang perilakunya diuji berjalan di tests/call-perm.test.js.
ok('async function acquireCallMedia' in IX,
   'keputusan izin mikrofon/kamera ada di satu fungsi yang bisa diuji')
ok(IX.count('acquireCallMedia(') >= 3,
   'pemanggil DAN penerima memakai keputusan izin yang sama')
ok(re.search(r'if \(!wantVideo \|\| permDenied\(e\)\) throw e;', IX) is not None,
   'izin yang DITOLAK pengguna tidak dicoba ulang (tidak ada dialog izin kedua)')
ok(re.search(r'mic: await get\(false\), video: false', IX) is not None,
   'kamera bermasalah -> turun jadi panggilan suara, bukan panggilan dibatalkan')
ok('Panggilan video masuk…' in IX, 'penerima melihat bahwa ini panggilan video')

print("\n--- E. tampilan ---")
with sync_playwright() as pw:
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    for w in (390, 1024):
        p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], w=w, h=800, seed=C.world())
        pg = p.pg; pg.wait_for_timeout(1100)
        ok(pg.evaluate("()=>!!document.getElementById('dmcall')"), f'{w}px: tombol panggil ada di header percakapan')
        ok(pg.evaluate("()=>!!document.getElementById('dmvideo')"), f'{w}px: tombol panggil video ada di header percakapan')
        ok(pg.evaluate("()=>document.getElementById('pc-vwrap').hidden"),
           f'{w}px: area video tersembunyi selama tidak ada panggilan video')
        ok(pg.evaluate("()=>document.getElementById('pcall').hidden"),
           f'{w}px: overlay panggilan tersembunyi selama tidak ada panggilan')
        same = pg.evaluate("""()=>{const a=document.getElementById('dmcall'),b=document.getElementById('dmmenu');
            return !!a&&!!b&&a.className===b.className;}""")
        ok(same, f'{w}px: tombol panggil memakai kelas tombol header yang sama (.ic) — ukuran sentuhnya diuji di chat-ui')
        ok(not p.errs, f'{w}px: tidak ada error halaman ({p.errs[:1]})')
        p.ctx.close()
    b.close()

# ------------------------------------------------------------------ F
print("\n--- F. diagnostik panggilan (?calldiag=1) ---")
# Dibuat setelah beberapa hipotesis meleset: alat ukur di perangkat PENERIMA.

ok("async function pcDiag()" in IX, 'fungsi pcDiag ada')
ok("async function pcShowDiag()" in IX, 'pcShowDiag ada')
ok('get("calldiag") === "1"' in IX, 'dipicu oleh ?calldiag=1')
ok('location.hash === "#calldiag"' in IX, 'dipicu juga oleh #calldiag')
ok(re.search(r'pcWatchIncoming\(u\);[\s\S]{0,1200}?pcShowDiag', IX) is not None,
   'dipasang di boot(), setelah pendengar panggilan')

_dg = IX.split("async function pcDiag()")[1].split("async function pcShowDiag()")[0]
ok(re.search(r'getDocs\(\s*query\(\s*collection\(db,\s*"dmCalls"\)\s*,\s*where\("to",\s*"==",\s*u\.uid\)', _dg) is not None,
   'menjalankan PERSIS query yang dipakai pendengar panggilan masuk')
ok('permission-denied' in _dg and 'Rules dmCalls belum ter-publish' in _dg,
   'menamai permission-denied sebagai Rules belum ter-publish')
ok('Status profil' in _dg, "melaporkan status profil (active() menuntutnya)")
ok('emailVerified' in _dg, 'melaporkan email terverifikasi (ok() menuntutnya)')
ok('pcIncomingUnsub' in _dg and 'Pendengar panggilan masuk terpasang' in _dg,
   'melaporkan apakah pendengar benar-benar terpasang')
ok('RTCPeerConnection' in _dg, 'melaporkan ketersediaan WebRTC')
ok('isSecureContext' in _dg, 'melaporkan konteks aman (HTTPS)')
ok('getUserMedia' in _dg, 'melaporkan ketersediaan mikrofon')

for bad in ("setDoc(", "updateDoc(", "addDoc(", "deleteDoc(", "pcStart("):
    ok(bad not in _dg, 'hanya membaca: tidak ada ' + bad.rstrip("("))

_sh = IX.split("async function pcShowDiag()")[1].split("function pcWatchIncoming")[0]
ok('"shr"' not in _sh,
   'panel tidak memakai kelas .shr — shareNote() memakai querySelector(".shr") dan akan menimpanya')
ok('"pcdiag"' in _sh and "#pcdiag{" in IX, 'panel punya elemen dan gaya sendiri (#pcdiag)')
ok("innerHTML" not in _sh, 'panel memakai textContent, bukan innerHTML')
ok("Tutup" in _sh, 'panel bisa ditutup')
ok("min-height:44px" in _sh, 'tombol tutup memenuhi 44px')

# ------------------------------------------------------------------ G
print("\n--- G. pemeriksa versi build (penyebab 'hanya jalan lewat ?calldiag=1') ---")
import json as _json
_vj = os.path.join(ROOT, "version.json")
ok(os.path.exists(_vj), 'version.json ada')
_bid = _json.load(open(_vj, encoding='utf-8')).get('build', '') if os.path.exists(_vj) else ''
ok(bool(_bid) and _bid != 'dev', 'version.json punya nomor build (%s)' % _bid)
_vdata = _json.load(open(_vj, encoding='utf-8')) if os.path.exists(_vj) else {}
# v49: dulu asersi ini mengunci 'v48' secara tetap, jadi harus disunting tiap rilis dan gagal
# di rilis berikutnya karena alasan yang tidak ada hubungannya dengan panggilan. Yang sebenarnya
# perlu dijaga adalah MAKSUDNYA: stamp-build.py harus MENGGABUNG, bukan menimpa version.json
# sampai field yang dipakai deploy-check.html ikut hilang.
_vv, _vn = str(_vdata.get('version', '')), str(_vdata.get('name', ''))
ok(_vv.startswith('v') and len(_vv) >= 3 and _vn.startswith('MSFX-') and _vv in _vn,
   'pencap build TIDAK menimpa field lama version.json (dipakai deploy-check.html): version=%s name=%s' % (_vv, _vn))
_m = re.search(r'const BUILD = "([^"]*)";', IX)
ok(_m is not None, 'index.html punya konstanta BUILD')
ok(_m and _m.group(1) == _bid,
   'BUILD di index.html cocok dengan version.json — kalau meleset, SEMUA pengguna akan terus melihat bilah "versi baru"')

_vc = IX.split('function verCheck()')[1].split('})();')[0] if 'function verCheck()' in IX else ''
_vcc = re.sub(r'/\*[\s\S]*?\*/|//[^\n]*', '', _vc)   # tanpa komentar
ok(bool(_vc), 'modul verCheck ada')
ok('"/version.json' in _vc and 'cache: "no-store"' in _vc, 'version.json diambil tanpa cache')
ok('visibilitychange' in _vc, 'diperiksa lagi saat aplikasi kembali terlihat')
ok('location.reload' not in _vcc,
   'TIDAK memakai location.reload() — di iOS itu bisa menyajikan dokumen lama yang sama')
ok('searchParams.set("v"' in _vc and 'location.replace' in _vc,
   'muat ulang memakai URL baru (parameter sekali pakai) supaya benar-benar mengambil halaman baru')
ok('searchParams.delete("v")' in _vc and 'history.replaceState' in _vc,
   'parameter pemecah cache dibersihkan dari URL setelah dipakai')
ok('BUILD === "dev"' in _vc, 'build lokal (dev) tidak memunculkan bilah')

ok(re.search(r'for = "/version\.json"\s*\n\s*\[headers\.values\]\s*\n\s*Cache-Control = "no-store"',
             open(os.path.join(ROOT, 'netlify.toml'), encoding='utf-8').read()) is not None,
   'netlify.toml menyajikan version.json dengan no-store')

ok(re.search(r'visibilitychange[\s\S]{0,260}?pcWatchIncoming\(c\)', IX) is not None,
   'pendengar panggilan dipasang ulang saat aplikasi kembali terlihat')
ok('boot.vis' in IX, 'pemasangan ulang hanya didaftarkan sekali (tidak menumpuk tiap boot)')

# ------------------------------------------------------------------ H
print("\n--- H. TURN benar-benar dipakai, dan media benar-benar diputar ---")
# Tiga bug nyata yang ditemukan dari laporan perangkat (28 Okt): suara tidak
# terdengar, video lawan hitam, panggilan putus ~18 detik. Satu penyebab utama:
# jawaban /functions/turn salah dibaca sehingga TURN tidak pernah terpakai.

_ice = IX.split("async function pcIce()")[1].split("\n}")[0]
ok("Array.isArray(j) ? j :" in _ice,
   'jawaban TURN dibaca sebagai ARRAY — bentuk yang benar-benar dikirim /functions/turn')
ok("j.iceServers" in _ice, 'bentuk {iceServers:[…]} tetap diterima (kompatibel ke belakang)')
ok("ICE.iceServers.concat(list)" in _ice, 'server TURN digabung dengan STUN, bukan menggantikannya')
ok("noTurn = true" in _ice, 'ketiadaan TURN DICATAT, tidak ditelan diam-diam')

# Backend memang mengirim array telanjang — inilah sumber ketidakcocokannya.
_turn = open(os.path.join(ROOT, "netlify/functions/_impl/turn.js"), encoding="utf-8").read()
# Yang dijaga MAKSUDNYA: apa pun penyedianya (Cloudflare atau Metered), badan
# balasan sukses harus berupa ARRAY telanjang, bukan dibungkus {iceServers:…} —
# karena itulah bentuk yang dibaca klien. Bukti perilakunya (kedua penyedia
# dijalankan sungguhan) ada di tests/turn-backend.test.js.
ok('Array.isArray(l) ? l : []' in _turn,
   'jalur Metered mengirim ARRAY telanjang')
ok(re.search(r'code:\s*200,\s*body:\s*\[\{\s*urls', _turn) is not None,
   'jalur Cloudflare juga mengirim ARRAY telanjang')
ok(re.search(r'body:\s*\{\s*iceServers', _turn) is None,
   'tidak ada jalur yang membungkus hasil dalam {iceServers:…}')
ok('CF_TURN_KEY_ID' in _turn and 'METERED_DOMAIN' in _turn,
   'kedua penyedia TURN didukung, Metered tidak dibuang')

# Jalur panggilan ROOM sudah benar sejak awal; keduanya harus tetap sepakat.
_room = re.search(r"const l = await \(await fetch\(TURN_API[^;]*;[^;]*;\s*if \(Array\.isArray\(l\) && l\.length\)", IX, re.S)
ok(_room is not None, 'jalur panggilan room juga membaca array (acuan yang sudah benar)')

# Ketukan "untuk melanjutkan" harus benar-benar melakukan sesuatu
ok("function pcTryPlay" in IX and "function pcResume" in IX, 'ada jalur coba-putar dan lanjutkan')
_res = IX.split("function pcResume()")[1].split("\n}")[0]
ok("unlockAudio" in _res, 'melanjutkan juga membuka kunci audio')
ok('"pc-audio"' in _res and '"pc-remote"' in _res, 'audio DAN video lawan bicara sama-sama dicoba ulang')
ok(re.search(r'\["touchend", "pointerup", "click"\][\s\S]{0,160}?if \(pc\) pcResume\(\)', IX) is not None,
   'ketukan layar BENAR-BENAR memanggil pcResume — dulu pesannya jalan buntu')
ok(re.search(r'visibilitychange[\s\S]{0,120}?pcResume', IX) is not None,
   'kembali dari latar juga mencoba memutar ulang')
_try = IX.split("function pcTryPlay(el, viaGesture)")[1].split("\n}")[0]
ok("Ketuk layar untuk melanjutkan" in _try, 'pesan ditampilkan saat play() ditolak sepenuhnya')
ok("pc.blocked = false" in _try, 'pesan DIHAPUS begitu pemutaran bersuara berhasil')
ok("Ketuk layar untuk melanjutkan" not in IX.split("function pcAttach")[1].split("\n}")[0],
   'pcAttach tidak lagi menulis pesan itu langsung (satu jalur saja)')

# Kegagalan ICE harus menyebut sebabnya
ok('pc.noTurn ? "Koneksi gagal — server relay (TURN) tidak tersedia"' in IX,
   'kegagalan saat TURN tidak ada disebut apa adanya, bukan "koneksi gagal" samar')

# ------------------------------------------------------------------ I
print("\n--- I. gambar muncul walau suara masih terkunci ---")
_tp = IX.split("function pcTryPlay(el, viaGesture)")[1].split("\n}")[0]
ok("el.muted = true" in _tp,
   'kalau play() ditolak, dicoba lagi dengan DIBISUKAN — autoplay bisu selalu diizinkan iOS')
ok("Ketuk layar untuk menyalakan suara" in _tp,
   'saat berhasil tapi masih bisu, pesannya menyebut SUARA, bukan "melanjutkan" yang samar')
_pr = IX.split("function pcResume()")[1].split("\n}")[0]
ok("el.muted = false" in _pr, 'ketukan BENAR-BENAR membuka bisu (gestur yang sah untuk itu)')
ok('setSess("play-and-record")' in _pr, 'sesi audio iOS ikut disetel saat melanjutkan')

_ot = IX.split("peer.ontrack = (ev) =>")[1].split("peer.onicecandidate")[0]
ok("pc.remote" in _ot and "new MediaStream()" in _ot,
   'track dikumpulkan ke SATU stream sendiri, tidak bergantung ev.streams[0]')
ok("ev.streams && ev.streams[0]" in _ot, 'ev.streams tetap dipakai bila tersedia')
_at = IX.split("function pcAttach(stream)")[1].split("\n}")[0]
ok('typeof stream.getVideoTracks !== "function"' in _at,
   'pcAttach tahan terhadap stream kosong — dulu melempar diam-diam di dalam handler')

print("\n--- J. panggilan melaporkan jalur medianya sendiri ---")
ok("async function pcReport(peer)" in IX, 'ada laporan diri sekali per panggilan')
_rp = IX.split("async function pcReport(peer)")[1].split("\nasync function pcBuildPeer")[0]
ok("peer.getStats()" in _rp, 'fakta diambil dari getStats(), bukan dugaan')
ok('"relay TURN"' in _rp, 'membedakan jalur relay TURN')
ok('"STUN langsung"' in _rp and '"langsung (LAN)"' in _rp, 'membedakan STUN langsung dan LAN')
ok("inbound-rtp" in _rp, 'melaporkan apakah RTP benar-benar masuk')
ok("pc.reported" in _rp, 'hanya sekali per panggilan, tidak mengganggu')
ok(re.search(r'if \(s === "connected"\) \{ pcSet\("pc-st", "Tersambung"\); setTimeout\(\(\) => pcReport\(peer\)', IX) is not None,
   'laporan dijalankan setelah tersambung')

# ------------------------------------------------------------------ K
print("\n--- K. rute suara iOS + tata letak video ---")
ok('id="pc-spk"' in IX, 'tombol Speaker ADA di markup (dulu hanya dirujuk, tidak pernah dibuat)')
_rt = IX.split("function pcRoute(spk)")[1].split("\n}")[0]
ok('setSess(pc.spk ? "playback" : "play-and-record")' in _rt,
   '"playback" untuk pengeras suara, "play-and-record" untuk earpiece')
ok("readyState !== \"live\"" in _rt or 't.readyState !== "live"' in _rt,
   'ada jaring pengaman: kalau mikrofon mati di mode speaker, dikembalikan sendiri')
ok("pcRoute(false)" in _rt, 'pengembalian otomatis benar-benar dilakukan')
# Bawaan diubah 28 Okt: pengeras suara menyala untuk SEMUA panggilan.
# Meniru aplikasi telepon (suara -> earpiece) keliru di web karena tidak ada
# sensor jarak; akibatnya panggilan suara terdengar "tidak ada suara".
ok(re.search(r'pcRoute\(true\);', IX) is not None,
   'pengeras suara menyala untuk SEMUA jenis panggilan, bukan video saja')
ok('pcRoute(!!pc.video)' not in IX, 'tidak ada lagi bawaan earpiece untuk panggilan suara')
ok('tidak ada sensor jarak' in IX, 'alasannya didokumentasikan supaya tidak dikembalikan tanpa sadar')
_tp2 = IX.split("function pcTryPlay(el, viaGesture)")[1].split("\n}")[0]
ok("SUARA TERKUNCI" in _tp2,
   'pada panggilan suara, status terkunci ditulis tegas (tanpa gambar, sunyi total tidak terjelaskan)')
ok('pc.video ? "Ketuk layar untuk menyalakan suara"' in _tp2,
   'panggilan video tetap memakai pesan yang lebih lembut karena gambarnya sudah jalan')
ok(re.search(r'pc-spk"\)\.onclick = \(\) => \{ pcRoute\(!\(pc && pc\.spk\)\)', IX) is not None,
   'tombol benar-benar mengganti rute, bukan hiasan')

_pv = IX.split("function pcView(state)")[1].split("\n}")[0]
ok('setAttribute("data-mode", "video")' in _pv, 'mode layar penuh dinyalakan untuk panggilan video')
ok('state === "active"' in _pv and 'vid && state === "active"' in _pv,
   'layar penuh hanya SETELAH tersambung — saat berdering belum ada gambar')
ok('removeAttribute("data-mode")' in _pv, 'mode dilepas saat panggilan selesai')
ok('pcShow("pc-spk", state === "active")' in _pv, 'tombol Speaker muncul saat panggilan aktif')
ok('#pcall[data-mode="video"] .pc-vwrap{position:absolute;inset:0' in IX,
   'video lawan bicara jadi latar seluruh layar')
ok('#pcall[data-mode="video"] #pc-local{' in IX, 'video sendiri jadi kotak kecil mengambang')
ok(re.search(r'#pcall\[data-mode="video"\] \.pc-b\{min-width:0;width:(\d+)px;height:\1px;border-radius:50%', IX) is not None,
   'kontrol jadi tombol bulat di bawah (ukurannya diukur sungguhan di bagian O)')
ok('env(safe-area-inset-bottom' in IX.split('#pcall[data-mode="video"] .pc-act{')[1].split("}")[0],
   'kontrol menghindari area gestur bawah iPhone')

# ------------------------------------------------------------------ L
print("\n--- L. diagnostik melaporkan TURN dan AI ---")
_dg2 = IX.split("async function pcDiag()")[1].split("async function pcShowDiag()")[0]
ok("TURN_API" in _dg2, 'diagnostik benar-benar memanggil endpoint TURN')
ok("TURN BELUM DIKONFIGURASI" in _dg2 and "METERED_DOMAIN" in _dg2,
   'kalau TURN belum disetel, nama environment variable-nya disebut langsung')
# Kata "siap" sengaja dibuang: server yang TERDAFTAR belum tentu BISA DIPAKAI
# (kredensial kedaluwarsa / kuota habis), dan selisih itu persis yang membuat
# sebagian peserta macet di "Connecting". Diagnostik wajib melaporkan hasil
# alokasi relay yang sebenarnya, bukan sekadar menghitung server.
ok("server relay terdaftar" in _dg2, 'jumlah server TURN dilaporkan')
ok("server relay siap" not in _dg2, 'tidak lagi menyebut server terdaftar sebagai "siap"')
ok("probeTurn(" in _dg2, 'diagnostik mencoba alokasi relay sungguhan')
ok("TURN BISA DIPAKAI" in _dg2 and "TURN TIDAK BISA DIPAKAI" in _dg2,
   'diagnostik memisahkan TURN yang hidup dari yang gagal alokasi')
ok("tr.status === 502" in _dg2, 'penolakan dari penyedia TURN dibedakan dari belum dikonfigurasi')
ok('action: "config"' in _dg2, 'status AI dibaca dari backend, bukan ditebak')
ok("TIDAK ADA KUNCI" in _dg2, 'ketiadaan kunci model disebut apa adanya')
ok("providers.gemini" in _dg2 and "providers.anthropic" in _dg2,
   'melaporkan kunci mana yang terpasang')
ok("Bot Companion:" in _dg2, 'status bot (aktif/mati, room, mode) ikut dilaporkan')
ok("sk-ant" not in _dg2 and "AIza" not in _dg2, 'diagnostik tidak pernah menampilkan nilai kunci')
for bad in ("setDoc(", "updateDoc(", "addDoc(", "deleteDoc("):
    ok(bad not in _dg2, 'diagnostik tetap hanya membaca: tidak ada ' + bad.rstrip("("))

# ------------------------------------------------------------------ M
print("\n--- M. kamera belakang, tukar tampilan, dan tampilan ala aplikasi panggilan ---")
ok('id="pc-flip"' in IX, 'tombol ganti kamera ada')
_fl = IX.split("async function pcFlip()")[1].split("\n}")[0]
ok('facingMode: { ideal: want }' in _fl, 'meminta kamera depan/belakang lewat facingMode')
ok("replaceTrack(nt)" in _fl,
   'track DIGANTI pada sambungan berjalan — tidak membangun ulang koneksi (panggilan tidak putus)')
ok("tidak tersedia di perangkat ini" in _fl,
   'perangkat tanpa kamera belakang diberi tahu, bukan dibiarkan layar hitam')
ok("pc.flipping" in _fl, 'penjaga agar tombol tidak bisa ditekan bertubi-tubi')
ok("old.stop()" in _fl, 'kamera lama dimatikan — lampu kamera tidak tertinggal menyala')
ok(re.search(r'pcFace = "user";\s*//.*kamera depan', IX) is not None,
   'panggilan berikutnya selalu mulai dari kamera depan')

ok('b.classList.toggle("swap")' in IX, 'ketuk kotak kecil untuk bertukar tempat')
ok(re.search(r'\["pc-local", "pc-remote"\]\.forEach[\s\S]{0,220}?toggle\("swap"\)', IX) is not None,
   'dua-duanya bisa diketuk untuk bertukar')
ok('#pcall[data-mode="video"].swap #pc-local{' in IX and '#pcall[data-mode="video"].swap #pc-remote{' in IX,
   'pertukaran dilakukan lewat GAYA saja')
_sw = IX.split('#pcall[data-mode="video"].swap #pc-remote{')[1].split("}")[0]
ok("srcObject" not in _sw, 'srcObject tidak disentuh saat bertukar — aliran media tidak terganggu')
ok('box.classList.remove("swap")' in IX, 'pertukaran direset saat panggilan selesai')

# Diuji MAKSUDNYA, bukan satu baris CSS tertentu: aturan boleh ditulis ulang
# asal jaminannya tetap. Yang dijaga: (a) ada aturan transform:none yang
# mencakup video panggilan pribadi DAN tile room call, (b) tidak ada satu pun
# cermin horizontal di seluruh berkas.
import re as _re
_rule = _re.search(r'([^\n{}]*#pc-local[^\n{}]*)\{([^}]*transform:\s*none[^}]*)\}', IX)
ok(_rule is not None, 'ada aturan transform:none untuk video panggilan')
_sel = _rule.group(1) if _rule else ''
ok('#pc-remote' in _sel, 'aturan itu mencakup video lawan bicara')
ok('.ct video' in _sel, 'aturan itu juga mencakup tile video room call')
ok('!important' in (_rule.group(2) if _rule else ''),
   'dipakai !important agar tidak kalah dari gaya bawaan WebView perangkat')
_mirror = [m for m in _re.findall(r'scaleX\(\s*-[\d.]+\s*\)', IX)]
ok(_mirror == [], f'tidak ada cermin horizontal di mana pun ({_mirror[:3]})')
ok('function pcUnmirror(' in IX, 'ada penjaga runtime pcUnmirror() untuk gaya inline WebView')
ok(IX.count('pcUnmirror()') >= 4,
   f'pcUnmirror dipanggil saat aliran dipasang & panggilan ditutup ({IX.count("pcUnmirror()")}x)')
ok("scaleX(-1)" not in IX, 'tidak ada pencerminan di mana pun')
ok('.pc-box::before{top:0' in IX and 'linear-gradient(180deg,rgba(0,0,0,.72)' in IX,
   'gradasi atas supaya nama terbaca di atas gambar terang')
ok('.pc-box::after{bottom:0' in IX, 'gradasi bawah untuk deretan tombol')
ok('pointer-events:none' in IX.split('.pc-box::before,#pcall[data-mode="video"] .pc-box::after{')[1].split("}")[0],
   'gradasi tidak menghalangi sentuhan')
_act = IX.split('#pcall[data-mode="video"] .pc-act{')[1].split("}")[0]
ok("border-radius:999px" in _act and "backdrop-filter:blur" in _act,
   'deretan tombol dalam wadah kapsul buram')

_rp2 = IX.split("async function pcReport(peer)")[1].split("\nasync function pcBuildPeer")[0]
ok('["pc-remote", "pc-audio"]' in _rp2,
   'penghitung track dibaca dari elemen yang benar-benar dipakai — dulu selalu melaporkan 0')

# ------------------------------------------------------------------ N
print("\n--- N. ikon tombol: SVG bersih, bukan emoji ---")
ok(IX.count('class="pc-i') >= 5, "setiap tombol panggilan punya ikon SVG")
ok('data-ic' not in IX, "emoji sebagai ikon sudah dibuang sepenuhnya")
for e in ("🎤", "🔊", "📹", "📞", "🔄"):
    ok(e not in IX.split('<div id="pcall"')[1].split("</div>\n\n<section")[0],
       "tidak ada emoji " + e + " di overlay panggilan")

# textContent pada tombol akan MENGHAPUS <svg> di dalamnya
ok("function pcLabel(id, text)" in IX, "ada pcLabel untuk mengganti teks saja")
_lb = IX.split("function pcLabel(id, text)")[1].split("\n\n")[0]
ok('querySelector(".pc-t")' in _lb, "pcLabel hanya menyentuh span teks, bukan isi tombol")
for bad_id in ("pc-mute", "pc-cam", "pc-spk"):
    ok(not re.search(r'\b' + bad_id.replace("-", "\\-") + r'"\)\.textContent', IX),
       bad_id + ": tidak ada lagi penulisan textContent yang menghapus ikon")
ok(IX.count("pcLabel(") >= 6, "semua perubahan label lewat pcLabel")

ok('.pc-b .pc-i{display:none}' in IX, "di tata letak kartu, tombol tetap berupa teks")
ok('#pcall[data-mode="video"] .pc-t{display:none}' in IX, "di mode video, teks disembunyikan dan ikon yang tampil")
ok('#pcall[data-mode="video"] .pc-b[aria-pressed="true"] .i-b{display:block}' in IX,
   "ikon berganti saat bisu / kamera mati / speaker aktif")
ok('#pcall[data-mode="video"] .pc-b[aria-pressed="true"]{background:#fff;color:#111}' in IX,
   "tombol aktif jadi putih dengan ikon gelap")
ok('#pc-end .pc-i{transform:rotate(133deg)}' in IX, "ikon akhiri berupa gagang telepon tertelungkup")
ok('stroke="currentColor"' in IX, "ikon mengikuti warna tombol, jadi kontras di latar putih maupun gelap")

# ------------------------------------------------------------------ O
print("\n--- O. deretan tombol video DIUKUR di peramban ---")
# Uji string saja tidak menangkap bug kekhususan CSS: `display:flex` pada
# `#pcall[data-mode=video] .pc-b` MENIMPA `[hidden]` bawaan peramban, sehingga
# tombol Terima/Tolak ikut tampil dan deretannya melebihi layar. Ini diukur.
with sync_playwright() as pw:
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    for w in (390, 430, 1024):
        p = C.CP(env, b, UID['me'], C.ROLES['me'], C.NAMES['me'], w=w, h=844, seed=C.world())
        pg = p.pg; pg.wait_for_timeout(900)
        r = pg.evaluate("""(vw)=>{
          const box=document.getElementById('pcall');
          box.hidden=false; box.setAttribute('data-mode','video');
          // keadaan panggilan video AKTIF: terima/tolak tersembunyi
          const vis={'pc-mute':1,'pc-spk':1,'pc-cam':1,'pc-end':1,'pc-accept':0,'pc-reject':0};
          Object.entries(vis).forEach(([id,on])=>{const e=document.getElementById(id); if(e) e.hidden=!on;});
          document.getElementById('pc-vwrap').hidden=false;
          const act=document.querySelector('#pcall .pc-act');
          const ar=act.getBoundingClientRect();
          const shown=[...act.querySelectorAll('.pc-b')].filter(x=>x.getBoundingClientRect().width>0);
          const sizes=shown.map(x=>Math.round(x.getBoundingClientRect().width));
          const hiddenShown=['pc-accept','pc-reject'].filter(id=>{
            const e=document.getElementById(id); return e && e.getBoundingClientRect().width>0;});
          return {n:shown.length, ids:shown.map(x=>x.id), sizes,
                  barW:Math.round(ar.width), barL:Math.round(ar.left), barR:Math.round(ar.right),
                  hiddenShown, docW:document.documentElement.scrollWidth, vw};
        }""", w)
        ok(not r['hiddenShown'], f'{w}px: tombol Terima/Tolak BENAR-BENAR tersembunyi saat panggilan aktif (tampil: {r["hiddenShown"]})')
        ok(r['n'] == 4, f'{w}px: tepat 4 tombol tampil, dapat {r["n"]} {r["ids"]}')
        ok(r['barL'] >= 0 and r['barR'] <= w, f'{w}px: deretan tombol muat di layar (kiri {r["barL"]}, kanan {r["barR"]})')
        ok(r['docW'] <= w + 1, f'{w}px: halaman tidak menggulir ke samping (lebar {r["docW"]})')
        ok(all(40 <= x <= 64 for x in r['sizes']), f'{w}px: ukuran tombol wajar 40-64px, dapat {r["sizes"]}')
        ok(not p.errs, f'{w}px: tidak ada error halaman ({p.errs[:1]})')
        p.ctx.close()
    b.close()

# ------------------------------------------------------------------ P
print("\n--- P. voice room: pencarian transceiver tahan-null ---")
# Gejala yang dilaporkan: kamera A tidak terlihat B, suara B tidak terdengar A.
# Sebab: `tr.receiver.track.kind` dibaca tanpa penjaga. `receiver.track` bisa
# null sebelum jalurnya dinegosiasi; mengaksesnya MELEMPAR, dan karena itu
# terjadi di dalam forEach/find, SELURUH loop berhenti di tengah.
_body = IX
_bad = [ln for ln in _body.split("\n")
        if "receiver.track.kind" in ln and not ln.strip().startswith(("//", "/*", "*"))
        and "tr.receiver && tr.receiver.track" not in ln]
ok(not _bad, "tidak ada lagi pembacaan receiver.track.kind tanpa penjaga: " + str(_bad[:1]))

ok("const trKind = (tr) =>" in IX, "ada pembaca jenis transceiver yang aman")
_tk = IX.split("const trKind = (tr) =>")[1].split("\n};")[0]
ok("tr.receiver && tr.receiver.track && tr.receiver.track.kind" in _tk, "receiver diperiksa null lebih dulu")
ok("tr.sender && tr.sender.track" in _tk, "jatuh ke sender bila receiver belum ada")
ok("try {" in _tk and "catch" in _tk, "tetap aman walau properti melempar")

ok("function pcTrx(pc)" in IX, "transceiver DISIMPAN, tidak dicari ulang tiap kali")
_tx = IX.split("function pcTrx(pc)")[1].split("\n}")[0]
ok("all[0]" in _tx and "all[1]" in _tx,
   "ada cadangan berdasarkan urutan pembuatan (audio dulu, lalu video) bila jenisnya belum terbaca")
ok("pc.tA = pc.addTransceiver" in IX and "pc.tV = pc.addTransceiver" in IX,
   "sisi penawar menyimpan transceiver saat membuatnya")

# Kegagalan video tidak boleh ikut membatalkan audio
ok(re.search(r'if \(pc\.tA\) \{ try \{[\s\S]{0,200}?catch[\s\S]{0,80}?\}\s*\n\s*if \(pc\.tV\) \{ try \{', IX) is not None,
   "audio dan video dipasang terpisah — gagal di video tidak membatalkan mikrofon")
ok("pc.tA = pc.tV = null" in IX, "rujukan transceiver dibersihkan saat koneksi dibuang")

# ------------------------------------------------------------------ Q
print("\n--- Q. voice room: pasangan yang gagal dipaksa lewat relay ---")
# Pola yang dilaporkan: dari 9 peserta, 4 mendengar dan 5 tidak — dan selalu
# orang yang sama. Itu ciri kegagalan PER-PASANGAN: jalur langsung tidak bisa
# menembus NAT lawan tertentu. Mengulang dengan cara yang sama akan gagal lagi.
ok('iceTransportPolicy: "relay"' in IX, 'ada mode paksa relay TURN')
_mk = IX.split("function mkPc(id, sid, offerer)")[1].split("pc.ontrack")[0]
ok("c.relay && c.relay.has(id)" in _mk, 'mode relay dipilih PER-PESERTA, bukan untuk semua')
ok("pc.relayOnly" in _mk, 'status relay ditandai pada koneksinya')
_rc = IX.split("function recover(id, now)")[1].split("\nfunction dropPc")[0]
ok("c.relay.add(id)" in _rc, 'peserta yang gagal ditandai untuk percobaan berikutnya')
ok("r.n >= 1" in _rc, 'relay dipaksa setelah kegagalan PERTAMA, bukan menunggu semua percobaan habis')
ok("Beralih ke relay TURN" in _rc, 'peralihan diberitahukan, tidak diam-diam')
ok("walau sudah lewat relay TURN" in _rc,
   'kalau relay pun gagal, pesannya mengatakan relay SUDAH dicoba — tidak lagi menyarankan hal yang sudah dilakukan')
ok("c.relay && c.relay.clear()" in IX, 'tanda relay dibersihkan saat keluar panggilan')
ok(re.search(r'const cfg = \(c\.relay && c\.relay\.has\(id\)\) \? \{ \.\.\.c\.ice, iceTransportPolicy: "relay" \} : c\.ice', IX) is not None,
   'konfigurasi relay menyalin server ICE yang sama, tidak membuang TURN yang sudah ada')

# ------------------------------------------------------------------ R
print("\n--- R. voice room: hemat bandwidth (perilakunya diuji di opus-tune) ---")
ok("function tuneOpus(sdp)" in IX, 'ada penyetel Opus')
ok("function setLocalTuned(pc, desc)" in IX, 'penyetelan dipakai lewat satu pintu')
_slt = IX.split("async function setLocalTuned(pc, desc)")[1].split("\n}")[0]
ok("catch (e)" in _slt and "setLocalDescription(desc)" in _slt,
   'kalau SDP yang disetel DITOLAK peramban, deskripsi asli dipakai — panggilan tidak boleh gagal demi hemat bandwidth')
ok(IX.count("setLocalTuned(pc,") >= 3, 'dipakai di penawaran, jawaban, dan ICE restart')
ok("async function capAudio(pc)" in IX, 'ada batas bitrate lapis kedua lewat API resmi')
_cap = IX.split("async function capAudio(pc)")[1].split("\n}")[0]
ok("maxBitrate: 24000" in _cap, 'batas bitrate sama dengan yang di SDP')
ok("catch (e) {}" in _cap, 'kegagalan setParameters tidak fatal')
ok('at.contentHint = "speech"' in IX, 'track ditandai sebagai suara percakapan, bukan musik')
ok(IX.count("capAudio(pc)") >= 2, 'batas bitrate dipasang di kedua sisi')

print("\n" + "=" * 70)
fails = env.summary()
env.stop()
if fails: sys.exit(1)
