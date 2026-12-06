# DATA SCHEMA & ALUR ORDER v46 — MSFX Store 2.0 (Stage 3)

Dokumen ini hanya mencakup data yang **benar-benar dibuat/dibaca oleh kode Stage 3**. Yang BELUM ada (pembayaran, rekening, bukti transfer, verifikasi admin, ongkir, tracking, hosting/akses file digital, IB, diskon/kupon) tidak punya koleksi maupun field — lihat `PLACEHOLDER-v46-STORE.md`.

**Firestore Rules TIDAK berubah** (`firestore.rules` identik byte-per-byte dengan v44.1/v45, md5 `473872ae39312e186c0411aa811cb7ab`). Semua koleksi Stage 3 hanya diakses backend (service account, `netlify/lib/fsx.js`). `firestore.rules` tidak punya `match /{document=**}`, jadi path yang tidak disebut otomatis ditolak untuk klien (dibuktikan dengan membaca berkas + tes statis; **belum** diuji di emulator/Firestore sungguhan).

## 1. Ringkasan koleksi

| Koleksi | Status | Ditulis oleh | Dibaca klien langsung? |
|---|---|---|---|
| `storeCatalog/{pid}` | dari Stage 2, **diperluas** (varian, batas jumlah, fitur, spesifikasi, `vseq`) | `store.js` (admin) + `createOrder`/`cancelOrder` (hanya stok) | tidak |
| `storeMeta/catalog` | dari Stage 2 | transaksi katalog/stok | tidak |
| `storeOrders/{oid}` | **BARU** | `createOrder` / `cancelOrder` | **tidak** — lewat action `orders`/`order` (backend memfilter `uid`) |
| `storeIdem/{iid}` | **BARU** | `createOrder` (create-only) | tidak |
| `adminAudit/{id}` | lama; aksi baru `store.order.cancel` | `cancelOrder` oleh admin | sesuai Rules lama (baca admin) |
| `storeProducts`, `pointWallets` | lama, **hanya dibaca** Rewards | — | — |

Keranjang **tidak** disimpan di Firestore: hanya di `localStorage` perangkat (kunci `msfx_st_cart_v1:<uid>`), berisi `pid/vid/qty/seen` + nama/gambar untuk tampilan. Tidak ada harga total, status, atau hak akses di sana, dan isi yang rusak/palsu disaring saat dibaca.

## 2. `storeCatalog/{pid}` — field tambahan Stage 3
(Field Stage 2 — `name, category, fulfillment, priceIdr, summary, desc, images, badge, featured, sortOrder, stock, status, v, createdAt/By, updatedAt/By, lastKey` — tetap berlaku.)

| Field | Tipe | Keterangan |
|---|---|---|
| `variants` | array ≤20 | `[{ id, label, priceIdr, stock }]`. `id` = `v1`, `v2`… **ditetapkan server** (klien tidak bisa memilih), `label` 1–40 (unik tanpa peka huruf besar), `priceIdr` int 1…1e9 atau `null` (tak bisa dibeli), `stock` int 0…1e6 atau `null` (tak terbatas) |
| `vseq` | integer | penghitung ID varian; **tidak pernah turun** → ID varian yang dihapus tidak dipakai ulang (keranjang lama menunjuk varian yang sudah tidak ada → "varian tidak valid", bukan varian lain) |
| `maxQty` | integer 1…50 | batas jumlah per baris per pesanan. Bila kosong: 10 untuk `physical`/`mixed`, **1** untuk lainnya (EA/indikator/terminal/Academy/membership tidak bisa dibeli ganda secara tak sengaja) |
| `features` | array ≤10 string 2–120 | daftar fitur — hanya yang **diisi admin** |
| `specs` | array ≤12 `{k≤30, v≤80}` | spesifikasi — hanya yang diisi admin |
| `images[]` | ≤8 | `https://…`, `/store/img/…`, atau **`storage:storeImages/<folder>/<berkas>.jpg`** (rujukan path, BUKAN URL bertoken; klien meminta URL per sesi lewat `getDownloadURL`) |

Aturan: produk **dengan varian** → `priceIdr` dan `stock` produk wajib kosong (harga & stok per varian); `adminSave` adalah **simpan penuh** (field yang tidak dikirim kembali ke default, mis. `maxQty`). Stok yang tampil di admin = stok **tersedia** (sudah dikurangi pesanan menunggu pembayaran yang menahan stok).

Dukungan jenis produk (semua lewat editor admin, **tanpa produk bawaan**): digital (EA/indikator/terminal), merchandise (varian ukuran/warna), Academy (`service`), membership, bundling (`bundle`). Struktur datanya sama; isi (harga, fitur, jadwal, benefit) hanya muncul bila admin mengisinya dan menerbitkannya.

Perubahan stok oleh pesanan menaikkan `v` produk (admin yang membuka editor lama mendapat **409 conflict**, stok tidak tertimpa diam-diam) tetapi **tidak** mengubah `updatedAt` dan hanya menaikkan `storeMeta.rev` bila status "habis" berbalik.

## 3. `storeOrders/{oid}` (BARU)
`oid` = `"O"` + waktu terbalik (base36, 9 karakter) + 6 hex acak → urut nama menaik = **terbaru dulu**. Nomor tampilan `no` = `MSFX-yymmdd(WIB)-XXXXX` (5 karakter dari alfabet tanpa I/L/O/0/1).

| Field | Tipe | Keterangan |
|---|---|---|
| `no` | string | nomor pesanan untuk pembeli/admin |
| `uid`, `buyer` | string | pemilik (UID Firebase terverifikasi di server) dan nama tampilan saat pesan |
| `status` | `pending_payment` \| `cancelled` | **hanya dua**. Tidak ada `paid`/`approved`/`shipped` — itu Stage berikutnya. Label: "Menunggu Pembayaran", "Dibatalkan" |
| `items[]` | array | **snapshot**: `pid, vid, name, variantLabel, category, fulfillment, unitIdr, qty, lineIdr, image, held` — nama & harga saat dipesan, tidak berubah walau produk diubah/diarsipkan. `held:true` = baris ini menahan stok (hanya stok terlacak) |
| `subtotalIdr`, `totalIdr` | integer | **dihitung server** dari harga katalog saat itu |
| `shippingIdr` | `null` selalu | ongkir **belum ada** (tidak ada tarif fiktif); UI menulis "belum dihitung" |
| `needsShipping`, `ship` | bool, object/null | alamat `{name, phone, address, city, postal}` dikumpulkan **hanya** bila ada barang `physical`/`mixed`; divalidasi server |
| `note` | string ≤200 | catatan pembeli |
| `pv` | bool | `true` bila admin memesan saat Store masih tertutup untuk member (mode pratinjau) |
| `createdAt`, `updatedAt`, `v` | timestamp, timestamp, int | jejak; `v` naik saat dibatalkan |
| `sig` | string | hash isi baris (pid/vid/qty) — untuk deteksi pemakaian ulang kunci |
| `cancel` | `null` \| `{by:"user"|"admin", at, reason}` | |

**Tidak ada** field: diskon, kupon, metode/status pembayaran, bukti transfer, nomor resi, tautan unduh, kunci lisensi, hak akses. Frontend **tidak pernah** mengirim harga satuan, total akhir, status, diskon, atau hak akses (hanya `expectTotal` sebagai pembanding "yang saya lihat", dan `seen` per baris untuk peringatan perubahan harga).

## 4. `storeIdem/{iid}` (BARU)
`iid` = `"I"` + sha256(`uid:order:key`)[0..24]. Dokumen `{ oid, uid, sig, at }` dibuat **create-only di transaksi yang sama** dengan pesanan. Kirim ulang kunci yang sama → pesanan yang sama (`dup:true`), tanpa stok/pesanan ganda. Kunci sama dengan isi berbeda → `409 key_reused`. Tidak ada TTL otomatis (dokumen kecil, satu per pesanan).

## 5. Alur order

```
Klien (keranjang lokal)               Backend store.js                           Firestore
───────────────────────               ───────────────                            ─────────
tambah/ubah/hapus item  ──(lokal)──▶  —
buka Keranjang          ── cart ────▶ verifikasi ID token → peran segar ──────▶  baca katalog (cache rev)
                        ◀─ quote ───  hitung ulang harga/stok/varian/arsip;
                                      per baris: unitIdr, issues[], priceChanged
(tombol Checkout nonaktif bila ada masalah)
buka Checkout (alamat bila fisik)
Buat Pesanan            ── orderCreate {lines[pid,vid,qty,seen], expectTotal, ship?, note, key}
                                      1. token + rate limit (10/menit/pengguna) + saklar STORE_V2
                                      2. key sudah ada? → kembalikan pesanan lama (dup)
                                      3. pesanan menunggu pembayaran ≥ 5? → 409 too_many_pending
                                      4. TRANSAKSI (baca segar):                  ──▶ baca storeIdem, storeMeta, produk
                                         • quote ulang dari dokumen produk
                                         • ada masalah → 409 cart_invalid (+quote)
                                         • total ≠ expectTotal → 409 price_changed (+quote)
                                         • kurangi stok (hanya stok terlacak) → held:true
                                         • tulis storeOrders + storeIdem (create) ──▶ commit atomik
                        ◀─ order ───  status pending_payment, snapshot, total
Layar pesanan: "Menunggu Pembayaran", penjelasan jujur bahwa pembayaran di aplikasi belum tersedia
Pesanan Saya            ── orders/order ──▶ filter uid pemanggil (milik orang lain = 404)
Batalkan                ── orderCancel ──▶ TRANSAKSI: status cancelled, stok `held` dikembalikan (idempoten)
Admin: Pesanan Masuk    ── adminOrders/adminOrder/adminOrderCancel (peran dibaca segar dari Firestore; audit store.order.cancel)
```

**Konsistensi stok:** stok ditahan saat pesanan dibuat dan dikembalikan saat dibatalkan, keduanya di transaksi Firestore (REST: `beginTransaction` → baca dalam transaksi → `commit`; konflik `ABORTED` diulang; pembuatan dokumen memakai prakondisi `exists:false`), sehingga dua pembeli tidak bisa mengambil stok terakhir bersamaan (diuji pada Firestore **tiruan** yang meniru prakondisi/ulang transaksi — bukan Firestore sungguhan). Belum ada kedaluwarsa otomatis: pesanan yang tidak dibayar menahan stok sampai dibatalkan (pembeli/admin); dibatasi 5 pesanan menunggu per pengguna. Catatan jujur: batas 5 diperiksa **sebelum** transaksi (membaca daftar pesanan pengguna), jadi permintaan paralel dengan kunci berbeda dapat melampaui 5 sedikit; **stok tetap aman** karena penahanannya dilakukan di dalam transaksi.

**Tidak dilakukan di Stage 3 (disengaja):** tombol bayar, rekening, bukti transfer, persetujuan pembayaran, akses/unduh produk digital, tracking, ongkir, diskon.

## 6. API `POST /.netlify/functions/store` — tambahan Stage 3
Header `Authorization: Bearer <Firebase ID token>`; identitas diverifikasi ke Google (identitytoolkit), tanpa sistem auth baru. Peran admin dibaca segar dari `profiles/{uid}.role`.

| Action | Siapa | Fungsi | Batas laju / ukuran |
|---|---|---|---|
| `cart` | member aktif | kuotasi keranjang (harga/stok/varian dari server); **tidak** mengubah data | 40/menit · 4 KB |
| `orderCreate` | member aktif | buat pesanan (idempoten via `key`) | 10/menit · 6 KB |
| `orders` | member aktif | daftar pesanan **milik sendiri** (≤50) | 30/menit |
| `order` | member aktif | detail pesanan sendiri (orang lain = 404) | 60/menit |
| `orderCancel` | member aktif | batalkan pesanan sendiri (menunggu pembayaran) | 20/menit |
| `adminOrders` | **admin** | daftar pesanan masuk (≤100; tanpa alamat/telepon) | 30/menit |
| `adminOrder` | **admin** | detail termasuk alamat/telepon/UID | 60/menit |
| `adminOrderCancel` | **admin** | batalkan + alasan; stok kembali; tercatat di audit | 30/menit |

Kode galat tambahan: `409 price_changed` (+`quote`), `409 cart_invalid` (+`quote`), `409 key_reused`, `409 too_many_pending`, `409 not_cancellable`, `400 bad_input` (+`field`, mis. `ship_phone`), `404 not_found` (juga untuk pesanan orang lain), `403 admin_only`, `503 disabled`. `config` kini memuat `upload` (admin saja; `ready` = admin & `STORE_UPLOAD` aktif) dan `pay:{ready:false}`.

## 7. Konfigurasi (variabel lingkungan)
| Nama | Wajib? | Default | Arti |
|---|---|---|---|
| `STORE_V2` | tidak | mati | (Stage 2) membuka Store untuk semua member |
| `STORE_UPLOAD` | tidak | **mati** | `1/on/true/yes` = tombol unggah gambar muncul di editor admin. **Bukan izin** — izin ditentukan Storage Rules (usulan terpisah). Tanpa Storage aktif + Rules terpasang, unggah gagal tertutup dengan pesan jelas |
| `STORE_DEADLINE_MS` | tidak | 8500 | batas waktu server per permintaan |

Tetap **tidak ada** konfigurasi untuk rekening, ongkir, hosting file digital, atau verifikasi IB (menunggu data resmi pemilik).

## 8. Estimasi biaya (Spark) — perkiraan dari membaca kode, belum diukur
- `cart`: 0 tulis; baca katalog dari cache `rev` (1 baca meta per 15 dtk per instance) + 1 baca profil (cache 120 dtk).
- `orderCreate`: ≤20 baca daftar pesanan pengguna (cek batas) + transaksi: baca 2 + jumlah produk, tulis (pesanan + idem + tiap produk yang stoknya berubah + meta bila flip).
- `orders`: ≤50 baca; `adminOrders`: ≤100 baca.
- Tidak ada indeks komposit baru (query satu field `uid`/urut nama dokumen).

## 9. Kompatibilitas / migrasi
Tidak ada migrasi. Produk Stage 2 tetap valid (tanpa `variants/maxQty/features/specs` dianggap kosong; `maxQty` bawaan mengikuti jenis pemenuhan). Tidak ada dokumen lama yang diubah atau dihapus. Menonaktifkan: kosongkan `STORE_V2` dan/atau `STORE_UPLOAD`; semua data tetap.
