#!/usr/bin/env node
'use strict';
/**
 * BIG SCAN — pemindai masalah struktural MSFX Terminal Pro2.
 *
 * Menjawab pertanyaan yang tidak bisa dijawab oleh test biasa:
 *   - fungsi mana yang dipanggil UI tapi tidak pernah didefinisikan?
 *   - elemen mana yang punya id tapi tidak pernah diisi kode? (panel yang
 *     "terlihat aktif" padahal mati)
 *   - fungsi mana yang didefinisikan dua kali? (definisi kedua menang diam-diam)
 *   - endpoint mana yang dipanggil frontend tapi function-nya tidak ada?
 *   - di mana Math.random dipakai pada jalur DATA? (angka palsu)
 *   - fetch mana yang errornya hilang tanpa jejak?
 *   - data seed/demo apa yang masih ada?
 *
 * CATATAN AKURASI — pelajaran dari versi pertama scanner ini, yang
 * menghasilkan 6 FATAL + 5 WARN palsu:
 *   1. `data-group-id="markets"` cocok dengan regex /\bid="/ karena `-`
 *      adalah batas kata. Harus (?<![-\w])id=".
 *   2. App ini memakai helper `$=id=>document.getElementById(id)`, jadi
 *      mencari "getElementById(" saja melewatkan hampir semua pemakaian.
 *   3. Math.random untuk posisi partikel animasi itu SAH. Yang terlarang
 *      adalah Math.random pada harga/skor/probabilitas. Konteks satu baris
 *      tidak cukup — perlu nama fungsi pembungkusnya.
 *   4. `const add = ...` di dua fungsi berbeda bukan duplikat; itu block
 *      scope. Tabrakan senyap hanya terjadi pada deklarasi `function`.
 *   5. Fungsi fetch tingkat rendah yang SENGAJA melempar error ke pemanggil
 *      bukan bug — asalkan pemanggilnya punya try/catch.
 * Setiap pelonggaran di bawah ini sudah diverifikasi manual di source.
 *
 * Jalankan: node tests/unit/bigscan.js [--json] [--verbose]
 * Keluar dengan kode 1 kalau ada temuan tingkat FATAL.
 */

const fs = require('fs');
const path = require('path');

/* PHASE 2: struktur repo berubah. index.html Terminal sekarang di
   <root>/terminal/index.html dan function-nya di <root>/netlify/functions
   dengan prefix tp2-. ROOT di bawah menunjuk akar site gabungan. */
const ROOT = path.join(__dirname, '..', '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'terminal', 'index.html'), 'utf8');
const FN_DIR = path.join(ROOT, 'netlify', 'functions');
const VERBOSE = process.argv.includes('--verbose');

// Buang komentar & base64 panjang TAPI pertahankan panjang teks, supaya
// nomor baris tetap akurat.
const blank = (c) => c.replace(/[^\n]/g, ' ');
const stripped = HTML
  .replace(/\/\*[\s\S]*?\*\//g, blank)
  .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (mm, p1) => p1 + blank(mm.slice(p1.length)))
  .replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/g, blank)
  .replace(/<!--[\s\S]*?-->/g, blank);

const lines = HTML.split('\n');
const lineOf = (idx) => HTML.slice(0, idx).split('\n').length;

// Isi <script> dan <style> saja. Dipakai untuk menguji "apakah id ini
// dirujuk kode/CSS" — menguji seluruh HTML tidak bisa, karena atribut
// id="x" miliknya sendiri akan cocok dengan pola string 'x'.
const scriptJs = (stripped.match(/<script\b[^>]*>([\s\S]*?)<\/script>/g) || [])
  .map((s) => s.replace(/^<script\b[^>]*>/, '').replace(/<\/script>$/, '')).join('\n');
const styleCss = (stripped.match(/<style\b[^>]*>([\s\S]*?)<\/style>/g) || [])
  .map((s) => s.replace(/^<style\b[^>]*>/, '').replace(/<\/style>$/, '')).join('\n');

const findings = [];
const add = (level, category, message, detail) =>
  findings.push({ level, category, message, detail: detail || null });

console.log('BIG SCAN — MSFX Terminal Pro2\n');
console.log(`  index.html: ${lines.length} baris`);

// === 1. Peta fungsi =========================================================
// Dipisah: deklarasi `function` (hoisted, bisa tabrakan senyap) vs
// `const/let` (block scope — tabrakan nyata jadi SyntaxError yang sudah
// ditangkap syntax-check.js, jadi tidak perlu dilaporkan di sini).
const fnDecls = new Map();   // name -> [lines]
const varFns = new Map();
const fnSpans = [];          // {name, start} untuk mencari fungsi pembungkus

let m;
const declRe = /(?:^|[^.\w$])function\s+([A-Za-z_$][\w$]*)\s*\(/g;
while ((m = declRe.exec(stripped))) {
  const name = m[1];
  if (!fnDecls.has(name)) fnDecls.set(name, []);
  fnDecls.get(name).push(lineOf(m.index));
  fnSpans.push({ name, start: m.index });
}
const varRe = /(?:^|[^.\w$])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\s*\(|\([^)]{0,200}\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g;
while ((m = varRe.exec(stripped))) {
  const name = m[1];
  if (!varFns.has(name)) varFns.set(name, []);
  varFns.get(name).push(lineOf(m.index));
  fnSpans.push({ name, start: m.index });
}
fnSpans.sort((a, b) => a.start - b.start);

const allFns = new Set([...fnDecls.keys(), ...varFns.keys()]);
console.log(`  fungsi terdefinisi: ${allFns.size} (${fnDecls.size} deklarasi, ${varFns.size} const/let)`);

/** Nama fungsi terdekat SEBELUM posisi idx — pendekatan untuk scope. */
function enclosingFn(idx) {
  let lo = 0, hi = fnSpans.length - 1, best = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (fnSpans[mid].start <= idx) { best = fnSpans[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return best ? best.name : '(top-level)';
}
/** Isi sumber fungsi bernama `name` (perkiraan: sampai definisi berikutnya). */
function fnBody(name) {
  const i = fnSpans.findIndex((s) => s.name === name);
  if (i < 0) return '';
  const start = fnSpans[i].start;
  const end = i + 1 < fnSpans.length ? fnSpans[i + 1].start : stripped.length;
  return stripped.slice(start, end);
}

// === 2. Definisi ganda yang benar-benar menimpa =============================
[...fnDecls.entries()].filter(([, ls]) => new Set(ls).size > 1).forEach(([name, ls]) =>
  add('FATAL', 'duplikat',
    `Deklarasi function "${name}" muncul ${ls.length}x (baris ${ls.join(', ')})`,
    'Deklarasi terakhir menimpa yang sebelumnya tanpa error — satu versi mati diam-diam.'));
const varDupes = [...varFns.entries()].filter(([, ls]) => new Set(ls).size > 1);
if (varDupes.length) {
  add('INFO', 'helper-senama',
    `${varDupes.length} nama helper const/let dipakai di beberapa blok berbeda`,
    varDupes.map(([n, ls]) => `${n}(${ls.length}x)`).join(', ') +
    ' — block scope, sah. Tabrakan nyata akan jadi SyntaxError di syntax-check.js.');
}

// === 3. Handler HTML yang tidak terdefinisi ================================
const HTML_GLOBALS = new Set([
  'alert', 'confirm', 'prompt', 'print', 'open', 'close', 'focus', 'blur',
  'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent',
  'setTimeout', 'setInterval', 'JSON', 'Math', 'Date', 'String', 'Number',
  'Boolean', 'Array', 'Object', 'event', 'this', 'return', 'if', 'for', 'while',
]);
const handlerRe = /\bon(?:click|change|submit|input|keyup|keydown|keypress|focus|blur|load|error)\s*=\s*"([^"]*)"/g;
const calledFromHtml = new Map();
while ((m = handlerRe.exec(HTML))) {
  const callRe = /([A-Za-z_$][\w$]*)\s*\(/g;
  let c;
  while ((c = callRe.exec(m[1]))) {
    if (HTML_GLOBALS.has(c[1])) continue;
    if (!calledFromHtml.has(c[1])) calledFromHtml.set(c[1], new Set());
    calledFromHtml.get(c[1]).add(lineOf(m.index));
  }
}
const missingHandlers = [...calledFromHtml.entries()].filter(([n]) => !allFns.has(n));
missingHandlers.forEach(([name, ls]) =>
  add('FATAL', 'handler-hilang',
    `Handler "${name}()" dipanggil dari atribut HTML (baris ${[...ls].join(', ')}) tapi TIDAK terdefinisi`,
    'Kontrol ini melempar ReferenceError saat diklik.'));
console.log(`  handler atribut HTML: ${calledFromHtml.size} (hilang: ${missingHandlers.length})`);

// === 4. Elemen ber-id yang tidak pernah disentuh ===========================
// Elemen statis (wadah layout, tag <style>, target CSS/anchor) tidak wajib
// dirujuk JS — yang dicari di sini adalah panel DATA yang mati.
const ids = new Map();
const idRe = /(?<![-\w])id="([A-Za-z_][\w-]*)"/g;
while ((m = idRe.exec(HTML))) if (!ids.has(m[1])) ids.set(m[1], lineOf(m.index));

const styleIds = new Set();
const styleRe = /<style[^>]*\bid="([^"]+)"/g;
while ((m = styleRe.exec(HTML))) styleIds.add(m[1]);

const unused = [];
for (const [id, line] of ids) {
  if (styleIds.has(id)) continue;                  // <style id> memang tidak dirujuk
  if (/^(page-|tab-|grp-)/.test(id)) continue;     // dirujuk via data-page / CSS
  const q = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Tes paling longgar yang masih bermakna: id muncul sebagai STRING di JS,
  // atau sebagai selector di CSS. Harus longgar karena app ini merujuk
  // elemen lewat tiga jalur tak langsung yang tidak bisa dicocokkan secara
  // statis: helper `$('x')`, event delegation `e.target.id==='x'`, dan
  // konfigurasi `{id:'x'}` yang diumpankan ke getElementById(z.id).
  const used =
    new RegExp(`['"\`]${q}['"\`]`).test(scriptJs) ||   // string di JS, jalur apa pun
    new RegExp(`#${q}\\b`).test(styleCss) ||           // selector CSS
    new RegExp(`href="#${q}"`).test(HTML);             // anchor
  if (!used) unused.push({ id, line });
}
if (unused.length) {
  add('WARN', 'elemen-yatim',
    `${unused.length} elemen ber-id tidak dirujuk JS maupun CSS`,
    unused.map((u) => `${u.id}:${u.line}`).join(', '));
}
console.log(`  elemen ber-id: ${ids.size} (tidak dirujuk: ${unused.length})`);

// === 5. Endpoint frontend vs function tersedia =============================
/* PHASE 2: netlify/functions sekarang berisi function MILIK DUA APLIKASI.
   Pemindai ini memakai konvensi Terminal (guard(), requireAuth), sedangkan
   function Community punya konvensinya sendiri (verifikasi ID token lewat
   identitytoolkit, lihat push.js) dan punya pemindai sendiri di
   tests/deploy-structure.test.py. Menilai function Community dengan
   konvensi Terminal menghasilkan 23 temuan palsu yang menyamarkan temuan
   sungguhan — jadi pemindai ini dibatasi pada yang memang dimilikinya. */
const TERMINAL_OWNED = (f) => f.startsWith('tp2-') || f === 'terminal-session';
const allFnFiles = fs.readdirSync(FN_DIR)
  .filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, ''));
const fnFiles = allFnFiles.filter(TERMINAL_OWNED);
const communityFns = allFnFiles.filter((f) => !TERMINAL_OWNED(f));

const called = new Set();
/* Pemanggilan endpoint di frontend Terminal berbentuk:
     `${MSFX_FN}quote`        (MSFX_FN = '/.netlify/functions/tp2-')
     MSFX_FN + 'fedwatch'
     /.netlify/functions/tp2-quote    (literal utuh)
   Ketiganya harus terbaca. Tanpa dua bentuk pertama, pemeriksaan
   "frontend memanggil endpoint yang tidak ada" kehilangan dayanya — dan itu
   justru kelas bug yang pernah mematikan modul Terminal secara diam-diam. */
const PFX = 'tp2-';
const epRe = /\/\.netlify\/functions\/([a-zA-Z0-9_-]+)|\$\{MSFX_FN\}([a-zA-Z0-9_-]+)|MSFX_FN\s*\+\s*['"]([a-zA-Z0-9_-]+)['"]/g;
while ((m = epRe.exec(stripped))) {
  if (m[1]) { called.add(m[1]); continue; }
  const name = m[2] || m[3];
  if (name) called.add(PFX + name);
}
called.delete(PFX);   // kemunculan prefix tanpa nama (mis. di komentar)
[...called].filter((c) => !fnFiles.includes(c)).forEach((f) =>
  add('FATAL', 'endpoint-hilang',
    `Frontend memanggil /.netlify/functions/${f} tapi file-nya tidak ada`,
    'Selalu 404 — modul yang memakainya mati.'));
const unusedFns = fnFiles.filter((f) => !called.has(f));
if (unusedFns.length) {
  add('INFO', 'function-tak-dipanggil',
    `Function tidak dipanggil dari URL literal: ${unusedFns.join(', ')}`,
    'Periksa manual — bisa dipanggil lewat variabel atau dipakai untuk diagnostik.');
}
console.log(`  endpoint dipanggil: ${called.size} · function: ${fnFiles.length}`);

// === 6. Math.random pada jalur data ========================================
// Visual (partikel, bintang, kilau) sah. Harga/skor/probabilitas TIDAK.
const VISUAL_FN = /particle|seed|draw|render|anim|spark|glow|star|dust|canvas|confetti|shimmer|twinkle|orbit|wave|ripple|pulse|jitter|shuffle/i;
const VISUAL_CTX = /\b(id|key|uuid|nonce|gradient|delay|jitter|offset)\b|slice\(2|toString\(36\)/i;
const rands = [];
const randRe = /Math\.random\s*\(\s*\)/g;
while ((m = randRe.exec(stripped))) {
  const line = lineOf(m.index);
  const fn = enclosingFn(m.index);
  const ctx = (lines[line - 1] || '').trim();
  rands.push({ line, fn, ctx: ctx.slice(0, 100), benign: VISUAL_FN.test(fn) || VISUAL_CTX.test(ctx) });
}
rands.filter((r) => !r.benign).forEach((r) =>
  add('FATAL', 'angka-acak',
    `Math.random() di ${r.fn}() baris ${r.line} — bukan konteks visual/id`,
    r.ctx + '  ← periksa: apakah ini menghasilkan harga/skor/probabilitas palsu?'));
console.log(`  Math.random: ${rands.length} (visual/id: ${rands.filter((r) => r.benign).length}, perlu diperiksa: ${rands.filter((r) => !r.benign).length})`);
if (VERBOSE) rands.forEach((r) => console.log(`      ${r.benign ? 'visual' : 'DATA?'} ${r.fn}() :${r.line}`));

// === 6b. Nilai karangan deterministik pada jalur data ======================
// Math.random mudah dikenali. Yang jauh lebih berbahaya adalah angka karangan
// yang TERLIHAT seperti perhitungan: hash dari nama simbol yang dipakai sebagai
// kalau itu pengukuran. Di repo ini `seededOffset(sym+'M15')` dipakai sebagai
// "bias timeframe" dan menggerbangi seluruh AI Auto Signal Feed — tiga bulan
// bisa lewat tanpa ada yang sadar, karena hasilnya stabil dan masuk akal.
const FABRICATION_FNS = /\b(seededOffset|pseudoRandom|fakeSeries|mockValue|synthSeries)\s*\(/g;
const DATA_SINK = /bias|score|signal|confidence|probab|price|harga|strength|pressure|trend|forecast|predict/i;
const fabricated = [];
while ((m = FABRICATION_FNS.exec(stripped))) {
  const line = lineOf(m.index);
  const fn = enclosingFn(m.index);
  const ctx = (lines[line - 1] || '').trim();
  fabricated.push({ line, fn, name: m[1], ctx: ctx.slice(0, 100), suspect: DATA_SINK.test(fn) || DATA_SINK.test(ctx) });
}
fabricated.filter((f) => f.suspect).forEach((f) =>
  add('FATAL', 'nilai-karangan',
    `${f.name}() dipakai di ${f.fn}() baris ${f.line} — jalur yang terlihat seperti data`,
    f.ctx + '  ← angka karangan deterministik yang menyamar jadi hasil perhitungan'));
if (fabricated.length) {
  console.log(`  nilai karangan deterministik: ${fabricated.length} (pada jalur data: ${fabricated.filter((f) => f.suspect).length})`);
}

// === 6c. Level harga dari offset tetap =====================================
// Kelas cacat yang paling sulit terlihat: tabel konstanta kecil yang dikalikan
// harga live untuk menghasilkan "level". Hasilnya ikut bergerak mengikuti
// pasar, jadi TAMPAK seperti deteksi yang responsif — padahal jaraknya dari
// harga selalu persis sama. Di repo ini pernah ada dua: SMC_ZONE_OFFSETS
// (zona OB/FVG) dan LIQUIDITY_LEVELS_OFFSETS (14 level dengan nama faktual
// seperti "Previous Day High"). Keduanya memberi makan alert dan engine.
const OFFSET_TABLE_RE = /(?:^|\s)const\s+([A-Z_][A-Z0-9_]*(?:OFFSET|OFFSETS|LEVELS)[A-Z0-9_]*)\s*=\s*[[{]/g;
const offsetTables = [];
while ((m = OFFSET_TABLE_RE.exec(stripped))) {
  const name = m[1];
  const line = lineOf(m.index);
  // Dipakai untuk menghitung harga? Cari `NAME` lalu `*(1 +` / `*(1 -` di dekatnya.
  const usedForPrice = new RegExp(
    `${name}[\\s\\S]{0,600}?\\*\\s*\\(\\s*1\\s*[+-]|\\*\\s*\\(\\s*1\\s*[+-][^)]{0,40}\\)[\\s\\S]{0,200}?${name}`
  ).test(stripped);
  offsetTables.push({ name, line, usedForPrice });
}
offsetTables.filter((t) => t.usedForPrice).forEach((t) =>
  add('FATAL', 'level-offset-tetap',
    `${t.name} (baris ${t.line}) dipakai mengalikan harga menjadi "level"`,
    'Jarak level ke harga selalu sama persis — konstanta yang menyamar sebagai deteksi. Pakai detektor nyata (lqDetectZones) atau nyatakan tidak tersedia.'));
if (offsetTables.length) {
  console.log(`  tabel offset: ${offsetTables.length} (dipakai jadi level harga: ${offsetTables.filter((t) => t.usedForPrice).length})`);
}

// === 7. Error fetch yang hilang tanpa jejak ================================
// Fungsi tingkat rendah yang SENGAJA melempar (ada `throw`) itu sah —
// errornya jadi tanggung jawab pemanggil. Yang dicari: fetch yang errornya
// tidak ditangkap DAN tidak dilempar ke siapa pun.
const fetchRe = /\b(?:await\s+)?(authedFetch|fetch)\s*\(/g;
let fetchCount = 0;
const swallowed = [], propagated = [];
while ((m = fetchRe.exec(stripped))) {
  fetchCount++;
  const line = lineOf(m.index);
  const fn = enclosingFn(m.index);
  const before = lines.slice(Math.max(0, line - 45), line).join('\n');
  const after = lines.slice(line - 1, line + 8).join('\n');
  if (/\btry\s*\{/.test(before) || /\.catch\s*\(/.test(after)) continue;
  if (/\bthrow\s+new\s+/.test(fnBody(fn))) propagated.push({ fn, line });
  else swallowed.push({ fn, line, ctx: (lines[line - 1] || '').trim().slice(0, 90) });
}
swallowed.forEach((u) =>
  add('WARN', 'fetch-error-hilang',
    `fetch di ${u.fn}() baris ${u.line} tanpa try/catch dan tanpa throw`,
    u.ctx + '  ← kegagalan jaringan lewat tanpa jejak'));
if (propagated.length) {
  add('INFO', 'fetch-melempar',
    `${propagated.length} fetch tanpa guard lokal tapi fungsinya sengaja melempar error`,
    propagated.map((p) => `${p.fn}():${p.line}`).join(', ') +
    ' — sah ASALKAN pemanggil punya try/catch (sudah diverifikasi manual).');
}
console.log(`  fetch: ${fetchCount} (error hilang: ${swallowed.length}, dilempar ke pemanggil: ${propagated.length})`);

// === 8. Penanda placeholder / data palsu ===================================
const MARKERS = [
  { re: /\bTODO\b|\bFIXME\b|\bXXX\b|\bHACK\b/, level: 'WARN', label: 'penanda TODO/FIXME' },
  { re: /coming soon|segera hadir|under construction/i, level: 'WARN', label: 'fitur dinyatakan belum dibangun' },
  { re: /\bdemo data\b|\bdummy data\b|\bfake data\b|data palsu/i, level: 'FATAL', label: 'penyebutan data demo/palsu' },
  { re: /status\s*[:=]\s*['"]SIMULATED['"]/, level: 'FATAL', label: 'status SIMULATED di-hardcode' },
];
// "Data belum tersedia" di UI adalah KEJUJURAN yang diminta direktif §3/§6,
// bukan placeholder — jangan dilaporkan sebagai temuan.
const HONEST = /belum tersedia|tidak tersedia|unavailable|INSUFFICIENT|belum bisa|gagal memuat|tidak ada data|belum terse/i;
const NEGATED = /tidak ada|bukan|jangan|no fabricated|tanpa data|never/i;
/* Dipindai pada versi TANPA komentar. Komentar yang menjelaskan sebuah
   perbaikan sering menyebut "data palsu" justru untuk mencatat apa yang
   sudah dihapus — melaporkannya sebagai temuan membuat dokumentasi yang
   baik terlihat seperti cacat, dan mendorong orang berhenti menulisnya. */
const strippedLines = stripped.split('\n');
for (let i = 0; i < strippedLines.length; i++) {
  const L = strippedLines[i];
  if (!L.trim() || L.length > 400) continue;
  for (const mk of MARKERS) {
    if (!mk.re.test(L) || HONEST.test(L) || NEGATED.test(L)) continue;
    add(mk.level, 'penanda', `${mk.label} — baris ${i + 1}`, (lines[i] || L).trim().slice(0, 120));
  }
}

// === 9. Nilai awal (seed) ==================================================
const seedIdx = stripped.search(/const\s+markets\s*=\s*\[/);
if (seedIdx >= 0) {
  add('INFO', 'nilai-awal',
    `Array nilai awal "markets" di baris ${lineOf(seedIdx)}`,
    'Sah SELAMA badge status menyatakan OFFLINE/AWAITING sebelum fetch pertama berhasil — diuji di tests/integration/browser.js §5b.');
}

// === 10. Inventaris gating ================================================
const count = (re) => (stripped.match(re) || []).length;
const gate = {
  'isPremiumUser(': count(/isPremiumUser\s*\(/g),
  'hasFeature(': count(/hasFeature\s*\(/g),
  'applyPremiumUI(': count(/applyPremiumUI\s*\(/g),
  'autoSigLockWrap': count(/autoSigLockWrap/g),
  'MSFX_ENTITLEMENT': count(/MSFX_ENTITLEMENT/g),
  'is-locked': count(/is-locked/g),
  'Full Access': count(/Full Access/g),
};
console.log('  gating:', JSON.stringify(gate));
add('INFO', 'gating', 'Inventaris referensi gating', JSON.stringify(gate));

// === 11. Netlify Functions: guard & auth ===================================
// Hanya function MILIK TERMINAL (lihat catatan cakupan di bagian 5).
// Function Community diperiksa oleh tests/deploy-structure.test.py.
if (communityFns.length) {
  add('INFO', 'cakupan-pemindai',
    `${communityFns.length} function Community tidak dipindai di sini (konvensi berbeda): ${communityFns.join(', ')}`,
    'Diperiksa oleh tests/deploy-structure.test.py dan suite Community masing-masing.');
}
for (const f of fnFiles) {
  const src = fs.readFileSync(path.join(FN_DIR, f + '.js'), 'utf8');

  /* PHASE 2 — `terminal-session` (identity bridge) TIDAK bisa memakai
     guard(), dan itu bukan kelonggaran:

       1. guard() hanya mengizinkan GET (lihat _lib/respond.js: "Method tidak
          diizinkan — gunakan GET"). Bridge wajib POST.
       2. guard() memverifikasi ID token terhadap project TERMINAL
          (FIREBASE_PROJECT_ID). Bridge harus memverifikasi token project
          COMMUNITY — memakai guard() di sini justru akan menolak setiap
          token yang sah dan membuat bridge tidak pernah berfungsi.

     Jadi yang diperiksa untuk bridge adalah SIFAT yang seharusnya diberikan
     guard(), satu per satu, langsung di kodenya. Kalau salah satu hilang,
     tetap FATAL. */
  if (f === 'terminal-session') {
    const need = [
      [/httpMethod\s*!==\s*'POST'/, 'pemeriksaan metode POST'],
      [/rateLimit\(/, 'rate limit per IP'],
      [/bearerFrom\(/, 'pengambilan bearer token dari header Authorization'],
      [/verifyIdToken\(/, 'verifikasi kriptografis ID token'],
      [/projectId:\s*cProject|communityProjectId\(/, 'verifikasi terhadap project COMMUNITY'],
      [/email_verified\s*!==\s*true/, 'syarat email terverifikasi'],
      [/decideAccess\(/, 'kebijakan akses role (satu sumber kebenaran)'],
    ];
    const missing = need.filter(([re]) => !re.test(src)).map(([, label]) => label);
    if (missing.length) {
      add('FATAL', 'bridge-tanpa-pengaman',
        `netlify/functions/${f}.js kehilangan pengaman: ${missing.join(', ')}`,
        'Bridge adalah satu-satunya pintu masuk Terminal; setiap pengaman di atas wajib ada.');
    }
    // Bridge tidak boleh memakai service account Community (hak berlebih).
    if (/FIREBASE_SERVICE_ACCOUNT/.test(src)) {
      add('FATAL', 'bridge-hak-berlebih',
        `netlify/functions/${f}.js menyentuh FIREBASE_SERVICE_ACCOUNT`,
        'Bridge membaca role dengan ID token pengguna (tunduk Rules). Memakai service account Community memberi hak Admin yang tidak dibutuhkan.');
    }
    continue;
  }

  if (!/exports\.handler\s*=\s*guard\(/.test(src)) {
    add('FATAL', 'function-tanpa-guard', `netlify/functions/${f}.js tidak memakai guard()`,
      'Tanpa guard: tidak ada rate limit, method check, maupun auth.');
  }
  if (!/requireAuth:\s*true/.test(src) && f !== 'tp2-health') {
    add('FATAL', 'endpoint-terbuka', `netlify/functions/${f}.js tidak memerlukan autentikasi`,
      'Endpoint data terbuka = proxy publik yang memakai kuota API Anda.');
  }
}

// ---------------------------------------------------------------- laporan
const byLevel = { FATAL: [], WARN: [], INFO: [] };
findings.forEach((f) => byLevel[f.level].push(f));

console.log('\n' + '='.repeat(72));
for (const level of ['FATAL', 'WARN', 'INFO']) {
  if (!byLevel[level].length) continue;
  console.log(`\n${level} (${byLevel[level].length})`);
  byLevel[level].forEach((f) => {
    console.log(`  [${f.category}] ${f.message}`);
    if (f.detail) console.log(`      ${f.detail}`);
  });
}
console.log('\n' + '='.repeat(72));
console.log(`BIG SCAN — ${byLevel.FATAL.length} FATAL, ${byLevel.WARN.length} WARN, ${byLevel.INFO.length} INFO`);
console.log('='.repeat(72));

if (process.argv.includes('--json')) {
  fs.mkdirSync(path.join(ROOT, 'docs', 'test-logs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs', 'test-logs', 'bigscan.json'),
    JSON.stringify({ scannedAt: new Date().toISOString(), htmlLines: lines.length, findings }, null, 2));
  console.log('\nLaporan JSON: docs/test-logs/bigscan.json');
}

process.exit(byLevel.FATAL.length ? 1 : 0);
