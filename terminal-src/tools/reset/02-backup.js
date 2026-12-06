#!/usr/bin/env node
'use strict';
/**
 * LANGKAH 2 — BACKUP (HANYA MEMBACA)
 *
 * Mengekspor SEMUA data dalam cakupan reset ke file JSON lokal, termasuk
 * seluruh subkoleksi di bawah users/{uid}. Ini backup yang bisa dipulihkan
 * kembali oleh 02b-restore.js.
 *
 * Pakai:
 *   node tools/reset/02-backup.js --project <PROJECT_ID> --key ./service-account.json
 *
 * Opsional:
 *   --out <dir>        folder backup (default ./reset-backup)
 *   --include-unscoped ikut membackup news_events & content_research
 *                      (disarankan — ukurannya kecil, dan gratis jadi aman)
 *
 * CATATAN AKUN AUTHENTICATION:
 * Admin SDK tidak bisa mengekspor hash password. Untuk itu pakai Firebase CLI:
 *
 *   firebase auth:export auth-backup.json --project <PROJECT_ID>
 *
 * Simpan file itu di tempat aman dan JANGAN commit ke repository — isinya
 * hash password seluruh member. Skrip ini akan mengingatkan kalau file itu
 * belum ada.
 */

const fs = require('fs');
const path = require('path');
const {
  SCOPE, USER_SUBCOLLECTIONS, parseArgs, initAdmin, writeReport, banner, die,
} = require('./lib/common');

/** Firestore Timestamp / GeoPoint / DocumentReference → bentuk yang bisa di-JSON-kan. */
function serialize(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function' && value._seconds !== undefined) {
      return { __type: 'timestamp', seconds: value._seconds, nanoseconds: value._nanoseconds };
    }
    if (value._latitude !== undefined && value._longitude !== undefined) {
      return { __type: 'geopoint', latitude: value._latitude, longitude: value._longitude };
    }
    if (value._path && typeof value.path === 'string') {
      return { __type: 'reference', path: value.path };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = serialize(v);
    return out;
  }
  return value;
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const { db, projectId } = initAdmin(args);
  const outDir = args.out || './reset-backup';

  banner('BACKUP DATA — SEBELUM RESET', projectId, 'HANYA MEMBACA');

  fs.mkdirSync(outDir, { recursive: true });

  const manifest = {
    step: 'backup',
    projectId,
    takenAt: new Date().toISOString(),
    files: {},
    counts: {},
    warnings: [],
  };

  const targets = Object.entries(SCOPE).filter(([, m]) => m.inScope || args['include-unscoped']);

  for (const [name, meta] of targets) {
    process.stdout.write(`   ${name} … `);
    const snap = await db.collection(name).get();
    const docs = [];

    for (const doc of snap.docs) {
      const entry = { id: doc.id, data: serialize(doc.data()), subcollections: {} };

      // Subkoleksi — ini bagian yang paling sering terlewat.
      if (name === 'users') {
        const subs = await doc.ref.listCollections();
        for (const c of subs) {
          const ss = await c.get();
          entry.subcollections[c.id] = ss.docs.map((d) => ({ id: d.id, data: serialize(d.data()) }));
          if (!USER_SUBCOLLECTIONS.includes(c.id)) {
            manifest.warnings.push(`Subkoleksi tak dikenal ikut dibackup: users/${doc.id}/${c.id}`);
          }
        }
      }
      docs.push(entry);
    }

    const file = path.join(outDir, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify({ collection: name, projectId, docs }, null, 2));

    const subTotal = docs.reduce((a, d) => a + Object.values(d.subcollections).reduce((x, y) => x + y.length, 0), 0);
    manifest.files[name] = path.basename(file);
    manifest.counts[name] = { documents: docs.length, subcollectionDocuments: subTotal };
    console.log(`${docs.length} dok` + (subTotal ? ` + ${subTotal} dok subkoleksi` : ''));
  }

  // ---- pengingat backup Authentication ----
  const authFile = args['auth-file'] || 'auth-backup.json';
  const authExists = fs.existsSync(authFile);
  manifest.authBackup = { file: authFile, present: authExists };
  if (!authExists) {
    manifest.warnings.push(
      `Backup Authentication belum ada (${authFile}). Jalankan: ` +
      `firebase auth:export ${authFile} --project ${projectId}`
    );
  } else {
    try {
      const a = JSON.parse(fs.readFileSync(authFile, 'utf8'));
      manifest.authBackup.accounts = Array.isArray(a.users) ? a.users.length : 0;
    } catch (e) {
      manifest.warnings.push('Backup Authentication ada tapi tidak bisa diurai sebagai JSON.');
    }
  }

  const totalDocs = Object.values(manifest.counts).reduce((a, c) => a + c.documents + c.subcollectionDocuments, 0);
  manifest.summary = { totalDocumentsBackedUp: totalDocs, outDir: path.resolve(outDir) };

  console.log('\n' + '='.repeat(70));
  console.log(`  Total dokumen di-backup : ${totalDocs}`);
  console.log(`  Lokasi                  : ${path.resolve(outDir)}`);
  console.log(`  Backup Authentication   : ${authExists ? 'ADA (' + (manifest.authBackup.accounts ?? '?') + ' akun)' : 'BELUM ADA'}`);
  console.log('='.repeat(70));

  if (manifest.warnings.length) {
    console.log('\nPERINGATAN:');
    manifest.warnings.forEach((w) => console.log('  ⚠ ' + w));
  }

  if (!authExists) {
    console.log('\n  Jalankan dulu perintah ini sebelum lanjut:');
    console.log(`     firebase auth:export ${authFile} --project ${projectId}`);
    console.log('  Lalu jalankan ulang skrip backup ini.');
  }

  writeReport('02-backup', manifest, args['report-out']);
  console.log('\nLangkah berikutnya: node tools/reset/03-verify-backup.js --project ' + projectId + ' --key <sa.json>');
  process.exit(0);
})().catch((e) => { console.error('\nFATAL:', e.message); process.exit(1); });
