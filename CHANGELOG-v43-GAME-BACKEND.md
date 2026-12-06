# CHANGELOG v43 — MSFX GAME CENTER Tahap 4: backend tepercaya, validasi skor, anti-manipulasi

Basis: v42-GAME-MINIGAMES. **Tidak ada deploy ke produksi dan tidak ada perubahan Security Rules produksi pada tahap ini** (lihat `DEPLOY-v43-GAME-BACKEND.md`).
Hasil tes yang sebenarnya, termasuk yang BELUM diuji, ada di `TEST-REPORT-v43-GAME-BACKEND.md`.

Prinsip: skor, XP, dan peringkat **resmi** hanya berasal dari server. Klien hanya menampilkan apa yang dijawab server. Hasil yang tidak bisa diverifikasi ditandai
*tidak terverifikasi*, tidak memberi XP, dan tidak masuk papan peringkat. **Ini bukan anti-cheat sempurna** — batasannya dijelaskan jujur di bagian "Batasan".

## 1. Endpoint (satu fungsi: `netlify/functions/game.js`)

Mengikuti pola `points.js` / `recruit.js`: `POST /.netlify/functions/game`, body JSON `{action, ...}`, header `Authorization: Bearer <Firebase ID token>`.
Tidak ada sistem auth kedua; tidak ada variabel lingkungan baru yang wajib.

| action | Fungsi | Catatan |
|---|---|---|
| `session` `{game}` | Membuat sesi + tantangan | Tantangan **tanpa** kunci jawaban. Sesi = token tersegel AES-256-GCM (AAD = uid), tanpa tulis dokumen. |
| `submit` `{token, result}` | Menyerahkan hasil untuk divalidasi | Diproses **tepat sekali**; kirim ulang → hasil yang sama (`dup:true`), tanpa XP ganda. |
| `results` `{sid?}` | Hasil resmi milik sendiri (satu / terbaru) | Milik orang lain = 404 (sama seperti tidak ada). |
| `progress` `{}` | XP, level, rekor, kuota harian milik sendiri | |
| `board` `{board, period}` | Papan peringkat yang diizinkan (`xp`/`gold`/`quiz`/`rush` × `day`/`week`/`all`) | Hanya hasil terverifikasi; nama tampilan saja, **tanpa UID**. |
| `adminVoid` `{sid, reason}` | Admin membatalkan hasil | Peran dari `profiles` (Firestore), bukan klaim klien. Idempoten, ber-audit. |

Verifikasi identitas: token dicek ke Google (`accounts:lookup`) setelah penyaring kasar (format, `exp`, `aud`, `iss`). Ditolak: kedaluwarsa, tidak valid, **anonim**, akun dinonaktifkan, email belum terverifikasi. UID **hanya** dari token (field `uid` kiriman klien yang berbeda → 403). Member harus `status:"active"`.

Respons seragam: `400` input salah · `401` login · `403` tidak berwenang · `404` tidak ditemukan/milik orang lain · `405` bukan POST · `410` sesi kedaluwarsa · `413` terlalu besar · `429` laju (+`Retry-After`) · `503` belum dikonfigurasi/dimatikan/layanan sibuk · `504` batas waktu internal. Pesan error tidak membocorkan detail internal (alasan penolakan verifikasi hanya masuk log server, bukan ke klien).

## 2. Desain data (semua awalan `gc`, koleksi lama tidak disentuh)

| Koleksi | Isi | Aturan |
|---|---|---|
| `gcSessions/{sid}` | Catatan sesi yang **sudah diserahkan** (uid, game, status, alasan internal, klaim) | create-only = penjaga "diproses sekali". Sesi yang belum diserahkan tidak disimpan. |
| `gcResults/{sid}` | Hasil **terverifikasi**: skor hasil hitung-ulang server, statistik, trust, status klaim XP | Tidak ada untuk hasil tidak terverifikasi. |
| `gcProgress/{uid}` | XP, level, rekor per game, kuota harian/mingguan, 20 hasil terakhir | Hanya ditulis backend. |
| `gcXpLedger/X{sid}` | Buku besar XP (delta, saldo sesudahnya, sumber, referensi) | create-only; id turunan dari sid → klaim ganda mustahil. `V{sid}` = koreksi pembatalan. |
| `gcBoards/{xp|gold|quiz|rush}` | Papan teragregasi (day/week/all, 50 teratas) | 1 dokumen per papan → 1 baca per pengambilan. |
| `gcRate/{uid}_{hari WIB}` | Penghitung laju atomik (`increment`) | 1 dokumen per member per hari, **bukan** per event. |

XP Game Center **terpisah** dari MSFX Points (`pointWallets` / `pointLedger` / `redemptions` tidak disentuh; dibuktikan tes). Satu transaksi atomik per hasil: sesi + hasil + progres + ledger + papan.

## 3. Validasi per game

| Game | Mekanisme server | Kepercayaan |
|---|---|---|
| **Gold Hunter** | Sesi membawa `seed`. Klien mengirim log input terkuantisasi `[selisih_tick, arah, tx]` pada langkah tetap 1/60 dtk. Server **memutar ulang** seluruh permainan dengan logika yang sama (berkas bersama dengan klien) dan menghitung skor sendiri; skor klaim ≠ hasil putar-ulang → tidak terverifikasi. Waktu nyata sejak sesi dibuat harus masuk akal untuk jumlah tick. | Tinggi (konsisten dengan aturan; bukan jaminan pemain manusia) |
| **Trading Quiz** | Bank soal resmi **hanya di server**; tantangan hanya berisi soal + pilihan (urutan diacak server). Server menilai jawaban dengan kunci miliknya. Pembahasan baru dikirim **setelah** dinilai. Waktu jawab: minimum 1 dtk/soal, total tak boleh melebihi waktu nyata sejak sesi + 3 dtk. | Sedang (bonus kecepatan = klaim klien) |
| **Reaction Rush** | Sesi membawa `seed` urutan target. Klien mengirim log kejadian (muncul/tampil/ketuk/meleset/jeda) bertimestamp ms. Server memutar ulang logika bersama dan memeriksa urutan, jeda, batas mustahil (jendela target, lonjakan, durasi), refleks minimum 100 ms, serta heuristik `rt_suspicious` (rata-rata < 140 ms) dan `rt_robotic` (sd < 10 ms). | **Rendah** — waktu reaksi diukur di perangkat; UI menampilkan ini jujur. |
| **Market Challenge** | Skenario **SIMULASI** acak dibuat server; hanya 40 candle terlihat yang dikirim, candle masa depan & jawaban tetap di server. Waktu keputusan diukur server (sejak sesi dibuat); mode Resmi tanpa jeda. Hasil dihitung server; candle terbuka baru dikirim setelah dinilai. | Tinggi (klien hanya mengirim pilihan) |

Hasil yang gagal verifikasi: `status:"unverified"`, **0 XP**, tidak masuk papan, dan **sesi hangus** (tidak bisa coba-coba kirim berkali-kali). Alasan rinci hanya di log server.

## 4. Aturan XP (ditetapkan server, bukan klien)

Maks **300 XP/hari**. Jumlah main berXP/hari: Gold 5, Kuis 3, Rush 5, Market 6 (di luar itu hasil tetap tercatat, XP 0). Rumus:
Gold `min(60, ⌊skor/20⌋) + (menang ? 10 : 0)` · Kuis `benar×4 + (sempurna ? 10 : 0)` · Rush `min(50, ⌊skor/60⌋)` · Market `waktu habis 0 / benar 20 / salah 5`. Level = 1 + ⌊XP/500⌋. Tidak ada hadiah uang; tidak ada klaim profit.

## 5. Laju & idempotensi

- **Penghitung atomik bersama** di Firestore (`gcRate`, `updateTransforms.increment`): 30 sesi/jam, 12 sesi/jam/game, **60 sesi/hari**, jeda 2 dtk — berlaku lintas instance. Pengiriman hasil dibatasi tak langsung oleh batas sesi (tanpa tulis tambahan per submit).
- Lapis pertama dalam memori per instance (hemat kuota; **bukan satu-satunya** pelindung): sesi 8/mnt, submit 10/mnt, baca 30/mnt, per-IP 240/mnt.
- Payload: 112 KB maks mentah; aksi selain `submit` ≤ 2,5 KB; `submit` ≤ batas per game.
- **Idempotensi**: dokumen `gcSessions/{sid}` dibuat dalam transaksi yang sama dengan hasil/ledger; kirim ulang membaca dokumen itu dan mengembalikan hasil tersimpan. Respons yang hilang di jaringan aman dikirim ulang (diuji end-to-end).
- Batas waktu internal 8,5 dtk → JSON `504` yang jelas (bukan 502 HTML Netlify).

## 6. Integrasi tampilan (gameplay & desain tidak diubah)

- Tiap game punya pilihan **Resmi / Latihan** di layar awal. Resmi hanya ditawarkan bila backend menjawab siap (probe `progress`, cache 45 dtk); jika tidak, tampil "Tidak tersedia" dan game berjalan sebagai Latihan.
- Chip header **LOKAL** / **RESMI**. Layar hasil Resmi menampilkan tiga keadaan yang berbeda jelas: skor **LOKAL** (belum resmi) → **Menunggu verifikasi server…** → **Skor resmi terverifikasi + XP** (atau **Tidak dapat diverifikasi** / **Belum terkirim + Kirim ulang**).
- **Tidak ada XP ditampilkan sebelum server menjawab.** Kirim = satu permintaan pada satu waktu; 3 percobaan otomatis dengan jeda; token kedaluwarsa disegarkan sekali; batas waktu klien (sesi 10 dtk, kirim 15 dtk); menutup game saat menunggu tidak menimbulkan galat.
- Bila backend tidak ada/mati: pesan jelas dan Latihan lokal; **tidak pernah berpura-pura skor tersimpan secara resmi.**
- Panel XP/level/peringkat di dasbor Game Center **masih DEMO** (berlabel DEMO, sengaja di luar lingkup Tahap 4).

## 7. Berkas

**Baru**: `netlify/functions/game.js`, `netlify/lib/gc-{games,store,rules,seal,quiz-bank}.js`, `netlify/lib/gc-shared/*` (hasil sinkron dari `game/games/*-logic.js`), `tools/sync-gc-shared.js`, `game/games/api.js`, `game/games/official.js`, `404.html`, tes (`tests/game-verify.test.js`, `game-backend.test.js`, `gc-rules.test.js`, `gc-rules.emulator.test.js`, `game-official-ui.test.py`, `helpers/gc-env.js`, `helpers/gc-sim.js`, `helpers/gc-e2e-server.js`, `gc/harness-official.html`), dokumen v43.
**Diubah**: `game/gc.js`, `game/gc-loader.js` (versi modul), `game/games/{core,gold-hunter,trading-quiz,reaction-rush,market-challenge}.js` + `games.css` + `rush-logic.js` (refleks minimum 100 ms), `index.html` (**satu baris**: jembatan `token` pada `MSFX_GCX`), `netlify.toml` (blok redirect `/netlify/*` di akhir), `deploy-check.html` (probe game + Pelindung kode server), `version.json`, `firestore.rules` (**usulan**, aditif), tes yang disesuaikan.
**Tidak diubah (dibuktikan dengan perbandingan byte terhadap v42)**: `netlify/functions/{ai,news,news-tick,points,push,recruit,turn}.js`, `netlify/lib/{fsrest,fsx,news-*,rec-core}.js`, `firebase-messaging-sw.js`, `game/gc.css`.

## 8. Batasan (jujur)

1. **Gold**: bot berinformasi sempurna (tahu seed) atau yang mengulang-ulang pembuatan sesi sampai dapat seed bagus tetap bisa mencetak skor tinggi; putar-ulang hanya membuktikan skor mengikuti aturan, bukan bahwa pemainnya manusia. Pagar: batas sesi harian/jam + batas XP harian.
2. **Rush**: waktu reaksi diukur di perangkat sehingga server hanya bisa memeriksa kewajaran. Klik otomatis dengan jeda acak 230–480 ms lolos (terbukti di tes) — karena itu kepercayaan "Rendah" dan XP dibatasi.
3. **Kuis**: bank 40 soal bisa dihafal; bonus kecepatan = klaim klien (dibatasi lantai 1 dtk dan total waktu nyata); pembahasan baru tampil setelah selesai (kompromi agar kunci tidak pernah di perangkat).
4. **Kode server tersaji statis** bila `netlify.toml` v43 gagal ter-deploy (kunci jawaban kuis terbuka). Mitigasi ada tetapi **belum diuji di Netlify**; deploy-check menandainya.
5. Panel XP/peringkat dasbor masih DEMO; nama tampilan member muncul di papan peringkat resmi (tanpa UID).
6. Satu akun nakal paling banyak ±420 tulis Firestore/hari dari Game Center (batas sesi); banyak akun sekaligus tetap dapat menekan kuota Spark bersama.
