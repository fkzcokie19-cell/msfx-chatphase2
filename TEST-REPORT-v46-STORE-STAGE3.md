# LAPORAN TES v46 — MSFX Store 2.0 Stage 3

Tanggal uji: 15 Okt 2026. Semua tes dijalankan di lingkungan pengembangan (Linux, Node 22, Chromium Playwright). **Tidak ada satu pun tes yang menyentuh Firebase/Netlify/Storage sungguhan, Firebase Emulator, atau perangkat iPhone/Android sungguhan.** Pembagian jenis tes di bawah dibuat eksplisit agar tidak ada klaim berlebihan.

## 0. Legenda jenis pengujian
| Kode | Arti | Yang dibuktikan | Yang TIDAK dibuktikan |
|---|---|---|---|
| **MOCK-BE** | Handler Netlify asli (`store.js`/`st-*.js`) dipanggil langsung di Node; Firestore REST, Firebase identitytoolkit, dan OAuth = **tiruan buatan sendiri** (`tests/helpers/*-env.js`) | logika bisnis, otorisasi, validasi, transaksi (urutan baca/tulis, prakondisi, ulang saat konflik pada tiruan) | perilaku Firestore/Google/Netlify sebenarnya, latensi, kuota, konkurensi nyata |
| **MOCK-UI** | `index.html` + `store/*` asli di Chromium; SDK Firebase sisi klien = **stub** (`fbstub.py`); `/.netlify/functions/store` → handler asli di atas Firestore tiruan | alur layar, status loading/kosong/galat, DOM, tata letak, target sentuh, kebocoran XSS | Firebase Auth/Storage/Firestore klien sungguhan, Netlify, **iOS Safari/WebView/APK/Android** |
| **STATIS** | membaca berkas / mengevaluasi teks | struktur, ada/tidaknya berkas, ekspresi Rules diterjemahkan ke JS | Rules dieksekusi mesin Firebase |
| **EMULATOR** | Firebase Emulator Suite | — | **BELUM DIJALANKAN** (lihat §3) |
| **NYATA** | layanan produksi/staging | — | **TIDAK ADA** (lihat §4) |

## 1. Hasil ringkas
| Suite | Jenis | Hasil |
|---|---|---|
| `store-orders.test.js` (keranjang, pesanan, idempotensi, stok, akses, kegagalan backend) | MOCK-BE | **44 lulus, 0 gagal** |
| `store-backend.test.js` (katalog, admin, auth; termasuk tes baru token proyek lain) | MOCK-BE | **54 lulus, 0 gagal** (53 dari Stage 2 + 1 baru; 1 asersi kunci tampilan diperbarui) |
| `store-shop-ui.test.py` (detail, keranjang, kondisi berubah, checkout, pesanan, admin, tata letak 360/390/430/768 px) | MOCK-UI | **222 lulus, 0 gagal** |
| `store-ui.test.py` — **regresi Stage 2** | MOCK-UI | **186 lulus, 0 gagal** (2 asersi "keranjang nonaktif" diganti sengaja, lihat `CHANGED-FILES-v46.md`) |
| `storage-rules.test.js` (usulan Storage Rules) | **STATIS** (bukan emulator) | **18 lulus, 0 gagal** |
| `storage-rules.emulator.test.js` | EMULATOR | **tidak dijalankan** |
| Mutasi Stage 3 — `store-mutation-s3.py` (34 mutasi: 18 backend, 16 UI) | MOCK | **34 terdeteksi, 0 lolos** (putaran pertama 32/34; O18 & S7 lolos → celah tes ditutup (tes token proyek lain; mutasi ganda untuk dua penjaga varian) → terdeteksi) |
| Mutasi Stage 2 — `store-mutation.py` (13 backend + 13 UI; B5 disesuaikan pola, U2 dihapus karena tombol keranjang kini nyata) | MOCK | **26 terdeteksi, 0 lolos** (dijalankan ulang di v46) |
| `deploy-structure.test.py` | STATIS | **99 lulus, 0 gagal** |
| `deploy-check.test.py` | MOCK-UI | **21 lulus, 0 gagal** |
| `functions-load.test.js` (semua fungsi termuat, termasuk `store`) | STATIS/MOCK | **17 lulus, 0 gagal** |
| ESLint (`no-undef`, `no-redeclare`, `no-dupe-keys`, `no-unreachable`) pada `store/*.js`, `netlify/functions/store.js`, `netlify/lib/st-*.js` | STATIS | **bersih** (config buatan sendiri; `node --check`/`--input-type=module --check` semua berkas lolos) |

### Regresi fitur lama (tidak ada perubahan kode pada area ini; dijalankan ulang di v46)
| Suite | Hasil |
|---|---|
| `points.test.js` (MSFX Points) | 33 lulus |
| `lots.test.js` | 21 lulus |
| `recruit.test.js` / `recruit-ui.test.py` | 79 / 45 lulus |
| `news.test.js` / `news-endpoint.test.js` | 49 / 30 lulus |
| `ai.test.js` | 11 lulus |
| `game-backend.test.js` | 76 lulus |
| `game-quests.test.js` | 45 lulus |
| `game-verify.test.js` | 58 lulus |
| `games-logic.test.js` | 87 lulus |
| `gc-rules.test.js` (statis, bukan emulator) | 15 lulus |
| `aip-room.test.py` | 40 lulus |
| `gc-ui.test.py` | 32 lulus |
| `gc-dashboard.test.py` | **187 lulus** pada run ulang. Catatan jujur: pada run penuh pertama, **1 asersi gagal** (`leaderboard … tanpa penanda "Kamu"`, tes Game Center yang bergantung waktu muat; dijalankan saat CPU sibuk) → run ulang tunggal **187/187**, dan run akhir juga **187/187**. Kode Game Center tidak diubah di v46 — saya menilai ini flaky, bukan regresi, tetapi tidak membuktikannya sebagai bug/bukan-bug lebih jauh. |
| `games-ui.test.py` | 274 lulus |
| `game-official-ui.test.py` | 97 lulus |

## 2. Cakupan tugas F (apa yang diuji → di mana)
| Skenario | MOCK-BE (`store-orders`/`store-backend`) | MOCK-UI (`store-shop-ui`) |
|---|---|---|
| Produk tersedia & **diarsipkan** | draf/arsip tidak bisa dibeli (O6); detail arsip = 404 | arsip → keranjang "sudah tidak tersedia", checkout nonaktif; arsip saat checkout → kembali ke keranjang, **tanpa pesanan**; nama produk arsip tidak bocor |
| **Perubahan harga** | total ≠ `expectTotal` → 409 `price_changed` + kuotasi baru; harga tagihan dari server, bukan `seen` (O8) | peringatan "Harga berubah dari…" + subtotal baru; harga berubah saat tombol ditekan → pesanan tidak dibuat, total baru tampil, konfirmasi ulang → harga BARU |
| **Stok habis / kurang** | `sold_out`, `qty_over_stock`, `qty_over_limit`; stok ditahan & kembali saat batal; dua pesanan berebut stok terakhir (tiruan) | "Stok habis", "Stok tersisa N", "Sesuaikan jadi N" |
| **Kuantitas tidak valid** | 0, negatif, desimal, string, >99, melebihi `maxQty`, baris ganda digabung | stepper dibatasi `maxQty` (+ nonaktif di batas); isian lokal rusak disaring |
| Varian tidak valid | ID tidak dikenal, varian pada produk tanpa varian, varian dihapus (ID tidak dipakai ulang) | "Varian ini sudah tidak tersedia"; varian habis tak bisa dipilih |
| **Pesanan duplikat / idempotensi** | kunci sama → pesanan sama (`dup`), stok tidak berkurang dua kali; kunci sama isi beda → 409 `key_reused`; marker idempotensi (O3) | koneksi putus (jawaban terpotong) → "Aman menekan lagi" → pesanan yang sama; soket putus + ulang otomatis peramban → 1 pesanan; ketuk dua kali → 1 permintaan |
| **Tanpa autentikasi** | semua action Stage 3 tanpa token/token sampah/kedaluwarsa/anonim/email belum verifikasi → 401; token proyek Firebase lain (aud/iss) → 401 (diuji pada `catalog`; kode verifikasi identik untuk semua action) (O16–O18) | semua action tanpa token → 401, tidak ada pesanan terbuat |
| **Pesanan pengguna lain** | baca → 404, batal → 404 (status tetap), daftar hanya milik sendiri; member → admin action 403 (O4, O5, O11) | idem dari halaman pengguna asli |
| **Kegagalan backend** | commit gagal / kuota Firestore habis → 503 tanpa efek setengah jadi (kirim ulang kunci sama berhasil sekali), Firestore menggantung → 504, transaksi ABORTED diulang otomatis | server 502 HTML / jaringan terputus → pesan jelas, tombol aktif lagi, **tidak ada pesanan palsu**, coba lagi berhasil tepat 1 pesanan; daftar pesanan gagal → keadaan galat + Coba lagi |
| Keamanan klien | badan permintaan hanya `pid/vid/qty/seen/expectTotal/ship/note/key` | verifikasi pada permintaan nyata di Chromium; XSS di detail/keranjang/pesanan tampil sebagai teks |
| Tidak ada klaim palsu | `shippingIdr` selalu `null`; tidak ada field diskon/pembayaran/akses; `config.pay.ready=false` | tidak ada tombol bayar/transfer/unduh/akses/lacak; catatan "Pembayaran di aplikasi belum tersedia"; tanpa rating/ulasan |
| Unggah gambar | `config.upload` hanya admin & `STORE_UPLOAD`; backend hanya menerima rujukan `storage:storeImages/<folder>/<berkas>.jpg` | teks bernama .png ditolak (isi dicek), 13 MB ditolak, 100×100 ditolak, JPEG rusak ditolak, Storage menolak → pesan Rules & **tanpa rujukan ditambahkan**, sukses → path acak/`image/jpeg`/ukuran, yang disimpan hanya `storage:…`, unggahan batal dibersihkan |
| Tata letak | — | 360/390/430/768 px: tanpa scroll horizontal, target sentuh ≥44px, konten terakhir bisa digulir di atas bilah navigasi (detail varian, keranjang, checkout, Pesanan Saya, detail pesanan, admin form, Pesanan Masuk) |

### 2.4 Uji mutasi
Mutasi merusak kode satu per satu pada salinan project lalu memastikan tes **gagal** (mutasi "terdeteksi"). Hasil Stage 3: **34/34 terdeteksi** (O1–O18 backend: expectTotal, stok tidak dikurangi, marker idempotensi, pesanan orang lain bisa dibaca/dibatalkan, produk arsip bisa dibeli, batas jumlah/stok, harga dari klien, batas pesanan menunggu, stok tidak kembali, cek admin, alamat, varian tidak valid, stok habis, `key_reused`, email belum verifikasi, anonim, audience proyek lain; S1–S16 UI: harga dari klien ikut dikirim, kunci idempotensi baru tiap kirim, keranjang tidak dikosongkan, penyaringan lokal dihapus, escape HTML dimatikan, tanpa konfirmasi batal/kosongkan, varian tidak wajib, varian habis bisa dipilih, pemeriksaan isi/ukuran/dimensi unggah dihapus, pembersihan yatim dihapus, tombol unggah tanpa saklar, target sentuh dikecilkan, catatan pembayaran diganti klaim "terverifikasi"). Mutasi Stage 3 yang lolos pada putaran pertama (O18, S7) ditutup dengan tes baru/mutasi ganda. Mutasi Stage 2 dijalankan ulang: **26/26 terdeteksi**. Batasan: mutasi hanya membuktikan tes peka terhadap 60 kerusakan yang saya pilih, bukan bahwa tidak ada bug lain.

## 3. EMULATOR — belum dijalankan
Firebase Emulator tidak bisa dipasang di lingkungan pengembangan (registry npm & `storage.googleapis.com` tidak terjangkau). Ditulis **tetapi tidak dijalankan**: `tests/storage-rules.emulator.test.js` (Storage Rules + aturan lintas-layanan ke Firestore). Perintah dan Rules Playground: `STORAGE-RULES-v46-PENGUJIAN.md` §4. Rules Firestore tidak berubah, sehingga emulator Firestore tidak ditambahkan; `gc-rules.emulator.test.js` (Stage lama) juga belum pernah dijalankan di sini.

## 4. PENGUJIAN LAYANAN NYATA — tidak ada
**Tidak diuji nyata:** Firebase Auth (ID token sungguhan), Firestore sungguhan (transaksi/konkurensi/kuota/indeks), Firebase Storage (unggah, `getDownloadURL`, Rules sungguhan), Netlify Functions (bundling, batas 10 dtk, cold start, env), identitytoolkit sungguhan, FCM, serta **perangkat nyata** (iPhone Safari, iOS WebView/APK, Android WebView; safe-area/keyboard/gesture nyata). Chromium desktop dengan viewport seluler ≠ iPhone.
Konsekuensi: setelah kamu menyetujui, uji coba terbatas di staging/produksi dengan akun admin (`DEPLOY-v46-STORE-STAGE3.md` §2) adalah **satu-satunya** cara membuktikan jalur nyata; sampai itu dilakukan, status Stage 3 = "lolos tes lokal/tiruan".

## 5. Batasan tes yang diketahui
- Firestore tiruan meniru urutan baca/tulis, prakondisi `exists`, dan ulang transaksi — bukan semantik penguncian Firestore sebenarnya. Perlombaan stok dua pembeli teruji pada tiruan.
- Pemeriksaan batas "5 pesanan menunggu" bukan atomik terhadap permintaan paralel berkunci berbeda (stok tetap aman karena transaksi); tidak ada tes konkurensi nyata untuk batas itu.
- Tangkapan layar memakai fixture "UJI …" (bukan produk/transaksi resmi).
- Estimasi biaya baca/tulis dari membaca kode, bukan pengukuran.
- Tes statis Storage Rules memakai penerjemah buatan sendiri (bukan mesin Rules).

## 6. Tangkapan layar (`tests/store/shots3/`, viewport 390×844 @2x, mode seluler, fixture uji)
| Berkas | Isi |
|---|---|
| `00-ringkasan-produk-keranjang-checkout-pesanan.png` | Ringkasan 4 layar yang diminta: halaman produk, keranjang, checkout, Pesanan Saya |
| `01-detail-varian.png` | Halaman produk: varian (S/M/XL-habis), jumlah, fitur/spesifikasi, tombol |
| `02-keranjang-kosong.png`, `03-keranjang.png` | Keranjang kosong dan berisi (3 baris, subtotal dari server) |
| `04-keranjang-harga-berubah.png`, `05-keranjang-stok.png` | Peringatan harga berubah; stok kurang |
| `06-checkout.png`, `07-checkout-harga-berubah.png` | Checkout (alamat barang fisik) dan peringatan harga berubah saat konfirmasi |
| `08-pesanan-baru.png` | Layar pesanan setelah dibuat (Menunggu Pembayaran, snapshot, alamat) |
| `09-pesanan-kosong.png`, `10-pesanan-saya.png`, `11-detail-pesanan.png` | Pesanan Saya (kosong/berisi) dan detail |
| `12-admin-varian.png`, `13-admin-unggah.png`, `14-admin-pesanan.png` | Editor varian, unggah gambar, Pesanan Masuk |
