"""Painted-metal surfaces for the bake: worn paint, bare edges, grime in the corners, panel lines.

Three outputs per slot, each baked as plain emission so the result does not depend on lighting:
  color  albedo; alpha is the team paint mask (1 where the game tints it)
  orm    occlusion, roughness, metalness
  normal tangent-space normals from rounded edges, panel lines and dents
"""
import bpy


def srgb(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v)


# base color, roughness, metalness, edge wear amount, panel line strength, team mask
LOOK = {
    "team": ("#b4b6b8", 0.46, 0.0, 0.85, 0.35, 1.0),
    "plate": ("#565c62", 0.60, 0.15, 0.80, 0.8, 0.0),
    "metal": ("#33383f", 0.58, 0.40, 0.75, 0.3, 0.0),
    "dark": ("#17191d", 0.68, 0.2, 0.35, 0.0, 0.0),
    "barrel": ("#4b5056", 0.56, 0.55, 0.45, 0.0, 0.0),
    "steel": ("#8b9097", 0.30, 1.0, 0.25, 0.0, 0.0),
    "rubber": ("#1b1b1d", 0.88, 0.0, 0.25, 0.0, 0.0),
    "glass": ("#0d2126", 0.10, 0.4, 0.0, 0.0, 0.0),
    "glow": ("#ffb060", 0.4, 0.0, 0.0, 0.0, 0.0),
    "mark": ("#b9b4a6", 0.6, 0.0, 0.9, 0.0, 0.0),
    "warn": ("#a87420", 0.55, 0.0, 0.8, 0.0, 0.0),
    "brass": ("#8f7747", 0.36, 0.85, 0.2, 0.0, 0.0),
}
# another armor (bombard.py) may change these three
STRIPED = {"warn"}  # painted with hazard stripes
PAINTED = {"team", "plate", "mark", "warn"}  # with a dark primer below, which shows around every chip
POLISHED = {}  # how bright the edges of a metal are, 0 to 1
PRIMER = "#3a3330"
BARE = "#8b9097"
DUST = "#6b6358"


class Net:
    """Tiny wrapper so node math reads like math."""

    def __init__(self, mat):
        mat.use_nodes = True
        self.t = mat.node_tree
        self.t.nodes.clear()

    def n(self, kind, **props):
        x = self.t.nodes.new(kind)
        for k, v in props.items():
            setattr(x, k, v)
        return x

    def put(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, sock)
        elif isinstance(v, tuple) and len(v) == 3 and sock.type == "RGBA":
            sock.default_value = (*v, 1)
        else:
            sock.default_value = v

    def math(self, op, a, b=0.0, clamp=False):
        x = self.n("ShaderNodeMath", operation=op, use_clamp=clamp)
        self.put(x.inputs[0], a)
        self.put(x.inputs[1], b)
        return x.outputs[0]

    def ramp(self, v, lo, hi):
        """0 below lo, 1 above hi, smooth between."""
        x = self.n("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        self.put(x.inputs["Value"], v)
        self.put(x.inputs["From Min"], lo)
        self.put(x.inputs["From Max"], hi)
        return x.outputs["Result"]

    def mix(self, f, a, b, mode="MIX"):
        x = self.n("ShaderNodeMix", data_type="RGBA", blend_type=mode)
        self.put(x.inputs[0], f)
        self.put(x.inputs[6], a)
        self.put(x.inputs[7], b)
        return x.outputs[2]

    def noise(self, scale, detail=4.0, rough=0.6, stretch=None):
        co = self.n("ShaderNodeTexCoord").outputs["Object"]
        if stretch:
            m = self.n("ShaderNodeMapping")
            self.put(m.inputs[0], co)
            m.inputs["Scale"].default_value = stretch
            co = m.outputs[0]
        x = self.n("ShaderNodeTexNoise")
        self.put(x.inputs["Vector"], co)
        x.inputs["Scale"].default_value = scale
        x.inputs["Detail"].default_value = detail
        x.inputs["Roughness"].default_value = rough
        return x.outputs[0]


def build(name, output):
    """Fills the material `name` with a node tree that emits one of the three outputs."""
    base, rough, metal, wear, lines, team = LOOK[name]
    g = Net(bpy.data.materials[name])
    out = g.n("ShaderNodeOutputMaterial")
    geo = g.n("ShaderNodeNewGeometry")

    round_ = g.n("ShaderNodeBevel", samples=6)
    round_.inputs["Radius"].default_value = 0.016
    dot = g.n("ShaderNodeVectorMath", operation="DOT_PRODUCT")
    g.put(dot.inputs[0], round_.outputs[0])
    g.put(dot.inputs[1], geo.outputs["Normal"])
    bend = g.math("SUBTRACT", 1.0, dot.outputs["Value"])

    ao = g.n("ShaderNodeAmbientOcclusion", samples=8, only_local=True)
    ao.inputs["Distance"].default_value = 0.22
    occ = ao.outputs["AO"]
    outer = g.n("ShaderNodeAmbientOcclusion", samples=6, only_local=True, inside=True)
    outer.inputs["Distance"].default_value = 0.012  # shorter than the thinnest plate, or whole plates count as edges
    convex = g.math("SUBTRACT", 1.0, outer.outputs["AO"])

    blotch = g.noise(3.1, 5)
    grain = g.noise(26, 5, 0.7)
    fine = g.noise(90, 3, 0.7)
    scratch = g.noise(9, 3, 0.75, (1.0, 1.0, 14.0))

    # chipped edges: strongest on convex corners, broken up by noise so they never look like an outline
    edge = corner = g.math("ADD", g.math("MULTIPLY", bend, 7.0), g.math("MULTIPLY", convex, 0.55))
    edge = g.math("MULTIPLY", edge, g.ramp(g.math("ADD", g.math("MULTIPLY", blotch, 0.55), g.math("MULTIPLY", grain, 0.45)), 0.40, 0.60))
    chip = g.math("MULTIPLY", g.ramp(edge, 0.21, 0.29), wear)
    halo = g.math("MULTIPLY", g.ramp(edge, 0.12, 0.28), wear)
    spots = g.math("MULTIPLY", g.ramp(g.math("MULTIPLY", grain, g.ramp(blotch, 0.50, 0.72)), 0.60, 0.625), wear)
    line_scr = g.math("MULTIPLY", g.ramp(scratch, 0.70, 0.735), wear * 0.5)
    # paint only fails away from an edge where something keeps hitting it, so loose spots stay rare and small
    near = g.ramp(g.math("ADD", g.math("MULTIPLY", bend, 7.0), g.math("MULTIPLY", convex, 0.9)), 0.015, 0.10)
    spots = g.math("MULTIPLY", spots, g.math("ADD", 0.0, near))
    bare = g.math("MAXIMUM", chip, g.math("MULTIPLY", spots, 0.8))
    bare = g.math("MAXIMUM", bare, line_scr, clamp=True)

    # engraved panel lines from a brick pattern in object space
    seam = 0.0
    if lines:
        co = g.n("ShaderNodeTexCoord").outputs["Object"]
        br = g.n("ShaderNodeTexBrick", offset=0.37, squash=0.8, squash_frequency=3)
        g.put(br.inputs["Vector"], co)
        br.inputs["Scale"].default_value = 1.0
        br.inputs["Mortar Size"].default_value = 0.006
        br.inputs["Mortar Smooth"].default_value = 0.3
        br.inputs["Brick Width"].default_value = 0.83
        br.inputs["Row Height"].default_value = 0.57
        seam = g.math("MULTIPLY", br.outputs["Fac"], g.ramp(g.math("ABSOLUTE", sep_z(g, geo)), 0.6, 0.8))

    if output == "normal":
        bump = g.n("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.55
        bump.inputs["Distance"].default_value = 0.012
        h = g.math("ADD", g.math("MULTIPLY", blotch, 0.35), g.math("MULTIPLY", grain, 0.10))
        h = g.math("SUBTRACT", h, g.math("MULTIPLY", bare, 0.12))
        if lines:
            h = g.math("SUBTRACT", h, g.math("MULTIPLY", seam, 0.8 * lines))
        g.put(bump.inputs["Height"], h)
        g.put(bump.inputs["Normal"], round_.outputs[0])
        b = g.n("ShaderNodeBsdfDiffuse")
        g.put(b.inputs["Normal"], bump.outputs[0])
        g.put(out.inputs[0], b.outputs[0])
        return

    cavity = g.ramp(occ, 0.35, 0.95)
    dirt = g.math("MULTIPLY", g.math("SUBTRACT", 1.0, cavity), g.ramp(grain, 0.25, 0.6), clamp=True)
    co = g.n("ShaderNodeSeparateXYZ")
    g.put(co.inputs[0], geo.outputs["Position"])
    low = g.math("MULTIPLY", g.math("SUBTRACT", 1.0, g.ramp(co.outputs[2], 0.15, 0.95)), g.ramp(blotch, 0.35, 0.65))

    if output == "color":
        c = srgb(base)
        if name in STRIPED:
            stripe = g.n("ShaderNodeTexCoord").outputs["Object"]
            s = g.n("ShaderNodeSeparateXYZ")
            g.put(s.inputs[0], stripe)
            w = g.math("FRACT", g.math("MULTIPLY", g.math("ADD", s.outputs[0], g.math("ADD", s.outputs[1], s.outputs[2])), 11.0))
            c = g.mix(g.ramp(w, 0.48, 0.52), c, srgb("#17191d"))
        tone = g.mix(g.ramp(blotch, 0.3, 0.7), (0.70, 0.70, 0.72), (1.10, 1.08, 1.05))
        c = g.mix(1.0, c, tone, "MULTIPLY")
        c = g.mix(g.math("MULTIPLY", halo, 0.30), c, tuple(min(1, x * 1.5 + 0.02) for x in srgb(base)))
        if name in POLISHED:
            c = g.mix(g.math("MULTIPLY", g.ramp(corner, 0.06, 0.34), POLISHED[name]), c, tuple(min(1, x * 2.1 + 0.03) for x in srgb(base)))
        if name in PAINTED:
            c = g.mix(g.math("MULTIPLY", halo, 0.62), c, srgb(PRIMER))
        c = g.mix(bare, c, g.mix(fine, tuple(x * 0.55 for x in srgb(BARE)), srgb(BARE)))
        if lines:
            c = g.mix(g.math("MULTIPLY", seam, 0.75), c, tuple(x * 0.25 for x in srgb(base)))
        if name not in ("glow", "glass"):
            c = g.mix(g.math("MULTIPLY", low, 0.60), c, tuple(x * 0.7 for x in srgb(DUST)))
            c = g.mix(g.math("MULTIPLY", dirt, 0.6), c, (0.018, 0.016, 0.015))
        em = c
    elif output == "mask":
        m = g.math("MULTIPLY", team, g.math("SUBTRACT", 1.0, g.math("MAXIMUM", bare, g.math("MULTIPLY", low, 0.35))), clamp=True)
        if lines:
            m = g.math("MULTIPLY", m, g.math("SUBTRACT", 1.0, g.math("MULTIPLY", seam, 0.5)))
        em = m
    else:
        r = g.math("ADD", rough, g.math("MULTIPLY", g.math("SUBTRACT", grain, 0.5), 0.45))
        r = g.math("ADD", r, g.math("MULTIPLY", dirt, 0.25))
        r = g.math("ADD", r, g.math("MULTIPLY", low, 0.2))
        r = g.math("ADD", g.math("MULTIPLY", r, g.math("SUBTRACT", 1.0, bare)), g.math("MULTIPLY", bare, 0.34), clamp=True)
        mt = g.math("MAXIMUM", metal, g.math("MULTIPLY", bare, 0.9))
        mt = g.math("MULTIPLY", mt, g.math("SUBTRACT", 1.0, g.math("MULTIPLY", dirt, 0.6)))
        cc = g.n("ShaderNodeCombineColor")
        g.put(cc.inputs[0], occ)
        g.put(cc.inputs[1], r)
        g.put(cc.inputs[2], mt)
        em = cc.outputs[0]
    e = g.n("ShaderNodeEmission")
    g.put(e.inputs[0], em)
    g.put(out.inputs[0], e.outputs[0])


def sep_z(g, geo):
    s = g.n("ShaderNodeSeparateXYZ")
    g.put(s.inputs[0], geo.outputs["Normal"])
    return s.outputs[2]
