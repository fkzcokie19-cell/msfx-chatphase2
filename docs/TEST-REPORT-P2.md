# LAPORAN PENGUJIAN — MSFX Ecosystem Integration Phase 2

Tanggal: 17 Oktober 2026
Setiap hasil ditandai **PASS**, **FAIL**, atau **BLOCKED**.
Tidak ada hasil yang disebut lulus tanpa bukti.

---

## 0. Ringkasan

| | Jumlah |
|---|---|
| Berkas uji dijalankan | **44** (41 suite Community + 3 suite Terminal mandiri) |
| Kasus **PASS** | **3.104** (regresi Community, termasuk 148 kasus Phase 2 yang baru) + **131** (suite Terminal) |
| Kasus **FAIL** | **0** |
| Suite **BLOCKED** | **5** (emulator Firestore: 4 Community + 1 Terminal/88 kasus) |
| Butir pengujian direktif TAHAP 8 **BLOCKED** | **6 dari 14** |

**Apa yang boleh Anda simpulkan dari angka itu, dan apa yang tidak:**

- Seluruh logika perizinan, verifikasi token, pemetaan role, pencabutan izin,
  struktur deploy, dan navigasi **sudah diverifikasi** — dengan kriptografi
  sungguhan dan browser sungguhan.
- **Belum** diverifikasi: bahwa Firebase menerima custom token ini, bahwa
  Firestore Rules berperilaku seperti teksnya, bahwa provider market data
  menjawab, dan bahwa semuanya berjalan di iPhone. Keempatnya butuh jaringan
  dan perangkat yang tidak ada di lingkungan kerja ini.

> **Terminal + integrasi ini BELUM production-ready.** Lihat
> `docs/BLOCKERS-P2.md`.

---

## 1. Regresi Community — tidak ada fitur lama yang rusak

Penjalan: `python3 tests/run-regression.py --jobs 2`
Hasil: **41 berkas, 3.104 kasus lulus, 0 berkas GAGAL**

| Berkas | Hasil | Status |
|---|---|---|
| `tests/ai.test.js` | lulus (tanpa hitungan) | **PASS** |
| `tests/aip-room.test.py` | 40 lulus, 0 gagal | **PASS** |
| `tests/chat-media.test.py` | 105 lulus, 0 gagal | **PASS** |
| `tests/chat-mention.test.py` | 104 lulus, 0 gagal | **PASS** |
| `tests/chat-rules.test.js` | 29 lulus, 0 gagal | **PASS** |
| `tests/chat-ui.test.py` | 113 lulus, 0 gagal | **PASS** |
| `tests/deploy-check.test.py` | 21 lulus, 0 gagal | **PASS** |
| `tests/deploy-structure.test.py` | 181 lulus, 0 gagal | **PASS** |
| `tests/functions-load.test.js` | 18 lulus, 0 gagal | **PASS** |
| `tests/game-backend.test.js` | 76 lulus, 0 gagal | **PASS** |
| `tests/game-official-ui.test.py` | 97 lulus, 0 gagal | **PASS** |
| `tests/game-quests.test.js` | 45 lulus, 0 gagal | **PASS** |
| `tests/game-verify.test.js` | 58 lulus, 0 gagal | **PASS** |
| `tests/games-logic.test.js` | 87 lulus, 0 gagal | **PASS** |
| `tests/games-ui.test.py` | 274 lulus, 0 gagal | **PASS** |
| `tests/gc-dashboard.test.py` | 187 lulus, 0 gagal | **PASS** |
| `tests/gc-rules.test.js` | 15 lulus, 0 gagal | **PASS** |
| `tests/gc-ui.test.py` | 32 lulus, 0 gagal | **PASS** |
| `tests/lots.test.js` | 21 lulus, 0 gagal | **PASS** |
| **`tests/market-endpoint.test.js`** | **44 lulus, 0 gagal** | **PASS** |
| `tests/mention-push.test.js` | 25 lulus, 0 gagal | **PASS** |
| `tests/news-endpoint.test.js` | 30 lulus, 0 gagal | **PASS** |
| `tests/news.test.js` | 49 lulus, 0 gagal | **PASS** |
| **`tests/p2-bridge-token.test.js`** | **43 lulus, 0 gagal** | **PASS** |
| **`tests/p2-entitlement.test.js`** | **24 lulus, 0 gagal** | **PASS** |
| **`tests/p2-nav-ui.test.py`** | **37 lulus, 0 gagal** | **PASS** |
| `tests/points.test.js` | 33 lulus, 0 gagal | **PASS** |
| `tests/recruit-ui.test.py` | 45 lulus, 0 gagal | **PASS** |
| `tests/recruit.test.js` | 79 lulus, 0 gagal | **PASS** |
| `tests/staging-bundle.test.js` | 54 lulus, 0 gagal | **PASS** |
| `tests/storage-rules.test.js` | 18 lulus, 0 gagal | **PASS** |
| `tests/store-backend.test.js` | 54 lulus, 0 gagal | **PASS** |
| `tests/store-legacy-ui.test.py` | 31 lulus, 0 gagal | **PASS** |
| `tests/store-legacy.test.js` | 29 lulus, 0 gagal | **PASS** |
| `tests/store-mobile-ui.test.py` | 194 lulus, 0 gagal | **PASS** |
| `tests/store-orders.test.js` | 44 lulus, 0 gagal | **PASS** |
| `tests/store-pay-ui.test.py` | 280 lulus, 0 gagal | **PASS** |
| `tests/store-pay.test.js` | 56 lulus, 0 gagal | **PASS** |
| `tests/store-rules.test.js` | 22 lulus, 0 gagal | **PASS** |
| `tests/store-shop-ui.test.py` | 222 lulus, 0 gagal | **PASS** |
| `tests/store-ui.test.py` | 188 lulus, 0 gagal | **PASS** |

**Yang dibuktikan bagian ini:** chat pribadi & room, voice note, mention,
sematan, push, Stories, Members, Store 2.0 (seluruh stage), Game Center,
minigame, Competition, recruitment, points, dan AI News Predictor **tidak
berubah perilakunya** setelah integrasi.

### Catatan kejujuran tentang satu kegagalan sementara

Pada jalannya regresi yang pertama (`--jobs 4`), `tests/chat-media.test.py`
gagal dengan timeout pada tombol voice note. Dijalankan sendiri, suite itu
**105 lulus, 0 gagal** — sama dengan baseline. Dijalankan ulang dengan
`--jobs 2`, lulus juga. Jadi itu **flake** akibat beberapa instance Chromium
berebut sumber daya, bukan regresi. Dicatat di sini karena angka 12 kegagalan
pada jalannya yang pertama sudah dilaporkan ke Anda sebelumnya.

---

## 2. Suite Terminal mandiri

Dijalankan dari akar kandidat (bukan lewat runner Community).

| Suite | Perintah | Hasil | Status |
|---|---|---|---|
| Unit function | `node terminal-src/tests/unit/run.js` | **50 lulus, 0 gagal** | **PASS** |
| Role & autentikasi | `node terminal-src/tests/unit/role-auth.js` | **52 lulus, 0 gagal** (dari 42 pada v2.5.0) | **PASS** |
| Konfigurasi Firebase | `node terminal-src/tests/unit/firebase-config.js` | **29 lulus, 0 gagal** | **PASS** |
| Sintaks `terminal/index.html` | `node terminal-src/tests/unit/syntax-check.js` | 3 blok inline OK, **0 error** | **PASS** |
| Pemindai rahasia | `node terminal-src/tests/unit/secret-scan.js` | **0 FATAL**, 5 info | **PASS** |
| BigScan | `node terminal-src/tests/unit/bigscan.js` | **0 FATAL**, 4 WARN, 6 INFO | **PASS** |
| Lint Rules — usulan P2 Terminal | `node terminal-src/tests/rules/lint.js firestore-rules-terminal-P2-USULAN.txt` | **17 lulus, 0 gagal, 2 peringatan** | **PASS** |
| Lint Rules — baseline Terminal | `node terminal-src/tests/rules/lint.js` | **19 lulus, 0 gagal, 0 peringatan** | **PASS** |

**Dua peringatan pada lint usulan P2 adalah hasil yang diinginkan:**
“tidak ada aturan admin-set-role” dan “admin tidak bisa mengubah role dirinya
sendiri — aturan tidak ada”. Keduanya muncul karena cabang admin-set-role
**dimatikan dengan sengaja** (role milik Community sekarang). Lint sendiri
menyebutnya “lebih ketat, tidak apa-apa”.

### Pemindai yang dipersempit cakupannya — beserta uji negatifnya

Akar repo sekarang memuat dua aplikasi, sehingga dua pemindai Terminal
sempat menilai kode Community dengan konvensi Terminal (23 temuan palsu pada
BigScan, 2 pada secret-scan, dari fixture uji Community). Cakupan keduanya
dibatasi ke wilayah Terminal/Phase 2 — dan **dibuktikan masih berfungsi**
dengan uji negatif:

| Pemindai | Uji negatif | Hasil |
|---|---|---|
| `secret-scan.js` | tanam satu baris berbentuk kunci privat PEM di `_lib/role-map.js` | **terdeteksi FATAL** (`pem-private-key`), lalu dipulihkan |
| `bigscan.js` | lumpuhkan pemeriksaan metode POST di `terminal-session.js` | **terdeteksi FATAL** (`bridge-tanpa-pengaman: pemeriksaan metode POST`), lalu dipulihkan |

BigScan kini juga **memeriksa bridge berdasarkan sifat, bukan idiom**: bridge
tidak bisa memakai `guard()` (guard hanya GET, dan memverifikasi token project
Terminal — bukan Community), jadi tujuh pengaman diperiksa satu per satu di
kodenya, ditambah larangan menyentuh `FIREBASE_SERVICE_ACCOUNT`.

---

## 3. Pengujian wajib TAHAP 8 — butir demi butir

| # | Butir direktif | Status | Bukti / alasan |
|---|---|---|---|
| 1 | Login member Community | **BLOCKED** | Egress ke `identitytoolkit.googleapis.com` diblokir; tidak ada akun yang pernah dibuat. Yang **sudah** diuji: verifikasi ID token Community dengan keypair RSA sungguhan dan tanda tangan RS256 asli (`p2-bridge-token` §B, 10 kasus) |
| 2 | Perpindahan dari chat ke room dan Terminal | **PASS** | `p2-nav-ui` §A–B: 7 tab, satu tombol aktif, `data-seg` benar, perpindahan 6 tab **tanpa reload penuh** (penanda `window.__navmark` selamat) |
| 3 | Member tanpa izin mencoba membuka Terminal | **PASS** | `p2-nav-ui` §C: bridge dipanggil sekali dengan POST + Bearer; **iframe TIDAK dibuat**; alasan dijelaskan ke member. `p2-entitlement` §A: role MEMBER → nol fitur. `p2-bridge-token` §A: MEMBER ditolak `tier_too_low` |
| 4 | Member dengan izin mencoba membuka Terminal | **PASS** | `p2-nav-ui` §D: iframe dibuat tepat sekali, `src=/terminal/index.html`, sesi dikirim lewat postMessage. `p2-entitlement` §A: matriks 6 role diverifikasi lewat endpoint |
| 5 | Role dicabut ketika sesi masih aktif | **PASS** | `p2-entitlement` §B: VIP→MEMBER dengan token Terminal **tidak berubah** → fitur tertutup; jendela validasi ulang dilaporkan **60 detik**; cache dibuktikan menahan pembacaan berulang namun tetap per pengguna |
| 6 | Akun disabled | **PASS** | `p2-entitlement` §B: `status != active` → nol fitur; profil dihapus → nol fitur. `p2-bridge-token` §A: 5 nilai status diuji |
| 7 | Token kedaluwarsa atau dari project yang salah | **PASS** | `p2-bridge-token` §B dan `p2-entitlement` §C: kedaluwarsa, project salah (`expectedAudience` dilaporkan), `alg:none`, HS256, kunci lain, payload diubah setelah ditandatangani — semuanya ditolak |
| 8 | Manipulasi role via browser dan request langsung | **PASS** | `p2-bridge-token` §D: body, query string, dan custom claim palsu **tidak berpengaruh**; body JSON rusak tidak membuat bridge gagal terbuka. `p2-entitlement` §D: token Community milik orang lain → `identity_mismatch`; claim `admin` tidak membuka `admin_panel`. `role-auth` §D: `?role=admin` & header `X-Role` diabaikan |
| 9 | General Discussion versus Private Discussion | **TIDAK DIKERJAKAN** | TAHAP 5 belum diimplementasikan (bergantung pada identitas terpadu yang terbukti). Rancangan: `docs/RENCANA-INTEGRASI-PHASE2.md` §6 |
| 10 | Welcome bot tidak mengirim pesan duplikat | **TIDAK DIKERJAKAN** | TAHAP 6 belum diimplementasikan. Pola anti-duplikat yang akan dipakai sudah terbukti di `push.js` (`alertLogs/mention_*`) dan diuji di `mention-push.test.js` (25 kasus, PASS) |
| 11 | Push notification & seluruh fitur Community lama | **PASS** (kecuali push di perangkat nyata: **BLOCKED**) | `mention-push.test.js` 25 PASS, `chat-*` 351 PASS, `store-*` 1.176 PASS, `game*`/`gc*` 570 PASS. FCM sungguhan ke perangkat tidak dapat diuji di sini |
| 12 | Terminal: chart, live data, AI Signal, modul lain | **BLOCKED** | Egress ke `api.twelvedata.com`, `finnhub.io`, `api.stlouisfed.org`, `s3.tradingview.com` diblokir. Yang **sudah** diuji: seluruh jalur kode penanganan respons & kegagalan (`run.js` 50 PASS), dan penolakan sebelum provider dipanggil (`role-auth` §E) |
| 13 | Android, iPhone Safari/WebView, desktop | **SEBAGIAN** | Chromium 390×844 (mobile, has_touch) dan 1280×900 (desktop): **PASS** (`p2-nav-ui`, `chat-*`, `store-mobile-ui` 194 PASS). iPhone Safari/WebView sungguhan: **BLOCKED** — tidak ada perangkat. Ini risiko R-4 dan harus Anda uji |
| 14 | Firestore Rules & akses backend | **SEBAGIAN** | Akses backend: **PASS** (seluruh §2 dan §4 di bawah). Perilaku Rules: **BLOCKED** (emulator, blocker B-2). Analisis statis Rules: **PASS** (17/19 + 19/19) |

---

## 4. Suite Phase 2 — rincian

### 4.1 `tests/p2-bridge-token.test.js` — 43 PASS

Kriptografi nyata: keypair RSA 2048 + sertifikat X.509 dibuat dengan
`openssl`; setiap ID token ditandatangani RS256; kode produksi
(`_lib/auth.js`) memverifikasinya dengan `crypto.verify`; custom token yang
diterbitkan diverifikasi ulang dengan kunci publik pasangan service account.
Token palsu ditolak karena tanda tangannya memang tidak sah.

| Bagian | Kasus | Isi |
|---|---|---|
| A. Kebijakan akses | 9 | MEMBER ditolak · pemetaan 6 role · PRIORITY di atas VIP & di bawah admin · alias PREMIUM · 5 nilai status · tanpa profil · 6 role ngawur · **setiap jalur penolakan menghasilkan NOL fitur secara struktural** · UID diturunkan dari UID Community |
| B. Verifikasi token | 10 | token sah · project lain · `alg:none` · HS256 · kunci lain · payload diubah · kedaluwarsa · tanpa header · email belum terverifikasi · metode selain POST |
| C. Pembacaan role | 4 | **dibaca dengan ID token pengguna, bukan kredensial istimewa** (diverifikasi dari header permintaan) · Rules menolak (403) dilaporkan apa adanya · 404 → `no_profile` · MEMBER → tidak ada custom token di respons |
| D. Pemalsuan | 4 | role di body · role di query string · custom claim palsu · body JSON rusak |
| E. Custom token | 10 | tanda tangan diverifikasi kunci publik · audience Identity Toolkit · **exp 5 menit (bukan batas 1 jam)** · claims tepat 4 field & tanpa email · claim reserved ditolak · SA tidak ada → 503 + `blocker: I-1` · SA project salah · private key bukan PEM · `\n` ter-escape khas Netlify · TTL dijepit · uid tidak sah |
| F. Kebocoran & label | 6 | tidak ada token/private key/identitas SA di respons · tidak ada stack trace · gate terbuka dilaporkan sebagai **PERINGATAN** bukan label tier palsu · matriks berlaku saat gate tertutup · rate limit |

### 4.2 `tests/p2-entitlement.test.js` — 24 PASS

| Bagian | Kasus | Isi |
|---|---|---|
| A. Matriks lewat endpoint | 3 | MEMBER nol fitur + alasan · 6 role × 5 fitur · PRIORITY ⊇ VIP |
| B. Pencabutan izin | 5 | VIP→MEMBER tanpa logout · status `banned` · profil dihapus · **jendela ≤60 detik dilaporkan ke klien** · cache menahan pembacaan tapi tetap per pengguna |
| C. Token salah | 7 | tanpa token Community → nol fitur · kedaluwarsa · project salah · kunci lain · `alg:none` · email belum terverifikasi · Rules menolak |
| D. Manipulasi | 5 | **token Community milik orang lain → `identity_mismatch`** · query/header palsu · claim `admin` tidak membuka `admin_panel` · akun legacy · tanpa token Terminal → 401 dari guard |
| E. Label & kebocoran | 4 | gate terbuka sebagai PERINGATAN · akses terbuka tidak membuka admin untuk 4 role · tidak ada token di respons · kebijakan transparan tapi bukan sumber keputusan |

### 4.3 `tests/p2-nav-ui.test.py` — 37 PASS

Chromium, `index.html` asli, Firestore tiruan. Dua viewport: 390×844
(mobile, touch) dan 1280×900.

| Bagian | Isi |
|---|---|
| A. Struktur nav | 7 tab dengan label benar · `data-nseg` dm/room · satu tombol aktif · Store & Profile tidak hilang |
| B. Tanpa reload | 6 perpindahan tab, penanda JS selamat |
| C. Tanpa izin | bridge sekali, POST + Bearer · **iframe tidak dibuat** · alasan dijelaskan · kembali ke tab lain tetap jalan · 0 pageerror, 0 console.error |
| D. Dengan izin | iframe sekali, `src=/terminal/index.html` · gate disembunyikan · `MSFX_TP2_SESSION` diterima · custom token & token Community diteruskan · **pesan tidak memuat role/features** · `MSFX_TP2_REQ_CTOKEN` dijawab · kembali ke tab tidak membuat iframe kedua · `REQ_SIGNOUT` melepas iframe |
| E. Origin & sumber | pesan `REQ_SESSION` yang bukan dari iframe Terminal **diabaikan** · `REQ_SIGNOUT` dari sumber tidak sah diabaikan |

> **Batas yang perlu Anda ketahui:** halaman Terminal Pro2 yang sebenarnya
> **tidak dimuat** dalam suite ini — rute Playwright menggantinya dengan
> halaman stub kecil yang bicara protokol yang sama. Alasannya: harness
> Community men-stub SDK Firebase **modular**, sedangkan Terminal memakai
> **compat** SDK; memuat halaman aslinya akan menguji stub, bukan integrasi.
> Sisi Terminal diuji terpisah (§2), dan alur end-to-end sungguhan
> **BLOCKED** sampai deploy.

### 4.4 `tests/market-endpoint.test.js` — 44 PASS

Menutup temuan yang ditangkap Netlify secrets scanning saat deploy pertama:
`index.html` memuat API key Twelve Data secara literal dan memanggil
provider langsung dari browser. Key itu **sudah tersaji ke setiap pengunjung
sejak v48 dan sebelumnya** — bukan sesuatu yang diperkenalkan Phase 2.

| Bagian | Isi |
|---|---|
| A. Bukan proxy terbuka | tanpa token → 401 · token ditolak Google → 401 · email belum terverifikasi → 401 · metode selain GET → 405. Untuk ketiganya diverifikasi bahwa **provider tidak dipanggil sama sekali** (kuota tidak terpakai) |
| B. Allowlist simbol | 5 simbol di luar daftar ditolak 400, dan kuota tidak terpakai — endpoint tidak bisa dijadikan proxy Twelve Data umum atas tagihan Founder |
| C. Bentuk jawaban | harga/perubahan/persen diparse sebagai angka, ada stempel waktu |
| D. Cache bersama | panggilan pertama menghubungi provider sekali; **dua member berikutnya dilayani cache dan provider tidak dipanggil lagi** |
| E. Kegagalan provider | provider menolak/tidak terjangkau/harga tak terbaca → 502, dan **API key tidak pernah ikut di respons maupun pesan error** (URL provider memuat key, jadi tidak pernah diteruskan mentah). Tidak mengarang angka |
| F. Konfigurasi & batas | env var belum diset → 503 `not_configured` · rate limit per IP · `Cache-Control: no-store` · `nosniff` |
| G. Berkas yang dikirim ke browser | `index.html` tidak lagi memuat konstanta API key, tidak memanggil provider langsung, memanggil endpoint proxy dengan `Authorization` |

**Dampak kuota, yang sebenarnya lebih besar daripada soal key:** cache lama
ada di `localStorage` tiap perangkat, jadi 30 member online berarti sampai 30
panggilan tiap 7 menit dan kuota gratis 800/hari habis dalam hitungan jam.
Cache di function dipakai bersama seluruh member: maksimum ±205 panggilan/hari
berapa pun jumlah membernya.

### 4.5 `tests/staging-bundle.test.js` — 54 PASS (dari 43 pada v48)

11 asersi baru untuk isolasi Firebase **Terminal** di bundel staging:

| Isi | Status |
|---|---|
| `terminal/index.html` memakai project staging Terminal | **PASS** |
| Tidak ada satu pun pengenal produksi Terminal tersisa | **PASS** |
| Judul ditandai `[STAGING]` | **PASS** |
| Project ID produksi Community juga tidak tersisa | **PASS** |
| Staging Terminal ≠ staging Community (dua project terpisah, seperti produksi) | **PASS** |
| Project ID produksi Terminal tidak tersisa di kode backend | **PASS** |
| Penjaga project service account di `bridge-mint.js` masih ada setelah penggantian | **PASS** |
| `terminal-session.js`: default `COMMUNITY_PROJECT_ID` → project staging | **PASS** |
| `terminal-src/` tidak ikut bundel deploy | **PASS** |
| Config staging **tanpa** blok `terminal` → **DITOLAK** (exit 2, folder keluaran dihapus) | **PASS** |
| `terminal.projectId` = produksi / = staging Community / apiKey produksi / format salah / field tak dikenal → ditolak | **PASS** (5 kasus) |

**Mengapa ini penting:** sebelum perubahan ini, bundel staging bisa lolos
semua uji lain dan tetap menulis ke Firestore **produksi Terminal** — jurnal,
portofolio, dan alert member sungguhan. Itu kelas kegagalan yang tidak
terlihat sampai ada data produksi yang berubah.

### 4.6 `tests/deploy-structure.test.py` — 181 PASS (dari 138 pada v48)

38 kasus baru. Yang paling menentukan:

| Isi | Status |
|---|---|
| 10 function Community lama utuh (tidak ada yang hilang/berganti nama) | **PASS** |
| `news.js` (Community) & `tp2-news.js` (Terminal) **hidup berdampingan** | **PASS** |
| Subfolder `netlify/functions` hanya yang berawalan underscore | **PASS** |
| Semua function CommonJS, tidak ada sintaks ESM | **PASS** |
| `/netlify/*` → 404 force (pelindung kode server) | **PASS** |
| `/terminal-src/*` → 404 force | **PASS** |
| Tidak ada redirect yang mengarah ke kode server | **PASS** |
| Semua redirect ada di daftar yang disengaja | **PASS** |
| Alias `/api/tp2/*` hanya menunjuk function `tp2-*` | **PASS** |
| Scheduler Community tidak hilang setelah toml ditulis ulang | **PASS** |
| **Tidak ada CSP yang di-scope ke `/*`** | **PASS** |
| CSP ada dan khusus `/terminal/*`, memuat `frame-ancestors 'self'` | **PASS** |
| `/.netlify/functions/*` → `Cache-Control: no-store` | **PASS** |
| Nav = Pribadi, Room, Terminal, Stories, Members, Store, Profile | **PASS** |
| Lencana DM tetap di tombol Pribadi | **PASS** |
| iframe Terminal **tidak** di-hard-code di markup | **PASS** |
| postMessage memeriksa origin | **PASS** |
| Tidak ada private key / service account / token rahasia di paket | **PASS** |

---

## 5. Yang BLOCKED — daftar lengkap beserta cara menutupnya

| ID | Hal | Cara menutup | Waktu |
|---|---|---|---|
| L-1 | Login Community sungguhan → tab Terminal → `signInWithCustomToken` | Setelah blocker I-1 & B-3: jalankan `docs/DEPLOY-P2-NETLIFY.md` §5.4 di staging | 20 mnt |
| L-2 | Perilaku Firestore Rules kedua project | `npm install && npm run test:rules` di `terminal-src/` (88 kasus) + checklist manual Community | 3–20 mnt |
| L-3 | 12 modul data Terminal dengan panggilan nyata | `node terminal-src/tests/integration/providers.js https://<situs>` setelah deploy | 10 mnt |
| L-4 | Android Chrome, iPhone Safari, iPhone WebView | Uji manual di perangkat; `/device-probe.html` tersedia di bundel staging | 30 mnt |
| L-5 | Chart TradingView menggambar candle | Buka halaman Charts; chip harus berbunyi **CHART SIAP** | 5 mnt |
| L-6 | Push FCM sungguhan ke perangkat | Kirim pesan dari perangkat lain | 5 mnt |

**Tidak ada satu pun dari enam hal di atas yang saya tandai PASS.**

---

## 6. Cara mengulang seluruh pengujian ini

```bash
# Regresi Community (termasuk ketiga suite Phase 2) — ±25 menit
python3 tests/run-regression.py --jobs 2

# Suite Terminal mandiri — ±1 menit
node terminal-src/tests/unit/run.js
node terminal-src/tests/unit/role-auth.js
node terminal-src/tests/unit/firebase-config.js
node terminal-src/tests/unit/syntax-check.js
node terminal-src/tests/unit/secret-scan.js
node terminal-src/tests/unit/bigscan.js
node terminal-src/tests/rules/lint.js firestore-rules-terminal-P2-USULAN.txt
node terminal-src/tests/rules/lint.js

# Suite Phase 2 saja — ±20 detik
node tests/p2-bridge-token.test.js
node tests/p2-entitlement.test.js
python3 tests/p2-nav-ui.test.py

# BLOCKED di lingkungan ini (butuh Java + jaringan)
cd terminal-src && npm install && npm run test:rules
```

Gunakan `--jobs 2` atau lebih rendah untuk suite Chromium; `--jobs 4` pernah
menghasilkan satu flake pada `chat-media` (lihat §1).
