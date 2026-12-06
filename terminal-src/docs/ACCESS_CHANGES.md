# CATATAN PERUBAHAN AKSES — untuk integrasi MSFX Private Chat Community

Dokumen ini memenuhi direktif §2: *"Catat seluruh perubahan sehingga sistem
akses Community dapat diintegrasikan dengan benar pada tahap berikutnya."*

Tujuannya satu: siapa pun yang nanti menyambungkan Terminal ke sistem akses
Community bisa tahu **persis** apa yang diubah, di mana, dan bagaimana
mengembalikannya — tanpa harus membaca ulang seluruh source.

---

## 1. Ringkasan satu paragraf

Gate **membership** internal Terminal dimatikan untuk tahap pengujian mandiri.
Gate **identitas** (autentikasi) tidak disentuh sama sekali. Yang berubah hanya
*role efektif* pengguna di dalam satu file kebijakan; tidak ada endpoint yang
dibuka, tidak ada validasi yang dihapus, tidak ada data yang diubah, dan tidak
ada satu pun yang menyentuh Firebase MSFX Private Chat Community.

---

## 2. Apa yang berubah

| # | Berkas | Perubahan |
|---|--------|-----------|
| 1 | `netlify/functions/_lib/entitlements.js` | Tambah `OPEN_ACCESS_TIER`, `ADMIN_ONLY_FEATURES`, `openAccessEnabled()`, `effectiveRole()`. `grantsFor()` kini memakai role efektif, **kecuali** fitur admin-only yang tetap diukur dengan role asli. |
| 2 | `netlify/functions/entitlement.js` | Respons menambah `openAccess`, `effectiveRole`, `openAccessTier`, `adminOnlyFeatures`, `accessNote`. Field `role` tetap role **asli**. |
| 3 | `index.html` — `loadEntitlement()` | Menyimpan `openAccess` / `effectiveRole` / `accessNote` dari server. Tidak memutuskan apa pun sendiri. |
| 4 | `index.html` — `applyPremiumUI()` | Label jujur: pill jadi `AKSES TERBUKA` (bukan `PREMIUM ✓`), kartu role tetap menampilkan role asli, sub-teks jadi `Akses terbuka · tahap pengujian`. |
| 5 | `tests/integration/server.js` | Mock `/entitlement` berhenti memakai salinan kebijakan sendiri; sekarang memanggil `_lib/entitlements.js` yang asli. |
| 6 | `tests/unit/role-auth.js` | Kebijakan lama tetap diuji dengan `TERMINAL_OPEN_ACCESS=false`; ditambah 6 tes batas mode terbuka. |
| 7 | `tests/integration/browser.js` | §2b ditulis ulang: mode terbuka + bukti gate bisa dihidupkan ulang. |

**Tidak ada perubahan pada:** `firestore.rules`, model data, koleksi Firestore,
role di database, custom claim, konfigurasi Firebase project, maupun apa pun
yang berkaitan dengan Community.

---

## 3. Mengapa ini bukan `return true`

Direktif §2 melarang mengganti masalah dengan `return true` membabi buta.
Yang dilakukan di sini adalah **elevasi role efektif**, bukan pelumpuhan
pemeriksaan. Mesin perizinan tetap utuh dan tetap menolak:

| Hal | Status saat akses terbuka | Diuji di |
|-----|---------------------------|----------|
| Pengguna anonim (tanpa ID token) | **401** di semua endpoint data | `role-auth.js` §E |
| `admin_panel`, `publish_research`, `manage_news_events` | **khusus admin**, member/premium/vip ditolak | `role-auth.js` §A2 |
| Akun dinonaktifkan admin (`disabled`) | **403** di guard, sebelum perhitungan fitur | `role-auth.js` §A2 |
| Role `admin` | tidak diturunkan jadi `vip` | `role-auth.js` §A2 |
| Role asli pengguna | tidak diubah di DB maupun claim | `role-auth.js` §A2 |
| Rate limit per endpoint | tetap berlaku | `run.js` |
| Verifikasi tanda tangan RS256 ID token | tetap berlaku | `role-auth.js` §B |

`OPEN_ACCESS_TIER` sengaja disetel `vip` — satu tingkat **di bawah** `admin`.
Ada tes yang gagal kalau seseorang menaikkannya ke `admin`.

---

## 4. Cara mengembalikan gate membership

Satu env var di Netlify, tanpa perubahan kode:

```
TERMINAL_OPEN_ACCESS = false
```

Nilai yang dikenali sebagai "matikan akses terbuka": `false`, `0`, `off`, `no`
(tidak peka huruf besar/kecil, spasi di tepi diabaikan). Nilai lain — termasuk
variabel yang tidak diset — berarti akses terbuka **aktif**.

Setelah diset, deploy ulang (atau `netlify env:set` lalu trigger redeploy).
Kebijakan `FEATURE_POLICY` lama langsung berlaku kembali: `ai_auto_signal` dan
`telegram_alerts` kembali butuh `premium`.

Bukti bahwa jalur ini benar-benar bekerja: tes browser
`GATE BISA DIHIDUPKAN ULANG: TERMINAL_OPEN_ACCESS=false mengunci lagi`.

---

## 5. Yang perlu diputuskan saat integrasi Community

Daftar ini yang perlu dijawab pemilik sebelum gate dinyalakan kembali:

1. **Sumber kebenaran role.** Saat ini: custom claim → `users/{uid}.role` →
   `member`. Kalau membership Community yang menentukan, perlu diputuskan
   apakah Community menulis custom claim (disarankan — ikut di dalam token,
   terverifikasi kriptografis) atau Terminal membaca koleksi Community
   (perlu akses lintas project, dan **tidak** boleh dilakukan dengan
   menggabungkan Rules kedua sistem secara membabi buta).
2. **Pemetaan tier.** Nama tier Community → `member` / `premium` / `vip` /
   `admin`. Pemetaan ini satu-satunya hal yang perlu ditulis, karena seluruh
   perizinan sudah berjalan dari `FEATURE_POLICY`.
3. **Perlakuan akun tanpa membership Community.** Jatuh ke `member`, atau
   ditolak masuk? Saat ini default-nya `member` (fail closed ke tier terendah,
   bukan ke tier tertinggi).
4. **Siapa admin pertama.** Masih blocker B-5 di `docs/BLOCKERS.md`.

---

## 6. Batas yang tidak boleh dilewati

Dicatat di sini supaya tidak hilang saat tahap berikutnya:

- Jangan mengubah role atau membership utama di MSFX Private Chat Community.
- Jangan menggabungkan Firestore Rules Community dan Terminal tanpa audit
  per-koleksi; keduanya punya model data berbeda.
- Jangan membuat endpoint data publik untuk "mempermudah" integrasi —
  endpoint itu memakai kuota API berbayar dan sudah pernah jadi open proxy.
- Jangan menghapus `effectiveRole()` lalu menyebar `return true`; mematikan
  gate harus tetap lewat satu titik yang bisa dibalik.
