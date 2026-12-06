// MSFX STORE 2.0 (Stage 2–3) — utilitas murni: escape HTML, format Rupiah, ikon SVG, penampung gambar, validasi URL gambar. Tanpa akses jaringan/DOM global.
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
export const esc = s => String(s == null ? "" : s).replace(/[&<>"'`]/g, c => ESC[c]);

// Rp 1.250.000 (pemisah titik, tanpa Intl agar sama di semua WebView). Bukan bilangan bulat >= 0 -> null (UI menampilkan "Harga segera diumumkan").
export function idr(n) {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return null;
  return "Rp " + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}
export const num = n => typeof n === "number" && isFinite(n) ? String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "0";

// Sama dengan aturan server (netlify/lib/st-rules.js imageOk): https://, /store/img/..., atau rujukan Storage "storage:storeImages/<folder>/<berkas>.jpg" — URL lain TIDAK pernah dijadikan src.
export const SREF = /^storage:storeImages\/[A-Za-z0-9_-]{4,40}\/[A-Za-z0-9_-]{8,48}\.jpg$/;
export function imgOk(u) {
  if (typeof u !== "string" || !u || u.length > 500 || /[\s"'<>\\`]/.test(u)) return false;
  if (u.startsWith("storage:")) return SREF.test(u);
  if (u.startsWith("/store/img/")) return /^\/store\/img\/[A-Za-z0-9._\-/]{1,200}\.(png|jpe?g|webp|avif|gif)$/i.test(u) && !/\.\.|\/\//.test(u.slice(1));
  try { const x = new URL(u); return x.protocol === "https:" && !x.username && !x.password && x.hostname.includes("."); } catch { return false; }
}

// Kunci idempotensi: satu kunci per "niat" admin (simpan/ubah status). Kirim ulang dengan kunci yang sama aman (server mendeteksi duplikat).
export function newKey() {
  try { if (crypto && crypto.randomUUID) return "k" + crypto.randomUUID().replace(/-/g, "").slice(0, 30); } catch {}
  let s = "k"; const a = "abcdefghijklmnopqrstuvwxyz0123456789"; for (let i = 0; i < 30; i++) s += a[Math.floor(Math.random() * a.length)]; return s;
}

export const debounce = (f, ms) => { let t = 0; const d = (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; d.cancel = () => clearTimeout(t); return d; };

// ---- ikon (garis, 24x24; warna mengikuti currentColor) ----
const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.4 11.2a2 2 0 0 0 2 1.6h8a2 2 0 0 0 2-1.5L21 7H6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chev: '<path d="m9 5 7 7-7 7"/>',
  terminal: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="m7 12 3-3 2.5 2.5L17 8"/>',
  ea: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/><path d="m10.5 11.2-1.3 1.3 1.3 1.3M13.5 11.2l1.3 1.3-1.3 1.3"/>',
  academy: '<path d="M2 9.5 12 5l10 4.5L12 14z"/><path d="M6 11.5V16c0 1.3 2.7 3 6 3s6-1.7 6-3v-4.5"/><path d="M22 9.5V15"/>',
  merch: '<path d="M8 3 3 6l2 4 2.5-1V21h9V9L19 10l2-4-5-3c-.5 1.5-2 2.5-4 2.5S8.5 4.5 8 3z"/>',
  rewards: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8"/><path d="M7.5 8a2.5 2.5 0 1 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 1 1 0 5"/>',
  membership: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  bundle: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
  wifi: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01M2 9a15 15 0 0 1 20 0"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  minus: '<path d="M5 12h14"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  truck: '<path d="M2 6h11v10H2zM13 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 9"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>'
};
export const ic = (n, extra) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"${extra ? " " + extra : ""}>${P[n] || P.box}</svg>`;
export const CAT_IC = { terminal: "terminal", ea: "ea", academy: "academy", merch: "merch", membership: "membership", bundle: "bundle", rewards: "rewards" };

// Penampung gambar produk. JELAS sebagai placeholder (label "SEGERA HADIR") dan otomatis diganti saat produk punya URL gambar valid.
// Rujukan Storage (sref) dirender sebagai penampung + atribut data-sref; st-img.js mengganti dengan <img> setelah URL unduhan didapat (gagal -> penampung tetap).
export const ph = (cat, label, sref) => `<div class="sx-ph" data-ph="1"${sref ? ` data-sref="${esc(sref)}" data-cat="${esc(cat || "")}"` : ""} role="img" aria-label="Gambar produk segera hadir">${ic(CAT_IC[cat] || "box")}<b>${esc(label || "SEGERA HADIR")}</b></div>`;
// Gambar produk: tanpa referrer, malas-muat; bila gagal dimuat, onerror global (st.js) menggantinya dengan placeholder.
export const pic = (url, cat, alt) => imgOk(url) ? (url.startsWith("storage:") ? ph(cat, "", url).replace('data-ph="1"', `data-ph="1" data-alt="${esc(alt || "")}"`) : `<img src="${esc(url)}" alt="${esc(alt || "")}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-cat="${esc(cat || "")}">`) : ph(cat);

// Banner utama: ilustrasi SVG buatan sendiri (garis emas). PLACEHOLDER — ganti dengan aset resmi (lihat docs/PLACEHOLDER).
export const BANNER_ART = `<svg class="sx-bag" viewBox="0 0 220 190" aria-hidden="true" focusable="false" fill="none" stroke="#f2c94c" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="stroke-width:2.4;width:46%;height:auto">
<defs><linearGradient id="sxg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset="1" stop-color="#c8921c"/></linearGradient></defs>
<path d="M48 70h124l12 100H36z" fill="rgba(230,185,58,.10)" stroke="url(#sxg)"/><path d="M80 70c0-24 12-40 30-40s30 16 30 40" stroke="url(#sxg)"/>
<path d="M76 118l22-20 18 14 30-30" stroke="#35e0ff" stroke-width="2.6"/><circle cx="146" cy="82" r="3.4" fill="#35e0ff" stroke="none"/>
<path d="M60 150h100" stroke="url(#sxg)" opacity=".6"/><path d="M22 52l4 9 9 4-9 4-4 9-4-9-9-4 9-4zM190 34l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" stroke="url(#sxg)" opacity=".8"/></svg>`;

export const ago = (ms, now) => { const d = Math.max(0, (now || Date.now()) - ms); if (d < 6e4) return "baru saja"; if (d < 36e5) return Math.floor(d / 6e4) + " mnt lalu"; if (d < 864e5) return Math.floor(d / 36e5) + " jam lalu"; return Math.floor(d / 864e5) + " hari lalu"; };

// Tanggal/jam WIB (UTC+7) ditulis manual (tanpa Intl) agar identik di semua WebView: "15 Okt 2026, 17.55 WIB".
const BLN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export function wib(ms) {
  if (typeof ms !== "number" || !isFinite(ms) || ms <= 0) return "";
  const d = new Date(ms + 7 * 3600e3), p = n => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${BLN[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p(d.getUTCHours())}.${p(d.getUTCMinutes())} WIB`;
}

// Sisa waktu untuk hitung mundur batas bayar: "23 jam 59 mnt" / "12 mnt 05 dtk" / "45 dtk". Masukan = milidetik (sudah dikoreksi ke waktu server oleh pemanggil).
export function dur(ms) {
  if (typeof ms !== "number" || !isFinite(ms) || ms <= 0) return "0 dtk";
  const t = Math.floor(ms / 1000), d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60, p = n => String(n).padStart(2, "0");
  if (d > 0) return `${d} hari ${h} jam`; if (h > 0) return `${h} jam ${m} mnt`; if (m > 0) return `${m} mnt ${p(s)} dtk`; return `${s} dtk`;
}
