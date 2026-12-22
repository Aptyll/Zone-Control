"""Shared humanoid rig: forward kinematics for the trunk, two-bone IK for arms and legs."""
import math
from mathutils import Matrix, Vector

BONES = ['pelvis', 'torso', 'head', 'padL', 'armUL', 'armFL', 'padR', 'armUR', 'armFR',
         'legUL', 'legLL', 'footL', 'legUR', 'legLR', 'footR', 'weapon', 'x1', 'x2']


def ik(root, target, l1, l2, pole):
    """Returns (mid joint, end) for a two-bone chain bending toward pole."""
    d = target - root
    dist = max(1e-4, min(d.length, (l1 + l2) * 0.999))
    dist = max(dist, abs(l1 - l2) * 1.02 + 1e-4)
    n = d.normalized()
    a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
    h = math.sqrt(max(0.0, l1 * l1 - a * a))
    p = pole - n * pole.dot(n)
    p = p.normalized() if p.length > 1e-5 else Vector((1, 0, 0))
    return root + n * a + p * h, root + n * dist


def limb(origin, end, fwd):
    """Matrix whose -Z runs from origin to end and whose +X leans toward fwd."""
    z = (origin - end).normalized()
    x = fwd - z * fwd.dot(z)
    if x.length < 1e-5:
        x = Vector((1, 0, 0)) - z * z.x
    x.normalize()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = origin
    return m


def solve(D, P):
    """D: dimensions. P: pose with pelvis, torso, head, weapon (matrices) and feet, hands, poles.
    Returns world matrices for every bone."""
    M = {}
    M['pelvis'] = P['pelvis']
    M['torso'] = M['pelvis'] @ Matrix.Translation(D['torso']) @ P['torso']
    M['head'] = M['torso'] @ Matrix.Translation(D['head']) @ P['head']
    M['weapon'] = M['torso'] @ P['weapon'] if not P.get('weapon_world') else P['weapon']
    for s, sgn in (('L', 1), ('R', -1)):
        sh = M['torso'] @ Vector((D['shoulder'][0], sgn * D['shoulder'][1], D['shoulder'][2]))
        grip = P.get('hand' + s)
        if grip is None:
            tgt = M['weapon'] @ Vector(D['grip' + s])
        else:
            tgt = M['torso'] @ Vector(grip) if not P.get('hand_world') else Vector(grip)
        pole = (M['torso'].to_3x3() @ Vector(P.get('elbow' + s, (-0.5, sgn * 0.8, -0.6))))
        el, en = ik(sh, tgt, D['armU'], D['armF'], pole)
        out = M['torso'].to_3x3() @ Vector((1, 0, 0))
        M['armU' + s] = limb(sh, el, out)
        M['armF' + s] = limb(el, en, M['torso'].to_3x3() @ Vector((0.35, -sgn * 0.6, 0.7)) if not P.get('fwd' + s) else M['torso'].to_3x3() @ Vector(P['fwd' + s]))
        # the shoulder plate follows a third of the arm swing
        q0 = M['torso'].to_quaternion()
        rest = M['torso'].to_3x3() @ Vector((0, sgn * 0.35, -1)).normalized()
        q = rest.rotation_difference((el - sh).normalized())
        q = q.slerp(q.__class__(), 1 - D.get('padFollow', 0.3))
        m = (q @ q0).to_matrix().to_4x4()
        m.translation = sh
        M['pad' + s] = m
        hip = M['pelvis'] @ Vector((D['hip'][0], sgn * D['hip'][1], D['hip'][2]))
        foot = P['foot' + s]
        ank = foot @ Vector((0, 0, 0))
        kp = P.get('knee' + s, (1, sgn * 0.18, 0))
        kn, an = ik(hip, ank, D['legU'], D['legL'], M['pelvis'].to_3x3() @ Vector(kp))
        kf = foot.to_3x3() @ Vector((1, 0, 0))
        M['legU' + s] = limb(hip, kn, M['pelvis'].to_3x3() @ Vector(kp))
        M['legL' + s] = limb(kn, an, (M['pelvis'].to_3x3() @ Vector(kp) + kf) * 0.5)
        f = foot.copy()
        f.translation = an
        M['foot' + s] = f
    for x in ('x1', 'x2'):
        if x in P:
            M[x] = M[D[x + '_parent']] @ Matrix.Translation(D[x]) @ P[x]
        else:
            M[x] = M['torso'].copy()
    return M
