"""Rendert die selbst gebauten Rezeptbilder: python render_recipes.py <Ausgabeordner> [rezept-id …]   (Umgebung: pip install bpy; Python 3.13)
Vorschau: PREVIEW=1 (klein, wenige Samples)."""
import os, sys, math, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import food as F
from food import *

WAL = lambda: [walnut(0), walnut(1), walnut(2)]
OATS = lambda: [oat(0), oat(1), oat(2)]

def base(table_kind='dark', z=.47, color=('#d9d5cb', '#e6e2d9'), bname='bowl', **k):
    table(table_kind); bowl(color=color, name=bname); return cream(bowl_r(z) - .004, z, **k)

def leaf(x, y, z, rot):
    for i, a in enumerate((0, 2.0, 4.1)): put(mint(), (x, y, z + .01 * i), (.0, -.5 + .1 * i, rot + a), .85)

def skyrbowl():
    h = base('dark'); t = []
    scatter([raspberry()], 9, disc(.34, -.30, .02), .21, lambda x, y: h(x, y) + .05, .7, taken=t)
    scatter([hazelnut()], 11, disc(.30, .36, .10), .155, lambda x, y: h(x, y) + .045, 1.2, taken=t)
    scatter([pumpkinseed()], 0, disc(.8), .1, h)
    flax = ball(.022, .012, .006, mat('flax', '#6e3a18', '#9d6130', rough=.3, vary=.25), sub=2); scatter([flax], 190, disc(.42, .02, -.34), .024, lambda x, y: h(x, y) + .004, .4)
    leaf(-.02, .28, h(0, .28) + .06, .6)
    scatter([raspberry()], 3, disc(.3, 1.35, -.45), .24, lambda x, y: .075, 1.4); scatter([hazelnut()], 4, disc(.3, -1.35, .5), .2, lambda x, y: .07, 1.4)

def quarkobst():
    h = base('oak', name='quark', swirl=.03)
    for i in range(6): a = -.62 + i * .21; put(applewedge(), (-.18 + .42 * math.cos(2.4 + a * 1.5) * 1, .10 + .42 * math.sin(2.4 + a * 1.5), h(-.3, .2) + .07), (1.25, .25, 2.4 + a * 1.5 + 1.2), .86)
    scatter(WAL(), 7, disc(.33, .36, -.10), .25, lambda x, y: h(x, y) + .06, .5)
    scatter([curl()], 420, disc(.72), .004, lambda x, y: h(x, y) + .003, 1)
    hon = mat('honey', '#c9780a', '#f0a92a', rough=.08, sss=.3, coat=.8)
    for i in range(420): t = i / 419; x = -.50 + 1.0 * t + .09 * math.sin(t * 44); y = -.36 + .10 * math.cos(t * 44); put(mesh('hon', lambda: ball(.021, .021, .013, hon, sub=2)), (x, y, h(x, y) + .004))
    scatter(WAL(), 3, disc(.25, 1.35, -.35), .3, lambda x, y: .08, .5)

def hirse():
    table('linen'); bowl(color=('#3e5a56', '#52726c'), name='teal'); z = .45; h = cream(bowl_r(z) - .004, z, color=('#e2c987', '#efdca6'), name='mil', amp=.05, swirl=0, freq=4, bump=.3)
    grid([millet()], bowl_r(z) - .02, .031, lambda x, y: h(x, y) + R.uniform(-.004, .014))
    for i in range(5): a = 1.9 + i * .34; put(pearwedge(), (.02 + .40 * math.cos(a), .06 + .36 * math.sin(a), h(0, .2) + .09), (1.35, .2, a + 1.45), .74)
    sun = ball(.055, .028, .013, mat('sun', '#b9a886', '#e4dac2', rough=.55, vary=.12, scale=8, stretch=(1, 6, 1)), sub=3, fn=lambda c: Vector((c.x, c.y * (1 - .5 * c.x), c.z))); scatter([sun], 46, disc(.36, .28, -.26), .06, lambda x, y: h(x, y) + .02, .5)
    scatter([curl()], 520, disc(.6, -.1, -.1), .004, lambda x, y: h(x, y) + .015, 1)

def smoothiebowl():
    table('dark'); bowl(); z = .49; h = cream(bowl_r(z) - .004, z, color=('#56802a', '#6f9a36'), name='green', amp=.03, swirl=.024, rough=.5, sss=.05)
    for i in range(6): put(bananaslice(), (-.50 + i * .165, .33 - .035 * (i - 2.5) ** 2 * .5, h(0, .3) + .045), (.38, .16, .3 * i), 1.0)
    scatter([mango()], 13, disc(.30, -.33, -.10), .17, lambda x, y: h(x, y) + .055, .6)
    scatter(OATS(), 70, disc(.27, .12, -.32), .035, lambda x, y: h(x, y) + .02 + R.uniform(0, .04), .8)
    scatter([chiaseed()], 420, disc(.24, .50, -.03), .013, lambda x, y: h(x, y) + .004, 1)
    scatter([mango()], 3, disc(.25, 1.35, -.35), .25, lambda x, y: .085, .1)

def quarknussbowl():
    h = base('slate', color=('#c9b79c', '#dccdb5'), bname='sand', name='quark')
    scatter(OATS(), 210, disc(.36, -.36, .06), .032, lambda x, y: h(x, y) + .015 + R.uniform(0, .07), .9)
    scatter(WAL(), 7, disc(.30, .34, .22), .235, lambda x, y: h(x, y) + .06, .5); scatter([raspberry()], 9, disc(.33, .24, -.32), .21, lambda x, y: h(x, y) + .05, .7)
    scatter(OATS(), 26, disc(.45, 1.45, -.35), .09, lambda x, y: .02, .5)

def skyrchia():
    h = base('sage', color=('#2b3036', '#3b4148'), bname='anth')
    scatter([raspberry()], 14, disc(.40, .20, .10), .20, lambda x, y: h(x, y) + .05, .7)
    scatter([chiaseed()], 1500, disc(.50, -.28, -.12), .0125, lambda x, y: h(x, y) + .004, 1); leaf(-.30, .30, h(-.3, .3) + .05, 2.2)
    scatter([raspberry()], 2, disc(.2, -1.35, -.4), .26, lambda x, y: .075, 1.4)

def quarkgurke():
    h = base('oak', name='quark', swirl=.028)
    for i in range(6): a = 1.0 + i * .36; put(cucslice(), (.50 * math.cos(a), .46 * math.sin(a), h(0, .4) + .09), (.75 * math.sin(a) + .1, -.55 * math.cos(a), 0), 1.05)
    scatter([chive(.05), chive(.035), chive(.06)], 150, disc(.55, .02, -.12), .045, lambda x, y: h(x, y) + .008, .15)
    for i in range(4): put(cucslice(), (1.36 + .11 * i, -.55 + .15 * i, .03 + .012 * i), (.10, .12, i), 1.05)

def bananenuss():
    table('dark'); plate(); m = ('#a5672b', '#c98a47')
    for ring, n, r in ((0, 13, .70), (1, 1, 0)):
        for i in range(n):
            if ring: continue
            a = i / n * 6.283; put(bananaslice(), (r * math.cos(a), r * math.sin(a), .10), (.22 * math.sin(a), -.22 * math.cos(a), i * 1.3), 1.12)
    b = bowl((0, 0, .045), r=.47, h=.30, color=('#d9d5cb', '#e6e2d9'))
    n0 = len(bpy.data.objects); cream(.425, .27, color=m, name='pb', amp=.03, swirl=.028, dome=.05, rough=.32, sss=.1, bump=.12); o = bpy.data.objects[-1] if False else C.scene.collection.objects[-1]; o.location.z = .035
    pea = ball(.052, .036, .03, mat('pea', '#d3a468', '#ecc996', rough=.45, scale=9, vary=.1), sub=3, fn=lambda c: Vector((c.x, c.y, c.z * (.35 if c.z < 0 else 1)))); scatter([pea], 9, disc(.26), .10, lambda x, y: .365, .6); scatter([pea], 12, disc(.5, 1.45, -.45), .13, lambda x, y: .03, .6)

def birnewalnuss():
    table('slate'); board((0, 0, 0), (2.7, 1.8, .1)); pearhalf((-.62, .22, .37), 2.75, 1.0); pearhalf((-.30, -.36, .37), 3.05, .96)
    for i in range(4): put(pearwedge(), (.26 + i * .20, .30 - .02 * i, .235), (1.45, .12, -.30 + .05 * i), .92)
    scatter(WAL(), 8, disc(.36, .72, -.40), .27, lambda x, y: .17, .45)

def mangokiwi():
    table('sage'); bowl(color=('#2b3036', '#3b4148'), name='anth')
    pile([mango()], 170, .72, .18, .38, tilt=.8, s=(.9, 1.1), pw=3); scatter([mango()], 34, disc(.74), .185, lambda x, y: .60 - .22 * (x * x + y * y), .5)
    for x, y, rx, ry in ((-.46, .10, .12, -.30), (-.08, -.36, .42, -.05), (.38, -.12, .15, .34), (.10, .34, -.22, .08), (-.30, .46, -.30, -.2)): put(kiwislice(), (x, y, .765 - .22 * (x * x + y * y)), (rx, ry, x * 9), 1.12)
    scatter([pumpkinseed()], 30, disc(.62), .11, lambda x, y: .82 - .26 * (x * x + y * y), .4); scatter([pumpkinseed()], 12, disc(.4, 1.4, -.4), .1, lambda x, y: .015, .2)
    put(kiwislice(), (-1.42, -.35, .03), (0, 0, 1), 1)

def _hack(kind):
    table('oak' if kind else 'slate'); pan(); M = [mince(i) for i in range(6)]
    pile(M, 1500, .96, .05, .13, s=(.7, 1.35), pw=6)
    eggs = ((-.36, .16, 1), (.42, -.12, 2)) if not kind else ((-.02, .02, 3),)
    for x, y, s in eggs: put(fried_egg(s), (x, y, .235), (0, 0, s), 1.05 if not kind else 1.2); put(yolk(), (x + .02, y + .01, .305), (0, 0, 0), 1.0 if not kind else 1.1)
    pep = ball(.007, .006, .006, mat('pep', '#17120f', '#3a2c22', rough=.8), sub=1)
    for x, y, s in eggs: scatter([pep], 45, disc(.36, x, y), .02, lambda a, b: (.302) if math.hypot(a - x, b - y) > .17 else .412, 1)
def cv_hackei(): _hack(0)
def cv_hackpfanne(): _hack(1)

def kt_chiakokos():
    table('dark'); bowl(color=('#3e5a56', '#52726c'), name='teal'); z = .49; h = cream(bowl_r(z) - .004, z, color=('#cfc5b8', '#e0d8cc'), name='chp', amp=.02, swirl=.012, rough=.25)
    grid([chiaseed()], bowl_r(z) - .02, .036, lambda x, y: h(x, y) + R.uniform(-.007, .003), .45); scatter([raspberry()], 11, disc(.33, .05, .06), .205, lambda x, y: h(x, y) + .05, .7)
    chip = ball(.10, .045, .006, mat('coco', '#f3efe6', '#fffdf8', rough=.55, sss=.15), sub=3, fn=lambda c: Vector((c.x, c.y, c.z + 5 * c.x * c.x))); scatter([chip], 22, disc(.55, 0, 0, .36), .11, lambda x, y: h(x, y) + .02, .7); leaf(.02, .02, h(0, 0) + .17, .4)

def kt_macadamia():
    table('slate'); bowl((-.62, .10, 0), r=.62, h=.42); bowl((.68, -.06, 0), r=.62, h=.42, color=('#3e5a56', '#52726c'), name='teal')
    for cx, cy, fn, n, sp in ((-.62, .10, [macadamia()], 1, .185), (.68, -.06, [olive(True), olive(True), olive(False)], 1, .195)):
        pile(fn, 40, .40, .15, .16, cx=cx, cy=cy); scatter(fn, 40, disc(.45, cx, cy), sp, lambda x, y: .37 - .35 * ((x - cx) ** 2 + (y - cy) ** 2), 1.5)
    scatter([macadamia()], 5, disc(.4, -.15, -.85), .23, lambda x, y: .095, 3)

def kt_gurkenfrisch():
    table('sage'); plate(r=1.2); peel = mat('cucr', '#1f4a1c', '#3f7a2d', rough=.35, scale=12); fl = mat('cucf', '#cfe39a', '#e6f1c4', rough=.25, sss=.25, scale=10, coat=.3)
    def ribbon():
        bm = bmesh.new(); n = 130; H = .30; t = .011; rows = []
        for i in range(n + 1):
            u = i / n; a = u * 6.283 * 1.75; r = .165 + .021 * u * 1.75; nx, ny = math.cos(a), math.sin(a); row = []
            for rr, z in ((r - t, 0), (r - t, .05 * H), (r - t, .5 * H), (r - t, .95 * H), (r - t, H), (r, H), (r, .95 * H), (r, .5 * H), (r, .05 * H), (r, 0)): row.append(bm.verts.new((rr * nx, rr * ny, z)))
            rows.append(row)
        for i in range(n):
            for k in range(10):
                j = (k + 1) % 10; f = bm.faces.new((rows[i][k], rows[i + 1][k], rows[i + 1][j], rows[i][j])); f.material_index = 1 if k in (0, 3, 4, 5, 8, 9) else 0
        bm.faces.new(rows[0]); bm.faces.new(rows[-1][::-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return from_bm(bm, [fl, peel])
    rb = mesh('ribbon', ribbon); cr = ball(.158, .158, .155, mat('cream', '#e6e0d1', '#f2ecdf', rough=.4, sss=.25, bump=.1, bscale=20), amp=.05, freq=2.5, sub=5)
    pts = [(-.66, .16), (-.24, .34), (.22, .36), (.64, .16), (-.44, -.24), (.0, -.10), (.44, -.24)]
    for i, (x, y) in enumerate(pts):
        put(rb, (x, y, .05), (0, 0, i * 1.9 + 2)); put(cr, (x, y, .235), (0, 0, i))
        scatter([chive(.045), chive(.06)], 9, disc(.10, x, y), .035, lambda a, b: .39 - 2.6 * ((a - x) ** 2 + (b - y) ** 2), .2)

def pl_beerenbowl():
    table('dark'); bowl(); z = .46; h = cream(bowl_r(z) - .004, z, color=('#e2dcd0', '#eee9de'), name='coco2', amp=.022, swirl=.018, dome=.0, rough=.22, coat=.4); t = []
    scatter([raspberry()], 15, disc(.42, -.28, .10), .205, lambda x, y: h(x, y) + .05, .8, taken=t); scatter([blueberry()], 24, disc(.42, .30, .14), .165, lambda x, y: h(x, y) + .055, .9, taken=t)
    scatter(WAL(), 5, disc(.30, -.08, -.42), .24, lambda x, y: h(x, y) + .055, .5, taken=t); scatter([almond()], 9, disc(.34, .30, -.40), .15, lambda x, y: h(x, y) + .04, .5, taken=t)
    scatter([blueberry()], 5, disc(.35, 1.4, -.4), .19, lambda x, y: .078, 1.2); scatter([almond()], 3, disc(.25, -1.4, -.45), .24, lambda x, y: .04, .3)

CAM = {'birnewalnuss': dict(target=(0, -.02, .12), dist=4.5), 'cv-hackei': dict(target=(0, 0, .1), dist=4.4, elev=56), 'cv-hackpfanne': dict(target=(0, 0, .1), dist=4.4, elev=56), 'kt-macadamia': dict(target=(0, -.08, .2), dist=4.9, elev=46),
       'kt-gurkenfrisch': dict(target=(0, .04, .15), dist=4.3, elev=40), 'bananenuss': dict(target=(0, 0, .12), dist=4.4, elev=46)}
ALL = ['skyrbowl', 'quarkobst', 'hirse', 'smoothiebowl', 'quarknussbowl', 'skyrchia', 'quarkgurke', 'bananenuss', 'birnewalnuss', 'mangokiwi', 'cv-hackei', 'cv-hackpfanne', 'kt-chiakokos', 'kt-macadamia', 'kt-gurkenfrisch', 'pl-beerenbowl']
if __name__ == '__main__':
    out = sys.argv[1]; pv = os.environ.get('PREVIEW'); fails = 0
    for i, n in enumerate(ALL):
        if sys.argv[2:] and n not in sys.argv[2:]: continue
        t = time.time(); F.reset(11 + i); globals()['R'] = F.R
        try: globals()[n.replace('-', '_')](); F.shoot(os.path.join(out, f'r-{n}.png'), **{**dict(target=(0, -.03, .36), dist=4.1), **CAM.get(n, {})}, **(dict(samples=20, res=(480, 300)) if pv else {}))
        except Exception as e:
            import traceback; traceback.print_exc(); fails += 1
        print(n, round(time.time() - t, 1), 's', flush=True)
    sys.exit(fails)
