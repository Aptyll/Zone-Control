"""Procedural armor materials. The same node group feeds Blender previews and the texture bake."""
import bpy

# base color (linear-ish sRGB hex), metallic, roughness, edge wear, grime
SPEC = {
    'paint': dict(col='#b8b8b8', metal=0.0, rough=0.62, wear=0.75, grime=0.65, team=1),
    'paint2': dict(col='#5e5e62', metal=0.0, rough=0.66, wear=0.8, grime=0.6, team=1),
    'metal': dict(col='#747d89', metal=0.35, rough=0.40, wear=0.6, grime=0.5),
    'dark': dict(col='#45433f', metal=0.0, rough=0.8, wear=0.0, grime=0.35),
    'steel': dict(col='#80868e', metal=0.95, rough=0.34, wear=0.25, grime=0.7),
    'white': dict(col='#b9b4a6', metal=0.0, rough=0.55, wear=0.85, grime=0.7),
    'glow': dict(col='#101010', metal=0.0, rough=0.3, wear=0.0, grime=0.0, glow=1),
    'rubber': dict(col='#1b1a19', metal=0.0, rough=0.9, wear=0.0, grime=0.3),
    'heat': dict(col='#4c3f3a', metal=0.9, rough=0.4, wear=0.3, grime=0.7),
    'brass': dict(col='#8f7747', metal=0.85, rough=0.36, wear=0.2, grime=0.55),
}


def lin(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v) + (1,)


class G:
    """Tiny helper to write node math readably."""

    def __init__(self, nt):
        self.nt = nt

    def n(self, t, **props):
        nd = self.nt.nodes.new(t)
        for k, v in props.items():
            setattr(nd, k, v)
        return nd

    def link(self, a, b):
        if hasattr(a, 'is_linked'):
            self.nt.links.new(a, b)
        else:
            b.default_value = a

    def math(self, op, a, b=0.0, clamp=False):
        nd = self.n('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.link(a, nd.inputs[0])
        self.link(b, nd.inputs[1])
        return nd.outputs[0]

    def remap(self, x, a, b, c=0.0, d=1.0):
        nd = self.n('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        for i, v in enumerate((x, a, b, c, d)):
            self.link(v, nd.inputs[i])
        return nd.outputs[0]

    def mix(self, f, a, b, mode='MIX'):
        nd = self.n('ShaderNodeMix', data_type='RGBA', blend_type=mode)
        self.link(f, nd.inputs[0])
        self.link(a, nd.inputs[6])
        self.link(b, nd.inputs[7])
        return nd.outputs[2]

    def noise(self, vec, scale, detail=4, rough=0.6):
        nd = self.n('ShaderNodeTexNoise')
        nd.inputs['Scale'].default_value = scale
        nd.inputs['Detail'].default_value = detail
        nd.inputs['Roughness'].default_value = rough
        self.link(vec, nd.inputs['Vector'])
        return nd.outputs[0]


def make(name, team_hex='#38b6ff', glow_hex='#ffffff', glow_strength=6.0, height=1.7, bevel=0.016, look=None):
    """`look` changes some of the numbers in SPEC for one unit."""
    s = {**SPEC[name], **(look or {})}
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    g = G(nt)
    geo = g.n('ShaderNodeNewGeometry')
    pos = g.n('ShaderNodeTexCoord').outputs['Object']
    # stable coordinates: the bind-pose position is stored on the mesh so textures stick to parts
    att = g.n('ShaderNodeAttribute', attribute_name='bindpos')
    pos = att.outputs['Vector']
    sep = g.n('ShaderNodeSeparateXYZ')
    g.link(pos, sep.inputs[0])
    z = sep.outputs[2]

    bev = g.n('ShaderNodeBevel', samples=6)
    bev.inputs['Radius'].default_value = bevel
    dot = g.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    g.link(bev.outputs[0], dot.inputs[0])
    g.link(geo.outputs['Normal'], dot.inputs[1])
    edge = g.math('SUBTRACT', 1.0, dot.outputs['Value'], clamp=True)

    ao = g.n('ShaderNodeAmbientOcclusion', samples=12)
    ao.inputs['Distance'].default_value = 0.16
    aov = ao.outputs['AO']
    convex = g.remap(aov, 0.45, 0.8)

    coarse = g.noise(pos, 5.0, 5, 0.6)
    fine = g.noise(pos, 26.0, 5, 0.65)
    mid = g.noise(pos, 11.0, 6, 0.7)
    # vertical streaks: squash the noise in z
    mp = g.n('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1, 1, 0.12)
    g.link(pos, mp.inputs[0])
    streak = g.noise(mp.outputs[0], 24.0, 3, 0.5)

    # wear: only on convex edges, broken up by noise so it never outlines a whole plate
    wearn = g.math('MULTIPLY', g.remap(edge, 0.015, 0.14), convex)
    wearn = g.math('MULTIPLY', wearn, g.remap(mid, 0.44, 0.60))
    wear = g.math('MULTIPLY', wearn, s['wear'], clamp=True)
    wear = g.remap(wear, 0.20, 0.36)
    if s['wear'] > 0.5:
        chips = g.remap(g.math('ADD', g.math('MULTIPLY', fine, 0.55), g.math('MULTIPLY', coarse, 0.45)), 0.635, 0.655)
        wear = g.math('MAXIMUM', wear, g.math('MULTIPLY', chips, 0.8))

    base = lin(s['col'])
    c = base
    # painted-in value gradient: heads and shoulders lighter, legs darker, so the eye goes up
    grad = g.remap(z, 0.0, height, 0.62, 1.12)
    tone = g.math('MULTIPLY', grad, g.remap(coarse, 0.3, 0.7, 0.88, 1.1))
    comb = g.n('ShaderNodeCombineColor')
    for i in range(3):
        g.link(tone, comb.inputs[i])
    c = g.mix(1.0, c, comb.outputs[0], 'MULTIPLY')
    # plates that face up are painted lighter than plates that face down
    nz = g.n('ShaderNodeSeparateXYZ')
    g.link(geo.outputs['Normal'], nz.inputs[0])
    up = g.remap(nz.outputs[2], -0.6, 0.9, 0.70, 1.14)
    c2 = g.n('ShaderNodeCombineColor')
    for i in range(3):
        g.link(up, c2.inputs[i])
    c = g.mix(1.0, c, c2.outputs[0], 'MULTIPLY')
    # bright rim just inside edges reads as a sharp plate from far away
    c = g.mix(g.math('MULTIPLY', g.remap(edge, 0.0, 0.1), 0.30 if s['wear'] > 0 else 0.1), c, (0.75, 0.76, 0.78, 1), 'SCREEN')
    # grime in cavities and streaks running down
    dirt = g.math('SUBTRACT', 1.0, g.remap(aov, 0.25, 0.92), clamp=True)
    dirt = g.math('MULTIPLY', dirt, g.remap(mid, 0.2, 0.7, 0.55, 1.0))
    dirt = g.math('ADD', dirt, g.math('MULTIPLY', g.remap(streak, 0.56, 0.72), 0.30), clamp=True)
    dirt = g.math('MULTIPLY', dirt, s['grime'])
    c = g.mix(dirt, c, lin('#17140f') if not s.get('team') else (0.10, 0.09, 0.075, 1))
    # dust kicked up on the lower legs
    dust = g.math('MULTIPLY', g.remap(z, 0.34, 0.0), g.remap(mid, 0.3, 0.65, 0.08, 0.42))
    if s.get('glow'):
        dust = 0.0
    c = g.mix(dust, c, lin('#6d6251'))
    # bare metal where paint is gone
    c = g.mix(wear, c, lin('#8b9097'))

    team = 0.0
    if s.get('team'):
        team = g.math('MULTIPLY', g.math('SUBTRACT', 1.0, wear), g.math('SUBTRACT', 1.0, g.math('MULTIPLY', dust, 0.8)))
    metal = g.math('MAXIMUM', g.math('MULTIPLY', wear, 0.9), s['metal'])
    metal = g.math('MULTIPLY', metal, g.math('SUBTRACT', 1.0, g.math('MULTIPLY', dirt, 0.7)))
    rough = g.math('ADD', s['rough'], g.math('MULTIPLY', g.math('SUBTRACT', fine, 0.5), 0.35))
    rough = g.math('ADD', rough, g.math('MULTIPLY', dirt, 0.3))
    rough = g.math('SUBTRACT', rough, g.math('MULTIPLY', wear, 0.12), clamp=True)
    glow = 1.0 if s.get('glow') else 0.0

    # height for the normal map: chipped paint sits lower, plus faint cast texture
    h = g.math('SUBTRACT', g.math('MULTIPLY', fine, 0.10 if s['wear'] else 0.35), g.math('MULTIPLY', wear, 0.35))
    bump = g.n('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.35
    bump.inputs['Distance'].default_value = 0.006
    g.link(h, bump.inputs['Height'])
    g.link(bev.outputs[0], bump.inputs['Normal'])

    bsdf = g.n('ShaderNodeBsdfPrincipled')
    shown = c
    if s.get('team'):
        shown = g.mix(team, c, g.mix(1.0, c, lin(team_hex), 'MULTIPLY'))
        shown = g.mix(team, c, g.mix(1.0, shown, (1.15, 1.15, 1.15, 1), 'MULTIPLY'))
    g.link(shown, bsdf.inputs['Base Color'])
    g.link(metal, bsdf.inputs['Metallic'])
    g.link(rough, bsdf.inputs['Roughness'])
    g.link(bump.outputs[0], bsdf.inputs['Normal'])
    if glow:
        bsdf.inputs['Emission Color'].default_value = lin(glow_hex)
        bsdf.inputs['Emission Strength'].default_value = glow_strength
    emi = g.n('ShaderNodeEmission')
    emi.name = 'BAKE'
    out = g.n('ShaderNodeOutputMaterial')
    out.name = 'OUT'
    nt.links.new(bsdf.outputs[0], out.inputs[0])

    def pack(a, b, cc):
        nd = g.n('ShaderNodeCombineColor')
        for i, v in enumerate((a, b, cc)):
            g.link(v, nd.inputs[i])
        return nd.outputs[0]

    m['ch'] = 1
    CH[m.name] = dict(albedo=c, mask=pack(team, glow, 0.0), rm=pack(0.0, rough, metal), bsdf=bsdf.outputs[0], emi=emi, out=out)
    return m


CH = {}


def route(mats, channel):
    """Point every material at one bake channel ('bsdf' restores normal shading)."""
    for m in mats:
        c = CH[m.name]
        nt = m.node_tree
        for l in list(c['out'].inputs[0].links):
            nt.links.remove(l)
        if channel == 'bsdf':
            nt.links.new(c['bsdf'], c['out'].inputs[0])
            continue
        for l in list(c['emi'].inputs[0].links):
            nt.links.remove(l)
        v = c[channel]
        if hasattr(v, 'is_linked'):
            nt.links.new(v, c['emi'].inputs[0])
        else:
            c['emi'].inputs[0].default_value = v
        nt.links.new(c['emi'].outputs[0], c['out'].inputs[0])
