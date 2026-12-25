/**
 * Big armies in fixed situations: do they walk straight, where do they stop, who gets stuck? No browser, no rendering.
 *
 *   npm run movement                    every scene, about three seconds
 *   npm run movement -- gap friends     only these
 *
 * To compare with an older version, run the same command there (git worktree). What the columns mean and what is
 * normal: docs/design/movement.md.
 */
import { DT, SIM_HZ, ST, UT, type UnitType } from '../src/config';
import { Order, type Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';

const ARMY: UnitType[] = [UT.Trooper, UT.Raider, UT.Trooper, UT.Brute, UT.Trooper, UT.Sniper];

interface Scene {
  world: World;
  /** The soldiers that are measured. */
  army: number[];
  seconds: number;
  goal: [number, number];
  /** Prints how many of them stand and shoot as time goes by. */
  fight?: boolean;
  onTick?: () => void;
}

/** The teams board with only its start bunkers in the corners, and nothing that comes out of them. */
function board(...bunkers: Array<[number, number]>): World {
  const w = new World({ humanPlayer: false, mode: 'teams' });
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  for (const [x, y] of bunkers) w.addStructure(0, ST.Bunker, x, y, true);
  for (const s of w.structures) s.makesUnits = false;
  return w;
}

/** An army that has been standing at a point for a while. */
function army(w: World, owner: number, n: number, types: UnitType[], x: number, y: number): number[] {
  return Array.from({ length: n }, (_, k) => {
    const r = 1.15 * Math.sqrt(k + 0.5);
    return w.spawnUnit(owner, types[k % types.length], x + r * Math.cos(k * 2.4), y + r * Math.sin(k * 2.4))!.id;
  });
}

function walk(seconds: number, n: number, types: UnitType[], from: [number, number], goal: [number, number], bunkers: Array<[number, number]> = []): Scene {
  const world = board(...bunkers);
  const ids = army(world, 0, n, types, ...from);
  world.issue({ t: 'move', player: 0, units: ids, x: goal[0], y: goal[1], attack: false });
  return { world, army: ids, seconds, goal };
}

const SCENES: Record<string, () => Scene> = {
  open: () => walk(30, 100, [UT.Trooper], [60, 150], [135, 118]),
  mixed: () => walk(35, 200, ARMY, [60, 150], [135, 118]),
  step: () => walk(10, 100, [UT.Trooper], [100, 150], [108, 146]),
  bunker: () => walk(25, 100, [UT.Trooper], [62, 150], [113, 125], [[87.5, 137.5]]),
  row: () => walk(30, 150, ARMY, [60, 138], [116, 137], [[87.5, 112.5], [87.5, 137.5], [87.5, 162.5]]),
  // the smallest gap that can be built, too narrow for a Brute
  gap: () => walk(30, 40, [UT.Brute], [70, 138.5], [108, 138.5], [[87.75, 133.75], [87.75, 143.25]]),
  // the same gaps in a long row, too narrow for Brutes: once around the end of it
  around: () => walk(40, 80, [UT.Brute], [65, 140], [110, 140], [0, 1, 2, 3, 4, 5].map((k) => [87.75, 128.75 + k * 9.5])),
  corner: () => walk(25, 60, [UT.Trooper], [60, 160], [12, 188]),
  friends: () => {
    const s = walk(30, 80, [UT.Trooper], [60, 138], [120, 138]);
    army(s.world, 0, 80, [UT.Trooper], 90, 138);
    return s;
  },
  cross: () => {
    const s = walk(25, 80, [UT.Trooper], [65, 138], [115, 138]);
    s.world.issue({ t: 'move', player: 0, units: army(s.world, 0, 80, [UT.Trooper], 115, 138), x: 65, y: 138, attack: false });
    return s;
  },
  // two squads swap sides through the smallest gap that can be built
  swap: () => {
    const s = walk(30, 20, [UT.Trooper], [70, 138.5], [106, 138.5], [[87.75, 133.75], [87.75, 143.25]]);
    s.world.issue({ t: 'move', player: 0, units: army(s.world, 0, 20, [UT.Trooper], 106, 138.5), x: 70, y: 138.5, attack: false });
    return s;
  },
  // four soldiers get into a bunker that 150 friends stand around
  enter: () => {
    const world = board([87.75, 137.75]);
    army(world, 0, 150, [UT.Trooper], 87.75, 137.75);
    for (let i = 0; i < 3 * SIM_HZ; i++) world.step();
    const ids = army(world, 0, 4, [UT.Trooper], 60, 137);
    const bunker = world.structures.find((s) => s.x === 87.75)!;
    world.issue({ t: 'garrison', player: 0, units: ids, bunker: bunker.id });
    return { world, army: ids, seconds: 25, goal: [bunker.x, bunker.y] };
  },
  // soldiers come out of a bunker one after the other
  rally: () => {
    const world = board();
    const ids: number[] = [];
    return {
      world, army: ids, seconds: 50, goal: [100, 138],
      onTick: () => {
        if (world.tick % 6 || ids.length === 120) return;
        const u = world.spawnUnit(0, ARMY[ids.length % 6], 62, 138 + (ids.length % 3))!;
        ids.push(u.id);
        world.issue({ t: 'move', player: 0, units: [u.id], x: 100, y: 138, attack: true });
      },
    };
  },
  siege: () => {
    const world = board();
    const target = world.addStructure(4, ST.Bunker, 100, 60, true);
    target.makesUnits = false;
    world.addStructure(0, ST.Sensor, 100, 95, true);
    const ids = army(world, 0, 150, ARMY, 100, 110);
    world.issue({ t: 'move', player: 0, units: ids, x: 100, y: 60, attack: true });
    return { world, army: ids, seconds: 24, goal: [100, 60], fight: true, onTick: () => (target.hp = target.maxHp) };
  },
  clash: () => {
    const world = board();
    const ids = army(world, 0, 100, [UT.Trooper], 70, 138);
    const enemies = army(world, 4, 100, [UT.Trooper], 125, 138);
    for (const id of [...ids, ...enemies]) world.units[id].hp = 1e6;
    world.issue({ t: 'move', player: 0, units: ids, x: 125, y: 138, attack: true });
    world.issue({ t: 'move', player: 4, units: enemies, x: 70, y: 138, attack: true });
    return { world, army: ids, seconds: 16, goal: [125, 138], fight: true };
  },
};

interface Track {
  startX: number;
  startY: number;
  walked: number;
  stoppedAt: number;
  stuck: number;
  /** Where it was half a second ago. */
  trail: Array<[number, number]>;
}

const mean = (list: number[]) => list.reduce((sum, v) => sum + v, 0) / (list.length || 1);
const HALF_SECOND = SIM_HZ / 2;

function run(name: string): string {
  const { world, army: ids, seconds, goal, fight, onTick } = SCENES[name]();
  const tracks = new Map<Unit, Track>();
  const shooting: string[] = [];
  let pushed = 0;
  let standing = 0;
  for (let t = 1; t <= seconds * SIM_HZ; t++) {
    onTick?.();
    world.step();
    world.events.length = 0;
    let shooters = 0;
    for (const id of ids) {
      const u = world.units[id];
      const k = tracks.get(u) ?? { startX: u.px, startY: u.py, walked: 0, stoppedAt: Infinity, stuck: 0, trail: [] };
      tracks.set(u, k);
      const moved = Math.hypot(u.x - u.px, u.y - u.py);
      k.walked += moved;
      k.stoppedAt = u.order !== Order.Idle ? Infinity : Math.min(k.stoppedAt, t / SIM_HZ);
      k.trail.push([u.x, u.y]);
      const then = k.trail.length > HALF_SECOND ? k.trail.shift() : undefined;
      if (u.vx || u.vy) {
        if (then && Math.hypot(u.x - then[0], u.y - then[1]) < world.unitSpeed(u.owner, u.type) * 0.5 * 0.25) k.stuck += DT;
      } else {
        pushed += moved * SIM_HZ;
        standing++;
        if (u.target >= 0) shooters++;
      }
    }
    if (fight && t % (4 * SIM_HZ) === 0) shooting.push(`${shooters} at ${t / SIM_HZ} s`);
  }
  const all = [...tracks];
  const middle = [mean(all.map(([u]) => u.x)), mean(all.map(([u]) => u.y))];
  const stops = all.map(([, k]) => k.stoppedAt).sort((a, b) => a - b);
  const seconds1 = (v: number) => (v === Infinity ? 'never' : `${v.toFixed(1)} s`);
  const straight = mean(all.map(([, k]) => Math.hypot(goal[0] - k.startX, goal[1] - k.startY))) / mean(all.map(([u]) => world.unitSpeed(u.owner, u.type)));
  const detour = 100 * (mean(all.map(([u, k]) => k.walked / Math.max(1, Math.hypot(u.x - k.startX, u.y - k.startY)))) - 1);
  const cells = [
    name,
    seconds1(straight),
    seconds1(stops[stops.length >> 1]),
    seconds1(stops[stops.length - 1]),
    Math.hypot(middle[0] - goal[0], middle[1] - goal[1]).toFixed(1),
    `${detour < 0 ? '' : '+'}${detour.toFixed(1)}%`,
    `${mean(all.map(([, k]) => k.stuck)).toFixed(2)} s`,
    `${Math.max(...all.map(([, k]) => k.stuck)).toFixed(1)} s`,
    (pushed / (standing || 1)).toFixed(2),
  ];
  return row(cells) + (fight ? `  shooting: ${shooting.join(', ')} of ${ids.length}` : '');
}

const row = (cells: string[]) => cells.map((c, i) => (i ? c.padStart(9) : c.padEnd(8))).join('');

const wanted = process.argv.slice(2);
const unknown = wanted.filter((n) => !SCENES[n]);
if (unknown.length) throw new Error(`no such scene: ${unknown.join(', ')}. There are ${Object.keys(SCENES).join(', ')}`);
console.log(row(['scene', 'straight', 'half', 'all', 'off', 'detour', 'stuck', 'worst', 'pushed']));
for (const name of wanted.length ? wanted : Object.keys(SCENES)) console.log(run(name));
