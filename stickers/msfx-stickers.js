/* MSFX ANIMATED TRADING STICKERS — katalog aset.
   ==========================================================================
   KENAPA BEGINI BENTUKNYA

   1) Stiker TIDAK disimpan di Firestore. Yang dikirim hanya PENANDA di dalam
      `body` pesan: "::msfx-sticker:buy-now". Gambarnya dibangun di perangkat
      penerima dari katalog ini, yang ikut di-deploy bersama aplikasi.
      Akibatnya: tidak ada satu byte pun gambar yang menambah kuota Firestore,
      dan struktur pesan TIDAK berubah — jadi Firestore Rules tidak perlu
      disentuh sama sekali.

   2) Penanda, bukan field metadata bebas. Id divalidasi terhadap katalog ini
      sebelum digambar; apa pun yang tidak ada di sini ditampilkan sebagai teks
      biasa. Tidak ada jalan menyelundupkan URL, path, atau markup lewat pesan.

   3) Animasi memakai CSS di dalam SVG, bukan SMIL maupun GIF/video: didukung
      iOS Safari dan Android WebView, ukurannya kecil, dan bisa dihentikan
      sepenuhnya lewat prefers-reduced-motion.

   4) Setiap stiker punya kelas akar sendiri (.s-<id>) dan SELURUH aturan CSS-nya
      diawali kelas itu. Tanpa itu, 35 stiker dalam satu halaman akan saling
      menimpa animasi satu sama lain.
   ========================================================================== */
"use strict";
(function (root) {
  const GRID = '<rect width="200" height="200" fill="#07070a"/><g stroke="#ffffff" stroke-opacity=".05" stroke-width="1">' +
    [40, 80, 120, 160].map((v) => `<path d="M${v} 0V200M0 ${v}H200"/>`).join("") + "</g>";

  // --- warna identitas ---
  const UP = "#22e07a", DOWN = "#ff4d5e", GOLD = "#f0c040", BLUE = "#4db8ff", VIO = "#b98bff";

  /* Deret candle. `dir` menentukan arah gerak, `seed` membuat tiap stiker punya
     bentuk chart yang berbeda sehingga tidak terlihat seperti stiker yang sama
     diganti warna. */
  function candles(id, col, dir, seed) {
    let inner = "", css = "";
    const n = 7;
    for (let i = 0; i < n; i++) {
      const r = Math.abs(Math.sin((i + 1) * seed)) , h = 16 + r * 34, x = 22 + i * 24;
      const base = dir > 0 ? 150 - i * 7 : 60 + i * 7;
      const y = Math.max(28, Math.min(150 - h, base - h / 2));
      inner += `<g class="c c${i}"><path d="M${x + 5} ${y - 7}V${y + h + 7}" stroke="${col}" stroke-width="2" stroke-linecap="round" opacity=".75"/>` +
               `<rect x="${x}" y="${y}" width="11" height="${h}" rx="2" fill="${col}"/></g>`;
      css += `.s-${id} .c${i}{transform-origin:${x + 5}px ${y + h}px;animation:g-${id} 1.9s ${(i * 0.11).toFixed(2)}s cubic-bezier(.22,1,.36,1) infinite}`;
    }
    css += `@keyframes g-${id}{0%{transform:scaleY(.05);opacity:0}22%{transform:scaleY(1);opacity:1}78%{transform:scaleY(1);opacity:1}100%{transform:scaleY(.05);opacity:0}}`;
    return { inner, css };
  }

  function arrow(id, col, dir) {
    const d = dir > 0 ? "M100 150L100 54M100 54l-22 24M100 54l22 24" : "M100 54L100 150M100 150l-22-24M100 150l22-24";
    return {
      inner: `<g class="ar"><path d="${d}" stroke="${col}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" fill="none"/></g>`,
      css: `.s-${id} .ar{animation:a-${id} 1.5s ease-in-out infinite}` +
           `@keyframes a-${id}{0%,100%{transform:translateY(${dir > 0 ? 16 : -16}px);opacity:.25}50%{transform:translateY(${dir > 0 ? -10 : 10}px);opacity:1}}`
    };
  }

  function title(id, text, col) {
    const t = String(text).split(" ");
    const lines = t.length > 1 && text.length > 9 ? [t.slice(0, Math.ceil(t.length / 2)).join(" "), t.slice(Math.ceil(t.length / 2)).join(" ")] : [text];
    const fs = lines.length > 1 ? 24 : (text.length > 9 ? 22 : 30);
    /* Judul DIKUNCI di pita bawah dan gambar digeser naik (lihat LIFT), karena
       judul yang melayang di tengah menutupi ikonnya sendiri. Pita gradien
       menjamin teks tetap terbaca di atas candle mana pun. */
    const y0 = lines.length > 1 ? 152 : 170;
    /* Pita gelap dibuat dari beberapa lapis rect, BUKAN linearGradient ber-id.
       Satu layar chat bisa memuat belasan pesan stiker yang sama; gradien
       ber-id akan menghasilkan belasan id kembar dalam satu dokumen. */
    const top = y0 - 40, H = 240 - y0;
    const inner = [0.16, 0.3, 0.3, 0.3].map((a, i) =>
        `<rect x="0" y="${(top + (H * i) / 4).toFixed(1)}" width="200" height="${(H / 4 + 1).toFixed(1)}" fill="#07070a" opacity="${a}"/>`).join("") +
      `<g class="ti">` + lines.map((l, i) =>
      `<text x="100" y="${y0 + i * 25}" text-anchor="middle" font-family="Impact,'Arial Black',system-ui,sans-serif" font-size="${fs}" fill="${col}" stroke="#000" stroke-width="4" paint-order="stroke" letter-spacing="1"${l.length > 8 ? ` textLength="178" lengthAdjust="spacingAndGlyphs"` : ""}>${l}</text>`
    ).join("") + `</g>`;
    return { inner, css: `.s-${id} .ti{animation:t-${id} 1.9s ease-in-out infinite}@keyframes t-${id}{0%,100%{opacity:.78;transform:scale(.97)}50%{opacity:1;transform:scale(1.05)}}` +
      `.s-${id} .ti text{filter:drop-shadow(0 0 7px ${col})}` };
  }

  const mark = (id) => ({ inner: `<text x="100" y="195" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10" letter-spacing="3" fill="#ffffff" opacity=".55">MSFX</text>`, css: "" });

  /* ---- elemen khas per stiker ---- */
  const EX = {
    rocket: (id) => ({
      inner: `<g class="rk"><path d="M100 36c13 12 19 27 19 43l-9 13H90l-9-13c0-16 6-31 19-43z" fill="#e9eef5"/><circle cx="100" cy="74" r="7" fill="${BLUE}"/><path d="M81 79l-13 16 15-3zM119 79l13 16-15-3z" fill="${DOWN}"/><g class="fl"><path d="M92 92h16l-8 26z" fill="${GOLD}"/></g></g>`,
      css: `.s-${id} .rk{animation:rk-${id} 1.7s cubic-bezier(.4,0,.2,1) infinite}@keyframes rk-${id}{0%{transform:translateY(46px);opacity:0}25%{opacity:1}100%{transform:translateY(-54px);opacity:0}}` +
           `.s-${id} .fl{transform-origin:100px 92px;animation:fl-${id} .22s steps(2) infinite}@keyframes fl-${id}{0%{transform:scaleY(.7)}100%{transform:scaleY(1.25)}}`
    }),
    burst: (id, col) => ({
      inner: `<g class="bs">` + [0, 45, 90, 135, 180, 225, 270, 315].map((a) =>
        `<path d="M100 100L100 44" stroke="${col}" stroke-width="7" stroke-linecap="round" transform="rotate(${a} 100 100)"/>`).join("") + `</g><circle class="bc" cx="100" cy="100" r="22" fill="${col}"/>`,
      css: `.s-${id} .bs{transform-origin:100px 100px;animation:bs-${id} 1.5s ease-out infinite}@keyframes bs-${id}{0%{transform:scale(.1);opacity:1}70%{opacity:.25}100%{transform:scale(1.5);opacity:0}}` +
           `.s-${id} .bc{animation:bc-${id} 1.5s ease-out infinite}@keyframes bc-${id}{0%{r:4;opacity:1}100%{r:40;opacity:0}}`
    }),
    siren: (id) => ({
      inner: `<g class="sr"><rect x="74" y="74" width="52" height="52" rx="12" fill="${DOWN}"/><path d="M100 86v24M100 118v5" stroke="#fff" stroke-width="8" stroke-linecap="round"/></g>`,
      css: `.s-${id} .sr{transform-origin:100px 100px;animation:sr-${id} .55s steps(1) infinite}@keyframes sr-${id}{0%,49%{opacity:1;transform:scale(1.05)}50%,100%{opacity:.3;transform:scale(.95)}}`
    }),
    coins: (id) => ({
      inner: `<g>` + [[64, 118], [100, 104], [136, 122]].map((p, i) =>
        `<g class="co co${i}"><ellipse cx="${p[0]}" cy="${p[1]}" rx="19" ry="19" fill="${GOLD}"/><ellipse cx="${p[0]}" cy="${p[1]}" rx="11" ry="11" fill="#8a6410" opacity=".45"/></g>`).join("") + `</g>`,
      css: [0, 1, 2].map((i) => `.s-${id} .co${i}{animation:co-${id} 1.6s ${(i * 0.16).toFixed(2)}s ease-in-out infinite}`).join("") +
           `@keyframes co-${id}{0%,100%{transform:translateY(12px);opacity:.35}50%{transform:translateY(-14px);opacity:1}}`
    }),
    cross: (id) => ({
      inner: `<g class="cr"><circle cx="100" cy="100" r="44" fill="none" stroke="${BLUE}" stroke-width="4"/><circle cx="100" cy="100" r="15" fill="none" stroke="${BLUE}" stroke-width="4"/><path d="M100 40v22M100 138v22M40 100h22M138 100h22" stroke="${BLUE}" stroke-width="4" stroke-linecap="round"/></g>`,
      css: `.s-${id} .cr{transform-origin:100px 100px;animation:cr-${id} 1.8s cubic-bezier(.3,1.4,.4,1) infinite}@keyframes cr-${id}{0%{transform:scale(1.7) rotate(-22deg);opacity:0}45%{transform:scale(1) rotate(0);opacity:1}80%{transform:scale(1) rotate(0);opacity:1}100%{transform:scale(.85);opacity:0}}`
    }),
    crown: (id) => ({
      inner: `<g class="cw"><path d="M54 122l-10-50 28 20 28-38 28 38 28-20-10 50z" fill="${GOLD}"/><rect x="54" y="122" width="92" height="13" rx="4" fill="${GOLD}"/></g>` +
             `<g class="sp">` + [[52, 56], [150, 60], [100, 36]].map((p) => `<path d="M${p[0]} ${p[1] - 9}l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#fff"/>`).join("") + `</g>`,
      css: `.s-${id} .cw{transform-origin:100px 128px;animation:cw-${id} 2.1s ease-in-out infinite}@keyframes cw-${id}{0%,100%{transform:translateY(5px) scale(.97)}50%{transform:translateY(-6px) scale(1.04)}}` +
           `.s-${id} .sp{animation:sp-${id} 1.5s ease-in-out infinite}@keyframes sp-${id}{0%,100%{opacity:.15}50%{opacity:1}}`
    }),
    beast: (id, col, horns) => ({
      inner: `<g class="bt"><ellipse cx="100" cy="104" rx="42" ry="34" fill="${col}" opacity=".9"/>` +
             (horns ? `<path d="M62 84c-12-10-16-22-10-30 10 2 18 10 22 22zM138 84c12-10 16-22 10-30-10 2-18 10-22 22z" fill="#e9eef5"/>`
                    : `<circle cx="68" cy="74" r="15" fill="#2a1416"/><circle cx="132" cy="74" r="15" fill="#2a1416"/>`) +
             `<circle cx="86" cy="100" r="5" fill="#0b0b0d"/><circle cx="114" cy="100" r="5" fill="#0b0b0d"/>` +
             (horns ? `<path d="M86 120q14 10 28 0" stroke="#0b0b0d" stroke-width="4" fill="none" stroke-linecap="round"/>`
                    : `<path d="M86 124q14-9 28 0" stroke="#0b0b0d" stroke-width="4" fill="none" stroke-linecap="round"/>` +
                      `<path d="M76 90l16 5M124 90l-16 5" stroke="#0b0b0d" stroke-width="5" stroke-linecap="round"/>`) + `</g>`,
      css: `.s-${id} .bt{transform-origin:100px 120px;animation:bt-${id} 1.4s ease-in-out infinite}@keyframes bt-${id}{0%,100%{transform:translateY(0) rotate(-3deg)}50%{transform:translateY(-9px) rotate(3deg)}}`
    }),
    zone: (id) => ({
      inner: `<g class="zn"><rect x="26" y="78" width="148" height="44" rx="6" fill="${BLUE}" opacity=".16"/><path d="M26 78h148M26 122h148" stroke="${BLUE}" stroke-width="3" stroke-dasharray="9 7"/></g>`,
      css: `.s-${id} .zn{animation:zn-${id} 2.2s ease-in-out infinite}@keyframes zn-${id}{0%,100%{opacity:.4}50%{opacity:1}}`
    }),
    clock: (id, col) => ({
      inner: `<g><circle cx="100" cy="100" r="42" fill="none" stroke="${col}" stroke-width="6"/><path class="hh" d="M100 100V72" stroke="${col}" stroke-width="6" stroke-linecap="round"/><path class="mh" d="M100 100h22" stroke="${col}" stroke-width="5" stroke-linecap="round"/></g>`,
      css: `.s-${id} .hh,.s-${id} .mh{transform-origin:100px 100px}.s-${id} .mh{animation:mh-${id} 1.6s linear infinite}.s-${id} .hh{animation:mh-${id} 9.6s linear infinite}@keyframes mh-${id}{to{transform:rotate(360deg)}}`
    }),
    bolt: (id, col) => ({
      inner: `<g class="bz"><path d="M108 36l-34 56h24l-10 48 42-62h-26z" fill="${col}"/></g>`,
      css: `.s-${id} .bz{transform-origin:100px 100px;animation:bz-${id} 1.1s ease-in-out infinite}@keyframes bz-${id}{0%,100%{opacity:.35;transform:scale(.92)}50%{opacity:1;transform:scale(1.1)}}`
    }),
    glass: (id) => ({
      inner: `<g class="gl"><circle cx="92" cy="92" r="34" fill="none" stroke="${BLUE}" stroke-width="7"/><path d="M118 118l26 26" stroke="${BLUE}" stroke-width="9" stroke-linecap="round"/></g>`,
      css: `.s-${id} .gl{animation:gl-${id} 2.4s ease-in-out infinite}@keyframes gl-${id}{0%,100%{transform:translate(-12px,6px)}50%{transform:translate(14px,-8px)}}`
    }),
    globe: (id, col) => ({
      inner: `<g class="gb"><circle cx="100" cy="100" r="42" fill="none" stroke="${col}" stroke-width="5"/><ellipse cx="100" cy="100" rx="18" ry="42" fill="none" stroke="${col}" stroke-width="4"/><path d="M58 100h84" stroke="${col}" stroke-width="4"/></g>`,
      css: `.s-${id} .gb{transform-origin:100px 100px;animation:gb-${id} 6s linear infinite}@keyframes gb-${id}{to{transform:rotate(360deg)}}`
    }),
    bars: (id, a, b) => ({
      inner: `<g class="ba0"><ellipse cx="58" cy="104" rx="31" ry="26" fill="${a}"/>` +
             `<path d="M31 88c-9-8-12-17-8-23 8 2 14 8 17 17zM85 88c9-8 12-17 8-23-8 2-14 8-17 17z" fill="#e9eef5"/>` +
             `<circle cx="48" cy="101" r="4" fill="#0b0b0d"/><circle cx="68" cy="101" r="4" fill="#0b0b0d"/>` +
             `<path d="M48 116q10 7 20 0" stroke="#0b0b0d" stroke-width="3.5" fill="none" stroke-linecap="round"/></g>` +
             `<g class="ba1"><ellipse cx="142" cy="104" rx="31" ry="26" fill="${b}"/>` +
             `<circle cx="120" cy="80" r="12" fill="#2a1416"/><circle cx="164" cy="80" r="12" fill="#2a1416"/>` +
             `<circle cx="132" cy="101" r="4" fill="#0b0b0d"/><circle cx="152" cy="101" r="4" fill="#0b0b0d"/>` +
             `<path d="M132 119q10-7 20 0" stroke="#0b0b0d" stroke-width="3.5" fill="none" stroke-linecap="round"/>` +
             `<path d="M124 92l12 4M160 92l-12 4" stroke="#0b0b0d" stroke-width="4" stroke-linecap="round"/></g>` +
             `<text x="100" y="114" text-anchor="middle" font-family="Impact,'Arial Black',sans-serif" font-size="30" fill="#fff" stroke="#000" stroke-width="5" paint-order="stroke">VS</text>`,
      css: `.s-${id} .ba0{transform-origin:58px 104px;animation:ba-${id} 1.5s ease-in-out infinite}.s-${id} .ba1{transform-origin:142px 104px;animation:ba-${id} 1.5s .75s ease-in-out infinite}` +
           `@keyframes ba-${id}{0%,100%{transform:scale(.86) translateX(-6px)}50%{transform:scale(1.07) translateX(6px)}}`
    }),
    shield: (id, col) => ({
      inner: `<g class="sh"><path d="M100 44l44 16v34c0 28-19 46-44 56-25-10-44-28-44-56V60z" fill="${col}" opacity=".9"/><path d="M80 100l14 15 28-30" stroke="#07070a" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`,
      css: `.s-${id} .sh{transform-origin:100px 100px;animation:sh-${id} 1.9s ease-in-out infinite}@keyframes sh-${id}{0%,100%{transform:scale(.95)}50%{transform:scale(1.06)}}`
    }),
    hour: (id) => ({
      inner: `<g class="hg"><path d="M70 46h60l-30 48zM70 154h60l-30-48z" fill="${GOLD}"/><path d="M66 42h68M66 158h68" stroke="${GOLD}" stroke-width="7" stroke-linecap="round"/></g>`,
      css: `.s-${id} .hg{transform-origin:100px 100px;animation:hg-${id} 3.2s cubic-bezier(.6,0,.4,1) infinite}@keyframes hg-${id}{0%,70%{transform:rotate(0)}85%,100%{transform:rotate(180deg)}}`
    }),
    hunt: (id) => ({
      inner: `<g class="hu"><path d="M30 130h140" stroke="${VIO}" stroke-width="4" stroke-dasharray="10 8"/><path d="M100 48v64M100 112l-16-18M100 112l16-18" stroke="${VIO}" stroke-width="9" stroke-linecap="round" fill="none"/></g>`,
      css: `.s-${id} .hu{animation:hu-${id} 1.5s cubic-bezier(.5,0,.5,1) infinite}@keyframes hu-${id}{0%{transform:translateY(-26px);opacity:.3}60%{transform:translateY(8px);opacity:1}100%{transform:translateY(0);opacity:.6}}`
    }),
    astro: (id) => ({
      inner: `<g class="as"><rect x="76" y="106" width="48" height="44" rx="15" fill="#cfd8e3"/>` +
             `<rect x="56" y="112" width="24" height="13" rx="6" fill="#aab6c4"/><rect x="120" y="112" width="24" height="13" rx="6" fill="#aab6c4"/>` +
             `<circle cx="100" cy="82" r="27" fill="#e9eef5"/><path d="M100 60a22 22 0 0 1 20 13 24 24 0 0 1-40 12 22 22 0 0 1 20-25z" fill="#1b2430"/>` +
             `<path d="M86 70a16 16 0 0 1 12-7" stroke="#6fd0ff" stroke-width="4" fill="none" stroke-linecap="round"/>` +
             `<path d="M124 118l22-14" stroke="${UP}" stroke-width="8" stroke-linecap="round"/><path d="M146 104l-11 1 4 10" fill="${UP}"/></g>`,
      css: `.s-${id} .as{animation:as-${id} 2.6s ease-in-out infinite}@keyframes as-${id}{0%,100%{transform:translate(-6px,8px) rotate(-6deg)}50%{transform:translate(8px,-10px) rotate(6deg)}}`
    }),
    hood: (id) => ({
      inner: `<g class="hd"><path d="M100 40c30 0 48 24 48 56 0 30-22 52-48 60-26-8-48-30-48-60 0-32 18-56 48-56z" fill="#2a2d36" stroke="${GOLD}" stroke-width="3"/><path d="M100 56c21 0 33 17 33 40 0 21-15 36-33 42-18-6-33-21-33-42 0-23 12-40 33-40z" fill="#0a0a0d"/><circle class="ey" cx="86" cy="104" r="7" fill="${DOWN}"/><circle class="ey" cx="114" cy="104" r="7" fill="${DOWN}"/><path d="M74 90l18 7M126 90l-18 7" stroke="${DOWN}" stroke-width="4" stroke-linecap="round" opacity=".8"/></g>`,
      css: `.s-${id} .ey{animation:ey-${id} 1.4s ease-in-out infinite}@keyframes ey-${id}{0%,100%{opacity:.45}50%{opacity:1}}.s-${id} .hd{animation:hd-${id} 3s ease-in-out infinite}@keyframes hd-${id}{0%,100%{transform:translateY(4px)}50%{transform:translateY(-5px)}}`
    }),
  };

  /* ---- definisi 35 stiker ----
     kat: BUYSELL | CANDLE | PROFIT | MEME | PREMIUM  */
  const DEF = [
    ["buy-now", "BUY NOW", "BUYSELL", UP, ["candles+", "arrowUp"]],
    ["sell-now", "SELL NOW", "BUYSELL", DOWN, ["candles-", "arrowDown"]],
    ["to-the-moon", "TO THE MOON", "MEME", UP, ["candles+", "rocket"]],
    ["bullish-power", "BULLISH POWER", "CANDLE", UP, ["candles+", "beastBull"]],
    ["bearish-attack", "BEARISH ATTACK", "CANDLE", DOWN, ["candles-", "beastBear"]],
    ["tp-hit", "TP HIT!", "PROFIT", GOLD, ["candles+", "burstGold"]],
    ["stop-loss", "STOP LOSS!", "BUYSELL", DOWN, ["candles-", "siren"]],
    ["profit-secured", "PROFIT SECURED", "PROFIT", GOLD, ["candles+", "coins"]],
    ["sniper-entry", "SNIPER ENTRY", "BUYSELL", BLUE, ["candles+", "cross"]],
    ["msfx-legend", "MSFX LEGEND", "PREMIUM", GOLD, ["crown"]],
    ["breakout", "BREAKOUT", "CANDLE", UP, ["candles+", "arrowUp"]],
    ["rejection", "REJECTION", "CANDLE", DOWN, ["candles-", "arrowDown"]],
    ["range-zone", "RANGE ZONE", "CANDLE", BLUE, ["candles+", "zone"]],
    ["liquidity-hunt", "LIQUIDITY HUNT", "CANDLE", VIO, ["candles-", "hunt"]],
    ["news-impact", "NEWS IMPACT", "CANDLE", BLUE, ["candles+", "bolt"]],
    ["pullback", "PULLBACK", "CANDLE", BLUE, ["candles-", "arrowDown"]],
    ["scalp-mode", "SCALP MODE", "CANDLE", UP, ["candles+", "bolt"]],
    ["hold-strong", "HOLD STRONG", "PREMIUM", BLUE, ["candles+", "shield"]],
    ["wait-confirmation", "WAIT CONFIRMATION", "CANDLE", GOLD, ["candles+", "hour"]],
    ["analysis-time", "ANALYSIS TIME", "CANDLE", BLUE, ["candles+", "glass"]],
    ["chart-time", "CHART TIME", "CANDLE", BLUE, ["candles+", "clock"]],
    ["long", "LONG", "BUYSELL", UP, ["candles+", "arrowUp"]],
    ["short", "SHORT", "BUYSELL", DOWN, ["candles-", "arrowDown"]],
    ["xauusd", "XAUUSD", "PREMIUM", GOLD, ["candles+", "coins"]],
    ["forex-time", "FOREX TIME", "PREMIUM", BLUE, ["candles+", "clock"]],
    ["market-open", "MARKET OPEN", "PREMIUM", UP, ["candles+", "globe"]],
    ["market-closed", "MARKET CLOSED", "PREMIUM", DOWN, ["candles-", "globe"]],
    ["send-it", "SEND IT!", "MEME", UP, ["candles+", "astro"]],
    ["bulls-in-control", "BULLS IN CONTROL", "MEME", UP, ["candles+", "beastBull"]],
    ["bears-in-control", "BEARS IN CONTROL", "MEME", DOWN, ["candles-", "beastBear"]],
    ["msfx-trader", "MSFX TRADER", "PREMIUM", DOWN, ["hood"]],
    ["buy-the-dip", "BUY THE DIP", "BUYSELL", UP, ["candles-", "arrowUp"]],
    ["risk-first", "RISK FIRST", "PREMIUM", GOLD, ["candles+", "shield"]],
    ["bull-vs-bear", "BULL VS BEAR", "MEME", GOLD, ["barsUpDown"]],
    ["msfx-family", "MSFX FAMILY", "PREMIUM", GOLD, ["candles+", "crown"]],
  ];

  /* Ikon khas digeser ke atas dan dikecilkan sedikit supaya tidak bertabrakan
     dengan pita judul di bawah. Candle dan panah TIDAK ikut digeser: keduanya
     memang latar yang mengisi seluruh bingkai. */
  const LIFT = (x) => `<g transform="translate(100 86) scale(.84) translate(-100 -100)">${x}</g>`;

  function build(d) {
    const [id, label, cat, col, parts] = d;
    let inner = GRID, css = "";
    const add = (o) => { inner += o.inner; css += o.css; };
    const addL = (o) => { inner += LIFT(o.inner); css += o.css; };
    parts.forEach((p) => {
      if (p === "candles+") add(candles(id, UP, 1, id.length * 0.7 + 1));
      else if (p === "candles-") add(candles(id, DOWN, -1, id.length * 0.9 + 2));
      else if (p === "arrowUp") add(arrow(id, UP, 1));
      else if (p === "arrowDown") add(arrow(id, DOWN, -1));
      else if (p === "rocket") addL(EX.rocket(id));
      else if (p === "burstGold") addL(EX.burst(id, GOLD));
      else if (p === "siren") addL(EX.siren(id));
      else if (p === "coins") addL(EX.coins(id));
      else if (p === "cross") addL(EX.cross(id));
      else if (p === "crown") addL(EX.crown(id));
      else if (p === "beastBull") addL(EX.beast(id, UP, true));
      else if (p === "beastBear") addL(EX.beast(id, DOWN, false));
      else if (p === "zone") add(EX.zone(id));
      else if (p === "clock") addL(EX.clock(id, col));
      else if (p === "bolt") addL(EX.bolt(id, col));
      else if (p === "glass") addL(EX.glass(id));
      else if (p === "globe") addL(EX.globe(id, col));
      else if (p === "barsUpDown") addL(EX.bars(id, UP, DOWN));
      else if (p === "shield") addL(EX.shield(id, col));
      else if (p === "hour") addL(EX.hour(id));
      else if (p === "hunt") addL(EX.hunt(id));
      else if (p === "astro") addL(EX.astro(id));
      else if (p === "hood") addL(EX.hood(id));
    });
    add(title(id, label, col));
    add(mark(id));
    /* Hormati Reduce Motion: animasi BENAR-BENAR dimatikan, bukan diperlambat.
       Stikernya tetap terbaca karena setiap keyframe berakhir pada bentuk
       yang utuh. */
    css += `@media (prefers-reduced-motion: reduce){.s-${id} *{animation:none!important}}`;
    /* `css` dan `body` dipisah dengan sengaja: di dalam chat bisa ada puluhan
       pesan stiker dengan id yang sama, dan menyuntikkan <style> yang sama
       berulang kali membuat halaman berat tanpa guna. Pemakainya menyuntikkan
       css SEKALI ke <head> lalu memakai `body` saja per pesan. `svg` tetap
       disediakan untuk pemakaian lepas (pratinjau, pengujian). */
    const body = `<g class="s-${id}">${inner}</g>`;
    const svg = `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}" focusable="false">` +
      `<style>${css}</style>${body}</svg>`;
    return { id, label, cat, color: col, css, body, svg };
  }

  const LIST = DEF.map(build);
  const MAP = Object.create(null);
  LIST.forEach((s) => { MAP[s.id] = s; });

  const CATS = [["BUYSELL", "Buy / Sell"], ["CANDLE", "Candle"], ["PROFIT", "Profit"], ["MEME", "Meme"], ["PREMIUM", "MSFX Premium"]];

  const PREFIX = "::msfx-sticker:";
  const RE = /^::msfx-sticker:([a-z0-9-]{1,32})$/;

  /* Satu-satunya pintu masuk id dari pesan. Apa pun yang tidak persis cocok
     polanya DAN tidak ada di katalog akan ditolak, jadi pesan tidak bisa
     menyelundupkan URL, path, atau markup lewat jalur stiker. */
  function parse(body) {
    if (typeof body !== "string") return null;
    const m = RE.exec(body.trim());
    if (!m) return null;
    return MAP[m[1]] || null;
  }
  const token = (id) => (MAP[id] ? PREFIX + id : "");

  root.MSFX_STICKERS = { LIST, MAP, CATS, PREFIX, parse, token };
})(typeof window !== "undefined" ? window : globalThis);
