"""The land around the board: Harrow Quarry. A slate pit cut into pine highlands, half flooded.

Game coordinates throughout: x east, z south, y up, board square 0..200, playable ground at y = 0.
Output:
  terrain.bin        int16 heights (centimetres), one per crossing of the grid lines in layout.json, row 0 = north
  terrain_map.webp   R scree, G soil, B grass weight (what is left over is rock), 1 texel = SPAN / 1024
  terrain_light.webp ambient occlusion R, height G (for water depth), tone B
  layout.json        instance lists: trees, boulders, cliffs, tufts
"""
import json

from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates

from lib import OUT, WORK
from noise import *

ORIGIN, SPAN = -260.0, 720.0
M = 1024                                      # working resolution
WATER = -8.0
rng = np.random.default_rng(4242)

ax = ORIGIN + (np.arange(M) + 0.5) / M * SPAN
X, Z = np.meshgrid(ax, ax)
s = SPAN / M


def sm(x, lo, hi):
    return smooth(x, lo, hi)


big = fbm(M, 5, rng, 7, 0.52) - 0.5
mid = fbm(M, 14, rng, 6, 0.55) - 0.5
fine = fbm(M, 60, rng, 4, 0.55) - 0.5

# blocky offsets make quarry faces run in straight cut segments
d, cid = worley(M, 560, rng)
block = (rng.random(560) - 0.5)[cid]
block = gaussian_filter(block, 0.8)

# distance outside the board square, and which way
dx = np.maximum(np.maximum(-X, X - 200), 0)
dz = np.maximum(np.maximum(-Z, Z - 200), 0)
north, south = np.maximum(-Z, 0), np.maximum(Z - 200, 0)
west, east = np.maximum(-X, 0), np.maximum(X - 200, 0)
dist = np.hypot(dx, dz)

# ---- quarry benches on the north and east: distance past the pit edge, stepped
pit = np.maximum(north - 24, (east - 62) * 0.92)
pit = pit + (west > 0) * (-west * 0.55) + (south > 0) * (-south * 0.75)
face = pit + block * 13 + big * 30
bench_h, bench_w = 9.5, 25.0
k = np.clip(face / bench_w, 0, 4.0)
f = k - np.floor(k)
steps = (np.floor(k) + sm(f, 0.0, 0.05)) * bench_h * (k > 0)
steps = np.where(face > 0, np.minimum(steps + 0.0, 4 * bench_h), 0)
hills = sm(face, 85, 230) * (26 + 60 * big)
land = -6.4 + steps + hills + mid * 1.5 * sm(face, 0, 8) + fine * 0.5

# ---- the flooded side: west and south
lake = np.maximum((west - 0) * 1.0, (south - 0) * 1.0)
shore_w = 46 + big * 60 + mid * 14
shore_s = 74 + big * 70 + mid * 16
inlake = np.minimum(shore_w - west, 999) * (west > 0) * (south < shore_s) + (south > 0) * (shore_s - south) * (west < shore_w)
# the water wraps a little way behind the board's north-west and south-east corners
cove_n = 34 + mid * 26 + big * 20
cove_e = 168 + mid * 26 + big * 20
in_w = np.where((west > 0), shore_w - west, np.where(north > 0, cove_n - X, 1e3))
in_s = np.where((south > 0), shore_s - south, np.where(east > 0, Z - cove_e, 1e3))
wet = np.minimum(in_w, in_s)
wetmask = (west > 0) | (south > 0) | ((north > 0) & (X < 90)) | ((east > 0) & (Z > 130))
# the lake closes against the north bench and the east works yard
close_n = 40 + Z * 0.9 + big * 40 + mid * 10
close_e = 236 - X + big * 34 + mid * 10
wet = np.minimum(wet, np.where((west > 0) | (north > 0), close_n - np.maximum(X, 0) * 0.5, 1e3))
wet = np.minimum(wet, np.where((south > 0) | (east > 0), close_e, 1e3))
wet = np.where(wetmask, wet, -30.0)
# far banks: natural hillside, steep then easing
bank = np.maximum(-wet, 0)
far = (west > shore_w * 0.9) | (south > shore_s * 0.9)
natural = -7.8 + 3.6 * np.clip(bank / 11, 0, 1) + 9.5 * sm(bank, 7, 36) + 22 * sm(bank, 30, 150) * (1 + 1.5 * big) + mid * 7 * sm(bank, 3, 25) + fine * 1.2
lakebed = WATER - 0.4 - 9 * sm(wet, 0, 26) + mid * 3 + fine
w_nat = np.clip(sm(west, 20, 60) + sm(south, 30, 80), 0, 1) * (1 - sm(face, -6, 6))
ground = land * (1 - w_nat) + np.where(face > 0, np.maximum(natural, land), natural) * w_nat
H = np.where(wetmask & (wet > 0), lakebed, ground)
# gentle beach blend
t = sm(wet, -7, 5) * wetmask
H = np.where(np.abs(wet) < 14, gaussian_filter(H, 2.2) * t + H * (1 - t), H)
# spoil tips: heaps of waste slate, some standing in the water
heaps = [(-30, 150, 15, 9), (62, 258, 20, 8.5), (150, 246, 13, 7), (246, 44, 14, 8), (258, 82, 20, 9), (268, 172, 15, 8), (-48, 60, 12, 6), (20, 236, 10, 5.0), (290, 150, 16, 11)]
tip = np.zeros_like(H)
for hx, hz, r, h in heaps:
    q = np.hypot((X - hx) * (1 + 0.2 * np.sin(hx)), Z - hz) + mid * 9 + fine * 3
    cone = np.clip(1 - q / r, 0, 1)
    top = np.minimum(cone * h * 1.55, h * 0.93 + fine)
    base = np.maximum(H, WATER - 3.5)
    H = np.where(cone > 0.0, np.maximum(H, base + top - (1 - np.clip(cone * 6, 0, 1)) * 0.5), H)
    tip = np.maximum(tip, np.clip(cone * 5, 0, 1))
# haul road: from the yard up through the east side
road_pts = np.array([(214, 214), (222, 150), (226, 100), (221, 40), (232, -4), (262, -22), (300, -18), (350, -40), (470, -60)], float)
road = np.full_like(H, 1e9)
rh = np.zeros_like(H)
prof = [-6.3, -6.3, -6.3, -6.2, -4.5, 1.0, 8, 16, 26]
for a, b, h0, h1 in zip(road_pts[:-1], road_pts[1:], prof[:-1], prof[1:]):
    ab = b - a
    t = np.clip(((X - a[0]) * ab[0] + (Z - a[1]) * ab[1]) / (ab @ ab), 0, 1)
    q = np.hypot(X - a[0] - ab[0] * t, Z - a[1] - ab[1] * t)
    rh = np.where(q < road, h0 + (h1 - h0) * t, rh)
    road = np.minimum(road, q)
rw = sm(road + mid * 3, 11, 5.5)
H = H * (1 - rw) + rh * rw
# keep the ground clear and low right around the board so its wall reads
skirt = sm(dist, 9, 2) * (dist > 0)
H = np.where((dist > 0) & ~(wetmask & (wet > 0)), H * (1 - skirt) + np.minimum(H, -6.3) * skirt, H)
inside = dist <= 0
H = np.where(inside, np.where((X < 60) | (Z > 140), -13, -7.0), H)
H = gaussian_filter(H, 0.6)

# walls.py builds the rock faces from these
np.savez(f'{WORK}/terrain_fields.npz', H=H, face=face, w_nat=w_nat, tip=tip, rw=rw, dist=dist, wet=np.where(wetmask, wet, -30.0))

# ---- surface weights
gy, gx = np.gradient(H, s)
slope = np.hypot(gx, gy)
rock = sm(slope, 0.75, 1.25) * (1 - np.clip(tip * 1.5, 0, 1))
grass = sm(big * 0.5 + mid * 0.9 + sm(H, 8, 26) * 0.55 + w_nat * 0.8 - 0.3 * slope, 0.12, 0.34) * (1 - sm(H, WATER + 1.6, WATER + 0.3))
grass *= 1 - np.clip(tip * 1.2, 0, 1)
grass *= 1 - rw
# the working floor is bare; turf only creeps in along the foot of the benches
grass *= np.clip(w_nat + sm(face, -5, 2), 0, 1)
scree = np.clip(tip + sm(mid + fine * 0.9, 0.03, 0.30) * 0.75 + sm(gaussian_filter(rock, 3), 0.08, 0.3), 0, 1)
# broken slate collects at the waterline
strand = sm(H, WATER - 3.0, WATER - 0.6) * (1 - sm(H + mid * 3 + fine * 2, WATER + 0.8, WATER + 2.6)) * wetmask
scree = np.maximum(scree * (1 - rw * 0.7), strand * 0.85)
soil = np.ones_like(H)
wr = rock
wg = grass * (1 - wr)
wsc = scree * (1 - wr) * (1 - grass)
wso = np.clip(1 - wr - wg - wsc, 0, 1)
blend = lambda a: (np.clip(gaussian_filter(a, 0.7), 0, 1) * 255).astype(np.uint8)
Image.fromarray(np.stack([blend(wsc), blend(wso), blend(wg)], -1)).save(f'{OUT}/terrain_map.webp', quality=92, method=5)

# ---- sky occlusion from the heightfield: how much of the horizon is blocked, eight directions
ao = np.zeros_like(H)
for a in np.arange(8) / 8 * 2 * np.pi:
    horizon = np.zeros_like(H)
    for r in (1.5, 3, 6, 11, 19, 32):
        sh = np.stack([np.arange(M)[:, None] + np.sin(a) * r / s * np.ones((1, M)), np.arange(M)[None, :] + np.cos(a) * r / s * np.ones((M, 1))])
        horizon = np.maximum(horizon, (map_coordinates(H, sh, order=1, mode='nearest') - H) / r)
    ao += 1 - np.sin(np.arctan(np.maximum(horizon, 0)))
ao = np.clip(ao / 8, 0, 1) ** 1.3
hh = np.clip((H - WATER + 12) / 14, 0, 1)      # 12/14 is the waterline
tone = np.clip(0.5 + big * 0.9 + mid * 0.5, 0, 1)
# wheel ruts: drawn at twice the resolution along the haul road, with branches to the machines
R2 = 2048
ruts = Image.new('L', (R2, R2), 0)
dr = ImageDraw.Draw(ruts)
q = R2 / SPAN


def rut(pts, n, spread, dark):
    pts = np.array(pts, float)
    u = np.linspace(0, len(pts) - 1, 160)
    k = np.clip(u.astype(int), 0, len(pts) - 2)
    fr = (u - k)[:, None]
    P = lambda i: pts[np.clip(i, 0, len(pts) - 1)]
    # Catmull-Rom, so trucks turn instead of snapping
    c = 0.5 * (2 * P(k) + (P(k + 1) - P(k - 1)) * fr + (2 * P(k - 1) - 5 * P(k) + 4 * P(k + 1) - P(k + 2)) * fr ** 2 + (3 * P(k) - P(k - 1) - 3 * P(k + 1) + P(k + 2)) * fr ** 3)
    d = np.gradient(c, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    nn = np.stack([-d[:, 1], d[:, 0]], 1)
    for _ in range(n):
        off = rng.normal(0, spread) + 0.8 * np.sin(np.linspace(0, rng.uniform(3, 9), 160) + rng.uniform(0, 6))
        for side in (-1.15, 1.15):
            l = (c + nn * (off + side)[:, None] - ORIGIN) * q
            dr.line([tuple(v) for v in l], fill=int(rng.uniform(dark * 0.5, dark)), width=2, joint='curve')


rut(road_pts, 7, 2.4, 230)
rut([(222, 160), (228, 138), (244, 120), (252, 119)], 3, 1.0, 200)
rut([(224, 170), (232, 160), (243, 157)], 2, 0.8, 190)
rut([(221, 60), (226, 30), (236, 20), (244, 26)], 3, 1.0, 200)
rut([(222, 20), (205, -10), (160, -11), (100, -12), (62, -14), (40, -30)], 4, 1.2, 200)
rut([(214, 206), (226, 200), (240, 201)], 2, 0.6, 190)
up = lambda a: np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((R2, R2), Image.BICUBIC), np.float32) / 255
rr = gaussian_filter(np.asarray(ruts, np.float32) / 255, 0.7)
Image.fromarray((np.clip(np.stack([up(ao), up(hh), up(tone) * (1 - 0.62 * rr)], -1), 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/terrain_light.webp', quality=90, method=5)

# ---- mesh heights, sampled at vertices
# grid lines: close together near the board and the lake, wide apart in the hills
lines = np.concatenate([np.arange(-260, -95, 5.0), np.arange(-95, 305, 1.6), np.arange(305, 461, 5.0)])
gi = (lines - ORIGIN) / s - 0.5
Y = map_coordinates(H, np.stack(np.meshgrid(gi, gi, indexing='ij')), order=1, mode='nearest')
(np.clip(Y * 100, -32767, 32767)).astype('<i2').tofile(f'{OUT}/terrain.bin')


def at(img, x, z):
    return float(map_coordinates(img, [[(z - ORIGIN) / s - 0.5], [(x - ORIGIN) / s - 0.5]], order=1, mode='nearest')[0])


# ---- scatter
def scatter(n, density, rmin):
    """Dart throwing weighted by a density image; rmin keeps things from overlapping."""
    out = []
    grid = {}
    tries = 0
    while len(out) < n and tries < n * 60:
        tries += 1
        x, z = rng.uniform(ORIGIN + 8, ORIGIN + SPAN - 8, 2)
        if rng.random() > at(density, x, z):
            continue
        kx, kz = int(x // rmin), int(z // rmin)
        if any(np.hypot(x - a, z - b) < rmin for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in grid.get((kx + i, kz + j), [])):
            continue
        grid.setdefault((kx, kz), []).append((x, z))
        out.append((x, z))
    return out


clear = sm(dist, 14, 30) * (1 - sm(road, 13, 8))
southlow = 1 - sm(south, 0, 4) * (1 - sm(south, 42, 60))      # nothing tall just south of the board: it would cover it
grove = sm(fbm(M, 11, rng, 4) - 0.5 + 0.2 * w_nat, 0.03, 0.16)
tree_d = np.clip(sm(wg, 0.35, 0.75) * grove * clear * southlow * (1 - sm(slope, 0.7, 1.0)), 0, 1)
r1 = lambda v, n=2: round(float(v), n)
trees = []
for x, z in scatter(1050, tree_d, 4.4):
    trees.append([r1(x), r1(at(H, x, z) - 0.15), r1(z), r1(np.clip(rng.lognormal(0, 0.22), 0.6, 1.55)), r1(rng.uniform(0, 6.28)), int(rng.integers(0, 3)), r1(rng.random())])
# saplings gather around the grown trees
for x, y, z, sc, *_ in list(trees):
    for _ in range(rng.choice([0, 0, 0, 1, 2, 3])):
        a, q = rng.uniform(0, 6.28), rng.uniform(1.8, 5.5)
        px, pz = x + np.cos(a) * q, z + np.sin(a) * q
        if at(tree_d, px, pz) > 0.15:
            trees.append([r1(px), r1(at(H, px, pz) - 0.1), r1(pz), r1(rng.uniform(0.22, 0.55)), r1(rng.uniform(0, 6.28)), int(rng.integers(0, 3)), r1(rng.random())])
bould_d = np.clip((sm(wsc, 0.4, 0.8) * 0.8 + sm(gaussian_filter(rock, 5), 0.05, 0.3) * 0.7 + 0.05) * (1 - rw) * sm(dist, 3, 8) * (H > WATER - 2.0), 0, 1)
shoreline = sm(np.abs(H - WATER - 0.4), 1.8, 0.3) * w_nat
bould_d = np.clip(bould_d * (1 - sm(slope, 1.0, 1.5)) + shoreline * 0.9, 0, 1)
boulders = []
for x, z in scatter(2100, bould_d, 1.9):
    sz = np.clip(rng.lognormal(-0.15, 0.55), 0.35, 3.2)
    if dist[int((z - ORIGIN) / s), int((x - ORIGIN) / s)] < 8:
        sz = min(sz, 1.0)
    if at(shoreline, x, z) > 0.3:
        sz *= 1.5
    boulders.append([r1(x), r1(at(H, x, z) - 0.12 * sz), r1(z), r1(sz), r1(rng.uniform(0, 6.28)), int(rng.integers(0, 3)), r1(rng.random())])
tuft_d = np.clip(sm(wg, 0.25, 0.6) * (1 - sm(slope, 0.9, 1.3)) * sm(dist, 3, 6), 0, 1) * sm(dist, 150, 60)
tufts = []
for x, z in scatter(4200, tuft_d, 1.1):
    tufts.append([r1(x), r1(at(H, x, z) - 0.05), r1(z), r1(rng.uniform(0.7, 1.5)), r1(rng.uniform(0, 6.28)), 0, r1(rng.random())])

# ---- cliff modules along steep faces: walk the grid, place blocks facing downhill
cliffs = []
taken = {}
quarry = (face > -3) & (tip < 0.05) & (w_nat < 0.5) & (rw < 0.05)
ys, xs = np.where((slope > 1.6) & (dist > 10) & quarry)
for i in rng.permutation(len(ys)):
    y, x = ys[i], xs[i]
    wx, wz = ax[x], ax[y]
    if abs(wx - 100) > 340 or abs(wz - 100) > 340:
        continue
    kx, kz = int(wx // 4.3), int(wz // 4.3)
    if any(np.hypot(wx - a, wz - b) < 4.3 for p in (-1, 0, 1) for q in (-1, 0, 1) for a, b in taken.get((kx + p, kz + q), [])):
        continue
    gx1, gz1 = gaussian_filter(gx[max(0, y - 6):y + 7, max(0, x - 6):x + 7], 2).mean(), gaussian_filter(gy[max(0, y - 6):y + 7, max(0, x - 6):x + 7], 2).mean()
    L = np.hypot(gx1, gz1)
    if L < 0.35:
        continue
    fx, fz = -gx1 / L, -gz1 / L       # downhill
    lo = min(at(H, wx + fx * q, wz + fz * q) for q in (3, 5, 7))
    hi = max(at(H, wx - fx * q, wz - fz * q) for q in (3, 5, 7))
    if hi - lo < 4:
        continue
    taken.setdefault((kx, kz), []).append((wx, wz))
    # module faces +z at rotation 0; yaw turns +z toward downhill (game yaw is clockwise seen from above)
    wx, wz = wx + fx * 2.3, wz + fz * 2.3        # stand in front of the smooth slope and hide it
    cliffs.append([r1(wx), r1(max(lo - 0.6, WATER - 2)), r1(wz), r1((hi - lo + 0.45) / 9.6), r1(-np.arctan2(fx, fz)), int(rng.integers(0, 4)), r1(rng.random())])
json.dump({'origin': ORIGIN, 'span': SPAN, 'lines': [round(float(v), 2) for v in lines], 'water': WATER, 'trees': trees, 'boulders': boulders, 'cliffs': cliffs, 'tufts': tufts}, open(f'{OUT}/layout.json', 'w'), separators=(',', ':'))
print('trees', len(trees), 'boulders', len(boulders), 'cliffs', len(cliffs), 'tufts', len(tufts))

# ---- what the water mirrors: ground plus tree canopy, coarse, -20..60 in one byte
canopy = H.copy()
yy, xx = np.mgrid[-9:10, -9:10]
for x, y, z, sc, *_ in trees:
    j, i = int((z - ORIGIN) / s), int((x - ORIGIN) / s)
    if 10 < j < M - 10 and 10 < i < M - 10:
        crown = np.clip(1 - np.hypot(xx, yy) * s / (3.4 * sc), 0, 1)
        q = np.where(crown > 0, y + 11 * sc * crown, -99)      # only the crown: the ground around it keeps its own height
        canopy[j - 9:j + 10, i - 9:i + 10] = np.maximum(canopy[j - 9:j + 10, i - 9:i + 10], q)
canopy = gaussian_filter(np.where(inside, 0, canopy), 1.3)
Image.fromarray((np.clip((canopy + 20) / 80, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/terrain_tall.webp', quality=90, method=5)

if __name__ == '__main__':
    L = np.array([-0.62, 0.72, 0.3])
    nrm = np.stack([-gx, np.ones_like(H), -gy], -1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    lit = np.clip(nrm @ (L / np.linalg.norm(L)), 0, 1) * ao
    c = wr[..., None] * [120, 125, 130] + wsc[..., None] * [150, 150, 148] + wso[..., None] * [140, 125, 105] + wg[..., None] * [95, 105, 60]
    c = np.where((H < WATER)[..., None], np.array([30, 48, 52]) * (0.6 + 0.6 * hh[..., None]), c * (0.35 + lit[..., None]))
    c[inside] = 60
    im = Image.fromarray(np.clip(c, 0, 255).astype(np.uint8))
    for t in trees:
        im.putpixel((int((t[0] - ORIGIN) / s), int((t[2] - ORIGIN) / s)), (20, 60, 20))
    for t in cliffs:
        im.putpixel((int((t[0] - ORIGIN) / s), int((t[2] - ORIGIN) / s)), (255, 60, 20))
    im.save(f'{WORK}/terrain_preview.png')
