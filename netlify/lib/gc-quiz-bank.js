// MSFX GAME CENTER (Tahap 4) — bank soal Trading Quiz RESMI (hanya server). Kunci jawaban TIDAK PERNAH dikirim ke klien sebelum sesi diserahkan.
// Bank ini sengaja berbeda dari bank latihan di game/games/quiz-data.js (yang publik di klien).
// PENTING: berkas di folder netlify/ ikut ter-publish sebagai file statis bila situs di-deploy dari root folder; netlify.toml (v43) memblokir /netlify/*
// dengan 404 (force). Verifikasi setelah deploy lewat deploy-check.html (bagian "Pelindung kunci jawaban").
// Materi EDUKASI umum — bukan saran investasi dan tidak menjamin profit. Format: o[0] = jawaban benar (a:0); urutan tampil diacak server (kripto).
"use strict";
const { shuffleCrypto } = require("./gc-seal.js");

const CATS = Object.freeze({ candle: "Candlestick", sr: "Support & Resistance", trend: "Trend & Market Structure", risk: "Risk Management", fx: "Dasar Forex & XAUUSD" });

const BANK = Object.freeze([
  /* ---------- Candlestick ---------- */
  { id: "oc1", cat: "candle", q: "Apa arti wick (sumbu) bawah yang panjang pada sebuah candle?",
    o: ["Harga sempat turun jauh pada periode itu, lalu didorong kembali naik sebelum ditutup", "Volume transaksi pasti sangat besar", "Harga close berada tepat di harga low", "Candle tersebut pasti bearish"], a: 0,
    why: "Wick bawah panjang menunjukkan harga rendah ditolak: tekanan jual tidak bertahan sampai penutupan. Maknanya tetap bergantung pada konteks, bukan jaminan arah berikutnya." },
  { id: "oc2", cat: "candle", q: "Candle bullish tanpa wick (marubozu) umumnya menggambarkan…",
    o: ["Pembeli mendominasi sepanjang periode: dibuka di dekat low dan ditutup di dekat high", "Open dan close hampir sama sehingga pasar ragu-ragu", "Tidak ada transaksi pada periode itu", "Penjual mendominasi sepanjang periode"], a: 0,
    why: "Tanpa wick berarti harga hampir tidak pernah bergerak berlawanan dari arah candle. Candle seperti ini menunjukkan dorongan kuat pada periode tersebut." },
  { id: "oc3", cat: "candle", q: "Pola morning star umumnya terdiri dari…",
    o: ["Candle bearish besar, candle kecil, lalu candle bullish besar", "Tiga candle bearish berurutan dengan body makin kecil", "Satu doji tunggal di tengah range sempit", "Dua candle dengan wick atas yang sama panjang"], a: 0,
    why: "Morning star adalah pola tiga candle yang dibaca sebagai potensi pembalikan naik setelah penurunan. Seperti pola lain, ia lebih bermakna bila didukung konteks, mis. area support." },
  { id: "oc4", cat: "candle", q: "Dua candle berurutan dengan high hampir sama di area puncak disebut…",
    o: ["Tweezer top, yang bisa menandakan penolakan di area harga yang sama", "Bullish engulfing", "Hammer", "Gap up"], a: 0,
    why: "Tweezer top menunjukkan harga dua kali ditolak di level yang hampir sama. Ini petunjuk penolakan, bukan kepastian pembalikan." },
  { id: "oc5", cat: "candle", q: "Gap pada grafik candlestick berarti…",
    o: ["Harga open candle baru berada jauh dari close candle sebelumnya sehingga ada celah di antaranya", "Dua candle memiliki ukuran body yang sama", "Pasar sedang berada dalam tren naik", "Broker menghentikan kuotasi harga selamanya"], a: 0,
    why: "Gap terjadi ketika harga melompat tanpa transaksi di rentang tertentu. Pada pasar yang berjalan hampir 24 jam seperti forex dan emas spot, gap paling sering terlihat saat pembukaan awal pekan." },
  { id: "oc6", cat: "candle", q: "Apa perbedaan utama grafik candlestick dengan grafik garis (line chart)?",
    o: ["Candlestick menampilkan open, high, low, dan close, sedangkan grafik garis umumnya hanya menghubungkan harga close", "Grafik garis menampilkan volume, candlestick tidak", "Candlestick hanya bisa dipakai pada timeframe harian", "Tidak ada perbedaan; keduanya menampilkan data yang sama persis"], a: 0,
    why: "Satu candle memuat empat harga (OHLC) sehingga memperlihatkan rentang dan penolakan harga, sedangkan grafik garis meringkas pergerakan menjadi satu titik per periode." },
  { id: "oc7", cat: "candle", q: "Inside bar adalah candle yang…",
    o: ["Seluruh rentang high–low-nya berada di dalam rentang candle sebelumnya", "Bodynya lebih besar daripada candle sebelumnya", "Selalu berwarna hijau", "Muncul hanya di luar jam pasar"], a: 0,
    why: "Inside bar menandakan kontraksi/keraguan sesaat. Arah berikutnya ditentukan oleh sisi yang ditembus lebih dulu, dan itu tidak dapat dipastikan sebelumnya." },
  { id: "oc8", cat: "candle", q: "Mengapa banyak trader menunggu candle ditutup sebelum menyimpulkan sebuah pola?",
    o: ["Karena candle yang masih berjalan bisa berubah bentuk sampai periodenya selesai", "Karena candle yang belum ditutup tidak tampil di grafik", "Karena pola hanya valid setelah tengah malam", "Karena broker hanya mencatat harga saat penutupan"], a: 0,
    why: "Harga close menentukan bentuk akhir candle. Wick dan body yang terlihat sementara dapat berubah drastis sebelum periode berakhir." },

  /* ---------- Support & Resistance ---------- */
  { id: "os1", cat: "sr", q: "Jika support ditembus ke bawah lalu harga kembali naik menguji level itu dari bawah, level tersebut sering berperan sebagai…",
    o: ["Resistance (peran level berbalik)", "Support yang lebih kuat", "Garis tren naik", "Level yang tidak lagi relevan sama sekali"], a: 0,
    why: "Level yang sebelumnya menahan penurunan dapat berbalik menjadi penahan kenaikan setelah ditembus. Ini kecenderungan yang sering diamati, bukan aturan pasti." },
  { id: "os2", cat: "sr", q: "Apa yang dimaksud dengan retest pada konteks breakout?",
    o: ["Harga kembali menguji level yang baru ditembus untuk melihat apakah level itu bertahan", "Harga langsung berlari menjauh tanpa kembali", "Pembatalan seluruh transaksi hari itu", "Penggantian timeframe grafik"], a: 0,
    why: "Retest memperlihatkan apakah level yang ditembus berubah peran. Sebagian trader menunggunya sebagai konfirmasi, tetapi tidak semua breakout melakukan retest." },
  { id: "os3", cat: "sr", q: "Mengapa sebagian trader menunggu candle ditutup di luar zona sebelum menganggap breakout valid?",
    o: ["Karena tembusan sesaat oleh wick bisa kembali masuk ke zona (breakout palsu)", "Karena candle yang belum ditutup tidak boleh dilihat", "Karena broker hanya memproses order saat close", "Karena zona support dan resistance hanya berlaku pada malam hari"], a: 0,
    why: "Penutupan di luar zona memberi sedikit bukti bahwa tembusan diterima pasar, meski masih bisa gagal. Konfirmasi mengurangi, bukan menghilangkan, risiko breakout palsu." },
  { id: "os4", cat: "sr", q: "Swing high dan swing low sering dipakai untuk menandai level karena…",
    o: ["Titik-titik itu menunjukkan area tempat harga sebelumnya berbalik arah", "Titik-titik itu dijamin menjadi harga penutupan besok", "Titik-titik itu selalu bertepatan dengan angka bulat", "Titik-titik itu ditetapkan oleh broker"], a: 0,
    why: "Swing high/low adalah puncak dan lembah yang terlihat jelas, sehingga banyak pelaku pasar memperhatikan area yang sama. Karena itu mereka sering menjadi acuan level." },
  { id: "os5", cat: "sr", q: "Pivot point klasik harian dihitung dari…",
    o: ["Harga high, low, dan close periode sebelumnya", "Hanya harga open hari ini", "Jumlah volume minggu lalu", "Tebakan arah oleh trader"], a: 0,
    why: "Pivot klasik memakai rata-rata high, low, dan close periode sebelumnya sebagai titik acuan, lalu menurunkan level support/resistance darinya." },
  { id: "os6", cat: "sr", q: "Kapan sebuah support yang sebelumnya cukup menahan harga dianggap melemah?",
    o: ["Ketika harga menutup dengan jelas di bawahnya dan gagal kembali naik di atasnya", "Ketika harga menyentuhnya satu kali", "Ketika volume rendah pada siang hari", "Ketika warna candle berubah menjadi hijau"], a: 0,
    why: "Penutupan jelas di bawah zona yang tidak segera pulih menunjukkan penjual berhasil menguasainya. Satu sentuhan saja tidak melemahkan sebuah support." },
  { id: "os7", cat: "sr", q: "Konfluensi (confluence) pada analisis level berarti…",
    o: ["Beberapa alasan teknikal bertemu di area yang sama, mis. support horizontal dan garis tren", "Satu indikator memberi sinyal yang sama dua kali", "Dua broker memberi harga yang sama", "Grafik ditampilkan pada dua layar"], a: 0,
    why: "Bila beberapa acuan independen menunjuk area yang sama, area itu lebih diperhatikan banyak pelaku pasar. Konfluensi tidak menjamin harga bereaksi di sana." },
  { id: "os8", cat: "sr", q: "Mengapa stop loss untuk transaksi di dekat support sering diletakkan sedikit di bawah zona, bukan tepat di garisnya?",
    o: ["Agar tidak mudah terpicu oleh fluktuasi kecil atau lonjakan sesaat di sekitar level", "Agar broker mendapat komisi lebih besar", "Agar transaksi pasti untung", "Karena stop loss tepat di garis tidak diperbolehkan oleh sistem"], a: 0,
    why: "Harga sering menyapu sedikit melewati level sebelum berbalik. Memberi ruang mengurangi risiko terhenti oleh gerakan kecil, dengan konsekuensi jarak stop yang lebih lebar." },

  /* ---------- Trend & Market Structure ---------- */
  { id: "ot1", cat: "trend", q: "Higher low (HL) adalah…",
    o: ["Titik terendah baru yang lebih tinggi daripada titik terendah sebelumnya", "Titik tertinggi baru yang lebih rendah daripada puncak sebelumnya", "Candle dengan body paling kecil", "Harga terendah sepanjang sejarah"], a: 0,
    why: "Higher low bersama higher high adalah ciri struktur tren naik: lembah baru tidak jatuh sedalam lembah sebelumnya." },
  { id: "ot2", cat: "trend", q: "Garis tren naik (uptrend line) umumnya ditarik dengan menghubungkan…",
    o: ["Dua atau lebih swing low yang makin tinggi", "Dua atau lebih swing high yang makin rendah", "Harga open setiap hari Senin", "Titik tertinggi dan terendah dalam satu candle"], a: 0,
    why: "Garis tren naik bertumpu pada lembah-lembah yang makin tinggi. Semakin banyak titik sentuh, semakin diperhatikan, tetapi garis tetap bisa tembus." },
  { id: "ot3", cat: "trend", q: "Saat MA periode pendek memotong ke atas MA periode panjang, hal ini sering disebut…",
    o: ["Golden cross, yang bagi sebagian trader dipandang sebagai tanda momentum naik (bukan jaminan)", "Death cross", "Gap up", "Double top"], a: 0,
    why: "Perpotongan MA adalah sinyal yang tertinggal (lagging) dan bisa menghasilkan sinyal palsu, terutama saat pasar sideways. Ia lebih tepat dipakai sebagai konteks, bukan alat tunggal." },
  { id: "ot4", cat: "trend", q: "Apa yang dimaksud dengan bias timeframe besar (higher timeframe bias)?",
    o: ["Arah umum pasar dari timeframe lebih besar yang dipakai sebagai konteks keputusan di timeframe kecil", "Pilihan mengabaikan semua timeframe kecil", "Perintah dari broker tentang arah harga", "Rata-rata harga satu tahun terakhir"], a: 0,
    why: "Timeframe besar memberi gambaran arah dan level utama, sehingga entri di timeframe kecil dinilai dengan konteks yang lebih luas. Konteks ini tidak menjamin hasil." },
  { id: "ot5", cat: "trend", q: "Pada pasar sideways yang panjang, indikator pengikut tren seperti moving average cenderung…",
    o: ["Memberi banyak sinyal palsu karena harga bolak-balik di sekitar garis MA", "Selalu memberi sinyal yang akurat", "Berhenti bekerja secara teknis", "Menghasilkan profit pasti"], a: 0,
    why: "Indikator pengikut tren dirancang untuk gerakan searah. Saat harga hanya berayun dalam range, persilangan berulang sering berujung sinyal yang tidak berlanjut." },
  { id: "ot6", cat: "trend", q: "Double top umumnya dibaca sebagai…",
    o: ["Pola yang berpotensi menandai melemahnya kenaikan setelah dua puncak di area serupa, terutama bila neckline tembus", "Pola yang pasti diikuti kenaikan", "Dua candle dengan warna yang sama", "Tanda bahwa pasar tutup"], a: 0,
    why: "Dua puncak yang gagal melewati area yang sama menunjukkan pembeli kesulitan melanjutkan. Banyak trader menunggu neckline tembus sebagai konfirmasi, dan pola tetap bisa gagal." },
  { id: "ot7", cat: "trend", q: "Harga membuat high baru tetapi indikator momentum tidak ikut membuat high baru. Kondisi ini disebut…",
    o: ["Divergensi bearish", "Konvergensi bullish", "Gap musiman", "Breakout valid"], a: 0,
    why: "Divergensi bearish memperlihatkan tenaga kenaikan yang melemah meski harga masih naik. Ia peringatan dini yang bisa saja tidak diikuti pembalikan." },
  { id: "ot8", cat: "trend", q: "Mengapa transaksi melawan tren utama (counter-trend) umumnya dianggap berisiko lebih tinggi?",
    o: ["Karena berlawanan dengan arus dominan sehingga peluang gagalnya cenderung lebih besar tanpa alasan yang kuat", "Karena dilarang oleh semua broker", "Karena counter-trend pasti rugi", "Karena tren utama tidak pernah berbalik"], a: 0,
    why: "Bergerak melawan arus dominan menuntut alasan dan manajemen risiko yang lebih ketat. Itu tidak berarti pasti rugi, hanya peluang dan risikonya berbeda." },

  /* ---------- Risk Management ---------- */
  { id: "or1", cat: "risk", q: "Akun 1.000 USD dengan risiko 1% per transaksi. Berapa kerugian maksimal yang direncanakan pada satu transaksi?",
    o: ["10 USD", "1 USD", "100 USD", "50 USD"], a: 0,
    why: "1% dari 1.000 USD adalah 10 USD. Ukuran posisi lalu disesuaikan agar kerugian saat stop loss tercapai tidak melebihi angka itu." },
  { id: "or2", cat: "risk", q: "Jika jarak stop loss 20 pip dan nilai per pip untuk ukuran posisi tertentu adalah 1 USD, kerugian bila stop loss tercapai (di luar biaya) adalah…",
    o: ["20 USD", "2 USD", "200 USD", "0,5 USD"], a: 0,
    why: "Kerugian = jarak stop (pip) × nilai per pip = 20 × 1 USD = 20 USD. Biaya seperti spread dan slippage dapat menambahnya." },
  { id: "or3", cat: "risk", q: "Risk-reward 1:3 dengan win rate 30% (tanpa biaya). Secara rata-rata hasilnya…",
    o: ["Positif, karena rata-rata keuntungan per kemenangan menutup kerugian", "Pasti rugi karena win rate di bawah 50%", "Selalu impas", "Tidak bisa dihitung"], a: 0,
    why: "Ekspektasi per transaksi = 0,3 × 3R − 0,7 × 1R = +0,2R. Ini hitungan rata-rata jangka panjang di bawah asumsi tertentu, bukan jaminan hasil." },
  { id: "or4", cat: "risk", q: "Drawdown adalah…",
    o: ["Penurunan nilai akun dari titik puncaknya ke titik terendah setelahnya", "Kenaikan nilai akun dalam sehari", "Selisih harga beli dan jual satu transaksi", "Biaya bulanan platform"], a: 0,
    why: "Drawdown mengukur seberapa dalam akun turun dari puncak. Trader memantaunya untuk menilai ketahanan strategi dan menyesuaikan risiko." },
  { id: "or5", cat: "risk", q: "Mengapa risiko per transaksi yang kecil membantu bertahan saat terjadi rentetan kerugian?",
    o: ["Karena rentetan rugi hanya menggerus sebagian kecil modal sehingga akun masih bisa pulih", "Karena kerugian kecil tidak pernah dihitung", "Karena broker mengganti kerugian kecil", "Karena rentetan rugi tidak mungkin terjadi"], a: 0,
    why: "Rentetan kerugian pasti pernah terjadi pada strategi apa pun. Risiko kecil per transaksi membuat dampaknya terbatas sehingga trader tetap bisa melanjutkan." },
  { id: "or6", cat: "risk", q: "Margin call umumnya terjadi ketika…",
    o: ["Ekuitas akun turun mendekati batas margin yang disyaratkan broker untuk mempertahankan posisi terbuka", "Akun mendapat keuntungan besar", "Pasar sedang libur", "Trader menutup semua posisi dengan sengaja"], a: 0,
    why: "Posisi berleverage membutuhkan margin. Jika kerugian mengikis ekuitas hingga mendekati batasnya, broker dapat meminta tambahan dana atau menutup posisi." },
  { id: "or7", cat: "risk", q: "Apa yang dimaksud dengan overtrading?",
    o: ["Terlalu sering membuka transaksi, sering karena emosi atau tanpa rencana yang jelas", "Memakai stop loss pada setiap transaksi", "Hanya trading pada satu pair", "Menunggu setup yang sesuai rencana"], a: 0,
    why: "Overtrading biasanya dipicu keinginan segera membalas kerugian atau kebosanan. Ia menambah biaya dan kesalahan, sehingga banyak trader membatasi jumlah transaksi harian." },
  { id: "or8", cat: "risk", q: "Pada risk-reward 1:1 (tanpa biaya), win rate impas (break-even) adalah sekitar…",
    o: ["50%", "25%", "33%", "75%"], a: 0,
    why: "Bila keuntungan dan kerugian per transaksi sama besar, menang setengah dari waktu membuat hasil impas. Biaya transaksi menggeser titik impas sedikit di atas 50%." },

  /* ---------- Dasar Forex & XAUUSD ---------- */
  { id: "of1", cat: "fx", q: "Pada pair GBP/JPY, mata uang yang menjadi quote currency adalah…",
    o: ["JPY", "GBP", "USD", "Keduanya sekaligus"], a: 0,
    why: "Pada format BASE/QUOTE, mata uang kedua adalah quote. Harga pair menyatakan berapa unit quote yang dibutuhkan untuk satu unit base." },
  { id: "of2", cat: "fx", q: "Jika EUR/USD bergerak dari 1,0800 ke 1,0850, perubahan itu sebesar…",
    o: ["50 pip", "5 pip", "500 pip", "0,5 pip"], a: 0,
    why: "Pada pair berdesimal empat angka, 1 pip = 0,0001. Selisih 0,0050 berarti 50 pip." },
  { id: "of3", cat: "fx", q: "Swap (rollover) pada trading forex adalah…",
    o: ["Biaya atau kredit bunga yang dikenakan atau diterima saat posisi dibawa melewati pergantian hari", "Komisi sekali bayar saat membuka akun", "Selisih harga beli dan jual", "Bonus dari broker"], a: 0,
    why: "Swap mencerminkan selisih suku bunga kedua mata uang dan kebijakan broker. Dapat positif atau negatif, bergantung arah posisi dan instrumennya." },
  { id: "of4", cat: "fx", q: "Dibandingkan sesi London dan New York, sesi Asia pada sebagian besar pair USD, EUR, dan GBP umumnya…",
    o: ["Cenderung lebih tenang dengan pergerakan yang lebih kecil", "Selalu paling volatil", "Tidak ada transaksi sama sekali", "Hanya berlaku pada hari Minggu"], a: 0,
    why: "Likuiditas dan jumlah pelaku pasar utama biasanya lebih rendah pada jam Asia untuk pair-pair tersebut. Pair berbasis JPY atau AUD bisa lebih aktif pada jam itu." },
  { id: "of5", cat: "fx", q: "Mengapa spread pada XAUUSD bisa melebar menjelang atau saat rilis berita besar?",
    o: ["Karena likuiditas menipis dan ketidakpastian meningkat sesaat", "Karena emas berhenti diperdagangkan secara permanen", "Karena broker menutup akun semua pengguna", "Karena harga emas selalu naik saat berita"], a: 0,
    why: "Penyedia likuiditas melebarkan kuotasi untuk melindungi diri dari lonjakan harga. Akibatnya biaya masuk dan kemungkinan slippage meningkat." },
  { id: "of6", cat: "fx", q: "Satuan berat yang menjadi acuan harga emas (XAUUSD) adalah…",
    o: ["Ons troi (troy ounce), sekitar 31,1 gram", "Kilogram biasa", "Karat per gram", "Pon (pound) avoirdupois"], a: 0,
    why: "Harga emas internasional dinyatakan dalam USD per ons troi, yang sekitar 31,1 gram — berbeda dari ons biasa." },
  { id: "of7", cat: "fx", q: "Order buy limit dipasang…",
    o: ["Di bawah harga pasar saat ini, untuk membeli bila harga turun ke level tersebut", "Di atas harga pasar saat ini, untuk membeli saat harga naik", "Tepat di harga pasar tanpa syarat lain", "Hanya setelah posisi ditutup"], a: 0,
    why: "Buy limit menunggu harga turun ke level yang diinginkan. Berbeda dengan buy stop yang dipasang di atas harga pasar untuk masuk saat harga menembus ke atas." },
  { id: "of8", cat: "fx", q: "Apa yang dimaksud dengan slippage?",
    o: ["Selisih antara harga yang diharapkan dan harga eksekusi sebenarnya, terutama saat pasar bergerak cepat", "Biaya tetap bulanan broker", "Selisih harga bid dan ask", "Penutupan posisi otomatis oleh broker"], a: 0,
    why: "Saat pasar bergerak cepat atau likuiditas tipis, order dapat terisi di harga yang berbeda dari yang terlihat. Slippage bisa merugikan maupun menguntungkan." }
]);

// Validasi struktur (dipakai tes agar bank baru tidak merusak kuis).
function validateBank(bank = BANK, cats = CATS) {
  const errs = [], ids = new Set();
  bank.forEach((q, i) => {
    const w = "soal #" + i + " (" + q.id + ")";
    if (!q.id || ids.has(q.id)) errs.push(w + ": id kosong/duplikat"); ids.add(q.id);
    if (!cats[q.cat]) errs.push(w + ": kategori tidak dikenal");
    if (!q.q || q.q.length < 10) errs.push(w + ": teks terlalu pendek");
    if (!Array.isArray(q.o) || q.o.length !== 4) errs.push(w + ": harus 4 pilihan");
    else {
      if (new Set(q.o.map(x => x.trim().toLowerCase())).size !== 4) errs.push(w + ": pilihan duplikat");
      if (q.o.some(x => /^(semua|tidak ada)\b.*(benar|salah)/i.test(x.trim()))) errs.push(w + ": pilihan 'semua/tidak ada yang benar' dilarang");
    }
    if (q.a !== 0) errs.push(w + ": a harus 0 (acak dilakukan saat sesi)");
    if (!q.why || q.why.length < 20) errs.push(w + ": penjelasan wajib");
  });
  return errs;
}

// Satu ronde: `count` soal seimbang antar kategori (round-robin), urutan soal & pilihan diacak dengan RNG kriptografis.
// Mengembalikan [{ q (soal asli), perm (perm[i] = indeks pilihan asli yang tampil di posisi i), ans (posisi tampil jawaban benar) }]
function buildRound(count = 10) {
  const keys = Object.keys(CATS), pools = keys.map(k => shuffleCrypto(BANK.filter(q => q.cat === k))).filter(p => p.length), out = [];
  while (out.length < count && pools.some(p => p.length)) for (const p of pools) if (p.length && out.length < count) out.push(p.shift());
  return shuffleCrypto(out).map(q => { const perm = shuffleCrypto([0, 1, 2, 3]); return { q, perm, ans: perm.indexOf(q.a) }; });
}
const byId = id => BANK.find(q => q.id === id) || null;

module.exports = { CATS, BANK, validateBank, buildRound, byId };
