"""Profile pictures. python pictures.py [name ...] [--res 320] [--spp 96] [--out folder]
Writes public/forge/pictures/<name>.webp. Without names it makes all of them. Buildings need their shapes first:
npx tsx tools/building-shapes.ts /tmp/shapes

Every picture is a subject lit by the same studio lamps in front of a dark plate with thin inlaid lines, like the
arena floor. It is a full square, but the game cuts the corners off, so keep the subject away from them. It has to
read at 24 pixels: one big shape, seen from close by, lighter than the plate behind it.
"""
import argparse, importlib.util, math, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../forge/units'))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image, ImageDraw, ImageFilter
import animals, kit, materials, portrait, preview, rig

OUT = os.path.normpath(os.path.join(HERE, '../../public/forge/pictures'))

# paint: a calm color per soldier, so six starting pictures are easy to tell apart. back: the lines behind it, which are
# those of the floor tile that makes this soldier.
SOLDIERS = {
    'trooper': dict(paint='#5d8fbd', back='grid', clip='idle', t=.0, yaw=-10, bone='head', at=(.02, .0, -.05), width=.74, az=-34, el=6),
    'raider': dict(paint='#c0625f', back='chevron', clip='idle', t=.3, yaw=4, bone='head', at=(-.10, .0, -.02), width=.80, az=-40, el=8),
    'brute': dict(paint='#6fa07a', back='hex', clip='idle', t=.0, yaw=-6, bone='head', at=(-.02, .05, -.12), width=1.28, az=-24, el=5),
    'sniper': dict(paint='#8b7bb8', back='target', clip='fire', t=.6, yaw=-20, bone='head', at=(.10, -.02, -.06), width=.82, az=-42, el=4),
    'howitzer': dict(paint='#c79a50', back='target', frame=0, at=(.35, 0, 1.06), width=3.0, az=-36, el=12, size=2.4),
    'builder': dict(paint='#58a0a6', back='grid', clip='idle', t=.0, yaw=-8, bone='head', at=(.0, .0, -.06), width=.90, az=-30, el=7),
}
# buildings of the arena. at, width: in the units of the game, where a bunker is about 6 wide
PLACES = {
    'bunker': dict(paint='#5d8fbd', at=(.1, 0, 1.0), width=6.3, az=-24, el=30),
    'turret': dict(paint='#c0625f', at=(.35, -.1, 1.1), width=5.0, az=-34, el=16),
    'radar': dict(shape='sensor', paint='#6fa07a', at=(.15, 0, 2.15), width=4.1, az=-26, el=10),
    'shield': dict(paint='#8b7bb8', at=(0, 0, .9), width=3.9, az=-28, el=22),
    'watchtower': dict(paint='#c79a50', at=(0, 0, 2.75), width=5.6, az=-32, el=12),
}
PLATE = ((38, 43, 51), (24, 28, 34))  # top left to bottom right
LINE = (66, 75, 87)


def plate(back, res):
    """The dark plate behind the subject, drawn large and scaled down so its lines are smooth."""
    n = res * 3
    y, x = np.mgrid[0:n, 0:n] / n
    k = ((x + y) / 2)[..., None]
    a = np.array(PLATE[0]) * (1 - k) + np.array(PLATE[1]) * k
    im = Image.fromarray(a.astype(np.uint8))
    d = ImageDraw.Draw(im)
    w = round(n * .009)
    if back == 'grid':
        for i in range(1, 5):
            d.line([(n * i / 5, 0), (n * i / 5, n)], LINE, w)
            d.line([(0, n * i / 5), (n, n * i / 5)], LINE, w)
    elif back == 'chevron':
        for i in range(-2, 5):
            o = n * i * .28
            d.line([(-n * .1, o + n * .5), (n * .5, o), (n * 1.1, o + n * .5)], LINE, w, joint='curve')
    elif back == 'hex':
        r = n * .20
        for row in range(-1, 6):
            for col in range(-1, 5):
                cx, cy = (col + (row % 2) / 2) * r * math.sqrt(3), row * r * 1.5
                p = [(cx + r * math.sin(math.radians(q)), cy + r * math.cos(math.radians(q))) for q in range(0, 361, 60)]
                d.line(p, LINE, w)
    elif back == 'ring':
        for r in (.27, .41, .55, .69):
            d.line([(n * (.5 + r * math.cos(q)), n * (.5 + r * math.sin(q))) for q in (math.radians(22.5 + 45 * i) for i in range(10))], LINE, w, joint='curve')
    elif back == 'target':
        for r in (.20, .34, .48, .62):
            d.ellipse([n * (.5 - r), n * (.46 - r), n * (.5 + r), n * (.46 + r)], outline=LINE, width=w)
        d.line([(n * .5, 0), (n * .5, n)], LINE, w)
        d.line([(0, n * .46), (n, n * .46)], LINE, w)
    # a soft light behind the head, so dark parts of the subject keep their outline
    r = np.hypot(x - .52, y - .42)[..., None]
    a = np.asarray(im).astype(np.float32) * (1.28 - .62 * np.clip(r / .75, 0, 1))
    return Image.fromarray(a.clip(0, 255).astype(np.uint8)).resize((res, res), Image.LANCZOS)


def shoot(s, res, spp):
    s.render.film_transparent = True
    s.render.image_settings.color_mode = 'RGBA'
    s.cycles.samples = spp
    s.render.resolution_x = s.render.resolution_y = res
    f = os.path.join(tempfile.mkdtemp(), 'look.png')
    s.render.filepath = f
    bpy.ops.render.render(write_still=True)
    return Image.open(f).convert('RGBA')


def smooth(obs):
    """The game models are faceted to save triangles; up close, round parts are shaded round."""
    for ob in obs.values():
        if 'custom_normal' in ob.data.attributes:
            ob.data.attributes.remove(ob.data.attributes['custom_normal'])
        for m in [m for m in ob.modifiers if m.type in ('WEIGHTED_NORMAL', 'NODES')]:
            ob.modifiers.remove(m)
        ob.data.set_sharp_from_angle(angle=math.radians(38))
        for p in ob.data.polygons:
            p.use_smooth = True


def soldier(name, res, spp):
    S = SOLDIERS[name]
    s = preview.reset()
    materials.SPEC['dark']['col'] = '#2b2e34'
    if name == 'howitzer':
        portrait.howitzer(s, S['frame'], S['paint'])
        target = Vector(S['at'])
    else:
        U, obs, bind, mats = preview.build(name, S['paint'])
        M = rig.solve(U.D, U.CLIPS[S['clip']][0](S['t']))
        W = Matrix.Rotation(math.radians(S['yaw']), 4, 'Z')
        for b, ob in obs.items():
            ob.matrix_world = W @ M[b]
        smooth(obs)
        for m in mats:
            b = materials.CH[m.name]['bsdf'].node
            if m.name.startswith('glow'):
                b.inputs['Emission Strength'].default_value = .9
        target = (W @ M[S['bone']]).translation + Vector(S['at']) + Vector((0, 0, .06))
    portrait.lights(s, S.get('size', 1))
    preview.VIEWS['picture'] = (S['az'], S['el'])
    preview.camera(s, 'picture', target, S['width'])
    look = portrait.grade(shoot(s, res, spp))
    im = plate(S['back'], res)
    im.paste(look, (0, 0), look)
    return im


def animal(name, res, spp, az=-32, el=6):
    A = animals.HEADS[name]
    s = preview.reset()
    materials.SPEC['dark']['col'] = '#2b2e34'
    materials.SPEC['heat'].update(col=A.get('accent', '#c79a4a'), metal=.35, rough=.45)
    mats = [materials.make(n, A['paint'], A.get('eye', '#ffd9a0'), height=1.9) for n in kit.MATS]
    H = A['make']()
    for ob in H.B.objects(mats).values():
        at = ob.data.attributes.new('bindpos', 'FLOAT_VECTOR', 'POINT')
        for i, v in enumerate(ob.data.vertices):
            at.data[i].vector = v.co
    for m in mats:
        if m.name.startswith('glow'):
            materials.CH[m.name]['bsdf'].node.inputs['Emission Strength'].default_value = .9
    portrait.lights(s, 1)
    preview.VIEWS['picture'] = (A.get('az', az), A.get('el', el))
    out, up, fwd = A.get('at', (0, .08, .1))
    preview.camera(s, 'picture', Vector((fwd, out, up)) * animals.SIZE + Vector((0, 0, animals.CENTER)), A.get('width', .92))
    look = portrait.grade(shoot(s, res, spp))
    im = plate('ring', res)
    im.paste(look, (0, 0), look)
    return im


def place(name, res, spp, shapes='/tmp/shapes'):
    S = PLACES[name]
    spec = importlib.util.spec_from_file_location('buildings', os.path.join(HERE, '../forge/buildings/portrait.py'))
    buildings = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(buildings)
    s = preview.reset()
    buildings.model(s, f"{shapes}/{S.get('shape', name)}.f32")
    me = bpy.data.objects['building'].data
    team, look = (me.color_attributes[n].data for n in ('team', 'look'))
    coat = [c * 1.35 for c in materials.lin(S['paint'])[:3]]
    for t, l in zip(team, look):
        if t.color[0] > .5 and l.color[0] > 0:
            l.color = (*coat, 1)
    portrait.lights(s, buildings.SIZE)
    preview.VIEWS['picture'] = (S['az'], S['el'])
    preview.camera(s, 'picture', Vector(S['at']), S['width'])
    look = portrait.grade(shoot(s, res, spp))
    im = plate('grid', res)
    im.paste(look, (0, 0), look)
    return im


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*'); ap.add_argument('--res', type=int, default=320)
    ap.add_argument('--spp', type=int, default=96); ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    for name in a.names or [*SOLDIERS, *animals.HEADS, *PLACES]:
        f = f'{a.out}/{name}.webp'
        make = soldier if name in SOLDIERS else animal if name in animals.HEADS else place
        make(name, a.res, a.spp).save(f, quality=90, method=6)
        print('DONE', f, os.path.getsize(f))


main()
