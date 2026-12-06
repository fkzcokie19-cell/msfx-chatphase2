# USULAN STORAGE RULES v46 — audit, isi, dan cara pengujian

**Status: USULAN. TIDAK diterapkan ke produksi. Tidak ada `storage.rules`, `firebase.json`, atau `.firebaserc` di paket ini** (tes `deploy-structure` memeriksa ketiganya tidak ada), jadi tidak ada cara berkas ini ikut ter-deploy tanpa sengaja. Berkas usulan: `storage-rules-v46-USULAN.txt` (juga dikirim terpisah di luar ZIP).

## 1. Audit — apa yang diketahui dan tidak diketahui
| Hal | Temuan |
|---|---|
| Rules Storage produksi | **TIDAK DIKETAHUI.** Tidak ada di repo. Karena itu usulan ini berupa **blok untuk digabung**, bukan pengganti seluruh berkas — jangan menimpa Rules produksi. |
| Storage aktif di proyek? | **TIDAK DIKETAHUI.** Kode lama memberi catatan bahwa Storage butuh paket Blaze dan `WP_PHOTO=false` (fitur foto wallpaper dimatikan) menandakan Storage mungkin belum aktif. Stage 3 tidak mengubah itu. |
| Pola akses Storage di kode lama | `index.html` sudah memuat SDK Storage secara malas untuk fitur lain (`firebase-storage.js`, versi 10.12.0 sama dengan modul lain). Stage 3 menambah jembatan `window.MSFX_STX.storage` (pakai SDK yang sama, dimuat hanya saat unggah/tampil gambar `storage:`); diff `index.html` vs v45 hanya komentar + satu baris `storage:`. |
| Rules → Firestore | Blok membaca `profiles/{uid}.role` lewat `firestore.get()` (aturan lintas-layanan) — sumber peran yang sama dengan `admin()` di `firestore.rules`, yang tidak bisa diubah klien. Butuh peran IAM service agent saat dipublikasikan (Console menawarkannya). |
| Bukti | Dibaca dari kode + diuji statis (lihat §4). **Belum pernah dijalankan di Firebase Emulator maupun Storage sungguhan.** |

## 2. Isi usulan (ringkas)
Hanya path `storeImages/{folder}/{berkas}`:
- **get**: pengguna login dengan `email_verified == true` (anonim ditolak). **list: selalu ditolak** (tidak ada penelusuran folder).
- **create**: hanya FOUNDER/ADMIN (peran dari Firestore); folder `^[A-Za-z0-9_-]{4,40}$`; berkas `^[A-Za-z0-9_-]{8,48}\.jpg$`; ukuran 1 B – 2 MB; `contentType == image/jpeg`. **update: selalu ditolak** (berkas bersifat sekali tulis, nama acak 20 karakter — tidak menimpa).
- **delete**: hanya admin.
- Tidak ada `match /{allPaths=**}`, tidak ada `if true`, tidak ada `allow write`/`allow read` longgar.

**Mengapa gambar katalog "terbaca member" dan itu aman:** gambar produk memang untuk ditampilkan ke member. **File digital privat (EA, indikator, terminal, PDF) DILARANG disimpan di path ini** — URL unduhan Storage bertoken dan siapa pun pemegang URL bisa membukanya. Hosting file digital berizin (URL bertanda tangan dari backend setelah pembayaran disetujui) = tahap berikutnya dan belum ada.

**Pertahanan berlapis (bukan hanya Rules):** (1) tombol unggah hanya muncul bila server menyatakan `config.upload.ready` (admin + `STORE_UPLOAD=1`); (2) editor memeriksa **isi** berkas (byte-ajaib JPEG/PNG/WebP, bukan nama), ukuran ≤12 MB, dimensi 200 px–50 MP, mendekode, lalu **mengubah ke JPEG ≤ ~1,5 MB** (metadata EXIF/GPS hilang) dengan nama acak; (3) Rules membatasi path, tipe, ukuran, dan penulis; (4) backend hanya menerima rujukan `storage:storeImages/<folder>/<berkas>.jpg` pada produk (bukan URL bertoken); (5) di UI, kegagalan unggah **gagal tertutup**: tidak ada rujukan gambar ditambahkan.

## 3. Prasyarat sebelum diterapkan (oleh Anda, SETELAH Stage 3 disetujui)
1. Firebase Storage aktif di proyek (cek Console → Storage; mungkin butuh Blaze).
2. Salin Rules Storage yang ada sekarang (simpan sebagai cadangan/rollback).
3. Jalankan uji emulator (§4b) di komputer Anda.
4. Console → Storage → Rules → tempel blok `MSFX STORE (v46)` **di dalam** `match /b/{bucket}/o { … }`, di samping blok lama → uji di **Rules Playground** (§4c) → Publish.
5. Netlify env `STORE_UPLOAD=1` (default mati).
6. **Rollback:** kembalikan Rules cadangan (Console → Rules → riwayat) dan/atau kosongkan `STORE_UPLOAD`. Produk yang sudah punya rujukan `storage:` tetap tersimpan; tanpa Rules `get` gambar tidak tampil → placeholder "SEGERA HADIR" (jujur, tidak error).

## 4. Cara menguji
### 4a. Statis (SUDAH dijalankan di lingkungan pengembangan; BUKAN emulator)
```
node tests/storage-rules.test.js
```
Menerjemahkan tiap ekspresi `allow` ke JavaScript dan mengevaluasinya terhadap matriks akses: anonim, member, email belum terverifikasi, admin, founder, profil Firestore hilang, nama/ukuran/tipe berkas aneh, `list`, `update`, `delete`. Sintaks di luar yang dikenal → tes GAGAL (perubahan Rules tidak lolos diam-diam). Hasil terakhir: **18 lulus, 0 gagal**. Mutasi manual pada Rules (hapus cek admin, longgarkan ukuran/tipe/nama, izinkan list/update, abaikan email_verified, tambah catch-all): **7/7 terdeteksi**.
Batasan: ini penerjemah buatan sendiri, **bukan mesin Rules Firebase** — ia membuktikan logika blok sesuai niat, bukan bahwa Firebase akan menafsirkannya identik.

### 4b. Emulator (skrip ditulis, **BELUM DIJALANKAN** — emulator & paket npm tidak dapat diunduh dari lingkungan pengembangan)
Di komputer dengan internet + Java:
```
npm i -D @firebase/rules-unit-testing firebase firebase-tools
npx firebase emulators:exec --only firestore,storage --project msfx-rules-test "node tests/storage-rules.emulator.test.js"
```
Skrip menguji blok yang sama di mesin Rules sungguhan (Storage + Firestore emulator, `firestore.rules` produksi untuk `profiles/{uid}.role`). Emulator lokal, project id uji, tidak menyentuh produksi. **Harapan:** semua lulus; bila ada yang gagal, jangan terapkan.

### 4c. Rules Playground (manual, di Console, sebelum Publish)
Gunakan simulator "Rules Playground" Storage dengan blok baru:
| Skenario | Harapan |
|---|---|
| `get` `/b/<bucket>/o/storeImages/N1234abcd/abcdefgh12.jpg`, tanpa autentikasi | ditolak |
| sama, login anonim / email belum terverifikasi | ditolak |
| sama, login member terverifikasi | diizinkan |
| `list` folder `storeImages/N1234abcd` oleh siapa pun (termasuk admin) | ditolak |
| `create` oleh member (bukan admin), JPEG 100 KB | ditolak |
| `create` oleh admin, `image/jpeg`, 100 KB, nama sah | diizinkan (butuh dokumen `profiles/<uid>` dengan `role: ADMIN` di Firestore) |
| `create` admin, `image/png` / `text/html` / 3 MB / nama `a.php` / folder `..` | ditolak |
| `update` (menimpa berkas yang sudah ada) oleh admin | ditolak |
| `delete` admin / member | diizinkan / ditolak |
| path lain, mis. `storeImages2/x/y.jpg`, `private/x.jpg` | ditolak (kecuali diizinkan blok lama Anda) |

### 4d. Uji uji-coba end-to-end setelah Rules terpasang (staging/produksi terbatas)
Admin `STORE_UPLOAD=1` → editor produk → Unggah gambar → cek: berkas muncul di `storeImages/<folder>/<acak>.jpg` bertipe `image/jpeg`; produk menyimpan `storage:…` (bukan URL); member melihat gambar; akun member biasa tidak melihat tombol unggah dan panggilan langsung SDK ditolak Rules.

## 5. Yang belum selesai (jujur)
- Pembersihan berkas yatim: editor menghapus unggahan yang dibatalkan, tetapi gambar yang **dilepas dari produk yang sudah tersimpan** tidak otomatis dihapus dari Storage.
- Tidak ada kuota/penghitung jumlah berkas per produk di Rules (batas 8 gambar/produk ditegakkan backend + editor, bukan Rules).
- Rules tidak memeriksa byte; admin berniat jahat bisa mengunggah non-JPEG berlabel `image/jpeg` (dampak: hanya tampil sebagai `<img>`; penulis terbatas pada admin).
- Status Storage/Blaze/Rules produksi tidak diketahui; seluruh jalur unggah **belum diuji pada Storage sungguhan**.
