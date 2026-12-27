/** A sheet of portraits.ts: a picture on the left and, on the right, how much each spot takes the player color. */
export interface Pixels { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number }

/** How far around a spot colors are compared, in pixels of the small sheet, and how much they have to differ to count, or grain would. */
const NEAR = 2;
const GRAIN = 4e-4;

/** Numbers for all spots of one picture, from 0 to 1. */
type Plane = Float32Array;

/** The middle of every spot and those up to `r` away. */
function mean(a: Plane, w: number, r: number): Plane {
  const h = a.length / w;
  const many = 2 * r + 1;
  const across = new Float32Array(a.length);
  for (let y = 0, row = 0; y < h; y++, row += w) {
    let sum = a[row] * (r + 1);
    for (let x = 1; x <= r; x++) sum += a[row + x];
    for (let x = 0; x < w; x++) {
      across[row + x] = sum / many;
      sum += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
    }
  }
  const all = new Float32Array(a.length);
  const sums = new Float64Array(w);
  for (let y = -r; y <= r; y++) for (let x = 0, row = Math.max(0, y) * w; x < w; x++) sums[x] += across[row + x];
  for (let y = 0; y < h; y++) {
    const [row, next, last] = [y, Math.min(h - 1, y + r + 1), Math.max(0, y - r)].map((v) => v * w);
    for (let x = 0; x < w; x++) {
      all[row + x] = sums[x] / many;
      sums[x] += across[next + x] - across[last + x];
    }
  }
  return all;
}

/** Twice as wide and high, with a curve through the four nearest spots. */
function twice(a: Plane, w: number): Plane {
  const h = a.length / w;
  const [far, near, next, beyond] = [-0.0703125, 0.8671875, 0.2265625, -0.0234375];
  const wide = new Float32Array(2 * a.length);
  for (let y = 0, row = 0; y < h; y++, row += w) {
    for (let x = 0; x < w; x++) {
      const [l2, l, m, r, r2] = [a[row + Math.max(0, x - 2)], a[row + Math.max(0, x - 1)], a[row + x], a[row + Math.min(w - 1, x + 1)], a[row + Math.min(w - 1, x + 2)]];
      wide[2 * (row + x)] = beyond * l2 + next * l + near * m + far * r;
      wide[2 * (row + x) + 1] = far * l + near * m + next * r + beyond * r2;
    }
  }
  const W = 2 * w;
  const all = new Float32Array(4 * a.length);
  for (let y = 0; y < h; y++) {
    const [u2, u, m, d, d2] = [-2, -1, 0, 1, 2].map((by) => Math.max(0, Math.min(h - 1, y + by)) * W);
    for (let x = 0, up = 2 * y * W, down = up + W; x < W; x++, up++, down++) {
      all[up] = beyond * wide[u2 + x] + next * wide[u + x] + near * wide[m + x] + far * wide[d + x];
      all[down] = far * wide[u + x] + near * wide[m + x] + next * wide[d + x] + beyond * wide[d2 + x];
    }
  }
  return all;
}

const times = (a: Plane, b: Plane): Plane => a.map((v, i) => v * b[i]);

/**
 * A skin that is only paint has the shape of the standard look, of which there is a picture twice as large. So the small sheet of
 * a skin can be enlarged without getting blurred: around every spot this finds out how its colors go with the light and the
 * paint of the standard look, and then every edge and line comes from the `large` sheet of that. What only the skin has, its
 * pattern, stays as soft as it would be. (Known as a guided filter.)
 */
export function sharpen(small: Pixels, large: Pixels): Pixels {
  const [w, h, W] = [small.width / 2, small.height, large.width / 2];
  const out = { data: new Uint8ClampedArray(large.data.length), width: large.width, height: large.height };
  // what the standard look has: how bright a spot is and how much player color it takes, large and as small as the skin
  const [Light, Paint] = [new Float32Array(4 * w * h), new Float32Array(4 * w * h)];
  const [light, paint] = [new Float32Array(w * h), new Float32Array(w * h)];
  for (let y = 0, k = 0; y < 2 * h; y++) {
    for (let x = 0, i = 4 * y * 2 * W, half = (y >> 1) * w; x < W; x++, k++, i += 4) {
      const { data } = large;
      Light[k] = ((0.3 * data[i] + 0.55 * data[i + 1] + 0.15 * data[i + 2]) * data[i + 3]) / 65025;
      Paint[k] = data[i + 4 * W] / 255;
      light[half + (x >> 1)] += Light[k] / 4;
      paint[half + (x >> 1)] += Paint[k] / 4;
    }
  }
  const [ml, mp] = [mean(light, w, NEAR), mean(paint, w, NEAR)];
  const [ll, pp, lp] = [mean(times(light, light), w, NEAR), mean(times(paint, paint), w, NEAR), mean(times(light, paint), w, NEAR)];
  // red, green and blue of the picture, and the player color
  for (let c = 0; c < 4; c++) {
    const its = new Float32Array(w * h);
    for (let y = 0, k = 0; y < h; y++) {
      for (let x = 0, i = 4 * y * 2 * w; x < w; x++, k++, i += 4) its[k] = c < 3 ? (small.data[i + c] * small.data[i + 3]) / 65025 : small.data[i + 4 * w] / 255;
    }
    const [m, il, ip] = [mean(its, w, NEAR), mean(times(its, light), w, NEAR), mean(times(its, paint), w, NEAR)];
    const [byLight, byPaint] = [new Float32Array(w * h), new Float32Array(w * h)];
    for (let k = 0; k < m.length; k++) {
      const [a, b, both] = [ll[k] - ml[k] * ml[k] + GRAIN, pp[k] - mp[k] * mp[k] + GRAIN, lp[k] - ml[k] * mp[k]];
      const [l, p] = [il[k] - m[k] * ml[k], ip[k] - m[k] * mp[k]];
      byLight[k] = (b * l - both * p) / (a * b - both * both);
      byPaint[k] = (a * p - both * l) / (a * b - both * both);
    }
    const [sl, sp] = [mean(byLight, w, 1), mean(byPaint, w, 1)];
    for (let k = 0; k < its.length; k++) its[k] -= sl[k] * light[k] + sp[k] * paint[k];
    const [L, P, rest] = [twice(sl, w), twice(sp, w), twice(its, w)];
    for (let y = 0, k = 0; y < 2 * h; y++) {
      for (let x = 0, i = 4 * y * 2 * W; x < W; x++, k++, i += 4) {
        const v = L[k] * Light[k] + P[k] * Paint[k] + rest[k];
        if (c === 3) for (let n = 0; n < 3; n++) out.data[i + 4 * W + n] = 255 * v;
        else if (large.data[i + 3]) out.data[i + c] = (65025 * v) / large.data[i + 3];
      }
    }
  }
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = large.data[i];
  return out;
}
