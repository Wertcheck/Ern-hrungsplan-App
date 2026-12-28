"""Gemeinsame Helfer der Rezeptbild-Skripte: Zuschnitt, WebP-Ausgabe, Manifeste lesen, Gesamtregister docs/ASSET_LICENSES.md."""
import datetime, json, re
from pathlib import Path
from PIL import Image
from grade import fit

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/img/recipes'
MANIFESTS = {'Wikimedia Commons': 'recipeImages.ts', 'Pexels': 'recipeImagesPexels.ts', 'Flickr (über Open Images)': 'recipeImagesFlickr.ts', 'Eigenes 3D-Bild': 'recipeImagesOwn.ts'}

def crop(im, w, h, fx=.5, fy=.5, zoom=1.):
    r = max(w / im.width, h / im.height) * zoom
    im = im.resize((round(im.width * r) + 1, round(im.height * r) + 1), Image.LANCZOS)
    x = round((im.width - w) * fx); y = round((im.height - h) * fy); return im.crop((x, y, x + w, y + h))

def encode(hero, thumb, rid):
    OUT.mkdir(parents=True, exist_ok=True)
    for q in (80, 74, 68, 62, 54):
        hero.save(OUT / f'{rid}.webp', 'WEBP', quality=q, method=6)
        if (OUT / f'{rid}.webp').stat().st_size <= 85_000: break
    thumb.save(OUT / f'{rid}-t.webp', 'WEBP', quality=76, method=6)

def save(im, rid, fx=.5, fy=.5, zoom=1.):
    """Hero 720x450 (höchstens 85 KB) und Vorschaubild 192x192, beide mit dem gemeinsamen Color Grading (grade.py)"""
    hero = crop(im, 720, 450, fx, fy, zoom); g = fit(hero); encode(g(hero), g(crop(im, 192, 192, fx, fy, zoom)), rid)

def read(name):
    p = ROOT / 'src/data' / name
    if not p.exists(): return {}
    t = p.read_text(encoding='utf-8'); m = re.search(r'Record<string, RecipeImage> = ', t); return json.loads(t[m.end():])

def write(name, const, entries, script):
    (ROOT / 'src/data' / name).write_text('\n'.join([f'// GENERIERT von scripts/images/{script} – nicht von Hand ändern.', "import type { RecipeImage } from './recipeImages'",
        f'export const {const}: Record<string, RecipeImage> = ' + json.dumps(entries, ensure_ascii=False, indent=1) + '\n']), encoding='utf-8')

def recipe_ids(): return set(re.findall(r"\['(r-[^']+)'", (ROOT / 'src/data/recipes.ts').read_text(encoding='utf-8')))

def other_ids(own):
    """Rezept-IDs aller anderen Manifeste (für: Datei nicht löschen, keine Doppelbelegung)"""
    return {i for n in MANIFESTS.values() if n != own for i in read(n)}

def register():
    rows, count, ids = [], {}, recipe_ids()
    for src, name in MANIFESTS.items():
        e = read(name); count[src] = len(e)
        for rid, v in e.items():
            who = f"[{v['author']}]({v['authorUrl']})" if v.get('authorUrl') else v['author']; lic = f"[{v['license']}]({v['licenseUrl']})" if v.get('licenseUrl') else v['license']
            rows.append(f"| {rid} | {src} | {v['match']} | {who} | {lic} | " + (f"[Seite]({v['page']}) | [Datei]({v['source']})" if v.get('page') else '– | `scripts/images/blender/`') + f" | {v['retrieved']} | {v['sha256']} |")
    covered = {r.split('|')[1].strip() for r in rows}
    md = ['# Asset-Lizenzen (Rezeptbilder)', '', '_Generiert von `scripts/images/common.py` – nicht von Hand ändern._', '', f'Stand: {datetime.date.today().isoformat()} · Bilder gesamt: {len(rows)} (' + ', '.join(f'{k} {v}' for k, v in count.items()) + f') · Rezepte: {len(ids)}', '',
          '## Regeln', '- Fotos nur mit kommerziell nutzbarer Lizenz: CC0/gemeinfrei, CC BY, CC BY-SA, Pexels License. Keine NC/ND-Lizenzen.', '- CC BY / CC BY-SA: Titel, Urheber, Lizenz, Quelle und Änderungshinweis stehen in der App unter dem Foto und unter Mehr → Bildnachweise.',
          '- Flickr-Fotos: Urheber, Titel, Quelle und Lizenz stammen aus dem Datensatz „Open Images“ (Stand 2018, dort als CC BY 2.0 geführt). Die Flickr-Seiten selbst waren aus der Entwicklungsumgebung nicht erreichbar; **vor einer Veröffentlichung einzeln prüfen**.',
          '- Eigene 3D-Bilder: vollständig prozedural in Blender gebaut, ohne fremde Modelle, Texturen oder Fotos; in der App als „Eigenes 3D-Bild“ gekennzeichnet.', '- Bearbeitung: Zuschnitt, Verkleinerung und einheitliche Farb-/Helligkeitsanpassung (`grade.py`; WebP, 720×450 und 192×192). SHA-256-Kurzsumme der verarbeiteten Quelldatei.', '',
          '## Bilder', '', '| Rezept-ID | Quelle | Passung | Urheber | Lizenz | Seite | Datei | Abruf | SHA-256 (16) |', '|---|---|---|---|---|---|---|---|---|', *sorted(rows), '', f'## Rezepte ohne Bild ({len(ids - covered)})', '', ', '.join(sorted(ids - covered)) or 'keine', '']
    (ROOT / 'docs/ASSET_LICENSES.md').write_text('\n'.join(md), encoding='utf-8'); print({**count, 'ohne Bild': len(ids - covered)})
