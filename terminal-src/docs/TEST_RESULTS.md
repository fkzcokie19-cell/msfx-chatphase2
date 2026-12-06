# HASIL TES — MSFX Terminal Pro2 v2.4.0

Direktif: *"Laporkan PASS, FAIL, dan BLOCKED berdasarkan tes yang
benar-benar dijalankan. Jangan mengarang hasil tes atau menyebut sistem
production-ready jika pengujian penting belum selesai."*

Semua angka di bawah ini adalah keluaran perintah yang benar-benar
dijalankan di lingkungan kerja ini. Yang tidak bisa dijalankan ditandai
**BLOCKED**, bukan diasumsikan lulus.

---

## 1. Ringkasan

| Suite | Perintah | Hasil |
|---|---|---|
| Unit — Netlify Functions | `node tests/unit/run.js` | **PASS** — 50 lulus, 0 gagal |
| Role & autentikasi | `node tests/unit/role-auth.js` | **PASS** — 51 lulus, 0 gagal |
| Syntax check `index.html` | `node tests/unit/syntax-check.js` | **PASS** — 3 blok inline OK, 0 error |
| Secret scan | `node tests/unit/secret-scan.js` | **PASS** — 0 FATAL, 2 info |
| Lint Firestore Rules (statis) | `node tests/rules/lint.js` | **PASS** — 19 lulus, 0 gagal, 0 peringatan |
| BIG SCAN struktural | `node tests/unit/bigscan.js` | **PASS** — 0 FATAL, 1 WARN, 4 INFO |
| Browser end-to-end | `node tests/integration/browser.js` | **PASS** — 71 lulus, 0 gagal |
| **Firestore Rules (emulator)** | `npm run test:rules` | **BLOCKED** — 88 kasus belum pernah dijalankan |
| **Verifikasi provider sungguhan** | `node tests/integration/providers.js` | **BLOCKED** — semua host tidak terjangkau |
| **Jalur sukses chart TradingView** | — | **BLOCKED** — CDN tidak terjangkau dari sini |

**Total lulus: 191.** Tidak ada yang gagal. Tiga hal BLOCKED.

---

## 2. Rincian uji browser (71 kasus, Chromium headless)

| Bagian | Kasus | Hasil |
|---|---|---|
| 1. Boot & error fatal | 3 | PASS |
| 2. Login & app shell | 3 | PASS |
| 2b. Gating role / akses terbuka (§2) | 6 | PASS |
| 3. Navigasi semua halaman (27) | 2 | PASS |
| 4. War Room buyer-vs-seller | 8 | PASS |
| 5. Kontrak function & label status data | 4 | PASS |
| 5b. Kejujuran label status data | 3 | PASS |
| 5c. Currency strength (F-3) | 4 | PASS |
| 5d. AI Signal confluence & spark (§5, F-1) | 4 | PASS |
| 5e. Zona XAU (F-4) | 3 | PASS |
| 5f. Kartu instrumen & status per simbol (§3) | 4 | PASS |
| 5g. Modul intelligence — level karangan (§6) | 6 | PASS |
| 6. Keamanan — kebocoran secret & host lama | 3 | PASS |
| 6b. Chart — kegagalan muat & data tertinggal (§4) | 5 | PASS |
| 7. Responsif iPhone 390×844 | 1 | PASS |
| 7b. Lunar Cycle 3D (§7) | 8 | PASS |
| 7c. Responsivitas & performa Android 360px (§8) | 3 | PASS |
| 8. Console bersih | 1 | PASS |

---

## 3. Tes yang DIBUKTIKAN menangkap bugnya

Tes yang lulus baik dengan maupun tanpa perbaikan tidak membuktikan apa pun.
Dua tes terpenting ronde ini diverifikasi dua arah dengan menonaktifkan
perbaikannya sementara:

| Tes | Tanpa perbaikan | Dengan perbaikan |
|---|---|---|
| `DATA TERTINGGAL: respons lambat simbol lama tidak menimpa simbol baru` | **GAGAL** — panel menampilkan "POC 59,425 … BTC/USDT" saat dropdown di ETH | LULUS |
| `tidak ada elemen terpotong & tak terjangkau di layar 360px` | **GAGAL** — `DIV.filter-tabs w=501` | LULUS |
| Aturan scanner `level-offset-tetap` | **1 FATAL** saat `LIQUIDITY_LEVELS_OFFSETS` dikembalikan | 0 FATAL |

Catatan jujur: versi **pertama** tes "data tertinggal" sempat lulus padahal
bugnya ada — regex harga tidak cocok karena `fmt()` memberi pemisah ribuan.
Asersinya diganti ke label instrumen yang ditulis panel itu sendiri.

---

## 4. Pengukuran performa (angka nyata, bukan perkiraan)

Ponsel 390×844, CPU di-throttle 4× lewat CDP (`Emulation.setCPUThrottlingRate`):

| Halaman | avg | p50 | p95 | max |
|---|---|---|---|---|
| Dashboard (baseline) | 16,8ms | 16,7ms | 17,3ms | 58,3ms¹ |
| Lunar 3D (animasi) | 16,5ms | 16,6ms | 18,4ms | 20,3ms |
| War Room (partikel) | 16,6ms | 17,1ms | 18,7ms | 21,0ms |
| Dashboard (setelah) | 16,6ms | 16,6ms | 17,5ms | 19,0ms |

60fps = 16,67ms per frame. Kedua animasi menahan 60fps tanpa frame drop.
¹ max pada baseline adalah render awal halaman, bukan animasi.

Responsivitas 27 halaman × 4 ukuran layar (360 / 390 / 820 / 1440 px):
overflow halaman **0** di semua kombinasi, elemen terpotong **0**.

---

## 5. Yang BLOCKED, dan kenapa

### B-2 — Firestore Rules emulator (88 kasus)

```
$ npm install
npm error network ... (HTTP 403 dari registry.npmjs.org)
```

`@firebase/rules-unit-testing` tidak bisa dipasang. **88 kasus uji Rules
sudah ditulis dan siap pakai**, tapi belum pernah dieksekusi satu kali pun.
Yang sudah membuktikan sesuatu: `tests/rules/lint.js` (19 pemeriksaan
statis). Lint tidak bisa menggantikan emulator.

**Tindakan pemilik:** di mesin dengan akses npm → `npm install && npm run test:rules`

### B-4 — Verifikasi provider

```
api.twelvedata.com -> 000   finnhub.io -> 000   api.stlouisfed.org -> 000
gold-api.com -> 000         fapi.binance.com -> 000
```

`000` = koneksi tidak pernah terbentuk. Tidak ada satu provider pun yang
berstatus LIVE VERIFIED. Uji browser memakai mock server yang meniru
kontrak function — yang terbukti adalah **kontrak dan penanganan
kegagalan**, bukan bahwa provider sungguhan mengembalikan data.

### B-7 (baru) — Jalur sukses chart TradingView

Host `s3.tradingview.com` tidak terjangkau dari lingkungan ini, jadi yang
teruji otomatis hanya jalur **GAGAL** dan **TIMEOUT** (keduanya PASS).
Bahwa widget benar-benar menggambar candle, zoom, scroll, dan indikator
**belum diverifikasi**. Harus dicek manual setelah deploy.

---

## 6. Yang TIDAK diuji

| Tidak diuji | Alasan |
|---|---|
| Perilaku Firestore Rules sesungguhnya | Emulator BLOCKED (B-2) |
| Respons provider sungguhan | Host tidak terjangkau (B-4) |
| Chart TradingView yang berhasil dimuat | CDN tidak terjangkau (B-7) |
| Perangkat Android/iOS fisik | Hanya emulasi viewport + CPU throttling di Chromium |
| Safari / WebKit | Playwright WebKit tidak terpasang di lingkungan ini |
| Beban banyak pengguna serentak | Di luar cakupan tahap ini |
| Alur reset pengguna (`tools/reset/`) | Perkakas ditulis, belum dijalankan |
| Pengiriman Telegram sungguhan | Butuh bot token produksi |

---

## 7. Kesimpulan

Terminal ini **belum bisa disebut production-ready**, dan laporan ini tidak
menyebutnya begitu. Tiga pengujian penting masih BLOCKED, dan semuanya
memerlukan tindakan pemilik di lingkungan yang punya akses jaringan —
lihat `docs/BLOCKERS.md`.

Yang sudah bisa dikatakan dengan bukti terukur: tidak ada lagi nilai
karangan pada jalur data, tidak ada level harga dari offset tetap, tidak ada
alert yang memicu dari data yang tidak terdeteksi, seluruh klaim status data
di UI sudah diuji kejujurannya, dan animasi menahan 60fps pada CPU ponsel
kelas menengah.
