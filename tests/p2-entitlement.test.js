'use strict';
/**
 * UJI ENTITLEMENT & PENCABUTAN IZIN — MSFX Ecosystem Phase 2
 * ============================================================================
 * Ini suite yang membuktikan persyaratan pengujian TAHAP 8 butir 3–8:
 *
 *   3. Member tanpa izin mencoba membuka Terminal
 *   4. Member dengan izin mencoba membuka Terminal
 *   5. Role dicabut ketika sesi masih aktif      ← yang paling mudah dilewatkan
 *   6. Akun disabled
 *   7. Token kedaluwarsa atau berasal dari project yang salah
 *   8. Manipulasi role melalui browser dan request langsung
 *
 * Kriptografi nyata (lihat helpers/p2-harness.js). Yang ditiru hanya jaringan.
 *
 * Jalankan: node tests/p2/entitlement-revalidate.test.js
 */

const assert = require('node:assert/strict');
const H = require('./helpers/p2-harness');
const { FN, state, baseEnv, fresh, GET, bodyOf,
        communityToken, terminalToken, COMMUNITY_PROJECT, TERMINAL_PROJECT } = H;

const { test, section, finish } = H.makeRunner();

/** Panggil tp2-entitlement dengan sepasang token. */
async function callEnt(tTok, cTok, qs) {
  const mod = fresh(FN('tp2-entitlement.js'));
  if (mod._resetCacheForTests) mod._resetCacheForTests();
  return mod.handler(GET(tTok, cTok, qs));
}

/** Panggil tp2-entitlement TANPA mereset cache (untuk menguji cache 60 detik). */
let entMod = null;
async function callEntSameInstance(tTok, cTok) {
  if (!entMod) entMod = fresh(FN('tp2-entitlement.js'));
  return entMod.handler(GET(tTok, cTok));
}

/** Sesi jembatan yang sah: uid Terminal c_<cuid>, claim role dari bridge. */
const CUID = 'cuid-abc123';
const TUID = 'c_' + CUID;
const tTok = (role) => terminalToken({ sub: TUID, role: role || 'vip' });
const cTok = (over, opts) => communityToken({ sub: CUID, ...(over || {}) }, opts);

const allFalse = (features, label) => {
  for (const [f, v] of Object.entries(features)) {
    assert.equal(v, false, 'fitur ' + f + ' bocor (' + label + ')');
  }
};

(async function run() {
  console.log('\n====================================================================');
  console.log('UJI ENTITLEMENT & PENCABUTAN IZIN — Phase 2');
  console.log('====================================================================');

  H.installFetch();
  baseEnv();

  // ──────────────────────────────────────────────────────────────────────────
  section('A. MATRIKS ROLE-FEATURE LEWAT ENDPOINT (TAHAP 8 butir 3 & 4)');

  await test('MEMBER Community: NOL fitur, alasan dijelaskan (butir 3)', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'MEMBER', status: 'active' };
    const res = await callEnt(tTok('vip'), cTok());
    const b = bodyOf(res);
    assert.equal(b.revalidated, true);
    assert.equal(b.code, 'tier_too_low');
    assert.equal(b.communityRole, 'MEMBER');
    allFalse(b.features, 'MEMBER');
    assert.match(b.accessNote, /VIP|PRIORITY/i, 'pengguna diberi tahu tier yang dibutuhkan');
  });

  await test('matriks lengkap sesuai keputusan Founder (butir 4)', async () => {
    const cases = [
      // [role Community, role Terminal, market_data, ai_auto_signal, admin_panel]
      ['MODERATOR', 'premium',  true,  false, false],
      ['VIP',       'vip',      true,  true,  false],
      ['PRIORITY',  'priority', true,  true,  false],
      ['ANALYST',   'priority', true,  true,  false],
      ['ADMIN',     'admin',    true,  true,  true],
      ['FOUNDER',   'admin',    true,  true,  true],
    ];
    for (const [cRole, tRole, md, ai, ap] of cases) {
      baseEnv();
      state.profiles[CUID] = { role: cRole, status: 'active' };
      const res = await callEnt(tTok('vip'), cTok());
      const b = bodyOf(res);
      assert.equal(res.statusCode, 200, cRole + ': ' + res.body);
      assert.equal(b.role, tRole, cRole + ' → ' + tRole);
      assert.equal(b.roleSource, 'community', 'role wajib berasal dari Community');
      assert.equal(b.features.market_data, md, cRole + '.market_data');
      assert.equal(b.features.ai_auto_signal, ai, cRole + '.ai_auto_signal');
      assert.equal(b.features.admin_panel, ap, cRole + '.admin_panel');
      assert.equal(b.features.publish_research, ap, cRole + '.publish_research');
      assert.equal(b.features.manage_news_events, ap, cRole + '.manage_news_events');
    }
  });

  await test('PRIORITY mendapat setidaknya semua yang didapat VIP', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const vip = bodyOf(await callEnt(tTok('vip'), cTok())).features;
    baseEnv();
    state.profiles[CUID] = { role: 'PRIORITY', status: 'active' };
    const pri = bodyOf(await callEnt(tTok('priority'), cTok())).features;
    for (const [f, v] of Object.entries(vip)) {
      if (v) assert.equal(pri[f], true, 'PRIORITY kehilangan fitur VIP: ' + f);
    }
  });

  // ──────────────────────────────────────────────────────────────────────────
  section('B. PENCABUTAN IZIN SAAT SESI AKTIF (TAHAP 8 butir 5 & 6)');

  await test('role diturunkan VIP → MEMBER: fitur tertutup tanpa logout', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const token = tTok('vip');      // claim di token TETAP "vip" sepanjang tes
    const before = bodyOf(await callEnt(token, cTok()));
    assert.equal(before.features.ai_auto_signal, true, 'kondisi awal harus terbuka');

    // Founder menurunkan role di Community. Token Terminal TIDAK berubah.
    state.profiles[CUID] = { role: 'MEMBER', status: 'active' };
    const after = bodyOf(await callEnt(token, cTok()));
    assert.equal(after.code, 'tier_too_low');
    allFalse(after.features, 'setelah role diturunkan');
  });

  await test('akun dinonaktifkan (status != active): fitur tertutup (butir 6)', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const token = tTok('admin');
    assert.equal(bodyOf(await callEnt(token, cTok())).features.admin_panel, true);

    state.profiles[CUID] = { role: 'FOUNDER', status: 'banned' };
    const after = bodyOf(await callEnt(token, cTok()));
    assert.equal(after.code, 'inactive');
    allFalse(after.features, 'akun dinonaktifkan');
  });

  await test('profil Community dihapus saat sesi aktif → fitur tertutup', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const token = tTok('vip');
    assert.equal(bodyOf(await callEnt(token, cTok())).features.market_data, true);

    delete state.profiles[CUID];
    const after = bodyOf(await callEnt(token, cTok()));
    assert.equal(after.code, 'no_profile');
    allFalse(after.features, 'profil dihapus');
  });

  await test('cache validasi tidak lebih lama dari 60 detik (dilaporkan ke klien)', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const b = bodyOf(await callEnt(tTok('vip'), cTok()));
    assert.equal(b.revalidateSeconds, 60, 'jendela pencabutan maksimum harus 60 detik');
    assert.ok(b.revalidateSeconds <= 60, 'jendela tidak boleh melebihi 60 detik');
  });

  await test('cache menahan pembacaan berulang, tetapi tetap per pengguna', async () => {
    baseEnv();
    entMod = null;
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    state.calls = [];
    await callEntSameInstance(tTok('vip'), cTok());
    await callEntSameInstance(tTok('vip'), cTok());
    await callEntSameInstance(tTok('vip'), cTok());
    const profileReads = state.calls.filter((c) => c.kind === 'community_profile').length;
    assert.equal(profileReads, 1, 'profil seharusnya dibaca sekali lalu di-cache');
    entMod = null;
  });

  // ──────────────────────────────────────────────────────────────────────────
  section('C. TOKEN SALAH / KEDALUWARSA (TAHAP 8 butir 7)');

  await test('tanpa token Community → NOL fitur (fail closed), bukan pakai claim', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const b = bodyOf(await callEnt(tTok('admin'), null));
    assert.equal(b.code, 'community_token_required');
    assert.equal(b.needsCommunityToken, true);
    assert.equal(b.revalidated, false);
    allFalse(b.features, 'tanpa token Community');
  });

  await test('token Community kedaluwarsa → NOL fitur', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const now = Math.floor(Date.now() / 1000);
    const b = bodyOf(await callEnt(tTok('admin'), cTok({ iat: now - 7200, exp: now - 3600 })));
    assert.equal(b.code, 'community_token_invalid');
    assert.equal(b.communityTokenError, 'expired');
    allFalse(b.features, 'token kedaluwarsa');
  });

  await test('token Community dari project SALAH → NOL fitur, audience dilaporkan', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const wrong = terminalToken({ sub: CUID });   // aud = msfx-terminal-pro2
    const b = bodyOf(await callEnt(tTok('admin'), wrong));
    assert.equal(b.code, 'community_token_invalid');
    assert.equal(b.expectedAudience, COMMUNITY_PROJECT);
    allFalse(b.features, 'token project salah');
  });

  await test('token Community ditandatangani kunci lain → NOL fitur', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const b = bodyOf(await callEnt(tTok('admin'), cTok({}, { signWith: 'attacker' })));
    assert.equal(b.code, 'community_token_invalid');
    allFalse(b.features, 'tanda tangan palsu');
  });

  await test('alg:"none" pada token Community → NOL fitur', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const b = bodyOf(await callEnt(tTok('admin'), cTok({}, { alg: 'none' })));
    assert.equal(b.code, 'community_token_invalid');
    allFalse(b.features, 'alg none');
  });

  await test('email Community belum terverifikasi → NOL fitur', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const b = bodyOf(await callEnt(tTok('admin'), cTok({ email_verified: false })));
    assert.equal(b.code, 'email_unverified');
    allFalse(b.features, 'email belum terverifikasi');
  });

  await test('Rules Community menolak baca → NOL fitur (tidak gagal terbuka)', async () => {
    baseEnv();
    state.profiles[CUID] = 'DENIED';
    const b = bodyOf(await callEnt(tTok('admin'), cTok()));
    assert.equal(b.code, 'rules_denied');
    assert.equal(b.revalidated, false);
    allFalse(b.features, 'rules denied');
  });

  // ──────────────────────────────────────────────────────────────────────────
  section('D. MANIPULASI (TAHAP 8 butir 8)');

  await test('token Community milik ORANG LAIN ditolak (identity_mismatch)', async () => {
    baseEnv();
    // Penyerang punya sesi Terminal sah untuk dirinya (c_cuid-abc123) dan
    // mencoba menumpangkan token Community milik akun FOUNDER.
    state.profiles[CUID] = { role: 'MEMBER', status: 'active' };
    state.profiles['cuid-founder'] = { role: 'FOUNDER', status: 'active' };
    const otherToken = communityToken({ sub: 'cuid-founder' });
    const b = bodyOf(await callEnt(tTok('vip'), otherToken));
    assert.equal(b.code, 'identity_mismatch');
    allFalse(b.features, 'token orang lain');
  });

  await test('role di query string / header palsu tidak berpengaruh', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const mod = fresh(FN('tp2-entitlement.js'));
    const ev = GET(tTok('vip'), cTok(), { role: 'admin', premium: 'true', tier: 'admin' });
    ev.headers['x-role'] = 'admin';
    ev.headers['x-premium'] = 'true';
    const b = bodyOf(await mod.handler(ev));
    assert.equal(b.role, 'vip');
    assert.equal(b.features.admin_panel, false);
  });

  await test('claim role lebih tinggi di token Terminal tidak menaikkan fitur', async () => {
    baseEnv();
    // Skenario nyata: role diturunkan di Community, tapi token Terminal lama
    // masih membawa claim "admin" selama maksimal 1 jam.
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const b = bodyOf(await callEnt(tTok('admin'), cTok()));
    assert.equal(b.role, 'vip', 'role wajib dari Community, bukan dari claim');
    assert.equal(b.claimRole, 'admin', 'selisih dilaporkan transparan');
    assert.equal(b.claimStale, true);
    assert.equal(b.features.admin_panel, false, 'claim admin tidak membuka admin_panel');
  });

  await test('uid Terminal bukan akun jembatan → NOL fitur, walau token Community sah', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const legacy = terminalToken({ sub: 'A1b2C3legacyUid', role: 'admin' });
    const b = bodyOf(await callEnt(legacy, cTok()));
    assert.equal(b.code, 'legacy_terminal_account');
    allFalse(b.features, 'akun lama');
  });

  await test('tanpa token Terminal → 401 dari guard, tidak sampai ke perizinan', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'FOUNDER', status: 'active' };
    const res = await callEnt(null, cTok());
    assert.equal(res.statusCode, 401);
    assert.equal(bodyOf(res).features, undefined, 'daftar fitur tidak boleh bocor');
  });

  // ──────────────────────────────────────────────────────────────────────────
  section('E. KEJUJURAN LABEL & KEBOCORAN');

  await test('gate terbuka dilaporkan sebagai PERINGATAN, bukan label tier palsu', async () => {
    baseEnv();
    process.env.TERMINAL_OPEN_ACCESS = 'true';
    state.profiles[CUID] = { role: 'MODERATOR', status: 'active' };
    const b = bodyOf(await callEnt(tTok('premium'), cTok()));
    assert.equal(b.openAccess, true);
    assert.match(b.accessNote, /PERINGATAN/);
    assert.equal(b.role, 'premium', 'role hasil pemetaan dilaporkan apa adanya');
    assert.equal(b.features.admin_panel, false, 'akses terbuka bukan jalan masuk admin');
  });

  await test('akses terbuka tetap tidak membuka admin untuk non-admin', async () => {
    baseEnv();
    process.env.TERMINAL_OPEN_ACCESS = 'true';
    for (const cRole of ['MODERATOR', 'VIP', 'PRIORITY', 'ANALYST']) {
      state.profiles[CUID] = { role: cRole, status: 'active' };
      const b = bodyOf(await callEnt(tTok('vip'), cTok()));
      assert.equal(b.features.admin_panel, false, cRole + ' tidak boleh dapat admin_panel');
      assert.equal(b.features.publish_research, false, cRole);
      assert.equal(b.features.manage_news_events, false, cRole);
    }
  });

  await test('respons tidak memuat token apa pun maupun isi service account', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const t = tTok('vip'), c = cTok();
    const res = await callEnt(t, c);
    assert.ok(!res.body.includes(t), 'ID token Terminal bocor');
    assert.ok(!res.body.includes(c), 'ID token Community bocor');
    assert.ok(!res.body.includes('PRIVATE KEY'), 'private key bocor');
  });

  await test('kebijakan dikirim ke klien (transparan) tapi bukan sumber keputusan', async () => {
    baseEnv();
    state.profiles[CUID] = { role: 'VIP', status: 'active' };
    const b = bodyOf(await callEnt(tTok('vip'), cTok()));
    assert.equal(b.policy.ai_auto_signal, 'vip');
    assert.equal(b.policy.market_data, 'premium');
    assert.ok(Array.isArray(b.validRoles) && b.validRoles.includes('priority'));
  });

  // ──────────────────────────────────────────────────────────────────────────
  H.cleanup();
  finish('UJI ENTITLEMENT & PENCABUTAN IZIN');
})();
