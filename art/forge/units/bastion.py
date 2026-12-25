"""Bastion: the Brute's armor in the Knight set. A great helm sunk between broad shoulders, a knight's shield as tall as
the body, two chimneys built like castle towers, and a cannon with the mouth of an old bombard. It moves, aims and shoots
exactly like the Brute, and keeps what a Brute is known by from above: a square body with painted decks, two chimneys, a
small steel helmet, a large shield on the left and a thick barrel on the right."""
import math
from brute import BIND, CLIPS, D, HEIGHT, SOCKETS, STRIDE
from knight import LOOK as KNIGHT, grow, keel, plate
from hussar import rail

NAME = 'bastion'
MOVES_LIKE = 'brute'
LOOK = {**KNIGHT, 'dark': dict(col='#2f3038')}

# the shield, from its top edge down to its point: (height, half width)
SHIELD = [(.430, .345), (.250, .366), (.030, .362), (-.190, .322), (-.400, .232), (-.590, .112), (-.715, .004)]
SHIELD_AT = (0, .205, -.18)  # far enough out and down that the shoulder does not reach through it while it runs


def band(pts, p, q, wide):
    """The part of a convex outline that lies along the line from p to q, `wide` across: a stripe that ends at the edge of its plate."""
    l = math.hypot(q[0] - p[0], q[1] - p[1])
    nx, ny = (p[1] - q[1]) / l, (q[0] - p[0]) / l
    for sign in (1, -1):
        far = [wide / 2 - sign * (nx * (x - p[0]) + ny * (y - p[1])) for x, y in pts]
        cut = []
        for i, (a, b) in enumerate(zip(pts, pts[1:] + pts[:1])):
            fa, fb = far[i], far[(i + 1) % len(pts)]
            if fa >= 0:
                cut.append(a)
            if fa * fb < 0:
                cut.append(tuple(c + (d - c) * fa / (fa - fb) for c, d in zip(a, b)))
        pts = cut
    return pts


def hoop(B, bone, t0, t1, inner, outer, mat, axis='z', n=16, **kw):
    """A ring that is open in the middle. A lathe is closed, which shows inside a barrel."""
    n = n if B.lod == 0 else n // 2
    for half in (0, n // 2):
        rings = []
        for i in range(half, half + n // 2 + 1):
            c, s = math.cos(2 * math.pi * (i + .5) / n), math.sin(2 * math.pi * (i + .5) / n)
            rings.append([(r * c, r * s, t) if axis == 'z' else (t, r * c, r * s) for t, r in ((t0, inner), (t0, outer), (t1, outer), (t1, inner))])
        B.loft(bone, rings, mat, bevel=0, **kw)


def on_shield(t, u, up=0):
    """A point on the front of the shield. t: 0 at the top, 1 at the point. u: -1 and 1 at the edges, 0 on the ridge."""
    k = min(t * (len(SHIELD) - 1), len(SHIELD) - 1.001)
    i, f = int(k), k - int(k)
    z, w = (a + (b - a) * f for a, b in zip(SHIELD[i], SHIELD[i + 1]))
    ridge = .062 * min(1, .3 + 2.8 * t, 2.85 - 2.6 * t)  # flatter at the top and at the point, or it rises over the rim
    return (w * u, ridge * (1 - abs(u) ** 1.6) + up, z + .055 * (1 - abs(u)) * max(0, 1 - 5 * t))


def patch(B, us, t0, t1, up, mat):
    """Something flat that lies on the shield, from t0(u) to t1(u)."""
    B.loft('armFL', [[on_shield(t0(u), u, -.004), on_shield(t0(u), u, up), on_shield(t1(u), u, up), on_shield(t1(u), u, -.004)] for u in us], mat, at=SHIELD_AT, bevel=0)


def shield(B):
    f = 'armFL'
    full = B.lod == 0
    n = len(SHIELD) - 1
    us = (1, .5, 0, -.5, -1) if full else (1, 0, -1)
    B.loft(f, [[on_shield(i / n, u) for u in us] + [(-w, -.045, z), (w, -.045, z)] for i, (z, w) in enumerate(SHIELD) if full or i % 2 == 0], 'paint', at=SHIELD_AT, bevel=0)
    # a steel rim with rivets
    down = [(w, z) for z, w in SHIELD]
    edge = down if full else down[::2]
    half = [(.312, .436), (.350, .396)] + edge[1:]  # the corners at the top are cut, or the rim gets thin there
    start = [(-.06 * SHIELD[0][1], on_shield(0, .06)[2]), (0, on_shield(0, 0)[2])]  # both ends lie on each other, so no gap shows
    path = start + half + [(-x, z) for x, z in half[-2::-1]] + [(-x, z) for x, z in start[::-1]]
    rail(B, f, path, .066, -.034, .062, 'metal', at=SHIELD_AT, r=(90, 0, 0))
    B.bolts(f, [(sx * x, SHIELD_AT[1] + .03, z + SHIELD_AT[2]) for x, z in [(.332, .415)] + down[1:-1] for sx in (1, -1)], rad=.017, axis='y', h=.016)
    # two stripes of rank and a pale point, like the shields of the others
    across = (.90, .45, 0, -.45, -.90) if full else (.90, 0, -.90)
    for a in (.40, .55):
        patch(B, across, lambda u: a - .20 * abs(u), lambda u: a + .072 - .20 * abs(u), .012, 'white')
    patch(B, across, lambda u: .83 - .05 * abs(u), lambda u: .995, .012, 'white')
    # what holds it to the arm
    for z in (-.10, -.28):
        B.box(f, (.30, .11, .10), 'steel', at=(0, .12, z), bevel=.012)


# the plate over the back, cut out for the neck: (y, x of its rear edge, x of its front edge) from the middle to the side
BACK = [(0, -.305, -.045), (.285, -.294, .175), (.400, -.290, .195), (.478, -.215, .135)]


def body(B):
    # ---- hips: three lames, and a pointed plate in front
    B.chunk('pelvis', [(-.14, .30, .34, .08), (.0, .42, .52, .10), (.10, .42, .50, .10)], 'dark')
    for z, a, b in ((-.055, .555, .665), (.010, .525, .635), (.075, .495, .605)):
        B.chunk('pelvis', [(z - .014, a, b, .13), (z + .066, a - .040, b - .040, .12)], 'metal', bevel=.009)
    B.lathe('pelvis', [(0, .052), (.018, .052), (.030, .034)], 'brass', axis='x', at=(.242, 0, .118), n=8, bevel=.004)
    t = [(-.135, .070), (.135, .070), (.125, -.130), (.0, -.265), (-.125, -.130)]
    plate(B, 'pelvis', t, .040, 'paint', plane='yz', at=(.292, 0, .010), r=(0, 5, 0))
    B.prism('pelvis', [(-.024, .070), (.024, .070), (.024, -.190), (.0, -.222), (-.024, -.190)], .048, 'white', plane='yz', at=(.292, 0, .010), r=(0, 5, 0), bevel=.004)
    B.box('pelvis', (.16, .34, .18), 'metal', at=(-.26, 0, .0), bevel=.02, taper=.9)

    # ---- torso
    B.chunk('torso', [(-.02, .40, .50, .10), (.14, .46, .62, .12), (.36, .60, .92, .16), (.62, .56, .92, .16), (.74, .40, .70, .12, -.04)], 'dark')
    for s in (1, -1):
        # belly plate
        rings = []
        for z, xf, yw, xs in ((.020, .285, .245, .19), (.120, .345, .285, .22), (.215, .390, .325, .24)):
            rings.append([(xf, 0, z), (xf - .045, yw * .60, z), (xs, yw, z), (xs - .14, yw, z), (xs - .14, 0, z)])
        B.loft('torso', rings, 'metal', side=s, bevel=.012)
        # breastplate: two flat faces that meet in a ridge
        rings = []
        for z, xf, yw, xs in ((.185, .385, .335, .25), (.290, .465, .420, .29), (.420, .490, .475, .28), (.530, .440, .480, .25), (.600, .350, .400, .18)):
            rings.append([(xf, .010, z), (xf - .055, yw * .58, z), (xs, yw, z), (xs - .16, yw, z), (xs - .16, .010, z)])
        B.loft('torso', rings, 'paint', side=s, bevel=.018)
        # the chevron of the Knights
        B.prism('torso', [(.0, .510), (.0, .430), (.225, .313), (.262, .374)], .024, 'white', plane='yz', at=(.482, .0, .0), r=(0, 0, 12), side=s, bevel=.004)
        # stripes on the plate over the back, from the helmet to the corners
        half = [(front, y) for y, _, front in BACK] + [(rear, y) for y, rear, _ in BACK[::-1]]
        B.prism('torso', band(grow(half, -.012), (.075, .150), (-.150, .480), .062), .070, 'white', at=(0, 0, .782), r=(-8, 0, 0), side=s, bevel=.003)
        B.chunk('torso', [(.50, .54, .28, .05, -.02), (.72, .44, .25, .05, -.05)], 'metal', at=(.0, .335, 0), side=s, bevel=.014)
        B.chunk('torso', [(.02, .22, .06, .02), (.32, .30, .07, .03)], 'metal', at=(-.02, .40, 0), r=(-20, 0, 0), side=s, bevel=.014)
    B.box('torso', (.040, .032, .26), 'brass', at=(.470, 0, .345), r=(0, 7, 0), bevel=.008)
    # one painted plate over the back, like a flat roof. As five plates in a row it looked like the rings of a caterpillar
    # from above, and as two halves like the wing cases of a beetle
    for out, z0, z1, mat, bevel in ((.014, .770, .796, 'brass', .004), (0, .752, .812, 'paint', .010)):
        rings = []
        for sy, half in ((-1, BACK[:0:-1]), (1, BACK)):
            for y, rear, front in half:
                y += out if y == BACK[-1][0] else 0
                low = y * math.tan(math.radians(8))
                rings.append([(front + out, sy * y, z0 - low), (front + out, sy * y, z1 - low), (rear - out, sy * y, z1 - low), (rear - out, sy * y, z0 - low)])
        B.loft('torso', rings, mat, bevel=bevel)
    # collar: three rings around the neck of the helmet
    for z, r0, r1 in ((.470, .300, .274), (.523, .276, .252), (.576, .254, .234)):
        B.lathe('torso', [(z, r0), (z + .056, r1)], 'metal', at=(.220, 0, 0), n=12, bevel=.005)
    hoop(B, 'torso', .612, .632, .216, .240, 'brass', at=(.220, 0, 0), n=12)
    B.lathe('torso', [(.60, .20), (.634, .20)], 'dark', at=(.220, 0, 0), n=12)

    # ---- back: engine, frost tanks with brass hoops
    B.chunk('torso', [(.06, .20, .56, .06), (.18, .32, .70, .08), (.56, .32, .70, .08), (.68, .22, .58, .07)], 'metal', at=(-.40, 0, 0), bevel=.018)
    B.chunk('torso', [(.655, .25, .32, .05), (.675, .25, .32, .05)], 'brass', at=(-.40, 0, 0), bevel=.005)
    B.chunk('torso', [(.67, .23, .30, .05), (.735, .18, .25, .04)], 'paint', at=(-.40, 0, 0), bevel=.014)
    for k in range(5):
        B.box('torso', (.15, .022, .02), 'dark', at=(-.40, -.08 + k * .04, .738), bevel=.004, detail=1)
    for z in (.24, .43):
        B.lathe('torso', [(-.36, .05), (-.33, .09), (.33, .09), (.36, .05)], 'steel', axis='y', at=(-.60, 0, z), n=16, bevel=.008)
        for y in (-.27, 0, .27):
            B.lathe('torso', [(y - .018, .098), (y + .018, .098)], 'brass', axis='y', at=(-.60, 0, z), n=16, detail=1)
        for y in (.135, -.135):
            B.box('torso', (.012, .10, .035), 'glow', at=(-.691, y, z), bevel=.003)
    B.tube('torso', [(-.60, -.35, .43), (-.52, -.50, .50), (-.36, -.60, .46), (-.20, -.68, .34)], .038, 'rubber', ribs=1, detail=0)
    for s in (1, -1):
        tower(B, s)


def tower(B, s):
    """A chimney like the tower of a castle: straight walls, and battlements around the mouth."""
    k = dict(at=(-.42, .27, .60), r=(0, -10, 0), side=s)
    B.lathe('torso', [(-.02, .074), (.165, .060), (.190, .086), (.250, .086), (.245, .062), (.17, .050)], 'metal', n=12, bevel=.004, **k)
    hoop(B, 'torso', .176, .196, .062, .091, 'brass', n=12, **k)
    for i in range(6):
        a, w = math.radians(60 * i), math.radians(17)
        ring = [(q * math.cos(b), q * math.sin(b)) for q, b in ((.088, a - w), (.088, a + w), (.060, a + w), (.060, a - w))]
        B.loft('torso', [[(x, y, z) for x, y in ring] for z in (.240, .300)], 'metal', bevel=.004, **k)


def helm(B):
    h = 'head'
    B.lathe(h, [(-.06, .11), (.06, .115)], 'dark', n=10)
    # a great helm: straight walls and a flat top
    rings = []
    for z, f, b, w in ((-.020, .120, .140, .128), (.060, .142, .160, .150), (.225, .138, .158, .148), (.278, .112, .134, .122), (.296, .070, .095, .080)):
        ring = []
        for i in range(10):
            a = 2 * math.pi * i / 10
            c, q = math.cos(a), math.sin(a)
            ring.append(((f if c > 0 else b) * c, w * q, z))
        rings.append(ring)
    B.loft(h, rings, 'metal', bevel=.009)
    for s in (1, -1):
        # its face: two halves that meet in a ridge
        rings = []
        for z, xf, xm, wm, xs, w in ((-.050, .160, .120, .068, .03, .108), (.030, .200, .146, .090, .02, .142), (.115, .210, .152, .097, .0, .156), (.205, .188, .140, .092, .0, .154)):
            rings.append([(xf, .003, z), (xm, wm, z), (xs, w, z), (xs - .05, w - .004, z), (xs - .05, .003, z)])
        B.loft(h, rings, 'metal', side=s, bevel=.007)
        # sight, under a brass band
        B.prism(h, [(.213, .003), (.154, .098), (.044, .152), (.028, .136), (.116, .078), (.166, .003)], .036, 'glow', at=(0, 0, .148), side=s, bevel=.002)
        B.prism(h, [(.212, .0), (.153, .098), (.046, .161), (-.060, .164), (-.060, .134), (.046, .134), (.132, .078), (.170, .0)], .020, 'brass', at=(0, 0, .192), side=s, bevel=.004)
        for k in range(2):
            for j in range(3):
                B.box(h, (.020, .021, .013), 'dark', at=(.1775 - k * .0205, .035 + k * .034, .108 - j * .026), r=(0, 0, 31), side=s, bevel=.001, detail=1)
    B.box(h, (.018, .022, .190), 'brass', at=(.208, 0, .105), r=(0, -3, 0), bevel=.004)
    # a low painted comb with a brass foot that starts at the band
    B.prism(h, [(.122, .250), (.094, .312), (.0, .346), (-.108, .334), (-.180, .250), (-.120, .235)], .034, 'paint', plane='xz', bevel=.008)
    B.prism(h, [(.186, .186), (.152, .262), (.104, .292), (.0, .316), (-.112, .304), (-.188, .232), (-.120, .210), (.100, .190)], .044, 'brass', plane='xz', bevel=.004)


# a plate of the shoulder: x along the body, y outward
LAME = [(-.215, -.125), (.215, -.125), (.275, -.065), (.275, .065), (.190, .150), (-.190, .150), (-.275, .065), (-.275, -.065)]
LEFT = [(-.215, -.125), (.150, -.125), (.205, -.070), (.205, .050), (.120, .150), (-.190, .150), (-.275, .065), (-.275, -.065)]  # shorter in front, where the shield is


def shoulders(B):
    for S, s in (('L', 1), ('R', -1)):
        p = 'pad' + S
        B.lathe(p, [(-.16, .10), (0, .17), (.10, .13)], 'dark', n=14)
        for z, y, tilt, g, mat in ((-.055, .150, -72, .84, 'metal'), (.050, .115, -48, .93, 'metal'), (.150, .030, -20, 1, 'paint')):
            plate(B, p, [(x * g, q * g) for x, q in (LEFT if s > 0 else LAME)], .046, mat, at=(0, y, z), r=(tilt, 0, 0), side=s, bevel=.010, rim=.016)
        # a guard that stands up beside the neck
        plate(B, p, [(-.17, -.04), (.17, -.04), (.19, .03), (.11, .095), (-.13, .100), (-.19, .03)], .028, 'metal', plane='xz', at=(-.005, -.120, .215), r=(10, 0, 0), side=s, rim=.011)


def arms(B):
    for S, s in (('L', 1), ('R', -1)):
        u = 'armU' + S
        B.lathe(u, [(.05, .11), (-.10, .13), (-.26, .115), (-.35, .10)], 'dark', n=12)
        B.lathe(u, [(-.300, .120), (-.290, .142), (-.140, .150), (-.130, .130)], 'metal', n=10, bevel=.006)
        B.lathe(u, [(-.160, .156), (-.138, .158)], 'brass', n=10, detail=1)
    # ---- left: the arm behind the shield
    f = 'armFL'
    B.lathe(f, [(-.10, .10), (.10, .10)], 'steel', axis='y', n=14, bevel=.01)
    B.chunk(f, [(-.36, .18, .18, .05), (-.24, .23, .23, .06), (-.04, .22, .22, .06)], 'metal', bevel=.016)
    B.chunk(f, [(-.48, .13, .13, .035), (-.40, .17, .16, .045), (-.34, .14, .14, .04)], 'dark', bevel=.014)
    # ---- right: the elbow in front of the cannon
    f = 'armFR'
    B.lathe(f, [(-.10, .10), (.10, .10)], 'steel', axis='y', n=14, bevel=.01)
    B.chunk(f, [(-.20, .28, .28, .07), (-.06, .29, .29, .07), (.03, .20, .20, .05)], 'metal', bevel=.018)
    fan = [(-.150, .050), (-.080, .145), (.050, .115), (.110, .0), (.050, -.115), (-.080, -.145), (-.150, -.050)]
    plate(B, f, fan, .034, 'metal', plane='xz', at=(-.01, .155, -.02), r=(0, 0, 8), side=-1, rim=.013)


def cannon(B):
    w = 'weapon'  # origin at the wrist, barrel along +X
    B.chunk(w, [(-.34, .26, .26, .07), (-.26, .33, .33, .08), (.06, .33, .33, .08), (.12, .26, .26, .07)], 'metal', axis='x', bevel=.018)
    for x in (-.255, .035):
        B.chunk(w, [(x, .344, .344, .084), (x + .026, .344, .344, .084)], 'brass', axis='x', bevel=.004, detail=1)
    # a painted plate on top, shaped like a small shield
    plate(B, w, [(-.30, -.115), (-.30, .115), (.06, .130), (.170, .090), (.285, .0), (.170, -.090), (.06, -.130)], .052, 'paint', at=(0, 0, .185), r=(0, 3, 0), bevel=.010)
    for s in (1, -1):
        B.prism(w, [(-.045, .0), (.030, .0), (-.080, .122), (-.155, .120)], .064, 'white', at=(0, 0, .185), r=(0, 3, 0), side=s, bevel=.003)
        B.lathe(w, [(-.20, .035), (-.18, .05), (.22, .05), (.24, .035)], 'steel', axis='x', at=(0, .185, -.05), side=s, n=10, detail=1)
        B.box(w, (.10, .012, .05), 'glow', at=(.0, .168, .06), side=s, bevel=.003)
    # the barrel of a bombard: hoops around it, and a mouth that opens like a bell
    B.lathe(w, [(.08, .112), (.38, .100), (.46, .108), (.525, .146), (.560, .156), (.590, .150), (.578, .098), (.46, .080)], 'steel', axis='x', n=16, bevel=.005)
    B.lathe(w, [(.47, .082), (.485, .082)], 'glow', axis='x', n=14)
    for x, r in ((.130, .122), (.225, .118), (.320, .114)):
        B.lathe(w, [(x, r), (x + .040, r)], 'metal', axis='x', n=16)
    hoop(B, w, .425, .447, .090, .117, 'brass', axis='x')
    hoop(B, w, .546, .568, .120, .164, 'brass', axis='x')
    B.tube(w, [(-.30, .0, .10), (-.38, -.10, .20), (-.30, -.20, .16), (-.16, -.19, .04)], .03, 'rubber', ribs=1)


def legs(B):
    for S, s in (('L', 1), ('R', -1)):
        u, l, f = 'legU' + S, 'legL' + S, 'foot' + S
        B.chunk(u, [(-.34, .24, .22, .06), (-.10, .28, .26, .07), (.08, .24, .22, .06)], 'dark')
        keel(B, u, [(-.300, .175, .085, .118, .02), (-.150, .215, .110, .145, .02), (.030, .190, .100, .130, .02)], 'metal', bevel=.014)
        # a pointed plate hangs over the outside of the thigh
        t = [(-.135, .085), (.135, .085), (.145, -.120), (.0, -.290), (-.145, -.120)]
        plate(B, u, t, .042, 'paint', plane='xz', at=(.01, .178, .0), r=(4, 0, 0), side=s, bevel=.010)
        # pointed knee with a fan on the outside
        B.lathe(l, [(-.14, .115), (.14, .115)], 'steel', axis='y', n=16, bevel=.012)
        keel(B, l, [(-.135, .175, .095, .098, .04), (.0, .250, .125, .145, .04), (.125, .170, .090, .105, .04)], 'paint2', bevel=.016)
        fan = [(-.150, .050), (-.085, .140), (.030, .115), (.100, .0), (.030, -.115), (-.085, -.140), (-.150, -.050)]
        plate(B, l, fan, .034, 'metal', plane='xz', at=(.0, .160, .0), r=(0, 0, 10), side=s, rim=.013)
        B.lathe(l, [(.0, .042), (.022, .042), (.036, .024)], 'brass', axis='y', at=(.0, .176, .0), side=s, n=8, detail=1)
        # greave, ridged like a ship's bow, with a brass edge at the ankle
        keel(B, l, [(-.385, .215, .080, .178, -.170), (-.290, .232, .090, .186, -.180), (-.160, .220, .085, .170, -.172), (-.040, .160, .060, .130, -.130)], 'metal', bevel=.018)
        keel(B, l, [(-.396, .230, .086, .188, -.178), (-.362, .232, .088, .189, -.179)], 'brass', bevel=.005)
        for q in (1, -1):
            B.lathe(l, [(-.36, .026), (-.06, .026)], 'dark', at=(-.182, .07 * q, 0), n=8, detail=1)
        # broad shoe: overlapping lames down to a blunt point
        B.chunk(f, [(-.09, .40, .38, .10), (.02, .30, .30, .08), (.08, .22, .22, .06)], 'metal', bevel=.018)
        B.chunk(f, [(-.17, .50, .42, .12), (-.09, .46, .40, .11)], 'metal', bevel=.016)
        for x0, w0, h0, x1, w1, h1 in ((.10, .400, .190, .215, .365, .160), (.190, .375, .160, .300, .320, .125), (.275, .335, .125, .400, .180, .060)):
            B.chunk(f, [(x0, w0, h0, .05, 0, h0 / 2 - .165), (x1, w1, h1, .04, 0, h1 / 2 - .165)], 'metal', axis='x', bevel=.010)
        B.prism(f, [(.110, .205), (.090, .205), (.090, -.205), (.110, -.205)], .205, 'brass', at=(0, 0, -.060), bevel=.004, detail=1)
        B.chunk(f, [(-.34, .16, .07, .02, 0, -.13), (-.18, .20, .12, .03, 0, -.105)], 'metal', axis='x', bevel=.014)


def model(B):
    body(B)
    helm(B)
    shoulders(B)
    arms(B)
    shield(B)
    cannon(B)
    legs(B)
