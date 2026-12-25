import { describe, expect, it } from 'vitest';
import { SIM_HZ, ST, UNIT_STATS, UT, type UnitType } from '../src/config';
import { stressScenario } from '../src/perf/stress';
import { Order, type Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';

/** A board where nothing is produced, so a test controls every unit. */
function quietWorld(): World {
  const w = new World({ humanPlayer: false });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  return w;
}

function run(w: World, seconds: number): void {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
}

/** A round army that has been standing at a point for a while. */
function army(w: World, n: number, x: number, y: number, types: UnitType[] = [UT.Trooper], loose = 1.2, owner = 0): number[] {
  return Array.from({ length: n }, (_, k) => {
    const r = loose * Math.sqrt(k + 0.5);
    return w.spawnUnit(owner, types[k % types.length], x + r * Math.cos(k * 2.4), y + r * Math.sin(k * 2.4))!.id;
  });
}

function middle(w: World, ids: number[]): [number, number] {
  return [ids.reduce((sum, id) => sum + w.units[id].x, 0) / ids.length, ids.reduce((sum, id) => sum + w.units[id].y, 0) / ids.length];
}

const farFrom = (w: World, id: number, x: number, y: number) => Math.hypot(w.units[id].x - x, w.units[id].y - y);
const move = (w: World, units: number[], x: number, y: number, attack = false) => w.issue({ t: 'move', player: 0, units, x, y, attack });
const walking = (w: World, ids: number[]) => ids.filter((id) => w.units[id].order !== Order.Idle).length;

describe('armies', () => {
  it('stop around the point they were sent to, as fast as a straight walk takes', () => {
    const w = quietWorld();
    const ids = army(w, 100, 60, 150);
    move(w, ids, 120, 125);
    run(w, 65 / UNIT_STATS[UT.Trooper].speed + 1);
    expect(walking(w, ids)).toBe(0);
    const [x, y] = middle(w, ids);
    expect(Math.hypot(x - 120, y - 125)).toBeLessThan(1);
  });

  it('move over as they are, whoever is in front stays in front', () => {
    const w = quietWorld();
    const ids = army(w, 60, 60, 150);
    const before = ids.map((id) => [w.units[id].x, w.units[id].y]);
    move(w, ids, 80, 140);
    run(w, 8);
    ids.forEach((id, i) => expect(farFrom(w, id, before[i][0] + 20, before[i][1] - 10)).toBeLessThan(1.5));
  });

  it('also move when the point is close by', () => {
    const w = quietWorld();
    const ids = army(w, 100, 100, 150);
    move(w, ids, 106, 147);
    run(w, 4);
    const [x, y] = middle(w, ids);
    expect(Math.hypot(x - 106, y - 147)).toBeLessThan(1);
    expect(walking(w, ids)).toBe(0);
  });

  it('close up into a ball when they were scattered, and nobody shares a place', () => {
    const w = quietWorld();
    const types = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];
    const ids = army(w, 40, 100, 140, types, 6);
    move(w, ids, 100, 125);
    run(w, 14);
    expect(walking(w, ids)).toBe(0);
    for (const id of ids) expect(farFrom(w, id, 100, 125)).toBeLessThan(10);
    for (const a of ids) {
      for (const b of ids) if (a < b) expect(farFrom(w, a, w.units[b].x, w.units[b].y)).toBeGreaterThan((w.units[a].radius + w.units[b].radius) * 0.85);
    }
  });

  it('walk around a bunker and still stop around the point', () => {
    const w = quietWorld();
    w.addStructure(0, ST.Bunker, 87.5, 137.5, true);
    const ids = army(w, 80, 62, 150);
    move(w, ids, 113, 125);
    run(w, 14);
    expect(walking(w, ids)).toBe(0);
    const [x, y] = middle(w, ids);
    expect(Math.hypot(x - 113, y - 125)).toBeLessThan(1);
  });

  it('sent onto their own bunker stop beside it, on the side they come from', () => {
    const w = quietWorld();
    const s = w.addStructure(0, ST.Bunker, 87.5, 137.5, true);
    const ids = army(w, 60, 87.5, 165);
    move(w, ids, s.x, s.y);
    run(w, 8);
    expect(walking(w, ids)).toBe(0);
    for (const id of ids) expect(w.distToStruct(s, w.units[id].x, w.units[id].y)).toBeLessThan(20);
    expect(middle(w, ids)[1]).toBeGreaterThan(s.y + s.half);
  });

  it('sent behind a bunker where they do not fit stop in the open beside it', () => {
    const w = quietWorld();
    const [bx, by] = w.starts[0]; // a strip between a start bunker and the corner bay
    const ids = army(w, 60, 60, by);
    move(w, ids, bx, 174);
    run(w, 12);
    expect(walking(w, ids)).toBe(0);
    expect(Math.min(...ids.map((id) => farFrom(w, id, bx, 174)))).toBeLessThan(3);
  });

  it('who arrive one by one form a ball around the rally point', () => {
    const w = quietWorld();
    const ids: number[] = [];
    for (let k = 0; k < 60; k++) {
      const u = w.spawnUnit(0, UT.Trooper, 60, 138 + (k % 3))!;
      ids.push(u.id);
      move(w, [u.id], 90, 138, true);
      run(w, 0.4);
    }
    run(w, 10);
    expect(walking(w, ids)).toBe(0);
    const [x, y] = middle(w, ids);
    expect(Math.hypot(x - 90, y - 138)).toBeLessThan(3);
    for (const id of ids) expect(farFrom(w, id, 90, 138)).toBeLessThan(14);
  });

  it('go around somebody who stands right at the corner of a building', () => {
    const w = quietWorld();
    w.addStructure(0, ST.Bunker, 62.75, 62.75, true);
    const gun = w.spawnUnit(0, UT.Howitzer, 57, 57)!;
    w.issue({ t: 'deploy', player: 0, units: [gun.id], on: true }); // nobody can push it when it is dug in
    run(w, 5);
    const ids = army(w, 5, 75, 57);
    move(w, ids, 57, 75);
    run(w, 9);
    for (const id of ids) expect(farFrom(w, id, 57, 75)).toBeLessThan(6);
  });

  it('chase an enemy around a building', () => {
    const w = quietWorld();
    const s = w.addStructure(0, ST.Bunker, 100, 60, true);
    const enemy = w.spawnUnit(1, UT.Brute, 100, 40)!;
    enemy.hold = true;
    const ids = army(w, 5, 100, 80);
    w.issue({ t: 'attack', player: 0, units: ids, target: enemy.id, isStruct: false });
    run(w, 10);
    expect(ids.filter((id) => !w.units[id].vx && !w.units[id].vy).length).toBe(5);
    for (const id of ids) expect(w.units[id].y).toBeLessThan(s.y);
  });

  it('go on to where they were sent after a chase, guns too', () => {
    const w = quietWorld();
    w.addStructure(0, ST.Sensor, 75.25, 115.25, true);
    const gun = w.spawnUnit(0, UT.Howitzer, 60, 140)!;
    move(w, [gun.id], 130, 140, true);
    const enemy = w.spawnUnit(1, UT.Brute, 90, 117)!; // from the road it is just out of range
    enemy.hold = true;
    let aside = 0;
    for (let i = 0; i < 20 * SIM_HZ; i++) {
      w.step();
      aside = Math.max(aside, 140 - gun.y);
    }
    expect(enemy.alive).toBe(false);
    expect(aside).toBeGreaterThan(0.2);
    expect(farFrom(w, gun.id, 130, 140)).toBeLessThan(0.1);
  });

  it('stop in front of a place that they do not fit into', () => {
    const w = quietWorld();
    // four bunkers around a yard: the gaps between them are too narrow for a Brute
    for (const [x, y] of [[90.25, 60.25], [99.75, 60.25], [109.25, 60.25], [90.25, 69.75], [109.25, 69.75], [90.25, 79.25], [99.75, 79.25], [109.25, 79.25]]) w.addStructure(0, ST.Bunker, x, y, true);
    const ids = army(w, 6, 60, 70, [UT.Brute]);
    move(w, ids, 99.75, 69.75);
    run(w, 15);
    expect(walking(w, ids)).toBe(0);
    for (const id of ids) expect(w.units[id].x).toBeLessThan(86);
  });

  it('walk off a site where a building goes up, instead of jumping', () => {
    const w = quietWorld();
    const ids = army(w, 60, 62.5, 137.5, [UT.Trooper, UT.Brute, UT.Sniper]);
    run(w, 3);
    const site = w.addStructure(0, ST.Bunker, 62.5, 137.5, false);
    const onSite = () => ids.filter((id) => w.distToStruct(site, w.units[id].x, w.units[id].y) < w.units[id].radius - 0.01).length;
    expect(onSite()).toBeGreaterThan(15);
    let longest = 0;
    for (let i = 0; i < 2.5 * SIM_HZ; i++) {
      const before = ids.map((id) => [w.units[id].x, w.units[id].y]);
      w.step();
      ids.forEach((id, k) => { longest = Math.max(longest, farFrom(w, id, before[k][0], before[k][1])); });
    }
    expect(onSite()).toBe(0);
    expect(longest).toBeLessThan((2 * UNIT_STATS[UT.Trooper].speed) / SIM_HZ);
  });

  it('of any size pick up the crystal they are sent to, also next to a wall', () => {
    for (const [x, y] of [[90, 130], [82.6, 136], [100, 197]]) {
      for (const n of [1, 2, 3, 4, 7, 12, 30]) {
        const w = quietWorld();
        w.addStructure(0, ST.Bunker, 87.5, 137.5, true);
        const ids = army(w, n, 70, 160, [UT.Trooper, UT.Brute]);
        const c = w.addCrystal(0, x, y);
        move(w, ids, x, y);
        for (let i = 0; i < 20 * SIM_HZ && w.crystals.includes(c); i++) w.step();
        expect(w.crystals.includes(c), `${n} units to ${x}, ${y}`).toBe(false);
      }
    }
  });
});

describe('soldiers in each other\'s way', () => {
  const speed = UNIT_STATS[UT.Trooper].speed;
  const spawn = (w: World, type: UnitType, x: number, y: number, owner = 0) => w.spawnUnit(owner, type, x, y)!;
  /** Two bunkers side by side, as close together as they can be built. One Trooper fits through at a time. */
  const narrowGap = (w: World) => {
    for (const y of [133.75, 143.25]) w.addStructure(0, ST.Bunker, 87.75, y, true).makesUnits = false;
  };

  it('get past each other when they walk straight at each other', () => {
    const w = quietWorld();
    const a = spawn(w, UT.Trooper, 70, 138);
    const b = spawn(w, UT.Trooper, 110, 138);
    move(w, [a.id], 110, 138);
    move(w, [b.id], 70, 138);
    run(w, 40 / speed + 0.5);
    expect(farFrom(w, a.id, 110, 138)).toBeLessThan(0.1);
    expect(farFrom(w, b.id, 70, 138)).toBeLessThan(0.1);
  });

  it('walk around a gun that is dug in', () => {
    const w = quietWorld();
    const gun = spawn(w, UT.Howitzer, 90, 138);
    w.issue({ t: 'deploy', player: 0, units: [gun.id], on: true });
    run(w, 5);
    const [x, y] = [gun.x, gun.y];
    const a = spawn(w, UT.Trooper, 70, 138);
    move(w, [a.id], 110, 138);
    run(w, 40 / speed + 0.5);
    expect(farFrom(w, a.id, 110, 138)).toBeLessThan(0.1);
    expect(farFrom(w, gun.id, x, y)).toBe(0);
  });

  it('do not carry along a friend who stands around, nor move one who holds its ground', () => {
    for (const hold of [false, true]) {
      const w = quietWorld();
      const friend = spawn(w, UT.Trooper, 90, 138);
      friend.hold = hold;
      const ids = army(w, 60, 65, 138);
      move(w, ids, 115, 138);
      run(w, 13);
      expect(walking(w, ids)).toBe(0);
      expect(farFrom(w, friend.id, 90, 138)).toBeLessThan(hold ? 0.001 : 2);
    }
  });

  it('do not push enemies aside', () => {
    const w = quietWorld();
    const enemies = [135, 138, 141].map((y) => spawn(w, UT.Brute, 90, y, 1));
    const ids = army(w, 20, 70, 138);
    for (const u of [...enemies, ...ids.map((id) => w.units[id])]) {
      u.hp = 1e6;
      u.hold ||= u.owner === 1;
    }
    move(w, ids, 110, 138);
    run(w, 40 / speed + 4);
    expect(walking(w, ids)).toBe(0);
    expect(enemies.map((u) => [u.x, u.y])).toEqual([[90, 135], [90, 138], [90, 141]]);
  });

  it('walk through a crowd of friends without leaving anybody behind', () => {
    const w = quietWorld();
    army(w, 80, 90, 138);
    const ids = army(w, 60, 62, 138, [UT.Brute, UT.Trooper, UT.Sniper]);
    move(w, ids, 118, 138);
    run(w, 56 / UNIT_STATS[UT.Brute].speed + 2);
    expect(walking(w, ids)).toBe(0);
    for (const id of ids) expect(farFrom(w, id, 118, 138)).toBeLessThan(16);
  });

  it('get into a bunker that their friends stand around', () => {
    const w = quietWorld();
    const bunker = w.addStructure(0, ST.Bunker, 87.75, 137.75, true);
    bunker.makesUnits = false;
    army(w, 150, 87.75, 137.75);
    run(w, 3);
    const ids = army(w, 4, 60, 137);
    w.issue({ t: 'garrison', player: 0, units: ids, bunker: bunker.id });
    run(w, 24 / speed + 3);
    for (const id of ids) expect(w.units[id].inside).toBe(bunker.id);
  });

  it('swap sides through the narrowest gap', () => {
    const w = quietWorld();
    narrowGap(w);
    const left = army(w, 20, 70, 138.5);
    const right = army(w, 20, 106, 138.5);
    move(w, left, 106, 138.5);
    move(w, right, 70, 138.5);
    run(w, 36 / speed + 4);
    expect(walking(w, [...left, ...right])).toBe(0);
    for (const id of left) expect(w.units[id].x).toBeGreaterThan(95);
    for (const id of right) expect(w.units[id].x).toBeLessThan(81);
  });

  it('walk on past friends who stand in the narrowest gap, even if those hold it', () => {
    const w = quietWorld();
    narrowGap(w);
    const guards = [84, 86, 88, 90].map((x) => spawn(w, UT.Trooper, x, 138.5));
    for (const g of guards) g.hold = true;
    const ids = army(w, 10, 70, 138.5);
    move(w, ids, 106, 138.5);
    run(w, 36 / speed + 4);
    for (const id of ids) expect(w.units[id].x).toBeGreaterThan(98);
    expect(guards.map((g) => g.x)).toEqual([84, 86, 88, 90]);
  });

  it('cannot walk through an enemy who fills a gap', () => {
    const w = quietWorld();
    narrowGap(w);
    const enemy = spawn(w, UT.Trooper, 87.75, 138.5, 1);
    enemy.hold = true;
    enemy.hp = 1e6;
    const ids = army(w, 10, 70, 138.5);
    for (const id of ids) w.units[id].hp = 1e6;
    move(w, ids, 106, 138.5);
    for (let i = 0; i < 12 * SIM_HZ; i++) {
      w.step();
      const behind = ids.filter((id) => Math.abs(w.units[id].y - 138.5) < 1.5 && w.units[id].x > 88.5 && w.units[id].x < 91.5);
      expect(behind).toEqual([]); // some walk around the bunkers instead
    }
  });

  it('stop next to friends who already stand where they were sent, on the side they come from', () => {
    const w = quietWorld();
    army(w, 60, 100, 138, [UT.Trooper], 1.15);
    run(w, 2);
    const late = spawn(w, UT.Trooper, 70, 138);
    move(w, [late.id], 100, 138);
    run(w, 30 / speed);
    expect(walking(w, [late.id])).toBe(0);
    expect(late.x).toBeLessThan(96);
    expect(late.x).toBeGreaterThan(84);
  });

  it('do not pile up behind friends who attack a bunker', () => {
    const w = quietWorld();
    const s = w.addStructure(1, ST.Bunker, 100, 60, true);
    s.makesUnits = false;
    w.addStructure(0, ST.Sensor, 100, 95, true);
    const ids = army(w, 120, 100, 108);
    move(w, ids, s.x, s.y, true);
    run(w, 16);
    const touching = 2 * UNIT_STATS[UT.Trooper].radius;
    const packed = ids.filter((a) => ids.some((b) => a !== b && farFrom(w, a, w.units[b].x, w.units[b].y) < touching * 0.5)).length;
    expect(packed).toBeLessThan(ids.length * 0.2);
  });
});

describe('the front row', () => {
  const touching = 2 * UNIT_STATS[UT.Trooper].radius;
  const shooting = (w: World, ids: number[]) => ids.filter((id) => w.units[id].inRange);
  /** An enemy that stands there for as long as the test needs, and does not shoot. */
  const rock = (w: World, x: number, y: number): Unit => {
    const u = w.spawnUnit(1, UT.Brute, x, y)!;
    u.hold = true;
    u.hp = u.cooldown = 1e6;
    return u;
  };
  /** A round army of 80 Troopers that has attacked a bunker for a while. Not all of them have room around it. */
  const siege = (seconds: number) => {
    const w = quietWorld();
    const s = w.addStructure(1, ST.Bunker, 100, 60, true);
    s.makesUnits = false;
    w.addStructure(0, ST.Sensor, 100, 95, true);
    const ids = army(w, 80, 100, 105);
    move(w, ids, s.x, s.y, true);
    run(w, seconds);
    return { w, s, ids };
  };

  it('closes into a ring around a bunker, and whoever has no room waits behind it', () => {
    const { w, s, ids } = siege(24);
    const row = shooting(w, ids);
    expect(row.length).toBeGreaterThan(48);
    expect(new Set(row.map((id) => Math.floor((6 * Math.atan2(w.units[id].y - s.y, w.units[id].x - s.x)) / Math.PI))).size).toBe(12);
    for (const id of ids) {
      expect(w.units[id].vx || w.units[id].vy).toBe(0);
      expect(w.distToStruct(s, w.units[id].x, w.units[id].y)).toBeLessThan(20);
    }
    for (const a of row) for (const b of row) if (a < b) expect(farFrom(w, a, w.units[b].x, w.units[b].y)).toBeGreaterThan(touching * 0.9);
  });

  it('is not pushed by those who come from behind: they walk around it until everybody shoots', () => {
    const w = quietWorld();
    const enemy = rock(w, 110, 138);
    const first = army(w, 8, 90, 138);
    move(w, first, enemy.x, enemy.y, true);
    run(w, 5);
    expect(shooting(w, first)).toEqual(first);
    const stood = first.map((id) => [w.units[id].x, w.units[id].y]);
    const more = army(w, 22, 80, 138);
    move(w, more, enemy.x, enemy.y, true);
    run(w, 13);
    first.forEach((id, i) => expect(farFrom(w, id, stood[i][0], stood[i][1])).toBeLessThan(0.05));
    expect(shooting(w, more)).toEqual(more);
  });

  it('is filled up at once when somebody in it falls and others wait there', () => {
    const { w, ids } = siege(24);
    const row = shooting(w, ids);
    const behind = ids.filter((id) => !row.includes(id));
    const away = (id: number) => Math.min(...behind.map((v) => farFrom(w, id, w.units[v].x, w.units[v].y)));
    const { id, x, y } = w.units[row.reduce((a, b) => (away(a) < away(b) ? a : b))];
    w.killUnit(w.units[id], 1);
    run(w, 1.5);
    expect(shooting(w, ids).length).toBeGreaterThanOrEqual(row.length);
    expect(shooting(w, ids).some((v) => farFrom(w, v, x, y) < 1)).toBe(true);
  });

  it('forms along a row of bunkers without anybody running back and forth', () => {
    const w = quietWorld();
    for (const y of [62.5, 72.5, 82.5]) w.addStructure(1, ST.Bunker, 100, y, true).makesUnits = false; // the last one is close to the watchtower
    const ids = army(w, 60, 70, 72.5, [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper]);
    move(w, ids, 100, 72.5, true);
    const side = new Map<number, number>();
    let turned = 0;
    for (let i = 0; i < 32 * SIM_HZ; i++) {
      w.step();
      for (const id of ids) {
        const { flank } = w.units[id];
        if (flank && side.get(id) === -flank) turned++;
        if (flank) side.set(id, flank);
      }
    }
    expect(turned).toBeLessThan(ids.length / 2);
    for (const id of ids) expect(w.units[id].inRange || w.units[id].waits).toBe(true);
    expect(shooting(w, ids).length).toBeGreaterThan(ids.length * 0.9);
  });

  it('has nobody around it who stands there for nothing in a fight', () => {
    const w = quietWorld();
    const types = [UT.Trooper, UT.Raider, UT.Trooper, UT.Brute, UT.Trooper, UT.Sniper];
    const ids = army(w, 60, 70, 62.5, types);
    const foes = army(w, 60, 130, 62.5, types, 1.2, 1);
    move(w, ids, 125, 62.5, true);
    w.issue({ t: 'move', player: 1, units: foes, x: 75, y: 62.5, attack: true });
    run(w, 4);
    const idle = new Map<number, number>();
    for (let i = 0; i < 12 * SIM_HZ; i++) {
      w.step();
      for (const { id, alive, inRange, waits, vx, vy } of w.units) idle.set(id, alive && !inRange && !waits && !vx && !vy ? (idle.get(id) ?? 0) + 1 : 0);
      expect(Math.max(...idle.values())).toBeLessThan(SIM_HZ);
    }
    expect(shooting(w, [...ids, ...foes]).length).toBeGreaterThan(10);
  });

  it('is never searched in circles, not even in the largest fight', () => {
    const scene = stressScenario(800);
    const w = new World({ seed: 7, humanPlayer: true, mode: scene.mode });
    scene.setupWorld!(w);
    const front = w['front'];
    const [look, next] = [front.look.bind(front), front['next'].bind(front)];
    let steps = 0;
    let most = 0;
    front['next'] = (...args) => (steps++, next(...args));
    front.look = (...args) => {
      steps = 0;
      look(...args);
      most = Math.max(most, steps);
    };
    for (let i = 0; i < 4 * SIM_HZ; i++) {
      w.step();
      scene.afterStep!(w);
      w.events.length = 0;
    }
    expect(most).toBeGreaterThan(20);
    expect(most).toBeLessThan(150); // once around the largest front, from one soldier to the next
  });

  it('has nobody asleep behind it: when the fight is over they notice the next enemy at once', () => {
    const { w, s, ids } = siege(24);
    const behind = ids.filter((id) => !w.units[id].inRange);
    expect(behind.length).toBeGreaterThan(10);
    s.hp = 1;
    run(w, 1.2);
    expect(s.alive).toBe(false);
    const last = w.units[behind.reduce((a, b) => (w.units[a].y > w.units[b].y ? a : b))];
    rock(w, last.x, last.y + 10);
    run(w, 0.6);
    expect(last.inRange).toBe(true);
  });
});
