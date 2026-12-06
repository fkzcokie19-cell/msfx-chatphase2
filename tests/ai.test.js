const test = require("node:test"), assert = require("node:assert"), crypto = require("crypto");
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: "x@y", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
process.env.ANTHROPIC_API_KEY = "sk-ant-SECRET-TEST"; process.env.TWELVEDATA_KEY = "td";
const { handler } = require("../netlify/functions/_impl/ai.js");
const jr = (o, st = 200) => ({ ok: st < 400, status: st, json: async () => o });
const candles = { values: Array.from({ length: 40 }, (_, i) => ({ datetime: "2026-10-13 " + String(i % 24).padStart(2, "0") + ":00:00", open: "2650", high: "2655", low: "2645", close: "2650.5" })) };
let anth, role, n = 0, sent, logs, prov, gurl = "", ghdr = {};
global.fetch = async (url, o = {}) => {
  url = String(url);
  if (url.includes("oauth2")) return jr({ access_token: "t", expires_in: 3600 });
  if (url.includes("accounts:lookup")) return jr({ users: [{ localId: "u" + n, emailVerified: true }] });
  if (url.includes(":commit")) return jr({ writeResults: [{ transformResults: [{ integerValue: "1" }] }] });
  if (url.includes(":runQuery")) return jr([{}]);
  if (url.includes("/profiles/")) return jr({ fields: { role: { stringValue: role } } });
  if (url.includes("twelvedata")) return jr(candles);
  if (url.includes("anthropic")) { prov = "anthropic"; sent = JSON.parse(o.body); return anth(o); }
  if (url.includes("generativelanguage.googleapis.com")) { prov = "gemini"; gurl = url; ghdr = o.headers || {}; sent = JSON.parse(o.body); return anth(o); }
  throw new Error("unexpected " + url);
};
const call = async q => { n++; logs = []; const se = console.error; console.error = (...a) => logs.push(a.join(" ")); try { return await handler({ httpMethod: "POST", headers: { authorization: "Bearer tok" }, body: typeof q === "string" && q.startsWith("RAW:") ? q.slice(4) : JSON.stringify({ q }) }); } finally { console.error = se; } };
const ok = text => () => jr({ content: [{ type: "text", text }] });
const analysis = JSON.stringify({ kind: "analysis", bias: { label: "Bullish", text: "x" }, levels: { resistance: "1 - 2", support: "0 - 1", snr: { zone: "", note: "" } }, scenarios: { buy: {}, sell: {} }, setup: "", summary: "s" });
for (const q of ["Halo, perkenalkan MSFX AI.", "Tampilkan key level terbaru.", "Analisis bias XAUUSD."]) test("sukses: " + q, async () => {
  role = "MEMBER"; anth = ok(q.startsWith("Halo") ? JSON.stringify({ kind: "text", text: "Halo" }) : analysis);
  const r = await call(q), b = JSON.parse(r.body); assert.equal(r.statusCode, 200); assert.equal(b.status, "ok");
  assert.equal(sent.model, "claude-sonnet-5-5"); assert.ok(sent.max_tokens > 0 && sent.system && sent.messages[0].role === "user");
});
test("input kosong / invalid / terlalu panjang -> 400 informatif, tanpa memanggil provider", async () => {
  anth = () => { throw new Error("tidak boleh dipanggil"); };
  for (const q of ["", "   ", null, 5, "x".repeat(501), "RAW:{bad", "RAW:"]) { const r = await call(q), b = JSON.parse(r.body); assert.equal(r.statusCode, q === "RAW:" ? 400 : 400, String(q)); assert.ok(b.detail); }
});
test("provider 400 credit habis: staf melihat sebab, member tidak melihat detail; log aman", async () => {
  anth = () => jr({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." }, request_id: "req_1" }, 400);
  role = "ADMIN"; let r = await call("Halo"), b = JSON.parse(r.body); assert.equal(r.statusCode, 502); assert.match(b.detail, /kredit|billing/i); assert.equal(b.providerStatus, 400);
  assert.ok(logs.some(l => l.includes("credit balance")) && !logs.join().includes("SECRET"));
  role = "MEMBER"; r = await call("Halo"); b = JSON.parse(r.body); assert.doesNotMatch(r.body, /credit|invalid_request/); assert.match(b.detail, /kode 400/);
});
test("provider 400 lain (staf) menampilkan pesan provider", async () => {
  anth = () => jr({ error: { type: "invalid_request_error", message: "max_tokens: bad" } }, 400); role = "ADMIN";
  const b = JSON.parse((await call("Halo")).body); assert.match(b.detail, /max_tokens: bad/);
});
test("model tidak dikenal 404", async () => { anth = () => jr({ error: { type: "not_found_error", message: "model: xyz" } }, 404); role = "ADMIN"; assert.match(JSON.parse((await call("Halo")).body).detail, /AI_MODEL/); });
test("401 key ditolak, 429, 529", async () => {
  role = "ADMIN";
  anth = () => jr({ error: { type: "authentication_error", message: "invalid x-api-key" } }, 401); assert.match(JSON.parse((await call("Halo")).body).detail, /ANTHROPIC_API_KEY/);
  anth = () => jr({ error: { type: "rate_limit_error", message: "r" } }, 429); assert.match(JSON.parse((await call("Halo")).body).detail, /429/);
  anth = () => jr({ error: { type: "overloaded_error", message: "o" } }, 529); assert.match(JSON.parse((await call("Halo")).body).detail, /529/);
});
test("body error non-JSON dari provider tidak membuat crash", async () => { anth = () => ({ ok: false, status: 400, json: async () => { throw new Error("x"); } }); role = "ADMIN"; const r = await call("Halo"); assert.equal(r.statusCode, 502); });
test("timeout -> 504; jaringan -> 502", async () => {
  role = "MEMBER"; anth = () => { const e = new Error("a"); e.name = "AbortError"; throw e; }; assert.equal((await call("Halo")).statusCode, 504);
  anth = () => { throw new Error("ECONNRESET sk-ant-SECRET-TEST"); }; const r = await call("Halo"); assert.equal(r.statusCode, 502); assert.ok(!r.body.includes("SECRET"));
});
test("format jawaban model tidak valid -> 502 informatif", async () => { anth = ok("bukan json"); role = "MEMBER"; const r = await call("Halo"); assert.equal(r.statusCode, 502); assert.match(JSON.parse(r.body).detail, /tidak valid/); });

/* ---- penyedia model bisa ditukar tanpa mengubah kode (ai.js) ---- */
const GOK = text => () => jr({ candidates: [{ content: { parts: [{ text }] } }] });
const KG = ["GEMINI", "API", "KEY"].join("_"), KA = ["ANTHROPIC", "API", "KEY"].join("_");
const anthKey = process.env[KA];

test("Gemini: dipakai bila kuncinya ada, keluaran JSON tetap sesuai kontrak klien", async () => {
  process.env[KG] = "AIza-uji"; delete process.env[KA];
  role = "MEMBER"; anth = GOK(analysis);
  const r = await call("Analisis bias XAUUSD."), b = JSON.parse(r.body);
  assert.equal(r.statusCode, 200); assert.equal(b.status, "ok");
  assert.equal(prov, "gemini");
  assert.equal(b.result.kind, "analysis");          // kontrak klien TIDAK berubah
  assert.equal(b.result.bias.label, "Bullish");
  assert.equal(b.meta.provider, "gemini");
  assert.equal(sent.generationConfig.responseMimeType, "application/json");   // JSON murni diminta
  assert.ok(sent.systemInstruction && sent.contents[0].parts[0].text.includes("PERTANYAAN MEMBER"));
  assert.ok(/x-goog-api-key/i.test(Object.keys(ghdr).join(",")), "kunci lewat header");
  assert.ok(!gurl.includes("AIza-uji"), "kunci tidak pernah di URL");
});
test("Gemini: kedua kunci ada -> Gemini didahulukan; AI_PROVIDER memaksa", async () => {
  process.env[KG] = "AIza-uji"; process.env[KA] = anthKey;
  role = "MEMBER"; anth = GOK(analysis);
  await call("Analisis bias XAUUSD."); assert.equal(prov, "gemini");
  process.env.AI_PROVIDER = "anthropic"; anth = ok(analysis);
  await call("Analisis bias XAUUSD."); assert.equal(prov, "anthropic");
  delete process.env.AI_PROVIDER;
});
test("Gemini: error dipetakan ke environment variable yang benar", async () => {
  process.env[KG] = "AIza-uji"; delete process.env[KA]; role = "ADMIN";
  anth = () => jr({ error: { status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." } }, 400);
  assert.match(JSON.parse((await call("Halo")).body).detail, /GEMINI_API_KEY/);
  anth = () => jr({ error: { status: "NOT_FOUND", message: "models/x is not found for API version v1beta" } }, 404);
  assert.match(JSON.parse((await call("Halo")).body).detail, /AI_MODEL_GEMINI/);
  anth = () => jr({ error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } }, 429);
  assert.match(JSON.parse((await call("Halo")).body).detail, /paket gratis Gemini/i);
});
test("Gemini: jawaban diblokir filter (200 tanpa teks) terdeteksi, bukan diam tanpa sebab", async () => {
  process.env[KG] = "AIza-uji"; delete process.env[KA]; role = "MEMBER";
  anth = () => jr({ candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] });
  const r = await call("Halo"); assert.equal(r.statusCode, 502);
  assert.match(JSON.parse(r.body).detail, /SAFETY/);
});
test("tanpa kunci mana pun -> not_configured, provider tidak dipanggil", async () => {
  delete process.env[KG]; delete process.env[KA]; role = "MEMBER";
  anth = () => { throw new Error("tidak boleh dipanggil"); };
  const r = await call("Halo"), b = JSON.parse(r.body);
  assert.equal(r.statusCode, 503); assert.equal(b.status, "not_configured");
  assert.match(b.detail, /GEMINI_API_KEY/); assert.match(b.detail, /ANTHROPIC_API_KEY/);
  process.env[KA] = anthKey;   // kembalikan untuk uji lain
});
