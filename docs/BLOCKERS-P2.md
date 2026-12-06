# BLOCKER & RISIKO — MSFX Ecosystem Integration Phase 2

Per 17 Oktober 2026.

> **Kandidat ini BELUM boleh disebut production-ready.** Lima blocker
> memerlukan tindakan Anda, dan dua keterbatasan lingkungan membuat sebagian
> pengujian ditandai **BLOCKED**, bukan PASS.

---

## 🔴 I-1. Service account project Terminal belum ada — PENGHALANG MUTLAK

| | |
|---|---|
| **Status** | Terbuka. Hanya Anda yang bisa menutupnya |
| **Akibat** | `terminal-session` membalas **503** `not_configured` dengan `blocker: "I-1"`. Tidak ada custom token yang bisa ditandatangani, jadi **tidak ada sesi Terminal yang bisa dibuat sama sekali** |
| **Yang sudah dikerjakan** | Seluruh jalur penandatanganan ditulis dan diuji dengan keypair RSA sungguhan (31 kasus di `tests/p2-bridge-token.test.js` §E), termasuk: service account hilang → 503 dengan kode blocker, service account project salah → ditolak sebelum menandatangani, private key bukan PEM → pesan yang menyebut nama variabelnya, dan bentuk `\n` ter-escape khas Netlify tetap bekerja |
| **Yang TIDAK bisa saya lakukan** | Membuat service account di Google Cloud Console — itu akun Anda. Dan saya **tidak akan mengarang** kredensial |
| **Tindakan** | `docs/ENV-VARS-P2.md` §1 — peran IAM **minimum**: `Service Account Token Creator`. **Jangan** beri Firestore Admin/Editor/Owner |
| **Perkiraan waktu** | 10 menit |

> Bridge **tidak** membaca atau menulis satu dokumen pun dengan kunci ini — ia
> hanya menandatangani custom token. Role dibaca dengan ID token pengguna,
> tunduk Firestore Rules Community. Memberi peran lebih luas berarti satu
> kebocoran env var menjadi akses penuh ke database, melewati Rules.

---

## 🔴 B-2. Uji Firestore Rules belum pernah dijalankan — PENGUJIAN

| | |
|---|---|
| **Status** | Terbuka, **diwarisi** dari Terminal v2.5.0 dan kini mencakup Rules usulan P2 |
| **Penyebab** | Emulator Firestore membutuhkan Java + unduhan JAR; egress lingkungan kerja ini terbatas pada registry paket |
| **Akibat** | Rules usulan Terminal P2 lolos analisis statis (**17/19 hijau, 2 peringatan yang justru menandakan aturan lebih ketat**), tapi **perilaku sesungguhnya belum diverifikasi**. Lint membaca teks aturan; emulator benar-benar mencoba operasinya |
| **Risiko konkret bila dilewati** | Aturan `create` akun jembatan (`uid` berprefix `c_`, claim `src`/`cuid`, field `role` dilarang) belum pernah dieksekusi. Kalau ada kesalahan di situ, gejalanya: Terminal terbuka, data pasar jalan, tetapi **menyimpan jurnal selalu gagal** |
| **Tindakan** | `npm install && npm run test:rules` di `terminal-src/` → harus `88 lulus, 0 gagal`. Butuh Node ≥20 dan Java |
| **Alternatif** | Checklist manual `terminal-src/docs/RULES_CHECKLIST.md` §C (±15 menit, mencakup kasus terpenting) |

**Jangan deploy Rules ke produksi sebelum ini hijau.**

---

## 🔴 B-1. API key Finnhub lama belum dirotasi — KEAMANAN (diwarisi)

| | |
|---|---|
| **Status** | Terbuka. Tidak memblokir integrasi, tetapi tetap lubang keamanan **aktif** |
| **Risiko** | Key pernah disajikan ke setiap pengunjung lewat `index.html` publik Terminal. Siapa pun yang pernah membukanya masih memegangnya, dan key itu **masih aktif sampai Anda mencabutnya** |
| **Tindakan** | `terminal-src/docs/KEY_ROTATION.md` §1 — buat key baru, set env Netlify **site Community**, deploy ulang, **baru** cabut yang lama |
| **Catatan Phase 2** | Key sekarang dipasang di site Community, bukan site Terminal. Jangan lupa memindahkannya — kalau tidak, `tp2-cryptoquote` dan `tp2-news` mati |

> Menghapus key dari file **tidak** membuatnya aman. Itu dua hal berbeda.

---

## 🔴 B-8. API key Twelve Data lama belum dicabut — KEAMANAN (temuan baru)

| | |
|---|---|
| **Status** | Terbuka. Hanya Anda yang bisa menutupnya |
| **Ditemukan** | Oleh Netlify secrets scanning saat deploy Phase 2 pertama (17 Okt 2026, 20:00) |
| **Isi temuan** | `index.html` memuat `const TD_KEY = "052b9511…"` (baris 2091 pada v48) dan memanggil `api.twelvedata.com` **langsung dari browser**. Key itu sudah tersaji ke setiap pengunjung situs sejak lama — bukan diperkenalkan Phase 2 |
| **Mengapa baru ketahuan sekarang** | Netlify membandingkan NILAI env var dengan isi berkas. Sebelum `TWELVE_DATA_API_KEY` dipasang di site ini, pemindai tidak punya pembanding |
| **Yang sudah dikerjakan** | Key dihapus dari `index.html`; Market Hub kini memanggil `netlify/functions/market.js` yang menyimpan key di env var server, memverifikasi ID token Community, membatasi simbol, dan men-cache 7 menit bersama seluruh member. 44 kasus uji |
| **Yang TIDAK bisa saya lakukan** | Mencabut key di dashboard Twelve Data — itu akun Anda |
| **Tindakan** | Setelah deploy berhasil: buat key baru → ganti `TWELVE_DATA_API_KEY` di Netlify (keempat context) → deploy ulang → pastikan Market Hub masih menampilkan harga → **baru cabut key lama** |
| **Perkiraan waktu** | 10 menit |

> Sama persis dengan B-1 (Finnhub): menghapus key dari berkas **tidak**
> membuatnya aman. Yang memegangnya tetap memegangnya sampai dicabut, dan
> kuota gratis 800/hari bisa dihabiskan siapa pun.

## 🟡 B-3. Project Firebase Terminal belum diverifikasi end-to-end (diwarisi)

| | |
|---|---|
| **Status** | Config terpasang dan konsisten (29 kasus `firebase-config.js` hijau), **verifikasi end-to-end belum dilakukan** |
| **Yang belum dikonfirmasi** | Bahwa registrasi/sesi sungguhan berhasil. Seluruh host Firebase tidak terjangkau dari lingkungan ini |

**Empat hal yang harus Anda kerjakan di Console sebelum menguji:**

1. Authentication → Sign-in method → **Email/Password** aktif (dipakai hanya oleh jalur fallback `allowStandaloneLogin`)
2. Firestore Database → **Create database**
3. Authentication → Settings → **Authorized domains** → tambahkan domain Netlify **Community**
4. Netlify env: `FIREBASE_PROJECT_ID = msfx-terminal-pro2`

Nomor 4 paling menipu: tidak ada error di layar, tetapi setiap endpoint data
membalas 401 karena klaim `aud` token tidak cocok. Panel **Settings →
Diagnostik Sistem** membandingkan project browser vs server dan menampilkan
**⚠ PROJECT TIDAK COCOK** kalau berbeda.

> Custom token tidak perlu diaktifkan — Firebase selalu menerimanya selama
> ditandatangani service account project itu.

---

## 🟡 I-3. Keputusan yang masih terbuka

| # | Keputusan | Dampak | Default yang dipakai sekarang |
|---|---|---|---|
| 1 | Apakah **PRIORITY** seharusnya di atas MODERATOR & ANALYST? | Hanya urutan tampilan daftar member; **tidak** mengubah hak akses Terminal | PRIORITY di bawah keduanya (rank 2) |
| 2 | Fitur **eksklusif PRIORITY** (kalau ada) | Satu baris di `FEATURE_POLICY` | Tidak ada — PRIORITY = hak VIP, peringkat lebih tinggi sebagai ruang tumbuh. **Saya tidak mengarang fitur yang belum Anda tentukan** |
| 3 | Badge & dropdown role PRIORITY di UI Community | Member PRIORITY belum bisa **ditetapkan** lewat aplikasi sampai ini dikerjakan | Belum dikerjakan — lihat `docs/ROLE-MATRIX-P2.md` §6 |
| 4 | Kapan site Netlify Terminal lama dimatikan | Rollback Tingkat 4 bergantung pada site itu | Disarankan tetap hidup minimal 7 hari |
| 5 | Kapan kode login mandiri Terminal dihapus | — | Belum dihapus; dimatikan lewat flag (persyaratan TAHAP 9) |

---

## ⛔ Keterbatasan lingkungan — ditandai BLOCKED, bukan PASS

| ID | Hal | Akibat pada laporan uji |
|---|---|---|
| L-1 | Egress ke host Firebase/Google diblokir | Login Community sungguhan, `signInWithCustomToken` sungguhan, dan pembuatan akun → **BLOCKED** |
| L-2 | Emulator Firestore tidak dapat dijalankan | Perilaku Rules sungguhan kedua project → **BLOCKED** (B-2) |
| L-3 | Egress ke provider market data diblokir | Verifikasi 12 modul data dengan panggilan nyata → **BLOCKED** (B-4, diwarisi) |
| L-4 | Tidak ada perangkat Android/iPhone | Android Chrome, iPhone Safari, iPhone WebView → **BLOCKED** |
| L-5 | `s3.tradingview.com` tidak terjangkau | Chart TradingView menggambar candle → **BLOCKED** (B-7, diwarisi) |
| L-6 | Tidak ada kredensial Netlify di sesi ini | Tidak ada deploy otomatis — sesuai larangan TAHAP 7 & 9 |

Rinciannya, beserta apa yang **sudah** diverifikasi sebagai gantinya, ada di
`docs/TEST-REPORT-P2.md`.

---

## Risiko yang tersisa setelah implementasi

| # | Risiko | Mitigasi yang sudah ada | Yang masih perlu Anda lakukan |
|---|---|---|---|
| R-1 | Service account Terminal bocor dari env Netlify | Peran minimum (hanya token creator); hanya dipakai 1 function; tidak pernah dikirim ke klien; `bigscan` menolak bridge yang menyentuh `FIREBASE_SERVICE_ACCOUNT` | Rotasi berkala; jangan pernah commit |
| R-2 | CSP Terminal merusak Community | CSP di-scope `/terminal/*`; `deploy-structure` **gagal** kalau ada CSP di `/*` | Uji voice call & Store setelah deploy |
| R-3 | Function `news` bentrok | Prefix `tp2-`; `deploy-structure` menegaskan `news` dan `tp2-news` hidup berdampingan | Verifikasi §5.1 panduan deploy |
| R-4 | iframe gagal di iOS | Same-origin (bukan lintas-origin), jadi storage tidak terpartisi | **Uji di iPhone nyata** — belum terverifikasi |
| R-5 | `TERMINAL_OPEN_ACCESS` lupa di-set `false` | `terminal-session` dan `tp2-entitlement` melaporkan `openAccess: true` + `accessNote` berisi **PERINGATAN** terang-terangan | Set `false`; periksa `tp2-health` |
| R-6 | Rules P2 belum diuji emulator | Lint statis 17/19 | B-2 |
| R-7 | Custom token dipakai ulang | `exp` **5 menit** (bukan 1 jam); sekali pakai; HTTPS same-origin | — |
| R-8 | Role berubah saat sesi aktif | Validasi ulang ≤**60 detik**, diuji 8 kasus | Verifikasi §5.4 butir 5–6 |
| R-9 | Env var provider tidak ikut pindah | `tp2-health` melaporkan `configured: false` per variabel | Checklist `docs/ENV-VARS-P2.md` §5 |
| R-10 | 2,1 MB aset pada satu origin | iframe **lazy**, dan **tidak dimuat sama sekali** kalau akses ditolak (diuji) | — |
| R-11 | Rules Community v47/v48 masih usulan | Integrasi ini **tidak** menyentuh Rules Community selain menambah nilai `PRIORITY`; disediakan dua varian berkas agar tidak menimpa keputusan v48 | Putuskan jalur v48 |
| R-12 | Service worker FCM vs iframe | Terminal tidak memasang SW; `Service-Worker-Allowed` Community tidak diubah | Uji push setelah deploy |
| R-13 | Staging menulis ke Firestore **produksi Terminal** | Alat bundel staging kini **menolak** membangun tanpa config staging Terminal, dan memverifikasi tidak ada pengenal produksi Terminal yang tersisa (11 asersi baru) | Siapkan project Firebase staging kedua |

---

## Urutan yang disarankan

1. **I-1** service account Terminal (10 mnt) — tanpa ini tidak ada yang bisa diuji
2. **B-1** rotasi key Finnhub dan **B-8** rotasi key Twelve Data (masing-masing 10 mnt) — paralel, tidak bergantung apa pun
3. **B-3** empat langkah Console Terminal (5 mnt)
4. **I-3 #3** badge & dropdown PRIORITY di UI Community, lalu deploy Rules Community P2
5. **B-2** uji emulator Rules (3 mnt kalau `npm install` berhasil)
6. Deploy ke **staging**, jalankan `docs/DEPLOY-P2-NETLIFY.md` §5 lengkap
7. Deploy Rules kedua project
8. Deploy produksi dengan `TERMINAL_OPEN_ACCESS=false`
9. **B-4** verifikasi provider, **B-7** verifikasi chart (10 mnt, setelah deploy)
