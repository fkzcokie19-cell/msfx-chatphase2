// Lingkungan uji backend Store: memakai Firestore REST TIRUAN (tests/helpers/gc-env.js) + tambahan yang dibutuhkan store.js: :runQuery (tanpa filter & filter kesetaraan string).
// Kode backend yang diuji adalah kode ASLI (netlify/functions/_impl/store.js). BUKAN Firestore sungguhan dan TIDAK menguji Security Rules.
"use strict";
const path = require("path");
const env = require("./gc-env");
const BASE = "https://firestore.googleapis.com/v1/" + env.ROOT;
const real = global.fetch, J = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
global.fetch = async (url, o = {}) => {
  if (typeof url === "string" && url.startsWith(BASE) && url.slice(BASE.length) === ":runQuery") {
    env.stats.calls++;
    if (env.fault.hang) return new Promise(() => {});
    if (env.fault.quota) return J(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED" } });
    const sq = JSON.parse(o.body).structuredQuery, col = sq.from[0].collectionId, f = sq.where && sq.where.fieldFilter, lim = sq.limit || 1e9, ob = sq.orderBy && sq.orderBy[0], out = [];
    // Firestore sungguhan mengembalikan hasil terurut menurut NAMA dokumen (menaik) bila tanpa orderBy; tiruan harus sama (Stage 3 memakai urutan ini: id pesanan = waktu terbalik).
    // Stage 4: filter EQUAL (nilai apa pun), LESS_THAN_OR_EQUAL (angka), dan orderBy menaik pada field yang sama. Dokumen TANPA field itu tidak ikut (seperti Firestore sungguhan).
    const num = v => v && (v.integerValue !== undefined ? +v.integerValue : v.doubleValue !== undefined ? v.doubleValue : v.timestampValue !== undefined ? Date.parse(v.timestampValue) : NaN);
    const names = [...env.DB.keys()].sort(), hit = [];
    for (const n of names) {
      const d = env.DB.get(n), rel = n.slice(env.ROOT.length + 1).split("/"); if (rel[0] !== col || rel.length !== 2) continue;
      if (f) {
        const v = d.fields[f.field.fieldPath]; if (!v) continue;
        if (f.op === "LESS_THAN_OR_EQUAL") { const a = num(v), b = num(f.value); if (!(a <= b)) continue; }
        else if (f.op === "EQUAL" || !f.op) { if (JSON.stringify(v) !== JSON.stringify(f.value)) continue; }
        else throw new Error("op tak didukung tiruan: " + f.op);
      } else if (ob && !d.fields[ob.field.fieldPath]) continue;
      hit.push({ n, d });
    }
    if (ob) hit.sort((a, b) => (num(a.d.fields[ob.field.fieldPath]) - num(b.d.fields[ob.field.fieldPath])) * (ob.direction === "DESCENDING" ? -1 : 1) || (a.n < b.n ? -1 : 1));
    for (const h of hit) { out.push({ document: { name: h.n, fields: h.d.fields } }); if (out.length >= lim) break; }
    env.stats.reads += Math.max(1, out.length);
    return J(200, out.length ? out : [{ readTime: "x" }]);
  }
  return real(url, o);
};
const priorEnv = {};
// loadFrom(root, vars): memuat handler store.js dari pohon proyek LAIN (mis. baseline v46) ke proses & DB tiruan yang sama — dipakai uji pesanan lama v46 dan uji rollback v47 -> v46.
function loadFrom(root, vars = {}) {
  for (const k of Object.keys(vars)) { if (!(k in priorEnv)) priorEnv[k] = process.env[k]; if (vars[k] === null) delete process.env[k]; else process.env[k] = vars[k]; }
  for (const k of Object.keys(require.cache)) if (k.includes(path.join("netlify", "functions")) || k.includes(path.join("netlify", "lib"))) delete require.cache[k];
  return require(path.join(root, "netlify", "functions", "_impl", "store.js"));
}
const load = vars => loadFrom(path.join(__dirname, "..", ".."), vars);
module.exports = Object.assign({}, env, { load, loadFrom });
