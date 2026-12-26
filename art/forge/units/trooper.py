"""Trooper: line infantry. A flared kettle-sallet helmet, one big layered shield pauldron on the
left shoulder, a hard backpack with twin air bottles, and a long slab-sided carbine."""
import math
from mathutils import Matrix, Vector
from kit import trs, rot
import rig

NAME = 'trooper'
HEIGHT = 1.72
D = dict(torso=(0, 0, 0.10), head=(0.05, 0, 0.60), shoulder=(-0.01, 0.40, 0.44), armU=0.29, armF=0.30,
         hip=(0, 0.175, -0.02), padFollow=.22, legU=0.35, legL=0.36, ankle=0.12,
         gripR=(0.0, -0.01, -0.07), gripL=(0.44, 0.01, -0.03))


def limbs(B):
    """Arms and legs. The Sniper and the Builder wear the same ones."""
    # ---- arms
    for S, s in (('L', 1), ('R', -1)):
        u, f = 'armU' + S, 'armF' + S
        B.lathe(u, [(.04, .075), (-.05, .088), (-.20, .078), (-.30, .065)], 'dark', n=12)
        B.chunk(u, [(-.25, .10, .05, .015), (-.09, .13, .06, .02)], 'metal', at=(0, .065, 0), side=s, bevel=.01)
        B.lathe(f, [(.045, .055), (.02, .075), (-.03, .072)], 'metal', axis='z', n=10)
        B.chunk(f, [(-.255, .125, .125, .035), (-.20, .155, .155, .04), (-.05, .165, .165, .045), (-.02, .12, .12, .03)], 'metal', bevel=.012)
        B.chunk(f, [(-.235, .11, .03, .01), (-.045, .135, .04, .015)], 'paint', at=(0, .085, 0), side=s, bevel=.01)
        # mitt: palm plus curled fingers
        B.chunk(f, [(-.36, .085, .085, .025), (-.30, .11, .10, .03), (-.24, .09, .09, .025)], 'dark', bevel=.012)
        for k in range(3):
            B.box(f, (.028, .05, .06), 'dark', at=(-.034 + k * .034, -.05, -.345), side=s, bevel=.008, detail=1)

    # ---- legs
    for S, s in (('L', 1), ('R', -1)):
        u, l, f = 'legU' + S, 'legL' + S, 'foot' + S
        B.chunk(u, [(-.34, .17, .16, .05), (-.18, .21, .19, .06), (.02, .20, .19, .06), (.07, .14, .14, .04)], 'dark')
        B.chunk(u, [(-.27, .06, .15, .025), (-.12, .08, .19, .035), (.0, .065, .16, .03)], 'metal', at=(.095, .02, 0), side=s, bevel=.012)
        B.chunk(u, [(-.24, .17, .05, .02), (-.05, .19, .06, .02)], 'paint2', at=(0, .115, 0), side=s, bevel=.012)
        B.lathe(l, [(-.07, .078), (.07, .078)], 'dark', axis='y', n=10, at=(0, 0, 0))
        # knee cap
        B.chunk(l, [(-.09, .05, .12, .03), (0, .085, .18, .04), (.085, .05, .13, .035)], 'paint2', at=(.10, 0, .015), bevel=.014)
        # greave, flaring to the boot
        B.chunk(l, [(-.37, .23, .22, .06), (-.27, .25, .235, .07), (-.12, .225, .21, .065), (-.03, .17, .17, .05)], 'metal', at=(-.012, 0, 0), bevel=.014)
        B.chunk(l, [(-.33, .05, .13, .03), (-.10, .05, .10, .02)], 'metal', at=(.115, 0, 0), r=(0, -2, 0), bevel=.01)
        B.box(l, (.05, .11, .15), 'dark', at=(-.13, 0, -.19), bevel=.012, detail=1)
        for k in range(3):
            B.box(l, (.02, .12, .016), 'steel', at=(-.155, 0, -.145 - k * .045), bevel=.004, detail=1)
        B.box(l, (.12, .02, .03), 'dark', at=(-.01, .115, -.31), side=s, bevel=.004, detail=1)
        # boot: ankle origin is 0.12 above the ground
        B.chunk(f, [(-.17, .20, .15, .05, 0, -.02), (-.06, .23, .20, .06, 0, .0), (.08, .235, .17, .06, 0, -.015), (.20, .23, .13, .05, 0, -.035), (.265, .17, .09, .035, 0, -.05)], 'metal', axis='x', bevel=.014)
        B.chunk(f, [(-.185, .20, .028, .01), (.18, .235, .028, .01), (.27, .165, .028, .01)], 'rubber', axis='x', at=(0, 0, -.106), bevel=.008)
        B.chunk(f, [(.12, .20, .05, .02), (.255, .15, .05, .02)], 'steel', axis='x', at=(0, 0, -.015), r=(0, 17, 0), bevel=.01, detail=1)


def model(B):
    B.girth = {'legU': 1.18, 'legL': 1.04, 'foot': 1.14, 'armU': 1.2, 'armF': 1.16}
    # ---- pelvis
    B.chunk('pelvis', [(-0.10, 0.20, 0.24, .05), (0.0, 0.28, 0.40, .07), (0.09, 0.27, 0.40, .06)], 'dark')
    B.chunk('pelvis', [(0.02, 0.33, 0.46, .08), (0.10, 0.33, 0.46, .08)], 'metal', bevel=.012)
    B.chunk('pelvis', [(-0.17, 0.05, 0.10, .02), (-0.02, 0.09, 0.19, .03), (0.05, 0.08, 0.19, .03)], 'paint', at=(0.155, 0, 0), bevel=.012)
    for s in (1, -1):
        B.box('pelvis', (0.17, 0.09, 0.17), 'metal', at=(-0.02, 0.255, -0.01), r=(-10, 0, 0), side=s, bevel=.014, taper=.9)
        B.box('pelvis', (0.12, 0.03, 0.05), 'dark', at=(-0.02, 0.302, 0.03), r=(-10, 0, 0), side=s, detail=1)
        B.chunk('pelvis', [(-0.16, .16, .05, .015), (0.02, .20, .06, .02)], 'metal', at=(0.075, 0.18, -0.01), r=(0, -14, 24), side=s, bevel=.01)
    B.box('pelvis', (0.10, 0.26, 0.14), 'dark', at=(-0.18, 0, 0.03), bevel=.02)

    # ---- torso
    B.chunk('torso', [(-0.02, .25, .36, .08), (.16, .27, .40, .09), (.34, .34, .56, .10), (.50, .28, .46, .10)], 'dark')
    # belly slats
    for i, z in enumerate((0.03, 0.105)):
        B.chunk('torso', [(-.035, .10, .30 + i * .04, .04), (.035, .12, .33 + i * .04, .045)], 'metal', at=(.115, 0, z), r=(0, 8, 0), bevel=.01)
    # breastplate: a keeled prow in two halves with a dark seam between
    for s in (1, -1):
        front = lambda *rows: [[(xf, .012, z), (xf - .03, yw * .62, z), (xs, yw, z), (xs - .10, yw + .005, z), (xs - .10, .012, z)] for z, xf, yw, xs in rows]
        if B.fine == 1:
            B.loft('torso', front((.17, .17, .19, .12), (.27, .265, .27, .15), (.40, .285, .315, .13), (.50, .20, .27, .06)), 'paint', side=s, bevel=.014)
        else:  # from close up it is two plates, the painted one over the other
            B.loft('torso', front((.17, .17, .19, .12), (.27, .265, .27, .15), (.36, .272, .30, .135)), B.shell, side=s, bevel=.008)
            B.loft('torso', front((.318, .288, .298, .148), (.40, .298, .322, .136), (.505, .208, .275, .066)), 'paint', side=s, bevel=.008)
        B.box('torso', (.05, .10, .035), 'dark', at=(.262, .125, .305), r=(0, -8, 22), side=s, bevel=.006, detail=1)
        B.bolts('torso', [(.0, .315, .40), (.0, .305, .28)], side=s, axis='y', rad=.016)
    B.box('torso', (.05, .036, .26), 'metal', at=(.268, 0, .335), r=(0, 6, 0), bevel=.008)
    B.box('torso', (.02, .034, .018), 'glow', at=(.296, 0, .395), r=(0, 10, 0), bevel=.004, detail=1)
    if B.fine > 1:  # from close up: painted plates on the breastplate, a strap with a buckle, a hose from the mask
        for s in (1, -1):
            B.sticker('torso', 28, .372, [(k * .016, 0, .007, .030, 24) for k in range(-1, 2)], side=-1)
            B.studs('torso', [(s * 12, .348), (s * 46, .352), (s * 14, .242), (s * 42, .242)])
        B.strap('torso', [(64, .52), (46, .42), (26, .31), (4, .20)], .062, 'dark', lift=.030, thick=.012)
    # gorget: tall split collar that the helmet sits in
    for s in (1, -1):
        B.arc('torso', .20, 10, 78, .11, .035, 'metal', at=(.03, .0, .53), r=(0, 90, 0), side=s, seg=5, bevel=.01)
        B.chunk('torso', [(0, .20, .05, .015), (.11, .17, .045, .015)], 'paint', at=(.06, .175, .49), r=(-20, 0, 10), side=s, bevel=.01)
    # backpack
    B.chunk('torso', [(.10, .17, .40, .05), (.20, .24, .46, .06), (.50, .24, .46, .06), (.57, .18, .38, .05)], 'metal', at=(-.27, 0, 0), bevel=.014)
    B.chunk('torso', [(0, .23, .42, .05), (.05, .20, .38, .05)], 'paint', at=(-.275, 0, .565), bevel=.012)
    B.box('torso', (.045, .30, .014), 'white', at=(-.29, 0, .618), bevel=.004)
    for s in (1, -1):
        B.lathe('torso', [(.10, .04), (.13, .075), (.44, .075), (.50, .05), (.53, .028), (.56, .028)], 'steel', at=(-.37, .135, 0), side=s, n=14)
        for z in (.18, .38):
            B.lathe('torso', [(z, .083), (z + .035, .083)], 'dark', at=(-.37, .135, 0), side=s, n=14, detail=1)
        B.tube('torso', [(-.37, .135, .55), (-.34, .20, .60), (-.20, .23, .58), (-.06, .20, .54)], .018, 'rubber', side=s, ribs=1)
        for k in range(4):
            B.box('torso', (.012, .05, .018), 'dark', at=(-.394, .035, .22 + k * .035), side=s, detail=1, bevel=.003)
    B.lathe('torso', [(0, .02), (.05, .02), (.06, .009), (.34, .006), (.35, .012), (.37, .012)], 'steel', at=(-.33, -.19, .55), r=(0, -8, 0), n=6, detail=1)

    # ---- head: kettle-sallet
    B.lathe('head', [(-.08, .085), (.05, .095)], 'dark', n=10)
    hs = [  # (z, half length front, half length back, half width)
        (.0, .175, .30, .215), (.035, .195, .285, .215), (.085, .172, .205, .180), (.155, .160, .175, .162), (.215, .120, .135, .120), (.245, .055, .075, .055)]
    rings = []
    n = 16 if B.lod == 0 else 8
    for z, f, b, w in hs:
        ring = []
        for i in range(n):
            a = 2 * math.pi * (i + .5) / n
            cx, sy = math.cos(a), math.sin(a)
            L = f if cx > 0 else b
            # squarish superellipse
            p = 0.82
            ring.append((L * math.copysign(abs(cx) ** p, cx) + .0, w * math.copysign(abs(sy) ** p, sy), z + (-.055 if cx < 0 else -.0) * abs(cx) * (1 if z < .08 else .2)))
        rings.append(ring)
    B.loft('head', rings, B.shell, bevel=.006)
    # crest rail, front to back
    B.prism('head', [(.205, .06), (.178, .165), (.11, .236), (0, .272), (-.11, .256), (-.19, .17), (-.235, .07), (-.17, .07), (-.14, .16), (-.07, .205), (.02, .215), (.09, .19), (.135, .13), (.15, .06)], .06, 'white', plane='xz', bevel=.01)
    # armored brow and hinged cheek plates. From close up they are shorter and further back, or they hide the visor
    B.prism('head', [(.225, -.07), (.225, .07), (.15, .165), (.02, .222), (.0, .20), (.10, .12), (.14, 0), (.10, -.12), (.0, -.20), (.02, -.222), (.15, -.165)], .034, 'metal', at=(0, 0, .04), r=(0, 5, 0), bevel=.008)
    cheek = [(.13, .02), (.15, -.05), (.10, -.12), (.0, -.10), (-.05, .02)] if B.fine == 1 else [(.13, .02), (.15, -.035), (.138, -.072), (.098, -.106), (.0, -.10), (-.05, .02)]
    for s in (1, -1):
        B.prism('head', cheek, .03, 'paint2', plane='xz', at=(.03 if B.fine == 1 else 0, .155, .0), r=(0, 0, -10), side=s, bevel=.008)
    # face: mask, slit visor, filter
    B.chunk('head', [(-.10, .15, .17, .05), (-.02, .24, .25, .07), (.05, .25, .27, .07)], 'metal', at=(.045, 0, 0), bevel=.01)
    if B.fine == 1:
        B.box('head', (.03, .21, .034), 'glow', at=(.176, 0, -.012), r=(0, 0, 0), bevel=.006)
        B.box('head', (.05, .03, .06), 'metal', at=(.18, 0, -.012), bevel=.006, detail=1)
        B.lathe('head', [(0, .05), (.05, .05), (.06, .038)], 'dark', axis='x', at=(.13, 0, -.06), r=(0, 18, 0), n=10)
        B.lathe('head', [(0, .026), (.07, .026)], 'steel', axis='x', at=(.14, 0, -.063), r=(0, 18, 0), n=8, detail=1)
    else:  # from close up: a dark visor cut out of flat panes, and under it a light jaw that comes to an edge in front, with slots to breathe through
        B.facets('head', .182, (-62, -36, -12, 12, 36, 62), .020, -.092, at=(.024, 0, 0), sy=.96, lean=.044, rise=.030)
        for s in (1, -1):
            jaw = ((-.186, .146, .050), (-.162, .184, .068), (-.112, .194, .078), (-.098, .172, .074))
            B.loft('head', [[(x, .004, z), (x - .040, y, z), (x - .15, y + .035, z), (x - .15, .004, z)] for z, x, y in jaw], 'white', side=s, bevel=.006)
            for k in range(3):
                B.box('head', (.030, .042, .0085), 'dark', at=(.173, .042, -.117 - k * .0185), r=(0, 0, 36), side=s, bevel=.002)
            B.lathe('head', [(0, .030), (.034, .030), (.042, .022)], 'dark', axis='x', at=(.085, .100, -.130), r=(0, 10, 66), n=12, side=s, bevel=.004)
            B.plate('head', (12, 47), (.054, .158), 'paint', side=s, cut=.10)
            B.plate('head', (50, 116), (.044, .146), 'paint', side=s, cut=.10)
            B.plate('head', (119, 170), (.040, .140), 'metal', side=s, cut=.10)
            B.plate('head', (17, 84), (.170, .226), B.shell, side=s, cut=.10)
            B.plate('head', (88, 162), (.156, .220), B.shell, side=s, cut=.10)
        B.sticker('head', 70, .100, [(-.020, 0, .008, .036, 0), (-.006, .014, .020, .008, 0), (-.006, -.014, .020, .008, 0), (.008, 0, .008, .036, 0), (.028, 0, .009, .036, 12)], side=-1)
        B.studs('head', [(s * a, z) for s in (1, -1) for a, z in ((56, .068), (108, .068), (60, .142), (104, .142), (24, .058), (140, .058), (165, .058))])
    B.box('head', (.10, .035, .07), 'dark', at=(-.03, .185, .10), r=(6, 0, 0), bevel=.008, side=-1)
    B.box('head', (.10, .035, .07), 'dark', at=(-.03, .185, .10), r=(6, 0, 0), bevel=.008, side=1)
    for y in (-.075, .075):
        B.box('head', (.12, .028, .008), 'white', at=(.0, y, .225), r=(-28 * (1 if y > 0 else -1), 0, 0), bevel=.002, detail=1)

    # ---- left shoulder: three overlapping shield plates
    B.lathe('padL', [(-.10, .08), (0, .125), (.09, .10)], 'dark', n=12)
    B.arc('padL', .27, 8, 62, .36, .035, 'metal', at=(-.01, -.10, -.15), r=(-8, 0, 0), seg=4, bevel=.01, cham=.04)
    B.arc('padL', .29, 18, 78, .44, .045, 'paint2', at=(-.01, -.11, -.10), seg=5, bevel=.012, cham=.05)
    B.arc('padL', .30, 34, 104, .50, .05, 'paint', at=(-.01, -.12, -.055), seg=6, bevel=.014, cham=.05)
    B.arc('padL', .306, 44, 56, .47, .012, 'white', at=(-.01, -.12, -.055), seg=2, bevel=.003)
    B.bolts('padL', [(.18, .0, .235), (-.20, .0, .235)], rad=.018)
    # ---- right shoulder: a small cup so the stock can sit there
    B.lathe('padR', [(-.10, .08), (0, .12), (.08, .10)], 'dark', n=12)
    B.arc('padR', .225, 14, 104, .36, .045, 'metal', at=(-.01, -.05, -.055), seg=6, bevel=.012, cham=.05, side=-1)
    B.arc('padR', .22, -4, 44, .30, .035, 'metal', at=(-.01, -.05, -.10), seg=4, bevel=.008, cham=.03, side=-1)

    limbs(B)

    # ---- long carbine. origin at the pistol grip, barrel along +X
    w = 'weapon'
    B.chunk(w, [(-.10, .07, .13, .02, 0, .0), (.05, .085, .15, .02, 0, .0), (.30, .085, .14, .02, 0, .005), (.36, .07, .11, .02, 0, .015)], 'metal', axis='x', at=(0, 0, .045), bevel=.01)
    B.chunk(w, [(.02, .10, .06, .02), (.42, .10, .055, .02), (.62, .085, .05, .018)], 'metal', axis='x', at=(0, 0, .125), bevel=.01)
    B.box(w, (.06, .108, .062), 'white', at=(.38, 0, .125), bevel=.006)
    B.chunk(w, [(.34, .075, .08, .02), (.60, .07, .07, .02)], 'dark', axis='x', at=(0, 0, .055), bevel=.008)
    for k in range(5):
        B.box(w, (.025, .092, .03), 'dark', at=(.445 + k * .035, 0, .118), bevel=.003, detail=1)
    B.lathe(w, [(.55, .026), (.80, .024)], 'steel', axis='x', at=(0, 0, .085), n=10)
    B.chunk(w, [(.74, .075, .075, .02), (.80, .09, .085, .022), (.90, .085, .08, .022)], 'metal', axis='x', at=(0, 0, .085), bevel=.008)
    for k in range(2):
        B.box(w, (.02, .096, .03), 'dark', at=(.815 + k * .04, 0, .085), bevel=.002, detail=1)
    B.chunk(w, [(-.36, .055, .15, .02, 0, -.03), (-.30, .06, .15, .02, 0, -.02), (-.10, .05, .08, .02, 0, .005)], 'dark', axis='x', at=(0, 0, .05), bevel=.01)
    B.chunk(w, [(-.10, .05, .05, .012), (.0, .06, .055, .012)], 'dark', at=(.0, 0, -.02), r=(0, 14, 0), bevel=.008)
    B.chunk(w, [(-.17, .10, .055, .012, .03), (0, .11, .06, .012)], 'metal', at=(.17, 0, -.01), r=(0, -6, 0), bevel=.008)
    B.box(w, (.13, .045, .05), 'dark', at=(.12, 0, .185), bevel=.008)
    B.lathe(w, [(0, .017), (.02, .017)], 'glow', axis='x', at=(.18, 0, .19), n=8, detail=1)
    B.chunk(w, [(.42, .05, .05, .015), (.56, .05, .045, .015)], 'dark', axis='x', at=(0, 0, .0), bevel=.006, detail=1)


SOCKETS = {'muzzle': ('weapon', (.93, 0, .085)), 'eject': ('weapon', (.12, -.06, .06))}

# --------------------------------------------------------------------------- animation
STRIDE = 2.50  # world units covered by one full run cycle


def foot(x, y, z, pitch=0.0, yaw=0.0, roll=0.0):
    return trs((x, y, z), (roll, pitch, yaw))


def base(aim=0.0, breathe=0.0):
    """Stance. aim 0: weapon held low across the body. aim 1: shouldered and level."""
    lerp = lambda a, b: a + (b - a) * aim
    low = Matrix.Translation(Vector((.22, -.17, .20))) @ rot(0, 24, 34)
    up = Matrix.Translation(Vector((.23, -.20, .40))) @ rot(0, 0, 14)
    P = dict(
        pelvis=trs((0, 0, .735 - .03 * aim + breathe * .006), (0, 4 + 2 * aim, lerp(-10, -20))),
        torso=rot(0, lerp(4, 7) + breathe * .8, lerp(4, 6)),
        head=rot(0, lerp(-4, -8), lerp(6, 14)),
        weapon=low.lerp(up, aim),
        footL=foot(.13 + .05 * aim, .19, .12, 0, 8), footR=foot(-.13 - .06 * aim, -.20, .12, 0, -24),
        elbowL=(-.2, .7, -.8), elbowR=(-.6, -.8, -.45),
    )
    return P


def clip_idle(t):
    b = math.sin(t * 2 * math.pi)
    P = base(0, b)
    P['head'] = rot(0, -4, 6 + 16 * math.sin(t * 2 * math.pi + .6) * (abs(math.sin(t * math.pi)) ** 2))
    P['weapon'] = Matrix.Translation(Vector((0, 0, b * .006))) @ P['weapon']
    return P


def run_foot(ph, side, stride, lift, y, duty=.30, back=0.0, ank=.12, kick=34):
    """Foot path with a stance phase that moves at exactly ground speed, so feet never slide."""
    ph %= 1.0
    half = stride * duty / 2
    if ph < duty:
        k = ph / duty
        x = half - 2 * half * k
        pitch = -14 * max(0, 1 - k * 5) + 34 * max(0, (k - .62) / .38) ** 1.5
        z = ank + .10 * max(0, (k - .62) / .38) ** 1.6
    else:
        k = (ph - duty) / (1 - duty)
        e = k * k * (3 - 2 * k)
        x = -half + 2 * half * e + back * math.sin(k * math.pi) - .20 * math.sin(k * math.pi) ** 2 * (1 - k) + .16 * math.sin(k * math.pi) ** 2 * k
        z = ank + .10 * (1 - k) ** 3 + lift * math.sin(min(1, k * 1.08) * math.pi) ** 1.1
        pitch = 34 + kick * math.sin(k * math.pi * .9) - 48 * k ** 1.2
    return foot(x, side * y, z, pitch, side * 3)


def run(t, stride, hip=.715, bob=.062, sway=.035, twist=27, hips=13, roll=6, pitch=(13, 13), lift=.27, y=.13, duty=.30):
    """A jog built to read from above: shoulders and hips counter-turn, knees and heels leave the outline."""
    w = 2 * math.pi
    P = base(.22)
    # lowest just after each contact, highest mid flight
    b = -math.cos(2 * w * (t - .08))
    c = math.cos(w * (t - .02))
    P['pelvis'] = trs((0.0, sway * math.sin(w * t + .4), hip + bob * b), (roll * math.sin(w * t), pitch[0], hips * c))
    P['torso'] = rot(-roll * 1.3 * math.sin(w * t), pitch[1] - 4 * b, -(twist + hips) * math.cos(w * (t - .05)))
    P['head'] = rot(0, -pitch[0] - pitch[1] + 5 + 2.5 * math.cos(2 * w * (t - .20)), twist * .8 * math.cos(w * (t - .05)))
    P['footL'] = run_foot(t, 1, stride, lift, y, duty)
    P['footR'] = run_foot(t + .5, -1, stride, lift, y, duty)
    P['weapon'] = Matrix.Translation(Vector((.24 + .02 * math.sin(2 * w * t), -.12 + .035 * c, .23 + .03 * math.cos(2 * w * (t - .16))))) @ rot(0, 14 + 4 * b, 44 + 7 * c)
    P['kneeL'], P['kneeR'] = (1, .12, 0), (1, -.12, 0)
    return P


def clip_run(t):
    return run(t, STRIDE)


def clip_fire(t):
    """Two-round burst with recoil through shoulder, torso and weapon, then settle."""
    P = base(1.0)
    k = 0.0
    for t0, a in ((0.0, 1.0), (.26, .8)):
        if t >= t0:
            d = t - t0
            k += a * min(1, d / .05) * math.exp(-max(0, d - .05) * 11)
    P['weapon'] = Matrix.Translation(Vector((-.095 * k, 0, .018 * k))) @ P['weapon'] @ rot(0, -5.5 * k, 1.5 * k)
    P['torso'] = P['torso'] @ rot(0, -6.5 * k, -7 * k)
    P['head'] = P['head'] @ rot(0, 5 * k, 6 * k)
    P['pelvis'] = trs((-.035 * k, 0, -.008 * k)) @ P['pelvis']
    return P


def ease(a, b, t):
    k = max(0, min(1, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)


def fall(a, b, t):
    k = max(0, min(1, (t - a) / (b - a)))
    return k * k


def clip_death(t):
    """Hit, stagger back, knees go, lands on the backpack, small settle bounce."""
    P = base(.6)
    hit = math.sin(min(1, t / .14) * math.pi) if t < .14 else 0
    back = fall(.10, .56, t)
    bounce = .05 * math.sin(max(0, min(1, (t - .56) / .16)) * math.pi)
    settle = ease(.56, .75, t)
    ang = -78 * back + 200 * bounce * .12
    z = .705 - .10 * ease(0, .25, t) - .38 * back + bounce
    P['pelvis'] = trs((-.10 * hit - .42 * back, 0, z), (6 * back, ang, -20 - 14 * back))
    P['torso'] = rot(-6 * back, 6 - 12 * hit - 4 * back + 8 * settle, 6 + 16 * hit)
    P['head'] = rot(8 * settle, -8 + 22 * hit + 16 * back - 10 * settle, 14 - 40 * settle)
    P['footL'] = foot(.20 + .18 * back, .20 + .05 * back, .12 + .20 * math.sin(back * math.pi) + .02 * settle, -58 * back, 10 + 14 * settle)
    P['footR'] = foot(-.17 + .42 * ease(.2, .6, t), -.22 - .10 * back, .12 + .05 * math.sin(back * math.pi), -30 * back, -24 - 20 * settle)
    P['kneeR'] = (1, -.18 - .5 * back, .6 * back)
    P['kneeL'] = (1, .18 + .2 * back, .4 * back)
    # arms open and the carbine is flung to the right
    P['weapon_world'] = True
    W0 = P['pelvis'] @ Matrix.Translation(Vector(D['torso'])) @ base(.6)['torso'] @ base(.6)['weapon']
    g = Matrix.Translation(Vector((-.05, -.62, .045))) @ rot(90, 0, -38)
    k = ease(.12, .58, t)
    m = W0.lerp(g, k)
    m.translation.z = max(.045, W0.translation.z * (1 - fall(.12, .58, t)) + .045 * fall(.12, .58, t) + .16 * math.sin(k * math.pi))
    P['weapon'] = m
    if t > .10:
        k2 = ease(.10, .45, t)
        P['handL'] = Vector((.38, .20, .36)).lerp(Vector((.10, .80, .30 - .06 * settle)), k2)
        P['handR'] = Vector((.24, -.24, .34)).lerp(Vector((-.02, -.80, .42 - .10 * settle)), k2)
    return P


CLIPS = {'idle': (clip_idle, 48, True), 'run': (clip_run, 24, True), 'fire': (clip_fire, 16, False), 'death': (clip_death, 30, False)}
BIND = lambda: dict(pelvis=trs((0, 0, .76)), torso=rot(), head=rot(), weapon=trs((.0, -1.05, .2)),
                    footL=foot(0, .24, .12), footR=foot(0, -.24, .12), handL=(0, .86, .16), handR=(0, -.86, .16),
                    elbowL=(-1, 0, -.2), elbowR=(-1, 0, -.2), fwdL=(1, 0, 0), fwdR=(1, 0, 0), kneeL=(1, 0, 0), kneeR=(1, 0, 0))
