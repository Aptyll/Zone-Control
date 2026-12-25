"""Lancer: the Sniper's armor in the Knight set. A long shield hangs down its back, the helmet comes to a point and looks
through one lens, and the rifle is a tournament lance with a hand guard and a crown at the tip. It moves, aims and shoots
exactly like the Sniper, and keeps what a Sniper is known by from above: a painted kite that narrows to a tail behind the
head, small shoulders, and a barrel longer than the body is tall."""
import math
from sniper import BIND, CLIPS, D, HEIGHT, SOCKETS, STRIDE
from knight import LOOK as KNIGHT
from armor import Shield, hoop, keel, plate, turned

NAME = 'lancer'
MOVES_LIKE = 'sniper'
LOOK = {**KNIGHT, 'dark': dict(col='#2f3038')}

# the shield, from its top edge at the neck down to its point: (along, half width)
SHIELD = [(0, .208), (-.055, .262), (-.160, .272), (-.310, .218), (-.480, .147), (-.645, .073), (-.780, .004)]


def shield(B):
    S = Shield(B, 'torso', SHIELD, ridge=.050, crown=.020, at=(-.235, 0, .585), r=turned((0, 48, 0), (0, 0, 90)))  # it falls away at 42 degrees
    S.front('paint', back=.026)
    S.rim([(.188, .008), (.232, -.020)], .042, .028, .036, 'metal')
    S.patch(lambda u: .25 + .16 * abs(u), lambda u: .39 + .16 * abs(u), 'white')  # one broad chevron: with two thin ones it looked like a striped fish from above


def body(B):
    # ---- hips: two lames, a pointed plate in front and one on each side
    B.chunk('pelvis', [(-.10, .18, .22, .05), (.0, .25, .35, .07), (.09, .24, .34, .06)], 'dark')
    for z, a, b in ((-.032, .300, .410), (.022, .274, .384)):
        B.chunk('pelvis', [(z - .010, a, b, .085), (z + .052, a - .030, b - .030, .076)], 'metal', bevel=.006)
    plate(B, 'pelvis', [(-.066, .035), (.066, .035), (.062, -.110), (.0, -.215), (-.062, -.110)], .028, 'paint', plane='yz', at=(.158, 0, .010), r=(0, 5, 0), rim=.010)
    B.prism('pelvis', [(-.013, .035), (.013, .035), (.013, -.160), (.0, -.182), (-.013, -.160)], .034, 'white', plane='yz', at=(.158, 0, .010), r=(0, 5, 0), bevel=0)
    # ---- torso
    B.chunk('torso', [(-.02, .20, .28, .07), (.16, .22, .32, .08), (.34, .28, .45, .10), (.50, .24, .38, .09)], 'dark')
    for s in (1, -1):
        plate(B, 'pelvis', [(-.090, .03), (.090, .03), (.085, -.090), (.0, -.185), (-.085, -.090)], .026, 'paint', plane='xz', at=(-.01, .212, .01), r=(14, 0, 0), side=s, rim=.010)
    # breastplate with a ridge down the middle
    both = lambda half: half + [(x, -y, z) for x, y, z in half[-1:0:-1]]
    B.loft('torso', [both([(xf, 0, z), (xf - .030, w * .60, z), (xs, w, z), (xs - .09, w * .92, z)]) for z, xf, w, xs in ((.160, .196, .182, .10), (.240, .236, .220, .12), (.325, .252, .256, .12), (.410, .232, .260, .09), (.490, .168, .220, .04))], 'paint', bevel=.012)
    # the belly plate rises over it to a point, with a brass edge
    edge = [(.262, 0, .402), (.240, .134, .306), (.130, .240, .252)]
    B.loft('torso', [both([(xf, 0, z), (xf - .028, w * .62, z), (xs, w, z), (.02, w * .92, z)]) for z, xf, w, xs in ((-.005, .138, .125, .07), (.085, .164, .142, .08), (.160, .212, .190, .105))] + [both([(.252, 0, .250), (.224, .134, .226), (.124, .215, .205), (.02, .198, .205)]), both(edge + [(.02, .221, .252)])], 'metal', bevel=.008)
    out = lambda p, d, z: (p[0] * (1 + d / .25), p[1] * (1 + d / .25), p[2] + z)
    B.loft('torso', [[out(p, d, z) for d, z in ((.010, -.012), (.010, .012), (-.012, .012), (-.012, -.012))] for p in [(x, -y, z) for x, y, z in edge[:0:-1]] + edge], 'brass', bevel=0)
    # a painted collar over the shoulders, with a brass edge; the shield lies on it behind the neck
    top = [(.150, .0, .600), (.095, .262, .570), (-.070, .350, .515), (-.170, .262, .505), (-.175, .0, .555)]
    low = [(.172, .0, .552), (.108, .305, .518), (-.082, .408, .455), (-.205, .300, .445), (-.210, .0, .495)]
    around = lambda half: half + [(x, -y, z) for x, y, z in half[-2:0:-1]]
    B.loft('torso', [around(low), around(top)], 'paint', bevel=.012)
    B.loft('torso', [[(x * 1.05, y * 1.03, z - .012) for x, y, z in around(low)], [(x * 1.05, y * 1.03, z + .008) for x, y, z in around(low)]], 'brass', bevel=0)
    B.lathe('torso', [(.545, .172), (.612, .150)], 'metal', at=(.035, 0, 0), n=12, bevel=.004)
    # what the shield hangs on
    B.chunk('torso', [(.10, .11, .22, .04), (.20, .14, .26, .05), (.42, .13, .26, .05)], 'metal', at=(-.195, 0, 0), bevel=.012)


def helm(B):
    h = 'head'
    B.lathe(h, [(-.07, .08), (.05, .09)], 'dark', n=10)
    # the skull is steel below the brow and painted above it, where it runs back to a point
    for mat, rows in (('metal', ((-.055, 0, .148, .158, .148), (.092, 0, .166, .174, .166))), ('paint', ((.080, 0, .168, .176, .168), (.140, -.008, .152, .168, .154), (.196, -.030, .112, .144, .118), (.244, -.060, .062, .098, .068), (.282, -.100, .010, .022, .010)))):
        rings = []
        for z, x, f, b, w in rows:
            ring = []
            for i in range(10):
                a = 2 * math.pi * i / 10
                c, q = math.cos(a), math.sin(a)
                ring.append((x + (f if c > 0 else b) * c, w * q, z))
            rings.append(ring)
        B.loft(h, rings, mat, bevel=.009)
    # a brass ridge from the brow over the point to the neck
    B.prism(h, [(.182, .095), (.166, .146), (.096, .216), (.010, .268), (-.098, .302), (-.166, .238), (-.188, .160), (-.190, .095), (-.164, .095), (-.160, .150), (-.136, .216), (-.092, .262), (-.002, .235), (.074, .190), (.138, .130), (.150, .095)], .024, 'brass', plane='xz', bevel=.003)
    for k in range(2):
        B.arc(h, .186 + k * .014, 208, 332, .040, .018, 'metal', at=(-.012, 0, -.030 - k * .030), r=(0, 90, 0), seg=6, bevel=.003)
    for s in (1, -1):
        B.prism(h, [(.212, .0), (.162, .092), (.068, .168), (-.045, .182), (-.045, .152), (.052, .134), (.126, .072), (.148, .0)], .024, 'brass', at=(0, 0, .098), side=s, bevel=.004)
        # visor: two halves that meet in a ridge and come to a point
        rings = []
        for z, xf, xm, wm, xs, w in ((-.114, .138, .098, .062, .02, .092), (-.066, .198, .128, .087, .02, .134), (.004, .230, .148, .102, .0, .162), (.086, .204, .140, .100, -.02, .168)):
            rings.append([(xf, .003, z), (xm, wm, z), (xs, w, z), (xs - .045, w - .004, z), (xs - .045, .003, z)])
        B.loft(h, rings, 'metal', side=s, bevel=.006)
    # a slit for the left eye, and slots to breathe
    B.prism(h, [(.224, .012), (.150, .108), (.080, .146), (.060, .126), (.130, .086), (.190, .012)], .032, 'glow', at=(0, 0, .046), bevel=0)
    for k in range(3):
        B.box(h, (.024, .010, .054), 'dark', at=(.186 - k * .0165, .034 + k * .0205, -.036), r=(0, 9, 38.8), bevel=0, detail=1)
    # the lens over the right eye
    e = dict(axis='x', at=(0, -.066, .050))
    B.lathe(h, [(.120, .050), (.232, .050), (.240, .044)], 'metal', n=12, bevel=.003, **e)
    hoop(B, h, .222, .250, .036, .056, 'brass', n=12, **e)
    B.lathe(h, [(.236, .037), (.243, .034)], 'glow', n=12, **e)
    for s in (1, -1):
        B.lathe(h, [(0, .034), (.016, .034), (.026, .018)], 'brass', axis='y', at=(-.030, .162, .046), side=s, n=8, bevel=.002)  # the hinges of the visor


def limbs(B):
    for S, s in (('L', 1), ('R', -1)):
        p, u, f = 'pad' + S, 'armU' + S, 'armF' + S
        # ---- shoulder: two small lames that sweep back
        B.lathe(p, [(-.10, .065), (-.01, .085), (.030, .070)], 'dark', n=10)
        lame = [(.120, -.055), (.105, .080), (-.060, .150), (-.200, .160), (-.150, .040), (-.125, -.060)]
        for z, tilt, y, mat in ((.036, -46, .034, 'metal'), (.086, -26, .0, 'paint2')):
            plate(B, p, lame, .030, mat, at=(0, y, z), r=(tilt, 0, 0), side=s, bevel=.007, rim=.010)
        # ---- arm
        B.lathe(u, [(.04, .066), (-.05, .076), (-.20, .068), (-.30, .058)], 'dark', n=10)
        B.lathe(u, [(-.235, .072), (-.225, .086), (-.105, .092), (-.095, .080)], 'metal', n=10, bevel=.003)
        B.lathe(f, [(.046, .040), (.026, .070), (-.012, .078), (-.042, .064)], 'metal', n=10, bevel=.003)
        B.chunk(f, [(-.200, .105, .105, .030), (-.050, .136, .134, .040), (-.025, .11, .11, .030)], 'metal', bevel=.009)
        plate(B, f, [(-.032, -.045), (.032, -.045), (.040, .050), (.0, .085), (-.040, .050)], .026, 'paint', plane='xz', at=(.0, .074, -.112), side=s, rim=.008, bevel=.005)
        B.lathe(f, [(-.262, .056), (-.235, .062), (-.165, .090), (-.150, .090)], 'metal', n=8)
        B.chunk(f, [(-.355, .074, .074, .022), (-.30, .092, .088, .028), (-.24, .080, .080, .022)], 'dark', bevel=.009)
        for k in range(3):
            B.box(f, (.026, .046, .055), 'metal', at=(-.032 + k * .032, -.046, -.345), side=s, bevel=0, detail=1)

        # ---- leg
        u, l, f = 'legU' + S, 'legL' + S, 'foot' + S
        B.chunk(u, [(-.34, .15, .14, .045), (-.18, .18, .165, .055), (.02, .18, .17, .055), (.07, .13, .13, .04)], 'dark')
        keel(B, u, [(-.29, .106, .052, .072, .0), (-.16, .132, .066, .090, .0), (-.02, .118, .056, .084, .0)], 'metal')
        B.lathe(l, [(-.070, .072), (.070, .072)], 'dark', axis='y', n=10)
        keel(B, l, [(-.090, .108, .056, .058, .02), (.0, .166, .080, .090, .02), (.085, .108, .056, .066, .02)], 'paint2')
        fan = [(-.095, .032), (-.054, .090), (.018, .074), (.064, .0), (.018, -.074), (-.054, -.090), (-.095, -.032)]
        plate(B, l, fan, .022, 'metal', plane='xz', at=(.0, .098, .0), r=(0, 0, 10), side=s, rim=.009, detail=1)
        keel(B, l, [(-.375, .114, .026, .096, -.108), (-.28, .134, .040, .102, -.122), (-.16, .126, .040, .094, -.116), (-.06, .094, .026, .076, -.086)], 'metal')
        keel(B, l, [(-.385, .124, .030, .104, -.114), (-.362, .126, .031, .105, -.115)], 'brass', bevel=0)
        # pointed shoe
        B.chunk(f, [(-.160, .165, .13, .045, 0, -.02), (-.06, .195, .180, .055, 0, .0), (.045, .190, .150, .050, 0, -.012)], 'metal', axis='x', bevel=.010)
        for x0, w0, h0, x1, w1, h1 in ((.02, .200, .138, .130, .168, .108), (.105, .184, .112, .215, .122, .078), (.190, .146, .082, .335, .018, .030)):
            B.chunk(f, [(x0, w0, h0, .040, 0, h0 / 2 - .112), (x1, w1, h1, .024, 0, h1 / 2 - .112)], 'metal', axis='x', bevel=.006)
        B.chunk(f, [(-.155, .150, .028, .01), (.10, .186, .028, .01), (.325, .02, .028, .01)], 'rubber', axis='x', at=(0, 0, -.108), bevel=0)


def lance(B):
    w = 'weapon'  # origin at the grip, barrel along +X, the muzzle where the Sniper's is
    # stock and receiver
    B.chunk(w, [(-.41, .052, .160, .02, 0, -.032), (-.34, .056, .142, .02, 0, -.018), (-.12, .046, .075, .02, 0, .005)], 'dark', axis='x', at=(0, 0, .05), bevel=.008)
    B.chunk(w, [(-.440, .060, .180, .02, 0, -.034), (-.408, .062, .175, .02, 0, -.034)], 'brass', axis='x', at=(0, 0, .05), bevel=.004)
    plate(B, w, [(-.34, -.026), (-.34, .026), (-.19, .026), (-.13, .0), (-.19, -.026)], .030, 'paint', at=(0, 0, .128), rim=.007, bevel=.004)
    B.chunk(w, [(-.12, .062, .11, .02), (.05, .080, .145, .02), (.36, .078, .125, .02), (.47, .060, .095, .02)], 'metal', axis='x', at=(0, 0, .047), bevel=.009)
    for s in (1, -1):
        plate(B, w, [(.02, .0), (.07, .034), (.22, .032), (.265, .0), (.22, -.032), (.07, -.034)], .010, 'white', plane='xz', at=(.0, .042, .050), side=s, rim=.007, bevel=.002, detail=1)
    B.chunk(w, [(-.10, .048, .048, .012), (.0, .058, .053, .012)], 'dark', at=(0, 0, -.02), r=(0, 14, 0), bevel=.006)
    B.chunk(w, [(-.13, .088, .050, .012), (0, .10, .055, .012)], 'metal', at=(.18, 0, -.01), bevel=.006)
    B.chunk(w, [(.44, .066, .080, .020), (.60, .060, .072, .018)], 'dark', axis='x', at=(0, 0, .066), bevel=.006)
    # the hand guard of a lance: open to the hand and narrow toward the tip
    B.lathe(w, [(.590, .100), (.602, .106), (.660, .072), (.740, .050), (.765, .048)], 'metal', axis='x', at=(0, 0, .075), n=10, bevel=.004)
    hoop(B, w, .584, .604, .092, .112, 'brass', axis='x', n=10, at=(0, 0, .075))
    B.lathe(w, [(.584, .050), (.592, .094)], 'dark', axis='x', at=(0, 0, .075), n=10)
    # the shaft gets thinner toward the tip, with brass bands around it
    B.lathe(w, [(.750, .046), (1.180, .033)], 'metal', axis='x', at=(0, 0, .075), n=8)
    for x, r in ((.860, .049), (1.010, .045)):
        B.lathe(w, [(x, r), (x + .030, r - .001)], 'brass', axis='x', at=(0, 0, .075), n=8)
    # its last piece is painted, like the tip of the Sniper's barrel, and ends in a small crown
    B.lathe(w, [(1.160, .052), (1.180, .056), (1.340, .044), (1.355, .040)], 'paint', axis='x', at=(0, 0, .075), n=8, bevel=.004)
    B.lathe(w, [(1.200, .0575), (1.232, .0550)], 'white', axis='x', at=(0, 0, .075), n=8)
    B.lathe(w, [(1.345, .046), (1.375, .050), (1.395, .046)], 'brass', axis='x', at=(0, 0, .075), n=8, bevel=.003)
    B.lathe(w, [(1.380, .024), (1.440, .023)], 'steel', axis='x', at=(0, 0, .075), n=8)
    for i in range(4):
        a, q = math.radians(45 + 90 * i), .30
        ring = lambda x, r0, r1: [(x, r * math.cos(b), r * math.sin(b)) for r, b in ((r0, a - q), (r1, a - q), (r1, a + q), (r0, a + q))]
        B.loft(w, [ring(1.385, .026, .046), ring(1.425, .032, .052), ring(1.460, .034, .042)], 'steel', at=(0, 0, .075), bevel=0)
    # a spyglass on top
    B.lathe(w, [(-.130, .036), (-.100, .042), (.060, .034), (.180, .046), (.240, .048)], 'metal', axis='x', at=(.155, 0, .203), n=10, bevel=.002)
    for x, r in ((-.118, .044), (.052, .040), (.206, .053)):
        B.lathe(w, [(x, r), (x + .024, r)], 'brass', axis='x', at=(.155, 0, .203), n=10, detail=int(r < .05))
    B.lathe(w, [(.236, .038), (.243, .034)], 'glow', axis='x', at=(.155, 0, .203), n=10)
    B.box(w, (.05, .03, .06), 'metal', at=(.16, 0, .15), bevel=.005)


def model(B):
    B.girth = {'legU': 1.02, 'legL': .98, 'foot': 1.0, 'armU': 1.04, 'armF': 1.02}
    body(B)
    shield(B)
    helm(B)
    limbs(B)
    lance(B)
