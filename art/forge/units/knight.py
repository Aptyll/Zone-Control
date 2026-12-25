"""Knight: a special skin for the Trooper. Fluted plate armor with brass edges, a helm with a tall pale comb, a
shield on the back and a carbine built like a lance. It moves, aims and shoots exactly like the Trooper, and keeps
what a Trooper is known by from above: the pale ridge on a painted helmet, one painted and one bare shoulder, and a
painted pack."""
import math
from mathutils import Matrix, Vector
from trooper import BIND, CLIPS, D, HEIGHT, SOCKETS, STRIDE

NAME = 'knight'
MOVES_LIKE = 'trooper'
# polished parade armor: cleaner and brighter than what the others wear
LOOK = {
    'metal': dict(col='#8d96a1', metal=.72, rough=.30, wear=.3, grime=.38),
    'dark': dict(col='#33323a'),
    'white': dict(col='#c8c3b5', wear=.35, grime=.45),
    'paint': dict(rough=.42, wear=.35, grime=.45),
    'paint2': dict(rough=.45, wear=.35, grime=.45),
}


def grow(pts, d):
    """Moves every edge of a convex outline out by d."""
    n = len(pts)
    s = 1 if sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(n)) > 0 else -1

    def out(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dy)
        return s * dy / l, -s * dx / l
    res = []
    for i in range(n):
        a, b = out(pts[i - 1], pts[i]), out(pts[i], pts[(i + 1) % n])
        k = d / (1 + a[0] * b[0] + a[1] * b[1])
        res.append((pts[i][0] + (a[0] + b[0]) * k, pts[i][1] + (a[1] + b[1]) * k))
    return res


def plate(B, bone, pts, thick, mat, rim=.014, trim='brass', bevel=.007, **kw):
    """A flat plate with a raised edge of another metal."""
    B.prism(bone, grow(pts, rim), thick * .45, trim, bevel=min(bevel, .004), **kw)  # thin, because large plates get a recessed panel
    B.prism(bone, pts, thick, mat, bevel=bevel, **kw)


def lame(B, bone, rad, a0, a1, length, thick, mat, rim=.012, trim='brass', **kw):
    """A curved shoulder plate with an edge of another metal around it."""
    da = math.degrees(rim / rad)
    c = kw.pop('cham', 0)
    b = kw.pop('bevel', .01)
    B.arc(bone, rad - thick * .3, a0 - da, a1 + da, length + 2 * rim, thick * .5, trim, bevel=.004, cham=c, **kw)
    B.arc(bone, rad, a0, a1, length, thick, mat, bevel=b, cham=c, **kw)


def keel(B, bone, secs, mat, bevel=.010, **kw):
    """An armor shell with a ridge down its front. secs: (z, x of the ridge, x of the sides, half width, x of the back)."""
    rings = [[(xf, 0, z), (xs, w, z), (xb, w * .82, z), (xb, -w * .82, z), (xs, -w, z)] for z, xf, xs, w, xb in secs]
    B.loft(bone, rings, mat, bevel=bevel, **kw)


def feather(B, bone, pts, thick, mat, at, turn, **kw):
    """A blade with a ridge down both sides. pts: (along, middle, half width); it points along +X before it is turned."""
    rings = []
    for i, (x, mid, w) in enumerate(pts):
        t = thick * (1 - .72 * i / (len(pts) - 1)) / 2
        rings.append([(x, 0, mid + w), (x, t, mid), (x, 0, mid - w), (x, -t, mid)])
    B.loft(bone, rings, mat, at=at, r=(0, -turn, 0), **kw)


def legs(B):
    for S, s in (('L', 1), ('R', -1)):
        u, l, f = 'legU' + S, 'legL' + S, 'foot' + S
        B.chunk(u, [(-.34, .17, .16, .05), (-.18, .20, .18, .06), (.02, .20, .19, .06), (.07, .14, .14, .04)], 'dark')
        # cuisse: a ridged plate down the front of the thigh
        keel(B, u, [(-.29, .115, .055, .078, .0), (-.16, .140, .070, .096, .0), (-.02, .125, .06, .090, .0)], 'metal')
        # tasset: hangs over the outside of the thigh, pointed
        t = [(-.085, .06), (.085, .06), (.095, -.10), (.0, -.235), (-.095, -.10)]
        plate(B, u, t, .032, 'paint', plane='xz', at=(.02, .125, .0), r=(4, 0, 0), side=s)
        B.box(u, (.13, .012, .016), 'white', at=(.02, .146, .012), r=(4, 0, 0), side=s, bevel=.003, detail=1)
        B.lathe(l, [(-.075, .080), (.075, .080)], 'dark', axis='y', n=10)
        # poleyn: pointed knee with a fan on the outside
        keel(B, l, [(-.095, .115, .06, .062, .02), (.0, .175, .085, .098, .02), (.090, .115, .06, .070, .02)], 'paint2', bevel=.012)
        fan = [(-.105, .035), (-.060, .098), (.020, .080), (.070, .0), (.020, -.080), (-.060, -.098), (-.105, -.035)]
        plate(B, l, fan, .024, 'metal', plane='xz', at=(.0, .108, .0), r=(0, 0, 10), side=s, rim=.010)
        B.lathe(l, [(.0, .030), (.018, .030), (.030, .016)], 'brass', axis='y', at=(.0, .118, .0), side=s, n=8, detail=1)
        # greave, ridged like a ship's bow
        keel(B, l, [(-.375, .128, .03, .112, -.125), (-.29, .150, .045, .118, -.140), (-.17, .142, .045, .108, -.132), (-.06, .105, .03, .086, -.10)], 'metal', bevel=.012)
        keel(B, l, [(-.385, .140, .035, .120, -.132), (-.360, .142, .036, .121, -.133)], 'brass', bevel=.004)
        for k in range(2):
            B.box(l, (.012, .10, .014), 'dark', at=(-.142, 0, -.15 - k * .09), bevel=.003, detail=1)
        # sabaton: overlapping lames that end in a point
        B.chunk(f, [(-.165, .185, .14, .05, 0, -.02), (-.06, .215, .195, .06, 0, .0), (.045, .21, .165, .055, 0, -.012)], 'metal', axis='x', bevel=.012)
        for x0, w0, h0, x1, w1, h1 in ((.02, .220, .150, .115, .195, .125), (.095, .205, .128, .190, .160, .098), (.170, .172, .100, .265, .100, .068), (.245, .112, .070, .345, .020, .034)):
            z0, z1 = -.112 + h0 / 2, -.112 + h1 / 2
            B.chunk(f, [(x0, w0, h0, .045, 0, z0), (x1, w1, h1, .03, 0, z1)], 'metal', axis='x', bevel=.007)
        B.chunk(f, [(-.18, .195, .028, .01), (.10, .215, .028, .01), (.23, .13, .028, .01), (.335, .02, .028, .01)], 'rubber', axis='x', at=(0, 0, -.108), bevel=.006)


def arms(B):
    for S, s in (('L', 1), ('R', -1)):
        u, f = 'armU' + S, 'armF' + S
        B.lathe(u, [(.04, .075), (-.05, .085), (-.20, .076), (-.30, .065)], 'dark', n=12)
        B.lathe(u, [(-.245, .078), (-.235, .094), (-.11, .102), (-.10, .088)], 'metal', n=12, bevel=.004)
        B.lathe(u, [(-.122, .106), (-.104, .108)], 'brass', n=12, detail=1)
        # couter: elbow cop with a fan
        B.lathe(f, [(.050, .045), (.030, .078), (-.010, .086), (-.045, .070)], 'metal', axis='z', n=10, bevel=.004)
        fan = [(-.085, .030), (-.045, .082), (.030, .062), (.060, .0), (.030, -.062), (-.045, -.082), (-.085, -.030)]
        plate(B, f, fan, .022, 'metal', plane='xz', at=(-.01, .088, .0), r=(0, 0, 8), side=s, rim=.009)
        # vambrace with a painted plate, and a gauntlet that flares over it
        B.chunk(f, [(-.20, .118, .118, .035), (-.05, .150, .150, .045), (-.025, .12, .12, .035)], 'metal', bevel=.010)
        plate(B, f, [(-.035, -.05), (.035, -.05), (.045, .055), (.0, .095), (-.045, .055)], .030, 'paint', plane='xz', at=(.0, .082, -.115), side=s, rim=.009)
        B.lathe(f, [(-.262, .062), (-.235, .068), (-.165, .100), (-.150, .100)], 'metal', n=8, bevel=.005)
        B.lathe(f, [(-.166, .105), (-.146, .106)], 'brass', n=8, detail=1)
        # hand: a plate over the knuckles, dark palm, jointed fingers
        B.chunk(f, [(-.355, .080, .080, .025), (-.30, .10, .095, .03), (-.24, .088, .088, .025)], 'dark', bevel=.012)
        B.chunk(f, [(-.330, .070, .030, .010), (-.255, .090, .036, .012)], 'metal', at=(0, .050, 0), side=s, bevel=.007)
        for k in range(3):
            B.box(f, (.028, .05, .06), 'metal', at=(-.034 + k * .034, -.05, -.345), side=s, bevel=.008, detail=1)


def shoulders(B):
    # ---- left: four lames, each over the next, and a guard that stands up beside the neck
    B.lathe('padL', [(-.10, .08), (0, .125), (.09, .10)], 'dark', n=12)
    lame(B, 'padL', .262, -2, 40, .30, .030, 'metal', at=(-.005, -.105, -.165), seg=4, cham=.05)
    lame(B, 'padL', .280, 10, 58, .36, .034, 'paint2', at=(-.005, -.110, -.125), seg=4, cham=.05)
    lame(B, 'padL', .292, 24, 76, .42, .040, 'paint', at=(-.005, -.115, -.085), seg=5, cham=.05)
    lame(B, 'padL', .304, 44, 106, .47, .048, 'paint', at=(-.005, -.120, -.045), seg=6, cham=.04)
    B.arc('padL', .3065, 58, 70, .44, .012, 'white', at=(-.005, -.120, -.045), seg=2, bevel=.003)
    # a guard that stands up beside the neck
    plate(B, 'padL', [(-.17, -.05), (.17, -.05), (.185, .02), (.11, .075), (-.13, .085), (-.185, .02)], .024, 'metal', plane='xz', at=(-.005, -.175, .262), r=(14, 0, 0), rim=.010)
    # ---- right: bare steel, small enough for the stock
    B.lathe('padR', [(-.10, .08), (0, .12), (.08, .10)], 'dark', n=12)
    lame(B, 'padR', .205, -12, 30, .26, .028, 'metal', at=(-.01, -.050, -.125), seg=4, cham=.04, side=-1)
    lame(B, 'padR', .216, 2, 56, .31, .032, 'metal', at=(-.01, -.050, -.090), seg=4, cham=.04, side=-1)
    lame(B, 'padR', .230, 22, 106, .36, .042, 'metal', at=(-.01, -.050, -.050), seg=6, cham=.05, side=-1)


def body(B):
    # ---- hips: a skirt of lames, and a pointed plate in front
    B.chunk('pelvis', [(-0.10, 0.20, 0.24, .05), (0.0, 0.28, 0.40, .07), (0.09, 0.27, 0.40, .06)], 'dark')
    for z, a, b in ((-.050, .37, .50), (.005, .345, .475), (.060, .32, .45)):
        B.chunk('pelvis', [(z - .012, a, b, .10), (z + .056, a - .035, b - .035, .09)], 'metal', bevel=.007)
    B.chunk('pelvis', [(.112, .325, .45, .09), (.146, .325, .45, .09)], 'dark', bevel=.006)
    B.lathe('pelvis', [(0, .046), (.016, .046), (.026, .030)], 'brass', axis='x', at=(.158, 0, .128), n=8, bevel=.003)
    t = [(-.085, .055), (.085, .055), (.080, -.11), (.0, -.215), (-.080, -.11)]
    plate(B, 'pelvis', t, .030, 'paint', plane='yz', at=(.196, 0, .045), r=(0, 6, 0))
    B.prism('pelvis', [(-.016, .055), (.016, .055), (.016, -.150), (.0, -.178), (-.016, -.150)], .036, 'white', plane='yz', at=(.196, 0, .045), r=(0, 6, 0), bevel=.003)
    plate(B, 'pelvis', t, .030, 'paint2', plane='yz', at=(-.205, 0, .045), r=(0, -8, 0))

    # ---- torso
    B.chunk('torso', [(-0.02, .25, .36, .08), (.16, .27, .40, .09), (.34, .34, .56, .10), (.50, .28, .46, .10)], 'dark')
    # plackart: the belly plate rises to a point over the breastplate
    for s in (1, -1):
        rings = []
        for z, xf, yw, xs in ((.005, .175, .165, .09), (.09, .205, .180, .10), (.19, .235, .205, .11)):
            rings.append([(xf, .0, z), (xf - .035, yw * .62, z), (xs, yw, z), (xs - .10, yw, z), (xs - .10, .0, z)])
        B.loft('torso', rings, 'metal', side=s, bevel=.010)
        # breastplate: full and round, with a ridge down the middle
        rings = []
        for z, xf, yw, xs in ((.165, .225, .215, .12), (.24, .275, .270, .15), (.34, .300, .315, .15), (.43, .275, .315, .12), (.505, .205, .265, .06)):
            rings.append([(xf, .010, z), (xf - .030, yw * .60, z), (xs, yw, z), (xs - .10, yw + .005, z), (xs - .10, .010, z)])
        B.loft('torso', rings, 'paint', side=s, bevel=.014)
        # the chevron of the shield again
        B.prism('torso', [(.0, .455), (.0, .395), (.200, .300), (.232, .345)], .020, 'white', plane='yz', at=(.294, .0, .0), r=(0, 0, 11), side=s, bevel=.003)
    B.box('torso', (.030, .024, .17), 'brass', at=(.284, 0, .285), r=(0, 5, 0), bevel=.006)
    # gorget: three rings that close around the neck
    for z, r0, r1 in ((.475, .235, .205), (.515, .205, .180), (.555, .180, .165)):
        B.lathe('torso', [(z, r0), (z + .050, r1)], 'metal', at=(.035, 0, 0), n=12, bevel=.004, sy=1.06)
    B.lathe('torso', [(.600, .172), (.616, .172)], 'brass', at=(.035, 0, 0), n=12, sy=1.06)
    # pack: painted lid, brass corners
    B.chunk('torso', [(.08, .16, .38, .05), (.18, .22, .44, .06), (.50, .22, .44, .06), (.57, .17, .36, .05)], 'metal', at=(-.262, 0, 0), bevel=.014)
    B.chunk('torso', [(-.004, .238, .436, .05), (.018, .238, .436, .05)], 'brass', at=(-.268, 0, .565), bevel=.005)
    B.chunk('torso', [(.010, .222, .42, .05), (.060, .19, .37, .05)], 'paint', at=(-.268, 0, .565), bevel=.012)
    B.box('torso', (.040, .29, .014), 'white', at=(-.275, 0, .627), bevel=.004)
    for s in (1, -1):
        B.lathe('torso', [(.10, .030), (.13, .050), (.46, .050), (.50, .034), (.55, .022)], 'steel', at=(-.330, .205, 0), side=s, n=10)
        B.tube('torso', [(-.330, .205, .54), (-.32, .235, .60), (-.20, .245, .58), (-.06, .20, .54)], .016, 'rubber', side=s, ribs=1)
    # the shield on the back
    shield = [(-.205, .30), (.0, .325), (.205, .30), (.212, .10), (.165, -.10), (.085, -.235), (.0, -.315), (-.085, -.235), (-.165, -.10), (-.212, .10)]
    k = dict(plane='yz', at=(-.420, 0, .235), r=(0, 5, 0))
    B.prism('torso', grow(shield, .022), .030, 'metal', bevel=.006, **k)
    B.prism('torso', shield, .046, 'paint', bevel=.010, **k)
    for s in (1, -1):  # a chevron across it
        B.prism('torso', [(.0, .075), (.0, .005), (.176, -.105), (.196, -.045)], .054, 'white', side=s, bevel=.004, **k)
    B.lathe('torso', [(-.040, .052), (-.030, .052), (.0, .040)], 'brass', axis='x', at=(-.415, 0, .385), r=(0, 5, 0), n=8, bevel=.004)


def helm(B):
    h = 'head'
    B.lathe(h, [(-.09, .085), (.05, .095)], 'dark', n=10)
    # the skull: flat faces that rise to a point, with a ridge from front to back
    rings = []
    # z, half length front, half length back, half width
    for z, f, b, w in ((-.075, .150, .185, .160), (.03, .178, .208, .180), (.105, .180, .212, .180), (.185, .150, .186, .146), (.250, .088, .122, .076), (.288, .030, .055, .016)):
        ring = []
        for i in range(10):
            a = 2 * math.pi * i / 10
            c, q = math.cos(a), math.sin(a)
            ring.append(((f if c > 0 else b) * c, w * q, z))
        rings.append(ring)
    B.loft(h, rings, 'paint', bevel=.010)
    # two bands that run back from the brow
    for s in (1, -1):
        B.tube(h, [(.135, .100, .125), (.075, .112, .205), (-.02, .104, .243), (-.12, .098, .205), (-.185, .092, .110)], .012, 'brass', n=5, side=s)
    # neck guard at the back, three lames
    for k in range(3):
        B.arc(h, .215 + k * .014, 200, 340, .042, .020, 'metal', at=(-.02, 0, -.030 - k * .040), r=(0, 90, 0), seg=6, bevel=.004)
    # brow: a band around the forehead with a peak
    for s in (1, -1):
        B.prism(h, [(.232, .0), (.176, .100), (.075, .182), (-.045, .198), (-.045, .170), (.060, .150), (.140, .080), (.165, .0)], .040, 'brass', at=(0, 0, .098), side=s, bevel=.006)
        # visor: two halves that meet in a sharp ridge and come to a point
        rings = []
        for z, xf, xm, wm, xs, w in ((-.140, .150, .105, .070, .02, .100), (-.085, .222, .140, .098, .02, .150), (.000, .262, .165, .118, .0, .186), (.050, .240, .160, .122, -.02, .190)):
            rings.append([(xf, .004, z), (xm, wm, z), (xs, w, z), (xs - .05, w - .004, z), (xs - .05, .004, z)])
        B.loft(h, rings, 'metal', side=s, bevel=.007)
        # sight
        B.prism(h, [(.206, .004), (.150, .100), (.060, .164), (.030, .150), (.120, .080), (.160, .004)], .026, 'glow', at=(0, 0, .066), side=s, bevel=.002)
        # breaths
        for k in range(4):
            B.box(h, (.030, .046, .010), 'dark', at=(.190 - k * .004, .062, -.012 - k * .026), r=(0, 0, -52), side=s, bevel=.002, detail=1)
        # the hinge of the visor
        B.lathe(h, [(0, .046), (.016, .046), (.028, .026)], 'brass', axis='y', at=(-.018, .184, .042), side=s, n=8, bevel=.003)
    B.box(h, (.020, .014, .150), 'brass', at=(.244, 0, -.030), r=(0, -8, 0), bevel=.003, detail=1)
    # plume: feathers of steel that start along the ridge of the skull and stream back
    count = 6 if B.lod == 0 else 4
    for k in range(count):
        t = k / (count - 1)
        a = math.radians(58 + 88 * t)              # where on the skull it starts
        px, pz = -.012 + .135 * math.cos(a), .115 + .150 * math.sin(a)
        L = .25 + .20 * t * (1 - .3 * t)
        w = .062 if B.lod == 0 else .082
        feather(B, h, [(-.03, .0, w * .7), (L * .30, .012, w), (L * .62, .006, w * .95), (L * .86, -.020, w * .66), (L, -.052, w * .12)], .092 - .02 * t, 'white',
                at=(px, 0, pz), turn=140 + 46 * t, bevel=.004)  # 90 is up, 180 straight back
    B.prism(h, [(.150, .195), (.095, .262), (.0, .296), (-.105, .268), (-.182, .185), (-.215, .080), (-.185, .080), (-.15, .165), (-.08, .235), (.0, .255), (.08, .225), (.125, .170)], .076, 'brass', plane='xz', bevel=.006)


def carbine(B):
    w = 'weapon'
    # receiver and stock
    B.chunk(w, [(-.10, .07, .13, .02, 0, .0), (.05, .085, .15, .02, 0, .0), (.30, .085, .14, .02, 0, .005), (.36, .07, .11, .02, 0, .015)], 'metal', axis='x', at=(0, 0, .045), bevel=.01)
    B.chunk(w, [(.02, .10, .06, .02), (.40, .10, .055, .02)], 'metal', axis='x', at=(0, 0, .125), bevel=.01)
    for s in (1, -1):
        plate(B, w, [(-.05, .0), (.02, .045), (.24, .040), (.29, .0), (.24, -.040), (.02, -.045)], .012, 'white', plane='xz', at=(.0, .046, .048), side=s, rim=.008, bevel=.002)
    B.chunk(w, [(-.36, .055, .17, .02, 0, -.035), (-.30, .06, .15, .02, 0, -.02), (-.10, .05, .08, .02, 0, .005)], 'dark', axis='x', at=(0, 0, .05), bevel=.01)
    B.chunk(w, [(-.385, .060, .190, .02, 0, -.035), (-.355, .062, .185, .02, 0, -.035)], 'brass', axis='x', at=(0, 0, .05), bevel=.006)
    B.chunk(w, [(-.10, .05, .05, .012), (.0, .06, .055, .012)], 'dark', at=(.0, 0, -.02), r=(0, 14, 0), bevel=.008)
    B.chunk(w, [(-.17, .10, .055, .012, .03), (0, .11, .06, .012)], 'metal', at=(.17, 0, -.01), r=(0, -6, 0), bevel=.008)
    B.box(w, (.13, .045, .05), 'dark', at=(.12, 0, .185), bevel=.008)
    B.lathe(w, [(0, .017), (.02, .017)], 'glow', axis='x', at=(.18, 0, .19), n=8, detail=1)
    # grip, then the hand guard of a lance: open to the hand and narrow toward the tip
    B.chunk(w, [(.34, .075, .10, .02), (.53, .070, .09, .02)], 'dark', axis='x', at=(0, 0, .070), bevel=.008)
    B.lathe(w, [(.505, .100), (.515, .106), (.560, .078), (.640, .056), (.665, .054)], 'metal', axis='x', at=(0, 0, .082), n=8, bevel=.004)
    B.lathe(w, [(.500, .111), (.516, .112)], 'brass', axis='x', at=(0, 0, .082), n=8, bevel=.003)
    # a faceted shroud down to the muzzle
    B.chunk(w, [(.655, .088, .096, .030), (.845, .062, .068, .022)], 'metal', axis='x', at=(0, 0, .085), bevel=.006)
    for x, a in ((.668, .100), (.828, .072)):
        B.chunk(w, [(x, a, a * 1.08, .032), (x + .022, a - .003, a * 1.08 - .003, .032)], 'brass', axis='x', at=(0, 0, .085), bevel=.003, detail=1)
    for s in (1, -1):
        for k in range(3):
            B.box(w, (.030, .008, .020), 'dark', at=(.712 + k * .040, .041 - k * .0028, .085), side=s, bevel=.002, detail=1)
    B.lathe(w, [(.845, .026), (.930, .025)], 'steel', axis='x', at=(0, 0, .085), n=8, bevel=.003)
    # and a blade under it
    B.prism(w, [(.60, .020), (.60, -.030), (.88, -.030), (.965, .004), (.94, .020)], .016, 'steel', plane='xz', bevel=.005)
    B.prism(w, [(.575, .035), (.575, -.045), (.640, -.040), (.640, .035)], .034, 'brass', plane='xz', bevel=.005)


def model(B):
    B.girth = {'legU': 1.12, 'legL': 1.04, 'foot': 1.10, 'armU': 1.16, 'armF': 1.14}
    body(B)
    helm(B)
    shoulders(B)
    arms(B)
    legs(B)
    carbine(B)
