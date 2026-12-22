"""Bunker, center tower and crystals for the Panel Cut concept. Run with Blender's Python: `python bunker.py`.
Reuses the hard-surface helpers of the forge map. Blender axes: the door faces -y, z is up."""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../../../art/forge/map'))
from kitlib import Kit, Mat, Pack  # noqa: E402

# the last number of Mat is "metal"; glow marks lights
ARMOR = Mat(0, '#4b525b')
PLATE = Mat(0, '#5d656f')
DARK = Mat(0, '#2a2f35')
DOOR = Mat(0, '#727b86')
FLOOR = Mat(0, '#3b4148')
TEAM = Mat(0, '#c9ced4', team=1.0)
MARK = Mat(0, '#eef2f5')
TLIGHT = Mat(0, '#ffffff', team=1.0, glow=1.0)
LAMP = Mat(0, '#e8f1ff', glow=0.8)

W = 1.3    # half width of the doorway
BACK = -0.35  # y of the doorway's back wall
TOP = 2.35


class Even:
    """Stands in for the kit's random generator so the paint is clean and even."""

    def uniform(self, a, b):
        return 1.0


def clean_kit(seed):
    k = Kit(seed)
    k.rng = Even()
    return k


def body():
    k = clean_kit(1)
    for s in (-1, 1):  # plinth, open at the doorway
        k.box(s * (3 + W) / 2, 0, 0, 3 - W, 6.0, 0.22, DARK, bevel=0.07)
    k.box(0, (3 + BACK) / 2, 0, 2 * W + 0.2, 3 - BACK, 0.22, DARK, bevel=0.07)
    # two shoulders and a rear block, all sloped outward: one low armored mass with a doorway cut into it
    for s in (-1, 1):
        k.hull([(s * x, y, z) for x, y, z in (
            (W, -2.8, 0.2), (2.82, -2.8, 0.2), (2.82, 2.82, 0.2), (W, 2.82, 0.2),
            (W, -2.18, TOP), (2.32, -2.18, TOP), (2.32, 2.32, TOP), (W, 2.32, TOP))], ARMOR, bevel=0.09)
        # heavy corner plates
        for y0, y1, t0, t1 in ((-2.95, -1.45, -2.24, -1.45), (1.45, 2.95, 1.45, 2.38)):
            k.hull([(s * x, y, z) for x, y, z in (
                (1.62, y0, 0.2), (2.95, y0, 0.2), (2.95, y1, 0.2), (1.62, y1, 0.2),
                (1.62, t0, TOP + 0.1), (2.4, t0, TOP + 0.1), (2.4, t1, TOP + 0.1), (1.62, t1, TOP + 0.1))], PLATE, bevel=0.08)
        # door frame, with a light strip that marks the way out
        k.hull([(s * x, y, z) for x, y, z in (
            (W - 0.02, -2.98, 0.2), (W + 0.26, -2.98, 0.2), (W + 0.26, BACK, 0.2), (W - 0.02, BACK, 0.2),
            (W - 0.02, -2.28, TOP + 0.14), (W + 0.26, -2.28, TOP + 0.14), (W + 0.26, BACK, TOP + 0.14), (W - 0.02, BACK, TOP + 0.14))], DARK, bevel=0.05)
        k.box(s * (W + 0.12), -1.3, TOP + 0.12, 0.09, 1.5, 0.045, TLIGHT, bevel=0.01)
    k.hull([(x, y, z) for x in (-W - 0.1, W + 0.1) for y, z in ((BACK, 0.2), (2.82, 0.2), (BACK, TOP), (2.32, TOP))], ARMOR, bevel=0.06)
    # roof: one team-color plate that carries the symbol
    k.box(0, 0.98, TOP - 0.02, 3.1, 2.5, 0.16, DARK, bevel=0.05)
    k.box(0, 0.98, TOP + 0.06, 2.86, 2.26, 0.14, TEAM, bevel=0.06, seg=2)
    # inside the doorway: floor, back wall, one lamp bar
    k.box(0, (-2.95 + BACK) / 2, 0.02, 2 * W, 2.95 + BACK, 0.06, FLOOR, bevel=0.0)
    k.box(0, BACK - 0.03, 0.25, 2 * W - 0.1, 0.08, 1.9, DARK, bevel=0.02)
    k.box(0, BACK - 0.1, 1.55, 2 * W - 0.5, 0.06, 0.16, LAMP, bevel=0.02)
    for i in range(3):
        k.box(0, -2.55 + i * 0.62, 0.075, 1.3, 0.09, 0.02, TLIGHT, bevel=0.0)
    # ramp
    k.hull([(x, y, z) for x in (-W, W) for y, z in ((-2.9, 0.0), (-2.9, 0.1), (-4.35, 0.0), (-4.35, 0.03))], FLOOR, bevel=0.02)
    for s in (-1, 1):
        k.hull([(s * x, y, z) for x in (W, W + 0.2) for y, z in ((-2.9, 0.0), (-2.9, 0.26), (-4.45, 0.0), (-4.45, 0.08))], PLATE, bevel=0.03)
    for i in range(4):
        y = -3.1 - i * 0.3
        z = 0.1 - (-2.9 - y) / 1.45 * 0.07
        k.box(0, y, z - 0.01, 2 * W - 0.5, 0.06, 0.03, PLATE, bevel=0.0)
    return k


def leaf(s):
    """Half of the door: a sloped slab that also roofs the doorway. Slides sideways into the shoulder."""
    k = clean_kit(2)
    x0, x1 = (0.015, W) if s > 0 else (-W, -0.015)
    t = 0.2
    zt = TOP - 0.08
    k.hull([(x, y, z) for x in (x0, x1) for y, z in ((-2.72, 0.26), (-2.72 + t, 0.26), (-2.13, zt), (-2.13 + t, zt - t))], DOOR, bevel=0.035)
    k.box((x0 + x1) / 2, (-2.13 + BACK) / 2, zt - t, x1 - x0, BACK + 2.13, t, DOOR, bevel=0.035)
    # one raised band across both faces, in team color: reads as "door" from above
    c = s * 0.32
    k.box(c + s * 0.1, (-2.05 + BACK) / 2, zt - 0.01, 0.34, 1.35, 0.05, TEAM, bevel=0.015)
    k.hull([(c + s * 0.1 + dx, y, z) for dx in (-0.17, 0.17) for y, z in ((-2.68, 0.55), (-2.27, 1.88), (-2.735, 0.57), (-2.325, 1.9))], TEAM, bevel=0.0)
    return k


def shapes(r):
    """The game's four unit marks: circle, chevron, square, diamond. North is +y."""
    circle = [(r * math.cos(i / 40 * math.tau), r * math.sin(i / 40 * math.tau)) for i in range(40)]
    chev = [(0, 1.25 * r), (-0.95 * r, -0.85 * r), (0, -0.4 * r), (0.95 * r, -0.85 * r)]
    sq = [(-0.9 * r, -0.9 * r), (0.9 * r, -0.9 * r), (0.9 * r, 0.9 * r), (-0.9 * r, 0.9 * r)]
    dia = [(0, 1.3 * r), (-0.82 * r, 0), (0, -1.3 * r), (0.82 * r, 0)]
    return circle, chev, sq, dia


def symbol(i):
    k = clean_kit(3)
    k.prism(shapes(0.72)[i], TOP + 0.18, TOP + 0.27, MARK, bevel=0.0)
    return k


def tower():
    k = clean_kit(4)
    ngon = lambda r, n=8: [(r * math.cos((i + 0.5) / n * math.tau), r * math.sin((i + 0.5) / n * math.tau)) for i in range(n)]
    k.prism(ngon(1.9), 0, 0.3, DARK, bevel=0.08)
    k.prism(ngon(1.45), 0.3, 0.75, ARMOR, bevel=0.08, scale=0.85)
    k.prism(ngon(0.62), 0.7, 3.4, PLATE, bevel=0.06, scale=0.7)
    k.prism(ngon(0.95), 3.35, 3.65, DARK, bevel=0.07)
    k.prism(ngon(0.6), 3.62, 3.76, LAMP, bevel=0.03)
    return k


def crystal(seed):
    k = clean_kit(seed)
    body = Mat(0, '#d5dbe0', team=1.0, glow=0.10)
    for i, (x, y, h, r) in enumerate(((0, 0, 1.5, 0.36), (0.5, -0.25, 0.9, 0.26), (-0.42, 0.22, 0.8, 0.24))):
        with k.at(x, y, 0, rx=-0.2 * (y > 0) + 0.12, ry=x * 0.5):
            pts = [(r * math.cos(a), r * math.sin(a), 0) for a in [j / 6 * math.tau for j in range(6)]]
            pts += [(r * 1.12 * math.cos(a), r * 1.12 * math.sin(a), h * 0.68) for a in [j / 6 * math.tau for j in range(6)]]
            k.hull(pts + [(0.03, 0, h)], body, bevel=0.012)
    k.cyl(0, 0, 0, 0.95, 0.07, DARK, n=24, bevel=0.02)
    return k


p = Pack()
p.add('bunker', body().pack(ao_dist=1.8, ground=0, rays=64, solid=False))
p.add('doorL', leaf(-1).pack(ao_dist=0.8))
p.add('doorR', leaf(1).pack(ao_dist=0.8))
for i in range(4):
    p.add(f'mark{i}', symbol(i).pack(ao_dist=0.3))
p.add('tower', tower().pack(ao_dist=1.8, ground=0, solid=False))
p.add('crystal', crystal(5).pack(ao_dist=1.0, ground=0))
open(f'{HERE}/assets/kit.bin', 'wb').write(p.blob)
json.dump(p.meta, open(f'{HERE}/assets/kit.json', 'w'), separators=(',', ':'))
