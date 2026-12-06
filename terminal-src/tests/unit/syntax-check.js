'use strict';
/**
 * Memeriksa SYNTAX setiap blok <script> inline di index.html.
 *
 * Kenapa perlu: index.html ini >15.000 baris dengan satu IIFE besar.
 * Satu kurung yang salah membuat SELURUH script gagal dieksekusi — dan
 * gejalanya di browser bukan "fitur X rusak", tapi "login, menu, dan semua
 * tombol mati" karena deklarasi di bawahnya tidak pernah jalan.
 *
 * Pemeriksaan dilakukan dengan vm.Script (parser V8 yang sama dengan
 * browser). TIDAK ada kode yang dieksekusi — hanya di-parse.
 *
 * Jalankan: node tests/unit/syntax-check.js [path-ke-html]
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* PHASE 2: struktur repo berubah — index.html Terminal kini di
   <root>/terminal/index.html dan function-nya di <root>/netlify/functions.
   ROOT menunjuk akar site gabungan (tiga tingkat di atas berkas ini). */
const target = process.argv[2] || path.join(__dirname, '..', '..', '..', 'terminal', 'index.html');
const raw = fs.readFileSync(target, 'utf8');

// Buang komentar HTML lebih dulu, tapi PERTAHANKAN jumlah baris & panjang
// offset supaya nomor baris yang dilaporkan tetap cocok dengan file asli.
// (Tanpa ini, komentar seperti "<!-- Firebase (compat SDKs — plain <script>
//  tags, no bundler required) -->" ikut tertangkap sebagai blok script.)
const html = raw.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));

// Ambil semua <script> ... </script> yang TIDAK punya atribut src.
const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
let m;
let idx = 0;
let checked = 0;
let errors = 0;

function lineOf(offset) {
  return html.slice(0, offset).split('\n').length;
}

while ((m = re.exec(html))) {
  idx++;
  const attrs = m[1] || '';
  const code = m[2] || '';
  if (/\bsrc\s*=/i.test(attrs)) continue; // script eksternal (CDN) — tidak ada isi
  if (!code.trim()) continue;
  const startLine = lineOf(m.index);
  try {
    // filename dipakai agar pesan error menunjuk blok yang benar
    new vm.Script(code, { filename: `index.html:script#${idx}@line${startLine}` });
    checked++;
    console.log(`  ✓ script#${idx} (mulai baris ${startLine}, ${code.split('\n').length} baris) — syntax OK`);
  } catch (err) {
    errors++;
    console.log(`  ✗ script#${idx} (mulai baris ${startLine}) — ${err.name}: ${err.message}`);
    if (err.stack) {
      const firstLines = err.stack.split('\n').slice(0, 4).join('\n');
      console.log('      ' + firstLines.replace(/\n/g, '\n      '));
    }
  }
}

console.log('\n' + '='.repeat(68));
console.log(`SYNTAX CHECK ${path.basename(target)} — ${checked} blok inline OK, ${errors} error`);
console.log('='.repeat(68));
process.exit(errors ? 1 : 0);
