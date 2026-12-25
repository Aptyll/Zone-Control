"""Finds parts that reach into each other while a unit moves: a shoulder that comes through a shield, a scope in the face.
python overlap.py <unit> [--than <unit>]
Prints how far an edge of one part reaches into or through a part on another bone, at worst, over all movements. Neighbors
always overlap a little at the joints, so a special skin is compared with the unit it moves like, largest difference first.
Look at everything that is new and larger than about .05: python preview.py <unit> look.png --clip run --t .12"""
import argparse, importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # before mathutils
from mathutils.bvhtree import BVHTree
import kit, rig

STEPS = 12         # moments of each movement
SHORT = .04        # shorter edges are left out


def reach(name):
    """{(bone, other bone): (how far, movement, moment, the edge in the space of its bone)}"""
    U = importlib.import_module(name)
    B = kit.Builder(rig.BONES, 1)
    U.model(B)
    parts = {b: bm for b, bm in B.bm.items() if bm.verts}
    trees = {b: BVHTree.FromBMesh(bm) for b, bm in parts.items()}
    edges = {b: [tuple(v.co.copy() for v in e.verts) for e in bm.edges if e.calc_length() > SHORT] for b, bm in parts.items()}
    worst = {}
    for clip, (move, _, _) in U.CLIPS.items():
        if clip == 'death':
            continue
        for i in range(STEPS):
            M = rig.solve(U.D, move(i / STEPS))
            for a in parts:
                for b in parts:
                    if a == b:
                        continue
                    T, hit = M[b].inverted() @ M[a], trees[b].ray_cast
                    for p, q in edges[a]:
                        p1, q1 = T @ p, T @ q
                        way, length = q1 - p1, (q1 - p1).length
                        x = hit(p1, way, length)[3]
                        if x is None:
                            continue
                        far = min(x, hit(q1, -way, length)[3] or 0)  # the shorter end that is past the surface
                        if far > worst.get((a, b), (0,))[0]:
                            worst[a, b] = (far, clip, i / STEPS, p, q)
    return worst


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('unit')
    ap.add_argument('--than')
    a = ap.parse_args()
    new = reach(a.unit)
    than = a.than or getattr(importlib.import_module(a.unit), 'MOVES_LIKE', None)
    old = reach(than) if than else {}
    more = lambda k: new[k][0] - old.get(k, (0,))[0]
    dots = lambda v: '(' + ', '.join(f'{c:.2f}' for c in v) + ')'
    for k in sorted(new, key=more, reverse=True)[:12]:
        far, clip, t, p, q = new[k]
        print(f'{k[0]:7s} into {k[1]:7s} {far:.3f}' + (f'  {than} {old.get(k, (0,))[0]:.3f}' if than else '') + f'  {clip} at {t:.2f}, edge {dots(p)} to {dots(q)}')
