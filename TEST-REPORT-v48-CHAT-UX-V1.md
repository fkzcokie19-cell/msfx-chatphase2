# TEST REPORT v48 — Chat UX Redesign V1 (audit + hasil regresi)

Tanggal: 16 Okt 2026 · Dasar: v47.1 · **Status: SIAP STAGING — BELUM LAYAK PRODUKSI** (alasan di §1 dan §6).
Legenda: **PASS** = lulus pada bukti yang disebut · **FAIL** · **NOT TESTED** = tidak dapat/tidak sempat diuji · **BLOCKED** = tidak bisa dibangun/diuji karena batasan backend.

## 1. Ringkasan jujur
- Terbukti (di **Chromium**, Firestore **tiruan** di memori, FCM/Netlify **tiruan**): tata letak & perilaku UI, banner sematan, mention (dropdown, UID, fallback, notifikasi dalam-aplikasi), foto, voice note (perangkat mikrofon palsu), composer room & chat pribadi, logika server push mention (fetch tiruan), analisis statis Rules.
- **Tidak terbukti**: perilaku di iPhone Safari / iPhone WebView-APK / Android sungguhan (WebKit & perangkat tidak tersedia di lingkungan ini); papan ketik virtual & safe-area nyata; **Firestore Security Rules dijalankan di emulator (NOT TESTED — unduhan emulator ditolak 403)**; **FCM sungguhan**; Firebase Auth sungguhan; codec voice note lintas perangkat. **Hasil Chromium/desktop tidak boleh dibaca sebagai bukti lolos di iPhone WebView.** Semua tes memakai data fiktif; tidak ada akun/data produksi disentuh.
- Dua hal bergantung pada **persetujuan Founder** (Rules usulan): mention berbasis UID + push mention, dan penegakan server "sematan hanya Founder/Admin". **Saat ini Rules produksi masih mengizinkan MODERATOR menyematkan pesan** (UI v48 menyembunyikan tombol bagi MODERATOR, tetapi itu bukan penegakan).

## 2. Audit sumber (kondisi v47.1 sebelum perubahan)
| Area | Temuan | Keputusan v48 |
|---|---|---|
| Auth | Firebase Auth email+password; Rules mensyaratkan `email_verified`; peran di `profiles/{uid}.role` (FOUNDER/ADMIN/MODERATOR/ANALYST/VIP/MEMBER), `status` active/suspended | Tidak disentuh (0 baris Auth/konfigurasi Firebase berubah di `index.html`) |
| Room | 15 room (`ROOMS`), `rooms/{room}/messages`; room khusus staf; teks ≤4000; foto JPEG base64 <450 rb karakter & voice base64 <400 rb di dokumen Firestore; **tanpa Firebase Storage di room** | Dipertahankan; tidak ada Storage dibuka |
| Pesan pribadi | `conversations/{uidA_uidB}` + `messages` + `blobs` (file ≤500 rb), voice note, blokir, centang kirim/dibaca, forward | Dipertahankan; hanya composer ditata ulang |
| Push | token di `pushTokens`, pengirim = fungsi Netlify `push.js` + service account (env); klien tanpa rahasia FCM | Ditambah `kind:"mention"` di fungsi yang sama; klien tetap tanpa kredensial |
| Mention lama | hanya penyorotan `@kata`; notifikasi dalam-aplikasi mencocokkan nama TANPA spasi di daftar member (nama kembar/bernama spasi ambigu) | Diganti UID (kompatibel mundur); pesan lama tetap tersorot |
| Sematan lama | boolean `pinned` + ikon 📌; tombol untuk `staff()`; **tidak ada banner** | Banner di bawah header; tombol UI hanya Founder/Admin; Rules usulan `admin()` |
| Voice note lama | MediaRecorder, mp4/webm/ogg, base64, maks 45 dtk, UI minim | Mekanisme tidak diubah; UI rekam/pratinjau baru |
| Komponen lain | MSFX AI (tombol melayang desktop), Store, Poin, Hadiah, Game Center, keanggotaan | Tidak diubah (selisih terhadap v47.1 hanya di berkas yang tercantum di `CHANGED-FILES-v48.md`) |

## 3. Audit keamanan (L)
| Pemeriksaan | Hasil | Bukti |
|---|---|---|
| Hanya member terautentikasi membaca/menulis room yang diizinkan | Tidak berubah (Rules produksi md5 `473872ae…` identik) | `chat-rules.test.js`; **emulator NOT TESTED** |
| Hanya peran berwenang yang menyematkan | UI: Founder/Admin saja. **Server: BELUM** — Rules produksi mengizinkan `staff()` (termasuk MODERATOR). Usulan v48: `admin()` + boolean | statis PASS; emulator NOT TESTED |
| UID mention divalidasi | Klien: profil aktif, ≤5, unik, bukan diri sendiri. Server push: UID dibaca dari pesan, profil aktif, pref. Rules usulan: aktif + nama sama profil + ≤5 + unik + bukan diri | `chat-mention.test.py`, `mention-push.test.js`, `chat-rules.test.js`; emulator NOT TESTED |
| Tidak membocorkan daftar member | Dropdown ≤6 item; pencarian jarak jauh awalan + limit 8; tidak membaca `members_private` | `chat-mention.test.py::t_remote` |
| Tidak ada kredensial di frontend | `index.html` & SW tanpa `fcm.googleapis.com`/kunci privat; klien tidak memanggil FCM | `mention-push.test.js`; pemindaian rahasia paket (§7) |
| XSS lewat nama mention | Nama berbahaya tampil sebagai teks; tidak ada atribut/elemen tereksekusi | `chat-mention.test.py::t_render` |
| Tidak melemahkan Auth/Rules/Storage | Tidak ada perubahan; Storage tidak dibuka | selisih berkas |
| Tanpa penghapusan data / migrasi massal | Benar; skema hanya field opsional; rencana rollback di `DEPLOY-v48-CHAT-UX-STAGING.md` | `DATA-SCHEMA-v48-CHAT.md` |
| Penyalahgunaan push (spoof pengirim/penerima/ulang) | Server menolak pengirim bukan pemilik pesan (403), pesan >10 mnt (403), pengirim tak aktif (403), kind/room/mid tak valid (400), duplikat (200 "duplicate"); penerima tidak pernah dari klien | `mention-push.test.js` (25 kasus) |

## 4. Regresi (daftar M) — PASS / FAIL / NOT TESTED / BLOCKED
| # | Butir | Status | Catatan & bukti |
|---|---|---|---|
| 1 | Login | **PASS (Chromium, Auth tiruan) · NOT TESTED (Firebase Auth sungguhan)** | Kode Auth tidak diubah; sesi uji dimulai dari stub |
| 2 | Room & pesan tampil | **PASS** | `chat-ui` (113) — Firestore tiruan |
| 3 | Kirim/terima | **PASS** (listener realtime tiruan) · NOT TESTED (Firestore nyata) | `chat-ui`, `chat-mention`, `chat-media` |
| 4 | Nama/avatar/peran/jam di semua jenis bubble | **PASS** | `chat-ui::t_layout` (teks, panjang, foto, voice, balasan, mention, tanpa spasi, lama) |
| 5 | Pin/unpin Founder/Admin; member ditolak | **PASS di UI/klien · BLOCKED/NOT TESTED di server** | Server baru menolak MODERATOR setelah Rules usulan terpasang; usulan hanya teruji statis |
| 6 | Lompat ke pesan tersemat (termasuk pesan lama / dihapus) | **PASS** | `chat-ui::t_pin_old`, `t_pin` |
| 7 | Mention `@`, autocomplete, pilih, kirim | **PASS** | `chat-mention::t_dropdown/t_send/t_touch` |
| 8 | Banyak mention | **PASS** (2 dan 5; 6 dibatasi dengan pemberitahuan) | `t_send` |
| 9 | Validasi UID & nama mirip | **PASS klien/server-mock/statis · emulator NOT TESTED** | UID dari pilihan, nama kembar tanpa pilihan tidak menebak |
| 10 | Notifikasi mention | **PASS** dalam-aplikasi & logika server (FCM tiruan) · **NOT TESTED** pengiriman FCM nyata | tanpa duplikat; balasan+mention = satu notifikasi |
| 11 | Foto/video/dokumen/keterangan/progres | **PASS foto + keterangan + galat + coba lagi · BLOCKED video & dokumen di room · progres persen tidak tersedia** | Room tanpa Storage; chat pribadi (dokumen/gambar lama) tidak diubah |
| 12 | Voice: izin, rekam, kirim, putar | **PASS (Chromium, mikrofon palsu) · NOT TESTED iPhone/Android nyata** | `chat-media::t_voice*`; jalur UA iOS hanya simulasi UA di Chromium |
| 13 | Scroll, ganti room, papan ketik, safe area, responsif | **PASS scroll/ganti room/responsif (390, 320, 1280 px) · NOT TESTED papan ketik virtual & safe-area nyata** | Safe-area ditangani padding root lama (tidak diubah) |
| 14 | Auth/Firestore/FCM/chat pribadi/data lama | **PASS** komposer DM + pesan lama tetap tampil & kirim teks DM · **NOT TESTED** layanan nyata | `chat-media::t_dm` |
| 15 | MSFX AI/Store/Poin/Hadiah/keanggotaan/Game Center tanpa regresi | **PASS** pada suite lama (tiruan/Chromium) | lihat §7 |

## 5. Cacat yang ditemukan pengujian & sudah diperbaiki
(1) mention akun nonaktif pecah vertikal karena bentrok class CSS global `.off` (kini `.at.gone`; sebelumnya `.at.me`→`.at.self`); (2) "Coba lagi" pada voice note gagal-kirim adalah tombol mati; (3) tombol melayang MSFX AI desktop menutupi "Batal" pratinjau foto; (4) urutan DOM composer chat pribadi tidak sama dengan urutan visual. Semuanya kini dijaga tes + tes mutasi.

## 6. Belum selesai / batasan (jangan diklaim selesai)
| Item | Status | Sebab & opsi |
|---|---|---|
| Video & dokumen di room (menu lampiran) | **BLOCKED** | Room menyimpan media di dokumen Firestore (batas ukuran) dan Rules room hanya mengizinkan JPEG & voice; tidak ada Storage di room. Opsi: (a) Storage + Rules + CORS khusus room (butuh persetujuan), (b) memakai pola blob chat pribadi. Tidak ada tombol palsu. |
| Stiker | Tidak dibuat | Tidak ada tempat penyimpanan aset yang aman; emoji (reaksi/DM) tetap |
| Kategori/filter sebagai metadata (J) | Tidak dibuat (berisiko) | Opsi: field `cat` opsional pada pesan + filter klien (butuh Rules `hasOnly`); atau filter berbasis `tag` yang sudah ada. Tidak membuat 7 room baru. |
| Persentase unggah | Tidak tersedia | Base64 via Firestore tanpa progres byte; ditampilkan status nyata (Mengompres/Mengirim/Menunggu koneksi) |
| Gelombang langsung saat merekam di iOS | Dimatikan | `AnalyserNode` belum teruji di iPhone; hanya penanda rekam + timer |
| Push mention sebelum Rules terpasang | Tidak terkirim | Server butuh field `mentions`; notifikasi dalam-aplikasi tetap |
| Mention mengabaikan "mute room" | Keputusan | Pref `mention`/`push` yang berlaku |
| Aksi pesan di layar sentuh | Perubahan perilaku | Ketuk bubble untuk memunculkan aksi |
| Hak sematkan MODERATOR | Berubah bila Rules dipasang | Keputusan Founder |
| Uji perangkat nyata, emulator Rules, FCM nyata, Firebase Auth nyata | **NOT TESTED** | Lihat `DEPLOY-v48-CHAT-UX-STAGING.md` §3–4 |

## 7. Hasil suite otomatis
Dijalankan: `MSFX_V46_DIR=<basis v46> python3 tests/run-regression.py --jobs 2`, pada pohon final, tanpa ada berkas yang diubah selama berjalan (`index.html`, `push.js`, `firebase-messaging-sw.js`, `firestore.rules` diperiksa md5-nya sebelum & sesudah).

**TOTAL: 37 berkas tes dijalankan, 2868 kasus lulus, 0 berkas gagal.** Empat tes emulator Rules (`chat-rules`, `gc-rules`, `storage-rules`, `store-rules` `.emulator.test.js`) **TIDAK DIJALANKAN — NOT TESTED** (butuh Firebase emulator + Java; unduhan emulator ditolak 403 di lingkungan ini).

| Tes baru v48 | Kasus | Cakupan |
|---|---|---|
| `chat-ui.test.py` | 113 | tata letak bubble/jam/tanggal/grup, header, composer, aksi, banner sematan, hak sematkan di UI, navigasi (Chromium, Firestore tiruan) |
| `chat-mention.test.py` | 104 | dropdown, UID, banyak mention, nama kembar, fallback Rules lama, render/XSS, notifikasi dalam-aplikasi, layar sentuh |
| `chat-media.test.py` | 105 | foto (rasio, keterangan, galat, coba lagi), voice note (mikrofon palsu, galat, coba lagi), menu lampiran, composer chat pribadi |
| `mention-push.test.js` | 25 | server push mention dengan fetch/Firebase/FCM tiruan (otorisasi, penerima, preferensi, duplikat, TTL, batas 5) |
| `chat-rules.test.js` | 29 | statis: Rules produksi identik, selisih usulan, pagar, klien sejalan, mutasi penganalisis |
| `chat-rules.emulator.test.js` | – | **NOT TESTED** (belum pernah dijalankan) |

**Uji mutasi** (`python3 tests/chat-mutation.py`): 26 cacat sengaja disisipkan satu per satu ke salinan `index.html`/`push.js`; **26/26 tertangkap** oleh tes (jam bubble, badge peran, pemisah tanggal, posisi lampiran, banner sematan, hak sematkan, sematan lama, UID mention, dropdown diri-sendiri/nonaktif, fallback Rules, XSS nama, class `.off`, notifikasi ganda, push room/mention, mikrofon tidak dilepas, "Coba lagi" mati, item palsu "Video", tombol AI menutupi pratinjau, dan 6 cacat otorisasi/penerima di `push.js`). Catatan kejujuran: satu mutasi (posisi lampiran) pada percobaan pertama "lolos" karena **mutasinya salah rancang** (aturan `order` dipasang pada tombol padahal item flex adalah pembungkus `.attw`); mutasi diperbaiki dan kini tertangkap — bukan kelemahan tes.

**Catatan jalannya regresi:** pada satu putaran sebelumnya `staging-bundle.test.js` gagal pada butir "project sumber tidak berubah" karena saya menulis berkas dokumen di folder proyek saat tes berjalan (tes membandingkan daftar berkas sebelum/sesudah), dan `store-pay-ui.test.py` kehabisan waktu (30 dtk) saat CPU penuh (mesin 2 inti, 3 proses paralel). Keduanya lulus bila dijalankan sendiri (39/39 dan 280/280) dan lulus pada putaran bersih terakhir di atas. Itu artefak lingkungan, bukan cacat kode — tetapi menunjukkan bahwa tes UI Chromium peka terhadap beban CPU (jalankan dengan `--jobs 1` atau `2` pada mesin kecil).

**Batas bukti:** semua angka di atas = Chromium + Firestore/FCM/Auth **tiruan** + mikrofon palsu. Bukan uji Firebase produksi, bukan iPhone/WebView/Android nyata.

## 8. Screenshot
`tests/chat/shots/*.png` (21 gambar; dibuat ulang dengan `python3 tests/chat/make-shots.py`, tanpa pageerror/console.error) — Chromium (ponsel 390×844 @2x, 320×568, desktop 1280×800; gelap & terang), data fiktif: room (gelap/terang, ponsel/desktop, 320 px), banner sematan (multi-sematan, alat Founder), dropdown mention & mention terpilih, menu lampiran, composer teks panjang, pratinjau foto, rekam & pratinjau voice note, composer chat pribadi. **Bukan** tangkapan iPhone/WebView/APK nyata.

## 9. Sidik berkas kunci
`firestore.rules` (produksi, TIDAK berubah) md5 `473872ae39312e186c0411aa811cb7ab` · `firestore-rules-v48-USULAN.txt` (usulan, belum dipasang) md5 `994c1118bb40a81a212d04013cd96e5b`.
