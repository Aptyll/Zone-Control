"""Sniper: a lean long-range shooter. From above it is a kite: a pointed cowl in front, a mantle that
narrows to a tail behind, and a rifle longer than the body is tall. Moves with the Trooper's clips."""
import math
from mathutils import Matrix, Vector
from kit import trs, rot
import trooper
from trooper import limbs, base, ease, foot

NAME = 'sniper'
HEIGHT = 1.72
D = dict(trooper.D, shoulder=(-0.01, 0.35, 0.44), gripL=(0.50, 0.01, -0.02))
STRIDE = trooper.STRIDE


def model(B):
    B.girth = {'legU': .98, 'legL': .92, 'foot': 1.0, 'armU': 1.0, 'armF': .98}
    # ---- pelvis
    B.chunk('pelvis', [(-0.10, 0.18, 0.22, .05), (0.0, 0.25, 0.35, .07), (0.09, 0.24, 0.34, .06)], 'dark')
    B.chunk('pelvis', [(0.02, 0.29, 0.40, .08), (0.09, 0.29, 0.40, .08)], 'metal', bevel=.012)
    B.chunk('pelvis', [(-0.20, 0.04, 0.09, .02), (-0.02, 0.08, 0.17, .03), (0.05, 0.07, 0.17, .03)], 'paint', at=(0.14, 0, 0), bevel=.012)
    for s in (1, -1):
        B.box('pelvis', (0.15, 0.08, 0.20), 'metal', at=(-0.03, 0.225, -0.03), r=(-10, 0, 0), side=s, bevel=.014, taper=.9)

    # ---- torso
    B.chunk('torso', [(-0.02, .22, .31, .08), (.16, .24, .35, .09), (.34, .29, .47, .10), (.50, .25, .40, .10)], 'dark')
    B.chunk('torso', [(.02, .10, .28, .04), (.13, .12, .31, .045)], 'metal', at=(.10, 0, 0), r=(0, 8, 0), bevel=.01)
    for s in (1, -1):
        rings = []
        for z, xf, yw, xs in ((.16, .16, .17, .11), (.27, .235, .23, .14), (.40, .25, .265, .12), (.50, .18, .23, .05)):
            rings.append([(xf, .010, z), (xf - .03, yw * .62, z), (xs, yw, z), (xs - .10, yw + .005, z), (xs - .10, .010, z)])
        B.loft('torso', rings, 'paint', side=s, bevel=.014)
    B.box('torso', (.05, .03, .24), 'metal', at=(.235, 0, .335), r=(0, 6, 0), bevel=.008)
    # mantle: overlapping plates that narrow to a tail, the outline the Sniper is known by
    B.loft('torso', [
        [(.16, .0, .60), (.10, .30, .565), (-.10, .42, .50), (-.22, .30, .54), (-.24, .0, .60), (-.22, -.30, .54), (-.10, -.42, .50), (.10, -.30, .565)],
        [(.14, .0, .64), (.09, .26, .61), (-.09, .36, .55), (-.20, .26, .59), (-.22, .0, .65), (-.20, -.26, .59), (-.09, -.36, .55), (.09, -.26, .61)]], 'paint', bevel=.014)
    B.prism('torso', [(-.10, .36), (-.44, .21), (-.44, -.21), (-.10, -.36)], .035, 'paint', at=(0, 0, .52), r=(0, -24, 0), bevel=.01)
    B.prism('torso', [(-.36, .24), (-.70, .11), (-.70, -.11), (-.36, -.24)], .032, 'metal', at=(-.02, 0, .50), r=(0, -34, 0), bevel=.01)
    B.prism('torso', [(-.62, .125), (-.94, .012), (-.94, -.012), (-.62, -.125)], .03, 'paint', at=(-.05, 0, .50), r=(0, -40, 0), bevel=.008)
    B.chunk('torso', [(.10, .11, .24, .04), (.22, .15, .28, .05), (.46, .14, .28, .05)], 'metal', at=(-.20, 0, 0), bevel=.014)
    # cooling cell on the back, the one light on the body
    B.box('torso', (.12, .05, .02), 'glow', at=(-.30, 0, .555), r=(0, -24, 0), bevel=.004)

    # ---- head: pointed cowl over a single lens
    rings = []
    n = 14 if B.lod == 0 else 8
    for z, f, b, w in ((-.02, .16, .20, .165), (.06, .20, .24, .172), (.14, .185, .22, .150), (.21, .12, .17, .105), (.245, .04, .08, .045)):
        ring = []
        for i in range(n):
            a = 2 * math.pi * (i + .5) / n
            cx, sy = math.cos(a), math.sin(a)
            point = 1 + .30 * max(0, cx) ** 6  # drawn to a beak in front
            ring.append(((f if cx > 0 else b) * cx * point, w * sy, z))
        rings.append(ring)
    B.loft('head', rings, 'paint', bevel=.006)
    B.prism('head', [(.24, .04), (.14, .20), (-.02, .268), (-.20, .20), (-.28, .06), (-.20, .08), (-.14, .165), (-.02, .215), (.09, .165), (.17, .05)], .036, 'metal', plane='xz', bevel=.008)
    B.chunk('head', [(-.10, .15, .16, .05), (-.02, .24, .22, .07), (.05, .26, .24, .07)], 'dark', at=(.02, 0, 0), bevel=.01)
    B.lathe('head', [(0, .058), (.07, .058), (.085, .044)], 'metal', axis='x', at=(.15, -.055, .02), n=12)
    B.lathe('head', [(0, .036), (.012, .034)], 'glow', axis='x', at=(.235, -.055, .02), n=10)
    B.box('head', (.10, .10, .03), 'metal', at=(.12, .05, .0), bevel=.008)
    B.lathe('head', [(0, .012), (.26, .006)], 'steel', at=(-.10, .165, .06), r=(0, -16, 0), n=6, detail=1)

    # ---- shoulders: small, so the mantle and the rifle carry the outline
    for bone, s in (('padL', 1), ('padR', -1)):
        B.lathe(bone, [(-.10, .07), (0, .105), (.08, .085)], 'dark', n=12)
        B.arc(bone, .20, 10, 92, .30, .04, 'paint2', at=(-.01, -.06, -.06), seg=5, bevel=.012, cham=.05, side=s)

    limbs(B)

    # ---- rail rifle: origin at the pistol grip, barrel along +X
    w = 'weapon'
    B.chunk(w, [(-.12, .06, .11, .02), (.05, .075, .14, .02), (.36, .075, .12, .02), (.46, .06, .09, .02)], 'metal', axis='x', at=(0, 0, .045), bevel=.01)
    B.chunk(w, [(-.46, .05, .15, .02, 0, -.03), (-.38, .055, .14, .02, 0, -.02), (-.12, .045, .07, .02, 0, .005)], 'dark', axis='x', at=(0, 0, .05), bevel=.01)
    B.box(w, (.20, .062, .045), 'paint', at=(-.26, 0, .125), bevel=.008)
    for s in (1, -1):
        B.chunk(w, [(.38, .022, .07, .008), (1.30, .022, .05, .008)], 'metal', axis='x', at=(0, .036, .075), side=s, bevel=.006)
    B.lathe(w, [(.40, .020), (1.42, .018)], 'steel', axis='x', at=(0, 0, .075), n=8)
    for k in range(5):
        B.box(w, (.045, .105, .085), 'metal', at=(.56 + k * .17, 0, .075), bevel=.008)
    B.box(w, (.10, .115, .10), 'paint', at=(1.36, 0, .075), bevel=.012)
    B.chunk(w, [(-.10, .05, .05, .012), (.0, .06, .055, .012)], 'dark', at=(0, 0, -.02), r=(0, 14, 0), bevel=.008)
    B.chunk(w, [(-.13, .09, .05, .012), (0, .10, .055, .012)], 'metal', at=(.18, 0, -.01), bevel=.008)
    B.lathe(w, [(-.13, .040), (-.09, .046), (.12, .034), (.20, .048), (.24, .048)], 'dark', axis='x', at=(.10, 0, .205), n=12)
    B.lathe(w, [(0, .034), (.01, .03)], 'glow', axis='x', at=(.335, 0, .205), n=10, detail=1)
    B.box(w, (.05, .03, .06), 'metal', at=(.12, 0, .15), bevel=.006)
    for s in (1, -1):
        B.box(w, (.30, .018, .022), 'steel', at=(.74, .045, .02), r=(0, 4, 0), side=s, bevel=.004, detail=1)


SOCKETS = {'muzzle': ('weapon', (1.46, 0, .075)), 'eject': ('weapon', (.12, -.06, .06))}


# --------------------------------------------------------------------------- animation
def carry(P):
    """The long barrel rides higher across the body than a carbine, so it clears the knees."""
    P['weapon'] = Matrix.Translation(Vector((-.06, .02, .06))) @ P['weapon'] @ rot(0, -10, 0)
    return P


def clip_fire(t):
    """One heavy shot: hard kick, slow return, matching the long cooldown."""
    P = base(1.0)
    k = min(1, t / .04) * math.exp(-max(0, t - .04) * 5.5)
    P['pelvis'] = trs((-.05 * k, 0, -.06 - .01 * k)) @ P['pelvis']
    P['weapon'] = Matrix.Translation(Vector((-.13 * k, 0, .035 * k))) @ P['weapon'] @ rot(0, -9 * k, 2 * k)
    P['torso'] = P['torso'] @ rot(0, -9 * k, -8 * k)
    P['head'] = P['head'] @ rot(0, 7 * k, 7 * k)
    P['footL'] = foot(.24, .20, .12, 0, 8)
    P['footR'] = foot(-.26, -.21, .12, 0, -24)
    return P


CLIPS = {'idle': (lambda t: carry(trooper.clip_idle(t)), 48, True), 'run': (lambda t: carry(trooper.clip_run(t)), 24, True),
         'fire': (clip_fire, 24, False), 'death': (trooper.clip_death, 30, False)}
BIND = lambda: dict(trooper.BIND(), weapon=trs((-.4, -1.05, .2)))
