"""Raider: jump-jet skirmisher. Lean body on sprung running blades, a beaked helmet, and one big
swept delta wing pack whose top view is an arrowhead. The wings fold at rest and open at speed."""
import math
from mathutils import Matrix, Vector
from kit import trs, rot
from trooper import foot, ease, fall

NAME = 'raider'
HEIGHT = 1.72
D = dict(torso=(0, 0, 0.08), head=(0.08, 0, 0.54), shoulder=(.02, 0.29, 0.42), armU=0.27, armF=0.29, padFollow=.35,
         hip=(0, 0.125, 0), legU=0.37, legL=0.37, ankle=0.24,
         gripR=(0.0, -0.01, -0.07), gripL=(0.27, 0.01, -0.05),
         x1=(-.20, .11, .43), x2=(-.20, -.11, .43), x1_parent='torso', x2_parent='torso')


def wing(B, bone, s):
    """One wing. Root at the origin, span along +Y, trailing edge along -X."""
    # main skin, cranked leading edge
    out = [(.20, .0), (.17, .16), (-.06, .43), (-.34, .66), (-.45, .67), (-.36, .40), (-.40, .10), (-.36, .0)]
    B.prism(bone, out, .05, 'paint', side=s, bevel=.014, taper=.94, at=(0, 0, .02))
    B.prism(bone, [(.16, .02), (.14, .15), (-.08, .40), (-.30, .58), (-.34, .56), (-.30, .36), (-.33, .10), (-.31, .02)], .04, 'metal', side=s, bevel=.008, at=(0, 0, -.022))
    # leading edge armor strip and tip
    B.prism(bone, [(.225, .02), (.19, .17), (-.05, .455), (-.33, .69), (-.355, .665), (-.075, .42), (.145, .155), (.175, .02)], .075, 'metal', side=s, bevel=.012, at=(0, 0, .012))
    B.prism(bone, [(-.24, .555), (-.325, .628), (-.415, .635), (-.385, .545)], .012, 'white', side=s, bevel=.003, at=(0, 0, .048))
    # raised inner panel, flap line and vents
    B.prism(bone, [(.08, .05), (.06, .14), (-.05, .27), (-.22, .30), (-.24, .05)], .02, 'paint2', side=s, bevel=.006, at=(0, 0, .052), detail=1)
    B.box(bone, (.012, .36, .008), 'dark', at=(-.315, .22, .047), r=(0, 0, 4), side=s, bevel=.002, detail=1)
    for k in range(4):
        B.box(bone, (.10, .016, .018), 'dark', at=(-.10, .085 + k * .034, .062), side=s, bevel=.003, detail=1)
    B.bolts(bone, [(.10, .19, .045), (-.08, .37, .045), (-.25, .52, .045)], side=s, rad=.012)
    # thruster under the wing root
    B.lathe(bone, [(.22, .045), (.16, .085), (-.02, .105), (-.20, .10), (-.30, .078)], 'metal', axis='x', at=(-.09, .17, -.105), side=s, n=14, bevel=.006)
    B.lathe(bone, [(-.29, .070), (-.32, .092), (-.42, .078), (-.415, .062), (-.33, .055)], 'heat', axis='x', at=(-.09, .17, -.105), side=s, n=14)
    B.lathe(bone, [(-.34, .058), (-.36, .055)], 'glow', axis='x', at=(-.09, .17, -.105), side=s, n=12)
    B.lathe(bone, [(.215, .034), (.225, .034)], 'dark', axis='x', at=(-.09, .17, -.105), side=s, n=12, detail=1)
    B.lathe(bone, [(.05, .112), (.09, .112)], 'steel', axis='x', at=(-.09, .17, -.105), side=s, n=14, detail=1)
    B.lathe(bone, [(-.05, .05), (.05, .05)], 'steel', axis='x', at=(0, 0, 0), side=s, n=10)


def model(B):
    B.girth = {'legU': 1.30, 'legL': 1.12, 'armU': 1.15, 'armF': 1.1}
    # ---- pelvis
    B.chunk('pelvis', [(-.10, .15, .17, .04), (0, .20, .29, .06), (.08, .19, .26, .05)], 'dark')
    B.chunk('pelvis', [(.0, .23, .33, .07), (.065, .23, .32, .07)], 'metal', bevel=.01)
    B.chunk('pelvis', [(-.17, .04, .06, .015), (-.02, .06, .15, .025), (.04, .05, .14, .02)], 'paint', at=(.12, 0, 0), bevel=.01)
    for s in (1, -1):
        B.chunk('pelvis', [(-.13, .10, .035, .012), (.03, .17, .045, .015)], 'paint', at=(-.01, .175, 0), r=(-14, 0, 0), side=s, bevel=.01)
        B.lathe('pelvis', [(-.05, .035), (.05, .035)], 'steel', axis='z', at=(-.13, .08, .02), side=s, n=10, detail=1)
    # ---- torso: narrow waist, wedge chest
    B.chunk('torso', [(-.02, .18, .24, .06), (.14, .19, .25, .07), (.33, .28, .42, .09), (.47, .22, .36, .08)], 'dark')
    B.chunk('torso', [(-.03, .08, .19, .03), (.03, .09, .21, .03)], 'metal', at=(.075, 0, .05), bevel=.008)
    for s in (1, -1):
        front = lambda *rows: [[(xf, .010, z), (xf - .045, yw * .6, z), (xs, yw, z), (xs - .08, yw, z), (xs - .08, .010, z)] for z, xf, yw, xs in rows]
        if B.fine == 1:
            B.loft('torso', front((.13, .115, .09, .08), (.25, .215, .20, .11), (.37, .235, .245, .09), (.47, .15, .20, .03)), 'paint', side=s, bevel=.012)
        else:  # from close up it is two plates, the painted one over the other
            B.loft('torso', front((.13, .115, .09, .08), (.25, .215, .20, .11), (.34, .222, .225, .095)), B.shell, side=s, bevel=.008)
            B.loft('torso', front((.305, .240, .222, .108), (.37, .247, .250, .096), (.475, .158, .205, .036)), 'paint', side=s, bevel=.008)
        B.box('torso', (.03, .11, .02), 'dark', at=(.195, .10, .31), r=(0, -6, 30), side=s, bevel=.004, detail=1)
        B.arc('torso', .15, 12, 80, .08, .03, 'metal', at=(.05, 0, .48), r=(0, 90, 0), side=s, seg=5, bevel=.008)
        B.tube('torso', [(.10, .17, .30), (.02, .24, .20), (-.12, .20, .16), (-.22, .10, .22)], .016, 'rubber', side=s, ribs=1)
    B.box('torso', (.03, .03, .20), 'metal', at=(.225, 0, .31), r=(0, 4, 0), bevel=.006)
    # spine housing that carries the wings
    B.chunk('torso', [(.10, .11, .16, .03), (.20, .17, .22, .05), (.44, .19, .24, .05), (.52, .12, .17, .04)], 'metal', at=(-.20, 0, 0), bevel=.012)
    B.chunk('torso', [(-.36, .10, .05, .02, 0, -.04), (-.18, .17, .09, .03), (.0, .15, .07, .03, 0, -.02)], 'paint', axis='x', at=(-.13, 0, .515), bevel=.012)
    B.box('torso', (.16, .03, .012), 'white', at=(-.31, 0, .553), r=(0, -10, 0), bevel=.003)
    for k in range(4):
        B.box('torso', (.02, .12, .018), 'dark', at=(-.295, 0, .22 + k * .04), bevel=.004, detail=1)

    # ---- head: beaked helm with a swept fin
    B.lathe('head', [(-.08, .065), (.04, .075)], 'dark', n=10)
    B.chunk('head', [(-.17, .13, .10, .04, 0, .055), (-.09, .23, .19, .07, 0, .055), (.03, .25, .235, .085, 0, .05), (.11, .19, .19, .07, 0, .03), (.20, .06, .075, .025, 0, -.005)], 'paint', axis='x', at=(0, 0, .02), bevel=.012)
    # visor: a V-shaped band wrapping the beak
    for s in (1, -1):
        if B.fine == 1:
            B.prism('head', [(.185, .006), (.105, .096), (.03, .127), (.02, .117), (.095, .084), (.165, .006)], .034, 'glow', side=s, at=(0.012, 0, .045), r=(0, 7, 0), bevel=.004)
        B.prism('head', [(.21, .006), (.115, .105), (.0, .135), (-.02, .12), (.09, .08), (.17, .006)], .03, 'metal', side=s, at=(.012, 0, .078), r=(0, 9, 0), bevel=.008)
        B.chunk('head', [(-.06, .07, .03, .01), (.07, .09, .03, .012)], 'metal', at=(-.03, .125, .02), side=s, bevel=.008)
        B.prism('head', [(.02, .02), (-.05, .10), (-.27, .175), (-.21, .09), (-.12, .02)], .024, 'metal', plane='xz', at=(-.03, .118, .04), r=(0, 0, 9), side=s, bevel=.006)
    B.chunk('head', [(-.01, .13, .16, .05, .0), (.07, .09, .12, .035, .02), (.15, .03, .05, .012, .02)], 'metal', axis='x', at=(.03, 0, -.055), bevel=.008)
    if B.fine > 1:  # from close up the band is a tall pane
        B.visor('head', .158, 84, .066, -.022, at=(.012, 0, 0), sy=.86, bulge=.013, lean=.008, ends=.5, rim=.008, beak=.30, frame='dark')
        for s in (1, -1):
            B.plate('head', (44, 118), (.100, .152), 'paint', side=s, cut=.2)
            B.plate('head', (122, 166), (.060, .150), 'metal', side=s, cut=.12)
            B.studs('head', [(s * 50, .112), (s * 112, .112)], rad=.006)
        B.sticker('head', 84, .130, [(k * .013, 0, .006, .026, 24) for k in range(-1, 2)], side=-1)
    B.prism('head', [(.10, .13), (-.02, .20), (-.20, .235), (-.33, .22), (-.18, .16), (-.14, .10)], .032, 'paint', plane='xz', bevel=.009, at=(0, 0, .015))

    # ---- shoulders: thin swept blades, not cups
    for S, s in (('L', 1), ('R', -1)):
        p = 'pad' + S
        B.lathe(p, [(-.08, .06), (0, .092), (.06, .07)], 'dark', n=12)
        B.prism(p, [(.14, -.05), (.10, .12), (-.10, .21), (-.26, .20), (-.15, .06), (-.13, -.06)], .04, 'metal', at=(0, 0, .085), r=(-20, -4, 0), side=s, bevel=.012, taper=.88)
        B.prism(p, [(.12, .0), (.08, .12), (-.12, .19), (-.12, .0)], .03, 'metal', at=(-.0, .02, .03), r=(-32, 0, 0), side=s, bevel=.008)
        u, f = 'armU' + S, 'armF' + S
        B.lathe(u, [(.03, .055), (-.06, .065), (-.18, .058), (-.27, .05)], 'dark', n=12)
        B.chunk(u, [(-.23, .08, .035, .01), (-.10, .095, .045, .012)], 'metal', at=(0, .048, 0), side=s, bevel=.008)
        B.lathe(f, [(.04, .042), (.015, .058), (-.03, .055)], 'metal', n=10)
        B.chunk(f, [(-.24, .09, .09, .025), (-.17, .115, .11, .03), (-.04, .12, .115, .035), (-.01, .09, .09, .025)], 'metal', bevel=.01)
        B.prism(f, [(-.02, -.02), (.04, -.06), (.05, -.20), (.0, -.27), (-.05, -.20), (-.10, .06)], .03, 'metal', plane='xz', at=(0, .068, 0), side=s, bevel=.008)
        B.chunk(f, [(-.34, .07, .07, .02), (-.28, .09, .085, .025), (-.23, .08, .08, .02)], 'dark', bevel=.01)
        for k in range(3):
            B.box(f, (.024, .042, .05), 'dark', at=(-.028 + k * .028, -.04, -.325), side=s, bevel=.006, detail=1)

    # ---- legs with sprung running blades
    for S, s in (('L', 1), ('R', -1)):
        u, l, f = 'legU' + S, 'legL' + S, 'foot' + S
        B.chunk(u, [(-.35, .12, .11, .035), (-.20, .17, .15, .05), (.0, .19, .165, .055), (.06, .12, .12, .04)], 'dark')
        B.chunk(u, [(-.28, .05, .10, .02), (-.12, .075, .15, .03), (.01, .055, .12, .025)], 'paint2', at=(.075, .012, 0), side=s, bevel=.012)
        B.lathe(l, [(-.062, .06), (.062, .06)], 'steel', axis='y', n=12)
        B.chunk(l, [(-.10, .04, .08, .02), (.0, .075, .13, .03), (.11, .035, .075, .02)], 'paint2', at=(.075, 0, .02), bevel=.012)
        B.chunk(l, [(-.36, .08, .08, .025), (-.22, .15, .125, .04), (-.08, .16, .135, .045), (-.02, .11, .11, .03)], 'metal', bevel=.012, at=(-.01, 0, 0))
        B.chunk(l, [(-.29, .035, .06, .015), (-.09, .045, .09, .02)], 'white', at=(.075, 0, 0), r=(0, -4, 0), bevel=.008, detail=1)
        # calf piston
        B.lathe(l, [(-.17, .026), (-.05, .026)], 'dark', at=(-.105, 0, -.02), n=8, detail=1)
        B.lathe(l, [(-.36, .013), (-.16, .013)], 'steel', at=(-.105, 0, 0), r=(0, -9, 0), n=8, detail=1)
        # blade: a sprung C from the ankle to the toe, ankle origin 0.24 above ground
        path = [(-.005, .05), (-.055, -.03), (-.075, -.10), (-.045, -.17), (.03, -.212), (.13, -.226), (.225, -.222)]
        th = [.09, .095, .085, .068, .052, .038, .024]
        rings = []
        for i, (x, z) in enumerate(path):
            a, b = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
            dx, dz = b[0] - a[0], b[1] - a[1]
            q = math.hypot(dx, dz)
            nx, nz = -dz / q * th[i] / 2, dx / q * th[i] / 2
            w = (.12 + .045 * i / 6) / 2
            rings.append([(x + nx, -w, z + nz), (x + nx, w, z + nz), (x - nx, w, z - nz), (x - nx, -w, z - nz)])
        B.loft(f, rings, 'steel', bevel=.007)
        B.box(f, (.20, .15, .02), 'rubber', at=(.13, 0, -.229), bevel=.005)
        B.chunk(f, [(-.05, .09, .12, .03), (.0, .12, .135, .035), (.06, .09, .11, .03)], 'metal', bevel=.01)
        B.prism(f, [(.06, .03), (.11, -.06), (.06, -.14), (.015, -.10), (.03, -.03)], .09, 'paint2', plane='xz', bevel=.01)

    # ---- bullpup repeater
    w = 'weapon'
    B.chunk(w, [(-.30, .06, .14, .02, 0, -.01), (-.22, .075, .15, .025), (.06, .075, .12, .025, 0, .01), (.20, .06, .085, .02, 0, .015)], 'metal', axis='x', at=(0, 0, .05), bevel=.01)
    B.chunk(w, [(-.25, .085, .05, .018), (.10, .085, .05, .018), (.33, .06, .035, .012, 0, -.012)], 'metal', axis='x', at=(0, 0, .125), bevel=.01)
    B.chunk(w, [(.18, .06, .07, .018), (.36, .05, .055, .015)], 'dark', axis='x', at=(0, 0, .045), bevel=.008)
    B.lathe(w, [(.30, .022), (.46, .022), (.47, .034), (.56, .034), (.57, .026)], 'steel', axis='x', at=(0, 0, .075), n=10)
    B.lathe(w, [(.30, .016), (.50, .016)], 'dark', axis='x', at=(0, 0, .025), n=8, detail=1)
    B.lathe(w, [(-.05, .075), (.05, .075)], 'metal', axis='y', at=(-.17, 0, -.035), n=14, bevel=.008)
    B.lathe(w, [(-.055, .04), (.055, .04)], 'white', axis='y', at=(-.17, 0, -.035), n=12, detail=1)
    B.chunk(w, [(-.10, .045, .045, .01), (.0, .05, .05, .01)], 'dark', at=(0, 0, -.01), r=(0, 12, 0), bevel=.006)
    B.box(w, (.10, .035, .04), 'dark', at=(-.02, 0, .17), bevel=.006, detail=1)
    B.box(w, (.012, .022, .022), 'glow', at=(.035, 0, .172), bevel=.002, detail=1)
    wing(B, 'x1', 1)
    wing(B, 'x2', -1)


SOCKETS = {'muzzle': ('weapon', (.58, 0, .075)), 'jetL': ('x1', (-.50, .17, -.105)), 'jetR': ('x2', (-.50, -.17, -.105))}
STRIDE = 5.40  # one weave to each side


def wings(o, flap=0.0):
    """o 0 folded down the back, 1 spread flat."""
    e = o * o * (3 - 2 * o)
    yaw, dih, pit = 34 * (1 - e), -34 * (1 - e) + 8 * e + flap, -30 * (1 - e) - 34 * e
    return rot(dih, pit, yaw), rot(-dih, pit, -yaw)


def base(aim=0.0, br=0.0):
    lerp = lambda a, b: a + (b - a) * aim
    low = Matrix.Translation(Vector((.24, -.12, .16))) @ rot(0, 20, 36)
    up = Matrix.Translation(Vector((.27, -.14, .36))) @ rot(0, -9, 12)
    w = wings(.30 + .30 * aim, br * 1.5)
    return dict(
        pelvis=trs((-.02, 0, .895 - .05 * aim + br * .008), (0, 14, lerp(-12, -22))),
        torso=rot(0, 16 + br * 1.0, lerp(6, 10)), head=rot(0, -26, lerp(6, 12)),
        weapon=low.lerp(up, aim), x1=w[0], x2=w[1],
        footL=foot(.13 + .06 * aim, .16, .24, 0, 6), footR=foot(-.15 - .06 * aim, -.17, .24, 0, -20),
        elbowL=(-.2, .8, -.7), elbowR=(-.7, -.7, -.35))


def clip_idle(t):
    b = math.sin(t * 2 * math.pi)
    P = base(0, b)
    # quick bird-like glances
    g = ease(.18, .26, t) - ease(.46, .54, t)
    h = ease(.62, .68, t) - ease(.86, .94, t)
    P['head'] = rot(0, -20 + 3 * g, 6 + 26 * g - 22 * h)
    return P


def rfoot(ph, side):
    """Skating: the leg trails behind the thrust, reaches forward, and gives the ground one short push."""
    ph %= 1.0
    duty, half = .09, STRIDE * .09 / 2
    if ph < duty:
        k = ph / duty
        return foot(half - 2 * half * k - .02, side * .11, .24 + .05 * k ** 3, -8 + 40 * k * k, side * 3)
    k = (ph - duty) / (1 - duty)
    out, back = ease(0, .30, k), ease(.72, 1, k)
    m = out * (1 - back)
    x = (-half - .02) * (1 - back) + (half - .02) * back - .44 * m
    z = .24 + .05 * (1 - out) + .36 * m + .14 * math.sin(back * math.pi)
    return foot(x, side * (.11 + .10 * m), z, 32 * (1 - out) + 82 * m - 8 * back + 30 * math.sin(back * math.pi), side * (3 + 8 * m))


def clip_run(t):
    """Gliding on the jets: pitched into the thrust, weaving from edge to edge, with a skater's push each side."""
    w = 2 * math.pi
    P = base(0)
    s, c = math.sin(w * (t + .06)), math.cos(w * (t + .06))
    lift = -math.cos(2 * w * (t - .05))
    P['pelvis'] = trs((0, .17 * s, .93 + .045 * lift), (23 * c, 34, -15 * c))
    P['torso'] = rot(8 * c, 15 - 3 * lift, 7 * s)
    P['head'] = rot(-14 * c, -46 + 2 * lift, 5 * c)
    a, b = wings(1.0, 4 * math.cos(2 * w * (t - .2)))
    P['x1'], P['x2'] = a @ rot(-9 * c, 0, 0), b @ rot(-9 * c, 0, 0)
    P['footL'], P['footR'] = rfoot(t, 1), rfoot(t + .5, -1)
    P['kneeL'], P['kneeR'] = (1, .10, .1), (1, -.10, .1)
    P['weapon'] = Matrix.Translation(Vector((.25, -.10 + .03 * c, .15 + .02 * lift))) @ rot(0, 2, 34 + 6 * s)
    return P


def clip_fire(t):
    P = base(1.0)
    k = sum(a * min(1, (t - t0) / .035) * math.exp(-max(0, t - t0 - .035) * 14) for t0, a in ((0, 1), (.16, .85), (.32, .85)) if t >= t0)
    P['weapon'] = Matrix.Translation(Vector((-.07 * k, 0, .022 * k))) @ P['weapon'] @ rot(0, -9 * k, 3 * k)
    P['torso'] = P['torso'] @ rot(0, -5 * k, -6 * k)
    P['head'] = P['head'] @ rot(0, 2 * k, 2.5 * k)
    a, b = wings(.6, -3 * k)
    P['x1'], P['x2'] = a, b
    return P


def clip_death(t):
    """Thrust cuts out: knees fold, the pack's weight drives it face down, it skids and one wing buckles."""
    P = base(.5)
    hit = math.sin(min(1, t / .12) * math.pi) if t < .12 else 0
    f = fall(.06, .40, t)
    skid = 1 - (1 - ease(.36, .82, t)) ** 2
    b = math.sin(max(0, min(1, (t - .40) / .15)) * math.pi)
    P['pelvis'] = trs((-.06 * hit + .22 * f + .50 * skid, .05 * skid, .87 - .67 * f + .045 * b), (8 * f - 3 * b, 14 - 12 * hit + 70 * f - 5 * b, -17 + 24 * skid))
    P['torso'] = rot(0, 16 - 14 * hit - 12 * f + 3 * b, 10 - 8 * f)
    P['head'] = rot(0, -26 + 24 * hit - 18 * f + 12 * skid, 12 + 20 * skid)
    a, c = wings(.6 + .4 * f, 10 * b)
    P['x1'] = a @ rot(26 * ease(.38, .56, t), -44 * f, 16 * ease(.38, .56, t))
    P['x2'] = c @ rot(-6 * f + 8 * b, -50 * f, 0)
    pel = P['pelvis']
    for S, s, dx, dz in (('L', 1, -.10, -.66), ('R', -1, .10, -.60)):
        g = base(.5)['foot' + S]
        loc = pel @ trs((dx, s * (.13 + .08 * f), dz), (0, 24, s * 14 * f))
        m = g.lerp(loc, ease(.05, .34, t))
        m.translation.z = max(m.translation.z, .13)
        P['foot' + S] = m
    k = ease(.08, .42, t)
    P['weapon'] = P['weapon'].lerp(Matrix.Translation(Vector((.10, -.52, .62))) @ rot(80, -70, 10), k)
    P['handL'] = Vector((.42, .02, .30)).lerp(Vector((.14, .40, .80)), k)
    return P


CLIPS = {'idle': (clip_idle, 60, True), 'run': (clip_run, 36, True), 'fire': (clip_fire, 16, False), 'death': (clip_death, 30, False)}
BIND = lambda: dict(pelvis=trs((0, 0, .95)), torso=rot(), head=rot(), weapon=trs((.0, -1.05, .2)), x1=trs((-.25, .15, .1)), x2=trs((-.25, -.15, .1)),
                    footL=foot(0, .20, .24), footR=foot(0, -.20, .24), handL=(0, .74, .16), handR=(0, -.74, .16),
                    elbowL=(-1, 0, -.2), elbowR=(-1, 0, -.2), fwdL=(1, 0, 0), fwdR=(1, 0, 0), kneeL=(1, 0, 0), kneeR=(1, 0, 0))
