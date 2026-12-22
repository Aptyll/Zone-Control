"""Hard-surface modelling helpers on top of Blender's bmesh. Parts carry a surface layer, tint, team mask and glow,
then get packed (with baked ambient occlusion) into one compact binary the game reads."""
import json
import math

import bpy  # noqa: F401  (must load before bmesh)
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

from lib import OUT, srgb

ROCK, SCREE, SOIL, GRASS, PAINT, IRON, CONCRETE, TIMBER = range(8)


class Mat:
    """layer: index into kit_color.webp. team: 0..1 how much of the owner's color replaces the tint. glow: emission."""

    def __init__(self, layer, tint, team=0.0, glow=0.0, metal=0.0):
        self.layer, self.tint, self.team, self.glow, self.metal = layer, srgb(tint)[:3], team, glow, metal


class Kit:
    def __init__(self, seed=1):
        self.rng = np.random.default_rng(seed)
        self.v, self.f, self.fm, self.fp = [], [], [], []
        self.stack = [Matrix.Identity(4)]
        self.parts = 0

    # -------------------------------------------------------------- placement
    def at(self, x=0, y=0, z=0, yaw=0, rx=0, ry=0, scale=1.0):
        kit = self

        class Ctx:
            def __enter__(self):
                m = Matrix.Translation((x, y, z)) @ Euler((rx, ry, yaw)).to_matrix().to_4x4() @ Matrix.Scale(scale, 4)
                kit.stack.append(kit.stack[-1] @ m)

            def __exit__(self, *a):
                kit.stack.pop()
        return Ctx()

    def _add(self, bm, mat, m=None, bevel=0.0, seg=1, shade=None):
        """Bevels hard edges, applies transforms and stores the faces."""
        if m is not None:
            bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        if bevel > 0:
            bm.normal_update()
            edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(28)]
            r = bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=seg, profile=0.6, affect='EDGES', clamp_overlap=True)
            worn = {f.index for f in r['faces'] if f.is_valid}
            bm.faces.index_update()
            wornf = {f for f in r['faces'] if f.is_valid}
        else:
            wornf = set()
        t = self.stack[-1]
        bm.verts.index_update()
        o = len(self.v)
        self.v.extend([(t @ v.co)[:] for v in bm.verts])
        flip = t.determinant() < 0
        tint = np.array(mat.tint) * (shade if shade else self.rng.uniform(0.93, 1.07))
        for f in bm.faces:
            idx = [v.index + o for v in f.verts]
            self.f.append(idx[::-1] if flip else idx)
            # bevels catch light and lose paint first
            k = tint * 1.28 + 0.012 if f in wornf else tint
            self.fm.append((mat.layer, mat.team, mat.glow, mat.metal, *k, 1.0 if f in wornf else 0.0))
            self.fp.append(self.parts)
        self.parts += 1
        bm.free()

    # -------------------------------------------------------------- parts
    def box(self, x, y, z, sx, sy, sz, mat, bevel=0.05, rot=(0, 0, 0), taper=(1, 1), shift=(0, 0), seg=1, cuts=0):
        """Centered on x, y; sits on z. taper scales the top, shift slides it. cuts adds vertices so wide faces can hold soft shading."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        if cuts:
            flat = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.subdivide_edges(bm, edges=flat, cuts=cuts, use_grid_fill=True)
        for v in bm.verts:
            top = v.co.z > 0
            v.co.x = v.co.x * sx * (taper[0] if top else 1) + (shift[0] if top else 0)
            v.co.y = v.co.y * sy * (taper[1] if top else 1) + (shift[1] if top else 0)
            v.co.z = (v.co.z + 0.5) * sz
        m = Matrix.Translation((x, y, z)) @ Euler(rot).to_matrix().to_4x4()
        self._add(bm, mat, m, min(bevel, 0.45 * min(sx, sy, sz)), seg)

    def prism(self, poly, z0, z1, mat, bevel=0.05, scale=1.0, center=(0, 0), seg=1):
        """Polygon footprint pulled up; scale shrinks the top toward center."""
        bm = bmesh.new()
        lo = [bm.verts.new((p[0], p[1], z0)) for p in poly]
        hi = [bm.verts.new((center[0] + (p[0] - center[0]) * scale, center[1] + (p[1] - center[1]) * scale, z1)) for p in poly]
        n = len(poly)
        bm.faces.new(hi)
        bm.faces.new(lo[::-1])
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat, None, bevel, seg)

    def cyl(self, x, y, z, r, h, mat, n=16, r2=None, bevel=0.03, rot=(0, 0, 0), spin=0.0, seg=1):
        bm = bmesh.new()
        r2 = r if r2 is None else r2
        lo = [bm.verts.new((r * math.cos(spin + i / n * math.tau), r * math.sin(spin + i / n * math.tau), 0)) for i in range(n)]
        hi = [bm.verts.new((r2 * math.cos(spin + i / n * math.tau), r2 * math.sin(spin + i / n * math.tau), h)) for i in range(n)]
        bm.faces.new(hi)
        bm.faces.new(lo[::-1])
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        # only the rims get a bevel: the sides are meant to look round
        m = Matrix.Translation((x, y, z)) @ Euler(rot).to_matrix().to_4x4()
        self._add(bm, mat, m, bevel if n < 9 else min(bevel, 0.3 * h), seg)

    def ring(self, x, y, z, r0, r1, h, mat, n=32, a0=0.0, a1=math.tau, bevel=0.03):
        """Flat ring or arc of rectangular section."""
        bm = bmesh.new()
        full = abs(a1 - a0 - math.tau) < 1e-6
        k = n if full else n + 1
        cols = []
        for i in range(k):
            a = a0 + (a1 - a0) * i / n
            c, s = math.cos(a), math.sin(a)
            cols.append([bm.verts.new((x + r * c, y + r * s, zz)) for r, zz in ((r0, z), (r1, z), (r1, z + h), (r0, z + h))])
        for i in range(n):
            a, b = cols[i], cols[(i + 1) % k]
            for q in range(4):
                bm.faces.new((a[q], b[q], b[(q + 1) % 4], a[(q + 1) % 4]))
        if not full:
            bm.faces.new(cols[0])
            bm.faces.new(cols[-1][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat, None, bevel)

    def beam(self, p, q, w, h, mat, bevel=0.03):
        p, q = Vector(p), Vector(q)
        d = q - p
        L = d.length
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co = Vector((v.co.x * w, v.co.y * h, (v.co.z + 0.5) * L))
        rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        self._add(bm, mat, Matrix.Translation(p) @ rot, bevel)

    def tube(self, pts, r, mat, n=8, cap=True):
        pts = [Vector(p) for p in pts]
        bm = bmesh.new()
        rings = []
        up = Vector((0, 0, 1))
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            a = d.cross(up)
            if a.length < 1e-3:
                a = d.cross(Vector((1, 0, 0)))
            a.normalize()
            b = d.cross(a)
            rings.append([bm.verts.new(p + (a * math.cos(k / n * math.tau) + b * math.sin(k / n * math.tau)) * r) for k in range(n)])
        for u, v in zip(rings, rings[1:]):
            for k in range(n):
                j = (k + 1) % n
                bm.faces.new((u[k], v[k], v[j], u[j]))
        if cap:
            bm.faces.new(rings[0])
            bm.faces.new(rings[-1][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat)

    def truss(self, p, q, w, mat, bays=6, r=0.09, w2=None):
        """Square lattice mast between two points, tapering from w to w2."""
        p, q = Vector(p), Vector(q)
        w2 = w if w2 is None else w2
        d = (q - p).normalized()
        a = d.cross(Vector((0, 1, 0)))
        if a.length < 0.1:
            a = d.cross(Vector((1, 0, 0)))
        a.normalize()
        b = d.cross(a)
        cs = [(1, 1), (-1, 1), (-1, -1), (1, -1)]

        def P(t, c):
            ww = (w + (w2 - w) * t) / 2
            return p + (q - p) * t + a * c[0] * ww + b * c[1] * ww
        for c in cs:
            self.beam(P(0, c), P(1, c), r * 2, r * 2, mat, 0.02)
        for i in range(bays):
            t0, t1 = i / bays, (i + 1) / bays
            for k in range(4):
                c0, c1 = cs[k], cs[(k + 1) % 4]
                self.beam(P(t1, c0), P(t1, c1), r * 1.2, r * 1.2, mat, 0)
                s, e = (c0, c1) if (i + k) % 2 else (c1, c0)
                self.beam(P(t0, s), P(t1, e), r * 1.1, r * 1.1, mat, 0)

    def bolts(self, pts, r, h, mat):
        for x, y, z in pts:
            self.cyl(x, y, z, r, h, mat, n=6, bevel=0.0, spin=self.rng.random())

    def hull(self, pts, mat, bevel=0.0, m=None, shade=None):
        bm = bmesh.new()
        for p in pts:
            bm.verts.new(p)
        r = bmesh.ops.convex_hull(bm, input=bm.verts)
        bmesh.ops.delete(bm, geom=[g for g in set(r['geom_interior'] + r['geom_unused']) if isinstance(g, bmesh.types.BMVert)], context='VERTS')
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(9), verts=bm.verts, edges=bm.edges)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat, m, bevel, shade=shade)

    # -------------------------------------------------------------- output
    def pack(self, ao_dist=2.5, ground=None, rays=40, smooth=48.0, solid=True):
        """Triangulates, computes soft normals inside each part and ray-traced occlusion. Returns arrays.
        solid=False ignores hits from inside another part, so big faces whose corners are buried do not go black."""
        v = np.array(self.v, np.float64)
        fn, area = [], []
        for f in self.f:
            n = np.zeros(3)
            p = v[f]
            for i in range(len(f)):
                a, b = p[i], p[(i + 1) % len(f)]
                n += np.cross(a, b)
            l = np.linalg.norm(n)
            fn.append(n / max(l, 1e-12))
            area.append(l / 2)
        fn = np.array(fn)
        by_vert = {}
        for i, f in enumerate(self.f):
            for k in f:
                by_vert.setdefault(k, []).append(i)
        cosl = math.cos(math.radians(smooth))
        key, P, N, M, tris = {}, [], [], [], []
        for i, f in enumerate(self.f):
            ids = []
            for k in f:
                n = np.zeros(3)
                for j in by_vert[k]:
                    if fn[j] @ fn[i] > cosl:
                        n += fn[j] * area[j]
                l = np.linalg.norm(n)
                n = n / l if l > 1e-12 else fn[i]
                m = self.fm[i]
                kk = (k, tuple(np.round(n, 2)), m)
                if kk not in key:
                    key[kk] = len(P)
                    P.append(v[k])
                    N.append(n)
                    M.append(m)
                ids.append(key[kk])
            for a in range(1, len(ids) - 1):
                if len({ids[0], ids[a], ids[a + 1]}) == 3:
                    tris.append((ids[0], ids[a], ids[a + 1]))
        P, N, M, tris = np.array(P), np.array(N), np.array(M, np.float64), np.array(tris)
        # hemisphere rays per vertex against the model, plus an optional ground plane
        polys = [tuple(f) for f in self.f]
        verts = [Vector(p) for p in v]
        if ground is not None:
            o = len(verts)
            R = float(np.abs(v[:, :2]).max()) + 30
            verts += [Vector((-R, -R, ground)), Vector((R, -R, ground)), Vector((R, R, ground)), Vector((-R, R, ground))]
            polys.append((o, o + 1, o + 2, o + 3))
        tree = BVHTree.FromPolygons(verts, polys)
        g = (1 + 5 ** 0.5) / 2
        k = np.arange(rays) + 0.5
        phi = 2 * np.pi * k / g
        r = np.sqrt(k / rays)
        local = np.stack([r * np.cos(phi), r * np.sin(phi), np.sqrt(1 - r * r)], 1)
        ao = np.empty(len(P))
        for i in range(len(P)):
            n = N[i]
            t = np.cross(n, (0, 0, 1) if abs(n[2]) < 0.9 else (1, 0, 0))
            t /= max(np.linalg.norm(t), 1e-9)
            b = np.cross(n, t)
            dirs = local[:, :1] * t + local[:, 1:2] * b + local[:, 2:] * n
            o = Vector(P[i] + n * 0.02)
            s = 0.0
            for d in dirs:
                h = tree.ray_cast(o, Vector(d), ao_dist)
                if h[0] is not None and (solid or h[1].dot(Vector(d)) < 0):
                    s += 1 - (h[3] / ao_dist) ** 0.7
            ao[i] = 1 - s / rays
        return {'P': P, 'N': N, 'M': M, 'ao': np.clip(ao, 0, 1), 'tri': tris}


class Pack:
    """Writes named meshes into kit.bin / kit.json. 20 bytes per vertex: int16 position, int8 normal, two uint8 x 4."""

    def __init__(self):
        self.blob, self.meta = bytearray(), {}

    def _put(self, a):
        while len(self.blob) % 4:
            self.blob.append(0)
        o = len(self.blob)
        self.blob += a.tobytes()
        return o

    def add(self, name, d):
        """d from Kit.pack(), Blender axes; converted here to game axes (x east, y up, z south)."""
        P = np.stack([d['P'][:, 0], d['P'][:, 2], -d['P'][:, 1]], 1)
        N = np.stack([d['N'][:, 0], d['N'][:, 2], -d['N'][:, 1]], 1)
        s = float(np.abs(P).max()) or 1.0
        n = len(P)
        pos = np.zeros((n, 4), '<i2')
        pos[:, :3] = np.round(P / s * 32767)
        nor = np.zeros((n, 4), 'i1')
        nor[:, :3] = np.round(N * 127)
        M = d['M']
        # tint is stored as its square root to keep precision in the darks
        c = np.concatenate([np.sqrt(np.clip(M[:, 4:7], 0, 1)), d['ao'][:, None]], 1)
        m = np.stack([M[:, 0] / 255, M[:, 1], M[:, 2], M[:, 3]], 1)
        u8 = lambda a: np.round(np.clip(a, 0, 1) * 255).astype('u1')
        t = d['tri'].astype('<u4' if n > 65535 else '<u2')
        self.meta[name] = {'n': n, 't': int(t.size), 's': round(s, 6), 'i32': n > 65535,
                           'p': self._put(pos), 'nn': self._put(nor), 'c': self._put(u8(c)), 'm': self._put(u8(m)), 'i': self._put(t),
                           'top': round(float(P[:, 1].max()), 3)}
        print(f'{name:12s} verts {n:6d} tris {t.size // 3:6d}')

    def save(self, name='kit'):
        open(f'{OUT}/{name}.bin', 'wb').write(self.blob)
        json.dump(self.meta, open(f'{OUT}/{name}.json', 'w'), separators=(',', ':'))
        print('bytes', len(self.blob))
