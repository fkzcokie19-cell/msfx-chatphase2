# PLACEHOLDER & BAGIAN BELUM SELESAI — MSFX Store 2.0 Stage 2 (v45)

Daftar jujur: apa yang di Stage 2 masih **placeholder**, apa yang **belum ada sama sekali** (dengan dependensinya), dan apa yang **sudah nyata** (memakai backend sungguhan).

## A. Yang NYATA (memakai backend, bukan data contoh)
| Bagian | Dasar |
|---|---|
| Katalog Beranda & Marketplace | `store.js` action `catalog`/`item` → Firestore `storeCatalog`. Tidak ada produk bawaan: **katalog kosong sampai admin mengisi**. |
| Editor katalog admin (buat, ubah, terbit, jadikan draf, arsip, pulihkan) | `adminList`/`adminSave`/`adminStatus`; otorisasi admin dicek di **server** (peran dibaca segar dari `profiles/{uid}.role`), bukan hanya menyembunyikan tombol. Member yang memanggil langsung → 403 `admin_only` (dibuktikan tes). |
| Saklar Store (`STORE_V2`) | dicek di server untuk setiap permintaan member. |
| Tab Rewards: saldo & hadiah poin | membaca `pointWallets/{uid}` (milik sendiri) dan `storeProducts` yang sudah ada. Baca saja. |
| Notifikasi (lonceng) | memakai notifikasi aplikasi yang sudah ada (bukan data baru). |

## B. Yang masih PLACEHOLDER (tampilan), mudah diganti
| Bagian | Placeholder saat ini | Cara mengganti |
|---|---|---|
| **Gambar banner Beranda** | Ilustrasi SVG bergaya emas-hitam (`BANNER_ART` di `store/st-util.js`) — bukan foto/aset resmi. Teks banner "MSFX STORE" + tagline + tombol "Explore Sekarang" nyata. | Ganti konstanta `BANNER_ART` dengan `<img>` aset resmi (mis. `/store/img/banner.webp`) |
| **Gambar produk** | Kotak "SEGERA HADIR" bila produk belum punya gambar atau gambar gagal dimuat | Admin mengisi URL `https://…` atau `/store/img/nama.jpg` di editor. **Belum ada unggah gambar** (butuh Storage/hosting aset — dependensi Stage 3+) |
| **Ikon kategori** (5 ubin di Beranda) | Ikon garis sederhana; label mengikuti referensi (Terminal, EA & Indicator, Academy, Merchandise, Rewards). Ubin hanya pintasan filter — **tidak berarti produk kategori itu ada** | Ganti ikon di `ic()` (`st-util.js`) bila ada aset |
| **Tagline banner** "Terminal · EA & Indicator · Academy · Merchandise · Rewards" | Teks kategori dari referensi; **bukan klaim fitur/harga/jadwal** | Ubah di `store/st.js` |
| **Kategori Membership & Bundling** | Tersedia di editor sebagai kategori; **tidak ada produk, benefit, atau harga bawaan** | Admin mengisi bila sudah dikonfirmasi pemilik |

## C. Yang BELUM ADA (bukan placeholder: memang belum dibangun) + dependensinya
| Fitur | Status di UI | Dependensi / tahap |
|---|---|---|
| Keranjang | tombol "Tambah ke Keranjang" **nonaktif**; ditekan → toast "Keranjang belum tersedia pada tahap ini." | Stage 3 (model pesanan + backend) |
| Beli Sekarang / checkout | tombol nonaktif; catatan "Pembelian belum dibuka." | Stage 3–4 |
| Pembayaran manual + verifikasi admin | tidak ada | Stage 4. **Hanya manual** (keputusan #3): tidak ada Virtual Account / "terverifikasi otomatis". Butuh **data rekening dari pemilik** (tidak diisi fiktif) |
| Pesanan, riwayat pesanan, status, tracking | tidak ada (tidak ada tracking palsu) | Stage 4–5; ongkir butuh konfigurasi dari pemilik |
| Akses/unduh file digital (EA/Indicator) | tidak ada | butuh keputusan hosting file digital (pemilik) |
| Penukaran poin baru | "Tukar Poin" & "Riwayat Poin" membuka **tab Store lama** (`points.js`) | dibangun ulang di Stage 6 bila disetujui |
| Rating, ulasan, jumlah terjual | **tidak ditampilkan** | keputusan #6: tidak ada rating/review palsu |
| Video produk, tabel perbandingan paket | tidak ada | tidak ada konten terkonfirmasi |
| Terminal (fitur/harga), paket Academy (kelas/jadwal), benefit Membership | **tidak ada** | keputusan #7: menunggu konfirmasi pemilik |
| Halaman Academy, Membership, Bundling khusus | tidak ada (hanya filter kategori di Marketplace) | Stage berikutnya, setelah isi dikonfirmasi |
| IB / verifikasi akun broker | tidak ada | sumber verifikasi IB belum ditentukan pemilik |
| Unggah gambar produk | tidak ada (hanya URL) | butuh Storage/hosting aset |
| Hapus produk | tidak ada — hanya **arsip** (data tidak dihapus) | disengaja (keputusan #10) |
| Stok berkurang otomatis | tidak ada — stok hanya informasi + lencana "Habis" | butuh pesanan (Stage 3+) |
| Notifikasi push khusus Store | tidak ada | Stage 4+ |

## D. Catatan tampilan
- Tombol MSFX AI melayang yang sudah ada di aplikasi tetap muncul di tab Store seperti di tab lain; halaman Store diberi ruang bawah 104 px agar konten tidak tertutup nav/tombol itu.
- Tab Store **terlihat untuk semua member**; bila `STORE_V2` mati, member melihat "Store belum dibuka" (admin melihat mode pratinjau). Menyembunyikan tab sepenuhnya akan butuh pemeriksaan tambahan saat login (satu panggilan ekstra per sesi) — tidak ditambahkan untuk menghemat kuota Spark; bisa dilakukan bila kamu mau.
- Warna Store selalu mode gelap hitam-emas mengikuti referensi, terlepas dari tema aplikasi.

## E. Data contoh
Seluruh produk bernama "UJI Produk …" hanya ada **di memori proses tes** dan di tangkapan layar tes; **tidak ada** dalam kode produksi, seed, atau database. Tangkapan layar dengan produk memakai fixture uji (harga/nama uji, bukan penawaran resmi).
