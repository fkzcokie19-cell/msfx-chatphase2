# ROLLBACK — MSFX Terminal Pro2

Tiga hal bisa di-rollback secara terpisah: **frontend**, **Netlify Functions**,
dan **Firestore Rules**. Yang paling sering dibutuhkan hanya frontend.

---

## Yang disimpan untuk rollback

| File | Isi |
|---|---|
| `backup/index.BASELINE-original.html` | **File asli Anda, byte-per-byte tidak disentuh** (1.169.031 byte, 15.400 baris) |
| `CHANGELOG.md` | Daftar setiap perubahan beserta alasannya |
| Riwayat deploy Netlify | Setiap deploy bisa dipulihkan dari dashboard |

---

## A. Rollback frontend saja (paling cepat, ±2 menit)

Pakai kalau: tampilan rusak, ada halaman error, atau Anda ingin membandingkan
perilaku lama vs baru.

### Lewat dashboard Netlify (tidak perlu akses file)

1. Netlify → situs Anda → **Deploys**
2. Pilih deploy sebelum versi ini
3. **Publish deploy**

Selesai. Netlify langsung menyajikan versi lama.

### Lewat file

```bash
cd msfx-terminal-pro2
cp backup/index.BASELINE-original.html index.html
netlify deploy --prod
```

> **Yang perlu diketahui:** file asli memanggil `/.netlify/functions/quote`,
> `/fedwatch`, `/intelfeed` yang memang tidak pernah ada di deployment lama.
> Jadi setelah rollback, modul forex/FedWatch/kalender akan kosong lagi —
> itu kondisi aslinya, bukan kerusakan baru.
>
> File asli juga memuat API key Finnhub lama di dalamnya. Kalau key itu sudah
> Anda rotasi (dan memang harus), modul crypto & berita akan gagal.
> **Rollback frontend tidak mengembalikan key yang sudah dicabut.**

---

## B. Rollback Netlify Functions saja

Pakai kalau: frontend baru baik-baik saja, tapi ada function yang bermasalah.

Function tidak perlu di-rollback — cukup **nonaktifkan** dengan mengosongkan env
var-nya. Function akan membalas `503 NOT CONFIGURED` dan UI menampilkan
`NOT CONFIGURED`/OFFLINE secara jujur, tanpa error aneh:

```bash
netlify env:unset TWELVE_DATA_API_KEY     # mematikan harga forex/indeks
netlify env:unset FRED_API_KEY            # mematikan makro + FedWatch rate
netlify env:unset FINNHUB_API_KEY         # mematikan crypto + sebagian berita
netlify deploy --prod
```

Terminal tetap jalan; modul terkait menampilkan status tidak tersedia.

Untuk menonaktifkan satu function sepenuhnya, ubah namanya
(mis. `quote.js` → `quote.js.disabled`) lalu deploy ulang. Frontend akan
menerima 404 dan menampilkan OFFLINE — jalur kegagalan itu sudah diuji.

---

## C. Rollback Firestore Rules

**Hati-hati.** Rules lama (atau tidak ada Rules sama sekali) berarti:
- bot token Telegram bisa dibaca semua user yang login,
- user bisa mengangkat dirinya jadi admin,
- siapa pun bisa menghapus event countdown komunitas.

Jangan rollback Rules kecuali benar-benar memblokir operasi yang sah.

### Cara

Firebase Console → Firestore Database → **Rules** → tab **History** →
pilih versi sebelumnya → **Restore**.

Firebase menyimpan riwayat Rules otomatis.

### Lebih baik: perbaiki, jangan rollback

Kalau ada operasi sah yang tertolak, kemungkinan besar penyebabnya salah satu
dari ini:

| Gejala | Penyebab | Perbaikan |
|---|---|---|
| `permission-denied` saat menyimpan Telegram | Frontend lama masih menulis ke `users/{uid}` | Deploy frontend baru (urutan: Rules dulu, frontend menyusul) |
| Daftar member kosong | Koleksi `members` belum terisi | Otomatis terisi saat tiap user login berikutnya (`ensureMemberDirectoryEntry`) |
| Admin tidak bisa membuka halaman Admin | `isAdmin` belum di-set di Firestore | Set manual di Firebase Console — `DEPLOYMENT.md` Langkah 3 |
| Research Desk kosong | Query butuh composite index | Deploy `firestore.indexes.json`, atau buat index dari tautan di pesan error console |

---

## D. Rollback penuh ke kondisi sebelum pengerjaan ini

1. Netlify → Deploys → publish deploy lama **atau** `cp backup/index.BASELINE-original.html index.html && netlify deploy --prod`
2. Firebase Console → Firestore → Rules → History → restore versi sebelumnya
3. Kosongkan env var yang baru ditambahkan (opsional — tidak mengganggu)
4. Kembalikan `FINNHUB_API_KEY` ke key lama **hanya kalau belum dicabut**
   (kalau sudah dicabut, modul crypto & berita tetap mati — ini justru
   pengingat kenapa key itu harus dirotasi)

Kondisi setelah rollback penuh = kondisi awal, **termasuk kembalinya 5 celah
keamanan** yang didokumentasikan di `AUDIT.md` §3.

---

## E. Cara aman menguji sebelum menyentuh produksi

Agar tidak perlu rollback sama sekali:

```bash
# Deploy ke URL preview, bukan produksi
netlify deploy          # tanpa --prod → URL preview acak
```

Uji di URL preview itu dulu. Kalau puas:
```bash
netlify deploy --prod
```

Dengan alur Git, Netlify membuat **Deploy Preview** otomatis untuk setiap
pull request — ini cara paling aman untuk perubahan berikutnya.

---

## F. Sebelum setiap deploy berikutnya

```bash
npm test                          # 50 unit test
node tests/unit/syntax-check.js   # parse index.html
node tests/unit/secret-scan.js    # 0 FATAL
node tests/integration/browser.js # 25 uji browser
```

Keempatnya berjalan tanpa jaringan dan selesai di bawah satu menit. Suite
browser-lah yang menangkap dua bug yang mematikan seluruh aplikasi selama
pengerjaan ini — jangan dilewati.
