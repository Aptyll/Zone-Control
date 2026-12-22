"""Everything built: player structures, the signal tower, crystals, the board's retaining wall, upgrade bays
and the quarry's machinery. Original designs. Blender axes: x east, y north, z up, so "front" is -y.
Output: kit.bin / kit.json. Usage: python structures.py [name ...] to rebuild only some (others are skipped)."""
import sys

from kitlib import *

CONC = Mat(CONCRETE, '#74777a')
CONC_D = Mat(CONCRETE, '#55595c')
STEEL = Mat(IRON, '#6b7278', metal=0.6)
STEEL_D = Mat(IRON, '#41474c', metal=0.6)
DARK = Mat(IRON, '#22262a', metal=0.4)
BLACK = Mat(PAINT, '#15181a')
TEAM = Mat(PAINT, '#ffffff', team=1.0)
TEAM_D = Mat(PAINT, '#8a8a8a', team=1.0)
BRASS = Mat(IRON, '#a07f49', metal=0.8)
OCHRE = Mat(PAINT, '#a5843c')
OXIDE = Mat(PAINT, '#7c4a38')
GREY = Mat(PAINT, '#7d8480')
GREEN = Mat(PAINT, '#5c6a5c')
WOOD = Mat(TIMBER, '#66676a')
WOOD_D = Mat(TIMBER, '#43423f')
STONE = Mat(ROCK, '#5f666c')
STONE_D = Mat(ROCK, '#4b5157')
LAMP = Mat(PAINT, '#ffc27a', glow=1.0)
TLAMP = Mat(PAINT, '#ffffff', team=1.0, glow=0.8)
EMBER = Mat(PAINT, '#ff7a34', glow=0.9)
PI = math.pi


def oct_poly(h, c):
    return [(h - c, -h), (h, -h + c), (h, h - c), (h - c, h), (-h + c, h), (-h, h - c), (-h, -h + c), (-h + c, -h)]


def sides(k, n=4):
    """Repeats a detail around the four sides."""
    for i in range(n):
        yield i, k.at(yaw=i * math.tau / n)


def lamp(k, x, y, z, s=0.12, m=LAMP):
    k.box(x, y, z, s * 1.8, s * 1.8, s * 0.5, DARK, 0.02)
    k.cyl(x, y, z + s * 0.5, s * 0.6, s * 0.9, m, 8, bevel=0.01)


def stone_stack(k, x, y, z, nx, ny, nz, s, rng):
    """Pallet of dressed slate blocks, the quarry's product."""
    for i in range(nx):
        for j in range(ny):
            for q in range(nz):
                if q == nz - 1 and rng.random() < 0.35:
                    continue
                k.box(x + (i - (nx - 1) / 2) * s[0] * 1.03 + rng.normal(0, 0.02), y + (j - (ny - 1) / 2) * s[1] * 1.04, z + q * s[2] * 1.02,
                      s[0], s[1], s[2], STONE if rng.random() < 0.6 else STONE_D, 0.035, rot=(0, 0, rng.normal(0, 0.03)))


# ------------------------------------------------------------------ player structures

def bunker():
    """6 x 6. A squat casemate: battered concrete skirt, steel corner shoes, team-painted armor roof, gate on the south."""
    k = Kit(1)
    k.prism(oct_poly(3.0, 0.75), 0, 0.28, CONC_D, 0.06)
    k.prism(oct_poly(2.86, 0.8), 0.28, 1.25, CONC, 0.07, scale=0.90)
    for i, c in sides(k):
        with c:
            # corner shoe: a leaning steel buttress with a brass foot
            with k.at(yaw=PI / 4):
                k.box(0, -3.2, 0, 1.45, 0.95, 1.5, STEEL, 0.09, taper=(0.72, 0.55), shift=(0, 0.36))
                k.box(0, -3.42, 0, 1.7, 0.7, 0.26, STEEL_D, 0.05)
                k.box(0, -3.05, 1.3, 0.62, 0.5, 0.34, TEAM, 0.06)
                k.bolts([(-0.6, -3.62, 0.26), (0.6, -3.62, 0.26)], 0.08, 0.07, BRASS)
            # firing slit: dark recess under a hooded lintel, thin light inside
            if i:
                k.box(0, -2.62, 0.62, 2.0, 0.3, 0.30, BLACK, 0.02)
                k.box(0, -2.70, 0.70, 1.7, 0.18, 0.06, LAMP, 0)
                k.box(0, -2.74, 0.94, 2.3, 0.42, 0.17, STEEL, 0.05)
                k.box(0, -2.80, 0.44, 2.2, 0.34, 0.16, STEEL_D, 0.05)
    # gate
    k.box(0, -2.78, 0.0, 2.1, 0.5, 1.28, STEEL_D, 0.07)
    k.box(0, -2.98, 0.12, 1.45, 0.2, 0.98, BLACK, 0.02)
    for q in range(4):
        k.box(0, -3.05, 0.16 + q * 0.235, 1.38, 0.1, 0.2, STEEL, 0.03)
    k.box(0, -3.0, 1.12, 2.3, 0.6, 0.2, TEAM, 0.05)
    lamp(k, -0.95, -3.02, 1.32, 0.13)
    lamp(k, 0.95, -3.02, 1.32, 0.13)
    k.box(0, -3.32, 0, 1.7, 0.5, 0.12, STEEL_D, 0.04, taper=(1, 0.5), shift=(0, 0.12))
    # upper casemate and its eight armor plates
    k.prism(oct_poly(2.45, 0.95), 1.2, 1.62, STEEL_D, 0.05)
    for i, c in sides(k):
        with c:
            k.box(0, -1.86, 1.42, 2.35, 1.0, 0.62, TEAM, 0.07, rot=(0.20, 0, 0), taper=(0.80, 0.9))
            k.box(0, -2.18, 1.86, 1.5, 0.12, 0.1, TEAM_D, 0.02, rot=(0.20, 0, 0))
            k.bolts([(-0.92, -2.12, 1.93), (0.92, -2.12, 1.93)], 0.065, 0.09, STEEL_D)
            with k.at(yaw=PI / 4):
                k.box(0, -1.98, 1.40, 1.28, 0.95, 0.60, TEAM_D, 0.07, rot=(0.24, 0, 0), taper=(0.70, 0.9))
                k.box(0, -2.0, 1.95, 0.42, 0.42, 0.06, STEEL, 0.02, rot=(0.24, 0, 0))
    # roof turntable: the sign of the unit this bunker makes stands here
    k.cyl(0, 0, 1.6, 1.58, 0.5, STEEL_D, 28, bevel=0.05)
    k.ring(0, 0, 2.08, 1.26, 1.56, 0.12, STEEL, 32)
    k.cyl(0, 0, 2.08, 1.24, 0.05, DARK, 28, bevel=0)
    k.bolts([(1.41 * math.cos(a), 1.41 * math.sin(a), 2.2) for a in np.arange(12) / 12 * math.tau], 0.06, 0.05, BRASS)
    # plant on the back: exhaust stacks, conduit, slate ballast
    for x in (-0.55, 0.55):
        k.cyl(x, 2.55, 0.9, 0.24, 1.25, STEEL_D, 12)
        k.cyl(x, 2.55, 2.1, 0.30, 0.16, STEEL, 12)
        k.cyl(x, 2.55, 2.2, 0.19, 0.07, BLACK, 12, bevel=0)
    k.tube([(-2.3, 2.7, 0.2), (-1.4, 2.78, 0.35), (-0.55, 2.8, 0.75), (-0.55, 2.7, 1.1)], 0.09, BRASS)
    stone_stack(k, 2.42, -1.0, 0.26, 1, 2, 2, (0.42, 0.62, 0.24), k.rng)
    k.box(-2.52, 0.55, 0.26, 0.5, 0.95, 0.42, GREEN, 0.05)
    k.box(-2.52, 0.55, 0.68, 0.54, 0.99, 0.09, STEEL_D, 0.03)
    return k.pack(1.8, ground=0)


def depot():
    """4 x 4. A stores vault: two fuel drums under a team-colored barrel roof."""
    k = Kit(2)
    k.box(0, 0, 0, 4.0, 4.0, 0.22, CONC_D, 0.06)
    k.box(0, 0.15, 0.22, 3.4, 3.2, 0.55, CONC, 0.07, taper=(0.95, 0.95))
    for x in (-0.86, 0.86):
        n = 9
        for i in range(n):      # ribbed barrel vault
            a0, a1 = i / n * PI, (i + 1) / n * PI
            am = (a0 + a1) / 2
            k.box(x - math.cos(am) * 0.72, 0.15, 0.72 + math.sin(am) * 0.70 - 0.05, 0.30, 2.9, 0.10, TEAM if i % 2 else TEAM_D, 0.03, rot=(0, am - PI / 2, 0))
        for y in (-1.15, 0.15, 1.45):
            k.cyl(x, y + 0.09, 0.72, 0.80, 0.18, STEEL_D, 24, rot=(PI / 2, 0, 0), bevel=0.03)
        k.cyl(x, -1.32, 0.72, 0.66, 0.1, STEEL, 20, rot=(PI / 2, 0, 0))
        k.cyl(x, -1.42, 0.74, 0.2, 0.1, BRASS, 10, rot=(PI / 2, 0, 0))
        lamp(k, x, -1.75, 0.22, 0.1)
    k.box(0, 0.15, 0.7, 0.34, 2.9, 0.5, STEEL_D, 0.05)
    k.tube([(0, -1.5, 0.4), (0, -1.72, 0.42), (0, -1.75, 1.0), (0, -1.2, 1.28), (0, 1.4, 1.28)], 0.08, BRASS)
    for x, y in ((-1.78, -1.7), (1.78, -1.7), (1.78, 1.78), (-1.78, 1.78)):
        k.box(x, y, 0, 0.4, 0.4, 0.55, STEEL, 0.05, taper=(0.8, 0.8))
    k.box(-1.35, -1.72, 0.22, 0.55, 0.36, 0.4, OCHRE, 0.04)
    return k.pack(1.4, ground=0)


def sensor():
    """3 x 3. Listening mast on a stone foot; the dish is a separate piece so it can turn."""
    k = Kit(3)
    k.prism(oct_poly(1.5, 0.45), 0, 0.24, CONC_D, 0.05)
    k.prism(oct_poly(1.2, 0.4), 0.24, 0.75, CONC, 0.06, scale=0.86)
    for i, c in sides(k, 3):
        with c:
            k.beam((0, -1.25, 0.15), (0, -0.2, 2.1), 0.2, 0.16, STEEL)
            k.box(0, -1.28, 0.1, 0.46, 0.4, 0.24, TEAM, 0.05)
    k.cyl(0, 0, 0.7, 0.42, 0.5, TEAM, 8, r2=0.34, bevel=0.05)
    k.cyl(0, 0, 1.2, 0.17, 1.15, STEEL_D, 10)
    k.cyl(0, 0, 2.2, 0.32, 0.2, STEEL, 14)
    k.box(0.75, 0.62, 0.24, 0.42, 0.5, 0.62, GREY, 0.05)
    lamp(k, -0.75, -0.72, 0.62, 0.09, TLAMP)
    return k.pack(1.4, ground=0)


def sensor_head():
    """Turning dish, origin at the pivot."""
    k = Kit(4)
    k.box(0, 0, 0, 0.42, 0.42, 0.28, STEEL_D, 0.05)
    rings = [(0.14, 0.0), (0.5, 0.09), (0.82, 0.27), (1.0, 0.46)]
    with k.at(0, 0.0, 0.42, rx=PI / 2 - 0.42):
        for (r0, z0), (r1, z1) in zip(rings, rings[1:]):
            for i in range(14):
                a = (i + 0.5) / 14 * math.tau
                L = math.hypot(r1 - r0, z1 - z0)
                k.box((r0 + r1) / 2 * math.cos(a), (r0 + r1) / 2 * math.sin(a), (z0 + z1) / 2, L, math.tau * (r0 + r1) / 2 / 14 * 1.02, 0.045,
                      TEAM if r1 > 0.9 else GREY, 0.008, rot=(0, -math.atan2(z1 - z0, r1 - r0), a))
        for a in (0.5, 2.6, 4.7):
            k.beam((0.8 * math.cos(a), 0.8 * math.sin(a), 0.28), (0, 0, 0.8), 0.045, 0.045, STEEL, 0)
        k.cyl(0, 0, 0.74, 0.1, 0.18, TLAMP, 8, bevel=0.01)
    k.box(0, 0.42, 0.12, 0.34, 0.5, 0.26, STEEL, 0.05)
    return k.pack(0.9)


def shield():
    """3 x 3. Three hooked pylons lean over a floating core (the core itself is drawn by the game)."""
    k = Kit(5)
    k.prism(oct_poly(1.5, 0.45), 0, 0.24, CONC_D, 0.05)
    k.cyl(0, 0, 0.24, 1.12, 0.34, CONC, 18, r2=1.0, bevel=0.05)
    k.ring(0, 0, 0.56, 0.52, 0.86, 0.16, TEAM, 28)
    k.cyl(0, 0, 0.56, 0.5, 0.08, DARK, 20)
    k.ring(0, 0, 0.62, 0.3, 0.42, 0.05, TLAMP, 20, bevel=0)
    for i, c in sides(k, 3):
        with c:
            p = [(-1.22, 0.2), (-1.28, 0.95), (-1.12, 1.6), (-0.72, 2.05)]
            for (y0, z0), (y1, z1), w in zip(p, p[1:], (0.42, 0.36, 0.28)):
                k.beam((0, y0, z0), (0, y1 + (y1 - y0) * .04, z1 + (z1 - z0) * .04), w, 0.3, TEAM if w == 0.36 else STEEL, 0.05)
            k.cyl(0, -0.72, 1.92, 0.13, 0.2, BRASS, 10)
            k.box(0, -1.3, 0.1, 0.62, 0.4, 0.3, STEEL_D, 0.05)
    return k.pack(1.4, ground=0)


# ------------------------------------------------------------------ neutral landmarks

def tower():
    """The quarry's old signal tower at the center of the board: battered slate, brass gallery, open lantern."""
    k = Kit(6)
    r = k.rng
    k.cyl(0, 0, 0, 1.86, 0.2, CONC_D, 8, bevel=0.05, spin=PI / 8)
    z, rad = 0.2, 1.62
    row = 0
    while z < 3.0:
        h = 0.40
        n = 8
        for i in range(n):
            a = (i + 0.5 * (row % 2)) / n * math.tau
            w = 2 * rad * math.tan(PI / n) * 0.98
            k.box(math.cos(a) * (rad - 0.24), math.sin(a) * (rad - 0.24), z, 0.52, w, h * 0.97, STONE if r.random() < 0.65 else STONE_D, 0.045, rot=(0, 0, a))
        z += h
        rad -= 0.075
        row += 1
    k.cyl(0, 0, 0.2, 1.1, 2.9, STONE_D, 12, bevel=0)
    k.cyl(0, 0, z, 1.38, 0.18, BRASS, 16, bevel=0.05)
    k.cyl(0, 0, z + 0.18, 1.2, 0.12, STEEL_D, 16)
    for i in range(8):
        a = i / 8 * math.tau
        k.beam((1.02 * math.cos(a), 1.02 * math.sin(a), z + 0.25), (0.8 * math.cos(a), 0.8 * math.sin(a), z + 1.75), 0.11, 0.11, BRASS, 0.02)
        k.beam((1.28 * math.cos(a), 1.28 * math.sin(a), z + 0.15), (1.28 * math.cos(a), 1.28 * math.sin(a), z + 0.6), 0.05, 0.05, STEEL, 0)
    k.ring(0, 0, z + 0.56, 1.24, 1.32, 0.05, STEEL, 24, bevel=0)
    k.ring(0, 0, z + 1.68, 0.62, 1.02, 0.14, STEEL_D, 20)
    for i in range(8):
        a = (i + 0.5) / 8 * math.tau
        k.box(math.cos(a) * 0.86, math.sin(a) * 0.86, z + 1.78, 0.5, 0.36, 0.07, BRASS, 0.02, rot=(0, 0.45, a))
    k.box(0, -1.52, 0.2, 0.7, 0.3, 1.05, DARK, 0.03)
    k.box(0, -1.62, 1.22, 0.95, 0.4, 0.14, STONE_D, 0.03)
    return k.pack(1.8, ground=0)


def crystal(seed, n, spread, tall):
    """A cluster of hexagonal prisms growing from broken slate. Tint and glow come from the game."""
    k = Kit(seed)
    r = k.rng
    G = Mat(PAINT, '#ffffff', team=1.0, glow=0.35)
    for i in range(n):
        a = i / max(1, n - 1) * math.tau + r.normal(0, 0.3)
        d = 0 if i == 0 else spread * r.uniform(0.6, 1.0)
        h = tall * (1.0 if i == 0 else r.uniform(0.42, 0.72))
        w = h * r.uniform(0.15, 0.19)
        tilt = 0.06 if i == 0 else r.uniform(0.28, 0.6)
        with k.at(math.cos(a) * d, math.sin(a) * d, -0.08, yaw=a, ry=tilt):
            p = [(w * math.cos(q / 6 * math.tau), w * math.sin(q / 6 * math.tau)) for q in range(6)]
            tip = [(0.2 * w * r.normal(), 0.2 * w * r.normal(), h)]
            k.hull([(x * 0.8, y * 0.8, 0) for x, y in p] + [(x, y, h * 0.3) for x, y in p] + [(x * 0.92, y * 0.92, h * r.uniform(0.68, 0.8)) for x, y in p] + tip, G, 0.012, shade=r.uniform(0.85, 1.1))
    for _ in range(6 + n):
        a, d, s = r.uniform(0, math.tau), spread * r.uniform(0.9, 1.7), r.uniform(0.09, 0.2)
        from nature import chunk
        k.hull(chunk(r, s) + np.array([math.cos(a) * d, math.sin(a) * d, s * 0.25]), STONE_D, 0.015)
    return k.pack(0.8, ground=0)


# ------------------------------------------------------------------ the board's edge

def wall():
    """One tile of retaining wall, 25 long, top at 0, foot at -9.5. Faces -y with its face at y = 0."""
    k = Kit(7)
    r = k.rng
    k.box(0, 0.75, -9.5, 25.0, 1.3, 9.35, CONC_D, 0)
    for i in range(4):
        x = -12.5 + 3.125 + i * 6.25
        for q, (z0, h) in enumerate(((-9.5, 3.5), (-6.0, 2.9), (-3.1, 2.4))):
            k.box(x, 0.14 + r.uniform(-0.03, 0.03), z0, 5.0, 0.42, h - 0.08, CONC, 0.08)
            k.bolts([], 0.1, 0.1, STEEL)
        px = x + 3.125
        if i < 3:
            k.box(px, -0.3, -9.5, 0.95, 1.2, 9.0, CONC, 0.09, taper=(1, 0.62), shift=(0, 0.2))
            k.box(px, -0.38, -1.35, 1.15, 0.85, 0.7, STEEL_D, 0.07)
    for x in (-12.5, 12.5):
        k.box(x, -0.3, -9.5, 0.95, 1.2, 9.0, CONC, 0.09, taper=(1, 0.62), shift=(0, 0.2))
        k.box(x, -0.38, -1.35, 1.15, 0.85, 0.7, STEEL_D, 0.07)
    # steel cap the slabs sit behind
    for i in range(5):
        k.box(-10 + i * 5, 0.05, -0.62, 4.94, 0.72, 0.56, STEEL, 0.08)
        k.bolts([(-10 + i * 5 + d, -0.12, -0.06) for d in (-2.0, 2.0)], 0.12, 0.08, STEEL_D)
    # drain outlets with stains are what make a wall look used
    for x in (-6.9, 5.6):
        k.cyl(x, -0.05, -2.6, 0.42, 0.55, STEEL_D, 14, rot=(PI / 2, 0, 0), bevel=0.05)
        k.cyl(x, -0.52, -2.6, 0.31, 0.1, BLACK, 14, rot=(PI / 2, 0, 0), bevel=0)
        k.box(x, -0.08, -7.6, 0.6, 0.05, 4.6, Mat(CONCRETE, '#3a3c33'), 0, taper=(0.6, 1))
    # service pipe and ladder
    k.tube([(-12.5, -0.62, -4.35), (12.5, -0.62, -4.35)], 0.16, OXIDE, 8, cap=False)
    for x in np.arange(-11.2, 12, 3.2):
        k.box(x, -0.4, -4.62, 0.16, 0.5, 0.5, STEEL_D, 0.02)
    for x in (0.9, 1.6):
        k.beam((x, -0.32, -9.3), (x, -0.32, -0.3), 0.08, 0.08, OCHRE, 0)
    for z in np.arange(-9, -0.4, 0.45):
        k.beam((0.9, -0.32, z), (1.6, -0.32, z), 0.05, 0.05, OCHRE, 0)
    # fenders at the waterline
    for x in (-9.4, -3.1, 9.4):
        k.box(x, -0.45, -9.5, 0.42, 0.4, 3.6, WOOD_D, 0.06)
    return k.pack(2.6)


def bay():
    """Upgrade bay for the bottom-left corner, 25 x 25, origin at its center: a sunken machine dock.
    North and east sides are walls up to the board; south and west drop to the quarry."""
    k = Kit(8)
    r = k.rng
    F = -3.4
    k.box(0, 0, F - 6.2, 24.4, 24.4, 5.9, CONC_D, 0)
    # floor plates
    xs = np.linspace(-12.1, 12.1, 6)
    for i in range(5):
        for j in range(5):
            k.box((xs[i] + xs[i + 1]) / 2, (xs[j] + xs[j + 1]) / 2, F - 0.5, 4.72, 4.72, 0.5 + r.uniform(-0.03, 0.03), CONC_D, 0.07, cuts=4)
    # outer faces: battered pilasters, steel lip
    for yaw in (0, -PI / 2):
        with k.at(yaw=yaw):
            for x in np.linspace(-11.6, 11.6, 6):
                k.box(x, -12.35, -9.5, 1.0, 0.9, 5.9, CONC, 0.09, taper=(1, 0.6), shift=(0, 0.16))
            for i in range(5):
                k.box(-9.8 + i * 4.9, -12.2, F - 0.42, 4.84, 0.66, 0.66, STEEL, 0.08)
            # guard rail
            for x in np.arange(-12, 12.1, 2.4):
                k.beam((x, -11.95, F), (x, -11.95, F + 1.0), 0.09, 0.09, OCHRE, 0.01)
            for z in (0.55, 1.0):
                k.tube([(-12, -11.95, F + z), (12, -11.95, F + z)], 0.05, OCHRE, 6)
    # inner walls under the board, with pipes and lights
    for yaw in (PI, PI / 2):
        with k.at(yaw=yaw):
            # local -y is the wall face looking into the bay: build it at y = -12.4 facing +y
            k.box(0, -12.3, F, 25, 0.5, 3.3, CONC_D, 0)
            for i in range(4):
                k.box(-9.375 + i * 6.25, -12.02, F + 0.15, 5.1, 0.3, 2.5, CONC, 0.07)
            for i in range(5):
                k.box(-12.5 + i * 6.25, -11.85, F, 0.8, 0.6, 3.0, STEEL_D, 0.07)
                if 0 < i < 4:
                    k.box(-12.5 + i * 6.25, -11.48, F + 2.2, 0.36, 0.16, 0.16, TLAMP, 0.02)
            for i in range(5):
                k.box(-10 + i * 5, -12.25, -0.62, 4.94, 0.66, 0.56, STEEL, 0.08)
            k.tube([(-12, -11.7, F + 1.0), (12, -11.7, F + 1.0)], 0.17, BRASS, 8)
            k.tube([(-12, -11.72, F + 1.45), (12, -11.72, F + 1.45)], 0.11, OXIDE, 8)
    # turntable: the workpiece platform
    k.cyl(-0.6, -0.8, F, 5.0, 0.22, STEEL_D, 40, bevel=0.06)
    k.ring(-0.6, -0.8, F + 0.2, 4.1, 4.75, 0.10, TEAM, 48)
    k.cyl(-0.6, -0.8, F + 0.2, 3.9, 0.12, STEEL, 40, bevel=0.04)
    for i in range(8):
        a = i / 8 * math.tau
        k.beam((-0.6 + 0.9 * math.cos(a), -0.8 + 0.9 * math.sin(a), F + 0.35), (-0.6 + 3.7 * math.cos(a), -0.8 + 3.7 * math.sin(a), F + 0.35), 0.34, 0.1, STEEL_D, 0.02)
    k.cyl(-0.6, -0.8, F + 0.3, 1.0, 0.2, BRASS, 20)
    k.cyl(-0.6, -0.8, F + 0.5, 0.55, 0.12, TLAMP, 16)
    # gantry crane straddling it
    for x in (-7.0, 5.8):
        k.box(x, -0.8, F, 0.5, 21.0, 0.16, STEEL_D, 0.03)
        k.box(x, -0.8, F + 0.16, 0.16, 21.0, 0.12, STEEL, 0.02)
        for y in (0.7, 3.5):
            k.box(x, y, F + 0.26, 0.6, 0.9, 0.5, DARK, 0.08)
        k.beam((x, 0.7, F + 0.6), (x, 1.75, F + 4.4), 0.4, 0.34, TEAM, 0.05)
        k.beam((x, 3.5, F + 0.6), (x, 2.45, F + 4.4), 0.4, 0.34, TEAM, 0.05)
        k.beam((x, 1.1, F + 2.0), (x, 3.1, F + 2.0), 0.2, 0.2, STEEL, 0.02)
        k.box(x, 2.1, F + 4.3, 0.75, 1.5, 0.5, STEEL_D, 0.06)
    for y in (1.6, 2.6):
        k.beam((-7.6, y, F + 4.95), (6.4, y, F + 4.95), 0.36, 0.46, TEAM, 0.05)
    k.box(-1.6, 2.1, F + 5.1, 1.5, 1.7, 0.6, STEEL, 0.09)
    k.cyl(-1.6, 2.1, F + 3.0, 0.05, 2.2, DARK, 6, bevel=0)
    k.box(-1.6, 2.1, F + 2.4, 0.7, 0.5, 0.6, OCHRE, 0.08)
    # furnace and ladle in the inner corner
    k.box(9.3, 9.4, F, 4.0, 3.6, 2.6, OXIDE, 0.12, taper=(0.86, 0.86))
    k.cyl(9.3, 9.4, F + 2.5, 1.2, 0.7, STEEL_D, 20, r2=0.95, bevel=0.06)
    k.cyl(9.3, 9.4, F + 3.1, 0.82, 0.08, EMBER, 20, bevel=0)
    k.box(9.3, 7.55, F + 0.4, 1.6, 0.3, 1.1, DARK, 0.05)
    k.box(9.3, 7.46, F + 0.55, 1.2, 0.2, 0.5, EMBER, 0.02)
    k.cyl(6.4, 9.9, F, 0.55, 3.6, STEEL_D, 14)
    k.cyl(6.4, 9.9, F + 3.6, 0.7, 0.24, STEEL, 14)
    k.tube([(6.4, 9.9, F + 1.6), (7.0, 9.8, F + 1.9), (7.8, 9.6, F + 1.9)], 0.22, BRASS)
    # stores along the north wall and by the lip
    for i in range(4):
        k.box(-9.6 + i * 2.3, 9.9, F, 1.9, 1.7, 1.25 if i % 2 else 1.8, (GREEN, GREY, OCHRE, GREEN)[i], 0.09)
        k.box(-9.6 + i * 2.3, 9.9, F + (1.25 if i % 2 else 1.8), 2.0, 1.8, 0.12, STEEL_D, 0.03)
    for i in range(3):
        for j in range(3 - i % 2):
            k.cyl(9.8 - i * 1.05, -9.4 + j * 1.05, F, 0.45, 1.1, (OXIDE, GREY, TEAM_D)[(i + j) % 3], 14, bevel=0.05)
            k.ring(9.8 - i * 1.05, -9.4 + j * 1.05, F + 0.5, 0.43, 0.48, 0.08, STEEL_D, 14, bevel=0)
    stone_stack(k, -9.6, -9.2, F, 2, 2, 3, (1.35, 0.95, 0.5), r)
    for x, y in ((-11.2, -11.2), (11.2, -11.2), (-11.2, 11.0)):
        k.cyl(x, y, F, 0.16, 2.6, STEEL_D, 8)
        k.box(x, y, F + 2.6, 0.6, 0.6, 0.22, STEEL, 0.05)
        k.cyl(x, y, F + 2.45, 0.2, 0.16, LAMP, 10, bevel=0)
    return k.pack(2.6)


# ------------------------------------------------------------------ quarry machinery

def derrick():
    """Timber and steel stiff-leg derrick, the kind that lifts slate blocks out of a pit."""
    k = Kit(9)
    k.box(0, 0, -0.5, 5, 5, 1.1, CONC_D, 0.12)
    k.cyl(0, 0, 0.6, 1.0, 0.5, STEEL_D, 20)
    k.truss((0, 0, 1.0), (0, 0, 19), 1.1, WOOD, 11, 0.13, 0.6)
    k.cyl(0, 0, 18.9, 0.6, 0.6, STEEL, 12)
    k.truss((0.6, -0.3, 1.6), (13.5, -5.5, 14.5), 0.95, OCHRE, 11, 0.1, 0.4)
    for p in ((-10, 5, 0), (-4, 10.5, 0)):
        k.beam((0, 0, 18.7), p, 0.42, 0.42, WOOD_D, 0.05)
        k.box(p[0], p[1], -0.6, 1.8, 1.8, 1.3, CONC, 0.1)
        k.beam((0, 0, 1.0), (p[0], p[1], 0.6), 0.36, 0.36, WOOD_D, 0.05)
    for d in (-0.2, 0.2):
        k.tube([(0, d, 19.2), (13.4, -5.4 + d, 14.5)], 0.05, DARK, 5)
        k.tube([(13.4 + d, -5.4, 14.4), (13.4 + d, -5.4, 5.4)], 0.04, DARK, 5)
    k.box(13.4, -5.4, 4.7, 0.7, 0.5, 0.8, OCHRE, 0.08)
    k.tube([(13.4, -5.4, 4.7), (12.5, -5.4, 3.6)], 0.04, DARK, 4)
    k.tube([(13.4, -5.4, 4.7), (14.3, -5.4, 3.6)], 0.04, DARK, 4)
    k.box(13.4, -5.4, 2.2, 2.4, 1.5, 1.4, STONE, 0.09)
    # winch house
    k.box(-1.0, -5.2, -0.3, 4.2, 3.0, 2.7, GREEN, 0.08)
    k.box(-1.0, -6.75, 0.6, 2.6, 0.1, 1.1, BLACK, 0.02)
    for x in (-1.9, -1.0, -0.1):
        k.box(x, -6.82, 0.66, 0.74, 0.06, 0.98, Mat(PAINT, '#e8b878', glow=0.35), 0.02)
    k.box(-1.0, -5.2, 2.4, 4.8, 3.6, 0.24, OXIDE, 0.05, rot=(0.12, 0, 0))
    k.cyl(1.9, -3.2, 0.2, 0.75, 1.6, STEEL_D, 16, rot=(0, -PI / 2, 0))
    return k.pack(3.0, ground=-0.2)


def corrugated(k, x, y, z, sx, sy, sz, mat, ribs=0.6):
    k.box(x, y, z, sx, sy, sz, mat, 0.05)
    for i in range(int(sx / ribs)):
        for s in (-1, 1):
            k.box(x - sx / 2 + (i + 0.5) * ribs, y + s * sy / 2, z + 0.05, ribs * 0.4, 0.12, sz - 0.1, mat, 0.03)
    for i in range(int(sy / ribs)):
        for s in (-1, 1):
            k.box(x + s * sx / 2, y - sy / 2 + (i + 0.5) * ribs, z + 0.05, 0.12, ribs * 0.4, sz - 0.1, mat, 0.03)


def gable(k, x, y, z, sx, sy, h, mat, over=0.5, step=0.8):
    """Pitched roof with the ridge along x, laid in strips."""
    L = math.hypot(sy / 2 + over, h)
    a = math.atan2(h, sy / 2 + over)
    n = int((sx + 2 * over) / step)
    for i in range(n):
        for s in (-1, 1):
            k.box(x - sx / 2 - over + (i + 0.5) * (sx + 2 * over) / n, y + s * (sy / 2 + over) / 2, z + h / 2 - 0.06, (sx + 2 * over) / n - 0.05, L, 0.14, mat, 0.04, rot=(-s * a, 0, 0))
    k.box(x, y, z + h - 0.08, sx + 2 * over, 0.5, 0.22, STEEL_D, 0.05)
    k.prism([(x - sx / 2 + 0.1, y - sy / 2), (x + sx / 2 - 0.1, y - sy / 2), (x + sx / 2 - 0.1, y + sy / 2), (x - sx / 2 + 0.1, y + sy / 2)], z - 0.1, z + 0.02, STEEL_D, 0)
    for s in (-1, 1):
        pts = [(x + s * (sx / 2 - 0.1), y - sy / 2, z), (x + s * (sx / 2 - 0.1), y + sy / 2, z), (x + s * (sx / 2 - 0.1), y, z + h * 0.92),
               (x + s * (sx / 2 - 0.4), y - sy / 2, z), (x + s * (sx / 2 - 0.4), y + sy / 2, z), (x + s * (sx / 2 - 0.4), y, z + h * 0.92)]
        k.hull(pts, WOOD_D)


def crusher():
    """The mill: a tall crushing house with a hopper, side shed, dust pipe and lit windows."""
    k = Kit(10)
    win = Mat(PAINT, '#e8b878', glow=0.4)
    k.box(0, 0, -1.0, 13, 10, 2.6, CONC, 0.12)
    corrugated(k, 0, 0, 1.6, 12, 9, 7.4, OXIDE, 0.75)
    gable(k, 0, 0, 9.0, 12, 9, 2.6, STEEL)
    for i in range(4):
        k.box(-4.2 + i * 2.8, -4.62, 5.6, 1.5, 0.2, 1.5, DARK, 0.03)
        k.box(-4.2 + i * 2.8, -4.72, 5.75, 1.2, 0.1, 1.2, win if i != 2 else BLACK, 0)
        k.box(-4.2 + i * 2.8, -4.78, 6.3, 1.3, 0.08, 0.1, DARK, 0)
    k.box(-2.5, -4.75, 1.4, 3.4, 0.3, 3.4, DARK, 0.05)
    for q in range(6):
        k.box(-2.5, -4.93, 1.5 + q * 0.54, 3.1, 0.12, 0.48, GREY, 0.03)
    corrugated(k, 9.4, 0.5, 0, 6.4, 7.2, 4.2, GREEN, 0.75)
    k.box(9.5, 0.4, 4.2, 7.2, 8.2, 0.24, STEEL, 0.05, rot=(0, 0.09, 0))
    k.box(9.6, -3.3, 1.7, 3.2, 0.12, 1.3, win, 0.02)
    for x in (8.0, 9.05, 10.1, 11.2):
        k.box(x, -3.4, 1.65, 0.12, 0.12, 1.4, DARK, 0)
    # roof hopper and dust stack
    k.box(3.6, 0.5, 10.4, 3.4, 3.4, 2.6, STEEL_D, 0.1, taper=(1.25, 1.25))
    k.cyl(-4.6, 2.6, 8, 0.75, 7.2, STEEL_D, 16)
    k.cyl(-4.6, 2.6, 15.2, 0.95, 0.4, STEEL, 16)
    k.cyl(-4.6, 2.6, 15.55, 0.6, 0.1, BLACK, 16, bevel=0)
    for z in (10.5, 13):
        k.cyl(-4.6, 2.6, z, 0.84, 0.24, STEEL, 16)
    k.tube([(3.6, 3.4, 8), (3.6, 5.6, 7.4), (3.6, 6.2, 5), (3.6, 6.2, 0)], 0.5, STEEL, 12)
    lamp(k, -2.5, -5.0, 5.0, 0.25)
    return k.pack(3.0, ground=-0.4)


def conveyor():
    """Inclined belt, foot at the origin, head 26 east and 9.5 up, on trestles."""
    k = Kit(11)
    A, B = np.array([0, 0, 1.0]), np.array([26, 0, 9.5])
    P = lambda t, y=0, z=0: tuple(A + (B - A) * t + np.array([0, y, z]))
    for y in (-0.85, 0.85):
        k.beam(P(0, y), P(1, y), 0.2, 0.5, OCHRE, 0.03)
        k.beam(P(0, y, 1.0), P(1, y, 1.0), 0.1, 0.1, OCHRE, 0)
        for i in range(14):
            k.beam(P(i / 13, y), P(i / 13, y, 1.0), 0.08, 0.08, OCHRE, 0)
    k.beam(P(0, 0, 0.22), P(1, 0, 0.22), 0.12, 1.45, BLACK, 0.02)
    r = k.rng
    from nature import chunk
    for i in range(46):
        s = r.uniform(0.16, 0.4)
        k.hull(chunk(r, s, n=8) + np.array(P(r.uniform(0.02, 0.98), r.normal(0, 0.28), 0.42)), STONE if r.random() < 0.5 else STONE_D)
    for t in (0.22, 0.48, 0.74, 0.95):
        x, _, z = P(t)
        for y in (-1, 1):
            k.beam((x - 0.2, y * 0.8, z), (x - 0.9, y * 1.5, -0.4), 0.22, 0.22, STEEL_D, 0.02)
            k.beam((x + 0.2, y * 0.8, z), (x + 0.9, y * 1.5, -0.4), 0.22, 0.22, STEEL_D, 0.02)
        k.beam((x, -1.2, z * 0.5), (x, 1.2, z * 0.5), 0.14, 0.14, STEEL_D, 0)
    k.box(0, 0, -0.3, 3.0, 2.8, 1.4, STEEL_D, 0.1, taper=(1.2, 1.2))
    k.box(26.3, 0, 8.9, 1.8, 2.2, 1.4, STEEL_D, 0.1)
    return k.pack(2.0, ground=-0.3)


def silos():
    k = Kit(12)
    k.box(0, 0, -0.5, 11, 6, 0.9, CONC_D, 0.1)
    for x, m in ((-2.7, GREY), (2.7, GREY)):
        for i in range(6):
            a = (i + 0.5) / 6 * math.tau
            k.beam((x + 2.0 * math.cos(a), 2.0 * math.sin(a), 0.3), (x + 2.0 * math.cos(a), 2.0 * math.sin(a), 3.4), 0.26, 0.26, STEEL_D, 0.03)
        k.cyl(x, 0, 1.3, 0.5, 1.9, STEEL_D, 24, r2=2.25)
        k.cyl(x, 0, 3.2, 2.3, 6.2, m, 28, bevel=0.06)
        for z in (3.2, 5.2, 7.2, 9.2):
            k.ring(x, 0, z, 2.28, 2.42, 0.2, STEEL, 28, bevel=0.02)
        k.cyl(x, 0, 9.4, 2.3, 1.1, STEEL, 28, r2=0.5)
        k.cyl(x, 0, 10.4, 0.5, 0.5, STEEL_D, 12)
        k.beam((x - 0.3, -2.45, 0.4), (x - 0.3, -2.45, 9.6), 0.07, 0.07, OCHRE, 0)
        k.beam((x + 0.3, -2.45, 0.4), (x + 0.3, -2.45, 9.6), 0.07, 0.07, OCHRE, 0)
        for z in np.arange(0.6, 9.6, 0.5):
            k.beam((x - 0.3, -2.45, z), (x + 0.3, -2.45, z), 0.05, 0.05, OCHRE, 0)
    k.box(0, 0, 10.2, 5.6, 0.9, 0.16, STEEL_D, 0.03)
    return k.pack(2.6, ground=-0.2)


def blocks():
    """Stacked slate blocks on timber bearers."""
    k = Kit(13)
    for y in (-0.9, 0.9):
        k.box(0, y, 0, 6.4, 0.35, 0.3, WOOD_D, 0.04)
    stone_stack(k, 0, 0, 0.3, 3, 2, 3, (2.0, 1.35, 0.95), k.rng)
    return k.pack(1.8, ground=0)


def crates():
    k = Kit(14)
    k.box(0, 0, 0, 5.6, 2.4, 2.4, OXIDE, 0.08)
    for i in range(9):
        for s in (-1, 1):
            k.box(-2.5 + i * 0.62, s * 1.2, 0.15, 0.28, 0.12, 2.1, OXIDE, 0.03)
    for x in (-2.75, 2.75):
        for y in (-1.15, 1.15):
            k.box(x, y, 0, 0.22, 0.22, 2.46, STEEL_D, 0.03)
    k.box(4.4, -0.3, 0, 1.6, 1.5, 1.3, WOOD, 0.05)
    k.box(4.6, -0.2, 1.3, 1.1, 1.1, 0.9, WOOD, 0.05, rot=(0, 0, 0.3))
    for i in range(3):
        k.cyl(3.6 + i * 1.0, 1.4, 0, 0.42, 1.1, (GREEN, OXIDE, GREEN)[i], 14, bevel=0.05)
    k.tube([(-1.5, -1.9, 0.18), (1.9, -1.9, 0.18)], 0.18, STEEL, 10)
    k.tube([(-1.3, -2.3, 0.18), (2.1, -2.3, 0.18)], 0.18, STEEL, 10)
    k.tube([(-1.4, -2.1, 0.5), (2.0, -2.1, 0.5)], 0.18, STEEL, 10)
    return k.pack(1.6, ground=0)


def mast():
    """Yard light."""
    k = Kit(15)
    k.box(0, 0, -0.2, 0.9, 0.9, 0.7, CONC, 0.06)
    k.cyl(0, 0, 0.4, 0.25, 6.6, STEEL_D, 8, r2=0.16)
    k.beam((0, 0, 6.8), (0, -1.5, 7.3), 0.12, 0.12, STEEL_D, 0)
    k.box(0, -1.6, 7.1, 0.7, 0.9, 0.22, STEEL, 0.04)
    k.box(0, -1.6, 7.04, 0.5, 0.7, 0.08, LAMP, 0)
    return k.pack(1.4, ground=0)


def raft():
    """Dewatering raft with a pump, moored in the flooded pit."""
    k = Kit(16)
    for y in (-1.8, 1.8):
        k.tube([(-3.8, y, 0), (-3.3, y, 0), (3.3, y, 0), (3.8, y, 0)], 0.62, OXIDE, 12)
    for i in range(12):
        k.box(-3.3 + i * 0.6, 0, 0.55, 0.55, 4.8, 0.14, WOOD, 0.03)
    k.box(0.3, 0, 0.7, 2.6, 1.5, 0.3, STEEL_D, 0.05)
    k.box(-0.1, 0, 1.0, 1.6, 1.2, 1.1, GREEN, 0.1)
    k.cyl(1.35, 0, 1.0, 0.55, 0.9, OCHRE, 16)
    k.tube([(1.35, 0, 1.8), (1.35, 0, 2.2), (2.1, 0, 2.3), (3.6, 0, 1.4), (4.6, 0, 0.3), (5.4, 0.1, -0.9)], 0.22, DARK, 8)
    for x, y in ((-3.3, -2.2), (-3.3, 2.2), (3.2, 2.2), (3.2, -2.2)):
        k.beam((x, y, 0.6), (x, y, 1.6), 0.07, 0.07, OCHRE, 0)
    for y in (-2.2, 2.2):
        k.tube([(-3.3, y, 1.6), (3.2, y, 1.6)], 0.04, OCHRE, 6)
    return k.pack(1.6, ground=-0.2)


def landing():
    """Service platform bolted to a side wall: deck on piles, davit, stores. Wall side is +y at y = 0; deck at -3."""
    k = Kit(21)
    r = k.rng
    for x in (-3.9, 0, 3.9):
        k.box(x, -5.0, -10.5, 0.8, 0.8, 7.0, CONC, 0.08)
        k.beam((x, -4.8, -5.4), (x, -0.6, -8.2), 0.3, 0.3, STEEL_D, 0.03)
    for i in range(7):
        k.box(-3.9 + i * 1.3, -2.9, -3.4, 1.24, 5.6, 0.3, CONC_D if i in (0, 6) else STEEL_D, 0.05)
    k.box(0, -5.75, -3.5, 9.3, 0.35, 0.62, STEEL, 0.06)
    for x in (-4.6, 4.6):
        k.box(x, -2.9, -3.5, 0.3, 5.7, 0.62, STEEL, 0.06)
    for x in np.arange(-4.4, 4.5, 2.2):
        k.beam((x, -5.6, -3.0), (x, -5.6, -2.0), 0.09, 0.09, OCHRE, 0.01)
    k.tube([(-4.4, -5.6, -2.05), (4.4, -5.6, -2.05)], 0.05, OCHRE, 6)
    k.cyl(3.2, -3.6, -3.1, 0.42, 0.35, STEEL_D, 14)
    k.beam((3.2, -3.6, -3.0), (3.2, -3.6, -0.9), 0.3, 0.3, OCHRE, 0.04)
    k.beam((3.2, -3.6, -1.0), (3.2, -7.4, -0.5), 0.24, 0.24, OCHRE, 0.03)
    k.cyl(3.2, -7.2, -3.6, 0.04, 3.0, DARK, 6, bevel=0)
    k.box(-3.0, -1.7, -3.1, 2.0, 1.6, 1.4, GREEN, 0.08)
    k.box(-0.7, -1.5, -3.1, 1.5, 1.3, 1.0, WOOD, 0.05, rot=(0, 0, 0.12))
    for x, y in ((-3.6, -4.2), (-2.6, -4.4), (-3.1, -3.5)):
        k.cyl(x, y, -3.1, 0.42, 1.05, (OXIDE, GREY, GREEN)[int(r.integers(0, 3))], 14, bevel=0.05)
    return k.pack(2.4)


def buffer():
    """End of the tramway: a timber and rail stop."""
    k = Kit(22)
    for y in (-0.62, 0.62):
        k.beam((-1.3, y, 0.1), (0.3, y, 1.3), 0.22, 0.22, STEEL_D, 0.03)
        k.beam((0.3, y, 0.0), (0.3, y, 1.5), 0.22, 0.22, STEEL_D, 0.03)
    k.box(0.05, 0, 0.75, 0.4, 2.3, 0.55, WOOD_D, 0.05)
    k.box(0.9, 0, -0.1, 1.2, 2.8, 0.9, STONE_D, 0.12)
    return k.pack(1.0, ground=0)


def hut():
    """Quarrymen's shelter: slate rubble walls and a slate roof."""
    k = Kit(17)
    r = k.rng
    for z in range(5):
        for yaw, L in ((0, 6.0), (PI / 2, 4.4), (PI, 6.0), (-PI / 2, 4.4)):
            with k.at(yaw=yaw):
                x = -L / 2
                d = 2.2 if abs(L - 6) < 0.1 else 3.0
                while x < L / 2 - 0.1:
                    w = min(r.uniform(0.6, 1.4), L / 2 - x)
                    if not (yaw == 0 and z < 4 and -0.6 < x + w / 2 < 0.8):
                        k.box(x + w / 2, -d + 0.2, z * 0.5, w * 0.97, 0.5, 0.49, STONE if r.random() < .5 else STONE_D, 0.05)
                    x += w
    k.box(0.1, -1.9, 0, 1.2, 0.2, 2.0, WOOD_D, 0.03)
    k.box(0, 0, 0, 5.4, 3.8, 2.4, DARK, 0)
    gable(k, 0, 0, 2.5, 6.0, 4.4, 1.7, Mat(ROCK, '#565c66'), 0.35, 0.7)
    k.box(2.2, 0.6, 3.2, 0.8, 0.8, 1.8, STONE_D, 0.05)
    return k.pack(1.8, ground=0)


def track():
    """12 units of narrow-gauge tramway."""
    k = Kit(18)
    for i in range(14):
        k.box(-5.6 + i * 0.86, k.rng.normal(0, 0.03), -0.06, 0.34, 2.1, 0.18, WOOD_D, 0.03, rot=(0, 0, k.rng.normal(0, 0.02)))
    for y in (-0.62, 0.62):
        k.box(0, y, 0.12, 12.0, 0.1, 0.18, STEEL, 0.02)
    return k.pack(0.6, ground=0)


def cart():
    """Tipping ore tub with a load of slate."""
    k = Kit(19)
    for x in (-0.7, 0.7):
        for y in (-0.62, 0.62):
            k.cyl(x, y + 0.06, 0.62, 0.34, 0.12, DARK, 14, rot=(PI / 2, 0, 0))
    k.box(0, 0, 0.62, 2.5, 0.9, 0.22, STEEL_D, 0.04)
    k.box(0, 0, 0.84, 1.9, 1.0, 0.95, OXIDE, 0.06, taper=(1.25, 1.35))
    from nature import chunk
    for i in range(12):
        s = k.rng.uniform(0.2, 0.42)
        k.hull(chunk(k.rng, s, n=9) + np.array([k.rng.uniform(-0.8, 0.8), k.rng.uniform(-0.35, 0.35), 1.85 + k.rng.uniform(-0.1, 0.12)]), STONE)
    return k.pack(1.0, ground=0)


NAMES = ['bunker', 'depot', 'sensor', 'sensor_head', 'shield', 'tower', 'wall', 'bay', 'derrick', 'crusher', 'conveyor',
         'silos', 'blocks', 'crates', 'mast', 'raft', 'hut', 'track', 'cart', 'landing', 'buffer']

if __name__ == '__main__':
    p = Pack()
    for n in NAMES:
        p.add(n, globals()[n]())
    p.add('crystal0', crystal(31, 4, 0.34, 1.35))
    p.add('crystal1', crystal(32, 6, 0.44, 1.75))
    p.add('crystal2', crystal(33, 8, 0.56, 2.3))
    p.save('kit')
