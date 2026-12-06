# MATRIKS ROLE-FEATURE — MSFX Ecosystem Phase 2

Dokumen ini adalah matriks yang dapat diaudit, sesuai TAHAP 4:
*"Buat satu matriks role-feature yang dapat diaudit. Jangan mengasumsikan
semua role memiliki akses sama."*

**Satu sumber kebenaran di kode:**
- Pemetaan role: `netlify/functions/_lib/role-map.js`
- Kebijakan fitur: `netlify/functions/_lib/entitlements.js` (`FEATURE_POLICY`)

Frontend tidak punya salinan keduanya. Kalau dokumen ini berbeda dari kedua
berkas itu, **kode yang berlaku** — dan dokumen ini yang salah. Tabel di
bawah diverifikasi oleh `tests/p2-entitlement.test.js` §A dan
`tests/p2-bridge-token.test.js` §A/§F.

---

## 1. Keputusan Founder yang dikodekan (17 Oktober 2026)

| # | Keputusan | Konsekuensi |
|---|---|---|
| 1 | **MEMBER umum tidak boleh membuka Terminal sama sekali** (tafsir harfiah TAHAP 4) | Ditolak di bridge dengan 403 `tier_too_low`. iframe Terminal tidak dimuat. Tidak ada sesi Terminal yang terbentuk |
| 2 | **PRIORITY adalah tier membership baru di atas VIP, di bawah ADMIN** | Role baru di Community (butuh Rules usulan P2), dan tier baru `priority` di Terminal |
| 3 | Akun tanpa profil Community | **Ditolak** (fail closed), bukan diturunkan ke member |
| 4 | Topologi | Satu Netlify site, Terminal di `/terminal/` |

---

## 2. Peringkat role

### Community (`profiles/{uid}.role`)

| Role | Peringkat | Jenis | Badge di Community |
|---|---|---|---|
| `FOUNDER` | 6 | staf | centang biru |
| `ADMIN` | 5 | staf | centang biru |
| `ANALYST` | 4 | staf | chip |
| `MODERATOR` | 3 | staf | chip |
| `PRIORITY` | 2 | **membership (BARU)** | belum ada — lihat §6 |
| `VIP` | 1 | membership | centang kuning |
| `MEMBER` | 0 | membership | tanpa badge |
| `PREMIUM` | → alias `VIP` | data lama | centang kuning |

> **Catatan peringkat.** PRIORITY disisipkan pada peringkat 2 dan
> MODERATOR/ANALYST/ADMIN/FOUNDER digeser naik satu, sehingga urutan
> membership menjadi `MEMBER < VIP < PRIORITY` seperti yang diputuskan.
> Batas penyorotan daftar member (`rank >= 3` pada v48) harus ikut menjadi
> `rank >= 4` agar himpunan yang disorot tetap sama persis seperti sebelumnya
> (ANALYST, ADMIN, FOUNDER) — lihat `CHANGED-FILES-P2.md`.
>
> **Perlu dikonfirmasi:** apakah PRIORITY seharusnya berada di atas MODERATOR
> dan ANALYST? Keputusan Anda berbunyi "di atas VIP, di bawah ADMIN", dan
> MODERATOR/ANALYST adalah role *fungsi staf*, bukan tier membership. Yang
> dikodekan sekarang menempatkan PRIORITY di bawah keduanya. Kalau yang
> dimaksud di atas keduanya, ubah `COMMUNITY_ROLES` di `_lib/role-map.js` —
> ini tidak mengubah hak akses Terminal mana pun, hanya urutan tampilan.

### Terminal (`ROLE_RANK` di `_lib/entitlements.js`)

| Role | Peringkat | Dari Community |
|---|---|---|
| `disabled` | −1 | akun ditolak / dinonaktifkan |
| `member` | 0 | **tidak pernah** dihasilkan bridge — hanya akun Terminal lama |
| `premium` | 1 | MODERATOR |
| `vip` | 2 | VIP, PREMIUM (alias) |
| `priority` | 3 | PRIORITY, ANALYST |
| `admin` | 4 | ADMIN, FOUNDER |

---

## 3. Pemetaan role Community → Terminal

| Community | → Terminal | Boleh masuk Terminal? | Alasan |
|---|---|---|---|
| `FOUNDER` | `admin` | ✅ | Hak istimewa penuh |
| `ADMIN` | `admin` | ✅ | Sesuai hak admin |
| `ANALYST` | `priority` | ✅ | Butuh seluruh data pasar & makro untuk riset; panel admin tetap tertutup |
| `MODERATOR` | `premium` | ✅ | Tugasnya moderasi; dapat data dasar, bukan sinyal otomatis |
| `PRIORITY` | `priority` | ✅ | Tier membership di atas VIP |
| `VIP` | `vip` | ✅ | Tier berbayar |
| `PREMIUM` (alias lama) | `vip` | ✅ | Mengikuti alias Community |
| `MEMBER` | — | ❌ **403 `tier_too_low`** | Keputusan Founder #1 |
| `status != 'active'` | — | ❌ **403 `inactive`** | Akun nonaktif, apa pun role-nya |
| role tak dikenal | — | ❌ **403 `unknown_role`** | Tidak ditebak |
| tanpa profil Community | — | ❌ **403 `no_profile`** | Bukan member MSFX |
| akun Terminal lama (`uid` tanpa prefix `c_`) | `disabled` | ❌ nol fitur | Lihat `MIGRASI-AKUN-P2.md` |

---

## 4. Matriks fitur

Kolom = role Community. `TERMINAL_OPEN_ACCESS=false` (kondisi produksi).

| Fitur Terminal | Min. role | MEMBER | MODERATOR | VIP | PRIORITY | ANALYST | ADMIN | FOUNDER |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **Membuka Terminal** | — | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `market_data` — harga, chart, intelligence | `premium` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `macro_data` — FRED, FedWatch, kalender | `premium` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `news_feed` | `premium` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `journal` | `premium` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `portfolio` | `premium` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `community_chat` | `premium` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `war_room` | `premium` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `ai_auto_signal` — AI Auto Signal Feed | `vip` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `telegram_alerts` — sinyal ke Telegram pribadi | `vip` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `admin_panel` | `admin` | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| `publish_research` | `admin` | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| `manage_news_events` | `admin` | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |

**Perubahan terhadap kebijakan Terminal v2.5.0:**

| Fitur | Sebelum | Sesudah | Mengapa |
|---|---|---|---|
| `ai_auto_signal` | `premium` | **`vip`** | Tier berbayar Community adalah VIP/PRIORITY. `premium` kini hanya dihasilkan oleh MODERATOR (role fungsi staf), yang tidak seharusnya mendapat sinyal otomatis berbayar |
| `telegram_alerts` | `premium` | **`vip`** | Sama |
| 7 fitur dasar | `member` | **`premium`** | MEMBER tidak pernah mendapat sesi. Membiarkan di `member` berarti akun Terminal **lama** (role default `member`) tetap bisa menarik data provider berbayar tanpa membership Community — lubang yang ditutup di sini |

Diuji dua arah di `terminal-src/tests/unit/role-auth.js` §E: tier cukup lolos,
tier tidak cukup ditolak **sebelum provider dipanggil**.

---

## 5. PRIORITY belum punya fitur eksklusif — disengaja

`priority` berperingkat di atas `vip` tetapi saat ini memperoleh hak yang
sama. Mengikuti pola yang sudah ada untuk VIP di `docs/ROLE_SYSTEM.md` §2:
peringkatnya sudah lebih tinggi, jadi begitu Anda menentukan fitur khusus
PRIORITY, cukup tulis `'priority'` pada barisnya di `FEATURE_POLICY` — tidak
ada perubahan kode lain, frontend dan backend otomatis ikut.

**Saya tidak mengarang fitur PRIORITY yang belum Anda tentukan.** Direktif
TAHAP 4 menyatakan hanya fitur yang *secara eksplisit* diizinkan kebijakan
Founder yang boleh diberikan.

---

## 6. Yang masih perlu Anda kerjakan agar PRIORITY benar-benar ada

| # | Tindakan | Di mana | Catatan |
|---|---|---|---|
| 1 | Deploy Rules usulan P2 Community | `firestore-rules-community-P2-USULAN.txt` | Tanpa ini, Founder/Admin **tidak bisa** menetapkan role PRIORITY — Rules menolak tulisannya |
| 2 | Tambahkan PRIORITY ke `ROLE_META`, `ROLE_ALIAS`, `ASSIGNABLE`, dan badge di `index.html` Community | lihat `CHANGED-FILES-P2.md` | Dropdown "ATUR ROLE" dan badge; belum dikerjakan di kandidat ini karena menyentuh UI Community dan sebaiknya diuji sebagai satu tahap tersendiri setelah bridge terbukti |
| 3 | Geser batas penyorotan daftar member dari `rank >= 3` ke `rank >= 4` | `index.html` Community | Agar himpunan yang disorot tetap sama |
| 4 | Putuskan apakah PRIORITY di atas MODERATOR/ANALYST (§2) | `_lib/role-map.js` | Tidak mengubah hak akses Terminal |
| 5 | Putuskan fitur eksklusif PRIORITY (kalau ada) | `_lib/entitlements.js` | Satu baris |

**Penting:** pemetaan PRIORITY → `priority` **sudah aktif** di backend dan
sudah diuji. Jadi begitu butir 1–2 selesai, member PRIORITY langsung
mendapat akses yang benar tanpa perubahan backend.

---

## 7. Cara mengaudit matriks ini terhadap kode

```bash
# 1. Pemetaan role + kebijakan akses (43 kasus)
node tests/p2-bridge-token.test.js

# 2. Matriks fitur lewat endpoint sungguhan + pencabutan izin (24 kasus)
node tests/p2-entitlement.test.js

# 3. Kebijakan fitur per role, tanpa jaringan (52 kasus)
node terminal-src/tests/unit/role-auth.js
```

Kalau Anda mengubah tabel di §4, ketiga suite itu akan **gagal** sampai
`FEATURE_POLICY` dan `ROLE_MAP` ikut diubah. Itu memang tujuannya: matriks ini
tidak bisa menyimpang dari kode tanpa ada yang berubah merah.
