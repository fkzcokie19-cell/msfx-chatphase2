/* MSFX MUSIC ROOM — pemuat ringan (lazy). Modul & CSS baru diunduh saat panel pertama kali dibuka.
   Tidak menyentuh Firebase/auth sendiri: seluruh akses data lewat jembatan sempit window.MSFX_MRX
   yang disiapkan index.html. Pola sama dengan game/gc-loader.js. */
(function () {
  var base = (document.currentScript && document.currentScript.src) || (location.href.replace(/[^/]*$/, "") + "music/mr-loader.js"), mod = null, css = false, busy = false;
  function load() {
    if (!css) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = new URL("mr.css?v=1", base).href; document.head.appendChild(l); css = true; }
    return mod || (mod = import(new URL("mr.js?v=1", base).href).catch(function (e) { mod = null; throw e; }));
  }
  window.MSFX_MR = {
    open: function () {
      var x = window.MSFX_MRX; if (!x || !x.role || !x.role() || busy) return; busy = true;
      load().then(function (m) { busy = false; window.__mrm = m; m.open(); }, function () { busy = false; alert("Music Room gagal dimuat. Periksa koneksi lalu coba lagi."); });
    },
    close: function () { if (mod) mod.then(function (m) { m.close(); }); },
    isOpen: function () { return !!(window.__mrm && window.__mrm.opened()); },
    reset: function () { if (mod) mod.then(function (m) { m.reset(); }); }
  };
  var _l = load; load = function () { return _l().then(function (m) { window.__mrm = m; return m; }); };
})();
