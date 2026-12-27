"""What a battle leaves on the soldiers in the unit display: soot, gouges, dents and a cracked visor.
python scars.py [unit or armor ...] [--res 320] [--spp 64] [--out folder]

The marks are painted here as they are seen in the picture and thrown onto the model from the camera, so they dent, blacken
and lay bare the real surface in the light of the portrait. The file holds three pictures side by side: what lies over the
clean portrait, darker where it lets that shine through, how much it covers, and how badly somebody has to be hurt until
it shows.
"""
import argparse, math, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image
import closeup, portrait, preview
from materials import CH, G, lin

FINE = 4  # times the resolution of the picture
DEEP = .010  # how deep the deepest gouge is, in heights of the picture
STEEL = dict(col='#aeb6be', rough=.36, metal=.95)  # fresh, where the paint was just torn off
SOOT = (.0045, .0043, .0042, 1)


class Canvas:
    """The marks as seen in the picture. Everything counts in heights of it, from the upper left."""

    def __init__(self, res, wide, seed):
        self.h, self.w = res * FINE, round(res * wide) * FINE
        self.rng = np.random.default_rng(seed)
        self.y, self.x = np.mgrid[0:self.h, 0:self.w].astype(np.float32)
        self.x, self.y = (self.x + .5) / self.h, (self.y + .5) / self.h
        zero = lambda v=0.: np.full((self.h, self.w), v, np.float32)
        self.height, self.bare, self.soot, self.late, self.most = zero(), zero(), zero(), zero(1.), zero(.04)
        self.crack, self.tilt, self.gone = zero(), zero(), zero()
        self.open = zero()

    def noise(self, size, octaves=4, rough=.55):
        """Soft spots of about this size, 0 to 1 and .5 on average."""
        total, sum_, k = np.zeros((self.h, self.w), np.float32), 0, 1.
        for _ in range(octaves):
            shape = max(2, round(self.w / self.h / size) + 2), max(2, round(1 / size) + 2)
            a = Image.fromarray(self.rng.random(shape[::-1]).astype(np.float32), 'F').resize((self.w, self.h), Image.BICUBIC)
            total += k * np.asarray(a)
            sum_, k, size = sum_ + k, k * rough, size / 2.1
        return total / sum_

    def add(self, influence, late, height=None, bare=None, soot=None):
        """Lays a mark over the others. It shows from `late` on: 0 is the first scratch, 1 almost dead."""
        for name, layer in (('bare', bare), ('soot', soot)):
            if layer is not None:
                setattr(self, name, np.maximum(getattr(self, name), layer))
        if height is not None:
            self.height += height
        newer = influence > self.most
        self.late[newer], self.most[newer] = late if np.isscalar(late) else late[newer], influence[newer]

    def gouge(self, a, b, width, late, burnt=.55):
        """Something hit at a slant and tore the paint off from a to b: deep where it began, ragged where it left."""
        (x0, y0), (x1, y1) = a, b
        length = math.hypot(x1 - x0, y1 - y0)
        dx, dy = (x1 - x0) / length, (y1 - y0) / length
        u = ((self.x - x0) * dx + (self.y - y0) * dy) / length
        v = (self.x - x0) * -dy + (self.y - y0) * dx
        v = v + (self.noise(.09, 2) - .5) * width * 1.6 + (self.noise(.016, 2) - .5) * width * .9
        along = np.clip(u / .10, 0, 1) ** .6 * np.clip((1 - u) / .62, 0, 1) ** .7 * ((u > 0) & (u < 1))
        half = width * along * (.55 + .80 * self.noise(.03, 2)) + 1e-6
        r = np.abs(v) / half
        cut = smooth(1.0, .72, r) * (along > .01)
        lip = np.exp(-((r - 1.22) / .24) ** 2) * (along > .02)
        burn = np.exp(-np.maximum(np.abs(v) / (width * (.35 + .65 * along)) - .8, 0) / 1.5) * smooth(-.10, .06, u) * smooth(1.18, .8, u) * burnt
        self.add(np.maximum(cut, burn), late, height=-cut * np.clip(1.15 - r * r, 0, 1) * np.clip(along * 1.4, 0, 1) + .42 * lip, bare=cut * smooth(.30, .52, self.noise(.022, 3) + .25 * (r > .5)), soot=np.maximum(burn * (.6 + .6 * self.noise(.03)), .8 * cut * np.clip(1 - r * 1.6, 0, 1)))

    def burst(self, x, y, size, late, dent=.20, dark=1.):
        """A shot that hit straight on: a dent with a bright rim, and soot thrown out around it in rays."""
        dx, dy = self.x - x, self.y - y
        far, turn = np.hypot(dx, dy), np.arctan2(dy, dx)
        n = 84
        rays = self.rng.random(n) * .55 + np.repeat(self.rng.random(n // 6), 6) * .75
        at = (turn / (2 * math.pi) + .5) * n
        i = np.floor(at).astype(int) % n
        f = at - np.floor(at)
        f = f * f * (3 - 2 * f)
        reach = size * (.42 + .85 * (rays[i] * (1 - f) + rays[(i + 1) % n] * f))
        soot = np.clip(1 - far / reach, 0, 1) ** .8 * (.55 + .8 * self.noise(.02, 3)) * dark
        r = far / (size * dent) + (self.noise(.02, 3) - .5) * .6
        hole, rim = np.clip(1 - r * r, 0, 1), np.exp(-((r - 1.10) / .20) ** 2)
        torn = np.maximum(smooth(1.22, 1.0, r) * smooth(.55, .85, r), smooth(1.7, 1.15, r) * smooth(.60, .68, self.noise(.012, 3)))
        self.add(np.maximum(soot, torn), late, height=-1.25 * hole + .5 * rim, bare=torn, soot=np.clip(np.maximum(soot, hole), 0, 1))

    def hole(self, x, y, size, late):
        """A shell went through the plate: it is black in there, the plate shows how thick it is at the lower edge, its rim is bent, and smoke went up from it."""
        n = 13
        reach = .60 + .62 * self.rng.random(n)
        ragged = (self.noise(.014, 2) - .5) * .26

        def r_at(dx, dy):
            at = (np.arctan2(dy, dx) / (2 * math.pi) + .5) * n
            i = np.floor(at).astype(int) % n
            return np.hypot(dx, dy) / (size * (reach[i] + (reach[(i + 1) % n] - reach[i]) * (at - np.floor(at)))) + ragged
        dx, dy = self.x - x, self.y - y
        r = r_at(dx, dy)
        gap = smooth(1.04, .96, r)
        dark = gap * smooth(1.04, .92, r_at(dx + .06 * size, dy + .20 * size))
        bent = np.exp(-((r - 1.16) / .15) ** 2) * smooth(.30, .60, self.noise(.035, 2))
        torn = smooth(1.42, 1.04, r) * smooth(.52, .60, self.noise(.017, 3)) * (1 - dark)
        up = np.clip(-dy / size, 0, None)
        smoke = np.exp(-(dx / (size * (.95 + .26 * up))) ** 2) * np.clip(1 - up / 6, 0, 1) * smooth(.9, -.2, dy / size) * (.45 + .85 * self.noise(.035, 3))
        burnt = np.clip(1.3 - .40 * r, 0, 1) * (.5 + .8 * self.noise(.02, 3))
        soot = np.maximum(smoke, burnt)
        self.open = np.maximum(self.open, dark)
        self.add(np.maximum(gap, soot), late, height=-.9 * gap + .6 * bent, bare=np.maximum(torn * .8, (gap - dark).clip(0, 1) * .55), soot=np.clip(np.maximum(soot, dark), 0, 1))

    def smear(self, a, b, width, late, strength=1.):
        """Fire that went over it from a to b: black where it began, in streaks where it ran out."""
        (x0, y0), (x1, y1) = a, b
        length = math.hypot(x1 - x0, y1 - y0)
        dx, dy = (x1 - x0) / length, (y1 - y0) / length
        u, v = ((self.x - x0) * dx + (self.y - y0) * dy) / length, ((self.x - x0) * -dy + (self.y - y0) * dx) / width
        # streaks: noise that is drawn out along the way
        n = 97
        rows = self.rng.random((n, 9)) * .5 + np.repeat(self.rng.random((n // 8 + 1, 9)), 8, 0)[:n] * .7
        sheet = np.asarray(Image.fromarray(rows.astype(np.float32), 'F').resize((256, 1024), Image.BICUBIC))
        streak = sheet[np.clip((v * .22 + .5) * 1023, 0, 1023).astype(int), np.clip(u * .7 * 255, 0, 255).astype(int)]
        body = np.exp(-(v / (.55 + .55 * np.clip(u, 0, 1.4))) ** 2 * 1.4) * smooth(-.22, .10, u) * np.clip(1.25 - u, 0, 1) ** .8
        soot = np.clip(body * (.35 + 1.1 * streak) * (.7 + .6 * self.noise(.05, 3)) * strength, 0, 1)
        self.add(soot * .9, np.clip(late + (.5 - body) * .16, 0, 1), soot=soot)

    def stroke(self, points, widths, paint):
        """Draws a line through these points, and takes the brighter of what is there and `paint(across, along)`."""
        for (x0, y0, w0), (x1, y1, w1) in zip([(*p, w) for p, w in zip(points, widths)], [(*p, w) for p, w in zip(points[1:], widths[1:])]):
            pad = max(w0, w1) * 1.6 + 2 / self.h
            r0, r1 = (int(np.clip((min(y0, y1) - pad) * self.h, 0, self.h)), int(np.clip((max(y0, y1) + pad) * self.h + 1, 0, self.h)))
            c0, c1 = (int(np.clip((min(x0, x1) - pad) * self.h, 0, self.w)), int(np.clip((max(x0, x1) + pad) * self.h + 1, 0, self.w)))
            if r1 <= r0 or c1 <= c0:
                continue
            X, Y = self.x[r0:r1, c0:c1], self.y[r0:r1, c0:c1]
            l2 = max((x1 - x0) ** 2 + (y1 - y0) ** 2, 1e-12)
            t = np.clip(((X - x0) * (x1 - x0) + (Y - y0) * (y1 - y0)) / l2, 0, 1)
            d = np.hypot(X - x0 - t * (x1 - x0), Y - y0 - t * (y1 - y0))
            paint((slice(r0, r1), slice(c0, c1)), smooth(1, .45, d / np.maximum(w0 + (w1 - w0) * t, 1e-6)))

    def shatter(self, x, y, size, late, rays=11):
        """A hit on glass: a small hole in a white crushed patch, cracks that run out from it and get thinner, and a few across. The pieces between them are turned a little, so each mirrors something else."""
        rng = self.rng
        turns = np.sort((np.arange(rays) + (rng.random(rays) - .5) * .85) * 2 * math.pi / rays + rng.random() * 6.3)
        at = lambda t, r: (x + r * math.cos(t), y + r * math.sin(t) * .86)
        lines = np.zeros_like(self.crack)

        far = np.hypot(self.x - x, (self.y - y) / .86)

        def lay(where, share, light, end):
            lines[where] = np.maximum(lines[where], share * light * np.clip(1.15 - .95 * far[where] / end, .12, 1))
        # some run to the edge of the glass, and more of them end soon
        ends = size * (.30 + 1.15 * rng.random(rays) ** 1.6)
        ends[rng.permutation(rays)[:3]] = size * (1.05 + .3 * rng.random(3))
        rings = [size * r for r in (.17, .36, .62)]
        for t, end in zip(turns, ends):
            steps = np.linspace(size * .05, end, 9)
            bend = np.cumsum(rng.normal(0, .05, 9))
            pts = [at(t + b, r) for b, r in zip(bend, steps)]
            self.stroke(pts, np.linspace(.0030, .0007, 9), lambda w, k, light=.55 + .45 * rng.random(): lay(w, k, light, end))
            for _ in range(rng.integers(0, 3)):
                j = rng.integers(3, 7)
                (px, py), side = pts[j], rng.choice((-1, 1)) * (.35 + .4 * rng.random())
                long = (end - steps[j]) * (.4 + .6 * rng.random())
                q = (px + long * math.cos(t + side), py + long * math.sin(t + side) * .86)
                self.stroke([(px, py), q], (.0016, .0006), lambda w, k, light=.4 + .3 * rng.random(): lay(w, k, light, end * 1.3))
        for n, r in enumerate(rings):
            for i in range(rays):
                a, b = turns[i], turns[(i + 1) % rays] + (2 * math.pi if i == rays - 1 else 0)
                if min(ends[i], ends[(i + 1) % rays]) < r or rng.random() < (.30, .50, .70)[n]:
                    continue
                ra, rb = r * (.78 + .44 * rng.random()), r * (.78 + .44 * rng.random())
                self.stroke([at(a, ra), at(b, rb)], (.0014, .0010), lambda w, k, light=.3 + .4 * rng.random(): lay(w, k, light, size * 1.4))
        turn = np.mod(np.arctan2((self.y - y) / .86, self.x - x) - turns[0], 2 * math.pi)
        sector = np.searchsorted(np.append(turns - turns[0], 2 * math.pi), turn, side='right') - 1
        cell = sector * 4 + np.searchsorted(rings, far)
        inside = smooth(1.05, .70, far / size)
        self.tilt += (rng.random(rays * 4 + 4) - .5)[np.clip(cell, 0, rays * 4 + 3)] * inside
        ragged = far / size + (self.noise(.016, 2) - .5) * .11
        hole = smooth(.065, .045, ragged)
        fringe = smooth(.20, .06, ragged) * smooth(.34, .66, self.noise(.006, 2)) * .85
        self.crack = np.maximum(self.crack, np.maximum(lines, fringe.clip(0, 1)))
        self.gone = np.maximum(self.gone, hole)
        self.late = np.where(inside > .02, late, self.late)
        self.most = np.where(inside > .02, 9, self.most)

    def scrapes(self, n=70, pits=None):
        """Splinters flew over it: many short thin scratches, most of them in two directions, and a few pits."""
        rng = self.rng
        for _ in range(n):
            x, y = rng.random() * self.w / self.h, rng.random()
            t = (rng.choice((-.55, .9)) + rng.normal(0, .22))
            long, wide, late = .012 + .055 * rng.random() ** 2, .0016 + .0016 * rng.random(), .08 + .8 * rng.random()
            pts = [(x + (k - .5) * long * math.cos(t), y + (k - .5) * long * math.sin(t)) for k in (0, .5, 1)]

            def lay(w, k, late=late):
                self.bare[w] = np.maximum(self.bare[w], k * .85)
                self.height[w] -= k * .28
                newer = k * .5 > self.most[w]
                self.late[w] = np.where(newer, late, self.late[w])
                self.most[w] = np.where(newer, k * .5, self.most[w])
            self.stroke(pts, (.0004, wide, .0006), lay)
        for _ in range(n // 5 if pits is None else pits):
            x, y, size, late = rng.random() * self.w / self.h, rng.random(), .004 + .006 * rng.random(), .15 + .7 * rng.random()
            r = np.hypot(self.x - x, self.y - y) / size
            hole, rim = np.clip(1 - r * r, 0, 1), np.exp(-((r - 1.15) / .25) ** 2)
            self.add(np.maximum(hole, rim) * .6, late, height=-.7 * hole + .3 * rim, bare=rim * .9, soot=np.maximum(hole, .6 * np.exp(-r / 1.8)))

    def grime(self, strength=.8):
        """Smoke that settles everywhere, more in some places than in others."""
        cloud = smooth(.42, .68, self.noise(.42, 5, .6)) * (.95 + .25 * smooth(.2, 1, self.y))
        soot = np.clip(cloud * strength * (.35 + 1.0 * self.noise(.035, 4)), 0, 1)
        self.add(np.full_like(self.x, .05) * (cloud > .02), .12 + .72 * self.noise(.3, 3), soot=soot)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# where they were hit, in heights of the picture, and the last number from when on it shows. Glass breaks late: a cracked visor means trouble
MARKS = {
    'trooper': dict(seed=5, marks=[
        ('scrapes', 80), ('smear', (.44, .10), (.76, .36), .085, .30), ('gouge', (.60, .17), (.86, .28), .017, .14), ('burst', .515, .335, .15, .42), ('gouge', (.93, .40), (.80, .47), .011, .26),
        ('shatter', .735, .495, .235, .60), ('gouge', (.44, .60), (.60, .70), .012, .50), ('burst', .93, .84, .20, .22), ('burst', .40, .87, .16, .56), ('burst', .74, .12, .085, .74),
        ('smear', (1.18, .40), (1.38, .66), .11, .46), ('smear', (.18, .55), (.10, .80), .10, .36)]),
    'raider': dict(seed=11, marks=[
        ('scrapes', 80), ('gouge', (.10, .32), (.38, .45), .017, .14), ('burst', .66, .60, .16, .24), ('smear', (.42, .06), (.70, .26), .075, .34), ('gouge', (.62, .15), (.82, .27), .013, .28),
        ('shatter', .80, .405, .21, .60), ('burst', .24, .64, .16, .40), ('burst', .585, .245, .085, .50), ('gouge', (.52, .70), (.70, .92), .014, .54), ('smear', (.10, .40), (.40, .52), .09, .44),
        ('burst', .97, .74, .10, .66), ('burst', .46, .40, .08, .76)]),
    'brute': dict(seed=23, marks=[
        ('scrapes', 110), ('burst', 1.16, .42, .19, .12), ('gouge', (1.06, .60), (1.42, .78), .022, .20), ('burst', 1.12, .90, .15, .34), ('burst', 1.38, .60, .12, .46), ('smear', (1.08, .34), (1.40, .92), .16, .40),
        ('gouge', (.17, .30), (.42, .46), .019, .26), ('burst', .36, .50, .13, .52), ('shatter', .815, .345, .235, .60), ('gouge', (.52, .15), (.74, .22), .014, .38), ('burst', .66, .78, .15, .56), ('burst', 1.26, .80, .11, .72)]),
    'sniper': dict(seed=31, marks=[
        ('scrapes', 80), ('gouge', (.66, .15), (.85, .27), .013, .16), ('burst', .585, .26, .11, .30), ('burst', 1.10, .47, .13, .22), ('gouge', (.17, .47), (.38, .56), .015, .28), ('smear', (.54, .12), (.80, .32), .08, .36),
        ('shatter', .715, .405, .11, .62), ('burst', .93, .62, .11, .44), ('gouge', (.66, .66), (.86, .84), .013, .50), ('burst', .20, .80, .12, .54), ('shatter', .575, .55, .095, .78), ('burst', .79, .56, .09, .68)]),
    'builder': dict(seed=43, marks=[
        ('scrapes', 80), ('gouge', (.52, .26), (.74, .13), .015, .16), ('burst', .90, .24, .12, .30), ('burst', 1.26, .55, .15, .22), ('smear', (.46, .12), (.78, .36), .09, .36), ('gouge', (.10, .52), (.30, .66), .015, .28),
        ('shatter', .74, .455, .22, .60), ('burst', .60, .80, .14, .44), ('gouge', (.92, .74), (1.05, .96), .013, .50), ('burst', .20, .80, .13, .54), ('burst', .50, .335, .08, .72), ('smear', (1.10, .52), (1.36, .74), .10, .48)]),
    'howitzer': dict(seed=59, marks=[
        ('scrapes', 110), ('burst', 1.13, .575, .11, .16), ('gouge', (.34, .44), (.56, .52), .012, .22), ('burst', .42, .50, .09, .34), ('gouge', (.95, .47), (1.14, .53), .012, .28), ('smear', (.60, .36), (.92, .60), .10, .38),
        ('burst', .50, .30, .08, .46), ('smear', (.24, .34), (.50, .50), .09, .44), ('burst', .68, .55, .085, .54), ('gouge', (.62, .18), (.80, .22), .010, .50), ('burst', .98, .66, .085, .64), ('burst', .86, .26, .06, .74)]),
    'knight': dict(seed=61, marks=[
        ('scrapes', 80), ('gouge', (.62, .37), (.84, .30), .015, .14), ('burst', .30, .62, .16, .24), ('gouge', (1.02, .50), (1.28, .64), .017, .30), ('burst', .70, .385, .09, .40), ('smear', (.56, .28), (.92, .50), .09, .36),
        ('gouge', (.70, .55), (.92, .66), .013, .52), ('burst', .72, .82, .16, .46), ('burst', 1.12, .80, .13, .56), ('smear', (.12, .52), (.40, .78), .11, .48), ('burst', .90, .335, .07, .68), ('burst', .46, .52, .08, .76)]),
    'hussar': dict(seed=71, marks=[
        ('scrapes', 80), ('gouge', (.16, .50), (.44, .60), .016, .14), ('burst', .74, .42, .11, .26), ('gouge', (.62, .50), (.88, .44), .012, .34), ('burst', .66, .74, .15, .30), ('smear', (.60, .32), (.92, .52), .08, .40),
        ('burst', .30, .56, .09, .46), ('shatter', .86, .60, .155, .60), ('gouge', (.50, .80), (.70, .94), .013, .52), ('smear', (.14, .46), (.46, .66), .10, .50), ('burst', .97, .66, .09, .66), ('burst', .24, .84, .12, .74)]),
    'bastion': dict(seed=83, marks=[
        ('scrapes', 110), ('burst', 1.17, .66, .19, .14), ('gouge', (1.10, .50), (1.42, .66), .022, .22), ('burst', .51, .70, .19, .30), ('gouge', (.535, .26), (.82, .39), .017, .28), ('smear', (1.10, .47), (1.44, .94), .16, .40),
        ('gouge', (.02, .36), (.22, .47), .019, .36), ('burst', .745, .285, .11, .50), ('burst', 1.36, .88, .14, .54), ('burst', .30, .80, .14, .48), ('gouge', (.58, .86), (.87, .75), .016, .60), ('burst', .64, .44, .09, .74)]),
    'lancer': dict(seed=97, marks=[
        ('scrapes', 80), ('gouge', (.58, .30), (.80, .22), .013, .16), ('burst', .28, .56, .12, .24), ('gouge', (.96, .53), (1.12, .64), .014, .30), ('burst', .60, .36, .09, .38), ('smear', (.54, .22), (.84, .42), .08, .36),
        ('shatter', .735, .475, .085, .62), ('burst', .80, .66, .11, .46), ('gouge', (.44, .74), (.62, .90), .013, .52), ('smear', (.18, .52), (.42, .70), .09, .48), ('burst', 1.04, .80, .11, .58), ('burst', .84, .34, .07, .74)]),
    'bombard': dict(seed=103, marks=[
        ('scrapes', 110), ('burst', 1.12, .60, .11, .16), ('gouge', (.34, .46), (.56, .56), .012, .22), ('burst', .44, .52, .09, .34), ('gouge', (.92, .48), (1.12, .54), .012, .28), ('smear', (.60, .38), (.92, .62), .10, .38),
        ('burst', .52, .32, .08, .46), ('smear', (.24, .36), (.50, .54), .09, .44), ('burst', .72, .60, .085, .54), ('gouge', (.62, .24), (.84, .32), .010, .50), ('burst', 1.24, .54, .07, .64), ('burst', .98, .34, .06, .74)]),
}


def picture(name, a):
    im = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=True, float_buffer=True, is_data=True)
    full = np.ones((*a.shape[:2], 4), np.float32)
    full[..., :a.shape[2]] = a
    im.pixels.foreach_set(full[::-1].ravel())
    im.pack()
    return im


def wound(mats, c, size, steel=None):
    """Throws the marks onto everything that the camera sees. `steel`: what is steel in a material that is not only that."""
    marks = picture('marks', np.dstack([c.height * .25 + .5, c.bare.clip(0, 1), c.soot.clip(0, 1)]))
    panes = picture('panes', np.dstack([c.tilt.clip(-.5, .5) + .5, c.crack.clip(0, 1), c.gone]))
    holes = picture('holes', c.open[..., None].repeat(3, 2)) if c.open.any() else None
    for m in mats:
        b, g = CH[m.name]['bsdf'].node if m.name in CH else m.node_tree.nodes['Principled BSDF'], G(m.node_tree)

        def look(im):
            t, rgb = g.n('ShaderNodeTexImage', image=im, interpolation='Cubic', extension='EXTEND'), g.n('ShaderNodeSeparateColor')
            g.link(g.n('ShaderNodeTexCoord').outputs['Window'], t.inputs[0])
            g.link(t.outputs[0], rgb.inputs[0])
            return rgb.outputs

        def was(name):
            i = b.inputs[name]
            return i.links[0].from_socket if i.is_linked else (tuple(i.default_value) if hasattr(i.default_value, '__len__') else i.default_value)
        height, bare, soot = look(marks)
        soot = g.math('SUBTRACT', 1, g.math('POWER', g.math('SUBTRACT', 1, soot, clamp=True), 3.6))  # this lamp is strong: a little soot would not show
        if m.name.startswith('glow'):
            tilt, crack, gone = look(panes)
            ramp = b.inputs['Emission Color'].links[0].from_node
            g.link(g.math('ADD', was_of(ramp.inputs[0]), g.math('MULTIPLY', g.math('SUBTRACT', tilt, .5), .46)), ramp.inputs[0])
            shown = g.mix(g.math('MULTIPLY', soot, .8), ramp.outputs[0], SOOT)
            g.link(g.mix(gone, g.mix(crack, shown, (.46, .50, .54, 1)), (.002, .002, .003, 1)), b.inputs['Emission Color'])
            continue
        if steel:
            bare = g.math('MULTIPLY', bare, steel(m))
        hard = steel or m.name.split('.')[0] in ('paint', 'paint2', 'metal', 'white', 'steel', 'heat', 'brass', 'tank')
        color = was('Base Color')
        color = g.mix(g.math('MULTIPLY', soot, .985), color, SOOT)
        if hard:
            color = g.mix(bare, color, lin(STEEL['col']))
        g.link(color, b.inputs['Base Color'])
        dirty = g.math('MULTIPLY', soot, g.math('SUBTRACT', 1, bare)) if hard else soot
        for name, clean, dull in (('Metallic', STEEL['metal'], .0), ('Roughness', STEEL['rough'], .88), ('Coat Weight', 0, 0)):
            v = was(name)
            v = g.math('ADD', g.math('MULTIPLY', v, g.math('SUBTRACT', 1, dirty)), g.math('MULTIPLY', dirty, dull))
            if hard:
                v = g.math('ADD', g.math('MULTIPLY', v, g.math('SUBTRACT', 1, bare)), g.math('MULTIPLY', bare, clean))
            g.link(v, b.inputs[name])
        bump = g.n('ShaderNodeBump')
        bump.inputs['Distance'].default_value = DEEP * size * 4
        g.link(height, bump.inputs['Height'])
        n = was('Normal')
        if b.inputs['Normal'].is_linked:
            g.link(n, bump.inputs['Normal'])
        g.link(bump.outputs[0], b.inputs['Normal'])
        if holes:
            out = next(n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0]
            deep, mix = g.n('ShaderNodeEmission'), g.n('ShaderNodeMixShader')
            deep.inputs['Color'].default_value = (.0016, .0017, .002, 1)
            g.link(look(holes)[0], mix.inputs[0])
            g.link(out.links[0].from_socket, mix.inputs[1])
            g.link(deep.outputs[0], mix.inputs[2])
            g.link(mix.outputs[0], out)


def was_of(i):
    return i.links[0].from_socket if i.is_linked else i.default_value


def over(clean, hurt):
    """The least that has to lie over the clean picture to turn it into the other one. So it fits over the same soldier in any paint."""
    w, h = clean[..., :3], hurt[..., :3]
    need = np.where(h < w, (w - h) / np.maximum(w, 1e-4), (h - w) / np.maximum(1 - w, 1e-4)).max(-1)
    need = np.clip((need - .03) / .97, 0, 1)
    a = need[..., None]
    color = np.where(a > 1e-3, (h - w * (1 - a)) / np.maximum(a, 1e-3), 0).clip(0, 1)
    return color, need * (clean[..., 3] > .02)


def settled(c):
    """From when on each spot shows, without hard borders where two marks meet."""
    step = 8
    k = np.exp(-(np.arange(-12, 13) / (c.h / step * .014)) ** 2 / 2)

    def soft(x):
        x = np.asarray(Image.fromarray(x.astype(np.float32), 'F').resize((c.w // step, c.h // step), Image.BOX))
        for axis in (0, 1):
            x = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 12, 'edge'), k / k.sum(), 'valid'), axis, x)
        return np.asarray(Image.fromarray(x.astype(np.float32), 'F').resize((c.w, c.h), Image.BICUBIC))
    much = np.maximum(c.most, 1e-3) ** 1.5
    return soft(c.late * much) / soft(much)


def save(file, c, clean, hurt):
    """No transparency in the file: as a picture beside the others it is half as large, and soot has no steps in it."""
    color, alpha = over(clean, hurt)
    late = np.asarray(Image.fromarray(settled(c).astype(np.float32), 'F').resize(alpha.shape[::-1], Image.BOX))
    three = np.concatenate([color * alpha[..., None], alpha[..., None].repeat(3, 2), late[..., None].repeat(3, 2)], 1)
    Image.fromarray((three.clip(0, 1) * 255).round().astype(np.uint8)).save(file, quality=88, method=6)


def main():
    special = {name: (unit, S) for unit, (name, S) in portrait.ARMOR.items()}
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*'); ap.add_argument('--res', type=int, default=320)
    ap.add_argument('--spp', type=int, default=64); ap.add_argument('--out', default=f'{portrait.OUT}/scars')
    ap.add_argument('--look', default='', help='a folder for the clean and the battered picture themselves, to look at')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    for name in a.names or list(MARKS):
        unit, S = special.get(name, (name, portrait.SHOTS.get(name)))
        s = preview.reset()
        s.view_settings.look, s.view_settings.exposure = portrait.LOOK, portrait.EXPOSURE
        if unit == 'howitzer':
            target, light = Vector(S['at']), portrait.WHOLE
            portrait.howitzer(s, S['frame'], armor=None if name == unit else name)
        else:
            (target, _, _), light = portrait.soldier(name, S), portrait.face(S)
        portrait.lights(s, target, S['size'], S['az'], S['el'], light)
        preview.VIEWS['portrait'] = (S['az'], S['el'])
        preview.camera(s, 'portrait', target, S['size'])
        s.render.film_transparent = True
        s.render.image_settings.color_mode = 'RGBA'
        s.cycles.samples = a.spp
        portrait.shape(s, a.res)
        folder = tempfile.mkdtemp()

        def shoot(file):
            s.render.filepath = f'{folder}/{file}.png'
            bpy.ops.render.render(write_still=True)
            return np.asarray(portrait.grade(Image.open(s.render.filepath).convert('RGBA'))).astype(np.float32) / 255
        clean = shoot('clean')
        c = Canvas(a.res, portrait.WIDE, MARKS[name]['seed'])
        c.grime()
        for kind, *what in MARKS[name]['marks']:
            getattr(c, kind)(*what)
        wound([m for m in bpy.data.materials if m.name in CH or m.name == 'tank'], c, S['size'])
        hurt = shoot('hurt')
        save(f'{a.out}/{unit if unit == name else f"{unit}-{name}"}.webp', c, clean, hurt)
        if a.look:
            os.makedirs(a.look, exist_ok=True)
            for n, x in (('clean', clean), ('hurt', hurt)):
                Image.fromarray((x * 255).round().astype(np.uint8)).save(f'{a.look}/{name}-{n}.png')
        print('DONE', name, flush=True)


if __name__ == '__main__':
    main()
