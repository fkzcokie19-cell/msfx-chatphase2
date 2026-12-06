# DATA SCHEMA v48 — Chat room (perubahan skema: HANYA tambahan opsional, kompatibel mundur)

Tidak ada koleksi baru, tidak ada migrasi massal, tidak ada penghapusan data. Dokumen lama tetap valid tanpa diubah.

## `rooms/{room}/messages/{id}` (room obrolan)
Field lama (tidak berubah): `uid, name, body, img?, voice?, dur?, replyTo?, replyName?, createdAt, likes[], likeCount, tag?, reactions?, editedAt?, pinned?`

| Field | Tipe | Status | Keterangan |
|---|---|---|---|
| `mentions` | list<string> | **BARU, opsional** | UID Firebase Auth yang disebut (1–5, unik, bukan pengirim). Hanya ditulis bila Rules usulan v48 terpasang. |
| `mnames` | list<string> | **BARU, opsional** | Nama tampilan paralel dengan `mentions` (1–30 huruf). Harus sama dengan `profiles/{uid}.name` saat pesan dibuat. Teks di `body` tetap `@Nama` (dasar penyorotan). |
| `pinned` | bool | sudah ada sejak sebelum v48 | Disematkan atau tidak. v48 membaca maks 10 sematan terbaru per room untuk banner. Usulan Rules: hanya FOUNDER/ADMIN yang boleh mengubah, nilai harus boolean. |

Pesan tanpa `mentions`/`mnames` (semua pesan lama) tetap tampil dengan penyorotan `@kata` lama. Bila Rules lama menolak field baru, klien v48 mengirim ulang tanpa field tersebut dan menulis mention dalam bentuk lama `@NamaTanpaSpasi`.

## Notifikasi dalam-aplikasi `notifications/{uid}/items/{id}` (tidak berubah bentuknya)
`kind` = `reply` | `mention` (nilai `mention` sudah ada); `from, fromName, room, mid, text, read, createdAt`. v48: satu notifikasi per penerima per pesan (mention menimpa reply).

## Push (Netlify Function `push.js`) — permintaan klien
`POST /.netlify/functions/push` `{kind:"mention", room, mid}` (+ header `Authorization: Bearer <ID token>`). Penerima, isi, dan pengirim DIBACA SERVER dari database; badan permintaan tidak memuat daftar penerima/teks. Log anti-duplikat `alertLogs/mention_{room}_{mid}`. Preferensi per perangkat: `pushTokens/{token}.prefs.mention` (0 = mati) dan `prefs.push`.

## Indeks Firestore
Tidak ada indeks komposit baru: `where("pinned","==",true)+limit` (satu field), pencarian awalan `nameLower`/`username` (`>=`,`<=` satu field + limit 8), muat pesan lama `orderBy(createdAt desc)+startAfter+endAt+limit` (satu field).

## Data profil yang dipakai
`profiles/{uid}`: `name, nameLower, username, photo, role, status, lastSeen`. `nameLower` diisi otomatis saat member login (kode lama); member lama yang belum login sejak itu hanya ditemukan oleh pencarian mention bila termasuk 30 member terbaru aktif atau lewat `username`.

## Rollback skema
Tidak ada yang perlu dikembalikan: klien v47.1 mengabaikan `mentions`/`mnames` (hanya menyorot `@kata`), dan `pinned` sudah dikenal. Memasang kembali Rules v44 tidak menghapus pesan berisi `mentions` (aturan baca tidak berubah; `hasOnly` hanya berlaku saat membuat pesan baru).
