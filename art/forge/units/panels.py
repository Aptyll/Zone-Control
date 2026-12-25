"""An engraved pattern for armor seen from close up: seams between panels, screws and vents, on a tile that repeats.
Red is the height, green how light each panel is, blue the seams."""
import numpy as np


def tile(n=1024, seed=5, seam=.0105, least=.17):
    rng = np.random.default_rng(seed)
    tone, height, line = np.full((n, n), .5, np.float32), np.ones((n, n), np.float32), np.zeros((n, n), np.float32)
    y, x = (np.mgrid[0:n, 0:n] + .5) / n
    rects = []

    def split(x0, y0, x1, y1, depth):
        w, h = x1 - x0, y1 - y0
        if depth > 0 and max(w, h) > 2 * least and (depth > 2 or rng.random() < .8):
            k = rng.uniform(.34, .66)
            if w > h:
                m = x0 + w * k
                split(x0, y0, m, y1, depth - 1); split(m, y0, x1, y1, depth - 1)
            else:
                m = y0 + h * k
                split(x0, y0, x1, m, depth - 1); split(x0, m, x1, y1, depth - 1)
        else:
            rects.append((x0, y0, x1, y1))
    split(0, 0, 1, 1, 6)
    s = seam / 2
    soft = lambda d, w: np.clip(d / w + .5, 0, 1)
    for x0, y0, x1, y1 in rects:
        inside = (x >= x0) & (x < x1) & (y >= y0) & (y < y1)
        cut = rng.choice([0, 0, .03, .05])
        corner = rng.integers(4)
        d = np.minimum(np.minimum(x - x0, x1 - x), np.minimum(y - y0, y1 - y))
        if cut:  # one corner is cut off
            cx, cy = (x - x0 if corner % 2 else x1 - x), (y - y0 if corner < 2 else y1 - y)
            d = np.minimum(d, (cx + cy - cut) / 1.414)
        tone[inside] = rng.uniform(.3, .7)
        l = 1 - soft(np.where(d < -s, -d, d) - s, .0025)
        line[inside] = np.maximum(line, l)[inside]
        w, h = x1 - x0, y1 - y0
        kind = rng.random()
        if kind < .45:  # screws in the corners
            for px, py in ((x0 + .032, y0 + .032), (x1 - .032, y1 - .032)):
                r = np.hypot(x - px, y - py)
                height[r < .0115] = .8
                line[:] = np.maximum(line, (1 - soft(np.abs(r - .0125) - .0012, .002)) * (r < .02) * .8)
        elif kind < .62 and min(w, h) > .16:  # a vent
            k = 4
            vx, vy, vw, vh = x0 + w * .3, y0 + h * .3, w * .4, .013
            for i in range(k):
                yy = vy + i * .030
                dd = np.maximum(np.maximum(vx - x, x - vx - vw), np.maximum(yy - y, y - yy - vh))
                line[:] = np.maximum(line, 1 - soft(dd, .002))
        elif kind < .80:  # a second, thinner line inside
            dd = np.abs(d - .030)
            line[inside] = np.maximum(line, (1 - soft(dd - .0014, .002)) * .7)[inside]
    height = height * (1 - line)
    return np.dstack([height, tone, line])


if __name__ == '__main__':
    import sys
    from PIL import Image
    Image.fromarray((tile() * 255).round().astype(np.uint8)).save(sys.argv[1])
