'use strict';
/**
 * Uji Firestore Security Rules MSFX Terminal Pro2 di Firestore Emulator.
 *
 * Jalankan:  npm run test:rules
 *   (= firebase emulators:exec --only firestore "node tests/rules/run.js")
 *
 * Skenario yang diuji sesuai DIRECTIVE §3:
 *   - akses tanpa login
 *   - pengguna biasa terhadap datanya sendiri
 *   - pengguna biasa terhadap data pengguna LAIN
 *   - operasi yang tidak diizinkan (eskalasi role, baca rahasia, spoofing)
 *   - akun yang dinonaktifkan
 *   - admin
 */

const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require('@firebase/rules-unit-testing');
const fs = require('fs');
const path = require('path');

const PROJECT_ID = 'msfx-terminal-pro2';
const RULES_PATH = path.join(__dirname, '..', '..', 'firestore.rules');

const UID_A = 'userA';
const UID_B = 'userB';
const UID_ADMIN = 'adminUser';
const UID_DISABLED = 'disabledUser';

let passed = 0;
let failed = 0;
const failures = [];

async function it(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed++;
    failures.push({ name, message: (err && err.message) || String(err) });
    console.log('  ✗ ' + name + '\n      ' + ((err && err.message) || err));
  }
}

function section(title) {
  console.log('\n' + title);
}

(async () => {
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });

  // ---- seed data lewat context tanpa rules ---------------------------------
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Date.now();
    await db.doc(`users/${UID_A}`).set({
      name: 'User A', email: 'a@msfx.test', createdAt: now, isAdmin: false, disabled: false, role: 'member',
    });
    await db.doc(`users/${UID_B}`).set({
      name: 'User B', email: 'b@msfx.test', createdAt: now, isAdmin: false, disabled: false, role: 'premium',
    });
    await db.doc(`users/${UID_ADMIN}`).set({
      name: 'Founder', email: 'admin@msfx.test', createdAt: now, isAdmin: true, disabled: false,
    });
    await db.doc(`users/${UID_DISABLED}`).set({
      name: 'Banned', email: 'x@msfx.test', createdAt: now, isAdmin: false, disabled: true,
    });
    // rahasia milik B (bot token Telegram)
    await db.doc(`users/${UID_B}/private/settings`).set({
      telegramBotToken: '123456:SECRET-TOKEN-B', telegramChatId: '999', telegramEnabled: true,
    });
    await db.doc(`users/${UID_B}/journal/t1`).set({ pair: 'XAUUSD', pnl: 120, createdAt: now });
    await db.doc(`users/${UID_B}/portfolio/main`).set({ balance: 5000, positions: [] });
    await db.doc(`members/${UID_B}`).set({ name: 'User B', joinedAt: now });
    await db.doc('community_chat/m1').set({ uid: UID_B, name: 'User B', text: 'hai', time: now });
    await db.doc('news_events/e1').set({
      title: 'US CPI', time: now + 3600000, impact: 'high', createdBy: UID_ADMIN, createdAt: now,
    });
    await db.doc('content_research/r1').set({
      title: 'Gold Outlook', published: true, publishedAt: now, createdBy: UID_ADMIN,
    });
    await db.doc('content_research/draft1').set({
      title: 'Draft rahasia', published: false, publishedAt: now, createdBy: UID_ADMIN,
    });
  });

  const anon = testEnv.unauthenticatedContext().firestore();
  const a = testEnv.authenticatedContext(UID_A, { email: 'a@msfx.test' }).firestore();
  const b = testEnv.authenticatedContext(UID_B, { email: 'b@msfx.test' }).firestore();
  const admin = testEnv.authenticatedContext(UID_ADMIN, { email: 'admin@msfx.test' }).firestore();
  const banned = testEnv.authenticatedContext(UID_DISABLED, { email: 'x@msfx.test' }).firestore();

  const now = () => Date.now();

  // =========================================================================
  section('1. AKSES TANPA LOGIN (harus ditolak semuanya)');
  await it('anon tidak bisa baca users/userA', () => assertFails(anon.doc(`users/${UID_A}`).get()));
  await it('anon tidak bisa list users', () => assertFails(anon.collection('users').get()));
  await it('anon tidak bisa baca community_chat', () => assertFails(anon.collection('community_chat').get()));
  await it('anon tidak bisa baca members', () => assertFails(anon.collection('members').get()));
  await it('anon tidak bisa baca news_events', () => assertFails(anon.collection('news_events').get()));
  await it('anon tidak bisa kirim chat', () =>
    assertFails(anon.collection('community_chat').add({ uid: 'x', name: 'x', text: 'hi', time: now() })));
  await it('anon tidak bisa bikin dokumen user', () =>
    assertFails(anon.doc('users/hacker').set({ name: 'h', email: 'h@x.id', createdAt: now(), isAdmin: true, disabled: false })));

  // =========================================================================
  section('2. PENGGUNA BIASA — DATA SENDIRI (harus boleh)');
  await it('A bisa baca dokumen user-nya sendiri', () => assertSucceeds(a.doc(`users/${UID_A}`).get()));
  await it('A bisa ubah nama sendiri', () => assertSucceeds(a.doc(`users/${UID_A}`).update({ name: 'User A baru' })));
  await it('A bisa tulis journal sendiri', () =>
    assertSucceeds(a.doc(`users/${UID_A}/journal/tx1`).set({ pair: 'XAUUSD', pnl: 50, createdAt: now() })));
  await it('A bisa baca journal sendiri', () => assertSucceeds(a.collection(`users/${UID_A}/journal`).get()));
  await it('A bisa tulis portfolio sendiri', () =>
    assertSucceeds(a.doc(`users/${UID_A}/portfolio/main`).set({ balance: 100, positions: [] })));
  await it('A bisa tulis alerts sendiri', () =>
    assertSucceeds(a.doc(`users/${UID_A}/alerts/main`).set({ list: [] })));
  await it('A bisa simpan token Telegram di private/settings sendiri', () =>
    assertSucceeds(a.doc(`users/${UID_A}/private/settings`).set({ telegramBotToken: 'tok', telegramChatId: '1', telegramEnabled: true })));
  await it('A bisa baca private/settings sendiri', () =>
    assertSucceeds(a.doc(`users/${UID_A}/private/settings`).get()));
  await it('A bisa daftar di members dengan nama saja', () =>
    assertSucceeds(a.doc(`members/${UID_A}`).set({ name: 'User A', joinedAt: now() })));
  await it('A bisa list members (direktori publik)', () => assertSucceeds(a.collection('members').get()));

  // =========================================================================
  section('3. PENGGUNA BIASA — DATA PENGGUNA LAIN (harus ditolak)');
  await it('A TIDAK bisa baca dokumen user B', () => assertFails(a.doc(`users/${UID_B}`).get()));
  await it('A TIDAK bisa list seluruh koleksi users', () => assertFails(a.collection('users').get()));
  await it('A TIDAK bisa baca token Telegram milik B  [CELAH LAMA]', () =>
    assertFails(a.doc(`users/${UID_B}/private/settings`).get()));
  await it('A TIDAK bisa baca journal B', () => assertFails(a.doc(`users/${UID_B}/journal/t1`).get()));
  await it('A TIDAK bisa list journal B', () => assertFails(a.collection(`users/${UID_B}/journal`).get()));
  await it('A TIDAK bisa baca portfolio B', () => assertFails(a.doc(`users/${UID_B}/portfolio/main`).get()));
  await it('A TIDAK bisa menulis journal B', () =>
    assertFails(a.doc(`users/${UID_B}/journal/evil`).set({ pair: 'FAKE', pnl: -1 })));
  await it('A TIDAK bisa menulis portfolio B', () =>
    assertFails(a.doc(`users/${UID_B}/portfolio/main`).set({ balance: 0, positions: [] })));
  await it('A TIDAK bisa mengubah profil B', () => assertFails(a.doc(`users/${UID_B}`).update({ name: 'diubah' })));
  await it('A TIDAK bisa membuat entri members untuk B', () =>
    assertFails(a.doc(`members/${UID_B}`).set({ name: 'palsu', joinedAt: now() })));

  // =========================================================================
  section('4. ESKALASI ROLE & FIELD TERKUNCI (harus ditolak)');
  await it('A TIDAK bisa set isAdmin:true pada dirinya  [CELAH LAMA]', () =>
    assertFails(a.doc(`users/${UID_A}`).set({ isAdmin: true }, { merge: true })));
  await it('A TIDAK bisa set disabled:false untuk melawan admin', () =>
    assertFails(a.doc(`users/${UID_A}`).update({ disabled: false })));
  await it('A TIDAK bisa mengubah email-nya', () =>
    assertFails(a.doc(`users/${UID_A}`).update({ email: 'lain@msfx.test' })));
  await it('A TIDAK bisa mengubah createdAt', () =>
    assertFails(a.doc(`users/${UID_A}`).update({ createdAt: 0 })));
  await it('A TIDAK bisa menaruh telegramBotToken di users/{uid} (harus di private)', () =>
    assertFails(a.doc(`users/${UID_A}`).set({ telegramBotToken: 'x' }, { merge: true })));
  await it('A TIDAK bisa mendaftar sebagai admin saat create', async () => {
    await assertFails(
      a.doc('users/brandNew').set({ name: 'n', email: 'a@msfx.test', createdAt: now(), isAdmin: true, disabled: false })
    );
  });
  await it('A TIDAK bisa menghapus dokumen akunnya (jejak audit)', () =>
    assertFails(a.doc(`users/${UID_A}`).delete()));
  await it('ADMIN pun TIDAK bisa mengangkat admin baru dari app', () =>
    assertFails(admin.doc(`users/${UID_B}`).update({ isAdmin: true })));
  await it('ADMIN TIDAK bisa membaca token Telegram user lain', () =>
    assertFails(admin.doc(`users/${UID_B}/private/settings`).get()));
  await it('ADMIN TIDAK bisa mengubah nama user lain', () =>
    assertFails(admin.doc(`users/${UID_B}`).update({ name: 'diubah admin' })));

  // =========================================================================
  section('5. ADMIN — yang memang boleh');
  await it('ADMIN bisa list users (halaman Admin)', () => assertSucceeds(admin.collection('users').get()));
  await it('ADMIN bisa baca dokumen user B', () => assertSucceeds(admin.doc(`users/${UID_B}`).get()));
  await it('ADMIN bisa menonaktifkan user B', () =>
    assertSucceeds(admin.doc(`users/${UID_B}`).update({
      disabled: true, disabledAt: now(), disabledReason: 'spam', disabledBy: UID_ADMIN,
    })));
  await it('ADMIN bisa mengaktifkan kembali user B', () =>
    assertSucceeds(admin.doc(`users/${UID_B}`).update({
      disabled: false, disabledAt: null, disabledReason: null, disabledBy: null,
    })));

  // =========================================================================
  section('6. COMMUNITY CHAT');
  await it('A bisa baca chat', () => assertSucceeds(a.collection('community_chat').get()));
  await it('A bisa kirim chat dengan uid sendiri', () =>
    assertSucceeds(a.collection('community_chat').add({ uid: UID_A, name: 'User A', text: 'halo', time: now() })));
  await it('A TIDAK bisa kirim chat menyamar jadi B  [spoofing]', () =>
    assertFails(a.collection('community_chat').add({ uid: UID_B, name: 'User B', text: 'palsu', time: now() })));
  await it('A TIDAK bisa kirim chat dengan timestamp masa depan', () =>
    assertFails(a.collection('community_chat').add({ uid: UID_A, name: 'User A', text: 'x', time: now() + 86400000 })));
  await it('A TIDAK bisa kirim chat 3000 karakter', () =>
    assertFails(a.collection('community_chat').add({ uid: UID_A, name: 'User A', text: 'x'.repeat(3000), time: now() })));
  await it('A TIDAK bisa kirim chat dengan field tambahan', () =>
    assertFails(a.collection('community_chat').add({ uid: UID_A, name: 'User A', text: 'x', time: now(), isPinned: true })));
  await it('A TIDAK bisa mengedit pesan B', () =>
    assertFails(a.doc('community_chat/m1').update({ text: 'diedit' })));
  await it('A TIDAK bisa menghapus pesan B', () => assertFails(a.doc('community_chat/m1').delete()));
  await it('B bisa menghapus pesannya sendiri', () => assertSucceeds(b.doc('community_chat/m1').delete()));
  await it('ADMIN bisa menghapus pesan user lain (moderasi)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('community_chat/m2').set({ uid: UID_A, name: 'User A', text: 'spam', time: Date.now() });
    });
    await assertSucceeds(admin.doc('community_chat/m2').delete());
  });

  // =========================================================================
  section('7. NEWS EVENTS (countdown bersama)');
  await it('A bisa baca news_events', () => assertSucceeds(a.collection('news_events').get()));
  await it('A TIDAK bisa menambah news_event  [CELAH LAMA]', () =>
    assertFails(a.collection('news_events').add({
      title: 'Fake CPI', time: now(), impact: 'high', createdBy: UID_A, createdAt: now(),
    })));
  await it('A TIDAK bisa menghapus news_event  [CELAH LAMA]', () =>
    assertFails(a.doc('news_events/e1').delete()));
  await it('ADMIN bisa menambah news_event', () =>
    assertSucceeds(admin.collection('news_events').add({
      title: 'US NFP', time: now() + 7200000, impact: 'high', createdBy: UID_ADMIN, createdAt: now(),
    })));
  await it('ADMIN TIDAK bisa menambah dengan impact tidak valid', () =>
    assertFails(admin.collection('news_events').add({
      title: 'X', time: now(), impact: 'EXTREME', createdBy: UID_ADMIN, createdAt: now(),
    })));
  await it('ADMIN bisa menghapus news_event', () => assertSucceeds(admin.doc('news_events/e1').delete()));

  // =========================================================================
  section('8. CONTENT RESEARCH (CMS)');
  await it('A bisa baca research yang published', () =>
    assertSucceeds(a.collection('content_research').where('published', '==', true).orderBy('publishedAt', 'desc').limit(30).get()));
  await it('A TIDAK bisa baca draft (published=false)', () =>
    assertFails(a.doc('content_research/draft1').get()));
  await it('A TIDAK bisa query tanpa filter published', () =>
    assertFails(a.collection('content_research').limit(30).get()));
  await it('A TIDAK bisa publish research  [CELAH LAMA]', () =>
    assertFails(a.collection('content_research').add({
      title: 'Palsu', published: true, publishedAt: now(), createdBy: UID_A,
    })));
  await it('ADMIN bisa publish research', () =>
    assertSucceeds(admin.collection('content_research').add({
      title: 'Gold Weekly', published: true, publishedAt: now(), createdBy: UID_ADMIN,
    })));
  await it('ADMIN bisa baca draft', () => assertSucceeds(admin.doc('content_research/draft1').get()));

  // =========================================================================
  section('9. AKUN DINONAKTIFKAN (disabled:true)');
  await it('user disabled masih bisa baca dokumennya sendiri', () =>
    assertSucceeds(banned.doc(`users/${UID_DISABLED}`).get()));
  await it('user disabled TIDAK bisa kirim chat', () =>
    assertFails(banned.collection('community_chat').add({
      uid: UID_DISABLED, name: 'Banned', text: 'hi', time: now(),
    })));
  await it('user disabled TIDAK bisa menulis journal', () =>
    assertFails(banned.doc(`users/${UID_DISABLED}/journal/x`).set({ pair: 'X', pnl: 1 })));
  await it('user disabled TIDAK bisa menulis portfolio', () =>
    assertFails(banned.doc(`users/${UID_DISABLED}/portfolio/main`).set({ balance: 1, positions: [] })));
  await it('user disabled TIDAK bisa mengubah namanya', () =>
    assertFails(banned.doc(`users/${UID_DISABLED}`).update({ name: 'lolos' })));

  // =========================================================================
  section('11. ROLE MEMBERSHIP (member / premium / vip / admin)');

  await it('A TIDAK bisa menaikkan role dirinya ke premium  [eskalasi]', () =>
    assertFails(a.doc(`users/${UID_A}`).update({ role: 'premium' })));
  await it('A TIDAK bisa menaikkan role dirinya ke vip  [eskalasi]', () =>
    assertFails(a.doc(`users/${UID_A}`).update({ role: 'vip' })));
  await it('A TIDAK bisa menaikkan role dirinya ke admin  [eskalasi]', () =>
    assertFails(a.doc(`users/${UID_A}`).update({ role: 'admin' })));
  await it('A TIDAK bisa set role lewat merge diam-diam', () =>
    assertFails(a.doc(`users/${UID_A}`).set({ role: 'premium' }, { merge: true })));
  await it('A TIDAK bisa mengubah role user lain', () =>
    assertFails(a.doc(`users/${UID_B}`).update({ role: 'member' })));
  await it('A TIDAK bisa mendaftar langsung sebagai premium', () =>
    assertFails(a.doc('users/newPrem').set({
      name: 'n', email: 'a@msfx.test', createdAt: Date.now(), isAdmin: false, disabled: false, role: 'premium',
    })));
  await it('pendaftaran dengan role member DITERIMA', async () => {
    const c = testEnv.authenticatedContext('newMember', { email: 'nm@msfx.test' }).firestore();
    await assertSucceeds(c.doc('users/newMember').set({
      name: 'New', email: 'nm@msfx.test', createdAt: Date.now(), isAdmin: false, disabled: false, role: 'member',
    }));
  });

  await it('ADMIN bisa menaikkan role user lain ke premium', () =>
    assertSucceeds(admin.doc(`users/${UID_A}`).update({
      role: 'premium', roleSetAt: Date.now(), roleSetBy: UID_ADMIN,
    })));
  await it('ADMIN bisa menurunkan role user lain ke member', () =>
    assertSucceeds(admin.doc(`users/${UID_A}`).update({
      role: 'member', roleSetAt: Date.now(), roleSetBy: UID_ADMIN,
    })));
  await it('ADMIN TIDAK bisa mengangkat role ke admin dari aplikasi', () =>
    assertFails(admin.doc(`users/${UID_A}`).update({
      role: 'admin', roleSetAt: Date.now(), roleSetBy: UID_ADMIN,
    })));
  await it('ADMIN TIDAK bisa mengubah role DIRINYA SENDIRI', () =>
    assertFails(admin.doc(`users/${UID_ADMIN}`).update({
      role: 'vip', roleSetAt: Date.now(), roleSetBy: UID_ADMIN,
    })));
  await it('ADMIN TIDAK bisa memalsukan roleSetBy jadi orang lain', () =>
    assertFails(admin.doc(`users/${UID_A}`).update({
      role: 'premium', roleSetAt: Date.now(), roleSetBy: UID_B,
    })));
  await it('ADMIN TIDAK bisa set role ke nilai di luar daftar', () =>
    assertFails(admin.doc(`users/${UID_A}`).update({
      role: 'superadmin', roleSetAt: Date.now(), roleSetBy: UID_ADMIN,
    })));
  await it('ADMIN TIDAK bisa menyelipkan isAdmin bersama perubahan role', () =>
    assertFails(admin.doc(`users/${UID_A}`).update({
      role: 'premium', isAdmin: true, roleSetAt: Date.now(), roleSetBy: UID_ADMIN,
    })));
  await it('user disabled TIDAK bisa mengubah role siapa pun', () =>
    assertFails(banned.doc(`users/${UID_A}`).update({ role: 'premium' })));
  await it('anon TIDAK bisa mengubah role', () =>
    assertFails(anon.doc(`users/${UID_A}`).update({ role: 'admin' })));

  // =========================================================================
  section('10. KOLEKSI YANG TIDAK DIDEFINISIKAN (default deny)');
  await it('A TIDAK bisa baca koleksi acak', () => assertFails(a.collection('rahasia_perusahaan').get()));
  await it('A TIDAK bisa menulis koleksi acak', () =>
    assertFails(a.collection('rahasia_perusahaan').add({ x: 1 })));
  await it('A TIDAK bisa menulis subcollection users/{uid}/apapun', () =>
    assertFails(a.doc(`users/${UID_A}/sesuatu/x`).set({ x: 1 })));
  await it('ADMIN pun TIDAK bisa menulis koleksi acak', () =>
    assertFails(admin.collection('rahasia_perusahaan').add({ x: 1 })));

  await testEnv.cleanup();

  console.log('\n' + '='.repeat(68));
  console.log(`FIRESTORE RULES TEST — ${passed} lulus, ${failed} gagal`);
  console.log('='.repeat(68));
  if (failed) {
    console.log('\nGAGAL:');
    failures.forEach((f) => console.log(' - ' + f.name + ': ' + f.message));
    process.exit(1);
  }
})().catch((err) => {
  console.error('\nFATAL:', err);
  process.exit(1);
});
