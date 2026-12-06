# Laporan Tahap 3 — 4 mini-game MSFX Game Center (v42)

Tanggal uji: 15 Okt 2026. Lingkungan: Node v22.22.0, Python 3.13, Playwright + Chromium (headless, emulasi mobile 390×844 dengan input sentuh via CDP dan desktop 1254×1000).
**Tidak ada deploy ke produksi.** Semua pengujian lokal dengan Firebase TIRUAN (tanpa jaringan, tanpa Firebase sungguhan).

## 1. Berkas dibuat / diubah

**Baru** (`game/games/`): `core.js`, `util.js`, `games.css`, `gold-logic.js`, `gold-hunter.js`, `quiz-data.js`, `quiz-logic.js`, `trading-quiz.js`,
`rush-logic.js`, `reaction-rush.js`, `market-logic.js`, `market-data.js`, `market-challenge.js`.
**Tes baru**: `tests/games-logic.test.js` (Node, 85 pengecekan), `tests/games-ui.test.py` (browser, 274 pengecekan), lembar screenshot `tests/games/GAMEPLAY-*.png`.
**Diubah**: `game/gc.js` (+41/−6 baris: peluncur game), `version.json` (v42), `deploy-check.html` (2 kalimat tidak lagi hardcode "v41"),
`tests/gc-ui.test.py`, `tests/deploy-check.test.py`, `tests/deploy-structure.test.py` (menyesuaikan perilaku/versi baru). **Dokumen**: file ini + `CHANGELOG-v42-GAME-MINIGAMES.md`.
**Tidak berubah (diff terhadap v41)**: `index.html`, `firestore.rules`, `netlify.toml`, `netlify/functions/*`, `firebase-messaging-sw.js`, `game/gc.css`, `game/gc-loader.js`.

## 2. Cara bermain tiap game

**Gold Hunter** — Geser jari/mouse di area game, atau tombol ◀ ▶ di layar, atau panah/A-D. Koin = +10, batangan emas = +50, hati = +1 nyawa (nyawa penuh = +25 poin).
Batu dan bom mengurangi 1 nyawa (kebal 1,4 dtk setelah kena). Koleksi beruntun: 10 = x2, 20 = x3; kena rintangan mereset kombo. 3 nyawa; bertahan 60 detik = MENANG,
nyawa habis = GAME OVER. Level naik tiap 12 dtk (maks 5): benda jatuh lebih cepat, jeda spawn lebih pendek, rintangan lebih sering. Bintang 1–3 hanya bila menang (skor 350/650/1000).
Alur: layar cara main → hitung mundur 3-2-1-GO → main → jeda (tombol ⏸, P, Esc, atau otomatis saat tab/aplikasi ke background) → hasil → Main Lagi / Kembali ke Game Center.

**Trading Quiz** — 10 soal pilihan ganda diacak dari bank 40 soal (8 per topik: candlestick, support & resistance, tren & struktur pasar, risk management, dasar forex & XAUUSD).
Urutan soal dan urutan pilihan diacak tanpa mengubah kunci jawaban (kunci dilacak lewat identitas teks jawaban). 20 detik per soal; benar = 100 + bonus kecepatan (maks +50), salah/waktu habis = 0.
Setelah menjawab: jawaban benar disorot, penjelasan singkat tampil. Hasil akhir: skor, benar/salah/waktu habis, akurasi, rata-rata waktu, tingkat pemahaman (latihan), ringkasan 10 jawaban, Ulangi Kuis.
Materi edukasi umum, tanpa saran investasi dan tanpa klaim profit.

**Reaction Rush** — Papan 3×3, 30 detik. Satu target emas muncul di sel acak setelah jeda acak terkontrol (350–900 ms; tidak pernah di sel yang sama dua kali beruntun; tidak ada target baru di 300 ms terakhir).
Waktu reaksi dihitung sejak target benar-benar tergambar di layar. Hit = 100–200 poin menurut kecepatan. Ketukan pada sel salah atau SEBELUM target aktif = kesalahan (−30, skor tidak <0), bukan hit.
Ketukan <120 ms setelah ketukan sebelumnya diabaikan (anti double-tap). Target yang dibiarkan hilang = meleset; jendela target makin pendek seiring hit (1,4 dtk → 0,65 dtk).
Tab/aplikasi ke background → otomatis jeda; target yang sedang tampil dibatalkan tanpa dihitung meleset; sisa waktu dibekukan.

**Market Challenge** — 8 skenario grafik candlestick **SIMULASI** (harga fiktif "unit SIM", dibangkitkan deterministik dari spesifikasi + seed; BUKAN harga live dan BUKAN data historis nyata, dan tidak pernah disebut live).
Pemain melihat 40 candle dan menebak 10 candle berikutnya: Naik (> +0,3%), Datar (±0,3%), atau Turun (< −0,3%) dalam 20 detik. Jawaban benar **dihitung dari data candle**, bukan dari label tulisan tangan (tes memastikan penjelasan tiap skenario cocok dengan data).
Setelah memilih/waktu habis: candle masa depan dibuka satu per satu, lalu hasil + penjelasan. Skor = 100 + bonus kecepatan bila benar. Ada riwayat percobaan lokal, Main Ulang Skenario, Pilih Skenario Lain, Skenario Acak.
Tidak ada transaksi/broker/deposit dan tidak ada janji keuntungan.

## 3. Hasil build / lint / tes (benar-benar dijalankan)

- **Build / lint**: proyek ini tidak punya konfigurasi build/lint (tidak ada `package.json`; registry npm tidak terjangkau dari lingkungan ini). Yang dijalankan: `node --check` pada semua 14 berkas `game/*.js` dan `game/games/*.js` (salin `.mjs`) → semua OK, dan seluruh tes di bawah.
- `tests/games-logic.test.js` **85 lulus, 0 gagal** (aturan skor, tabrakan, nyawa, kebal, level/kesulitan monoton, kemenangan/kekalahan, kunci jawaban kuis setelah 2.400 pengacakan, keseragaman posisi A–D, ronde seimbang, tap sebelum target aktif, debounce, kedaluwarsa, jeda/lanjut, konsistensi jawaban Market dengan data, kebijakan sumber: tanpa Firebase/fetch).
- `tests/games-ui.test.py` **274 lulus, 0 gagal** (mobile sentuh + desktop; rincian per game di bawah).
- Regresi proyek: ai 11/11, functions-load 13, lots 21, news-endpoint 30, news 49, points 33, recruit 79, aip-room 40, deploy-check 14, deploy-structure 59, gc-ui 24, recruit-ui 45 — **semua lulus**.

### 10 poin wajib per game → bukti tes (mobile dan desktop)

| # | Poin | Cara diuji |
|---|---|---|
| 1 | Terbuka dari kartu | Klik/tap "Main Sekarang"; status "Memuat…" (tombol nonaktif) langsung tampil lalu dibersihkan; game terbuka; latar `inert`; header + chip LOKAL |
| 2 | Countdown + gameplay | Hitung mundur 3→GO; phase count → play; gerak dengan keyboard, tombol sentuh, geser jari/mouse (Gold); soal/timer (Quiz); target (Rush); grafik + 3 pilihan (Market) |
| 3 | Aturan skor | Koin/emas/batu/kebal (Gold, state disuntik lalu HUD & efek nyata); benar/salah + penjelasan + bonus (Quiz); hit/early/wrong/meleset/double-tap (Rush); benar/salah/riwayat (Market) |
| 4 | Menang/kalah/game over | GAME OVER, MENANG, hasil Quiz 10 soal + ringkasan, selesai 30 dtk Rush (bot sentuh 30 dtk nyata di mobile), waktu habis Quiz & Market (20 dtk nyata di desktop) |
| 5 | Pause/resume | Tombol jeda, Esc, tab ke background (visibilitychange) → timer/loop beku, tidak ada rAF aktif, sisa waktu identik setelah lanjut |
| 6 | Restart reset | Main Lagi / Ulangi Kuis / Main Ulang Skenario mereset skor, nyawa, waktu, indeks, kombo, level |
| 7 | Tidak ada timer/animasi ganda | Pelacak stack di `game/games/`: setelah 4× restart (termasuk saat hitung mundur) tetap 1 loop rAF (Gold), 1 interval (Quiz/Market), ≤1 loop + 1 penanda (Rush) |
| 8 | Tutup & kembali | Tombol "Game Center": game dihapus, GC tetap terbuka, `inert` dicabut, fokus kembali ke tombol; 0 timer/interval/rAF/listener/AudioContext tersisa; Back perangkat (mobile) kembali ke GC; logout saat main membersihkan semuanya |
| 9 | Sentuh di viewport mobile | Tap nyata (`touchscreen.tap`) dan sentuhan CDP: tombol ◀ ▶ tahan/lepas, geser di kanvas tanpa menggulir halaman, ketuk sel, pilihan kuis, rotasi landscape/portrait tanpa overflow horizontal |
| 10 | Tidak ada error baru | 0 `pageerror` dan 0 `console.error` baru selama seluruh sesi |

Pengecekan lintas-game: 4 game × 3 siklus buka → main → tutup (termasuk saat hitung mundur/di tengah ronde) → tidak ada game/timer/animasi/listener/audio tersisa; stylesheet game dimuat sekali.
Modul dimuat lazy (`core.js`, `games.css`, per-game) hanya saat dipakai.

### Bukti "tidak menyentuh backend"
- Penulisan Firestore dari kode game = **0** (setiap `updateDoc` tiruan dicatat beserta stack; semua 7 penulisan yang terlihat berasal dari `ensureProfile` di `index.html`, yaitu perilaku aplikasi saat login, bukan game).
- Pemanggilan `fetch`/XHR/beacon/WebSocket dari kode game = **0** (dicegat berdasarkan stack). Permintaan `/.netlify/functions/news` yang terlihat milik aplikasi.
- Penyimpanan lokal Game Center hanya `msfx_gc_local_v1` (+ `gc_snd` milik Game Center); isi tanpa email/uid/token/nama.

### Screenshot
`tests/games/GAMEPLAY-mobile-390x844.png` dan `tests/games/GAMEPLAY-desktop-1254x1000.png` (12 + 4 tampilan). Catatan: beberapa tangkapan (game over/menang Gold Hunter) memakai state yang disuntik agar deterministik, sehingga skornya bukan skor main sungguhan.

## 4. Temuan saat pengujian
Satu bug nyata ditemukan dan diperbaiki: class `.pick` (dan `.mc`, `.ok`, `.err`) bentrok dengan class global di `index.html`, sehingga tombol pilihan Market Challenge hilang setelah dipilih. Semua class game kini unik. Dua kegagalan awal lain adalah salah ukur di tes (pelacak AudioContext milik aplikasi, penulisan Firestore milik aplikasi) dan sudah diperbaiki di tes, bukan di game.

## 5. Bug/batasan yang tersisa
- **Belum diuji di iPhone Safari dan APK WebView sungguhan.** Perilaku sentuh, safe-area, audio iOS (butuh sentuhan pertama), dan performa perangkat low-end baru terbukti di Chromium emulasi.
- Keseimbangan Gold Hunter belum diuji pemain manusia. Bot berinformasi sempurna menang 40/40 seed; pemain diam kalah 25/30 seed (jadi game over dan menang sama-sama tercapai). Angka ini bukan ukuran kepuasan pemain.
- Tombol Back perangkat dari dalam game hanya keluar dari game (Back kedua menutup Game Center). Ini disengaja agar tidak kehilangan lapisan navigasi.
- Misi Harian, Achievement, Leaderboard, Riwayat di Game Center tetap DEMO (tidak berubah, belum terhubung ke hasil game) — sesuai batas Tahap 3.
- Riwayat lokal hilang jika data situs dihapus; tidak ada sinkronisasi antar perangkat.
- Panduan keyboard: Rush 1–9, Quiz 1–4/A–D, Market N/D/T atau 1–2–3, Gold ◀ ▶ A D P.

## 6. Konfirmasi
- Firebase Auth, Firestore Security Rules (`firestore.rules` md5 `9bc7ab7747a6e4d6c8e74880dfa71e33`, identik), push notification (`firebase-messaging-sw.js`, `netlify/functions/push.js`), MSFX Points/saldo/ledger, chat dan fitur lama: **tidak diubah**. `index.html` identik byte-per-byte dengan v41; `netlify.toml` identik (md5 `0ca3132afa20a93f67fcc212c3b789bd`).
- Suite regresi chat/AIP/rekrutmen/points/news (daftar di atas) semuanya lulus.
- Tidak ada akses anonim baru: Game Center tetap hanya terbuka bila ada role akun (`MSFX_GCX.role()`), game hanya dimuat dari dalam Game Center.

## 7. Deploy
**Tidak ada deploy ke produksi.** Hasil hanya berupa ZIP v42 + file Firestore Rules (tidak berubah, tidak perlu dipublish ulang). `/game/*` sudah `no-cache` di `netlify.toml`, jadi `gc.js` baru akan terambil saat nanti dideploy.

Berhenti di akhir Tahap 3. Menunggu instruksi untuk Tahap 4 (backend tepercaya, validasi skor, anti-manipulasi).
