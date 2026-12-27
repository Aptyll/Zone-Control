import { describe, expect, it } from 'vitest';
import { AI, AI_PARTNER, MAP, SIGNAL, SIM_HZ, ST, UT } from '../src/config';
import { AIController } from '../src/sim/ai';
import { Order, type SignalKind, type SimEvent } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { SignalMarks, together, wayClear } from '../src/team/signals';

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
    for (const s of w.structures) s.makesUnits = false; // whether they meet, not whether they get past the soldiers on the way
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

  it('goes along by itself when the player attacks a bunker, and goes home with them', () => {
    const w = make();
    for (const s of w.structures) s.makesUnits = false;
    const foe = bunkerOf(w, 6);
    const mine = squad(w, 0, 24, 60, 175);
    squad(w, 1, 24, 50, 140);
    const ai = new AIController(1, 'normal');
    expect(said(play(w, 5, [ai]), 1)).toEqual([]);
    // two steps, as players do: first to the front of the enemy's bunker, then at it
    w.issue({ t: 'move', player: 0, units: mine, x: foe.x - foe.half - 18, y: foe.y, attack: true });
    expect(said(play(w, 3, [ai]), 1)).toEqual(['going']);
    play(w, 15, [ai]);
    w.issue({ t: 'attack', player: 0, units: mine, target: foe.id, isStruct: true });
    play(w, 15, [ai]);
    expect(armyAt(w, 1, foe.x, foe.y)).toBeLessThan(AI_PARTNER.thereRadius + 5);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    foe.hp = foe.maxHp = 1e6;
    w.issue({ t: 'move', player: 0, units: mine, x: 30, y: 175, attack: false });
    w.spawnUnit(6, UT.Howitzer, foe.x + 8, foe.y - 8);
    play(w, AI_PARTNER.joinHold + 14, [ai]);
    expect(armyAt(w, 1, foe.x, foe.y)).toBeGreaterThan(40);
  });

  it('stays to finish a bunker once it has won the fight there', () => {
    const w = make();
    for (const s of w.structures) s.makesUnits = false;
    const foe = bunkerOf(w, 6);
    const mine = squad(w, 0, 10, foe.x - 20, foe.y);
    squad(w, 1, 20, foe.x - 24, foe.y - 14);
    const ai = new AIController(1, 'normal');
    w.issue({ t: 'attack', player: 0, units: mine, target: foe.id, isStruct: true });
    play(w, 8, [ai]);
    for (const id of mine) w.killUnit(w.units[id], 6);
    play(w, AI_PARTNER.joinHold * 2, [ai]);
    const left = foe.hp;
    play(w, AI_PARTNER.joinHold * 2, [ai]);
    expect(foe.hp).toBeLessThan(left);
  });

  it('does not run after a handful of soldiers', () => {
    const w = make();
    for (const s of w.structures) s.makesUnits = false;
    const foe = bunkerOf(w, 6);
    const mine = squad(w, 0, 24, 60, 175);
    squad(w, 1, 24, 50, 140);
    const ai = new AIController(1, 'normal');
    w.issue({ t: 'attack', player: 0, units: mine.slice(0, AI_PARTNER.joinFrom - 1), target: foe.id, isStruct: true });
    expect(said(play(w, 8, [ai]), 1)).toEqual([]);
    // more of them, but still a small part of the army
    squad(w, 0, 40, 30, 180);
    w.issue({ t: 'attack', player: 0, units: mine.slice(0, AI_PARTNER.joinFrom + 2), target: foe.id, isStruct: true });
    expect(said(play(w, 8, [ai]), 1)).toEqual([]);
  });

  it('saves the rest of its army when an attack is lost, says so, and waits before the next', () => {
    const w = make();
    for (const s of w.structures) s.makesUnits = false;
    const foe = bunkerOf(w, 6);
    const mine = squad(w, 0, 16, foe.x - 45, foe.y);
    squad(w, 1, 24, foe.x - 45, foe.y - 12);
    squad(w, 6, 60, foe.x - 12, foe.y);
    const ai = new AIController(1, 'normal');
    w.issue({ t: 'move', player: 0, units: mine, x: foe.x, y: foe.y, attack: true });
    const got = play(w, 30, [ai]);
    expect(said(got, 1)).toContain('retreat');
    const left = w.units.filter((u) => u.alive && u.owner === 1 && u.type !== UT.Builder).length;
    expect(left).toBeGreaterThan(3);
    expect(armyAt(w, 1, foe.x, foe.y)).toBeGreaterThan(60);
    // the player sends in new soldiers right away
    const more = squad(w, 0, 16, foe.x - 60, foe.y);
    w.issue({ t: 'move', player: 0, units: more, x: foe.x, y: foe.y, attack: true });
    expect(said(play(w, 5, [ai]), 1)).toEqual([]);
  });

  it('waits for new soldiers after its army died at once, even while the player goes on, unless it is asked', () => {
    const w = make();
    for (const s of w.structures) s.makesUnits = false;
    const foe = bunkerOf(w, 6);
    const attack = (n: number) => w.issue({ t: 'move', player: 0, units: squad(w, 0, n, foe.x - 45, foe.y), x: foe.x, y: foe.y, attack: true });
    attack(16);
    const theirs = squad(w, 1, 24, foe.x - 45, foe.y - 12);
    const ai = new AIController(1, 'normal');
    expect(said(play(w, 8, [ai]), 1)).toEqual(['going']);
    for (const id of theirs.slice(3)) w.killUnit(w.units[id], 6); // as a nuke would
    for (const u of w.units) if (u.alive && u.owner === 0 && u.type !== UT.Builder) w.killUnit(u, 6);
    expect(said(play(w, 3, [ai]), 1)).toEqual(['retreat']);
    attack(16);
    squad(w, 1, 12, foe.x - 70, foe.y - 12);
    expect(said(play(w, AI_PARTNER.restAfter * 0.6, [ai]), 1)).toEqual([]);
    expect(armyAt(w, 1, foe.x, foe.y)).toBeGreaterThan(70);
    signal(w, 0, 'attack', foe.x, foe.y);
    expect(said(play(w, 3, [ai]), 1)).toEqual(['going']);
  });

  it('does not go along by itself with a handful of soldiers', () => {
    const w = make();
    for (const s of w.structures) s.makesUnits = false;
    const foe = bunkerOf(w, 6);
    w.issue({ t: 'move', player: 0, units: squad(w, 0, 20, foe.x - 50, foe.y), x: foe.x, y: foe.y, attack: true });
    squad(w, 1, AI_PARTNER.minArmy - 4, foe.x - 50, foe.y - 12);
    const ai = new AIController(1, 'normal');
    expect(said(play(w, 5, [ai]), 1)).toEqual([]);
    squad(w, 1, 8, foe.x - 60, foe.y - 12);
    expect(said(play(w, 3, [ai]), 1)).toEqual(['going']);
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

  describe('at a place it was asked to defend', () => {
    const place = { x: 62.5, y: 162.5 };
    /** The partner's army has come there from its corner, and `fight` starts one between the player and an enemy so far away, in the direction of the middle. */
    const guard = () => {
      const w = make();
      const b = w.addStructure(0, ST.Bunker, place.x, place.y, true);
      for (const s of w.structures) s.makesUnits = false;
      const at = (d: number): [number, number] => [place.x + d * Math.SQRT1_2, place.y - d * Math.SQRT1_2];
      squad(w, 1, 24, ...at(-25));
      const ai = new AIController(1, 'normal');
      signal(w, 0, 'defend', place.x, place.y);
      play(w, 10, [ai]);
      const attack = (player: number, units: number[], [x, y]: [number, number]) => w.issue({ t: 'move', player, units, x, y, attack: true });
      const fight = (d: number, mine: number, theirs: number) => {
        attack(0, squad(w, 0, mine, ...at(d)), at(d + 13));
        attack(2, squad(w, 2, theirs, ...at(d + 13)), at(d));
      };
      const enemies = (player = 2) => w.units.filter((u) => u.alive && u.owner === player && u.type !== UT.Builder).length;
      const shooting = () => w.units.filter((u) => u.alive && u.owner === 1 && u.inRange).length;
      return { w, ai, b, at, attack, fight, enemies, shooting, from: () => armyAt(w, 1, place.x, place.y) };
    };

    it('helps the player in a fight close to it, and goes back', () => {
      const { w, ai, fight, enemies, shooting, from } = guard();
      expect(from()).toBeLessThan(12);
      fight(22, 12, 18);
      play(w, 6, [ai]);
      expect(shooting()).toBeGreaterThan(3);
      play(w, 10, [ai]);
      expect(enemies()).toBe(0);
      play(w, 8, [ai]);
      expect(from()).toBeLessThan(12);
    });

    it('leaves a fight far away alone, and one it would lose', () => {
      for (const [d, foes] of [[45, 18], [22, 60]]) {
        const { w, ai, fight, from } = guard();
        fight(d, 12, foes);
        play(w, 4, [ai]);
        expect(from()).toBeLessThan(12);
      }
    });

    it('goes out to enemies who shoot at the bunker from the other side', () => {
      const { w, ai, b, at, enemies } = guard();
      w.issue({ t: 'attack', player: 2, units: squad(w, 2, 15, ...at(18)), target: b.id, isStruct: true });
      play(w, 15, [ai]);
      expect(enemies()).toBe(0);
    });

    it('stays while more enemies are at the place itself', () => {
      const { w, ai, attack, fight, enemies, from } = guard();
      attack(4, squad(w, 4, 14, place.x - 18, place.y), [place.x, place.y]);
      fight(26, 5, 7);
      play(w, 4, [ai]);
      expect(enemies(2)).toBeGreaterThan(0);
      expect(from()).toBeLessThan(12);
    });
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

  it('answers a player whose bunkers are gone, and goes where they point', () => {
    const w = make();
    const foe = w.addStructure(6, ST.Bunker, 62.5, 162.5, true);
    w.destroyStruct(bunkerOf(w, 0), 2);
    squad(w, 1, 30, 25, 110);
    play(w, 1);
    expect(w.players[0].alive).toBe(false);
    const from = armyAt(w, 1, foe.x, foe.y);
    signal(w, 0, 'attack', foe.x, foe.y);
    expect(said(play(w, 6, [new AIController(1, 'normal')]), 1)).toEqual(['going']);
    expect(armyAt(w, 1, foe.x, foe.y)).toBeLessThan(from - 15);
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

  it('repairs the bunker of the player once its own are fine', () => {
    const w = make();
    const mine = bunkerOf(w, 0);
    const its = bunkerOf(w, 1);
    mine.hp = mine.maxHp * 0.4;
    its.hp = its.maxHp * 0.7;
    w.players[1].minerals = 300; // enough to repair, not to build
    const ai = new AIController(1, 'normal');
    const builder = w.units.find((u) => u.alive && u.owner === 1 && u.type === UT.Builder)!;
    play(w, 2, [ai]);
    expect([builder.order, builder.target]).toEqual([Order.Repair, its.id]);
    its.hp = its.maxHp;
    play(w, 12, [ai]);
    expect([builder.order, builder.target]).toEqual([Order.Repair, mine.id]);
    expect(mine.hp).toBeGreaterThan(mine.maxHp * 0.4);
  });

  describe('with a nuke', () => {
    /** Forty enemies in the open late in a match, two soldiers who see them, and the computer's builder this far away. */
    const crowd = (away: number) => {
      const w = make();
      for (const s of w.structures) s.makesUnits = false;
      w.tick = (AI.normal.nukeFrom + AI.normal.nukeSpread) * SIM_HZ;
      for (const p of [0, 4]) w.players[p].upgrades.armor = 30; // only a nuke can kill here
      w.issue({ t: 'stop', player: 4, units: squad(w, 4, 40, 60, 60), hold: true });
      for (const x of [36, 84]) w.spawnUnit(1, UT.Trooper, x, 64);
      const builder = w.units.find((u) => u.alive && u.owner === 1 && u.type === UT.Builder)!;
      builder.x = 60 + away;
      builder.y = 64;
      play(w, 0.5);
      return { w, builder, ai: new AIController(1, 'normal') };
    };

    it('uses it on a crowd of enemies', () => {
      const { w, ai } = crowd(24);
      play(w, 1.5, [ai]);
      expect(w.players[1].nukes).toBe(0);
    });

    it('keeps it while the player fights in that crowd', () => {
      const { w, ai } = crowd(24);
      const mine = squad(w, 0, 16, 60, 62);
      play(w, 1.5, [ai]);
      expect(mine.filter((id) => w.units[id].alive).length).toBeGreaterThan(8);
      expect(w.players[1].nukes).toBe(1);
    });

    it('turns back when the player walks into the blast', () => {
      const { w, builder, ai } = crowd(62);
      play(w, 1.5, [ai]);
      expect(builder.order).toBe(Order.Nuke);
      squad(w, 0, 16, 60, 62);
      play(w, 1.5, [ai]);
      expect(builder.order).not.toBe(Order.Nuke);
      expect(w.players[1].nukes).toBe(1);
    });
  });
});

describe('signals on screen', () => {
  const at = (from: number, kind: SignalKind, x: number, y: number) => ({ from, kind, x, y });

  it('go after a while, a partner\'s later than your own', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0);
    m.add(at(1, 'defend', 150, 50), 0);
    m.update(6);
    expect(m.list.map((s) => s.from)).toEqual([1]);
    m.update(6);
    expect(m.list).toEqual([]);
  });

  it('carry the answer, and stay long enough to read it', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0);
    m.update(4.5);
    m.add(at(1, 'going', 55, 50), 0);
    expect(m.list).toMatchObject([{ from: 0, kind: 'attack', reply: { from: 1, text: 'On my way' } }]);
    m.update(3);
    expect(m.say(1, 'gathering', 0)).toBeNull();
    expect(m.list[0].reply!.text).toBe('I need more soldiers first');
    m.update(5);
    expect(m.list).toEqual([]);
    expect(m.say(1, 'busy', 0)).toBe('I have to defend first'); // nothing left to put it on: a notice says it
  });

  it('tell whether somebody says something, so that the line about them does not say it twice', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0);
    expect([m.speaks(0), m.speaks(1)]).toEqual([true, false]);
    m.say(1, 'gathering', 0);
    expect([m.speaks(1), m.speaks(1, 'defend')]).toEqual([true, false]);
    m.add(at(1, 'defend', 150, 50), 0);
    expect(m.speaks(1, 'defend')).toBe(true);
    m.update(20);
    expect([m.speaks(0), m.speaks(1)]).toEqual([false, false]);
  });

  it('go together with their words where the sign alone says too little', () => {
    const m = new SignalMarks();
    m.add(at(1, 'retreat', 50, 50), 0);
    expect(m.list[0].words).toBe(m.list[0].until);
    m.add(at(1, 'defend', 150, 50), 0);
    expect(m.list[1].words).toBeLessThan(m.list[1].until);
  });

  it('say it in words until those were read, and again when somebody answers', () => {
    const m = new SignalMarks();
    const says = () => m.list.map((s) => s.words > s.age);
    m.add(at(1, 'attack', 50, 50), 0);
    m.update(3);
    expect(says()).toEqual([true]);
    m.update(1.5);
    expect(says()).toEqual([false]); // the pin alone
    m.add(at(0, 'going', 55, 50), 0);
    expect(says()).toEqual([true]);
  });

  it('show an "on my way" to somewhere else on its own', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0);
    m.add(at(1, 'going', 150, 150), 0);
    expect(m.list.map((s) => s.kind)).toEqual(['attack', 'going']);
  });

  it('replace an older one on the same spot instead of piling up', () => {
    const m = new SignalMarks();
    m.add(at(0, 'look', 50, 50), 0);
    m.add(at(0, 'attack', 53, 50), 0);
    m.add(at(1, 'defend', 53, 50), 0);
    expect(m.list.map((s) => [s.from, s.kind])).toEqual([[0, 'attack'], [1, 'defend']]);
  });

  it('give way to where the same player goes next, but a call for help stays', () => {
    const m = new SignalMarks();
    m.add(at(0, 'attack', 50, 50), 0);
    m.add(at(1, 'attack', 90, 50), 0);
    m.add(at(1, 'defend', 20, 150), 0);
    m.add(at(0, 'retreat', 20, 180), 0);
    m.add(at(1, 'going', 150, 150), 0);
    expect(m.list.map((s) => [s.from, s.kind])).toEqual([[1, 'defend'], [0, 'retreat'], [1, 'going']]);
  });

  it('show only the newest answer of a partner', () => {
    const m = new SignalMarks();
    m.add(at(0, 'defend', 50, 50), 0);
    m.add(at(1, 'going', 50, 50), 0);
    m.add(at(0, 'attack', 150, 50), 0);
    expect(m.list.map((s) => s.reply?.text)).toEqual(['On my way', undefined]);
    m.say(1, 'busy', 0);
    expect(m.list.map((s) => s.reply?.text)).toEqual([undefined, 'I have to defend first']);
  });

  it('share one badge when they are about the same place, and the newest one gives it its sign', () => {
    const [far, mine, partners] = [{ x: 300, y: 80 }, { x: 100, y: 80 }, { x: 110, y: 90 }];
    expect(together([far, mine, partners], 46)).toEqual([[mine, partners], [far]]);
    expect(together([mine, partners, far], 10)).toEqual([[far], [partners], [mine]]);
  });

  it('keep their words apart, however many there are', () => {
    const at = (left: number, top: number) => ({ left, right: left + 100, top, bottom: top + 20 });
    expect(wayClear(at(0, 50), [], -1)).toBe(0);
    expect(wayClear(at(0, 50), [at(120, 50), at(0, 70)], -1)).toBe(0); // beside it and right below it
    expect(wayClear(at(0, 50), [at(40, 45)], -1)).toBe(-25);
    expect(wayClear(at(0, 50), [at(40, 45)], 1)).toBe(15);
    expect(wayClear(at(0, 50), [at(40, 26), at(80, 45)], -1)).toBe(-44); // the first step up runs into the next one
  });

  it('can be clicked at the edge of the screen', () => {
    const m = new SignalMarks();
    m.add(at(1, 'defend', 150, 50), 0);
    expect(m.edgeAt(900, 40, 30)).toBeUndefined();
    m.list[0].edge = { x: 905, y: 45 };
    expect(m.edgeAt(900, 40, 30)).toBe(m.list[0]);
    expect(m.edgeAt(800, 40, 30)).toBeUndefined();
  });
});
