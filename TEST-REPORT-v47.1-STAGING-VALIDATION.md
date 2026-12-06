# TEST REPORT v47.1 — MSFX Store 2.0 · Validasi Staging

Tanggal uji: 16 Okt 2026 (WIB). Lingkungan: kontainer pengembangan (Node 22.22.0 default; Node 20.20.0 untuk suite backend Store; Chromium + Playwright).
**Tidak ada pengujian pada Firebase, Firestore, Netlify, Storage, FCM, bank, WebKit, atau perangkat sungguhan.** Semua "PASS" di bawah adalah tes **tiruan (mock), statis, atau Chromium dengan Firebase klien dipalsukan** dan **tidak boleh dibaca sebagai tes produksi/staging nyata**. Matriks per persyaratan ada di `STAGING-VALIDATION-REPORT-v47.1.md`.

## 1. Regresi penuh (`python3 tests/run-regression.py`, dengan `MSFX_V46_DIR` menunjuk ke hasil ekstrak ZIP v46)
**32 berkas, 2.486 kasus lulus, 0 gagal** (`ai.test.js` tidak melaporkan hitungan; keluar kode 0). Tes emulator **tidak dijalankan** (NOT TESTED): `store-rules.emulator.test.js`, `gc-rules.emulator.test.js`, `storage-rules.emulator.test.js`.

| Kelompok | Berkas (kasus) |
|---|---|
| Store backend / pesanan / pembayaran | store-backend (54), store-orders (44), store-pay (56), store-legacy (33) |
| Store UI (Chromium) | store-ui (186), store-shop-ui (222), store-pay-ui (280), store-legacy-ui (31), store-mobile-ui (188) |
| Rules & staging (statis / Node) | store-rules (22), storage-rules (18), gc-rules (15), staging-bundle (39), deploy-structure (106), deploy-check (21), functions-load (18) |
| Game Center / Points / lain-lain (tidak diubah) | game-backend (76), game-quests (45), game-verify (58), games-logic (87), games-ui (274), game-official-ui (97), gc-dashboard (187), gc-ui (32), points (33), lots (21), news (49), news-endpoint (30), recruit (79), recruit-ui (45), aip-room (40), ai |

Node 20.20.0 (runtime produksi): store-backend 54, store-orders 44, store-pay 56, store-legacy 33, store-rules 22, staging-bundle 39 — semua lulus.

## 2. Uji mutasi (membuktikan tes tidak lulus secara hampa; merusak kode satu per satu pada salinan)
| Suite | Hasil |
|---|---|
| `tests/store-mutation.py` (Stage 2) | 26 terdeteksi, 0 lolos |
| `tests/store-mutation-s3.py` | 33 terdeteksi, 0 lolos |
| `tests/store-mutation-s4.py` | 47 terdeteksi, 0 lolos. (Pada putaran pertama mutasi B14 "pola rusak" karena v47.1 mengubah baris yang dimutasi — pola diperbarui ke kode baru, lalu B14 dijalankan ulang: terdeteksi.) |
| `tests/store-mutation-s5.py` (v47.1: warisan, alat migrasi, UI) | 22 terdeteksi, 0 lolos, 0 pola rusak |
| `tests/store-rules-mutation.py` (Rules, statis) | 12/12 terdeteksi |

## 3. Cakupan tes baru v47.1 dan batasnya
| Tes | Membuktikan | TIDAK membuktikan |
|---|---|---|
| `store-legacy.test.js` (33) | definisi & perilaku pesanan warisan; alat migrasi (dry-run, apply, guard produksi, tanpa hapus); tenggat basi dibersihkan; antrean 51 pesanan basi tidak membuat kelaparan; **handler v46 asli** (via `MSFX_V46_DIR`): bentuk dokumen sama, rollback v47→v46→v47 | Firestore nyata, kontensi nyata |
| `store-legacy-ui.test.py` (31) | layar pembeli/admin untuk warisan di Chromium; tanpa rekening/hitung mundur/form unggah; tata letak 360/390/768 | perangkat nyata |
| `store-mobile-ui.test.py` (188) | profil iPhone SE/13 (+lanskap), Pixel 7, Galaxy S5/S24: checkout, unggah (JPEG 12 MP, PNG, WebP, berkas buruk), navigasi, admin di ponsel, target sentuh, `device-probe.html` | **WebKit/Safari**, kamera, HEIC, memori iOS, papan ketik virtual, notch, gestur geser-kembali, pemilih berkas WebView |
| `staging-bundle.test.js` (39) | bundel staging: pengenal produksi diganti, config contoh ditolak, penjaga runtime menolak SA produksi (SA palsu, tanpa jaringan), sumber tidak berubah | proyek Firebase/Netlify staging yang nyata |
| `store-rules.test.js` (22) + mutasi (12) | analisis statis: koleksi Store tidak punya `match` (tolak bawaan); `adminAudit`/`storeProducts`/ledger | **perilaku Rules nyata — emulator NOT TESTED** |
| `store-rules.emulator.test.js` | — | **belum pernah dijalankan** (perlu Java 11+, `@firebase/rules-unit-testing`, `firebase-tools`) |

## 4. NOT TESTED (daftar lengkap)
Emulator Firestore/Storage Rules · Firebase Auth nyata (token, email terverifikasi, peran `profiles`) · Firestore nyata (transaksi, kontensi, indeks, kuota) · Netlify nyata (deploy, penjadwal `store-expire`, log, batas waktu fungsi, header) · FCM/push · bank (tidak ada integrasi) · iPhone Safari, iOS WebView/APK, Android Chrome/WebView nyata · WebKit/Firefox · HEIC · pengukuran latensi unggah di jaringan seluler · pesanan v46 di **produksi** (tidak disentuh) · pemulihan dari kegagalan jaringan di tengah transaksi pada Firestore nyata.

## 5. Cara menjalankan ulang
```bash
python3 tests/run-regression.py --jobs 2                       # semua tes lokal (± 15 menit); MSFX_V46_DIR=<ekstrak ZIP v46> untuk uji handler v46 asli
node tests/store-legacy.test.js                                # tanpa MSFX_V46_DIR: bagian v46 asli DILEWATI (dilaporkan, bukan lulus)
python3 tests/store-mutation-s5.py                             # mutasi v47.1
python3 tests/store-mobile-ui.test.py                          # emulasi perangkat (Chromium)
npx firebase emulators:exec --only firestore --project msfx-rules-test "node tests/store-rules.emulator.test.js"   # NOT TESTED di sini
```
