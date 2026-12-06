# AUDIT TAHAP 1 — MSFX Ecosystem Integration Phase 2

Tanggal audit: 17 Oktober 2026
Sumber yang diaudit:
- `MSFX-v48-CHAT-UX-V1.zip` → MSFX Private Chat Community, v48
- `MSFX_Terminal_Pro2_v2.5.0_RC.zip` → MSFX Terminal Pro2, v2.5.0 RC

Audit ini **belum mengubah satu baris kode pun**. Isinya fakta yang terbaca
dari source code, bukan asumsi.

---

## 1. Fakta konfigurasi Firebase (diverifikasi dari source, tidak ditebak)

| | Community | Terminal |
|---|---|---|
| Project ID | **`msfx-community`** | **`msfx-terminal-pro2`** |
| Project number / messagingSenderId | **223450751846** | **313548552731** |
| authDomain | `msfx-community.firebaseapp.com` | `msfx-terminal-pro2.firebaseapp.com` |
| Web API key | `AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4` | `AIzaSyBQesR3PV-L0KoA1tb9m73-8nHczK19gZw` |
| Lokasi config | `index.html:1330`, `firebase-messaging-sw.js`, `netlify/lib/fsrest.js:4`, `netlify/functions/push.js:3` | `index.html:4020` (satu blok terpusat) |

Project number Terminal yang Anda berikan (313548552731) **cocok persis**
dengan yang ada di source. Project ID Community **tidak ditebak** — diambil
dari lima lokasi di source Community dan konsisten di semuanya.

**Konsekuensi yang menentukan seluruh arsitektur integrasi:** ini dua project
Firebase yang berbeda. Firebase Auth **tidak** membagi sesi antar project. ID
token `msfx-community` punya `aud: "msfx-community"`; Terminal memverifikasi
`aud` terhadap `FIREBASE_PROJECT_ID`-nya sendiri dan akan **menolak** token itu
dengan 401. Tidak ada cookie, localStorage, atau trik frontend yang mengubah
hal ini — ini verifikasi kriptografis di server.

---

## 2. Community — inventaris fitur aktif yang harus dipertahankan

Satu file `index.html` (773 KB) + modul lazy-load + 11 Netlify Functions.

**Navigasi saat ini** (`#bnav`, `index.html:1279`) — 5 tab, dikendalikan CSS
lewat atribut `data-tab`/`data-seg` pada `#v-app` (`index.html:1233`, CSS
baris 349–350), diaktifkan fungsi `go(tab, seg)` (`index.html:3547`):

| Tab | `data-tab` | `data-seg` | Isi |
|---|---|---|---|
| Chats | `chats` | `dm` | Chat pribadi (DM) |
| Chats | `chats` | `room` | 16 room komunitas |
| Stories | `stories` | — | Story 24 jam |
| Members | `members` | — | Direktori member + profil + editor role |
| Store | `store` | — | MSFX Store 2.0 (Stage 4) |
| Profile | `profile` | — | Profil, pengaturan, notifikasi |

Penting: **"Pribadi" dan "Room" yang diminta pada TAHAP 2 sudah ada**, tetapi
sebagai dua segmen di dalam satu tab `chats`, bukan dua tab terpisah.

**Fitur aktif lain yang tidak boleh rusak:**
- 16 room: `general, profit, gold, forex, fundamental, setup, announcement, chart, aipred, journal, astro, lunar, research, calendar, brief, yinyang`
- Chat pribadi + voice note + forward + reply + reaksi + edit/hapus
- v48 Chat UX: Liquid Glass, banner sematan (`#pinbar`), mention berbasis UID (`mentions[]`/`mnames[]`), composer baru, pratinjau voice note
- Push FCM (`firebase-messaging-sw.js` + `netlify/functions/push.js`), 8 jenis: `new, status, room, mention, voice, dm, test, stats`
- Stories, Member directory + presence (`profiles.lastSeen`), MSFX Points, MSFX Store 2.0, Game Center (+5 minigame), MSFX Competition, Treasure Circle Event, Recruitment (`recruit.js`), AI News Predictor (`news.js` + scheduler `news-tick` tiap 10 menit), `store-expire` tiap 15 menit
- Voice/video call peer (TURN via metered.ca, `index.html:3089`)

**Netlify Functions Community:** `ai, game, news, news-tick, points, push, recruit, store, store-expire, turn`
**Library backend:** `netlify/lib/` (20 file; `fsrest.js` = akses Firestore REST dengan service account)

**Model identitas & role Community (sumber kebenaran member):**
- Auth: Firebase Auth Email/Password, **`emailVerified` wajib** (diperiksa
  server di `push.js:44`)
- Profil: `profiles/{uid}` — `name, nameLower, username, photo, role, status, lastSeen, joinedAt`
- Email member: `members_private/{uid}` (terpisah dari profil publik)
- Role (`index.html:2063`, 6 nilai + 1 alias):

  | Role | rank | Badge |
  |---|---|---|
  | `FOUNDER` | 5 | centang biru |
  | `ADMIN` | 4 | centang biru |
  | `ANALYST` | 3 | chip |
  | `MODERATOR` | 2 | chip |
  | `VIP` | 1 | centang kuning |
  | `MEMBER` | 0 | tanpa badge |
  | `PREMIUM` | → alias ke `VIP` | data lama |

- `status`: `active` saat profil dibuat; Rules mengizinkan admin mengubah `role` + `status`
- Penegakan: `firestore.rules` fungsi `role()`, `staff()`, `admin()`, `analyst()`
  (baris 28–31). Pengangkatan role: FOUNDER → `MEMBER/VIP/ADMIN`;
  ADMIN → `MEMBER/VIP` saja; **FOUNDER hanya lewat Firebase Console**;
  tidak bisa mengubah role sendiri
- Backend memegang **service account**: env `FIREBASE_SERVICE_ACCOUNT`
  (`push.js:19`, `fsrest.js:8`) — Community sudah punya kemampuan Admin-level
  di project-nya sendiri

**Status Rules Community:** `firestore.rules` produksi **belum berubah sejak
v44** (md5 `473872ae...`). Dua file usulan belum dideploy:
`firestore-rules-v47-USULAN.txt`, `firestore-rules-v48-USULAN.txt`.
Artinya fitur mention UID & sematan v48 masih berjalan dengan *fallback* ke
bentuk lama karena Rules produksi belum mengizinkan field `mentions`/`mnames`.

**Deploy:** Netlify, `publish` = akar repo, `netlify.toml` memblokir
`/netlify/*` → 404 `force` (melindungi kunci jawaban kuis). **Tidak ada CSP**
di Community.

---

## 3. Terminal Pro2 — inventaris fitur dan alur autentikasi

Satu file `index.html` (1,3 MB) + 7 Netlify Functions + `_lib/` + Rules + 68 file total.

**Netlify Functions:** `quote, cryptoquote, news, intelfeed, fedwatch, entitlement, health`
**Library:** `_lib/auth.js` (verifikasi ID token RS256 tanpa Admin SDK),
`_lib/entitlements.js` (kebijakan role — satu sumber kebenaran),
`_lib/cache.js`, `_lib/http.js`, `_lib/respond.js`

**Terminal MASIH punya registrasi & login mandiri** — ini jawaban atas
TAHAP 1 butir 4:

| Lokasi | Yang terjadi |
|---|---|
| `index.html:5188` | `createUserWithEmailAndPassword` — **halaman registrasi mandiri aktif** |
| `index.html:5193` | tulis `users/{uid}` = `{name, email, createdAt, isAdmin:false, disabled:false}` |
| `index.html:5201` | tulis `members/{uid}` = `{name, joinedAt}` (direktori publik) |
| `index.html:5224` | `signInWithEmailAndPassword` — login mandiri aktif |
| `index.html:5207/5225/5543` | `onAuthStateChanged` → `startSession(user)` |
| `index.html:5244/5267` | `signOut` |
| `index.html:5260` | `startSession` menolak akun dengan `disabled === true` |

Jadi **hari ini Terminal adalah sistem registrasi/membership kedua** — tepat
yang dilarang direktif. Akun Terminal berada di project `msfx-terminal-pro2`
dan tidak punya hubungan apa pun dengan akun Community.

**Role Terminal** (`_lib/entitlements.js`) — 5 nilai, berbeda total dari Community:

| Role | rank |
|---|---|
| `disabled` | −1 |
| `member` | 0 |
| `premium` | 1 |
| `vip` | 2 |
| `admin` | 3 |

Sumber role (urutan): custom claim `role` → `users/{uid}.role` → default `member`.
Field lama `isAdmin: true` dipetakan ke `admin`.

**Matriks fitur Terminal saat ini** (`FEATURE_POLICY`):

| Fitur | Role minimum |
|---|---|
| `ai_auto_signal` | `premium` |
| `telegram_alerts` | `premium` |
| `market_data`, `macro_data`, `news_feed`, `journal`, `portfolio`, `community_chat`, `war_room` | `member` |
| `admin_panel`, `publish_research`, `manage_news_events` | `admin` |

**🔴 TEMUAN KEAMANAN AKTIF — gate membership Terminal sedang DIMATIKAN.**
`TERMINAL_OPEN_ACCESS` default **aktif** (`entitlements.js`, `openAccessEnabled()`):
setiap akun terautentikasi dinaikkan ke role efektif `vip`. Artinya **saat ini
siapa pun yang mendaftar di Terminal langsung mendapat `ai_auto_signal` dan
`telegram_alerts`**. Ini disengaja untuk tahap uji mandiri (blocker B-6), tapi
**harus ditutup sebelum integrasi dianggap selesai** — kalau tidak, menyambung
Community ke Terminal berarti seluruh member Community mendapat fitur premium.
Yang tetap tertutup: `admin_panel`, `publish_research`, `manage_news_events`,
akun `disabled`, dan seluruh endpoint data tetap menuntut ID token sah.

**Koleksi Firestore Terminal** (`firestore.rules`): `users/{uid}` (+ subkoleksi
`private`, `journal`, `portfolio`, `alerts`), `members/{uid}`, `community_chat`,
`news_events`, `content_research`.

**Konsekuensi penting:** Terminal **menulis dan membaca Firestore project-nya
sendiri dari browser** (journal, portfolio, alerts, settings privat termasuk
Telegram bot token user). Jadi Terminal **butuh sesi Firebase Auth yang sah di
project `msfx-terminal-pro2`** — tidak cukup hanya "mempercayai" identitas
Community di level backend. Ini yang menentukan bentuk identity bridge
(lihat rencana §2).

**Keamanan yang sudah benar dan tidak boleh dirusak:**
- Verifikasi ID token RS256 penuh: `alg` wajib RS256 (`alg:none`/HS256 ditolak),
  `kid` dicocokkan ke sertifikat publik Google, `iss`, `aud`, `exp`, `iat`,
  `auth_time`, `sub` — semuanya diperiksa (`_lib/auth.js`)
- 5 endpoint data menolak tanpa token sah (401); role dari query string/header
  `X-Role` diabaikan; fail-closed saat `/entitlement` gagal
- Konten premium tidak dirender ke DOM saat terkunci (bukan sekadar overlay)
- Tidak ada service account / private key di HTML
- CSP ketat di `netlify.toml`, `X-Frame-Options = SAMEORIGIN`

**Deploy:** Netlify site terpisah, `publish = "."`, functions `netlify/functions`.
Env var wajib: `FIREBASE_PROJECT_ID`, `TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`,
`FRED_API_KEY`; opsional `REQUIRE_AUTH`, `ALLOWED_ORIGINS`, `TERMINAL_OPEN_ACCESS`.

---

## 4. Blocker Terminal yang masih terbuka (dibaca dari `docs/BLOCKERS.md`)

| ID | Isi | Status terhadap integrasi |
|---|---|---|
| 🔴 B-1 | API key Finnhub lama belum dirotasi | **Tidak memblokir integrasi**, tapi tetap lubang keamanan aktif |
| 🔴 B-2 | Uji Firestore Rules belum pernah dijalankan (88 kasus ditulis, 0 dijalankan) — `npm install` diblokir proxy | **MEMBLOKIR deploy Rules**. Sama di lingkungan ini (lihat §6) |
| 🟡 B-3 | Project Firebase baru belum diverifikasi end-to-end; 5 langkah Console belum dikonfirmasi | **MEMBLOKIR pengujian integrasi** — kalau Firestore/Auth Terminal belum aktif, bridge tidak bisa diuji |
| 🟠 B-4 | Provider market data belum diverifikasi dengan panggilan nyata | Tidak memblokir integrasi auth |
| 🟠 B-5 | Akun admin pertama harus dibuat manual | Berubah bentuk: setelah integrasi, admin ditentukan Community (FOUNDER/ADMIN) |
| 🟡 B-6 | Kapan gate membership dinyalakan kembali | **INI INTI TAHAP 4** — harus ditutup oleh integrasi ini |
| 🟡 B-7 | Chart TradingView belum diverifikasi setelah deploy | Tidak memblokir auth, tapi masuk daftar uji TAHAP 8 butir 12 |

`docs/ACCESS_CHANGES.md` §5 sudah mendaftar 4 keputusan yang menunggu Anda —
semuanya masuk ke bagian "keputusan" di rencana.

---

## 5. Benturan teknis konkret yang ditemukan

| # | Benturan | Dampak | Penanganan |
|---|---|---|---|
| 1 | **Dua project Firebase** → Auth tidak berbagi sesi | Tidak ada jalan pintas frontend | Identity bridge + custom token (rencana §2) |
| 2 | **Nama function bentrok: `news`** ada di kedua proyek dengan isi berbeda (Community = AI News Predictor; Terminal = Finnhub news feed) | Kalau digabung dalam satu Netlify site, satu menimpa yang lain → AI News Predictor Community rusak | Prefix seluruh function Terminal → `tp2-*` |
| 3 | **`X-Frame-Options = SAMEORIGIN`** di Terminal | iframe lintas-origin ke site Terminal **diblokir browser** | Terminal harus tersaji dari origin yang sama dengan Community |
| 4 | **Partisi storage pihak ketiga (iOS Safari/ITP)** | Firebase Auth di iframe lintas-origin kehilangan IndexedDB → login Terminal gagal diam-diam di iPhone | Konsekuensi yang sama: harus same-origin |
| 5 | **CSP Terminal berlaku `for = "/*"`** | Kalau file Terminal masuk ke site Community, CSP ketat Terminal ikut berlaku ke Community dan memblokir host yang dipakai Community (`metered.ca` TURN, dll.) → chat/voice call rusak | CSP harus di-scope per path |
| 6 | **Redirect Community `/netlify/*` → 404 `force`** | Tidak menyentuh `/.netlify/functions/*` (jalur berbeda) → aman | Pertahankan apa adanya |
| 7 | **Role vocabulary berbeda total** (`FOUNDER/ADMIN/ANALYST/MODERATOR/VIP/MEMBER` vs `admin/vip/premium/member/disabled`) | Tidak ada pemetaan default yang benar; menebak = salah | Matriks role-feature harus diputuskan Founder (rencana §3) |
| 8 | **Role "Priority" yang disebut direktif TIDAK ADA** di Community maupun Terminal | Tidak bisa diimplementasikan tanpa definisi | **BLOCKER baru I-4** |
| 9 | **`TERMINAL_OPEN_ACCESS` default terbuka** | Menyambungkan Community sekarang = semua member dapat fitur premium | Harus di-set `false` sebagai bagian dari integrasi |
| 10 | Path `/terminal` **belum dipakai** di Community (0 kemunculan string "terminal") | Aman dipakai | — |
| 11 | Community pakai **Firebase SDK v10 modular**; Terminal pakai **compat SDK** | Kalau kedua `index.html` digabung jadi satu dokumen, dua SDK + global (`$`, `db`, `auth`) bertabrakan | Jangan satukan dokumen; pisahkan per browsing context |

---

## 6. Keterbatasan lingkungan kerja ini (dilaporkan apa adanya)

| Hal | Status |
|---|---|
| `npm install` / `registry.npmjs.org` | Hanya registry paket yang diizinkan lewat proxy; **Firebase emulator butuh unduhan JAR + Java** — belum dapat dipastikan jalan di sini |
| Egress ke host Firebase / Google | Diblokir allowlist proxy → **tidak bisa membuat akun uji, tidak bisa memverifikasi token sungguhan** |
| Egress ke provider market data | Diblokir → B-4 tetap terbuka |
| Deploy Netlify | Tidak ada kredensial Netlify di sesi ini → **tidak akan ada deploy otomatis** (sesuai TAHAP 7: dilarang) |

Konsekuensi jujur: seluruh pengujian yang menuntut Firebase sungguhan,
provider sungguhan, atau browser di perangkat Anda akan ditandai **BLOCKED**,
bukan PASS. Yang bisa diuji di sini: unit test logika, uji statis Rules,
uji kriptografi token dengan keypair buatan sendiri, dan uji struktur deploy.

---

## 7. Backup & titik rollback (TAHAP 1 butir terakhir)

Source asli kedua ZIP disimpan utuh dan tidak disentuh:

| Isi | Lokasi kerja |
|---|---|
| Community v48 asli | `audit/community/` (hasil ekstrak, read-only reference) |
| Terminal v2.5.0 RC asli | `audit/terminal/msfx-terminal-pro2/` |
| ZIP asli | tetap ada di folder unggahan |

Terminal juga sudah membawa `backup/index.BASELINE-original.html` sendiri.
Rencana rollback lengkap: `docs/ROLLBACK-PHASE2.md` (dibuat pada tahap
implementasi).

**Tidak ada data produksi yang dibaca, diubah, atau dihapus dalam audit ini.**
