# Uji PROBE TURN + aturan kapan boleh memaksa relay.
#
# Latar belakang (bug produksi 29 Okt): recover() memaksa iceTransportPolicy:"relay"
# pada percobaan ke-2 TANPA memeriksa apakah TURN benar-benar hidup. Relay-only itu
# PINTU SATU ARAH: kalau alokasi TURN gagal, peer itu tidak punya kandidat sama sekali
# dan macet di "Connecting" SELAMANYA — padahal jalur langsung mungkin masih bisa.
# Gejalanya persis seperti yang dilaporkan: sebagian peserta tersambung, sebagian
# berhenti di Connecting/Reconnecting, dan tidak ada satu pun yang berjalur relay.
#
# Jalankan: python3 tests/turn-probe.test.py
import os, sys, re, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'helpers'))
import chatfs as C
from playwright.sync_api import sync_playwright

env = C.Env(); ok = env.ok
IX = io.open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

def ambil_probe():
    """Ambil fungsi probeTurn APA ADANYA dari index.html — yang diuji harus kode
    yang benar-benar dikirim, bukan salinan di dalam tes."""
    i = IX.index('function probeTurn(')
    d = 0; j = i
    while j < len(IX):
        if IX[j] == '{': d += 1
        elif IX[j] == '}':
            d -= 1
            if d == 0: break
        j += 1
    src = IX[i:j + 1]
    assert len(src) > 300, 'probeTurn tidak terambil utuh'
    return src

# ---------------------------------------------------------- perilaku nyata
def t_probe_perilaku(pw):
    b = pw.chromium.launch(args=C.CHROME_ARGS)
    pg = b.new_context().new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.set_content("<!doctype html><meta charset=utf-8><body><script>%s</script></body>" % ambil_probe())
    pg.wait_for_function("typeof probeTurn === 'function'")

    # 1. tanpa server TURN sama sekali -> false, dan HARUS cepat (tidak menunggu timeout)
    r = pg.evaluate("""async()=>{const t0=performance.now();
        const ok=await probeTurn({iceServers:[{urls:'stun:stun.l.google.com:19302'}]},5000);
        return {ok, ms:performance.now()-t0};}""")
    ok(r['ok'] is False, f'STUN saja (tanpa TURN) -> false ({r["ok"]})')
    ok(r['ms'] < 1000, f'tidak menunggu timeout sia-sia saat jelas tak ada TURN ({round(r["ms"])}ms)')

    # 2. konfigurasi kosong / rusak -> false, tidak melempar
    for cfg in ['{}', '{iceServers:[]}', '{iceServers:null}', 'null']:
        v = pg.evaluate("c=>probeTurn(c,3000)", None if cfg == 'null' else pg.evaluate("()=>(%s)" % cfg))
        ok(v is False, f'konfigurasi {cfg} -> false tanpa melempar')

    # 3. server TURN PALSU (tidak akan pernah menjawab) -> false dalam batas waktu,
    #    bukan menggantung selamanya
    r2 = pg.evaluate("""async()=>{const t0=performance.now();
        const ok=await probeTurn({iceServers:[{urls:'turn:198.51.100.7:3478',username:'x',credential:'y'}]},2500);
        return {ok, ms:performance.now()-t0};}""")
    ok(r2['ok'] is False, f'TURN palsu -> false ({r2["ok"]})')
    ok(r2['ms'] < 6000, f'berhenti pada batas waktu, tidak menggantung ({round(r2["ms"])}ms)')

    # 4. dipanggil berkali-kali tidak menumpuk koneksi (tidak bocor)
    n = pg.evaluate("""async()=>{for(let i=0;i<5;i++) await probeTurn({iceServers:[{urls:'stun:stun.l.google.com:19302'}]},800);
        return 'selesai';}""")
    ok(n == 'selesai', '5x pemanggilan berturut-turut selesai tanpa menggantung')
    ok(errs == [], f'tanpa error halaman ({errs[:1]})')
    b.close()

# ---------------------------------------------------------- aturan di kode
def t_relay_hanya_kalau_turn_hidup():
    # [^)]* tidak bisa melewati "has(id)" — ambil sampai penanda yang pasti.
    m = re.search(r'if \(r\.n >= 1 &&(.*?)\) \{ c\.relay\.add\(id\)', IX, re.S)
    ok(m is not None, 'syarat pemaksaan relay ditemukan di recover()')
    syarat = m.group(1) if m else ''
    ok('c.turnOk === true' in syarat,
       f'relay HANYA dipaksa kalau TURN terbukti hidup (syarat: {syarat.strip()!r})')
    ok('c.turnOk = null' in IX, 'turnOk mulai dari null (belum tahu), bukan diasumsikan benar')
    ok('probeTurn(ice)' in IX, 'probe dijalankan sekali saat panggilan dimulai')

def t_probe_hanya_relay_only():
    src = ambil_probe()
    ok('iceTransportPolicy: "relay"' in src, 'probe memakai relay-only agar hanya kandidat relay yang terkumpul')
    ok('typ relay' in src, 'probe mencari kandidat bertipe relay')
    ok('createDataChannel' in src, 'probe membuat data channel supaya ICE benar-benar mulai mengumpulkan')
    ok('pc.close()' in src, 'koneksi probe selalu ditutup')
    ok(re.search(r'turns\?:', src) is not None, 'probe memeriksa dulu apakah ada URL turn:/turns:')

def t_pesan_jujur():
    ok('Relay TURN tidak bisa dipakai sekarang' in IX,
       'member diberi tahu saat TURN mati, bukan dibiarkan menebak')
    ok('Relay TURN sedang tidak bisa dipakai, jadi jalur langsung saja tidak cukup' in IX,
       'pesan menyerah membedakan "sudah lewat relay" dari "relay tidak tersedia"')
    ok('TURN TIDAK BISA DIPAKAI' in IX and 'alokasi relay GAGAL' in IX,
       'diagnostik melaporkan alokasi relay yang GAGAL, bukan sekadar jumlah server')
    ok('server relay terdaftar' in IX,
       'diagnostik tidak lagi menyebut server yang terdaftar sebagai "siap"')

def main():
    fns = [(n, f) for n, f in sorted(globals().items()) if n.startswith('t_') and callable(f)]
    with sync_playwright() as pw:
        for n, f in fns:
            try:
                f(pw) if f.__code__.co_argcount else f()
            except Exception as e:
                ok(False, f'{n} MELEMPAR: {type(e).__name__}: {str(e)[:240]}')
    env.stop()
    sys.exit(1 if env.summary() else 0)

if __name__ == '__main__':
    main()
