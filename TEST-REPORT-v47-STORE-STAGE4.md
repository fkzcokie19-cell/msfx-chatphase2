# TEST REPORT v47 — MSFX Store 2.0 Stage 4 (transfer manual BCA, verifikasi pembayaran, penyelesaian pesanan)

Tanggal uji: 16 Okt 2026 (WIB). Lingkungan: kontainer pengembangan (Node 22, Chromium + Playwright). **Tidak ada pengujian pada Firebase, Firestore, Netlify, Storage, bank, atau perangkat sungguhan.** Semua yang tertulis PASS di bawah adalah **tes tiruan (mock) atau statis** dan **TIDAK boleh dibaca sebagai tes Firebase/Netlify produksi.**

## 0. Jenis tes (agar tidak salah baca)
| Jenis | Arti | Contoh |
|---|---|---|
| **MOCK-BACKEND** | handler asli `netlify/functions/store.js` + `netlify/lib/st-*.js` dijalankan di Node terhadap **Firestore REST & identitytoolkit TIRUAN** (`tests/helpers/st-env.js`; transaksi tiruan meniru prakondisi, ketidakcocokan versi → `ABORTED` → ulang) | `store-pay.test.js`, `store-orders.test.js`, `store-backend.test.js` |
| **MOCK-BROWSER** | Chromium sungguhan menjalankan modul Store **asli**; Firebase klien **dipalsukan** (`fbstub.py`); backend = handler asli di atas dengan Firestore tiruan (`st-e2e-server.js`) | `store-pay-ui.test.py`, `store-shop-ui.test.py`, `store-ui.test.py` |
| **STATIS** | membaca berkas/regex/struktur; tidak menjalankan Rules | `storage-rules.test.js`, `gc-rules.test.js`, `deploy-structure.test.py` |
| **MUTASI** | merusak kode satu per satu pada salinan dan memastikan tes **gagal** | `store-mutation*.py` |
| **EMULATOR** | Firebase emulator | **TIDAK DIJALANKAN** (lihat §4) |
| **NYATA** | Firebase/Netlify/perangkat sungguhan | **TIDAK ADA** |

## 1. Hasil ringkas
| Kelompok | Jenis | PASS | FAIL |
|---|---|---|---|
| `store-pay.test.js` (Stage 4 backend) | MOCK-BACKEND | **54** | 0 |
| `store-orders.test.js` (Stage 3 backend, disesuaikan sengaja) | MOCK-BACKEND | 44 | 0 |
| `store-backend.test.js` (Stage 2 backend) | MOCK-BACKEND | 54 | 0 |
| `store-pay-ui.test.py` (Stage 4 browser) | MOCK-BROWSER | **280** | 0 |
| `store-shop-ui.test.py` (Stage 3 browser, disesuaikan sengaja) | MOCK-BROWSER | 222 | 0 |
| `store-ui.test.py` (Stage 2 browser) | MOCK-BROWSER | 186 | 0 |
| `functions-load.test.js` (+ `store-expire` tanpa env → 503) | lokal | 18 | 0 |
| `deploy-structure.test.py` (v47, closure fungsi, jadwal `*/15`, Rules md5) | STATIS | 106 | 0 |
| `deploy-check.test.py` | STATIS/browser | 21 | 0 |
| `storage-rules.test.js`, `gc-rules.test.js` | STATIS | 18 + 15 | 0 |
| Regresi lama: `ai` 11, `game-backend` 76, `game-quests` 45, `game-verify` 58, `games-logic` 87, `lots` 21, `news-endpoint` 30, `news` 49, `points` 33, `recruit` 79 | MOCK-BACKEND | 489 | 0 |
| Regresi UI lama: `aip-room` 40, `game-official-ui` 97, `games-ui` 274, `gc-ui` 32, `gc-dashboard` 187, `recruit-ui` 45 | MOCK-BROWSER | 675 | 0 |
| Uji mutasi: Stage 2 (26), Stage 3 (33), Stage 4 (43: B1–B28, U1–U15) | MUTASI | **102/102 mutasi terdeteksi** | 0 lolos, 0 pola rusak |
| ESLint (`no-undef`, `no-unused-vars`) pada `store/` & `netlify/` | STATIS | tidak ada kesalahan nyata pada kode Stage 4 (1 impor tak terpakai di `st-setup.js` sudah dihapus; 9 "error" lain = daftar global konfigurasi ESLint yang kurang — `URLSearchParams`, `createImageBitmap`, `FileReader` — bukan cacat kode) | — |

**FAIL pada hasil akhir: 0.** Kegagalan yang ditemukan **selama pengerjaan** dan sudah diperbaiki dicatat jujur di §5.

## 2. Tes penerimaan yang kamu minta (semuanya MOCK, bukan Firebase produksi)
| # | Skenario | Tes | Hasil |
|---|---|---|---|
| 1 | **Pembayaran disetujui** | backend: "SETUJUI" (jumlah diterima ≥ total → Dibayar, bukti approved, entitlement non-fisik dibuat server, audit, idempoten), "lebih bayar" (disetujui + ditandai), alur penuh digital & fisik; browser: `admin` (pembeli melihat "Pembayaran Terverifikasi Admin" hanya setelah refresh dari server) | **PASS** (mock) |
| 2 | **Pembayaran ditolak** | backend: "TOLAK" (alasan 3–200 wajib, tenggat ≥ 6 jam, bukti lama tetap, unggah ulang, bukti identik dengan yang ditolak tidak diterima); browser: `reject` (alasan terlihat pembeli, form unggah ulang, riwayat bukti admin) | **PASS** (mock) |
| 3 | **Bukti duplikat** | backend: "bukti DUPLIKAT" (sama di pesanan sama = idempoten; pesanan lain = `proof_duplicate`; yang sudah ditolak ditolak lagi), "bukti milik pesanan LAIN tidak bisa dipakai menyetujui", "integritas data" (penunjuk rusak ke bukti pesanan lain → 409) | **PASS** (mock) |
| 4 | **Pesanan kedaluwarsa** | backend: "KEDALUWARSA" (24 jam waktu server, stok +1 sekali, idempoten, bukti-menunggu tidak disentuh), kedaluwarsa pesanan ditolak, sapuan tahan galat, sapuan oportunistik; browser: `expire` (hitung mundur nyata oleh pewaktu, "Batas waktu terlewat" tidak membatalkan di klien, sapuan menutup, status Kedaluwarsa) | **PASS** (mock) |
| 5 | **Pembatalan bersamaan dengan pembayaran** | backend "BALAPAN" ×6 (semua transaksi **membaca dulu baru berkomit** untuk memaksa konflik): batal ⟷ unggah bukti, kedaluwarsa ⟷ bukti, batal ⟷ kedaluwarsa, admin batal ⟷ admin setujui, setujui ganda / setujui ⟷ tolak / reopen ganda, sapuan ganda + dua bukti + stok terakhir direbut dua pembeli | **PASS pada Firestore TIRUAN.** Perilaku konkurensi **Firestore sungguhan: NOT TESTED** |
| 6 | **Stok kembali** | batal pembeli (sekali; batal ganda = dup), batal admin (bukti tetap), kedaluwarsa (sekali), sapuan ganda, reopen (menahan stok lagi atau `stock_short`), jalan acak dengan invarian stok dicek tiap langkah (3 seed, ratusan operasi) | **PASS** (mock) |
| 7 | **Perubahan harga** | backend: "manipulasi harga" (total dari klien tak dipercaya; `price_changed` + kuotasi), "ongkir berubah/opsi dihapus" (`price_changed`/`ship_invalid`), snapshot harga & ongkir di pesanan lama; browser: `checkout` (admin menaikkan ongkir setelah kuotasi → checkout menolak, total baru ditampilkan, pesanan tidak dibuat) | **PASS** (mock) |
| 8 | **Otorisasi admin** | backend: "OTORISASI" (member 403 di SEMUA aksi admin, tanpa token 401, peran dibaca segar — admin yang diturunkan langsung ditolak), "hanya FOUNDER yang boleh menyimpan rekening", "peran" (pembeli tidak bisa mengubah status); browser: `akses`, `setup` (ADMIN tidak melihat formulir ubah rekening) ; mutasi B18/B19 membuktikan tes gagal bila penjaga dilepas | **PASS** (mock). Catatan: menyembunyikan tombol di klien **bukan** pengaman — penjaga ada di server (dua pemeriksaan independen untuk rekening) |
| 9 | **Akses pesanan lintas pengguna** | backend: "isolasi lintas pengguna" (pembeli B: pesanan, bukti, entitlement, daftar milik A → 404/kosong; jawaban tanpa UID/tanda tangan/alamat orang lain), bukti hanya milik sendiri; browser `akses` | **PASS** (mock). Aturan Firestore Rules untuk koleksi Store = default tolak (STATIS); **tidak diuji pada emulator** |

## 3. Tes tambahan Stage 4 (ringkas) — semua MOCK
- **Rekening**: tanpa data bawaan (tidak ada nomor di jawaban mana pun sebelum diisi; pesanan ditolak `payment_not_ready`); validasi nomor sebagai teks 6–20 digit; snapshot rekening di pesanan; audit menyamarkan nomor.
- **Ongkir**: tanpa tarif bawaan (barang fisik ditolak `ship_not_ready`); total dihitung server; opsi nonaktif/hilang ditolak; ID opsi `s1…` tidak dipakai ulang; alamat hanya terlihat pemilik & admin (tidak di audit/daftar).
- **Bukti**: server menolak non-JPEG/terpotong/sisa di ujung/terlalu kecil/besar/dimensi aneh/basis-64 rusak/`data:` URI; batas 5 per pesanan; batas laju; badan > 20 KB hanya untuk `proofSubmit`.
- **Status**: matriks peran × asal × tujuan lengkap (pembeli hanya batal/kirim bukti saat terbuka; sistem hanya kedaluwarsa); digital tidak bisa Dikirim; fisik tidak bisa Selesai sebelum Dikirim; terminal tak bisa diubah; resi hanya bila diisi admin (tidak ada tautan lacak).
- **Pembayaran terlambat**: bukti masuk setelah kedaluwarsa/batal dicatat, pesanan tetap tertutup + ditandai, admin dapat membuka kembali (stok ditahan lagi atau `409 stock_short`).
- **Entitlement**: hanya saat disetujui; barang fisik tidak; belum ada berkas/tautan (`access.available=false`); status akses dari klien diabaikan; dicabut saat batal setelah bayar.
- **Jujur/UX (browser)**: tidak ada klaim "terverifikasi otomatis", gateway/QRIS/VA, tracking/kurir/estimasi palsu pada layar instruksi, menunggu verifikasi, dibayar, dan dikirim; tidak ada tautan keluar; teks dinamis (nama rekening, alasan, kurir, catatan) di-escape (11 asersi XSS); 101 asersi tata letak (360/390/430/768/1024 px: tanpa overflow, target sentuh ≥ 44 px, tanpa `console.error`).
- **Isolasi data lain**: alur penuh hanya menulis koleksi Store (profil, buku besar Points, Rewards, Game Center, chat tidak berubah); `firestore.rules` md5 tetap `473872ae39312e186c0411aa811cb7ab`; `storage.rules` tidak ada/aktif.

### Perkiraan biaya Firestore (hitungan panggilan pada tiruan; bukan pengukuran produksi)
| Aksi | Baca | Tulis | Komit |
|---|---|---|---|
| `orderCreate` (digital) | 9 | 3 | 1 |
| `proofSubmit` | 2 | 3 | 1 |
| `adminPayApprove` | 4 | 4 | 1 |
| `order` (pembeli, dibayar) | 2 | 0 | 0 |
| `adminOrders` (daftar) | 3 | 0 | 0 |
| sapuan tanpa kandidat | 1 | 1 | 1 |
| sapuan 1 pesanan kedaluwarsa | 4 | 4 | 2 |

## 4. NOT TESTED (belum diuji sama sekali)
1. **Firestore sungguhan**: transaksi/kontensi nyata, penolakan `ABORTED`, indeks otomatis field tunggal untuk query `dueAt <=`, `status ==`, `reviewFlag ==`, batas dokumen, latensi, kuota.
2. **Firestore Security Rules pada emulator**: `tests/gc-rules.emulator.test.js` ada tetapi **belum dijalankan** (butuh Java + Firebase CLI; tidak tersedia/tidak bisa dijalankan di lingkungan ini). Hanya pemeriksaan STATIS bahwa koleksi Store tidak punya `match` (default tolak) dan Rules tidak berubah.
3. **Firebase Storage & Storage Rules**: tidak dipakai Stage 4 (bukti di Firestore). `tests/storage-rules.emulator.test.js` **belum dijalankan**; unggah Storage tetap nonaktif.
4. **Netlify sungguhan**: bundling fungsi, **fungsi terjadwal `store-expire` (`*/15 * * * *`) belum pernah dijalankan oleh Netlify**, header `no-cache` `/store/*`, variabel lingkungan produksi.
5. **Verifikasi ID token Firebase sungguhan** (identitytoolkit) — dimock.
6. **Perangkat nyata**: iPhone Safari, WebView iOS/APK, Android WebView; khususnya (a) JPEG hasil `canvas.toBlob` di iOS harus berakhir `FFD9` agar lolos pemeriksaan server, (b) pemilih berkas/kamera iOS dan perbaikan "tidak menggambar ulang saat pemilih terbuka". Hanya Chromium desktop yang dipakai.
7. **Bank sungguhan**: tidak ada integrasi; tidak ada cara menguji kecocokan mutasi rekening.
8. Notifikasi push (FCM) untuk pesanan: tidak dibangun, tidak diuji.
9. Beban/konkurensi nyata, aksesibilitas pembaca layar, kinerja pada ponsel kelas bawah.
10. Ekspor/rollback produksi (prosedur ditulis di `DEPLOY-v47-STORE-STAGE4.md`, belum dijalankan).

## 5. Temuan selama pengerjaan (jujur)
| Temuan | Tindakan |
|---|---|
| Uji mutasi menemukan 6 celah tes: B3, B16, B26 (backend) dan U10, U11, U14 (UI) | tes baru/diperkuat; kini semua terdeteksi |
| Tes hitung mundur lama "lulus" karena membaca **teks basi** lalu layar digambar ulang | diperbaiki: menunggu format `N mnt NN dtk`, menandai elemen DOM, memastikan **pewaktu** (bukan gambar-ulang) yang mengubah teks |
| 7 pola mutasi Stage 3 usang akibat perubahan Stage 4 | 6 diperbarui, 1 (S15, teks "pembayaran belum tersedia") dihapus karena teksnya sengaja diganti; `DRY=1` ditambahkan |
| Asersi Stage 3 yang menegaskan perilaku lama (ongkir "belum dihitung", `ao-cancel`, `pay` di katalog, dsb.) | diubah sengaja dan **ditandai** "DIUBAH SENGAJA (Stage 4)"; daftar di `CHANGELOG-v47-STORE-STAGE4.md` §5 |
| Pemilih berkas iOS: elemen `<input type=file>` bisa terganti saat layar digambar ulang di latar belakang | penjaga `picking()`; **belum diverifikasi di iPhone nyata** |
| Layar Pengaturan kosong (penjaga `paint` menahan gambar ulang) | `ctx.paint("keep")` bila layar masih aktif |
| Judul layar "Rekening Pembayaran" terpotong di 390 px | diganti "Rekening BCA" |
| Satu tes `gc-dashboard` pernah dilaporkan tidak stabil di tahap sebelumnya | **tidak muncul** pada run akhir (187/187) |

## 6. Cara menjalankan ulang
```
node tests/store-pay.test.js ; node tests/store-orders.test.js ; node tests/store-backend.test.js
node tests/functions-load.test.js ; python3 tests/deploy-structure.test.py ; python3 tests/deploy-check.test.py
python3 tests/store-ui.test.py ; python3 tests/store-shop-ui.test.py ; python3 tests/store-pay-ui.test.py        # SHOTS=1 untuk tangkapan layar; ONLY=<bagian>
python3 tests/store-mutation.py ; python3 tests/store-mutation-s3.py ; python3 tests/store-mutation-s4.py         # ONLY=B (cepat) / U (lambat); DRY=1 hanya periksa pola
```
Tangkapan layar (data fixture uji, **bukan** transaksi/rekening resmi): `tests/store/shots4/`.
