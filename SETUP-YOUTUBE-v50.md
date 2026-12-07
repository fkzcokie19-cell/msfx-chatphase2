# Mengambil YOUTUBE_API_KEY — panduan langkah demi langkah

Untuk Founder MSFX. Semua langkah bisa dikerjakan **dari HP**.
Gratis. Tidak ada kartu kredit, tidak ada langganan.

> **Kabar baiknya:** proyek Firebase Anda (`msfx-community`) itu **sudah** sebuah
> proyek Google Cloud. Jadi Anda tidak perlu membuat proyek baru — cukup
> menyalakan satu API di proyek yang sudah ada.

---

## Langkah 1 — Buka Google Cloud Console

Buka: **https://console.cloud.google.com/**

Masuk dengan akun Google **yang sama** dengan yang Anda pakai untuk Firebase.

Di bagian atas ada pemilih proyek. Pastikan yang terpilih **`msfx-community`**.
Kalau bukan, ketuk nama proyek itu lalu pilih `msfx-community` dari daftar.

---

## Langkah 2 — Nyalakan YouTube Data API v3

Buka langsung tautan ini (sudah mengarah ke halaman yang tepat):

**https://console.cloud.google.com/apis/library/youtube.googleapis.com**

Pastikan nama proyek di atas masih `msfx-community`, lalu ketuk tombol biru
**ENABLE** (atau **AKTIFKAN**).

Tunggu sampai halaman berubah menjadi halaman ringkasan API-nya. Itu tandanya sudah menyala.

---

## Langkah 3 — Buat API key

Buka: **https://console.cloud.google.com/apis/credentials**

1. Ketuk **+ CREATE CREDENTIALS** (di bagian atas)
2. Pilih **API key**
3. Sebuah kotak muncul berisi key-nya, bentuknya seperti `AIzaSy...`
4. Ketuk ikon **salin**

**Jangan tutup kotak itu sebelum key-nya tersalin.**

> ⚠️ **Jangan kirim key itu ke chat ini, pak.** Cukup tempel langsung di Netlify
> pada Langkah 5. Saya tidak perlu melihatnya, dan key yang pernah terkirim ke
> mana pun sebaiknya dianggap sudah bocor.

---

## Langkah 4 — Batasi key-nya (penting, 30 detik)

Masih di kotak yang sama, ketuk **Edit API key**. Kalau kotaknya sudah tertutup,
ketuk nama key-nya di daftar Credentials.

Atur dua hal:

**A. Application restrictions** → pilih **None**

> Kenapa None? Karena key ini dipakai oleh **server** (Netlify Function), bukan
> oleh browser. Netlify tidak punya alamat IP tetap, dan pembatasan "HTTP
> referrer" hanya berlaku untuk pemanggilan dari browser. Kalau Anda pasang
> salah satu dari keduanya, pencarian lagu justru akan ditolak.
>
> Key ini **tidak pernah dikirim ke browser**, jadi tidak ada yang bisa
> mencurinya dari halaman web Anda.

**B. API restrictions** → pilih **Restrict key**, lalu centang **hanya**
**YouTube Data API v3**

> Ini yang menjaga: kalau key-nya suatu hari bocor, ia hanya bisa dipakai untuk
> mencari lagu — tidak bisa menyentuh Firestore, Auth, atau layanan lain.

Ketuk **SAVE**.

---

## Langkah 5 — Tempel di Netlify

1. Buka **https://app.netlify.com/**
2. Pilih site **msfx-chatphase2**
3. Masuk ke **Project configuration → Environment variables**
4. Ketuk **Add a variable** → **Add a single variable**
5. Isi:
   - **Key:** `YOUTUBE_API_KEY`
   - **Value:** tempel key yang Anda salin
   - **Scopes:** biarkan semua (All scopes)
6. Ketuk **Create variable**

---

## Langkah 6 — Deploy ulang (WAJIB)

Environment variable **tidak** berlaku pada deploy yang sudah jadi. Harus ada
deploy baru sesudahnya.

- Masuk ke tab **Deploys**
- Ketuk **Trigger deploy** → **Clear cache and deploy site**
- Tunggu sampai statusnya **Published**

---

## Langkah 7 — Uji

1. Buka **https://msfx-chatphase2.netlify.app/**
2. Masuk sebagai Founder
3. Di sidebar, ketuk kartu **MSFX MUSIC ROOM** 🎵
4. Ketuk **Ambil kontrol**
5. Di kotak **Cari lagu**, ketik misalnya `tulus hati-hati di jalan`, ketuk **Cari**
6. Pada salah satu hasil, ketuk **▶**

Yang seharusnya terjadi: kotak pemutar YouTube muncul, lagunya **berbunyi penuh**,
dan baris "Berjalan · 0:07 / 4:21" ikut berjalan.

Kalau pemutarnya diam, ketuk sekali tombol putar **di dalam kotak YouTube itu** —
peramban melarang suara dimulai tanpa sentuhan langsung pada pemutarnya.

---

## Kalau ada pesan galat, ini artinya

Pesannya sengaja dibuat menyebut penyebabnya, bukan "gagal" saja.

| Yang tampil di layar | Artinya | Yang harus dilakukan |
|---|---|---|
| `YOUTUBE_API_KEY belum diset di Netlify` | Langkah 5 belum tersimpan, atau Langkah 6 (deploy ulang) terlewat | Ulangi Langkah 5–6 |
| `YouTube menolak API key (...keyInvalid)` | Key salah salin, atau masih ada spasi di ujungnya | Salin ulang key-nya, tempel lagi, deploy ulang |
| `YouTube menolak API key (...accessNotConfigured)` | Langkah 2 terlewat — API-nya belum dinyalakan | Ulangi Langkah 2 |
| `YouTube menolak API key (...403_forbidden)` | API restrictions terlalu ketat, atau Application restrictions bukan None | Periksa ulang Langkah 4 |
| `Kuota pencarian YouTube hari ini sudah terpakai (100/hari)` | Batas pencarian harian tercapai | Tunggu reset tengah malam waktu Pasifik (±15.00 WIB). Lagu yang sudah pernah dicari tetap bisa dipakai |
| `Pemilik video melarang pemutaran di luar YouTube` | Video itu memang tidak boleh ditanam | Pilih lagu lain. Ini jarang, karena server sudah menyaringnya |
| `... ditolak: Rules Music Room belum di-deploy` | Rules v51 belum aktif | Seharusnya sudah. Kalau muncul, cek ulang Rules di Firebase Console |

---

## Soal kuota — yang perlu Anda tahu

YouTube memberi **100 pencarian per hari** secara gratis (ember kuota khusus
`search.list`, terpisah dari 10.000 unit untuk hal lain).

100 terdengar sedikit, karena itu aplikasi ini memasang **cache dua lapis**:

1. **Cache memori** — 6 jam
2. **Cache Firestore** — 30 hari, **dibagi seluruh member**, dan bertahan melewati
   deploy maupun restart

Akibatnya: kata kunci yang **pernah** dicari siapa pun **tidak** memakai kuota
lagi. Kuota hanya terpakai untuk kata kunci yang betul-betul baru. Dalam praktik,
komunitas mencari lagu yang mirip-mirip, jadi 100/hari jauh lebih lega daripada
kelihatannya.

Anggaran internal dipasang di **90**, bukan 100, sebagai bantalan — supaya tidak
pernah benar-benar mentok tanpa peringatan.

Kalau suatu saat terasa sempit, kuota bisa dinaikkan gratis lewat
**audit kepatuhan YouTube API** di Google Cloud Console. Tapi mulai dari yang ada
dulu — kemungkinan besar tidak akan perlu.

---

## Yang membuat ini lebih baik daripada Spotify

| | Spotify | YouTube |
|---|---|---|
| Biaya | Pemilik app **wajib Premium** (±Rp 59.900–119.000/bulan) | **Gratis** |
| Yang didengar member | Pratinjau **30 detik** kecuali tiap member Premium | **Lagu penuh**, semua member |
| Samakan posisi (sinkron DJ) | `seek` tidak dijamin ada — sering harus dipasrahkan | `seekTo()` resmi — **sinkron sungguhan** |
| Lagu habis → lagu berikutnya | Tidak terdeteksi andal | Terdeteksi, antrean **maju sendiri** |
| Katalog | Lagu rilisan resmi | Lagu resmi + live, cover, mix, lofi |

Yang perlu diterima sebagai gantinya, apa adanya:

- **Iklan.** YouTube kadang menyisipkan iklan. Itu dari YouTube, bukan dari
  aplikasi ini. Member yang punya YouTube Premium tidak akan melihatnya.
- **Kotak pemutar harus terlihat.** Ketentuan YouTube melarang menyembunyikan
  pemutar untuk memutar audio saja, jadi kotaknya memang dibiarkan tampak.
- **Judulnya judul video,** bukan nama lagu yang rapi — kadang ada "(Official
  Music Video)" ikut terbawa.
- **100 pencarian/hari**, sebagaimana dijelaskan di atas.
