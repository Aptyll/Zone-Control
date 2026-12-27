import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { join } from './pieces';
import { ARENA } from './style';

/**
 * What a shape made in code needs to be looked at from low down and close by, as behind the main menu: round edges that
 * catch the light, corners that know where the paint is gone, and shade in the hollows. The material of the pieces does
 * the rest (`uClose` in pieces.ts). In a match a building is too small for any of it and is drawn without.
 */
const C = ARENA.building.close;
const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);

/** An edge turns more than this if it gets worn, and less than `round` if the light runs smoothly over it. */
const SHARP = cos(20), ROUND = cos(50);
/** Stands for "no worn edge on this side of the triangle". */
const FAR = 9;
/** Points closer than this are one. An odd number, so that no round one lies right between two steps. */
const STEPS = 997.3;

/**
 * Prepares a shape for a close look. Its edges get normals that turn with them while broad faces stay flat, and every
 * corner learns how far it is from the worn edges of its triangle (`aEdge`) and where it lies on its own face, sideways
 * and up (`aSheet`). Long triangles are cut up, so that shade can run out across a wall.
 */
export function refine(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position').array, tint = g.getAttribute('aTint').array;
  const corners = p.length / 3, faces = corners / 3;
  const spot = new Int32Array(corners), paint = new Int32Array(faces);
  const spots = new Map<number, number>(), paints = new Map<number, number>();
  const step = (v: number) => Math.round(v * STEPS) + 16384;
  for (let i = 0; i < corners; i++) {
    const key = (step(p[i * 3]) * 32768 + step(p[i * 3 + 1])) * 32768 + step(p[i * 3 + 2]);
    let id = spots.get(key);
    if (id === undefined) spots.set(key, (id = spots.size));
    spot[i] = id;
  }
  for (let t = 0; t < faces; t++) {
    const [red, green, blue, kind] = [0, 1, 2, 3].map((k) => Math.round(tint[t * 12 + k] * 1000));
    const key = ((red * 1009 + green) * 1009 + blue) * 9001 + kind;
    let id = paints.get(key);
    if (id === undefined) paints.set(key, (id = paints.size));
    paint[t] = id;
  }

  // the way every triangle faces, and how large it is
  const face = new Float32Array(corners), area = new Float32Array(faces);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const at = (i: number, out: Vector3) => out.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
  for (let t = 0; t < faces; t++) {
    at(t * 3, a);
    const n = at(t * 3 + 1, b).sub(a).cross(at(t * 3 + 2, c).sub(a));
    area[t] = n.length();
    n.multiplyScalar(1 / (area[t] || 1)).toArray(face, t * 3);
  }
  const facing = (s: number, t: number) => face[s * 3] * face[t * 3] + face[s * 3 + 1] * face[t * 3 + 1] + face[s * 3 + 2] * face[t * 3 + 2];

  // who lies on the other side of an edge: the triangle in the same paint that runs along it the other way
  const sides = new Map<number, number>();
  const sideKey = (from: number, to: number, t: number) => (from * spots.size + to) * paints.size + paint[t];
  const next = (i: number) => (i % 3 === 2 ? i - 2 : i + 1);
  for (let i = 0; i < corners; i++) sides.set(sideKey(spot[i], spot[next(i)], (i / 3) | 0), i);
  /** Whether the paint is gone along the edge from corner `i` to the next one: a corner that sticks out, or the end of a sheet. */
  const worn = (i: number): boolean => {
    const t = (i / 3) | 0, j = sides.get(sideKey(spot[next(i)], spot[i], t));
    if (j === undefined) return true;
    const s = (j / 3) | 0;
    if (facing(s, t) > SHARP) return false;
    const o = next(next(j));
    return at(o, a).sub(at(i, b)).dot(c.fromArray(face, t * 3)) < 0;
  };

  // every triangle at a spot, in one row after the other
  const start = new Int32Array(spots.size + 1);
  for (const s of spot) start[s + 1]++;
  for (let s = 0; s < spots.size; s++) start[s + 1] += start[s];
  const row = new Int32Array(corners), used = start.slice();
  for (let i = 0; i < corners; i++) row[used[spot[i]]++] = (i / 3) | 0;

  const names = Object.keys(g.attributes).filter((n) => n !== 'normal');
  const own = names.map((n) => g.getAttribute(n) as BufferAttribute);
  const layout = [...names.map((n, k) => [n, own[k].itemSize] as const), ['normal', 3] as const, ['aEdge', 3] as const, ['aSheet', 2] as const];
  const width = layout.reduce((sum, [, n]) => sum + n, 0), extra = width - 8;
  const out: number[] = [];
  /** Cuts a triangle at the middle of every side that is too long. Its neighbor does the same, so no gap opens. */
  const cut = (x: number[], y: number[], z: number[]): void => {
    const long = (u: number[], v: number[]) => (u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2 + (u[2] - v[2]) ** 2 > C.longest ** 2;
    const mid = (u: number[], v: number[]) => u.map((w, k) => (w + v[k]) / 2);
    const xy = long(x, y) ? mid(x, y) : null, yz = long(y, z) ? mid(y, z) : null, zx = long(z, x) ? mid(z, x) : null;
    if (xy && yz && zx) for (const t of [[x, xy, zx], [xy, y, yz], [zx, yz, z], [xy, yz, zx]]) cut(t[0], t[1], t[2]);
    else if (xy && yz) for (const t of [[x, xy, z], [xy, yz, z], [xy, y, yz]]) cut(t[0], t[1], t[2]);
    else if (yz && zx) for (const t of [[y, yz, x], [yz, zx, x], [yz, z, zx]]) cut(t[0], t[1], t[2]);
    else if (zx && xy) for (const t of [[z, zx, y], [zx, xy, y], [zx, x, xy]]) cut(t[0], t[1], t[2]);
    else if (xy) { cut(x, xy, z); cut(xy, y, z); }
    else if (yz) { cut(y, yz, x); cut(yz, z, x); }
    else if (zx) { cut(z, zx, y); cut(zx, x, y); }
    else out.push(...x, ...y, ...z);
  };
  const right = new Vector3(), up = new Vector3(), n = new Vector3();
  for (let t = 0; t < faces; t++) {
    if (!area[t]) continue;
    n.fromArray(face, t * 3);
    if (Math.abs(n.y) < 0.9) right.set(n.z, 0, -n.x).normalize();
    else right.set(1, 0, 0);
    up.crossVectors(n, right).normalize();
    const three = [0, 1, 2].map((k) => {
      const i = t * 3 + k, v: number[] = [];
      for (const q of own) for (let e = 0; e < q.itemSize; e++) v.push(q.array[i * q.itemSize + e]);
      // broad faces weigh more, so they stay flat and the narrow strip between them does all the turning
      let [nx, ny, nz] = [0, 0, 0];
      for (let r = start[spot[i]]; r < start[spot[i] + 1]; r++) {
        const s = row[r];
        if (paint[s] !== paint[t] || facing(s, t) < ROUND) continue;
        nx += face[s * 3] * area[s]; ny += face[s * 3 + 1] * area[s]; nz += face[s * 3 + 2] * area[s];
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      v.push(nx / l, ny / l, nz / l, FAR, FAR, FAR);
      at(i, a);
      v.push(a.dot(right), a.dot(up));
      return v;
    });
    for (let k = 0; k < 3; k++) {
      if (!worn(t * 3 + k)) continue;
      const i = t * 3 + k, length = at(next(i), a).distanceTo(at(i, b));
      for (let q = 0; q < 3; q++) three[q][extra + 3 + k] = q === (k + 2) % 3 ? area[t] / length : 0;
    }
    cut(three[0], three[1], three[2]);
  }

  const made = new BufferGeometry(), count = out.length / width;
  let from = 0;
  for (const [name, size] of layout) {
    const array = new Float32Array(count * size);
    for (let i = 0; i < count; i++) for (let e = 0; e < size; e++) array[i * size + e] = out[i * width + from + e];
    made.setAttribute(name, new BufferAttribute(array, size));
    from += size;
  }
  return made;
}

/** Ways from which light falls in, evenly spread over the sky. */
const MANY = 28;
const WAYS = Array.from({ length: MANY }, (_, i) => {
  const y = (i + 0.5) / MANY, turn = i * Math.PI * (3 - Math.sqrt(5)), r = Math.sqrt(1 - y * y);
  return [Math.cos(turn) * r, y, Math.sin(turn) * r] as const;
});

/**
 * How much of the light from above reaches every corner of a shape, 1 for none to 2 for all of it, as its attribute
 * `aShade`. A shape without it counts as 0 there, and is drawn as in a match. The shape is entered into a coarse grid, and
 * from every corner some straight lines run through that grid toward the sky.
 */
export function shade(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position').array, n = g.getAttribute('normal').array, count = p.length / 3;
  const cell = C.cell;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const [ox, oy, oz] = [min.x - cell, min.y - cell, min.z - cell];
  const [nx, ny, nz] = [max.x - ox, max.y - oy, max.z - oz].map((v) => Math.ceil(v / cell) + 1);
  const full = new Uint8Array(nx * ny * nz);
  const index = (x: number, y: number, z: number) => (Math.floor((y - oy) / cell) * nz + Math.floor((z - oz) / cell)) * nx + Math.floor((x - ox) / cell);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < count; i += 3) {
    a.fromArray(p, i * 3);
    b.fromArray(p, i * 3 + 3).sub(a);
    c.fromArray(p, i * 3 + 6).sub(a);
    const steps = Math.ceil(Math.max(b.length(), c.length()) / (cell * 0.7)) || 1;
    for (let u = 0; u <= steps; u++) for (let v = 0; v <= steps - u; v++) {
      const [s, t] = [u / steps, v / steps];
      full[index(a.x + b.x * s + c.x * t, a.y + b.y * s + c.y * t, a.z + b.z * s + c.z * t)] = 1;
    }
  }
  const light = new Float32Array(count), known = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const [dx, dy, dz] = [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]];
    // corners that lie close together and face the same way share the answer
    let key = Math.round((p[i * 3] - ox) * 25);
    for (const v of [(p[i * 3 + 1] - oy) * 25, (p[i * 3 + 2] - oz) * 25, dx * 3 + 4, dy * 3 + 4, dz * 3 + 4]) key = key * 256 + Math.round(v);
    let lit = known.get(key);
    if (lit === undefined) {
      const [x, y, z] = [p[i * 3] + dx * cell * 1.6, p[i * 3 + 1] + dy * cell * 1.6, p[i * 3 + 2] + dz * cell * 1.6];
      let sum = 0, all = 0;
      for (const [wx, wy, wz] of WAYS) {
        const w = dx * wx + dy * wy + dz * wz;
        if (w <= 0.05) continue;
        all += w;
        let [qx, qy, qz] = [(x - ox) / cell + wx, (y - oy) / cell + wy, (z - oz) / cell + wz];
        while (qx >= 0 && qx < nx && qz >= 0 && qz < nz && qy < ny && !(qy >= 0 && full[(Math.floor(qy) * nz + Math.floor(qz)) * nx + Math.floor(qx)])) { qx += wx; qy += wy; qz += wz; }
        if (qx < 0 || qx >= nx || qz < 0 || qz >= nz || qy >= ny) sum += w;
      }
      known.set(key, (lit = 1 + (all ? sum / all : 0)));
    }
    light[i] = lit;
  }
  return g.setAttribute('aShade', new BufferAttribute(light, 1));
}

/**
 * Adds the usual version of a shape at its end, which is only drawn into the shadow map: nobody sees in a shadow whether
 * the bolts are missing. `PieceLayer` switches between the two.
 */
export function shadowBy(g: BufferGeometry, usual: BufferGeometry): BufferGeometry {
  const from = g.getAttribute('position').count, count = usual.getAttribute('position').count;
  const plain = new BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    plain.setAttribute(name, usual.hasAttribute(name) ? usual.getAttribute(name) : new BufferAttribute(new Float32Array(count * a.itemSize), a.itemSize));
  }
  const both = join([g, plain]);
  both.userData.shadow = from;
  both.setDrawRange(0, from);
  return both;
}
