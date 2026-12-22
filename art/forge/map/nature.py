"""Cliff blocks, boulders, pines and grass tufts for Harrow Quarry. Output: nature.bin / nature.json."""
from kitlib import *

SLATE = ['#565e66', '#4c545c', '#5f666b', '#545258', '#625e58']


def cliff(seed, bevel=1.0):
    """A quarried slate face, 10 wide and 10 high: columns of split blocks stepping back, with a broken foot."""
    k = Kit(seed)
    r = k.rng
    x = -5.6
    while x < 5.6:
        w = r.uniform(0.9, 2.3)
        z = -0.5
        depth = r.uniform(-0.4, 1.0)
        top = r.uniform(8.2, 9.5) + (r.random() < 0.15) * 0.9
        while z < top:
            h = min(r.uniform(0.7, 3.0), top - z + 0.2)
            depth += r.uniform(-0.12, 0.42) * (0.4 if z < 3 else 1)
            y0 = depth                       # front face; +y goes into the hill
            j = lambda a=0.13: r.normal(0, a)
            back = 5 + r.uniform(-1.2, 1.4)
            tail = r.uniform(0.3, 1.1) * (z + h >= top)      # crowns dip into the hill behind
            pts = [(x + j(), y0 + j(), z), (x + w + j(), y0 + j(), z), (x + w, back, z), (x, back, z),
                   (x + j(), y0 + j() + 0.1, z + h + j(0.06)), (x + w + j(), y0 + j() + 0.1, z + h + j(0.06)), (x + w - 0.2, back, z + h - tail), (x + 0.2, back, z + h - tail)]
            k.hull(pts, Mat(ROCK, SLATE[r.integers(0, 5)]), 0.05 * bevel, shade=r.uniform(0.8, 1.12))
            z += h
        x += w * r.uniform(0.86, 1.0)
    for _ in range(9):
        s = r.uniform(0.35, 1.25)
        px, py = r.uniform(-5, 5), r.uniform(-3.0, -0.2)
        k.hull(chunk(r, s, 0.55) + np.array([px, py, s * 0.2]), Mat(ROCK, SLATE[r.integers(0, 5)]), 0.03 * bevel, shade=r.uniform(0.8, 1.1))
    return k.pack(3.5, ground=-0.4)


def chunk(r, s, flat=0.7, n=13):
    """Points of an angular block: a random box with its corners knocked off."""
    p = r.uniform(-1, 1, (n, 3))
    p /= np.abs(p).max(1, keepdims=True) * r.uniform(1.0, 1.3, (n, 1))
    a = r.uniform(0, math.tau)
    p = p * np.array([1.0, r.uniform(0.6, 0.95), flat]) * s
    c, si = math.cos(a), math.sin(a)
    return np.stack([p[:, 0] * c - p[:, 1] * si, p[:, 0] * si + p[:, 1] * c, p[:, 2]], 1)


def boulder(seed, bevel=1.0):
    k = Kit(seed)
    r = k.rng
    k.hull(chunk(r, 1.0, 0.72, 18) + np.array([0, 0, 0.35]), Mat(ROCK, SLATE[seed % 5]), 0.07 * bevel)
    for _ in range(3):
        a = r.uniform(0, math.tau)
        s = r.uniform(0.2, 0.42)
        k.hull(chunk(r, s) + np.array([math.cos(a) * 1.15, math.sin(a) * 1.05, s * 0.3]), Mat(ROCK, SLATE[r.integers(0, 5)]), 0.03 * bevel)
    return k.pack(1.5, ground=0.0)


def pine(seed, height, radius, ragged, far=False):
    """Scots-pine-like conifer from drooping bough cards. M columns reused as: u, v, sway, unused; tint is the bough shade."""
    r = np.random.default_rng(seed)
    P, N, M, A, T = [], [], [], [], []

    def quad(pts, uvs, nrm, sway, tint, ao):
        o = len(P)
        for p, uv, a in zip(pts, uvs, ao):
            P.append(p)
            N.append(nrm(p))
            M.append((uv[0] * 255, uv[1], sway, 0, *tint, 0))
            A.append(a)
        T.extend([(o, o + 1, o + 2), (o, o + 2, o + 3)])

    # trunk: a tapered tube mapped to the bough stem in the texture
    lean = r.normal(0, 0.02, 2)
    segs = 6
    for i in range(0 if far else 6):
        z0, z1 = height * 0.97 * i / 6, height * 0.97 * (i + 1) / 6
        r0, r1 = 0.34 * height / 11 * (1 - i / 6.6), 0.34 * height / 11 * (1 - (i + 1) / 6.6)
        for s in range(segs):
            a0, a1 = s / segs * math.tau, (s + 1) / segs * math.tau
            pts = [np.array([math.cos(a) * rr + lean[0] * z, math.sin(a) * rr + lean[1] * z, z]) for a, rr, z in ((a0, r0, z0), (a1, r0, z0), (a1, r1, z1), (a0, r1, z1))]
            quad(pts, [(0.02, 0.5)] * 4, lambda p: np.array([p[0], p[1], 0.05]) / (np.hypot(p[0], p[1]) + 0.06), 0, (0.5, 0.42, 0.36), [0.55] * 4)
    z = height * r.uniform(0.13, 0.2)
    ang = r.uniform(0, 6.28)
    while z < height * 0.97:
        t = (z / height - 0.13) / 0.87
        L = radius * (1 - t) ** 0.82 * (0.72 + 0.28 * min(1, t * 6)) + 0.35
        n = int(np.clip(round(7.5 - 3.2 * t), 4, 8))
        for i in range(n):
            if r.random() < ragged * (1 - t):
                continue
            a = ang + i / n * math.tau + r.normal(0, 0.16)
            l = L * r.uniform(0.78, 1.16)
            w = min(l * 0.62, 1.7) * r.uniform(0.85, 1.1)
            pitch = 0.30 * t - 0.10 + r.normal(0, 0.07)
            droop = -0.30 * (1 - 0.7 * t)
            c, s = math.cos(a), math.sin(a)
            z0 = z + r.normal(0, 0.10)
            side = np.array([-s, c, 0])

            def pt(u, v):
                d = u * l
                return np.array([c * d + lean[0] * z0, s * d + lean[1] * z0, z0 + d * pitch + droop * l * u * u - abs(v) * w * 0.28]) + side * v * w
            sh = r.uniform(0.78, 1.18)
            warm = r.uniform(0.9, 1.12)
            tint = (0.62 * sh * warm, 0.62 * sh, 0.6 * sh)
            nrm = lambda p: (lambda q: q / np.linalg.norm(q))(np.array([p[0], p[1], 0.55 * radius + 0.35 * (p[2] - z0 + 0.6)]))
            # inner parts of the crown sit in shade
            ain, aout = 0.26 + 0.25 * t, 0.92
            for sgn in (-1, 1):
                for u0, u1 in ((0.0, 0.5), (0.5, 1.0)) if l > radius * 0.45 and not far else ((0.0, 1.0),):
                    e0, e1 = ain + (aout - ain) * u0, ain + (aout - ain) * u1
                    q = [pt(u0, 0), pt(u1, 0), pt(u1, sgn), pt(u0, sgn)]
                    uv = [(u0, 0.5), (u1, 0.5), (u1, 0.5 + 0.5 * sgn), (u0, 0.5 + 0.5 * sgn)]
                    quad(q, uv, nrm, 0.35 + 0.65 * t, tint, [e0, e1, e1, e0])
        ang += 0.9
        z += height * (0.066 - 0.022 * t) * r.uniform(0.85, 1.15)
    # leader
    for a in (0.3, 1.9):
        c, s = math.cos(a), math.sin(a)
        q = [np.array([c * d + lean[0] * zz, s * d + lean[1] * zz, zz]) for d, zz in ((-0.28, height * 0.93), (0.28, height * 0.93), (0.28, height * 1.05), (-0.28, height * 1.05))]
        quad(q, [(0.55, 0.2), (0.55, 0.8), (1, 0.8), (1, 0.2)], lambda p: np.array([0, 0, 1.0]), 1, (0.66, 0.66, 0.6), [0.9] * 4)
    M = np.array(M, float)
    return {'P': np.array(P), 'N': np.array(N), 'M': M, 'ao': np.array(A), 'tri': np.array(T)}


def tuft(seed):
    """A clump of tall dry grass and heather: plain triangles, no texture needed at this size."""
    k = Kit(seed)
    r = k.rng
    P, N, M, A, T = [], [], [], [], []
    for i in range(64):
        a, d = r.uniform(0, math.tau), abs(r.normal(0, 0.36))
        x, y = math.cos(a) * d, math.sin(a) * d
        h = r.uniform(0.35, 0.8) * max(0.35, 1.05 - d)
        # blades lean outward but also with the wind, so a clump is not a star
        b = a + r.normal(0, 0.9)
        lean = h * r.uniform(0.1, 0.5)
        lx, ly = math.cos(b) * lean + 0.12 * h, math.sin(b) * lean
        w = r.uniform(0.02, 0.036)
        px, py = -math.sin(b) * w, math.cos(b) * w
        o = len(P)
        P += [(x - px, y - py, 0), (x + px, y + py, 0), (x + lx, y + ly, h)]
        N += [(0, 0, 1)] * 3
        q = r.random()
        c = np.array(srgb('#7a7350')[:3]) * (1 - q) + np.array(srgb('#5c6141')[:3]) * q
        if r.random() < 0.1:
            c = np.array(srgb('#66525a')[:3])
        for s in (0.0, 0.0, 1.0):
            M.append((GRASS, 0, s, 0, *c, 0))
        A += [0.35, 0.35, 1.0]
        T.append((o, o + 1, o + 2))
    return {'P': np.array(P, float), 'N': np.array(N, float), 'M': np.array(M, float), 'ao': np.array(A), 'tri': np.array(T)}


if __name__ == '__main__':
    p = Pack()
    for i in range(4):
        p.add(f'cliff{i}', cliff(20 + i))
    for i in range(3):
        p.add(f'boulder{i}', boulder(40 + i))
    p.add('pine0', pine(1, 12.0, 3.3, 0.05))
    p.add('pine1', pine(2, 9.5, 2.9, 0.12))
    p.add('pine2', pine(3, 13.5, 3.0, 0.24))
    # the same shapes without bevels and with fewer cards, for the zoomed-out view
    for i in range(4):
        p.add(f'far_cliff{i}', cliff(20 + i, 0))
    for i in range(3):
        p.add(f'far_boulder{i}', boulder(40 + i, 0))
    p.add('far_pine0', pine(1, 12.0, 3.3, 0.05, True))
    p.add('far_pine1', pine(2, 9.5, 2.9, 0.12, True))
    p.add('far_pine2', pine(3, 13.5, 3.0, 0.24, True))
    p.add('tuft0', tuft(5))
    p.save('nature')
