"""Seamlessly tiling noise in numpy, for textures that repeat across the world."""
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree


def perlin(n, freq, rng):
    """Periodic gradient noise on an n x n image with `freq` (int or (fy, fx)) cells per side, about -0.7..0.7."""
    fy, fx = (freq, freq) if np.isscalar(freq) else freq
    a = rng.uniform(0, 2 * np.pi, (fy, fx))
    gy, gx = np.sin(a), np.cos(a)
    y, x = np.meshgrid(np.arange(n) / n * fy, np.arange(n) / n * fx, indexing='ij')
    iy, ix = y.astype(int), x.astype(int)
    dy, dx = y - iy, x - ix
    s = lambda t: t * t * t * (t * (t * 6 - 15) + 10)

    def g(oy, ox):
        jy, jx = (iy + oy) % fy, (ix + ox) % fx
        return gy[jy, jx] * (dy - oy) + gx[jy, jx] * (dx - ox)
    u, v = s(dx), s(dy)
    return ((g(0, 0) * (1 - u) + g(0, 1) * u) * (1 - v) + (g(1, 0) * (1 - u) + g(1, 1) * u) * v).astype(np.float32)


def fbm(n, freq, rng, octaves=5, gain=0.5):
    """0..1 periodic fractal noise."""
    fy, fx = (freq, freq) if np.isscalar(freq) else freq
    out, amp = np.zeros((n, n), np.float32), 1.0
    for _ in range(octaves):
        if max(fy, fx) > n // 2:
            break
        out += amp * perlin(n, (fy, fx), rng)
        amp *= gain
        fy, fx = fy * 2, fx * 2
    out /= out.std() * 5
    return np.clip(out + 0.5, 0, 1)


def worley(n, count, rng, k=2):
    """Periodic cell noise. Returns (distances to the k nearest points in units of mean spacing, nearest id)."""
    pts = rng.random((count, 2))
    y, x = np.meshgrid((np.arange(n) + 0.5) / n, (np.arange(n) + 0.5) / n, indexing='ij')
    d, i = cKDTree(pts, boxsize=1.0).query(np.stack([y.ravel(), x.ravel()], 1), k=k, workers=-1)
    return (d * np.sqrt(count)).reshape(n, n, k).astype(np.float32), i.reshape(n, n, k)[..., 0]


def blur(a, s):
    return gaussian_filter(a, s, mode='wrap')


def smooth(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def warp(img, dx, dy):
    """Displaces an image by per-pixel offsets, wrapping."""
    n = img.shape[0]
    y, x = np.meshgrid(np.arange(n), np.arange(n), indexing='ij')
    return img[(y + dy).astype(int) % n, (x + dx).astype(int) % n]


def normal_from(h, strength):
    """Tangent normal xy (y up the image) from a height image; strength is height in pixels."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    l = np.sqrt(dx * dx + dy * dy + 1)
    return -dx / l, dy / l


def cavity(h, s=6, k=3.0):
    """Cheap ambient occlusion: pixels lower than their surroundings get darker."""
    return np.clip(1 - np.clip(blur(h, s) - h, 0, 1) * k, 0.25, 1)
