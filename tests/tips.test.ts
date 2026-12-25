import { describe, expect, it } from 'vitest';
import { COACH, MODES, NUKE, ST, STRUCT_STATS, UPGRADES, UT } from '../src/config';
import type { Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { withKeys } from '../src/settings/keys';
import { FightWatch, matchLesson } from '../src/ui/coach';
import { TIP_LIST, TipEngine } from '../src/ui/tips';

const name = (p: number) => MODES.teams.names[p];
const make = () => new World({ seed: 3, humanPlayer: true, mode: 'teams' });
const squad = (w: World, owner: number, n: number, x: number, y: number, type: 0 | 1 | 2 | 3 = UT.Trooper): Unit[] =>
  Array.from({ length: n }, (_, i) => w.spawnUnit(owner, type, x + (i % 6) * 2, y + Math.floor(i / 6) * 2)!);

const see = (w: World) => w.fog.update(w.units, w.unitHigh, w.structures, w.players.map((p) => p.alive));

/** Lets a watcher see a scripted fight: `kill` runs once, then nothing happens until the fight counts as over. */
function report(w: World, kill: () => void): string | null {
  const f = new FightWatch(0, name);
  w.step();
  w.events.length = 0;
  see(w);
  kill();
  for (const e of w.events) f.onEvent(e, w);
  w.events.length = 0;
  let text: string | null = null;
  for (let i = 0; i < 200 && !text; i++) {
    text = f.update(w);
    w.tick++;
  }
  return text;
}

describe('why a fight was lost', () => {
  it('names a nuke, and whose it was', () => {
    const w = make();
    squad(w, 0, 14, 70, 100);
    expect(report(w, () => w.detonate(4, 75, 102))).toContain("Amber's nuke");
    const v = make();
    squad(v, 0, 14, 70, 100);
    expect(report(v, () => v.detonate(0, 75, 102))).toContain('Your own nuke');
  });

  it('notices soldiers that walked instead of fighting', () => {
    const w = make();
    const mine = squad(w, 0, 14, 70, 100);
    w.issue({ t: 'move', player: 0, units: mine.map((u) => u.id), x: 20, y: 100, attack: false });
    expect(report(w, () => mine.slice(0, 12).forEach((u) => w.killUnit(u, 2)))).toContain('while they were walking');
  });

  it('notices soldiers told to shoot only the building', () => {
    const w = make();
    const mine = squad(w, 0, 14, 70, 100);
    const b = w.structures.find((x) => x.owner === 2 && x.type === ST.Bunker)!;
    w.issue({ t: 'attack', player: 0, units: mine.map((u) => u.id), target: b.id, isStruct: true });
    expect(report(w, () => mine.slice(0, 12).forEach((u) => w.killUnit(u, 2)))).toContain('only the building');
  });

  it('never tells a full army to come back with a full army', () => {
    const w = make();
    const mine = squad(w, 0, 46, 70, 100);
    squad(w, 2, 80, 74, 108);
    const text = report(w, () => mine.slice(0, 40).forEach((u) => w.killUnit(u, 2)));
    expect(text).toMatch(/met 80 enemies/);
    expect(text).not.toMatch(/until your army is full/);
  });

  it('explains an army that is gone after an even fight', () => {
    const w = make();
    const ours = squad(w, 0, 14, 70, 100);
    const theirs = squad(w, 2, 14, 74, 106);
    expect(report(w, () => ours.forEach((u, i) => { w.killUnit(u, 2); w.killUnit(theirs[i], 0); }))).toContain('took 1');
  });

  it('counts lost armies in a row, but not nukes, and starts over when an enemy bunker falls', () => {
    const w = make();
    const f = new FightWatch(0, name);
    const lose = (nuke: boolean) => {
      const mine = squad(w, 0, 14, 70, 100);
      squad(w, 2, 40, 74, 108);
      see(w);
      w.events.length = 0;
      if (nuke) w.detonate(4, 75, 102);
      else mine.forEach((u) => w.killUnit(u, 2));
      for (const e of w.events) f.onEvent(e, w);
      w.events.length = 0;
      for (let i = 0; i < 200; i++) { f.update(w); w.tick++; }
    };
    lose(false);
    lose(false);
    expect(f.setbacks).toBe(2);
    lose(true);
    expect(f.setbacks).toBe(2);
    // blown up by its owner: nobody's success, and no killer to look up
    f.onEvent({ t: 'structDeath', x: 0, y: 0, owner: 2, type: ST.Bunker, killer: -1 } as Parameters<FightWatch['onEvent']>[0], w);
    expect(f.setbacks).toBe(2);
    f.onEvent({ t: 'structDeath', x: 0, y: 0, owner: 2, type: ST.Bunker, killer: 1 } as Parameters<FightWatch['onEvent']>[0], w);
    expect(f.setbacks).toBe(0);
  });

  it('notices being outnumbered, and counts only enemies in view', () => {
    const w = make();
    const mine = squad(w, 0, 14, 70, 100);
    squad(w, 2, 40, 74, 108);
    expect(report(w, () => mine.slice(0, 12).forEach((u) => w.killUnit(u, 2)))).toMatch(/about 14 on your side met 40 enemies/);
  });

  it('says nothing about small or fair fights', () => {
    const w = make();
    const mine = squad(w, 0, 14, 70, 100);
    expect(report(w, () => mine.slice(0, COACH.minLosses - 1).forEach((u) => w.killUnit(u, 2)))).toBeNull();
    const v = make();
    const ours = squad(v, 0, 20, 70, 100);
    const theirs = squad(v, 2, 14, 74, 106);
    expect(report(v, () => ours.slice(0, 12).forEach((u, i) => { v.killUnit(u, 2); v.killUnit(theirs[i], 0); }))).toBeNull();
  });
});

describe('tips', () => {
  const engine = (skipBasics = false) => new TipEngine({ human: 0, name, selected: () => 0 }, skipBasics);
  const pass = (t: TipEngine, w: World, seconds: number) => { for (let i = 0; i < seconds * 10; i++) t.update(0.1, w); };

  it('starts with the army, then attacking, and moves on when the player does it', () => {
    const w = make();
    const t = engine();
    pass(t, w, 1);
    expect(t.current?.def.id).toBe('army');
    t.onAction('army');
    pass(t, w, 4);
    expect(t.current?.def.id).toBe('attack');
    t.onAction('attack');
    pass(t, w, 4);
    expect(t.current?.def.id).toBe('upgrade');
  });

  it('skips the controls for someone who did the tutorial', () => {
    const t = engine(true);
    pass(t, make(), 1);
    expect(t.current?.def.id).toBe('upgrade');
  });

  it('does not suggest a bunker before it can be paid for', () => {
    const w = make();
    const t = engine(true);
    const seen = new Set<string>();
    w.players[0].minerals = STRUCT_STATS[ST.Bunker].cost - 1;
    t.onAction('upgrade');
    for (let i = 0; i < 900; i++) { t.update(0.1, w); if (t.current) seen.add(t.current.def.id); }
    expect(seen.has('bunker')).toBe(false);
    w.players[0].minerals++;
    pass(t, w, 6);
    expect(t.current?.def.id).toBe('bunker');
  });

  it('lets an urgent tip in front, and brings the calm one back', () => {
    const w = make();
    const t = engine();
    pass(t, w, 1);
    t.onAction('focus');
    pass(t, w, 0.2);
    expect(t.current?.def.id).toBe('focus');
    pass(t, w, 18);
    expect(t.current?.def.id).toBe('army');
  });

  it('points a nuke at a crowd only when none of the player\'s side is near', () => {
    const w = make();
    const def = TIP_LIST.find((d) => d.id === 'nuke')!;
    squad(w, 2, 30, 90, 90);
    const eye = w.spawnUnit(0, UT.Trooper, 95, 95 + NUKE.radius + 2)!;
    w.tick = 100 * 20;
    for (let i = 0; i < 20; i++) w.step();
    const c = { w, me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 0 };
    w.fog.reveals.push({ player: 0, x: 95, y: 95, radius: 20 });
    see(w);
    eye.x = eye.y = 30;
    expect(def.ready(c)).toBe(true);
    eye.x = 95; eye.y = 97;
    expect(def.ready(c)).toBe(false);
  });

  it('suggests calling the partner once an enemy bunker is known and the army is big enough', () => {
    const w = make();
    const def = TIP_LIST.find((d) => d.id === 'signal')!;
    const c = { w, me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 0 };
    const foe = w.structures.find((s) => s.owner === 6 && s.type === ST.Bunker)!;
    squad(w, 0, 40, foe.x - 14, foe.y - 14);
    expect(def.ready(c)).toBe(false); // nobody has looked yet
    for (let i = 0; i < 20; i++) w.step();
    expect(def.ready(c)).toBe(true);
    expect(def.text(c)).toContain('Aqua');
    w.players[1].alive = false;
    expect(def.ready(c)).toBe(false);
  });

  it('names what to buy in the middle of a match, once each and only while it can be bought', () => {
    const w = make();
    const c = { w, me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 0 };
    const me = w.players[0];
    const wants = () => TIP_LIST.filter((d) => ['cache', 'howitzer', 'gun', 'buynuke'].includes(d.id) && d.ready(c) && !d.done(c)).map((d) => d.id);
    const build = (type: 0 | 1 | 5, x: number, y: number) => {
      const s = w.addStructure(0, type, x, y, true);
      w.step();
      return s;
    };
    me.nukes = 0;
    me.minerals = 10000;
    squad(w, 0, me.supplyCap, 60, 60);
    w.step();
    expect(wants()).toEqual(['buynuke']); // one bunker: neither a cache nor a Howitzer is allowed yet
    me.minerals = NUKE.cost - 1;
    build(ST.Bunker, 62.5, 12.5).elite = true;
    squad(w, 0, me.supplyCap - me.supplyUsed, 60, 70);
    w.step();
    expect(wants()).toEqual(['cache', 'howitzer']);
    build(ST.Depot, 30, 30);
    expect(wants()).toEqual(['howitzer']);
    w.spawnUnit(0, UT.Howitzer, 50, 50);
    expect(wants()).toEqual(['gun']);
    me.minerals = NUKE.cost;
    expect(wants()).toEqual(['gun', 'buynuke']);
    w.issueBuyNuke(0);
    expect(wants()).toEqual(['gun']);
  });

  it('only uses hotkeys that exist, so every keycap can be drawn', () => {
    const c = { w: make(), me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: '', losses: 1 };
    for (const d of TIP_LIST) expect(withKeys(d.text(c)), d.id).not.toMatch(/<kbd>([a-z]|up-)/);
  });
});

describe('the lesson on the end screen', () => {
  it('picks what the player missed most', () => {
    const w = make();
    expect(matchLesson(w, 0, false, true, name).advice).toContain('no soldier upgrades');
    for (const u of UPGRADES.slice(0, 5)) w.players[0].upgrades[u.id] = 3;
    expect(matchLesson(w, 0, false, true, name).advice).toContain('second bunker');
    w.players[0].stats.bunkersBuilt = 3;
    w.players[0].stats.losses = 100;
    expect(matchLesson(w, 0, false, true, name).advice).toContain('100 soldiers');
    expect(matchLesson(w, 0, true, true, name).advice).toContain('Normal');
  });
});
