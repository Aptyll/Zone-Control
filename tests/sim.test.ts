import { describe, expect, it } from 'vitest';
import { ST, TILE, UT } from '../src/config';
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
  for (const s of w.structures) s.spawnTimer = 1e9;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1); // remove starting builders
  for (const p of w.players) p.noBuilderSince = -1e9; // and let the replacement timer never matter
  return w;
}

function spawnGroup(w: World, owner: number, type: number, x: number, y: number, n: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(w.spawnUnit(owner, type as 0, x + (i % 5) * 1.2, y + Math.floor(i / 5) * 1.2)!.id);
  return ids;
}

function run(w: World, seconds: number): void {
  for (let i = 0; i < seconds * 30; i++) w.step();
}

describe('movement', () => {
  it('a move order reaches its destination and goes idle', () => {
    const w = quietWorld();
    const ids = spawnGroup(w, 0, UT.Trooper, 40, 150, 10);
    w.issue({ t: 'move', player: 0, units: ids, x: 70, y: 120, attack: false });
    run(w, 25);
    for (const id of ids) {
      const u = w.units[id];
      expect(u.order).toBe(Order.Idle);
      expect(Math.hypot(u.x - 70, u.y - 120)).toBeLessThan(6);
    }
  });

  it('flow field paths around a building instead of getting stuck', () => {
    const w = quietWorld();
    const b = w.addStructure(0, ST.Depot, 100, 60, true);
    const ids = spawnGroup(w, 0, UT.Trooper, b.x - 8, b.y - 0.5, 5);
    w.issue({ t: 'move', player: 0, units: ids, x: b.x + 8, y: b.y, attack: false });
    run(w, 15);
    for (const id of ids) {
      const u = w.units[id];
      expect(Math.hypot(u.x - (b.x + 8), u.y - b.y)).toBeLessThan(4);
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
    expect(minD).toBeGreaterThan(0.6); // radius 0.55 each, overlap stays small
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
    for (const id of survivors) expect(Math.hypot(w.units[id].x - 90, w.units[id].y - 100)).toBeLessThan(6);
  });

  it('counter multiplier: Raiders deal 1.5x to Troopers', () => {
    const w = quietWorld();
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 8, 0, UT.Raider);
    expect(t.hp).toBeCloseTo(50 - 12);
    const b = w.spawnUnit(1, UT.Brute, 100, 70)!;
    w.damageUnit(b, 8, 0, UT.Raider);
    expect(b.hp).toBeCloseTo(125 - (8 - 1)); // no bonus, minus Brute base armor 1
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

  it('no friendly fire from splash', () => {
    const w = quietWorld();
    const ally = w.spawnUnit(0, UT.Trooper, 100, 100)!;
    const enemy = w.spawnUnit(1, UT.Trooper, 100.5, 100)!;
    enemy.cooldown = 1e9; // the enemy never shoots back, so any ally damage would be splash
    w.spawnUnit(0, UT.Howitzer, 90, 100);
    run(w, 4);
    expect(ally.hp).toBe(50);
    expect(enemy.hp).toBeLessThan(50);
  });
});

describe('bunkers', () => {
  it('spawn on their timer and pause at the supply cap', () => {
    const w = new World({ humanPlayer: false });
    run(w, 10.5);
    // 2s interval, first unit after 0.5s => 5 or 6 Troopers in 10.5s
    const n = aliveOf(w, 0).filter((id) => w.units[id].type === UT.Trooper).length;
    expect(n).toBeGreaterThanOrEqual(5);
    expect(n).toBeLessThanOrEqual(6);
    const p = w.players[0];
    p.supplyCap = p.supplyUsed; // force cap
    const before = aliveOf(w, 0).length;
    // recount would restore the cap, so freeze it by stepping manually without recount
    for (let i = 0; i < 90; i++) w.step();
    expect(aliveOf(w, 0).length).toBe(before);
  });

  it('kill pays bounty to the killer', () => {
    const w = quietWorld();
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 1000, 0, UT.Trooper);
    expect(t.alive).toBe(false);
    expect(w.players[0].minerals).toBe(2);
  });

  it('bunker footprint blocks the flow field', () => {
    const w = quietWorld();
    const s = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
    w.getField(100, 100);
    const c = w.flow.cellOf(s.x, s.y);
    expect(w.blocked[c]).toBe(1);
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

  it('builds a bunker in the second ring that spawns Raiders, and the next bunker costs more', () => {
    const w = new World({ humanPlayer: false });
    const p = w.players[0];
    p.minerals = 1000;
    w.fog.explored[0].fill(1);
    const b = builderOf(w, 0);
    expect(w.structCost(0, ST.Bunker)).toBe(300); // D8: first extra bunker costs the base price
    expect(w.issueBuild(0, b.id, ST.Bunker, 37, 162)).toBe(true);
    expect(p.minerals).toBe(700);
    expect(w.structCost(0, ST.Bunker)).toBe(350); // pending bunker counts
    run(w, 35);
    const nb = w.structures.find((s) => s.owner === 0 && s.alive && s.x === 37 && s.y === 162)!;
    expect(nb).toBeTruthy();
    expect(nb.built).toBe(true);
    expect(nb.ring).toBe(1);
    expect(p.supplyCap).toBe(60);
    run(w, 4);
    let raiders = 0;
    for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive && w.units[i].owner === 0 && w.units[i].type === UT.Raider) raiders++;
    expect(raiders).toBeGreaterThan(0);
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
    for (let i = 0; i < 6 * 30; i++) {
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

  it('rejects placement on top of another building or too close to a bunker', () => {
    const w = new World({ humanPlayer: false });
    const home = w.structures[0];
    expect(w.placementError(0, ST.Depot, home.x, home.y)).not.toBe('');
    expect(w.placementError(0, ST.Bunker, home.x + 9, home.y)).toMatch(/bunker/i);
    expect(w.placementError(0, ST.Depot, home.x + 9, home.y)).toBe('');
  });

  it('cancelling a build before placement refunds it', () => {
    const w = new World({ humanPlayer: false });
    w.players[0].minerals = 500;
    w.fog.explored[0].fill(1);
    const b = builderOf(w, 0);
    w.issueBuild(0, b.id, ST.Depot, 60, 160);
    expect(w.players[0].minerals).toBe(400);
    w.issue({ t: 'stop', player: 0, units: [b.id] });
    w.step();
    expect(w.players[0].minerals).toBe(500);
  });

  it('crystals pay their value to the unit that walks over them and respawn later', () => {
    const w = quietWorld();
    const c = w.crystals.find((c) => c.kind === 2)!;
    const u = w.spawnUnit(2, UT.Raider, c.x - 3, c.y)!;
    w.issue({ t: 'move', player: 2, units: [u.id], x: c.x + 6, y: c.y, attack: false });
    run(w, 3);
    expect(w.players[2].minerals).toBe(250);
    expect(c.present).toBe(false);
    run(w, 101);
    expect(c.present).toBe(true);
  });

  it('a big group ordered onto a crystal collects it even though it stops in a blob', () => {
    const w = quietWorld();
    const c = w.crystals.find((c) => c.kind === 1)!;
    const ids = spawnGroup(w, 2, UT.Trooper, c.x - 12, c.y, 16);
    w.issue({ t: 'move', player: 2, units: ids, x: c.x, y: c.y, attack: false });
    run(w, 12);
    expect(c.present).toBe(false);
    expect(w.players[2].minerals).toBe(100);
  });

  it('builder repairs damaged structures and produces a Howitzer', () => {
    const w = new World({ humanPlayer: false });
    const home = w.structures[0];
    home.hp = 4000;
    const b = builderOf(w, 0);
    run(w, 5);
    expect(home.hp).toBeGreaterThan(4000); // auto repair while idle nearby
    w.players[0].minerals = 200;
    expect(w.issueProduce(0, b.id, UT.Howitzer)).toBe(true);
    run(w, 9);
    let tanks = 0;
    for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive && w.units[i].type === UT.Howitzer) tanks++;
    expect(tanks).toBe(1);
  });

  it('shield tower aura reduces damage taken', () => {
    const w = quietWorld();
    w.addStructure(0, ST.Shield, 100, 60, true);
    w.structVersion++;
    const inside = w.spawnUnit(0, UT.Trooper, 103, 60)!;
    const outside = w.spawnUnit(0, UT.Trooper, 140, 60)!;
    w.damageUnit(inside, 10, 1, UT.Sniper);
    w.damageUnit(outside, 10, 1, UT.Sniper);
    expect(50 - inside.hp).toBeLessThan(50 - outside.hp);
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
    expect(w.players[0].minerals).toBe(3 * 150);
  });
});

describe('upgrades', () => {
  it('weapon upgrades raise damage and costs rise per level', () => {
    const w = quietWorld();
    w.players[0].minerals = 10000;
    const c0 = w.upgradeCostFor(0, 'w0');
    expect(w.issueUpgrade(0, 'w0')).toBe(true);
    expect(w.upgradeCostFor(0, 'w0')).toBeGreaterThan(c0);
    expect(w.unitDamage(0, UT.Trooper)).toBe(7);
    for (let i = 0; i < 20; i++) w.issueUpgrade(0, 'w0');
    expect(w.players[0].level('w0')).toBe(10);
    expect(w.upgradeCostFor(0, 'w0')).toBe(-1);
  });

  it('armor upgrades reduce damage by percentage, never to zero', () => {
    const w = quietWorld();
    w.players[1].minerals = 100000;
    for (let i = 0; i < 10; i++) w.issueUpgrade(1, 'a0');
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 6, 0, UT.Trooper);
    expect(50 - t.hp).toBeCloseTo(3); // 6 / (1 + 0.1 * 10)
  });

  it('research applies instantly to existing units', () => {
    const w = quietWorld();
    w.players[0].minerals = 10000;
    const t = w.spawnUnit(0, UT.Trooper, 100, 60)!;
    const r = w.spawnUnit(0, UT.Raider, 100, 70)!;
    w.issueUpgrade(0, 'combatShield');
    expect(t.hp).toBe(70);
    expect(w.maxHp(0, UT.Trooper)).toBe(70);
    w.issueUpgrade(0, 'nitro');
    expect(w.unitSpeed(0, UT.Raider)).toBeCloseTo(6.5);
    w.issueUpgrade(0, 'stim');
    expect(w.unitCooldownTicks(0, UT.Trooper)).toBe(Math.round(0.6 * 30 / 1.5));
    w.issueUpgrade(0, 'siegeRange');
    expect(w.unitRange(0, UT.Howitzer)).toBe(15);
    expect(w.issueUpgrade(0, 'stim')).toBe(false); // one-time
    void r;
  });

  it('bunker plating raises existing bunker health', () => {
    const w = quietWorld();
    w.players[0].minerals = 10000;
    const b = w.structures[0];
    w.issueUpgrade(0, 'bunkerHp');
    expect(b.maxHp).toBe(5500);
    expect(b.hp).toBe(5500);
  });

  it('cannot buy without minerals', () => {
    const w = quietWorld();
    expect(w.issueUpgrade(0, 'w0')).toBe(false);
    expect(w.players[0].level('w0')).toBe(0);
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
    const far = w.spawnUnit(1, UT.Trooper, 100, 140)!;
    w.spawnUnit(0, UT.Trooper, 103, 100);
    run(w, 0.2);
    expect(w.watchtowerController()).toBe(0);
    expect(w.unitVisibleTo(0, far)).toBe(true);
    expect(w.unitVisibleTo(2, far)).toBe(false);
  });

  it('sensor towers reveal enemy units through fog', () => {
    const w = quietWorld();
    w.addStructure(0, ST.Sensor, 60, 140, true);
    const enemy = w.spawnUnit(1, UT.Trooper, 60, 105)!;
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
  it('has a warning, damages everything with linear falloff, pays bounty, and goes on cooldown', () => {
    const w = quietWorld();
    w.spawnUnit(0, UT.Builder, 20, 20);
    w.tick = 180 * 30; // past the first-nuke delay
    w.players[0].nukeReadyTick = 0;
    const own = w.spawnUnit(0, UT.Brute, 100, 60)!;
    const enemyNear = w.spawnUnit(1, UT.Trooper, 101, 60)!;
    const enemyEdge = w.spawnUnit(1, UT.Howitzer, 100 + 12.6, 60)!; // 90% of radius: 750 damage
    const enemyOut = w.spawnUnit(1, UT.Trooper, 100 + 15, 60)!;
    own.cooldown = enemyNear.cooldown = enemyEdge.cooldown = enemyOut.cooldown = 1e9;
    expect(w.issueNuke(0, 100, 60)).toBe(true);
    expect(w.issueNuke(0, 100, 60)).toBe(false); // cooldown
    expect(w.nukeCooldownLeft(0)).toBeGreaterThan(89);
    run(w, 2.9);
    expect(own.alive && enemyNear.alive).toBe(true); // still warning
    run(w, 0.2);
    expect(own.alive).toBe(false); // hits your own units too
    expect(enemyNear.alive).toBe(false);
    expect(enemyEdge.alive).toBe(false);
    expect(enemyOut.alive).toBe(true);
    expect(w.players[0].minerals).toBe(2 + 15); // bounty for enemy kills only
  });

  it('cannot be used before the first-nuke delay', () => {
    const w = new World({ humanPlayer: false });
    expect(w.issueNuke(0, 100, 100)).toBe(false);
  });

  it('structures take the configured share of nuke damage', () => {
    const w = quietWorld();
    const b = w.structures[1];
    w.detonate(0, b.x, b.y);
    expect(b.hp).toBeCloseTo(5000 - 7500 * 0.15);
  });
});
