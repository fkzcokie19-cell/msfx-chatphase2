/* MSFX STORE 2.0 (Stage 2–3) — pemuat ringan (lazy), pola sama dengan game/gc-loader.js. Modul & CSS Store baru diunduh saat tab Store dibuka pertama kali.
   Tidak menyentuh Firebase/auth sendiri: identitas lewat jembatan window.MSFX_STX yang dipasang index.html. */
(function () {
  var base = (document.currentScript && document.currentScript.src) || (location.href.replace(/[^/]*$/, "") + "store/st-loader.js"), mod = null, css = null, busy = false;
  var V = "3";
  function el() { return document.getElementById("t-store"); }
  function loadCss() {
    if (css) return css;
    css = new Promise(function (ok, no) {
      var l = document.createElement("link"); l.rel = "stylesheet"; l.href = new URL("st.css?v=" + V, base).href;
      l.onload = function () { ok(); }; l.onerror = function () { css = null; try { l.remove(); } catch (e) {} no(new Error("css")); };
      document.head.appendChild(l);
    });
    return css;
  }
  function load() {
    return Promise.all([loadCss(), mod || (mod = import(new URL("st.js?v=" + V, base).href).catch(function (e) { mod = null; throw e; }))]).then(function (r) { return r[1]; });
  }
  // Keadaan muat / gagal ditulis dengan gaya sebaris (CSS Store bisa saja belum terunduh). Teks pengguna tidak dimasukkan ke HTML.
  var BOX = "display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:32px 24px;background:#030303;color:#f6f4ee;font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
  function paint(kind) {
    var t = el(); if (!t) return; t.textContent = "";
    var box = document.createElement("div"); box.setAttribute("style", BOX); box.setAttribute("data-st-loader", kind);
    var b = document.createElement("b"); b.setAttribute("style", "font-size:18px;color:#f2c94c");
    var p = document.createElement("p"); p.setAttribute("style", "margin:0;color:#9a9aa3;max-width:32ch");
    if (kind === "loading") { b.textContent = "Memuat MSFX Store…"; box.appendChild(b); box.setAttribute("role", "status"); }
    else {
      b.textContent = "Store gagal dimuat"; p.textContent = "Periksa koneksi internet lalu coba lagi."; box.appendChild(b); box.appendChild(p);
      var r = document.createElement("button"); r.type = "button"; r.id = "st-retry"; r.textContent = "Coba lagi";
      r.setAttribute("style", "min-height:48px;padding:0 24px;border-radius:14px;border:0;font:700 16px system-ui;color:#1a1200;background:linear-gradient(180deg,#fbe08a,#e3b032 55%,#bb8716)");
      r.onclick = function () { api.open(); }; box.appendChild(r); box.setAttribute("role", "alert");
    }
    t.appendChild(box);
  }
  var api = window.MSFX_ST = {
    open: function () {
      var x = window.MSFX_STX; if (!x || !x.uid || !x.uid() || !el()) return;
      if (busy) return; busy = true;
      if (!mod || !el().firstChild) paint("loading");
      load().then(function (m) { busy = false; m.open(el()); }, function () { busy = false; paint("error"); });
    },
    reset: function () { if (mod) mod.then(function (m) { m.reset(); }, function () {}); var t = el(); if (t) t.textContent = ""; },
    deep: function () { return !!(api._m && api._m.deep()); },
    back: function () { if (api._m) api._m.back(); }
  };
  // referensi modul sinkron untuk deep()/back() (dipakai navPop/tombol Back perangkat)
  var _l = load; load = function () { return _l().then(function (m) { api._m = m; return m; }); };
})();
