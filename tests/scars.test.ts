import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKIN_UNITS, type SkinUnit } from '../src/collection/catalog';
import { ST } from '../src/config';
import { SPECIALS } from '../src/render/three/forge/skins/specials';
import { portraitFile, scarsFile, structPicture, type PictureName } from '../src/ui/portraits';
import { SCARS, battered, visible } from '../src/ui/scars';

/** Width and height of a picture, with transparency or without. */
const size = (file: string) => {
  const webp = readFileSync(`public/forge/${file}`);
  return webp.toString('latin1', 12, 16) === 'VP8X' ? [24, 27].map((at) => webp.readUIntLE(at, 3) + 1) : [26, 28].map((at) => webp.readUInt16LE(at) & 0x3fff);
};

describe('what a battle leaves on soldiers and buildings in the unit display', () => {
  it('comes with the health they lose, from nothing to all of it', () => {
    expect([1, SCARS.first, SCARS.all, 0].map(battered)).toEqual([0, 0, 1, 1]);
    const way = Array.from({ length: 21 }, (_, i) => battered(1 - i / 20));
    expect(way).toEqual([...way].sort((a, b) => a - b));
  });

  it('shows nothing on the healthy and every mark on the dying, and each mark later than those before it', () => {
    for (const late of [0, 0.5, 1]) expect([visible(0, late), visible(1, late)]).toEqual([0, 1]);
    expect(visible(0.5, 0.2)).toBe(1);
    expect(visible(0.5, 0.8)).toBe(0);
    expect(visible(0.5, 0.45)).toBeGreaterThan(visible(0.5, 0.55));
  });

  it('is there for every kind of armor and every building, and fits over its picture', () => {
    const armor: Array<[unit: SkinUnit, skin?: string]> = [...SKIN_UNITS.map((unit): [SkinUnit] => [unit]), ...Object.entries(SPECIALS).map(([skin, unit]): [SkinUnit, string] => [unit, skin])];
    const buildings = new Set([structPicture(ST.Bunker, true), ...Object.values(ST).map((type) => structPicture(type))]);
    const all: Array<[PictureName, skin?: string]> = [...armor, ...[...buildings].filter((name) => name !== 'howitzer').map((name): [PictureName] => [name])];
    expect(new Set(all.map((a) => scarsFile(...a))).size).toBe(all.length);
    expect(all.map((a) => scarsFile(...a)).filter((file) => !existsSync(`public/forge/${file}`)), 'render them: python scars.py in art/forge/units or in art/forge/buildings').toEqual([]);
    for (const a of all) {
      const [twice, height] = size(portraitFile(...a)); // a picture and its mask, and here three of that size
      expect(size(scarsFile(...a)), scarsFile(...a)).toEqual([(twice / 2) * 3, height]);
    }
    expect(scarsFile('trooper', 'ivory')).toBe(scarsFile('trooper')); // paint changes nothing about the armor below it
  });
});
