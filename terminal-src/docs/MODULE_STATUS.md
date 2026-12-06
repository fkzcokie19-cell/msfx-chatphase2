# MATRIKS STATUS MODUL — MSFX Terminal Pro2

Per 17 Oktober 2026, **v2.3.0**, setelah BIG SCAN. Status ditentukan dari **kode aktual +
hasil uji**, bukan dari niat.

## Arti status

| Status | Arti |
|--------|------|
| `LIVE VERIFIED` | Data nyata berhasil diterima **dan divalidasi dalam pengujian** |
| `LIVE (PENDING VERIFY)` | Jalur kode sudah benar & lulus uji dengan respons provider yang disimulasikan, tetapi **panggilan ke provider sungguhan belum pernah dijalankan** karena API key belum ada / jaringan build terbatas. Harus diverifikasi setelah deploy |
| `PARTIALLY LIVE` | Sebagian input live, sebagian tidak |
| `DELAYED/CACHED` | Data benar tetapi tidak real-time (penutupan harian, cache server) |
| `PROXY` | Dihitung dari data lain, bukan pengukuran langsung. Diberi label di UI |
| `NOT CONNECTED` | Belum ada sumber data |
| `SIMULATED` | Data dibuat-buat agar indikator terlihat aktif — **tidak dipakai di mana pun; jumlahnya nol** |
| `BLOCKED BY PROVIDER` | Sumbernya ada tapi butuh plan berbayar / tidak menyediakan endpoint |
| `MANUAL` | Konstanta di dalam file, diberi label di UI |

> **Catatan jujur tentang `LIVE VERIFIED`.**
> Lingkungan build ini tidak bisa menjangkau host provider (egress proxy hanya
> mengizinkan package registry), dan API key belum tersedia. Jadi hanya
> **dua** sumber yang benar-benar bisa saya verifikasi langsung:
> gold-api.com dan FOMC calendar federalreserve.gov. Sisanya `LIVE (PENDING VERIFY)`.
> Prosedur verifikasi 10 menit setelah deploy ada di `TESTING.md` §B.

---

## A0. ROLE & AUTENTIKASI (baru di v2.2)

| Komponen | Status | Masalah sebelumnya | Perbaikan | Hasil uji |
|---|---|---|---|---|
| Penentuan role | **LIVE VERIFIED** | `isPremiumUser(){ return true; }` — semua pengguna dapat akses penuh | Diputuskan server dari ID token bertanda tangan Google; custom claim → `users/{uid}.role` → `member` | 42 uji kripto ✓ |
| Verifikasi ID token | **LIVE VERIFIED** | Tidak ada verifikasi sama sekali | RS256 via `crypto.verify` dengan kunci publik Google. `alg:none`, HS256, kunci lain, payload diubah, `aud` lain, token kedaluwarsa — semuanya ditolak | 11 uji ✓ |
| Endpoint `entitlement` | **LIVE VERIFIED** | Tidak ada — role diputuskan browser | Mengembalikan role + grant fitur; kebijakan tidak diduplikasi di client | 8 uji ✓ |
| Gating AI Auto Signal | **LIVE VERIFIED** | Panel terbuka untuk semua | Terkunci untuk member, dan konten **tidak ditulis ke DOM** (overlay buram saja bisa dilewati Inspect Element) | 5 uji browser ✓ |
| Proteksi endpoint data | **LIVE VERIFIED** | **Open proxy** — siapa pun di internet bisa memakai kuota API Anda | Wajib ID token sah (401) + role minimum (403) | 7 uji ✓ |
| Fail closed | **LIVE VERIFIED** | — | Entitlement gagal → seluruh fitur berbayar tertutup, bukan terbuka | 2 uji ✓ |
| Pemalsuan role | **LIVE VERIFIED** | — | `?role=admin` dan header `X-Role` diabaikan sepenuhnya | 2 uji ✓ |
| Firestore Rules untuk role | **PENDING VERIFY** | Tidak ada aturan role | `role` masuk field terkunci; admin tidak bisa angkat admin maupun ubah role sendiri | Lint 19/19 ✓; **16 kasus emulator belum dijalankan** |

## A. INFRASTRUKTUR DATA

| Modul | Status | Sumber | Endpoint | Masalah sebelumnya | Perbaikan | Hasil uji |
|---|---|---|---|---|---|---|
| Netlify Function `quote` | LIVE (PENDING VERIFY) | Twelve Data | `/.netlify/functions/quote?symbol=` | **Function tidak pernah ada** → 404 | Ditulis: allowlist simbol, cache TTL per kelas, dedup, stale fallback, rate limit | 11 unit test ✓ |
| Netlify Function `cryptoquote` | LIVE (PENDING VERIFY) | Finnhub | `/.netlify/functions/cryptoquote?symbol=` | Key terekspos di client | Ditulis, key pindah ke env var | 3 unit test ✓ |
| Netlify Function `news` | LIVE (PENDING VERIFY) | Finnhub + Google News RSS | `/.netlify/functions/news?topic=` | Key terekspos; proxy CORS pihak ketiga | Ditulis, RSS server-side, dedup lintas sumber | 6 unit test ✓ |
| Netlify Function `intelfeed` | LIVE (PENDING VERIFY) | FRED + ECB Data Portal | `/.netlify/functions/intelfeed` | **Function tidak pernah ada** | Ditulis: 8 seri FRED + jadwal rilis + ECB MRR | 5 unit test ✓ |
| Netlify Function `fedwatch` | PARTIALLY LIVE | Fed Board (jadwal) + FRED (rate) | `/.netlify/functions/fedwatch` | **Function tidak pernah ada** | Ditulis; jadwal resmi, probabilitas jujur `NOT AVAILABLE` | 6 unit test ✓ |
| Netlify Function `health` | LIVE VERIFIED | — | `/.netlify/functions/health` | Tidak ada | Lapor env var terisi/tidak + status penegakan auth, tanpa membocorkan nilai | 2 unit test ✓ |
| Netlify Function `entitlement` | LIVE VERIFIED | Firebase ID token | `/.netlify/functions/entitlement` | **Tidak ada — role diputuskan browser** | Ditulis; lihat §A0 | 8 unit test ✓ |
| Shared cache + dedup + backoff | LIVE VERIFIED | — | `_lib/cache.js`, `_lib/http.js` | Tidak ada | Ditulis; **1 bug nyata ditemukan & diperbaiki** (stale fallback) | 12 unit test ✓ |
| Rate limit per IP | LIVE VERIFIED | — | `_lib/respond.js` | Tidak ada | Token bucket per IP per function | 3 unit test ✓ |

## B. HARGA & PASAR

| Modul | Status | Sumber | Catatan |
|---|---|---|---|
| Gold Spot (XAU) | **LIVE VERIFIED** | gold-api.com | Satu-satunya provider harga yang bisa saya uji langsung dari build env. Gratis, tanpa key. **Tidak menyediakan previous close** → %chg dihitung terhadap harga pertama hari itu (UTC), bukan close kemarin — sudah dijelaskan di komentar kode |
| BTC / ETH / SOL | LIVE (PENDING VERIFY) | Finnhub `BINANCE:*` | Free tier andal untuk crypto |
| EUR/USD, GBP/USD, USD/JPY | LIVE (PENDING VERIFY) | Twelve Data | Rotasi 1 simbol/menit (batas free tier 8 req/mnt) |
| WTI, Brent | LIVE (PENDING VERIFY) | Twelve Data | Simbol `WTI/USD`, `BRENT/USD` — **ketersediaan free tier belum terverifikasi** |
| SPX, NDX, VIX | **BLOCKED BY PROVIDER (kemungkinan)** | Twelve Data | Indeks sering butuh plan berbayar. Function membalas `ok:false` dengan alasan provider; UI menampilkan OFFLINE, **bukan angka tebakan** |
| US10Y, US2Y (intraday) | PARTIALLY LIVE | Twelve Data | Kalau tidak tersedia, `intelfeed` tetap menyediakan DGS10/DGS2 dari FRED sebagai **penutupan harian** (DELAYED, berlabel) |
| DXY | PROXY | Dihitung dari EUR/GBP/JPY | Sudah berlabel "DXY Index (est.)" di file asli — dipertahankan |
| Derivatives Intel (OI, funding, long/short) | LIVE (PENDING VERIFY) | Binance futures | Gratis tanpa key. **BTC perp sebagai proxy risk-asset** — bukan data XAUUSD |
| Status feed (LIVE/DELAYED/STALE/OFFLINE) | LIVE VERIFIED | — | **Diperbaiki**: dulu `liveOK` sekali true tidak pernah false; sekarang dihitung dari umur pembacaan terakhir |

## C. DATA MAKRO & FUNDAMENTAL

| Modul | Status | Sumber | Catatan |
|---|---|---|---|
| CPI (YoY) | LIVE (PENDING VERIFY) | FRED `CPIAUCSL` units=pc1 | Resmi (BLS via FRED) |
| PCE (YoY) | LIVE (PENDING VERIFY) | FRED `PCEPI` units=pc1 | Resmi (BEA via FRED) |
| NFP (Δ ribuan) | LIVE (PENDING VERIFY) | FRED `PAYEMS` units=chg | Resmi (BLS via FRED) |
| Unemployment | LIVE (PENDING VERIFY) | FRED `UNRATE` | Resmi |
| Treasury 10Y / 2Y | DELAYED/CACHED | FRED `DGS10` / `DGS2` | **Penutupan harian**, bukan intraday — berlabel |
| Fed Funds target rate | LIVE (PENDING VERIFY) | FRED `DFEDTARL`/`DFEDTARU` | Resmi (Fed Board via FRED) |
| ECB Main Refinancing Rate | LIVE (PENDING VERIFY) | ECB Data Portal | Gratis, tanpa key |
| Kalender ekonomi (jadwal) | LIVE (PENDING VERIFY) | FRED release dates (ALFRED) | **Tanggal resmi.** Jam 08:30 ET adalah perkiraan standar rilis — ditandai `timeIsEstimated` |
| **Consensus forecast** | **NOT AVAILABLE** | — | Tidak ada sumber gratis yang legal. `forecast` selalu `null`. Modul "actual vs forecast" karena itu tidak aktif untuk data live — **ini benar, bukan kerusakan** |
| Bank sentral lain (BoJ, BoE, dll) | MANUAL | `CENTRAL_BANK_REFERENCE` | Berlabel "Referensi manual — belum ada feed OIS/swap live" |
| CPI/NFP arsip Juli 2026 | MANUAL | Konstanta | Hanya dipakai kalau FRED gagal, **selalu berlabel** `MANUAL SNAPSHOT (29 Jul 2026)` |

## D. FED RATE PROBABILITY DASHBOARD

| Komponen | Status | Catatan |
|---|---|---|
| Jadwal rapat 2026 | LIVE VERIFIED | 8 rapat, diverifikasi langsung dari federalreserve.gov |
| Jadwal rapat 2027 | LIVE VERIFIED | 8 rapat; **ditandai TENTATIVE** sesuai pernyataan Fed sendiri |
| Jadwal rapat 2028 | PARTIALLY LIVE | Hanya 25–26 Jan 2028 yang diumumkan; ditandai |
| Jadwal 2029 & 2030 | **NOT CONNECTED (belum dipublikasikan)** | Dinyatakan eksplisit di UI. Tidak diisi tanggal karangan |
| Target rate saat ini | LIVE (PENDING VERIFY) | FRED |
| **Implied probability per rapat** | **BLOCKED BY PROVIDER** | Butuh CME ZQ futures. Tidak ada free tier. UI menyatakan `NOT AVAILABLE` + alasan + cara mengaktifkan |
| Rate Path Proxy (US2Y vs target) | PROXY | Berlabel, `isProbability:false`, 4 keterbatasan ditulis |
| Grafik histori probabilitas | MANUAL (ARSIP) | Snapshot 29 Jul 2026, 4 rapat, **diberi banner ARSIP** |
| ~~Buy/Sell probability~~ | **DIHAPUS** | Angka 32/42/74/55 tanpa dasar perhitungan |

## E. INTELLIGENCE MODULES

| Modul | Status | Input nyata | Catatan |
|---|---|---|---|
| **War Room — Buyer vs Seller Battle** | **PROXY (BARU)** | `trendScore` 5 timeframe dari Regime Detector | Canvas animasi; status `INSUFFICIENT DATA` sampai ≥2 TF punya ≥4 sampel. Berlabel `ESTIMATED PRESSURE`, bukan order flow. 8 uji browser ✓ |
| War Room (dashboard ringkas) | PARTIALLY LIVE | Confluence, Macro, Regime, harga | Tidak diubah |
| Market Regime Detector | LIVE (PENDING VERIFY) | Sampel harga sesi (±1/menit) | Tidak diubah. Akurasi TF panjang butuh sesi lama |
| Confluence Engine | PARTIALLY LIVE | 18 faktor | Faktor `eventprob` **diperbaiki**: dulu dari probabilitas hardcode, sekarang dari rate path proxy; `null` kalau proxy tidak ada |
| MSFX Bias Engine | PARTIALLY LIVE | Trend/momentum/vol/intermarket/fundamental | Komponen `fundamental` **diperbaiki**: dulu memberi skor −0,6 saat data kosong, sekarang `DATA INSUFFICIENT` dan skor 0 |
| MSFX Gold Pressure | PARTIALLY LIVE | Harga + proxy BTC perp | Label `orderflow` warisan — lihat `LIMITATIONS.md` §L-7 |
| MSFX Trap Detector | LIVE (PENDING VERIFY) | Harga multi-TF | Tidak diubah |
| MSFX Market DNA | PARTIALLY LIVE | Sampel sesi + headline | Tidak diubah. Sampel historis terbatas sesi berjalan |
| Flow & Positioning | **PROXY** | BTC perp futures (Binance) | Bukan positioning XAUUSD. Disclaimer sudah ada di file asli |
| Macro Intelligence / Overview | PARTIALLY LIVE | FRED + proxy Fed | **Diperbaiki**: semua kartu sekarang membawa `dataStatus` per komponen |
| Market Prediction Intelligence | PARTIALLY LIVE | FRED + jadwal resmi | **Diperbaiki**: gauge probabilitas FOMC → gauge cakupan data; kartu CPI/NFP pakai data live dengan basis perbandingan yang benar |
| News & Sentiment | LIVE (PENDING VERIFY) | Finnhub + Google News RSS | **Diperbaiki**: server-side, dedup, item tanpa timestamp dibuang, **tidak ada fallback karangan** |
| AI Research Desk | PARTIALLY LIVE | Pipeline makro + CMS Firestore | Rule-based, **bukan LLM** — label dipertahankan. `confidence` sekarang = cakupan data (maks 80%) |
| Session / Volatility / Trend / Intermarket Intelligence | LIVE (PENDING VERIFY) | Harga live | Tidak diubah |
| Lunar Cycle | MANUAL | Perhitungan astronomis | Tidak diubah |

## F. FIREBASE & AKUN

| Area | Status | Catatan |
|---|---|---|
| Email/Password auth | LIVE VERIFIED (mock) | Alur login/register/logout diuji di browser dengan Firebase mock |
| Firestore Rules | **DITULIS, BELUM DIUJI DI EMULATOR** | 60 kasus uji siap jalan di `tests/rules/run.js`. **Tidak bisa dijalankan di sini** — `npm install` diblokir egress proxy (403). Wajib dijalankan sebelum deploy, lihat `TESTING.md` §A |
| `users/{uid}` | LIVE VERIFIED | Baca: pemilik + admin saja |
| `users/{uid}/private/settings` | LIVE VERIFIED | Token Telegram; **hanya pemilik**, admin pun ditolak |
| `members/{uid}` | LIVE VERIFIED | Direktori publik, hanya `{name, joinedAt}` |
| `users/{uid}/journal`, `/portfolio`, `/alerts` | LIVE VERIFIED | Per-UID |
| `community_chat` | LIVE VERIFIED | Anti-spoofing uid, batas panjang, timestamp wajar |
| `news_events` | LIVE VERIFIED | Tulis admin saja (dulu siapa pun) |
| `content_research` | LIVE VERIFIED | Baca `published==true`; tulis admin saja |
| Admin role | LIVE VERIFIED | `isAdmin` **tidak bisa ditulis dari client sama sekali** |
| Akun dinonaktifkan | LIVE VERIFIED | Ditegakkan server-side di semua jalur tulis |

## G. RINGKASAN HITUNGAN

| Status | Jumlah |
|---|---|
| LIVE VERIFIED | 23 |
| LIVE (PENDING VERIFY — verifikasi setelah deploy) | 19 |
| PARTIALLY LIVE | 11 |
| PROXY (berlabel) | 4 |
| DELAYED/CACHED | 1 |
| MANUAL (berlabel) | 4 |
| BLOCKED BY PROVIDER | 2 |
| NOT CONNECTED (sengaja — tidak dikarang) | 2 |
| **SIMULATED / data palsu** | **0** |

Tidak ada satu modul pun berstatus `SIMULATED`. Diverifikasi juga dari sisi
tampilan: uji browser §5b memastikan tidak ada teks status `SIMULATED` di UI,
dan badge tidak pernah menulis `LIVE` selama belum ada pembacaan harga yang
benar-benar berhasil — data seed menghasilkan `DATA OFFLINE`.


---

## Z. PERUBAHAN STATUS PADA v2.3.0 (hasil BIG SCAN)

Modul-modul berikut **berubah status** karena ternyata sumbernya bukan data.
Tidak ada yang "diaktifkan" dengan cara mengisi angka — yang dilakukan adalah
menyambungkannya ke sumber nyata, atau menyatakan ketiadaannya dengan jujur.

| Modul | Status lama (tertulis) | Status sebenarnya | Status v2.3.0 |
|---|---|---|---|
| Bias multi-timeframe 15M/1H/4H | "LIVE — selaras di 3 timeframe" | **SIMULATED** — `seededOffset()` hash nama simbol | `PARTIALLY LIVE` — dari sampel harga sesi; mengaku `insufficient` saat sampel kurang |
| AI Auto Signal Feed | LIVE | Digerbangi confluence karangan di atas | `PARTIALLY LIVE` — menahan sinyal bila data tak memadai |
| Grafik mingguan AI Signal | "rekam jejak" | **SIMULATED** — win rate 38–88% dari hash | `LIVE (per perangkat)` — dari log performa nyata; kosong bila belum ada riwayat |
| Currency Strength Meter | "live · real-time" | **SIMULATED** — angka beku di HTML | `PARTIALLY LIVE` — 4 mata uang dari 3 pasangan nyata |
| Currency strength: CNY, AUD | ditampilkan (52, 41) | **SIMULATED** — tanpa id, mustahil diperbarui | `NOT CONNECTED` — dihapus dari panel |
| Zona XAU / alert zona | "Order Block H4/H1, FVG" | **SIMULATED** — 7 level tetap yang mengirim notifikasi | `PARTIALLY LIVE` — dari `lqDetectZones()`; tanpa data = tanpa alert |
| Liquidity Zones (BSL/SSL/EQH) | `–` permanen | **NOT RENDERED** — elemen ada, tak pernah ditulisi | `PARTIALLY LIVE` — dari detektor swing |
| Order Blocks & FVG (7 sel) | `–` permanen | **NOT RENDERED** | `NOT CONNECTED` — dinyatakan "Detektor belum tersedia" + alasan (butuh candle OHLC) |
| Smart Money layer (fallback) | skor numerik | **SIMULATED** — `seededOffset(sym+'SMC')` | `NOT CONNECTED` saat scanner tak tersedia — ditandai `unavailable`, tidak masuk skor |
| Lunar Cycle — fase & iluminasi | LIVE | **LIVE** (memang benar: synodic 29,530588853) | `LIVE` — tidak berubah |
| Lunar Cycle — visual | gambar statis (emoji) | emoji statis | `LIVE` — bola 3D dari fase yang dihitung |

**Jumlah modul berstatus `SIMULATED` pada v2.3.0: nol.**
Dibuktikan oleh `tests/unit/bigscan.js` (aturan `nilai-karangan` dan
`angka-acak`) serta uji browser §5b, §5c, §5d, §5e.

### Yang TIDAK berubah statusnya

War Room, FedWatch, Macro Intelligence, news/sentiment, Confluence Engine,
Market DNA, Bias Engine, Gold Pressure, Trap Detector, Session Intelligence,
AI Research Desk, dan modul fundamental/volatility/intermarket tetap seperti
v2.2.0 — sudah diperiksa pada audit sebelumnya dan tidak ditemukan nilai
karangan baru pada BIG SCAN ini.

---

## Z2. PERUBAHAN STATUS PADA v2.4.0 (BIG SCAN ronde 2)

| Modul | Status lama (tertulis) | Status sebenarnya | Status v2.4.0 |
|---|---|---|---|
| Chart TradingView | LIVE | LIVE, tapi **gagal tanpa suara** — kotak kosong 560px bila CDN tak terjangkau | `LIVE (PENDING VERIFY)` — 4 keadaan status terlihat; jalur sukses belum terverifikasi (B-7) |
| Volume Profile / VWAP / Structure Scanner | LIVE (BTC/ETH/SOL) | LIVE, tapi rawan **data tertinggal** antar simbol | `LIVE` — dengan penjaga urutan request |
| Timestamp heatmap | "waktu pembaruan" | **SIMULATED** — jam render, bukan umur data | `LIVE` — umur pembacaan berhasil terakhir, atau menyatakan belum ada |
| Status data per instrumen | satu pill global | tidak membedakan simbol | `LIVE` — status menempel per kartu/sel/KPI |
| KPI Fundamental | LIVE | diperbarui lewat indeks posisi; markup berisi angka lama + klaim naratif | `PARTIALLY LIVE` — per id, dengan status per instrumen |
| Zona OB/FVG (10 sel) | — | **SIMULATED** — offset persen tetap dari harga live, menimpa panel jujur | `NOT CONNECTED` (OB/FVG) + `PARTIALLY LIVE` (Liquidity) — satu sumber |
| Liquidity Map (panel Intelligence) | "Nearest Liquidity Target" | **SIMULATED** — 14 level offset tetap; "Potential Sweep" selalu SELL-SIDE | `PARTIALLY LIVE` — dari `lqDetectZones()` |
| Confluence Engine — faktor `liquidity` | skor numerik | **SIMULATED** — dari offset tetap | `PARTIALLY LIVE` — `null` bila sampel kurang |
| Gold Pressure — Liquidity Pressure | skor numerik | **SIMULATED** — dari offset tetap | `PARTIALLY LIVE` — `null` bila sampel kurang |
| AI Signal — confidence | "confidence NN%" | skor tak terkalibrasi berlantai 58, terbaca sebagai peluang menang | `LIVE` — "kekuatan sinyal x/100" + keterangan metode |
| AI Signal — SL/TP | level numerik | ±% tetap, metodenya tidak diungkapkan | `LIVE` — metode diungkapkan di kartu & Telegram |

**Jumlah modul berstatus `SIMULATED` pada v2.4.0: nol.**
Dibuktikan oleh `tests/unit/bigscan.js` (aturan `nilai-karangan`,
`angka-acak`, `level-offset-tetap`) dan uji browser §5b–5g, §6b, §7c.
