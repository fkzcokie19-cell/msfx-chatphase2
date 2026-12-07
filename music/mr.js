// MSFX MUSIC ROOM (v50) — dengar bareng komunitas MSFX Trade Circle.
//
// MENGAPA YOUTUBE, BUKAN SPOTIFY
// ============================================================================
// Spotify Web API menolak melayani dengan HTTP 403 "Active premium subscription
// required for the owner of the app" — syarat akun, bukan cacat kode. Dan bahkan
// bila dibayar, Spotify Embed hanya memberi PRATINJAU 30 DETIK kepada pendengar
// yang bukan Premium, jadi mayoritas member tetap tidak dapat lagu penuh.
//
// YouTube IFrame Player API tidak punya syarat itu:
//   * semua member dapat LAGU PENUH, bukan 30 detik;
//   * seekTo() terdokumentasi dan dapat diandalkan, jadi posisi benar-benar bisa
//     disamakan — pada Spotify Embed seek tidak dijamin ada dan sering harus
//     dipasrahkan;
//   * state ENDED terdeteksi, jadi antrean bisa maju sendiri saat lagu habis.
//
// KETENTUAN YOUTUBE YANG DIPATUHI MODUL INI
//   * audio diputar HANYA lewat IFrame Player resmi — tidak ada unduh, simpan,
//     proxy, atau ekstraksi audio;
//   * pemutarnya TERLIHAT dan tidak ditutupi. YouTube melarang menyembunyikan
//     pemutar untuk memutar audio saja, dan modul ini tidak melakukannya;
//   * kontrol asli pemutar dibiarkan utuh.
//
// YANG DISIARKAN LEWAT FIRESTORE hanyalah METADATA + keadaan bersama:
// id video, judul, kanal, sampul, durasi, posisi, dan status jeda. Skema field-nya
// IDENTIK dengan versi Spotify, jadi Rules v51 yang sudah di-deploy tetap berlaku
// tanpa perubahan apa pun.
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
// detik. Bedanya dengan versi Spotify: di sini selisih itu benar-benar bisa
// dikoreksi, karena seekTo() tersedia. Koreksi dilakukan hanya bila selisihnya
// melewati DRIFT_MS, bukan tiap detik.

const ROOMS = [
  { id: "lounge", n: "Lounge", d: "Santai sambil pantau market" },
  { id: "focus", n: "Focus", d: "Tenang untuk analisa" },
  { id: "party", n: "Party", d: "Ramai setelah sesi tutup" }
];
const LEASE_MS = 75000;        // sewa kontrol DJ yang diminta (Rules membatasi maksimum 2 menit)
const RENEW_MS = 35000;        // DJ memperbarui sewa secepat ini
const DRIFT_MS = 2500;         // selisih posisi yang masih dibiarkan sebelum menyamakan ulang
const MAX_MS = 3600000;        // sama dengan batas Rules
const PLAYER_API = "https://www.youtube.com/iframe_api";
const RULES_FILE = "firestore-rules-v51-MUSIC-USULAN.txt";

/* Kode galat IFrame Player, diterjemahkan ke kalimat yang bisa ditindaklanjuti.
   Tanpa ini, yang terlihat member hanya kotak hitam tanpa sebab. */
const YT_ERR = {
  2: "ID video tidak sah.",
  5: "Pemutar HTML5 gagal memuat video ini.",
  100: "Video ini sudah dihapus atau disetel privat.",
  101: "Pemilik video melarang pemutaran di luar YouTube. Pilih lagu lain.",
  150: "Pemilik video melarang pemutaran di luar YouTube. Pilih lagu lain."
};

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const X = () => window.MSFX_MRX || null;

let root = null, open_ = false, rid = "lounge";
let offRoom = null, offQueue = null, room = null, queue = [];
let ytp = null, ytReady = false, apiPromise = null, curVid = "";
let joined = false, lastKey = "", renewT = null, tickT = null;
let searching = false, results = [], searchErr = "", lastWriteErr = "", playerErr = "";

/* ---------- IFrame Player API: dimuat sekali, dipakai ulang ---------- */
function ytApi() {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((res, rej) => {
    if (window.YT && window.YT.Player) return res(window.YT);
    // Callback global ini nama tetap dari YouTube. Callback yang mungkin sudah
    // dipasang pihak lain tetap dipanggil, supaya modul ini tidak merusaknya.
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { try { prev && prev(); } catch (e) {} res(window.YT); };
    if (!document.querySelector("script[data-msfx-yt]")) {
      const s = document.createElement("script");
      s.src = PLAYER_API; s.async = true; s.dataset.msfxYt = "1";
      s.onerror = () => rej(new Error("Pemutar YouTube tidak bisa dimuat."));
      document.head.appendChild(s);
    }
    setTimeout(() => rej(new Error("Pemutar YouTube tidak merespons.")), 15000);
  }).catch(e => { apiPromise = null; throw e; });
  return apiPromise;
}

function onState(e) {
  const st = e && e.data;
  if (st === 1) playerErr = "";                       // PLAYING: apa pun galat sebelumnya sudah lewat
  /* ENDED. Hanya DJ yang memajukan antrean — kalau setiap pendengar melakukannya,
     satu lagu selesai akan memicu sejumlah tulisan sekaligus ke Firestore. */
  if (st === 0 && syncMode() && meIsDj()) {
    const q = queue[0];
    if (q) { playTrack(q); dropFromQueue(q.id); }
  }
  paint();
}
function onErr(e) {
  const c = e && e.data;
  playerErr = YT_ERR[c] || ("Pemutar YouTube gagal memuat video (kode " + c + ").");
  paint();
}

/* Pemutar dibuat sekali. Dibuat ulang hanya lewat reset(). */
async function ensurePlayer(videoId) {
  if (ytp && ytReady) return ytp;
  if (ytp) return null;                               // sedang dibuat, jangan buat dua
  const YTNS = await ytApi();
  const host = root && root.querySelector("[data-mr=embed]");
  if (!host) throw new Error("Panel belum siap.");
  host.innerHTML = '<div data-mr=ytslot></div>';
  const slot = host.querySelector("[data-mr=ytslot]");
  return await new Promise(res => {
    let done = false;
    const finish = v => { if (!done) { done = true; res(v); } };
    try {
      ytp = new YTNS.Player(slot, {
        width: "100%", height: "100%",
        videoId: videoId || undefined,
        // playsinline WAJIB untuk iOS: tanpanya video memaksa layar penuh dan
        // menendang member keluar dari panel room setiap kali lagu diganti.
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, autoplay: 0, iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => { ytReady = true; if (videoId) curVid = videoId; finish(ytp); },
          onStateChange: onState,
          onError: onErr
        }
      });
    } catch (e) { ytp = null; finish(null); return; }
    setTimeout(() => { if (!ytReady) finish(null); }, 12000);
  });
}

const alive = () => !!(ytp && ytReady);
function goPlay() { if (alive()) { try { ytp.playVideo(); } catch (e) {} } }
function goPause() { if (alive()) { try { ytp.pauseVideo(); } catch (e) {} } }
function goSeek(ms) { if (alive()) { try { ytp.seekTo(Math.max(0, ms / 1000), true); return true; } catch (e) {} } return false; }
function curMs() { if (!alive()) return -1; try { const t = ytp.getCurrentTime(); return typeof t === "number" ? t * 1000 : -1; } catch (e) { return -1; } }
function stateOf() { if (!alive()) return -1; try { return ytp.getPlayerState(); } catch (e) { return -1; } }

/* Muat video ke pemutar pada posisi tertentu.
   loadVideoById langsung memutar; cueVideoById memuat tanpa memutar. Keduanya
   menerima startSeconds, jadi tidak perlu seek terpisah setelah memuat —
   itu menghilangkan jeda 900 ms yang dibutuhkan versi Spotify. */
async function showTrack(id, atMs, play) {
  if (!id) return false;
  let p;
  try { p = await ensurePlayer(id); } catch (e) { playerErr = e.message || "Pemutar gagal dimuat."; return false; }
  if (!p) return false;
  const sec = Math.max(0, (atMs || 0) / 1000);
  try {
    if (play) p.loadVideoById({ videoId: id, startSeconds: sec });
    else p.cueVideoById({ videoId: id, startSeconds: sec });
    curVid = id;
    return true;
  } catch (e) { return false; }
}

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
      ? (what || "Perubahan") + " ditolak: Rules Music Room belum di-deploy (" + RULES_FILE + ")."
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
    trackImg: String(t.img || "").slice(0, 300), trackMs: Math.max(0, Math.min(MAX_MS, Math.round(t.ms || 0))),
    posMs: 0, paused: false, byUid: x.uid(), byName: String(x.name() || "Member").slice(0, 30),
    djUid: x.uid(), djName: String(x.name() || "Member").slice(0, 30), djUntil: leaseTs(), startedAt: "now"
  }, "Putar lagu");
}
function togglePause() {
  if (!hasTrack()) return;
  const pos = Math.min(room.trackMs || MAX_MS, targetPos());
  write({ paused: !room.paused, posMs: Math.max(0, Math.min(MAX_MS, Math.round(pos))), startedAt: "now", djUntil: leaseTs(), keepDj: true },
    room.paused ? "Lanjutkan" : "Jeda");
}
function renewLease() { if (meIsDj()) write({ djUntil: leaseTs(), keepDj: true, keepStarted: true, keepTrack: true }, "Perbarui sewa"); }

/* ---------- menyamakan pemutar lokal dengan keadaan room ---------- */
async function syncPlayer(force) {
  if (!open_ || !joined || !syncMode() || !hasTrack()) return;
  const key = room.trackId + "|" + msOf(room.startedAt) + "|" + (room.paused ? "p" : "r") + "|" + (room.posMs || 0);
  const newTrack = curVid !== room.trackId;
  if (!force && key === lastKey) return;
  lastKey = key;
  const pos = Math.min(room.trackMs || MAX_MS, targetPos());
  if (newTrack || force) {
    if (!(await showTrack(room.trackId, pos, !room.paused))) {
      if (!playerErr) playerErr = "Pemutar YouTube tidak bisa memuat lagu di perangkat ini.";
    }
    paint();
    return;
  }
  goSeek(pos);
  if (room.paused) goPause(); else goPlay();
}
async function joinListen() {
  joined = true; playerErr = ""; paint();
  if (!hasTrack()) { paint(); return; }
  const pos = Math.min(room.trackMs || MAX_MS, targetPos());
  // Dipanggil dari dalam penanganan ketukan, jadi ini DIHITUNG sebagai gerakan
  // pengguna oleh peramban dan autoplay tidak diblokir.
  if (!(await showTrack(room.trackId, syncMode() ? pos : 0, syncMode() ? !room.paused : true))) {
    joined = false;
    if (!playerErr) playerErr = "Pemutar YouTube gagal dimuat di perangkat ini.";
  } else if (syncMode()) {
    lastKey = room.trackId + "|" + msOf(room.startedAt) + "|" + (room.paused ? "p" : "r") + "|" + (room.posMs || 0);
  }
  paint();
}

/* ---------- pencarian lagu ---------- */
async function doSearch(q) {
  const x = X(); if (!x || !q.trim()) return;
  searching = true; searchErr = ""; results = []; paint();
  try {
    const tok = await x.token(false);
    if (!tok) throw new Error("Sesi login berakhir. Masuk ulang.");
    const r = await fetch("/.netlify/functions/youtube?q=" + encodeURIComponent(q.trim()) + "&limit=8",
      { headers: { Authorization: "Bearer " + tok }, cache: "no-store" });
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok || !j || j.ok !== true) {
      searchErr = (j && j.code === "not_configured")
        ? "Pencarian lagu belum aktif: YOUTUBE_API_KEY belum diset di Netlify."
        : (j && j.error) || ("Pencarian gagal (HTTP " + r.status + ").");
    } else {
      results = Array.isArray(j.tracks) ? j.tracks : [];
      if (!results.length) searchErr = "Tidak ada lagu yang cocok. Coba kata kunci lain.";
    }
  } catch (e) { searchErr = (e && e.message) || "Pencarian gagal."; }
  searching = false; paint();
}
async function addToQueue(t) {
  const x = X(); if (!x) return;
  try { await x.addTrack(rid, { trackId: t.id, name: t.name, artist: t.artist, img: t.img, ms: t.ms }); lastWriteErr = ""; }
  catch (e) {
    lastWriteErr = (e && e.code === "permission-denied")
      ? "Tambah ke antrean ditolak: Rules Music Room belum di-deploy (" + RULES_FILE + ")."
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

  /* Kotak pemutar: selama pemutar belum dibuat, isinya penjelasan LANGKAH BERIKUTNYA yang tepat,
     bukan kalimat umum. Begitu pemutar ada, jangan disentuh — di dalamnya ada iframe YouTube. */
  if (!ytp) {
    const host = root.querySelector("[data-mr=embed]");
    if (host) {
      const step = !hasTrack()
        ? (sync && !isDjLive() ? "Belum ada lagu. Ketuk <b>Ambil kontrol</b> di atas, lalu cari lagu di bawah dan ketuk <b>▶</b> pada hasilnya."
                               : "Belum ada lagu. Cari lagu di bawah, lalu ketuk <b>▶</b> pada hasilnya.")
        : "Ketuk <b>Ikut dengar</b> untuk menyalakan pemutar di perangkat ini.";
      host.innerHTML = `<p class="mr-empty">${step}</p>`;
    }
  }

  root.querySelector("[data-mr=notice]").innerHTML =
    `<b>Cara dengarnya</b><span>Lagu diputar lewat pemutar YouTube resmi di perangkatmu sendiri, <b>penuh</b> — bukan pratinjau. Tidak perlu langganan apa pun. Kotak pemutarnya memang dibiarkan terlihat: ketentuan YouTube melarang menyembunyikannya untuk memutar audio saja.</span>` +
    (joined ? `<span>Kalau pemutar di bawah diam, ketuk tombol putar di dalam kotak YouTube itu sekali. Peramban melarang suara dimulai tanpa sentuhan langsung pada pemutarnya.</span>` : "") +
    `<span>Iklan yang kadang muncul berasal dari YouTube, bukan dari aplikasi ini.</span>` +
    (playerErr ? `<span class="mr-err">${esc(playerErr)}</span>` : "") +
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
        <div class="mr-qt"><b>${esc(t.name)}</b><small>${esc(t.artist)}</small><em>${t.ms ? mmss(t.ms) : ""}</em></div>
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
    <div class="mr-embed" data-mr=embed><p class="mr-empty">Ketuk “Ikut dengar” untuk menyalakan pemutar di perangkat ini.</p></div>
    <div class="mr-ctl" data-mr=ctl></div>
    <div class="mr-notice" data-mr=notice></div>
    <div class="mr-sec">Antrean <span class="mr-badge" data-mr=qn>0</span></div>
    <div class="mr-list" data-mr=queue></div>
    <div class="mr-sec">Cari lagu</div>
    <form class="mr-search" data-mr=form><input type="search" data-mr=q placeholder="Judul lagu atau artis" maxlength="80" autocomplete="off" aria-label="Cari lagu di YouTube"><button class="mr-b" type="submit">Cari</button></form>
    <div class="mr-list" data-mr=res></div>
  </div>`;
}
function wire() {
  root.addEventListener("click", e => {
    const seg = e.target.closest("[data-room]");
    if (seg) { if (seg.dataset.room !== rid) { rid = seg.dataset.room; joined = false; lastKey = ""; playerErr = ""; watch(); } return; }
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
  joined = true; playerErr = ""; paint();
  if (!(await showTrack(trackId, 0, true)) && !playerErr) playerErr = "Pemutar YouTube tidak bisa memuat lagu di perangkat ini.";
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
    /* Koreksi selisih: hanya GESER posisi, tidak memuat ulang video. Versi Spotify harus
       memuat ulang karena seek tidak dijamin ada; di sini seekTo() tersedia, jadi koreksinya
       tidak terdengar sebagai lagu yang mulai dari awal. */
    if (joined && syncMode() && hasTrack() && !room.paused && stateOf() === 1) {
      const cur = curMs();
      if (cur >= 0 && Math.abs(cur - targetPos()) > DRIFT_MS) goSeek(targetPos());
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
  goPause();
  joined = false; lastKey = "";
  return true;
}
export function opened() { return open_; }
export function reset() {
  close();
  try { ytp && ytp.destroy && ytp.destroy(); } catch (e) {}
  ytp = null; ytReady = false; curVid = "";
  room = null; queue = []; results = []; searchErr = ""; lastWriteErr = ""; playerErr = "";
  if (root) { root.remove(); root = null; }
}
