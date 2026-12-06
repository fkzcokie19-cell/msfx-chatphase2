# DEPLOY v46 — MSFX Store 2.0 Stage 3 (Katalog bervarian, Keranjang, Checkout, Pesanan Saya, unggah gambar)

**Status paket ini: BELUM di-deploy ke mana pun.** Semua pengujian lokal dengan Firestore/identitas/Storage **tiruan** (lihat `TEST-REPORT-v46-STORE-STAGE3.md`, bagian "BELUM DIUJI").
**Security Rules produksi TIDAK diubah** — Firestore: `firestore-rules-v46-USULAN.txt` **identik byte-per-byte** dengan `firestore.rules` v44.1 (md5 `473872ae39312e186c0411aa811cb7ab`); Storage: **tidak ada** berkas Rules di paket, hanya usulan blok terpisah `storage-rules-v46-USULAN.txt` (lihat `STORAGE-RULES-v46-PENGUJIAN.md`).
**Jangan deploy dan jangan lanjut ke Stage 4 sebelum kamu menyetujui Stage 3.**

## 1. Perubahan konfigurasi
| Item | Perlu? |
|---|---|
| `STORE_V2` | Tetap seperti Stage 2 (default mati; admin pratinjau). **Jangan diisi** sampai katalog siap **dan** kamu siap menerima pesanan (pembayaran belum ada — lihat §5). |
| `STORE_UPLOAD` (**baru**) | Opsional, **default mati**. Isi `1` hanya setelah Firebase Storage aktif **dan** Storage Rules usulan terpasang. Tanpa itu admin tetap bisa memakai URL `https://…` untuk gambar. |
| `STORE_DEADLINE_MS`, `FIREBASE_SERVICE_ACCOUNT` | tidak berubah |
| Koleksi Firestore baru | `storeOrders`, `storeIdem` — dibuat otomatis saat pesanan pertama. **Tanpa indeks komposit baru.** |
| Firestore Rules | **Tidak ada perubahan** (koleksi baru server-only; tanpa `match` baru, default deny untuk klien). |
| Storage Rules | **Tidak diterapkan.** Usulan terpisah; terapkan sendiri setelah §3. |
| `netlify.toml` | tidak berubah (header `/store/*` no-cache dari Stage 2 sudah mencakup berkas baru). |

## 2. Urutan deploy yang disarankan (SETELAH kamu menyetujui)
1. Deploy lewat Git / Netlify CLI seperti v41–v45 (fungsi harus terbundel). **Biarkan `STORE_V2` dan `STORE_UPLOAD` kosong.**
2. `https://<situs>/deploy-check.html` → hijau: `version.json` = **v46**; fungsi `store` TERBIT; berkas `store/st-loader.js, st.js, st.css, st-api.js, st-util.js, st-admin.js, st-cart.js, st-orders.js, st-img.js` ada; probe `store` = AKTIF.
3. Uji dengan **akun FOUNDER/ADMIN** (belum pernah diuji di Netlify/Firebase sungguhan):
   1. Kelola Katalog → buat produk **bervarian** (mis. label "UJI-S"/"UJI-M", harga & stok per varian) → Draft → Terbitkan. Cek Firebase Console `storeCatalog/P…` memuat `variants` (`v1`, `v2`), `vseq`.
   2. Tab Marketplace (mode pratinjau): kartu tampil "mulai Rp …"; Detail: pilih varian → harga berganti; tambah ke keranjang.
   3. Keranjang → Checkout (alamat bila fisik) → **Buat Pesanan**. Cek `storeOrders/O…`: `status: pending_payment`, `items[]` snapshot, `totalIdr`, `pv: true` (karena Store masih tertutup untuk member), dan stok varian di `storeCatalog` **berkurang**; ada `storeIdem/I…`.
   4. Pesanan Saya → buka → **Batalkan** → stok kembali; status Dibatalkan.
   5. Pesanan Masuk (admin) → daftar/detail; batalkan dengan alasan → `adminAudit` memuat `store.order.cancel`.
   6. Ubah harga produk di tab lain, lalu tekan Buat Pesanan di keranjang lama → pesan "Harga berubah", **tidak ada pesanan**.
4. Akun member biasa (saklar mati): "Store belum dibuka"; tidak ada menu admin; `orderCreate` langsung → 503.
5. **Hapus data uji** pesanan/produk "UJI …" lewat Console **hanya bila kamu memutuskan begitu** (paket ini tidak menghapus apa pun).
6. Membuka Store untuk member (`STORE_V2=1`) **sebaiknya menunggu Stage 4** (pembayaran manual). Bila dibuka sekarang, member bisa membuat pesanan "Menunggu Pembayaran" tetapi **belum ada cara membayar di aplikasi**, dan stok tertahan sampai dibatalkan. Itu keputusanmu.

## 3. Mengaktifkan unggah gambar (opsional, terpisah)
Ikuti `STORAGE-RULES-v46-PENGUJIAN.md` §3–§4 (Storage aktif → cadangkan Rules → uji emulator → tempel blok → Rules Playground → Publish → `STORE_UPLOAD=1`). Rollback: kembalikan Rules cadangan dan/atau kosongkan `STORE_UPLOAD`.

## 4. Kuota Firestore (Spark)
Perkiraan dari kode (belum diukur): lihat `DATA-SCHEMA-v46-STORE.md` §8. Inti: `cart` tidak menulis; `orderCreate` = ≤20 baca (cek batas) + 1 transaksi; `orders` ≤50 baca; `adminOrders` ≤100 baca. Tidak ada polling otomatis; klien memuat daftar pesanan hanya saat dibuka (cache 20 dtk).

## 5. ROLLBACK
| Masalah | Tindakan | Efek |
|---|---|---|
| Store bermasalah setelah `STORE_V2=1` | kosongkan `STORE_V2` → deploy ulang | Member kembali melihat "Store belum dibuka" (pesanan & katalog aman) |
| Pesanan menahan stok yang tak jadi dibeli | Pesanan Saya/Pesanan Masuk → Batalkan | stok kembali (transaksi) |
| Kembali total | Netlify → Deploys → pilih **v45** (atau v44.1) → Publish deploy | Keranjang/pesanan hilang dari UI; koleksi `storeOrders/storeIdem` dibiarkan (tidak mengganggu); katalog v45 tetap terbaca (field varian diabaikan) — **lossless** |
| Unggah gambar bermasalah | kosongkan `STORE_UPLOAD`; kembalikan Rules Storage cadangan | tombol unggah hilang; gambar `storage:` tak tampil → placeholder |

## 6. Yang sengaja TIDAK dilakukan paket ini
Tidak ada deploy, tidak ada perubahan Rules produksi, tidak ada perubahan env Netlify, tidak ada penghapusan data, tidak ada perubahan autentikasi/Firebase config. Tidak ada pembayaran, rekening, bukti transfer, verifikasi admin, akses/unduh file digital, ongkir, tracking, diskon, atau IB (Stage 4+; lihat `PLACEHOLDER-v46-STORE.md`). Game Center XP, MSFX Points, Rewards Store lama, dan fitur komunitas lama **tidak disentuh** (semua suite regresi lama hijau).
