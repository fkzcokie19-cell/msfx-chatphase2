# LAPORAN AUDIT — MSFX Terminal Pro2

> **Pembaruan v2.2.0 (16 Okt 2026).** Audit lanjutan menemukan bahwa
> `isPremiumUser()` masih mengembalikan `true` — seluruh pengguna mendapat
> akses penuh. Temuan itu dan empat temuan terkait sudah ditutup; rinciannya
> di bagian **§8 REMEDIASI v2.2** pada akhir dokumen ini.

**Tanggal audit:** 16 Oktober 2026
**File yang diaudit:** `MSFX_Terminal_Pro2_FIX.html` — 15.400 baris, 1.169.031 byte, satu file HTML
**Salinan utuh file asli:** `backup/index.BASELINE-original.html` (tidak disentuh sama sekali)
**Firebase project:** `msfx-terminal-pro2` (sejak v2.5.0; audit ini ditulis saat project masih `msfx-terminal-corp`)

Seluruh file dibaca, bukan dicuplik. Inventaris di bawah dihasilkan dari pemindaian
kode aktual (nav item, `<section class="page">`, deklarasi fungsi, pemanggilan
`fetch`, pemanggilan `db.collection`), bukan dari daftar nama modul di prompt.

---

## 1. RINGKASAN EKSEKUTIF

File aslinya jauh lebih baik dari yang biasa saya temui: hanya ada **3 pemakaian
`Math.random()`** di seluruh file dan tidak satu pun dipakai untuk memalsukan harga
atau indikator. Banyak modul sudah punya state `DATA INSUFFICIENT` yang benar, dan
komentarnya jujur tentang keterbatasan provider.

Tetapi ada **5 masalah tingkat kritis** dan dua di antaranya adalah kebocoran
keamanan nyata yang bisa dieksploitasi hari ini oleh siapa pun yang punya akun:

| # | Temuan | Dampak | Status |
|---|--------|--------|--------|
| K-1 | API key Finnhub di-hardcode di HTML | Key terbaca siapa pun lewat View Source; kuota bisa dihabiskan orang lain | **DIPERBAIKI** — key dipindah ke Netlify Function. **Key lama WAJIB dirotasi**, lihat `KEY_ROTATION.md` |
| K-2 | Bot token Telegram semua user bisa dibaca semua user | Siapa pun yang punya akun bisa mengambil bot token member lain dan mengirim pesan atas nama bot mereka | **DIPERBAIKI** — token pindah ke `users/{uid}/private/settings`, Rules menolak akses pihak lain (admin sekalipun) |
| K-3 | User bisa mengangkat dirinya jadi admin | `db.collection('users').doc(uid).set({isAdmin:true},{merge:true})` lalu halaman Admin terbuka | **DIPERBAIKI** — `isAdmin` tidak bisa ditulis dari client sama sekali |
| K-4 | 3 Netlify Function yang dipanggil frontend tidak pernah ada | Forex/komoditas, FedWatch, dan kalender makro tidak pernah terisi sejak awal | **DIPERBAIKI** — `quote`, `fedwatch`, `intelfeed` ditulis (+ `cryptoquote`, `news`, `health`) |
| K-5 | Dashboard FOMC menampilkan probabilitas 29 Juli 2026 sebagai "saat ini" | Angka berumur ±3 bulan disajikan sebagai pricing pasar hari ini | **DIPERBAIKI** — probabilitas dinyatakan `NOT AVAILABLE`; arsip lama diberi label ARSIP |

Satu temuan tingkat sedang yang juga ditangani: **headline berita karangan**
(`fallbackFundamentalNews`) yang diatribusikan ke "Bloomberg FX" dan
"Forex Factory". Sudah dihapus seluruhnya.

---

## 2. INVENTARIS APLIKASI

### 2.1 Struktur file

| Bagian | Baris | Isi |
|--------|-------|-----|
| `<head>` + CSS inline | 1 – ±3.700 | ±3.000 baris CSS, favicon base64 |
| HTML body & 29 `<section class="page">` | ±1.550 – 3.745 | Sidebar 27 nav item, layar auth, app shell |
| Script CDN | 3.746 – 3.752 | Lucide, Firebase compat 10.13.0 (app/auth/firestore/analytics) |
| Script Firebase init | 3.753 – 3.773 | `firebaseConfig` + guard kalau SDK gagal dimuat |
| Script utama (IIFE besar) | 3.774 – ±15.350 | **11.584 baris** — seluruh logika aplikasi |
| Script MSFX Intel | ±15.359 – akhir | 260 baris, modul event/notifikasi terpisah |

**Risiko struktural:** satu IIFE 11.584 baris berarti **satu error sinkron di mana
pun menghentikan seluruh sisa script** — termasuk login dan navigasi. File asli
sudah punya mitigasi untuk ini (`setTimeout(refreshAIAll, 0)`) dengan komentar
yang menjelaskan persis gejalanya. Selama pengerjaan, uji browser menangkap
**3 kejadian baru dari kelas bug yang sama** (lihat §6).

### 2.2 Halaman (27 nav item, 29 section)

`msfxintel`, `dashboard`, `markets`, `charts`, `intelligence`, `smartmoney`,
`derivatives`, `flowpositioning`, `macro`, `lunar`, `regime`, `warroom`,
`marketdna`, `biasengine`, `goldpressure`, `trapdetector`, `confluence`,
`signals`, `prediction`, `fundamental`, `newssentiment`, `research`,
`mytrading`, `alerts`, `community`, `admin`, `settings`

Sub-tab (`data-tab`): `markets/watchlist/screener/volumescanner/volatilityscanner/
multiscreener/breadth/sessionanalysis`, `smartmoney/liquidity/liquiditymap`,
`aisignal/signals/ai/aiassistant/aiperf`, `fundamental`.

Semua 27 halaman diuji terbuka tanpa exception — lihat `TEST_RESULTS.md` §3.

### 2.3 Dependensi eksternal

| Host | Dipakai untuk | Catatan |
|------|---------------|---------|
| `www.gstatic.com` | Firebase compat SDK 10.13.0 | Dipin ke versi tetap — baik |
| `unpkg.com` | `lucide@latest` | **`@latest` tidak dipin** — perubahan di hulu bisa merusak ikon kapan saja. Dicatat di `LIMITATIONS.md` |
| `s3.tradingview.com` | Widget chart | iframe pihak ketiga |
| `api.gold-api.com` | Harga spot XAU | Gratis, tanpa key, CORS terbuka |
| `fapi.binance.com` | Derivatives BTC (OI, funding, long/short) | Gratis, tanpa key |
| `api.telegram.org` | Kirim notifikasi (token milik user) | Dipanggil dari browser user sendiri |
| ~~`finnhub.io`~~ | ~~Quote, news, kalender~~ | **DIHAPUS dari client** → pindah ke function |
| ~~`api.allorigins.win`~~ | ~~Proxy CORS Google News RSS~~ | **DIHAPUS** → RSS diambil server-side |

---

## 3. TEMUAN KEAMANAN (RINCI)

### K-1 — API key Finnhub di-hardcode (KRITIS)

```
baris 3776 (file asli):
const FINNHUB_KEY = "d8vv4e1r…hrm558g";   // disamarkan di dokumen ini
```

Dipakai di 4 tempat: quote crypto (3915), news (4189), kalender ekonomi (12911),
dan modul MSFX Intel (15251).

Karena `index.html` dikirim utuh ke setiap pengunjung, key ini bisa dibaca tanpa
login — cukup View Source. Key ini **harus dianggap sudah bocor permanen**.

**Perbaikan:** seluruh request berpindah ke `netlify/functions/cryptoquote.js` dan
`netlify/functions/news.js`; key hanya ada di environment variable Netlify.
Dibuktikan oleh uji browser: tidak ada string key di DOM, tidak ada request ke
`finnhub.io` dari browser.
**Tindakan yang masih harus Anda lakukan:** rotasi key di dashboard Finnhub.
Langkahnya di `KEY_ROTATION.md`.

### K-2 — Bot token Telegram bocor antar-user (KRITIS)

Dua baris yang berdiri sendiri-sendiri terlihat wajar, tapi bersama-sama jadi
kebocoran:

```js
// menyimpan token di dokumen profil
db.collection('users').doc(uid).set({ telegramBotToken, telegramChatId, ... }, {merge:true});

// setiap user yang login mengunduh SELURUH koleksi users
usersUnsub = db.collection('users').onSnapshot(...)
```

Artinya setiap member yang login memegang salinan bot token milik semua member
lain di memori browsernya.

**Perbaikan:** token pindah ke subcollection `users/{uid}/private/settings`.
Rules: `allow read, write: if isOwner(uid)` — admin pun tidak diberi akses.
Daftar member publik dipindah ke koleksi `members` yang hanya berisi
`{name, joinedAt}`, sehingga email dan status admin tidak lagi ikut terbaca semua
orang. Diverifikasi di uji browser dan di suite Rules
(`tests/rules/run.js` §3, kasus "A TIDAK bisa baca token Telegram milik B").

### K-3 — Eskalasi role jadi admin (KRITIS)

Penjaga satu-satunya adalah frontend:
```js
if(currentProfile && currentProfile.isAdmin === true) { /* tampilkan menu Admin */ }
```
Tanpa Rules yang membatasi, user bisa menulis `isAdmin:true` ke dokumennya
sendiri, reload, dan halaman Admin terbuka — termasuk kemampuan menonaktifkan
akun orang lain.

**Perbaikan:** `isAdmin` masuk daftar field terkunci. Tidak bisa ditulis oleh
pemilik, **dan tidak bisa ditulis oleh admin** — hanya lewat Firebase Console /
Admin SDK. Pendaftaran wajib `isAdmin:false`.

### K-4 — Vandalisme data bersama (SEDANG)

`handleAddNewsEvent()` dan `deleteNewsEvent()` tidak punya pengecekan apa pun;
`publishCmsResearch()` juga. Setiap user yang login bisa menambah event palsu
atau menghapus seluruh countdown CPI/NFP milik komunitas.

**Perbaikan:** tulis = admin saja (Rules + guard UI dengan pesan yang jelas).

### K-5 — Akun yang dinonaktifkan masih bisa menulis (SEDANG)

Cek `disabled` hanya ada di `startSession()` dan listener profil — keduanya di
frontend, bisa dilewati dengan memanggil SDK langsung.

**Perbaikan:** `isActive()` di Rules mengecek flag `disabled` di server untuk
semua operasi tulis.

### Temuan keamanan minor lain

- **XSS berita** sudah ditangani di file asli (`cleanNewsText`, `safeHttpUrl`,
  `escapeAttr`) — dipertahankan sebagai lapisan kedua walau sanitasi sekarang
  juga dilakukan di server.
- **Tidak ada security header** pada deploy drag-and-drop. Ditambahkan di
  `netlify.toml` (CSP, HSTS, X-Frame-Options, Permissions-Policy). CSP disusun
  dari host yang benar-benar dipakai — menambah provider baru berarti harus
  menambah host-nya di sana juga.
- **Firebase Web API key** (`AIza...`) tetap ada di HTML. Itu **bukan** kebocoran:
  identifier publik yang memang dirancang untuk frontend. Pengamanannya lewat
  Firestore Rules + pembatasan HTTP referrer di Google Cloud Console.

---

## 4. TEMUAN INTEGRITAS DATA

### D-1 — Netlify Functions yang tidak pernah ada (KRITIS)

Frontend memanggil tiga endpoint:
`/.netlify/functions/quote`, `/fedwatch`, `/intelfeed`.

Deployment saat ini adalah **drag-and-drop satu file HTML**, jadi tidak ada
`netlify/functions/` sama sekali. Ketiganya membalas 404. Konsekuensinya:

- forex, metal, WTI, Brent, SPX, NDX, VIX, US10Y, US2Y → tidak pernah terisi;
- FedWatch jatuh ke data hardcode;
- kalender ekonomi kosong.

Kode frontend-nya sudah menangani kegagalan ini dengan benar (badge OFFLINE),
jadi tidak ada data palsu — tapi sebagian besar terminal memang mati.

**Perbaikan:** keenam function ditulis dan diuji (50 unit test).

### D-2 — Probabilitas FOMC hardcode disajikan sebagai live (KRITIS)

```
FOMC_MEETINGS[].probs, updatedAt:'29 Jul 2026 08:35 EDT'
```
UI menampilkannya dengan kalimat *"Pasar **saat ini** memberi 61,3% probabilitas…"*,
lengkap dengan bar chart, gauge, perbandingan "hari sebelumnya"/"minggu
sebelumnya", dan grafik histori. Semua angka itu tidak pernah berubah sejak file
dibuat. Per 16 Oktober 2026, usianya ±2,5 bulan.

Turunannya menyebar jauh: `computeMacroPipeline()` menurunkan `fedBias` dari
`hikeSum`, dan itu dipakai Decision Engine, Daily Brief, Risk Warning, AI Market
Bias, Confluence Engine (faktor `eventprob`), dan Trade of the Day.

**Perbaikan:** lihat §5.

### D-3 — Buy/Sell probability yang dikarang (KRITIS)

```js
if(bias==='Hawkish'){ buyPct=32; ... } else if(bias==='Dovish'){ buyPct=74; ... }
const confidence = Math.min(96, Math.round(Math.max(data.top.pct, 55)));
```
Angka 32/42/74/55 tidak punya dasar perhitungan apa pun — dipilih per label bias.
**Perbaikan:** panel diganti readout driver makro dengan status data per komponen.

### D-4 — Headline berita karangan dengan atribusi media nyata (KRITIS)

```js
const fallbackFundamentalNews = [
  { title: "The Fed menahan suku bunga di 3.50–3.75%, nada Kevin Warsh lebih hawkish…",
    source: "Cache · Bloomberg FX" }, ...
```
Judul ini ditulis sendiri, diberi atribusi ke Bloomberg dan Forex Factory, dan
tampil setiap kali sumber live gagal. **Perbaikan:** dihapus total; diganti state
UNAVAILABLE yang menyebut sumber mana yang gagal.

### D-5 — Data CPI/NFP hardcode + jadwal rilis yang sudah lewat (SEDANG)

`CPI_DATA` (rilis Juni 2026) dan `NFP_DATA` (Juni 2026), dengan
`nextRelease: { date:'2026-08-12', estimated:true }` — tanggal yang sudah lewat
dua bulan. **Perbaikan:** live dari FRED; arsip lama berlabel
`MANUAL SNAPSHOT (29 Jul 2026)`; jadwal rilis dari FRED release dates.

### D-6 — Status "Live" yang tidak pernah kembali false (SEDANG)

```js
pill.innerHTML = liveOK ? 'Live' : 'Markets Open';
```
`liveOK` sekali `true` tidak pernah di-reset, jadi pill menulis "Live" walau
seluruh feed sudah mati berjam-jam. Label alternatifnya, "Markets Open", juga
menyesatkan — terdengar normal padahal artinya tidak ada satu pun harga live
yang pernah masuk. **Perbaikan:** `computeFeedStatus()` menghitung ulang dari umur
pembacaan terakhir → `LIVE` / `DELAYED · Nm` / `STALE · Nm` / `DATA OFFLINE`.

### D-7 — Proxy disebut sebagai order flow (SEDANG)

Modul Flow & Positioning, Gold Pressure, dan Bias Engine memakai komponen
bernama `orderflow`. Sumber sebenarnya: **BTC perpetual futures Binance** sebagai
proxy risk-asset, karena XAUUSD tidak punya data derivatives gratis yang setara.
File asli sudah menyebut ini di komentar dan di disclaimer UI beberapa modul —
yang kurang adalah konsistensi label.

**Perbaikan:** War Room (modul baru) memakai label eksplisit
`ESTIMATED BUYER/SELLER PRESSURE` dan menyebut secara tertulis bahwa ini bukan
order flow, bukan volume, bukan open interest, bukan order book. Label di modul
lama tidak diubah agar tidak merusak fitur yang sudah berjalan — dicatat sebagai
pekerjaan lanjutan di `LIMITATIONS.md` §L-7.

### D-8 — Nilai seed harga di array `markets` (RENDAH)

```js
["XAU","Gold Spot",4045.90,-0.35,"OANDA:XAU_USD"], ...
```
Angka ini tampil sebelum fetch pertama berhasil. File asli sudah memberi komentar
jujur ("fallback values shown until live fetch resolves"). Dengan perbaikan D-6,
status feed sekarang menyatakan `DATA OFFLINE` selama belum ada pembacaan nyata,
jadi angka seed tidak lagi tampil di bawah badge "Live".

---

## 5. PERUBAHAN PADA FED RATE PROBABILITY DASHBOARD

Permintaan: perluas sampai 2030.

Yang bisa dipenuhi secara jujur, diverifikasi langsung dari
<https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm> (16 Okt 2026):

| Tahun | Rapat terdata | Status menurut Federal Reserve |
|-------|---------------|--------------------------------|
| 2026 | 8 / 8 | Terjadwal resmi |
| 2027 | 8 / 8 | Dipublikasikan sebagai *Future Year*; Fed menyatakan tanggal bersifat **tentative** sampai dikonfirmasi pada rapat sebelumnya |
| 2028 | 1 / 8 | Hanya 25–26 Januari 2028 yang sudah diumumkan |
| 2029 | 0 / 8 | **Belum dipublikasikan** |
| 2030 | 0 / 8 | **Belum dipublikasikan** |

Dashboard sekarang menampilkan tabel cakupan ini secara eksplisit, dengan kartu
"2029 & 2030 — BELUM DIPUBLIKASIKAN FED" di deretan tab. Mengisi 2029–2030 dengan
pola "8 rapat per tahun" akan menghasilkan jadwal fiktif, jadi tidak dilakukan.

**Probabilitas per rapat: `NOT AVAILABLE`.** Implied probability dihitung dari
harga 30-Day Fed Funds futures (CME ZQ). CME tidak menyediakan feed gratis, dan
dua provider free tier yang dievaluasi (Finnhub, Twelve Data) tidak menyediakan
kontrak tersebut. Panel menyebutkan alasan ini dan apa yang dibutuhkan agar bisa
aktif.

**Pengganti yang bisa diverifikasi:** `RATE PATH PROXY` — spread US 2Y Treasury
yield terhadap titik tengah target Fed. Berlabel PROXY, `isProbability:false`,
dengan 4 keterbatasan yang ditulis apa adanya (bukan probabilitas CME; hanya arah
agregat ~2 tahun; mengandung term premium; DGS2 adalah penutupan harian).

---

## 6. BUG YANG DITEMUKAN SELAMA PENGERJAAN

Tiga bug dari kelas yang sama, semuanya ditemukan oleh `tests/integration/browser.js`
dan tidak akan terlihat dari membaca kode:

| Bug | Penyebab | Gejala di browser |
|-----|----------|-------------------|
| `Cannot access 'MACRO_POLL_MS' before initialization` | `pollMacroLive()` dipanggil di baris ±4.330, `const MACRO_POLL_MS` dideklarasikan di baris ±12.700 | **Login, semua menu, dan semua tombol mati** |
| `Cannot access 'dataFreshness' before initialization` | `computeFeedStatus()` dipanggil dari `renderAll()` awal | Sama — seluruh script berhenti |
| Cache stale fallback tidak berfungsi | `cache.get()` menghapus entri kedaluwarsa, sehingga tidak tersisa untuk fallback saat provider gagal | Function membalas error padahal ada data lama yang layak disajikan sebagai STALE |

Dua yang pertama diperbaiki dengan `setTimeout(...,0)` dan `try/catch`, dengan
komentar panjang di kode yang menjelaskan kenapa — supaya tidak dihapus orang
lain di kemudian hari. Yang ketiga diperbaiki di `_lib/cache.js` dan ditutup
dengan unit test.

---

## 7. YANG TIDAK DIUBAH (SENGAJA)

- Desain, tata letak, dan navigasi — tidak ada halaman yang dihapus atau diganti mockup.
- Decision Engine v1.0, Smart Money, Liquidity Map, Derivatives Intel, Lunar Cycle,
  Market DNA, Trap Detector, Volatility/Trend/Session Intelligence, Academy,
  Journal, Portfolio, Alert Engine — logikanya tidak disentuh.
- Firebase MSFX Private Chat Community — **tidak disentuh sama sekali**, sesuai instruksi.
- Label `orderflow` di modul lama (lihat D-7) — diperbaiki di modul baru saja,
  agar tidak ada regresi pada modul yang sudah berjalan.

Changelog lengkap per-perubahan: `CHANGELOG.md`.
Daftar keterbatasan yang masih ada: `LIMITATIONS.md`.


---

# 8. REMEDIASI v2.2 — AKSES PREMIUM & OTORISASI

## 8.1 Temuan utama

```js
function isPremiumUser(){ return true; }
```

Satu baris, dampak penuh: **setiap pengguna** mendapat akses ke fitur premium,
termasuk pengunjung yang baru mendaftar. Dan karena berada di dalam HTML yang
dikirim ke browser, memperbaikinya dengan membaca field lain **di browser**
tidak akan menyelesaikan apa pun — siapa pun bisa mengubah hasilnya lewat
DevTools.

Perbaikannya karena itu bukan mengganti kondisinya, melainkan **memindahkan
keputusannya ke server**.

## 8.2 Temuan turunan

| # | Temuan | Dampak |
|---|---|---|
| R-1 | Endpoint data adalah **open proxy** | Siapa pun di internet bisa memanggil `/quote`, `/news`, `/intelfeed`, `/fedwatch` dan menghabiskan kuota API berbayar Anda. Tidak ada autentikasi sama sekali |
| R-2 | Tidak ada konsep role | Hanya ada `isAdmin` boolean. Tidak ada member/premium/vip |
| R-3 | Konten premium tetap ada di DOM | Lock-overlay hanya memburamkan (`filter: blur`). Datanya tetap bisa dibaca lewat Inspect Element |
| R-4 | Konfigurasi Firebase tersebar | Nilai project ada di 12 lokasi berbeda — mengganti project berarti berburu satu per satu |
| R-5 | `backup/` dikecualikan dari scanner secret | File baseline berisi API key yang pernah bocor, dan ikut terbawa dalam ZIP yang dibagikan |

## 8.3 Perbaikan

**Role diputuskan server.** Browser memanggil
`/.netlify/functions/entitlement` dengan Firebase ID token. Server
memverifikasi tanda tangan RS256 token itu dengan kunci publik Google, lalu
menentukan role dari custom claim → `users/{uid}.role` → default `member`.
Browser hanya merender jawabannya.

**Tanpa Firebase Admin SDK.** Verifikasi hanya butuh kunci publik, jadi tidak
ada service account private key di mana pun. Saat perlu membaca `role` dari
Firestore, function memakai **ID token milik pengguna itu sendiri** — sehingga
pembacaan itu tetap tunduk pada Firestore Rules, persis seperti dari browser.

**Penegakan berlapis:**

| Lapis | Mekanisme |
|---|---|
| UI | Panel terkunci, menu disembunyikan — dianggap bisa dilewati |
| Render | Konten premium tidak ditulis ke DOM sama sekali |
| Endpoint | Tanpa ID token sah → 401 |
| Entitlement | Role tidak cukup → 403 |
| Rules | `role`/`isAdmin` tidak bisa ditulis client |

**Fail closed.** Kalau `/entitlement` tidak terjangkau, seluruh fitur berbayar
tertutup dan kartu Status Akun berbunyi "BELUM TERVERIFIKASI". Kegagalan
server tidak pernah berubah menjadi akses gratis.

## 8.4 Verifikasi

| Suite | Kasus | Hasil |
|---|---|---|
| `tests/unit/role-auth.js` | 42 | ✅ lulus |
| `tests/integration/browser.js` §2b | 5 | ✅ lulus |
| `tests/rules/lint.js` | 19 | ✅ lulus |
| `tests/rules/run.js` §11 | 16 | ⛔ butuh emulator |

Suite `role-auth.js` memakai kriptografi sungguhan: keypair RSA dan sertifikat
X.509 dibuat dengan openssl, setiap ID token benar-benar ditandatangani RS256,
dan kode produksi memverifikasinya dengan `crypto.verify`. Token palsu ditolak
karena tanda tangannya memang tidak sah — bukan karena test menyatakan begitu.

## 8.5 Yang masih terbuka

Lima blocker, rinciannya di `BLOCKERS.md`. Dua yang paling penting: **key
Finnhub lama belum dirotasi** dan **uji Rules di emulator belum pernah
dijalankan**. Selama keduanya terbuka, terminal ini **belum bisa disebut
production-ready**.
