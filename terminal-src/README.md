# MSFX Terminal Pro2 — v2.2.0

Terminal intelligence pasar untuk MSFX. Frontend satu file HTML + Netlify
Functions + Firebase (Auth & Firestore).

> **⚠ BELUM production-ready — 5 blocker masih terbuka.**
> Daftar lengkap beserta tindakannya: **`docs/BLOCKERS.md`**
>
> Tiga yang paling mendesak:
> 1. **Rotasi API key Finnhub** — key lama pernah ada di HTML publik → `docs/KEY_ROTATION.md`
> 2. **Jalankan uji Firestore Rules** — `npm install && npm run test:rules` → `docs/RULES_CHECKLIST.md`
> 3. **Kirim konfigurasi Firebase project baru** — masih memakai project lama → `docs/FIREBASE_MIGRATION.md`

---

## Mulai dari mana

| Kebutuhan | Buka |
|---|---|
| **Apa yang masih menghalangi go-live** | **`docs/BLOCKERS.md`** |
| Apa yang berubah di v2.2 & file mana saja | `docs/CHANGED_FILES.md` |
| Cara kerja role & cara menaikkan membership | `docs/ROLE_SYSTEM.md` |
| Pindah ke Firebase project baru | `docs/FIREBASE_MIGRATION.md` |
| Checklist uji Firestore Rules | `docs/RULES_CHECKLIST.md` |
| Apa saja yang salah di versi lama | `docs/AUDIT.md` |
| Modul mana yang live, proxy, atau belum tersambung | `docs/MODULE_STATUS.md` |
| Cara deploy | `docs/DEPLOYMENT.md` |
| API key apa saja & cara dapatnya | `docs/ENV_VARS.md` |
| Apa yang sudah diuji, apa yang belum | `docs/TEST_RESULTS.md` |
| Apa yang masih belum bisa dipenuhi | `docs/LIMITATIONS.md` |
| Kalau ada yang rusak | `docs/ROLLBACK.md` |
| Daftar perubahan per item | `CHANGELOG.md` |

---

## Deploy singkat

```bash
# 1. Firestore Rules dulu
npm install && npm run test:rules
firebase deploy --only firestore:rules,firestore:indexes --project msfx-terminal-pro2

# 2. Frontend + functions
netlify env:set FIREBASE_PROJECT_ID "..."  # WAJIB — harus sama dengan projectId di index.html
netlify env:set TWELVE_DATA_API_KEY "..."
netlify env:set FINNHUB_API_KEY "..."      # key BARU, bukan yang lama
netlify env:set FRED_API_KEY "..."
netlify deploy --prod

# 3. Verifikasi
curl -s https://<situs>.netlify.app/.netlify/functions/health | jq .ready
node tests/integration/providers.js https://<situs>.netlify.app
```

Langkah lengkap termasuk pembuatan akun admin: `docs/DEPLOYMENT.md`.

> **Tidak bisa lagi drag-and-drop `index.html` saja.** Frontend memanggil
> Netlify Functions — kalau foldernya tidak ikut, modul forex, FedWatch, dan
> kalender makro tidak akan terisi. (Itulah penyebab modul-modul itu kosong
> selama ini.)

---

## Struktur

```
index.html                 frontend (1,18 MB, satu file)
netlify.toml               config, redirect /api/*, security headers + CSP
netlify/functions/
  _lib/http.js             timeout, retry+backoff, redaksi secret
  _lib/cache.js            TTL, request dedup, stale-on-error
  _lib/respond.js          rate limit per IP, CORS, guard
  quote.js                 Twelve Data — forex, metal, indeks
  cryptoquote.js           Finnhub — crypto
  news.js                  Finnhub + Google News RSS (server-side)
  intelfeed.js             FRED (makro resmi) + ECB
  fedwatch.js              jadwal FOMC + Fed target rate
  health.js                diagnostik konfigurasi
firestore.rules            aturan akses — deploy terpisah ke Firebase
tests/                     78 kasus uji yang sudah dijalankan + 60 kasus Rules
docs/                      dokumentasi, screenshot, log uji
backup/                    file asli untuk rollback
```

---

## Pengujian

```bash
npm test                              # 50 unit + 42 role/auth      (tanpa jaringan)
node tests/unit/syntax-check.js       # parse semua <script> inline
node tests/unit/secret-scan.js        # pindai kebocoran secret (termasuk backup/)
node tests/rules/lint.js              # 19 pemeriksaan statis Firestore Rules
node tests/integration/browser.js     # 33 uji browser (Chromium headless)
npm run test:rules                    # 88 uji Rules di emulator  ⛔ BELUM PERNAH JALAN
node tests/integration/providers.js <situs>   # verifikasi provider sungguhan
```

Jalankan empat yang pertama sebelum setiap deploy — semuanya selesai di bawah
satu menit dan tidak butuh jaringan. Suite browser inilah yang menangkap dua bug
yang mematikan seluruh aplikasi selama pengerjaan v2.1.

---

## Prinsip yang dipegang di versi ini

0. **Role diputuskan server, bukan browser.** Frontend hanya merender jawaban
   `/.netlify/functions/entitlement`, yang memverifikasi tanda tangan ID token
   dengan kunci publik Google. Kalau verifikasi gagal, semua fitur berbayar
   tertutup (fail closed).
1. **Tidak ada secret di frontend.** Semua yang butuh API key lewat Netlify Function.
2. **Tidak ada angka yang dikarang.** Kalau data tidak ada, UI menyatakan
   `NOT AVAILABLE` / `DATA INSUFFICIENT` / `NOT CONFIGURED` beserta alasannya —
   bukan nilai pengganti.
3. **Setiap angka membawa status dan sumbernya.**
   `LIVE` / `DELAYED` / `CACHED` / `STALE` / `UNAVAILABLE` / `PROXY` / `MANUAL SNAPSHOT`.
4. **Proxy tidak pernah disebut data asli.** Tekanan beli/jual yang diturunkan
   dari harga disebut `ESTIMATED PRESSURE`, bukan order flow.
5. **Frontend tidak dipercaya.** Role dan kepemilikan data ditegakkan di
   Firestore Rules dan di Netlify Functions; pengecekan di UI hanya untuk
   kenyamanan. Konten premium bahkan tidak ditulis ke DOM saat terkunci —
   overlay yang memburamkan saja bisa dilewati dengan Inspect Element.

---

## Dukungan

- Diagnostik konfigurasi: `https://<situs>/.netlify/functions/health`
- Panel diagnostik dalam aplikasi: halaman **MSFX Intelligence** → bagian bawah
  (tombol salin laporan status semua sumber data)
- Log function: Netlify → **Functions** → pilih function → **Logs**
  (tidak pernah memuat nilai API key)
