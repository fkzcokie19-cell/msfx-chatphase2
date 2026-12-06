// Klien Firestore REST (service account FIREBASE_SERVICE_ACCOUNT, sama seperti points.js/push.js) dengan transaksi atomik. Hanya dipakai backend.
// Dibuat terpisah agar points.js / fsrest.js yang sudah berjalan TIDAK diubah.
"use strict";
const crypto = require("crypto");
// Normalisasi PEM: private key yang kehilangan baris barunya saat disalin
// tetap bisa dipakai. Lihat netlify/lib/pem.js.
const PEM = require("./pem.js");
const PID = "msfx-community", API_KEY = "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4";   // API key web Firebase (publik, sama dengan klien)
const ROOT = `projects/${PID}/databases/(default)/documents`, FS = `https://firestore.googleapis.com/v1/${ROOT}`;
const b64 = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
let cache = { t: "", exp: 0 };
async function accessToken() {
  if (cache.exp > Date.now() + 60000) return cache.t;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT), now = Math.floor(Date.now() / 1000);
  const un = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/cloud-platform", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(un).sign(PEM.normalizePrivateKey(sa.private_key), "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: un + "." + sig }) });
  const j = await r.json(); if (!r.ok) throw new Error("oauth " + r.status);
  cache = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return cache.t;
}
const fs = async (p, o = {}) => fetch(FS + p, { ...o, headers: { Authorization: "Bearer " + await accessToken(), "Content-Type": "application/json" } });
const val = f => !f ? undefined : "stringValue" in f ? f.stringValue : "integerValue" in f ? +f.integerValue : "doubleValue" in f ? f.doubleValue : "booleanValue" in f ? f.booleanValue : "nullValue" in f ? null : "timestampValue" in f ? Date.parse(f.timestampValue)
  : "arrayValue" in f ? (f.arrayValue.values || []).map(val) : "mapValue" in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, val(v)])) : undefined;
const obj = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
const enc = v => v === null || v === undefined ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
const flds = d => Object.fromEntries(Object.entries(d).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)]));
// create=true → hanya boleh jika dokumen belum ada. set → ganti seluruh dokumen. patch → hanya field yang disebut (updateMask).
const wCreate = (path, data) => ({ update: { name: `${ROOT}/${path}`, fields: flds(data) }, currentDocument: { exists: false } });
const wSet = (path, data) => ({ update: { name: `${ROOT}/${path}`, fields: flds(data) } });
const wPatch = (path, data) => ({ update: { name: `${ROOT}/${path}`, fields: flds(data) }, updateMask: { fieldPaths: Object.keys(data).filter(k => data[k] !== undefined) }, currentDocument: { exists: true } });
const wDel = path => ({ delete: `${ROOT}/${path}` });
class Err extends Error { constructor(c, m) { super(m); this.c = c; } }
const safe = p => { if (!/^[A-Za-z0-9_\-/]+$/.test(p)) throw new Err(400, "path tidak valid"); return p; };

// Query satu filter kesetaraan (tanpa indeks komposit). limit maks 500.
async function query(col, field, value, t, limit = 500) {
  const r = await fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: safe(col) }], where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: value } } }, limit }, ...(t ? { transaction: t } : {}) }) });
  const j = await r.json(); if (!r.ok) throw new Error("query " + r.status);
  return j.filter(x => x.document).map(x => ({ id: x.document.name.split("/").pop(), ...obj(x.document) }));
}
async function getMany(paths, t) {
  if (!paths.length) return {};
  const r = await fs(":batchGet", { method: "POST", body: JSON.stringify({ documents: paths.map(p => `${ROOT}/${safe(p)}`), ...(t ? { transaction: t } : {}) }) });
  const j = await r.json(); if (!r.ok) throw new Error("get " + r.status);
  const m = {}; j.forEach(x => { if (x.found) m[x.found.name.slice(ROOT.length + 1)] = obj(x.found); }); return m;
}
const get = async path => (await getMany([path]))[path] || null;
// Transaksi atomik; ABORTED (konflik) diulang. fn(get, writes, query) → hasil. Tidak ada writes → rollback.
async function tx(fn) {
  for (let i = 0; i < 6; i++) {
    const b = await fs(":beginTransaction", { method: "POST", body: "{}" }); if (!b.ok) throw new Error("begin " + b.status);
    const t = (await b.json()).transaction, writes = [];
    const res = await fn(p => getMany(Array.isArray(p) ? p : [p], t).then(m => Array.isArray(p) ? m : m[p] || null), writes, (c, f, v) => query(c, f, v, t));
    if (!writes.length) { await fs(":rollback", { method: "POST", body: JSON.stringify({ transaction: t }) }); return res; }
    const r = await fs(":commit", { method: "POST", body: JSON.stringify({ transaction: t, writes }) });
    if (r.ok) return res;
    const j = await r.json(), st = j.error && j.error.status;
    if (st === "ABORTED") { await new Promise(s => setTimeout(s, 80 * (i + 1))); continue; }
    if (st === "ALREADY_EXISTS") throw new Err(409, "data sudah ada");
    if (st === "NOT_FOUND") throw new Err(404, "data tidak ditemukan");
    throw new Error("commit " + r.status + " " + JSON.stringify(j).slice(0, 200));
  }
  throw new Err(503, "Server sibuk, coba lagi.");
}
// Penulisan tunggal tanpa transaksi (best-effort log, dsb.)
async function commit(writes) { if (!writes.length) return; const r = await fs(":commit", { method: "POST", body: JSON.stringify({ writes }) }); if (!r.ok) { const j = await r.json().catch(() => ({})); if (j.error && j.error.status === "ALREADY_EXISTS") throw new Err(409, "data sudah ada"); throw new Error("commit " + r.status); } }
module.exports = { PID, API_KEY, ROOT, accessToken, fs, obj, enc, wCreate, wSet, wPatch, wDel, Err, query, getMany, get, tx, commit };
