"""The signs of the order keys as pieces of folded steel, from the same outlines as the flat ones in src/ui/icons.ts.
python signs.py [name ...] [--spp 64] [--out folder]   (all of them: public/forge/signs.webp and mouse.webp, some: a picture each in the folder)

Every outline becomes a plate of its own. Where a lit one and one turned away share an edge, the steel is folded: that edge is
the highest, and both plates slope down from it. So the light makes the two shades that the flat signs only paint.
"""
import argparse, json, math, os, re, subprocess, sys, tempfile
import xml.etree.ElementTree as ET
import bpy  # first, the others come with it
import bmesh
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon
from PIL import Image, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '../../..'))
# the same numbers are in src/ui/steelSigns.ts: pixels of a sign on the sheet, signs side by side, and how much of the 24 x 24 grid one shows, so that its shadow has room
CELL, COLUMNS, SHOWS = 160, 8, 30
# shown larger than a key: a file of its own, this many pixels for the same part of the grid, and the steel of what is turned away. The palm of the mouse is dark, so its buttons stand out
LARGE = {'mouse': (480, '#39424c')}
# in units of the grid: how high a fold is, how high the lowest edge, how steep a plate may be, and how far edges are rounded
FOLD, LOW, STEEP, ROUND = 3.1, 1.0, .58, .24
PLATE = .72  # a plate without a fold lies flat, at this share of the height of a fold
TILT = 20  # degrees the camera looks from below the middle, which shows how thick the steel is
LIT, AWAY = '#dde2e8', '#a6b0bc'
RED = '#d25d52', '#994a43'  # the same for parts of class r
METAL, ROUGH = .82, .32


# ---- outlines out of SVG

def path(d):
    """The outlines of a path, each with whether it is closed. Curves become short lines."""
    at, start, line, out, i = (0, 0), (0, 0), [], [], 0
    gap, digits = re.compile(r'[\s,]*'), re.compile(r'-?(?:\d+\.?\d*|\.\d+)')

    def number(flag=False):  # the two flags of an arc may stick to what follows
        nonlocal i
        i = gap.match(d, i).end()
        end = i + 1 if flag else digits.match(d, i).end()
        value, i = float(d[i:end]), end
        return value

    def point(rel):
        x, y = number(), number()
        return (at[0] + x, at[1] + y) if rel else (x, y)

    while (i := gap.match(d, i).end()) < len(d):
        command, i = d[i], i + 1
        kind, rel, first = command.upper(), command.islower(), True
        if kind == 'Z':
            out.append((line, True))
            line, at = [], start
            continue
        while first or ((i := gap.match(d, i).end()) < len(d) and not d[i].isalpha()):
            if kind == 'M' and first:
                if line:
                    out.append((line, False))
                at = start = point(rel)
                line = [at]
            else:
                line = line or [start]
                if kind in 'ML':
                    line.append(point(rel))
                elif kind == 'H':
                    line.append((number() + rel * at[0], at[1]))
                elif kind == 'V':
                    line.append((at[0], number() + rel * at[1]))
                elif kind == 'A':
                    r, _, _, large, sweep = number(), number(), number(), number(True), number(True)
                    line += arc(at, point(rel), r, large, sweep)
                elif kind == 'C':
                    line += curve(at, point(rel), point(rel), point(rel))
                else:
                    raise ValueError(f'{command} in {d}')
                at = line[-1]
            first = False
    return out + ([(line, False)] if line else [])


def arc(a, b, r, large, sweep):
    dx, dy = b[0] - a[0], b[1] - a[1]
    long = math.hypot(dx, dy)
    r = max(r, long / 2)
    h = math.sqrt(max(0, r * r - long * long / 4)) * (1 if large != sweep else -1)
    x, y = (a[0] + b[0]) / 2 - h * dy / long, (a[1] + b[1]) / 2 + h * dx / long
    a0, a1 = math.atan2(a[1] - y, a[0] - x), math.atan2(b[1] - y, b[0] - x)
    a1 += 2 * math.pi * ((sweep and a1 < a0) - (not sweep and a1 > a0))
    n = max(2, math.ceil(abs(a1 - a0) / math.radians(12)))
    return [(x + r * math.cos(a0 + (a1 - a0) * k / n), y + r * math.sin(a0 + (a1 - a0) * k / n)) for k in range(1, n + 1)]


def curve(a, b, c, d, n=8):
    return [tuple((1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * q + 3 * (1 - t) * t * t * r + t ** 3 * s for p, q, r, s in zip(a, b, c, d)) for t in (k / n for k in range(1, n + 1))]


def stroke(points, closed, wide):
    """A line of even width with sharp corners as an outline, and a hole in it if it is closed."""
    left, right, n = [], [], len(points)
    for i, p in enumerate(points):
        near = [points[k % n] for k in (i - 1, i + 1) if closed or 0 <= k < n]
        ways = [(Vector(p) - Vector(near[0])).normalized(), (Vector(near[-1]) - Vector(p)).normalized()] if len(near) == 2 else [(Vector(points[min(i + 1, n - 1)]) - Vector(points[min(i, n - 2)])).normalized()]
        across = [Vector((-w.y, w.x)) for w in ways]
        mean = (across[0] + across[-1]).normalized()
        k = wide / 2 / max(.3, mean.dot(across[0]))
        left.append((p[0] + mean.x * k, p[1] + mean.y * k))
        right.append((p[0] - mean.x * k, p[1] - mean.y * k))
    return [left, right] if closed else [left + right[::-1]]


def moved(e, m):
    for kind, args in re.findall(r'(\w+)\(([^)]*)\)', e.get('transform') or ''):
        v = [float(x) for x in re.split(r'[\s,]+', args.strip())]
        if kind == 'rotate':
            about = Matrix.Translation((*(v[1:] or (0, 0)), 0))
            m = m @ about @ Matrix.Rotation(math.radians(v[0]), 4, 'Z') @ about.inverted()
        else:
            m = m @ (Matrix.Translation((v[0], v[1], 0)) if kind == 'translate' else Matrix.Diagonal((v[0], v[-1], 1, 1)))
    return m


def area(line):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in edges(line))) / 2


def edges(line):
    return zip(line, line[1:] + line[:1])


def inside(p, line):
    return sum((a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] for a, b in edges(line)) % 2


def plates(e, m=Matrix()):
    """Every plate of a sign: whether it is turned away from the light, its outline, its holes and whether it is red."""
    m, out = moved(e, m), []
    if e.tag.endswith('path'):
        kind, loops = (e.get('class') or '').split(), []
        for line, closed in path(e.get('d')):
            if line[0] == line[-1]:
                line, closed = line[:-1], True
            loops += stroke(line, closed, float(e.get('stroke-width') or 2)) if 's' in kind else [line]
        loops = [[tuple((m @ Vector((*p, 0)))[:2]) for p in line] for line in loops]
        for line in sorted(loops, key=area, reverse=True):
            around = next((holes for _, outline, holes, _ in out if all(inside(p, outline) for p in line)), None)  # all of it, because neighbors touch and lines cross
            if around is None:
                out.append(('d' in kind, line, [], 'r' in kind))
            else:
                around.append(line)
    return out + [plate for child in e for plate in plates(child, m)]


# ---- steel

def fold(plate, others):
    """The longest edge that a plate shares with one that is turned the other way, as a point on it and its direction."""
    best, at = .4, None
    for other in others:
        if other[0] == plate[0]:
            continue
        for a, b in edges(plate[1]):
            way = Vector(b) - Vector(a)
            long = way.length
            if long < best:
                continue
            way /= long
            for ends in edges(other[1]):
                gone = [Vector(p) - Vector(a) for p in ends]
                if max(abs(g.x * way.y - g.y * way.x) for g in gone) > .06:
                    continue
                low, high = sorted(g.dot(way) for g in gone)
                if (both := min(long, high) - max(0, low)) > best:
                    best, at = both, (a, way)
    return at


def forge(plate, others, mats):
    away, outline, holes, red = plate
    over = .01 * others.index(plate)  # where two cross, one has to lie on top
    at = fold(plate, others)
    far = (lambda p: abs((p[0] - at[0][0]) * at[1].y - (p[1] - at[0][1]) * at[1].x)) if at else (lambda p: 0)
    slope = min(STEEP, (FOLD - LOW) / max(max(map(far, outline)), .01))
    top = FOLD if at else FOLD * PLATE
    bm, loops = bmesh.new(), [outline, *holes]
    verts = [bm.verts.new((p[0] - 12, 12 - p[1], top + over - slope * far(p))) for line in loops for p in line]
    for triangle in tessellate_polygon([[Vector((*p, 0)) for p in line] for line in loops]):
        bm.faces.new([verts[i] for i in triangle])
    bmesh.ops.dissolve_limit(bm, angle_limit=.01, verts=bm.verts, edges=bm.edges)
    for v in bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])['geom']:
        if isinstance(v, bmesh.types.BMVert):
            v.co.z = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    upper = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(20) and max(v.co.z for v in e.verts) > .5]
    bmesh.ops.bevel(bm, geom=upper, offset=ROUND, offset_type='OFFSET', segments=2, profile=.6, affect='EDGES', clamp_overlap=True)
    mesh = bpy.data.meshes.new('plate')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mats[red][away])
    ob = bpy.data.objects.new('plate', mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---- the picture

def color(hexed):
    return *(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in (int(hexed[i:i + 2], 16) / 255 for i in (1, 3, 5))), 1


def steel(name, col):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    for key, value in {'Base Color': color(col), 'Metallic': METAL, 'Roughness': ROUGH}.items():
        m.node_tree.nodes['Principled BSDF'].inputs[key].default_value = value
    return m


def studio(spp):
    """One warm lamp at the upper left, like that of the buildings on the keys next to them, but higher: so shadows are short, and what is turned away stays light enough to be seen on a dark key."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine, s.cycles.samples, s.cycles.use_denoising = 'CYCLES', spp, True
    s.render.film_transparent, s.render.image_settings.color_mode = True, 'RGBA'
    s.render.resolution_x = s.render.resolution_y = CELL
    s.view_settings.view_transform, s.view_settings.look, s.view_settings.exposure = 'AgX', 'AgX - Medium High Contrast', -.05

    def add(name, data, place=Matrix()):
        ob = bpy.data.objects.new(name, data)
        ob.matrix_world = place
        s.collection.objects.link(ob)
        return ob

    lamp, at = bpy.data.lights.new('lamp', 'AREA'), Vector((-30, 36, 48))
    lamp.size, lamp.energy, lamp.color = 26, 46000, (1, .96, .90)
    add('lamp', lamp, Matrix.Translation(at) @ (-at).to_track_quat('-Z', 'Y').to_matrix().to_4x4())
    camera = bpy.data.cameras.new('camera')
    camera.type, camera.ortho_scale = 'ORTHO', SHOWS
    s.camera = add('camera', camera, Matrix.Translation((0, 0, 1)) @ Matrix.Rotation(math.radians(TILT), 4, 'X') @ Matrix.Translation((0, 0, 60)))
    ground = bpy.data.meshes.new('ground')
    ground.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    add('ground', ground).is_shadow_catcher = True
    # what the steel mirrors: bright toward the upper left, dark toward the lower right
    w = s.world = bpy.data.worlds.new('hall')
    w.use_nodes = True
    N, L = w.node_tree.nodes, w.node_tree.links
    at, toward, share, ramp = (N.new(f'ShaderNode{n}') for n in ('TexCoord', 'VectorMath', 'MapRange', 'ValToRGB'))
    toward.operation, toward.inputs[1].default_value, share.inputs[1].default_value = 'DOT_PRODUCT', Vector((-.55, .80, .25)).normalized(), -1
    for a, b in ((at.outputs['Generated'], toward.inputs[0]), (toward.outputs['Value'], share.inputs[0]), (share.outputs[0], ramp.inputs[0]), (ramp.outputs[0], N['Background'].inputs[0])):
        L.new(a, b)
    stops = [(0, .30), (.45, .33), (.62, .42), (.80, .70), (1, .45)]
    e = ramp.color_ramp.elements
    while len(e) < len(stops):
        e.new(.5)
    for stop, (where, light) in zip(e, stops):
        stop.position, stop.color = where, (light * .95, light * .98, light * 1.05, 1)
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*'); ap.add_argument('--spp', type=int, default=64); ap.add_argument('--out', default=tempfile.mkdtemp())
    a = ap.parse_args()
    listed = os.path.join(tempfile.mkdtemp(), 'shapes.json')
    subprocess.run(['npx', 'tsx', os.path.join(HERE, 'shapes.ts'), listed], cwd=ROOT, check=True)
    shapes = json.load(open(listed))
    s = studio(a.spp)
    mats = [(steel('lit', a), steel('away', b)) for a, b in ((LIT, AWAY), RED)]
    sheet = Image.new('RGBA', (COLUMNS * CELL, -(-(len(shapes) - len(LARGE)) // COLUMNS) * CELL))
    edge = Image.new('L', (CELL, CELL))  # a shadow that reaches the edge of its cell runs out there
    for k in range(9):
        edge.paste(round(255 * k / 8), (k, k, CELL - k, CELL - k))
    for i, (name, svg) in enumerate(shapes):
        if a.names and name not in a.names:
            continue
        size, away = LARGE.get(name, (CELL, None))
        sign = plates(ET.fromstring(svg))
        obs = [forge(plate, sign, [(mats[0][0], steel(name, away))] if away else mats) for plate in sign]
        s.render.filepath = os.path.join(a.out, f'{name}.png')
        s.render.resolution_x = s.render.resolution_y = size
        bpy.ops.render.render(write_still=True)
        look = Image.open(s.render.filepath)
        for ob in obs:
            bpy.data.objects.remove(ob)
        if name in LARGE:
            look = look.crop(look.getchannel('A').point(lambda v: 255 * (v > 6)).getbbox())
            look.save(os.path.join(a.out if a.names else os.path.join(ROOT, 'public/forge'), f'{name}.webp'), quality=92, method=6)
            continue
        look.putalpha(ImageChops.multiply(look.getchannel('A'), edge))
        sheet.paste(look, (i % COLUMNS * CELL, i // COLUMNS * CELL))
    if not a.names:
        out = os.path.join(ROOT, 'public/forge/signs.webp')
        sheet.save(out, quality=92, method=6)
        print('DONE', out, os.path.getsize(out))


if __name__ == '__main__':
    main()
