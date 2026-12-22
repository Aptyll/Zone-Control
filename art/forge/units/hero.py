"""Final beauty render of the three units together (Cycles). python hero.py <out.png> [--res 1920] [--spp 96] [--team 0]"""
import argparse, math
import bpy
from mathutils import Matrix, Vector
import preview, rig

ap = argparse.ArgumentParser()
ap.add_argument('out'); ap.add_argument('--res', type=int, default=1920)
ap.add_argument('--spp', type=int, default=96); ap.add_argument('--team', type=int, default=0)
a = ap.parse_args()
s = preview.reset()
preview.studio(s)
CAST = [('brute', 'fire', .5, (-.9, .1), -10), ('trooper', 'idle', .1, (.75, -1.5), -4), ('raider', 'run', .06, (.35, 1.95), -22)]
for name, clip, t, (x, y), yaw in CAST:
    U, obs, bind, mats = preview.build(name, preview.TEAMS[a.team])
    M = rig.solve(U.D, U.CLIPS[clip][0](t))
    W = Matrix.Translation(Vector((x, y, 0))) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
    for b, ob in obs.items():
        ob.matrix_world = W @ M[b]
preview.VIEWS['group'] = (-26, 17)
preview.camera(s, 'group', (.1, .3, .8), 6.2)
bpy.data.materials['g'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.11, .095, .08, 1)  # dusty floor so dark legs separate
s.cycles.samples = a.spp
s.render.resolution_x, s.render.resolution_y = a.res, a.res * 9 // 16
s.render.filepath = a.out
bpy.ops.render.render(write_still=True)
