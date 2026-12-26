import { describe, expect, it } from 'vitest';
import {
  BUILD, CRYSTALS, GARRISON, NUKE, SHIELD, SIGHT_BLOCK, SIM_HZ, ST, STIM, STRUCT_ORDERS, STRUCT_STATS, TILE, TURRET, UNIT_STATS, UPGRADE_EFFECTS, UT,
} from '../src/config';
import { Order } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { bayAt, ringAt, startPositions } from '../src/sim/map';

function aliveOf(w: World, owner: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive && w.units[i].owner === owner) out.push(i);
  return out;
}

/** A world with no bunker production so tests control every unit. */
function quietWorld(): World {
  const w = new World({ humanPlayer: false });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1); // remove starting builders
  w.builderRespawns.length = 0;
  for (const p of w.players) p.minerals = 0;
  return w;
}

function spawnGroup(w: World, owner: number, type: number, x: number, y: number, n: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(w.spawnUnit(owner, type as 0, x + (i % 5) * 1.2, y + Math.floor(i / 5) * 1.2)!.id);
  return ids;
}

function run(w: World, seconds: number): void {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
}

describe('movement', () => {
  it('queued move orders are walked one after the other', () => {
    const w = quietWorld();
    const [id] = spawnGroup(w, 0, UT.Trooper, 40, 150, 1);
    w.issue({ t: 'move', player: 0, units: [id], x: 60, y: 150, attack: false });
    w.issue({ t: 'move', player: 0, units: [id], x: 60, y: 130, attack: false, queue: true });
    run(w, 3);
    expect(w.units[id].y).toBeCloseTo(150, 0);
    run(w, 15);
    expect(Math.hypot(w.units[id].x - 60, w.units[id].y - 130)).toBeLessThan(3);
    expect(w.units[id].order).toBe(Order.Idle);
  });

  it('a patrol goes back and forth until told to stop', () => {
    const w = quietWorld();
    const ids = spawnGroup(w, 0, UT.Trooper, 40, 150, 6);
    w.issue({ t: 'patrol', player: 0, units: ids, x: 65, y: 150 });
    const x = () => ids.reduce((sum, id) => sum + w.units[id].x, 0) / ids.length;
    let turns = 0;
    let far = false;
    for (let i = 0; i < 40; i++) {
      run(w, 1);
      if (!far && x() > 56) { far = true; turns++; }
      if (far && x() < 51) { far = false; turns++; }
    }
    expect(turns).toBeGreaterThanOrEqual(4);
    w.issue({ t: 'stop', player: 0, units: ids });
    run(w, 1);
    const at = x();
    run(w, 5);
    expect(x()).toBeCloseTo(at, 0);
  });

  it('new units follow every stop of a rally path', () => {
    const w = quietWorld();
    const s = w.structures.find((q) => q.owner === 0)!;
    s.makesUnits = true;
    w.issue({ t: 'rally', player: 0, x: s.x + 25, y: s.y, bunkers: [s.id] });
    w.issue({ t: 'rally', player: 0, x: s.x + 25, y: s.y - 30, bunkers: [s.id], queue: true });
    run(w, 1);
    const first = w.units.find((u) => u.alive && u.owner === 0)!;
    s.makesUnits = false;
    run(w, 25);
    expect(Math.hypot(first.x - (s.x + 25), first.y - (s.y - 30))).toBeLessThan(8);
    w.issue({ t: 'rally', player: 0, x: s.x + 10, y: s.y, bunkers: [s.id] });
    w.step();
    expect(s.rally.length).toBe(1);
  });

  describe('a rally onto a unit', () => {
    /** One new Trooper from a bunker that was told to send its soldiers after a unit. */
    function follower(before: (w: World, leader: number, bunker: number) => void = () => {}) {
      const w = quietWorld();
      const s = w.structures.find((q) => q.owner === 0)!;
      const [leader] = spawnGroup(w, 0, UT.Trooper, s.x + 20, s.y, 1);
      w.issue({ t: 'rally', player: 0, x: s.x + 20, y: s.y, unit: leader, bunkers: [s.id] });
      w.step();
      before(w, leader, s.id);
      s.makesUnits = true;
      const known = new Set(aliveOf(w, 0));
      while (aliveOf(w, 0).every((id) => known.has(id))) w.step();
      s.makesUnits = false;
      return { w, s, leader: w.units[leader], u: w.units[aliveOf(w, 0).find((id) => !known.has(id))!] };
    }
    const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

    it('new soldiers follow it wherever it goes, and wait beside it', () => {
      const { w, s, leader, u } = follower();
      run(w, 12);
      expect(apart(u, leader)).toBeLessThan(4);
      expect([u.vx, u.vy]).toEqual([0, 0]);
      w.issue({ t: 'move', player: 0, units: [leader.id], x: s.x + 20, y: s.y - 40, attack: false });
      run(w, 25);
      expect(leader.y).toBeLessThan(s.y - 38);
      expect(apart(u, leader)).toBeLessThan(4);
      expect(u.order).toBe(Order.Follow);
    });

    it('they walk past enemies without a shot', () => {
      const { w, leader, u } = follower();
      const [foe] = spawnGroup(w, 1, UT.Trooper, leader.x + 6, leader.y, 1);
      for (const v of [w.units[foe], leader, u]) v.hp = 1e6;
      run(w, 12);
      expect(u.order).toBe(Order.Follow);
      expect(u.target).toBe(-1);
    });

    it('when it falls, those on the way still walk to where it was, and later ones fight their way to the point', () => {
      const { w, leader, u } = follower();
      const { x, y } = leader;
      w.killUnit(leader, -1);
      run(w, 15);
      expect(apart(u, { x, y })).toBeLessThan(4);
      expect(u.order).toBe(Order.Idle);
      const late = follower((v, id) => v.killUnit(v.units[id], -1));
      expect(late.u.order).toBe(Order.AttackMove);
    });

    it('it ends when the leader goes into a bunker', () => {
      const { w, s, leader, u } = follower();
      w.issue({ t: 'garrison', player: 0, units: [leader.id], bunker: s.id });
      run(w, 20);
      expect(leader.inside).toBe(s.id);
      expect(u.order).toBe(Order.Idle);
    });

    it('with another stop they go on once they are there', () => {
      const { w, s, u } = follower((v, _, bunker) => {
        const home = v.structures[bunker];
        v.issue({ t: 'rally', player: 0, x: home.x + 20, y: home.y - 30, bunkers: [bunker], queue: true });
      });
      run(w, 25);
      expect(apart(u, { x: s.x + 20, y: s.y - 30 })).toBeLessThan(4);
    });

    it('an enemy is no leader', () => {
      const w = quietWorld();
      const s = w.structures.find((q) => q.owner === 0)!;
      const [foe] = spawnGroup(w, 1, UT.Trooper, s.x + 20, s.y, 1);
      w.issue({ t: 'rally', player: 0, x: s.x + 20, y: s.y, unit: foe, bunkers: [s.id] });
      w.step();
      expect(s.rally).toEqual([{ x: s.x + 20, y: s.y }]);
    });

    it('a crowd of followers comes to rest around it', () => {
      const w = quietWorld();
      const s = w.structures.find((q) => q.owner === 0)!;
      const [leader] = spawnGroup(w, 0, UT.Trooper, s.x + 30, s.y, 1);
      w.issue({ t: 'rally', player: 0, x: s.x + 30, y: s.y, unit: leader, bunkers: [s.id] });
      s.makesUnits = true;
      for (let i = 0; i < 100 && aliveOf(w, 0).length < 25; i++) run(w, 2);
      s.makesUnits = false;
      run(w, 15);
      const crowd = aliveOf(w, 0).filter((id) => id !== leader).map((id) => w.units[id]);
      expect(crowd.length).toBeGreaterThanOrEqual(20);
      expect(Math.max(...crowd.map((u) => apart(u, w.units[leader])))).toBeLessThan(14);
      expect(crowd.filter((u) => u.vx || u.vy).length).toBe(0);
    });
  });

  it('a move order reaches its destination and goes idle', () => {
    const w = quietWorld();
    const ids = spawnGroup(w, 0, UT.Trooper, 40, 150, 10);
    w.issue({ t: 'move', player: 0, units: ids, x: 70, y: 120, attack: false });
    run(w, 25);
    for (const id of ids) {
      const u = w.units[id];
      expect(u.order).toBe(Order.Idle);
      expect(Math.hypot(u.x - 70, u.y - 120)).toBeLessThan(10);
    }
  });

  it('a group walks around a building instead of getting stuck', () => {
    const w = quietWorld();
    const b = w.addStructure(0, ST.Depot, 100, 60, true);
    const ids = spawnGroup(w, 0, UT.Trooper, b.x - 8, b.y - 0.5, 5);
    w.issue({ t: 'move', player: 0, units: ids, x: b.x + 8, y: b.y, attack: false });
    run(w, 15);
    for (const id of ids) {
      const u = w.units[id];
      expect(Math.hypot(u.x - (b.x + 8), u.y - b.y)).toBeLessThan(7.5);
    }
  });

  it('units do not stack: separation keeps them apart', () => {
    const w = quietWorld();
    const ids = spawnGroup(w, 0, UT.Trooper, 100, 60, 30);
    w.issue({ t: 'move', player: 0, units: ids, x: 60, y: 60, attack: false });
    run(w, 20);
    let minD = Infinity;
    for (const a of ids) for (const b of ids) {
      if (a >= b) continue;
      const d = Math.hypot(w.units[a].x - w.units[b].x, w.units[a].y - w.units[b].y);
      minD = Math.min(minD, d);
    }
    expect(minD).toBeGreaterThan(UNIT_STATS[UT.Trooper].radius * 1.1); // a full gap is two radii, so the overlap stays small
  });
});

describe('combat', () => {
  it('plain move ignores enemies; attack-move fights them', () => {
    const w = quietWorld();
    const mine = spawnGroup(w, 0, UT.Trooper, 50, 100, 5);
    spawnGroup(w, 1, UT.Trooper, 62, 100, 5);
    w.issue({ t: 'move', player: 0, units: mine, x: 80, y: 100, attack: false });
    let shotsByMe = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      for (const e of w.events) if (e.t === 'shot' && e.owner === 0) shotsByMe++;
      w.events.length = 0;
    }
    expect(shotsByMe).toBe(0);

    const w2 = quietWorld();
    const mine2 = spawnGroup(w2, 0, UT.Trooper, 50, 100, 5);
    spawnGroup(w2, 1, UT.Trooper, 62, 100, 5);
    w2.issue({ t: 'move', player: 0, units: mine2, x: 80, y: 100, attack: true });
    let shots2 = 0;
    for (let i = 0; i < 60; i++) {
      w2.step();
      for (const e of w2.events) if (e.t === 'shot' && e.owner === 0) shots2++;
      w2.events.length = 0;
    }
    expect(shots2).toBeGreaterThan(0);
  });

  it('attack-move stops to fight, then resumes to the destination', () => {
    const w = quietWorld();
    const mine = spawnGroup(w, 0, UT.Brute, 40, 100, 10);
    spawnGroup(w, 1, UT.Trooper, 60, 100, 4);
    w.issue({ t: 'move', player: 0, units: mine, x: 90, y: 100, attack: true });
    run(w, 40);
    expect(aliveOf(w, 1).length).toBe(0);
    const survivors = mine.filter((id) => w.units[id].alive);
    expect(survivors.length).toBeGreaterThan(5);
    // a crowd stops in a loose blob: touching somebody who arrived counts from 8.7 away, and the last ones stand behind that
    for (const id of survivors) expect(Math.hypot(w.units[id].x - 90, w.units[id].y - 100)).toBeLessThan(11);
  });

  it('bonus damage depends on the target class, and armor is a flat amount off every shot', () => {
    const w = quietWorld();
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 14, 0, UT.Raider, 2);
    expect(t.hp).toBeCloseTo(200 - 2 * (14 + 7)); // light
    const b = w.spawnUnit(1, UT.Brute, 100, 70)!;
    w.damageUnit(b, 14, 0, UT.Raider, 2);
    expect(b.hp).toBeCloseTo(300 - 2 * (14 - 5));
    w.damageUnit(b, 50, 0, UT.Brute);
    expect(b.hp).toBeCloseTo(300 - 18 - (50 + 25 - 5)); // armored
  });

  it('hold position shoots what is in range but never chases', () => {
    const w = quietWorld();
    const h = w.spawnUnit(0, UT.Trooper, 60, 60)!;
    w.issue({ t: 'stop', player: 0, units: [h.id], hold: true });
    const range = w.unitRange(0, UT.Trooper);
    const e = w.spawnUnit(1, UT.Builder, 60 + range + 2.5, 60)!;
    run(w, 3);
    expect(h.x).toBeCloseTo(60, 3);
    expect(e.hp).toBe(225);
    e.x = e.px = 60 + range - 1;
    run(w, 1);
    expect(e.hp).toBeLessThan(225);
  });

  it('units target units before structures', () => {
    const w = quietWorld();
    const enemyBunker = w.structures[1]; // player 1 corner
    const mine = spawnGroup(w, 0, UT.Trooper, enemyBunker.x + 7, enemyBunker.y + 7, 3);
    const defender = w.spawnUnit(1, UT.Trooper, enemyBunker.x + 4, enemyBunker.y + 10)!;
    w.issue({ t: 'move', player: 0, units: mine, x: enemyBunker.x + 7, y: enemyBunker.y + 7.5, attack: true });
    run(w, 0.5);
    for (const id of mine) {
      const u = w.units[id];
      if (u.target >= 0) {
        expect(u.targetIsStruct).toBe(false);
        expect(u.target).toBe(defender.id);
      }
    }
  });

  it('stim costs health, needs research, and speeds up Troopers and Brutes only', () => {
    const w = quietWorld();
    const t = w.spawnUnit(0, UT.Trooper, 100, 60)!;
    const s = w.spawnUnit(0, UT.Sniper, 105, 60)!;
    w.issue({ t: 'stim', player: 0, units: [t.id, s.id] });
    w.step();
    expect(t.hp).toBe(200); // not researched
    w.players[0].upgrades.stim = 1;
    w.issue({ t: 'stim', player: 0, units: [t.id, s.id] });
    w.step();
    expect(t.hp).toBe(200 - STIM.hpCost);
    expect(s.hp).toBe(325);
    expect(t.stimUntil).toBeGreaterThan(w.tick);
  });
});

describe('bunkers', () => {
  it('every bunker makes one unit every 2 seconds, with extra cycles in the first 13', () => {
    const w = new World({ humanPlayer: false });
    const troopers = () => aliveOf(w, 0).filter((id) => w.units[id].type === UT.Trooper).length;
    run(w, 14.5);
    const early = troopers();
    expect(early).toBeGreaterThanOrEqual(13);
    expect(early).toBeLessThanOrEqual(16);
    run(w, 10);
    expect(troopers() - early).toBe(5);
  });

  it('pauses at the supply cap: 45 plus 5 per bunker', () => {
    const w = new World({ humanPlayer: false });
    for (const p of [1, 2, 3]) w.structures.find((s) => s.owner === p)!.makesUnits = false;
    run(w, 110);
    expect(w.players[0].supplyCap).toBe(50);
    expect(w.players[0].supplyUsed).toBe(50);
  });

  it('an elite bunker costs 1500, needs two bunkers, and makes stronger units', () => {
    const w = quietWorld();
    const home = w.structures[0];
    w.players[0].minerals = 1500;
    expect(w.issueStructOrder(0, home.id, 'elite')).toBe(false);
    const b = w.addStructure(0, ST.Bunker, TILE * 2.5, TILE * 7.5, true);
    b.makesUnits = false;
    w.recountPlayers();
    expect(w.issueStructOrder(0, b.id, 'elite')).toBe(true);
    expect(w.players[0].minerals).toBe(0);
    run(w, STRUCT_ORDERS.elite.time + 0.2);
    expect(b.elite).toBe(true);
    b.makesUnits = true;
    run(w, 2.1);
    const u = w.units.find((v) => v.alive && v.owner === 0)!;
    expect(u.elite).toBe(true);
    expect(u.hp).toBe(270);
  });

  it('a retired bunker stops making units and gives 5 more supply', () => {
    const w = new World({ humanPlayer: false });
    w.players[0].minerals = STRUCT_ORDERS.retire.cost;
    expect(w.issueStructOrder(0, w.structures[0].id, 'retire')).toBe(true);
    run(w, STRUCT_ORDERS.retire.time + 0.2);
    const n = aliveOf(w, 0).length;
    run(w, 6);
    expect(aliveOf(w, 0).length).toBe(n);
    expect(w.players[0].supplyCap).toBe(55);
  });

  it('infantry inside a bunker shoot out, cannot be hit, and come out on unload', () => {
    const w = quietWorld();
    const s = w.structures[0];
    const ids = spawnGroup(w, 0, UT.Trooper, s.x + 6, s.y - 6, 6);
    w.issue({ t: 'garrison', player: 0, units: ids, bunker: s.id });
    run(w, 6);
    expect(w.garrisonOf(s).length).toBe(GARRISON.capacity);
    const e = w.spawnUnit(1, UT.Builder, s.x, s.y - s.half - 13)!;
    run(w, 3);
    expect(e.hp).toBeLessThan(225);
    const inside = w.garrisonOf(s)[0];
    w.detonate(1, s.x, s.y);
    expect(inside.alive).toBe(true);
    w.issue({ t: 'unload', player: 0, bunkers: [s.id] });
    run(w, 0.2);
    expect(w.garrisonOf(s).length).toBe(0);
    expect(inside.inside).toBe(-1);
  });

  it('each bunker keeps its own rally point', () => {
    const w = quietWorld();
    const a = w.structures[0];
    const b = w.addStructure(0, ST.Bunker, TILE * 2.5, TILE * 7.5, true);
    w.issue({ t: 'rally', player: 0, x: 80, y: 120, bunkers: [b.id] });
    w.step();
    expect(b.rally).toEqual([{ x: 80, y: 120 }]);
    expect(a.rally).toEqual([]);
  });

  it('kill pays bounty to the killer', () => {
    const w = quietWorld();
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 1000, 0, UT.Trooper);
    expect(t.alive).toBe(false);
    expect(w.players[0].minerals).toBe(5);
  });

  it('soldiers walk around a bunker, not through it', () => {
    const w = quietWorld();
    const s = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
    const u = w.spawnUnit(0, UT.Trooper, s.x - 10, s.y)!;
    w.issue({ t: 'move', player: 0, units: [u.id], x: s.x + 10, y: s.y + 0.5, attack: false });
    for (let i = 0; i < 8 * SIM_HZ && u.x < s.x + 9; i++) {
      w.step();
      expect(w.distToStruct(s, u.x, u.y)).toBeGreaterThan(u.radius - 0.05);
    }
    expect(u.x).toBeGreaterThan(s.x + 9);
  });
});

describe('builder and economy', () => {
  function builderOf(w: World, owner: number) {
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && u.owner === owner && u.type === UT.Builder) return u;
    }
    throw new Error('no builder');
  }

  it('everyone starts with 50 minerals and earns 5 every 3 seconds', () => {
    const w = new World({ humanPlayer: false });
    for (const s of w.structures) s.makesUnits = false;
    expect(w.players[0].minerals).toBe(50);
    run(w, 30.1);
    expect(w.players[0].minerals).toBe(100);
  });

  it('builds a bunker in the second ring that makes Raiders; the price never rises', () => {
    const w = new World({ humanPlayer: false });
    const p = w.players[0];
    p.minerals = 2000;
    w.fog.explored[0].fill(1);
    const b = builderOf(w, 0);
    const [x, y] = World.snap(ST.Bunker, TILE * 2.5, TILE * 6.5);
    expect(w.issueBuild(0, b.id, ST.Bunker, x, y)).toBe(true);
    expect(p.minerals).toBe(1000);
    run(w, 75);
    const nb = w.structures.find((s) => s.owner === 0 && s.alive && s.x === x && s.y === y)!;
    expect(nb?.built).toBe(true);
    expect(nb.ring).toBe(1);
    expect(p.supplyCap).toBe(55);
    expect(STRUCT_STATS[ST.Bunker].cost).toBe(1000);
  });

  it('the tile under a bunker decides its ring; bunkers must fit in one tile and bays are off limits', () => {
    const w = new World({ humanPlayer: false });
    w.fog.explored[0].fill(1);
    const T = TILE;
    expect(ringAt(T * 0.5 + T, T * 7.5)).toBe(0); // outer tile next to the bottom-left bay
    expect(ringAt(T * 1.5, T * 6.5)).toBe(1);
    expect(ringAt(T * 2.5, T * 5.5)).toBe(2);
    expect(ringAt(T * 3.5, T * 4.5)).toBe(3);
    expect(w.placementError(0, ST.Bunker, T * 2 + 1, T * 6.5)).toMatch(/one tile/); // straddles two tiles
    expect(w.placementError(0, ST.Bunker, T * 0.5, T * 7.5)).toMatch(/bay/i);
    expect(w.placementError(0, ST.Depot, T * 0.5, T * 7.5)).toMatch(/bay/i);
    // units cannot walk into an upgrade bay
    const u = w.spawnUnit(0, UT.Trooper, T + 3, T * 7.5)!;
    w.issue({ t: 'move', player: 0, units: [u.id], x: T * 0.3, y: T * 7.5, attack: false });
    for (let i = 0; i < 6 * SIM_HZ; i++) {
      w.step();
      expect(bayAt(u.x, u.y)).toBe(-1);
    }
  });

  it('start bunkers are rotations of each other and sit in the outer ring', () => {
    const s = startPositions();
    const c = 100;
    for (let p = 0; p < 4; p++) {
      const [x, y] = s[p];
      const [nx, ny] = s[(p + 1) % 4];
      // a quarter turn clockwise on screen (y down): (dx, dy) -> (-dy, dx)
      expect(nx - c).toBeCloseTo(-(y - c));
      expect(ny - c).toBeCloseTo(x - c);
      expect(ringAt(x, y)).toBe(0);
    }
  });

  it('allows one bunker per tile, and no building on top of another', () => {
    const w = new World({ humanPlayer: false });
    const home = w.structures[0];
    expect(w.placementError(0, ST.Depot, home.x, home.y)).not.toBe('');
    expect(w.placementError(0, ST.Bunker, home.x + 8, home.y - 4)).not.toBe('');
    expect(w.placementError(0, ST.Sensor, home.x + 9, home.y)).toBe('');
  });

  it('cancelling a build before placement refunds it', () => {
    const w = new World({ humanPlayer: false });
    w.players[0].minerals = 500;
    w.fog.explored[0].fill(1);
    const b = builderOf(w, 0);
    expect(w.issueBuild(0, b.id, ST.Depot, 60, 160)).toBe(false); // needs two bunkers
    w.issueBuild(0, b.id, ST.Sensor, 60, 160);
    expect(w.players[0].minerals).toBe(375);
    w.issue({ t: 'stop', player: 0, units: [b.id] });
    w.step();
    expect(w.players[0].minerals).toBe(500);
  });

  it('crystals pay their value to whoever walks over them, once', () => {
    const w = quietWorld();
    const c = w.addCrystal(2, 100, 150);
    const u = w.spawnUnit(2, UT.Raider, c.x - 3, c.y)!;
    w.issue({ t: 'move', player: 2, units: [u.id], x: c.x + 6, y: c.y, attack: false });
    run(w, 2.5);
    expect(w.players[2].minerals).toBe(CRYSTALS[2].value);
    expect(w.crystals.includes(c)).toBe(false);
  });

  it('crystals drop at random spots from 1:30 on, all blue at first', () => {
    const w = quietWorld();
    run(w, 89);
    expect(w.crystals.length).toBe(0);
    run(w, 91);
    expect(w.crystals.length).toBeGreaterThan(0);
    expect(w.crystals.every((c) => c.kind === 0)).toBe(true);
  });

  it('a big group ordered onto a crystal collects it even though it stops in a blob', () => {
    const w = quietWorld();
    const c = w.addCrystal(1, 100, 150);
    const ids = spawnGroup(w, 2, UT.Trooper, c.x - 12, c.y, 16);
    w.issue({ t: 'move', player: 2, units: ids, x: c.x, y: c.y, attack: false });
    run(w, 12);
    expect(w.crystals.includes(c)).toBe(false);
    expect(w.players[2].minerals).toBeGreaterThanOrEqual(CRYSTALS[1].value);
  });

  it('auto-repair is off until switched on, and repairs cost a little', () => {
    const w = new World({ humanPlayer: false });
    const home = w.structures[0];
    home.hp = 40000;
    run(w, 3);
    expect(home.hp).toBe(40000);
    w.players[0].autoRepair = true;
    w.players[0].minerals = 1000;
    run(w, 8);
    expect(home.hp).toBeGreaterThan(40000);
    expect(w.players[0].minerals).toBeLessThan(1000 + 15);
  });

  it('a dead builder comes back free after a few seconds', () => {
    const w = new World({ humanPlayer: false });
    const b = builderOf(w, 0);
    const m = w.players[0].minerals;
    w.killUnit(b, 1);
    run(w, BUILD.builderRespawn - 0.5);
    expect(() => builderOf(w, 0)).toThrow();
    run(w, 1);
    expect(builderOf(w, 0).alive).toBe(true);
    expect(w.players[0].minerals).toBeLessThanOrEqual(m + 10);
  });

  it('a Howitzer needs an elite bunker, takes 90 seconds, and arrives deployed', () => {
    const w = new World({ humanPlayer: false });
    for (const s of w.structures) s.makesUnits = false;
    w.fog.explored[0].fill(1);
    w.players[0].minerals = 1500;
    const b = builderOf(w, 0);
    const [x, y] = World.snap(ST.GunSite, 60, 180);
    expect(w.issueBuild(0, b.id, ST.GunSite, x, y)).toBe(false);
    w.structures[0].elite = true;
    expect(w.issueBuild(0, b.id, ST.GunSite, x, y)).toBe(true);
    run(w, 105);
    const gun = w.units.find((u) => u.alive && u.type === UT.Howitzer)!;
    expect(gun).toBeTruthy();
    expect(gun.siegeGoal).toBe(1);
    expect(w.requirementError(0, ST.GunSite)).not.toBe(''); // one at a time
  });

  it('a sentry turret works at once, burns out after a minute, and has a cooldown', () => {
    const w = new World({ humanPlayer: false });
    for (const s of w.structures) s.makesUnits = false;
    w.players[0].minerals = 1000;
    const b = builderOf(w, 0);
    expect(w.issueBuild(0, b.id, ST.Turret, b.x + 8, b.y - 4)).toBe(true);
    run(w, 1);
    const t = w.structures.find((s) => s.alive && s.type === ST.Turret)!;
    expect(t.built).toBe(true);
    expect(w.issueBuild(0, b.id, ST.Turret, b.x + 14, b.y - 4)).toBe(false);
    const e = w.spawnUnit(1, UT.Brute, t.x + 10, t.y)!;
    run(w, 3);
    expect(e.alive).toBe(false);
    run(w, TURRET.life);
    expect(t.alive).toBe(false);
  });

  it('a shield tower takes a flat 6 off every shot', () => {
    const w = quietWorld();
    w.addStructure(0, ST.Shield, 100, 60, true);
    w.structVersion++;
    const inside = w.spawnUnit(0, UT.Trooper, 103, 60)!;
    const outside = w.spawnUnit(0, UT.Trooper, 140, 60)!;
    w.damageUnit(inside, 30, 1, UT.Trooper);
    w.damageUnit(outside, 30, 1, UT.Trooper);
    expect(inside.hp - outside.hp).toBeCloseTo(SHIELD.armor);
  });

  it('a player without bunkers is eliminated, their units die, and the last player wins', () => {
    const w = new World({ humanPlayer: false });
    for (const pid of [1, 2, 3]) {
      for (const s of w.structures) if (s.owner === pid && s.alive) w.destroyStruct(s, 0);
    }
    w.step();
    expect(w.players[1].alive).toBe(false);
    expect(w.winner).toBe(0);
    for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive) expect(w.units[i].owner).toBe(0);
    expect(w.players[0].minerals).toBe(50 + 3 * STRUCT_STATS[ST.Bunker].bounty);
  });
});

describe('upgrades', () => {
  it('weapons help all infantry by 1 per level; each level costs 25 more, up to 30', () => {
    const w = quietWorld();
    w.players[0].minerals = 1e6;
    expect(w.upgradeCostFor(0, 'weapons')).toBe(25);
    expect(w.issueUpgrade(0, 'weapons')).toBe(true);
    expect(w.upgradeCostFor(0, 'weapons')).toBe(50);
    expect(w.unitDamage(0, UT.Trooper)).toBe(31);
    expect(w.unitDamage(0, UT.Sniper)).toBe(51);
    for (let i = 0; i < 40; i++) w.issueUpgrade(0, 'weapons');
    expect(w.players[0].level('weapons')).toBe(30);
    expect(w.upgradeCostFor(0, 'weapons')).toBe(-1);
  });

  it('armor takes 1 off per shot and per level, and a shot always does something', () => {
    const w = quietWorld();
    w.players[1].minerals = 1e6;
    for (let i = 0; i < 10; i++) w.issueUpgrade(1, 'armor');
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 30, 0, UT.Trooper);
    expect(t.hp).toBeCloseTo(180);
    w.damageUnit(t, 5, 0, UT.Brute);
    expect(t.hp).toBeLessThan(180);
    expect(t.hp).toBeGreaterThan(179);
  });

  it('research needs the unit it is for, applies at once, and is bought once', () => {
    const w = quietWorld();
    w.players[0].minerals = 1e5;
    const t = w.spawnUnit(0, UT.Trooper, 100, 60)!;
    expect(w.issueUpgrade(0, 'combatShield')).toBe(true);
    expect(t.hp).toBe(220);
    expect(w.issueUpgrade(0, 'combatShield')).toBe(false);
    expect(w.issueUpgrade(0, 'nitro')).toBe(false); // no Raiders yet
    w.spawnUnit(0, UT.Raider, 100, 70);
    const before = w.unitSpeed(0, UT.Raider);
    expect(w.issueUpgrade(0, 'nitro')).toBe(true);
    expect(w.unitSpeed(0, UT.Raider)).toBeCloseTo(before + UPGRADE_EFFECTS.nitroSpeed);
  });

  it('automatic buying spends as soon as there is enough', () => {
    const w = quietWorld();
    w.players[0].autoBuy.add('armor');
    w.players[0].minerals = 80;
    run(w, 2);
    expect(w.players[0].level('armor')).toBe(2); // 25 + 50
  });

  it('cannot buy without minerals', () => {
    const w = quietWorld();
    expect(w.issueUpgrade(0, 'weapons')).toBe(false);
    expect(w.players[0].level('weapons')).toBe(0);
  });
});

describe('fog of war', () => {
  it('enemy units are hidden until in sight, explored areas stay explored', () => {
    const w = quietWorld();
    const enemy = w.spawnUnit(1, UT.Trooper, 100, 100)!;
    run(w, 0.2);
    expect(w.unitVisibleTo(0, enemy)).toBe(false);
    const scout = w.spawnUnit(0, UT.Raider, 90, 100)!;
    run(w, 0.2);
    expect(w.unitVisibleTo(0, enemy)).toBe(true);
    expect(w.fog.isExplored(0, 95, 100)).toBe(true);
    w.killUnit(scout, -1);
    run(w, 0.2);
    expect(w.unitVisibleTo(0, enemy)).toBe(false);
    expect(w.fog.isExplored(0, 95, 100)).toBe(true);
  });

  it('the watchtower grants wide vision to whoever stands next to it', () => {
    const w = quietWorld();
    const far = w.spawnUnit(1, UT.Trooper, 100, 145)!;
    w.spawnUnit(0, UT.Trooper, 104, 100);
    run(w, 0.3);
    expect(w.watchtowerController()).toBe(0);
    expect(w.unitVisibleTo(0, far)).toBe(true);
    expect(w.unitVisibleTo(2, far)).toBe(false);
  });

  it('nobody sees through the steam around the center zone', () => {
    const w = quietWorld();
    const y = 100 + SIGHT_BLOCK.half;
    const inside = w.spawnUnit(1, UT.Trooper, 80, y - 6)!;
    w.spawnUnit(0, UT.Trooper, 80, y + 6);
    w.issue({ t: 'stop', player: 0, units: aliveOf(w, 0), hold: true });
    w.issue({ t: 'stop', player: 1, units: [inside.id], hold: true });
    w.fog.update(w.units, w.unitHigh, w.structures, [true, true, true, true]);
    expect(w.unitVisibleTo(0, inside)).toBe(false);
  });

  it('sensor towers reveal enemy units through fog', () => {
    const w = quietWorld();
    w.addStructure(0, ST.Sensor, 60, 140, true);
    const enemy = w.spawnUnit(1, UT.Trooper, 60, 100)!;
    run(w, 0.2);
    expect(w.fog.isVisible(0, enemy.x, enemy.y)).toBe(false);
    expect(w.unitVisibleTo(0, enemy)).toBe(true);
  });

  it('enemy structures are remembered after being seen', () => {
    const w = quietWorld();
    const enemyBunker = w.structures[2];
    expect(w.structVisibilityFor(0, enemyBunker)).toBe(0);
    const scout = w.spawnUnit(0, UT.Raider, enemyBunker.x - 8, enemyBunker.y + 8)!;
    run(w, 0.2);
    expect(w.structVisibilityFor(0, enemyBunker)).toBe(1);
    w.killUnit(scout, -1);
    run(w, 0.2);
    expect(w.structVisibilityFor(0, enemyBunker)).toBe(2);
  });
});

describe('nuke', () => {
  it('everyone has one; the builder calls it from range; it hits everything at once and pays for enemy kills', () => {
    const w = quietWorld();
    const b = w.spawnUnit(0, UT.Builder, 75, 60)!;
    w.fog.explored[0].fill(1);
    const own = w.spawnUnit(0, UT.Brute, 100, 60)!;
    const near = w.spawnUnit(1, UT.Trooper, 101, 60)!;
    const out = w.spawnUnit(1, UT.Trooper, 100 + NUKE.radius + 2, 60)!;
    for (const u of [own, near, out]) u.cooldown = 1e9;
    expect(w.players[0].nukes).toBe(1);
    expect(w.issueNuke(0, 100, 60)).toBe(true);
    run(w, 0.3 + NUKE.warning);
    expect(own.alive).toBe(false);
    expect(near.alive).toBe(false);
    expect(out.alive).toBe(true);
    expect(b.alive).toBe(true);
    expect(w.players[0].minerals).toBe(5);
    expect(w.issueNuke(0, 100, 60)).toBe(false); // used up
    w.players[0].minerals = NUKE.cost;
    expect(w.issueBuyNuke(0)).toBe(true);
    expect(w.players[0].minerals).toBe(0);
    w.players[0].minerals = NUKE.cost;
    expect(w.issueBuyNuke(0)).toBe(false); // one at a time
    expect(w.players[0].minerals).toBe(NUKE.cost);
    run(w, NUKE.armTime - 1);
    expect(w.players[0].nukes).toBe(0);
    run(w, 1.1);
    expect(w.players[0].nukes).toBe(1);
    expect(w.issueBuyNuke(0)).toBe(false); // and only one held
  });

  it('a builder that is too far away walks into range first', () => {
    const w = quietWorld();
    const b = w.spawnUnit(0, UT.Builder, 40, 60)!;
    w.fog.explored[0].fill(1);
    expect(w.issueNuke(0, 40 + NUKE.castRange + 10, 60)).toBe(true);
    run(w, 0.5);
    expect(w.players[0].nukes).toBe(1);
    run(w, 4);
    expect(w.players[0].nukes).toBe(0);
    expect(b.x).toBeGreaterThan(45);
  });

  it('takes 15 percent off a bunker', () => {
    const w = quietWorld();
    const b = w.structures[1];
    w.detonate(0, b.x, b.y);
    expect(b.hp).toBeCloseTo(b.maxHp * 0.85);
  });
});
