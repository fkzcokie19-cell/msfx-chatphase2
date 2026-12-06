// Lingkungan uji backend Game Center: Firestore REST TIRUAN (in-memory) + identitytoolkit TIRUAN, memakai kode backend ASLI (netlify/functions/_impl/game.js).
// Tiruan meniru perilaku Firestore yang relevan: transaksi (deteksi konflik -> ABORTED), precondition exists, updateMask, updateTransforms (increment),
// larangan array bersarang & dokumen > 1 MiB, serta penghitung baca/tulis (untuk mengukur biaya terhadap kuota Spark).
// BUKAN Firestore sungguhan dan TIDAK menguji Security Rules. Hanya dipakai tes (tidak ikut dipakai produksi).
"use strict";
const crypto = require("crypto");
const path = require("path");
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const PIDX = process.env.MSFX_TEST_PID || "msfx-community";   // v47.1: tes dapat dijalankan pada bundel STAGING (tools/make-staging-bundle.js) dengan MSFX_TEST_PID=<id proyek staging>
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: PIDX, client_email: "t@t.iam", private_key: privateKey });
const ROOT = `projects/${PIDX}/databases/(default)/documents`, BASE = "https://firestore.googleapis.com/v1/" + ROOT;

const DB = new Map(), TX = new Map(); let txn = 0;
const stats = { reads: 0, writes: 0, commits: 0, aborts: 0, calls: 0 };
const fault = { quota: false, failCommit: 0, abortNext: 0, hang: false, onBatchGet: null };
const J = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const ERR = (status, st, msg) => J(status, { error: { code: status, status: st, message: msg || st } });

/* ----- penyandi nilai (sama dengan format REST) ----- */
const enc = v => v === null || v === undefined ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
const val = f => !f ? undefined : "stringValue" in f ? f.stringValue : "integerValue" in f ? +f.integerValue : "doubleValue" in f ? f.doubleValue : "booleanValue" in f ? f.booleanValue : "nullValue" in f ? null : "timestampValue" in f ? Date.parse(f.timestampValue)
  : "arrayValue" in f ? (f.arrayValue.values || []).map(val) : "mapValue" in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, val(v)])) : undefined;
const decode = d => d ? Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, val(v)])) : undefined;
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
function checkValue(v, inArray) {   // aturan Firestore: tidak boleh array di dalam array langsung
  if (v.arrayValue) { if (inArray) throw new Error("nested array"); (v.arrayValue.values || []).forEach(x => checkValue(x, true)); }
  if (v.mapValue) Object.values(v.mapValue.fields || {}).forEach(x => checkValue(x, false));
}
function checkDoc(f) { Object.values(f).forEach(v => checkValue(v, false)); if (JSON.stringify(f).length > 1048576) throw new Error("document too large"); }

const seed = (p, o) => DB.set(`${ROOT}/${p}`, { fields: fields(o), ver: 1 });
const read = p => { const d = DB.get(`${ROOT}/${p}`); return d ? decode(d) : undefined; };
const has = p => DB.has(`${ROOT}/${p}`);
const count = col => [...DB.keys()].filter(n => n.startsWith(`${ROOT}/${col}/`)).length;
const list = col => [...DB.keys()].filter(n => n.startsWith(`${ROOT}/${col}/`)).map(n => n.slice(ROOT.length + 1));
const collections = () => new Set([...DB.keys()].map(n => n.slice(ROOT.length + 1).split("/")[0]));
const snapshot = () => new Map([...DB].map(([k, v]) => [k, JSON.stringify(v.fields)]));

/* ----- identitas tiruan ----- */
const USERS = new Map();   // token -> respons lookup
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
let tkn = 0;
// Membuat token berbentuk JWT (header.payload.signature). Hanya token yang didaftarkan di sini yang "dikenal Google".
function token(uid, o = {}) {
  const now = Math.floor(Date.now() / 1000);
  const pl = { iss: o.iss || "https://securetoken.google.com/" + PIDX, aud: o.aud || PIDX, sub: o.sub || uid, user_id: o.sub || uid, iat: now - 60, exp: o.exp !== undefined ? o.exp : now + 3000, firebase: { sign_in_provider: o.anon ? "anonymous" : "password" } };
  const t = b64({ alg: "RS256", kid: "x", typ: "JWT" }) + "." + b64(pl) + "." + crypto.randomBytes(32).toString("base64url") + "x".repeat(60) + (++tkn);
  if (!o.unregistered) USERS.set(t, { localId: uid, emailVerified: o.verified !== false, disabled: !!o.disabled });
  return t;
}

global.fetch = async (url, o = {}) => {
  stats.calls++;
  if (url.startsWith("https://oauth2.googleapis.com")) return J(200, { access_token: "x", expires_in: 3600 });
  if (url.includes("identitytoolkit")) {
    if (fault.authDown) return J(503, { error: {} });
    const b = JSON.parse(o.body), u = USERS.get(b.idToken); return u ? J(200, { users: [u] }) : J(400, { error: { message: "INVALID_ID_TOKEN" } });
  }
  if (!url.startsWith(BASE)) throw new Error("URL tak terduga " + url);
  if (fault.hang) return new Promise(() => {});
  if (fault.quota) return ERR(429, "RESOURCE_EXHAUSTED", "Quota exceeded");
  const s = url.slice(BASE.length), body = o.body && typeof o.body === "string" ? JSON.parse(o.body) : undefined;
  if (s === ":beginTransaction") { const id = "tx" + ++txn; TX.set(id, new Map()); return J(200, { transaction: id }); }
  if (s === ":rollback") { TX.delete(body.transaction); return J(200, {}); }
  if (s === ":batchGet") {
    if (fault.onBatchGet) await fault.onBatchGet(body);
    const rd = body.transaction ? TX.get(body.transaction) : null;
    return J(200, body.documents.map(n => { stats.reads++; const d = DB.get(n); if (rd) rd.set(n, d ? d.ver : 0); return d ? { found: { name: n, fields: d.fields } } : { missing: n }; }));
  }
  if (s === ":commit") {
    stats.commits++;
    if (fault.failCommit > 0) { fault.failCommit--; return ERR(500, "INTERNAL"); }
    if (fault.abortNext > 0 && body.transaction) { fault.abortNext--; stats.aborts++; return ERR(409, "ABORTED"); }
    const rd = body.transaction ? TX.get(body.transaction) : null;
    if (rd) for (const [n, v] of rd) { const d = DB.get(n); if ((d ? d.ver : 0) !== v) { stats.aborts++; return ERR(409, "ABORTED"); } }
    const pend = new Map();   // salinan kerja: semua-atau-tidak-sama-sekali
    const cur = n => pend.has(n) ? pend.get(n) : (DB.has(n) ? { fields: JSON.parse(JSON.stringify(DB.get(n).fields)), ver: DB.get(n).ver } : null);
    const results = [];
    try {
      for (const w of body.writes) {
        stats.writes++;
        if (w.delete) { const n = w.delete; if (w.currentDocument && w.currentDocument.exists === true && !cur(n)) return ERR(404, "NOT_FOUND"); pend.set(n, null); results.push({}); continue; }
        const n = w.update.name, ex = cur(n);
        if (w.currentDocument && w.currentDocument.exists === false && ex) return ERR(409, "ALREADY_EXISTS");
        if (w.currentDocument && w.currentDocument.exists === true && !ex) return ERR(404, "NOT_FOUND");
        let f;
        if (w.updateMask) { f = ex ? ex.fields : {}; for (const k of w.updateMask.fieldPaths) { if (w.update.fields && k in w.update.fields) f[k] = w.update.fields[k]; else delete f[k]; } }
        else f = w.update.fields || {};
        const tr = [];
        for (const t of w.updateTransforms || []) {
          if (!t.increment) throw new Error("transform tak didukung");
          const c = f[t.fieldPath], base = c && c.integerValue !== undefined ? +c.integerValue : 0, nv = base + +t.increment.integerValue;
          f[t.fieldPath] = { integerValue: String(nv) }; tr.push({ integerValue: String(nv) });
        }
        checkDoc(f); pend.set(n, { fields: f, ver: ex ? ex.ver : 0 }); results.push(tr.length ? { transformResults: tr } : {});
      }
    } catch (e) { return ERR(400, "INVALID_ARGUMENT", e.message); }
    for (const [n, d] of pend) { if (d === null) DB.delete(n); else DB.set(n, { fields: d.fields, ver: (d.ver || 0) + 1 }); }
    if (body.transaction) TX.delete(body.transaction);
    return J(200, { writeResults: results });
  }
  if (!o.method || o.method === "GET") { const rel = s.slice(1).split("?")[0]; const d = DB.get(`${ROOT}/${rel}`); return d ? J(200, { name: `${ROOT}/${rel}`, fields: d.fields }) : J(404, {}); }
  return J(200, {});
};

/* ----- handler & pemanggil ----- */
const priorEnv = {};
function load(env = {}) {
  for (const k of Object.keys(env)) { priorEnv[k] = process.env[k]; if (env[k] === null) delete process.env[k]; else process.env[k] = env[k]; }
  for (const k of Object.keys(require.cache)) if (k.includes(path.join("netlify", "functions", "_impl", "game.js")) || k.includes(path.join("netlify", "lib"))) delete require.cache[k];
  return require(path.join(__dirname, "..", "..", "netlify", "functions", "_impl", "game.js"));
}
function api(mod) {
  let ipn = 0;
  return async function call(tok, body, o = {}) {
    const raw = typeof body === "string" ? body : JSON.stringify(body);
    const ev = { httpMethod: o.method || "POST", headers: Object.assign({}, tok ? { authorization: "Bearer " + tok } : {}, { "x-nf-client-connection-ip": o.ip || "10.0.0." + (1 + (ipn++ % 200)) }, o.headers || {}), body: o.method === "GET" ? null : raw };
    const r = await mod.handler(ev); let j = null; try { j = JSON.parse(r.body); } catch {}
    return Object.assign({}, j || {}, { http: r.statusCode, hdr: r.headers, raw: r.body });   // body.code = kode galat (string); http = status HTTP
  };
}
function reset() { DB.clear(); TX.clear(); USERS.clear(); Object.assign(stats, { reads: 0, writes: 0, commits: 0, aborts: 0, calls: 0 }); Object.assign(fault, { quota: false, failCommit: 0, abortNext: 0, hang: false, onBatchGet: null, authDown: false }); }
const prof = (uid, role = "MEMBER", name = "Nama-" + uid, status = "active") => seed(`profiles/${uid}`, { role, status, name });

module.exports = { ROOT, DB, stats, fault, seed, read, has, count, list, collections, snapshot, token, load, api, reset, prof, enc, decode };
