# PROVIDER DATA — HASIL EVALUASI

Per 16 Oktober 2026.

## Cara membaca kolom "Diuji langsung"

Lingkungan tempat perbaikan ini dikerjakan memakai **egress proxy dengan
allowlist** yang hanya mengizinkan package registry (npm/PyPI). Permintaan ke
`finnhub.io`, `api.twelvedata.com`, `fapi.binance.com`, dan `data-api.ecb.europa.eu`
ditolak di tingkat proxy (HTTP 403 saat CONNECT) — bukan oleh provider. Selain
itu, API key untuk Twelve Data / Finnhub / FRED memang belum ada.

Jadi:

- **YA** = request nyata dikirim dan responsnya saya baca.
- **TIDAK** = tidak bisa diuji dari sini. Jalur kodenya tetap diuji dengan
  respons provider yang disimulasikan (bentuk JSON persis seperti dokumentasi
  resmi), dan ada skrip verifikasi 10 menit untuk dijalankan setelah deploy:
  `node tests/integration/providers.js`.

Saya tidak menandai apa pun `LIVE VERIFIED` hanya karena kodenya terlihat benar.

---

## 1. DIPAKAI — WAJIB

### Twelve Data — forex, metal, indeks

| Item | Detail |
|---|---|
| Beranda / dok | <https://twelvedata.com> · <https://twelvedata.com/docs> |
| Endpoint | `GET https://api.twelvedata.com/quote?symbol=<SYM>&apikey=<KEY>` |
| Env var | `TWELVE_DATA_API_KEY` |
| Cara dapat key | Daftar gratis → dashboard → API key, instan |
| Free tier | **8 request/menit, 800 request/hari** |
| Dipakai oleh | `netlify/functions/quote.js` |
| Simbol yang di-allowlist | `EUR/USD`, `GBP/USD`, `USD/JPY`, `AUD/USD`, `USD/CHF`, `USD/CAD`, `NZD/USD`, `XAU/USD`, `XAG/USD`, `WTI/USD`, `BRENT/USD`, `SPX`, `NDX`, `VIX`, `DXY`, `US10Y`, `US2Y` |
| Diuji langsung | **TIDAK** (diblokir egress proxy; tanpa key) |
| **Peringatan penting** | Provider ini membalas **HTTP 200 dengan `{"status":"error"}`** untuk simbol yang tidak tersedia di plan Anda. Function sudah memeriksa ini — kalau tidak, pesan error akan tersimpan sebagai "harga". |
| Risiko free tier | **Indeks (SPX/NDX/VIX/DXY) dan yield (US10Y/US2Y) sering butuh plan berbayar.** Kalau 403/"upgrade your plan", UI akan menampilkan OFFLINE — itu perilaku yang benar, bukan kerusakan |
| Hemat kuota | Cache TTL: forex/metal 60 dtk, indeks 3 mnt, yield 5 mnt. Rotasi frontend 1 simbol/menit. Request identik yang bersamaan di-dedup |
| Ketentuan komersial | Free tier untuk penggunaan non-komersial/evaluasi. **Periksa sendiri sebelum memonetisasi terminal** |

### Finnhub — crypto quote + news

| Item | Detail |
|---|---|
| Dok | <https://finnhub.io/docs/api> |
| Endpoint | `/api/v1/quote?symbol=BINANCE:BTCUSDT` · `/api/v1/news?category=forex` |
| Env var | `FINNHUB_API_KEY` |
| Free tier | 60 request/menit |
| Dipakai oleh | `cryptoquote.js`, `news.js` |
| Diuji langsung | **TIDAK** (diblokir egress proxy) |
| **Yang TIDAK gratis** | `/quote` untuk `OANDA:*` (forex/metal) → butuh berbayar. **Sengaja tidak dimasukkan allowlist** supaya tidak ada modul yang mengira dapat harga forex dari sini |
| **Yang TIDAK gratis** | `/calendar/economic` → butuh berbayar. Pemanggilannya **dihapus dari frontend**; kalender sekarang dari FRED |
| Perilaku khas | Membalas `{c:0, pc:0}` untuk simbol tak didukung. Function memperlakukan ini sebagai "tidak tersedia", **bukan harga 0** |
| **Rotasi wajib** | Key lama (`d8vv…558g`) sudah terekspos publik di HTML. Lihat `KEY_ROTATION.md` |

### FRED (Federal Reserve Bank of St. Louis) — makro resmi

| Item | Detail |
|---|---|
| Dok | <https://fred.stlouisfed.org/docs/api/fred/> |
| Dapat key | <https://fredaccount.stlouisfed.org/apikeys> — gratis, instan |
| Env var | `FRED_API_KEY` |
| Free tier | 120 request/menit |
| Dipakai oleh | `intelfeed.js`, `fedwatch.js` |
| Diuji langsung | **TIDAK** (butuh key) |
| Seri yang dipakai | `CPIAUCSL` (pc1), `PCEPI` (pc1), `PAYEMS` (chg), `UNRATE`, `DGS10`, `DGS2`, `DFEDTARL`, `DFEDTARU` |
| Jadwal rilis | `GET /fred/releases/dates` — tanggal resmi rilis BLS/BEA |
| Kenapa FRED | Mirror resmi BLS/BEA/Fed Board dalam satu API dengan satu key gratis. Alternatifnya (BLS API v2, BEA API) butuh key terpisah dan formatnya lebih rumit tanpa manfaat tambahan untuk kebutuhan ini |
| **Keterbatasan penting** | **FRED tidak menyediakan consensus forecast.** Karena itu `forecast` selalu `null` dan modul "actual vs forecast" tidak aktif untuk data live |
| Keterbatasan lain | `DGS10`/`DGS2` adalah **penutupan harian**, bukan intraday. FRED memakai `"."` untuk nilai kosong — function memperlakukannya sebagai `null`, bukan 0 |
| Ketentuan | Data domain publik pemerintah AS. Atribusi tetap ditampilkan di UI |

---

## 2. DIPAKAI — TANPA KEY

### gold-api.com — harga spot XAU

| Item | Detail |
|---|---|
| Endpoint | `GET https://api.gold-api.com/price/XAU` |
| Key | Tidak perlu |
| Dipakai oleh | `index.html` (langsung dari browser, CORS terbuka) |
| **Diuji langsung** | **YA.** Respons nyata diterima: `price` 4151.600098, `updatedAt` 2026-10-15T11:53:44Z |
| Keterbatasan | **Tidak menyediakan previous close.** %chg harian dihitung terhadap harga pertama hari itu (UTC) yang disimpan di localStorage — artinya "perubahan sejak pembacaan pertama hari ini", **bukan** "vs close kemarin". Sudah dijelaskan di komentar kode |
| Keterbatasan | Tanpa SLA publik. Kalau mati, badge XAU jadi OFFLINE |

### Binance Futures — derivatives BTC

| Item | Detail |
|---|---|
| Endpoint | `fapi.binance.com/fapi/v1/premiumIndex`, `/futures/data/openInterestHist`, `/globalLongShortAccountRatio`, dll |
| Key | Tidak perlu |
| Dipakai oleh | `index.html` (Derivatives Intel, Flow & Positioning, Confluence) |
| Diuji langsung | **TIDAK** (diblokir egress proxy) |
| **Keterbatasan paling penting** | Ini data **BTC perpetual futures**, dipakai sebagai **proxy risk-asset**. **Bukan** positioning XAUUSD dan bukan order flow emas. Disclaimer sudah ada di file asli dan dipertahankan |
| Risiko | Binance memblokir IP dari sebagian wilayah. Kalau gagal, modul menampilkan DATA INSUFFICIENT |

### ECB Data Portal — suku bunga acuan Eropa

| Item | Detail |
|---|---|
| Endpoint | `https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.MRR_FR.LEV?lastNObservations=1&format=jsondata` |
| Key | Tidak perlu |
| Dipakai oleh | `intelfeed.js` |
| Diuji langsung | **TIDAK** (WebFetch ditolak robots.txt; shell diblokir proxy). Server-side dari Netlify tidak terpengaruh robots.txt |
| Catatan | Hanya level MRR. **Jadwal rapat Governing Council tidak diambil** — tidak diisi tanggal tebakan |

### Google News RSS — headline

| Item | Detail |
|---|---|
| Endpoint | `https://news.google.com/rss/search?q=<query>&hl=en-US&gl=US&ceid=US:en` |
| Key | Tidak perlu |
| Dipakai oleh | `news.js` (**server-side**) |
| Diuji langsung | **TIDAK** |
| **Perubahan penting** | Sebelumnya diambil dari browser lewat `https://api.allorigins.win` — proxy CORS publik pihak ketiga tanpa SLA, yang berarti setiap headline user melewati server yang tidak kita kontrol. Sekarang diambil server-side, proxy itu dihapus |
| Ketentuan | Hanya judul + tautan + nama sumber + waktu terbit. **Isi artikel tidak disalin.** Tidak ada scraping halaman |

### Federal Reserve Board — jadwal FOMC

| Item | Detail |
|---|---|
| Halaman | <https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm> |
| **Diuji langsung** | **YA.** Halaman dibaca 16 Okt 2026; semua tanggal di `FOMC_CALENDAR` berasal dari sana |
| Bentuk | Bukan API — jadwalnya dimasukkan sebagai konstanta **bertanggal pengambilan** di `fedwatch.js` dan `index.html` |
| Cakupan nyata | 2026 terjadwal · 2027 tentative (pernyataan Fed sendiri) · 2028 hanya 25–26 Jan · **2029 & 2030 belum dipublikasikan** |
| Pemeliharaan | Saat Fed merilis kalender baru, perbarui **dua tempat**: `FOMC_CALENDAR` di `netlify/functions/fedwatch.js` dan `FOMC_MEETINGS` di `index.html` |

---

## 3. DIEVALUASI — TIDAK DIPAKAI

| Provider | Kenapa tidak dipakai |
|---|---|
| **CME Group (FedWatch / ZQ futures)** | Tidak ada feed gratis. Inilah satu-satunya sumber implied probability FOMC yang sah. Akibatnya probabilitas FOMC `NOT AVAILABLE` — lihat `LIMITATIONS.md` §L-1 |
| **Finnhub `/calendar/economic`** | Butuh plan berbayar (401/403 di free tier). Diganti FRED release dates |
| **U.S. BLS API** | Datanya sudah tersedia lewat FRED dengan satu key yang sama. Menambah provider kedua untuk data yang sama = kuota terbuang tanpa manfaat teknis |
| **U.S. BEA API** | Idem — PCE/GDP sudah ada di FRED |
| **U.S. Treasury Fiscal Data API** | **Diuji langsung: YA**, berfungsi tanpa key. Tetapi yang disediakan adalah *average interest rates* pada utang negara, **bukan** yield kurva harian yang dibutuhkan terminal. DGS10/DGS2 dari FRED lebih tepat |
| **EIA (energi)** | Butuh key terpisah; data mingguan inventory tidak dipakai modul mana pun saat ini. Tidak ditambahkan tanpa kebutuhan nyata |
| **NewsAPI.org** | Free tier melarang penggunaan produksi dan membatasi ke artikel berumur >24 jam |
| **Alpha Vantage** | Sudah dibuang di versi sebelumnya (5 req/menit terlalu lambat: 1 simbol per 65 menit) |
| **Trading Economics** | Berbayar untuk kalender/forecast |
| **Scraping Forex Factory / Investing.com** | Melanggar ketentuan penggunaan. Tidak dilakukan |

---

## 4. KOMBINASI MINIMUM YANG DIPILIH

Direktif meminta: jangan aktifkan banyak provider untuk data yang sama.

| Kebutuhan | Provider terpilih | Yang sengaja tidak dipakai |
|---|---|---|
| Harga emas | gold-api.com | Twelve Data `XAU/USD` (hemat kuota 8/mnt) |
| Forex & komoditas | Twelve Data | Finnhub OANDA (berbayar) |
| Crypto | Finnhub | Binance spot (Finnhub sudah cukup) |
| Derivatives | Binance futures | — (satu-satunya yang gratis) |
| Makro resmi | FRED | BLS, BEA (duplikat) |
| Jadwal rilis | FRED release dates | Finnhub calendar (berbayar) |
| Berita | Finnhub + Google News RSS | NewsAPI (ToS) |
| Suku bunga Eropa | ECB Data Portal | — |
| Jadwal FOMC | Fed Board (konstanta bertanggal) | — |

**Total API key yang dibutuhkan: 3** (Twelve Data, Finnhub, FRED) — semuanya gratis.
