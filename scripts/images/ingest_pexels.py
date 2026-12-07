#!/usr/bin/env python3
"""Intake für MANUELL von Pexels heruntergeladene Rezeptfotos (keine Pexels-API, kein Schlüssel).

Ablauf:
 1. Foto im Browser auf pexels.com auswählen und die Originaldatei nach scripts/images/pexels_originals/ speichern (wird nicht committet).
 2. Eintrag in scripts/images/pexels_intake.json ergänzen (Felder siehe unten) – nur nach eigener Prüfung der Foto-Seite.
 3. python3 scripts/images/ingest_pexels.py  → prüft, schneidet zu (WebP Hero 720x450 + Thumb 192x192), schreibt
    src/data/recipeImagesPexels.ts und docs/ASSET_LICENSES.md (zusammen mit den Commons-Fotos).
Ein Eintrag wird abgelehnt, wenn ein Nachweis fehlt. Lizenz: Pexels License (https://www.pexels.com/license/) – kommerzielle Nutzung ohne
Namensnennungspflicht; nicht erlaubt sind u. a. identifizierbare Personen in heiklem Kontext, Marken-/Logo-Hervorhebung und Weiterverkauf des Bildes selbst.
Wir nennen den Fotografen trotzdem (gute Praxis, steht auch in den Pexels-Richtlinien).
"""
import datetime, hashlib, io, json, re, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ORIG = ROOT / 'scripts/images/pexels_originals'
LICENSE, LICENSE_URL = 'Pexels License', 'https://www.pexels.com/license/'
CHECKS = ['depictsRecipe', 'noIdentifiablePeople', 'noBrandsOrLogos', 'noThirdPartyArtworkOrText', 'licenseShownOnPhotoPage']
PAGE = re.compile(r'^https://www\.pexels\.com/(?:[a-z]{2}-[a-z]{2}/)?photo/[a-z0-9-]+-\d+/$')
SRC = re.compile(r'^https://images\.pexels\.com/photos/\d+/[A-Za-z0-9._-]+\.(?:jpe?g|png)(?:\?.*)?$')
PROFILE = re.compile(r'^https://www\.pexels\.com/(?:[a-z]{2}-[a-z]{2}/)?@[A-Za-z0-9._-]+/?$')
def crop(im, w, h, fx=0.5, fy=0.5):
    r = max(w / im.width, h / im.height); im = im.resize((round(im.width * r) + 1, round(im.height * r) + 1), Image.LANCZOS)
    x = round((im.width - w) * fx); y = round((im.height - h) * fy); return im.crop((x, y, x + w, y + h))

def main():
    intake = json.loads((ROOT / 'scripts/images/pexels_intake.json').read_text(encoding='utf-8'))
    recipes = set(re.findall(r"\['(r-[^']+)'", (ROOT / 'src/data/recipes.ts').read_text(encoding='utf-8')))
    out, seen = {}, set()
    outdir = ROOT / 'public/img/recipes'; outdir.mkdir(parents=True, exist_ok=True)
    for e in intake:
        rid = e.get('recipeId', '?'); err = lambda m: sys.exit(f'{rid}: {m}')
        if rid not in recipes: err('Rezept-ID existiert nicht')
        if rid in seen: err('doppelter Eintrag')
        seen.add(rid)
        if not PAGE.match(e.get('photoUrl', '')): err('photoUrl muss eine Pexels-Fotoseite sein (https://www.pexels.com/photo/<name>-<id>/)')
        if not SRC.match(e.get('sourceUrl', '')): err('sourceUrl muss eine images.pexels.com-Datei sein')
        if not PROFILE.match(e.get('photographerUrl', '')): err('photographerUrl muss ein Pexels-Profil sein (…/@name)')
        if len(e.get('photographer', '').strip()) < 2: err('Fotograf fehlt')
        if not re.match(r'^\d{4}-\d{2}-\d{2}$', e.get('retrieved', '')): err('Abrufdatum (YYYY-MM-DD) fehlt')
        if e.get('match') not in ('exakt', 'ähnlich') or len(e.get('alt', '')) < 8 or len(e.get('title', '')) < 3: err('match/alt/title unvollständig')
        for c in CHECKS:
            if e.get('checks', {}).get(c) is not True: err(f'Prüfpunkt {c} nicht bestätigt – Rezept bleibt ohne Foto')
        f = ORIG / e.get('file', '')
        if not f.is_file(): err(f'Originaldatei fehlt: {f.relative_to(ROOT)}')
        raw = f.read_bytes(); im = Image.open(io.BytesIO(raw)).convert('RGB')
        if im.width < 1200: err(f'Auflösung zu gering ({im.width} px)')
        fx, fy = e.get('focus', [0.5, 0.5]); hero = crop(im, 720, 450, fx, fy)
        for q in (78, 72, 66, 60):
            hero.save(outdir / f'{rid}.webp', 'WEBP', quality=q, method=6)
            if (outdir / f'{rid}.webp').stat().st_size <= 85_000: break
        crop(im, 192, 192, fx, fy).save(outdir / f'{rid}-t.webp', 'WEBP', quality=76, method=6)
        out[rid] = dict(title=e['title'], page=e['photoUrl'], source=e['sourceUrl'].split('?')[0], author=e['photographer'].strip(), authorUrl=e['photographerUrl'],
                        license=LICENSE, licenseUrl=LICENSE_URL, attribution=False, match=e['match'], alt=e['alt'], sha256=hashlib.sha256(raw).hexdigest()[:16], retrieved=e['retrieved'])
    ts = ['// GENERIERT von scripts/images/ingest_pexels.py – nicht von Hand ändern. Jede Zeile stammt aus einem geprüften Intake-Eintrag.',
          "import type { RecipeImage } from './recipeImages'",
          'export const PEXELS_IMAGES: Record<string, RecipeImage> = ' + json.dumps(out, ensure_ascii=False, indent=1) + '\n']
    (ROOT / 'src/data/recipeImagesPexels.ts').write_text('\n'.join(ts), encoding='utf-8')
    # Gesamtregister (Commons + Pexels)
    ct = (ROOT / 'src/data/recipeImages.ts').read_text(encoding='utf-8'); commons = json.loads(ct[ct.index('RECIPE_IMAGES: Record<string, RecipeImage> = ') + len('RECIPE_IMAGES: Record<string, RecipeImage> = '):])
    md = ['# Asset-Lizenzen (Rezeptfotos)', '', '_Generiert von `scripts/images/ingest_pexels.py` – nicht von Hand ändern. Jeder Eintrag ist ein geprüfter Nachweis; Rezepte ohne Eintrag haben bewusst **kein** Foto (Zutaten-Symbole als Ersatz)._', '',
          f'Stand: {datetime.date.today().isoformat()} · Fotos gesamt: {len(commons) + len(out)} (Pexels {len(out)}, Wikimedia Commons {len(commons)}) · Rezepte: {len(recipes)}', '',
          '## Regeln', '- Nur Fotos mit nachweisbarer kommerzieller Nutzungsberechtigung: Pexels License, CC0/gemeinfrei, CC BY, CC BY-SA. Keine NC/ND-Lizenzen.',
          '- Pexels: Fotos werden **manuell** ausgewählt und heruntergeladen (keine API, kein Schlüssel). Je Foto werden Fotoseite, Datei-URL, Fotograf, Abrufdatum und fünf Prüfpunkte erfasst (Rezeptpassung, keine identifizierbaren Personen, keine Marken/Logos, keine Fremdwerke/Schrift, Lizenzhinweis auf der Fotoseite gesehen). Fehlt einer, bleibt das Rezept ohne Foto.',
          '- Pexels License: kommerziell frei nutzbar, keine Namensnennungspflicht; **nicht** erlaubt: Weiterverkauf/Weitergabe des Fotos unverändert als eigenes Produkt, identifizierbare Personen in heiklem Kontext, implizierte Billigung durch Marken/Personen. Fotograf wird dennoch genannt. Siehe https://www.pexels.com/license/.',
          '- CC BY / CC BY-SA (Commons): Namensnennung mit Titel, Urheber, Lizenz, Quelle und Änderungshinweis in der App; bei CC BY-SA gilt die Lizenz für das bearbeitete Foto weiter.',
          '- Bearbeitung: Zuschnitt und Verkleinerung (WebP, Hero 720×450, Thumbnail 192×192). Die SHA-256-Kurzsumme bezieht sich auf die Quelldatei, die zum Zeitpunkt des Abrufs verarbeitet wurde.', '',
          '## Fotos', '', '| Rezept-ID | Quelle | Passung | Urheber | Lizenz | Foto-Seite | Datei-URL | Abruf | SHA-256 (16) |', '|---|---|---|---|---|---|---|---|---|']
    for rid, v in sorted({**commons, **out}.items()):
        src = 'Pexels' if rid in out else 'Wikimedia Commons'
        who = f"[{v['author']}]({v['authorUrl']})" if v.get('authorUrl') else v['author']
        md.append(f"| {rid} | {src} | {v['match']} | {who} | [{v['license']}]({v['licenseUrl']}) | [Seite]({v['page']}) | [Datei]({v['source']}) | {v['retrieved']} | {v['sha256']} |")
    covered = set(commons) | set(out)
    md += ['', f'## Rezepte ohne Foto ({len(recipes - covered)})', '', ', '.join(sorted(recipes - covered)), '']
    (ROOT / 'docs/ASSET_LICENSES.md').write_text('\n'.join(md), encoding='utf-8')
    print(f'{len(out)} Pexels-Fotos verarbeitet, {len(commons)} Commons, {len(recipes - covered)} Rezepte ohne Foto')

if __name__ == '__main__': main()
