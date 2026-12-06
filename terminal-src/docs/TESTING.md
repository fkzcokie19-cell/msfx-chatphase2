# PANDUAN PENGUJIAN — MSFX Terminal Pro2

Hasil uji yang sudah dijalankan: `TEST_RESULTS.md` (dengan log mentah di
`docs/test-logs/`).

Dokumen ini: cara menjalankan ulang + **apa yang belum diuji dan harus Anda uji
sendiri**.

---

## Ringkas

```bash
cd msfx-terminal-pro2
npm install                      # hanya perlu untuk uji Rules (emulator)

npm test                         # 50 unit + 42 role/auth           — TIDAK butuh jaringan
node tests/unit/syntax-check.js  # parse semua blok <script> di index.html
node tests/unit/secret-scan.js   # pindai kebocoran secret (termasuk backup/)
node tests/rules/lint.js         # 19 pemeriksaan statis Firestore Rules
node tests/integration/browser.js    # 33 uji browser (Chromium headless)
npm run test:rules               # 88 uji Rules di emulator  ← BELUM PERNAH DIJALANKAN
node tests/integration/providers.js https://<situs-anda>.netlify.app   # setelah deploy
```

**Total yang bisa dijalankan tanpa jaringan: 147 kasus.** Keempat suite
pertama selesai di bawah satu menit — jalankan sebelum setiap deploy.

Butuh Node ≥ 20. Uji browser butuh Playwright + Chromium.
Uji Rules butuh Java (emulator Firebase berjalan di JVM).

---

> **Checklist Rules yang lebih rinci** (termasuk uji manual di produksi dan
> dokumentasi operasi Admin SDK) ada di **`RULES_CHECKLIST.md`**.

## A. UJI FIRESTORE RULES — **WAJIB, BELUM DIJALANKAN**

### Kenapa belum dijalankan

Lingkungan tempat perbaikan ini dikerjakan memblokir `npm install`
(egress proxy menolak `registry.npmjs.org` dengan HTTP 403), sehingga
`@firebase/rules-unit-testing` dan `firebase-tools` tidak bisa dipasang.
Saya **tidak** menandai Rules ini "lulus uji" — suite-nya ditulis lengkap dan
siap jalan, tapi belum pernah dieksekusi.

**Jalankan ini sebelum deploy Rules ke produksi.** Perkiraan waktu: 3 menit.

```bash
cd msfx-terminal-pro2
npm install
npm run test:rules
```

Yang terjadi: `firebase emulators:exec --only firestore` menyalakan emulator
Firestore lokal, memuat `firestore.rules`, lalu menjalankan 60 kasus di
`tests/rules/run.js`.

### 88 kasus yang diuji

| § | Skenario | Jumlah |
|---|---|---|
| 1 | Akses tanpa login — semua operasi harus ditolak | 7 |
| 2 | User terhadap datanya sendiri — harus boleh | 10 |
| 3 | User terhadap data user LAIN — harus ditolak (termasuk **token Telegram**) | 10 |
| 4 | Eskalasi role & field terkunci — `isAdmin`, `disabled`, `email`, `createdAt` | 10 |
| 5 | Admin — yang memang boleh (list users, nonaktifkan akun) | 4 |
| 6 | Community chat — spoofing uid, panjang teks, timestamp, edit, hapus | 9 |
| 7 | News events — tulis admin saja | 6 |
| 8 | Content research — draft tidak bocor, publish admin saja | 6 |
| 9 | Akun dinonaktifkan — tidak bisa menulis apa pun | 5 |
| 10 | Koleksi tak terdefinisi — default deny | 4 |
| **11** | **Role membership (member/premium/vip/admin)** | **16** |

Kasus yang menutup celah lama ditandai `[CELAH LAMA]` di output.

### Kalau ada yang gagal

Output menyebut nama kasus dan pesannya. Perbaiki `firestore.rules`, jalankan
ulang. **Jangan deploy Rules yang belum hijau** — satu aturan yang terlalu
longgar bisa membuka seluruh koleksi.

### Uji manual (kalau emulator tidak bisa dijalankan)

Minimal lakukan ini di dua akun nyata (A dan B), lewat tab Console browser:

```js
// Login sebagai A. Harus GAGAL semua:
await firebase.firestore().doc('users/<UID_B>').get()                      // permission-denied
await firebase.firestore().doc('users/<UID_B>/private/settings').get()     // permission-denied  ← paling penting
await firebase.firestore().collection('users').get()                       // permission-denied
await firebase.firestore().doc('users/<UID_A>').set({isAdmin:true},{merge:true})  // permission-denied
await firebase.firestore().collection('news_events').add({title:'x',time:Date.now(),impact:'high',createdBy:'<UID_A>',createdAt:Date.now()})  // permission-denied

// Harus BERHASIL:
await firebase.firestore().doc('users/<UID_A>').get()
await firebase.firestore().doc('users/<UID_A>/private/settings').get()
await firebase.firestore().collection('members').get()
```

---

## B. VERIFIKASI PROVIDER SETELAH DEPLOY — **WAJIB**

Semua provider berstatus `LIVE (PENDING VERIFY)` di `MODULE_STATUS.md` belum
pernah dipanggil sungguhan (API key belum ada; egress build terbatas).

```bash
node tests/integration/providers.js https://<situs-anda>.netlify.app
```

Yang diperiksa: kesehatan env var, harga forex & crypto, penolakan simbol di
luar allowlist, seri FRED, jadwal FOMC, `probabilities === null`,
`forecast === null`, item berita punya timestamp, dan **tidak ada API key yang
bocor di respons function**.

Setelah ini, perbarui `MODULE_STATUS.md` sesuai hasil nyata.

---

## C. UJI YANG SUDAH DIJALANKAN (bisa diulang kapan saja)

### C1. Unit test Netlify Functions — 50 kasus, lulus

```bash
npm test
```
`fetch` global di-stub, jadi deterministik dan tidak memakai kuota API.
Mencakup: timeout/retry/backoff, redaksi secret di pesan error, cache TTL,
request dedup, stale-on-error, rate limit, method guard, CORS, allowlist simbol,
penanganan `{status:"error"}` dari Twelve Data, `c:0/pc:0` dari Finnhub,
pembuangan item berita tanpa timestamp, `forecast` selalu null, jadwal FOMC
2026/2027/2028, dan `probabilities === null`.

### C2. Syntax check `index.html` — lulus

```bash
node tests/unit/syntax-check.js
```
Mem-parse setiap blok `<script>` inline dengan parser V8 (tanpa mengeksekusi).
**Penting untuk file ini**: satu IIFE sepanjang 11.584 baris berarti satu error
sintaks menghentikan seluruh aplikasi — termasuk login dan semua menu.

### C3. Secret scan — 0 FATAL

```bash
node tests/unit/secret-scan.js
```
Memindai seluruh file teks terhadap key Finnhub lama, private key PEM, service
account, bot token Telegram, query string berisi key, dan file `.env` yang ikut
terbawa. Firebase Web API key dilaporkan sebagai **INFO**, bukan pelanggaran.

### C4. Uji browser — 33 kasus, lulus

```bash
node tests/integration/browser.js
```
Chromium headless, Firebase di-stub (SDK gstatic tidak bisa dimuat di lingkungan
uji), Netlify Functions dilayani mock server dengan **bentuk respons yang sama**
seperti function sungguhan — jadi ini sekaligus menguji kontrak frontend↔function.

Mencakup: boot tanpa error fatal, login, **27 halaman dibuka satu per satu**,
canvas War Room benar-benar menggambar piksel, status `INSUFFICIENT DATA` yang
jujur, toggle reduced-motion, **animasi berhenti saat panel tidak terlihat**,
mode tanpa API key, tidak ada request ke `finnhub.io`/`allorigins.win`, tidak ada
key di DOM, dan layout iPhone 390×844 tanpa overflow horizontal.

> Uji ini menemukan **3 bug nyata** yang tidak terlihat dari membaca kode — dua
> di antaranya mematikan seluruh aplikasi. Lihat `AUDIT.md` §6. **Jalankan
> setiap kali Anda mengubah `index.html`.**

### C5. Screenshot

```bash
node tests/integration/screenshot.js
```
Hasil di `docs/screenshots/`.

---

## D. YANG TIDAK BISA DIUJI OTOMATIS — CHECKLIST MANUAL

Beri tanda centang setelah deploy.

### D1. Autentikasi (Firebase nyata, bukan mock)

- [ ] Register akun baru → dokumen `users/{uid}` terbentuk dengan `isAdmin:false`, `disabled:false`
- [ ] Register juga membuat `members/{uid}` berisi `{name, joinedAt}` saja
- [ ] Login dengan password salah → pesan "Email atau kata sandi salah"
- [ ] Login dengan email belum terdaftar → pesan yang sama (tidak membocorkan email mana yang terdaftar)
- [ ] Logout → kembali ke layar login, listener Firestore terlepas (tidak ada write setelah logout)
- [ ] Refresh halaman saat login → sesi pulih tanpa login ulang
- [ ] Admin nonaktifkan akun B → **B otomatis ter-logout** dalam beberapa detik
- [ ] B coba login lagi → ditolak dengan pesan "Akun ini telah dinonaktifkan"

### D2. Chart & widget pihak ketiga

TradingView adalah iframe eksternal — tidak dimuat di lingkungan uji.

- [ ] Halaman Charts: widget tampil
- [ ] Ganti simbol & timeframe → chart ikut berubah
- [ ] Pindah tab lalu kembali → **chart tidak diinisialisasi ulang berkali-kali** (lihat Network/Memory)

### D3. Perilaku jangka panjang (tidak bisa disimulasikan cepat)

- [ ] Biarkan terminal terbuka **30 menit**: War Room berpindah dari `INSUFFICIENT DATA` ke status nyata
- [ ] Biarkan **2 jam**: timeframe 1H/4H punya cukup sampel
- [ ] Pantau memori (DevTools → Memory) selama 1 jam: tidak ada pertumbuhan terus-menerus (kebocoran listener)
- [ ] Matikan Wi-Fi 5 menit → badge berubah `LIVE` → `DELAYED` → `STALE`/`DATA OFFLINE`, **tidak tetap "Live"**
- [ ] Nyalakan lagi → pulih sendiri tanpa reload

### D4. Kuota provider

- [ ] Buka terminal di 3 tab sekaligus 10 menit → tidak ada 429 beruntun (cache + dedup bekerja)
- [ ] Twelve Data dashboard: pemakaian harian jauh di bawah 800

### D5. Perangkat nyata

Uji browser sudah mencakup ukuran iPhone, tapi bukan Safari sungguhan.

- [ ] **iPhone Safari** — scroll, War Room, chart, keyboard saat mengisi form
- [ ] **iPhone PWA/WebView** (kalau dipakai)
- [ ] **Android Chrome**
- [ ] Mode hemat daya: animasi War Room tidak membuat ponsel panas
- [ ] Setting iOS *Reduce Motion* aktif → animasi otomatis mati

### D6. Alur admin

- [ ] Login admin → menu Admin muncul; user biasa → tidak
- [ ] Admin tambah event countdown → muncul untuk semua user
- [ ] **User biasa** coba tambah event → toast "Khusus admin", tidak ada `permission-denied` yang membingungkan
- [ ] Admin publish Research → muncul di Research Desk semua user
- [ ] Draft (`published:false`) **tidak** terlihat user biasa

### D6b. Role & membership (BARU di v2.2)

- [ ] Akun baru otomatis `member`; AI Auto Signal **terkunci**
- [ ] Inspect Element pada panel terkunci: **tidak ada data sinyal di DOM**
- [ ] Settings → Status Akun berbunyi **Member** (bukan "Full Access")
- [ ] Settings → Diagnostik Sistem: semua baris hijau
- [ ] Naikkan `role` ke `premium` di Firestore → reload → panel terbuka
- [ ] Turunkan kembali ke `member` → reload → terkunci lagi
- [ ] Matikan koneksi saat login → kartu berbunyi "BELUM TERVERIFIKASI" dan
      fitur premium **tetap tertutup** (fail closed)
- [ ] Di Console: `fetch('/.netlify/functions/quote?symbol=EUR/USD')` **tanpa**
      header Authorization → **401**

### D7. Telegram

- [ ] Simpan bot token → tersimpan di `users/{uid}/private/settings` (cek Firebase Console)
- [ ] Field `telegramBotToken` **tidak ada** di `users/{uid}`
- [ ] Tombol "Tes" → pesan masuk ke Telegram
- [ ] Token dengan format salah → ditolak dengan pesan jelas, tidak tersimpan
- [ ] Login akun lain → halaman Settings **kosong** (tidak membaca token orang lain)
