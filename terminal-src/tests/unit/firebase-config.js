#!/usr/bin/env node
'use strict';
/**
 * UJI KONFIGURASI FIREBASE — project resmi Terminal
 * ============================================================================
 * Kenapa berkas ini ada sendiri:
 *
 * Mengganti config Firebase adalah perubahan yang gagalnya TIDAK SOPAN. Satu
 * karakter salah pada apiKey atau appId tidak menghasilkan error yang jelas —
 * yang terjadi adalah login berhenti total dengan `auth/invalid-api-key`,
 * atau lebih buruk: aplikasi menulis ke project yang salah tanpa ada yang
 * menyadarinya sampai berhari-hari kemudian.
 *
 * Pemeriksaan di sini TIDAK membuktikan registrasi berhasil. Registrasi
 * sungguhan membutuhkan jaringan ke identitytoolkit.googleapis.com, yang
 * diblokir di lingkungan kerja ini (semua host Firebase membalas 000).
 * Yang dibuktikan di sini hanyalah: nilai yang terpasang persis sama dengan
 * yang diberikan Founder, konsisten satu sama lain, dan tidak ada sisa
 * project lama di berkas aktif.
 *
 * Jalankan: node tests/unit/firebase-config.js
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

/* PHASE 2: struktur repo berubah — index.html Terminal kini di
   <root>/terminal/index.html dan function-nya di <root>/netlify/functions.
   ROOT menunjuk akar site gabungan (tiga tingkat di atas berkas ini). */
const ROOT = path.join(__dirname, '..', '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'terminal', 'index.html'), 'utf8');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; failures.push({ name, msg: e.message }); console.log('  ✗ ' + name); }
}
function section(t) { console.log('\n' + t); }

/* Nilai rujukan — disalin dari pesan Founder, bukan dari kode yang diuji.
   Kalau keduanya diambil dari sumber yang sama, tesnya tidak membuktikan
   apa pun. */
const EXPECTED = {
  apiKey: 'AIzaSyBQesR3PV-L0KoA1tb9m73-8nHczK19gZw',
  authDomain: 'msfx-terminal-pro2.firebaseapp.com',
  projectId: 'msfx-terminal-pro2',
  storageBucket: 'msfx-terminal-pro2.firebasestorage.app',
  messagingSenderId: '313548552731',
  appId: '1:313548552731:web:d7f7fb5f74820d056616be',
};
const OLD_PROJECT = 'msfx-terminal-corp';

/** Ambil objek MSFX_FIREBASE_CONFIG dari index.html tanpa menjalankan HTML. */
function readConfig() {
  const m = HTML.match(/const\s+MSFX_FIREBASE_CONFIG\s*=\s*\{([\s\S]*?)\};/);
  if (!m) throw new Error('blok MSFX_FIREBASE_CONFIG tidak ditemukan di index.html');
  const out = {};
  const re = /(\w+)\s*:\s*"([^"]*)"/g;
  let k;
  while ((k = re.exec(m[1]))) out[k[1]] = k[2];
  return out;
}

console.log('UJI KONFIGURASI FIREBASE — msfx-terminal-pro2');

const cfg = readConfig();

section('A. Nilai persis seperti yang diberikan Founder');

for (const [key, want] of Object.entries(EXPECTED)) {
  test(`${key} tepat`, () => {
    assert.ok(cfg[key] !== undefined, `${key} tidak ada di config`);
    assert.strictEqual(cfg[key], want,
      `terpasang "${cfg[key]}" — seharusnya "${want}"`);
  });
}

test('tidak ada field tambahan yang tidak diberikan Founder', () => {
  const extra = Object.keys(cfg).filter((k) => !(k in EXPECTED));
  assert.deepStrictEqual(extra, [],
    'field tak terduga: ' + extra.join(', ') + ' — nilai yang tidak diberikan tidak boleh dikarang');
});

test('measurementId TIDAK diisi (tidak ada di config Founder)', () => {
  assert.strictEqual(cfg.measurementId, undefined,
    'measurementId terisi "' + cfg.measurementId + '" padahal Founder tidak memberikannya');
  // Nilai lama tidak boleh dipakai ulang hanya agar field terlihat lengkap.
  assert.ok(!HTML.includes('G-VPPXR9JQEF'),
    'measurementId project LAMA masih ada di index.html');
});

section('B. Konsistensi internal antar-field');
// Firebase menurunkan beberapa nilai dari projectId. Kalau tidak cocok,
// hampir pasti ada salah salin.

test('authDomain diturunkan dari projectId', () => {
  assert.strictEqual(cfg.authDomain, cfg.projectId + '.firebaseapp.com');
});

test('storageBucket diturunkan dari projectId', () => {
  assert.ok(cfg.storageBucket.startsWith(cfg.projectId + '.'),
    `storageBucket "${cfg.storageBucket}" tidak berawalan projectId`);
});

test('appId memuat messagingSenderId', () => {
  // Bentuk appId: 1:<senderId>:web:<hash>
  assert.ok(cfg.appId.startsWith('1:' + cfg.messagingSenderId + ':web:'),
    `appId "${cfg.appId}" tidak cocok dengan messagingSenderId "${cfg.messagingSenderId}"`);
});

test('apiKey berbentuk kunci Firebase Web yang wajar', () => {
  assert.ok(/^AIza[0-9A-Za-z_-]{35}$/.test(cfg.apiKey),
    `apiKey "${cfg.apiKey}" tidak berbentuk AIza + 35 karakter`);
});

test('messagingSenderId hanya angka', () => {
  assert.ok(/^\d+$/.test(cfg.messagingSenderId));
});

section('C. Tidak ada sisa project lama di berkas AKTIF');
// backup/index.BASELINE-original.html SENGAJA dikecualikan: itu berkas asli
// Founder yang dipakai untuk rollback, dan harus tetap byte-per-byte.

/* PHASE 2: struktur repo berubah. index.html Terminal disajikan dari
   <root>/terminal/, sedangkan sumber Terminal lainnya (Rules, package.json,
   docs, tests, backup) ada di <root>/terminal-src/. Jalur di bawah mengikuti
   itu; daftar berkas yang diperiksa TIDAK dikurangi. */
const SRC = path.join(ROOT, 'terminal-src');
const ACTIVE_FILES = [
  ['index.html', path.join(ROOT, 'terminal', 'index.html')],
  ['package.json', path.join(SRC, 'package.json')],
  ['firestore.rules', path.join(SRC, 'firestore.rules')],
  ['tests/rules/run.js', path.join(SRC, 'tests', 'rules', 'run.js')],
  ['README.md', path.join(SRC, 'README.md')],
  ['docs/DEPLOYMENT.md', path.join(SRC, 'docs', 'DEPLOYMENT.md')],
  ['docs/KEY_ROTATION.md', path.join(SRC, 'docs', 'KEY_ROTATION.md')],
  // P2: berkas baru yang juga tidak boleh menunjuk project lama.
  ['firestore-rules-terminal-P2-USULAN.txt', path.join(ROOT, 'firestore-rules-terminal-P2-USULAN.txt')],
  ['netlify/functions/_lib/bridge-mint.js', path.join(ROOT, 'netlify', 'functions', '_lib', 'bridge-mint.js')],
  ['netlify/functions/terminal-session.js', path.join(ROOT, 'netlify', 'functions', 'terminal-session.js')],
];

for (const [f, full] of ACTIVE_FILES) {
  test(`${f} tidak menunjuk project lama`, () => {
    const src = fs.readFileSync(full, 'utf8');
    // Penyebutan di dalam komentar/dokumentasi yang menjelaskan sejarah
    // migrasi itu wajar. Yang dilarang: nilai KONFIGURASI yang masih lama.
    const configUse = new RegExp(
      `(projectId|authDomain|storageBucket|PROJECT_ID|--project)\\s*[:=]?\\s*['"]?[^'"\\n]*${OLD_PROJECT}`
    );
    assert.ok(!configUse.test(src),
      `masih ada konfigurasi aktif yang menunjuk ${OLD_PROJECT}`);
  });
}

test('nilai config project lama sudah tidak ada di index.html', () => {
  for (const stale of ['AIzaSyBTjnNgL', '107737549385', '9a4971f53e7848395b8d98']) {
    assert.ok(!HTML.includes(stale), `nilai lama "${stale}" masih ada`);
  }
});

test('backup baseline SENGAJA tidak diubah (masih project lama)', () => {
  const bak = fs.readFileSync(path.join(SRC, 'backup', 'index.BASELINE-original.html'), 'utf8');
  assert.ok(bak.includes(OLD_PROJECT),
    'backup baseline ikut diubah — itu merusak jalur rollback');
});

section('D. Keamanan — tidak ada kredensial server di HTML');

test('tidak ada service account / private key di index.html', () => {
  const BANNED = [
    'BEGIN PRIVATE KEY', 'BEGIN RSA PRIVATE KEY',
    'private_key', 'client_email', 'service_account',
  ];
  for (const b of BANNED) {
    assert.ok(!HTML.includes(b), `index.html memuat "${b}" — kredensial server tidak boleh ada di HTML`);
  }
});

test('flag legacy project dimatikan', () => {
  assert.ok(/MSFX_FIREBASE_IS_LEGACY_PROJECT\s*=\s*false/.test(HTML),
    'flag masih true — panel diagnostik akan menampilkan peringatan migrasi yang sudah tidak benar');
});

section('E. Penjaga inisialisasi masih utuh');

test('field wajib masih diperiksa sebelum initializeApp', () => {
  assert.ok(/\['apiKey','authDomain','projectId','appId'\]/.test(HTML.replace(/\s+/g, '')),
    'pemeriksaan field wajib hilang');
});

test('analytics dibungkus try/catch (measurementId tidak ada)', () => {
  assert.ok(/try\s*\{\s*firebase\.analytics\(\);\s*\}\s*catch/.test(HTML),
    'firebase.analytics() tidak dibungkus try/catch — tanpa measurementId ini bisa melempar');
});

// ---------------------------------------------------------------- hasil
console.log('\n' + '='.repeat(68));
console.log(`UJI KONFIGURASI FIREBASE — ${passed} lulus, ${failed} gagal`);
console.log('='.repeat(68));
if (failed) {
  console.log('\nGAGAL:');
  failures.forEach((f) => console.log(`  ✗ ${f.name}\n      ${f.msg}`));
}
console.log('\nCATATAN: berkas ini TIDAK menguji registrasi maupun login sungguhan.');
console.log('Itu membutuhkan jaringan ke Firebase yang diblokir di lingkungan ini.');
console.log('Prosedur uji manual: docs/FIREBASE_MIGRATION.md bagian "Pengujian registrasi".');

process.exit(failed ? 1 : 0);
