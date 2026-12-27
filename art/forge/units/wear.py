"""Dresses a unit in a finish of the collection, for its portrait. The numbers are the game's own: write them down with
`npx tsx tools/finishes.ts /tmp/finishes.json` first. What each of them means: src/render/three/forge/skins/finishes.ts,
and how the game paints them: dress.ts next to it. This is the same on finer models and in better light."""
import json, os, tempfile
import bpy
import numpy as np
from PIL import Image
import materials

TABLE = os.environ.get('FINISHES', '/tmp/finishes.json')
PATTERNS = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/forge/skins/patterns.webp'))
SIDE = 256  # of one pattern in that file
# the materials of a model that a finish repaints, and which of them it takes the color from. The others keep their distance to it
PARTS = {'plate': ('metal', 'metal steel heat brass'), 'trim': ('white', 'white'), 'cloth': ('dark', 'dark rubber')}
PAINT = ('paint', 'paint2')
SOFT = .03  # how far the three sides of a pattern fade into each other. In the game one of them wins, but on these finer models the border would look torn
# how a pattern gets into a picture, see `printed`: light and dark to this power, how far its lightest part is made to fit under white, and how much lighter its lines are than their color
CLEAR = dict(light=.6, fit=.5, ink=1.15)
PRINT = {}  # what the finish that was put on last prints on each material: how light every point is, against plain paint, and how much of it is line
# of the Howitzer's baked maps: where each material begins, by metalness and light, and its average light (HOWITZER in dress.ts)
BAKED = dict(metal=(.03, .08), light=(.05, .085), trim=(.20, .34), average=dict(plate=.112, trim=.45, cloth=.037))


def table():
    return json.load(open(TABLE))


def light(c):
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]


def hexed(c):
    v = [min(1, max(0, x)) for x in c[:3]]
    return '#' + ''.join(f'{round(255 * (x * 12.92 if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055)):02x}' for x in v)


def surfaces(f, spec):
    """What a finish changes in materials.SPEC."""
    out = {m: dict(rough=f['coat']['rough'], metal=f['coat']['metal']) for m in PAINT}
    for part, (first, names) in PARTS.items():
        s, base = f[part], spec[first]
        for m in names.split():
            k = min(1.6, light(materials.lin(spec[m]['col'])) / light(materials.lin(base['col'])))
            out[m] = dict(col=hexed([x * k for x in materials.lin(s['color'])]), metal=s['metal'], rough=min(1, max(.05, s['rough'] + .6 * (spec[m]['rough'] - base['rough']))))
    return out


def tile(name):
    """One pattern as an image: red is light and dark, green how far it stands out, blue the inlaid line."""
    row = table()['patterns'].index(name) * SIDE
    sheet = np.asarray(Image.open(PATTERNS).convert('L'))
    squares = [sheet[row:row + SIDE, i * SIDE:(i + 1) * SIDE] for i in range(3)]
    path = os.path.join(tempfile.mkdtemp(), f'{name}.png')
    Image.fromarray(np.dstack(squares)).save(path)
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = 'Non-Color'
    return im


def turns(obs, bind):
    """Tells every part how it is turned in the rest pose, because patterns are laid on a unit in that pose."""
    for b, ob in obs.items():
        for i in range(3):
            ob[f'rest{i}'] = [float(x) for x in bind[b].to_3x3()[i]]


def side(g, at, normal, size):
    """Where a pattern is on the side that a point faces: seen from above it runs forward, from the front upward."""
    def split(v):
        n = g.n('ShaderNodeSeparateXYZ')
        g.link(v, n.inputs[0])
        return n.outputs
    x, y, z = split(at)
    nx, ny, nz = (g.math('ABSOLUTE', n) for n in split(normal))
    top = g.math('GREATER_THAN', nz, g.math('MAXIMUM', nx, ny))
    front = g.math('GREATER_THAN', nx, ny)
    across = g.math('MULTIPLY', y, -1)

    def pick(k, a, b):
        return g.math('ADD', g.math('MULTIPLY', k, a), g.math('MULTIPLY', g.math('SUBTRACT', 1, k), b))
    u, v = pick(top, x, pick(front, z, x)), pick(top, across, pick(front, across, z))
    uv = g.n('ShaderNodeCombineXYZ')
    g.link(g.math('MULTIPLY_ADD', u, 1 / size), uv.inputs[0])
    uv.inputs[0].links[0].from_node.inputs[2].default_value = .5
    g.link(g.math('MULTIPLY_ADD', v, -1 / size), uv.inputs[1])  # the rows of a picture count from the top
    uv.inputs[1].links[0].from_node.inputs[2].default_value = .5
    return uv.outputs[0]


def rest_normal(g, which='True Normal'):
    """The way a point of a soldier faces in the rest pose. `which`: 'Normal' for that of a round surface instead of its many small flat ones."""
    geo, turn, out = g.n('ShaderNodeNewGeometry'), g.n('ShaderNodeVectorTransform', vector_type='NORMAL', convert_from='WORLD', convert_to='OBJECT'), g.n('ShaderNodeCombineXYZ')
    g.link(geo.outputs[which], turn.inputs[0])
    for i in range(3):
        row, dot = g.n('ShaderNodeAttribute', attribute_type='OBJECT', attribute_name=f'rest{i}'), g.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
        g.link(row.outputs['Vector'], dot.inputs[0])
        g.link(turn.outputs[0], dot.inputs[1])
        g.link(dot.outputs['Value'], out.inputs[i])
    return out.outputs[0]


def sides(g, at, normal, p, wider=1):
    """Where a pattern is on the three sides of a unit, and how much of each a point shows. As in the game (dress.ts), but the sides fade into each other."""
    def split(v):
        n = g.n('ShaderNodeSeparateXYZ')
        g.link(v, n.inputs[0])
        return n.outputs
    x, y, z = split(at)
    across, size = g.math('MULTIPLY', y, -1), p['size'] * (wider if p.get('straight') else 1)

    def place(u, v):
        uv = g.n('ShaderNodeCombineXYZ')
        for i, (k, way) in enumerate(((u, 1), (v, -1))):  # the rows of a picture count from the top
            scaled = g.math('MULTIPLY_ADD', k, way / size)
            scaled.node.inputs[2].default_value = .5
            g.link(scaled, uv.inputs[i])
        return uv.outputs[0]
    if p.get('straight'):
        return [(place(x, across), 1)]
    lean = table()['lean']
    nx, ny, nz = (g.math('MULTIPLY', g.math('ABSOLUTE', n), k) for n, k in zip(split(normal), (lean, 1, lean ** 2)))
    top = g.remap(g.math('SUBTRACT', nz, g.math('MAXIMUM', nx, ny)), -SOFT, SOFT)
    front = g.remap(g.math('SUBTRACT', nx, ny), -SOFT, SOFT)
    rest = g.math('SUBTRACT', 1, top)
    return [(place(x, across), top), (place(z, across), g.math('MULTIPLY', rest, front)), (place(x, z), g.math('MULTIPLY', rest, g.math('SUBTRACT', 1, front)))]


def lay(g, bsdf, p, inlay, at, normal, covers=1.0, wider=1):
    """Cuts a pattern into a surface. Returns how light it makes each point, against plain paint, and how much of it is line. Both are painted later, see `printed`."""
    im, total = tile(p['pattern']), None
    for uv, k in sides(g, at, normal, p, wider):
        t, scaled = g.n('ShaderNodeTexImage', image=im, interpolation='Cubic'), g.n('ShaderNodeVectorMath', operation='SCALE')
        g.link(uv, t.inputs[0])
        g.link(t.outputs[0], scaled.inputs[0])
        g.link(k, scaled.inputs['Scale'])
        if total is None:
            total = scaled.outputs[0]
        else:
            add = g.n('ShaderNodeVectorMath', operation='ADD')
            g.link(total, add.inputs[0])
            g.link(scaled.outputs[0], add.inputs[1])
            total = add.outputs[0]
    split = g.n('ShaderNodeSeparateXYZ')
    g.link(total, split.inputs[0])
    fill, height, line = split.outputs
    how = p.get('shade', 0)
    light = g.math('MULTIPLY_ADD', fill, 2 * how)
    light.node.inputs[2].default_value = 1 - how
    light = g.math('DIVIDE', light, lightest(p) ** CLEAR['fit'])
    # a pale line that covers half of the paint looks like more than half, and a dark one like less
    line = g.math('SUBTRACT', 1, g.math('POWER', g.math('SUBTRACT', 1, g.math('MULTIPLY', line, p.get('line', 0)), clamp=True), .5 + light8(inlay['color'])))
    line = g.math('MULTIPLY', line, covers)
    light = g.math('ADD', g.math('MULTIPLY', covers, light), g.math('SUBTRACT', 1, covers))

    def over(name, make):
        i = bsdf.inputs[name]
        g.link(make(i.links[0].from_socket if i.is_linked else i.default_value), i)
    for name, value in (('Roughness', inlay['rough']), ('Metallic', inlay['metal'])):
        over(name, lambda was, value=value: g.math('ADD', g.math('MULTIPLY', was, g.math('SUBTRACT', 1, line)), g.math('MULTIPLY', line, value)))
    if p.get('cut'):
        bump = g.n('ShaderNodeBump')
        bump.inputs['Distance'].default_value = .0156 * p['cut'] * p['size']  # as steep as in the game
        g.link(height, bump.inputs['Height'])
        g.link(bsdf.inputs['Normal'].links[0].from_socket, bump.inputs['Normal'])
        g.link(bump.outputs[0], bsdf.inputs['Normal'])
    return light, line


def light8(color):
    """How light a color looks, from 0 to 1."""
    return light([int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def lightest(p):
    """How light the lightest part of a pattern is, against plain paint."""
    row = table()['patterns'].index(p['pattern']) * SIDE
    fill = np.asarray(Image.open(PATTERNS).convert('L'))[row:row + SIDE, :SIDE] / 255
    return 1 + (2 * float(np.quantile(fill, .95)) - 1) * p.get('shade', 0)


def rubbed(g, name, bare):
    """Takes the pattern off where the paint is gone."""
    if name in PRINT:
        light, line = PRINT[name]
        kept = g.math('SUBTRACT', 1, bare)
        PRINT[name] = g.math('ADD', g.math('MULTIPLY', light, kept), bare), g.math('MULTIPLY', line, kept)


def only_print():
    """Shows nothing but what is in PRINT, for `printed`."""
    for m in bpy.data.materials:
        end = next((n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL'), None) if m.use_nodes else None
        if not end:
            continue
        g = materials.G(m.node_tree)
        light, line = PRINT.get(m.name, (1, 0))
        color, flat = g.n('ShaderNodeCombineColor'), g.n('ShaderNodeEmission')
        g.link(g.math('MULTIPLY', light, .5), color.inputs[0])
        g.link(line, color.inputs[1])
        g.link(color.outputs[0], flat.inputs['Color'])
        g.link(flat.outputs[0], end.inputs['Surface'])


def printed(look, shown, f):
    """Paints the pattern of a finish onto the finished picture. The lamp burns the lit side of a face almost white, so there the light and
    dark of a pattern would be lost in the material itself. This way it is as clear in the light as in the shade. `shown`: the picture of `only_print`."""
    a, color = np.asarray(look).astype(np.float32), f.get('inlay', f['trim'])['color']
    light, line = (shown[..., :1] * 2) ** CLEAR['light'], shown[..., 1:2]
    a[..., :3] *= light * (1 - line) + np.array([min(1, int(color[i:i + 2], 16) / 255 * CLEAR['ink']) for i in (1, 3, 5)]) * line
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def pattern(f, name):
    """The pattern that a finish lays on this material of a soldier, if any."""
    return f.get('onPaint') if name in PAINT else f.get('onPlate') if name in PARTS['plate'][1].split() else None


def soldier(mats, f):
    """Lays the patterns of a finish over the materials of a soldier. Its colors are in materials.SPEC already."""
    inlay = f.get('inlay', f['trim'])
    for m in mats:
        p = pattern(f, m.name.split('.')[0])
        if not p:
            continue
        ch = materials.CH[m.name]
        g = materials.G(m.node_tree)
        at = g.n('ShaderNodeAttribute', attribute_name='bindpos').outputs['Vector']
        light, line = PRINT[m.name] = lay(g, ch['bsdf'].node, p, inlay, at, rest_normal(g, 'Normal'))
        # the line takes no player color
        team = ch['mask'].node.inputs[0]
        if team.is_linked:
            g.link(g.math('MULTIPLY', team.links[0].from_socket, g.math('SUBTRACT', 1, line)), team)


def howitzer(m, bsdf, color, metal, rough, team, f):
    """The same for the Howitzer, whose materials are told apart by its baked maps. Returns how much of it takes the player color."""
    g = materials.G(m.node_tree)
    bw = g.n('ShaderNodeRGBToBW')
    g.link(color, bw.inputs[0])
    lit, bare = bw.outputs[0], g.math('SUBTRACT', 1, team)
    plate = g.math('MULTIPLY', g.math('MULTIPLY', g.remap(metal, *BAKED['metal']), g.remap(lit, *BAKED['light'])), bare)
    trim = g.math('MULTIPLY', g.remap(lit, *BAKED['trim']), g.math('SUBTRACT', bare, plate))
    cloth = g.math('SUBTRACT', bare, g.math('ADD', plate, trim))
    parts = dict(plate=plate, trim=trim, cloth=cloth)
    total, r, mt = None, g.math('MULTIPLY', team, f['coat']['rough']), g.math('MULTIPLY', team, f['coat']['metal'])
    for name, k in parts.items():
        s = f[name]
        scaled = g.n('ShaderNodeVectorMath', operation='SCALE')
        scaled.inputs[0].default_value = materials.lin(s['color'])[:3]
        g.link(g.math('MULTIPLY', g.math('MULTIPLY', lit, k), 1 / BAKED['average'][name]), scaled.inputs['Scale'])
        if total is None:
            total = scaled.outputs[0]
        else:
            add = g.n('ShaderNodeVectorMath', operation='ADD')
            g.link(total, add.inputs[0])
            g.link(scaled.outputs[0], add.inputs[1])
            total = add.outputs[0]
        r = g.math('ADD', r, g.math('MULTIPLY', k, s['rough']))
        mt = g.math('ADD', mt, g.math('MULTIPLY', k, s['metal']))
    g.link(g.mix(team, total, color), bsdf.inputs['Base Color'])
    g.link(r, bsdf.inputs['Roughness'])
    g.link(mt, bsdf.inputs['Metallic'])
    geo, wider = g.n('ShaderNodeNewGeometry'), table()['lanes']
    inlay, light, line = f.get('inlay', f['trim']), 1, 0
    for p, covers in ((f.get('onPlate'), plate), (f.get('onPaint'), team)):
        if p:
            more, lines = lay(g, bsdf, p, inlay, geo.outputs['Position'], geo.outputs['Normal'], covers, wider)
            light, line = g.math('MULTIPLY', light, more), g.math('ADD', line, lines)
            PRINT[m.name] = light, line
    return g.math('MULTIPLY', team, g.math('SUBTRACT', 1, line))
