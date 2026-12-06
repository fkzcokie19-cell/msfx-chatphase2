// MSFX GAME CENTER (Tahap 4) — alur UI mode RESMI, dipakai bersama oleh 4 game:
//   begin()  : membuat sesi di server (layar "Menyiapkan sesi…"; bila gagal -> kartu galat dengan "Coba lagi" / "Main Latihan" / "Kembali").
//   submit() : mengirim hasil untuk diverifikasi; panel status pada layar hasil membedakan dengan jelas:
//              LOKAL (belum resmi) → MENUNGGU VERIFIKASI → TERVERIFIKASI (skor & XP dari server) / TIDAK TERVERIFIKASI / GAGAL KIRIM (+ kirim ulang).
// Aman terhadap klik ganda (satu pengiriman pada satu waktu), jaringan lambat (batas waktu + 3 percobaan otomatis, idempoten di server), token kedaluwarsa (api.js menyegarkan sekali).
// Klien TIDAK PERNAH menampilkan XP/skor resmi sebelum server menjawab.
import { esc, fmtNum } from "./util.js";
import { RETRYABLE } from "./api.js";

const TRUST = {
  high: ["Tinggi", "Seluruh jalannya permainan diputar ulang dan dicek server."],
  medium: ["Sedang", "Jawaban dinilai server memakai kunci yang tidak pernah dikirim ke perangkatmu."],
  low: ["Rendah", "Waktu reaksi diukur di perangkatmu, jadi server hanya bisa mengecek kewajarannya."]
};
const spin = '<i class="gx-spin" aria-hidden="true"></i>';

export function createOfficial(S, game) {
  const api = S.api; let inflight = false, beginning = false, last = null;
  const wait = ms => new Promise(r => S.later(r, ms));      // timer ikut dibersihkan saat game ditutup

  /* Tahap 5: misi harian / achievement yang BARU selesai karena hasil ini (dihitung server; hadiahnya diklaim di dasbor, bukan otomatis) */
  const questsHTML = d => {
    const q = d.quests, m = q && Array.isArray(q.missions) ? q.missions.map(x => esc(x.name)) : [], a = q && Array.isArray(q.achievements) ? q.achievements.map(x => esc(x.name)) : [];
    if (!m.length && !a.length) return "";
    return `<small class="gx-q">${m.length ? `<b>Misi selesai:</b> ${m.join(", ")}. ` : ""}${a.length ? `<b>Achievement terbuka:</b> ${a.join(", ")}. ` : ""}Klaim hadiah XP-nya di Game Center.</small>`;
  };
  const verifiedHTML = d => {
    const xp = d.xp || {}, tr = TRUST[d.trust] || TRUST.medium;
    const xs = xp.state === "granted" ? `<b class="gx-xp">+${fmtNum(xp.granted)} XP</b>${xp.total != null ? ` · Total ${fmtNum(xp.total)} XP · Level ${xp.level}` : ""}`
      : xp.state === "capped" ? "Batas XP / jumlah main harian tercapai — hasil tetap tercatat, tanpa XP tambahan." : "Hasil ini tidak menambah XP.";
    return `<b class="gx-sh">✔ Skor resmi terverifikasi</b><span class="gx-sx">${xs}</span>${questsHTML(d)}
      <small>Kepercayaan verifikasi: <b>${tr[0]}</b> — ${tr[1]}${d.dup ? " (hasil ini sudah pernah diproses; tidak ada XP ganda)" : ""}</small>`;
  };
  const unverifiedHTML = () => `<b class="gx-sh">✖ Tidak dapat diverifikasi</b><span class="gx-sx">Hasil ini <b>tidak dihitung</b> sebagai skor resmi dan tidak memberi XP.</span><small>Skor di atas hanya rekor lokal (latihan). Sesi ini sudah terpakai, jadi mulai permainan baru untuk mencoba lagi.</small>`;
  const errorHTML = (e, canRetry) => `<b class="gx-sh">⚠ ${e.kind === "expired" ? "Sesi kedaluwarsa" : "Belum terkirim"}</b><span class="gx-sx">${esc(e.message)}</span>
    <small>Hasil ini <b>belum tersimpan sebagai skor resmi</b> dan tidak ada XP. Skor di atas hanya rekor lokal.</small>${canRetry ? '<button class="gx-btn alt gx-retry" type="button" data-a="retry">Kirim ulang</button>' : ""}`;
  const pendingHTML = n => `<b class="gx-sh">${spin} Menunggu verifikasi server…</b><small>${n ? `Mencoba lagi (${n + 1}/3)… ` : ""}Skor di atas masih <b>LOKAL</b> (belum resmi). XP baru diberikan setelah server memverifikasi.</small>`;

  async function submit(sess, result, hooks) {
    if (inflight) return null; inflight = true; last = { sess, result, hooks }; const sid = sess.sid;
    let err = null;
    try {
      for (let i = 0; i < 3; i++) {
        S.subSet(pendingHTML(i), "is-pending", sid);
        const r = await api.submit(sess.token, result);
        if (S.dead) return null;
        if (r.ok) {
          const d = r.data; api.forgetProbe();
          // hook dulu (game boleh menggambar ulang layar hasil dengan data server), baru panel status diisi
          if (d.status === "verified") { if (hooks && hooks.verified) await hooks.verified(d); S.subSet(verifiedHTML(d), "is-ok", sid); }
          else { if (hooks && hooks.unverified) await hooks.unverified(d); S.subSet(unverifiedHTML(d), "is-bad", sid); }
          last = null; return d;
        }
        err = r; if (!r.retryable || i === 2) break;
        await wait(1200 * (i + 1)); if (S.dead) return null;
      }
      S.subSet(errorHTML(err, RETRYABLE.has(err.kind) || err.kind === "rate" || err.kind === "auth"), "is-warn", sid);
      { const lb = S.ov && S.ov.querySelector(".gx-rs small"); if (lb && /menunggu/i.test(lb.textContent)) S.scoreSet(err.kind === "expired" || err.kind === "lost" ? "Skor tidak resmi" : "Skor (belum terkirim)", null, sid); }   // jangan tetap berbunyi "menunggu server" setelah gagal
      if (err.kind === "expired" || err.kind === "lost") last = null;
      return null;
    } finally { inflight = false; }
  }

  return {
    get on() { return S.mode === "official" && !!api; },
    submit,
    /* aksi untuk layar hasil: tombol "Kirim ulang" (aman diklik berulang; hanya satu pengiriman berjalan) */
    acts() { return { retry: () => { if (last && !inflight) submit(last.sess, last.result, last.hooks); } }; },
    get sending() { return inflight; },
    /* h: { retry(): mulai ulang alur, practice(): mulai putaran latihan, back(): kembali ke layar awal } */
    async begin(h) {
      if (beginning || !api) return null; beginning = true;
      S.show(`<div class="gx-card gx-wait" role="status" aria-live="polite">${spin}<p>Menyiapkan sesi resmi…</p></div>`, {});
      let r; try { r = await api.session(game); } finally { beginning = false; }
      if (S.dead) return null;
      if (r.ok) return r.data;
      const canRetry = RETRYABLE.has(r.kind) || r.kind === "rate" || r.kind === "auth";
      S.show(`<div class="gx-card gx-wait"><div class="gx-ihd"><h3>Mode Resmi belum bisa dimulai</h3><p>${esc(r.message)}</p></div>
        <p class="gx-note">Belum ada hasil yang dikirim atau dihitung. Kamu tetap bisa berlatih — hasil latihan hanya tersimpan di perangkat ini dan bukan skor resmi.</p>
        <div class="gx-btns col">${canRetry ? '<button class="gx-btn" type="button" data-a="retry">Coba lagi</button>' : ""}<button class="gx-btn${canRetry ? " alt" : ""}" type="button" data-a="practice">Main Latihan (lokal)</button><button class="gx-btn alt" type="button" data-a="back">Kembali</button></div></div>`,
        { retry: () => h.retry(), practice: () => { S.setMode("practice"); h.practice(); }, back: () => h.back() });
      return null;
    }
  };
}
