#!/usr/bin/env node
'use strict';
/**
 * LANGKAH 4 — RESET TERKONTROL
 *
 * ############################################################################
 * SKRIP INI MENGHAPUS DATA SECARA PERMANEN. TIDAK ADA UNDO.
 * ############################################################################
 *
 * Default: DRY RUN — tidak menghapus apa pun, hanya melaporkan apa yang AKAN
 * dihapus. Untuk benar-benar menghapus, keenam syarat ini harus terpenuhi:
 *
 *   1. --project <ID> diisi, dan cocok dengan project_id service account
 *   2. nama project tidak menyerupai project Community
 *   3. laporan 03-verify-backup berstatus LULUS dan berumur < 24 jam
 *   4. jumlah di laporan backup masih cocok dengan database saat ini
 *      (kalau ada data baru masuk setelah backup, skrip berhenti)
 *   5. flag --execute diberikan
 *   6. operator MENGETIK ULANG Project ID di prompt interaktif
 *
 * Pakai:
 *   # lihat dampaknya dulu (aman, tidak menghapus)
 *   node tools/reset/04-reset.js --project <ID> --key ./service-account.json
 *
 *   # eksekusi sungguhan
 *   node tools/reset/04-reset.js --project <ID> --key ./service-account.json --execute
 *
 * Opsional:
 *   --keep-admins          pertahankan akun dengan isAdmin:true (Auth + Firestore)
 *   --keep-uid <UID>       pertahankan UID tertentu (boleh diulang)
 *   --include-chat         ikut hapus community_chat (default: TIDAK)
 *   --backup <dir>         folder backup (default ./reset-backup)
 *
 * YANG TIDAK PERNAH DISENTUH SKRIP INI:
 *   - Firestore Rules, indexes, konfigurasi Authentication
 *   - Netlify Functions, environment variables, konfigurasi API
 *   - koleksi news_events dan content_research (konten admin)
 *   - koleksi apa pun yang tidak dikenal aplikasi
 *   - project Firebase lain, termasuk MSFX Private Chat Community
 */

const {
  SCOPE, USER_SUBCOLLECTIONS, parseArgs, keepUids, confirmTyped,
  initAdmin, writeReport, readLatest, countCollection, banner, die,
} = require('./lib/common');

const MAX_BACKUP_AGE_MS = 24 * 60 * 60 * 1000;
const BATCH = 400; // batas aman Firestore (maks 500 operasi per batch)

async function deleteDocRecursive(db, ref, stats, dryRun) {
  // Subkoleksi HARUS dihapus lebih dulu: menghapus dokumen induk di Firestore
  // TIDAK menghapus subkoleksinya — dokumennya jadi yatim dan tetap terbaca.
  const subs = await ref.listCollections();
  for (const col of subs) {
    const snap = await col.get();
    stats.subcollections[col.id] = (stats.subcollections[col.id] || 0) + snap.size;
    if (!dryRun && snap.size) {
      let batch = db.batch(), n = 0;
      for (const d of snap.docs) {
        batch.delete(d.ref);
        if (++n >= BATCH) { await batch.commit(); batch = db.batch(); n = 0; }
      }
      if (n) await batch.commit();
    }
  }
  if (!dryRun) await ref.delete();
  stats.documents++;
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const keep = new Set(keepUids(process.argv.slice(2)));
  const dryRun = !args.execute;
  const { admin, db, auth, projectId } = initAdmin(args);

  banner(
    dryRun ? 'RESET — DRY RUN (tidak menghapus apa pun)' : 'RESET — EKSEKUSI SUNGGUHAN',
    projectId,
    dryRun ? 'SIMULASI' : '⚠ PENGHAPUSAN PERMANEN'
  );

  // ======================================================== syarat 3 & 4
  const verify = readLatest('03-verify-backup', args['report-out']);
  if (!verify) {
    die(
      'Laporan verifikasi backup tidak ditemukan.\n' +
      '  Jalankan dulu:\n' +
      '    node tools/reset/01-inventory.js --project ' + projectId + ' --key <sa.json> --deep\n' +
      '    node tools/reset/02-backup.js    --project ' + projectId + ' --key <sa.json>\n' +
      '    node tools/reset/03-verify-backup.js --project ' + projectId + ' --key <sa.json>'
    );
  }
  if (verify.projectId !== projectId) {
    die(`Laporan backup untuk project "${verify.projectId}", bukan "${projectId}".`);
  }
  if (!verify.passed) {
    die(`Verifikasi backup BELUM lulus (${verify.failedCount} gagal). Perbaiki dulu — lihat laporannya.`);
  }
  const age = Date.now() - new Date(verify.verifiedAt).getTime();
  if (age > MAX_BACKUP_AGE_MS) {
    die(
      `Backup terakhir diverifikasi ${Math.round(age / 3600000)} jam lalu (batas 24 jam).\n` +
      '  Data bisa sudah berubah. Jalankan ulang 02-backup.js dan 03-verify-backup.js.'
    );
  }
  console.log(`✓ Backup terverifikasi ${Math.round(age / 60000)} menit lalu\n`);

  // ===================================================== kumpulkan sasaran
  console.log('Menghitung sasaran…\n');

  const keepFromAdmins = new Set();
  if (args['keep-admins']) {
    const adminsSnap = await db.collection('users').where('isAdmin', '==', true).get();
    adminsSnap.docs.forEach((d) => keepFromAdmins.add(d.id));
    console.log(`   --keep-admins: ${keepFromAdmins.size} akun admin akan DIPERTAHANKAN`);
  }
  const keepAll = new Set([...keep, ...keepFromAdmins]);
  if (keep.size) console.log(`   --keep-uid   : ${[...keep].join(', ')}`);

  // Syarat 4: jumlah live masih cocok dengan saat backup diverifikasi?
  const before = {};
  for (const [name, meta] of Object.entries(SCOPE)) {
    before[name] = await countCollection(db, name);
    if (meta.inScope) {
      const chk = verify.checks.find((c) => c.name === `jumlah ${name} cocok`);
      if (chk && chk.detail) {
        const m = /database (\d+) vs backup (\d+)/.exec(chk.detail);
        if (m && Number(m[1]) !== before[name]) {
          die(
            `Koleksi "${name}" berubah sejak backup diverifikasi ` +
            `(${m[1]} → ${before[name]} dokumen).\n` +
            '  Ada data baru yang belum ter-backup. Jalankan ulang 02-backup.js dan 03-verify-backup.js.'
          );
        }
      }
    }
  }

  let authTotal = 0;
  const authToDelete = [];
  let pageToken;
  do {
    const res = await auth.listUsers(1000, pageToken);
    for (const u of res.users) {
      authTotal++;
      if (!keepAll.has(u.uid)) authToDelete.push(u.uid);
    }
    pageToken = res.pageToken;
  } while (pageToken);

  const collectionsToReset = Object.entries(SCOPE)
    .filter(([name, m]) => {
      if (!m.inScope) return false;
      if (name === 'community_chat' && !args['include-chat']) return false;
      return true;
    })
    .map(([n]) => n);

  // ============================================================= ringkasan
  console.log('\n' + '='.repeat(70));
  console.log('  YANG AKAN DIHAPUS');
  console.log('='.repeat(70));
  console.log(`  Akun Authentication     : ${authToDelete.length} dari ${authTotal}`);
  if (keepAll.size) console.log(`    dipertahankan         : ${keepAll.size} akun`);
  for (const name of collectionsToReset) {
    console.log(`  Koleksi ${name.padEnd(16)}: ${before[name]} dokumen (+ subkoleksinya)`);
  }
  console.log('\n  YANG DIPERTAHANKAN');
  console.log(`  news_events             : ${before.news_events} dokumen`);
  console.log(`  content_research        : ${before.content_research} dokumen`);
  if (!args['include-chat']) {
    console.log(`  community_chat          : ${before.community_chat} dokumen (pakai --include-chat untuk ikut dihapus)`);
  }
  console.log('  Rules, indexes, config Auth, Netlify Functions, env vars: TIDAK DISENTUH');
  console.log('='.repeat(70));

  if (dryRun) {
    console.log('\n  Ini DRY RUN — tidak ada yang dihapus.');
    console.log('  Untuk eksekusi sungguhan, tambahkan --execute\n');
    writeReport('04-reset-dryrun', {
      step: 'reset-dryrun', projectId, at: new Date().toISOString(),
      wouldDelete: { authAccounts: authToDelete.length, collections: collectionsToReset, counts: before },
      keptUids: [...keepAll],
    }, args['report-out']);
    process.exit(0);
  }

  // ====================================================== syarat 6: ketik ulang
  console.log('\n  ⚠  PENGHAPUSAN PERMANEN. TIDAK ADA UNDO.');
  console.log(`  Ketik ulang Project ID untuk melanjutkan: ${projectId}`);
  const ok = await confirmTyped('\n  Project ID > ', projectId);
  if (!ok) die('Project ID tidak cocok. Dibatalkan — tidak ada yang dihapus.');

  const ok2 = await confirmTyped('  Ketik HAPUS untuk konfirmasi terakhir > ', 'HAPUS');
  if (!ok2) die('Dibatalkan — tidak ada yang dihapus.');

  // ================================================================ eksekusi
  const started = Date.now();
  const stats = { documents: 0, subcollections: {}, authDeleted: 0, errors: [] };

  console.log('\nMenghapus Firestore…');
  for (const name of collectionsToReset) {
    process.stdout.write(`   ${name} … `);
    const snap = await db.collection(name).get();
    let n = 0;
    for (const doc of snap.docs) {
      if (keepAll.has(doc.id)) continue;
      try {
        await deleteDocRecursive(db, doc.ref, stats, false);
        n++;
      } catch (e) {
        stats.errors.push(`${name}/${doc.id}: ${e.message}`);
      }
    }
    console.log(`${n} dokumen dihapus`);
  }

  console.log('\nMenghapus akun Authentication…');
  for (let i = 0; i < authToDelete.length; i += 1000) {
    const chunk = authToDelete.slice(i, i + 1000);
    try {
      const res = await auth.deleteUsers(chunk);
      stats.authDeleted += res.successCount;
      res.errors.forEach((e) => stats.errors.push(`auth[${chunk[e.index]}]: ${e.error.message}`));
      process.stdout.write(`\r   ${stats.authDeleted}/${authToDelete.length} akun…`);
    } catch (e) {
      stats.errors.push('auth batch: ' + e.message);
    }
  }
  console.log(`\r   ${stats.authDeleted}/${authToDelete.length} akun dihapus      `);

  // ================================================================ sesudah
  const after = {};
  for (const name of Object.keys(SCOPE)) after[name] = await countCollection(db, name);

  let authAfter = 0;
  pageToken = undefined;
  do {
    const res = await auth.listUsers(1000, pageToken);
    authAfter += res.users.length;
    pageToken = res.pageToken;
  } while (pageToken);

  const report = {
    step: 'reset-executed',
    projectId,
    executedAt: new Date().toISOString(),
    durationSeconds: Math.round((Date.now() - started) / 1000),
    keptUids: [...keepAll],
    collectionsReset: collectionsToReset,
    auth: { before: authTotal, deleted: stats.authDeleted, after: authAfter },
    firestore: Object.fromEntries(Object.keys(SCOPE).map((k) => [k, { before: before[k], after: after[k] }])),
    subcollectionDocsDeleted: stats.subcollections,
    totalDocumentsDeleted: stats.documents,
    errors: stats.errors,
  };

  console.log('\n' + '='.repeat(70));
  console.log('  LAPORAN SEBELUM / SESUDAH');
  console.log('='.repeat(70));
  console.log(`  Akun Authentication : ${authTotal} → ${authAfter}`);
  for (const k of Object.keys(SCOPE)) {
    const tag = collectionsToReset.includes(k) ? '' : '  (dipertahankan)';
    console.log(`  ${k.padEnd(20)}: ${String(before[k]).padStart(5)} → ${String(after[k]).padStart(5)}${tag}`);
  }
  console.log(`  Dokumen subkoleksi  : ${JSON.stringify(stats.subcollections)}`);
  console.log(`  Durasi              : ${report.durationSeconds} detik`);
  if (stats.errors.length) {
    console.log(`\n  ⚠ ${stats.errors.length} kesalahan — koleksi/dokumen berikut TIDAK terverifikasi terhapus:`);
    stats.errors.slice(0, 20).forEach((e) => console.log('     - ' + e));
    if (stats.errors.length > 20) console.log(`     … dan ${stats.errors.length - 20} lainnya (lihat laporan JSON)`);
  }
  console.log('='.repeat(70));

  writeReport('04-reset-executed', report, args['report-out']);
  console.log('\nLangkah berikutnya: node tools/reset/05-verify-reset.js --project ' + projectId + ' --key <sa.json>');
  process.exit(stats.errors.length ? 1 : 0);
})().catch((e) => { console.error('\nFATAL:', e.message); process.exit(1); });
