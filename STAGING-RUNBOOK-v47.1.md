# STAGING RUNBOOK v47.1 — MSFX Store 2.0 (Stage 4) pada lingkungan nyata yang TERISOLASI

**Dokumen ini adalah prosedur untuk kamu (Founder/operator). Saya tidak menjalankan satu pun langkah di Firebase, Netlify, bank, atau perangkat nyata.** Semua perintah di bawah belum pernah dijalankan terhadap layanan nyata; yang sudah diuji hanya alatnya (terhadap Firestore/Netlify **tiruan**) — lihat `STAGING-VALIDATION-REPORT-v47.1.md`.

**Aturan keras selama staging**
- Jangan menyentuh proyek Firebase produksi `msfx-community`, situs Netlify produksi, Firestore Rules produksi, atau variabel lingkungan produksi.
- Jangan menyalakan `STORE_V2` untuk member (di staging pun: biarkan **kosong**; hanya FOUNDER/ADMIN uji yang masuk).
- Jangan memakai rekening/transaksi nyata untuk data uji. Rekening di staging = **rekening uji** yang kamu karang (mis. `0000000000 a.n. UJI STAGING`). Jangan mentransfer uang sungguhan pada fase staging; bukti = tangkapan layar rekaan.
- Jangan memublikasikan Storage Rules (Store tidak memakai Storage untuk bukti; `STORE_UPLOAD` tetap kosong).

---
## A. Yang harus disiapkan (sekali)
| # | Item | Catatan |
|---|---|---|
| A1 | **Proyek Firebase STAGING baru** (id berbeda dari `msfx-community`) | Auth: aktifkan Email/Password. **Authorized domains**: tambahkan domain situs Netlify staging. Firestore: mode produksi (default tolak). Storage: **jangan** diaktifkan. Cloud Messaging: buat pasangan kunci Web Push (VAPID) **proyek staging**. |
| A2 | **Service account** proyek staging (JSON) | Hanya untuk env situs staging dan alat migrasi. Jangan tempel di chat/berkas. |
| A3 | **Situs Netlify STAGING terpisah** | Fungsi terjadwal hanya berjalan pada deploy yang **dipublikasikan sebagai produksi** situs itu (bukan deploy preview/branch). Jadi staging = situs sendiri yang di-deploy dengan `--prod`. |
| A4 | **4 akun uji** (email asli yang bisa kamu verifikasi): Founder, Admin, Member A, Member B | Backend menolak akun yang email-nya belum terverifikasi. Atur peran lewat dokumen `profiles/{uid}.role` di Console **staging** (`FOUNDER` / `ADMIN` / `MEMBER`). |
| A5 | Perangkat nyata | 1 iPhone (Safari), 1 iPhone + aplikasi WebView/APK-mu bila ada, 1 Android (Chrome), 1 Android WebView/APK. |

## B. Bangun bundel staging (di komputer kamu)
```bash
cp tools/staging-firebase.example.json staging-firebase.json     # isi dengan nilai proyek STAGING (Firebase Console > Project settings > Your apps > Web app; Cloud Messaging > Web Push)
node tools/make-staging-bundle.js --src . --out ../msfx-staging --config staging-firebase.json
```
Alat menolak bila config kosong/contoh, bila ada nilai yang sama dengan produksi, atau bila setelah penggantian masih ada pengenal produksi; ia memasang **penjaga runtime** (fungsi menolak service account yang `project_id`-nya bukan proyek staging). Periksa `../msfx-staging/STAGING-MANIFEST.json` (`stagingProject`, `replacements`) dan buka `index.html` hasilnya: judul `[STAGING]`, pita kuning "STAGING".

## C. Deploy ke situs STAGING (kamu yang menjalankan)
1. Netlify → situs staging → Environment variables: `FIREBASE_SERVICE_ACCOUNT` = JSON service account **staging**. `STORE_V2`, `STORE_UPLOAD` **kosong**. (`NODE_VERSION=20` sudah di `netlify.toml`.)
2. `netlify deploy --prod --dir ../msfx-staging --site <ID-SITUS-STAGING>` (pastikan `--site` benar; **bukan** situs produksi).
3. `https://<staging>/deploy-check.html` hijau; `https://<staging>/version.json` memuat `"staging":true`; Netlify → Functions: `store-expire` tampil sebagai **Scheduled** `*/15 * * * *`.
4. Pasang Rules **hanya di proyek staging** bila ingin menguji Rules: `firestore-rules-v47-USULAN.txt` (isinya = Rules produksi sekarang).

## D. Skenario uji (catat PASS/FAIL + bukti untuk masing-masing)
### D1. Firestore Rules (emulator) — status saat ini: NOT TESTED
```bash
npm i -D @firebase/rules-unit-testing firebase firebase-tools          # mesin dengan Java 11+
npx firebase emulators:exec --only firestore --project msfx-rules-test "node tests/store-rules.emulator.test.js"
npx firebase emulators:exec --only firestore --project msfx-rules-test "node tests/gc-rules.emulator.test.js"
```
Harus lulus semua. Analisis statis (`node tests/store-rules.test.js`) hanya pelengkap, **bukan** pengganti emulator.

### D2. Penjadwal `store-expire` (Netlify nyata)
| # | Langkah | Hasil yang diharapkan |
|---|---|---|
| D2.1 | Functions → `store-expire` → **Run now** | Log fungsi memuat baris `store-expire {"scanned":N,"expired":M,…}`; status 200. (Catatan: bila badan "Run now" tidak memuat `next_run`, `storeMeta/sweep` **tidak** terisi — andalkan log.) |
| D2.2 | Tunggu satu siklus alami (≤15 menit) | Log berulang tiap 15 menit; Console staging: `storeMeta/sweep.at` terbarui; layar admin Pesanan menampilkan "terakhir berjalan". |
| D2.3 | Kedaluwarsa: buat pesanan uji (Member A) lalu di Console staging ubah `dueAt` pesanan **uji itu** ke masa lalu | ≤15 menit: status `expired`, `stockRestored:true`, stok produk kembali tepat sebanyak yang ditahan, `adminAudit` `store.order.expire`. Jalankan **Run now** dua kali berturut-turut: stok **tidak** bertambah lagi (idempoten). |
| D2.4 | Pesanan dengan bukti menunggu verifikasi dan `dueAt` lampau | **Tidak** dikedaluwarsakan. |
| D2.5 | Autentikasi endpoint | Fungsi terjadwal **tidak dapat dipanggil lewat URL** (dokumentasi Netlify); coba `curl -i https://<staging>/.netlify/functions/store-expire` → harus bukan 200 berisi hasil sapuan. Fungsi sendiri tidak punya kunci rahasia: ia idempoten dan hanya memproses pesanan yang memang jatuh tempo. |

### D3. Otorisasi (token Firebase nyata)
Ambil token dari konsol peramban halaman staging yang sedang login: `await window.MSFX_STX.token()`.
| # | Penguji → aksi | Diharapkan |
|---|---|---|
| D3.1 | tanpa token → semua aksi | 401 |
| D3.2 | Member biasa → `adminOrders`, `adminPayApprove`, `adminPayCfgSave`, `adminShipCfgSave`, `adminProof` | 403 `admin_only` / `founder_only` |
| D3.3 | Admin → `adminPayCfgSave` | 403 (hanya FOUNDER); Admin → verifikasi/tolak/batal/ongkir: berhasil |
| D3.4 | Admin yang peran profilnya diturunkan di Console | segera 403 (peran dibaca segar, tanpa cache) |
| D3.5 | Member B → `order`/`proof`/`orderCancel`/`proofSubmit` pada id pesanan Member A | 404 `not_found` (bukan 403, agar id tidak bocor) |
| D3.6 | Akun email belum terverifikasi | ditolak |

### D4. Kerahasiaan bukti & ukuran
| # | Langkah | Diharapkan |
|---|---|---|
| D4.1 | Member B memanggil `proof` untuk bukti Member A | 404 |
| D4.2 | Daftar `orders`, `adminOrders`, `order` | tidak memuat isi gambar (hanya metadata) |
| D4.3 | Respons API | header `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` |
| D4.4 | Unggah gambar > 12 MB dari UI | ditolak di perangkat dengan pesan jelas |
| D4.5 | Panggil `proofSubmit` langsung (dengan token) memakai JPEG sah > 450 KB, lalu memakai badan permintaan > 660.000 byte | JPEG > 450 KB: 400 `bad_input` (field `image`, "Ukuran gambar terlalu besar"); badan > 660.000 byte: 413 `too_large` |
| D4.6 | Unggah berkas yang bukan gambar bernama `.jpg` | ditolak (isi dicek, bukan nama) |

### D5. Alur transfer BCA (manual) — rekening **uji**
1. Founder mengisi rekening uji + tarif ongkir di layar admin. 2. Member A memesan produk digital dan produk fisik → stok berkurang sebanyak pesanan, rekening uji + hitung mundur tampil. 3. Member A mengunggah bukti → status **Menunggu Verifikasi** (bukan "Dibayar"). 4. Admin **Setujui** (isi jumlah diterima) → Dibayar, entitlement `pending`, audit tercatat. 5. Pesanan lain: Admin **Tolak** dengan alasan → Member A melihat alasan, unggah ulang → Menunggu Verifikasi lagi. 6. Pesanan lain: kedaluwarsa (D2.3). 7. Pesanan lain: Member A **Batalkan** → stok kembali tepat sekali.

**Uji balapan (pembatalan bersamaan dengan verifikasi)** — pakai dua tab/perangkat, tekan hampir bersamaan, ulangi ≥ 5 kali dengan pesanan baru tiap kali:
| Balapan | Tab 1 | Tab 2 | Hasil akhir yang diharapkan |
|---|---|---|---|
| B1 | Member A: **Batalkan** (pesanan menunggu pembayaran) | Member A (tab/HP lain): **Kirim Bukti** | tepat satu menang; bila batal menang → bukti terlambat ditandai untuk admin (pesanan bisa dibuka kembali oleh admin), bila bukti menang → pesanan Menunggu Verifikasi dan tombol Batalkan hilang; stok ditahan **tepat sekali** atau dikembalikan **tepat sekali** |
| B2 | Admin 1: **Setujui** | Admin 2: **Batalkan** (pesanan Menunggu Verifikasi) | satu status akhir konsisten (Dibayar atau Dibatalkan), yang kalah menerima galat `bad_transition` (409); stok tidak ganda; satu entri audit untuk yang menang |
| B3 | Sapuan kedaluwarsa (Run now) | Member A: **Kirim Bukti** pada pesanan yang tenggatnya baru lewat | tepat satu menang; bukti terlambat tidak hilang; stok tidak ganda |
| B4 | Admin: **Tolak** | Member A: **Batalkan** | satu status akhir, stok kembali tepat sekali |
Setelah tiap balapan: bandingkan `storeCatalog/{pid}.stock` dengan (stok awal − pesanan yang masih menahan) dan periksa `stockRestored` hanya `true` pada pesanan yang ditutup. (Logika ini sudah diuji dengan penghalang kebersamaan pada Firestore **tiruan**; D5 membuktikan perilaku pada Firestore nyata.)

**Yang TIDAK terbukti oleh langkah ini:** integrasi bank. Tidak ada koneksi ke bank; verifikasi = manusia mencocokkan bukti dengan mutasi rekening. Simulasi yang berhasil bukan bukti integrasi bank.

### D6. Perangkat nyata (wajib sebelum produksi) — status saat ini: NOT TESTED
Buka `https://<staging>/device-probe.html` di setiap perangkat → **1. Jalankan pemeriksaan otomatis** → **2. Pilih foto** (satu foto kamera, satu tangkapan layar, satu foto HEIC/Live bila ada) → **3. Salin hasil** → tempel ke catatan uji. Lalu jalankan di aplikasi:
| # | iPhone Safari | iOS WebView/APK | Android Chrome | Android WebView/APK |
|---|---|---|---|---|
| keranjang → checkout fisik (papan ketik tidak menutup tombol, alamat tidak terpotong) | ☐ | ☐ | ☐ | ☐ |
| pilih foto (galeri **dan** kamera) → pratinjau → Kirim → "Menunggu Verifikasi" | ☐ | ☐ | ☐ | ☐ |
| foto kamera besar (≥12 MP) tidak membuat tab memuat ulang / macet | ☐ | ☐ | ☐ | ☐ |
| HEIC: dikonversi OS ke JPEG, **atau** pesan "Hanya gambar JPEG, PNG, atau WebP" muncul (bukan layar putih) | ☐ | ☐ | – | – |
| pindah tab (Chats/Stories/Members/Profile) lalu kembali ke Store | ☐ | ☐ | ☐ | ☐ |
| gestur geser-kembali / tombol Back perangkat: detail pesanan → daftar → beranda Store, tidak keluar aplikasi (lulus di Chromium; perangkat nyata belum diuji — R8) | ☐ | ☐ | ☐ | ☐ |
| rotasi layar saat mengisi form / mengunggah | ☐ | ☐ | ☐ | ☐ |
| area aman (notch/home bar) tidak menutup tombol "Kirim Bukti Transfer" | ☐ | ☐ | – | – |
| WebView: pemilih berkas terbuka (Android WebView membutuhkan `onShowFileChooser` pada aplikasi pembungkus; iOS WebView butuh izin kamera/foto pada `Info.plist`) | – | ☐ | – | ☐ |
Bukti: tangkapan layar tiap baris + hasil probe. Satu baris gagal = **NO-GO** sampai ditelusuri.

### D7. Pesanan v46 lama
Lihat bagian F di bawah.

## E. Rollback (yang sudah diperiksa; lihat laporan §Rollback)
| Situasi | Tindakan | Catatan terverifikasi |
|---|---|---|
| Store bermasalah setelah dibuka | kosongkan `STORE_V2` → deploy ulang | Member kembali melihat "Store belum dibuka"; admin tetap bisa memverifikasi/membatalkan. **Ini rollback yang aman setelah ada pembayaran nyata.** |
| Bug di kode v47.1 sebelum ada pembayaran nyata | Netlify → Deploys → publikasikan deploy sebelumnya | Fungsi `store-expire` & jadwalnya hilang bersama kode v46. Data tidak rusak. Pesanan `pending_payment` v47 dapat dibatalkan oleh v46 (stok kembali); status Stage 4 (`awaiting_verification`, `paid`, `rejected`…) tampil mentah dan **tidak bisa diproses** v46. |
| Setelah rollback ke v46 lalu maju lagi ke v47.1 | deploy v47.1 | Tidak ada stok ganda; tenggat basi dibersihkan oleh sapuan; pesanan yang dibuat v46 selama rollback = "warisan" → jalankan alat §F. |
| Rollback setelah ada pesanan `awaiting_verification`/`paid` | **jangan rollback kode** | v46 tidak punya verifikasi/penolakan; uang bisa tertahan tanpa alat admin. Pakai `STORE_V2` kosong. |

## F. Pesanan v46 lama (`pending_payment` tanpa `dueAt`/`payTo`)
Perilaku v47.1 (diuji): tidak kedaluwarsa otomatis; menahan stok; **unggah bukti ditolak server (409 `legacy_order`)**; UI menampilkan "Pesanan lama — jangan mentransfer — batalkan lalu pesan ulang"; ikut dihitung pada batas 5 pesanan menunggu per pembeli; dapat dibatalkan pembeli/admin (stok kembali sekali).
Prosedur (SEBELUM `STORE_V2` dibuka; kamu yang menjalankan):
```bash
FIREBASE_SERVICE_ACCOUNT=$(cat /aman/sa-<proyek>.json); export FIREBASE_SERVICE_ACCOUNT   # service account milik proyek TUJUAN (jangan ditempel ke chat)
# 1) Lihat (baca-saja). Staging: arahkan --lib ke pohon bundel staging.
node tools/store-legacy-orders.js report --project <id-staging> --lib ../msfx-staging/netlify/lib
node tools/store-legacy-orders.js report --project msfx-community          # produksi: HANYA membaca; jalankan atas keputusanmu
# 2) Simulasi pembatalan (tidak menulis)
node tools/store-legacy-orders.js cancel --project msfx-community
# 3) Eksekusi — hanya setelah persetujuan eksplisit Founder. Pengaman: produksi menolak tanpa variabel ini.
MSFX_ALLOW_PROD_WRITE=YA-FOUNDER-SUDAH-MENYETUJUI node tools/store-legacy-orders.js cancel --project msfx-community --apply
# 4) Ulangi report: harus "warisan v46: 0".
```
Alat: tidak menghapus dokumen; membatalkan lewat jalur yang sama dengan pembatalan admin (stok kembali dalam transaksi yang sama, idempoten, audit `store.order.cancel` oleh `system:migrasi-v47`); melewati pesanan yang ternyata punya jejak pembayaran (ditandai untuk pemeriksaan manual); menyamarkan uid/nama pada laporan; `--only`, `--limit`, `--json`. Pembeli yang pesanannya dibatalkan melihat alasan "Migrasi v47 …" dan dapat memesan ulang dengan alur baru.
**Keputusan yang perlu kamu ambil:** pesanan warisan *dimigrasikan* (diberi rekening/tenggat) **tidak** disediakan — ongkir finalnya tidak dapat ditentukan otomatis dan pembeli belum pernah diberi rekening, jadi pembatalan + pesan ulang adalah satu-satunya jalur yang aman.

## G. Go / No-Go sebelum meminta persetujuan produksi
- [ ] D1 emulator lulus (Firestore + Store + Storage bila relevan)
- [ ] D2.1–D2.4 lulus di Netlify nyata (log + `sweep.at`)
- [ ] D3–D4 lulus dengan token nyata
- [ ] D5 lulus lengkap; stok akhir = stok awal − pesanan yang masih menahan
- [ ] D6 lulus di **keempat** kelas perangkat
- [ ] Alat §F `report` produksi dijalankan dan hasilnya (jumlah warisan) kamu setujui penanganannya
- [ ] Tidak ada galat tak terduga di log fungsi staging selama ≥ 24 jam (termasuk ≥ 90 siklus jadwal)
Semua ☐ terisi → kirim hasil ke saya untuk laporan akhir dan **barulah** minta persetujuan produksi. Sampai itu, **tidak ada deploy produksi, tidak ada perubahan Rules produksi, `STORE_V2` tetap kosong.**
