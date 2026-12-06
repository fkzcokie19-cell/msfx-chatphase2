# DATA SCHEMA v45 — MSFX Store 2.0 (Stage 2)

Dokumen ini hanya mencakup data yang **benar-benar dibuat/dibaca oleh kode Stage 2**. Tidak ada koleksi untuk keranjang, pesanan, pembayaran, rekening, ongkir, file digital, atau IB — itu belum ada (Stage 3+).

**Firestore Rules TIDAK berubah.** Semua koleksi baru di bawah hanya diakses oleh backend (service account lewat `netlify/lib/fsx.js`). `firestore.rules` tidak punya `match /{document=**}`, sehingga path yang tidak disebut otomatis **ditolak untuk klien** (dibuktikan dengan membaca berkas; belum diuji pada emulator/Firestore sungguhan). `firestore.rules` di paket ini identik byte-per-byte dengan baseline v44.1 (md5 `473872ae39312e186c0411aa811cb7ab`).

## 1. Koleksi baru (hanya ditulis oleh `netlify/functions/store.js`)

### `storeCatalog/{pid}` — katalog produk uang
Terpisah dari `storeProducts` (hadiah MSFX Points) agar tab Store lama dan `points.js` tidak tersentuh.

| Field | Tipe | Keterangan |
|---|---|---|
| `name` | string 2–80 | wajib; kontrol/bidi dibuang, spasi dirapikan |
| `category` | string | salah satu: `terminal`, `ea`, `academy`, `merch`, `membership`, `bundle` (kunci tetap; label hanya tampilan) |
| `fulfillment` | string | `digital`, `physical`, `service`, `membership`, `mixed` (**hanya label**; belum ada logika pemenuhan) |
| `priceIdr` | integer 1…1.000.000.000 **atau** `null` | `null` = tampil "Harga segera diumumkan". **Tidak ada harga bawaan** — hanya yang diisi admin |
| `summary` | string ≤160 | |
| `desc` | string ≤4000 | tampil di detail produk |
| `images` | array ≤8 URL | hanya `https://…` (host publik, bukan IP/localhost/kredensial) atau `/store/img/nama.(png|jpg|jpeg|webp|avif|gif)`. Kosong = placeholder "SEGERA HADIR" |
| `badge` | string ≤20 | |
| `featured` | boolean | masuk "Produk Unggulan" di Beranda |
| `sortOrder` | integer −9999…9999 | |
| `stock` | integer 0…1.000.000 **atau** `null` | `null` = tak terbatas. Member **hanya** melihat `soldOut` (stok ≤ 0); angka stok hanya terlihat admin. **Stok bersifat informasi** — belum ada pengurangan stok karena belum ada pesanan |
| `status` | string | `draft` (awal) → `published` / `archived`; hanya diubah lewat `adminStatus` |
| `v` | integer | versi untuk deteksi bentrok (naik 1 tiap perubahan) |
| `createdAt`, `createdBy`, `updatedAt`, `updatedBy` | timestamp / uid | jejak |
| `lastKey` | string | kunci idempotensi permintaan terakhir yang berhasil (deteksi kirim ulang) |

Field di luar daftar putih (mis. `status`, `v`, `createdBy`) **ditolak 400** bila dikirim klien.

Transisi status: `draft → published | archived`, `published → draft | archived`, `archived → draft` (restore). **Tidak ada hapus** — hanya arsip (data tidak dihapus).

### `storeMeta/catalog`
`{ rev, n, updatedAt }` — nomor revisi katalog dan jumlah dokumen. Naik **di transaksi yang sama** dengan setiap perubahan produk. Klien mengirim `rev` yang dimilikinya; bila sama, server menjawab `notModified` tanpa membaca produk.

### `adminAudit/{id}` (koleksi lama, format sama dengan `points.js`)
Aksi baru yang dicatat: `store.product.create`, `.update`, `.publish`, `.unpublish`, `.archive`, `.restore` (field `by` = uid admin, `role`, `ref` = id produk, `detail` ≤400 karakter). Rules lama untuk `adminAudit` (baca admin, tulis false) tidak berubah.

## 2. Koleksi lama yang HANYA DIBACA
- `storeProducts` — hadiah MSFX Points aktif, untuk tab "Rewards Store" (tampilan baca-saja).
- `pointWallets/{uid}` — saldo `available` dan `held` milik pemanggil sendiri.
Keduanya **tidak ditulis** oleh kode Store (diverifikasi oleh tes: dokumen tidak berubah setelah membuka Rewards). Penukaran poin tetap lewat tab Store lama (`points.js`).

## 3. API `POST /.netlify/functions/store`
Header: `Authorization: Bearer <Firebase ID token>`. Body JSON `{action, …}`. Identitas diverifikasi ke Google (identitytoolkit) — **tidak ada sistem autentikasi kedua**. Peran dibaca dari `profiles/{uid}.role` di server (FOUNDER/ADMIN = admin); untuk aksi admin peran dibaca **segar** (tanpa cache).

| Action | Siapa | Fungsi |
|---|---|---|
| `config` | member aktif | status saklar, peran, daftar kategori |
| `catalog` | member aktif | daftar produk **terbit** (tanpa deskripsi panjang), mendukung `rev` → `notModified` |
| `item` | member aktif | detail satu produk terbit (draft/arsip = 404) |
| `rewards` | member aktif | saldo poin sendiri + hadiah poin aktif (baca saja) |
| `adminList` | **admin** | semua produk semua status (maks. 300) + angka stok |
| `adminSave` | **admin** | buat/ubah produk (`key` idempotensi wajib; ubah wajib `expectV`) |
| `adminStatus` | **admin** | terbit / jadikan draf / arsip / pulihkan (`key`, `expectV` wajib) |

Kode galat penting: `401 no_token|invalid_token|token_expired|email_unverified|anonymous`, `403 admin_only|not_active|account_disabled`, `503 disabled` (STORE_V2 mati; member), `400 bad_input` (+`field`), `404 not_found`, `409 conflict|bad_transition|catalog_full`, `413 too_large`, `429 rate_limited`, `504 timeout` (batas server 8,5 dtk < batas Netlify), `503 db_unavailable|auth_unavailable|not_configured`.

## 4. Konfigurasi (variabel lingkungan)
| Nama | Wajib? | Default | Arti |
|---|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | sudah ada | — | sama dengan fungsi lain |
| `STORE_V2` | tidak | **mati** | `1/on/true/yes` = Store terbuka untuk semua member. Selain itu hanya FOUNDER/ADMIN yang bisa masuk (mode pratinjau untuk mengisi katalog) |
| `STORE_DEADLINE_MS` | tidak | 8500 | batas waktu server per permintaan |

**Tidak ada** konfigurasi/field untuk hosting file digital, rekening pembayaran, ongkir, atau sumber verifikasi IB di Stage 2 (sesuai keputusan: boleh disiapkan sebagai konfigurasi nanti, jangan diisi data fiktif — Stage 2 tidak menambahkan apa pun untuk itu).

## 5. Estimasi biaya baca/tulis (Spark)
- Buka Store (anggota): `catalog` → 1 baca `storeMeta/catalog` per instance per 15 dtk; produk dibaca ulang **hanya bila `rev` berubah** (maks. 300 dokumen), selebihnya dari memori instance. Ditambah 1 baca `profiles/{uid}` (cache 120 dtk) + verifikasi token ke Google (bukan Firestore).
- `rewards`: ≤100 baca per 60 dtk per instance (cache), + 1 baca saldo.
- `adminList`: ≤300 baca per pembukaan (tanpa cache) — hanya admin.
- Simpan/ubah status: 1 transaksi (baca 2, tulis 3: produk, meta, audit).
- Sisi klien: `sessionStorage` + `rev` → membuka ulang Store tidak mengunduh ulang katalog bila belum berubah.
- Angka ini **perkiraan dari membaca kode**, belum diukur di Firestore sungguhan.

## 6. Kompatibilitas / migrasi
Tidak ada migrasi. Tidak ada dokumen lama yang diubah atau dihapus. Menonaktifkan Store: biarkan `STORE_V2` kosong/`0` — data di `storeCatalog` tetap aman.
