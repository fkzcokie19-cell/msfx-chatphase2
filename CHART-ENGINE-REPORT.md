# MSFX Chart Engine — hasil audit & apa yang benar-benar bisa dikerjakan

## Temuan audit yang menentukan segalanya

Room chart MSFX **bukan mesin chart milik kita**. Ia memakai widget resmi TradingView
(`embed-widget-advanced-chart.js`), yang merender chart di dalam **iframe lintas-origin** dari
`tradingview.com`.

Artinya, secara teknis browser **melarang** kode kita menyentuh isinya. Kita tidak bisa:

| Yang diminta | Kenapa tidak bisa |
|---|---|
| Menghaluskan gesek/pinch di dalam chart | Penanganan sentuh ada di kode TradingView, di dalam iframe lintas-origin |
| Mengoptimalkan Fibonacci, trendline, channel, dll. | Alat gambar itu milik TradingView, bukan kita |
| Memakai `requestAnimationFrame` untuk render chart | Canvas-nya ada di dalam iframe; kita tidak punya akses |
| "Mapping Mode" yang mengunci gerak chart | Perlu mengubah penanganan gesture TradingView |
| Undo/redo/lock/hide gambar | Fitur TradingView, dikendalikan dari dalam iframe |
| Menyimpan gambar antar sesi | Butuh akun TradingView; widget sematan tidak menyimpannya |

**Saya tidak akan berpura-pura mengerjakan itu.** Prompt Bapak sendiri menulis *"Do not fake
performance improvements"* — dan menulis kode yang seolah mengoptimalkan iframe orang lain persis
termasuk itu.

## Yang BENAR-BENAR diperbaiki

### 1. Chart tidak lagi dibangun ulang tiap pindah room — ini bug nyata

Sebelumnya chart **dihancurkan** setiap kali keluar dari room chart, lalu **dibangun ulang penuh**
saat kembali. Terukur: 3 kunjungan = **3 kali memuat ulang chart**.

Akibatnya:
- **Semua gambar mapping hilang setiap kali pindah room.** Ini yang paling merugikan.
- Zoom dan posisi chart kembali ke awal.
- Kembali ke room chart terasa lambat karena memuat ulang dari nol.

Sekarang chart dibangun **sekali per sesi** di wadah permanen (`#tvhost`) di luar daftar pesan,
lalu disembunyikan/ditampilkan. Terukur: **3 kunjungan = 1 kali muat.**

Ini satu-satunya cara menjaga gambar mapping tetap utuh tanpa menyentuh isi iframe.

### 2. Layar penuh untuk mapping

Tombol di pojok chart. Saat aktif: header, daftar room, komposer, dan navigasi bawah
disembunyikan — chart memakai **seluruh layar**. Ini ruang gambar terbesar yang bisa kita berikan
tanpa menyentuh chart-nya.

Dilepas otomatis saat pindah room, supaya member tidak terjebak di layar tanpa navigasi.

## Pengujian — `tests/chart-room.test.py`

Yang diukur, bukan diklaim:
- 3x masuk-keluar room chart → **hanya 1 permintaan** ke TradingView (sebelumnya 1 per kunjungan).
- 5x masuk-keluar → tidak pernah ada wadah chart ganda.
- Layar penuh benar-benar memakai seluruh viewport di 390px dan 320px.
- Layar penuh tidak terbawa ke room lain.

**Yang TIDAK diuji, dan tidak akan saya klaim:** kehalusan gesek, pinch zoom, akurasi anchor
Fibonacci, dan performa render — semuanya di dalam iframe TradingView.

## Kalau Bapak benar-benar butuh kendali penuh atas chart

Satu-satunya jalan adalah **mengganti widget sematan dengan mesin chart yang kita render sendiri**,
misalnya TradingView Lightweight Charts (gratis, open source) atau Charting Library (perlu lisensi
dari TradingView). Dengan itu kita memegang canvas-nya sendiri, jadi gesek, pinch, alat gambar,
undo/redo, dan penyimpanan gambar ke Firestore semuanya bisa dikerjakan.

Tapi itu **proyek tersendiri**, bukan penyetelan: alat gambar (Fibonacci, channel, dll.) harus
dibuat dari nol, termasuk sumber data harga XAUUSD-nya. Saya tidak mengerjakan itu tanpa Bapak
putuskan dulu, karena taruhannya besar dan room chart yang sekarang berfungsi bisa jadi korban.

## Regresi

Tidak ada yang diganti: data XAUUSD, interval, indikator, pengaturan chart, Firebase Auth, room,
chat, dan Terminal semuanya memakai jalur lama. Nav bawah yang tersembunyi di dalam room sudah
begitu sebelum perubahan ini (saya bandingkan langsung dengan versi sebelumnya).

---

# Lanjutan: sumber lag saat menggambar — ternyata ADA di sisi kita

Setelah Bapak melaporkan trendline/Fibonacci masih terasa berat, saya ukur beban halaman saat
**DIAM TOTAL** di room chart:

| | Sebelum | Sesudah |
|---|---|---|
| Pembacaan layout (`getBoundingClientRect`) per 6 detik | **722** | **8** |
| Perubahan DOM per 6 detik | **730** | **8** |
| Frame `requestAnimationFrame` per 6 detik | **361** | **4** |

Penyebabnya **kode saya sendiri**: gelembung kaca di navigasi bawah. `classList.add()` pada kelas
yang SUDAH ADA tetap menulis atribut `class`, dan pengamat saya mendengarkan atribut `class` —
jadi fungsi pemindahnya memicu dirinya sendiri **60 kali per detik, selamanya**.

Kenapa ini membuat menggambar terasa nge-lag: di iOS, iframe TradingView **berbagi thread utama**
dengan halaman kita. Jadi saat Bapak menarik trendline, TradingView harus berebut CPU dengan
lingkaran itu.

Perbaikannya satu baris penjaga: kelas hanya ditulis kalau benar-benar berubah.

> **Kesalahan uji yang harus saya akui.** Saya SUDAH membuat tes "tidak bekerja terus saat diam"
> sebelumnya, dan tes itu LULUS — karena ia memantau atribut `style`, padahal yang ditulis
> berulang adalah atribut `class`. Tesnya mengukur hal yang salah, lalu saya simpulkan dengan
> yakin bahwa lingkaran itu "tidak terjadi". Sekarang tes memantau SELURUH perubahan DOM dan
> jumlah frame, dan terbukti menangkap: mengembalikan bug itu menggagalkan 3 kasus.

Ini perbaikan untuk **seluruh aplikasi**, bukan hanya chart — semua layar jadi lebih ringan.

Yang tetap TIDAK berubah: gesek, pinch, dan alat gambar di dalam chart tetap milik TradingView.
Saya hanya berhenti mengganggunya.
