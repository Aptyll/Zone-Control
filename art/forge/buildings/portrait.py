"""Pictures of the buildings, the nuke and the whole Builder for the command card and the selection panel, ready to be tinted in the browser.

    npx tsx tools/building-shapes.ts /tmp/shapes          (in the repository: the shapes the game itself builds)
    python portrait.py [name ...] [--shapes /tmp/shapes] [--res 384] [--spp 96] [--out folder]

Without names it makes all of them. They get the camera and the format of the unit portraits (../units/portrait.py), but square,
and the same worn steel, so units and buildings look like one set.
"""
import argparse, math, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../units'))
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image
import closeup, materials, portrait, preview

OUT = os.path.normpath(os.path.join(HERE, '../../../public/forge/buildings/portraits'))
# where the camera looks, how wide the picture is, and from where, in the units the models were made in
SHOTS = {
    'bunker': dict(at=(0, 0, 1.05), size=7.9, az=-24, el=36),
    'elite': dict(at=(0, 0, 1.05), size=7.9, az=-24, el=36),
    'depot': dict(at=(0, 0, .6), size=5.9, az=-32, el=36),
    'sensor': dict(at=(.1, 0, 1.72), size=5.1, az=-26, el=20),
    'shield': dict(at=(0, 0, .75), size=4.5, az=-28, el=32),
    'turret': dict(at=(.05, -.02, .85), size=6.1, az=-26, el=30),
    'worker': dict(at=(.03, 0, .86), size=1.98, az=-34, el=14, clip='run', t=.72, yaw=-2, bone='head'),  # on the way with the welder in front
    'nuke': dict(at=(.02, .035, .06), size=1.52, az=-30, el=16, nose=(-.80, -.46, .60)),  # its nose points left, down and toward the viewer
}
VARNISH = (.35, .22)  # how much clear coat lies on the paint, and how rough it is
# The hall's lamp hangs at the upper left, like the light on the board, so a building has a bright side and a dark one, and it is
# close enough to fall off on the way across a roof. The second one is what a roof mirrors. The nuke in the air has the lamps of a vehicle
STAND = dict(
    lamps=[dict(at=(-1.9, 1.7, -.6), size=(.5, .6), power=330, color=portrait.WARM), dict(at=(-.9, 2.85, -.93), size=(.8, .8), power=120, color=(.86, .93, 1)),
           *(dict(l, power=p) for l, p in zip(portrait.EDGES, (420, 300, 140)))],
    hall=[(at, tuple(.6 * v for v in c)) for at, c in portrait.WHOLE['hall']])
STEEL, COAT = .75, .70  # how light steel and paint are, times their color on the board: there the light comes from everywhere
HOLE = .008  # what is darker than this on the board is an opening
# what makes armor look used, as in closeup.py. Lengths are shares of the picture: how far from a corner the paint is gone, and the size of spots
REACH, SPOTS, SCRATCHES, DIRT = .005, 1 / 22, dict(steel=.6, paint=.9), .6
SHADOW = dict(dark=.8, border=.16)  # how dark a building's shadow is, and how far from the edge of the picture it has to end
PLAIN, PAINT, LIGHT, TEAM_LIGHT, METER, SYMBOL, GEM, SLIT = range(8)  # KIND in src/render/three/arena/pieces.ts


def load(path):
    """Corners as the game has them (y up, front to +z), turned so the front looks along +x like a unit. The roof symbol is left out."""
    a = np.fromfile(path, np.float32).reshape(-1, 3, 10)
    a = a[a[:, 0, 9].round() != SYMBOL].reshape(-1, 10)
    turn = lambda v: v[:, [2, 0, 1]]
    return turn(a[:, 0:3]), turn(a[:, 3:6]), a[:, 6:9], a[:, 9].round().astype(int)


def worn(m, bsdf, team, armor, paint, size):
    """Bare metal along the corners and in a few scratches, hollows that are darker, soft spots and a little dirt that runs down.
    `armor`, `paint`: where. Returns what takes the player color: bare metal does not."""
    g = materials.G(m.node_tree)
    at, k = g.n('ShaderNodeTexCoord').outputs['Object'], 1 / (SPOTS * size)
    noise = lambda scale, detail, rough: g.noise(at, scale * k, detail, rough)
    either = lambda steel, painted: g.math('ADD', steel, g.math('MULTIPLY', paint, painted - steel))
    near = g.n('ShaderNodeAmbientOcclusion', samples=8)
    near.inputs['Distance'].default_value = .05 * size
    outside = g.remap(near.outputs['AO'], .40, .72)
    torn = g.math('ADD', g.math('MULTIPLY', noise(1, 6, .72), .72), g.math('MULTIPLY', noise(3.6, 3, .6), .28))
    bare = g.math('MULTIPLY', g.math('MULTIPLY', g.remap(closeup.near_corner(g, REACH * size), .02, .16), outside), g.remap(torn, *closeup.EDGE['rag']))
    lines = [g.remap(g.noise(closeup.stretched(g, at, tuple(k * v for v in scale), turn), 1, 2, .5), .705, .735) for turn, scale in (((.3, .9, .2), (3, .17, 2)), ((1.1, .2, .7), (.2, 2.7, 2.3)))]
    lines = g.math('MULTIPLY', g.math('MULTIPLY', g.math('MAXIMUM', *lines), g.remap(noise(.3, 3, .6), .50, .62)), either(SCRATCHES['steel'], SCRATCHES['paint']))
    bare = g.math('MULTIPLY', armor, g.math('MAXIMUM', g.remap(bare, .16, .40), lines))
    spots = g.math('MULTIPLY', g.remap(noise(.2, 5, .6), .3, .7, .84, 1.1), either(STEEL, COAT))
    light = g.n('ShaderNodeCombineColor')
    for i in range(3):
        g.link(g.math('MULTIPLY', spots, g.remap(near.outputs['AO'], .2, .95, .4, 1)), light.inputs[i])
    color = g.mix(1.0, bsdf.inputs['Base Color'].links[0].from_socket, light.outputs[0], 'MULTIPLY')
    runs = g.math('MULTIPLY', g.remap(g.noise(closeup.stretched(g, at, (1, 1, .10)), 1.4 * k, 4, .6), .50, .68), g.remap(noise(.23, 4, .6), .42, .60))
    color = g.mix(g.math('MULTIPLY', runs, DIRT), color, g.mix(1.0, color, (.42, .40, .37, 1), 'MULTIPLY'))
    g.link(g.mix(bare, color, materials.lin(closeup.BARE['col'])), bsdf.inputs['Base Color'])
    g.link(g.math('MULTIPLY', armor, g.math('MAXIMUM', .45, g.math('MULTIPLY', bare, closeup.BARE['metal']))), bsdf.inputs['Metallic'])
    g.link(g.math('MULTIPLY', armor, .5), bsdf.inputs['Specular IOR Level'])  # an opening mirrors nothing
    rough = g.math('ADD', .46, g.remap(noise(.27, 6, .65), .3, .72, -.1, .1))
    g.link(g.math('ADD', g.math('MULTIPLY', rough, g.math('SUBTRACT', 1, bare)), g.math('MULTIPLY', bare, closeup.BARE['rough']), clamp=True), bsdf.inputs['Roughness'])
    return g.math('MULTIPLY', team, g.math('SUBTRACT', 1, bare))


def floor(s, size):
    """What a building stands on. Only the shadow on it is in the picture."""
    me, e = bpy.data.meshes.new('floor'), 4 * size
    me.from_pydata([(-e, -e, 0), (e, -e, 0), (e, e, 0), (-e, e, 0)], [], [(0, 1, 2, 3)])
    ob, m = bpy.data.objects.new('floor', me), bpy.data.materials.new('floor')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0, 0, 0, 1)
    me.materials.append(m)
    ob.is_shadow_catcher = True
    s.collection.objects.link(ob)


def grounded(im):
    """The shadow runs out before the edge of the picture."""
    a = np.asarray(im).astype(np.float32)
    y, x = np.indices(a.shape[:2])
    h, w = a.shape[:2]
    fade = np.clip(np.minimum(np.minimum(x + .5, w - x - .5) / w, np.minimum(y + .5, h - y - .5) / h) / SHADOW['border'], 0, 1)
    solid = np.maximum(np.clip((a[..., :3].max(-1) - 4) / 8, 0, 1), a[..., 3] > 250)  # only the shadow is black and clear at once
    a[..., 3] *= solid + (1 - solid) * SHADOW['dark'] * fade * fade * (3 - 2 * fade)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def model(s, path, size, tint='#ffffff'):
    """A building out of its shape, in worn steel. In white paint it can be tinted in the browser. `size`: how much of it the picture shows.
    Returns what switches its material over."""
    at, normal, color, kind = load(path)
    n = len(at)
    me = bpy.data.meshes.new('building')
    me.from_pydata(at.tolist(), [], np.arange(n).reshape(-1, 3).tolist())
    paint = kind == PAINT
    lamp = np.isin(kind, (TEAM_LIGHT, METER))
    armor = np.isin(kind, (PLAIN, PAINT)) & (color.max(1) > HOLE)
    lit = np.isin(kind, (LIGHT, SLIT)) | lamp  # it is dark behind the slits
    look = np.where(paint[:, None], [.62 * v for v in materials.lin(tint)[:3]], color)
    look[lit] = 0
    glow = np.zeros_like(color)
    glow[kind == LIGHT] = color[kind == LIGHT]
    glow[lamp] = color[lamp] * .75
    team = np.stack([paint | lamp, armor, paint], 1).astype(np.float32)  # red: takes the player color, green: gets worn, blue: varnish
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
    L.new(worn(m, bsdf, *split.outputs, size), flat.inputs['Strength'])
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
        stands, lamps = name != 'nuke', STAND
        if name == 'worker':
            lamps, (_, to_matte, to_mask) = portrait.FACE, portrait.soldier('builder', S)
        elif stands:
            to_matte, to_mask = model(s, f'{a.shapes}/{name}.f32', S['size'])
        else:
            lamps, (to_matte, to_mask) = portrait.WHOLE, warhead(S)
        if stands:
            floor(s, S['size'])
        portrait.lights(s, S['at'], S['size'], S['az'], S['el'], lamps)
        preview.VIEWS['portrait'] = (S['az'], S['el'])
        preview.camera(s, 'portrait', Vector(S['at']), S['size'])
        portrait.sheet(s, to_matte, to_mask, a.res, a.spp, f'{a.out}/{name}.webp', shade=grounded if stands else None, wide=1)


if __name__ == '__main__':
    main()
