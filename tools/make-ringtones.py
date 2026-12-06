#!/usr/bin/env python3
"""Membuat 5 berkas ringtone MSFX dari nol (sintesis), bukan mengambil audio orang.

Semua nada disusun sendiri di sini, jadi tidak ada masalah hak cipta maupun lisensi.
Keluarannya .mp3 mono 44.1 kHz — format yang didukung iOS Safari maupun Android WebView.

Jalankan ulang:  python3 tools/make-ringtones.py
"""
import numpy as np, subprocess, os, sys

SR = 44100
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ringtones")

def t(dur): return np.linspace(0, dur, int(SR * dur), endpoint=False)

def env(n, a=0.01, d=0.1, s=0.6, r=0.3, sus=0.5):
    """Amplop ADSR sederhana; mencegah bunyi 'klik' di awal & akhir nada."""
    A, D, S, R = int(SR*a), int(SR*d), int(SR*sus), int(SR*r)
    e = np.concatenate([
        np.linspace(0, 1, max(A, 1)),
        np.linspace(1, s, max(D, 1)),
        np.full(max(S, 1), s),
        np.linspace(s, 0, max(R, 1))])
    return np.interp(np.linspace(0, len(e), n), np.arange(len(e)), e)

def bell(f, dur, amp=1.0, ratio=2.0, idx=3.0, decay=4.0):
    """Lonceng FM: pembawa + pemodulasi, meluruh — dasar nada 'premium'."""
    x = t(dur); d = np.exp(-decay * x / max(dur, .001))
    mod = np.sin(2*np.pi*f*ratio*x) * idx * d
    return amp * np.sin(2*np.pi*f*x + mod) * d

def pluck(f, dur, amp=1.0):
    x = t(dur); d = np.exp(-7*x/max(dur,.001))
    y = np.sin(2*np.pi*f*x) + .4*np.sin(4*np.pi*f*x) + .18*np.sin(6*np.pi*f*x)
    return amp * y * d

def saw(f, dur, amp=1.0, n=10):
    x = t(dur); y = np.zeros_like(x)
    for k in range(1, n+1): y += ((-1)**(k+1)) * np.sin(2*np.pi*f*k*x) / k
    return amp * y * (2/np.pi)

def place(buf, sig, at):
    i = int(at*SR); j = min(len(buf), i+len(sig))
    if i < len(buf): buf[i:j] += sig[:j-i]

def norm(y, peak=0.89):
    m = np.max(np.abs(y))
    return y*(peak/m) if m > 0 else y

def fadeends(y, ms=12):
    n = int(SR*ms/1000)
    if len(y) > 2*n:
        y[:n] *= np.linspace(0,1,n); y[-n:] *= np.linspace(1,0,n)
    return y

# ---- nada (Hz) ----
N = {"C4":261.63,"D4":293.66,"E4":329.63,"F4":349.23,"G4":392.00,"A4":440.00,"B4":493.88,
     "C5":523.25,"D5":587.33,"E5":659.25,"F5":698.46,"G5":783.99,"A5":880.00,"C6":1046.50,
     "E3":164.81,"A3":220.00,"C3":130.81,"G3":196.00}

def signature_gold(dur=4.0):
    """Arpeggio lonceng hangat yang naik + kilau — kesan mewah."""
    y = np.zeros(int(SR*dur))
    seq = [("A4",0.00),("C5",0.18),("E5",0.36),("A5",0.54),("G5",0.90),("E5",1.08)]
    for nm, at in seq: place(y, bell(N[nm], 1.6, .55, 2.0, 2.6, 3.4), at)
    place(y, bell(N["A5"], 2.2, .42, 3.0, 1.8, 2.0), 1.45)
    place(y, bell(N["C6"], 1.8, .22, 4.0, 1.2, 2.4), 1.60)
    place(y, bell(N["A3"], 2.6, .30, 1.0, 1.0, 1.6), 0.00)   # dasar hangat
    return y

def cyber_pulse(dur=4.0):
    """Denyut elektronik bertempo, difilter lembut."""
    y = np.zeros(int(SR*dur))
    pat = [0,.25,.5,.875,1.25,1.5,1.75,2.125,2.5,2.75,3.0,3.375]
    notes = ["A4","A4","E5","A4","C5","A4","E5","G5","A4","A4","E5","C5"]
    for nm, at in zip(notes, pat):
        s = saw(N[nm], .20, .30, 8) * env(int(SR*.20), .004, .05, .35, .10, .05)
        place(y, s, at)
    for at in np.arange(0, dur, .5):                       # dasar denyut
        place(y, saw(N["A3"], .24, .26, 6) * env(int(SR*.24), .003, .07, .3, .12, .04), at)
    return y

def cinematic(dur=4.5):
    """Dengung rendah + kuint naik, menegang lalu mendarat."""
    y = np.zeros(int(SR*dur))
    x = t(dur)
    drone = (.22*np.sin(2*np.pi*N["C3"]*x) + .14*np.sin(2*np.pi*N["G3"]*x)) * np.minimum(1, x/1.8)
    y += drone * np.exp(-0.25*x)
    sw = t(2.2); f0, f1 = 220.0, 660.0
    ph = 2*np.pi*(f0*sw + (f1-f0)*sw**2/(2*2.2))
    place(y, .20*np.sin(ph)*env(len(sw), .5, .4, .8, .8, .5), 0.8)
    for nm, a in [("C5",2.9),("G5",2.9),("E5",3.05)]:
        place(y, bell(N[nm], 1.5, .40, 2.0, 2.2, 2.2), a)
    place(y, bell(N["C3"], 1.6, .34, 1.0, 1.4, 3.0), 2.88)   # hentakan
    return y

def digital_ring(dur=4.0):
    """Petikan digital bersih, pola rapi dan modern."""
    y = np.zeros(int(SR*dur))
    seq = [("E5",0),("G5",.14),("C6",.28),("G5",.42),
           ("E5",.9),("G5",1.04),("C6",1.18),("G5",1.32),
           ("D5",1.9),("F5",2.04),("A5",2.18),("F5",2.32),
           ("E5",2.8),("G5",2.94),("C6",3.08)]
    for nm, at in seq: place(y, pluck(N[nm], .42, .34), at)
    for at in (0,.9,1.9,2.8): place(y, pluck(N["A3"], .5, .22), at)
    return y

def classic_ring(dur=4.0):
    """Dering telepon klasik: dua nada berpadu, pola dering-dering."""
    y = np.zeros(int(SR*dur))
    def burst(ln):
        x = t(ln)
        tone = .5*np.sin(2*np.pi*440*x) + .5*np.sin(2*np.pi*480*x)
        trem = .5*(1+np.sin(2*np.pi*20*x))*.5+.5
        return .55 * tone * trem * env(len(x), .01, .03, .95, .04, ln-.08)
    for at in (0.0, 0.75, 2.0, 2.75): place(y, burst(0.62), at)
    return y

RING = [("msfx-signature-gold", signature_gold), ("msfx-cyber-pulse", cyber_pulse),
        ("msfx-cinematic", cinematic), ("msfx-digital-ring", digital_ring),
        ("msfx-classic-ring", classic_ring)]

def main():
    os.makedirs(OUT, exist_ok=True)
    for name, fn in RING:
        y = fadeends(norm(fn().astype(np.float64)))
        pcm = (np.clip(y, -1, 1) * 32767).astype("<i2").tobytes()
        mp3 = os.path.join(OUT, name + ".mp3")
        p = subprocess.run(["ffmpeg","-y","-loglevel","error","-f","s16le","-ar",str(SR),"-ac","1",
                            "-i","pipe:0","-codec:a","libmp3lame","-b:a","96k", mp3],
                           input=pcm, capture_output=True)
        if p.returncode != 0:
            print("GAGAL", name, p.stderr.decode()[:200]); sys.exit(1)
        print(f"  {name}.mp3  {os.path.getsize(mp3)//1024} KB  {len(y)/SR:.1f} dtk")

if __name__ == "__main__":
    main()
