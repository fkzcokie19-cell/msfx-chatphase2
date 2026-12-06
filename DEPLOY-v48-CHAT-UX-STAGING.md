# DEPLOY v48 — Chat UX V1: panduan STAGING & ROLLBACK

**Status: belum ada deploy apa pun.** Paket ini siap untuk STAGING. Produksi, Rules produksi, dan flag fitur menunggu persetujuan Founder.

## 0. Yang TIDAK dilakukan oleh paket ini
- Tidak deploy ke Netlify; tidak mengubah Firebase Rules produksi (`firestore.rules` identik v44); tidak mengubah konfigurasi Firebase/Auth; tidak menghapus/memigrasi data; tidak menyalakan `STORE_V2` atau flag lain; tidak ada kredensial baru di frontend.
- Kunci/service account TIDAK ada di paket. Push memakai variabel lingkungan `FIREBASE_SERVICE_ACCOUNT` yang sudah ada di Netlify.

## 1. Cadangan / titik pulih
- Titik pulih = ZIP v47.1 yang sudah Anda terima: `MSFX-v47.1-STORE2-STAGING-VALIDATION.zip` (md5 `238eb86b55cf1662367955ddfab0bcd6`). Verifikasi: `md5sum <berkas>`.
- Sebelum staging/produksi: simpan juga (a) ekspor Rules yang sedang aktif dari Firebase Console (Firestore → Rules → salin teks), (b) tag/rilis Netlify yang sedang aktif (Netlify → Deploys → rilis terakhir; "Publish deploy" pada rilis lama = rollback satu klik).
- Cadangan kerja (hanya di workspace Claude, sementara): `CHECKPOINT-v47.1-sebelum-chat-ux.zip`.

## 2. Konfigurasi tambahan yang dibutuhkan
| # | Kebutuhan | Wajib? | Catatan |
|---|---|---|---|
| 1 | Publikasi `firestore-rules-v48-USULAN.txt` ke Firestore (**staging dahulu**) | Wajib untuk mention UID & penegakan "sematan hanya Founder/Admin" di server | **Keputusan Founder.** Mencabut hak sematkan MODERATOR (di Rules produksi sekarang MODERATOR boleh). Tanpa ini: mention jatuh ke bentuk lama, push mention tidak terkirim, pembatasan sematan hanya di tampilan. |
| 2 | Deploy fungsi `netlify/functions/push.js` (ikut dalam deploy situs) | Wajib untuk push mention | Memakai env `FIREBASE_SERVICE_ACCOUNT` yang sudah ada. Tidak ada env baru. Klien v48 + push.js lama: permintaan `mention` dijawab 400 (tanpa efek samping, tidak dicoba ulang). |
| 3 | Indeks Firestore | Tidak ada | Semua kueri baru memakai indeks satu-field otomatis. |
| 4 | Firebase Storage / CORS / Rules Storage | Tidak ada | Room tetap tanpa Storage (lihat batasan: video/dokumen di room tidak tersedia). |
| 5 | Service worker | Otomatis | `firebase-messaging-sw.js` baru aktif saat peramban memperbarui SW (skipWaiting). |

## 3. Staging (langkah)
1. Pakai situs Netlify + proyek Firebase STAGING terpisah (lihat `STAGING-RUNBOOK-v47.1.md` dan `tools/make-staging-bundle.js`; konfigurasi Firebase staging hanya di salinan bundel). **Jangan** arahkan ke proyek produksi `msfx-community`.
2. Jalankan emulator Rules di komputer Anda: `npm i -D @firebase/rules-unit-testing firebase firebase-tools` lalu `npx firebase emulators:exec --only firestore --project msfx-rules-test "node tests/chat-rules.emulator.test.js"` (dua set Rules dibandingkan; **belum pernah dijalankan** — jangan dikutip lulus sebelum dijalankan).
3. Publikasikan Rules usulan ke proyek STAGING saja; deploy situs ke staging.
4. Jalankan checklist perangkat (bagian 4) dengan akun uji staging (bukan akun/data produksi). Jangan uji destruktif di data produksi.
5. Bila semua lulus dan Founder menyetujui: ulangi urutan yang sama untuk produksi — Rules dahulu (kompatibel mundur untuk klien lama: field baru opsional), lalu deploy situs.

## 4. Checklist perangkat (BELUM DIUJI di perangkat nyata — isi saat staging)
Perangkat: iPhone Safari · iPhone WebView/APK (bila ada) · Android Chrome · desktop (Chrome/Safari).

| Uji | iPhone Safari | iPhone WebView | Android | Desktop |
|---|---|---|---|---|
| Masuk, room terbuka, kirim/terima teks | ☐ | ☐ | ☐ | ☐ |
| Header ringkas, avatar/nama/badge/jam di semua jenis bubble, pemisah tanggal | ☐ | ☐ | ☐ | ☐ |
| Safe area (notch/home indicator): composer & banner tidak tertutup | ☐ | ☐ | ☐ | – |
| Papan ketik: composer tidak tertutup; input panjang (multi-baris) rapi | ☐ | ☐ | ☐ | – |
| Banner sematan: tampil, ketuk melompat, sematan lama termuat, Founder/Admin bisa sematkan/lepas, MODERATOR/Member ditolak server | ☐ | ☐ | ☐ | ☐ |
| Mention: dropdown, pilih, kirim, tampil, ketuk profil, nama kembar | ☐ | ☐ | ☐ | ☐ |
| Notifikasi mention: dalam-aplikasi + push FCM (aplikasi di latar belakang), ketuk → room + pesan, tidak dobel | ☐ | ☐ | ☐ | ☐ |
| Foto: pilih galeri, kamera (ponsel), keterangan, rasio, gagal kirim → coba lagi | ☐ | ☐ | ☐ | ☐ |
| Voice note: izin mikrofon, rekam, pratinjau, putar, hapus, kirim, putar di perangkat penerima (codec lintas perangkat!) | ☐ | ☐ | ☐ | ☐ |
| Tombol Back/gestur geser-kembali: menutup room → daftar; tanpa keluar aplikasi | ☐ | ☐ | ☐ | – |
| Pindah room, muat pesan lama, offline/online | ☐ | ☐ | ☐ | ☐ |
| Tema gelap & terang | ☐ | ☐ | ☐ | ☐ |
| Regresi: MSFX AI, Store, Poin, Hadiah, Game Center, keanggotaan, push lama, chat pribadi, DM voice/file | ☐ | ☐ | ☐ | ☐ |

## 5. Rollback
**Klien (situs):** Netlify → Deploys → publikasikan rilis sebelumnya, atau deploy ulang ZIP v47.1. Data v48 aman dibaca klien lama (field `mentions`/`mnames` diabaikan; teks `@Nama` tetap tampil; `pinned` sudah dikenal).
**Rules:** publikasikan ulang teks Rules yang Anda ekspor (atau `firestore.rules` v44 dari paket ini). Pesan yang sudah memuat `mentions` tetap bisa dibaca; hanya pembuatan pesan baru dengan field itu yang ditolak (klien v48 otomatis turun ke bentuk lama; klien v47.1 tidak pernah mengirimnya).
**push.js:** ikut rollback situs. Klien v48 dengan push.js lama: `kind:"mention"` → 400, notifikasi dalam-aplikasi tetap.
**Fitur individual tanpa rollback penuh:** tidak ada flag global baru (sengaja: "jangan menyalakan flag fitur global"). Mention otomatis turun ke bentuk lama bila Rules menolak; fitur lain murni klien.

## 6. Batasan yang diketahui (jangan disebut "selesai")
Lihat `TEST-REPORT-v48-CHAT-UX-V1.md` §6: video & dokumen di room (BLOCKED: tanpa Storage & Rules membatasi), stiker (tidak ada), kategori/filter (hanya opsi), gelombang langsung di iOS (dimatikan, belum teruji), persentase unggah (tidak tersedia), uji perangkat nyata/emulator/FCM nyata (NOT TESTED).
