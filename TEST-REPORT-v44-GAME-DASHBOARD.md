# TEST REPORT v44 — MSFX GAME CENTER Tahap 5 (dasbor resmi, misi, achievement, klaim)

Semua angka berasal dari eksekusi nyata pada pohon proyek v44 final di lingkungan pengembangan (Node 22, Chromium via Playwright). Yang **tidak** dijalankan ditulis apa adanya sebagai **BELUM DIUJI** (bagian 6) — bagian itu sama pentingnya dengan yang lulus.
Tidak ada hasil yang dikarang; tidak ada deploy; Rules produksi tidak diubah; mode Resmi tidak diaktifkan global.

> **Pembaruan v44.1 (kode diagnostik):** seluruh regresi dijalankan ulang pada pohon v44.1 — 21 rangkaian, semua `exit=0`, 0 gagal (angka di tabel bagian 2 sudah angka v44.1). Tes baru: backend (`stage` = `get_429` saat kuota habis, `lookup_503` saat identitas down, `other` tanpa membocorkan pesan mentah) dan dasbor (kode tampil di tiap panel yang gagal; `module_missing` dari 502 "Cannot find module"; isi mentah galat tidak tampil; `stage` berisi HTML diabaikan; hilang setelah "Coba lagi" berhasil). **Yang sama sekali belum diuji:** kode-kode itu terhadap Firestore/Netlify sungguhan (kuota habis betulan, kunci service account salah, berkas hilang di deploy nyata) — pemetaan kode→penyebab di CHANGELOG bagian 0 berasal dari pembacaan kode dan tiruan, bukan dari kejadian produksi.

## 1. Apa yang diuji dan dengan apa

| Lapisan | Pengganti yang dipakai | Artinya |
|---|---|---|
| Backend `netlify/functions/game.js` | **Kode asli**, dipanggil lewat `handler` | Logika klaim, penghitung misi, idempotensi, auth, batas laju benar-benar dijalankan |
| Firestore | **Tiruan in-memory** (`tests/helpers/gc-env.js`): transaksi + deteksi konflik, `exists:false`, `updateMask`, `increment`, penghitung baca/tulis | Bukan Firestore sungguhan; bukan Security Rules |
| Identitas | `accounts:lookup` tiruan + token JWT bertanda tangan acak | Token Google asli tidak diuji |
| Browser | Chromium sungguhan; **dasbor & game asli** → `fetch` → server uji → handler **asli** | Seluruh jalur klien↔server, tanpa Netlify |
| Data member lain / riwayat | `/__play` memainkan game lewat handler asli dengan jam virtual (bukan data karangan di klien) | Hasil tersimpan = hasil terverifikasi sungguhan |

## 2. Hasil (lulus / gagal) — regresi penuh pada pohon final

| Suite | Hasil | Cakupan |
|---|---|---|
| **`tests/gc-dashboard.test.py`** (BARU) | **187 / 0** | Dasbor E2E di browser: lihat bagian 3 |
| **`tests/game-quests.test.js`** (BARU) | **45 / 0** | Backend misi/achievement/klaim: lihat bagian 4 |
| `tests/game-backend.test.js` | 76 / 0 | Regresi backend v43 (auth, idempotensi, XP, papan, void, laju, …) |
| `tests/game-verify.test.js` | 58 / 0 | Validator 4 game |
| `tests/games-logic.test.js` | 87 / 0 | Logika murni 4 game + kebijakan sumber |
| `tests/gc-rules.test.js` | 15 / 0 (STATIS) | Rules usulan: blok `gc*` **identik dengan v43** (md5 `ff3309e0…`), aturan lama md5 `9bc7ab77…` |
| `tests/game-official-ui.test.py` | 97 / 0 | Mode Resmi di 4 game (browser, handler asli) — termasuk Gold & Rush waktu nyata |
| `tests/games-ui.test.py` | 274 / 0 | Regresi 4 game (desktop + mobile, siklus hidup, tanpa kebocoran timer/listener) |
| `tests/gc-ui.test.py` | 32 / 0 | `index.html` ASLI + Firebase tiruan: kartu beranda, navigasi, Back, logout-reset, **tanpa DEMO**, backend tak valid → status gagal, tepat 3 panggilan saat dibuka, 0 tulis Firestore |
| `tests/deploy-structure.test.py` | 74 / 0 | Struktur deploy, versi v44.1, closure `game.js` memuat `gc-quests.js`, Rules lama utuh, tanpa rahasia |
| `tests/deploy-check.test.py` | 19 / 0 | Halaman pemeriksa deploy |
| `tests/functions-load.test.js` | 15 / 0 | Cold start semua fungsi |
| Fitur lain | points 33 · recruit 79 · news 49 · news-endpoint 30 · ai 11 · lots 21 · recruit-ui 45 · aip-room 40 | **0 gagal** — tidak ada fitur lama yang rusak |
| `tools/sync-gc-shared.js --check` | sinkron | Logika klien = logika server |

## 3. Rincian `tests/gc-dashboard.test.py` (175 pemeriksaan; semua perilaku diverifikasi terhadap state server, bukan hanya tampilan)

- **Member baru** (desktop 1254 px): sebelum server menjawab semua panel "Memuat…" (XP "—"); setelah itu Lv. 1 / 0 XP, 4 misi 0/target, 6 achievement 0/6, leaderboard & riwayat kosong, tepat **1× progress + 1× results + 1× board**, tidak ada tulis ke server, **tidak ada DEMO / nama / angka contoh**. Tombol "Mulai" pada misi membuka game; Esc kembali.
- **Data tersimpan**: XP, level, rekor per game, tombol Klaim, riwayat, dan leaderboard di layar **sama persis dengan state server** (dokumen `gcProgress`, `gcResults`, `gcBoards`). Baris sendiri ditandai "Kamu" dari flag server.
- **Data member lain tidak bocor**: UID member lain tidak ada di respons maupun DOM; baris papan hanya `rank/name/score/level/me`; respons riwayat hanya milik sendiri dengan kunci terbatas; dompet MSFX Points tidak berubah; membuka dasbor tidak mengubah XP siapa pun.
- **Klaim**: 1 klik → 1 permintaan berisi **hanya `{action,kind,id}`**; XP server +hadiah; 1 baris ledger ber-ID tetap (`M<hari>_<uid>_<misi>`); "Diklaim ✓"; leaderboard ikut diperbarui; **dompet MSFX Points tidak berubah**. Klik tiga kali beruntun → 1 permintaan; 8 klik DOM beruntun → 1 permintaan; klaim ulang langsung ke server → `dup:true`; misi/achievement belum selesai → 409; id tak dikenal → 400; **UID palsu → 403**; **6 klaim paralel dari klien nakal → tepat 1 yang memberi XP**; buka ulang dasbor → status klaim bertahan.
- **Respons hilang**: (A) klaim diproses server tetapi respons diputus di jaringan → "koneksi terputus" lalu dasbor memuat ulang dan menampilkan "Diklaim ✓", XP sekali, kirim ulang → `dup`; (A2) server memutus koneksi (Chromium mengulang POST sendiri) → hasil akhir sama; (B) respons hilang **dan** pemuatan ulang gagal → panel menampilkan "gagal dimuat" (bukan data lama), Coba lagi memulihkan; (C) 502 saat klaim → tombol aktif lagi, tidak ada XP, klik ulang berhasil.
- **Dua tab**: klaim dari tab basi → "sudah pernah diklaim", XP sekali, tab ikut menampilkan data server.
- **Void admin**: hasil dibatalkan setelah layar memuat → klaim dari layar basi ditolak (409), tanpa XP/ledger; dasbor memuat ulang: misi kembali "Mulai", First Play terkunci, riwayat "Dibatalkan / XP dicabut".
- **Efek game (UI sungguhan)**: Market & Kuis terverifikasi → XP di layar game = XP dasbor = XP server; misi/achievement/riwayat/leaderboard diperbarui otomatis; **Kuis dimanipulasi (tidak lolos verifikasi) → 0 XP, penghitung misi/achievement tidak bergerak, tidak masuk leaderboard/riwayat, dasbor tidak dimuat ulang**. **Gold (nyata, ±25 dtk) & Rush (nyata, ±34 dtk) terverifikasi** → XP/rekor/riwayat/misi sesuai server; **Gold dimanipulasi (skor +5000) → ditolak, tidak ada efek apa pun di dasbor**.
- **Kegagalan**: backend 404 → 4 panel "belum tersedia", tanpa data palsu, pulih setelah Coba lagi; progress 500 → misi/achievement/profil gagal, leaderboard & riwayat tetap (panel independen); board terputus → hanya leaderboard gagal; **belum login (tanpa token) → 0 permintaan ke server**; **token kedaluwarsa → disegarkan, dasbor tetap termuat**; token mati → galat sopan, ≤ 6 panggilan (tidak ada loop); token mati saat klaim → ditolak tanpa XP lalu pulih; 429 → pesan ramah; 403 → pesan baku tanpa Coba lagi dan tanpa kebocoran detail server.
- **Pergantian akun**: logout menghapus overlay; akun B tidak melihat data akun A, dan **balasan lambat milik A yang tiba setelah ganti akun tidak menimpa tampilan B**.
- **Leaderboard**: "Lihat semua (n)" / "Ringkas", urutan menurun dari server, tab periode = 1 permintaan, cache klien 15 dtk (0 permintaan saat bolak-balik), papan Gold/Rush sesuai isi server, navigasi panah keyboard + fokus.
- **Mobile 390 px**: tanpa overflow horizontal (halaman maupun area gulir), semua panel/baris/tombol di dalam layar, tombol Klaim ≥ 32 px (achievement 36 px), ketuk (`tap`) Klaim → 1 permintaan, menu burger tetap berfungsi, keadaan galat muat. Tangkapan layar desktop (viewport 1254×2100) dan mobile (390×2600) **diperiksa dengan mata**: `tests/gc/shots/dash-*.png`.
- Semua skenario: **0 `pageerror`, 0 `console.error`** (kecuali pesan jaringan bawaan browser untuk 4xx/5xx yang memang disuntikkan).
- Catatan: tes ini mengandaikan tidak dijalankan tepat saat pergantian hari WIB (00:00).

## 4. Rincian `tests/game-quests.test.js` (45) + uji mutasi backend

Jam virtual (WIB), mock Firestore. Mencakup: kemajuan misi/achievement hanya dari hasil **terverifikasi** (tidak terverifikasi = tidak bergerak); klaim ganda berurutan / paralel / setelah respons hilang → satu hadiah; klaim syarat belum terpenuhi / id palsu / kind palsu / UID palsu; reset misi 00:00 WIB (misi kemarin tidak bisa diklaim hari ini; ID ledger per hari); `bx` di luar batas 300 XP/hari; papan XP = `xp + bx`; `adminVoid` memutar balik kemajuan belum diklaim & rekor; field dokumen lama dipertahankan; akun lama (v43) dikenali untuk First Play/All-Rounder; XP Game Center terpisah dari `pointWallets`; tidak ada koleksi baru.
**Mutasi backend (34 mutan)**: semua terbunuh kecuali satu (pemeriksaan regex id di `claim` yang redundan dengan `stateOf`; tidak berpengaruh perilaku). Survivor awal (penjaga ledger vs flag, create-only, bonus saat void, `stateOf` kind) ditutup dengan tes tambahan, lalu dibuktikan terbunuh.

## 5. Uji mutasi UI dasbor (15 mutan pada salinan pohon; tes grup relevan harus gagal)

Semua **15 terbunuh**: tanpa kunci "sedang mengklaim" (3 permintaan klaim), tanpa `forgetProbe` setelah klaim (XP basi), gagal-jadi-OK-nol, tanpa muat-ulang setelah verifikasi, hasil tak terverifikasi ikut memicu muat-ulang, tanpa penjaga generasi (balasan lambat menimpa akun lain), pesan 409 server dibuang, klaim ditolak tanpa muat ulang riwayat, profil gagal tampil "0", leaderboard gagal tampil "kosong", klien mengirim `xp`, papan tanpa cache, "Lihat semua" mati, klaim achievement dengan kind salah, token kosong tetap memanggil server.
Rinci: 11 terbunuh oleh asersi yang gagal, 4 oleh timeout menunggu perubahan layar yang tidak terjadi (tetap tergolong gagal; bukan survivor).

## 6. BELUM DIUJI (jangan dianggap lulus)

1. **Security Rules di Firebase Emulator** — emulator tidak dapat diunduh di lingkungan ini. Rules usulan v44 **identik dengan v43** (hanya header); hanya tes statis (15). `tests/gc-rules.emulator.test.js` **belum pernah dijalankan**.
2. **Firestore sungguhan**: transaksi nyata, kuota Spark, latensi, TTL, perilaku `exists:false` pada klaim paralel antar instance serverless. Yang diuji = tiruan dengan deteksi konflik.
3. **Netlify sungguhan**: bundling `game.js` + `gc-quests.js`, redirect `/netlify/*` → 404 (pelindung kunci jawaban Kuis), batas 10 dtk, header IP. `deploy-check.html` menguji ini setelah deploy.
4. **Token Firebase asli** dan `accounts:lookup` Google; **login/logout nyata** di `index.html` produksi (yang diuji: harness + `index.html` dengan Firebase tiruan).
5. **iPhone Safari, Android WebView / APK, sentuhan nyata**: hanya Chromium desktop + emulasi layar 390 px (`tap`). Gold/Rush mode Resmi di perangkat sentuh nyata **belum diuji**.
6. **Beban / konkurensi tinggi** lintas instance serverless nyata, banyak member bersamaan, papan > 50 pemain, jaringan seluler lambat/terputus nyata (gangguan diuji lewat suntikan 502/504/drop/hang).
7. **Pergantian hari 00:00 WIB di browser** (reset misi hanya diuji di backend dengan jam virtual).
8. **Pembaca layar / aksesibilitas penuh** — hanya navigasi panah, fokus, dan atribut ARIA yang diperiksa; tidak diuji dengan VoiceOver/TalkBack.
9. **UI admin `adminVoid`** — tidak ada UI admin; hanya diuji lewat API.
10. **Data produksi nyata**: dasbor belum pernah dilihat dengan data member sungguhan.

## 7. Temuan selama pengerjaan (sudah ditangani) dan yang perlu kamu ketahui

- Klaim ditolak (409) menampilkan "Permintaan ditolak server." karena pesan server dibuang → diperbaiki (`api.js`).
- Setelah klaim ditolak karena layar basi, **Riwayat** tetap "Terverifikasi" → kini dimuat ulang.
- Deklarasi variabel dasbor sempat hilang saat penggantian blok (dasbor tak tampil) → dipulihkan; semua berkas klien dicek ESLint `no-undef`.
- Tombol Klaim achievement 28 px di 390 px → 36 px.
- Chromium **mengulang POST sendiri** bila koneksi terputus setelah server memproses; server menjawab `dup` sehingga aman (skenario A2) — tetapi pesan di layar saat itu "sudah pernah diklaim" walau klaim baru saja terjadi.
- **Rollback ke backend v43 tidak lossless** (diuji): v43 menulis ulang `gcProgress` tanpa field v44. Pakai `GC_OFFICIAL=0` sebagai cara mundur utama (lihat DEPLOY-v44).
- Rules usulan: **tidak ada aturan yang berubah** antara v43 dan v44.

## 8. Status fitur — terhubung vs belum

| Fitur | Status |
|---|---|
| XP, level, progres, rekor | **Terhubung ke backend & diuji** (E2E, terhadap state server) |
| Leaderboard (4 papan × 3 periode) | **Terhubung & diuji** (data hanya hasil terverifikasi; tanpa UID) |
| Riwayat game | **Terhubung & diuji** (20 hasil resmi terakhir) |
| Misi harian + klaim | **Terhubung & diuji** (server memvalidasi, atomik + idempoten) |
| Achievement + klaim | **Terhubung & diuji** |
| Dasbor diperbarui setelah 4 game terverifikasi | **Diuji** untuk Market, Kuis, Gold, Rush (nyata). Hasil gagal verifikasi diuji untuk Kuis dan Gold |
| Keadaan gagal / belum login / token kedaluwarsa | **Diuji** |
| Mode Latihan lokal (rekor `msfx_gc_local_v1`) | Tetap ada, berlabel **LOKAL**; bukan data dummy dan tidak masuk XP/leaderboard |
| Menu "Pengaturan" Game Center | Masih modal "Coming Soon" (memang belum ada fiturnya) |
| Produksi (Netlify/Firestore/Firebase asli, iPhone/WebView) | **BELUM DIUJI** (bagian 6) |
