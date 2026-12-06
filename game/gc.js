// MSFX GAME CENTER — dasbor + peluncur mini-game.
// Tahap 2: UI. Tahap 3: peluncur mini-game (mode Latihan lokal). Tahap 4: mode Resmi (backend netlify/functions/game.js memverifikasi skor & memberi XP).
// Tahap 5: SEMUA panel dasbor kini membaca data RESMI dari backend — profil/XP/level/rekor, misi harian, achievement (dengan klaim hadiah XP), leaderboard dan riwayat.
//   * TIDAK ada data contoh/dummy lagi. Selagi memuat tampil status "Memuat…"; bila server tak terjangkau/ditolak tampil "Gagal memuat"/"belum tersedia" + tombol coba lagi — tanpa angka karangan.
//   * Klien tidak pernah mengirim skor/XP/UID sebagai kebenaran; semua angka berasal dari respons server. Klaim hadiah hanya mengirim {kind, id}; server yang menilai syarat & memberi XP (idempoten).
//   * Dasbor memuat ulang dirinya setelah SALAH SATU game selesai diverifikasi (api.js onVerified) atau setelah klaim. XP Game Center TERPISAH dari MSFX Points / Store / hadiah komunitas.
// Dimuat lazy oleh game/gc-loader.js. Tidak memakai Firebase langsung (token lewat jembatan MSFX_GCX dari index.html).
import { createApi } from "./games/api.js";
import { fmtNum } from "./games/util.js";
const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const X = () => window.MSFX_GCX || {};
// klien API resmi: `token` hanya ada bila app menyediakan jembatan (index.html); tanpa itu game berjalan murni mode Latihan seperti Tahap 3
const GAPI = createApi({ get token() { const x = X(); return typeof x.token === "function" ? (f => x.token(f)) : undefined; } });

/* ---------- sprite: semua ilustrasi digambar sebagai SVG (tanpa aset eksternal) ---------- */
const candles = [[22, 60, 118, 70, 104, 0], [44, 48, 110, 56, 92, 1], [66, 70, 128, 80, 116, 0], [88, 34, 100, 42, 86, 1], [110, 56, 120, 64, 108, 0], [132, 30, 96, 38, 82, 1], [154, 50, 118, 60, 104, 0], [176, 26, 88, 34, 76, 1], [198, 40, 110, 50, 96, 0]]
  .map(([x, t, b, bt, bb, g]) => { const c = g ? "#20d46b" : "#ff4058", s = g ? "#8dffb8" : "#ff9aa8"; return `<line x1="${x}" y1="${t}" x2="${x}" y2="${b}" stroke="${s}" stroke-width="2"/><rect x="${x - 7}" y="${bt}" width="14" height="${bb - bt}" rx="3" fill="${c}" stroke="${s}" stroke-width="1"/>`; }).join("");
const coin = (x, y, s) => `<use href="#gcs-coin" x="${x}" y="${y}" width="${s}" height="${s}"/>`;
const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
<linearGradient id="gcg-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff07a"/><stop offset=".5" stop-color="#ffc21f"/><stop offset="1" stop-color="#e07a00"/></linearGradient>
<linearGradient id="gcg-pad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9a5bff"/><stop offset="1" stop-color="#4a22c8"/></linearGradient>
<linearGradient id="gcg-m" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#25d4ff"/><stop offset=".55" stop-color="#6a4cff"/><stop offset="1" stop-color="#c13cf0"/></linearGradient>
<linearGradient id="gcg-hex" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd86a"/><stop offset="1" stop-color="#d9780a"/></linearGradient>
<linearGradient id="gcg-hin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a3bd8"/><stop offset="1" stop-color="#2a1a86"/></linearGradient>
</defs>
<symbol id="gcs-coin" viewBox="0 0 40 40"><circle cx="20" cy="20" r="19" fill="#b4600a"/><circle cx="20" cy="20" r="17" fill="url(#gcg-gold)"/><circle cx="20" cy="20" r="12.5" fill="none" stroke="#c76f06" stroke-width="2"/><text x="20" y="26.5" text-anchor="middle" font-size="18" font-weight="900" fill="#b4600a" font-family="Arial,sans-serif">$</text></symbol>
<symbol id="gcs-crown" viewBox="0 0 40 32"><path d="M3 10 L12 18 L20 3 L28 18 L37 10 L34 28 H6 Z" fill="url(#gcg-gold)" stroke="#b86a00" stroke-width="1.5" stroke-linejoin="round"/><circle cx="3" cy="9" r="3" fill="#ffe27a"/><circle cx="20" cy="3.5" r="3" fill="#ffe27a"/><circle cx="37" cy="9" r="3" fill="#ffe27a"/><rect x="8" y="22" width="24" height="3" fill="#e08a00" opacity=".6"/></symbol>
<symbol id="gcs-pad" viewBox="0 0 200 130"><path d="M32 36 Q32 16 62 16 H138 Q168 16 168 36 L190 100 Q198 128 168 120 Q148 114 140 96 H60 Q52 114 32 120 Q2 128 10 100 Z" fill="url(#gcg-pad)" stroke="#2a1380" stroke-width="4" stroke-linejoin="round"/><path d="M48 26 Q100 14 152 26" fill="none" stroke="#c7a8ff" stroke-width="3" stroke-linecap="round" opacity=".7"/><rect x="42" y="52" width="38" height="12" rx="4" fill="#1b1458"/><rect x="55" y="39" width="12" height="38" rx="4" fill="#1b1458"/><circle cx="138" cy="42" r="9" fill="#ffd34d"/><circle cx="120" cy="58" r="9" fill="#2f8bff"/><circle cx="156" cy="58" r="9" fill="#ff4a5e"/><circle cx="138" cy="74" r="9" fill="#2fe08a"/><circle cx="84" cy="84" r="9" fill="#1b1458"/><circle cx="116" cy="84" r="9" fill="#1b1458"/><circle cx="100" cy="46" r="5" fill="#25d4ff"/></symbol>
<symbol id="gcs-a-gold" viewBox="0 0 240 150"><defs><linearGradient id="gcb1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffa21f"/><stop offset=".55" stop-color="#e2561f"/><stop offset="1" stop-color="#8a2bd0"/></linearGradient><radialGradient id="gcr1" cx=".4" cy=".4" r=".6"><stop offset="0" stop-color="#ffe07a" stop-opacity=".85"/><stop offset="1" stop-color="#ffe07a" stop-opacity="0"/></radialGradient></defs>
<rect width="240" height="150" fill="url(#gcb1)"/><rect width="240" height="150" fill="url(#gcr1)"/>
<path d="M0 128 Q60 110 120 124 T240 118 V150 H0Z" fill="#3a1470" opacity=".55"/>
<g transform="translate(-26 -20) scale(1.2)"><path d="M92 112 L84 134 M112 110 L128 130" stroke="#2b63d8" stroke-width="11" stroke-linecap="round"/><ellipse cx="82" cy="137" rx="10" ry="5.5" fill="#6a3a14"/><ellipse cx="132" cy="133" rx="10" ry="5.5" fill="#6a3a14"/>
<path d="M92 92 L74 104" stroke="#2b63d8" stroke-width="9" stroke-linecap="round"/>
<rect x="86" y="78" width="38" height="38" rx="13" fill="#2f6cf0"/><rect x="95" y="78" width="6" height="26" fill="#ffc21f"/><rect x="109" y="78" width="6" height="26" fill="#ffc21f"/>
<path d="M120 88 L146 72" stroke="#2f6cf0" stroke-width="10" stroke-linecap="round"/><circle cx="148" cy="70" r="7" fill="#ffcf9e"/>${coin(136, 44, 28)}
<circle cx="106" cy="60" r="19" fill="#ffcf9e"/><circle cx="113" cy="61" r="2.6" fill="#3a2a1a"/><circle cx="100" cy="61" r="2.6" fill="#3a2a1a"/><path d="M101 69 Q107 75 113 69" stroke="#a8522a" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="96" cy="67" r="3" fill="#ff9a8a" opacity=".6"/>
<path d="M85 55 Q106 24 128 55 Z" fill="#ffc21f"/><rect x="83" y="53" width="48" height="7" rx="3.5" fill="#e69400"/><circle cx="107" cy="40" r="6.5" fill="#fff6b0" stroke="#e69400" stroke-width="2"/>
<rect x="156" y="94" width="68" height="42" rx="6" fill="#8b4513" stroke="#4a2208" stroke-width="2"/><path d="M156 94 Q190 58 224 94 Z" fill="#a65a1d" stroke="#4a2208" stroke-width="2"/><rect x="186" y="80" width="8" height="56" fill="#ffc21f"/><rect x="182" y="102" width="16" height="14" rx="3" fill="#ffd34d" stroke="#b86a00" stroke-width="1.5"/>
<ellipse cx="190" cy="88" rx="34" ry="11" fill="#ffc21f"/>${coin(168, 66, 24)}${coin(190, 58, 26)}${coin(208, 68, 22)}</g>
${coin(10, 20, 36)}${coin(6, 96, 28)}${coin(206, 16, 26)}${coin(58, 8, 18)}</symbol>
<symbol id="gcs-a-quiz" viewBox="0 0 240 150"><defs><linearGradient id="gcb2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a2fa8"/><stop offset="1" stop-color="#1fa6f0"/></linearGradient></defs>
<rect width="240" height="150" fill="url(#gcb2)"/><g stroke="#8fd0ff" stroke-opacity=".22" stroke-width="1"><path d="M0 40H240M0 80H240M0 120H240M40 0V150M100 0V150M160 0V150M220 0V150"/></g>
<polyline points="10,110 40,88 70,100 100,64 130,78 160,44 190,58 232,20" fill="none" stroke="#bfe6ff" stroke-width="2.5" stroke-linejoin="round" opacity=".75"/>${candles}
<circle cx="208" cy="36" r="19" fill="#d83cf0" stroke="#f6a8ff" stroke-width="2"/><text x="208" y="45" text-anchor="middle" font-size="26" font-weight="900" fill="#fff" font-family="Arial,sans-serif">?</text>
<circle cx="124" cy="24" r="11" fill="#2fd0ff" stroke="#b4efff" stroke-width="2"/><text x="124" y="29.5" text-anchor="middle" font-size="15" font-weight="900" fill="#fff" font-family="Arial,sans-serif">?</text>
<path d="M0 134 Q60 120 120 132 T240 126 V150 H0Z" fill="#06226e" opacity=".5"/></symbol>
<symbol id="gcs-a-rush" viewBox="0 0 240 150"><defs><linearGradient id="gcb3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffa51a"/><stop offset=".6" stop-color="#e8452e"/><stop offset="1" stop-color="#a02aa8"/></linearGradient></defs>
<rect width="240" height="150" fill="url(#gcb3)"/>
<circle cx="120" cy="64" r="58" fill="#ffd9a0" opacity=".28"/><circle cx="120" cy="64" r="50" fill="#dfe6ff"/><circle cx="120" cy="64" r="40" fill="#7b3cff"/><circle cx="120" cy="64" r="30" fill="#f3f5ff"/><circle cx="120" cy="64" r="20" fill="#e63cc8"/><circle cx="120" cy="64" r="10" fill="#25d4ff" stroke="#fff" stroke-width="2"/>
<path d="M112 100 V68 Q112 60 120 60 Q128 60 128 68 V92 L148 96 Q164 100 162 118 L158 146 H110 Q104 132 100 116 Q98 108 108 110 Z" fill="#ffd2ac" stroke="#d79b6d" stroke-width="2.5" stroke-linejoin="round"/><path d="M128 92 V84 M140 94 V88" stroke="#d79b6d" stroke-width="2" stroke-linecap="round"/>
${coin(6, 18, 34)}${coin(204, 14, 30)}${coin(10, 104, 30)}${coin(196, 108, 34)}${coin(170, 40, 18)}</symbol>
<symbol id="gcs-a-mkt" viewBox="0 0 240 150"><defs><linearGradient id="gcb4" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0fb36a"/><stop offset="1" stop-color="#04382a"/></linearGradient></defs>
<rect width="240" height="150" fill="url(#gcb4)"/><g opacity=".35">${candles.replace(/#20d46b/g, "#6dffb8").replace(/#ff4058/g, "#ff7a88")}</g>
<ellipse cx="70" cy="102" rx="38" ry="24" fill="#1fd17a" stroke="#0a7a46" stroke-width="3"/><path d="M42 118 V140 M60 124 V142 M86 124 V142 M100 116 V138" stroke="#1fd17a" stroke-width="9" stroke-linecap="round"/><path d="M34 96 Q22 88 26 76" stroke="#1fd17a" stroke-width="5" fill="none" stroke-linecap="round"/>
<ellipse cx="104" cy="78" rx="19" ry="16" fill="#25e68a" stroke="#0a7a46" stroke-width="3"/><path d="M90 66 Q82 48 96 40 M118 66 Q130 50 118 38" stroke="#f1f5e8" stroke-width="6" fill="none" stroke-linecap="round"/><ellipse cx="114" cy="86" rx="7" ry="5" fill="#0a7a46"/><circle cx="104" cy="72" r="2.8" fill="#fff"/><circle cx="104" cy="72" r="1.3" fill="#111"/>
<ellipse cx="176" cy="106" rx="34" ry="22" fill="#e0314a" stroke="#7a1022" stroke-width="3"/><path d="M152 122 V142 M168 126 V144 M188 126 V144 M202 118 V140" stroke="#e0314a" stroke-width="9" stroke-linecap="round"/>
<circle cx="150" cy="84" r="17" fill="#ee3b55" stroke="#7a1022" stroke-width="3"/><circle cx="138" cy="70" r="6.5" fill="#ee3b55" stroke="#7a1022" stroke-width="2.5"/><circle cx="162" cy="70" r="6.5" fill="#ee3b55" stroke="#7a1022" stroke-width="2.5"/><ellipse cx="144" cy="91" rx="8" ry="6" fill="#ffb3bd"/><circle cx="145" cy="79" r="2.6" fill="#fff"/><circle cx="145" cy="79" r="1.2" fill="#111"/>
<polyline points="22,56 58,34 82,46 120,14" fill="none" stroke="#ffd34d" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M112 12 H128 V28" fill="none" stroke="#ffd34d" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
${coin(194, 14, 26)}${coin(206, 44, 20)}</symbol>
<symbol id="gcs-a-pat" viewBox="0 0 240 150"><defs><linearGradient id="gcpa1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d3473"/><stop offset=".5" stop-color="#2a1a6b"/><stop offset="1" stop-color="#0c1230"/></linearGradient><linearGradient id="gcpa2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffdf86"/><stop offset="1" stop-color="#d4860c"/></linearGradient><radialGradient id="gcpa3" cx=".3" cy=".22" r=".8"><stop offset="0" stop-color="#8fb4ff" stop-opacity=".45"/><stop offset="1" stop-color="#8fb4ff" stop-opacity="0"/></radialGradient></defs>
<rect width="240" height="150" fill="url(#gcpa1)"/><rect width="240" height="150" fill="url(#gcpa3)"/>
<path d="M0 36H240M0 76H240M0 116H240M60 0V150M120 0V150M180 0V150" stroke="#9fc0ff" stroke-width=".7" opacity=".12"/>
<path d="M41 112 Q82 104 123 112" stroke="url(#gcpa2)" stroke-width="2.4" fill="none" stroke-dasharray="5 4" opacity=".9"/>
<g><rect x="18" y="24" width="46" height="62" rx="7" fill="#101a3d" stroke="url(#gcpa2)" stroke-width="2.2"/><line x1="41" y1="34" x2="41" y2="76" stroke="#2ae08a" stroke-width="2.4" stroke-linecap="round"/><rect x="35" y="38" width="12" height="15" rx="2" fill="#2ae08a"/></g>
<g><rect x="72" y="24" width="46" height="62" rx="7" fill="#17224b" stroke="#4a63a8" stroke-width="2"/><path d="M95 40 L105 55 L95 70 L85 55 Z" fill="none" stroke="url(#gcpa2)" stroke-width="2.2" stroke-linejoin="round"/><circle cx="95" cy="55" r="2.6" fill="url(#gcpa2)"/></g>
<g><rect x="126" y="24" width="46" height="62" rx="7" fill="#101a3d" stroke="url(#gcpa2)" stroke-width="2.6"/><line x1="149" y1="34" x2="149" y2="76" stroke="#2ae08a" stroke-width="2.4" stroke-linecap="round"/><rect x="143" y="38" width="12" height="15" rx="2" fill="#2ae08a"/><circle cx="168" cy="30" r="8.5" fill="url(#gcpa2)"/><path d="m164 30 3 3.4 5.4-6" stroke="#15203f" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
<g><rect x="180" y="24" width="46" height="62" rx="7" fill="#17224b" stroke="#4a63a8" stroke-width="2"/><path d="M203 40 L213 55 L203 70 L193 55 Z" fill="none" stroke="url(#gcpa2)" stroke-width="2.2" stroke-linejoin="round"/><circle cx="203" cy="55" r="2.6" fill="url(#gcpa2)"/></g>
<rect x="18" y="124" width="76" height="7" rx="3.5" fill="url(#gcpa2)" opacity=".85"/><rect x="100" y="124" width="46" height="7" rx="3.5" fill="#9fc0ff" opacity=".35"/></symbol>
<symbol id="gcs-a-rsk" viewBox="0 0 240 150"><defs><linearGradient id="gcrk1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b1430"/><stop offset=".5" stop-color="#3a1020"/><stop offset="1" stop-color="#0d1226"/></linearGradient><linearGradient id="gcrk2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffdf86"/><stop offset="1" stop-color="#d4860c"/></linearGradient><linearGradient id="gcrk3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0314a" stop-opacity=".45"/><stop offset="1" stop-color="#e0314a" stop-opacity="0"/></linearGradient></defs>
<rect width="240" height="150" fill="url(#gcrk1)"/>
<path d="M0 38H240M0 74H240M0 110H240M48 0V150M96 0V150M144 0V150M192 0V150" stroke="#ffb4c4" stroke-width=".7" opacity=".1"/>
<path d="M8 86 L34 70 L52 78 L74 54 L96 62 L116 104 L134 120 V150 H8 Z" fill="url(#gcrk3)"/>
<polyline points="8,86 34,70 52,78 74,54 96,62 116,104 134,120" fill="none" stroke="#ff5a74" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
<polyline points="134,120 158,104 182,96 206,80 230,66" fill="none" stroke="#2ae08a" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="7 5"/>
<line x1="8" y1="126" x2="232" y2="126" stroke="#ff5a74" stroke-width="2" stroke-dasharray="6 5" opacity=".85"/>
<g><path d="M134 72 L160 82 V104 Q160 124 134 134 Q108 124 108 104 V82 Z" fill="#15203f" stroke="url(#gcrk2)" stroke-width="3" stroke-linejoin="round"/><path d="m124 102 7 8 14-17" stroke="url(#gcrk2)" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
<rect x="8" y="14" width="96" height="8" rx="4" fill="url(#gcrk2)" opacity=".9"/><rect x="8" y="14" width="34" height="8" rx="4" fill="#ff5a74" opacity=".8"/>
<circle cx="230" cy="66" r="4.5" fill="#2ae08a"/></symbol>
<symbol id="gcs-m1" viewBox="0 0 64 72"><path d="M32 2 L60 18 V54 L32 70 L4 54 V18 Z" fill="url(#gcg-hex)" stroke="#7a3d00" stroke-width="2" stroke-linejoin="round"/><path d="M32 9 L54 22 V50 L32 63 L10 50 V22 Z" fill="url(#gcg-hin)"/><circle cx="32" cy="36" r="15" fill="#2b6bff" stroke="#9ec2ff" stroke-width="2"/><path d="M32 25 L35.4 32.2 L43 33.2 L37.4 38.4 L38.9 46 L32 42.2 L25.1 46 L26.6 38.4 L21 33.2 L28.6 32.2 Z" fill="#ffd34d" stroke="#b86a00" stroke-width="1"/></symbol>
<symbol id="gcs-m2" viewBox="0 0 64 72"><path d="M32 2 L60 18 V54 L32 70 L4 54 V18 Z" fill="url(#gcg-hex)" stroke="#7a3d00" stroke-width="2" stroke-linejoin="round"/><path d="M32 9 L54 22 V50 L32 63 L10 50 V22 Z" fill="url(#gcg-hin)"/><path d="M32 28 Q24 24 16 27 V46 Q24 43 32 47 Q40 43 48 46 V27 Q40 24 32 28 Z" fill="#fff4d6" stroke="#ffb02a" stroke-width="2" stroke-linejoin="round"/><path d="M32 28 V47" stroke="#ffb02a" stroke-width="2"/><path d="M20 32 H29 M20 37 H29 M35 32 H44 M35 37 H44" stroke="#3a56e0" stroke-width="2" stroke-linecap="round"/></symbol>
<symbol id="gcs-m3" viewBox="0 0 64 72"><path d="M32 2 L60 18 V54 L32 70 L4 54 V18 Z" fill="url(#gcg-hex)" stroke="#7a3d00" stroke-width="2" stroke-linejoin="round"/><path d="M32 9 L54 22 V50 L32 63 L10 50 V22 Z" fill="url(#gcg-hin)"/><path d="M36 20 L20 40 H31 L27 54 L45 32 H33 Z" fill="#ffd34d" stroke="#b86a00" stroke-width="1.6" stroke-linejoin="round"/></symbol>
</svg>`;

/* ---------- ikon garis (sidebar / topbar / ringkas) ---------- */
const IC = {
  home: '<path d="M3 11 12 3l9 8"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  chat: '<path d="M21 12a8.5 8.5 0 0 1-12.2 7.6L3.5 21l1.5-4.8A8.5 8.5 0 1 1 21 12Z"/><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="2.4"/>',
  dm: '<path d="M14 4H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1v3l3.5-3H14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"/><path d="M19 9h0a2 2 0 0 1 2 2v7l-2.5-2H12"/>',
  room: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c0-3.4 2.8-5.6 6.2-5.6s6.2 2.2 6.2 5.6"/><path d="M16 4.8a3.4 3.4 0 0 1 0 6.4M18 14.6c2 .7 3.2 2.5 3.2 5.4"/>',
  pad: '<path d="M7.5 7h9A4.5 4.5 0 0 1 21 11.5l.9 5A2.6 2.6 0 0 1 17 18l-1.5-2h-7L7 18a2.6 2.6 0 0 1-4.9-1.5l.9-5A4.5 4.5 0 0 1 7.5 7Z"/><path d="M8 10v4M6 12h4"/><circle cx="15.5" cy="11" r=".6"/><circle cx="17.8" cy="13" r=".6"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.6 2H4.4L6 16Z"/><path d="M10 21h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.2 3.4-7 8-7s8 2.8 8 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 14a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1A2 2 0 1 1 4.1 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1A2 2 0 1 1 7.1 4.1l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1A2 2 0 1 1 19.9 7l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  snd: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  arrow: '<path d="m9 5 7 7-7 7"/>',
  inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6H3v-6Z"/>'
};
const ic = (k, cls) => `<svg viewBox="0 0 24 24"${cls ? ` class="${cls}"` : ""} aria-hidden="true">${IC[k]}</svg>`;
const use = (id, vb, cls, par) => `<svg viewBox="${vb}"${par ? ` preserveAspectRatio="${par}"` : ""}${cls ? ` class="${cls}"` : ""} aria-hidden="true"><use href="#${id}"/></svg>`;
const LOGO = `<svg width="48" height="44" viewBox="0 0 44 40" aria-hidden="true"><path d="M2 36 L9 5 L22 24 L35 5 L42 36 H32 L29 20 L22 31 L15 20 L12 36 Z" fill="url(#gcg-m)" stroke="#8be6ff" stroke-opacity=".5" stroke-width="1" stroke-linejoin="round"/></svg>`;
const BOLT = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M19 2 6 18h8l-3 12 15-18h-9Z" fill="url(#gcg-gold)" stroke="#b86a00" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
const PADI = `<svg viewBox="0 0 32 32" aria-hidden="true"><use href="#gcs-pad" width="32" height="21" y="5"/></svg>`;
const CUP = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 4h14v8a7 7 0 0 1-14 0Z" fill="url(#gcg-gold)" stroke="#b86a00" stroke-width="1.4"/><path d="M9 7H4v2a5 5 0 0 0 5 5M23 7h5v2a5 5 0 0 1-5 5" fill="none" stroke="#e8a010" stroke-width="2"/><rect x="14" y="19" width="4" height="5" fill="#e8a010"/><rect x="10" y="24" width="12" height="4" rx="1.5" fill="url(#gcg-gold)" stroke="#b86a00" stroke-width="1.2"/></svg>`;
const FLAME = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M17 2c1 5 8 8 8 16a9 9 0 0 1-18 0c0-4 2-6 4-8 0 3 1 4 3 4 0-4-1-8 3-12Z" fill="#ff8a1f"/><path d="M16 14c1 3 5 4 5 9a5 5 0 0 1-10 0c0-3 3-4 3-6 1 1 2 1 2-3Z" fill="#ffd34d"/></svg>`;
const TARGET = `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="15" cy="17" r="11" fill="none" stroke="#ff4fa0" stroke-width="2.4"/><circle cx="15" cy="17" r="6.5" fill="none" stroke="#ff4fa0" stroke-width="2.4"/><circle cx="15" cy="17" r="2.2" fill="#ff4fa0"/><path d="M15 17 27 5M22 4h6v6" stroke="#ff4fa0" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>`;
const CLOCKH = `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="none" stroke="#d8defd" stroke-width="2.2"/><path d="M16 9v7l5 3" fill="none" stroke="#d8defd" stroke-width="2.2" stroke-linecap="round"/><circle cx="16" cy="16" r="3" fill="#d8defd" opacity=".5"/></svg>`;
const AVS = [["#6a3cff", "#25d4ff", "#ffd2ac", "#1a1a2e", 1], ["#e63cc8", "#ffb347", "#f5c29a", "#2a1608", 0], ["#1fa6f0", "#6a3cff", "#e8b48a", "#10101c", 0], ["#ff7a3c", "#e63cc8", "#ffd2ac", "#3a1a10", 0], ["#25d4ff", "#1fd17a", "#f2c8a0", "#20202e", 1]];
const AV = i => { const [a, b, sk, hr, gl] = AVS[i % AVS.length]; return `<svg viewBox="0 0 64 64" style="background:linear-gradient(135deg,${a},${b})" aria-hidden="true"><path d="M8 64c0-12 10-18 24-18s24 6 24 18Z" fill="#2a3a9a"/><rect x="27" y="38" width="10" height="9" rx="3" fill="${sk}"/><ellipse cx="32" cy="29" rx="12" ry="14" fill="${sk}"/><path d="M19 28c-1-12 6-18 14-18s14 6 12 18c-2-6-6-9-12-9s-11 3-14 9Z" fill="${hr}"/>${gl ? '<rect x="21" y="26" width="9.5" height="6.5" rx="2.4" fill="#10101c"/><rect x="33.5" y="26" width="9.5" height="6.5" rx="2.4" fill="#10101c"/><path d="M30.5 29h3" stroke="#10101c" stroke-width="1.6"/><path d="M23 28h4M36 28h4" stroke="#25d4ff" stroke-width="1.3" stroke-linecap="round"/>' : '<circle cx="26.5" cy="29" r="1.7" fill="#1a1a2e"/><circle cx="37.5" cy="29" r="1.7" fill="#1a1a2e"/>'}<path d="M27 36q5 3.4 10 0" stroke="#a8522a" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`; };

/* ---------- data ---------- */
const GAMES = [
  { k: "pat", n: "Pattern Match", d: "Cocokkan pola candlestick.", badge: "Baru" },
  { k: "rsk", n: "Risk Guard", d: "Lindungi modal lewat 8 ronde.", badge: "Baru" },
  { k: "gold", n: "Gold Hunter", d: "Collect coins, dodge obstacles." },
  { k: "quiz", n: "Trading Quiz", d: "Test your market knowledge." },
  { k: "rush", n: "Reaction Rush", d: "Test your speed and accuracy." },
  { k: "mkt", n: "Market Challenge", d: "Practice with virtual prices." }];
const G = Object.fromEntries(GAMES.map(g => [g.k, g]));
const ROLE = { FOUNDER: "Founder", ADMIN: "Admin", MODERATOR: "Moderator", ANALYST: "Analyst", VIP: "VIP", MEMBER: "Member" };

/* ---------- render ---------- */
const empty = (t, s) => `<div class="gc-empty">${ic("inbox")}<b>${t}</b><span>${s}</span></div>`;
const bar = (p, t) => `<div class="gc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${t}" aria-valuenow="${p}"><i style="width:${Math.min(100, p / t * 100)}%"></i></div>`;
const thumb = g => `<div class="gc-th">${use("gcs-a-" + g, "0 0 240 150", "", "xMidYMid slice")}</div>`;
const NAV = [["home", "Beranda", "home"], ["gen", "Chat Umum", "chat"], ["dm", "Private Chat", "dm"], ["room", "Room Komunitas", "room"], ["gc", "Game Center", "pad"], ["bell", "Notifikasi", "bell"], ["me", "Profil", "user"], ["set", "Pengaturan", "gear"]];

let root = null, isOpen = false, lbBoard = "xp", lbTab = "day", snd = true, lastFocus = null, toastT = 0;
try { snd = localStorage.getItem("gc_snd") !== "0"; } catch {}

function who() {
  const n = (($("#mename") || {}).textContent || "").trim() || "Member", im = $("#meav img"), role = (X().role && X().role()) || "MEMBER";
  return { name: n, photo: im ? im.getAttribute("src") : "", role, label: ROLE[role] || "Member" };
}

/* ---------- data RESMI dari backend (Tahap 5) ----------
   Setiap panel punya status sendiri: idle/load (memuat) · ok (data dari server) · err (gagal/tidak tersedia). TIDAK ada nilai bawaan yang terlihat seperti data. */
const MON = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const fmtWib = ts => { const d = new Date(ts + 7 * 3600e3), p = n => String(n).padStart(2, "0"); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()} • ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} WIB`; };
const fresh = () => ({ prog: { s: "idle" }, hist: { s: "idle" }, boards: {} });
let dash = fresh(), dGen = 0, refT = 0, histAll = false, lbAll = false;
const claiming = new Set();
const errOf = r => ({ kind: r.kind || "server", message: r.message || "Data tidak dapat dimuat.", detail: typeof r.detail === "string" ? r.detail.slice(0, 80) : "" });
const busy = st => st.s === "idle" || st.s === "load";
const AICON = ["gcs-m1", "gcs-m2", "gcs-m3"];
const BOARDS = [["xp", "XP"], ["gold", "Gold"], ["quiz", "Kuis"], ["rush", "Rush"]], PERIODS = [["day", "Harian"], ["week", "Mingguan"], ["all", "Keseluruhan"]];

/* kotak status pengganti isi panel saat memuat / gagal / tidak tersedia */
function stateBox(st, what) {
  if (busy(st)) return `<div class="gc-empty is-load" role="status" aria-busy="true"><i class="gc-spin" aria-hidden="true"></i><span>Memuat ${esc(what.toLowerCase())}…</span></div>`;
  const e = st.err || { kind: "server", message: "Data tidak dapat dimuat." }, off = e.kind === "off";
  return `<div class="gc-empty is-err" role="alert">${ic("inbox")}<b>${esc(what)} ${off ? "belum tersedia" : "gagal dimuat"}</b><span>${esc(e.message)}</span>${e.detail ? `<small class="gc-ecode">Kode: ${esc(e.detail)}</small>` : ""}${e.kind === "denied" ? "" : '<button class="gc-btn gc-retry" type="button" data-act="reload">Coba lagi</button>'}</div>`;
}

function profileHTML(u) {
  const av = u.photo ? `<img src="${esc(u.photo)}" alt="">` : AV(0), st = dash.prog, p = st.s === "ok" ? st.data : null;
  const box = (ico, v, l) => `<div class="gc-st"><div>${ico}<span>${v}</span></div><small>${l}</small></div>`;
  const done = p ? p.achievements.filter(a => a.done).length : 0;
  const xt = p ? `${fmtNum(p.levelXp)} / ${fmtNum(p.levelSize)} XP` : st.s === "err" ? "Tidak dapat dimuat" : "Memuat…";
  return `<section class="gc-prof" aria-label="Profil pemain"${p ? "" : ' aria-busy="' + busy(st) + '"'}>
    <div class="gc-avr"><div class="gc-av">${av}</div>${use("gcs-crown", "0 0 40 32", "gc-crown")}</div>
    <div class="gc-pi"><div class="gc-pn"><b>${esc(u.name)}</b><span class="gc-mem"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7Z" fill="#7ad0ff"/></svg>${esc(u.label)}</span></div>
      <div class="gc-lv">Lv. ${p ? p.level : "—"}</div>
      <div class="gc-xr">${bar(p ? p.levelXp : 0, p ? p.levelSize : 500)}<span class="gc-xt">${xt}</span>${st.s === "err" && st.err.kind !== "denied" ? '<button class="gc-lk" type="button" data-act="reload">Coba lagi</button>' : ""}</div></div>
    <div class="gc-sts">${box(BOLT, p ? fmtNum(p.xp) : "—", "XP")}${box(PADI, p ? "Lv. " + p.level : "—", "Level Player")}${box(CUP, p ? done + "/" + p.achievements.length : "—", "Achievement")}</div></section>${recsHTML(p)}`;
}
/* rekor resmi per game + kuota XP permainan hari ini (semua dari server) */
function recsHTML(p) {
  if (!p) return "";
  const t = p.today || {}, cells = GAMES.map(g => { const r = p.games && p.games[g.k], n = r ? r.n : 0; return `<div class="gc-rc"><b>${g.n}</b><span>${n ? fmtNum(r.best) : "—"}</span><small>${n ? fmtNum(n) + "× resmi" : "Belum main"}</small></div>`; }).join("");
  return `<section class="gc-recs" aria-label="Rekor resmi"><div class="gc-rh"><b>Rekor Resmi</b><small>Hari ini: ${fmtNum(t.xp || 0)} / ${fmtNum(t.cap || 0)} XP permainan${t.bonus ? ` · bonus misi +${fmtNum(t.bonus)}` : ""}</small></div><div class="gc-rcs">${cells}</div></section>`;
}
function cardsHTML() {
  const art = { gold: "gcs-a-gold", quiz: "gcs-a-quiz", rush: "gcs-a-rush", mkt: "gcs-a-mkt", pat: "gcs-a-pat", rsk: "gcs-a-rsk" };
  return GAMES.map(g => `<article class="gc-card" data-g="${g.k}"><div class="gc-art">${use(art[g.k], "0 0 240 150", "", "xMidYMid slice")}</div>${g.badge ? `<span class="gc-new">${g.badge}</span>` : ""}<div class="gc-cb"><h3>${g.n}</h3><p>${g.d}</p><button class="gc-play" type="button" data-play="${g.k}" aria-label="Main Sekarang: ${g.n}">Main Sekarang ${ic("arrow")}</button></div></article>`).join("");
}
/* tombol klaim: dinonaktifkan selama permintaan berjalan (anti klik ganda); server tetap idempoten bila tetap terkirim dua kali */
const claimBtn = (spec, id, label, name) => { const cl = claiming.has(spec); return `<button class="gc-btn gc-claim" type="button" id="gcc-${esc(id)}" data-claim="${esc(spec)}"${cl ? ' disabled aria-busy="true"' : ""} aria-label="Klaim hadiah: ${esc(name)}">${cl ? "Mengklaim…" : label}</button>`; };
function missionsHTML() {
  const st = dash.prog; if (st.s !== "ok") return stateBox(st, "Misi harian");
  const rows = st.data.missions.map(m => {
    const act = m.claimed ? '<button class="gc-btn is-done" type="button" disabled>Diklaim ✓</button>' : m.done ? claimBtn("mission:" + m.id, m.id, "Klaim", m.name) : `<button class="gc-btn" type="button" data-play="${esc(m.game)}" aria-label="Mulai misi: ${esc(m.name)}">Mulai</button>`;
    return `<div class="gc-m${m.claimed ? " is-claimed" : ""}">${thumb(m.game)}<div class="gc-mt"><b title="${esc(m.name)}">${esc(m.name)}</b><small>${esc(m.desc)}</small><div class="gc-mp">${bar(m.value, m.target)}<span>${m.value}/${m.target}</span></div></div><span class="gc-xp">+${m.xp} XP</span>${act}</div>`;
  }).join("");
  return `<div class="gc-ms">${rows}</div><p class="gc-fn">Misi di-reset setiap 00:00 WIB. Hadiah berupa XP Game Center (terpisah dari MSFX Points).</p>`;
}
function achHTML() {
  const st = dash.prog; if (st.s !== "ok") return stateBox(st, "Achievement");
  return `<div class="gc-as">${st.data.achievements.map(a => {
    const foot = a.claimed ? '<div class="gc-ap is-done">Diklaim ✓</div>' : a.done ? claimBtn("achievement:" + a.id, a.id, "Klaim +" + a.xp + " XP", a.name)
      : `<div class="gc-ap" role="progressbar" aria-valuemin="0" aria-valuemax="${a.target}" aria-valuenow="${a.value}">${a.value}/${a.target} · +${a.xp} XP</div>`;
    return `<div class="gc-a${a.done ? "" : " is-lock"}">${use(AICON[a.icon] || AICON[0], "0 0 64 72")}<b>${esc(a.name)}</b><small>${esc(a.desc)}</small>${foot}</div>`;
  }).join("")}</div>`;
}
function lbHTML() {
  const tab = (grp, k, l, cur) => `<button class="gc-tab" type="button" role="tab" id="${grp === "board" ? "gcb" : "gct"}-${k}" data-${grp}="${k}" aria-selected="${k === cur}" tabindex="${k === cur ? 0 : -1}">${l}</button>`;
  const st = dash.boards[lbBoard + ":" + lbTab] || { s: "idle" }, isXp = lbBoard === "xp";
  let body;
  if (st.s !== "ok") body = stateBox(st, "Leaderboard");
  else {
    const E = st.data.entries || [], rows = (lbAll ? E : E.slice(0, 10)).map(e => `<div class="gc-r${e.me ? " is-me" : ""}"><span class="gc-rk ${e.rank <= 3 ? "r" + e.rank : "n"}">${e.rank}</span><div class="gc-ra">${AV(e.rank)}</div><div class="gc-rn"><b>${esc(e.name)}${e.me ? ' <em class="gc-you">Kamu</em>' : ""}</b><small>${isXp ? (e.level ? "Lv. " + e.level : "") : "Skor terbaik"}</small></div><span class="gc-rs">${fmtNum(e.score)}</span></div>`).join("");
    const me = st.data.me;
    body = E.length ? rows + (E.length > 10 ? `<button class="gc-more gc-expand" type="button" id="gcm-lb" data-act="lbmore" aria-expanded="${lbAll}">${lbAll ? "Ringkas" : "Lihat semua (" + E.length + ")"}</button>` : "")
      + `<p class="gc-fn">${me ? `Peringkat kamu: <b>#${me.rank}</b> · ${fmtNum(me.score)}${isXp ? " XP" : ""}.` : "Kamu belum masuk daftar periode ini."} Hanya hasil terverifikasi server.</p>`
      : empty("Belum ada peringkat", "Belum ada hasil resmi terverifikasi pada periode ini.");
  }
  return `<div class="gc-tabs gc-tabs4" role="tablist" aria-label="Papan leaderboard">${BOARDS.map(([k, l]) => tab("board", k, l, lbBoard)).join("")}</div><div class="gc-tabs" role="tablist" aria-label="Periode leaderboard">${PERIODS.map(([k, l]) => tab("tab", k, l, lbTab)).join("")}</div><div class="gc-lb" role="tabpanel" aria-labelledby="gct-${lbTab}">${body}</div>`;
}
function histHTML() {
  const st = dash.hist; if (st.s !== "ok") return stateBox(st, "Riwayat");
  const L = (st.data || []).filter(h => G[h.game]);
  if (!L.length) return empty("Belum ada riwayat resmi", "Mainkan game dalam mode Resmi — hasil yang terverifikasi server muncul di sini.");
  const rows = (histAll ? L : L.slice(0, 5)).map(h => `<div class="gc-h">${thumb(h.game)}<div class="gc-ht"><b>${G[h.game].n}</b><em${h.voided ? ' class="is-void"' : ""}>${h.voided ? "Dibatalkan" : "Terverifikasi"}</em><small>${Number.isFinite(h.at) && h.at > 0 ? fmtWib(h.at) : ""}</small></div><div class="gc-hs"><b>${fmtNum(h.score || 0)}</b><small>${h.voided ? "XP dicabut" : h.xp > 0 ? "+" + fmtNum(h.xp) + " XP" : "Tanpa XP"}</small></div></div>`).join("");
  return rows + (L.length > 5 ? `<button class="gc-more gc-expand" type="button" id="gcm-hst" data-act="hstmore" aria-expanded="${histAll}">${histAll ? "Ringkas" : "Lihat semua (" + L.length + ")"}</button>` : "") + `<p class="gc-fn">Menampilkan hingga 20 permainan resmi terakhir.</p>`;
}
function build() {
  const u = who(), vip = ["VIP", "FOUNDER", "ADMIN", "MODERATOR", "ANALYST"].includes(u.role);
  const el = document.createElement("div"); el.id = "gcp"; el.hidden = true; el.tabIndex = -1; el.style.outline = "none"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "MSFX Game Center");
  el.innerHTML = `${SPRITE}
  <aside class="gc-side" id="gc-side" aria-label="Navigasi utama"><div class="gc-logo">${LOGO}<b>SFX</b></div>
    <nav class="gc-nav">${NAV.map(([k, l, i]) => `<button class="gc-ni" type="button" data-nav="${k}"${k === "gc" ? ' aria-current="page"' : ""}>${ic(i)}<span>${l}</span>${k === "bell" ? '<i class="gc-nb" id="gc-nb" hidden></i>' : ""}</button>`).join("")}</nav>
    <div class="gc-sp"></div>
    <div class="gc-vip">${use("gcs-crown", "0 0 40 32")}<span>${vip && u.role === "VIP" ? "VIP Member" : esc(u.label)}</span><em>Aktif</em></div>
    <div class="gc-promo">${use("gcs-pad", "0 0 200 130")}<p>Play<br>Connect<br>Grow Together</p></div></aside>
  <div class="gc-scrim" data-act="drawer"></div>
  <main class="gc-main"><header class="gc-top"><button class="gc-ib gc-burger" type="button" data-act="drawer" aria-label="Buka menu" aria-controls="gc-side" aria-expanded="false">${ic("menu")}</button>
      <button class="gc-ib" type="button" id="gc-snd" data-act="snd" aria-pressed="true" aria-label="Suara"></button>
      <button class="gc-ib" type="button" data-act="gear" aria-label="Pengaturan Game Center">${ic("gear")}</button>
      <button class="gc-ib" type="button" data-act="back" aria-label="Kembali ke aplikasi">${ic("back")}</button></header>
    <div class="gc-scroll" id="gc-scroll">
      <section class="gc-banner" aria-label="MSFX Game Center">${bannerArt()}</section>
      <div id="gc-prof">${profileHTML(u)}</div>
      <section class="gc-feat" aria-labelledby="gc-fh"><div class="gc-sh">${FLAME}<h2 id="gc-fh">Featured Games</h2></div><div class="gc-cards">${cardsHTML()}</div></section>
      <div class="gc-g2"><section class="gc-pnl" aria-labelledby="gc-mh"><div class="gc-sh">${TARGET}<h2 id="gc-mh">Misi Harian</h2></div><div id="gc-msn">${missionsHTML()}</div></section>
        <section class="gc-pnl" aria-labelledby="gc-ah"><div class="gc-sh">${CUP}<h2 id="gc-ah">Achievement</h2></div><div id="gc-ach">${achHTML()}</div></section></div>
      <div class="gc-g2"><section class="gc-pnl" aria-labelledby="gc-lh"><div class="gc-sh">${use("gcs-crown", "0 0 40 32")}<h2 id="gc-lh">Leaderboard</h2></div><div id="gc-lbb">${lbHTML()}</div></section>
        <section class="gc-pnl" aria-labelledby="gc-hh"><div class="gc-sh">${CLOCKH}<h2 id="gc-hh">Riwayat Game</h2></div><div id="gc-hst">${histHTML()}</div></section></div>
      <footer class="gc-ft"><span>© 2025 MSFX Private Chat Community. Play responsibly!</span><nav aria-label="Footer">
        <span>${ic("pad")}Game Center</span><span>Level Up</span><span>Together Stronger</span></nav></footer></div></main>
  <div class="gc-modal" id="gc-modal" hidden></div><div class="gc-toast" id="gc-toast" role="status" aria-live="polite" hidden></div>`;
  return el;
}
function bannerArt() {
  const cab = (x, c1, c2, h) => `<rect x="${x}" y="${160 - h}" width="54" height="${h}" rx="5" fill="#120a4a" stroke="${c1}" stroke-opacity=".7"/><rect x="${x + 7}" y="${166 - h}" width="40" height="${h * .38}" rx="3" fill="${c1}" opacity=".85"/><rect x="${x + 7}" y="${172 - h + h * .38}" width="40" height="8" rx="2" fill="${c2}" opacity=".8"/>`;
  return `<svg viewBox="0 0 1007 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="gcbn" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1a24b4"/><stop offset=".35" stop-color="#3a22c8"/><stop offset=".62" stop-color="#6a22d0"/><stop offset="1" stop-color="#b3239e"/></linearGradient><radialGradient id="gcbg" cx=".5" cy=".45" r=".5"><stop offset="0" stop-color="#7a5bff" stop-opacity=".55"/><stop offset="1" stop-color="#7a5bff" stop-opacity="0"/></radialGradient><linearGradient id="gct1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff58a"/><stop offset=".55" stop-color="#ffc21f"/><stop offset="1" stop-color="#e07a00"/></linearGradient><linearGradient id="gct2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#25d4ff"/><stop offset="1" stop-color="#b13cf0"/></linearGradient></defs>
  <rect width="1007" height="160" fill="url(#gcbn)"/><rect width="1007" height="160" fill="url(#gcbg)"/>
  ${cab(20, "#25d4ff", "#e63cc8", 110)}${cab(86, "#e63cc8", "#ffd34d", 86)}${cab(152, "#2fe08a", "#25d4ff", 100)}${cab(738, "#ffd34d", "#e63cc8", 92)}
  <g stroke="#25d4ff" stroke-opacity=".5" stroke-width="2" fill="none"><path d="M200 30 H260 L280 50"/><path d="M780 24 H830 L850 8"/><path d="M0 146 H1007"/></g>
  <g fill="#fff" opacity=".7"><circle cx="300" cy="22" r="2"/><circle cx="700" cy="30" r="2.4"/><circle cx="560" cy="14" r="1.8"/><circle cx="420" cy="140" r="2"/><circle cx="640" cy="144" r="2"/></g>
  <use href="#gcs-coin" x="44" y="34" width="62" height="62" transform="rotate(-14 75 65)"/><use href="#gcs-coin" x="196" y="10" width="46" height="46" transform="rotate(10 219 33)"/><use href="#gcs-coin" x="248" y="82" width="60" height="60"/><use href="#gcs-coin" x="14" y="104" width="36" height="36"/>
  <use href="#gcs-coin" x="856" y="6" width="48" height="48" transform="rotate(14 880 30)"/><use href="#gcs-coin" x="714" y="104" width="38" height="38"/>
  <g transform="rotate(14 940 34)"><rect x="888" y="18" width="62" height="56" rx="14" fill="#e63cc8" stroke="#ffb3ee" stroke-width="3"/><path d="M910 34 V58 L932 46 Z" fill="#ffd34d" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g>
  <g transform="rotate(-6 860 100)"><use href="#gcs-pad" x="776" y="38" width="190" height="124"/><use href="#gcs-crown" x="826" y="6" width="62" height="50" transform="rotate(-8 857 31)"/></g>
  <rect x="320" y="106" width="372" height="36" rx="18" fill="#0a0a40" opacity=".78"/><rect x="320" y="106" width="372" height="36" rx="18" fill="none" stroke="#25d4ff" stroke-opacity=".45"/>
  <text x="506" y="46" text-anchor="middle" font-family="Inter,'Segoe UI',Arial,sans-serif" font-size="40" font-weight="900" letter-spacing="1" fill="url(#gct2)" stroke="#120a5a" stroke-width="7" paint-order="stroke" stroke-linejoin="round">MSFX</text>
  <text x="506" y="100" text-anchor="middle" font-family="Inter,'Segoe UI',Arial,sans-serif" font-size="62" font-weight="900" letter-spacing="-1" fill="#7a2b00" transform="translate(0 4)" stroke="#7a2b00" stroke-width="12" stroke-linejoin="round">GAME CENTER</text>
  <text x="506" y="100" text-anchor="middle" font-family="Inter,'Segoe UI',Arial,sans-serif" font-size="62" font-weight="900" letter-spacing="-1" fill="url(#gct1)" stroke="#2a1000" stroke-width="5" paint-order="stroke" stroke-linejoin="round">GAME CENTER</text>
  <text x="506" y="130" text-anchor="middle" font-family="Inter,'Segoe UI',Arial,sans-serif" font-size="18" font-weight="800" letter-spacing="3.2" fill="#fff">PLAY • COMPETE • LEVEL UP</text></svg>`;
}

/* ---------- interaksi ---------- */
const toast = t => { const e = $("#gc-toast", root); if (!e) return; e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 2600); };
function modal(o) {
  const m = $("#gc-modal", root); lastFocus = document.activeElement;
  m.innerHTML = `<div class="gc-mb" role="document" aria-labelledby="gc-mt">${o.art ? use(o.art, "0 0 240 150", "", "xMidYMid slice") : ""}<span class="gc-soon">${esc(o.tag || "Coming Soon")}</span><h3 id="gc-mt">${esc(o.title)}</h3><p>${esc(o.text)}</p><button class="gc-btn" type="button" data-act="mclose">Mengerti</button></div>`;
  m.hidden = false; $(".gc-btn", m).focus();
}
function mclose() { const m = $("#gc-modal", root); if (!m || m.hidden) return false; m.hidden = true; m.innerHTML = ""; try { lastFocus && lastFocus.focus({ preventScroll: true }); } catch {} return true; }
/* ---------- Tahap 5: pemuatan & pelukisan ulang data resmi ---------- */
/* melukis ulang satu panel tanpa menghilangkan fokus keyboard (kontrol ber-id dipulihkan setelah isi diganti) */
function setHTML(box, html) {
  if (!box) return; const a = document.activeElement, id = a && a !== box && box.contains(a) ? a.id : "";
  box.innerHTML = html;
  if (id) { const n = document.getElementById(id); if (n && box.contains(n) && !n.disabled) { try { n.focus({ preventScroll: true }); } catch {} } }
}
const paintProg = () => { if (!root) return; setHTML($("#gc-prof", root), profileHTML(who())); setHTML($("#gc-msn", root), missionsHTML()); setHTML($("#gc-ach", root), achHTML()); };
const paintLb = () => { if (root) setHTML($("#gc-lbb", root), lbHTML()); };
const paintHist = () => { if (root) setHTML($("#gc-hst", root), histHTML()); };
async function loadProg() {   // XP/level/rekor + misi + achievement (satu respons `progress`); probe() = panggilan progress ber-cache 45 dtk yang dibagi dengan mode Resmi game
  const my = dGen; if (dash.prog.s !== "ok") { dash.prog = { s: "load" }; paintProg(); }
  const r = await GAPI.probe(); if (my !== dGen) return;
  dash.prog = r.ok ? { s: "ok", data: r.progress, at: Date.now() } : { s: "err", err: errOf(r) }; paintProg();
}
async function loadHist() {   // riwayat = hasil resmi tersimpan (daftar `results` dari server)
  const my = dGen; if (dash.hist.s !== "ok") { dash.hist = { s: "load" }; paintHist(); }
  const r = await GAPI.results(); if (my !== dGen) return;
  dash.hist = r.ok ? { s: "ok", data: Array.isArray(r.data.results) ? r.data.results : [], at: Date.now() } : { s: "err", err: errOf(r) }; paintHist();
}
function loadBoard(force) {   // satu papan+periode; cache klien 15 dtk; satu permintaan per kunci pada satu waktu
  const my = dGen, key = lbBoard + ":" + lbTab, cur = dash.boards[key];
  if (cur && cur.s === "load" && cur.p) return cur.p;
  if (cur && cur.s === "ok" && !force && Date.now() - cur.at < 15000) { paintLb(); return Promise.resolve(); }
  const prev = cur && cur.s === "ok" ? cur : null;
  const p = GAPI.board(lbBoard, lbTab).then(r => {
    if (my !== dGen) return;
    dash.boards[key] = r.ok ? { s: "ok", data: r.data, at: Date.now() } : { s: "err", err: errOf(r) };
    if (key === lbBoard + ":" + lbTab) paintLb();
  });
  dash.boards[key] = prev ? Object.assign({}, prev, { p }) : { s: "load", p };
  if (!prev) paintLb();
  return p;
}
const loadAll = () => { loadProg(); loadHist(); loadBoard(true); };
function reloadAll() { GAPI.forgetProbe(); dash.boards = {}; loadAll(); }
/* setelah SALAH SATU game selesai diverifikasi server (api.js onVerified) -> segarkan XP, misi, achievement, riwayat, papan. Hasil tidak terverifikasi tidak memicu apa pun. */
GAPI.onVerified(() => { clearTimeout(refT); refT = setTimeout(() => { if (isOpen) reloadAll(); }, 250); });
async function doClaim(spec) {
  const i = spec.indexOf(":"), kind = spec.slice(0, i), id = spec.slice(i + 1), my = dGen;
  if (claiming.has(spec) || !isOpen) return;
  claiming.add(spec); paintProg();
  try {
    const r = await GAPI.claim(kind, id);
    if (my !== dGen || !isOpen) return;
    if (r.ok) toast(r.data.dup ? "Hadiah ini sudah pernah diklaim — tidak ada XP ganda." : `+${r.data.claim.xp} XP diklaim!`);
    else toast(r.kind === "network" || r.kind === "timeout" ? "Koneksi terputus. Memeriksa apakah klaim sudah tercatat…" : r.message);
    GAPI.forgetProbe(); dash.boards = {};
    await Promise.all([loadProg(), loadBoard(true)].concat(r.ok ? [] : [loadHist()]));   // tampilan = kebenaran server (klaim yang respons-nya hilang tetap terlihat "Diklaim"); klaim ditolak = layar basi -> riwayat ikut disegarkan
  } finally { claiming.delete(spec); if (my === dGen) paintProg(); }
}
function setTab(grp, k, focus) {
  if (grp === "board") lbBoard = k; else lbTab = k; lbAll = false; paintLb(); loadBoard();
  if (focus) { const n = document.getElementById((grp === "board" ? "gcb-" : "gct-") + k); if (n) n.focus(); }
}

/* ---------- Tahap 3: peluncur mini-game ---------- */
const GFILE = { gold: "gold-hunter", quiz: "trading-quiz", rush: "reaction-rush", mkt: "market-challenge", pat: "pattern-match", rsk: "risk-guard" };
const BGSEL = [".gc-side", ".gc-scrim", ".gc-main", "#gc-modal", "#gc-toast"];
let game = null, launching = false, launchGen = 0, playBtn = null;
function setInert(on) { BGSEL.forEach(q => { const e = $(q, root); if (!e) return; if (on) { e.setAttribute("inert", ""); e.setAttribute("aria-hidden", "true"); } else { e.removeAttribute("inert"); e.removeAttribute("aria-hidden"); } }); }
function setBusy(b, on) {
  if (!b) return;
  if (on) { b._h = b.innerHTML; b.disabled = true; b.setAttribute("aria-busy", "true"); b.textContent = "Memuat…"; }
  else if (b._h != null) { b.innerHTML = b._h; b._h = null; b.disabled = false; b.removeAttribute("aria-busy"); }
}
async function launch(k, btn) {
  if (game || launching || !GFILE[k] || !isOpen) return;
  launching = true; const my = ++launchGen; playBtn = btn; setBusy(btn, true); let inst = null;
  try {
    const m = await import("./games/" + GFILE[k] + ".js?v=2");
    if (my !== launchGen || !isOpen) return;
    inst = await m.start({ host: root, snd: () => snd, setSnd: v => { snd = !!v; try { localStorage.setItem("gc_snd", snd ? "1" : "0"); } catch {} paintSnd(); }, exit: closeGame, api: GAPI.available() ? GAPI : null });
    if (my !== launchGen || !isOpen) { inst.destroy(); return; }
    game = { k, inst }; setInert(true);
  } catch (e) {
    if (inst) { try { inst.destroy(); } catch {} }
    if (my === launchGen && isOpen) modal({ title: G[k].n, art: "gcs-a-" + k, tag: "Gagal Memuat", text: "Game tidak bisa dimuat. Periksa koneksi internet lalu coba lagi." });
  } finally { if (my === launchGen) launching = false; setBusy(btn, false); }
}
/* tutup game (timer/loop/listener/audio dibersihkan oleh game.destroy) dan kembali ke daftar Game Center */
function closeGame() {
  if (!game) return false; const g = game; game = null;
  try { g.inst.destroy(); } catch {}
  if (root) { setInert(false); try { (playBtn && root.contains(playBtn) ? playBtn : root).focus({ preventScroll: true }); } catch {} }
  return true;
}
function drawer(on) { const d = on == null ? !root.classList.contains("gc-dr") : on; root.classList.toggle("gc-dr", d); const b = $(".gc-burger", root); if (b) b.setAttribute("aria-expanded", String(d)); }
function paintSnd() { const b = $("#gc-snd", root); b.innerHTML = ic(snd ? "snd" : "mute"); b.setAttribute("aria-pressed", String(snd)); b.title = snd ? "Suara aktif" : "Suara mati"; }
function paintBell() { const b = $("#gc-nb", root), s = document.getElementById("bn"); const n = s && !s.hidden ? (s.textContent || "").trim() : ""; b.hidden = !n; b.textContent = n; }
const click = sel => { const e = document.querySelector(sel); if (e) e.click(); return !!e; };
function leave(fn) { close(true); setTimeout(fn, 40); }
function nav(k) {
  const tab = t => click(`#bnav [data-tab="${t}"]`), seg = s => click(`button[data-seg="${s}"]`);
  if (k === "gc") { drawer(false); return; }
  if (k === "bell") return leave(() => click("#bell"));
  if (k === "home") return leave(() => { tab("chats"); seg("room"); });
  if (k === "gen") return leave(() => { tab("chats"); seg("room"); setTimeout(() => click('.rm[data-r="general"]'), 120); });
  if (k === "dm") return leave(() => { tab("chats"); seg("dm"); });
  if (k === "room") return leave(() => { tab("chats"); seg("room"); });
  if (k === "me") return leave(() => tab("profile"));
  if (k === "set") return leave(() => { tab("profile"); setTimeout(() => click("#pr_ns"), 200); });
}
function onClick(e) {
  const t = e.target.closest("[data-nav],[data-act],[data-play],[data-tab],[data-board],[data-claim]"); if (!t || !root.contains(t)) return;
  if (t.dataset.nav) return nav(t.dataset.nav);
  if (t.dataset.tab) return setTab("tab", t.dataset.tab, e.detail === 0);
  if (t.dataset.board) return setTab("board", t.dataset.board, e.detail === 0);
  if (t.dataset.claim) return doClaim(t.dataset.claim);
  if (t.dataset.play) return launch(t.dataset.play, t);
  const a = t.dataset.act;
  if (a === "reload") return reloadAll();
  if (a === "lbmore") { lbAll = !lbAll; return paintLb(); }
  if (a === "hstmore") { histAll = !histAll; return paintHist(); }
  if (a === "drawer") return drawer();
  if (a === "snd") { snd = !snd; try { localStorage.setItem("gc_snd", snd ? "1" : "0"); } catch {} paintSnd(); return toast(snd ? "Suara aktif" : "Suara dimatikan"); }
  if (a === "gear") return modal({ title: "Pengaturan Game Center", text: "Pengaturan Game Center belum tersedia. Pengaturan notifikasi aplikasi ada di menu Pengaturan di sidebar." });
  if (a === "mclose") return mclose();
  if (a === "back") return back();
}
function onKey(e) {
  if (!isOpen) return;
  if (e.key === "Escape") { e.stopPropagation(); if (game) { try { game.inst.esc(); } catch { closeGame(); } return; } if (mclose()) return; if (root.classList.contains("gc-dr")) return drawer(false); return back(); }
  if (e.key === "Tab" && !$("#gc-modal", root).hidden) { const f = $$("button", $("#gc-modal", root)); if (f.length) { e.preventDefault(); f[0].focus(); } }
  const t = e.target.closest && e.target.closest(".gc-tab");
  if (t && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
    const grp = t.dataset.board ? "board" : "tab", ks = (grp === "board" ? BOARDS : PERIODS).map(x => x[0]), n = ks.length, i = (ks.indexOf(t.dataset[grp]) + (e.key === "ArrowRight" ? 1 : n - 1)) % n;
    setTab(grp, ks[i], true);
  }
}
function back() { const x = X(); if (x.back) x.back(); else close(); }
let bellT = 0;
export function open() {
  if (isOpen) return; if (!root) { root = build(); document.body.appendChild(root); root.addEventListener("click", onClick); document.addEventListener("keydown", onKey, true); }
  // Tahap 5: setiap pembukaan MEMULAI dari nol (tanpa sisa data member sebelumnya) lalu memuat data resmi dari server
  dGen++; dash = fresh(); lbBoard = "xp"; lbTab = "day"; lbAll = false; histAll = false; claiming.clear(); GAPI.forgetProbe();
  paintProg(); paintLb(); paintHist();
  isOpen = true; root.hidden = false; drawer(false); paintSnd(); paintBell(); clearInterval(bellT); bellT = setInterval(paintBell, 2500);
  $("#gc-scroll", root).scrollTop = 0; document.documentElement.style.overscrollBehavior = "none";
  try { X().push && X().push(); } catch {}
  try { root.focus({ preventScroll: true }); } catch {}
  loadAll();
}
export function close(quiet) {
  if (!root || !isOpen) return;
  if (game && !quiet) { closeGame(); return; }   // satu lapis: Back/Escape dari dalam game -> kembali ke daftar Game Center (bukan keluar dari Game Center)
  launchGen++; launching = false; closeGame(); dGen++; clearTimeout(refT);   // jawaban terlambat tidak melukis ke dasbor yang sudah ditutup
  isOpen = false; root.hidden = true; mclose(); drawer(false); clearInterval(bellT); document.documentElement.style.overscrollBehavior = "";
}
export const opened = () => isOpen;
export function reset() {   // dipanggil saat logout: buang semua data member ini (tidak boleh terlihat oleh member berikutnya)
  close(true); if (root) { root.remove(); root = null; document.removeEventListener("keydown", onKey, true); }
  dGen++; dash = fresh(); lbBoard = "xp"; lbTab = "day"; lbAll = false; histAll = false; claiming.clear(); GAPI.forgetProbe();
}
