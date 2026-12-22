"""Draws the muzzle flash flipbook: python flash.py [out_dir]

A side view of the blast with the muzzle at (-0.62, 0) firing toward +x: a ragged forward cone and two short fans
from the brake ports. It burns from the tips inward and turns to thin smoke. 8 x 8 frames, same channels as smoke.py:
R light, G heat, B sky light, A coverage.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as nd

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../public/forge/siege-tank")
C, FRAMES = 128, 64
S = 2 * C  # drawn at twice the size, then reduced
rng = np.random.default_rng(41)
Y, X = np.mgrid[0:S, 0:S] / (S - 1) * 2 - 1
Y = -Y


def field(n, octaves=5, gain=0.58):
    """Value noise on a 512 sheet that wraps without a seam, so it can stream with the gas."""
    j, i = np.mgrid[0:512, 0:512]
    out = np.zeros((512, 512))
    a = 1.0
    for o in range(octaves):
        k = n * 2**o
        g = rng.standard_normal((k, k))
        out += a * nd.map_coordinates(g, [j * k / 512, i * k / 512], order=3, mode="grid-wrap")
        a *= gain
    return out / out.std()


NA, NB = field(5), field(9)


def at(f, u, v):
    return nd.map_coordinates(f, [(v * 128) % 512, (u * 128) % 512], order=1, mode="grid-wrap")


def lobe(angle, length, spread, t, seed, ox=-0.62, oy=0.0):
    """One tongue of gas. Returns (coverage 0..1+, heat 0..1+)."""
    c, s = np.cos(angle), np.sin(angle)
    u = ((X - ox) * c + (Y - oy) * s) / length  # along the tongue
    v = (-(X - ox) * s + (Y - oy) * c) / length
    grow = 1 - np.exp(-(t + 0.045) * 26)
    wide = spread * (0.10 + 0.95 * np.clip(u, 0, 2) ** 0.72) * (0.75 + 0.6 * t * 4)
    push = t * 5.5
    n1 = at(NA, u * 1.1 - push + seed, v * 2.4 + seed * 1.7)
    n2 = at(NB, u * 1.6 - push * 1.4 + seed * 2.3, v * 3.6 + seed)
    ragged = 0.30 * n1 + 0.17 * n2
    side = 1 - np.abs(v) / np.maximum(wide, 1e-3)
    tip = (grow - u) / 0.42
    root = np.clip((u + 0.02) / 0.03, 0, 1)
    body = np.minimum(np.clip(side * 1.5, -2, 1.3), np.clip(tip, -2, 1.3)) + ragged * (0.35 + 1.0 * np.clip(u, 0, 1.4))
    # the gas thins with time, holes first
    body = (body - 0.10 - 3.2 * max(0.0, t - 0.10)) * root
    heat = np.clip(1.35 - u * 0.75 - 7.5 * t + 0.22 * n2 + 0.35 * np.clip(side, 0, 1), 0, 1.4)
    return body, heat


def smooth(v, a, b):
    k = np.clip((v - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


sheet = np.zeros((8 * C, 8 * C, 4), np.uint8)
for f in range(FRAMES):
    t = f / FRAMES * 0.42
    cover = np.zeros((S, S))
    heat = np.zeros((S, S))
    parts = [lobe(0.0, 1.30, 0.34, t, 0.3), lobe(0.05, 0.72, 0.62, t, 2.1)]
    for s in (1, -1):
        parts += [lobe(s * 1.92, 0.56, 0.42, t * 1.25, 3.3 + s), lobe(s * 1.45, 0.44, 0.50, t * 1.25, 5.9 + s)]
    for b, h in parts:
        a = smooth(b, 0.0, 0.42)
        heat = heat * (1 - a) + h * a if f else np.maximum(heat, h * (a > 0))
        cover = 1 - (1 - cover) * (1 - a)
    # light from the upper left on the smoke that is left over
    soft = nd.gaussian_filter(cover, 5)
    gy, gx = np.gradient(soft)
    lit = np.clip(0.60 + 9 * (gx * 0.55 + gy * 0.75) + 0.10 * at(NB, X * 2 - t * 3, Y * 2), 0.12, 1)
    edge = 1 - smooth(np.maximum(np.abs(X), np.abs(Y)), 0.90, 0.99)
    ch = np.stack([lit, np.clip(heat, 0, 1), 0.45 + 0.4 * lit, np.clip(cover * edge, 0, 1)], -1)
    ch = ch.reshape(C, 2, C, 2, 4).mean((1, 3))
    r, c = divmod(f, 8)
    sheet[r * C:(r + 1) * C, c * C:(c + 1) * C] = (ch * 255 + 0.5).astype(np.uint8)
Image.fromarray(sheet, "RGBA").save(f"{OUT}/flash.webp", quality=84, exact=True, method=5)
print("flash", os.path.getsize(f"{OUT}/flash.webp"))
