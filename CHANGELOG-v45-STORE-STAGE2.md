# CHANGELOG v45 — MSFX Store 2.0, STAGE 2 (visual Beranda + Marketplace, modul `store/`, backend minimal, editor katalog admin)

Baseline: **v44.1** (hasil audit Stage 1). ZIP baseline tidak ditimpa. **Belum di-deploy. Firestore Rules produksi tidak diubah.**
Cakupan sesuai persetujuan: **hanya Stage 2**. Stage 3 (keranjang/pesanan) **belum dimulai** dan menunggu pemeriksaan kamu.

## 1. Ringkasan
- Tab **Store** ditambahkan sebagai tombol ke-5 di navigasi bawah (urutan: Chats · Stories · Members · **Store** · Profile). Navigasi lama dan semua fitur lama tidak dihapus/diubah perilakunya.
- **Beranda Store** & **Marketplace** dibangun mengikuti gambar referensi (tema hitam-emas, header, pencarian, banner "MSFX STORE", 5 ubin kategori, baris "Produk Unggulan/Terbaru", kartu produk, tab Marketplace/Rewards Store, filter, urutan, halaman detail).
- **Backend baru** `netlify/functions/store.js` (katalog baca untuk member + editor katalog admin) dengan otorisasi admin **di server**.
- **Editor katalog admin minimal** benar-benar memakai backend: buat, ubah, terbitkan, jadikan draf, arsipkan, pulihkan — dengan deteksi bentrok versi, kunci idempotensi, dan jejak audit.
- **Tab Rewards** (baca saja): saldo MSFX Points + hadiah poin aktif; penukaran tetap lewat tab Store lama.
- Katalog **kosong** sampai admin mengisinya. **Tidak ada produk, harga, fitur, rating, atau ulasan bawaan.**

## 2. Keputusan kamu (10 butir) → bagaimana diterapkan
| # | Keputusan | Penerapan |
|---|---|---|
| 1 | Navigasi lama dipertahankan, Store ditambah | Tab ke-5; tes memastikan keempat tab lama tetap berfungsi |
| 2 | Referensi gambar = acuan visual utama | Lihat bagian 6 (perbandingan jujur) |
| 3 | Pembayaran manual + verifikasi admin | Tidak ada pembayaran sama sekali di Stage 2; tidak ada Virtual Account / klaim terverifikasi otomatis |
| 4 | Placeholder jelas, tidak mengarang produk | "SEGERA HADIR", banner SVG placeholder; katalog kosong; lihat `PLACEHOLDER-v45-STORE.md` |
| 5 | Editor katalog minimal + otorisasi admin di backend | `adminList/adminSave/adminStatus`, peran dibaca segar dari Firestore; member → 403 |
| 6 | Tanpa rating/review palsu | Tidak ada rating/ulasan/jumlah terjual di UI maupun skema |
| 7 | Tanpa harga/Terminal/Academy/membership yang belum dikonfirmasi | Harga hanya dari admin (`null` = "Harga segera diumumkan"); tidak ada paket/benefit bawaan |
| 8 | Hosting file/rekening/ongkir/IB: konfigurasi saja, tanpa data fiktif | Tidak ditambahkan apa pun (belum ada konfigurasi untuk itu di Stage 2) |
| 9 | Firebase Auth/Firestore/Storage/FCM/Netlify/Game Center/Points tetap | Tidak ada perubahan; auth memakai ID token Firebase yang sama |
| 10 | Tanpa deploy, tanpa ubah Rules produksi, tanpa hapus data | Rules identik baseline; arsip (bukan hapus); tidak ada deploy |

## 3. Backend (`netlify/functions/store.js` + `netlify/lib/st-core.js`, `st-rules.js`, `st-store.js`)
- Action: `config`, `catalog`, `item`, `rewards`, `adminList`, `adminSave`, `adminStatus` (detail di `DATA-SCHEMA-v45-STORE.md`).
- Identitas: ID token Firebase diverifikasi ke Google (konvensi sama dengan `game.js`/`points.js`); akun anonim/belum terverifikasi emailnya ditolak; peran dari `profiles/{uid}.role`.
- Saklar **`STORE_V2`** (default **mati**): bila mati, member mendapat 503 `disabled`; FOUNDER/ADMIN tetap bisa masuk (pratinjau) untuk mengisi katalog.
- Validasi ketat (daftar putih field, bilangan bulat untuk harga/stok, URL gambar hanya `https://` atau `/store/img/…`, kontrol/bidi dibuang, batas panjang, batas 300 produk).
- Tulis atomik: produk + `storeMeta/catalog` (nomor revisi) + `adminAudit` dalam **satu transaksi**. Idempotensi: ID produk turunan dari (uid, kunci) → kirim ulang tidak membuat produk ganda; ubah wajib `expectV` → 409 `conflict` bila sudah diubah orang lain.
- Hemat kuota Spark: klien mengirim `rev` → `notModified`; server membaca produk ulang hanya bila revisi berubah; cache 15 dtk untuk revisi.
- Batas waktu server 8,5 dtk (< batas Netlify) → JSON `504 timeout`, bukan HTML 502. Penahan laju per IP dan per pengguna. Log hanya untuk galat (uid di-hash).
- **Tidak ada** aksi tulis untuk uang, stok pesanan, poin, atau pembayaran. `pointWallets`, `pointLedger`, `redemptions`, `storeProducts` hanya dibaca (dua yang pertama bahkan tidak disentuh).

## 4. Frontend (`store/` — modul malas, tidak membebani pemuatan aplikasi)
- `st-loader.js` (kecil, `defer`) memuat `st.css` + `st.js` hanya saat tab Store pertama kali dibuka. Prefix kelas `sx-`; jembatan terbatas `window.MSFX_STX` (uid, peran, token ID Firebase, profil, notifikasi/lonceng, kembali, buka tab poin lama `CMP`).
- `st.js`: Beranda, Marketplace (pencarian, chip kategori hanya untuk kategori yang punya produk, 5 urutan, "Muat lebih banyak"), Detail, Rewards, status memuat/kosong/galat/ditutup/basi.
- `st-admin.js`: daftar admin (filter status), formulir, konfirmasi terbit/draf/arsip, penanganan bentrok & galat per-field dari server, kunci idempotensi dipakai ulang hanya bila isi formulir tidak berubah.
- Keamanan tampilan: semua teks dari server di-escape sebelum masuk ke HTML (diuji dengan string XSS); URL gambar dibatasi di server dan klien; gambar rusak diganti placeholder.
- Keranjang/Beli: tombol **nonaktif** + penjelasan jujur "belum tersedia pada tahap ini".
- Kompatibilitas: tombol Back perangkat/gestur iOS ditangani lewat `navPop` yang sudah ada (satu entri riwayat); area aman (safe-area) & nav bawah tidak menutupi konten; tidak ada overflow horizontal (diuji 360/390/430/768/1280 px di Chromium).

## 5. Perubahan pada file lama (minimal)
- `index.html`: CSS `#t-store`, `<section id="t-store">`, tombol nav ke-5, hook `go()`, `<script src="store/st-loader.js" defer>`, jembatan `window.MSFX_STX`, `CMP.open` menerima tab `store|pts|rwd`, hook logout, lapisan Store di `navPop`.
- `netlify.toml`: blok header `/store/*` → `Cache-Control: no-cache` (ditambah di akhir berkas; bagian sebelumnya tidak berubah).
- `deploy-check.html`: fungsi `store` + probe berkas `store/*` + probe konfigurasi.
- `version.json`: `v45` / `MSFX-v45-STORE2-STAGE2`.
- Daftar lengkap: `CHANGED-FILES-v45.md`.

## 6. Perbandingan jujur dengan gambar referensi
**Tidak identik.** Layout, urutan, komposisi, dan palet mengikuti referensi; selisihnya (sebagian besar karena keputusan kamu, sebagian karena aset belum ada):
| Aspek | Referensi (menurut audit Stage 1) | v45 Stage 2 | Alasan selisih |
|---|---|---|---|
| Header Beranda | logo, keranjang & lonceng dengan lencana, avatar | logo, keranjang, lonceng (lencana = jumlah notifikasi aplikasi yang sudah ada), avatar | keranjang **nonaktif** (belum ada keranjang); tidak ada lencana angka keranjang |
| Pencarian | ada | ada; di Beranda membuka Marketplace, di Marketplace memfilter sungguhan | — |
| Banner "MSFX STORE" | banner bergambar | teks + tombol "Explore Sekarang" nyata; **gambar = ilustrasi SVG placeholder** | aset resmi belum ada |
| Pintasan kategori | 5 ubin | 5 ubin (Terminal, EA & Indicator, Academy, Merchandise, Rewards) | ubin = pintasan filter, bukan tanda produknya ada |
| Produk Unggulan | baris kartu | baris "Produk Unggulan" (dari penanda *featured* admin), jatuh ke "Produk Terbaru" bila tak ada unggulan | tidak ada produk bawaan |
| Navigasi bawah | Beranda, Room, Kompetisi, Store, MSFX AI | **navigasi lama** Chats, Stories, Members, **Store**, Profile | keputusan #1 (MSFX AI tetap tombol melayang; Kompetisi tetap kartu di beranda) |
| Marketplace | tab Marketplace/Rewards Store; chip Semua, Terminal, EA & Indicator, Academy; grid 2 kolom | sama; chip hanya muncul untuk kategori yang punya produk terbit; ditambah urutan & "Muat lebih banyak" | menghindari filter kosong |
| Kartu produk | lencana (TERLARIS, ULTIMATE), harga, **rating bintang**, tombol keranjang | lencana = teks isian admin, harga (atau "Harga segera diumumkan"), "HABIS" bila stok 0, tombol keranjang **nonaktif**; **tanpa rating/ulasan/terlaris otomatis** | keputusan #6/#7; belum ada data penjualan |
| Gambar produk | foto produk | placeholder "SEGERA HADIR" sampai admin mengisi URL gambar | keputusan #4 |
| Detail produk | galeri video + 5 thumbnail, lisensi, rating/ulasan, 5 butir fitur, 4 ubin, Tambah ke Keranjang, Beli Sekarang | detail dasar: gambar, nama, lencana, harga, ringkasan, deskripsi dari admin, tombol Keranjang/Beli **nonaktif** + catatan "Pembelian belum dibuka" | video/klaim fitur/lisensi hanya dari data yang kamu setujui → Stage 3 |
| Perbandingan Terminal, EA & Indicator bundle, Merchandise (varian), Academy, Keranjang, Checkout, dst. | ada di referensi | **belum dibangun** | Stage 3+ (lihat `PLACEHOLDER-v45-STORE.md`) |
| Membership, Bundling, Admin Store | **tidak ada** di gambar | Admin Store (editor katalog) **ada**; Membership/Bundling hanya sebagai kategori kosong | diminta di spesifikasi |
| Tambahan di luar referensi | — | status memuat/kosong/galat/ditutup/basi, pratinjau admin, penanda "Mode admin" | kejujuran status & kebutuhan fungsi |

Perbandingan ini dibuat dari catatan audit Stage 1 dan tangkapan layar Stage 2 (`tests/store/shots/`); gambar referensi asli tidak ada di folder kerja saat ini, jadi **kecocokan piksel tidak diukur**. Silakan bandingkan berdampingan sendiri.

## 7. Yang SENGAJA tidak dilakukan
Tidak deploy; tidak mengubah Firestore Rules; tidak menghapus data; tidak mengubah konfigurasi Firebase/autentikasi; tidak ada pembayaran/pesanan/tracking; tidak ada data fiktif (produk, rekening, ongkir, IB, file digital); tidak menyentuh Game Center/MSFX Points/fitur lama selain titik integrasi di atas.

## 8. Keputusan yang butuh konfirmasi kamu sebelum Stage 3
1. **Visibilitas tab saat `STORE_V2` mati**: sekarang terlihat dan menampilkan "Store belum dibuka". Mau disembunyikan total? (butuh 1 panggilan cek per sesi login → sedikit tambahan kuota)
2. **Gambar produk**: sementara URL `https://` / `/store/img/…`. Mau unggah gambar lewat Firebase Storage (butuh Rules Storage — usulan terpisah) atau tetap URL?
3. **Aset banner resmi** dan ikon kategori final.
4. **Hosting file digital, rekening pembayaran, ongkir, sumber verifikasi IB**: data/konfigurasi dari kamu dibutuhkan sebelum Stage 3–5.
5. Apakah **Rewards Store lama** (penukaran poin) dibangun ulang di Stage 6, atau dibiarkan seperti sekarang.
