# LAPORAN VALIDASI STAGING & KESIAPAN PRODUKSI — MSFX Store 2.0 v47.1

Tanggal: Jumat 16 Okt 2026 (WIB). Dasar: `MSFX-v47-STORE2-STAGE4.zip` (md5 `0bddb449e08741823effb0266fb90f1f`, sha256 `818ad4ff2b587f5279d6c88e88050ef3e7c1528b92165798f1c7b23a56b6fa4e` — cocok dengan berkas yang saya terima/bangun sebelumnya).

## 0. Keputusan dan batas laporan ini

**Rekomendasi: NO-GO untuk produksi.** v47.1 sudah matang di sisi kode dan tes tiruan, tetapi **belum pernah berjalan di Firebase, Netlify, bank, atau perangkat nyata**. Keputusan itu bergantung pada tiga hal yang hanya bisa kamu jalankan (Runbook D1, D2/D5, D6): emulator Rules, uji di Netlify/Firebase staging, dan uji iPhone/Android nyata.

**Apa yang saya lakukan di tahap ini:** membaca/mengubah kode, menjalankan tes lokal (Node 22 dan Node 20, Chromium), membangun alat dan dokumen.
**Apa yang TIDAK saya lakukan:** tidak ada deploy; tidak ada sambungan ke Firebase, Firestore, Netlify, FCM, atau bank; tidak ada perubahan Firestore Rules produksi (md5 `473872ae39312e186c0411aa811cb7ab`, identik); tidak ada Storage Rules dipublikasikan; `STORE_V2` dan `STORE_UPLOAD` tidak diatur; tidak ada data dihapus; tidak ada perubahan autentikasi/konfigurasi Firebase. Tes "tiruan" tidak dilaporkan sebagai tes Firebase/Netlify.

**Dua pernyataan wajib:**
1. **Tidak ada integrasi bank di v47.1.** Pembayaran = transfer manual BCA; admin mencocokkan bukti (gambar) dengan mutasi rekening secara manual. Alur "bukti → Menunggu Verifikasi → Setujui" yang berhasil pada simulasi **tidak membuktikan** integrasi bank dan aplikasi **tidak** menyebut pembayaran terverifikasi otomatis.
2. **Semua fixture memakai data karangan** (rekening uji `0123456789` a.n. "REKENING UJI MSFX", nomor `081234567890`, domain `example.com`). Tidak ada rekening atau transaksi nyata di repositori, tes, alat, maupun contoh konfigurasi (dipindai; lihat §4).

## 1. Matriks status per pengujian

Legenda: **PASS** = lulus pada lingkungan yang disebut · **FAIL** = gagal · **NOT TESTED** = belum diuji di lingkungan nyata/tidak tersedia di sini (bukan klaim lulus). Kolom "Lingkungan" selalu jujur: *tiruan* = Firestore/identitas tiruan; *Chromium* = peramban nyata dengan Firebase klien dipalsukan; *statis* = analisis kode.

### Persyaratan 1 — Paket v47
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 1.1 | Checksum ZIP v47 | **PASS** | md5/sha256 di atas terverifikasi ulang |
| 1.2 | Changelog, laporan tes, placeholder, petunjuk rollback ada di paket | **PASS** | `CHANGELOG-v47-STORE-STAGE4.md`, `TEST-REPORT-v47-STORE-STAGE4.md`, `PLACEHOLDER-v47-STORE.md`, `DEPLOY-v47-STORE-STAGE4.md` §6 |
| 1.3 | Isi paket bersih (tanpa rahasia / `.env` / `.pem`) | **PASS** | `tests/deploy-structure.test.py` 106/106 (statis) |
| 1.4 | Placeholder jujur (tidak ada klaim fitur yang belum ada) | **PASS** | `PLACEHOLDER-v47-STORE.md`: tanpa unduhan digital, refund, push pesanan, pembayaran otomatis |

### Persyaratan 2 — Staging terpisah dari produksi; tanpa data nyata
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 2.1 | Alat membangun salinan staging: ID Firebase produksi diganti, config contoh/kosong/sama-dengan-produksi ditolak, sumber tidak berubah | **PASS** | `tests/staging-bundle.test.js` 39/39 (statis + Node) |
| 2.2 | Penjaga runtime: fungsi menolak service account bukan-staging **sebelum** jaringan | **PASS** | sama (5 penjaga; produksi & tanpa `project_id` ditolak, staging lolos) — diuji dengan service account **palsu**, tanpa jaringan |
| 2.3 | Proyek Firebase staging & situs Netlify staging yang nyata | **NOT TESTED** | belum ada; saya tidak punya akses dan tidak boleh membuatnya. Runbook A–C |
| 2.4 | Fixture tanpa rekening/transaksi nyata | **PASS** | pemindaian pola nomor rekening/telepon/domain/email: hanya data karangan (§4) |

### Persyaratan 3 — Firestore Rules
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 3.1 | Rules diverifikasi di **emulator** (`tests/store-rules.emulator.test.js`, `gc-rules.emulator.test.js`, `storage-rules.emulator.test.js`) | **NOT TESTED** | tidak ada Java/Firebase CLI/npm di sini; skrip siap dan **belum pernah dijalankan** |
| 3.2 | Analisis **statis** Rules (koleksi Store tanpa `match` = tolak untuk klien; `adminAudit` hanya admin baca & tulis ditolak; `storeProducts` tulis ditolak; ledger/`points*` tidak terbuka) | **PASS (hanya statis)** | `tests/store-rules.test.js` 22/22; 12/12 mutasi Rules terdeteksi (`tests/store-rules-mutation.py`). **Ini BUKAN pengganti emulator.** |
| 3.3 | `firestore.rules` tidak berubah | **PASS** | md5 `473872ae39312e186c0411aa811cb7ab` |

### Persyaratan 4 — Netlify Scheduler `store-expire`, autentikasi endpoint, log, kedaluwarsa, pemulihan stok
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 4.1 | Jadwal terdaftar di `netlify.toml` (`*/15 * * * *`) dan fungsi dapat dimuat | **PASS (statis)** | `functions-load.test.js`, `deploy-structure` |
| 4.2 | Fungsi terjadwal benar-benar **berjalan** di Netlify, log eksekusi, `storeMeta/sweep.at` terisi | **NOT TESTED** | hanya ada di deploy produksi situs Netlify; tidak ada akses |
| 4.3 | Autentikasi endpoint | **NOT TESTED** | menurut dokumentasi Netlify fungsi terjadwal tidak dapat dipanggil lewat URL (belum diverifikasi hidup). Fungsi tidak punya kunci rahasia: aman karena idempoten dan hanya memproses pesanan yang memang jatuh tempo (waktu server). Runbook D2.5 |
| 4.4 | Kedaluwarsa pesanan oleh waktu server; pesanan dengan bukti menunggu **tidak** dikedaluwarsakan | **PASS (tiruan)** | `store-pay.test.js` 56, `store-orders.test.js` 44 |
| 4.5 | Pemulihan stok **idempoten** (sapuan berulang/bersamaan, pembatalan ganda → stok kembali sekali) | **PASS (tiruan)** | `store-pay.test.js`, `store-orders.test.js`, `store-legacy.test.js`; mutasi s4/s5 |
| 4.6 | Anggaran waktu sapuan (18 dtk < batas 30 dtk) dan antrean 51 pesanan basi tidak membuat pesanan nyata kelaparan | **PASS (tiruan)** | `store-pay.test.js`, `store-legacy.test.js` |

### Persyaratan 5 — Otorisasi, kerahasiaan bukti, batas ukuran, akses pemilik
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 5.1 | Tanpa token → 401; member → aksi admin 403 (`admin_only`); Admin → konfigurasi rekening 403 (`founder_only`); hanya FOUNDER menyimpan rekening; peran dibaca segar dari Firestore | **PASS (tiruan)** | `store-backend.test.js` 54, `store-pay.test.js`, mutasi B1 dst. |
| 5.2 | Token Firebase **nyata**, email terverifikasi, peran dari `profiles/{uid}` nyata | **NOT TESTED** | Runbook D3 |
| 5.3 | Bukti transfer: hanya pemilik & admin; pesanan orang lain → 404; daftar tidak memuat isi gambar; `Cache-Control: no-store`, `nosniff` | **PASS (tiruan)** | `store-pay.test.js`, `store-orders.test.js` |
| 5.4 | Batas ukuran: klien ≤ 400 KB / 12 MB masukan; server JPEG ≤ 450 KB, badan ≤ 660.000 byte (413), JPEG diperiksa isinya (bukan nama berkas) | **PASS (tiruan + Chromium)** | `store-pay.test.js`, `store-mobile-ui.test.py` (foto 12 MP, PNG, WebP, berkas buruk) |
| 5.5 | Akses pemilik pesanan (Member B tidak melihat/membatalkan/mengunggah ke pesanan Member A) | **PASS (tiruan)** | `store-orders.test.js`, `store-pay.test.js` |
| 5.6 | Menyembunyikan tombol admin di UI **bukan** pengamanan | **PASS** | otorisasi dipaksa di server; UI hanya petunjuk (mutasi B1/U7 membuktikan tes gagal bila server dilonggarkan) |

### Persyaratan 6 — Alur transfer BCA
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 6.1 | Buat pesanan (snapshot rekening, tenggat, stok ditahan, idempotensi) | **PASS (tiruan + Chromium)** | `store-pay.test.js`, `store-shop-ui.test.py` 222, `store-pay-ui.test.py` 280 |
| 6.2 | Unggah bukti → **Menunggu Verifikasi** (bukan Dibayar); bukti identik tidak dipakai dua pesanan | **PASS (tiruan + Chromium)** | idem |
| 6.3 | Admin verifikasi (wajib isi jumlah diterima ≥ total), tolak (alasan), unggah ulang | **PASS (tiruan + Chromium)** | idem |
| 6.4 | Kedaluwarsa; bukti terlambat ditandai pemeriksaan (tidak hilang) | **PASS (tiruan)** | idem |
| 6.5 | Pembatalan **bersamaan** dengan verifikasi / unggah / sapuan: satu pemenang, stok tidak ganda | **PASS (tiruan, dengan penghalang kebersamaan)** | `store-pay.test.js`, `store-orders.test.js`; pada **Firestore nyata**: **NOT TESTED** (Runbook D5 B1–B4) |
| 6.6 | Pemulihan stok setelah batal/kedaluwarsa/tolak-lalu-batal | **PASS (tiruan)** | idem |
| 6.7 | Alur di Firestore/Auth/Netlify nyata | **NOT TESTED** | Runbook D5 |
| 6.8 | Integrasi bank | **TIDAK ADA / tidak diklaim** | tidak ada kode, tidak ada pengujian; verifikasi = manusia |

### Persyaratan 7 — iPhone Safari/WebView, Android: checkout, unggah gambar, navigasi, tata letak
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 7.1 | Emulasi profil Playwright iPhone SE (320 px), iPhone 13 (+ lanskap), Pixel 7, Galaxy S5 dan S24 (UA, DPR, sentuh, viewport): checkout, unggah (foto 12 MP, PNG tangkapan layar, WebP, berkas buruk), navigasi tab, admin di ponsel, tanpa gulir horizontal, target sentuh ≥ 44 px | **PASS (Chromium)** | `tests/store-mobile-ui.test.py` 188/188. **Bukan WebKit, bukan perangkat.** Temuan: tombol jumlah 38 px di 320 px → diperbaiki |
| 7.2 | iPhone Safari nyata | **NOT TESTED** | tidak ada perangkat/WebKit. Gunakan `tools/device-probe.html` + Runbook D6 |
| 7.3 | WebView iOS / APK; Android Chrome; Android WebView | **NOT TESTED** | idem (pemilih berkas WebView butuh dukungan aplikasi pembungkus) |
| 7.4 | HEIC, memori iOS pada foto besar, kamera, area aman (notch), papan ketik virtual, rotasi pada perangkat | **NOT TESTED** | hanya bisa di perangkat |
| 7.5 | Gestur geser-kembali / tombol Back perangkat | **PASS di Chromium; perangkat nyata NOT TESTED** | **Koreksi (v48):** versi awal laporan ini keliru menyebut Store tidak terhubung ke riwayat. Store memakai satu entri riwayat aplikasi per lapisan (`MSFX_STX.push/back`, `navPop`); `tests/store-mobile-ui.test.py` kini menegaskan: layar dalam mendorong satu entri, `go_back()` menutup detail → daftar, lalu → beranda Store. Perilaku di iOS/WebView/Android nyata belum diuji |

### Persyaratan 8 — Pesanan v46 `pending_payment` lama
| # | Pengujian | Status | Lingkungan / bukti |
|---|---|---|---|
| 8.1 | Definisi "warisan" dan perilaku aman: tidak kedaluwarsa otomatis, unggah bukti ditolak server (409 `legacy_order`), pembatalan mengembalikan stok sekali, ikut batas 5 pesanan | **PASS (tiruan)** | `store-legacy.test.js` 33 (termasuk handler v46 **ASLI** dari ZIP v46 pada Firestore tiruan) |
| 8.2 | UI pembeli/admin untuk warisan: peringatan "jangan mentransfer", tanpa rekening karangan, tanpa form unggah; admin hanya Batalkan | **PASS (Chromium)** | `store-legacy-ui.test.py` 31 |
| 8.3 | Alat migrasi aman: baca-saja bawaan, dry-run, `--apply`, tanpa penghapusan, melewati pesanan berjejak pembayaran, produksi butuh `MSFX_ALLOW_PROD_WRITE`, `--project` harus sama dengan service account **dan** lib | **PASS (tiruan)** | `store-legacy.test.js`; mutasi s5 22/22 |
| 8.4 | Memeriksa pesanan v46 **di produksi** | **NOT TESTED** | saya tidak menyentuh data produksi. Jalankan `report` (baca-saja) atas keputusanmu — Runbook §F |
| 8.5 | Prosedur migrasi/pembatalan tertulis | **PASS (dokumen)** | `STAGING-RUNBOOK-v47.1.md` §F, `DATA-SCHEMA-v47-STORE.md` §11 |

### Persyaratan 9 — Larangan produksi
| # | Pengujian | Status | Bukti |
|---|---|---|---|
| 9.1 | Firestore Rules produksi tidak diubah | **PASS** | md5 identik; `firestore-rules-v47-USULAN.txt` = Rules produksi |
| 9.2 | `STORE_V2` tidak dinyalakan | **PASS** | tidak ada perubahan env/`netlify.toml`; semua-atau-tidak-sama-sekali (tanpa daftar pilot) |
| 9.3 | Storage Rules tidak dipublikasikan; unggah Storage tidak aktif | **PASS** | tidak ada `storage.rules`/`firebase.json` di paket; `STORE_UPLOAD` kosong |

### Persyaratan 10 — Fitur lama tetap utuh (regresi)
| # | Pengujian | Status | Bukti |
|---|---|---|---|
| 10.1 | MSFX Points, Rewards Store, Game Center, chat/rooms, push, MSFX AI, Auth | **PASS (tiruan/statis/Chromium)** | regresi penuh: 32 berkas tes, **2.486 kasus lulus, 0 gagal**; `index.html`, `firebase-messaging-sw.js`, `firestore.rules`, `netlify.toml` tidak berubah |
| 10.2 | Node 20 (runtime produksi) | **PASS** | suite backend Store dijalankan ulang di Node 20.20.0 |
| 10.3 | Fitur lama pada Firebase nyata | **NOT TESTED** | di luar cakupan |

## 2. Temuan nyata tahap ini (semuanya sudah diperbaiki; lihat `CHANGELOG-v47.1-STAGING-VALIDATION.md`)
1. Pesanan warisan v46 bisa menerima unggah bukti tanpa rekening tujuan → ditolak server + UI jujur + alat.
2. Pesanan v47 yang dibatalkan oleh v46 (rollback) menyisakan `dueAt` basi → dibersihkan sapuan.
3. Sapuan tanpa anggaran waktu berisiko melewati 30 dtk → `budgetMs`.
4. Tombol jumlah 38 px di 320 px → 44 px.
5. Tes yang macet keluar kode 0 diam-diam (hampir meloloskan mutasi) → pengaman keluar.
6. Literal kunci palsu di berkas tes ditandai pemindai rahasia → dirakit saat jalan.

## 3. Daftar risiko (berurut dari terpenting)
| ID | Risiko | Tingkat | Status/Mitigasi | Keputusan/aksi |
|---|---|---|---|---|
| R1 | Rules belum diuji emulator; keamanan koleksi Store bersandar pada "tanpa `match` = tolak" yang baru dibuktikan secara statis | Tinggi (sampai D1) | skrip emulator siap; Store hanya diakses lewat server | Jalankan D1 sebelum produksi |
| R2 | Penjadwal belum terbukti berjalan di Netlify | Tinggi | sapuan oportunistik tetap ada, tetapi stok bisa tertahan lebih lama | D2; **jangan buka Store sebelum log penjadwal terbukti** |
| R3 | Tidak ada pengujian perangkat nyata (iOS Safari/WebView, Android) — risiko terbesar untuk unggah foto (memori, HEIC, pemilih berkas WebView) | Tinggi | `device-probe.html`, validasi sisi klien, pesan galat jelas | D6 wajib, semua kelas perangkat |
| R4 | Semua-atau-tidak-sama-sekali: `STORE_V2` membuka Store untuk **semua** member sekaligus; tidak ada daftar pilot | Sedang | rollback cepat: kosongkan `STORE_V2` | Putuskan: buka langsung, atau tambah daftar pilot (perubahan kode — **belum dibuat**) |
| R5 | Bukti berupa tangkapan layar mudah dipalsukan; tidak ada integrasi bank | Sedang | admin wajib mengisi jumlah diterima ≥ total; bukti identik tidak dipakai dua kali; tidak diklaim terverifikasi otomatis | Admin harus mencocokkan mutasi rekening resmi; Founder memeriksa nomor/nama rekening saat menyimpan |
| R6 | Bukti disimpan di Firestore (≤ 450 KB, ≤ 5 per pesanan): berisi data keuangan pribadi; tidak ada kebijakan retensi/penghapusan otomatis | Sedang | koleksi server-only, bukan Storage; `no-store` | Putuskan kebijakan retensi sebelum volume besar; kuota Spark dipantau |
| R7 | Jumlah pesanan warisan di produksi tidak diketahui | Sedang | alat `report` baca-saja | Jalankan `report` atas persetujuanmu; `cancel --apply` hanya atas persetujuan eksplisit |
| R8 | Tombol Back/gestur geser-kembali di perangkat nyata (iOS Safari/WebView, Android) belum diuji | Rendah–Sedang | **Dikoreksi:** Store terhubung ke riwayat aplikasi dan lulus uji Chromium; hanya perilaku di perangkat nyata yang belum teruji | Uji D6 |
| R9 | Perilaku transaksi saat kontensi pada Firestore **nyata** (ABORTED/retry) belum diuji | Sedang | diuji pada tiruan dengan penghalang; transaksi + status diperiksa ulang | D5 B1–B4 |
| R10 | Latensi unggah di seluler & batas waktu fungsi tidak diukur (batas bawaan fungsi Netlify non-terjadwal mengikuti paket situs; umumnya 10 dtk) | Sedang | klien menunggu maks. 45 dtk untuk unggah; "Coba lagi" oleh pengguna memakai kunci idempotensi yang sama (aman diulang); bukti ≤ 400 KB | Ukur pada D6/D5 di jaringan seluler |
| R11 | Pengembalian dana, pengiriman berkas digital, push pesanan **tidak ada** | Rendah (sengaja) | `PLACEHOLDER-v47-STORE.md`; UI tidak mengklaim | Refund dilakukan di luar aplikasi |
| R12 | Throttle `store-expire` 30 dtk per instans bersifat lokal | Rendah | idempoten; aman bila berjalan berbarengan | — |
| R13 | Hitung mundur di klien memakai jam perangkat (hanya tampilan); keputusan kedaluwarsa memakai jam server | Rendah | server yang memutuskan | — |

## 4. Pemeriksaan data fixture / kebocoran
Pemindaian pola nomor rekening, nomor telepon, email, domain, kunci pribadi, dan token di seluruh pohon: hanya data karangan (`0123456789`, "REKENING UJI MSFX", `081234567890`, `example.com`), ID pengirim FCM publik produksi yang sudah ada di tes kebocoran lama, konstanta LCG `1013904223`, dan `recruit@msfx.id` (fixture rekrutmen lama). **Tidak ada** rekening/transaksi nyata, kunci pribadi, atau service account. (`tests/deploy-structure.test.py` memeriksa pola rahasia di seluruh paket.)

## 5. Langkah deployment bertahap (SEMUA menunggu persetujuan eksplisit Founder; saya berhenti di sini)
| Tahap | Isi | Siapa | Gerbang keluar |
|---|---|---|---|
| S0 | Baca laporan ini; setujui pembuatan staging | Founder | persetujuan tertulis untuk S1 |
| S1 | Buat proyek Firebase **staging**, situs Netlify **staging**, 4 akun uji; bangun bundel (`make-staging-bundle.js`); deploy `--prod` ke **situs staging** | Founder/operator | `deploy-check` hijau; `store-expire` tampil Scheduled |
| S2 | D1 — emulator Rules (Firestore + Store [+ Storage hanya bila kelak diusulkan]) | operator | semua lulus |
| S3 | D2–D5 di staging (penjadwal, otorisasi nyata, kerahasiaan/ukuran, alur BCA uji + balapan) | operator | semua lulus; stok akhir cocok |
| S4 | D6 — perangkat nyata (iPhone Safari, iOS WebView/APK, Android Chrome, Android WebView) + `device-probe` | operator | tiap baris ☑ |
| S5 | Pemantauan staging ≥ 24 jam (≥ 90 siklus jadwal) tanpa galat tak terduga | operator | log bersih |
| S6 | Kirim hasil S2–S5 → saya buat laporan penutup → **Founder memutuskan GO** | Founder | persetujuan eksplisit |
| S7 | Produksi, Store masih TERTUTUP: deploy v47.1 (`STORE_V2` & `STORE_UPLOAD` kosong); `deploy-check`; verifikasi `store-expire` terjadwal & log; jalankan `store-legacy-orders.js report` (baca-saja) pada produksi | Founder/operator | `report` = jumlah diketahui; penjadwal terbukti |
| S8 | Migrasi pesanan warisan produksi (`cancel` dry-run → `--apply` hanya atas persetujuan eksplisit); Founder mengisi Rekening BCA resmi + ongkir lewat panel; uji pratinjau dengan akun Founder/Admin (nominal kecil nyata bila Founder mau) | Founder | pesanan warisan 0; rekening cocok dengan bank |
| S9 | Buka Store (`STORE_V2`) — keputusan **terpisah**; pantau 24 jam pertama (log fungsi, kuota Firestore, antrean verifikasi) | Founder | — |
| Rollback | lihat §6 | | |

Firestore Rules: **tidak ada yang dipublikasikan** pada tahap mana pun (usulan = Rules produksi). Storage Rules: **tidak dipublikasikan** (Store tidak memakai Storage).

## 6. Rollback yang sudah diperiksa
| Skenario | Diperiksa bagaimana | Hasil | Catatan |
|---|---|---|---|
| Tutup Store (`STORE_V2` kosong) | uji backend `store-pay.test.js`: tanpa flag, member ditolak 503 `disabled` pada 10 aksi tanpa efek tulis; admin/FOUNDER tetap dapat membuat pesanan pratinjau. Kode (`store.js`): hanya non-admin yang ditolak, jadi verifikasi/pembatalan admin tidak ikut tertutup (diuji untuk pesanan & konfigurasi, belum satu per satu untuk setiap aksi admin) | **PASS (tiruan)** | rollback paling aman setelah ada pembayaran nyata; **belum** dicoba di Netlify nyata |
| Rollback kode ke v46 | handler v46 **ASLI** (dari ZIP v46) dijalankan pada pesanan buatan v47 di Firestore tiruan | **PASS (tiruan)** | v46 membatalkan `pending_payment` buatan v47 dan stok kembali sekali; status Stage 4 tampil mentah dan tak bisa diproses v46; **temuan:** `dueAt` basi → dibersihkan sapuan v47.1 |
| Kembali maju ke v47.1 setelah rollback | uji maju-mundur pada tiruan | **PASS (tiruan)** | tanpa stok ganda; pesanan yang dibuat v46 menjadi "warisan" → alat §F |
| Rollback ke v44.1/v45 | pembacaan dokumen/kode: koleksi Stage 3–4 dibiarkan, tidak mengganggu | **PASS (dokumen)** | tidak diuji dinamis |
| Fungsi terjadwal bermasalah | `DEPLOY-v47` §6 (nonaktifkan `store-expire` / hapus blok jadwal) | **Prosedur diperiksa, belum dijalankan di Netlify** | sapuan oportunistik tetap ada |
| Rekening salah | `DEPLOY-v47` §6: koreksi lewat panel (pesanan baru memakai rekening baru); pesanan lama menyimpan snapshot → batalkan & minta pesan ulang | **Prosedur diperiksa** | uji tiruan (`store-pay.test.js`): snapshot rekening/ongkir pada pesanan lama tidak berubah setelah pengaturan diganti |
| Pembayaran tersetujui keliru | Batalkan (stok kembali, entitlement dicabut, bukti tetap) | **PASS (tiruan)** | refund di luar aplikasi |
| Rules | tidak ada perubahan → tidak ada rollback Rules | **PASS** | |

**Batas rollback:** jangan rollback *kode* bila sudah ada pesanan `awaiting_verification`/`paid`; tutup lewat `STORE_V2` kosong.

## 7. Integritas & cara memverifikasi paket ini
Lihat `MANIFEST` pada pesan penyerahan: nama ZIP, md5, sha256, jumlah berkas, md5 `firestore.rules`. Regresi: `MSFX_V46_DIR=<hasil-ekstrak-ZIP-v46> python3 tests/run-regression.py`. Detail tes: `TEST-REPORT-v47.1-STAGING-VALIDATION.md`.

## 8. Status akhir
Saya **berhenti sebelum deployment produksi dan menunggu persetujuan Founder.** Tidak ada langkah S1–S9 yang dijalankan oleh saya.
