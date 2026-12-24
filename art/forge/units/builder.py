"""Builder: the one engineer each player has. A round-shouldered hazard suit under a wide visor hood, a
fabricator pack with two folded crane arms, and a boxy welding tool. Moves with the Trooper's clips."""
import math
from mathutils import Matrix, Vector
from kit import trs, rot
import trooper
from trooper import limbs, base, foot

NAME = 'builder'
HEIGHT = 1.72
D = dict(trooper.D, gripL=(0.30, 0.01, -0.02))
STRIDE = trooper.STRIDE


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
    B.chunk('torso', [(.10, .15, .34, .05), (.28, .20, .46, .07), (.46, .15, .42, .06)], 'paint', at=(.12, 0, 0), bevel=.016)
    B.box('torso', (.03, .20, .07), 'glow', at=(.222, 0, .33), bevel=.008)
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
    B.chunk('head', [(-.075, .10, .20, .03), (.03, .12, .28, .04), (.10, .06, .24, .03)], 'dark', at=(.165, 0, 0), bevel=.012)
    B.box('head', (.02, .21, .05), 'glow', at=(.226, 0, .015), bevel=.006)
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


CLIPS = {'idle': (trooper.clip_idle, 48, True), 'run': (trooper.clip_run, 24, True),
         'fire': (clip_fire, 24, False), 'death': (trooper.clip_death, 30, False)}
BIND = trooper.BIND
