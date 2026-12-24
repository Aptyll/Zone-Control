import { BoxGeometry, LatheGeometry, PlaneGeometry, type BufferGeometry } from 'three';
import { KIND, join, part, plan, plate, profile, regular, white } from './pieces';
import { ARENA } from './style';

/**
 * Three candidate bunkers, waiting for Noah's pick (2026-12-24). Open the game with `?bunker=pillbox`,
 * `?bunker=courtyard` or `?bunker=towers` to play with one. Without it the game keeps the hangar.
 * Each one has a door, and firing spots where the soldiers inside are drawn (`garrison.ts`).
 *
 * Sizes are for a 6 by 6 footprint, centered, with +z toward the camera. A soldier is about 1.4 tall here.
 */
export interface BunkerDesign {
  name: string;
  geometry(): BufferGeometry;
  /** Real edges of the model from its center, for walking round it. */
  outline: { side: number; front: number; back: number };
  /** Height health bars sit above. */
  roof: number;
  /** Height soldiers stand at. */
  stand: number;
  /** How far under the floor a new unit starts when no roof hides it. */
  lift: number;
  /** Firing spots in the order they fill up: (x, z). */
  posts: ReadonlyArray<readonly [number, number]>;
  /** Point on the walkway in a direction, when soldiers can walk from spot to spot. Without it each keeps its spot. */
  walkway?(angle: number): [number, number];
}

const B = ARENA.building;
const WALK = B.walkway;
const EIGHTH = Math.PI / 8;
const at = (r: number, deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];

/** Spins a profile of (radius, y) points into a flat-sided ring. Leaves the side facing the camera open when `open`. */
function ring(points: Array<[number, number]>, sides: number, open: boolean): BufferGeometry {
  const step = (Math.PI * 2) / sides;
  // LatheGeometry only uses x and y of its points
  const pts = points.map(([x, y]) => ({ x, y })) as unknown as ConstructorParameters<typeof LatheGeometry>[0];
  const g = new LatheGeometry(pts, open ? sides - 1 : sides, step / 2, open ? Math.PI * 2 - step : Math.PI * 2).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

/** A light that fills from its far end to its near end as the next unit gets ready. */
function meter(w: number, length: number): BufferGeometry {
  const g = new BoxGeometry(w, 0.05, length);
  const uv = g.getAttribute('uv');
  const p = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 - p.getZ(i) / length, 0);
  return g;
}

/** Roof plate in team paint with the unit's symbol. `paint` is a floor plan. */
function roofPlate(paint: number[][], y: number, symbol: number, z = 0): BufferGeometry[] {
  return [
    part(plan(paint, 0.16), KIND.Paint, white, [0, y, 0]),
    part(new PlaneGeometry(symbol, symbol).rotateX(-Math.PI / 2), KIND.Symbol, B.icon, [0, y + 0.18, z]),
  ];
}

/** Two door posts with the next-unit lights on their sloped faces, a dark opening and a lit edge over it. */
function door(z: number, half: number, height: number, depth: number): BufferGeometry[] {
  const parts = [
    part(new PlaneGeometry(half * 2, height), KIND.Plain, B.deckDark, [0, height / 2, z + 0.02]),
    part(new BoxGeometry(half * 2, 0.06, 0.06), KIND.Light, '#c4cede', [0, height, z + 0.05]),
  ];
  for (const s of [-1, 1]) {
    const x = s * (half + 0.24);
    parts.push(part(profile([[z - 0.3, 0], [z - 0.3, height + 0.12], [z + 0.12, height + 0.12], [z + depth, 0.55], [z + depth, 0]], 0.46, 0.05), KIND.Plain, B.shell, [x, 0, 0]));
    const rise = height + 0.12 - 0.55;
    const run = depth - 0.12;
    parts.push(part(meter(0.15, Math.hypot(rise, run) * 0.78).rotateX(Math.atan2(rise, run)), KIND.Meter, white, [x, 0.55 + rise / 2 + 0.03, z + 0.12 + run / 2 + 0.03]));
  }
  return parts;
}

/** A low armored fort. A roof covers the middle and soldiers shoot over the wall from the gap around it. */
const pillbox: BunkerDesign = {
  name: 'Pillbox',
  outline: { side: 3.35, front: 3.5, back: 3.35 },
  roof: 2.6,
  stand: 0.95,
  lift: 0,
  posts: [45, 135, 0, 180, 225, 315, 270].map((a) => at(2.38, a)),
  walkway: (a) => [Math.cos(a) * 2.38, Math.sin(a) * 2.38],
  geometry() {
    const parts = [
      part(plan(regular(8, 3.62, 0.5), 0.16), KIND.Plain, B.trim),
      // sloped armor, sill, walkway
      part(ring([[3.5, 0.1], [3.42, 0.45], [3.12, 1.22]], 8, true), KIND.Plain, B.shell),
      part(ring([[3.12, 1.22], [2.84, 1.22], [2.84, 0.95]], 8, true), KIND.Plain, B.pale),
      part(ring([[2.84, 0.95], [1.5, 0.95]], 8, true), KIND.Plain, WALK),
      // the block under the roof
      part(ring([[1.72, 0.1], [1.72, 1.95]], 8, false), KIND.Plain, B.trim),
      part(plan(regular(8, 2.02, 0.5), 0.34, 0.09), KIND.Plain, B.trim, [0, 1.85, 0]),
      ...roofPlate(regular(8, 1.84, 0.5), 2.14, 2.5),
    ];
    // armor blocks between the firing gaps
    for (let i = 0; i < 8; i++) {
      const a = EIGHTH + (i * Math.PI) / 4;
      if (i === 0 || i === 7) continue; // the door posts stand here
      const block = join([
        part(profile([[2.72, 0.95], [2.72, 1.72], [3.0, 1.72], [3.42, 1.05], [3.6, 0.2], [2.9, 0.2]], 0.62, 0.05), KIND.Plain, B.shell),
        part(new BoxGeometry(0.34, 0.05, 0.16), KIND.TeamLight, white, [0, 1.74, 2.88]),
      ]);
      parts.push(block.rotateY(a));
    }
    parts.push(part(new PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2), KIND.Plain, B.trim, [0, 0.17, 2.6]));
    parts.push(...door(1.95, 0.85, 1.75, 1.45));
    return join(parts);
  },
};

/** An open fort. No roof: soldiers stand on a walkway behind the wall, and new units come up through the painted pad. */
const courtyard: BunkerDesign = {
  name: 'Courtyard',
  outline: { side: 3.4, front: 3.5, back: 3.4 },
  roof: 2.0,
  stand: 0.85,
  lift: 1.7,
  posts: [[-2.3, 2.3], [2.3, 2.3], [2.3, -2.3], [-2.3, -2.3], [-2.3, 0], [2.3, 0], [0, -2.3]],
  walkway(a) {
    const k = 2.3 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    return [Math.cos(a) * k, Math.sin(a) * k];
  },
  geometry() {
    const parts = [
      part(plan(plate(3.42, -3.42, 3.42, 0.5), 0.16), KIND.Plain, B.trim),
      // sunken pad the units come up through
      part(new PlaneGeometry(3.5, 3.5).rotateX(-Math.PI / 2), KIND.Plain, B.deckDark, [0, 0.17, 0]),
      ...roofPlate(plate(1.5, -1.5, 1.5, 0.35), 0.1, 2.35),
    ];
    const wall = (width: number) => join([
      part(profile([[1.72, 0.1], [1.72, 0.85], [2.8, 0.85], [2.8, 0.2]], width, 0.01), KIND.Plain, WALK),
      part(profile([[2.76, 0.1], [2.76, 1.1], [3.02, 1.1], [3.26, 0.4], [3.26, 0.1]], width, 0.03), KIND.Plain, B.shell),
    ]);
    for (const turn of [Math.PI / 2, Math.PI, -Math.PI / 2]) {
      parts.push(wall(3.5).rotateY(turn));
      parts.push(part(new BoxGeometry(3.5, 0.04, 0.07), KIND.TeamLight, '#b8b8b8', [0, 0.87, 1.76]).rotateY(turn));
      // raised armor between the firing gaps
      for (const x of [-0.95, 0.95]) {
        parts.push(join([
          part(profile([[2.72, 0.8], [2.72, 1.55], [3.02, 1.55], [3.36, 0.6], [3.36, 0.15]], 0.72, 0.05), KIND.Plain, B.shell, [x, 0, 0]),
          part(new BoxGeometry(0.42, 0.05, 0.14), KIND.TeamLight, white, [x, 1.57, 2.86]),
        ]).rotateY(turn));
      }
    }
    for (const s of [-1, 1]) {
      parts.push(wall(0.5).translate(s * 1.5, 0, 0));
      for (const z of [-1, 1]) {
        // corner floor, with a low L-shaped wall
        parts.push(part(new BoxGeometry(1.12, 0.7, 1.12), KIND.Plain, WALK, [s * 2.26, 0.5, z * 2.26]));
        const corner = [[1.74, 3.28], [2.9, 3.28], [3.28, 2.9], [3.28, 1.74], [2.8, 1.74], [2.8, 2.6], [2.6, 2.8], [1.74, 2.8]].map(([x, y]) => [s * x, z * y]);
        if (s * z < 0) corner.reverse();
        parts.push(part(plan(corner, 1.0, 0.05), KIND.Plain, B.shell, [0, 0.1, 0]));
        const cap = [[2.0, 3.2], [2.86, 3.2], [3.2, 2.86], [3.2, 2.0], [2.9, 2.0], [2.9, 2.68], [2.68, 2.9], [2.0, 2.9]].map(([x, y]) => [s * x, z * y]);
        if (s * z < 0) cap.reverse();
        parts.push(part(plan(cap, 0.1, 0.03), KIND.Paint, white, [0, 1.1, 0]));
      }
      // gate posts
      parts.push(part(profile([[1.65, 0.1], [1.65, 1.3], [1.95, 1.7], [2.75, 1.7], [3.4, 0.55], [3.4, 0]], 0.5, 0.06), KIND.Plain, B.shell, [s * 1.18, 0, 0]));
      const rise = 1.15;
      const run = 0.65;
      parts.push(part(meter(0.15, 1.05).rotateX(Math.atan2(rise, run)), KIND.Meter, white, [s * 1.18, 1.16, 3.11]));
      parts.push(part(new BoxGeometry(0.07, 0.05, 1.7), KIND.Light, '#c4cede', [s * 0.88, 0.2, 2.5]));
    }
    return join(parts);
  },
};

/** Four round gun nests around a small keep. One soldier per nest, so the four places inside can be counted at a glance. */
const NEST = 2.25;
const towers: BunkerDesign = {
  name: 'Four Towers',
  outline: { side: 3.5, front: 3.5, back: 3.5 },
  roof: 2.9,
  stand: 1.15,
  lift: 0,
  posts: [[-NEST, NEST], [NEST, NEST], [NEST, -NEST], [-NEST, -NEST]],
  geometry() {
    const parts = [
      part(plan(plate(1.75, -2.6, 2.2, 0.4), 0.16), KIND.Plain, B.trim),
      part(plan(plate(1.62, -1.75, 1.35, 0.4), 2.0, 0.09), KIND.Plain, B.shell, [0, 0.1, 0]),
      part(plan(plate(1.72, -1.85, 1.42, 0.45), 0.26, 0.08), KIND.Plain, B.trim, [0, 2.0, 0]),
      ...roofPlate(plate(1.52, -1.65, 1.22, 0.38), 2.2, 2.5, -0.21),
      ...door(1.4, 0.72, 1.55, 0.75),
    ];
    for (const s of [-1, 1]) {
      parts.push(part(profile([[1.85, 0.1], [1.95, 1.0], [2.3, 1.0], [2.5, 0.1]], 2.6, 0.05), KIND.Plain, B.shell).rotateY((s * Math.PI) / 2));
      for (const z of [-1, 1]) {
        const nest = [
          part(plan(regular(8, 1.42, 0.5), 0.16), KIND.Plain, B.trim),
          part(ring([[1.22, 0.1], [1.04, 0.75], [1.3, 1.25]], 8, false), KIND.Plain, B.shell),
          part(ring([[1.3, 1.25], [1.04, 1.25], [1.04, 1.15], [0, 1.15]], 8, false), KIND.Plain, WALK),
        ];
        // armor plates with firing gaps between them
        for (let i = 0; i < 4; i++) {
          const plateAt = (w: number, r0: number, r1: number, h: number, y: number, kind: number, color: string) =>
            part(plan([[-w - 0.1, r1], [w + 0.1, r1], [w, r0], [-w, r0]], h, 0.04), kind, color, [0, y, 0]).rotateY(Math.PI / 4 + (i * Math.PI) / 2);
          nest.push(plateAt(0.44, 1.0, 1.36, 0.6, 1.0, KIND.Plain, B.shell), plateAt(0.36, 1.07, 1.29, 0.1, 1.56, KIND.Paint, white));
        }
        parts.push(join(nest).translate(s * NEST, 0, z * NEST));
      }
    }
    parts.push(part(profile([[1.85, 0.1], [1.95, 1.0], [2.3, 1.0], [2.5, 0.1]], 2.6, 0.05), KIND.Plain, B.shell).rotateY(Math.PI));
    return join(parts);
  },
};

const DESIGNS: Record<string, BunkerDesign> = { pillbox, courtyard, towers };

/** The candidate asked for in the address, or null for the game's own hangar. */
export const BUNKER: BunkerDesign | null =
  (typeof location !== 'undefined' && DESIGNS[new URLSearchParams(location.search).get('bunker') ?? '']) || null;
