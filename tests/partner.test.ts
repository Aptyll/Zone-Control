import { describe, expect, it } from 'vitest';
import { AI_PARTNER, MAP, SIGNAL, SIM_HZ, ST, UT } from '../src/config';
import { AIController } from '../src/sim/ai';
import type { SignalKind, SimEvent } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { SignalMarks } from '../src/team/signals';

const C = MAP.size / 2;
/** The first player is a person, everyone else a computer. */
const make = () => new World({ seed: 3, humanPlayer: true, mode: 'teams' });
const bunkerOf = (w: World, p: number) => w.structures.find((s) => s.alive && s.owner === p && s.type === ST.Bunker)!;
const signal = (w: World, player: number, kind: SignalKind, x: number, y: number) => w.issue({ t: 'signal', player, kind, x, y });

/** Runs the match with only the first player's partner thinking, and collects what was said. */
function play(w: World, seconds: number, ais: AIController[] = [], each: () => void = () => {}): SimEvent[] {
  const heard: SimEvent[] = [];
  for (let i = 0; i < seconds * SIM_HZ; i++) {
    for (const ai of ais) ai.update(w);
    w.step();
    heard.push(...w.events.filter((e) => e.t === 'signal' || e.t === 'say' || e.t === 'error'));
    w.events.length = 0;
    each();
  }
  return heard;
}
const said = (events: SimEvent[], from: number) => events.flatMap((e) => (e.t === 'signal' && e.from === from ? [e.kind] : e.t === 'say' && e.from === from ? [e.line] : []));

function squad(w: World, owner: number, n: number, x: number, y: number): number[] {
  return Array.from({ length: n }, (_, i) => w.spawnUnit(owner, UT.Trooper, x + (i % 8) * 2 - 7, y + Math.floor(i / 8) * 2)!.id);
}
/** How far the middle of a player's army is from a spot. */
function armyAt(w: World, owner: number, x: number, y: number): number {
  const u = w.units.filter((q) => q.alive && q.owner === owner && q.type !== UT.Builder);
  return Math.hypot(u.reduce((a, q) => a + q.x, 0) / u.length - x, u.reduce((a, q) => a + q.y, 0) / u.length - y);
}

describe('signals', () => {
  it('reach the partner, and a click beside a building means the building', () => {
    const w = make();
    const [mine, foe] = [bunkerOf(w, 0), bunkerOf(w, 2)];
    w.spawnUnit(0, UT.Trooper, foe.x + 12, foe.y + 12); // sees the enemy bunker
    play(w, 1);
    signal(w, 0, 'attack', foe.x + foe.half + 3, foe.y + 2);
    signal(w, 0, 'defend', mine.x - 1, mine.y - mine.half - 2);
    signal(w, 0, 'look', C, 999);
    const got = play(w, 1);
    expect(got).toMatchObject([
      { t: 'signal', from: 0, kind: 'attack', x: foe.x, y: foe.y, struct: foe.id },
      { t: 'signal', from: 0, kind: 'defend', x: mine.x, y: mine.y, struct: mine.id },
      { t: 'signal', from: 0, kind: 'look', x: C, y: MAP.size - 0.5, struct: -1 },
    ]);
    expect(w.signals.map((s) => s.kind)).toEqual(['attack', 'defend', 'look']);
  });

  it('never give away a building the team has not seen', () => {
    const w = make();
    const foe = bunkerOf(w, 4);
    signal(w, 0, 'attack', foe.x + 1, foe.y);
    expect(play(w, 1)).toMatchObject([{ x: foe.x + 1, y: foe.y, struct: -1 }]);
  });

  it('are limited, and only go to a partner who is somebody else', () => {
    const w = make();
    for (let i = 0; i < SIGNAL.burst + 2; i++) signal(w, 0, 'look', C, C);
    const got = play(w, 1);
    expect(got.filter((e) => e.t === 'signal')).toHaveLength(SIGNAL.burst);
    expect(got.filter((e) => e.t === 'error')).toHaveLength(2);
    play(w, SIGNAL.per);
    signal(w, 0, 'look', C, C);
    expect(play(w, 1)).toHaveLength(1);
    play(w, SIGNAL.per);
    w.handOver(1, 0); // the partner left, and the player commands both armies
    signal(w, 0, 'look', C, C);
    expect(play(w, 1)).toHaveLength(0);
    const alone = new World({ seed: 3, humanPlayer: true, mode: 'ffa' });
    signal(alone, 0, 'look', C, C);
    expect(play(alone, 1)).toHaveLength(0);
  });

  it('still work for somebody whose bunkers are gone, as long as the partner fights on', () => {
    const w = make();
    w.destroyStruct(bunkerOf(w, 0), 2);
    play(w, 1);
    expect(w.players[0].alive).toBe(false);
    signal(w, 0, 'attack', C, C);
    expect(play(w, 1)).toHaveLength(1);
    w.destroyStruct(bunkerOf(w, 1), 2);
    play(w, 1);
    signal(w, 0, 'attack', C, C);
    expect(play(w, 1)).toHaveLength(0);
  });
});

describe('a computer partner', () => {
  it('attacks where the player asks, and says so', () => {
    const w = make();
    for (const s of w.structures) s.makesUnits = false; // whether the partner goes, not who wins the fight there
    const foe = bunkerOf(w, 6);
    // about going there, not about winning on the way: its road passes close to the army of the enemy's partner
    for (const s of w.structures) if (!w.allied(s.owner, 1)) s.makesUnits = false;
    squad(w, 1, 30, 60, 150);
    const ai = new AIController(1, 'normal');
    play(w, 4, [ai]);
    foe.hp = 4000;
    signal(w, 0, 'attack', foe.x, foe.y);
    expect(said(play(w, 2, [ai]), 1)).toEqual(['going']);
    play(w, 75, [ai]);
    expect(foe.alive).toBe(false);
    expect(foe.lastKiller).toBe(1);
  });

  it('joins the player on the way, instead of arriving alone', () => {
    const w = make();
    const foe = bunkerOf(w, 6);
    squad(w, 1, 30, 95, 105);
    const mine = squad(w, 0, 30, 40, 170);
    const ai = new AIController(1, 'normal');
    signal(w, 0, 'attack', foe.x, foe.y);
    w.issue({ t: 'move', player: 0, units: mine, x: foe.x, y: foe.y, attack: true });
    let gap = Infinity;
    play(w, 30, [ai], () => {
      const at = mine.map((id) => w.units[id]).filter((u) => u.alive);
      const x = at.reduce((a, u) => a + u.x, 0) / at.length;
      const y = at.reduce((a, u) => a + u.y, 0) / at.length;
      if (gap === Infinity && Math.hypot(x - foe.x, y - foe.y) < 45) gap = armyAt(w, 1, x, y);
    });
    expect(gap).toBeLessThan(30);
  });

  it('comes to defend and stays for a while', () => {
    const w = make();
    squad(w, 1, 20, 90, 110);
    const ai = new AIController(1, 'normal');
    const spot = { x: 60, y: 185 };
    signal(w, 0, 'defend', spot.x, spot.y);
    expect(said(play(w, 25, [ai]), 1)).toEqual(['going']);
    expect(armyAt(w, 1, bunkerOf(w, 0).x, bunkerOf(w, 0).y)).toBeLessThan(30);
    play(w, AI_PARTNER.defendFor * 0.6, [ai]);
    expect(armyAt(w, 1, bunkerOf(w, 0).x, bunkerOf(w, 0).y)).toBeLessThan(30);
  });

  it('gathers first when it has next to no army, then goes', () => {
    const w = make();
    const ai = new AIController(1, 'normal');
    const foe = bunkerOf(w, 6);
    signal(w, 0, 'attack', foe.x, foe.y);
    expect(said(play(w, 5, [ai]), 1)).toEqual(['gathering']);
    squad(w, 1, 20, 60, 150);
    expect(said(play(w, 5, [ai]), 1)).toEqual(['going']);
  });

  it('pulls back when asked, and does not run off again at once', () => {
    const w = make();
    const foe = bunkerOf(w, 6);
    squad(w, 1, 45, 100, 170);
    const ai = new AIController(1, 'normal');
    signal(w, 0, 'attack', foe.x, foe.y);
    play(w, 5, [ai]);
    signal(w, 0, 'retreat', 60, 170);
    expect(said(play(w, 3, [ai]), 1)).toEqual(['pullingBack']);
    const before = armyAt(w, 1, foe.x, foe.y);
    play(w, 15, [ai]);
    expect(armyAt(w, 1, foe.x, foe.y)).toBeGreaterThan(before + 10);
  });

  it('listens only to a person on its own team', () => {
    const w = make();
    squad(w, 1, 20, 90, 110);
    const ai = new AIController(1, 'normal');
    signal(w, 2, 'attack', 150, 150);
    signal(w, 3, 'attack', 150, 150);
    expect(said(play(w, 5, [ai]), 1)).toEqual([]);
    const all = new World({ seed: 3, humanPlayer: false, mode: 'teams' });
    signal(all, 0, 'attack', 150, 150);
    expect(said(play(all, 5, [new AIController(1, 'normal')]), 1)).toEqual([]);
  });

  it('asks for help when its bunker is in serious trouble', () => {
    const w = make();
    const home = bunkerOf(w, 1);
    squad(w, 2, 24, home.x + 12, home.y - 12);
    const got = play(w, 12, [new AIController(1, 'normal')]);
    expect(got).toContainEqual(expect.objectContaining({ t: 'signal', from: 1, kind: 'defend', struct: home.id }));
  });

  it('announces its own attacks', () => {
    const w = make();
    const foe = w.addStructure(6, ST.Bunker, 62.5, 162.5, true);
    w.recountPlayers();
    squad(w, 1, 45, 25, 110);
    squad(w, 0, 1, foe.x - 14, foe.y + 14); // sees it
    const got = play(w, 5, [new AIController(1, 'normal')]);
    expect(said(got, 1)).toEqual(['attack']);
  });
});

describe('signals on screen', () => {
  const at = (from: number, kind: SignalKind, x: number, y: number) => ({ from, kind, x, y });

  it('go after a while, a partner\'s later than your own', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0, 'You');
    m.add(at(1, 'defend', 150, 50), 0, 'Aqua');
    m.update(6);
    expect(m.list.map((s) => s.from)).toEqual([1]);
    m.update(6);
    expect(m.list).toEqual([]);
  });

  it('carry the answer, and stay long enough to read it', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0, 'You');
    m.update(4.5);
    m.add(at(1, 'going', 55, 50), 0, 'Aqua');
    expect(m.list).toMatchObject([{ from: 0, kind: 'attack', reply: { from: 1, text: 'Aqua is on the way' } }]);
    m.update(3);
    expect(m.say(1, 'gathering', 0, 'Aqua')).toBeNull();
    expect(m.list[0].reply!.text).toBe('Aqua needs more soldiers first');
    m.update(5);
    expect(m.list).toEqual([]);
    expect(m.say(1, 'busy', 0, 'Aqua')).toBe('Aqua has to defend first'); // nothing left to put it on: a notice says it
  });

  it('show an "on my way" to somewhere else on its own', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0, 'You');
    m.add(at(1, 'going', 150, 150), 0, 'Aqua');
    expect(m.list.map((s) => s.kind)).toEqual(['attack', 'going']);
  });

  it('replace an older one on the same spot instead of piling up', () => {
    const m = new SignalMarks();
    m.add(at(0, 'look', 50, 50), 0, 'You');
    m.add(at(0, 'attack', 53, 50), 0, 'You');
    m.add(at(1, 'defend', 53, 50), 0, 'Aqua');
    expect(m.list.map((s) => [s.from, s.kind])).toEqual([[0, 'attack'], [1, 'defend']]);
  });

  it('can be clicked at the edge of the screen', () => {
    const m = new SignalMarks();
    m.add(at(1, 'defend', 150, 50), 0, 'Aqua');
    expect(m.edgeAt(900, 40, 30)).toBeUndefined();
    m.list[0].edge = { x: 905, y: 45 };
    expect(m.edgeAt(900, 40, 30)).toBe(m.list[0]);
    expect(m.edgeAt(800, 40, 30)).toBeUndefined();
  });
});
