// Penyedia model AI — satu pintu untuk SELURUH backend MSFX.
// ============================================================================
// KENAPA ADA
//   Dua tempat memanggil model: ai.js (panel MSFX AI, keluaran JSON analisis)
//   dan companion.js (bot yang ikut bercakap di room). Tanpa pustaka ini
//   keduanya akan punya logika penyedia sendiri-sendiri, dan pindah dari
//   Claude ke Gemini berarti mengubah dua berkas dengan dua cara berbeda.
//
// MEMILIH PENYEDIA
//   Tanpa mengubah kode sama sekali — cukup isi kunci di environment:
//     GEMINI_API_KEY      Google AI Studio (punya paket gratis)
//     ANTHROPIC_API_KEY   Claude (berbayar)
//   Kalau keduanya ada, Gemini didahulukan karena gratis. AI_PROVIDER
//   ("gemini" | "anthropic") memaksa pilihan. Tanpa kunci mana pun, provider()
//   mengembalikan null dan pemanggil WAJIB menyatakan belum terkonfigurasi —
//   jangan pernah mengarang jawaban.
//
// DUA JEBAKAN GEMINI YANG SUDAH DITANGANI DI SINI
// 1. Token "berpikir" IKUT memakan maxOutputTokens. Gemini 3.x berpikir secara
//    bawaan, jadi batas output yang pas-pasan bisa habis sebelum jawaban sempat
//    keluar: hasilnya finishReason MAX_TOKENS dengan teks KOSONG. Karena itu
//    thinkingLevel diturunkan ke "low" dan batas output dilonggarkan.
//    Sumber: ai.google.dev/gemini-api/docs/generate-content/thinking
// 2. Tidak semua model menerima nilai thinkingConfig yang sama —
//    gemini-3.8-flash MENOLAK "minimal" dengan 400. Kalau provider menolak
//    gara-gara itu, permintaan diulang tanpa thinkingConfig sama sekali.
//
// CATATAN PENTING TENTANG GEMINI
//   Jawaban yang diblokir filter keamanan TIDAK datang sebagai error HTTP; ia
//   datang sebagai 200 dengan kandidat tanpa teks. Kalau itu tidak ditangani,
//   gejalanya di aplikasi adalah "AI diam tanpa sebab" dan mustahil
//   didiagnosis. ask() mengembalikannya sebagai { text: "", blocked: <alasan> }.
"use strict";

/* "low" dipilih sebagai bawaan: didukung paling luas di model Gemini 3.x dan
   menekan biaya + latensi. "minimal" sengaja TIDAK dipakai sebagai bawaan
   karena gemini-3.8-flash menolaknya. Isi AI_THINKING="off" untuk tidak
   mengirim thinkingConfig sama sekali. */
/* "minimal" = paling cepat, dan DIDUKUNG oleh model bawaan di bawah.
   Kalau model lain dipakai dan menolak nilainya, ask() turun bertahap sendiri
   (minimal -> low -> tanpa thinkingConfig) alih-alih gagal. */
const THINK = () => String(process.env.AI_THINKING || "minimal").trim().toLowerCase();
const THINK_CHAIN = t => (t === "off" ? [null] : t === "minimal" ? ["minimal", "low", null] : [t, null]);
const RETRY_STATUS = new Set([429, 500, 502, 503, 529]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const MODEL_A = () => process.env.AI_MODEL || "claude-sonnet-5-5";
/* Bawaan diganti ke flash-lite pada 28 Okt 2026 setelah panel MSFX AI dan bot
   Companion sama-sama kena model_timeout di perangkat nyata. gemini-3.8-flash
   adalah model BERPIKIR yang tidak menerima thinkingLevel "minimal" (hanya
   "low"), sehingga jawabannya kerap lewat dari 22 detik dan fungsi Netlify
   keburu menyerah. flash-lite adalah model tercepat Google dan menerima
   "minimal". Bisa dikembalikan lewat AI_MODEL_GEMINI kapan saja. */
const MODEL_G = () => process.env.AI_MODEL_GEMINI || "gemini-3.5-flash-lite";

function provider() {
  const want = String(process.env.AI_PROVIDER || "").trim().toLowerCase();
  const g = !!process.env.GEMINI_API_KEY, a = !!process.env.ANTHROPIC_API_KEY;
  if (want === "gemini") return g ? "gemini" : null;
  if (want === "anthropic") return a ? "anthropic" : null;
  return g ? "gemini" : a ? "anthropic" : null;
}
const modelOf = p => (p === "gemini" ? MODEL_G() : MODEL_A());
const keyEnvOf = p => (p === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY");
const modelEnvOf = p => (p === "gemini" ? "AI_MODEL_GEMINI" : "AI_MODEL");

/* ask() -> { ok, status, j, text, blocked }
   ok=false berarti provider menolak (pakai describeError). ok=true dengan text
   kosong berarti diblokir/kosong — pemanggil tidak boleh menulis apa pun.
   opsi: { system, user, maxTokens, json, signal }
     json=true  -> minta keluaran JSON murni (dipakai ai.js) */
async function askOnce(p, o) {
  const maxTokens = o.maxTokens || 500;
  if (p === "gemini") {
    const call = async think => {
      const gen = { maxOutputTokens: maxTokens, temperature: o.temperature == null ? 0.8 : o.temperature };
      if (o.json) gen.responseMimeType = "application/json";
      if (think) gen.thinkingConfig = { thinkingLevel: think };
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL_G())}:generateContent`,
        { method: "POST", signal: o.signal,
          // Kunci lewat HEADER, bukan query string: query string gampang ikut
          // tercatat di log proxy/akses.
          headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: o.system }] },
            contents: [{ role: "user", parts: [{ text: o.user }] }],
            generationConfig: gen
          }) });
      return { r, j: await r.json().catch(() => ({})) };
    };
    /* Turun bertahap: minimal -> low -> tanpa thinkingConfig. Versi sebelumnya
       langsung melepas thinkingConfig begitu ditolak, yang justru mengembalikan
       model ke mode berpikir penuh — persis penyebab timeout yang mau dihindari. */
    const chain = THINK_CHAIN(THINK());
    let r, j, i = 0;
    for (;;) {
      ({ r, j } = await call(chain[i]));
      const thinkErr = !r.ok && r.status === 400 && /thinking/i.test(JSON.stringify((j && j.error) || {}));
      if (!thinkErr || i >= chain.length - 1) break;
      i++;
    }
    if (!r.ok) return { ok: false, status: r.status, j };
    const c = (j.candidates || [])[0] || {};
    const text = ((c.content || {}).parts || []).map(x => x && x.text).filter(Boolean).join("");
    if (!text) return { ok: true, status: 200, j, text: "", blocked: String(c.finishReason || (j.promptFeedback || {}).blockReason || "EMPTY").slice(0, 40) };
    return { ok: true, status: 200, j, text };
  }
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: o.signal,
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL_A(), max_tokens: maxTokens, system: o.system, messages: [{ role: "user", content: o.user }] })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, status: r.status, j };
  return { ok: true, status: 200, j, text: ((j.content || []).find(c => c.type === "text") || {}).text || "" };
}

/* Terjemahkan error provider jadi sebab yang bisa DITINDAKLANJUTI, menyebut
   nama environment variable yang tepat untuk penyedia yang sedang dipakai.
   Mengembalikan data; pemanggil yang menyusun badan responsnya sendiri. */
function describeError(p, status, j) {
  const e = (j && j.error) || {};
  const type = String(e.type || e.status || "").slice(0, 60);
  const message = String(e.message || "").replace(/[\u0000-\u001f]/g, " ").slice(0, 300);
  const keyEnv = keyEnvOf(p), modEnv = modelEnvOf(p);
  let detail = "Model AI tidak merespons (" + status + ").";
  if (/credit balance|billing/i.test(message))
    detail = "Saldo/kredit API model AI habis atau billing belum aktif (provider " + status + ").";
  else if (/API_KEY_INVALID|api key not valid|invalid x-api-key/i.test(message) || status === 401 || status === 403)
    detail = "API key model AI ditolak provider (" + status + "). Periksa " + keyEnv + ".";
  else if (status === 404 || (/model/i.test(message) && /not.?found|invalid|unknown|does not exist|is not found/i.test(message)))
    detail = "Nama model AI tidak dikenali provider (" + status + "). Periksa " + modEnv + ": " + modelOf(p) + ".";
  else if (status === 429 || /RESOURCE_EXHAUSTED/i.test(type))
    detail = "Kuota/rate limit provider model AI tercapai (429)." + (p === "gemini" ? " Paket gratis Gemini punya batas per menit dan per hari." : "");
  else if (status === 400)
    detail = "Permintaan ke model AI ditolak provider (400" + (type ? ", " + type : "") + (message ? ": " + message : "") + ").";
  else if (status >= 500)
    detail = "Layanan model AI sedang bermasalah (" + status + ")." + (p === "gemini" ? " Gemini sedang sibuk; sudah dicoba ulang otomatis beberapa kali." : " Coba lagi.");
  return { detail, type, message, keyEnv, modEnv, model: modelOf(p) };
}

/* Status sementara (overload/rate limit) diulang otomatis. Gemini free tier
   cukup sering menjawab 503 UNAVAILABLE saat sibuk, dan memaksa pengguna
   menekan "Coba lagi" untuk sesuatu yang bisa kita tangani sendiri itu buruk. */
async function ask(p, o) {
  /* Dibatasi 2, bukan lebih: fungsi Netlify punya batas waktu, dan tiga
     panggilan model yang lambat bisa membuat SELURUH permintaan mati sebelum
     sempat menjawab. Lebih baik satu kali ulang yang pasti selesai. */
  const tries = o.tries == null ? 2 : o.tries;
  let last = null;
  for (let i = 0; i < tries; i++) {
    last = await askOnce(p, o);
    if (last.ok || !RETRY_STATUS.has(last.status)) return last;
    if (i < tries - 1) await sleep(400 * (i + 1) + Math.floor(Math.random() * 250));
  }
  return last;
}

module.exports = { provider, modelOf, keyEnvOf, modelEnvOf, ask, askOnce, describeError, MODEL_A, MODEL_G, THINK };
