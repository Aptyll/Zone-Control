import { describe, expect, it } from 'vitest';
import { MAP, SIM_HZ, ST, UT } from '../src/config';
import { World } from '../src/sim/world';
import { ACTIVITY, Calm, activityOf, type Activity } from '../src/team/activity';

/** You are player 0, Aqua is player 1. Nobody thinks and no bunker makes soldiers. */
function make(): World {
  const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
  for (const s of w.structures) s.makesUnits = false;
  return w;
}
const bunkerOf = (w: World, p: number) => w.structures.find((s) => s.alive && s.owner === p && s.type === ST.Bunker)!;
const squad = (w: World, owner: number, n: number, x: number, y: number) =>
  Array.from({ length: n }, (_, i) => w.spawnUnit(owner, UT.Trooper, x + (i % 6) * 2 - 5, y + Math.floor(i / 6) * 2)!.id);
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
};
const partner = (w: World) => activityOf(w, 1, 0);

describe('what the partner is doing', () => {
  it('is nothing worth a line while the army stands at home or walks through the middle', () => {
    const w = make();
    const army = squad(w, 1, 20, 40, 140);
    run(w, 1);
    expect(partner(w)).toBeNull();
    w.issue({ t: 'move', player: 1, units: army, x: MAP.size / 2, y: MAP.size / 2, attack: true });
    run(w, 2);
    expect(partner(w)).toBeNull();
  });

  it('says whom they attack as soon as they set off, also when nobody has seen the bunker yet', () => {
    const w = make();
    const foe = bunkerOf(w, 6);
    const army = squad(w, 1, 20, 40, 140);
    w.issue({ t: 'move', player: 1, units: army, x: foe.x - 9, y: foe.y, attack: true });
    run(w, 1);
    expect(partner(w)).toEqual({ kind: 'attack', enemy: 6, x: foe.x, y: foe.y });
  });

  it('shows a fight, and where it is', () => {
    const w = make();
    squad(w, 1, 12, 100, 110);
    squad(w, 4, 12, 100, 98);
    run(w, 2);
    const now = partner(w)!;
    expect(now).toMatchObject({ kind: 'fight', enemy: 4 });
    expect(Math.hypot(now.x - 100, now.y - 110)).toBeLessThan(10);
  });

  it('puts a bunker in trouble before everything else, but not a lone shooter', () => {
    const w = make();
    const home = bunkerOf(w, 1);
    const foe = bunkerOf(w, 6);
    const army = squad(w, 1, 20, 90, 150);
    w.issue({ t: 'move', player: 1, units: army, x: foe.x, y: foe.y, attack: true });
    const few = squad(w, 2, ACTIVITY.foes - 1, home.x + 9, home.y);
    run(w, 4);
    expect(home.hp).toBeLessThan(home.maxHp);
    expect(partner(w)!.kind).toBe('attack');
    squad(w, 2, 6, home.x + 9, home.y - 4);
    run(w, 1);
    expect(partner(w)).toMatchObject({ kind: 'threat', enemy: 2, x: home.x, y: home.y });
    expect(few.length).toBeGreaterThan(0);
  });

  it('knows when they come to where the player signalled', () => {
    const w = make();
    const mine = bunkerOf(w, 0);
    const army = squad(w, 1, 16, 100, 100);
    w.issue({ t: 'move', player: 1, units: army, x: mine.x, y: mine.y - 12, attack: true });
    run(w, 1);
    expect(partner(w)).toBeNull(); // they may just be going home, which is next door
    w.issue({ t: 'signal', player: 0, kind: 'defend', x: mine.x, y: mine.y });
    run(w, 1);
    expect(partner(w)).toMatchObject({ kind: 'help', enemy: -1 });
  });

  it('says that they stay where the player asked them to defend, once the player goes on without them', () => {
    const w = make();
    const mine = bunkerOf(w, 0);
    squad(w, 1, 16, mine.x, mine.y - 12);
    const own = squad(w, 0, 16, mine.x + 12, mine.y);
    w.issue({ t: 'signal', player: 0, kind: 'defend', x: mine.x, y: mine.y });
    run(w, 1);
    expect(partner(w)).toBeNull(); // both are there, and the player sees that
    for (const id of own) w.units[id].x += 60;
    expect(partner(w)).toEqual({ kind: 'stay', enemy: -1, x: mine.x, y: mine.y });
    w.issue({ t: 'signal', player: 0, kind: 'attack', x: 100, y: 100 });
    run(w, 1);
    expect(partner(w)).toBeNull(); // asked for something else
  });
});

describe('the line', () => {
  const news = (kind: Activity['kind'], enemy = 6): Activity => ({ kind, enemy, x: 0, y: 0 });
  const feed = (c: Calm, now: Activity | null, seconds: number) => {
    for (let t = 0; t < seconds; t += 0.1) c.update(now, 0.1);
    return c.shown?.kind ?? null;
  };

  it('does not blink when a fight pauses, and goes a moment after it is over', () => {
    const c = new Calm();
    expect(feed(c, news('fight'), ACTIVITY.settle + 0.2)).toBe('fight');
    expect(feed(c, news('fight'), 3)).toBe('fight');
    expect(feed(c, null, ACTIVITY.rest - 0.3)).toBe('fight');
    expect(feed(c, news('fight'), 0.2)).toBe('fight');
    expect(feed(c, null, ACTIVITY.rest + 0.3)).toBeNull();
  });

  it('stays long enough to read, but trouble shows at once', () => {
    const c = new Calm();
    feed(c, news('attack'), ACTIVITY.settle + 0.2);
    expect(feed(c, news('fight', 7), 1)).toBe('attack');
    c.update(news('threat', 2), 0.1);
    expect(c.shown!.kind).toBe('threat');
    expect(feed(c, news('attack'), 1)).toBe('threat');
    expect(feed(c, news('attack'), ACTIVITY.hold)).toBe('attack');
  });
});
