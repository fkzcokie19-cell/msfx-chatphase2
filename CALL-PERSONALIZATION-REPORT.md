# MSFX Liquid Glass Call System — Tahap 1

Prompt Bapak mencakup pekerjaan beberapa hari. Yang saya kerjakan dulu adalah **intinya**:
personalisasi panggilan per member. Sisanya saya daftarkan apa adanya di bagian "Belum dikerjakan".

## Hasil audit — yang SUDAH ada sebelum prompt ini

Nada dering (5 pilihan + pratinjau + volume + saklar), gelombang emas di layar panggilan, bar
tombol kaca, dan Rules `callPrefs`. Semua itu dikerjakan semalam dan **tidak dibangun ulang**.

## Yang dikerjakan sekarang

### A. 8 animasi panggilan — bisa dipilih tiap member
Golden Ring · Live Waveform · Particle Wave · Incoming Pulse · Cinematic · **iOS Minimal** ·
Dynamic Halo · Liquid Orbit.

Semuanya CSS, bukan canvas/JS per-frame: ringan di HP, bisa dihentikan total oleh Reduce Motion,
dan tidak membebani GPU saat panggilan berjam-jam.

### B. 5 tema warna
Luxury Gold · Midnight Black · Silver Glass · Ocean Blue · Purple Glass. Animasi dan tema dipilih
**terpisah** — warna diambil dari satu variabel, jadi 8 × 5 = 40 kombinasi tanpa saling mengunci.

### C. Halaman MSFX CALL PERSONALIZATION
Profile → 🔔 Pengaturan panggilan. Berisi animasi, tema, nada dering (+pratinjau), volume, getar,
saklar animasi, dan tombol kembali ke bawaan. Memilih animasi/tema **langsung terpasang** ke layar
panggilan — itulah pratinjaunya, tanpa perlu menutup panel.

### D. Preferensi per member
Disimpan di `callPrefs/{uid}` memakai UID Firebase. Hanya pemilik yang bisa membaca/menulis
miliknya sendiri. **Rules perlu di-publish ulang** (field bertambah: `anim`, `theme`, `vibrate`,
`fx`, `mini`). Tanpa publish, fitur tetap jalan — hanya tersimpan di satu perangkat.

### E. Getar
Dinyalakan/dimatikan sendiri. **iPhone Safari tidak mendukung `navigator.vibrate`** — di sana
saklarnya tidak berefek apa pun, dan itu ditulis apa adanya di panelnya, bukan dijanjikan bekerja.

## Pengujian

`tests/call-personalization.test.py` → **111 lulus, 0 gagal**, di 390px dan 320px.

Yang dibuktikan, bukan diasumsikan:
- Kedelapan animasi **benar-benar bergerak** — bentuknya berubah antar waktu, bukan sekadar
  animasi yang terdaftar tapi diam.
- Kelima tema menghasilkan warna yang **berbeda sungguhan**.
- Id animasi/tema asing (`../x`, URL, id tak dikenal) jatuh ke bawaan.
- **Nama penelepon tetap tajam** di atas hiasan apa pun — ada penjaganya, lihat di bawah.
- Reduce Motion mematikan gerak tanpa menghilangkan tampilan.
- Saklar animasi benar-benar menyembunyikan hiasan.

Berkas lain yang ikut diperbarui karena strukturnya berubah: `call-ui` 83 lulus, `ringtone` 143
lulus, `private-call` 293 lulus.

### Dua cacat yang ketahuan saat mengerjakan

1. **`backdrop-filter` pada cincin Liquid Orbit memburamkan NAMA penelepon** di belakangnya — nama
   terlihat kotor. Dibuang; kesan kacanya cukup dari garis tepi + gradien. Sekarang ada tes yang
   menjaga keterbacaan nama di kedelapan animasi.
2. **Tombol pemilih memakai `data-anim`/`data-theme`** — nama yang SAMA dengan atribut di overlay
   `#pcall`, sehingga `querySelector` menunjuk overlay lebih dulu dan kode maupun tes salah sasaran
   tanpa error apa pun. Diganti jadi `data-pick-anim`/`data-pick-theme` + penjaga regresi.

## Kontrol yang TIDAK saya pasang — dan alasannya

Mockup menampilkan **Keypad, Bluetooth, Tambah Anggota, Rekam Panggilan, Transfer Audio.**
Hasil audit: WebRTC di MSFX **tidak mendukung satu pun dari itu** untuk panggilan pribadi.

Prompt Bapak sendiri menulis: *"Do not display controls that are not actually supported by the
current WebRTC implementation."* Jadi memasangnya berarti membuat tombol yang tidak melakukan
apa-apa. Saya tidak memasangnya. Kalau Bapak tetap ingin salah satunya, bilang — beberapa bisa
dikerjakan sungguhan (mis. tambah peserta), tapi itu pekerjaan tersendiri.

## Belum dikerjakan (tahap berikutnya)

1. **Mini Call** — mengecilkan panggilan pribadi sambil membuka room/chat lain. Room call sudah
   punya "Kecilkan"; panggilan pribadi belum. Ini pekerjaan besar karena menyangkut menjaga sesi
   WebRTC saat berpindah tampilan.
2. **Push panggilan saat aplikasi di background / layar terkunci.**
3. **Pengaturan admin** (bawaan global, mengelola daftar nada dering).
4. Gaya "Incoming Style 2" dari mockup.

## Batasan yang tidak boleh dijanjikan

- **iOS: tidak ada CallKit/PushKit untuk aplikasi web.** Dering seperti WhatsApp saat layar
  terkunci **mustahil** dari web — butuh aplikasi native. Tidak akan saya klaim sudah ada.
- Saat aplikasi di background/tertutup, yang berbunyi adalah **nada notifikasi bawaan sistem**,
  bukan nada dering pilihan member.
- Getar tidak ada di iPhone Safari.
- Diuji di Chromium, **bukan** Safari iPhone atau WebView Android sungguhan.

## PENTING — ini tidak memperbaiki suara putus

Layar panggilan secantik apa pun tidak membuat panggilan tersambung. Diagnostik kemarin
menunjukkan **TURN tidak bisa dipakai**. Selama itu belum beres (`OPENRELAY=1` di Netlify, atau
penyedia TURN lain), voice akan tetap bermasalah.

---

# Liquid Glass pada navigasi bawah

Sesuai acuan WhatsApp/iOS 26 yang Bapak kirim: gelembung kaca yang **meluncur** mengikuti tab
aktif, bukan garis yang muncul-hilang.

- Kaca sungguhan: `backdrop-filter: blur + saturate`, tepi membias cahaya (dibuat dari gradien,
  bukan gambar), pendar emas tipis.
- Meluncur dengan kurva pegas iOS `cubic-bezier(.32,.72,0,1)`, 420 ms.
- Posisinya **diukur dari tombolnya sendiri**, bukan dihitung dari jumlah tab — menambah atau
  menghapus tab tidak merusak apa pun.
- Garis emas lama disembunyikan: dua penanda aktif sekaligus terlihat ramai.
- Reduce Motion: gelembung tetap ada, luncurannya mati.
- Perangkat tanpa `backdrop-filter` tetap dapat gelembung, hanya tanpa buram.

**Uji: `tests/nav-glass.test.py` — 51 kasus, 0 gagal.**

Luncurannya dibuktikan dengan **merekam posisi tiap frame di dalam halaman**, lalu memastikan ia
melewati beberapa posisi di antara — bukan melompat. Mengambil satu sampel lewat perintah dari luar
tidak bisa diandalkan: bolak-baliknya sendiri makan waktu, dan sampel "di tengah animasi" sempat
jatuh sebelum animasinya mulai, membuat ukuran pertama saya salah menuduh gelembungnya melompat.

### Satu kesalahan serius yang saya buat dan perbaiki

Versi pertama memasang `MutationObserver` dengan `attributes: true` pada **seluruh body**.
Fungsi pemindahnya menulis `style` gelembung, itu memicu pengamatnya sendiri, dan halamannya
**MEMBEKU** — aplikasi tidak bisa dibuka sama sekali. Ketahuan karena uji saya gagal memuat
aplikasi, bukan karena saya merasa kodenya benar.

Sekarang dua pengamat dengan lingkup sempit: di body hanya `childList` (menangkap saat nav dibuat,
karena navnya berasal dari template JS dan belum ada saat modul dijalankan), di nav hanya atribut
`class`. Ada tes yang memastikan aplikasi tetap terbuka dan tetap responsif setelah berganti tab
berkali-kali, plus tes yang menghitung bahwa gelembung **tidak ditulis ulang terus-menerus saat
diam**.

> Jujur: saya juga mencoba uji mutasi dengan melepas `attributeFilter`, menduga itu akan memicu
> lingkaran tiap frame. Ternyata tidak — Chromium tidak menulis ulang atribut yang nilainya sama.
> Jadi saya TIDAK mengklaim tes itu menjaga hal tersebut.

---

# Lanjutan: dialog izin mikrofon & kamera saat menelepon

**Permintaan:** "ketika telfon itu harus minta izin dll ini ilangin bisa?? biar clean pak"

## Jawaban jujurnya lebih dulu

Gelembung abu-abu *"msfx-chatphase2.netlify.app Ingin Mengakses Mikrofon dan Kamera"* itu
**milik iOS/Safari, bukan milik aplikasi ini**. Tidak ada kode web yang bisa menghapusnya,
menundanya, atau menggantinya dengan tampilan sendiri. Apple memang membuatnya begitu supaya
tidak ada situs yang bisa menyalakan mikrofon atau kamera diam-diam. Kalau ada yang bilang bisa
menghilangkannya dari kode, itu tidak benar.

Yang BISA dikerjakan ada tiga, dan ketiganya sudah dikerjakan.

## 1. Bug nyata: dialognya muncul DUA KALI beruntun

Ini penyebab terbesar rasa "izin terus-terusan", dan ini **bug saya**.

Dulu, kalau panggilan video izinnya ditolak, kode langsung mencoba lagi sebagai panggilan suara.
Permintaan kedua itu **memunculkan dialog kedua**. Jadi satu ketukan tombol telepon bisa
menghasilkan dua gelembung abu-abu berturut-turut.

Sekarang keputusannya dipisah berdasarkan PENYEBAB kegagalan:

| Penyebab | Dulu | Sekarang |
|---|---|---|
| Pengguna menolak izin | minta lagi (dialog ke-2) | **berhenti, satu dialog saja** |
| Kamera tidak ada / dipakai aplikasi lain | minta lagi | minta audio saja — **memang disengaja** |
| Mikrofon ditolak pada panggilan suara | berhenti | berhenti |

## 2. Dialognya tidak lagi menimpa layar panggilan

Di tangkapan layar Bapak, gelembung izin muncul **di atas** layar panggilan emas. Sekarang status
izin diperiksa lebih dulu (`permState`):

- izin **sudah ada** → layar panggilan muncul seketika, tanpa dialog apa pun;
- izin **belum ada** → dialog sistem muncul lebih dulu di latar percakapan, layar panggilan baru
  dibuka setelah izin selesai.

## 3. Supaya izinnya diingat dan tidak ditanya lagi

Ini ada di sisi perangkat, tidak bisa dilakukan dari kode:

- **Pasang ke Layar Utama** (Bagikan → Tambahkan ke Layar Utama), lalu buka dari ikonnya. Izin
  mikrofon/kamera jadi diingat antar pembukaan aplikasi. Ini juga syarat agar notifikasi
  panggilan bisa masuk di iPhone.
- Atau di Safari: menu **aA** → **Pengaturan Situs Web** → Kamera & Mikrofon → **Izinkan**.

`?calldiag=1` sekarang melaporkan status izin mikrofon, status izin kamera, dan apakah aplikasi
sudah dipasang ke Layar Utama — jadi ketahuan mana dari tiga hal di atas yang belum terpenuhi.

## Pengujian

`tests/call-perm.test.js` (40 kasus) **menjalankan** logika izin dari `index.html` dengan
pengambil media palsu yang **menghitung berapa kali dialog diminta** — bukan sekadar mencocokkan
teks kode. Dibuktikan dengan mengembalikan bug lama: uji langsung gagal dengan pesan
`dialog izin diminta SEKALI (tercatat 2)`.

Suite lain: `private-call` 296, `call-ui` 83, `call-personalization` 111, `call-push` 28,
`deploy-structure` 240 — semua lulus.
