# DATA SCHEMA & ALUR v47 — MSFX Store 2.0 (Stage 4: transfer manual BCA)

Dokumen ini hanya mencakup data yang **benar-benar dibuat/dibaca oleh kode Stage 4**. Melengkapi `DATA-SCHEMA-v46-STORE.md` (katalog, keranjang, `storeIdem`), yang tetap berlaku kecuali bagian yang disebut di sini.

**Firestore Rules TIDAK berubah** (`firestore.rules` identik byte-per-byte dengan v44.1/v46, md5 `473872ae39312e186c0411aa811cb7ab`). Semua koleksi di bawah hanya diakses backend (service account lewat `netlify/lib/fsx.js`). `firestore.rules` tidak punya `match /{document=**}`, sehingga path tanpa `match` otomatis **ditolak untuk klien** (dibuktikan dengan membaca berkas + tes statis; **belum** diuji pada emulator/Firestore sungguhan).

## 1. Koleksi
| Koleksi / dokumen | Status | Ditulis oleh | Dibaca klien langsung? |
|---|---|---|---|
| `storeOrders/{oid}` | dari Stage 3, **diperluas** | `orderCreate`, `proofSubmit`, aksi admin, `closeOrder`, sapuan | tidak (lewat action `orders`/`order`) |
| `storeProofs/{proofId}` | **BARU** — metadata bukti | `proofSubmit` (create-only), keputusan admin | tidak |
| `storeProofData/{proofId}` | **BARU** — isi gambar bukti (base64 JPEG) | `proofSubmit` (create-only) | tidak (admin/pemilik lewat action `proof`/`adminProof`) |
| `storeEntitlements/{oid}_{idx}` | **BARU** — hak akses produk non-fisik | transaksi persetujuan pembayaran; admin | tidak (pemilik lewat `entitlements`) |
| `storeMeta/payment` | **BARU** — rekening BCA + batas jam | `adminPayCfgSave` (FOUNDER) | tidak |
| `storeMeta/shipping` | **BARU** — opsi ongkir | `adminShipCfgSave` | tidak (opsi aktif tampil lewat `cart`/`config`) |
| `storeMeta/sweep` | **BARU** — penanda "terakhir berjalan" | `store-expire` (panggilan terjadwal) | tidak |
| `adminAudit/{id}` | lama; aksi baru: `store.cfg.pay`, `store.cfg.ship`, `store.pay.approve`, `store.pay.reject`, `store.order.advance`, `store.order.reopen`, `store.review.resolve`, `store.ent.grant`, `store.ent.revoke` | backend | sesuai Rules lama |
| `storeIdem`, `storeCatalog`, `storeMeta/catalog` | Stage 3 (tidak berubah skema) | | |

Tidak ada indeks komposit baru. Query: `storeOrders` `status ==`, `reviewFlag ==`, `dueAt <=` (urut `dueAt`), `uid ==` — semuanya indeks field tunggal otomatis.

## 2. `storeOrders/{oid}` — field tambahan Stage 4
(Field Stage 3 — `no, uid, buyer, items[], subtotalIdr, totalIdr, needsShipping, ship, note, pv, createdAt, updatedAt, v, sig, cancel` — tetap.)

| Field | Tipe | Keterangan |
|---|---|---|
| `status` | `pending_payment` \| `awaiting_verification` \| `rejected` \| `paid` \| `processing` \| `shipped` \| `completed` \| `cancelled` \| `expired` | label: Menunggu Pembayaran, Menunggu Verifikasi, Pembayaran Ditolak, Dibayar, Diproses, Dikirim, Selesai, Dibatalkan, Kedaluwarsa. Hanya server yang mengubah. |
| `shippingIdr` | integer \| `null` | tarif opsi ongkir terpilih (barang fisik; snapshot); `null` untuk pesanan tanpa barang fisik atau pesanan Stage 3 |
| `shipOpt` | `{ id, label, feeIdr, note }` \| `null` | **snapshot** opsi ongkir saat dipesan |
| `expiresAt`, `dueAt` | integer (epoch ms, **waktu server**) | batas bayar. `dueAt` dihapus saat bukti diterima/ditutup (sapuan memakainya sebagai kandidat) |
| `payTo` | `{ bank:"BCA", number, name, branch, note }` | **snapshot** rekening saat dipesan; mengubah rekening tidak mengubah pesanan lama. Hanya terlihat oleh pemilik (selama masih perlu membayar) dan admin |
| `payment` | `{ status: none\|pending\|approved\|rejected\|dismissed, n, proofId, submittedAt, decidedAt, receivedIdr, reason, late }` | ringkasan pembayaran; `n` = jumlah unggahan (maks 5); `receivedIdr` diisi admin saat menyetujui |
| `pay[]` | array `{ id, at, status, late?, decidedAt?, reason?, receivedIdr? }` | riwayat bukti (**tanpa gambar**) |
| `history[]` | array `{ at, to, by: buyer\|admin\|system, uid?, note? }` | riwayat status (40 terakhir). Alamat/IBAN tidak masuk riwayat |
| `tracking` | `null` \| `{ courier, trackingNo, at, by }` | hanya diisi admin saat Dikirim; `trackingNo` boleh kosong. **Tidak ada tautan pelacakan** |
| `reviewFlag`, `review` | bool, `{ reason, at, resolved? }` | pesanan perlu diperiksa admin: `late_payment_proof`, `overpaid`, `cancelled_with_proof`, `cancelled_after_payment`, `expired_with_proof` |
| `stockRestored` | bool | stok sudah dikembalikan (menjamin pengembalian **sekali**) |
| `cancel` | `null` \| `{ by: user\|admin\|system, at, reason }` | juga dipakai untuk kedaluwarsa (`by: system`) |

**Tidak ada** field: diskon, kupon, pajak, gateway/VA, nomor transaksi bank, tautan unduh, kunci lisensi.

## 3. `storeProofs/{proofId}` dan `storeProofData/{proofId}`
`proofId` = 32 hex pertama SHA-256 dari **isi** gambar → bukti identik tidak bisa dibuat dua kali (create-only; pemakaian pada pesanan lain → `409 proof_duplicate`; pada pesanan yang sama → idempoten `dup:true`).
- `storeProofs`: `{ oid, uid, status: pending|approved|rejected|dismissed, late, bytes, w, h, at, decidedAt?, decidedBy?, receivedIdr?, reason? }` — metadata ringan (tidak memuat gambar).
- `storeProofData`: `{ oid, data }` — base64 JPEG ≤ 450 KB yang **sudah diperiksa server** (penanda JPEG, dimensi, ukuran). Dokumen terpisah agar daftar pesanan tidak membawa gambar. **Bukan Firebase Storage** (Storage Rules belum diverifikasi → unggah Storage tidak diaktifkan).
Tidak ada dokumen bukti yang dihapus oleh kode (juga saat pesanan dibatalkan/kedaluwarsa).

## 4. `storeEntitlements/{oid}_{idx}`
`{ oid, uid, idx, pid, vid, name, variantLabel, kind: digital|academy|membership|service, qty, status: pending|active|revoked, createdAt, activatedAt, activatedBy, note, revokedAt, revokedReason, access: null }`.
Dibuat server **di transaksi persetujuan pembayaran** (hanya item non-fisik). `access` selalu `null` dan jawaban API memuat `access: { available:false, reason:"file_hosting_not_configured" }` — **tidak ada berkas/tautan/kelas yang dikirim**. Admin: Tandai Aktif / Cabut. Pesanan yang dibatalkan setelah dibayar mencabut entitlement (`revoked`). Frontend tidak pernah mengirim atau menentukan status akses.

## 5. `storeMeta/payment`, `storeMeta/shipping`, `storeMeta/sweep`
- `payment`: `{ bank:"BCA", number (teks), name, branch, note, deadlineHours (1–168, bawaan 24), v, updatedAt, updatedBy }`. **Tidak ada nilai bawaan di kode.** Hanya FOUNDER yang menulis (dua pemeriksaan independen). `expectV` mencegah tulis-timpa.
- `shipping`: `{ options: [{ id, label, feeIdr, note, active }], sseq, v, updatedAt, updatedBy }` (≤ 10 opsi; `id` = `s1…` dari penghitung `sseq`, tidak dipakai ulang). Tarif 0 hanya bila admin memang mengisinya.
- `sweep`: `{ at, expired, scanned, skipped, errors }`.

## 6. Mesin status (pelaku: buyer = pemilik, admin = FOUNDER/ADMIN, system = proses kedaluwarsa)
```
pending_payment ──(buyer: unggah bukti)──▶ awaiting_verification ──(admin: setujui)──▶ paid ──(admin)──▶ processing ──(admin; fisik)──▶ shipped ──(admin)──▶ completed
      │  └─(buyer/admin: batal)▶ cancelled                    │  └─(admin: tolak)──▶ rejected ──(buyer: unggah ulang)──▶ awaiting_verification
      └─(system: lewat tenggat)▶ expired                     └─(admin: batal)▶ cancelled
rejected ──(buyer/admin: batal | system: lewat tenggat — tenggat = maks(tenggat lama, penolakan + 6 jam))──▶ cancelled / expired
paid ──(admin; digital)──▶ completed        processing ──(admin; digital)──▶ completed      paid/processing ──(admin: batal + alasan)──▶ cancelled
cancelled / expired ──(admin: buka kembali, HANYA bila ada bukti terlambat berstatus menunggu)──▶ awaiting_verification (stok ditahan lagi, atau 409 stock_short)
```
Aturan tambahan: `shipped` hanya untuk barang fisik; barang fisik hanya bisa `completed` dari `shipped`; semua pemeriksaan di server di dalam transaksi (status dibaca ulang segar). Pembeli **tidak pernah** boleh menyetujui/memproses/mengirim/menyelesaikan.

## 7. Alur pembayaran

```
Pembeli                                  Backend store.js / st-pay-store.js                        Firestore
───────                                  ─────────────────────────────────                         ─────────
Checkout (pilih ongkir bila fisik)
Buat Pesanan ── orderCreate ───────────▶ transaksi: harga+ongkir dihitung ulang, rekening aktif,    storeOrders (pending_payment, dueAt=now+24j,
                                         stok ditahan, snapshot payTo/shipOpt                        payTo, shipOpt) + storeIdem + stok
Transfer di luar aplikasi (BCA)
Unggah bukti ── proofSubmit ───────────▶ periksa JPEG; create storeProofs+storeProofData;           status → awaiting_verification; dueAt dihapus
                                         pesanan sudah ditutup? → bukti dicatat sebagai TERLAMBAT      (tertutup: tetap tertutup + reviewFlag)
                                                                                                     
Admin: lihat bukti ── adminProof ──────▶ baca bukti (per permintaan)
Admin: Setujui (jumlah diterima ≥ total) ── adminPayApprove ──▶ transaksi: needMove(paid), bukti milik pesanan ini & pending,
                                         entitlement non-fisik dibuat; audit                          status paid, payment.approved, storeEntitlements
Admin: Tolak (alasan) ── adminPayReject ▶ status rejected; tenggat ≥ 6 jam; bukti lama tetap           
Kedaluwarsa ── store-expire / sapuan ──▶ per pesanan di transaksi sendiri: masih terbuka, lewat dueAt, tanpa bukti menunggu → expired, stok +1 sekali
```

**Tidak dilakukan (disengaja):** verifikasi otomatis, refund di aplikasi, pengiriman berkas, tracking otomatis, notifikasi push pesanan.

## 8. API `POST /.netlify/functions/store` — tambahan Stage 4
Header `Authorization: Bearer <Firebase ID token>`; peran admin dibaca segar dari `profiles/{uid}.role`; saklar `STORE_V2` mati → member 503 `disabled` (admin pratinjau).

| Action | Siapa | Fungsi | Batas laju |
|---|---|---|---|
| `proofSubmit` | pemilik pesanan | unggah bukti (base64 JPEG) | 8 / 10 menit · badan ≤ 660 KB |
| `proof` | pemilik pesanan | ambil bukti terakhir miliknya | 20 / menit |
| `entitlements` | member | daftar hak akses milik sendiri | 30 / menit |
| `adminProof` | admin | ambil gambar satu bukti | 40 / menit |
| `adminPayApprove` | admin | setujui (jumlah diterima) | 30 / menit |
| `adminPayReject` | admin | tolak (alasan wajib) | 30 / menit |
| `adminOrderAdvance` | admin | Diproses / Dikirim (kurir) / Selesai | 30 / menit |
| `adminOrderReopen` | admin | buka kembali pesanan tertutup dengan bukti terlambat | 20 / menit |
| `adminReviewResolve` | admin | tandai selesai diperiksa (catatan wajib) | 20 / menit |
| `adminEntGrant`, `adminEntRevoke` | admin | aktifkan / cabut hak akses | 30 / menit |
| `adminPayCfg` / `adminPayCfgSave` | admin lihat · **FOUNDER** simpan | rekening BCA | 20 · 10 / menit |
| `adminShipCfg` / `adminShipCfgSave` | admin | opsi ongkir | 20 · 10 / menit |

Aksi bermutasi memakai kunci idempotensi `key` (pengulangan = `dup:true` tanpa efek ganda). Kode galat baru: `payment_not_ready`, `ship_not_ready`, `ship_invalid`, `proof_duplicate`, `proof_rejected_same`, `proof_changed`, `too_many_proofs`, `not_payable`, `amount_short`, `bad_transition`, `stock_short`, `founder_only`; gambar bukti tidak sah → `400 bad_input` (field `image`, pesan dari tabel `PROOF_ERR`).

## 9. Konfigurasi
| Nama | Wajib? | Keterangan |
|---|---|---|
| `STORE_V2` | tidak | **tetap mati**; tidak diubah paket ini |
| `STORE_UPLOAD` | tidak | **tetap mati**; bukti transfer **tidak** memakai Storage |
| `FIREBASE_SERVICE_ACCOUNT` | ya (sudah ada) | juga dibutuhkan fungsi `store-expire` (tanpa itu: 503 `not_configured`) |
| Rekening, ongkir, batas jam | — | **diisi lewat panel admin**, bukan variabel lingkungan |

## 10. Perkiraan biaya Firestore (dari hitungan panggilan pada Firestore **tiruan**; bukan pengukuran produksi)
| Aksi | Baca | Tulis |
|---|---|---|
| `orderCreate` (1 produk digital) | 9 | 3 |
| `proofSubmit` | 2 | 3 |
| `adminPayApprove` | 4 | 4 |
| `order` (pembeli) / `adminOrders` | 2 / 3 | 0 |
| sapuan tanpa kandidat / 1 kedaluwarsa | 1 / 4 | 1 / 4 (2 commit) |
Fungsi terjadwal: 96×/hari × (1 baca + 1 tulis) ≈ 96 baca + 96 tulis/hari bila tak ada kandidat. Bukti 450 KB × maks 5 per pesanan dalam Firestore (batas dokumen 1 MiB tercukupi; 1 gambar per dokumen).

## 11. Pesanan warisan v46 (Stage 3) — ditangani sejak v47.1
**Definisi (kode: `PY.isLegacy` di `netlify/lib/st-pay.js`):** `status == "pending_payment"` **dan** tidak punya objek `payTo` **dan** `dueAt` bukan angka. Pesanan semacam ini dibuat oleh v46 (atau oleh v46 saat rollback) sebelum ada rekening/tenggat.

| Aspek | Perilaku v47.1 (diuji pada Firestore tiruan + Chromium) |
|---|---|
| Kedaluwarsa otomatis | **Tidak** (tidak ada `dueAt`); sapuan tidak menyentuhnya |
| Stok | tetap ditahan sampai dibatalkan; pembatalan mengembalikan stok **sekali** (transaksi yang sama, idempoten) |
| Unggah bukti | **ditolak server** 409 `legacy_order` (tidak ada rekening tujuan, ongkir final tidak diketahui) |
| Tampilan pembeli | "Pesanan lama…Jangan mentransfer…", tanpa nomor rekening, tanpa hitung mundur, tanpa form unggah; tombol Batalkan tersedia |
| Tampilan admin | hanya **Batalkan** (tanpa Setujui/Tolak) |
| Batas pembeli | ikut hitungan `LIM.pending` = 5 pesanan menunggu per pembeli |
| `orderView` | `legacy: true`, `canUpload: false` |
| Migrasi data otomatis | **Tidak ada.** Pesanan tidak diberi rekening/tenggat secara massal |
| Alat | `tools/store-legacy-orders.js` `report` (baca-saja) / `cancel` (simulasi) / `cancel --apply` (menulis; lewat jalur pembatalan admin, aktor `system:migrasi-v47`, audit `store.order.cancel`); melewati pesanan yang punya jejak pembayaran; tanpa penghapusan dokumen; produksi butuh `MSFX_ALLOW_PROD_WRITE` |

**Tenggat basi setelah rollback:** pesanan v47 yang dibatalkan oleh handler v46 berstatus `cancelled` tetapi masih memegang `dueAt`. Sapuan v47.1 (dan jalur `closeOrder` sistem) menghapus `dueAt` itu tanpa mengubah stok, sehingga tidak muncul lagi sebagai kandidat.

Tidak ada data yang dihapus dan tidak ada skema baru; `legacy` hanya field tampilan turunan.
