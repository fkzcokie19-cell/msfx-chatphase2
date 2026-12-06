# DEPLOYMENT — MSFX Terminal Pro2

Perubahan mendasar dari sebelumnya: terminal ini **tidak bisa lagi di-deploy
sebagai drag-and-drop satu file HTML**. Frontend memanggil Netlify Functions, dan
function hanya ikut ter-deploy kalau Anda mengunggah **seluruh folder project**.

Justru inilah penyebab modul forex, FedWatch, dan kalender makro tidak pernah
terisi sebelumnya: frontend memanggil `/.netlify/functions/quote`, `/fedwatch`,
dan `/intelfeed`, tapi ketiga function itu tidak pernah ada di deployment.

---

## Struktur yang di-deploy

```
msfx-terminal-pro2/
├── index.html                  ← frontend (satu file, 1,18 MB)
├── netlify.toml                ← build config, redirects, security headers
├── netlify/functions/
│   ├── _lib/{http,cache,respond}.js
│   ├── quote.js                ← Twelve Data (forex/metal/indeks)
│   ├── cryptoquote.js          ← Finnhub (crypto)
│   ├── news.js                 ← Finnhub + Google News RSS
│   ├── intelfeed.js            ← FRED + ECB
│   ├── fedwatch.js             ← jadwal FOMC + target rate
│   └── health.js               ← diagnostik konfigurasi
├── firestore.rules             ← deploy terpisah ke Firebase
├── firestore.indexes.json
├── firebase.json
├── .env.example
├── package.json
├── docs/                       ← dokumentasi (boleh ikut, tidak wajib)
├── tests/                      ← suite pengujian (boleh ikut, tidak wajib)
└── backup/index.BASELINE-original.html   ← file asli untuk rollback
```

---

## LANGKAH 1 — Siapkan API key (±10 menit)

| Key | Tempat ambil | Biaya |
|---|---|---|
| `FIREBASE_PROJECT_ID` | Firebase Console → Project settings → Project ID. **Harus sama dengan `projectId` di `index.html`** | — |
| `TWELVE_DATA_API_KEY` | <https://twelvedata.com> → Dashboard → API Keys | Gratis |
| `FINNHUB_API_KEY` | <https://finnhub.io/dashboard> — **buat BARU, jangan pakai yang lama** | Gratis |
| `FRED_API_KEY` | <https://fredaccount.stlouisfed.org/apikeys> | Gratis |

Detail tiap variabel: `ENV_VARS.md`.

---

## LANGKAH 2 — Deploy Firestore Rules (lakukan SEBELUM frontend)

Urutannya penting. Rules baru memindahkan token Telegram dan mengunci
`isAdmin`; kalau frontend baru jalan sebelum Rules terpasang, penulisan ke
`users/{uid}/private/settings` dan `members/{uid}` bisa ditolak.

```bash
npm install -g firebase-tools        # sekali saja
firebase login
firebase deploy --only firestore:rules,firestore:indexes --project msfx-terminal-pro2
```

Alternatif tanpa CLI: Firebase Console → Firestore Database → **Rules** → tempel
isi `firestore.rules` → **Publish**. Lalu buat index dari
`firestore.indexes.json` di tab **Indexes** (satu composite index:
`content_research` → `published ASC, publishedAt DESC`).

**Sebelum deploy Rules, jalankan dulu ujinya** — lihat `TESTING.md` §A.
Rules ini belum pernah dijalankan di emulator (lihat `LIMITATIONS.md` §L-9).

---

## LANGKAH 3 — Siapkan akun admin & membership

`isAdmin` **sengaja tidak bisa ditulis dari aplikasi**, termasuk oleh admin.
Jadi admin pertama harus dibuat manual:

1. Daftar normal lewat halaman register terminal.
2. Firebase Console → Firestore → koleksi `users` → cari dokumen UID Anda.
3. Tambah/ubah field `isAdmin` (boolean) → `true`.
4. Reload terminal. Menu **Admin** muncul.

Untuk menambah admin berikutnya, ulangi langkah yang sama. Ini disengaja: tidak
ada jalur dari dalam aplikasi untuk mengangkat admin baru.

### Membership (member / premium / vip)

Sejak v2.2 **semua akun baru adalah `member`** dan AI Auto Signal Feed
terkunci. Ini memperbaiki temuan audit `isPremiumUser(){ return true; }` yang
dulu memberi akses penuh ke semua orang.

Menaikkan membership: Firestore → `users/{uid}` → field `role` →
`premium` atau `vip`. Berlaku dalam ≤60 detik.

Admin juga bisa melakukannya dari aplikasi untuk pengguna lain (tidak untuk
dirinya sendiri, dan tidak bisa mengangkat ke `admin`). Cara ketiga —
custom claim lewat Admin SDK — ada di `ROLE_SYSTEM.md` §4.

---

## LANGKAH 4 — Deploy frontend + functions

### Opsi A — Netlify CLI (paling cepat)

```bash
npm install -g netlify-cli
cd msfx-terminal-pro2

netlify login
netlify init                     # atau: netlify link  (kalau situsnya sudah ada)

# Environment variables
netlify env:set FIREBASE_PROJECT_ID "..."   # WAJIB — tanpa ini semua endpoint data 401
netlify env:set TWELVE_DATA_API_KEY "..."
netlify env:set FINNHUB_API_KEY "..."
netlify env:set FRED_API_KEY "..."
# opsional:
netlify env:set ALLOWED_ORIGINS "https://<situs-anda>.netlify.app"

netlify deploy --prod
```

### Opsi B — Git (direkomendasikan untuk jangka panjang)

Riwayat commit = rollback yang rapi, dan Netlify punya Deploy Preview per
perubahan.

```bash
cd msfx-terminal-pro2
git init && git add -A && git commit -m "MSFX Terminal Pro2 v2.1 — security, live data, Firestore Rules"
git remote add origin git@github.com:<akun>/msfx-terminal-pro2.git
git push -u origin main
```
Netlify → *Add new site* → *Import an existing project* → pilih repo.
Build command: **kosongkan**. Publish directory: `.`. Functions directory:
`netlify/functions` (sudah tertulis di `netlify.toml`).
Lalu isi Environment variables lewat UI.

> **Pastikan `.env` tidak ikut ter-commit.** `.gitignore` sudah menanganinya,
> tapi periksa dengan `git status` sebelum push pertama.

### Opsi C — Drag-and-drop

Masih bisa, **tapi harus seluruh folder**, bukan hanya `index.html`. Netlify
akan membaca `netlify.toml` dan memasang function. Env var tetap harus diisi
lewat UI, lalu **deploy ulang** agar terbaca.

> **Catatan limit Netlify (dari pengalaman MSFX Chat):** setiap drag-and-drop
> membuat deploy baru yang menumpuk. Opsi B (Git) jauh lebih hemat kuota deploy.

---

## LANGKAH 5 — Verifikasi (±10 menit, jangan dilewati)

```bash
SITE=https://<situs-anda>.netlify.app

# 1. Konfigurasi
curl -s $SITE/.netlify/functions/health | jq
#    → ready: true, missingRequired: []

# 2. Semua provider + kontrak + kebocoran secret
node tests/integration/providers.js $SITE
```

Lalu di browser:

| Cek | Yang harus terlihat |
|---|---|
| Console DevTools | Tidak ada error merah selain CDN yang diblokir adblock |
| Badge status kanan atas | `LIVE` setelah ±1 menit (bukan `DATA OFFLINE` terus) |
| Halaman **Fundamental** | KPI terisi; Fed Outlook berlabel `RATE PATH PROXY`; panel Implied Probability berbunyi **NOT AVAILABLE** |
| Tab FedWatch | Ada kartu **"2029 & 2030 — BELUM DIPUBLIKASIKAN FED"** |
| Halaman **War Room** | Panel Buyer vs Seller tampil. Awalnya `INSUFFICIENT DATA` — **ini benar**; butuh ≥2 timeframe dengan ≥4 sampel (±5 menit terminal terbuka) |
| Halaman **Settings** | Simpan token Telegram → Firestore: dokumen masuk ke `users/{uid}/private/settings`, **bukan** `users/{uid}` |
| Settings → **Diagnostik Sistem** | Semua baris hijau. Kalau "Verifikasi token di backend" merah atau "FIREBASE_PROJECT_ID di server" kosong, perbaiki dulu sebelum lanjut |
| Akun `member` | Kartu sidebar berbunyi **Member**, AI Auto Signal **terkunci**, dan sinyalnya tidak ada di DOM (cek Inspect Element) |
| Login user biasa | Menu **Admin** tidak muncul |
| **View Source** | Tidak ada string `d8vv4e1r…` dan tidak ada `token=` berisi nilai |

Terakhir, perbarui `MODULE_STATUS.md`: ubah `LIVE (PENDING VERIFY)` menjadi
`LIVE VERIFIED` hanya untuk yang benar-benar lulus di langkah ini.

---

## LANGKAH 6 — Migrasi data (sekali saja)

### a. Isi koleksi `members` untuk akun lama

Akun yang dibuat sebelum versi ini belum punya entri direktori, jadi tidak
muncul di daftar member Community. Terminal menanganinya otomatis:
`ensureMemberDirectoryEntry()` menulis entri saat user login berikutnya.

Jadi: **tidak ada tindakan manual** — daftar member akan terisi sendiri seiring
member login. Kalau ingin langsung lengkap, jalankan skrip Admin SDK yang
menyalin `name` dari tiap `users/{uid}` ke `members/{uid}`.

### b. Bersihkan token Telegram lama

Lihat `KEY_ROTATION.md` §4. **Ini penting** — token lama masih tersimpan di
`users/{uid}` dan pernah terbaca oleh sesama user.

---

## Pemeliharaan berkala

| Kapan | Apa |
|---|---|
| Saat Fed merilis kalender FOMC baru | Perbarui `FOMC_CALENDAR` di `netlify/functions/fedwatch.js` **dan** `FOMC_MEETINGS` di `index.html` (dua tempat) |
| Setiap 6 bulan | Rotasi key — `KEY_ROTATION.md` |
| Sebelum tiap deploy | `npm test && node tests/unit/secret-scan.js` |
| Kalau menambah provider/CDN baru | Tambahkan host-nya ke CSP di `netlify.toml`, atau browser akan memblokirnya |
| Kalau kuota Twelve Data sering habis | Naikkan TTL di `quote.js` (`ttlFor()`) atau perlambat rotasi di `index.html` (`setInterval(updateNextForexQuote, …)`) |

## Kalau ada yang tidak jalan

| Gejala | Penyebab paling mungkin |
|---|---|
| Semua function 404 | Folder tidak ikut ter-deploy — unggah seluruh project, bukan hanya `index.html` |
| `health` → `ready:false` | Env var belum diisi, **atau** sudah diisi tapi belum deploy ulang |
| Login berhasil tapi SEMUA data kosong | `FIREBASE_PROJECT_ID` belum diisi atau tidak sama dengan `projectId` di `index.html` → setiap token ditolak 401. Cek Settings → Diagnostik Sistem |
| Semua akun jadi "Member" setelah upgrade | Memang perilaku baru v2.2. Naikkan `role` di Firestore — `ROLE_SYSTEM.md` §4 |
| Kartu akun berbunyi "BELUM TERVERIFIKASI" | `/entitlement` tidak terjangkau. Fitur berbayar sengaja ditutup (fail closed) sampai verifikasi berhasil |
| Harga forex kosong, crypto jalan | `TWELVE_DATA_API_KEY` salah, atau kuota 800/hari habis |
| SPX/NDX/VIX selalu OFFLINE | Normal di free tier Twelve Data — butuh plan berbayar |
| Makro kosong, `errors.releases` menyebut FRED | `FRED_API_KEY` belum diisi |
| Login gagal `auth/unauthorized-domain` | Tambahkan domain di Firebase Auth → Authorized domains |
| `permission-denied` di console | Rules bekerja sebagaimana mestinya. Cek `firestore.rules` untuk koleksi yang disebut |
| War Room terus `INSUFFICIENT DATA` | Butuh ≥2 timeframe dengan ≥4 sampel. Sampel diambil ±1x/menit **selama tab terbuka** |
