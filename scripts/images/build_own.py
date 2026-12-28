#!/usr/bin/env python3
"""Übernimmt die selbst gebauten 3D-Bilder: python3 scripts/images/build_own.py <Ordner mit r-<id>.png aus blender/render_recipes.py>"""
import datetime, hashlib, sys
from pathlib import Path
from PIL import Image
from common import other_ids, read, recipe_ids, register, save, write

ALT = {
    'r-skyrbowl': 'Schale mit Skyr, Himbeeren, Haselnüssen und Leinsamen', 'r-quarkobst': 'Schale mit Quark, Apfelspalten, Walnüssen, Honig und Zimt', 'r-hirse': 'Schale mit Hirse, Birnenspalten und Sonnenblumenkernen',
    'r-smoothiebowl': 'Grüne Smoothie-Bowl mit Banane, Mango, Haferflocken und Chiasamen', 'r-quarknussbowl': 'Schale mit Quark, Haferflocken, Walnüssen und Himbeeren', 'r-skyrchia': 'Schale mit Skyr, Himbeeren und Chiasamen',
    'r-quarkgurke': 'Schale mit Quark, Schnittlauch und Gurkenscheiben', 'r-bananenuss': 'Bananenscheiben auf einem Teller um ein Schälchen Erdnussmus', 'r-birnewalnuss': 'Birnenhälften, Birnenspalten und Walnüsse auf einem Holzbrett',
    'r-mangokiwi': 'Schale mit Mangowürfeln, Kiwischeiben und Kürbiskernen', 'r-cv-hackei': 'Pfanne mit gebratenem Hackfleisch und zwei Spiegeleiern', 'r-cv-hackpfanne': 'Pfanne mit gebratenem Rinderhack und einem Spiegelei',
    'r-kt-chiakokos': 'Schale mit Kokos-Chia-Pudding, Himbeeren und Kokosspänen', 'r-kt-macadamia': 'Ein Schälchen Macadamianüsse und ein Schälchen Oliven', 'r-kt-gurkenfrisch': 'Gurkenröllchen mit Frischkäse auf einem Teller', 'r-pl-beerenbowl': 'Schale mit Kokosmilch, Himbeeren, Blaubeeren, Walnüssen und Mandeln',
}

def main():
    src = Path(sys.argv[1]); prev = read('recipeImagesOwn.ts'); out = {}
    if set(ALT) - recipe_ids() or set(ALT) & other_ids('recipeImagesOwn.ts'): sys.exit('Rezept-ID unbekannt oder schon anders belegt')
    for rid, alt in ALT.items():
        f = src / f'{rid}.png'
        if not f.exists():
            if rid not in prev: sys.exit(f'{f} fehlt')
            out[rid] = {**prev[rid], 'alt': alt}; continue
        save(Image.open(f).convert('RGB'), rid)
        out[rid] = dict(title=alt, page='', source='', author='James Nutrition', license='Eigenes 3D-Bild', licenseUrl='', attribution=False, match='exakt', alt=alt, sha256=hashlib.sha256(f.read_bytes()).hexdigest()[:16], retrieved=datetime.date.today().isoformat())
    write('recipeImagesOwn.ts', 'OWN_IMAGES', out, 'build_own.py'); register()

if __name__ == '__main__': main()
