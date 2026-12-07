#!/usr/bin/env python3
"""Erzeugt Launcher-Icons und Splash-Bilder der Android-App aus den vorhandenen PWA-Icons (reproduzierbar).
Aufruf: python3 scripts/android-assets.py   (benötigt Pillow)"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android/app/src/main/res"
ICON = Image.open(ROOT / "public/icon-512.png").convert("RGBA")
MASK = Image.open(ROOT / "public/icon-maskable-512.png").convert("RGBA")
CREAM = (246, 241, 230, 255)

# Legacy-Launcher-Icons (quadratisch + rund) je Dichte
for d, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    img = ICON.resize((px, px), Image.LANCZOS)
    img.save(RES / f"mipmap-{d}/ic_launcher.png")
    round_img = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    circle = Image.new("L", (px, px), 0)
    from PIL import ImageDraw
    ImageDraw.Draw(circle).ellipse((0, 0, px - 1, px - 1), fill=255)
    round_img.paste(img, (0, 0), circle)
    round_img.save(RES / f"mipmap-{d}/ic_launcher_round.png")
# Adaptive Icons: Vordergrund 108 dp (maskierbares Motiv mit Sicherheitszone)
for d, px in {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}.items():
    MASK.resize((px, px), Image.LANCZOS).save(RES / f"mipmap-{d}/ic_launcher_foreground.png")
# Splash: Creme-Hintergrund, Icon mittig (ca. 22 % der kürzeren Kante)
for f in sorted(RES.glob("drawable*/splash.png")):
    w, h = Image.open(f).size
    canvas = Image.new("RGBA", (w, h), CREAM)
    s = int(min(w, h) * 0.22)
    ic = ICON.resize((s, s), Image.LANCZOS)
    canvas.paste(ic, ((w - s) // 2, (h - s) // 2), ic)
    canvas.convert("RGB").save(f)
print("Android-Assets erzeugt")
