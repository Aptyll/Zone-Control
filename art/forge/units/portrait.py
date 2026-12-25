"""Portraits for the console: head and shoulders of each unit on a clear background, ready to be tinted in the browser.
python portrait.py [unit ...] [--res 384] [--spp 96] [--out folder]   (writes public/forge/units/portraits/<unit>.webp)

The picture is two squares side by side: left the unit in neutral paint with transparency, right how much each
pixel takes the player color. What the paint only mirrors keeps the color of the lamp, so highlights stay white.
"""
import argparse, math, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image
import materials, preview, rig

OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/forge/units/portraits'))
# where the camera looks, relative to a bone, how wide the picture is, and from where; +x is forward
SHOTS = {
    'trooper': dict(clip='idle', t=.0, yaw=-4, bone='head', at=(.02, -.01, -.19), width=.90, az=-32, el=3),
    'raider': dict(clip='idle', t=.3, yaw=8, bone='head', at=(-.13, .05, -.20), width=.95, az=-36, el=5),
    'brute': dict(clip='idle', t=.0, yaw=2, bone='head', at=(-.10, .13, -.40), width=1.72, az=-28, el=4),
    'sniper': dict(clip='fire', t=.6, yaw=-16, bone='head', at=(.16, -.03, -.23), width=.95, az=-40, el=3),
    'builder': dict(clip='idle', t=.0, yaw=-4, bone='head', at=(.0, -.01, -.20), width=1.0, az=-32, el=-3),
    'howitzer': dict(frame=0, at=(.12, 0, .60), width=3.6, az=-40, el=13),
}
# seen in the picture: how far to the right, up and toward the viewer a lamp hangs, and how large it is, in widths of the picture
LAMPS = [
    dict(at=(-2.4, 3.0, .8), size=(1.5, 1.5), power=500, color=(1, .92, .80)),    # the hall's lamp: warm, high on the left
    dict(at=(3.0, 1.0, -2.2), size=(.7, 2.6), power=420, color=(.60, .77, 1)),    # a cool edge from behind on the right
    dict(at=(-2.6, 1.4, -2.6), size=(.6, 2.2), power=160, color=(.66, .80, 1)),   # and a thinner one on the left
    dict(at=(2.2, -.6, 3.4), size=(2.4, 2.4), power=30, color=(.62, .76, 1)),     # soft light from the viewer's side
]
# what the hall looks like in polished metal, from the floor to the ceiling
HALL = [(.35, (.012, .013, .016)), (.55, (.035, .042, .055)), (1, (.20, .25, .33))]
LOOK, EXPOSURE = 'AgX - High Contrast', .35
FINE = 3  # times the segments of the models in the game
FINISH = {
    'paint': dict(rough=.42, wear=.9), 'dark': dict(col='#22252a'), 'metal': dict(col='#6b7480', metal=.75, rough=.36),
    'steel': dict(rough=.25), 'white': dict(rough=.45),
}
VARNISH = (.8, .24)  # how much clear coat lies on the paint, and how rough it is
PANE = [(.12, .01), (.60, .22), (.97, .85)]  # light of visors, lenses and lamps from their lower edge to the upper one
PANE_TINT = .38  # how much of the player color they take


def lights(s, target, width, az, el):
    """The lamps of every portrait, hung relative to the picture, so all units and buildings are lit alike."""
    az, el = math.radians(az), math.radians(el)
    near = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
    right = Vector((-math.sin(az), math.cos(az), 0))
    up = near.cross(right)
    for i, l in enumerate(LAMPS):
        d = bpy.data.lights.new(f'lamp{i}', 'AREA')
        d.shape = 'RECTANGLE'
        d.energy, d.color, (d.size, d.size_y) = l['power'] * width ** 2, l['color'], (v * width for v in l['size'])
        o = bpy.data.objects.new(d.name, d)
        away = right * l['at'][0] + up * l['at'][1] + near * l['at'][2]
        o.location = Vector(target) + away * width
        o.rotation_euler = (-away).to_track_quat('-Z', 'Y').to_euler()
        s.collection.objects.link(o)
    w = s.world = bpy.data.worlds.new('hall')
    w.use_nodes = True
    N, L = w.node_tree.nodes, w.node_tree.links
    at, split, height, ramp = (N.new(f'ShaderNode{n}') for n in ('TexCoord', 'SeparateXYZ', 'MapRange', 'ValToRGB'))
    height.inputs[1].default_value = -1
    L.new(at.outputs['Generated'], split.inputs[0])
    L.new(split.outputs[2], height.inputs[0])
    L.new(height.outputs[0], ramp.inputs[0])
    gradient(ramp, HALL)
    L.new(ramp.outputs[0], N['Background'].inputs[0])


def gradient(ramp, stops):
    e = ramp.color_ramp.elements
    while len(e) < len(stops):
        e.new(.5)
    for stop, (at, col) in zip(e, stops):
        stop.position, stop.color = at, (*(col if isinstance(col, tuple) else (col,) * 3), 1)


def glass(obs, mats):
    """Visors, lenses and lamps as dark glass that mirrors the bright ceiling: every pane is lit above and dark below."""
    for ob in obs:
        me = ob.data
        lit = [i for i, m in enumerate(me.materials) if m.name.startswith('glow')]
        faces = [f for f in me.polygons if f.material_index in lit]
        height = me.attributes.new('pane', 'FLOAT', 'POINT')
        parent = {v: v for f in faces for v in f.vertices}

        def root(v):
            while parent[v] != v:
                v = parent[v]
            return v
        for f in faces:
            for v in f.vertices:
                parent[root(v)] = root(f.vertices[0])
        panes = {}
        for v in parent:
            panes.setdefault(root(v), []).append(v)
        for pane in panes.values():
            z = [(ob.matrix_world @ me.vertices[v].co).z for v in pane]
            for v, h in zip(pane, z):
                height.data[v].value = (h - min(z)) / max(max(z) - min(z), 1e-6)
    for m in mats:
        if not m.name.startswith('glow'):
            continue
        b, N, L = materials.CH[m.name]['bsdf'].node, m.node_tree.nodes, m.node_tree.links
        for name, value in (('Base Color', materials.lin('#0b1016')), ('Metallic', 0), ('Specular IOR Level', .8), ('Roughness', .1),
                            ('Emission Color', materials.lin('#dcecff'))):
            for l in list(b.inputs[name].links):
                L.remove(l)
            b.inputs[name].default_value = value
        height, ramp = N.new('ShaderNodeAttribute'), N.new('ShaderNodeValToRGB')
        height.attribute_name = 'pane'
        gradient(ramp, PANE)
        L.new(height.outputs['Fac'], ramp.inputs[0])
        L.new(ramp.outputs[0], b.inputs['Emission Strength'])


def matte(bsdf):
    """Leaves only what a surface scatters, without what it mirrors."""
    for name in ('Metallic', 'Specular IOR Level', 'Coat Weight'):
        for l in list(bsdf.inputs[name].links):
            bsdf.id_data.links.remove(l)
        bsdf.inputs[name].default_value = 0


TANK = os.path.normpath(os.path.join(OUT, '../../siege-tank'))


def howitzer(s, frame, paint=None):
    """The Howitzer as the game ships it: its model at a moment of the deploy animation, with its baked maps.
    `paint` is a color for its painted plates; without it they stay neutral, to be tinted in the browser."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f'{TANK}/howitzer.glb')
    obs = [o for o in bpy.data.objects if o not in before]
    m = bpy.data.materials.new('tank')
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    bsdf, end = N['Principled BSDF'], N['Material Output']

    def tex(name, data):
        t = N.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(f'{TANK}/{name}.webp')
        t.image.alpha_mode = 'CHANNEL_PACKED'
        if data:
            t.image.colorspace_settings.name = 'Non-Color'
        return t
    color, orm, normal = tex('color', False), tex('orm', True), tex('normal', True)
    split, bump = N.new('ShaderNodeSeparateColor'), N.new('ShaderNodeNormalMap')
    L.new(color.outputs['Color'], bsdf.inputs['Base Color'])
    L.new(orm.outputs['Color'], split.inputs[0])
    L.new(split.outputs[1], bsdf.inputs['Roughness'])
    L.new(split.outputs[2], bsdf.inputs['Metallic'])
    L.new(normal.outputs['Color'], bump.inputs['Color'])
    L.new(bump.outputs[0], bsdf.inputs['Normal'])
    # the paint mask is stored in the upper half of alpha
    mask, flat = N.new('ShaderNodeMath'), N.new('ShaderNodeEmission')
    mask.operation, mask.use_clamp = 'MULTIPLY_ADD', True
    mask.inputs[1].default_value, mask.inputs[2].default_value = 255 / 127, -128 / 127
    L.new(color.outputs['Alpha'], mask.inputs[0])
    L.new(mask.outputs[0], flat.inputs['Color'])
    if paint:
        coat = N.new('ShaderNodeMix')
        coat.data_type, coat.blend_type = 'RGBA', 'MULTIPLY'
        coat.inputs[7].default_value = materials.lin(paint)
        L.new(mask.outputs[0], coat.inputs[0])
        L.new(color.outputs['Color'], coat.inputs[6])
        L.new(coat.outputs[2], bsdf.inputs['Base Color'])
    for o in obs:
        if '__' in o.name:  # the coarser models for far away
            o.hide_render = True
        elif o.type == 'MESH':
            o.data.materials.clear()
            o.data.materials.append(m)
    s.frame_set(frame)
    return lambda: matte(bsdf), lambda: L.new(flat.outputs[0], end.inputs['Surface'])


def grade(im):
    """Darkens toward the bottom, so the eye goes to the head and the crop does not end on a bright edge."""
    a = np.asarray(im).astype(np.float32)
    y = np.linspace(0, 1, im.height)[:, None, None]
    k = np.clip((y - .50) / .50, 0, 1)
    a[..., :3] *= 1 - .62 * k * k * (3 - 2 * k)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def sheet(s, to_matte, to_mask, res, spp, out, shade=True):
    """Renders the scene, then without what it mirrors, then its paint mask (red: paint, green: glass), and saves
    picture and mask side by side. The functions switch the materials over."""
    s.render.film_transparent = True
    s.render.image_settings.color_mode = 'RGBA'
    s.render.resolution_x = s.render.resolution_y = res
    folder = tempfile.mkdtemp()

    def shoot(name, samples):
        s.cycles.samples = samples
        s.render.filepath = f'{folder}/{name}.png'
        bpy.ops.render.render(write_still=True)
        return Image.open(s.render.filepath).convert('RGBA')
    share = lambda im: np.asarray(im).astype(np.float32) / 255
    look = shoot('look', spp)
    to_matte()
    scattered = share(shoot('matte', max(12, spp // 2)))[..., :3].mean(-1) / np.maximum(share(look)[..., :3].mean(-1), 1e-3)
    to_mask()
    s.view_settings.view_transform, s.view_settings.look = 'Raw', 'None'
    mask = share(shoot('mask', 32))
    team = np.maximum(mask[..., 0] * scattered.clip(0, 1), mask[..., 1] * PANE_TINT)
    team = Image.fromarray((team * 255).round().astype(np.uint8))
    both = Image.new('RGBA', (res * 2, res))
    both.paste(grade(look) if shade else look, (0, 0))
    both.paste(Image.merge('RGBA', (team, team, team, Image.new('L', team.size, 255))), (res, 0))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    both.save(out, quality=92, method=6)
    print('DONE', out, os.path.getsize(out))


def soldier(name, S):
    """A unit in a moment of one of its clips. Returns where its picture looks and what switches its materials over."""
    for m, finish in FINISH.items():
        materials.SPEC[m].update(finish)
    U, obs, bind, mats = preview.build(name, '#ffffff', fine=FINE)
    M = rig.solve(U.D, U.CLIPS[S['clip']][0](S['t']))
    W = Matrix.Rotation(math.radians(S['yaw']), 4, 'Z')
    for b, ob in obs.items():
        ob.matrix_world = W @ M[b]
    glass(obs.values(), mats)
    for m in mats:
        if m.name.startswith('paint'):
            b = materials.CH[m.name]['bsdf'].node
            b.inputs['Coat Weight'].default_value, b.inputs['Coat Roughness'].default_value = VARNISH
    target = (W @ M[S['bone']]).translation + Vector(S['at']) + Vector((0, 0, .06))
    return target, lambda: [matte(materials.CH[m.name]['bsdf'].node) for m in mats], lambda: materials.route(mats, 'mask')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('units', nargs='*'); ap.add_argument('--res', type=int, default=384)
    ap.add_argument('--spp', type=int, default=96); ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    for name in a.units or SHOTS:
        S = SHOTS[name]
        s = preview.reset()
        s.view_settings.look, s.view_settings.exposure = LOOK, EXPOSURE
        if name == 'howitzer':
            target, (to_matte, to_mask) = Vector(S['at']), howitzer(s, S['frame'])
        else:
            target, to_matte, to_mask = soldier(name, S)
        lights(s, target, S['width'], S['az'], S['el'])
        preview.VIEWS['portrait'] = (S['az'], S['el'])
        preview.camera(s, 'portrait', target, S['width'])
        sheet(s, to_matte, to_mask, a.res, a.spp, f'{a.out}/{name}.webp')


if __name__ == '__main__':
    main()
