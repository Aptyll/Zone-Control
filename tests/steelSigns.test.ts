import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UPGRADES } from '../src/config';
import type { CardView } from '../src/ui/card';
import { cardSign, STEEL } from '../src/ui/icons';
import { SHEET } from '../src/ui/steelSigns';

/** The keys of each view that show what they do. The others show the thing they build. */
const ORDERS: Partial<Record<CardView, string>> = { army: 'MSHPAZD', builder: 'MSR', bunker: 'MYSDTCVG', building: 'BG', upgrades: 'K', destroy: 'ZB' };

describe('the signs of the order keys', () => {
  it('are there for every order and every upgrade', () => {
    const missing = [
      ...Object.entries(ORDERS).flatMap(([view, keys]) => [...keys].filter((key) => !cardSign(view as CardView, key)).map((key) => `${view} ${key}`)),
      ...UPGRADES.filter((u) => cardSign('upgrades', u.key, u.id) !== u.id).map((u) => u.id),
    ];
    expect(missing, 'add them to STEEL in src/ui/icons.ts and run art/forge/signs/signs.py').toEqual([]);
  });

  it('lie on a sheet that is as large as their list', () => {
    const webp = readFileSync(`public/forge/${SHEET.file}`);
    const [width, height] = [24, 27].map((at) => webp.readUIntLE(at, 3) + 1); // where a picture with transparency has its size
    expect(new Set(STEEL).size).toBe(STEEL.length);
    expect([width, height], 'render it again: python signs.py in art/forge/signs').toEqual([SHEET.columns * SHEET.cell, Math.ceil(STEEL.length / SHEET.columns) * SHEET.cell]);
  });
});
