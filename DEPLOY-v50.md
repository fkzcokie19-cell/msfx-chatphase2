# Deploy v50

Urutannya penting. Langkah 2 tanpa langkah 3 tidak berefek apa-apa.

---

## 1. Rules — TIDAK ADA YANG PERLU DILAKUKAN

Rules **tidak berubah** di v50. Yang berubah di
`firestore-rules-v51-MUSIC-USULAN.txt` hanya komentarnya.

Buktinya: setelah semua baris komentar dibuang, berkas sebelum dan sesudah
menghasilkan 742 baris aturan dengan md5 yang sama. Firestore tidak mengeksekusi
komentar.

> Kalau Rules v51 sudah di-deploy (sudah): **lewati langkah ini.**

---

## 2. Pasang `YOUTUBE_API_KEY` di Netlify

Ikuti `SETUP-YOUTUBE-v50.md` — Langkah 1 sampai 5. Gratis, bisa dari HP.

Ringkasnya:
1. Nyalakan **YouTube Data API v3** di proyek Google Cloud `msfx-community`
2. Buat **API key**
3. Batasi: Application restrictions **None**, API restrictions **YouTube Data API v3**
4. Netlify → **Project configuration → Environment variables** → tambah
   `YOUTUBE_API_KEY`

---

## 3. Deploy ulang — WAJIB

Environment variable **tidak** berlaku pada deploy yang sudah jadi.

Netlify → **Deploys** → **Trigger deploy** → **Clear cache and deploy site**

Tunggu sampai **Published**.

---

## 4. Periksa hasilnya

### a. Versi sudah v50

Buka `https://msfx-chatphase2.netlify.app/version.json`
→ harus menunjukkan `"version": "v50"`.

Kalau masih `v49`, deploy-nya belum selesai atau masih tersaji dari cache.

### b. Endpoint menjawab

Endpoint pencarian **wajib** ID token, jadi membukanya langsung di peramban
seharusnya memberi **401**. Itu tanda baik: artinya function-nya hidup dan
gerbangnya bekerja.

Buka `https://msfx-chatphase2.netlify.app/.netlify/functions/youtube?q=uji`
→ harus `{"ok":false,"error":"Perlu login."}`

Kalau yang muncul **404**, function-nya belum ter-deploy.
Kalau yang muncul **503 `not_configured`**, env var-nya belum terbaca — ulangi
langkah 2 dan 3.

### c. Musiknya berbunyi

1. Buka situsnya, masuk sebagai Founder
2. Sidebar → kartu **MSFX MUSIC ROOM** 🎵
3. **Ambil kontrol**
4. Cari lagu → ketuk **▶** pada salah satu hasil

Yang seharusnya terjadi: kotak pemutar YouTube muncul, lagu **penuh** berbunyi,
penghitung "Berjalan · 0:07 / 4:21" berjalan.

Kalau diam: ketuk tombol putar **di dalam kotak YouTube itu** sekali. Peramban
melarang suara dimulai tanpa sentuhan langsung pada pemutarnya.

### d. Sinkron DJ (butuh dua perangkat)

1. Perangkat A (Founder): ambil kontrol, putar lagu
2. Perangkat B (member lain / mode privat): buka room yang sama → **Ikut dengar**

Perangkat B seharusnya memuat lagu yang sama **pada posisi yang kira-kira sama**.
Kalau selisihnya terasa, ketuk **Samakan ulang** — dan perhatikan bahwa lagunya
**tidak** mulai dari awal. Itu perbedaan nyata dari versi Spotify.

---

## 5. Buka untuk semua member

Selama `MR_STAFF_ONLY = true` di `index.html`, kartu Music Room **hanya tampil
untuk staff**. Itu disengaja: Anda bisa menguji langsung di produksi tanpa member
melihat menu yang belum tentu berfungsi.

**Setelah langkah 4c terbukti berhasil**, ubah satu baris di `index.html`:

```js
const MR_STAFF_ONLY = false;
```

lalu commit dan deploy. Selesai — seluruh member aktif bisa masuk, menambah lagu
ke antrean, dan bergilir memegang kontrol DJ.

---

## Kalau perlu dibatalkan

Music Room terisolasi. Untuk mematikannya tanpa menyentuh apa pun yang lain:

- Sembunyikan kartunya: pastikan `MR_STAFF_ONLY = true` (kembali ke staff saja), atau
- Hapus `YOUTUBE_API_KEY` dari Netlify → pencarian lagu membalas 503
  `not_configured` dengan pesan yang jelas, dan tidak ada bagian aplikasi lain yang
  terpengaruh.

Rules tidak perlu disentuh dalam dua kasus itu.

---

## Yang tidak bisa diuji dari sini, dan tidak diklaim

Sandbox tempat v50 dibangun tidak punya akses keluar ke YouTube, dan pemutar hanya
hidup di peramban sungguhan. Semua uji pemutar di repo ini **statis** atau
**ditiru** — 103 + 92 + 248 kasus lulus, tetapi tidak satu pun di antaranya
membuktikan ada suara keluar dari speaker.

Yang membuktikan itu adalah langkah 4c, di perangkat Anda.
