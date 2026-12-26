"""Small hard-surface modeling kit on top of bpy/bmesh. Every helper returns nothing and adds to a Part."""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

# Material slots. Order matters: the bake script looks materials up by these names.
SLOTS = ["team", "plate", "metal", "dark", "steel", "barrel", "rubber", "glass", "glow", "mark", "warn", "brass"]


def rot(deg, axis):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def at(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


class Part:
    """One rigid piece of the machine. Geometry is authored in model space, then stored relative to `pivot`."""

    def __init__(self, name, pivot=(0, 0, 0), kind="hull", bevel=0.012):
        self.name = name
        self.pivot = Vector(pivot)
        self.kind = kind
        self.bevel = bevel
        self.bm = bmesh.new()
        # edges that should be chamfered carry this weight
        self.weight = self.bm.edges.layers.float.new("bevel_weight_edge")

    # ---------------------------------------------------------------- primitives

    def _finish(self, verts, mat, m, bevel):
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.material_index = SLOTS.index(mat)
        if m is not None:
            bmesh.ops.transform(self.bm, matrix=m, verts=verts)
            if m.determinant() < 0:
                bmesh.ops.reverse_faces(self.bm, faces=list(faces))
        if bevel > 0:
            for e in {e for v in verts for e in v.link_edges}:
                if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(28):
                    e[self.weight] = bevel
        return faces

    def prism(self, outline, y0, y1, mat, m=None, bevel=1.0, taper=1.0, center=None):
        """Extrudes an XZ outline from y0 to y1. `taper` scales the y1 end toward `center` for sloped sides."""
        cx, cz = center or (sum(p[0] for p in outline) / len(outline), sum(p[1] for p in outline) / len(outline))
        a = [self.bm.verts.new((x, y0, z)) for x, z in outline]
        b = [self.bm.verts.new((cx + (x - cx) * taper, y1, cz + (z - cz) * taper)) for x, z in outline]
        n = len(outline)
        fs = [self.bm.faces.new(a), self.bm.faces.new(b[::-1])]
        for i in range(n):
            j = (i + 1) % n
            fs.append(self.bm.faces.new((a[j], a[i], b[i], b[j])))
        bmesh.ops.recalc_face_normals(self.bm, faces=fs)
        return self._finish(a + b, mat, m, bevel)

    def loft(self, bottom, top, z0, z1, mat, m=None, bevel=1.0):
        """Joins two XY outlines with the same point count at different heights. The main armor shape."""
        a = [self.bm.verts.new((x, y, z0)) for x, y in bottom]
        b = [self.bm.verts.new((x, y, z1)) for x, y in top]
        n = len(bottom)
        fs = [self.bm.faces.new(a), self.bm.faces.new(b)]
        for i in range(n):
            j = (i + 1) % n
            fs.append(self.bm.faces.new((a[i], a[j], b[j], b[i])))
        bmesh.ops.recalc_face_normals(self.bm, faces=fs)
        return self._finish(a + b, mat, m, bevel)

    def box(self, x0, x1, y0, y1, z0, z1, mat, m=None, bevel=1.0, top=0.0):
        """Box; `top` insets the upper face on all sides."""
        t = top
        return self.loft([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], [(x0 + t, y0 + t), (x1 - t, y0 + t), (x1 - t, y1 - t), (x0 + t, y1 - t)], z0, z1, mat, m, bevel)

    def cut_box(self, x0, x1, y0, y1, z0, z1, c, mat, m=None, bevel=1.0, top=0.0):
        """Box with its four vertical corners cut off by `c`."""
        def ring(t):
            a0, a1, b0, b1 = x0 + t, x1 - t, y0 + t, y1 - t
            return [(a0 + c, b0), (a1 - c, b0), (a1, b0 + c), (a1, b1 - c), (a1 - c, b1), (a0 + c, b1), (a0, b1 - c), (a0, b0 + c)]
        return self.loft(ring(0), ring(top), z0, z1, mat, m, bevel)

    def tube(self, profile, mat, m=None, seg=16, bevel=0.0, axis="X", phase=0.0, caps=True):
        """Lathe. `profile` is a list of (position along the axis, radius); mat may be a list, one per band."""
        rings = []
        for x, r in profile:
            ring = []
            for i in range(seg):
                a = 2 * math.pi * (i + phase) / seg
                c, s = math.cos(a) * r, math.sin(a) * r
                co = {"X": (x, c, s), "Y": (c, x, s), "Z": (c, s, x)}[axis]
                ring.append(self.bm.verts.new(co))
            rings.append(ring)
        fs = []
        for k in range(len(rings) - 1):
            for i in range(seg):
                j = (i + 1) % seg
                f = self.bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
                fs.append((f, k))
        ends = [self.bm.faces.new(rings[0]), self.bm.faces.new(rings[-1])]
        bmesh.ops.recalc_face_normals(self.bm, faces=[f for f, _ in fs] + ends)
        verts = [v for r in rings for v in r]
        mats = mat if isinstance(mat, list) else [mat] * (len(profile) - 1)
        self._finish(verts, mats[0], m, bevel)
        for f, k in fs:
            f.material_index = SLOTS.index(mats[k])
        ends[1].material_index = SLOTS.index(mats[-1])
        if not caps:
            bmesh.ops.delete(self.bm, geom=ends, context="FACES_ONLY")
        return verts

    def bolts(self, points, r, h, mat, normal="Z", seg=6):
        for x, y, z in points:
            self.tube([(0, r), (h, r * 0.86)], mat, at(x, y, z), seg=seg, axis=normal)

    def strut(self, a, b, r, mat, seg=8, r2=None):
        """Round bar between two points."""
        a, b = Vector(a), Vector(b)
        d = b - a
        q = Vector((1, 0, 0)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        self.tube([(0, r), (d.length, r2 or r)], mat, Matrix.Translation(a) @ q, seg=seg)

    # ---------------------------------------------------------------- output

    def build(self, bevel_segments=2):
        """Bakes the bevels, makes the mesh relative to the pivot and returns the object at the pivot."""
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation(-self.pivot), verts=self.bm.verts)
        self.bm.to_mesh(me)
        self.bm.free()
        for s in SLOTS:
            me.materials.append(bpy.data.materials.get(s) or bpy.data.materials.new(s))
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(ob)
        ob.location = self.pivot
        ob["kind"] = self.kind
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.limit_method = "WEIGHT"
        mod.width = self.bevel
        mod.segments = bevel_segments
        mod.use_clamp_overlap = True
        apply_modifiers(ob)
        shade(ob)
        return ob


def shade(ob, angle=38):
    """Smooth shading with area-weighted normals: big plates stay flat and only the chamfers catch a gradient."""
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(angle))
    mod = ob.modifiers.new("weighted", "WEIGHTED_NORMAL")
    mod.mode = "FACE_AREA"
    mod.weight = 100
    mod.keep_sharp = True
    apply_modifiers(ob)


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = ob.data
    name = old.name
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)
    me.name = name


def mirrored(ob, name):
    """A left/right twin (mirrored in Y) that keeps the same UVs, so both sides share texture space."""
    me = ob.data.copy()
    me.name = name
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.transform(bm, matrix=Matrix.Scale(-1, 4, (0, 1, 0)), verts=bm.verts)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    twin = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(twin)
    if "custom_normal" in me.attributes:
        me.attributes.remove(me.attributes["custom_normal"])
    shade(twin)
    twin.location = (ob.location.x, -ob.location.y, ob.location.z)
    twin["kind"] = ob["kind"]
    return twin
