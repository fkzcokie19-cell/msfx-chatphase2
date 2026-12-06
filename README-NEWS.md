# MSFX v34 — Room "MSFX AI News Predictor" (mode pengujian internal)

## Rencana & audit singkat
Project = satu `index.html` (Firebase Auth/Firestore) + Netlify Functions. Room non-chat sudah punya pola (`chart`, via `NOMSG`), role dicek server dari `profiles/{uid}.role`. Room baru memakai pola itu: id `aipred`, tanpa koleksi pesan, ditampilkan di grup DAILY INTELLIGENCE.

## File berubah / baru
- `index.html` — patch kecil: data room (NOMSG/ICON/ROOM_META), blok CSS `.aip` (terisolasi), modul JS `AIP`, 4 titik sambung (draw, footer, scroll, init/stop). Tidak ada redesign global.
- `netlify/functions/news.js` (API), `news-tick.js` (scheduler 10 menit, di `netlify.toml`)
- `netlify/lib/` news-engine.js (aturan), news-providers.js (adapter), news-core.js (logika+cache), news-demo.js (DEMO), fsrest.js
- `firestore.rules` → v30 (+ blok appConfig/news*; aturan lain tidak berubah)
- `tests/news.test.js` (46 tes), `README-NEWS.md`

## Cara kerja room & akses (pengujian internal)
- Room TIDAK ada di daftar akun yang tidak berhak (tidak ada perubahan apa pun, termasuk hitungan "LIVE · N ROOMS").
- Server memeriksa tiap permintaan: ID token + email terverifikasi + role dari Firestore + flag `appConfig/aiNews.audience`: `off | internal (FOUNDER, ADMIN) | vip | all`. **Default (dokumen belum ada) = internal.**
- Panel internal (FOUNDER/ADMIN) di dalam room: ubah audiens (tercatat di `adminAudit`), Mode DEMO, refresh kalender. Menonaktifkan = set `off`; room lain tidak terpengaruh.
- Setelah selesai uji: set audiens `vip` atau `all` dari panel. Tidak ada daftar admin/VIP baru.

## ENV Netlify (semua opsional; tanpa env = state "unconfigured", tidak ada angka karangan)
`CALENDAR_URL` (+`CALENDAR_URL_2`, `CALENDAR_KEY`, `CALENDAR_SOURCE`; mendukung placeholder `{FROM}` `{TO}` = tanggal YYYY-MM-DD, mis. FMP: `https://financialmodelingprep.com/stable/economic-calendar?from={FROM}&to={TO}&apikey=KEY_ANDA`, `CALENDAR_SOURCE=FMP`) · `BLS_API_KEY` · `FRED_API_KEY` · `TWELVEDATA_KEY` (sudah dipakai ai.js) · `FIREBASE_SERVICE_ACCOUNT` (sudah ada).
Kalender sengaja TIDAK aktif sebelum Anda mengisi `CALENDAR_URL`, karena ketentuan layanan provider (Finance Calendar API / XOOMAR) belum bisa saya verifikasi. Adapter menerima JSON array `{title,country,date,impact,forecast,previous,actual?}`.

## Deploy / rollback
1. Deploy folder ke Netlify (scheduled function ikut). 2. Tempel `firestore.rules` → uji di Rules Playground → Publish. 3. Isi env. 4. Login Founder/Admin → buka room → Mode DEMO untuk cek tampilan.
Rollback: deploy ulang v33 gabungan + rules v29; data `news*` tidak mengganggu fitur lama.

## Status integrasi API (jujur)
| Sumber | Status |
|---|---|
| Kalender (provider via CALENDAR_URL) | adapter ada, **belum diuji live**, provider belum dipilih |
| FRED jadwal rilis & yield 10Y harian | adapter ada, **belum diuji live** (butuh FRED_API_KEY) |
| BLS actual (NFP, Unemp, AHE, CPI, Core CPI, PPI, Core PPI) | adapter + parsing diuji dengan data tiruan, **belum diuji live** |
| Twelve Data XAU/USD & EUR/USD 1m | adapter ada, **belum diuji live**; ketersediaan interval/histori pada paket gratis belum dipastikan |
| Indikator tanpa sumber actual (PCE, GDP, Retail, ISM, Claims, JOLTS, FOMC) | actual hanya jika provider kalender mengirim `actual`; kalau tidak → "tidak tersedia" |
DEMO dipakai hanya lewat Mode DEMO (internal) dan berlabel ungu di UI.

## Keterbatasan penting
- Probabilitas pre-news & backtest memakai riwayat milik MSFX (forecast vs actual yang tersimpan). Awalnya kosong → "INSUFFICIENT DATA" sampai ≥12 (prediksi) / ≥8 (studi) / ≥10 (backtest) rilis tercatat. Ini disengaja.
- Ambang skenario (`CFG` di news-engine.js) adalah parameter awal, BELUM di-backtest.
- Yield bersifat harian (bukan intraday); USD memakai proxy EUR/USD.
- Horizon kalender mengikuti provider (umumnya 1–2 minggu); FRED menambah tanggal resmi ±75 hari tanpa forecast/jam.
- Catatan: referensi gambar menulis "13:30 UTC" untuk 19:30 WIB; yang benar 12:30 UTC. Dashboard memakai konversi benar (WIB = UTC+7).
- Temuan lama (tidak saya ubah): `TD_KEY` Twelve Data tertanam di index.html (frontend). Sebaiknya diganti dan dicabut/rotasi.
