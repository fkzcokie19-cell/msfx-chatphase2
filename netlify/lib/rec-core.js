// MSFX Recruitment (v35) — logika MURNI (tanpa jaringan): state machine status, tanggal probation, scoring pre-test, rubrik final, validasi input.
// Dipakai oleh netlify/functions/recruit.js dan diuji di tests/recruit.test.js.
"use strict";
const crypto = require("crypto");

const DAY = 86400e3, WIB = 7 * 3600e3, PROB_DAYS = 30;
const DIVISIONS = {
  analyst: "TRADING & MARKET ANALYST",
  moderator: "COMMUNITY & MODERATOR",
  content: "CONTENT & EDUCATION",
  growth: "PARTNERSHIP & GROWTH",
};
const COMP_TYPES = { volunteer: "Volunteer", paid: "Paid Position", incentive: "Incentive/Commission-Based", mixed: "Mixed Arrangement" };
const JOB_STATUS = ["draft", "open", "closed", "archived"];
const STATUS_LABEL = { applied: "Applied", screening: "Screening", pretest: "Pre-Test", interview: "Interview", probation: "Probation", final_review: "Final Review", accepted: "Accepted", rejected: "Rejected", extended: "Extended Probation", withdrawn: "Withdrawn" };
const TERMINAL = ["accepted", "rejected", "withdrawn"];
const NEXT = {
  applied: ["screening", "rejected"],
  screening: ["pretest", "rejected"],
  pretest: ["interview", "probation", "rejected"],
  interview: ["probation", "rejected"],
  probation: ["final_review", "rejected"],
  final_review: ["accepted", "rejected", "extended"],
  extended: ["final_review", "rejected"],
};
const DECISIONS = ["accepted", "rejected", "extended"];
const DEFAULT_RUBRIC = {
  threshold: 75,
  criteria: [
    { key: "quality", label: "Kualitas pekerjaan dan hasil tugas", weight: 30 },
    { key: "discipline", label: "Disiplin dan konsistensi", weight: 20 },
    { key: "skill", label: "Kemampuan sesuai divisi", weight: 20 },
    { key: "communication", label: "Komunikasi dan kerja sama", weight: 15 },
    { key: "integrity", label: "Integritas dan tanggung jawab", weight: 15 },
  ],
};
const DEFAULT_TEST = { enabled: true, count: 10, timeLimitMin: 30, deadlineDays: 7, maxAttempts: 2, passScore: 70, shuffle: true };

class RecErr extends Error { constructor(c, m) { super(m); this.c = c; } }
const bad = m => new RecErr(400, m);

// ---------- validasi dasar ----------
function str(v, label, min, max) {
  v = String(v == null ? "" : v).replace(/\u0000/g, "").trim();
  if (v.length < min) throw bad(`${label} wajib diisi${min > 1 ? " (min. " + min + " karakter)" : ""}.`);
  if (v.length > max) throw bad(`${label} terlalu panjang (maks. ${max} karakter).`);
  return v;
}
function email(v) {
  v = str(v, "Email", 5, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw bad("Format email tidak valid.");
  return v;
}
function url(v, label) {
  v = String(v == null ? "" : v).trim(); if (!v) return "";
  if (v.length > 300) throw bad(`${label} terlalu panjang.`);
  let u; try { u = new URL(v); } catch { throw bad(`${label} bukan tautan yang valid.`); }
  if (u.protocol !== "https:" || !u.hostname.includes(".") || u.username || u.password) throw bad(`${label} harus tautan https:// yang valid.`);
  return u.toString();
}
const oneOf = (v, list, label) => { if (!list.includes(v)) throw bad(`${label} tidak valid.`); return v; };
const intIn = (v, lo, hi, label) => { v = Number(v); if (!Number.isInteger(v) || v < lo || v > hi) throw bad(`${label} harus bilangan bulat ${lo}–${hi}.`); return v; };
const lines = (v, label, maxN, maxLen) => {
  const a = (Array.isArray(v) ? v : String(v || "").split("\n")).map(s => String(s).trim()).filter(Boolean);
  if (a.length > maxN) throw bad(`${label}: maksimal ${maxN} baris.`);
  return a.map(s => str(s, label, 1, maxLen));
};
// Email dinormalkan untuk anti-ganda: huruf kecil; untuk gmail/googlemail titik & +alias dibuang.
function normEmail(e) {
  e = String(e).trim().toLowerCase(); const [l, d] = e.split("@");
  if (d === "gmail.com" || d === "googlemail.com") return l.split("+")[0].replace(/\./g, "") + "@gmail.com";
  return l.split("+")[0] + "@" + d;
}
const emailHash = e => crypto.createHash("sha256").update("msfx-rec:" + normEmail(e)).digest("hex");
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");

// ---------- ID & kode akses ----------
const B32 = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // tanpa karakter ambigu (0/O, 1/I/L)
const rnd32 = n => Array.from(crypto.randomBytes(n), b => B32[b % B32.length]).join("");
// ID aplikasi = nomor referensi. Bagian waktu dibalik (terbaru dulu) agar urutan nama dokumen = terbaru → terlama tanpa indeks komposit.
function newAppId(now = Date.now()) {
  const sec = Math.floor(now / 1000) - 1704067200;   // detik sejak 2024-01-01
  const rev = Math.max(0, 2 ** 32 - 1 - sec).toString(36).padStart(7, "0");
  return `msfx-${rev}-${rnd32(6).toLowerCase()}`;
}
const refDisplay = id => String(id).toUpperCase();
const normRef = r => String(r || "").trim().toLowerCase();
const REF_RE = /^msfx-[0-9a-z]{7}-[0-9a-z]{6}$/;
function newCode() { const c = rnd32(12); return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`; }
const normCode = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const codeHash = c => sha("msfx-code:" + normCode(c));
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

// ---------- tanggal (WIB, hari kalender) ----------
// Tanggal "YYYY-MM-DD" → ms awal hari (00:00 WIB). null bila tidak valid (termasuk 2026-02-30).
function dateWIB(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3], t = Date.UTC(y, mo - 1, d), c = new Date(t);
  if (c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) return null;
  return t - WIB;
}
const fmtDateWIB = ms => new Date(ms + WIB).toISOString().slice(0, 10);
const todayStartWIB = now => Math.floor((now + WIB) / DAY) * DAY - WIB;
// Probation 30 hari kalender: hari ke-1 = tanggal mulai, hari ke-30 = mulai + 29 hari. Berakhir 23:59:59.999 WIB hari ke-30.
function probWindow(startMs, days = PROB_DAYS) { return { startAt: startMs, endAt: startMs + days * DAY - 1, days }; }
function probDay(now, startMs, endMs) {
  const total = Math.round((endMs + 1 - startMs) / DAY);
  if (now < startMs) return { day: 0, total, week: 0, state: "not_started" };
  const day = Math.floor((now - startMs) / DAY) + 1;
  if (day > total) return { day: total, total, week: weekOf(Math.min(day, PROB_DAYS)), state: "ended" };
  return { day, total, week: weekOf(day), state: "running" };
}
const weekOf = d => d <= 0 ? 0 : d <= 7 ? 1 : d <= 14 ? 2 : d <= 21 ? 3 : 4;
// Progres = 50% penyelesaian tugas (dikirim/dinilai ÷ total tugas) + 50% waktu berjalan. Tanpa tugas → 100% berdasarkan waktu. Bukan angka statis.
function probProgress(day, total, tasks) {
  const t = total > 0 ? Math.min(1, Math.max(0, day) / total) : 0;
  if (!tasks || !tasks.length) return Math.round(t * 100);
  const done = tasks.filter(x => ["submitted", "reviewed"].includes(x.status)).length / tasks.length;
  return Math.round((0.5 * done + 0.5 * t) * 100);
}

// ---------- state machine status ----------
// ctx: { job, testPassed, interviewDone, probDay (hasil probDay) }
function checkTransition(from, to, ctx = {}) {
  if (TERMINAL.includes(from)) return { ok: false, why: "Status akhir tidak dapat diubah." };
  if (!NEXT[from] || !NEXT[from].includes(to)) return { ok: false, why: `Transisi ${STATUS_LABEL[from]} → ${STATUS_LABEL[to]} tidak diizinkan.` };
  const job = ctx.job || {};
  if (from === "pretest" && (to === "interview" || to === "probation")) {
    if (!ctx.testPassed) return { ok: false, why: "Pre-test belum berstatus Passed." };
    if (to === "interview" && !job.interviewEnabled) return { ok: false, why: "Interview tidak diaktifkan untuk posisi ini." };
    if (to === "probation" && job.interviewEnabled) return { ok: false, why: "Posisi ini mensyaratkan interview sebelum probation." };
  }
  if (from === "interview" && to === "probation" && !ctx.interviewDone) return { ok: false, why: "Interview belum berstatus selesai." };
  if ((from === "probation" || from === "extended") && to === "final_review") {
    const p = ctx.probDay; if (!p || p.state !== "ended" && p.day < p.total) return { ok: false, why: "Final Review baru dapat dibuka setelah hari terakhir probation." };
  }
  return { ok: true };
}

// ---------- rubrik & skor final ----------
function validateRubric(r) {
  if (!r || !Array.isArray(r.criteria)) throw bad("Rubrik tidak valid.");
  if (r.criteria.length < 2 || r.criteria.length > 8) throw bad("Rubrik harus punya 2–8 kriteria.");
  const keys = new Set(); let sum = 0;
  const criteria = r.criteria.map(c => {
    const key = str(c.key, "Kunci kriteria", 2, 20); if (!/^[a-z0-9_]+$/.test(key)) throw bad("Kunci kriteria hanya a-z, 0-9, _.");
    if (keys.has(key)) throw bad("Kunci kriteria ganda."); keys.add(key);
    const w = Number(c.weight); if (!Number.isFinite(w) || w < 0 || w > 100) throw bad("Bobot harus 0–100.");
    sum += w; return { key, label: str(c.label, "Nama kriteria", 2, 80), weight: Math.round(w * 100) / 100 };
  });
  if (Math.abs(sum - 100) > 1e-6) throw bad(`Total bobot harus tepat 100% (sekarang ${Math.round(sum * 100) / 100}%).`);
  const threshold = Number(r.threshold); if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) throw bad("Passing threshold harus 0–100.");
  return { threshold, criteria };
}
function finalScore(rubric, scores) {
  const rb = validateRubric(rubric); let t = 0; const out = {};
  for (const c of rb.criteria) {
    const v = Number(scores && scores[c.key]);
    if (scores == null || scores[c.key] === "" || scores[c.key] == null || !Number.isFinite(v) || v < 0 || v > 100) throw bad(`Nilai "${c.label}" harus 0–100.`);
    out[c.key] = v; t += v * c.weight / 100;
  }
  return { scores: out, total: Math.round(t * 100) / 100, pass: t >= rb.threshold, threshold: rb.threshold };
}

// ---------- pre-test ----------
const normAns = s => String(s == null ? "" : s).toLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim();
function pickQuestions(pool, count, shuffle = true, rand = n => crypto.randomInt(n)) {
  const a = pool.slice().sort((x, y) => (x.order || 0) - (y.order || 0) || (x.id < y.id ? -1 : 1));
  if (shuffle) for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, count);
}
// Soal untuk klien: TANPA kunci jawaban. Opsi diacak tetapi membawa indeks asli (i) agar server bisa menilai.
function publicQuestion(q, shuffle = true, rand = n => crypto.randomInt(n)) {
  const o = { id: q.id, type: q.type, text: q.text, points: q.points };
  if (q.type === "mcq") {
    const opts = q.options.map((t, i) => ({ i, t }));
    if (shuffle) for (let i = opts.length - 1; i > 0; i--) { const j = rand(i + 1); [opts[i], opts[j]] = [opts[j], opts[i]]; }
    o.options = opts;
  }
  return o;
}
// questions: snapshot yang disimpan di attempt (dengan kunci). answers: { qid: jawaban } dari klien. Skor hanya dihitung di sini.
function gradeAttempt(questions, answers) {
  answers = answers && typeof answers === "object" ? answers : {};
  let auto = 0, autoMax = 0, essayMax = 0; const pending = [], detail = {};
  for (const q of questions) {
    const a = Object.prototype.hasOwnProperty.call(answers, q.id) ? answers[q.id] : undefined;
    if (q.type === "essay") { essayMax += q.points; pending.push(q.id); detail[q.id] = { pending: true }; continue; }
    autoMax += q.points; let ok = false;
    if (q.type === "mcq") ok = Number.isInteger(a) && a === q.answer;
    else if (q.type === "short") { const n = normAns(a); ok = n.length > 0 && (q.accept || []).some(x => normAns(x) === n); }
    if (ok) auto += q.points; detail[q.id] = { ok, pts: ok ? q.points : 0 };
  }
  return { auto, autoMax, essayMax, pending, detail };
}
// Hasil akhir attempt. essayGrades: { qid: poin } (wajib lengkap bila ada essay).
function attemptResult(g, passScore, essayGrades) {
  const max = g.autoMax + g.essayMax; if (max <= 0) throw bad("Tes tidak memiliki soal bernilai.");
  if (g.pending.length && !essayGrades) return { status: "pending_review", scorePct: null };
  let pts = g.auto;
  if (g.pending.length) for (const id of g.pending) { const p = Number(essayGrades[id]); if (!Number.isFinite(p) || p < 0) throw bad("Nilai essay tidak lengkap."); pts += p; }
  const scorePct = Math.round(pts / max * 10000) / 100;
  return { status: scorePct >= passScore ? "passed" : "failed", scorePct, points: pts, max };
}
function validateQuestion(b) {
  const type = oneOf(b.type, ["mcq", "short", "essay"], "Tipe soal");
  const q = { type, text: str(b.text, "Teks soal", 5, 1500), points: intIn(b.points, 1, 100, "Poin"), division: oneOf(b.division, Object.keys(DIVISIONS), "Divisi"), active: b.active !== false, order: intIn(b.order == null ? 0 : b.order, 0, 9999, "Urutan") };
  if (b.jobId) q.jobId = str(b.jobId, "Job", 1, 60);
  if (type === "mcq") {
    const opts = (Array.isArray(b.options) ? b.options : []).map(o => str(o, "Opsi", 1, 300));
    if (opts.length < 2 || opts.length > 6) throw bad("Pilihan ganda butuh 2–6 opsi.");
    q.options = opts; q.answer = intIn(b.answer, 0, opts.length - 1, "Kunci jawaban");
  } else if (type === "short") {
    const acc = lines(b.accept, "Jawaban diterima", 10, 200); if (!acc.length) throw bad("Isi minimal 1 jawaban yang diterima.");
    q.accept = acc;
  }
  return q;
}

// ---------- pekerjaan / lowongan ----------
function validateTest(t) {
  t = Object.assign({}, DEFAULT_TEST, t || {});
  return { enabled: t.enabled !== false, count: intIn(t.count, 1, 60, "Jumlah soal"), timeLimitMin: intIn(t.timeLimitMin, 0, 240, "Batas waktu (menit; 0 = tanpa batas)"), deadlineDays: intIn(t.deadlineDays, 1, 60, "Deadline tes (hari)"), maxAttempts: intIn(t.maxAttempts, 1, 5, "Batas percobaan"), passScore: intIn(t.passScore, 1, 100, "Passing score"), shuffle: t.shuffle !== false };
}
function validateJob(b, forOpen) {
  const j = {
    title: str(b.title, "Nama posisi", 3, 80), division: oneOf(b.division, Object.keys(DIVISIONS), "Divisi"), summary: str(b.summary, "Ringkasan", 10, 600),
    responsibilities: lines(b.responsibilities, "Tanggung jawab", 12, 240), requirements: lines(b.requirements, "Persyaratan", 12, 240), selection: lines(b.selection, "Tahapan seleksi", 10, 240),
    status: oneOf(b.status || "draft", JOB_STATUS, "Status lowongan"), order: intIn(b.order == null ? 0 : b.order, 0, 999, "Urutan"),
    compType: oneOf(b.compType, Object.keys(COMP_TYPES), "Jenis kompensasi"), compCurrency: String(b.compCurrency || "").trim().toUpperCase().slice(0, 6),
    compAmount: str(b.compAmount, "Nominal/formula", 0, 300), compSchedule: str(b.compSchedule, "Jadwal pembayaran", 0, 200), compBasis: str(b.compBasis, "Dasar perhitungan insentif", 0, 600),
    compEligibility: str(b.compEligibility, "Syarat kelayakan", 0, 400), compTerms: str(b.compTerms, "Ketentuan pekerjaan", 0, 800), compConfirmed: b.compConfirmed === true,
    interviewEnabled: b.interviewEnabled === true, test: validateTest(b.test),
  };
  if (j.compCurrency && !/^[A-Z]{3,6}$/.test(j.compCurrency)) throw bad("Mata uang tidak valid (contoh: IDR, USD).");
  if (j.compType !== "volunteer") {   // jangan mengarang nominal: posisi berbayar/insentif wajib punya informasi yang diisi admin sebelum dibuka
    if (j.status === "open" && !(j.compAmount || j.compBasis)) throw bad("Posisi berbayar/insentif: isi nominal/formula atau dasar perhitungan sebelum dibuka.");
    if (j.status === "open" && j.compType !== "paid" && !j.compBasis) throw bad("Isi dasar perhitungan insentif/komisi beserta aturan validasinya.");
  }
  if (j.status === "open" && !j.compConfirmed) throw bad("Centang konfirmasi bahwa informasi kompensasi sudah benar sebelum membuka lowongan.");
  if (j.status === "open" && !j.requirements.length) throw bad("Isi persyaratan posisi sebelum dibuka.");
  return j;
}
const compPublic = j => ({ compType: j.compType, compCurrency: j.compCurrency || "", compAmount: j.compAmount || "", compSchedule: j.compSchedule || "", compBasis: j.compBasis || "", compEligibility: j.compEligibility || "", compTerms: j.compTerms || "" });
const compEqual = (a, b) => JSON.stringify(compPublic(a)) === JSON.stringify(compPublic(b));

// Form lamaran
function validateApplication(b) {
  const a = {
    name: str(b.name, "Nama lengkap", 2, 80), jobId: str(b.jobId, "Posisi", 1, 60),
    experience: str(b.experience, "Pengalaman relevan", 10, 1500), skills: str(b.skills, "Skill utama", 3, 400), reason: str(b.reason, "Alasan bergabung", 20, 1500),
    availability: str(b.availability, "Ketersediaan waktu", 3, 300), portfolio: url(b.portfolio, "Portfolio"),
  };
  if (b.agreeRules !== true) throw bad("Anda harus menyetujui aturan recruitment.");
  if (b.agreePrivacy !== true) throw bad("Anda harus menyetujui privacy notice.");
  return a;
}

module.exports = {
  DAY, WIB, PROB_DAYS, DIVISIONS, COMP_TYPES, JOB_STATUS, STATUS_LABEL, TERMINAL, NEXT, DECISIONS, DEFAULT_RUBRIC, DEFAULT_TEST, RecErr, bad,
  str, email, url, oneOf, intIn, lines, normEmail, emailHash, sha, newAppId, refDisplay, normRef, REF_RE, newCode, normCode, codeHash, safeEq, rnd32,
  dateWIB, fmtDateWIB, todayStartWIB, probWindow, probDay, weekOf, probProgress, checkTransition, validateRubric, finalScore,
  pickQuestions, publicQuestion, gradeAttempt, attemptResult, validateQuestion, validateTest, validateJob, validateApplication, compPublic, compEqual,
};
