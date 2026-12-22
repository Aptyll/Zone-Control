"""Simulates the fire and smoke flipbooks used by the Howitzer: python smoke.py blast|puff|jet [out_dir]

A small 3D fluid solver (advection, buoyancy, vorticity confinement, FFT pressure solve) followed by a
ray march with self-shadowing from the game's key light, seen from the game's camera pitch.

Each flipbook is 8 x 8 frames. Channels: R light from the key light, G heat, B sky light, A coverage.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import fft, ndimage as nd

KIND = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../public/forge/siege-tank")
N = int(os.environ.get("GRID", 88))
CELL = 128
FRAMES = 64
rng = np.random.default_rng({"blast": 5, "puff": 11, "jet": 23}[KIND])
F = np.float32

x, y, z = np.meshgrid(*[(np.arange(N, dtype=F) + 0.5) / N * 2 - 1] * 3, indexing="ij")  # x right, y up, z toward the viewer
grid = np.stack(np.meshgrid(*[np.arange(N, dtype=F)] * 3, indexing="ij"))
k = fft.fftfreq(N).astype(F) * 2 * np.pi
kr = fft.rfftfreq(N).astype(F) * 2 * np.pi
KX, KY, KZ = np.meshgrid(k, k, kr, indexing="ij")
K2 = KX**2 + KY**2 + KZ**2
K2[0, 0, 0] = 1
W = 4


def noise(scale, octaves=3):
    out = np.zeros((N, N, N), F)
    amp = 1.0
    for o in range(octaves):
        n = max(3, int(scale * 2**o))
        g = rng.standard_normal((n, n, n)).astype(F)
        out += amp * nd.zoom(g, N / n, order=1)[:N, :N, :N]
        amp *= 0.55
    return out / out.std()


def project(v, swell=None):
    """Removes compression, except where `swell` asks the gas to expand (burning fuel, hot muzzle gas)."""
    a, b, c = [fft.rfftn(q, workers=W) for q in v]
    d = KX * a + KY * b + KZ * c
    if swell is not None:
        d = d + 1j * fft.rfftn(swell, workers=W)
    d = d / K2
    return [fft.irfftn(q - K * d, s=(N, N, N), workers=W).astype(F) for q, K in ((a, KX), (b, KY), (c, KZ))]


def advect(q, co):
    return nd.map_coordinates(q, co, order=1, mode="constant", cval=0.0, prefilter=False)


def confine(v, eps):
    g = [np.gradient(q) for q in v]
    w = [g[2][1] - g[1][2], g[0][2] - g[2][0], g[1][0] - g[0][1]]
    m = np.sqrt(w[0] ** 2 + w[1] ** 2 + w[2] ** 2) + 1e-5
    n = np.gradient(m)
    l = np.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) + 1e-5
    n = [q / l for q in n]
    return [v[0] + eps * (n[1] * w[2] - n[2] * w[1]), v[1] + eps * (n[2] * w[0] - n[0] * w[2]), v[2] + eps * (n[0] * w[1] - n[1] * w[0])]


def start():
    n1, n2 = noise(4), noise(7)
    if KIND == "blast":
        # a hot core close to the ground that punches up and out, unevenly
        r = np.sqrt(x**2 + (y + 0.62) ** 2 * 1.3 + z**2)
        d = np.clip((0.27 + 0.055 * n1 - r) * 12, 0, 1)
        push = np.exp(-(r / 0.30) ** 2) * (1 + 0.45 * n2)
        s = 7.0 * N / 88
        v = [s * push * x / 0.25, s * push * ((y + 0.62) / 0.25 + 0.9), s * push * z / 0.25]
        return d * 1.6, d * 1.25, v
    if KIND == "jet":
        # muzzle blast along +x, with side lobes from the brake ports
        r = np.sqrt((x + 0.70) ** 2 * 0.5 + y**2 * 3.0 + z**2 * 3.0)
        side = np.sqrt((x + 0.72) ** 2 * 9 + y**2 * 5 + z**2 * 1.1)
        d = np.clip((0.22 + 0.04 * n1 - r) * 12, 0, 1) + 0.8 * np.clip((0.26 + 0.05 * n2 - side) * 10, 0, 1)
        core = np.exp(-(r / 0.24) ** 2)
        lobe = np.exp(-(side / 0.26) ** 2)
        v = [15 * core * (1 + 0.3 * n2) - 2.0 * lobe, 5 * core * y / 0.2 + 1.5 * lobe * n1, 5 * core * z / 0.2 + 9 * lobe * np.sign(z)]
        return np.clip(d, 0, 1) * 1.1, np.clip(d, 0, 1) * 1.2, v
    r = np.sqrt(x**2 + (y + 0.30) ** 2 + z**2)
    d = np.clip((0.33 + 0.07 * n1 - r) * 7, 0, 1)
    push = np.exp(-(r / 0.36) ** 2)
    v = [2.2 * push * (x / 0.3 + 0.6 * n2), 2.2 * push * (y + 0.30) / 0.3 + 1.0 * push, 2.2 * push * (z / 0.3 + 0.6 * n1)]
    return d, d * 0.0, v


PAR = {  # steps per frame, buoyancy, density decay, cooling, confinement, drag
    "blast": (2, 0.060, 0.990, 0.945, 0.30, 0.93),
    "jet": (1, 0.020, 0.975, 0.80, 0.22, 0.86),
    "puff": (1, 0.004, 0.992, 0.9, 0.22, 0.94),
}[KIND]

STIR = {"blast": 0.55, "jet": 0.35, "puff": 0.30}[KIND]
SWELL = {
    "blast": lambda f: 0.30 * np.exp(-f / 3.2) + 0.012 * np.exp(-f / 16),
    "jet": lambda f: 0.36 * np.exp(-f / 1.8) + 0.02 * np.exp(-f / 14),
    "puff": lambda f: 0.050 * np.exp(-f / 9) + 0.006,
}[KIND]

# the volume is turned so the sprite faces the game camera (60 degrees above the horizon)
PITCH = np.radians(60)
ca, sa = np.cos(PITCH), np.sin(PITCH)
VIEW = np.array([[1, 0, 0], [0, ca, sa], [0, -sa, ca]])  # rows: screen right, screen up, toward the viewer
if KIND == "jet":
    VIEW = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]])  # straight down: it gets turned to the firing direction
light = VIEW @ (np.array([-0.45, 1, 0.55]) / np.linalg.norm([0.45, 1, 0.55]))
if light[2] < 0.3:
    light[2] = 0.3
R3 = VIEW.T * {"blast": 0.80, "puff": 0.74, "jet": 0.88}[KIND]  # below 1 zooms in on the cloud
CEN = np.full(3, (N - 1) / 2)


def turn(q):
    return nd.affine_transform(q, R3, offset=CEN - R3 @ CEN, order=1, mode="constant", cval=0.0, prefilter=False)


def shade(d, t):
    d, t = turn(d), turn(t)
    sig = d * (0.42 * 88 / N)
    # light travels down through the slices, sliding sideways by its slant
    L = np.ones((N, N), F)
    S = np.ones((N, N), F)
    lit = np.zeros_like(d)
    sky = np.zeros_like(d)
    sx, sy = -light[0] / light[2], -light[1] / light[2]
    for i in range(N - 1, -1, -1):
        lit[:, :, i] = L
        sky[:, :, i] = S
        L = nd.shift(L * np.exp(-sig[:, :, i] * 1.15), (sx, sy), order=1, mode="constant", cval=1.0, prefilter=False)
        S = nd.gaussian_filter(S * np.exp(-sig[:, :, i] * 0.5), 0.9, mode="nearest")
    a = 1 - np.exp(-sig)
    T = np.cumprod((1 - a)[:, :, ::-1], axis=2)[:, :, ::-1]
    front = np.concatenate([T[:, :, 1:], np.ones((N, N, 1), F)], axis=2)
    w = a * front
    cov = w.sum(2)
    n = np.maximum(cov, 1e-4)
    heat = (np.clip(t, 0, 1.3) * w).sum(2) / n
    return [(lit * w).sum(2) / n, heat, (sky * w).sum(2) / n, cov]


def main():
    dens, temp, v = start()
    v = project(v)
    sub, buoy, decay, cool, eps, drag = PAR
    sheet = np.zeros((8 * CELL, 8 * CELL, 4), np.uint8)
    edge = 1 - np.clip((np.maximum(np.abs(x), np.abs(z)) - 0.86) / 0.12, 0, 1)
    edge *= 1 - np.clip((y - 0.86) / 0.12, 0, 1)
    fine = noise(16, 2)
    boil = noise(6, 3)
    for f in range(FRAMES):
        ch = shade(dens, temp)
        fade = 1 - max(0.0, (f - FRAMES * 0.55) / (FRAMES * 0.44)) ** 1.5
        cell = np.stack([nd.zoom(c.T[::-1], CELL / N, order=1) for c in ch], -1)
        # thin smoke breaks into wisps instead of fading like a decal
        cell[..., 3] = np.clip(cell[..., 3] * 1.12 - (1 - fade) * 0.75, 0, 1) * min(1.0, fade * 1.5)
        r, c = divmod(f, 8)
        sheet[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = (np.clip(cell, 0, 1) * 255 + 0.5).astype(np.uint8)
        for _ in range(sub):
            v[1] = v[1] + buoy * (temp * 2.2 + dens * 0.35)
            if f < 40:
                v = confine(v, eps * (1 - f / 60))
            if KIND == "blast":
                v[1] = np.where(y < -0.86, np.maximum(v[1], 0), v[1])  # the ground turns the blast outward
            v = project(v, SWELL(f) * np.clip(dens, 0, 1) * (1 + 0.5 * boil))
            co = grid - np.stack(v)
            v = [advect(q, co) * drag for q in v]
            dens = advect(dens, co) * decay * edge
            temp = advect(temp, co) * cool
            if f < 14:
                dens = np.maximum(0, dens * (1 + 0.10 * fine))
            if f < 30:
                # stirring keeps the edge breaking into smaller billows
                q = np.gradient(boil * np.clip(dens, 0, 1))
                v = [a + STIR * b for a, b in zip(v, (q[1], q[2], q[0]))]
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(sheet, "RGBA").save(f"{OUT}/{KIND}.webp", quality=82, exact=True, method=5)
    over = sheet[..., :3].astype(F) * (sheet[..., 3:] / 255.0) + 30 * (1 - sheet[..., 3:] / 255.0)
    if len(sys.argv) > 3:
        Image.fromarray(over.astype(np.uint8)).save(sys.argv[3])
    print(KIND, "done", os.path.getsize(f"{OUT}/{KIND}.webp"))


main()
