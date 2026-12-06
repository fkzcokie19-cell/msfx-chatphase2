# LAPORAN BIG SCAN — MSFX Terminal Pro2 v2.3.0

Memenuhi direktif §1 ("BIG SCAN seluruh source code") dan §12 butir 4
("laporan BIG SCAN beserta akar masalah").

Pemindaian dijalankan oleh `tests/unit/bigscan.js` — perkakas baru yang bisa
dijalankan ulang kapan saja (`node tests/unit/bigscan.js --json`), bukan
pembacaan manual sekali pakai.

---

## 1. Ringkasan

| | Sebelum | Sesudah |
|---|---|---|
| Temuan FATAL | 4 kelas (lihat §2) | **0** |
| Elemen ber-id yang tidak pernah diisi kode | 48 | **29** (sisanya wadah layout, §4) |
| Nilai karangan pada jalur data | 3 titik | **0** |
| Handler HTML tanpa definisi | 0 | 0 |
| Endpoint dipanggil tapi tidak ada | 0 | 0 |
| `Math.random` pada jalur data | 0 (9 semuanya partikel animasi) | 0 |
| Tes otomatis yang lulus | 144 | **173** |

Baris `index.html`: 17.195 → **17.980** (bertambah karena modul Bulan 3D,
currency strength, detektor zona, dan animasi spark).

---

## 2. Temuan FATAL dan akar masalahnya

### F-1 — Bias multi-timeframe dikarang, dan ia menggerbangi seluruh AI Signal

**Yang ditemukan** (`index.html`, `timeframeBias()`):

```js
const m15 = aiVerdict(chg + seededOffset(sym+'M15') * 1.0);
const h1  = aiVerdict(chg + seededOffset(sym+'H1')  * 0.6);
const h4  = aiVerdict(chg + seededOffset(sym+'H4')  * 0.3);
const aligned = m15.cls === h1.cls && h1.cls === h4.cls && m15.cls !== '';
```

`seededOffset()` adalah hash deterministik dari sebuah string — bukan data
pasar. Jadi "bias M15/H1/H4" sebenarnya **satu angka yang sama** (perubahan
harian) ditambah tiga konstanta karangan per simbol.

**Akar masalah:** ini bukan kelalaian kecil. `aligned` adalah flag yang
menyaring SELURUH AI Auto Signal Feed — hanya instrumen "selaras di 3
timeframe" yang boleh keluar sebagai BUY/SELL. Artinya sinyal disaring oleh
confluence yang tidak pernah ada, lalu ditampilkan dengan label
"⭐ Selaras di 3 timeframe".

**Mengapa lolos selama ini:** hasilnya stabil, masuk akal, dan tidak pernah
error. Tidak seperti `Math.random()`, hash deterministik terlihat persis
seperti perhitungan sungguhan.

**Perbaikan:** `timeframeBias()` sekarang memanggil `computeRegimeForSymbol()`
— mesin yang sudah ada di terminal ini dan benar-benar membaca buffer sampel
harga live (`regimeSeries[sym]`), menghitung realized volatility, slope tren,
dan range ratio per jendela waktu. Kalau sampel belum cukup, fungsi
mengembalikan `insufficient: true` dan feed **menahan sinyal** sambil
menyebutkan alasannya.

Catatan jujur yang kini muncul di UI: jendela diukur dari sampel harga sesi
(±1 sampel/menit), **bukan candle broker**. Label diubah dari "timeframe"
menjadi "jendela waktu" supaya tidak diklaim sebagai candle exchange.

---

### F-2 — Grafik mingguan AI Signal adalah rekam jejak karangan

**Yang ditemukan** (`renderAISignalWeekChart()`):

```js
const seed  = seededOffset('aiweek'+d+i);
const count = Math.max(4, Math.round(9 + seed*7));
const win   = Math.max(38, Math.min(88, Math.round(58 + seed*22)));
```

Jumlah sinyal dan **win rate 38–88%** dikarang, tetap sama selamanya, dan
identik untuk semua pengguna.

**Akar masalah:** grafik seperti ini dibaca orang sebagai rekam jejak
performa. Ini bentuk data palsu yang paling merugikan karena bisa dipakai
sebagai dasar mempertaruhkan uang.

**Perbaikan:** memakai log yang sama dengan panel AI Performance
(`AI_PERF_LOG_KEY` di localStorage — event `created`, `tphit`, `slhit`).
Hari tanpa data tampil kosong; log kosong seluruhnya menampilkan keterangan
jujur, bukan angka contoh.

---

### F-3 — Currency Strength Meter: angka beku berlabel "real-time"

**Yang ditemukan** (`index.html` baris ~3190):

```html
<span id="csLiveNote">live · dari EUR/GBP/JPY real-time</span>
<div class="bar-fill pos" id="csFillUSD" style="width:84%"></div><span id="csNumUSD">84</span>
…
<div class="bar-row"><span class="ccy">CNY</span>…<span class="num">52</span></div>
```

USD 84, JPY 63, GBP 55, CNY 52, AUD 41, EUR 37 — semuanya tetap di dalam
HTML, lengkap dengan lebar bar tetap. **Tidak ada satu baris JavaScript pun**
yang pernah menulis ke elemen-elemen itu. CNY dan AUD bahkan tidak punya
`id`, sehingga mustahil diperbarui.

**Perbaikan:** `renderCurrencyStrength()` menghitung dari perubahan harian
EUR/USD, GBP/USD, USD/JPY yang benar-benar diambil:

```
EURUSD +x% → EUR +x, USD −x        USD = (−x −y +z)/3
GBPUSD +y% → GBP +y, USD −y        EUR = x   GBP = y   JPY = −z
USDJPY +z% → USD +z, JPY −z        skor = 50 + (nilai/1.0%) × 50, dipotong 0..100
```

CNY dan AUD **dihapus** dari panel karena tidak ada providernya — lebih baik
hilang daripada dikarang. Label status kini mengikuti `getDataStatus()`
(LIVE/DELAYED/SEBAGIAN/OFFLINE), dan tanpa pembacaan yang berhasil panel
menolak menampilkan angka.

---

### F-4 — Zona XAU karangan yang mengirim notifikasi sungguhan

**Yang ditemukan:**

```js
const xauZones = [
  {name:'Order Block Bullish (H4)', lo:4048, hi:4056},
  …
  {name:'FVG Bearish (H4)', lo:4095, hi:4101}
];
```

Tujuh level harga pasti, tidak pernah berubah, tidak berasal dari data.
Yang membuatnya berbahaya: `checkZoneAlerts()` memakainya untuk **mengirim
alert** — *"Harga XAUUSD memasuki Order Block Bullish (H4) (4048–4056)"*.
Harga emas memang berada di sekitar rentang itu, jadi notifikasi tersebut
benar-benar berbunyi dan terasa sahih.

**Perbaikan:** `xauZonesLive()` mengambil zona dari `lqDetectZones()` —
detektor yang sama dengan Liquidity Map, yang membaca sampel harga live dan
mencari swing high/low, equal highs/lows, serta status swept/untouched.
Tanpa data cukup: **tidak ada alert sama sekali**.

---

## 3. Temuan non-FATAL yang diperbaiki

| # | Temuan | Perbaikan |
|---|---|---|
| N-1 | 10 sel zona (`zoneObH4Bull` dst.) berisi `–` permanen — elemen ada, tidak pernah ditulisi | `renderXauZonePanels()`: Liquidity Zones diisi detektor; Order Block & FVG dinyatakan "Detektor belum tersedia" + alasannya (butuh candle OHLC) |
| N-2 | AI Auto Signal Feed menampilkan "Memuat sinyal otomatis…" selamanya kalau provider mati — `goPage('signals')` memanggil `renderSignalsPage()` tapi tidak `renderAutoSignalFeed()` | Keduanya dipanggil saat navigasi |
| N-3 | `layerSmartMoney()` mengembalikan `seededOffset(sym+'SMC')` saat scanner tidak tersedia — skor karangan masuk Confluence Engine seperti hasil pengukuran | Skor netral + penanda `unavailable` + alasan |
| N-4 | `lcPhaseSub` berisi teks mati "Astronomical lunar phase calculation" — klaim tanpa isi | Menampilkan tanggal perhitungan, konstanta synodic, dan status animasi |
| N-5 | Mock server tes punya **salinan kebijakan entitlement sendiri** — uji browser menguji kebijakan tiruan, bukan yang berjalan di produksi | Memanggil `_lib/entitlements.js` yang asli |
| N-6 | Tes "panel AI Auto Signal ter-render" lulus hanya karena placeholder "Memuat…" | Tes menolak placeholder |

---

## 4. Temuan yang DIPERIKSA dan ternyata bukan cacat

Dicatat supaya tidak dipermasalahkan lagi di audit berikutnya.

| Dugaan | Hasil pemeriksaan |
|---|---|
| 9 pemakaian `Math.random()` | Semuanya posisi/kecepatan partikel animasi War Room (`wbSeedParticles`). Tidak menyentuh harga atau skor. **Sah.** |
| `const add` / `const chg` terdefinisi berkali-kali | Helper lokal di blok berbeda (block scope). Tabrakan sungguhan akan jadi SyntaxError dan ditangkap `syntax-check.js`. **Sah.** |
| 3 `fetch` tanpa try/catch | `fetchQuote()` dan `fetchTwelveDataQuote()` sengaja melempar error ke pemanggil; kedua pemanggil terbukti punya `try/catch` / `.catch()`. **Sah.** |
| Kartu killzone (`kzAsia`/`kzLondon`/`kzNY`) terlihat statis | Hidup lewat `getElementById(z.id)` dengan id dari konfigurasi. **Sah.** |
| 29 elemen ber-id sisa | Wadah layout (`*Tabs`, `*Toolbar`, `sideNav`, `chatForm`) yang digayakan lewat class, bukan panel data. **Sah.** |
| Array `markets` berisi harga awal | Nilai awal sebelum fetch pertama; badge menyatakan OFFLINE/AWAITING sampai ada pembacaan berhasil (diuji di `browser.js` §5b). **Sah.** |

Pemindai versi pertama menghasilkan **6 FATAL + 5 WARN palsu** karena
heuristiknya terlalu kasar. Penyebab dan perbaikannya dicatat di komentar
kepala `tests/unit/bigscan.js` supaya tidak terulang:

1. `data-group-id="markets"` cocok dengan `/\bid="/` karena `-` adalah batas kata.
2. App ini memakai helper `$=id=>document.getElementById(id)`.
3. `Math.random` untuk partikel itu sah — perlu nama fungsi pembungkus, bukan konteks satu baris.
4. `const` senama di blok berbeda bukan duplikat.
5. Fungsi yang sengaja melempar error bukan bug.

---

## 5. Hasil pemindaian terakhir

```
BIG SCAN — MSFX Terminal Pro2
  index.html: 17.980 baris
  fungsi terdefinisi: 635 (599 deklarasi, 37 const/let)
  handler atribut HTML: 32 (hilang: 0)
  elemen ber-id: 513 (tidak dirujuk: 29 — semuanya wadah layout)
  endpoint dipanggil: 7 · function: 7 (hilang: 0)
  Math.random: 9 (visual/id: 9, perlu diperiksa: 0)
  nilai karangan deterministik: 1 (pada jalur data: 0)
  fetch: 19 (error hilang: 0, dilempar ke pemanggil: 2)

BIG SCAN — 0 FATAL, 1 WARN, 4 INFO
```

Laporan mesin: `docs/test-logs/bigscan.json`.

---

## 6. Yang BELUM diperiksa oleh BIG SCAN

Dicatat jujur, karena pemindai statis punya batas:

- **Perilaku Firestore Rules** — perlu emulator. `npm install` diblokir di
  lingkungan kerja ini (HTTP 403 dari registry), jadi 88 kasus uji Rules
  **BLOCKED**, belum pernah dijalankan. Lihat `docs/BLOCKERS.md` B-2.
- **Respons provider sungguhan** — seluruh host provider tidak terjangkau
  dari lingkungan ini (`000`). Status provider tetap *PENDING VERIFY*, dan
  tidak ada satu pun yang diklaim LIVE. Lihat `docs/PROVIDERS.md`.
- **Order Block & FVG** — tidak ada detektornya; terminal belum punya candle
  OHLC. Dinyatakan apa adanya di UI, tidak dikarang.
- **Rendering di perangkat Android/iOS sungguhan** — diuji pada Chromium
  headless dengan viewport ponsel (390×844) dan `prefers-reduced-motion`,
  bukan pada perangkat fisik.
