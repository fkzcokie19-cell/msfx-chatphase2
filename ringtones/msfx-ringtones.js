/* MSFX CALL RINGTONE — mesin pemutar.
   ==========================================================================
   Modul ini TIDAK menyentuh Firestore dan TIDAK tahu apa-apa soal WebRTC. Ia
   hanya memutar/menghentikan audio. Penyimpanan preferensi dan pemicunya
   ditangani index.html, supaya sistem panggilan yang sudah berjalan tidak
   perlu diubah sama sekali.

   Dua elemen audio DIPISAH dengan sengaja:
     - dering panggilan masuk (berulang)
     - pratinjau di halaman pengaturan (sekali jalan)
   Kalau dijadikan satu, menekan pratinjau saat ada panggilan masuk akan
   memotong deringnya, dan menutup pengaturan bisa mematikan dering yang
   seharusnya masih berbunyi.
   ========================================================================== */
"use strict";
(function () {
  const BASE = "ringtones/";
  const LIST = [
    { id: "signature-gold", name: "MSFX Signature Gold", file: "msfx-signature-gold.mp3", desc: "Hangat, mewah" },
    { id: "cyber-pulse",    name: "MSFX Cyber Pulse",    file: "msfx-cyber-pulse.mp3",    desc: "Elektronik, berdenyut" },
    { id: "cinematic",      name: "MSFX Cinematic",      file: "msfx-cinematic.mp3",      desc: "Sinematik, menegang" },
    { id: "digital-ring",   name: "MSFX Digital Ring",   file: "msfx-digital-ring.mp3",   desc: "Bersih, modern" },
    { id: "classic-ring",   name: "MSFX Classic Ring",   file: "msfx-classic-ring.mp3",   desc: "Dering telepon klasik" }
  ];
  const DEFAULT_ID = "signature-gold";
  const MAP = Object.create(null); LIST.forEach(r => { MAP[r.id] = r; });

  /* id dari preferensi tersimpan WAJIB dicocokkan ke katalog. Tanpa ini, nilai
     lama/rusak akan menghasilkan URL yang tidak ada dan dering jadi senyap. */
  const valid = id => (typeof id === "string" && MAP[id]) ? id : DEFAULT_ID;
  const urlOf = id => BASE + MAP[valid(id)].file;

  let prefs = { id: DEFAULT_ID, vol: 0.8, on: true };
  let ringEl = null, prevEl = null, blocked = false, onBlocked = null;

  function mk(loop) {
    const a = new Audio();
    a.preload = "auto"; a.loop = !!loop;
    a.setAttribute("playsinline", "");          // iOS: jangan rebut layar penuh
    return a;
  }

  function stopEl(a) {
    if (!a) return;
    try { a.pause(); a.currentTime = 0; } catch (e) {}
  }

  /* ---- dering panggilan masuk ---- */
  function startRing() {
    if (!prefs.on) return false;
    if (!ringEl) ringEl = mk(true);
    const want = urlOf(prefs.id);
    // ganti sumber hanya bila perlu — mengganti src selalu memaksa muat ulang
    if (!ringEl.src || ringEl.src.indexOf(want) === -1) ringEl.src = want;
    ringEl.loop = true;
    ringEl.volume = Math.max(0, Math.min(1, prefs.vol));
    try { ringEl.currentTime = 0; } catch (e) {}
    const p = ringEl.play();
    if (p && p.catch) p.catch(() => {
      /* iOS/Android memblokir audio sebelum ada interaksi pengguna. Ini BUKAN
         kegagalan fatal: panggilannya tetap masuk dan terlihat. Pemanggil
         diberi tahu supaya bisa menampilkan petunjuk & menggetarkan perangkat. */
      blocked = true; try { onBlocked && onBlocked(); } catch (e) {}
    });
    return true;
  }
  function stopRing() { blocked = false; stopEl(ringEl); if (ringEl) ringEl.loop = false; }
  const isRinging = () => !!(ringEl && !ringEl.paused);

  /* ---- pratinjau di pengaturan ---- */
  function preview(id) {
    stopPreview();
    if (!prevEl) prevEl = mk(false);
    prevEl.src = urlOf(id);
    prevEl.loop = false;
    prevEl.volume = Math.max(0, Math.min(1, prefs.vol));
    const p = prevEl.play();
    if (p && p.catch) p.catch(() => { blocked = true; try { onBlocked && onBlocked(); } catch (e) {} });
    return prevEl;
  }
  function stopPreview() { stopEl(prevEl); }
  const isPreviewing = () => !!(prevEl && !prevEl.paused);

  /* Dipanggil dari dalam gesture pengguna: "membuka kunci" audio pada iOS
     dengan memutar sangat singkat tanpa suara. */
  function unlock() {
    try {
      if (!ringEl) ringEl = mk(true);
      if (!ringEl.src) ringEl.src = urlOf(prefs.id);
      const v = ringEl.volume; ringEl.volume = 0;
      const p = ringEl.play();
      if (p && p.then) p.then(() => { stopEl(ringEl); ringEl.volume = v; blocked = false; })
                        .catch(() => { ringEl.volume = v; });
      else { stopEl(ringEl); ringEl.volume = v; }
    } catch (e) {}
  }

  function setPrefs(p) {
    p = p || {};
    if ("id" in p) prefs.id = valid(p.id);
    if ("vol" in p) { const v = Number(p.vol); if (isFinite(v)) prefs.vol = Math.max(0, Math.min(1, v)); }
    if ("on" in p) prefs.on = !!p.on;
    if (ringEl) ringEl.volume = prefs.vol;
    if (prevEl) prevEl.volume = prefs.vol;
    if (!prefs.on) { stopRing(); stopPreview(); }
    return { ...prefs };
  }

  /* Keputusan "kapan berdering" ditaruh DI SINI, bukan di index.html, supaya
     bisa diuji perilakunya secara langsung. Versi sebelumnya menaruhnya di
     index.html dan satu-satunya pemeriksaan adalah pencocokan teks kode — uji
     mutasi membuktikan penghapusan stopRing() LOLOS tanpa ketahuan. */
  function applyCallState(state) {
    if (state === "incoming") { if (!isRinging()) startRing(); return "ring"; }
    stopRing();                 // dijawab, ditolak, dibatalkan, selesai, apa pun
    return "stop";
  }

  window.MSFX_RING = {
    applyCallState,
    LIST, MAP, DEFAULT_ID, valid, urlOf,
    getPrefs: () => ({ ...prefs }), setPrefs,
    startRing, stopRing, isRinging,
    preview, stopPreview, isPreviewing,
    unlock,
    isBlocked: () => blocked,
    onBlocked: fn => { onBlocked = fn; }
  };
})();
