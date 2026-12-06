# CHANGELOG v42 — MSFX GAME CENTER Tahap 3: 4 mini-game yang bisa dimainkan

Basis: v41-AI-DEPLOY-FIX. **Tidak ada deploy ke produksi pada tahap ini** (hanya berkas + tes lokal).
Mode: LATIHAN. Semua hasil game hanya tersimpan di perangkat pemain dan diberi label "bukan skor resmi".

## Yang ditambahkan

Tombol **Main Sekarang** (kartu Featured Games dan tombol "Mulai" di Misi Harian) kini membuka game sungguhan di dalam Game Center yang sama
(bukan halaman demo terpisah, tampilan Tahap 2 tidak diubah):

| Game | Berkas | Ringkas |
|---|---|---|
| Gold Hunter | `game/games/gold-hunter.js` + `gold-logic.js` | Arcade kanvas: geser/tombol ◀ ▶/keyboard; koin, batangan emas, hati, batu & bom; 3 nyawa; 60 detik; 5 level; kombo x1–x3 |
| Trading Quiz | `trading-quiz.js` + `quiz-logic.js` + `quiz-data.js` | 10 soal acak dari bank 40 soal (5 topik), timer 20 dtk/soal, umpan balik + penjelasan, ringkasan jawaban |
| Reaction Rush | `reaction-rush.js` + `rush-logic.js` | Papan 3×3, 30 detik, waktu reaksi dihitung sejak target benar-benar tampil, anti double-tap, ketukan sebelum target aktif ≠ hit |
| Market Challenge | `market-challenge.js` + `market-logic.js` + `market-data.js` | Tebak naik/datar/turun dari grafik candlestick **SIMULASI** (8 skenario fiktif), candle berikutnya dibuka bertahap, riwayat lokal |

Pendukung: `game/games/core.js` (shell UI bersama, pengelola siklus hidup, audio, penyimpanan lokal), `util.js`, `games.css`.

## Berkas yang diubah

- `game/gc.js` (+41/−6 baris): peluncur game (`launch`/`closeGame`), status "Memuat…" pada tombol, `inert` pada latar saat game terbuka,
  Esc/Back kembali satu lapis ke Game Center, `close()`/`reset()` (logout) ikut menghentikan game, label modal opsional (`tag`), teks toast suara.
- `version.json` → v42. `deploy-check.html`: dua kalimat bantu tidak lagi menyebut "v41" secara hardcode.
- Tes yang disesuaikan: `gc-ui.test.py` (Main Sekarang kini membuka game), `deploy-check.test.py`, `deploy-structure.test.py` (versi + daftar berkas game).

## Tidak diubah (dibuktikan dengan diff terhadap v41)

`index.html` (md5 identik), `firestore.rules` (md5 9bc7ab77…), `netlify.toml` (md5 0ca3132a…), seluruh `netlify/functions`, `firebase-messaging-sw.js`,
`game/gc.css`, `game/gc-loader.js`. Tidak ada perubahan Auth, Security Rules, push notification, MSFX Points/saldo/ledger, koleksi Firestore.

## Aturan keamanan & integritas yang dipatuhi

- Kode game tidak memakai Firebase/Firestore/`fetch`/XHR/beacon/WebSocket/Netlify Functions (dites: statis + runtime).
- Hasil lokal di `localStorage` kunci `msfx_gc_local_v1` saja (best, jumlah main, 10 terakhir). Tanpa nama/email/uid/token.
- Layar hasil memuat catatan: "Bukan skor resmi, belum masuk leaderboard, dan tidak mengubah MSFX Points."
- Tidak ada XP produksi, achievement, leaderboard, hadiah, atau klaim skor terverifikasi server (itu Tahap 4).
- Trading Quiz & Market Challenge: materi edukasi; tidak ada klaim profit; Market Challenge memakai data fiktif berlabel **SIMULASI**
  (bukan harga live, bukan data historis nyata), tanpa transaksi/deposit/broker.

## Temuan penting saat pengujian (sudah diperbaiki)

1. **Bentrok class CSS dengan aplikasi**: `index.html` punya class global `.pick` (popup reaksi emoji, dihapus otomatis saat klik di luar),
   `.mc`, `.ok`, `.err`. Versi awal game memakai nama yang sama sehingga tombol pilihan Market Challenge **hilang setelah dipilih**.
   Semua class game kini unik (`is-pick`, `mc-root`, `is-ok`, `is-err`, …) dan tes memeriksa kelakuan nyatanya.
2. Pengacakan soal kuis diuji seragam (25% tiap posisi A–D dengan `Math.random`); kunci jawaban selalu mengikuti teks jawaban benar.
3. `core.js`: timeout cadangan 3 dtk pemuat CSS kini dibatalkan saat CSS siap (tidak ada timer yatim).
4. Label di kanvas Market Challenge ("Apa yang terjadi?") tidak lagi menimpa label harga; judul header tidak terpotong di layar 390 px.

## Batasan yang diketahui (jujur)

- Belum diuji di iPhone Safari / APK WebView sungguhan. Yang diuji: Chromium (Playwright) emulasi mobile 390×844 dengan input sentuh (CDP touch) + desktop 1254×1000.
- Tombol Back perangkat dari dalam game kembali ke Game Center (satu lapis); Back kedua menutup Game Center.
- Efek suara memakai WebAudio sederhana (bunyi sintetis), mengikuti tombol suara Game Center; di iOS suara baru aktif setelah ada sentuhan pertama.
- Skor Gold Hunter belum diseimbangkan dengan pemain nyata; bot dengan informasi sempurna menang ±100%, pemain diam kalah ±80%.
- Tidak ada konfigurasi build/lint di proyek (tanpa package.json). Pemeriksaan sintaks memakai `node --check` per berkas + seluruh tes.
- Data riwayat lokal hilang bila pemain menghapus data situs; ini sengaja (bukan catatan resmi).
