// Server uji E2E MSFX Store 2.0 (Stage 2–3). Menyajikan file statis project + MENJALANKAN handler backend ASLI (netlify/functions/_impl/store.js)
// di atas Firestore & identitytoolkit TIRUAN (tests/helpers/st-env.js). Dipakai tests/store-ui.test.py (browser sungguhan).
// Yang diuji: klien (index.html + store/*) -> HTTP -> handler asli -> penyimpanan (tiruan). BUKAN Netlify, BUKAN Firestore sungguhan, BUKAN Security Rules, BUKAN iPhone/WebView.
// Semua data yang dibuat di sini adalah FIXTURE UJI (hanya di memori proses uji; tidak pernah ditulis ke disk atau layanan nyata).
// Endpoint kontrol (hanya untuk tes, tidak ada di produksi):
//   GET  /__tok?force=0|1   -> ID token tiruan milik pengguna aktif
//   POST /__ctl             -> {reset, user:{uid,role,name}, flag:"1"|"0"|"on"|null (memuat ulang modul dengan STORE_V2), off (fungsi 404), plan:{action:[perilaku...]}}
//                              perilaku: "ok" | "500" (502 HTML) | "504" | "hang" | "drop" (diproses lalu soket diputus SEBELUM ada byte jawaban: Chromium mengulang POST sendiri) | "cut" (diproses lalu jawaban DIPOTONG di tengah: klien melihat galat jaringan) | {mode:"json",status,json} | {mode:"ok",delay:ms}
//   POST /__seed            -> {products:[{...bidang katalog, publish?:true, status?:"archived"}]} dibuat lewat adminSave/adminStatus ASLI oleh admin uji
//   POST /__as              -> {uid, role?, ...body} memanggil handler ASLI sebagai pengguna lain (uji akses pesanan orang lain, admin kedua)
//   POST /__raw_seed        -> {path, data} menaruh dokumen apa adanya (mis. storeProducts, pointWallets) untuk uji tab Rewards
//   POST /__admin           -> {action,...} memanggil handler ASLI sebagai admin uji lain (mis. menyimulasikan admin kedua yang mengubah produk -> uji bentrok versi)
//   Stage 4:
//   POST /__ctl {payship:{pay:true|{...override}|false, ship:true|[{label,feeIdr,note?,active?}]|false}} -> mengisi rekening/ongkir FIXTURE lewat handler ASLI (FOUNDER/ADMIN uji). Nomor rekening di sini = "0123456789 a.n. REKENING UJI MSFX" (BUKAN rekening resmi).
//   POST /__patch {path, patch} -> menggabungkan bidang ke dokumen (mis. memundurkan expiresAt/dueAt agar pesanan 'lewat batas' tanpa menunggu 24 jam); POST /__sweep {now?} -> menjalankan proses kedaluwarsa ASLI (st-pay-store.sweep)
//   POST /__legacy {id} -> mengubah pesanan menjadi bentuk dokumen v46 (tanpa payTo/dueAt/payment/history; stok tetap tertahan) — uji pesanan warisan
//   GET  /__state           -> log permintaan + jumlah dokumen koleksi Store + statistik baca/tulis
//   GET  /__raw?path=       -> isi satu dokumen penyimpanan tiruan
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const env = require("./st-env");
const ROOT = path.join(__dirname, "..", "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const S = { user: "e2e-member", off: false, plan: {}, log: [], flag: "1", up: null };
let mod = null;
const boot = (flag, up) => { S.flag = flag; S.up = up === undefined ? null : up; mod = env.load({ STORE_V2: flag === null ? null : flag, STORE_UPLOAD: S.up, STORE_DEADLINE_MS: null }); mod._t.reset(); };
boot("1");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const body = req => new Promise(r => { const c = []; req.on("data", d => c.push(d)); req.on("end", () => r(Buffer.concat(c).toString("utf8"))); });
const norm = b => typeof b === "string" ? { mode: b } : b || { mode: "ok" };
let ipn = 0;
const ip = () => "10.55." + ((ipn++ / 250) | 0) + "." + (ipn % 250);

async function callAs(uid, b) {
  const r = await mod.handler({ httpMethod: "POST", headers: { authorization: "Bearer " + env.token(uid), "x-nf-client-connection-ip": ip() }, body: JSON.stringify(b) });
  let j = {}; try { j = JSON.parse(r.body); } catch {} return Object.assign({ http: r.statusCode }, j);
}
const PAYCFG = { number: "0123456789", name: "REKENING UJI MSFX", branch: "KCP Uji", note: "", deadlineHours: 24 };
async function paySetup(spec) {
  if (!env.has("profiles/e2e-founder")) env.prof("e2e-founder", "FOUNDER", "Founder Uji");
  const out = {};
  if (spec.pay) {
    const cur = await callAs("e2e-founder", { action: "adminPayCfg" });
    out.pay = await callAs("e2e-founder", { action: "adminPayCfgSave", expectV: cur.cfg ? cur.cfg.v : 0, cfg: Object.assign({}, PAYCFG, spec.pay === true ? {} : spec.pay) });
  }
  if (spec.ship) {
    const cur = await callAs("e2e-founder", { action: "adminShipCfg" });
    out.ship = await callAs("e2e-founder", { action: "adminShipCfgSave", expectV: cur.cfg ? cur.cfg.v : 0, options: spec.ship === true ? [{ label: "Kurir Uji Reguler", feeIdr: 15000, note: "Fixture uji" }] : spec.ship });
  }
  return out;
}

let kn = 0; const key = () => "e2e-key-" + (++kn) + "-" + Math.random().toString(36).slice(2, 10);

async function store(req, res, raw) {
  let act = "?"; try { act = JSON.parse(raw).action; } catch {}
  const q = S.plan[act], beh = norm(q && q.length ? q.shift() : "ok"), ent = { action: act, mode: beh.mode, at: Date.now(), status: null, auth: (req.headers.authorization || "").slice(0, 7) };
  try { const b = JSON.parse(raw); ent.rev = b.rev; ent.to = b.to; ent.key = b.key; } catch {}
  S.log.push(ent);
  if (S.off) { ent.status = 404; res.writeHead(404, { "content-type": "text/html" }); return res.end("<!doctype html><title>Not Found</title><p>Not Found</p>"); }
  if (beh.delay) await sleep(beh.delay);
  if (beh.mode === "hang") { ent.status = 0; return; }
  if (beh.mode === "500") { ent.status = 502; res.writeHead(502, { "content-type": "text/html" }); return res.end("<html><body>502 Bad Gateway</body></html>"); }
  if (beh.mode === "504") { ent.status = 504; res.writeHead(504, { "content-type": "application/json" }); return res.end(JSON.stringify({ ok: false, code: "timeout", error: "Server terlalu lama merespons. Coba lagi." })); }
  if (beh.mode === "json") { ent.status = beh.status; res.writeHead(beh.status, { "content-type": "application/json" }); return res.end(JSON.stringify(beh.json)); }
  const headers = {}; for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = v;
  headers["x-nf-client-connection-ip"] = ip();
  const r = await mod.handler({ httpMethod: req.method, headers, body: raw });
  ent.status = r.statusCode; try { const j = JSON.parse(r.body); ent.ok = j.ok; ent.code = j.code; ent.nm = !!j.notModified; ent.dup = !!j.dup; } catch {}
  if (beh.mode === "drop") { ent.dropped = true; return req.socket.destroy(); }
  if (beh.mode === "cut") { ent.dropped = true; res.writeHead(200, { "content-type": "application/json", "content-length": String(Buffer.byteLength(r.body) + 50) }); res.write(r.body.slice(0, 10)); return setTimeout(() => req.socket.destroy(), 30); }
  res.writeHead(r.statusCode, r.headers || { "content-type": "application/json" }); res.end(r.body);
}

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://x"), p = decodeURIComponent(u.pathname);
    res.setHeader("Cache-Control", "no-store");
    if (p === "/.netlify/functions/store") return await store(req, res, await body(req));
    if (p === "/__tok") { const who = u.searchParams.get("uid") || S.user; res.writeHead(200, { "content-type": "text/plain" }); return res.end(env.token(env.has("profiles/" + who) ? who : S.user)); }   // Stage 4: tiap halaman memakai identitasnya SENDIRI (tes dua pengguna sekaligus: pembeli + admin)
    if (p === "/__ctl") {
      const c = JSON.parse(await body(req) || "{}");
      if (c.reset) { env.reset(); S.log = []; S.plan = {}; S.off = false; boot("1"); }
      if ("flag" in c || "upload" in c) boot("flag" in c ? c.flag : S.flag, "upload" in c ? c.upload : S.up);
      let ps = null; if (c.payship) ps = await paySetup(c.payship);
      if (c.user) { S.user = c.user.uid; env.prof(c.user.uid, c.user.role || "MEMBER", c.user.name || "Uji " + c.user.uid); }
      if ("off" in c) S.off = !!c.off;
      if (c.plan) S.plan = c.plan;
      if (c.clearLog) S.log = [];
      res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(ps ? { pay: ps.pay && { ok: ps.pay.ok, code: ps.pay.code }, ship: ps.ship && { ok: ps.ship.ok, code: ps.ship.code } } : {}));
    }
    if (p === "/__seed") {
      const c = JSON.parse(await body(req) || "{}"); if (!env.has("profiles/e2e-seeder")) env.prof("e2e-seeder", "FOUNDER", "Seeder Uji");
      const out = [];
      for (const x of c.products || []) {
        const { publish, status, ...f } = x, base = { name: "UJI Produk", category: "terminal", fulfillment: "digital", priceIdr: null, summary: "", desc: "", images: [], badge: "", featured: false, sortOrder: 0, stock: null };
        const r = await callAs("e2e-seeder", { action: "adminSave", key: key(), product: Object.assign(base, f) });
        if (!r.ok) { out.push({ error: r.code, field: r.field, msg: r.error }); continue; }
        let item = r.item;
        if (publish || status === "archived") { const s = await callAs("e2e-seeder", { action: "adminStatus", key: key(), id: item.id, to: "published", expectV: item.v }); item = s.item || item; }
        if (status === "archived") { const s = await callAs("e2e-seeder", { action: "adminStatus", key: key(), id: item.id, to: "archived", expectV: item.v }); item = s.item || item; }
        out.push({ id: item.id, v: item.v, status: item.status, variants: item.variants });
      }
      res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(out));
    }
    if (p === "/__as") {
      const c = JSON.parse(await body(req) || "{}"), uid = String(c.uid || "e2e-other"); if (!env.has("profiles/" + uid)) env.prof(uid, c.role || "MEMBER", "Uji " + uid);
      const { uid: _u, role: _r, ...b } = c; const r = await callAs(uid, b); res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(r));
    }
    if (p === "/__patch") { const c = JSON.parse(await body(req) || "{}"), d = env.read(c.path); if (!d) { res.writeHead(404); return res.end("{}"); } env.seed(c.path, Object.assign({}, d, c.patch)); res.writeHead(200, { "content-type": "application/json" }); return res.end("{}"); }
    if (p === "/__legacy") {   // v47.1: ubah pesanan menjadi BENTUK v46 (lucuti field khusus Stage 4; stok tetap tertahan) untuk uji pesanan warisan
      const c = JSON.parse(await body(req) || "{}"), n = `${env.ROOT}/storeOrders/${String(c.id || "").replace(/[^A-Za-z0-9_-]/g, "")}`, d = env.DB.get(n);
      if (!d) { res.writeHead(404); return res.end("{}"); }
      for (const k of ["shipOpt", "expiresAt", "dueAt", "payTo", "payment", "pay", "history", "tracking", "stockRestored", "reviewFlag", "review"]) delete d.fields[k];
      d.fields.shippingIdr = { nullValue: null }; d.fields.totalIdr = d.fields.subtotalIdr; res.writeHead(200, { "content-type": "application/json" }); return res.end("{}");
    }
    if (p === "/__sweep") { const c = JSON.parse(await body(req) || "{}"); const r = await require(path.join(ROOT, "netlify", "lib", "st-pay-store.js")).sweep({ now: c.now || Date.now(), limit: 50, by: "sched" }); res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(r)); }
    if (p === "/__raw_seed") { const c = JSON.parse(await body(req) || "{}"); env.seed(c.path, c.data); res.writeHead(200, { "content-type": "application/json" }); return res.end("{}"); }
    if (p === "/__admin") {
      const c = JSON.parse(await body(req) || "{}"); if (!env.has("profiles/e2e-admin2")) env.prof("e2e-admin2", "ADMIN", "Admin Kedua Uji");
      const r = await callAs("e2e-admin2", Object.assign({ key: key() }, c)); res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(r));
    }
    if (p === "/__state") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ log: S.log, flag: S.flag, catalog: env.count("storeCatalog"), orders: env.count("storeOrders"), idem: env.count("storeIdem"), orderIds: env.list("storeOrders"), meta: env.read("storeMeta/catalog") || null, audit: env.list("adminAudit").map(n => env.read(n)), stats: env.stats, collections: [...env.collections()] }));
    }
    if (p === "/__raw") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(env.read(u.searchParams.get("path")) || null)); }
    if (p.startsWith("/.netlify/")) { res.writeHead(200, { "content-type": "application/json" }); return res.end("{}"); }   // fungsi lain (news, ai, ...) tidak diuji di sini
    let f = path.normalize(path.join(ROOT, p === "/" ? "index.html" : p));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { "content-type": "text/html" }); return res.end("404"); }
    res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); res.end(fs.readFileSync(f));
  } catch (e) { try { res.writeHead(500); res.end("E2E server error: " + e.message); } catch {} }
}).listen(+process.argv[2] || 0, "127.0.0.1", function () { console.log("READY " + this.address().port); });
