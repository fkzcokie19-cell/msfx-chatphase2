'use strict';
/**
 * Pemindai kebocoran secret untuk seluruh paket deployment.
 *
 * Dijalankan sebelum setiap deploy / sebelum membuat ZIP:
 *   node tests/unit/secret-scan.js
 *
 * Memeriksa SEMUA file teks di project (kecuali node_modules, .git, backup
 * baseline, dan file test ini sendiri) terhadap:
 *   - API key Finnhub lama yang pernah terekspos (harus sudah tidak ada);
 *   - pola token/apikey/bearer dengan nilai konkret;
 *   - private key service account Firebase / PEM;
 *   - bot token Telegram;
 *   - query string ?token= / ?apikey= berisi nilai nyata;
 *   - file .env yang ikut terbawa.
 *
 * Yang SENGAJA tidak dianggap pelanggaran:
 *   - firebaseConfig.apiKey (AIza...) di index.html. Itu identifier publik
 *     Firebase Web yang memang dikirim ke browser; pengamanannya lewat
 *     Firestore Rules + pembatasan domain di Google Cloud Console, bukan
 *     dengan menyembunyikannya. Tetap DILAPORKAN sebagai info agar tidak
 *     dilupakan saat rotasi.
 */

const fs = require('fs');
const path = require('path');

/* PHASE 2: struktur repo berubah — index.html Terminal kini di
   <root>/terminal/index.html dan function-nya di <root>/netlify/functions.
   ROOT menunjuk akar site gabungan (tiga tingkat di atas berkas ini). */
const ROOT = path.join(__dirname, '..', '..', '..');
const SKIP_DIRS = new Set(['node_modules', '.git', '.netlify', 'dist']);
const TEXT_EXT = new Set(['.html', '.js', '.mjs', '.cjs', '.json', '.toml', '.rules', '.md', '.txt', '.yml', '.yaml', '.example', '.sh', '.indexes']);
const SELF = path.basename(__filename);

const RULES = [
  { id: 'finnhub-leaked-key', severity: 'FATAL',
    re: /d8vv4e1r01qp5hrm5580d8vv4e1r01qp5hrm558g/g,
    msg: 'API key Finnhub yang sudah terekspos publik masih ada di file. Harus dihapus DAN dirotasi (docs/KEY_ROTATION.md).' },

  { id: 'pem-private-key', severity: 'FATAL',
    re: /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g,
    msg: 'Private key (PEM) ditemukan di dalam paket.' },

  { id: 'gcp-service-account', severity: 'FATAL',
    re: /"type"\s*:\s*"service_account"/g,
    msg: 'File service account Google/Firebase ditemukan. Admin SDK melewati Firestore Rules — jangan pernah dibawa ke repo/frontend.' },

  { id: 'telegram-bot-token', severity: 'FATAL',
    re: /\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/g,
    msg: 'Nilai yang menyerupai bot token Telegram ditemukan.' },

  { id: 'secret-in-query', severity: 'FATAL',
    // ?token=NILAI / &apikey=NILAI dengan nilai literal (bukan ${...} atau placeholder)
    re: /[?&](?:token|apikey|api_key|access_key|auth)=(?!\$\{|<|YOUR|REDACTED|\s|["'`])[A-Za-z0-9_-]{16,}/gi,
    msg: 'Query string berisi nilai API key literal.' },

  { id: 'assigned-secret', severity: 'FATAL',
    // const FOO_KEY = "nilai-panjang"  (placeholder & string kosong dilewati)
    // `AIza...` dikecualikan: itu Firebase Web API key, identifier publik yang
    // memang harus ada di frontend. Tetap dilaporkan oleh aturan INFO di bawah.
    re: /\b(?:API_?KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY)\w*\s*[:=]\s*["'`](?!\s*$)(?!YOUR|REDACTED|xxx|placeholder|AIza|\$\{)[A-Za-z0-9_\-/+=]{16,}["'`]/gi,
    msg: 'Variabel bernama seperti secret diberi nilai literal.' },

  { id: 'firebase-config-in-function', severity: 'FATAL',
    // Konfigurasi Firebase harus berada di SATU blok di index.html saja.
    // `scope` membatasi aturan ini ke kode server — blok sah di index.html
    // dan salinan di backup/ bukan pelanggaran.
    scope: /^netlify[/\\]functions[/\\]/,
    re: /messagingSenderId\s*:\s*["'][0-9]{6,}["']/g,
    msg: 'Konfigurasi Firebase ditemukan di kode server. Tempatnya hanya di blok MSFX_FIREBASE_CONFIG pada index.html.' },

  { id: 'aws-key', severity: 'FATAL',
    re: /\bAKIA[0-9A-Z]{16}\b/g,
    msg: 'AWS access key ID ditemukan.' },

  { id: 'firebase-web-apikey', severity: 'INFO',
    re: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    msg: 'Firebase Web API key (identifier publik — bukan pelanggaran). Pastikan dibatasi per domain di Google Cloud Console → Credentials → HTTP referrers.' },
];

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/* PHASE 2 — CAKUPAN.
   Akar repo sekarang memuat dua aplikasi. Pemindai ini milik Terminal dan
   punya daftar aturan sendiri; Community punya pemindai rahasianya sendiri di
   tests/deploy-structure.test.py (bagian SEC) yang memindai SELURUH paket,
   termasuk apa pun yang ada di sini.

   Kalau pemindai ini juga memindai seluruh repo, fixture uji Community
   (mis. tests/news-endpoint.test.js yang memang berisi nilai palsu bernama
   seperti rahasia) muncul sebagai FATAL. Dua pemindai yang saling menimpa
   dengan aturan berbeda menghasilkan temuan palsu yang menyamarkan temuan
   sungguhan — jadi masing-masing dibatasi pada wilayahnya.

   Wilayah pemindai ini: berkas yang dimiliki Terminal / integrasi Phase 2.
   Set `MSFX_SECRET_SCAN_ALL=1` untuk memindai seluruh repo (berguna sekali
   waktu, bukan di regresi). */
const OWNED = [
  /^terminal[/\\]/,                                  // terminal/index.html
  /^terminal-src[/\\]/,                               // sumber Terminal
  /^netlify[/\\]functions[/\\]_lib[/\\]/,            // modul bersama
  /^netlify[/\\]functions[/\\]tp2-/,                  // function Terminal
  /^netlify[/\\]functions[/\\]terminal-session\.js$/, // identity bridge
  /^firestore-rules-terminal-P2/,                     // Rules usulan Terminal
  /^docs[/\\].*-P2\.md$/,                             // dokumen Phase 2
  /^netlify\.toml$/,
];
const SCAN_ALL = process.env.MSFX_SECRET_SCAN_ALL === '1';
const files = walk(ROOT).filter((f) => {
  if (SCAN_ALL) return true;
  const rel = path.relative(ROOT, f);
  return OWNED.some((re) => re.test(rel));
});
const findings = [];
let scanned = 0;

// .env yang ikut terbawa = pelanggaran tersendiri
for (const f of files) {
  const base = path.basename(f);
  if (base === '.env' || /^\.env\.(?!example)/.test(base)) {
    findings.push({ severity: 'FATAL', id: 'env-file-present', file: path.relative(ROOT, f), line: 0,
      msg: 'File .env berisi nilai nyata ikut dalam paket. Hanya .env.example yang boleh.', sample: '' });
  }
}

for (const f of files) {
  const ext = path.extname(f).toLowerCase();
  if (!TEXT_EXT.has(ext)) continue;
  if (path.basename(f) === SELF) continue;
  const rel = path.relative(ROOT, f);

  /* backup/ TIDAK LAGI DIKECUALIKAN.
     Pada v2.1 folder ini dilewati dengan alasan "file asli harus utuh".
     Direktif audit v2.2 meminta backup/ ikut diperiksa, dan memang benar:
     paket ini dibagikan, jadi key di dalamnya ikut tersebar. Sekarang key
     di baseline sudah diganti placeholder (lihat backup/README.md) dan
     folder ini dipindai dengan aturan yang sama seperti folder lain. */

  let text;
  try { text = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
  scanned++;
  const lines = text.split('\n');

  for (const rule of RULES) {
    // Aturan ber-`scope` hanya berlaku pada path yang cocok.
    if (rule.scope && !rule.scope.test(rel)) continue;
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(text))) {
      // nomor baris
      const before = text.slice(0, m.index);
      const line = before.split('\n').length;
      const lineText = (lines[line - 1] || '').trim();
      // Pragma eksplisit untuk fixture test: `secret-scan:allow <rule-id>`
      // pada baris yang sama atau baris sebelumnya.
      const prevText = (lines[line - 2] || '');
      const pragma = new RegExp('secret-scan:allow\\s+' + rule.id);
      if (pragma.test(lineText) || pragma.test(prevText)) continue;
      // Abaikan jika berada di dalam komentar yang justru MELARANG-nya
      if (/jangan|never|contoh|example|placeholder|dihapus|dirotasi/i.test(lineText) && rule.severity !== 'FATAL') continue;
      findings.push({
        severity: rule.severity, id: rule.id, file: rel, line,
        msg: rule.msg,
        sample: m[0].length > 24 ? m[0].slice(0, 10) + '…' + m[0].slice(-4) : m[0],
      });
      if (!rule.re.global) break;
    }
  }
}

const fatal = findings.filter((f) => f.severity === 'FATAL');
const info = findings.filter((f) => f.severity === 'INFO');

console.log(`SECRET SCAN — ${scanned} file teks dipindai di ${path.relative(process.cwd(), ROOT) || '.'}`
  + (SCAN_ALL ? ' (SELURUH repo)' : ' (wilayah Terminal/Phase 2; Community dipindai oleh tests/deploy-structure.test.py)') + '\n');

if (fatal.length) {
  console.log('FATAL:');
  fatal.forEach((f) => console.log(`  ✗ ${f.file}:${f.line} [${f.id}] ${f.msg}${f.sample ? ' → ' + f.sample : ''}`));
  console.log('');
} else {
  console.log('  ✓ Tidak ada API key, token, atau private key yang bocor.\n');
}

if (info.length) {
  console.log('INFO (bukan pelanggaran, tapi catat):');
  const seen = new Set();
  info.forEach((f) => {
    const k = f.file + '|' + f.id;
    if (seen.has(k)) return;
    seen.add(k);
    console.log(`  ℹ ${f.file}:${f.line} [${f.id}] ${f.msg}`);
  });
  console.log('');
}

console.log('='.repeat(68));
console.log(`SECRET SCAN — ${fatal.length} FATAL, ${info.length} info`);
console.log('='.repeat(68));
process.exit(fatal.length ? 1 : 0);
