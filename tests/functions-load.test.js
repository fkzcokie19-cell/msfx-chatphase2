// Tes MUAT FUNGSI (lokal): tiap fungsi dimuat di proses Node terpisah (meniru cold start), dari direktori kerja lain, TANPA env rahasia dan TANPA jaringan,
// lalu handler dipanggil dengan permintaan tanpa login. Membuktikan: modul ter-resolve, handler ter-ekspor, penolakan sesuai (405/401), tidak ada crash.
// BUKAN tes build Netlify dan BUKAN tes produksi. Jalankan: node tests/functions-load.test.js [root-project]
"use strict";
const path = require("path"), os = require("os"), { spawnSync } = require("child_process");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, ".."));
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m); };
const child = `
  const fn = process.argv[1], ev = JSON.parse(process.argv[2]);
  globalThis.fetch = async () => { throw new Error("jaringan dilarang dalam tes ini"); };
  const m = require(fn); if (typeof m.handler !== "function") { console.log(JSON.stringify({ err: "handler bukan fungsi" })); process.exit(0); }
  Promise.resolve(m.handler(ev, {})).then(r => console.log(JSON.stringify({ s: r && r.statusCode, b: String(r && r.body || "").slice(0, 120) })), e => console.log(JSON.stringify({ err: String(e.message).slice(0, 120) })));`;
const run = (f, ev) => { const env = { PATH: process.env.PATH }; const r = spawnSync(process.execPath, ["-e", child, path.join(ROOT, "netlify/functions/_impl", f + ".js"), JSON.stringify(ev)], { cwd: os.tmpdir(), env, encoding: "utf8", timeout: 20000 });
  if (r.status !== 0) return { err: "proses gagal: " + (r.stderr || "").split("\n").slice(0, 3).join(" | ") }; try { return JSON.parse(r.stdout.trim().split("\n").pop()); } catch { return { err: "keluaran tak terbaca: " + r.stdout.slice(0, 80) }; } };
const GET = { httpMethod: "GET", headers: {}, body: null }, POST_NOAUTH = { httpMethod: "POST", headers: {}, body: JSON.stringify({ action: "access" }) };
for (const f of ["news", "ai", "push", "points", "recruit", "game", "store"]) { const r = run(f, GET); ok(!r.err && r.s === 405, `${f}: dimuat tanpa env, GET -> 405 (${r.err || r.s + " " + r.b})`); }
{ const r = run("store-expire", { httpMethod: "POST", headers: {}, body: JSON.stringify({ next_run: "2026-01-01T00:00:00Z" }) }); ok(!r.err && r.s === 503 && /not_configured/.test(r.b) && !/private|secret/i.test(r.b), `store-expire (v47, terjadwal): tanpa FIREBASE_SERVICE_ACCOUNT -> 503 not_configured, tanpa menyentuh jaringan (${r.err || r.s})`); }
{ const r = run("store", { httpMethod: "POST", headers: {}, body: JSON.stringify({ action: "config" }) }); ok(!r.err && r.s === 503 && /not_configured/.test(r.b) && !/private|secret/i.test(r.b), `store: tanpa FIREBASE_SERVICE_ACCOUNT -> 503 not_configured tanpa membocorkan apa pun (${r.err || r.s})`); }
{ const r = run("game", { httpMethod: "POST", headers: {}, body: JSON.stringify({ action: "progress" }) }); ok(!r.err && r.s === 503 && /not_configured/.test(r.b) && !/private|secret|jaringan dilarang/i.test(r.b), `game: dimuat TANPA env rahasia, POST -> 503 not_configured (aman, tanpa menyentuh jaringan, tanpa membocorkan apa pun) (${r.err || r.s + " " + r.b})`); }
{ const r = run("turn", GET); ok(!r.err && r.s === 401, `turn: dimuat, tanpa token -> 401 (${r.err || r.s})`); }
for (const f of ["news", "ai", "push", "points"]) { const r = run(f, POST_NOAUTH); ok(!r.err && (r.s === 401 || r.s === 400), `${f}: POST tanpa token -> 401/400 tanpa menyentuh jaringan (${r.err || r.s})`); }
{ const r = spawnSync(process.execPath, ["-e", `const m=require(process.argv[1]); console.log(typeof m.handler)`, path.join(ROOT, "netlify/functions/_impl/news-tick.js")], { cwd: os.tmpdir(), env: { PATH: process.env.PATH }, encoding: "utf8" }); ok(r.status === 0 && r.stdout.trim() === "function", "news-tick: modul dimuat & handler ada (TIDAK dipanggil agar tidak menjalankan tugas terjadwal)"); }
{ const r = run("news", { httpMethod: "POST", headers: { authorization: "Bearer x" }, body: JSON.stringify({ action: "tidak-ada" }) }); ok(!r.err && r.s === 400, `news: action tak dikenal -> 400 sebelum verifikasi token (${r.err || r.s})`); }
{ const r = run("news", { httpMethod: "POST", headers: { authorization: "Bearer x" }, body: JSON.stringify({ action: "access" }) }); ok(!r.err && r.s === 500 && /server error/.test(r.b) && !/Bearer|private|jaringan dilarang/.test(r.b), `news: gangguan backend (jaringan mati) -> 500 'server error' tanpa membocorkan detail (${r.err || r.s + " " + r.b})`); }
console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); process.exit(fail ? 1 : 0);
