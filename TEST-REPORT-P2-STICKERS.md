# Laporan Pengujian — MSFX Animated Trading Stickers

Mesin uji: Chromium nyata (Playwright) + Firestore tiruan di memori.
Perintah: `python3 tests/stickers.test.py` → **221 lulus, 0 gagal**.

## Yang BENAR-BENAR dibuktikan

### 1. Ke-35 stiker benar-benar BERGERAK (bukan gambar diam)
Diuji dua lapis untuk tiap stiker, satu per satu:
- ada animasi CSS yang **berjalan** di dalam SVG (`getAnimations({subtree:true})`, `playState === "running"`);
- **matriks `transform` / `opacity` / `r` benar-benar BERUBAH** saat waktu animasi digeser ke 0 ms, 340 ms, dan 760 ms.

Lapis kedua itu penting: animasi yang salah tulis tetap "terdaftar" tapi tidak menggerakkan apa pun.
35 dari 35 lulus keduanya.

### 2. Keamanan
- `parse()` **menolak** 10 bentuk penanda jahat: `../../etc/passwd`, `https://…`, `<img src=x onerror=…>`,
  `buy-now;rm`, huruf besar, id di luar katalog, penanda di tengah teks, penanda dengan imbuhan, dan tipe non-string.
- Tidak ada satu pun dari 35 SVG yang memuat `http(s)://`, `xlink:href`, `href=`, `<image>`, `<script>`,
  `<use>`, `<foreignObject>`, `url(`, `@import`, `javascript:`, `data:`, atau atribut handler inline (`on…=`).
- `token()` dan `bubble()` menolak id di luar katalog.
- Dokumen yang tersimpan diperiksa isinya: hanya memakai field yang **sudah** diizinkan Rules, tanpa `img`/`voice`.

### 3. Performa & kompatibilitas
- 12 pesan stiker yang sama → **1** blok `<style>` disuntik, bukan 12.
- `hydrate()` idempoten (dipanggil berulang tidak menggambar ulang).
- Stiker jauh di luar viewport → `animation-play-state: paused`; kembali berjalan setelah discroll.
- **Reduce Motion**: 0 animasi berjalan, dan stikernya **tetap terlihat** (tidak hilang / transparan).
- Tidak ada id kembar walaupun 47 stiker dirender sekaligus dalam satu halaman.
- Dokumen stiker < 400 byte.

### 4. Panel pemilih
- `role="dialog"`, `aria-modal`, kunci scroll halaman, fokus dikembalikan saat ditutup.
- 5 kategori; hanya kategori aktif yang digambar (hemat perangkat kelas bawah); pratinjaunya **beranimasi**.
- Ketuk = kirim sekali dengan id yang benar, lalu panel tertutup.
- Tiga cara menutup (tombol X, ketuk latar, Escape) — **tidak ada yang mengirim stiker**.
- Muat di 320 / 390 / 430 / 1024 px: tidak keluar layar, tidak ada scroll horizontal, sasaran ketuk ≥ 44 px.

### 5. Integrasi di `index.html` asli
- Pesan stiker tampil sebagai stiker beranimasi di **room** dan **DM**, bukan teks mentah.
- Penanda mentah `::msfx-sticker:` **tidak pernah** terlihat member — termasuk di kutipan balasan,
  forward, dan daftar percakapan (semuanya menampilkan "Stiker BUY NOW").
- Id di luar katalog **jatuh ke teks biasa**; pesannya tidak hilang dan tidak ada yang digambar.
- Mengirim dari panel → tepat **satu** dokumen baru tersimpan, langsung tampil di bubble.
- **Regresi fitur lama lulus**: teks, gambar, voice note, kutipan balasan, dan mention tetap tampil normal;
  pesan teks tidak ikut memakai bubble stiker.
- Tombol stiker ada di kedua komposer, tidak menimpa kolom input maupun tombol kirim.

## Yang TIDAK dibuktikan (jujur)
- **iOS Safari dan Android WebView sungguhan.** Mesin ujinya Chromium. CSS animations di dalam SVG,
  `aspect-ratio`, dan `IntersectionObserver` memang didukung keduanya, tapi itu pengetahuan — bukan hasil uji di perangkat Bapak.
- **Firestore sungguhan** (yang dipakai tiruan di memori) dan **Security Rules sungguhan**
  (uji emulator masih NOT TESTED karena butuh Java).
- Perilaku pada koneksi sangat lambat.

Mohon dicek sendiri di iPhone dan Android setelah deploy: buka panel stiker, kirim satu di Diskusi Umum
dan satu di chat pribadi, lalu tutup–buka aplikasi untuk memastikan stikernya muncul lagi.

---

## Regresi penuh (serial, 50 berkas)

**4060 kasus lulus.** Dua berkas sempat gagal; keduanya sudah ditelusuri sampai akar.

### `chat-media` — disebabkan oleh perubahan ini, SUDAH DIPERBAIKI
Tesnya mencocokkan daftar tombol baris komposer DM dengan daftar tetap, dan tombol stiker baru
membuatnya tidak cocok. Posisi tombolnya sendiri sudah benar. Tes diganti supaya **menghitung**
urutan visual dari posisi nyata lalu membandingkannya dengan urutan DOM — invarian yang sebenarnya
dijaga (urutan fokus untuk keyboard dan pembaca layar). Hasil sekarang **107 lulus, 0 gagal**.

### `games-ui` — BUKAN dari perubahan ini (sudah ada sebelumnya)
Gagal pada 2 kasus: setelah game ditutup masih ada `setTimeout` tersisa (mobile 3, desktop 4).

Dibuktikan dengan uji pembanding, bukan dugaan:

| Uji | Hasil |
|---|---|
| `index.html` **dengan** stiker | GAGAL — mobile `to: 3`, desktop `to: 4` |
| `index.html` **tanpa** stiker (salinan terpisah, stempel build disamakan) | **GAGAL sama persis** — mobile `to: 3`, desktop `to: 4` |

Ditambah: kode stiker (`stickers/*.js`) tidak memuat satu pun `setTimeout`, `setInterval`,
`requestAnimationFrame`, atau `AudioContext`, dan tidak ada baris baru di `index.html` yang memuatnya.

> **Catatan jujur:** ini berarti Game Center memang meninggalkan beberapa `setTimeout` setelah game
> ditutup. Dampaknya kecil (timer-nya habis sendiri, bukan interval berulang), tapi ini **cacat nyata
> yang belum diperbaiki** dan tidak ada hubungannya dengan stiker. Saya catat sebagai pekerjaan
> tersendiri, bukan saya tutup-tutupi dengan menyebutnya "flake".
