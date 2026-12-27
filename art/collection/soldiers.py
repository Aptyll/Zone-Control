"""Pictures of our soldiers: ready to fight, doing what they are best at, and pieces of their armor."""
import math
from scene import CENTER, FLAME, fire, finish, lamp, lens, sparks, spot, studio
import bpy
import numpy as np
from mathutils import Matrix, Vector
import kit, portrait, preview

# The models, their worn steel and their dark glass are those of the console portraits. Three things differ, because these pictures are
# smaller and their paint is not added in the browser: the steel is lighter, or it would be a dark patch, the seams are fainter, or a
# shield would look like a brick wall, and there is less varnish, or the lamp would wash out the paint.
STEEL = {'paint': dict(col='#b8b8b8'), 'paint2': dict(col='#9a9a9a'), 'metal': dict(col='#434c57')}
KNIGHT = {'paint': dict(col='#b8b8b8'), 'paint2': dict(col='#9a9a9a'), 'metal': dict(col='#727a85', rough=.34), 'white': dict(col='#8f8a7e')}
SEAMS, VARNISH = .5, (.15, .22)

# paint: a calm color for each soldier, so the pictures are easy to tell apart. clip, t: the moment of a movement. lift, head: see
# portrait.SHOTS. at: what the camera looks at, from the bone. light: see scene.studio. behind: see scene.background
SOLDIERS = {
    # everybody has these six from the start
    'trooper': dict(paint='#2f628f', clip='fire', t=.02, yaw=4, lift=.05, at=(.16, -.02, -.03), width=.88, az=-28, el=1,
                    light=dict(rim=(1, .72, .46)), behind=dict(glow=(128, 84, 54), where=(.66, .30), lines='grid', seed=3)),
    'raider': dict(paint='#7e1d16', clip='fire', t=.05, at=(.09, 0, -.06), width=1.0, az=-50, el=4,
                   light=dict(rim=(.62, .78, 1), front=.75, back=.65), behind=dict(glow=(66, 92, 118), where=(.40, .36), lines='chevron', seed=11)),
    'brute': dict(paint='#3d6e45', shell='metal', seams=.2, yaw=6, head=1.6, at=(.05, .13, -.10), width=1.5, az=-12, el=0,
                  light=dict(rim=(1, .78, .54)), behind=dict(glow=(112, 86, 58), where=(.5, .28), lines='hex', seed=5)),
    'sniper': dict(paint='#5a5296', clip='fire', t=.55, at=(.24, -.02, -.07), width=.96, az=-44, el=4,
                   light=dict(key=(.90, .94, 1), rim=(.66, .80, 1)), behind=dict(glow=(74, 84, 122), where=(.62, .30), lines='target', seed=21)),
    'howitzer': dict(paint='#a8803f', at=(.55, 0, 1.02), width=3.0, az=-24, el=3,
                     light=dict(rim=FLAME, front=.5, back=.4, near=.5), behind=dict(glow=(124, 86, 52), where=(.35, .30), lines='target', seed=9)),
    'builder': dict(paint='#2a7a84', yaw=-16, lift=.05, at=(.02, .0, -.06), width=1.0, az=-34, el=1,
                    light=dict(rim=(1, .80, .56)), behind=dict(glow=(104, 88, 62), where=(.40, .32), lines='grid', seed=17)),
    # in crates
    'blue-knight': dict(unit='knight', paint='#3f6f9c', yaw=-6, at=(.0, .0, .10), width=.96, az=-36, el=2,
                   light=dict(rim=(.74, .84, 1), front=.35, back=.7), behind=dict(glow=(84, 92, 104), where=(.60, .30), seed=2)),
    'covering-fire': dict(unit='trooper', paint='#6a231d', clip='fire', t=.02, lift=.05, at=(.46, .0, -.10), width=1.62, az=52, el=4,
                   light=dict(key=(.86, .92, 1), rim=(.62, .76, 1), front=.35, back=.7, near=.7), behind=dict(glow=(92, 66, 50), where=(.24, .42), lines='grid', seed=31)),
    'liftoff': dict(unit='raider', paint='#3a648f', clip='run', t=.06, at=(-.42, .0, -.06), width=1.86, az=-138, el=30, shade=False,
                    light=dict(rim=(.70, .82, 1), front=.45, near=.7), behind=dict(glow=(70, 84, 104), where=(.55, .36), lines='chevron', seed=12)),
    'shield-wall': dict(unit='brute', paint='#2f5878', shell='metal', seams=.2, head=1.6, at=(.2, .28, -.18), width=2.05, az=-4, el=3,
                        light=dict(rim=(1, .78, .54)), behind=dict(glow=(104, 80, 56), where=(.5, .2), lines='hex', seed=14)),
    'artillery': dict(unit='howitzer', deployed=True, paint='#7a4a36', at=(.9, 0, 1.6), width=4.5, az=-28, el=0,
                  light=dict(rim=(.72, .82, 1), front=.6, near=.4), behind=dict(glow=(76, 84, 96), where=(.62, .30), lines='target', seed=9)),
    'red-eye': dict(unit='sniper', paint='#23272e', wear={'metal': dict(col='#2f353d')}, clip='fire', t=.55, at=(.42, -.10, -.03), width=.86, az=-9, el=5,
                     light=dict(key=(.90, .94, 1), rim=(.66, .80, 1), front=.35, back=.45, near=.3), behind=dict(glow=(92, 58, 50), where=(.62, .34), lines='target', seed=22)),
    'sparks': dict(unit='builder', paint='#9c6a24', clip='fire', t=.3, lift=.05, at=(.28, .0, -.30), width=1.62, az=-58, el=8,
                    light=dict(rim=(.70, .82, 1), front=.7), behind=dict(glow=(70, 80, 92), where=(.35, .3), lines='grid', seed=17)),
}

# One part of a soldier alone, its helmet if nothing else is said. wear: what is different from STEEL
GEAR = {
    'ivory-helmet': dict(unit='trooper', paint='#d8d2c2', wear={'white': dict(col='#a8803f')}, at=(0, 0, .04), width=.62, az=-36, el=4, light=dict(front=.55, back=.5, near=.8)),
    'white-knight': dict(unit='knight', paint='#7b8794', wear={'paint': dict(metal=.8, rough=.28), 'metal': dict(col='#8f98a3', metal=.3)},
                         at=(-.02, 0, .13), width=.86, az=-42, el=4, light=dict(front=.6)),
    'black-knight': dict(unit='knight', paint='#2d3139', wear={'metal': dict(col='#454b55', metal=.75, rough=.32), 'white': dict(col='#560000', rough=.95)},
                         at=(-.02, 0, .13), width=.84, az=34, el=4, light=dict(rim=(1, .70, .58), front=.4, back=.2), behind=dict(glow=(98, 82, 64), seed=8)),
    'bulwark': dict(unit='brute', part='armFL', turn=-90, seams=0, paint='#7a160e', wear={'metal': dict(col='#a58545', metal=.85, rough=.32), 'paint2': dict(col='#2c2c2c', rough=.5), 'white': dict(col='#c8c3b5')},
                         at=(0, 0, -.13), width=1.58, az=-24, el=6, light=dict(rim=(1, .78, .52), near=.8), behind=dict(glow=(98, 78, 58), seed=12)),
}

LENSES = {'eye': ('head', (.257, -.055, .02)), 'scope': ('weapon', (.355, 0, .205))}  # of the Sniper


def stand(name, S):
    """Puts a soldier into the scene. Returns its bones in the world, its parts and its places for effects."""
    knight = name not in portrait.SHOTS
    look, own = dict(KNIGHT if knight else STEEL), S.get('wear', {})
    look = {m: {**look.get(m, {}), **own.get(m, {})} for m in {*look, *own}}
    U, obs, *_ = portrait.made(name, engraved=0 if knight else S.get('seams', SEAMS), paint=S['paint'], look=look, shell=S.get('shell', 'paint'), varnish=VARNISH)
    world = portrait.posed(U, obs, S)
    glass, dark = (kit.MATS.index(m) for m in ('glow', 'dark'))
    for b, ob in obs.items():
        if knight or b != 'head' and (name, b) != ('sniper', 'weapon'):  # a knight looks out of a black slit, and small lamps on a body would mirror as white dots
            ob.data.materials[glass] = ob.data.materials[dark]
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


def red_after(im, socket):
    return lens(lens(im, spot(socket['scope'].translation), .050), spot(socket['eye'].translation), .060)


def weld_before(s, obs, socket):
    lamp(socket['muzzle'] @ Vector((.05, 0, .06)), 30, (1, .70, .42))


def weld_after(im, socket):
    a = spot(socket['muzzle'].translation)
    im = fire(im, a, np.array((.6, .8)), .10, .07, seed=5, core=(1, .95, .86), edge=(1, .62, .30))
    return sparks(im, a, 80, .40, seed=8)


BEFORE = {'covering-fire': shot_before, 'liftoff': liftoff_before, 'shield-wall': wall_before, 'sparks': weld_before}
AFTER = {'covering-fire': shot_after, 'liftoff': liftoff_after, 'red-eye': red_after, 'sparks': weld_after}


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
    studio(s, at, S, **S['light'])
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
    at = obs[part].matrix_world.translation + Vector(S['at'])
    studio(s, at, S, **S.get('light', {}))
    S = {**S, 'behind': {**dict(glow=(70, 80, 94), where=(.5, .42), lines='ring', seed=2, reach=.6), **S.get('behind', {})}}
    return finish(s, at, S, res, spp, shade=False)
