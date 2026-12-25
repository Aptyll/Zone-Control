"""Armored animal heads for the profile pictures, built from plates like the soldiers (../forge/units/kit.py).

A head is a net of named points and the plates between them. A point is (out, up, forward), about one unit from the
middle of the head to its rim; one half is enough, the other one is its mirror image. Every plate gets a thickness, a
dark gap to its neighbors, beveled edges and wear, so the heads are made of the same stuff as the soldiers.
"""
import math
import bmesh
from mathutils import Matrix, Vector
import kit

SIZE = .42  # of one unit in the net, in the scale of the soldiers
CENTER = 1.4  # height of the middle of the head: the lamps aim there


class Head:
    def __init__(self, points):
        self.B = kit.Builder(['head'])
        self.P = dict(points)

    def at(self, p):
        out, up, fwd = self.P[p] if isinstance(p, str) else p
        return Vector((fwd, out, up)) * SIZE + Vector((0, 0, CENTER))

    def plate(self, *faces, mat='paint', t=.05, gap=.011, bevel=.009, lift=0.0, join=False, back=True, one=False, inside=None, panel=True):
        """One plate of one or more faces, each a string of point names or a list of points.
        join: it goes across the middle in one piece. lift: how far it stands out. one: only on the left side.
        panel: with a shallow frame pressed into it, like the armor of the soldiers."""
        faces = [f.split() if isinstance(f, str) else f for f in faces]
        bm = bmesh.new()
        verts = {}

        def vert(p, side):
            v = self.at(p) if side > 0 else self.at(p) * 1
            v = Vector((v.x, v.y * side, v.z))
            k = tuple(round(c, 5) for c in v)
            if k not in verts:
                verts[k] = bm.verts.new(v)
            return verts[k]
        for f in faces:
            bm.faces.new([vert(p, 1) for p in f])
            if join:
                bm.faces.new([vert(p, -1) for p in f][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        area = sum(f.calc_area() for f in bm.faces)
        mid = sum((f.calc_center_median() * f.calc_area() for f in bm.faces), Vector()) / area
        normal = sum((f.normal * f.calc_area() for f in bm.faces), Vector())
        core = self.at(inside) if inside else Vector((mid.x - .30 * SIZE, 0, CENTER + (mid.z - CENTER) * .35))
        if normal.dot(mid - core) < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.normal_update()
        if back:  # what is seen through the gaps
            under = bm.copy()
            self._thicken(under, .03 * SIZE, (lift - t * .55) * SIZE)
            self._commit(under, 'dark', 0, one or join)
        if gap:
            rim = bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=gap * SIZE, depth=0, use_even_offset=True, use_boundary=True)['faces']
            bmesh.ops.delete(bm, geom=rim, context='FACES')
        self._thicken(bm, t * SIZE, lift * SIZE)
        press = self.B._panels
        if not panel:
            self.B._panels = lambda bm: None
        self._commit(bm, mat, bevel * SIZE, one or join)
        self.B._panels = press

    def _thicken(self, bm, t, lift):
        bm.normal_update()
        out = {v: v.normal.copy() for v in bm.verts}
        for v, n in out.items():
            v.co += n * lift
        top = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])['geom']
        moved = [v for v in top if isinstance(v, bmesh.types.BMVert)]
        bm.verts.ensure_lookup_table()
        near = {tuple(round(c, 6) for c in v.co): n for v, n in out.items()}
        for v in moved:
            v.co -= near[tuple(round(c, 6) for c in v.co)] * t

    def _commit(self, bm, mat, bevel, single):
        if not single:
            self.B._commit('head', bm.copy(), mat, Matrix(), bevel, side=-1)
        self.B._commit('head', bm, mat, Matrix(), bevel)

    def horn(self, path, radii, mat='white', n=8, ribs=0, flat=1.0, both=True):
        """A horn, antler or tusk along a smoothed line of points, thinner towards its end."""
        P = [self.at(p) for p in path]
        steps = 6
        line, rad = [], []
        for i in range(len(P) - 1):
            p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
            for k in range(steps):
                t = k / steps
                line.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
                rad.append(radii[i] + (radii[i + 1] - radii[i]) * t)
        line.append(P[-1])
        rad.append(radii[-1])
        rings = []
        side = Vector((0, 1, 0))
        for i, p in enumerate(line):
            d = (line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]).normalized()
            a = (side - d * side.dot(d)).normalized()
            b = d.cross(a)
            r = rad[i] * SIZE * (1 + (ribs if i % 2 else 0))
            rings.append([tuple(p + a * r * flat * math.cos(q) + b * r * math.sin(q)) for q in (2 * math.pi * (j + .5) / n for j in range(n))])
        for s in ((1, -1) if both else (1,)):
            self.B.loft('head', rings, mat, bevel=0, side=s)

    def neck(self, paint='paint2', width=.62):
        """A ribbed neck in a collar, so that the head sits on something."""
        def ring(up, fwd, out, deep):
            return [tuple(self.at((out * math.cos(q), up, fwd + deep * math.sin(q)))) for q in (2 * math.pi * (j + .5) / 12 for j in range(12))]
        for i in range(5):
            up = -.42 - i * .15
            self.B.loft('head', [ring(up, -.18 - i * .02, width * .78, .46), ring(up - .11, -.18 - i * .02, width * .80, .48)], 'rubber', bevel=.004)
        self.B.loft('head', [ring(-.30, -.16, width * .7, .40), ring(-1.6, -.26, width * .74, .44)], 'dark', bevel=0)
        self.B.loft('head', [ring(-.98, -.24, width * 1.22, .74), ring(-1.10, -.22, width * 1.36, .84), ring(-1.7, -.26, width * 1.9, 1.0)], paint, bevel=.008)
        self.B.loft('head', [ring(-.93, -.24, width * 1.16, .70), ring(-1.02, -.24, width * 1.30, .80)], 'metal', bevel=.006)


    def mark(self, face, shape, mat='dark', lift=.006, **kw):
        """A flat inlay on a four-cornered plate: `shape` in shares of its width (first to second corner) and height."""
        self.mark_on([self.P[p] for p in face.split()], shape, mat, lift, **kw)

    def mark_on(self, face, shape, mat='dark', lift=.006, **kw):
        a, b, c, d = face

        def on(u, v):
            return tuple((a[i] * (1 - u) + b[i] * u) * (1 - v) + (d[i] * (1 - u) + c[i] * u) * v for i in range(3))
        self.plate([on(u, v) for u, v in shape], mat=mat, lift=lift, t=.02, gap=0, bevel=.003, back=False, **kw)

    def skull(self, out=.46, up=(.44, -.34), fwd=(.18, -.5)):
        """A dark body inside, so that nobody looks through the head."""
        rings = []
        for k in range(7):
            q = math.pi * (k + .5) / 7
            z = (up[0] + up[1]) / 2 + (up[0] - up[1]) / 2 * math.cos(q)
            r = math.sin(q)
            mid, half = (fwd[0] + fwd[1]) / 2, (fwd[0] - fwd[1]) / 2
            rings.append([tuple(self.at((out * r * math.cos(a), z, mid + half * r * math.sin(a)))) for a in (2 * math.pi * j / 12 for j in range(12))])
        self.B.loft('head', rings, 'dark', bevel=0)


def middle(points, share):
    """The same outline, smaller, around its middle."""
    m = [sum(v[i] for v in points) / len(points) for i in range(3)]
    return [tuple(m[i] + (v[i] - m[i]) * share for i in range(3)) for v in points]


# ---------------------------------------------------------------- the heads

BEAST = {
    'c0': (0, .50, -.40), 'c1': (0, .60, .00), 'c2': (0, .38, .32), 'c3': (0, .12, .46), 'c4': (0, -.08, .74), 'c5': (0, -.18, 1.04),
    'c7': (0, -.36, 1.10), 'c9': (0, -.52, .92), 'c10': (0, -.60, .52),
    's1': (.24, .57, -.04), 's2': (.09, .15, .46), 's3': (.28, .34, .32), 's4': (.52, .22, .12), 's5': (.56, .38, -.14), 's6': (.26, .52, -.44),
    'e1': (.12, .06, .47), 'e2': (.28, .20, .36), 'e3': (.47, .16, .18), 'e4': (.30, .03, .36),
    'm1': (.16, -.05, .50), 'm2': (.10, -.15, .98), 'm3': (.13, -.32, 1.00), 'm4': (.30, -.26, .44), 'm5': (.28, -.42, .36),
    'k1': (.58, .10, .00), 'k2': (.76, -.02, -.22), 'k3': (.48, -.16, .20), 'k4': (.70, -.40, -.18), 'k5': (.40, -.50, .06),
    'j1': (.10, -.48, .90), 'j2': (.26, -.58, .22),
    'b1': (.54, .34, -.52), 'b2': (.66, -.06, -.58), 'b3': (.52, -.42, -.50),
    'a1': (.16, .54, .02), 'a2': (.44, 1.10, -.14), 'a3': (.60, .42, -.16), 'a4': (.36, .50, -.42),
}


def beast(H, cheek='white', brow='paint2', chin='metal', side='paint', cheeks=True, brow_lift=.03):
    """The face of a fox, a wolf, a cat or a bear: the same plates in other places."""
    p = H.plate
    H.skull()
    p('c1 s1 s3 c2', 'c2 s3 s2 c3')                      # forehead
    p('s1 s5 s4 s3')                                      # temple
    p('c0 c1 s1 s6', mat='paint2', inside=(0, 0, -.2))    # back of the head
    p('s6 s1 s5 b1', mat='paint2', inside=(0, 0, -.2))
    p('s5 b1 b2 k2', mat='paint2', inside=(0, 0, -.2))
    p('s4 s5 k2 k1', mat=side, lift=-.02)
    p('c3 e1 m1 c4', 'c4 m1 m2 c5', join=True)            # bridge of the nose
    p('m1 m4 m3 m2', mat=cheek)                           # side of the muzzle
    p('e1 e2 e3 e4', mat='glow', lift=-.035, t=.03, back=False)
    p('s2 s3 e2 e1', 's3 s4 e3 e2', mat=brow, lift=brow_lift)
    p('e4 e3 k1 k3', 'e1 e4 k3 m4 m1')                    # below the eye
    if cheeks:
        p('k1 k2 k4 k3', mat=cheek)
        p('k2 b2 b3 k4', mat='paint2', inside=(0, 0, -.2))
    p('k3 k4 k5 m4', mat=cheek)
    p('c5 m2 m3 c7', mat='dark', lift=.03, join=True, inside=(0, -.2, .7))  # nose
    p('m3 m4 m5 j1', mat='dark', lift=-.03)               # mouth
    p('j1 m5 j2 c10 c9', mat=chin)                        # jaw


def ear(H, outline, back, inner='dark', share=.60, mat='paint'):
    """An ear: its front, a darker inside, and the sides that go to the point behind it."""
    H.plate(outline, mat=mat, t=.05, inside=(.4, .5, -.7))
    H.plate(middle(outline, share), mat=inner, t=.02, lift=.012, gap=0, back=False, inside=(.4, .5, -.7))
    n = len(outline)
    for i in range(n - 1):
        H.plate([outline[i], outline[i + 1], back], t=.03, inside=middle(outline, 0)[0])


def fox():
    H = Head(BEAST)
    beast(H)
    ear(H, [(.13, .55, .04), (.50, 1.20, -.10), (.62, .44, -.12)], (.34, .52, -.44))
    H.neck()
    return H


def wolf():
    H = Head({**BEAST,
              'c3': (0, .13, .46), 'c4': (0, -.04, .70), 'c5': (0, -.13, .96), 'c7': (0, -.35, 1.00), 'c9': (0, -.54, .84),
              'm1': (.20, -.04, .47), 'm2': (.15, -.12, .90), 'm3': (.20, -.34, .92), 'm4': (.38, -.28, .38), 'm5': (.36, -.46, .30), 'j1': (.16, -.50, .82), 'j2': (.32, -.62, .16),
              's3': (.28, .31, .35), 's4': (.58, .30, .08), 's5': (.62, .42, -.18), 'e2': (.29, .16, .37), 'e3': (.52, .18, .14), 'e4': (.32, .02, .35),
              'k1': (.62, .10, -.02), 'k3': (.50, -.14, .18)})
    beast(H, cheek='white', cheeks=False, brow_lift=.05)
    ear(H, [(.20, .55, .02), (.54, 1.02, -.12), (.68, .44, -.16)], (.42, .50, -.46))
    # the fur of the cheeks: three rows of plates that point back
    H.plate([(.60, .10, -.02), (1.00, .06, -.34), (.80, -.14, -.18), (.50, -.12, .16)], mat='paint', lift=.02, inside=(.3, 0, -.2))
    H.plate([(.50, -.12, .16), (.80, -.14, -.18), (.96, -.36, -.36), (.66, -.40, -.12), (.44, -.28, .20)], mat='white', lift=.04, inside=(.3, -.1, -.2))
    H.plate([(.44, -.28, .20), (.66, -.40, -.12), (.74, -.70, -.30), (.46, -.60, -.02), (.36, -.46, .24)], mat='white', lift=.06, inside=(.2, -.3, -.2))
    H.neck()
    return H


FELINE = {**BEAST,
          'c3': (0, .13, .46), 'c4': (0, -.04, .62), 'c5': (0, -.14, .76), 'c7': (0, -.26, .76), 'c9': (0, -.54, .62), 'c10': (0, -.62, .36),
          'm1': (.14, -.06, .52), 'm2': (.11, -.13, .74), 'm3': (.10, -.27, .76), 'm4': (.42, -.24, .40), 'm5': (.34, -.44, .34), 'j1': (.14, -.46, .66), 'j2': (.28, -.62, .16),
          's1': (.28, .57, -.04), 's3': (.30, .33, .34), 's4': (.58, .24, .10), 's5': (.62, .38, -.16),
          'e1': (.12, .04, .46), 'e2': (.29, .21, .37), 'e3': (.50, .18, .16), 'e4': (.31, .00, .37),
          'k1': (.64, .10, -.02), 'k2': (.84, -.04, -.24), 'k3': (.52, -.16, .22), 'k4': (.78, -.42, -.20), 'k5': (.46, -.54, .06)}


def pads(H):
    """The round upper lip of a cat, over the plates of the muzzle."""
    H.plate([(.02, -.26, .80), (.12, -.17, .76), (.30, -.20, .62), (.38, -.32, .50), (.24, -.44, .60), (.04, -.42, .76)], mat='white', lift=.05, t=.09, bevel=.016, inside=(0, -.3, .2))


def lynx():
    H = Head(FELINE)
    beast(H, cheek='paint')
    pads(H)
    tip = (.60, 1.02, -.12)
    ear(H, [(.20, .56, .02), tip, (.70, .42, -.16)], (.44, .50, -.46))
    H.horn([(.585, .96, -.13), (.66, 1.18, -.16), (.68, 1.42, -.24)], [.05, .035, .008], mat='rubber', n=6)
    H.plate([(.64, .06, -.02), (.86, -.04, -.26), (.92, -.44, -.34), (.72, -.86, -.26), (.62, -.44, .00)], mat='white', lift=.04, inside=(.3, -.1, -.2))
    for v in (.25, .6):
        H.mark('c1 s1 s3 c2', [(.35, v), (.95, v - .12), (.95, v + .04), (.35, v + .16)])
    H.neck()
    return H


def tiger():
    H = Head({**FELINE, 'k2': (.90, -.02, -.26), 'k4': (.84, -.46, -.22), 'k5': (.50, -.58, .06)})
    beast(H, cheek='paint', brow='white')
    pads(H)
    ear(H, [(.30, .56, .00), (.34, .78, -.06), (.50, .90, -.12), (.68, .80, -.18), (.72, .42, -.18)], (.48, .52, -.46))
    H.plate([(.60, -.30, .10), (.80, -.34, -.16), (.84, -.60, -.26), (.62, -.80, -.12), (.46, -.60, .12)], mat='white', lift=.04, inside=(.3, -.1, -.2))
    H.mark('c1 s1 s3 c2', [(0, .30), (.70, .18), (.70, .30), (0, .56)])
    H.mark('c1 s1 s3 c2', [(0, .72), (.55, .62), (.55, .74), (0, .98)])
    H.mark('s1 s5 s4 s3', [(.10, .20), (.75, .10), (.75, .26), (.10, .44)])
    H.mark('k1 k2 k4 k3', [(1, .10), (.30, .20), (.30, .30), (1, .30)], lift=.012)
    H.mark('k1 k2 k4 k3', [(1, .50), (.35, .52), (.35, .62), (1, .70)], lift=.012)
    H.neck()
    return H


def bear():
    H = Head({**BEAST,
              'c1': (0, .56, .02), 'c2': (0, .38, .32), 'c3': (0, .12, .44), 'c4': (0, .02, .64), 'c5': (0, -.05, .92), 'c7': (0, -.24, .96), 'c9': (0, -.50, .82), 'c10': (0, -.62, .44),
              's1': (.34, .54, -.02), 's2': (.12, .15, .44), 's3': (.32, .30, .34), 's4': (.58, .22, .12), 's5': (.70, .36, -.14),
              'e1': (.17, .05, .45), 'e2': (.29, .15, .38), 'e3': (.42, .12, .27), 'e4': (.30, .03, .38),
              'm1': (.23, -.02, .44), 'm2': (.18, -.06, .88), 'm3': (.22, -.28, .90), 'm4': (.42, -.26, .36), 'm5': (.38, -.46, .28), 'j1': (.18, -.46, .80), 'j2': (.34, -.62, .14),
              'k1': (.68, .08, .02), 'k2': (.90, -.06, -.24), 'k3': (.54, -.18, .22), 'k4': (.86, -.46, -.20), 'k5': (.50, -.60, .04)})
    beast(H, cheek='paint', brow='paint2', brow_lift=.05)
    round_ear = [(.34 + .20 * (1 - math.cos(q)), .46 - .05 * (1 - math.cos(q)) + .36 * math.sin(q), -.06 - .05 * (1 - math.cos(q))) for q in (math.pi * i / 6 for i in range(7))]
    ear(H, round_ear, (.56, .40, -.44), share=.62)
    H.plate('m1 m4 m3 m2', mat='white', lift=.03, t=.06)
    H.neck(width=.72)
    return H


def disc(H, center, normal, r, mat, t=.03, lift=0.0, n=16, hole=0, both=True):
    """A round plate, or a ring when it has a hole."""
    N = Vector((normal[2], normal[0], normal[1])).normalized()
    a = N.cross(Vector((0, 0, 1))).normalized()
    b = N.cross(a)
    c = H.at(center) + N * lift * SIZE

    def ring(rad, deep):
        return [tuple(c + (a * math.cos(q) + b * math.sin(q)) * rad * SIZE - N * deep * SIZE) for q in (2 * math.pi * (j + .5) / n for j in range(n))]
    for s in ((1, -1) if both else (1,)):
        if hole:
            H.B.loft('head', [ring(hole, t), ring(r, t), ring(r, 0), ring(hole, 0), ring(hole, t)], mat, bevel=.004, side=s)
        else:
            H.B.loft('head', [ring(r, t), ring(r, 0)], mat, bevel=.006, side=s)


def feathers(H, up, out, deep, fwd, count, length, width, mat, tilt=.10, spread=105, lift=0.0):
    """A row of pointed plates around the neck, the tips down."""
    for i in range(count):
        q = math.radians(-spread + 2 * spread * i / (count - 1))
        c, s = math.cos(q), math.sin(q)

        def on(side, down, off):
            return (out * s + c * side + s * off, up - down, fwd + deep * c - s * side + c * off)
        w = width / 2
        H.plate([on(-w, 0, 0), on(w, 0, 0), on(w * .9, length * .55, tilt * .6), on(0, length, tilt), on(-w * .9, length * .55, tilt * .6)], mat=mat, t=.05, lift=lift, one=True, back=False, inside=(0, up, fwd))


def mane(H, r1, r2, count, width, fwd, away, mat, start=0, end=180, up=0.0, wide=1.0):
    """Pointed plates around the face, the tips outward and back."""
    for i in range(count):
        q = math.radians(start + (end - start) * i / (count - 1))
        c, s = math.cos(q), math.sin(q)

        def on(r, side, f):
            return ((r * s + c * side) * wide, up + r * c - s * side, f)
        w = width / 2
        middle_ones = i in (0, count - 1) and q in (0, math.pi)
        H.plate([on(r1, -w, fwd), on(r1, w, fwd), on((r1 + r2) / 2, w * 1.05, (fwd + away) / 2 + .04), on(r2, 0, away), on((r1 + r2) / 2, -w * 1.05, (fwd + away) / 2 + .04)], mat=mat, t=.06, one=bool(middle_ones), inside=(0, up, fwd - 1))


def lion():
    H = Head({**FELINE, 'c1': (0, .54, .02), 'k2': (.80, -.02, -.20)})
    beast(H, cheek='paint', brow='paint', cheeks=False)
    pads(H)
    mane(H, .56, 1.06, 10, .36, -.08, -.34, 'heat', 0, 180, -.04)
    mane(H, .66, 1.26, 9, .40, -.24, -.56, 'paint2', 10, 170, -.04)
    H.plate([(0, -.52, .60), (.16, -.48, .56), (.20, -.70, .44), (0, -.98, .40)], mat='heat', join=True, inside=(0, -.5, 0))
    H.neck()
    return H


def boar():
    H = Head({**BEAST,
              'c2': (0, .36, .30), 'c3': (0, .14, .44), 'c4': (0, .00, .74), 'c5': (0, -.10, 1.06), 'c7': (0, -.42, 1.04), 'c9': (0, -.56, .86),
              's3': (.30, .30, .32), 's4': (.54, .24, .10), 'e1': (.17, .08, .44), 'e2': (.29, .17, .36), 'e3': (.44, .15, .20), 'e4': (.31, .05, .35),
              'm1': (.22, -.02, .46), 'm2': (.17, -.13, 1.02), 'm3': (.18, -.38, 1.00), 'm4': (.40, -.26, .40), 'm5': (.36, -.48, .34), 'j1': (.15, -.52, .84), 'j2': (.32, -.64, .18),
              'k1': (.64, .10, .00), 'k2': (.82, -.04, -.24), 'k3': (.52, -.16, .20), 'k4': (.78, -.46, -.20), 'k5': (.48, -.60, .04)})
    beast(H, cheek='paint', brow='paint2', brow_lift=.05)
    disc(H, (0, -.27, 1.13), (0, .16, 1), .215, 'white', t=.10, both=False, n=10)
    disc(H, (.085, -.26, 1.15), (0, .16, 1), .05, 'rubber', t=.05, n=8)
    H.horn([(.24, -.46, .80), (.40, -.40, .92), (.48, -.16, .98), (.42, .08, .98)], [.075, .07, .05, .01], mat='white')
    ear(H, [(.26, .52, .04), (.62, .92, .10), (.66, .44, -.14)], (.46, .46, -.40))
    for i in range(5):  # the bristles on its back
        z = .24 - i * .22
        H.plate([(0, .40 + i * .05, z + .10), (0, .78 + i * .07 - (i == 0) * .08, z - .14), (0, .48 + i * .01, z - .16)], mat='rubber', t=.06, one=True, back=False, inside=(-.5, .5, 0))
    H.neck(width=.70)
    return H


def rhino():
    H = Head({**BEAST,
              'c1': (0, .46, -.02), 'c2': (0, .28, .30), 'c3': (0, .10, .50), 'c4': (0, .02, .78), 'c5': (0, .00, 1.06), 'c7': (0, -.36, 1.10), 'c9': (0, -.56, .92),
              's1': (.30, .44, -.06), 's2': (.14, .12, .47), 's3': (.32, .22, .30), 's4': (.54, .16, .08), 's5': (.58, .30, -.18), 'c0': (0, .42, -.44), 's6': (.30, .42, -.46),
              'e1': (.21, .04, .45), 'e2': (.31, .11, .35), 'e3': (.45, .08, .20), 'e4': (.33, .00, .35),
              'm1': (.26, -.06, .48), 'm2': (.22, -.04, 1.00), 'm3': (.24, -.34, 1.02), 'm4': (.42, -.30, .42), 'm5': (.38, -.50, .34), 'j1': (.20, -.52, .88), 'j2': (.34, -.66, .18),
              'k1': (.62, .04, .00), 'k2': (.78, -.06, -.26), 'k3': (.52, -.20, .22), 'k4': (.76, -.50, -.20), 'k5': (.48, -.62, .04)})
    beast(H, cheek='paint', brow='paint2', brow_lift=.05, chin='paint2')
    H.horn([(0, -.06, .92), (0, .24, 1.10), (0, .56, 1.20), (0, .94, 1.14)], [.20, .16, .10, .012], mat='white', n=10, flat=.8, both=False)
    H.horn([(0, .06, .58), (0, .28, .70), (0, .50, .72)], [.13, .09, .012], mat='white', n=10, flat=.8, both=False)
    ear(H, [(.26, .42, -.10), (.30, .74, -.14), (.46, .90, -.20), (.58, .70, -.24), (.54, .36, -.22)], (.42, .36, -.46))
    H.plate([(.58, .02, -.06), (.84, -.04, -.34), (.88, -.52, -.32), (.66, -.76, -.10), (.52, -.40, .12)], lift=.05, t=.09, inside=(.2, -.1, -.3))
    H.neck(width=.78)
    return H


LONG = {**BEAST,  # a deer, a ram
        'c0': (0, .40, -.40), 'c1': (0, .48, .00), 'c2': (0, .28, .30), 'c3': (0, .04, .42), 'c4': (0, -.18, .58), 'c5': (0, -.42, .78), 'c7': (0, -.58, .78), 'c9': (0, -.70, .66), 'c10': (0, -.74, .34),
        's1': (.22, .45, -.04), 's2': (.11, .11, .40), 's3': (.25, .25, .27), 's4': (.42, .13, .06), 's5': (.44, .27, -.16), 's6': (.24, .40, -.40),
        'e1': (.16, .03, .39), 'e2': (.26, .14, .28), 'e3': (.40, .08, .10), 'e4': (.29, -.04, .27),
        'm1': (.17, -.10, .42), 'm2': (.12, -.38, .74), 'm3': (.14, -.55, .74), 'm4': (.28, -.32, .30), 'm5': (.24, -.52, .28), 'j1': (.11, -.64, .62), 'j2': (.22, -.66, .12),
        'k1': (.47, .01, -.02), 'k2': (.54, .02, -.28), 'k3': (.38, -.18, .13), 'k4': (.50, -.36, -.20), 'k5': (.32, -.50, .06),
        'b1': (.44, .24, -.50), 'b2': (.50, -.06, -.54), 'b3': (.42, -.40, -.44)}


def stag():
    H = Head(LONG)
    beast(H, cheek='paint', chin='white')
    H.plate('m1 m4 m3 m2', mat='white', lift=.02, t=.05)
    H.plate([(.36, .30, -.12), (.62, .52, -.20), (1.00, .46, -.36), (.68, .24, -.26)], t=.05, inside=(.5, .3, -.9))
    H.plate(middle([(.36, .30, -.12), (.62, .52, -.20), (1.00, .46, -.36), (.68, .24, -.26)], .6), mat='dark', t=.02, lift=.012, gap=0, back=False, inside=(.5, .3, -.9))
    main = [(.18, .44, -.06), (.36, .74, -.20), (.66, 1.02, -.22), (.80, 1.38, -.06), (.66, 1.70, .08)]
    H.horn(main, [.085, .08, .07, .05, .008], mat='white')
    H.horn([(.26, .60, -.14), (.28, .82, .08), (.22, 1.04, .22)], [.06, .05, .008], mat='white')
    H.horn([(.56, .94, -.22), (.52, 1.20, -.04), (.42, 1.44, .04)], [.06, .05, .008], mat='white')
    H.horn([(.77, 1.26, -.12), (1.00, 1.42, -.16), (1.12, 1.66, -.14)], [.05, .04, .008], mat='white')
    feathers(H, -.52, .46, .40, -.20, 7, .52, .42, 'paint', tilt=.14)
    H.neck(width=.56)
    return H


def ram():
    H = Head({**LONG, 'm2': (.15, -.38, .72), 'm3': (.17, -.55, .72), 'm4': (.31, -.30, .30)})
    beast(H, cheek='white', chin='white')
    H.horn([(.16, .42, -.02), (.44, .66, -.16), (.80, .54, -.30), (.96, .16, -.26), (.84, -.22, -.04), (.60, -.26, .14), (.52, -.04, .20)], [.19, .20, .185, .16, .12, .075, .012], mat='heat', n=10, ribs=.10)
    for row, (up, n, off) in enumerate(((-.42, 8, 0), (-.66, 9, .06))):  # the wool, in short plates
        feathers(H, up, .48 + off, .40 + off, -.20, n, .36, .34, 'paint', tilt=.12, lift=-.01 * row)
    H.neck(width=.56)
    return H


BIRD = {
    'c0': (0, .46, -.52), 'c1': (0, .56, -.10), 'c2': (0, .43, .26), 'c3': (0, .22, .50),
    's1': (.25, .50, -.12), 's2': (.27, .37, .22), 's3': (.17, .20, .44), 's4': (.50, .28, -.08), 's5': (.50, .34, -.40), 's6': (.24, .44, -.50),
    'b0': (.20, .02, -.72), 'b1': (.48, .02, -.58),
    'e1': (.20, .12, .41), 'e2': (.31, .22, .25), 'e3': (.45, .16, .04), 'e4': (.33, .03, .23),
    'g1': (.19, -.06, .40), 'k1': (.50, .06, -.04), 'k2': (.58, .02, -.40), 'k3': (.42, -.28, .08), 'k4': (.56, -.36, -.34), 'n1': (.16, -.34, .28), 'n0': (0, -.36, .34),
    't1': (0, .20, .74), 't2': (0, .08, .96), 'tip': (0, -.26, 1.04),
    'w1': (.12, .10, .72), 'w2': (.06, .00, .94), 'w3': (.13, -.06, .70), 'w4': (.05, -.10, .92),
    'l0': (.16, -.10, .40), 'l1': (.09, -.15, .72), 'l2': (0, -.17, .82), 'l3': (0, -.27, .66), 'l4': (0, -.30, .36),
}


def bird(H, head='paint', cheek='paint', beak='heat', brow='paint2', brow_lift=.06):
    p = H.plate
    H.skull(.44, (.42, -.40), (.22, -.50))
    p('c1 s1 s2 c2', 'c2 s2 s3 c3', mat=head)
    p('s1 s5 s4 s2', mat=head)
    p('c0 c1 s1 s6', mat=head, inside=(0, 0, -.2))
    p('s6 s1 s5', mat=head, inside=(0, 0, -.2))
    p('s2 s4 e3 e2', 's3 s2 e2 e1', mat=brow, lift=brow_lift)
    p('e1 e2 e3 e4', mat='glow', lift=-.03, t=.03, back=False)
    p('s4 s5 k2 k1', mat=cheek, lift=-.02)
    p('e1 e4 g1', 'e4 k3 n1 g1', 'e4 e3 k1 k3', mat=cheek)
    p('k1 k2 k4 k3', mat=cheek)
    p('g1 n1 n0 l4 l0', mat='dark', lift=-.02)
    p('c3 s3 w1 t1', 't1 w1 w2 t2', 't2 w2 tip', 's3 g1 w3 w1', 'w1 w3 w4 w2', 'w2 w4 tip', mat=beak, join=True, lift=.03, t=.07)
    p('l0 l1 l2 l3 l4', mat=beak)


def eagle():
    H = Head(BIRD)
    bird(H, head='white', cheek='white', brow='white')
    plumage(H, ('white', 'white', 'paint', 'paint', 'paint'))
    H.plate('s6 s5 b1 b0', mat='white', inside=(0, 0, 0))
    return H


def raven():
    H = Head({**BIRD, 't1': (0, .16, .84), 't2': (0, .02, 1.18), 'tip': (0, -.20, 1.42), 'w1': (.11, .06, .82), 'w2': (.06, -.05, 1.16), 'w3': (.12, -.09, .80), 'w4': (.05, -.13, 1.14),
              'l1': (.08, -.17, .82), 'l2': (0, -.19, 1.12), 'l3': (0, -.28, .74)})
    bird(H, beak='steel', brow='paint', brow_lift=.03)
    plumage(H, ('paint',) * 5, tilt=.20, length=.50)
    return H


def flame(H, base, angle, length, bend, width, mat, out=0.0, lean=0.0):
    """A long feather that rises from the crown and curls back. `angle` from straight ahead (0) over up (90) to back."""
    n = 6
    line = [(base[1], base[2])]
    for i in range(n):
        a = math.radians(angle + bend * i / n)
        line.append((line[-1][0] + math.sin(a) * length / n, line[-1][1] + math.cos(a) * length / n))
    wide = [.55, .95, 1, .9, .7, .4]
    left, right = [], []
    for i in range(n):
        a = math.radians(angle + bend * i / n + 90)
        w = width / 2 * wide[i]
        o = base[0] + out * i / n + lean * i / n
        left.append((o, line[i][0] + math.sin(a) * w, line[i][1] + math.cos(a) * w))
        right.append((o, line[i][0] - math.sin(a) * w, line[i][1] - math.cos(a) * w))
    tip = (base[0] + out + lean, *line[-1])
    H.plate(left + [tip] + right[::-1], mat=mat, t=.06, one=base[0] == 0, back=False, panel=False, inside=(-.8, tip[1] * .5, tip[2]))


def phoenix():
    H = Head({**BIRD, 't1': (0, .16, .68), 't2': (0, .07, .88), 'tip': (0, -.13, 1.00), 'w1': (.11, .07, .66), 'w2': (.06, .00, .86), 'w3': (.12, -.06, .64), 'w4': (.05, -.08, .86),
              'l1': (.08, -.13, .66), 'l2': (0, -.15, .76), 'l3': (0, -.23, .60)})
    bird(H, head='heat', cheek='heat', beak='steel', brow='paint', brow_lift=.05)
    H.plate([(.51, .27, -.06), (.55, .36, -.42), (.62, .22, -.98), (.58, .06, -.38), (.51, .12, -.03)], lift=.03, inside=(0, .1, -.3))  # from the eye to the back
    for i, (angle, length, bend, width) in enumerate(((104, 1.10, 50, .26), (124, 1.28, 38, .27), (142, 1.24, 30, .26), (160, 1.06, 20, .25))):
        flame(H, (0, .50 - i * .03, .12 - i * .20), angle, length, bend, width, 'heat' if i % 2 else 'paint')
    for i, (angle, length, bend, width) in enumerate(((112, .84, 52, .20), (132, .96, 38, .21), (150, .94, 28, .21), (168, .84, 12, .20))):
        flame(H, (.20 + i * .06, .44 - i * .05, .04 - i * .17), angle, length, bend, width, 'paint' if i % 2 else 'heat', lean=.18)
    plumage(H, ('paint', 'heat', 'paint', 'paint', 'paint'), tilt=.20, length=.52)
    return H


def plumage(H, rows, tilt=.14, length=.46):
    """Feathers from the neck down to where the picture ends."""
    def ring(up, k):
        return [tuple(H.at((k * math.cos(q), up, -.14 + k * .85 * math.sin(q)))) for q in (2 * math.pi * (j + .5) / 12 for j in range(12))]
    H.B.loft('head', [ring(-.22, .40), ring(-1.0, .50), ring(-1.7, .80)], 'dark', bevel=0)
    for row, mat in reversed(list(enumerate(rows))):
        off = .015 * row * row + .03 * row
        feathers(H, -.24 - row * .24, .44 + off, .38 + off, -.14, 9 + row, length, .34 + row * .015, mat, tilt=tilt)


def owl():
    H = Head({})
    H.skull(.76, (.66, -.44), (.10, -.66))
    face, look = (.29, .08, .34), (.26, 0, 1)
    disc(H, face, look, .345, 'white', t=.10, n=10, hole=.19, lift=.02)
    disc(H, face, look, .19, 'metal', t=.08, hole=.145, lift=.05)
    disc(H, face, look, .15, 'glow', t=.04, lift=.01)
    disc(H, face, look, .068, 'rubber', t=.03, lift=.035)
    for i in range(6):  # the rim of the face
        a, b = (math.radians(-20 + 34 * k) for k in (i, i + 1))

        def on(r, q, back):
            return (face[0] + r * math.cos(q), face[1] - r * math.sin(q) + .02, face[2] - .26 * r * math.cos(q) - back)
        H.plate([on(.36, a, 0), on(.36, b, 0), on(.54, b, .16), on(.54, a, .16)], t=.07, lift=.01, inside=(0, 0, -.4))
    H.plate([(0, .16, .52), (.07, .28, .45), (.36, .52, .24), (.74, 1.00, -.06), (.62, .56, .00), (.44, .38, .22), (.20, .28, .40), (.05, .12, .50)], t=.09, lift=.02, inside=(.2, 0, 0))  # brows that end in ears
    H.plate([(0, .30, .44), (.36, .56, .18), (.24, .66, -.10), (0, .70, -.06)], mat='paint2', join=True, inside=(0, 0, -.2))
    H.plate([(0, .70, -.06), (.24, .66, -.10), (.60, .56, -.06), (.52, .46, -.52), (0, .60, -.56)], mat='paint', inside=(0, 0, -.3))
    H.plate([(.60, .56, -.06), (.84, .10, -.06), (.70, .00, -.56), (.52, .46, -.52)], mat='paint', inside=(0, 0, -.3))
    H.plate([(0, .12, .54), (.09, .02, .50), (0, -.02, .68)], [(.09, .02, .50), (.075, -.14, .50), (0, -.32, .56), (0, -.02, .68)], mat='heat', join=True, lift=.02, inside=(0, -.1, .2))
    plumage(H, ('white', 'white', 'paint', 'paint', 'paint'), length=.44)
    return H


def shark():
    H = Head({
        'r0': (0, .36, -1.7), 'r1': (0, .44, -.24), 'r2': (0, .32, .34), 'r3': (0, .12, .86), 'tip': (0, -.06, 1.20),
        'u0': (.56, .06, -1.7), 'u1': (.54, .12, -.22), 'u2': (.40, .08, .34), 'u3': (.21, .00, .84),
        'v0': (.60, -.18, -1.7), 'v1': (.56, -.14, -.22), 'v2': (.42, -.12, .34), 'v3': (.22, -.10, .82), 'v4': (0, -.15, 1.08),
        'h1': (.46, -.34, -.06), 'h2': (.32, -.26, .34), 'h3': (.16, -.22, .66), 'h4': (0, -.24, .76),
        'j1': (.42, -.44, -.02), 'j2': (.29, -.46, .28), 'j3': (.13, -.42, .50), 'j4': (0, -.42, .56), 'i0': (.44, -.62, -.40), 'i1': (.24, -.64, .10), 'i2': (0, -.62, .30), 'w0': (.56, -.62, -1.7),
    })
    p = H.plate
    H.skull(.44, (.34, -.52), (.30, -.90))
    p('r2 u2 u3 r3', 'r3 u3 tip')
    p('r1 u1 u2 r2')
    p('r0 u0 u1 r1')
    p('u2 v2 v3 u3', 'u3 v3 v4 tip')
    p('u1 v1 v2 u2')
    p('u0 v0 v1 u1')
    p('v2 h2 h3 v3', 'v3 h3 h4 v4', mat='white', lift=.01)
    p('v1 h1 h2 v2', mat='white', lift=.01)
    p('v0 w0 i0 h1 v1', mat='white')
    p('h1 j1 j2 h2', 'h2 j2 j3 h3', 'h3 j3 j4 h4', mat='rubber', lift=-.05)
    p('j1 i0 i1 j2', mat='white', lift=.02)
    p('j2 i1 i2 j3', 'j3 i2 j4', mat='white', join=True, lift=.02)
    up, low = ['h1', 'h2', 'h3', 'h4'], ['j1', 'j2', 'j3', 'j4']
    for line, sign, n in ((up, -1, 4), (low, 1, 3)):  # teeth
        for a, b in zip(line, line[1:]):
            for i in range(n):
                A, B = (tuple(H.P[a][c] + (H.P[b][c] - H.P[a][c]) * t for c in range(3)) for t in (i / n + .02, (i + 1) / n - .02))
                m = tuple((A[c] + B[c]) / 2 * (.96 if c == 0 else 1) for c in range(3))
                H.plate([A, B, (m[0], m[1] + sign * .105, m[2] - .01)], mat='white', t=.03, gap=0, bevel=.002, back=False, inside=(0, m[1], m[2] - .5))
    H.mark('u2 u3 v3 v2', [(-.06, .06), (.42, .42), (.26, .80), (-.02, .72)], mat='rubber', lift=.012)
    H.mark('u2 u3 v3 v2', [(.00, .22), (.32, .48), (.22, .68), (.03, .60)], mat='glow', lift=.022)
    for i in range(4):
        f = -.28 - i * .12
        H.plate([(.60, .10, f), (.60, .10, f - .045), (.62, -.32, f - .11), (.62, -.32, f - .06)], mat='rubber', t=.03, gap=0, bevel=.002, back=False, inside=(0, 0, f))
    H.plate([(0, .42, -.10), (0, .74, -.42), (0, 1.02, -.80), (0, .70, -.74), (0, .39, -.84)], t=.09, one=True, back=False, inside=(-.5, .6, -.4))
    return H


def dragon():
    H = Head({**BEAST,
              'c2': (0, .36, .30), 'c3': (0, .14, .46), 'c4': (0, .00, .80), 'c5': (0, -.06, 1.16), 'c7': (0, -.28, 1.24), 'c9': (0, -.52, 1.06), 'c10': (0, -.62, .56),
              's2': (.11, .16, .46), 's3': (.30, .32, .33), 's4': (.58, .32, .06), 's5': (.60, .44, -.20),
              'e1': (.15, .07, .46), 'e2': (.30, .17, .36), 'e3': (.52, .21, .12), 'e4': (.33, .04, .34),
              'm1': (.20, -.03, .50), 'm2': (.17, -.07, 1.10), 'm3': (.19, -.28, 1.16), 'm4': (.38, -.24, .44), 'm5': (.34, -.42, .36), 'j1': (.14, -.46, 1.02), 'j2': (.30, -.62, .20),
              'k1': (.62, .12, .00), 'k3': (.50, -.14, .22), 'k5': (.44, -.52, .06)})
    beast(H, cheek='paint', brow='heat', cheeks=False, brow_lift=.06, chin='paint2')
    H.horn([(.30, .46, -.06), (.48, .80, -.30), (.54, 1.16, -.42), (.44, 1.52, -.36)], [.15, .125, .085, .01], mat='white', ribs=.10, n=10)
    H.horn([(.62, .02, -.14), (.90, .02, -.40), (1.08, .20, -.62)], [.09, .07, .008], mat='white', n=8)
    H.plate([(.60, .12, -.02), (.92, .16, -.36), (.78, -.10, -.18), (.50, -.10, .18)], lift=.02, inside=(.3, 0, -.2))
    H.plate([(.50, -.10, .18), (.78, -.10, -.18), (1.00, -.28, -.42), (.68, -.38, -.12), (.46, -.26, .24)], lift=.04, inside=(.3, -.1, -.2))
    H.plate([(.46, -.26, .24), (.68, -.38, -.12), (.80, -.68, -.34), (.48, -.58, .00), (.40, -.42, .26)], mat='heat', lift=.06, inside=(.2, -.3, -.2))
    H.plate([(.05, -.03, 1.12), (.13, .05, 1.06), (.20, -.04, 1.04), (.16, -.12, 1.16)], mat='paint', lift=.05, t=.08, inside=(.1, -.2, .9))
    for i in range(3):  # a crest between the horns
        z = .30 - i * .20
        H.plate([(0, .34 + i * .10, z + .08), (0, .66 + i * .13, z - .16), (0, .44 + i * .08, z - .16)], mat='heat', t=.07, one=True, back=False, inside=(-.5, .5, 0))
    for i in range(4):  # teeth
        t = i / 4
        a = tuple(H.P['m3'][c] * (1 - t) + H.P['m5'][c] * t for c in range(3))
        H.plate([(a[0] + .02, a[1] + .02, a[2] - .02), (a[0] + .035, a[1] + .02, a[2] - .12), (a[0] + .02, a[1] - (.17 if i == 0 else .11), a[2] - .06)], mat='white', t=.04, gap=0, bevel=.002, back=False, inside=(0, a[1], a[2] - .1))
    H.neck()
    return H


def cobra():
    H = Head({**BEAST,
              'c0': (0, .36, -.40), 'c1': (0, .42, .00), 'c2': (0, .32, .30), 'c3': (0, .20, .46), 'c4': (0, .10, .66), 'c5': (0, .00, .88), 'c7': (0, -.14, .92), 'c9': (0, -.30, .78), 'c10': (0, -.36, .40),
              's1': (.26, .38, -.06), 's2': (.15, .20, .44), 's3': (.30, .27, .28), 's4': (.44, .20, .06), 's5': (.46, .26, -.20), 's6': (.24, .34, -.42),
              'e1': (.21, .11, .43), 'e2': (.31, .18, .30), 'e3': (.43, .12, .12), 'e4': (.33, .04, .30),
              'm1': (.24, .02, .46), 'm2': (.17, -.02, .82), 'm3': (.18, -.14, .84), 'm4': (.38, -.12, .34), 'm5': (.36, -.22, .28), 'j1': (.14, -.26, .74), 'j2': (.32, -.34, .14),
              'k1': (.48, .04, .00), 'k2': (.54, .04, -.26), 'k3': (.44, -.08, .18), 'k4': (.50, -.24, -.20), 'k5': (.40, -.26, .06),
              'b1': (.40, .22, -.46), 'b2': (.46, .00, -.50), 'b3': (.40, -.24, -.44)})
    beast(H, cheek='paint', brow='paint2', chin='white', brow_lift=.03)
    rim = [(.30, .34), (.78, .30), (1.04, -.06), (1.06, -.48), (.84, -.90), (.52, -1.20)]
    rib = [(.16, .20), (.30, .02), (.34, -.24), (.34, -.52), (.30, -.86), (.24, -1.20)]
    for i in range(5):
        a, b, c, d = rib[i], rim[i], rim[i + 1], rib[i + 1]
        H.plate([(a[0], a[1], -.24), (b[0], b[1], -.40), (c[0], c[1], -.40), (d[0], d[1], -.24)], t=.07, inside=(.5, -.3, -1.4))
        if 0 < i < 4:
            H.mark_on([(a[0], a[1], -.24), (b[0], b[1], -.40), (c[0], c[1], -.40), (d[0], d[1], -.24)], [(.30, .30), (.78, .22), (.78, .62), (.30, .72)], mat='heat', inside=(.5, -.3, -1.4))
        H.plate([(0, a[1] - .06, -.10), (a[0], a[1], -.18), (d[0], d[1], -.18), (0, d[1] - .06, -.10)], mat='white', t=.06, join=True, inside=(0, -.4, -1))
    for s in (1,):
        H.horn([(.12, -.14, .84), (.13, -.30, .86), (.11, -.46, .80)], [.035, .028, .004], mat='white', n=6)
    return H


# paint and accent: a calm color for each. at: where the camera looks, in the units of the nets. width: of the picture.
HEADS = {
    'fox': dict(make=fox, paint='#c87b4a', at=(0, .24, .1), width=.98),
    'wolf': dict(make=wolf, paint='#8197ad', at=(0, .12, .1), width=.94),
    'lynx': dict(make=lynx, paint='#bd9f74', at=(0, .20, .05), width=1.0),
    'tiger': dict(make=tiger, paint='#cf9350', at=(0, .06, .05), width=.88),
    'bear': dict(make=bear, paint='#97755a', at=(0, .06, .05), width=.90),
    'lion': dict(make=lion, paint='#cfa565', accent='#8a5f34', at=(0, .06, -.05), width=1.08),
    'boar': dict(make=boar, paint='#8d7f74', at=(0, .06, .15), width=.94),
    'rhino': dict(make=rhino, paint='#8b938c', at=(0, .12, .2), width=.98),
    'stag': dict(make=stag, paint='#a8895c', at=(0, .34, .0), width=1.14),
    'ram': dict(make=ram, paint='#c9c3b4', accent='#8b6f4d', at=(0, .0, .0), width=1.0),
    'eagle': dict(make=eagle, paint='#7d6350', accent='#c79a4a', eye='#f0a83c', at=(0, .02, .22), width=.86, az=-52),
    'raven': dict(make=raven, paint='#59647e', at=(0, .02, .36), width=.96, az=-56),
    'phoenix': dict(make=phoenix, paint='#b9573a', accent='#cf9d4b', eye='#fff0c8', at=(0, .24, -.16), width=1.08, az=-58),
    'owl': dict(make=owl, paint='#9c7f63', accent='#c79a4a', eye='#f2b75a', at=(0, .10, .0), width=.96, az=-22),
    'shark': dict(make=shark, paint='#6f8ba3', at=(0, .10, .12), width=.90, az=-48),
    'dragon': dict(make=dragon, paint='#4f8d80', accent='#c39a50', eye='#ffc062', at=(0, .34, .1), width=1.08),
    'cobra': dict(make=cobra, paint='#8a9860', accent='#c7a45a', eye='#ffc062', at=(0, -.24, .0), width=.98, az=-24),
}
