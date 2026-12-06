/* MSFX CALL PERSONALIZATION — katalog animasi & tema layar panggilan.
   ==========================================================================
   Modul ini TIDAK menyentuh Firestore, WebRTC, maupun sinyal panggilan. Ia
   hanya menyediakan daftar pilihan dan membangun lapisan hiasannya. Pemicunya
   (kapan dipasang) dan penyimpanan preferensinya ditangani index.html.

   Semua animasi memakai CSS, bukan canvas/JS per-frame: lebih ringan di HP,
   bisa dihentikan total oleh prefers-reduced-motion, dan tidak membebani GPU
   saat panggilan berlangsung lama.
   ========================================================================== */
"use strict";
(function () {
  const ANIM = [
    { id: "golden-ring",  name: "Golden Ring",    desc: "Cincin emas berputar" },
    { id: "live-wave",    name: "Live Waveform",  desc: "Gelombang suara" },
    { id: "particle",     name: "Particle Wave",  desc: "Partikel emas mengalir" },
    { id: "pulse",        name: "Incoming Pulse", desc: "Denyut seperti detak" },
    { id: "cinematic",    name: "Cinematic",      desc: "Cahaya sinematik & orbit" },
    { id: "ios-minimal",  name: "iOS Minimal",    desc: "Bersih ala iPhone" },
    { id: "halo",         name: "Dynamic Halo",   desc: "Lingkar cahaya hidup" },
    { id: "liquid-orbit", name: "Liquid Orbit",   desc: "Cincin kaca melayang" }
  ];
  const THEME = [
    { id: "gold",     name: "Luxury Gold",   c: "#e4b94f" },
    { id: "midnight", name: "Midnight Black", c: "#8e9196" },
    { id: "silver",   name: "Silver Glass",  c: "#cfd6de" },
    { id: "ocean",    name: "Ocean Blue",    c: "#4db8ff" },
    { id: "purple",   name: "Purple Glass",  c: "#b98bff" }
  ];
  const DEF = { anim: "live-wave", theme: "gold" };

  const aMap = Object.create(null); ANIM.forEach(a => { aMap[a.id] = a; });
  const tMap = Object.create(null); THEME.forEach(t => { tMap[t.id] = t; });

  /* id dari preferensi tersimpan WAJIB dicocokkan ke katalog — nilai lama atau
     rusak tidak boleh membuat layar panggilan kosong tanpa hiasan. */
  const validAnim  = id => (typeof id === "string" && aMap[id])  ? id : DEF.anim;
  const validTheme = id => (typeof id === "string" && tMap[id]) ? id : DEF.theme;

  /* Jumlah elemen sengaja dibatasi: tiap batang/partikel adalah elemen yang
     dianimasikan browser, dan layar panggilan bisa terbuka berjam-jam. */
  const bars = n => Array.from({ length: n }, (_, i) =>
    `<i style="--d:${(i * 0.07).toFixed(2)}s;--h:${[22,38,60,86,54,96,70,44,78,30,58,34,20][i % 13]}%"></i>`).join("");
  const dots = n => Array.from({ length: n }, (_, i) =>
    `<i style="--a:${Math.round(i * (360 / n))}deg;--d:${(i * 0.18).toFixed(2)}s"></i>`).join("");

  /* Lapisan hiasan untuk tiap animasi. Dikembalikan sebagai HTML statis supaya
     tidak ada kerja JS per-frame sama sekali. */
  function layers(id) {
    switch (validAnim(id)) {
      case "live-wave":    return `<span class="fx-w l">${bars(13)}</span><span class="fx-w r">${bars(13)}</span>`;
      case "golden-ring":  return `<span class="fx-ring r1"></span><span class="fx-ring r2"></span><span class="fx-ring r3"></span>`;
      case "particle":     return `<span class="fx-orb">${dots(14)}</span>`;
      case "pulse":        return `<span class="fx-pulse p1"></span><span class="fx-pulse p2"></span><span class="fx-pulse p3"></span>`;
      case "cinematic":    return `<span class="fx-beam"></span><span class="fx-ring r2"></span><span class="fx-orb">${dots(8)}</span>`;
      case "ios-minimal":  return `<span class="fx-soft"></span>`;
      case "halo":         return `<span class="fx-halo"></span><span class="fx-halo h2"></span>`;
      case "liquid-orbit": return `<span class="fx-glass g1"></span><span class="fx-glass g2"></span><span class="fx-glass g3"></span>`;
      default:             return "";
    }
  }

  window.MSFX_CALLFX = {
    ANIM, THEME, DEF, validAnim, validTheme, layers,
    animName:  id => (aMap[validAnim(id)]  || {}).name || "",
    themeName: id => (tMap[validTheme(id)] || {}).name || ""
  };
})();
