// MSFX MUSIC ROOM (v49) — dengar bareng komunitas MSFX Trade Circle.
//
// BATAS YANG DITETAPKAN SPOTIFY, BUKAN OLEH KODE INI
// ============================================================================
// Spotify TIDAK mengizinkan audio mereka diunduh, disimpan, di-proxy, atau
// disiarkan dari satu akun ke banyak pendengar. Jadi modul ini TIDAK pernah
// menyentuh audio. Pemutaran terjadi di perangkat masing-masing member lewat
// Spotify Embed resmi (iframe open.spotify.com):
//   * member yang login Spotify PREMIUM di browser yang sama -> lagu penuh;
//   * member lain -> pratinjau 30 detik.
// Itu perilaku Spotify sendiri. Tidak ada cara melewatinya tanpa melanggar
// ketentuan mereka, dan modul ini tidak mencobanya.
//
// YANG DISIARKAN LEWAT FIRESTORE hanyalah METADATA + keadaan bersama:
// id lagu, judul, artis, sampul, durasi, posisi, dan status jeda.
//
// DUA MODE PER ROOM
//   "dj"   : satu orang pegang kontrol; pemutar member lain menyusul otomatis.
//   "free" : antrean tetap bersama, tapi tiap orang memutar sendiri tanpa sinkron.
//
// KONTROL DJ BERGILIR
//   Kontrol dipegang lewat SEWA berbatas waktu (djUntil). Selama sewa hidup,
//   tidak ada yang bisa merebut. DJ memperbarui sewanya berkala; kalau DJ
//   menutup aplikasi, sewa kedaluwarsa sendiri dan member berikutnya boleh
//   mengambil kontrol. Tidak perlu backend untuk itu — Rules yang menjaganya.
//
// BIAYA KUOTA (Firebase Spark): tulis HANYA saat DJ mengganti lagu/jeda/geser
// posisi, saat sewa diperbarui (~tiap 35 detik, hanya oleh DJ), dan saat antrean
// berubah. TIDAK ADA denyut posisi per detik — pendengar menghitung posisi dari
// startedAt (jam server) + posMs.
//
// JUJUR SOAL KETEPATAN: posisi dihitung pendengar dengan jam perangkatnya
// sendiri, jadi perbedaan jam antar-perangkat bisa membuat selisih beberapa
// detik. Ada tombol "Samakan ulang" untuk itu, dan setiap pergantian lagu
// menyinkronkan ulang sehingga selisihnya tidak menumpuk.

const ROOMS = [
  { id: "lounge", n: "Lounge", d: "Santai sambil pantau market" },
  { id: "focus", n: "Focus", d: "Tenang untuk analisa" },
  { id: "party", n: "Party", d: "Ramai setelah sesi tutup" }
];
const LEASE_MS = 75000;        // sewa kontrol DJ yang diminta (Rules membatasi maksimum 2 menit)
const RENEW_MS = 35000;        // DJ memperbarui sewa secepat ini
const DRIFT_MS = 2500;         // selisih posisi yang masih dibiarkan sebelum menyamakan ulang
const EMBED_API = "https://open.spotify.com/embed/iframe-api/v1";

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const X = () => window.MSFX_MRX || null;

let root = null, open_ = false, rid = "lounge";
let offRoom = null, offQueue = null, room = null, queue = [];
let ctrl = null, ctrlEl = null, apiPromise = null, joined = false, lastKey = "", renewT = null, tickT = null;
let searching = false, results = [], searchErr = "", lastWriteErr = "";

/* ---------- Spotify Embed: dimuat sekali, dipakai ulang ---------- */
function embedApi() {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((res, rej) => {
    if (window.__msfxSpotifyApi) return res(window.__msfxSpotifyApi);
    const prev = window.onSpotifyIframeApiReady;
    window.onSpotifyIframeApiReady = api => { window.__msfxSpotifyApi = api; try { prev && prev(api); } catch (e) {} res(api); };
    if (!document.querySelector('script[data-msfx-spotify]')) {
      const s = document.createElement("script");
      s.src = EMBED_API; s.async = true; s.dataset.msfxSpotify = "1";
      s.onerror = () => rej(new Error("Spotify Embed tidak bisa dimuat."));
      document.head.appendChild(s);
    }
    setTimeout(() => rej(new Error("Spotify Embed tidak merespons.")), 15000);
  }).catch(e => { apiPromise = null; throw e; });
  return apiPromise;
}
/* Dokumentasi resmi Embed hanya MENYEBUT dua metode controller: loadEntity (menerima URI maupun
   URL penuh) dan togglePlay(). Nama lama loadUri serta play/resume/pause/seek TIDAK dijamin ada.
   Karena itu setiap metode diperiksa dulu sebelum dipanggil, dan selalu ada jalan mundur:
   membuat ulang controller dengan uri baru — itu satu-satunya cara memuat lagu yang pasti ada,
   sebab createController memang menerima uri di options. */
const can = (c, m) => !!(c && typeof c[m] === "function");
let seekOff = false;           // true bila perangkat/versi Embed ini tidak menyediakan seek

function mkCtrl(api, slot, uri) {
  return new Promise(res => {
    const o = { width: "100%", height: 80 };
    if (uri) o.uri = uri;                                   // contoh resmi SELALU menyertakan uri
    api.createController(slot, o, c => res(c));
  });
}
function wireCtrl(c) {
  try {
    c.addListener("playback_update", e => {
      const d = e && e.data; if (!d) return;
      root && root.querySelectorAll("[data-mr=localpos]").forEach(el => { el.textContent = mmss(d.position || 0); });
    });
  } catch (e) {}
  return c;
}
async function ensureCtrl(trackId) {
  if (ctrl) return ctrl;
  const api = await embedApi();
  const host = root && root.querySelector("[data-mr=embed]");
  if (!host) throw new Error("Panel belum siap.");
  host.innerHTML = '<div data-mr=embedslot></div>';
  ctrlEl = host.querySelector("[data-mr=embedslot]");
  ctrl = wireCtrl(await mkCtrl(api, ctrlEl, trackId ? "spotify:track:" + trackId : ""));
  return ctrl;
}
/* Muat lagu ke pemutar. Urutan: loadEntity -> loadUri -> buat ulang controller. */
async function showTrack(id) {
  if (!id) return false;
  const uri = "spotify:track:" + id;
  const c = await ensureCtrl(id);
  if (can(c, "loadEntity")) {
    try { c.loadEntity(uri); return true; } catch (e) {}
    try { c.loadEntity({ type: "track", id: id, uri: uri }); return true; } catch (e) {}
  }
  if (can(c, "loadUri")) { try { c.loadUri(uri); return true; } catch (e) {} }
  // jalan mundur terakhir: bangun ulang pemutar dengan uri yang diminta
  try {
    const api = await embedApi();
    const host = root && root.querySelector("[data-mr=embed]");
    if (!host) return false;
    try { can(ctrl, "destroy") && ctrl.destroy(); } catch (e) {}
    host.innerHTML = '<div data-mr=embedslot></div>';
    ctrlEl = host.querySelector("[data-mr=embedslot]");
    ctrl = wireCtrl(await mkCtrl(api, ctrlEl, uri));
    return true;
  } catch (e) { return false; }
}
/* play/pause/seek hanya dipakai bila benar-benar tersedia. Kalau seek tidak ada, room tetap
   berbagi "sedang memutar apa" — hanya posisinya yang tidak bisa disamakan. Itu dikatakan apa adanya
   di layar, bukan didiamkan seolah-olah sinkron padahal tidak. */
function goPlay(c) { if (can(c, "resume")) return c.resume(); if (can(c, "play")) return c.play(); if (can(c, "togglePlay")) return c.togglePlay(); }
function goPause(c) { if (can(c, "pause")) return c.pause(); if (can(c, "togglePlay")) return c.togglePlay(); }
function goSeek(c, ms) { if (can(c, "seek")) { try { c.seek(ms / 1000); return true; } catch (e) {} } seekOff = true; return false; }

/* ---------- keadaan room ---------- */
const hasTrack = () => !!(room && room.trackId);
const msOf = t => (t && typeof t.toMillis === "function" ? t.toMillis() : (typeof t === "number" ? t : 0));
const djLeft = () => room ? Math.max(0, msOf(room.djUntil) - Date.now()) : 0;
const isDjLive = () => !!(room && room.djUid && djLeft() > 0);
const meIsDj = () => { const x = X(); return !!(x && isDjLive() && room.djUid === x.uid()); };
const isStaff = () => { const x = X(); const r = x && x.role && x.role(); return r === "FOUNDER" || r === "ADMIN" || r === "MODERATOR"; };
const canControl = () => meIsDj() || (!isDjLive() && !!X()) || isStaff();
const syncMode = () => !!(room && room.mode === "dj");
function targetPos() {
  if (!hasTrack()) return 0;
  if (room.paused) return room.posMs || 0;
  const st = msOf(room.startedAt);
  if (!st) return room.posMs || 0;
  return Math.max(0, (room.posMs || 0) + (Date.now() - st));
}

/* ---------- menulis ke Firestore (lewat jembatan) ---------- */
async function write(patch, what) {
  const x = X(); if (!x) return;
  lastWriteErr = "";
  try { await x.patchRoom(rid, patch); }
  catch (e) {
    // Penolakan Rules ditampilkan APA ADANYA. Tidak berpura-pura berhasil.
    lastWriteErr = (e && e.code === "permission-denied")
      ? (what || "Perubahan") + " ditolak: Rules Music Room belum di-deploy (firestore-rules-v49-MUSIC-USULAN.txt)."
      : (what || "Perubahan") + " gagal: " + ((e && e.message) || "tidak diketahui");
    paint();
  }
}
const leaseTs = () => Date.now() + LEASE_MS;
function takeDj() {
  const x = X(); if (!x) return;
  write({ djUid: x.uid(), djName: String(x.name() || "Member").slice(0, 30), djUntil: leaseTs(), mode: "dj", keepStarted: true }, "Ambil kontrol");
}
function releaseDj() { write({ djUid: "", djName: "", djUntil: Date.now() - 1000, keepStarted: true }, "Lepas kontrol"); }
function setMode(m) { write({ mode: m, keepStarted: true }, "Ganti mode"); }
function playTrack(t) {
  const x = X(); if (!x) return;
  write({
    trackId: t.trackId || t.id, trackName: String(t.name || "").slice(0, 160), trackArtist: String(t.artist || "").slice(0, 160),
    trackImg: String(t.img || "").slice(0, 300), trackMs: Math.max(0, Math.min(3600000, Math.round(t.ms || 0))),
    posMs: 0, paused: false, byUid: x.uid(), byName: String(x.name() || "Member").slice(0, 30),
    djUid: x.uid(), djName: String(x.name() || "Member").slice(0, 30), djUntil: leaseTs(), startedAt: "now"
  }, "Putar lagu");
}
function togglePause() {
  if (!hasTrack()) return;
  const pos = Math.min(room.trackMs || 3600000, targetPos());
  write({ paused: !room.paused, posMs: Math.max(0, Math.min(3600000, Math.round(pos))), startedAt: "now", djUntil: leaseTs(), keepDj: true },
    room.paused ? "Lanjutkan" : "Jeda");
}
function renewLease() { if (meIsDj()) write({ djUntil: leaseTs(), keepDj: true, keepStarted: true, keepTrack: true }, "Perbarui sewa"); }

/* ---------- menyamakan pemutar lokal dengan keadaan room ---------- */
async function syncPlayer(force) {
  if (!open_ || !joined || !syncMode() || !hasTrack()) return;
  const key = room.trackId + "|" + msOf(room.startedAt) + "|" + (room.paused ? "p" : "r") + "|" + (room.posMs || 0);
  const newTrack = !lastKey.startsWith(room.trackId + "|");
  if (!force && key === lastKey) return;
  lastKey = key;
  const pos = Math.min(room.trackMs || 3600000, targetPos());
  if (newTrack || force) {
    const okLoad = await showTrack(room.trackId);
    if (!okLoad) { lastWriteErr = "Pemutar Spotify tidak bisa memuat lagu di perangkat ini."; paint(); return; }
    setTimeout(() => { goSeek(ctrl, pos); if (!room.paused) goPlay(ctrl); else goPause(ctrl); paint(); }, 900);
    return;
  }
  let c; try { c = await ensureCtrl(room.trackId); } catch (e) { return; }
  goSeek(c, pos);
  if (room.paused) goPause(c); else goPlay(c);
}
async function joinListen() {
  joined = true; paint();
  try { await ensureCtrl(hasTrack() ? room.trackId : ""); } catch (e) { joined = false; lastWriteErr = e.message || "Spotify Embed gagal dimuat."; paint(); return; }
  if (syncMode() && hasTrack()) await syncPlayer(true);
  else if (hasTrack()) await showTrack(room.trackId);
  paint();
}

/* ---------- pencarian lagu ---------- */
async function doSearch(q) {
  const x = X(); if (!x || !q.trim()) return;
  searching = true; searchErr = ""; results = []; paint();
  try {
    const tok = await x.token(false);
    if (!tok) throw new Error("Sesi login berakhir. Masuk ulang.");
    const r = await fetch("/.netlify/functions/spotify?q=" + encodeURIComponent(q.trim()) + "&limit=8",
      { headers: { Authorization: "Bearer " + tok }, cache: "no-store" });
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok || !j || j.ok !== true) {
      searchErr = (j && j.code === "not_configured")
        ? "Pencarian lagu belum aktif: SPOTIFY_CLIENT_ID dan SPOTIFY_CLIENT_SECRET belum diset di Netlify."
        : (j && j.error) || ("Pencarian gagal (HTTP " + r.status + ").");
    } else results = Array.isArray(j.tracks) ? j.tracks : [];
  } catch (e) { searchErr = (e && e.message) || "Pencarian gagal."; }
  searching = false; paint();
}
async function addToQueue(t) {
  const x = X(); if (!x) return;
  try { await x.addTrack(rid, { trackId: t.id, name: t.name, artist: t.artist, img: t.img, ms: t.ms }); lastWriteErr = ""; }
  catch (e) {
    lastWriteErr = (e && e.code === "permission-denied")
      ? "Tambah ke antrean ditolak: Rules Music Room belum di-deploy (firestore-rules-v49-MUSIC-USULAN.txt)."
      : "Tambah ke antrean gagal: " + ((e && e.message) || "tidak diketahui");
  }
  paint();
}
async function dropFromQueue(qid) {
  const x = X(); if (!x) return;
  try { await x.removeTrack(rid, qid); lastWriteErr = ""; } catch (e) { lastWriteErr = "Hapus dari antrean gagal: " + ((e && e.message) || "ditolak"); }
  paint();
}

/* ---------- tampilan ---------- */
function paint() {
  if (!root) return;
  const x = X(), r = ROOMS.find(a => a.id === rid) || ROOMS[0];
  const dj = isDjLive() ? esc(room.djName || "Member") : "";
  const sync = syncMode();
  root.querySelector("[data-mr=segs]").innerHTML = ROOMS.map(a =>
    `<button type="button" class="mr-seg${a.id === rid ? " on" : ""}" data-room="${a.id}">${esc(a.n)}</button>`).join("");
  root.querySelector("[data-mr=sub]").textContent = r.d;

  const modeBox = root.querySelector("[data-mr=mode]");
  modeBox.innerHTML = `<span class="mr-mode${sync ? " is-dj" : ""}">${sync ? "MODE DJ · sinkron" : "MODE BEBAS · putar sendiri"}</span>` +
    (canControl() ? `<button type="button" class="mr-lnk" data-a="mode">${sync ? "Ubah ke bebas" : "Ubah ke DJ"}</button>` : "");

  root.querySelector("[data-mr=dj]").innerHTML = sync
    ? (isDjLive()
      ? `<b>DJ: ${dj}${meIsDj() ? " (kamu)" : ""}</b><small>Sewa kontrol habis dalam ${Math.ceil(djLeft() / 1000)} dtk</small>` +
        (meIsDj() ? `<button type="button" class="mr-lnk" data-a="release">Lepas kontrol</button>` : (isStaff() ? `<button type="button" class="mr-lnk" data-a="force">Lepas paksa (staff)</button>` : ""))
      : `<b>Kontrol kosong</b><small>Siapa pun boleh ambil kontrol sekarang</small><button type="button" class="mr-b" data-a="take">Ambil kontrol</button>`)
    : `<b>Mode bebas</b><small>Antrean tetap bersama, pemutaran masing-masing</small>`;

  const np = root.querySelector("[data-mr=np]");
  np.innerHTML = hasTrack()
    ? `${room.trackImg ? `<img src="${esc(room.trackImg)}" alt="" loading="lazy">` : '<i class="mr-ph" aria-hidden="true">♪</i>'}
       <div class="mr-npt"><b>${esc(room.trackName || "—")}</b><small>${esc(room.trackArtist || "")}</small>
       <em>${room.paused ? "Dijeda" : "Berjalan"} · <span data-mr=pos>${mmss(targetPos())}</span> / ${mmss(room.trackMs || 0)}${room.byName ? " · dipilih " + esc(room.byName) : ""}</em></div>`
    : `<i class="mr-ph" aria-hidden="true">♪</i><div class="mr-npt"><b>Belum ada lagu</b><small>Cari lagu di bawah, lalu putar atau masukkan ke antrean.</small></div>`;

  /* Tombol mengikuti keadaan. "Ikut dengar" HANYA muncul kalau sudah ada lagu — kalau ditampilkan
     saat belum ada lagu, yang terbentuk cuma pemutar kosong yang diam, dan itu terbaca seperti kerusakan.
     Saat belum ada lagu, yang ditawarkan adalah langkah yang sebenarnya: ambil kontrol, lalu cari lagu. */
  const ctl = root.querySelector("[data-mr=ctl]");
  ctl.innerHTML = hasTrack()
    ? ((sync && meIsDj() ? `<button type="button" class="mr-b" data-a="pp">${room.paused ? "Lanjutkan" : "Jeda"}</button>` : "") +
       (sync && meIsDj() && queue.length ? `<button type="button" class="mr-b alt" data-a="next">Lagu berikutnya</button>` : "") +
       (!joined ? `<button type="button" class="mr-b" data-a="join">Ikut dengar</button>`
                : (sync ? `<button type="button" class="mr-b alt" data-a="resync">Samakan ulang</button>` : "")))
    : `<button type="button" class="mr-b" data-a="find">Cari lagu</button>`;

  /* Kotak pemutar: selama controller belum dibuat, isinya penjelasan LANGKAH BERIKUTNYA yang tepat,
     bukan kalimat umum. Begitu controller ada, jangan disentuh — di dalamnya ada iframe Spotify. */
  if (!ctrl) {
    const host = root.querySelector("[data-mr=embed]");
    if (host) {
      const step = !hasTrack()
        ? (sync && !isDjLive() ? "Belum ada lagu. Ketuk <b>Ambil kontrol</b> di atas, lalu cari lagu di bawah dan ketuk <b>▶</b> pada hasilnya."
                               : "Belum ada lagu. Cari lagu di bawah, lalu ketuk <b>▶</b> pada hasilnya.")
        : "Ketuk <b>Ikut dengar</b> untuk menyalakan pemutar Spotify di perangkat ini.";
      host.innerHTML = `<p class="mr-empty">${step}</p>`;
    }
  }

  root.querySelector("[data-mr=notice]").innerHTML =
    `<b>Cara dengarnya</b><span>Lagu diputar lewat Spotify Embed di perangkatmu sendiri. Kalau kamu login <b>Spotify Premium</b> di browser ini, lagunya penuh. Kalau tidak, Spotify hanya memberi <b>pratinjau 30 detik</b> — itu aturan Spotify, bukan batasan aplikasi ini.</span>` +
    (joined ? `<span>Kalau pemutar di bawah diam, ketuk tombol putar di dalam kotak Spotify itu sekali. Peramban melarang suara dimulai tanpa sentuhan langsung pada pemutarnya.</span>` : "") +
    (seekOff ? `<span>Perangkat ini tidak mengizinkan penyamaan posisi, jadi room hanya berbagi lagu yang sedang diputar — bukan detik yang sama persis.</span>` : "") +
    (lastWriteErr ? `<span class="mr-err">${esc(lastWriteErr)}</span>` : "");

  const ql = root.querySelector("[data-mr=queue]");
  ql.innerHTML = queue.length
    ? queue.map(q => {
      const mine = x && q.byUid === x.uid(), may = mine || meIsDj() || isStaff();
      return `<div class="mr-q">${q.img ? `<img src="${esc(q.img)}" alt="" loading="lazy">` : '<i class="mr-ph sm" aria-hidden="true">♪</i>'}
        <div class="mr-qt"><b>${esc(q.name)}</b><small>${esc(q.artist)}</small><em>${esc(q.byName || "Member")}${q.ms ? " · " + mmss(q.ms) : ""}</em></div>
        ${sync && meIsDj() ? `<button type="button" class="mr-ic" data-play="${esc(q.id)}" aria-label="Putar sekarang">▶</button>` : ""}
        ${!sync ? `<button type="button" class="mr-ic" data-local="${esc(q.id)}" aria-label="Putar di perangkatku">▶</button>` : ""}
        ${may ? `<button type="button" class="mr-ic rm" data-drop="${esc(q.id)}" aria-label="Hapus dari antrean">✕</button>` : ""}</div>`;
    }).join("")
    : `<p class="mr-empty">Antrean kosong. Semua member boleh menambah lagu.</p>`;
  root.querySelector("[data-mr=qn]").textContent = queue.length ? String(queue.length) : "0";

  const res = root.querySelector("[data-mr=res]");
  res.innerHTML = searching ? `<p class="mr-empty">Mencari…</p>`
    : searchErr ? `<p class="mr-err">${esc(searchErr)}</p>`
    : results.length ? results.map(t => `<div class="mr-r">${t.img ? `<img src="${esc(t.img)}" alt="" loading="lazy">` : '<i class="mr-ph sm" aria-hidden="true">♪</i>'}
        <div class="mr-qt"><b>${esc(t.name)}${t.explicit ? ' <em class="mr-x">E</em>' : ""}</b><small>${esc(t.artist)}</small><em>${esc(t.album)}${t.ms ? " · " + mmss(t.ms) : ""}${t.hasPreview ? "" : " · pratinjau tidak tersedia"}</em></div>
        <button type="button" class="mr-ic" data-add="${esc(t.id)}" aria-label="Tambah ke antrean">+</button>
        ${canControl() && syncMode() ? `<button type="button" class="mr-ic" data-now="${esc(t.id)}" aria-label="Putar sekarang">▶</button>` : ""}</div>`).join("")
    : "";
}

/* ---------- pasang / lepas ---------- */
function watch() {
  const x = X(); if (!x) return;
  if (offRoom) { offRoom(); offRoom = null; }
  if (offQueue) { offQueue(); offQueue = null; }
  room = null; queue = []; lastKey = ""; lastWriteErr = ""; paint();
  offRoom = x.watchRoom(rid, d => { room = d; paint(); if (joined) syncPlayer(false); });
  offQueue = x.watchQueue(rid, l => { queue = l || []; paint(); });
  x.ensureRoom(rid).catch(() => {});
}
function html() {
  return `<div class="mr-wrap">
    <header class="mr-top">
      <button class="mr-back" type="button" data-a="exit" aria-label="Kembali"><span aria-hidden="true">‹</span> Kembali</button>
      <h2>MSFX Music Room</h2>
    </header>
    <div class="mr-segs" data-mr=segs role="group" aria-label="Pilih room musik"></div>
    <p class="mr-sub" data-mr=sub></p>
    <div class="mr-modebar" data-mr=mode></div>
    <div class="mr-djbar" data-mr=dj></div>
    <div class="mr-np" data-mr=np></div>
    <div class="mr-embed" data-mr=embed><p class="mr-empty">Ketuk “Ikut dengar” untuk menyalakan pemutar Spotify di perangkat ini.</p></div>
    <div class="mr-ctl" data-mr=ctl></div>
    <div class="mr-notice" data-mr=notice></div>
    <div class="mr-sec">Antrean <span class="mr-badge" data-mr=qn>0</span></div>
    <div class="mr-list" data-mr=queue></div>
    <div class="mr-sec">Cari lagu</div>
    <form class="mr-search" data-mr=form><input type="search" data-mr=q placeholder="Judul lagu atau artis" maxlength="80" autocomplete="off" aria-label="Cari lagu di Spotify"><button class="mr-b" type="submit">Cari</button></form>
    <div class="mr-list" data-mr=res></div>
  </div>`;
}
function wire() {
  root.addEventListener("click", e => {
    const seg = e.target.closest("[data-room]");
    if (seg) { if (seg.dataset.room !== rid) { rid = seg.dataset.room; joined = false; lastKey = ""; watch(); } return; }
    const a = e.target.closest("[data-a]");
    if (a) {
      const k = a.dataset.a;
      if (k === "exit") return close();
      if (k === "take") return takeDj();
      if (k === "release" || k === "force") return releaseDj();
      if (k === "mode") return setMode(syncMode() ? "free" : "dj");
      if (k === "pp") return togglePause();
      if (k === "join") return joinListen();
      if (k === "resync") return syncPlayer(true);
      if (k === "find") {                                  // bawa pengguna ke langkah berikutnya, jangan suruh mencari sendiri
        const q = root.querySelector("[data-mr=q]");
        if (q) { try { q.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { q.scrollIntoView(); } setTimeout(() => q.focus(), 350); }
        return;
      }
      if (k === "next") { const q = queue[0]; if (q) { playTrack(q); dropFromQueue(q.id); } return; }
    }
    const pl = e.target.closest("[data-play]");
    if (pl) { const q = queue.find(z => z.id === pl.dataset.play); if (q) { playTrack(q); dropFromQueue(q.id); } return; }
    const lo = e.target.closest("[data-local]");
    if (lo) { const q = queue.find(z => z.id === lo.dataset.local); if (q) localPlay(q.trackId); return; }
    const dr = e.target.closest("[data-drop]");
    if (dr) return dropFromQueue(dr.dataset.drop);
    const ad = e.target.closest("[data-add]");
    if (ad) { const t = results.find(z => z.id === ad.dataset.add); if (t) addToQueue(t); return; }
    const nw = e.target.closest("[data-now]");
    if (nw) { const t = results.find(z => z.id === nw.dataset.now); if (t) playTrack({ trackId: t.id, name: t.name, artist: t.artist, img: t.img, ms: t.ms }); return; }
  });
  root.querySelector("[data-mr=form]").addEventListener("submit", e => {
    e.preventDefault(); doSearch(root.querySelector("[data-mr=q]").value);
  });
}
async function localPlay(trackId) {
  joined = true; paint();
  try { if (!(await showTrack(trackId))) lastWriteErr = "Pemutar Spotify tidak bisa memuat lagu di perangkat ini."; } catch (e) { lastWriteErr = e.message || "Pemutar gagal dimuat."; }
  paint();
}

export function open() {
  const x = X(); if (!x || open_) return;
  if (!root) {
    root = document.createElement("div");
    root.id = "mrp"; root.className = "mrp"; root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "MSFX Music Room");
    root.innerHTML = html();
    document.body.appendChild(root);
    wire();
  }
  open_ = true; root.hidden = false; document.documentElement.classList.add("mr-lock");
  try { x.push && x.push(); } catch (e) {}   // satu entri riwayat: tombol Back HP menutup panel, bukan keluar aplikasi
  watch();
  if (renewT) clearInterval(renewT);
  renewT = setInterval(() => { if (open_ && meIsDj()) renewLease(); }, RENEW_MS);
  if (tickT) clearInterval(tickT);
  tickT = setInterval(() => {
    if (!open_ || document.hidden) return;
    const p = root && root.querySelector("[data-mr=pos]");
    if (p && hasTrack()) p.textContent = mmss(targetPos());
    const d = root && root.querySelector("[data-mr=dj] small");
    if (d && syncMode() && isDjLive()) d.textContent = "Sewa kontrol habis dalam " + Math.ceil(djLeft() / 1000) + " dtk";
    if (joined && syncMode() && hasTrack() && !room.paused && ctrl) {
      // menyamakan ulang hanya kalau selisihnya sudah di luar batas — bukan tiap detik
      try { ctrl.getCurrentState && ctrl.getCurrentState().then(st => {
        const cur = st && st.position; if (typeof cur !== "number") return;
        if (Math.abs(cur - targetPos()) > DRIFT_MS) syncPlayer(true);
      }).catch(() => {}); } catch (e) {}
    }
  }, 1000);
  paint();
}
export function close() {
  if (!open_) return false;
  open_ = false;
  if (root) root.hidden = true;
  document.documentElement.classList.remove("mr-lock");
  if (offRoom) { offRoom(); offRoom = null; }
  if (offQueue) { offQueue(); offQueue = null; }
  if (renewT) { clearInterval(renewT); renewT = null; }
  if (tickT) { clearInterval(tickT); tickT = null; }
  try { goPause(ctrl); } catch (e) {}
  joined = false; lastKey = "";
  return true;
}
export function opened() { return open_; }
export function reset() {
  close();
  try { ctrl && ctrl.destroy && ctrl.destroy(); } catch (e) {}
  ctrl = null; ctrlEl = null; room = null; queue = []; results = []; searchErr = ""; lastWriteErr = "";
  if (root) { root.remove(); root = null; }
}
