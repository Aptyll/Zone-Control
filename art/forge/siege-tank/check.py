"""Mechanical checks on the transform: ground contact of the feet and parts that cut through each other.
python check.py [bombard]"""
import importlib
import sys

import bpy
from mathutils.bvhtree import BVHTree

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import model
import pose

bpy.ops.wm.read_factory_settings(use_empty=True)
objs = model.finish_copies(*model.assemble(importlib.import_module(sys.argv[1]).PARTS if len(sys.argv) > 1 else None))
bpy.context.view_layer.update()
base = {n: o.matrix_world.copy() for n, o in objs.items()}
polys = {n: [tuple(p.vertices) for p in o.data.polygons] for n, o in objs.items()}


def trees(p):
    mats, elev, _ = pose.pose(p)
    t, low = {}, {}
    for n, o in objs.items():
        m = mats[n] @ base[n]
        v = [m @ x.co for x in o.data.vertices]
        low[n] = min(x.z for x in v)
        t[n] = BVHTree.FromPolygons(v, polys[n])
    return t, low


print("tris", sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs.values()))
names = [n for n in objs if not n.endswith(("_R", "R0", "R1", "R2"))]
seen = {}
for k in range(0, 21):
    p = k / 20
    t, low = trees(p)
    if k % 4 == 0 or min(low.values()) < -0.03:
        print(f"p={p:.2f}", {n: round(z, 3) for n, z in low.items() if n in ("spade_L", "trail_L", "blade", "wheel_L0", "chassis")})
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            c = len(t[a].overlap(t[b]))
            if c:
                seen.setdefault((a, b), {})[p] = c
for pair, d in sorted(seen.items()):
    ps = sorted(d)
    # a contact that exists the whole time is just how the parts are mounted
    if len(ps) < 21:
        print(pair, f"{ps[0]:.2f} to {ps[-1]:.2f}", "peak", max(d.values()))
