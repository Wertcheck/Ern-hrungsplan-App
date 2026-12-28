#!/usr/bin/env python3
"""Erzeugt Launcher-Icons und Splash-Bilder der Android-App aus den Icons von scripts/make-icons.cjs (reproduzierbar).
Aufruf: node scripts/make-icons.cjs && python3 scripts/android-assets.py   (benötigt Pillow)"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android/app/src/main/res"
ICON = Image.open(ROOT / "public/icon-512.png").convert("RGBA")
MASK = Image.open(ROOT / "public/icon-maskable-512.png").convert("RGBA")
LOGO = Image.open(ROOT / "scripts/icon/logo-1024.png").convert("RGBA")   # nur die Blätter, transparent
DARK = (11, 11, 12, 255)   # --color-cream (#0b0b0c)


def centered(size, share):
    """Blätter mittig auf transparenter Fläche; share = Anteil der kürzeren Kante."""
    w, h = size
    s = int(min(w, h) * share)
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    canvas.alpha_composite(LOGO.resize((s, s), Image.LANCZOS), ((w - s) // 2, (h - s) // 2))
    return canvas


# Legacy-Launcher-Icons (quadratisch + rund) je Dichte
for d, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    ICON.resize((px, px), Image.LANCZOS).save(RES / f"mipmap-{d}/ic_launcher.png")
    big = px * 4
    circle = Image.new("L", (big, big), 0)
    ImageDraw.Draw(circle).ellipse((0, 0, big - 1, big - 1), fill=255)
    round_img = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    round_img.paste(MASK.resize((px, px), Image.LANCZOS), (0, 0), circle.resize((px, px), Image.LANCZOS))
    round_img.save(RES / f"mipmap-{d}/ic_launcher_round.png")
# Adaptive Icons: Vordergrund 108 dp, Blätter innerhalb der Sicherheitszone (Kreis 66 dp); Hintergrund = drawable/ic_launcher_background.xml
for d, px in {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}.items():
    centered((px, px), 0.40).save(RES / f"mipmap-{d}/ic_launcher_foreground.png")
# Splash: dunkler App-Hintergrund, Blätter mittig
for f in sorted(RES.glob("drawable*/splash.png")):
    size = Image.open(f).size
    canvas = Image.new("RGBA", size, DARK)
    canvas.alpha_composite(centered(size, 0.24))
    canvas.convert("RGB").save(f)
print("Android-Assets erzeugt")
