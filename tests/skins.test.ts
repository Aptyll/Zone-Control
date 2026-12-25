import { readFileSync } from 'node:fs';
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { SKIN_UNITS } from '../src/collection/catalog';
import { MAX_PLAYERS, UT } from '../src/config';
import { FINISHES, FINISH_ROWS, PATTERNS, finishOf, rowOf, type Finish } from '../src/render/three/forge/skins/finishes';
import { UNIT_OF, Wardrobe } from '../src/render/three/forge/skins/wardrobe';

const all = Object.entries(FINISHES) as Array<[string, Finish]>;

describe('finishes', () => {
  it('row 0 is the standard look, also for a finish this version does not know', () => {
    expect(rowOf(undefined)).toBe(0);
    expect(rowOf('from a newer version')).toBe(0);
    expect(finishOf('from a newer version')).toBeUndefined();
    expect(new Set(FINISH_ROWS.map(rowOf)).size).toBe(all.length);
    expect(Math.min(...FINISH_ROWS.map(rowOf))).toBe(1);
  });

  it('keeps every color that covers much of a unit grey enough not to pass for a team color', () => {
    const colorful = (hex: string) => new Color(hex).getHSL({ h: 0, s: 0, l: 0 }, 'srgb').s;
    for (const [name, f] of all) for (const part of [f.plate, f.cloth]) expect(colorful(part.color), name).toBeLessThan(0.2);
  });
});

describe('patterns', () => {
  it('are in the same order in the game and in the script that draws them', () => {
    const script = readFileSync('art/collection/patterns.py', 'utf8');
    expect(/^PATTERNS = \[(.*)\]$/m.exec(script)![1].split(', ')).toEqual([...PATTERNS]);
  });

  it('are all in the file, three squares of 256 pixels each', () => {
    const file = readFileSync('public/forge/skins/patterns.webp');
    expect(file.toString('latin1', 12, 16)).toBe('VP8 ');
    expect([file.readUInt16LE(26) & 0x3fff, file.readUInt16LE(28) & 0x3fff]).toEqual([768, 256 * PATTERNS.length]);
  });
});

describe('wardrobe', () => {
  it('dresses one player and one unit type at a time', () => {
    const w = new Wardrobe();
    w.dress(1, { trooper: 'ivory', howitzer: 'onyx' });
    expect(w.skin(1, UT.Trooper)).toBe(rowOf('ivory'));
    expect(w.skin(1, UT.Howitzer)).toBe(rowOf('onyx'));
    expect(w.skin(1, UT.Raider)).toBe(0);
    expect(w.skin(0, UT.Trooper)).toBe(0);
    w.dress(1, { raider: 'ivory' });
    expect([w.skin(1, UT.Trooper), w.skin(1, UT.Raider)]).toEqual([0, rowOf('ivory')]);
  });

  it('has room for the last player and knows every unit', () => {
    const w = new Wardrobe();
    w.dress(MAX_PLAYERS - 1, Object.fromEntries(SKIN_UNITS.map((u) => [u, 'silver'])));
    expect(Object.values(UT).filter((t) => w.skin(MAX_PLAYERS - 1, t) === rowOf('silver'))).toHaveLength(SKIN_UNITS.length);
    expect(Object.keys(UNIT_OF)).toEqual([...SKIN_UNITS]);
  });
});
