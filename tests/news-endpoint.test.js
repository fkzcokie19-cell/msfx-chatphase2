// Tes endpoint /.netlify/functions/news (handler asli) dengan fetch & Firestore TIRUAN. Membuktikan: keputusan akses per role/audiens, member tanpa izin tidak memperoleh data News,
// dan setiap kegagalan menghasilkan log diagnostik yang jelas TANPA membocorkan ID token / kredensial. Jalankan: node tests/news-endpoint.test.js
"use strict";
const assert = require("assert"), path = require("path");
const SECRET_TOKEN = "SECRET-ID-TOKEN-xyz", SA = JSON.stringify({ client_email: "x@y", private_key: "PRIVATE-KEY-SECRET" });
let pass = 0, fail = 0; const T = async (n, f) => { try { await f(); pass++; console.log("  ✔", n); } catch (e) { fail++; console.log("  ✘", n, "\n     ", e.message); } };
const world = { users: {}, profiles: {}, cfg: null, lookupStatus: 200, fsThrow: false };
const db = require("../netlify/lib/fsrest");
db.get = async p => { if (world.fsThrow) throw new Error("fs get 500"); if (p === "appConfig/aiNews") return world.cfg; if (p.startsWith("profiles/")) return world.profiles[p.slice(9)] || null; return null; };
db.set = async () => {}; db.create = async () => true; db.list = async () => [];
global.fetch = async (url, o) => {
  if (String(url).includes("identitytoolkit")) { const t = JSON.parse(o.body).idToken, u = world.users[t]; return { ok: world.lookupStatus === 200, status: world.lookupStatus, json: async () => world.lookupStatus === 200 ? { users: u ? [u] : [] } : { error: { message: "API key not valid" } } }; }
  throw new Error("fetch tak terduga: " + url);
};
const { handler } = require("../netlify/functions/_impl/news");
const logs = []; const cw = console.warn, ce = console.error; console.warn = (...a) => logs.push(a.join(" ")); console.error = (...a) => logs.push(a.join(" "));
const call = async (action, tok = SECRET_TOKEN, extra = {}) => { const r = await handler({ httpMethod: "POST", headers: tok ? { authorization: "Bearer " + tok } : {}, body: JSON.stringify({ action, ...extra }) }); return { s: r.statusCode, b: JSON.parse(r.body) }; };
const as = (role, o = {}) => { world.users[SECRET_TOKEN] = { localId: "uid123456789", emailVerified: o.ev !== false }; world.profiles["uid123456789"] = role === null ? null : { role, status: o.status || "active" }; };
const setCfg = a => { world.cfg = a ? { audience: a } : null; };
(async () => {
  console.log("AKSES PER ROLE x AUDIENS (access)");
  for (const [role, aud, al, ad] of [["FOUNDER", "off", false, true], ["ADMIN", "off", false, true], ["FOUNDER", "internal", true, true], ["ADMIN", "internal", true, true], ["MEMBER", "internal", false, false], ["VIP", "internal", false, false], ["MODERATOR", "internal", false, false],
    ["VIP", "vip", true, false], ["MEMBER", "vip", false, false], ["MEMBER", "all", true, false], ["MEMBER", "off", false, false], ["VIP", "off", false, false]])
    await T(`${role} + audiens ${aud} -> allowed=${al}, admin=${ad}`, async () => { as(role); setCfg(aud); const r = await call("access"); assert.equal(r.s, 200); assert.equal(r.b.allowed, al); assert.equal(r.b.admin, ad); assert.ok(r.b.why); });
  await T("dokumen audiens belum ada -> default internal (Founder/Admin ya, member tidak)", async () => { setCfg(null); as("FOUNDER"); assert.equal((await call("access")).b.allowed, true); as("MEMBER"); assert.equal((await call("access")).b.allowed, false); });
  await T("role huruf kecil/variasi TIDAK diberi hak (sama dengan Firestore Rules); why menjelaskan", async () => { setCfg("internal"); as("founder"); const r = await call("access"); assert.equal(r.b.admin, false); assert.equal(r.b.allowed, false); assert.equal(r.b.why, "role_not_permitted"); assert.equal(r.b.role, "founder"); });
  await T("alasan penolakan: audience_off vs role_not_permitted vs account_inactive", async () => { setCfg("off"); as("MEMBER"); assert.equal((await call("access")).b.why, "audience_off"); setCfg("internal"); assert.equal((await call("access")).b.why, "role_not_permitted"); as("ADMIN", { status: "banned" }); assert.equal((await call("access")).b.why, "account_inactive"); });
  console.log("MEMBER TANPA IZIN TIDAK MENDAPAT DATA NEWS");
  for (const [role, aud] of [["MEMBER", "internal"], ["VIP", "internal"], ["MEMBER", "off"], ["MEMBER", "vip"], ["MODERATOR", "internal"]])
    await T(`dashboard ${role} + audiens ${aud} -> 403 tanpa data`, async () => { as(role); setCfg(aud); const r = await call("dashboard"); assert.equal(r.s, 403); assert.deepEqual(Object.keys(r.b), ["error"]); });
  await T("member tidak bisa setflag/refresh/demo", async () => { as("MEMBER"); setCfg("all"); assert.equal((await call("setflag", SECRET_TOKEN, { audience: "all" })).s, 403); assert.equal((await call("refresh")).s, 403); assert.equal((await call("dashboard", SECRET_TOKEN, { demo: true })).s, 403); });
  await T("Founder pada audiens off: access ok (bisa mengatur), dashboard 403 'fitur dinonaktifkan'", async () => { as("FOUNDER"); setCfg("off"); assert.equal((await call("access")).b.admin, true); const d = await call("dashboard"); assert.equal(d.s, 403); assert.equal(d.b.error, "fitur dinonaktifkan"); });
  console.log("DIAGNOSIS KEGAGALAN (log aman)");
  const last = () => logs[logs.length - 1] || "";
  await T("tanpa token -> 401 + log no_token", async () => { logs.length = 0; const r = await call("access", ""); assert.equal(r.s, 401); assert.ok(last().includes("no_token")); });
  await T("lookup Firebase gagal (mis. API key ditolak) -> 401 + log token_lookup_failed + status HTTP", async () => { logs.length = 0; world.lookupStatus = 400; const r = await call("access"); world.lookupStatus = 200; assert.equal(r.s, 401); assert.ok(last().includes("token_lookup_failed") && last().includes('"http":400')); });
  await T("token tak dikenal -> 401 token_lookup_failed", async () => { logs.length = 0; const r = await call("access", "token-lain"); assert.equal(r.s, 401); assert.ok(last().includes("token_lookup_failed")); });
  await T("email belum terverifikasi -> 401 dengan pesan berbeda + log email_not_verified", async () => { logs.length = 0; as("FOUNDER", { ev: false }); const r = await call("access"); assert.equal(r.s, 401); assert.match(r.b.error, /terverifikasi/); assert.ok(last().includes("email_not_verified")); });
  await T("profil tanpa role -> log profile_without_role, member biasa tidak berhak", async () => { logs.length = 0; as(null); setCfg("internal"); const r = await call("access"); assert.equal(r.b.allowed, false); assert.ok(logs.some(l => l.includes("profile_without_role"))); });
  await T("Firestore/service account gagal -> 500 'server error' + log penyebab", async () => { logs.length = 0; as("FOUNDER"); world.fsThrow = true; const r = await call("access"); world.fsThrow = false; assert.equal(r.s, 500); assert.ok(logs.some(l => l.startsWith("news ") && l.includes("fs get"))); });
  await T("GET ditolak 405; action tak dikenal 400", async () => { assert.equal((await handler({ httpMethod: "GET", headers: {} })).statusCode, 405); as("FOUNDER"); assert.equal((await call("hasOwnProperty")).s, 400); });
  await T("TIDAK ada log yang memuat ID token, private key, atau service account", async () => { const all = logs.join("\n") + JSON.stringify(logs); assert.ok(!all.includes(SECRET_TOKEN) && !all.includes("PRIVATE-KEY") && !all.includes(SA)); });
  console.warn = cw; console.error = ce; console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); process.exit(fail ? 1 : 0);
})();
