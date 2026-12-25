"""What all profile pictures share: the lamps, the dark background, the camera, and light that is painted in last.

They are one set. The subject stands in a dark room: a narrow lamp from the front, a strong edge from behind, and a
patch of lit smoke with thin inlaid lines, like those of the arena floor. What differs is in the table of each picture.
"""
import math, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../forge/units'))
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter
import portrait, preview

DARK = (14, 17, 23)  # the background, away from the light
LINE = 21  # how much lighter an inlaid line is
SUN, FLAME, SKY = (1, .93, .83), (1, .66, .38), (.70, .83, 1)  # colors of the lamps
CENTER = Vector((0, 0, 1.4))  # what the lamps point at: the head of a soldier


def lamps(s, key=SUN, rim=SKY, front=520, back=900, size=1, side=1):
    """A narrow lamp from the front and strong edges from behind. size: how much larger than a soldier the subject is.
    side: -1 puts the lamp in front on the other side."""
    w = s.world = bpy.data.worlds.new('w')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (.30, .36, .46, 1)
    bg.inputs[1].default_value = .13

    def area(at, spread, power, col):
        l = bpy.data.lights.new('a', 'AREA')
        l.energy, l.color, l.size = power * size * size, col, spread * size
        o = bpy.data.objects.new('a', l)
        o.location = Vector((at[0], at[1] * side, at[2])) * size
        o.rotation_euler = (CENTER * size - o.location).to_track_quat('-Z', 'Y').to_euler()
        s.collection.objects.link(o)
    area((2.4, -3.8, 3.8), .9, front, key)
    area((3.6, 2.8, 1.2), 3.0, 30, (.60, .74, 1))  # soft fill
    area((-3.0, 2.6, 2.6), 1.2, back, rim)
    area((-2.8, -2.8, 2.8), .9, back * .55, rim)
    area((-1.2, .2, 5.0), 1.2, back * .35, rim)


def lamp(at, power, col, size=.12):
    """A small light in the scene, for example where a shot leaves the barrel."""
    l = bpy.data.lights.new('p', 'POINT')
    l.energy, l.color, l.shadow_soft_size = power, col, size
    o = bpy.data.objects.new('p', l)
    o.location = at
    bpy.context.scene.collection.objects.link(o)


def grid(n):
    y, x = np.mgrid[0:n, 0:n] / n
    return x, y


def smoke(n, seed, base=4):
    """Soft clouds, 0 to 1."""
    r = np.random.default_rng(seed)
    a, k, amp = np.zeros((n, n), np.float32), base, 1.0
    while k < 65:
        g = Image.fromarray((r.random((k + 1, k + 1)) * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
        a += np.asarray(g, np.float32) / 255 * amp
        k, amp = k * 2, amp * .55
    a -= a.min()
    return a / a.max()


def inlay(kind, res):
    """The lines behind the subject, 0 to 1. A soldier has those of the floor tile that makes it."""
    n = res * 3
    im = Image.new('L', (n, n))
    d = ImageDraw.Draw(im)
    w = round(n * .009)
    if kind == 'grid':
        for i in range(1, 5):
            d.line([(n * i / 5, 0), (n * i / 5, n)], 255, w)
            d.line([(0, n * i / 5), (n, n * i / 5)], 255, w)
    elif kind == 'chevron':
        for i in range(-2, 5):
            o = n * i * .28
            d.line([(-n * .1, o + n * .5), (n * .5, o), (n * 1.1, o + n * .5)], 255, w, joint='curve')
    elif kind == 'hex':
        r = n * .20
        for row in range(-1, 6):
            for col in range(-1, 5):
                cx, cy = (col + (row % 2) / 2) * r * math.sqrt(3), row * r * 1.5
                d.line([(cx + r * math.sin(math.radians(q)), cy + r * math.cos(math.radians(q))) for q in range(0, 361, 60)], 255, w)
    elif kind in ('target', 'ring'):
        for r in (.20, .34, .48, .62) if kind == 'target' else (.40, .47):
            d.ellipse([n * (.5 - r), n * (.46 - r), n * (.5 + r), n * (.46 + r)], outline=255, width=w)
        if kind == 'target':
            d.line([(n * .5, 0), (n * .5, n)], 255, w)
            d.line([(0, n * .46), (n, n * .46)], 255, w)
    return np.asarray(im.resize((res, res), Image.LANCZOS), np.float32) / 255


def background(res, glow, where=(.6, .32), lines=None, seed=1, reach=.62):
    """Dark smoke with one soft light in it. glow: its color, where: its place from the upper left."""
    x, y = grid(res)
    near = np.clip(1 - np.hypot(x - where[0], y - where[1]) / reach, 0, 1) ** 1.5
    c = smoke(res, seed)
    k = np.clip(near * (.55 + .75 * c) + .10 * c, 0, 1)[..., None]
    a = np.array(DARK) * (1 - k) + np.array(glow) * k
    a += (inlay(lines, res) * (1.28 - .8 * np.hypot(x - .52, y - .42)) * LINE)[..., None] * (.92, 1, 1.13)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def camera(s, at, width, az, el):
    """Looks at a point from `az` degrees around it and `el` above; `width` of the world fits in the picture there."""
    preview.VIEWS['picture'] = (az, el)
    preview.camera(s, 'picture', at, width)
    bpy.context.view_layer.update()


def shoot(s, res, spp):
    s.render.film_transparent = True
    s.render.image_settings.color_mode = 'RGBA'
    s.cycles.samples = spp
    s.render.resolution_x = s.render.resolution_y = res
    s.render.filepath = f = os.path.join(tempfile.mkdtemp(), 'look.png')
    bpy.ops.render.render(write_still=True)
    return Image.open(f).convert('RGBA')


def finish(s, at, S, res, spp, shade=True):
    """The picture of the scene as it stands. S: the table of the picture. shade: darker toward the bottom."""
    camera(s, at, S['width'], S['az'], S['el'])
    look = shoot(s, res, spp)
    if shade:
        look = portrait.grade(look)
    im = background(res, **S['behind'])
    im.paste(look, (0, 0), look)
    return im


# ---- light that is painted into the finished picture

def spot(p):
    """Where a point of the world is in the picture, 0 to 1 from the upper left."""
    s = bpy.context.scene
    v = world_to_camera_view(s, s.camera, Vector(p))
    return np.array((v.x, 1 - v.y))


def add(im, light):
    """Adds light to a picture. It rolls off before white."""
    a = np.asarray(im.convert('RGB'), np.float32) / 255
    return Image.fromarray(((1 - (1 - a) * np.exp(-light)) * 255).clip(0, 255).astype(np.uint8))


def fire(im, at, along, length, width, seed=3, core=(1, .88, .66), edge=(1, .47, .18)):
    """A tongue of fire from `at` in the direction `along`. Everything is a share of the picture."""
    x, y = grid(im.width)
    d = along / np.hypot(*along)
    u = ((x - at[0]) * d[0] + (y - at[1]) * d[1]) / length
    v = (-(x - at[0]) * d[1] + (y - at[1]) * d[0]) / width
    w = np.clip(1 - np.abs(u - .35) / .65, 0, 1) ** .8 * (1 + .9 * (smoke(im.width, seed, 8) - .5))
    out = u > -.05
    body = np.exp(-(v / np.maximum(.55 * w, .02)) ** 2) * out * np.clip(1.05 - u, 0, 1)
    hot = np.exp(-(v / np.maximum(.24 * w, .01)) ** 2) * out * np.clip(.8 - u, 0, 1)
    air = np.exp(-((u - .25) ** 2 / .8 + v ** 2 / 3.2))
    return add(im, (body * 1.3 + air * .28)[..., None] * np.array(edge) + (hot * 3.5)[..., None] * np.array(core))


def lens(im, at, r, col=(1, .40, .24)):
    """Light in a lens of radius `r`: a hot middle, a soft halo and a thin streak to both sides."""
    x, y = grid(im.width)
    u, v = (x - at[0]) / r, (y - at[1]) / r
    d = np.hypot(u, v)
    light = 1.4 * np.exp(-(d / .6) ** 2) + .26 * np.exp(-(d / 2.6) ** 2) + .5 * np.exp(-(v / .09) ** 2 - np.abs(u) / 2.2)
    return add(im, light[..., None] * np.array(col) + 1.3 * np.exp(-(d / .32) ** 2)[..., None])


def sparks(im, at, count, reach, toward=0, open=360, fall=.25, seed=1, col=(1, .70, .36)):
    """Short bright streaks that fly off `at` and fall. toward, open: the middle and the width of the fan, in degrees."""
    n, k = im.width, 2
    layer = Image.new('L', (n * k, n * k))
    d = ImageDraw.Draw(layer)
    r = np.random.default_rng(seed)
    for _ in range(count):
        a = math.radians(toward + open * (r.random() - .5))
        way = np.array((math.cos(a), math.sin(a)))
        q = reach * r.random() ** .7
        p = np.array(at) + q * way + (0, fall * q * q / reach)
        e = p + (.012 + .05 * r.random() * q / reach) * (way + (0, 2 * fall * q / reach))
        d.line([tuple(p * n * k), tuple(e * n * k)], int(255 * r.uniform(.35, 1)), max(1, round(n * k * r.uniform(.0025, .006))))
    sharp = layer.resize((n, n), Image.LANCZOS)
    a, g = (np.asarray(i, np.float32)[..., None] / 255 for i in (sharp, sharp.filter(ImageFilter.GaussianBlur(n * .012))))
    return add(im, (a * 2.2 + g * 1.6) * np.array(col))
