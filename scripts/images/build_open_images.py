#!/usr/bin/env python3
"""Baut Rezeptfotos aus scripts/images/selection_open_images.json: Flickr-Fotos (CC BY 2.0) aus dem Datensatz „Open Images“.
Die Metadaten (Titel, Urheber, Seite, Lizenz) stammen aus den Open-Images-Listen (storage.googleapis.com/openimages/2018_04/…), die Bilder vom offiziellen Spiegel.
Jedes Foto wurde einzeln angesehen (Gericht erkennbar, keine Personen, passend zur Ernährungsweise des Rezepts). Aufruf: python3 scripts/images/build_open_images.py"""
import datetime, hashlib, io, json, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from common import ROOT, other_ids, read, recipe_ids, register, save, write

def main():
    sel = json.loads((ROOT / 'scripts/images/selection_open_images.json').read_text(encoding='utf-8')); ids = [s['recipeId'] for s in sel]; prev = read('recipeImagesFlickr.ts')
    if len(set(ids)) != len(ids) or set(ids) - recipe_ids() or set(ids) & other_ids('recipeImagesFlickr.ts'): sys.exit('Rezept-ID doppelt, unbekannt oder schon anders belegt')
    def one(s):
        if s['license'] != 'CC BY 2.0' or not s['author'] or not re.match(r'https://(www\.)?flickr\.com/', s['page']): raise SystemExit(f"{s['recipeId']}: Nachweis unvollständig")
        raw = urllib.request.urlopen(f"https://open-images-dataset.s3.amazonaws.com/{s['subset']}/{s['imageId']}.jpg", timeout=60).read(); im = Image.open(io.BytesIO(raw)).convert('RGB')
        if im.width < 600: raise SystemExit(f"{s['recipeId']}: Bild zu klein")
        save(im, s['recipeId'], *s['focus'], s['zoom']); sha = hashlib.sha256(raw).hexdigest()[:16]; old = prev.get(s['recipeId'], {})
        return s['recipeId'], dict(title=s['title'], page=s['page'], source=s['source'], author=s['author'], authorUrl=s['authorUrl'], license='CC BY 2.0', licenseUrl='https://creativecommons.org/licenses/by/2.0/', attribution=True,
                                   match=s['match'], alt=s['alt'], sha256=sha, retrieved=old['retrieved'] if old.get('sha256') == sha else datetime.date.today().isoformat())
    with ThreadPoolExecutor(8) as p: out = dict(p.map(one, sel))
    write('recipeImagesFlickr.ts', 'FLICKR_IMAGES', out, 'build_open_images.py'); register()

if __name__ == '__main__': main()
