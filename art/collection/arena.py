"""Pictures of things in the arena: its buildings, the crystals and the nuke."""
import importlib.util, math, os
from scene import CENTER, FLAME, HERE, SKY, finish, fire, lamp, lamps, sparks, spot
import bpy
import numpy as np
from mathutils import Matrix, Vector
import kit, materials, preview

# at, width: in the units of the game, where a bunker is about 6 wide
PLACES = {
    'bunker': dict(shape='elite', paint='#3f6688', at=(.1, 0, 1.2), width=6.9, az=-24, el=7, rim=FLAME, back=760, shot=-45, behind=dict(glow=(118, 84, 56), where=(.62, .28), lines='grid', seed=6)),
    'turret': dict(paint='#5a100e', at=(.30, -.1, 1.15), width=5.1, az=-36, el=12, rim=SKY, front=300, behind=dict(glow=(72, 86, 108), where=(.40, .30), lines='grid', seed=15)),
    'radar': dict(shape='sensor', paint='#56785c', at=(.15, 0, 2.15), width=4.0, az=-26, el=6, rim=SKY, behind=dict(glow=(70, 90, 100), where=(.60, .34), lines='target', seed=18)),
    'shield': dict(paint='#6d6299', at=(0, 0, .95), width=3.8, az=-28, el=14, rim=SKY, behind=dict(glow=(78, 80, 112), where=(.5, .30), lines='hex', seed=19)),
    'watchtower': dict(paint='#a8803f', at=(0, 0, 2.95), width=4.9, az=-32, el=5, rim=FLAME, behind=dict(glow=(120, 86, 54), where=(.38, .34), lines='grid', seed=20)),
}


SIZE = 2.6  # a building is about this much larger than a soldier


def helper():
    """art/forge/buildings/portrait.py, which has the same name as the one for the soldiers."""
    spec = importlib.util.spec_from_file_location('buildings', os.path.join(HERE, '../forge/buildings/portrait.py'))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def place(name, res, spp, shapes='/tmp/shapes'):
    """A building as the game builds it, with the paint and the wear of the soldiers."""
    S = PLACES[name]
    buildings = helper()
    s = preview.reset()
    path = f"{shapes}/{S.get('shape', name)}.f32"
    buildings.model(s, path, slit=.7)
    _, _, color, kind = buildings.load(path)
    me = bpy.data.objects['building'].data
    small = 1 / SIZE  # as large as a soldier, so that scratches and edges have the right size
    me.transform(Matrix.Translation(CENTER) @ Matrix.Scale(small, 4) @ Matrix.Translation(-Vector(S['at'])))
    for n in ('paint', 'white', 'metal', 'dark'):
        me.materials.append(materials.make(n, S['paint'], height=2.4, look=dict(col='#24262c') if n == 'dark' else None))
    at = me.attributes.new('bindpos', 'FLOAT_VECTOR', 'POINT')
    at.data.foreach_set('vector', np.array([v.co for v in me.vertices], np.float32).ravel())
    light = color[::3].max(1)
    for p, k, l in zip(me.polygons, kind[::3], light):
        if k == buildings.PAINT:
            p.material_index = 1
        elif k == buildings.PLAIN:
            p.material_index = 2 if l > .45 else 3 if l > .06 else 4
    lamps(s, rim=S['rim'], front=S.get('front', 560), back=S.get('back', 860))
    if 'shot' not in S:
        return finish(s, CENTER, {**S, 'width': S['width'] * small}, res, spp)
    # somebody inside fires out of the slit that looks this way
    far = np.array([(v.co - CENTER)[:] for v in me.vertices]) + np.array(S['at']) * small
    way = math.radians(S['shot'])
    here = (kind == buildings.SLIT) & (np.cos(np.arctan2(far[:, 1], far[:, 0]) - way) > .96)
    slit, out = Vector(far[here].mean(0)) - Vector(S['at']) * small + CENTER, Vector((math.cos(way), math.sin(way), 0))
    lamp(slit + out * .12, 16, (1, .62, .30))
    im = finish(s, CENTER, {**S, 'width': S['width'] * small}, res, spp)
    a = spot(slit + out * .05)
    d = spot(slit + out * .4) - a
    return sparks(fire(im, a, d, .24, .12, seed=9), a, 34, .26, toward=math.degrees(math.atan2(d[1], d[0])), open=110, seed=6)


def crystal(s):
    """The crystals that soldiers pick up, grown larger."""
    m = bpy.data.materials.new('crystal')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = materials.lin('#4c86ab')
    b.inputs['Roughness'].default_value = .10
    b.inputs['Transmission Weight'].default_value = .35
    b.inputs['Coat Weight'].default_value = .6
    b.inputs['Coat Roughness'].default_value = .04
    B = kit.Builder(['all'])
    for (out, fwd), high, r, lean, turn in (((0, 0), 1.02, .20, 4, 10), ((-.24, .10), .70, .15, 22, 200), ((.25, .06), .78, .155, 20, -25), ((-.08, .24), .50, .13, 24, 100), ((.17, .27), .40, .11, 30, 60), ((-.33, -.08), .44, .12, 34, 165)):
        ring = lambda z, k: [(k * r * math.cos(q), k * r * math.sin(q) * .86, z) for q in (math.radians(60 * i + 14) for i in range(6))]
        lean_to = Matrix.Rotation(math.radians(turn), 4, 'Z') @ Matrix.Rotation(math.radians(lean), 4, 'Y')
        at = Matrix.Translation((fwd, out, 1.0)) @ lean_to
        rings = [ring(-.2, .62), ring(high * .42, 1), ring(high * .70, .90), ring(high, .05)]
        B.loft('all', [[tuple(at @ Vector(p)) for p in r_] for r_ in rings], 'white', bevel=.007)
    ob = B.objects([m] * len(kit.MATS))['all']
    for p in ob.data.polygons:
        p.use_smooth = False
    return dict(at=(0, 0, 1.47), width=1.34, az=-30, el=6, rim=SKY, behind=dict(glow=(62, 88, 112), where=(.5, .36), lines='grid', seed=23))


def nuke(s):
    """A missile of our own, on its way up."""
    B = kit.Builder(['all'])
    r = .21
    B.lathe('all', [(-.02, r * .62), (.05, r * .80), (.16, r)], 'steel', n=20, bevel=.004)
    B.lathe('all', [(.16, r), (.92, r)], 'white', n=20, bevel=.004)
    B.lathe('all', [(.92, r), (.925, r * 1.03), (1.02, r * 1.03), (1.025, r)], 'dark', n=20, bevel=.003)
    B.lathe('all', [(1.025, r), (1.17, r * .93), (1.30, r * .77), (1.42, r * .52), (1.50, r * .24), (1.53, .004)], 'paint', n=20, bevel=0)
    B.lathe('all', [(.28, r), (.285, r * 1.025), (.36, r * 1.025), (.365, r)], 'paint', n=20, bevel=.003)
    B.lathe('all', [(.74, r), (.742, r * 1.012), (.756, r * 1.012), (.758, r)], 'dark', n=20)
    for i in range(4):
        turn = Matrix.Rotation(math.radians(90 * i + 20), 4, 'Z')
        fin = [(r * .9, .46), (r * 1.25, .36), (r * 2.15, -.02), (r * 2.15, -.16), (r * .9, .06)]
        B.loft('all', [[tuple(turn @ Vector((x, y, z))) for x, z in fin] for y in (-.016, .016)], 'metal', bevel=.006)

        def on(x, z, high):  # bent around the hull, between the fins
            q = math.radians(90 * i + 65) + x / r
            return (high * math.cos(q), high * math.sin(q), .57 + z)
        for k in range(3):
            fan = [(.032, a) for a in (-28, 0, 28)] + [(.10, a) for a in (28, 14, 0, -14, -28)]
            B.loft('all', [[on(d * math.sin(math.radians(a + 120 * k)), d * math.cos(math.radians(a + 120 * k)), h) for d, a in fan] for h in (r * .98, r * 1.012)], 'dark', bevel=0)
        B.loft('all', [[on(.018 * math.cos(a), .018 * math.sin(a), h) for a in (math.pi * j / 4 for j in range(8))] for h in (r * .98, r * 1.012)], 'dark', bevel=0)
    ob = B.objects([materials.make(n, '#641210', height=2.2, look=dict(col='#24262c') if n == 'dark' else None) for n in kit.MATS])['all']
    at = ob.data.attributes.new('bindpos', 'FLOAT_VECTOR', 'POINT')
    for i, v in enumerate(ob.data.vertices):
        at.data[i].vector = v.co + Vector((0, 0, .5))
    ob.matrix_world = Matrix.Translation(CENTER) @ Matrix.Rotation(math.radians(-32), 4, 'Z') @ Matrix.Rotation(math.radians(25), 4, 'X') @ Matrix.Rotation(math.radians(-14), 4, 'Y') @ Matrix.Translation((0, 0, -.74))
    return dict(at=(0, 0, 1.45), width=1.52, az=-32, el=6, rim=FLAME, front=300, behind=dict(glow=(124, 82, 52), where=(.36, .60), lines='target', seed=24))


THINGS = {'crystal': crystal, 'nuke': nuke}


def thing(name, res, spp):
    s = preview.reset()
    S = THINGS[name](s)
    lamps(s, rim=S['rim'], front=S.get('front', 520))
    return finish(s, Vector(S['at']), S, res, spp, shade=name == 'crystal')
