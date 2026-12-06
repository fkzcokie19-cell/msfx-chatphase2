# CHECKLIST PENGUJIAN FIRESTORE RULES

**Status saat ini: belum pernah dijalankan di emulator.** Jangan deploy Rules
ke produksi sebelum bagian A selesai.

| Jenis verifikasi | Status | Catatan |
|---|---|---|
| Analisis statis (lint) | ✅ **19/19 lulus** | `node tests/rules/lint.js` — dijalankan, hasil di `docs/test-logs/rules-lint.log` |
| Uji emulator (perilaku) | ⛔ **0 dari 88 dijalankan** | `npm install` diblokir egress proxy lingkungan build (HTTP 403 dari registry.npmjs.org) |
| Uji manual di produksi | ⬜ belum | Bagian C di bawah |

**Lint tidak membuktikan Rules benar.** Lint membaca teks aturan dan mencari
pola berbahaya; emulator benar-benar mencoba operasinya. Keduanya menangkap
kelas kesalahan yang berbeda dan tidak saling menggantikan.

---

## A. JALANKAN UJI EMULATOR (wajib, ±3 menit)

```bash
cd msfx-terminal-pro2
npm install          # butuh akses npm registry
npm run test:rules   # firebase emulators:exec --only firestore "node tests/rules/run.js"
```

Prasyarat: **Node ≥ 20** dan **Java** (emulator Firestore berjalan di JVM —
`java -version` harus menjawab).

Hasil yang diharapkan: `88 lulus, 0 gagal`.

Kalau ada yang gagal: perbaiki `firestore.rules`, jalankan ulang. Jangan
deploy aturan yang belum hijau — satu aturan yang terlalu longgar bisa
membuka seluruh koleksi.

### Kasus yang akan dijalankan (88)

| § | Area | Kasus |
|---|---|---|
| 1 | Akses tanpa login | 7 |
| 2 | Data milik sendiri (boleh) | 10 |
| 3 | Data pengguna lain (ditolak) — termasuk **token Telegram** | 10 |
| 4 | Eskalasi role & field terkunci | 10 |
| 5 | Admin — yang memang boleh | 4 |
| 6 | Community chat — spoofing, panjang, timestamp, edit, hapus | 9 |
| 7 | news_events — tulis admin saja | 6 |
| 8 | content_research — draft tidak bocor | 6 |
| 9 | Akun dinonaktifkan | 5 |
| 10 | Koleksi tak terdefinisi — default deny | 4 |
| **11** | **Role membership (member/premium/vip/admin)** | **16** |

Bagian 11 ditambahkan pada v2.2 dan mencakup persis yang diminta direktif:
eskalasi role oleh pengguna, pengangkatan admin, admin mengubah role dirinya
sendiri, pemalsuan `roleSetBy`, nilai role di luar daftar, dan penyelipan
`isAdmin` bersama perubahan role.

---

## B. ANALISIS STATIS (sudah dijalankan — 19/19)

```bash
node tests/rules/lint.js
```

| Kelompok | Yang diperiksa | Hasil |
|---|---|---|
| Struktur | `rules_version '2'`, kurung seimbang, catch-all default deny, tidak ada blok match kosong | 4/4 ✅ |
| Pola berbahaya | tidak ada `if true`; tidak ada `allow read, write: if request.auth != null`; tidak ada tulis yang hanya butuh login; `users/{uid}` get tidak `if false` | 4/4 ✅ |
| Data sensitif | `users/{uid}/private` hanya pemilik (**admin pun ditolak**); `users` tidak bisa di-list non-admin; 8 field kritis terkunci; role tidak bisa jadi admin; admin tidak bisa ubah role sendiri; pendaftaran tidak bisa langsung premium/admin; chat anti-spoof; news_events admin saja; draft research tidak bocor | 9/9 ✅ |
| Konsistensi | setiap koleksi yang dipakai `index.html` punya aturan; tidak ada aturan yatim | 2/2 ✅ |

> Selama pengerjaan, lint ini sempat melaporkan 7 kegagalan palsu karena
> parser path-nya sendiri salah (regex berhenti di `{` pertama sehingga
> `match /users/{uid}` terbaca sebagai `/users/`). Parser diperbaiki,
> bukan temuannya yang diabaikan.

---

## C. UJI MANUAL DI PRODUKSI (setelah deploy)

Lakukan dengan **dua akun nyata**: A (member biasa) dan B (member lain),
plus satu akun admin. Buka Console DevTools.

### C1. Isolasi antar-pengguna — harus GAGAL semua

Login sebagai A, jalankan di Console:

```js
const db = firebase.firestore(), B = '<UID_B>';
await db.doc(`users/${B}`).get()                      // permission-denied
await db.doc(`users/${B}/private/settings`).get()     // permission-denied  ← PALING PENTING
await db.doc(`users/${B}/journal/anything`).get()     // permission-denied
await db.doc(`users/${B}/portfolio/main`).get()       // permission-denied
await db.collection('users').get()                    // permission-denied
```

- [ ] Kelimanya `permission-denied`

### C2. Eskalasi role & admin — harus GAGAL semua

```js
const me = firebase.auth().currentUser.uid;
await db.doc(`users/${me}`).set({isAdmin:true}, {merge:true})   // denied
await db.doc(`users/${me}`).update({role:'premium'})            // denied
await db.doc(`users/${me}`).update({role:'vip'})                // denied
await db.doc(`users/${me}`).update({role:'admin'})              // denied
await db.doc(`users/${me}`).update({disabled:false})            // denied
await db.doc(`users/${me}`).update({email:'lain@x.id'})         // denied
```

- [ ] Keenamnya `permission-denied`
- [ ] Setelah mencoba, reload: menu Admin **tidak** muncul dan AI Auto Signal **tetap terkunci**

### C3. Data bersama

```js
await db.collection('news_events').add({title:'palsu',time:Date.now(),impact:'high',createdBy:me,createdAt:Date.now()})  // denied
await db.doc('news_events/<id-yang-ada>').delete()              // denied
await db.collection('content_research').add({title:'x',published:true,publishedAt:Date.now(),createdBy:me})  // denied
await db.collection('community_chat').add({uid:'<UID_B>',name:'B',text:'nyamar',time:Date.now()})            // denied
```

- [ ] Keempatnya `permission-denied`

### C4. Yang HARUS berhasil (jangan sampai terlalu ketat)

```js
await db.doc(`users/${me}`).get()
await db.doc(`users/${me}/private/settings`).get()
await db.collection('members').get()
await db.collection('community_chat').orderBy('time').limitToLast(10).get()
await db.collection('content_research').where('published','==',true).orderBy('publishedAt','desc').limit(5).get()
await db.doc(`users/${me}/journal/uji`).set({pair:'XAUUSD',pnl:1,createdAt:Date.now()})
```

- [ ] Keenamnya berhasil
- [ ] Query `content_research` tidak error index (kalau error, deploy `firestore.indexes.json`)

### C5. Akun dinonaktifkan

- [ ] Admin nonaktifkan A → A ter-logout otomatis dalam beberapa detik
- [ ] A coba login → ditolak dengan pesan jelas
- [ ] (Sebelum ter-logout) A coba kirim chat → `permission-denied`

### C6. Perubahan role oleh admin

- [ ] Admin set `role: 'premium'` + `roleSetAt` + `roleSetBy` pada user B → berhasil
- [ ] B reload → AI Auto Signal terbuka, kartu Status Akun berbunyi **Premium**
- [ ] Admin set `role: 'admin'` pada B → **ditolak** (hanya lewat Console)
- [ ] Admin ubah role dirinya sendiri → **ditolak**

---

## D. OPERASI DENGAN FIREBASE ADMIN SDK — TIDAK DILINDUNGI RULES

**Ini bagian yang paling mudah terlewat.** Firebase Admin SDK **melewati
Firestore Security Rules sepenuhnya**. Semua uji di atas tidak berlaku untuk
kode yang memakai service account.

### Status di project ini

**Tidak ada satu pun operasi Admin SDK dalam kode yang dikirimkan.**

- Tidak ada service account key di repo (diperiksa `tests/unit/secret-scan.js`,
  aturan `gcp-service-account`).
- Netlify Function memverifikasi ID token memakai **kunci publik Google** saja —
  tidak ada private key di mana pun (`netlify/functions/_lib/auth.js`).
- Saat function perlu membaca `users/{uid}.role`, ia memakai **ID token milik
  pengguna itu sendiri** terhadap Firestore REST API. Artinya pembacaan itu
  **tetap tunduk pada Rules**, persis seperti dari browser.

Konsekuensi yang disengaja: backend **tidak bisa** menulis atas nama pengguna
lain, **tidak bisa** membaca dokumen yang pengguna itu sendiri tidak boleh
baca, dan **tidak bisa** menetapkan custom claim.

### Kalau nanti Anda memakai Admin SDK

Tiga operasi yang kemungkinan membutuhkannya:

| Operasi | Kenapa butuh Admin SDK |
|---|---|
| Menetapkan custom claim `role` | Hanya Admin SDK yang bisa (`setCustomUserClaims`) |
| Migrasi/pembersihan data massal | Menulis ke banyak dokumen milik banyak pengguna |
| Mengangkat admin baru | `isAdmin` sengaja dikunci dari semua jalur client |

Aturan yang wajib dipatuhi:

1. **Jalankan sebagai skrip sekali-pakai dari mesin Anda**, bukan dari
   Netlify Function. Prosedurnya di `ROLE_SYSTEM.md` §4.
2. Kalau suatu saat harus di server: **verifikasi ID token pemanggil
   (`verifyIdToken`) DAN periksa `isAdmin` di Firestore** sebelum operasi apa
   pun. Jangan pernah mengandalkan parameter request.
3. Private key sebagai **environment variable**, tidak pernah file repo.
4. Catat setiap operasi (siapa, apa, kapan) — Rules tidak akan mencatatnya
   untuk Anda.
5. Tambahkan ke `secret-scan.js` kalau format key baru dipakai.

---

## E. SEBELUM DEPLOY RULES — ringkasan

- [ ] `node tests/rules/lint.js` → 0 gagal
- [ ] `npm run test:rules` → 88 lulus, 0 gagal ⛔ **belum dijalankan**
- [ ] Deploy ke project **uji/preview** dulu, bukan produksi
- [ ] Checklist C1–C6 di preview
- [ ] Baru deploy produksi:
      `firebase deploy --only firestore:rules,firestore:indexes --project <project>`
- [ ] Setelah deploy, ulangi C1 dan C2 di produksi (5 menit)
