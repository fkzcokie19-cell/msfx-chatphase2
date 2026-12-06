# Pembuat screenshot dokumentasi CHAT v48 (BUKAN tes). Dihasilkan dari index.html ASLI di Chromium + Firestore TIRUAN + data FIKTIF (lihat tests/helpers/chatfs.py).
# Gambar ini = bukti tampilan di CHROMIUM (viewport ponsel/desktop), BUKAN tangkapan iPhone Safari/WebView/APK sungguhan dan BUKAN data produksi.
# Jalankan: python3 tests/chat/make-shots.py   → tests/chat/shots/*.png
import os, sys, re
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'helpers'))
os.environ['SHOTS'] = '1'
import chatfs as C
from chatfs import UID, NAMES
from playwright.sync_api import sync_playwright
OUT = os.path.join(HERE, 'shots'); os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT):
    if f.endswith('.png'): os.remove(os.path.join(OUT, f))
env = C.Env(); errs = []
MOB = dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2, permissions=['microphone', 'camera'])
SML = dict(viewport={'width': 320, 'height': 568}, is_mobile=True, has_touch=True, device_scale_factor=2, permissions=['microphone', 'camera'])
DSK = dict(viewport={'width': 1280, 'height': 800}, is_mobile=False, has_touch=False, device_scale_factor=1, permissions=['microphone', 'camera'])
def cp(b, kind, who='me', theme='dark', seed=None):
    ctx = {'mob': MOB, 'sml': SML, 'dsk': DSK}[kind]
    return C.CP(env, b, UID[who], C.ROLES[who], NAMES[who], ctx=dict(ctx), seed=seed or C.world(), theme=theme)
def snap(p, name):
    p.pg.wait_for_timeout(350); p.pg.screenshot(path=os.path.join(OUT, name + '.png')); errs.extend(p.errs + p.cons)
def tap(p, sel): (p.pg.click if p.w >= 760 else p.pg.tap)(sel)

with sync_playwright() as pw:
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    # 1) room: header ringkas, banner sematan, bubble (avatar+nama+badge+jam), pemisah tanggal, mention, foto, voice, balasan — gelap & terang, ponsel & desktop
    for kind in ('mob', 'dsk'):
        for th in ('dark', 'light'):
            p = cp(b, kind, theme=th).room('general', 900); snap(p, f'01-room-{kind}-{th}'); p.close()
    p = cp(b, 'sml').room('general', 900); snap(p, '01-room-320x568-dark'); p.close()
    # 2) banner sematan lebih dari satu (1/3) dan tombol Founder
    ex = {f'rooms/general/messages/p{i}': C.msg(UID['adm'], NAMES['adm'], t, 200 - i * 20, pinned=True) for i, t in enumerate(['Aturan room: tanpa sinyal berbayar.', 'Jadwal NFP malam ini 19:30 WIB.', 'Gunakan room Pamer Profit untuk hasil trading.'])}
    p = cp(b, 'mob', 'adm', seed=C.world(ex)).room('general', 900); snap(p, '02-pin-multi-mobile-founder'); p.close()
    p = cp(b, 'dsk', 'adm', seed=C.world(ex)).room('general', 900); p.pg.hover('[data-mid=m05] .bub'); snap(p, '02-pin-tools-desktop-founder'); p.close()
    # 3) mention: dropdown (ketik @), hasil pilihan, pesan terkirim
    for kind in ('mob', 'dsk'):
        for th in ('dark', 'light'):
            p = cp(b, kind, theme=th).room('general', 900); p.pg.fill('#in', '@ri'); p.pg.wait_for_timeout(300); snap(p, f'03-mention-dropdown-{kind}-{th}'); p.close()
    p = cp(b, 'mob').room('general', 900); p.pg.fill('#in', '@'); p.pg.wait_for_timeout(250); p.pg.tap(f'#mdd .mo[data-id="{UID["adm"]}"]'); p.pg.type('#in', 'tolong cek chart ini'); snap(p, '03-mention-selected-mobile'); p.close()
    # 4) composer: lampiran (menu), pratinjau foto + keterangan, input panjang
    p = cp(b, 'mob').room('general', 900); p.pg.tap('#att'); snap(p, '04-attach-menu-mobile'); p.close()
    import io
    from PIL import Image
    im = Image.new('RGB', (1200, 800)); px = im.load()
    for y in range(800):
        for x in range(1200): px[x, y] = (40 + x * 200 // 1200, 120 + y * 100 // 800, 90 + (x + y) * 80 // 2000)
    fp = os.path.join(OUT, '_tmp.jpg'); im.save(fp, 'JPEG', quality=88)
    p = cp(b, 'mob').room('general', 900); p.pg.set_input_files('#file', fp); p.pg.wait_for_selector('#pv #pvi[src^="data:image/jpeg"]'); p.pg.fill('#in', 'Setup XAUUSD H1 — tunggu retest area 2650'); snap(p, '04-image-preview-mobile'); p.close()
    p = cp(b, 'dsk').room('general', 900); p.pg.set_input_files('#file', fp); p.pg.wait_for_selector('#pv #pvi[src^="data:image/jpeg"]'); snap(p, '04-image-preview-desktop'); p.close(); os.remove(fp)
    p = cp(b, 'mob').room('general', 900); p.pg.fill('#in', 'Teks panjang untuk menguji input multi-baris. ' * 6); p.pg.dispatch_event('#in', 'input'); snap(p, '04-composer-long-mobile'); p.close()
    # 5) voice note: rekam → pratinjau
    p = cp(b, 'mob').room('general', 900); p.pg.tap('#vnb'); p.pg.wait_for_selector('#vrec:not([hidden])'); p.pg.wait_for_timeout(1800); snap(p, '05-voice-record-mobile')
    p.pg.tap('#vrs'); p.pg.wait_for_selector('#vprev:not([hidden])'); snap(p, '05-voice-preview-mobile'); p.close()
    p = cp(b, 'mob', theme='light').room('general', 900); p.pg.tap('#vnb'); p.pg.wait_for_selector('#vrec:not([hidden])'); p.pg.wait_for_timeout(1800); p.pg.tap('#vrs'); p.pg.wait_for_selector('#vprev:not([hidden])'); snap(p, '05-voice-preview-mobile-light'); p.close()
    # 6) chat pribadi (DM): composer lampiran kiri · input tengah · emoji · voice kanan
    cid = '_'.join(sorted([UID['me'], UID['adm']]))
    dm = C.world({'conversations/' + cid: {'members': sorted([UID['me'], UID['adm']]), 'lastText': 'Halo juga, sudah lihat setup tadi?', 'lastFrom': UID['adm'], 'lastType': 'text', 'lastAt': C.ts(C.NOW - 5 * C.MIN), 'createdAt': C.ts(C.NOW - 86400000), 'unread': {UID['me']: 0, UID['adm']: 0}, 'readAt': {}, 'deliveredAt': {}, 'typing': {}},
                  'conversations/%s/messages/d1' % cid: {'uid': UID['adm'], 'type': 'text', 'body': 'Halo juga, sudah lihat setup tadi?', 'createdAt': C.ts(C.NOW - 5 * C.MIN)}})
    for kind in ('mob', 'dsk'):
        p = cp(b, kind, seed=dm); p.pg.wait_for_timeout(600); tap(p, f'#dmlist [data-c="{cid}"]'); p.pg.wait_for_selector('#v-app.indm'); p.pg.wait_for_timeout(500); snap(p, f'06-dm-composer-{kind}'); p.close()
    b.close()
env.stop()
real = [e for e in errs if e]
print('screenshot:', len([f for f in os.listdir(OUT) if f.endswith('.png')]), 'berkas di', OUT, '| pageerror/console.error:', real[:3])
sys.exit(1 if real else 0)
