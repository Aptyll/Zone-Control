"""Pictures of things in the arena: its buildings, the crystals and the nuke."""
import importlib.util, math, os, sys
from scene import FLAME, HERE, finish, fire, lamp, lamps, sparks, spot, studio
import bpy
import numpy as np
from mathutils import Matrix, Vector
import kit, materials, portrait, preview

FORGE = os.path.join(HERE, '../forge/buildings')
sys.path.append(FORGE)  # for warhead.py

# at, width: in the units of the game, where a bunker is about 6 wide. shot: which of its slits somebody fires out of. inside: how
# bright the room behind its door is
PLACES = {
    'bunker': dict(shape='elite-close', inside=3, paint='#2f628f', at=(.1, 0, 1.2), width=6.9, az=-24, el=7, shot=-45, light=dict(rim=FLAME, front=.8), behind=dict(glow=(118, 84, 56), where=(.62, .28), lines='grid', seed=6)),
    'turret': dict(paint='#6a231d', at=(.30, -.1, 1.15), width=5.1, az=-36, el=12, behind=dict(glow=(72, 86, 108), where=(.40, .30), lines='grid', seed=15)),
    'radar': dict(shape='sensor', paint='#3d6e45', at=(.15, 0, 2.15), width=4.0, az=-26, el=6, light=dict(front=.45), behind=dict(glow=(70, 90, 100), where=(.60, .34), lines='target', seed=18)),
    'shield': dict(paint='#5c5688', at=(0, 0, .95), width=3.8, az=-28, el=14, behind=dict(glow=(78, 80, 112), where=(.5, .30), lines='hex', seed=19)),
    'watchtower': dict(paint='#a8803f', at=(0, 0, 2.95), width=4.9, az=-32, el=5, light=dict(rim=FLAME, near=1.8), behind=dict(glow=(120, 86, 54), where=(.38, .34), lines='grid', seed=20)),
}


def helper():
    """The console's pictures of buildings. The file has the same name as the one for the soldiers."""
    spec = importlib.util.spec_from_file_location('buildings', f'{FORGE}/portrait.py')
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def place(name, res, spp, shapes='/tmp/shapes'):
    """A building as the game builds it, in the worn steel of the console's pictures."""
    S = PLACES[name]
    buildings, at = helper(), Vector(S['at'])
    s = preview.reset()
    path = f"{shapes}/{S.get('shape', name)}.f32"
    buildings.model(s, path, S['width'], S['paint'])
    bpy.data.materials['building'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = S.get('inside', 1)
    studio(s, at, S, **S.get('light', {}))
    if 'shot' not in S:
        return finish(s, at, S, res, spp)
    # somebody inside fires out of the slit that looks this way
    corner, _, _, kind = buildings.load(path)
    way = math.radians(S['shot'])
    here = (kind == buildings.SLIT) & (np.cos(np.arctan2(corner[:, 1], corner[:, 0]) - way) > .96)
    slit, out = Vector(corner[here].mean(0)), Vector((math.cos(way), math.sin(way), 0))
    lamp(slit + out * .3, 110, (1, .62, .30), .3)
    im = finish(s, at, S, res, spp)
    a = spot(slit + out * .13)
    d = spot(slit + out) - a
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
    return dict(at=(0, 0, 1.47), width=1.34, az=-30, el=6, behind=dict(glow=(62, 88, 112), where=(.5, .36), lines='grid', seed=23))


def nuke(s):
    """The nuke of the console on its way down, in pale paint. Its nose points left, down and toward the viewer."""
    S = dict(at=(.02, .035, .06), width=1.7, az=-30, el=16, light=dict(rim=FLAME), behind=dict(glow=(124, 82, 52), where=(.64, .36), lines='target', seed=24))
    _, parts, *_ = portrait.made('warhead', engraved=0, paint='#b9b1a0', look={'white': dict(col='#6a1d17')})
    nose = sum((way * k for way, k in zip(portrait.seen(S['az'], S['el']), (-.62, -.62, .60))), Vector())
    for part in parts.values():
        part.matrix_world = nose.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return S


def thing(name, res, spp):
    s = preview.reset()
    S = THINGS[name](s)
    at = Vector(S['at'])
    if name == 'crystal':
        lamps(s)
    else:
        studio(s, at, S, **S['light'])
    return finish(s, at, S, res, spp, shade=name == 'crystal')


THINGS = {'crystal': crystal, 'nuke': nuke}
