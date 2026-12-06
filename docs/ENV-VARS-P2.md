# ENVIRONMENT VARIABLES — MSFX Ecosystem Phase 2

Semua variabel di bawah dipasang di **satu tempat**:

> Netlify Dashboard → site MSFX Private Chat Community →
> **Site configuration → Environment variables**

Tidak ada nilai rahasia yang boleh masuk ke `netlify.toml`, `index.html`,
`terminal/index.html`, atau repository.

Setelah mengubah env var, **deploy ulang** (atau *Trigger deploy → Clear cache
and deploy site*). Netlify tidak menerapkan env var baru ke function yang
sudah ter-deploy tanpa redeploy.

---

## 1. Yang WAJIB ditambahkan untuk Phase 2

| Variabel | Nilai | Tanpa ini |
|---|---|---|
| `TERMINAL_SERVICE_ACCOUNT` | JSON service account project **`msfx-terminal-pro2`**, satu baris | Bridge membalas **503** `not_configured`, blocker I-1. Tidak ada sesi Terminal yang bisa dibuat |
| `COMMUNITY_PROJECT_ID` | `msfx-community` | Default-nya sudah `msfx-community`, jadi aman dikosongkan. Isi hanya kalau memakai project staging |
| `FIREBASE_PROJECT_ID` | `msfx-terminal-pro2` | Setiap ID token Terminal ditolak → **semua** endpoint data 401, tanpa pesan error di layar login. Panel **Settings → Diagnostik Sistem** menampilkan ⚠ PROJECT TIDAK COCOK |
| `TERMINAL_OPEN_ACCESS` | **`false`** | Gate membership tetap TERBUKA (default-nya aktif). Seluruh member yang bisa masuk Terminal akan dinaikkan ke tier uji `vip` dan mendapat AI Auto Signal + Telegram alerts tanpa membership. **Ini wajib di-set sebelum rilis** |

### Cara membuat `TERMINAL_SERVICE_ACCOUNT` (blocker I-1)

1. Google Cloud Console → pilih project **`msfx-terminal-pro2`**
2. **IAM & Admin → Service Accounts → Create service account**
   - Nama: `msfx-terminal-bridge`
3. **Grant this service account access to project** — peran minimum:
   - **Service Account Token Creator** (`roles/iam.serviceAccountTokenCreator`)

   Itu saja. **Jangan** beri Firestore Admin, Editor, atau Owner.
   Bridge hanya menandatangani custom token; ia tidak membaca dan tidak
   menulis satu dokumen pun. Memberi peran lebih luas berarti satu kebocoran
   env var menjadi akses penuh ke database, melewati Firestore Rules.
4. **Keys → Add key → Create new key → JSON** → unduh
5. Buka berkas JSON itu, salin **seluruh isinya**, tempel sebagai nilai
   `TERMINAL_SERVICE_ACCOUNT` di Netlify.
   - Netlify menerima JSON multi-baris. Kalau tool Anda memaksa satu baris,
     bentuk dengan `\n` ter-escape pada field kunci privatnya juga diterima — kode sudah menanganinya (diuji di
     `tests/p2-bridge-token.test.js` §E).
6. Hapus berkas JSON dari komputer Anda setelah ditempel.

**Verifikasi setelah deploy:** buka tab Terminal sebagai akun VIP. Kalau
muncul pesan yang menyebut `TERMINAL_SERVICE_ACCOUNT`, variabelnya belum
terbaca function. Bridge membedakan kasus ini (503 `not_configured` +
`blocker: "I-1"`) dari bug, supaya tidak tertukar.

---

## 2. Yang WAJIB DIPINDAHKAN dari site Netlify Terminal yang lama

Function Terminal sekarang berjalan di site Community, jadi key provider harus
ada **di site Community**. Kalau terlewat, modul datanya mati tanpa pesan
yang jelas selain `NOT CONNECTED` di `tp2-health`.

| Variabel | Dipakai oleh | Provider | Kalau kosong |
|---|---|---|---|
| `TWELVE_DATA_API_KEY` | `tp2-quote` | Twelve Data (8 req/mnt, 800/hari) | Forex, metal, index spot tidak terisi |
| `FINNHUB_API_KEY` | `tp2-cryptoquote`, `tp2-news` | Finnhub (60 req/mnt) | Crypto quote & news feed mati |
| `FRED_API_KEY` | `tp2-intelfeed`, `tp2-fedwatch` | FRED (120 req/mnt, gratis) | CPI/PCE/NFP/UNRATE/DGS, jadwal rilis, Fed target rate mati |

> 🔴 **Blocker B-1 masih terbuka:** API key Finnhub yang lama pernah tersaji
> ke setiap pengunjung lewat `index.html` publik dan **masih aktif sampai Anda
> mencabutnya**. Urutan yang benar: buat key baru → set di Netlify → deploy →
> **baru** cabut yang lama. Prosedur: `terminal-src/docs/KEY_ROTATION.md` §1.

---

## 3. Yang sudah ada di site Community — jangan diubah

| Variabel | Dipakai oleh | Catatan |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | `push`, `points`, `store`, `game`, `recruit`, `news` | Service account project **Community**. **TIDAK** dipakai oleh jalur integrasi Phase 2 — bridge membaca role dengan ID token pengguna, bukan dengan kunci ini |

---

## 4. Opsional

| Variabel | Default | Kapan diisi |
|---|---|---|
| `REQUIRE_AUTH` | kosong = `true` | Isi `false` **hanya** untuk debugging lokal. Mematikannya menjadikan seluruh endpoint data proxy terbuka yang memakai kuota API Anda. `tp2-health` melaporkannya sebagai peringatan |
| `ALLOWED_ORIGINS` | kosong = same-origin saja | Isi hanya kalau function dipanggil dari domain lain. Setelah Phase 2, Terminal **same-origin**, jadi biarkan kosong |
| `TERMINAL_PROJECT_ID` | `FIREBASE_PROJECT_ID` | Hanya untuk staging dengan project Terminal berbeda. Dipakai memeriksa bahwa `TERMINAL_SERVICE_ACCOUNT` berasal dari project yang benar |
| `FEDFUNDS_FUTURES_PROVIDER`, `FEDFUNDS_FUTURES_API_KEY` | kosong | Belum ada provider free tier untuk kontrak 30-Day Fed Funds futures; `tp2-fedwatch` mengembalikan `probabilities: null` sampai ini diisi dan `fetchFuturesCurve()` diimplementasikan |
| `FIREBASE_JWKS_URL`, `FIRESTORE_REST_BASE`, `COMMUNITY_FIRESTORE_REST_BASE` | endpoint Google | **Hanya untuk pengujian.** Jangan diisi di produksi — ini titik penyuntikan kalau diarahkan ke host lain |

---

## 5. Daftar periksa deploy (salin-tempel)

```
[ ] TERMINAL_SERVICE_ACCOUNT   = {JSON service account msfx-terminal-pro2}
[ ] FIREBASE_PROJECT_ID        = msfx-terminal-pro2
[ ] TERMINAL_OPEN_ACCESS       = false          ← WAJIB sebelum rilis
[ ] COMMUNITY_PROJECT_ID       = msfx-community (opsional, default sama)
[ ] TWELVE_DATA_API_KEY        = {dipindah dari site Terminal lama}
[ ] FINNHUB_API_KEY            = {KEY BARU — key lama wajib dicabut, B-1}
[ ] FRED_API_KEY               = {dipindah dari site Terminal lama}
[ ] FIREBASE_SERVICE_ACCOUNT   → biarkan apa adanya (sudah ada, jangan disentuh)
[ ] REQUIRE_AUTH               = (biarkan kosong)
[ ] ALLOWED_ORIGINS            = (biarkan kosong)
[ ] Trigger deploy setelah semua env var tersimpan
```

Verifikasi: buka `/.netlify/functions/tp2-health` — ia melaporkan
`configured: true/false` per variabel **tanpa menampilkan nilainya**.
