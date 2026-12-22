"""The transformation as a function of one number: p = 0 packed, p = 1 dug in.

Every part moves on its own window of p with eased, overlapping actions, so the machine unfolds in a
readable order: kneel, swing the trails, bite in, raise the gun, open the shield, run the barrel out, lock.
Because the pose depends on nothing but p, playing it backward or stopping halfway can never pop.
"""
import math

from mathutils import Matrix, Vector

import model as M
from kit import rot


def smooth(p, a, b):
    t = min(1.0, max(0.0, (p - a) / (b - a)))
    return t * t * t * (t * (6 * t - 15) + 10)


def settle(p, a, b, over=0.05):
    """Eases in, runs slightly past the end and comes back: heavy machinery hitting its stop."""
    t = min(1.0, max(0.0, (p - a) / (b - a)))
    k = 0.80
    if t < k:
        u = t / k
        return (1 + over) * u * u * u * (u * (6 * u - 15) + 10)
    u = (t - k) / (1 - k)
    return 1 + over * (1 - u * u * (3 - 2 * u))


def about(pivot, r):
    return Matrix.Translation(pivot) @ r @ Matrix.Translation(-Vector(pivot))


def pose(p):
    """Returns ({part name: 4x4 model-space matrix applied on top of the packed pose}, elevation, trunnion)."""
    drop = M.HULL_DROP * settle(p, 0.0, 0.24, 0.10)
    hull = Matrix.Translation((0, 0, -drop))
    out = {"chassis": hull, "turret": hull, "drum": hull}

    # wheels stay on the ground while the arms fold up around them
    dz = M.ARM_Z - M.WHEEL_R
    length = math.hypot(M.ARM_DX, dz)
    rest = math.asin(dz / length)
    ang = rest - math.asin((dz - drop) / length)
    shift = length * math.cos(rest - ang) - M.ARM_DX
    for s in "LR":
        for i in range(3):
            ob_pivot = (M.WHEELS_X[i] + M.ARM_DX, 0, M.ARM_Z)
            out[f"arm_{s}{i}"] = hull @ about(ob_pivot, Matrix.Rotation(ang, 4, "Y"))
            out[f"wheel_{s}{i}"] = Matrix.Translation((-shift, 0, 0))

    # trail beams: lift off the saddles, sweep around, drop, bite
    for side, s in (("L", 1), ("R", -1)):
        piv = (M.TRAIL_PIVOT[0], s * M.TRAIL_PIVOT[1], M.TRAIL_PIVOT[2])
        lift = 5.0 * smooth(p, 0.05, 0.14)
        swing = 149.0 * settle(p, 0.10, 0.46, 0.025)
        down = 21.0 * settle(p, 0.40, 0.56, 0.06)
        t = hull @ about(piv, rot(s * swing, "Z") @ rot(-lift + down + lift * smooth(p, 0.40, 0.56), "Y"))
        out[f"trail_{side}"] = t
        foot = (piv[0] + 1.72, s * (M.TRAIL_PIVOT[1] + 0.005), piv[2] - 0.01)
        out[f"spade_{side}"] = t @ about(foot, rot(62.0 * settle(p, 0.34, 0.58, 0.05), "Y"))

    out["blade"] = hull @ about(M.BLADE_PIVOT, rot(150.0 * settle(p, 0.08, 0.36, 0.03), "Y"))

    # gun
    up = M.LIFT * settle(p, 0.32, 0.58, 0.04)
    raise_ = hull @ Matrix.Translation((0, 0, up))
    out["lift"] = raise_
    elev = M.ELEV0 + (M.ELEV1 - M.ELEV0) * settle(p, 0.42, 0.82, 0.025)
    gun = raise_ @ about(M.TRUNNION, rot(-elev, "Y"))
    out["cradle"] = gun
    out["sleeve"] = gun
    out["inner"] = gun @ Matrix.Translation((M.EXTEND * settle(p, 0.60, 0.94, 0.03), 0, 0))
    trunnion = raise_ @ Vector(M.TRUNNION)

    # shield leaves: the pair swings out together, then the outer leaf opens
    for side, s in (("L", 1), ("R", -1)):
        a = Vector((M.LEAF_A[0], s * M.LEAF_A[1], M.LEAF_A[2]))
        b = Vector((M.LEAF_B[0], s * M.LEAF_B[1], M.LEAF_B[2]))
        axis = Vector((-math.sin(math.radians(M.RAKE)), 0, math.cos(math.radians(M.RAKE))))
        open_a = Matrix.Rotation(math.radians(-s * 112.0 * settle(p, 0.46, 0.78, 0.03)), 4, axis)
        open_b = Matrix.Rotation(math.radians(s * 158.0 * settle(p, 0.60, 0.92, 0.03)), 4, axis)
        out[f"leafA_{side}"] = hull @ about(a, open_a)
        out[f"leafB_{side}"] = out[f"leafA_{side}"] @ about(b, open_b)

    out["mast"] = hull @ Matrix.Translation((0, 0, 0.38 * settle(p, 0.55, 0.88, 0.05)))
    return out, elev, trunnion
