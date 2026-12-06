# CHANGELOG v47 — MSFX Store 2.0, STAGE 4 (transfer manual BCA, verifikasi pembayaran, penyelesaian pesanan)

Baseline: **MSFX-v46-STORE2-STAGE3.zip** (tidak ditimpa; hasil ini = ZIP baru). Stage 1–3 **tidak diulang**; semua fitur Stage 2–3 dipertahankan (daftar perubahan yang disengaja pada perilaku/tes Stage 3 ada di §5).
**Belum di-deploy. Firestore Rules produksi tidak diubah (md5 `473872ae39312e186c0411aa811cb7ab`). Storage Rules tidak diterapkan dan unggah Storage tidak diaktifkan. `STORE_V2` tidak dinyalakan. Berhenti di sini sampai kamu menyetujui.**

## 1. Ringkasan
- **Pembayaran = transfer manual ke rekening BCA milik Admin MSFX** yang diisi admin (FOUNDER) di panel. **Tidak ada nomor rekening, nama pemilik, atau bank bawaan di kode/data** — sebelum diisi, pesanan tidak bisa dibuat (`payment_not_ready`). Tidak ada Virtual Account, QRIS, gateway, atau simulasi "pembayaran sukses".
- **Pembeli** melihat nomor pesanan, total (termasuk ongkir), batas bayar (hitung mundur), dan instruksi transfer (tombol Salin rekening/jumlah). Setelah mengunggah bukti, status = **Menunggu Verifikasi** — **bukan Dibayar**. Pernyataan jujur di layar: pembayaran tidak diverifikasi otomatis; admin mencocokkan mutasi rekening secara manual.
- **Admin** memeriksa bukti, mengisi **jumlah yang benar-benar diterima** (harus ≥ total), lalu **Setujui** (→ Dibayar) atau **Tolak** (alasan wajib; tercatat). Pesanan baru dihitung dibayar setelah persetujuan admin. Screenshot bukti **bukan** bukti pembayaran sah dengan sendirinya.
- **Mesin status** di backend: Menunggu Pembayaran → Menunggu Verifikasi → Dibayar → Diproses → Dikirim / Selesai; plus Pembayaran Ditolak, Dibatalkan, Kedaluwarsa. Setiap perubahan divalidasi server menurut peran (pembeli/admin/sistem); lompatan tidak sah → `409 bad_transition`.
- **Batas bayar 24 jam** (dapat diatur FOUNDER 1–168 jam) dihitung dari **waktu server**. Kedaluwarsa dijalankan proses tepercaya: fungsi terjadwal `store-expire` (tiap 15 menit) + sapuan oportunistik. Stok dikembalikan **atomik & idempoten**; pesanan yang sudah punya bukti menunggu verifikasi **tidak disentuh**.
- **Pembayaran terlambat** (bukti masuk setelah pesanan kedaluwarsa/dibatalkan): bukti **tidak dihapus**, pesanan tetap tertutup dan ditandai untuk pemeriksaan admin (`late_payment_proof`); admin dapat **membuka kembali** (stok ditahan lagi, atau `409 stock_short` bila stok sudah habis).
- **Ongkos kirim** diatur admin (tarif datar per opsi). Tidak ada tarif bawaan/gratis ongkir otomatis/kurir fiktif. Total dihitung ulang server; alamat & ongkir tersimpan sebagai snapshot di pesanan.
- **Pengiriman/resi**: status Dikirim hanya untuk barang fisik; kurir wajib, nomor resi **hanya bila diisi admin**; tidak ada tautan pelacakan atau estimasi tiba.
- **Produk digital / Academy / membership**: dibuat **entitlement** (`storeEntitlements`) oleh server **hanya saat pembayaran disetujui**, status "Menunggu pemenuhan admin"; admin menandai Aktif/Dicabut. **Tidak ada pengiriman berkas, tautan unduh, atau akses kelas** di Stage ini (hosting berkas belum diputuskan). Status akses tidak pernah dipercaya dari frontend.
- 15 action baru di `store.js` (`proofSubmit, proof, entitlements, adminProof, adminPayApprove, adminPayReject, adminOrderAdvance, adminOrderReopen, adminReviewResolve, adminEntGrant, adminEntRevoke, adminPayCfg, adminPayCfgSave, adminShipCfg, adminShipCfgSave`); fungsi baru terjadwal `store-expire`. Action Stage 3 tetap.

## 2. Keputusan desain yang perlu kamu ketahui
| Topik | Keputusan | Alasan |
|---|---|---|
| Penyimpanan bukti transfer | **Firestore** (`storeProofs` metadata + `storeProofData` base64 JPEG ≤ 450 KB), **bukan** Firebase Storage | Storage Rules belum diverifikasi lewat emulator → sesuai batasanmu, unggah Storage **tidak diaktifkan**. Berkas diperiksa server (isi JPEG, dimensi, ukuran). |
| Siapa boleh mengubah rekening | **Hanya FOUNDER** (dua pemeriksaan independen). ADMIN boleh **melihat**. | Mengubah tujuan transfer = risiko penipuan; dipersempit. Ongkir boleh ADMIN & FOUNDER. |
| Setujui pembayaran | admin wajib mengisi **jumlah diterima ≥ total**; lebih bayar tetap disetujui tetapi ditandai `overpaid`; kurang bayar ditolak 409 `amount_short` (admin menolak bukti dengan alasan) | Jumlah tidak boleh "dianggap pas" tanpa dicek. |
| Setelah bukti ditolak | pembeli boleh unggah ulang; tenggat diperpanjang ≥ **6 jam**; maksimal **5** unggahan per pesanan; gambar identik dengan yang ditolak tidak diterima lagi | Mencegah tebak-tebakan/spam; pembeli diberi waktu wajar. |
| Gambar bukti sama di pesanan lain | ditolak `proof_duplicate` (ID bukti = hash isi, create-only) | Anti pemakaian ulang bukti. Ini **bukan** bukti keaslian transfer. |
| Admin membatalkan pesanan yang sudah ada bukti/dibayar | boleh dengan alasan wajib; stok kembali; bukti & catatan **tidak dihapus**; pesanan ditandai pemeriksaan (uang mungkin perlu dikembalikan **di luar aplikasi**) | Tidak ada refund di aplikasi. |
| Batas pesanan belum selesai per pengguna | 5 (menunggu bayar / ditolak / menunggu verifikasi) | Mencegah penahanan stok massal. |
| Stok di editor admin | tetap semantik Stage 3 (angka absolut = stok **tersedia**) | Tidak diubah; dicatat sebagai risiko di laporan tes. |

## 3. Perubahan per bagian tugas
### A. Konfigurasi rekening & ongkir (admin)
`netlify/lib/st-pay.js` (aturan murni: `cleanPayCfg`, `cleanShipOpts`, `assignShipIds`), `st-pay-store.js` (persistensi), `store.js` (action `adminPayCfg`, `adminPayCfgSave`, `adminShipCfg`, `adminShipCfgSave`). Nomor rekening wajib **teks** 6–20 digit (nol di depan terjaga), nama 2–60, jam batas 1–168, `expectV` (konflik 409), audit mencatat nomor **tersamar** (`••••1234`). Layar admin: `store/st-setup.js` (Kelola Katalog → "Rekening BCA": hanya bisa disimpan FOUNDER, dengan dialog konfirmasi; Kelola Katalog → "Ongkos Kirim" per opsi: label, tarif, aktif/nonaktif, catatan). ID opsi ongkir `s1…` ditetapkan server dan tidak dipakai ulang.

### B. Checkout & pesanan (`st-store.js`, `st-cart.js`, `st-orders.js`)
Pembeli memilih opsi ongkir (barang fisik); server menghitung `total = subtotal + ongkir`, membandingkan dengan `expectTotal` (`409 price_changed` + kuotasi baru), menyimpan snapshot rekening (`payTo`), opsi ongkir (`shipOpt`), batas bayar (`expiresAt`/`dueAt`, ms server), `payment`, `pay[]`, `history[]`. Pesanan fisik ditolak (`ship_not_ready`) bila admin belum mengisi ongkir; semua pesanan ditolak (`payment_not_ready`) bila rekening belum diisi.

### C. Bukti transfer (`store/st-pay.js`, `store/st-img.js`, `st-pay-store.js`)
Pemilih berkas `<input type="file" accept="image/*">` (galeri/kamera iPhone), pratinjau, olah ulang di perangkat jadi JPEG ≤ 400 KB (EXIF hilang), kirim base64 ke `proofSubmit`; **server memeriksa ulang**: basis-64 ketat, penanda JPEG awal/akhir (SOI/EOI), SOF (dimensi 200–4096 px), jumlah komponen, ukuran 1,5–450 KB; PNG/HTML/SVG/PDF/polyglot ditolak. Batas laju 8 unggahan/10 menit/pengguna. Badan > 20 KB hanya diizinkan untuk `proofSubmit`.

### D. Verifikasi admin (`store/st-payadm.js`)
"Pesanan Masuk & Verifikasi Pembayaran" dengan saringan (Semua / Menunggu Verifikasi / Perlu Diperiksa). Detail pesanan: alamat (hanya admin), bukti (diambil per permintaan, bukan di daftar), riwayat bukti, form jumlah diterima, Setujui (dialog konfirmasi) / Tolak (alasan 3–200), Diproses / Dikirim (kurir wajib) / Selesai, Batalkan, Buka Kembali (hanya bila ada bukti terlambat), Tandai Selesai Diperiksa, kelola hak akses digital.

### E. Kedaluwarsa & stok (`st-pay-store.js` `closeOrder`/`sweep`, `store-expire.js`, `netlify.toml`)
`[functions."store-expire"] schedule = "*/15 * * * *"`. Setiap pesanan ditutup di transaksinya sendiri (status diperiksa ulang: hanya yang masih terbuka, benar-benar lewat tenggat, **tanpa bukti menunggu**). Stok kembali sekali (`stockRestored`). Sapuan oportunistik (≤ 1×/menit per instance) saat pesanan dibuat/admin membuka daftar → stok terakhir tidak tertahan menunggu penjadwal. Penanda "terakhir berjalan" (`storeMeta/sweep`) ditulis hanya oleh panggilan terjadwal (petunjuk, bukan bukti kriptografis).

### F. Entitlement (`entitlementDocs`, `adminEntGrant/Revoke`, `entitlements`)
Dibuat server di transaksi **yang sama** dengan persetujuan pembayaran; item fisik tidak punya. Dicabut otomatis bila pesanan dibatalkan kemudian. Pembeli melihat daftar haknya (`entitlements`), tanpa berkas/tautan.

### G. Frontend umum
Modul lazy baru `st-pay.js`, `st-payadm.js`, `st-setup.js`; `st-loader.js` V=3; gaya di `st.css` (blok Stage 4 di akhir berkas). Perbaikan iOS: layar pesanan tidak digambar ulang di latar belakang saat pemilih berkas terbuka (menjaga pilihan berkas di Safari/WebView iOS — **belum diuji di perangkat nyata**).

## 4. Yang TIDAK diubah (sesuai batasan)
Ledger MSFX Points & Rewards Store lama (`points.js`, `storeProducts`, `pointWallets`) — **tidak disentuh**; **penukaran Points untuk checkout tidak diaktifkan**. Firestore Rules, Storage Rules, `STORE_UPLOAD` (default mati), `STORE_V2` (tidak dinyalakan), Firebase Auth/Firestore/FCM/chat/rooms/MSFX AI, **Game Center** (tanpa regresi ditemukan; suite Game Center hijau). Tidak ada data demo di kode/seed.

## 5. Perubahan SENGAJA pada perilaku / tes Stage 3
| Perubahan | Tempat | Alasan |
|---|---|---|
| `catalog` tidak lagi mengembalikan `pay`; `config.pay` = `{ ready, deadlineHours }` (tanpa data rekening) | `store.js`, `store-shop-ui`/`store-orders` tes disesuaikan | rekening hanya terlihat di pesanan milik pembeli |
| `shippingIdr` tidak lagi selalu `null` (barang fisik: tarif opsi terpilih); "belum dihitung" diganti pilihan ongkir | `st-store.js`, `st-cart.js` | Stage 4 §4 |
| Status pesanan bertambah (7 status baru); batas 5 pesanan menghitung juga ditolak & menunggu verifikasi | `st-store.js`, `st-pay.js` | mesin status |
| Layar pesanan: catatan "Pembayaran di aplikasi belum tersedia" diganti instruksi transfer & kotak status | `st-orders.js`/`st-pay.js` | Stage 4 §1 |
| Tombol admin batal: `data-act` `ao-cancel` → `pa-cancel` (modul `st-payadm.js`) | UI admin | detail admin dipindah ke modul baru |
| Pembatalan oleh pembeli hanya saat Menunggu Pembayaran / Ditolak (tidak setelah bukti dikirim) | `closeOrder` | cegah pembatalan saat uang mungkin masuk |
| Tes Stage 3 yang menegaskan perilaku lama diubah dan **ditandai** "DIUBAH SENGAJA (Stage 4)" di `store-shop-ui.test.py`/`store-orders.test.js`; pola mutasi usang diperbarui (`store-mutation-s3.py`: O1, O5, O9, O10, S10, S11 diperbarui, S15 dihapus karena teksnya sengaja diganti) | tes | tidak ada asersi dilonggarkan tanpa catatan |

## 6. Mutasi/tes yang ditemukan lemah dan diperbaiki selama Stage 4
Uji mutasi (merusak kode satu per satu) menemukan 6 celah tes yang kemudian **ditutup**: B3 (bukti milik pesanan lain), B16 (digital "Dikirim"), B26 (matriks peran pembeli), U10 (resi terisi tampil sebagai teks), U11 (hitung mundur oleh pewaktu — tes lama sempat lulus karena membaca teks basi), U14 (alasan penolakan terlihat pembeli). Setelah perbaikan: semua mutasi **terdeteksi**.
