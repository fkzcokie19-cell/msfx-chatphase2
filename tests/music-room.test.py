#!/usr/bin/env python3
# Uji STATIS MSFX MUSIC ROOM (v49) — penjaga janji-janji yang tidak boleh dilanggar diam-diam.
#
# Yang dijaga suite ini:
#   A. Tidak ada AUDIO Spotify yang disimpan, di-proxy, atau diputar di luar Embed resmi.
#   B. Client Secret Spotify tidak pernah muncul di berkas yang dikirim ke browser.
#   C. Modul musik tidak menyentuh Firebase sendiri — hanya lewat jembatan window.MSFX_MRX.
#   D. Rules usulan ada, tidak mengubah satu baris pun aturan lama, dan membatasi room ke daftar tetap.
#   E. firestore.rules yang AKTIF tidak disentuh (fitur ini menunggu persetujuan, tidak diam-diam dipasang).
#   F. Kuota Spark dijaga: tidak ada denyut posisi per detik yang menulis ke Firestore.
#
# BUKAN uji Firebase/Spotify/perangkat nyata. Semua pemeriksaan statis atas isi berkas.
# Jalankan: python3 tests/music-room.test.py
import io, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
read = lambda p: io.open(p, encoding="utf-8").read()
_p = _f = 0
fails = []
def ok(c, m):
    global _p, _f
    if c: _p += 1; print("PASS " + m)
    else: _f += 1; fails.append(m); print("FAIL " + m)

MR = read("music/mr.js")
MRL = read("music/mr-loader.js")
MRC = read("music/mr.css")
IDX = read("index.html")
FN = read("netlify/functions/_impl/spotify.js")
PROP = read("firestore-rules-v49-MUSIC-USULAN.txt")
PROP51 = read("firestore-rules-v51-MUSIC-USULAN.txt")
V50 = read("firestore-rules-v50-USULAN.txt")
LIVE = read("firestore.rules")

# ---------- A. tidak ada audio ----------
ok("preview_url" not in MR and "preview_url" not in IDX,
   "A1 preview_url Spotify tidak dipakai klien sama sekali (audio hanya lewat Embed resmi)")
ok('"preview_url"' not in FN.split("function shape")[1].split("return {")[1].split("};")[0],
   "A2 function tidak meneruskan preview_url ke klien")
ok("p.scdn.co" not in MR and "p.scdn.co" not in IDX and "p.scdn.co" not in FN,
   "A3 tidak ada host audio Spotify (p.scdn.co) di mana pun")
ok(not re.search(r"new\s+Audio\s*\(|<audio", MR), "A4 modul musik tidak membuat elemen audio sendiri")
ok("open.spotify.com/embed/iframe-api" in MR, "A5 pemutaran memakai Spotify Embed iFrame API resmi")
ok("spotify:track:" in MR, "A6 lagu dimuat lewat URI track resmi, bukan stream mentah")
# A7-A11: pemakaian API Embed. Dokumentasi resmi HANYA menyebut loadEntity dan togglePlay;
# loadUri/play/resume/pause/seek tidak dijamin ada. Bug nyata pernah terjadi di sini:
# controller dibuat tanpa `uri` dan lagu dimuat dengan loadUri saja, sehingga pemutar tidak pernah berbunyi.
ok("loadEntity" in MR, "A7 memakai loadEntity (nama resmi saat ini)")
ok(MR.index("loadEntity") < MR.index("loadUri"), "A8 loadEntity dicoba LEBIH DULU, loadUri hanya cadangan")
ok("if (uri) o.uri = uri;" in MR, "A9 createController menerima uri (contoh resmi selalu menyertakannya)")
ok("const can = (c, m) => !!(c && typeof c[m] === \"function\");" in MR,
   "A10 setiap metode controller diperiksa keberadaannya sebelum dipanggil")
for _m in ["goPlay", "goPause", "goSeek"]:
    ok(_m in MR, "A11 pembungkus berpenjaga tersedia: %s" % _m)
ok("seekOff" in MR, "A12 ketidaktersediaan seek diakui apa adanya di layar, bukan didiamkan")

# ---------- B. kredensial ----------
# Menyebut NAMA env var di pesan diagnostik klien itu disengaja dan tidak membocorkan apa pun —
# pola yang sama sudah dipakai market.js ("TWELVE_DATA_API_KEY belum diset..."), dan itu yang membuat
# Founder bisa langsung tahu apa yang kurang. Yang dijaga di sini adalah NILAI-nya dan cara mendapatkannya.
ok("process.env" not in MR and "process.env" not in MRL,
   "B1a berkas klien tidak pernah membaca process.env")
ok(not re.search(r"(CLIENT_SECRET|client_secret)\s*[:=]\s*[\"'`][^\"'`]+[\"'`]", MR + IDX + MRL),
   "B1b tidak ada nilai client secret yang ditulis di berkas klien")
ok("Basic " not in MR and "btoa(" not in MR,
   "B1c klien tidak pernah menyusun header Basic auth Spotify (itu hanya di server)")
ok("process.env.SPOTIFY_CLIENT_SECRET" in FN, "B2 secret hanya dibaca di server (process.env)")
ok("accounts.spotify.com" not in MR and "accounts.spotify.com" not in IDX,
   "B3 klien tidak pernah memanggil endpoint token Spotify langsung")
ok("api.spotify.com" not in MR and "api.spotify.com" not in IDX,
   "B4 klien tidak memanggil Web API Spotify langsung — selalu lewat function sendiri")
ok("/.netlify/functions/spotify" in MR, "B5 pencarian lagu lewat function sendiri")

# ---------- C. jembatan sempit ----------
for bad in ["firebase", "onSnapshot(", "updateDoc(", "addDoc(", "deleteDoc(", "setDoc(", "getFirestore"]:
    ok(bad not in MR, "C1 modul musik tidak memakai Firebase langsung: tidak ada '%s'" % bad)
ok("window.MSFX_MRX" in IDX and "MSFX_MRX" in MR, "C2 akses data lewat jembatan window.MSFX_MRX")
BR = IDX.split("window.MSFX_MRX = {")[1].split("\n};")[0]
for fnname in ["watchRoom", "watchQueue", "ensureRoom", "patchRoom", "addTrack", "removeTrack", "token", "role"]:
    ok(fnname in BR, "C3 jembatan menyediakan %s()" % fnname)
ok('MR_ROOMS = ["lounge", "focus", "party"]' in IDX, "C4 jembatan membatasi room ke daftar tetap (bukan id bebas dari klien)")
ok("mrOk(rid)" in BR, "C5 setiap fungsi jembatan memeriksa id room sebelum menyentuh Firestore")

# ---------- D. Rules usulan ----------
ok(os.path.exists("firestore-rules-v49-MUSIC-USULAN.txt"), "D1 berkas Rules usulan disertakan")
ok("match /musicRooms/{rid}" in PROP and "match /musicRooms/{rid}/queue/{qid}" in PROP,
   "D2 Rules mencakup dokumen room dan subkoleksi antrean")
ok("function musicRoom(r) { return r in ['lounge', 'focus', 'party']; }" in PROP,
   "D3 Rules membatasi room ke daftar tetap yang sama dengan klien")
ok("allow delete: if false;" in PROP.split("match /musicRooms/{rid} {")[1].split("match /musicRooms/{rid}/queue")[0],
   "D4 dokumen room tidak bisa dihapus dari klien")
ok("request.resource.data.startedAt == request.time" in PROP,
   "D5 startedAt wajib jam SERVER (acuan posisi sama untuk semua pendengar)")
ok("duration.value(2, 'm')" in PROP, "D6 sewa kontrol DJ dibatasi maksimum 2 menit ke depan")
ok("request.resource.data.byUid == request.auth.uid" in PROP, "D7 entri antrean wajib atas nama penambahnya sendiri")
ok("allow update: if false;" in PROP.split("match /musicRooms/{rid}/queue/{qid} {")[1],
   "D8 entri antrean tidak bisa diubah — hanya dibuat atau dihapus")
# aturan lama utuh: seluruh baris firestore.rules aktif harus muncul di usulan
live_body = [l for l in LIVE.replace("\r\n", "\n").split("\n") if l.strip()]
missing = [l for l in live_body if l not in PROP]
ok(not missing, "D9 seluruh baris Rules aktif tetap ada di usulan (tidak ada aturan lama yang diubah/dihapus): %d baris hilang" % len(missing))

# D10-D14: berkas v51-MUSIC = v50 USULAN + blok Music, TANPA kehilangan apa pun.
# Ini penjaga terhadap kesalahan nyata yang nyaris terjadi: berkas v49-MUSIC dibangun di atas
# firestore.rules repo, yang ternyata lebih tua daripada Rules Founder. Menempelkannya akan
# mencabut mention v48, tingkatan role v50, dan /callPrefs v51 yang sedang berjalan.
v50_missing = [l for l in V50.replace("\r\n", "\n").split("\n") if l.strip() and l not in PROP51]
ok(not v50_missing, "D10 seluruh baris v50 USULAN tetap ada di v51-MUSIC: %d baris hilang" % len(v50_missing))
ok("match /musicRooms/{rid}" in PROP51 and "match /musicRooms/{rid}/queue/{qid}" in PROP51,
   "D11 v51-MUSIC memuat blok Music Room")
for _k in ["mentItemOk", "premiumPlus()", "canEnter(r)", "match /callPrefs/{uid}", "rtOk("]:
    ok(_k in PROP51, "D12 v51-MUSIC mempertahankan aturan yang sudah berjalan: %s" % _k)
ok(PROP51.count("{") == PROP51.count("}"), "D13 kurung v51-MUSIC seimbang")
ok("JANGAN PAKAI BERKAS INI KALAU Rules Anda SUDAH v50" in PROP,
   "D14 berkas v49-MUSIC yang lebih tua diberi peringatan agar tidak salah dipakai")

# ---------- E. Rules aktif tidak disentuh ----------
ok("musicRooms" not in LIVE, "E1 firestore.rules AKTIF belum memuat musicRooms (fitur menunggu persetujuan)")
ok("firestore-rules-v49-MUSIC-USULAN.txt" in MR, "E2 klien menyebut nama berkas Rules yang perlu di-deploy saat tulisan ditolak")
ok("permission-denied" in MR, "E3 penolakan Rules ditampilkan apa adanya, bukan dianggap berhasil")

# ---------- F. kuota Spark ----------
ok("RENEW_MS = 35000" in MR, "F1 sewa kontrol diperbarui tiap 35 dtk, bukan tiap detik")
ok("meIsDj()" in MR.split("renewT = setInterval(")[1][:160],
   "F2 hanya DJ yang menulis perbaruan sewa — pendengar tidak menulis apa pun")
tick = MR.split("tickT = setInterval(")[1].split("}, 1000);")[0]
ok("patchRoom" not in tick and "write(" not in tick,
   "F3 penghitung per detik hanya menggambar layar; TIDAK ada tulis Firestore di dalamnya")
ok("startedAt" in MR and "targetPos" in MR,
   "F4 posisi dihitung dari startedAt + posMs (tanpa denyut posisi yang ditulis berulang)")
ok("limit(50)" in BR, "F5 antrean dibaca dengan batas 50 dokumen (bukan koleksi tanpa batas)")

# ---------- G. integrasi panel ----------
ok('id="mrcard"' in IDX, "G1 kartu pembuka Music Room ada di sidebar")
# G0a-G0c: alur pakai pertama. Bug nyata: "Ikut dengar" tampil besar di atas meski belum ada lagu,
# sehingga yang terbentuk hanya pemutar kosong yang diam — dan itu terbaca sebagai kerusakan.
ok('ctl.innerHTML = hasTrack()' in MR,
   "G0a tombol aksi mengikuti keadaan: 'Ikut dengar' hanya muncul kalau sudah ADA lagu")
ok('data-a="find"' in MR and 'Cari lagu</button>' in MR,
   "G0b saat belum ada lagu, yang ditawarkan adalah langkah berikutnya yang benar (Cari lagu)")
ok('Ketuk <b>Ambil kontrol</b>' in MR,
   "G0c kotak pemutar menjelaskan langkah berikutnya, bukan kalimat umum")
# Gerbang peluncuran: selama Rules + kredensial Spotify belum siap, kartu hanya untuk staff supaya
# member tidak melihat menu yang belum berfungsi. Diuji agar tidak terbuka diam-diam.
ok('id="mrcard" type="button" hidden' in IDX, "G1b kartu tersembunyi sejak markup (tidak berkelip sebelum role diketahui)")
ok("const MR_STAFF_ONLY = true;" in IDX, "G1c gerbang peluncuran masih true (kartu hanya untuk staff)")
ok("c.hidden = MR_STAFF_ONLY && !STAFF();" in IDX, "G1d gerbang memakai helper STAFF() yang sudah ada, bukan daftar role baru")
ok(IDX.count("paintMusicCard()") >= 3, "G1e kartu dicat ulang saat masuk dan saat role berubah dari server")
ok('music/mr-loader.js' in IDX, "G2 pemuat lazy dipasang di index.html")
ok("window.MSFX_MR.isOpen()" in IDX, "G3 tombol Back menutup Music Room sebelum keluar halaman")
ok("window.MSFX_MR.reset()" in IDX, "G4 panel dibersihkan saat akun keluar/berganti")
ok(".mrp" in MRC and MRC.count("mr-") > 30, "G5 CSS ber-namespace .mrp/.mr-* (tidak menyentuh komponen global)")
ok(not re.search(r"^\s*(body|html|\*|a|button|input)\s*\{", MRC, re.M), "G6 CSS tidak menimpa selector elemen global")

print("\n====================================================================")
print("UJI MSFX MUSIC ROOM (STATIS) — %d lulus, %d gagal" % (_p, _f))
print("====================================================================")
if _f:
    for m in fails: print(" - " + m)
    sys.exit(1)
