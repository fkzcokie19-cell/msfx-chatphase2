# LAPORAN TES v45 — MSFX Store 2.0 Stage 2

Tanggal tes: 15 Oktober 2026 (lingkungan sandbox Linux, Node 22 + Chromium/Playwright).
**Semua tes di bawah memakai Firestore & layanan identitas TIRUAN (mock) di memori proses.** Ini membuktikan logika kode, bukan perilaku layanan sungguhan. Lihat bagian "BELUM DIUJI".

## 1. Hasil ringkas
| Kelompok | Hasil |
|---|---|
| Backend Store (`tests/store-backend.test.js`) | **53 lulus, 0 gagal** |
| UI Store di browser (`tests/store-ui.test.py`, Chromium → server uji → **handler store.js asli** → Firestore tiruan) | **186 lulus, 0 gagal** |
| Uji mutasi backend (13 mutasi) | **13 terdeteksi, 0 lolos** |
| Uji mutasi UI (14 mutasi) | **14 terdeteksi, 0 lolos** (U6 dijalankan ulang setelah pola diperbaiki) |
| Struktur deploy (`deploy-structure.test.py`) | 90 lulus |
| Deploy-check (`deploy-check.test.py`) | 21 lulus |
| Fungsi termuat (`functions-load.test.js`, termasuk `store`) | 17 lulus |
| Lint (ESLint: no-undef, no-unused-vars, no-redeclare, dll.) pada `store/*.js`, `store.js`, `st-*.js` | 0 temuan |
| Sintaks modul (`node --check`) | semua berkas baru OK |
| **Regresi fitur lama** | semua hijau (tabel di bawah) |

## 2. Regresi fitur lama (tidak ada yang rusak)
| Suite | Hasil |
|---|---|
| `points.test.js` (MSFX Points) | 33 lulus |
| `lots.test.js` | 21 lulus |
| `recruit.test.js` | 79 lulus |
| `news.test.js` / `news-endpoint.test.js` | 49 / 30 lulus |
| `ai.test.js` | 11 lulus |
| `game-backend.test.js` | 76 lulus |
| `game-quests.test.js` | 45 lulus |
| `game-verify.test.js` | 58 lulus |
| `games-logic.test.js` | 87 lulus |
| `gc-rules.test.js` (statis, bukan emulator) | 15 lulus |
| `aip-room.test.py` | 40 lulus |
| `gc-ui.test.py` | 32 lulus |
| `gc-dashboard.test.py` | 187 lulus |
| `games-ui.test.py` | 274 lulus |
| `game-official-ui.test.py` | 97 lulus |
| `recruit-ui.test.py` | 45 lulus |

## 3. Apa yang dibuktikan tes Store
**Backend (53):** akses & identitas (tanpa token/token rusak/kedaluwarsa/anonim/email belum terverifikasi/akun nonaktif ditolak); saklar `STORE_V2` (tertutup untuk member, admin tetap bisa pratinjau, nilai aneh = tertutup); **otorisasi admin di backend** (member → 403 untuk `adminList/adminSave/adminStatus`; peran dibaca segar sehingga admin yang diturunkan langsung kehilangan akses); validasi input (daftar putih field, harga bulat, URL gambar `http:`/`data:`/`javascript:`/IP/localhost ditolak, panjang, karakter kontrol/bidi); buat/ubah (idempotensi: kirim ulang = 1 produk; bentrok versi 409; batas 300 produk); transisi status (legal/ilegal; arsip bukan hapus); katalog member (hanya terbit; stok angka tidak bocor; detail draft/arsip = 404; `notModified`); Rewards (baca saja; dokumen `pointWallets`/`storeProducts` tidak berubah); kegagalan database → 503 generik tanpa pesan mentah; log tanpa PII.

**UI di browser (186):** `nav` 13 (tab lama tetap berfungsi, Store tampil, token Firebase dikirim, tombol Back), `closed` 7, `empty` 6, `catalog` 31 (kartu, pencarian, chip hanya kategori berproduk, 5 urutan, "Muat lebih banyak", detail, tombol keranjang nonaktif + toast jujur, gambar rusak → placeholder), `xss` 7 (string `<script>`/`onerror` tampil sebagai teks), `admin` 34 (member tak melihat menu admin; panggilan langsung member → 403; buat/ubah/terbit/draf/arsip/pulihkan; konfirmasi; bentrok versi dengan admin kedua; galat per-field server; idempotensi kirim ulang), `errors` 9 (server mati/502 HTML/504/timeout/jaringan putus → pesan + "Coba lagi", tidak ada data palsu), `rewards` 5, `life` 4 (logout membersihkan cache), `cache` 4 (`rev` → `notModified`), `desktop` 5, **`layout` 61** (lebar 360/390/430/768: **tanpa overflow horizontal**, target sentuh ≥44 px, nav bawah tidak menutupi konten terakhir, tanpa `console.error`/`pageerror`).

**Mutasi:** 27 kerusakan sengaja pada kode (mis. hapus cek admin, abaikan saklar, hapus deteksi bentrok, bocorkan stok, loloskan `http://`, matikan escape HTML, hilangkan header Authorization, perkecil target sentuh) — **semuanya membuat tes gagal**, artinya tes tidak lulus secara hampa. (Satu mutasi awal, U6, polanya salah dan sudah diperbaiki lalu dijalankan ulang; B6 awalnya mutan ekuivalen dan diganti dengan mutasi `http://`.)

## 4. Tangkapan layar (`tests/store/shots/`)
01 beranda kosong · 02 marketplace kosong · 03 beranda dengan produk uji · 04 Store ditutup · 05 marketplace dengan produk uji · 06 detail produk · 07 admin kosong · 08 formulir produk · 09 daftar admin · 10 dialog konfirmasi · 11 bentrok versi · 12 galat server · 13 Rewards · 14–15 desktop. Diambil dari Chromium (viewport 390×844 @2x kecuali desktop 1280). Produk bernama "UJI Produk …" adalah **fixture uji**, bukan data resmi.

## 5. BELUM DIUJI (jangan dianggap terbukti)
- **Firestore sungguhan**: transaksi, kuota, latensi, indeks — hanya diuji pada tiruan. `gc-rules.emulator.test.js` butuh Firebase Emulator dan **tidak dijalankan** di sini. Rules tidak berubah, tetapi klaim "klien tidak bisa membaca/menulis `storeCatalog`" berasal dari **membaca** `firestore.rules` (tanpa `match` catch-all), bukan dari tes emulator.
- **Netlify sungguhan**: bundling fungsi `store.js`, variabel lingkungan, header `/store/*`, cold start, batas 10 dtk. Diuji hanya struktur (`deploy-structure`, `functions-load`) dan handler di Node.
- **Verifikasi token Google (identitytoolkit)**: ditiru. Perilaku akun nyata (email belum terverifikasi, akun dinonaktifkan) diuji pada tiruan.
- **iPhone Safari / iOS WebView / APK / Android WebView**: **belum diuji di perangkat nyata**. Yang diuji: Chromium dengan viewport iPhone/Android/tablet/desktop (overflow, target sentuh, nav). Perilaku khusus iOS (gestur geser-kembali, keyboard virtual, safe-area nyata, momentum scroll) hanya ditangani lewat kode, belum dibuktikan.
- **Push/FCM, notifikasi nyata**: lonceng hanya memanggil notifikasi aplikasi yang sudah ada.
- **Beban/konkurensi nyata** dan **pembacaan kuota Spark** (angka di dokumen adalah perkiraan dari kode).
- **Kecocokan visual piksel dengan gambar referensi**: tidak diukur (gambar referensi tidak ada di folder kerja); perbandingan ada di `CHANGELOG-v45-STORE-STAGE2.md` bagian 6.
