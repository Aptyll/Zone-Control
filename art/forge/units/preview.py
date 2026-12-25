"""Quick look renders. python preview.py <unit> <out.png> [--clip run --t 0.25,0.5] [--view hero|game|front|back|side|top] [--res 700] [--spp 24]"""
import sys, os, math, argparse, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, addon_utils
from mathutils import Vector, Matrix
import kit, materials, rig

TEAMS = ['#1f86cf', '#c8323f', '#d99a1e', '#2fae66']
GLOW = {'trooper': '#ffd9a0', 'raider': '#ffb27a', 'brute': '#9fdcff', 'sniper': '#ff8f6a', 'builder': '#ffd27a'}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('cycles')
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.use_denoising = True
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    return s


def build(name, team=TEAMS[0], lod=0, fine=1, shell='paint'):
    U = importlib.import_module(name)
    look = getattr(U, 'LOOK', {})
    mats = [materials.make(n, team, GLOW.get(getattr(U, 'MOVES_LIKE', name), '#ffd9a0'), height=U.HEIGHT, look=look.get(n)) for n in kit.MATS]
    for m, n in zip(mats, kit.MATS):
        pass
    B = kit.Builder(rig.BONES, lod, fine, shell)
    U.model(B)
    obs = B.objects(mats)
    bind = rig.solve(U.D, U.BIND())
    for b, ob in obs.items():
        a = ob.data.attributes.new('bindpos', 'FLOAT_VECTOR', 'POINT')
        for i, v in enumerate(ob.data.vertices):
            a.data[i].vector = bind[b] @ v.co
    return U, obs, bind, mats


def pose(U, obs, M, offset=(0, 0, 0)):
    for b, ob in obs.items():
        ob.matrix_world = Matrix.Translation(Vector(offset)) @ M[b]


def studio(s):
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes['Background']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sp = nt.nodes.new('ShaderNodeSeparateXYZ')
    rp = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], sp.inputs[0])
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs[1].default_value = -1
    nt.links.new(sp.outputs[2], mr.inputs[0])
    nt.links.new(mr.outputs[0], rp.inputs[0])
    e = rp.color_ramp.elements
    e[0].position, e[0].color = .45, (.02, .018, .016, 1)
    e[1].position, e[1].color = 1, (.26, .32, .42, 1)
    x = e.new(.56)
    x.color = (.12, .11, .11, 1)
    nt.links.new(rp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 1.0

    def sun(rot, en, col, ang):
        l = bpy.data.lights.new('s', 'SUN')
        l.energy, l.color, l.angle = en, col, math.radians(ang)
        o = bpy.data.objects.new('s', l)
        o.rotation_euler = rot
        s.collection.objects.link(o)
    sun((math.radians(42), 0, math.radians(-52)), 4.2, (1, .93, .82), 4)      # key, front left
    sun((math.radians(62), 0, math.radians(140)), 1.6, (.62, .76, 1), 10)      # cool rim from behind
    g = bpy.data.meshes.new('g')
    g.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    go = bpy.data.objects.new('g', g)
    m = bpy.data.materials.new('g')
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (.045, .045, .05, 1)
    p.inputs['Roughness'].default_value = .8
    g.materials.append(m)
    s.collection.objects.link(go)


VIEWS = {'hero': (-38, 14), 'game': (-90, 60), 'front': (0, 8), 'back': (180, 25), 'side': (-90, 8), 'top': (-90, 89), 'left': (90, 12), 'q': (-50, 42), 'bq': (140, 40)}


def camera(s, view, target, width):
    az, el = (math.radians(a) for a in VIEWS[view])
    c = bpy.data.cameras.new('c')
    c.type = 'ORTHO' if view in ('game', 'top') else 'PERSP'
    d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
    dist = 30 if c.type == 'ORTHO' else width / (2 * math.tan(math.radians(14)))
    c.angle = math.radians(28)
    c.ortho_scale = width
    o = bpy.data.objects.new('c', c)
    o.location = Vector(target) + d * dist
    o.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    s.collection.objects.link(o)
    s.camera = o


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('unit'); ap.add_argument('out')
    ap.add_argument('--clip', default='idle'); ap.add_argument('--t', default='0')
    ap.add_argument('--view', default='hero'); ap.add_argument('--res', type=int, default=460)
    ap.add_argument('--spp', type=int, default=12); ap.add_argument('--lod', type=int, default=0)
    ap.add_argument('--w', type=float, default=2.5); ap.add_argument('--team', type=int, default=0)
    ap.add_argument('--tz', type=float, default=.85); ap.add_argument('--tx', type=float, default=0)
    a = ap.parse_args()
    s = reset()
    U, obs, bind, mats = build(a.unit, TEAMS[a.team], a.lod)
    studio(s)
    s.cycles.samples = a.spp
    s.render.resolution_x = s.render.resolution_y = a.res
    vs = a.view.split(','); ts = [float(x) for x in a.t.split(',')]
    from PIL import Image
    ims = []
    tri = sum(len(p.vertices) - 2 for o in obs.values() for p in o.data.polygons)
    print('TRIS', tri)
    for v in vs:
        camera(s, v, (a.tx, 0, a.tz), a.w)
        for t in ts:
            M = bind if a.clip == 'bind' else rig.solve(U.D, U.CLIPS[a.clip][0](t))
            pose(U, obs, M)
            s.render.filepath = f'/tmp/_p_{os.getpid()}.png'
            bpy.ops.render.render(write_still=True)
            ims.append(Image.open(s.render.filepath).convert('RGB').copy())
    cols = len(ts) if len(ts) > 1 else min(len(ims), 3)
    rows = -(-len(ims) // cols)
    W = Image.new('RGB', (cols * a.res, rows * a.res))
    for i, im in enumerate(ims):
        W.paste(im, (i % cols * a.res, i // cols * a.res))
    W.save(a.out)
