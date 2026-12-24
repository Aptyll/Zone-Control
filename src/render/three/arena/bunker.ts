import { BoxGeometry, CylinderGeometry, LatheGeometry, PlaneGeometry, type BufferGeometry } from 'three';
import { KIND, join, part, plan, profile, regular, white } from './pieces';
import { ARENA } from './style';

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

/** Spins a profile of (distance to a flat side, y) points into an eight-sided shell. */
function shell(points: Array<[number, number]>): BufferGeometry {
  // LatheGeometry only uses x and y of its points
  const pts = points.map(([r, y]) => ({ x: r / Math.cos(STEP / 2), y })) as unknown as ConstructorParameters<typeof LatheGeometry>[0];
  const g = new LatheGeometry(pts, 8, STEP / 2, Math.PI * 2).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

const octagon = (flat: number) => regular(8, flat / Math.cos(STEP / 2), 0.5);

export function bunkerGeometry(): BufferGeometry {
  const parts = [
    part(plan(octagon(3.4), 0.16), KIND.Plain, B.trim),
    // sloped armor up to the slits, its lip, the dark channel, then the armor above
    part(shell([[3.25, 0.1], [3.18, 0.55], [2.74, 1.14]]), KIND.Plain, B.shell),
    part(shell([[2.74, 1.14], [2.64, 1.14]]), KIND.Plain, B.pale),
    part(shell([[2.64, 1.14], [2.64, 1.0], [2.3, 1.0], [2.3, 1.5]]), KIND.Plain, B.deckDark),
    part(shell([[2.3, 1.44], [2.34, 1.5], [1.9, 1.86]]), KIND.Plain, B.shell),
    // roof
    part(plan(octagon(1.98), 0.26, 0.08), KIND.Plain, B.trim, [0, 1.8, 0]),
    part(plan(octagon(1.78), 0.16), KIND.Paint, white, [0, 2.0, 0]),
    part(new PlaneGeometry(2.5, 2.5).rotateX(-Math.PI / 2), KIND.Symbol, B.icon, [0, 2.18, 0]),
  ];
  for (let i = 0; i < 8; i++) {
    // armored ribs on the corners frame each slit
    parts.push(join([
      part(profile([[1.95, 0.5], [1.95, 2.0], [2.3, 1.96], [2.95, 1.42], [3.5, 0.62], [3.66, 0.12], [3.66, 0]], 0.62, 0.07), KIND.Plain, B.shell),
      part(profile([[2.4, 1.8], [2.4, 2.06], [2.96, 1.58], [2.96, 1.3]], 0.24, 0.02), KIND.Plain, B.trim),
    ]).rotateY((i + 0.5) * STEP));
    if (i === 0) continue;
    // the light inside, one switch per slit
    const lamp = [
      new PlaneGeometry(SLIT.width, 0.3).rotateX(-Math.PI / 2).translate(0, 1.02, 2.47),
      new PlaneGeometry(SLIT.width, 0.4).translate(0, 1.22, 2.32),
    ];
    for (const g of lamp) {
      const uv = g.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setXY(k, i, 0);
      parts.push(part(g, KIND.Slit).rotateY(i * STEP));
    }
  }
  // the gatehouse
  parts.push(
    part(profile([[1.6, 0.1], [1.6, 1.84], [2.5, 1.84], [3.42, 1.56], [3.42, 0.1]], 2.0, 0.07), KIND.Plain, B.shell),
    part(profile([[2.1, 1.8], [2.1, 1.92], [2.52, 1.92], [3.3, 1.68], [3.3, 1.55]], 0.95, 0.03), KIND.Plain, B.trim),
    part(new PlaneGeometry(1.45, 1.36), KIND.Plain, B.deckDark, [0, 0.76, 3.51]),
    part(new BoxGeometry(1.45, 0.07, 0.08), KIND.Light, '#c4cede', [0, 1.45, 3.5]),
  );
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
