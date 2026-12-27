import { describe, expect, it } from 'vitest';
import { COACH, MODES, ST, STRUCT_ORDERS, STRUCT_STATS, UT, type UnitType } from '../src/config';
import { Order, type SimEvent, type Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { withKeys } from '../src/settings/keys';
import { FightWatch, type Loss } from '../src/ui/coach';

// The player is 0 with partner 1. Player 2 is an enemy, and so is 4, from another team.
const name = (p: number) => MODES.teams.names[p];
const PARTNER = name(1);
const FOE = name(2);

/** The board of a match where nobody makes soldiers. */
function board(): World {
  const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  w.step();
  w.events.length = 0;
  return w;
}

/** A block of soldiers, six wide. */
const squad = (w: World, owner: number, n: number, x: number, y: number, type: UnitType = UT.Trooper, elite = false): Unit[] =>
  Array.from({ length: n }, (_, i) => w.spawnUnit(owner, type, x + (i % 6) * 2, y + Math.floor(i / 6) * 2, elite)!);

const charge = (w: World, units: Unit[], x: number, y: number) => w.issue({ t: 'move', player: units[0].owner, units: units.map((u) => u.id), x, y, attack: true });

/** A heading and one line, so it can be read in a fight, and the heading is never about the past. Every explanation in these tests goes through here. */
function brief(loss: Loss): Loss {
  const [now, why] = withKeys(loss.text).split('</strong>').map((t) => t.replace(/<[^>]+>/g, '').trim());
  // what has to be waited for is counted beside the words
  expect(now.length, now).toBeLessThanOrEqual(loss.goal ? 46 : 56);
  expect(why.length, why).toBeLessThanOrEqual(loss.goal ? 54 : 66);
  expect(now).not.toMatch(/lost|killed|beat /);
  // whoever does what it asks for is rid of it, so its name is the one the tips know that by
  const [asks] = loss.text.split('</strong>');
  for (const [words, does] of [['{attack}', 'attack'], ['to help: hold', 'signal'], ['{up-weapons}', 'upgrade'], ['{elite}', 'elite'], ['Build a Turret:', 'turret']]) if (asks.includes(words)) expect(loss.follow).toBe(does);
  return loss;
}

/** Plays on and collects what is said about the fights. */
function follow(w: World, seconds: number, f = new FightWatch(0, name)): Loss[] {
  const said: Loss[] = [];
  for (const end = w.time + seconds; w.time < end;) {
    w.step();
    for (const e of w.events) f.onEvent(e, w);
    w.events.length = 0;
    const loss = f.update(w);
    if (loss) said.push(brief(loss));
  }
  return said;
}
const watch = (w: World, seconds: number, f?: FightWatch): string[] => follow(w, seconds, f).map((l) => l.text);

/** Open ground far from every bunker and from the steam. The player's side stands left, and the enemies this far away. */
const [X, Y, GAP] = [90, 40, 24];
const FAR = X + GAP;

/** Both sides walk at each other. */
function battle(w: World, ours: Unit[], theirs: Unit[], seconds = 30): string[] {
  charge(w, ours, FAR, Y);
  charge(w, theirs, X, Y);
  return watch(w, seconds);
}

/** Lets a watcher see a scripted loss: `kill` runs once, then nothing happens until the fight counts as over. */
function witness(w: World, kill: () => void): Loss | null {
  const f = new FightWatch(0, name);
  w.step();
  w.events.length = 0;
  kill();
  for (const e of w.events) f.onEvent(e, w);
  w.events.length = 0;
  let loss: Loss | null = null;
  for (let i = 0; i < 200 && !loss; i++) {
    loss = f.update(w);
    w.tick++;
  }
  return loss && brief(loss);
}
const report = (w: World, kill: () => void): string | null => witness(w, kill)?.text ?? null;

/** The two numbers in "You lost 20 soldiers, Crimson lost 6". */
const losses = (text: string) => /lost (\d+) soldiers, \w+ lost (\d+)/.exec(text)!.slice(1).map(Number);

/** A shot of player 2 that lands beside the squad at (70, 100). */
const SHOT = { t: 'hit', x: 75, y: 102, owner: 2, type: UT.Howitzer, arc: true, sx: 90, sy: 90, target: -1, struct: false, turret: false, unit: 0, splash: 3, instant: true } as SimEvent;
const TURRET_SHOT = { ...SHOT, type: UT.Trooper, splash: 0, turret: true, unit: -1 } as SimEvent;

describe('why a fight was lost', () => {
  it('names a nuke, and whose it was', () => {
    const w = board();
    squad(w, 0, 14, 70, 100);
    expect(report(w, () => w.detonate(4, 75, 102))).toMatch(new RegExp(`${name(4)} has no nuke left now<.*Everyone starts with one`));
    const v = board();
    squad(v, 0, 14, 70, 100);
    expect(report(v, () => v.detonate(0, 75, 102))).toMatch(/your own nuke<.*It killed 14 of them/);
  });

  it('notices soldiers that walked instead of fighting', () => {
    const w = board();
    const mine = squad(w, 0, 14, 70, 100);
    w.issue({ t: 'move', player: 0, units: mine.map((u) => u.id), x: 20, y: 100, attack: false });
    expect(report(w, () => mine.slice(0, 12).forEach((u) => w.killUnit(u, 2)))).toMatch(/shoot on the way: {army} {attack} {LMB}<.*12 soldiers who walked/);
  });

  it('notices soldiers told to shoot only the building', () => {
    const w = board();
    const mine = squad(w, 0, 14, 70, 100);
    const b = w.structures.find((x) => x.owner === 2 && x.type === ST.Bunker)!;
    w.issue({ t: 'attack', player: 0, units: mine.map((u) => u.id), target: b.id, isStruct: true });
    expect(report(w, () => mine.slice(0, 12).forEach((u) => w.killUnit(u, 2)))).toMatch(/^<strong>Click the ground.*12 soldiers who shot only the building/);
  });

  it('names a Howitzer or a turret that did most of the killing', () => {
    for (const [ev, word] of [[SHOT, 'Howitzer'], [TURRET_SHOT, 'Turret']] as const) {
      const w = board();
      const mine = squad(w, 0, 14, 70, 100);
      expect(report(w, () => { w.events.push(ev); mine.slice(0, 12).forEach((u) => w.killUnit(u, 2)); })).toMatch(new RegExp(`${word}.*<.*It killed 12`));
    }
  });

  it('says that more enemies were shooting, and what that cost both sides', () => {
    const w = board();
    const [text, ...more] = battle(w, squad(w, 0, 20, X, Y), squad(w, 2, 34, FAR, Y));
    expect(text).toMatch(new RegExp(`^<strong>Wait until you have 50 soldiers, then attack</strong> You lost 20 soldiers, ${FOE} lost \\d+\\.$`));
    expect(losses(text)[1]).toBe(34 - w.units.filter((u) => u.alive && u.owner === 2).length);
    expect(more).toEqual([]);
  });

  it('never tells a full army to wait until it is full', () => {
    const w = board();
    const alone = battle(w, squad(w, 0, 46, X, Y), squad(w, 2, 80, FAR + 8, Y))[0];
    expect(alone).toMatch(new RegExp(`^<strong>Call ${PARTNER} to help: hold`));
    const v = board();
    const ours = [...squad(v, 0, 46, X, Y), ...squad(v, 1, 34, X + 12, Y)];
    charge(v, ours.slice(46), FAR, Y);
    expect(battle(v, ours.slice(0, 46), squad(v, 2, 160, FAR + 8, Y))[0]).toMatch(/^<strong>Attack where fewer enemies stand/);
  });

  it('names stronger soldiers: their kind, elites or upgrades, whichever matters most', () => {
    const w = board();
    expect(battle(w, squad(w, 0, 20, X, Y), squad(w, 2, 20, FAR, Y, UT.Brute))[0]).toMatch(/closer to the middle<.*Tiles there make Brutes: 10 match <b>1[2-4]<\/b> Troopers\./);
    const v = board();
    expect(battle(v, squad(v, 0, 20, X, Y), squad(v, 2, 20, FAR, Y, UT.Trooper, true))[0]).toMatch(/one can be elite<.*10 elite Troopers match <b>1[2-4]<\/b> normal ones/);
    const u = board();
    Object.assign(u.players[2].upgrades, { weapons: 6, armor: 6 });
    (u as unknown as { recomputeDerived(p: number): void }).recomputeDerived(2);
    expect(battle(u, squad(u, 0, 20, X, Y), squad(u, 2, 20, FAR, Y))[0]).toMatch(/{up-weapons}<.*Theirs are upgraded: 10 match <b>1[2-4]<\/b> of yours/);
  });

  it('only names keys for what the player can pay for right now', () => {
    const upgraded = (minerals: number) => {
      const w = board();
      w.players[0].minerals = minerals; // and what the kills pay
      Object.assign(w.players[0].upgrades, { weapons: 10, armor: 10 });
      Object.assign(w.players[2].upgrades, { weapons: 16, armor: 16 });
      for (const p of [0, 2]) (w as unknown as { recomputeDerived(p: number): void }).recomputeDerived(p);
      return battle(w, squad(w, 0, 20, X, Y), squad(w, 2, 20, FAR, Y))[0];
    };
    expect(upgraded(0)).toMatch(/^<strong>Save 275 minerals to upgrade your damage</);
    expect(upgraded(275)).toMatch(/{upgrades} {up-weapons}</);
    const elites = (minerals: number) => {
      const w = board();
      w.players[0].minerals = minerals;
      const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
      const second = w.structures.find((s) => s.owner === 6 && s.type === ST.Bunker)!;
      Object.assign(second, { owner: home.owner });
      w.players[0].bunkerCount = 2;
      return battle(w, squad(w, 0, 20, X, Y), squad(w, 2, 20, FAR, Y, UT.Trooper, true))[0];
    };
    expect(elites(STRUCT_ORDERS.elite.cost - 500)).toMatch(/^<strong>Save [\d,]+ minerals to make a bunker elite</);
    expect(elites(STRUCT_ORDERS.elite.cost)).toMatch(/{bunkers} {elite}</);
  });

  it('notices soldiers that came one after another', () => {
    const w = board();
    const mine = [0, 1, 2, 3].flatMap((i) => squad(w, 0, 6, X - i * 22, Y));
    const [text] = battle(w, mine, squad(w, 2, 24, FAR, Y));
    expect(text).toMatch(/^<strong>Gather your whole army first.*Only <b>\d+<\/b> of your \d+ soldiers/);
    expect(Number(/<b>(\d+)<\/b>/.exec(text)![1])).toBeLessThan(12);
  });

  it('notices a second team', () => {
    const w = board();
    const mine = squad(w, 0, 24, X, Y);
    charge(w, squad(w, 4, 18, X - GAP, Y), FAR, Y);
    expect(battle(w, mine, squad(w, 2, 18, FAR, Y))[0]).toMatch(/^<strong>Let the two teams fight each other first.*24 soldiers between them/);
  });

  it('has different advice for a fight at home, with keys only when the turret can be paid for', () => {
    const at = (minerals: number) => {
      const w = board();
      const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
      squad(w, 0, 15, home.x + 8, home.y - 4);
      charge(w, squad(w, 2, 34, home.x + 26, home.y - 6), home.x + 8, home.y);
      w.players[0].minerals = minerals;
      return watch(w, 25)[0];
    };
    const { cost } = STRUCT_STATS[ST.Turret];
    expect(at(0)).toMatch(new RegExp(`^<strong>Save ${cost} minerals for a Turret<.*at home`));
    expect(at(cost)).toMatch(/^<strong>Build a Turret: {builder} {.*at home/);
  });

  it('says who did it, for the picture', () => {
    const loss = (ev?: SimEvent) => {
      const w = board();
      const mine = squad(w, 0, 14, 70, 100);
      return witness(w, () => { if (ev) w.events.push(ev); mine.forEach((u) => w.killUnit(u, 2)); });
    };
    expect(loss(SHOT)?.by).toEqual({ owner: 2, unit: UT.Howitzer });
    expect(loss(TURRET_SHOT)?.by).toEqual({ owner: 2, struct: ST.Turret });
    const w = board();
    squad(w, 0, 14, 70, 100);
    expect(witness(w, () => w.detonate(4, 75, 102))?.by).toEqual({ owner: 4, nuke: true });
    // of two kinds, the one that fired the most, or the one that the words are about
    const v = board();
    charge(v, squad(v, 0, 20, X, Y), FAR, Y);
    charge(v, [...squad(v, 2, 28, FAR, Y), ...squad(v, 2, 6, FAR + 4, Y, UT.Raider)], X, Y);
    expect(follow(v, 30)[0].by).toEqual({ owner: 2, unit: UT.Trooper });
    const u = board();
    charge(u, squad(u, 0, 20, X, Y), FAR, Y);
    charge(u, squad(u, 2, 20, FAR, Y, UT.Brute), X, Y);
    expect(follow(u, 30)[0].by).toEqual({ owner: 2, unit: UT.Brute });
  });

  it('names nobody that the player did not see', () => {
    const w = board();
    const mine = squad(w, 0, 14, 70, 100);
    w.issue({ t: 'move', player: 0, units: mine.map((u) => u.id), x: 20, y: 100, attack: false });
    expect(witness(w, () => mine.forEach((u) => w.killUnit(u, 2)))?.by).toBeNull();
  });

  it('explains an army that is gone after an even fight, which is no trouble', () => {
    const w = board();
    const ours = squad(w, 0, 14, 70, 100);
    const theirs = squad(w, 2, 14, 74, 106);
    const loss = witness(w, () => ours.forEach((u, i) => { w.killUnit(u, 2); w.killUnit(theirs[i], 0); }))!;
    expect(loss.text).toMatch(/A close fight.*You lost 14 soldiers, they lost 14\./); // nobody fired here, so nobody knows their name
    expect(loss.fair).toBe(true);
    const v = board();
    const [lost] = follow(v, 30, (charge(v, squad(v, 0, 20, X, Y), FAR, Y), charge(v, squad(v, 2, 34, FAR, Y), X, Y), undefined));
    expect(lost.fair).toBe(false);
  });

  it('waits for the end of an even fight, but not of one that goes badly', () => {
    const end = COACH.fightSeconds + 15;
    /** One of the player's soldiers dies every second while it walks, and an enemy too if it is `even`. When something is said. */
    const said = (even: boolean): number | undefined => {
      const w = board();
      const f = new FightWatch(0, name);
      const start = w.time;
      for (let s = 0; s < end + 10; s++) {
        if (s < end) {
          const [mine] = squad(w, 0, 1, 70, 100);
          mine.order = Order.Move;
          w.killUnit(mine, 2);
          if (even) w.killUnit(squad(w, 2, 1, 74, 100)[0], 0);
        }
        if (follow(w, 1, f).length) return w.time - start;
      }
      return undefined;
    };
    expect(said(true)).toBeGreaterThan(end);
    expect(said(false)).toBeLessThan(end);
  });

  it('counts the partner on one side when it counts what both killed on the other', () => {
    const w = board();
    const ours = squad(w, 0, 14, 70, 100);
    const partners = squad(w, 1, 10, 70, 108);
    const theirs = squad(w, 2, 40, 80, 100);
    const text = report(w, () => {
      for (const u of [...ours, ...partners]) w.killUnit(u, 2);
      theirs.forEach((u, i) => w.killUnit(u, i % 2));
    });
    expect(text).toMatch(new RegExp(`You won this fight.*You and ${PARTNER} lost 24, they lost 40\\.`));
  });

  it('says nothing about a small fight or one that was won, also when the partner did the killing', () => {
    const w = board();
    const mine = squad(w, 0, 14, 70, 100);
    expect(report(w, () => mine.slice(0, COACH.minLosses - 1).forEach((u) => w.killUnit(u, 2)))).toBeNull();
    const v = board();
    expect(battle(v, squad(v, 0, 24, X, Y), squad(v, 2, 16, FAR, Y))).toEqual([]);
    const u = board();
    const front = squad(u, 0, 12, X + 6, Y);
    squad(u, 0, 14, X - 40, Y); // the rest of the army is not in this fight
    charge(u, squad(u, 1, 30, X - 12, Y, UT.Sniper), FAR, Y);
    const said = battle(u, front, squad(u, 2, 24, FAR, Y));
    expect(said.filter((t) => !/A close fight|You won this fight/.test(t))).toEqual([]);
  });

  it('says the same thing only a few times in a match', () => {
    const w = board();
    const f = new FightWatch(0, name);
    const said: string[] = [];
    for (let i = 0; i < COACH.sayTimes + 2; i++) {
      charge(w, squad(w, 0, 16, X, Y), FAR, Y);
      charge(w, squad(w, 2, 30, FAR, Y), X, Y);
      said.push(...watch(w, COACH.quietSeconds, f));
      for (const u of w.units) if (u.alive) w.killUnit(u, -1);
    }
    expect(said.length).toBe(COACH.sayTimes);
    expect(f.setbacks).toBe(COACH.sayTimes + 2);
  });

  it('forgets fights that happened while nobody asked', () => {
    const w = board();
    const f = new FightWatch(0, name);
    const mine = squad(w, 0, 14, 70, 100);
    mine.forEach((u) => w.killUnit(u, 2));
    for (const e of w.events) f.onEvent(e, w);
    for (let i = 0; i < 400; i++) w.step(); // the tips are off
    w.events.length = 0;
    expect(f.update(w)).toBeNull();
    expect(f.setbacks).toBe(0);
  });

  it('counts lost armies in a row, but not nukes, and starts over when an enemy bunker falls', () => {
    const w = board();
    const f = new FightWatch(0, name);
    const lose = (nuke: boolean) => {
      const mine = squad(w, 0, 14, 70, 100);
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
    f.onEvent({ t: 'structDeath', x: 0, y: 0, owner: 2, type: ST.Bunker, killer: -1 } as SimEvent, w);
    expect(f.setbacks).toBe(2);
    f.onEvent({ t: 'structDeath', x: 0, y: 0, owner: 2, type: ST.Bunker, killer: 1 } as SimEvent, w);
    expect(f.setbacks).toBe(0);
  });
});
