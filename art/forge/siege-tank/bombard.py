"""Bombard: the Howitzer of the Knight set. A castle on wheels: a keep with a crown of battlements behind the gun, the
shields of its crew hung along the sides, a hooped cannon like those that broke such walls, and a ram shaped like the
face of a great helm. It drives, digs in and fires exactly like the Howitzer, and what is broad and painted on that one is broad and
painted here: the nose, the plates beside it, the roof of the turret, the legs and the shields."""
import math
import os
import sys

sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../units"))
import model as M
from armor import band, grow  # the shapes of the other knights. It finds a `kit` here, too, and these two need nothing from it
from kit import Part, at, rot
from mathutils import Matrix

NAME = "bombard"

# polished armor plates with brass edges and pale marks, as in knight.py. Columns as in surface.LOOK
LOOK = {
    "team": ("#b8b8b8", 0.42, 0.0, 0.35, 0.10, 1.0),
    "plate": ("#939ca7", 0.32, 0.70, 0.30, 0.25, 0.0),
    "metal": ("#4d545e", 0.44, 0.60, 0.45, 0.0, 0.0),
    "barrel": ("#6d7580", 0.36, 0.80, 0.30, 0.0, 0.0),
    "mark": ("#b4afa1", 0.55, 0.0, 0.35, 0.0, 0.0),
    "warn": ("#b4afa1", 0.55, 0.0, 0.35, 0.0, 0.0),
}

PAINTED = {"team"}
STRIPED = set()
POLISHED = {"plate": 0.6, "barrel": 0.45}

TX = M.TURRET_X


def panel(p, outline, z0, z1, mat="team", m=None, rim=0.020, trim="brass", slope=0.012):
    """A plate that lies on the deck, with an edge of another metal around it."""
    p.loft(grow(outline, rim), grow(outline, rim * 0.7), z0, z0 + (z1 - z0) * 0.55, trim, m, bevel=0.4)
    p.loft(outline, grow(outline, -slope), z0, z1, mat, m)


def stripe(p, outline, a, b, wide, z, m=None):
    """A pale stripe from a to b across a plate. It ends where the plate does."""
    s = band(grow(outline, -0.020), a, b, wide)
    p.loft(s, s, z - 0.006, z + 0.006, "mark", m, bevel=0)


def merlon(p, outline, z0, z1, m):
    """One tooth of a battlement. Its pale cap is what shows from the height of a match."""
    p.loft(outline, outline, z0, z1 - 0.035, "plate", m, bevel=0.7)
    p.loft(grow(outline, 0.012), grow(outline, -0.006), z1 - 0.035, z1, "mark", m, bevel=0.5)


# ---------------------------------------------------------------- hull

def nose(p):
    """Two sloped plates that meet in a ridge of brass, with one broad arrow across both that says where the front is."""
    for s in (1, -1):
        o = [(1.06, s * 0.045), (1.83, s * 0.045), (1.83, s * 0.44), (1.44, s * 0.60), (1.06, s * 0.64)]
        panel(p, o, 0.0, 0.055, m=M.SLOPE)
        stripe(p, o, (1.66, 0.0), (1.24, s * 0.64), 0.125, 0.055, M.SLOPE)
    p.box(1.05, 1.84, -0.030, 0.030, 0.0, 0.085, "brass", M.SLOPE, top=0.014, bevel=0.6)


def skirts(p):
    """A row of knights' shields along each side, where the Howitzer has its slabs."""
    for s in (1, -1):
        for x0, x1 in M.SKIRTS:
            c, w = (x0 + x1) / 2, (x1 - x0) / 2
            o = [(c - w, 0.97), (c + w, 0.97), (c + w, 0.76), (c + w * 0.62, 0.585), (c, 0.435), (c - w * 0.62, 0.585), (c - w, 0.76)]
            p.prism(o, *sorted((s * 1.13, s * 1.205)), "brass", bevel=0.5)
            p.prism(grow(o, -0.030), *sorted((s * 1.135, s * 1.235)), "plate", bevel=0.8)
            # the arrow of the set in the color of the player
            for k in (1, -1):
                arm = [(c, 0.60), (c + k * w * 0.80, 0.60 + w * 0.36), (c + k * w * 0.80, 0.715 + w * 0.36), (c, 0.715)]
                p.prism(arm, *sorted((s * 1.225, s * 1.245)), "team", bevel=0.3)
            p.box(x0 + 0.02, x1 - 0.02, *sorted((s * 1.08, s * 1.215)), 0.94, 0.995, "plate", top=0.02)
            p.bolts([(x0 + 0.10, s * 1.232, 0.90), (x1 - 0.10, s * 1.232, 0.90)], 0.022, 0.016 * s, "brass", "Y")


def deck(p):
    for s in (1, -1):
        for x0, x1, paint in ((-1.20, -0.66, "plate"), (-0.44, 0.34, "metal")):
            p.box(x0, x1, *sorted((s * 0.755, s * 1.095)), 0.983, 1.003, paint, top=0.012, bevel=0.5)
        a, b = sorted((s * 0.775, s * 1.075))
        panel(p, [(0.58, a), (1.28, a), (1.28, b), (0.58, b)], 0.983, 1.010)
    p.strut((0.28, 0.70, 1.0), (0.28, 0.70, 1.10), 0.03, "dark")


def chassis():
    return M.chassis((M.tub, nose, M.lamps, M.crew, M.engine, M.rear, M.fenders, skirts, deck))


def blade():
    """The ram, with the face of a great helm: a ridge down the middle, a slit to look through, and holes to breathe."""
    x, _, z = M.BLADE_PIVOT
    p = Part("blade", pivot=M.BLADE_PIVOT, kind="hull", bevel=0.014)
    m = at(x, 0, z) @ rot(-8, "Y")
    turn = 17.0  # degrees that each half falls back from the ridge
    for s in (1, -1):
        h = m @ at(0.160, 0, 0) @ rot(s * turn, "Z")
        y0, y1 = sorted((0.0, s * 0.80))
        p.prism([(-0.075, 0.00), (0.0, 0.00), (0.035, 0.20), (0.010, 0.44), (-0.045, 0.53), (-0.090, 0.52), (-0.060, 0.40), (-0.045, 0.20)], y0, y1, "plate", h)
        # its back is dark, because that is the side which shows when it digs in
        y0, y1 = sorted((s * 0.05, s * 0.77))
        p.prism([(-0.055, 0.03), (-0.085, 0.03), (-0.059, 0.20), (-0.074, 0.40), (-0.098, 0.495), (-0.070, 0.495), (-0.045, 0.40), (-0.030, 0.20)], y0, y1, "metal", h, bevel=0.5)
        # painted below the slit
        y0, y1 = sorted((s * 0.055, s * 0.74))
        p.prism([(0.0, 0.03), (0.012, 0.03), (0.050, 0.19), (0.044, 0.255), (0.0, 0.255)], y0, y1, "team", h, bevel=0.5)
        y0, y1 = sorted((s * 0.050, s * 0.66))
        p.prism([(0.0, 0.285), (0.034, 0.285), (0.028, 0.345), (0.0, 0.345)], y0, y1, "dark", h, bevel=0)
        # the brow over it
        y0, y1 = sorted((s * 0.0, s * 0.78))
        p.prism([(0.0, 0.350), (0.050, 0.350), (0.044, 0.400), (0.0, 0.412)], y0, y1, "brass", h, bevel=0.5)
        for k in range(4):
            p.tube([(0.030, 0.021), (0.054, 0.021)], "dark", h @ at(0, s * (0.16 + 0.12 * k), 0.135), seg=8, axis="X")
        # a broad edge on top, which shows the arrow of the ram from above
        y0, y1 = sorted((s * 0.0, s * 0.80))
        p.prism([(-0.180, 0.515), (-0.020, 0.500), (-0.020, 0.545), (-0.170, 0.560)], y0, y1, "plate", h, bevel=0.6)
    p.prism([(0.130, -0.01), (0.190, 0.0), (0.220, 0.20), (0.195, 0.45), (0.130, 0.575), (-0.020, 0.575), (-0.020, 0.540), (0.095, 0.54)], -0.034, 0.034, "brass", m, bevel=0.7)
    for y in (-0.42, 0.42):
        p.tube([(-0.10, 0.05), (0.10, 0.05)], "steel", at(x, y, z), seg=12, axis="Y", bevel=0.3)
        p.prism([(-0.045, 0.0), (0.045, 0.0), (0.03, 0.12), (-0.03, 0.12)], y - 0.05, y + 0.05, "metal", m, bevel=0.6)
    return p.build()


# ---------------------------------------------------------------- turret

def turret():
    """The guns' house: two halves with the gun between them and broad painted roofs, as on the Howitzer, and behind
    them the keep, a tower with a crown of battlements that holds the shells."""
    p = Part("turret", pivot=(TX, 0, 0), kind="turret", bevel=0.016)
    c = at(TX, 0, 0)
    p.tube([(1.05, 0.54), (1.10, 0.54), (1.13, 0.50)], "metal", c, seg=32, axis="Z", bevel=0.3)
    for s in (1, -1):
        lo = [(-0.62, s * 0.21), (0.44, s * 0.21), (0.58, s * 0.30), (0.42, s * 0.56), (-0.50, s * 0.56), (-0.66, s * 0.44)]
        hi = [(-0.58, s * 0.25), (0.34, s * 0.25), (0.46, s * 0.31), (0.33, s * 0.51), (-0.46, s * 0.51), (-0.60, s * 0.42)]
        p.loft(lo, hi, 1.12, 1.46, "plate", c)
        panel(p, grow(hi, -0.006), 1.450, 1.530, m=c, rim=0.022)
        # hinge posts for the shields
        p.tube([(1.16, 0.045), (1.60, 0.045)], "steel", c @ at(0.46, s * 0.50, 0), seg=10, axis="Z")
        p.box(0.36, 0.47, *sorted((s * 0.40, s * 0.52)), 1.20, 1.27, "dark", c)
    p.box(-0.60, 0.44, -0.22, 0.22, 1.11, 1.15, "dark", c, bevel=0.4)
    keep(p, c)
    # sight box, front left
    p.box(0.05, 0.30, 0.47, 0.60, 1.30, 1.44, "metal", c)
    p.box(0.295, 0.31, 0.495, 0.575, 1.335, 1.405, "glass", c, bevel=0)
    return p.build()


def keep(p, c):
    """The tower. Its walls stand out over its foot, and the front of the crown is open, because the gun comes back that way."""
    foot, wall, top, tooth = 1.14, 1.665, 1.790, 1.965  # heights
    x0, x1, y1, thick = -1.310, -0.610, 0.540, 0.115  # the crown from outside, and its wall
    p.box(-0.74, -0.60, -0.40, 0.40, 1.12, 1.24, "metal", c)
    p.box(-1.22, -1.14, -0.42, 0.42, 1.17, 1.33, "metal", c)
    for s in (1, -1):
        p.prism([(-0.62, foot), (-1.16, foot + 0.04), (-1.16, 1.56), (-0.62, 1.56)], *sorted((s * 0.36, s * 0.42)), "plate", c)
    square = lambda a, b, y: [(a, -y), (b, -y), (b, y), (a, y)]
    out = x0 + 0.02
    p.loft([(-1.180, -0.36), (-1.120, -0.36), (-1.120, 0.36), (-1.180, 0.36)], [(out, -0.36), (-1.120, -0.36), (-1.120, 0.36), (out, 0.36)], 1.530, wall, "plate", c, bevel=0.5)
    for s in (1, -1):
        p.loft([(-1.180, s * 0.36), (x1, s * 0.36), (x1, s * 0.42), (-1.180, s * 0.42)], [(out, s * 0.36), (x1, s * 0.36), (x1, s * (y1 - 0.02)), (out, s * (y1 - 0.02))], 1.530, wall, "plate", c, bevel=0.5)
        p.box(x0 - 0.012, x1, *sorted((s * 0.36, s * (y1 + 0.012))), wall - 0.020, wall + 0.020, "brass", c, bevel=0.5)
    p.box(x0 - 0.012, -1.120, -0.36, 0.36, wall - 0.020, wall + 0.020, "brass", c, bevel=0.5)
    # the wall around the roof, and the teeth on it
    wide, inner = 0.235, y1 - thick
    p.box(x0, x0 + thick, -inner, inner, wall, top, "plate", c, bevel=0.5)
    for s in (1, -1):
        p.box(x0, x1, *sorted((s * inner, s * y1)), wall, top, "plate", c, bevel=0.5)
        side = lambda pts: [(x, s * y) for x, y in pts]
        merlon(p, side([(x0, y1), (x0, y1 - wide), (x0 + thick, y1 - wide), (x0 + thick, inner), (x0 + wide, inner), (x0 + wide, y1)]), top, tooth, c)
        merlon(p, side([(x1 - wide, y1), (x1 - wide, inner), (x1, inner), (x1, y1)]), top, tooth, c)
    merlon(p, square(x0, x0 + thick, 0.120), top, tooth, c)
    panel(p, square(x0 + thick + 0.03, x1 - 0.02, y1 - thick - 0.03), wall, 1.745, m=c, rim=0.016)
    # its gate: a grate, behind which the shells turn
    for y in (-0.27, -0.09, 0.09, 0.27):
        p.box(-1.185, -1.150, y - 0.021, y + 0.021, 1.30, 1.56, "steel", c, bevel=0.4)
    for z in (1.40, 1.50):
        p.box(-1.180, -1.155, -0.36, 0.36, z - 0.018, z + 0.018, "steel", c, bevel=0.4)
    p.box(-1.225, -1.215, -0.10, 0.10, 1.22, 1.27, "glow", c, bevel=0)


def cradle():
    tx, _, tz = M.TRUNNION
    p = Part("cradle", pivot=(tx, 0, tz), kind="elev", bevel=0.012)
    m = at(tx, 0, tz)
    p.prism([(-0.30, -0.15), (0.70, -0.10), (0.86, -0.12), (0.92, -0.17), (0.60, -0.215), (-0.22, -0.23)], -0.13, 0.13, "metal", m)
    for s in (1, -1):
        p.prism([(-0.28, -0.16), (0.62, -0.13), (0.74, 0.0), (0.44, 0.10), (-0.28, 0.10)], *sorted((s * 0.125, s * 0.16)), "plate", m)
    for y in (-0.10, 0.10):
        p.tube([(-0.26, 0.055), (-0.22, 0.072), (0.50, 0.072), (0.54, 0.055), (0.60, 0.055)], ["steel", "dark", "steel", "steel"], m @ at(0, y, 0.315), seg=14, axis="X")
    p.box(-0.16, 0.46, -0.05, 0.05, 0.285, 0.365, "metal", m, bevel=0.6)
    # its armor closes the slot between the two roofs, with the arrow of the set on it
    o = [(-0.30, -0.19), (0.44, -0.19), (0.61, 0.0), (0.44, 0.19), (-0.30, 0.19)]
    panel(p, o, 0.385, 0.450, m=m, rim=0.016)
    for s in (1, -1):
        half = [(-0.30, 0.0), (0.61, 0.0), (0.44, s * 0.19), (-0.30, s * 0.19)]
        stripe(p, half, (0.33, 0.0), (0.12, s * 0.19), 0.10, 0.450, m)
    p.tube([(0.60, 0.255), (0.63, 0.275), (0.74, 0.275), (0.77, 0.245)], "brass", m, seg=14, axis="X", phase=0.5, bevel=0.6)
    return p.build()


def sleeve():
    """Outer barrel: iron staves held together by hoops, as bombards were made."""
    tx, _, tz = M.TRUNNION
    p = Part("sleeve", pivot=(tx, 0, tz), kind="barrel", bevel=0.012)
    m = at(tx, 0, tz) @ Matrix.Diagonal((1, 1.2, 1.2, 1))
    p.box(-0.62, -0.26, -0.155, 0.155, -0.15, 0.155, "metal", m, top=0.02)
    p.box(-0.70, -0.60, -0.11, 0.11, -0.10, 0.11, "steel", m)
    p.strut((tx - 0.52, 0.15, tz + 0.02), (tx - 0.52, 0.25, tz + 0.06), 0.018, "steel", seg=6)
    p.tube([(-0.28, 0.15), (0.80, 0.15), (0.82, 0.172), (1.40, 0.166), (1.42, 0.15)], ["metal", "metal", "barrel", "metal"], m, seg=14, axis="X", phase=0.5, bevel=0.4)
    for a, b, mat in ((0.83, 0.92, "brass"), (1.05, 1.12, "steel"), (1.29, 1.40, "brass")):
        p.tube([(a, 0.168), (a + 0.012, 0.205), (b - 0.012, 0.205), (b, 0.168)], mat, m, seg=14, axis="X", phase=0.5, bevel=0.4)
    for y in (-0.10, 0.10):
        p.strut((tx + 0.45, y, tz + 0.315), (tx + 0.90, y, tz + 0.315), 0.026, "steel", seg=8)
    p.box(0.86, 0.94, -0.15, 0.15, 0.16, 0.30, "metal", m, top=0.015)
    return p.build()


def muzzle():
    """Inner barrel with the wide mouth of a bombard."""
    tx, _, tz = M.TRUNNION
    p = Part("inner", pivot=(tx, 0, tz), kind="barrel", bevel=0.012)
    m = at(tx, 0, tz) @ Matrix.Diagonal((1, 1.38, 1.38, 1))
    x = 1.47
    p.tube([(0.34, 0.118), (x, 0.118), (x + 0.02, 0.124)], "barrel", m, seg=16, axis="X")
    p.tube([(x, 0.118), (x + 0.02, 0.152), (x + 0.09, 0.152), (x + 0.11, 0.126)], "brass", m, seg=16, axis="X", bevel=0.4)
    p.tube([(x + 0.08, 0.126), (x + 0.22, 0.134), (x + 0.34, 0.180), (x + 0.41, 0.236), (x + 0.49, 0.244), (x + 0.525, 0.226), (x + 0.530, 0.160), (x + 0.36, 0.110)],
           ["barrel", "barrel", "plate", "plate", "plate", "plate", "dark"], m, seg=16, axis="X", bevel=0.4)
    p.tube([(x + 0.355, 0.110), (x + 0.365, 0.110)], "dark", m, seg=16, axis="X")
    return p.build()


def leaf():
    """Left shield, folded back along the turret: a kite shield that lies on its side, its point to the rear."""
    x0, x1, z0, z1, y = TX - 0.46, TX + 0.46, 1.19, 1.64, 0.560
    p = Part("leaf_L", pivot=M.LEAF_A, kind="turret", bevel=0.018)
    k = math.tan(math.radians(M.RAKE))
    lean = lambda pts: [(x - (z - z0) * k, z) for x, z in pts]
    mid = (z0 + z1) / 2
    o = [(x1, z0), (x1, z1), (x0 + 0.30, z1), (x0, mid), (x0 + 0.30, z0)]
    p.prism(lean(o), y - 0.02, y + 0.09, "plate")
    p.prism(lean(grow(o, -0.032)), y + 0.085, y + 0.160, "team", taper=0.92)
    # one broad arrow, pointing to the point of the shield
    for s in (1, -1):
        v = [(x0 + 0.34, mid), (x0 + 0.34 + 0.130, mid + s * 0.165), (x0 + 0.34 + 0.255, mid + s * 0.165), (x0 + 0.34 + 0.125, mid)]
        p.prism(lean(v), y + 0.150, y + 0.168, "mark", bevel=0)
    for x in (x0 + 0.32, x1 - 0.16):
        p.prism([(x - 0.03, z0 + 0.04), (x + 0.03, z0 + 0.04), (x + 0.03 - 0.36 * k, z0 + 0.40), (x - 0.03 - 0.36 * k, z0 + 0.40)], y - 0.045, y - 0.015, "dark", bevel=0.4)
    m = at(*M.LEAF_A) @ rot(-M.RAKE, "Y")
    for a, b in ((-0.02, 0.13), (0.18, 0.33), (0.37, 0.49)):
        p.tube([(a, 0.058), (b, 0.058)], "brass", m, seg=12, axis="Z")
    return p.build()


def mast():
    """The mast with the pennon of the crew, cut from sheet metal."""
    p = Part("mast", pivot=(TX - 0.30, -0.34, 1.30), kind="turret", bevel=0.008)
    x, y = TX - 0.30, -0.34
    p.strut((x, y, 1.10), (x, y, 1.52), 0.030, "steel", seg=10)
    p.strut((x, y, 1.50), (x, y, 2.16), 0.014, "steel", seg=6)
    p.tube([(0.0, 0.026), (0.022, 0.030), (0.05, 0.0)], "brass", at(x, y, 2.15), seg=8, axis="Z")
    flag = [(-0.012, 2.12), (-0.42, 2.075), (-0.30, 2.01), (-0.42, 1.945), (-0.012, 1.90)]
    p.prism([(x + a, b) for a, b in flag], y - 0.006, y + 0.006, "team", bevel=0)
    p.prism([(x + a, b) for a, b in ((-0.012, 2.122), (-0.085, 2.114), (-0.085, 1.906), (-0.012, 1.898))], y - 0.009, y + 0.009, "mark", bevel=0)
    return p.build()


PARTS = {f.__name__: f for f in (chassis, blade, turret, cradle, sleeve, muzzle, leaf, mast)}
