'use strict';
/**
 * Modul bersama untuk perkakas reset MSFX Terminal Pro2.
 *
 * ============================================================================
 * SIAPA YANG MENJALANKAN INI
 * ============================================================================
 * SEMUA skrip di folder ini dijalankan OLEH FOUNDER, dari mesin Founder,
 * memakai service account milik Founder. Tidak ada satu pun yang dijalankan
 * dari Netlify Function, dari server, atau oleh pihak lain.
 *
 * Alasannya: skrip ini memakai Firebase Admin SDK, yang MELEWATI Firestore
 * Security Rules sepenuhnya. Kekuasaan sebesar itu tidak boleh ada di server
 * yang menghadap internet.
 *
 * Setelah selesai: hapus file service account dan cabut kuncinya di
 * Google Cloud Console → IAM → Service Accounts → Keys.
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

/** Daftar koleksi Terminal beserta statusnya terhadap reset. */
const SCOPE = {
  // ---- MASUK CAKUPAN RESET (data pengguna) ----
  users: {
    inScope: true,
    description: 'Profil akun: name, email, createdAt, isAdmin, disabled, role',
    subcollections: ['private', 'journal', 'portfolio', 'alerts'],
    note: 'Subkoleksi TIDAK ikut terhapus saat dokumen induk dihapus — harus rekursif',
  },
  members: {
    inScope: true,
    description: 'Direktori member publik: name, joinedAt',
    subcollections: [],
    note: 'Terisi ulang otomatis saat member login kembali',
  },
  community_chat: {
    inScope: true,
    description: 'Riwayat chat komunitas (berisi uid & nama pengguna lama)',
    subcollections: [],
    note: 'Pesan lama menunjuk UID yang sudah tidak ada setelah reset',
    optional: true,
  },

  // ---- DI LUAR CAKUPAN (konten admin, bukan data pengguna) ----
  news_events: {
    inScope: false,
    description: 'Countdown event makro (CPI/NFP/FOMC) — dibuat admin',
    subcollections: [],
    note: 'Konten operasional, bukan data pengguna. Dipertahankan kecuali diminta',
  },
  content_research: {
    inScope: false,
    description: 'Artikel Research Desk — dibuat admin',
    subcollections: [],
    note: 'Konten editorial. Menghapusnya berarti kehilangan tulisan Anda sendiri',
  },
};

/** Subkoleksi di bawah users/{uid} — ditulis eksplisit agar tidak ada yang terlewat. */
const USER_SUBCOLLECTIONS = ['private', 'journal', 'portfolio', 'alerts'];

/**
 * Nama project yang MENCURIGAKAN sebagai project Community.
 * Bukan daftar hitam pasti — hanya pemicu konfirmasi tambahan, karena
 * menghapus project Community secara tidak sengaja tidak bisa dibatalkan.
 */
const COMMUNITY_HINTS = ['chat', 'community', 'komunitas', 'private'];

function die(msg) {
  console.error('\n✗ ' + msg + '\n');
  process.exit(1);
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) out[a.slice(2, eq)] = a.slice(eq + 1);
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) out[a.slice(2)] = argv[++i];
      else out[a.slice(2)] = true;
    } else out._.push(a);
  }
  return out;
}

/** Semua argumen --keep-uid, bisa diulang. */
function keepUids(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--keep-uid' && argv[i + 1]) out.push(argv[++i]);
    else if (argv[i].startsWith('--keep-uid=')) out.push(argv[i].slice(11));
  }
  return out;
}

async function confirmTyped(question, expected) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((r) => rl.question(question, r));
  rl.close();
  return String(answer).trim() === expected;
}

/**
 * Inisialisasi Admin SDK dan PASTIKAN project-nya benar.
 *
 * Tiga lapis pemeriksaan sebelum skrip apa pun boleh menyentuh data:
 *   1. --project wajib diisi (tidak ada default, tidak ada tebakan)
 *   2. project_id di service account harus SAMA dengan --project
 *   3. nama project yang menyerupai project Community memicu penolakan
 */
function initAdmin(args) {
  let admin;
  try {
    admin = require('firebase-admin');
  } catch (e) {
    die('firebase-admin belum terpasang. Jalankan:  npm install firebase-admin');
  }

  const keyPath = args.key || args.sa || './service-account.json';
  if (!fs.existsSync(keyPath)) {
    die(
      `File service account tidak ditemukan: ${keyPath}\n` +
      '  Ambil dari Firebase Console → Project settings → Service accounts →\n' +
      '  Generate new private key. JANGAN commit file ini ke repository.'
    );
  }

  let sa;
  try {
    sa = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  } catch (e) {
    die('Service account bukan JSON yang valid: ' + keyPath);
  }

  const wanted = args.project;
  if (!wanted || wanted === true) {
    die(
      'Argumen --project WAJIB diisi.\n' +
      '  Tidak ada nilai default dan tidak ada tebakan: salah project berarti\n' +
      '  menghapus data yang salah, dan itu tidak bisa dibatalkan.\n' +
      `  Project pada service account ini: ${sa.project_id || '(tidak terbaca)'}`
    );
  }

  if (sa.project_id !== wanted) {
    die(
      'Project tidak cocok.\n' +
      `  --project yang Anda tulis : ${wanted}\n` +
      `  project_id service account: ${sa.project_id}\n` +
      '  Gunakan service account milik project yang benar.'
    );
  }

  const lower = String(wanted).toLowerCase();
  const hint = COMMUNITY_HINTS.find((h) => lower.includes(h));
  if (hint && !args['force-nonstandard-name']) {
    die(
      `Nama project mengandung "${hint}" — ini menyerupai project\n` +
      '  MSFX Private Chat Community, yang TIDAK BOLEH disentuh.\n\n' +
      '  Kalau Anda yakin ini memang project Terminal dan namanya kebetulan\n' +
      '  mengandung kata itu, ulangi dengan --force-nonstandard-name.\n' +
      '  Periksa dua kali sebelum melakukannya.'
    );
  }

  admin.initializeApp({ credential: admin.credential.cert(sa), projectId: wanted });
  return { admin, db: admin.firestore(), auth: admin.auth(), projectId: wanted };
}

/** Tulis laporan JSON + cetak lokasinya. */
function writeReport(name, data, outDir) {
  const dir = outDir || './reset-reports';
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `${name}-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  // Tautan "latest" agar skrip berikutnya mudah menemukannya.
  const latest = path.join(dir, `${name}-latest.json`);
  fs.writeFileSync(latest, JSON.stringify(data, null, 2));
  console.log(`\n✓ Laporan: ${file}`);
  console.log(`  (salinan: ${latest})`);
  return file;
}

function readLatest(name, outDir) {
  const file = path.join(outDir || './reset-reports', `${name}-latest.json`);
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

/** Hitung dokumen dalam satu koleksi tanpa mengunduh isinya. */
async function countCollection(db, name) {
  try {
    const snap = await db.collection(name).count().get();
    return snap.data().count;
  } catch (e) {
    // count() butuh versi SDK baru; fallback ke select kosong.
    const snap = await db.collection(name).select().get();
    return snap.size;
  }
}

function banner(title, projectId, mode) {
  const line = '='.repeat(70);
  console.log('\n' + line);
  console.log('  ' + title);
  console.log(line);
  console.log('  Project : ' + projectId);
  if (mode) console.log('  Mode    : ' + mode);
  console.log('  Waktu   : ' + new Date().toISOString());
  console.log(line + '\n');
}

module.exports = {
  SCOPE, USER_SUBCOLLECTIONS, COMMUNITY_HINTS,
  die, parseArgs, keepUids, confirmTyped, initAdmin,
  writeReport, readLatest, countCollection, banner,
};
