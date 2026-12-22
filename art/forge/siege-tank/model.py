"""The Howitzer: an original six-wheeled gun carrier that digs itself in.

Its own way of transforming, taken from towed field guns rather than from any game:
  * two armored trail beams ride along the flanks and swing out behind the hull like the split trail
    of a field gun, then drop and bite in with spades
  * the suspension kneels, and an anchor blade folds down from the nose
  * the gun rises on lift columns, elevates, and its barrel telescopes to full length
  * four shield leaves unfold from the turret sides into a wide mantlet

Axes: +X forward, +Y left, +Z up, ground at z = 0. One unit is one world unit in the game.
Everything is authored in the packed (travel) pose.
"""
import math

import bpy
from mathutils import Matrix

from kit import Part, at, mirrored, rot

TURRET_X = -0.42
WHEELS_X = [1.12, -0.02, -1.16]
WHEEL_Y = 0.94
WHEEL_R = 0.39
ARM_DX = 0.42  # swing arm pivot sits this far ahead of the axle
ARM_Z = 0.62
HULL_DROP = 0.14
TRUNNION = (TURRET_X + 0.12, 0.0, 1.50)
LIFT = 0.36
ELEV0 = 3.0
ELEV1 = 43.0
EXTEND = 1.02
BLADE_PIVOT = (1.99, 0.0, 0.52)
LEAF_A = (TURRET_X + 0.48, 0.555, 1.18)
LEAF_B = (TURRET_X - 0.42, 0.668, 1.18)
TRAIL_PIVOT = (-1.46, 0.90, 1.13)


def chassis():
    p = Part("chassis", bevel=0.016)
    # lower tub, slung between the wheels
    p.prism([(-1.70, 0.46), (-1.50, 0.33), (1.28, 0.33), (1.92, 0.60), (1.90, 0.68), (1.28, 0.86), (-1.70, 0.86)], -0.60, 0.60, "metal")
    # belly ribs and drive line, seen from low angles
    for x in (-1.0, -0.35, 0.3, 0.9):
        p.box(x - 0.05, x + 0.05, -0.52, 0.52, 0.27, 0.34, "dark")
    # upper hull: one long armored deck that tapers to the nose
    lo = [(-1.78, -0.70), (-1.62, -0.86), (0.95, -0.86), (1.62, -0.52), (1.62, 0.52), (0.95, 0.86), (-1.62, 0.86), (-1.78, 0.70)]
    hi = [(-1.70, -0.62), (-1.56, -0.76), (0.72, -0.76), (1.12, -0.46), (1.12, 0.46), (0.72, 0.76), (-1.56, 0.76), (-1.70, 0.62)]
    p.loft(lo, hi, 0.84, 1.00, "plate")
    # nose: two sloped plates in team color with a gap down the middle
    for s in (1, -1):
        p.loft([(1.06, s * 0.05), (1.86, s * 0.05), (1.86, s * 0.46), (1.44, s * 0.62), (1.06, s * 0.66)],
               [(1.06, s * 0.06), (1.80, s * 0.06), (1.80, s * 0.44), (1.42, s * 0.58), (1.06, s * 0.62)], 0.0, 0.055, "team",
               at(1.1, 0, 0.985) @ rot(22, "Y") @ at(-1.1, 0, 0))
        # head lamps in hooded boxes at the corners of the nose
        a, b = sorted((s * 0.60, s * 0.76))
        p.box(1.28, 1.52, a, b, 0.80, 0.93, "dark", top=0.012)
        p.box(1.515, 1.53, a + 0.025, b - 0.025, 0.825, 0.90, "glow", bevel=0)
        # brackets that carry the anchor blade
        p.prism([(1.78, 0.44), (2.02, 0.47), (2.02, 0.57), (1.80, 0.68)], *sorted((s * 0.34, s * 0.37)), "metal")
        p.prism([(1.78, 0.44), (2.02, 0.47), (2.02, 0.57), (1.80, 0.68)], *sorted((s * 0.47, s * 0.50)), "metal")
        # tow eyes
        p.tube([(-0.03, 0.055), (0.03, 0.055)], "steel", at(1.90, s * 0.24, 0.56), seg=10, axis="Y")
    p.box(1.12, 1.72, -0.035, 0.035, 0.80, 0.90, "dark", rot(0, "Y"))
    # low crew compartment on the front left, engine bay on the front right: the nose is lopsided on purpose
    p.loft([(0.40, 0.08), (0.98, 0.08), (1.10, 0.20), (1.10, 0.52), (0.90, 0.68), (0.40, 0.68)],
           [(0.44, 0.13), (0.86, 0.13), (0.95, 0.22), (0.95, 0.46), (0.80, 0.60), (0.44, 0.60)], 1.0, 1.19, "team")
    p.box(0.50, 0.78, 0.22, 0.52, 1.185, 1.215, "metal", top=0.01)
    p.tube([(0, 0.075), (0.02, 0.075), (0.03, 0.06)], "dark", at(0.64, 0.37, 1.212), seg=12, axis="Z")
    # vision slits
    for y in (0.24, 0.40):
        p.box(1.00, 1.07, y - 0.06, y + 0.06, 1.05, 1.115, "glass", bevel=0.4)
    p.box(0.60, 0.84, 0.635, 0.665, 1.06, 1.12, "glass", bevel=0.4)
    # engine bay with louvers
    p.box(0.36, 1.00, -0.70, -0.06, 0.995, 1.06, "metal", top=0.03)
    for i in range(7):
        x = 0.44 + i * 0.078
        p.box(x, x + 0.045, -0.63, -0.13, 1.05, 1.085, "dark", at(x, 0, 1.06) @ rot(-24, "Y") @ at(-x, 0, -1.06), bevel=0.3)
    p.box(0.385, 0.425, -0.66, -0.10, 1.05, 1.10, "plate")
    p.box(0.965, 0.995, -0.66, -0.10, 1.05, 1.10, "plate")
    # two fat exhausts beside the bay
    for dx in (0.0, 0.17):
        p.tube([(0, 0.055), (0.17, 0.055), (0.17, 0.068), (0.24, 0.068), (0.24, 0.045), (0.12, 0.045)],
               ["metal", "steel", "steel", "steel", "dark"], at(0.10 + dx, -0.62, 1.0) @ rot(-14, "X"), seg=12, axis="Z")
    # turret ring
    p.tube([(0.99, 0.60), (1.035, 0.60), (1.05, 0.57)], "dark", at(TURRET_X, 0, 0), seg=32, axis="Z", bevel=0.3)
    p.bolts([(TURRET_X + 0.585 * math.cos(a * math.pi / 9 + 0.1), 0.585 * math.sin(a * math.pi / 9 + 0.1), 1.033) for a in range(18)], 0.014, 0.014, "steel")
    # rear deck: hatches, a team panel and stowage
    p.box(-1.69, -1.10, -0.345, 0.345, 0.995, 1.035, "team", top=0.015)
    for s in (1, -1):
        p.cut_box(-1.62, -1.30, s * 0.36 if s > 0 else -0.66, 0.66 if s > 0 else -0.36, 0.995, 1.05, 0.03, "metal", top=0.012)
        p.box(-1.50, -1.42, s * 0.49, s * 0.53, 1.045, 1.075, "steel", bevel=0.3)
    # rear face: ammunition hatch, lamps, jerry cans
    p.box(-1.84, -1.74, -0.36, 0.36, 0.50, 0.84, "plate", top=0.01)
    p.box(-1.865, -1.835, -0.28, 0.28, 0.56, 0.78, "metal", bevel=0.6)
    for y in (-0.18, 0.18):
        p.strut((-1.875, y - 0.05, 0.67), (-1.875, y + 0.05, 0.67), 0.012, "steel", seg=6)
    for s in (1, -1):
        p.box(-1.80, -1.76, s * 0.50, s * 0.62, 0.70, 0.76, "glow", bevel=0)
    # fenders over the wheels, with angled mudguards at both ends
    for s in (1, -1):
        a, b = sorted((s * 0.70, s * 1.12))
        p.box(-1.56, 1.34, a, b, 0.93, 0.985, "plate", top=0.008)
        p.box(-0.02, 0.34, a, b, -0.055, 0.0, "plate", at(1.33, 0, 0.985) @ rot(38, "Y"))
        p.box(0.045, 0.30, a + 0.045, b - 0.045, -0.002, 0.016, "team", at(1.33, 0, 0.985) @ rot(38, "Y"), top=0.012, bevel=0.5)
        p.box(-0.32, 0.02, a, b, -0.055, 0.0, "plate", at(-1.55, 0, 0.985) @ rot(-38, "Y"))
        e = s * 1.12
        a, b = sorted((e - s * 0.03, e))
        # skirt teeth between the wheels
        for x in (0.55, -0.59):
            p.prism([(x - 0.17, 0.95), (x + 0.17, 0.95), (x + 0.09, 0.70), (x - 0.09, 0.70)], a, b, "metal")
            p.bolts([(x - 0.1, e, 0.90), (x + 0.1, e, 0.90)], 0.016, 0.012 * s, "steel", "Y")
        # saddles that carry the folded trail beam
        for x in (-0.55, 0.45):
            p.prism([(x - 0.07, 0.98), (x + 0.07, 0.98), (x + 0.05, 1.035), (x - 0.05, 1.035)], *sorted((s * 0.76, s * 1.04)), "dark")
        # hinge post for the trail
        p.tube([(0.70, 0.135), (0.98, 0.135), (1.0, 0.12), (1.02, 0.12)], "metal", at(TRAIL_PIVOT[0], s * TRAIL_PIVOT[1], 0), seg=14, axis="Z", bevel=0.3)
        p.box(-1.74, -1.42, *sorted((s * 0.62, s * 0.92)), 0.72, 0.92, "metal")
        # suspension housings behind the wheels
        for wx in WHEELS_X:
            p.tube([(0.56, 0.15), (0.66, 0.15), (0.70, 0.11)], "dark", at(wx + ARM_DX, 0, ARM_Z) @ (rot(0, "X") if s > 0 else rot(180, "X")), seg=12, axis="Y", bevel=0.4)
    # deck plates under the trail beams and beside the turret, so the open deck is not bare
    for s in (1, -1):
        # only the front pair is painted: with the nose it makes one big block of team color
        for x0, x1, paint in ((-1.20, -0.66, "plate"), (-0.44, 0.34, "metal"), (0.56, 1.30, "team")):
            p.box(x0, x1, *sorted((s * 0.755, s * 1.095)), 0.983, 1.003, paint, top=0.012, bevel=0.5)
            for x in (x0 + 0.05, x1 - 0.05):
                p.bolts([(x, s * 0.82, 0.999), (x, s * 1.02, 0.999)], 0.012, 0.009, "steel")
        for k in range(5):
            p.box(-0.36 + k * 0.14, -0.29 + k * 0.14, *sorted((s * 0.84, s * 1.0)), 0.998, 1.008, "dark", bevel=0)
    # antenna base and cable runs along the deck
    p.strut((0.28, 0.70, 1.0), (0.28, 0.70, 1.10), 0.03, "dark")
    p.strut((-0.98, -0.70, 1.012), (0.30, -0.70, 1.012), 0.014, "dark", seg=6)
    p.strut((-0.98, 0.70, 1.012), (0.36, 0.70, 1.012), 0.014, "dark", seg=6)
    return p.build()


def wheel():
    """Airless tyre with thick lugs. Authored around the axle, outer face toward +Y."""
    p = Part("wheel", pivot=(0, 0, 0), kind="wheel", bevel=0.01)
    r = WHEEL_R
    w = 0.18
    p.tube([(-w * 0.8, r * 0.60), (-w, r * 0.68), (-w, r * 0.86), (-w * 0.72, r * 0.945), (w * 0.72, r * 0.945), (w, r * 0.86), (w, r * 0.68), (w * 0.8, r * 0.60)],
           "rubber", seg=28, axis="Y", bevel=0.0, caps=False)
    # chevron lugs, alternating left and right
    n = 14
    for i in range(n):
        for s in (1, -1):
            a = 360 * (i + (0.5 if s < 0 else 0)) / n
            m = rot(a, "Y") @ at(0, 0, r * 0.93) @ rot(s * 20, "Z")
            p.box(-0.032, 0.032, *sorted((s * 0.005, s * w * 0.98)), -0.02, r * 0.07, "rubber", m, bevel=0.5, top=0.007)
    # rim, spokes and hub
    p.tube([(-w * 0.7, r * 0.62), (w * 0.62, r * 0.62), (w * 0.72, r * 0.60), (w * 0.72, r * 0.53), (w * 0.25, r * 0.48)], ["dark", "plate", "plate", "dark"], seg=28, axis="Y")
    for i in range(6):
        m = rot(i * 60, "Y")
        p.prism([(-0.035, 0.06), (0.035, 0.06), (0.05, r * 0.52), (-0.05, r * 0.52)], w * 0.22, w * 0.52, "metal", m, bevel=0.6)
    p.tube([(w * 0.1, 0.095), (w * 0.72, 0.095), (w * 0.80, 0.075), (w * 0.98, 0.06), (w * 1.0, 0.035)], ["metal", "metal", "plate", "plate"], seg=12, axis="Y")
    p.bolts([(0.075 * math.cos(k * math.pi / 3), w * 0.74, 0.075 * math.sin(k * math.pi / 3)) for k in range(6)], 0.011, 0.02, "steel", "Y")
    return p.build(bevel_segments=1)


def arm():
    """Trailing arm from the hull housing back to the axle. Pivot at the hull end."""
    p = Part("arm", kind="hull", bevel=0.012)
    p.prism([(0.07, 0.07), (0.09, 0.0), (0.06, -0.08), (-ARM_DX, -(ARM_Z - WHEEL_R) - 0.065), (-ARM_DX - 0.07, -(ARM_Z - WHEEL_R)), (-ARM_DX, -(ARM_Z - WHEEL_R) + 0.065)], -0.045, 0.045, "metal")
    p.tube([(-0.06, 0.085), (0.06, 0.085)], "steel", seg=12, axis="Y", bevel=0.3)
    p.tube([(-0.06, 0.07), (0.17, 0.07)], "dark", at(-ARM_DX, 0, -(ARM_Z - WHEEL_R)), seg=12, axis="Y")
    return p.build(bevel_segments=1)


def trail():
    """Left trail beam, folded forward along the flank."""
    px, py, pz = TRAIL_PIVOT
    p = Part("trail_L", pivot=TRAIL_PIVOT, kind="hull", bevel=0.014)
    # hinge knuckle
    p.tube([(-0.10, 0.15), (0.075, 0.15), (0.10, 0.125)], "metal", at(px, py, pz), seg=16, axis="Z", bevel=0.4)
    p.tube([(0.10, 0.05), (0.13, 0.05)], "steel", at(px, py, pz), seg=6, axis="Z")
    # box beam: deep at the hinge, slim at the foot
    p.loft([(px + 0.06, py - 0.13), (px + 1.72, py - 0.075), (px + 1.72, py + 0.085), (px + 0.06, py + 0.14)],
           [(px + 0.08, py - 0.11), (px + 1.70, py - 0.055), (px + 1.70, py + 0.065), (px + 0.08, py + 0.12)], pz - 0.085, pz + 0.07, "metal")
    # armor cap in team color, in two pieces with a gap so it reads as bolted on
    for x0, x1 in ((0.20, 0.86), (0.90, 1.50)):
        f = lambda x: 0.135 - 0.035 * x
        p.loft([(px + x0, py - f(x0)), (px + x1, py - f(x1)), (px + x1, py + f(x1)), (px + x0, py + f(x0))],
               [(px + x0 + 0.025, py - f(x0) + 0.03), (px + x1 - 0.025, py - f(x1) + 0.03), (px + x1 - 0.025, py + f(x1) - 0.03), (px + x0 + 0.025, py + f(x0) - 0.03)],
               pz + 0.066, pz + 0.115, "team")
        p.bolts([(px + x0 + 0.06, py + 0.055, pz + 0.114), (px + x1 - 0.06, py - 0.045, pz + 0.114)], 0.013, 0.01, "steel")
    # hydraulic ram on the inner side
    p.strut((px + 0.16, py - 0.155, pz - 0.02), (px + 0.80, py - 0.135, pz - 0.02), 0.038, "dark", seg=10)
    p.strut((px + 0.80, py - 0.135, pz - 0.02), (px + 1.30, py - 0.10, pz - 0.02), 0.021, "steel", seg=8)
    # hazard band near the foot
    p.loft([(px + 1.53, py - 0.088), (px + 1.66, py - 0.082), (px + 1.66, py + 0.092), (px + 1.53, py + 0.098)],
           [(px + 1.53, py - 0.07), (px + 1.66, py - 0.065), (px + 1.66, py + 0.075), (px + 1.53, py + 0.08)], pz - 0.09, pz + 0.085, "warn")
    return p.build()


def spade():
    """Left spade, folded flat on the end of the trail. Its pivot is the foot of the beam."""
    px, py, pz = TRAIL_PIVOT[0] + 1.72, TRAIL_PIVOT[1] + 0.005, TRAIL_PIVOT[2] - 0.01
    p = Part("spade_L", pivot=(px, py, pz), kind="hull", bevel=0.012)
    p.tube([(-0.12, 0.062), (0.12, 0.062)], "steel", at(px, py, pz), seg=12, axis="Y", bevel=0.3)
    # broad blade with a bent toe
    p.prism([(px + 0.02, pz + 0.035), (px + 0.46, pz + 0.045), (px + 0.56, pz - 0.03), (px + 0.545, pz - 0.05), (px + 0.44, pz + 0.0), (px + 0.02, pz - 0.035)], py - 0.20, py + 0.20, "plate")
    for y in (-0.13, 0.0, 0.13):
        p.prism([(px + 0.05, pz + 0.03), (px + 0.40, pz + 0.04), (px + 0.36, pz + 0.075), (px + 0.09, pz + 0.085)], py + y - 0.014, py + y + 0.014, "metal", bevel=0.5)
    for y in (-0.15, -0.05, 0.05, 0.15):
        p.prism([(px + 0.52, pz - 0.0), (px + 0.64, pz - 0.075), (px + 0.53, pz - 0.05)], py + y - 0.03, py + y + 0.03, "steel", bevel=0.4)
    return p.build()


def blade():
    """Anchor blade. Rides upright in front of the nose like a ram plate, folds forward and down to dig in."""
    x, _, z = BLADE_PIVOT
    p = Part("blade", pivot=BLADE_PIVOT, kind="hull", bevel=0.014)
    m = at(x, 0, z) @ rot(-8, "Y")
    p.prism([(-0.035, 0.03), (0.02, 0.03), (0.045, 0.24), (0.02, 0.40), (-0.035, 0.52), (-0.065, 0.51), (-0.03, 0.38), (-0.01, 0.22)], -0.74, 0.74, "plate", m)
    p.prism([(0.02, 0.06), (0.05, 0.10), (0.065, 0.24), (0.045, 0.34), (0.02, 0.36)], -0.60, -0.10, "team", m)
    p.prism([(0.02, 0.06), (0.05, 0.10), (0.065, 0.24), (0.045, 0.34), (0.02, 0.36)], 0.10, 0.60, "team", m)
    for y in (-0.67, 0.0, 0.67):
        p.prism([(0.0, 0.02), (0.05, 0.05), (0.075, 0.24), (0.04, 0.42), (-0.01, 0.46)], y - 0.03, y + 0.03, "metal", m, bevel=0.5)
    # teeth along the cutting edge
    for k in range(7):
        y = -0.63 + k * 0.21
        p.prism([(-0.02, 0.49), (-0.055, 0.49), (-0.085, 0.60), (-0.07, 0.605)], y - 0.055, y + 0.055, "steel", m, bevel=0.4)
    for y in (-0.42, 0.42):
        p.tube([(-0.10, 0.05), (0.10, 0.05)], "steel", at(x, y, z), seg=12, axis="Y", bevel=0.3)
        p.prism([(-0.045, 0.0), (0.045, 0.0), (0.03, 0.12), (-0.03, 0.12)], y - 0.05, y + 0.05, "metal", m, bevel=0.6)
    return p.build()


def turret():
    p = Part("turret", pivot=(TURRET_X, 0, 0), kind="turret", bevel=0.016)
    c = at(TURRET_X, 0, 0)
    p.tube([(1.05, 0.54), (1.10, 0.54), (1.13, 0.50)], "metal", c, seg=32, axis="Z", bevel=0.3)
    # split body: two side casemates with an open slot for the gun between them
    for s in (1, -1):
        lo = [(-0.62, s * 0.21), (0.44, s * 0.21), (0.58, s * 0.30), (0.42, s * 0.56), (-0.50, s * 0.56), (-0.66, s * 0.44)]
        hi = [(-0.56, s * 0.23), (0.22, s * 0.23), (0.32, s * 0.29), (0.22, s * 0.46), (-0.44, s * 0.46), (-0.58, s * 0.38)]
        p.loft(lo, hi, 1.12, 1.46, "plate", c)
        # team roof plates
        lo = [(-0.52, s * 0.25), (0.18, s * 0.25), (0.27, s * 0.30), (0.19, s * 0.44), (-0.42, s * 0.44), (-0.54, s * 0.37)]
        hi = [(-0.50, s * 0.265), (0.165, s * 0.265), (0.24, s * 0.305), (0.175, s * 0.42), (-0.41, s * 0.42), (-0.52, s * 0.36)]
        p.loft(lo, hi, 1.455, 1.495, "team", c)
        p.bolts([(TURRET_X - 0.46, s * 0.30, 1.494), (TURRET_X + 0.13, s * 0.30, 1.494), (TURRET_X - 0.38, s * 0.395, 1.494)], 0.013, 0.01, "steel")
        # hinge posts for the shield leaves
        p.tube([(1.16, 0.045), (1.60, 0.045)], "steel", c @ at(0.46, s * 0.50, 0), seg=10, axis="Z")
        p.box(0.36, 0.47, *sorted((s * 0.40, s * 0.52)), 1.20, 1.27, "dark", c)
        # smoke dischargers on the shoulder
        for k in range(3):
            m = c @ at(-0.30 + k * 0.105, s * 0.52, 1.33) @ rot(-s * 52, "X")
            p.tube([(0, 0.036), (0.13, 0.036), (0.13, 0.026), (0.09, 0.026)], ["metal", "steel", "dark"], m, seg=8, axis="Z")
    # floor of the gun slot
    p.box(-0.60, 0.44, -0.22, 0.22, 1.11, 1.15, "dark", c, bevel=0.4)
    # ammunition bustle at the back: frame around the rotating drum
    p.box(-0.74, -0.60, -0.40, 0.40, 1.12, 1.24, "metal", c)
    for s in (1, -1):
        p.prism([(-0.62, 1.14), (-1.16, 1.18), (-1.16, 1.34), (-1.04, 1.44), (-0.62, 1.44)], *sorted((s * 0.36, s * 0.42)), "plate", c)
    p.box(-1.22, -1.14, -0.42, 0.42, 1.17, 1.33, "metal", c)
    p.box(-1.225, -1.215, -0.10, 0.10, 1.22, 1.27, "glow", c, bevel=0)
    # sight box, front left
    p.box(0.05, 0.30, 0.47, 0.60, 1.30, 1.44, "metal", c)
    p.box(0.295, 0.31, 0.495, 0.575, 1.335, 1.405, "glass", c, bevel=0)
    return p.build()


def drum():
    """Revolving magazine: six shells around a spindle, turning one step per shot."""
    x = TURRET_X - 0.88
    p = Part("drum", pivot=(x, 0, 1.36), kind="drum", bevel=0.010)
    m = at(x, 0, 1.36)
    p.tube([(-0.25, 0.10), (-0.25, 0.27), (-0.20, 0.29), (-0.16, 0.29), (-0.16, 0.13), (0.16, 0.13), (0.16, 0.29), (0.20, 0.29), (0.24, 0.26), (0.24, 0.08)],
           ["metal", "metal", "plate", "metal", "dark", "metal", "plate", "metal", "metal"], m, seg=18, axis="X", bevel=0.0)
    for k in range(6):
        q = m @ rot(60 * k + 30, "X") @ at(0, 0, 0.205)
        p.tube([(-0.17, 0.072), (0.17, 0.072)], "steel", q, seg=12, axis="X")
        p.tube([(-0.05, 0.078), (0.02, 0.078)], "warn", q, seg=12, axis="X")
    return p.build(bevel_segments=1)


def lift():
    """Lift columns and trunnion yoke. Slides straight up."""
    tx, _, tz = TRUNNION
    p = Part("lift", pivot=(tx, 0, tz), kind="turret", bevel=0.012)
    for s in (1, -1):
        p.box(tx - 0.17, tx + 0.17, *sorted((s * 0.17, s * 0.23)), 1.13, tz - 0.04, "metal")
        p.prism([(tx - 0.17, tz - 0.08), (tx + 0.17, tz - 0.08), (tx + 0.11, tz + 0.11), (tx - 0.11, tz + 0.11)], *sorted((s * 0.165, s * 0.245)), "plate")
        p.tube([(0.22, 0.085), (0.275, 0.085), (0.29, 0.065)], "steel", at(tx, 0, tz) @ (rot(0, "X") if s > 0 else rot(180, "X")), seg=12, axis="Y", bevel=0.4)
        for dx in (-0.11, 0.11):
            p.strut((tx + dx, s * 0.20, 0.98), (tx + dx, s * 0.20, 1.20), 0.036, "steel", seg=10)
    return p.build()


def cradle():
    tx, _, tz = TRUNNION
    p = Part("cradle", pivot=(tx, 0, tz), kind="elev", bevel=0.012)
    m = at(tx, 0, tz)
    # trough under the barrel
    p.prism([(-0.30, -0.15), (0.70, -0.10), (0.86, -0.12), (0.92, -0.17), (0.60, -0.215), (-0.22, -0.23)], -0.13, 0.13, "metal", m)
    for s in (1, -1):
        p.prism([(-0.28, -0.16), (0.62, -0.13), (0.74, 0.0), (0.44, 0.10), (-0.28, 0.10)], *sorted((s * 0.125, s * 0.16)), "plate", m)
    # recuperators: twin cylinders above the barrel
    for y in (-0.10, 0.10):
        p.tube([(-0.26, 0.055), (-0.22, 0.072), (0.50, 0.072), (0.54, 0.055), (0.60, 0.055)], ["steel", "dark", "steel", "steel"], m @ at(0, y, 0.255), seg=14, axis="X")
        for x in (-0.12, 0.38):
            p.tube([(x, 0.083), (x + 0.05, 0.083)], "metal", m @ at(0, y, 0.255), seg=14, axis="X")
    p.box(-0.16, 0.46, -0.05, 0.05, 0.225, 0.305, "metal", m, bevel=0.6)
    p.box(-0.06, 0.34, -0.085, 0.085, 0.32, 0.35, "team", m, top=0.012)
    # front collar the barrel slides through
    p.tube([(0.60, 0.225), (0.63, 0.24), (0.72, 0.24), (0.75, 0.215)], "metal", m, seg=8, axis="X", phase=0.5, bevel=0.6)
    return p.build()


def sleeve():
    """Outer barrel and breech. Recoils in the cradle."""
    tx, _, tz = TRUNNION
    p = Part("sleeve", pivot=(tx, 0, tz), kind="barrel", bevel=0.012)
    m = at(tx, 0, tz)
    p.box(-0.62, -0.26, -0.155, 0.155, -0.15, 0.155, "metal", m, top=0.02)
    p.box(-0.70, -0.60, -0.11, 0.11, -0.10, 0.11, "steel", m)
    p.strut((tx - 0.52, 0.15, tz + 0.02), (tx - 0.52, 0.25, tz + 0.06), 0.018, "steel", seg=6)
    p.tube([(-0.28, 0.15), (0.80, 0.15), (0.82, 0.19), (1.30, 0.178), (1.32, 0.20), (1.41, 0.20), (1.43, 0.17)],
           ["metal", "metal", "plate", "metal", "metal", "dark"], m, seg=8, axis="X", phase=0.5, bevel=0.5)
    # cooling slots along the jacket
    for k in range(8):
        for x in (0.90, 1.03, 1.16):
            p.box(x, x + 0.08, -0.02, 0.02, 0.165, 0.174, "dark", m @ rot(45 * k, "X"), bevel=0)
    # rods that run into the recuperators
    for y in (-0.10, 0.10):
        p.strut((tx + 0.45, y, tz + 0.255), (tx + 0.90, y, tz + 0.255), 0.026, "steel", seg=8)
    p.box(0.86, 0.94, -0.15, 0.15, 0.16, 0.30, "metal", m, top=0.015)
    return p.build()


def muzzle():
    """Inner barrel with a blocky three-port muzzle brake. Telescopes out of the sleeve, recoils with it."""
    tx, _, tz = TRUNNION
    p = Part("inner", pivot=(tx, 0, tz), kind="barrel", bevel=0.012)
    m = at(tx, 0, tz) @ Matrix.Diagonal((1, 1.17, 1.17, 1))  # a fat barrel, so it reads from far away
    p.tube([(0.34, 0.118), (1.46, 0.118), (1.50, 0.124)], "barrel", m, seg=16, axis="X")
    x = 1.47
    p.tube([(x, 0.145), (x + 0.05, 0.20), (x + 0.10, 0.20)], "metal", m, seg=8, axis="X", phase=0.5, bevel=0.5)
    # brake: top and bottom plates joined by swept baffles, open at the sides
    for s in (1, -1):
        p.box(x + 0.08, x + 0.50, -0.155, 0.155, *sorted((s * 0.14, s * 0.20)), "plate", m)
    for k in range(3):
        a = x + 0.14 + k * 0.13
        for s in (1, -1):
            p.loft([(a, s * 0.07), (a + 0.05, s * 0.07), (a - 0.01, s * 0.25), (a - 0.06, s * 0.25)],
                   [(a, s * 0.07), (a + 0.05, s * 0.07), (a - 0.01, s * 0.25), (a - 0.06, s * 0.25)], -0.145, 0.145, "metal", m, bevel=0.6)
    p.tube([(x + 0.06, 0.078), (x + 0.44, 0.078)], "dark", m, seg=12, axis="X")
    p.tube([(x + 0.42, 0.19), (x + 0.52, 0.19), (x + 0.535, 0.165), (x + 0.535, 0.098), (x + 0.40, 0.09)], ["metal", "steel", "steel", "dark"], m, seg=8, axis="X", phase=0.5, bevel=0.4)
    p.tube([(x + 0.405, 0.088), (x + 0.41, 0.088)], "dark", m, seg=8, axis="X")
    return p.build()


OPEN_A = 78.0
OPEN_B = 130.0
RAKE = 36.0  # the shield hinges lean back, so the leaves sit raked when folded and spread like a hood when open


def leaf(name, x0, x1, y, pivot, z0, z1, both=False):
    """One shield leaf, folded back along the left side of the turret. Edges follow the raked hinge."""
    p = Part(name, pivot=pivot, kind="turret", bevel=0.012)
    k = math.tan(math.radians(RAKE))
    c = 0.10

    def outline(t):
        pts = [(x0 + c + t * 0.4, z0 + t), (x1 - t, z0 + t), (x1 - t, z1 - t), (x0 + c * 1.6 + t * 0.4, z1 - t), (x0 + t, z1 - c * 1.6 - t * 0.4), (x0 + t, z0 + c + t * 0.4)]
        return [(x - (z - z0) * k, z) for x, z in pts]

    p.prism(outline(0), y, y + 0.04, "metal")
    p.prism(outline(0.04), y + 0.038, y + 0.078, "team", taper=0.93)
    # lighter band and bolts on the outer face
    zb = z1 - 0.12
    for dx in (0.20, 0.30):
        x = x1 - dx - (zb - z0) * k
        p.prism([(x - 0.03, zb - 0.10), (x + 0.02, zb - 0.10), (x - 0.022, zb), (x - 0.072, zb)], y + 0.074, y + 0.084, "mark", bevel=0)
    if both:
        # this leaf turns over when it opens, so its other face is armored too
        p.prism(outline(0.05), y - 0.014, y + 0.002, "team", bevel=0.6)
        for dx in (0.20, 0.30):
            x = x1 - dx - (zb - z0) * k
            p.prism([(x - 0.03, zb - 0.10), (x + 0.02, zb - 0.10), (x - 0.022, zb), (x - 0.072, zb)], y - 0.018, y - 0.012, "mark", bevel=0)
    else:
        for x in (x0 + 0.24, x1 - 0.14):
            p.prism([(x - 0.02, z0 + 0.04), (x + 0.02, z0 + 0.04), (x + 0.02 - 0.36 * k, z0 + 0.40), (x - 0.02 - 0.36 * k, z0 + 0.40)], y - 0.026, y + 0.002, "dark", bevel=0.4)
        p.prism([(x0 + 0.16, z0 + 0.14), (x1 - 0.1, z0 + 0.14), (x1 - 0.12, z0 + 0.18), (x0 + 0.14, z0 + 0.18)], y - 0.02, y + 0.002, "dark", bevel=0.4)
    m = at(pivot[0], pivot[1], pivot[2]) @ rot(-RAKE, "Y")
    for a, b in ((-0.02, 0.12), (0.17, 0.31), (0.36, 0.48)):
        p.tube([(a, 0.042), (b, 0.042)], "steel", m, seg=10, axis="Z")
    return p.build()


def mast():
    p = Part("mast", pivot=(TURRET_X - 0.30, -0.34, 1.30), kind="turret", bevel=0.008)
    x, y = TURRET_X - 0.30, -0.34
    p.strut((x, y, 1.10), (x, y, 1.52), 0.030, "steel", seg=10)
    p.box(x - 0.075, x + 0.075, y - 0.07, y + 0.07, 1.50, 1.60, "metal", top=0.012)
    p.box(x + 0.072, x + 0.082, y - 0.045, y + 0.045, 1.525, 1.575, "glow", bevel=0)
    p.strut((x - 0.05, y + 0.045, 1.60), (x - 0.05, y + 0.045, 1.86), 0.006, "dark", seg=5)
    return p.build()


def assemble():
    """Builds every part once, adds the shared copies, and returns {name: object}."""
    o = {}
    for ob in (chassis(), trail(), spade(), blade(), turret(), drum(), lift(), cradle(), sleeve(), muzzle(), mast()):
        o[ob.name] = ob
    o["leafA_L"] = leaf("leafA_L", TURRET_X - 0.42, TURRET_X + 0.46, 0.565, LEAF_A, 1.18, 1.68)
    o["leafB_L"] = leaf("leafB_L", TURRET_X - 0.42, TURRET_X + 0.36, 0.672, LEAF_B, 1.20, 1.66, both=True)
    w, a = wheel(), arm()
    return o, w, a


def finish_copies(o, w, a):
    """Mirrored and repeated parts share the UVs of their source, so call this after unwrapping."""
    for n in ("trail", "spade", "leafA", "leafB"):
        o[f"{n}_R"] = mirrored(o[f"{n}_L"], f"{n}_R")
    wr, ar = mirrored(w, "wheel_R"), mirrored(a, "arm_R")
    for side, wm, am in (("L", w, a), ("R", wr, ar)):
        s = 1 if side == "L" else -1
        for i, x in enumerate(WHEELS_X):
            for src, nm, loc in ((wm, f"wheel_{side}{i}", (x, s * WHEEL_Y, WHEEL_R)), (am, f"arm_{side}{i}", (x + ARM_DX, s * 0.70, ARM_Z))):
                ob = bpy.data.objects.new(nm, src.data)
                ob["kind"] = src["kind"]
                ob.location = loc
                bpy.context.collection.objects.link(ob)
                o[nm] = ob
    for ob in (w, a, wr, ar):
        bpy.data.objects.remove(ob)
    return o
