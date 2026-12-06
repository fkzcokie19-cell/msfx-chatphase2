# DAFTAR FILE YANG BERUBAH — MSFX Ecosystem Integration Phase 2

Dasar pembanding:
- `MSFX-v48-CHAT-UX-V1.zip` (Community v48)
- `MSFX_Terminal_Pro2_v2.5.0_RC.zip` (Terminal v2.5.0 RC)

Diverifikasi byte-per-byte terhadap kedua ZIP sumber.

---

## 1. Community — hanya 6 berkas berubah

| Berkas | Perubahan | Risiko |
|---|---|---|
| `index.html` | **(g)** `MARKET_PROVIDER`: konstanta API key Twelve Data **dihapus** dan panggilan langsung ke `api.twelvedata.com` diganti panggilan ber-token ke `/.netlify/functions/market` (lihat baris `market.js` di bawah). **(a)** `#bnav`: tab `Chats` dipecah menjadi **Pribadi** (`data-nseg="dm"`) dan **Room** (`data-nseg="room"`), lalu tab **Terminal** ditambahkan. Story/Member/Store/Profile tidak berubah. **(b)** panel baru `#t-terminal` (gate + wrap iframe) setelah `#t-store`. **(c)** 7 baris CSS untuk `#t-terminal`. **(d)** modul `TP2` (identity bridge sisi Community: minta sesi, pasang iframe lazy, protokol postMessage). **(e)** `go(tab, seg)`: penandaan tombol aktif ikut memeriksa `data-nseg`; cabang `tab === "terminal"` memanggil `TP2.open()`. **(f)** handler klik nav meneruskan `data-nseg`. | Sedang |
| `netlify.toml` | Ditulis ulang untuk satu site yang menyajikan dua aplikasi. **Seluruh header & scheduler Community disalin apa adanya.** Tambahan: `[functions."tp2-*"]` + `[functions."terminal-session"]` (esbuild + `included_files = _lib/**`), header **khusus `/terminal/*`** (CSP + `frame-ancestors 'self'` + `X-Frame-Options`), `Cache-Control: no-store` untuk `/.netlify/functions/*`, redirect `/terminal-src/*` → 404 force, `/terminal` → `/terminal/index.html`, alias `/api/tp2/*`. | Sedang |
| `tools/make-staging-bundle.js` | Isolasi staging diperluas ke project Firebase **Terminal**. Alat kini membaca config produksi Terminal dari `terminal/index.html`, **menolak** membangun bundel tanpa blok `terminal` pada config staging, mengganti pengenal Terminal di seluruh kode deploy, mengecualikan `terminal-src/` dari bundel, dan memverifikasi tidak ada pengenal produksi Terminal yang tersisa. | Sedang |
| `tests/deploy-structure.test.py` | Penjaga struktur diperbarui ke Phase 2: daftar function, subfolder `_lib`, pola `exports.handler`, sifat `netlify.toml` (menggantikan hash byte), daftar nav baru. **38 kasus baru**, termasuk: function Community lama utuh, `news` & `tp2-news` tidak saling menimpa, CSP tidak di-scope ke `/*`, iframe tidak di-hard-code. | Rendah |
| `tests/store-ui.test.py` | Asersi nav diperbarui ke 7 tab; selector `[data-tab=chats]` dibuat eksplisit (`[data-nseg=dm]`) karena kini ada dua tombol dengan `data-tab="chats"`. | Rendah |
| `tests/store-mobile-ui.test.py` | Loop perpindahan tab mengecualikan `terminal` (membukanya memanggil bridge yang tidak di-stub harness Store) dan men-dedupe nama tab. | Rendah |
| `tests/staging-bundle.test.js` | Fixture config staging diberi blok `terminal`; **11 asersi baru** untuk isolasi Firebase Terminal; pemeriksaan kebocoran project ID dibuat sadar batas-token (agar nama header `x-msfx-community-token` tidak jadi positif palsu). | Rendah |

**Tidak berubah satu byte pun:** `firestore.rules`, `firebase-messaging-sw.js`,
`version.json`, seluruh `netlify/lib/**`, seluruh `netlify/functions/*` milik
Community (`ai`, `game`, `news`, `news-tick`, `points`, `push`, `recruit`,
`store`, `store-expire`, `turn`), `store/**`, `game/**`, `deploy-check.html`,
`manifest.webmanifest`, `404.html`, seluruh ikon, dan 36 berkas tes lainnya.

---

## 2. Berkas BARU — kode

| Berkas | Isi |
|---|---|
| `netlify/functions/market.js` | **BARU.** Proxy harga spot Market Hub Community. Menggantikan API key Twelve Data yang dulu di-hard-code di `index.html` dan dipanggil langsung dari browser. Wajib ID token Community, allowlist simbol, cache 7 menit **bersama seluruh member** (kuota gratis 800/hari), rate limit, dan key tidak pernah ikut di respons |
| `netlify/functions/terminal-session.js` | **Identity bridge.** POST, verifikasi kriptografis ID token Community, baca role, kebijakan akses, mint custom token project Terminal (exp 5 menit) |
| `netlify/functions/_lib/role-map.js` | **BARU.** Pemetaan role Community → Terminal + kebijakan akses. Satu sumber kebenaran, dipakai bridge dan entitlement |
| `netlify/functions/_lib/bridge-mint.js` | **BARU.** Penerbitan custom token dengan `crypto` bawaan (tanpa firebase-admin), validasi service account, penjaga claim reserved |
| `netlify/functions/_lib/community-profile.js` | **BARU.** Baca `profiles/{uid}` project Community **dengan ID token pengguna** (tunduk Rules, tanpa service account) |
| `netlify/functions/tp2-entitlement.js` | Dari `entitlement.js` Terminal, **ditulis ulang**: role dari Community, validasi ulang ≤60 detik, pemeriksaan `identity_mismatch`, akun legacy → nol fitur |
| `netlify/functions/tp2-quote.js`<br>`tp2-cryptoquote.js`<br>`tp2-news.js`<br>`tp2-intelfeed.js`<br>`tp2-fedwatch.js` | Function Terminal, **dipindah tanpa perubahan isi**, hanya di-prefix |
| `netlify/functions/tp2-health.js` | Dipindah + label `service` tidak lagi memuat nama project Firebase; `httpPrefix: "tp2-"` ditambahkan |
| `netlify/functions/_lib/auth.js`<br>`_lib/entitlements.js`<br>`_lib/cache.js`<br>`_lib/http.js`<br>`_lib/respond.js` | Dari `_lib/` Terminal. `auth.js`, `cache.js`, `http.js`, `respond.js` **tidak berubah**; `entitlements.js` berubah (lihat §4) |
| `terminal/index.html` | Terminal Pro2, dengan 5 perubahan (lihat §3) |

## 3. `terminal/index.html` — lima perubahan

| # | Perubahan | Keterangan |
|---|---|---|
| 1 | `MSFX_FIN` → prefix penuh `/.netlify/functions/tp2-` | 11 titik pemanggilan mengikutinya; 4 path yang dulu di-hardcode kini memakai konstanta yang sama |
| 2 | Modul `MSFX_BRIDGE` + `bridgeOnMessage` + `bridgeShowGate` + `bridgeCommunityToken` | Terima sesi dari Community lewat postMessage same-origin, `signInWithCustomToken`, layar penjelasan (bukan form login) |
| 3 | `authedFetch` mengirim header `X-MSFX-Community-Token` dan mengulang sekali saat server meminta token segar | Memungkinkan validasi ulang izin ≤60 detik |
| 4 | `standaloneAuthBlocked()` menjaga `handleRegister`/`handleLogin`; `handleLogout` meneruskan permintaan keluar ke Community | **Kode form & handler TIDAK dihapus** — hanya ditolak selama `allowStandaloneLogin === false` |
| 5 | `ensureBridgeUserDoc()` + `startSession` menyediakan `users/c_<cuid>` saat sesi jembatan pertama | Tanpa dokumen itu, `isActive()` di Rules menolak seluruh tulisan jurnal/portofolio |

**UI Terminal tidak diubah:** tidak ada perubahan pada CSS, tata letak,
komponen, chart, atau modul data mana pun. 3 blok `<script>` inline lolos
pemeriksaan sintaks (`terminal-src/tests/unit/syntax-check.js`).

## 4. `_lib/entitlements.js` — tiga perubahan

| Perubahan | Sebelum | Sesudah |
|---|---|---|
| `ROLE_RANK` | `disabled −1, member 0, premium 1, vip 2, admin 3` | `disabled −1, member 0, premium 1, vip 2, **priority 3**, admin 4` |
| `FEATURE_POLICY` — sinyal otomatis | `ai_auto_signal: 'premium'`, `telegram_alerts: 'premium'` | keduanya **`'vip'`** |
| `FEATURE_POLICY` — fitur dasar | 7 fitur pada `'member'` | 7 fitur pada **`'premium'`** |
| `ROLE_LABEL` | `member: 'Member'` | `member: 'Member (akun lama)'`, `premium: 'Staf MSFX'`, **`priority: 'Priority'`** |

`effectiveRole()`, `openAccessEnabled()`, `OPEN_ACCESS_TIER`, dan
`ADMIN_ONLY_FEATURES` **tidak dihapus** — sesuai batasan
`terminal-src/docs/ACCESS_CHANGES.md` §6 (mematikan gate harus tetap lewat satu
titik yang bisa dibalik). Alasan setiap perubahan ada di komentar berkasnya dan
di `docs/ROLE-MATRIX-P2.md` §4.

---

## 5. Firestore Rules — tiga berkas USULAN, tidak ada yang aktif

| Berkas | Project | Dasar | Perubahan |
|---|---|---|---|
| `firestore-rules-community-P2-USULAN.txt` | `msfx-community` | `firestore.rules` produksi (v44) | 3 baris: nilai role `PRIORITY` diizinkan pada cabang admin |
| `firestore-rules-community-P2-ATAS-v48-USULAN.txt` | `msfx-community` | `firestore-rules-v48-USULAN.txt` | 3 baris yang sama, untuk jalur kalau Rules v48 dideploy lebih dulu. **Deploy salah satu, bukan keduanya** |
| `firestore-rules-terminal-P2-USULAN.txt` | `msfx-terminal-pro2` | `terminal-src/firestore.rules` (v2.5.0) | 5 perubahan, semuanya **mempersempit**: `roleRank` + `priority`; `isBridgeSession()`; `users` create hanya akun jembatan (uid `c_`, claim `src`/`cuid`, field `role` dilarang); cabang admin-set-role **dimatikan**; jalur tulis `members/{uid}` ditutup |

`firestore.rules` Community dan `terminal-src/firestore.rules` **tidak diubah
di tempatnya** — keduanya tetap byte-per-byte sama dengan sumbernya.

---

## 6. Berkas BARU — tes

| Berkas | Kasus | Isi |
|---|---|---|
| `tests/p2-bridge-token.test.js` | **43** | Identity bridge dengan kriptografi nyata: kebijakan akses, verifikasi token (alg none/HS256/kunci lain/payload diubah/kedaluwarsa/project salah), pembacaan role dengan token pengguna, pemalsuan body/query/claim, bentuk & tanda tangan custom token, service account salah/tidak ada, kebocoran, kejujuran label, rate limit |
| `tests/p2-entitlement.test.js` | **24** | Matriks role-feature lewat endpoint, pencabutan izin saat sesi aktif, cache 60 detik, token kedaluwarsa/project salah/tanda tangan palsu, `identity_mismatch`, akun legacy, kejujuran label |
| `tests/market-endpoint.test.js` | **44** | Proxy harga: bukan proxy terbuka, allowlist simbol, cache bersama menghemat kuota, key tidak bocor lewat respons/pesan error, tidak mengarang angka saat provider gagal |
| `tests/p2-nav-ui.test.py` | **37** | Browser: struktur nav 7 tab, satu tombol aktif, perpindahan tanpa reload, member tanpa izin → **iframe tidak dimuat**, member berizin → iframe + protokol postMessage lengkap, pemeriksaan origin & sumber pesan |
| `tests/helpers/p2-harness.js` | — | Harness bersama: keypair RSA + sertifikat X.509 sungguhan, Firestore tiruan dua project |

## 7. `terminal-src/` — 8 berkas tes disesuaikan

Sumber Terminal disimpan di `terminal-src/` (diblokir 404 oleh `netlify.toml`,
dan dikecualikan dari bundel staging). Yang berubah hanya **jalur** dan
**asersi yang mengikuti perubahan kebijakan**:

| Berkas | Perubahan |
|---|---|
| `tests/unit/run.js` | helper `FN` → akar site gabungan + prefix `tp2-` |
| `tests/unit/role-auth.js` | helper `FN` sama; **7 blok asersi** diperbarui ke kontrak Phase 2 (bukan dilemahkan — 42 → **52 kasus**, termasuk dua tes baru yang membuktikan tier tidak cukup ditolak **sebelum provider dipanggil**) |
| `tests/unit/bigscan.js` | `ROOT` + `index.html` → `terminal/index.html` |
| `tests/unit/syntax-check.js` | target default → `terminal/index.html` |
| `tests/unit/secret-scan.js` | `ROOT` → akar site gabungan |
| `tests/unit/firebase-config.js` | `ROOT` + `index.html` → `terminal/index.html` |
| `tests/integration/server.js` | jalur `require` `_lib/entitlements` |
| `tests/rules/lint.js` | menerima berkas Rules sebagai argumen (agar usulan P2 bisa dilint tanpa menimpa baseline); jalur `index.html`; satu asersi diperluas menerima bentuk **lebih ketat** (`role` dilarang ada, bukan hanya harus `member`) |

`terminal-src/firestore.rules`, `firestore.indexes.json`, `firebase.json`,
`package.json`, `.env.example`, seluruh `docs/`, `backup/`, `tools/`, dan
`netlify/functions/**` **tidak diubah**.

---

## 8. Berkas BARU — dokumen

| Berkas | Isi |
|---|---|
| `docs/AUDIT-PHASE2.md` | Audit TAHAP 1 kedua proyek (dikirim terpisah lebih dulu) |
| `docs/RENCANA-INTEGRASI-PHASE2.md` | Rencana + risiko + blocker (dikirim terpisah lebih dulu) |
| `docs/ARSITEKTUR-P2.md` | Diagram arsitektur, aliran sesi, lapisan penegakan, kewenangan kunci |
| `docs/IDENTITY-BRIDGE-P2.md` | Skema identity bridge: endpoint, 14 langkah pemeriksaan, bentuk custom token, pencabutan izin, protokol postMessage |
| `docs/ROLE-MATRIX-P2.md` | Matriks role-feature yang dapat diaudit + 5 hal yang masih perlu Anda kerjakan untuk PRIORITY |
| `docs/ENV-VARS-P2.md` | Setiap env var + lokasi pemasangan + cara membuat service account |
| `docs/DEPLOY-P2-NETLIFY.md` | Panduan deploy, verifikasi berurutan, urutan rilis |
| `docs/ROLLBACK-P2.md` | Empat tingkat rollback, pembatalan Rules, penyelamatan data |
| `docs/MIGRASI-AKUN-P2.md` | Akun Terminal lama, prosedur klaim data, skrip sekali-pakai |
| `docs/TEST-REPORT-P2.md` | Laporan pengujian PASS/FAIL/BLOCKED dengan bukti |
| `docs/BLOCKERS-P2.md` | Blocker & risiko yang masih terbuka |
| `CHANGED-FILES-P2.md` | Dokumen ini |

---

## 9. Yang TIDAK dikerjakan di kandidat ini

| Hal | Alasan |
|---|---|
| Badge & dropdown role **PRIORITY** di UI Community (`ROLE_META`, `ASSIGNABLE`, batas penyorotan `rank >= 3` → `>= 4`) | Menyentuh UI Community dan sebaiknya diuji sebagai satu tahap tersendiri setelah bridge terbukti. Pemetaan backend-nya **sudah aktif dan sudah diuji**, jadi begitu UI menyusul, member PRIORITY langsung mendapat akses yang benar. Rincian: `docs/ROLE-MATRIX-P2.md` §6 |
| TAHAP 5 — General / Private Discussion | Bergantung pada identitas terpadu yang terbukti. Rancangan ada di `docs/RENCANA-INTEGRASI-PHASE2.md` §6 |
| TAHAP 6 — Welcome bot & XM onboarding | Sama. Integrasi API/webhook XM tetap menunggu dokumentasi partner resmi |
| CSP untuk Community | Kondisi yang sudah ada sebelum integrasi ini; perlu diuji per fitur (TURN, gstatic, unpkg, data: URI). Lihat `docs/DEPLOY-P2-NETLIFY.md` §7 |
| Deploy apa pun, termasuk Rules | Dilarang direktif TAHAP 7 & 9 |
