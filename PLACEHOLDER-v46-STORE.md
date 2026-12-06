# PLACEHOLDER & BAGIAN BELUM SELESAI — MSFX Store 2.0 Stage 3 (v46)

Daftar jujur: apa yang **nyata** (memakai backend), apa yang masih **placeholder tampilan**, dan apa yang **belum ada** beserta dependensinya. Menggantikan `PLACEHOLDER-v45-STORE.md` (Stage 2 tetap tersimpan sebagai riwayat).

## A. Yang NYATA di Stage 3 (memakai backend, bukan data contoh)
| Bagian | Dasar |
|---|---|
| Katalog bervarian, harga/stok per varian, batas jumlah, fitur, spesifikasi | `store.js` + `st-rules.js`; diisi **hanya** lewat editor admin. Tidak ada produk bawaan. |
| Detail produk (pilih varian, jumlah, tambah ke keranjang) | data dari server; varian habis/harga kosong tidak bisa dipilih/dibeli |
| Keranjang (tambah, ubah jumlah, hapus, kosongkan, subtotal, ringkasan) | disimpan lokal per akun; **harga/stok/varian/arsip dikuotasi server** (`cart`); isian lokal yang rusak disaring |
| Peringatan harga berubah, stok kurang, stok habis, produk diarsipkan, varian dihapus | dari server; checkout nonaktif selama ada masalah |
| Checkout & pesanan | `orderCreate`: harga/total dihitung ulang server dalam transaksi, snapshot item, stok ditahan, idempoten, token + saklar + batas laju |
| Pesanan Saya (daftar, detail, batalkan) | `orders`/`order`/`orderCancel`, hanya milik sendiri (orang lain = 404) |
| Pesanan Masuk (admin: daftar, detail, batalkan + alasan) | `adminOrders`/`adminOrder`/`adminOrderCancel`, peran dicek di server, tercatat di audit |
| Unggah gambar produk (admin) | Firebase Storage lewat jembatan `MSFX_STX.storage`; **hanya aktif** bila `STORE_UPLOAD=1` **dan** Rules usulan dipasang; gagal tertutup |

## B. Yang masih PLACEHOLDER (tampilan)
| Bagian | Placeholder | Cara mengganti |
|---|---|---|
| Gambar banner Beranda | ilustrasi SVG emas-hitam (`BANNER_ART`) — bukan aset resmi | ganti dengan aset resmi |
| Gambar produk tanpa foto | kotak ikon kategori "SEGERA HADIR" | admin mengisi URL `https://…` / `/store/img/…` atau mengunggah (butuh Storage) |
| Ikon kategori | ikon garis sederhana; ubin hanya pintasan filter (tidak berarti ada produk) | ganti ikon bila ada aset |

## C. BELUM ADA (bukan placeholder: memang belum dibangun) + dependensinya
| Fitur | Status di UI | Dependensi / tahap |
|---|---|---|
| **Pembayaran** | **tidak ada tombol bayar**. Layar pesanan menulis jujur: "Pembayaran di aplikasi belum tersedia" | Stage 4. Hanya **manual + verifikasi admin** (keputusan Stage 2): tidak ada Virtual Account / "terverifikasi otomatis". Butuh **data rekening resmi dari pemilik** — tidak diisi fiktif |
| Bukti transfer, persetujuan/penolakan pembayaran oleh admin | tidak ada | Stage 4 |
| Status pesanan lanjutan (dibayar, diproses, dikirim, selesai) | hanya "Menunggu Pembayaran" & "Dibatalkan" | Stage 4–5 |
| **Akses / unduh produk digital** (EA, indikator, terminal), lisensi | tidak ada; tidak ada tombol unduh/akses | menunggu pembayaran disetujui (Stage 4+) **dan** keputusan hosting file digital berizin dari pemilik. **Jangan simpan file digital di Storage `storeImages/`** (terbaca semua member) |
| **Ongkos kirim**, kurir, tracking/resi | UI menulis "belum dihitung"; tidak ada tracking palsu; `shippingIdr` selalu `null` | butuh konfigurasi tarif/kurir dari pemilik |
| Kedaluwarsa otomatis pesanan tak dibayar (melepas stok) | **tidak ada**; stok ditahan sampai dibatalkan pembeli/admin; batas 5 pesanan menunggu per pengguna | job terjadwal / aturan bisnis dari pemilik (mis. batas waktu bayar) |
| Diskon, kupon, pajak | tidak ada (backend menolak field itu) | keputusan bisnis |
| Penggunaan MSFX Points untuk membayar | tidak ada; ledger poin lama **tidak disentuh** | Stage 6 bila disetujui |
| Verifikasi IB / akun broker | tidak ada | sumber verifikasi belum ditentukan pemilik |
| Halaman khusus Academy (kelas/jadwal), Membership (benefit), Bundling | tidak ada; hanya kategori & kolom fitur/spesifikasi generik | isi harus **dikonfirmasi pemilik**; tidak ada kelas/jadwal/benefit/harga bawaan |
| Rating, ulasan, jumlah terjual | **tidak ditampilkan** | keputusan: tidak ada klaim palsu |
| Notifikasi push untuk pesanan | tidak ada | Stage 4+ |
| Hapus produk / hapus pesanan | tidak ada (arsip & batal saja) | disengaja |
| Pembersihan gambar yatim di Storage (gambar yang dilepas dari produk tersimpan) | tidak otomatis | tugas pemeliharaan/Stage berikutnya |
| Filter/cari/ekspor pesanan di admin, paging >100 | tidak ada (daftar 100 terbaru) | Stage 5 |
| Pembelian multi-produk dengan campuran fisik+digital dipisah | satu pesanan (alamat wajib bila ada barang fisik) | keputusan alur pemenuhan |

## D. Hal yang belum terverifikasi (lingkungan nyata)
- **Firebase Storage**: status aktif/Blaze/Rules produksi **tidak diketahui**; jalur unggah & `getDownloadURL` **belum diuji di Storage sungguhan**; tes Storage Rules = statis saja (emulator: skrip ada, **belum dijalankan**).
- **Firestore sungguhan & Netlify sungguhan**: seluruh tes memakai Firestore/identitas **tiruan**; konkurensi transaksi stok belum diuji pada Firestore asli.
- **Perangkat nyata**: belum diuji di iPhone Safari / WebView iOS / APK / Android WebView; hanya Chromium (viewport 360–768 px & desktop 1280) di lingkungan pengembangan.
- Perkiraan biaya baca/tulis Spark berasal dari membaca kode, bukan pengukuran.

## E. Catatan tampilan
- Tombol MSFX AI melayang (fitur lama) tetap muncul di tab Store; ruang bawah halaman Store dinaikkan dari 104 → **168 px** agar konten terakhir tidak tertutup tombol itu.
- Tab Store **tetap terlihat untuk semua member** (keputusan Stage 2 dipertahankan); bila `STORE_V2` mati member melihat "Store belum dibuka".
- Warna Store tetap mode gelap hitam-emas.

## F. Data contoh
Seluruh produk bernama "UJI …" hanya ada **di memori proses tes** dan di tangkapan layar tes; **tidak ada** dalam kode produksi, seed, atau database. Tangkapan layar memakai fixture uji (nama/harga uji, bukan penawaran resmi) — jangan dianggap katalog/transaksi resmi.
