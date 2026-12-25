"""Builds one unit for the web: textures, three levels of detail and baked animation.
python export.py <unit> [--res 1024] [--spp 4] [--anim-only]   (writes public/forge/units/)

Output per unit
  <unit>.glb        meshes lod0, lod1, lod2 in bind pose, bone index in the _BONE attribute
  <unit>_{0,1}_{a,m,n}.webp   a: albedo. m: team mask, roughness (0 = glowing), metalness. n: normal xy, occlusion
  <unit>.bin        float32 bone matrices, 3 rows of 4 per bone, bones * frames, in three.js space
  <unit>.json       clip ranges, sockets per frame, stride length
A special skin that moves like its unit (MOVES_LIKE in its script) has no .bin and no .json: the game uses the unit's.
"""
import sys, os, json, argparse, time, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from mathutils import Matrix, Vector
from PIL import Image
import preview, kit, materials, rig

OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/forge/units'))
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))  # Blender Z-up to three.js Y-up
FPS = 30


def join(obs, bind, name):
    """One mesh in bind pose with a bone index on every vertex."""
    dg = bpy.context.evaluated_depsgraph_get()
    parts = []
    for b, ob in obs.items():
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        o = bpy.data.objects.new('p_' + b, me)
        bpy.context.scene.collection.objects.link(o)
        a = me.attributes.new('_BONE', 'FLOAT', 'POINT')
        a.data.foreach_set('value', [float(rig.BONES.index(b))] * len(me.vertices))
        me.transform(bind[b])
        parts.append(o)
    for ob in obs.values():
        ob.hide_render = True
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def unwrap(o, res):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.05, island_margin=2.5 / res, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake(o, mats, res, spp, stem):
    s = bpy.context.scene
    s.cycles.samples = spp
    s.cycles.use_denoising = False
    s.render.bake.margin = max(3, res // 128)
    used = [m for m in mats]
    imgs = {}
    tmp = tempfile.mkdtemp()
    for ch, col in (('albedo', True), ('mask', False), ('rm', False), ('normal', False), ('ao', False)):
        im = bpy.data.images.new(ch, res, res, float_buffer=False)
        im.colorspace_settings.name = 'sRGB' if col else 'Non-Color'
        for m in used:
            nd = m.node_tree.nodes.get('TGT') or m.node_tree.nodes.new('ShaderNodeTexImage')
            nd.name = 'TGT'
            nd.image = im
            m.node_tree.nodes.active = nd
        t = time.time()
        if ch in ('albedo', 'mask', 'rm'):
            materials.route(used, ch)
            bpy.ops.object.bake(type='EMIT')
        else:
            materials.route(used, 'bsdf')
            if ch == 'ao':  # a plain material: the armor shaders are slow and do not matter here
                keep = list(o.data.materials)
                pm = bpy.data.materials.new('plain')
                pm.use_nodes = True
                nd = pm.node_tree.nodes.new('ShaderNodeTexImage')
                nd.image = im
                pm.node_tree.nodes.active = nd
                for i in range(len(keep)):
                    o.data.materials[i] = pm
                # occlusion through a shader node: the built-in AO pass returned black on some mirrored plates
                nt = pm.node_tree
                aon = nt.nodes.new('ShaderNodeAmbientOcclusion')
                aon.samples = 48
                aon.inputs['Distance'].default_value = 0.7
                em = nt.nodes.new('ShaderNodeEmission')
                nt.links.new(aon.outputs['Color'], em.inputs[0])
                nt.links.new(em.outputs[0], next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0])
                s.cycles.samples = 3
            bpy.ops.object.bake(type='EMIT' if ch == 'ao' else 'NORMAL')
            if ch == 'ao':
                for i, m0 in enumerate(keep):
                    o.data.materials[i] = m0
                s.cycles.samples = spp
        p = f'{tmp}/{ch}.png'
        im.filepath_raw, im.file_format = p, 'PNG'
        im.save()
        imgs[ch] = np.asarray(Image.open(p).convert('RGB')).copy()
        print(f'  bake {ch} {time.time() - t:.0f}s', flush=True)
    # glowing texels are flagged with roughness 0
    glow = imgs['mask'][..., 1:2] > 127
    rough = np.where(glow, 0, np.maximum(imgs['rm'][..., 1:2], 38))
    m = np.concatenate([imgs['mask'][..., :1], rough, imgs['rm'][..., 2:3]], -1).astype(np.uint8)
    n = np.concatenate([imgs['normal'][..., :2], imgs['ao'][..., :1]], -1)
    for k, a, q in (('a', imgs['albedo'], 88), ('m', m, 90), ('n', n, 92)):
        Image.fromarray(a).save(f'{OUT}/{stem}_{k}.webp', quality=q, method=5)
    materials.route(used, 'bsdf')


def animation(U, bind):
    inv = {b: bind[b].inverted() for b in rig.BONES}
    Ci = C.inverted()
    data, clips, socks = [], {}, {k: [] for k in U.SOCKETS}
    f0 = 0
    for name, (fn, n, loop) in U.CLIPS.items():
        for i in range(n + 1):  # one extra frame so interpolation can wrap or hold
            t = i / n if loop else i / FPS
            M = rig.solve(U.D, fn(t % 1.0 if loop else t))
            for b in rig.BONES:
                m = C @ M[b] @ inv[b] @ Ci
                for r in range(3):
                    data.extend(m[r])
            for k, (b, p) in U.SOCKETS.items():
                v = C @ (M[b] @ Vector(p))
                socks[k].append([round(x, 4) for x in v])
        clips[name] = dict(start=f0, frames=n, loop=loop)
        f0 += n + 1
    np.asarray(data, np.float32).tofile(f'{OUT}/{U.NAME}.bin')
    return dict(bones=len(rig.BONES), frames=f0, fps=FPS, clips=clips, sockets=socks, stride=U.STRIDE, height=U.HEIGHT)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('unit'); ap.add_argument('--res', type=int, default=1024)
    ap.add_argument('--spp', type=int, default=4); ap.add_argument('--anim-only', action='store_true')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    s = preview.reset()
    U, obs, bind, mats = preview.build(a.unit)
    own = not hasattr(U, 'MOVES_LIKE')
    meta = animation(U, bind) if own else {}
    p = f'{OUT}/{a.unit}.json'
    if a.anim_only:
        meta['tris'] = json.load(open(p))['tris']
        json.dump(meta, open(p, 'w'), separators=(',', ':'))
        sys.exit()
    s.world = bpy.data.worlds.new('w')
    lods, tris = [], []
    for lod in (0, 1):
        if lod:
            U, obs, _, mats = preview.build(a.unit, lod=1)
        o = join(obs, bind, f'lod{lod}')
        res = a.res if lod == 0 else a.res // 2
        unwrap(o, res)
        for x in lods:
            x.hide_render = True
        bake(o, mats, res, a.spp, f'{a.unit}_{lod}')
        lods.append(o)
        if lod:
            c = o.copy(); c.data = o.data.copy(); c.name = c.data.name = 'lod2'
            s.collection.objects.link(c)
            md = c.modifiers.new('d', 'DECIMATE'); md.ratio = 0.34; md.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = c
            bpy.ops.object.modifier_apply(modifier='d')
            if 'custom_normal' in c.data.attributes:
                c.data.attributes.remove(c.data.attributes['custom_normal'])
            lods.append(c)
    meta['tris'] = [sum(len(p.vertices) - 2 for p in o.data.polygons) for o in lods]
    bpy.ops.object.select_all(action='DESELECT')
    for o in lods:
        o.hide_render = False
        o.data.materials.clear()
        o.data.attributes.remove(o.data.attributes['bindpos'])
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{a.unit}.glb', export_format='GLB', use_selection=True, export_attributes=True,
                              export_materials='NONE', export_animations=False, export_yup=True)
    if own:
        json.dump(meta, open(p, 'w'), separators=(',', ':'))
    print('DONE', a.unit, meta)
