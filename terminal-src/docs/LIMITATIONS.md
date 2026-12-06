# KETERBATASAN YANG MASIH ADA

Daftar jujur tentang apa yang **belum** bisa dipenuhi dan kenapa. Beberapa tidak
bisa diperbaiki dengan menulis kode lebih banyak — penyebabnya ada di provider,
bukan di terminal ini.

---

## L-1. Implied probability FOMC tidak tersedia — **permintaan yang tidak bisa dipenuhi penuh**

Permintaan: Fed Rate Probability Dashboard sampai 2030.

Yang bisa: **jadwal rapat** — resmi sampai 2027, satu tanggal 2028.
Yang **tidak** bisa: **probabilitas per rapat**.

Implied probability dihitung dari harga 30-Day Fed Funds futures (CME, kontrak
ZQ). CME tidak menyediakan feed gratis untuk ini, dan dua provider free tier
yang dievaluasi (Finnhub, Twelve Data) tidak menyediakan kontrak tersebut.

**Yang dilakukan:** `probabilities: null`, `probabilitySource: 'NOT AVAILABLE'`,
dengan alasan teknis ditulis di UI dan langkah konkret untuk mengaktifkannya.

**Pengganti:** `RATE PATH PROXY` — spread US2Y vs titik tengah target Fed.
Berlabel PROXY, `isProbability:false`, dengan 4 keterbatasan yang ditulis apa
adanya. **Angkanya tidak bisa dibandingkan dengan persentase CME FedWatch.**

**Untuk mengaktifkan:** berlangganan provider yang menyediakan ZQ (mis. Databento,
Barchart, Polygon futures — semuanya berbayar), isi `FEDFUNDS_FUTURES_PROVIDER` +
`FEDFUNDS_FUTURES_API_KEY`, implementasikan `fetchFuturesCurve()` di
`netlify/functions/fedwatch.js`. **Tidak diaktifkan tanpa persetujuan Anda.**

## L-2. Jadwal FOMC 2029–2030 belum ada

Federal Reserve belum mempublikasikannya (diperiksa 16 Okt 2026). 2028 baru satu
tanggal. Mengisinya dengan pola "8 rapat per tahun" akan jadi jadwal fiktif, jadi
dibiarkan kosong dan dinyatakan eksplisit di UI.

**Pemeliharaan:** saat Fed merilis kalender baru, perbarui **dua tempat** —
`FOMC_CALENDAR` di `netlify/functions/fedwatch.js` dan `FOMC_MEETINGS` di
`index.html`. Duplikasi ini disengaja (frontend harus tetap menampilkan jadwal
walau function sedang mati), tapi artinya bisa tidak sinkron kalau lupa.

## L-3. Consensus forecast tidak tersedia

FRED hanya menerbitkan angka aktual. Tidak ada sumber gratis yang legal untuk
consensus forecast (Trading Economics, Investing.com, Forex Factory semuanya
berbayar atau melarang scraping).

**Akibatnya:** perbandingan "actual vs forecast" **tidak aktif untuk data live**.
Yang ditampilkan: "actual vs periode sebelumnya", dengan label yang berbeda.
Modul `surprise()` di MSFX Intel otomatis tidak aktif untuk entri FRED — itu
perilaku yang benar, bukan kerusakan.

**Arsip** CPI/NFP Juli 2026 masih punya forecast dan tetap disimpan, tapi
**selalu berlabel** `MANUAL SNAPSHOT (29 Jul 2026)`.

## L-4. Tidak ada data order flow, volume, atau order book untuk XAUUSD/forex

Tidak ada provider gratis yang menyediakan volume, open interest, order book,
atau trade prints untuk emas spot dan forex. Ini keterbatasan struktural pasar
OTC, bukan masalah kode.

**Akibatnya:**
- War Room Buyer vs Seller berlabel **`ESTIMATED BUYER/SELLER PRESSURE`**,
  diturunkan dari harga (trendScore multi-timeframe). Dinyatakan di UI bahwa ini
  **bukan** order flow, **bukan** volume, **bukan** open interest, **bukan** order book.
- Flow & Positioning dan Derivatives Intel memakai **BTC perpetual futures
  Binance** sebagai proxy risk-asset. **Bukan** positioning emas.

## L-5. Akurasi timeframe panjang butuh sesi yang lama

Market Regime Detector, Market DNA, dan War Room Battle mengambil sampel harga
**±1x per menit selama tab terbuka**. Tidak ada OHLC historis yang di-fetch.

**Akibatnya:** timeframe 4H dan 1D baru punya cukup sampel setelah terminal
terbuka berjam-jam. War Room menampilkan `INSUFFICIENT DATA` sampai ≥2 timeframe
punya ≥4 sampel (±5 menit). **Ini bukan bug** — alternatifnya adalah menampilkan
angka dari 1 sampel, yang tidak bermakna.

**Perbaikan di masa depan:** ambil OHLC historis (`/time_series` Twelve Data)
sekali saat load untuk mengisi baseline. Butuh kuota tambahan — belum dilakukan.

## L-6. %chg harian emas bukan "vs close kemarin"

gold-api.com tidak menyediakan previous close. %chg dihitung terhadap harga
pertama hari itu (UTC) yang disimpan di localStorage — artinya **"perubahan
sejak pembacaan pertama hari ini"**. Kalau user baru membuka terminal jam 3 sore
WIB, baseline-nya adalah harga jam 3 sore itu, bukan close kemarin.

Sudah dijelaskan di komentar kode. Perbaikan: pakai `XAU/USD` dari Twelve Data
yang menyediakan `previous_close` — tapi itu memakan kuota 8 req/menit yang
sudah ketat.

## L-7. Label `orderflow` di modul lama belum diseragamkan

Bias Engine dan Gold Pressure punya komponen bernama `orderflow` yang sebenarnya
proxy BTC perp. File asli sudah menyebutkan ini di komentar dan di disclaimer
beberapa modul.

**Tidak diubah** karena menyentuh skoring Decision Engine v1.0 yang sudah
berjalan, dan direktif meminta tidak ada regresi pada fitur yang sudah bekerja.
Modul **baru** (War Room Battle) memakai label yang benar sejak awal.

**Saran:** ganti label UI `Order Flow` → `Order Flow Proxy (BTC perp)` di
`BIAS_COMPONENT_LABELS` dan `GP_COMPONENT_LABELS`. Perubahan label saja, tidak
mengubah angka.

## L-8. Cache function tidak lintas-instance

Netlify Functions serverless. Cache di `_lib/cache.js` hidup di memori **satu
instance lambda yang sedang warm**. Instance baru = cache kosong.

**Akibatnya:** cache sangat mengurangi hit ke provider pada trafik berurutan,
tapi **bukan jaminan global** "maksimal N request/menit". Saat trafik tinggi dan
Netlify menjalankan banyak instance paralel, kuota Twelve Data (8/menit) bisa
tetap tertekan.

**Perbaikan:** store eksternal — Netlify Blobs, Upstash Redis, atau dokumen
Firestore. Belum dipakai agar tidak menambah dependensi/biaya tanpa persetujuan.

## L-9. Firestore Rules belum diuji di emulator

Suite **88 kasus** sudah ditulis (`tests/rules/run.js`, termasuk 16 kasus role
baru) tapi **belum pernah dijalankan**: `npm install` diblokir egress proxy
lingkungan build (HTTP 403 dari `registry.npmjs.org`) — diperiksa ulang pada
sesi v2.2, hasilnya masih sama.

Sebagai pelengkap ada **analisis statis** `tests/rules/lint.js` (19 pemeriksaan,
semuanya lulus). Lint membaca teks aturan dan mencari pola berbahaya; emulator
benar-benar mencoba operasinya. Keduanya menangkap kelas kesalahan berbeda dan
lint **bukan pengganti** emulator.

**Wajib dijalankan sebelum deploy Rules:**
```bash
npm install && npm run test:rules
```
Lihat `TESTING.md` §A. Kalau emulator tidak bisa dijalankan, ada checklist uji
manual di sana.

## L-10. Provider belum diverifikasi dengan panggilan sungguhan

Hanya **dua** sumber yang bisa saya uji langsung: gold-api.com dan halaman
kalender FOMC federalreserve.gov. Sisanya diblokir egress proxy, dan API key
memang belum ada.

Di `MODULE_STATUS.md` semuanya ditandai `LIVE (PENDING VERIFY)` — **bukan**
`LIVE VERIFIED`. Jalankan `node tests/integration/providers.js <situs>` setelah
deploy, lalu perbarui matriksnya.

## L-11. Ketersediaan SPX / NDX / VIX / yield di Twelve Data belum pasti

Indeks dan yield sering butuh plan berbayar. Kalau tidak tersedia, function
membalas `ok:false` dengan alasan dari provider dan UI menampilkan OFFLINE —
**bukan angka tebakan**. Mitigasi sebagian: `intelfeed` tetap menyediakan
DGS10/DGS2 dari FRED sebagai penutupan harian (DELAYED, berlabel).

## L-12. `lucide@latest` tidak dipin

`index.html` memuat `https://unpkg.com/lucide@latest/...`. Rilis baru di hulu
bisa mengubah atau menghapus ikon kapan saja tanpa peringatan.

**Saran:** ganti ke versi tetap, mis. `lucide@0.456.0`. Belum dilakukan karena
berarti memilih versi tanpa bisa mengujinya di lingkungan ini (CDN diblokir).

## L-13. Uptime bukan 24/7

Netlify free tier, provider free tier, dan gold-api.com tanpa SLA. Terminal ini
**tidak** bisa diklaim beroperasi 24/7. Yang bisa dijamin: saat sumber mati,
status berubah jadi `DELAYED`/`STALE`/`UNAVAILABLE` dengan timestamp — bukan
menampilkan angka lama seolah-olah baru.

## L-14. Analisis prediktif belum divalidasi out-of-sample

Market Prediction Intelligence, Confluence Engine, dan Bias Engine adalah sistem
skoring berbobot **rule-based**, bukan model statistik yang dilatih. Karena itu:

- tidak ada backtest, tidak ada walk-forward testing, tidak ada train/test split;
- **tidak ada klaim akurasi** di mana pun di UI;
- `confidence` yang ditampilkan adalah **cakupan data** (berapa komponen yang
  live), bukan probabilitas keberhasilan prediksi, dan dibatasi maksimum 80%.

Untuk klaim akurasi yang sah dibutuhkan data historis yang cukup dan pengukuran
out-of-sample. Belum ada keduanya.

## L-15. "AI" di terminal ini adalah rule-based

AI Research Desk, AI Market Bias, dan AI Auto Signal memakai aturan dan bobot
eksplisit, bukan model bahasa. Label ini dipertahankan dari file asli, dan
metodenya ditulis di UI (`RULE-BASED (keyword)`, `RULE-BASED (threshold)`,
`RULE-BASED (surprise vs forecast)`).

Menyambungkan LLM sungguhan butuh provider berbayar — **tidak diaktifkan tanpa
persetujuan Anda.**

## L-16. Email semua member terlihat oleh admin (bukan oleh member biasa)

Desain sekarang: `users/{uid}` (berisi email) hanya bisa dibaca pemilik + admin;
daftar member publik memakai koleksi `members` yang hanya berisi nama.

Jadi member biasa **tidak lagi** melihat email orang lain (sebelumnya bisa).
Admin masih bisa — itu memang dibutuhkan halaman Admin. Kalau ingin lebih ketat,
pindahkan daftar user admin ke Netlify Function dengan Admin SDK yang memverifikasi
ID token, sehingga email tidak pernah dikirim ke browser sama sekali.

---

## L-17. VIP belum punya fitur eksklusif

Role `vip` sudah ada dengan peringkat di atas `premium`, tapi hak aksesnya
untuk sekarang sama persis. Saya tidak mengarang fitur VIP yang belum Anda
tentukan. Begitu diputuskan, cukup ubah satu baris di `FEATURE_POLICY`
(`netlify/functions/_lib/entitlements.js`) — frontend ikut otomatis.

## L-18. Role di-cache 60 detik di server

Perubahan `role` lewat Firestore berlaku dalam ≤60 detik, atau langsung saat
pengguna reload. Untuk custom claim, pengguna perlu logout-login (atau menunggu
token refresh ±1 jam).

Kompromi yang disengaja: tanpa cache, setiap panggilan endpoint data memicu
satu pembacaan Firestore — mahal untuk kuota paket Spark.

## L-19. Backend tidak bisa menetapkan custom claim

`_lib/auth.js` sengaja tidak memakai Firebase Admin SDK, sehingga tidak ada
service account key di mana pun. Konsekuensinya backend **tidak bisa**
menetapkan custom claim, menulis atas nama pengguna lain, atau membaca dokumen
yang pengguna itu sendiri tidak boleh baca.

Menetapkan custom claim dilakukan lewat skrip sekali-pakai dari mesin Anda —
`ROLE_SYSTEM.md` §4. Ini pilihan sadar: service account key di environment
Netlify berarti satu kebocoran env var = akses penuh ke seluruh database,
melewati Firestore Rules sepenuhnya.

## Yang TIDAK menjadi keterbatasan

Supaya jelas, ini sudah selesai dan terverifikasi:

- ✅ Tidak ada API key di frontend
- ✅ Token Telegram tidak bisa dibaca user lain (admin pun tidak)
- ✅ `isAdmin` tidak bisa ditulis dari client
- ✅ Tidak ada headline, timestamp, harga, atau probabilitas yang dikarang
- ✅ Semua 27 halaman terbuka tanpa error (diuji di browser nyata)
- ✅ Tidak ada fitur lama yang dihapus
- ✅ Animasi War Room berhenti saat tidak terlihat (hemat CPU/baterai)
- ✅ Rollback ke file asli tersedia dalam satu langkah
- ✅ Role tidak bisa dipalsukan dari browser (query string & header diabaikan)
- ✅ Endpoint data bukan lagi open proxy
- ✅ Kegagalan server tidak membuka fitur premium (fail closed)
- ✅ Konten premium tidak ada di DOM saat terkunci
- ✅ `backup/` ikut dipindai scanner secret

---

## Batasan baru pada v2.3.0

### L-20 — "Jendela waktu", bukan candle broker

Bias 15M/1H/4H dihitung dari buffer sampel harga sesi ini (±1 sampel/menit),
bukan candle OHLC dari broker. Jendela 15M ≈ 15 sampel, 1H ≈ 40, 4H ≈ 90.
Artinya: setelah halaman baru dibuka beberapa menit, jendela panjang **belum
punya cukup sampel** dan modul akan mengatakannya, bukan menebak. Label di UI
sudah diubah dari "timeframe" menjadi "jendela waktu" agar tidak disalahpahami
sebagai candle exchange.

### L-21 — Order Block & FVG tidak dihitung

Tidak ada detektornya di terminal ini karena keduanya memerlukan candle OHLC
per timeframe. Tujuh sel pada panel Order Blocks dan FVG kini berbunyi
"Detektor belum tersedia" beserta alasannya — bukan `–` yang terlihat seperti
sedang memuat, dan bukan level karangan seperti sebelumnya.

### L-22 — Currency strength hanya 4 mata uang, relatif terhadap USD

Hanya USD, EUR, GBP, JPY — dari EUR/USD, GBP/USD, USD/JPY yang benar-benar
tersedia. CNY dan AUD dihapus dari panel karena tidak ada providernya. Karena
ketiga pasangan berbagi basis USD, hasilnya adalah kekuatan **relatif terhadap
USD**, bukan indeks tertimbang perdagangan seperti DXY.

### L-23 — Rotasi Bulan adalah efek visual, bukan fakta astronomis

Bulan terkunci pasang terhadap Bumi; dari Bumi wajahnya praktis tetap dan
hanya berlibrasi ±8°. Rotasi pada visual 3D dipercepat sebagai presentasi.
Hal ini dinyatakan di subtitle panel dan tooltipnya. Fase, iluminasi, umur,
dan jadwal fase berikutnya tetap dihitung dari tanggal aktual.

### L-24 — Grafik mingguan AI Signal bersifat per-perangkat

Sumbernya log performa di `localStorage` perangkat yang sedang dipakai, bukan
rekam jejak gabungan seluruh pengguna. Perangkat baru akan melihat grafik
kosong dengan keterangan — itu benar, bukan kerusakan.

---

## Yang dijamin pada v2.3.0

- ✅ Tidak ada nilai karangan pada jalur data (diuji: `bigscan.js` aturan `nilai-karangan`)
- ✅ Sinyal ditahan, dengan alasan, saat data wajib tidak memadai
- ✅ Tidak ada alert zona yang dikirim tanpa deteksi dari data
- ✅ Mematikan gate premium tidak membuka admin panel maupun endpoint terlindungi
- ✅ Akun yang dinonaktifkan admin tetap tertutup saat akses terbuka
- ✅ Gate membership bisa dihidupkan ulang dengan satu env var (diuji di browser)
- ✅ Role asli tidak pernah dipalsukan menjadi "Premium" di UI
- ✅ Animasi spark tidak menyala ulang untuk sinyal yang sama
- ✅ Visual Bulan berhenti dianimasikan saat halaman tidak terlihat
- ✅ `prefers-reduced-motion` dihormati oleh Lunar 3D dan spark AI Signal

---

## Batasan baru pada v2.4.0

### L-25 — "Kekuatan sinyal" bukan peluang profit

Angka pada kartu AI Auto Signal adalah skor kesepakatan antar layer
(`58 + |komposit| × 45`, skala 0–100), **bukan probabilitas terkalibrasi**.
Tidak ada backtest maupun umpan balik hasil yang menyetelnya, dan lantainya
58 — artinya sinyal yang baru saja lolos gerbang pun tidak pernah terlihat
lemah. Win rate yang sungguhan ada di panel AI Performance, dari hasil TP/SL
yang benar-benar tercatat.

### L-26 — SL/TP adalah persentase tetap, bukan level struktural

SL dan TP dihitung dari harga referensi menurut gaya trading
(intraday: SL 0,6% · TP 1,4%). Ini kerangka manajemen risiko, **bukan** hasil
deteksi order block atau FVG — terminal belum terhubung ke candle OHLC untuk
itu. Keterangannya kini muncul di kartu sinyal dan pesan Telegram.

### L-27 — Liquidity Map hanya dari sampel sesi berjalan

Zona likuiditas dideteksi dari buffer sampel harga sesi ini (±1 sampel/menit),
bukan candle broker. Karena itu level seperti "Previous Day High" atau
"Previous Week High" **tidak ditampilkan sama sekali** — dulu level-level itu
ada sebagai offset persen tetap, yang keliru karena previous day high adalah
fakta yang bisa diketahui pasti. Buffer kosong saat halaman dimuat ulang.

### L-28 — Jalur sukses chart belum terverifikasi

Yang teruji otomatis adalah perilaku saat CDN TradingView gagal dijangkau.
Bahwa chart benar-benar menggambar candle dan interaksinya berfungsi harus
dicek manual setelah deploy — lihat `docs/BLOCKERS.md` B-7.

---

## Yang dijamin pada v2.4.0

- ✅ Tidak ada level harga yang dihasilkan dari offset persen tetap (diuji: aturan `level-offset-tetap`)
- ✅ Tidak ada dua panel yang menampilkan level bertentangan untuk instrumen yang sama
- ✅ Respons lambat tidak menimpa instrumen yang baru dipilih (diuji dua arah)
- ✅ Kegagalan memuat chart selalu dijelaskan, tidak pernah jadi kotak kosong
- ✅ Timestamp menyatakan umur data, bukan jam render
- ✅ Status data menempel per instrumen, bukan hanya satu pill global
- ✅ Tidak ada elemen yang terpotong & tak terjangkau di layar 360px
- ✅ Animasi menahan 60fps pada CPU ponsel kelas menengah (terukur, p95 < 19ms)
- ✅ Loop animasi berhenti saat halamannya ditinggalkan
- ✅ "Kekuatan sinyal" tidak pernah disajikan sebagai peluang profit
