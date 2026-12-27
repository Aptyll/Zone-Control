"""What armor needs from close up and the textures of the game do not: seams between panels, bare metal where the paint has
rubbed off, scratches, dirt that runs down, and paint that is not the same everywhere. For portrait.py."""
import os, tempfile
import bpy
import numpy as np
from PIL import Image
import panels, wear
from materials import CH, G, lin

ARMOR = ('paint', 'paint2', 'metal', 'white')
SIZE = .55  # of one tile of the engraving
# how dark its seams are, how different its panels, how deep it is cut. Where a skin has a pattern, only faint seams are left, or neither could be read
PLAIN, PATTERNED = dict(seam=.75, tone=.45, depth=.004), dict(seam=.30, tone=0, depth=.002)
EDGE = dict(reach=.012, rag=(.37, .54), light=.8)  # how far from a corner the paint is gone, how torn that looks, and how much lighter paint is near it
BARE = dict(col='#848c95', rough=.48, metal=.9)
SCRATCHES, DIRT = .5, .7
SPOTS = dict(tone=.16, rough=.10)  # how much the paint differs in large soft spots


def engraving():
    path = os.path.join(tempfile.mkdtemp(), 'panels.png')
    Image.fromarray((panels.tile() * 255).round().astype(np.uint8)).save(path)
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = 'Non-Color'
    return im


def near_corner(g, reach):
    """0 on flat ground, more toward a corner."""
    geo, bevel, dot = g.n('ShaderNodeNewGeometry'), g.n('ShaderNodeBevel', samples=12), g.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    bevel.inputs['Radius'].default_value = reach
    g.link(bevel.outputs[0], dot.inputs[0])
    g.link(geo.outputs['True Normal'], dot.inputs[1])
    return g.math('SUBTRACT', 1, dot.outputs['Value'], clamp=True)


def stretched(g, at, scale, turn=(0, 0, 0)):
    m = g.n('ShaderNodeMapping')
    m.inputs['Rotation'].default_value, m.inputs['Scale'].default_value = turn, scale
    g.link(at, m.inputs[0])
    return m.outputs[0]


def used(mats, engraved=1, patterned=lambda name: False):
    """Makes the armor among these materials look used. `engraved`: how strong its seams, screws and vents are. `patterned`: says which materials have the pattern of a skin."""
    im = engraving() if engraved else None
    for m in mats:
        name = m.name.split('.')[0]
        if name not in ARMOR:
            continue
        ch, cut = CH[m.name], {k: v * engraved for k, v in (PATTERNED if patterned(name) else PLAIN).items()}
        b, g = ch['bsdf'].node, G(m.node_tree)
        at = g.n('ShaderNodeAttribute', attribute_name='bindpos').outputs['Vector']
        was = {name: b.inputs[name].links[0].from_socket for name in ('Base Color', 'Metallic', 'Roughness', 'Normal')}
        color = was['Base Color']

        def darker(k):
            """Multiplies the color, by one number everywhere or by one for each point."""
            nonlocal color
            gray = g.n('ShaderNodeCombineColor')
            for i in range(3):
                g.link(k, gray.inputs[i])
            color = g.mix(1.0, color, gray.outputs[0], 'MULTIPLY')
        near = g.n('ShaderNodeAmbientOcclusion', samples=8)
        near.inputs['Distance'].default_value = .04
        outside = g.remap(near.outputs['AO'], .40, .72)
        # where the paint is gone: along corners, torn, and in a few scratches
        torn = g.math('ADD', g.math('MULTIPLY', g.noise(at, 30, 6, .72), .72), g.math('MULTIPLY', g.noise(at, 110, 3, .6), .28))
        bare = g.math('MULTIPLY', g.math('MULTIPLY', g.remap(near_corner(g, EDGE['reach']), .03, .20), outside), g.remap(torn, *EDGE['rag']))
        lines = [g.remap(g.noise(stretched(g, at, scale, turn), 1, 2, .5), .705, .735) for turn, scale in (((.3, .9, .2), (90, 5, 60)), ((1.1, .2, .7), (6, 80, 70)))]
        lines = g.math('MULTIPLY', g.math('MULTIPLY', g.math('MAXIMUM', *lines), g.remap(g.noise(at, 9, 3, .6), .50, .62)), SCRATCHES)
        bare = g.math('MAXIMUM', g.remap(bare, .16, .40), lines)
        wear.rubbed(g, m.name, bare)
        # large soft spots, darker toward every other part
        darker(g.math('MULTIPLY', g.remap(g.noise(at, 6, 5, .6), .3, .7, 1 - SPOTS['tone'], 1 + SPOTS['tone'] * .6), g.remap(near.outputs['AO'], .2, .95, .55, 1)))
        if engraved:
            t, rgb, bump = g.n('ShaderNodeTexImage', image=im, interpolation='Cubic'), g.n('ShaderNodeSeparateColor'), g.n('ShaderNodeBump')
            g.link(wear.side(g, at, wear.rest_normal(g), SIZE), t.inputs[0])
            g.link(t.outputs[0], rgb.inputs[0])
            height, tone, seam = rgb.outputs
            darker(g.math('MULTIPLY', g.remap(tone, .3, .7, 1 - cut['tone'], 1 + cut['tone'] * .5), g.math('SUBTRACT', 1, g.math('MULTIPLY', seam, cut['seam']))))
            bump.inputs['Distance'].default_value = cut['depth']
            g.link(height, bump.inputs['Height'])
            g.link(was['Normal'], bump.inputs['Normal'])
            g.link(bump.outputs[0], b.inputs['Normal'])
        runs = g.math('MULTIPLY', g.remap(g.noise(stretched(g, at, (1, 1, .10)), 42, 4, .6), .50, .68), g.remap(g.noise(at, 7, 4, .6), .42, .60))
        color = g.mix(g.math('MULTIPLY', runs, DIRT), color, g.mix(1.0, color, (.42, .40, .37, 1), 'MULTIPLY'))
        polished = g.math('MULTIPLY', g.math('MULTIPLY', g.remap(near_corner(g, EDGE['reach'] * 2.6), 0, .25), outside), EDGE['light'])
        color = g.mix(polished, color, g.mix(1.0, color, (1.9, 1.9, 1.9, 1), 'MULTIPLY'))
        g.link(g.mix(bare, color, lin(BARE['col'])), b.inputs['Base Color'])
        g.link(g.math('MAXIMUM', was['Metallic'], g.math('MULTIPLY', bare, BARE['metal'])), b.inputs['Metallic'])
        rough = g.math('ADD', was['Roughness'], g.remap(g.noise(at, 8, 6, .65), .3, .72, -SPOTS['rough'], SPOTS['rough']))
        g.link(g.math('ADD', g.math('MULTIPLY', rough, g.math('SUBTRACT', 1, bare)), g.math('MULTIPLY', bare, BARE['rough']), clamp=True), b.inputs['Roughness'])
        # bare metal takes no player color
        team = ch['mask'].node.inputs[0]
        if team.is_linked:
            g.link(g.math('MULTIPLY', team.links[0].from_socket, g.math('SUBTRACT', 1, bare)), team)
