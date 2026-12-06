# PANDUAN DEPLOY — MSFX v49

> **Baca ini dulu.** v49 dibangun di atas **kandidat P2 yang belum production-ready**.
> Blocker P2 lama (I-1, B-1, B-2, B-3, B-8) **masih terbuka** — lihat `docs/BLOCKERS-P2.md`.
> v49 tidak menutup satu pun di antaranya, karena semuanya butuh akun Anda.

---

## Ringkasan: apa yang langsung hidup, apa yang menunggu

| Bagian v49 | Butuh tindakan Anda? | Kalau tidak dikerjakan |
|---|---|---|
| 1. Pemuatan halus pesan & media | **Tidak.** Hidup begitu di-deploy | — |
| 2. Lapisan penyegaran data Terminal | **Tidak.** Hidup begitu di-deploy | — |
| 3. Dua game baru (Pattern Match, Risk Guard) | **Tidak.** Tidak ada Rules baru; koleksi `gc*` sudah backend-only | — |
| 4. MSFX Music Room | **Ya — dua hal** | Kartunya **hanya tampil untuk staff**; member tidak melihat menu yang belum berfungsi |

Jadi: **tiga dari empat bagian v49 bisa Anda deploy sekarang tanpa menyiapkan apa pun.**

### Gerbang peluncuran Music Room

Supaya v49 aman di-deploy kapan pun, kartu Music Room **dikunci untuk staff** lebih dulu:

```js
const MR_STAFF_ONLY = true;   // index.html
```

Selama `true`, hanya FOUNDER / ADMIN / MODERATOR yang melihat kartunya — jadi **Anda bisa menguji
Music Room langsung di produksi** tanpa member menemukan menu yang belum berfungsi. Kartunya juga
sudah `hidden` di markup, jadi tidak berkelip sebelum role diketahui.

**Setelah langkah B-1 dan B-2 di bawah selesai dan Anda sudah mencobanya sendiri:** ubah satu baris
itu menjadi `false`, lalu deploy. Tidak ada perubahan lain yang perlu.

---

## A. Deploy berkas (semua bagian)

0. **Catatan alamat.** Alamat utama Community adalah **`https://msfx-chatphase2.netlify.app`**,
   auto-deploy dari branch `main` repo ini. Site lama `msfxchatcenter.netlify.app` masih v48 dan
   tidak tersambung ke repo ini. Tidak ada alamat yang tertanam di kode (diverifikasi: tidak ada
   kemunculan alamat lama; `sendEmailVerification` tanpa `continueUrl`; `start_url` manifest
   relatif `"./"`), jadi pindah alamat tidak memerlukan perubahan kode. Login memakai
   email/password, yang tidak dibatasi daftar Authorized domains Firebase, jadi login tetap jalan.
1. Ekstrak ZIP v49 ke folder kerja Anda, atau tarik branch-nya.
2. Deploy ke **staging** dulu kalau memungkinkan, dan jalankan `docs/DEPLOY-P2-NETLIFY.md` §5
   seperti biasa — v49 tidak mengubah `netlify.toml`, jadi seluruh header, scheduler, dan
   konfigurasi function P2 tetap persis sama.
3. Setelah deploy, buka `deploy-check.html` dan pastikan versinya **v49**. Kalau masih v48,
   yang terpasang bukan build ini.

### Yang perlu diperiksa dengan mata setelah deploy
* **Chat/room**: kirim foto. Feed **tidak boleh meloncat** saat gambar muncul; ruangnya sudah dipesan dulu.
* **Chat pribadi**: buka percakapan baru — muncul skeleton, bukan tulisan "Memuat pesan…".
* **Voice note room**: ketuk ▶ — ada lingkaran pemuat singkat, hilang tepat saat suara keluar.
* **Terminal**: lihat pil di header. Pindah ke tab lain ±1 menit, lalu kembali — pil harus
  berbunyi `Dijeda (tab di latar)` lalu segera menyegarkan.
* **Game Center**: Pattern Match dan Risk Guard tampil **di urutan pertama** dengan lencana "Baru".
  Mainkan sekali masing-masing dalam mode Latihan (tidak butuh backend).

---

## B. MSFX Music Room — dua tindakan wajib

### B-1. Kredensial Spotify (±10 menit, gratis)

1. Buka `developer.spotify.com/dashboard` → masuk dengan akun Spotify Anda → **Create app**.
2. Isi formulirnya:
   * **App name** — bebas, mis. `MSFX Music Room`
   * **App description** — bebas, mis. `Pencarian lagu untuk Music Room MSFX Trade Circle`
   * **Redirect URI** — **wajib diisi formulirnya**, walaupun v49 TIDAK memakainya (kita pakai
     *Client Credentials*, bukan login pengguna Spotify) — nilainya sama sekali tidak dipakai,
     yang penting formulirnya menerima. Isi `https://msfx-chatphase2.netlify.app/callback`.
     Spotify **tidak lagi menerima** `localhost`.
     **Jangan lupa tekan tombol `Add`** di ujung kolom sampai URI-nya muncul sebagai baris di
     bawahnya — kalau hanya diketik lalu langsung Save, pembuatan app GAGAL tanpa pesan yang jelas.
   * Nama app **jangan pakai spasi** (mis. `MSFXMusicRoom`). Nama berspasi bisa membuat pembuatan
     app gagal tanpa ditandai sebagai error.
   * **Website** — opsional, boleh dikosongkan
   * **Which API/SDKs are you planning to use?** — centang **Web API** saja. Jangan centang
     Web Playback SDK: pemutaran kita lewat Embed, yang tidak perlu didaftarkan.
   * Centang persetujuan Developer Terms of Service → **Save**
3. Buka app itu → **Settings** → **Client ID** langsung terlihat; **Client Secret** muncul setelah
   menekan **View client secret**.
4. Netlify → **project yang menyajikan v49** → **Project configuration → Environment variables** →
   **Add a variable**:

   > Alamat utama Community adalah **`msfx-chatphase2.netlify.app`** (auto-deploy dari repo ini).
   > Env var HARUS dipasang di project Netlify itu. Dipasang di project lain — mis. site lama
   > `msfxchatcenter` yang masih v48 — tidak berpengaruh, function tetap membalas `503`.
   * `SPOTIFY_CLIENT_ID`
   * `SPOTIFY_CLIENT_SECRET`

   Pilih **"Same value for all deploy contexts"**, dan pastikan **scope**-nya mencakup **Functions** —
   di situlah function `spotify` membacanya. Kalau scope dibatasi hanya ke *Builds*, function tetap
   membalas `503 not_configured`.
5. **Deploy ulang.** Env var baru hanya berlaku pada build berikutnya, bukan pada deploy yang sudah jadi.
   Netlify → **Deploys** → **Trigger deploy** → **Deploy site**.

> **Jangan taruh Client Secret di `netlify.toml`.** Berkas itu ikut ter-commit ke GitHub, jadi
> secret-nya akan ikut terbaca siapa pun yang membuka repo. Env var Netlify tidak ikut ter-commit.

**Jangan pernah menaruh Client Secret di `index.html` atau berkas mana pun yang dikirim ke browser.**
Itu persis kesalahan yang menjadi blocker B-1 (Finnhub) dan B-8 (Twelve Data): key yang pernah
tersaji ke pengunjung tetap dipegang mereka sampai dicabut. Function `spotify` dibuat supaya
kesalahan itu tidak terulang — secret hanya ada di env var server dan tidak pernah ikut di respons,
termasuk di pesan error.

**Verifikasi:** buka Music Room → cari sebuah lagu.
* Hasil keluar → beres.
* `503` + pesan menyebut `SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET belum diset` → env var belum terpasang atau belum deploy ulang.
* `503 bad_credentials` → Client ID/Secret salah salin.

### B-2. Deploy Rules Music Room

**Berkas yang dipakai tergantung Rules yang SEDANG AKTIF di Console Anda.**

Buka Firebase Console → Firestore → **Rules**, dan baca **baris pertama** di sana:

| Baris pertama di Console | Pakai berkas |
|---|---|
| menyebut **v50** | **`firestore-rules-v51-MUSIC-USULAN.txt`** |
| menyebut versi lain / tidak yakin | **berhenti** — salin isi Console itu dan kirim ke Claude |

Jangan pernah menempel Rules yang lebih tua daripada yang sedang aktif: aturan yang sudah
berjalan akan tercabut tanpa peringatan. Berkas `firestore-rules-v49-MUSIC-USULAN.txt`
dibangun di atas `firestore.rules` repo yang ternyata lebih tua, jadi ia hanya benar bila
Console Anda memang masih di versi itu.

Berkas: **`firestore-rules-v51-MUSIC-USULAN.txt`** (= v50 USULAN Anda + blok Music Room)

Isinya = `firestore.rules` yang **sekarang aktif**, ditambah satu blok `musicRooms` di bagian bawah.
**Tidak ada satu aturan lama pun yang diubah, dihapus, atau diperlonggar** — ini diverifikasi
otomatis oleh `tests/music-room.test.py` (asersi D9: setiap baris Rules aktif harus tetap ada).

1. Baca blok `v49 MUSIC` di bagian bawah berkas itu (ada penjelasan per aturan).
2. Firebase Console → project **komunitas msfx** → Firestore → **Rules**.
3. **Salin dulu Rules yang sekarang** ke tempat aman (itu jalur rollback Anda).
4. Tempel isi `firestore-rules-v49-MUSIC-USULAN.txt`, **Publish**.

**Kalau Rules ini belum di-deploy:** panel Music Room tetap terbuka, tetapi setiap tulis
(ambil kontrol DJ, ganti lagu, tambah antrean) ditolak. Klien menampilkan penolakannya **apa adanya**
beserta nama berkas Rules yang perlu dipasang — bukan berpura-pura berhasil.

> **Catatan bila nanti Anda deploy v48 atau v50 USULAN:** blok `v49 MUSIC` berdiri sendiri.
> Cukup salin blok itu ke berkas tersebut; tidak ada yang bertabrakan.

### Verifikasi Music Room setelah keduanya beres
1. Buka Music Room → room **Lounge** → status harus `Kontrol kosong`.
2. **Ambil kontrol** → nama Anda muncul sebagai DJ dengan hitungan sewa.
3. Cari lagu → **+** (masuk antrean) dan **▶** (putar sekarang).
4. Ketuk **Ikut dengar** → pemutar Spotify muncul.
   * Login Spotify Premium di browser itu → lagu penuh.
   * Tidak login / bukan Premium → pratinjau 30 detik. **Ini normal**, bukan kerusakan.
5. Dari perangkat kedua dengan akun member lain: buka room yang sama, **Ikut dengar** — posisinya
   harus mengikuti. Selisih beberapa detik itu wajar (lihat `CHANGELOG-v49.md` §4); ketuk **Samakan ulang**.
6. **Lepas kontrol** → member lain bisa mengambil. Atau tutup aplikasi dan tunggu ≤2 menit —
   sewa kedaluwarsa sendiri dan kontrol terbuka lagi.

---

## C. Rollback

| Bagian | Cara mundur |
|---|---|
| Seluruh v49 | Deploy ulang build v48/P2 sebelumnya di Netlify (Deploys → pilih deploy lama → **Publish deploy**). Tidak ada migrasi data yang perlu dibatalkan. |
| Hanya Music Room | Hapus `SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET` dari Netlify → pencarian mati dengan pesan jelas. Untuk menutup penuh, pasang kembali Rules lama (langkah B-2 nomor 3) — tulisan ke `musicRooms` langsung ditolak. |
| Rules | Tempel kembali salinan Rules yang Anda simpan di langkah B-2 nomor 3. |
| Data Music Room | Koleksi `musicRooms` berdiri sendiri; menghapusnya tidak menyentuh chat, Store, Game Center, maupun Terminal. |

Game baru tidak punya jalur rollback terpisah dan tidak membutuhkannya: seluruh skor resmi tetap
dihitung backend dengan pagar yang sama seperti empat game sebelumnya.

---

## D. Yang BELUM diuji dan tidak boleh dianggap aman

| Hal | Status | Alasan |
|---|---|---|
| Perilaku Rules Music Room di Firestore sungguhan | **BLOCKED** | Emulator Firestore butuh Java + unduhan JAR; egress lingkungan kerja ini terbatas pada registry paket. Yang sudah dilakukan: pemeriksaan statis lengkap (`tests/music-room.test.py`, 54 kasus). **Jangan anggap teruji sampai Anda mencobanya di staging.** |
| Spotify Embed pada perangkat nyata (Android/iOS) | **BLOCKED** | Tidak ada perangkat di lingkungan ini. Perilaku pratinjau 30 detik vs lagu penuh adalah ketentuan Spotify dan belum diverifikasi di perangkat Anda. |
| Pencarian lagu ke Spotify sungguhan | **BLOCKED** | Egress ke `api.spotify.com` diblokir di lingkungan ini. Seluruh 24 kasus uji memakai jaringan tiruan. |
| Lapisan penyegaran Terminal dengan provider sungguhan | **BLOCKED** | Egress ke provider market data diblokir (sama dengan L-3 pada P2). Logika cache/backoff/visibilitas diuji lewat pembacaan kode dan pemeriksaan sintaks, bukan panggilan nyata. |
| Sinkronisasi dua perangkat | **BLOCKED** | Butuh dua perangkat dan dua akun member sungguhan. |
