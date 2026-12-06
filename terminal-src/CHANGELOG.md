# CHANGELOG — MSFX Terminal Pro2

## v2.5.0 — Pindah ke Firebase project resmi `msfx-terminal-pro2`

Perubahan **minimal dan terbatas pada konfigurasi**. Tidak ada UI, fitur,
modul, atau logika Firestore Rules yang diubah. Seluruh 74 uji browser
v2.4.0 tetap lulus tanpa penyesuaian.

> ⚠ **Mengganti config bukan berarti registrasi berhasil.** Registrasi
> sungguhan BELUM pernah diuji — seluruh host Firebase membalas `000` dari
> lingkungan kerja. Prosedur uji manual: `docs/FIREBASE_MIGRATION.md`.

### Konfigurasi yang diganti

| # | Berkas | Perubahan |
|---|---|---|
| 1 | `index.html` | `MSFX_FIREBASE_CONFIG` → config Web App `msfx-terminal-pro2` |
| 2 | `index.html` | `MSFX_FIREBASE_IS_LEGACY_PROJECT` → `false` |
| 3 | `package.json` | `--project` pada `test:rules` & `rules:deploy` |
| 4 | `tests/rules/run.js` | `PROJECT_ID` |
| 5 | `firestore.rules` | **komentar kepala saja — logika rule tidak disentuh** |
| 6 | `README.md`, `docs/DEPLOYMENT.md`, `docs/KEY_ROTATION.md`, `docs/AUDIT.md` | perintah & sebutan project |
| — | `backup/index.BASELINE-original.html` | **sengaja TIDAK diubah** — baseline rollback harus tetap byte-per-byte |

`measurementId` **tidak diisi**: config dari Founder tidak menyertakannya
(Analytics belum aktif). Nilai lama tidak dipakai ulang dan tidak ditebak.
`firebase.analytics()` sudah dibungkus try/catch, jadi tidak fatal.

### 🆕 Deteksi ketidakcocokan project browser vs server

Kegagalan migrasi yang paling sering terjadi — dan paling menipu — adalah
frontend sudah menunjuk project baru sementara env var Netlify
`FIREBASE_PROJECT_ID` masih project lama. Gejalanya: **login berhasil**
(ditangani Firebase langsung di browser) tetapi **setiap endpoint data
membalas 401** karena klaim `aud` token tidak cocok. Tidak ada pesan error
di mana pun; yang terlihat hanya terminal kosong.

| Perubahan | Tujuan |
|---|---|
| `health.js` mengembalikan `auth.projectId` | Supaya panel diagnostik bisa membandingkan. Bukan kebocoran: projectId sudah ada di `index.html` yang dikirim ke setiap browser |
| Panel Diagnostik Sistem | Baris "Firebase project (browser)" + "(server)"; menampilkan **⚠ PROJECT TIDAK COCOK** beserta nama env var yang harus diperbaiki |

### 🧪 Tes

- **BARU** `tests/unit/firebase-config.js` — 26 pemeriksaan: nilai persis seperti yang diberikan Founder (dibandingkan terhadap salinan terpisah, bukan terhadap kode yang diuji), konsistensi antar-field (`authDomain`/`storageBucket` turunan `projectId`, `appId` memuat `messagingSenderId`), tidak ada sisa project lama di berkas aktif, backup baseline tetap utuh, tidak ada service account di HTML.
- Uji browser 71 → **74**: bagian 2c menguji pemuatan config baru, keutuhan jalur registrasi/login, dan deteksi ketidakcocokan project.
- Deteksi ketidakcocokan **dibuktikan gagal lebih dulu** saat barisnya dinonaktifkan sementara.
- Total lulus: 191 → **220**.

### Yang TIDAK berubah

UI, seluruh modul intelligence, Lunar 3D, chart, War Room, AI Signal,
logika Firestore Rules, `netlify.toml`, `firestore.indexes.json`, mode
akses terbuka (`TERMINAL_OPEN_ACCESS`), dan Firebase **MSFX Private Chat
Community** — tidak disentuh sama sekali.

Project lama `msfx-terminal-corp` **tidak dihapus dan tidak dibaca**.
Datanya tetap utuh di Google; yang berubah hanya ke mana Terminal menunjuk.

---

## v2.4.0 — BIG SCAN ronde 2: chart, kartu data, modul intelligence, performa

Menuntaskan bagian yang pada v2.3.0 dilaporkan belum dikerjakan: §4 (chart),
sisa §3 (kartu instrumen), sisa §6 (modul intelligence), audit ulang AI Auto
Signal Feed, dan §8 (animasi, responsivitas, performa).

Laporan lengkap: `docs/BIGSCAN-RONDE2.md` · Hasil tes: `docs/TEST_RESULTS.md`.
**Tes lulus: 173 → 191. Tidak ada tes yang dihapus.**

### 🔴 §4 — Chart

| Temuan | Perbaikan |
|---|---|
| **C-1** Chart jadi kotak kosong 560px selamanya saat CDN TradingView tak terjangkau (`onload` tanpa `onerror`/timeout; diukur: `innerHTML.length === 0`) | Empat keadaan: MEMUAT / SIAP / GAGAL / TIMEOUT, dengan alasan + tombol Coba lagi. Termasuk kasus script termuat tapi widget tak menggambar |
| **C-2** "Data tertinggal" — respons lambat BTC menimpa panel ETH di Volume Profile / VWAP / Structure Scanner. `vpLoading`/`vwapLoading` hanya ditulis, tidak pernah dibaca | `panelToken()` / `panelTokenIsCurrent()`; respons usang dibuang. Diterapkan juga di Research Desk & Lunar Historical |
| **C-3** Tinggi chart 560px inline = 66% layar ponsel, tak bisa ditimpa media query | Dipindah ke CSS: `min(440px,58vh)` <820px, `min(380px,54vh)` <480px |

### 🔴 §3 — Kartu instrumen & status data

| Temuan | Perbaikan |
|---|---|
| **S-1** Timestamp heatmap menampilkan jam render, bukan umur data — tetap memasang "09.44.40 WIB" saat semua provider mati | Waktu pembacaan berhasil terakhir, atau "belum ada data live" |
| **S-2** `${sym}USD` membabi buta di 12 tempat → **"USDUSD"** untuk USD/JPY, **"SPXUSD"** untuk S&P 500 | Helper `instLabel()` |
| **S-3** Status hanya di satu pill global; kartu XAU mati tampil identik dengan EUR yang hidup | `symStatusMeta()` — `data-status` + penanda + peredup per kartu, sel heatmap, dan KPI |
| **S-4** KPI Fundamental: angka versi lama yang jauh meleset + klaim naratif "tertinggi sejak Jan 2025", diperbarui lewat **indeks posisi** `kpis[0..5]`, dan tidak dipanggil saat navigasi | Id per kartu, status per instrumen, delta naratif dihapus, updater dipanggil di `goPage` |

### 🔴 §6 — Modul intelligence

| Temuan | Perbaikan |
|---|---|
| **I-1** `updateSmartMoneyZones()` menimpa 10 sel zona dengan offset persen tetap ("Bullish OB (H4)" selalu +0,05–0,25% dari harga, selamanya) — dan bertabrakan dengan `renderXauZonePanels()` | Fungsi dihapus; satu sumber |
| **I-2** Dua Liquidity Map: satu nyata (`lqDetectZones`), satu mengarang 14 level bernama faktual. "Potential Sweep" **selalu** SELL-SIDE karena `nearest` permanen. Offset itu juga memberi makan Confluence Engine & Gold Pressure | Ketiganya memakai detektor nyata; sampel kurang → komponen `null`, bukan skor netral |
| **I-3** Metode SL/TP (±% tetap gaya intraday) tidak diungkapkan — terbaca sebagai level struktural | Keterangan metode di kartu sinyal dan pesan Telegram |

### 🔴 AI Auto Signal Feed

| Temuan | Perbaikan |
|---|---|
| **A-1** "confidence 74%" = `58 + \|composite\| × 45`, **tidak terkalibrasi**, lantai 58 sehingga tidak ada sinyal yang pernah terlihat lemah. Tanda "%" membuatnya terbaca sebagai peluang menang | Label jadi "kekuatan sinyal x/100" + keterangan `CONF_DISCLOSURE`. Pesan Telegram memuat sanggahan "BUKAN peluang profit" + status data |

### 🔴 §8 — Responsivitas & performa

| Temuan | Perbaikan |
|---|---|
| **R-1** `.filter-tabs` 501px pada layar 360px tanpa wadah yang bisa digeser → tab kanan **terpotong permanen**. Tidak terlihat oleh pemeriksaan overflow dokumen | `overflow-x:auto` + momentum scroll iOS |

**Hasil pengukuran** (390×844, CPU throttle 4×): Lunar 3D p95 **18,4ms**,
War Room p95 **18,7ms** — keduanya menahan 60fps. 27 halaman × 4 ukuran
layar: overflow 0, elemen terpotong 0.

### 🧪 Tes

- Browser: 53 → **71 kasus**. Bagian baru: 5f (kartu instrumen), 5g (modul intelligence), 6b (chart), 7c (responsivitas & performa).
- Aturan scanner baru **`level-offset-tetap`** — menangkap tabel konstanta yang dikalikan harga menjadi "level".
- **Dua tes dibuktikan gagal lebih dulu** tanpa perbaikannya; satu tes versi pertama yang lolos palsu diperbaiki asersinya.
- Masih **BLOCKED**: Rules emulator (88 kasus), verifikasi provider, dan jalur sukses chart TradingView.

---

## v2.3.0 — BIG SCAN, perbaikan data karangan, akses terbuka, Lunar 3D

Rilis hasil direktif *"FINAL BIG SCAN, FULL REPAIR & LIVE ACTIVATION"*.
Fokus: **menghapus seluruh nilai karangan dari jalur data**, mematikan gate
premium internal tanpa membuka endpoint terlindungi, dan menghidupkan
Lunar Cycle sebagai visual 3D.

Laporan lengkap: `docs/BIGSCAN.md` · Hasil tes: `docs/TEST_RESULTS.md` ·
Catatan akses untuk integrasi Community: `docs/ACCESS_CHANGES.md`.

### 🔴 Data karangan yang dihapus (temuan BIG SCAN)

| Temuan | Akar masalah | Perbaikan |
|---|---|---|
| **F-1** Bias M15/H1/H4 dari `seededOffset()` — hash nama simbol, bukan data. Flag `aligned` dari situ menggerbangi SELURUH AI Auto Signal Feed | Sinyal BUY/SELL disaring oleh confluence yang tidak pernah ada | `timeframeBias()` memakai `computeRegimeForSymbol()` — sampel harga live sungguhan; tanpa sampel cukup, sinyal **ditahan** dengan alasan |
| **F-2** Grafik mingguan AI Signal: jumlah sinyal & win rate 38–88% dari hash | Dibaca orang sebagai rekam jejak performa | Memakai log nyata `AI_PERF_LOG_KEY`; log kosong → keterangan jujur, bukan angka contoh |
| **F-3** Currency Strength Meter: USD 84/JPY 63/GBP 55/CNY 52/AUD 41/EUR 37 hardcode, berlabel "live · real-time", tidak pernah ditulisi kode | Panel memajang angka beku sambil mengklaim real-time | Dihitung dari perubahan EUR/USD, GBP/USD, USD/JPY; CNY & AUD dihapus karena tidak ada providernya |
| **F-4** Zona XAU level tetap (4048–4158) yang **mengirim notifikasi sungguhan** | Pengguna diperingatkan soal Order Block yang tak pernah terdeteksi | `xauZonesLive()` dari `lqDetectZones()`; tanpa data cukup → tidak ada alert |
| **N-3** `layerSmartMoney()` mengembalikan `seededOffset(sym+'SMC')` saat scanner tak tersedia | Skor karangan masuk Confluence Engine seperti hasil pengukuran | Skor netral + penanda `unavailable` + alasan |

### 🔓 Gate premium internal dimatikan (direktif §2)

Dilakukan sebagai **elevasi role efektif**, bukan `return true` membabi buta:

- `TERMINAL_OPEN_ACCESS` (default aktif) menaikkan pengguna terautentikasi ke tier `vip`.
- `admin_panel`, `publish_research`, `manage_news_events` **tetap khusus admin**.
- Akun `disabled` **tetap ditolak 403** di guard.
- Autentikasi tetap wajib di semua endpoint data — pengguna anonim tetap 401.
- Satu env var mengembalikan kebijakan lama: `TERMINAL_OPEN_ACCESS=false`.
- Label jujur: pill berbunyi `AKSES TERBUKA`, bukan `PREMIUM ✓`; kartu role tetap menampilkan role asli.

### 🌙 Lunar Cycle 3D (direktif §7)

- Emoji statis 🌑 diganti bola Bulan yang digambar di canvas: maria pada posisi selenografis sebenarnya, kawah deterministik, terminator fase yang benar, earthshine di sisi gelap.
- Fase & iluminasi tetap dari perhitungan astronomis yang sudah ada (synodic 29,530588853 hari).
- Rotasi dinyatakan **efek visual yang dipercepat** — Bulan terkunci pasang, jadi tidak diklaim sebagai fakta astronomis.
- Ringan: geometri bola & tekstur dihitung sekali; per frame hanya satu lookup per piksel. dpr dibatasi 2, 30 fps, berhenti saat halaman tidak terlihat, dan `prefers-reduced-motion` dihormati (satu frame statis).

### ✨ Animasi AI Signal (direktif §5)

Spark/glow hanya menyala saat kunci `SIMBOL|AKSI` **benar-benar baru** —
feed dirender ulang tiap pembaruan harga, dan animasi per render akan
memalsukan kebaruan sinyal. Dimatikan pada `prefers-reduced-motion`.

### 🐛 Perbaikan lain

- AI Auto Signal Feed tidak lagi tersangkut di "Memuat sinyal otomatis…" — `goPage('signals')` kini memanggil `renderAutoSignalFeed()`.
- 10 sel zona yang berisi `–` permanen kini terisi keterangan; Order Block & FVG dinyatakan "Detektor belum tersedia" beserta alasannya (butuh candle OHLC).
- Mock server tes berhenti memakai salinan kebijakan entitlement sendiri — memakai `_lib/entitlements.js` asli, supaya tes tidak menguji kebijakan tiruan.
- `lcPhaseSub` tidak lagi teks mati "Astronomical lunar phase calculation".

### 🧪 Tes

- Baru: `tests/unit/bigscan.js` — pemindai struktural yang bisa dijalankan ulang, termasuk aturan **nilai karangan deterministik** yang menangkap kelas cacat `seededOffset`.
- 144 → **173 tes lulus**, 0 gagal.
- Masih **BLOCKED**: 88 kasus Rules emulator (npm diblokir) dan verifikasi provider (host tak terjangkau). Tidak satu pun diklaim lulus.

---

## v2.2.0 — 16 Oktober 2026

Rilis remediasi audit. Fokus: **menutup temuan akses premium**
(`isPremiumUser(){ return true; }`) dengan memindahkan keputusan role dari
browser ke server. Tidak ada fitur yang dihapus; desain, modul, dan animasi
War Room dipertahankan.

Daftar file yang diubah beserta rinciannya: `docs/CHANGED_FILES.md`.

### 🔐 Keamanan — otorisasi

| Perubahan | Alasan |
|---|---|
| `isPremiumUser()` tidak lagi mengembalikan `true` | **Temuan audit utama** — semua pengguna mendapat akses penuh |
| Role diputuskan server lewat `/.netlify/functions/entitlement` | Keputusan di browser bisa diubah siapa pun lewat DevTools |
| Verifikasi Firebase ID token RS256 di backend (`_lib/auth.js`) | Tanpa Admin SDK — hanya kunci publik Google, jadi tidak ada private key di mana pun |
| Endpoint data wajib ID token sah | Dulu **open proxy**: siapa pun di internet bisa menghabiskan kuota API Anda |
| `requireFeature` per endpoint | Otorisasi berbasis role, bukan hanya autentikasi |
| Konten premium tidak ditulis ke DOM saat terkunci | Overlay buram bisa dilewati dengan Inspect Element |
| Fail closed saat entitlement gagal | Kegagalan server tidak boleh berubah jadi akses gratis |
| `role` masuk daftar field terkunci di Rules | Pengguna tidak bisa menaikkan membership sendiri |
| Admin tidak bisa angkat admin baru maupun ubah role sendiri | Satu akun admin yang diretas tidak bisa mencetak admin |
| Poller data berhenti saat belum login | Menghentikan 401 beruntun dan request sia-sia |

### 🔑 Secret

- `backup/index.BASELINE-original.html`: API key Finnhub diganti placeholder
  (1 kemunculan). SHA-256 sebelum/sesudah dicatat di `backup/README.md`.
  Rollback tetap berfungsi penuh.
- `backup/` **tidak lagi dikecualikan** dari scanner — dipindai seperti folder lain.
- Aturan scanner kini mendukung `scope` path; ditambah aturan config Firebase
  di kode server.

### 🧩 Konfigurasi

- Konfigurasi Firebase disentralisasi ke **satu blok** `MSFX_FIREBASE_CONFIG`.
- Flag `MSFX_FIREBASE_IS_LEGACY_PROJECT` + validasi nilai kosong.
- Panel **Diagnostik Sistem** baru di Settings: project Firebase, status
  migrasi, status SDK, role & sumbernya, status backend, env var yang kurang.
- Env var baru: `FIREBASE_PROJECT_ID` (wajib), `REQUIRE_AUTH` (opsional).

### 🧪 Pengujian

| Suite | v2.1.0 | v2.2.0 |
|---|---|---|
| Unit Netlify Functions | 50 ✅ | 50 ✅ |
| **Role & autentikasi** | — | **42 ✅ (baru)** |
| Uji browser | 25 ✅ | **33 ✅** |
| **Lint Firestore Rules** | — | **19 ✅ (baru)** |
| Syntax check | 3 ✅ | 3 ✅ |
| Secret scan | 0 FATAL | 0 FATAL (kini termasuk `backup/`) |
| Uji Rules emulator | 60 ⛔ | 88 ⛔ |
| **Total dijalankan** | **78** | **147** |

### 🐛 Bug yang ditemukan & diperbaiki

| Bug | Ditemukan oleh |
|---|---|
| Parser `lint.js` berhenti di `{` pertama → 7 kegagalan palsu | Lint itu sendiri |
| Cek admin-set-role memotong teks sebelum guard | Lint |
| Poller data berjalan sebelum login → 401 beruntun | Uji browser |
| Suite unit lama berhenti di 401 setelah auth diwajibkan | Uji unit |
| Ekspektasi test `FIREBASE_PROJECT_ID` salah | Uji role-auth |
| Aturan scanner baru menandai blok config yang sah | Secret scan |

### 📝 Dokumentasi baru

`ROLE_SYSTEM.md`, `FIREBASE_MIGRATION.md`, `RULES_CHECKLIST.md`,
`BLOCKERS.md`, `CHANGED_FILES.md`, `backup/README.md`.

### ⚠ Breaking changes

1. **`FIREBASE_PROJECT_ID` wajib di env Netlify.** Tanpa itu seluruh endpoint
   data membalas 401 — login berhasil tapi terminal kosong.
2. **Semua akun kini `member`.** AI Auto Signal terkunci sampai role dinaikkan
   (`ROLE_SYSTEM.md` §4). Ini memang tujuan perbaikannya.
3. **Endpoint data menolak request tanpa ID token.**

### 🚧 Belum selesai

Lima blocker masih terbuka — `docs/BLOCKERS.md`. Yang terpenting: **key
Finnhub lama belum dirotasi** dan **uji Rules emulator belum pernah
dijalankan**. **Terminal ini belum bisa disebut production-ready.**

---

## v2.1.0 — 16 Oktober 2026

Basis: `MSFX_Terminal_Pro2_FIX.html` (15.400 baris), tersimpan utuh di
`backup/index.BASELINE-original.html`.

Legenda: 🔐 keamanan · 📊 integritas data · ✨ fitur baru · 🐛 perbaikan bug ·
🏗 infrastruktur · 📝 dokumentasi

---

### 🔐 Keamanan

| Perubahan | Lokasi | Alasan |
|---|---|---|
| Hapus `const FINNHUB_KEY` dari HTML; semua request Finnhub pindah ke Netlify Function | `index.html` (eks baris 3776, 3915, 4189, 12911, 15251) → `cryptoquote.js`, `news.js` | Key terbaca siapa pun lewat View Source. **Key lama wajib dirotasi** |
| Token Telegram pindah ke `users/{uid}/private/settings` | `handleSaveTelegramSettings`, `sendTelegramNotification`, `populateSettingsForm` | Dulu disimpan di `users/{uid}` yang dibaca **seluruhnya** oleh setiap user yang login → token semua member bocor antar-member |
| Daftar member pindah ke koleksi `members` (hanya `{name, joinedAt}`) | `attachRealtimeListeners`, `handleRegister`, `ensureMemberDirectoryEntry` | Menampilkan nama member tidak perlu membuka akses ke email & status admin semua orang |
| Listener `users` hanya dipasang untuk admin | `attachAdminUsersListener` | Mencegah `permission-denied` di console user biasa, dan tidak mengunduh data yang tidak berhak |
| `isAdmin` tidak bisa ditulis dari client sama sekali | `firestore.rules` | Dulu user bisa `set({isAdmin:true},{merge:true})` lalu halaman Admin terbuka |
| `disabled` ditegakkan server-side via `isActive()` | `firestore.rules` | Dulu hanya dicek di frontend — bisa dilewati dengan memanggil SDK langsung |
| `news_events` & `content_research`: tulis admin saja | `firestore.rules` + guard `requireAdmin()` | Dulu siapa pun yang login bisa menambah/menghapus event komunitas |
| Anti-spoofing di `community_chat` (uid harus `auth.uid`, batas panjang, timestamp wajar) | `firestore.rules` | Mencegah menyamar sebagai user lain |
| Hapus ketergantungan ke `api.allorigins.win` | `news.js` | Proxy CORS publik pihak ketiga tanpa SLA; setiap headline user melewati server yang tidak kita kontrol |
| Security header: CSP, HSTS, X-Frame-Options, Permissions-Policy | `netlify.toml` | Deploy drag-and-drop tidak punya header sama sekali |
| Rate limit per IP + allowlist input di semua function proxy | `_lib/respond.js`, tiap function | Proxy tanpa keduanya = kuota API Anda bisa dipakai siapa saja |
| Redaksi `token=`/`apikey=` dari semua pesan error | `_lib/http.js` | Mencegah key masuk log Netlify |

### 📊 Integritas data

| Perubahan | Lokasi | Alasan |
|---|---|---|
| Hapus `fallbackFundamentalNews` & `fallbackResearchNews` | `index.html` | Headline **ditulis sendiri** dengan atribusi "Cache · Bloomberg FX" dan "Cache · Forex Factory". Diganti state UNAVAILABLE yang jujur |
| Probabilitas FOMC → `NOT AVAILABLE` | `fedwatch.js`, FedWatch dashboard | Dulu menampilkan snapshot 29 Jul 2026 dengan kalimat "Pasar **saat ini** memberi 61,3%…" — berumur ±3 bulan |
| Arsip probabilitas diberi banner **ARSIP** | `renderFedWatchHistChart` | Masih berguna sebagai referensi historis, tapi harus jelas bukan data berjalan |
| Hapus Buy/Sell probability (32/42/74/55) | `renderFedWatchDrivers` (eks `renderFedWatchAiBias`) | Angka tanpa dasar perhitungan apa pun |
| CPI/NFP live dari FRED; arsip berlabel `MANUAL SNAPSHOT (29 Jul 2026)` | `macroCpi()`, `macroNfp()`, `computeMacroPipeline()` | Dulu hardcode rilis Juni 2026 tanpa label |
| Jadwal rilis dari FRED release dates | `getUpcomingMacroEvents`, `predNextReleaseLine` | Dulu `nextRelease` hardcode bertanggal 12 Agu 2026 — sudah lewat dua bulan |
| `forecast` selalu `null` untuk data live | `intelfeed.js` | FRED tidak menerbitkan consensus. Lebih baik kosong daripada dikarang |
| Status feed dihitung dari umur data nyata | `computeFeedStatus()` | Dulu `liveOK ? 'Live' : 'Markets Open'` — sekali `true` tidak pernah kembali `false` |
| Badge feed berita: LIVE / CACHE SERVER (STALE) / UNAVAILABLE | `setFundFeedBadge()` | Dulu teks "Live" hijau di-hardcode di HTML |
| `changePercent` boleh `null`, tidak dipaksa `0` | `quote.js`, `fetchQuote()` | `0` terbaca sebagai "tidak bergerak" — itu klaim yang berbeda dari "tidak tahu" |
| Finnhub `c:0/pc:0` = tidak tersedia, bukan harga 0 | `cryptoquote.js` | — |
| Twelve Data `{status:"error"}` HTTP 200 tetap dianggap gagal | `quote.js` | Kalau tidak, pesan error tersimpan sebagai "harga" |
| FRED `"."` → `null`, bukan `0` | `intelfeed.js`, `fedwatch.js` | `0` akan merusak perhitungan yield/inflasi |
| Item berita tanpa timestamp dibuang | `news.js` | Dulu bisa lolos tanpa waktu terbit |
| Komponen `fundamental` Bias Engine → `DATA INSUFFICIENT` saat kosong | `layerFundamental()` | Dulu memberi skor −0,6 begitu saja saat data tidak ada |
| Faktor `eventprob` Confluence pakai rate path proxy, `null` kalau tidak ada | `CONFLUENCE_FACTORS` | Dulu `-top.pct/70` dari probabilitas hardcode |
| `confidence` research = cakupan data, maksimum 80% | `macroCoverageConfidence()` | Dulu `Math.max(hikeSum, holdSum, cutSum)` dari probabilitas hardcode |

### ✨ Fitur baru

| Fitur | Lokasi |
|---|---|
| **War Room — Buyer vs Seller Battle**: canvas animasi, dua kubu, gelombang energi, partikel, garis depan bergerak, pressure meter, metrik momentum/volatility/TF alignment, chip per timeframe | `renderWarroomBattle()`, `warroomComputePressure()`, modul `WB` |
| War Room: status `BUYER DOMINANT` / `SELLER DOMINANT` / `BALANCED` / `CONFLICTED` / `INSUFFICIENT DATA` | idem |
| War Room: deteksi lonjakan tekanan dengan cooldown 20 detik (anti alarm palsu) | `WB_SURGE_THRESHOLD`, `WB_SURGE_COOLDOWN_MS` |
| War Room: mode reduced-motion (otomatis dari preferensi sistem + tombol manual) | `wbPrefersReducedMotion()`, `#wbMotionToggle` |
| War Room: loop animasi **berhenti total** saat panel tidak terlihat / tab disembunyikan | `IntersectionObserver` + `visibilitychange` |
| Tabel cakupan kalender FOMC 2026–2030 dengan status per tahun | `renderFedWatchCoverage()` |
| `RATE PATH PROXY` berlabel sebagai pengganti probabilitas | `buildRatePathProxy()`, `macroFedOutlook()` |
| Endpoint diagnostik `/.netlify/functions/health` | `health.js` |
| Guard admin di UI dengan pesan jelas | `requireAdmin()`, `applyAdminOnlyUI()` |
| Validasi format bot token & chat ID Telegram | `handleSaveTelegramSettings` |
| Error handler untuk semua `onSnapshot` | `firestoreListenerError()` |

### 🐛 Bug yang diperbaiki

| Bug | Ditemukan oleh | Dampak |
|---|---|---|
| `Cannot access 'MACRO_POLL_MS' before initialization` | `tests/integration/browser.js` | **Mematikan seluruh aplikasi** — login, semua menu, semua tombol |
| `Cannot access 'dataFreshness' before initialization` | `tests/integration/browser.js` | Sama |
| Cache stale fallback tidak berfungsi (`get()` menghapus entri kedaluwarsa) | `tests/unit/run.js` | Function membalas error padahal ada data layak sebagai STALE |
| `fwActiveMeetingId` menunjuk rapat Januari 2026 (sudah lewat) | Review | Tab FedWatch membuka rapat yang sudah lewat |

### 🏗 Infrastruktur

- Struktur project Netlify lengkap (sebelumnya satu file drag-and-drop)
- 6 Netlify Functions: `quote`, `cryptoquote`, `news`, `intelfeed`, `fedwatch`, `health`
- Modul bersama: `_lib/http.js` (timeout, retry, backoff, redaksi), `_lib/cache.js` (TTL, dedup, stale), `_lib/respond.js` (rate limit, CORS, guard)
- `netlify.toml` dengan redirect `/api/*`, security headers, CSP
- `firestore.rules` (ditulis dari pemetaan akses nyata), `firestore.indexes.json`, `firebase.json`
- `.env.example`, `package.json`, `.gitignore`
- Suite pengujian: 50 unit test, 25 uji browser, 60 uji Rules, syntax check, secret scan, verifikasi provider, screenshot

### 📝 Dokumentasi

`AUDIT.md`, `MODULE_STATUS.md`, `PROVIDERS.md`, `ENV_VARS.md`, `DEPLOYMENT.md`,
`KEY_ROTATION.md`, `TESTING.md`, `TEST_RESULTS.md`, `ROLLBACK.md`,
`LIMITATIONS.md`, `CHANGELOG.md`, `README.md`, `docs/screenshots/`,
`docs/test-logs/`

---

## Yang TIDAK diubah (sengaja)

- Desain, tata letak, navigasi, dan skema warna
- Decision Engine v1.0, Smart Money, Liquidity Map, Derivatives Intel,
  Lunar Cycle, Market DNA, Trap Detector, Volatility/Trend/Session Intelligence,
  Academy, Journal, Portfolio, Alert Engine — logikanya tidak disentuh
- Tidak ada halaman yang dihapus atau diganti mockup
- **Firebase MSFX Private Chat Community tidak disentuh sama sekali**
- Label `orderflow` di Bias Engine & Gold Pressure (lihat `LIMITATIONS.md` §L-7)

## Breaking changes

1. **Harus deploy seluruh folder**, bukan `index.html` saja. Tanpa function,
   modul forex/FedWatch/makro tidak akan terisi.
2. **Token Telegram lama tidak terbaca lagi.** User perlu mengisi ulang sekali
   di Settings. Bersihkan sisa field lama — `KEY_ROTATION.md` §4.
3. **Admin pertama harus di-set manual** di Firebase Console (`isAdmin: true`).
   Tidak ada jalur dari dalam aplikasi — ini disengaja.
4. **Key Finnhub lama harus dirotasi.** Sudah terekspos publik.
