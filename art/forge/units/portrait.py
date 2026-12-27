"""Portraits for the console: head and shoulders of each unit on a clear background, ready to be tinted in the browser.
python portrait.py [unit ...] [--res 384] [--spp 96] [--out folder]   (writes public/forge/units/portraits/<unit>.webp)
With --wear ivory,tiger or --wear all it renders the units in these skins instead (skins/<unit>-<skin>.webp), see wear.py.
With --large it renders those for the opening and the end of a match on a screen with many pixels, twice as large (large/<unit>.webp):
the standard look and each armor of its own. The browser makes the other skins out of these (src/ui/sharpen.ts).

The file holds two pictures side by side, each half as wide again as it is high: left the unit in neutral paint with
transparency, right how much each pixel takes the player color. What the paint only mirrors keeps the color of the lamp,
so highlights stay white.
"""
import argparse, importlib, math, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image
import closeup, materials, preview, rig, wear

OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/forge/units/portraits'))
# where the camera looks, relative to a bone, how much of the unit the picture shows from top to bottom, and from where; +x is forward.
# `head`: how much larger the head is than in the game. `lift`: how much higher it sits, or a collar hides the jaw. `fill`: times the light from the viewer's side
SHOTS = {
    'trooper': dict(clip='idle', t=.0, yaw=-2, bone='head', at=(.05, -.01, -.022), size=.62, az=-31, el=-7, lift=.06, fill=2.7),
    'raider': dict(clip='idle', t=.3, yaw=4, bone='head', at=(-.02, .03, -.13), size=.78, az=-38, el=-2),
    'brute': dict(clip='idle', t=.0, yaw=-3, bone='head', at=(.01, .08, -.165), size=1.05, az=-31, el=-9, head=1.9, fill=2.8),
    'sniper': dict(clip='fire', t=.6, yaw=-16, bone='head', at=(.14, -.03, -.13), size=.80, az=-40, el=0),
    'builder': dict(clip='idle', t=.0, yaw=-14, bone='head', at=(.03, -.01, -.08), size=.76, az=-34, el=-7, lift=.05, fill=1.8),
    'howitzer': dict(frame=0, at=(.21, .11, .60), size=3.6, az=-40, el=13),
}
# skins with armor of their own, by the unit that wears them. Their pale metal and plumes are too bright for a lamp this close
CALM = {'metal': dict(col='#4b535e', rough=.40), 'white': dict(col='#474439', rough=.50)}
ARMOR = {
    'trooper': ('knight', dict(clip='idle', t=.0, yaw=-2, bone='head', at=(-.05, .0, .0), size=.94, az=-36, el=-2)),
    'raider': ('hussar', dict(clip='idle', t=.3, yaw=4, bone='head', at=(-.05, .01, -.02), size=.92, az=-38, el=-1)),
    'brute': ('bastion', dict(clip='idle', t=.0, yaw=0, bone='head', at=(.0, .075, -.015), size=1.12, az=-34, el=-6, head=1.6, fill=1.3)),
    'sniper': ('lancer', dict(clip='fire', t=.6, yaw=-16, bone='head', at=(.10, -.02, -.06), size=.90, az=-40, el=1)),
    'howitzer': ('bombard', dict(frame=0, at=(.12, .01, .72), size=3.6, az=-42, el=19)),
}
# seen in the picture: how far to the right, up and toward the viewer a lamp hangs, and how large it is, in heights of the picture
EDGES = [
    dict(at=(3.0, 1.0, -2.2), size=(.7, 2.6), power=700, color=(.60, .77, 1)),    # a cool edge from behind on the right
    dict(at=(-2.6, 1.4, -2.6), size=(.6, 2.2), power=300, color=(.66, .80, 1)),   # and a thinner one on the left
    dict(at=(1.4, .6, 3.4), size=(.4, 3.0), power=30, color=(.74, .85, 1)),       # a narrow one from the viewer's side
]
WARM = (1, .93, .83)
# the hall's lamp hangs beside a face, so one half of it is lit and the other is not, but over a vehicle or a building. It is
# far enough away that the shoulder next to it does not turn white. `hall`: how much light comes from the hall itself, from the floor to the ceiling
FACE = dict(lamps=[dict(at=(-4.6, 3.5, .9), size=(1.3, 1.9), power=3950, color=WARM), *(dict(l, power=p) for l, p in zip(EDGES, (840, 360, 90)))], hall=[(.35, (.004, .005, .006)), (.55, (.010, .012, .016)), (1, (.05, .065, .09))])
WHOLE = dict(lamps=[dict(at=(-2.4, 3.0, .8), size=(1.5, 1.5), power=420, color=WARM), *EDGES], hall=[(.35, (.008, .010, .012)), (.55, (.020, .024, .032)), (1, (.08, .10, .14))])
# what of the hall shows in polished metal
MIRROR = [(.0, (.02, .024, .03)), (.40, (.03, .036, .046)), (.485, (.10, .12, .15)), (.505, (.62, .72, .84)), (.62, (.95, 1.05, 1.18)), (.85, (.30, .36, .45)), (1, (.16, .2, .26))]
LOOK, EXPOSURE = 'AgX - High Contrast', .35
WIDE = 1.5  # the pictures of units, as a share of their height
FINE = 3  # times the segments of the models in the game
STANDARD = {m: dict(look) for m, look in materials.SPEC.items()}
# painted plates over dark satin steel. What is worn comes from closeup.py, not from the game's materials
FINISH = {
    'paint': dict(col='#8f8f8f', rough=.50, wear=0, grime=.5), 'paint2': dict(col='#747474', rough=.52, wear=0, grime=.5),
    'metal': dict(col='#1c2127', metal=.30, rough=.56, wear=0), 'steel': dict(col='#5b6168', rough=.34), 'white': dict(col='#7d796f', rough=.45, wear=0),
    'dark': dict(col='#22252a'), 'heat': dict(col='#3a3d42'),
}
VARNISH = (.35, .22)  # how much clear coat lies on the paint, and how rough it is. More looks like a toy
DEEP = (.75, 1.5)  # how light the armor of a skin is here: its light in the game to this power, times that. The strong lamp would burn pale armor white and make black gray
# what visors, lenses and lamps show of the hall: a dark floor, a sharp horizon and a bright ceiling. By how far up they mirror, from straight down to straight up
PANE = [(.0, (.006, .010, .016)), (.20, (.009, .015, .023)), (.31, (.022, .036, .054)), (.335, (.86, .97, 1.10)), (.365, (.50, .60, .71)), (.415, (.11, .145, .19)), (.52, (.030, .042, .058)), (1, (.02, .03, .04))]
PANE_TINT = .5  # how much of the player color they take


def seen(az, el):
    """What is to the right, up and toward the viewer in a picture from this side."""
    az, el = math.radians(az), math.radians(el)
    near = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
    right = Vector((-math.sin(az), math.cos(az), 0))
    return right, near.cross(right), near


def face(S):
    """The lamps for this shot of a soldier."""
    *others, near = FACE['lamps']
    return dict(FACE, lamps=[*others, dict(near, power=near['power'] * S.get('fill', 1))])


def lights(s, target, size, az, el, light):
    """The lamps of a picture (FACE or WHOLE), hung relative to it, so everything is lit alike. `size`: how much the picture shows from top to bottom."""
    right, up, near = seen(az, el)
    for i, l in enumerate(light['lamps']):
        d = bpy.data.lights.new(f'lamp{i}', 'AREA')
        d.shape = 'RECTANGLE'
        d.energy, d.color, (d.size, d.size_y) = l['power'] * size ** 2, l['color'], (v * size for v in l['size'])
        o = bpy.data.objects.new(d.name, d)
        away = right * l['at'][0] + up * l['at'][1] + near * l['at'][2]
        o.location = Vector(target) + away * size
        o.rotation_euler = (-away).to_track_quat('-Z', 'Y').to_euler()
        s.collection.objects.link(o)
    hall(s, light['hall'])


def hall(s, stops):
    """What surrounds a subject: light by height, from the floor to the ceiling, and what of the hall its polished metal mirrors."""
    w = s.world = bpy.data.worlds.new('hall')
    w.use_nodes = True
    N, L = w.node_tree.nodes, w.node_tree.links
    at, split, height, ray, mix = (N.new(f'ShaderNode{n}') for n in ('TexCoord', 'SeparateXYZ', 'MapRange', 'LightPath', 'Mix'))
    height.inputs[1].default_value = -1
    mix.data_type = 'RGBA'
    L.new(at.outputs['Generated'], split.inputs[0])
    L.new(split.outputs[2], height.inputs[0])
    L.new(ray.outputs['Is Glossy Ray'], mix.inputs[0])
    for shown, side in ((stops, 6), (MIRROR, 7)):
        ramp = N.new('ShaderNodeValToRGB')
        gradient(ramp, shown)
        L.new(height.outputs[0], ramp.inputs[0])
        L.new(ramp.outputs[0], mix.inputs[side])
    L.new(mix.outputs[2], N['Background'].inputs[0])


def gradient(ramp, stops):
    e = ramp.color_ramp.elements
    while len(e) < len(stops):
        e.new(.5)
    for stop, (at, col) in zip(e, stops):
        stop.position, stop.color = at, (*(col if isinstance(col, tuple) else (col,) * 3), 1)


def glass(mats):
    """Turns what glows in the game into mirrors. They show the hall as if nothing stood in the way, or a brim would leave a visor in the dark."""
    for m in mats:
        if not m.name.startswith('glow'):
            continue
        b, N, L = materials.CH[m.name]['bsdf'].node, m.node_tree.nodes, m.node_tree.links
        for name, value in (('Base Color', materials.lin('#0b1016')), ('Metallic', 0), ('Specular IOR Level', .5), ('Roughness', .06), ('Emission Strength', 1)):
            for l in list(b.inputs[name].links):
                L.remove(l)
            b.inputs[name].default_value = value
        at, split, height, ramp = (N.new(f'ShaderNode{n}') for n in ('TexCoord', 'SeparateXYZ', 'MapRange', 'ValToRGB'))
        height.inputs[1].default_value = -1
        L.new(at.outputs['Reflection'], split.inputs[0])
        L.new(split.outputs[2], height.inputs[0])
        L.new(height.outputs[0], ramp.inputs[0])
        gradient(ramp, PANE)
        L.new(ramp.outputs[0], b.inputs['Emission Color'])


def matte(bsdf, tinted=False):
    """Leaves only what a surface scatters, without what it mirrors. `tinted`: metallic paint, which mirrors in its own color, keeps that."""
    for name in ('Metallic', 'Specular IOR Level', 'Coat Weight')[tinted:]:
        for l in list(bsdf.inputs[name].links):
            bsdf.id_data.links.remove(l)
        bsdf.inputs[name].default_value = 0


TANK = os.path.normpath(os.path.join(OUT, '../../siege-tank'))


def howitzer(s, frame, paint=None, finish=None, armor=None):
    """The Howitzer as the game ships it: its model at a moment of the deploy animation, with its baked maps.
    `paint` is a color for its painted plates; without it they stay neutral, to be tinted in the browser. `armor` is the name of another model."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f'{TANK}/{armor or "howitzer"}.glb')
    obs = [o for o in bpy.data.objects if o not in before]
    m = bpy.data.materials.new('tank')
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    bsdf, end = N['Principled BSDF'], N['Material Output']

    def tex(name, data):
        t = N.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(f'{TANK}/{armor + "_" if armor else ""}{name}.webp')
        t.image.alpha_mode = 'CHANNEL_PACKED'
        if data:
            t.image.colorspace_settings.name = 'Non-Color'
        return t
    color, orm, normal = tex('color', False), tex('orm', True), tex('normal', True)
    split, bump, base = N.new('ShaderNodeSeparateColor'), N.new('ShaderNodeNormalMap'), N.new('ShaderNodeHueSaturation')
    base.inputs['Saturation'].default_value = .35  # its tires are brown up close
    if armor:
        for name, (soft, steel) in dict(Saturation=(.35, 1.1), Value=(1, .55)).items():  # brass keeps its color, and pale steel is calmer
            k = N.new('ShaderNodeMapRange')
            k.inputs[2].default_value, k.inputs[3].default_value, k.inputs[4].default_value = .5, soft, steel
            L.new(split.outputs[2], k.inputs[0])
            L.new(k.outputs[0], base.inputs[name])
    L.new(color.outputs['Color'], base.inputs['Color'])
    L.new(base.outputs[0], bsdf.inputs['Base Color'])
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
    team = wear.howitzer(m, bsdf, base.outputs[0], split.outputs[2], split.outputs[1], mask.outputs[0], finish) if finish else mask.outputs[0]
    L.new(team, flat.inputs['Color'])
    if paint:
        coat = N.new('ShaderNodeMix')
        coat.data_type, coat.blend_type = 'RGBA', 'MULTIPLY'
        coat.inputs[7].default_value = materials.lin(paint)
        L.new(mask.outputs[0], coat.inputs[0])
        L.new(base.outputs[0], coat.inputs[6])
        L.new(coat.outputs[2], bsdf.inputs['Base Color'])
    for o in obs:
        if '__' in o.name:  # the coarser models for far away
            o.hide_render = True
        elif o.type == 'MESH':
            o.data.materials.clear()
            o.data.materials.append(m)
    s.frame_set(frame)
    return lambda: matte(bsdf, tinted=bool(finish)), lambda: L.new(flat.outputs[0], end.inputs['Surface'])


def grade(im):
    """Darkens toward the bottom, so the eye goes to the head and the crop does not end on a bright edge."""
    a = np.asarray(im).astype(np.float32)
    y = np.linspace(0, 1, im.height)[:, None, None]
    k = np.clip((y - .50) / .50, 0, 1)
    a[..., :3] *= 1 - .62 * k * k * (3 - 2 * k)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def shape(s, res, wide=WIDE):
    """The format of a picture, after its camera: `res` high, and what it gets wider, it shows more."""
    s.render.resolution_x, s.render.resolution_y = round(res * wide), res
    lens = s.camera.data
    angle, lens.sensor_fit = lens.angle, 'VERTICAL'
    lens.angle = angle


def sheet(s, to_matte, to_mask, res, spp, out, shade=grade, wide=WIDE, finish=None):
    """Renders the scene, then without what it mirrors, then its paint mask (red: paint, green: glass), and saves
    picture and mask side by side. The functions switch the materials over, and `shade` has the last word on the picture. `finish`: whose pattern is painted onto it."""
    s.render.film_transparent = True
    s.render.image_settings.color_mode = 'RGBA'
    shape(s, res, wide)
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
    mask = share(shoot('mask', min(32, spp)))
    team = np.maximum(mask[..., 0] * scattered.clip(0, 1), mask[..., 1] * PANE_TINT)
    team = Image.fromarray((team * 255).round().astype(np.uint8))
    if wear.PRINT:
        wear.only_print()
        look = wear.printed(look, share(shoot('print', min(32, spp))), finish)
    both = Image.new('RGBA', (look.width * 2, res))
    both.paste(shade(look) if shade else look, (0, 0))
    both.paste(Image.merge('RGBA', (team, team, team, Image.new('L', team.size, 255))), (look.width, 0))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    both.save(out, quality=92, method=6)
    print('DONE', out, os.path.getsize(out))


def deep(col):
    """The color of a skin for the light of these pictures."""
    c, (k, power) = materials.lin(col)[:3], DEEP
    light = wear.light(c)
    return wear.hexed([x * k * light ** (power - 1) for x in c])


OWN = {}  # the materials of a model's own, by model


def made(name, finish=None, engraved=1, paint='#ffffff', look={}, shell=None, varnish=VARNISH):
    """A model out of kit.py with the paint and metal that pictures need. In white paint it can be tinted in the browser. `look` changes
    materials for this picture alone, `shell` is what the body under the plates is made of. Returns its module, its parts and what
    switches its materials over."""
    for m, plain in STANDARD.items():
        materials.SPEC[m] = {**plain, **FINISH.get(m, {})}
    if finish:
        for m, dressed in wear.surfaces(finish, {m: dict(s) for m, s in materials.SPEC.items()}).items():
            materials.SPEC[m].update({**dressed, 'col': deep(dressed['col'])} if 'col' in dressed else dressed)
    U = importlib.import_module(name)
    own, calm = OWN.setdefault(name, getattr(U, 'LOOK', {})), CALM if name in (armor for armor, _ in ARMOR.values()) else {}
    U.LOOK = {m: {**own.get(m, {}), **(calm.get(m, {}) if m in own else {}), **look.get(m, {})} for m in {*own, *look}}
    # a skin is there to be seen, so it covers the body under the plates as well
    U, obs, bind, mats = preview.build(name, paint, fine=FINE, shell=shell or ('paint' if finish else 'metal'))
    wear.turns(obs, bind)
    if finish:
        wear.soldier(mats, finish)
    closeup.used(mats, engraved=engraved, patterned=lambda m: bool(finish and wear.pattern(finish, m)))
    glass(mats)
    for m in mats:
        if m.name.startswith('paint'):
            b = materials.CH[m.name]['bsdf'].node
            b.inputs['Coat Weight'].default_value, b.inputs['Coat Roughness'].default_value = varnish
    tinted = lambda m: bool(finish) and m.name.split('.')[0] in wear.PAINT
    return U, obs, lambda: [matte(materials.CH[m.name]['bsdf'].node, tinted(m)) for m in mats], lambda: materials.route(mats, 'mask')


def posed(U, obs, S):
    """Puts a unit into a moment of one of its clips. Returns where its bones are in the world."""
    W = Matrix.Rotation(math.radians(S.get('yaw', 0)), 4, 'Z')
    world = {b: W @ m for b, m in rig.solve(U.D, U.CLIPS[S.get('clip', 'idle')][0](S.get('t', 0))).items()}
    for b, ob in obs.items():
        ob.matrix_world = world[b] @ (Matrix.Translation((0, 0, S.get('lift', 0))) @ Matrix.Scale(S.get('head', 1), 4) if b == 'head' else Matrix())
    return world


def soldier(name, S, finish=None):
    """A unit as its portrait shows it. Returns where the picture looks and what switches its materials over."""
    U, obs, to_matte, to_mask = made(name, finish, engraved=name in SHOTS)
    world = posed(U, obs, S)
    return world[S['bone']].translation + Vector(S['at']) + Vector((0, 0, .06)), to_matte, to_mask


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('units', nargs='*'); ap.add_argument('--res', type=int, default=384)
    ap.add_argument('--spp', type=int, default=96); ap.add_argument('--out', default=OUT)
    ap.add_argument('--wear', default=''); ap.add_argument('--missing', action='store_true'); ap.add_argument('--large', action='store_true')
    a = ap.parse_args()
    units, skins = a.units or list(SHOTS), a.wear.split(',') if a.wear else []
    finishes = wear.table()['finishes'] if skins else {}
    if a.large:  # nobody meets a Builder there
        jobs = [(unit, unit, SHOTS[unit], None, f'large/{unit}.webp') for unit in units if unit in ARMOR]
        jobs += [(unit, *ARMOR[unit], None, f'large/{unit}-{ARMOR[unit][0]}.webp') for unit in units if unit in ARMOR]
        a.res *= 2
    elif not skins:
        jobs = [(unit, unit, SHOTS[unit], None, f'{unit}.webp') for unit in units]
    else:
        jobs = [(unit, unit, SHOTS[unit], f, f'skins/{unit}-{name}.webp') for name, f in finishes.items() if name in skins or skins == ['all'] for unit in units]
        jobs = [(unit, *ARMOR[unit], None, f'skins/{unit}-{ARMOR[unit][0]}.webp') for unit in units if unit in ARMOR and (ARMOR[unit][0] in skins or skins == ['all'])] + jobs
    for unit, model, S, finish, file in jobs:
        if a.missing and os.path.exists(f'{a.out}/{file}'):
            continue
        s = preview.reset()
        wear.PRINT.clear()
        s.view_settings.look, s.view_settings.exposure = LOOK, EXPOSURE
        if unit == 'howitzer':
            target, (to_matte, to_mask) = Vector(S['at']), howitzer(s, S['frame'], finish=finish, armor=None if model == unit else model)
        else:
            target, to_matte, to_mask = soldier(model, S, finish)
        lights(s, target, S['size'], S['az'], S['el'], WHOLE if unit == 'howitzer' else face(S))
        preview.VIEWS['portrait'] = (S['az'], S['el'])
        preview.camera(s, 'portrait', target, S['size'])
        sheet(s, to_matte, to_mask, a.res, a.spp, f'{a.out}/{file}', finish=finish)


if __name__ == '__main__':
    main()
