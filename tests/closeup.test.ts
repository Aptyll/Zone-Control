import { BoxGeometry, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { BUNKER_PLAN, bunkerGeometry } from '../src/render/three/arena/bunker';
import { scarClose } from '../src/render/three/arena/bunkerClose';
import { refine, shade, shadowBy } from '../src/render/three/arena/closeup';
import { KIND, join, part, scarGeometry } from '../src/render/three/arena/pieces';

const box = (g: BufferGeometry) => { g.computeBoundingBox(); const { min, max } = g.boundingBox!; return [...min.toArray(), ...max.toArray()]; };
const corners = (g: BufferGeometry) => g.getAttribute('position').count;
const corner = (g: BufferGeometry, i: number) => new Vector3().fromBufferAttribute(g.getAttribute('position'), i);
function area(g: BufferGeometry): number {
  let sum = 0;
  for (let i = 0; i < corners(g); i += 3) sum += corner(g, i + 1).sub(corner(g, i)).cross(corner(g, i + 2).sub(corner(g, i))).length() / 2;
  return sum;
}
/** How far a shape sticks out of another one's box, on any of these sides. */
const sticksOut = (a: BufferGeometry, b: BufferGeometry, sides = [0, 1, 2, 3, 4, 5]) => Math.max(...sides.map((i) => (box(a)[i] - box(b)[i]) * (i < 3 ? -1 : 1)));
const plain = (x: number, y: number, z: number, at: [number, number, number] = [0, 0, 0]) => part(new BoxGeometry(x, y, z), KIND.Plain, '#808080', at);

describe('buildings for a look from close by', () => {
  it('are as large as those of a match, whole and in pieces', () => {
    const [close, usual] = [bunkerGeometry(true), bunkerGeometry()];
    expect(sticksOut(close, usual)).toBeLessThan(0.1);
    expect(sticksOut(usual, close)).toBeLessThan(0.1);
    // toward the middle there may be more, like the passage behind the door
    for (const [name, piece] of Object.entries(BUNKER_PLAN.pieces)) expect(sticksOut(piece.make(true), piece.make(), [0, 1, 3, 4, 5]), name).toBeLessThan(0.1);
  });

  it('keep their shape when their edges are made ready for wear', () => {
    const wall = plain(3, 1, 0.2), fine = refine(wall);
    expect(box(fine)).toEqual(box(wall));
    expect(area(fine)).toBeCloseTo(area(wall), 3);
    expect(corners(fine)).toBeGreaterThan(corners(wall)); // long triangles are cut up
    const edge = fine.getAttribute('aEdge'), normal = fine.getAttribute('normal');
    for (let i = 0; i < corners(fine); i++) {
      expect(new Vector3().fromBufferAttribute(normal, i).length()).toBeCloseTo(1, 4);
      // two sides of every triangle are edges of the box, and no place in it is further from both than this
      expect(Math.min(edge.getX(i), edge.getY(i), edge.getZ(i))).toBeLessThan((3 * 1) / (3 + 1) + 0.001);
    }
  });

  it('are darker where little light gets in', () => {
    const table = shade(refine(join([plain(4, 0.1, 4), plain(1.6, 0.1, 1.6, [0, 0.5, 0])])));
    const light = table.getAttribute('aShade');
    const under: number[] = [], open: number[] = [];
    for (let i = 0; i < corners(table); i++) {
      const { x, y, z } = corner(table, i);
      // the material takes 0 for a shape that was never shaded, so even the darkest corner has to be more
      expect(light.getX(i)).toBeGreaterThanOrEqual(1);
      expect(light.getX(i)).toBeLessThanOrEqual(2);
      if (table.getAttribute('normal').getY(i) < 0.9 || y > 0.1) continue;
      (Math.hypot(x, z) < 0.5 ? under : Math.hypot(x, z) > 1.9 ? open : []).push(light.getX(i));
    }
    expect(Math.min(...open)).toBeGreaterThan(1.8);
    expect(Math.max(...under)).toBeLessThan(1.7);
  });

  it('draw themselves, and the shape of a match only into the shadow', () => {
    const usual = bunkerGeometry(), close = shade(bunkerGeometry(true)), count = corners(close);
    const both = shadowBy(close, usual);
    expect([both.drawRange.start, both.drawRange.count, both.userData.shadow]).toEqual([0, count, count]);
    expect(corners(both) - count).toBe(corners(usual));
  });

  it('have as many burnt holes as in a match, and about as large ones', () => {
    expect(BUNKER_PLAN.scarsClose!.map((s) => s.length)).toEqual(BUNKER_PLAN.scars.map((s) => s.length));
    expect(sticksOut(scarClose(), scarGeometry(), [0, 2, 3, 5])).toBeLessThan(0.1);
  });
});
