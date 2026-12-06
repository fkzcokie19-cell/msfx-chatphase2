# RENCANA INTEGRASI — MSFX Ecosystem Phase 2

Dokumen ini adalah hasil TAHAP 1 (rencana perubahan + daftar risiko) dan belum
mengubah kode. Dasar faktanya: `docs/AUDIT-PHASE2.md`.

---

## 1. Keputusan arsitektur: satu origin, dua browsing context

**Masalah yang harus diselesaikan arsitektur ini sekaligus:**

1. Terminal `index.html` 1,3 MB (compat SDK) dan Community `index.html` 773 KB
   (modular SDK v10) tidak bisa digabung jadi satu dokumen — dua Firebase SDK,
   dua `db`, dua `auth`, dan global yang bertabrakan. Risiko merusak chat/store
   terlalu besar untuk keuntungan yang tidak ada.
2. `X-Frame-Options = SAMEORIGIN` Terminal memblokir iframe lintas-origin.
3. iOS Safari mempartisi storage pihak ketiga → Firebase Auth di iframe
   lintas-origin gagal **diam-diam** di iPhone.

Ketiganya punya satu jawaban yang sama: **Terminal harus tersaji dari origin
yang sama dengan Community.** Jadi rencananya **bukan** "iframe sebagai solusi
default" — iframe hanya menjadi aman *setelah* origin disatukan.

```
                     Netlify site Community (satu origin)
  ┌────────────────────────────────────────────────────────────────────┐
  │  /                      index.html Community (shell + nav #bnav)   │
  │                           │                                        │
  │                           │  tab "Terminal" → <iframe              │
  │                           │     src="/terminal/index.html">        │
  │                           ▼                                        │
  │  /terminal/index.html   Terminal Pro2 — UI UTUH, tanpa perubahan   │
  │                         visual, tanpa layar login sendiri          │
  │                                                                    │
  │  /.netlify/functions/                                              │
  │    push, points, store, game, recruit, news, ai, turn, …  (lama)    │
  │    terminal-session   ← BRIDGE BARU (mint custom token)            │
  │    tp2-quote, tp2-cryptoquote, tp2-news, tp2-intelfeed,            │
  │    tp2-fedwatch, tp2-entitlement, tp2-health   ← function Terminal  │
  │                                                   (di-prefix)      │
  └────────────────────────────────────────────────────────────────────┘
          │                                          │
          ▼                                          ▼
  Firebase msfx-community                   Firebase msfx-terminal-pro2
  (sumber identitas + role)                 (data Terminal: journal,
   profiles/{uid}.role                       portfolio, alerts, settings)
```

**Mengapa iframe dan bukan satu dokumen:**
- UI Terminal Pro2 tetap utuh 100% (persyaratan TAHAP 2)
- Tidak ada tabrakan global/SDK → risiko terhadap fitur Community ≈ nol
- Tidak ada reload penuh saat berpindah tab (iframe dimuat sekali, lalu
  disembunyikan/ditampilkan dengan CSS `data-tab` yang sudah ada)
- Same-origin → `postMessage` aman, storage tidak terpartisi, iOS aman
- Terminal tetap bisa dibuka langsung di `/terminal/` untuk debugging

**Yang harus diuji sebelum ini disebut berhasil** (iframe tidak boleh
dianggap beres tanpa bukti): autentikasi di dalam iframe, storage/IndexedDB,
responsivitas, `100vh`/safe-area iOS, chart TradingView di dalam iframe
(`frame-src` CSP + nested iframe), pinch-zoom, dan tombol back Android.

**Alternatif yang dipertimbangkan dan ditolak:**

| Opsi | Kenapa ditolak |
|---|---|
| Satukan kedua `index.html` | Dua SDK + global bertabrakan; risiko merusak chat/store/push terlalu tinggi |
| iframe ke site Netlify Terminal yang terpisah (lintas-origin) | Diblokir `X-Frame-Options`; Auth gagal di iOS; butuh CORS |
| Proxy rewrite Netlify dari Community ke site Terminal | Same-origin tercapai, tapi dua deploy + dua set env var + latensi ekstra, dan function Terminal harus diproksikan juga. **Layak sebagai opsi B** kalau Anda ingin deploy tetap terpisah |
| Satu project Firebase untuk keduanya | Migrasi akun + penggabungan Rules + kuota bersama. Terlalu berisiko sekarang (dan `docs/ROLE_SYSTEM.md` §6 Opsi 3 sudah menyimpulkan hal yang sama) |

---

## 2. Skema identity bridge (TAHAP 3)

**Yang tidak dipakai, dan alasannya:**

| Pendekatan | Kenapa tidak |
|---|---|
| Cocokkan **email** antar project | Direktif melarang, dan benar: email sama bukan bukti identitas sama. Juga rapuh terhadap perubahan email |
| Kirim `uid`/`role` lewat query string atau `postMessage` lalu dipercaya | Bisa dipalsukan siapa pun dari DevTools |
| Cloud Function terjadwal menyalin role tiap jam (`ROLE_SYSTEM.md` Opsi 1) | Perubahan role & pencabutan izin tertunda sampai 1 jam — gagal memenuhi TAHAP 8 butir 5 |
| Satu shared secret tanpa `aud`/`exp` | Token tanpa audience & masa berlaku = token abadi |

**Yang dipakai: token exchange tervalidasi backend, UID deterministik.**

```
 Browser (satu origin)                 Netlify Function            Google / Firebase
 ─────────────────────                 ──────────────────          ─────────────────
 1. Member login di Community
    (Firebase Auth msfx-community)
            │
 2. getIdToken()  ──── Community ID token (aud: msfx-community)
            │
 3. iframe Terminal minta sesi
    postMessage {type:"MSFX_REQ_SESSION"}  (hanya same-origin)
            │
 4. Shell POST /.netlify/functions/terminal-session
    Authorization: Bearer <Community ID token>
            ├──────────────────────────────────►
            │                        5. verifikasi RS256 penuh:
            │                           alg=RS256, kid ∈ sertifikat Google,
            │                           iss = securetoken.google.com/msfx-community
            │                           aud = msfx-community
            │                           exp > now, iat/auth_time wajar,
            │                           sub tidak kosong, email_verified = true
            │                                               ─────────────►
            │                        6. baca profiles/{uid} (service account
            │                           Community, sudah ada: FIREBASE_SERVICE_ACCOUNT)
            │                           → role, status
            │                                               ─────────────►
            │                        7. kebijakan akses (§3):
            │                           status != 'active'          → 403
            │                           role tidak diizinkan        → 403 (fail closed)
            │                           → terminalRole = MAP[role]
            │
            │                        8. mint CUSTOM TOKEN project Terminal
            │                           uid    = "c_" + <community uid>   ← deterministik
            │                           claims = { role: terminalRole,
            │                                      src: "community",
            │                                      cuid: <community uid>,
            │                                      crole: <COMMUNITY_ROLE> }
            │                           aud    = identitytoolkit (wajib Firebase)
            │                           exp    = now + 300s  ← jendela replay 5 menit
            │                           ditandatangani service account TERMINAL
            │                           (env TERMINAL_SERVICE_ACCOUNT, server-only)
            │◄──────────────────────────
 9. { customToken, expiresIn, role, features }
            │
10. iframe: signInWithCustomToken(customToken)
    → sesi Firebase Auth SAH di project msfx-terminal-pro2
    → Firestore client Terminal (journal/portfolio/alerts) berjalan normal
            │
11. Setiap panggilan endpoint data Terminal tetap membawa ID token
    Terminal dan tetap diverifikasi `_lib/auth.js` apa adanya
```

**Properti keamanan yang dijamin skema ini:**

| Persyaratan direktif | Bagaimana dipenuhi |
|---|---|
| Token punya audience | Community ID token: `aud` = `msfx-community` (diverifikasi). Custom token: `aud` = endpoint Identity Toolkit (diwajibkan Firebase) |
| Token punya masa berlaku | Community ID token: `exp` 1 jam dari Google. Custom token: **`exp` 5 menit** (bukan 1 jam default) |
| Validasi issuer benar | `iss` harus `https://securetoken.google.com/msfx-community`; token dari project lain ditolak |
| Tidak ada service account/secret di HTML | Kedua service account hanya sebagai env var Netlify; bridge adalah function server |
| UID/role tidak diterima dari browser | UID diambil dari `sub` token terverifikasi; role dibaca dari Firestore Community, bukan dari request |
| Tidak ada registrasi member kedua | Layar register/login Terminal dimatikan; UID Terminal **diturunkan** dari UID Community (`c_<uid>`), tidak didaftarkan manusia |
| Custom claim tidak bisa ditulis pengguna | Custom claim hanya bisa diset pemegang service account (server) |
| Role dicabut harus berlaku | Lihat §4 "pencabutan" di bawah |

**Mengapa UID `c_<community-uid>` dan bukan email:** pemetaan jadi
deterministik dan satu-ke-satu, tidak bisa dibajak dengan mengubah email, dan
Terminal bisa tahu asal akun dari prefix. Akun Terminal lama (hasil registrasi
mandiri) punya UID acak Firebase tanpa prefix → terdeteksi sebagai akun legacy
dan ditangani lewat migrasi (§5).

**Pencabutan izin saat sesi aktif (TAHAP 8 butir 5 & 6):**
Custom claim ikut di ID token yang berlaku 1 jam, jadi claim saja tidak cukup.
Tiga lapis:
1. `tp2-entitlement` **tidak mempercayai claim sebagai kata akhir**: setiap
   panggilan (cache 60 detik, mekanisme `roleCache` yang sudah ada) membaca
   ulang `profiles/{cuid}` Community → role & status terbaru
2. Kalau `status != active` atau role turun → respons entitlement berubah,
   fitur tertutup dalam ≤ 60 detik tanpa perlu logout
3. Kalau akun dicabut total → bridge menolak sesi baru (403) dan shell
   memanggil `signOut()` pada iframe

Jendela maksimum role tercabut masih aktif: **60 detik**, bukan 1 jam.

---

## 3. Matriks role-feature (TAHAP 4) — USULAN, menunggu persetujuan Founder

Ini **usulan**, bukan keputusan. Direktif menyatakan hanya role yang
*secara eksplisit* diizinkan kebijakan Founder yang boleh mendapat fitur, jadi
angka-angka di bawah harus Anda setujui atau ubah sebelum diimplementasikan.

**Pemetaan role Community → Terminal (usulan):**

| Community | rank | → Terminal | Alasan |
|---|---|---|---|
| `FOUNDER` | 5 | `admin` | Hak istimewa penuh |
| `ADMIN` | 4 | `admin` | Sesuai hak admin |
| `ANALYST` | 3 | `premium` | Butuh data & publikasi riset, bukan panel admin |
| `MODERATOR` | 2 | `member` | Tugasnya moderasi chat, bukan fitur market premium |
| `VIP` | 1 | `vip` | Tier berbayar tertinggi non-staff |
| `PREMIUM` (alias lama) | → VIP | `vip` | Ikut alias Community |
| `MEMBER` | 0 | **`member`** | Tidak otomatis dapat Terminal premium |
| `status != 'active'` | — | **ditolak 403** | Akun nonaktif |
| Tidak punya profil Community | — | **ditolak 403** | Fail closed, bukan `member` |

> Perbedaan dari `ACCESS_CHANGES.md` §5 butir 3: dokumen lama mengusulkan akun
> tanpa membership jatuh ke `member`. Usulan di sini **menolak masuk**, karena
> dalam arsitektur baru tidak punya profil Community berarti bukan member MSFX
> sama sekali.

**Matriks fitur (usulan) — kolom = role Community:**

| Fitur Terminal | MEMBER | MODERATOR | VIP | ANALYST | ADMIN | FOUNDER |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| `market_data` (harga, chart, intelligence) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `macro_data` (FRED, FedWatch, kalender) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `news_feed` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `journal`, `portfolio` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `community_chat`, `war_room` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `ai_auto_signal` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| `telegram_alerts` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| `publish_research` | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| `manage_news_events` | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| `admin_panel` | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| **Akses Terminal sama sekali** | ⚠️ lihat di bawah | ✅ | ✅ | ✅ | ✅ | ✅ |

⚠️ **Satu keputusan yang belum bisa saya ambil:** direktif TAHAP 4 berbunyi
*"Member umum tidak otomatis memperoleh akses Terminal."* Ada dua tafsir dan
keduanya sah:

- **Tafsir A — Terminal terbuka, fitur premium terkunci:** MEMBER boleh membuka
  Terminal dan melihat harga/chart/news, tapi `ai_auto_signal` &
  `telegram_alerts` terkunci. ("tidak otomatis dapat akses *fitur*")
- **Tafsir B — Terminal tertutup total untuk MEMBER:** tab Terminal tidak
  muncul / menampilkan halaman upgrade. ("tidak otomatis dapat akses
  *Terminal*")

Tafsir B lebih ketat dan lebih sesuai bunyi harfiah direktif. **Perlu
keputusan Anda** — ini mengubah UI, Rules, dan 4 kasus uji.

**Penegakan matriks ini (bukan hanya di UI):**
1. Bridge `terminal-session` menolak role yang tidak boleh masuk → tidak ada
   sesi Terminal sama sekali
2. `tp2-entitlement` menghitung fitur dari role Community terbaru
3. Setiap endpoint data `tp2-*` memverifikasi ID token Terminal +
   `requireFeature` (mekanisme yang sudah ada)
4. Firestore Rules Terminal: `role`/`isAdmin` tetap tidak bisa ditulis klien
5. `TERMINAL_OPEN_ACCESS = false` **wajib** (menutup blocker B-6), kalau tidak
   seluruh matriks di atas tidak berlaku

---

## 4. Rencana perubahan per berkas

### Community (minimal, agar fitur v48 tidak tersentuh)

| Berkas | Perubahan | Risiko |
|---|---|---|
| `index.html` — `#bnav` (baris 1279) | Tambah 1 tombol tab `terminal`. Tab `chats` dipecah tampilannya menjadi **Pribadi** (`seg=dm`) dan **Room** (`seg=room`) sesuai TAHAP 2, memakai mekanisme `data-seg` yang sudah ada | Rendah — hanya markup nav + CSS |
| `index.html` — CSS baris 349–350 | Tambah selector `#v-app[data-tab=terminal] #t-terminal{display:flex}` | Rendah |
| `index.html` — `go(tab, seg)` (3547) | Saat `tab === "terminal"`: pasang iframe sekali (lazy), kirim sesi lewat `postMessage`, hentikan listener berat seperti yang sudah dilakukan untuk tab lain | Sedang — harus tidak mengganggu `dvStop()`/`vrAbort()` panggilan voice |
| `index.html` — blok baru `#t-terminal` | Kontainer + `<iframe>` + penanganan `postMessage` (verifikasi `event.origin === location.origin`) | Sedang |
| `netlify/functions/terminal-session.js` | **BARU** — bridge | Tinggi (keamanan) → uji kriptografi wajib |
| `netlify/functions/_lib/bridge-*.js` | **BARU** — verifikasi token + mint custom token (tanpa dependency, pola `crypto` yang sudah dipakai `push.js`) | Tinggi |
| `netlify.toml` | Header CSP **khusus `/terminal/*`** (bukan `/*`), `Cache-Control` untuk `/terminal/*`, scheduler tidak diubah | Sedang — CSP salah = chart/TradingView mati |
| `firestore.rules` Community | **Tidak diubah oleh integrasi ini.** Bridge membaca `profiles` dengan service account, tidak butuh aturan baru | — |

### Terminal (dipasang di `/terminal/` pada site Community)

| Berkas | Perubahan | Risiko |
|---|---|---|
| `index.html` | **Hapus layar login/registrasi dari alur** (tidak dihapus dari kode sampai alur baru terbukti — dijadikan mode fallback di belakang flag). Tambah penerimaan `postMessage` + `signInWithCustomToken`. UI Terminal lain **tidak disentuh** | Tinggi |
| `netlify/functions/*` → `tp2-*` | Rename 7 function (menghindari bentrok `news`), sesuaikan path di frontend Terminal | Sedang — salah satu terlewat = modul mati |
| `_lib/auth.js` | Tidak diubah. Tetap memverifikasi token project Terminal | — |
| `_lib/entitlements.js` | Tambah pemetaan role Community (satu tabel), `TERMINAL_OPEN_ACCESS` di-set `false` lewat env — **tanpa menghapus `effectiveRole()`** sesuai batasan `ACCESS_CHANGES.md` §6 | Sedang |
| `entitlement.js` → `tp2-entitlement.js` | Baca role dari Community (via service account) sebagai sumber kebenaran, cache 60 detik | Tinggi |
| `firestore.rules` Terminal | Tambah: `users/{uid}` hanya boleh dibuat oleh pemilik dengan UID berprefix `c_`; `role` & `isAdmin` tetap terkunci; dokumen `members` opsional | Tinggi → uji emulator wajib (B-2) |

### Env var baru

| Variabel | Dipasang di | Isi |
|---|---|---|
| `TERMINAL_SERVICE_ACCOUNT` | Netlify site Community (server-only) | JSON service account project **msfx-terminal-pro2** dengan peran minimum `Service Account Token Creator` + `Firebase Authentication Admin` |
| `FIREBASE_PROJECT_ID` | sudah ada / dipastikan | `msfx-terminal-pro2` (untuk `_lib/auth.js`) |
| `COMMUNITY_PROJECT_ID` | Netlify Community | `msfx-community` (audience yang diterima bridge) |
| `TERMINAL_OPEN_ACCESS` | Netlify Community | `false` |
| `TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, `FRED_API_KEY` | dipindahkan ke site Community | nilai dari Netlify Terminal yang lama |

`FIREBASE_SERVICE_ACCOUNT` (Community) **sudah ada** dan dipakai ulang — tidak
ada service account Community baru.

---

## 5. Migrasi akun Terminal lama

| Kasus | Penanganan |
|---|---|
| Akun Terminal lama (UID acak, bukan `c_*`) dengan data journal/portfolio | **Tidak dihapus.** Data tetap di `users/{uid-lama}`. Disediakan prosedur klaim: member login lewat Community, lalu Founder menjalankan skrip sekali-pakai yang menyalin subkoleksi ke `users/c_<cuid>` setelah verifikasi manual kepemilikan. **Tidak otomatis berdasarkan email** |
| Akun Terminal lama tanpa data | Dibiarkan; tidak bisa login lagi (layar login mandiri dimatikan) |
| Akun admin Terminal lama (`isAdmin: true`) | Tidak lagi menentukan apa pun; admin ditentukan role Community |

**Login mandiri Terminal tidak dihapus dari source** sampai alur baru terbukti
berfungsi (persyaratan TAHAP 9), hanya dimatikan lewat flag.

---

## 6. Rencana TAHAP 5 & 6 (General / Private Discussion + Welcome Bot)

Dirancang di atas struktur Community yang sudah ada, bukan sistem baru:

- **General Discussion** = room `general` yang sudah ada. Tautan undangan
  `?join=general&t=<token>` — token undangan bertanda tangan server
  (HMAC + `exp`), ditukar di function → menulis keanggotaan. Wajib login.
- **Private Discussion** = room baru `private` dengan daftar izin eksplisit
  (`roomAccess/{room}/members/{uid}`), diberikan **hanya** setelah persetujuan
  admin. **Tautan General tidak pernah membuka Private** — token undangan
  memuat `room` di dalam payload yang ditandatangani, jadi tidak bisa diubah.
- **Welcome bot** = dokumen `botMessages` + function yang dipicu saat profil
  baru dibuat; anti-duplikat lewat `welcomeLogs/{uid}` (pola yang sama dengan
  `alertLogs/mention_*` yang sudah terbukti di `push.js`).
- **XM onboarding** = `xmVerifications/{uid}` dengan status
  `pending|approved|rejected|revoked`, form pengajuan, notifikasi member+admin,
  `auditLogs` untuk setiap perubahan status. **Verifikasi admin manual dulu.**
  Tidak ada API/webhook XM sampai dokumentasi partner resmi tersedia.
  **Tidak pernah meminta password atau OTP XM.**

Tahap ini dikerjakan **setelah** TAHAP 2–4 lulus uji, karena bergantung pada
identitas terpadu.

---

## 7. Daftar risiko

| # | Risiko | Dampak | Mitigasi |
|---|---|---|---|
| R-1 | Service account Terminal bocor dari env Netlify | Akses penuh ke project Terminal, melewati Rules | Peran minimum (hanya token creator + auth admin), hanya dipakai 1 function, tidak pernah dikirim ke klien, rotasi terdokumentasi |
| R-2 | CSP Terminal ikut berlaku ke Community | Chat/voice call/TURN/store rusak | CSP di-scope `for = "/terminal/*"`; uji setiap halaman Community setelah perubahan header |
| R-3 | Function `news` bentrok | AI News Predictor Community mati | Prefix `tp2-*`; uji `/.netlify/functions/news` Community tetap hidup |
| R-4 | iframe gagal di iOS (safe-area, 100vh, nested iframe TradingView) | Terminal tidak bisa dipakai di iPhone | Uji wajib di perangkat nyata; `tools/device-probe.html` Community sudah ada untuk ini |
| R-5 | `TERMINAL_OPEN_ACCESS` lupa di-set `false` | Seluruh member Community dapat fitur premium | Dijadikan bagian checklist deploy + `tp2-health` melaporkan status gate |
| R-6 | Rules Terminal belum pernah diuji emulator (B-2) | Perilaku Rules sungguhan belum terverifikasi | **BLOCKED** sampai emulator jalan; jangan deploy Rules produksi |
| R-7 | Custom token dipakai ulang (replay) | Sesi Terminal dibuat ulang oleh pihak yang mencuri token | `exp` 5 menit, sekali pakai di klien, selalu di atas HTTPS same-origin |
| R-8 | Role Community berubah saat sesi Terminal aktif | Akses tidak sinkron | Entitlement baca ulang tiap ≤60 detik (§2) |
| R-9 | Memindahkan env var provider ke site Community | Modul market data mati setelah pindah | Checklist env var + `tp2-health` + uji 12 modul |
| R-10 | Ukuran halaman: Community 773 KB + Terminal 1,3 MB satu origin | Kuota bandwidth & waktu muat di jaringan lemah | iframe lazy — Terminal hanya dimuat saat tab dibuka pertama kali |
| R-11 | Rules Community v47/v48 USULAN masih belum dideploy | Fitur mention/sematan v48 berjalan dengan fallback; integrasi menambah satu lagi perubahan Rules yang menunggu | Dibiarkan terpisah — integrasi ini tidak menyentuh Rules Community |
| R-12 | Push FCM: service worker Community di root, iframe Terminal di `/terminal/` | Scope SW bisa bertabrakan kalau Terminal nanti punya SW | Terminal tidak memasang SW; `Service-Worker-Allowed` Community tidak diubah |

---

## 8. Blocker yang butuh tindakan Anda sebelum implementasi bisa diuji

| ID | Blocker | Siapa | Kenapa memblokir |
|---|---|---|---|
| **I-1** | **Service account project `msfx-terminal-pro2`** belum ada. Tanpa ini custom token tidak bisa ditandatangani | Anda (Google Cloud Console → IAM → Service Accounts) | Inti identity bridge. Saya **tidak akan mengarang** kredensial |
| **I-2** | Lima langkah Console Terminal (B-3): aktifkan Email/Password, buat Firestore, deploy Rules, authorized domains, `FIREBASE_PROJECT_ID` | Anda | Tanpa ini tidak ada project untuk dititipkan sesi |
| **I-3** | Keputusan **Tafsir A vs B** untuk akses MEMBER (§3) | Anda | Mengubah UI, Rules, dan 4 kasus uji |
| **I-4** | Role **"Priority"** yang disebut direktif TAHAP 4 **tidak ada** di Community maupun Terminal | Anda | Tidak bisa diimplementasikan tanpa definisi: apakah ini nama baru untuk VIP, atau tier baru yang harus dibuat? |
| **I-5** | Persetujuan matriks role-feature (§3) | Anda | Direktif mewajibkan izin eksplisit Founder |
| **I-6** | Emulator Firestore (B-2) tidak dapat dijalankan di lingkungan ini | Lingkungan | Uji Rules → **BLOCKED**, bukan PASS |
| **I-7** | Egress Firebase/provider diblokir | Lingkungan | Uji login, token sungguhan, 12 modul data → **BLOCKED** |
| **I-8** | Topologi deploy: satu site (opsi A) atau dua site + proxy (opsi B) | Anda | Menentukan struktur ZIP, env var, dan panduan deploy |

---

## 9. Urutan implementasi bertahap (setiap tahap diuji sebelum lanjut)

| Tahap | Isi | Bisa diuji di sini? |
|---|---|---|
| **P2-1** | Bridge `terminal-session` + lib verifikasi/mint + unit test kriptografi (keypair buatan sendiri, RS256 sungguhan — pola `role-auth.js`) | ✅ Ya |
| **P2-2** | Pemetaan role + matriks + `tp2-entitlement` + unit test matriks penuh | ✅ Ya |
| **P2-3** | Navigasi terpadu (Pribadi/Room/Terminal) + iframe + postMessage | ⚠️ Sebagian (uji statis/DOM; perangkat nyata = Anda) |
| **P2-4** | Rename function `tp2-*` + penyesuaian path + uji struktur deploy | ✅ Ya |
| **P2-5** | Firestore Rules Terminal (`c_*` UID) + lint statis + kasus emulator (ditulis, belum dijalankan) | ⚠️ Lint ya, emulator BLOCKED |
| **P2-6** | Matikan login mandiri Terminal di belakang flag + migrasi akun lama | ✅ Logika ya |
| **P2-7** | TAHAP 5 & 6 (General/Private Discussion, Welcome Bot, XM onboarding) | Setelah P2-1..6 lulus |

**Tidak ada deploy ke produksi dari sesi ini.** Tidak ada Rules yang dideploy.
Tidak ada data produksi yang disentuh.
