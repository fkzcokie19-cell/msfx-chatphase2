# DEPLOY v45 — MSFX Store 2.0 Stage 2 (Beranda + Marketplace + editor katalog admin)

**Status paket ini: BELUM di-deploy ke mana pun.** Semua pengujian dilakukan lokal dengan Firestore/identitas **tiruan** (lihat `TEST-REPORT-v45-STORE-STAGE2.md`, bagian "BELUM DIUJI").
**Security Rules produksi TIDAK diubah.** `firestore-rules-v45-USULAN.txt` (dikirim bersama ZIP) **identik** dengan `firestore.rules` baseline v44.1; Stage 2 tidak memerlukan aturan baru.
**Jangan deploy sebelum kamu menyetujui Stage 2.**

## 1. Perubahan konfigurasi
| Item | Perlu? |
|---|---|
| Variabel lingkungan baru | **`STORE_V2`** (opsional). **Jangan diisi dulu** — default = Store tertutup untuk member; hanya FOUNDER/ADMIN yang bisa masuk (pratinjau). Isi `1` hanya setelah katalog siap dan kamu ingin membuka Store untuk semua member. |
| `STORE_DEADLINE_MS` | Opsional (default 8500). Tidak perlu diubah. |
| `FIREBASE_SERVICE_ACCOUNT` | Sudah ada; dipakai sama seperti fungsi lain. |
| Koleksi / indeks Firestore baru | Koleksi `storeCatalog`, `storeMeta`, dan dokumen `adminAudit` baru dibuat otomatis saat admin menyimpan produk pertama. Tidak ada indeks komposit baru (query satu field `status`). |
| Firestore Rules | **Tidak ada perubahan.** |
| `netlify.toml` | + blok header `/store/*` (`no-cache`) di akhir berkas. |

## 2. Urutan deploy yang disarankan (SETELAH kamu menyetujui)
1. Deploy lewat Git / Netlify CLI seperti v41–v44 (**bukan** seret-lepas, karena fungsi harus terbundel).
2. Buka `https://<situs>/deploy-check.html` → harus hijau: `version.json` = **v45**, fungsi `store` = **TERBIT**, berkas `store/st-loader.js`, `store/st.js`, `store/st.css` = ada, probe konfigurasi `store` = **AKTIF** (401 tanpa login itu wajar). Peringatan "not_configured" berarti `FIREBASE_SERVICE_ACCOUNT` belum terbaca oleh fungsi.
3. Uji dengan **akun FOUNDER/ADMIN** (belum diuji di Firebase/Netlify sungguhan):
   1. Buka tab **Store** → muncul catatan "Mode pratinjau admin" + katalog kosong ("Belum ada produk") + kartu **Kelola Katalog (Admin)**.
   2. Kelola Katalog → **Produk Baru** → isi nama, kategori, harga (boleh kosong), simpan → status **Draft**. Cek Firebase Console: dokumen `storeCatalog/P…`, `storeMeta/catalog` (`rev` 1, `n` 1), `adminAudit` (`store.product.create`).
   3. **Terbitkan** → konfirmasi → status **Terbit**; produk tampil di Beranda/Marketplace (admin melihat pratinjau).
   4. Ubah produk di dua tab/perangkat sekaligus → yang kedua harus menerima pesan bentrok versi (bukan menimpa diam-diam).
4. Uji dengan **akun member biasa** (saklar masih mati): tab Store tampil, isi "Store belum dibuka". Member tidak melihat menu admin. (Pemanggilan langsung `adminSave` oleh member harus 403 — diuji otomatis di tes lokal; di produksi cukup pastikan menu admin tidak tampil.)
5. Setelah katalog siap, set `STORE_V2=1` → deploy ulang → member melihat katalog terbit.
6. Tab Rewards: saldo MSFX Points dan hadiah poin aktif tampil; "Tukar Poin" membuka tab Store **lama** (perilaku lama tidak berubah).

## 3. Kuota Firestore (Spark)
Perkiraan dari kode (belum diukur): membuka Store ≈ 1 baca `storeMeta/catalog` per instance per 15 dtk + 1 baca profil; produk dibaca ulang hanya bila revisi berubah (≤300 dokumen). Klien menyimpan katalog di `sessionStorage` dan memakai `rev` → `notModified`. `adminList` ≤300 baca per pembukaan daftar (admin saja). Tab Rewards ≤100 baca / 60 dtk per instance. Detail di `DATA-SCHEMA-v45-STORE.md` bagian 5. Pantau tab Usage Firebase setelah deploy.

## 4. ROLLBACK
| Masalah | Tindakan | Efek |
|---|---|---|
| Store bermasalah setelah `STORE_V2=1` | Kosongkan/hapus `STORE_V2` → deploy ulang (atau set `0`) | Member kembali melihat "Store belum dibuka"; data katalog aman. |
| Ingin kembali total | Netlify → Deploys → pilih deploy **v44.1** → *Publish deploy* | Tab Store hilang; koleksi `storeCatalog/storeMeta` dibiarkan (tidak mengganggu apa pun). Tidak ada data lama yang diubah v45, jadi rollback **lossless**. |
| Satu produk salah tayang | Admin → Kelola Katalog → **Jadikan Draf** / **Arsipkan** | Hilang dari member dalam ±15 dtk (cache revisi per instance). |

## 5. Yang sengaja TIDAK dilakukan paket ini
- Tidak ada deploy, tidak ada perubahan Rules produksi, tidak ada perubahan variabel lingkungan Netlify, tidak ada penghapusan data.
- Tidak ada keranjang, pesanan, pembayaran, verifikasi, tracking, file digital, ongkir, atau IB (Stage 3+).
- Tidak ada Virtual Account / pembayaran otomatis; rencana tetap **pembayaran manual + verifikasi admin**.
- Tab Store **terlihat untuk semua member** meskipun `STORE_V2` mati (menampilkan "Store belum dibuka"). Menyembunyikannya total butuh pemeriksaan saat login — belum ditambahkan; menunggu keputusanmu.
