"""Shared helpers for the forge map asset scripts (Blender as a Python module, `pip install bpy`).

Everything here is generated from code: no downloaded models or textures.
"""
import math
import os

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, '../../../public/forge/map'))
WORK = os.environ.get('FORGE_WORK', '/tmp/forge-map')
os.makedirs(OUT, exist_ok=True)
os.makedirs(WORK, exist_ok=True)


def srgb(hexstr):
    """'#rrggbb' to linear RGBA."""
    n = int(hexstr[1:], 16)
    c = np.array([(n >> 16) & 255, (n >> 8) & 255, n & 255]) / 255
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return (*lin.tolist(), 1.0)


def to_srgb8(lin):
    lin = np.clip(lin, 0, 1)
    s = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)
    return (s * 255 + 0.5).astype(np.uint8)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.use_denoising = False
    s.view_settings.view_transform = 'Standard'
    s.world = bpy.data.worlds.new('w')
    return s


class Mat:
    """A tiny node-graph builder so materials read like formulas."""

    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.t.nodes.clear()
        self.geo = self.t.nodes.new('ShaderNodeNewGeometry')
        self.pos = self.geo.outputs['Position']

    def _in(self, sock, v):
        if v is None:
            return
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, sock)
        elif isinstance(v, str):
            sock.default_value = srgb(v)
        elif isinstance(v, (tuple, list)) and len(v) == 3 and len(sock.default_value) == 4:
            sock.default_value = (*v, 1)
        else:
            sock.default_value = v

    def math(self, op, a, b=0.0, c=0.0, clamp=False):
        n = self.t.nodes.new('ShaderNodeMath')
        n.operation = op
        n.use_clamp = clamp
        for s, v in zip(n.inputs, (a, b, c)):
            self._in(s, v)
        return n.outputs[0]

    def add(self, a, b): return self.math('ADD', a, b)
    def sub(self, a, b): return self.math('SUBTRACT', a, b)
    def mul(self, a, b): return self.math('MULTIPLY', a, b)
    def sat(self, a): return self.math('ADD', a, 0.0, clamp=True)

    def step(self, v, lo, hi, out0=0.0, out1=1.0):
        """Smoothstep remap."""
        n = self.t.nodes.new('ShaderNodeMapRange')
        n.interpolation_type = 'SMOOTHSTEP'
        for s, x in zip(n.inputs[:5], (v, lo, hi, out0, out1)):
            self._in(s, x)
        return n.outputs[0]

    def vscale(self, s, v=None, off=(0, 0, 0)):
        n = self.t.nodes.new('ShaderNodeMapping')
        self._in(n.inputs[0], v or self.pos)
        n.inputs['Scale'].default_value = s if isinstance(s, tuple) else (s, s, s)
        n.inputs['Location'].default_value = off
        return n.outputs[0]

    def noise(self, scale, detail=5, rough=0.55, vec=None, dist=0.0, off=(0, 0, 0)):
        n = self.t.nodes.new('ShaderNodeTexNoise')
        self._in(n.inputs['Vector'], self.vscale(1.0, vec, off))
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough
        n.inputs['Distortion'].default_value = dist
        return n.outputs[0]

    def voro(self, scale, feature='F1', out='Distance', vec=None, rand=1.0):
        n = self.t.nodes.new('ShaderNodeTexVoronoi')
        n.feature = feature
        self._in(n.inputs['Vector'], vec or self.pos)
        n.inputs['Scale'].default_value = scale
        n.inputs['Randomness'].default_value = rand
        return n.outputs[out]

    def mix(self, a, b, f):
        n = self.t.nodes.new('ShaderNodeMix')
        n.data_type = 'RGBA'
        self._in(n.inputs[0], f)
        self._in(n.inputs[6], a)
        self._in(n.inputs[7], b)
        return n.outputs[2]

    def scale_col(self, c, f):
        n = self.t.nodes.new('ShaderNodeVectorMath')
        n.operation = 'SCALE'
        self._in(n.inputs[0], c)
        self._in(n.inputs['Scale'], f)
        return n.outputs[0]

    def attr(self, name, out='Fac'):
        n = self.t.nodes.new('ShaderNodeAttribute')
        n.attribute_name = name
        return n.outputs[out]

    def ao(self, dist, samples=8, inside=False):
        n = self.t.nodes.new('ShaderNodeAmbientOcclusion')
        n.samples = samples
        n.inside = inside
        n.inputs['Distance'].default_value = dist
        return n.outputs['AO']

    def edge(self, radius, samples=6):
        """0 on flat faces, rising to 1 on convex (and concave) edges."""
        b = self.t.nodes.new('ShaderNodeBevel')
        b.samples = samples
        b.inputs['Radius'].default_value = radius
        d = self.t.nodes.new('ShaderNodeVectorMath')
        d.operation = 'DOT_PRODUCT'
        self.t.links.new(b.outputs[0], d.inputs[0])
        self.t.links.new(self.geo.outputs['Normal'], d.inputs[1])
        return self.step(self.sub(1.0, d.outputs['Value']), 0.01, 0.2)

    def sep(self, v=None):
        n = self.t.nodes.new('ShaderNodeSeparateXYZ')
        self._in(n.inputs[0], v or self.pos)
        return n.outputs

    def normal_z(self):
        return self.sep(self.geo.outputs['Normal'])[2]

    def finish(self, color, rough, metal, height=None, bump=0.05, team=0.0, emit=0.0):
        """Color/roughness/metal are written to AOVs; the BSDF exists so passes and bakes see the bump normal."""
        bs = self.t.nodes.new('ShaderNodeBsdfPrincipled')
        self._in(bs.inputs['Base Color'], color)
        self._in(bs.inputs['Roughness'], rough)
        self._in(bs.inputs['Metallic'], metal)
        if height is not None:
            b = self.t.nodes.new('ShaderNodeBump')
            b.inputs['Distance'].default_value = bump
            b.inputs['Strength'].default_value = 1.0
            self._in(b.inputs['Height'], height)
            self.t.links.new(b.outputs[0], bs.inputs['Normal'])
        o = self.t.nodes.new('ShaderNodeOutputMaterial')
        self.t.links.new(bs.outputs[0], o.inputs[0])
        a = self.t.nodes.new('ShaderNodeOutputAOV')
        a.aov_name = 'alb'
        self._in(a.inputs[0], color)
        cx = self.t.nodes.new('ShaderNodeCombineColor')
        self._in(cx.inputs[0], rough)
        self._in(cx.inputs[1], metal)
        self._in(cx.inputs[2], self.ao(1.2, 8))
        a2 = self.t.nodes.new('ShaderNodeOutputAOV')
        a2.aov_name = 'orm'
        self.t.links.new(cx.outputs[0], a2.inputs[0])
        self.bsdf = bs
        self.out = o
        self.passes = {'color': color, 'rough': rough, 'metal': metal, 'orm': cx.outputs[0]}
        return self.m


def mesh_obj(name, verts, faces, mat, attrs=None, smooth=False):
    """`attrs` maps a name to one float per face (stored per face)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    me.materials.append(mat)
    for k, v in (attrs or {}).items():
        a = me.attributes.new(k, 'FLOAT', 'FACE')
        a.data.foreach_set('value', np.asarray(v, dtype=np.float32))
    if smooth:
        me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


class Builder:
    """Accumulates polygons into one mesh, with a random id per piece."""

    def __init__(self):
        self.v, self.f, self.id, self.kind = [], [], [], []

    def piece(self, verts, faces, pid, kind=0.0):
        o = len(self.v)
        self.v.extend(verts)
        self.f.extend([tuple(i + o for i in f) for f in faces])
        self.id.extend([pid] * len(faces))
        self.kind.extend([kind] * len(faces))

    def loft(self, rings, pid, kind=0.0, cap=True, cap_bottom=False):
        """Rings are equal-length lists of 3D points, bottom to top."""
        n = len(rings[0])
        verts = [p for r in rings for p in r]
        faces = []
        for k in range(len(rings) - 1):
            for i in range(n):
                j = (i + 1) % n
                faces.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
        if cap:
            faces.append(tuple((len(rings) - 1) * n + i for i in range(n)))
        if cap_bottom:
            faces.append(tuple(reversed(range(n))))
        self.piece(verts, faces, pid, kind)

    def slab(self, poly, z0, z1, bevel, pid, tilt=(0, 0), kind=0.0):
        """A stone: polygon footprint (counterclockwise), beveled top edge, slight tilt."""
        poly = np.asarray(poly, float)
        c = poly.mean(0)
        a = inset(poly, bevel * 0.35)
        b = inset(poly, bevel)

        def z(p, base):
            return base + (p[0] - c[0]) * tilt[0] + (p[1] - c[1]) * tilt[1]
        self.loft([
            [(p[0], p[1], z0) for p in poly],
            [(p[0], p[1], z(p, z1 - bevel)) for p in poly],
            [(p[0], p[1], z(p, z1 - bevel * 0.3)) for p in a],
            [(p[0], p[1], z(p, z1)) for p in b],
        ], pid, kind)

    def box(self, x0, y0, x1, y1, z0, z1, bevel, pid, tilt=(0, 0), kind=0.0):
        self.slab([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1, bevel, pid, tilt, kind)

    def cyl(self, x, y, r, z0, z1, bevel, pid, n=12, kind=0.0, rot=0.0):
        self.slab([(x + r * math.cos(rot + i / n * math.tau), y + r * math.sin(rot + i / n * math.tau)) for i in range(n)],
                  z0, z1, bevel, pid, kind=kind)

    def build(self, name, mat):
        return mesh_obj(name, self.v, self.f, mat, {'pid': self.id, 'kind': self.kind})


def inset(poly, d):
    """Moves every edge of a convex counterclockwise polygon inward by d."""
    n = len(poly)
    out = []
    for i in range(n):
        p0, p1, p2 = poly[i - 1], poly[i], poly[(i + 1) % n]
        e1 = (p1 - p0) / (np.linalg.norm(p1 - p0) + 1e-9)
        e2 = (p2 - p1) / (np.linalg.norm(p2 - p1) + 1e-9)
        n1 = np.array([-e1[1], e1[0]])
        n2 = np.array([-e2[1], e2[0]])
        k = 1 + n1 @ n2
        out.append(p1 + (n1 + n2) / max(k, 0.35) * d)
    return np.array(out)


def roughen(poly, step, amp, rng, corner=0.0):
    """Subdivides a polygon outline and jitters it so stone edges look broken, not cut by a ruler."""
    out = []
    n = len(poly)
    for i in range(n):
        a, b = np.asarray(poly[i], float), np.asarray(poly[(i + 1) % n], float)
        L = np.linalg.norm(b - a)
        k = max(1, int(L / step))
        d = (b - a) / max(L, 1e-9)
        nrm = np.array([-d[1], d[0]])
        for j in range(k):
            p = a + (b - a) * j / k
            p = p + nrm * (abs(rng.normal(0, amp)) + (corner if j == 0 else 0)) + d * (corner if j == 0 else 0) * 0
            out.append(p)
    return np.array(out)


def clip_poly(poly, a, b, c):
    """Keeps the part of a convex polygon where a*x + b*y <= c."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        dp, dq = a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c
        if dp <= 0:
            out.append(p)
        if (dp < 0 < dq) or (dq < 0 < dp):
            t = dp / (dp - dq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def voronoi_cells(pts, box):
    """Bounded Voronoi cells by half-plane clipping (fine for a few hundred points)."""
    x0, y0, x1, y1 = box
    pts = np.asarray(pts, float)
    cells = []
    for i, p in enumerate(pts):
        poly = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        d = np.linalg.norm(pts - p, axis=1)
        for j in np.argsort(d)[1:28]:
            q = pts[j]
            n = q - p
            m = (p + q) / 2
            poly = clip_poly(poly, n[0], n[1], n @ m)
            if len(poly) < 3:
                break
        if len(poly) >= 3:
            cells.append(np.array(poly))
    return cells


def relax(pts, box, it=3):
    for _ in range(it):
        cells = voronoi_cells(pts, box)
        pts = np.array([c.mean(0) for c in cells])
    return pts


def ortho_render(size, res, path, samples=24, center=None, height=60.0, extra_z=False):
    """Renders straight down into a multilayer EXR and returns the passes as float arrays (row 0 = +y)."""
    import OpenEXR
    s = bpy.context.scene
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    cam.ortho_scale = size
    cam.clip_end = height * 4
    ob = bpy.data.objects.new('c', cam)
    cx, cy = center or (size / 2, size / 2)
    ob.location = (cx, cy, height)
    s.collection.objects.link(ob)
    s.camera = ob
    s.render.resolution_x = s.render.resolution_y = res
    s.render.film_transparent = True
    s.cycles.samples = samples
    s.cycles.max_bounces = 0
    s.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    vl = bpy.context.view_layer
    vl.use_pass_normal = True
    vl.use_pass_position = True
    for name in ('alb', 'orm'):
        a = vl.aovs.add()
        a.name = name
        a.type = 'COLOR'
    im = s.render.image_settings
    im.media_type = 'MULTI_LAYER_IMAGE'
    im.color_depth = '16'
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(ob)
    vl.aovs.clear() if hasattr(vl.aovs, 'clear') else [vl.aovs.remove(a) for a in list(vl.aovs)]
    out = {}
    f = OpenEXR.File(path)
    for part in f.parts:
        for k, ch in part.channels.items():
            out[k.replace('ViewLayer.', '')] = np.asarray(ch.pixels, dtype=np.float32)
    return {
        'alb': out['alb'][..., :3], 'orm': out['orm'][..., :3], 'a': out['Combined'][..., 3],
        'n': np.stack([out['Normal.X'], out['Normal.Y'], out['Normal.Z']], -1), 'z': out['Position.Z'],
    }
