// Menyalin logika murni game (ES module di game/games) menjadi CommonJS untuk backend (netlify/lib/gc-shared).
// Tujuan: server memverifikasi dengan KODE YANG SAMA dengan yang dijalankan klien, tanpa dua versi yang bisa menyimpang.
// Transformasi murni mekanis (import -> require, export -> module.exports). Berkas hasil JANGAN diedit tangan.
//   node tools/sync-gc-shared.js          menulis ulang netlify/lib/gc-shared/*.js
//   node tools/sync-gc-shared.js --check  hanya memeriksa (exit 1 bila ada yang tidak sinkron) — dipakai tes
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), SRC = path.join(ROOT, "game", "games"), OUT = path.join(ROOT, "netlify", "lib", "gc-shared");
const FILES = ["util.js", "gold-logic.js", "rush-logic.js", "quiz-logic.js", "market-logic.js", "market-data.js", "pattern-logic.js", "risk-logic.js"];

function transform(name, src) {
  const names = [], lines = src.replace(/\r\n/g, "\n").split("\n"), out = [];
  for (const ln of lines) {
    let m;
    if ((m = ln.match(/^import\s+\{([^}]+)\}\s+from\s+"(\.\/[A-Za-z0-9_.-]+)";\s*$/))) { out.push(`const {${m[1]}} = require("${m[2]}");`); continue; }
    if (/^\s*import\s/.test(ln)) throw new Error(name + ": bentuk import tidak didukung: " + ln);
    if ((m = ln.match(/^export\s+(?:const|let|function)\s+([A-Za-z0-9_$]+)/))) { names.push(m[1]); out.push(ln.replace(/^export\s+/, "")); continue; }
    if (/^\s*export\s/.test(ln)) throw new Error(name + ": bentuk export tidak didukung: " + ln);
    out.push(ln);
  }
  if (!names.length) throw new Error(name + ": tidak ada export");
  const head = `// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/${name}. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).\n"use strict";\n`;
  return head + out.join("\n").replace(/\n+$/, "\n") + `module.exports = { ${names.join(", ")} };\n`;
}
function build() { return FILES.map(f => [f, transform(f, fs.readFileSync(path.join(SRC, f), "utf8"))]); }

if (require.main === module) {
  const check = process.argv.includes("--check"); let bad = 0;
  fs.mkdirSync(OUT, { recursive: true });
  for (const [f, code] of build()) {
    const p = path.join(OUT, f), cur = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
    if (check) { if (cur !== code) { bad++; console.log("TIDAK SINKRON " + f); } else console.log("sinkron " + f); }
    else { fs.writeFileSync(p, code); console.log("ditulis " + f); }
  }
  if (check && bad) process.exit(1);
}
module.exports = { build, transform, FILES, OUT, SRC };
