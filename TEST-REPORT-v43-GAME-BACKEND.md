# TEST REPORT v43 — MSFX GAME CENTER Tahap 4 (backend tepercaya)

Semua angka di bawah berasal dari eksekusi nyata pada pohon proyek v43 final di lingkungan pengembangan (Node 22, Chromium via Playwright). Yang **tidak** dijalankan ditulis apa adanya sebagai **BELUM DIUJI** — bagian itu sama pentingnya dengan bagian yang lulus.

## 1. Apa yang diuji dan dengan apa

| Lapisan | Pengganti yang dipakai | Artinya |
|---|---|---|
| Backend `netlify/functions/game.js` | **Kode asli**, dipanggil langsung lewat `handler` | Logika, validasi, batas laju, idempotensi benar-benar dijalankan |
| Firestore | **Tiruan in-memory** (`tests/helpers/gc-env.js`): transaksi + deteksi konflik, `exists`, `updateMask`, `increment`, larangan array bersarang, batas 1 MiB, penghitung baca/tulis | Bukan Firestore sungguhan; bukan Security Rules |
| Identitas | `accounts:lookup` tiruan | Token asli Google tidak diuji |
| Browser | Chromium sungguhan; game & UI **asli** → `fetch` → server uji → handler **asli** | Seluruh jalur klien↔server, tanpa Netlify |

## 2. Hasil (jumlah lulus / gagal)

| Suite | Hasil | Cakupan |
|---|---|---|
| `tests/game-verify.test.js` | **58 / 0** | Validator 4 game: replay Gold, log Rush, kunci Kuis, skenario Market; kasus curang (skor naik, log rusak, urutan mustahil, waktu tak masuk akal, bank berubah, dsb.); invarian: **bank soal resmi tidak berbagi teks soal dengan bank latihan publik** (mutan "soal latihan disalin ke bank resmi" terbunuh) |
| `tests/game-backend.test.js` | **75 / 0** | Auth (kedaluwarsa/anonim/akun nonaktif/UID palsu), semua endpoint, idempotensi & balapan, XP & batas harian, papan, `adminVoid`, rate limit (jam/game/hari/antar-instance/IP/burst), payload, kegagalan Firestore, kebocoran data, biaya baca/tulis |
| `tests/gc-rules.test.js` | **14 / 0** (STATIS) | Struktur Rules usulan: tak ada izin tulis klien ke `gc*`, baca hanya admin, isi lama tak berubah |
| `tests/games-logic.test.js` | **87 / 0** | Logika murni 4 game (+ refleks minimum Rush) & kebijakan sumber: jaringan hanya di `api.js` ke `/.netlify/functions/game` |
| `tests/game-official-ui.test.py` | **97 / 0** | Browser, mode Resmi E2E terhadap handler asli (rincian di bagian 3) |
| `tests/games-ui.test.py` | **274 / 0** | Regresi Tahap 3 (desktop+mobile, siklus hidup, tanpa kebocoran timer/listener) pada kode baru |
| `tests/gc-ui.test.py` | **24 / 0** | Dasbor Game Center |
| `tests/deploy-structure.test.py` | **73 / 0** | Struktur deploy; `firestore.rules` tanpa header+blok v43 = **md5 identik rules lama**; `netlify.toml` sebelum blok v43 = md5 lama |
| `tests/deploy-check.test.py` | **19 / 0** | Halaman pemeriksa deploy: probe game, konfigurasi, Pelindung kode server (5 skenario) |
| `tests/functions-load.test.js` | **15 / 0** | Cold start `game.js` tanpa env/jaringan → 405 / 503 `not_configured` aman |
| Regresi fitur lain | points **33**, recruit **79**, news **49**, news-endpoint **30**, ai **11**, lots **21**, recruit-ui **45**, aip-room **40** — semuanya **0 gagal** | Tidak ada fitur lama yang rusak |
| `tools/sync-gc-shared.js --check` | sinkron | Logika klien = logika server (tak ada drift) |

## 3. Rincian tes browser mode Resmi (97 pemeriksaan)

Setiap skenario memakai pengguna tersendiri; state server dibaca langsung untuk membuktikan (bukan hanya tampilan):

- **Jalur normal (Market, Kuis, Gold, Rush)**: urutan status **LOKAL → Menunggu verifikasi → Terverifikasi**; **tidak ada XP tampil sebelum server menjawab**; XP di layar = XP di server = rumus dari hasil server; skor besar = skor hitungan server; tepat 1 sesi/1 hasil/1 baris ledger; MSFX Points tidak disentuh.
- **Kunci jawaban Kuis**: respons sesi hanya berisi `id, cat, catName, q, opts`; setelah menjawab tidak ada benar/salah; pembahasan 10 soal baru muncul setelah server menilai.
- **Gold**: server memutar ulang log nyata dari Chromium → terverifikasi (skor layar = skor putar-ulang). **Skor klaim dinaikkan +5000 → ditolak** (`claim_mismatch`), 0 hasil, 0 XP.
- **Kuis dimanipulasi** (klaim waktu mustahil) → "Tidak dapat diverifikasi", 0 hasil, 0 XP, sesi tercatat `unverified`, sesi lama hangus.
- **Rush**: terverifikasi dengan kepercayaan **Rendah** ditampilkan jujur.
- **Jaringan buruk**: 502 sekali → percobaan otomatis ke-2 berhasil; 3× gagal → "Belum terkirim" + **Kirim ulang** (8 klik cepat → tepat 1 permintaan tambahan); **respons hilang setelah server memproses → kirim ulang → hasil duplikat, XP hanya sekali**; sesi macet → batas waktu klien ±10 dtk; 429 / 403 / 410 → pesan jelas, tombol ulang hanya bila masuk akal.
- **Token**: kedaluwarsa → disegarkan otomatis (probe, sesi, submit) lalu berhasil; token tak bisa diperbarui → Resmi "Tidak tersedia", Latihan jalan.
- **Backend mati** (404 / 503 disabled): Resmi nonaktif dengan pesan jelas, Latihan tetap bisa, hanya probe yang dikirim — **tidak pernah berpura-pura tersimpan**.
- **Menutup game saat menunggu server**: tanpa galat; server tetap memproses sekali; membuka lagi → layar bersih.
- **Mobile 390 px**: layar awal & kartu hasil resmi (Kuis dan Market) tanpa overflow horizontal. Tangkapan layar ada di `tests/gc/shots/official-*.png` dan sudah diperiksa mata.
- Semua skenario: 0 `pageerror`, 0 `console.error` (kecuali pesan jaringan bawaan browser untuk 4xx/5xx yang memang disuntikkan).

## 4. Uji sensitivitas tes (mutasi)

- **Tampilan**: 11 mutan pada `official.js`/`api.js`/`core.js`/`trading-quiz.js` (XP tampil saat menunggu, tanpa retry otomatis, galat tampil sebagai resmi, tanpa refresh token, timeout 60 dtk, probe diabaikan, tidak-terverifikasi tampil sebagai resmi, catatan duplikat hilang, 403 boleh coba lagi, 410 boleh kirim ulang, umpan balik benar/salah muncul di Kuis) → **11/11 terbunuh**.
- **Batas harian sesi**: pemeriksaan dihapus → 2 tes baru gagal (terbunuh), lalu dipulihkan.
- **Bank soal**: soal latihan (publik) disalin ke bank resmi → tes invarian gagal (terbunuh), lalu dipulihkan.
- **Backend** (segmen sebelumnya, 8+ mutan pada idempotensi void, cache peran admin, invalidasi cache progres, ID ledger, transaksi tanpa baca-dulu, papan "best", level, hasil unverified masuk papan): survivor awal ditutup dengan tes tambahan; **2 mutan tersisa bertahan karena merupakan pertahanan berlapis (redundan)**. Jumlah total mutan backend tidak dicatat di laporan ini.

## 5. Biaya operasi terukur (Firestore tiruan)

Sesi baru 1 tulis (+1 baca profil, cache 120 dtk) · submit terverifikasi 4 baca / 6 tulis · tidak terverifikasi 1 baca / 1 tulis · submit duplikat dari instance lain 2 baca / 0 tulis · papan 1 baca (cache 20 dtk) · progres 1 baca (cache 10 dtk). Batas keras per member: 30 sesi/jam, 12/jam/game, **60/hari** → ≤ ±420 tulis/hari/akun.

## 6. BELUM DIUJI (jangan dianggap lulus)

1. **Security Rules di Firebase Emulator** — emulator & paket npm tidak dapat diunduh di lingkungan ini. Yang ada hanya tes statis (14). `tests/gc-rules.emulator.test.js` sudah ditulis tetapi **belum pernah dijalankan**.
2. **Firestore sungguhan** (kuota, latensi, perilaku transaksi nyata, TTL) — hanya tiruan.
3. **Netlify sungguhan**: bundling `game.js` + `netlify/lib`, redirect `/netlify/*` → 404 (pelindung kunci jawaban), batas 10 dtk fungsi, header IP `x-nf-client-connection-ip`. `deploy-check.html` yang menguji ini di produksi.
4. **Token Firebase asli** dan `accounts:lookup` Google — hanya tiruan.
5. **iPhone / Safari / WebView / Android nyata** — hanya Chromium desktop dan emulasi layar mobile 390 px; tidak ada uji sentuhan nyata untuk Gold/Rush mode Resmi di mobile (mobile Resmi hanya diuji untuk Kuis dan Market).
6. **Beban / konkurensi tinggi** lintas instance serverless nyata (balapan diuji dengan instance tiruan + deteksi konflik tiruan).
7. **Admin `adminVoid` dari UI** — tidak ada UI admin pada Tahap 4; hanya diuji lewat API.
8. **Panel dasbor XP/peringkat** masih DEMO (di luar lingkup); belum tersambung ke endpoint `progress`/`board`.

## 7. Temuan selama pengujian (sudah ditangani)

- `bumpSession` sudah menghitung sesi harian tetapi tidak pernah diperiksa → ditambah batas **60 sesi/hari** (+2 tes, terbukti oleh mutasi).
- Kartu "Belum terkirim" masih berlabel skor "menunggu server" → label kini berubah ("Skor (belum terkirim)" / "Skor tidak resmi").
- Kunci jawaban Kuis tersaji statis bila `netlify/` tidak diblokir → redirect 404 + pemeriksaan di `deploy-check.html` (lihat DEPLOY, bagian 3).
