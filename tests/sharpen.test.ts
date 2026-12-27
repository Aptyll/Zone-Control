import { describe, expect, it } from 'vitest';
import { type Pixels, sharpen } from '../src/ui/sharpen';

const [W, H] = [96, 64];
type Look = { armor: number[]; steel: number[] };

/** A sheet as large as those of the standard look: a round helmet with a painted plate and a dark groove in it, and its mask on the right. */
function sheet({ armor, steel }: Look): Pixels {
  const data = new Uint8ClampedArray(4 * 2 * W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const inside = Math.hypot(x - W / 2, y - H / 2) < 28;
      const plate = inside && Math.abs(x - y - 16) < 12;
      const light = (plate && (x + y) % 23 === 0 ? 0.2 : 1) * (0.5 + y / H / 2);
      data.set([...(plate ? armor : steel).map((c) => (inside ? c * light : 0)), inside ? 255 : 0], 4 * (2 * W * y + x));
      data.set([...Array(3).fill(plate ? 255 * light : 0), 255], 4 * (2 * W * y + x + W));
    }
  }
  return { data, width: 2 * W, height: H };
}

/** Half as wide and high. */
function small({ data, width, height }: Pixels): Pixels {
  const out = new Uint8ClampedArray(data.length / 4);
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width / 2; x++) {
      const four = [0, 1, width, width + 1].map((by) => 4 * (2 * y * width + 2 * x + by));
      const alpha = four.reduce((sum, i) => sum + data[i + 3], 0);
      for (let c = 0; c < 3; c++) out[4 * ((y * width) / 2 + x) + c] = alpha ? four.reduce((sum, i) => sum + data[i + c] * data[i + 3], 0) / alpha : 0;
      out[4 * ((y * width) / 2 + x) + 3] = alpha / 4;
    }
  }
  return { data: out, width: width / 2, height: height / 2 };
}

/** The same picture twice as large, spot by spot. */
function enlarged({ data, width, height }: Pixels): Pixels {
  const out = new Uint8ClampedArray(4 * data.length);
  for (let y = 0; y < 2 * height; y++) for (let x = 0; x < 2 * width; x++) for (let c = 0; c < 4; c++) out[4 * (2 * y * width + x) + c] = data[4 * ((y >> 1) * width + (x >> 1)) + c];
  return { data: out, width: 2 * width, height: 2 * height };
}

/** How far two sheets are apart where there is something, in steps of 255. */
function apart(a: Pixels, b: Pixels): number {
  let [sum, n] = [0, 0];
  for (let i = 0; i < a.data.length; i += 4) {
    if (!b.data[i + 3]) continue;
    for (let c = 0; c < 3; c++) sum += Math.abs(a.data[i + c] - b.data[i + c]);
    n += 3;
  }
  return sum / n;
}

describe('the large picture of a skin', () => {
  const standard = sheet({ armor: [150, 150, 150], steel: [40, 44, 50] });

  it('is the standard look again for a skin that changes nothing', () => {
    expect(apart(sharpen(small(standard), standard), standard)).toBeLessThan(1);
  });

  it('has the colors of the skin and the edges of the standard look', () => {
    for (const look of [{ armor: [235, 230, 215], steel: [120, 90, 50] }, { armor: [60, 62, 70], steel: [200, 205, 210] }]) {
      const skin = sheet(look);
      const now = apart(sharpen(small(skin), standard), skin);
      expect(now).toBeLessThan(3);
      expect(now).toBeLessThan(apart(enlarged(small(skin)), skin) / 3);
    }
  });

  it('has nothing beside the soldier', () => {
    const { data } = sharpen(small(sheet({ armor: [255, 255, 255], steel: [255, 255, 255] })), standard);
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(standard.data[i]);
  });
});
