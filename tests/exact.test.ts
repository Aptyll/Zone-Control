import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atan2, cos, hypot, sin } from '../src/sim/exact';

describe('exact math', () => {
  it('agrees with Math.* to about 15 digits', () => {
    for (let i = -4000; i <= 4000; i++) {
      const a = i * 0.0137;
      expect(Math.abs(sin(a) - Math.sin(a))).toBeLessThan(1e-14);
      expect(Math.abs(cos(a) - Math.cos(a))).toBeLessThan(1e-14);
      const x = Math.cos(a) * (1 + (i & 63));
      const y = Math.sin(a) * (1 + (i & 63));
      expect(Math.abs(atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-14);
      expect(Math.abs(hypot(x, y) - Math.hypot(x, y))).toBeLessThan(1e-13);
    }
    for (const [y, x] of [[0, 1], [0, -1], [1, 0], [-1, 0], [0, 0], [1, 1], [-1, -1]]) {
      expect(atan2(y, x)).toBeCloseTo(Math.atan2(y, x), 15);
    }
  });

  it('is the only inexact math in the simulation', () => {
    const banned = /Math\.(?!abs|min|max|floor|ceil|round|sign|sqrt|imul|trunc|fround|PI|SQRT2)\w+|\*\* ?[\w(]|\bDate\b|performance\.|\.sort\(\)|toLocale/;
    for (const f of readdirSync('src/sim')) {
      readFileSync(`src/sim/${f}`, 'utf8').split('\n').forEach((line, i) => {
        const code = line.replace(/^\s*(\/?\*).*|\/\/.*|\/\*.*?\*\//g, '');
        expect(banned.test(code), `src/sim/${f}:${i + 1} may differ between browsers, see src/sim/exact.ts: ${line.trim()}`).toBe(false);
      });
    }
  });
});
