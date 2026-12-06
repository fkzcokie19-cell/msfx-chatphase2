# ARSITEKTUR — MSFX Ecosystem Integration Phase 2

## 1. Gambaran besar

```
                        SATU NETLIFY SITE · SATU ORIGIN
   ╔══════════════════════════════════════════════════════════════════════════╗
   ║                                                                          ║
   ║   /                     index.html — MSFX Private Chat Community         ║
   ║                         ┌──────────────────────────────────────────┐      ║
   ║                         │ #bnav  Pribadi · Room · Terminal ·       │      ║
   ║                         │        Stories · Members · Store ·       │      ║
   ║                         │        Profile                           │      ║
   ║                         └──────────────────────────────────────────┘      ║
   ║                                      │ tab "Terminal"                    ║
   ║                                      ▼                                   ║
   ║   /terminal/index.html  ┌──────────────────────────────────────────┐      ║
   ║                         │ <iframe> MSFX Terminal Pro2              │      ║
   ║                         │ UI UTUH — tanpa layar login sendiri      │      ║
   ║                         └──────────────────────────────────────────┘      ║
   ║                                                                          ║
   ║   /.netlify/functions/                                                   ║
   ║   ┌──────────────────────────────────────────────────────────────────┐    ║
   ║   │ LAMA (Community, tidak disentuh)                                 │    ║
   ║   │   push · points · store · store-expire · game · recruit ·        │    ║
   ║   │   news · news-tick · ai · turn                                   │    ║
   ║   ├──────────────────────────────────────────────────────────────────┤    ║
   ║   │ BARU                                                             │    ║
   ║   │   terminal-session        ← IDENTITY BRIDGE                      │    ║
   ║   ├──────────────────────────────────────────────────────────────────┤    ║
   ║   │ TERMINAL (di-prefix tp2- agar `news` tidak bentrok)              │    ║
   ║   │   tp2-quote · tp2-cryptoquote · tp2-news · tp2-intelfeed ·       │    ║
   ║   │   tp2-fedwatch · tp2-entitlement · tp2-health                    │    ║
   ║   └──────────────────────────────────────────────────────────────────┘    ║
   ╚══════════════════════════════════════════════════════════════════════════╝
          │                                              │
          │ Firebase Auth + Firestore                    │ Firebase Auth + Firestore
          ▼                                              ▼
 ┌────────────────────────────────┐         ┌────────────────────────────────┐
 │  PROJECT  msfx-community       │         │  PROJECT  msfx-terminal-pro2   │
 │  (223450751846)                │         │  (313548552731)                │
 │                                │         │                                │
 │  SUMBER IDENTITAS & MEMBERSHIP │         │  DATA TERMINAL MILIK MEMBER    │
 │   profiles/{uid}               │         │   users/c_{cuid}               │
 │     name, role, status, …      │         │     + private/  (Telegram)     │
 │   members_private/{uid} (email)│         │     + journal/                 │
 │   rooms, stories, store, …     │         │     + portfolio/               │
 │                                │         │     + alerts/                  │
 │  role = FOUNDER · ADMIN ·      │         │   community_chat, news_events, │
 │         ANALYST · MODERATOR ·  │         │   content_research             │
 │         PRIORITY · VIP · MEMBER│         │                                │
 └────────────────────────────────┘         └────────────────────────────────┘
```

**Dua project Firebase tetap terpisah.** Tidak ada migrasi akun, tidak ada
penggabungan Rules, tidak ada kuota Firestore bersama. Yang menyambungkan
keduanya hanya satu Netlify Function.

---

## 2. Mengapa satu origin tetapi dua browsing context

Terminal `index.html` 1,3 MB memakai Firebase **compat SDK**; Community
773 KB memakai **modular SDK v10**. Keduanya mendefinisikan global dengan nama
yang sama (`db`, `auth`, `$`). Menyatukannya menjadi satu dokumen berarti
mempertaruhkan chat, push, Store, dan Game Center yang sudah berjalan — untuk
keuntungan yang tidak ada, karena pengguna tidak pernah melihat kedua UI
sekaligus.

iframe di dalam satu origin memberi semua yang dibutuhkan:

| Kebutuhan | Terpenuhi karena |
|---|---|
| UI Terminal utuh 100% | Dokumen terpisah, CSS & JS Terminal tidak bersentuhan dengan Community |
| Tidak ada reload penuh saat berpindah tab | iframe dimuat sekali, lalu hanya disembunyikan/ditampilkan lewat atribut `data-tab` yang sudah ada |
| `X-Frame-Options: SAMEORIGIN` Terminal terpenuhi | Origin-nya memang sama |
| Firebase Auth berfungsi di iOS Safari | Storage tidak terpartisi karena bukan pihak ketiga |
| `postMessage` aman | `event.origin === location.origin` cukup, ditambah pemeriksaan `event.source` |
| Risiko terhadap fitur Community | ≈ nol: satu tombol nav, satu blok CSS, satu modul JS, satu function baru |

**Harga yang dibayar, dinyatakan terang-terangan:** total 2,1 MB aset pada satu
origin. Karena itu iframe **lazy** — Terminal hanya diunduh saat tab-nya
dibuka pertama kali, dan **tidak diunduh sama sekali** kalau server menolak
akses (member MEMBER tidak pernah mengunduh 1,3 MB untuk kemudian melihat
pesan penolakan).

---

## 3. Aliran satu sesi, dari login sampai data

```
 1  Member login di Community
    Firebase Auth project msfx-community → ID token (aud: msfx-community, 1 jam)

 2  Member menekan tab "Terminal"
    TP2.open() → POST /.netlify/functions/terminal-session
                 Authorization: Bearer <ID token Community>

 3  terminal-session memeriksa, berurutan dan fail closed:
      a. metode POST                                    → 405
      b. rate limit per IP                              → 429
      c. verifikasi RS256 penuh terhadap kunci publik Google:
         alg · kid · tanda tangan · iss · aud · exp · iat · auth_time · sub
                                                         → 401
      d. email_verified === true                        → 403
      e. baca profiles/{sub} DENGAN TOKEN PENGGUNA
         (tunduk Rules Community, tanpa service account) → 403 / 502
      f. decideAccess(): MEMBER ditolak · status != active ditolak ·
         role tak dikenal ditolak · tanpa profil ditolak → 403
      g. mint custom token project Terminal, exp 5 menit → 503 bila
         uid = "c_" + <uid Community>                        SA belum ada
         claims = { role, src:"community", cuid, crole }

 4  Ditolak → iframe TIDAK dimuat. Pesan alasan ditampilkan di panel.
    Lolos  → iframe dimuat, custom token + ID token Community dikirim
             lewat postMessage same-origin.

 5  Terminal: signInWithCustomToken(customToken)
    → sesi Firebase Auth SAH di project msfx-terminal-pro2
    → Firestore client (journal, portfolio, alerts, settings) berjalan normal
    → dokumen users/c_{cuid} disediakan sendiri bila belum ada
      (Rules memvalidasi prefix uid + claim src/cuid)

 6  Setiap panggilan data Terminal membawa DUA token:
      Authorization: Bearer <ID token Terminal>      → identitas sesi
      X-MSFX-Community-Token: <ID token Community>   → validasi ulang role

 7  tp2-entitlement memvalidasi ulang (cache 60 detik):
      - verifikasi token Community
      - cPayload.sub HARUS == cuid dari uid Terminal (anti-tumpang token)
      - baca profiles/{cuid} ulang → role & status TERBARU
      - fitur dihitung dari role Community, BUKAN dari claim di token
    → role dicabut / akun dinonaktifkan: fitur tertutup dalam ≤60 detik
```

---

## 4. Lapisan penegakan izin

| # | Lapisan | Kalau dilewati |
|---|---|---|
| 1 | Tab Terminal & panel gate di Community | Hanya kenyamanan — **dianggap bisa dilewati** |
| 2 | `terminal-session` menolak role tidak berhak | Tidak ada sesi Terminal yang pernah terbentuk |
| 3 | iframe tidak dimuat saat ditolak | Kode Terminal tidak pernah sampai ke browser |
| 4 | Verifikasi kriptografis ID token Terminal pada setiap endpoint | 401 |
| 5 | `tp2-entitlement` membaca ulang role Community ≤60 detik | Fitur tertutup |
| 6 | `requireFeature` per endpoint data | 403, provider API tidak dipanggil |
| 7 | Firestore Rules Terminal: `role`/`isAdmin` tidak bisa ditulis klien | Eskalasi gagal di server |
| 8 | Firestore Rules Community: `profiles.role` hanya Founder/Admin | Eskalasi gagal di server |

Lapisan 6 penting dan sering dilupakan: penolakan terjadi **sebelum** provider
dipanggil, jadi akun tanpa membership tidak bisa menghabiskan kuota API
berbayar. Diuji di `terminal-src/tests/unit/role-auth.js` §E.

---

## 5. Yang sengaja TIDAK dipakai

| Pendekatan | Alasan ditolak |
|---|---|
| Cocokkan **email** antar project | Email sama bukan bukti identitas sama; rapuh terhadap perubahan email. UID Terminal diturunkan deterministik dari UID Community (`c_<uid>`) |
| Kirim `uid`/`role` lewat `postMessage` lalu dipercaya | Bisa dipalsukan dari DevTools. `terminal-session` tidak membaca body permintaan sama sekali — diuji di `tests/p2-bridge-token.test.js` §D |
| Cloud Function terjadwal menyalin role tiap jam | Pencabutan izin tertunda sampai 1 jam. Gagal memenuhi TAHAP 8 butir 5 |
| Mempercayai custom claim `role` sebagai kata akhir | Claim ikut di ID token yang berlaku 1 jam → lubang 1 jam. Karena itu ada validasi ulang ≤60 detik |
| Service account Community untuk membaca role | Kewenangan berlebih. Rules Community sudah mengizinkan member membaca profil, jadi token pengguna cukup |
| Menggabungkan Rules kedua project | Model data berbeda; aturan satu sistem akan berlaku pada koleksi sistem lain |
| Satu project Firebase untuk keduanya | Migrasi akun + penggabungan Rules + kuota bersama. Terlalu berisiko sekarang |

---

## 6. Kewenangan kunci yang dipakai integrasi ini

| Kunci | Lokasi | Kewenangan | Dipakai untuk |
|---|---|---|---|
| ID token Community (per pengguna) | browser | sebatas pengguna itu, tunduk Rules | membaca `profiles/{uid}` miliknya |
| Service account **Terminal** | env Netlify `TERMINAL_SERVICE_ACCOUNT` | **hanya menandatangani** custom token | mint sesi Terminal |
| Service account **Community** | env Netlify `FIREBASE_SERVICE_ACCOUNT` (sudah ada) | Admin di Community | push, points, store, game — **tidak** dipakai jalur integrasi ini |
| API key web (kedua project) | di dalam HTML | identifier publik, bukan rahasia | inisialisasi SDK |

Service account Terminal **tidak membaca dan tidak menulis satu dokumen pun**.
Peran IAM minimumnya ada di `docs/ENV-VARS-P2.md`.
