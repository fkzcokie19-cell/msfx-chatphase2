/* MSFX GAME CENTER — pemuat ringan (lazy). Modul & CSS game baru diunduh saat pertama kali dibuka. Tidak menyentuh Firebase/auth. */
(function () {
  var base = (document.currentScript && document.currentScript.src) || (location.href.replace(/[^/]*$/, "") + "game/gc-loader.js"), mod = null, css = false, busy = false;
  function load() {
    if (!css) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = new URL("gc.css?v=1", base).href; document.head.appendChild(l); css = true; }
    return mod || (mod = import(new URL("gc.js?v=2", base).href).catch(function (e) { mod = null; throw e; }));
  }
  window.MSFX_GC = {
    open: function () {
      var x = window.MSFX_GCX; if (!x || !x.role || !x.role() || busy) return; busy = true;
      load().then(function (m) { busy = false; m.open(); }, function () { busy = false; alert("Game Center gagal dimuat. Periksa koneksi lalu coba lagi."); });
    },
    close: function () { if (mod) mod.then(function (m) { m.close(); }); },
    isOpen: function () { return !!(window.__gcm && window.__gcm.opened()); },
    reset: function () { if (mod) mod.then(function (m) { m.reset(); }); }
  };
  // simpan referensi modul agar isOpen() sinkron (dipakai navPop/tombol Back)
  var _l = load; load = function () { return _l().then(function (m) { window.__gcm = m; return m; }); };
})();
