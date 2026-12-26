"""Builds the Howitzer for the game: python build.py [bombard] [--size 2048] [--no-bake]

Writes public/forge/siege-tank/howitzer.glb (parts at three detail levels plus the deploy animation)
and the baked maps next to it. With the name of another armor (bombard.py) it writes that one's files,
which begin with its name. Needs `pip install bpy pillow numpy` on Python 3.13.
"""
import importlib
import os
import sys

import bpy
import addon_utils
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "../../../public/forge/siege-tank"))
sys.path.insert(0, HERE)
import model
import pose
import surface
from kit import SLOTS, shade

SIZE = int(sys.argv[sys.argv.index("--size") + 1]) if "--size" in sys.argv else 2048
ARMOR = importlib.import_module(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isalpha() else None
MODEL, MAPS = (ARMOR.NAME, f"{ARMOR.NAME}_") if ARMOR else ("howitzer", "")
FINER = 2 if ARMOR else 1  # how much finer the maps are baked than saved. Another armor is one more download, and half the size looks the same in the game
SAVED = SIZE // FINER
FRAMES = 64
LODS = {1: 0.26, 2: 0.07}


def select(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def unwrap(obs):
    select(obs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=np.radians(60), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=2.5 / SAVED, margin_method="ADD", rotate=True, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")


def bake(obs):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 6
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 6 * FINER
    sc.render.bake.use_selected_to_active = False
    # sources sit far apart so nothing shades its neighbor
    maps = {}
    for output in ("color", "mask", "orm", "normal"):
        img = bpy.data.images.new(output, SIZE, SIZE, alpha=False, float_buffer=False, is_data=output != "color")
        for s in SLOTS:
            surface.build(s, output)
            t = bpy.data.materials[s].node_tree
            node = t.nodes.new("ShaderNodeTexImage")
            node.image = img
            t.nodes.active = node
        select(obs)
        bpy.ops.object.bake(type="NORMAL" if output == "normal" else "EMIT", margin=6 * FINER)
        a = np.empty(SIZE * SIZE * 4, np.float32)
        img.pixels.foreach_get(a)
        a = a.reshape(SAVED, FINER, SAVED, FINER, 4).mean((1, 3))[::-1]
        maps[output] = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
        print("baked", output, flush=True)
    # the team mask lives in the upper half of alpha, so no browser throws away color where it is empty
    color = np.dstack([maps["color"][..., :3], 128 + maps["mask"][..., 0] // 2])
    Image.fromarray(color, "RGBA").save(f"{OUT}/{MAPS}color.webp", quality=88, exact=True, method=5)
    Image.fromarray(maps["orm"][..., :3]).save(f"{OUT}/{MAPS}orm.webp", quality=86, method=5)
    Image.fromarray(maps["normal"][..., :3]).save(f"{OUT}/{MAPS}normal.webp", quality=90, method=5)


def lods(sources):
    """Decimated copies that keep the UVs, so all levels share one set of maps."""
    out = {}
    for lvl, ratio in LODS.items():
        for me in {o.data for o in sources.values()}:
            tmp = bpy.data.objects.new("tmp", me.copy())
            bpy.context.collection.objects.link(tmp)
            mod = tmp.modifiers.new("d", "DECIMATE")
            mod.ratio = max(ratio, min(1.0, 14 / max(1, len(me.polygons))))
            dg = bpy.context.evaluated_depsgraph_get()
            m = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg), depsgraph=dg)
            if "custom_normal" in m.attributes:
                m.attributes.remove(m.attributes["custom_normal"])
            m.validate()
            tmp.modifiers.clear()
            tmp.data = m
            shade(tmp, 42)
            m = tmp.data
            m.name = f"{me.name}__{lvl}"
            out[(me.name, lvl)] = m
            bpy.data.objects.remove(tmp)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable("cycles")
    addon_utils.enable("io_scene_gltf2")
    if ARMOR:
        surface.LOOK.update(ARMOR.LOOK)
        surface.PAINTED, surface.STRIPED, surface.POLISHED = ARMOR.PAINTED, ARMOR.STRIPED, ARMOR.POLISHED
    o, w, a = model.assemble(ARMOR and ARMOR.PARTS)
    unique = list(o.values()) + [w, a]
    unwrap(unique)
    if "--no-bake" not in sys.argv:
        bake(unique)
    objs = model.finish_copies(o, w, a)
    bpy.context.view_layer.update()

    # mark glowing faces with a second UV: the game reads it instead of a fourth texture
    for me in {x.data for x in objs.values()}:
        uv = me.uv_layers.new(name="glow")
        g = SLOTS.index("glow")
        for p in me.polygons:
            for li in p.loop_indices:
                uv.data[li].uv = (1.0 if p.material_index == g else 0.0, 0.0)
        flat = bpy.data.materials.get("body") or bpy.data.materials.new("body")
        me.materials.clear()
        me.materials.append(flat)
        for p in me.polygons:
            p.material_index = 0

    base = {n: x.matrix_world.copy() for n, x in objs.items()}
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 0, FRAMES
    sc.render.fps = 30
    for x in objs.values():
        x.rotation_mode = "QUATERNION"
    last = {}
    for f in range(FRAMES + 1):
        mats, _, _ = pose.pose(f / FRAMES)
        for n, x in objs.items():
            loc, q, _ = (mats[n] @ base[n]).decompose()
            if n in last and last[n].dot(q) < 0:
                q.negate()
            last[n] = q
            x.location, x.rotation_quaternion = loc, q
            x.keyframe_insert("location", frame=f)
            x.keyframe_insert("rotation_quaternion", frame=f)
    sc.frame_set(0)
    low = lods(objs)
    tris = {0: 0, 1: 0, 2: 0}
    count = lambda me: sum(len(p.vertices) - 2 for p in me.polygons)
    for x in list(objs.values()):
        tris[0] += count(x.data)
        for lvl in LODS:
            m = low[(x.data.name, lvl)]
            tris[lvl] += count(m)
            c = bpy.data.objects.new(f"{x.name}__{lvl}", m)
            bpy.context.collection.objects.link(c)
            c.parent = x
    print("triangles per detail level", tris)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{MODEL}.glb", export_format="GLB", export_extras=True, export_yup=True, export_materials="NONE",
                              export_animations=True, export_animation_mode="SCENE", export_force_sampling=True, export_frame_range=True, export_tangents=False)
    print("glb bytes", os.path.getsize(f"{OUT}/{MODEL}.glb"))


main()
