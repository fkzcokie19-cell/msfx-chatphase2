# CHANGELOG v48 — MSFX Private Chat Community: Chat UX Redesign V1

Dasar: v47.1 (ZIP `MSFX-v47.1-STORE2-STAGING-VALIDATION.zip`, md5 `238eb86b55cf1662367955ddfab0bcd6`). Cadangan sebelum perubahan: `CHECKPOINT-v47.1-sebelum-chat-ux.zip` (cara pulih: lihat `DEPLOY-v48-CHAT-UX-STAGING.md`).

**Status: SIAP STAGING, BELUM DEPLOY.** Tidak ada deploy ke Netlify/produksi, tidak ada perubahan Firebase Rules produksi (`firestore.rules` identik dengan v44, md5 `473872ae39312e186c0411aa811cb7ab`), tidak ada flag fitur yang dinyalakan, tidak ada perubahan sistem autentikasi/konfigurasi Firebase/data.

## Prinsip
- Satu sistem chat yang sudah ada diperbaiki di tempat (tidak ada sistem chat kedua, tidak ada restrukturisasi Firebase besar).
- Semua perubahan skema bersifat **opsional & kompatibel mundur** (field baru `mentions`, `mnames`; field lama `pinned` dipakai ulang). Tanpa migrasi, tanpa penghapusan data.
- Fitur yang butuh perubahan backend/Rules **tidak dipaksakan**: klien turun ke perilaku lama secara otomatis bila Rules lama menolak (lihat "Ketergantungan Rules").
- Tidak ada tombol/fitur simulasi: yang tidak berfungsi di room (video, dokumen, stiker) tidak ditampilkan.

## Fitur & perubahan (per bagian spesifikasi)

### B · Tampilan Liquid Glass (hanya area chat)
- Token tampilan baru `--cx-*` hanya pada `#chat` dan `.dmc` (chat pribadi); halaman lain (MSFX AI, Store, Poin, Hadiah, Game Center, Members, Profile) tidak disentuh. Tema gelap & terang.
- Header ringkas (tinggi ≤ 66px): tombol kembali, nama room, "n online · m member", tombol suara/cari/notifikasi (target ≥ 40px). Chip LIVE/ACTIVE disembunyikan.
- Bubble lebih lega, animasi ringan (hormati `prefers-reduced-motion`), `backdrop-filter` hanya pada elemen fixed dengan cadangan warna solid.
- Pada desktop kolom pesan dibatasi 720px agar tidak tertutup tombol melayang MSFX AI.

### C · Banner pesan tersemat
- Tepat di bawah header room: label "Pesan disematkan", pengirim, cuplikan (atau "📷 Foto"/"🎤 Voice note"). Lebih dari satu sematan → penanda `1/3`; ketuk banner melompat ke pesan lalu berganti ke sematan berikutnya.
- Lompat ke pesan: bila belum termuat, pesan lama dimuat (maks 200 dokumen) lalu pesan di-scroll ke tengah dan disorot. Pesan sudah dihapus/tak tersedia → pemberitahuan "Pesan sudah tidak tersedia." (tanpa error).
- Tombol sematkan/lepas (bubble + banner) hanya tampil untuk FOUNDER/ADMIN. **Penegakan di server hanya berlaku setelah Rules usulan dipasang** (lihat bawah). Multi-sematan memakai struktur lama (boolean `pinned` per pesan; banner membaca maks 10 sematan terbaru). Akses room tidak berubah.

### D · Format pesan
- Avatar + nama + badge peran (+ centang verified) konsisten; pengelompokan pesan beruntun (pengirim sama, < 5 menit, hari sama).
- Jam di kanan-bawah SETIAP bubble (teks, foto, voice note, balasan, mention). Pemisah tanggal: "Hari ini", "Kemarin", tanggal lengkap. Teks panjang/tanpa spasi membungkus di dalam bubble. Indikator terkirim/dibaca chat pribadi dipertahankan (tidak ada status palsu).
- Pada layar sentuh, **ketuk bubble** untuk memunculkan aksi (balas/reaksi/edit/hapus/sematkan); pada desktop aksi muncul saat hover. (Perubahan perilaku yang disengaja.)

### E · Composer
- Room: lampiran KIRI · input TENGAH (multi-baris, maks 120px) · voice (saat kosong) atau kirim (saat ada teks/foto) KANAN. Target sentuh ≥ 44px. Safe-area ditangani oleh padding root yang sudah ada (tidak diubah).
- Menu lampiran hanya berisi yang berfungsi: **Foto / Galeri**, **Kamera** (hanya layar sentuh), **Format profit** (hanya room Pamer Profit). Tidak ada item Video/Dokumen di room (lihat batasan).
- Chat pribadi: lampiran KIRI · input TENGAH · emoji · voice/kirim KANAN; urutan DOM disamakan dengan urutan visual (tab/pembaca layar).
- Tombol melayang MSFX AI (desktop) tidak lagi menutupi tombol "Batal" pratinjau foto (margin kanan 88px pada pratinjau).

### F · Voice note
- Mekanisme rekam/kirim, codec (AAC/mp4 dahulu, lalu webm/ogg), batas 45 dtk, ukuran & field dokumen **tidak diubah**.
- UI baru: bilah rekam (titik rekam, timer `0:07 / 0:45`, gelombang langsung, batal, selesai) → **pratinjau** (putar/jeda, gelombang, durasi, hapus, kirim) → kirim. Mikrofon dilepas pada kirim/batal/hapus.
- Gelombang langsung memakai `AnalyserNode` **dimatikan di iOS** (belum teruji di iPhone); di sana hanya penanda rekam + timer.
- Perbaikan: tombol "Coba lagi" pada voice note yang gagal terkirim sebelumnya menjalankan pengiriman teks (tombol mati); kini memanggil ulang kirim voice note.

### G · @Mention
- Ketik `@` → dropdown (foto, nama, peran, `@username`), pencarian sebagian (awal nama, kata kedua, username), maks 6 item, panah/Enter/Esc di desktop, ketuk di ponsel. Diri sendiri & akun nonaktif tidak ditawarkan. Anggota di luar 30 pertama dicari lewat kueri awalan dibatasi 8 hasil (tanpa mengunduh daftar member; `members_private`/email tidak dibaca).
- Simpan: `mentions: [UID…]` (maks 5, unik, bukan diri sendiri) + `mnames: [nama…]` (paralel). UID divalidasi sebelum kirim (profil aktif). Nama kembar dibedakan lewat UID/username; nama diketik tanpa memilih hanya dikenali bila **unik**.
- Tampil: `@Nama` bergaya, ketuk/Enter → profil; nama berubah → tooltip nama sekarang; akun nonaktif → `.at.gone` (tidak bisa diketuk); UID tidak valid → diabaikan; pesan lama `@kata` tetap tersorot. Bubble yang menyebut saya diberi penanda.
- Notifikasi: (1) dalam-aplikasi `notifications/{uid}/items` (kind `mention`/`reply`, tanpa duplikat: balasan+mention ke orang sama = satu notifikasi); (2) push FCM `kind:"mention"` melalui `netlify/functions/push.js` (server membaca pesan & profil penerima; penerima/isi tidak pernah dari klien; kunci anti-duplikat `mention_{room}_{mid}`; menghormati `push`/`mention` pref & status akun; push room mengecualikan yang di-mention agar tidak dobel). Klien tidak memegang kredensial FCM. Service worker membawa `mid`; ketuk notifikasi membuka room + pesan.
- **Keputusan**: notifikasi mention mengabaikan "mute room" (hanya pref `mention`/`push` yang berlaku).

### H · Media
- Foto: dikompres di peramban (sisi terpanjang ≤ 900px, JPEG), pratinjau + ukuran, keterangan di dalam bubble yang sama, rasio asli dipertahankan (tinggi ≤ 52% layar), galat jelas untuk berkas bukan gambar/rusak, gagal kirim → foto & keterangan tetap + "Coba lagi" (satu pesan, tanpa dobel). Mekanisme penyimpanan lama (base64 di dokumen Firestore) tidak diubah.
- Tidak ada persentase unggah: pengiriman base64 lewat Firestore tidak memberi progres byte; yang ditampilkan: "Mengompres…", "Mengirim…", "Menunggu koneksi…" (status nyata).

### I · Emoji / stiker
- Emoji (reaksi room, emoji chat pribadi) dipertahankan. **Stiker tidak diimplementasikan** (tidak ada penyimpanan aset/Rules yang aman untuk itu) — tidak ada tombol stiker mati.

### J · Kategori / filter
- Tidak diimplementasikan (berisiko; lihat opsi di `TEST-REPORT-v48-CHAT-UX-V1.md`).

## File yang berubah
Lihat `CHANGED-FILES-v48.md`. Ringkas: `index.html`, `netlify/functions/push.js`, `firebase-messaging-sw.js`, `version.json`, usulan Rules baru `firestore-rules-v48-USULAN.txt` (BUKAN deploy), tes & perkakas uji baru, dokumen. `firestore.rules` tidak berubah.

## Koreksi dokumen v47.1 yang ikut dalam paket
Risiko R8 pada laporan staging v47.1 keliru menyebut Store tidak terhubung ke riwayat peramban. Pengamatan itu dilakukan setelah kembali ke akar Store. Store memakai satu entri riwayat aplikasi per lapisan (`MSFX_STX.push/back`) dan lulus uji Back di Chromium (perangkat nyata belum diuji). Koreksi ada di `CHANGELOG-v47.1-STAGING-VALIDATION.md`, `DEPLOY-v47-STORE-STAGE4.md`, `STAGING-RUNBOOK-v47.1.md`, `STAGING-VALIDATION-REPORT-v47.1.md`, dan `tests/store-mobile-ui.test.py`.

## Cacat yang ditemukan & diperbaiki oleh pengujian v48
1. Mention akun nonaktif tampil sebagai huruf vertikal (bentrok class CSS global `.off`) → class diganti `.at.gone`; tes memeriksa semua mention tampil sebaris. (Sebelumnya juga `.at.me` bentrok dengan `.me` → `.at.self`.)
2. "Coba lagi" voice note gagal-kirim = tombol mati → memanggil ulang kirim voice note.
3. Tombol melayang MSFX AI (desktop) menutupi tombol "Batal" pratinjau foto → margin kanan pratinjau.
4. Urutan DOM composer chat pribadi tidak sama dengan urutan visual → disamakan.

## Ketergantungan Rules (menunggu persetujuan Founder)
`firestore-rules-v48-USULAN.txt` = v44 + dua perubahan di blok `/rooms/{room}/messages/{id}` saja: (a) field `mentions`/`mnames` divalidasi; (b) `pinned` hanya `admin()` (FOUNDER/ADMIN) dan bertipe boolean. **Perhatian:** (b) mencabut hak sematkan MODERATOR yang berlaku di Rules produksi saat ini. Sebelum Rules dipasang: mention tersimpan dalam bentuk lama `@NamaTanpaSpasi` (klien otomatis mencoba lagi tanpa field baru), push mention FCM tidak terkirim untuk pesan itu (notifikasi dalam-aplikasi tetap), dan penegakan "hanya Founder/Admin" hanya di tampilan.
