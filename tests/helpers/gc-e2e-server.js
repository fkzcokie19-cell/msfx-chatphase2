// Server uji E2E Game Center (Tahap 4). Menyajikan file statis project + MENJALANKAN handler backend ASLI (netlify/functions/_impl/game.js)
// di atas Firestore & identitytoolkit TIRUAN (tests/helpers/gc-env.js). Dipakai tests/game-official-ui.test.py (browser sungguhan).
// Yang diuji: seluruh jalur klien -> HTTP -> handler asli -> penyimpanan (tiruan). BUKAN Netlify, BUKAN Firestore sungguhan, BUKAN Security Rules.
// Endpoint kontrol (hanya untuk tes, tidak ada di produksi):
//   GET  /__tok?force=0|1   -> ID token tiruan milik pengguna aktif (mode: ok | expired-first | dead)
//   POST /__ctl             -> {reset, user, tokenMode, off, plan:{session:[...],submit:[...]}}   plan = perilaku gangguan per permintaan:
//                              "ok" | "500" (502 HTML) | "504" | {mode:"json",status,json} | "hang" (tidak dijawab) | "drop" (diproses server lalu koneksi diputus = respons hilang)
//                              atau objek {mode, delay (ms), tamper (ubah isi hasil agar tak lolos verifikasi)}
//   GET  /__state?uid=      -> log permintaan + isi penyimpanan (jumlah hasil/ledger/sesi, progres)
//   POST /__play            -> (Tahap 5) {user, name?, plays:[{game:"mkt"|"quiz"|"gold"|"rush", how?}]} memainkan game LANGSUNG lewat handler asli (tanpa browser) dengan JAM VIRTUAL
//                              yang maju (jam server uji digeser; token & sesi ikut konsisten). Dipakai menyiapkan data member lain / riwayat tanpa menunggu 60 detik per ronde.
//   POST /__void            -> {sid, reason} admin membatalkan hasil (lewat adminVoid asli)
//   GET  /__raw?path=       -> isi satu dokumen penyimpanan tiruan (mis. gcBoards/xp) untuk pemeriksaan
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const env = require("./gc-env");
const SIM = require("./gc-sim"), SL = require("../../netlify/lib/gc-seal.js"), QB = require("../../netlify/lib/gc-quiz-bank.js");
const realNow = Date.now.bind(Date); let VOFF = 0; Date.now = () => realNow() + VOFF;   // jam server uji = jam nyata + geseran maju (hanya dipakai /__play); TIDAK pernah mundur
const ROOT = path.join(__dirname, "..", "..");
const mod = env.load({});
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const S = { user: "e2e-user", tokenMode: "ok", off: false, plan: {}, log: [], tok: [] };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const body = req => new Promise(r => { const c = []; req.on("data", d => c.push(d)); req.on("end", () => r(Buffer.concat(c).toString("utf8"))); });
const norm = b => typeof b === "string" ? { mode: b } : b || { mode: "ok" };

function tamper(raw) {   // meniru klien nakal: ubah hasil yang dikirim (server HARUS menolak sebagai tidak terverifikasi, bukan memberi XP)
  let j; try { j = JSON.parse(raw); } catch { return raw; }
  const r = j.result || {};
  if (Array.isArray(r.a)) r.a = r.a.map(x => [x[0], 20000]);          // kuis: klaim 20 dtk/soal (total jauh melebihi waktu nyata sejak sesi dibuat) -> harus ditolak
  else if (r.c && typeof r.c.score === "number") r.c.score += 5000;   // gold/rush: skor klaim dinaikkan
  return JSON.stringify(j);
}

async function game(req, res, raw) {
  let act = "?"; try { act = JSON.parse(raw).action; } catch {}
  const q = S.plan[act], beh = norm(q && q.length ? q.shift() : "ok"), ent = { action: act, mode: beh.mode, at: Date.now(), status: null };
  S.log.push(ent);
  if (S.off) { ent.status = 404; res.writeHead(404, { "content-type": "text/html" }); return res.end("<!doctype html><title>Not Found</title><p>Not Found</p>"); }   // fungsi belum terpasang
  if (beh.delay) await sleep(beh.delay);
  if (beh.mode === "hang") { ent.status = 0; return; }
  if (beh.mode === "500") { ent.status = 502; res.writeHead(502, { "content-type": "text/html" }); return res.end("<html><body>502 Bad Gateway</body></html>"); }
  if (beh.mode === "json") { ent.status = beh.status; res.writeHead(beh.status, { "content-type": "application/json" }); return res.end(JSON.stringify(beh.json)); }   // respons galat arbitrer (429/403/410/...)
  if (beh.mode === "text") { ent.status = beh.status; res.writeHead(beh.status, { "content-type": "text/plain" }); return res.end(String(beh.text || "")); }   // galat gateway non-JSON dengan isi teks (mis. 502 "Cannot find module ..." saat berkas fungsi gagal dimuat)
  if (beh.mode === "504") { ent.status = 504; res.writeHead(504, { "content-type": "application/json" }); return res.end(JSON.stringify({ ok: false, code: "timeout", error: "Server terlalu lama." })); }
  const headers = {}; for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = v;
  headers["x-nf-client-connection-ip"] = "10.9.9.9";
  const r = await mod.handler({ httpMethod: req.method, headers, body: beh.tamper ? tamper(raw) : raw });
  ent.status = r.statusCode; try { const j = JSON.parse(r.body); ent.ok = j.ok; ent.st = j.status; ent.code = j.code; ent.dup = !!j.dup; ent.reason = j.reason; } catch {}
  if (beh.mode === "drop") { ent.dropped = true; return req.socket.destroy(); }
  res.writeHead(r.statusCode, r.headers || { "content-type": "application/json" }); res.end(r.body);
}

/* ----- pemain virtual (hanya tes): memanggil handler ASLI; jam server digeser maju sesuai kebutuhan verifikasi (waktu minimum bermain) ----- */
let ipn = 0;
async function call(uid, b) {
  const r = await mod.handler({ httpMethod: "POST", headers: { authorization: "Bearer " + env.token(uid), "x-nf-client-connection-ip": "10.77." + ((ipn++ / 250) | 0) + "." + (ipn % 250) }, body: JSON.stringify(b) });
  let j = {}; try { j = JSON.parse(r.body); } catch {} return Object.assign({ http: r.statusCode }, j);
}
const rndOf = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
async function play(c) {
  const uid = c.user; if (c.name || !env.has("profiles/" + uid)) env.prof(uid, "MEMBER", c.name || "Trader " + uid); const out = [];
  for (const pl of c.plays || []) {
    VOFF += 8500; const s = await call(uid, { action: "session", game: pl.game }); if (!s.ok) { out.push({ game: pl.game, error: s.code || s.http }); continue; }
    let result;
    if (pl.game === "quiz") { VOFF += 45e3; result = { a: s.challenge.questions.map(q => { const b = QB.byId(q.id), i = q.opts.indexOf(b.o[0]); return [pl.how === "bad" ? (i + 1) % 4 : i, 4000]; }) }; }
    else if (pl.game === "gold") { const run = SIM.goldRun(s.challenge.seed, SIM.goldBot); VOFF += Math.round(run.n * 1000 / 60 + 600); result = { n: run.n, log: run.log, c: run.c }; }
    else if (pl.game === "rush") { const run = SIM.rushRun(s.challenge.seed, SIM.humanPolicy(rndOf(pl.seed || 5))); VOFF += run.end + 400; result = { ev: run.ev, end: run.end, c: run.c }; }
    else { const tr = SL.open(s.token, uid).d, M = require("../../netlify/lib/gc-shared/market-logic.js"); const all = M.genCandles({ start: tr.st, seed: tr.sd, segs: tr.sg.map(([n, to, vol]) => ({ n, to, vol })) }), lab = M.outcomeOf({ visible: all.slice(0, 40), future: all.slice(40, 50) }).label; VOFF += 6000; result = { choice: pl.how === "wrong" ? ["NAIK", "DATAR", "TURUN"].find(x => x !== lab) : lab }; }
    const r = await call(uid, { action: "submit", token: s.token, result }); out.push({ game: pl.game, status: r.status, score: r.score, xp: r.xp && r.xp.granted, sid: s.sid });
  }
  return out;
}

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://x"), p = decodeURIComponent(u.pathname);
    res.setHeader("Cache-Control", "no-store");
    if (p === "/.netlify/functions/game") return await game(req, res, await body(req));
    if (p === "/__tok") {
      const f = u.searchParams.get("force") === "1", now = Math.floor(Date.now() / 1000); S.tok.push({ force: f });
      const bad = S.tokenMode === "dead" || (S.tokenMode === "expired-first" && !f);
      res.writeHead(200, { "content-type": "text/plain" }); return res.end(env.token(S.user, bad ? { exp: now - 600 } : {}));
    }
    if (p === "/__ctl") {
      const c = JSON.parse(await body(req) || "{}");
      if (c.reset) { S.log = []; S.tok = []; S.plan = {}; S.off = false; S.tokenMode = "ok"; }
      if (c.user) { S.user = c.user; if (c.name || !env.has("profiles/" + c.user)) env.prof(c.user, c.role || "MEMBER", c.name || "Trader " + c.user); }
      if (c.seed) env.seed(c.seed.path, c.seed.data);
      if (c.tokenMode) S.tokenMode = c.tokenMode;
      if ("off" in c) S.off = !!c.off;
      if (c.plan) S.plan = c.plan;
      res.writeHead(200, { "content-type": "application/json" }); return res.end("{}");
    }
    if (p === "/__state") {
      const uid = u.searchParams.get("uid") || S.user;
      res.writeHead(200, { "content-type": "application/json" });
      const mine = col => env.list(col).map(n => ({ id: n.split("/")[1], d: env.read(n) || {} })).filter(x => x.d.uid === uid);   // hanya milik pengguna uji ini (skenario saling terpisah)
      const pick = col => mine(col).map(({ id, d }) => ({ id, uid: d.uid, game: d.game, score: d.score, xp: d.xp, st: d.st, rc: d.rc, trust: d.trust }));
      return res.end(JSON.stringify({ log: S.log, tok: S.tok, results: mine("gcResults").length, ledger: mine("gcXpLedger").length, sessions: mine("gcSessions").length, resultDocs: pick("gcResults"), sessionDocs: pick("gcSessions"), progress: env.read("gcProgress/" + uid) || null, wallet: env.read("pointWallets/" + uid) || null, ledgerIds: mine("gcXpLedger").map(x => x.id).sort() }));
    }
    if (p === "/__raw") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(env.read(u.searchParams.get("path")) || null)); }
    if (p === "/__play") { const c = JSON.parse(await body(req) || "{}"); const out = await play(c); res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(out)); }
    if (p === "/__void") {
      const c = JSON.parse(await body(req) || "{}"); if (!env.has("profiles/e2e-admin")) env.prof("e2e-admin", "ADMIN", "Admin Uji");
      const r = await call("e2e-admin", { action: "adminVoid", sid: c.sid, reason: c.reason || "uji pembatalan" }); res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(r));
    }
    // statis
    let f = path.normalize(path.join(ROOT, p === "/" ? "index.html" : p));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { "content-type": "text/html" }); return res.end("404"); }
    res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); res.end(fs.readFileSync(f));
  } catch (e) { try { res.writeHead(500); res.end("E2E server error: " + e.message); } catch {} }
}).listen(+process.argv[2] || 0, "127.0.0.1", function () { console.log("READY " + this.address().port); });
