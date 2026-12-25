"""Badges of steel, brass and enamel, for what a player has done. The milestones that give them are in
src/collection/catalog.ts. A badge is layers of flat shapes with beveled edges that face the camera. Shapes are drawn as
the viewer sees them: x to the right, y up, about 100 high, with the middle at 0, 0."""
import math
from scene import CENTER, SKY, finish, lamps
from mathutils import Vector
import kit, materials, preview

WEAR = {
    'steel': dict(col='#8a919b', rough=.30),
    'brass': dict(col='#a58545', rough=.32),
    'metal': dict(col='#8d96a1', metal=.72, rough=.30, wear=.3, grime=.38),
    'white': dict(col='#c8c3b5', wear=.35, grime=.45),
    'paint': dict(rough=.34, wear=.3, grime=.4, metal=.15),
    'dark': dict(col='#24262c'),
}


# ---- outlines

def flip(p):
    return [(-x, y) for x, y in reversed(p)]


def moved(p, dx, dy, k=1.0):
    return [(x * k + dx, y * k + dy) for x, y in p]


def turned(p, deg, k=1.0, at=(0, 0)):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [((x * c - y * s) * k + at[0], (x * s + y * c) * k + at[1]) for x, y in p]


def grow(p, d):
    """The outline, `d` larger on every side."""
    n = len(p)
    turn = 1 if sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(n)) > 0 else -1
    out = []
    for i in range(n):
        a, b, c = Vector(p[i - 1]), Vector(p[i]), Vector(p[(i + 1) % n])
        u, v = (b - a).normalized(), (c - b).normalized()
        m, q = Vector((u.y, -u.x)) * turn, Vector((v.y, -v.x)) * turn
        k = d / max(.35, 1 + m.dot(q))
        out.append((b.x + (m.x + q.x) * k, b.y + (m.y + q.y) * k))
    return out


def octagon(r):
    return [(r * math.cos(math.radians(45 * i + 22.5)), r * math.sin(math.radians(45 * i + 22.5))) for i in range(8)]


def star(points, far, near):
    return [((near if i % 2 else far) * math.sin(math.pi * i / points), (near if i % 2 else far) * math.cos(math.pi * i / points)) for i in range(2 * points)]


def chevron(y, wide, drop, thick):
    return [(0, y), (wide, y - drop), (wide, y - drop - thick), (0, y - thick), (-wide, y - drop - thick), (-wide, y - drop)]


class Badge:
    """`x` is how far a layer stands out toward the viewer, in the units of the scene, where 1 is 100 of the drawing."""

    def __init__(self):
        self.B = kit.Builder(['all'])

    def flat(self, p, x, thick, mat, bevel=.010):
        self.B.prism('all', [(a / 100, b / 100) for a, b in p], thick, mat, plane='yz', at=(x, 0, CENTER.z), bevel=bevel)

    def both(self, p, *a, **k):
        self.flat(p, *a, **k)
        self.flat(flip(p), *a, **k)

    def ring(self, near, far, x, thick, mat):
        for q in range(4):  # in quarters, because an outline cannot have a hole
            t = [math.radians(90 * q + 7.5 * i) for i in range(13)]
            self.flat([(far * math.cos(a), far * math.sin(a)) for a in t] + [(near * math.cos(a), near * math.sin(a)) for a in reversed(t)], x, thick, mat, bevel=0)

    def dome(self, r, x, high, mat, at=(0, 0), n=28):
        r /= 100
        self.B.lathe('all', [(x, r), (x + high * .5, r * .86), (x + high * .85, r * .5), (x + high, .001)], mat, axis='x', at=(0, at[0] / 100, CENTER.z + at[1] / 100), n=n)

    def gem(self, p, x, middle, edge, mat):
        """Faces that rise from the outline to one point in the middle."""
        on = lambda h, q: (x + h, q[0] / 100, CENTER.z + q[1] / 100)
        o = (sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p))
        for a, c in zip(p, p[1:] + p[:1]):
            self.B.loft('all', [[on(-.02, q) for q in (o, a, c)], [on(middle, o), on(edge, a), on(edge, c)]], mat, bevel=0)

    def rod(self, a, b, r, x, mat, n=16):
        """A round bar between two points of the drawing."""
        d = Vector((b[0] - a[0], b[1] - a[1])) / 100
        self.B.lathe('all', [(0, r / 100), (d.length, r / 100)], mat, at=(x, a[0] / 100, CENTER.z + a[1] / 100), r=(-math.degrees(math.atan2(d.x, d.y)), 0, 0), n=n, bevel=.004)


# ---- the badges

RIFLE = [(-50, -7), (-50, 5), (-30, 7), (-26, 9), (4, 9), (6, 6), (22, 6), (22, 4), (46, 4), (46, 6), (52, 6), (52, -1), (46, -1), (46, 1), (22, 1), (20, -2), (6, -3), (3, -14), (-4, -14), (-3, -3), (-13, -3), (-18, -13), (-25, -13), (-21, -2), (-34, -3)]
BLADE = [(-3.2, -24), (-3.2, 34), (0, 42), (3.2, 34), (3.2, -24)]
HILT = [(-13, -24), (-13, -28), (-3, -29.5), (-2.6, -40), (2.6, -40), (3, -29.5), (13, -28), (13, -24)]
LEAF = [(-9, 0), (-3, 4.6), (4, 4.2), (11, 0), (4, -4.2), (-3, -4.6)]


def rifles(b):
    """Two rifles behind a shield."""
    gun = turned(RIFLE, 40, 1.15, (0, 2))
    b.flat(gun, -.050, .050, 'steel')
    b.flat(flip(gun), -.110, .050, 'steel')
    shield = [(-18, 17), (0, 22), (18, 17), (17.2, -4), (10.8, -15.5), (0, -23), (-10.8, -15.5), (-17.2, -4)]
    b.flat(grow(shield, 4.5), .0, .060, 'brass', bevel=.014)
    b.flat(shield, .028, .050, 'paint', bevel=.012)
    for k in range(2):
        b.flat(chevron(10.5 - 10.5 * k, 12, 7.8, 6.5), .062, .034, 'white', bevel=.006)


def laurels(b):
    """Leaves around the sign of a sergeant."""
    for k in range(8):
        a = -62 + 19.5 * k
        at = (38 * math.cos(math.radians(a)), 38 * math.sin(math.radians(a)))
        b.both(turned(LEAF, a + 66, 1.0, at), .0, .034, 'brass', bevel=.008)
        b.both(turned(LEAF, a + 116, .72, (at[0] * .84, at[1] * .84)), -.02, .030, 'steel', bevel=.006)
    for k in range(3):
        c = chevron(22 - 14 * k, 21, 14, 8)
        b.flat(grow(c, 1.4), .010, .040, 'dark', bevel=.006)
        b.flat(c, .034, .050, 'paint' if k else 'white')


def wings(b):
    """A swept wing with an engine."""
    w = [(0, 37), (43, -17), (41, -31), (8, -9), (0, -15), (-8, -9), (-41, -31), (-43, -17)]
    b.flat(grow(w, 3.5), -.02, .070, 'steel', bevel=.014)
    b.both([(1.6, 30), (38.5, -16.5), (37.5, -24.5), (8.5, -4.5), (1.6, -9)], .030, .050, 'paint', bevel=.012)
    for k in range(3):
        x, y = 12 + 9 * k, -2 - 7.5 * k
        b.both([(x, y + 12), (x + 5, y + 5), (x + 4, y - 3), (x - 1, y + 3)], .056, .020, 'white', bevel=.004)
    b.flat(grow([(0, -20), (12, -13), (9, -37), (0, -29), (-9, -37), (-12, -13)], 1.5), .010, .070, 'brass', bevel=.012)


def north_star(b):
    """A star with four points in a ring."""
    b.ring(30, 38, -.02, .070, 'steel')
    b.ring(38, 40, -.03, .050, 'brass')
    b.ring(27.5, 30, -.03, .040, 'dark')
    for q in range(4):
        b.flat(turned([(-3.6, 26), (3.6, 26), (3.6, 47), (0, 50), (-3.6, 47)], 90 * q), .012, .060, 'brass')
    b.flat(turned(grow(star(4, 25, 8.2), 1.6), 45, .72), .0, .040, 'metal', bevel=.008)
    b.gem(star(4, 25, 8.2), .0, .085, .018, 'paint')


def lightning(b):
    """Lightning between swept blades."""
    for k in range(3):
        y, far = 17 - 13 * k, 47 - 7 * k
        b.both([(8, y - 3), (far, y + 12), (far - 2, y + 4.5), (far - 9, y - 1), (10, y - 13)], -.02 - .012 * k, .045, 'steel')
    b.ring(23, 26, .0, .060, 'brass')
    b.dome(23, -.01, .030, 'paint')
    flash = [(6, 44), (-13, 2), (-1.5, 2), (-7, -42), (14, 9), (2.5, 9), (15, 44)]
    b.flat(grow(flash, 1.8), .050, .040, 'dark', bevel=.006)
    b.flat(flash, .076, .050, 'brass', bevel=.012)


def mended(b):
    """A broken shield, put together again with brass."""
    shield = [(-30, 32), (0, 40), (30, 32), (28.5, -6), (18, -27), (0, -41), (-18, -27), (-28.5, -6)]
    b.flat(grow(shield, 4), -.02, .060, 'steel', bevel=.014)
    crack = [(17, 35.4), (8, 20), (13, 8), (-3, -1), (2, -14), (-11, -22), (-12, -31.6)]
    b.flat(moved(shield[:2] + crack + shield[6:], -1.2, .4, .955), .022, .050, 'paint')
    b.flat(moved(shield[2:6] + crack[::-1], 1.2, -.4, .955), .022, .050, 'paint')
    for p, q in zip(crack, crack[1:]):
        d = Vector((q[0] - p[0], q[1] - p[1])).normalized()
        n, e = Vector((-d.y, d.x)) * 2.6, d * 1.6
        b.flat([tuple(Vector(p) + n - e), tuple(Vector(p) - n - e), tuple(Vector(q) - n + e), tuple(Vector(q) + n + e)], .044, .036, 'brass', bevel=.006)
    for at in crack[1:-1]:
        b.flat(moved(octagon(3.6), *at), .046, .040, 'brass', bevel=.006)
    for at in ((-18, 14), (18, -10), (-13, -10), (22, 18)):
        b.dome(2.4, .040, .022, 'steel', at=at, n=12)


def valor(b):
    """A star of brass on enamel, with rays."""
    b.flat(star(16, 47, 37), -.05, .040, 'steel', bevel=.008)
    b.ring(31.5, 35.5, -.005, .060, 'brass')
    b.dome(31.5, -.03, .035, 'paint')
    b.gem(star(5, 30, 12.4), .020, .110, .030, 'brass')
    for i in range(5):
        a = math.radians(72 * i + 36)
        b.dome(2.6, .012, .024, 'white', at=(24 * math.sin(a), 24 * math.cos(a)), n=12)


def storm(b):
    """A storm seen from above, on two crossed swords."""
    for side, x in ((lambda p: p, 0), (flip, -.02)):
        b.flat(side(turned(BLADE, 44, 1.30)), -.045 + x, .034, 'steel', bevel=.012)
        b.flat(side(turned(HILT, 44, 1.30)), -.040 + x, .050, 'brass', bevel=.008)
    b.flat(octagon(25), .0, .060, 'brass', bevel=.012)
    b.flat(octagon(21.5), .028, .050, 'paint')
    for k in range(3):
        arm = [(math.radians(120 * k + 210 * t), 4.5 + 13 * t, 3.4 * (1 - t) ** .7 + .5) for t in (i / 8 for i in range(9))]
        b.flat([((r + w) * math.cos(a), (r + w) * math.sin(a)) for a, r, w in arm] + [((r - w) * math.cos(a), (r - w) * math.sin(a)) for a, r, w in reversed(arm)], .062, .030, 'white', bevel=.004)


def sledgehammer(b):
    """A sledgehammer through a plate."""
    hit = (13, 13)
    b.flat(grow(octagon(42), 2.5), -.10, .040, 'dark', bevel=.006)
    rim = octagon(42)
    # the plate, burst into pieces around the blow
    for i, (p, q) in enumerate(zip(rim, rim[1:] + rim[:1])):
        inner = [(hit[0] + (v[0] - hit[0]) * k, hit[1] + (v[1] - hit[1]) * k) for v, k in ((q, .74), (p, .74))]
        b.flat(moved(grow([p, q, *inner], -.7), 0, 0), -.055 + .008 * (i % 3), .050, 'steel', bevel=.010)
        near = [(hit[0] + (v[0] - hit[0]) * .70, hit[1] + (v[1] - hit[1]) * .70) for v in (p, q)]
        mid = ((near[0][0] + near[1][0]) / 2, (near[0][1] + near[1][1]) / 2)
        for j, (u, v) in enumerate(((near[0], mid), (mid, near[1]))):
            b.flat(grow([hit, u, v], -.6), -.060 + .010 * ((i * 2 + j * 3) % 4), .040, 'paint', bevel=.005)
    # the hammer
    foot, top = (-33, -36), (15, 19)
    b.rod(foot, top, 3.6, .10, 'dark')
    b.rod(foot, (foot[0] + 5, foot[1] + 5.7), 4.8, .10, 'brass')
    way = Vector((top[0] - foot[0], top[1] - foot[1])).normalized()
    across = Vector((way.y, -way.x))
    mid = Vector(top)
    for a, c, r, mat in ((-19, 19, 10.5, 'steel'), (-24, -18, 12, 'metal'), (18, 24, 12, 'metal'), (-6, 6, 11.4, 'brass')):
        b.rod(tuple(mid + across * a), tuple(mid + across * c), r, .10, mat, n=8)


def crown(b):
    """A crown on the arena."""
    b.flat(grow(octagon(42), 4), -.09, .050, 'steel', bevel=.012)
    b.flat(octagon(42), -.066, .040, 'brass')
    b.flat(octagon(38.5), -.048, .034, 'paint', bevel=.008)
    b.flat([(-25, -15), (-29, 13), (-16.5, 1), (-11.5, 20), (-5.5, 4), (0, 27), (5.5, 4), (11.5, 20), (16.5, 1), (29, 13), (25, -15)], .010, .060, 'brass', bevel=.012)
    b.flat([(-25.5, -22), (-25.5, -12.5), (25.5, -12.5), (25.5, -22)], .026, .080, 'brass', bevel=.012)
    for x, y, r in ((-29, 14.5, 2.5), (-11.5, 22, 2.5), (0, 29.5, 3.1), (11.5, 22, 2.5), (29, 14.5, 2.5)):
        b.dome(r, .000, .050, 'brass', at=(x, y), n=16)
    for x in (-16.5, 0, 16.5):
        b.gem([(x, -13.6), (x + 5.4, -17.2), (x, -20.8), (x - 5.4, -17.2)], .066, .032, .006, 'white')


# paint: the enamel. glow: the light in the smoke behind
INSIGNIA = {
    'rifles': dict(make=rifles, paint='#38597a', width=1.24, rim=(1, .78, .52), glow=(92, 78, 60)),
    'laurels': dict(make=laurels, paint='#4d7359', width=1.16, glow=(84, 86, 76)),
    'wings': dict(make=wings, paint='#7d3f3d', width=1.12, glow=(74, 84, 98)),
    'north-star': dict(make=north_star, paint='#a07a3a', width=1.22, rim=(1, .78, .52), glow=(96, 80, 58)),
    'lightning': dict(make=lightning, paint='#3c566e', width=1.18, glow=(76, 88, 104)),
    'mended': dict(make=mended, paint='#2f6a68', width=1.12, glow=(70, 88, 90)),
    'valor': dict(make=valor, paint='#7a2f2f', width=1.16, rim=(1, .78, .52), glow=(102, 78, 56)),
    'storm': dict(make=storm, paint='#54476f', width=1.16, glow=(80, 78, 102)),
    'sledgehammer': dict(make=sledgehammer, paint='#8a4a34', width=1.14, rim=(1, .80, .56), glow=(96, 72, 54)),
    'crown': dict(make=crown, paint='#2f5f94', width=1.14, rim=(1, .80, .56), glow=(100, 84, 60)),
}


def badge(name, res, spp):
    S = INSIGNIA[name]
    s = preview.reset()
    b = Badge()
    S['make'](b)
    ob = b.B.objects([materials.make(n, S['paint'], height=2.0, look=WEAR.get(n)) for n in kit.MATS])['all']
    at = ob.data.attributes.new('bindpos', 'FLOAT_VECTOR', 'POINT')
    at.data.foreach_set('vector', [c for v in ob.data.vertices for c in v.co])
    lamps(s, rim=S.get('rim', SKY), front=640, back=760)
    view = dict(width=S['width'], az=-15, el=7, behind=dict(glow=S['glow'], where=(.5, .45), seed=4))
    return finish(s, CENTER, view, res, spp, shade=False)
