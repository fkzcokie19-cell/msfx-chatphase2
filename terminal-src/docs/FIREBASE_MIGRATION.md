# MIGRASI KE FIREBASE PROJECT BARU — STATUS: ✅ KODE SUDAH DIGANTI, ⏳ MENUNGGU VERIFIKASI

## Ringkasan

Config Web App project resmi Terminal (`msfx-terminal-pro2`) sudah diberikan
Founder dan **sudah dipasang di kode** pada v2.5.0. Nilainya disalin persis,
tidak ada field yang ditebak atau dilengkapi sendiri.

Yang **belum** bisa saya pastikan dari sini — dan karena itu belum boleh
disebut berhasil:

| Hal | Status | Kenapa |
|---|---|---|
| Config terpasang di kode | ✅ selesai | Terverifikasi di uji otomatis |
| Email/Password aktif di project baru | ⏳ belum diverifikasi | Hanya bisa dicek di Firebase Console |
| Firestore Database sudah dibuat | ⏳ belum diverifikasi | Idem |
| Rules ter-deploy ke project baru | ⏳ belum | Deploy manual — tidak dilakukan otomatis |
| `FIREBASE_PROJECT_ID` di Netlify | ⏳ belum diverifikasi | Env var di dashboard Netlify |
| Registrasi & login sungguhan | ⏳ **belum diuji** | Butuh jaringan ke Firebase; lihat §Pengujian |

**Mengganti config TIDAK sama dengan registrasi berhasil.** Lihat bagian
"Pengujian registrasi" di bawah sebelum menyatakan apa pun selesai.

---

## Nilai yang dipasang

```js
const MSFX_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBQesR3PV-L0KoA1tb9m73-8nHczK19gZw",
  authDomain: "msfx-terminal-pro2.firebaseapp.com",
  projectId: "msfx-terminal-pro2",
  storageBucket: "msfx-terminal-pro2.firebasestorage.app",
  messagingSenderId: "313548552731",
  appId: "1:313548552731:web:d7f7fb5f74820d056616be"
};
```

`measurementId` **tidak ada** di config yang diberikan (Google Analytics
belum diaktifkan untuk project ini). Field itu sengaja dikosongkan, bukan
diisi nilai lama atau tebakan. Akibatnya `firebase.analytics()` tidak aktif —
sudah dibungkus try/catch dan tidak fatal untuk fungsi apa pun.

**Config ini bukan rahasia.** Firebase Web config memang dirancang untuk
dikirim ke setiap browser; ia mengidentifikasi project, bukan
mengautentikasi siapa pun. Yang melindungi data adalah Firestore Rules +
pembatasan HTTP referrer di Google Cloud Console. Yang tidak boleh masuk ke
HTML adalah service account JSON / private key — dan itu tidak ada di sini.

---

## Project lama tidak disentuh

`msfx-terminal-corp` **tidak dihapus, tidak diubah, tidak dibaca**. Datanya
tetap utuh di Google. Yang berubah hanya ke mana Terminal menunjuk.
Konfigurasi lama masih tersimpan apa adanya di
`backup/index.BASELINE-original.html` untuk rollback.

Firebase **MSFX Private Chat Community** juga tidak disentuh sama sekali.

---

## Tempat yang harus diubah (sudah dipetakan seluruhnya)

Konfigurasi sudah saya sentralisasi, jadi perubahannya minimal:

| # | File | Apa yang diubah | Catatan |
|---|---|---|---|
| # | File | Apa yang diubah | Status |
|---|---|---|---|
| 1 | `index.html` | objek `MSFX_FIREBASE_CONFIG` | ✅ selesai |
| 2 | `index.html` | `MSFX_FIREBASE_IS_LEGACY_PROJECT = false` | ✅ selesai |
| 3 | **Netlify env** | `FIREBASE_PROJECT_ID` = `msfx-terminal-pro2` | ⏳ **harus Anda set sendiri** |
| 4 | `package.json` | `--project` pada `test:rules` & `rules:deploy` | ✅ selesai |
| 5 | `tests/rules/run.js` | `PROJECT_ID` | ✅ selesai |
| 6 | `firestore.rules` | komentar kepala (logika TIDAK diubah) | ✅ selesai |
| 7 | `docs/*.md`, `README.md` | sebutan project | ✅ selesai |
| 8 | `backup/index.BASELINE-original.html` | **sengaja TIDAK diubah** | baseline rollback |

> **Nomor 3 adalah yang paling sering terlewat.** Kalau `FIREBASE_PROJECT_ID`
> di Netlify masih project lama sementara frontend sudah project baru, setiap
> ID token akan ditolak karena `aud` tidak cocok — dan **seluruh endpoint data
> membalas 401**. Gejalanya: login berhasil, tapi semua harga dan modul makro
> kosong. Panel Diagnostik Sistem akan menunjukkan ini.

Setelah diganti, jalankan:

```bash
node tests/unit/syntax-check.js
node tests/integration/browser.js
curl -s https://<situs>/.netlify/functions/health | jq '.auth'
```

---

## Urutan migrasi yang disarankan

Jangan lakukan semuanya sekaligus di produksi. Urutan ini membuat setiap
langkah bisa dibatalkan.

### Tahap 1 — Siapkan project baru (tanpa menyentuh produksi)

1. Firebase Console → project baru → **Authentication** → aktifkan Email/Password.
2. **Firestore Database** → Create database → **Production mode** → pilih region
   (`asia-southeast2` Jakarta kalau mayoritas member di Indonesia).
3. Deploy Rules & index ke project baru:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes --project <project-baru>
   ```
4. **Authentication → Settings → Authorized domains**: tambahkan domain Netlify Anda.

### Tahap 2 — Uji di URL preview, bukan produksi

1. Ganti `MSFX_FIREBASE_CONFIG` di salinan lokal.
2. `netlify deploy` (tanpa `--prod`) → dapat URL preview.
3. Di Netlify, set `FIREBASE_PROJECT_ID` untuk konteks deploy-preview.
4. Daftar akun uji, set `isAdmin:true` lewat Console, periksa:
   - login berhasil;
   - Settings → Diagnostik Sistem semua hijau;
   - harga & makro terisi (berarti token diterima backend);
   - Member biasa: AI Auto Signal terkunci.

### Tahap 3 — Potong ke produksi

1. Set `FIREBASE_PROJECT_ID` produksi.
2. Deploy frontend produksi.
3. Umumkan ke member: **akun lama tidak otomatis pindah** (lihat di bawah).

---

## Data lama: backup dulu, jangan hapus

**Tidak ada data atau akun yang saya hapus**, dan tidak ada yang akan terhapus
otomatis oleh langkah mana pun di atas. Project lama tetap utuh.

### Backup sebelum apa pun

```bash
# Firestore — ekspor ke Cloud Storage (butuh gcloud + billing aktif)
gcloud config set project msfx-terminal-corp
gcloud firestore export gs://<bucket-anda>/backup-$(date +%Y%m%d)

# Daftar akun Authentication
firebase auth:export users-backup.json --project msfx-terminal-corp
```

Simpan `users-backup.json` di tempat aman. **Jangan commit ke repository** —
file itu berisi hash password.

### Memindahkan akun (opsional)

```bash
firebase auth:import users-backup.json \
  --hash-algo=SCRYPT \
  --hash-key=<dari project settings lama> \
  --salt-separator=<dari project settings lama> \
  --rounds=8 --mem-cost=14 \
  --project <project-baru>
```

Parameter hash ada di **Authentication → Users → ⋮ → Password hash parameters**
pada project lama. Tanpa parameter yang persis, password lama tidak akan cocok
dan semua member harus reset password.

**Alternatif yang lebih sederhana dan lebih bersih:** biarkan member mendaftar
ulang. Jumlah member Terminal masih terkendali, dan ini sekaligus membersihkan
akun uji. Pilihan ada di Anda — saya tidak memutuskannya.

### Memindahkan data Firestore (opsional)

Koleksi yang dipakai aplikasi:

| Koleksi | Isi | Perlu dipindah? |
|---|---|---|
| `users/{uid}` | profil, role, isAdmin, disabled | Ya, kalau akun dipindahkan |
| `users/{uid}/private/settings` | token Telegram | **Jangan dipindahkan.** Lihat `KEY_ROTATION.md` §4 — token ini pernah terbaca sesama user dan harus dibuat ulang |
| `users/{uid}/journal` | riwayat trade | Ya — ini data berharga milik member |
| `users/{uid}/portfolio/main` | saldo & posisi | Ya |
| `users/{uid}/alerts/main` | price alert | Opsional |
| `members/{uid}` | direktori nama | Tidak perlu — terisi otomatis saat member login |
| `community_chat` | chat komunitas | Opsional |
| `news_events` | countdown event | Dibuat ulang admin, cepat |
| `content_research` | artikel Research Desk | Ya, kalau sudah ada isinya |

### Reset terkontrol (kalau Anda memilih mulai bersih)

**Jangan dijalankan tanpa backup di atas.** Dan jangan dijalankan oleh saya —
ini keputusan dan tindakan pemilik data.

1. Verifikasi backup bisa dibuka dan isinya lengkap.
2. Firebase Console → Firestore → hapus koleksi per koleksi (**bukan** hapus project).
3. Authentication → hapus akun uji saja, pertahankan akun asli.
4. Daftarkan ulang akun admin, set `isAdmin:true`.
5. Jalankan `node tests/integration/providers.js <situs>`.

---

## Setelah migrasi — jangan lupa

- [ ] Batasi Firebase Web API key **project baru** per domain
      (Google Cloud Console → Credentials → HTTP referrers) — `KEY_ROTATION.md` §2
- [ ] Tambahkan domain Netlify ke **Authorized domains** project baru
- [ ] Buat ulang akun admin (`isAdmin:true`) — tidak ada jalur dari dalam aplikasi
- [ ] Minta member mengisi ulang token Telegram
- [ ] Perbarui `AUDIT.md`, `DEPLOYMENT.md`, `KEY_ROTATION.md` yang menyebut project lama
- [ ] **Jangan hapus project lama** sampai project baru berjalan stabil minimal satu minggu

---

# PENGUJIAN REGISTRASI & PENYIMPANAN DATA

> **Bagian ini belum dikerjakan dan tidak bisa saya kerjakan dari sini.**
> Seluruh host Firebase membalas `000` dari lingkungan kerja saya:
> `identitytoolkit.googleapis.com`, `firestore.googleapis.com`,
> `securetoken.googleapis.com`, `www.gstatic.com`.
> Artinya saya **tidak pernah** membuat akun di `msfx-terminal-pro2`, dan
> tidak boleh ada yang menyimpulkan registrasi berhasil hanya karena
> konfigurasi sudah diganti dan tes otomatis hijau.

## Prasyarat — kerjakan di Firebase Console SEBELUM menguji

| # | Hal | Di mana | Kalau terlewat |
|---|---|---|---|
| 1 | Aktifkan **Email/Password** | Authentication → Sign-in method | Registrasi gagal `auth/operation-not-allowed` |
| 2 | Buat **Firestore Database** | Firestore Database → Create database | Profil gagal disimpan, `unavailable` / `not-found` |
| 3 | Deploy **Rules** ke project baru | `npm run rules:deploy` | Semua tulis ditolak `permission-denied` |
| 4 | Tambah **domain Netlify** ke authorized domains | Authentication → Settings → Authorized domains | Registrasi gagal `auth/unauthorized-domain` |
| 5 | Set env Netlify `FIREBASE_PROJECT_ID=msfx-terminal-pro2` | Netlify → Site settings → Environment variables | Login sukses tapi **semua data 401** |

Nomor 5 adalah yang paling menipu: tidak ada pesan error di layar login.

## Uji 1 — Registrasi akun baru

1. Buka situs, pilih **Daftar**.
2. Isi nama, email yang belum pernah dipakai, kata sandi ≥6 karakter.
3. Kirim.

| Hasil | Arti |
|---|---|
| Masuk ke terminal | Auth **dan** Firestore bekerja |
| `auth/operation-not-allowed` | Prasyarat 1 belum dikerjakan |
| `auth/unauthorized-domain` | Prasyarat 4 belum dikerjakan |
| `auth/invalid-api-key` | Config salah salin — jalankan `node tests/unit/firebase-config.js` |
| Login lolos tapi muncul error menyimpan profil | Prasyarat 2 atau 3 belum dikerjakan |

**Verifikasi di Console** (jangan hanya percaya layar):
- Authentication → Users: akun baru muncul dengan UID.
- Firestore → Data → `users/{uid}`: ada dokumen berisi
  `name`, `email`, `createdAt`, `isAdmin:false`, `disabled:false`, `role:'member'`.
- Firestore → `members/{uid}`: ada dokumen berisi `name` + `joinedAt`.

Kalau akun muncul di Authentication tetapi dokumen `users/{uid}` **tidak
ada**, berarti Auth berhasil dan Firestore gagal — hampir selalu karena
Rules belum di-deploy (prasyarat 3). **Jangan membuat dokumen itu manual
lewat Console.** Itu menutupi kegagalan dan membuat pengguna berikutnya
mengalami hal yang sama tanpa ada yang tahu.

## Uji 2 — Login ulang

Keluar, lalu masuk dengan akun yang sama. Harus langsung masuk tanpa
membuat dokumen baru.

## Uji 3 — Konsistensi project browser vs server

Buka **Settings → Diagnostik Sistem**. Baris yang harus dibaca:

| Baris | Nilai yang benar |
|---|---|
| Firebase project (browser) | `msfx-terminal-pro2` (hijau) |
| Firebase project (server) | `msfx-terminal-pro2 · cocok` (hijau) |
| Role akun (dari server) | terisi, bukan "BELUM TERVERIFIKASI" |

Kalau muncul baris merah **⚠ PROJECT TIDAK COCOK**, env var Netlify masih
menunjuk project lama — perbaiki lalu deploy ulang. Pemeriksaan ini
ditambahkan justru karena kegagalan tersebut tidak memberi gejala lain
selain terminal yang kosong.

## Uji 4 — Penyimpanan data pengguna

| Fitur | Cara uji | Dokumen yang harus muncul |
|---|---|---|
| Trading Journal | Tambah satu trade | `users/{uid}/journal/{id}` |
| Portfolio | Ubah saldo | `users/{uid}/portfolio/main` |
| Price alert | Buat satu alert | `users/{uid}/alerts/main` |
| Telegram settings | Simpan bot token | `users/{uid}/private/settings` |
| Community chat | Kirim satu pesan | `community_chat/{id}` |

Catatan Rules: `users/{uid}/private/**` hanya bisa dibaca pemiliknya —
admin pun tidak. Itu disengaja, karena di situ bot token Telegram disimpan.

## Uji 5 — Akun admin pertama

Rules **melarang** siapa pun mengangkat diri jadi admin dari aplikasi
(`isAdmin` terkunci untuk semua penulisan client). Jadi admin pertama harus
dibuat manual: Firestore Console → `users/{uid}` → tambah field
`isAdmin` (boolean) `true`. Lihat `docs/ROLE_SYSTEM.md`.

## Yang harus dilaporkan balik

Supaya saya bisa menindaklanjuti dengan tepat, kirimkan:

1. Hasil Uji 1–5 (lulus / gagal / pesan errornya).
2. Isi baris **Firebase project (server)** di panel diagnostik.
3. Kalau ada kegagalan: kode error persis dari console browser
   (mis. `auth/...` atau `permission-denied`), bukan ringkasannya.
