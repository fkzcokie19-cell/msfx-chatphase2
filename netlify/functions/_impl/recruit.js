// MSFX Recruitment backend (v35) — JOIN OUR TEAM. SATU-SATUNYA jalur tulis untuk koleksi rec* (Firestore Rules menolak semua tulis dari klien).
// Server menentukan: otorisasi (role dibaca dari profiles/{uid}, bukan dari klien), validasi, transisi status, skor pre-test, skor final, tanggal probation, anti-ganda, audit.
// Memakai service account yang sama seperti points.js/push.js (env FIREBASE_SERVICE_ACCOUNT). Tidak ada env baru.
"use strict";
const C = require("../../lib/rec-core.js"), X = require("../../lib/fsx.js");
const { bad, RecErr, DAY } = C;
const ADMINS = ["FOUNDER", "ADMIN"], STAFF = ["FOUNDER", "ADMIN", "MODERATOR", "ANALYST"];
const now = () => Date.now();
const PRIVACY_VERSION = "2026-10";
const DEF_CFG = { open: false, closedMsg: "", contact: "", retentionDays: 365, cooldownDays: 30, rubric: C.DEFAULT_RUBRIC };
const E = (c, m) => new X.Err(c, m);

// ---------- util ----------
const cfgOf = async get => Object.assign({}, DEF_CFG, await get("recConfig/main") || {});
const idp = (v, label = "ID") => { v = String(v == null ? "" : v).trim(); if (!/^[A-Za-z0-9_-]{1,80}$/.test(v)) throw bad(label + " tidak valid."); return v; };
const audId = () => C.newAppId().replace("msfx-", "aud-");
function aud(w, u, action, appId, detail) { w.push(X.wCreate(`recAudit/${audId()}`, { action, appId: appId || "", by: u ? u.uid : "system", role: u ? u.role || "" : "", detail: String(detail || "").slice(0, 600), at: now() })); }
const pushQ = [];   // notifikasi best-effort setelah commit; payload generik (tanpa data sensitif)
const queueNotify = (uid, title, body, tag) => { if (uid) pushQ.push({ uid, title, body, tag }); };
async function notify(n) {
  try {
    const q = await X.fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "pushTokens" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: n.uid } } }, limit: 25 } }) });
    const toks = (await q.json()).filter(x => x.document).map(x => ({ id: x.document.name.split("/").pop(), p: X.obj(x.document).prefs || {} })).filter(t => t.p.push !== 0).map(t => t.id), at = await X.accessToken();
    await Promise.all(toks.map(async t => {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${X.PID}/messages:send`, { method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" }, body: JSON.stringify({ message: { token: t, data: { title: n.title, body: n.body, tag: n.tag, prio: "NORMAL" }, webpush: { headers: { Urgency: "high", TTL: "86400" } } } }) });
      if (!r.ok && /UNREGISTERED|not a valid FCM registration token/.test(await r.text())) await X.fs(`/pushTokens/${encodeURIComponent(t)}`, { method: "DELETE" });
    }));
  } catch (e) { console.error("notify", e.message); }
}
const need = (c, m) => { if (!c) throw E(403, m || "Tidak berwenang."); };
const needAdmin = u => need(u && ADMINS.includes(u.role) && u.status !== "blocked", "Hanya admin yang berwenang.");
const hist = (app, e) => (app.history || []).concat([e]).slice(-40);

// Lock anti-ganda: per email (dinormalkan) dan per akun.
const lockKeys = a => [`recLock/e_${a.emailHash}`].concat(a.uid ? [`recLock/u_${a.uid}`] : []);
function lockWrite(w, app, state, until) { lockKeys(app).forEach(k => w.push(X.wSet(k, { aid: app.id, state, until: until || 0, at: now() }))); }
function lockBlock(l, t) {
  if (!l) return null;
  if (l.state === "active") return "Email/akun ini sudah memiliki aplikasi yang masih aktif.";
  if (l.state === "accepted") return "Email/akun ini sudah tercatat sebagai anggota tim.";
  if (l.state === "rejected" && l.until > t) return "Aplikasi sebelumnya belum melewati masa tunggu pengajuan ulang (hingga " + C.fmtDateWIB(l.until) + ").";
  return null;
}
const testSummary = (atts, max) => {
  const fin = atts.filter(a => ["passed", "failed", "pending_review", "expired"].includes(a.status));
  if (atts.some(a => a.status === "passed")) return "passed";
  if (atts.some(a => a.status === "pending_review")) return "pending_review";
  if (atts.some(a => a.status === "in_progress")) return "in_progress";
  return fin.length ? "failed" : "none";
};
const bestPct = atts => atts.reduce((m, a) => typeof a.scorePct === "number" && a.scorePct > m ? a.scorePct : m, -1);
const patchApp = (w, id, o) => w.push(X.wPatch(`recApps/${id}`, Object.assign({}, o, { updatedAt: now() })));

// ---------- identitas ----------
async function who(event) {
  const idt = ((event.headers && (event.headers.authorization || event.headers.Authorization)) || "").replace(/^Bearer /, "");
  if (!idt) return null;
  const lk = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${X.API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) });
  const us = ((await lk.json()).users || [])[0]; if (!lk.ok || !us) throw E(401, "Sesi tidak valid. Masuk ulang.");
  if (!us.emailVerified) return null;   // akun belum verifikasi diperlakukan sebagai tamu
  const pr = await X.get(`profiles/${us.localId}`) || {};   // role dari Firestore, bukan dari klien
  return { uid: us.localId, email: us.email || "", role: pr.role || "", status: pr.status || "", name: pr.name || us.displayName || "" };
}
const ipOf = e => String((e.headers && (e.headers["x-nf-client-connection-ip"] || e.headers["x-forwarded-for"])) || "unknown").split(",")[0].trim();

// ---------- kandidat: autentikasi (akun verified ATAU nomor referensi + kode akses) ----------
async function cand(u, b) {
  if (u && b.appId && !b.ref) {
    const app = await X.get(`recApps/${idp(b.appId)}`);
    if (!app || app.uid !== u.uid) throw E(404, "Aplikasi tidak ditemukan.");
    return app;
  }
  const ref = C.normRef(b.ref); const generic = E(403, "Nomor referensi atau kode akses salah.");
  if (!C.REF_RE.test(ref) || !C.normCode(b.code)) throw generic;
  const m = await X.getMany([`recApps/${ref}`, `recSecrets/${ref}`]), app = m[`recApps/${ref}`], sec = m[`recSecrets/${ref}`];
  if (!app || !sec) throw generic;
  if (sec.lockedUntil > now()) throw E(429, "Terlalu banyak percobaan. Coba lagi beberapa menit lagi.");
  if (!C.safeEq(sec.codeHash, C.codeHash(b.code))) {
    const f = (sec.fails || 0) + 1; await X.commit([X.wPatch(`recSecrets/${ref}`, { fails: f, lockedUntil: f >= 8 ? now() + 15 * 60e3 : 0 })]); throw generic;
  }
  if (sec.fails) await X.commit([X.wPatch(`recSecrets/${ref}`, { fails: 0, lockedUntil: 0 })]);
  return app;
}

// ---------- tampilan kandidat (hanya data yang boleh dibaca kandidat) ----------
async function dash(app) {
  const id = app.id;
  const [job, atts, ints, tasks, evals, m] = await Promise.all([X.get(`recJobs/${app.jobId}`), X.query("recAttempts", "appId", id), X.query("recInterviews", "appId", id), X.query("recTasks", "appId", id), X.query("recEvals", "appId", id), X.getMany([`recProb/${id}`, `recComp/${id}`])]);
  const prob = m[`recProb/${id}`], comp = m[`recComp/${id}`], j = job || {}, t = now(), decided = ["accepted", "rejected"].includes(app.status) || (app.decision && app.decision.decision === "extended");
  const out = {
    app: { id, ref: C.refDisplay(id), name: app.name, jobTitle: app.jobTitle, division: app.division, divisionLabel: C.DIVISIONS[app.division] || "", status: app.status, statusLabel: C.STATUS_LABEL[app.status], candidateType: app.candidateType, createdAt: app.createdAt, updatedAt: app.updatedAt, message: app.candidateMessage || "", deletionRequested: !!app.deletionRequested,
      history: (app.history || []).map(h => ({ to: h.to, label: C.STATUS_LABEL[h.to], at: h.at })), decision: decided && app.decision ? { decision: app.decision.decision, message: app.decision.message || "", at: app.decision.at } : null, teamTitle: app.status === "accepted" ? app.teamTitle || "" : "" },
    job: { title: j.title, interviewEnabled: !!j.interviewEnabled, comp: j.compType ? C.compPublic(j) : null, compTypeLabel: C.COMP_TYPES[j.compType] || "" },
    test: null, interviews: [], probation: null, finalEval: null, agreement: null,
  };
  const tc = j.test || C.DEFAULT_TEST;
  if (["pretest", "interview", "probation", "final_review", "extended", "accepted", "rejected"].includes(app.status) && tc.enabled !== false && (app.status === "pretest" || atts.length)) {
    const live = atts.find(a => a.status === "in_progress");
    out.test = { enabled: true, status: app.testStatus || "none", deadline: app.testDeadline || 0, passScore: tc.passScore, timeLimitMin: tc.timeLimitMin, maxAttempts: tc.maxAttempts, attemptsUsed: atts.filter(a => a.status !== "in_progress" || (a.expiresAt && a.expiresAt + 6e4 < t)).length,
      attempts: atts.sort((a, b) => a.n - b.n).map(a => ({ n: a.n, status: a.status, scorePct: a.status === "pending_review" ? null : a.scorePct == null ? null : a.scorePct, startedAt: a.startedAt, submittedAt: a.submittedAt || 0 })), inProgress: live ? { n: live.n, expiresAt: live.expiresAt || 0 } : null };
  }
  out.interviews = ints.sort((a, b) => a.startAt - b.startAt).map(i => ({ id: i.id, startAt: i.startAt, durationMin: i.durationMin, interviewer: i.interviewer, link: i.link || "", status: i.status, feedback: i.feedbackShared ? i.feedback || "" : "" }));
  if (prob) {
    const pd = C.probDay(t, prob.startAt, prob.endAt), ts = tasks.sort((a, b) => a.week - b.week || a.deadline - b.deadline);
    out.probation = { startAt: prob.startAt, endAt: prob.endAt, origEndAt: prob.origEndAt, day: pd.day, total: pd.total, week: pd.week, state: pd.state, progress: C.probProgress(pd.day, pd.total, ts), extensions: (prob.extensions || []).map(x => ({ at: x.at, newEnd: x.newEnd, feedback: x.feedback || "" })),
      tasks: ts.map(x => ({ id: x.id, week: x.week, title: x.title, desc: x.desc, deadline: x.deadline, status: x.status, submission: x.submission || null, feedback: x.shared ? x.feedback || "" : "", score: x.shared && typeof x.score === "number" ? x.score : null })),
      weekly: evals.filter(e => /^w[1-4]$/.test(e.kind) && e.shared).sort((a, b) => a.kind < b.kind ? -1 : 1).map(e => ({ kind: e.kind, score: e.score == null ? null : e.score, feedback: e.feedback || "", at: e.at })) };
  }
  const fe = evals.find(e => e.kind === "final");
  if (fe && fe.shared && decided) out.finalEval = { total: fe.total, threshold: fe.threshold, pass: fe.pass, criteria: (fe.rubric || []).map(c => ({ label: c.label, weight: c.weight, score: (fe.scores || {})[c.key] })), feedback: fe.feedback || "", at: fe.at };
  if (comp || (j.compType && j.compType !== "volunteer")) out.agreement = { status: comp ? comp.status : "none", candidateAck: comp ? comp.candidateAck || null : null, terms: comp ? comp.terms : (j.compType ? C.compPublic(j) : null) };
  return out;
}

// ====================== AKSI ======================
const A = {};
const PUBLIC = new Set(["apply", "track"]);   // tanpa login wajib
const CAND = new Set(["track", "withdraw", "deleteRequest", "ackAgreement", "testStart", "testSubmit", "submitTask"]);   // aksi kandidat: boleh memakai nomor referensi + kode akses (tanpa akun)

A.apply = async (u, b, ev) => {
  if (b.hp) return { ok: true, ref: "MSFX-0000000-000000", status: "applied", accessCode: "", note: "diterima" };   // honeypot bot: pura-pura berhasil, tidak menyimpan
  const f = C.validateApplication(b), t = now(), id = C.newAppId(t), hr = Math.floor(t / 3600e3), ip = C.sha("ip:" + ipOf(ev)).slice(0, 24);
  let name = f.name, email, internal = false, uid = null;
  if (u) { internal = true; uid = u.uid; email = C.email(u.email); name = f.name; }   // jenis kandidat internal ditentukan SERVER dari token, bukan dari klaim klien
  else { if (b.candidateType === "internal") throw E(401, "Masuk dulu dengan akun MSFX untuk melamar sebagai kandidat internal."); email = C.email(b.email); }
  const eh = C.emailHash(email), code = internal ? "" : C.newCode();
  const app = await X.tx(async (get, w) => {
    const [cfg, job, rate, le, lu] = await Promise.all([cfgOf(get), get(`recJobs/${f.jobId}`), get(`recRate/${ip}_${hr}`), get(`recLock/e_${eh}`), uid ? get(`recLock/u_${uid}`) : null]);
    if (!cfg.open) throw E(403, cfg.closedMsg || "Recruitment sedang ditutup. Pengajuan baru tidak diterima.");
    if (!job || job.status !== "open") throw E(403, "Lowongan ini tidak dibuka.");
    if (!uid && rate && rate.n >= 5) throw E(429, "Terlalu banyak pengajuan dari jaringan ini. Coba lagi nanti.");
    const blk = lockBlock(le, t) || lockBlock(lu, t); if (blk) throw E(409, blk);
    const a = { id, name, email, emailHash: eh, candidateType: internal ? "internal" : "external", uid, jobId: job.id || f.jobId, jobTitle: job.title, division: job.division, experience: f.experience, skills: f.skills, reason: f.reason, availability: f.availability, portfolio: f.portfolio,
      status: "applied", history: [{ from: "", to: "applied", at: t, by: uid || "candidate", reason: "" }], reviewers: [], testStatus: "none", testBest: null, testDeadline: 0, candidateMessage: "", deletionRequested: false,
      consent: { rules: true, privacy: true, version: PRIVACY_VERSION, at: t }, compAtApply: C.compPublic(job), createdAt: t, updatedAt: t };
    w.push(X.wCreate(`recApps/${id}`, a));
    w.push(X.wCreate(`recSecrets/${id}`, { codeHash: internal ? "" : C.codeHash(code), fails: 0, lockedUntil: 0 }));
    lockWrite(w, a, "active", 0);
    if (!uid) w.push(X.wSet(`recRate/${ip}_${hr}`, { n: (rate ? rate.n : 0) + 1, exp: t + 6 * 3600e3 }));
    aud(w, u, "apply", id, `${a.candidateType} · ${job.title}`);
    return a;
  });
  queueNotify(uid, "Aplikasi diterima", "Aplikasi recruitment MSFX Anda sudah kami terima.", "rec-apply");
  return { ok: true, ref: C.refDisplay(app.id), status: "applied", statusLabel: C.STATUS_LABEL.applied, candidateType: app.candidateType, accessCode: code };
};

A.track = async (u, b) => ({ ok: true, ...(await dash(await cand(u, b))) });
A.mine = async u => { need(u, "Masuk dulu."); const l = await X.query("recApps", "uid", u.uid); return { ok: true, apps: l.sort((a, b) => b.createdAt - a.createdAt).map(a => ({ id: a.id, ref: C.refDisplay(a.id), jobTitle: a.jobTitle, status: a.status, statusLabel: C.STATUS_LABEL[a.status], createdAt: a.createdAt })) }; };

A.withdraw = async (u, b) => {
  const app = await cand(u, b), t = now();
  await X.tx(async (get, w) => {
    const a = await get(`recApps/${app.id}`); if (!a) throw E(404, "Aplikasi tidak ditemukan.");
    if (C.TERMINAL.includes(a.status)) throw E(409, "Aplikasi sudah berstatus akhir.");
    patchApp(w, a.id, { status: "withdrawn", history: hist(a, { from: a.status, to: "withdrawn", at: t, by: a.uid || "candidate", reason: String(b.reason || "").slice(0, 300) }) });
    lockWrite(w, a, "withdrawn", t); aud(w, u, "withdraw", a.id, "kandidat menarik diri");
  });
  return { ok: true, status: "withdrawn" };
};
A.deleteRequest = async (u, b) => { const app = await cand(u, b); await X.tx(async (get, w) => { patchApp(w, app.id, { deletionRequested: true, deletionRequestedAt: now() }); aud(w, u, "delete_request", app.id, ""); }); return { ok: true }; };

A.ackAgreement = async (u, b) => {
  const app = await cand(u, b), t = now();
  await X.tx(async (get, w) => {
    const c = await get(`recComp/${app.id}`); if (!c || c.status === "none") throw E(409, "Belum ada kesepakatan yang diajukan admin.");
    const agree = b.agree === true;
    w.push(X.wPatch(`recComp/${app.id}`, { candidateAck: { agree, at: t }, history: (c.history || []).concat([{ at: t, by: "candidate", status: c.status, note: agree ? "kandidat menyetujui" : "kandidat menolak" }]).slice(-40) }));
    aud(w, u, "comp_ack", app.id, agree ? "setuju" : "menolak");
  });
  return { ok: true };
};

// ---- pre-test (kandidat) ----
A.testStart = async (u, b) => {
  const app = await cand(u, b), t = now();
  const res = await X.tx(async (get, w, q) => {
    const a = await get(`recApps/${app.id}`), job = a && await get(`recJobs/${a.jobId}`);
    if (!a || !job) throw E(404, "Data tidak ditemukan.");
    if (a.status !== "pretest") throw E(409, "Pre-test belum dibuka untuk aplikasi Anda.");
    const tc = Object.assign({}, C.DEFAULT_TEST, job.test || {}); if (tc.enabled === false) throw E(409, "Posisi ini tidak memakai pre-test.");
    if (a.testStatus === "passed") throw E(409, "Anda sudah lulus pre-test.");
    if (a.testStatus === "pending_review") throw E(409, "Jawaban Anda sedang dinilai tim MSFX.");
    const atts = await q("recAttempts", "appId", a.id);
    const live = atts.find(x => x.status === "in_progress");
    if (live) {
      if (!live.expiresAt || t <= live.expiresAt + 6e4) return { n: live.n, expiresAt: live.expiresAt || 0, timeLimitMin: tc.timeLimitMin, questions: live.pub, resumed: true };
      w.push(X.wPatch(`recAttempts/${live.id}`, { status: "expired", submittedAt: t, scorePct: null }));   // waktu habis tanpa submit → percobaan hangus
      live.status = "expired";
    }
    if (a.testDeadline && t > a.testDeadline) throw E(403, "Deadline pre-test sudah lewat. Hubungi tim recruitment.");
    if (atts.filter(x => x.status !== "in_progress").length >= tc.maxAttempts) throw E(403, "Batas percobaan pre-test sudah habis.");
    const pool = (await q("recQuestions", "division", job.division)).filter(x => x.active !== false && (!x.jobId || x.jobId === a.jobId));
    if (!pool.length) throw E(409, "Soal pre-test untuk posisi ini belum tersedia. Hubungi tim recruitment.");
    const picked = C.pickQuestions(pool, tc.count, tc.shuffle), n = atts.length + 1, pub = picked.map(x => C.publicQuestion(x, tc.shuffle));
    const att = { appId: a.id, n, status: "in_progress", startedAt: t, expiresAt: tc.timeLimitMin ? t + tc.timeLimitMin * 60e3 : 0, pub, qs: picked.map(x => ({ id: x.id, type: x.type, text: x.text, points: x.points, answer: x.answer == null ? null : x.answer, accept: x.accept || [], options: x.options || [] })), passScore: tc.passScore };
    w.push(X.wCreate(`recAttempts/${a.id}__${n}`, att));
    patchApp(w, a.id, { testStatus: "in_progress" });
    aud(w, u, "test_start", a.id, "percobaan " + n);
    return { n, expiresAt: att.expiresAt, timeLimitMin: tc.timeLimitMin, questions: pub };
  });
  return { ok: true, ...res };
};
A.testSubmit = async (u, b) => {
  const app = await cand(u, b), t = now(), n = C.intIn(b.n, 1, 20, "Percobaan");
  const res = await X.tx(async (get, w, q) => {
    const att = await get(`recAttempts/${app.id}__${n}`); if (!att) throw E(404, "Percobaan tidak ditemukan.");
    if (att.status !== "in_progress") return { dup: true, status: att.status, scorePct: att.status === "pending_review" ? null : att.scorePct == null ? null : att.scorePct, passScore: att.passScore };   // submit ulang (koneksi putus) → hasil yang sama, tidak ada data ganda
    const a = await get(`recApps/${app.id}`), job = await get(`recJobs/${a.jobId}`), tc = Object.assign({}, C.DEFAULT_TEST, job && job.test || {});
    let status, scorePct = null, extra = {};
    if (att.expiresAt && t > att.expiresAt + 6e4) status = "expired";
    else {
      const ans = {}; for (const x of att.qs) { const v = b.answers && b.answers[x.id]; if (v === undefined || v === null || v === "") continue; ans[x.id] = x.type === "mcq" ? (Number.isInteger(v) ? v : -1) : String(v).slice(0, x.type === "essay" ? 4000 : 300); }
      const g = C.gradeAttempt(att.qs, ans), r = C.attemptResult(g, att.passScore);
      status = r.status; scorePct = r.scorePct; extra = { answers: ans, auto: g.auto, autoMax: g.autoMax, essayMax: g.essayMax, pending: g.pending };
    }
    const others = (await q("recAttempts", "appId", app.id)).filter(x => x.id !== `${app.id}__${n}`), me = { status, scorePct };
    w.push(X.wPatch(`recAttempts/${app.id}__${n}`, Object.assign({ status, scorePct, submittedAt: t }, extra)));
    const all = others.concat([{ ...att, ...me }]);
    patchApp(w, app.id, { testStatus: testSummary(all, tc.maxAttempts), testBest: bestPct(all) < 0 ? null : bestPct(all) });
    aud(w, u, "test_submit", app.id, `percobaan ${n} → ${status}`);
    return { status, scorePct: status === "pending_review" ? null : scorePct, passScore: att.passScore };
  });
  return { ok: true, ...res };
};

A.submitTask = async (u, b) => {
  const app = await cand(u, b), t = now(), id = idp(b.taskId, "Tugas"), text = C.str(b.text, "Jawaban/hasil tugas", 5, 4000), link = C.url(b.link, "Tautan hasil");
  await X.tx(async (get, w) => {
    const tk = await get(`recTasks/${id}`), a = await get(`recApps/${app.id}`);
    if (!tk || tk.appId !== app.id) throw E(404, "Tugas tidak ditemukan.");
    if (!["probation", "extended"].includes(a.status)) throw E(409, "Probation tidak sedang berjalan.");
    if (tk.status === "reviewed") throw E(409, "Tugas sudah dinilai dan tidak dapat diubah.");
    w.push(X.wPatch(`recTasks/${id}`, { status: "submitted", submission: { text, link, at: t, late: t > tk.deadline } }));
    aud(w, u, "task_submit", app.id, tk.title);
  });
  return { ok: true };
};

// ====================== ADMIN ======================
A.a_config = async (u, b) => {
  needAdmin(u); const t = now();
  await X.tx(async (get, w) => {
    const cur = await cfgOf(get), n = { open: b.open === true, closedMsg: C.str(b.closedMsg, "Pesan penutupan", 0, 300), contact: C.str(b.contact, "Kontak recruitment", 0, 200), retentionDays: C.intIn(b.retentionDays, 30, 1825, "Retensi (hari)"), cooldownDays: C.intIn(b.cooldownDays, 0, 365, "Masa tunggu (hari)"), rubric: C.validateRubric(b.rubric || cur.rubric), updatedAt: t, updatedBy: u.uid };
    w.push(X.wSet("recConfig/main", n));
    aud(w, u, "config", "", `open ${cur.open}→${n.open}; rubrik ${JSON.stringify(n.rubric.criteria.map(c => c.weight))} threshold ${n.rubric.threshold}`);
  });
  return { ok: true };
};
A.a_jobSave = async (u, b) => {
  needAdmin(u); const t = now(), id = b.id ? idp(b.id, "ID lowongan") : "job-" + C.rnd32(8).toLowerCase();
  await X.tx(async (get, w) => {
    const old = await get(`recJobs/${id}`), j = C.validateJob(b); if (old && !["draft", "open", "closed", "archived"].includes(old.status)) throw E(409, "Status lowongan tidak valid.");
    const doc = Object.assign({ id }, j, { createdAt: old ? old.createdAt : t, updatedAt: t, updatedBy: u.uid });
    w.push(X.wSet(`recJobs/${id}`, doc));
    aud(w, u, old ? "job_update" : "job_create", "", `${id} · ${j.title} · ${j.status}`);
    if (old && !C.compEqual(old, j)) aud(w, u, "comp_change", "", `${id} · sebelum ${JSON.stringify(C.compPublic(old))} · sesudah ${JSON.stringify(C.compPublic(j))}`);   // riwayat perubahan kompensasi
  });
  return { ok: true, id };
};
A.a_jobStatus = async (u, b) => {
  needAdmin(u); const id = idp(b.id), st = C.oneOf(b.status, C.JOB_STATUS, "Status");
  await X.tx(async (get, w) => {
    const j = await get(`recJobs/${id}`); if (!j) throw E(404, "Lowongan tidak ditemukan.");
    C.validateJob(Object.assign({}, j, { status: st, responsibilities: j.responsibilities, requirements: j.requirements, selection: j.selection }));
    w.push(X.wPatch(`recJobs/${id}`, { status: st, updatedAt: now(), updatedBy: u.uid })); aud(w, u, "job_status", "", `${id} ${j.status}→${st}`);
  });
  return { ok: true };
};
A.a_seed = async u => {   // membuat 4 lowongan draft bila belum ada; admin wajib melengkapi & mengonfirmasi kompensasi sebelum dibuka
  needAdmin(u); const t = now();
  const S = {
    analyst: { title: "Trading & Market Analyst", summary: "Membantu analisis market, market outlook, dan edukasi manajemen risiko untuk komunitas.", responsibilities: ["Membantu analisis market sesuai kompetensi.", "Membuat market outlook dan skenario bullish/bearish.", "Menjelaskan risk management.", "Membuat materi analisis yang terstruktur.", "Mengevaluasi kualitas analisis dan akurasi informasi."], selection: ["Pre-test pengetahuan market.", "Studi kasus chart.", "Penjelasan skenario dan risiko.", "Penilaian cara berpikir, bukan hanya hasil profit."] },
    moderator: { title: "Community & Moderator", summary: "Menjaga ketertiban diskusi dan membantu member komunitas sesuai kewenangan.", responsibilities: ["Membantu member komunitas.", "Menjaga ketertiban diskusi.", "Mengelola room sesuai kewenangan.", "Membantu menangani laporan.", "Menerapkan community guidelines."], selection: ["Tes aturan komunitas.", "Simulasi moderasi.", "Studi kasus penyelesaian konflik.", "Penilaian komunikasi dan kedisiplinan."] },
    content: { title: "Content & Education", summary: "Membuat konten edukasi, rangkuman berita ekonomi, serta materi desain dan video.", responsibilities: ["Membuat konten edukasi.", "Membantu desain, video, dan materi publikasi.", "Membuat rangkuman berita ekonomi.", "Memeriksa akurasi informasi.", "Membantu mengembangkan kualitas edukasi MSFX TRADE CIRCLE."], selection: ["Tugas sampel konten.", "Pemeriksaan kualitas tulisan atau desain.", "Penilaian kreativitas dan akurasi."] },
    growth: { title: "Partnership & Growth", summary: "Mengoordinasikan partnership dan kegiatan pertumbuhan komunitas sesuai kebijakan.", responsibilities: ["Membantu koordinasi partnership.", "Mendukung kegiatan kolaborasi.", "Menyusun komunikasi bisnis.", "Membantu pengembangan komunitas.", "Menjalankan aktivitas pertumbuhan sesuai kebijakan."], selection: ["Simulasi komunikasi bisnis.", "Tugas perencanaan kolaborasi.", "Penilaian integritas dan kemampuan koordinasi."] },
  };
  let made = 0;
  await X.tx(async (get, w) => {
    const keys = Object.keys(S), ex = await get(keys.map(k => `recJobs/job-${k}`));
    keys.forEach((k, i) => { if (ex[`recJobs/job-${k}`]) return; made++; w.push(X.wCreate(`recJobs/job-${k}`, Object.assign({ id: `job-${k}`, division: k, status: "draft", order: i, requirements: [], compType: "volunteer", compCurrency: "", compAmount: "", compSchedule: "", compBasis: "", compEligibility: "", compTerms: "", compConfirmed: false, interviewEnabled: false, test: C.DEFAULT_TEST, createdAt: t, updatedAt: t }, S[k]))); });
    if (made) aud(w, u, "seed", "", made + " lowongan draft");
  });
  return { ok: true, created: made };
};
A.a_qSave = async (u, b) => {
  needAdmin(u); const q = C.validateQuestion(b), id = b.id ? idp(b.id) : "q-" + C.rnd32(8).toLowerCase(), t = now();
  await X.tx(async (get, w) => { const old = await get(`recQuestions/${id}`); w.push(X.wSet(`recQuestions/${id}`, Object.assign({ id }, q, { createdAt: old ? old.createdAt : t, updatedAt: t }))); aud(w, u, old ? "q_update" : "q_create", "", `${id} ${q.type} ${q.division}`); });
  return { ok: true, id };
};
A.a_qDelete = async (u, b) => { needAdmin(u); const id = idp(b.id); await X.tx(async (get, w) => { w.push(X.wDel(`recQuestions/${id}`)); aud(w, u, "q_delete", "", id); }); return { ok: true }; };

async function loadCtx(get, q, appId) {
  const a = await get(`recApps/${idp(appId, "Aplikasi")}`); if (!a) throw E(404, "Aplikasi tidak ditemukan.");
  const job = await get(`recJobs/${a.jobId}`) || {};
  return { a, job };
}
A.a_appStatus = async (u, b) => {
  needAdmin(u); const to = C.oneOf(b.to, Object.keys(C.STATUS_LABEL), "Status"), t = now(), reason = C.str(b.reason, "Alasan", to === "rejected" ? 5 : 0, 400), msg = C.str(b.candidateMessage, "Pesan untuk kandidat", 0, 500);
  if (["accepted", "extended", "probation", "withdrawn"].includes(to)) throw E(409, to === "probation" ? "Gunakan 'Mulai probation' (tanggal mulai resmi wajib)." : to === "withdrawn" ? "Hanya kandidat yang dapat menarik diri." : "Keputusan final dibuat lewat 'Keputusan akhir' setelah evaluasi final.");
  let notifyUid = null;
  const out = await X.tx(async (get, w, q) => {
    const { a, job } = await loadCtx(get, q, b.appId), cfg = await cfgOf(get);
    const ints = a.status === "interview" ? await q("recInterviews", "appId", a.id) : [], prob = ["probation", "extended"].includes(a.status) ? await get(`recProb/${a.id}`) : null;
    const tr = C.checkTransition(a.status, to, { job, testPassed: a.testStatus === "passed" || (job.test && job.test.enabled === false), interviewDone: ints.some(i => i.status === "completed"), probDay: prob ? C.probDay(t, prob.startAt, prob.endAt) : null });
    if (!tr.ok) throw E(409, tr.why);
    const patch = { status: to, history: hist(a, { from: a.status, to, at: t, by: u.uid, byRole: u.role, reason }), candidateMessage: msg || a.candidateMessage };
    if (to === "pretest") { const tc = Object.assign({}, C.DEFAULT_TEST, job.test || {}); patch.testDeadline = t + tc.deadlineDays * DAY; patch.testStatus = a.testStatus === "passed" ? "passed" : "none"; }
    if (a.status === "extended" && to === "final_review") {   // evaluasi final lama diarsipkan agar evaluasi baru dapat dibuat setelah perpanjangan
      const old = await get(`recEvals/${a.id}__final`);
      if (old) { w.push(X.wSet(`recEvals/${a.id}__final_p${t}`, Object.assign({}, old, { kind: "final_prev" }))); w.push(X.wDel(`recEvals/${a.id}__final`)); }
    }
    patchApp(w, a.id, patch);
    if (to === "rejected") lockWrite(w, a, "rejected", t + cfg.cooldownDays * DAY);
    aud(w, u, "status", a.id, `${a.status}→${to}${reason ? " · " + reason : ""}`);
    notifyUid = a.uid; return { status: to, label: C.STATUS_LABEL[to] };
  });
  queueNotify(notifyUid, "Status aplikasi diperbarui", "Ada pembaruan pada aplikasi recruitment Anda. Buka dashboard kandidat.", "rec-status");
  return { ok: true, ...out };
};
A.a_reviewers = async (u, b) => {
  needAdmin(u); const uids = [...new Set((Array.isArray(b.uids) ? b.uids : []).map(x => idp(x, "UID")))]; if (uids.length > 5) throw bad("Maksimal 5 reviewer.");
  await X.tx(async (get, w, q) => {
    const { a } = await loadCtx(get, q, b.appId), pr = uids.length ? await get(uids.map(x => `profiles/${x}`)) : {};
    for (const x of uids) { const p = pr[`profiles/${x}`]; if (!p || !STAFF.includes(p.role)) throw bad(`UID ${x} bukan staf (FOUNDER/ADMIN/MODERATOR/ANALYST).`); if (x === a.uid) throw bad("Kandidat tidak boleh menjadi reviewer aplikasinya sendiri."); }
    patchApp(w, a.id, { reviewers: uids }); aud(w, u, "reviewers", a.id, uids.join(","));
  });
  return { ok: true };
};
A.a_extendTest = async (u, b) => {
  needAdmin(u); const days = C.intIn(b.days, 1, 30, "Tambahan hari"), t = now();
  await X.tx(async (get, w, q) => { const { a } = await loadCtx(get, q, b.appId); if (a.status !== "pretest") throw E(409, "Aplikasi tidak sedang di tahap Pre-Test."); const nd = Math.max(t, a.testDeadline || 0) + days * DAY; patchApp(w, a.id, { testDeadline: nd }); aud(w, u, "test_extend", a.id, "+" + days + " hari"); });
  return { ok: true };
};
A.a_interview = async (u, b) => {
  needAdmin(u); const t = now();
  const st = C.oneOf(b.status || "scheduled", ["scheduled", "completed", "cancelled"], "Status interview");
  const startAt = Number(b.startAt); if (!Number.isFinite(startAt) || startAt < 1e12) throw bad("Waktu interview tidak valid.");
  const f = { startAt, durationMin: C.intIn(b.durationMin || 30, 10, 240, "Durasi"), interviewer: C.str(b.interviewer, "Interviewer", 2, 80), link: C.url(b.link, "Tautan/lokasi"), status: st, notes: C.str(b.notes, "Catatan evaluasi", 0, 2000), feedback: C.str(b.feedback, "Feedback", 0, 1000), feedbackShared: b.feedbackShared === true };
  const rt = {}; for (const k of ["communication", "knowledge", "attitude", "fit"]) { if (b.ratings && b.ratings[k] != null && b.ratings[k] !== "") rt[k] = C.intIn(b.ratings[k], 1, 5, "Rating " + k); } f.ratings = rt;
  let id = b.id ? idp(b.id) : "int-" + C.rnd32(8).toLowerCase(), notifyUid = null;
  await X.tx(async (get, w, q) => {
    const { a, job } = await loadCtx(get, q, b.appId), old = b.id ? await get(`recInterviews/${id}`) : null;
    if (!job.interviewEnabled) throw E(409, "Interview tidak diaktifkan untuk posisi ini.");
    if (!["interview"].includes(a.status)) throw E(409, "Aplikasi tidak sedang di tahap Interview.");
    if (old && old.appId !== a.id) throw E(404, "Interview tidak ditemukan.");
    if (st === "scheduled" && startAt < t - 60e3) throw bad("Jadwal interview tidak boleh di masa lalu.");
    const hs = (old && old.history || []).concat([{ at: t, by: u.uid, status: st, startAt }]).slice(-30);
    w.push(X.wSet(`recInterviews/${id}`, Object.assign({ id, appId: a.id, createdAt: old ? old.createdAt : t, updatedAt: t, history: hs }, f)));
    aud(w, u, old ? "interview_update" : "interview_create", a.id, `${st} ${C.fmtDateWIB(startAt)}`); notifyUid = a.uid;
  });
  queueNotify(notifyUid, "Jadwal interview", "Ada pembaruan jadwal interview Anda. Buka dashboard kandidat.", "rec-interview");
  return { ok: true, id };
};
A.a_probStart = async (u, b) => {
  needAdmin(u); const t = now(), sd = C.dateWIB(b.startDate); if (sd == null) throw bad("Tanggal mulai tidak valid (format YYYY-MM-DD).");
  if (sd < C.todayStartWIB(t)) throw bad("Tanggal mulai probation tidak boleh di masa lalu.");
  let notifyUid = null;
  const out = await X.tx(async (get, w, q) => {
    const { a, job } = await loadCtx(get, q, b.appId), ints = a.status === "interview" ? await q("recInterviews", "appId", a.id) : [];
    const tr = C.checkTransition(a.status, "probation", { job, testPassed: a.testStatus === "passed" || (job.test && job.test.enabled === false), interviewDone: ints.some(i => i.status === "completed") });
    if (!tr.ok) throw E(409, tr.why);
    if (await get(`recProb/${a.id}`)) throw E(409, "Probation sudah pernah dimulai.");
    const win = C.probWindow(sd);   // masa seleksi sebelum tanggal ini TIDAK dihitung
    w.push(X.wCreate(`recProb/${a.id}`, { appId: a.id, startAt: win.startAt, endAt: win.endAt, origEndAt: win.endAt, days: win.days, extensions: [], createdAt: t, by: u.uid }));
    patchApp(w, a.id, { status: "probation", probStartAt: win.startAt, probEndAt: win.endAt, history: hist(a, { from: a.status, to: "probation", at: t, by: u.uid, byRole: u.role, reason: "mulai " + C.fmtDateWIB(sd) }) });
    aud(w, u, "prob_start", a.id, `${C.fmtDateWIB(win.startAt)} → ${C.fmtDateWIB(win.endAt)}`); notifyUid = a.uid; return { startAt: win.startAt, endAt: win.endAt };
  });
  queueNotify(notifyUid, "Probation dimulai", "Probation 30 hari Anda sudah dijadwalkan. Buka dashboard kandidat.", "rec-prob");
  return { ok: true, ...out };
};
A.a_task = async (u, b) => {
  needAdmin(u); const t = now(), dl = C.dateWIB(b.deadline); if (dl == null) throw bad("Deadline tidak valid (YYYY-MM-DD).");
  const id = b.id ? idp(b.id) : "task-" + C.rnd32(8).toLowerCase(), f = { week: C.intIn(b.week, 1, 4, "Minggu"), title: C.str(b.title, "Judul tugas", 3, 120), desc: C.str(b.desc, "Deskripsi tugas", 5, 2000), deadline: dl + DAY - 1 };
  let notifyUid = null;
  await X.tx(async (get, w, q) => {
    const { a } = await loadCtx(get, q, b.appId); if (!["probation", "extended"].includes(a.status)) throw E(409, "Tugas hanya dapat diberikan saat probation berjalan.");
    const old = b.id ? await get(`recTasks/${id}`) : null;
    if (old) { if (old.appId !== a.id) throw E(404, "Tugas tidak ditemukan."); if (old.status !== "assigned") throw E(409, "Tugas yang sudah dikirim tidak dapat diubah."); w.push(X.wPatch(`recTasks/${id}`, Object.assign({ updatedAt: t }, f))); }
    else w.push(X.wCreate(`recTasks/${id}`, Object.assign({ id, appId: a.id, status: "assigned", createdAt: t, createdBy: u.uid }, f)));
    aud(w, u, old ? "task_update" : "task_create", a.id, f.title); notifyUid = old ? null : a.uid;
  });
  queueNotify(notifyUid, "Tugas baru", "Ada tugas baru pada probation Anda. Buka dashboard kandidat.", "rec-task");
  return { ok: true, id };
};
A.a_taskDelete = async (u, b) => { needAdmin(u); const id = idp(b.id); await X.tx(async (get, w) => { const t = await get(`recTasks/${id}`); if (!t) throw E(404, "Tugas tidak ditemukan."); if (t.status !== "assigned") throw E(409, "Tugas yang sudah dikirim tidak dapat dihapus."); w.push(X.wDel(`recTasks/${id}`)); aud(w, u, "task_delete", t.appId, t.title); }); return { ok: true }; };
A.a_agreement = async (u, b) => {
  needAdmin(u); const t = now(), st = C.oneOf(b.status, ["pending", "agreed", "declined"], "Status kesepakatan"), note = C.str(b.note, "Catatan kesepakatan", 0, 600), wc = b.writtenConfirmed === true;
  if (st === "agreed" && (!wc || note.length < 5)) throw bad("Status 'agreed' wajib konfirmasi kesepakatan tertulis dan catatan (mis. tanggal & bentuk dokumen).");
  await X.tx(async (get, w, q) => {
    const { a, job } = await loadCtx(get, q, b.appId), c = await get(`recComp/${a.id}`), terms = C.compPublic(job);
    const h = (c && c.history || []).concat([{ at: t, by: u.uid, status: st, note, terms }]).slice(-40);
    w.push(X.wSet(`recComp/${a.id}`, { appId: a.id, status: st, writtenConfirmed: wc, note, terms, candidateAck: c && c.terms && C.compEqual(c.terms, terms) ? c.candidateAck || null : null, history: h, updatedAt: t, by: u.uid }));
    aud(w, u, "agreement", a.id, st + (wc ? " · tertulis" : ""));
  });
  return { ok: true };
};
A.a_decide = async (u, b) => {
  needAdmin(u); const t = now(), dec = C.oneOf(b.decision, C.DECISIONS, "Keputusan"), reason = C.str(b.reason, "Alasan keputusan", 10, 800), msg = C.str(b.candidateMessage, "Pesan untuk kandidat", 0, 500);
  let notifyUid = null;
  const out = await X.tx(async (get, w, q) => {
    const { a, job } = await loadCtx(get, q, b.appId), cfg = await cfgOf(get);
    if (a.status !== "final_review") throw E(409, "Keputusan akhir hanya dari tahap Final Review.");
    const m = await get([`recEvals/${a.id}__final`, `recProb/${a.id}`, `recComp/${a.id}`]), ev = m[`recEvals/${a.id}__final`], prob = m[`recProb/${a.id}`], comp = m[`recComp/${a.id}`];
    if (!ev) throw E(409, "Evaluasi final belum diisi. Keputusan tidak dapat dibuat tanpa evaluasi.");
    const patch = { status: dec, candidateMessage: msg || a.candidateMessage, decision: { decision: dec, reason, message: msg, by: u.uid, at: t }, history: hist(a, { from: a.status, to: dec, at: t, by: u.uid, byRole: u.role, reason }) };
    if (dec === "accepted") {
      if (job.compType && job.compType !== "volunteer" && !(comp && comp.status === "agreed" && comp.writtenConfirmed)) throw E(409, "Posisi berbayar/insentif: kesepakatan tertulis harus berstatus 'agreed' sebelum kandidat diterima.");
      if (ev.total < ev.threshold && b.overrideBelowThreshold !== true) throw E(409, `Skor final ${ev.total} di bawah threshold ${ev.threshold}. Konfirmasi override secara eksplisit beserta alasan.`);
      patch.teamTitle = C.str(b.teamTitle || job.title, "Jabatan tim", 2, 80); patch.decision.override = ev.total < ev.threshold;
      w.push(X.wSet(`recTeam/${a.id}`, { appId: a.id, uid: a.uid || null, name: a.name, position: patch.teamTitle, division: a.division, since: t, by: u.uid }));   // jabatan tim: TERPISAH dari role keamanan aplikasi (profiles.role tidak disentuh)
      lockWrite(w, a, "accepted", 0);
    } else if (dec === "rejected") lockWrite(w, a, "rejected", t + cfg.cooldownDays * DAY);
    else {
      const ne = C.dateWIB(b.newEndDate), fb = C.str(b.feedback, "Feedback perpanjangan", 10, 800);
      if (ne == null) throw bad("Tanggal akhir baru wajib (YYYY-MM-DD)."); const nEnd = ne + DAY - 1;
      if (!prob || nEnd <= prob.endAt) throw bad("Tanggal akhir baru harus setelah tanggal akhir probation saat ini.");
      if (nEnd > prob.origEndAt + 30 * DAY) throw bad("Perpanjangan maksimal 30 hari dari akhir probation awal.");
      w.push(X.wPatch(`recProb/${a.id}`, { endAt: nEnd, extensions: (prob.extensions || []).concat([{ at: t, by: u.uid, reason, feedback: fb, oldEnd: prob.endAt, newEnd: nEnd }]).slice(-10) })); patch.probEndAt = nEnd;
    }
    patchApp(w, a.id, patch);
    w.push(X.wPatch(`recEvals/${a.id}__final`, { decision: dec, shared: b.shareEval === true }));
    aud(w, u, "decision", a.id, `${dec} · skor ${ev.total}/${ev.threshold} · ${reason}`); notifyUid = a.uid; return { decision: dec };
  });
  queueNotify(notifyUid, "Keputusan recruitment", "Ada keputusan pada aplikasi recruitment Anda. Buka dashboard kandidat.", "rec-decision");
  return { ok: true, ...out };
};
A.a_purge = async (u, b) => {   // retensi/permintaan hapus data: hanya aplikasi berstatus akhir BUKAN accepted
  needAdmin(u); if (b.confirm !== "HAPUS") throw bad("Ketik HAPUS untuk konfirmasi.");
  await X.tx(async (get, w, q) => {
    const { a } = await loadCtx(get, q, b.appId); if (!["rejected", "withdrawn"].includes(a.status)) throw E(409, "Hanya aplikasi Rejected/Withdrawn yang dapat dihapus.");
    const id = a.id, cols = ["recAttempts", "recInterviews", "recTasks", "recEvals"], lists = await Promise.all(cols.map(c => q(c, "appId", id)));
    cols.forEach((c, i) => lists[i].forEach(d => w.push(X.wDel(`${c}/${d.id}`))));
    ["recApps", "recSecrets", "recProb", "recComp", "recTeam"].forEach(c => w.push(X.wDel(`${c}/${id}`)));
    const lk = await get(lockKeys(a));   // lock anti-ganda & masa tunggu dipertahankan (hanya hash + id, tanpa data pribadi)
    lockKeys(a).forEach(k => { const l = lk[k]; w.push(X.wSet(k, { aid: id, state: l ? l.state : "withdrawn", until: l ? l.until : 0, at: now(), purged: true })); });
    aud(w, u, "purge", id, "data kandidat dihapus (tanpa data pribadi di log)");
  });
  return { ok: true };
};
A.a_export = async (u, b) => { needAdmin(u); await X.tx(async (get, w) => { aud(w, u, "export", "", `${C.str(b.what, "Jenis", 1, 40)} · ${C.intIn(b.count || 0, 0, 100000, "Jumlah")} baris`); }); return { ok: true }; };

// ====================== REVIEWER (admin atau staf yang ditugaskan) ======================
async function reviewerOf(u, get, q, appId) {
  need(u && STAFF.includes(u.role), "Hanya staf yang berwenang.");
  const { a, job } = await loadCtx(get, q, appId);
  if (!ADMINS.includes(u.role)) need((a.reviewers || []).includes(u.uid) && a.uid !== u.uid, "Anda tidak ditugaskan pada aplikasi ini.");
  return { a, job };
}
A.r_queue = async u => {
  need(u && STAFF.includes(u.role), "Hanya staf yang berwenang.");
  const r = await X.fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "recApps" }], where: { fieldFilter: { field: { fieldPath: "reviewers" }, op: "ARRAY_CONTAINS", value: { stringValue: u.uid } } }, limit: 50 } }) });
  const j = await r.json(); if (!r.ok) throw new Error("query");
  return { ok: true, apps: j.filter(x => x.document).map(x => X.obj(x.document)).filter(a => !C.TERMINAL.includes(a.status)).map(a => ({ id: a.id, ref: C.refDisplay(a.id), name: a.name, jobTitle: a.jobTitle, status: a.status, statusLabel: C.STATUS_LABEL[a.status] })) };
};
// Bundel lengkap satu aplikasi. Admin: semua. Reviewer: tanpa email/UID/kompensasi/catatan interview.
A.r_app = async (u, b) => {
  const t = now(); let a, job;
  await X.tx(async (get, w, q) => { ({ a, job } = await reviewerOf(u, get, q, b.appId)); });
  const id = a.id, adm = ADMINS.includes(u.role);
  const [atts, ints, tasks, evals, m] = await Promise.all([X.query("recAttempts", "appId", id), X.query("recInterviews", "appId", id), X.query("recTasks", "appId", id), X.query("recEvals", "appId", id), X.getMany([`recProb/${id}`, `recComp/${id}`, "recConfig/main"])]);
  const prob = m[`recProb/${id}`], conf = Object.assign({}, DEF_CFG, m["recConfig/main"] || {}), app = Object.assign({}, a);
  if (!adm) { delete app.email; delete app.emailHash; delete app.uid; delete app.consent; }
  const pd = prob ? C.probDay(t, prob.startAt, prob.endAt) : null;
  return { ok: true, role: adm ? "admin" : "reviewer", app, job: { id: job.id, title: job.title, division: job.division, interviewEnabled: !!job.interviewEnabled, compType: job.compType, test: job.test }, attempts: atts.sort((x, y) => x.n - y.n).map(x => ({ n: x.n, status: x.status, scorePct: x.scorePct == null ? null : x.scorePct, startedAt: x.startedAt, submittedAt: x.submittedAt || 0, passScore: x.passScore, pending: x.pending || [], answers: x.answers || {}, essayGrades: x.essayGrades || null, essays: (x.qs || []).filter(z => z.type === "essay").map(z => ({ id: z.id, text: z.text, points: z.points })) })),
    interviews: adm ? ints.sort((x, y) => x.startAt - y.startAt) : [], tasks: tasks.sort((x, y) => x.week - y.week || x.deadline - y.deadline), evals, prob: prob ? Object.assign({}, prob, pd, { progress: C.probProgress(pd.day, pd.total, tasks) }) : null, comp: adm ? m[`recComp/${id}`] || null : null, rubric: conf.rubric, now: t };
};
A.r_grade = async (u, b) => {
  const n = C.intIn(b.n, 1, 20, "Percobaan"), t = now();
  const res = await X.tx(async (get, w, q) => {
    const { a, job } = await reviewerOf(u, get, q, b.appId), att = await get(`recAttempts/${a.id}__${n}`);
    if (!att) throw E(404, "Percobaan tidak ditemukan."); if (att.status !== "pending_review") throw E(409, "Percobaan ini tidak menunggu penilaian essay.");
    const grades = {}; for (const z of att.qs.filter(z => z.type === "essay")) { const p = Number(b.grades && b.grades[z.id]); if (!Number.isFinite(p) || p < 0 || p > z.points) throw bad(`Nilai essay harus 0–${z.points}.`); grades[z.id] = p; }
    const g = C.gradeAttempt(att.qs, att.answers || {}), r = C.attemptResult(g, att.passScore, grades);
    w.push(X.wPatch(`recAttempts/${a.id}__${n}`, { status: r.status, scorePct: r.scorePct, essayGrades: grades, gradedBy: u.uid, gradedAt: t }));
    const others = (await q("recAttempts", "appId", a.id)).filter(x => x.id !== `${a.id}__${n}`), all = others.concat([{ ...att, status: r.status, scorePct: r.scorePct }]), tc = Object.assign({}, C.DEFAULT_TEST, job.test || {});
    patchApp(w, a.id, { testStatus: testSummary(all, tc.maxAttempts), testBest: bestPct(all) < 0 ? null : bestPct(all) });
    aud(w, u, "essay_grade", a.id, `percobaan ${n} → ${r.status} ${r.scorePct}`); return { status: r.status, scorePct: r.scorePct };
  });
  return { ok: true, ...res };
};
A.r_taskReview = async (u, b) => {
  const id = idp(b.taskId, "Tugas"), st = C.oneOf(b.status, ["reviewed", "revision"], "Status"), t = now(), fb = C.str(b.feedback, "Feedback", st === "revision" ? 5 : 0, 1000);
  const sc = b.score === "" || b.score == null ? null : C.intIn(b.score, 0, 100, "Skor tugas");
  await X.tx(async (get, w, q) => {
    const tk = await get(`recTasks/${id}`); if (!tk) throw E(404, "Tugas tidak ditemukan.");
    await reviewerOf(u, get, q, tk.appId);
    if (!["submitted", "reviewed"].includes(tk.status)) throw E(409, "Tugas belum dikirim kandidat.");
    w.push(X.wPatch(`recTasks/${id}`, { status: st, feedback: fb, score: sc, shared: b.shared === true, reviewedBy: u.uid, reviewedAt: t })); aud(w, u, "task_review", tk.appId, `${tk.title} → ${st}`);
  });
  return { ok: true };
};
A.r_eval = async (u, b) => {
  const kind = C.oneOf(b.kind, ["w1", "w2", "w3", "w4", "final"], "Jenis evaluasi"), t = now(), fb = C.str(b.feedback, "Feedback evaluator", 5, 1500), notes = C.str(b.notes, "Catatan/bukti pendukung", 0, 2000);
  const res = await X.tx(async (get, w, q) => {
    const { a } = await reviewerOf(u, get, q, b.appId), cfg = await cfgOf(get), id = `${a.id}__${kind}`, old = await get(`recEvals/${id}`);
    if (old && old.decision) throw E(409, "Evaluasi sudah dipakai untuk keputusan akhir dan tidak dapat diubah.");
    let d = { appId: a.id, kind, feedback: fb, notes, shared: b.shared === true, by: u.uid, at: t, rev: (old ? old.rev || 1 : 0) + 1 };
    if (kind === "final") {
      if (a.status !== "final_review") throw E(409, "Evaluasi final diisi saat status Final Review.");
      const r = C.finalScore(cfg.rubric, b.scores); d = Object.assign(d, { scores: r.scores, total: r.total, pass: r.pass, threshold: r.threshold, rubric: cfg.rubric.criteria });   // bobot saat penilaian disimpan sebagai snapshot
    } else {
      if (!["probation", "extended", "final_review"].includes(a.status)) throw E(409, "Evaluasi mingguan hanya saat/setelah probation.");
      d.score = b.score === "" || b.score == null ? null : C.intIn(b.score, 0, 100, "Skor mingguan");
    }
    w.push(X.wSet(`recEvals/${id}`, d)); aud(w, u, "eval", a.id, kind + (d.total != null ? " · " + d.total : "")); return { kind, total: d.total == null ? null : d.total, pass: d.pass == null ? null : d.pass };
  });
  return { ok: true, ...res };
};

// ====================== HANDLER ======================
exports.handler = async event => {
  const out = (c, o) => ({ statusCode: c, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(o) });
  try {
    if (event.httpMethod !== "POST") return out(405, { error: "POST only" });
    if ((event.body || "").length > 60000) return out(413, { error: "Data terlalu besar." });
    const b = JSON.parse(event.body || "{}");
    if (!b || typeof b !== "object" || !Object.prototype.hasOwnProperty.call(A, b.action)) return out(400, { error: "bad request" });
    const u = await who(event);
    if (!PUBLIC.has(b.action) && !u && !(CAND.has(b.action) && b.ref && b.code)) return out(401, { error: "Masuk dulu atau gunakan nomor referensi dan kode akses." });
    pushQ.length = 0;
    const res = await A[b.action](u, b, event);
    const ns = pushQ.splice(0); await Promise.all(ns.map(notify));
    return out(200, res);
  } catch (e) {
    if (e instanceof RecErr || e instanceof X.Err) return out(e.c, { error: e.message });
    if (e instanceof SyntaxError) return out(400, { error: "bad request" });
    console.error(e); return out(500, { error: "Terjadi kesalahan server. Coba lagi." });
  }
};
