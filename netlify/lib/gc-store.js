// MSFX GAME CENTER (Tahap 4) — akses Firestore khusus Game Center (hanya backend; service account). Memakai pola transaksi fsx.js (sama dengan recruit.js).
// Koleksi (semua awalan "gc", tidak menyentuh koleksi lama; XP TERPISAH dari pointWallets/pointLedger):
//   gcSessions/{sid}   catatan sesi yang sudah DISERAHKAN (create-only = penjaga "diproses satu kali"). Sesi belum diserahkan tidak disimpan (token tersegel).
//   gcResults/{sid}    hasil terverifikasi (skor hasil hitung-ulang server, statistik, status klaim XP). Tidak ada untuk hasil tidak terverifikasi.
//   gcProgress/{uid}   profil progres: XP, level, rekor per game, kuota harian, 20 hasil terakhir. (Tahap 5: + penghitung misi harian `dm`, achievement `c`/`acl`, bonus XP harian/mingguan `bx`.)
//   gcXpLedger/{id}    buku besar XP (create-only; id turunan dari sid -> klaim ganda mustahil). Sumber + referensi hasil.
//                      Tahap 5: hadiah misi/achievement memakai koleksi YANG SAMA dengan ID tetap (lihat gc-quests.ledgerId) -> TIDAK ada koleksi baru dan Rules tidak berubah.
//   gcBoards/{name}    leaderboard teragregasi (xp, gold, quiz, rush): 1 dokumen per papan -> 1 baca per pengambilan.
//   gcRate/{uid_hari}  penghitung laju atomik (increment), 1 dokumen per member per hari WIB (bukan per event).
"use strict";
const X = require("./fsx.js"), RU = require("./gc-rules.js"), QU = require("./gc-quests.js"), { GcErr } = require("./gc-seal.js");
const DAY = 86400e3;
const BOARDS = ["xp", "gold", "quiz", "rush"];

// Kegagalan database (kuota habis 429, jaringan, dll) -> 503 generik; Err/GcErr bawaan dibiarkan.
// `stage` = petunjuk diagnostik NON-rahasia untuk pemilik situs: tahap yang gagal + status HTTP Firestore (mis. "get_429" = baca ditolak kuota habis, "oauth_400" = kunci service account bermasalah).
// Hanya kata dari daftar putih + angka status; pesan galat mentah TIDAK pernah dikirim ke klien.
const stageOf = m => { m = String(m || ""); const k = /^(oauth|get|query|begin|commit|rate)\b/.exec(m); if (!k) return "other"; const s = /^\S+ (\d{3})\b/.exec(m); return k[1] + (s ? "_" + s[1] : ""); };
async function db(fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof GcErr || e instanceof X.Err) throw e;
    console.error("[game] db", String(e && e.message).slice(0, 80));
    const g = new GcErr(503, "db_unavailable", "Layanan hasil resmi sedang tidak tersedia. Coba lagi nanti."); g.stage = stageOf(e && e.message); throw g;
  }
}

/* ---------- penghitung laju bersama (atomik; 0 baca, 1 tulis) ---------- */
// Hanya SESI yang dihitung: setiap hasil resmi memerlukan satu sesi, sehingga pengiriman hasil otomatis terbatas oleh batas sesi
// (tidak ada tulis penghitung tambahan per pengiriman -> hemat kuota tulis Spark).
const rateWrite = (uid, game, now) => {
  const hh = RU.wibHour(now), path = `gcRate/${uid}_${RU.wibDay(now)}`;
  return { path, w: {
    update: { name: `${X.ROOT}/${path}`, fields: { uid: X.enc(uid), ttl: X.enc(new Date(now + RU.RATE_RETENTION_DAYS * DAY)) } }, updateMask: { fieldPaths: ["uid", "ttl"] },
    updateTransforms: ["s" + hh, "s" + hh + "_" + game, "sd"].map(f => ({ fieldPath: f, increment: { integerValue: "1" } })) } };
};
// Naikkan penghitung sesi dan kembalikan nilai BARU: {h: sesi jam ini, hg: sesi jam ini untuk game ini, d: sesi hari ini}
function bumpSession(uid, game, now) {
  return db(async () => {
    const r = await X.fs(":commit", { method: "POST", body: JSON.stringify({ writes: [rateWrite(uid, game, now).w] }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error("rate " + r.status);
    const tr = ((j.writeResults || [])[0] || {}).transformResults || [], n = i => +((tr[i] || {}).integerValue || 0);
    return { h: n(0), hg: n(1), d: n(2) };
  });
}

/* ---------- papan peringkat (fungsi murni) ---------- */
const freshBoard = () => ({ day: { k: "", e: [] }, week: { k: "", e: [] }, all: { e: [] } });
const sortE = e => e.sort((a, b) => b.s - a.s || a.t - b.t || (a.u < b.u ? -1 : a.u > b.u ? 1 : 0));
// entry: {u, n, t, r, l?, s: angka (mode "best") | {day, week, all} (mode "set")}. Mengembalikan {doc, changed}.
function boardApply(doc, entry, keys, mode) {
  const b = doc ? { day: doc.day || { k: "", e: [] }, week: doc.week || { k: "", e: [] }, all: doc.all || { e: [] } } : freshBoard(), out = {}; let changed = !doc;
  for (const per of ["day", "week", "all"]) {
    const k = per === "all" ? null : keys[per], reset = per !== "all" && b[per].k !== k;
    let e = reset ? [] : (b[per].e || []).slice(); if (reset) changed = true;
    const s = mode === "set" ? entry.s[per] : entry.s, i = e.findIndex(x => x.u === entry.u), row = { u: entry.u, n: entry.n, s, t: entry.t, r: entry.r }; if (entry.l) row.l = entry.l;
    if (mode === "set") { if (s > 0) { if (i >= 0) e[i] = row; else e.push(row); changed = true; } else if (i >= 0) { e.splice(i, 1); changed = true; } }
    else if (i < 0) { e.push(row); changed = true; } else if (s > e[i].s) { e[i] = row; changed = true; }
    e = sortE(e).slice(0, RU.BOARD_TOP); out[per] = per === "all" ? { e } : { k, e };
  }
  return { doc: Object.assign(out, { upd: entry.t }), changed };
}
const boardDrop = (doc, sid) => { // buang entri skor milik hasil yang dibatalkan (mode "best")
  let changed = false; const out = { upd: doc.upd };
  for (const per of ["day", "week", "all"]) { const cur = doc[per] || { e: [] }, e = (cur.e || []).filter(x => x.r !== sid); if (e.length !== (cur.e || []).length) changed = true; out[per] = per === "all" ? { e } : { k: cur.k, e }; }
  return { doc: out, changed };
};

// Skor papan XP per periode = XP permainan + bonus hadiah misi/achievement pada periode itu; "all" = total XP profil (konsisten dengan profil).
const xpScores = (d, wk, total) => ({ day: (d.xp || 0) + QU.n0(d.bx), week: (wk.xp || 0) + QU.n0(wk.bx), all: total });

/* ---------- serahkan hasil: SATU transaksi atomik, diproses tepat satu kali ---------- */
// p: { uid, name, sid, game, iat, now, elapsed, res (hasil verifikasi), inp (data ringan untuk membangun ulang tinjauan) }
async function commitResult(p) {
  const { uid, sid, game, now, res } = p, keys = RU.periodKeys(now), pS = `gcSessions/${sid}`, pP = `gcProgress/${uid}`;
  const run = () => X.tx(async (get, writes) => {
    const r = await get([pS]);
    if (r[pS]) return { dup: true, sess: r[pS] };
    if (p.expired) throw new GcErr(410, "session_expired", "Sesi kedaluwarsa. Hasil hanya tersimpan sebagai latihan lokal.");
    const ttl = new Date(now + RU.SESSION_RETENTION_DAYS * DAY);
    if (res.status !== "verified") {
      writes.push(X.wCreate(pS, { uid, game, iat: p.iat, sub: now, el: p.elapsed, st: "unverified", rc: res.rc, claimed: res.claimed || {}, xp: 0, v: 1, ttl }));
      return { dup: false, status: "unverified", rc: res.rc, xp: { granted: 0, state: "none" } };
    }
    const prog = (await get([pP]))[pP] || {}, d = prog.d && prog.d.k === keys.day ? prog.d : { k: keys.day, xp: 0, n: {} }, wk = prog.wk && prog.wk.k === keys.week ? prog.wk : { k: keys.week, xp: 0 };
    const played = (d.n && d.n[game]) || 0, raw = RU.xpFor(game, Object.assign({}, res.stats, { score: res.score }));
    let xp = 0, state = "none";
    if (raw > 0) { if (played >= RU.DAILY.plays[game] || d.xp >= RU.DAILY.xpCap) state = "capped"; else { xp = Math.min(raw, RU.DAILY.xpCap - d.xp); state = "granted"; } }
    // d.bx / wk.bx (bonus dari hadiah misi/achievement) dipertahankan: BUKAN bagian batas XP harian permainan (xpCap).
    const nd = Object.assign({}, d, { k: keys.day, xp: d.xp + xp, n: Object.assign({}, d.n, { [game]: played + 1 }) }), nw = Object.assign({}, wk, { k: keys.week, xp: wk.xp + xp });
    const g0 = (prog.tot && prog.tot[game]) || { n: 0, best: 0 }, better = res.score > (g0.best || 0);
    const tot = Object.assign({}, prog.tot, { [game]: { n: g0.n + 1, best: better ? res.score : (g0.best || 0), bs: better ? sid : (g0.bs || ""), last: now } });   // bs = hasil pemegang rekor (agar pembatalan admin bisa mengoreksi rekor)
    const total = (prog.xp || 0) + xp, lvl = RU.levelOf(total);
    const recent = [{ sid, g: game, s: res.score, xp, at: now, tr: res.trust }].concat(prog.recent || []).slice(0, RU.RECENT);
    // Misi harian & achievement: bertambah HANYA di sini (hasil terverifikasi, transaksi yang sama dengan skor/XP -> tidak ada hasil setengah tercatat).
    const ct = QU.contrib(game, res.score, res.stats), c = QU.addTo(prog.c, ct.life, 1);
    const dm0 = prog.dm && prog.dm.k === keys.day ? prog.dm : { k: keys.day, cl: {} }, dm = QU.addTo(dm0, ct.day, 1);
    const quests = QU.newlyDone(QU.snapshot(prog, now), QU.snapshot({ tot, c, dm, acl: prog.acl }, now));
    writes.push(
      X.wCreate(pS, { uid, game, iat: p.iat, sub: now, el: p.elapsed, st: "verified", rc: "", score: res.score, xp, xpState: state, method: res.method, trust: res.trust, inp: p.inp || {}, claimed: {}, v: 1, ttl }),
      X.wCreate(`gcResults/${sid}`, { uid, game, nm: p.name, score: res.score, stats: res.stats, trust: res.trust, method: res.method, xp, claim: { state, xp, ledger: xp > 0 ? "X" + sid : "" }, at: now, day: keys.day, v: 1, ttl: new Date(now + RU.RESULT_RETENTION_DAYS * DAY) }),
      X.wSet(pP, Object.assign({}, prog, { uid, xp: total, lvl, tot, d: nd, wk: nw, recent, c, dm, upd: now })));
    if (xp > 0) writes.push(X.wCreate(`gcXpLedger/X${sid}`, { uid, delta: xp, src: "game:" + game, ref: sid, balance: total, at: now, note: "Hasil resmi " + RU.NAMES[game] }));
    const names = []; if (xp > 0) names.push("xp"); if (res.score > 0 && BOARDS.includes(game)) names.push(game);
    const bd = names.length ? await get(names.map(n => `gcBoards/${n}`)) : {};
    for (const n of names) {
      const cur = bd[`gcBoards/${n}`] || null, base = { u: uid, n: p.name, t: now, r: sid };
      const ap = n === "xp" ? boardApply(cur, Object.assign(base, { l: lvl, s: xpScores(nd, nw, total) }), keys, "set") : boardApply(cur, Object.assign(base, { s: res.score }), keys, "best");
      if (ap.changed) writes.push(X.wSet(`gcBoards/${n}`, ap.doc));
    }
    return { dup: false, status: "verified", score: res.score, xp: { granted: xp, state, total, level: lvl, dayXp: nd.xp, dayCap: RU.DAILY.xpCap }, quests };
  });
  return db(async () => { try { return await run(); } catch (e) { if (e instanceof X.Err && e.c === 409) return run(); throw e; } });   // 409 = balapan: ulang & pasti jatuh ke jalur "dup"
}

/* ---------- klaim hadiah misi / achievement: SATU transaksi atomik, XP diberikan tepat satu kali ---------- */
// p: { uid, name, kind: "mission"|"achievement", id, now }. Penjaga klaim ganda = dokumen ledger ber-ID tetap (create-only):
//   misi: M<hariWIB>_<uid>_<idMisi>  ·  achievement: A_<uid>_<idAchievement>.
// Klik ganda / kirim ulang / respons hilang / dua perangkat sekaligus -> yang kedua membaca ledger yang sudah ada dan mendapat {dup:true} TANPA XP tambahan.
// Syarat selesai dihitung ulang dari penghitung tersimpan (bukan dari klien). Tidak menyentuh pointWallets/pointLedger/redemptions.
async function claimReward(p) {
  const { uid, kind, id, now } = p, keys = RU.periodKeys(now), pP = `gcProgress/${uid}`;
  if (!QU.stateOf(kind, id, {}, now)) throw new GcErr(400, "bad_input", "Hadiah tidak dikenal.");
  const lid = QU.ledgerId(kind, uid, id, keys.day), pL = `gcXpLedger/${lid}`;
  const run = () => X.tx(async (get, writes) => {
    const r = await get([pP, pL]), prog = r[pP] || {}, st = QU.stateOf(kind, id, prog, now);
    if (r[pL]) return { dup: true, xp: QU.n0(r[pL].delta), total: QU.n0(prog.xp), level: RU.levelOf(QU.n0(prog.xp)) };
    if (st.claimed) return { dup: true, xp: st.xp, total: QU.n0(prog.xp), level: RU.levelOf(QU.n0(prog.xp)) };   // penanda sudah ada -> tidak pernah memberi dua kali
    if (!st.done) throw new GcErr(409, "not_ready", "Syaratnya belum terpenuhi, jadi hadiah belum bisa diklaim.");
    const reward = st.xp, total = QU.n0(prog.xp) + reward, lvl = RU.levelOf(total);
    const d = prog.d && prog.d.k === keys.day ? prog.d : { k: keys.day, xp: 0, n: {} }, wk = prog.wk && prog.wk.k === keys.week ? prog.wk : { k: keys.week, xp: 0 };
    const nd = Object.assign({}, d, { bx: QU.n0(d.bx) + reward }), nw = Object.assign({}, wk, { bx: QU.n0(wk.bx) + reward });
    const mark = kind === "mission" ? { dm: Object.assign({}, prog.dm, { cl: Object.assign({}, prog.dm && prog.dm.cl, { [id]: now }) }) } : { acl: Object.assign({}, prog.acl, { [id]: now }) };
    writes.push(
      X.wSet(pP, Object.assign({}, prog, { uid, xp: total, lvl, d: nd, wk: nw, upd: now }, mark)),
      X.wCreate(pL, { uid, delta: reward, src: (kind === "mission" ? "mission:" : "ach:") + id, ref: kind === "mission" ? keys.day : id, balance: total, at: now, note: (kind === "mission" ? "Hadiah misi harian: " : "Hadiah achievement: ") + st.name }));
    const bd = (await get(["gcBoards/xp"]))["gcBoards/xp"] || null;
    const ap = boardApply(bd, { u: uid, n: p.name, t: now, r: lid, l: lvl, s: xpScores(nd, nw, total) }, keys, "set");
    if (ap.changed) writes.push(X.wSet("gcBoards/xp", ap.doc));
    return { dup: false, xp: reward, total, level: lvl };
  });
  return db(async () => { try { return await run(); } catch (e) { if (e instanceof X.Err && e.c === 409) return run(); throw e; } });   // 409 = balapan: ulang & pasti jatuh ke jalur "dup"
}

/* ---------- pembacaan ---------- */
const getProgress = uid => db(() => X.get(`gcProgress/${uid}`));
const getResult = sid => db(() => X.get(`gcResults/${sid}`));
const getBoard = name => db(() => X.get(`gcBoards/${name}`));

/* ---------- admin: batalkan hasil (XP dikoreksi lewat entri ledger penyeimbang; tidak ada yang dihapus) ---------- */
async function voidResult(admin, sid, reason, now) {
  const keys = RU.periodKeys(now);
  return db(() => X.tx(async (get, writes) => {
    const pR = `gcResults/${sid}`, r1 = await get([pR]), res = r1[pR];
    if (!res) throw new X.Err(404, "hasil tidak ditemukan");
    if (res.claim && res.claim.state === "voided") return { ok: true, dup: true, sid };
    const pP = `gcProgress/${res.uid}`, pV = `gcXpLedger/V${sid}`, game = res.game, g0 = (res.claim && res.claim.xp) || 0, names = (g0 > 0 ? ["xp"] : []).concat(BOARDS.includes(game) ? [game] : []);
    const r2 = await get([pP, pV].concat(names.map(n => `gcBoards/${n}`)));
    if (r2[pV]) return { ok: true, dup: true, sid };
    const prog = r2[pP] || { uid: res.uid, xp: 0, tot: {}, d: {}, wk: {}, recent: [] }, g = (res.claim && res.claim.xp) || 0, rk = { day: res.day, week: RU.weekKey(res.at) };
    const total = Math.max(0, (prog.xp || 0) - g), d = Object.assign({}, prog.d), wk = Object.assign({}, prog.wk);
    if (d.k === rk.day) d.xp = Math.max(0, (d.xp || 0) - g); if (wk.k === rk.week) wk.xp = Math.max(0, (wk.xp || 0) - g);
    const recent = (prog.recent || []).map(x => x.sid === sid ? Object.assign({}, x, { xp: 0, voided: true }) : x);
    // Tahap 5: hasil yang dibatalkan juga dicabut dari rekor, penghitung misi (hari yang sama) dan penghitung achievement. Hadiah yang SUDAH diklaim tidak ditarik (tercatat di ledger).
    const ct = QU.contrib(game, res.score, res.stats || {}), c = QU.addTo(prog.c, ct.life, -1), dm = prog.dm && prog.dm.k === res.day ? QU.addTo(prog.dm, ct.day, -1) : prog.dm;
    const t0 = prog.tot && prog.tot[game];
    let tot = prog.tot;
    if (t0) {
      const t1 = Object.assign({}, t0, { n: Math.max(0, (t0.n || 0) - 1) });
      if (t0.bs === sid || (!t0.bs && t0.best === res.score)) {   // pemegang rekor dibatalkan -> rekor = terbaik di antara 20 hasil terakhir yang sah (bisa lebih rendah dari rekor sebenarnya; tidak pernah lebih tinggi)
        const alt = recent.filter(x => x.g === game && x.sid !== sid && !x.voided).reduce((m, x) => (x.s > m.s ? x : m), { s: 0, sid: "" });
        t1.best = alt.s; t1.bs = alt.sid;
      }
      tot = Object.assign({}, prog.tot, { [game]: t1 });
    }
    writes.push(X.wPatch(pR, { claim: Object.assign({}, res.claim, { state: "voided" }), voidedBy: admin.uid, voidedAt: now, voidReason: String(reason).slice(0, 200) }),
      X.wSet(pP, Object.assign({}, prog, { xp: total, lvl: RU.levelOf(total), d, wk, recent, tot, c, dm, upd: now })));
    if (g > 0) writes.push(X.wCreate(pV, { uid: res.uid, delta: -g, src: "void:" + game, ref: sid, balance: total, at: now, note: "Pembatalan hasil oleh admin" }));
    for (const n of names) {
      const cur = r2[`gcBoards/${n}`]; if (!cur) continue;
      let doc = cur, ch = false;
      if (n === "xp") { const row = (cur.all && (cur.all.e || []).find(x => x.u === res.uid)); const ap = boardApply(cur, { u: res.uid, n: res.nm || (row ? row.n : ""), t: now, r: sid, l: RU.levelOf(total), s: xpScores(d.k === keys.day ? d : {}, wk.k === keys.week ? wk : {}, total) }, keys, "set"); doc = ap.doc; ch = ap.changed; }
      else { const ap = boardDrop(cur, sid); doc = ap.doc; ch = ap.changed; }
      if (ch) writes.push(X.wSet(`gcBoards/${n}`, doc));
    }
    const aid = "A" + require("crypto").randomBytes(10).toString("hex");
    writes.push(X.wCreate(`adminAudit/${aid}`, { id: aid, action: "gc_void", ref: sid, by: admin.uid, role: admin.role, detail: String(reason).slice(0, 300), at: new Date(now) }));
    return { ok: true, dup: false, sid, xpRemoved: g };
  }));
}

module.exports = { BOARDS, db, bumpSession, boardApply, boardDrop, commitResult, claimReward, getProgress, getResult, getBoard, voidResult, rateWrite };
