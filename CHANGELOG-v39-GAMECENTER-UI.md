# v39 — MSFX GAME CENTER (Tahap 2: UI saja)
Basis: v38 GABUNGAN. Hanya TAMPILAN + interaksi dasar. Tidak ada XP produksi, hadiah, saldo/MSFX Points, leaderboard produksi, backend baru, atau perubahan rules/auth/push. Tidak ada deployment.

## File baru
- `game/gc.js` (modul UI, dimuat lazy) · `game/gc.css` (namespace `#gcp`/`.gc-*`) · `game/gc-loader.js` (pemuat ringan)
- `tests/gc-ui.test.py` (22 pemeriksaan integrasi pada index.html asli dengan Firebase TIRUAN) · `tests/gc/harness.html` · `tests/gc/shots/*`
## File lama yang diubah (aditif)
- `index.html` (11 baris): tag script loader; kartu `#gccard` di beranda; baris `#pr_gc` di Profil + handler; 1 baris di `navPop` (Back menutup Game Center, pola sama dengan EVT); jembatan `window.MSFX_GCX` (role/back/push); `MSFX_GC.reset()` di handler logout.
- `netlify.toml`: header `no-cache` untuk `/game/*`.
## Tidak berubah (diverifikasi dengan cmp/diff terhadap v38)
`firestore.rules`, `firebase-messaging-sw.js`, seluruh `netlify/functions/*` dan `netlify/lib/*`.

## Perilaku
- Tombol "Main Sekarang"/"Mulai" membuka modal "Coming Soon" (bukan tombol palsu). "Lihat Semua" dan ikon pengaturan: modal "belum tersedia". Ikon suara: toggle tersimpan (belum ada audio). Ikon kembali: menutup.
- Sidebar: Beranda/Chat Umum/Private Chat/Room Komunitas/Notifikasi/Profil/Pengaturan memakai navigasi aplikasi yang sudah ada (klik elemen DOM yang sama); Game Center = halaman ini.
- Nama & foto pemain: dari akun yang login. Badge Member/VIP dari role. Badge notifikasi: dari `#bn` (disembunyikan bila 0).
- DATA DEMO (diberi chip "DEMO"): level, XP, statistik, misi, achievement, leaderboard, riwayat. `?gcdemo=0` menampilkan empty state.

## Aset yang perlu diganti (pengganti SVG buatan sendiri; aset ilustrasi referensi tidak tersedia di source)
Banner (arcade, koin, controller), 4 ilustrasi kartu game (karakter penambang, candlestick, target+tangan, banteng/beruang), 3 medali achievement, avatar, logo "M". Semua ada di `game/gc.js` (SPRITE/bannerArt/AV); ganti dengan gambar `webp/svg` final dari desainer bila ada.
## Keterbatasan
Tidak diuji di WebKit/iOS Safari/Android WebView nyata (hanya Chromium). Ilustrasi vektor tidak 1:1 dengan lukisan 3D pada referensi. Font memakai tumpukan sistem (Inter bila terpasang).
