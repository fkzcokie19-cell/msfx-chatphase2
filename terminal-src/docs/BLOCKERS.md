# BLOCKER — HAL YANG MEMERLUKAN TINDAKAN ANDA

Per 17 Oktober 2026, v2.5.0.

**Terminal ini BELUM boleh disebut production-ready.** Lima blocker di bawah
masih terbuka, dan tiga di antaranya adalah blocker keamanan/pengujian.

Tidak ada blocker yang tertutup pada v2.3.0 — semuanya memerlukan akses
jaringan atau wewenang yang tidak dimiliki lingkungan kerja ini. Yang
bertambah pada rilis ini hanyalah B-6 di bawah.

---

## 🔴 B-1. API key Finnhub lama belum dirotasi — KEAMANAN

| | |
|---|---|
| **Status** | Terbuka. Hanya Anda yang bisa menutupnya |
| **Risiko** | Key pernah disajikan ke setiap pengunjung lewat `index.html` publik. Siapa pun yang pernah membukanya masih memegangnya, dan key itu **masih aktif sampai Anda mencabutnya** |
| **Yang sudah saya lakukan** | Key dihapus dari `index.html`, dari dokumentasi, dan dari file backup (diganti placeholder). Scanner memastikan tidak ada jejak tersisa |
| **Yang TIDAK bisa saya lakukan** | Mencabut key di dashboard Finnhub — itu akun Anda |
| **Tindakan** | `docs/KEY_ROTATION.md` §1 — buat key baru, set env Netlify, deploy ulang, **baru** cabut yang lama |
| **Perkiraan waktu** | 10 menit |

> Menghapus key dari file **tidak** membuatnya aman. Itu dua hal berbeda.

## 🔴 B-2. Uji Firestore Rules belum pernah dijalankan — PENGUJIAN

| | |
|---|---|
| **Status** | Terbuka. 88 kasus ditulis, **0 dijalankan** |
| **Penyebab** | `npm install` diblokir egress proxy lingkungan build — `registry.npmjs.org` membalas **HTTP 403**. Diperiksa ulang pada sesi ini: masih sama |
| **Akibat** | Rules sudah lolos analisis statis (19/19), tapi **perilaku sesungguhnya belum diverifikasi**. Lint membaca teks aturan; emulator benar-benar mencoba operasinya |
| **Tindakan** | `npm install && npm run test:rules` → harus `88 lulus, 0 gagal`. Butuh Node ≥20 dan Java |
| **Perkiraan waktu** | 3 menit |
| **Kalau tidak bisa** | Checklist manual di `docs/RULES_CHECKLIST.md` §C — ±15 menit, mencakup kasus terpenting |

**Jangan deploy Rules ke produksi sebelum ini hijau.**

## 🟡 B-3. Verifikasi project Firebase baru — config SUDAH dipasang

| | |
|---|---|
| **Status** | Config terpasang di kode (v2.5.0). **Verifikasi end-to-end belum dilakukan** |
| **Project** | `msfx-terminal-pro2` — nilai disalin persis dari Founder, 26 pemeriksaan otomatis lulus |
| **Yang sudah pasti** | Config tepat & konsisten, tidak ada sisa project lama di berkas aktif, jalur kode registrasi/login utuh, tidak ada kredensial server di HTML |
| **Yang BELUM diverifikasi** | Bahwa registrasi sungguhan berhasil. Seluruh host Firebase membalas `000` dari lingkungan kerja — tidak ada akun yang pernah dibuat |

**Lima hal yang harus Anda kerjakan di Console/Netlify sebelum menguji:**

1. Authentication → Sign-in method → aktifkan **Email/Password**
2. Firestore Database → **Create database**
3. `npm run rules:deploy` → terapkan Rules ke project baru
4. Authentication → Settings → **Authorized domains** → tambahkan domain Netlify
5. Netlify env: **`FIREBASE_PROJECT_ID = msfx-terminal-pro2`**

Nomor 5 paling menipu: tidak ada error di layar login, tetapi setiap
endpoint data membalas 401 karena klaim `aud` token tidak cocok. Panel
**Settings → Diagnostik Sistem** sekarang membandingkan project browser vs
server dan menampilkan **⚠ PROJECT TIDAK COCOK** kalau berbeda —
pemeriksaan itu ditambahkan khusus untuk kegagalan ini.

**Prosedur uji lengkap (5 uji):** `docs/FIREBASE_MIGRATION.md` bagian
"Pengujian registrasi & penyimpanan data".

**Jangan** membuat dokumen `users/{uid}` manual lewat Console kalau
registrasi gagal — itu menutupi kegagalan, bukan memperbaikinya.

## 🟠 B-4. Provider belum diverifikasi dengan panggilan sungguhan — DATA

| | |
|---|---|
| **Status** | Terbuka |
| **Penyebab** | Egress ke `api.twelvedata.com`, `finnhub.io`, `api.stlouisfed.org`, `data-api.ecb.europa.eu` diblokir di lingkungan build (diperiksa ulang sesi ini: masih tertutup), dan API key memang belum ada |
| **Akibat** | Di `MODULE_STATUS.md` provider ditandai **PENDING VERIFY**, bukan LIVE VERIFIED. Jalur kodenya diuji dengan respons berbentuk sama persis seperti dokumentasi resmi, tapi itu bukan verifikasi provider |
| **Yang sudah terverifikasi langsung** | `gold-api.com` (respons nyata diterima) dan kalender FOMC `federalreserve.gov` (halaman dibaca) |
| **Tindakan** | Setelah deploy: `node tests/integration/providers.js https://<situs>` — lalu perbarui `MODULE_STATUS.md` sesuai hasil nyata |
| **Perkiraan waktu** | 10 menit |

## 🟠 B-5. Akun admin pertama harus dibuat manual — OPERASIONAL

| | |
|---|---|
| **Status** | Terbuka, dan **ini disengaja** |
| **Kenapa** | `isAdmin` dan `role: 'admin'` sengaja tidak bisa ditulis dari aplikasi — termasuk oleh admin. Supaya satu akun admin yang diretas tidak bisa mencetak admin baru |
| **Tindakan** | Daftar normal → Firebase Console → Firestore → `users/{uid}` → set `isAdmin: true` |
| **Perkiraan waktu** | 2 menit |

---

## Yang SUDAH tertutup pada v2.2

| Temuan | Bukti |
|---|---|
| `isPremiumUser(){ return true; }` | Role diputuskan server; 42 uji kriptografi + 5 uji browser |
| Endpoint data sebagai open proxy | Semua endpoint data menolak tanpa ID token sah (401) — diuji |
| Role bisa dipalsukan lewat browser | Query string & header `X-Role` diabaikan — diuji |
| Kegagalan server membuka fitur premium | Fail closed — diuji |
| Konten premium tetap ada di DOM saat terkunci | Tidak dirender sama sekali — diuji |
| Key lama di `backup/` | Diganti placeholder; `backup/` kini ikut dipindai scanner |
| Konfigurasi Firebase tersebar | Disentralisasi ke satu blok |
| Rules tanpa aturan role | 16 kasus role ditambahkan + lint 19/19 |

---

## Urutan yang disarankan

1. **B-1** rotasi key (10 mnt) — paling mendesak, tidak bergantung apa pun
2. **B-2** uji Rules (3 mnt) — sebelum menyentuh produksi
3. **B-3** kirim config Firebase → saya lanjutkan migrasi
4. **B-5** buat admin pertama (2 mnt, setelah deploy)
5. **B-4** verifikasi provider (10 mnt, setelah deploy)

B-1 dan B-2 bisa dikerjakan sekarang juga, paralel, tanpa menunggu saya.


---

## 🟡 B-6. Putuskan kapan gate membership dinyalakan kembali

| | |
|---|---|
| **Status** | Terbuka — keputusan ada pada Anda |
| **Konteks** | Direktif §2 meminta gate premium internal dimatikan untuk tahap pengujian Terminal mandiri. Itu sudah dilakukan, dan default-nya **aktif** (akses terbuka) |
| **Risiko bila dibiarkan** | Setiap akun terdaftar mendapat seluruh fitur non-admin. Aman selama tahap pengujian internal; **tidak** untuk peluncuran publik berbayar |
| **Cara menutup** | Set env var di Netlify: `TERMINAL_OPEN_ACCESS = false`, lalu deploy ulang. Kebijakan `FEATURE_POLICY` lama langsung berlaku |
| **Bukti jalur ini bekerja** | Uji browser `GATE BISA DIHIDUPKAN ULANG: TERMINAL_OPEN_ACCESS=false mengunci lagi` |
| **Yang perlu diputuskan sebelum itu** | Empat hal di `docs/ACCESS_CHANGES.md` §5 — sumber kebenaran role, pemetaan tier Community, perlakuan akun tanpa membership, dan siapa admin pertama |

**Catatan keamanan:** mematikan gate TIDAK membuka apa pun yang dilindungi.
`admin_panel`, `publish_research`, `manage_news_events` tetap khusus admin;
akun `disabled` tetap ditolak 403; seluruh endpoint data tetap menuntut ID
token sah. Lihat `docs/ACCESS_CHANGES.md` §3 untuk tabel buktinya.


---

## 🟡 B-7. Verifikasi chart TradingView setelah deploy

| | |
|---|---|
| **Status** | Terbuka — hanya bisa Anda lakukan di lingkungan dengan akses internet penuh |
| **Konteks** | Host `s3.tradingview.com` tidak terjangkau dari lingkungan kerja ini, jadi yang teruji otomatis hanya jalur **GAGAL** dan **TIMEOUT** (keduanya PASS) |
| **Belum terverifikasi** | Bahwa widget benar-benar menggambar candle, bahwa zoom/scroll/indikator berfungsi, dan bahwa pergantian simbol/timeframe membangun ulang chart dengan benar |
| **Cara menutup (5 menit setelah deploy)** | Buka halaman **Charts** → chip status harus berbunyi **CHART SIAP** (hijau) dengan simbol, interval, dan jam render. Lalu: ganti simbol → chart berganti; ganti timeframe → candle berganti; cubit/zoom di ponsel → chart ikut, halaman tidak ikut ter-zoom |
| **Kalau chip berbunyi GAGAL MEMUAT** | Alasannya tertulis di chip dan di dalam kotak chart. Penyebab tersering: pemblokir iklan, kebijakan jaringan kantor, atau `frame-src` CSP. `netlify.toml` sudah mengizinkan `s3.tradingview.com` dan `*.tradingview.com` |

**Catatan:** kegagalan memuat chart sekarang **tidak lagi diam**. Sebelum
v2.4.0 kondisi ini berakhir sebagai kotak hitam 560px tanpa penjelasan.
