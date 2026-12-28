"""Zutaten-Bibliothek für die selbst erstellten 3D-Rezeptbilder (Blender/bpy, Cycles). Alles prozedural: keine fremden Modelle, Texturen oder Fotos.
Einheit: 1 = 10 cm. Jede Zutat ist ein Mesh, das mehrfach platziert wird (gemeinsame Mesh-Daten)."""
import bpy, bmesh, math, random
import numpy as np
from mathutils import Vector, Matrix, noise

R = random.Random(7)
C = bpy.context

def reset(seed=7):
    global R
    R = random.Random(seed); _M.clear(); _T.clear(); _MESH.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------- Materialien ----------
_M = {}; _T = {}; _MESH = {}
def hexc(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x / 12.92) if x <= .04045 else ((x + .055) / 1.055) ** 2.4) for x in c) + (1,)

def mat(name, a, b=None, rough=.45, sss=0., scale=6., bump=0., bscale=40., coat=0., detail=6, vary=.0, img=None, stretch=None):
    """a/b: Farben, gemischt über Rauschen; vary: Helligkeitsstreuung je Objekt; img: numpy-Textur (UV)."""
    if name in _M: return _M[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    p = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    p.inputs['Roughness'].default_value = rough
    if sss: p.inputs['Subsurface Weight'].default_value = sss; p.inputs['Subsurface Radius'].default_value = (.12, .07, .04); p.inputs['Subsurface Scale'].default_value = .35
    if coat: p.inputs['Coat Weight'].default_value = coat; p.inputs['Coat Roughness'].default_value = .12
    tc = N.new('ShaderNodeTexCoord'); vec = tc.outputs['Object']
    if stretch:
        mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch; L.new(vec, mp.inputs['Vector']); vec = mp.outputs['Vector']
    if img is not None:
        t = N.new('ShaderNodeTexImage'); t.image = img; L.new(tc.outputs['UV'], t.inputs['Image' if False else 'Vector']); col = t.outputs['Color']
    else:
        n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; L.new(vec, n.inputs['Vector'])
        r = N.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .35; r.color_ramp.elements[1].position = .65
        r.color_ramp.elements[0].color = hexc(a); r.color_ramp.elements[1].color = hexc(b or a); L.new(n.outputs['Fac'], r.inputs['Fac']); col = r.outputs['Color']
    if vary:
        oi = N.new('ShaderNodeObjectInfo'); mr = N.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 1 - vary; mr.inputs['To Max'].default_value = 1 + vary
        L.new(oi.outputs['Random'], mr.inputs['Value']); h = N.new('ShaderNodeHueSaturation'); L.new(mr.outputs['Result'], h.inputs['Value']); L.new(col, h.inputs['Color']); col = h.outputs['Color']
    L.new(col, p.inputs['Base Color'])
    if bump:
        n2 = N.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = bscale; n2.inputs['Detail'].default_value = 5; L.new(vec, n2.inputs['Vector'])
        bn = N.new('ShaderNodeBump'); bn.inputs['Strength'].default_value = bump; bn.inputs['Distance'].default_value = .02; L.new(n2.outputs['Fac'], bn.inputs['Height']); L.new(bn.outputs['Normal'], p.inputs['Normal'])
    _M[name] = m; return m

def tex(name, fn, n=512):
    """Textur aus fn(r, winkel, x, y) -> (h, w, 3) sRGB 0..1 auf der Einheitsscheibe."""
    if name in _T: return _T[name]
    y, x = np.mgrid[-1:1:n * 1j, -1:1:n * 1j]; r = np.hypot(x, y); a = np.arctan2(y, x)
    rgb = np.clip(fn(r, a, x, y), 0, 1).astype(np.float32); buf = np.ones((n, n, 4), np.float32); buf[..., :3] = rgb
    im = bpy.data.images.new(name, n, n); im.pixels.foreach_set(buf.ravel()); im.pack(); _T[name] = im; return im

def mix(a, b, t): t = np.clip(t, 0, 1)[..., None]; return np.asarray(a) * (1 - t) + np.asarray(b) * t
def rgb(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
def seeds(r, a, count, r0, w, h, jit=.0):
    """Ring aus Kernen (tropfenförmig), Maske 0..1"""
    m = np.zeros_like(r); rs = np.random.RandomState(3)
    for i in range(count):
        t = 2 * np.pi * i / count + rs.uniform(-1, 1) * jit; rr = r0 + rs.uniform(-1, 1) * jit * .35
        d = np.angle(np.exp(1j * (a - t))) * r; m = np.maximum(m, np.clip(1.4 - np.hypot(d / w, (r - rr) / h), 0, .4) / .4)
    return m

# ---------- Meshes ----------
def mesh(key, build):
    if key not in _MESH: _MESH[key] = build()
    return _MESH[key]

def from_bm(bm, mats, smooth=True):
    me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return me

def put(me, loc, rot=(0, 0, 0), s=1., sub=0):
    o = bpy.data.objects.new('o', me); C.scene.collection.objects.link(o)
    o.location = loc; o.rotation_euler = rot; o.scale = (s, s, s) if isinstance(s, (int, float)) else s
    if sub: m = o.modifiers.new('s', 'SUBSURF'); m.levels = m.render_levels = sub
    return o

def ball(sx, sy, sz, m, amp=0., freq=3., sub=4, seed=0, fn=None):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    off = Vector((seed * 3.1, seed * 1.7, seed * .9))
    for v in bm.verts:
        d = 1 + amp * noise.fractal(v.co * freq + off, 1, 2, 4) if amp else 1
        c = v.co * d
        if fn: c = fn(c)
        v.co = Vector((c.x * sx, c.y * sy, c.z * sz))
    return from_bm(bm, [m])

def lathe(profile, mats, seg=96, matidx=None):
    bm = bmesh.new(); rings = []
    for r, z in profile: rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)] if r > 1e-6 else [bm.verts.new((0, 0, z))])
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        for i in range(seg):
            j = (i + 1) % seg
            q = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]; q = list(dict.fromkeys(q))
            if len(q) > 2:
                f = bm.faces.new(q)
                if matidx: f.material_index = matidx(k)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bm(bm, mats)

def slab(m_top, m_side, r=.17, h=.05, bevel=.012, wob=.02, seg=64, seed=1):
    """Runde Scheibe mit UV-Textur oben/unten, eigener Rand (Schale)."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('uv'); prof = [(0, h / 2), (.5, h / 2), (.86, h / 2 * 1.0), (1 - bevel / r, h / 2), (1, h / 2 - bevel), (1, -h / 2 + bevel), (1 - bevel / r, -h / 2), (.5, -h / 2), (0, -h / 2)]
    W = [1 + wob * noise.noise(Vector((math.cos(2 * math.pi * i / seg) * 1.5 + seed, math.sin(2 * math.pi * i / seg) * 1.5, seed))) for i in range(seg)]
    rings = [[bm.verts.new((p * r * W[i] * math.cos(2 * math.pi * i / seg), p * r * W[i] * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)] if p else [bm.verts.new((0, 0, z))] for p, z in prof]
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        for i in range(seg):
            j = (i + 1) % seg; q = list(dict.fromkeys([a[i % len(a)], b[i % len(b)], b[j % len(b)], a[j % len(a)]]))
            f = bm.faces.new(q); f.material_index = 1 if k in (3, 4, 5) else 0
            for l in f.loops: c = l.vert.co; l[uv].uv = (.5 + c.x / r / 2 * .98, .5 + c.y / r / 2 * .98)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bm(bm, [m_top, m_side])

def wedge(prof, ang, skin, flesh, seg=14, core=.0):
    """Spalte aus einem Rotationskörper prof(t)->(r, z), t 0..1; Schnittflächen als Fruchtfleisch. Schnittkante zeigt entlang z."""
    bm = bmesh.new(); n = 26; P = [prof(i / n) for i in range(n + 1)]
    g = [[bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in P] for a in [ang * (i / seg - .5) for i in range(seg + 1)]]
    ax = [bm.verts.new((core * math.sin(math.pi * i / n), 0, P[i][1])) for i in range(n + 1)]
    for i in range(seg):
        for k in range(n): bm.faces.new((g[i][k], g[i + 1][k], g[i + 1][k + 1], g[i][k + 1]))
    for s, flip in ((g[0], 0), (g[-1], 1)):
        for k in range(n):
            q = (ax[k], s[k], s[k + 1], ax[k + 1]); f = bm.faces.new(q[::-1] if flip else q); f.material_index = 1; f.smooth = False
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = from_bm(bm, [skin, flesh], smooth=False)
    me.polygons.foreach_set('use_smooth', [p.material_index == 0 for p in me.polygons]); return me

# ---------- Zutaten ----------
def raspberry():
    def b():
        m = mat('rasp', '#b3122f', '#e0435a', rough=.32, sss=.35, scale=3, coat=.25, vary=.15); bm = bmesh.new()
        rows = [(.0, .165, 1), (.045, .15, 6), (.078, .115, 10), (.094, .07, 12), (.097, .022, 13), (.088, -.025, 12), (.07, -.065, 10)]
        for i, (r, z, n) in enumerate(rows):
            for k in range(n):
                a = 2 * math.pi * (k + .5 * (i % 2)) / n; s = R.uniform(.0245, .0285)
                bmesh.ops.create_icosphere(bm, subdivisions=2, radius=s, matrix=Matrix.Translation((r * math.cos(a), r * math.sin(a), z * .8 + R.uniform(-.003, .003))))
        return from_bm(bm, [m])
    return mesh('rasp', b)

def blueberry():
    def b():
        m = mat('blue', '#1d2547', '#55659a', rough=.55, scale=9, vary=.2)
        def f(c):
            q = math.hypot(c.x, c.y); a = math.atan2(c.y, c.x)
            if c.z > .7 and q < .42: c = c.copy(); c.z -= .22 * (1 - (q / .42) ** 4) * (1 if q < .3 else 1); c.z += .1 * max(0, 1 - abs(q - .33) / .09) * (1 + .5 * math.cos(5 * a))
            return c
        return ball(.085, .085, .075, m, amp=.015, sub=5, fn=f)
    return mesh('blue', b)

def hazelnut():
    return mesh('hazel', lambda: ball(.075, .075, .08, mat('hazel', '#8a4b22', '#c98a50', rough=.5, scale=8, stretch=(4, 4, .6), bump=.3, vary=.15), amp=.03, fn=lambda c: Vector((c.x * (1 - .25 * max(0, c.z)), c.y * (1 - .25 * max(0, c.z)), c.z))))
def macadamia():
    return mesh('maca', lambda: ball(.1, .1, .095, mat('maca', '#d9b878', '#ecd4a2', rough=.42, sss=.2, scale=5, bump=.15, vary=.08), amp=.025))
def walnut(v=0):
    def b():
        m = mat('wal', '#7d4a22', '#d8a568', rough=.55, scale=9, bump=.5, bscale=26, vary=.15)
        def f(c):
            q = abs(c.y); groove = .30 * math.exp(-(q / .10) ** 2); r = c.copy()
            w = noise.fractal(Vector((c.x * 3.2 + v * 5, abs(c.y) * 3.2, c.z * 2)), 1, 2, 3); fold = 1 - abs(w) * 1.9
            r *= .80 + .24 * fold; r.z -= groove * (1 if c.z > 0 else .3)
            if r.z < -.15: r.z = -.15 + (r.z + .15) * .2
            notch = .18 * math.exp(-((abs(c.x) - .95) / .2) ** 2) * math.exp(-(q / .2) ** 2); r.x *= 1 - notch
            return r
        return ball(.155, .125, .095, m, sub=5, fn=f)
    return mesh(f'wal{v}', b)
def almond():
    return mesh('almond', lambda: ball(.125, .066, .04, mat('almond', '#8c4a20', '#bd7a42', rough=.6, scale=10, stretch=(1, 9, 5), bump=.55, bscale=16, vary=.15), sub=4, fn=lambda c: Vector((c.x, c.y * (1 - .42 * c.x) * (1 - .25 * max(0, c.x) ** 2), c.z * (1 - .3 * c.x)))))
def pumpkinseed():
    return mesh('pks', lambda: ball(.066, .036, .011, mat('pks', '#4d6426', '#7f9440', rough=.45, scale=7, coat=.15, vary=.2), sub=3, fn=lambda c: Vector((c.x, c.y * (1 - .4 * c.x), c.z))))
def chiaseed():
    return mesh('chia', lambda: ball(.0125, .0085, .007, mat('chia', '#1d1b1b', '#77716a', rough=.35, scale=30, vary=.6), sub=2))
def oat(v=0):
    def f(c):
        w = noise.noise(Vector((c.x * 2 + v * 3, c.y * 2, 0))); return Vector((c.x * (1 + .2 * w), c.y * (1 + .25 * w), c.z + .9 * w + .9 * c.x * c.x))
    return mesh(f'oat{v}', lambda: ball(.066, .046, .009, mat('oat', '#d3b078', '#f0ddb4', rough=.75, scale=14, bump=.4, vary=.12), sub=3, fn=f))
def millet():
    return mesh('millet', lambda: ball(.021, .021, .019, mat('millet', '#e0b344', '#f6d987', rough=.5, sss=.2, scale=20, vary=.14), sub=2))
def chive(l=.05):
    m = mat('chive', '#2f7a2a', '#5fae3f', rough=.4, scale=5, vary=.25)
    def b():
        me = lathe([(.0075, -l / 2), (.0105, -l / 2), (.0105, l / 2), (.0075, l / 2), (.0075, -l / 2)], [m], seg=10); me.transform(Matrix.Rotation(math.pi / 2, 4, 'Y')); return me   # liegend
    return mesh(f'chive{l}', b)
def mint():
    def b():
        m = mat('mint', '#2c7a33', '#58a94c', rough=.45, scale=6, coat=.1); bm = bmesh.new(); n = 16; w = 8; G = []
        for i in range(n + 1):
            t = i / n; hw = .075 * math.sin(math.pi * t ** .8) ** .8 * (1 + .06 * math.sin(26 * t)); row = []
            for k in range(-w, w + 1): s = k / w; row.append(bm.verts.new((t * .26, s * hw, .05 * math.sin(2.4 * t) + .30 * hw * abs(s) + .006 * math.sin(20 * t + 5 * abs(s)))))
            G.append(row)
        for i in range(n):
            for k in range(2 * w): bm.faces.new((G[i][k], G[i + 1][k], G[i + 1][k + 1], G[i][k + 1]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); return from_bm(bm, [m])
    return mesh('mint', b)
def bananaslice():
    def f(r, a, x, y):
        c = mix(rgb('#eccb72'), rgb('#f6e09c'), 1 - r); three = np.cos(3 * a) * .5 + .5
        c = mix(c, rgb('#dcbd70'), np.clip(1 - np.abs(r - (.34 + .08 * three)) / .06, 0, 1) * .55); c = mix(c, rgb('#5a3d1f'), seeds(r, a, 9, .22, .025, .055, .2) * .8); return mix(c, rgb('#e6c468'), np.clip((r - .88) / .1, 0, 1))
    return mesh('ban', lambda: slab(mat('ban', '#fff', img=tex('ban', f), rough=.42, sss=.12, bump=.12, vary=.04), mat('banr', '#e8c871', '#f3dc98', rough=.5, sss=.1), r=.15, h=.055, wob=.05))
def kiwislice():
    def f(r, a, x, y):
        ray = .5 + .5 * np.cos(34 * a + 3 * np.sin(5 * a)); c = mix(rgb('#8fc02f'), rgb('#5f9a1c'), np.clip((r - .3) / .6, 0, 1)); c = mix(c, rgb('#b9da62'), ray * np.clip(1 - np.abs(r - .5) / .35, 0, 1) * .6)
        c = mix(c, rgb('#f1f3cf'), np.clip((.27 - r) / .07, 0, 1)); return mix(c, rgb('#17130f'), np.maximum(seeds(r, a, 26, .39, .019, .05, .10), seeds(r, a + .12, 20, .47, .017, .045, .12)))
    return mesh('kiwi', lambda: slab(mat('kiwi', '#fff', img=tex('kiwi', f), rough=.25, sss=.15, coat=.3), mat('kiwir', '#7a9c35', '#98b84a', rough=.5), r=.23, h=.05, wob=.05))
def cucslice():
    def f(r, a, x, y):
        c = mix(rgb('#d5e6a4'), rgb('#eaf3cc'), np.clip((r - .5) / .2, 0, 1)); tri = .5 + .5 * np.cos(3 * a); c = mix(c, rgb('#b7d27c'), np.clip(1 - np.abs(r - .52) / .05, 0, 1) * .6); c = mix(c, rgb('#c1d98b'), np.clip(1 - np.abs(np.sin(1.5 * a)) / .12, 0, 1) * (r < .5) * .6)
        c = mix(c, rgb('#f3f2d2'), np.maximum(seeds(r, a, 15, .36, .03, .085, .12), 0) * .9); return mix(c, rgb('#8fb94d'), np.clip((r - .9) / .08, 0, 1))
    return mesh('cuc', lambda: slab(mat('cuc', '#fff', img=tex('cuc', f), rough=.22, sss=.2, coat=.35), mat('cucr', '#1f4a1c', '#3f7a2d', rough=.35, scale=12), r=.21, h=.035, wob=.02))
def mango():
    def b():
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=.17); bmesh.ops.bevel(bm, geom=list(bm.edges), offset=.02, segments=3, affect='EDGES', profile=.5)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=2, use_grid_fill=True)
        for v in bm.verts: v.co *= 1 + .10 * noise.noise(v.co * 9)
        return from_bm(bm, [mat('mango', '#ee8a10', '#fdb02c', rough=.35, sss=.25, scale=4, coat=.2, vary=.08)])
    return mesh('mango', b)
def applewedge(red=True):
    p = lambda t: (.36 * math.sin(math.pi * t) ** .72 * (1 + .10 * math.cos(math.pi * t)) + .0, .30 * math.cos(math.pi * t) * (1 - .25 * math.sin(math.pi * t) ** 8))
    return mesh('apple', lambda: wedge(p, math.radians(24), mat('askin', '#a51420', '#d8553a', rough=.25, scale=5, stretch=(1, 1, .3), coat=.4), mat('aflesh', '#f3e7bd', '#fbf5dc', rough=.4, sss=.2, scale=8), core=.07))
def _pear(t):
    T = (0, .04, .16, .32, .48, .62, .76, .88, .96, 1); V = (0, .055, .098, .13, .195, .27, .30, .255, .15, 0); r = float(np.interp(t, T, V))
    return ((r + float(np.interp(max(0, t - .04), T, V)) + float(np.interp(min(1, t + .04), T, V))) / 3 if 0 < t < 1 else 0, .48 * (1 - 2 * t))
def pearwedge(deg=34):
    return mesh(f'pear{deg}', lambda: wedge(_pear, math.radians(deg), mat('pskin', '#a3a83a', '#cfc050', rough=.4, scale=9, coat=.2, bump=.1), mat('pflesh', '#efe6bb', '#f8f2d6', rough=.35, sss=.15, scale=12, bump=.1), core=0, seg=14 if deg < 90 else 48))
def pearhalf(loc, rot, s=1.):
    """Liegende Birnenhälfte, Schnittfläche oben, mit Kernen und Stiel"""
    from mathutils import Euler
    M = Matrix.Translation(loc) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Scale(s, 4); o = put(pearwedge(180), (0, 0, 0)); o.matrix_world = M @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    seed = mesh('pseed', lambda: ball(.034, .015, .010, mat('pseed', '#2a1409', '#4c2a14', rough=.25, coat=.5), sub=3)); core = mesh('pcore', lambda: ball(.105, .075, .004, mat('pcore', '#e2d39a', '#eee2b4', rough=.4), sub=3)); stem = mesh('pstem', lambda: ball(.10, .014, .014, mat('pstem', '#4a2f18', '#6d4a28', rough=.8, bump=.4), amp=.1, sub=3))
    for me, x, y, z, a in ((core, -.18, 0, .001, 0), (seed, -.19, .030, .006, .25), (seed, -.19, -.030, .006, -.25), (stem, .55, .0, -.01, .12)): q = put(me, (0, 0, 0)); q.matrix_world = M @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(a, 4, 'Z')
def olive(green=True):
    def f(c):
        q = math.hypot(c.y, c.z)
        if c.x > .8 and q < .42: c = c.copy(); c.x -= .55 * (1 - (q / .42) ** 6)
        return c
    m = mat('olg', '#6c7a26', '#a1a848', rough=.22, scale=5, coat=.5, vary=.12) if green else mat('olb', '#1b1218', '#3d2530', rough=.2, scale=5, coat=.5, vary=.2)
    return mesh(f'ol{green}', lambda: ball(.12, .09, .09, m, amp=.01, sub=5, fn=f))
def mince(v=0):
    return mesh(f'mince{v}', lambda: ball(.066, .054, .044, mat('mince', '#4f2a18', '#93603f', rough=.5, scale=16, bump=.9, bscale=60, coat=.15, vary=.22), amp=.55, freq=1.9, sub=4, seed=v + 1))
def fried_egg(seed=1):
    def b():
        w = mat('eggw', '#f4f1e6', '#fffdf6', rough=.3, sss=.3, scale=6, coat=.3, bump=.15, bscale=9); bm = bmesh.new(); seg = 120; rn = 30; rings = []
        for k in range(rn + 1):
            t = k / rn
            if k == 0: rings.append([bm.verts.new((0, 0, .05))]); continue
            row = []
            for i in range(seg):
                a = 2 * math.pi * i / seg; d = Vector((math.cos(a), math.sin(a), 0)); e = .47 * (1 + .22 * noise.noise(d * 1.3 + Vector((seed * 5, 0, 0))) + .07 * noise.noise(d * 5 + Vector((0, seed * 3, 0))))
                p = d * e * t; z = .012 + .045 * (1 - t ** 3) + .022 * noise.noise(Vector((p.x * 7 + seed, p.y * 7, 0))) * min(1, t * 1.6); z = z if t < 1 else -.005; row.append(bm.verts.new((p.x, p.y, z)))
            rings.append(row)
        for k in range(rn):
            a, b_ = rings[k], rings[k + 1]
            for i in range(seg):
                j = (i + 1) % seg; f = bm.faces.new(list(dict.fromkeys([a[i % len(a)], b_[i], b_[j], a[j % len(a)]]))); f.material_index = 1 if k == rn - 1 else 0
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return from_bm(bm, [w, mat('egge', '#b9803c', '#e6c78e', rough=.5, scale=12)])
    return mesh(f'egg{seed}', b)
def yolk():
    return mesh('yolk', lambda: ball(.165, .165, .105, mat('yolk', '#f39a08', '#ffb21c', rough=.12, sss=.35, scale=2, coat=.6), amp=.01))
def curl():
    """Zimtstaub/Raspel"""
    return mesh('dust', lambda: ball(.006, .005, .004, mat('dust', '#7a3f1a', '#a9622e', rough=.9, vary=.3), sub=1))

# ---------- Geschirr, Tisch ----------
def bowl(loc=(0, 0, 0), r=1., h=.62, color=('#d9d5cb', '#e6e2d9'), rough=.25, name='bowl'):
    m = mat(name, *color, rough=rough, scale=3, coat=.4, bump=.03); t = .045
    out = [(0, .02), (.36, .02), (.40, 0), (.44, 0), (.46, .03)] + [(.46 + .54 * math.sin(math.pi / 2 * k / 14), .03 + (h - .03) * (1 - math.cos(math.pi / 2 * k / 14))) for k in range(1, 15)]
    inn = [(1 - t / 2, h + .012)] + [((.40 + .54 * math.sin(math.pi / 2 * k / 14)), .08 + (h - .08) * (1 - math.cos(math.pi / 2 * k / 14))) for k in range(14, -1, -1)] + [(.2, .075), (0, .075)]
    return put(lathe([(a * r, b) for a, b in out + inn], [m], seg=128), loc)
def bowl_r(z, r=1., h=.62):
    """Innenradius der Schale auf Höhe z"""
    return r * (.40 + .54 * math.sin(math.acos(max(-1, min(1, 1 - (z - .08) / (h - .08))))))
def plate(loc=(0, 0, 0), r=1.15, color=('#d9d5cb', '#e6e2d9'), name='plate'):
    m = mat(name, *color, rough=.25, scale=3, coat=.4)
    p = [(0, .015), (.55, .015), (.6, 0), (.64, 0), (.72, .03), (.98, .105), (1, .12), (.985, .13), (.75, .065), (.68, .045), (0, .045)]
    o = put(lathe([(a * r, b) for a, b in p], [m], seg=128), loc); return o
def pan(loc=(0, 0, 0), r=1.15):
    m = mat('pan', '#17181a', '#232528', rough=.42, scale=30, bump=.12, bscale=90); p = [(0, 0), (.86, 0), (.9, .02), (1, .27), (1.02, .275), (1.02, .29), (.985, .285), (.89, .05), (.85, .04), (0, .04)]
    put(lathe([(a * r, b) for a, b in p], [m], seg=128), loc)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(1.5, .2, .06), verts=bm.verts); bmesh.ops.bevel(bm, geom=list(bm.edges), offset=.028, segments=4, affect='EDGES', profile=.5)
    put(from_bm(bm, [m]), (loc[0] + math.cos(2.5) * r * 1.62, loc[1] + math.sin(2.5) * r * 1.62, .31), (0, -.10, 2.5 ))
def cream(r, z, color=('#e6dfcf', '#f0eadc'), name='cream', amp=.05, freq=2.6, swirl=.034, dome=.03, rough=.45, sss=.10, bump=.0, coat=.15):
    """Cremige Oberfläche (Quark, Joghurt, Pudding) als Scheibe mit Wellen; liefert Höhenfunktion zurück."""
    def hz(x, y):
        q = math.hypot(x, y) / r; a = math.atan2(y, x)
        return z + dome * (1 - q * q) + (amp * noise.noise(Vector((x * freq, y * freq, z * 7))) + swirl * math.sin(9 * q * math.pi / 2 + a * 1)) * (1 - q ** 8)
    bm = bmesh.new(); seg = 160; rn = 70; rows = [[bm.verts.new((0, 0, hz(0, 0)))]]
    for k in range(1, rn + 1):
        q = r * k / rn; rows.append([bm.verts.new((q * math.cos(2 * math.pi * i / seg), q * math.sin(2 * math.pi * i / seg), hz(q * math.cos(2 * math.pi * i / seg), q * math.sin(2 * math.pi * i / seg)))) for i in range(seg)])
    for k in range(rn):
        a, b = rows[k], rows[k + 1]
        for i in range(seg): j = (i + 1) % seg; bm.faces.new(list(dict.fromkeys([a[i % len(a)], b[i], b[j], a[j % len(a)]])))
    put(from_bm(bm, [mat(name, *color, rough=rough, sss=sss, scale=5, coat=coat, bump=bump, bscale=35)]), (0, 0, 0)); return hz
def grid(fns, r, step, z, jit=.3):
    """Dichtes versetztes Raster (für tausende Körner)"""
    n = int(r / step) + 1
    for i in range(-n, n + 1):
        for k in range(-n, n + 1):
            x = (i + .5 * (k % 2) + R.uniform(-jit, jit)) * step; y = (k * .87 + R.uniform(-jit, jit)) * step
            if x * x + y * y < r * r: put(R.choice(fns), (x, y, z(x, y)), (R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(0, 6.28)))
def table(kind='dark'):
    m = {'dark': ('t1', '#2a1d15', '#4b3426'), 'slate': ('t2', '#1f2224', '#33383b'), 'oak': ('t3', '#8a6238', '#b98d59'), 'sage': ('t4', '#56665a', '#63766a'), 'linen': ('t5', '#cfc6b4', '#ded7c8')}[kind]
    w = kind in ('dark', 'oak'); mt = mat(m[0], m[1], m[2], rough=.5 if w else .7, scale=1.3 if w else 2.5, stretch=(1.0, 9, 1) if w else None, bump=.25, bscale=5 if w else 60, detail=10)
    if w:
        for i in range(-5, 7):
            bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(14, .985, .2), verts=bm.verts); bmesh.ops.bevel(bm, geom=list(bm.edges), offset=.012, segments=2, affect='EDGES', profile=.5)
            bmesh.ops.translate(bm, vec=(i * 1.37, i * 2.1, 0), verts=bm.verts); put(from_bm(bm, [mt], False), (-i * 1.37, i - i * 2.1, -.1))
    else: bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=9); put(from_bm(bm, [mt]), (0, 0, 0))
def board(loc=(0, 0, 0), size=(2.5, 1.7, .1), rot=.12):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts); es = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > .01]
    bmesh.ops.bevel(bm, geom=es, offset=.18, segments=10, affect='EDGES', profile=.5); bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 1], offset=.015, segments=3, affect='EDGES', profile=.5)
    put(from_bm(bm, [mat('board', '#a8743f', '#d3a469', rough=.5, scale=1.6, stretch=(1, 11, 1), detail=10, bump=.12, bscale=9)], False), (loc[0], loc[1], size[2] / 2), (0, 0, rot))

# ---------- Verteilen ----------
def scatter(fns, count, area, dist, z, tilt=.5, s=(.92, 1.08), sink=0., flat=False, taken=None):
    """Poisson-artig verteilen; area(): zufälliger (x, y), z(x, y): Höhe. taken: Liste (x, y, dist) zum Freihalten."""
    pts = taken if taken is not None else []; n = 0
    for _ in range(count * 60):
        if n >= count: break
        x, y = area()
        if any((x - a) ** 2 + (y - b) ** 2 < ((dist + d) / 2) ** 2 for a, b, d in pts): continue
        pts.append((x, y, dist)); n += 1; k = R.uniform(*s)
        put(R.choice(fns), (x, y, z(x, y) - sink), (R.uniform(-tilt, tilt), R.uniform(-tilt, tilt), R.uniform(0, 6.28)), k)
    return pts
def disc(r, cx=0, cy=0, r0=0.):
    def f(): q = math.sqrt(R.uniform((r0 / r) ** 2, 1)) * r; a = R.uniform(0, 6.283); return cx + q * math.cos(a), cy + q * math.sin(a)
    return f
def band(x0, x1, ry, rot=0.):
    """Streifen quer über die Schale"""
    def f():
        x = R.uniform(x0, x1); y = R.gauss(0, .45) * ry; c, s = math.cos(rot), math.sin(rot); return x * c - y * s, x * s + y * c
    return f
def pile(fns, count, r, z0, height, tilt=3.14, cx=0, cy=0, s=(.85, 1.15), pw=2.):
    """Haufen: Stücke in der Kuppel z0 + height*(1-(q/r)^pw), Oberfläche dicht belegt"""
    for i in range(count):
        q = math.sqrt(R.random()) * r; a = R.uniform(0, 6.283); top = height * (1 - (q / r) ** pw); z = z0 + top * (R.random() ** .25)
        put(R.choice(fns), (cx + q * math.cos(a), cy + q * math.sin(a), z), (R.uniform(-tilt, tilt), R.uniform(-tilt, tilt), R.uniform(0, 6.28)), R.uniform(*s))

# ---------- Licht, Kamera, Rendern ----------
def shoot(path, target=(0, 0, .3), dist=4.6, elev=48, az=-90, lens=62, samples=48, fstop=3.2, res=(900, 563), warm=1.0):
    sc = C.scene; w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.75, .85, 1, 1); bg.inputs[1].default_value = .28
    def area(loc, size, power, col):
        l = bpy.data.lights.new('l', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = size; l.energy = power; l.color = col; o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area((-3.2, 2.6, 3.2), (2.2, 2.2), 230, (1, .93, .84)); area((3.6, -1.6, 3.0), (3, 3), 38, (.86, .92, 1)); area((.5, 4, 1.6), (3, 1), 60, (1, .95, .9))
    e, a = math.radians(elev), math.radians(az); t = Vector(target); loc = t + dist * Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))
    cd = bpy.data.cameras.new('c'); cd.lens = lens; cd.dof.use_dof = True; cd.dof.focus_distance = dist - .25; cd.dof.aperture_fstop = fstop * .1; co = bpy.data.objects.new('c', cd); sc.collection.objects.link(co); co.location = loc; co.rotation_euler = (t - loc).to_track_quat('-Z', 'Y').to_euler(); sc.camera = co
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6; sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = .12
    sc.render.resolution_x, sc.render.resolution_y = res; sc.render.resolution_percentage = 100; sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = path; bpy.ops.render.render(write_still=True)
