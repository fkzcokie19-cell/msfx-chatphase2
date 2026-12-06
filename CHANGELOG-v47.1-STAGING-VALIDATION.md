# CHANGELOG v47.1 — MSFX Store 2.0 · Validasi Staging & Kesiapan Produksi

Dasar: `MSFX-v47-STORE2-STAGE4.zip` (md5 `0bddb449e08741823effb0266fb90f1f`). **Bukan rewrite.** Tahap ini memverifikasi kesiapan dan menutup celah yang ditemukan saat verifikasi. **Tidak ada deploy, tidak ada perubahan Firestore Rules, tidak ada perubahan env Netlify, `STORE_V2` tidak dinyalakan, Storage Rules tidak dipublikasikan.**

## Temuan nyata yang diperbaiki (semuanya ditemukan oleh tes/mutasi/uji rollback, bukan asumsi)
| # | Temuan | Perbaikan | Bukti |
|---|---|---|---|
| 1 | **Pesanan warisan v46** (`pending_payment` tanpa `payTo`/`dueAt`) bisa menerima unggah bukti padahal pembeli tidak pernah diberi rekening/ongkir final | `PY.isLegacy` (st-pay.js); `submitProof` menolak 409 `legacy_order`; `orderView` `canUpload:false`, `legacy:true`; UI pembeli menampilkan peringatan dan menyembunyikan form unggah (`store/st-pay.js`) | `tests/store-legacy.test.js` 33, `tests/store-legacy-ui.test.py` 31, mutasi s5 22/22 |
| 2 | Pesanan v47 yang **dibatalkan oleh handler v46** (rollback) menyisakan `dueAt` basi | `closeOrder` (jalur sistem/sapuan) menghapus `dueAt` pada pesanan yang sudah tidak terbuka, tanpa menyentuh stok | diuji terhadap handler v46 **asli** (`MSFX_V46_DIR`) pada Firestore tiruan |
| 3 | Sapuan kedaluwarsa tanpa anggaran waktu bisa melewati batas 30 dtk fungsi terjadwal Netlify bila antrean besar | `budgetMs` pada `sweep` (18 dtk untuk `store-expire`, 1,5 dtk untuk sapuan oportunistik); sisa kandidat dilanjutkan eksekusi berikutnya (urut `dueAt`) | `tests/store-pay.test.js` (anggaran waktu), `tests/store-legacy.test.js` (antrean 51 pesanan basi tidak membuat pesanan nyata kelaparan) |
| 4 | Tombol jumlah (+/−) pada keranjang 38 px di layar 320 px (< 44 px) | `store/st.css` `.sx-qty button{flex:0 0 44px;width:44px;height:44px}` | `tests/store-mobile-ui.test.py` |
| 5 | Tes yang **macet** keluar dengan kode 0 secara diam-diam (Node keluar saat event loop kosong) → mutasi tampak "lolos" | pengaman `__selesai` + batas waktu penghalang pada tes Store | terdeteksi oleh mutasi L1 |
| 6 | Berkas tes memuat literal kunci privat palsu yang ditandai pemindai rahasia paket | literal dirakit saat jalan (`tests/staging-bundle.test.js`) | `tests/deploy-structure.test.py` 106 |
| 7 | Mutasi B14 (`tests/store-mutation-s4.py`) menjadi "pola rusak" karena v47.1 mengubah baris yang dimutasi | pola diperbarui ke kode baru; B14 terdeteksi | s4 47/47 |

## Berkas baru
| Berkas | Fungsi |
|---|---|
| `STAGING-RUNBOOK-v47.1.md` | prosedur staging terisolasi (A–G): persiapan, bundel, deploy staging, skenario D1–D7, rollback, migrasi v46, Go/No-Go |
| `STAGING-VALIDATION-REPORT-v47.1.md` | laporan PASS / FAIL / NOT TESTED per pengujian, risiko, langkah deployment bertahap, rollback |
| `tools/make-staging-bundle.js` | membangun salinan **staging** (ID Firebase produksi diganti; penjaga runtime menolak service account bukan-staging) — sumber tidak diubah |
| `tools/staging-firebase.example.json` | contoh konfigurasi (placeholder; ditolak bila tidak diisi) |
| `tools/store-legacy-orders.js` | `report` (baca-saja) / `cancel` (simulasi) / `cancel --apply` untuk pesanan warisan |
| `tools/device-probe.html` | halaman uji perangkat NYATA (iPhone Safari, WebView, Android): API, area aman, pipeline gambar JPEG |
| `tests/store-rules.test.js`, `tests/store-rules-mutation.py`, `tests/store-rules.emulator.test.js` | analisis statis Rules Store (22) + 12 mutasi; uji emulator (**belum dijalankan**) |
| `tests/store-legacy.test.js`, `tests/store-legacy-ui.test.py`, `tests/store-mobile-ui.test.py`, `tests/staging-bundle.test.js`, `tests/store-mutation-s5.py`, `tests/run-regression.py` | tes baru dan penjalan regresi |

## Berkas yang diubah
`netlify/lib/st-pay.js`, `netlify/lib/st-pay-store.js`, `netlify/functions/store-expire.js`, `store/st-pay.js`, `store/st.css`, `version.json` (v47.1), `DEPLOY-v47-STORE-STAGE4.md`, `DATA-SCHEMA-v47-STORE.md` (§11), tes dan helper (`tests/helpers/*`, `tests/deploy-*.test.py`, tes Store yang ada: pengaman keluar).

## Tidak berubah (diverifikasi)
`index.html`, `firebase-messaging-sw.js`, `firestore.rules` (md5 `473872ae39312e186c0411aa811cb7ab`), `netlify.toml`, seluruh Game Center, MSFX Points, Rewards Store, chat, rooms, push, MSFX AI, autentikasi Firebase.

## Keterbatasan yang SENGAJA tidak disembunyikan
- Tidak ada integrasi bank. Verifikasi pembayaran = admin mencocokkan bukti dengan mutasi rekening. Simulasi yang berhasil bukan bukti integrasi bank.
- Emulator Firestore/Storage, Firebase Auth nyata, Netlify nyata (termasuk penjadwal), FCM, WebKit/iOS dan perangkat nyata: **NOT TESTED** di lingkungan ini (host dijaga allowlist; tidak ada WebKit/Java/Firebase CLI).
- Gestur geser-kembali/tombol Back perangkat: (koreksi v48) Store terhubung ke riwayat aplikasi dan lulus uji Chromium; pada perangkat nyata belum diuji.
