# DAFTAR FILE v44 (terhadap v43-GAME-BACKEND)

Dibandingkan byte-per-byte dengan pohon v43. Selain daftar di bawah, **semua file lain identik dengan v43** — termasuk `index.html`, `game/games/core.js`, keempat file game
(`gold-hunter.js`, `trading-quiz.js`, `reaction-rush.js`, `market-challenge.js`), seluruh `*-logic.js`, `netlify.toml`, `firebase-messaging-sw.js`,
`netlify/functions/{ai,news,news-tick,points,push,recruit,turn}.js`, dan `netlify/lib/*` selain yang tercantum.

## Tambahan v44.1 (kode diagnostik "gagal dimuat") — berkas yang ikut berubah dibanding v44 awal

`netlify/lib/fsx.js` (hanya teks Error internal: + status HTTP Firestore; **berkas bersama dengan recruit.js**, perilaku tidak berubah), `netlify/lib/gc-store.js`, `netlify/functions/game.js`, `game/games/api.js`, `game/gc.js`, `game/gc.css`, `version.json` (`v44.1`).
Tes: `tests/game-backend.test.js` (+1), `tests/gc-dashboard.test.py` (+12 asersi), `tests/helpers/gc-e2e-server.js` (mode `text`), `tests/deploy-structure.test.py` (versi). Rules: tidak berubah.
Daftar baris/angka di tabel bawah adalah untuk v44 awal; v44.1 menambah perubahan kecil di berkas yang sama.

## Kode yang berjalan (di-deploy)

| File | Status | Perubahan |
|---|---|---|
| `netlify/lib/gc-quests.js` | **BARU** (88 baris) | Definisi misi & achievement + fungsi MURNI (kontribusi hasil, tampilan, status selesai, ID ledger klaim, reset 00:00 WIB). Tanpa jaringan/database. |
| `netlify/lib/gc-store.js` | diubah (+61 −10) | `commitResult` menambah penghitung misi/achievement di transaksi yang sama; **`claimReward`** (transaksi atomik + ledger create-only); `voidResult` ikut memutar balik kemajuan yang belum diklaim; papan XP = `xp + bx`. |
| `netlify/functions/game.js` | diubah (+17 −6) | Action `claim`; `submit` mengembalikan `quests`; `progress` menambah `missions`/`achievements`/`today.bonus` dan memangkas `games`. |
| `game/gc.js` | diubah (+156 −47) | Data dummy dihapus; pemuatan resmi per panel, status memuat/gagal, klaim, riwayat, leaderboard, rekor, pemuatan ulang setelah hasil terverifikasi. |
| `game/gc.css` | diubah (+32 −2) | Gaya status/galat/klaim/rekor; `.gc-demo` dihapus. |
| `game/games/api.js` | diubah (+12 −4) | `claim`, `onVerified`, pesan galat ramah. |
| `game/games/official.js` | diubah (+7 −1) | Panel terverifikasi menyebut misi selesai / achievement terbuka. |
| `version.json` | diubah | `v44` / `MSFX-v44-GAME-DASHBOARD`. |

## Security Rules (USULAN — TIDAK diterapkan ke produksi)

| File | Status | Perubahan |
|---|---|---|
| `firestore.rules` (+ salinan `firestore-rules-v44-USULAN.txt` di luar ZIP) | **hanya baris header (baris 1)** | Isi lain **identik byte-per-byte dengan v43** (diverifikasi); blok `gc*` tidak berubah (md5 blok `ff3309e0…`); aturan lama tetap md5 `9bc7ab77…`. Tidak ada koleksi baru → tidak ada aturan baru. |

## Tes & alat uji (tidak ikut berjalan di produksi)

| File | Status |
|---|---|
| `tests/game-quests.test.js` | **BARU** — 45 tes backend misi/achievement/klaim |
| `tests/gc-dashboard.test.py` | **BARU** — tes E2E browser dasbor resmi (Chromium → server uji → handler asli) |
| `tests/helpers/gc-e2e-server.js` | diubah — jam virtual, `/__play`, `/__void`, `/__raw`, `/__ctl` (name/role/seed), `/__state` (wallet, ledgerIds) |
| `tests/gc-ui.test.py` | diubah — asersi DEMO dihapus; kini memeriksa tanpa DEMO, status gagal saat backend tak valid, 3 panggilan saat dibuka |
| `tests/game-official-ui.test.py` | diubah (1 baris) — dasbor kini ikut memuat `results`/`board` |
| `tests/gc-rules.test.js` | diubah — header v43/v44 diterima; ditambah pin md5 blok `gc*` (tak berubah dari v43) |
| `tests/deploy-structure.test.py`, `tests/deploy-check.test.py` | diubah — versi v44; closure `game.js` memuat `gc-quests.js`; header Rules v44 |
| `tests/gc/shots/dash-*.png` | **BARU** — tangkapan layar dasbor (desktop & 390 px) |
| `tests/games/shots/*.png` | dibuat ulang oleh `games-ui.test.py` (isi gambar bisa sedikit berbeda; bukan perubahan kode) |

## Dokumen

`CHANGELOG-v44-GAME-DASHBOARD.md`, `DATA-SCHEMA-v44.md`, `CHANGED-FILES-v44.md` (file ini), `TEST-REPORT-v44-GAME-DASHBOARD.md`, `DEPLOY-v44-GAME-DASHBOARD.md` — **baru**.
