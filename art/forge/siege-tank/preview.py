"""Quick clay previews: python preview.py out_dir [q rts rear] [p ...] [--armor bombard]"""
import importlib
import math
import sys

import bpy
import addon_utils
from mathutils import Vector

addon_utils.enable("cycles")
sys.path.insert(0, __file__.rsplit("/", 1)[0])
import model
import pose

COL = {"team": (0.03, 0.22, 0.55), "plate": (0.23, 0.25, 0.27), "metal": (0.075, 0.085, 0.10), "dark": (0.02, 0.022, 0.026),
       "steel": (0.42, 0.44, 0.46), "barrel": (0.08, 0.09, 0.10), "rubber": (0.018, 0.018, 0.02), "glass": (0.02, 0.05, 0.06), "glow": (0.9, 0.4, 0.1), "mark": (0.5, 0.46, 0.4), "warn": (0.45, 0.25, 0.03), "brass": (0.30, 0.19, 0.07)}
ARMOR = {"plate": (0.27, 0.31, 0.36), "metal": (0.075, 0.09, 0.11), "barrel": (0.15, 0.18, 0.21), "warn": (0.5, 0.46, 0.4)}  # how the knights differ


def materials(own=()):
    for n, c in {**COL, **dict(own)}.items():
        m = bpy.data.materials.get(n) or bpy.data.materials.new(n)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*c, 1)
        b.inputs["Roughness"].default_value = 0.45
        b.inputs["Metallic"].default_value = 0.7 if n in ("steel", "metal", "brass") or (own and n in ("plate", "barrel")) else 0.1


def stage(res=(720, 520), samples=10):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.use_persistent_data = True
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.view_settings.view_transform = "AgX"
    w = sc.world or bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.35, 0.45, 0.6, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.55
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.5
    sun.data.angle = 0.05
    sun.data.color = (1, 0.93, 0.82)
    sun.rotation_euler = Vector((0.45, 0.55, -1)).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(sun)
    bpy.ops.mesh.primitive_plane_add(size=60)
    g = bpy.context.object
    gm = bpy.data.materials.new("ground")
    gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.10, 0.12, 1)
    g.data.materials.append(gm)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def look(cam, az, el, scale, target=(0, 0, 0.8), ortho=True):
    a, e = math.radians(az), math.radians(el)
    d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
    cam.location = Vector(target) + d * 20
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale


def apply(objs, base, p):
    mats, _, _ = pose.pose(p)
    for n, ob in objs.items():
        ob.matrix_world = mats[n] @ base[n]


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    out = sys.argv[1]
    args = sys.argv[2:]
    armor = importlib.import_module(args.pop(args.index("--armor") + 1)) if "--armor" in args else None
    views = [a for a in args if a.isalpha()]
    ps = [float(a) for a in args if a[0].isdigit()] or [0, 1]
    objs = model.finish_copies(*model.assemble(armor and armor.PARTS))
    print("tris", sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs.values()))
    materials(ARMOR if armor else ())
    cam = stage()
    bpy.context.view_layer.update()
    base = {n: o.matrix_world.copy() for n, o in objs.items()}
    for p in ps:
        apply(objs, base, p)
        for nm, az, el, sc_ in [v for v in (("q", -40, 32, 6.0), ("rts", -62, 60, 6.6), ("rear", 150, 28, 6.4)) if not views or v[0] in views]:
            look(cam, az, el, sc_, (-0.3 if p > 0.5 else 0, 0, 1.0))
            bpy.context.scene.render.filepath = f"{out}/{nm}_{int(p * 100):03d}.png"
            bpy.ops.render.render(write_still=True)
