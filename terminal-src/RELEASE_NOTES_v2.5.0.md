# MSFX Terminal Pro2 v2.5.0 — KANDIDAT RILIS
## Pindah ke Firebase project resmi `msfx-terminal-pro2`

> **Bukan production-ready.** Registrasi sungguhan BELUM pernah diuji, dan
> lima prasyarat di Firebase Console/Netlify belum dikerjakan. Lihat
> §Prasyarat dan `docs/BLOCKERS.md`.

---

## 1. Apa yang berubah

Hanya konfigurasi. Tidak ada UI, fitur, modul, atau logika Firestore Rules
yang diubah — seluruh 74 uji browser v2.4.0 tetap lulus tanpa penyesuaian.

```js
const MSFX_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBQesR3PV-L0KoA1tb9m73-8nHczK19gZw",
  authDomain: "msfx-terminal-pro2.firebaseapp.com",
  projectId: "msfx-terminal-pro2",
  storageBucket: "msfx-terminal-pro2.firebasestorage.app",
  messagingSenderId: "313548552731",
  appId: "1:313548552731:web:d7f7fb5f74820d056616be"
};
```

`measurementId` tidak diisi — config dari Founder tidak menyertakannya.
Tidak dipakai ulang dari project lama, tidak ditebak.

Project lama `msfx-terminal-corp` **tidak dihapus dan tidak dibaca**.
`backup/index.BASELINE-original.html` sengaja dibiarkan memakai config lama
supaya jalur rollback tetap utuh.

---

## 2. KONFIGURASI NETLIFY YANG DIPERLUKAN

| Env var | Nilai | Wajib | Akibat kalau salah/kosong |
|---|---|---|---|
| **`FIREBASE_PROJECT_ID`** | **`msfx-terminal-pro2`** | ✅ **kritis** | Login sukses tapi **semua endpoint data 401** — terminal kosong tanpa pesan error |
| `TWELVE_DATA_API_KEY` | key Anda | untuk harga FX/metal | Modul terkait → NOT CONFIGURED |
| `FRED_API_KEY` | key Anda | untuk makro | FedWatch/Macro → NOT CONFIGURED |
| `FINNHUB_API_KEY` | key **baru** | opsional | Lihat B-1 (key lama bocor, harus dirotasi) |
| `TERMINAL_OPEN_ACCESS` | kosong = terbuka | opsional | Set `false` sebelum peluncuran berbayar (B-6) |
| `REQUIRE_AUTH` | kosong = wajib | — | **Jangan** diisi `false` di produksi |

Daftar lengkap beserta penjelasan: `docs/ENV_VARS.md`.

**`FIREBASE_PROJECT_ID` tidak ikut berubah sendiri saat config frontend
diganti.** Itu env var terpisah di dashboard Netlify.

---

## 3. PRASYARAT di Firebase Console — kerjakan SEBELUM menguji

| # | Hal | Di mana | Kalau terlewat |
|---|---|---|---|
| 1 | Aktifkan **Email/Password** | Authentication → Sign-in method | `auth/operation-not-allowed` |
| 2 | Buat **Firestore Database** | Firestore Database → Create database | Profil gagal disimpan |
| 3 | Deploy **Rules** | `npm run rules:deploy` | `permission-denied` pada semua tulis |
| 4 | Tambah domain Netlify | Authentication → Settings → Authorized domains | `auth/unauthorized-domain` |
| 5 | Set `FIREBASE_PROJECT_ID` | Netlify → Environment variables | Login sukses, **semua data 401** |

Rules **tidak** di-deploy otomatis oleh paket ini. Perintahnya:

```bash
firebase deploy --only firestore:rules,firestore:indexes --project msfx-terminal-pro2
```

---

## 4. LANGKAH PENGUJIAN REGISTRASI & PENYIMPANAN DATA

Prosedur lengkap (5 uji + tabel diagnosis error): `docs/FIREBASE_MIGRATION.md`.
Ringkasnya:

**Uji 1 — Registrasi.** Daftar dengan email baru. Lalu **verifikasi di
Console**, jangan hanya percaya layar:
- Authentication → Users: akun muncul dengan UID
- Firestore → `users/{uid}`: ada `name`, `email`, `createdAt`,
  `isAdmin:false`, `disabled:false`, `role:'member'`
- Firestore → `members/{uid}`: ada `name` + `joinedAt`

Kalau akun muncul di Authentication tetapi dokumen `users/{uid}` tidak ada:
Auth berhasil, Firestore gagal — hampir selalu Rules belum di-deploy.
**Jangan buat dokumen itu manual lewat Console** — itu menutupi kegagalan.

**Uji 2 — Login ulang.** Keluar, masuk lagi. Tidak boleh membuat dokumen baru.

**Uji 3 — Konsistensi project.** Settings → Diagnostik Sistem:

| Baris | Nilai benar |
|---|---|
| Firebase project (browser) | `msfx-terminal-pro2` hijau |
| Firebase project (server) | `msfx-terminal-pro2 · cocok` hijau |
| Role akun (dari server) | terisi, bukan "BELUM TERVERIFIKASI" |

Kalau merah **⚠ PROJECT TIDAK COCOK** → env var Netlify masih project lama.

**Uji 4 — Penyimpanan data.** Trading Journal → `users/{uid}/journal/{id}`;
Portfolio → `portfolio/main`; Price alert → `alerts/main`;
Telegram → `private/settings`; Chat → `community_chat/{id}`.

**Uji 5 — Admin pertama.** Rules melarang siapa pun mengangkat diri jadi
admin dari aplikasi. Set `isAdmin: true` manual di Firestore Console.

---

## 5. Hasil tes otomatis

**220 lulus · 0 gagal · 3 BLOCKED**

| Suite | Hasil |
|---|---|
| Unit Netlify Functions | PASS 50/50 |
| Role & autentikasi | PASS 51/51 |
| **Konfigurasi Firebase** | **PASS 26/26** |
| Syntax check | PASS 0 error |
| Secret scan | PASS 0 FATAL (4 info: Firebase Web API key = identifier publik) |
| Lint Firestore Rules | PASS 19/19 |
| BIG SCAN struktural | PASS 0 FATAL |
| Browser end-to-end | PASS 74/74 |
| Rules emulator (88 kasus) | **BLOCKED** — npm ditolak registry |
| Verifikasi provider | **BLOCKED** — host membalas `000` |
| Chart TradingView jalur sukses | **BLOCKED** — CDN tak terjangkau |
| **Registrasi Firebase sungguhan** | **BELUM DIUJI** — host Firebase `000` |

Yang dibuktikan uji konfigurasi: nilai persis seperti yang diberikan
(dibandingkan terhadap salinan terpisah, bukan terhadap kode yang diuji),
konsisten antar-field, tidak ada sisa project lama di berkas aktif, backup
baseline tetap utuh, tidak ada service account di HTML.

Yang **tidak** dibuktikan: bahwa akun bisa dibuat di project itu.

---

## 6. Rollback

Config lama masih utuh di `backup/index.BASELINE-original.html`.
Rollback frontend ±2 menit lewat riwayat deploy Netlify. Kalau rollback,
kembalikan juga `FIREBASE_PROJECT_ID` ke nilai lama — kalau tidak, akan
terjadi ketidakcocokan yang sebaliknya. Prosedur: `docs/ROLLBACK.md`.

---

## 7. Blocker yang menunggu Anda

| # | Hal |
|---|---|
| B-1 | Rotasi API key Finnhub lama (bocor) |
| B-2 | 88 kasus Rules emulator belum pernah jalan |
| **B-3** | **Verifikasi registrasi di project baru — 5 prasyarat + 5 uji di atas** |
| B-4 | Provider belum diverifikasi |
| B-5 | Akun admin pertama |
| B-6 | `TERMINAL_OPEN_ACCESS` masih terbuka |
| B-7 | Jalur sukses chart TradingView |
