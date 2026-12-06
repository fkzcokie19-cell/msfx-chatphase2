// MSFX PATTERN MATCH — katalog pola candlestick. HANYA dipakai klien (tampilan + teks edukasi); server tidak perlu berkas ini,
// karena verifikasi hanya butuh NOMOR pola (0..9) yang sudah ada di pattern-logic.js. Jadi berkas ini sengaja TIDAK disinkronkan ke backend.
// Tiap candle ditulis [open, close, high, low] pada skala tegak 0..100 (0 = bawah, 100 = atas) lalu digambar jadi SVG oleh pattern-match.js.
// Teks di sini adalah penjelasan umum pola candlestick, BUKAN sinyal beli/jual dan bukan rekomendasi.

export const PATTERNS = [
  { id: 0, name: "Doji", bias: "netral", note: "Harga buka dan tutup hampir sama. Pembeli dan penjual seimbang — pasar ragu.",
    c: [[50, 50.5, 74, 26]] },
  { id: 1, name: "Hammer", bias: "bullish", note: "Ekor bawah panjang: harga ditekan turun lalu ditolak dan kembali naik.",
    c: [[62, 69, 74, 20]] },
  { id: 2, name: "Shooting Star", bias: "bearish", note: "Ekor atas panjang: harga didorong naik lalu ditolak dan jatuh kembali.",
    c: [[38, 31, 80, 26]] },
  { id: 3, name: "Bullish Engulfing", bias: "bullish", note: "Candle naik menelan seluruh badan candle turun sebelumnya.",
    c: [[60, 42, 64, 38], [38, 72, 76, 34]] },
  { id: 4, name: "Bearish Engulfing", bias: "bearish", note: "Candle turun menelan seluruh badan candle naik sebelumnya.",
    c: [[40, 58, 62, 36], [62, 28, 66, 24]] },
  { id: 5, name: "Morning Star", bias: "bullish", note: "Tiga candle: turun, jeda badan kecil, lalu naik kuat.",
    c: [[70, 50, 74, 46], [44, 42, 49, 35], [46, 74, 78, 42]] },
  { id: 6, name: "Evening Star", bias: "bearish", note: "Tiga candle: naik, jeda badan kecil, lalu turun kuat.",
    c: [[30, 52, 56, 26], [58, 61, 68, 54], [56, 28, 60, 24]] },
  { id: 7, name: "Marubozu", bias: "lanjutan", note: "Badan penuh hampir tanpa ekor — tekanan satu arah dari buka sampai tutup.",
    c: [[24, 78, 79, 23]] },
  { id: 8, name: "Spinning Top", bias: "netral", note: "Badan kecil dengan ekor di kedua sisi — tarik-menarik tanpa pemenang.",
    c: [[53, 46, 78, 22]] },
  { id: 9, name: "Three Soldiers", bias: "bullish", note: "Tiga candle naik berurutan, masing-masing tutup lebih tinggi.",
    c: [[26, 44, 47, 23], [42, 58, 61, 39], [56, 75, 79, 53]] }
];
export const byId = id => PATTERNS[id] || PATTERNS[0];
export const BIAS = { bullish: "Potensi naik", bearish: "Potensi turun", netral: "Netral", lanjutan: "Lanjutan tren" };

/* Gambar SVG satu pola. Lebar viewBox menyesuaikan jumlah candle supaya pola 1/2/3 candle sama rapi. */
export function patternSVG(p, cls) {
  const n = p.c.length, SLOT = 26, W = n * SLOT + 10, pad = 8, H = 100 + pad * 2;
  const y = v => pad + (100 - v);
  const body = 13;
  const parts = p.c.map((k, i) => {
    const o = k[0], c = k[1], h = k[2], l = k[3], cx = 5 + SLOT * i + SLOT / 2;
    const up = c >= o, top = Math.max(o, c), bot = Math.min(o, c);
    const hh = Math.max(2, top - bot);
    const col = up ? "var(--pm-up)" : "var(--pm-dn)";
    return `<line x1="${cx}" y1="${y(h)}" x2="${cx}" y2="${y(l)}" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>` +
      `<rect x="${cx - body / 2}" y="${y(top)}" width="${body}" height="${hh}" rx="1.6" fill="${col}"/>`;
  }).join("");
  return `<svg class="${cls || "pm-cs"}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${parts}</svg>`;
}
