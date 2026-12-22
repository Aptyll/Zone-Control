"""Stepped Board concept: floor, bunker, tower and units as Blender geometry. Shots are in shots.py.
World: x east, y north, z up, origin at the map center, 1 unit = 1 game world unit (map is 200 wide, 8x8 tiles)."""
import math, os, random, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../art/forge/units'))
import bpy
from mathutils import Matrix, Vector
import preview, rig

TILE, N = 25.0, 8
UNIT_OF_RING = ['trooper', 'raider', 'brute', 'sniper']  # RING_SPAWN in src/config.ts
TEAMS = preview.TEAMS                                     # blue, red, amber, green

LOOK = {
    'step': 1.6,                       # how much higher each ring stands than the one outside it
    'gap': 0.17,                       # half-width of the seam between tiles
    'chamfer': 0.30,                   # slab edge bevel
    'lip_w': 0.55, 'lip_h': 0.13,      # small terraces on the rim: one on the outer ring, four in the center
    'lip_run': 0.75,                   # flat run between terraces
    'floor': [.025, .039, .057, .081], # linear gray per ring, dark to light toward the center
    'tint': (.90, 1.0, 1.16),          # cool cast of the gray
    'symbol_gain': 1.55,               # unit symbol brightness against its tile
    'symbol_r': 4.2,
    'border_w': 2.6,
}


def ring(c, r):
    return min(c, r, N - 1 - c, N - 1 - r)


def is_bay(c, r):
    return c in (0, N - 1) and r in (0, N - 1)


def center(c, r):
    """Tile (column, row), row 0 at the top of the screen like the game."""
    return (c - 3.5) * TILE, (3.5 - r) * TILE


def ground(x, y):
    """Visual floor height, with the step eased so walking units do not pop."""
    d = 100 - max(abs(x), abs(y))
    z = 0
    for k in (1, 2, 3):
        t = max(0, min(1, (d - k * TILE) / 1.2 + .5))
        z += LOOK['step'] * t
    return z


# ---------- materials ----------
_m = {}


def mat(name, col=(.05, .05, .05), rough=.7, metal=0., emit=None, power=0., grain=0.):
    if name in _m:
        return _m[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*col, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    p.inputs['Specular IOR Level'].default_value = .3
    if emit:
        p.inputs['Emission Color'].default_value = (*emit, 1)
        p.inputs['Emission Strength'].default_value = power
    if grain:
        # only a trace of surface: one broad and one fine value drift
        g = nt.nodes.new('ShaderNodeNewGeometry')
        acc = None
        for scale, amt in ((.09, grain), (3.5, grain * .5)):
            n = nt.nodes.new('ShaderNodeTexNoise')
            n.inputs['Scale'].default_value = scale
            nt.links.new(g.outputs['Position'], n.inputs['Vector'])
            r = nt.nodes.new('ShaderNodeMapRange')
            r.inputs[1].default_value, r.inputs[2].default_value = .3, .7
            r.inputs[3].default_value, r.inputs[4].default_value = 1 - amt, 1 + amt
            nt.links.new(n.outputs[0], r.inputs[0])
            if acc is None:
                acc = r.outputs[0]
            else:
                mu = nt.nodes.new('ShaderNodeMath')
                mu.operation = 'MULTIPLY'
                nt.links.new(acc, mu.inputs[0]); nt.links.new(r.outputs[0], mu.inputs[1])
                acc = mu.outputs[0]
        vm = nt.nodes.new('ShaderNodeVectorMath')
        vm.operation = 'SCALE'
        vm.inputs[0].default_value = col
        nt.links.new(acc, vm.inputs['Scale'])
        nt.links.new(vm.outputs[0], p.inputs['Base Color'])
    _m[name] = m
    return m


def gray(v):
    return tuple(v * t for t in LOOK['tint'])


def lin(hexcol):
    return tuple(((int(hexcol[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (1, 3, 5))


def floor_mat(r):
    return mat(f'floor{r}', gray(LOOK['floor'][r]), .72, grain=.05)


def team_paint(t):
    return mat(f'paint{t}', tuple(v * .62 for v in lin(TEAMS[t])), .5, grain=.03)


def team_line(t, power=1.1):
    return mat(f'line{t}{power}', (0, 0, 0), .6, emit=lin(TEAMS[t]), power=power)


# ---------- mesh helpers ----------
def obj(name, verts, faces, material, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if parent:
        o.parent = parent
    return o


def octo(hx, hy, cut):
    """Rectangle with small cut corners, counter-clockwise."""
    c = cut
    return [(hx, -hy + c), (hx, hy - c), (hx - c, hy), (-hx + c, hy), (-hx, hy - c), (-hx, -hy + c), (-hx + c, -hy), (hx - c, -hy)]


def loft(name, loops, material, parent=None):
    """Closed solid through a list of (outline, z) with equal point counts, bottom to top."""
    n = len(loops[0][0])
    v = [(x, y, z) for pts, z in loops for x, y in pts]
    f = [tuple(range(n))[::-1]]
    for k in range(len(loops) - 1):
        f += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    f.append(tuple(range((len(loops) - 1) * n, len(loops) * n)))
    return obj(name, v, f, material, parent)


def shift(pts, x, y):
    return [(a + x, b + y) for a, b in pts]


def box(x0, x1, y0, y1, z0, z1, material, parent=None, bev=.08):
    cx, cy, hx, hy = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2
    L = [(shift(octo(hx, hy, bev), cx, cy), z0), (shift(octo(hx, hy, bev), cx, cy), z1 - bev),
         (shift(octo(hx - bev, hy - bev, bev * .6), cx, cy), z1)]
    return loft('box', L, material, parent)


def band(outer, inner, z, material, parent=None):
    n = len(outer)
    return obj('band', [(x, y, z) for x, y in outer + inner], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], material, parent)


def outline(kind, r):
    """The game's unit shapes (src/render/shapes.ts), pointing up the screen."""
    if kind == 'trooper':
        return [(r * .95 * math.cos(a / 64 * math.tau), r * .95 * math.sin(a / 64 * math.tau)) for a in range(64)]
    if kind == 'raider':
        return [(0, r * 1.15), (-r * .95, -r * .85), (0, -r * .4), (r * .95, -r * .85)]
    if kind == 'brute':
        k = r * .84
        return [(k, k), (-k, k), (-k, -k), (k, -k)]
    return [(0, r * 1.3), (-r * .8, 0), (0, -r * 1.3), (r * .8, 0)]  # sniper


def inset(pts, d):
    """Offset a counter-clockwise outline inward by d."""
    out, n = [], len(pts)
    for i in range(n):
        a, b, c = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % n])
        e1, e2 = (b - a).normalized(), (c - b).normalized()
        n1, n2 = Vector((-e1.y, e1.x)), Vector((-e2.y, e2.x))
        m = (n1 + n2).normalized()
        p = b + m * (d / max(.25, m.dot(n1)))
        out.append((p.x, p.y))
    return out


def symbol(kind, x, y, z, r, material, parent=None, weight=.17, core=True):
    o = outline(kind, r)
    if weight >= 1:  # solid
        q = shift(o, x, y)
        return obj('mark', [(a, b, z) for a, b in q] + [(x, y, z)], [(i, (i + 1) % len(q), len(q)) for i in range(len(q))], material, parent)
    band(shift(o, x, y), shift(inset(o, r * weight), x, y), z, material, parent)
    if core:
        q = shift([(a * .48, b * .48) for a, b in o], x, y)
        n = len(q)
        cx, cy = x, y
        obj('core', [(a, b, z) for a, b in q] + [(cx, cy, z)], [(i, (i + 1) % n, n) for i in range(n)], material, parent)


# ---------- floor ----------
def tile(c, r, owner=None, hole=None, sym=True):
    k = ring(c, r)
    x, y = center(c, r)
    L, z = LOOK, ring(c, r) * LOOK['step']
    h = TILE / 2 - L['gap']
    m = floor_mat(k)
    # rim terraces climb inward; the walking surface ends up at z
    lips = k + 1
    prof = [(h, -3.5), (h, z - L['chamfer'] - lips * L['lip_h']), (h - L['chamfer'], z - lips * L['lip_h'])]
    d = h - L['chamfer']
    for i in range(lips):
        d -= L['lip_run']
        prof.append((d, z - (lips - i) * L['lip_h']))
        d -= L['lip_h'] * 1.2
        prof.append((d, z - (lips - i - 1) * L['lip_h']))
    o = loft('tile', [(shift(octo(q, q, 1.1 - (h - q) * .1), x, y), zz) for q, zz in prof], m)
    if hole:
        hx0, hx1, hy0, hy1 = hole
        cut = loft('cut', [(shift(octo((hx1 - hx0) / 2, (hy1 - hy0) / 2, .02), (hx0 + hx1) / 2, (hy0 + hy1) / 2), zz) for zz in (z - 3, z + 2)], m)
        b = o.modifiers.new('hole', 'BOOLEAN')
        b.operation, b.object = 'DIFFERENCE', cut
        cut.hide_render = True
    if owner is not None:
        q = d - .35
        band(shift(octo(q, q, 1.0), x, y), shift(octo(q - .2, q - .2, .92), x, y), z + .012, team_line(owner))
    if sym:
        g = gray(L['floor'][k] * L['symbol_gain'])
        symbol(UNIT_OF_RING[k], x, y, z + .01, L['symbol_r'], mat(f'sym{k}', g, .6))
    return o


def bay(c, r, team):
    """Upgrade bay: a sunken, darker pad in the cut corner. Not walkable, so it reads as lower and closed off."""
    x, y = center(c, r)
    h = TILE / 2 - LOOK['gap']
    m = mat('bay', gray(.016), .8)
    loft('bay', [(shift(octo(h, h, .8), x, y), -3.5), (shift(octo(h, h, .8), x, y), -1.7)], m)
    wall = mat('baywall', gray(.026), .7)
    band_h = [(h, -1.7), (h, -.5), (h - .7, -.5), (h - 1.3, -1.68)]
    v, f = [], []
    for q, zz in band_h:
        v += [(a + x, b + y, zz) for a, b in octo(q, q, 1)]
    for k in range(3):
        f += [(k * 8 + i, k * 8 + (i + 1) % 8, (k + 1) * 8 + (i + 1) % 8, (k + 1) * 8 + i) for i in range(8)]
    obj('baywall', v, f, wall)
    pad = mat('pad', gray(.04), .65)
    P = [(7 * math.cos((i + .5) / 8 * math.tau), 7 * math.sin((i + .5) / 8 * math.tau)) for i in range(8)]
    loft('pad', [(shift(P, x, y), -1.7), (shift(P, x, y), -1.3), (shift(inset(P, .3), x, y), -1.1)], pad)
    band(shift(inset(P, .7), x, y), shift(inset(P, .95), x, y), -1.09, team_line(team, .8))
    arrow = [(0, 3.2), (-2.6, .5), (-1.1, .5), (-1.1, -2.8), (1.1, -2.8), (1.1, .5), (2.6, .5)]
    obj('arrow', [(a + x, b + y, -1.09) for a, b in arrow], [(0, 1, 6), (2, 3, 4, 5)], mat('arrow', gray(.13), .6))


def board(bunkers=(), symbols=True):
    """bunkers: list of dicts with tile, team, lift (0 down to 1 up), at (offset inside the tile)."""
    own = {b['tile']: b for b in bunkers}
    for r in range(N):
        for c in range(N):
            if is_bay(c, r):
                bay(c, r, {(0, 7): 0, (0, 0): 1, (7, 0): 2, (7, 7): 3}[(c, r)])
                continue
            b = own.get((c, r))
            hole = None
            if b:
                x, y = center(c, r)
                dx, dy = b.get('at', (0, 0))
                hole = (x + dx - 1.95, x + dx + 1.95, y + dy - 2.95, y + dy - .1)
            tile(c, r, b and b['team'], hole, symbols and not b)
            if b:
                bunker(x + dx, y + dy, ring(c, r), b['team'], b.get('lift', 1))
    dark = mat('border', gray(.011), .6)
    w = LOOK['border_w']
    v, f = [], []
    for q, zz in ((100.1, -3), (100.1, -.9), (100.1 + w * .85, -.9), (100.1 + w, -1.3), (100.1 + w, -6)):
        v += [(a, b, zz) for a, b in octo(q, q, 1.5)]
    for k in range(4):
        f += [(k * 8 + i, (k + 1) * 8 + i, (k + 1) * 8 + (i + 1) % 8, k * 8 + (i + 1) % 8) for i in range(8)]
    obj('border', v, f, dark)
    obj('under', [(-101, -101, -3.4), (101, -101, -3.4), (101, 101, -3.4), (-101, 101, -3.4)], [(0, 1, 2, 3)], mat('under', (.003, .003, .004), .9))
    obj('void', [(-900, -900, -9), (900, -900, -9), (900, 900, -9), (-900, 900, -9)], [(0, 1, 2, 3)], mat('void', (.0022, .0026, .0034), 1))
    tower()


def tower():
    """The neutral watchtower where the four center tiles meet."""
    z = 3 * LOOK['step']
    m, d = mat('tw', gray(.075), .6), mat('twd', gray(.02), .6)
    circ = lambda r: [(r * math.cos(i / 48 * math.tau), r * math.sin(i / 48 * math.tau)) for i in range(48)]
    loft('t0', [(circ(3.4), z - 1.5), (circ(3.4), z + .1), (circ(3.2), z + .25)], m)
    loft('t1', [(circ(1.8), z), (circ(1.5), z + 2.6), (circ(1.1), z + 2.9)], d)
    loft('t2', [(circ(1.3), z + 2.8), (circ(1.75), z + 3.3), (circ(1.75), z + 3.6), (circ(1.5), z + 3.8)], m)
    for a, zz in ((2.75, .26), (1.2, 3.81)):
        band(circ(a), circ(a - .16), z + zz, mat('neutral', (0, 0, 0), .5, emit=(.75, .85, 1), power=.6))


# ---------- bunker ----------
def bunker(x, y, k, team, lift):
    """6x6 footprint, same as the game. Closed armored back with the team roof, open lift bay in front (toward the camera)."""
    e = bpy.data.objects.new('bunker', None)
    bpy.context.scene.collection.objects.link(e)
    e.location = (x, y, k * LOOK['step'])
    shell = mat('shell', gray(.105), .48, grain=.03)
    shade = mat('shade', gray(.030), .55)
    glow = mat('glow', gray(.02), .7, emit=(.62, .80, 1), power=.5)  # the doorway is lit from inside
    lamp = mat('lamp', (0, 0, 0), .5, emit=(.80, .90, 1), power=5.5)
    paint, line = team_paint(team), team_line(team, 2.2)
    # slot the block rose out of
    band(octo(3.2, 3.2, .45), octo(2.9, 2.9, .4), .014, mat('slot', (.002, .002, .002), .9), e)
    # back block: side walls, back wall, roof slab, so the front is a real opening
    H = 2.75
    T = H - .5
    for s in (-1, 1):  # sloped side walls
        v = [(s * p, q, zz) for q in (-.28, 3) for p, zz in ((2.0, -.6), (3, -.6), (3, .5), (2.55, T), (2.0, T))]
        obj('side', v, [(0, 1, 2, 3, 4)[::s], (9, 8, 7, 6, 5)[::s]] + [((i, 5 + i, 5 + (i + 1) % 5, (i + 1) % 5))[::s] for i in range(5)], shell, e)
        # a raised rib breaks up each wall
        v = [(s * p, q, zz) for q in (.9, 1.9) for p, zz in ((2.5, .45), (3.12, .45), (2.66, T - .1), (2.4, T - .1))]
        obj('rib', v, [(0, 1, 2, 3)[::s], (7, 6, 5, 4)[::s]] + [((i, 4 + i, 4 + (i + 1) % 4, (i + 1) % 4))[::s] for i in range(4)], shell, e)
    v = [(p, q, zz) for p in (-3, 3) for q, zz in ((1.6, -.6), (3, -.6), (3, .5), (2.55, T), (1.6, T))]
    v = [((p / 3 * 2.55 if zz == T else p), q, zz) for p, q, zz in v]
    obj('back', v, [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5)] + [(i, 5 + i, 5 + (i + 1) % 5, (i + 1) % 5) for i in range(5)], shell, e)
    obj('inwall', [(-2, 1.58, -3), (2, 1.58, -3), (2, 1.58, 2.3), (-2, 1.58, 2.3)], [(0, 1, 2, 3)], glow, e)
    obj('infloor', [(-2, -.1, .02), (2, -.1, .02), (2, 1.6, .02), (-2, 1.6, .02)], [(0, 1, 2, 3)], shade, e)
    r = lambda hx, y0, y1, c: shift(octo(hx, (y1 - y0) / 2, c), 0, (y0 + y1) / 2)
    loft('roof', [(r(2.62, -.3, 2.62, .4), H - .55), (r(2.62, -.3, 2.62, .4), H - .2), (r(2.4, -.08, 2.4, .36), H)], shell, e)
    loft('panel', [(r(2.18, .1, 2.2, .3), H - .02), (r(2.18, .1, 2.2, .3), H + .05), (r(2.1, .18, 2.12, .28), H + .1)], paint, e)
    symbol(UNIT_OF_RING[k], 0, 1.15, H + .112, .85, mat('mark', (.80, .84, .88), .5), e, weight=1)
    # arms: slope down from the roof to the exit
    for s in (-1, 1):
        a, b = sorted((s * 2.0, s * 3.0))
        pts = [(-3, -.6), (-3, .55), (-2.75, .8), (-.3, 2.15), (-.3, -.6)]
        v = [(a + .0, p, q) for p, q in pts] + [(b, p, q) for p, q in pts]
        o = obj('arm', v, [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5)] + [(i, 5 + i, 5 + (i + 1) % 5, (i + 1) % 5) for i in range(5)], shell, e)
        bv = o.modifiers.new('b', 'BEVEL')
        bv.width, bv.segments = .07, 2
        # team strip along the arm
        t0, t1 = s * 2.38, s * 2.62
        ty, tz = lambda q: -2.6 + q * 2.1, lambda q: .8 + (.15 + q * 2.1) * (1.35 / 2.45) + .012
        obj('strip', [(t0, ty(0), tz(0)), (t1, ty(0), tz(0)), (t1, ty(1), tz(1)), (t0, ty(1), tz(1))], [(0, 1, 2, 3)], line, e)
        # guide lights leading out of the exit
        for i in range(3):
            yy = -3.75 - i * .85
            xx = s * 1.9
            obj('guide', [(xx - .1, yy - .24, .016), (xx + .1, yy - .24, .016), (xx + .1, yy + .24, .016), (xx - .1, yy + .24, .016)], [(0, 1, 2, 3)],
                mat(f'guide{team}{i}', (0, 0, 0), .5, emit=lin(TEAMS[team]), power=2.4 - i * .7), e)
    # shaft walls with level lights
    for a, b in (((-1.95, -2.95), (-1.95, -.1)), ((-1.95, -.1), (1.95, -.1)), ((1.95, -.1), (1.95, -2.95)), ((1.95, -2.95), (-1.95, -2.95))):
        obj('shaft', [(*a, -3), (*b, -3), (*b, 0.0), (*a, 0.0)], [(0, 1, 2, 3)], shade, e)
    for zz in (-.55, -1.35, -2.15):
        obj('lv', [(-1.8, -.13, zz), (1.8, -.13, zz), (1.8, -.13, zz + .09), (-1.8, -.13, zz + .09)], [(0, 1, 2, 3)], lamp, e)
    obj('head', [(-1.8, -.2, 2.17), (1.8, -.2, 2.17), (1.8, .0, 2.17), (-1.8, .0, 2.17)], [(0, 1, 2, 3)], lamp, e)
    # the lift platform
    z = -2.4 * (1 - lift) + .03
    plate = mat('plate', gray(.13), .5)
    box(-1.86, 1.86, -2.86, -.2, z - .25, z, plate, e, .06)
    P = shift(octo(1.7, 1.17, .12), 0, -1.53)
    band(P, inset(P, .1), z + .012, mat('plateline', (0, 0, 0), .5, emit=(.85, .92, 1), power=1.6), e)
    l = bpy.data.lights.new('spill', 'AREA')
    l.energy, l.size, l.size_y, l.shape, l.color = 45, 3.2, .3, 'RECTANGLE', (.80, .90, 1)
    lo = bpy.data.objects.new('spill', l)
    lo.location, lo.rotation_euler, lo.parent = (0, .5, 2.05), (math.radians(-38), 0, 0), e
    bpy.context.scene.collection.objects.link(lo)


# ---------- units ----------
_built, _poses = {}, {}


def unit(name, team, x, y, yaw, clip='idle', t=0., z=None):
    """Instance of a merged forge unit (art/forge/units). yaw in degrees, 0 faces east. Poses are shared between instances."""
    t = round(t * 12) / 12
    key = (name, team, clip, t)
    if key not in _poses:
        if (name, team) not in _built:
            b = preview.build(name, TEAMS[team])
            for o in b[1].values():
                for c in list(o.users_collection):
                    c.objects.unlink(o)
            _built[(name, team)] = b
        U, obs, _, _ = _built[(name, team)]
        M = rig.solve(U.D, U.CLIPS[clip][0](t))
        col = bpy.data.collections.new('-'.join(map(str, key)))
        for b, o in obs.items():
            q = o.copy()  # keeps the bevel modifiers
            q.matrix_world = M[b]
            col.objects.link(q)
        _poses[key] = col
    e = bpy.data.objects.new('u', None)
    e.instance_type, e.instance_collection = 'COLLECTION', _poses[key]
    e.location = (x, y, ground(x, y) if z is None else z)
    e.rotation_euler = (0, 0, math.radians(yaw))
    bpy.context.scene.collection.objects.link(e)
    return e


# ---------- light and camera ----------
def stage(exposure=0.):
    s = preview.reset()
    _m.clear(); _built.clear(); _poses.clear()
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.62, .78, 1, 1), .55

    def sun(d, en, col, ang):
        l = bpy.data.lights.new('s', 'SUN')
        l.energy, l.color, l.angle = en, col, math.radians(ang)
        o = bpy.data.objects.new('s', l)
        o.rotation_euler = Vector(d).to_track_quat('Z', 'Y').to_euler()
        s.collection.objects.link(o)
    sun((-.75, .28, .9), 3.6, (1, .965, .92), 5)     # key from the upper left: near steps fall into shade, so rings read as raised
    sun((.5, -.9, .8), .75, (.62, .78, 1), 20)       # soft front fill so unit fronts stay readable
    s.view_settings.exposure = exposure
    s.cycles.max_bounces, s.cycles.diffuse_bounces, s.cycles.glossy_bounces = 4, 2, 2
    s.cycles.sample_clamp_indirect = 3
    return s


def camera(s, x, y, zoom, w, h, z=0.):
    """The game's camera: orthographic, 60 degree pitch. zoom is pixels per world unit."""
    c = bpy.data.cameras.new('c')
    c.type, c.ortho_scale, c.clip_end = 'ORTHO', max(w, h) / zoom, 2000
    d = Vector((0, -math.cos(math.radians(60)), math.sin(math.radians(60))))
    o = bpy.data.objects.new('c', c)
    o.location = Vector((x, y, z)) + d * 300
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    s.collection.objects.link(o)
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = w, h
