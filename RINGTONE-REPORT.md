# MSFX Call Ringtone System — laporan

## 1. Berkas yang dibuat / diubah

**Baru**
| Berkas | Isi |
|---|---|
| `ringtones/msfx-signature-gold.mp3` | 48 KB · 4,0 dtk |
| `ringtones/msfx-cyber-pulse.mp3` | 48 KB · 4,0 dtk |
| `ringtones/msfx-cinematic.mp3` | 54 KB · 4,5 dtk |
| `ringtones/msfx-digital-ring.mp3` | 48 KB · 4,0 dtk |
| `ringtones/msfx-classic-ring.mp3` | 48 KB · 4,0 dtk |
| `ringtones/msfx-ringtones.js` | Mesin pemutar (tidak menyentuh Firestore maupun WebRTC) |
| `tools/make-ringtones.py` | Pembuat kelima berkas audio, bisa dijalankan ulang |
| `tests/ringtone.test.py` | 138 kasus uji |

**Diubah** — `index.html` (modul `RING`, panel pengaturan, pemicu di `pcView`),
`firestore-rules-v50-USULAN.txt` (blok `callPrefs`).

Total aset audio **252 KB** untuk kelimanya.

## 2. Lokasi aset

Berkas statis Netlify, dilayani dari `ringtones/` lewat HTTPS bersama aplikasi — sama seperti
`game/` dan `store/` yang sudah ada. **Tidak** memakai Firebase Storage (tidak perlu, dan menambah
biaya), **tidak** ada audio di Firestore.

Kelima nada **dibuat dari nol** lewat sintesis (`tools/make-ringtones.py`), jadi tidak ada masalah
hak cipta maupun lisensi. Bukan sampel milik orang lain.

## 3. Status Firebase

Preferensi disimpan di `callPrefs/{uid}` berisi `{ringtone, vol, on, updatedAt}` — **tanpa audio**.

> **Perlu publish Rules.** Blok `callPrefs` sudah ada di `firestore-rules-v50-USULAN.txt`.
> Hanya pemilik yang boleh membaca/menulis miliknya sendiri; field dibatasi dan volume divalidasi
> di Rules, bukan hanya di klien.
>
> Kalau Rules belum diterbitkan, fitur **tetap berfungsi** — preferensi tersimpan di perangkat itu
> saja, dan panel mengatakannya terus terang. Yang hilang hanya kemampuan berpindah perangkat.

## 4. URL produksi

**Belum di-deploy.** Saya tidak punya akses deploy, jadi saya tidak mengklaim apa pun soal
produksi. Setelah Bapak deploy, periksa `https://<situs>/ringtones/msfx-classic-ring.mp3` bisa
dibuka — itu bukti asetnya benar-benar terkirim.

## 5. Hasil uji

`tests/ringtone.test.py` → **138 lulus, 0 gagal** (Chromium, berkas MP3 dilayani lewat HTTP sungguhan).

- Kelima berkas ADA, berukuran wajar, dan header-nya benar-benar MP3.
- Dering berbunyi HANYA saat `incoming`; BERHENTI pada `active`, `outgoing`, `null`, `ended`,
  `rejected`, `cancelled` — keenam jalan keluar diuji satu per satu.
- Panggilan masuk beruntun tidak menumpuk suara; 5 putaran tidak meninggalkan audio berbunyi.
- Pratinjau memakai elemen audio TERPISAH dari dering.
- Volume, saklar nyala/mati, dan penjepitan nilai tidak sah.
- id asing (`../../x`, URL luar, id tak dikenal) jatuh ke nada bawaan.
- Panel diuji di `index.html` asli pada 390px dan 320px.

**Uji mutasi** (membuktikan tesnya memang menangkap, bukan sekadar lulus):

| Mutasi | Tertangkap |
|---|---|
| `stopRing()` dihapus dari `applyCallState` | 13 kasus gagal |
| dering juga berbunyi saat panggilan keluar | 10 kasus gagal |
| validasi id dimatikan | 1 kasus gagal |
| perbaikan spesifisitas CSS dibatalkan | 2 kasus gagal |

> Catatan jujur: versi pertama tes ini **tidak** menangkap penghapusan `stopRing()` — ia hanya
> mencocokkan teks kode. Ketahuan lewat uji mutasi, lalu logikanya saya pindahkan ke mesin dering
> supaya perilakunya benar-benar dijalankan. Dua ukuran lain juga sempat menuduh tanpa dasar
> (menghitung `<svg>` avatar, dan selisih tepi atas di layar sempit) dan sudah diperbaiki.

## 6. Batasan saat aplikasi di background / tertutup — JUJUR

Ini batasan platform, bukan sesuatu yang bisa saya kerjakan:

- **Aplikasi terbuka** → dering berbunyi normal.
- **Aplikasi di background / layar terkunci / tertutup** → **halaman web tidak bisa membunyikan
  nada dering.** iOS Safari maupun Android WebView menghentikan audio halaman yang tidak terlihat,
  dan Web Push **tidak dapat memutar audio pilihan Bapak** — yang berbunyi adalah nada notifikasi
  bawaan sistem, bukan MSFX Signature Gold.
- iOS khususnya: **tidak ada CallKit / VoIP push untuk PWA.** Dering panggilan seperti WhatsApp
  saat layar terkunci **mustahil** dari web; itu butuh aplikasi native.
- Autoplay: audio baru boleh berbunyi setelah ada interaksi pengguna. Kuncinya dibuka sekali diam-diam
  pada ketukan pertama. Kalau browser tetap memblokir, panggilannya **tetap masuk dan terlihat** —
  hanya deringnya yang bisu.

Push notification yang sudah ada tetap dipakai untuk memberi tahu panggilan masuk; tidak diubah.

## 7. Yang masih tersisa

1. **Publish Rules `callPrefs`** agar preferensi ikut berpindah perangkat.
2. **Uji di perangkat sungguhan** — mesin uji saya Chromium, bukan Safari iPhone atau WebView Android.
3. Dering saat aplikasi tertutup hanya mungkin lewat aplikasi native (lihat bagian 6).
4. Tidak ada nada tunggu (*ringback*) untuk penelepon — prompt hanya meminta dering panggilan masuk.

---

# Tombol MSFX AI bisa digeser

Sebelumnya tombolnya terkunci di satu tempat dan sering menutupi tombol lain.

**Sekarang:** tahan lalu geser ke mana saja; begitu dilepas ia menempel ke tepi terdekat seperti
tombol melayang di ponsel. Posisinya diingat per perangkat (bukan per akun — ini soal kenyamanan
tangan, bukan preferensi akun), dan dihitung ulang saat layar diputar atau diubah ukurannya
sehingga tidak pernah terlempar ke luar layar.

Ketukan biasa tetap membuka panel MSFX AI seperti sebelumnya. Hanya gerakan lebih dari 6px yang
dianggap menggeser, dan klik sesudah menggeser ditelan supaya panelnya tidak ikut terbuka.

**Uji: `tests/fab-drag.test.py` — 29 kasus, 0 gagal.**

Tiga jebakan yang ketahuan saat mengerjakan ini, semuanya sudah diperbaiki:

1. **`setPointerCapture` di setiap sentuhan** membuat ketukan biasa kehilangan event `click`-nya,
   jadi panel tidak pernah terbuka lagi. Sekarang pointer ditangkap HANYA setelah benar-benar menggeser.
2. **Pendengar `pointermove` dipasang di tombolnya** — geseran macet begitu jari keluar dari area
   tombol. Dipindahkan ke `window`.
3. **Penelan klik dipasang di tombolnya.** Pada elemen yang jadi target, pendengar dijalankan
   menurut urutan pendaftaran, bukan capture dulu — jadi penelannya kalah dari `open` yang
   terdaftar lebih awal. Dipindahkan ke `document` fase capture.

Uji mutasi: menghapus penelan klik → 7 kasus gagal; menghapus penjepitan batas layar → tertangkap
setelah saya tambahkan pengukuran DI TENGAH geseran (versi pertama lolos, karena posisi akhir
memang selalu ditempelkan ulang ke tepi).

> Dua kali uji saya sempat menuduh ada regresi yang sebenarnya tidak ada: penanda "panel terbuka"
> saya cari di `<html>` dan di atribut `hidden`, padahal yang benar adalah kelas `mai-open` pada
> `#mai-root`. Saya periksa dulu ke versi sebelum perubahan sebelum menyalahkan kode.
