# CATATAN BACKUP — index.BASELINE-original.html

File di folder ini adalah **file asli MSFX_Terminal_Pro2_FIX.html** milik Anda,
disimpan untuk keperluan rollback.

## Satu perubahan yang disengaja

API key Finnhub yang pernah terekspos **telah diganti dengan placeholder** di
file backup ini:

```
sebelum : const FINNHUB_KEY = "d8vv4e1r…hrm558g";
sesudah : const FINNHUB_KEY = "ROTATED_SEE_docs_KEY_ROTATION_md";
```

Jumlah kemunculan yang diganti: **1**

| | SHA-256 |
|---|---|
| File asli apa adanya | `5c7d4f89e5a6f5b6a0b6efdedc2eef95cb138969dd9b4dfdc99162a4877964b9` |
| File di folder ini | `7c0ca42ff4831a51761b359142082b9c6de99256626f84baadd26e412397e2ac` |

### Kenapa diganti

Paket ini ikut dibagikan (ZIP, kemungkinan repository). Menyertakan API key
yang masih aktif di dalamnya berarti menyebarkannya lebih jauh. Direktif audit
secara khusus meminta folder `backup/` ikut diperiksa.

### Kenapa ini TIDAK membuat key lama aman

**Key itu tetap harus dirotasi.** Key tersebut sudah pernah disajikan ke setiap
pengunjung terminal lewat `index.html` publik — menghapusnya dari file mana pun
**tidak mencabutnya**. Key itu masih aktif sampai Anda mencabutnya di dashboard
Finnhub. Lihat `docs/KEY_ROTATION.md` §1.

### Dampak ke rollback

Rollback tetap berfungsi penuh: struktur, modul, desain, dan seluruh logika
file asli tidak berubah sama sekali — hanya nilai key yang diganti.

Setelah rollback, modul crypto dan berita akan gagal karena placeholder bukan
key yang sah. Itu **justru perilaku yang benar**: kalau Anda sudah merotasi key
(dan memang harus), key lama pun sudah tidak berfungsi. Isi key baru di tempat
itu kalau Anda benar-benar perlu menjalankan versi lama — tapi perlu diingat,
versi lama menaruh key di dalam HTML publik, yang persis masalah yang
diperbaiki di v2.1.

### Kalau Anda butuh file asli byte-per-byte

File asli ada pada Anda (yang diunggah ke sesi ini). Kalau diperlukan untuk
perbandingan forensik, cocokkan dengan SHA-256 "file asli apa adanya" di atas.
