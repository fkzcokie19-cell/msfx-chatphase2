# ROTASI API KEY — WAJIB SEBELUM GO-LIVE

## ⚠ Yang mendesak

API key Finnhub ini pernah berada di dalam `index.html` yang disajikan ke
publik:

```
d8vv4e1r…hrm558g        ← disamarkan di dokumen ini; awalan & akhiran
                           sudah cukup untuk mengenalinya di dashboard Finnhub
```

> Nilai utuhnya sengaja **tidak** ditulis di paket ini supaya tidak ikut
> tersebar lewat ZIP/repo. Nilai aslinya masih ada di file lama Anda
> (`backup/index.BASELINE-original.html`) kalau perlu dicocokkan.

Siapa pun yang pernah membuka terminal — termasuk tanpa login — bisa membacanya
lewat **View Source** atau tab **Network** di DevTools. Key ini harus dianggap
**bocor permanen**. Menghapusnya dari file (sudah dilakukan) **tidak membatalkan
key tersebut**; key itu masih aktif sampai Anda mencabutnya di dashboard Finnhub.

Risiko kalau tidak dirotasi: orang lain memakai kuota Anda sampai habis, sehingga
modul crypto dan berita mati pada saat yang tidak bisa Anda prediksi.

---

## 1. Rotasi key Finnhub (lakukan sekarang)

1. Masuk ke <https://finnhub.io/dashboard>.
2. Buat **API key baru**.
3. Netlify → *Site configuration* → *Environment variables* →
   set `FINNHUB_API_KEY` = key baru → **Save**.
4. **Deploy ulang** (env var hanya terbaca saat function dibuild/dijalankan ulang):
   Netlify → *Deploys* → *Trigger deploy* → *Clear cache and deploy site*.
5. Verifikasi key baru bekerja:
   ```bash
   curl -s https://<situs-anda>.netlify.app/.netlify/functions/cryptoquote?symbol=BINANCE:BTCUSDT | jq .ok
   # harus: true
   ```
6. **Baru setelah itu**, hapus/revoke key lama di dashboard Finnhub.
   (Urutannya penting — jangan cabut dulu sebelum key baru terbukti jalan.)
7. Pastikan tidak ada jejak tersisa:
   ```bash
   node tests/unit/secret-scan.js
   # harus: 0 FATAL
   ```

### Kalau key lama sudah terlanjur dipakai orang

Finnhub free tier tidak menampilkan log pemakaian per-IP. Indikasi
penyalahgunaan: HTTP 429 beruntun padahal trafik Anda sendiri rendah. Respons
Anda tetap sama — rotasi, lalu pantau.

---

## 2. Batasi Firebase Web API key (lakukan hari ini juga)

Firebase Web API key (`AIza…`) **bukan** secret dan memang harus ada di
frontend. Tapi tanpa pembatasan, orang lain bisa memakai project Firebase Anda
dari domain mereka sendiri.

1. Google Cloud Console → pilih project **msfx-terminal-pro2** (project resmi Terminal sejak v2.5.0).
2. *APIs & Services* → *Credentials*.
3. Buka **Browser key (auto created by Firebase)**.
4. **Application restrictions** → **HTTP referrers (web sites)**.
5. Tambahkan hanya:
   ```
   https://<situs-anda>.netlify.app/*
   http://localhost:8888/*          ← hanya kalau Anda memakai netlify dev
   ```
6. **API restrictions** → batasi ke: Identity Toolkit API, Token Service API,
   Cloud Firestore API, Firebase Installations API, Firebase Management API.
7. Save. Tunggu ±5 menit lalu uji login di situs produksi.

Lalu: Firebase Console → *Authentication* → *Settings* → **Authorized domains** —
hapus domain yang tidak dipakai lagi.

---

## 3. Key lain

| Key | Pernah terekspos? | Tindakan |
|---|---|---|
| `TWELVE_DATA_API_KEY` | Tidak (belum pernah ada di file) | Buat baru, masukkan ke Netlify env |
| `FRED_API_KEY` | Tidak | Buat baru, masukkan ke Netlify env |
| Alpha Vantage lama | Sudah dihapus di versi sebelumnya | **Tetap revoke** kalau akunnya masih ada — key yang tidak dipakai tapi masih aktif adalah risiko tanpa manfaat |
| Bot token Telegram user | Tidak terekspos ke publik, **tapi** sebelumnya bisa dibaca sesama user yang login | Lihat §4 |

---

## 4. Bot token Telegram milik user (penting)

Sebelum perbaikan ini, token tersimpan di `users/{uid}` — dokumen yang diunduh
**seluruhnya** oleh setiap user yang login. Artinya: siapa pun yang pernah punya
akun di terminal ini berpotensi sudah memegang bot token member lain.

**Yang harus dilakukan:**

1. Setelah deploy, umumkan ke member: **buat ulang bot token lewat @BotFather**
   (`/revoke` → `/token`) dan masukkan ulang di halaman Settings.
   Token baru akan tersimpan di lokasi privat yang benar.
2. Bersihkan token lama yang tertinggal di `users/{uid}`:

   Firebase Console → Firestore → koleksi `users` → untuk setiap dokumen, hapus
   field `telegramBotToken`, `telegramChatId`, `telegramEnabled`.

   Kalau jumlah user banyak, jalankan sekali dari mesin Anda (**jangan**
   commit file service account):

   ```js
   // cleanup-telegram.js  — jalankan lokal, lalu HAPUS file ini & kuncinya
   const admin = require('firebase-admin');
   admin.initializeApp({ credential: admin.credential.cert(require('./sa.json')) });
   const db = admin.firestore();
   (async () => {
     const snap = await db.collection('users').get();
     let n = 0;
     for (const d of snap.docs) {
       const data = d.data();
       if (data.telegramBotToken === undefined &&
           data.telegramChatId === undefined &&
           data.telegramEnabled === undefined) continue;
       await d.ref.update({
         telegramBotToken: admin.firestore.FieldValue.delete(),
         telegramChatId: admin.firestore.FieldValue.delete(),
         telegramEnabled: admin.firestore.FieldValue.delete(),
       });
       n++;
     }
     console.log('dibersihkan:', n);
   })();
   ```

   Setelah selesai: hapus `sa.json` dan cabut service account key itu di
   Google Cloud Console.

---

## 5. Jadwal rotasi rutin

| Key | Interval | Kenapa |
|---|---|---|
| `FINNHUB_API_KEY` | **segera**, lalu tiap 6 bulan | Pernah bocor |
| `TWELVE_DATA_API_KEY` | tiap 6 bulan | Praktik standar |
| `FRED_API_KEY` | tiap 12 bulan | Data publik, risiko rendah |
| Firebase Web API key | tidak perlu dirotasi | Bukan secret — yang penting pembatasan referrer aktif |
| Bot token Telegram user | saat user merasa perlu | Milik user, dikelola sendiri |

Sebelum setiap deploy:

```bash
node tests/unit/secret-scan.js    # harus 0 FATAL
```

## 6. Aturan permanen

- Tidak ada API key, token, atau private key di `index.html`, JavaScript client,
  repository, atau log.
- Semua request yang butuh secret lewat Netlify Function.
- Setiap function proxy punya **allowlist input** dan **rate limit** — tanpa itu,
  function Anda adalah proxy gratis untuk siapa saja dengan kuota Anda.
- `_lib/http.js` meredaksi `token=` / `apikey=` dari semua pesan error sebelum
  masuk log Netlify. Jangan tambahkan `console.log(url)` tanpa redaksi.
