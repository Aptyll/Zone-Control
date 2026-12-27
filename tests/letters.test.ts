import { describe, expect, it } from 'vitest';
import { HIGH, lineOf, piecesOf, RIDGE, steelAt } from '../src/menu/letters';

const ALL = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'];

describe('the letters of the titles', () => {
  it('has every one that a title can need', () => {
    for (const c of ALL) expect(lineOf(c, 0), c).not.toBeNull();
    for (const title of ['VICTORY', 'DEFEAT', 'YOU ARE OUT', 'TEAMS', 'FREE FOR ALL', 'DESTROY EVERY ENEMY BUNKER']) expect(lineOf(title, 18), title).not.toBeNull();
    expect(lineOf('ÜBUNG', 18)).toBeNull(); // stays in the font
  });

  it('fills its place: from top to bottom and from the left to the right edge, and no further', () => {
    for (const c of ALL) {
      const pieces = piecesOf(c);
      const { wide } = lineOf(c, 0)!;
      const found: Array<[number, number]> = [];
      for (let y = -4.75; y < HIGH + 5; y += 0.5) for (let x = -9.75; x < wide + 10; x += 0.5) if (steelAt(pieces, x, y).high > 0) found.push([x, y]);
      const [xs, ys] = [found.map((p) => p[0]), found.map((p) => p[1])];
      const range = (v: number[]) => v.reduce(([a, b], n) => [Math.min(a, n), Math.max(b, n)], [Infinity, -Infinity]);
      const [left, right] = range(xs);
      const [top, bottom] = range(ys);
      expect(top, `${c} top`).toBeCloseTo(0.25);
      expect(bottom, `${c} bottom`).toBeCloseTo(HIGH - 0.25);
      expect(left, `${c} left`).toBeGreaterThan(-3);
      expect(left, `${c} left`).toBeLessThan(5);
      expect(right, `${c} right`).toBeLessThan(wide + 3);
      expect(right, `${c} right`).toBeGreaterThan(wide - 5);
    }
  });

  it('is one piece of steel with a ridge as high everywhere, also where strokes meet', () => {
    // along the bar of a T and down its stem there is no gap and no end in the middle
    const t = piecesOf('T');
    for (let x = RIDGE; x <= 80 - RIDGE; x++) expect(steelAt(t, x, RIDGE).high).toBeCloseTo(RIDGE);
    for (let y = RIDGE; y <= HIGH - RIDGE; y++) expect(steelAt(t, 40, y).high).toBeCloseTo(RIDGE);
    // nor down the foot of a Y, which begins where its arms meet
    const y = piecesOf('Y');
    for (let at = 55; at <= HIGH - RIDGE; at++) expect(steelAt(y, 45, at).high).toBeCloseTo(RIDGE);
    // and around an O, whose line is closed
    const o = piecesOf('O');
    for (let y = 30; y < 70; y++) expect(steelAt(o, RIDGE, y).high).toBeCloseTo(RIDGE);
    expect(steelAt(o, 44, 50).high).toBeLessThan(0);
  });

  it('puts letters closer together where their shapes leave a hole', () => {
    expect(lineOf('AT', 18)!.wide).toBeLessThan(lineOf('A', 18)!.wide + 18 + lineOf('T', 18)!.wide);
  });
});
