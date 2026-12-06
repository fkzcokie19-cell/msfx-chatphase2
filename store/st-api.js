// MSFX STORE 2.0 (Stage 2–4) — klien API ke /.netlify/functions/store. Identitas = ID token Firebase milik pengguna (lewat jembatan MSFX_STX); TIDAK ada auth kedua.
// Klien tidak pernah dipercaya untuk peran/harga/status: semua keputusan ada di server. Di sini hanya: kirim, batas waktu, pemetaan galat, cache sesi.
const URL_ = "/.netlify/functions/store", TIMEOUT = 12000, TO = { proofSubmit: 45000 };   // unggah bukti (≤ ~600 KB) butuh waktu lebih lama di jaringan seluler; aksi lain tetap 12 dtk
const X = () => window.MSFX_STX || {};

export class ApiErr extends Error {
  constructor(code, msg, o) { super(msg); this.name = "ApiErr"; this.code = code; this.status = (o && o.status) || 0; this.field = o && o.field; this.stage = o && o.stage; this.retry = !!(o && o.retry); this.quote = o && o.quote; }
}
// retry=true -> kegagalan sementara (jaringan/timeout/server sibuk): aman diulang (semua aksi server idempoten).
const MSG = {
  net: ["Tidak ada koneksi internet. Periksa jaringan lalu coba lagi.", true],
  timeout: ["Server terlalu lama merespons. Coba lagi.", true],
  rate_limited: ["Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.", true],
  db_unavailable: ["Layanan sedang sibuk. Coba lagi sebentar lagi.", true],
  unavailable: ["Layanan sedang sibuk. Coba lagi sebentar lagi.", true],
  server_error: ["Terjadi kesalahan di server. Coba lagi.", true],
  not_deployed: ["Layanan Store belum terpasang di server ini.", false],
  not_configured: ["Store belum dikonfigurasi di server.", false],
  bad_response: ["Respons server tidak dikenali. Coba lagi.", true],
  auth: ["Sesi berakhir. Muat ulang halaman atau masuk kembali.", false],
  admin_only: ["Hanya admin yang berwenang.", false],
  disabled: ["Store belum dibuka.", false],
  founder_only: ["Hanya FOUNDER yang berwenang mengubah rekening pembayaran.", false],
  too_large: ["Data terlalu besar. Pilih gambar yang lebih kecil.", false]
};

async function token(force) { const t = await (X().token ? X().token(force) : null); if (!t) throw new ApiErr("auth", MSG.auth[0]); return t; }

async function once(action, body, force) {
  const tk = await token(force), ac = typeof AbortController === "function" ? new AbortController() : null, tm = setTimeout(() => { try { ac && ac.abort(); } catch {} }, TO[action] || TIMEOUT);
  let res, txt;
  try {
    res = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify(Object.assign({}, body, { action })), signal: ac ? ac.signal : undefined, cache: "no-store", credentials: "omit" });
    txt = await res.text();
  } catch (e) {
    clearTimeout(tm);
    throw new ApiErr(e && e.name === "AbortError" ? "timeout" : "net", MSG[e && e.name === "AbortError" ? "timeout" : "net"][0], { retry: true });
  }
  clearTimeout(tm);
  let j = null; try { j = JSON.parse(txt); } catch {}
  if (!j || typeof j !== "object") {
    if (res.status === 404) throw new ApiErr("not_deployed", MSG.not_deployed[0], { status: 404 });
    throw new ApiErr("bad_response", MSG.bad_response[0], { status: res.status, retry: res.status >= 500 });
  }
  if (res.ok && j.ok) return j;
  const code = typeof j.code === "string" ? j.code : "server_error", known = MSG[code];
  throw new ApiErr(code, (typeof j.error === "string" && j.error) || (known && known[0]) || "Terjadi kesalahan. Coba lagi.", { status: res.status, field: typeof j.field === "string" ? j.field : undefined, stage: typeof j.stage === "string" ? j.stage : undefined, quote: j.quote && typeof j.quote === "object" && Array.isArray(j.quote.lines) ? j.quote : undefined, retry: known ? known[1] : res.status >= 500 });
}

// Satu kali ulang otomatis hanya untuk 401 (token kedaluwarsa -> ambil token baru). Pengulangan galat sementara dilakukan pengguna (tombol "Coba lagi") dengan kunci idempotensi yang sama.
export async function call(action, body) {
  try { return await once(action, body || {}, false); }
  catch (e) { if (e instanceof ApiErr && e.status === 401) { try { return await once(action, body || {}, true); } catch (e2) { if (e2 instanceof ApiErr && e2.status === 401) throw new ApiErr("auth", MSG.auth[0], { status: 401 }); throw e2; } } throw e; }
}

/* ---------- cache sesi (hemat kuota: katalog di-validasi ulang dengan nomor revisi, bukan diunduh ulang) ---------- */
const CK = "msfx_st_v1:";
export const cacheGet = uid => { try { const s = sessionStorage.getItem(CK + uid); if (!s) return null; const o = JSON.parse(s); return o && Array.isArray(o.items) && Number.isInteger(o.rev) ? o : null; } catch { return null; } };
export const cacheSet = (uid, o) => { try { sessionStorage.setItem(CK + uid, JSON.stringify(o)); } catch {} };
export const cacheClear = () => { try { Object.keys(sessionStorage).filter(k => k.startsWith(CK)).forEach(k => sessionStorage.removeItem(k)); } catch {} };
