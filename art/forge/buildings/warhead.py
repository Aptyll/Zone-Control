"""The nuke for its order key: a short, heavy warhead with the eight sides of the bunkers, a red band and four fins.
Made of the same parts and paint as the soldiers (../units/kit.py), because it is only ever seen from close up."""
import math
import bmesh
from mathutils import Matrix, Vector
import trooper

NAME = 'warhead'
HEIGHT = 1.4
D, BIND, CLIPS = trooper.D, trooper.BIND, trooper.CLIPS
LOOK = {'white': dict(col='#8c3c34', rough=.46, wear=.3, grime=.4), 'rubber': dict(col='#0c0e11', rough=.6, grime=0)}
CUT = .293  # of the width: eight equal sides


def eight(*rings):
    return [(z, w, w, w * CUT) for z, w in rings]


def sign(B, bone, az, z, r):
    """Three blades around a dot, painted on the side at this angle."""
    hit, normal = B._on(bone, az, z)
    up = Vector((0, 0, 1))
    up = (up - normal * up.dot(normal)).normalized()
    frame = Matrix.Translation(hit) @ Matrix((up.cross(normal), up, normal)).transposed().to_4x4()
    arc = lambda a, b, d: [(d * math.cos(math.radians(t)), d * math.sin(math.radians(t))) for t in (a + (b - a) * i / 8 for i in range(9))]
    for shape in [arc(a - 30, a + 30, r) + arc(a + 30, a - 30, r * .34) for a in (90, 210, 330)] + [arc(0, 320, r * .2)]:
        tmp = bmesh.new()
        lo, hi = ([tmp.verts.new((x, y, t)) for x, y in shape] for t in (-.004, .003))
        tmp.faces.new(lo[::-1]); tmp.faces.new(hi)
        for i in range(len(shape)):
            j = (i + 1) % len(shape)
            tmp.faces.new((lo[i], lo[j], hi[j], hi[i]))
        B._commit(bone, tmp, 'rubber', frame, 0)


def model(B):
    b = 'pelvis'
    # body, from the tail to the nose
    B.chunk(b, eight((-.50, .28), (-.34, .50), (-.24, .66), (.18, .66)), 'metal', bevel=.03)
    B.chunk(b, eight((-.12, .70), (.05, .70)), 'white', bevel=.012)
    for z in (-.145, .075):
        B.chunk(b, eight((z - .016, .715), (z + .016, .715)), 'steel', bevel=.008)
    B.chunk(b, eight((.13, .69), (.40, .57), (.60, .25)), 'paint', bevel=.03)
    B.chunk(b, eight((.57, .28), (.65, .18)), 'steel', bevel=.02)
    sign(B, b, 45, .268, .112)
    # tail: four fins with cut corners, and a ring that holds them
    fin = [(.10, -.26), (.10, -.70), (.38, -.70), (.47, -.61), (.47, -.40), (.34, -.26)]
    for k in range(4):
        B.prism(b, fin, .055, 'paint', plane='xz', r=(0, 0, 67.5 + 90 * k), bevel=.012)
    B.chunk(b, eight((-.70, .22), (-.48, .28)), 'dark', bevel=.01)
    B.chunk(b, eight((-.60, .36), (-.54, .36)), 'steel', bevel=.008)

