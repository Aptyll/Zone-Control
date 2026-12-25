"""Pictures of the buildings and the nuke for the command card and the selection panel, ready to be tinted in the browser.

    npx tsx tools/building-shapes.ts /tmp/shapes          (in the repository: the shapes the game itself builds)
    python portrait.py [name ...] [--shapes /tmp/shapes] [--res 384] [--spp 96] [--out folder]

Without names it makes all of them. They get the lamps, the camera and the format of the unit portraits (../units/portrait.py),
but square, so units and buildings look like one set.
"""
import argparse, math, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../units'))
import bpy
import numpy as np
from mathutils import Vector
import materials, portrait, preview

OUT = os.path.normpath(os.path.join(HERE, '../../../public/forge/buildings/portraits'))
# where the camera looks, how wide the picture is, and from where, in the units the models were made in
SHOTS = {
    'bunker': dict(at=(0, 0, 1.05), size=7.9, az=-24, el=36),
    'elite': dict(at=(0, 0, 1.05), size=7.9, az=-24, el=36),
    'depot': dict(at=(0, 0, .6), size=5.9, az=-32, el=36),
    'sensor': dict(at=(.1, 0, 1.72), size=5.1, az=-26, el=20),
    'shield': dict(at=(0, 0, .75), size=4.5, az=-28, el=32),
    'turret': dict(at=(.05, -.02, .85), size=6.1, az=-26, el=30),
    'nuke': dict(at=(.02, .035, .06), size=1.52, az=-30, el=16, nose=(-.80, -.46, .60)),  # its nose points left, down and toward the viewer
}
VARNISH = (1, .16)  # how much clear coat lies on the paint, and how rough it is
PLAIN, PAINT, LIGHT, TEAM_LIGHT, METER, SYMBOL, GEM, SLIT = range(8)  # KIND in src/render/three/arena/pieces.ts


def load(path):
    """Corners as the game has them (y up, front to +z), turned so the front looks along +x like a unit. The roof symbol is left out."""
    a = np.fromfile(path, np.float32).reshape(-1, 3, 10)
    a = a[a[:, 0, 9].round() != SYMBOL].reshape(-1, 10)
    turn = lambda v: v[:, [2, 0, 1]]
    return turn(a[:, 0:3]), turn(a[:, 3:6]), a[:, 6:9], a[:, 9].round().astype(int)


def model(s, path):
    at, normal, color, kind = load(path)
    n = len(at)
    me = bpy.data.meshes.new('building')
    me.from_pydata(at.tolist(), [], np.arange(n).reshape(-1, 3).tolist())
    paint = kind == PAINT
    lamp = np.isin(kind, (TEAM_LIGHT, METER))
    lit = np.isin(kind, (LIGHT, SLIT)) | lamp  # it is dark behind the slits
    look = np.where(paint[:, None], .62, color)
    look[lit] = 0
    glow = np.zeros_like(color)
    glow[kind == LIGHT] = color[kind == LIGHT]
    glow[lamp] = color[lamp] * .75
    team = np.stack([paint | lamp, np.zeros(n), paint], 1).astype(np.float32)  # red: takes the player color, blue: varnish
    for name, v in (('look', look), ('glow', glow), ('team', team)):
        rgba = np.concatenate([v, np.ones((n, 1), np.float32)], 1).astype(np.float32)
        me.color_attributes.new(name, 'FLOAT_COLOR', 'POINT').data.foreach_set('color', rgba.ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.normals_split_custom_set_from_vertices(normal.tolist())
    ob = bpy.data.objects.new('building', me)
    s.collection.objects.link(ob)
    m = bpy.data.materials.new('building')
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    bsdf, end = N['Principled BSDF'], N['Material Output']

    def attribute(name):
        t = N.new('ShaderNodeVertexColor')
        t.layer_name = name
        return t.outputs[0]
    L.new(attribute('look'), bsdf.inputs['Base Color'])
    L.new(attribute('glow'), bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.1
    bsdf.inputs['Roughness'].default_value = .42
    bsdf.inputs['Metallic'].default_value = .2
    team, split, varnish = attribute('team'), N.new('ShaderNodeSeparateColor'), N.new('ShaderNodeMath')
    varnish.operation, varnish.inputs[1].default_value = 'MULTIPLY', VARNISH[0]
    L.new(team, split.inputs[0])
    L.new(split.outputs[2], varnish.inputs[0])
    L.new(varnish.outputs[0], bsdf.inputs['Coat Weight'])
    bsdf.inputs['Coat Roughness'].default_value = VARNISH[1]
    soft = N.new('ShaderNodeBevel')  # edges catch the light, like on the units
    soft.inputs['Radius'].default_value = .035
    L.new(soft.outputs[0], bsdf.inputs['Normal'])
    flat = N.new('ShaderNodeEmission')
    L.new(split.outputs[0], flat.inputs['Strength'])
    flat.inputs['Color'].default_value = (1, 0, 0, 1)
    me.materials.append(m)
    return lambda: portrait.matte(bsdf), lambda: L.new(flat.outputs[0], end.inputs['Surface'])


def warhead(S):
    """The nuke on its way down. It never stands on the board, so it has a model of its own (warhead.py)."""
    _, parts, to_matte, to_mask = portrait.made('warhead', engraved=False)
    nose = sum((way * k for way, k in zip(portrait.seen(S['az'], S['el']), S['nose'])), Vector())
    for part in parts.values():
        part.matrix_world = nose.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return to_matte, to_mask


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*'); ap.add_argument('--shapes', default='/tmp/shapes')
    ap.add_argument('--res', type=int, default=384); ap.add_argument('--spp', type=int, default=96)
    ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    for name in a.names or SHOTS:
        S = SHOTS[name]
        s = preview.reset()
        s.view_settings.look, s.view_settings.exposure = portrait.LOOK, portrait.EXPOSURE
        to_matte, to_mask = warhead(S) if name == 'nuke' else model(s, f'{a.shapes}/{name}.f32')
        portrait.lights(s, S['at'], S['size'], S['az'], S['el'], portrait.WHOLE)
        preview.VIEWS['portrait'] = (S['az'], S['el'])
        preview.camera(s, 'portrait', Vector(S['at']), S['size'])
        portrait.sheet(s, to_matte, to_mask, a.res, a.spp, f'{a.out}/{name}.webp', shade=False, wide=1)


if __name__ == '__main__':
    main()
