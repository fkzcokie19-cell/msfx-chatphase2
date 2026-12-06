# v38 GABUNGAN = v37 (Rewards UI + poin berbasis lot) + v35d (Recruitment "JOIN OUR TEAM")

## Basis
- Kode & UI: **v37-REWARDS-UI** (tab Rewards, papan peringkat bulanan, poin lot via `points.js`).
- Ditambahkan dari **v35d-RECRUITMENT**: halaman `#join`, tombol di layar login, tombol "JOIN OUR TEAM" di Profil, modul `rec-js`, backend `recruit.js` (+ `rec-core.js`, `fsx.js`), tes recruitment, dokumen DEPLOY/TEST v35.

## firestore.rules (v37 gabungan)
- = rules v36 (monthlyScores, xmLinks, tradeBatches, tradeRows, volumeAccum) + blok v31 (recConfig, recJobs, recApps, recQuestions, recAttempts, recInterviews, recProb, recTasks, recEvals, recComp, recTeam, recAudit, recSecrets, recLock, recRate).
- Tidak ada aturan lama yang diubah. Publish file ini (bukan rules v36 atau v31 yang lama).

## Tidak ada env/secret baru
Memakai `FIREBASE_SERVICE_ACCOUNT` yang sudah ada. `netlify.toml` tidak berubah.

## Pengujian
ai, lots, news, points, recruit: semua lulus; syntax semua function/lib & blok script index.html valid.
Catatan: `tests/recruit-ui.test.py` (screenshot UI, perlu Playwright) tidak dijalankan di sini.
