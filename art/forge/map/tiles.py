"""Board tiles: models each slab in high detail and photographs it from straight above into game textures.

Usage: python tiles.py [resolution] [ring,variant ...]
Output: public/forge/map/tiles_{color,data,mask}.webp, vertical strips of 12 square layers
        (ring 0 variants 0..2, ring 1, ring 2, ring 3).
  color  sRGB albedo
  data   normal x, normal y (north up), roughness
  mask   ambient occlusion, metalness, height
"""
import sys

from PIL import Image

from lib import *

T = 25.0          # tile size in world units (TILE in src/config.ts)
GAP = 0.26        # half of the channel between neighbouring slabs
KERB = 1.15       # width of the cast frame every slab shares
VARIANTS = 3


# ------------------------------------------------------------------ materials

def weather(m, base, rough, metal, edge_col, edge_r, edge_amt, dirt='#2b2620', dirt_amt=0.8, moss=0.0, height=None, bump=0.05, dirt_low=0.35):
    """Shared wear so all slabs look like they stood in the same yard: dirt in corners, light worn edges, stains."""
    wear = m.mul(m.edge(edge_r), m.step(m.noise(1.7, 4), 0.38, 0.62))
    col = m.mix(base, edge_col, m.mul(wear, edge_amt))
    ao = m.ao(0.55, 8)
    grime = m.sat(m.add(m.step(ao, 0.95, dirt_low), m.mul(m.step(m.noise(0.35, 6, 0.6, off=(7, 3, 0)), 0.52, 0.72), 0.45)))
    grime = m.mul(grime, m.step(m.noise(3.0, 6, 0.7), 0.3, 0.55, 0.55, 1.0))
    col = m.mix(col, dirt, m.mul(grime, dirt_amt))
    r = m.add(m.mul(grime, 0.18), rough)
    if moss:
        mo = m.mul(m.step(ao, 0.9, 0.45), m.step(m.noise(0.5, 5, 0.65, off=(2, 9, 0)), 0.5, 0.62))
        mo = m.mul(mo, m.step(m.noise(9.0, 3), 0.35, 0.55))
        col = m.mix(col, m.mix('#3a4026', '#565b34', m.noise(6.0, 3)), m.mul(mo, moss))
        r = m.add(r, m.mul(mo, 0.2))
    mt = m.mul(metal, m.sub(1.0, m.mul(grime, 0.8))) if not isinstance(metal, float) or metal > 0 else 0.0
    return m.finish(col, m.sat(r), mt, height, bump)


def mat_gravel():
    m = Mat('gravel')
    v = m.voro(5.5, out='Color')
    s = m.sep(v)
    col = m.mix('#26221d', '#4a443b', s[0])
    h = m.sub(1.0, m.voro(5.5))
    return m.finish(m.scale_col(col, m.step(h, 0.35, 0.9, 0.45, 1.0)), 0.95, 0.0, h, 0.16)


def mat_dirt():
    m = Mat('dirt')
    n = m.noise(0.6, 8, 0.6)
    col = m.mix('#2f2a23', '#4c4438', m.step(n, 0.35, 0.68))
    peb = m.step(m.voro(4.0), 0.3, 0.12)
    peb = m.mul(peb, m.step(m.noise(1.1, 3), 0.5, 0.6))
    col = m.mix(col, '#5d574d', m.mul(peb, 0.8))
    h = m.add(m.mul(m.noise(2.5, 8, 0.65), 0.8), m.mul(peb, 0.4))
    return m.finish(col, 0.94, 0.0, h, 0.22)


def mat_kerb():
    """Cast iron frame, common to all rings."""
    m = Mat('kerb')
    p = m.attr('pid')
    n = m.noise(2.2, 7, 0.62)
    base = m.mix('#2c2f33', '#3d4145', m.step(n, 0.35, 0.65))
    base = m.scale_col(base, m.add(0.85, m.mul(p, 0.3)))
    rust = m.mul(m.step(m.noise(0.9, 7, 0.7, off=(4, 4, 0)), 0.54, 0.68), 0.75)
    base = m.mix(base, m.mix('#4a2f20', '#6a452c', m.noise(5.0, 4)), rust)
    h = m.add(m.mul(m.noise(14.0, 4), 0.3), m.mul(rust, 0.3))
    return weather(m, base, 0.56, m.sub(0.75, rust), '#7d8084', 0.09, 0.85, height=h, bump=0.035)


def mat_slate():
    m = Mat('slate')
    p = m.attr('pid')
    # cleaved slate: thin wavy laminations stepping across the face, tinted per stone
    warp = m.noise(0.45, 5, 0.6, dist=0.6)
    lam = m.noise(1.6, 8, 0.6, vec=m.vscale((0.35, 1.6, 1.0)))
    base = m.mix('#414850', '#565e66', p)
    base = m.mix(base, '#494a52', m.mul(m.step(m.math('FRACT', m.mul(p, 7.3)), 0.62, 0.8), 0.8))
    base = m.scale_col(base, m.step(lam, 0.3, 0.72, 0.78, 1.18))
    ledge = m.step(m.math('FRACT', m.mul(warp, 6.0)), 0.0, 0.16)
    scratch = m.step(m.noise(1.2, 2, 0.5, vec=m.vscale((9.0, 0.7, 1.0))), 0.66, 0.72)
    base = m.mix(base, '#7c848c', m.mul(scratch, 0.22))
    h = m.add(m.mul(ledge, 0.35), m.mul(lam, 0.8))
    return weather(m, base, m.step(lam, 0.3, 0.7, 0.78, 0.6), 0.0, '#8b939a', 0.12, 0.75, moss=0.85, height=h, bump=0.12)


def mat_concrete():
    m = Mat('concrete')
    p = m.attr('pid')
    n = m.noise(0.8, 9, 0.62)
    base = m.mix('#4a504e', '#666d69', m.step(n, 0.3, 0.7))
    base = m.scale_col(base, m.add(0.86, m.mul(p, 0.26)))
    # mineral streaks and old water stains
    st = m.step(m.noise(0.55, 7, 0.7, vec=m.vscale((0.5, 1.4, 1.0)), off=(3, 1, 0)), 0.52, 0.66)
    base = m.mix(base, '#383f3c', m.mul(st, 0.7))
    pale = m.step(m.noise(0.42, 6, 0.65, off=(11, 6, 0)), 0.58, 0.7)
    base = m.mix(base, '#7c837e', m.mul(pale, 0.4))
    pores = m.mul(m.step(m.voro(3.2), 0.13, 0.06), m.step(m.noise(0.9, 3), 0.45, 0.6))
    crack = m.step(m.voro(0.17, 'DISTANCE_TO_EDGE', vec=m.vscale(1.0, m.add_vec(m.noise_vec(0.9, 6), 2.2))), 0.006, 0.0015)
    crack = m.mul(crack, m.step(m.noise(0.12, 2, off=(5, 2, 0)), 0.46, 0.54))
    base = m.mix(base, '#1f2524', m.sat(m.add(m.mul(pores, 0.7), m.mul(crack, 0.9))))
    h = m.sub(m.mul(m.noise(6.0, 8, 0.7), 0.35), m.add(m.mul(pores, 0.6), crack))
    return weather(m, base, 0.8, 0.0, '#8d9893', 0.12, 0.8, moss=0.35, height=h, bump=0.08)


def mat_iron():
    m = Mat('iron')
    p = m.attr('pid')
    n = m.noise(0.9, 8, 0.65)
    steel = m.mix('#403a3a', '#544a49', m.step(n, 0.35, 0.65))
    steel = m.scale_col(steel, m.add(0.82, m.mul(p, 0.36)))
    rust = m.step(m.add(m.noise(0.55, 9, 0.68, off=(6, 1, 0)), m.mul(m.step(m.ao(0.8, 8), 1.0, 0.5), 0.12)), 0.49, 0.64)
    steel = m.mix(steel, m.mix('#48322a', '#634639', m.noise(3.5, 6, 0.7)), m.mul(rust, 0.8))
    # diamond tread on some plates
    x, y, _ = m.sep(m.vscale(1.0))[:3]
    # raised lozenges, alternating direction from cell to cell
    u, v = m.mul(m.add(x, y), 1.45), m.mul(m.sub(x, y), 1.45)
    du = m.math('ABSOLUTE', m.sub(m.math('FRACT', u), 0.5))
    dv = m.math('ABSOLUTE', m.sub(m.math('FRACT', v), 0.5))
    odd = m.math('GREATER_THAN', m.math('FRACT', m.mul(m.add(m.math('FLOOR', u), m.math('FLOOR', v)), 0.5)), 0.25)
    d0 = m.mul(m.step(du, 0.42, 0.34), m.step(dv, 0.15, 0.08))
    d1 = m.mul(m.step(dv, 0.42, 0.34), m.step(du, 0.15, 0.08))
    da = m.add(m.mul(d0, odd), m.mul(d1, m.sub(1.0, odd)))
    tread = m.mul(da, m.math('GREATER_THAN', m.attr('kind'), 0.5))
    steel = m.mix(steel, '#8a7f7a', m.mul(tread, m.step(m.noise(0.5, 4), 0.42, 0.6, 0.1, 0.5)))
    h = m.add(m.mul(tread, 1.0), m.add(m.mul(rust, 0.25), m.mul(m.noise(8.0, 5), 0.12)))
    return weather(m, steel, m.add(0.5, m.mul(rust, 0.3)), m.sub(0.7, m.mul(rust, 0.6)), '#9a8d86', 0.08, 0.9, height=h, bump=0.05)


def mat_sett():
    m = Mat('sett')
    p = m.attr('pid')
    base = m.mix('#4f483d', '#6b604e', p)
    base = m.mix(base, '#4d4a48', m.mul(m.step(m.math('FRACT', m.mul(p, 9.7)), 0.55, 0.7), 0.85))
    n = m.noise(2.4, 8, 0.65)
    base = m.scale_col(base, m.step(n, 0.3, 0.7, 0.8, 1.18))
    return weather(m, base, 0.72, 0.0, '#a08f72', 0.12, 0.7, moss=0.2, height=n, bump=0.12)


def mat_bronze():
    m = Mat('bronze')
    n = m.noise(1.8, 7, 0.6)
    base = m.mix('#66502f', '#866b42', m.step(n, 0.35, 0.65))
    pat = m.step(m.add(m.noise(0.8, 8, 0.7, off=(1, 8, 0)), m.mul(m.step(m.ao(0.5, 8), 1.0, 0.55), 0.16)), 0.53, 0.66)
    base = m.mix(base, '#3f5149', m.mul(pat, 0.75))
    return weather(m, base, m.add(0.42, m.mul(pat, 0.35)), m.sub(0.85, m.mul(pat, 0.7)), '#b3966a', 0.08, 0.9, height=m.noise(9.0, 4), bump=0.02)


def _vec_helpers():
    def noise_vec(self, scale, detail):
        n = self.t.nodes.new('ShaderNodeTexNoise')
        self._in(n.inputs['Vector'], self.pos)
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        return n.outputs[1]

    def add_vec(self, v, amt):
        s = self.t.nodes.new('ShaderNodeVectorMath')
        s.operation = 'MULTIPLY_ADD'
        self._in(s.inputs[0], v)
        s.inputs[1].default_value = (amt, amt, 0)
        self.t.links.new(self.pos, s.inputs[2])
        return s.outputs[0]
    Mat.noise_vec, Mat.add_vec = noise_vec, add_vec


_vec_helpers()

# ------------------------------------------------------------------ geometry

IN0, IN1 = GAP + KERB, T - GAP - KERB   # the inlay area inside the frame


def frame(rng, mats):
    """The cast frame: five segments a side, corner castings with bolts, over a gravel channel."""
    mesh_obj('bed', [(-1, -1, -0.75), (T + 1, -1, -0.75), (T + 1, T + 1, -0.75), (-1, T + 1, -0.75)], [(0, 1, 2, 3)], mats['gravel'])
    b = Builder()
    c = 2.7
    segs = np.linspace(GAP + c, T - GAP - c, 5)
    for s in range(4):
        for i in range(4):
            a0, a1 = segs[i] + 0.035, segs[i + 1] - 0.035
            lo, hi = GAP, GAP + KERB
            dz = rng.uniform(-0.03, 0.03)
            r = {0: (a0, lo, a1, hi), 1: (T - hi, a0, T - lo, a1), 2: (a0, T - hi, a1, T - lo), 3: (lo, a0, hi, a1)}[s]
            b.box(*r, -0.8, 0.05 + dz, 0.16, rng.random())
            # a raised rib down the middle of each casting
            m0, m1 = (lo + hi) / 2 - 0.16, (lo + hi) / 2 + 0.16
            q0, q1 = a0 + 0.5, a1 - 0.5
            r = {0: (q0, m0, q1, m1), 1: (T - m1, q0, T - m0, q1), 2: (q0, T - m1, q1, T - m0), 3: (m0, q0, m1, q1)}[s]
            b.box(*r, 0, 0.13 + dz, 0.06, rng.random())
    for cx in (0, 1):
        for cy in (0, 1):
            def P(x, y):
                return (T - x if cx else x, T - y if cy else y)
            poly = [P(GAP + 0.55, GAP), P(GAP + c - 0.035, GAP), P(GAP + c - 0.035, GAP + KERB + 0.12), P(GAP + KERB + 1.0, GAP + KERB + 0.12),
                    P(GAP + KERB + 0.12, GAP + KERB + 1.0), P(GAP + KERB + 0.12, GAP + c - 0.035), P(GAP, GAP + c - 0.035), P(GAP, GAP + 0.55)]
            if cx != cy:
                poly = poly[::-1]
            b.loft_concave(poly, -0.8, 0.12, 0.14, rng.random())
            for px, py in ((1.95, 0.85), (0.85, 1.95), (1.0, 1.0)):
                x, y = P(GAP + px - 0.25, GAP + py - 0.25)
                b.cyl(x, y, 0.27, 0.1, 0.19, 0.03, rng.random(), 16)
                b.cyl(x, y, 0.17, 0.1, 0.3, 0.04, rng.random(), 6, rot=rng.random())
    b.build('kerb', mats['kerb'])


def _loft_concave(self, poly, z0, z1, bevel, pid):
    poly = np.asarray(poly, float)
    a, c = inset(poly, bevel * 0.35), inset(poly, bevel)
    self.loft([[(*p, z0) for p in poly], [(*p, z1 - bevel) for p in poly], [(*p, z1 - bevel * 0.3) for p in a], [(*p, z1) for p in c]], pid)


Builder.loft_concave = _loft_concave


def bed(mat, z=-0.32):
    n = 90
    xs = np.linspace(IN0 - 0.3, IN1 + 0.3, n)
    rng = np.random.default_rng(5)
    v = [(x, y, z + rng.normal(0, 0.012)) for y in xs for x in xs]
    f = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(n - 1) for i in range(n - 1)]
    mesh_obj('bedin', v, f, mat, smooth=True)


def split(rect, rng, lo, hi):
    """Recursively splits a rectangle into ashlar stones."""
    x0, y0, x1, y1 = rect
    w, h = x1 - x0, y1 - y0
    if w <= hi and h <= hi and (w * h < hi * lo * 1.6 or rng.random() < 0.25):
        return [rect]
    if (w > h and w > 2 * lo) or h <= 2 * lo:
        if w <= 2 * lo:
            return [rect]
        c = rng.uniform(x0 + lo, x1 - lo)
        return split((x0, y0, c, y1), rng, lo, hi) + split((c, y0, x1, y1), rng, lo, hi)
    c = rng.uniform(y0 + lo, y1 - lo)
    return split((x0, y0, x1, c), rng, lo, hi) + split((x0, c, x1, y1), rng, lo, hi)


def damage_spots(rng, n):
    return [(rng.uniform(5, 20), rng.uniform(5, 20), rng.uniform(1.2, 2.6)) for _ in range(n)]


def broken(cx, cy, spots):
    return any(math.hypot(cx - x, cy - y) < r for x, y, r in spots)


def ring0(rng, mats):
    """Slate yard: big cleaved flagstones on packed dirt."""
    bed(mats['dirt'])
    b = Builder()
    spots = damage_spots(rng, 2)
    for x0, y0, x1, y1 in split((IN0, IN0, IN1, IN1), rng, 1.5, 4.6):
        g = 0.07
        poly = [(x0 + g, y0 + g), (x1 - g, y0 + g), (x1 - g, y1 - g), (x0 + g, y1 - g)]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        if broken(cx, cy, spots):
            # shattered stone: a few loose shards left in the dirt
            pts = rng.uniform((x0, y0), (x1, y1), (7, 2))
            for cell in voronoi_cells(relax(pts, (x0, y0, x1, y1), 1), (x0, y0, x1, y1)):
                if rng.random() < 0.7:
                    b.slab(roughen(inset(cell, 0.1), 0.35, 0.03, rng), -0.7, rng.uniform(-0.3, -0.02), 0.06, rng.random(), rng.normal(0, 0.05, 2))
            continue
        b.slab(roughen(poly, 0.35, 0.028, rng, 0.05), -0.7, rng.normal(-0.02, 0.028), 0.085, rng.random(), rng.normal(0, 0.007, 2))
    b.build('stones', mats['slate'])


def ring1(rng, mats):
    """Cast concrete: large hex-cornered panels round a drain line."""
    bed(mats['gravel'], -0.3)
    b, k = Builder(), Builder()
    w = IN1 - IN0
    n = 3
    s = w / n
    horiz = rng.integers(0, n)
    for i in range(n):
        for j in range(n):
            x0, y0 = IN0 + i * s, IN0 + j * s
            g, c = 0.09, 0.75
            x1, y1 = x0 + s, y0 + s
            top = y1 - (0.55 if j == horiz else 0)
            bot = y0 + (0.55 if j == horiz + 1 else 0)
            parts = [(x0, bot, x1, top)]
            if rng.random() < 0.4:
                m = (x0 + x1) / 2
                parts = [(x0, bot, m, top), (m, bot, x1, top)]
            for a0, b0, a1, b1 in parts:
                a0, b0, a1, b1 = a0 + g, b0 + g, a1 - g, b1 - g
                poly = [(a0 + c, b0), (a1 - c, b0), (a1, b0 + c), (a1, b1 - c), (a1 - c, b1), (a0 + c, b1), (a0, b1 - c), (a0, b0 + c)]
                b.slab(roughen(poly, 0.5, 0.012, rng), -0.7, rng.normal(-0.02, 0.02), 0.09, rng.random(), rng.normal(0, 0.003, 2))
                mx = (a0 + a1) / 2
                holes = ((mx, b0 + 1.5), (mx, b1 - 1.5)) if len(parts) == 2 else ((a0 + 1.5, b0 + 1.5), (a1 - 1.5, b0 + 1.5), (a1 - 1.5, b1 - 1.5), (a0 + 1.5, b1 - 1.5))
                for px, py in holes:
                    k.cyl(px, py, 0.2, -0.1, 0.03, 0.03, rng.random(), 14)
        # diamond plugs where four chamfered corners meet
    for i in range(1, n):
        for j in range(1, n):
            if j == horiz + 1:
                continue
            x, y = IN0 + i * s, IN0 + j * s
            q = 0.62
            k.slab([(x - q, y), (x, y - q), (x + q, y), (x, y + q)], -0.6, 0.0, 0.09, rng.random())
    if horiz < n:
        # drain channel with slotted grate
        y = IN0 + (horiz + 1) * s
        if horiz == n - 1:
            y -= 0.45
        x = IN0 + 0.12
        while x < IN1 - 0.3:
            k.box(x, y - 0.42, x + 0.2, y + 0.42, -0.5, -0.02, 0.04, rng.random())
            x += 0.36
        for yy in (y - 0.5, y + 0.42):
            k.box(IN0 + 0.05, yy, IN1 - 0.05, yy + 0.09, -0.5, 0.0, 0.02, rng.random())
    b.build('panels', mats['concrete'])
    k.build('plugs', mats['kerb'])


def ring2(rng, mats):
    """Iron deck: overlapping riveted plates, some with tread."""
    bed(mats['dirt'], -0.35)
    b, k = Builder(), Builder()
    for x0, y0, x1, y1 in split((IN0, IN0, IN1, IN1), rng, 3.4, 8.0):
        g, c = 0.05, 0.35
        a0, b0, a1, b1 = x0 + g, y0 + g, x1 - g, y1 - g
        poly = [(a0 + c, b0), (a1 - c, b0), (a1, b0 + c), (a1, b1 - c), (a1 - c, b1), (a0 + c, b1), (a0, b1 - c), (a0, b0 + c)]
        z = rng.normal(-0.03, 0.03)
        tread = rng.random() < 0.45
        pid = rng.random()
        b.slab(poly, -0.7, z, 0.06, pid, rng.normal(0, 0.003, 2), 0.0)
        if tread:
            b.box(a0 + 0.75, b0 + 0.75, a1 - 0.75, b1 - 0.75, z - 0.05, z + 0.045, 0.04, pid, kind=1.0)
        elif rng.random() < 0.6:
            # stiffener strap across the plate
            if a1 - a0 > b1 - b0:
                m = rng.uniform(a0 + 1.5, a1 - 1.5)
                b.box(m - 0.35, b0 + 0.1, m + 0.35, b1 - 0.1, z - 0.05, z + 0.07, 0.05, rng.random())
            else:
                m = rng.uniform(b0 + 1.5, b1 - 1.5)
                b.box(a0 + 0.1, m - 0.35, a1 - 0.1, m + 0.35, z - 0.05, z + 0.07, 0.05, rng.random())
        for ax in np.linspace(a0 + 0.42, a1 - 0.42, max(2, int((a1 - a0) / 0.95))):
            for ay in (b0 + 0.36, b1 - 0.36):
                k.dome(ax, ay, 0.115, z)
        for ay in np.linspace(b0 + 0.42, b1 - 0.42, max(2, int((b1 - b0) / 0.95)))[1:-1]:
            for ax in (a0 + 0.36, a1 - 0.36):
                k.dome(ax, ay, 0.115, z)
    b.build('plates', mats['iron'])
    k.build('rivets', mats['iron'])


def _dome(self, x, y, r, z):
    rings = []
    for k in range(4):
        a = k / 4 * math.pi / 2
        rr, h = r * math.cos(a), r * 0.75 * math.sin(a)
        rings.append([(x + rr * math.cos(i / 10 * math.tau), y + rr * math.sin(i / 10 * math.tau), z + h) for i in range(10)])
    self.loft(rings, 0.5)


Builder.dome = _dome


def ring3(rng, mats):
    """Center court: basalt and sandstone setts in arcs, quartered by bronze inlay. All four tiles meet at the tower."""
    bed(mats['dirt'], -0.25)
    b, k = Builder(), Builder()
    cx, cy = IN1 + 0.3, IN0 - 0.3     # arcs swing round one corner of the tile
    bands = [6.2, 13.4, 20.6]
    r = 1.2
    while r < 34:
        width = 0.98
        inl = [q for q in bands if r - 0.05 <= q < r + width]
        if inl:
            # bronze ring, cut into castings
            n = max(4, int(r * 1.57 / 2.4))
            for i in range(n):
                a0, a1 = math.pi / 2 + i / n * math.pi / 2 + 0.03 / r, math.pi / 2 + (i + 1) / n * math.pi / 2 - 0.03 / r
                arc_piece(k, cx, cy, r + 0.05, r + 0.75, a0, a1, 0.03, 0.07, rng.random(), 7)
                am = (a0 + a1) / 2
                x, y = cx + (r + 0.4) * math.cos(am), cy + (r + 0.4) * math.sin(am)
                if IN0 + .3 < x < IN1 - .3 and IN0 + .3 < y < IN1 - .3:
                    k.cyl(x, y, 0.16, 0, 0.09, 0.03, rng.random(), 12)
            r += 0.82
            continue
        n = max(3, int(r * 1.57 / 1.35))
        off = rng.random() / n
        for i in range(-1, n + 1):
            a0 = math.pi / 2 + (i / n + off) * math.pi / 2 + 0.035 / r
            a1 = math.pi / 2 + ((i + 1) / n + off) * math.pi / 2 - 0.035 / r
            arc_piece(b, cx, cy, r + 0.035, r + width - 0.035, a0, a1, rng.normal(-0.02, 0.022), 0.1, rng.random(), 4, rng)
        r += width
    b.build('setts', mats['sett'])
    k.build('inlay', mats['bronze'])


def arc_piece(b, cx, cy, r0, r1, a0, a1, z, bevel, pid, seg, rng=None):
    j = (lambda: rng.normal(0, 0.012)) if rng else (lambda: 0.0)
    outer = [(cx + (r1 + j()) * math.cos(a), cy + (r1 + j()) * math.sin(a)) for a in np.linspace(a0, a1, seg)]
    inner = [(cx + (r0 + j()) * math.cos(a), cy + (r0 + j()) * math.sin(a)) for a in np.linspace(a1, a0, seg)]
    poly = outer + inner
    for q in ((-1, 0, -IN0 - 0.04), (1, 0, IN1 - 0.04), (0, -1, -IN0 - 0.04), (0, 1, IN1 - 0.04)):
        poly = clip_poly(poly, *q)
        if len(poly) < 3:
            return
    p = np.array(poly)
    if abs(np.sum(p[:, 0] * np.roll(p[:, 1], -1) - p[:, 1] * np.roll(p[:, 0], -1))) / 2 < 0.12:
        return
    keep = [i for i in range(len(p)) if np.linalg.norm(p[i] - p[i - 1]) > 0.02]
    p = p[keep]
    if len(p) >= 3:
        b.slab(p, -0.6, z, min(bevel, 0.1), pid)


def make(ring, variant, res):
    reset()
    rng = np.random.default_rng(100 * ring + variant + 11)
    mats = {'gravel': mat_gravel(), 'dirt': mat_dirt(), 'kerb': mat_kerb()}
    mats[{0: 'slate', 1: 'concrete', 2: 'iron', 3: 'sett'}[ring]] = [mat_slate, mat_concrete, mat_iron, mat_sett][ring]()
    if ring == 3:
        mats['bronze'] = mat_bronze()
    frame(rng, mats)
    [ring0, ring1, ring2, ring3][ring](rng, mats)
    return ortho_render(T, res, f'{WORK}/tile{ring}{variant}.exr', 20)


def pack(p):
    n = p['n'] / np.maximum(np.linalg.norm(p['n'], axis=-1, keepdims=True), 1e-6)
    color = to_srgb8(p['alb'])
    data = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, p['orm'][..., 0]], -1)
    mask = np.stack([p['orm'][..., 2], p['orm'][..., 1], np.clip((p['z'] + 0.8) / 1.2, 0, 1)], -1)
    u8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    return color, u8(data), u8(mask)


if __name__ == '__main__':
    res = int(sys.argv[1]) if len(sys.argv) > 1 else 1024
    if len(sys.argv) > 2:
        for a in sys.argv[2:]:
            r, v = map(int, a.split(','))
            for name, img in zip(('color', 'data', 'mask'), pack(make(r, v, res))):
                Image.fromarray(img).save(f'{WORK}/tile{r}{v}_{name}.png')
    elif os.environ.get('PACK'):
        for name, q in (('color', 88), ('data', 92), ('mask', 85)):
            strip = np.concatenate([np.asarray(Image.open(f'{WORK}/tile{r}{v}_{name}.png')) for r in range(4) for v in range(VARIANTS)])
            im = Image.fromarray(strip)
            if name == 'mask':
                im = im.resize((im.width // 2, im.height // 2), Image.BOX)
            im.save(f'{OUT}/tiles_{name}.webp', quality=q, method=5)
