// Akses Firestore via REST dengan service account (env FIREBASE_SERVICE_ACCOUNT, sama seperti points.js/push.js). Hanya dipakai backend.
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
  const j = await r.json(); if (!r.ok) throw new Error("oauth");
  cache = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return cache.t;
}
const call = async (p, o = {}) => fetch(FS + p, { ...o, headers: { Authorization: "Bearer " + await accessToken(), "Content-Type": "application/json" } });
const val = f => !f ? undefined : "stringValue" in f ? f.stringValue : "integerValue" in f ? +f.integerValue : "doubleValue" in f ? f.doubleValue : "booleanValue" in f ? f.booleanValue : "nullValue" in f ? null : "timestampValue" in f ? Date.parse(f.timestampValue)
  : "arrayValue" in f ? (f.arrayValue.values || []).map(val) : "mapValue" in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, val(v)])) : undefined;
const obj = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
const enc = v => v === null || v === undefined ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
const fields = d => Object.fromEntries(Object.entries(d).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)]));
const safePath = p => { if (!/^[A-Za-z0-9_\-/]+$/.test(p)) throw new Error("path"); return p; };
module.exports = {
  API_KEY, PID,
  async get(path) { const r = await call("/" + safePath(path)); if (r.status === 404) return null; if (!r.ok) throw new Error("fs get " + r.status); return obj(await r.json()); },
  async set(path, data) { const r = await fetch(`https://firestore.googleapis.com/v1/${ROOT}/${safePath(path)}`, { method: "PATCH", headers: { Authorization: "Bearer " + await accessToken(), "Content-Type": "application/json" }, body: JSON.stringify({ fields: fields(data) }) }); if (!r.ok) throw new Error("fs set " + r.status); },
  // create-only: false bila dokumen sudah ada (dipakai untuk snapshot prediksi yang TIDAK boleh berubah)
  async create(path, data) {
    const parts = safePath(path).split("/"), id = parts.pop(), parent = parts.join("/");
    const r = await call("/" + parent + "?documentId=" + encodeURIComponent(id), { method: "POST", body: JSON.stringify({ fields: fields(data) }) });
    if (r.status === 409) return false; if (!r.ok) throw new Error("fs create " + r.status); return true;
  },
  async list(col, limit = 300) { const r = await call("/" + safePath(col) + "?pageSize=" + limit); if (r.status === 404) return []; if (!r.ok) throw new Error("fs list " + r.status); const j = await r.json(); return (j.documents || []).map(obj); },
  lookupKey: API_KEY,
};
