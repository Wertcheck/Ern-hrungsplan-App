#!/usr/bin/env python3
"""Einheitliches Color Grading aller Rezeptbilder (Helligkeit, Kontrast, Weißabgleich, Sättigung, Randabdunklung).
Jedes Bild wird im Lab-Farbraum gemessen und auf dieselben Zielwerte zubewegt; Grenzen verhindern unnatürliche Farben.
common.save() ruft fit() für jedes neu gebaute Bild auf. Einzelaufruf nur für UNBEARBEITETE WebP-Paare (sonst doppelte Korrektur):
python3 scripts/images/grade.py <Ordner mit r-<id>.webp und r-<id>-t.webp>"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

L_MEAN, L_STD, CHROMA, WARM = 56., 21., 32., (1.5, 6.)   # gemeinsame Zielwerte; WARM = a/b der hellen, fast neutralen Flächen
M = np.array([[.4124564, .3575761, .1804375], [.2126729, .7151522, .0721750], [.0193339, .1191920, .9503041]]); WP = np.array([.95047, 1., 1.08883]); MI = np.linalg.inv(M)

def to_lab(im):
    c = np.asarray(im.convert('RGB'), dtype=np.float64) / 255; c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    x = c @ M.T / WP; f = np.where(x > .008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

def to_rgb(lab):
    fy = (lab[..., 0] + 16) / 116; f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], -1)
    x = np.where(f ** 3 > .008856, f ** 3, (f - 16 / 116) / 7.787) * WP; c = np.clip(x @ MI.T, 0, 1)
    c = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055); return Image.fromarray((np.clip(c, 0, 1) * 255 + .5).astype(np.uint8))

def vignette(h, w):
    y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]; return 1 - .2 * np.clip((x * x + y * y) / 2 - .18, 0, 1) ** 1.1

def shoulder(l, k=84., top=95.):
    """weiche Lichter: ab k gestaucht, nie heller als top"""
    return np.where(l > k, k + (top - k) * np.tanh((l - k) / (top - k)), l)

def stats(lab): return lab[..., 0].mean(), lab[..., 0].std(), np.hypot(lab[..., 1], lab[..., 2]).mean()

def fit(ref):
    """misst das Referenzbild und liefert die Bearbeitung (für Hero und Vorschaubild dieselbe)"""
    s = to_lab(ref.resize((240, 150), Image.LANCZOS)); l, c = s[..., 0], np.hypot(s[..., 1], s[..., 2])
    n = (l > np.percentile(l, 55)) & (c < 20)   # Teller, Tischtuch, Schale: daran lässt sich ein Farbstich erkennen
    cast = np.zeros(2)
    if n.mean() > .08: cast = np.clip((np.median(s[n][:, 1:], 0) - WARM) * .6, (-4, -5), (5, 7))   # Blaustich stark, Wärme nur vorsichtig ändern
    lo, hi = np.percentile(l, [.5, 99.5]); lo = min(lo, 10.); hi = max(hi, 82.)   # flaue Bilder nicht überziehen
    def tone(l, g, k, m):
        v = np.clip((l - lo) / (hi - lo), 0, 1.02) ** g * 94 + 3; v = np.clip(m + (v - m) * k, 0, 110)
        w = np.clip(l / 38, 0, 1); w = w * w * (3 - 2 * w); return shoulder(np.where(v > l, l + (v - l) * w, v))   # tiefe Schatten (Pfanne, dunkler Tisch) nicht grau aufhellen
    g, k, m = 1., 1., L_MEAN; vg = vignette(*l.shape)
    goal = L_MEAN + .25 * np.clip(np.mean(l) - L_MEAN, -16, 24)   # helle Teller dürfen etwas heller, dunkle Tische etwas dunkler bleiben
    for _ in range(14):   # Gamma für die Helligkeit, danach Kontrast um die Mitte
        v = tone(l, g, k, m) * vg; g = np.clip(g * (1 + (v.mean() - goal) / 90), .5, 1.6); k = np.clip(k * (L_STD / max(v.std(), 1)) ** .5, .82, 1.18)
    t = s.copy(); t[..., 0] = tone(l, g, k, m) * vg; t[..., 1:] -= cast * np.clip(l / 60, .3, 1)[..., None]
    sat = np.clip((CHROMA / max(stats(t)[2], 1)) ** .5, .84, 1.28)
    def apply(im):
        a = to_lab(im); l0 = a[..., 0]; o = a.copy(); o[..., 0] = tone(l0, g, k, m) * vignette(*l0.shape); o[..., 1:] -= cast * np.clip(l0 / 60, .3, 1)[..., None]
        ch = np.hypot(o[..., 1], o[..., 2]); new = ch * sat; new = np.where(new > 55, 55 + 27 * np.tanh((new - 55) / 27), new)   # grelle Farben sanft begrenzen
        o[..., 1:] *= (new / np.maximum(ch, 1e-6))[..., None]; return to_rgb(o)
    return apply

def main():
    from common import OUT, encode
    src = Path(sys.argv[1])
    for f in sorted(p for p in src.glob('r-*.webp') if not p.stem.endswith('-t')):
        hero = Image.open(f).convert('RGB'); g = fit(hero); encode(g(hero), g(Image.open(src / f'{f.stem}-t.webp').convert('RGB')), f.stem)
    print('fertig')

if __name__ == '__main__': main()
