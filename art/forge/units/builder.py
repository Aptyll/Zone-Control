"""Builder: the one engineer each player has. A round-shouldered hazard suit under a wide visor hood, a
fabricator pack with two folded crane arms, and a boxy welding tool. Moves with the Trooper's clips."""
import math
from mathutils import Matrix, Vector
from kit import trs, rot
import trooper
from trooper import limbs, base, ease, fall, foot

NAME = 'builder'
HEIGHT = 1.72
D = dict(trooper.D, gripL=(0.30, 0.01, -0.02))
STRIDE = 2.10


def model(B):
    B.girth = {'legU': 1.2, 'legL': 1.12, 'foot': 1.2, 'armU': 1.2, 'armF': 1.25}
    # ---- pelvis with a tool belt
    B.chunk('pelvis', [(-0.10, 0.20, 0.24, .05), (0.0, 0.29, 0.42, .07), (0.09, 0.28, 0.42, .06)], 'dark')
    B.chunk('pelvis', [(0.0, 0.35, 0.50, .10), (0.09, 0.35, 0.50, .10)], 'metal', bevel=.012)
    for s in (1, -1):
        for x in (-.10, .05):
            B.box('pelvis', (0.12, 0.09, 0.16), 'paint', at=(x, 0.275, -0.01), r=(-10, 0, 0), side=s, bevel=.014, taper=.92)

    # ---- torso: barrel chest
    B.chunk('torso', [(-0.02, .27, .38, .10), (.16, .32, .46, .12), (.36, .36, .56, .14), (.52, .30, .48, .14)], 'dark')
    B.chunk('torso', [(.10, .15, .34, .05), (.28, .20, .46, .07), (.46, .15, .42, .06)], B.shell, at=(.12, 0, 0), bevel=.016)
    if B.fine > 1:  # from close up: two painted plates, straps of a harness
        for s in (1, -1):
            B.chunk('torso', [(.30, .03, .135, .02), (.45, .03, .120, .02)], 'paint', at=(.205, .108, 0), r=(0, 12, 14), side=s, bevel=.012)
            B.strap('torso', [(34 * s, .54), (30 * s, .42), (24 * s, .28), (20 * s, .14)], .040, 'dark', lift=.016, thick=.012)
    B.box('torso', (.03, .20, .07), 'glow' if B.fine == 1 else 'dark', at=(.222, 0, .33), bevel=.008)
    # fabricator pack: a wide flat deck, the shape that reads from above
    B.chunk('torso', [(.08, .24, .50, .06), (.20, .34, .66, .08), (.50, .34, .66, .08), (.58, .28, .58, .08)], 'metal', at=(-.33, 0, 0), bevel=.016)
    B.chunk('torso', [(0, .26, .54, .06), (.05, .22, .50, .06)], 'paint', at=(-.33, 0, .575), bevel=.012)
    # the plus sign the Builder has always carried
    B.box('torso', (.19, .065, .02), 'white', at=(-.33, 0, .632), bevel=.004)
    B.box('torso', (.065, .19, .02), 'white', at=(-.33, 0, .633), bevel=.004)
    for s in (1, -1):
        # folded crane arm: post, boom reaching forward, claw
        B.lathe('torso', [(.40, .06), (.72, .055)], 'steel', at=(-.36, .33, 0), side=s, n=10)
        B.chunk('torso', [(0, .09, .09, .02), (.44, .06, .06, .015)], 'paint', axis='x', at=(-.38, .33, .74), r=(0, 4, 5), side=s, bevel=.01)
        B.lathe('torso', [(-.05, .06), (.05, .06)], 'metal', axis='y', at=(.07, .37, .71), side=s, n=10)
        for k in (-1, 1):
            B.box('torso', (.17, .025, .04), 'steel', at=(.16, .372 + k * .035, .66), r=(0, 28, k * 8), side=s, bevel=.006, detail=1)

    # ---- head: wide dome with a big visor
    B.lathe('head', [(-.08, .10), (.05, .12)], 'dark', n=10)
    B.lathe('head', [(-.02, .20), (.04, .235), (.12, .215), (.19, .15), (.225, .06)], 'paint', n=16, bevel=.004)
    B.lathe('head', [(.0, .262), (.03, .262)], 'metal', n=16)
    if B.fine == 1:
        B.chunk('head', [(-.075, .10, .20, .03), (.03, .12, .28, .04), (.10, .06, .24, .03)], 'dark', at=(.165, 0, 0), bevel=.012)
        B.box('head', (.02, .21, .05), 'glow', at=(.226, 0, .015), bevel=.006)
    else:  # from close by and below: the visor hangs under the brim, a breather under that, and three ribs run over the hard hat
        B.chunk('head', [(-.15, .09, .15, .03), (-.05, .12, .25, .04), (.03, .12, .28, .04)], 'dark', at=(.095, 0, 0), bevel=.012)
        B.facets('head', .226, (-52, -18, 18, 52), .004, -.088, at=(.012, 0, 0), sy=.92, lean=.040, rise=.024)
        B.chunk('head', [(-.040, .070, .13, .02), (-.012, .095, .19, .03), (.026, .090, .195, .03)], 'steel', at=(.150, 0, -.126), bevel=.008)
        for k in range(2):
            B.box('head', (.016, .090, .010), 'dark', at=(.194, 0, -.114 - k * .021), bevel=.002)
        for s in (1, -1):  # and cups over the ears, as on any loud building site
            B.lathe('head', [(.0, .070), (.030, .070), (.044, .058)], 'metal', axis='y', at=(.0, .175, -.064), side=s, n=18, bevel=.004)
            B.lathe('head', [(.040, .046), (.052, .040)], 'dark', axis='y', at=(.0, .175, -.064), side=s, n=18, bevel=.003)
        for y in (-.085, 0, .085):
            r = math.sqrt(.235 ** 2 - y ** 2)
            hoop = [(r * math.cos(a), .04 + (r - .045 + abs(y) * .1) * math.sin(a)) for a in (math.pi * k / 12 for k in range(13))]
            B.prism('head', [(x * 1.03, z + .012 * math.sin(math.pi * i / 12)) for i, (x, z) in enumerate(hoop)] + [(x * .9, z - .02) for x, z in reversed(hoop)], .030, 'metal', plane='xz', at=(0, y, 0), bevel=.007)
        for s in (1, -1):
            B.plate('head', (42, 138), (.050, .140), 'paint', side=s, cut=.16)
            B.studs('head', [(s * 48, .066), (s * 132, .066)])
        B.sticker('head', 58, .098, [(0, 0, .010, .036, 0), (0, 0, .036, .010, 0)], side=-1)
    B.lathe('head', [(0, .035), (.05, .035), (.06, .02)], 'glow', at=(-.02, 0, .22), n=10)

    # ---- shoulders: matching round caps
    for bone, s in (('padL', 1), ('padR', -1)):
        B.lathe(bone, [(-.10, .09), (0, .13), (.09, .10)], 'dark', n=12)
        B.arc(bone, .25, 6, 108, .38, .05, 'paint', at=(-.01, -.07, -.07), seg=6, bevel=.014, cham=.07, side=s)

    limbs(B)

    # ---- welding tool
    w = 'weapon'
    B.chunk(w, [(-.12, .13, .15, .03), (.10, .16, .19, .03), (.34, .15, .17, .03)], 'metal', axis='x', at=(0, 0, .06), bevel=.012)
    B.box(w, (.22, .165, .05), 'paint', at=(.12, 0, .15), bevel=.01)
    B.chunk(w, [(.34, .10, .11, .02), (.52, .06, .07, .015)], 'dark', axis='x', at=(0, 0, .06), bevel=.01)
    B.lathe(w, [(.50, .030), (.62, .018)], 'glow', axis='x', at=(0, 0, .06), n=8)
    B.chunk(w, [(-.10, .05, .05, .012), (.0, .06, .055, .012)], 'dark', at=(0, 0, -.02), r=(0, 14, 0), bevel=.008)


SOCKETS = {'muzzle': ('weapon', (.62, 0, .06)), 'eject': ('weapon', (.12, -.06, .06))}


def clip_fire(t):
    """Working: the tool is held out and trembles while it welds."""
    P = base(.75)
    j = math.sin(t * 61) * .5 + math.sin(t * 97) * .5
    P['weapon'] = Matrix.Translation(Vector((.04, 0, -.10 + .008 * j))) @ P['weapon'] @ rot(0, 16 + 1.4 * j, 0)
    P['torso'] = P['torso'] @ rot(0, 7, 0)
    return P


def clip_run(t):
    """A loaded trot: short bouncy steps, the big pack rocking from side to side."""
    return trooper.run(t, STRIDE, hip=.715, bob=.07, sway=.06, twist=12, hips=9, roll=11, pitch=(10, 11), lift=.22, y=.17, duty=.32)


def clip_death(t):
    """The pack wins: stumbles a step, pitches flat on its front, and the pack thumps down after it."""
    P = base(.3)
    hit = math.sin(min(1, t / .14) * math.pi) if t < .14 else 0
    f = fall(.10, .52, t)
    b = math.sin(max(0, min(1, (t - .52) / .16)) * math.pi)
    st = ease(.02, .26, t)
    P['pelvis'] = trs((.10 * hit + .46 * f, 0, .71 - .47 * f + .05 * b), (7 * f - 4 * b, 4 + 80 * f - 7 * b, -12 + 6 * f))
    P['torso'] = rot(0, 5 + 10 * hit - 2 * f + 4 * b, 5 - 6 * f)
    P['head'] = rot(6 * f, -4 + 10 * hit - 38 * f, 8 + 22 * f)
    pel = P['pelvis']
    for S, s, x0, dz in (('L', 1, .13 + .30 * st, -.64), ('R', -1, -.13, -.68)):
        g = foot(x0, s * .20, .12 + .08 * math.sin(st * math.pi) * (s > 0), 20 * f, s * 8)
        m = g.lerp(pel @ trs((-.04, s * (.16 + .08 * f), dz), (0, 20, s * 16)), ease(.16, .50, t))
        m.translation.z = max(m.translation.z, .12)
        P['foot' + S] = m
    P['weapon_world'] = True
    W0 = base(.3)['pelvis'] @ Matrix.Translation(Vector(D['torso'])) @ base(.3)['torso'] @ base(.3)['weapon']
    k = ease(.10, .48, t)
    m = W0.lerp(Matrix.Translation(Vector((.98, -.42, .05))) @ rot(90, 0, 40), k)
    m.translation.z = max(.05, m.translation.z + .22 * math.sin(k * math.pi))
    P['weapon'] = m
    if t > .08:
        k2 = ease(.08, .42, t)
        P['handL'] = Vector((.38, .20, .36)).lerp(Vector((.12, .52, .84 - .03 * b)), k2)
        P['handR'] = Vector((.24, -.24, .34)).lerp(Vector((.12, -.50, .88 - .03 * b)), k2)
    return P


CLIPS = {'idle': (trooper.clip_idle, 48, True), 'run': (clip_run, 24, True),
         'fire': (clip_fire, 24, False), 'death': (clip_death, 30, False)}
BIND = trooper.BIND
