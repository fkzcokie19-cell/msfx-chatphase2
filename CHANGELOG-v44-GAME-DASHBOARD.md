# CHANGELOG v44 — MSFX GAME CENTER Tahap 5: dasbor resmi tersambung ke backend, misi harian, achievement, klaim hadiah XP

Basis: **v43-GAME-BACKEND**. **Tidak ada deploy ke produksi, tidak ada perubahan Security Rules produksi, dan mode Resmi TIDAK diaktifkan secara global.**
`firestore.rules` di dalam ZIP = *usulan* yang **isinya identik dengan v43** (hanya baris header yang berbeda); lihat `DEPLOY-v44-GAME-DASHBOARD.md`.
Hasil tes yang sebenarnya — termasuk yang BELUM diuji — ada di `TEST-REPORT-v44-GAME-DASHBOARD.md`. Skema data: `DATA-SCHEMA-v44.md`. Daftar file: `CHANGED-FILES-v44.md`.

**Yang berubah dari sudut pandang member:** label **DEMO sudah dihapus dari seluruh dasbor**, karena SEMUA panel kini membaca data resmi dari backend v43/v44.
Tidak ada lagi angka/nama contoh. Selagi memuat tampil "Memuat…"; bila server tidak terjangkau/ditolak tampil "belum tersedia" / "gagal dimuat" + tombol **Coba lagi** (tanpa angka karangan).
UI tidak dibangun ulang: desain Game Center, empat game, animasi, navigasi, dan alur lama dipertahankan.

## 0. v44.1 — kode diagnostik pada pesan "gagal dimuat" (tambahan kecil; tidak mengubah perilaku fitur)

**Latar belakang:** di perangkat nyata semua panel dasbor menampilkan "Server sedang sibuk" (balasan 5xx dari backend). Pesan itu sengaja ramah, sehingga penyebabnya (kuota Firestore habis? berkas fungsi belum ter-upload? kunci service account? layanan identitas Google?) tidak bisa dibaca dari layar. v44.1 menambah satu baris kecil di bawah pesan: **`Kode: HTTP 503 · db_unavailable · get_429`**.

| Kode yang tampil | Arti | Tindakan pemilik situs |
|---|---|---|
| `HTTP 503 · db_unavailable · get_429` (atau `commit_429`, `rate_429`) | Firestore menolak karena **kuota habis** (429) | Cek Firebase → Firestore → Usage; kuota harian reset ±14.00 WIB; atau naikkan ke paket Blaze |
| `HTTP 503 · db_unavailable · oauth_<status>` | Service account tidak bisa mendapat token Google | Cek `FIREBASE_SERVICE_ACCOUNT` (JSON utuh, kunci tidak dicabut) |
| `HTTP 503 · db_unavailable · get_403` | Service account tidak berhak membaca Firestore / API Firestore mati | Cek peran IAM service account & Firestore API |
| `HTTP 503 · db_unavailable · other` | Galat lain (jaringan, JSON service account rusak, …) | Lihat log fungsi `game` (baris `[game] db …`) |
| `HTTP 503 · auth_unavailable · lookup_<status>` / `lookup_net` | Layanan identitas Google tidak terjangkau / menolak | Biasanya sementara; coba lagi |
| `HTTP 502 · module_missing` | Berkas fungsi gagal dimuat di Netlify ("Cannot find module") — mis. `netlify/lib/gc-quests.js` belum ter-upload | Pastikan SEMUA berkas v44 ikut ter-commit, deploy ulang |
| `HTTP 500 · server_error` | Galat tak terduga di kode fungsi | Lihat log fungsi `game` (baris `[game] error …`) |
| `HTTP 502` saja | Gateway Netlify tanpa isi yang dikenal | Buka `/deploy-check.html` dan log fungsi |

Isi: hanya kata dari daftar putih + angka status. **Pesan galat mentah, jejak tumpukan, atau isi dokumen tidak pernah dikirim ke klien** (diuji, termasuk `TypeError` internal & percobaan tipu `stage` berisi HTML).
Perubahan: `netlify/lib/fsx.js` (pesan Error internal kini memuat status HTTP Firestore; hanya untuk log/`stage`), `netlify/lib/gc-store.js` (`stage` pada `db_unavailable`), `netlify/functions/game.js` (`stage` pada `auth_unavailable`/GcErr), `game/games/api.js` (`detail`), `game/gc.js` + `game/gc.css` (baris kode kecil), `version.json` → `v44.1`. Rules **tidak berubah** (tetap usulan v44 = v43).

## 1. Panel dasbor yang kini tersambung (setiap panel punya status sendiri: memuat / data server / gagal)

| Panel | Sumber | Catatan |
|---|---|---|
| Profil: XP, level, progres level, jumlah achievement | `progress` | Level = 1 + ⌊XP/500⌋ dihitung server |
| **Rekor Resmi** per game + kuota XP permainan hari ini (baru, satu baris tipis di bawah profil) | `progress` | "Belum main" bila 0 hasil resmi |
| Misi Harian (4 misi) | `progress` (`missions`) | Progres + tombol **Klaim** (bila selesai) / **Diklaim ✓** |
| Achievement (6) | `progress` (`achievements`) | Progres + **Klaim** / **Diklaim ✓** |
| Leaderboard (XP/Gold/Kuis/Rush × Harian/Mingguan/Keseluruhan) | `board` | Hanya nama tampilan + skor + level; tanpa UID. "Lihat semua (n)" memperluas dari 10 ke seluruh isi papan. Cache klien 15 dtk. |
| Riwayat Game | `results` (20 hasil resmi terakhir) | Berlabel "Terverifikasi"; hasil yang dibatalkan admin tampil "Dibatalkan / XP dicabut" |

Memuat ulang otomatis: setelah **salah satu dari empat game** selesai diverifikasi server (`api.js` → `onVerified`), dan setelah klaim. **Hasil yang gagal verifikasi tidak memicu apa pun** (tidak ada XP, misi, achievement, leaderboard, riwayat).

## 2. Backend (`netlify/functions/game.js`, `netlify/lib/gc-store.js`, **baru:** `netlify/lib/gc-quests.js`)

- **Satu action baru: `claim`** `{kind:"mission"|"achievement", id}`. Server menilai syarat dari penghitung tersimpan, menulis dalam **satu transaksi atomik**: `gcProgress` (XP, level, bonus, tanda klaim) + dokumen `gcXpLedger` **create-only** ber-ID tetap + papan XP.
  ID ledger deterministik (`M<hariWIB>_<uid>_<misi>` / `A_<uid>_<achievement>`) → klaim ganda mustahil, juga untuk permintaan paralel / dua tab / respons hilang lalu kirim ulang (jawaban `dup:true`, XP tidak bertambah).
  Syarat belum terpenuhi → 409 `not_ready`; id tak dikenal → 400; `uid` kiriman klien yang berbeda dari token → 403. Laju 12/menit/akun.
- **`submit`**: penghitung misi & achievement bertambah **di transaksi yang sama** dengan skor/XP/ledger/papan, **hanya** untuk hasil terverifikasi, dari angka **hasil hitung-ulang server** (bukan kiriman klien). Respons memuat `quests` (yang baru selesai).
- **`progress`**: + `missions`, `missionsResetAt`, `achievements`, `today.bonus`; `games` dipangkas ke `{n,best,last}` (id sesi internal tidak dikirim).
- **`adminVoid`**: ikut membatalkan kemajuan misi/achievement yang **belum diklaim** dari hasil itu. (Hadiah yang **sudah diklaim tidak dicabut** — lihat Batasan.)
- Hadiah = **XP Game Center saja**, dicatat sebagai bonus (`bx`) di luar batas 300 XP/hari permainan. **Terpisah dari MSFX Points, MSFX Store, dan hadiah komunitas** (`pointWallets`/`pointLedger`/`redemptions` tidak disentuh; dibuktikan tes).
- Misi reset otomatis 00:00 WIB (dihitung dari kunci hari pada dokumen; tidak ada tugas terjadwal baru).

## 3. Klien

- `game/gc.js`: seluruh data dummy (`LB`, `HIST`, `ACH`, kartu profil contoh, chip "DEMO", modal "Coming Soon" untuk "Lihat Semua") **dihapus**; diganti pemuatan dari backend + status per panel + klaim. Klaim memakai satu `Set` "sedang mengklaim" (tombol nonaktif selama permintaan) dan server tetap idempoten bila tetap terkirim dua kali.
  Pergantian akun / logout / tutup: respons lama yang datang terlambat **tidak** menimpa tampilan (penjaga generasi).
- `game/games/api.js`: action `claim`, pendengar `onVerified`, pesan galat ramah (pesan 409 "belum memenuhi syarat" dari server ditampilkan; detail teknis server lain tidak).
- `game/games/official.js`: panel hasil terverifikasi menyebut misi yang selesai / achievement yang terbuka ("Klaim hadiah XP-nya di Game Center").
- `game/gc.css`: gaya status memuat/galat, tombol klaim, Rekor Resmi, "Lihat semua"; chip `.gc-demo` dihapus. Tombol Klaim achievement 36 px di layar kecil (target sentuh). Awalan CSS tetap `gc-*`.
- **Tidak diubah**: empat game (`gold-hunter/trading-quiz/reaction-rush/market-challenge.js`), `core.js`, `index.html`, `firebase-messaging-sw.js`, semua fungsi Netlify lain, chat, push, MSFX Points/Store.

## 4. Bug yang ditemukan & diperbaiki selama pengerjaan

- Klaim yang ditolak server (409) menampilkan "Permintaan ditolak server." karena pesan server dibuang oleh `classify` → kini pesan ramah dari server ditampilkan.
- Setelah klaim ditolak karena layar basi (mis. hasil dibatalkan admin), panel **Riwayat** tetap menampilkan "Terverifikasi" → kini riwayat ikut dimuat ulang saat klaim ditolak.
- Pada penggantian blok render, deklarasi `root/isOpen/lbBoard/snd` dan `who()` sempat hilang (dasbor tidak tampil) → dipulihkan; semua berkas klien dicek dengan ESLint `no-undef` (bersih).
- Tombol Klaim achievement 28 px di layar 390 px → 36 px.

## 5. Batasan & keputusan desain (jujur)

1. **Hadiah hanya XP, diklaim manual.** Tidak ada hadiah uang/poin/voucher. Misi yang selesai tetapi **tidak diklaim** sampai 00:00 WIB hangus (misi harian).
2. **Penghitung achievement mulai dari 0 saat v44 aktif.** Hanya `First Play` dan `All-Rounder` yang dikenali dari data lama (v43 tidak menyimpan rincian benar/menang/cepat).
3. **Riwayat = 20 hasil terakhir** (disimpan di `gcProgress.recent`; menghindari indeks komposit). Bukan arsip penuh. Setelah pembatalan admin, rekor "terbaik" dihitung ulang hanya dari 20 hasil terakhir sehingga bisa lebih rendah dari rekor sebenarnya.
4. **Pembatalan admin tidak mencabut hadiah yang sudah diklaim** (hanya kemajuan yang belum diklaim). XP permainan dari hasil itu dicabut seperti di v43.
5. **Cache progres per instance 10 dtk** → tombol Klaim bisa terlihat sesaat setelah klaim dari tab/perangkat lain; menekannya aman (server menjawab `dup`, tanpa XP ganda).
6. Batasan verifikasi per game (Gold bisa dibantu bot; Rush kepercayaan Rendah karena waktu reaksi diukur di perangkat; bank soal Kuis bisa dihafal) **tidak berubah dari v43** dan memengaruhi misi/achievement yang bergantung pada game itu.
7. Nama tampilan member muncul di leaderboard resmi (tanpa UID/foto/email).
8. **Rollback ke backend v43 tidak lossless** (diuji): v43 menulis ulang `gcProgress` tanpa field v44, sehingga penghitung misi/achievement dan tanda klaim akun yang bermain di v43 hilang (XP total & ledger tetap). Klaim ulang setelah kembali ke v44 dijawab `dup` tanpa XP ganda. Saklar `GC_OFFICIAL=0` adalah cara mundur yang lebih aman.
9. Menu "Pengaturan" Game Center masih modal "Coming Soon" (memang belum ada fiturnya); itu bukan data dummy.
