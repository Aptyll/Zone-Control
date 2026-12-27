import { existsSync, readFileSync } from 'node:fs';
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { ITEMS, SKIN_UNITS, unitOf, type SkinUnit } from '../src/collection/catalog';
import { MAX_PLAYERS, UT } from '../src/config';
import { FINISHES, FINISH_ROWS, PATTERNS, finishOf, rowOf, type Finish } from '../src/render/three/forge/skins/finishes';
import { SPECIALS, skinNumber, specialOf } from '../src/render/three/forge/skins/specials';
import { UNIT_OF, Wardrobe } from '../src/render/three/forge/skins/wardrobe';
import { largeFile, portraitFile, turnFile, WIDE } from '../src/ui/portraits';

const all = Object.entries(FINISHES) as Array<[string, Finish]>;
/** Width and height of a picture with transparency. */
const size = (file: string) => [24, 27].map((at) => readFileSync(`public/forge/${file}`).readUIntLE(at, 3) + 1);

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

describe('portraits', () => {
  it('are there for every skin of the collection', () => {
    const missing = ITEMS.flatMap((i) => (i.slot.startsWith('skin.') && i.finish ? [portraitFile(unitOf(i.slot)!, i.finish)] : [])).filter((file) => !existsSync(`public/forge/${file}`));
    expect(missing, 'render them: docs/visuals/skins.md, "Portraits"').toEqual([]);
  });

  it('are wide enough for both shoulders', () => {
    const files = ITEMS.flatMap((i) => (i.slot.startsWith('skin.') ? [portraitFile(unitOf(i.slot)!, i.finish)] : []));
    for (const file of files) {
      const [width, height] = size(file);
      expect(width / 2 / height, `${file}: the picture and the mask are each half as wide again as they are high`).toBeCloseTo(WIDE);
    }
  });

  it('are there twice as large for sharp screens, in the standard look and in each armor of its own', () => {
    const units = SKIN_UNITS.filter((u) => u !== 'builder'); // is not in the opening or among the results
    const looks: Array<[SkinUnit, string?]> = [...units.map((u): [SkinUnit] => [u]), ...Object.entries(SPECIALS).map(([skin, unit]): [SkinUnit, string] => [unit, skin])];
    expect(looks.map((l) => largeFile(...l)).filter((file) => !existsSync(`public/forge/${file}`)), 'render them: python portrait.py --large in art/forge/units').toEqual([]);
    for (const l of looks) expect(size(largeFile(...l)), largeFile(...l)).toEqual(size(portraitFile(...l)).map((v) => 2 * v));
    expect(largeFile('trooper', 'ivory')).toBe(largeFile('trooper')); // the browser makes it out of that one
  });

  it('can turn their heads, also in armor of their own', () => {
    const soldiers = SKIN_UNITS.filter((u) => u !== 'howitzer');
    const armor = Object.entries(SPECIALS).filter(([, unit]) => unit !== 'howitzer');
    const maps = [...soldiers.map((u) => turnFile(u)), ...armor.map(([skin, unit]) => turnFile(unit, skin))];
    expect(new Set(maps).size).toBe(maps.length);
    expect(maps.filter((file) => !existsSync(`public/forge/${file}`)), 'make them: python turn.py in art/forge/units').toEqual([]);
    expect(turnFile('trooper', 'ivory')).toBe(turnFile('trooper'));
    expect(['', 'bombard'].map((skin) => turnFile('howitzer', skin))).toEqual([null, null]);
  });
});

describe('special skins', () => {
  const special = Object.entries(SPECIALS) as Array<[string, SkinUnit]>;

  it('have a number of their own, and only on their own unit', () => {
    const taken = new Set([0, ...FINISH_ROWS.map(rowOf)]);
    for (const [name, unit] of special) {
      const n = skinNumber(unit, name);
      expect(taken.has(n), name).toBe(false);
      taken.add(n);
      expect(specialOf(n)).toBe(name);
      for (const other of SKIN_UNITS) if (other !== unit) expect(skinNumber(other, name)).toBe(0);
    }
    expect([undefined, null, 'from a newer version'].map((name) => skinNumber('brute', name))).toEqual([0, 0, 0]);
    expect(skinNumber('brute', 'ivory')).toBe(rowOf('ivory'));
    expect([0, rowOf('ivory')].map(specialOf)).toEqual([undefined, undefined]);
  });

  /** Triangles of each level of detail in a model file. A soldier's are named lod0 to lod2, and the parts of a Howitzer end in __1 and __2 but for the finest. */
  const triangles = (file: string): number[] => {
    const glb = readFileSync(`public/forge/${file}.glb`);
    const g = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
    const levels = [0, 0, 0];
    for (const n of g.nodes) if (n.mesh !== undefined) levels[Number(/(?:lod|__)(\d)$/.exec(n.name)?.[1] ?? 0)] += g.accessors[g.meshes[n.mesh].primitives[0].indices].count / 3;
    return levels;
  };
  const folderOf = (unit: SkinUnit): string => (unit === 'howitzer' ? 'siege-tank' : 'units');
  const mapsOf = (unit: SkinUnit): string[] => (unit === 'howitzer' ? ['color', 'orm', 'normal'] : ['0_a', '0_m', '0_n', '1_a', '1_m', '1_n']);

  it('have all their files, and are not much heavier than their unit', () => {
    for (const [name, unit] of special) {
      for (const map of mapsOf(unit)) expect(existsSync(`public/forge/${folderOf(unit)}/${name}_${map}.webp`), `${name}_${map}`).toBe(true);
      const [own, usual] = [name, unit].map((file) => triangles(`${folderOf(unit)}/${file}`));
      own.forEach((n, lod) => {
        expect(n, `${name}, level of detail ${lod}`).toBeGreaterThan(0);
        expect(n / usual[lod], `${name}, level of detail ${lod}`).toBeLessThan(1.6);
      });
    }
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
    w.dress(1, { trooper: 'knight', raider: 'knight' });
    expect([w.skin(1, UT.Trooper), w.skin(1, UT.Raider)]).toEqual([skinNumber('trooper', 'knight'), 0]);
  });

  it('has room for the last player and knows every unit', () => {
    const w = new Wardrobe();
    w.dress(MAX_PLAYERS - 1, Object.fromEntries(SKIN_UNITS.map((u) => [u, 'silver'])));
    expect(Object.values(UT).filter((t) => w.skin(MAX_PLAYERS - 1, t) === rowOf('silver'))).toHaveLength(SKIN_UNITS.length);
    expect(Object.keys(UNIT_OF)).toEqual([...SKIN_UNITS]);
  });
});
