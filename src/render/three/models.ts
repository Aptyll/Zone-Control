import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, ExtrudeGeometry, OctahedronGeometry, Shape,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UT, type UnitType } from '../../config';

/**
 * Low-poly models built in code, no model files. Each unit keeps the top-down silhouette
 * of its Canvas 2D shape so what players learned still reads: circle, chevron, square,
 * kite, hexagon, plus.
 *
 * Model space: radius 1, forward is +X, up is +Y. Vertex colors are brightness multipliers
 * on the team color (above 1 lightens), so one material and one draw call cover a unit type.
 */

function part(geo: BufferGeometry, brightness: number, dx = 0, dy = 0, dz = 0): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.translate(dx, dy, dz);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3).fill(brightness);
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Extrudes a 2D outline (x forward, y sideways) upward by `height`. */
function slab(points: Array<[number, number]>, height: number): BufferGeometry {
  const shape = new Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const g = new ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('could not merge model parts');
  g.computeVertexNormals();
  return g;
}

export function unitModel(type: UnitType): BufferGeometry {
  switch (type) {
    case UT.Trooper:
      return merge([
        part(new CylinderGeometry(0.72, 1.0, 0.9, 8), 1, 0, 0.45, 0),
        part(new CylinderGeometry(0.42, 0.5, 0.45, 6), 1.35, 0, 1.12, 0),
        part(new BoxGeometry(0.95, 0.2, 0.2), 1.5, 0.7, 0.8, 0.38),
      ]);
    case UT.Raider:
      return merge([
        part(slab([[1.25, 0], [-0.85, 0.95], [-0.4, 0], [-0.85, -0.95]], 0.5), 1),
        part(slab([[0.9, 0], [-0.45, 0.42], [-0.2, 0], [-0.45, -0.42]], 0.32), 1.4, 0, 0.5, 0),
      ]);
    case UT.Brute:
      return merge([
        part(new BoxGeometry(1.84, 0.95, 1.84), 1, 0, 0.475, 0),
        part(new BoxGeometry(1.15, 0.5, 1.15), 1.3, 0, 1.2, 0),
        part(new BoxGeometry(0.5, 0.3, 1.5), 1.45, 0.75, 0.75, 0),
      ]);
    case UT.Sniper:
      return merge([
        part(slab([[1.45, 0], [0, 0.8], [-1.0, 0], [0, -0.8]], 0.6), 1),
        part(new BoxGeometry(1.7, 0.16, 0.16), 1.55, 1.0, 0.75, 0),
        part(new CylinderGeometry(0.3, 0.36, 0.3, 5), 1.3, -0.15, 0.75, 0),
      ]);
    case UT.Howitzer: {
      const hull = new CylinderGeometry(1, 1.08, 0.55, 6);
      hull.rotateY(Math.PI / 6 + Math.PI / 2);
      return merge([
        part(hull, 1, 0, 0.275, 0),
        part(new CylinderGeometry(0.5, 0.6, 0.4, 6), 1.25, -0.1, 0.75, 0),
        part(new BoxGeometry(1.7, 0.3, 0.3), 1.5, 0.85, 0.78, 0),
      ]);
    }
    case UT.Builder: {
      const a = 0.38;
      const b = 1;
      return merge([
        part(slab([[-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]], 0.6), 1),
        // bright center cap, the 2D shape's white dot
        part(new CylinderGeometry(0.26, 0.3, 0.25, 6), 4, 0, 0.72, 0),
      ]);
    }
  }
  throw new Error(`no model for unit type ${type}`);
}

/** Unit cube sitting on the ground: 1 wide, 1 deep, from y = 0 to y = 1. */
export function boxModel(): BufferGeometry {
  return part(new BoxGeometry(1, 1, 1), 1, 0, 0.5, 0);
}

/** Gem used for crystals, the watchtower light and shield tower cores. */
export function gemModel(): BufferGeometry {
  const g = part(new OctahedronGeometry(1), 1);
  g.computeVertexNormals();
  return g;
}

/** A faceted mound per rock, merged into one geometry. `pts` are outline offsets from (x, y). */
export function rocksModel(rocks: Array<{ x: number; y: number; pts: Array<[number, number]> }>, heightScale: number): BufferGeometry | null {
  if (!rocks.length) return null;
  const pos: number[] = [];
  for (const r of rocks) {
    let rad = 0;
    for (const [px, py] of r.pts) rad = Math.max(rad, Math.hypot(px, py));
    const h = rad * heightScale;
    const n = r.pts.length;
    const bottom = r.pts.map(([px, py]) => [r.x + px, 0, r.y + py]);
    const top = r.pts.map(([px, py]) => [r.x + px * 0.55 - 0.15, h, r.y + py * 0.55 - 0.25]);
    const cx = r.x - 0.15;
    const cz = r.y - 0.25;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      pos.push(...bottom[i], ...top[i], ...bottom[j], ...bottom[j], ...top[i], ...top[j]);
      pos.push(...top[i], cx, h * 1.08, cz, ...top[j]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
}
