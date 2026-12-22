"""Tiling surface textures shared by terrain, rocks, structures and props, plus noise maps and the pine frond.

Output (public/forge/map):
  kit_color.webp  vertical strip of LAYERS, sRGB albedo, meant to be multiplied by a vertex tint
  kit_data.webp   normal x, normal y, roughness
  macro.webp      board-wide variation: dirt, moss, tone
  water.webp      wave normal x, y, and height
  frond.png       one pine branch with alpha
"""
import math

from PIL import Image, ImageDraw, ImageFilter

from lib import OUT, WORK, srgb, to_srgb8
from noise import *

N = 512
LAYERS = ['rock', 'scree', 'soil', 'grass', 'paint', 'iron', 'concrete', 'timber']


def col(h):
    return np.array(srgb(h)[:3], np.float32)


def mix(a, b, t):
    return a + (b - a) * t[..., None]


def solid(h):
    return np.broadcast_to(col(h), (N, N, 3)).copy()


def rock(rng):
    # bedded slate: horizontal laminations broken by blocky joints
    lam = fbm(N, (24, 3), rng, 4, 0.6)
    beds = fbm(N, (7, 2), rng, 3, 0.5)
    w = fbm(N, 4, rng, 4)
    d, cid = worley(N, 46, rng)
    d = warp(d[..., 1] - d[..., 0], (w - .5) * 46, (lam - .5) * 30)
    crack = 1 - smooth(d, 0.0, 0.09)
    step = np.floor(beds * 9) / 9
    h = 0.45 * step + 0.32 * lam + 0.22 * w - 0.35 * crack
    tone = rng.random(46)[warp(cid, (w - .5) * 46, (lam - .5) * 30)]
    c = mix(col('#6d747b'), col('#9aa0a3'), np.clip(lam * 0.7 + tone * 0.4 - 0.05, 0, 1))
    c = mix(c, col('#8d857c'), smooth(fbm(N, 3, rng, 5), 0.52, 0.75) * 0.5)
    c *= (cavity(h, 5, 3.2) * (1 - crack * 0.5))[..., None]
    lich = smooth(fbm(N, 9, rng, 5, 0.7), 0.63, 0.7) * smooth(h, 0.3, 0.5)
    c = mix(c, col('#a8aa92'), lich * 0.5)
    return c, h, 34, 0.82 - 0.12 * lam


def scree(rng):
    h = np.zeros((N, N), np.float32)
    c = solid('#4a453d') * (0.7 + 0.5 * fbm(N, 12, rng)[..., None])
    for count, amp, z in ((1500, 0.4, 0.0), (520, 0.75, 0.12), (150, 1.0, 0.25)):
        d, i = worley(N, count, rng)
        # angular chips: keep a random subset of cells
        keep = (rng.random(count) < 0.62)[i]
        e = d[..., 1] - d[..., 0]
        tilt = (rng.random(count) * 0.5 + 0.5)[i]
        chip = smooth(e, 0.10, 0.28) * keep
        hh = z + amp * chip * tilt * 0.6
        m = (chip > 0.02) & (hh > h)
        tone = rng.random(count)[i]
        cc = mix(col('#70757a'), col('#a3a5a3'), tone) * (0.55 + 0.5 * chip)[..., None]
        h = np.where(m, hh, h)
        c = np.where(m[..., None], cc, c)
    c *= cavity(h, 4, 2.0)[..., None]
    return c, h, 14, np.full((N, N), 0.92, np.float32)


def soil(rng):
    # trodden earth: even tone, crumbs and angular grit rather than blotches
    n = fbm(N, 9, rng, 7, 0.68)
    big = fbm(N, 3, rng, 3)
    crumb = fbm(N, 70, rng, 3, 0.6)
    h = 0.45 * n + 0.3 * crumb
    c = mix(col('#75695a'), col('#887b69'), np.clip(0.6 * n + 0.4 * big, 0, 1)) * (0.82 + 0.36 * crumb)[..., None]
    for count, keep in ((2600, 0.10), (700, 0.10)):
        d, i = worley(N, count, rng)
        e = d[..., 1] - d[..., 0]
        chip = smooth(e, 0.30, 0.48) * (rng.random(count) < keep)[i]
        tone = rng.random(count)[i]
        c = mix(c, mix(col('#6f7174'), col('#9b9a94'), tone), chip * 0.85)
        h = h + 0.3 * chip
    c *= cavity(h, 3, 2.2)[..., None]
    return c, h, 12, np.full((N, N), 0.95, np.float32)


def grass(rng):
    # upland turf: thousands of short blades over dark soil, drawn at 2x and wrapped
    S = 2
    n = N * S
    base = Image.fromarray(to_srgb8(mix(col('#4b4735'), col('#5d5a40'), fbm(n, 8, rng, 5))))
    hi = Image.new('L', (n, n), 20)
    dr, dh = ImageDraw.Draw(base), ImageDraw.Draw(hi)
    clump = fbm(n, 6, rng, 4)
    hue = fbm(n, 4, rng, 4)
    pal = [np.array(p) for p in ((86, 92, 58), (110, 112, 70), (133, 126, 82), (150, 134, 92), (92, 84, 74))]
    order = 26000
    for k in range(order):
        x, y = rng.integers(0, n, 2)
        cl = clump[y, x]
        if rng.random() > 0.25 + cl:
            continue
        a = rng.normal(-math.pi / 2, 0.75)
        L = rng.uniform(9, 24) * (0.6 + cl)
        x2, y2 = x + math.cos(a) * L, y + math.sin(a) * L
        q = hue[y, x] * 3.2 + rng.normal(0, 0.5)
        p = pal[int(np.clip(q, 0, 4))] * (0.6 + 0.5 * k / order) * rng.uniform(0.85, 1.15)
        t = tuple(int(v) for v in np.clip(p, 0, 255))
        g = int(60 + 170 * k / order)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                if -30 < x + ox < n + 30 and -30 < y + oy < n + 30:
                    dr.line((x + ox, y + oy, x2 + ox, y2 + oy), fill=t, width=2)
                    dh.line((x + ox, y + oy, x2 + ox, y2 + oy), fill=g, width=2)
    im = np.asarray(base.resize((N, N), Image.BOX), np.float32) / 255
    h = np.asarray(hi.resize((N, N), Image.BOX), np.float32) / 255
    return im ** 2.2 * 1.25, blur(h, 0.7), 9, np.full((N, N), 0.96, np.float32)


def paint(rng):
    # factory paint, neutral so the tint shows: fine dust, chips down to primer, vertical runs
    n = fbm(N, 6, rng, 6, 0.6)
    chips = smooth(fbm(N, 14, rng, 5, 0.65) + 0.25 * (n - 0.5), 0.70, 0.72) * smooth(fbm(N, 3, rng, 3), 0.52, 0.62)
    scuff = smooth(fbm(N, (3, 30), rng, 4, 0.6), 0.62, 0.72) * smooth(fbm(N, 5, rng, 3), 0.5, 0.65)
    run = fbm(N, (2, 40), rng, 4, 0.6)
    c = solid('#c6c6c4') * (0.82 + 0.3 * n)[..., None]
    c = mix(c, col('#8d857a'), smooth(run, 0.52, 0.72) * 0.45)
    c = mix(c, col('#e2e2dd'), scuff * 0.35)
    c = mix(c, col('#5b4a40'), chips * 0.85)
    h = 0.6 - 0.5 * chips + 0.05 * n
    return c, h, 3.0, 0.5 + 0.25 * n + 0.2 * chips


def iron(rng):
    n = fbm(N, 5, rng, 7, 0.62)
    r = smooth(fbm(N, 4, rng, 7, 0.65), 0.46, 0.64)
    c = mix(col('#7b7f83'), col('#989b9e'), n)
    c = mix(c, mix(col('#5c463a'), col('#7f5d4a'), fbm(N, 16, rng, 5, 0.7)), r * 0.7)
    pit = smooth(fbm(N, 40, rng, 3), 0.62, 0.74)
    c *= (1 - 0.35 * pit)[..., None]
    h = 0.4 * n + 0.2 * r - 0.3 * pit
    return c, h, 5, 0.45 + 0.35 * r + 0.1 * n


def concrete(rng):
    n = fbm(N, 4, rng, 8, 0.62)
    run = fbm(N, (2, 22), rng, 5, 0.62)
    d, i = worley(N, 900, rng)
    pore = smooth(d[..., 0], 0.22, 0.12) * (rng.random(900) < 0.3)[i] * smooth(fbm(N, 4, rng, 4), 0.52, 0.66)
    c = mix(col('#8d9190'), col('#b4b7b4'), n)
    c = mix(c, col('#6a6c69'), smooth(run, 0.5, 0.75) * 0.35)
    c *= (1 - 0.5 * pore)[..., None]
    # formwork board lines
    y = np.arange(N)[:, None] / N * 4
    seam = smooth(np.abs((y % 1) - 0.5), 0.488, 0.499) * np.ones((1, N))
    c *= (1 - 0.3 * seam)[..., None]
    h = 0.5 * n - 0.4 * pore - 0.35 * seam
    return c, h.astype(np.float32), 7, 0.86 - 0.08 * n


def timber(rng):
    g = fbm(N, (3, 48), rng, 5, 0.6)
    w = fbm(N, (2, 8), rng, 4)
    x = np.arange(N)[None, :] / N * 6
    pid = (np.floor(x) % 6).astype(int)
    seam = smooth(np.abs((x % 1) - 0.5), 0.465, 0.495) * np.ones((N, 1))
    c = mix(col('#6f6355'), col('#a29280'), np.clip(g * 0.8 + w * 0.3, 0, 1))
    c *= (rng.uniform(0.8, 1.15, 6)[pid] * np.ones((N, 1)))[..., None]
    c *= (1 - 0.75 * seam)[..., None]
    h = 0.5 * g - 0.8 * seam
    return c, h.astype(np.float32), 8, np.full((N, N), 0.88, np.float32)


def macro():
    """Board-wide variation at about 5 pixels per unit: grime tracks worn by feet and tracks, moss, tone."""
    n = 1024
    rng = np.random.default_rng(77)
    dirt = smooth(fbm(n, 5, rng, 7, 0.62), 0.45, 0.75) * 0.8
    im = Image.new('L', (n, n), 0)
    d = ImageDraw.Draw(im)
    s = n / 200
    for _ in range(26):
        # vehicle tracks: paired soft lines that wander across several slabs
        p = rng.uniform(10, 190, 2)
        a = rng.uniform(0, math.tau)
        pts = [[], []]
        turn = rng.normal(0, 0.012)
        for _ in range(int(rng.uniform(60, 170))):
            p = p + np.array([math.cos(a), math.sin(a)]) * 0.8
            turn += rng.normal(0, 0.003)
            a += turn * 0.8
            nx, ny = -math.sin(a), math.cos(a)
            for k, sgn in enumerate((-1, 1)):
                pts[k].append(((p[0] + nx * sgn * 1.05) * s, (p[1] + ny * sgn * 1.05) * s))
        for q in pts:
            d.line(q, fill=int(rng.uniform(70, 170)), width=3, joint='curve')
    tr = np.asarray(im.filter(ImageFilter.GaussianBlur(1.3)), np.float32) / 255
    dirt = np.clip(dirt * 0.8 + tr * (0.35 + 0.65 * fbm(n, 60, rng, 3)), 0, 1)
    x = np.abs((np.arange(n) + 0.5) / n - 0.5) * 2
    edge = np.maximum(x[None, :], x[:, None])
    moss = smooth(fbm(n, 9, rng, 6, 0.62) + 0.35 * (edge - 0.7), 0.56, 0.72)
    tone = fbm(n, 6, rng, 5, 0.55)
    Image.fromarray((np.stack([dirt, moss, tone], -1) * 255).astype(np.uint8)).save(f'{OUT}/macro.webp', quality=88, method=5)


def water():
    rng = np.random.default_rng(5)
    # wind ripples: random phases on a directional spectrum, whole cycles only so it tiles
    k = np.fft.fftfreq(N, 1 / N)
    kx, ky = np.meshgrid(k, k)
    kk = np.hypot(kx, ky) + 1e-6
    along = (kx * 0.80 + ky * 0.60) / kk                   # 1 where a wave runs with the wind
    amp = np.exp(-(7.0 / kk) ** 2) * kk ** -2.7 * np.exp(-(kk / 90) ** 2) * (0.12 + np.abs(along) ** 3)
    spec = amp * np.exp(1j * rng.uniform(0, 2 * np.pi, (N, N)))
    slope = lambda q: np.real(np.fft.ifft2(spec * 1j * q))
    nx, ny = slope(kx), slope(ky)
    g = 0.16 / np.sqrt((nx ** 2 + ny ** 2).mean())
    nx, ny = np.clip(nx * g, -.5, .5) * 2, np.clip(ny * g, -.5, .5) * 2
    h = fbm(N, (4, 5), rng, 5, 0.5)                        # calm and ruffled patches
    h = (h - h.min()) / (h.max() - h.min())
    Image.fromarray((np.stack([nx * .5 + .5, ny * .5 + .5, np.clip(h, 0, 1)], -1) * 255).astype(np.uint8)).save(f'{OUT}/water.webp', quality=90, method=5)


def frond():
    """A pine bough seen from above: stem along +x, side shoots, needles. Drawn at 4x."""
    rng = np.random.default_rng(9)
    S = 4
    W, H = 256 * S, 128 * S
    im = Image.new('RGBA', (W, H), (52, 62, 44, 0))
    d = ImageDraw.Draw(im)
    needles = []

    def shoot(x, y, a, L, depth, base):
        steps = int(L / (3.2 * S))
        for i in range(steps):
            t = i / max(1, steps)
            nl = (11.5 if depth else 9.5) * S * (1 - 0.45 * t) * rng.uniform(0.75, 1.15)
            for sgn in (-1, 1):
                na = a + sgn * rng.uniform(0.5, 0.95)
                g = base * rng.uniform(0.72, 1.2) * (0.78 + 0.45 * t)
                yel = rng.random() * 0.25 + (0.3 * t if depth else 0)
                needles.append((x, y, x + math.cos(na) * nl, y + math.sin(na) * nl, (int(56 * g + 40 * yel), int(76 * g + 26 * yel), int(50 * g), 255)))
            x += math.cos(a) * L / steps
            y += math.sin(a) * L / steps
            a += rng.normal(0, 0.03)
        needles.append((x, y, x + math.cos(a) * 8 * S, y + math.sin(a) * 8 * S, (100, 116, 72, 255)))
    x0, y0 = 4 * S, H / 2
    L = W * 0.9
    n = 15
    for i in range(n):
        t = (i + 0.4) / n
        l = H * 0.52 * (1 - t) ** 0.75 * min(1, 0.45 + t * 3) * rng.uniform(0.8, 1.08)
        for sgn in (-1, 1):
            shoot(x0 + L * t * 0.94 + rng.uniform(-3, 3) * S, y0, sgn * rng.uniform(0.72, 0.95), l, 1, 0.9)
    shoot(x0, y0, 0, L, 0, 1.0)
    order = rng.permutation(len(needles))
    for k in order:
        a = needles[k]
        d.line(a[:4], fill=a[4], width=int(1.5 * S))
    d.line((0, y0, x0 + L * 0.8, y0), fill=(70, 58, 44, 255), width=int(1.8 * S))
    a = np.asarray(im, np.float32) / 255
    rgb, al = a[..., :3] * a[..., 3:], a[..., 3]
    # fill transparent pixels with nearby color so mipmaps do not go dark at the edges
    ds = lambda q: q.reshape(H // S, S, W // S, S, -1).mean((1, 3))
    rgb, al = ds(rgb), ds(al[..., None])
    acc, wgt = rgb.copy(), al.copy()
    for s in (1, 2, 4, 8, 16):
        acc += gaussian_filter(rgb, (s, s, 0)) * 0.05
        wgt += gaussian_filter(al, (s, s, 0)) * 0.05
    out = np.concatenate([acc / np.maximum(wgt, 1e-4), al], -1)
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), 'RGBA').save(f'{OUT}/frond.png')


if __name__ == '__main__':
    cs, ds = [], []
    for k, name in enumerate(LAYERS):
        c, h, st, r = globals()[name](np.random.default_rng(1000 + k))
        nx, ny = normal_from(h, st)
        cs.append(to_srgb8(c))
        print(name, 'mean linear', np.round(c.mean((0, 1)), 3))
        ds.append((np.clip(np.stack([nx * .5 + .5, ny * .5 + .5, r], -1), 0, 1) * 255).astype(np.uint8))
        Image.fromarray(cs[-1]).save(f'{WORK}/kit_{name}.png')
    Image.fromarray(np.concatenate(cs)).save(f'{OUT}/kit_color.webp', quality=88, method=5)
    Image.fromarray(np.concatenate(ds)).save(f'{OUT}/kit_data.webp', quality=92, method=5)
    macro()
    water()
    frond()
