# Uji @MENTION chat room v48 (index.html ASLI di Chromium; Firestore = tiruan di memori; endpoint push = rute tiruan yang mencatat permintaan).
# Membuktikan sisi KLIEN: dropdown saat mengetik "@" (pencarian sebagian, banyak mention, nama kembar dibedakan lewat UID), UID tersimpan di pesan, UID tidak valid/akun nonaktif/nama berubah
# tampil aman, pesan lama (@kata) tetap tersorot, jalur cadangan bila Rules LAMA menolak field baru (DISIMULASIKAN lewat hook deny), notifikasi dalam-aplikasi dan permintaan push (kind room/mention).
# TIDAK membuktikan: Security Rules sebenarnya (lihat chat-rules.test.js, emulator = NOT TESTED), FCM sungguhan (lihat mention-push.test.js untuk sisi server dengan fetch tiruan), iPhone/WebView sungguhan.
# Jalankan: python3 tests/chat-mention.test.py      (SHOTS=1 → screenshot ke tests/chat/shots)      ONLY=pola → hanya fungsi t_<pola>
import os, sys, re, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'helpers'))
import chatfs as C
from chatfs import UID, NAMES
from playwright.sync_api import sync_playwright
env = C.Env(); ok = env.ok
ONLY = os.environ.get('ONLY', '')
DESK = dict(viewport={'width': 1280, 'height': 800}, is_mobile=False, has_touch=False)
def B(pw): return pw.chromium.launch(args=C.CHROME_ARGS)
def mk(b, who='me', seed=None, **kw):
    kw.setdefault('seed', seed if seed is not None else C.world()); return C.CP(env, b, UID[who], C.ROLES[who], C.NAMES[who], **kw)
def desk(b, who='me', seed=None, **kw):
    kw['ctx'] = dict(DESK, permissions=['microphone', 'camera']); return mk(b, who, seed, **kw)
def items(pg): return pg.eval_on_selector_all('#mdd .mo', 'e=>e.map(x=>({id:x.dataset.id,n:x.querySelector("b").textContent,s:x.querySelector("small").textContent,h:x.getBoundingClientRect().height}))')
def dd_open(pg): return pg.evaluate("()=>{const d=document.getElementById('mdd');return !d.hidden&&d.querySelectorAll('.mo').length>0}")
def typ(pg, text, wait=160): pg.fill('#in', text); pg.wait_for_timeout(wait)
def pick(p, uid): pg = p.pg; (pg.tap if p.w < 760 else pg.click)(f'#mdd .mo[data-id="{uid}"]'); pg.wait_for_timeout(120)
def newest(p, room='general', uid=None):
    d = [x for x in p.room_docs(room) if (uid or UID['me']) == x.get('uid')]; d.sort(key=lambda x: x['createdAt']['__ts']); return d[-1] if d else None
def send(p, wait=450): p.pg.click('#send') if p.w >= 760 else p.pg.tap('#send'); p.pg.wait_for_timeout(wait)
def notifs(p, uid): return [dict(id=k, **v) for k, v in p.pg.evaluate("u=>[...window.__FS.d.entries()].filter(([k])=>k.startsWith('notifications/'+u+'/items/')).map(([k,v])=>[k,JSON.parse(JSON.stringify(v,(kk,vv)=>vv&&vv.m!==undefined&&vv.toMillis?{__ts:vv.m}:vv))])", uid)]
def kinds(p): return [x['body'].get('kind') for x in p.pushes]
def act_reply(p, mid):
    pg = p.pg; pg.hover(f'[data-mid={mid}] .bub'); pg.wait_for_timeout(150); pg.click(f'[data-mid={mid}] [data-rp]'); pg.wait_for_timeout(150)

def t_dropdown(b):
    p = desk(b).room(); pg = p.pg
    typ(pg, '@')
    it = items(pg); names = [x['n'] for x in it]
    ok(dd_open(pg) and len(it) >= 4, f'ketik "@" → dropdown terbuka dengan daftar member ({names})')
    ok(NAMES['me'] not in names, 'diri sendiri tidak ditawarkan')
    ok(NAMES['off'] not in names, 'akun nonaktif (suspended) tidak ditawarkan')
    ok(len(it) <= 6, f'maksimal 6 item (tidak membocorkan seluruh daftar) {len(it)}')
    ok(all(x['s'] for x in it) and any('MEMBER' in x['s'].upper() or 'Member' in x['s'] for x in it) and any('Founder' in x['s'] or 'FOUNDER' in x['s'] for x in it), f'item: nama + peran ({[x["s"] for x in it][:3]})')
    ok(pg.evaluate("()=>!!document.querySelector('#mdd .mo .av, #mdd .mo img, #mdd .mo [class*=av]')"), 'item: foto/avatar tampil')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100); ok(not dd_open(pg), 'Escape menutup dropdown')
    typ(pg, '@ri'); it = items(pg)
    ok(len(it) == 2 and all(x['n'] == 'Rina Trader' for x in it), f'pencarian sebagian "@ri" → dua "Rina Trader" ({[x["n"] for x in it]})')
    ok(sorted(x['s'] for x in it)[0].endswith('@rina') or any('@rina' in x['s'] for x in it), f'nama kembar dibedakan lewat username {[x["s"] for x in it]}')
    typ(pg, '@trad'); ok({x['id'] for x in items(pg)} == {UID['rin'], UID['rn2']}, 'pencarian kata kedua nama ("@trad") menemukan Rina Trader')
    typ(pg, '@aldo f'); ok([x['n'] for x in items(pg)] == ['Aldo Founder'], 'nama dua kata dengan spasi masih dicari')
    typ(pg, '@zzzz'); ok(not dd_open(pg), 'tanpa hasil → dropdown tertutup (tidak ada daftar kosong)')
    typ(pg, 'surel a@b.com'); ok(not dd_open(pg), 'alamat email (tanpa spasi sebelum @) tidak memicu dropdown')
    typ(pg, 'halo @aldo'); ok(dd_open(pg), 'mention di tengah kalimat memicu dropdown')
    typ(pg, '@do'); ok(NAMES['off'] not in [x['n'] for x in items(pg)], 'cari nama akun nonaktif ("@do") → tetap tidak muncul')
    # papan ketik: panah + Enter memilih; Enter tidak mengirim pesan saat dropdown terbuka
    typ(pg, '@'); n0 = len(p.room_docs()); first = items(pg)[0]; second = items(pg)[1]
    pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(80); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
    ok(pg.input_value('#in') == f'@{second["n"]} ' and len(p.room_docs()) == n0 and not dd_open(pg), f'ArrowDown+Enter memilih item ke-2 tanpa mengirim pesan ({pg.input_value("#in")!r})')
    p.shot('chat-mention-desktop-dropdown'); typ(pg, '@'); p.shot('chat-mention-desktop-dropdown'); p.clean('dropdown'); p.close()

def t_send(b):
    p = desk(b).room(); pg = p.pg
    # satu mention, nama kembar: pilih "Rina Trader" ke-2 (rn2) → UID rn2 yang tersimpan, bukan rin
    typ(pg, '@ri'); pick(p, UID['rn2']); v = pg.input_value('#in')
    ok(v == '@Rina Trader ' and not dd_open(pg), f'memilih item mengisi "@Nama " dan menutup dropdown ({v!r})')
    ok(pg.evaluate("()=>{const t=document.getElementById('in');return t.selectionStart===t.value.length&&document.activeElement===t}"), 'kursor di akhir mention, fokus kembali ke input')
    pg.type('#in', 'cek setup ini'); send(p); d = newest(p)
    ok(d and d.get('mentions') == [UID['rn2']] and d.get('mnames') == ['Rina Trader'] and d['body'] == '@Rina Trader cek setup ini', f'UID & nama tersimpan: mentions={d and d.get("mentions")} mnames={d and d.get("mnames")}')
    ok(pg.input_value('#in') == '' and pg.evaluate("()=>document.getElementById('serr').textContent")  == '', 'input dikosongkan setelah kirim, tanpa pesan galat')
    r = pg.evaluate("id=>{const m=document.querySelector('[data-mid='+id+']');const a=m&&m.querySelector('.at[data-mu]');return a?{mu:a.dataset.mu,t:a.textContent,self:a.classList.contains('self'),role:a.getAttribute('role')}:null}", d['id'])
    ok(r and r['mu'] == UID['rn2'] and r['t'] == '@Rina Trader' and not r['self'] and r['role'] == 'button', f'pesan tampil dengan mention bergaya & tertaut ke UID rn2 {r}')
    # banyak mention
    typ(pg, '@aldo'); pick(p, UID['adm']); pg.type('#in', 'dan '); pg.type('#in', '@budi'); pg.wait_for_timeout(160); pick(p, UID['mod']); pg.type('#in', 'tolong cek'); send(p); d = newest(p)
    ok(d.get('mentions') == [UID['adm'], UID['mod']] and d.get('mnames') == ['Aldo Founder', 'Budi Moderator'], f'dua mention (urutan tampil) {d.get("mentions")}')
    # nama diketik lengkap & unik tanpa memilih dropdown → tetap dikenali (UID dari daftar member)
    typ(pg, 'Halo @Citra Admin terima kasih'); pg.keyboard.press('Escape'); send(p); d = newest(p)
    ok(d.get('mentions') == [UID['ad2']], f'nama unik yang diketik penuh dikenali ({d.get("mentions")})')
    # nama kembar diketik tanpa memilih → ambigu → TIDAK ada UID (tidak menebak)
    typ(pg, 'Hai @Rina Trader gimana'); pg.keyboard.press('Escape'); send(p); d = newest(p)
    ok('mentions' not in d and 'mnames' not in d and d['body'] == 'Hai @Rina Trader gimana', f'nama kembar tanpa pilihan → tidak ada mention UID ({d.get("mentions")})')
    # teks mention dihapus setelah memilih → UID tidak ikut
    typ(pg, '@aldo'); pick(p, UID['adm']); typ(pg, 'halo semua', 80); send(p); d = newest(p)
    ok('mentions' not in d and d['body'] == 'halo semua', 'mention yang teksnya dihapus tidak dikirim')
    # tidak boleh mention diri sendiri; mnames > 30 tidak mungkin; nama diubah → hanya yang persis
    typ(pg, '@Uji Member lagi'); pg.keyboard.press('Escape'); send(p); d = newest(p)
    ok('mentions' not in d, 'mention diri sendiri tidak disimpan')
    # tanpa mention → pesan biasa tetap sama persis dengan format lama (kompatibel)
    typ(pg, 'pesan biasa'); send(p); d = newest(p)
    ok(set(d.keys()) <= {'id', 'uid', 'name', 'body', 'likes', 'likeCount', 'createdAt'} and d['body'] == 'pesan biasa', f'pesan tanpa mention = bentuk dokumen lama {sorted(d.keys())}')
    # perilaku batas: maks 5 mention
    EX = ['uExtra00000000000000000001', 'uExtra00000000000000000011', 'uExtra00000000000000000021']
    ex = {'profiles/' + EX[i]: C.prof(f'Tambahan {i}', 'MEMBER', nameLower=f'tambahan {i}') for i in range(3)}
    q = desk(b, seed=C.world(ex)).room(); pg2 = q.pg
    for nm, uid in [('Aldo Founder', UID['adm']), ('Budi Moderator', UID['mod']), ('Citra Admin', UID['ad2']), ('Tambahan 0', EX[0]), ('Tambahan 1', EX[1]), ('Tambahan 2', EX[2])]:
        cur = pg2.input_value('#in'); pg2.fill('#in', cur + '@' + nm); pg2.wait_for_timeout(160)
        it = [x for x in items(pg2) if x['id'] == uid]
        if it: pick(q, uid)
        else: pg2.keyboard.press('Escape')
        pg2.type('#in', ' ')
    send(q); d = newest(q)
    ok(d and len(d.get('mentions', [])) == 5 and len(set(d['mentions'])) == 5, f'maksimal 5 mention unik per pesan ({len(d.get("mentions", [])) if d else None})')
    ok('Maksimal 5' in pg2.evaluate("()=>document.getElementById('cxt')?document.getElementById('cxt').textContent:''"), 'pengguna diberi tahu bila lebih dari 5')
    q.clean('send-limit'); q.close(); p.clean('send'); p.close()

def t_render(b):
    ex = {'rooms/general/messages/m13': C.msg(UID['rin'], NAMES['rin'], 'Cek @Citra Lama dan @Aldo Founder', 15, mentions=[UID['ad2'], UID['adm']], mnames=['Citra Lama', 'Aldo Founder']),
          'rooms/general/messages/m14': C.msg(UID['mod'], NAMES['mod'], 'XSS @<img src=x onerror=window.__x=1> dan @"onmouseover="window.__x=2 selesai', 10, mentions=[UID['adm'], UID['ad2']], mnames=['<img src=x onerror=window.__x=1>', '"onmouseover="window.__x=2'])}
    p = desk(b, seed=C.world(ex)).room(); pg = p.pg; pg.wait_for_timeout(500)
    q = lambda mid: pg.evaluate("mid=>[...document.querySelectorAll('[data-mid=\"'+mid+'\"] .tx .at')].map(a=>({t:a.textContent,mu:a.dataset.mu||'',cls:a.className,title:a.title||''}))", mid)
    r = q('m10'); ok(len(r) == 1 and r[0]['mu'] == UID['me'] and 'self' in r[0]['cls'] and r[0]['t'] == '@Uji Member', f'mention ke saya: tersorot + kelas self {r}')
    ok(pg.evaluate("()=>document.querySelector('[data-mid=m10] .bub').classList.contains('mtme')") and not pg.evaluate("()=>document.querySelector('[data-mid=m11] .bub').classList.contains('mtme')"), 'bubble yang menyebut saya ditandai (mtme); pesan lain tidak')
    r = q('m11'); ok(len(r) == 1 and r[0]['t'] == '@rina' and not r[0]['mu'], f'pesan LAMA (@kata tanpa UID) tetap tersorot tanpa tautan {r}')
    r = q('m12'); ok(len(r) == 2 and 'gone' in r[0]['cls'] and not r[0]['mu'] and r[0]['t'] == '@Doni Nonaktif' and r[0]['title'] == 'Akun tidak tersedia', f'UID akun nonaktif → ".gone", tidak bisa diketuk {r[0]}')
    ok(r[1]['t'] == '@Hantu' and not r[1]['mu'] and 'gone' not in r[1]['cls'], f'UID tidak valid ("bukan-uid!") diabaikan → penyorotan lama tanpa tautan {r[1]}')
    sz = pg.evaluate("()=>[...document.querySelectorAll('#feed .tx .at')].map(a=>{const r=a.getBoundingClientRect();return {t:a.textContent,w:Math.round(r.width),h:Math.round(r.height)}}).filter(x=>x.h>40||x.w<20)")
    ok(not sz, f'semua mention tampil sebagai teks sebaris (tidak ada yang pecah vertikal/tertimpa kelas global): {sz}')
    r = q('m13'); ok(len(r) == 2 and r[0]['mu'] == UID['ad2'] and r[0]['title'] == 'Nama sekarang: Citra Admin' and r[1]['mu'] == UID['adm'] and not r[1]['title'], f'nama berubah: tooltip nama sekarang; nama sama: tanpa tooltip {r}')
    r = q('m14'); ok(pg.evaluate("()=>window.__x") is None and pg.locator('#feed img[src="x"]').count() == 0 and pg.evaluate("()=>!document.querySelector('#feed [onmouseover],#feed [onerror]')"), f'nama bermuatan HTML/atribut tidak dieksekusi (XSS) {r}')
    ok(len(r) == 2 and r[0]['t'] == '@<img src=x onerror=window.__x=1>', 'nama berbahaya hanya tampil sebagai teks')
    # ketuk mention → profil sesuai UID
    pg.click('[data-mid=m13] .at[data-mu="%s"]' % UID['adm']); pg.wait_for_selector('#pm .pcard', timeout=4000)
    t = pg.inner_text('#pm .pcard'); ok('Aldo Founder' in t and 'bio-adm' in t, f'ketuk mention → profil Aldo Founder terbuka')
    pg.click('#pmx'); pg.wait_for_timeout(250)
    pg.focus('[data-mid=m13] .at[data-mu="%s"]' % UID['ad2']); pg.keyboard.press('Enter'); pg.wait_for_selector('#pm .pcard', timeout=4000)
    ok('Citra Admin' in pg.inner_text('#pm .pcard'), 'mention bisa dibuka dengan keyboard (Enter) → profil Citra Admin')
    pg.click('#pmx'); pg.wait_for_timeout(250)
    p.shot('chat-mention-desktop-render'); p.clean('render'); p.close()
    # mobile: mention tersorot, tidak melebar
    m = mk(b, seed=C.world(ex)).room(); pg = m.pg; pg.wait_for_timeout(400)
    ov = pg.evaluate("()=>({doc:document.documentElement.scrollWidth,iw:innerWidth,fs:document.getElementById('feed').scrollWidth,fc:document.getElementById('feed').clientWidth})")
    ok(ov['doc'] <= ov['iw'] and ov['fs'] <= ov['fc'] + 1, f'mobile: pesan bermention tanpa overflow horizontal {ov}')
    m.clean('render-mobile'); m.close()

def t_touch(b):
    p = mk(b).room(); pg = p.pg
    typ(pg, '@', 250); ok(dd_open(pg), 'layar sentuh: dropdown terbuka')
    box = pg.evaluate("()=>{const d=document.getElementById('mdd').getBoundingClientRect(),c=document.getElementById('crow').getBoundingClientRect(),vv=innerHeight;return {dt:d.top,db:d.bottom,ct:c.top,l:d.left,r:d.right,iw:innerWidth,vv}}")
    ok(box['db'] <= box['ct'] + 1 and box['dt'] >= 0 and box['l'] >= 0 and box['r'] <= box['iw'], f'dropdown tepat di atas composer & di dalam layar {box}')
    it = items(pg); ok(all(x['h'] >= 43.5 for x in it), f'target sentuh item >= 44px ({[round(x["h"]) for x in it]})')
    ok(pg.evaluate("()=>{const f=document.getElementById('feed').getBoundingClientRect(),d=document.getElementById('mdd').getBoundingClientRect();return d.top>=f.top-1}"), 'dropdown tidak keluar dari area chat')
    p.shot('chat-mention-mobile-dropdown')
    typ(pg, '@aldo'); pick(p, UID['adm']); pg.type('#in', 'cek'); send(p); d = newest(p)
    ok(d and d.get('mentions') == [UID['adm']], 'ketuk item (tap) memilih mention lalu terkirim dengan UID')
    p.clean('touch'); p.close()
    # layar kecil 320×568
    s = C.CP(env, b, UID['me'], 'MEMBER', NAMES['me'], ctx=dict(viewport={'width': 320, 'height': 568}, is_mobile=True, has_touch=True), seed=C.world()).room(); pg = s.pg
    typ(pg, '@', 250); bx = pg.evaluate("()=>{const d=document.getElementById('mdd').getBoundingClientRect();return {t:d.top,b:d.bottom,l:d.left,r:d.right,h:d.height,iw:innerWidth}}")
    ok(dd_open(pg) and bx['l'] >= 0 and bx['r'] <= bx['iw'] and bx['t'] >= 0 and bx['h'] <= 568 * 0.5, f'320×568: dropdown muat (tinggi {round(bx["h"])}px)')
    s.clean('touch-small'); s.close()

def t_remote(b):
    ex = {}
    for i in range(60): ex[f'profiles/uBulk{i:03d}00000000000000000'] = C.prof(f'Anggota {i:02d}', 'MEMBER', nameLower=f'anggota {i:02d}', lastSeen=C.ts(C.NOW - (3 + i) * 3600000))
    ex['profiles/uZulk0000000000000000099'] = C.prof('Zulkifli Remote', 'MEMBER', nameLower='zulkifli remote', username='zulk', lastSeen=C.ts(C.NOW - 90 * 86400000))
    p = desk(b, seed=C.world(ex)).room(); pg = p.pg
    typ(pg, '@'); it = items(pg); ok(len(it) <= 6, f'dengan 70 member: dropdown tetap maksimal 6 ({len(it)})')
    pg.evaluate("window.__FS.qlog=[]"); typ(pg, '@zulk', 900); it = items(pg)
    ok([x['id'] for x in it] == ['uZulk0000000000000000099'], f'member di luar 30 pertama ditemukan lewat pencarian awalan ({[x["n"] for x in it]})')
    ql = pg.evaluate("window.__FS.qlog"); pq = [x for x in ql if x['path'] == 'profiles' and any('nameLower' in w for w in x['where'])]
    ok(pq and all(x['limit'] and x['limit'] <= 8 for x in pq), f'pencarian jarak jauh dibatasi (where awalan + limit<=8): {pq[:1]}')
    ok(not any(x['path'].startswith('members_private') for x in ql), 'tidak membaca members_private (email) untuk mention')
    pick(p, 'uZulk0000000000000000099'); pg.type('#in', 'halo'); send(p); d = newest(p)
    ok(d and d.get('mentions') == ['uZulk0000000000000000099'] and d.get('mnames') == ['Zulkifli Remote'], 'mention member hasil pencarian jarak jauh terkirim dengan UID benar')
    p.clean('remote'); p.close()

def t_fallback(b):
    # Rules LAMA menolak field baru (mentions/mnames): DISIMULASIKAN dengan hook deny. Klien harus mengirim ulang tanpa field tsb. (bentuk lama @NamaTanpaSpasi) dan setelah 2 penolakan berhenti mencoba.
    p = desk(b).room(); pg = p.pg
    pg.evaluate("()=>{window.__att=[];window.__FS.deny=new Function('i',\"if(i.op==='create'&&i.path.startsWith('rooms/')&&i.data&&i.data.mentions){window.__att.push(i.path);return true}return false\")}")
    att = lambda: pg.evaluate("window.__att.length")
    typ(pg, '@aldo'); pick(p, UID['adm']); pg.type('#in', 'halo'); send(p, 600); d = newest(p)
    ok(d and 'mentions' not in d and d['body'] == '@AldoFounder halo' and att() == 1, f'ditolak sekali → terkirim ulang tanpa field baru, bentuk lama "{d and d["body"]}" (percobaan {att()})')
    ok(pg.evaluate("()=>document.getElementById('in').value")  == '' and not pg.evaluate("()=>document.getElementById('serr').textContent"), 'pengguna tidak melihat galat; input dikosongkan')
    nf = [x for x in notifs(p, UID['adm'])]; ok(len(nf) == 1 and nf[0]['kind'] == 'mention', f'notifikasi dalam-aplikasi tetap terkirim ke yang disebut ({len(nf)})')
    ok('mention' not in kinds(p), f'push kind=mention TIDAK dikirim saat jatuh ke bentuk lama (server butuh field mentions) {kinds(p)}')
    typ(pg, '@aldo'); pick(p, UID['adm']); pg.type('#in', 'dua'); send(p, 600); d = newest(p)
    ok(d and 'mentions' not in d and att() == 2, f'penolakan kedua → tetap terkirim (percobaan {att()})')
    typ(pg, '@aldo'); pick(p, UID['adm']); pg.type('#in', 'tiga'); send(p, 600); d = newest(p)
    ok(d and 'mentions' not in d and d['body'] == '@AldoFounder tiga' and att() == 2, f'setelah 2 penolakan fitur UID dimatikan untuk sesi (tidak mencoba lagi, percobaan tetap {att()})')
    # pesan tanpa mention tidak terdampak hook
    typ(pg, 'biasa saja'); send(p); d = newest(p); ok(d and d['body'] == 'biasa saja' and att() == 2, 'pesan tanpa mention tidak terpengaruh')
    # penolakan yang BUKAN karena mention (mis. room khusus admin) tetap tampil sebagai galat, dan tidak dianggap fallback
    pg.evaluate("()=>{window.__FS.deny=new Function('i',\"return i.op==='create'&&i.path.startsWith('rooms/')\")}")
    typ(pg, 'ditolak total'); send(p, 600)
    ok('gagal terkirim' in pg.inner_text('#serr') and 'permission-denied' in pg.inner_text('#serr') and pg.locator('#serr .lnk').count() == 1, f'penolakan umum → galat jelas + tombol "Coba lagi" ({pg.inner_text("#serr")!r})')
    ok(pg.input_value('#in') == 'ditolak total', 'teks tidak hilang saat gagal kirim')
    pg.evaluate("window.__FS.deny=null"); pg.click('#serr .lnk'); pg.wait_for_timeout(600); d = newest(p)
    ok(d and d['body'] == 'ditolak total' and pg.input_value('#in') == '', '"Coba lagi" mengirim pesan yang sama setelah pulih')
    p.clean('fallback'); p.close()

def t_notify(b):
    p = desk(b).room(); pg = p.pg
    typ(pg, '@aldo'); pick(p, UID['adm']); pg.type('#in', 'dan '); pg.type('#in', '@budi'); pg.wait_for_timeout(160); pick(p, UID['mod']); pg.type('#in', 'lihat ini'); send(p, 700); d = newest(p)
    ok(kinds(p) == ['room', 'mention'], f'dua permintaan push: room lalu mention {kinds(p)}')
    pm = [x for x in p.pushes if x['body'].get('kind') == 'mention']
    ok(pm and pm[0]['body'].get('room') == 'general' and pm[0]['body'].get('mid') == d['id'] and pm[0]['auth'] == 'Bearer TOKEN-' + UID['me'], f'push mention membawa room + id pesan; token milik pengirim {pm and pm[0]["body"]}')
    ok(pm and set(pm[0]['body'].keys()) <= {'setupId', 'kind', 'room', 'mid'}, 'badan push tidak membawa isi pesan/daftar penerima (server yang membaca & memvalidasi)')
    nf = {u: notifs(p, UID[u]) for u in ('adm', 'mod', 'rin', 'me', 'off')}
    ok(len(nf['adm']) == 1 and len(nf['mod']) == 1 and nf['adm'][0]['kind'] == 'mention' and nf['adm'][0]['mid'] == d['id'] and nf['adm'][0]['room'] == 'general' and nf['adm'][0]['from'] == UID['me'], f'notifikasi dalam-aplikasi: penerima = yang disebut (room+mid+pengirim) {nf["adm"] and nf["adm"][0]}')
    ok(not nf['rin'] and not nf['me'] and not nf['off'], 'tidak ada notifikasi untuk yang tidak disebut / diri sendiri / akun nonaktif')
    ok(nf['adm'][0]['text'].startswith('@Aldo Founder dan @Budi Moderator lihat ini'), 'cuplikan teks notifikasi berisi isi pesan')
    # tanpa duplikat: tidak ada notifikasi ganda untuk pesan yang sama
    ok(len([k for k in p.pushes if k['body'].get('kind') == 'mention']) == 1, 'satu push mention per pesan (tidak ganda)')
    # balasan + mention: penerima balasan yang juga disebut hanya mendapat SATU notifikasi (mention)
    n0 = len(p.pushes); act_reply(p, 'm06')   # m06 = pesan Aldo Founder (foto)
    typ(pg, '@aldo'); pick(p, UID['adm']); pg.type('#in', 'mantap'); send(p, 700); d2 = newest(p)
    ok(d2.get('replyTo') == 'm06' and d2.get('mentions') == [UID['adm']], 'balasan sekaligus mention tersimpan')
    ok(kinds(p)[n0:] == ['mention'], f'balasan (replyTo) tidak mengirim push room; hanya mention {kinds(p)[n0:]}')
    a = [x for x in notifs(p, UID['adm']) if x['mid'] == d2['id']]; ok(len(a) == 1 and a[0]['kind'] == 'mention', f'penerima balasan yang juga disebut → satu notifikasi bertipe mention ({[x["kind"] for x in a]})')
    # balasan ke orang lain + mention orang berbeda → dua penerima berbeda
    act_reply(p, 'm03')   # m03 = Rina Trader (rin)
    typ(pg, '@budi'); pick(p, UID['mod']); pg.type('#in', 'setuju'); send(p, 700); d3 = newest(p)
    a_rin = [x for x in notifs(p, UID['rin']) if x['mid'] == d3['id']]; a_mod = [x for x in notifs(p, UID['mod']) if x['mid'] == d3['id']]
    ok(len(a_rin) == 1 and a_rin[0]['kind'] == 'reply' and len(a_mod) == 1 and a_mod[0]['kind'] == 'mention', 'balasan → "reply" untuk yang dibalas; mention → "mention" untuk yang disebut')
    # pesan biasa: hanya push room
    n0 = len(p.pushes); typ(pg, 'tanpa mention'); send(p, 600); ok(kinds(p)[n0:] == ['room'], f'pesan tanpa mention → hanya push room {kinds(p)[n0:]}')
    # pengirim tidak mengirim FCM langsung dari klien & tidak ada kredensial di permintaan
    ok(not [u for u in p.reqs if 'fcm.googleapis.com' in u or 'fcm.googleapis' in u or 'oauth2.googleapis.com' in u], 'klien tidak memanggil FCM/OAuth Google secara langsung (push lewat fungsi server)')
    # Mention di room dengan masalah jaringan: push gagal (503) → dicoba ulang (maks 2x) tanpa memblokir pesan
    p.clean('notify'); p.close()
    q = desk(b, push_status=503).room(); pg = q.pg
    typ(pg, '@aldo'); pick(q, UID['adm']); pg.type('#in', 'tes ulang'); send(q, 300); ok(newest(q) is not None and pg.input_value('#in') == '', 'push gagal tidak menahan pengiriman pesan')
    pg.wait_for_timeout(3300); mc = [x for x in kinds(q) if x == 'mention']
    ok(len(mc) >= 2, f'push mention dicoba ulang saat server 5xx ({len(mc)} permintaan)')
    q.close()

def t_scope(b):
    # dropdown mention hanya di room diskusi biasa (bukan room AI/chart yang tidak memakai composer pesan)
    p = desk(b).room(); pg = p.pg
    ok(pg.evaluate("()=>!!document.getElementById('mdd')"), 'dropdown mention ada di composer room')
    typ(pg, '@aldo'); ok(dd_open(pg), 'room diskusi: dropdown aktif'); p.clean('scope'); p.close()
    q = desk(b).room('chart', 900); pg = q.pg
    pg.evaluate("()=>{const t=document.getElementById('in');t.value='@';t.dispatchEvent(new Event('input'))}"); pg.wait_for_timeout(250)
    ok(pg.evaluate("()=>document.getElementById('mdd').hidden"), 'room Chart: dropdown mention tidak muncul'); q.clean('scope-chart'); q.close()

with sync_playwright() as pw:
    b = B(pw)
    for name, fn in list(globals().items()):
        if name.startswith('t_') and (not ONLY or re.search(ONLY, name[2:])):
            print('==', name, flush=True); fn(b)
    b.close()
env.stop(); sys.exit(1 if env.summary() else 0)
