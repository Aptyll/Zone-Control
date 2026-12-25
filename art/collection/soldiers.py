"""Pictures of our soldiers: ready to fight, doing what they are best at, and pieces of their armor."""
import importlib, math
from scene import CENTER, FLAME, fire, finish, lamp, lamps, lens, sparks, spot
import bpy
import numpy as np
from mathutils import Matrix, Vector
import kit, materials, portrait, preview, rig

# The metal is darker and smoother than in the game, so that edges catch the lamps behind.
WEAR = {
    'metal': dict(col='#8d96a1', metal=.72, rough=.30, wear=.3, grime=.38),
    'white': dict(col='#c8c3b5', wear=.35, grime=.45),
    'paint': dict(rough=.42, wear=.45, grime=.5),
    'dark': dict(col='#24262c'),
}

# paint: a calm color for each soldier, so the pictures are easy to tell apart. clip, t: the moment of a movement.
# at: what the camera looks at, from the bone. behind: see scene.background
SOLDIERS = {
    # everybody has these six from the start
    'trooper': dict(paint='#3f6688', clip='fire', t=.02, yaw=4, at=(.16, -.02, -.05), width=.98, az=-28, el=1,
                    light=dict(key=(1, .90, .78), rim=(1, .62, .34), back=760), behind=dict(glow=(128, 84, 54), where=(.66, .30), lines='grid', seed=3)),
    'raider': dict(paint='#641512', clip='fire', t=.05, at=(.09, 0, -.06), width=1.14, az=-62, el=4,
                   light=dict(rim=(.62, .78, 1), front=350), behind=dict(glow=(66, 92, 118), where=(.40, .36), lines='chevron', seed=11)),
    'brute': dict(paint='#56785c', yaw=6, at=(.05, .10, -.16), width=1.75, az=-12, el=0,
                  light=dict(key=(1, .92, .80), rim=(1, .70, .44), back=820), behind=dict(glow=(112, 86, 58), where=(.5, .28), lines='hex', seed=5)),
    'sniper': dict(paint='#6d6299', glow=.5, clip='fire', t=.55, at=(.24, -.02, -.07), width=1.06, az=-60, el=4,
                   light=dict(key=(.86, .92, 1), rim=(.66, .80, 1), front=420, back=980), behind=dict(glow=(74, 84, 122), where=(.62, .30), lines='target', seed=21)),
    'howitzer': dict(paint='#a8803f', at=(.55, 0, 1.02), width=3.0, az=-24, el=3,
                     light=dict(key=(1, .92, .82), rim=FLAME, size=2.4), behind=dict(glow=(124, 86, 52), where=(.35, .30), lines='target', seed=9)),
    'builder': dict(paint='#3f7f86', yaw=-16, at=(.02, .0, -.10), width=1.14, az=-34, el=1,
                    light=dict(key=(1, .92, .82), rim=(1, .74, .46), back=780), behind=dict(glow=(104, 88, 62), where=(.40, .32), lines='grid', seed=17)),
    # in crates
    'blue-knight': dict(unit='knight', paint='#3f6f9c', yaw=-6, at=(.0, .0, .10), width=.96, az=-36, el=2,
                   light=dict(rim=(.74, .84, 1)), behind=dict(glow=(84, 92, 104), where=(.60, .30), seed=2)),
    'covering-fire': dict(unit='trooper', paint='#7a3c36', clip='fire', t=.02, at=(.46, .0, -.10), width=1.62, az=52, el=4,
                   light=dict(key=(.80, .88, 1), rim=(.62, .76, 1), front=240, back=620, side=-1), behind=dict(glow=(92, 66, 50), where=(.24, .42), lines='grid', seed=31)),
    'liftoff': dict(unit='raider', paint='#4d6f92', clip='run', t=.06, at=(-.42, .0, -.06), width=1.86, az=-138, el=30, shade=False,
                    light=dict(rim=(.70, .82, 1), front=460, back=700), behind=dict(glow=(70, 84, 104), where=(.55, .36), lines='chevron', seed=12)),
    'shield-wall': dict(unit='brute', paint='#3f5f7a', at=(.2, .28, -.22), width=2.05, az=-4, el=3,
                        light=dict(key=(1, .92, .82), rim=(1, .70, .42), front=560), behind=dict(glow=(104, 80, 56), where=(.5, .2), lines='hex', seed=14)),
    'artillery': dict(unit='howitzer', deployed=True, paint='#7a4a36', at=(.9, 0, 1.6), width=4.5, az=-28, el=0,
                  light=dict(key=(1, .92, .82), rim=(.72, .82, 1), front=620, back=860, size=2.4), behind=dict(glow=(76, 84, 96), where=(.62, .30), lines='target', seed=9)),
    'red-eye': dict(unit='sniper', paint='#363c46', glow=.22, clip='fire', t=.55, at=(.42, -.10, -.03), width=.86, az=-9, el=5,
                     light=dict(key=(.90, .94, 1), rim=(.66, .80, 1), front=360, back=1000), behind=dict(glow=(92, 58, 50), where=(.62, .34), lines='target', seed=22)),
    'sparks': dict(unit='builder', paint='#a9762f', clip='fire', t=.3, at=(.28, .0, -.30), width=1.62, az=-58, el=8,
                    light=dict(key=(1, .92, .82), rim=(.70, .82, 1), front=300, back=700), behind=dict(glow=(70, 80, 92), where=(.35, .3), lines='grid', seed=17)),
}

# One part of a soldier alone, its helmet if nothing else is said. wear: what is different from WEAR
GEAR = {
    'ivory-helmet': dict(unit='trooper', paint='#d8d2c2', wear={'white': dict(col='#a8803f', wear=.3, grime=.4)}, at=(0, 0, .04), width=.62, az=-36, el=4),
    'white-knight': dict(unit='knight', paint='#7b8794', wear={'paint': dict(metal=.8, rough=.28, wear=.2, grime=.4)}, at=(-.02, 0, .13), width=.86, az=-42, el=4),
    'black-knight': dict(unit='knight', paint='#2d3139', wear={'metal': dict(col='#454b55', metal=.75, rough=.32, wear=.35, grime=.4), 'white': dict(col='#7c0000', rough=.95, wear=0, grime=.2)},
                         at=(-.02, 0, .13), width=.84, az=34, el=4, light=dict(key=(1, .80, .70), rim=(1, .62, .50), back=360), behind=dict(glow=(98, 82, 64), seed=8)),
    'bulwark': dict(unit='brute', part='armFL', turn=-90, paint='#7a3531', wear={'metal': dict(col='#a58545', metal=.85, rough=.32, wear=.2, grime=.45), 'paint2': dict(rough=.5, wear=.4)},
                         at=(0, 0, -.13), width=1.58, az=-24, el=6, light=dict(rim=(1, .78, .52)), behind=dict(glow=(98, 78, 58), seed=12)),
}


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


OWN = {}  # the materials of a unit's own, by unit
LENSES = {'eye': ('head', (.25, -.055, .02)), 'scope': ('weapon', (.35, 0, .205))}  # of the Sniper


def stand(name, S):
    """Puts a soldier into the scene. Returns its bones in the world, its parts and its places for effects."""
    U = importlib.import_module(name)
    own, new = OWN.setdefault(name, getattr(U, 'LOOK', {})), {**WEAR}
    for k, v in S.get('wear', {}).items():
        new[k] = {**new.get(k, {}), **v}
    U.LOOK = {k: {**own.get(k, {}), **new.get(k, {})} for k in {*own, *new}}
    U, obs, _, mats = preview.build(name, S['paint'])
    M = rig.solve(U.D, U.CLIPS[S.get('clip', 'idle')][0](S.get('t', 0)))
    W = Matrix.Rotation(math.radians(S.get('yaw', 0)), 4, 'Z')
    world = {b: W @ m for b, m in M.items()}
    for b, ob in obs.items():
        ob.matrix_world = world[b]
    if name != 'knight':  # its visor has edges that must stay sharp
        smooth(obs)
    for m in mats:
        if m.name.startswith('glow'):
            materials.CH[m.name]['bsdf'].node.inputs['Emission Strength'].default_value = S.get('glow', 1.1)
    return world, obs, {k: world[b] @ Matrix.Translation(p) for k, (b, p) in {**U.SOCKETS, **(LENSES if name == 'sniper' else {})}.items()}


# ---- what happens in the pictures of soldiers at work: before(...) adds to the scene, after(...) to the picture

def shot_before(s, obs, socket):
    lamp(socket['muzzle'] @ Vector((.10, .04, .05)), 34, (1, .60, .28))


def shot_after(im, socket):
    a = spot(socket['muzzle'].translation)
    d = spot(socket['muzzle'] @ Vector((.3, 0, 0))) - a
    im = fire(im, a, d, .30, .11)
    return sparks(im, a, 46, .30, toward=math.degrees(math.atan2(d[1], d[0])), open=120, seed=4)


def liftoff_before(s, obs, socket):
    for k in ('jetL', 'jetR'):
        lamp(socket[k] @ Vector((-.12, 0, 0)), 14, (1, .62, .32))


def liftoff_after(im, socket):
    for i, k in enumerate(('jetL', 'jetR')):
        a = spot(socket[k].translation)
        im = fire(im, a, spot(socket[k] @ Vector((-.4, 0, 0))) - a, .30, .075, seed=6 + i)
    return im


def wall_before(s, obs, socket):
    for side in (1.12, -1.10):  # one more on each side, a step behind
        for ob in obs.values():
            c = ob.copy()
            c.matrix_world = Matrix.Translation((-.55, side, 0)) @ ob.matrix_world
            s.collection.objects.link(c)


def lit(scope, eye):
    """Light in the two lenses of a Sniper, by how large they are in the picture."""
    def after(im, socket):
        im = lens(im, spot(socket['scope'].translation), scope)
        return lens(im, spot(socket['eye'].translation), eye)
    return after


def weld_before(s, obs, socket):
    lamp(socket['muzzle'] @ Vector((.05, 0, .06)), 30, (1, .70, .42))


def weld_after(im, socket):
    a = spot(socket['muzzle'].translation)
    im = fire(im, a, np.array((.6, .8)), .10, .07, seed=5, core=(1, .95, .86), edge=(1, .62, .30))
    return sparks(im, a, 80, .40, seed=8)


BEFORE = {'covering-fire': shot_before, 'liftoff': liftoff_before, 'shield-wall': wall_before, 'sparks': weld_before}
AFTER = {'covering-fire': shot_after, 'liftoff': liftoff_after, 'sniper': lit(.018, .020), 'red-eye': lit(.030, .038), 'sparks': weld_after}


def howitzer(s, S):
    portrait.howitzer(s, 0, S['paint'])
    if S.get('deployed'):
        for o in bpy.data.objects:
            if o.animation_data:
                for t in o.animation_data.nla_tracks:
                    t.mute = False
        s.frame_set(51)  # the end of the movement


def soldier(name, res, spp):
    S = SOLDIERS[name]
    s = preview.reset()
    unit = S.get('unit', name)
    if unit == 'howitzer':
        howitzer(s, S)
        at, socket = Vector(S['at']), None
    else:
        world, obs, socket = stand(unit, S)
        at = world['head'].translation + Vector(S['at'])
        if name in BEFORE:
            BEFORE[name](s, obs, socket)
    lamps(s, **S['light'])
    im = finish(s, at, S, res, spp, shade=S.get('shade', True))
    return AFTER[name](im, socket) if name in AFTER else im


def gear(name, res, spp):
    S = GEAR[name]
    s = preview.reset()
    world, obs, _ = stand(S['unit'], S)
    part = S.get('part', 'head')
    for b, ob in obs.items():
        ob.hide_render = b != part
    if 'turn' in S:  # held up toward the viewer instead of carried
        obs[part].matrix_world = Matrix.Translation(CENTER) @ Matrix.Rotation(math.radians(S['turn']), 4, 'Z')
    lamps(s, **{'back': 820, **S.get('light', {})})
    S = {**S, 'behind': {**dict(glow=(70, 80, 94), where=(.5, .42), lines='ring', seed=2, reach=.6), **S.get('behind', {})}}
    return finish(s, obs[part].matrix_world.translation + Vector(S['at']), S, res, spp, shade=False)
