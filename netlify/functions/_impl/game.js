// MSFX GAME CENTER (Tahap 4) — backend tepercaya: sesi game, validasi hasil, XP resmi, progres, leaderboard.
// SATU-SATUNYA jalur tulis untuk koleksi gc* (Firestore Rules menolak semua tulis dari klien). Mengikuti konvensi proyek (points.js / recruit.js):
// POST + JSON {action, ...}, Authorization: Bearer <Firebase ID token>, identitas diverifikasi ke Google (identitytoolkit) — TIDAK ada sistem auth kedua.
// Tidak ada env baru yang WAJIB: memakai FIREBASE_SERVICE_ACCOUNT yang sudah ada. Opsional: GC_SESSION_SECRET (kunci segel sesi), GC_OFFICIAL=0 (sakelar mati).
"use strict";
const crypto = require("crypto");
const X = require("../../lib/fsx.js"), SL = require("../../lib/gc-seal.js"), RU = require("../../lib/gc-rules.js"), ST = require("../../lib/gc-store.js"), QU = require("../../lib/gc-quests.js"), { GAMES } = require("../../lib/gc-games.js");
const { GcErr } = SL;

const ADMINS = ["FOUNDER", "ADMIN"], MAX_BODY = 112000, SMALL_BODY = 2500, SKEW = 60e3;
const ACTIONS = ["session", "submit", "results", "progress", "board", "claim", "adminVoid"];
const OFF = new Set(["0", "off", "false", "no"]);

/* ---------- penahan laju DALAM MEMORI (lapisan pertama saja; per instance — BUKAN satu-satunya pelindung) ---------- */
// Pelindung bersama untuk tulis ada di Firestore (gcRate, atomik). Memori dipakai agar banjir permintaan tidak sampai ke Firestore (hemat kuota).
const hits = new Map(), blocked = new Map(), lastSess = new Map();
function lim(key, max, ms, now) {
  const b = blocked.get(key); if (b && b > now) return false;
  let h = hits.get(key); if (!h || h.r <= now) { h = { n: 0, r: now + ms }; hits.set(key, h); }
  if (++h.n > max) { blocked.set(key, h.r); return false; }
  if (hits.size > 8000) { for (const [k, v] of hits) if (v.r <= now) hits.delete(k); if (hits.size > 8000) hits.clear(); }
  return true;
}
const SOFT = { session: [8, 60e3], submit: [10, 60e3], results: [30, 60e3], progress: [30, 60e3], board: [30, 60e3], claim: [12, 60e3], adminVoid: [20, 60e3] };

/* ---------- cache baca (hemat kuota baca Firestore) ---------- */
const profC = new Map(), progC = new Map(), boardC = new Map(), resolved = new Map();
const cached = (m, k, ttl, now) => { const v = m.get(k); return v && v.t + ttl > now ? v.v : undefined; };
const put = (m, k, v, now, cap = 3000) => { if (m.size > cap) m.clear(); m.set(k, { t: now, v }); };

const J = (c, o, h) => ({ statusCode: c, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, h || {}), body: JSON.stringify(o) });
const E = (c, code, m) => new GcErr(c, code, m);
const h8 = uid => crypto.createHash("sha256").update(String(uid)).digest("hex").slice(0, 8);
const flag = () => !OFF.has(String(process.env.GC_OFFICIAL || "").trim().toLowerCase());

/* ---------- identitas: ID token Firebase diverifikasi ke Google ---------- */
function peek(tok) {   // penyaring kasar SEBELUM memanggil Google (bukan dasar kepercayaan): buang sampah/kedaluwarsa/anonim tanpa biaya jaringan
  if (typeof tok !== "string" || tok.length < 100 || tok.length > 4096) return null;
  const p = tok.split("."); if (p.length !== 3 || !p.every(x => /^[A-Za-z0-9_-]+$/.test(x))) return null;
  try { return JSON.parse(Buffer.from(p[1], "base64url").toString("utf8")); } catch { return null; }
}
async function who(event, now) {
  const hd = event.headers || {}, idt = String(hd.authorization || hd.Authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!idt) throw E(401, "no_token", "Masuk dulu.");
  const b = peek(idt); if (!b) throw E(401, "invalid_token", "Sesi login tidak valid. Masuk ulang.");
  if (!(b.exp * 1000 > now - SKEW)) throw E(401, "token_expired", "Sesi login kedaluwarsa. Masuk ulang.");
  if (b.aud !== X.PID || b.iss !== "https://securetoken.google.com/" + X.PID) throw E(401, "invalid_token", "Sesi login tidak valid. Masuk ulang.");
  if (b.firebase && b.firebase.sign_in_provider === "anonymous") throw E(401, "anonymous", "Akun anonim tidak diizinkan.");
  let lk, j;
  try { lk = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${X.API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) }); j = await lk.json(); }
  catch { throw Object.assign(E(503, "auth_unavailable", "Verifikasi login sementara tidak tersedia. Coba lagi."), { stage: "lookup_net" }); }
  if (lk.status >= 500 || lk.status === 429) throw Object.assign(E(503, "auth_unavailable", "Verifikasi login sementara tidak tersedia. Coba lagi."), { stage: "lookup_" + lk.status });
  const us = lk.ok && j && Array.isArray(j.users) ? j.users[0] : null;
  if (!us || !us.localId) throw E(401, "invalid_token", "Sesi login tidak valid. Masuk ulang.");
  if (us.disabled) throw E(403, "account_disabled", "Akun dinonaktifkan.");
  if (!us.emailVerified) throw E(401, "email_unverified", "Email belum terverifikasi.");
  return { uid: us.localId };
}
async function member(uid, now, fresh) {   // peran/status dari Firestore (sumber tepercaya), BUKAN dari klien
  let p = fresh ? undefined : cached(profC, uid, 120e3, now);
  if (p === undefined) { p = (await ST.db(() => X.get(`profiles/${uid}`))) || null; put(profC, uid, p, now); }
  if (!p || p.status !== "active") throw E(403, "not_active", "Akun belum aktif.");
  return { uid, role: p.role || "", status: p.status, name: String(p.name || "Member").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 30) || "Member" };
}

const rid = (v, label) => { if (typeof v !== "string" || !SL.SID_RE.test(v)) throw E(400, "bad_input", label + " tidak valid."); return v; };
const lvInfo = xp => ({ xp, level: RU.levelOf(xp), levelXp: xp % RU.LEVEL_XP, levelSize: RU.LEVEL_XP });
const COARSE = { reason: "verification_failed", message: "Hasil tidak dapat diverifikasi server, jadi TIDAK dihitung sebagai skor resmi dan tidak memberi XP." };

/* ---------- aksi ---------- */
const A = {
  // A+B: buat sesi & kirim tantangan (tanpa kunci jawaban). Sesi = token tersegel; tidak ada tulis dokumen sesi di sini.
  async session(u, b, ctx) {
    const game = b.game; if (typeof game !== "string" || !RU.GAMES.includes(game)) throw E(400, "bad_game", "Game tidak dikenal.");
    const now = ctx.now, last = lastSess.get(u.uid) || 0;
    if (now - last < RU.LIMIT.minGapMs) throw E(429, "rate_limited", "Terlalu cepat. Tunggu beberapa detik.");
    lastSess.set(u.uid, now); if (lastSess.size > 5000) lastSess.clear();
    const c = await ST.bumpSession(u.uid, game, now);       // penghitung ATOMIK bersama (semua instance)
    if (c.h > RU.LIMIT.sessHour) { blocked.set("ses:" + u.uid, now + 10 * 60e3); throw E(429, "rate_limited", "Batas pembuatan sesi tercapai. Coba lagi nanti."); }
    if (c.d > RU.LIMIT.sessDay) { blocked.set("ses:" + u.uid, now + 10 * 60e3); throw E(429, "rate_limited", "Batas pembuatan sesi hari ini tercapai. Coba lagi besok."); }
    if (c.hg > RU.LIMIT.sessHourGame) { blocked.set("ses:" + u.uid + ":" + game, now + 10 * 60e3); throw E(429, "rate_limited", "Batas pembuatan sesi untuk game ini tercapai. Coba lagi nanti."); }
    const { pub, sec } = GAMES[game].create(), sid = SL.newSid(game), exp = now + RU.TTL_MS[game];
    const token = SL.seal({ v: 1, sid, u: u.uid, g: game, i: now, x: exp, d: sec }, u.uid);
    return { sid, token, game, iat: now, exp, now, challenge: pub, rules: { dailyXpCap: RU.DAILY.xpCap, dailyPlays: RU.DAILY.plays[game], method: game === "gold" ? "replay" : game === "rush" ? "replay-log" : "server-key" } };
  },

  // C: serahkan hasil untuk divalidasi. Idempoten: sesi hanya diproses sekali; kirim ulang mengembalikan hasil yang sama tanpa XP ganda.
  async submit(u, b, ctx) {
    const s = SL.open(b.token, u.uid);                       // 404 untuk token palsu/rusak/milik member lain
    if (!SL.SID_RE.test(s.sid) || !GAMES[s.g] || !Number.isInteger(s.i) || !Number.isInteger(s.x) || !s.d || typeof s.d !== "object") throw E(404, "session_not_found", "Sesi tidak ditemukan.");
    if (ctx.raw.length > GAMES[s.g].maxBody) throw E(413, "too_large", "Data terlalu besar.");
    const now = ctx.now, prior = cached(resolved, s.sid, 10 * 60e3, now);
    if (prior && prior.uid === u.uid) return Object.assign({}, prior.out, { dup: true });
    const elapsed = Math.max(0, now - s.i), expired = now > s.x, game = s.g;
    const sub = b.result; if (!expired && (sub === null || typeof sub !== "object" || Array.isArray(sub))) throw E(400, "bad_input", "Hasil tidak ada atau bentuknya tidak valid.");
    const res = expired ? { status: "unverified", rc: "expired" } : GAMES[game].verify(s.d, sub, { elapsed, now });
    const inp = res.status === "verified" && game === "quiz" ? { ac: sub.a.map(x => x[0]), at: sub.a.map(x => x[1]) } : res.status === "verified" && game === "mkt" ? { choice: sub.choice || "" } : {};
    const o = await ST.commitResult({ uid: u.uid, name: ctx.user.name, sid: s.sid, game, iat: s.i, now, elapsed, expired, res, inp });
    progC.delete(u.uid); boardC.clear();
    let out;
    if (o.dup) {
      const d = o.sess; out = { sid: s.sid, game, dup: true, status: d.st === "verified" ? "verified" : "unverified" };
      if (d.st === "verified") {
        out.score = d.score; out.trust = d.trust; out.method = d.method; out.xp = { granted: d.xp || 0, state: d.xpState || "none" };
        if (game === "quiz" && d.inp && Array.isArray(d.inp.ac)) { const r2 = GAMES.quiz.verify(s.d, { a: d.inp.ac.map((c, i) => [c, d.inp.at[i]]) }, { elapsed: d.el || 1e9 }); if (r2.status === "verified") out.review = r2.review; }
        if (game === "mkt" && d.inp) { const r2 = GAMES.mkt.verify(s.d, { choice: d.inp.choice || null }, { elapsed: d.el || 1e9 }); if (r2.status === "verified") out.review = r2.review; }
      } else Object.assign(out, COARSE);
    } else if (o.status === "verified") {
      out = { sid: s.sid, game, dup: false, status: "verified", score: res.score, trust: res.trust, method: res.method, stats: res.stats, xp: o.xp, quests: o.quests };
      if (res.review) out.review = res.review;
    } else out = Object.assign({ sid: s.sid, game, dup: false, status: "unverified", xp: { granted: 0, state: "none" } }, COARSE);
    if (out.status === "unverified") ctx.log.rc = (o.sess && o.sess.rc) || o.rc || res.rc;
    put(resolved, s.sid, { uid: u.uid, out }, now);
    return out;
  },

  // D: hasil resmi milik sendiri (satu hasil, atau daftar terbaru dari profil progres)
  async results(u, b, ctx) {
    if (b.sid !== undefined && b.sid !== null) {
      const sid = rid(b.sid, "sid"), r = await ST.getResult(sid);
      if (!r || r.uid !== u.uid) throw E(404, "not_found", "Hasil tidak ditemukan.");     // milik orang lain = sama seperti tidak ada
      return { result: { sid, game: r.game, score: r.score, stats: r.stats, trust: r.trust, method: r.method, xp: r.xp, claim: r.claim && r.claim.state, at: r.at } };
    }
    const p = await progress(u, ctx.now);
    return { results: (p.recent || []).map(x => ({ sid: x.sid, game: x.g, score: x.s, xp: x.xp, at: x.at, trust: x.tr, voided: !!x.voided })) };
  },

  // E: profil progres milik sendiri: XP/level, rekor per game, kuota hari ini, misi harian & achievement (status dihitung server dari penghitung tersimpan)
  async progress(u, b, ctx) {
    const p = await progress(u, ctx.now), keys = RU.periodKeys(ctx.now), d = p.d && p.d.k === keys.day ? p.d : { xp: 0, n: {} };
    const games = {}; for (const g of RU.GAMES) { const t = p.tot && p.tot[g]; if (t) games[g] = { n: t.n || 0, best: t.best || 0, last: t.last || 0 }; }   // tanpa `bs` (id internal)
    return { progress: Object.assign(lvInfo(p.xp || 0), { games, today: { xp: d.xp || 0, bonus: QU.n0(d.bx), cap: RU.DAILY.xpCap, plays: d.n || {}, playCaps: RU.DAILY.plays },
      missions: QU.missionsView(p, ctx.now), missionsResetAt: QU.nextReset(ctx.now), achievements: QU.achievementsView(p), updatedAt: p.upd || 0 }) };
  },

  // G (Tahap 5): klaim hadiah XP misi harian / achievement. Syarat dicek ulang di server; idempoten (klaim ulang -> dup:true, XP tidak bertambah).
  async claim(u, b, ctx) {
    const kind = b.kind, id = b.id;
    if (!QU.KINDS.includes(kind) || typeof id !== "string" || !/^[a-z_]{1,32}$/.test(id)) throw E(400, "bad_input", "Hadiah tidak dikenal.");
    const o = await ST.claimReward({ uid: u.uid, name: u.name, kind, id, now: ctx.now });
    progC.delete(u.uid); boardC.clear();
    return { kind, id, dup: !!o.dup, claim: { xp: o.xp, state: "claimed" }, xp: { total: o.total, level: o.level } };
  },

  // F: leaderboard yang diizinkan (hanya hasil terverifikasi; tanpa uid orang lain)
  async board(u, b, ctx) {
    const name = b.board, per = b.period;
    if (typeof name !== "string" || !ST.BOARDS.includes(name) || !["day", "week", "all"].includes(per)) throw E(400, "bad_input", "Papan atau periode tidak valid.");
    const now = ctx.now; let doc = cached(boardC, name, 20e3, now);
    if (doc === undefined) { doc = (await ST.getBoard(name)) || null; put(boardC, name, doc, now, 20); }
    const keys = RU.periodKeys(now), cur = doc && doc[per], key = per === "all" ? "all" : keys[per];
    const list = cur && (per === "all" || cur.k === key) ? cur.e || [] : [];
    const entries = list.map((e, i) => ({ rank: i + 1, name: e.n, score: e.s, level: e.l || undefined, me: e.u === u.uid }));
    return { board: name, period: per, key, entries, me: entries.find(e => e.me) || null, updatedAt: (doc && doc.upd) || 0 };
  },

  // Admin: batalkan hasil (XP dikoreksi lewat ledger penyeimbang). Peran dari Firestore, bukan dari klien.
  async adminVoid(u, b, ctx) {
    const m = await member(u.uid, ctx.now, true);
    if (!ADMINS.includes(m.role)) throw E(403, "admin_only", "Hanya admin yang berwenang.");
    const sid = rid(b.sid, "sid"), reason = typeof b.reason === "string" ? b.reason.trim() : "";
    if (reason.length < 3 || reason.length > 200) throw E(400, "bad_input", "Alasan wajib diisi (3-200 karakter).");
    const r = await ST.voidResult({ uid: u.uid, role: m.role }, sid, reason, ctx.now);
    progC.clear(); boardC.clear(); resolved.clear();
    return r;
  }
};
async function progress(u, now) {
  let p = cached(progC, u.uid, 10e3, now);
  if (p === undefined) { p = (await ST.getProgress(u.uid)) || {}; put(progC, u.uid, p, now); }
  return p;
}

exports.handler = async event => {
  const t0 = Date.now(), ctx = { now: t0, log: {} }; let action = "", uid = "";
  const done = (c, o, h) => { if (action === "submit" || c >= 400 && c !== 401 && c !== 429) console.log(JSON.stringify({ t: "game", a: action, c, ms: Date.now() - t0, u: uid ? h8(uid) : "", rc: ctx.log.rc || (o && o.code) || "" })); return J(c, o, h); };
  try {
    if (event.httpMethod !== "POST") return done(405, { ok: false, code: "method_not_allowed", error: "POST only" }, { Allow: "POST" });
    if (!process.env.FIREBASE_SERVICE_ACCOUNT || !SL._secretSource()) return done(503, { ok: false, code: "not_configured", error: "Game resmi belum dikonfigurasi di server." });
    if (!flag()) return done(503, { ok: false, code: "disabled", error: "Game resmi sedang dinonaktifkan. Mode latihan tetap tersedia." });
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : String(event.body || "");
    if (raw.length > MAX_BODY) return done(413, { ok: false, code: "too_large", error: "Data terlalu besar." });
    const ip = String((event.headers && (event.headers["x-nf-client-connection-ip"] || event.headers["x-forwarded-for"])) || "unknown").split(",")[0].trim();
    if (!lim("ip:" + ip, 240, 60e3, t0)) return done(429, { ok: false, code: "rate_limited", error: "Terlalu banyak permintaan. Coba lagi sebentar." });
    let b; try { b = JSON.parse(raw || "{}"); } catch { return done(400, { ok: false, code: "bad_json", error: "Format permintaan tidak valid." }); }
    if (!b || typeof b !== "object" || Array.isArray(b) || typeof b.action !== "string" || !ACTIONS.includes(b.action)) return done(400, { ok: false, code: "bad_action", error: "Permintaan tidak valid." });
    action = b.action; if (action !== "submit" && raw.length > SMALL_BODY) return done(413, { ok: false, code: "too_large", error: "Data terlalu besar." });
    // Batas waktu server < batas Netlify (10 dtk): gagal dengan JSON yang jelas, bukan HTML 502. Sesi diproses sekali, jadi klien aman mengirim ulang.
    let tm; const dl = new Promise((_, rej) => { tm = setTimeout(() => rej(E(504, "timeout", "Server terlalu lama merespons. Coba lagi.")), +process.env.GC_DEADLINE_MS || 8500); });
    const run = async () => {
      const au = await who(event, t0); uid = au.uid;
      if (b.uid !== undefined && b.uid !== au.uid) throw E(403, "uid_mismatch", "Identitas tidak cocok.");       // UID dari klien tidak pernah dipercaya
      const [mx, ms] = SOFT[action]; if (!lim(action + ":" + au.uid, mx, ms, t0)) throw E(429, "rate_limited", "Terlalu cepat. Tunggu sebentar.");
      if (action === "session" && (blocked.get("ses:" + au.uid) > t0 || (typeof b.game === "string" && blocked.get("ses:" + au.uid + ":" + b.game) > t0))) throw E(429, "rate_limited", "Batas pembuatan sesi tercapai. Coba lagi nanti.");
      ctx.raw = raw; ctx.user = action === "adminVoid" ? au : await member(au.uid, t0);
      return A[action](Object.assign({}, au, ctx.user), b, ctx);
    };
    let res; try { res = await Promise.race([run(), dl]); } finally { clearTimeout(tm); }
    return done(200, Object.assign({ ok: true }, res));
  } catch (e) {
    if (e instanceof GcErr) return done(e.c, Object.assign({ ok: false, code: e.code, error: e.message }, /^[a-z]+(_\d{3}|_net)?$/.test(e.stage || "") ? { stage: e.stage } : {}), e.c === 429 ? { "Retry-After": "30" } : undefined);
    if (e instanceof X.Err) return done(e.c >= 500 ? 503 : e.c, { ok: false, code: e.c === 404 ? "not_found" : e.c === 409 ? "conflict" : "unavailable", error: e.c === 404 ? "Data tidak ditemukan." : e.c === 409 ? "Permintaan bentrok. Coba lagi." : "Layanan sibuk. Coba lagi." });
    console.error("[game] error", action, String(e && e.message).slice(0, 120));
    return done(500, { ok: false, code: "server_error", error: "Terjadi kesalahan server. Coba lagi." });
  }
};
exports._t = { reset() { [hits, blocked, lastSess, profC, progC, boardC, resolved].forEach(m => m.clear()); }, lim };
