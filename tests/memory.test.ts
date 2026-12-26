import { beforeEach, describe, expect, it } from 'vitest';
import { ST, UT } from '../src/config';
import { Memory } from '../src/memory';
import type { Structure, Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';

const ME = 0;
const FOE = 2;
const OTHER_FOE = 4;
let w: World;
let memory: Memory;
let scout: Unit | null;

const run = (seconds: number) => { for (let i = 0; i < seconds * 30; i++) w.step(); };
/** Somebody of the player's stands beside this building, or nobody does any more. */
const lookAt = (s: Structure | null) => {
  if (scout?.alive) w.killUnit(scout, -1);
  scout = s && w.spawnUnit(ME, UT.Raider, s.x - 8, s.y + 8)!;
  run(0.2);
  if (s) memory.of(s.id);
};
const bunkerOf = (player: number) => w.structures[player];

beforeEach(() => {
  w = new World({ seed: 5, humanPlayer: true, mode: 'teams' });
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  for (const s of w.structures) s.makesUnits = false;
  scout = null;
  run(0.2);
  memory = new Memory(w, ME, true);
});

describe('what the player remembers of buildings', () => {
  it('knows where all enemies start, as they were when the match began', () => {
    const foes = w.players.filter((p) => !w.allied(p.id, ME));
    expect(foes.map((p) => memory.of(p.id)?.owner)).toEqual(foes.map((p) => p.id));
    expect(memory.of(ME)).toBeUndefined();
    const then = memory.of(FOE)!;
    expect(then).toMatchObject({ x: bunkerOf(FOE).x, y: bunkerOf(FOE).y, look: bunkerOf(FOE).look, ring: bunkerOf(FOE).ring, built: true, elite: false });
    expect(then.hp).toBe(then.maxHp);
    expect(new Memory(w, ME, false).of(FOE)).toBeUndefined(); // a lesson says itself what is known
  });

  it('keeps what it saw last, whatever happens there out of sight', () => {
    const site = w.addStructure(FOE, ST.Bunker, 137.5, 62.5, false);
    expect(memory.of(site.id)).toBeUndefined();
    site.progress = 0.4;
    lookAt(site);
    lookAt(null);
    Object.assign(site, { progress: 1, built: true, elite: true, hp: site.maxHp / 2 });
    run(0.2);
    expect(memory.of(site.id)).toMatchObject({ built: false, elite: false });
    expect(memory.of(site.id)!.progress).toBeLessThan(1);
    lookAt(site);
    expect(memory.of(site.id)).toMatchObject({ built: true, elite: true });
  });

  it('does not notice that one falls out of sight, until somebody looks there again', () => {
    const second = w.addStructure(FOE, ST.Bunker, 137.5, 62.5, true); // so that its owner stays in the match
    lookAt(second);
    lookAt(null);
    for (const s of [second, bunkerOf(OTHER_FOE)]) w.addStructure(s.owner, ST.Bunker, s.owner === FOE ? 62.5 : 112.5, 87.5, true);
    w.destroyStruct(second, -1);
    w.destroyStruct(bunkerOf(OTHER_FOE), -1);
    run(0.2);
    expect(memory.of(second.id)?.alive).toBe(true);
    expect(memory.of(OTHER_FOE)?.alive).toBe(true);
    lookAt(second);
    expect(memory.of(second.id)).toBeUndefined();
    expect(memory.of(OTHER_FOE)?.alive).toBe(true);
    memory.fell(bunkerOf(OTHER_FOE).x, bunkerOf(OTHER_FOE).y); // a bomb of the player's reached it, and paid
    expect(memory.of(OTHER_FOE)).toBeUndefined();
  });

  it('lets go of what everybody can know to be gone', () => {
    w.destroyStruct(bunkerOf(FOE), -1); // the scores say that this player is out
    const turret = w.addStructure(OTHER_FOE, ST.Turret, 137.5, 62.5, true);
    turret.expiresTick = w.tick + 60;
    lookAt(turret);
    lookAt(null);
    expect(memory.of(FOE)).toBeUndefined();
    expect(memory.of(turret.id)?.alive).toBe(true);
    run(3);
    expect(turret.alive).toBe(false);
    expect(memory.of(turret.id)).toBeUndefined();
  });

  it('starts over in the middle of a match with what this side has seen, for other eyes on a replay', () => {
    lookAt(bunkerOf(FOE));
    lookAt(null);
    bunkerOf(FOE).elite = bunkerOf(OTHER_FOE).elite = true;
    const later = new Memory(w, ME, true);
    expect(later.of(FOE)?.elite).toBe(true); // when that was, nobody wrote down
    expect(later.of(OTHER_FOE)?.elite).toBe(false);
  });
});
