# SISTEM ROLE & MEMBERSHIP — MSFX Terminal Pro2

## Temuan yang diperbaiki

```js
// index.html, versi sebelumnya
function isPremiumUser(){ return true; }
```

Satu baris itu memberi akses penuh ke **semua** pengguna. Dan karena berada di
dalam HTML yang dikirim ke browser, memperbaikinya dengan membaca field lain
**di browser** tidak menyelesaikan apa pun — siapa pun bisa mengubah hasilnya
lewat DevTools.

Perbaikannya karena itu bukan "ganti kondisinya", melainkan **memindahkan
keputusannya ke server**.

---

## 1. Bagaimana role ditentukan sekarang

```
Browser                     Netlify Function                 Google / Firestore
   │                              │                                  │
   │  GET /entitlement            │                                  │
   │  Authorization: Bearer <ID>  │                                  │
   ├─────────────────────────────►│                                  │
   │                              │  ambil kunci publik Google       │
   │                              ├─────────────────────────────────►│
   │                              │  verifikasi tanda tangan RS256   │
   │                              │  cek iss / aud / exp / iat       │
   │                              │                                  │
   │                              │  role dari custom claim?         │
   │                              │   ya → pakai                     │
   │                              │   tidak → baca users/{uid}.role  │
   │                              │        (pakai token PENGGUNA,    │
   │                              │         jadi tunduk Rules)       │
   │                              ├─────────────────────────────────►│
   │  { role, features, policy }  │                                  │
   │◄─────────────────────────────┤                                  │
   │                              │                                  │
   │  render sesuai jawaban server                                   │
```

**Urutan prioritas sumber role:**

1. **Custom claim `role`** pada ID token — paling kuat. Ikut dalam token yang
   ditandatangani Google, jadi bisa diverifikasi secara kriptografis tanpa
   membaca database sama sekali.
2. **Field `users/{uid}.role`** di Firestore — dibaca server. Field ini
   **tidak bisa ditulis pengguna** (`firestore.rules` mengunci `role` pada
   daftar field terlarang).
3. **Default `member`.**

Field lama `isAdmin: true` tetap dihormati dan dipetakan ke role `admin`,
supaya akun admin yang sudah ada tidak perlu dibuat ulang.

**Yang tidak pernah dipercaya:** query string, header selain `Authorization`,
body request, `localStorage`, atau variabel JavaScript apa pun.
Keduanya diuji: `tests/unit/role-auth.js` §D memeriksa bahwa `?role=admin` dan
header `X-Role: admin` diabaikan sepenuhnya.

---

## 2. Role dan hak aksesnya

| Role | Peringkat | AI Auto Signal | Telegram alerts | Data pasar & makro | Panel admin |
|---|---|---|---|---|---|
| `member` | 0 | ❌ | ❌ | ✅ | ❌ |
| `premium` | 1 | ✅ | ✅ | ✅ | ❌ |
| `vip` | 2 | ✅ | ✅ | ✅ | ❌ |
| `admin` | 3 | ✅ | ✅ | ✅ | ✅ |
| `disabled` | −1 | ❌ | ❌ | ❌ | ❌ |

Kebijakan lengkap: `netlify/functions/_lib/entitlements.js` — **satu-satunya
tempat** aturan ini ditulis. Frontend tidak punya salinannya; frontend hanya
merender apa yang dikembalikan server.

Menambah fitur berbayar baru = tambah satu baris di `FEATURE_POLICY`. Frontend
dan backend otomatis ikut.

> **Catatan tentang VIP.** Saat ini `vip` mendapat hak yang sama dengan
> `premium`. Peringkatnya sudah lebih tinggi, jadi begitu ada fitur khusus VIP,
> cukup tulis `'vip'` pada barisnya di `FEATURE_POLICY` — tidak ada perubahan
> kode lain. Saya tidak mengarang fitur VIP yang belum Anda tentukan.

---

## 3. Penegakan berlapis

Direktif meminta: *"Pastikan akses data sensitif di backend juga dilindungi,
bukan hanya tombol atau halaman frontend."*

| Lapis | Mekanisme | Kalau dilewati |
|---|---|---|
| 1. UI | Panel terkunci, menu disembunyikan | Hanya kenyamanan — **dianggap bisa dilewati** |
| 2. Render | Konten premium **tidak ditulis ke DOM** saat terkunci | Inspect Element tidak menemukan apa pun |
| 3. Endpoint data | `quote`, `cryptoquote`, `news`, `intelfeed`, `fedwatch` menolak tanpa ID token sah (401) | Tidak ada data yang keluar |
| 4. Entitlement | `requireFeature` menolak role yang tidak cukup (403) | — |
| 5. Firestore Rules | `role`/`isAdmin` tidak bisa ditulis client | Eskalasi gagal di server |

Lapis 2 penting dan sering dilupakan: overlay CSS yang memburamkan panel
**tetap meninggalkan datanya di DOM**. Jadi saat `ai_auto_signal` tertutup,
sinyalnya tidak dihitung dan tidak ditulis sama sekali — diuji di
`tests/integration/browser.js` §2b.

**Fail closed:** kalau `/entitlement` tidak bisa dihubungi, seluruh fitur
berbayar tertutup dan kartu Status Akun berbunyi "BELUM TERVERIFIKASI".
Kegagalan server tidak pernah berubah menjadi akses gratis — diuji juga.

---

## 4. Cara mengubah role pengguna

### Cara A — lewat Firestore (paling sederhana, cocok sekarang)

Firebase Console → Firestore → `users/{uid}` → ubah field `role` menjadi
`member` / `premium` / `vip`.

Efektif dalam ≤ 60 detik (server men-cache role 60 detik), atau langsung saat
pengguna reload.

### Cara B — lewat aplikasi, oleh admin

Admin bisa mengubah role pengguna **lain** ke `member`/`premium`/`vip`.
Tiga batasan yang disengaja di `firestore.rules`:

1. **Tidak bisa mengangkat ke `admin`** — supaya satu akun admin yang diretas
   tidak bisa mencetak admin baru.
2. **Tidak bisa mengubah role dirinya sendiri.**
3. Hanya field `role`, `roleSetAt`, `roleSetBy` yang boleh berubah, dan
   `roleSetBy` wajib UID admin yang sedang login (jejak audit).

### Cara C — custom claim (paling kuat, butuh Admin SDK)

Keunggulan: role ikut di dalam ID token, jadi backend tidak perlu membaca
Firestore sama sekali — lebih cepat dan hemat kuota baca.

**Jalankan sebagai skrip sekali-pakai dari mesin Anda, bukan dari server.**

```js
// set-role.js — jalankan lokal, lalu HAPUS file ini DAN cabut service account key
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require('./sa.json')) });

const [,, uid, role] = process.argv;
const VALID = ['member', 'premium', 'vip', 'admin'];
if (!uid || !VALID.includes(role)) {
  console.error('Pakai: node set-role.js <uid> <' + VALID.join('|') + '>');
  process.exit(1);
}

(async () => {
  await admin.auth().setCustomUserClaims(uid, { role });
  // Catat juga di Firestore supaya terlihat di panel Admin.
  await admin.firestore().doc('users/' + uid).set({
    role, roleSetAt: Date.now(), roleSetBy: 'admin-sdk-script',
  }, { merge: true });
  console.log(`role ${uid} = ${role}`);
  console.log('Pengguna harus logout-login (atau tunggu ±1 jam) agar token baru terbit.');
  process.exit(0);
})();
```

```bash
node set-role.js AbC123uid premium
```

**Setelah selesai:** hapus `sa.json`, lalu cabut service account key itu di
Google Cloud Console → IAM → Service Accounts → Keys.

> **Peringatan.** Admin SDK **melewati Firestore Security Rules sepenuhnya**.
> Skrip di atas bisa menulis apa pun ke dokumen siapa pun. Jalankan hanya dari
> mesin Anda, jangan pernah dari Netlify Function, dan jangan pernah
> meng-commit kuncinya. Lihat `RULES_CHECKLIST.md` §D.

### Mengangkat admin baru

Hanya lewat Cara A (set `isAdmin: true` di Console) atau Cara C
(`role: 'admin'` sebagai custom claim). **Tidak ada jalur dari dalam
aplikasi** — ini disengaja.

---

## 5. Pengujian

| Suite | Kasus | Status |
|---|---|---|
| `tests/unit/role-auth.js` | 42 | ✅ lulus |
| `tests/integration/browser.js` §2b | 5 | ✅ lulus |
| `tests/rules/run.js` §11 | 16 | ⛔ butuh emulator |

Suite `role-auth.js` memakai **kriptografi sungguhan**: keypair RSA dan
sertifikat X.509 dibuat dengan openssl, setiap ID token benar-benar
ditandatangani RS256, dan kode produksi memverifikasinya dengan
`crypto.verify`. Token palsu ditolak karena tanda tangannya memang tidak sah.

Yang diuji antara lain: `alg:"none"` ditolak, HS256 ditolak, token dari kunci
lain ditolak, payload yang diubah setelah ditandatangani ditolak, `aud` project
lain ditolak, token kedaluwarsa ditolak, dan claim role ngawur (`superadmin`)
diabaikan.

---

## 6. Langkah menuju integrasi role dari Community (tahap berikutnya)

**Belum dikerjakan — sesuai batasan direktif, Terminal tidak digabungkan ke
MSFX Private Chat Community pada tahap ini.** Berikut rancangan untuk nanti.

Masalahnya: Terminal dan Community adalah **dua project Firebase berbeda**.
Pengguna yang login di Terminal punya UID Terminal, bukan UID Community, jadi
Terminal tidak bisa begitu saja membaca status membership di Community.

### Opsi 1 — Sinkronisasi terjadwal (paling sederhana, direkomendasikan)

```
Community Firestore ──(Cloud Function terjadwal)──► Terminal: set custom claim role
```

1. Tentukan **kunci pencocokan**: email (sudah ada di kedua sisi) atau nomor
   WhatsApp yang diverifikasi.
2. Cloud Function di project **Community**, berjalan tiap jam:
   - baca daftar member beserta tier membership-nya;
   - untuk setiap email, cari UID di Terminal (`admin.auth().getUserByEmail`);
   - `setCustomUserClaims(uid, { role })` di project Terminal.
3. Butuh service account **Terminal** yang disimpan sebagai secret di project
   Community (Secret Manager, bukan file repo).
4. Terminal tidak berubah sama sekali — `entitlement` sudah membaca custom
   claim lebih dulu.

**Kelebihan:** Terminal tetap mandiri; tidak ada panggilan lintas-project saat
pengguna login. **Kekurangan:** perubahan membership berlaku dengan jeda
sampai satu jam.

### Opsi 2 — Verifikasi saat login (real-time)

Saat `/entitlement` dipanggil dan tidak ada custom claim, function Terminal
memanggil endpoint Community (`/api/membership?email=...`) dengan shared
secret, lalu men-cache hasilnya.

**Kelebihan:** langsung sinkron. **Kekurangan:** Terminal jadi bergantung pada
uptime Community — kalau Community mati, role turun ke `member` (fail closed),
yang berarti member premium kehilangan akses saat Community sedang bermasalah.

### Opsi 3 — Satu project Firebase untuk keduanya

Paling bersih jangka panjang, paling berisiko untuk dilakukan sekarang:
migrasi akun, penggabungan Rules, dan satu kuota Firestore bersama. **Tidak
disarankan sebelum Terminal stabil mandiri.**

### Prasyarat sebelum tahap integrasi dimulai

- [ ] Terminal berjalan stabil di project Firebase barunya sendiri
- [ ] Rules Terminal lulus uji emulator
- [ ] Kunci pencocokan identitas disepakati (email atau nomor terverifikasi)
- [ ] Tier membership Community dipetakan ke role Terminal
      (mis. `VIP Community` → `vip`, `Premium Community` → `premium`)
- [ ] Disepakati apa yang terjadi saat membership kedaluwarsa (turun otomatis
      ke `member`? ada masa tenggang?)
- [ ] Keputusan: sinkron terjadwal (Opsi 1) atau real-time (Opsi 2)

Satu hal yang tidak berubah di semua opsi: **role tetap ditentukan server dan
tetap tidak bisa ditulis pengguna.** Arsitektur yang ada sekarang sudah siap
menerima role dari sumber mana pun tanpa perubahan pada frontend.
