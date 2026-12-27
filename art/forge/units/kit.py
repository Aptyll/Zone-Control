"""
Hard-surface modeling kit for the forge units. Runs inside Blender (bpy).

Everything is built from a few beveled primitives that are rigidly bound to bones.
Space: +X forward, +Y left, +Z up, 1 unit = 1 world unit in the game.
Parts are modeled in the local space of their bone (pivot at the origin).
"""
import math
import bpy
import bmesh
from mathutils import Matrix, Vector, Euler
from mathutils.bvhtree import BVHTree

MATS = ['paint', 'metal', 'dark', 'steel', 'white', 'glow', 'rubber', 'heat', 'paint2', 'brass']
MI = {n: i for i, n in enumerate(MATS)}
SHARP = .42  # from close up, edges are this much tighter than in the game: wide round ones look like a toy's


def rot(rx=0, ry=0, rz=0):
    return Euler((math.radians(rx), math.radians(ry), math.radians(rz)), 'XYZ').to_matrix().to_4x4()


def trs(p=(0, 0, 0), r=(0, 0, 0)):
    return Matrix.Translation(Vector(p)) @ rot(*r)


def crect(w, h, c):
    """Chamfered rectangle outline, 8 points, counter-clockwise."""
    a, b = w / 2, h / 2
    c = min(c, a * 0.98, b * 0.98)
    return [(a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b), (a - c, -b)]


def smooth(pts, k, closed):
    """Puts k - 1 points between every two, on a curve through all of them. Where the line turns by more than 40 degrees it keeps its corner."""
    P = [Vector(p) for p in pts]
    n = len(P)
    if n < 3 or k < 2:
        return P

    def tangent(i, seg):
        if not closed and i in (0, n - 1):
            return seg
        a, b = P[i] - P[(i - 1) % n], P[(i + 1) % n] - P[i]
        if a.length < 1e-6 or b.length < 1e-6 or a.angle(b, 0) > math.radians(40):
            return seg
        d = (a.normalized() + b.normalized()).normalized()
        return d * seg.length
    out = []
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        seg = P[j] - P[i]
        m0, m1 = tangent(i, seg), tangent(j, seg)
        for s in range(k):
            t = s / k
            out.append((2 * t ** 3 - 3 * t ** 2 + 1) * P[i] + (t ** 3 - 2 * t ** 2 + t) * m0 + (3 * t ** 2 - 2 * t ** 3) * P[j] + (t ** 3 - t ** 2) * m1)
    return out if closed else out + [P[-1]]


class Builder:
    """Collects parts per bone. lod 0 has bevels and small detail, lod 1 drops both. `fine` is for pictures from close up:
    that many times the segments on everything round, and rounded bevels. `shell` is what the body under the painted plates
    is made of there."""

    def __init__(self, bones, lod=0, fine=1, shell='paint'):
        self.bones = bones
        self.lod = lod
        self.fine = fine
        self.bm = {b: bmesh.new() for b in bones}
        self.girth = {}  # bone prefix -> sideways thickness factor
        self.shell = shell

    # -- core -----------------------------------------------------------------
    def _commit(self, bone, tmp, mat, m, bevel, seg=2, side=1):
        if self.fine > 1:
            bevel *= SHARP
        seg = 1 if self.fine == 1 else 3  # in the game the baked normal map rounds the bevels, so one segment is enough
        if self.lod == 0 and bevel > 0:
            bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
            edges = [e for e in tmp.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(28)]
            if edges:
                bmesh.ops.bevel(tmp, geom=edges, offset=bevel, offset_type='OFFSET', segments=seg, profile=0.6,
                                affect='EDGES', clamp_overlap=True)
            if mat in ('paint', 'paint2', 'metal'):
                self._panels(tmp)
        bmesh.ops.remove_doubles(tmp, verts=tmp.verts, dist=1e-5)
        full = Matrix.Scale(-1, 4, (0, 1, 0)) @ m if side < 0 else m
        g = next((v for k, v in self.girth.items() if bone.startswith(k)), 1.0)
        if g != 1.0:  # thickens a limb around its axis without changing its length
            full = Matrix.Diagonal((g, g, 1, 1)) @ full
        tmp.transform(full)
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        # Blender guesses "outside" from one face and gets curved shells and swept outlines wrong
        if tmp.calc_volume(signed=True) < 0:
            bmesh.ops.reverse_faces(tmp, faces=tmp.faces)
        for f in tmp.faces:
            f.material_index = MI[mat]
            f.smooth = True
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        tmp.free()
        self.bm[bone].from_mesh(me)
        bpy.data.meshes.remove(me)

    def _panels(self, tmp):
        """Presses a shallow recessed panel into every large plate, following its outline."""
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        seen, regions = set(), []
        flat = math.radians(24 if self.fine == 1 else 2)  # finely divided round plates stay whole, their small faces would fold over
        for f in sorted(tmp.faces, key=lambda f: -f.calc_area()):
            if f in seen or f.calc_area() < 0.0012:
                continue
            seen.add(f)
            region, stack = [f], [f]
            while stack:
                c = stack.pop()
                for e in c.edges:
                    for g in e.link_faces:
                        if g not in seen and g.normal.angle(c.normal, 0) < flat and g.calc_area() > 0.0012:
                            seen.add(g)
                            region.append(g)
                            stack.append(g)
            regions.append(region)
        for region in regions:
            area = sum(f.calc_area() for f in region)
            rim = [e.calc_length() for f in region for e in f.edges if sum(g in region for g in e.link_faces) == 1] or [0]
            short = min(rim) if self.fine == 1 else 2 * area / max(sum(rim), 1e-6)
            if area < 0.014 or short < 0.03:
                continue
            t = min(0.020, math.sqrt(area) * 0.13)
            if self.fine > 1 and not self._fits(region, t + 0.006):
                continue
            bmesh.ops.inset_region(tmp, faces=region, thickness=t, depth=0, use_even_offset=True, use_boundary=True)
            bmesh.ops.inset_region(tmp, faces=region, thickness=0.006, depth=-0.006, use_even_offset=True, use_boundary=True)

    @staticmethod
    def _fits(region, t):
        """Whether the outline of a single flat face can move inward by t without folding over."""
        if len(region) > 1:
            return False
        f = region[0]
        p = [v.co for v in f.verts]
        n = len(p)
        q = []
        for i in range(n):
            a, b = (p[i] - p[i - 1]).normalized(), (p[(i + 1) % n] - p[i]).normalized()
            m = f.normal.cross(a) + f.normal.cross(b)
            if m.length < 0.5:
                return False
            q.append(p[i] + m * (2 * t / m.length_squared))
        return all((q[(i + 1) % n] - q[i]).dot(p[(i + 1) % n] - p[i]) > 0 for i in range(n))

    def fit(self, bone, up=0.0, grow=1.0):
        """Lifts and enlarges everything that a bone has so far, without touching the bone."""
        self.bm[bone].transform(Matrix.Translation((0, 0, up)) @ Matrix.Scale(grow, 4))

    def parts(self, close, near, far=0):
        """Into how many parts something curved is divided: in a picture from close up, in the game, and in the game from afar."""
        return close if self.fine > 1 else far if self.lod else near

    # -- shapes ---------------------------------------------------------------
    def loft(self, bone, rings, mat, at=(0, 0, 0), r=(0, 0, 0), bevel=0.012, side=1, seg=2, detail=0, around=True, along=True):
        """Skins a list of equal-length point rings and caps both ends. A fine model gets rounder around the rings and along them."""
        if detail and self.lod:
            return
        if self.fine > 1 and around:
            rings = [smooth(ring, self.fine, True) for ring in rings]
        if self.fine > 1 and along:
            rings = list(zip(*(smooth(column, self.fine, False) for column in zip(*rings))))
        tmp = bmesh.new()
        vr = [[tmp.verts.new(p) for p in ring] for ring in rings]
        n = len(vr[0])
        for a, b in zip(vr, vr[1:]):
            for i in range(n):
                j = (i + 1) % n
                tmp.faces.new((a[i], a[j], b[j], b[i]))
        tmp.faces.new(vr[0][::-1])
        tmp.faces.new(vr[-1])
        if self.fine > 1:  # what is flat becomes one face again
            bmesh.ops.dissolve_limit(tmp, angle_limit=math.radians(0.4), use_dissolve_boundaries=False, verts=tmp.verts, edges=tmp.edges)
        self._commit(bone, tmp, mat, trs(at, r), bevel, seg, side)

    # -- primitives -----------------------------------------------------------
    def chunk(self, bone, secs, mat, axis='z', **kw):
        """Armor chunk: chamfered-rectangle sections (t, u, v, chamfer, u_off, v_off) along an axis.
        z: u = x depth, v = y width. x: u = y width, v = z height. y: u = x depth, v = z height."""
        rings = []
        for s in secs:
            t, u, v, c, uo, vo = (list(s) + [0, 0, 0])[:6]
            pts = [(p[0] + uo, p[1] + vo) for p in crect(u, v, c or 0.001)]
            if axis == 'z':
                rings.append([(p[0], p[1], t) for p in pts])
            elif axis == 'x':
                rings.append([(t, p[0], p[1]) for p in pts])
            else:
                rings.append([(p[0], t, p[1]) for p in pts])
        self.loft(bone, rings, mat, around=False, along=False, **kw)

    def box(self, bone, size, mat, at=(0, 0, 0), r=(0, 0, 0), bevel=0.01, side=1, detail=0, taper=1.0):
        if detail and self.lod:
            return
        x, y, z = (s / 2 for s in size)
        lo = [(x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, -z)]
        hi = [(p[0] * taper, p[1] * taper, z) for p in lo]
        self.loft(bone, [lo, hi], mat, at=at, r=r, bevel=bevel, side=side)

    def lathe(self, bone, prof, mat, axis='z', n=16, at=(0, 0, 0), r=(0, 0, 0), bevel=0.0, side=1, detail=0, sy=1.0):
        """Surface of revolution. prof = [(t, radius), ...]."""
        n = max(5, n // 2) if self.lod else n * self.fine if n > 6 else n
        rings = []
        for t, rad in prof:
            ring = []
            for i in range(n):
                a = 2 * math.pi * (i + 0.5) / n
                u, v = rad * math.cos(a), rad * math.sin(a) * sy
                ring.append({'z': (u, v, t), 'x': (t, u, v), 'y': (u, t, v)}[axis])
            rings.append(ring)
        self.loft(bone, rings, mat, at=at, r=r, bevel=bevel, side=side, detail=detail, around=False)

    def prism(self, bone, pts, thick, mat, plane='xy', at=(0, 0, 0), r=(0, 0, 0), bevel=0.008, side=1, detail=0, taper=1.0):
        """Extrudes a 2D outline by thick, centered on the plane. taper scales the far side about its centroid."""
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        rings = []
        for t, k in ((-thick / 2, 1.0), (thick / 2, taper)):
            ring = []
            for x, y in pts:
                u, v = cx + (x - cx) * k, cy + (y - cy) * k
                ring.append({'xy': (u, v, t), 'xz': (u, t, v), 'yz': (t, u, v)}[plane])
            rings.append(ring)
        self.loft(bone, rings, mat, at=at, r=r, bevel=bevel, side=side, detail=detail)

    def arc(self, bone, rad, a0, a1, length, thick, mat, seg=6, flare=1.0, at=(0, 0, 0), r=(0, 0, 0), bevel=0.01, side=1, cham=0.0, detail=0):
        """Curved armor plate: an arc in the YZ plane (0 deg = +Y, 90 = +Z) extruded along X.
        flare scales the length at the a0 end, cham cuts the corners there."""
        if detail and self.lod:
            return
        seg = seg * self.fine if self.lod == 0 else max(2, seg // 2)
        tmp = bmesh.new()
        rows = []
        for i in range(seg + 1):
            k = i / seg
            a = math.radians(a0 + (a1 - a0) * k)
            L = length * (flare + (1 - flare) * k) / 2
            if cham and i == 0:
                L -= cham
            row = []
            for rr in (rad, rad - thick):
                for sx in (1, -1):
                    row.append(tmp.verts.new((sx * L, rr * math.cos(a), rr * math.sin(a))))
            rows.append(row)  # outer+, outer-, inner+, inner-
        for a, b in zip(rows, rows[1:]):
            tmp.faces.new((a[0], a[1], b[1], b[0]))
            tmp.faces.new((a[3], a[2], b[2], b[3]))
            tmp.faces.new((a[2], a[0], b[0], b[2]))
            tmp.faces.new((a[1], a[3], b[3], b[1]))
        for q in (rows[0], rows[-1]):
            tmp.faces.new((q[0], q[1], q[3], q[2]))
        self._commit(bone, tmp, mat, trs(at, r), bevel, 2, side)

    def visor(self, bone, rad, half, top, low, at=(0, 0, 0), sy=1.0, bulge=.012, lean=0.0, nose=0.0, ends=0.3, rim=.012, beak=0.0, frame='metal'):
        """The face of a soldier: a pane of mirror glass in a frame, curved around the face and,
        by `bulge`, from top to bottom, so that it shows the hall upside and down. It reaches `half` degrees to both sides at
        the radius `rad`, from `low` to `top`. Its lower edge is set back by `lean` and lifted by `nose` in the middle, and
        toward the sides it gets lower by the share `ends`. `beak` draws it out to a point in front."""
        rows, n = self.parts(4 * self.fine, 2, 1), self.parts(14 * self.fine, 10, 4)
        for mat, more, out in ((frame, rim, -.004), ('glow', 0, 0))[self.lod:]:  # from afar without the frame
            rings = []
            wide = half + math.degrees(more / rad)
            for i in range(n + 1):
                a = -wide + 2 * wide * i / n
                k = abs(a) / wide
                shut = ends * (top - low) / 2 * max(0, (k - .55) / .45) ** 1.6
                hi, lo = top + more - shut, low - more + shut + nose * max(0, 1 - k / .30) ** 1.2
                c, s = math.cos(math.radians(a)), math.sin(math.radians(a)) * sy
                point = 1 + beak * max(0, c) ** 6
                front = []
                for j in range(rows + 1):
                    t = j / rows
                    r = rad + out - lean * t + bulge * (1 - (2 * t - 1) ** 2)
                    front.append((r * c * point, r * s, hi + (lo - hi) * t))
                deep = rad - lean - .05
                rings.append(front + [(deep * c * point, deep * s, lo), (deep * c * point, deep * s, hi)])
            self.loft(bone, rings, mat, at=at, bevel=0 if mat == 'glow' else self.parts(.003, 0), around=False, along=False)

    def facets(self, bone, rad, cuts, top, low, at=(0, 0, 0), sy=1.0, bulge=.016, lean=.04, rise=0.0, rim=.010, frame='dark'):
        """A visor like `visor`, but cut out of flat panes that meet at the angles `cuts`. The horizon in it is a straight line that
        breaks where they meet, so from far away it is still a visor and not a mouth or a brow. Its lower edge comes up by `rise`
        toward the ends. It leans in by `lean`, or the horizon would lie in the middle of it and most of it would be bright."""
        rows, wide, flat = self.parts(4 * self.fine, 2, 1), max(cuts), min(abs(a) for a in cuts)

        def ring(a, more, out):
            hi, lo = top + more, low - more + rise * max(0, (abs(a) - flat) / (wide - flat))
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a)) * sy
            front = []
            for j in range(rows + 1):
                t = j / rows
                r = rad + out - lean * t + bulge * (1 - (2 * t - 1) ** 2)
                front.append((r * c, r * s, hi + (lo - hi) * t))
            deep = rad - lean - .05
            return front + [(deep * c, deep * s, lo), (deep * c, deep * s, hi)]
        more = math.degrees(rim / rad)
        if self.lod:  # from afar: fewer panes, and no frame
            cuts = [*cuts[:2], *cuts[-2:]]
        else:
            self.loft(bone, [ring(a + (more if a == wide else -more if a == -wide else 0), rim, -.005) for a in cuts], frame, at=at, bevel=self.parts(.003, 0), around=False, along=False)
        for a, b in zip(cuts, cuts[1:]):  # each pane for itself, so that none of them is rounded into the next
            self.loft(bone, [ring(a, 0, 0), ring(b, 0, 0)], 'glow', at=at, bevel=0, around=False, along=False)

    def lens(self, bone, rad, at, axis='x', side=1, frame='metal'):
        """A round lens: domed mirror glass in a ring."""
        steps, n = self.parts(9, 4, 2), self.parts(20, 14, 12)
        dome = [(rad * .5 * math.sin(a), rad * math.cos(a)) for a in (math.pi / 2 * k / steps for k in range(steps))]
        self.lathe(bone, dome, 'glow', axis=axis, n=n, at=at, side=side)
        self.lathe(bone, [(-.02, rad * 1.24), (.006, rad * 1.24), (.010, rad * 1.16), (.010, rad * 1.02), (-.02, rad * 1.02)], frame, axis=axis, n=n, at=at, side=side, detail=1)

    def _on(self, bone, az, z, far=.8):
        """The outermost point of a bone at an angle around it and a height, and which way the surface looks there."""
        a = math.radians(az)
        d = Vector((math.cos(a), math.sin(a), 0))
        hit, normal = BVHTree.FromBMesh(self.bm[bone]).ray_cast(d * far + Vector((0, 0, z)), -d, far)[:2]
        return hit, normal

    def studs(self, bone, spots, rad=.008, mat='steel'):
        """Small round bolts at (angle around the bone, height), standing on the surface. Not seen from afar."""
        for az, z in [] if self.lod else spots:
            hit, normal = self._on(bone, az, z)
            if hit is None:
                continue
            q = normal.to_track_quat('Z', 'Y').to_matrix().to_4x4()
            tmp = bmesh.new()
            bmesh.ops.create_uvsphere(tmp, u_segments=self.parts(14, 5), v_segments=self.parts(8, 3), radius=rad)
            tmp.transform(Matrix.Translation(hit) @ q @ Matrix.Diagonal((1, 1, .55, 1)))
            self._commit(bone, tmp, mat, Matrix.Identity(4), 0)

    def plate(self, bone, az, z, mat, lift=.007, cut=.3, side=1, bevel=.003):
        """An extra plate, bent to the surface under it: from one angle around the bone to another
        and from one height to another, with cut corners. Not seen from afar."""
        if self.lod:
            return
        n, m = self.parts(10 * self.fine, 5), self.parts(3 * self.fine, 4)
        tree = BVHTree.FromBMesh(self.bm[bone])
        rings = []
        for i in range(n + 1):
            u = i / n
            a = math.radians(az[0] + (az[1] - az[0]) * u) * side
            shut = cut * (z[1] - z[0]) * max(0, 1 - min(u, 1 - u) * 5)
            d = Vector((math.cos(a), math.sin(a), 0))
            outer, inner = [], []
            for j in range(m + 1):
                h = z[0] + shut + (z[1] - z[0] - 2 * shut) * j / m
                hit, normal = tree.ray_cast(d * .8 + Vector((0, 0, h)), -d, .8)[:2]
                outer.append(hit + normal * lift)
                inner.append(hit - normal * .012)
            rings.append(outer + inner[::-1])
        self.loft(bone, rings, mat, bevel=self.parts(bevel, 0), around=False, along=False)

    def strap(self, bone, path, wide, mat, lift=.010, thick=.008, bevel=.002):
        """A band for pictures from close up that lies on the surface, along points given as (angle around the bone, height)."""
        tree = BVHTree.FromBMesh(self.bm[bone])
        P = smooth([Vector((a, z * 1000, 0)) for a, z in path], 8, False)
        spots = []
        for p in P:
            a = math.radians(p.x)
            d = Vector((math.cos(a), math.sin(a), 0))
            hit, normal = tree.ray_cast(d * .8 + Vector((0, 0, p.y / 1000)), -d, .8)[:2]
            if hit is not None:
                spots.append((hit, normal))
        # a band is stiff: it does not follow every step under it
        for _ in range(3):
            spots = [spots[0]] + [((a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]).normalized()) for a, b, c in zip(spots, spots[1:], spots[2:])] + [spots[-1]]
        rings = []
        for i, (p, up) in enumerate(spots):
            along = (spots[min(i + 1, len(spots) - 1)][0] - spots[max(i - 1, 0)][0]).normalized()
            across = up.cross(along).normalized() * wide / 2
            rings.append([p + across + up * lift, p - across + up * lift, p - across + up * (lift - thick), p + across + up * (lift - thick)])
        self.loft(bone, rings, mat, bevel=bevel, around=False, along=False)

    def sticker(self, bone, az, z, bars, mat='white', side=1, turn=0.0):
        """A painted sign: thin bars as (across, up, width, height, lean) around a spot on the surface. Not seen from afar."""
        if self.lod:
            return
        hit, normal = self._on(bone, az * side, z)
        if hit is None:
            return
        up = Vector((0, 0, 1))
        up = (up - normal * up.dot(normal)).normalized()
        across = up.cross(normal)
        frame = Matrix.Translation(hit) @ Matrix((across, up, normal)).transposed().to_4x4() @ Matrix.Rotation(math.radians(turn), 4, 'Z')
        # The plates of the game have few edges, with big steps between them. There every corner of the sign finds its own height,
        # and bars are cut across, or half of the sign would be inside the plate.
        tree = BVHTree.FromBMesh(self.bm[bone]) if self.fine == 1 else None

        def lies(u, v, t):
            at = tree and tree.ray_cast(frame @ Vector((u, v, .05)), -normal, .1)[0]
            return (u, v, t + (frame.inverted() @ at).z) if at else (u, v, t)
        for x, y, w, h, lean in bars:
            tmp = bmesh.new()
            k, n = h / 2 * math.tan(math.radians(lean)), self.parts(1, 3)
            cuts = []
            for c in (2 * i / n - 1 for i in range(n + 1)):  # along its longer side
                ends = [(x + sx * w / 2 + c * k, y + c * h / 2) for sx in (-1, 1)] if h > w else [(x + c * w / 2 + sy * k, y + sy * h / 2) for sy in (1, -1)]
                cuts.append([tmp.verts.new(lies(*at, t)) for t, row in ((-.004, ends), (self.parts(.0012, .003), ends[::-1])) for at in row])
            tmp.faces.new(cuts[0][::-1]); tmp.faces.new(cuts[-1])
            for a, b in zip(cuts, cuts[1:]):
                for i in range(4):
                    j = (i + 1) % 4
                    tmp.faces.new((a[i], a[j], b[j], b[i]))
            self._commit(bone, tmp, mat, frame, 0)

    def tube(self, bone, pts, rad, mat, n=8, side=1, detail=1, ribs=0):
        """Cable or hose along a smoothed polyline."""
        if detail and self.lod:
            return
        P = [Vector(p) for p in pts]
        steps = 5 if self.lod == 0 else 2
        path = []
        for i in range(len(P) - 1):
            p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
            for k in range(steps):
                t = k / steps
                path.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        path.append(P[-1])
        rings = []
        up = Vector((0.13, 0.21, 0.97)).normalized()
        n = n if self.lod == 0 else 5
        for i, p in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            s = d.cross(up).normalized()
            t = s.cross(d)
            rr = rad * (1.18 if ribs and i % 2 else 1.0)
            rings.append([tuple(p + (s * math.cos(a) + t * math.sin(a)) * rr) for a in (2 * math.pi * j / n for j in range(n))])
        self.loft(bone, rings, mat, bevel=0, side=side)

    def bolts(self, bone, pts, rad=0.014, mat='steel', axis='z', side=1, h=0.012):
        if self.lod:
            return
        # snap each bolt onto the surface already built under it
        tree = BVHTree.FromBMesh(self.bm[bone])
        k = 'xyz'.index(axis)
        for p in pts:
            q = Vector(p)
            if side < 0:
                q.y = -q.y
            d = Vector((0, 0, 0))
            d[k] = -1 if not (axis == 'y' and side < 0) else 1
            hit = tree.ray_cast(q - d * 0.4, d, 0.8)[0]
            if hit is None:
                continue
            p = [hit.x, hit.y * side, hit.z]
            p[k] -= h * 0.25
            prof = [(0, rad), (h * 0.6, rad), (h, rad * 0.6)]
            self.lathe(bone, prof, mat, axis=axis, n=6, at=p, side=side, detail=1)

    # -- output ---------------------------------------------------------------
    def objects(self, materials):
        """One mesh object per bone, in bone-local space, with weighted normals."""
        out = {}
        for b, bm in self.bm.items():
            if not bm.verts:
                continue
            for e in bm.edges:
                if len(e.link_faces) == 2:
                    e.smooth = e.calc_face_angle(0) < math.radians(38 if self.lod == 0 else 32)
                else:
                    e.smooth = False
            me = bpy.data.meshes.new(b)
            bm.to_mesh(me)
            bm.free()
            for m in materials:
                me.materials.append(m)
            ob = bpy.data.objects.new(b, me)
            bpy.context.scene.collection.objects.link(ob)
            if self.lod == 0:
                mod = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
                mod.keep_sharp = True
                mod.weight = 60
            out[b] = ob
        return out
