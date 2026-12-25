"""Patterns for unit skins: small tiles that repeat without a seam, used by the game and by Blender alike.
python patterns.py [--sheet preview.png]      (needs numpy and pillow; writes public/forge/skins/patterns.webp)

The file has one row of three gray squares per pattern, in the order of PATTERNS:
  fill    which of two shades of its color the paint has here (128: as it is, white: lighter, black: darker; 128 on average)
  height  how far the surface stands out (128: flat), for the light to catch
  line    where a thin line of the trim metal is laid in
u points to the right and is the way the unit faces, v points down. The order is saved in the game's skin table
(src/render/three/forge/skins/finishes.ts), so add new patterns at the end.
"""
import argparse, math, os
import numpy as np
from PIL import Image, ImageDraw

SIZE = 256
SS = 4  # drawn this much larger, then averaged down
N = SIZE * SS
OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/forge/skins/patterns.webp'))
V, U = np.mgrid[0:N, 0:N].astype(np.float32) / N
FLAT = np.full((N, N), .5, np.float32)
NONE = np.zeros((N, N), np.float32)


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(freq, seed, octaves=4, gain=.5):
    """Smooth noise that repeats, about -1 to 1."""
    rng = np.random.default_rng(seed)
    out, amp, total = np.zeros((N, N), np.float32), 1., 0.
    for o in range(octaves):
        f = freq * 2 ** o
        a = rng.random((f, f)) * 2 * math.pi
        gx, gy = np.cos(a).astype(np.float32), np.sin(a).astype(np.float32)
        x, y = U * f, V * f
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = x - x0, y - y0
        sx, sy = fx ** 3 * (fx * (fx * 6 - 15) + 10), fy ** 3 * (fy * (fy * 6 - 15) + 10)

        def corner(i, j):
            xi, yi = (x0 + i) % f, (y0 + j) % f
            return gx[yi, xi] * (fx - i) + gy[yi, xi] * (fy - j)
        a0 = corner(0, 0) * (1 - sx) + corner(1, 0) * sx
        a1 = corner(0, 1) * (1 - sx) + corner(1, 1) * sx
        out += amp * (a0 * (1 - sy) + a1 * sy)
        total += amp
        amp *= gain
    return out / total * 1.6


def cells(points, stretch=(1, 1)):
    """Distance to the nearest and second nearest point on a tile that wraps around, and which point it is."""
    d1 = np.full((N, N), 9., np.float32); d2 = d1.copy(); who = np.zeros((N, N), int)
    for k, (px, py) in enumerate(points):
        dx, dy = (U - px + .5) % 1 - .5, (V - py + .5) % 1 - .5
        d = np.hypot(dx * stretch[0], dy * stretch[1])
        near = d < d1
        d2 = np.where(near, d1, np.minimum(d2, d))
        who = np.where(near, k, who)
        d1 = np.where(near, d, d1)
    return d1, d2, who


def scatter(n, seed):
    """Points spread evenly at random over the tile."""
    rng = np.random.default_rng(seed)
    pts = [rng.random(2)]
    while len(pts) < n:
        c = rng.random((40, 2))
        d = [min(np.hypot(*((q - p + .5) % 1 - .5)) for p in pts) for q in c]
        pts.append(c[int(np.argmax(d))])
    return pts


def hexgrid(cols, rows):
    """Distance to the edge of a honeycomb cell in cell widths, and a number per cell."""
    x, y = U * cols, V * rows
    best = None
    for dy in (-1, 0, 1):
        r = np.round(y) + dy
        off = (r % 2) * .5
        c = np.round(x - off)
        dx, ddy = x - off - c, (y - r) * .866
        d = np.maximum(np.abs(dx), np.abs(dx) * .5 + np.abs(ddy) * .866)
        k = (r % rows) * 100 + (c % cols)
        if best is None:
            best = [d, k]
        else:
            m = d < best[0]
            best = [np.where(m, d, best[0]), np.where(m, k, best[1])]
    return .5 - best[0], best[1]


def shades(who, seed, levels):
    rng = np.random.default_rng(seed)
    ids = np.unique(who)
    table = {k: levels[i] for k, i in zip(ids, rng.integers(0, len(levels), len(ids)))}
    return np.vectorize(table.get, otypes=[np.float32])(who)


# --------------------------------------------------------------------------- the patterns
def hive():
    e, who = hexgrid(7, 8)
    return shades(who, 4, [.30, .5, .5, .68]), .5 + .3 * step(e, .02, .12) - .15, 1 - step(e, .035, .055)


def splinter():
    d1, d2, who = cells(scatter(26, 11), (1, 1.9))
    f = shades(who, 3, [.16, .5, .5, .84])
    return f, FLAT + .10 * step(d2 - d1, .0, .02), NONE


def tiger():
    w = noise(3, 5, 3) * .11 + noise(6, 9, 2) * .03
    s = np.abs(((U * 5 + w * 5 + np.abs(V - .5) * .9) % 1) - .5) * 2  # stripes lean back to both sides of the middle
    thick = .30 + noise(4, 21, 2) * .42
    k = 1 - step(s, thick - .05, thick + .05)
    return .60 - .56 * k, FLAT, NONE


def scales():
    n, rows = 8, 10
    h, line, tone = np.zeros((N, N), np.float32), np.zeros((N, N), np.float32), np.zeros((N, N), np.float32)
    done = np.zeros((N, N), bool)
    # every scale covers the root of the next row, so the front rows are drawn first
    for r in range(rows + 2, -3, -1):
        y = V * n - .5 * (r % 2)
        c = np.round(y)
        dx = U * rows - r
        d = np.hypot(np.where(dx < 0, dx * .62, dx * .9), (y - c) * 1.0)
        m = (d < .56) & ~done
        h = np.where(m, .28 + .5 * np.clip(-dx * .55 + .45, 0, 1), h)
        line = np.where(m, step(d, .47, .52), line)
        tone = np.where(m, .42 + .22 * np.clip(dx + .6, 0, 1), tone)
        done |= m
    return tone, h, line


def circuit():
    im = Image.new('L', (N, N)); pads = Image.new('L', (N, N))
    d, p = ImageDraw.Draw(im), ImageDraw.Draw(pads)
    rng = np.random.default_rng(12)
    g = 12
    used = set()
    DIRS = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
    w = N // g
    for _ in range(400):
        x, y = rng.integers(0, g, 2)
        if (x, y) in used:
            continue
        k = int(rng.choice([0, 0, 2, 4, 6])); path = [(x, y)]; free = {(x, y)}
        for _ in range(int(rng.integers(4, 11))):
            if rng.random() < .35:
                k = (k + int(rng.choice([-1, 1]))) % 8
            a, b = path[-1][0] + DIRS[k][0], path[-1][1] + DIRS[k][1]
            if (a % g, b % g) in used or (a % g, b % g) in free:
                break
            free.add((a % g, b % g)); path.append((a, b))
        if len(path) < 4:
            continue
        used |= free
        for ox in (-1, 0, 1):
            for oy in (-1, 0, 1):
                q = [((a + .5 + ox * g) * w, (b + .5 + oy * g) * w) for a, b in path]
                d.line(q, 255, int(w * .16), joint='curve')
                for (a, b) in (q[0], q[-1]):
                    p.ellipse([a - w * .26, b - w * .26, a + w * .26, b + w * .26], 255)
    line, dots = np.asarray(im, np.float32) / 255, np.asarray(pads, np.float32) / 255
    k = np.maximum(line, dots)
    return FLAT - .10, FLAT - .22 * k, k


def carbon():
    n = 16
    x, y = U * n, V * n
    i, j = np.floor(x), np.floor(y)
    over = ((i + j) % 4) < 2
    fx, fy = x - i, y - j
    along = np.where(over, fx, fy)
    across = np.where(over, fy, fx)
    bump = 1 - (np.abs(across - .5) * 2) ** 4
    return np.where(over, .60, .36) + .08 * bump, .30 + .38 * bump * (.7 + .3 * np.sin(along * math.pi)), NONE


def racer():
    """One large picture for the whole body: two stripes along the middle."""
    d = np.abs(V - .5)
    k = step(d, .012, .016) * (1 - step(d, .052, .056))
    thin = step(d, .066, .069) * (1 - step(d, .075, .078))
    return FLAT + .02, FLAT, np.maximum(k, thin)


def feather():
    n, rows, long = 4, 2, 2.1  # feathers side by side, rows of them, and how many rows one is long
    f, h, line = FLAT * 0, FLAT * 0, FLAT * 0
    done = np.zeros((N, N), bool)
    # like scales, the front rows lie on top and hide the roots of the next; tips point backward
    for r in range(rows + 3, -2, -1):
        y = V * n - .5 * (r % 2)
        c = np.round(y)
        dy = y - c
        t = np.clip((r - U * rows) / long, -1, 2)  # 0 at the root, 1 at the tip; the part that shows is .5 to 1
        half = .54 * np.sqrt(np.clip(1 - np.clip((t - .55) / .45, 0, 1) ** 2.6, 0, 1))
        m = (t >= 0) & (t < 1) & (np.abs(dy) < half) & ~done
        barb = np.sin((t * long * 13 + np.abs(dy) * 9) * math.pi)
        edge = np.abs(dy) / np.maximum(half, .01)
        tip = step(t - .10 * np.abs(dy), .80, .84)
        f = np.where(m, .66 - .40 * tip - .10 * step(edge, .5, 1) + .05 * barb, f)
        h = np.where(m, .34 + .34 * t - .22 * step(edge, .3, 1) + .06 * barb, h)
        line = np.where(m, 1 - step(np.abs(dy), .016 * (1.4 - t), .05 * (1.4 - t)), line)
        done |= m
    return f, h, line


def frost():
    p = scatter(22, 31)
    w = noise(5, 8, 3) * .02
    global U, V
    u, v = U, V
    U, V = u + w, v + noise(5, 18, 3) * .02
    d1, d2, who = cells(p)
    U, V = u, v
    e = d2 - d1
    crack = 1 - step(e, .006, .016)
    return shades(who, 9, [.44, .54, .62]) + .05 * noise(8, 3, 3) + .16 * (1 - step(e, 0, .05)), .5 + .25 * step(e, 0, .06) - .12, crack


def marble():
    """Pale stone that was broken once and put together again with metal in the cracks."""
    global U, V
    u, v = U, V
    U, V = u + noise(4, 41, 4) * .045, v + noise(4, 47, 4) * .045
    d1, d2, who = cells(scatter(6, 5))
    U, V = u, v
    e = d2 - d1
    wide = .010 + .008 * noise(5, 13, 2)
    crack = 1 - step(e, wide, wide + .010)
    grey = 1 - np.abs(np.sin((U * 2 - V * 3 + noise(3, 8, 4) * 1.5) * math.pi))
    return .60 - .16 * step(grey, .72, 1) * step(noise(3, 5, 2), -.3, .3) + shades(who, 2, [-.03, 0, .03]), FLAT + .16 * crack, crack


def contour():
    a = noise(2, 71, 3, .45) * 4.5
    f = a % 1
    e = np.minimum(f, 1 - f)
    gx = np.gradient(a, axis=1) * N; gy = np.gradient(a, axis=0) * N
    slope = np.maximum(np.hypot(gx, gy), 4)
    k = 1 - step(e / slope * 1.0, .0028, .0052)
    band = np.floor(a)
    return np.clip(.5 + band * .085, .2, .8), .5 + .10 * (band - band.min()) / max(1, band.max() - band.min()), k


def board():
    n = 4
    x, y = U * n, V * n
    i, j = np.floor(x), np.floor(y)
    fx, fy = np.minimum(x - i, 1 - x + i), np.minimum(y - j, 1 - y + j)
    e = np.minimum(fx, fy)
    dark = (i + j) % 2
    inner = step(e, .13, .14) * (1 - step(e, .17, .18))
    return np.where(dark > 0, .30, .62), .5 + .2 * step(e, .02, .06) - .1, inner * .8


def blueprint():
    im = Image.new('L', (N, N)); d = ImageDraw.Draw(im)
    for i in range(8):
        w = int(N * (.010 if i % 4 == 0 else .0045))
        a = N * i / 8
        d.line([(a, 0), (a, N)], 255 if i % 4 == 0 else 150, w); d.line([(0, a), (N, a)], 255 if i % 4 == 0 else 150, w)
    for (x, y, r) in ((.25, .25, .17), (.25, .25, .06), (.75, .75, .11), (.75, .25, .05), (.25, .75, .05)):
        d.ellipse([N * (x - r), N * (y - r), N * (x + r), N * (y + r)], outline=255, width=int(N * .010))
    d.line([(N * .5, N * .5), (N, 0)], 255, int(N * .008))
    k = np.asarray(im, np.float32) / 255
    return FLAT - .06, FLAT - .12 * k, k


def chevron():
    n = 5
    t = (U * n + np.abs(V * 2 % 1 - .5) * 2.0) % 1
    e = np.minimum(t, 1 - t)
    k = step(np.abs(t - .5), .22, .235)
    return .30 + .38 * k, .5 + .12 * k - .06, NONE + (1 - step(np.abs(np.abs(t - .5) - .2275), .0, .022)) * .0


def wave():
    n, rows = 4, 8
    f, h, line = FLAT * 0, FLAT * 0, FLAT * 0
    done = np.zeros((N, N), bool)
    for r in range(rows + 3, -3, -1):
        y = V * n - .5 * (r % 2)
        c = np.round(y)
        d = np.hypot((U * rows - r) * .5, y - c)
        m = (d < .52) & ((U * rows - r) < .02 + 1.1) & ~done
        ring = np.abs(((d / .52) * 3.0) % 1 - .5) * 2
        line = np.where(m, step(ring, .66, .78), line)
        h = np.where(m, .62 - .26 * step(ring, .5, .8), h)
        f = np.where(m, .44 + .16 * (1 - d / .52), f)
        done |= m
    return f, h, line


def digital():
    g = 32
    a = noise(4, 55, 2, .6)
    i, j = (np.floor(U * g) + .5) / g, (np.floor(V * g) + .5) / g
    s = a[(j * N).astype(int) % N, (i * N).astype(int) % N]
    f = np.where(s > .30, .84, np.where(s < -.28, .16, .5)).astype(np.float32)
    return f, FLAT, NONE


PATTERNS = [hive, splinter, tiger, scales, circuit, carbon, racer, feather, frost, marble, contour, board, blueprint, chevron, wave, digital]


def small(a):
    a = np.broadcast_to(np.asarray(a, np.float32), (N, N))
    return a.reshape(SIZE, SS, SIZE, SS).mean((1, 3))


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--sheet')
    a = ap.parse_args()
    rows = []
    for p in PATTERNS:
        fill, height, line = (small(c) for c in p())
        fill = fill + (.5 - fill.mean())  # as light as plain paint on average, so a skin never makes its unit darker
        rows.append(np.hstack([fill, height, line]))
        print(f'{p.__name__:10} fill average {fill.mean():.2f}, line share {line.mean():.2f}')
    im = Image.fromarray((np.vstack(rows).clip(0, 1) * 255 + .5).astype(np.uint8))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    im.convert('RGB').save(OUT, quality=88, method=6)
    print('DONE', OUT, im.size, os.path.getsize(OUT))
    if a.sheet:
        W = Image.new('L', (4 * SIZE * 3 // 1, 4 * SIZE))
        for i, r in enumerate(rows):
            W.paste(Image.fromarray((r.clip(0, 1) * 255).astype(np.uint8)), ((i % 4) * SIZE * 3, (i // 4) * SIZE))
        W.resize((W.width * 5 // 8, W.height * 5 // 8), Image.LANCZOS).save(a.sheet)


if __name__ == '__main__':
    main()
