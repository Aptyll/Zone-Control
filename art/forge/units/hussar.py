"""Hussar: the Raider's armor in the Knight set. Its wings are two kite shields, with a burgonet, swept shoulder lames and
spurs. It moves, aims and shoots exactly like the Raider, and keeps what a Raider is known by from above: a painted delta
that spreads at speed, two jets behind it, and a pointed painted helmet. An earlier version had wings of sword blades. A
flock of them looked like birds."""
import math
from raider import BIND, CLIPS, D, HEIGHT, SOCKETS, STRIDE
from knight import LOOK as KNIGHT, keel, plate

NAME = 'hussar'
MOVES_LIKE = 'raider'
LOOK = {**KNIGHT, 'dark': dict(col='#2f3038')}


def shield(front, rear):
    """A kite shield that lies flat, its point outward. front, rear: root corner, shoulder corner and point, as (x, y).
    Returns the front edge, the ridge (x, y, height) and the rear edge at six places from its top to its point."""
    mix = lambda a, b, f: tuple(p + (q - p) * f for p, q in zip(a, b))
    out = [(front[0], (-.08, front[0][1], .030), rear[0])]
    for f, h in ((0, .046), (.25, .046), (.5, .040), (.75, .026), (1, .006)):
        a, b = mix(front[1], front[2], f), mix(rear[1], rear[2], f)
        out.append((a, (*mix(a, b, .52), h), b))
    return out


SHIELD = shield([(.236, -.010), (.206, .150), (-.428, .722)], [(-.352, -.010), (-.424, .105), (-.456, .718)])


def on_shield(t, u, up=0):
    """A point on the front of the shield. t: 0 at the top, 1 at the point. u: 1 at the front edge, 0 on the ridge, -1 at the rear edge."""
    k = min(t * (len(SHIELD) - 1), len(SHIELD) - 1.001)
    i, f = int(k), k - int(k)
    front, ridge, rear = (tuple(a + (b - a) * f for a, b in zip(p, q)) for p, q in zip(SHIELD[i], SHIELD[i + 1]))
    edge = front if u > 0 else rear
    v = abs(u)
    return (ridge[0] + (edge[0] - ridge[0]) * v, ridge[1] + (edge[1] - ridge[1]) * v, ridge[2] * (1 - v ** 1.6) + up)


def patch(B, bone, side, us, t0, t1, up, mat):
    """Something flat that lies on the shield, from t0(u) to t1(u)."""
    B.loft(bone, [[on_shield(t0(u), u, -.004), on_shield(t0(u), u, up), on_shield(t1(u), u, up), on_shield(t1(u), u, -.004)] for u in us], mat, at=(0, 0, .024), side=side, bevel=0)


def rail(B, bone, path, wide, z0, z1, mat, **kw):
    """A strip with a square profile along a path."""
    rings = []
    for i, (x, y) in enumerate(path):
        a, b = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        nx, ny = (b[1] - a[1]) / d * wide / 2, -(b[0] - a[0]) / d * wide / 2
        rings.append([(x + nx, y + ny, z0), (x + nx, y + ny, z1), (x - nx, y - ny, z1), (x - nx, y - ny, z0)])
    B.loft(bone, rings, mat, bevel=.004, **kw)


def wing(B, bone, s):
    """One wing. Root at the origin, span along +Y, trailing edge along -X, like the Raider's."""
    full = B.lod == 0
    us = (1, .5, 0, -.5, -1) if full else (1, 0, -1)
    B.loft(bone, [[on_shield(i / 5, u) for u in us] + [(rear[0], rear[1], -.022), (front[0], front[1], -.022)] for i, (front, _, rear) in enumerate(SHIELD)], 'paint', at=(0, 0, .024), side=s, bevel=0)
    # a steel rim with rivets, and a pale point like that of the Raider's wings
    corners = [q[0] for q in SHIELD] + [q[2] for q in SHIELD[::-1]]
    rail(B, bone, corners if full else [corners[k] for k in (0, 1, 5, 6, 10, 11)], .052, -.014, .050, 'metal', side=s)
    B.bolts(bone, [(*on_shield(t, u * .985)[:2], .046) for t, u in ((.2, 1), (.5, 1), (.78, 1), (.3, -1), (.6, -1))], side=s, rad=.010)
    across = (.93, .46, 0, -.46, -.93) if full else (.93, 0, -.93)
    patch(B, bone, s, across, lambda u: .82 - .05 * abs(u), lambda u: .985, .008, 'white')
    if full:  # up close: two chevrons like stripes of rank, and a rib. A stud on a dark field looked like the eye on the wing of a butterfly
        for a in (.40, .56):
            patch(B, bone, s, across, lambda u: a - .19 * abs(u), lambda u: a + .07 - .19 * abs(u), .010, 'white')
        B.loft(bone, [[on_shield(t, .06, -.004), on_shield(t, 0, .022), on_shield(t, -.06, -.004)] for t in (.03, .2, .385)], 'metal', at=(0, 0, .024), side=s, bevel=0)
    # thruster under the wing, where the Raider's is
    j = dict(axis='x', at=(-.09, .17, -.105), side=s)
    B.lathe(bone, [(.24, .030), (.17, .078), (.0, .104), (-.20, .098), (-.29, .078)], 'metal', n=14, bevel=.006, **j)
    B.lathe(bone, [(-.28, .070), (-.32, .090), (-.42, .076), (-.415, .062), (-.33, .055)], 'heat', n=14, **j)
    B.lathe(bone, [(-.34, .058), (-.36, .055)], 'glow', n=12, **j)
    B.lathe(bone, [(.04, .108), (.07, .110)], 'brass', n=14, detail=1, **j)
    B.lathe(bone, [(-.20, .102), (-.17, .104)], 'brass', n=14, detail=1, **j)
    B.lathe(bone, [(-.05, .05), (.05, .05)], 'steel', axis='x', at=(0, 0, 0), side=s, n=10)


def body(B):
    # ---- hips: two lames, a pointed plate in front and one on each side
    B.chunk('pelvis', [(-.10, .15, .17, .04), (0, .20, .29, .06), (.08, .19, .26, .05)], 'dark')
    for z, a, b in ((-.030, .265, .365), (.022, .240, .340)):
        B.chunk('pelvis', [(z - .010, a, b, .075), (z + .050, a - .028, b - .028, .068)], 'metal', bevel=.006)
    B.lathe('pelvis', [(0, .036), (.014, .036), (.023, .022)], 'brass', axis='x', at=(.112, 0, .058), n=8, bevel=.003)
    plate(B, 'pelvis', [(-.058, .03), (.058, .03), (.055, -.085), (.0, -.185), (-.055, -.085)], .028, 'paint', plane='yz', at=(.140, 0, .0), r=(0, 5, 0), rim=.010)
    for s in (1, -1):
        plate(B, 'pelvis', [(-.095, .03), (.095, .03), (.085, -.075), (.0, -.170), (-.085, -.075)], .028, 'paint', plane='xz', at=(-.01, .186, .01), r=(12, 0, 0), side=s, rim=.010)
    # ---- torso
    B.chunk('torso', [(-.02, .18, .24, .06), (.14, .19, .25, .07), (.33, .28, .42, .09), (.47, .22, .36, .08)], 'dark')
    for s in (1, -1):
        # belly plate, then the breastplate with a ridge down its middle
        rings = []
        for z, xf, yw, xs in ((-.005, .120, .100, .06), (.075, .148, .112, .07), (.155, .172, .135, .08)):
            rings.append([(xf, 0, z), (xf - .026, yw * .62, z), (xs, yw, z), (xs - .08, yw, z), (xs - .08, 0, z)])
        B.loft('torso', rings, 'metal', side=s, bevel=.008)
        rings = []
        for z, xf, yw, xs in ((.130, .168, .145, .09), (.200, .214, .190, .11), (.290, .244, .232, .11), (.390, .226, .250, .08), (.475, .158, .205, .03)):
            rings.append([(xf, .008, z), (xf - .030, yw * .60, z), (xs, yw, z), (xs - .08, yw, z), (xs - .08, .008, z)])
        B.loft('torso', rings, 'paint', side=s, bevel=.012)
        B.prism('torso', [(.0, .412), (.0, .362), (.158, .284), (.184, .322)], .018, 'white', plane='yz', at=(.236, .0, .0), r=(0, 2, 13), side=s, bevel=.003)  # the chevron of the Knights
        B.tube('torso', [(.10, .17, .28), (.02, .24, .20), (-.12, .20, .16), (-.22, .10, .22)], .016, 'rubber', side=s, ribs=1)
    B.box('torso', (.026, .020, .16), 'brass', at=(.232, 0, .245), r=(0, 10, 0), bevel=.005)
    for z, r0, r1 in ((.448, .178, .150), (.486, .150, .128)):
        B.lathe('torso', [(z, r0), (z + .046, r1)], 'metal', at=(.045, 0, 0), n=12, bevel=.004, sy=1.06)
    B.lathe('torso', [(.528, .134), (.542, .134)], 'brass', at=(.045, 0, 0), n=12, sy=1.06)
    # the housing that carries the wings, under a painted plate that ends in a point
    B.chunk('torso', [(.10, .11, .16, .03), (.20, .17, .22, .05), (.44, .19, .24, .05), (.52, .12, .17, .04)], 'metal', at=(-.20, 0, 0), bevel=.012)
    for k in range(3):
        B.box('torso', (.022, .13, .016), 'steel', at=(-.292, 0, .23 + k * .055), bevel=.003, detail=1)
    B.chunk('torso', [(-.12, .10, .05, .02, 0, -.02), (-.02, .16, .07, .03), (.06, .13, .05, .02, 0, -.02)], 'paint', axis='x', at=(-.06, 0, .520), bevel=.012)
    plate(B, 'torso', [(.0, -.064), (.0, .064), (-.270, .060), (-.350, .0), (-.270, -.060)], .034, 'paint', at=(-.055, 0, .536), r=(0, -6, 0), trim='metal', rim=.010)


def helm(B):
    h = 'head'
    B.lathe(h, [(-.08, .065), (.04, .075)], 'dark', n=10)
    # skull: round behind, narrow toward the peak
    rings = []
    for x, w, z0, z1 in ((-.180, .060, .020, .120), (-.125, .112, -.010, .176), (-.030, .136, -.020, .202), (.055, .124, -.010, .186), (.122, .084, .010, .146), (.166, .034, .040, .112)):
        rings.append([(x, w, z0), (x, w, z0 + (z1 - z0) * .42), (x, w * .66, z0 + (z1 - z0) * .82), (x, 0, z1), (x, -w * .66, z0 + (z1 - z0) * .82), (x, -w, z0 + (z1 - z0) * .42), (x, -w, z0)])
    B.loft(h, rings, 'paint', bevel=.009)
    # neck guard: three lames that flare to the back
    for k in range(3):
        B.arc(h, .148 + k * .018, 204, 336, .036, .016, 'metal', at=(-.035, 0, -.012 - k * .032), r=(0, 90, 0), seg=6, bevel=.003)
    for s in (1, -1):
        # the peak over the eyes, bound in brass, runs back along the temples
        B.prism(h, [(.222, .0), (.204, .042), (.146, .096), (.066, .132), (-.060, .150), (-.060, .100), (.050, .080), (.100, .036), (.116, .0)], .026, 'metal', at=(0, 0, .090), side=s, bevel=.005)
        # visor: two halves that meet in a ridge and come to a point
        rings = []
        for z, xf, xm, wm, xs, w in ((-.112, .128, .095, .044, .02, .070), (-.070, .186, .122, .064, .02, .106), (.002, .218, .142, .080, .0, .136), (.040, .200, .136, .084, -.02, .140)):
            rings.append([(xf, .003, z), (xm, wm, z), (xs, w, z), (xs - .04, w - .004, z), (xs - .04, .003, z)])
        B.loft(h, rings, 'metal', side=s, bevel=.006)
        B.prism(h, [(.200, .004), (.186, .040), (.134, .090), (.058, .130), (.030, .122), (.104, .070), (.140, .004)], .024, 'glow', at=(0, 0, .062), side=s, bevel=.002)
        for k in range(3):
            B.box(h, (.026, .034, .009), 'dark', at=(.158 - k * .004, .044, -.012 - k * .024), r=(0, 0, -52), side=s, bevel=.002, detail=1)
        B.lathe(h, [(0, .036), (.014, .036), (.022, .022)], 'brass', axis='y', at=(-.012, .134, .036), side=s, n=8, bevel=.003)
        # two blades swept back from the hinge
        for L, z, up in ((.23, .060, 17), (.17, .030, 6)):
            B.prism(h, [(.02, -.016), (.02, .016), (-L * .6, .022), (-L, .0), (-L * .6, -.018)], .018, 'metal', plane='xz', at=(-.030, .150, z), r=(0, up, 8), side=s, bevel=.004)
    # a low brass comb, and a painted plume of horsehair that streams back from its end
    B.prism(h, [(.150, .112), (.088, .186), (-.030, .226), (-.125, .222), (-.150, .170), (-.110, .150), (-.03, .14), (.06, .12)], .046, 'brass', plane='xz', bevel=.005)
    B.lathe(h, [(0, .030), (.020, .042), (.040, .030)], 'brass', at=(-.090, 0, .206), r=(0, -34, 0), n=8, bevel=.003)
    for side, L in ((0, 1), (1, .86), (-1, .86)) if B.lod == 0 else ((0, 1),):  # three locks, the middle one on top
        rings = []
        for x, z, r, lean in ((-.106, .234, .020, 30), (-.128, .280, .034, 42), (-.186, .322, .044, 66), (-.272, .338, .044, 92), (-.366, .322, .034, 106), (-.470, .280, .004, 114)):
            c, q = math.sin(math.radians(lean)), math.cos(math.radians(lean))  # across the hair: back and up
            x, z = -.106 + (x + .106) * L, .234 + (z - .234) * L * (1 if side == 0 else .86)
            y = side * .20 * (-.106 - x) ** 1.15
            rings.append([(x + q * r * u, y + .62 * r * v, z + c * r * u) for u, v in ((1.3, 0), (.5, .9), (-.7, .8), (-1.1, 0), (-.7, -.8), (.5, -.9))])
        B.loft(h, rings, 'paint', bevel=0)


def limbs(B):
    for S, s in (('L', 1), ('R', -1)):
        p, u, f = 'pad' + S, 'armU' + S, 'armF' + S
        # ---- shoulder: three swept lames, each over the next
        B.lathe(p, [(-.08, .06), (0, .092), (.06, .07)], 'dark', n=12)
        lame = [(.120, -.05), (.095, .100), (-.085, .182), (-.265, .196), (-.150, .060), (-.120, -.060)]
        for k, (z, tilt, y) in enumerate(((.040, -44, .045), (.070, -32, .022), (.098, -20, .0))):
            if B.lod and k == 1:
                continue
            g = 1 - .07 * (2 - k)
            plate(B, p, [(x * g, q * g) for x, q in lame], .032, 'metal', at=(0, y, z), r=(tilt, -4, 0), side=s, bevel=.008, rim=.010)
        B.lathe(p, [(-.010, .020), (.022, .020), (.030, .011)], 'brass', at=(.070, .030, .108), r=(-20, 0, 0), side=s, n=8, bevel=.003)
        # ---- arm
        B.lathe(u, [(.03, .055), (-.06, .065), (-.18, .058), (-.27, .05)], 'dark', n=12)
        B.lathe(u, [(-.215, .060), (-.205, .072), (-.10, .078), (-.09, .066)], 'metal', n=10, bevel=.004)
        B.lathe(f, [(.045, .036), (.024, .062), (-.012, .068), (-.040, .056)], 'metal', n=10, bevel=.003)
        fan = [(-.068, .024), (-.036, .066), (.024, .050), (.048, .0), (.024, -.050), (-.036, -.066), (-.068, -.024)]
        plate(B, f, fan, .018, 'metal', plane='xz', at=(-.008, .070, .0), r=(0, 0, 8), side=s, rim=.008, detail=1)
        B.chunk(f, [(-.24, .085, .085, .025), (-.17, .112, .108, .03), (-.05, .120, .115, .035), (-.02, .09, .09, .025)], 'metal', bevel=.010)
        B.prism(f, [(-.02, -.03), (.035, -.07), (.045, -.19), (.0, -.265), (-.045, -.19), (-.085, .055)], .026, 'metal', plane='xz', at=(0, .068, 0), side=s, bevel=.007)
        B.lathe(f, [(-.240, .066), (-.222, .067)], 'brass', n=8, detail=1)
        B.chunk(f, [(-.34, .07, .07, .02), (-.28, .09, .085, .025), (-.23, .08, .08, .02)], 'dark', bevel=.01)
        for k in range(3):
            B.box(f, (.024, .042, .05), 'metal', at=(-.028 + k * .028, -.04, -.325), side=s, bevel=.006, detail=1)

        # ---- leg: ridged plates down to a sprung running blade with a spur
        u, l, f = 'legU' + S, 'legL' + S, 'foot' + S
        B.chunk(u, [(-.35, .12, .11, .035), (-.20, .17, .15, .05), (.0, .19, .165, .055), (.06, .12, .12, .04)], 'dark')
        keel(B, u, [(-.29, .092, .045, .058, .0), (-.15, .122, .058, .080, .0), (.0, .110, .050, .070, .0)], 'paint2')
        B.lathe(l, [(-.062, .06), (.062, .06)], 'steel', axis='y', n=12)
        keel(B, l, [(-.080, .092, .045, .050, .02), (.0, .150, .070, .078, .02), (.078, .092, .045, .056, .02)], 'paint2', bevel=.010)
        fan = [(-.080, .028), (-.045, .078), (.016, .064), (.054, .0), (.016, -.064), (-.045, -.078), (-.080, -.028)]
        plate(B, l, fan, .020, 'metal', plane='xz', at=(.0, .084, .0), r=(0, 0, 10), side=s, rim=.009, detail=1)
        keel(B, l, [(-.365, .066, .015, .044, -.052), (-.25, .098, .028, .066, -.088), (-.12, .096, .030, .072, -.090), (-.045, .070, .020, .058, -.066)], 'metal', bevel=.011)
        B.lathe(l, [(-.17, .026), (-.05, .026)], 'dark', at=(-.105, 0, -.02), n=8, detail=1)
        B.lathe(l, [(-.36, .013), (-.16, .013)], 'steel', at=(-.105, 0, 0), r=(0, -9, 0), n=8, detail=1)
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
        plate(B, f, [(.055, .04), (.112, -.055), (.075, -.165), (.035, -.10), (.030, -.02)], .080, 'metal', plane='xz', rim=.008)
        B.lathe(f, [(-.066, .020), (.066, .020)], 'brass', axis='y', at=(-.062, 0, -.080), n=8, bevel=.003)
        B.prism(f, [(-.05, -.012), (-.05, .012), (-.135, .034), (-.185, .010), (-.135, .008)], .018, 'brass', plane='xz', at=(-.030, 0, -.075), bevel=.003)


def carbine(B):
    w = 'weapon'
    B.chunk(w, [(-.30, .06, .14, .02, 0, -.01), (-.22, .075, .15, .025), (.06, .075, .12, .025, 0, .01), (.20, .06, .085, .02, 0, .015)], 'metal', axis='x', at=(0, 0, .05), bevel=.01)
    B.chunk(w, [(-.25, .085, .05, .018), (.10, .085, .05, .018), (.33, .06, .035, .012, 0, -.012)], 'metal', axis='x', at=(0, 0, .125), bevel=.01)
    B.chunk(w, [(-.325, .066, .155, .02, 0, -.01), (-.298, .068, .152, .02, 0, -.01)], 'brass', axis='x', at=(0, 0, .05), bevel=.005)
    for s in (1, -1):
        plate(B, w, [(-.19, .0), (-.13, .040), (.04, .034), (.09, .0), (.04, -.034), (-.13, -.040)], .010, 'white', plane='xz', at=(.0, .040, .056), side=s, rim=.007, bevel=.002, detail=1)
    B.chunk(w, [(.18, .06, .07, .018), (.30, .05, .055, .015)], 'dark', axis='x', at=(0, 0, .045), bevel=.008)
    # the hand guard of a lance, narrow toward the tip
    B.lathe(w, [(.268, .080), (.278, .086), (.318, .058), (.380, .040), (.400, .038)], 'metal', axis='x', at=(0, 0, .070), n=8, bevel=.004)
    B.lathe(w, [(.262, .090), (.276, .091)], 'brass', axis='x', at=(0, 0, .070), n=8, bevel=.003)
    B.lathe(w, [(.38, .022), (.46, .022), (.47, .034), (.56, .034), (.57, .026)], 'steel', axis='x', at=(0, 0, .075), n=10)
    B.prism(w, [(.36, .022), (.36, -.008), (.50, -.012), (.575, .014)], .012, 'steel', plane='xz', at=(0, 0, .024), bevel=.002)  # a blade under the barrel
    B.lathe(w, [(-.05, .075), (.05, .075)], 'metal', axis='y', at=(-.17, 0, -.035), n=14, bevel=.008)
    B.lathe(w, [(-.056, .046), (.056, .046)], 'brass', axis='y', at=(-.17, 0, -.035), n=12, detail=1)
    B.chunk(w, [(-.10, .045, .045, .01), (.0, .05, .05, .01)], 'dark', at=(0, 0, -.01), r=(0, 12, 0), bevel=.006)
    B.box(w, (.10, .035, .04), 'dark', at=(-.02, 0, .17), bevel=.006, detail=1)
    B.box(w, (.012, .022, .022), 'glow', at=(.035, 0, .172), bevel=.002, detail=1)


def model(B):
    B.girth = {'legU': 1.30, 'legL': 1.12, 'armU': 1.15, 'armF': 1.1}
    body(B)
    helm(B)
    limbs(B)
    carbine(B)
    wing(B, 'x1', 1)
    wing(B, 'x2', -1)
