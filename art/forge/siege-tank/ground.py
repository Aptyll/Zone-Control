"""Paints the ground marks used by the Howitzer: python ground.py [out_dir]

One 1024 x 1024 atlas, four tiles: two scorch marks, a tyre track strip, and cracked earth for the spades.
Channels: R darkness, G embers, B thrown dirt (light), A unused.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as nd

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../public/forge/siege-tank")
N = 512
rng = np.random.default_rng(3)
y, x = np.mgrid[0:N, 0:N] / (N - 1) * 2 - 1
r = np.hypot(x, y)
a = np.arctan2(y, x)


def noise(scale, octaves=5, gain=0.55):
    out = np.zeros((N, N))
    amp = 1.0
    for o in range(octaves):
        n = min(N, int(scale * 2**o))
        out += amp * nd.zoom(rng.standard_normal((n + 3, n + 3)), N / n, order=3)[:N, :N]
        amp *= gain
    return out / out.std()


def rays(count, sharp, lo, hi):
    """Streaks thrown outward, each with its own length and width."""
    out = np.zeros((N, N))
    for _ in range(count):
        c, w, l = rng.uniform(-np.pi, np.pi), rng.uniform(0.012, 0.05), rng.uniform(lo, hi)
        d = np.abs((a - c + np.pi) % (2 * np.pi) - np.pi)
        out = np.maximum(out, np.exp(-(d / (w * (0.5 + r))) ** sharp) * np.clip((l - r) / 0.35, 0, 1) * rng.uniform(0.5, 1))
    return out


def step(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def scorch():
    n, f = noise(4), noise(22)
    body = 1 - step(r + 0.10 * n + 0.03 * f, 0.22, 0.72)
    streak = rays(46, 1.6, 0.55, 0.98)
    dark = np.clip(body * (0.82 + 0.10 * f) + streak * 0.55 * (1 - body), 0, 1)
    # a shallow crater: paler churned dirt inside a dark lip
    pit = 1 - step(r + 0.05 * n, 0.10, 0.30)
    dirt = np.clip(pit * (0.35 + 0.16 * f) + rays(30, 1.4, 0.4, 0.8) * step(f, 0.3, 1.2) * 0.5 * step(r, 0.2, 0.35), 0, 1)
    veins = np.exp(-(np.abs(noise(9, 4)) / 0.10) ** 1.2)
    ember = np.clip(veins * (1 - step(r + 0.08 * n, 0.22, 0.52)) + (f > 2.1) * (1 - step(r, 0.3, 0.7)), 0, 1)
    rim = 1 - step(r, 0.86, 0.99)
    return np.stack([dark * rim, nd.gaussian_filter(ember, 0.8) * rim, dirt * rim], -1)


def track():
    """Chevron tread print, runs along x and repeats at the tile edges."""
    u = (x + 1) / 2
    p = np.abs(((u * 6 + np.abs(y) * 1.1) % 1) - 0.5) * 2
    v = step(p, 0.42, 0.58) * (1 - step(np.abs(y), 0.68, 0.80)) * step(np.abs(y), 0.05, 0.12)
    v = v * 0.75 + 0.25 * (1 - step(np.abs(y), 0.66, 0.86))
    f = noise(20)
    v *= np.clip(0.75 + 0.22 * f, 0, 1)
    return np.stack([v, v * 0, v * 0], -1)


def cracks():
    n = noise(5)
    c = np.zeros((N, N))
    for _ in range(9):
        t = rng.uniform(-1.9, 1.9)
        px, py = 0.0, 0.0
        for s in range(rng.integers(9, 18)):
            t += rng.normal(0, 0.34)
            qx, qy = px + np.cos(t) * 0.05, py + np.sin(t) * 0.05
            dx, dy = qx - px, qy - py
            h = np.clip(((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy), 0, 1)
            d = np.hypot(x - px - h * dx, y - py - h * dy)
            c = np.maximum(c, 1 - step(d, 0.004, 0.022 * (1 - s / 20)))
            px, py = qx, qy
    churn = 1 - step(np.hypot(x * 1.5, y * 0.8) + 0.09 * n, 0.12, 0.42)
    dark = np.clip(c * 0.95 + churn * 0.55, 0, 1)
    return np.stack([dark, dark * 0, np.clip(churn * step(noise(24), 0.2, 1.1) * 0.7, 0, 1)], -1)


top = np.concatenate([scorch(), scorch()], 1)
bottom = np.concatenate([track(), cracks()], 1)
img = (np.clip(np.concatenate([top, bottom], 0), 0, 1) * 255 + 0.5).astype(np.uint8)
os.makedirs(OUT, exist_ok=True)
Image.fromarray(img).save(f"{OUT}/ground.webp", quality=88, method=5)
print("ground", os.path.getsize(f"{OUT}/ground.webp"))
