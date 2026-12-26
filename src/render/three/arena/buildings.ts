import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, LatheGeometry, SphereGeometry } from 'three';
import { ST } from '../../../config';
import { STAR } from '../../symbols';
import { rnd } from '../combat/kit';
import { flip, tumble, type Blueprint, type Drop } from './blueprint';
import { BUNKER_PLAN } from './bunker';
import { KIND, LIFT_DEPTH, gantryGeometry, gunHullGeometry, gunSiteGeometry, join, part, plan, plate, profile } from './pieces';
import { ARENA } from './style';

/**
 * The buildings beside the bunker, in the same armor: dark sloped walls, ribs on the corners, one large area of team
 * paint on top. From above each has its own outline and one thing nobody else has: the depot its three containers, the
 * sensor tower its big dish, the shield tower its dome in four claws, the turret its twin guns, the watchtower its star.
 * +z is toward the camera.
 */
const B = ARENA.building;
const QUARTER = Math.PI / 2;
const shell = (g: BufferGeometry) => part(g, KIND.Plain, B.shell);
const trim = (g: BufferGeometry) => part(g, KIND.Plain, B.trim);
const pale = (g: BufferGeometry) => part(g, KIND.Plain, B.pale);
const dark = (g: BufferGeometry) => part(g, KIND.Plain, B.deckDark);
const paint = (g: BufferGeometry) => part(g, KIND.Paint);
const box = (x: number, y: number, z: number, at: [number, number, number] = [0, 0, 0]) => new BoxGeometry(x, y, z).translate(...at);
/** An eight-sided drum with flat faces toward the camera and the sides. */
const drum = (top: number, bottom: number, height: number, y: number) => {
  const g = new CylinderGeometry(top, bottom, height, 8, 1).rotateY(Math.PI / 8).translate(0, y + height / 2, 0).toNonIndexed();
  g.computeVertexNormals();
  return g;
};
const still: Drop = { to: [0, 0, 0], turn: [0, 0, 0] };

// ------------------------------------------------------------------ supply depot

/** Cargo containers standing free on a low deck: half width, half length, and the heights of their floor and roof. */
const CAN = { wide: 0.5, long: 1.5, from: 0.34, to: 1.46, apart: 1.3 };

/** Two doors with a gap between them and their locking bars, on the end of a container that faces +z. */
const doors = () => {
  const mid = (CAN.from + CAN.to) / 2, tall = CAN.to - CAN.from;
  return [
    trim(box(2 * CAN.wide - 0.1, tall - 0.14, 0.05, [0, mid, CAN.long])),
    ...[-1, 1].flatMap((s) => [
      paint(box(CAN.wide - 0.12, tall - 0.24, 0.06, [s * (CAN.wide / 2 - 0.02), mid, CAN.long + 0.02])),
      pale(box(0.05, tall - 0.16, 0.05, [s * 0.15, mid, CAN.long + 0.07])),
    ]),
  ];
};

/**
 * A stack of goods, not a fort: no walls, no slits, nothing that looks like armor. Fresh test players took the first
 * version, containers behind sloped walls with dark hatches, for a bunker.
 */
const DEPOT: Blueprint = {
  half: 2,
  roof: 1.95,
  pieces: {
    base: {
      pivot: [0, 0, 0],
      make: () => join([trim(plan(plate(2.1, -2.0, 2.0, 0.22), 0.16)), shell(plan(plate(2.0, -1.9, 1.9, 0.2), 0.2, 0.04).translate(0, 0.08, 0))]),
    },
    // a clamp on the deck that holds the outer containers
    post: {
      pivot: [0, 0.3, 1.98],
      make: () => join([shell(profile([[1.62, 0.1], [1.62, 0.52], [1.74, 0.52], [1.98, 0.28], [1.98, 0.1]], 0.5, 0.03))]),
    },
    can: {
      pivot: [0, (CAN.from + CAN.to) / 2, 0],
      make: () => join([
        paint(plan(plate(CAN.wide, -CAN.long, CAN.long, 0.05), CAN.to - CAN.from, 0.04).translate(0, CAN.from, 0)),
        // the frame at both ends, feet, and the ribs of its sheet metal
        ...[-1, 1].map((s) => trim(box(2 * CAN.wide + 0.12, CAN.to - CAN.from + 0.14, 0.15, [0, (CAN.from + CAN.to) / 2, s * (CAN.long - 0.08)]))),
        ...[-1, 1].map((s) => trim(box(2 * CAN.wide - 0.16, 0.12, 0.3, [0, CAN.from - 0.04, s * 1.15]))),
        // ribs on the long sides only: with a ribbed roof it looked like the cells of a battery
        ...Array.from({ length: 11 }, (_, i) => (i - 5) * 0.225).map((z) => paint(box(2 * CAN.wide + 0.07, CAN.to - CAN.from - 0.2, 0.11, [0, (CAN.from + CAN.to) / 2, z]))),
        // rails along the edges of the roof, and corner castings to lift it by
        ...[-1, 1].map((s) => trim(box(0.07, 0.07, 2 * CAN.long - 0.3, [s * (CAN.wide - 0.02), CAN.to, 0]))),
        ...[-1, 1].flatMap((s) => [-1, 1].map((e) => pale(box(0.17, 0.1, 0.17, [s * (CAN.wide - 0.02), CAN.to + 0.05, e * (CAN.long - 0.08)])))),
        ...doors(),
      ]),
    },
    // a loose crate with straps on top of the middle one: different sizes say "goods", three equal blocks said "battery"
    crate: {
      pivot: [0, CAN.to + 0.28, 0.35],
      make: () => join([
        pale(plan(plate(0.42, -0.1, 0.8, 0.06), 0.46, 0.04).translate(0, CAN.to + 0.04, 0)),
        ...[0.1, 0.6].map((z) => trim(box(0.88, 0.5, 0.09, [0, CAN.to + 0.27, z]))),
      ]),
    },
  },
  order: [
    { name: 'base', lands: 0 },
    ...[0, 2].flatMap((q, k) => [-1, 1].map((x, i) => ({ name: 'post', yaw: q * QUARTER, x: x * CAN.apart, lands: 0.16 + k * 0.12 + i * 0.06 }))),
    ...[-1, 1, 0].map((x, k) => ({ name: 'can', x: x * CAN.apart, lands: 0.5 + k * 0.16 })),
    { name: 'crate', lands: 0.98 },
  ],
  vents: [[-1.2, 1.5, -1.0], [1.3, 1.5, -0.7]],
  fires: [[-1.2, 1.55, 0.8], [0.65, 0.9, 1.3], [1.3, 1.55, -0.7]],
  scars: [
    [[4.8, 1.5, 1.6, 0, 0.3], [0.9, 1.5, 1.6, 0, 0.27]],
    [[7.3, 1.5, 1.6, 0, 0.34], [3.1, 1.45, 1.6, 0, 0.3], [0.1, 1.72, 0.95, Math.PI / 2, 0.3]],
  ],
  drop: ({ name, x = 0 }, i) => {
    if (name === 'post') return tumble(0.15, i % 2 === 0);
    if (name === 'can') return x ? { to: [Math.sign(x) * rnd(0.3, 0.7), -0.5, rnd(-0.4, 0.5)], turn: [rnd(-0.1, 0.1), rnd(-0.5, 0.5), -Math.sign(x) * rnd(1.45, 1.65)], hop: 0.7 } : { to: [0, -0.64, 0.1], turn: [0.12, rnd(-0.3, 0.3), 0.1] };
    if (name === 'crate') return { to: [rnd(-0.7, 0.7), -1.45, rnd(1.5, 2.0)], turn: [rnd(0.1, 0.3), rnd(-0.7, 0.7), rnd(-0.2, 0.2)], hop: 1.4, time: 0.85 };
    return still;
  },
};

/** What an upgraded depot adds: a smaller crate with a painted arrow on each outer container. */
export function depotUpgradeGeometry(): BufferGeometry {
  return join([-1, 1].flatMap((s) => {
    const arrow = plan([[-0.3, 0.16], [0, -0.16], [0.3, 0.16], [0.3, 0.36], [0, 0.04], [-0.3, 0.36]], 0.04, 0.005);
    return [
      shell(plan(plate(0.47, -0.85, 0.85, 0.1), 0.46, 0.05).translate(s * CAN.apart, CAN.to + 0.07, 0)),
      ...[-0.55, 0.55].map((z) => trim(box(0.98, 0.48, 0.1, [s * CAN.apart, CAN.to + 0.27, z]))),
      ...[-0.34, 0.16].map((z) => part(arrow.clone().translate(s * CAN.apart, CAN.to + 0.5, z), KIND.Paint)),
    ];
  }));
}

// ------------------------------------------------------------------ sensor tower

/** Spins (radius, height) points into a round shell. Going up, it faces out. */
const spin = (points: Array<[number, number]>, sides = 20) =>
  new LatheGeometry(points.map(([x, y]) => ({ x, y })) as unknown as ConstructorParameters<typeof LatheGeometry>[0], sides);

/** Height the dish turns at. */
export const DISH_Y = 2.35;
/** The dish, looking along +x. */
function dish(): BufferGeometry {
  const bowl = join([
    paint(spin([[0, -0.1], [0.75, 0.08], [1.36, 0.5]])),
    trim(spin([[1.36, 0.5], [1.4, 0.58], [1.28, 0.6]])),
    paint(spin([[1.28, 0.6], [0.92, 0.27]])),
    pale(spin([[0.92, 0.27], [0.55, 0.1], [0, 0.04]])),
    trim(new CylinderGeometry(0.05, 0.08, 0.8, 6).translate(0, 0.45, 0)),
    trim(new SphereGeometry(0.17, 8, 6).translate(0, 0.9, 0)),
  ]);
  return join([bowl.rotateZ(-0.85).translate(0.12, 0.3, 0), trim(box(0.5, 0.42, 0.5, [-0.1, 0.12, 0]))]);
}

const SENSOR: Blueprint = {
  half: 1.5,
  roof: 3.3,
  pieces: {
    base: {
      pivot: [0, 0, 0],
      make: () => join([trim(drum(1.62, 1.68, 0.16, 0)), shell(drum(0.95, 1.45, 0.42, 0.14)), paint(drum(0.86, 0.92, 0.12, 0.55))]),
    },
    leg: {
      pivot: [0, 0.8, 0.9],
      make: () => join([shell(profile([[0.12, 1.75], [0.3, 1.8], [1.45, 0.42], [1.72, 0.1], [1.72, 0], [1.2, 0], [0.12, 1.3]], 0.36, 0.04)), trim(box(0.5, 0.16, 0.5, [0, 0.12, 1.5]))]),
    },
    mast: { pivot: [0, 1.4, 0], make: () => join([pale(drum(0.17, 0.26, 1.7, 0.6)), trim(drum(0.4, 0.34, 0.24, 1.72)), trim(drum(0.3, 0.3, 0.14, 2.16))]) },
    dish: { pivot: [0, DISH_Y, 0], make: () => dish().translate(0, DISH_Y, 0) },
  },
  order: [
    { name: 'base', lands: 0 },
    { name: 'mast', lands: 0.3 },
    ...[1, 0, 2].map((i, k) => ({ name: 'leg', yaw: (i * Math.PI * 2) / 3 + Math.PI, lands: 0.46 + k * 0.13 })),
    { name: 'dish', lands: 0.98 },
  ],
  vents: [[-0.3, 1.9, -0.3], [0.5, 0.8, -0.6]],
  fires: [[0.7, 0.6, 0.8], [-0.2, 1.7, 0.1]],
  scars: [[[7.75, 1.2, 0.42, 0.7, 0.28]], [[0.7, 1.2, 0.42, 0.75, 0.3], [4.7, 0.6, 0.69, 0, 0.24]]],
  drop: ({ name }, i) => {
    if (name === 'leg') return tumble(0.55, i % 2 === 0);
    if (name === 'mast') return { to: [rnd(0.5, 0.9) * flip(), -1.2, 0.2], turn: [rnd(-0.2, 0.2), 0, flip() * 1.5], time: 0.85 };
    if (name === 'dish') return { to: [rnd(-0.9, 0.9), -DISH_Y + 0.25, rnd(0.7, 1.3)], turn: [rnd(-0.3, 0.3), rnd(-1, 1), 0.7], hop: 0.6, time: 0.95 };
    return still;
  },
};

// ------------------------------------------------------------------ shield tower

const SHIELD: Blueprint = {
  half: 1.5,
  roof: 1.9,
  pieces: {
    base: {
      pivot: [0, 0, 0],
      make: () => join([trim(drum(1.58, 1.64, 0.14, 0)), shell(drum(1.24, 1.5, 0.3, 0.13)), pale(drum(1.17, 1.2, 0.05, 0.42)), dark(drum(1.0, 1.0, 0.05, 0.44))]),
    },
    claw: {
      pivot: [0, 0.6, 1.45],
      make: () => join([
        shell(profile([[1.1, 0.1], [1.74, 0.1], [1.8, 0.62], [1.6, 1.12], [0.98, 1.56], [0.84, 1.38], [1.26, 1.02], [1.36, 0.6], [1.1, 0.42]], 0.46, 0.05)),
        trim(profile([[1.81, 0.6], [1.62, 1.14], [1.14, 1.5], [1.18, 1.56], [1.68, 1.18], [1.87, 0.6]], 0.18, 0.01)),
      ]),
    },
    dome: {
      pivot: [0, 0.45, 0],
      make: () => {
        // three rings of flat facets, like cut armor glass that has been painted over
        const ring = (a: number, b: number) => drum(1.14 * Math.cos(b), 1.14 * Math.cos(a), 1.1 * (Math.sin(b) - Math.sin(a)), 0.42 + 1.1 * Math.sin(a));
        return join([trim(drum(1.18, 1.2, 0.14, 0.4)), paint(ring(0.08, 0.52)), paint(ring(0.56, 1.0)), trim(ring(0.52, 0.56)), trim(ring(1.0, 1.04)), paint(ring(1.04, 1.32)), pale(drum(0.2, 0.24, 0.06, 1.47))]);
      },
    },
  },
  order: [
    { name: 'base', lands: 0 },
    { name: 'dome', lands: 0.42 },
    ...[1.5, 3.5, 2.5, 0.5].map((q, k) => ({ name: 'claw', yaw: q * QUARTER, lands: 0.62 + k * 0.12 })),
  ],
  vents: [[-0.6, 1.3, -0.7], [0.8, 1.1, -0.6]],
  fires: [[0.7, 0.9, 0.8], [-0.5, 1.3, 0.3]],
  scars: [[[7.4, 0.88, 1.03, 0.78, 0.27]], [[1.6, 0.9, 1.0, 0.78, 0.3], [4.6, 0.6, 1.36, 0.45, 0.24]]],
  drop: ({ name }, i) => {
    if (name === 'claw') return tumble(0.32, i % 2 === 0);
    // the dome cracks loose, tips over and settles in the ruins
    if (name === 'dome') return { to: [rnd(-0.4, 0.4), -0.55, rnd(0.1, 0.5)], turn: [rnd(0.3, 0.5), 0, flip() * rnd(0.3, 0.5)], hop: 0.6, time: 0.75 };
    return still;
  },
};

// ------------------------------------------------------------------ sentry turret

const TURRET: Blueprint = {
  half: 2.4,
  roof: 2.35,
  pieces: {
    base: {
      pivot: [0, 0, 0],
      make: () => join([trim(drum(1.75, 1.85, 0.2, 0)), shell(drum(1.22, 1.7, 0.6, 0.18)), pale(drum(1.13, 1.17, 0.06, 0.77)), trim(drum(0.95, 1.05, 0.3, 0.8))]),
    },
    foot: {
      pivot: [0, 0.3, 2.0],
      make: () => join([
        shell(profile([[1.0, 0.1], [1.0, 0.78], [1.6, 0.66], [2.5, 0.26], [2.75, 0]], 0.74, 0.05)),
        paint(profile([[1.45, 0.64], [1.45, 0.76], [1.75, 0.7], [2.35, 0.42], [2.3, 0.3]], 0.42, 0.03)),
        trim(plan(plate(0.52, 2.15, 2.85, 0.16), 0.14)),
      ]),
    },
    gun: { pivot: [0, 1.0, 0], make: () => turretGun() },
  },
  // it is dropped in whole, so this only matters when it comes apart
  order: [{ name: 'base', lands: 0 }, ...[0.5, 1.5, 2.5, 3.5].map((q) => ({ name: 'foot', yaw: q * QUARTER, lands: 0 })), { name: 'gun', lands: 0 }],
  vents: [[-0.8, 1.6, -0.7], [0.7, 1.5, -0.8]],
  fires: [[0.4, 1.1, 1.2], [-1.0, 0.8, 1.0]],
  scars: [[[0.15, 1.5, 0.5, 0.75, 0.4]], [[7.2, 1.5, 0.5, 0.75, 0.36], [0.8, 1.5, 0.5, 0.9, 0.36], [2.4, 1.5, 0.5, 0.9, 0.3]]],
  drop: ({ name }, i) => {
    if (name === 'foot') return { to: [rnd(-0.3, 0.3), -0.05, rnd(0.3, 0.9)], turn: [rnd(-0.1, 0.1), rnd(-0.5, 0.5), i % 2 ? 0 : flip() * 0.5], hop: 0.4 };
    if (name === 'gun') return { to: [flip() * rnd(0.7, 1.1), -0.85, rnd(0.9, 1.3)], turn: [rnd(0.1, 0.25), rnd(-1, 1), rnd(-0.3, -0.15)], hop: 1.6, time: 0.85 };
    return still;
  },
};

/** The turning head, looking along +x. Its barrels end where the simulation's shots start. */
function turretGun(): BufferGeometry {
  const parts = [
    paint(plan([[-1.35, -0.55], [-0.95, -0.92], [0.35, -0.92], [1.05, -0.5], [1.05, 0.5], [0.35, 0.92], [-0.95, 0.92], [-1.35, 0.55]], 0.78, 0.1).translate(0, 1.06, 0)),
    trim(plan([[-1.05, -0.3], [-0.15, -0.3], [0.1, 0], [-0.15, 0.3], [-1.05, 0.3]], 0.24, 0.05).translate(0, 1.78, 0)),
    trim(box(0.4, 0.5, 1.16, [1.05, 1.46, 0])),
  ];
  for (const s of [-1, 1]) {
    const barrel = (r: number, from: number, to: number) => new CylinderGeometry(r, r, to - from, 10).rotateZ(QUARTER).translate((from + to) / 2, 1.55, s * 0.33);
    parts.push(
      // ammunition drums on both cheeks
      shell(plan([[-0.85, -0.25], [0.45, -0.25], [0.65, 0], [0.45, 0.25], [-0.85, 0.25]], 0.62, 0.07).translate(0, 1.08, s * 1.13)),
      trim(box(0.14, 0.66, 0.54, [-0.25, 1.4, s * 1.13])),
      pale(barrel(0.13, 1.1, 2.2)), trim(barrel(0.2, 2.1, 2.45)), trim(barrel(0.19, 1.2, 1.5)),
    );
  }
  return join(parts);
}

// ------------------------------------------------------------------ Howitzer lift

/** It has its own way of building: the gun comes up through the floor. So it only burns and comes down like the others. */
const GUN_SITE: Blueprint = {
  half: 2.4,
  roof: 2.9,
  pieces: {
    site: { pivot: [0, 0, 0], make: gunSiteGeometry },
    hull: { pivot: [0, 0, 0], make: gunHullGeometry },
    gantry: { pivot: [0, 1.4, 0], make: gantryGeometry },
  },
  order: [{ name: 'site', lands: 0 }, { name: 'hull', lands: 0 }, { name: 'gantry', lands: 0 }],
  vents: [[-1.3, 0.8, -1.2], [1.3, 0.8, -1.0]],
  fires: [[-1.0, 0.5, 1.2], [1.2, 0.6, 0.4]],
  scars: [[], []],
  drop: ({ name }) => {
    if (name === 'hull') return { to: [0, 0, 0], turn: [rnd(-0.12, 0.12), rnd(-0.2, 0.2), rnd(0.15, 0.25)] };
    if (name === 'gantry') return { to: [rnd(-0.6, 0.6), -1.1, 0], turn: [0, rnd(-0.4, 0.4), flip() * 1.45], time: 0.9 };
    return still;
  },
};

export const PLANS: Record<number, Blueprint> = {
  [ST.Bunker]: BUNKER_PLAN, [ST.Depot]: DEPOT, [ST.Sensor]: SENSOR, [ST.Shield]: SHIELD, [ST.Turret]: TURRET, [ST.GunSite]: GUN_SITE,
};

export { LIFT_DEPTH };

// ------------------------------------------------------------------ watchtower

/** The star, cut like a gem: a ridge runs along every point, so the sun gives each a bright and a dark side. */
const cutStar = (reach: number, height: number, y: number) => {
  const at: number[] = [];
  STAR.forEach(([ax, az], i) => {
    const [bx, bz] = STAR[(i + 1) % STAR.length];
    at.push(0, y + height, 0, bx * reach, y, bz * reach, ax * reach, y, az * reach);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array((at.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
};

/** The watchtower in the middle. It belongs to nobody and cannot be hurt. The star on its roof and the rim around it take the color of whoever holds it. */
export function towerGeometry(radius: number): BufferGeometry {
  const r = radius;
  const parts = [
    trim(drum(r * 1.04, r * 1.08, 0.18, 0)), shell(drum(r * 0.62, r * 0.9, 0.62, 0.16)), pale(drum(r * 0.58, r * 0.6, 0.06, 0.77)),
    shell(drum(0.62, 0.88, 2.3, 0.8)), trim(drum(0.72, 0.8, 0.2, 1.7)),
    // lookout: a cabin that widens upward, a dark window band, the roof
    shell(drum(1.72, 0.7, 0.62, 2.85)), dark(drum(1.62, 1.62, 0.34, 3.45)), shell(drum(1.66, 1.86, 0.18, 3.76)),
    paint(drum(1.52, 1.58, 0.12, 3.92)), part(drum(1.28, 1.28, 0.04, 4.02), KIND.Plain, B.icon), paint(cutStar(1.2, 0.34, 4.06)),
  ];
  for (let i = 0; i < 4; i++) {
    parts.push(shell(profile([[0.55, 0.3], [0.55, 2.3], [0.8, 2.0], [1.1, 0.85], [r * 1.02, 0.35], [r * 1.06, 0]], 0.42, 0.05)).rotateY((i + 0.5) * QUARTER));
    // window posts
    parts.push(pale(box(0.1, 0.34, 0.1, [0, 3.62, 1.56])).rotateY((i + 0.5) * QUARTER), pale(box(0.1, 0.34, 0.1, [0, 3.62, 1.5])).rotateY(i * QUARTER));
  }
  return join(parts);
}
