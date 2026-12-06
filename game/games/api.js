// MSFX GAME CENTER (Tahap 4) — klien API game RESMI (browser).
// Tidak menyimpan secret apa pun. Identitas = ID token Firebase milik member yang sedang login (diambil dari app lewat MSFX_GCX.token) dan HANYA dikirim ke backend kita
// (/.netlify/functions/game). Server yang memverifikasi token, memilih UID, menghitung skor & XP. Klien tidak pernah mengirim "skor resmi" sebagai kebenaran:
// skor/XP yang tampil sebagai RESMI selalu berasal dari respons server.
const ENDPOINT = "/.netlify/functions/game";

const MSG = {
  network: "Tidak dapat terhubung ke server. Periksa koneksi internet.",
  timeout: "Server terlalu lama merespons.",
  server: "Server sedang sibuk. Coba lagi sebentar lagi.",
  off: "Mode Resmi sedang tidak tersedia.",
  auth: "Sesi login berakhir. Tutup Game Center lalu masuk ulang.",
  denied: "Akun ini belum diizinkan memakai mode Resmi.",
  expired: "Sesi permainan sudah kedaluwarsa.",
  lost: "Sesi permainan tidak ditemukan.",
  rate: "Terlalu cepat atau batas penggunaan tercapai. Tunggu sebentar.",
  bad: "Permintaan ditolak server."
};
export const RETRYABLE = new Set(["network", "timeout", "server"]);

/* Menormalkan respons gagal menjadi {ok:false, kind, http, code, message}. Pesan teknis server tidak ditampilkan (kecuali pesan 429 dan penolakan klaim "belum memenuhi syarat" yang memang ramah). */
const FRIENDLY = new Set(["not_ready"]);
const TAG = /^[A-Za-z0-9_.]{1,40}$/;   // petunjuk diagnostik hanya boleh berupa kata pendek tanpa spasi/markup
function fail(kind, http, code, serverMsg, stage) {
  const show = serverMsg && (kind === "rate" || (kind === "bad" && FRIENDLY.has(code)));
  const detail = [http ? "HTTP " + http : "", TAG.test(code || "") ? code : "", TAG.test(stage || "") ? stage : ""].filter(Boolean).join(" · ");   // mis. "HTTP 503 · db_unavailable · get_429" (untuk dibaca pemilik situs; bukan pesan untuk member)
  return { ok: false, kind, http: http || 0, code: code || "", detail, message: show ? String(serverMsg).slice(0, 140) : MSG[kind] || MSG.server, retryable: RETRYABLE.has(kind) };
}
const bodyHint = t => /Cannot find module|ImportModuleError/.test(t) ? "module_missing" : /SyntaxError/.test(t) ? "syntax_error" : "";   // gateway Netlify 502 saat berkas fungsi gagal dimuat
function classify(http, j, txt) {
  const code = j && typeof j.code === "string" ? j.code : j && typeof j.errorType === "string" ? j.errorType : "";
  if (!j) return http >= 500 ? fail("server", http, bodyHint(String(txt || ""))) : fail("off", http);                // bukan JSON: fungsi belum ada (404) / gateway error (5xx)
  if (http === 401) return fail("auth", http, code);
  if (http === 403) return fail("denied", http, code);
  if (http === 404) return fail(code === "session_not_found" ? "lost" : "bad", http, code);
  if (http === 410) return fail("expired", http, code);
  if (http === 429) return fail("rate", http, code, j.error);
  if (http === 503 && (code === "not_configured" || code === "disabled")) return fail("off", http, code);
  if (http === 504) return fail("timeout", http, code);
  if (http >= 500) return fail("server", http, bodyHint(String(txt || "")) || code, undefined, j.stage);
  return fail("bad", http, code, j.error);
}

export function createApi(X) {
  const hasTok = () => !!(X && typeof X.token === "function");
  const getTok = async force => { try { return await X.token(!!force); } catch { return null; } };

  /* satu panggilan; token kedaluwarsa -> segarkan token SEKALI lalu ulangi */
  async function call(action, body, o = {}) {
    if (!hasTok()) return fail("off");
    let forced = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const tok = await getTok(forced); if (!tok) return fail("auth");
      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null, tm = setTimeout(() => { try { ctl && ctl.abort(); } catch {} }, o.timeout || 12000);
      let r, txt = "";
      try {
        r = await fetch(ENDPOINT, { method: "POST", signal: ctl ? ctl.signal : undefined, cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify(Object.assign({}, body, { action })) });
        txt = await r.text();
      } catch (e) { clearTimeout(tm); return fail(e && e.name === "AbortError" ? "timeout" : "network"); }
      clearTimeout(tm);
      let j = null; try { j = JSON.parse(txt); } catch {}
      if (r.ok && j && j.ok === true) return { ok: true, data: j };
      if (r.status === 401 && !forced && j && (j.code === "token_expired" || j.code === "invalid_token")) { forced = true; continue; }
      return classify(r.status, j, txt);
    }
    return fail("auth");
  }

  /* pendengar "hasil terverifikasi" (Tahap 5): dasbor Game Center memperbarui XP/misi/leaderboard setelah SALAH SATU dari 4 game selesai diverifikasi server */
  const listeners = new Set();
  const emit = d => { for (const fn of [...listeners]) { try { fn(d); } catch {} } };
  let pr = null, prAt = 0;
  async function progressProbe() { const r = await call("progress", {}, { timeout: 6000 }); return r.ok ? { ok: true, progress: r.data.progress } : r; }
  return {
    available: hasTok,
    call,
    session: game => call("session", { game }, { timeout: 10000 }),
    submit: async (token, result) => { const r = await call("submit", { token, result }, { timeout: 15000 }); if (r.ok && r.data && r.data.status === "verified") emit(r.data); return r; },
    onVerified(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /* klaim hadiah XP misi/achievement. Aman diulang (idempoten di server: klaim ulang -> dup:true, tanpa XP ganda). */
    claim: (kind, id) => call("claim", { kind, id }, { timeout: 10000 }),
    progress: () => call("progress", {}, { timeout: 8000 }),
    board: (board, period) => call("board", { board, period }, { timeout: 8000 }),
    results: sid => call("results", sid ? { sid } : {}, { timeout: 8000 }),
    /* ketersediaan mode Resmi (di-cache 45 dtk): {ok, progress} atau {ok:false, kind, message} */
    probe() {
      if (pr && Date.now() - prAt < 45000) return pr;
      prAt = Date.now();
      pr = hasTok() ? progressProbe() : Promise.resolve(fail("off"));
      return pr;
    },
    forgetProbe() { pr = null; prAt = 0; }
  };
}
