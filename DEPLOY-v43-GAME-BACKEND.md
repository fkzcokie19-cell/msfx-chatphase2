# DEPLOY v43 — MSFX GAME CENTER Tahap 4 (backend tepercaya)

**Status paket ini: BELUM di-deploy ke mana pun.** Semua pengujian dilakukan lokal (lihat `TEST-REPORT-v43-GAME-BACKEND.md`, bagian "Belum diuji").
**Security Rules produksi TIDAK diubah oleh paket ini.** `firestore.rules` di dalam ZIP adalah *usulan* (file terpisah `firestore-rules-v43-USULAN.txt` dikirim bersama ZIP); publikasikan hanya setelah kamu menyetujuinya.

## 1. Konfigurasi lingkungan (tanpa rahasia di berkas)

| Variabel Netlify | Wajib? | Fungsi |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | **Sudah ada** (dipakai `points`, `recruit`, dll.) | Backend game memakai akun layanan yang sama. Tidak ada sistem auth baru. |
| `GC_SESSION_SECRET` | Opsional (disarankan) | Teks acak ≥ 24 karakter (mis. 48 karakter dari pembuat sandi). Kunci penyegel sesi game diturunkan darinya. Jika kosong, kunci diturunkan dari private key akun layanan. **Mengganti nilai ini (atau memutar akun layanan) hanya membatalkan sesi yang sedang berjalan** — hasil yang sudah tersimpan tidak terpengaruh. |
| `GC_OFFICIAL` | Opsional | Isi `0` / `off` / `false` untuk MEMATIKAN mode Resmi (fungsi menjawab 503 `disabled`; UI otomatis menyembunyikan Resmi dan hanya menawarkan Latihan). |
| `GC_DEADLINE_MS` | Opsional | Batas waktu internal per permintaan (default 8500 ms, harus < batas fungsi Netlify). |

Setelah mengubah variabel, lakukan **deploy ulang** (Netlify menerapkan variabel pada deploy berikutnya).

## 2. Urutan deploy yang disarankan

1. **Deploy situs v43** dengan cara yang sama seperti v41/v42 — lewat Git atau Netlify CLI, **bukan** seret-lepas folder (seret-lepas tidak membangun `netlify/functions`; lihat `DEPLOY-v41-NETLIFY.md`). `netlify.toml` v43 menambah satu blok redirect `/netlify/*` → `404.html` (lihat bagian 3).
2. Buka `https://<situs>/deploy-check.html`. Harus hijau semua, terutama:
   - `version.json` = **v43**
   - `/.netlify/functions/game` = **TERBIT**
   - `game: konfigurasi` = **AKTIF** (jika "BELUM DIKONFIGURASI": variabel akun layanan tidak terbaca; jika "DINONAKTIFKAN": `GC_OFFICIAL` sedang mati)
   - `Pelindung kode server (/netlify/…)` = **404 TERTUTUP** ← **wajib hijau sebelum mode Resmi dipakai** (lihat bagian 3)
3. Uji dengan **satu akun member uji**: buka Game Center → pilih game → chip harus **RESMI** → mainkan Market Challenge (paling cepat) → panel harus berganti *Menunggu verifikasi* → *Skor resmi terverifikasi + XP*. Cek di Firebase Console: muncul dokumen di `gcResults`, `gcProgress`, `gcXpLedger`; `pointWallets`/`pointLedger` **tidak** berubah.
4. (Opsional, setelah langkah 3 baik) Publikasikan usulan Security Rules — bagian 4.
5. (Opsional) Aktifkan kebijakan TTL Firestore — bagian 5.

## 3. Kode server TIDAK boleh tersaji sebagai file statis (penting)

Proyek ini tidak mengatur `publish` khusus, sehingga **seluruh akar repo ikut diterbitkan sebagai file statis**. Pada v41 terbukti `netlify/lib/*.js` memang dapat diunduh publik. Di v43 ini berarti `netlify/lib/gc-quiz-bank.js` — yang memuat **kunci jawaban kuis resmi** (jawaban benar selalu butir pertama) — akan terbuka bila tidak diblokir.

Mitigasi v43: `netlify.toml` → `[[redirects]] from="/netlify/*" to="/404.html" status=404 force=true`. **Aturan ini diuji secara statis dan lewat simulasi, tetapi BELUM diuji di Netlify sungguhan.** Karena itu langkah 2 di atas (baris "Pelindung kode server") adalah pemeriksaan wajib. Bila hasilnya **TERBUKA** atau status lain selain 404:
- jangan umumkan mode Resmi Kuis; matikan dengan `GC_OFFICIAL=0` dan deploy ulang;
- periksa bahwa `netlify.toml` v43 benar-benar ikut ter-deploy (bukan versi lama);
- kunci jawaban yang sempat terbuka dianggap bocor: ganti isi `gc-quiz-bank.js` sebelum Resmi dibuka kembali.

## 4. Security Rules (usulan — tidak otomatis aktif)

- Perbedaan terhadap rules produksi (v37–v42): **hanya penambahan** satu baris komentar header dan satu blok `gc*` di paling bawah. Dengan membuang keduanya, isinya identik byte-per-byte dengan rules lama (md5 `9bc7ab77…`, dibuktikan di `tests/deploy-structure.test.py`).
- Blok baru: `gcSessions`, `gcResults`, `gcProgress`, `gcXpLedger`, `gcBoards` → **tulis dari klien ditolak total**, baca hanya `FOUNDER`/`ADMIN` (peran dari `profiles`, bukan klaim klien); `gcRate` → tertutup penuh. Member membaca data Game Center **lewat backend**, bukan langsung dari Firestore.
- Tanpa blok ini pun koleksi `gc*` tetap tertutup untuk klien (rules lama tidak punya aturan catch-all, jadi default = tolak). Blok ini membuat penolakan eksplisit dan menambah izin baca admin; **backend memakai akun layanan sehingga tidak bergantung pada Rules**.
- Pengujian Rules: tes statis lulus; **tes emulator BELUM dijalankan** (emulator tidak dapat diunduh di lingkungan pengembangan). Jalankan sebelum publikasi: `firebase emulators:exec --only firestore "node tests/gc-rules.emulator.test.js"` (butuh Firebase CLI + Java), atau uji manual di *Rules Playground*.

## 5. Retensi data (opsional tetapi disarankan)

Dokumen Game Center membawa field `ttl` (tanggal kedaluwarsa). Di Firebase Console → Firestore → *Time-to-live* buat kebijakan pada field **`ttl`** untuk koleksi `gcSessions` (90 hari), `gcResults` (400 hari), `gcRate` (3 hari). Tanpa kebijakan ini data tetap benar, hanya menumpuk.

## 6. Dampak kuota Firestore (Spark: 50 rb baca / 20 rb tulis per hari)

Diukur pada Firestore tiruan yang menghitung operasi (angka produksi bisa sedikit berbeda):

| Peristiwa | Baca | Tulis |
|---|---|---|
| Membuat sesi | 1 (profil, cache 120 dtk) | 1 (penghitung laju atomik) |
| Submit terverifikasi | 4 | 6 (sesi, hasil, progres, ledger bila XP > 0, papan) |
| Submit tidak terverifikasi | 1 | 1 |
| Submit ulang (duplikat) | 2 | 0 |
| Papan peringkat | 1 (cache 20 dtk) | 0 |
| Progres | 1 (cache 10 dtk) | 0 |

Batas keras per member (penghitung atomik bersama, semua instance): **30 sesi/jam, 12 sesi/jam/game, 60 sesi/hari**, jeda minimum 2 dtk. Karena setiap hasil resmi butuh satu sesi, satu akun paling banyak ±420 tulis/hari dari Game Center (60 sesi × (1 tulis penghitung + 6 tulis hasil)). Pemakaian wajar ±5 permainan resmi/member/hari ≈ 35 tulis, jadi ±100 member aktif ≈ 3,5 rb tulis/hari. Menghabiskan kuota 20 rb tulis/hari lewat penyalahgunaan butuh ±48 akun aktif yang bermain tanpa henti — bukan nol, jadi **pantau kuota pada minggu pertama** dan matikan dengan `GC_OFFICIAL=0` bila perlu. Kuota Spark dipakai bersama seluruh aplikasi.

## 7. ROLLBACK

Pilih yang paling cepat sesuai masalahnya (data `gc*` tidak dipakai v41/v42, jadi tidak perlu dihapus untuk rollback):

| Masalah | Tindakan | Efek |
|---|---|---|
| Ada keanehan XP / skor, tetapi situs lain normal | Set `GC_OFFICIAL=0` → deploy ulang | Mode Resmi mati, Latihan tetap jalan. Data tersimpan aman. |
| Backend game error / kuota habis | Sama seperti di atas (atau tunggu reset kuota harian) | UI menampilkan "Mode Resmi sedang tidak tersedia", tidak berpura-pura menyimpan. |
| Situs v43 bermasalah menyeluruh | Netlify → Deploys → pilih deploy v42 → **Publish deploy** | Kembali ke v42 seketika (Latihan lokal Tahap 3). |
| Rules usulan sudah dipublikasi dan bermasalah | Firebase Console → Firestore → Rules → *Publish* ulang rules lama (`firestore-rules-v42.txt` / md5 `9bc7ab77…`) atau hapus blok `v43` | Kembali ke aturan sebelumnya. Backend tidak terpengaruh. |
| Satu hasil dicurigai curang | Admin memanggil `adminVoid {sid, reason}` | Hasil ditandai batal, XP dikoreksi lewat ledger penyeimbang, papan diperbarui, tercatat di `adminAudit`. Idempoten. |

Tidak ada migrasi data pada v43; tidak ada koleksi lama yang disentuh.

## 8. Memantau setelah rilis

Log fungsi `game` (Netlify → Functions → game) berbentuk `{"t":"game","a":"submit","c":200,"ms":..,"u":"<8 hex hash uid>","rc":"..."}` — tanpa token dan tanpa uid asli. Perhatikan:
- banyak `rc` bernilai `claim_mismatch`, `time_inconsistent`, `too_fast`, `rt_suspicious`, `rt_robotic` dari uid hash yang sama → kandidat curang;
- `c:503` berulang → kuota Firestore/Google Auth bermasalah;
- `c:429` tinggi → batas laju terkena (wajar sebagian kecil).
