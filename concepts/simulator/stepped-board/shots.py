"""Renders the Stepped Board stills. python shots.py <outDir> [shot,shot] [--draft]
Needs the bpy, numpy and pillow packages. Shots: full, tiles, bunker, battle."""
import math, os, random, sys, time
import bpy
import board as B
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1]
WANT = sys.argv[2].split(',') if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else ['full', 'tiles', 'bunker', 'battle']
DRAFT = '--draft' in sys.argv
W, H = 1920, 1080
os.makedirs(OUT, exist_ok=True)


def shoot(s, x, y, zoom, w=W, h=H, spp=48, z=0.):
    k = .5 if DRAFT else 1
    B.camera(s, x, y, zoom * k, int(w * k), int(h * k), z)
    s.cycles.samples = 12 if DRAFT else spp
    s.render.filepath = f'/tmp/_sb_{os.getpid()}.png'
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print('rendered', w, h, f'{time.time() - t:.0f}s', flush=True)
    return Image.open(s.render.filepath).convert('RGB').resize((w, h), Image.LANCZOS)


def bloom(im, amount=.55):
    """Small glow on the brightest pixels only (shots and lamps)."""
    q = im.resize((im.width // 4, im.height // 4), Image.BILINEAR).point(lambda v: max(0, v - 175) * 3)
    q = q.filter(ImageFilter.GaussianBlur(4)).resize(im.size, Image.BILINEAR).point(lambda v: int(v * amount))
    return ImageChops.screen(im, q)


def font(px):
    return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', px)


def label(im, text, x=28, y=None, px=24):
    d = ImageDraw.Draw(im, 'RGBA')
    f = font(px)
    w = d.textlength(text, font=f)
    y = im.height - 28 - px - 20 if y is None else y
    d.rectangle((x, y, x + w + 28, y + px + 20), fill=(8, 10, 14, 215))
    d.text((x + 14, y + 8), text, font=f, fill=(226, 232, 240))


def save(im, name):
    im.save(f'{OUT}/{name}.jpg', quality=93)


def squad(rnd, team, x, y, yaw, n, kinds, cols=5, gap=2.0):
    for i in range(n):
        a = math.radians(yaw)
        fx, fy = -(i // cols) * gap, (i % cols - (cols - 1) / 2) * gap
        fx, fy = fx + rnd.uniform(-.35, .35), fy + rnd.uniform(-.35, .35)
        B.unit(kinds[i % len(kinds)], team, x + fx * math.cos(a) - fy * math.sin(a), y + fx * math.sin(a) + fy * math.cos(a), yaw + rnd.uniform(-8, 8), 'run', rnd.random() * .95)


def full():
    s = B.stage()
    # each player's start tile (START.tile rotated a quarter turn per player) plus some expansions
    starts = [((1, 7), 0), ((0, 1), 1), ((6, 0), 2), ((7, 6), 3)]
    more = [((2, 6), 0), ((3, 5), 0), ((1, 3), 1), ((5, 1), 2), ((6, 4), 3), ((4, 3), 2)]
    B.board([dict(tile=t, team=o) for t, o in starts + more])
    r = random.Random(4)
    squad(r, 0, -31, -47, 70, 25, ['brute', 'trooper', 'raider', 'trooper'])
    squad(r, 0, -58, -78, 60, 20, ['trooper', 'raider'])
    squad(r, 1, -50, 22, -20, 25, ['raider', 'trooper'])
    squad(r, 1, -84, 40, -60, 15, ['trooper'])
    squad(r, 2, 22, 32, -130, 25, ['brute', 'raider', 'trooper'])
    squad(r, 2, 52, 76, -110, 15, ['trooper', 'raider'])
    squad(r, 3, 48, -26, 150, 25, ['raider', 'trooper', 'brute'])
    squad(r, 3, 80, -40, 120, 15, ['trooper'])
    im = bloom(shoot(s, 0, 1, 5.75, spp=64))
    label(im, 'Stepped Board: full board', 14, px=19)
    save(im, '1-full-board')


NAMES = ['Outer ring: Trooper', 'Second ring: Raider', 'Third ring: Brute', 'Center: Sniper']


def tiles():
    s = B.stage()
    B.board()
    for i, (k, y) in enumerate((('trooper', 5.5), ('raider', 5.5), ('brute', 5.5))):
        B.unit(k, 0, (i - 3.5) * 25 + 7.5, 12.5 + y - 12, -60)
    strip = shoot(s, -50, 12.5, 1920 / 101.5, W, 470, z=1.7)
    im = Image.new('RGB', (W, H), (6, 7, 10))
    im.paste(strip, (0, 0))
    # the same rim corner of each tile, close up
    for i in range(4):
        z = i * B.LOOK['step']
        c = shoot(s, (i - 3.5) * 25 - 7.4, 12.5 - 7.6, 40, 474, 598, z=z)
        im.paste(c, (i * 482, 482))
    for i, n in enumerate(NAMES):
        label(im, n, i * 482 + 12, H - 58, 22)
    label(im, 'Stepped Board: one tile of each ring, left to right as they sit on the map', 12, 12, 22)
    save(im, '2-tile-close-ups')


def bunker():
    """Outer ring Trooper bunker with its lift rising, and across the step a second ring Raider bunker with its lift up."""
    s = B.stage()
    B.board([dict(tile=(0, 4), team=0, lift=.45, at=(4.6, 4.2)), dict(tile=(1, 4), team=0, lift=1, at=(-3.6, 4.2))])
    r = random.Random(3)
    x, y = -82.9, -8.3
    low = -2.4 * .55 + .03
    B.unit('trooper', 0, x - .85, y - 1.45, -95, 'idle', .1, z=low)
    B.unit('trooper', 0, x + .85, y - 1.55, -85, 'idle', .6, z=low)
    # the squads that came up before them
    for i, (dx, dy) in enumerate(((-.9, -5.6), (.9, -6.2), (-1.5, -8.8), (.6, -9.2), (2.6, -9.6), (-.4, -12), (1.9, -12.4))):
        B.unit('trooper', 0, x + dx, y + dy, -78 + r.uniform(-12, 12), 'run', r.random() * .9)
    x = -66.1
    B.unit('raider', 0, x - .85, y - 1.4, -92, 'idle', .1)
    B.unit('raider', 0, x + .85, y - 1.5, -88, 'idle', .5)
    for i, (dx, dy) in enumerate(((-.9, -5.0), (1.0, -5.8), (0, -8.6), (2.2, -8.9), (1.0, -11.8), (3.6, -11.6))):
        B.unit('raider', 0, x + dx, y + dy, -70 + r.uniform(-12, 12), 'run', r.random() * .8)
    im = bloom(shoot(s, -74.6, -12.4, 52, z=.8))
    label(im, 'Stepped Board: bunker. Units ride the lift up and walk out the front', px=20)
    save(im, '3-bunker')


def battle():
    """Blue pushes onto the center plateau against red, on the corner where the third ring steps up to the center."""
    s = B.stage()
    B.board([dict(tile=(3, 5), team=0, lift=1, at=(-5.6, 2.4)), dict(tile=(4, 3), team=1, lift=.5, at=(5, 1))])
    r = random.Random(11)
    kinds = ['trooper', 'raider', 'trooper', 'brute', 'trooper', 'raider', 'brute']
    army = {0: [], 1: []}
    bx, by = -18.1, -35.1   # blue's bunker, kept clear
    cx, cy, ang = -14, -20, math.radians(28)   # middle of the fight and the direction blue attacks in
    ux, uy = math.cos(ang), math.sin(ang)
    for team, sgn in ((0, -1), (1, 1)):
        for row in range(7):
            for i in range(17):
                side = (i - 8) * 1.95 + (row % 2) * .95 + r.uniform(-.4, .4)
                deep = 3.0 + row * 2.0 + r.uniform(-.5, .5) + abs(side) ** 1.6 * .045 + 1.2 * math.sin(i * .8 + team * 2)
                if r.random() < .08 + row * .07:
                    continue
                x, y = cx + sgn * deep * ux - side * uy, cy + sgn * deep * uy + side * ux
                if x * x + y * y < 5 ** 2 or (abs(x - bx) < 4.2 and -6.5 < y - by < 4.2):
                    continue
                k = kinds[r.randrange(7)]
                yaw = math.degrees(ang) + (0 if team == 0 else 180) + r.uniform(-14, 14)
                firing = row < 3
                B.unit(k, team, x, y, yaw, 'fire' if firing else 'run', r.choice((0, .08, .17)) if firing else r.random() * .9)
                army[team].append((x, y, yaw, k, firing))
    for dx in (-.95, .95):
        B.unit('brute', 0, bx + dx, by - 1.5, -90, 'idle', .3)
    for i in range(12):  # the fallen lie between the lines
        t = i % 2
        side, deep = r.uniform(-12, 12), r.uniform(-2.5, 2.5)
        B.unit(kinds[r.randrange(7)], t, cx + deep * ux - side * uy, cy + deep * uy + side * ux, r.uniform(0, 360), 'death', .95)
    hot = B.mat('hot', (0, 0, 0), .5, emit=(1, .56, .20), power=5)
    cold = B.mat('cold', (0, 0, 0), .5, emit=(.25, .66, 1), power=5)
    for team in (0, 1):
        foes = [u for u in army[1 - team] if u[4]]
        for x, y, yaw, k, firing in army[team]:
            if not firing or r.random() > .5:
                continue
            fx, fy = min(foes, key=lambda u: (u[0] - x) ** 2 + (u[1] - y) ** 2 + r.uniform(0, 30))[:2]
            m, big = (cold, 1.7) if k == 'brute' else (hot, 1)
            a, b = B.Vector((x, y, B.ground(x, y) + 1.05)), B.Vector((fx, fy, B.ground(fx, fy) + .9))
            d = (b - a).normalized()
            q = r.uniform(.25, .8)
            streak(a + (b - a) * q, d, 1.5 * big, .035 * big, m)
            if r.random() < .6:
                streak(a + d * 1.0, d, .6 * big, .1 * big, m)   # muzzle flash
            if r.random() < .35:
                for _ in range(5):                                # hit sparks
                    v = B.Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(.1, 1))).normalized()
                    streak(b - d * .5 + v * .4, v, .35, .03, m)
    im = bloom(shoot(s, -13, -18, 27, z=4))
    label(im, 'Stepped Board: battle on the step up to the center', y=28)
    save(im, '4-battle')


def streak(p, d, length, rad, m):
    side = d.cross(B.Vector((0, 0, 1))).normalized() * rad
    up = d.cross(side).normalized() * rad
    a, b = p - d * length / 2, p + d * length / 2
    v = [a, p + side, p + up, p - side, p - up, b]
    B.obj('streak', [tuple(q) for q in v], [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1), (5, 2, 1), (5, 3, 2), (5, 4, 3), (5, 1, 4)], m)


for w in WANT:
    globals()[w]()
