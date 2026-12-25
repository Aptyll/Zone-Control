import { describe, expect, it } from 'vitest';
import { COMBAT, GARRISON, MAP, SIEGE, SIGHT_BLOCK, SIM_HZ, ST, TURRET, UT, type UnitType } from '../src/config';
import { Order, type Unit } from '../src/sim/entities';
import { gap } from '../src/sim/targeting';
import { World } from '../src/sim/world';

const X = 100;
const Y = 45; // open ground, away from every bunker

/** No bunker production and no builders. Nobody shoots unless a test lets them: `calm` units have an endless cooldown. */
function field(): World {
  const w = new World({ humanPlayer: false });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  for (const p of w.fog.explored) p.fill(1);
  return w;
}
const add = (w: World, owner: number, type: UnitType, x: number, y = Y) => w.spawnUnit(owner, type, x, y)!;
const calm = (u: Unit) => {
  u.cooldown = 1e9;
  return u;
};
const hold = (w: World, ...units: Unit[]) => w.issue({ t: 'stop', player: units[0].owner, units: units.map((u) => u.id), hold: true });
const attack = (w: World, x: number, ...units: Unit[]) => w.issue({ t: 'move', player: units[0].owner, units: units.map((u) => u.id), x, y: Y, attack: true });
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
};

describe('choosing targets', () => {
  it('a soldier on Hold answers an enemy that shoots it from its longest range', () => {
    for (const type of [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper]) {
      const w = field();
      const a = add(w, 0, type, X);
      const b = add(w, 1, type, X + 30);
      hold(w, a);
      attack(w, X, b);
      run(w, 25);
      expect(a.alive && b.alive).toBe(false);
      expect((a.alive ? a : b).hp).toBeLessThan(w.maxHp(0, type) / 2); // even fight: the winner is badly hurt too
    }
  });

  it('prefers a soldier over a Builder that stands closer', () => {
    const w = field();
    const me = calm(add(w, 0, UT.Trooper, X));
    add(w, 1, UT.Builder, X + 5);
    run(w, 0.5);
    expect(w.targetOf(me)).toMatchObject({ type: UT.Builder });
    const foe = calm(add(w, 1, UT.Trooper, X + 11));
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(foe);
  });

  it('takes a Builder that repairs a Howitzer as seriously as the Howitzer', () => {
    const w = field();
    const me = calm(add(w, 0, UT.Trooper, X));
    hold(w, me);
    const gun = calm(add(w, 1, UT.Howitzer, X, Y + 10));
    const builder = add(w, 1, UT.Builder, X, Y + 6);
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(gun);
    gun.hp /= 2;
    w.players[1].minerals = 1000;
    w.perform({ t: 'repairUnit', player: 1, builder: builder.id, unit: gun.id });
    me.target = -1;
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(builder);
  });

  it('stays on its target while that is in range, even when another comes closer', () => {
    const w = field();
    const me = calm(add(w, 0, UT.Trooper, X));
    const first = calm(add(w, 1, UT.Trooper, X + 10));
    hold(w, me);
    run(w, 0.5);
    calm(add(w, 1, UT.Trooper, X - 5));
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(first);
    first.x = first.px = X + 30;
    run(w, 0.5);
    expect(w.targetOf(me)).not.toBe(first);
  });

  it('treats sentry turrets and bunkers with soldiers inside like soldiers, and other buildings last', () => {
    const w = field();
    const me = calm(add(w, 0, UT.Trooper, X));
    hold(w, me);
    const depot = w.addStructure(1, ST.Depot, X, Y - 8, true);
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(depot);
    const bunker = w.addStructure(1, ST.Bunker, X + 13, Y, true);
    bunker.makesUnits = false;
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(bunker); // farther, but more important
    const foe = calm(add(w, 1, UT.Trooper, X, Y + 12));
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(foe);
    w.killUnit(foe, -1);
    calm(add(w, 1, UT.Trooper, bunker.x)).inside = bunker.id;
    calm(add(w, 1, UT.Trooper, X, Y + 12));
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(bunker); // now it shoots back, and it is closer than the soldier
    const turret = w.addStructure(1, ST.Turret, X, Y + 6, true);
    turret.cooldown = 1e9;
    w.destroyStruct(bunker, -1);
    run(w, 0.1);
    expect(w.targetOf(me)).toBe(turret);
  });

  it('has a new target the moment the old one dies', () => {
    const w = field();
    const me = calm(add(w, 0, UT.Trooper, X));
    attack(w, X + 40, me);
    const foes = [calm(add(w, 1, UT.Trooper, X + 9)), calm(add(w, 1, UT.Trooper, X + 10))];
    run(w, 0.5);
    for (let i = 0; i < 4; i++) { // whatever the phase of the regular look around
      const now = w.targetOf(me)!;
      expect(foes).toContain(now);
      const at = me.x;
      w.killUnit(now as Unit, 0);
      foes.push(calm(add(w, 1, UT.Trooper, X + 9)));
      w.step();
      expect(w.targetOf(me)).not.toBeNull();
      expect(me.x).toBe(at);
    }
  });

  it('loses a target that walks behind the steam', () => {
    const w = field();
    const edge = MAP.size / 2 - SIGHT_BLOCK.half;
    const me = calm(add(w, 0, UT.Trooper, X, edge - 5));
    hold(w, me);
    const foe = calm(add(w, 1, UT.Trooper, X, edge - 1));
    run(w, 0.5);
    expect(w.targetOf(me)).toBe(foe);
    foe.y = foe.py = foe.anchorY = edge + 5;
    run(w, 0.5);
    expect(gap(me, foe)).toBeLessThan(w.unitRange(0, UT.Trooper));
    expect(w.targetOf(me)).toBeNull();
  });
});

describe('guns that cannot move', () => {
  it('a sentry turret shoots buildings too', () => {
    const w = field();
    const t = w.addStructure(0, ST.Turret, X, Y, true);
    const depot = w.addStructure(1, ST.Depot, X + TURRET.range, Y, true);
    run(w, 1);
    expect(w.targetOf(t)).toBe(depot);
    expect(depot.hp).toBeLessThan(depot.maxHp);
  });

  it('soldiers in a bunker shoot as often as outside', () => {
    const w = field();
    const b = w.addStructure(0, ST.Bunker, X, Y, true);
    b.makesUnits = false;
    const me = add(w, 0, UT.Trooper, b.x);
    me.inside = b.id;
    const foe = calm(add(w, 1, UT.Brute, b.x + b.half + w.unitRange(0, UT.Trooper) + GARRISON.rangeBonus));
    hold(w, foe);
    foe.hp = 1e6;
    let shots = 0;
    for (let i = 0; i < 20 * SIM_HZ; i++) {
      w.step();
      shots += w.events.filter((e) => e.t === 'shot').length;
      w.events.length = 0;
    }
    expect(shots).toBeGreaterThanOrEqual(Math.floor((20 * SIM_HZ) / w.unitCooldownTicks(0, UT.Trooper)) - 1);
  });

  it('a deployed Howitzer looks past what stands in its dead zone', () => {
    const w = field();
    const gun = add(w, 0, UT.Howitzer, X);
    w.issue({ t: 'deploy', player: 0, units: [gun.id], on: true });
    run(w, SIEGE.deployTime + 0.2);
    w.addStructure(1, ST.Sensor, X + SIEGE.deployed.minRange - 4, Y, true);
    const depot = w.addStructure(1, ST.Depot, X, Y - 20, true);
    run(w, 1);
    expect(w.targetOf(gun)).toBe(depot);
  });
});

describe('shots', () => {
  /** Steps until `u` fires, and returns what happened in that very step. */
  const firstShot = (w: World, u: Unit) => {
    for (let i = 0; i < 10 * SIM_HZ; i++) {
      w.events.length = 0;
      w.step();
      if (w.events.some((e) => e.t === 'shot' && e.unit === u.id)) return w.events.find((e) => e.t === 'hit' && e.unit === u.id);
    }
    throw new Error('never fired');
  };

  it('rifles, pistols, sniper rifles, packed Howitzers and sentry turrets hit the moment they fire', () => {
    for (const type of [UT.Trooper, UT.Raider, UT.Sniper, UT.Howitzer]) {
      const w = field();
      const u = add(w, 0, type, X);
      u.siege = u.siegeGoal = 0;
      const foe = calm(add(w, 1, UT.Brute, X + 11));
      hold(w, u);
      hold(w, foe);
      expect(firstShot(w, u)).toMatchObject({ instant: true, target: foe.id });
      expect(foe.hp).toBeLessThan(w.maxHp(1, UT.Brute));
      expect(w.projectiles.some((p) => p.alive)).toBe(false);
    }
    const w = field();
    w.addStructure(0, ST.Turret, X, Y, true);
    const foe = calm(add(w, 1, UT.Brute, X + 11));
    hold(w, foe);
    while (!w.events.some((e) => e.t === 'hit') && w.tick < 10 * SIM_HZ) w.step();
    expect(w.events.find((e) => e.t === 'hit')).toMatchObject({ instant: true, turret: true, target: foe.id });
  });

  it('a Brute\'s round and a Raider\'s charge fly', () => {
    const w = field();
    const brute = add(w, 0, UT.Brute, X);
    const foe = calm(add(w, 1, UT.Brute, X + 11));
    hold(w, brute);
    hold(w, foe);
    expect(firstShot(w, brute)).toBeUndefined();
    expect(foe.hp).toBe(w.maxHp(1, UT.Brute));
    run(w, 0.5);
    expect(foe.hp).toBeLessThan(w.maxHp(1, UT.Brute));

    const raider = add(w, 0, UT.Raider, X, Y + 30);
    const depot = w.addStructure(1, ST.Depot, X + 11, Y + 30, true);
    hold(w, raider);
    expect(firstShot(w, raider)).toBeUndefined();
    expect(depot.hp).toBe(depot.maxHp);
    run(w, 0.5);
    expect(depot.hp).toBeLessThan(depot.maxHp);
  });

  it('one rifle shot is enough for a soldier that is nearly dead: the others keep theirs', () => {
    const w = field();
    const squad = Array.from({ length: 6 }, (_, i) => add(w, 0, UT.Trooper, X, Y - 5 + i * 2));
    const foe = calm(add(w, 1, UT.Trooper, X + 9));
    foe.hp = 1;
    squad.forEach((u) => (u.cooldown = SIM_HZ)); // time to aim, so that all six are ready in the same step
    hold(w, ...squad);
    hold(w, foe);
    let shots = 0;
    for (let i = 0; i < 3 * SIM_HZ; i++) {
      w.events.length = 0;
      w.step();
      shots += w.events.filter((e) => e.t === 'shot').length;
    }
    expect(foe.alive).toBe(false);
    expect(shots).toBe(1);
  });

  it('gives no army the first shot when both are ready in the same moment', () => {
    const w = field();
    let first = 0;
    const rounds = 300;
    for (let n = 0; n < rounds; n++) {
      const [a, b] = [add(w, 0, UT.Trooper, X), add(w, 1, UT.Trooper, X + 9)];
      a.hp = b.hp = 1;
      a.cooldown = b.cooldown = SIM_HZ;
      hold(w, a);
      hold(w, b);
      for (let i = 0; i < 3 * SIM_HZ && a.alive && b.alive; i++) w.step();
      expect(a.alive).not.toBe(b.alive);
      if (a.alive) first++;
      w.killUnit(a.alive ? a : b, -1);
    }
    expect(first / rounds).toBeGreaterThan(0.4);
    expect(first / rounds).toBeLessThan(0.6);
  });
});

describe('standing guard', () => {
  /** Somebody who only runs: `calm`, on a plain move. */
  const runTo = (w: World, u: Unit, x: number) => w.issue({ t: 'move', player: u.owner, units: [u.id], x, y: Y, attack: false });
  const from = (u: Unit, x: number, y = Y) => Math.hypot(u.x - x, u.y - y);

  it('soldiers walk back to where they stood once the intruder is dead', () => {
    const w = field();
    const squad = Array.from({ length: 6 }, (_, i) => add(w, 0, UT.Raider, X - (i % 2) * 2, Y - 5 + i * 2));
    const posts = squad.map((u) => [u.x, u.y] as const);
    const foe = calm(add(w, 1, UT.Trooper, X + 12));
    foe.hp = 500;
    runTo(w, foe, X + 60);
    let farthest = 0;
    for (let i = 0; i < 12 * SIM_HZ; i++) {
      w.step();
      farthest = Math.max(farthest, ...squad.map((u, k) => from(u, ...posts[k])));
    }
    expect(foe.alive).toBe(false);
    expect(farthest).toBeGreaterThan(5); // they did go after it
    squad.forEach((u, k) => {
      expect(from(u, ...posts[k])).toBeLessThan(0.3);
      expect(u.order).toBe(Order.Idle);
    });
  });

  it('gives up a chase that leads too far, and does not turn around again before it is close to its post', () => {
    const w = field();
    const u = add(w, 0, UT.Raider, 60);
    const foe = calm(add(w, 1, UT.Raider, 72));
    foe.hp = 1e6;
    runTo(w, foe, 190);
    let farthest = 0;
    let turned = -1;
    for (let i = 0; i < 40 * SIM_HZ && turned < 0; i++) {
      w.step();
      foe.x = foe.px = u.x + 14; // always just out of range
      foe.y = foe.py = Y;
      if (u.order === Order.Return) turned = w.tick;
      farthest = Math.max(farthest, from(u, 60));
    }
    expect(farthest).toBeGreaterThan(COMBAT.idleLeash);
    expect(farthest).toBeLessThan(COMBAT.idleLeash + 2);
    while (from(u, 60) > COMBAT.leashReset + 1) {
      w.step();
      foe.x = foe.px = u.x + 14;
      expect(u.target).toBe(-1);
    }
    for (let i = 0; i < SIM_HZ && u.target < 0; i++) {
      w.step();
      foe.x = foe.px = u.x + 12;
    }
    expect(u.target).toBe(foe.id);
  });

  it('soldiers with an order do not come back: they stay where it took them', () => {
    const w = field();
    const u = add(w, 0, UT.Trooper, X);
    const foe = calm(add(w, 1, UT.Trooper, X + 30));
    foe.hp = 1;
    attack(w, X + 40, u);
    run(w, 14);
    expect(foe.alive).toBe(false);
    expect(from(u, X + 40)).toBeLessThan(0.3);
  });
});

describe('an army that stands around', () => {
  /** A ball of soldiers around a point. Nobody shoots and nobody dies, so only who goes where counts. */
  const ball = (w: World, owner: number, n: number, x: number) =>
    Array.from({ length: n }, (_, k) => {
      const u = calm(add(w, owner, UT.Trooper, x + 1.2 * Math.sqrt(k) * Math.cos(k * 2.4), Y + 1.2 * Math.sqrt(k) * Math.sin(k * 2.4)));
      u.hp = 1e9;
      return u;
    });

  it('goes into a big fight with everybody, down to the last row', () => {
    const w = field();
    const army = ball(w, 0, 80, X);
    ball(w, 1, 40, X + 28);
    run(w, 1.5);
    expect(army.filter((u) => u.target < 0)).toEqual([]);
  });

  it('goes for a Howitzer with everybody', () => {
    const w = field();
    const army = ball(w, 0, 80, X);
    const gun = calm(add(w, 1, UT.Howitzer, X + 24));
    run(w, 1.5);
    expect(army.filter((u) => w.targetOf(u) !== gun)).toEqual([]);
  });

  it('sends only a few after a single enemy, and they all come back', () => {
    const w = field();
    const army = ball(w, 0, 80, X);
    run(w, 2); // they make room for each other first
    const posts = army.map((u) => [u.x, u.y]);
    const away = () => army.filter((u, i) => Math.hypot(u.x - posts[i][0], u.y - posts[i][1]) > 1.5).length;
    const [foe] = ball(w, 1, 1, X + 30);
    attack(w, X, foe);
    run(w, 4);
    w.issue({ t: 'move', player: 1, units: [foe.id], x: X + 90, y: Y, attack: false });
    let most = 0;
    for (let i = 0; i < 6; i++) {
      run(w, 1);
      most = Math.max(most, away());
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(10);
    run(w, 10);
    expect(away()).toBe(0);
  });

  it('spreads out: whoever joins goes for the enemy closest to it', () => {
    const w = field();
    const front = calm(add(w, 0, UT.Trooper, X));
    const joins = calm(add(w, 0, UT.Trooper, X - 6, Y + 9));
    const near = calm(add(w, 1, UT.Trooper, X + 12));
    const other = calm(add(w, 1, UT.Trooper, X + 12, Y + 15));
    run(w, 0.5);
    expect(w.targetOf(front)).toBe(near);
    expect(w.targetOf(joins)).toBe(other);
  });

  it('leaves those behind who would have to turn back before they get there', () => {
    const w = field();
    const row = [0, 10, 20, 30, 40].map((d) => calm(add(w, 0, UT.Trooper, X - d)));
    for (const y of [-6, 0, 6]) calm(add(w, 1, UT.Trooper, X + 12, Y + y));
    run(w, 1);
    // 12 units in front of the first one: more than the fourth one may walk and shoot, let alone the fifth
    const reach = COMBAT.idleLeash + w.unitRange(0, UT.Trooper);
    expect(row.map((u) => u.target >= 0)).toEqual([0, 10, 20, 30, 40].map((d) => d + 12 < reach));
  });

  describe('next to its own bunker', () => {
    /** Twelve soldiers behind a bunker, four enemies in front of it who shoot at nothing else. */
    const raid = (gapToWall: number, repairs = false) => {
      const w = field();
      const bunker = w.addStructure(0, ST.Bunker, 87.5, 37.5, true);
      bunker.makesUnits = false;
      bunker.hp /= 2;
      const wall = bunker.x - bunker.half;
      const builder = add(w, 0, UT.Builder, wall - 1, bunker.y);
      w.players[0].minerals = 1000;
      if (repairs) w.perform({ t: 'repair', player: 0, builder: builder.id, struct: bunker.id });
      const guards = Array.from({ length: 12 }, (_, k) => calm(add(w, 0, UT.Trooper, wall - gapToWall - 2 * (k % 3), bunker.y - 3 + 2 * Math.floor(k / 3))));
      const foes = [-3, -1, 1, 3].map((y) => add(w, 1, UT.Trooper, bunker.x + bunker.half + 12, bunker.y + y));
      w.issue({ t: 'attack', player: 1, units: foes.map((u) => u.id), target: bunker.id, isStruct: true });
      run(w, 2);
      expect(bunker.lastHitTick).toBeGreaterThan(0);
      expect(builder.order === Order.Repair).toBe(repairs);
      return { w, guards, foes };
    };

    it('goes after those who shoot at it from the far side', () => {
      const { w, guards, foes } = raid(3);
      expect(guards.every((u) => foes.includes(w.targetOf(u) as Unit))).toBe(true);
    });

    it('does so too while a Builder repairs the bunker', () => {
      const { w, guards, foes } = raid(3, true);
      expect(guards.every((u) => foes.includes(w.targetOf(u) as Unit))).toBe(true);
    });

    it('stays where it is if the bunker is not close by', () => {
      const { guards } = raid(COMBAT.helpRadius + 3);
      expect(guards.every((u) => u.target < 0)).toBe(true);
    });
  });

  describe('next to its own Howitzer', () => {
    /** Twelve soldiers behind a deployed Howitzer, four enemies this far in front of it. */
    const siege = (distance: number) => {
      const w = field();
      const gun = add(w, 0, UT.Howitzer, X);
      w.issue({ t: 'deploy', player: 0, units: [gun.id], on: true });
      run(w, SIEGE.deployTime + 0.2);
      const guards = Array.from({ length: 12 }, (_, k) => calm(add(w, 0, UT.Trooper, X - 8 - 2 * (k % 3), Y - 3 + 2 * Math.floor(k / 3))));
      const foes = [-3, -1, 1, 3].map((y) => add(w, 1, UT.Trooper, X + distance, Y + y));
      return { w, gun, guards, foes };
    };

    it('stays there while the Howitzer shells somebody far away', () => {
      const { w, gun, guards, foes } = siege(25);
      hold(w, ...foes);
      run(w, 1);
      expect(foes).toContain(w.targetOf(gun));
      expect(guards.every((u) => u.target < 0)).toBe(true);
    });

    it('goes after those who attack it, also where the Howitzer cannot shoot', () => {
      const { w, gun, guards, foes } = siege(9);
      w.issue({ t: 'attack', player: 1, units: foes.map((u) => u.id), target: gun.id, isStruct: false });
      run(w, 1);
      expect(w.targetOf(gun)).toBe(null);
      expect(guards.every((u) => foes.includes(w.targetOf(u) as Unit))).toBe(true);
    });
  });
});
