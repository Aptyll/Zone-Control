"""The quarry's rock faces as continuous walls. Output: walls.bin / walls.json. Run terrain.py first.

Each bench edge is traced as a line and a face is built along it: beds (layers) run unbroken along the
whole wall, joints cut it into panels of very uneven width, the top is flush with the ground behind and
the foot is buried in fallen slate. World coordinates, so the whole quarry is one draw call.
"""
import contourpy
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

from kitlib import *
from lib import WORK

F = np.load(f'{WORK}/terrain_fields.npz')
ORIGIN, SPAN, WATER, BENCH = -260.0, 720.0, -8.0, 25.0
M = F['H'].shape[0]
S = SPAN / M
ax = ORIGIN + (np.arange(M) + 0.5) * S
rng = np.random.default_rng(77)
TINTS = [np.array(srgb(c)[:3]) for c in ('#565e66', '#4d555c', '#5f656a', '#575a5e', '#625f5a')]


def at(img, p):
    return map_coordinates(img, [(p[:, 1] - ORIGIN) / S - 0.5, (p[:, 0] - ORIGIN) / S - 0.5], order=1, mode='nearest')


class Wall:
    def __init__(self):
        self.P, self.N, self.M, self.A, self.T = [], [], [], [], []

    def quad(self, pts, facing, tint, ao, crown=(0, 0, 0, 0)):
        """Points in game axes, in ring order; turned over if the normal does not agree with `facing`. crown 1 = covered by the ground texture."""
        a, b, c, d = (np.asarray(q, float) for q in pts)
        n = np.cross(c - a, d - b)
        l = np.linalg.norm(n)
        if l < 1e-6:
            return
        n = n / l
        if n @ np.asarray(facing, float) < 0:
            n, (a, b, c, d), ao, crown = -n, (d, c, b, a), ao[::-1], crown[::-1]
        o = len(self.P)
        for q, s, k in zip((a, b, c, d), ao, crown):
            self.P.append((q[0], -q[2], q[1]))        # Pack expects Blender axes
            self.N.append((n[0], -n[2], n[1]))
            self.M.append((ROCK, 0, 0, k, *tint, 0))
            self.A.append(s)
        self.T += [(o, o + 1, o + 2), (o, o + 2, o + 3)]


W = Wall()
smooth_face = gaussian_filter(F['face'], 2.2)
valid = (F['w_nat'] < 0.5) & (F['tip'] < 0.05) & (F['rw'] < 0.12) & (F['dist'] > 9) & (F['wet'] < 2)
total = 0.0
for level in range(4):
    lines = contourpy.contour_generator(ax, ax, smooth_face).lines(level * BENCH + 0.6)
    for ln in lines:
        seg = np.r_[0, np.cumsum(np.hypot(*np.diff(ln, axis=0).T))]
        if seg[-1] < 14:
            continue
        u = np.arange(0, seg[-1], 0.5)
        p = np.stack([np.interp(u, seg, ln[:, i]) for i in (0, 1)], 1)
        p = gaussian_filter1d(p, 3, axis=0, mode='nearest')
        ok = at(valid.astype(np.float32), p) > 0.5
        ok &= (np.abs(p - 100) < 345).all(1)
        d = np.gradient(p, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        out = np.stack([d[:, 1], -d[:, 0]], 1)            # which side is downhill
        if (at(F['face'], p + out * 3) > at(F['face'], p - out * 3)).mean() > 0.5:
            out = -out
        hi = gaussian_filter1d(at(F['H'], p - out * 3.2), 4)
        lo = gaussian_filter1d(np.minimum(at(F['H'], p + out * 2.6), at(F['H'], p + out * 4.5)), 4)
        # one set of beds for the whole face: thick and thin layers, gently dipping
        beds = [0.0]
        while beds[-1] < 1:
            beds.append(beds[-1] + rng.choice([0.05, 0.08, 0.13, 0.2, 0.27], p=[.2, .25, .25, .2, .1]))
        beds = np.array(beds) / beds[-1]
        setback = np.cumsum(rng.choice([0.0, 0.05, 0.12, 0.5], len(beds), p=[.35, .3, .25, .1]))
        setback *= min(1.0, 1.9 / max(setback[-1], 0.1))
        runs = np.split(np.arange(len(p)), np.where(np.diff(ok.astype(int)) != 0)[0] + 1)
        for run in runs:
            if not ok[run[0]] or len(run) < 16:
                continue
            total += len(run) * 0.5
            # joints: a few big gaps, widths from under 1 to over 10 units
            cut = [0]
            while cut[-1] < len(run) - 1:
                cut.append(min(len(run) - 1, cut[-1] + int(np.clip(rng.lognormal(1.9, 0.75), 2, 26))))
            if len(cut) > 2 and cut[-1] - cut[-2] < 3:
                cut.pop(-2)
            push = 0.0
            prev = None
            for c0, c1 in zip(cut[:-1], cut[1:]):
                push = 0.45 * push + rng.normal(0, 0.42)
                tone = TINTS[rng.integers(0, 5)] * rng.uniform(0.9, 1.08)
                missing = rng.integers(1, 4) if rng.random() < 0.22 else 0      # beds lost from the top of this panel
                cols = np.unique(np.r_[np.arange(c0, c1, 4), c1])
                idx = run[cols]
                edge = min(1.0, min(run[c0] - run[0], run[-1] - run[c1]) * 0.5 / 7 + 0.0)      # die into the slope at the ends
                nb = len(beds) - missing
                ring = []
                for b in range(nb):
                    for side in (0, 1):                # bottom and top edge of each bed: a step between beds
                        if b == nb - 1 and side == 1:
                            break
                        t = beds[b + side]
                        y = lo[idx] - 1.2 + (hi[idx] - lo[idx] + 1.2 + 0.1) * t
                        off = 1.5 + push - setback[b] - 0.10 * rng.random() - (1 - edge) * 1.2
                        q = p[idx] + out[idx] * off
                        ring.append(np.stack([q[:, 0], y, q[:, 1]], 1))
                ring = np.array(ring)
                nr = len(ring)
                for r in range(nr - 1):
                    ledge = r % 2 == 1
                    f = r / (nr - 1)
                    shade = tone * (0.86 + 0.22 * ((beds[r // 2] * 37.7) % 1))
                    ao0, ao1 = (0.5 + 0.45 * f, 0.62 + 0.38 * f)
                    if ledge:
                        ao0 = ao1 = 0.95
                    for c in range(len(idx) - 1):
                        a, b_, c_, d_ = ring[r, c], ring[r, c + 1], ring[r + 1, c + 1], ring[r + 1, c]
                        s = (ao0, ao0, ao1, ao1)
                        o2 = out[idx[c]]
                        W.quad((a, b_, c_, d_), (o2[0], 1.0 if ledge else 0.2, o2[1]), shade, s)
                # the crown runs back into the hill and dips under the turf
                back = p[idx] - out[idx] * rng.uniform(3.6, 5.2)
                ty = np.minimum(hi[idx] - 0.5, at(F['H'], back) - 0.25)
                tail = np.stack([back[:, 0], ty, back[:, 1]], 1)
                cov = 1.0 if not missing else 0.55
                for c in range(len(idx) - 1):
                    q = (ring[-1, c], ring[-1, c + 1], tail[c + 1], tail[c])
                    k = (cov * 0.55, cov * 0.55, 1, 1)
                    W.quad(q, (0, 1, 0), tone, (1, 1, 1, 1), k)
                # side cheeks where neighbouring panels stand at different depths
                for j, e in ((0, c0), (-1, c1)):
                    i = run[e]
                    deep = np.array([ring[r, j] - np.array([out[i, 0], 0, out[i, 1]]) * 3.0 for r in range(nr)])
                    # the crown slopes back here: keep the cheek under it or its tip shows as a spike
                    top = ring[-1, j, 1]
                    deep[:, 1] = np.minimum(deep[:, 1], top + (tail[j, 1] - top) * 0.8 - 0.05)
                    for r in range(nr - 1):
                        q = (ring[r, j], ring[r + 1, j], deep[r + 1], deep[r])
                        f = r / (nr - 1)
                        along = d[i] * (-1 if j == 0 else 1)
                        W.quad(q, (along[0], 0, along[1]), tone * 0.9, (0.45 + 0.4 * f, 0.5 + 0.4 * f, 0.3, 0.3))
print('wall length', round(total), 'quads', len(W.T) // 2)
pk = Pack()
pk.add('walls', {'P': np.array(W.P), 'N': np.array(W.N), 'M': np.array(W.M, float), 'ao': np.clip(np.array(W.A), 0, 1), 'tri': np.array(W.T)})
pk.save('walls')
