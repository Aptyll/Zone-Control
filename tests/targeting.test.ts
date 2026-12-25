import { describe, expect, it } from 'vitest';
import { GARRISON, MAP, SIEGE, SIGHT_BLOCK, SIM_HZ, ST, TURRET, UT, type UnitType } from '../src/config';
import type { Unit } from '../src/sim/entities';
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
