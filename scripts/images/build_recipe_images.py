#!/usr/bin/env python3
"""Baut die lizenzierten Rezeptfotos aus scripts/images/selection.json.

Je Auswahl: Metadaten + Lizenz von Wikimedia Commons (API), Lizenz gegen Allowlist prüfen (nur kommerziell nutzbare Lizenzen),
Bild laden (900-px-Vorschau), auf 720x450 (16:10) und 192x192 zuschneiden, als WebP speichern, SHA-256 der geladenen 900-px-Vorschau festhalten.
Platzhalter-Urheber ("Unknown author", "Miscellaneous contributor" …) werden abgelehnt; verwaiste Bilddateien ohne Auswahl werden gelöscht.
Schreibt: public/img/recipes/<id>.webp, <id>-t.webp, src/data/recipeImages.ts, docs/BILDNACHWEISE.md.
Aufruf: python3 scripts/images/build_recipe_images.py   (braucht Netz zu commons.wikimedia.org / upload.wikimedia.org und Pillow)
Keine Bilder ohne bestandene Lizenzprüfung: Einträge mit nicht erlaubter Lizenz brechen den Lauf ab.
"""
import hashlib, io, json, re, sys, time, urllib.parse, urllib.request, urllib.error, datetime
from pathlib import Path
from PIL import Image
from common import other_ids, register

ROOT = Path(__file__).resolve().parents[2]
UA = 'RecipeImageLicenseCheck/1.0 (nutrition-app dev; license audit)'
# Erlaubt: kommerzielle Nutzung ausdrücklich zulässig. NC/ND sowie unbekannte Lizenzen sind ausgeschlossen.
LICENSES = {
    'cc0': ('CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/', False),
    'pd': ('Public Domain', 'https://creativecommons.org/publicdomain/mark/1.0/', False),
    'public domain': ('Public Domain', 'https://creativecommons.org/publicdomain/mark/1.0/', False),
    'cc pdm 1.0': ('Public Domain Mark 1.0', 'https://creativecommons.org/publicdomain/mark/1.0/', False),
    'cc by 2.0': ('CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/', True),
    'cc by 2.5': ('CC BY 2.5', 'https://creativecommons.org/licenses/by/2.5/', True),
    'cc by 3.0': ('CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/', True),
    'cc by 4.0': ('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', True),
    'cc by-sa 2.0': ('CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0/', True),
    'cc by-sa 2.5': ('CC BY-SA 2.5', 'https://creativecommons.org/licenses/by-sa/2.5/', True),
    'cc by-sa 3.0': ('CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/', True),
    'cc by-sa 4.0': ('CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', True),
}

PLACEHOLDER = re.compile(r'unknown|miscellaneous|anonymous|various|not specified|unbekannt|see source|^\W*$', re.I)

def get(url, binary=False, tries=12):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60) as r:
                data = r.read()
            return data if binary else json.loads(data)
        except urllib.error.HTTPError as e:
            time.sleep(int(e.headers.get('retry-after', '5') or 5) + 4 + 3 * i)
        except Exception:
            time.sleep(8 * (i + 1))
    raise SystemExit(f'Abruf fehlgeschlagen: {url[:120]}')

def crop(im, w, h, fx=0.5, fy=0.5):
    r = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    x = round((im.width - w) * fx); y = round((im.height - h) * fy)
    return im.crop((x, y, x + w, y + h))

def main():
    sel = json.loads((ROOT / 'scripts/images/selection.json').read_text(encoding='utf-8'))
    # Inkrementell: bereits gebaute Einträge mit gleicher Datei bleiben unverändert (spart Abrufe bei Commons)
    prev = {}
    mp = ROOT / 'src/data/recipeImages.ts'
    if mp.exists() and '= {' in mp.read_text(encoding='utf-8'):
        txt = mp.read_text(encoding='utf-8'); body = txt[txt.index('RECIPE_IMAGES: Record<string, RecipeImage> = ') + len('RECIPE_IMAGES: Record<string, RecipeImage> = '):].strip()
        prev = json.loads(body)
    keep = {s['recipeId'] for s in sel if prev.get(s['recipeId'], {}).get('title') == s['title'] and (ROOT / f"public/img/recipes/{s['recipeId']}.webp").exists()}
    todo = [s for s in sel if s['recipeId'] not in keep]
    titles = sorted({s['title'] for s in todo})
    meta = {}
    for i in range(0, len(titles), 40):
        p = urllib.parse.urlencode({'action': 'query', 'format': 'json', 'titles': '|'.join(titles[i:i + 40]), 'prop': 'imageinfo', 'iiprop': 'url|size|mime|sha1|extmetadata', 'iiurlwidth': 900,
                                    'iiextmetadatafilter': 'LicenseShortName|Artist|Credit|ImageDescription|AttributionRequired|Restrictions'})
        d = get('https://commons.wikimedia.org/w/api.php?' + p)
        norm = {n['to']: n['from'] for n in d['query'].get('normalized', [])}
        for pg in d['query']['pages'].values():
            meta[norm.get(pg['title'], pg['title'])] = pg
            meta[pg['title']] = pg
        time.sleep(4)
    out, rows = {r: {**prev[r], 'match': next(x['match'] for x in sel if x['recipeId'] == r), 'alt': next(x['alt'] for x in sel if x['recipeId'] == r)} for r in keep}, []
    outdir = ROOT / 'public/img/recipes'; outdir.mkdir(parents=True, exist_ok=True)
    for s in todo:
        pg = meta.get(s['title'])
        if not pg or 'imageinfo' not in pg: raise SystemExit(f"Datei nicht gefunden: {s['title']}")
        ii = pg['imageinfo'][0]; m = ii['extmetadata']
        lic = m.get('LicenseShortName', {}).get('value', '').strip()
        if lic.lower() not in LICENSES: raise SystemExit(f"Lizenz nicht erlaubt/unbekannt für {s['title']}: {lic!r}")
        if m.get('Restrictions', {}).get('value'): raise SystemExit(f"Einschränkungen (Marken/Persönlichkeitsrechte o. Ä.) bei {s['title']}: {m['Restrictions']['value']}")
        name, url, attr = LICENSES[lic.lower()]
        artist = re.sub(r'\s+', ' ', re.sub('<[^>]+>', '', m.get('Artist', {}).get('value', ''))).strip()
        import html as _h; artist = _h.unescape(artist)
        if PLACEHOLDER.search(artist): raise SystemExit(f"Urheber ist ein Platzhalter ({artist!r}) – nicht verwendbar: {s['title']}")
        raw = get(ii['thumburl'], binary=True)
        im = Image.open(io.BytesIO(raw)).convert('RGB')
        if im.width < 640: raise SystemExit(f"Bild zu klein: {s['title']}")
        fx, fy = s.get('focus', [0.5, 0.5])
        rid = s['recipeId']
        hero = crop(im, 720, 450, fx, fy)
        for q in (78, 72, 66, 60):   # Größenbudget: Hero <= 85 KB
            hero.save(outdir / f'{rid}.webp', 'WEBP', quality=q, method=6)
            if (outdir / f'{rid}.webp').stat().st_size <= 85_000: break
        crop(im, 192, 192, fx, fy).save(outdir / f'{rid}-t.webp', 'WEBP', quality=76, method=6)
        out[rid] = dict(title=s['title'], page=ii['descriptionurl'], source=ii['url'].split('?')[0], author=artist, license=name, licenseUrl=url,
                        attribution=attr, match=s['match'], alt=s['alt'], sha256=hashlib.sha256(raw).hexdigest()[:16], retrieved=datetime.date.today().isoformat())
        time.sleep(3)
    px = ROOT / 'src/data/recipeImagesPexels.ts'   # Pexels-Bilder gehören dem Intake-Skript (ingest_pexels.py) und werden hier nicht gelöscht
    pex = set(re.findall(r'^ "(r-[^"]+)": \{', px.read_text(encoding='utf-8'), re.M)) if px.exists() else set()
    pex |= other_ids('recipeImages.ts')   # ebenso Flickr- und eigene Bilder
    for f in outdir.glob('*.webp'):
        if re.sub(r'-t$', '', f.stem) not in out and re.sub(r'-t$', '', f.stem) not in pex: f.unlink()
    ts = ['// GENERIERT von scripts/images/build_recipe_images.py – nicht von Hand ändern. Jede Zeile hat einen geprüften Lizenznachweis.',
          'export interface RecipeImage { title: string; page: string; source: string; author: string; license: string; licenseUrl: string; attribution: boolean; authorUrl?: string; match: \'exakt\' | \'ähnlich\'; alt: string; sha256: string; retrieved: string }',
          'export const RECIPE_IMAGES: Record<string, RecipeImage> = ' + json.dumps(out, ensure_ascii=False, indent=1) + '\n']
    (ROOT / 'src/data/recipeImages.ts').write_text('\n'.join(ts), encoding='utf-8')
    md = ['# Bildnachweise (Rezeptfotos)', '', 'Alle Fotos stammen von Wikimedia Commons und stehen unter Lizenzen, die kommerzielle Nutzung ausdrücklich erlauben (CC0/gemeinfrei, CC BY, CC BY-SA). Bearbeitung: Zuschnitt und Verkleinerung (WebP). Lizenztexte siehe Links. Bei CC BY-SA gelten die Bedingungen für das bearbeitete Foto weiter (Namensnennung, gleiche Lizenz für das Foto selbst; der App-Code ist davon nicht betroffen).', '',
          '| Rezept-ID | Passung | Urheber | Lizenz | Quelle |', '|---|---|---|---|---|']
    for rid, v in sorted(out.items()):
        md.append(f"| {rid} | {v['match']} | {v['author']} | [{v['license']}]({v['licenseUrl']}) | [{v['title'].replace('File:', '')}]({v['page']}) |")
    (ROOT / 'docs/BILDNACHWEISE.md').write_text('\n'.join(md) + '\n', encoding='utf-8')
    register(); print(len(out), 'Bilder gebaut')

if __name__ == '__main__': main()
