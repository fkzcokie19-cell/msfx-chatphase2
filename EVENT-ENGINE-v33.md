# MSFX v33 — Event Engine (Treasure Circle Official)

## Deploy
1. Tempel `firestore.rules` (v28) di Firebase Console → Firestore → Rules → Publish. **Wajib sebelum halaman event dipakai.**
2. Deploy ZIP ke Netlify seperti biasa (tidak ada Function/secret baru).
3. Login sebagai Founder/Admin → Profil → Event → tab **Admin → Event → ＋ Buat event baru** (template Treasure Circle sudah terisi, status awal `draft`). Isi reward/metode pemilihan, set status `registration_open`, lalu **Buka formulir**.
   Sampai admin membuat event, member melihat "Belum ada event aktif" (tidak ada data statis/palsu).

## Koleksi baru
| Koleksi | Isi | Baca | Tulis |
|---|---|---|---|
| `tcEvents/{eid}` | judul, deskripsi, periode, pendaftaran (mulai/batas), batas konfirmasi, pengumuman, URL pendaftaran, instruksi, persyaratan, reward, metode pemilihan, aturan, konfigurasi form, status, hasil | member (kecuali `draft`), admin | admin + audit |
| `tcEvents/{eid}/winners/{uid}` | pemenang, reward, alasan keputusan, revoked | admin | admin + audit (hanya peserta `approved`, bukan diri sendiri) |
| `tcEntries/{eid}_{uid}` | nama, ID member, XM ID, email, status, catatan tinjauan | pemilik + admin | pemilik (kirim/perbaiki), admin (status) |
| `tcProofs/{eid}_{uid}` | bukti deposit JPEG kecil | pemilik + admin | pemilik (sebelum ditinjau) |
| `tcXmIds/{eid}_{xmId}` | penanda anti-ganda | pemilik + admin | create-only |
| `tcAudit/{id}` | siapa, peran, aksi, target, detail, waktu server | admin | create-only (tak bisa diubah/dihapus) |

Status event: draft, scheduled, registration_open, registration_closed, verification, completed, cancelled.
Status peserta: submitted, under_review, approved, rejected, requires_correction (alasan wajib ≥5 karakter untuk rejected/requires_correction).
Koleksi lama v25 (`events/xmReferral`, `xmReferral`, `xmReferralProofs`, `xmIds`) tidak diubah; datanya muncul di tab **Data lama** bila ada.

## Perilaku penting
- Countdown dihitung dari timestamp tersimpan (milestone berikutnya), zona WIB, disinkronkan dengan jam server (header Date).
- `scheduled`/`registration_open` otomatis tampil terbuka hanya dalam jendela mulai–batas pendaftaran. Formulir konfirmasi hanya menerima data bila admin membukanya DAN status event registration_open/closed/verification DAN belum lewat batas konfirmasi (dipaksa oleh Rules, waktu server).
- Setiap perubahan event, tinjauan, pemenang, penerbitan hasil, dan ekspor CSV menulis dokumen `tcAudit` dalam batch yang sama; Rules menolak perubahan tanpa audit yang cocok.
- Upload bukti: JPG/PNG/WebP, ≤8 MB, tanda-tangan file dicek, di-encode ulang jadi JPEG (EXIF dibuang), disimpan di dokumen privat. Firebase Storage tidak dipakai (paket Spark).
- Tidak ada integrasi XM; verifikasi manual. Tidak ada klaim "terdaftar" dari klik tombol.

## Skenario uji Rules Playground (v28)
Emulator tidak dapat dijalankan di lingkungan pengembangan, jadi uji ini perlu dijalankan Anda:
1. Member biasa: `get` tcEvents status draft → DENY; status registration_open → ALLOW.
2. Member: create tcEvents → DENY. Admin: create tanpa dokumen tcAudit di batch → DENY; dengan audit → ALLOW.
3. Member: create tcEntries `{eid}_{uid}` saat `confirmOpen=false` → DENY; saat true → ALLOW (sertakan tcProofs & tcXmIds di batch).
4. Member B: create tcXmIds dengan XM ID yang sudah dipakai A → DENY.
5. Member B: get tcEntries/tcProofs milik A → DENY; admin → ALLOW.
6. Member: update status entry sendiri jadi approved → DENY.
7. Admin: set rejected/requires_correction dengan reviewNote kosong → DENY; ≥5 karakter + audit → ALLOW. Admin meninjau entry sendiri → DENY.
8. Admin: buat winner untuk entry non-approved → DENY.
9. Siapa pun: update/delete tcAudit → DENY.
10. Member: get tcEvents/{eid}/winners → DENY.
