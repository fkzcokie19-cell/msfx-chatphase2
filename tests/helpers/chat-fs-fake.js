// Firestore TIRUAN (ES module) untuk uji browser chat MSFX. Menggantikan https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js.
// BUKAN Firestore sungguhan dan BUKAN Security Rules: ini penyimpan dokumen di memori dengan query/listener secukupnya agar KLIEN chat (index.html asli) bisa dijalankan.
// Penolakan "permission-denied" hanya dapat DISIMULASIKAN lewat window.__FS.deny(info) (mis. meniru Rules lama yang menolak field baru) — tidak pernah dilaporkan sebagai uji Rules.
const G = (window.__FS = window.__FS || { d: new Map(), L: new Set(), writes: [], reads: 0, deny: null, last: 0, id: 0 });
const now = () => { G.last = Math.max(G.last + 1, Date.now()); return G.last; };
export class Timestamp {
  constructor(ms) { this.m = ms; }
  static fromMillis(m) { return new Timestamp(m); } static now() { return new Timestamp(Date.now()); } static fromDate(d) { return new Timestamp(d.getTime()); }
  toMillis() { return this.m; } toDate() { return new Date(this.m); } get seconds() { return Math.floor(this.m / 1000); } get nanoseconds() { return (this.m % 1000) * 1e6; }
}
const SV = (k, v) => ({ __sv: k, v });
export const serverTimestamp = () => SV("ts"), arrayUnion = (...v) => SV("au", v), arrayRemove = (...v) => SV("ar", v), increment = n => SV("inc", n), deleteField = () => SV("del");
export const initializeFirestore = () => ({}), getFirestore = () => ({}), disableNetwork = async () => {}, enableNetwork = async () => {};
const segs = a => a.flatMap(x => String(x).split("/")).filter(Boolean);
const rid = () => { const c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; G.id++; let n = G.id * 7919 + 13; for (let i = 0; i < 20; i++) { n = (n * 1103515245 + 12345) & 0x7fffffff; s += c[n % c.length]; } return s; };
export const collection = (db, ...p) => { const s = segs(p); return { kind: "col", path: s.join("/"), id: s[s.length - 1] }; };
export const doc = (a, ...p) => { if (a && a.kind === "col" && !p.length) { const id = rid(); return { kind: "doc", path: a.path + "/" + id, id, parent: a.path }; } const base = a && a.kind === "col" ? a.path.split("/") : [], s = base.concat(segs(p)); return { kind: "doc", path: s.join("/"), id: s[s.length - 1], parent: s.slice(0, -1).join("/") }; };
const clone = v => v instanceof Timestamp ? new Timestamp(v.m) : Array.isArray(v) ? v.map(clone) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v;
const getIn = (o, f) => f.split(".").reduce((a, k) => (a == null ? undefined : a[k]), o);
const setIn = (o, f, v) => { const ks = f.split("."); let a = o; ks.slice(0, -1).forEach(k => { if (a[k] == null || typeof a[k] !== "object") a[k] = {}; a = a[k]; }); if (v === undefined) delete a[ks[ks.length - 1]]; else a[ks[ks.length - 1]] = v; };
const eq = (a, b) => JSON.stringify(a instanceof Timestamp ? a.m : a) === JSON.stringify(b instanceof Timestamp ? b.m : b);
const val = v => v instanceof Timestamp ? v.m : v;
function resolve(prev, data, merge) {   // terapkan sentinel; kembalikan dokumen baru
  const out = merge && prev ? clone(prev) : {};
  const put = (target, k, v, path) => {
    if (v && v.__sv) {
      const cur = getIn(target, k);
      if (v.__sv === "ts") setIn(target, k, new Timestamp(now()));
      else if (v.__sv === "au") { const a = Array.isArray(cur) ? cur.slice() : []; v.v.forEach(x => { if (!a.some(y => eq(y, x))) a.push(x); }); setIn(target, k, a); }
      else if (v.__sv === "ar") setIn(target, k, (Array.isArray(cur) ? cur : []).filter(y => !v.v.some(x => eq(x, y))));
      else if (v.__sv === "inc") setIn(target, k, (typeof cur === "number" ? cur : 0) + v.v);
      else if (v.__sv === "del") setIn(target, k, undefined);
    } else if (v && typeof v === "object" && !(v instanceof Timestamp) && !Array.isArray(v) && !path) { const o = {}; Object.entries(v).forEach(([kk, vv]) => put(o, kk, vv, true)); setIn(target, k, o); }
    else setIn(target, k, clone(v));
  };
  Object.entries(data).forEach(([k, v]) => put(out, k, v, k.includes(".") ? false : false));
  return out;
}
const err = (code, msg) => { const e = new Error(msg || code); e.code = code; e.name = "FirebaseError"; return e; };
const snapOf = (path, data) => ({ id: path.split("/").pop(), ref: { kind: "doc", path, id: path.split("/").pop(), parent: path.split("/").slice(0, -1).join("/") }, exists: () => data !== undefined, data: () => (data === undefined ? undefined : clone(data)), metadata: { fromCache: false, hasPendingWrites: false } });
export const where = (f, op, v) => ({ t: "w", f, op, v }), orderBy = (f, dir) => ({ t: "o", f, dir: dir || "asc" }), limit = n => ({ t: "l", n }), startAfter = s => ({ t: "sa", s }), endAt = v => ({ t: "ea", v });
export const query = (c, ...cons) => ({ kind: "q", col: c.kind === "q" ? c.col : c, cons: (c.kind === "q" ? c.cons : []).concat(cons) });
const cmp = (a, b) => { a = val(a); b = val(b); return a === b ? 0 : a === undefined ? -1 : b === undefined ? 1 : a < b ? -1 : 1; };
const match = (d, w) => { const x = w.f === "__name__" ? d.id : getIn(d.data, w.f), v = w.v; switch (w.op) {
  case "==": return eq(x, v); case "!=": return !eq(x, v); case "<": return x !== undefined && cmp(x, v) < 0; case "<=": return x !== undefined && cmp(x, v) <= 0;
  case ">": return x !== undefined && cmp(x, v) > 0; case ">=": return x !== undefined && cmp(x, v) >= 0; case "in": return v.some(y => eq(x, y));
  case "array-contains": return Array.isArray(x) && x.some(y => eq(y, v)); default: throw err("unimplemented", "op " + w.op); } };
function run(q) {
  G.reads++; (G.qlog = G.qlog || []).push({ path: q.col.path, where: q.cons.filter(c => c.t === "w").map(c => c.f + c.op), limit: (q.cons.find(c => c.t === "l") || {}).n || null });
  const p = q.col.path, docs = [...G.d.entries()].filter(([k]) => k.startsWith(p + "/") && !k.slice(p.length + 1).includes("/")).map(([k, v]) => ({ id: k.split("/").pop(), path: k, data: v }));
  let l = docs; const ob = q.cons.filter(c => c.t === "o");
  q.cons.filter(c => c.t === "w").forEach(w => { l = l.filter(d => match(d, w)); });
  ob.forEach(o => { l = l.filter(d => getIn(d.data, o.f) !== undefined); });   // seperti Firestore: dokumen tanpa field orderBy tidak muncul
  l.sort((a, b) => { for (const o of ob) { const c = cmp(getIn(a.data, o.f), getIn(b.data, o.f)); if (c) return o.dir === "desc" ? -c : c; } return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
  const sa = q.cons.find(c => c.t === "sa"); if (sa && ob.length) { const o = ob[0], sv = getIn(sa.s.data(), o.f); l = l.filter(d => { const c = cmp(getIn(d.data, o.f), sv); return o.dir === "desc" ? c < 0 || (c === 0 && d.id > sa.s.id) : c > 0 || (c === 0 && d.id > sa.s.id); }); }
  const ea = q.cons.find(c => c.t === "ea"); if (ea && ob.length) { const o = ob[0]; l = l.filter(d => { const c = cmp(getIn(d.data, o.f), ea.v); return o.dir === "desc" ? c >= 0 : c <= 0; }); }
  const lm = q.cons.find(c => c.t === "l"); if (lm) l = l.slice(0, lm.n);
  return l;
}
const mkQSnap = (l, prev) => { const docs = l.map(d => snapOf(d.path, d.data)), pm = prev || new Map(); const ch = [];
  l.forEach(d => { const h = JSON.stringify(d.data, (k, v) => (v instanceof Timestamp ? { t: v.m } : v)); if (!pm.has(d.path)) ch.push({ type: "added", doc: snapOf(d.path, d.data) }); else if (pm.get(d.path) !== h) ch.push({ type: "modified", doc: snapOf(d.path, d.data) }); });
  pm.forEach((h, k) => { if (!l.some(d => d.path === k)) ch.push({ type: "removed", doc: snapOf(k, undefined) }); });
  return { docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f), docChanges: () => ch, metadata: { fromCache: false, hasPendingWrites: false } }; };
const hashMap = l => new Map(l.map(d => [d.path, JSON.stringify(d.data, (k, v) => (v instanceof Timestamp ? { t: v.m } : v))]));
export const getDocs = async q => { const l = run(q.kind === "col" ? query(q) : q); return mkQSnap(l, null); };
export const getDoc = async r => { G.reads++; return snapOf(r.path, G.d.get(r.path)); };
export const getCountFromServer = async q => ({ data: () => ({ count: run(q.kind === "col" ? query(q) : q).length }) });
export const count = () => ({ k: "count" }), sum = f => ({ k: "sum", f });
export const getAggregateFromServer = async (q, spec) => { const l = run(q); return { data: () => Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, s.k === "count" ? l.length : l.reduce((a, d) => a + (+getIn(d.data, s.f) || 0), 0)])) }; };
export const onSnapshot = (t, cb, ecb) => {
  const isDoc = t.kind === "doc", q = t.kind === "col" ? query(t) : t; let prev = null, dead = false, firstDone = false;
  const emit = () => { if (dead) return; try {
    if (isDoc) { const d = G.d.get(t.path), h = JSON.stringify(d === undefined ? null : d, (k, v) => (v instanceof Timestamp ? { t: v.m } : v)); if (firstDone && prev === h) return; prev = h; firstDone = true; cb(snapOf(t.path, d)); return; }
    const l = run(q), h = hashMap(l), same = prev && prev.size === h.size && [...h].every(([k, v]) => prev.get(k) === v); if (firstDone && same) return;
    const s = mkQSnap(l, prev); prev = h; firstDone = true; cb(s); } catch (e) { ecb && ecb(e); } };
  const L = { emit }; G.L.add(L); setTimeout(emit, 0);
  return () => { dead = true; G.L.delete(L); };
};
const notify = () => { [...G.L].forEach(l => setTimeout(l.emit, 0)); };
function applyWrite(op, path, data, opts) {
  const prev = G.d.get(path);
  if (G.deny) { const r = G.deny({ op, path, data, prev: prev === undefined ? undefined : clone(prev), opts }); if (r) throw err("permission-denied", "Missing or insufficient permissions."); }
  let next;
  if (op === "delete") { G.d.delete(path); G.writes.push({ op, path }); return; }
  if (op === "update") { if (prev === undefined) throw err("not-found", "No document to update: " + path); next = clone(prev); Object.entries(data).forEach(([k, v]) => { const r = resolve(next, { [k]: v }, true); next = r; }); }
  else next = resolve(prev, data, opts && opts.merge);
  G.d.set(path, next); G.writes.push({ op, path, data: clone(data) });
}
export const setDoc = async (r, d, o) => { applyWrite("set", r.path, d, o); notify(); };
export const updateDoc = async (r, d) => { applyWrite("update", r.path, d); notify(); };
export const deleteDoc = async r => { applyWrite("delete", r.path); notify(); };
export const addDoc = async (c, d) => { const r = doc(c); applyWrite("create", r.path, d); notify(); return r; };
export const writeBatch = () => { const ops = []; const b = { set: (r, d, o) => (ops.push(["set", r, d, o]), b), update: (r, d) => (ops.push(["update", r, d]), b), delete: r => (ops.push(["delete", r]), b),
  commit: async () => { const snap = new Map(G.d); try { ops.forEach(([op, r, d, o]) => applyWrite(op, r.path, d, o)); } catch (e) { G.d = snap; throw e; } notify(); } }; return b; };
export const runTransaction = async (db, fn) => { const ops = []; const tx = { get: async r => snapOf(r.path, G.d.get(r.path)), set: (r, d, o) => (ops.push(["set", r, d, o]), tx), update: (r, d) => (ops.push(["update", r, d]), tx), delete: r => (ops.push(["delete", r]), tx) };
  const res = await fn(tx); const snap = new Map(G.d); try { ops.forEach(([op, r, d, o]) => applyWrite(op, r.path, d, o)); } catch (e) { G.d = snap; throw e; } notify(); return res; };
// bantuan uji (bukan bagian SDK): isi awal
G.seed = (path, data) => { G.d.set(path, clone(data)); };
G.ts = ms => new Timestamp(ms);
if (window.__SEED) { Object.entries(window.__SEED).forEach(([p, d]) => { const x = JSON.parse(JSON.stringify(d), (k, v) => v); const fix = o => { if (o && typeof o === "object") { if (o.__ts !== undefined) return new Timestamp(o.__ts); if (Array.isArray(o)) return o.map(fix); return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fix(v)])); } return o; }; G.d.set(p, fix(x)); }); }
