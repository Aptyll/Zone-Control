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
}


def lights(s):
    w = s.world = bpy.data.worlds.new('w')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (.34, .40, .50, 1)
    bg.inputs[1].default_value = .20

    def area(at, look, size, power, col):
        l = bpy.data.lights.new('a', 'AREA')
        l.energy, l.color, l.size = power, col, size
        o = bpy.data.objects.new('a', l)
        o.location = at
        o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        s.collection.objects.link(o)
    c = (0, 0, 1.4)
    area((1.6, -4.2, 4.0), c, 1.0, 560, (1, .95, .87))   # key, upper left of the picture
    area((3.6, 2.6, 1.6), c, 3.0, 26, (.70, .82, 1))     # soft fill
    area((-3.2, 2.4, 3.2), c, 1.4, 480, (.62, .78, 1))   # cool edge from behind
    area((-2.6, -3.0, 2.4), c, 1.0, 220, (.70, .84, 1))  # thin edge on the near side


def grade(im):
    """Darkens toward the bottom, so the eye goes to the head and the crop does not end on a bright edge."""
    a = np.asarray(im).astype(np.float32)
    y = np.linspace(0, 1, im.height)[:, None, None]
    k = np.clip((y - .50) / .50, 0, 1)
    a[..., :3] *= 1 - .62 * k * k * (3 - 2 * k)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('unit'); ap.add_argument('--res', type=int, default=256)
    ap.add_argument('--spp', type=int, default=128); ap.add_argument('--out')
    a = ap.parse_args()
    S = SHOTS[a.unit]
    s = preview.reset()
    materials.SPEC['dark']['col'] = '#2b2e34'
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
    lights(s)
    target = (W @ M[S['bone']]).translation + Vector(S['at']) + Vector((0, 0, .06))
    preview.VIEWS['portrait'] = (S['az'], S['el'])
    preview.camera(s, 'portrait', target, S['width'])
    s.render.film_transparent = True
    s.render.image_settings.color_mode = 'RGBA'
    s.cycles.samples = a.spp
    s.render.resolution_x = s.render.resolution_y = a.res
    tmp = tempfile.mkdtemp()

    def shoot(name):
        s.render.filepath = f'{tmp}/{name}.png'
        bpy.ops.render.render(write_still=True)
        return Image.open(s.render.filepath).convert('RGBA')
    look = grade(shoot('look'))
    materials.route(mats, 'mask')
    s.view_settings.view_transform, s.view_settings.look = 'Raw', 'None'
    s.cycles.samples = 32
    mask = shoot('mask').getchannel('R')
    sheet = Image.new('RGBA', (a.res * 2, a.res))
    sheet.paste(look, (0, 0))
    sheet.paste(Image.merge('RGBA', (mask, mask, mask, Image.new('L', mask.size, 255))), (a.res, 0))
    out = a.out or f'{OUT}/{a.unit}.webp'
    os.makedirs(os.path.dirname(out), exist_ok=True)
    sheet.save(out, quality=92, method=6)
    print('DONE', out, os.path.getsize(out))


main()
