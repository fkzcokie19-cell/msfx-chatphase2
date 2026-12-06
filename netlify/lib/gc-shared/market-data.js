// BERKAS HASIL SALINAN — JANGAN DIEDIT. Sumber: game/games/market-data.js. Dibuat oleh tools/sync-gc-shared.js (tes memeriksa kesamaan).
"use strict";
// MARKET CHALLENGE — skenario SIMULASI. Candle dibangkitkan deterministik (market-logic.genCandles) dari segmen + seed.
// SEMUA harga di sini fiktif ("unit SIM"): BUKAN harga live dan BUKAN data historis nyata. Jawaban benar dihitung dari data; `expect` hanya
// dipakai tes untuk memastikan data menghasilkan hasil yang dijelaskan di `why` (penjelasan wajib konsisten dengan data).
// Tiap spec: start, seed, segs [{n (jumlah candle), to (harga akhir segmen), vol (% derau)}], total n = 50 (40 terlihat + 10 tersembunyi).
const LABEL = "SIMULASI";
const SPECS = Object.freeze([
  { id: "s1", title: "Konsolidasi lalu tembus ke atas", level: "Mudah", seed: 3, start: 96, expect: "NAIK",
    segs: [{ n: 14, to: 100, vol: .25 }, { n: 26, to: 100.3, vol: .2 }, { n: 10, to: 103.2, vol: .25 }],
    why: "Setelah naik, harga berhenti dan bergerak sempit (konsolidasi) di sekitar level yang sama, lalu 10 candle berikutnya naik cukup jauh. Konsolidasi sempit di dekat puncak sering dibaca sebagai jeda sebelum kelanjutan tren, tetapi hasilnya tidak pasti: breakout juga bisa gagal, karena itu trader memakai stop loss." },
  { id: "s2", title: "Tren turun berlanjut", level: "Mudah", seed: 2, start: 110, expect: "TURUN",
    segs: [{ n: 16, to: 106, vol: .3 }, { n: 6, to: 107.2, vol: .3 }, { n: 18, to: 103, vol: .3 }, { n: 10, to: 100.8, vol: .3 }],
    why: "Harga membuat lower high dan lower low berurutan; rebound kecil gagal melewati puncak sebelumnya. Pada skenario ini penurunan berlanjut. Bergerak searah tren dominan sering lebih selaras dengan arus pasar, namun tren bisa berbalik sewaktu-waktu." },
  { id: "s3", title: "Pullback dalam tren naik", level: "Sedang", seed: 2, start: 90, expect: "NAIK",
    segs: [{ n: 24, to: 101, vol: .28 }, { n: 10, to: 98.3, vol: .28 }, { n: 6, to: 98.8, vol: .25 }, { n: 10, to: 101.5, vol: .28 }],
    why: "Tren naik membentuk higher high; koreksi (pullback) berhenti di atas titik awal tren, lalu harga rebound melanjutkan kenaikan. Pullback yang sehat sering dipakai sebagai area mengamati kelanjutan tren, tetapi koreksi yang menembus struktur bisa menandakan pelemahan." },
  { id: "s4", title: "Range sempit tanpa arah", level: "Sedang", seed: 4, start: 100, expect: "DATAR",
    segs: [{ n: 50, to: 100, vol: .16 }],
    why: "Harga bergerak sangat sempit bolak-balik di sekitar satu level tanpa higher high atau lower low yang jelas. Pada skenario ini 10 candle berikutnya juga hampir tidak bergerak (dalam ±0,3%). Pasar yang sempit bisa terjadi saat menunggu berita atau saat minat pasar rendah." },
  { id: "s5", title: "Reli tertahan di resistance", level: "Sedang", seed: 3, start: 98, expect: "TURUN",
    segs: [{ n: 20, to: 106, vol: .3 }, { n: 20, to: 105.4, vol: .32 }, { n: 10, to: 102.6, vol: .3 }],
    why: "Setelah reli tajam, harga tidak mampu naik lagi dan bergerak mendatar di dekat puncak: tenaga pembeli melemah. Pada skenario ini harga kemudian turun. Area tempat kenaikan berulang kali tertahan sering dibaca sebagai resistance, tetapi tertahan tidak selalu berarti berbalik." },
  { id: "s6", title: "Breakout palsu", level: "Sulit", seed: 2, start: 100, expect: "TURUN",
    segs: [{ n: 30, to: 100.8, vol: .28 }, { n: 4, to: 102.6, vol: .3 }, { n: 6, to: 102.3, vol: .3 }, { n: 10, to: 100.2, vol: .3 }],
    why: "Harga bergerak dalam range, lalu sempat menembus batas atas, tetapi tidak berlanjut dan kembali masuk ke range. Itulah false breakout: yang masuk searah breakout bisa terjebak. Konfirmasi (misalnya penutupan candle yang kuat dan retest yang bertahan) menyaring sebagian breakout palsu, bukan semuanya." },
  { id: "s7", title: "Support bertahan lalu memantul", level: "Sedang", seed: 3, start: 110, expect: "NAIK",
    segs: [{ n: 20, to: 103, vol: .3 }, { n: 8, to: 104.6, vol: .28 }, { n: 8, to: 102.6, vol: .28 }, { n: 4, to: 103.2, vol: .26 }, { n: 10, to: 106.0, vol: .3 }],
    why: "Setelah turun, harga menguji area yang sama sebanyak dua kali (sekitar 103) dan bertahan; setelah pengujian ulang, harga memantul naik. Area yang berulang kali menahan penurunan dibaca sebagai support. Namun support bisa tembus, sehingga stop loss tetap penting." },
  { id: "s8", title: "Gerak acak tanpa arah", level: "Sulit", seed: 14, start: 100, expect: "DATAR",
    segs: [{ n: 50, to: 100, vol: .4 }],
    why: "Harga naik-turun cukup lebar tetapi tidak membentuk tren, dan setelah 10 candle berakhir hampir di tempat semula. Pada kondisi seperti ini memaksa menebak arah sering berujung salah; sebagian trader memilih menunggu struktur yang lebih jelas." }
]);
module.exports = { LABEL, SPECS };
