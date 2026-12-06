/* MSFX ANIMATED TRADING STICKERS — UI (picker + renderer bubble).
   ==========================================================================
   Modul ini TIDAK menyentuh Firestore. Ia hanya:
     - membuka panel pemilih stiker,
     - memanggil balik pengirim pesan yang SUDAH ADA dengan satu penanda teks,
     - menggambar stiker di dalam bubble chat.
   Jalur pengiriman, reply, forward, gambar, dan voice note tetap milik kode
   chat yang lama; tidak ada satu pun yang diganti.
   ========================================================================== */
"use strict";
(function () {
  const C = window.MSFX_STICKERS;
  if (!C) return;   // katalog gagal dimuat: fitur mati total, chat tetap jalan

  /* --- satu <style> per id, disuntik sekali seumur halaman --- */
  const done = Object.create(null);
  function ensureCss(id) {
    if (done[id]) return; done[id] = 1;
    const s = C.MAP[id]; if (!s) return;
    const el = document.createElement("style");
    /* Namanya SENGAJA beda dari atribut bubble (data-stk). Kalau sama, selektor
       seperti [data-stk="buy-now"] akan cocok dengan <style> di <head> lebih
       dulu daripada bubble di <body>. */
    el.setAttribute("data-stkcss", id); el.textContent = s.css;
    document.head.appendChild(el);
  }

  const svgOf = (id) => {
    const s = C.MAP[id]; if (!s) return "";
    ensureCss(id);
    return `<svg viewBox="0 0 200 200" role="img" aria-label="${s.label}" focusable="false">${s.body}</svg>`;
  };

  /* --- hemat baterai: animasi dijeda saat stiker jauh di luar viewport ---
     Memakai animation-play-state (bukan menghapus animasi) supaya saat kembali
     terlihat gerakannya lanjut, bukan mulai dari nol dan terlihat patah. */
  let io = null;
  function observe(el) {
    if (!("IntersectionObserver" in window)) return;
    if (!io) io = new IntersectionObserver((es) => {
      es.forEach((e) => e.target.classList.toggle("stk-off", !e.isIntersecting));
    }, { rootMargin: "140px 0px" });
    io.observe(el);
  }

  /* Dipanggil renderer chat setelah innerHTML diganti. Idempoten. */
  function hydrate(root) {
    (root || document).querySelectorAll(".stk[data-stk]:not([data-stkd])").forEach((el) => {
      const s = C.MAP[el.getAttribute("data-stk")];
      if (!s) { el.remove(); return; }       // id tak dikenal: tidak digambar
      el.setAttribute("data-stkd", "1");
      el.innerHTML = svgOf(s.id);
      observe(el);
    });
  }

  /* HTML bubble. Ukuran dipatok di CSS (bukan dari animasi) supaya tinggi
     bubble tidak berubah-ubah saat animasi berjalan dan chat tidak melompat. */
  const bubble = (id) => (C.MAP[id] ? `<div class="stk" data-stk="${id}" role="img" aria-label="Stiker ${C.MAP[id].label}"></div>` : "");
  const labelOf = (id) => (C.MAP[id] ? C.MAP[id].label : "");

  /* Teks pendek untuk pratinjau reply / forward / daftar percakapan / notifikasi,
     supaya penanda mentah tidak pernah terlihat member. */
  function snippet(body) {
    const s = C.parse(body);
    return s ? "Stiker " + s.label : "";
  }

  /* ================= PANEL PEMILIH ================= */
  let box = null, cat = C.CATS[0][0], onPick = null, lastFocus = null;

  function build() {
    box = document.createElement("div");
    box.className = "stkp"; box.id = "stkp"; box.hidden = true;
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Pilih stiker MSFX");
    box.innerHTML =
      `<div class="stkp-sc" data-stk-close></div>` +
      `<div class="stkp-sh" role="document">` +
        `<div class="stkp-hd"><span class="stkp-gr" aria-hidden="true"></span>` +
          `<b>MSFX Stickers</b>` +
          `<button class="stkp-x" type="button" data-stk-close aria-label="Tutup pemilih stiker">` +
            `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>` +
          `</button></div>` +
        `<div class="stkp-ct" role="tablist" aria-label="Kategori stiker"></div>` +
        `<div class="stkp-gd" role="listbox" aria-label="Stiker"></div>` +
        `<div class="stkp-ft"><small>${C.LIST.length} stiker animasi · ketuk untuk mengirim</small></div>` +
      `</div>`;
    document.body.appendChild(box);

    box.querySelector(".stkp-ct").innerHTML = C.CATS.map(([k, n]) =>
      `<button type="button" role="tab" data-stk-cat="${k}" aria-selected="false">${n}</button>`).join("");

    box.addEventListener("click", (e) => {
      if (e.target.closest("[data-stk-close]")) { close(); return; }
      const t = e.target.closest("[data-stk-cat]");
      if (t) { cat = t.getAttribute("data-stk-cat"); paint(); return; }
      const c = e.target.closest("[data-stk-pick]");
      if (c) {
        const id = c.getAttribute("data-stk-pick");
        if (!C.MAP[id]) return;                 // pertahanan terakhir: id harus ada di katalog
        const f = onPick; close();
        try { f && f(id); } catch (err) {}
      }
    });
    box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  }

  function paint() {
    box.querySelectorAll("[data-stk-cat]").forEach((b) =>
      b.setAttribute("aria-selected", b.getAttribute("data-stk-cat") === cat ? "true" : "false"));
    const gd = box.querySelector(".stkp-gd");
    /* Hanya kategori aktif yang digambar: 35 SVG beranimasi sekaligus membuat
       panel tersendat di perangkat kelas bawah. */
    gd.innerHTML = C.LIST.filter((s) => s.cat === cat).map((s) =>
      `<button class="stkp-c" type="button" role="option" aria-selected="false" data-stk-pick="${s.id}" aria-label="Kirim stiker ${s.label}">` +
        `<span class="stk" data-stk="${s.id}"></span></button>`).join("");
    hydrate(gd);
    gd.scrollTop = 0;
  }

  let exitTm = 0;
  function open(cb) {
    if (!box) build();
    clearTimeout(exitTm);
    onPick = typeof cb === "function" ? cb : null;
    lastFocus = document.activeElement;
    paint();
    box.hidden = false;
    document.documentElement.classList.add("stkp-on");
    /* Satu frame sebelum menambah .in: kalau kelasnya dipasang di frame yang
       sama dengan hidden=false, browser tidak punya keadaan awal untuk
       dianimasikan dan lembarnya melompat langsung ke posisi akhir. */
    requestAnimationFrame(() => requestAnimationFrame(() => box && box.classList.add("in")));
    const f = box.querySelector("[data-stk-cat][aria-selected='true']") || box.querySelector(".stkp-x");
    f && f.focus();
  }
  function close() {
    if (!box || box.hidden) return;
    onPick = null;
    box.classList.remove("in");
    document.documentElement.classList.remove("stkp-on");
    try { lastFocus && lastFocus.focus && lastFocus.focus(); } catch (e) {}
    lastFocus = null;
    /* hidden dipasang SETELAH animasi keluar selesai. Memakai timer, bukan
       transitionend: kalau animasi dimatikan (Reduce Motion) atau transisinya
       terputus, transitionend tidak pernah datang dan panelnya akan menggantung
       di layar selamanya. */
    clearTimeout(exitTm);
    exitTm = setTimeout(() => { if (box && !box.classList.contains("in")) box.hidden = true; }, 420);
  }
  /* isOpen() harus mengikuti apa yang DILIHAT pengguna, bukan atributnya saja:
     selama animasi keluar, panelnya masih terlihat. */
  const isOpen = () => !!box && !box.hidden;

  window.MSFX_STK = { parse: C.parse, token: C.token, bubble, hydrate, snippet, labelOf, svgOf, open, close, isOpen, CATS: C.CATS, count: C.LIST.length };
})();
