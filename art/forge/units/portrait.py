"""Console portraits: head and shoulders of each unit on a clear background, ready to be tinted in the browser.
python portrait.py <unit> [--res 256] [--spp 128] [--out file.webp]   (writes public/forge/units/portraits/<unit>.webp)

The picture is two squares side by side: left the unit in neutral paint with transparency, right how much each
pixel takes the player color.
"""
import argparse, math, os, tempfile
import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image
import kit, materials, preview, rig

OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/forge/units/portraits'))
# clip and moment, turn of the body, where the camera looks (bone, offset) and how wide the crop is
SHOTS = {
    'trooper': dict(clip='idle', t=.0, yaw=-4, bone='head', at=(.02, -.01, -.19), width=1.02, az=-32, el=7),
    'raider': dict(clip='idle', t=.3, yaw=8, bone='head', at=(-.13, .05, -.15), width=1.04, az=-34, el=8),
    'brute': dict(clip='idle', t=.0, yaw=2, bone='head', at=(-.10, .06, -.27), width=1.86, az=-26, el=8),
    'sniper': dict(clip='fire', t=.6, yaw=-16, bone='head', at=(.16, -.03, -.16), width=1.04, az=-40, el=6),
    'builder': dict(clip='idle', t=.0, yaw=-4, bone='head', at=(.0, -.01, -.18), width=1.12, az=-32, el=9),
    'howitzer': dict(frame=0, at=(.12, 0, .98), width=3.75, az=-40, el=15, size=2.4),
}


def lights(s, size=1):
    w = s.world = bpy.data.worlds.new('w')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (.34, .40, .50, 1)
    bg.inputs[1].default_value = .20

    def area(at, look, spread, power, col):
        l = bpy.data.lights.new('a', 'AREA')
        l.energy, l.color, l.size = power * size * size, col, spread * size
        o = bpy.data.objects.new('a', l)
        o.location = Vector(at) * size
        o.rotation_euler = (Vector(look) - Vector(at)).normalized().to_track_quat('-Z', 'Y').to_euler()
        s.collection.objects.link(o)
    c = (0, 0, 1.4)
    area((1.6, -4.2, 4.0), c, 1.0, 560, (1, .95, .87))   # key, upper left of the picture
    area((3.6, 2.6, 1.6), c, 3.0, 26, (.70, .82, 1))     # soft fill
    area((-3.2, 2.4, 3.2), c, 1.4, 480, (.62, .78, 1))   # cool edge from behind
    area((-2.6, -3.0, 2.4), c, 1.0, 220, (.70, .84, 1))  # thin edge on the near side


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
    return lambda: L.new(flat.outputs[0], end.inputs['Surface'])


def grade(im):
    """Darkens toward the bottom, so the eye goes to the head and the crop does not end on a bright edge."""
    a = np.asarray(im).astype(np.float32)
    y = np.linspace(0, 1, im.height)[:, None, None]
    k = np.clip((y - .50) / .50, 0, 1)
    a[..., :3] *= 1 - .62 * k * k * (3 - 2 * k)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def sheet(s, to_mask, res, spp, out, shade=True):
    """Renders the scene and then its paint mask, and saves them side by side. `to_mask` switches the materials over."""
    s.render.film_transparent = True
    s.render.image_settings.color_mode = 'RGBA'
    s.cycles.samples = spp
    s.render.resolution_x = s.render.resolution_y = res
    tmp = tempfile.mkdtemp()

    def shoot(name):
        s.render.filepath = f'{tmp}/{name}.png'
        bpy.ops.render.render(write_still=True)
        return Image.open(s.render.filepath).convert('RGBA')
    look = shoot('look')
    if shade:
        look = grade(look)
    to_mask()
    s.view_settings.view_transform, s.view_settings.look = 'Raw', 'None'
    s.cycles.samples = 32
    mask = shoot('mask').getchannel('R')
    both = Image.new('RGBA', (res * 2, res))
    both.paste(look, (0, 0))
    both.paste(Image.merge('RGBA', (mask, mask, mask, Image.new('L', mask.size, 255))), (res, 0))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    both.save(out, quality=92, method=6)
    print('DONE', out, os.path.getsize(out))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('unit'); ap.add_argument('--res', type=int, default=256)
    ap.add_argument('--spp', type=int, default=128); ap.add_argument('--out')
    a = ap.parse_args()
    S = SHOTS[a.unit]
    s = preview.reset()
    materials.SPEC['dark']['col'] = '#2b2e34'
    if a.unit == 'howitzer':
        to_mask = howitzer(s, S['frame'])
        target = Vector(S['at'])
    else:
        U, obs, bind, mats = preview.build(a.unit, '#ffffff')
        M = rig.solve(U.D, U.CLIPS[S['clip']][0](S['t']))
        W = Matrix.Rotation(math.radians(S['yaw']), 4, 'Z')
        for b, ob in obs.items():
            ob.matrix_world = W @ M[b]
        # the game models are faceted to save triangles; up close, round parts are shaded round
        for ob in obs.values():
            if 'custom_normal' in ob.data.attributes:
                ob.data.attributes.remove(ob.data.attributes['custom_normal'])
            for m in [m for m in ob.modifiers if m.type in ('WEIGHTED_NORMAL', 'NODES')]:
                ob.modifiers.remove(m)
            ob.data.set_sharp_from_angle(angle=math.radians(38))
            for p in ob.data.polygons:
                p.use_smooth = True
        # lamps and visors stay lit but do not glare, and the cloth under the armor is a cool near black
        for m in mats:
            b = materials.CH[m.name]['bsdf'].node
            if b.inputs['Emission Strength'].default_value > 0 and m.name.startswith('glow'):
                b.inputs['Emission Strength'].default_value = .9
        to_mask = lambda: materials.route(mats, 'mask')
        target = (W @ M[S['bone']]).translation + Vector(S['at']) + Vector((0, 0, .06))
    lights(s, S.get('size', 1))
    preview.VIEWS['portrait'] = (S['az'], S['el'])
    preview.camera(s, 'portrait', target, S['width'])
    sheet(s, to_mask, a.res, a.spp, a.out or f'{OUT}/{a.unit}.webp')


if __name__ == '__main__':
    main()
