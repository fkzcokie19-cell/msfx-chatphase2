# MSFX v49 — Pemuatan Halus, Dua Game Baru, Penyegaran Data Terminal, Music Room

Dasar: **v48 (MSFX-v48-CHAT-UX-V1) + Integrasi Phase 2**. Tidak ada fitur lama yang dihapus atau diubah perilakunya.

> **Status: KANDIDAT — belum production-ready.** Dua hal baru menunggu tindakan Anda
> (Rules Music Room + kredensial Spotify), dan blocker P2 yang lama **masih terbuka**.
> Lihat `DEPLOY-v49.md` dan `docs/BLOCKERS-P2.md`.

---

## 1. Pemuatan halus pesan & media (chat dan room)

**Masalahnya nyata dan bisa dilihat:** gambar pesan dirender `<img src="data:image/jpeg;base64,...">`
tanpa ruang yang dipesan lebih dulu. Saat gambar selesai didekode, tingginya tiba-tiba muncul,
feed meloncat, dan posisi baca bergeser — paling terasa saat menggulir riwayat berisi banyak foto.

**Perbaikannya:**

| Hal | Sebelum | Sesudah |
|---|---|---|
| Gambar pesan (room & chat pribadi) | langsung `<img>`, tanpa ruang dipesan | dibungkus `.picw` dengan ruang dipesan + shimmer; rasio asli dipasang dari `naturalWidth/Height` tepat sebelum gambar ditampilkan, lalu gambar muncul dengan transisi |
| Muat awal chat pribadi | tulisan "Memuat pesan…" | skeleton yang sama dengan feed room (`SKEL`) |
| Voice note room | tombol ▶ diam saja sampai suara keluar | keadaan "sedang disiapkan": lingkaran pemuat + shimmer pada bilah, hilang tepat saat audio benar-benar berbunyi (`playing`) |

**Yang TIDAK dilakukan — dan alasannya:** menyimpan dimensi gambar di dokumen pesan akan
memberi hasil paling sempurna, tetapi `firestore.rules` yang aktif membatasi field pesan dengan
`keys().hasOnly([...])`. Menambah field berarti menambah **satu lagi** ketergantungan Rules yang
belum di-deploy — padahal `mentions` dari v48 saja masih menunggu. Jadi v49 memilih jalur
**murni tampilan: tanpa field Firestore baru, tanpa Rules baru.** Rasio dibaca dari gambarnya sendiri.

Catatan teknis: `vnPaint()` dulu memakai `el.querySelector("i")` (elemen `<i>` pertama). Karena
sekarang ada elemen pemuat baru, pemilihnya dibuat eksplisit menjadi `.vnb i` supaya bilah kemajuan
tidak tertukar. Tanpa perubahan itu, bilah voice note akan rusak.

---

## 2. Lapisan penyegaran data MSFX Terminal

Terminal **sudah** punya status data per instrumen (LIVE / DELAYED / STALE / OFFLINE) dan itu tidak
diubah. Yang belum ada adalah lapisan pengambilannya. Tiga kelemahan yang diperbaiki:

| # | Kelemahan | Akibat nyata | Perbaikan |
|---|---|---|---|
| 1 | Polling tetap menembak walau tab di latar | membakar kuota provider (Twelve Data gratis **800/hari**) dan invokasi Netlify Function saat tidak ada yang melihat | `MSFX_FEED.every()`: diam total saat `document.hidden`, dan **menyegarkan segera** begitu tab kembali terlihat |
| 2 | Tidak ada backoff | saat provider membalas 429/5xx, interval tetap memukul tiap 20–30 detik — kuota habis justru ketika feed sedang bermasalah | backoff eksponensial 2 dtk → maks 5 menit per kunci, **menghormati `Retry-After`** provider |
| 3 | Tidak ada cache/dedupe | dua modul yang meminta simbol sama = dua panggilan jaringan | cache TTL 12 detik + dedupe permintaan yang sedang berjalan |

Ditambah **pil status di header**: `Menyegarkan…` / `Diperbarui 12 dtk lalu` / `Dijeda (tab di latar)` /
`Coba lagi 30 dtk`. Satu tempat untuk melihat apakah feed hidup.

Prinsip yang dipertahankan: **nilai yang gagal tidak pernah diganti angka tebakan.** Saat backoff,
pemanggil menerima nilai cache terakhir (ditandai) atau error — bukan angka karangan. Lapisan
LIVE/DELAYED/STALE/OFFLINE yang sudah ada tetap yang menentukan apa yang ditampilkan.

Tidak ada provider baru, tidak ada endpoint baru, tidak ada kunci baru, tidak ada Rules yang berubah.

---

## 3. Dua game baru di MSFX Game Center

Keduanya memakai jalur **verifikasi server penuh** yang sama dengan Gold Hunter: replay deterministik
dengan berkas logika **yang sama** dipakai klien dan server (`tools/sync-gc-shared.js`). Skor resmi
**selalu** hasil hitung-ulang server; angka kiriman klien hanya dipakai sebagai pemeriksaan kecocokan.

### MSFX Pattern Match (`pat`)
Papan 4×4 berisi 8 pasang pola candlestick. Cocokkan pasangannya; setiap pasangan benar menampilkan
**nama dan arti polanya** (Doji, Hammer, Shooting Star, Engulfing, Morning/Evening Star, Marubozu,
Spinning Top, Three Soldiers). Jadi sambil bermain, member belajar membaca pola.

* +100/pasangan, −20/tebakan salah (skor tak pernah di bawah 0), bonus +5/detik sisa, +200 bila tanpa salah.
* Batas waktu 90 detik. Jeda minimum 120 ms antar-ketukan; dua kartu salah tetap terbuka 700 ms supaya bisa dibaca.
* Plafon mekanis skor **1.445**; `MAX_SCORE.pat = 1600`. XP maksimum 50.

### MSFX Risk Guard (`rsk`)
Delapan ronde manajemen risiko. Tiap ronde satu posisi BUY/SELL dibuka otomatis dan harga bergerak
10 detik. Pemain memilih **POTONG**, **SEPARUH**, atau menahan. Rugi berjalan menyentuh −$1.200 =
stop out paksa + slippage $100. Menahan juga kena biaya swap tiap tick. Ekuitas turun ke $7.500 = **margin call**.

Tiap ronde punya kecenderungan arah yang bisa dibaca dari pergerakan awal — jadi ini benar-benar
menguji keterampilan, bukan keberuntungan. Diukur atas 300 seed:

| Cara bermain | Selamat 8 ronde | Ekuitas rata-rata |
|---|---|---|
| Menahan semuanya | **61%** | **$8.915** (buntung) |
| Memotong rugi di −$400 | **96%** | **$10.588** (untung) |

Pelajarannya persis yang berguna untuk komunitas trading: memotong rugi lebih awal mengubah
strategi yang merugi menjadi menguntungkan.

* Komponen laba pada skor dibatasi (`GAIN_CAP 900`) sehingga tidak ada skor tak terbatas. `MAX_SCORE.rsk = 1200`. XP maksimum 55.

### Yang menyertainya
* 2 misi harian baru, 2 achievement baru (`Pattern Pro`, `Risk Guardian`).
* Target achievement **All-Rounder tetap 4 game** — kemajuan member yang sudah ada **tidak hangus**;
  hanya teksnya diperbarui dari "keempat game" menjadi "4 game berbeda".
* Kedua game baru ditaruh di **urutan pertama** daftar dengan lencana "Baru", lengkap dengan gambar kartunya.
* **Tidak ada Rules baru:** seluruh koleksi `gc*` memang sudah `allow write: if false` (hanya backend).

### Batas jujur verifikasi
Seed dikirim ke klien (sama seperti Gold Hunter), jadi susunan kartu dan jalur harga ikut diketahui
perangkat pemain. Replay membuktikan skor **benar-benar berasal dari urutan aksi yang dikirim** —
bukan membuktikan pemainnya manusia. Pemeriksaan `too_fast` menolak hasil yang lebih cepat dari
waktu nyata, dan plafon skor menjadi pagar terakhir. Ini ditulis apa adanya di kode dan di layar intro.

---

## 4. MSFX Music Room (BARU — menunggu dua tindakan Anda)

Dengar bareng dari Spotify, dengan antrean bersama dan kontrol DJ bergilir.

### Batas yang ditetapkan Spotify, bukan oleh kode ini
Spotify **tidak mengizinkan** audio mereka diunduh, disimpan, di-proxy, atau disiarkan dari satu akun
ke banyak pendengar. Jadi v49 **tidak menyentuh audio sama sekali**. Pemutaran terjadi di perangkat
masing-masing member lewat **Spotify Embed resmi**:

* member yang login **Spotify Premium** di browser yang sama → **lagu penuh**;
* member lain → **pratinjau 30 detik**.

Itu perilaku Spotify sendiri. Tidak ada cara melewatinya tanpa melanggar ketentuan mereka, dan
kode ini tidak mencobanya. `preview_url` dari Spotify **sengaja tidak diteruskan** ke browser supaya
tidak ada jalan memutar audio di luar Embed.

### Yang dibangun
* **3 room**: Lounge, Focus, Party. **Mode per room**: `DJ` (sinkron) atau `Bebas` (putar sendiri).
* **DJ bergilir**: kontrol dipegang lewat sewa berbatas waktu (maks 2 menit, diperbarui tiap 35 detik).
  Selama sewa hidup, **tidak ada yang bisa merebut**. DJ menutup aplikasi → sewa kedaluwarsa sendiri →
  member berikutnya boleh ambil kontrol. Dijaga Rules, tanpa backend.
* **Antrean bersama**: semua member aktif boleh menambah lagu; penghapusan oleh pemilik entri, DJ, atau staff.
* **Pencarian lagu** lewat Netlify Function `spotify` — Client Secret **hanya** di env var server.
* Tombol **"Ikut dengar"** (browser memang melarang pemutaran otomatis tanpa sentuhan) dan **"Samakan ulang"**.

### Kuota Firebase Spark dijaga sejak awal
Tulis Firestore **hanya** saat DJ mengganti lagu/jeda/geser posisi, saat sewa diperbarui (~35 detik,
**hanya oleh DJ**), dan saat antrean berubah. **Tidak ada denyut posisi per detik.** Pendengar
menghitung posisi dari `startedAt` (**jam server**, diwajibkan Rules) + `posMs`. Antrean dibaca dengan
`limit(50)`.

### Ketepatan sinkron — apa adanya
Posisi dihitung tiap pendengar dengan jam perangkatnya sendiri, jadi perbedaan jam antar-perangkat
bisa menimbulkan selisih beberapa detik. Mengikat `startedAt` ke jam server menghapus satu sumber
kemelencengan (jam DJ), dan setiap pergantian lagu menyinkronkan ulang sehingga selisih tidak menumpuk.
Ada tombol "Samakan ulang" untuk sisanya. Ini bukan sinkron sempurna, dan tidak diklaim begitu.

### Gerbang peluncuran
Supaya v49 aman masuk produksi kapan pun, kartu Music Room dikunci untuk staff dulu
(`const MR_STAFF_ONLY = true;` di `index.html`). Anda bisa mengujinya sendiri di produksi tanpa member
menemukan menu yang belum berfungsi. Setelah dua hal di bawah siap, ubah baris itu menjadi `false`.

### Dua hal yang HARUS Anda kerjakan
1. **Deploy `firestore-rules-v49-MUSIC-USULAN.txt`** — tanpa ini, panel terbuka tetapi setiap tulis
   (ambil kontrol, ganti lagu, tambah antrean) ditolak Firestore. Klien menampilkan penolakan itu
   **apa adanya**, bukan berpura-pura berhasil.
2. **Set `SPOTIFY_CLIENT_ID` dan `SPOTIFY_CLIENT_SECRET`** di Netlify (buat app gratis di
   developer.spotify.com, ±10 menit). Tanpa itu, pencarian membalas `503 not_configured` dan
   layar menyebutkan variabel mana yang kurang.

---

## 5. Temuan pada kandidat v48/P2 yang perlu Anda tahu

Saat menjalankan regresi, suite `tests/games-ui.test.py` **gagal 12 kasus** — dan kegagalan itu
**sudah ada sebelum v49**. Saya memverifikasinya dengan menjalankan suite yang sama pada checkout
HEAD yang bersih: game, pemeriksaan, dan angkanya **identik**.

Isinya: setelah game `gold` / `quiz` / `rush` / `market` ditutup, masih tersisa 3–6 `setTimeout`
(dan pada `market`, 1 `setInterval` setelah 3× mulai ulang skenario). Pendeteksi kebocoran menolaknya.

Ini penting karena `version-p2.json` menyatakan *"3055 kasus regresi Community lulus (0 gagal)"*.
Pernyataan itu tidak cocok dengan keadaan repo sekarang. **v49 tidak menyebabkannya dan tidak
memperbaikinya** (di luar lingkup yang Anda minta) — tetapi Anda sebaiknya tahu sebelum menandai
P2 production-ready.
