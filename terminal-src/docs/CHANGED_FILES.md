# DAFTAR FILE YANG BERUBAH — v2.2.0 → v2.3.0

Memenuhi direktif §12 butir 3.

---

## 1. Kode aplikasi

### `index.html` (17.195 → 17.980 baris)

| Bagian | Perubahan | Alasan |
|---|---|---|
| `timeframeBias()` | Ditulis ulang: `computeRegimeForSymbol()` menggantikan `seededOffset()`; tambah `insufficient`, `sampleCount`, `direction` | **F-1** — bias multi-timeframe dikarang, dan ia menggerbangi seluruh AI Signal |
| `tfRowHtml()` | Membedakan SELARAS / CAMPURAN / BELUM CUKUP DATA; tooltip jumlah sampel | "Belum cukup data" bukan kesimpulan analisis |
| `renderAISignalWeekChart()` | Ditulis ulang memakai `AI_PERF_LOG_KEY` | **F-2** — win rate karangan dibaca sebagai rekam jejak |
| `layerSmartMoney()` | Fallback jadi skor netral + `unavailable` | **N-3** — skor karangan masuk Confluence Engine |
| Panel Currency Strength (markup) | 6 baris hardcode diganti wadah `#csRows` + `#csMethodNote` | **F-3** |
| `computeCurrencyStrength()`, `renderCurrencyStrength()`, `csChgOf()` | **Baru** — hitung dari EUR/USD, GBP/USD, USD/JPY | **F-3** |
| `xauZones` (const) | **Dihapus**, diganti `xauZonesLive()` dari `lqDetectZones()` | **F-4** — level karangan yang mengirim notifikasi |
| `checkZoneAlerts()` | Memakai zona live; tanpa data cukup → tidak ada alert | **F-4** |
| `renderXauZonePanels()` | **Baru** — mengisi 10 sel zona | **N-1** — `–` permanen |
| `renderAutoSignalFeed()` | Kartu diperkaya: status data, timestamp, alasan teknikal, invalidasi, R:R; menolak simbol `offline`; pesan kosong membedakan 3 sebab | Direktif §5 |
| `autoSigSparkState`, `autoSigSparkSweep()` | **Baru** — spark hanya untuk sinyal baru | Direktif §5 ("animasi tidak boleh memalsukan sinyal baru") |
| `goPage()` | `signals` → + `renderAutoSignalFeed()`; `smartmoney` → + `renderXauZonePanels()` | **N-2** — panel tersangkut "Memuat…" |
| Blok Lunar 3D: `LM`, `lmBuildTexture()`, `lmGeomFor()`, `lmLightFor()`, `lmPrepare()`, `lmRenderInto()`, `lmSpinNow()`, `lmFrame()`, `lmStart()`, `lmStop()` | **Baru** (±200 baris) | Direktif §7 |
| `renderLunarHero()` | Memanggil renderer 3D; `lcPhaseSub` jadi informatif | Direktif §7, **N-4** |
| `updateLunarMiniWidget()` | Berhenti menimpa `#dwLunarEmoji` dengan `textContent` (menghapus canvas) | Direktif §7 |
| `loadEntitlement()` | Menyimpan `openAccess`, `effectiveRole`, `accessNote` | Direktif §2 |
| `applyPremiumUI()` | Label jujur: `AKSES TERBUKA`, kartu role tetap role asli | Direktif §2 ("hapus status premium palsu") |
| Markup hero Lunar & widget dashboard | `<canvas>` + emoji fallback `display:none` | Direktif §7 |
| CSS | `.lunar-moon-stage/-3d/-mini`, `.sig-spark` (+`::after` sweep), `.sig-data-chip`, media query ponsel & `prefers-reduced-motion` | Direktif §5, §7, §8 |

### `netlify/functions/_lib/entitlements.js`

Tambah `OPEN_ACCESS_TIER`, `ADMIN_ONLY_FEATURES`, `openAccessEnabled()`,
`effectiveRole()`. `grantsFor()` memakai role efektif **kecuali** fitur
admin-only yang tetap diukur dengan role asli.

### `netlify/functions/entitlement.js`

Respons menambah `openAccess`, `effectiveRole`, `openAccessTier`,
`adminOnlyFeatures`, `accessNote`. Field `role` tetap role **asli**.

---

## 2. Tes

| File | Perubahan |
|---|---|
| `tests/unit/bigscan.js` | **BARU** — pemindai struktural (handler hilang, elemen yatim, endpoint hilang, `Math.random` di jalur data, **nilai karangan deterministik**, error fetch hilang, penanda placeholder, guard function) |
| `tests/unit/role-auth.js` | 42 → 51 kasus. Kebijakan lama tetap diuji dengan `TERMINAL_OPEN_ACCESS=false`; bagian A2 baru menguji **batas** mode terbuka |
| `tests/integration/browser.js` | 33 → 53 kasus. §2b ditulis ulang; §5c, §5d, §5e, §7b baru; tes placeholder diperketat |
| `tests/integration/server.js` | Mock `/entitlement` memakai `_lib/entitlements.js` asli, bukan salinan kebijakan sendiri |

---

## 3. Dokumentasi

| File | Status |
|---|---|
| `docs/BIGSCAN.md` | **BARU** — laporan BIG SCAN + akar masalah + temuan yang ternyata bukan cacat |
| `docs/ACCESS_CHANGES.md` | **BARU** — catatan perubahan akses untuk integrasi Community (direktif §2) |
| `docs/TEST_RESULTS.md` | Ditulis ulang — PASS/FAIL/BLOCKED v2.3.0 |
| `docs/MODULE_STATUS.md` | Diperbarui — status per modul |
| `docs/LIMITATIONS.md` | Ditambah batasan baru (L-20…L-24) |
| `docs/BLOCKERS.md` | Diperbarui |
| `CHANGELOG.md` | Entri v2.3.0 |
| `docs/test-logs/bigscan.json` | **BARU** — keluaran mesin pemindai |

---

## 4. Yang TIDAK disentuh

Dicatat karena direktif melarangnya secara eksplisit:

- `firestore.rules` — **tidak diubah sama sekali** pada rilis ini.
- `firebase.json`, `firestore.indexes.json`, `netlify.toml` — tidak diubah.
- Model data, koleksi Firestore, role di database, custom claim — tidak disentuh.
- Apa pun yang berkaitan dengan **MSFX Private Chat Community** — tidak disentuh.
- `tools/reset/` — tidak dijalankan; masih menunggu persetujuan pemilik.
- War Room — dipertahankan utuh (8 kasus ujinya tetap lulus).

---

# RONDE 2 — v2.3.0 → v2.4.0

## 1. `index.html` (17.980 → 18.454 baris)

| Bagian | Perubahan | Temuan |
|---|---|---|
| `renderTVChart()` | Ditulis ulang: `onerror`, timeout muat, timeout render, 4 keadaan status, tombol Coba lagi. Tambah `tvSetStatus()`, `tvPlaceholder()`, `tvHasRendered()`, `tvClearTimers()` | C-1 |
| Markup halaman Charts | Tambah `#tvChartStatus`; `height:560px` inline dipindah ke CSS | C-1, C-3 |
| `panelToken()`, `panelTokenIsCurrent()`, `msfxPanelSeqMap()` | **Baru** — penjaga urutan request | C-2 |
| `renderVolumeProfile()`, `renderVwapAnalysis()`, `renderStructureScanner()` | Penjaga urutan setelah `await`; `vpLoading`/`vwapLoading` yang tak pernah dibaca dihapus | C-2 |
| `renderResearchDesk()`, `renderLunarHistorical()` | Penjaga urutan | C-2 |
| `INSTRUMENT_LABEL`, `instLabel()` | **Baru**; 12 titik `${sym}USD` diganti | S-2 |
| `renderAll()` — heatGridTs | Umur data, bukan jam render | S-1 |
| `symStatusMeta()` | **Baru** — status per simbol untuk kartu/sel/KPI | S-3 |
| `renderAll()` — kartu & heatmap | `data-status`, kelas peredup, penanda terlihat | S-3 |
| Markup KPI Fundamental | Id per kartu; angka lama & delta naratif dihapus | S-4 |
| `updateFundamentalKPIs()` | Berbasis id (bukan `kpis[0..5]`), + status per instrumen | S-4 |
| `goPage()` | `fundamental` → + `updateFundamentalKPIs()` | S-4 |
| `updateSmartMoneyZones()`, `SMC_ZONE_OFFSETS`, `SMC_SINGLE_OFFSETS` | **Dihapus** | I-1 |
| `renderSmartMoneyBias()` | Memanggil `renderXauZonePanels()` | I-1 |
| `LIQUIDITY_LEVELS_OFFSETS` | **Dihapus** | I-2 |
| `renderLiquidityMapPanel()` | Ditulis ulang memakai `lqDetectZones()` | I-2 |
| Faktor `liquidity` Confluence Engine | Memakai `xauZonesLive()`; `null` saat sampel kurang | I-2 |
| Gold Pressure — Liquidity Pressure | Memakai `xauZonesLive()`; `null` saat sampel kurang | I-2 |
| `renderAutoSignalFeed()` | Keterangan metode SL/TP; label "kekuatan sinyal x/100" | I-3, A-1 |
| `CONF_DISCLOSURE` | **Baru** — keterangan metode & status kalibrasi | A-1 |
| Pesan Telegram AI Auto Signal | Ditulis ulang: skala kekuatan, sanggahan "BUKAN peluang profit", metode SL/TP, status data | A-1 |
| CSS | `.tv-status-row`, `#tvChartStatus`, `#tvChartWidget` + media query, `.tv-placeholder`, `.mkt-status`, `.kpi.is-offline/.is-delayed`, `.heat-cell.is-*`, `.filter-tabs` scroll | C-1, C-3, S-3, R-1 |

## 2. Tes

| File | Perubahan |
|---|---|
| `tests/integration/browser.js` | 53 → **71 kasus**. Bagian baru: 5f, 5g, 6b, 7c |
| `tests/unit/bigscan.js` | Aturan baru `level-offset-tetap` |

## 3. Dokumentasi

| File | Status |
|---|---|
| `docs/BIGSCAN-RONDE2.md` | **BARU** |
| `docs/TEST_RESULTS.md` | Ditulis ulang untuk v2.4.0 |
| `docs/CHANGED_FILES.md` | Bagian ronde 2 ini |
| `CHANGELOG.md` | Entri v2.4.0 |

## 4. Yang TIDAK disentuh pada ronde 2

- `firestore.rules` — **tidak diubah sama sekali**
- `netlify/functions/**` — tidak diubah
- `firebase.json`, `firestore.indexes.json`, `netlify.toml` — tidak diubah
- Konfigurasi Firebase project, role di database, custom claim — tidak disentuh
- Mode akses terbuka — tetap `TERMINAL_OPEN_ACCESS` default aktif, tidak diubah
- MSFX Private Chat Community — tidak disentuh, tidak diintegrasikan
