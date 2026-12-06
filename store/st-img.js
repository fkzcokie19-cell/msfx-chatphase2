// MSFX STORE 2.0 (Stage 3–4) — gambar produk dari Firebase Storage: (1) resolusi rujukan "storage:storeImages/…" -> URL unduhan, (2) hidrasi penampung di layar,
// (3) pipeline unggah admin: validasi (ukuran, byte-ajaib, dekode) -> ubah ke JPEG ≤ ~1,5 MB (EXIF/metadata hilang) -> nama acak -> unggah.
// Klien TIDAK menyimpan URL bertoken ke produk: yang disimpan hanya rujukan path (storage:…), URL diminta per sesi lewat getDownloadURL.
// Izin tulis ditentukan Storage Rules (storage-rules-v46-USULAN.txt), BUKAN kode ini. Bila Storage belum aktif / Rules belum dipasang, unggah gagal dengan pesan jelas (gagal tertutup).
import { SREF } from "./st-util.js";

const X = () => window.MSFX_STX || {};
export const LIM = { inMax: 12 * 1024 * 1024, outMax: 1536 * 1024, edge: 1600, minEdge: 200, maxPixels: 50e6, timeout: 60000 };
// Bukti transfer (Stage 4): hasil olahan ≤ 400 KB (server menolak > 450 KB), sisi terpanjang ≤ 1600 px; tidak lewat Firebase Storage (dikirim ke backend, divalidasi ulang di server).
export const PROOF_LIM = { outMax: 400 * 1024, edge: 1600, q: [0.84, 0.74, 0.64, 0.54, 0.44] };
const MEM = new Map(), BAD = new Map(), SK = "msfx_st_iu:", FB_URL = /^https:\/\/firebasestorage\.googleapis\.com\//;
let SDK = null, active = 0; const waitQ = [];
const sdk = () => {
  if (SDK) return SDK;
  const f = X().storage; if (typeof f !== "function") return Promise.reject(Object.assign(new Error("no_storage"), { code: "no_storage" }));
  SDK = Promise.resolve().then(() => f()).catch(e => { SDK = null; throw e; }); return SDK;
};
const slot = () => new Promise(r => { if (active < 4) { active++; r(); } else waitQ.push(r); });
const free = () => { const n = waitQ.shift(); if (n) n(); else active--; };

export async function urlOf(ref) {
  if (typeof ref !== "string" || !SREF.test(ref)) return "";
  if (MEM.has(ref)) return MEM.get(ref);
  try { const c = sessionStorage.getItem(SK + ref); if (c && FB_URL.test(c)) { MEM.set(ref, c); return c; } } catch {}
  const bt = BAD.get(ref); if (bt && Date.now() - bt < 60000) return "";
  await slot();
  try {
    const s = await sdk(), u = await s.url(ref.slice(8));
    if (typeof u !== "string" || !FB_URL.test(u)) throw new Error("bad_url");
    MEM.set(ref, u); try { sessionStorage.setItem(SK + ref, u); } catch {}
    return u;
  } catch { BAD.set(ref, Date.now()); return ""; }
  finally { free(); }
}

// Ganti penampung [data-sref] dengan <img> setelah URL didapat. Gagal -> penampung "SEGERA HADIR" tetap (jujur). <img> yang gagal dimuat diganti penampung oleh onImgErr (st.js).
export function hydrate(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll("[data-sref]:not([data-sbusy])").forEach(el => {
    const ref = el.getAttribute("data-sref"); if (!SREF.test(ref)) return;
    el.setAttribute("data-sbusy", "1");
    urlOf(ref).then(u => {
      if (!u || !el.isConnected) return;
      const img = document.createElement("img");
      img.alt = el.getAttribute("data-alt") || ""; img.loading = "lazy"; img.decoding = "async"; img.referrerPolicy = "no-referrer"; img.setAttribute("data-cat", el.getAttribute("data-cat") || ""); img.src = u;
      el.replaceWith(img);
    });
  });
}

/* ---------------- unggah (admin) ---------------- */
export async function sniff(file) {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}
const fail = (m, code) => Object.assign(new Error(m), { code: code || "image" });
async function decode(file) {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { try { return await createImageBitmap(file); } catch {} }
  }
  return new Promise((ok, no) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => { URL.revokeObjectURL(u); no(fail("Gambar tidak bisa dibaca. Berkas mungkin rusak.")); }; i.src = u; });
}
const toBlob = (cv, q) => new Promise(r => { try { cv.toBlob(b => r(b), "image/jpeg", q); } catch { r(null); } });

// Hasil: { blob (image/jpeg), w, h, from }. Melempar Error berpesan bahasa Indonesia (code "image").
export async function prepare(file, opt) {
  const lim = Object.assign({}, LIM, opt || {}), qs = lim.q || [0.86, 0.76, 0.66, 0.56];
  if (!file || typeof file.size !== "number" || typeof file.slice !== "function") throw fail("Berkas tidak valid.");
  if (file.size <= 0) throw fail("Berkas kosong.");
  if (file.size > lim.inMax) throw fail("Ukuran berkas terlalu besar (maksimal 12 MB).");
  const kind = await sniff(file); if (!kind) throw fail("Hanya gambar JPEG, PNG, atau WebP yang diterima (isi berkas dicek, bukan hanya namanya).");
  const src = await decode(file), sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
  if (!sw || !sh) throw fail("Gambar tidak bisa dibaca.");
  if (Math.min(sw, sh) < lim.minEdge) throw fail(`Gambar terlalu kecil (sisi terpendek minimal ${lim.minEdge} px).`);
  if (sw * sh > lim.maxPixels) throw fail("Dimensi gambar terlalu besar (maksimal 50 megapiksel).");
  let k = Math.min(1, lim.edge / Math.max(sw, sh)), blob = null;
  for (let round = 0; round < 4 && !blob; round++) {
    const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k)), cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const g = cv.getContext("2d"); if (!g) throw fail("Peramban tidak mendukung pengolahan gambar.");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h); g.drawImage(src, 0, 0, w, h);
    for (const q of qs) { const b = await toBlob(cv, q); if (!b || b.type !== "image/jpeg") throw fail("Peramban gagal mengubah gambar ke JPEG."); if (b.size <= lim.outMax) { blob = { blob: b, w, h }; break; } }
    k *= 0.8;
  }
  try { src.close && src.close(); } catch {}
  if (!blob) throw fail("Gambar tetap terlalu besar setelah dikompres. Pakai gambar yang lebih sederhana.");
  return { blob: blob.blob, w: blob.w, h: blob.h, from: kind };
}

// Isi basis-64 murni (tanpa awalan "data:") untuk dikirim ke backend.
export const toB64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const t = String(r.result || ""), i = t.indexOf(","); ok(i >= 0 ? t.slice(i + 1) : ""); }; r.onerror = () => no(fail("Gambar tidak bisa dibaca.")); r.readAsDataURL(blob); });

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
export function rnd(n) {
  const a = new Uint8Array(n);
  try { crypto.getRandomValues(a); } catch { for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256); }
  let s = ""; for (let i = 0; i < n; i++) s += B64[a[i] & 63]; return s;
}
export const newFolder = () => "N" + rnd(11);
export const okFolder = f => typeof f === "string" && /^[A-Za-z0-9_-]{4,40}$/.test(f);

const mapErr = e => {
  const c = String((e && e.code) || ""), m = (t, code) => Object.assign(new Error(t), { code: code || c || "upload" });
  if (c === "no_storage") return m("Firebase Storage belum tersambung di aplikasi ini.", "no_storage");
  if (c === "timeout") return m("Unggah terlalu lama. Periksa koneksi lalu coba lagi.", "timeout");
  if (/unauthorized|unauthenticated/.test(c)) return m("Ditolak Storage Rules: akun ini tidak berwenang mengunggah, atau Storage Rules usulan belum dipasang.", "denied");
  if (/bucket-not-found|project-not-found|no-default-bucket/.test(c)) return m("Firebase Storage belum aktif di proyek ini.", "no_bucket");
  if (/retry-limit|canceled|network/.test(c)) return m("Koneksi terputus saat mengunggah. Coba lagi.", "net");
  if (/quota/.test(c)) return m("Kuota Storage habis.", "quota");
  return m("Unggah gagal" + (c ? " (" + c + ")" : "") + ".", "upload");
};
const withTimeout = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error("timeout"), { code: "timeout" })), ms); })]).finally(() => clearTimeout(t)); };

// Mengembalikan rujukan "storage:storeImages/<folder>/<acak>.jpg" (bentuk yang diterima backend). Berkas acak sekali pakai: tidak pernah menimpa.
export async function upload(blob, folder) {
  if (!okFolder(folder)) throw fail("Folder unggah tidak valid.");
  if (!blob || blob.type !== "image/jpeg" || blob.size <= 0 || blob.size > 2 * 1024 * 1024) throw fail("Berkas hasil olahan tidak valid.");
  const path = "storeImages/" + folder + "/" + rnd(20) + ".jpg";
  try { const s = await sdk(); await withTimeout(s.put(path, blob), LIM.timeout); } catch (e) { throw mapErr(e); }
  return "storage:" + path;
}
export async function remove(ref) {
  if (typeof ref !== "string" || !SREF.test(ref)) return false;
  try { const s = await sdk(); await s.del(ref.slice(8)); MEM.delete(ref); try { sessionStorage.removeItem(SK + ref); } catch {} return true; } catch { return false; }
}
export const clearUrls = () => { MEM.clear(); BAD.clear(); try { Object.keys(sessionStorage).filter(k => k.startsWith(SK)).forEach(k => sessionStorage.removeItem(k)); } catch {} };
