# MSFX v50 — Music Room pindah dari Spotify ke YouTube

**Dasar:** v49 (smooth loading, penyegaran Terminal, Pattern Match + Risk Guard, Music Room)
**Butuh:** `YOUTUBE_API_KEY` di environment Netlify — lihat `SETUP-YOUTUBE-v50.md`
**Rules:** **TIDAK berubah.** v51 yang sudah di-deploy tetap berlaku apa adanya.

---

## Mengapa berubah

Music Room v49 memakai Spotify. Saat diuji di produksi, Spotify Web API membalas:

```
HTTP 403 — "Active premium subscription required for the owner of the app."
```

Itu **syarat akun Spotify**, bukan cacat kode: pemilik app Spotify wajib
berlangganan Premium agar Web API-nya mau melayani. Tidak ada baris kode yang bisa
mengatasinya.

Dan membayarnya pun tidak menyelesaikan masalah yang lebih besar: **Spotify Embed
hanya memberi pratinjau 30 detik** kepada pendengar yang bukan Premium. Untuk
fitur "dengar bareng komunitas", itu berarti mayoritas member tidak mendengar lagu.

Dua catatan yang ikut ditemukan saat menelusuri ini:

- CSP di `netlify.toml` tidak pernah mengizinkan `open.spotify.com` di `frame-src`.
  Kebetulan CSP itu hanya berlaku untuk `/terminal/*`, jadi Music Room di `/` tidak
  terkena — tetapi kalau CSP suatu hari diperluas ke seluruh situs, iframe Spotify
  akan diblokir juga.
- Kegagalan sebelumnya sempat tampil sebagai "Spotify tidak terjangkau" karena
  `await r.json()` dipanggil **di dalam** `try` yang sama dengan `fetch`. Balasan
  bukan-JSON melempar `SyntaxError` dan tertangkap sebagai galat jaringan, sehingga
  **kode status HTTP-nya hilang** — padahal justru status itu (403) yang menjelaskan
  semuanya. Pemisahan fetch dari parse dipertahankan di `youtube.js` dan sekarang
  dijaga uji (H3–H4).

## Apa yang didapat

| | Spotify (v49) | YouTube (v50) |
|---|---|---|
| Biaya | Pemilik app wajib Premium | Gratis |
| Yang didengar member | Pratinjau 30 detik | **Lagu penuh, semua member** |
| Samakan posisi | `seek` tidak dijamin ada | `seekTo()` resmi — **sinkron sungguhan** |
| Lagu habis | Tidak terdeteksi andal | **Antrean maju sendiri** |

Yang diterima sebagai gantinya, apa adanya: iklan dari YouTube, kotak pemutar wajib
terlihat (ketentuan YouTube), judul berupa judul video, dan batas 100 pencarian/hari.

---

## Perubahan

### Baru: `netlify/functions/_impl/youtube.js` + `youtube.mjs`

Pencarian metadata video musik. Menggantikan peran `spotify.js` (dihapus).

- **API key hanya di server.** Tidak pernah dikirim ke browser, tidak pernah ikut
  di respons maupun pesan error — termasuk ketika YouTube sendiri menyebutnya di
  pesan galatnya (diuji A1–A6).
- **Bukan proxy terbuka.** Wajib ID token Community yang sah + email terverifikasi.
- **Penyaringan di server, bukan di layar member.** Video yang tidak boleh ditanam,
  privat, siaran langsung, lebih dari 1 jam, atau diblokir di wilayah ID dibuang
  sebelum sampai ke klien. Tanpa ini, member melihat kotak hitam tanpa sebab.
- **Durasi diambil dari `videos.list`.** `search.list` tidak mengirim durasi, dan
  durasi diperlukan untuk sinkron DJ serta tampilan antrean. Biayanya 1 unit dari
  ember 10.000 — praktis gratis.
- **Batas 1 jam adalah batas Rules.** Video lebih panjang **dibuang**, bukan
  dipotong: memotong akan membuat sinkron posisi salah.
- **Cache dua lapis.** Memori 6 jam + **Firestore 30 hari yang dibagi seluruh
  member** dan bertahan melewati cold start dan deploy. Ini bukan hiasan — lihat
  catatan kuota di bawah.
- **Anggaran harian 90 dari 100** sebagai bantalan, dengan pencatatan ke Firestore.
- **Kegagalan diberi label per langkah** (`search_net_*`, `search_body_403`,
  `detail_timeout`, `quota`, `bad_key`, `not_configured`) supaya penyebabnya bisa
  dipisahkan dari layar, tanpa membaca log.

#### Soal kuota — batas yang paling mengikat

`search.list` punya **ember kuota sendiri: 100 panggilan per hari**, terpisah dari
10.000 unit untuk endpoint lain. Itulah sebabnya cache Firestore ada: kata kunci
yang pernah dicari siapa pun **tidak** memakai kuota lagi, dan hematnya bertahan
melewati deploy. Diuji di F7–F11, termasuk simulasi cold start.

### Ditulis ulang: `music/mr.js`

Pemutar Spotify Embed → YouTube IFrame Player API.

- `loadVideoById` / `cueVideoById` dengan `startSeconds` — posisi awal dikirim saat
  memuat, jadi **jeda 900 ms** yang dibutuhkan versi Spotify (untuk menunggu
  controller siap sebelum seek) **hilang**.
- **Koreksi selisih sekarang menggeser posisi, bukan memuat ulang lagu.** Versi
  Spotify harus memuat ulang karena `seek` tidak dijamin ada, dan itu terdengar
  sebagai lagu yang mulai dari awal. Jalur permintaan maaf `seekOff` dihapus —
  tidak lagi diperlukan.
- `playsinline: 1` — **wajib**. Tanpanya iOS memaksa layar penuh setiap kali lagu
  diganti dan menendang member keluar dari panel room.
- **Lagu habis → antrean maju sendiri**, dan **hanya DJ** yang melakukannya. Kalau
  setiap pendengar memajukan, satu lagu selesai akan memicu serombongan tulisan
  Firestore sekaligus (diuji A13).
- Kode galat 101/150 ("pemilik melarang penanaman") dan 100 ("dihapus/privat")
  diterjemahkan ke kalimat yang bisa ditindaklanjuti, bukan dibiarkan jadi kotak
  hitam.
- Metode pemutar hanya dipanggil setelah `onReady` — sebelum itu memang belum ada.

### `music/mr.css`

Kotak pemutar jadi 16:9 lewat `aspect-ratio`, **disediakan di muka** supaya isi di
bawahnya tidak melompat saat pemutar selesai dimuat. Ada jalan mundur `min-height`
untuk peramban tanpa `:has()`. Kotak ini **tidak pernah** di-`display:none` —
ketentuan YouTube melarang menyembunyikan pemutar untuk memutar audio saja, dan itu
dijaga uji (A6, A6b, A6c).

### `index.html`

Subjudul kartu sidebar, komentar gerbang peluncuran, dan komentar jembatan
diperbarui. Jembatan `MSFX_MRX` sendiri **tidak disentuh** — nama field-nya memang
tidak terikat penyedia.

`MR_STAFF_ONLY` **masih `true`**: kartu Music Room hanya tampil untuk staff sampai
musiknya terbukti berjalan di produksi.

### Rules: hanya komentar

`firestore-rules-v51-MUSIC-USULAN.txt` diperbarui **komentarnya saja**.

Dibuktikan: setelah membuang semua baris komentar, berkas sebelum dan sesudah
menghasilkan **742 baris aturan dengan md5 identik** (`632a5e88...`). Komentar tidak
dieksekusi Firestore.

> **Tidak perlu paste ulang Rules.** Yang sudah di-deploy tetap benar.

Alasan strukturalnya: `mrStr(d.trackId, 40)` menampung id apa pun sampai 40
karakter. Spotify 22 karakter, YouTube 11 karakter — dua-duanya muat. URL thumbnail
YouTube (±45 karakter) muat di `trackImg` (300). Uji J1–J8b menjaga ini, termasuk
memeriksa bahwa **tidak ada satu baris aturan** yang menyebut nama penyedia.

### Dihapus

- `netlify/functions/_impl/spotify.js`, `netlify/functions/spotify.mjs`
- `tests/spotify-endpoint.test.js` → diganti `tests/youtube-endpoint.test.js`

Env var `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` di Netlify sudah tidak dipakai
dan boleh dihapus kapan saja.

---

## Uji

| Suite | Kasus | Hasil |
|---|---|---|
| `tests/youtube-endpoint.test.js` (baru) | 103 | lulus |
| `tests/music-room.test.py` (diperbarui) | 92 | lulus |
| `tests/deploy-structure.test.py` | 248 | lulus |

Jaringan ditiru seluruhnya (identitytoolkit, googleapis/youtube, oauth2, firestore).
**Tidak ada kuota YouTube yang terpakai saat menjalankan uji.**

Dua hal yang pantas dicatat jujur dari penyusunan uji ini:

1. Empat kasus awalnya "lulus" secara palsu. Service account tiruannya memakai
   private key karangan `"x"`, sehingga `crypto.sign()` melempar, jalur Firestore
   tidak pernah tercapai, dan suite tampak membuktikan cache yang sebenarnya tidak
   diujinya. Diperbaiki dengan membuat keypair RSA sungguhan di dalam uji.
2. Satu kasus (J7) awalnya memeriksa kata "Spotify" di berkas Rules. Itu salah
   sasaran — yang penting bukan kata di komentar, melainkan apakah ada **baris
   aturan** yang terikat penyedia. Diubah untuk memeriksa baris non-komentar saja.

### Yang BELUM diuji, dan tidak diklaim

- **Pemutaran sungguhan di perangkat.** Sandbox tidak punya akses keluar ke
  YouTube, dan pemutar hanya hidup di browser sungguhan. Semua uji pemutar di sini
  **statis** (memeriksa isi berkas) atau **ditiru**. Yang membuktikan fitur ini
  berjalan tetap Langkah 7 di `SETUP-YOUTUBE-v50.md`.
- **Perilaku autoplay antar-peramban.** "Ikut dengar" adalah gerakan pengguna, jadi
  pemutaran pertama seharusnya lolos. Pergantian lagu berikutnya yang didorong DJ
  terjadi tanpa gerakan baru; sebagian peramban mungkin menahannya. Karena itu
  catatan "ketuk tombol putar di dalam kotak YouTube" tetap ditampilkan.
