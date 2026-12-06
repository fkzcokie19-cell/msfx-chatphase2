# PLACEHOLDER & BAGIAN BELUM SELESAI — MSFX Store 2.0 Stage 4 (v47)

Daftar jujur: apa yang **nyata** (memakai backend), apa yang masih **placeholder tampilan**, dan apa yang **belum ada** beserta dependensinya. Menggantikan `PLACEHOLDER-v46-STORE.md` (tetap tersimpan sebagai riwayat).

## A. NYATA di Stage 4 (memakai backend, bukan data contoh)
| Bagian | Dasar |
|---|---|
| Rekening BCA (nomor, nama, cabang, catatan, batas jam) | `storeMeta/payment`, **hanya diisi FOUNDER lewat panel**; **tidak ada nilai bawaan** di kode/data |
| Instruksi transfer, total, hitung mundur batas bayar | dari pesanan (snapshot rekening, `dueAt` waktu server) |
| Unggah bukti transfer → Menunggu Verifikasi | `proofSubmit`; gambar diperiksa server; disimpan di Firestore |
| Persetujuan / penolakan admin (jumlah diterima, alasan) | `adminPayApprove` / `adminPayReject`; tercatat di audit & riwayat |
| Mesin status pesanan + peran | `st-pay.js` (aturan murni) dipakai backend di dalam transaksi |
| Kedaluwarsa + pengembalian stok, pembayaran terlambat, buka kembali | `store-expire` terjadwal + sapuan oportunistik; `closeOrder` |
| Ongkos kirim (opsi & tarif dari admin) | `storeMeta/shipping`; total dihitung ulang server; snapshot di pesanan |
| Status Dikirim + kurir + resi (resi hanya bila diisi admin) | `adminOrderAdvance` |
| Entitlement (hak akses) produk non-fisik | dibuat server saat pembayaran disetujui; admin Aktif/Cabut |

## B. Masih PLACEHOLDER (tampilan)
| Bagian | Placeholder | Cara mengganti |
|---|---|---|
| Banner Beranda Store | ilustrasi SVG emas-hitam (`BANNER_ART`) — bukan aset resmi | ganti dengan aset resmi |
| Gambar produk tanpa foto | kotak ikon kategori | admin mengisi URL `https://…` / `/store/img/…` (unggah Storage belum aktif) |

## C. BELUM ADA / BELUM SELESAI + dependensinya
| Fitur | Status | Dependensi |
|---|---|---|
| **Pengiriman berkas / akses produk digital** (EA, indikator, terminal), lisensi | **belum**. Entitlement ada, tetapi `access.available = false` ("hosting berkas belum dikonfigurasi"); tidak ada tombol unduh. Layar menulis jujur | keputusan pemilik soal **hosting berkas berizin** (bukan `storeImages/` yang terbaca semua member), mekanisme token unduh, dan penegakan di server |
| **Akses kelas Academy / membership** | belum; hanya catatan hak "Menunggu pemenuhan admin"/Aktif | konfirmasi kelas, jadwal, benefit oleh pemilik; sistem akses terpisah |
| **Penukaran MSFX Points untuk checkout** | **tidak aktif** (sesuai batasan). Ledger Points & Rewards lama tidak disentuh | scope terpisah, perlu disetujui dan diuji sendiri |
| **Unggah Firebase Storage** | tidak aktif (`STORE_UPLOAD` mati) | Storage Rules harus lulus uji **emulator** (`storage-rules-v46-USULAN.txt` + `STORAGE-RULES-v46-PENGUJIAN.md`) |
| **Integrasi kurir / tracking otomatis / tarif kurir real-time** | tidak ada (tarif datar isian admin; resi isian admin; tanpa tautan lacak) | akun & kontrak kurir dari pemilik |
| **Konfirmasi "pesanan diterima" oleh pembeli** | belum; admin yang menandai Selesai | keputusan alur |
| **Refund di aplikasi** | belum; pembatalan setelah bayar hanya menandai pemeriksaan | proses keuangan pemilik |
| **Verifikasi pembayaran otomatis** (VA/QRIS/gateway/mutasi bank) | **sengaja tidak ada** — pembayaran manual diverifikasi admin | keputusan pemilik bila ingin otomatis |
| **Notifikasi push untuk pesanan** (bukti diterima, disetujui, ditolak, kedaluwarsa) | belum | integrasi dengan FCM yang ada |
| **Buka kembali otomatis** pesanan kedaluwarsa bila bukti terlambat | belum; admin yang memutuskan (stok bisa sudah habis) | kebijakan bisnis |
| Diskon, kupon, pajak, IB/verifikasi broker, rating/ulasan | tidak ada | keputusan bisnis |
| Filter/cari/ekspor pesanan lanjutan, paging > 100 | belum | tahap berikutnya |
| Hapus produk/pesanan | tidak ada (arsip & batal saja) | disengaja |
| Pembersihan gambar yatim di Storage | tidak otomatis | pemeliharaan |

## D. Belum terverifikasi di lingkungan nyata
- **Netlify scheduled function** `store-expire`: belum pernah berjalan di Netlify sungguhan.
- **Firestore sungguhan** (transaksi, konkurensi, indeks otomatis field tunggal), **Security Rules** (statis saja; emulator belum dijalankan), **Firebase Storage**: tidak diuji.
- **Perangkat nyata**: iPhone Safari, WebView iOS/APK, Android WebView — **belum**. Khususnya: hasil kompres gambar (`canvas.toBlob`) harus berakhir `FFD9` agar lolos server; pemilih berkas iOS.
- Bank sungguhan: tidak ada integrasi; tidak ada cara aplikasi mengecek mutasi.

## E. Data contoh
Semua produk/rekening/nama "UJI …" hanya ada **di memori proses tes** dan tangkapan layar tes; **tidak ada** di kode produksi, seed, atau database. Nomor rekening pada tangkapan layar adalah **fixture uji** — bukan rekening MSFX.
