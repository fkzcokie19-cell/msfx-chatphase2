# DAFTAR FILE v46 (terhadap baseline v45 = MSFX-v45-STORE2-STAGE2.zip)

Dibandingkan dengan pohon v45 (`diff -rq`, tanpa tangkapan layar dan `__pycache__`). **Semua file lain identik dengan v45** — termasuk `firestore.rules` (md5 `473872ae39312e186c0411aa811cb7ab`), `netlify.toml`, `firebase-messaging-sw.js`, `manifest.webmanifest`, `game/*`, `netlify/functions/*` selain `store.js`, dan semua `netlify/lib/*` selain `st-*.js`.

## Kode yang berjalan (ikut ter-deploy)
| File | Status | Perubahan |
|---|---|---|
| `netlify/functions/store.js` | diubah (+59 −10 → 172 baris) | + action `cart, orderCreate, orders, order, orderCancel, adminOrders, adminOrder, adminOrderCancel`; batas laju & ukuran badan per action; `config` memuat `upload`/`pay`; galat membawa `quote`; cache katalog dibersihkan saat stok/status berubah. |
| `netlify/lib/st-rules.js` | diubah (+180 −14 → 262) | Skema varian/`maxQty`/fitur/spesifikasi + ID varian stabil; `quote()` (harga/stok/varian/arsip dari dokumen server); `cleanLines/cleanShip/cleanNote`; tampilan pesanan (member vs admin); tampilan produk member tanpa stok angka. |
| `netlify/lib/st-store.js` | diubah (+100 −3 → 171) | `createOrder` / `cancelOrder` (transaksi, stok ditahan/dikembalikan, `storeIdem` create-only), daftar pesanan pengguna/semua, nomor & ID pesanan. |
| `netlify/lib/st-core.js` | diubah (+5 −2) | `StErr` membawa `data`; saklar `STORE_UPLOAD` (`uploadOn`, default mati). |
| `store/st-cart.js` | **BARU** (247) | Keranjang lokal per akun, kuotasi server, checkout (alamat bila fisik), kunci idempotensi, penanganan harga berubah/arsip/stok/varian. |
| `store/st-orders.js` | **BARU** (158) | Layar pesanan, Pesanan Saya, Pesanan Masuk admin (daftar/detail/batal). |
| `store/st-img.js` | **BARU** (122) | Rujukan `storage:` → URL, hidrasi gambar, pipeline unggah admin (validasi isi/ukuran/dimensi, ubah ke JPEG, nama acak). |
| `store/st.js` | diubah (+100 −33) | Detail produk (varian, jumlah, tambah/beli), kartu bervarian, lencana keranjang, tautan Pesanan Saya, muat ulang katalog setelah perubahan (`stale`), bendera upload dipertahankan. |
| `store/st-admin.js` | diubah (+94 −29) | Editor: varian, batas jumlah, fitur, spesifikasi, unggah gambar + pembersihan unggahan batal, tombol Pesanan Masuk. |
| `store/st-api.js` | diubah (+3 −3) | Galat membawa `quote`; peta kode galat baru. |
| `store/st-util.js` | diubah (+20 −4) | Pembantu validasi rujukan gambar/ID, ikon baru. |
| `store/st.css` | diubah (+103 −2) | Gaya varian, stepper jumlah, keranjang, checkout, pesanan, unggah; ruang bawah 104 → 168 px (tombol MSFX AI). |
| `store/st-loader.js` | diubah (+2 −2) | `V = "2"` (pemecah cache modul) + komentar. |
| `index.html` | diubah (+4 −2) | **Hanya** komentar + satu baris `storage:` pada jembatan `window.MSFX_STX` (SDK Storage dimuat malas). Tidak ada perubahan navigasi/auth/fitur lama. |
| `deploy-check.html` | diubah (+2 −2) | Daftar probe berkas modul Store ditambah (`st-api/util/admin/cart/orders/img`). |
| `version.json` | diubah | `v46` / `MSFX-v46-STORE2-STAGE3`. |

## Security Rules (USULAN — TIDAK diterapkan ke produksi)
| File | Status |
|---|---|
| `firestore.rules` (+ salinan `firestore-rules-v46-USULAN.txt` di luar ZIP) | **Identik byte-per-byte dengan v44.1/v45.** Koleksi `storeOrders`/`storeIdem` hanya diakses server; tanpa catch-all → default deny untuk klien. |
| `storage-rules-v46-USULAN.txt` (di dalam ZIP **dan** dikirim terpisah) | **BARU.** Blok `storeImages/…` untuk digabung ke Rules Storage yang sudah ada. Tidak ada `storage.rules`/`firebase.json` di paket (tidak bisa ter-deploy tanpa sengaja). |

## Dokumen
`CHANGELOG-v46-STORE-STAGE3.md`, `CHANGED-FILES-v46.md` (ini), `DATA-SCHEMA-v46-STORE.md` (skema + alur order), `STORAGE-RULES-v46-PENGUJIAN.md`, `DEPLOY-v46-STORE-STAGE3.md`, `TEST-REPORT-v46-STORE-STAGE3.md`, `PLACEHOLDER-v46-STORE.md` — **semua BARU**. Dokumen v45 tetap tersimpan sebagai riwayat.

## Tes & alat uji (tidak berjalan di produksi)
| File | Status | Catatan |
|---|---|---|
| `tests/store-orders.test.js` | **BARU** (402) | Backend pesanan/keranjang di Firestore **tiruan** (44 tes). |
| `tests/store-shop-ui.test.py` | **BARU** (364) | Browser Stage 3: detail, keranjang, kondisi berubah, checkout, pesanan, admin, tata letak (222 asersi). |
| `tests/helpers/stui.py` | **BARU** (91) | Perkakas bersama tes browser Stage 3. |
| `tests/storage-rules.test.js` | **BARU** (97) | Uji **statis** usulan Storage Rules (18). Bukan emulator. |
| `tests/storage-rules.emulator.test.js` | **BARU** (64) | Skrip emulator — **belum dijalankan**. |
| `tests/store-mutation-s3.py` | **BARU** (69) | 34 mutasi Stage 3 (O: backend, S: UI). |
| `tests/store-backend.test.js` | diubah (+2 −2) | **Perubahan sengaja terhadap Stage 2:** kunci tampilan produk member bertambah (`hasVariants, maxQty, priceFrom, purchasable, ship`) dan penjagaan kebocoran diperluas (`vseq`, `variants`). Tetap tanpa stok/status/versi. |
| `tests/store-ui.test.py` | diubah (+3 −2) | **Perubahan sengaja terhadap Stage 2:** dua asersi "keranjang nonaktif/'belum tersedia'" diganti asersi keranjang nyata (tombol aktif, toast "Ditambahkan", lencana = 1). Semua asersi Stage 2 lain tidak diubah (186/186 lulus). |
| `tests/store-mutation.py` | diubah (+2 −3) | B5 disesuaikan pola; U2 dihapus (tombol keranjang kini nyata; digantikan mutasi S di `store-mutation-s3.py`). |
| `tests/helpers/st-env.js`, `st-e2e-server.js`, `fbstub.py` | diubah | Firestore tiruan: `runQuery` urut nama dokumen; server uji: bendera upload, `/__as`, mode `cut`; stub Storage. |
| `tests/deploy-structure.test.py`, `tests/deploy-check.test.py` | diubah | Ekspektasi v46, berkas modul baru, "tidak ada storage.rules/firebase.json", md5 `firestore.rules`. |
| `tests/store/shots3/*.png` | **BARU** | Tangkapan layar uji (fixture "UJI …", bukan data resmi). |
