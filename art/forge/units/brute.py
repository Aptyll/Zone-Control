"""Brute: a walking bulwark. The pilot looks out of a slot sunk into a sloped glacis, the left arm is a
tower shield, the right arm is a frost cannon fed from tanks on the back. Square from above."""
import math
from mathutils import Matrix, Vector
from kit import trs, rot
from trooper import foot, ease, fall

NAME = 'brute'
HEIGHT = 2.0
D = dict(torso=(0, 0, 0.14), head=(0.24, 0, 0.60), shoulder=(.02, 0.62, 0.52), armU=0.34, armF=0.36, padFollow=.15,
         hip=(0, 0.27, 0), legU=0.37, legL=0.38, ankle=0.17,
         gripR=(0, 0, 0), gripL=(0, 0, 0))


def model(B):
    # ---- pelvis: a hull ring with a heavy apron
    B.chunk('pelvis', [(-.14, .30, .34, .08), (.0, .42, .52, .10), (.10, .42, .50, .10)], 'dark')
    B.chunk('pelvis', [(.02, .50, .60, .12), (.13, .50, .62, .12)], 'metal', bevel=.016)
    B.chunk('pelvis', [(-.26, .06, .17, .03), (-.02, .12, .30, .05), (.08, .10, .30, .05)], 'paint', at=(.23, 0, 0), r=(0, -6, 0), bevel=.018)
    B.box('pelvis', (.02, .16, .035), 'white', at=(.292, 0, -.045), r=(0, -12, 0), bevel=.004)
    for s in (1, -1):
        B.lathe('pelvis', [(-.09, .12), (.09, .12)], 'steel', axis='y', at=(0, .30, 0), side=s, n=16, bevel=.01)
        B.box('pelvis', (.16, .16, .18), 'metal', at=(-.26, .14, .0), side=s, bevel=.02, taper=.9)
    # ---- torso: big faceted hull
    B.chunk('torso', [(-.02, .40, .50, .10), (.14, .46, .62, .12), (.36, .60, .92, .16), (.62, .56, .92, .16), (.74, .40, .70, .12, -.04)], 'dark')
    # front glacis: two stepped plates either side of the head slot
    for s in (1, -1):
        front = lambda *rows: [[(xf, y0, z), (xf - .015, y1 * .55, z), (xs, y1, z), (xs - .16, y1, z), (xs - .16, y0, z)] for z, xf, y0, y1, xs in rows]
        if B.fine == 1:
            B.loft('torso', front((.08, .27, .02, .26, .20), (.26, .40, .02, .40, .26), (.46, .42, .02, .47, .26), (.52, .39, .02, .47, .24)), 'paint', side=s, bevel=.018)
        else:  # from close up it is two plates, the painted one over the other
            B.loft('torso', front((.08, .27, .02, .26, .20), (.26, .40, .02, .40, .26), (.44, .417, .02, .46, .26)), B.shell, side=s, bevel=.010)
            B.loft('torso', front((.375, .428, .024, .452, .272), (.46, .438, .024, .478, .272), (.525, .405, .024, .478, .25)), 'paint', side=s, bevel=.010)
        # shoulder decks beside the cowl
        B.chunk('torso', [(.52, .56, .28, .05, -.02), (.70, .46, .25, .05, -.05), (.76, .36, .20, .04, -.07)], 'paint', at=(.0, .335, 0), side=s, bevel=.018)
        B.box('torso', (.30, .075, .014), 'white', at=(-.07, .40, .763), side=s, bevel=.004)
        for k in range(3):
            B.box('torso', (.03, .12, .024), 'dark', at=(.415 - k * .005, .22, .30 + k * .05), r=(0, -4, 8), side=s, bevel=.005, detail=1)
        B.bolts('torso', [(.20, .36, .752), (-.24, .36, .752), (.20, .44, .70), (-.22, .44, .72)], side=s, rad=.022, h=.018)
        B.bolts('torso', [(.335, .40, .40), (.325, .40, .29)], side=s, rad=.02, axis='x')
        B.chunk('torso', [(.02, .22, .06, .02), (.32, .30, .07, .03)], 'metal', at=(-.02, .40, 0), r=(-20, 0, 0), side=s, bevel=.014)
    B.box('torso', (.06, .07, .34), 'metal', at=(.405, 0, .29), r=(0, 9, 0), bevel=.012)
    # armored cowl around the head slot
    B.chunk('torso', [(.44, .30, .36, .08, .12), (.60, .34, .38, .09, .12), (.66, .28, .34, .08, .10)], 'metal', bevel=.016)
    # crew hatch and grab rails on the roof
    B.chunk('torso', [(.735, .26, .26, .07), (.775, .22, .22, .06)], 'paint', at=(-.10, 0, 0), bevel=.012)
    B.lathe('torso', [(.77, .05), (.80, .045)], 'steel', at=(-.10, 0, 0), n=10, bevel=.004)
    for q in (1, -1):
        B.tube('torso', [(-.02, .165 * q, .73), (-.02, .165 * q, .775), (-.18, .165 * q, .775), (-.18, .165 * q, .73)], .011, 'steel', n=6)
    # ---- back: engine, frost tanks, stacks
    B.chunk('torso', [(.06, .20, .56, .06), (.18, .32, .70, .08), (.56, .32, .70, .08), (.68, .22, .58, .07)], 'metal', at=(-.40, 0, 0), bevel=.018)
    B.chunk('torso', [(.66, .24, .30, .05), (.735, .18, .24, .04)], 'paint', at=(-.39, 0, 0), bevel=.014)
    for k in range(5):
        B.box('torso', (.15, .022, .02), 'dark', at=(-.39, -.08 + k * .04, .738), bevel=.004, detail=1)
    for z in (.24, .43):
        B.lathe('torso', [(-.36, .05), (-.33, .09), (.33, .09), (.36, .05)], 'steel', axis='y', at=(-.60, 0, z), n=16, bevel=.008)
        for y in (-.23, 0, .23):
            B.lathe('torso', [(y - .022, .100), (y + .022, .100)], 'metal', axis='y', at=(-.60, 0, z), n=16, detail=1)
        B.box('torso', (.012, .10, .035), 'glow', at=(-.691, .115, z), bevel=.003)
        B.box('torso', (.012, .10, .035), 'glow', at=(-.691, -.115, z), bevel=.003)
    for s in (1, -1):
        B.lathe('torso', [(0, .062), (.20, .058), (.21, .072), (.29, .072), (.285, .052), (.22, .05)], 'heat', at=(-.42, .27, .60), r=(0, -10, 0), side=s, n=12)
        B.lathe('torso', [(.23, .05), (.24, .05)], 'rubber', at=(-.42, .27, .60), r=(0, -10, 0), side=s, n=10, detail=1)
    B.tube('torso', [(-.60, -.35, .43), (-.52, -.50, .50), (-.36, -.60, .46), (-.20, -.68, .34)], .038, 'rubber', ribs=1, detail=0)

    # ---- head: only the top of a helmet shows in the cowl
    if B.fine == 1:
        B.chunk('head', [(-.06, .26, .26, .07), (.06, .27, .27, .08), (.13, .22, .22, .07), (.17, .12, .13, .04)], 'metal', bevel=.014)
        B.chunk('head', [(-.05, .06, .24, .03), (.045, .07, .25, .03)], 'metal', at=(.13, 0, 0), bevel=.01)
        B.box('head', (.02, .19, .026), 'glow', at=(.166, 0, .012), bevel=.005)
        B.box('head', (.24, .07, .03), 'paint', at=(-.0, 0, .168), bevel=.006)
    else:  # from close up: a painted helmet with a crest, a pane under its brow, a jaw with vents, and thick cheeks
        B.lathe('head', [(-.06, .135), (.04, .148), (.10, .132), (.145, .095), (.168, .045)], 'paint', n=16, bevel=.004)
        B.prism('head', [(.170, .055), (.150, .115), (.095, .165), (0, .192), (-.095, .165), (-.150, .10), (-.12, .08), (-.07, .135), (0, .155), (.07, .135), (.115, .09), (.135, .055)], .062, 'white', plane='xz', bevel=.008)
        B.prism('head', [(.215, -.05), (.215, .05), (.155, .125), (.03, .162), (.03, .12), (.12, .09), (.15, 0), (.12, -.09), (.03, -.12), (.03, -.162), (.155, -.125)], .026, 'metal', at=(0, 0, .058), r=(0, 5, 0), bevel=.006)
        B.visor('head', .160, 58, .046, -.030, at=(.010, 0, 0), sy=.92, bulge=.010, lean=.004, ends=.25, rim=.007, frame='dark')
        B.chunk('head', [(-.050, .10, .17, .035), (.020, .11, .21, .035)], 'metal', at=(.118, 0, -.062), r=(0, 10, 0), bevel=.008)
        for y in (-.054, -.018, .018, .054):
            B.box('head', (.012, .016, .036), 'dark', at=(.176, y, -.066), r=(0, 10, 0), bevel=.003)
        for s in (1, -1):
            B.prism('head', [(.125, .040), (.145, -.030), (.085, -.095), (-.03, -.085), (-.07, .0), (-.03, .045)], .034, 'metal', plane='xz', at=(.0, .150, .0), r=(0, 0, -8), side=s, bevel=.008)
        for s in (1, -1):
            B.plate('head', (14, 66), (.066, .138), 'paint', side=s, cut=.12)
            B.plate('head', (70, 124), (.050, .138), 'paint', side=s, cut=.12)
            B.plate('head', (128, 170), (.045, .130), 'metal', side=s, cut=.12)
        B.sticker('head', 97, .096, [(-.012, 0, .009, .034, 0), (.004, 0, .009, .034, 0), (.024, 0, .009, .034, -16), (.036, 0, .009, .034, 16)], side=-1)
        B.studs('head', [(a, .080) for a in (-150, -115, -80, -45, 45, 80, 115, 150)], rad=.009)

    # ---- shoulders: slab roofs
    for S, s in (('L', 1), ('R', -1)):
        p = 'pad' + S
        B.lathe(p, [(-.16, .10), (0, .17), (.10, .13)], 'dark', n=14)
        B.chunk(p, [(-.10, .46, .10, .03, 0, .15), (.06, .52, .24, .06, 0, .07), (.17, .46, .24, .06, 0, .0), (.21, .34, .16, .04, 0, -.02)], 'paint', at=(0, .03, .03), side=s, bevel=.02)
        B.chunk(p, [(-.20, .38, .06, .02, 0, .17), (-.06, .44, .10, .03, 0, .14)], 'metal', at=(0, .03, .0), side=s, bevel=.014)
        B.chunk(p, [(.17, .34, .15, .04), (.245, .28, .11, .03)], 'metal', at=(0, -.02, .02), side=s, bevel=.012)
        B.box(p, (.36, .035, .012), 'white', at=(0, .115, .205), r=(-22, 0, 0), side=s, bevel=.004)
        B.bolts(p, [(.16, .0, .235), (-.16, .0, .235)], side=s, rad=.024, h=.02)
        u = 'armU' + S
        B.lathe(u, [(.05, .11), (-.10, .13), (-.26, .115), (-.35, .10)], 'dark', n=12)
        B.chunk(u, [(-.32, .20, .20, .05), (-.14, .24, .23, .06)], 'metal', bevel=.014)
    # ---- left: tower shield on the forearm
    f = 'armFL'
    B.lathe(f, [(-.10, .10), (.10, .10)], 'steel', axis='y', n=14, bevel=.01)
    B.chunk(f, [(-.36, .18, .18, .05), (-.24, .23, .23, .06), (-.04, .22, .22, .06)], 'metal', bevel=.016)
    B.chunk(f, [(-.48, .13, .13, .035), (-.40, .17, .16, .045), (-.34, .14, .14, .04)], 'dark', bevel=.014)
    # the plate is built in the YZ plane of the weapon-free arm: long in Z, wide in X, thick in Y
    B.prism(f, [(-.34, .40), (-.21, .52), (.21, .52), (.34, .40), (.34, -.40), (.19, -.62), (-.19, -.62), (-.34, -.40)], .075, 'paint', plane='xz', at=(0, .185, -.12), side=1, bevel=.02, taper=.93)
    B.prism(f, [(-.375, .41), (-.23, .555), (.23, .555), (.375, .41), (.375, -.415), (.21, -.66), (-.21, -.66), (-.375, -.415)], .05, 'white', plane='xz', at=(0, .145, -.12), bevel=.014)
    B.prism(f, [(-.39, .42), (-.24, .575), (.24, .575), (.39, .42), (.39, -.425), (.22, -.68), (-.22, -.68), (-.39, -.425)], .05, 'metal', plane='xz', at=(0, .118, -.12), bevel=.012)
    B.box(f, (.30, .07, .10), 'steel', at=(0, .10, -.10), bevel=.012)
    B.box(f, (.30, .07, .10), 'steel', at=(0, .10, -.28), bevel=.012)
    B.prism(f, [(-.10, .25), (.10, .25), (.10, -.26), (0, -.38), (-.10, -.26)], .035, 'paint2', plane='xz', at=(0, .235, -.12), bevel=.012)
    for k in (0, 1):
        z = -.02 - k * .11
        B.prism(f, [(-.075, z), (0, z - .075), (.075, z), (.075, z - .045), (0, z - .12), (-.075, z - .045)], .012, 'white', plane='xz', at=(0, .256, -.02), bevel=.002)
    B.bolts(f, [(.21, .222, .24), (-.21, .222, .24), (.21, .222, -.44), (-.21, .222, -.44)], rad=.024, axis='y', h=.02)
    # ---- right: frost cannon replaces the hand
    f = 'armFR'
    B.lathe(f, [(-.10, .10), (.10, .10)], 'steel', axis='y', n=14, bevel=.01)
    B.chunk(f, [(-.20, .28, .28, .07), (-.06, .29, .29, .07), (.03, .20, .20, .05)], 'metal', bevel=.018)
    w = 'weapon'  # origin at the wrist, barrel along +X, slides back on recoil
    B.chunk(w, [(-.34, .26, .26, .07), (-.26, .33, .33, .08), (.06, .33, .33, .08), (.12, .26, .26, .07)], 'metal', axis='x', bevel=.018)
    B.chunk(w, [(-.30, .25, .06, .03), (.02, .28, .07, .03), (.24, .20, .05, .03, 0, -.02)], 'paint', axis='x', at=(0, 0, .175), bevel=.014)
    B.box(w, (.05, .285, .073), 'white', at=(-.06, 0, .176), bevel=.006)
    B.lathe(w, [(.08, .105), (.40, .10), (.42, .135), (.56, .135), (.58, .12), (.57, .085), (.46, .08)], 'steel', axis='x', n=16, bevel=.006)
    B.lathe(w, [(.47, .082), (.485, .082)], 'glow', axis='x', n=14)
    for k in range(4):
        B.lathe(w, [(.14 + k * .062, .125), (.17 + k * .062, .125)], 'metal', axis='x', n=16)
    for s in (1, -1):
        B.lathe(w, [(-.20, .035), (-.18, .05), (.22, .05), (.24, .035)], 'steel', axis='x', at=(0, .185, -.05), side=s, n=10, detail=1)
        B.box(w, (.10, .012, .05), 'glow', at=(.0, .168, .06), side=s, bevel=.003)
    B.tube(w, [(-.30, .0, .10), (-.38, -.10, .20), (-.30, -.20, .16), (-.16, -.19, .04)], .03, 'rubber', ribs=1)

    # ---- legs: short pillars with pistons
    for S, s in (('L', 1), ('R', -1)):
        u, l, f = 'legU' + S, 'legL' + S, 'foot' + S
        B.chunk(u, [(-.34, .24, .22, .06), (-.10, .28, .26, .07), (.08, .24, .22, .06)], 'dark')
        B.chunk(u, [(-.30, .10, .24, .05), (-.10, .14, .30, .06), (.06, .09, .24, .05)], 'paint2', at=(.13, .02, 0), side=s, bevel=.018)
        B.chunk(u, [(-.26, .26, .07, .025), (.0, .30, .08, .03)], 'metal', at=(-.01, .155, 0), side=s, bevel=.014)
        B.lathe(l, [(-.14, .115), (.14, .115)], 'steel', axis='y', n=16, bevel=.012)
        B.chunk(l, [(-.14, .08, .22, .05), (.0, .13, .30, .07), (.13, .07, .22, .05)], 'paint2', at=(.14, 0, .01), bevel=.02)
        B.chunk(l, [(-.38, .34, .34, .09), (-.24, .36, .36, .10), (-.10, .32, .32, .09), (-.02, .24, .24, .06)], 'metal', bevel=.018)
        B.chunk(l, [(-.35, .06, .20, .04), (-.12, .06, .17, .04)], 'paint2', at=(.18, 0, 0), bevel=.014)
        for q in (1, -1):
            B.lathe(l, [(-.20, .032), (-.02, .032)], 'dark', at=(-.17, .09 * q, 0), n=10, detail=1)
            B.lathe(l, [(-.40, .018), (-.18, .018)], 'steel', at=(-.17, .09 * q, 0), n=8, detail=1)
        # foot: broad pad with two toes and a heel spur, ankle origin 0.17 above ground
        B.chunk(f, [(-.09, .40, .38, .10), (.02, .30, .30, .08), (.08, .22, .22, .06)], 'metal', bevel=.018)
        B.chunk(f, [(-.17, .50, .46, .12), (-.09, .46, .43, .11)], 'metal', bevel=.016)
        for q in (1, -1):
            B.chunk(f, [(.12, .19, .13, .03, .0, -.095), (.26, .18, .11, .03, 0, -.105), (.36, .14, .06, .02, 0, -.13)], 'paint2', axis='x', at=(0, .115 * q, 0), bevel=.016)
        B.chunk(f, [(-.34, .16, .07, .02, 0, -.13), (-.18, .20, .12, .03, 0, -.105)], 'metal', axis='x', bevel=.014)


SOCKETS = {'muzzle': ('weapon', (.60, 0, 0)), 'ventL': ('torso', (-.47, .27, .90)), 'ventR': ('torso', (-.47, -.27, .90))}
STRIDE = 2.55
GUN = Vector((.0, -.70, .06))  # cannon wrist in torso space when carried


def base(aim=0.0, br=0.0):
    lerp = lambda a, b: a + (b - a) * aim
    low = Matrix.Translation(Vector((.24, -.70, .02))) @ rot(0, 20, 10)
    up = Matrix.Translation(Vector((.27, -.69, .20))) @ rot(0, 2, 7)
    return dict(
        pelvis=trs((0, 0, .85 - .05 * aim + .010 * br), (0, 2, lerp(-4, -12))),
        torso=rot(0, 5 + br * .7, lerp(2, 6)), head=rot(0, -4, lerp(2, 5)),
        weapon=low.lerp(up, aim),
        handL=(lerp(.46, .52), lerp(.66, .54), lerp(.06, .16)),
        fwdL=(-.1, -1, 0), fwdR=(.2, .2, 1),
        elbowL=(-.2, .6, .7), elbowR=(-.9, -.35, -.2),
        footL=foot(.16 + .06 * aim, .34, .17, 0, 9), footR=foot(-.14 - .08 * aim, -.35, .17, 0, -14))


def clip_idle(t):
    b = math.sin(t * 2 * math.pi)
    P = base(0, b)
    P['head'] = rot(0, -4, 2 + 14 * math.sin(t * 2 * math.pi + .4))
    P['weapon'] = P['weapon'] @ rot(0, 1.2 * b, 0)
    return P


def bfoot(ph, side):
    """Knee high, a pause at the top, then the foot is driven into the ground."""
    ph %= 1.0
    duty, half = .34, STRIDE * .34 / 2
    y, a = .29, .17
    if ph < duty:
        k = ph / duty
        c = max(0, (k - .66) / .34)
        return foot(half - 2 * half * k - .03, side * y, a + .09 * c ** 1.5, -8 * max(0, 1 - k * 9) + 26 * c ** 1.5, side * 9)
    k = (ph - duty) / (1 - duty)
    e = ease(0, .86, k)
    up = ease(0, .52, k) * (1 - fall(.66, 1, k))
    return foot(-half + 2 * half * e - .03 + .10 * math.sin(k * math.pi) * k, side * (y + .09 * up), a + .09 * (1 - k) ** 4 + .33 * up, 26 * (1 - k) ** 2 + 8 * up - 8 * k ** 3, side * 9)


def clip_run(t):
    """A stomp: the body heaves up over the planted leg and drops hard onto the next one."""
    w = 2 * math.pi
    P = base(.15)
    q = (2 * t) % 1.0                                   # 0 at each contact
    jolt = math.exp(-q * 7) * math.sin(min(1, q / .10) * math.pi / 2)
    drop = ease(0, .16, q) * (1 - ease(.16, .74, q))     # 1 = lowest
    b = 1 - 2 * drop
    s, c = math.sin(w * (t + .02)), math.cos(w * (t - .02))
    P['pelvis'] = trs((.02 * math.sin(2 * w * t), .135 * s, .765 + .06 * b), (-9 * s, 7, 12 * c))
    P['torso'] = rot(15 * math.sin(w * (t - .03)), 7 - 3 * b + 5 * jolt, -24 * math.cos(w * (t - .04)))
    P['head'] = rot(-6 * s, -9 + 6 * jolt, 11 * c)
    P['footL'], P['footR'] = bfoot(t, 1), bfoot(t + .5, -1)
    P['weapon'] = Matrix.Translation(Vector((.25 + .11 * c, -.70, .05 - .05 * jolt))) @ rot(0, 15 - 7 * c + 6 * jolt, 8)
    P['handL'] = (.47 - .09 * c, .65, .08 - .05 * jolt)
    return P


def clip_fire(t):
    """One heavy shot: the cannon slams back in its cradle, the hull rocks, then it cycles forward."""
    P = base(1.0)
    r = min(1, t / .045) * math.exp(-max(0, t - .045) * 6.5)          # recoil slide
    h = min(1, t / .09) * math.exp(-max(0, t - .09) * 5.0) * math.cos(max(0, t - .09) * 7)
    P['weapon'] = Matrix.Translation(Vector((-.25 * r, 0, .03 * h))) @ P['weapon'] @ rot(0, -5 * h, 0)
    P['torso'] = P['torso'] @ rot(0, -9 * h, -13 * h)
    P['head'] = P['head'] @ rot(0, 5 * h, 11 * h)
    P['pelvis'] = trs((-.06 * h, 0, -.03 * h)) @ P['pelvis']
    P['handL'] = (.52 - .04 * h, .54, .16 + .03 * h)
    return P


def clip_death(t):
    """Too heavy to fly: rocks back, drops to its knees, then topples forward onto the shield."""
    P = base(.4)
    hit = math.sin(min(1, t / .18) * math.pi) if t < .18 else 0
    kn = fall(.10, .36, t)
    tip = max(0, min(1, (t - .50) / .27)) ** 2.4
    b1 = .03 * math.sin(max(0, min(1, (t - .36) / .12)) * math.pi)
    b2 = 7 * math.sin(max(0, min(1, (t - .77) / .17)) * math.pi)
    P['pelvis'] = trs((-.05 * hit + .10 * kn + .10 * tip, 0, .83 - .36 * kn - .13 * tip + b1 + .006 * b2), (5 * kn + 6 * tip, 4 - 6 * hit + 4 * kn + 64 * tip - b2, -8 - 8 * kn))
    P['torso'] = rot(0, 5 - 8 * hit + 10 * kn - 4 * tip, 6 - 6 * tip)
    P['head'] = rot(0, -4 + 14 * kn - 6 * tip, 4 + 12 * tip)
    P['footL'] = foot(.20 - .22 * kn - .12 * tip, .36, .17 - .02 * kn, 34 * kn + 20 * tip, 9 + 6 * kn)
    P['footR'] = foot(-.17 - .22 * kn - .08 * tip, -.37, .17 + .01 * kn, 52 * kn + 14 * tip, -14)
    P['weapon'] = Matrix.Translation(Vector((.26 - .04 * kn, -.70 - .06 * kn, .13 - .16 * kn + .22 * tip))) @ rot(0, 8 + 30 * kn - 66 * tip, 8)
    P['handL'] = (.47 - .10 * kn, .62 + .10 * kn + .06 * tip, .10 - .08 * kn + .34 * tip + .01 * b2)
    return P


CLIPS = {'idle': (clip_idle, 60, True), 'run': (clip_run, 30, True), 'fire': (clip_fire, 24, False), 'death': (clip_death, 36, False)}
BIND = lambda: dict(pelvis=trs((0, 0, .92)), torso=rot(), head=trs((0.15, 0, .25)), weapon=trs((.55, -1.35, .1)),
                    footL=foot(0, .42, .17), footR=foot(0, -.42, .17), handL=(0, 1.25, .10), handR=(0, -1.25, .10),
                    elbowL=(-1, 0, -.2), elbowR=(-1, 0, -.2), fwdL=(1, 0, 0), fwdR=(1, 0, 0), kneeL=(1, 0, 0), kneeR=(1, 0, 0))
