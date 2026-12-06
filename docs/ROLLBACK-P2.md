# RENCANA ROLLBACK — MSFX Ecosystem Phase 2

Prinsip yang menentukan seluruh rencana ini: **tidak ada satu pun langkah
Phase 2 yang menghapus sistem lama.** Setiap jalur kembali di bawah bisa
ditempuh tanpa memulihkan data dan tanpa migrasi balik.

---

## 0. Yang TIDAK berubah, jadi tidak perlu dipulihkan

| Hal | Status |
|---|---|
| Akun & profil Community (`profiles`, `members_private`) | tidak disentuh |
| Seluruh data Community (rooms, stories, store, points, game) | tidak disentuh |
| Akun & data Terminal lama (`users/{uid-lama}` + subkoleksi) | **tidak dihapus** |
| Project Firebase | tetap dua, tidak ada migrasi akun |
| Firestore Rules produksi kedua project | tidak dideploy oleh pekerjaan ini |
| Site Netlify Terminal yang lama | tetap hidup (jangan dihapus) |
| Kode login/registrasi mandiri Terminal | **masih utuh di source**, hanya dimatikan lewat flag |

Karena itu rollback Phase 2 adalah soal **konfigurasi dan deploy**, bukan soal
data.

---

## 1. Tingkat 1 — Tutup gate membership (5 detik, tanpa deploy)

**Kapan:** ternyata terlalu banyak member mendapat fitur yang tidak
seharusnya.

```
Netlify → Environment variables → TERMINAL_OPEN_ACCESS = false
→ Trigger deploy
```

Ini bukan rollback integrasi, melainkan penguncian kebijakan. Harus sudah
`false` sejak awal (lihat `docs/ENV-VARS-P2.md`).

---

## 2. Tingkat 2 — Matikan tab Terminal, Community tetap jalan (satu baris)

**Kapan:** Terminal bermasalah tetapi Community sehat. Member tetap bisa
chat, Story, Store, Game Center seperti biasa.

Di `index.html`, pada blok `TP2`:

```js
const TP2 = (() => {
  const PATH = "/terminal/index.html";
  ...
  async function open() {
    showGate("<b>MSFX Terminal Pro2</b>Sementara tidak tersedia. Kami sedang memperbaikinya.");
    return;                      // ← tambahkan dua baris ini di awal open()
  ...
```

Atau tanpa menyentuh kode sama sekali: hapus satu tombol dari `#bnav`:

```html
<!-- <button type="button" data-tab="terminal">…</button> -->
```

Deploy ulang. Tidak ada yang lain yang perlu diubah: bridge tetap ada tetapi
tidak pernah dipanggil, dan `/terminal/` tetap bisa dibuka langsung untuk
diagnosis.

**Waktu:** satu edit + satu deploy.

---

## 3. Tingkat 3 — Hidupkan kembali login mandiri Terminal (satu flag)

**Kapan:** identity bridge tidak bisa diandalkan (misalnya service account
bermasalah) dan Anda butuh Terminal tetap dipakai sementara.

Di `terminal/index.html`:

```js
const MSFX_BRIDGE = {
  enabled: true,
  allowStandaloneLogin: false,   // ← ubah menjadi true
```

Yang terjadi setelah itu:
- form Masuk/Daftar Terminal tampil kembali dan berfungsi seperti v2.5.0
- `handleRegister` / `handleLogin` tidak lagi ditolak penjaga
- akun Terminal lama bisa dipakai lagi
- `tp2-entitlement` masih menuntut validasi Community, jadi **fitur akan
  tertutup** untuk akun yang bukan akun jembatan

Kalau Anda ingin Terminal benar-benar kembali mandiri (bukan hanya bisa
login), tempuh **Tingkat 4** — karena perizinannya memang sudah dipindahkan
ke Community.

---

## 4. Tingkat 4 — Kembalikan Terminal sebagai site mandiri (rollback penuh)

**Kapan:** Phase 2 dibatalkan.

Prasyarat: site Netlify Terminal lama **masih ada** (karena itu §8 panduan
deploy melarang menghapusnya minimal 7 hari).

| # | Langkah |
|---|---|
| 1 | Aktifkan kembali site Netlify Terminal lama (atau deploy ulang `MSFX_Terminal_Pro2_v2.5.0_RC.zip` apa adanya) |
| 2 | Pastikan env var di site itu masih lengkap: `FIREBASE_PROJECT_ID`, `TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, `FRED_API_KEY`. **Catat:** kalau Anda sudah merotasi key Finnhub (B-1), pakai key BARU di sini |
| 3 | Di site Community: hapus tombol tab Terminal dari `#bnav` (atau arahkan ke URL site Terminal lama sebagai tautan keluar) |
| 4 | Di site Community: env var `TERMINAL_SERVICE_ACCOUNT` boleh dihapus |
| 5 | Function `tp2-*` dan `terminal-session` boleh ditinggalkan (tidak dipanggil) atau dihapus. Kalau dihapus, **jangan sentuh `netlify/functions/news.js`** — itu milik Community |
| 6 | Pulihkan `netlify.toml` dari v48 (salinan ada di ZIP `MSFX-v48-CHAT-UX-V1.zip`) |
| 7 | Kalau Rules Terminal P2 sudah dideploy: deploy ulang `terminal-src/firestore.rules` (baseline v2.5.0) ke `msfx-terminal-pro2` |
| 8 | Rules Community P2 **boleh dibiarkan** — satu-satunya perubahannya adalah mengizinkan nilai role `PRIORITY`, yang tidak merusak apa pun kalau tidak dipakai |

**Data:** akun jembatan `users/c_<cuid>` beserta jurnal/portofolionya tetap
ada di project Terminal. Akun itu tidak bisa login lewat email/password
(dibuat dengan custom token, tanpa kredensial), jadi datanya **tidak hilang
tetapi juga tidak bisa diakses pemiliknya** sampai Phase 2 dihidupkan lagi.
Kalau rollback bersifat permanen, lihat §6.

---

## 5. Pembatalan Firestore Rules

Rules **tidak dideploy** oleh pekerjaan ini, jadi dalam keadaan normal tidak
ada yang perlu dibatalkan. Kalau sudah Anda deploy:

| Project | Pulihkan dengan | Catatan |
|---|---|---|
| `msfx-community` | `firestore.rules` (baseline v44, md5 `473872ae…`) dari ZIP v48 | Perubahan P2 hanya menambah nilai role `PRIORITY` — aman dibiarkan |
| `msfx-terminal-pro2` | `terminal-src/firestore.rules` (baseline v2.5.0) | **Perhatian:** baseline itu TIDAK mengizinkan pembuatan dokumen akun jembatan (`uid` berprefix `c_`, tanpa field `email`). Setelah dipulihkan, akun jembatan baru tidak bisa membuat `users/{uid}` dan penulisan jurnal akan gagal — konsisten dengan Terminal yang kembali mandiri |

Firebase Console → Firestore → Rules menyimpan riwayat versi; Anda juga bisa
mengembalikan lewat sana tanpa file.

---

## 6. Kalau rollback permanen: selamatkan data akun jembatan

Data tetap ada, hanya tidak bisa diakses pemiliknya karena akun jembatan
tidak punya kredensial email/password. Prosedur satu kali, dijalankan dari
mesin Anda (bukan dari server):

1. Minta member mendaftar normal di Terminal (login mandiri aktif kembali).
2. Catat UID barunya.
3. Jalankan skrip sekali-pakai dengan Admin SDK untuk menyalin subkoleksi
   `users/c_<cuid>/{journal,portfolio,alerts,private}` ke `users/<uid-baru>/`.
4. Hapus `sa.json` dan cabut kunci service account itu.

Pola skrip, peringatan Admin SDK, dan urutan pencabutan kunci ada di
`terminal-src/docs/ROLE_SYSTEM.md` §4 Cara C. **Admin SDK melewati Firestore
Rules sepenuhnya** — jangan pernah menjalankannya dari Netlify Function.

---

## 7. Titik pemulihan source code

| Isi | Di mana |
|---|---|
| Community v48 asli | `MSFX-v48-CHAT-UX-V1.zip` (tidak diubah) |
| Terminal v2.5.0 RC asli | `MSFX_Terminal_Pro2_v2.5.0_RC.zip` (tidak diubah) |
| Baseline HTML Terminal | `terminal-src/backup/index.BASELINE-original.html` |
| Rules Community produksi | `firestore.rules` di kandidat ini (**tidak diubah** oleh Phase 2) |
| Rules Terminal baseline | `terminal-src/firestore.rules` (**tidak diubah** oleh Phase 2) |
| `netlify.toml` v48 | di dalam ZIP v48 |

Kedua ZIP sumber adalah titik pemulihan penuh. Simpan keduanya sebelum
deploy.

---

## 8. Yang TIDAK bisa di-rollback dengan dokumen ini

| Hal | Kenapa | Apa yang harus dilakukan |
|---|---|---|
| Rotasi API key Finnhub (B-1) | Key lama sudah bocor ke publik dan harus dicabut apa pun yang terjadi | Jangan kembalikan key lama. Pakai key baru di site mana pun yang aktif |
| Role `PRIORITY` yang sudah diberikan ke member | Itu data, bukan konfigurasi | Turunkan lewat Community (Members → profil → ATUR ROLE) kalau tier itu dibatalkan |
| Perubahan `profiles` yang dilakukan admin selama Phase 2 aktif | Perubahan role adalah tindakan operasional biasa | Tidak ada yang perlu dipulihkan |
