# ENVIRONMENT VARIABLES — MSFX Terminal Pro2

Daftar ini dibuat dari **kode yang benar-benar memakainya**, bukan daftar contoh.
Cari `process.env.` di `netlify/functions/` untuk memverifikasi sendiri.

Tempat mengisi: **Netlify → Site configuration → Environment variables**.
Jangan pernah menaruh nilainya di `netlify.toml`, `index.html`, atau repository.

---

## WAJIB

### `FIREBASE_PROJECT_ID`

| | |
|---|---|
| **Fungsi** | Memverifikasi Firebase ID token di sisi server (klaim `iss` & `aud`) dan membaca `users/{uid}.role` |
| **Dipakai function** | `entitlement.js` + **seluruh endpoint data** lewat `_lib/auth.js` |
| **Nilai (v2.5.0)** | **`msfx-terminal-pro2`** — harus sama persis dengan `MSFX_FIREBASE_CONFIG.projectId` di `index.html` |
| **Cara dapat** | Firebase Console → Project settings → General → Project ID |
| **⚠ Saat migrasi** | Project berubah dari `msfx-terminal-corp` → `msfx-terminal-pro2` pada v2.5.0. Env var ini **tidak ikut berubah sendiri** — harus diset manual di Netlify |
| **Kalau kosong** | `entitlement` dan **semua endpoint data membalas 401**. Login tetap berhasil, tapi terminal kosong total |
| **Kalau SALAH (project lain)** | Sama — setiap token ditolak karena `aud` tidak cocok. Ini kesalahan paling sering saat migrasi project |
| **Cek cepat** | `curl -s <situs>/.netlify/functions/health \| jq '.auth'` → `projectId` harus berbunyi `msfx-terminal-pro2` |
| **Cek di UI** | Settings → Diagnostik Sistem → baris "Firebase project (server)" harus hijau dan berbunyi "cocok". Kalau merah **⚠ PROJECT TIDAK COCOK**, env var ini yang salah |

### `REQUIRE_AUTH` (opsional, default aktif)

| | |
|---|---|
| **Fungsi** | Menyalakan/mematikan kewajiban ID token pada endpoint data |
| **Default** | Kosong = `true` = **wajib**. Biarkan kosong di produksi |
| **`false`** | Hanya untuk debugging lokal. **Seluruh endpoint data menjadi proxy terbuka** yang bisa dipakai siapa pun dengan kuota API Anda |
| **Terlihat di** | `health` → `auth.enforced` dan peringatan merah di Settings → Diagnostik Sistem |

### `TERMINAL_OPEN_ACCESS` (opsional, default **akses terbuka**)

| | |
|---|---|
| **Fungsi** | Menyalakan/mematikan **gate membership internal Terminal** (paywall premium) |
| **Default** | Kosong = akses terbuka **aktif** — tahap pengujian Terminal mandiri, sesuai direktif §2 |
| **`false` / `0` / `off` / `no`** | Kebijakan membership normal berlaku kembali: `ai_auto_signal` & `telegram_alerts` menuntut role `premium` |
| **Yang TIDAK ikut terbuka** | `admin_panel`, `publish_research`, `manage_news_events` tetap khusus `admin`; akun `disabled` tetap ditolak 403; semua endpoint data tetap menuntut ID token sah |
| **Terlihat di** | Respons `entitlement` → `openAccess`, `effectiveRole`, `accessNote`; dan di UI sebagai pill `AKSES TERBUKA` (bukan `PREMIUM`) |
| **Catatan** | Role asli pengguna tidak pernah diubah — di database maupun di custom claim. Yang dinaikkan hanya role *efektif* untuk sesi berjalan |
| **Sebelum peluncuran berbayar** | Set ke `false`. Lihat `docs/BLOCKERS.md` B-6 dan `docs/ACCESS_CHANGES.md` |

### `TWELVE_DATA_API_KEY`

| | |
|---|---|
| **Fungsi** | Harga spot forex, metal, dan indeks |
| **Provider** | Twelve Data — <https://twelvedata.com> |
| **Dipakai function** | `quote.js` |
| **Endpoint** | `GET https://api.twelvedata.com/quote?symbol=<SYM>&apikey=<KEY>` |
| **Modul yang mati tanpa ini** | EUR/USD, GBP/USD, USD/JPY, WTI, Brent, SPX, NDX, VIX, US10Y/US2Y intraday, DXY estimasi, Currency Strength, sebagian Bias Engine & Confluence |
| **Cara dapat** | Daftar gratis → Dashboard → **API Keys** → salin. Instan, tanpa kartu kredit |
| **Batas free tier** | **8 request/menit, 800 request/hari** |
| **Yang harus diperhatikan** | Indeks (SPX/NDX/VIX/DXY) dan yield sering **butuh plan berbayar**. Kalau tidak tersedia, UI menampilkan OFFLINE — itu benar, bukan kerusakan. Provider membalas HTTP 200 dengan `{"status":"error"}` untuk kasus ini; function sudah menanganinya |
| **Kalau kosong** | Function membalas `503` + `dataStatus: "NOT CONFIGURED"`. **Tidak ada harga tebakan** |

### `FINNHUB_API_KEY`

| | |
|---|---|
| **Fungsi** | Harga crypto + feed berita |
| **Provider** | Finnhub — <https://finnhub.io> |
| **Dipakai function** | `cryptoquote.js`, `news.js` |
| **Endpoint** | `/api/v1/quote?symbol=BINANCE:BTCUSDT` · `/api/v1/news?category=forex` |
| **Modul yang terpengaruh** | BTC/ETH/SOL; News & Sentiment (masih jalan dengan Google News RSS saja, tapi lebih sedikit sumber) |
| **Cara dapat** | Daftar gratis → Dashboard → API Key. Instan |
| **Batas free tier** | 60 request/menit |
| **Yang harus diperhatikan** | `/quote` untuk `OANDA:*` (forex/metal) dan `/calendar/economic` **butuh plan berbayar**. Keduanya sengaja tidak dipakai |
| **⚠ Rotasi wajib** | Key lama sudah terekspos di HTML publik. **Harus dirotasi** sebelum go-live — `KEY_ROTATION.md` |

### `FRED_API_KEY`

| | |
|---|---|
| **Fungsi** | Seluruh data makro resmi + jadwal rilis + target rate Fed |
| **Provider** | FRED, Federal Reserve Bank of St. Louis |
| **Dipakai function** | `intelfeed.js`, `fedwatch.js` |
| **Endpoint** | `/fred/series/observations`, `/fred/releases/dates` |
| **Seri** | `CPIAUCSL`, `PCEPI`, `PAYEMS`, `UNRATE`, `DGS10`, `DGS2`, `DFEDTARL`, `DFEDTARU` |
| **Modul yang mati tanpa ini** | Macro Intelligence, Macro Overview, Fundamental, Prediction Intelligence, FedWatch (target rate & rate path proxy), kalender ekonomi, komponen makro di Bias Engine & Confluence |
| **Cara dapat** | <https://fredaccount.stlouisfed.org/apikeys> — buat akun gratis, **key langsung terbit**. Tanpa persetujuan manual, tanpa kartu kredit |
| **Batas free tier** | 120 request/menit — jauh di atas kebutuhan (function cache 15–30 menit) |
| **Yang harus diperhatikan** | FRED **tidak menyediakan consensus forecast**. `forecast` akan selalu `null` dan itu memang benar |
| **Kalau kosong** | `intelfeed` membalas `errors.releases`, UI menampilkan `MANUAL SNAPSHOT (29 Jul 2026)` yang **berlabel jelas**, bukan diklaim live |

---

## OPSIONAL

### `ALLOWED_ORIGINS`

| | |
|---|---|
| **Fungsi** | Membatasi origin yang boleh memakai Netlify Functions dari browser (CORS) |
| **Dipakai** | semua function, lewat `_lib/respond.js` |
| **Format** | dipisah koma, tanpa spasi: `https://situs-anda.netlify.app,https://terminal.msfx.id` |
| **Kalau kosong** | **Tidak ada header CORS sama sekali** = hanya same-origin. Ini default yang aman — function tidak otomatis jadi proxy publik |
| **Isi kalau** | Terminal diakses dari domain lain (mis. nanti disematkan di situs utama MSFX) |

### `FEDFUNDS_FUTURES_PROVIDER` dan `FEDFUNDS_FUTURES_API_KEY`

| | |
|---|---|
| **Fungsi** | Mengaktifkan implied probability FOMC (CME FedWatch style) |
| **Status sekarang** | **Tidak ada provider free tier yang menyediakan kontrak 30-Day Fed Funds futures (CME ZQ).** Karena itu `fedwatch` mengembalikan `probabilities: null` |
| **Kalau nanti berlangganan** | Isi dua variabel ini, lalu implementasikan `fetchFuturesCurve()` di `netlify/functions/fedwatch.js` — kontrak respons sudah disiapkan di sana. Jangan lupa aktifkan kembali panel probabilitas di `renderFedWatchDetail()` |
| **Biaya** | Berbayar. **Tidak diaktifkan tanpa persetujuan Anda** |

---

## BUKAN ENVIRONMENT VARIABLE

### Firebase Web config

`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`,
`appId`, `measurementId` tetap berada di dalam `index.html`.

Itu **bukan secret**: identifier publik yang memang dirancang untuk dikirim ke
browser. Memindahkannya ke env var tidak menambah keamanan sedikit pun, karena
nilainya tetap harus sampai ke client.

Pengamanan yang benar untuk ini ada tiga lapis, dan **semuanya harus aktif**:

1. **Firestore Security Rules** — `firestore.rules` di paket ini.
2. **Pembatasan domain pada API key**
   Google Cloud Console → *APIs & Services* → *Credentials* → pilih
   *Browser key (auto created by Firebase)* → **Application restrictions:
   HTTP referrers** → tambahkan hanya domain produksi Anda
   (mis. `https://msfx-terminal-pro2.netlify.app/*`).
3. **Authorized domains Firebase Auth**
   Firebase Console → Authentication → Settings → *Authorized domains* —
   hapus domain yang tidak dipakai.

### Bot token Telegram

Milik **masing-masing user**, diisi sendiri di halaman Settings, disimpan di
`users/{uid}/private/settings`. **Jangan pernah** menaruh bot token milik MSFX
sebagai env var frontend.

### Service account / Admin SDK

**Tidak dipakai di project ini.** Kalau nanti dipakai (mis. untuk endpoint admin
yang perlu melewati Rules), ingat: **Admin SDK melewati Firestore Security Rules
sepenuhnya**, jadi function wajib memverifikasi ID token pengguna
(`admin.auth().verifyIdToken()`) **dan** memeriksa `isAdmin` di Firestore sebelum
melakukan apa pun. Simpan private key sebagai env var Netlify, bukan file repo.

---

## CARA MEMASTIKAN KONFIGURASI SUDAH BENAR

```bash
curl -s https://<situs-anda>.netlify.app/.netlify/functions/health | jq
```

Respons melaporkan `configured: true/false` per variabel — **tidak pernah
nilainya**. Kalau `ready: false`, `missingRequired` menyebut mana yang kurang.
