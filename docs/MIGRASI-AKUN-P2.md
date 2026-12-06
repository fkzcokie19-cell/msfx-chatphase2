# MIGRASI AKUN TERMINAL LAMA — MSFX Ecosystem Phase 2

## 1. Keadaan sebelum dan sesudah

| | Sebelum Phase 2 | Sesudah Phase 2 |
|---|---|---|
| Cara masuk Terminal | daftar/login sendiri di Terminal | hanya lewat MSFX Private Chat Community |
| UID Terminal | acak dari Firebase Auth, mis. `A1b2C3...` | `c_` + UID Community, mis. `c_uMe0000…` |
| Sumber role | `users/{uid}.role` di project Terminal | `profiles/{uid}.role` di project Community |
| Email tersimpan di | `users/{uid}.email` (project Terminal) | `members_private/{uid}` (project Community) |

Jadi akun Terminal lama dan akun jembatan adalah **dua akun berbeda di project
yang sama**, dengan UID berbeda. Itu disengaja: pemetaan identitas memakai UID,
bukan email.

---

## 2. Mengapa email tidak dipakai untuk mencocokkan

Direktif melarangnya, dan alasannya kuat:

- Email yang sama **bukan bukti** bahwa dua akun adalah orang yang sama.
  Siapa pun bisa mendaftar di Terminal lama memakai email orang lain selama
  email itu belum dipakai di sana.
- Email bisa diganti. Pemetaan yang bergantung padanya akan menyimpang
  diam-diam.
- Akun Terminal lama tidak punya verifikasi email yang bisa dipercaya untuk
  tujuan ini.

Karena itu UID Terminal **diturunkan** dari UID Community (`c_<uid>`) —
deterministik, satu-ke-satu, tidak bisa dibajak. Konsekuensinya: data akun
lama tidak otomatis ikut, dan harus diklaim lewat prosedur manual di §4.

---

## 3. Apa yang terjadi pada akun Terminal lama

| Hal | Status |
|---|---|
| Dokumen akun `users/{uid-lama}` | **tidak dihapus** |
| Jurnal, portofolio, alert, pengaturan Telegram | **tidak dihapus** |
| Login dengan email/password di Terminal | **ditolak** selama `MSFX_BRIDGE.allowStandaloneLogin === false` |
| Fitur Terminal kalau akun itu entah bagaimana punya sesi | **nol fitur**, dengan pesan `legacy_terminal_account` yang menjelaskan cara masuk yang benar |
| Field `isAdmin: true` pada akun lama | tidak lagi menentukan apa pun; admin ditentukan role Community |

Pesan yang dilihat pengguna, apa adanya:

> Akun ini dibuat lewat registrasi Terminal lama dan tidak terhubung ke MSFX
> Private Chat Community. Masuk melalui Community untuk memakai Terminal. Data
> jurnal/portofolio akun lama tidak dihapus — lihat prosedur klaim di
> docs/MIGRASI-AKUN-P2.md.

Diuji di `terminal-src/tests/unit/role-auth.js` dan
`tests/p2-entitlement.test.js` §D.

---

## 4. Prosedur klaim data akun lama (manual, oleh Founder)

**Tidak otomatis, dan tidak berdasarkan email.** Prosedurnya menuntut
Anda memverifikasi kepemilikan lebih dulu.

### Langkah

1. **Member mengajukan klaim** lewat chat pribadi ke admin, menyebut:
   - email yang dipakai di Terminal lama
   - satu bukti kepemilikan yang hanya pemiliknya tahu, misalnya tanggal dan
     pasangan mata uang dari entri jurnal terakhirnya
2. **Anda verifikasi** di Firebase Console project `msfx-terminal-pro2`:
   - Authentication → cari email itu → catat `uid-lama`
   - Firestore → `users/{uid-lama}/journal` → cocokkan bukti yang disebut
3. **Catat UID Community** member itu: Community → Members → profil member →
   UID terlihat di URL/panel admin. UID Terminal tujuannya adalah
   `c_<uid-community>`.
4. **Jalankan skrip klaim** dari mesin Anda (bukan dari Netlify Function).
5. **Setelah selesai:** hapus `sa.json`, lalu cabut kunci service account itu
   di Google Cloud Console → IAM → Service Accounts → Keys.

### Skrip sekali-pakai

```js
// claim-legacy.js — jalankan LOKAL, lalu HAPUS file ini DAN cabut kunci SA.
//
// PERINGATAN: Admin SDK MELEWATI Firestore Security Rules sepenuhnya. Skrip
// ini bisa menulis apa pun ke dokumen siapa pun. Jangan pernah menjalankannya
// dari server, dan jangan pernah meng-commit kuncinya.
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require('./sa.json')) });
const db = admin.firestore();

const [, , OLD_UID, COMMUNITY_UID] = process.argv;
if (!OLD_UID || !COMMUNITY_UID) {
  console.error('Pakai: node claim-legacy.js <uid-lama> <uid-community>');
  process.exit(1);
}
const NEW_UID = 'c_' + COMMUNITY_UID;
const SUBS = ['journal', 'portfolio', 'alerts', 'private'];

(async () => {
  const src = await db.doc('users/' + OLD_UID).get();
  if (!src.exists) { console.error('Akun lama tidak ditemukan: ' + OLD_UID); process.exit(1); }

  // Akun tujuan HARUS sudah ada — artinya member itu sudah pernah membuka
  // Terminal lewat Community. Kalau belum, minta dia membukanya dulu, supaya
  // skrip ini tidak membuat akun yang tidak pernah dipakai.
  const dst = await db.doc('users/' + NEW_UID).get();
  if (!dst.exists) {
    console.error('Akun jembatan belum ada: ' + NEW_UID
      + '\\nMinta member membuka tab Terminal dari Community satu kali lebih dulu.');
    process.exit(1);
  }

  let total = 0;
  for (const sub of SUBS) {
    const snap = await db.collection('users/' + OLD_UID + '/' + sub).get();
    // Batch: 500 operasi per batch adalah batas Firestore.
    let batch = db.batch(), n = 0;
    for (const d of snap.docs) {
      // JANGAN menimpa dokumen yang sudah ada di akun tujuan.
      batch.create(db.doc('users/' + NEW_UID + '/' + sub + '/' + d.id), d.data());
      if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
    }
    if (n % 400 !== 0) await batch.commit();
    total += n;
    console.log(sub + ': ' + n + ' dokumen');
  }

  // Tandai akun lama sebagai sudah diklaim — JANGAN dihapus (jejak audit).
  await db.doc('users/' + OLD_UID).set({
    disabled: true,
    claimedBy: NEW_UID,
    claimedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  console.log('Selesai: ' + total + ' dokumen dipindahkan ke ' + NEW_UID);
  console.log('Akun lama ' + OLD_UID + ' ditandai disabled + claimedBy (tidak dihapus).');
  process.exit(0);
})();
```

```bash
node claim-legacy.js A1b2C3randomOldUid uMe0000000000000000001
```

### Catatan tentang `batch.create`

Dipakai `create`, bukan `set`. Kalau dokumen dengan id yang sama sudah ada di
akun tujuan, skrip **gagal** alih-alih menimpa entri jurnal yang baru dibuat
member. Kalau itu terjadi, pindahkan dengan id baru secara manual setelah
memeriksa isinya.

---

## 5. Akun admin Terminal lama

Blocker B-5 (“akun admin pertama harus dibuat manual”) **berubah bentuk**
setelah Phase 2: tidak ada lagi admin Terminal yang terpisah.

| Sebelum | Sesudah |
|---|---|
| set `users/{uid}.isAdmin = true` di Console Terminal | set `profiles/{uid}.role = 'FOUNDER'` / `'ADMIN'` di Community |

Pemetaan `FOUNDER`/`ADMIN` → `admin` sudah aktif dan sudah diuji. Field
`isAdmin` pada akun Terminal lama **tidak lagi memberi hak apa pun** pada akun
jembatan, karena role akun jembatan selalu dibaca dari Community.

Pengangkatan FOUNDER di Community tetap **hanya lewat Firebase Console** —
tidak ada jalur dari dalam aplikasi. Itu disengaja, supaya satu akun admin
yang diretas tidak bisa mencetak admin baru.

---

## 6. Yang tidak perlu dimigrasikan

| Hal | Alasan |
|---|---|
| Akun & profil Community | tidak disentuh sama sekali |
| `members/{uid}` di project Terminal (direktori nama) | diganti oleh `profiles/{uid}` Community; jalur tulisnya ditutup di Rules P2, dokumen lama dibiarkan |
| `users/{uid}.email` di project Terminal | email member ada di Community (`members_private/{uid}`); project Terminal tidak menyimpannya lagi |
| `community_chat` di project Terminal | fitur chat yang sebenarnya ada di Community; koleksi ini tidak disentuh |
