import { beforeEach, describe, expect, it } from 'vitest';
import { CONTROLS, SIM_HZ, ST, UT } from '../src/config';
import { OwnGroups, places, toFight } from '../src/input/groups';
import { ACTIONS, OWN_GROUPS, actionFor, bind, keyFor, resetKeys } from '../src/settings/keys';
import type { Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';

const thing = (x: number, y: number, lastHitTick = -9999) => ({ x, y, lastHitTick });
const crowd = (n: number, x: number, y: number) => Array.from({ length: n }, (_, i) => thing(x + (i % 5), y + Math.floor(i / 5)));
const of = (units: number[], structs: number[] = []) => ({ units: new Set(units), structs: new Set(structs) });

describe('where a group stands', () => {
  it('shows the bigger half of a split army, then the other, and never the empty middle', () => {
    const [first, second, ...rest] = places([...crowd(10, 20, 20), ...crowd(25, 160, 150)], 20, 0);
    expect(first).toEqual({ x: 162, y: 152 });
    expect(second).toEqual({ x: 22, y: 20.5 });
    expect(rest).toEqual([]);
  });

  it('shows a bunker under fire before the quiet ones', () => {
    const now = 1000;
    const all = places([thing(30, 30), thing(30, 80), thing(170, 170, now - 5)], 20, now);
    expect(all).toHaveLength(3);
    expect(all[0]).toEqual({ x: 170, y: 170 });
    // a hit from long ago is no reason
    expect(places([thing(30, 30), thing(170, 170, now - CONTROLS.fire.seconds * SIM_HZ)], 20, now)[0]).toEqual({ x: 30, y: 30 });
  });

  it('stays with the army when one straggler is hit', () => {
    expect(places([...crowd(40, 100, 100), thing(20, 20, 0)], 20, 0)[0].x).toBeGreaterThan(90);
  });

  it('finds everybody, however they stand', () => {
    const ring = Array.from({ length: 60 }, (_, i) => thing(100 + 30 * Math.cos(i / 9.55), 100 + 30 * Math.sin(i / 9.55)));
    const all = places(ring, 31, 0);
    for (const t of ring) expect(all.some((p) => Math.hypot(p.x - t.x, p.y - t.y) <= 32)).toBe(true);
    expect(places([], 20, 0)).toEqual([]);
  });
});

describe('a look at a fight', () => {
  it('shows whom the group shoots at too, and stays with it while nobody does', () => {
    const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
    const at = { x: 60, y: 60 };
    const army = Array.from({ length: 6 }, () => w.spawnUnit(0, UT.Trooper, 60, 60)!);
    const bunker = w.addStructure(2, ST.Bunker, 60, 72, true);
    expect(toFight(w, army, at, 20)).toEqual(at);
    for (const u of army) [u.target, u.targetIsStruct] = [bunker.id, true];
    expect(toFight(w, army, at, 20)).toEqual({ x: 60, y: 60 + 12 * CONTROLS.facing });
    expect(toFight(w, army, at, 10)).toEqual(at); // still on their way there
    bunker.alive = false;
    expect(toFight(w, army, at, 20)).toEqual(at);
    const [builder, home] = [w.spawnUnit(0, UT.Builder, 60, 60)!, w.addStructure(0, ST.Bunker, 60, 48, true)];
    [builder.target, builder.targetIsStruct] = [home.id, true]; // it repairs that one
    expect(toFight(w, [builder, home], at, 20)).toEqual(at);
  });
});

describe('the groups on 6 to 0', () => {
  let w: World;
  let g: OwnGroups;
  beforeEach(() => {
    w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
    g = new OwnGroups();
  });
  const put = (owner = 0, type: Unit['type'] = UT.Trooper): Unit => w.spawnUnit(owner, type, 80, 80)!;

  it('hold what was selected, and more with Shift', () => {
    const [a, b, c] = [put(), put(), put()];
    g.set('own1', of([a.id, b.id]));
    expect([...g.get('own1')!.units]).toEqual([a.id, b.id]);
    expect(g.add('own1', of([b.id, c.id]))).toBe(true);
    expect(g.get('own1')!.units.size).toBe(3);
    g.set('own1', of([c.id]));
    expect([...g.get('own1')!.units]).toEqual([c.id]);
    expect(g.get('own2')!.units.size).toBe(0);
  });

  it('never mix soldiers and buildings', () => {
    const u = put();
    const s = w.structures.find((t) => t.owner === 0 && t.type === ST.Bunker)!;
    g.set('own1', of([u.id]));
    expect(g.add('own1', of([], [s.id]))).toBe(false);
    expect(g.get('own1')!.structs.size).toBe(0);
    g.set('own1', of([], [s.id]));
    expect(g.add('own1', of([u.id]))).toBe(false);
    expect([...g.get('own1')!.structs]).toEqual([s.id]);
  });

  it('forget the dead, so a new soldier with the same number does not join', () => {
    const [a, b] = [put(), put()];
    g.set('own1', of([a.id, b.id]));
    a.alive = false;
    g.prune(w, (p) => p === 0);
    a.alive = true;
    g.prune(w, (p) => p === 0);
    expect([...g.get('own1')!.units]).toEqual([b.id]);
    // somebody who came back takes over their own army again
    g.prune(w, (p) => p === 1);
    expect(g.get('own1')!.units.size).toBe(0);
  });

  it('have keys that can be changed like all others', () => {
    expect(OWN_GROUPS.map((id) => keyFor(id))).toEqual(['6', '7', '8', '9', '0']);
    expect(OWN_GROUPS.every((id) => ACTIONS.some((a) => a.id === id && a.group))).toBe(true);
    const moved = bind('own1', '1');
    expect(moved.map((a) => a.id)).toEqual(['army']);
    expect(actionFor('global', '6')).toBe('army');
    resetKeys();
    expect(actionFor('global', '6')).toBe('own1');
  });
});
