"""Paints the ground marks used by the Howitzer: python ground.py [out_dir]

One 1024 x 1536 atlas, six tiles: two scorch marks, a tyre track strip and broken slab for the spades, two more scorch marks.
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


def step(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def scorch():
    """Burnt ground: a lumpy core with a chipped pale lip, broken streaks of very uneven width, loose ember points."""
    n, m, f, g = noise(3), noise(7), noise(26), noise(60, 2)
    # the outline bulges in a few directions instead of following a circle
    lump = 1 + 0.16 * np.sin(a * 2 + rng.uniform(0, 6)) + 0.12 * np.sin(a * 3 + rng.uniform(0, 6)) + 0.07 * np.sin(a * 7 + rng.uniform(0, 6))
    q = r / lump + 0.075 * n + 0.045 * m
    core = 1 - step(q + 0.05 * f, 0.12, 0.50)
    soot = 1 - step(q, 0.24, 0.80)
    # streaks bend with the noise and break up along their length
    streak = np.zeros((N, N))
    for _ in range(26):
        c, l = rng.uniform(-np.pi, np.pi), rng.uniform(0.50, 0.97) * rng.uniform(0.75, 1)
        w = rng.choice([0.018, 0.03, 0.05, 0.10], p=[0.35, 0.3, 0.2, 0.15])
        d = np.abs((a + 0.10 * m * r + 0.05 * n - c + np.pi) % (2 * np.pi) - np.pi)
        body = np.exp(-(d / w) ** 2) * np.clip((l - r) / 0.30, 0, 1) * step(r, 0.12, 0.30)
        streak = np.maximum(streak, body * rng.uniform(0.35, 0.9))
    streak *= step(m + 0.7 * f, -0.7, 0.5)
    dark = np.clip(core * (0.42 + 0.13 * m + 0.10 * f) + soot * (0.46 + 0.12 * m + 0.07 * f) + streak * 0.6, 0, 1)
    # broken surface: pale chips on the lip and scattered around it
    lip = np.exp(-((q - 0.37) / 0.055) ** 2)
    chips = 0.75 * lip * step(f + 0.5 * g, 0.9, 1.4) + 0.8 * step(g + 0.4 * f, 2.2, 2.5) * (1 - step(r, 0.45, 0.85)) * step(r, 0.2, 0.3)
    ember = np.zeros((N, N))
    for _ in range(70):
        d, t = abs(rng.normal(0, 0.24)), rng.uniform(-np.pi, np.pi)
        px, py, w = d * np.cos(t), d * np.sin(t), rng.uniform(0.004, 0.011)
        ember = np.maximum(ember, np.exp(-(((x - px) ** 2 + (y - py) ** 2) / w**2)) * rng.uniform(0.5, 1))
    ember = np.clip(ember + 0.28 * core * step(f, 0.9, 2.0), 0, 1)
    rim = 1 - step(r, 0.88, 0.99)
    return np.stack([dark * rim, ember * rim, np.clip(chips, 0, 1) * rim], -1)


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
    """A spade driven into a hard slab: a punched slot, broken wedges and a few short angular cracks."""
    f = noise(18)
    slot = (np.abs(x) < 0.15 + 0.03 * f) & (np.abs(y) < 0.36 + 0.03 * f)
    pts = np.stack([rng.uniform(-0.75, 0.75, 46), rng.uniform(-0.8, 0.8, 46)], 1)
    dist = np.stack([np.hypot(x - px, y - py) for px, py in pts])
    near = np.argsort(dist, 0)[:2]
    d1, d2 = np.take_along_axis(dist, near[:1], 0)[0], np.take_along_axis(dist, near[1:2], 0)[0]
    tone = rng.uniform(0, 1, 46)[near[0]]
    reach = np.hypot(x * 1.25, y * 0.95) + 0.05 * noise(5)
    line = (1 - step(d2 - d1, 0.006, 0.030)) * (1 - step(reach + 0.25 * tone, 0.38, 0.72))
    broken = (tone > 0.45) * (1 - step(reach, 0.28, 0.46))
    dark = np.clip(slot * 0.95 + line * 0.85 + broken * 0.28, 0, 1)
    pale = np.clip(broken * step(f, 0.0, 0.8) * 0.6 + (1 - step(np.abs(reach - 0.40), 0.0, 0.09)) * step(f, 0.9, 1.4) * 0.6, 0, 1) * (1 - slot)
    return np.stack([nd.gaussian_filter(dark, 0.7), dark * 0, pale], -1)


rows = [np.concatenate(p, 1) for p in ((scorch(), scorch()), (track(), cracks()), (scorch(), scorch()))]
img = (np.clip(np.concatenate(rows, 0), 0, 1) * 255 + 0.5).astype(np.uint8)
os.makedirs(OUT, exist_ok=True)
Image.fromarray(img).save(f"{OUT}/ground.webp", quality=88, method=5)
print("ground", os.path.getsize(f"{OUT}/ground.webp"))
