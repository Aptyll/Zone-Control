"""Shapes that the armor of the knights is made of: plates with an edge of another metal, curved lames, ridged shells,
stripes, hoops and shields. The special skins use them (knight.py, hussar.py, bastion.py, lancer.py)."""
import math
from kit import rot


def grow(pts, d):
    """Moves every edge of a convex outline out by d."""
    n = len(pts)
    s = 1 if sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(n)) > 0 else -1

    def out(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dy)
        return s * dy / l, -s * dx / l
    res = []
    for i in range(n):
        a, b = out(pts[i - 1], pts[i]), out(pts[i], pts[(i + 1) % n])
        k = d / (1 + a[0] * b[0] + a[1] * b[1])
        res.append((pts[i][0] + (a[0] + b[0]) * k, pts[i][1] + (a[1] + b[1]) * k))
    return res


def plate(B, bone, pts, thick, mat, rim=.014, trim='brass', bevel=.007, **kw):
    """A flat plate with a raised edge of another metal."""
    B.prism(bone, grow(pts, rim), thick * .45, trim, bevel=min(bevel, .004), **kw)  # thin, because large plates get a recessed panel
    B.prism(bone, pts, thick, mat, bevel=bevel, **kw)


def lame(B, bone, rad, a0, a1, length, thick, mat, rim=.012, trim='brass', **kw):
    """A curved shoulder plate with an edge of another metal around it."""
    da = math.degrees(rim / rad)
    c = kw.pop('cham', 0)
    b = kw.pop('bevel', .01)
    B.arc(bone, rad - thick * .3, a0 - da, a1 + da, length + 2 * rim, thick * .5, trim, bevel=.004, cham=c, **kw)
    B.arc(bone, rad, a0, a1, length, thick, mat, bevel=b, cham=c, **kw)


def keel(B, bone, secs, mat, bevel=.010, **kw):
    """An armor shell with a ridge down its front. secs: (z, x of the ridge, x of the sides, half width, x of the back)."""
    rings = [[(xf, 0, z), (xs, w, z), (xb, w * .82, z), (xb, -w * .82, z), (xs, -w, z)] for z, xf, xs, w, xb in secs]
    B.loft(bone, rings, mat, bevel=bevel, **kw)


def feather(B, bone, pts, thick, mat, at, turn, **kw):
    """A blade with a ridge down both sides. pts: (along, middle, half width); it points along +X before it is turned."""
    rings = []
    for i, (x, mid, w) in enumerate(pts):
        t = thick * (1 - .72 * i / (len(pts) - 1)) / 2
        rings.append([(x, 0, mid + w), (x, t, mid), (x, 0, mid - w), (x, -t, mid)])
    B.loft(bone, rings, mat, at=at, r=(0, -turn, 0), **kw)


def rail(B, bone, path, wide, z0, z1, mat, **kw):
    """A strip with a square profile along a path."""
    rings = []
    for i, (x, y) in enumerate(path):
        a, b = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        nx, ny = (b[1] - a[1]) / d * wide / 2, -(b[0] - a[0]) / d * wide / 2
        rings.append([(x + nx, y + ny, z0), (x + nx, y + ny, z1), (x - nx, y - ny, z1), (x - nx, y - ny, z0)])
    B.loft(bone, rings, mat, bevel=.004, **kw)


def band(pts, p, q, wide):
    """The part of a convex outline that lies along the line from p to q, `wide` across: a stripe that ends at the edge of its plate."""
    l = math.hypot(q[0] - p[0], q[1] - p[1])
    nx, ny = (p[1] - q[1]) / l, (q[0] - p[0]) / l
    for sign in (1, -1):
        far = [wide / 2 - sign * (nx * (x - p[0]) + ny * (y - p[1])) for x, y in pts]
        cut = []
        for i, (a, b) in enumerate(zip(pts, pts[1:] + pts[:1])):
            fa, fb = far[i], far[(i + 1) % len(pts)]
            if fa >= 0:
                cut.append(a)
            if fa * fb < 0:
                cut.append(tuple(c + (d - c) * fa / (fa - fb) for c, d in zip(a, b)))
        pts = cut
    return pts


def hoop(B, bone, t0, t1, inner, outer, mat, axis='z', n=16, **kw):
    """A ring that is open in the middle. A lathe is closed, which shows inside a barrel."""
    n = n if B.lod == 0 else n // 2
    for half in (0, n // 2):
        rings = []
        for i in range(half, half + n // 2 + 1):
            c, s = math.cos(2 * math.pi * (i + .5) / n), math.sin(2 * math.pi * (i + .5) / n)
            rings.append([(r * c, r * s, t) if axis == 'z' else (t, r * c, r * s) for t, r in ((t0, inner), (t0, outer), (t1, outer), (t1, inner))])
        B.loft(bone, rings, mat, bevel=0, **kw)


def turned(*turns):
    """Several turns after each other, the last one first, as one (x, y, z) in degrees."""
    m = rot()
    for r in turns:
        m = m @ rot(*r)
    return tuple(math.degrees(a) for a in m.to_euler('XYZ'))


class Shield:
    """A knight's shield with a ridge down its middle. In its own space x goes across it, y out of its front and z along it.
    rows: (z, half width) from its top edge down to its point. crown: how much higher the middle of the top edge is."""

    def __init__(self, B, bone, rows, ridge=.062, crown=.055, at=(0, 0, 0), r=(0, 0, 0)):
        self.B, self.bone, self.rows, self.ridge, self.crown, self.at, self.r = B, bone, rows, ridge, crown, at, r
        self.full = B.lod == 0

    def on(self, t, u, up=0):
        """A point on its front. t: 0 at the top, 1 at the point. u: -1 and 1 at the edges, 0 on the ridge."""
        rows = self.rows
        k = min(t * (len(rows) - 1), len(rows) - 1.001)
        i, f = int(k), k - int(k)
        z, w = (a + (b - a) * f for a, b in zip(rows[i], rows[i + 1]))
        ridge = self.ridge * min(1, .3 + 2.8 * t, 2.85 - 2.6 * t)  # flatter at the top and at the point, or it rises over the rim
        return (w * u, ridge * (1 - abs(u) ** 1.6) + up, z + self.crown * (1 - abs(u)) * max(0, 1 - 5 * t))

    def front(self, mat, back=.045):
        us = (1, .5, 0, -.5, -1) if self.full else (1, 0, -1)
        n = len(self.rows) - 1
        rings = [[self.on(i / n, u) for u in us] + [(-w, -back, z), (w, -back, z)] for i, (z, w) in enumerate(self.rows) if self.full or i % 2 == 0]
        self.B.loft(self.bone, rings, mat, at=self.at, r=self.r, bevel=0)

    def rim(self, corner, wide, out, back, mat):
        """A strip around its edge. corner: two points that cut off each corner at the top, or the rim gets thin there."""
        edge = [(w, z) for z, w in self.rows]
        half = corner + (edge if self.full else edge[::2])[1:]
        start = [(-.06 * self.rows[0][1], self.on(0, .06)[2]), (0, self.on(0, 0)[2])]  # both ends lie on each other, so no gap shows
        path = start + half + [(-x, z) for x, z in half[-2::-1]] + [(-x, z) for x, z in start[::-1]]
        rail(self.B, self.bone, path, wide, -out, back, mat, at=self.at, r=turned(self.r, (90, 0, 0)))

    def patch(self, t0, t1, mat, up=.012, reach=.90):
        """Something flat that lies on it, from t0(u) to t1(u)."""
        us = [reach * k for k in ((1, .5, 0, -.5, -1) if self.full else (1, 0, -1))]
        self.B.loft(self.bone, [[self.on(t0(u), u, -.004), self.on(t0(u), u, up), self.on(t1(u), u, up), self.on(t1(u), u, -.004)] for u in us], mat, at=self.at, r=self.r, bevel=0)
