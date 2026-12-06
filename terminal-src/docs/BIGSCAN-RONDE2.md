# BIG SCAN RONDE 2 — §4, §3, §6, AI Signal, §8

MSFX Terminal Pro2 **v2.4.0**. Lanjutan dari `docs/BIGSCAN.md` (ronde 1,
v2.3.0) yang menangani §1, §2, §5 dan §7.

Ronde ini menuntaskan bagian yang sebelumnya dilaporkan belum dikerjakan:
§4 (chart), sisa §3 (kartu instrumen), sisa §6 (modul intelligence), audit
ulang AI Auto Signal Feed, dan §8 (animasi, responsivitas, performa).

---

## 1. Ringkasan

| | v2.3.0 | v2.4.0 |
|---|---|---|
| Tes otomatis lulus | 173 | **191** |
| Uji browser | 53 | **71** |
| Temuan FATAL tersisa | 0 | **0** |
| Baris `index.html` | 17.980 | 18.454 |

Sepuluh temuan baru diperbaiki. Tidak ada tes yang dihapus untuk
mendapatkan hasil hijau; dua tes justru **dibuktikan gagal lebih dulu**
tanpa perbaikannya (lihat §5).

---

## 2. §4 — Chart

### C-1 (FATAL) — Chart menjadi kotak kosong permanen saat CDN tak terjangkau

Pemuatan `tv.js` hanya memasang `script.onload`. Tidak ada `onerror`,
tidak ada timeout, tidak ada status.

Diukur pada uji browser dengan host eksternal diblokir:

```
tinggi widget : 560 px · isi widget: 0 karakter
```

Kotak hitam setinggi 560px, selamanya, tanpa satu kata penjelasan — persis
yang dialami pengguna di jaringan kantor, operator yang memblokir
tradingview.com, atau yang memasang pemblokir iklan.

**Perbaikan:** empat keadaan yang selalu terlihat — MEMUAT / SIAP / GAGAL /
TIMEOUT — dengan alasan yang bisa ditindaklanjuti dan tombol **Coba lagi**.
Termasuk kasus yang lebih licik: script berhasil dimuat tetapi widget tidak
pernah menggambar (frame diblokir CSP atau ekstensi) — dulu ini juga
berakhir sebagai kotak kosong.

### C-2 (FATAL) — "Data tertinggal": respons lambat menimpa simbol baru

`renderVolumeProfile()`, `renderVwapAnalysis()`, dan
`renderStructureScanner()` semuanya async: membaca nilai dropdown di awal,
lalu `await` fetch candle, lalu menggambar. Tidak ada penjaga urutan.

Ganti simbol cepat BTC→ETH dan respons BTC yang lambat menimpa render ETH.
Direkam di browser — dropdown pada ETH, panel menampilkan:

```
POC (Point of Control) 59,425 … BTC/USDT · TF 15
```

Angkanya benar, instrumennya salah. Pengguna membaca POC BTC sebagai POC ETH.

Variabel `vpLoading` dan `vwapLoading` yang sudah ada ternyata **hanya
ditulis, tidak pernah dibaca** — tidak melindungi apa pun.

**Perbaikan:** `panelToken()` / `panelTokenIsCurrent()`. Setiap pemanggilan
mengambil nomor urut; setelah `await`, panel hanya menggambar bila nomornya
masih terbaru. Diterapkan juga pada `renderResearchDesk()` dan
`renderLunarHistorical()`.

### C-3 — Tinggi chart memakan layar ponsel

`height:560px` sebagai inline style = 66% layar pada viewport 844px, dan
inline style tidak bisa ditimpa media query. Dipindah ke CSS: 560px desktop,
`min(440px, 58vh)` di bawah 820px, `min(380px, 54vh)` di bawah 480px.

### Yang diperiksa dan ternyata sudah benar

Volume Profile, VWAP Analysis, dan Structure Scanner menyatakan terus
terang saat simbol tidak didukung ("hanya didukung untuk BTC/USDT,
ETH/USDT, SOL/USDT — candle OHLCV via Binance Futures"). FedWatch history
memasang spanduk "ARSIP — BUKAN DATA BERJALAN".

---

## 3. §3 — Kartu instrumen & status data

### S-1 (FATAL) — Timestamp heatmap menampilkan jam render, bukan umur data

Dengan seluruh endpoint data dimatikan (503), semua angka adalah nilai seed
yang tidak pernah diambil — tetapi heatmap tetap memasang **"09.44.40 WIB"**.

**Perbaikan:** menampilkan waktu pembacaan berhasil terakhir, atau
**"belum ada data live"** bila belum pernah ada, dengan warna merah dan
penjelasan di tooltip.

### S-2 — Label instrumen keliru

`${sym}USD` dipakai membabi buta di 12 tempat. Untuk baris
`["USD","Dollar / Yen", …]` hasilnya **"USDUSD"**; untuk indeks S&P 500
**"SPXUSD"** — pasangan mata uang yang tidak ada. Muncul di kartu dashboard,
heatmap, tabel markets, watchlist, kartu AI, dropdown, dan teks alert.
Satu tempat di kode sudah menanganinya dengan benar, sisanya tidak.

**Perbaikan:** satu helper `instLabel()`.

### S-3 — Status data hanya ada di satu pill global

Bila feed XAU mati sementara EUR masih hidup, kedua kartu tampil persis
sama: angka, panah, persentase. §3 menuntut tiap modul membedakan
LIVE/DELAYED/STALE/UNAVAILABLE, jadi penandanya harus menempel di
instrumennya.

**Perbaikan:** `symStatusMeta()` memasang `data-status`, kelas peredup, dan
penanda terlihat pada kartu dashboard, sel heatmap, dan kartu KPI.
Terbukti pada kondisi campuran: EUR/GBP/BTC **LIVE tanpa penanda**,
XAU dan USDJPY **OFFLINE dan diredupkan**.

### S-4 — Baris KPI Fundamental

Dua masalah. Markup berisi angka versi lama yang sudah jauh meleset
(USD/JPY 154,60 vs seed 163,68; Brent $100,67 vs seed 84,10) plus klaim
naratif *"tertinggi sejak Jan 2025"* dan *"retracing dari puncak"* yang
disajikan sebagai kondisi sekarang. Dan pembaruannya memakai **indeks
posisi** `kpis[0]…kpis[5]` — menyisipkan satu kartu akan menggeser semuanya
dan memasang data ke kartu yang salah, tanpa error.

Selain itu `goPage('fundamental')` tidak memanggil `updateFundamentalKPIs()`,
jadi nilai markup bertahan sampai rotasi kuota FX kebetulan berhasil.

**Perbaikan:** id per kartu, status per instrumen, delta naratif dihapus,
dan updater dipanggil saat navigasi.

---

## 4. §6 — Modul intelligence

### I-1 (FATAL) — `updateSmartMoneyZones()` menimpa panel zona dengan level karangan

Menulisi 10 elemen zona yang sama dengan `renderXauZonePanels()`, memakai
offset persen tetap:

```js
SMC_ZONE_OFFSETS = { zoneObH4Bull: [0.0005, 0.0025], … }
SMC_SINGLE_OFFSETS = { zoneBsl: 0.0164, zoneSsl: -0.0010, zoneEqh: 0.0124 }
```

"Bullish OB (H4)" selalu tepat 0,05–0,25% di atas harga sekarang, selamanya,
untuk kondisi pasar apa pun. Komentar aslinya mengakui "ilustratif", tetapi
UI menampilkannya sebagai rentang harga konkret tanpa label.

Yang membuatnya lebih menyesatkan daripada angka beku: karena ikut bergerak
mengikuti harga live, zona ini **tampak** seperti deteksi yang responsif.

Dua fungsi juga saling menimpa — yang jalan belakangan menang.

**Perbaikan:** fungsi dihapus; `renderXauZonePanels()` jadi satu-satunya sumber.

### I-2 (FATAL) — Dua Liquidity Map, satu nyata satu karangan

`renderLiquidityMap()` (halaman Liquidity Map) memang nyata: `lqDetectZones`
atas sampel harga live, lengkap dengan zoom/pan. Tetapi
`renderLiquidityMapPanel()` (halaman Intelligence) membangun 14 level dari
`LIQUIDITY_LEVELS_OFFSETS`.

Tiga masalah, dari yang paling serius:

1. **"Previous Day High" bukan tafsiran** — itu fakta yang bisa diketahui
   pasti. Menyajikannya sebagai "selalu 0,95% di atas harga sekarang" bukan
   penyederhanaan, melainkan keliru.
2. **"Potential Sweep" selalu menjawab sama.** `nearest` dipilih dari |off|
   terkecil, dan itu permanen Asian Session Low (0,0038) yang bernilai
   negatif — jadi panel menampilkan **"SELL-SIDE LIQUIDITY" selamanya**, di
   kondisi pasar apa pun. Konstanta yang menyamar sebagai analisis.
3. Dua panel untuk hal yang sama dapat menampilkan level yang bertentangan
   untuk instrumen yang sama.

Catatan kaki "level ilustratif" memang ada, tetapi di bawah 14 angka harga
konkret bernama faktual.

Offset itu juga memberi makan **dua mesin**: faktor `liquidity` di Confluence
Engine dan komponen Liquidity Pressure di Gold Pressure — sehingga keduanya
ikut memproduksi nilai yang sebenarnya konstanta.

**Perbaikan:** ketiganya memakai `lqDetectZones()` lewat `xauZonesLive()`.
Sampel belum cukup → komponen `null` (dinyatakan tidak tersedia), bukan skor
netral yang terlihat seperti hasil pengukuran.

### I-3 — Metode SL/TP tidak diungkapkan

SL dan TP adalah persentase tetap dari harga referensi menurut gaya trading
(`STYLE_CFG.intraday`: SL 0,6% · TP 1,4%). Itu metodologi manajemen risiko
yang sah, tetapi tidak dijelaskan di mana pun — pengguna melihat
"SL 4.021,6" dan wajar mengira itu level struktural hasil deteksi.

**Perbaikan:** keterangan metode di kartu sinyal dan di pesan Telegram,
termasuk penegasan bahwa ini **bukan** level order block/FVG hasil deteksi.

### Yang diperiksa dan ternyata sudah benar

- 14 modul intelligence bersih dari angka hardcoded di fungsi render-nya
  (pemindaian otomatis atas blok render masing-masing).
- Tabel bank sentral: ECB dari ECB Data Portal dengan tanggal referensi;
  sisanya berlabel "Referensi manual — belum ada feed OIS/swap live" dan
  diberi badge `insufficient`.
- Sembilan titik alert ditelusuri sumbernya satu per satu.
- Tidak ada elemen penampil angka tanpa `id` yang tersisa (pola yang
  melahirkan temuan Currency Strength dan KPI).

---

## 5. Audit ulang AI Auto Signal Feed

### A-1 — "Confidence %" terbaca sebagai peluang profit

```js
confidence = 58 + |composite| × 45,  dibatasi 58..96
```

Metodenya terdokumentasi, tetapi **tidak terkalibrasi**: tidak ada backtest
maupun umpan balik hasil yang menyetel angka ini. Dua hal membuatnya
berbahaya bila disebut "confidence %":

1. **Lantainya 58.** Setiap sinyal yang lolos gerbang selalu memajang
   minimal "58%", sehingga tidak pernah ada sinyal yang terlihat lemah —
   padahal 58 berarti skor komposit nyaris nol.
2. **Tanda "%"** membuatnya terbaca sebagai peluang menang. Orang menentukan
   ukuran posisi dari angka seperti itu.

§5 mensyaratkan confidence hanya ditampilkan bila "terdokumentasi **dan**
terkalibrasi".

**Perbaikan:** label diubah menjadi "kekuatan sinyal x/100" (skala, bukan
persen) dengan keterangan lengkap. Pesan Telegram — permukaan yang paling
mudah ditindaklanjuti karena terbaca sendirian di ponsel — ikut memuat
sanggahan "BUKAN peluang profit" dan status datanya.

Win rate yang sungguhan tetap ada di panel AI Performance, dihitung dari
hasil TP/SL yang benar-benar tercatat, dan menampilkan "–" bila belum ada.

---

## 6. §8 — Animasi, responsivitas, performa

### R-1 — Tab filter terpotong dan tak terjangkau di Android kecil

`.filter-tabs` adalah flex tanpa wrap maupun scroll. Pada layar 360px
lebarnya 501px, dan karena tidak ada leluhur yang bisa digeser horizontal,
tab di sebelah kanan **terpotong permanen** — bukan sekadar sempit.

Tidak terlihat oleh pemeriksaan overflow dokumen (overflow halaman tetap 0);
terdeteksi dengan membandingkan lebar tiap elemen terhadap lebar viewport
dan menelusuri leluhurnya untuk mencari wadah yang bisa digeser.

**Perbaikan:** `overflow-x:auto` dengan momentum scroll iOS.

### Hasil pengukuran performa (bukan perkiraan)

Ponsel 390×844, CPU di-throttle 4× (setara ponsel kelas menengah):

| Halaman | avg | p50 | p95 | max |
|---|---|---|---|---|
| Dashboard (baseline) | 16,8ms | 16,7ms | 17,3ms | 58,3ms* |
| **Lunar 3D (animasi)** | **16,5ms** | 16,6ms | **18,4ms** | 20,3ms |
| **War Room (partikel)** | **16,6ms** | 17,1ms | **18,7ms** | 21,0ms |
| Dashboard (setelah) | 16,6ms | 16,6ms | 17,5ms | 19,0ms |

*60fps = 16,67ms. Kedua animasi menahan 60fps tanpa frame drop.
\*max 58,3ms pada baseline adalah render awal halaman, bukan animasi.

Loop animasi terbukti berhenti saat halamannya ditinggalkan.

### Responsivitas 27 halaman × 4 ukuran layar

| Ukuran | Overflow halaman | Elemen terpotong |
|---|---|---|
| Android 360px | 0 | 0 (setelah R-1) |
| iPhone 390px | 0 | 0 |
| iPad 820px | 0 | 0 |
| Desktop 1440px | 0 | 0 |

Elemen yang lebih lebar dari layar tetap ada (tabel lebar), tetapi semuanya
berada di dalam wadah yang bisa digeser horizontal — itu desain yang sah.

---

## 7. Tes yang dibuktikan gagal lebih dulu

Tes yang lulus baik dengan maupun tanpa perbaikan tidak membuktikan apa pun.
Dua tes terpenting ronde ini diverifikasi dua arah:

| Tes | Tanpa perbaikan | Dengan perbaikan |
|---|---|---|
| `DATA TERTINGGAL: respons lambat simbol lama tidak menimpa simbol baru` | **GAGAL** — "POC 59,425 … BTC/USDT" muncul saat dropdown di ETH | LULUS |
| `tidak ada elemen terpotong & tak terjangkau di layar 360px` | **GAGAL** — `DIV.filter-tabs w=501` | LULUS |

Versi pertama tes "data tertinggal" sempat **lulus padahal bug-nya ada** —
regex harga tidak cocok karena `fmt()` memberi pemisah ribuan. Asersinya
diganti ke label instrumen yang ditulis panel itu sendiri.

Aturan scanner baru `level-offset-tetap` juga diuji: ia menangkap pola lama
saat `LIQUIDITY_LEVELS_OFFSETS` dikembalikan sementara, dan bersih setelah
dipulihkan.

---

## 8. Yang tetap BELUM diuji

- **Jalur sukses chart** — bahwa widget TradingView benar-benar menggambar
  candle, zoom, scroll, dan indikator. Butuh akses ke tradingview.com yang
  diblokir dari lingkungan kerja ini. Yang diuji otomatis adalah jalur
  GAGAL dan TIMEOUT.
- **Firestore Rules emulator** — 88 kasus, masih BLOCKED (`npm install`
  ditolak registry).
- **Provider sungguhan** — seluruh host membalas `000`.
- **Perangkat Android/iOS fisik dan Safari/WebKit** — pengujian memakai
  Chromium headless dengan emulasi viewport, CPU throttling, dan
  `prefers-reduced-motion`. Itu bukan pengganti perangkat nyata.
