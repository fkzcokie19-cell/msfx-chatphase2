'use strict';
/**
 * ANALISIS STATIS FIRESTORE RULES
 *
 * ⚠ INI BUKAN PENGGANTI UJI EMULATOR.
 * Emulator menjawab "apakah user A benar-benar bisa membaca dokumen B".
 * File ini menjawab pertanyaan yang berbeda: "apakah ada pola berbahaya
 * yang terbaca langsung dari teks aturannya". Keduanya menangkap kelas
 * kesalahan yang berbeda, dan lint ini TIDAK membuktikan Rules benar.
 *
 * Alasan lint ini ada: uji emulator di repo ini belum pernah bisa
 * dijalankan (npm install diblokir egress proxy lingkungan build — HTTP 403
 * dari registry.npmjs.org). Daripada tidak ada verifikasi sama sekali, lint
 * ini memeriksa sifat struktural yang memang bisa diperiksa tanpa emulator.
 *
 * Jalankan: node tests/rules/lint.js
 */

const fs = require('fs');
const path = require('path');

/* PHASE 2: berkas Rules yang diperiksa bisa ditentukan lewat argumen,
   supaya usulan Rules Phase 2 bisa dilint tanpa menimpa baseline:
     node terminal-src/tests/rules/lint.js firestore-rules-terminal-P2-USULAN.txt
   Tanpa argumen, tetap memeriksa baseline terminal-src/firestore.rules. */
const RULES_PATH = process.argv[2]
  ? path.resolve(process.cwd(), process.argv[2])
  : path.join(__dirname, '..', '..', 'firestore.rules');
const raw = fs.readFileSync(RULES_PATH, 'utf8');

// Buang komentar, pertahankan jumlah baris agar nomor baris tetap akurat.
const src = raw
  .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
  .replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length));

const lines = src.split('\n');
const rawLines = raw.split('\n');

let pass = 0, fail = 0, warn = 0;
const problems = [];

function check(name, fn) {
  try {
    const r = fn();
    if (r === true || r === undefined) { pass++; console.log('  ✓ ' + name); }
    else if (r && r.warn) { warn++; console.log('  ⚠ ' + name + ' — ' + r.warn); problems.push({ level: 'WARN', name, detail: r.warn }); }
    else { fail++; console.log('  ✗ ' + name + ' — ' + r); problems.push({ level: 'FAIL', name, detail: String(r) }); }
  } catch (e) {
    fail++; console.log('  ✗ ' + name + ' — ' + e.message);
    problems.push({ level: 'FAIL', name, detail: e.message });
  }
}

function lineOf(index) {
  return src.slice(0, index).split('\n').length;
}

/** Semua pernyataan allow beserta nomor barisnya. */
function allowStatements() {
  const out = [];
  const re = /allow\s+([a-z,\s]+?)\s*:\s*if\s+([^;]+);/g;
  let m;
  while ((m = re.exec(src))) {
    out.push({
      ops: m[1].split(',').map((x) => x.trim()).filter(Boolean),
      condition: m[2].replace(/\s+/g, ' ').trim(),
      line: lineOf(m.index),
    });
  }
  return out;
}

/** Blok match beserta path-nya.
 *  Path Firestore terdiri dari segmen `/nama`, `/{var}`, atau `/{var=**}` —
 *  jadi regex TIDAK boleh berhenti di kurung kurawal pertama (kesalahan yang
 *  membuat `match /users/{uid} {` terbaca sebagai path `/users/`). */
const MATCH_PATH_RE = /match\s+((?:\/(?:\{[^}]*\}|[^/\s{]+))+)\s*\{/g;
function matchBlocks() {
  const out = [];
  MATCH_PATH_RE.lastIndex = 0;
  let m;
  while ((m = MATCH_PATH_RE.exec(src))) out.push({ path: m[1], line: lineOf(m.index), index: m.index });
  return out;
}

const ALLOWS = allowStatements();
const MATCHES = matchBlocks();

console.log(`LINT FIRESTORE RULES — ${path.basename(RULES_PATH)}`);
console.log(`  ${rawLines.length} baris, ${MATCHES.length} blok match, ${ALLOWS.length} pernyataan allow\n`);

console.log('A. STRUKTUR DASAR');

check("rules_version = '2'", () => {
  if (!/rules_version\s*=\s*['"]2['"]/.test(src)) return "tidak menyatakan rules_version '2'";
  return true;
});

check('kurung kurawal seimbang', () => {
  let depth = 0;
  for (const ch of src) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (depth < 0) return 'ada "}" berlebih';
  }
  return depth === 0 ? true : `${depth} blok tidak ditutup`;
});

check('ada catch-all default deny di akhir', () => {
  const hasCatchAll = /match\s+\/\{document=\*\*\}\s*\{[^}]*allow\s+read\s*,\s*write\s*:\s*if\s+false\s*;/.test(src);
  if (!hasCatchAll) return 'tidak ada `match /{document=**} { allow read, write: if false; }`';
  return true;
});

check('setiap blok match punya allow atau match bersarang', () => {
  const empty = [];
  for (const mb of MATCHES) {
    const body = bodyAt(mb.index);
    if (body === null) { empty.push(`${mb.path} (baris ${mb.line}) — tidak bisa diurai`); continue; }
    if (!/allow\s/.test(body) && !/match\s/.test(body)) empty.push(`${mb.path} (baris ${mb.line})`);
  }
  return empty.length ? 'blok tanpa aturan: ' + empty.join(', ') : true;
});

console.log('\nB. POLA BERBAHAYA');

check('tidak ada `allow ...: if true`', () => {
  const bad = ALLOWS.filter((a) => /^true$/.test(a.condition));
  return bad.length ? bad.map((b) => `baris ${b.line}`).join(', ') : true;
});

check('tidak ada allow-all berbasis "sekadar login"', () => {
  // Pola klasik yang membuka seluruh database:
  //   allow read, write: if request.auth != null;
  const bad = ALLOWS.filter((a) =>
    /^(request\.auth\s*!=\s*null|signedIn\(\))$/.test(a.condition) &&
    a.ops.some((op) => ['write', 'read'].includes(op)) &&
    a.ops.length >= 2);
  return bad.length
    ? 'ada allow read+write hanya dengan syarat login di baris ' + bad.map((b) => b.line).join(', ')
    : true;
});

check('tidak ada operasi tulis yang hanya butuh login tanpa syarat lain', () => {
  const writeOps = ['write', 'create', 'update', 'delete'];
  const bad = ALLOWS.filter((a) =>
    a.ops.some((op) => writeOps.includes(op)) &&
    /^(signedIn\(\)|request\.auth\s*!=\s*null)$/.test(a.condition));
  return bad.length
    ? 'tulis tanpa syarat kepemilikan/role di baris ' + bad.map((b) => b.line).join(', ')
    : true;
});

check('tidak ada `if false` pada operasi baca milik sendiri (salah ketik umum)', () => {
  // Deteksi kalau users/{uid} get tiba-tiba jadi `if false` — akan mematikan login.
  const m = /match\s+\/users\/\{uid\}[\s\S]*?allow\s+get\s*:\s*if\s+([^;]+);/.exec(src);
  if (!m) return { warn: 'tidak menemukan allow get pada /users/{uid} untuk diperiksa' };
  if (/^false$/.test(m[1].trim())) return 'users/{uid} allow get: if false — login akan gagal';
  return true;
});

console.log('\nC. PERLINDUNGAN DATA SENSITIF');

function bodyAt(index) {
  // Lewati '{' pembuka blok match — yaitu '{' PERTAMA setelah path selesai.
  // Path sendiri bisa mengandung '{', jadi mulai dari akhir path.
  MATCH_PATH_RE.lastIndex = index;
  const m = MATCH_PATH_RE.exec(src);
  if (!m || m.index !== index) return null;
  let i = index + m[0].length - 1; // posisi '{' pembuka blok
  const start = i;
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(start + 1, i);
}

function blockFor(pathPattern) {
  const mb = MATCHES.find((x) => x.path === pathPattern);
  if (!mb) return null;
  return bodyAt(mb.index);
}

check('users/{uid}/private (token Telegram) hanya untuk pemilik', () => {
  const b = blockFor('/private/{docId}');
  if (!b) return 'blok /private/{docId} tidak ditemukan';
  const allows = [...b.matchAll(/allow\s+([a-z,\s]+?)\s*:\s*if\s+([^;]+);/g)];
  if (!allows.length) return 'tidak ada aturan di dalamnya';
  const bad = allows.filter((a) => !/isOwner\(uid\)/.test(a[2]));
  if (bad.length) return 'ada aturan tanpa isOwner(uid): ' + bad.map((a) => a[2].trim()).join(' | ');
  if (/isAdmin\(\)/.test(b)) return 'admin diberi akses ke subcollection private — seharusnya tidak';
  return true;
});

check('koleksi users tidak bisa di-list oleh non-admin', () => {
  const b = blockFor('/users/{uid}');
  if (!b) return 'blok /users/{uid} tidak ditemukan';
  const list = /allow\s+list\s*:\s*if\s+([^;]+);/.exec(b);
  if (!list) return 'tidak ada aturan list eksplisit — defaultnya tertutup, tapi sebaiknya dinyatakan';
  if (!/isAdmin\(\)/.test(list[1])) return 'list tidak dibatasi admin: ' + list[1].trim();
  return true;
});

const LOCKED_FIELDS = ['isAdmin', 'role', 'disabled', 'createdAt', 'email',
  'telegramBotToken', 'telegramChatId', 'telegramEnabled'];

check('field kritis terkunci pada update oleh pemilik', () => {
  const b = blockFor('/users/{uid}');
  if (!b) return 'blok /users/{uid} tidak ditemukan';
  const touches = /!touches\(\[([\s\S]*?)\]\)/.exec(b);
  if (!touches) return 'tidak ada guard !touches([...]) pada update pemilik';
  const listed = touches[1];
  const missing = LOCKED_FIELDS.filter((f) => !new RegExp(`['"]${f}['"]`).test(listed));
  return missing.length ? 'field belum dikunci: ' + missing.join(', ') : true;
});

/* Ambil PERNYATAAN allow UTUH (dari kata `allow` sampai `;`) yang
   mengandung potongan teks tertentu. Mengambil dari potongan ke depan saja
   akan melewatkan guard yang ditulis SEBELUM potongan itu — persis kesalahan
   yang sempat membuat cek di bawah salah lapor. */
function allowStatementContaining(body, needle) {
  if (!body) return null;
  const re = /allow\s+[a-z,\s]+?\s*:\s*if[\s\S]*?;/g;
  let m;
  while ((m = re.exec(body))) {
    if (m[0].includes(needle)) return m[0];
  }
  return null;
}

check('role tidak bisa diangkat ke admin dari aplikasi', () => {
  const b = blockFor('/users/{uid}');
  if (!b) return 'blok /users/{uid} tidak ditemukan';
  const stmt = allowStatementContaining(b, "hasOnly(['role'");
  if (!stmt) return { warn: 'tidak ada aturan admin-set-role — berarti role hanya bisa diubah lewat Console (lebih ketat, tidak apa-apa)' };
  const m = /request\.resource\.data\.role in \[([^\]]*)\]/.exec(stmt);
  if (!m) return 'aturan admin-set-role tidak membatasi nilai role yang boleh';
  if (/admin/.test(m[1])) return 'aturan mengizinkan set role ke admin: ' + m[1];
  return true;
});

check('admin tidak bisa mengubah role dirinya sendiri', () => {
  const b = blockFor('/users/{uid}');
  const stmt = allowStatementContaining(b, "hasOnly(['role'");
  if (!stmt) return { warn: 'aturan admin-set-role tidak ada' };
  if (!/uid\s*!=\s*request\.auth\.uid/.test(stmt)) {
    return 'tidak ada guard uid != request.auth.uid';
  }
  return true;
});

check('pendaftaran tidak bisa langsung jadi admin/premium', () => {
  const b = blockFor('/users/{uid}');
  const create = /allow\s+create\s*:\s*if([\s\S]*?);/.exec(b || '');
  if (!create) return 'tidak ada aturan create';
  const c = create[1];
  if (!/isAdmin\s*==\s*false/.test(c)) return 'create tidak memaksa isAdmin == false';
  const flat = c.replace(/\s+/g, ' ');
  /* Dua bentuk yang sama-sama memenuhi syarat ini:
       (a) role dipaksa bernilai 'member'  — bentuk v2.5.0
       (b) field role DILARANG ADA sama sekali — bentuk Phase 2, LEBIH KETAT:
           role bukan lagi milik project Terminal (sumbernya custom claim dari
           Community), jadi dokumen akun tidak boleh menyimpan salinannya.
     Sebelum perubahan ini, lint menolak bentuk (b) padahal (b) menutup lebih
     banyak daripada (a). */
  const forcesMember =
    /role['"\s,)]*,?\s*['"]member['"]\)\s*==\s*['"]member['"]|role['"]?\s*,\s*['"]member['"]\s*\)\s*==\s*['"]member['"]/.test(flat)
    || /get\(['"]role['"],\s*['"]member['"]\)\s*==\s*['"]member['"]/.test(flat);
  const forbidsRoleField = /!\s*\(\s*['"]role['"]\s+in\s+request\.resource\.data\s*\)/.test(flat);
  if (!forcesMember && !forbidsRoleField) {
    return 'create tidak memaksa role == member, dan tidak melarang field role';
  }
  return true;
});

check('chat komunitas mencegah penyamaran uid', () => {
  const b = blockFor('/community_chat/{msgId}');
  if (!b) return 'blok community_chat tidak ditemukan';
  if (!/request\.resource\.data\.uid\s*==\s*request\.auth\.uid/.test(b)) {
    return 'tidak ada guard uid == request.auth.uid';
  }
  return true;
});

check('news_events hanya bisa ditulis admin', () => {
  const b = blockFor('/news_events/{eventId}');
  if (!b) return 'blok news_events tidak ditemukan';
  const writes = [...b.matchAll(/allow\s+([a-z,\s]*?(?:create|update|delete)[a-z,\s]*?)\s*:\s*if\s+([^;]+);/g)];
  if (!writes.length) return 'tidak ada aturan tulis';
  const bad = writes.filter((w) => !/isAdmin\(\)/.test(w[2]));
  return bad.length ? 'ada tulis tanpa isAdmin(): ' + bad.map((w) => w[2].trim()).join(' | ') : true;
});

check('content_research: draft tidak bocor ke member', () => {
  const b = blockFor('/content_research/{docId}');
  if (!b) return 'blok content_research tidak ditemukan';
  const memberGet = /allow\s+get\s*:\s*if\s+signedIn\(\)([^;]*);/.exec(b);
  if (!memberGet) return { warn: 'tidak menemukan aturan get untuk member' };
  if (!/published/.test(memberGet[1])) return 'get oleh member tidak memfilter published';
  return true;
});

console.log('\nD. KONSISTENSI DENGAN APLIKASI');

/* PHASE 2: index.html Terminal kini di <root>/terminal/index.html. */
const indexHtml = fs.readFileSync(
  path.join(__dirname, '..', '..', '..', 'terminal', 'index.html'), 'utf8');

check('setiap koleksi yang dipakai aplikasi punya aturan', () => {
  const used = new Set();
  const re = /\.collection\(\s*['"`]([^'"`]+)['"`]/g;
  let m;
  while ((m = re.exec(indexHtml))) used.add(m[1]);
  const missing = [...used].filter((c) => !src.includes('match /' + c + '/'));
  return missing.length ? 'koleksi tanpa aturan: ' + missing.join(', ') : true;
});

check('tidak ada aturan untuk koleksi yang tidak dipakai (aturan yatim)', () => {
  const declared = [...src.matchAll(/match\s+\/([a-z_]+)\/\{/g)].map((m) => m[1])
    .filter((c) => c !== 'databases'); // path root Firestore, bukan koleksi aplikasi
  const orphans = declared.filter((c) => !new RegExp(`collection\\(\\s*['"\`]${c}['"\`]`).test(indexHtml));
  return orphans.length ? { warn: 'aturan ada tapi koleksi tidak dipakai aplikasi: ' + orphans.join(', ') } : true;
});

console.log('\n' + '='.repeat(68));
console.log(`LINT RULES — ${pass} lulus, ${fail} gagal, ${warn} peringatan`);
console.log('='.repeat(68));
console.log('\nCATATAN: lint ini TIDAK membuktikan Rules benar. Verifikasi perilaku');
console.log('sesungguhnya memerlukan emulator: `npm install && npm run test:rules`');
console.log('(60+ kasus di tests/rules/run.js). Lihat docs/RULES_CHECKLIST.md.');

if (fail) {
  console.log('\nHARUS DIPERBAIKI:');
  problems.filter((p) => p.level === 'FAIL').forEach((p) => console.log(` - ${p.name}: ${p.detail}`));
  process.exit(1);
}
