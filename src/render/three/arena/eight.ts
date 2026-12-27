import { BufferAttribute, BufferGeometry, LatheGeometry } from 'three';
import { profile, regular } from './pieces';

/** Shapes with eight sides, for the bunker. All of them are on the side that faces +z, or go round the middle. */
export const STEP = Math.PI / 4;
/** Middle of a slit: distance from the center and height. */
export const SLIT = { r: 2.46, y: 1.24, width: 1.35 };

/** Spins a profile of (distance to a flat side, y) points into one of the eight sides, the one that faces +z. */
export function slab(points: Array<[number, number]>): BufferGeometry {
  // LatheGeometry only uses x and y of its points
  const pts = points.map(([r, y]) => ({ x: r / Math.cos(STEP / 2), y })) as unknown as ConstructorParameters<typeof LatheGeometry>[0];
  const g = new LatheGeometry(pts, 1, -STEP / 2, STEP).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

/** A closed solid with the same wedge shape as a slab, from an outline of (distance, y) points. */
export function wedge(points: Array<[number, number]>): BufferGeometry {
  const g = profile(points, 2, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * p.getZ(i) * Math.tan(STEP / 2) * 0.99);
  g.computeVertexNormals();
  return g;
}

export const octagon = (flat: number) => regular(8, flat / Math.cos(STEP / 2), 0.5);

/**
 * Plates laid round the middle, one per side with a gap at each corner, from an outline of (distance to the flat side, y)
 * points that starts outside. `half` keeps only the plates on that side of x = 0.
 */
export function plates(points: Array<[number, number]>, gap: number, half = 0): BufferGeometry {
  const at: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < 8; i++) {
    const nx = Math.sin(i * STEP), nz = Math.cos(i * STEP);
    // the two plates on the middle line are cut in half with it
    const middle = i % 4 === 0;
    if (half && !middle && nx * half < 0) continue;
    const keep = half && middle ? half * nz : 0;
    const from = keep > 0 ? 0 : -1, to = keep < 0 ? 0 : 1;
    const corner = ([r, y]: [number, number], t: number) => {
      const w = t * (r * Math.tan(STEP / 2) - gap / 2);
      return [nx * r + nz * w, y, nz * r - nx * w];
    };
    for (let k = 1; k < points.length; k++) {
      const [a, b, c, d] = [corner(points[k - 1], from), corner(points[k - 1], to), corner(points[k], to), corner(points[k], from)];
      at.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  return g;
}
