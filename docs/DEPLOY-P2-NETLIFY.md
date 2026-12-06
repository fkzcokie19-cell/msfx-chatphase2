# PANDUAN DEPLOY NETLIFY — MSFX Ecosystem Phase 2

> **JANGAN deploy langsung ke produksi.** Urutan di dokumen ini sengaja
> menempatkan STAGING lebih dulu, dan menunda deploy Firestore Rules sampai
> alur baru terbukti. Rencana pembatalan: `docs/ROLLBACK-P2.md`.

---

## 0. Apa yang berubah pada topologi deploy

| | Sebelum | Sesudah |
|---|---|---|
| Site Netlify | **dua** (Community, Terminal) | **satu** (Community) |
| Terminal disajikan di | site Terminal sendiri | `/terminal/` pada site Community |
| Function Terminal | `quote`, `news`, … | `tp2-quote`, `tp2-news`, … (di-prefix) |
| Function baru | — | `terminal-session` (identity bridge) |
| Env var provider | di site Terminal | **dipindah** ke site Community |
| Project Firebase | tetap dua | **tetap dua** (tidak ada migrasi akun) |

Site Netlify Terminal yang lama **jangan dihapus** sampai Phase 2 terbukti —
itu bagian dari rencana rollback.

---

## 1. Prasyarat yang harus Anda selesaikan lebih dulu

| # | Tindakan | Dokumen | Status |
|---|---|---|---|
| 1 | Buat service account project `msfx-terminal-pro2` (peran: **Service Account Token Creator** saja) | `docs/ENV-VARS-P2.md` §1 | ⛔ blocker I-1 |
| 2 | Firebase Console `msfx-terminal-pro2`: Authentication → Sign-in method → aktifkan **Custom token** (otomatis aktif) dan **Email/Password** (untuk fallback login lama) | blocker B-3 | ⛔ |
| 3 | Firebase Console `msfx-terminal-pro2`: Firestore Database → **Create database** | blocker B-3 | ⛔ |
| 4 | Firebase Console `msfx-terminal-pro2`: Authentication → Settings → **Authorized domains** → tambahkan domain Netlify Community | blocker B-3 | ⛔ |
| 5 | Rotasi API key Finnhub lama | `terminal-src/docs/KEY_ROTATION.md` §1 | 🔴 blocker B-1 |
| 6 | Setujui matriks role-feature | `docs/ROLE-MATRIX-P2.md` | ⛔ |
| 7 | Jalankan uji emulator Firestore Rules | `terminal-src/docs/RULES_CHECKLIST.md` | ⛔ blocker B-2 |

**Butir 1 adalah penghalang mutlak.** Tanpa service account, bridge membalas
503 dan tidak ada sesi Terminal yang bisa dibuat. Semua yang lain bisa
dikerjakan paralel.

---

## 2. STAGING dulu — wajib

Alat bundel staging sudah diperluas untuk Phase 2: ia mengganti pengenal
Firebase **kedua** project. Kalau hanya Community yang diganti, situs staging
akan menulis ke Firestore **produksi** Terminal — jurnal, portofolio, dan
alert member sungguhan. Alat ini **menolak** membangun bundel tanpa
konfigurasi staging Terminal.

```bash
# 1. Siapkan dua project Firebase STAGING (satu untuk Community, satu untuk Terminal)
cp tools/staging-firebase.example.json staging.json
#    isi staging.json:
#    {
#      "projectId": "...", "apiKey": "...", "authDomain": "...",
#      "storageBucket": "...", "messagingSenderId": "...", "appId": "...",
#      "vapidKey": "...",
#      "terminal": { "projectId": "...", "apiKey": "...", "authDomain": "...",
#                    "storageBucket": "...", "messagingSenderId": "...", "appId": "..." }
#    }

# 2. Bangun bundel
node tools/make-staging-bundle.js --src . --out ../MSFX-STAGING --config staging.json

# 3. Verifikasi otomatis berjalan di akhir dan akan MENGHAPUS folder keluaran
#    kalau masih ada pengenal produksi yang tersisa.
```

Deploy folder `../MSFX-STAGING` **hanya** ke site Netlify staging terpisah,
dengan env var staging (service account staging, project ID staging).
Runbook perangkat: `STAGING-RUNBOOK-v47.1.md`.

---

## 3. Env var di site Community

Daftar lengkap beserta cara mendapatkannya: `docs/ENV-VARS-P2.md`.
Ringkas:

```
TERMINAL_SERVICE_ACCOUNT   = {JSON service account msfx-terminal-pro2}
FIREBASE_PROJECT_ID        = msfx-terminal-pro2
TERMINAL_OPEN_ACCESS       = false              ← WAJIB sebelum rilis
COMMUNITY_PROJECT_ID       = msfx-community     (opsional, default sama)
TWELVE_DATA_API_KEY        = {dipindah dari site Terminal lama}
FINNHUB_API_KEY            = {KEY BARU, bukan yang lama}
FRED_API_KEY               = {dipindah dari site Terminal lama}
FIREBASE_SERVICE_ACCOUNT   → biarkan apa adanya
```

Setelah menyimpan env var, **Trigger deploy** — Netlify tidak menerapkan env
var baru ke function yang sudah ter-deploy tanpa redeploy.

---

## 4. Deploy site Community

Struktur repo sudah siap deploy apa adanya (publish = akar repo).

```bash
# Netlify CLI
netlify deploy --dir . --functions netlify/functions          # pratinjau dulu
netlify deploy --dir . --functions netlify/functions --prod   # setelah pratinjau OK
```

Atau hubungkan repo ke Netlify dan biarkan `netlify.toml` yang mengatur.

**Yang `netlify.toml` lakukan dan perlu Anda ketahui:**

| Aturan | Kenapa |
|---|---|
| `/netlify/*` → 404 **force** | Kode server & kunci jawaban kuis tidak tersaji sebagai file statis |
| `/terminal-src/*` → 404 **force** | Rules, docs, dan tes Terminal tidak tersaji ke publik |
| `/terminal` → `/terminal/index.html` (301) | kenyamanan |
| CSP **hanya** untuk `/terminal/*` | CSP ketat Terminal akan memblokir host yang dipakai Community (TURN `metered.ca` untuk voice call) kalau dipasang ke `/*` |
| `frame-ancestors 'self'` pada `/terminal/*` | Community (origin sama) boleh meng-iframe Terminal; situs lain tidak |
| `/.netlify/functions/*` → `Cache-Control: no-store` | Respons entitlement & sesi tidak boleh tersimpan di cache bersama |
| `[functions."tp2-*"]` + `terminal-session`: `included_files = _lib/**` | modul bersama ikut dibundel |
| scheduler `news-tick` (10 mnt) & `store-expire` (15 mnt) | **tidak diubah** |

---

## 5. Verifikasi setelah deploy — berurutan

### 5.1 Struktur & konfigurasi

```bash
curl -s https://<situs>/.netlify/functions/tp2-health | jq
```
Harus melaporkan `configured: true/false` per env var **tanpa menampilkan
nilainya**, dan `httpPrefix: "tp2-"`.

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<situs>/netlify/functions/push.js      # harus 404
curl -s -o /dev/null -w "%{http_code}\n" https://<situs>/terminal-src/firestore.rules   # harus 404
curl -s -o /dev/null -w "%{http_code}\n" https://<situs>/.netlify/functions/news        # harus 401, BUKAN 404
curl -s -o /dev/null -w "%{http_code}\n" https://<situs>/.netlify/functions/tp2-news    # harus 401, BUKAN 404
```

Dua yang terakhir membuktikan function `news` Community **dan** `tp2-news`
Terminal hidup berdampingan — tidak saling menimpa.

Lalu buka `/deploy-check.html` dan periksa bagian **Pelindung kode server**.

### 5.2 Fitur Community lama (harus tidak berubah)

| Hal | Cara |
|---|---|
| Chat pribadi & room | kirim pesan di room `general`, balas, reaksi, sematkan |
| Voice note | rekam & kirim di room dan di chat pribadi |
| Mention @ | sebut member lain; penerima mendapat notifikasi |
| Push FCM | kirim pesan dari perangkat lain; notifikasi masuk |
| Stories, Members, Store, Game Center, Competition | buka masing-masing |
| AI News Predictor | `/.netlify/functions/news` tetap menjawab |

### 5.3 Navigasi terpadu

| Uji | Harapan |
|---|---|
| Tab **Pribadi** | daftar chat pribadi |
| Tab **Room** | daftar room |
| Tab **Terminal** | panel Terminal |
| Pindah antar tab | tidak ada reload penuh; posisi scroll tab lain tetap |
| Kembali ke Terminal | iframe **tidak** dimuat ulang |

### 5.4 Akses & role (inti Phase 2)

| # | Skenario | Harapan |
|---|---|---|
| 1 | Akun **MEMBER** buka tab Terminal | panel berisi penjelasan; **iframe tidak dimuat** (periksa tab Network: `/terminal/index.html` tidak diminta) |
| 2 | Akun **VIP** buka tab Terminal | Terminal terbuka, AI Auto Signal aktif |
| 3 | Akun **MODERATOR** | Terminal terbuka, AI Auto Signal **terkunci** |
| 4 | Akun **FOUNDER/ADMIN** | Terminal terbuka, panel admin tersedia |
| 5 | **Turunkan role** VIP → MEMBER sambil tab Terminal terbuka | fitur tertutup dalam **≤60 detik**, tanpa logout |
| 6 | Ubah `profiles/{uid}.status` ke `banned` | fitur tertutup ≤60 detik |
| 7 | Buka `/terminal/index.html` **langsung** di tab baru | pesan "hanya dapat dibuka dari dalam MSFX Private Chat Community" — bukan form login |
| 8 | Coba daftar/login di Terminal (lewat console: `handleRegister`) | ditolak dengan pesan yang mengarahkan ke Community |

### 5.5 Terminal: modul data

Chart TradingView, harga forex/metal/index, crypto, news, FedWatch, kalender
makro, AI Signal, jurnal, portofolio. Periksa chip status **CHART SIAP**
(blocker B-7), lalu jalankan:

```bash
node terminal-src/tests/integration/providers.js https://<situs>
```

### 5.6 Perangkat

Android Chrome, iPhone Safari, iPhone WebView (dalam aplikasi), desktop.
Yang paling penting di iPhone: **login Terminal di dalam iframe**, scroll di
dalam iframe, pinch-zoom chart, dan safe-area. Halaman bantu:
`/device-probe.html` (hanya ada di bundel staging).

---

## 6. Firestore Rules — JANGAN otomatis

Dua berkas usulan, **dua project berbeda**, tidak digabung:

```bash
# Community — menambah nilai role PRIORITY saja
#   dasar: firestore.rules produksi saat ini
cp firestore-rules-community-P2-USULAN.txt firestore.rules
firebase deploy --only firestore:rules --project msfx-community

# Terminal — UID berprefix c_, role tidak bisa ditulis aplikasi
cp firestore-rules-terminal-P2-USULAN.txt terminal-src/firestore.rules
firebase deploy --only firestore:rules --project msfx-terminal-pro2
```

> Kalau Anda sudah/akan men-deploy Rules usulan v48 Community, pakai
> `firestore-rules-community-P2-ATAS-v48-USULAN.txt` agar perubahan v48 tidak
> hilang. Jangan deploy keduanya.

**Jangan deploy Rules sebelum uji emulator hijau (blocker B-2).** Tanpa Rules
Terminal yang baru, member jembatan tidak bisa membuat dokumen akunnya dan
jurnal/portofolio akan gagal menulis — gejalanya: Terminal terbuka, data pasar
jalan, tapi menyimpan jurnal selalu gagal.

---

## 7. Catatan: Community belum punya CSP

Itu kondisi yang **sudah ada sebelum** integrasi ini, bukan yang
diperkenalkan di sini. CSP Terminal sengaja di-scope ke `/terminal/*` justru
agar tidak diam-diam memaksakan kebijakan ketat ke Community dan merusak
voice call. Menambahkan CSP untuk Community adalah pekerjaan tersendiri yang
perlu diuji per fitur (TURN, gstatic, unpkg, data: URI foto profil) dan
sebaiknya tidak digabung ke rilis ini.

---

## 8. Urutan rilis yang disarankan

1. Blocker I-1 (service account) + B-3 (Console Terminal) + B-1 (rotasi key)
2. Deploy ke **staging**, jalankan §5 lengkap di sana
3. Uji emulator Rules (B-2) → hijau
4. Deploy Rules ke kedua project
5. Deploy site Community ke produksi dengan `TERMINAL_OPEN_ACCESS=false`
6. Jalankan §5 di produksi
7. Biarkan site Netlify Terminal lama **tetap hidup** minimal 7 hari
8. Setelah stabil: matikan site Terminal lama, lalu baru pertimbangkan
   menghapus kode login mandiri Terminal (`MSFX_BRIDGE.allowStandaloneLogin`)
