import { describe, expect, it } from 'vitest';
import { COMBAT, GARRISON, MAX_ORDERS, SIM_HZ, ST, STRUCT_STATS, UT, type StructType, type UnitType } from '../src/config';
import { Order, type Unit } from '../src/sim/entities';
import { World, type Command } from '../src/sim/world';

/** Orders given with Shift: each one waits until those before it are done. */

/** A world where nothing is produced, all of it explored, with plenty of money. */
function quiet(mode: 'ffa' | 'teams' = 'ffa'): World {
  const w = new World({ humanPlayer: false, mode });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  for (const p of w.players) p.minerals = 10_000;
  w.fog.explored[0].fill(1);
  return w;
}

const spawn = (w: World, type: UnitType, x: number, y: number, owner = 0): Unit => w.spawnUnit(owner, type, x, y)!;

function run(w: World, seconds: number, until = () => false): void {
  for (let i = 0; i < seconds * SIM_HZ && !until(); i++) w.step();
}

/** What the player was told, since the last time this was asked. */
function told(w: World): string[] {
  return w.events.splice(0).flatMap((e) => (e.t === 'error' && e.owner === 0 ? [e.msg] : []));
}

type Details<T extends Command['t']> = Omit<Extract<Command, { t: T }>, 't' | 'player' | 'units' | 'queue'>;
/** Gives an order with Shift, or without when `queue` is false. */
function order<T extends 'move' | 'patrol' | 'attack' | 'garrison' | 'deploy' | 'stop'>(w: World, t: T, units: Unit[], more: Details<T>, queue = true): void {
  w.issue({ t, player: 0, units: units.map((u) => u.id), queue, ...more } as unknown as Command);
  w.step();
}
const walk = (w: World, units: Unit[], x: number, y: number, queue = true): void => order(w, 'move', units, { x, y, attack: false }, queue);
const near = (u: Unit, x: number, y: number): number => Math.hypot(u.x - x, u.y - y);

describe('orders with Shift: soldiers', () => {
  it('attacks one target after the other, then walks on', () => {
    const w = quiet();
    const army = Array.from({ length: 8 }, (_, i) => spawn(w, UT.Trooper, 60 + (i % 4) * 2.2, 60 + Math.floor(i / 4) * 2.2));
    const prey = [72, 84, 96].map((x) => spawn(w, UT.Builder, x, 40, 1));
    for (const v of prey) order(w, 'attack', army, { target: v.id, isStruct: false });
    walk(w, army, 60, 80);
    expect(army.every((u) => u.target === prey[0].id && w.jobs(u) === 4)).toBe(true);
    const fallen: number[] = [];
    run(w, 60, () => {
      for (const v of prey) if (!v.alive && !fallen.includes(v.id)) fallen.push(v.id);
      return army.every((u) => u.order === Order.Idle);
    });
    expect(fallen).toEqual(prey.map((v) => v.id));
    for (const u of army) expect(near(u, 60, 80)).toBeLessThan(8);
  });

  it('starts at once when there is nothing else to do', () => {
    const w = quiet();
    const u = spawn(w, UT.Trooper, 60, 60);
    walk(w, [u], 80, 60);
    expect([u.order, u.path.length, w.jobs(u)]).toEqual([Order.Move, 0, 1]);
  });

  it('does not count the way back to a post as an order', () => {
    const w = quiet();
    const guard = spawn(w, UT.Trooper, 60, 60);
    // in sight, but a little too far away to shoot at
    const bait = spawn(w, UT.Builder, 60 + guard.radius + w.unitRange(0, UT.Trooper, false) + COMBAT.acquireExtra / 2 + 1, 60, 1);
    run(w, 3, () => guard.x > 60.4);
    w.killUnit(bait, -1);
    run(w, 3, () => guard.order === Order.Return);
    expect([guard.order, w.jobs(guard)]).toEqual([Order.Return, 0]);
    walk(w, [guard], 60, 90);
    expect([guard.order, guard.path.length]).toEqual([Order.Move, 0]);
  });

  it('leaves out a target that is gone, even when a new soldier has its number', () => {
    const w = quiet();
    const u = spawn(w, UT.Trooper, 60, 60);
    const gone = spawn(w, UT.Builder, 90, 60, 1);
    walk(w, [u], 100, 80);
    order(w, 'attack', [u], { target: gone.id, isStruct: false });
    walk(w, [u], 60, 80);
    w.killUnit(gone, -1);
    w.builderRespawns.length = 0;
    run(w, 4); // ids are given out again after 3 seconds
    const later: Unit[] = [];
    while (!gone.alive) later.push(spawn(w, UT.Builder, 30 + later.length, 150, 1));
    expect(gone.life).toBe(2);
    run(w, 25);
    expect(gone.alive).toBe(true);
    expect(near(u, 60, 80)).toBeLessThan(1);
  });

  it('goes into a bunker at the end, and nothing can come after that', () => {
    const w = quiet();
    const home = w.structures[0];
    const u = spawn(w, UT.Trooper, 60, 150);
    walk(w, [u], 70, 160);
    order(w, 'garrison', [u], { bunker: home.id });
    told(w);
    walk(w, [u], 90, 90);
    expect(told(w)[0]).toMatch(/inside/);
    expect(w.jobs(u)).toBe(2);
    run(w, 40, () => u.inside >= 0);
    expect(u.inside).toBe(home.id);
    expect(w.jobs(u)).toBe(0);
  });

  it('walks past a bunker that has filled up in the meantime', () => {
    const w = quiet();
    const home = w.structures[0];
    const u = spawn(w, UT.Trooper, 60, 150);
    walk(w, [u], 70, 160);
    order(w, 'garrison', [u], { bunker: home.id });
    for (let i = 0; i < GARRISON.capacity; i++) spawn(w, UT.Trooper, home.x, home.y).inside = home.id;
    run(w, 40);
    expect([u.inside, u.order]).toEqual([-1, Order.Idle]);
  });

  it('digs Howitzers in where they arrive while the soldiers walk on', () => {
    const w = quiet();
    const guns = [spawn(w, UT.Howitzer, 60, 60), spawn(w, UT.Howitzer, 66, 60)];
    const men = [spawn(w, UT.Trooper, 60, 66), spawn(w, UT.Trooper, 63, 66)];
    walk(w, [...guns, ...men], 85, 60);
    order(w, 'deploy', [...guns, ...men], { on: true });
    told(w);
    walk(w, [...guns, ...men], 85, 85);
    expect(told(w)).toEqual([]); // somebody could do it
    run(w, 40);
    for (const g of guns) {
      expect(w.isDeployed(g)).toBe(true);
      expect(near(g, 85, 60)).toBeLessThan(8);
    }
    for (const m of men) expect(near(m, 85, 85)).toBeLessThan(5);
    walk(w, [guns[0]], 60, 85);
    expect(guns[0].order).toBe(Order.Move); // dug in and done: free for new orders
  });

  it('holds the spot at the end of a walk', () => {
    const w = quiet();
    const u = spawn(w, UT.Trooper, 60, 60);
    walk(w, [u], 75, 60);
    order(w, 'stop', [u], { hold: true });
    expect([u.hold, w.jobs(u)]).toEqual([false, 2]);
    run(w, 10);
    expect([u.hold, u.order]).toEqual([true, Order.Idle]);
    expect(near(u, 75, 60)).toBeLessThan(0.1);
    order(w, 'stop', [u], {}); // Stop never waits
    expect(u.hold).toBe(false);
  });

  it('patrols between the end of a walk and there, until it gets something else to do', () => {
    const w = quiet();
    const u = spawn(w, UT.Trooper, 40, 60);
    walk(w, [u], 60, 60);
    order(w, 'patrol', [u], { x: 80, y: 60 });
    expect(u.patrol).toBe(false);
    let turns = 0;
    let to = 80;
    run(w, 40, () => {
      if (near(u, to, 60) < 2) {
        turns++;
        to = to === 80 ? 60 : 80;
      }
      return turns >= 4;
    });
    expect(turns).toBe(4);
    expect(u.path).toHaveLength(1);
    order(w, 'patrol', [u], { x: 70, y: 75 }); // one more stop
    expect(u.path).toHaveLength(2);
    let there = false;
    run(w, 30, () => (there ||= near(u, 70, 75) < 2));
    expect(there).toBe(true);
    expect(u.patrol).toBe(true);
    const prey = spawn(w, UT.Builder, 40, 90, 1);
    order(w, 'attack', [u], { target: prey.id, isStruct: false });
    expect([u.patrol, w.jobs(u)]).toEqual([false, 2]);
    run(w, 40, () => u.order === Order.Idle);
    expect(prey.alive).toBe(false);
  });

  it('remembers a limited number of orders and says so', () => {
    const w = quiet();
    const u = spawn(w, UT.Trooper, 60, 60);
    for (let i = 0; i <= MAX_ORDERS; i++) walk(w, [u], 80 + i, 60);
    expect([w.jobs(u), told(w)]).toEqual([MAX_ORDERS + 1, []]);
    walk(w, [u], 60, 60);
    expect(w.jobs(u)).toBe(MAX_ORDERS + 1);
    expect(told(w)[0]).toContain(String(MAX_ORDERS));
    walk(w, [u], 60, 60, false);
    expect(w.jobs(u)).toBe(1);
  });
});

describe('orders with Shift: Builders', () => {
  const cost = STRUCT_STATS[ST.Sensor].cost;
  const build = (w: World, b: Unit, x: number, y: number, queue = true, type: StructType = ST.Sensor): boolean => w.issueBuild(0, b.id, type, x, y, queue);
  const finished = (w: World): number[] => w.structures.filter((s) => s.owner === 0 && s.type === ST.Sensor && s.built).map((s) => s.x);
  /** Free ground near the first player's corner. */
  const y = 130;

  it('places several buildings one after the other, paid when ordered', () => {
    const w = quiet();
    const b = spawn(w, UT.Builder, 40, y);
    expect([48.25, 58.25, 68.25].map((x) => build(w, b, x, y + 0.25))).toEqual([true, true, true]);
    walk(w, [b], 40, y);
    expect(w.players[0].minerals).toBe(10_000 - 3 * cost);
    expect(w.plannedBy(b).map((s) => s.x)).toEqual([48.25, 58.25, 68.25]);
    run(w, 25);
    expect(finished(w)).toEqual([48.25]);
    run(w, 55);
    expect(finished(w)).toEqual([48.25, 58.25, 68.25]);
    expect(w.jobs(b)).toBe(0);
    expect(near(b, 40, y)).toBeLessThan(1);
  });

  it('gives the money back for what was never placed: after Stop, a new order, or death', () => {
    for (const end of [
      (w: World, b: Unit) => order(w, 'stop', [b], {}),
      (w: World, b: Unit) => walk(w, [b], 40, y, false),
      (w: World, b: Unit) => w.killUnit(b, -1),
    ]) {
      const w = quiet();
      const b = spawn(w, UT.Builder, 40, y);
      for (const x of [48.25, 58.25, 68.25]) build(w, b, x, y + 0.25);
      run(w, 8); // the first one is being built
      const before = w.players[0].minerals;
      expect(w.structures.filter((s) => s.type === ST.Sensor)).toHaveLength(1);
      end(w, b);
      expect(w.players[0].minerals - before).toBeGreaterThanOrEqual(2 * cost);
      expect(w.players[0].minerals - before).toBeLessThan(2 * cost + 10); // and a little income
      expect(b.path).toHaveLength(0);
    }
  });

  it('goes on with the next one when a site turns out to be taken', () => {
    const w = quiet();
    const b = spawn(w, UT.Builder, 40, y);
    for (const x of [48.25, 58.25, 68.25]) build(w, b, x, y + 0.25);
    w.addStructure(0, ST.Turret, 58.25, y + 0.25, true);
    run(w, 60);
    expect(finished(w)).toEqual([48.25, 68.25]);
    expect(told(w)[0]).toMatch(/Can't build here/);
  });

  it('repairs one building after the other', () => {
    const w = quiet();
    const b = spawn(w, UT.Builder, 40, y);
    const sick = [50, 60].map((x) => w.addStructure(0, ST.Sensor, x, y, true));
    for (const s of sick) s.hp -= 500;
    for (const s of sick) expect(w.issueRepair(0, b.id, s.id, true)).toBe(true);
    expect(w.jobs(b)).toBe(2);
    run(w, 30, () => w.jobs(b) === 0);
    expect(sick.every((s) => s.hp >= s.maxHp)).toBe(true);
  });

  it('lets repairs that nobody ordered wait instead', () => {
    const w = quiet();
    w.players[0].autoRepair = true;
    const b = spawn(w, UT.Builder, 50, y);
    const sick = w.addStructure(0, ST.Sensor, 54, y, true);
    sick.hp = 1000;
    run(w, 3);
    expect([b.order, w.jobs(b)]).toEqual([Order.Repair, 0]);
    build(w, b, 40.25, y + 0.25);
    expect(b.order).toBe(Order.Build);
  });

  it('keeps a planned site free, for its own team only', () => {
    const w = quiet('teams');
    for (const f of w.fog.explored) f.fill(1);
    const b = spawn(w, UT.Builder, 40, y);
    build(w, b, 48.25, y + 0.25);
    build(w, b, 68.25, y + 0.25);
    const at = (player: number, x: number) => w.placementError(player, ST.Sensor, x, y + 0.25);
    expect(at(0, 68.25)).toMatch(/planned/);
    expect(at(1, 68.25)).toMatch(/planned/); // the partner
    expect([at(2, 48.25), at(2, 68.25)]).toEqual(['', '']);
    expect(build(w, b, 68.25, y + 0.25)).toBe(false);
  });

  it('says nothing about a building the player has never seen, until the Builder gets there', () => {
    const w = quiet('teams');
    for (const f of w.fog.explored) f.fill(1);
    const hidden = w.addStructure(2, ST.Bunker, 137.75, y + 0.25, true);
    hidden.makesUnits = false;
    w.players[0].minerals = STRUCT_STATS[ST.Bunker].cost;
    const b = spawn(w, UT.Builder, 90, y);
    run(w, 1);
    expect(w.structVisibilityFor(0, hidden)).toBe(0);
    expect(w.placementError(0, ST.Bunker, hidden.x, hidden.y)).toBe('');
    expect(w.placementError(3, ST.Bunker, hidden.x, hidden.y)).toMatch(/another building/); // its own team knows
    expect(build(w, b, hidden.x, hidden.y, false, ST.Bunker)).toBe(true);
    expect(w.players[0].minerals).toBe(0);
    told(w);
    run(w, 40, () => w.jobs(b) === 0);
    expect(told(w)).toEqual([expect.stringMatching(/Can't build here/)]);
    expect(w.players[0].minerals).toBeGreaterThanOrEqual(STRUCT_STATS[ST.Bunker].cost); // the money came back
    expect(w.placementError(0, ST.Bunker, hidden.x, hidden.y)).toMatch(/another building/);
  });

  it('can move a building it has not placed yet, with the money already spent', () => {
    const w = quiet();
    w.players[0].minerals = cost;
    const b = spawn(w, UT.Builder, 40, y);
    build(w, b, 58.25, y + 0.25, false);
    expect(w.players[0].minerals).toBe(0);
    expect(build(w, b, 70.25, y + 0.25)).toBe(false); // another one costs more
    expect(build(w, b, 59.25, y + 0.25, false)).toBe(true);
    expect([w.players[0].minerals, w.plannedBy(b)[0].x]).toEqual([0, 59.25]);
  });

  it('counts planned Howitzers and turrets', () => {
    const w = quiet();
    const b = spawn(w, UT.Builder, 40, y);
    w.structures[0].elite = true;
    build(w, b, 48.25, y + 0.25);
    expect(build(w, b, 60, y, true, ST.GunSite)).toBe(true);
    expect(w.howitzerCount(0)).toBe(1);
    expect(build(w, b, 70, y, true, ST.GunSite)).toBe(false);
    expect(build(w, b, 48, y - 10, true, ST.Turret)).toBe(true);
    told(w);
    expect(build(w, b, 48, y - 16, true, ST.Turret)).toBe(false);
    expect(told(w)[0]).toMatch(/One turret at a time/);
  });

  it('tries the next site even after it could not reach one', () => {
    const w = quiet();
    const b = spawn(w, UT.Builder, 60, y);
    // walled in: nothing outside can be reached
    for (const k of [-14, -7, 0, 7]) for (const [dx, dy] of [[k, -14], [14, k], [-k, 14], [-14, -k]]) w.addStructure(0, ST.Bunker, 60 + dx, y + dy, true);
    build(w, b, 90.25, y + 0.25);
    build(w, b, 54.25, y + 0.25);
    run(w, 40);
    expect(told(w)).toEqual(["Builder can't reach that spot"]);
    expect(finished(w)).toEqual([54.25]);
  });
});
