import { BoxGeometry, CylinderGeometry, LatheGeometry, PlaneGeometry, type BufferGeometry } from 'three';
import { KIND, join, part, plan, profile, regular, white } from './pieces';
import { flip, type Blueprint } from './blueprint';
import { ARENA } from './style';
import { rnd } from '../combat/kit';

/**
 * The bunker: a closed, eight-sided pillbox (Noah's pick, 2026-12-24). Soldiers go in through the door that
 * faces the camera and shoot out of slits in the armor, so from outside you see gun barrels, muzzle fire and
 * lit slits, never the soldiers. The camera tilt hides a door that faces away, so every door faces the camera.
 *
 * Sizes are for a 6 by 6 footprint, centered, with +z toward the camera. A soldier is about 1.4 tall here.
 */
export const BUNKER = { half: 3, side: 3.45, front: 3.55, back: 3.45, roof: 2.4 };

const B = ARENA.building;
const STEP = Math.PI / 4;
/** Middle of a slit: distance from the center and height. */
const SLIT = { r: 2.46, y: 1.24, width: 1.35 };

/** Slits are on every side but the door's, numbered 1 to 7 from the door toward +x. This is the direction one faces, as an angle in the simulation's (x, y). */
export const slitAngle = (slit: number): number => Math.PI / 2 - slit * STEP;

/** Gun ports, two per slit, in the order they fill up: every slit gets one first, starting with the ones the camera sees best. */
export const PORTS: ReadonlyArray<{ slit: number; side: number }> = [-1, 1].flatMap((side) => [1, 7, 3, 5, 2, 6, 4].map((slit) => ({ slit, side })));

/** Where a gun sticks out of its port: (x, z) from the center and the height, on a bunker of the modeled size. */
export function portAt(port: number): [x: number, z: number, y: number] {
  const { slit, side } = PORTS[port];
  const a = slitAngle(slit);
  const off = side * SLIT.width * 0.24;
  return [Math.cos(a) * SLIT.r - Math.sin(a) * off, Math.sin(a) * SLIT.r + Math.cos(a) * off, SLIT.y];
}

/** Spins a profile of (distance to a flat side, y) points into one of the eight sides, the one that faces +z. */
function slab(points: Array<[number, number]>): BufferGeometry {
  // LatheGeometry only uses x and y of its points
  const pts = points.map(([r, y]) => ({ x: r / Math.cos(STEP / 2), y })) as unknown as ConstructorParameters<typeof LatheGeometry>[0];
  const g = new LatheGeometry(pts, 1, -STEP / 2, STEP).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

/** A closed solid with the same wedge shape as a slab, from an outline of (distance, y) points. */
function wedge(points: Array<[number, number]>): BufferGeometry {
  const g = profile(points, 2, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * p.getZ(i) * Math.tan(STEP / 2) * 0.99);
  g.computeVertexNormals();
  return g;
}

const octagon = (flat: number) => regular(8, flat / Math.cos(STEP / 2), 0.5);

/** Sloped armor up to the slit, its lip, the dark channel, then the armor above. */
const armor = (): BufferGeometry[] => [
  part(slab([[3.25, 0.1], [3.18, 0.55], [2.74, 1.14]]), KIND.Plain, B.shell),
  part(slab([[2.74, 1.14], [2.64, 1.14]]), KIND.Plain, B.pale),
  part(slab([[2.64, 1.14], [2.64, 1.0], [2.3, 1.0], [2.3, 1.5]]), KIND.Plain, B.deckDark),
  part(slab([[2.3, 1.44], [2.34, 1.5], [1.9, 1.86]]), KIND.Plain, B.shell),
];

/** The light inside a slit, with its own switch. */
const lamp = (slit: number): BufferGeometry[] => [
  new PlaneGeometry(SLIT.width, 0.3).rotateX(-Math.PI / 2).translate(0, 1.02, 2.47),
  new PlaneGeometry(SLIT.width, 0.4).translate(0, 1.22, 2.32),
].map((g) => {
  const uv = g.getAttribute('uv');
  for (let k = 0; k < uv.count; k++) uv.setXY(k, slit, 0);
  return part(g, KIND.Slit);
});

const base = () => part(plan(octagon(3.4), 0.16), KIND.Plain, B.trim);

/** An armored rib. One stands on each corner, so they frame the slits. */
const rib = () => join([
  part(profile([[1.95, 0.5], [1.95, 2.0], [2.3, 1.96], [2.95, 1.42], [3.5, 0.62], [3.66, 0.12], [3.66, 0]], 0.62, 0.07), KIND.Plain, B.shell),
  part(profile([[2.4, 1.8], [2.4, 2.06], [2.96, 1.58], [2.96, 1.3]], 0.24, 0.02), KIND.Plain, B.trim),
]);

/** One half of the roof with its half of the unit symbol: -1 is the left one. */
function roofHalf(side: number): BufferGeometry {
  const half = (flat: number) => octagon(flat).map(([x, z]) => [side * Math.max(0, x * side), z]);
  const icon = new PlaneGeometry(1.25, 2.5).rotateX(-Math.PI / 2);
  const uv = icon.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) / 2 + (side > 0 ? 0.5 : 0));
  return join([
    part(plan(half(1.98), 0.26, 0), KIND.Plain, B.trim, [0, 1.8, 0]),
    part(plan(half(1.78), 0.16, 0), KIND.Paint, white, [0, 2.0, 0]),
    part(icon, KIND.Symbol, B.icon, [side * 0.625, 2.18, 0]),
  ]);
}

function gatehouse(): BufferGeometry {
  const parts = [
    part(profile([[1.6, 0.1], [1.6, 1.84], [2.5, 1.84], [3.42, 1.56], [3.42, 0.1]], 2.0, 0.07), KIND.Plain, B.shell),
    part(profile([[2.1, 1.8], [2.1, 1.92], [2.52, 1.92], [3.3, 1.68], [3.3, 1.55]], 0.95, 0.03), KIND.Plain, B.trim),
    part(new PlaneGeometry(1.45, 1.36), KIND.Plain, B.deckDark, [0, 0.76, 3.51]),
    part(new BoxGeometry(1.45, 0.07, 0.08), KIND.Light, '#c4cede', [0, 1.45, 3.5]),
  ];
  for (const s of [-1, 1]) {
    // these fill up until the next unit is ready
    const strip = new BoxGeometry(0.15, 0.05, 1.15);
    const uv = strip.getAttribute('uv');
    const p = strip.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 - p.getZ(i) / 1.15, 0);
    parts.push(part(strip.rotateX(Math.atan2(0.28, 0.92)), KIND.Meter, white, [s * 0.74, 1.8, 2.92]));
  }
  return join(parts);
}

/** The whole bunker as one mesh. */
export function bunkerGeometry(): BufferGeometry {
  const parts = [
    base(),
    part(plan(octagon(1.98), 0.26, 0.08), KIND.Plain, B.trim, [0, 1.8, 0]),
    part(plan(octagon(1.78), 0.16), KIND.Paint, white, [0, 2.0, 0]),
    part(new PlaneGeometry(2.5, 2.5).rotateX(-Math.PI / 2), KIND.Symbol, B.icon, [0, 2.18, 0]),
    gatehouse(),
  ];
  for (let i = 0; i < 8; i++) {
    parts.push(rib().rotateY((i + 0.5) * STEP), join(armor()).rotateY(i * STEP));
    if (i) parts.push(join(lamp(i)).rotateY(i * STEP));
  }
  return join(parts);
}

/**
 * The same bunker in loose pieces, for putting it together and taking it apart. A piece is modeled around its `pivot`,
 * the point it turns on, which is (0, y, distance from the center) on the side that faces +z.
 */
const PIECES = {
  /** The foundation, with a deck and a lit edge that the walls of a finished bunker cover. */
  base: {
    pivot: [0, 0, 0],
    make: () => join([
      base(),
      part(plan(octagon(3.12), 0.03, 0.005), KIND.TeamLight, '#9a9a9a', [0, 0.15, 0]),
      part(plan(octagon(3.04), 0.04, 0.005), KIND.Plain, B.shell, [0, 0.15, 0]),
      part(plan(octagon(2.3), 0.04, 0.005), KIND.Plain, B.trim, [0, 0.16, 0]),
    ]),
  },
  /** Lift machinery on the floor. A finished bunker hides it. */
  core: {
    pivot: [0, 0, 0],
    make: () => join([
      part(plan(octagon(1.3), 0.5, 0.06), KIND.Plain, B.shell, [0, 0.14, 0]),
      part(plan(octagon(0.95), 0.12, 0.03), KIND.TeamLight, white, [0, 0.6, 0]),
      part(plan(octagon(0.72), 0.5, 0.06), KIND.Plain, B.trim, [0, 0.6, 0]),
    ]),
  },
  side: {
    pivot: [0, 0.1, 3.25],
    make: () => join([
      ...armor(), ...lamp(1),
      part(wedge([[3.23, 0.1], [3.16, 0.54], [2.73, 1.12], [2.65, 1.12], [2.65, 0.98], [2.28, 0.98], [2.28, 0.1]]), KIND.Plain, B.trim),
      part(wedge([[2.29, 1.45], [2.31, 1.49], [1.89, 1.84], [1.89, 1.45]]), KIND.Plain, B.trim),
      part(wedge([[2.29, 0.9], [2.29, 1.5], [2.2, 1.5], [2.2, 0.9]]), KIND.Plain, B.trim),
    ]),
  },
  rib: { pivot: [0, 0.8, 2.8], make: rib },
  gate: { pivot: [0, 0.1, 2.6], make: () => join([...armor(), gatehouse()]) },
  roofLeft: { pivot: [0, 1.8, 0], make: () => roofHalf(-1) },
  roofRight: { pivot: [0, 1.8, 0], make: () => roofHalf(1) },
} as const;

/** The bunker as the damage and construction drawing sees it. */
export const BUNKER_PLAN: Blueprint = {
  half: BUNKER.half,
  roof: BUNKER.roof,
  pieces: PIECES,
  // floor, machinery, ribs in opposite pairs, armor between them, gate, roof
  order: [
    { name: 'base', lands: 0 },
    { name: 'core', lands: 0.07 },
    ...[3, 7, 1, 5, 2, 6, 0, 4].map((i, k) => ({ name: 'rib', yaw: (i + 0.5) * STEP, lands: 0.13 + k * 0.045 })),
    ...[4, 3, 5, 2, 6, 1, 7].map((i, k) => ({ name: 'side', yaw: i * STEP, lands: 0.5 + k * 0.05 })),
    { name: 'gate', lands: 0.87 },
    { name: 'roofLeft', lands: 0.98, slides: -1 },
    { name: 'roofRight', lands: 0.98, slides: 1 },
  ],
  vents: [[-1.5, 1.95, -1.3], [1.75, 1.75, -0.9]],
  fires: [[-2.15, 1.05, 2.0], [-1.3, 2.2, -0.9], [2.15, 1.05, 2.0], [1.4, 2.2, -0.6]],
  scars: [
    [[2.6, 2.98, 0.86, 0.93, 0.5], [5.3, 1.72, 2.17, 0, 0.4]],
    [[6.9, 2.98, 0.86, 0.93, 0.62], [1.3, 2.98, 0.86, 0.93, 0.55], [2.7, 1.66, 2.17, 0, 0.42], [0.7, 1.7, 2.17, 0, 0.34], [4.2, 2.1, 1.72, 0.7, 0.4]],
  ],
  drop: ({ name }, i) => {
    switch (name) {
      case 'side':
        // walls lean in already, so most slide into the middle; the blast throws a few onto their face
        return i % 3 === 1
          ? { to: [rnd(-0.5, 0.5), 0.05, rnd(0.2, 1.1)], turn: [rnd(2.05, 2.25), rnd(-0.6, 0.6), rnd(-0.15, 0.15)] }
          : { to: [rnd(-0.4, 0.4), rnd(-0.35, -0.1), rnd(-1.0, 0)], turn: [rnd(-1.25, -0.55), rnd(-0.6, 0.6), rnd(-0.35, 0.35)] };
      case 'rib': {
        const far = i % 2 === 0;
        return {
          to: [rnd(-0.9, 0.9), far ? -0.5 : -0.75, far ? rnd(0.7, 2.4) : rnd(-1.5, -0.4)],
          turn: [rnd(-0.35, 0.35), rnd(-1.4, 1.4), flip() * rnd(1.2, 1.7)], hop: far ? rnd(1, 2.4) : 0.3,
        };
      }
      case 'gate':
        return { to: [rnd(-0.2, 0.2), -1.05, 0.2], turn: [rnd(0.15, 0.3), rnd(-0.15, 0.15), flip() * rnd(0.16, 0.3)], delay: 0.2 };
      // one half of the roof breaks through the middle, the other slides off over the wall
      case 'roofLeft':
        return { to: [rnd(-0.2, 0.1), -1.35, rnd(-0.6, -0.2)], turn: [rnd(-0.35, -0.2), rnd(0.3, 0.6), rnd(-0.5, -0.32)], hop: 0.5, time: 0.7 };
      case 'roofRight':
        return { to: [rnd(1.2, 1.7), -1.4, rnd(0.2, 0.8)], turn: [rnd(0, 0.15), rnd(-0.9, -0.5), rnd(-0.3, -0.18)], hop: 1.5, time: 0.9 };
      case 'core':
        return { to: [0, -0.6, 0], turn: [0.15, 0, 0.12] };
      default:
        return { to: [0, 0, 0], turn: [0, 0, 0] };
    }
  },
};

/** A gun sticking out of a slit, pointing along +x from the port. */
export function barrelGeometry(): BufferGeometry {
  const bar = (r: number, from: number, to: number) => new CylinderGeometry(r, r, to - from, 8).rotateZ(Math.PI / 2).translate((from + to) / 2, 0, 0);
  return join([
    part(bar(0.09, -0.7, 0.72), KIND.Plain, B.pale),
    part(bar(0.135, 0.45, 0.8), KIND.Plain, B.trim),
  ]);
}
/** Length of the gun in front of its port. */
export const BARREL = 0.8;

/** What an elite bunker adds: a lit edge round the roof and team-painted plates on its ribs. */
export function eliteGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    parts.push(part(new BoxGeometry(1.58, 0.09, 0.12), KIND.TeamLight, white, [0, 2.12, 1.89]).rotateY(i * STEP));
    parts.push(join([
      part(profile([[2.42, 1.9], [2.42, 2.14], [3.05, 1.62], [3.68, 0.7], [3.5, 0.6], [2.95, 1.4]], 0.44, 0.04), KIND.Paint),
      part(new BoxGeometry(0.2, 0.06, 0.2), KIND.TeamLight, white, [0, 2.12, 2.36]),
    ]).rotateY((i + 0.5) * STEP));
  }
  return join(parts);
}

/** A retired bunker: door and slits are shut. */
export function shutterGeometry(): BufferGeometry {
  const parts = [part(new BoxGeometry(1.45, 1.36, 0.08), KIND.Plain, B.shell, [0, 0.78, 3.54])];
  for (const y of [0.45, 0.8, 1.15]) parts.push(part(new BoxGeometry(1.45, 0.07, 0.06), KIND.Plain, B.trim, [0, y, 3.59]));
  const slope = Math.atan2(0.36, 0.4);
  for (let i = 1; i < 8; i++) parts.push(part(new BoxGeometry(1.7, 0.08, 0.56).rotateX(slope), KIND.Plain, B.shell, [0, 1.34, 2.52]).rotateY(i * STEP));
  return join(parts);
}
