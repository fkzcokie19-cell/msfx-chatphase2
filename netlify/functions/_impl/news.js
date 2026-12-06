// MSFX AI News Predictor — API (Netlify Function). Rahasia hanya dari env. Akses diperiksa di SERVER: token Firebase + email terverifikasi + role dari Firestore + flag appConfig/aiNews.
// ENV (semua opsional kecuali FIREBASE_SERVICE_ACCOUNT): CALENDAR_URL [CALENDAR_URL_2, CALENDAR_KEY, CALENDAR_SOURCE] · BLS_API_KEY · FRED_API_KEY · TWELVEDATA_KEY
const db = require("../../lib/fsrest"), { makeApi } = require("../../lib/news-core");
const api = makeApi({ db });
// v40: log diagnostik AMAN (tanpa token/password/service-account/email): hanya kode alasan + status HTTP + uid terpotong.
const dlog = (reason, o = {}) => console.warn("news-diag", JSON.stringify({ reason, ...o }));
exports.handler = async event => {
  const out = (c, o) => ({ statusCode: c, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(o) });
  try {
    if (event.httpMethod !== "POST") return out(405, { error: "POST only" });
    const idt = ((event.headers || {}).authorization || "").replace(/^Bearer /, ""); if (!idt) { dlog("no_token"); return out(401, { error: "no token" }); }
    const b = JSON.parse(event.body || "{}"); if (!Object.prototype.hasOwnProperty.call(api.actions, b.action)) return out(400, { error: "bad request" });
    const lk = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${db.API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) });
    const us = ((await lk.json()).users || [])[0];
    if (!lk.ok || !us) { dlog("token_lookup_failed", { http: lk.status, action: b.action }); return out(401, { error: "invalid token" }); }
    if (!us.emailVerified) { dlog("email_not_verified", { uid: String(us.localId).slice(0, 6), action: b.action }); return out(401, { error: "email belum terverifikasi" }); }
    const prof = (await db.get("profiles/" + us.localId)) || {};          // role dari Firestore, bukan dari klien
    if (!prof.role) dlog("profile_without_role", { uid: String(us.localId).slice(0, 6), found: !!Object.keys(prof).length });
    return out(200, await api.actions[b.action]({ uid: us.localId, role: prof.role, status: prof.status }, b));
  } catch (e) { return e && e.c ? out(e.c, { error: e.message }) : (console.error("news", e && e.message), out(500, { error: "server error" })); }
};
