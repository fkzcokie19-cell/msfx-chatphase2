# CHANGELOG v46 — MSFX Store 2.0, STAGE 3 (katalog bervarian, keranjang, checkout, Pesanan Saya, unggah gambar)

Baseline: **MSFX-v45-STORE2-STAGE2.zip** (tidak ditimpa; hasil ini = ZIP baru). Stage 1 dan Stage 2 **tidak diulang**; semua perubahan Stage 2 dipertahankan. **Belum di-deploy. Firestore Rules produksi tidak diubah. Storage Rules tidak diterapkan (hanya usulan terpisah). Stage 4 belum dimulai.**

## 1. Ringkasan
- **Produk** kini mendukung **varian** (label, harga, stok per varian), batas jumlah per pesanan, daftar fitur, dan spesifikasi — untuk produk digital, EA, indikator, terminal, merchandise, Academy, membership, dan bundling (struktur data sama; **isi hanya dari admin**, tidak ada produk bawaan).
- **Detail produk**: pilih varian (harga berganti, varian habis/harga kosong tidak bisa dipilih), jumlah, Tambah ke Keranjang / Beli Sekarang.
- **Keranjang** (tambah, ubah jumlah, hapus, kosongkan, subtotal, ringkasan item) dengan **kuotasi dari server**: produk diarsipkan, stok habis/kurang, varian tidak valid, harga berubah ditangani dengan pesan jelas dan checkout dinonaktifkan sampai beres.
- **Checkout & pesanan**: ID unik + nomor `MSFX-yymmdd-XXXXX`, **snapshot** item/harga, total **dihitung ulang di server dalam transaksi Firestore**, stok ditahan, **idempoten** (tidak ada pesanan ganda), status **Menunggu Pembayaran**. **Tidak ada tombol bayar, tidak ada akses produk digital** (menunggu Stage 4).
- **Pesanan Saya** (daftar, detail, batalkan) hanya untuk pemilik; **Pesanan Masuk** minimal untuk admin (daftar, detail, batalkan + alasan, tercatat di audit).
- **Unggah gambar admin** ke Firebase Storage (dipagari `STORE_UPLOAD`, default mati) + **usulan Storage Rules terpisah** + dokumentasi pengujian.
- Backend: 8 action baru di `store.js` (`cart, orderCreate, orders, order, orderCancel, adminOrders, adminOrder, adminOrderCancel`); semuanya memverifikasi ID token Firebase di server; aksi admin membaca peran segar dari Firestore.

## 2. Keputusan kamu (5 butir) → bagaimana diterapkan
| # | Keputusan | Penerapan |
|---|---|---|
| 1 | Pertahankan tab Store & perilaku feature flag | Tab ke-5 dan `STORE_V2` tidak berubah (tab tetap terlihat; mati → "Store belum dibuka"; admin pratinjau) |
| 2 | Unggah gambar via Storage, audit & usulan Rules terpisah, jangan ubah Rules produksi | Pipeline unggah + `storage-rules-v46-USULAN.txt` (blok untuk digabung) + `STORAGE-RULES-v46-PENGUJIAN.md`. Tidak ada `storage.rules`/`firebase.json` di paket. Status Storage produksi **tidak diketahui** (lihat dokumen) |
| 3 | Pertahankan Rewards Store & ledger MSFX Points lama | `points.js`, `storeProducts`, `pointWallets`, `adminAudit` Points tidak disentuh (suite points/lots hijau); Rewards tetap baca-saja |
| 4 | Rekening, ongkir, hosting file digital, verifikasi IB tetap konfigurasi kosong | Tidak ditambahkan konfigurasi/field/data fiktif; ongkir `null` ("belum dihitung"); `config.pay.ready=false` |
| 5 | Pertahankan fitur lama + perubahan Stage 2 | Semua suite regresi lama dan Stage 2 hijau (lihat laporan tes). Satu pengecualian disengaja: asersi Stage 2 yang menguji "keranjang dinonaktifkan" diganti dengan asersi keranjang nyata |

## 3. Perubahan per bagian tugas
### A. Produk & katalog
`netlify/lib/st-rules.js`: field `variants` (≤20; ID `v1…` ditetapkan server, `vseq` tidak pernah turun), `maxQty` (1–50; bawaan 10 fisik/campuran, 1 lainnya), `features` (≤10), `specs` (≤12); validasi ketat (integer, panjang, field tak dikenal ditolak); produk bervarian → harga/stok produk wajib kosong. `adminSave` = simpan penuh. Editor admin (`store/st-admin.js`) mendapat baris varian, fitur, spesifikasi, batas jumlah, serta pesan galat per kolom. **Harga & stok divalidasi ulang pada checkout** dari dokumen segar di dalam transaksi (cache katalog hanya untuk tampilan).
### B. Unggah gambar
`store/st-img.js` (baru): cek **isi** berkas (JPEG/PNG/WebP), ≤12 MB, 200 px–50 MP, dekode, **ubah ke JPEG ≤ ~1,5 MB (EXIF/GPS hilang)**, nama acak `storeImages/<folder>/<20 acak>.jpg`, unggah dengan batas waktu; yang disimpan ke produk hanya **rujukan path** `storage:…` (bukan URL bertoken), URL diminta per sesi. Unggahan yang dibatalkan dibersihkan. Gagal tertutup dengan pesan jelas (Rules menolak / Storage belum aktif / koneksi). Izin sebenarnya = Storage Rules (usulan), bukan kode klien.
### C. Keranjang
`store/st-cart.js` (baru): penyimpanan lokal per akun (disaring saat dibaca), kuotasi ke `cart`, jumlah dibatasi `maxQty`/stok, tombol hapus item tak tersedia, "Sesuaikan jadi N", lencana jumlah di header (tidak bentrok dengan lencana notifikasi).
### D. Checkout & pesanan
`netlify/lib/st-store.js` `createOrder`/`cancelOrder` (transaksi), `storeIdem` create-only, batas 5 pesanan menunggu, alamat divalidasi server hanya untuk barang fisik. `store/st-orders.js` (baru): layar pesanan, Pesanan Saya, Pesanan Masuk admin. Kunci idempotensi klien bertahan di `sessionStorage` sehingga "Aman menekan Buat Pesanan lagi" benar-benar aman.
### E. Keamanan
ID token diverifikasi di server untuk **setiap** action (tanpa token → 401 untuk 8 action baru, diuji); admin dicek server (member → 403); pesanan orang lain → 404 (tidak membocorkan keberadaan); harga satuan/total/status/diskon/akses **tidak pernah dipercaya dari klien** (klien hanya mengirim `pid, vid, qty, seen, expectTotal, ship, note, key` — diuji pada badan permintaan); field tak dikenal ditolak; teks produk di-escape (uji XSS di detail, keranjang, pesanan); tidak ada rahasia di paket. Firestore Rules tidak diubah.
### F. Pengujian — lihat `TEST-REPORT-v46-STORE-STAGE3.md`.

## 4. Bug nyata yang ditemukan tes browser dan sudah diperbaiki (di dalam Stage 3)
1. **Katalog basi setelah perubahan stok/status**: setelah admin menerbitkan produk, atau pesanan dibuat/dibatalkan (stok berubah), Beranda/Marketplace di sesi yang sama masih menampilkan data lama sampai tab dibuka ulang. Kini perubahan memicu muat ulang berbasis nomor revisi (murah; `notModified` bila sama).
2. **Tombol unggah hilang setelah katalog dimuat ulang**: bendera `upload` tidak ikut dipertahankan saat `S.cfg` diganti (bug laten; menjadi terlihat oleh perbaikan #1). Dipertahankan + ada asersi regresi.
3. **Kilasan status lama pada daftar pesanan** setelah dibatalkan: daftar ter-cache kini langsung memakai status baru.
4. **Lencana keranjang bentrok dengan penghitung lencana notifikasi** (`.sx-bd` vs `.sx-cb`): dipisahkan.
5. **Tombol MSFX AI melayang menutupi konten terakhir** di akhir scroll: ruang bawah Store 104 → 168 px.
(Catatan: perilaku Chromium yang mengulang POST sendiri saat soket putus ternyata **ditahan** oleh idempotensi — satu pesanan; sudah diuji.)

## 5. Hal yang perlu kamu putuskan / ketahui (keputusan desain saya)
1. **Stok ditahan saat pesanan dibuat**, dikembalikan saat batal; **belum ada kedaluwarsa otomatis** (butuh aturan bisnis & job terjadwal). Pencegah penyalahgunaan: maks. 5 pesanan menunggu per pengguna. Alternatif: tidak menahan stok sampai bayar disetujui (risiko oversell). Mohon keputusan di Stage 4.
2. **Alamat pengiriman dikumpulkan** pada checkout barang fisik meski ongkir `null` (agar pesanan lengkap saat ongkir tersedia). Bila tidak diinginkan, bisa ditunda ke Stage 4.
3. **Default `maxQty`**: 10 untuk fisik/campuran, **1** untuk digital/Academy/membership/terminal (mencegah beli ganda tak sengaja); admin bisa mengubah per produk.
4. **Tampilan admin pesanan minimal** (daftar 100 terbaru, detail, batal) ditambahkan karena pembatalan admin diperlukan untuk melepas stok. Verifikasi pembayaran **bukan** bagian ini.
5. **`STORE_UPLOAD` dipagari** karena status Storage produksi tidak diketahui. "EA & Indicator" tetap satu kategori (sesuai referensi Stage 2).
6. Beberapa tes Stage 2 diubah (keranjang kini nyata) — daftar perubahan ada di `CHANGED-FILES-v46.md`.

## 6. Yang sengaja TIDAK dikerjakan
Pembayaran/rekening/bukti transfer/verifikasi admin, akses & unduh file digital, ongkir/tracking, diskon, IB, kedaluwarsa otomatis, notifikasi push pesanan, pembersihan gambar yatim di Storage, perubahan Rules produksi, deploy, dan Stage 4. Rinci di `PLACEHOLDER-v46-STORE.md`.
