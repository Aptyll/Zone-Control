"""How far each spot of a soldier's portrait moves when the head turns, so that the game can turn it (src/ui/living.ts).
python turn.py [unit or armor ...] [--res 192] [--out folder]   (writes public/forge/units/portraits/turn/<unit>.webp and turn/<unit>-<armor>.webp)

The brightness is how far a spot of the head lies in front of the neck, in heights of the picture, from FROM to FROM + RANGE.
Everything else has the brightness of 0. Around the head the map runs out softly over what lies behind it, so nothing tears.
A finish only paints a unit, so it needs no map of its own.
"""
import argparse, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image
import portrait, preview

FROM, RANGE = -.15, .5  # the same numbers are in living.ts
BACK = -.03  # what is further behind the neck, such as an antenna, moves as if it was here, or it would break off
REACH, SOFT = .047, .0068  # how far around the head the map runs out, and how soft its steps are, in heights of the picture
FINE = 2  # times the resolution of the map


def measure(s, target, S, res):
    """Two pictures: how far everything lies in front of the neck, in heights of the picture, and what belongs to the head."""
    bodies = [o for o in s.objects if o.type == 'MESH']
    head = next(o for o in bodies if o.name.split('.')[0] == 'head')
    preview.VIEWS['portrait'] = (S['az'], S['el'])
    preview.camera(s, 'portrait', target, S['size'])
    near = s.camera.location - Vector(target)
    near.normalize()

    def flat(value):
        m = bpy.data.materials.new('turn')
        m.use_nodes = True
        N, L = m.node_tree.nodes, m.node_tree.links
        at, away, far, share, mix, light = (N.new(f'ShaderNode{n}') for n in ('NewGeometry', 'VectorMath', 'VectorMath', 'MapRange', 'CombineColor', 'Emission'))
        away.operation, far.operation = 'SUBTRACT', 'DOT_PRODUCT'
        away.inputs[1].default_value, far.inputs[1].default_value = head.matrix_world.translation, near
        share.inputs[1].default_value, share.inputs[2].default_value = -S['size'], S['size']
        mix.inputs[1].default_value = value
        L.new(at.outputs['Position'], away.inputs[0])
        L.new(away.outputs[0], far.inputs[0])
        L.new(far.outputs['Value'], share.inputs[0])
        L.new(share.outputs[0], mix.inputs[0])
        L.new(mix.outputs[0], light.inputs[0])
        L.new(light.outputs[0], N['Material Output'].inputs[0])
        return m
    paints = flat(1), flat(0)
    for o in bodies:
        o.data.materials.clear()
        o.data.materials.append(paints[o is not head])
    s.view_settings.view_transform, s.view_settings.look, s.view_settings.exposure = 'Raw', 'None', 0
    s.cycles.samples, s.cycles.use_denoising = 16, False
    s.render.film_transparent = True
    s.render.image_settings.file_format, s.render.image_settings.color_mode, s.render.image_settings.color_depth = 'OPEN_EXR', 'RGBA', '32'
    portrait.shape(s, res)
    s.render.filepath = os.path.join(tempfile.mkdtemp(), 'turn.exr')
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(s.render.filepath)
    im.colorspace_settings.name = 'Non-Color'
    a = np.array(im.pixels[:], np.float32).reshape(res, -1, 4)[::-1]
    seen = np.maximum(a[..., 3], 1e-3)  # the edges are only partly covered
    return a[..., 0] / seen * 2 - 1, (a[..., 1] > .5 * seen) & (seen > .1), seen > .5


def shift(a, y, x):
    """The picture moved by one pixel, with nothing coming in from the side."""
    a = np.roll(a, (y, x), (0, 1))
    if y:
        a[0 if y > 0 else -1] = 0
    if x:
        a[:, 0 if x > 0 else -1] = 0
    return a


def spread(far, head, there):
    """The map: what the head has, running out over what is around it, but not over what stands in front of it."""
    reach = round(REACH * len(far))
    value, known, away = np.where(head, np.maximum(far, BACK), 0.), head.copy(), np.zeros_like(far)
    body = np.where(there & ~head, far, -9.)
    for i in range(1, reach + 1):
        total, count = np.zeros_like(far), np.zeros_like(far)
        for y, x, k in ((0, 1, 1.), (0, -1, 1.), (1, 0, 1.), (-1, 0, 1.), (1, 1, .7), (1, -1, .7), (-1, 1, .7), (-1, -1, .7)):
            total += k * shift(np.where(known, value, 0), y, x)
            count += k * shift(known.astype(np.float32), y, x)
        mean = total / np.maximum(count, 1e-6)
        new = ~known & (count > 0) & (body < mean)
        value, away, known = np.where(new, mean, value), np.where(new, i, away), known | new
    fade = np.clip(1 - (away - 4) / (reach - 4), 0, 1)
    return soften(np.where(known, value * fade * fade * (3 - 2 * fade), 0), SOFT * len(far))


def soften(a, sigma):
    n = int(3 * sigma) + 1
    k = np.exp(-.5 * (np.arange(-n, n + 1) / sigma) ** 2)
    for _ in range(2):
        a = np.pad(a, ((n, n), (0, 0)), 'edge')
        a = np.stack([np.convolve(c, k / k.sum(), 'valid') for c in a.T])
    return a


def main():
    armor = {name: (unit, S) for unit, (name, S) in portrait.ARMOR.items() if unit != 'howitzer'}
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*'); ap.add_argument('--res', type=int, default=192)
    ap.add_argument('--out', default=os.path.join(portrait.OUT, 'turn'))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    for name in a.names or [*(u for u in portrait.SHOTS if u != 'howitzer'), *armor]:
        S = armor[name][1] if name in armor else portrait.SHOTS[name]
        s = preview.reset()
        target, _, _ = portrait.soldier(name, S)
        m = spread(*measure(s, target, S, a.res * FINE))
        file = f'{a.out}/{armor[name][0]}-{name}.webp' if name in armor else f'{a.out}/{name}.webp'
        im = Image.fromarray(((m - FROM) / RANGE * 255).clip(0, 255).astype(np.float32), 'F').resize((m.shape[1] // FINE, a.res), Image.BOX)
        Image.fromarray(np.asarray(im).round().astype(np.uint8)).convert('RGB').save(file, quality=100, method=6)
        print('DONE', file, os.path.getsize(file), round(float(m.min()), 3), round(float(m.max()), 3))


if __name__ == '__main__':
    main()
