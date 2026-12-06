#!/usr/bin/env node
'use strict';
/**
 * LANGKAH 1 — INVENTARIS (HANYA MEMBACA, tidak mengubah apa pun)
 *
 * Menghitung apa yang sebenarnya ada SEBELUM reset. Angka dari skrip ini
 * yang nanti dibandingkan dengan angka sesudah reset — tanpa ini, tidak ada
 * dasar untuk menyatakan reset berhasil.
 *
 * Pakai:
 *   node tools/reset/01-inventory.js --project <PROJECT_ID> --key ./service-account.json
 *
 * Opsional:
 *   --deep        periksa subkoleksi SETIAP user (lambat pada ribuan akun,
 *                 tapi inilah yang menemukan subkoleksi yatim)
 *   --out <dir>   folder laporan (default ./reset-reports)
 */

const {
  SCOPE, USER_SUBCOLLECTIONS, parseArgs, initAdmin, writeReport, countCollection, banner,
} = require('./lib/common');

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const { auth, db, projectId } = initAdmin(args);

  banner('INVENTARIS DATA — SEBELUM RESET', projectId, 'HANYA MEMBACA');

  const report = {
    step: 'inventory',
    projectId,
    takenAt: new Date().toISOString(),
    auth: {},
    firestore: {},
    userSubcollections: {},
    warnings: [],
  };

  // ---------------------------------------------------------------- Auth
  console.log('A. Firebase Authentication');
  let total = 0, admins = 0, disabledAcc = 0;
  const sample = [];
  let pageToken;
  do {
    const res = await auth.listUsers(1000, pageToken);
    for (const u of res.users) {
      total++;
      if (u.disabled) disabledAcc++;
      if (u.customClaims && u.customClaims.role === 'admin') admins++;
      if (sample.length < 5) {
        sample.push({ uid: u.uid, emailDomain: (u.email || '').split('@')[1] || null, created: u.metadata.creationTime });
      }
    }
    pageToken = res.pageToken;
  } while (pageToken);

  report.auth = { totalAccounts: total, disabledAccounts: disabledAcc, adminsByCustomClaim: admins, sample };
  console.log(`   Total akun            : ${total}`);
  console.log(`   Akun dinonaktifkan    : ${disabledAcc}`);
  console.log(`   Admin (custom claim)  : ${admins}`);

  // ------------------------------------------------------------ Firestore
  console.log('\nB. Firestore — koleksi tingkat atas');
  for (const [name, meta] of Object.entries(SCOPE)) {
    const n = await countCollection(db, name);
    report.firestore[name] = { count: n, inScope: meta.inScope, optional: !!meta.optional, description: meta.description };
    const tag = meta.inScope ? (meta.optional ? 'DIRESET (opsional)' : 'DIRESET') : 'DIPERTAHANKAN';
    console.log(`   ${name.padEnd(18)} ${String(n).padStart(6)} dok   → ${tag}`);
  }

  // Koleksi yang ADA di database tapi tidak dikenal aplikasi.
  console.log('\nC. Koleksi tak dikenal (ada di database, tidak dipakai aplikasi)');
  const known = new Set(Object.keys(SCOPE));
  const all = await db.listCollections();
  const unknown = all.map((c) => c.id).filter((id) => !known.has(id));
  report.firestore._unknownCollections = {};
  if (unknown.length) {
    for (const id of unknown) {
      const n = await countCollection(db, id);
      report.firestore._unknownCollections[id] = n;
      console.log(`   ${id.padEnd(18)} ${String(n).padStart(6)} dok   → TIDAK DISENTUH (tidak dikenal)`);
    }
    report.warnings.push(
      `Ada ${unknown.length} koleksi tak dikenal: ${unknown.join(', ')}. ` +
      'Skrip reset TIDAK akan menyentuhnya. Periksa manual apakah berisi data pengguna.'
    );
  } else {
    console.log('   (tidak ada)');
  }

  // ------------------------------------------------- Subkoleksi users/{uid}
  console.log('\nD. Subkoleksi di bawah users/{uid}');
  console.log('   PENTING: menghapus dokumen users/{uid} TIDAK menghapus subkoleksinya.');
  console.log('   Tanpa penghapusan rekursif, journal & token Telegram akan tertinggal.\n');

  const totals = Object.fromEntries(USER_SUBCOLLECTIONS.map((s) => [s, 0]));
  const usersWithData = new Set();

  if (args.deep) {
    const usersSnap = await db.collection('users').select().get();
    let i = 0;
    for (const doc of usersSnap.docs) {
      i++;
      if (i % 50 === 0) process.stdout.write(`\r   memeriksa ${i}/${usersSnap.size} user…`);
      for (const sub of USER_SUBCOLLECTIONS) {
        const s = await doc.ref.collection(sub).select().get();
        if (s.size) { totals[sub] += s.size; usersWithData.add(doc.id); }
      }
      // Subkoleksi lain yang tidak kita kenal
      const subs = await doc.ref.listCollections();
      for (const c of subs) {
        if (!USER_SUBCOLLECTIONS.includes(c.id)) {
          totals[c.id] = (totals[c.id] || 0) + (await c.select().get()).size;
          report.warnings.push(`Subkoleksi tak dikenal di users/${doc.id}/${c.id} — periksa manual.`);
        }
      }
    }
    process.stdout.write('\r' + ' '.repeat(50) + '\r');
  } else {
    // Mode cepat: ambil contoh 25 user saja.
    const usersSnap = await db.collection('users').limit(25).select().get();
    for (const doc of usersSnap.docs) {
      for (const sub of USER_SUBCOLLECTIONS) {
        const s = await doc.ref.collection(sub).select().get();
        if (s.size) { totals[sub] += s.size; usersWithData.add(doc.id); }
      }
    }
    report.warnings.push(
      'Mode cepat: subkoleksi hanya disampel dari 25 user pertama. ' +
      'Jalankan ulang dengan --deep untuk angka yang lengkap sebelum reset.'
    );
  }

  report.userSubcollections = {
    mode: args.deep ? 'deep (semua user)' : 'sample (25 user pertama)',
    counts: totals,
    usersWithSubcollectionData: usersWithData.size,
  };

  for (const [sub, n] of Object.entries(totals)) {
    console.log(`   users/{uid}/${sub.padEnd(12)} ${String(n).padStart(6)} dok`);
  }
  if (!args.deep) {
    console.log('\n   ⚠ Angka di atas hanya sampel 25 user. Jalankan dengan --deep');
    console.log('     untuk angka lengkap sebelum eksekusi reset.');
  }

  // ------------------------------------------------------------- Ringkasan
  const inScopeDocs = Object.entries(report.firestore)
    .filter(([k, v]) => v && v.inScope)
    .reduce((a, [, v]) => a + v.count, 0);
  const subDocs = Object.values(totals).reduce((a, b) => a + b, 0);

  report.summary = {
    authAccountsToDelete: total,
    firestoreDocsInScope: inScopeDocs,
    subcollectionDocsCounted: subDocs,
    note: 'Angka subkoleksi bersifat lengkap hanya kalau dijalankan dengan --deep',
  };

  console.log('\n' + '='.repeat(70));
  console.log('  RINGKASAN DAMPAK');
  console.log('='.repeat(70));
  console.log(`  Akun Authentication yang akan dihapus : ${total}`);
  console.log(`  Dokumen Firestore dalam cakupan       : ${inScopeDocs}`);
  console.log(`  Dokumen subkoleksi terhitung          : ${subDocs}`);
  console.log(`  Koleksi yang DIPERTAHANKAN            : news_events, content_research`);
  console.log('='.repeat(70));

  if (report.warnings.length) {
    console.log('\nPERINGATAN:');
    report.warnings.forEach((w) => console.log('  ⚠ ' + w));
  }

  writeReport('01-inventory', report, args.out);
  console.log('\nLangkah berikutnya: node tools/reset/02-backup.js --project ' + projectId + ' --key <sa.json>');
  process.exit(0);
})().catch((e) => { console.error('\nFATAL:', e.message); process.exit(1); });
