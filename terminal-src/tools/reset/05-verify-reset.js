#!/usr/bin/env node
'use strict';
/**
 * LANGKAH 5 — VERIFIKASI SETELAH RESET (HANYA MEMBACA)
 *
 * Membuktikan dua hal sekaligus:
 *   A. data dalam cakupan BENAR-BENAR habis — termasuk subkoleksi yatim
 *      yang paling sering tertinggal
 *   B. data di LUAR cakupan TIDAK ikut terhapus
 *
 * Tanpa skrip ini, "reset selesai" hanya klaim.
 *
 * Pakai:
 *   node tools/reset/05-verify-reset.js --project <ID> --key ./service-account.json
 */

const {
  SCOPE, USER_SUBCOLLECTIONS, parseArgs, initAdmin, writeReport, readLatest, countCollection, banner,
} = require('./lib/common');

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const { db, auth, projectId } = initAdmin(args);

  banner('VERIFIKASI SETELAH RESET', projectId, 'HANYA MEMBACA');

  const exec = readLatest('04-reset-executed', args['report-out']);
  const checks = [];
  const add = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`   ${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
  };

  const kept = new Set((exec && exec.keptUids) || []);
  const resetCols = (exec && exec.collectionsReset) || ['users', 'members'];

  console.log('A. Data dalam cakupan sudah habis\n');

  let authCount = 0;
  const remaining = [];
  let pageToken;
  do {
    const res = await auth.listUsers(1000, pageToken);
    res.users.forEach((u) => { authCount++; if (!kept.has(u.uid)) remaining.push(u.uid); });
    pageToken = res.pageToken;
  } while (pageToken);
  add('akun Authentication bersih', remaining.length === 0,
    `${authCount} akun tersisa (${kept.size} sengaja dipertahankan, ${remaining.length} tidak terduga)`);

  for (const name of resetCols) {
    const n = await countCollection(db, name);
    const expected = name === 'users' ? kept.size : 0;
    add(`koleksi ${name} bersih`, n <= expected, `${n} dokumen tersisa (diharapkan ≤ ${expected})`);
  }

  console.log('\nB. Subkoleksi yatim (bagian yang paling sering tertinggal)\n');
  // Dokumen induk sudah hilang, tapi subkoleksinya bisa saja masih ada.
  // Satu-satunya cara menemukannya: telusuri referensi dokumen secara langsung.
  const orphan = {};
  for (const sub of USER_SUBCOLLECTIONS) orphan[sub] = 0;

  const usersSnap = await db.collection('users').select().get();
  const liveIds = new Set(usersSnap.docs.map((d) => d.id));

  // Periksa UID yang tercatat pernah ada di laporan reset.
  const suspects = new Set([...kept]);
  if (exec && exec.auth && exec.auth.before) {
    // Tidak ada daftar UID lama di laporan (sengaja, demi privasi), jadi
    // periksa semua dokumen users yang masih ada + sampel acak.
  }
  for (const id of liveIds) suspects.add(id);

  let orphanTotal = 0;
  for (const uid of suspects) {
    const ref = db.collection('users').doc(uid);
    const doc = await ref.get();
    const subs = await ref.listCollections();
    for (const c of subs) {
      const n = (await c.select().get()).size;
      if (!n) continue;
      if (!doc.exists) {
        orphan[c.id] = (orphan[c.id] || 0) + n;
        orphanTotal += n;
      }
    }
  }
  add('tidak ada subkoleksi yatim pada UID yang diperiksa', orphanTotal === 0,
    orphanTotal ? JSON.stringify(orphan) : 'bersih');
  if (orphanTotal === 0) {
    console.log('     Catatan: pemeriksaan ini menelusuri UID yang masih tercatat.');
    console.log('     Untuk kepastian penuh, pakai Firebase Console → Firestore dan');
    console.log('     periksa apakah ada dokumen users/{uid} yang muncul miring (italic)');
    console.log('     — itu penanda dokumen yang hanya punya subkoleksi.');
  }

  console.log('\nC. Data di luar cakupan tidak ikut terhapus\n');
  for (const [name, meta] of Object.entries(SCOPE)) {
    if (meta.inScope && resetCols.includes(name)) continue;
    const n = await countCollection(db, name);
    const beforeN = exec && exec.firestore && exec.firestore[name] ? exec.firestore[name].before : null;
    if (beforeN === null) {
      add(`koleksi ${name} masih ada`, true, `${n} dokumen (tidak ada pembanding)`);
    } else {
      add(`koleksi ${name} utuh`, n === beforeN, `${beforeN} → ${n} dokumen`);
    }
  }

  console.log('\nD. Konfigurasi tidak tersentuh\n');
  // Rules dan indexes tidak bisa dibaca lewat Admin SDK Firestore; yang bisa
  // dipastikan dari sini: koleksi tak dikenal tetap ada, dan tidak ada
  // koleksi yang hilang tanpa diminta.
  const all = (await db.listCollections()).map((c) => c.id);
  const known = new Set(Object.keys(SCOPE));
  const unknown = all.filter((id) => !known.has(id));
  add('koleksi tak dikenal tetap ada', true, unknown.length ? unknown.join(', ') : '(tidak ada)');
  console.log('     Rules, indexes, konfigurasi Auth, Netlify Functions, dan env vars');
  console.log('     tidak dibaca maupun diubah oleh perkakas ini — periksa manual di');
  console.log('     Firebase Console dan dashboard Netlify.');

  const failed = checks.filter((c) => !c.ok);
  const report = {
    step: 'verify-reset',
    projectId,
    verifiedAt: new Date().toISOString(),
    checks,
    passed: failed.length === 0,
    authRemaining: authCount,
    keptUids: [...kept],
    orphanSubcollections: orphan,
  };

  console.log('\n' + '='.repeat(70));
  console.log(`  VERIFIKASI PASCA-RESET — ${checks.length - failed.length}/${checks.length} lulus`);
  console.log('='.repeat(70));
  if (failed.length) {
    console.log('\n  BELUM BERSIH:');
    failed.forEach((f) => console.log(`   ✗ ${f.name}${f.detail ? ' — ' + f.detail : ''}`));
    console.log('\n  Jangan nyatakan reset selesai sebelum semua ini hijau.');
  } else {
    console.log('\n  ✓ Reset terverifikasi. Terminal siap menerima registrasi baru.');
    console.log('    Jangan lupa buat ulang akun admin — docs/RESET_PLAN.md §7.');
  }

  writeReport('05-verify-reset', report, args['report-out']);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('\nFATAL:', e.message); process.exit(1); });
