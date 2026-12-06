# SKEMA IDENTITY BRIDGE — MSFX Ecosystem Phase 2

Spesifikasi teknis jembatan identitas Community → Terminal.
Implementasi: `netlify/functions/terminal-session.js` dan
`netlify/functions/_lib/{auth,community-profile,role-map,bridge-mint}.js`.

---

## 1. Masalah yang diselesaikan

MSFX Private Chat Community dan MSFX Terminal Pro2 berada di **dua project
Firebase yang berbeda**:

| | Project ID | Project number |
|---|---|---|
| Community | `msfx-community` | 223450751846 |
| Terminal | `msfx-terminal-pro2` | 313548552731 |

Firebase Auth **tidak** membagi sesi antar project. ID token Community
membawa `aud: "msfx-community"`; `_lib/auth.js` memverifikasi `aud` terhadap
project Terminal dan **menolak** token itu. Ini verifikasi kriptografis di
server — tidak ada cookie, localStorage, atau trik frontend yang mengubahnya.

Terminal juga **menulis Firestore project-nya sendiri dari browser** (jurnal,
portofolio, alert, pengaturan Telegram privat). Operasi itu ditegakkan
Firestore Rules yang menuntut `request.auth` dari project **Terminal**. Jadi
"cukup percayai identitas Community di backend" tidak memadai: Terminal butuh
**sesi Firebase Auth yang sah di project Terminal**.

Satu-satunya mekanisme Firebase yang sah untuk itu: **custom token**.

---

## 2. Endpoint

```
POST /.netlify/functions/terminal-session
Authorization: Bearer <ID token Firebase project msfx-community>
Content-Type: application/json
Body: TIDAK DIBACA (boleh kosong, boleh rusak — tidak berpengaruh)
```

### Respons 200

```json
{
  "ok": true,
  "customToken": "<JWT, exp 300 detik>",
  "expiresIn": 300,
  "terminalUid": "c_<uid Community>",
  "role": "vip",
  "roleLabel": "VIP",
  "communityRole": "VIP",
  "features": { "market_data": true, "ai_auto_signal": true, "admin_panel": false, "...": "..." },
  "openAccess": false,
  "accessNote": null,
  "servedAt": "2026-10-17T..."
}
```

### Respons penolakan

| HTTP | `code` | Arti |
|---|---|---|
| 405 | — | bukan POST |
| 429 | — | rate limit (10 permintaan, isi ulang 0,2/detik per IP) |
| 401 | `no_token` | header Authorization tidak ada |
| 401 | `invalid_token` | tanda tangan/`iss`/`aud`/`alg`/`kid`/`sub` tidak sah. Respons menyertakan `expectedAudience` |
| 401 | `expired` | `exp` sudah lewat |
| 403 | `email_unverified` | `email_verified !== true` |
| 403 | `rules_denied` | Firestore Rules Community menolak pembacaan profil |
| 403 | `no_profile` | tidak ada `profiles/{uid}` → bukan member Community |
| 403 | `unknown_role` | nilai role tidak dikenal kebijakan |
| 403 | `inactive` | `status != 'active'` |
| 403 | `tier_too_low` | role tidak berhak (MEMBER) |
| 502 | `profile_unreadable` | Firestore tidak terjangkau |
| 503 | `not_configured` | `TERMINAL_SERVICE_ACCOUNT` belum dipasang. Respons menyertakan `blocker: "I-1"` |
| 503 | `project_mismatch` | service account milik project lain |

Tidak ada respons penolakan yang memuat `customToken`.

---

## 3. Urutan pemeriksaan

Berurutan, semuanya wajib lulus, **fail closed** pada setiap langkah:

| # | Pemeriksaan | Di mana |
|---|---|---|
| 1 | metode POST | `terminal-session.js` |
| 2 | rate limit per IP | `_lib/respond.js` |
| 3 | header `Authorization` ada | `_lib/auth.js` `bearerFrom()` |
| 4 | `header.alg === 'RS256'` — `none` & HS256 ditolak eksplisit | `_lib/auth.js` |
| 5 | `header.kid` cocok salah satu sertifikat publik Google | `_lib/auth.js` |
| 6 | tanda tangan RSA-SHA256 sah (`crypto.verify`) | `_lib/auth.js` |
| 7 | `iss === https://securetoken.google.com/msfx-community` | `_lib/auth.js` |
| 8 | `aud === msfx-community` ← token project lain mati di sini | `_lib/auth.js` |
| 9 | `exp > sekarang`, `iat`/`auth_time` wajar (toleransi 60 dtk) | `_lib/auth.js` |
| 10 | `sub` tidak kosong | `_lib/auth.js` |
| 11 | `email_verified === true` | `terminal-session.js` |
| 12 | baca `profiles/{sub}` **dengan ID token pengguna** | `_lib/community-profile.js` |
| 13 | `decideAccess()`: status, role, keberadaan profil | `_lib/role-map.js` |
| 14 | mint custom token | `_lib/bridge-mint.js` |

**Langkah 12 sengaja tanpa service account.** Rules Community sudah berbunyi
`match /profiles/{uid} { allow read: if ok(); }` dengan
`ok() = signedIn() && email_verified == true`, jadi token pengguna sudah
cukup — dan pembacaan ini **tunduk Rules**, persis seperti browser. Akibatnya
bridge tidak memegang kewenangan Admin di project Community, dan kalau suatu
hari Rules dipersempit, bridge **gagal** (fail closed) alih-alih diam-diam
tetap jalan dengan hak istimewa.

---

## 4. Custom token yang diterbitkan

| Field | Nilai | Catatan |
|---|---|---|
| `alg` | `RS256` | ditandatangani service account Terminal |
| `iss` = `sub` | `client_email` service account | diwajibkan Firebase |
| `aud` | `https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit` | **diwajibkan Firebase**, jangan diubah |
| `iat` | sekarang | |
| `exp` | `iat + 300` | **5 menit.** Firebase mengizinkan 3600; kita sengaja jauh lebih pendek — token ini hanya perlu hidup selama satu panggilan `signInWithCustomToken` |
| `uid` | `c_<uid Community>` | **deterministik, bukan email** |
| `claims.role` | role Terminal hasil pemetaan | `premium`/`vip`/`priority`/`admin` |
| `claims.src` | `community` | penanda akun jembatan, diperiksa Firestore Rules |
| `claims.cuid` | uid Community | untuk audit & validasi ulang |
| `claims.crole` | role Community apa adanya | transparansi |

Email **tidak** dimasukkan ke token (diuji: `tests/p2-bridge-token.test.js` §E).

**Mengapa `uid = c_<uid Community>` dan bukan pencocokan email:**
pemetaan jadi deterministik dan satu-ke-satu, tidak bisa dibajak dengan
mengubah email, dan Firestore Rules Terminal bisa memverifikasi konsistensinya
(`request.auth.uid == 'c_' + request.auth.token.cuid`). Akun Terminal lama
punya UID acak Firebase tanpa prefix, sehingga terdeteksi sebagai akun legacy.

---

## 5. Pencabutan izin saat sesi masih aktif

Bridge hanya menjaga **pintu masuk**. Setelah sesi terbentuk, ID token
Terminal berlaku **1 jam**, jadi `claims.role` di dalamnya bisa basi. Kalau
backend mempercayai claim itu sebagai kata akhir, member yang role-nya
diturunkan atau akunnya dinonaktifkan tetap memegang akses penuh sampai satu
jam — dan selama itu menarik data provider API berbayar.

Karena itu `tp2-entitlement` **tidak** memakai claim sebagai kata akhir:

```
GET /.netlify/functions/tp2-entitlement
Authorization:          Bearer <ID token Terminal>      ← identitas sesi
X-MSFX-Community-Token: <ID token Community>            ← validasi ulang
```

Pada setiap panggilan (cache **60 detik** per pengguna):

1. Verifikasi kriptografis token Community (sama seperti §3 langkah 4–10)
2. **`cPayload.sub` HARUS sama dengan `cuid` dari uid Terminal.** Tanpa ini,
   siapa pun yang punya sesi Terminal bisa menumpangkan token Community milik
   akun ber-role lebih tinggi → `identity_mismatch`
3. `email_verified === true`
4. Baca ulang `profiles/{cuid}` → role & status **terbaru**
5. Fitur dihitung dari role Community, **bukan** dari claim

Hasilnya:

| Peristiwa | Jendela maksimum sampai akses tertutup |
|---|---|
| Role diturunkan di Community | **≤ 60 detik** (bukan 1 jam) |
| `status` diubah dari `active` | ≤ 60 detik |
| Profil Community dihapus | ≤ 60 detik |
| Akun Community dihapus/dinonaktifkan di Firebase Auth | klien tidak bisa lagi menerbitkan ID token Community → seluruh fitur tertutup pada panggilan berikutnya |
| Token Community tidak dikirim | **seluruh fitur tertutup segera**, bukan dilanjutkan dengan claim |

Semua baris itu punya kasus uji di `tests/p2-entitlement.test.js` §B dan §C.

**Konsekuensi yang harus dipahami:** kalau halaman Community tidak responsif
dan Terminal tidak mendapat token Community segar, fitur Terminal **tertutup**.
Itu fail closed dan memang perilaku yang dipilih — bukan bug.

---

## 6. Protokol postMessage (same-origin)

Terminal berada di iframe pada origin yang sama. Kedua sisi memeriksa
`event.origin === location.origin` **dan** `event.source`.

### Terminal → Community

| `type` | Kapan | Isi |
|---|---|---|
| `MSFX_TP2_REQ_SESSION` | tidak ada sesi Terminal | — |
| `MSFX_TP2_REQ_CTOKEN` | perlu ID token Community segar | — |
| `MSFX_TP2_REQ_SIGNOUT` | pengguna menekan keluar di Terminal | — |

### Community → Terminal

| `type` | Isi | Tindakan Terminal |
|---|---|---|
| `MSFX_TP2_SESSION` | `customToken`, `communityToken` | `signInWithCustomToken` |
| `MSFX_TP2_CTOKEN` | `communityToken` | simpan di memori |
| `MSFX_TP2_DENIED` | `error`, `code` | tampilkan penjelasan, `signOut` |
| `MSFX_TP2_SIGNOUT` | — | `signOut` |

**Yang tidak pernah dipercaya dari pesan ini:** role, uid, tier, atau nilai
izin apa pun. Hanya dua hal yang diambil, dan keduanya diverifikasi di tempat
lain:

- `customToken` → diverifikasi **Firebase** terhadap service account Terminal
- `communityToken` → diverifikasi **server** secara kriptografis

Token tidak disimpan di `localStorage`/`sessionStorage` di kedua sisi — hanya
di memori tab.

Keluar dari Terminal diteruskan ke Community, karena sesi Terminal adalah
turunan: mematikan sesi Terminal saja tidak ada artinya, Community akan
segera menerbitkan sesi baru.

---

## 7. Penyediaan dokumen akun Terminal

Sesi jembatan yang pertama kali masuk belum punya `users/c_<cuid>`. Itu bukan
sekadar soal nama kosong: `isActive()` di Rules Terminal berbunyi
`userDoc(uid) != null && ...disabled != true`, sehingga **tanpa dokumen itu
seluruh tulisan ke jurnal, portofolio, dan alert ditolak**.

Dokumen dibuat **oleh pemiliknya sendiri** (`ensureBridgeUserDoc()` di
`terminal/index.html`), dan Rules usulan P2 memvalidasinya ketat:

```
allow create: if isOwner(uid)
  && isBridgeSession()                       // uid 'c_'+cuid, claim src=community
  && keys().hasOnly(['name','createdAt','isAdmin','disabled','src','cuid'])
  && isAdmin == false && disabled == false
  && src == 'community'
  && cuid == request.auth.token.cuid
  && !('role' in request.resource.data);     // role BUKAN milik project ini
```

Jadi kalaupun kode klien diubah dari DevTools, server menolak bentuk lain.

---

## 8. Apa yang TIDAK diverifikasi di lingkungan kerja ini

| Hal | Status | Alasan |
|---|---|---|
| Firebase sungguhan menerima custom token ini | **BLOCKED** | `signInWithCustomToken` butuh jaringan ke `identitytoolkit.googleapis.com`; egress diblokir |
| Service account produksi benar | **BLOCKED** | Belum dibuat (blocker I-1) |
| Perilaku Firestore Rules sungguhan | **BLOCKED** | Emulator butuh Java + unduhan; blocker B-2 |
| Login Community sungguhan → tab Terminal di perangkat | **BLOCKED** | Butuh deploy + perangkat Anda |

Yang **sudah** diverifikasi di sini: seluruh §3 langkah 1–14, bentuk dan
tanda tangan custom token (§4), seluruh perilaku pencabutan izin (§5), dan
penolakan setiap bentuk pemalsuan — dengan keypair RSA sungguhan dan
tanda tangan RS256 asli. 67 kasus, `tests/p2-*.test.js`.
