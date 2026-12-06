# DEPLOY v47 — MSFX Store 2.0 Stage 4 (transfer manual BCA, verifikasi pembayaran, penyelesaian pesanan)

> **v47.1 (validasi staging):** dokumen ini tetap berlaku, dengan perubahan di bawah. Baca dulu `STAGING-RUNBOOK-v47.1.md` (uji di lingkungan NYATA yang terpisah dari produksi) dan `STAGING-VALIDATION-REPORT-v47.1.md` (status PASS/FAIL/NOT TESTED). Perubahan v47.1: pesanan warisan v46 aman (unggah bukti ditolak server, UI memberi peringatan, alat migrasi `tools/store-legacy-orders.js`), sapuan kedaluwarsa memakai anggaran waktu 18 dtk, perbaikan tenggat basi setelah rollback ke v46, tombol jumlah 44px di layar 320px, `tools/device-probe.html` untuk uji perangkat nyata, `tools/make-staging-bundle.js` untuk membangun bundel staging terisolasi. **Tidak ada perubahan Firestore Rules, env Netlify, maupun autentikasi.**

**Status paket ini: BELUM di-deploy ke mana pun.** Semua pengujian lokal memakai Firestore/identitas **tiruan** dan Chromium dengan Firebase klien **dipalsukan** (lihat `TEST-REPORT-v47-STORE-STAGE4.md`, bagian "BELUM DIUJI").
**Security Rules produksi TIDAK diubah** — `firestore-rules-v47-USULAN.txt` **identik byte-per-byte** dengan `firestore.rules` v44.1/v46 (md5 `473872ae39312e186c0411aa811cb7ab`) = tidak ada yang perlu dipublikasikan. Storage Rules tidak diterapkan dan unggah Storage tidak diaktifkan.
**`STORE_V2` tidak dinyalakan untuk member. Jangan membuka Store untuk member sebelum kamu menyetujui hasil Stage 4 dan menyelesaikan daftar periksa §3.**

## 1. Perubahan konfigurasi
| Item | Perlu? |
|---|---|
| `STORE_V2` | **Biarkan kosong** (Store tertutup untuk member; admin/FOUNDER pratinjau). |
| `STORE_UPLOAD` | **Biarkan kosong.** Bukti transfer tidak memakai Storage. |
| `FIREBASE_SERVICE_ACCOUNT`, `STORE_DEADLINE_MS` | tidak berubah. `store-expire` memakai `FIREBASE_SERVICE_ACCOUNT` yang sama. |
| Fungsi baru | `netlify/functions/store-expire.js` — **terjadwal** lewat `netlify.toml` (`[functions."store-expire"] schedule = "*/15 * * * *"`). Perlu terbundel; jadwal baru aktif setelah **deploy produksi** (bukan deploy preview). |
| Koleksi Firestore baru | `storeProofs`, `storeProofData`, `storeEntitlements`, `storeMeta/payment`, `storeMeta/shipping`, `storeMeta/sweep` — dibuat otomatis saat dipakai. **Tanpa indeks komposit baru.** |
| Firestore Rules | **Tidak ada perubahan** (koleksi baru server-only; tanpa `match`, default tolak untuk klien). |
| Data awal | **Tidak ada.** Rekening BCA dan ongkir **diisi admin lewat panel** (§2 langkah 4–5). Jangan mengisi lewat kode/env. |

## 2. Urutan deploy yang disarankan (SETELAH kamu menyetujui)
1. Deploy lewat Git / Netlify CLI seperti v41–v46 (fungsi harus terbundel). **Biarkan `STORE_V2` dan `STORE_UPLOAD` kosong.**
2. `https://<situs>/deploy-check.html` → hijau: `version.json` = **v47.1**; fungsi `store` TERBIT; berkas `store/st-loader.js, st.js, st.css, st-api.js, st-util.js, st-admin.js, st-cart.js, st-orders.js, st-img.js, st-pay.js, st-payadm.js, st-setup.js` ada. Di Netlify → Functions: pastikan **`store-expire` muncul sebagai Scheduled function** dengan jadwal `*/15 * * * *` (**belum pernah diverifikasi di Netlify sungguhan** — lihat catatan risiko §5).
3. Masuk sebagai **FOUNDER**: Store → **Kelola Katalog** → tombol **Rekening BCA**: isi nomor rekening BCA resmi, nama pemilik, (cabang/catatan opsional), batas bayar (bawaan 24 jam) → Simpan → konfirmasi. Periksa `storeMeta/payment` di Console dan `adminAudit` (`store.cfg.pay`; nomor tersamar). **Cocokkan nomor & nama dengan buku/aplikasi bank sendiri** — aplikasi tidak bisa memeriksanya.
4. Store → Kelola Katalog → tombol **Ongkos Kirim**: tambah opsi + tarif yang benar-benar berlaku (atau kosongkan bila tidak menjual barang fisik; barang fisik tidak bisa dipesan tanpa opsi).
5. Uji alur penuh dengan **akun FOUNDER/ADMIN dan satu akun uji kedua** (mode pratinjau; pesanan ditandai `pv:true`):
   1. Buat produk uji (digital murah, stok 2) → Terbitkan. Pesan → cek: status Menunggu Pembayaran, hitung mundur 24 jam, rekening tampil, stok berkurang.
   2. Transfer nominal kecil sungguhan (atau lewati dan unggah tangkapan layar uji) → **Unggah Bukti** dari iPhone (kamera/galeri) → status **Menunggu Verifikasi** (bukan Dibayar).
   3. Admin → Kelola Katalog → **Pesanan Masuk & Verifikasi Pembayaran** → saringan Menunggu Verifikasi → periksa bukti **dan mutasi rekening BCA** → isi jumlah diterima → Setujui. Cek: Dibayar; `storeEntitlements/{oid}_0` berstatus `pending`; `adminAudit` `store.pay.approve`.
   4. Pesanan kedua: Tolak dengan alasan → pembeli melihat alasan & dapat unggah ulang. Pesanan ketiga: biarkan lewat batas (atau ubah `dueAt` di Console pada pesanan **uji**) → tunggu penjadwal ≤ 15 menit (atau buka Pesanan Masuk sebagai admin = sapuan oportunistik) → status Kedaluwarsa, stok kembali, `storeMeta/sweep` terisi bila penjadwal berjalan.
   5. Uji dari akun member biasa: semua action admin → 403; pesanan akun lain → 404.
6. **Pesanan warisan v46** (status `pending_payment` tanpa `dueAt`/`payTo`): v47.1 tidak mengedaluwarsakannya, **menolak unggah bukti** untuk pesanan itu (409 `legacy_order`) dan menampilkan "Pesanan lama — jangan mentransfer — batalkan lalu pesan ulang". Sebelum membuka Store: `node tools/store-legacy-orders.js report --project <id>` (baca-saja) → `cancel` (simulasi) → `cancel --apply` hanya atas persetujuan eksplisit Founder (produksi ditolak tanpa `MSFX_ALLOW_PROD_WRITE`). Prosedur lengkap: `STAGING-RUNBOOK-v47.1.md` §F. Bersihkan juga produk/pesanan "UJI …". Paket ini tidak menghapus dokumen apa pun.
7. **Buka Store untuk member (`STORE_V2=1`) hanya setelah** langkah 2–6 hijau **dan** kamu menyetujui. Itu keputusan terpisah.

## 3. Daftar periksa SEBELUM membuka Store untuk member (yang tidak bisa dibuktikan oleh tes lokal)
- [ ] `store-expire` terjadwal berjalan di Netlify (cek log fungsi & `storeMeta/sweep.at`). Jika tidak berjalan, pesanan tetap kedaluwarsa lewat sapuan oportunistik saat ada yang membuat pesanan/admin membuka daftar, **tetapi stok bisa tertahan lebih lama**.
- [ ] Unggah bukti dari **iPhone Safari** dan **APK/WebView iOS**: hasil JPEG harus diterima server (penanda akhir JPEG `FFD9`); jika ditolak `bad_input` pada `image`, catat tipe perangkat.
- [ ] Rekening BCA yang tampil sama persis dengan rekening resmi.
- [ ] Admin punya prosedur memeriksa **mutasi rekening** sebelum menekan Setujui (aplikasi tidak memeriksa bank).
- [ ] Kamu paham: tidak ada pengiriman berkas digital, akses Academy, refund, atau notifikasi push pesanan di versi ini (`PLACEHOLDER-v47-STORE.md`).
- [ ] Emulator Firebase (opsional tetapi disarankan): jalankan `tests/gc-rules.emulator.test.js` dan `tests/storage-rules.emulator.test.js` di mesin dengan Java + Firebase CLI — **belum pernah dijalankan** di lingkungan pengembangan ini.

## 4. Kuota Firestore (Spark)
Perkiraan dari hitungan panggilan tiruan (bukan pengukuran): lihat `DATA-SCHEMA-v47-STORE.md` §10. Inti: `orderCreate` 9 baca/3 tulis; `proofSubmit` 2/3; `adminPayApprove` 4/4; sapuan terjadwal tanpa kandidat 1 baca + 1 tulis (≈ 96 tulis/hari). Tidak ada polling dari klien kecuali hitung mundur lokal (tanpa jaringan).

## 5. Risiko yang diketahui
| Risiko | Mitigasi di paket | Yang masih perlu kamu putuskan |
|---|---|---|
| Fungsi terjadwal Netlify belum terverifikasi | sapuan oportunistik + status di klien "Batas waktu terlewat" (klien tidak membatalkan sendiri) | memeriksa di Netlify setelah deploy |
| Bukti = tangkapan layar dapat dipalsukan | admin wajib mengisi jumlah diterima; bukti identik tidak bisa dipakai dua kali; **tidak diklaim sebagai verifikasi** | wajib cek mutasi rekening resmi |
| Bukti disimpan di Firestore (≤ 450 KB per gambar) | batas jumlah (5/pesanan) & ukuran; dokumen terpisah dari pesanan | pindah ke Storage hanya setelah Storage Rules lulus uji emulator |
| Stok di editor admin berarti stok **tersedia** (bukan total) | tidak diubah dari Stage 3 | konfirmasi bila ingin semantik lain |
| Pesanan warisan v46 (tanpa `dueAt`/`payTo`) | server menolak unggah bukti; UI memberi peringatan; ikut batas 5 pesanan menunggu per pembeli; alat `tools/store-legacy-orders.js` (dry-run bawaan, tanpa penghapusan, stok kembali tepat sekali) | jalankan `report` pada produksi dan putuskan waktu `cancel --apply` |
| Store belum diuji di Firebase/Netlify/perangkat nyata | bundel staging terisolasi + runbook + `device-probe.html` | jalankan `STAGING-RUNBOOK-v47.1.md` D1–D6 dan serahkan hasilnya sebelum meminta persetujuan produksi |
| Gestur geser-kembali / tombol Back di perangkat nyata belum diuji | Store memakai satu entri riwayat aplikasi per lapisan (`MSFX_STX.push/back`); lulus uji Chromium (v48) | uji D6 pada perangkat nyata |
| Dibatalkan setelah transfer masuk | pesanan ditandai pemeriksaan, bukti & catatan tetap | pengembalian dana dilakukan **di luar aplikasi** |

## 6. ROLLBACK
| Masalah | Tindakan | Efek |
|---|---|---|
| Store bermasalah setelah `STORE_V2=1` | kosongkan `STORE_V2` → deploy ulang | Member kembali melihat "Store belum dibuka"; pesanan & data aman |
| Rekening salah diisi | FOUNDER: Kelola Katalog → Rekening BCA → koreksi → Simpan | Pesanan **baru** memakai rekening baru. Pesanan lama menyimpan snapshot rekening lama — bila rekening lama salah, **batalkan** pesanan itu (alasan) dan minta pembeli memesan ulang, atau hubungi pembeli |
| Pembayaran tersetujui keliru | Pesanan → **Batalkan** dengan alasan (stok kembali, entitlement dicabut, bukti tetap) | tidak ada refund otomatis |
| Fungsi terjadwal bermasalah (loop/error) | Netlify → Functions → nonaktifkan `store-expire`, atau hapus blok `[functions."store-expire"]` dari `netlify.toml` lalu deploy | pesanan tak lagi kedaluwarsa otomatis (batalkan manual); sapuan oportunistik tetap ada |
| Kembali total ke Stage 3 (v46) | Netlify → Deploys → pilih **v46** → Publish deploy | **Diperiksa v47.1 terhadap handler v46 ASLI (tiruan Firestore):** v46 dapat membatalkan pesanan `pending_payment` buatan v47 (stok kembali sekali); status Stage 4 (`awaiting_verification`, `paid`, `rejected`…) tampil mentah dan **tidak dapat diproses** v46; tenggat basi pada pesanan yang dibatalkan v46 dibersihkan oleh sapuan v47.1 setelah maju lagi; pesanan yang dibuat v46 selama rollback menjadi "warisan". **Jangan rollback kode bila sudah ada pesanan `awaiting_verification`/`paid`** — pakai `STORE_V2` kosong. Data tidak rusak (tanpa migrasi). |
| Kembali ke Stage 2/v44.1 | Publish deploy v45/v44.1 | koleksi Stage 3–4 dibiarkan (tidak mengganggu) |
| Data uji tersisa | hapus manual lewat Console **hanya bila kamu memutuskan** | paket tidak menghapus apa pun |

Tidak ada perubahan Rules, sehingga tidak ada rollback Rules. Firestore Rules usulan = Rules produksi saat ini.

## 7. Yang sengaja TIDAK dilakukan paket ini
Tidak ada deploy, tidak ada perubahan Rules produksi, tidak ada perubahan env Netlify, tidak ada penghapusan data, tidak ada perubahan autentikasi/Firebase config, tidak ada unggah Storage, tidak ada penukaran Points untuk checkout, tidak ada pengiriman berkas digital, tidak ada pembayaran otomatis. Ledger MSFX Points & Rewards Store lama, Game Center, chat, rooms, push, MSFX AI **tidak disentuh** (semua suite regresi lama hijau).
