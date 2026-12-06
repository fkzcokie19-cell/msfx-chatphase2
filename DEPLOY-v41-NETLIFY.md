# Panduan deploy Netlify — v41

## 1. Apa yang di-upload
Folder **isi** ZIP v41 (yang langsung berisi `index.html`, `netlify.toml`, folder `netlify/` dan `game/`). Bukan folder induknya, bukan file ZIP-nya. Tidak ada perintah build (`netlify.toml` tidak memiliki build command/publish). Functions berada di `netlify/functions` (`[functions] directory = "netlify/functions"`), pustaka bersama di `netlify/lib`.

## 2. Cara deploy yang menerbitkan Functions
Fungsi Netlify hanya muncul bila Netlify memproses folder `netlify/functions` saat deploy.
- **Disarankan: Git** — taruh isi v41 di repo (GitHub/GitLab) yang terhubung ke situs; Base directory kosong, Publish directory kosong/`.`, Build command kosong. Netlify mendeteksi dan membangun Functions sendiri.
- **Atau Netlify CLI** — dari root project: `npm i -g netlify-cli`, `netlify login`, `netlify link`, lalu `netlify deploy --prod` (membaca `netlify.toml`; bila perlu tambahkan `--dir=. --functions=netlify/functions`).
- **Drag-and-drop (Netlify Drop) / unggah folder**: **terbukti berhasil menerbitkan Functions** pada situs `msfxchatcenter` (15 Okt 2026): dashboard Netlify (Cloud compute → Functions) menampilkan "7 functions actively running in production" (`ai`, `news`, `news-tick` terjadwal, `points`, `push`, `recruit`, `turn`), dan `GET /.netlify/functions/news` menjawab `{"error":"POST only"}`. (Bukti dari tangkapan layar pengguna; bukan hasil uji saya.) Dugaan forum "hanya Git/CLI" dengan demikian tidak berlaku untuk kasus ini. Jika sebuah situs lain menunjukkan SEMUA fungsi 404, barulah beralih ke Git/CLI.
- Environment variables (Site configuration → Environment variables): `FIREBASE_SERVICE_ACCOUNT` wajib untuk News/points/push/recruit. Opsional News: `CALENDAR_URL`, `TWELVEDATA_KEY`, `FRED_API_KEY`, `BLS_API_KEY`. Jangan menaruh nilainya di ZIP. **Perubahan variabel baru berlaku untuk deploy berikutnya.** Situs baru tidak mewarisi variabel situs lama, dan domain baru perlu didaftarkan di Firebase → Authentication → Settings → Authorized domains.

## 3. Verifikasi setelah deploy (urut)
1. Buka `https://msfxchatcenter.netlify.app/version.json` → harus `"version":"v41"`. Jika tidak, yang tayang bukan v41 (deploy gagal/cache).
2. Buka `https://msfxchatcenter.netlify.app/deploy-check.html` → baca vonis di atas halaman:
   - **"SEMUA fungsi … tidak terbit"** → masalah cara deploy (bagian 2). Kode room bukan penyebabnya.
   - **"Sebagian fungsi bermasalah: news…"** → pemaketan `netlify/lib` bermasalah; kirim pesan modul yang tampil.
   - **"Semua fungsi terbit dan berjalan"** → lanjut ke langkah 3.
3. Alternatif terminal: `curl -i https://msfxchatcenter.netlify.app/.netlify/functions/news` → harus `405` dan `{"error":"POST only"}`. `404` = tidak terbit.
4. Di dashboard Netlify: Logs/Functions → `news` dan `news-tick` harus terdaftar (news-tick tampil sebagai fungsi terjadwal, tiap 10 menit).
5. Login sebagai **Founder/Admin** lalu buka `https://msfxchatcenter.netlify.app/?aipdiag=1`. Panel kecil muncul di bawah:
   | Tampilan | Arti | Tindakan |
   |---|---|---|
   | `Tahap: access_ok`, `Room aipred … ya` | Berhasil | Room ada di grup DAILY INTELLIGENCE |
   | `Alasan server: audience_off`, `admin: true` | Audiens off; Founder/Admin tetap dapat room untuk mengatur | Buka room → panel audiens |
   | `Alasan server: role_not_permitted` + `Role (versi server): …` | Role di profil tidak persis `FOUNDER`/`ADMIN` (mis. huruf kecil/spasi) | Perbaiki field `role` di Firestore (sama seperti yang diwajibkan Rules) |
   | `Tahap: access_failed`, `HTTP: 404` | Fungsi `news` tidak terbit | Kembali ke bagian 2 |
   | `HTTP: 401` + `invalid token` | Pencarian token Firebase gagal (cek log Netlify `news-diag token_lookup_failed`) | Lihat status HTTP di log |
   | `HTTP: 401` + `email belum terverifikasi` | Email akun belum terverifikasi | Verifikasi email |
   | `HTTP: 500` | Backend gagal. Baca baris `news …` di log fungsi `news`: `fs get 429` = **kuota Firestore (Spark) habis** (lihat Firebase → Usage; reset harian tengah malam waktu Pasifik); `oauth` / error JSON = `FIREBASE_SERVICE_ACCOUNT` salah/hilang; `fs get 403` = izin/proyek salah | Log Netlify: Cloud compute → Functions → `news` → Function log |
6. Log server: Netlify → Functions → `news` → Logs; cari baris `news-diag` (alasan + status HTTP, tanpa token).
7. **Jangan** mengubah audiens ke `all` untuk memaksa room tampil.

## 3b. Temuan nyata 15 Okt 2026 (situs `msfxchatcenter`)
- Panel `?aipdiag=1`: `access_failed`, `HTTP 500`, `server error`, 3 percobaan, room tidak ada.
- Log fungsi `news`: baris `ERROR news fs get 429` berulang (pukul 01.59 WIB).
- Firebase → Penggunaan dan penagihan (proyek Spark): **Membaca 54 ribu dari 50.000/hari (100%)**, menulis 6,2 ribu/20.000, menghapus 2,7 ribu/20.000.
- Kesimpulan terbukti: pada deploy ini kegagalan disebabkan Firestore menolak bacaan (HTTP 429, kuota harian Spark habis), sehingga server menjawab 500 dan klien (sesuai rancangan) tidak menampilkan room. Bukan bug `news.js`, bukan pemaketan `../lib`, bukan `FIREBASE_SERVICE_ACCOUNT` (kunci diproses sebelum pembacaan Firestore).
- Belum terbukti: apakah hilangnya room di situs lama `msfxprivatecommunity` memiliki penyebab sama; apa yang menghabiskan 54 ribu bacaan; dan bahwa room muncul setelah kuota reset (belum diuji).

## 4. Rollback
- Netlify → Deploys → pilih deploy sebelumnya yang baik → **Publish deploy** (mengembalikan situs dan Functions deploy itu), atau deploy ulang ZIP v40/v38.
- Firestore Rules tidak berubah di v41 — tidak perlu rollback rules.
