# CHANGELOG v35d (basis v35c-AIFIX)

## Baru — JOIN OUR TEAM — MSFX TRADE CIRCLE
- Halaman recruitment publik (`#join`): hero, visi & budaya, 4 divisi/lowongan dinamis, persyaratan, tahapan seleksi, probation 30 hari, transparansi kompensasi, FAQ, privacy notice, APPLY NOW. Dark + gold, responsif (diuji viewport iPhone & desktop di Chromium).
- Formulir lamaran (internal/eksternal), nomor referensi + status awal, anti-ganda & validasi di backend.
- Dashboard kandidat dari data backend nyata: status/stepper, pre-test, interview, probation (hari ke-N, progres, tugas, deadline, feedback), final evaluation, keputusan, kompensasi & kesepakatan, Withdraw, minta hapus data.
- Pre-test: pilihan ganda / jawaban singkat / essay, batas waktu, deadline, batas percobaan, acak soal & opsi, penilaian otomatis di server, essay dinilai manual, passing score, riwayat percobaan, submit idempoten, jawaban tersimpan lokal bila koneksi putus.
- Interview opsional per posisi (jadwal, interviewer, rating, catatan internal, feedback yang dapat dibagikan, reschedule/batal).
- Probation 30 hari kalender, tugas mingguan, evaluasi mingguan, perpanjangan terkontrol.
- Evaluasi final berbobot (default 30/20/20/15/15, threshold 75, dapat diatur; validasi total = 100%), skor dihitung server, keputusan Accepted/Rejected/Extended hanya admin dengan alasan.
- Kompensasi per posisi (Volunteer/Paid/Incentive/Mixed) tampil sebelum melamar; perubahan tercatat di audit; kesepakatan tertulis diwajibkan untuk Accepted pada posisi berbayar/insentif.
- Panel admin: buka/tutup recruitment, lowongan, soal, kandidat (filter + pagination), reviewer, interview, probation, tugas, evaluasi, kompensasi, keputusan, audit log (pagination), ekspor CSV (tanpa formula injection), hapus data. Reviewer yang ditugaskan hanya menilai essay/tugas/evaluasi.
- Notifikasi FCM generik untuk kandidat internal (aplikasi diterima, status, interview, probation, tugas, keputusan).

## Diubah
- `index.html`: tambahan modul (lihat DEPLOY). Satu baris handler profil ditambah satu pernyataan.
- `firestore.rules` v30 → v31 (hanya tambahan blok `rec*`).
- Splash screen: dilewati saat halaman recruitment dibuka lewat `#join` (agar benar-benar publik).

## Tidak diubah
Auth, verifikasi email, chat pribadi/room, push, voice, event, kompetisi, poin/store, AI News, role Member/VIP/Founder/Admin, `netlify.toml`, `points.js`, `push.js`, `ai.js`, `news*.js`.
