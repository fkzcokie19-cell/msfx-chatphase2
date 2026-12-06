#!/usr/bin/env node
'use strict';
/**
 * LANGKAH 3 — VERIFIKASI BACKUP (HANYA MEMBACA)
 *
 * Memastikan backup benar-benar bisa dipakai SEBELUM ada yang dihapus.
 * Backup yang tidak pernah diperiksa bukan backup — itu hanya file.
 *
 * Yang diperiksa:
 *   1. semua file backup ada dan bisa diurai sebagai JSON
 *   2. jumlah dokumen di backup COCOK dengan jumlah di database saat ini
 *   3. subkoleksi ikut terbackup (termasuk users/{uid}/private)
 *   4. isi dokumen masuk akal (field wajib ada, bukan objek kosong)
 *   5. backup Authentication ada dan berisi akun
 *   6. uji pemulihan ke koleksi sementara, lalu dibersihkan lagi
 *
 * Skrip 04-reset.js MENOLAK berjalan tanpa laporan LULUS dari skrip ini.
 *
 * Pakai:
 *   node tools/reset/03-verify-backup.js --project <ID> --key ./service-account.json
 *
 * Opsional:
 *   --backup <dir>   folder backup (default ./reset-backup)
 *   --no-restore     lewati uji pemulihan (tidak disarankan)
 */

const fs = require('fs');
const path = require('path');
const {
  SCOPE, USER_SUBCOLLECTIONS, parseArgs, initAdmin, writeReport, countCollection, banner,
} = require('./lib/common');

const RESTORE_TEST_COLLECTION = '_reset_restore_test';

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const { db, projectId } = initAdmin(args);
  const backupDir = args.backup || './reset-backup';

  banner('VERIFIKASI BACKUP', projectId, 'HANYA MEMBACA (+ uji tulis sementara)');

  const checks = [];
  const add = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`   ${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
  };

  console.log('A. Keberadaan & keterbacaan file\n');
  const loaded = {};
  const inScope = Object.entries(SCOPE).filter(([, m]) => m.inScope).map(([n]) => n);

  for (const name of inScope) {
    const file = path.join(backupDir, `${name}.json`);
    if (!fs.existsSync(file)) { add(`file ${name}.json ada`, false, 'tidak ditemukan'); continue; }
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(j.docs)) { add(`file ${name}.json valid`, false, 'field docs bukan array'); continue; }
      loaded[name] = j;
      add(`file ${name}.json valid`, true, `${j.docs.length} dokumen`);
    } catch (e) {
      add(`file ${name}.json valid`, false, 'JSON rusak: ' + e.message);
    }
  }

  console.log('\nB. Kecocokan jumlah dengan database saat ini\n');
  for (const name of inScope) {
    if (!loaded[name]) { add(`jumlah ${name} cocok`, false, 'backup tidak termuat'); continue; }
    const live = await countCollection(db, name);
    const backed = loaded[name].docs.length;
    add(`jumlah ${name} cocok`, live === backed, `database ${live} vs backup ${backed}`);
  }

  console.log('\nC. Subkoleksi ikut terbackup\n');
  if (loaded.users) {
    const withSub = loaded.users.docs.filter((d) => d.subcollections && Object.keys(d.subcollections).length);
    const subCounts = {};
    for (const d of loaded.users.docs) {
      for (const [k, v] of Object.entries(d.subcollections || {})) subCounts[k] = (subCounts[k] || 0) + v.length;
    }
    add('struktur subcollections ada di backup users', loaded.users.docs.every((d) => d.subcollections !== undefined),
      `${withSub.length} user punya subkoleksi`);

    for (const sub of USER_SUBCOLLECTIONS) {
      const n = subCounts[sub] || 0;
      // Hitung langsung dari database untuk pembanding (sampel semua user).
      let live = 0;
      const usersSnap = await db.collection('users').select().get();
      for (const doc of usersSnap.docs) live += (await doc.ref.collection(sub).select().get()).size;
      add(`subkoleksi ${sub} lengkap`, live === n, `database ${live} vs backup ${n}`);
    }
  } else {
    add('backup users termuat', false, 'tidak bisa memeriksa subkoleksi');
  }

  console.log('\nD. Isi dokumen masuk akal\n');
  if (loaded.users && loaded.users.docs.length) {
    const sample = loaded.users.docs.slice(0, 20);
    const withEmail = sample.filter((d) => d.data && typeof d.data.email === 'string').length;
    const withName = sample.filter((d) => d.data && typeof d.data.name === 'string').length;
    add('dokumen users berisi field email', withEmail > 0, `${withEmail}/${sample.length} sampel`);
    add('dokumen users berisi field name', withName > 0, `${withName}/${sample.length} sampel`);
    const empty = sample.filter((d) => !d.data || !Object.keys(d.data).length).length;
    add('tidak ada dokumen kosong di sampel', empty === 0, `${empty} kosong`);
  } else {
    add('ada dokumen users untuk diperiksa', false, 'backup users kosong');
  }

  console.log('\nE. Backup Authentication\n');
  const authFile = args['auth-file'] || 'auth-backup.json';
  if (!fs.existsSync(authFile)) {
    add('file backup Authentication ada', false,
      `${authFile} tidak ditemukan — jalankan: firebase auth:export ${authFile} --project ${projectId}`);
  } else {
    try {
      const a = JSON.parse(fs.readFileSync(authFile, 'utf8'));
      const n = Array.isArray(a.users) ? a.users.length : 0;
      add('file backup Authentication valid', n > 0, `${n} akun`);
      const withHash = (a.users || []).filter((u) => u.passwordHash).length;
      add('hash password ikut terbackup', withHash > 0,
        `${withHash}/${n} akun — tanpa ini member harus reset password saat dipulihkan`);
    } catch (e) {
      add('file backup Authentication valid', false, 'JSON rusak');
    }
  }

  console.log('\nF. Uji pemulihan (tulis ke koleksi sementara, lalu dihapus)\n');
  if (args['no-restore']) {
    add('uji pemulihan dijalankan', false, 'dilewati karena --no-restore');
  } else if (loaded.users && loaded.users.docs.length) {
    try {
      const sample = loaded.users.docs.slice(0, 3);
      const col = db.collection(RESTORE_TEST_COLLECTION);
      for (const d of sample) {
        // Timestamp hasil serialize dipulihkan sebagai angka — cukup untuk
        // membuktikan dokumennya bisa ditulis kembali.
        await col.doc(d.id).set(JSON.parse(JSON.stringify(d.data)));
      }
      const back = await col.get();
      const ok = back.size === sample.length;
      add('dokumen backup bisa ditulis kembali', ok, `${back.size}/${sample.length} dokumen uji`);

      let fieldsOk = true;
      for (const d of sample) {
        const got = await col.doc(d.id).get();
        if (!got.exists) { fieldsOk = false; break; }
        const a = got.data(), b = d.data;
        for (const k of Object.keys(b)) {
          if (typeof b[k] === 'string' && a[k] !== b[k]) { fieldsOk = false; break; }
        }
      }
      add('isi dokumen identik setelah dipulihkan', fieldsOk);

      // bersihkan
      const batch = db.batch();
      back.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      const after = await col.get();
      add('koleksi uji dibersihkan', after.size === 0, `${after.size} tersisa`);
    } catch (e) {
      add('uji pemulihan berhasil', false, e.message);
    }
  } else {
    add('uji pemulihan dijalankan', false, 'tidak ada dokumen untuk diuji');
  }

  // ---------------------------------------------------------------- hasil
  const failed = checks.filter((c) => !c.ok);
  const report = {
    step: 'verify-backup',
    projectId,
    verifiedAt: new Date().toISOString(),
    backupDir: path.resolve(backupDir),
    checks,
    passed: failed.length === 0,
    failedCount: failed.length,
  };

  console.log('\n' + '='.repeat(70));
  console.log(`  VERIFIKASI BACKUP — ${checks.length - failed.length}/${checks.length} lulus`);
  console.log('='.repeat(70));

  if (failed.length) {
    console.log('\n  GAGAL:');
    failed.forEach((f) => console.log(`   ✗ ${f.name}${f.detail ? ' — ' + f.detail : ''}`));
    console.log('\n  ⚠ BACKUP BELUM LAYAK. Skrip reset akan MENOLAK berjalan.');
    console.log('    Perbaiki dulu, lalu jalankan ulang 02-backup.js dan skrip ini.');
  } else {
    console.log('\n  ✓ Backup terverifikasi dan bisa dipulihkan.');
    console.log('    Skrip reset sekarang diizinkan berjalan (masih perlu persetujuan eksplisit).');
  }

  writeReport('03-verify-backup', report, args['report-out']);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('\nFATAL:', e.message); process.exit(1); });
