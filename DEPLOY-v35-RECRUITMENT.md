# MSFX v35d — JOIN OUR TEAM — MSFX TRADE CIRCLE (Recruitment)

Basis: `MSFX-v35c-AIFIX.zip`. Fitur lama tidak diubah; recruitment dibuat sebagai modul terpisah.
**Belum ada yang di-deploy dari sini.** Semua langkah di bawah dilakukan manual oleh Anda.

## 1. Ringkasan audit awal
- Arsitektur nyata: **satu `index.html`** (modul ES, Firebase JS SDK 10.12 dari gstatic) + **Firebase Auth** + **Cloud Firestore** + **Netlify Functions** (`netlify/functions/*.js`, Node 20, service account `FIREBASE_SERVICE_ACCOUNT`). Bukan Realtime Database. Tidak ada Cloud Functions Firebase; backend tepercaya = Netlify Functions (sama seperti `points.js`/`push.js`).
- Role di `profiles/{uid}.role` (FOUNDER/ADMIN/MODERATOR/ANALYST/VIP/MEMBER…). Rules memakai `admin()` = FOUNDER/ADMIN.
- Login existing otomatis membuat profil MEMBER (akses chat). Karena itu kandidat **eksternal tidak dipaksa membuat akun**: mereka memakai nomor referensi + kode akses (lihat §6).

## 2. File
**Baru**
| File | Isi |
|---|---|
| `netlify/functions/recruit.js` | Seluruh backend recruitment (semua tulis, scoring, otorisasi, audit) |
| `netlify/lib/rec-core.js` | Logika murni: state machine, tanggal WIB, rubrik, scoring, validasi |
| `netlify/lib/fsx.js` | Klien Firestore REST + transaksi (salinan pola `points.js`; `points.js` tidak diubah) |
| `tests/recruit.test.js` | 79 tes backend (Firestore tiruan) |
| `tests/recruit-ui.test.py` | 45 tes UI (Playwright, Firebase tiruan) |
| `DEPLOY-v35-RECRUITMENT.md`, `CHANGELOG-v35d.md`, `TEST-REPORT-v35d.md` | Dokumen |

**Diubah** (hanya tambahan)
| File | Perubahan |
|---|---|
| `index.html` | + blok CSS `#rcp`/`.rc-*`; + overlay `<div id="rcp">`; + `<script type="module" id="rec-js">`; + tombol "JOIN OUR TEAM" di layar login; + baris menu "JOIN OUR TEAM — Recruitment" di Profil. **Satu baris lama dimodifikasi**: handler tombol profil (`$("#pr_ev").onclick…`) ditambah satu pernyataan untuk `#pr_rc`. Tidak ada baris lama yang dihapus. |
| `firestore.rules` | v30 → **v31**: hanya menambah blok `recConfig…recRate` (+ baris komentar header). Aturan lama identik. |

Tidak ada file lama yang dihapus. `netlify.toml`, push, voice, event, kompetisi, room, role: tidak disentuh.

## 3. Deploy (urutan penting)
1. **Firestore Rules**: tempel `firestore.rules` → Rules Playground → Publish. (Lihat skenario uji §8.)
2. **Netlify**: deploy folder ini. Tidak ada environment variable baru (memakai `FIREBASE_SERVICE_ACCOUNT` yang sudah ada). Pastikan function `recruit` muncul di tab Functions.
3. Masuk sebagai FOUNDER/ADMIN → Profil → "JOIN OUR TEAM — Recruitment" → tombol **Admin**:
   1. Tab *Ringkasan*: periksa rubrik (default 30/20/20/15/15, threshold 75), isi **kontak recruitment**, simpan. Klik "Buat 4 lowongan draft".
   2. Tab *Lowongan*: lengkapi tiap posisi (persyaratan, **kompensasi** + centang konfirmasi), aktifkan interview bila perlu, set status `open`.
   3. Tab *Soal tes*: tambah soal per divisi (tanpa soal, pre-test tidak bisa dimulai).
   4. Tab *Ringkasan*: centang **Recruitment dibuka** → simpan.
4. Tautan publik: `https://<domain>/#join` (atau `?join=1`) membuka halaman recruitment tanpa login.
5. (Opsional) Firestore **TTL policy** pada koleksi `recRate` field `exp` agar penghitung laju terhapus otomatis.
6. Jika Firestore meminta indeks saat daftar kandidat difilter (status + posisi), klik tautan pembuatan indeks yang muncul di konsol.

Rollback: deploy ulang v35c + rules v30. Data `rec*` tidak memengaruhi fitur lama.

## 4. Skema Firestore baru (semua tulis hanya via backend)
| Koleksi | Dokumen | Baca (Rules) |
|---|---|---|
| `recConfig/main` | open, closedMsg, contact, retentionDays, cooldownDays, rubric{threshold,criteria[]} | publik |
| `recJobs/{id}` | title, division, summary, responsibilities[], requirements[], selection[], status(draft/open/closed/archived), comp* (jenis, nominal/formula, mata uang, jadwal, dasar insentif, kelayakan, ketentuan, compConfirmed), interviewEnabled, test{…} | publik bila open/closed; admin semua |
| `recApps/{ref}` | data kandidat, status, history[], reviewers[], testStatus, testDeadline, decision, teamTitle, consent | admin |
| `recSecrets/{ref}` | hash kode akses, percobaan gagal | tak ada |
| `recLock/{e_hash|u_uid}` | kunci anti-ganda + masa tunggu | tak ada |
| `recRate/{ip}_{jam}` | penghitung laju | tak ada |
| `recQuestions/{id}` | soal + **kunci jawaban** | admin |
| `recAttempts/{ref}__{n}` | snapshot soal+kunci, jawaban, skor, status | admin |
| `recInterviews/{id}` | jadwal, interviewer, catatan internal, rating, feedback(+shared) | admin |
| `recProb/{ref}` | startAt, endAt, origEndAt, extensions[] | admin |
| `recTasks/{id}` | tugas mingguan, submission, review | admin |
| `recEvals/{ref}__{w1..w4|final|final_p…}` | evaluasi, snapshot rubrik, skor final | admin |
| `recComp/{ref}` | kesepakatan kompensasi + riwayat | admin |
| `recTeam/{ref}` | jabatan tim (terpisah dari `profiles.role`) | admin |
| `recAudit/{id}` | aksi, pelaku, role, waktu, detail (tanpa data pribadi) | admin |

Nomor referensi = ID dokumen `recApps` (`MSFX-xxxxxxx-xxxxxx`); bagian waktu dibalik agar daftar terbaru-dulu tanpa indeks komposit. Semua waktu = ms epoch dari jam server.

## 5. Perubahan Firestore Rules (v31)
Hanya menambah 15 `match`. Semua `allow write: if false`. Baca: `recConfig/main` + `recJobs` (open/closed) publik; sisanya `admin()`; `recSecrets/recLock/recRate` tertutup total. Kandidat **tidak** membaca Firestore langsung — data mereka melewati backend sehingga kunci jawaban, catatan interview, dan evaluasi internal tidak mungkin bocor lewat Rules.

## 6. Keputusan desain yang perlu Anda ketahui
- **Kandidat eksternal**: aplikasi memberi *nomor referensi + kode akses* (ditampilkan sekali; hanya hash yang disimpan). Email eksternal **tidak terverifikasi** karena proyek belum punya layanan email. Jika Anda ingin verifikasi email, itu butuh penyedia email (belum ada) atau meminta kandidat mendaftar akun MSFX biasa.
- **Kandidat internal**: wajib login; UID & email diambil server dari token (klaim klien diabaikan).
- **Anti-ganda**: satu aplikasi aktif per email (dinormalkan: huruf kecil, `+alias`, titik gmail) dan per akun; transaksi atomik. Setelah Rejected ada masa tunggu (`cooldownDays`, default 30). Accepted = terkunci permanen. Withdrawn = boleh melamar ulang.
- **Keamanan**: role dibaca server dari `profiles`. Keputusan final (Accepted/Rejected/Extended) hanya FOUNDER/ADMIN dan butuh evaluasi final; skor tidak otomatis menentukan; Accepted di bawah threshold butuh override + alasan. Posisi berbayar/insentif: Accepted ditolak sampai kesepakatan tertulis `agreed`.
- **Diterima ≠ role**: Accepted hanya mengisi `recTeam` + `recApps.teamTitle`. `profiles.role` tidak pernah diubah.
- **Probation**: hari ke-1 = tanggal mulai resmi (WIB), hari ke-30 = +29 hari, berakhir 23:59:59 WIB. Masa seleksi tidak dihitung. Final Review baru bisa dibuka setelah hari terakhir. Perpanjangan maks 30 hari dari akhir awal. Progres = 50% tugas + 50% waktu.
- **Notifikasi**: memakai FCM `pushTokens` yang sudah ada, payload generik. Hanya kandidat internal yang punya token; eksternal tidak dinotifikasi (melihat status di dashboard). Tidak ada email.
- **Anti-bot**: honeypot + pembatas laju 5 aplikasi/jam/IP (header Netlify) + kunci brute-force kode akses (8 gagal → kunci 15 menit). Tidak ada CAPTCHA.
- **Retensi**: `retentionDays` ditampilkan di privacy notice; penghapusan dilakukan manual oleh admin (tombol Hapus data pada aplikasi Rejected/Withdrawn, juga untuk permintaan hapus kandidat). Belum ada job otomatis.

## 7. Konfigurasi manual (ringkas)
Publish Rules → deploy Netlify → isi kontak/rubrik → lengkapi 4 lowongan + kompensasi → tambah soal → buka recruitment. Tidak ada secret/env baru.

## 8. Skenario uji Rules Playground (manual, wajib sebelum Publish)
1. Tanpa login: `get /recConfig/main` ✔, `list /recJobs` dengan filter `status in [open,closed]` ✔, `get /recJobs/{draft}` ✘, `get /recApps/x` ✘, `get /recQuestions/x` ✘, `get /recAudit/x` ✘.
2. Login MEMBER/VIP (verified): `get /recApps/x` ✘, `/recQuestions` ✘, `/recSecrets` ✘, semua `create/update/delete` pada `rec*` ✘.
3. Login ADMIN/FOUNDER: `get` pada `recApps/recQuestions/recAudit/recAttempts` ✔; semua `write` ✘ (hanya backend).
4. Pastikan koleksi lama (rooms, profiles, conversations, tcEvents, comp*, point*) berperilaku sama.
