# SKEMA DATA v44 — MSFX GAME CENTER Tahap 5 (misi harian, achievement, dasbor resmi)

**Tidak ada koleksi Firestore baru.** Sebelum menulis kode, skema v43 diperiksa (`netlify/lib/gc-store.js`, `firestore.rules` blok `v43`). Semua data Tahap 5 ditaruh di
dokumen yang **sudah ada**, sebagai field **tambahan**. Dokumen lama tetap terbaca (field baru tidak ada = dianggap kosong), tidak ada migrasi, tidak ada field lama yang diubah artinya.
Koleksi lain di aplikasi (`pointWallets`, `pointLedger`, `redemptions`, toko, hadiah komunitas, chat, …) **tidak disentuh**.

Semua tulis ke koleksi `gc*` hanya dilakukan backend (`netlify/functions/game.js` + service account). Klien tidak membaca/menulis `gc*` langsung; dasbor membaca lewat
action `progress` / `results` / `board` / `claim` di `/.netlify/functions/game`.

## 1. `gcProgress/{uid}` — dokumen yang sama, field bertambah

| Field | Sejak | Isi |
|---|---|---|
| `uid`, `xp`, `lvl`, `upd` | v43 | XP total (GC), level, waktu ubah terakhir |
| `tot.{game}` = `{n, best, bs, last}` | v43 | jumlah main resmi, skor terbaik, `bs` = id sesi pemegang rekor (internal; tidak dikirim ke klien), waktu terakhir |
| `d` = `{k, xp, n:{game}}` | v43 | kuota XP **permainan** hari ini (`k` = hari WIB `YYYYMMDD`) — dibatasi 300 XP/hari |
| `wk` = `{k, xp}` | v43 | XP mingguan (`k` = `YYYY-Www`) |
| `recent[≤20]` = `{sid,g,s,xp,at,tr,voided?}` | v43 | 20 hasil resmi terakhir → sumber **riwayat** dasbor (tidak butuh indeks komposit) |
| **`d.bx`**, **`wk.bx`** | **v44** | XP **bonus** dari klaim hadiah pada hari/minggu itu. **Tidak** dihitung terhadap batas 300 XP/hari permainan. Papan XP harian/mingguan = `xp + bx`. |
| **`dm`** = `{k, g, q, r, m, cl:{idMisi: waktuKlaim}}` | **v44** | Penghitung misi **hari ini**. `k` = hari WIB; jika `k` ≠ hari ini seluruh `dm` dianggap kosong (reset 00:00 WIB otomatis, tanpa tugas terjadwal). `g`/`q`/`r`/`m` = penghitung Gold/Kuis/Rush/Market; `cl` = misi yang sudah diklaim. |
| **`c`** = `{p, gw, qok, qp, rf}` | **v44** | Penghitung achievement seumur akun: `p` game resmi selesai, `gw` ronde Gold menang, `qok` jawaban kuis benar, `qp` kuis sempurna, `rf` ronde Rush cepat (≥ 8 ketukan, rata-rata < 500 ms). |
| **`acl`** = `{idAchievement: waktuKlaim}` | **v44** | Achievement yang sudah diklaim. |

Aturan penulisan: seluruh dokumen ditulis ulang dalam satu transaksi dengan `Object.assign({}, prog, {...})` sehingga field yang tidak dikenal/lama **tidak hilang**.
Penghitung hanya bertambah di dalam transaksi `commitResult` (hasil **terverifikasi**), bersama skor/XP/ledger/papan. Hasil tidak terverifikasi tidak pernah menyentuh modul misi.

**Status "selesai" tidak pernah disimpan.** Selesai / bisa diklaim selalu dihitung ulang dari penghitung di atas (`netlify/lib/gc-quests.js`, fungsi murni). Satu-satunya flag tersimpan adalah klaim (`dm.cl`, `acl`).
`first_play` = maks(`c.p`, jumlah `tot.*.n`) dan `all_rounder` = jumlah game dengan `tot.*.n > 0` — jadi akun lama (sebelum v44) otomatis dikenali dari data v43.
Penghitung lain (`qok`, `qp`, `gw`, `rf`, `dm`) **mulai dari 0 saat v44 aktif**; riwayat lama tidak dihitung ulang (data v43 tidak menyimpan rincian yang diperlukan).

## 2. `gcXpLedger/{id}` — koleksi yang sama, ID baru (penjaga klaim ganda)

| Pola ID | Arti |
|---|---|
| `X{sid}` | XP hasil permainan (v43) |
| `V{sid}` | koreksi pembatalan admin (v43) |
| **`M{YYYYMMDD}_{uid}_{idMisi}`** | **v44** — klaim misi harian; satu per misi per hari WIB per akun |
| **`A_{uid}_{idAchievement}`** | **v44** — klaim achievement; satu per achievement seumur akun |

Dokumen: `{uid, delta, src:"mission:<id>"|"ach:<id>", ref, balance, at, note}`. Ditulis **create-only** (`exists:false`) di transaksi yang sama dengan pembaruan `gcProgress` (+XP, `bx`, tanda klaim) dan papan XP.
ID turunan (deterministik) = klaim ganda mustahil walau permintaan dikirim dua kali / paralel / dari dua tab: yang kedua menabrak dokumen yang sudah ada dan dijawab `dup:true` tanpa XP tambahan.
Awalan `M`/`A` tidak bentrok dengan `X`/`V`. Dokumen ledger tidak dibaca klien.

## 3. `gcBoards/{xp|gold|quiz|rush}` — tidak berubah bentuknya

Papan XP (day/week) kini menyimpan `xp + bx` (XP permainan + bonus klaim); papan `all` = XP total. Papan Gold/Kuis/Rush tetap skor terbaik (klaim tidak memengaruhi).
Respons `board` ke klien hanya `{rank, name, score, level?, me}` — tanpa UID, foto, email. (Dibuktikan oleh tes `gc-dashboard` bagian "data".)

## 4. Respons API yang ditambahkan (semua dihitung server)

| Action | Perubahan |
|---|---|
| `progress` | + `missions[]` `{id, game, name, desc, xp, target, value, done, claimed}`, `missionsResetAt`, `achievements[]` `{id, icon, name, desc, xp, target, value, done, claimed}`, `today.bonus`; `games` kini hanya `{n, best, last}` (tanpa `bs`). |
| `submit` | + `quests` `{missions:[…], achievements:[…]}` = yang **baru** selesai oleh hasil ini (hanya pada pemrosesan pertama, bukan `dup`). |
| **`claim`** `{kind:"mission"|"achievement", id}` | **baru.** Server menilai syarat dari penghitung tersimpan. Berhasil → `{kind,id,dup:false,claim:{xp,state:"claimed"},xp:{total,level}}`; sudah diklaim → `dup:true` (tanpa XP). Belum selesai → 409 `not_ready`; id/kind tak dikenal → 400 `bad_input`; `uid` kiriman klien ≠ token → 403. Laju: 12/menit/akun. |

Klien **tidak pernah** mengirim skor, XP, UID, atau status "selesai". Isi permintaan klaim hanya `{action, kind, id}`.

## 5. Daftar misi & achievement (didefinisikan di server, `gc-quests.js`)

| Misi harian | Syarat (dihitung server dari hasil terverifikasi) | Hadiah |
|---|---|---|
| `d_gold` | 1 ronde Gold Hunter terverifikasi | 20 XP |
| `d_quiz` | 3 jawaban benar di Trading Quiz (kumulatif hari itu) | 30 XP |
| `d_rush` | 1 ronde Reaction Rush dengan skor ≥ 100 | 25 XP |
| `d_mkt` | 1 keputusan Market Challenge sebelum waktu habis | 15 XP |

| Achievement | Syarat | Hadiah |
|---|---|---|
| `first_play` | 1 game resmi | 20 XP |
| `quiz_master` | 10 jawaban kuis benar | 50 XP |
| `perfect_quiz` | kuis 10/10 | 40 XP |
| `gold_champ` | menang 3 ronde Gold | 40 XP |
| `speedster` | 3 ronde Rush cepat (≥ 8 ketukan, rata-rata < 0,5 dtk) | 40 XP |
| `all_rounder` | keempat game dimainkan secara resmi | 60 XP |

Hadiah **hanya XP Game Center**. Tidak ada MSFX Points, voucher, atau hadiah Store/komunitas (dibuktikan tes: dompet `pointWallets` tidak berubah oleh klaim).

## 6. Biaya Firestore (diukur pada Firestore tiruan yang menghitung operasi; angka produksi bisa berbeda)

| Peristiwa | Baca | Tulis |
|---|---|---|
| Submit terverifikasi (Market, XP > 0), termasuk penghitung misi | 3 | 5 (1 commit) |
| `progress` (cache instance 10 dtk) | 1 / 0 bila cache hangat | 0 |
| `results` (daftar, dari `recent`) | 0–1 | 0 |
| `board` (cache 20 dtk) | 1 | 0 |
| `claim` berhasil | 3 | 3 (progres, ledger, papan) |
| `claim` ulang (dup) | 2 | 0 |
| `claim` belum selesai (409) | 2 | 0 |

Membuka dasbor = 3 permintaan (`progress`, `results`, `board`) ≈ ≤ 2 baca Firestore, 0 tulis.
