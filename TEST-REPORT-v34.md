# Hasil pengujian v34 (dicatat apa adanya)
PASS  — Engine & backend: 46 tes `node tests/news.test.js` (surprise/polaritas, forecast-previous-actual tidak tertukar, pre-news insufficient, snapshot tidak berubah & tanpa backfill, BUY/SELL/WAIT, API timeout/rate-limit/kosong, akses per role, flag, cache, secret tidak bocor di payload)
PASS  — Regresi: 33 tes `tests/points.test.js`
PASS  — Sintaks seluruh script index.html
PASS  — Harness browser (Chromium): room tampil hanya bila server mengizinkan; akun tidak berhak → daftar room tidak berubah; state 403/kosong/error/demo tampil benar; tanpa error konsol; tanpa overflow horizontal di 1219/820/390/360 px
PASS  — Countdown memakai jam server (offset), jam WIB dihitung manual UTC+7
BLOCKED — Kalender/BLS/FRED/Twelve Data live (jaringan dibatasi, belum ada API key/provider)
BLOCKED — Firestore Security Rules (emulator tidak tersedia) → uji di Rules Playground: member get appConfig/aiNews = ALLOW; tulis = DENY; baca/tulis newsSnapshots/newsCache/newsHistory/newsEvals = DENY
NOT TESTED — iPhone Safari asli & Android WebView asli (hanya emulasi viewport Chromium)
NOT TESTED — Alur login Firebase nyata + room di aplikasi penuh (index.html penuh tidak bisa dijalankan tanpa Firebase/CDN); titik sambung diperiksa lewat sintaks & harness
NOT TESTED — Scheduler Netlify di produksi; push notifikasi (tidak diubah)
