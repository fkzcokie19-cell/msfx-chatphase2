# DEPLOY v44 — MSFX GAME CENTER Tahap 5 (dasbor resmi + misi + achievement)

**Status paket ini: BELUM di-deploy ke mana pun.** Semua pengujian dilakukan lokal (lihat `TEST-REPORT-v44-GAME-DASHBOARD.md`, bagian "BELUM DIUJI").
**Security Rules produksi TIDAK diubah.** `firestore.rules` di dalam ZIP (dan `firestore-rules-v44-USULAN.txt` yang dikirim bersama ZIP) berisi *usulan*; **isinya identik dengan usulan v43**
(hanya baris header yang berbeda). Tahap 5 **tidak menambah koleksi**, jadi **tidak ada aturan baru yang harus dipublikasikan**. Jika usulan v43 sudah kamu publikasikan, tidak ada yang perlu dilakukan; jika belum, publikasi tetap opsional (lihat DEPLOY-v43 bagian 4).
**Mode Resmi tidak diaktifkan secara global oleh paket ini.** Saklar yang sudah ada tetap berlaku: `GC_OFFICIAL=0` mematikan seluruh mode Resmi (termasuk panel dasbor).

## 1. Perubahan konfigurasi

**Tidak ada.** Tidak ada variabel lingkungan baru, tidak ada koleksi baru, tidak ada indeks Firestore baru, tidak ada perubahan `netlify.toml`.
Variabel yang sudah ada (`FIREBASE_SERVICE_ACCOUNT`, `GC_SESSION_SECRET` opsional, `GC_OFFICIAL`, `GC_DEADLINE_MS`) berlaku seperti di `DEPLOY-v43-GAME-BACKEND.md`.

## 2. Urutan deploy yang disarankan (setelah kamu menyetujui)

1. Deploy lewat Git / Netlify CLI seperti v41–v43 (**bukan** seret-lepas).
2. Buka `https://<situs>/deploy-check.html` → harus hijau: `version.json` = **v44.1**, `game` = **TERBIT**, konfigurasi = **AKTIF**, **Pelindung kode server = 404 TERTUTUP** (wajib, sama seperti v43).
3. Uji dengan **satu akun member uji** (belum diuji di Firebase/Netlify sungguhan — lihat laporan tes):
   1. Buka Game Center → dasbor harus memuat (tanpa label DEMO). Akun baru: Lv. 1, 0 XP, leaderboard/riwayat kosong ("Belum ada …"), 4 misi 0/target.
   2. Mainkan **Market Challenge** (paling cepat) dalam mode **Resmi** sampai "Skor resmi terverifikasi" → dasbor harus memperbarui diri: XP naik, misi Market → **Klaim**, achievement First Play → **Klaim**, riwayat berisi hasil, leaderboard memuat namamu.
   3. Tekan **Klaim** satu kali → toast "+15 XP diklaim!", tombol berubah "Diklaim ✓", XP bertambah tepat 15. Cek Firebase Console: muncul dokumen `gcXpLedger/M<hari>_<uid>_d_mkt`; **`pointWallets/<uid>` tidak berubah**.
   4. Muat ulang halaman → status "Diklaim ✓" bertahan; tidak ada tombol Klaim untuk misi itu.
   5. Matikan data seluler sebentar dan buka dasbor → panel harus menampilkan "gagal dimuat" + Coba lagi (bukan angka lama/karangan).
4. Jangan umumkan sebelum langkah 3 beres pada akun uji. Perhatikan log fungsi `game` (lihat DEPLOY-v43 bagian 8); action baru tercatat sebagai `"a":"claim"` (`c:409` dengan `rc:"not_ready"` = percobaan klaim yang belum memenuhi syarat — wajar sesekali).

### Bila panel menampilkan "Server sedang sibuk" (v44.1)
Baca baris kecil **`Kode: …`** di bawah pesan itu; tabelnya ada di `CHANGELOG-v44-GAME-DASHBOARD.md` bagian 0. Ringkasnya: `get_429`/`commit_429` = kuota Firestore habis (reset ±14.00 WIB); `module_missing` = ada berkas fungsi yang belum ter-upload (cek `netlify/lib/gc-quests.js`); `oauth_…` = `FIREBASE_SERVICE_ACCOUNT` bermasalah. `deploy-check.html` hanya membuktikan fungsi `game` **termuat**; ia tidak menguji akses Firestore (permintaannya tanpa login), jadi "AKTIF" di sana tidak menyingkirkan masalah kuota.

## 3. Kompatibilitas data (tanpa migrasi)

- `gcProgress/{uid}` bertambah field (`dm`, `c`, `acl`, `d.bx`, `wk.bx`); dokumen lama **tidak perlu dimigrasi** dan tetap valid di v44 (field yang tidak ada dianggap kosong; field yang tidak dikenal dipertahankan saat v44 menulis ulang). **Arah sebaliknya tidak berlaku:** backend v43 tidak mempertahankan field v44 (lihat Rollback).
- `gcXpLedger` mendapat ID baru berawalan `M…`/`A_…`; ID lama (`X…`/`V…`) tidak berubah.
- Penghitung achievement mulai dari 0 saat v44 aktif (kecuali First Play & All-Rounder yang dikenali dari data lama).
- Semua koleksi non-`gc*` tidak disentuh. Kuota: membuka dasbor ≈ ≤ 2 baca / 0 tulis; klaim 3 baca / 3 tulis (rincian di `DATA-SCHEMA-v44.md` bagian 6).

## 4. ROLLBACK

| Masalah | Tindakan | Efek |
|---|---|---|
| Ada keanehan XP / klaim / dasbor | Set `GC_OFFICIAL=0` → deploy ulang | Backend menjawab 503 `disabled`; dasbor menampilkan "belum tersedia" di setiap panel (bukan data palsu); Latihan tetap jalan. Data tersimpan aman. |
| Situs v44 bermasalah menyeluruh | Netlify → Deploys → pilih deploy **v43** → *Publish deploy* | Dasbor kembali ke v43 (panel DEMO); backend v43 tidak memahami `claim`. **Rollback ini TIDAK lossless (diuji):** begitu seorang member menyelesaikan satu hasil resmi di v43, v43 menulis ulang `gcProgress/{uid}` **tanpa** field v44 (`dm`, `c`, `acl`, `d.bx`, `wk.bx`, `tot.*.bs`). XP total tetap benar dan dokumen `gcXpLedger` klaim tetap ada; yang hilang hanya penghitung misi/achievement dan tanda klaim. Bila kemudian kembali ke v44, tombol Klaim bisa muncul lagi untuk hadiah yang sudah pernah diklaim — menekannya dijawab `dup:true` **tanpa XP ganda** (penjaga = dokumen ledger, bukan tanda di progres). Bonus harian/mingguan di papan XP juga ikut turun. Karena itu pilihan pertama sebaiknya `GC_OFFICIAL=0`, bukan rollback ke v43. |
| Satu klaim/hasil dicurigai | Admin: `adminVoid {sid, reason}` (hasil game) | Hasil dibatalkan, XP permainan dicabut, kemajuan misi yang belum diklaim diputar balik. **Hadiah yang sudah diklaim tidak otomatis dicabut** — koreksi manual lewat ledger bila perlu. |
| Rules usulan sudah dipublikasi dan bermasalah | Publikasi ulang rules lama (md5 sisa berkas `9bc7ab77…`) atau hapus blok `v43` | Backend tidak terpengaruh (service account). |

## 5. Yang sengaja TIDAK dilakukan paket ini

- Tidak ada deploy, tidak ada perubahan Rules produksi, tidak ada perubahan variabel lingkungan Netlify, tidak ada pengaktifan Resmi global.
- Tidak ada hadiah uang / MSFX Points / voucher dari Game Center. XP Game Center tetap terpisah dari MSFX Points, MSFX Store, dan sistem reward komunitas.
