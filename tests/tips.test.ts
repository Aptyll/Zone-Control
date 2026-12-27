import { beforeEach, describe, expect, it } from 'vitest';
import { CONTROLS, GARRISON, MODES, NUKE, SIM_HZ, ST, STRUCT_STATS, TIPS, TRADE, UPGRADES, UT } from '../src/config';
import { Order, type Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { withKeys } from '../src/settings/keys';
import { matchLesson, nextThing, type Goal } from '../src/ui/coach';
import { forgetRead } from '../src/ui/learned';
import { nextKey, TIP_LIST, TipEngine, type TipDef } from '../src/ui/tips';

const name = (p: number) => MODES.teams.names[p];
const make = () => new World({ seed: 3, humanPlayer: true, mode: 'teams' });
const squad = (w: World, owner: number, n: number, x: number, y: number, type: 0 | 1 | 2 | 3 = UT.Trooper): Unit[] =>
  Array.from({ length: n }, (_, i) => w.spawnUnit(owner, type, x + (i % 6) * 2, y + Math.floor(i / 6) * 2)!);

const see = (w: World) => w.fog.update(w.units, w.unitHigh, w.structures, w.players.map((p) => p.alive));

describe('tips', () => {
  beforeEach(forgetRead); // somebody new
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

  it('leaves somebody alone in a battle, except with what helps there', () => {
    const w = make();
    const t = engine(true);
    const [foe] = squad(w, 2, 1, 60, 60);
    const own = squad(w, 0, TIPS.battle, 58, 60);
    const fight = (on: boolean) => { for (const u of own) u.target = on ? foe.id : -1; };
    fight(true);
    pass(t, w, 60);
    expect(t.current).toBeNull();
    t.onAction('focus');
    pass(t, w, 0.2);
    expect(t.current?.def.id).toBe('focus');
    pass(t, w, 20);
    expect(t.current).toBeNull();
    fight(false);
    pass(t, w, TIPS.pause);
    expect(t.current?.def.id).toBe('upgrade');
  });

  it('reports a lost fight in the middle of the next battle only if that helps there, or after a while', () => {
    const w = make();
    const [foe] = squad(w, 2, 1, 60, 60);
    for (const u of squad(w, 0, TIPS.battle, 58, 60)) u.target = foe.id;
    const after = (now: boolean, seconds: number) => {
      const t = engine(true);
      let loss: unknown = { why: 'kind', text: '<strong>Build closer to the middle</strong> They were better.', by: null, fair: false, now };
      (t as unknown as { fights: { update(): unknown } }).fights.update = () => { const l = loss; loss = null; return l; };
      pass(t, w, seconds);
      return t.current?.def.id;
    };
    expect(after(true, 0.2)).toBe('loss');
    expect(after(false, TIPS.report - 1)).toBeUndefined();
    expect(after(false, TIPS.report + 1)).toBe('loss');
  });

  it('waits until the news has been told, but finishes what it said', () => {
    const w = make();
    const t = engine();
    for (let i = 0; i < 50; i++) t.update(0.1, w, 'news');
    expect(t.current).toBe(null);
    pass(t, w, 0.2);
    expect(t.current?.def.id).toBe('army');
    t.onAction('focus');
    t.update(0.1, w, 'news');
    expect(t.current?.def.id).toBe('army');
    t.update(0.1, w);
    expect(t.current?.def.id).toBe('focus');
  });

  it('makes way for bad news with calm advice, and comes back to it', () => {
    const w = make();
    const calm = { id: 'calm', about: { show: 'trooper' }, text: () => 'Some advice that takes a while to read.', ready: () => true, done: () => false, seconds: 60 } as unknown as TipDef;
    const t = new TipEngine({ human: 0, name, selected: () => 0 }, false, [calm]);
    t.update(TIPS.pause, w);
    expect(t.current?.def.id).toBe('calm');
    t.update(0.1, w, 'news');
    expect(t.current?.def.id).toBe('calm');
    t.update(0.1, w, 'bad');
    expect(t.current).toBe(null);
    pass(t, w, TIPS.gap + 0.2);
    expect(t.current?.def.id).toBe('calm');
    // what helps in the middle of a battle stays
    const now = new TipEngine({ human: 0, name, selected: () => 0 }, false, [{ ...calm, battle: () => true }]);
    now.update(TIPS.pause, w);
    now.update(0.1, w, 'bad');
    expect(now.current?.def.id).toBe('calm');
  });

  it('says how to answer an attack only while it goes on', () => {
    const w = make();
    const t = engine(true);
    const base = w.structures.find((s) => s.owner === 0)!;
    const hit = () => { base.lastHitTick = w.tick; t.onAction('attacked'); };
    w.tick = 1000;
    hit();
    w.tick += CONTROLS.fire.seconds * SIM_HZ;
    pass(t, w, 0.2);
    expect(t.current?.def.id).not.toBe('attacked');
    hit();
    pass(t, w, 0.2);
    expect(t.current?.def.id).toBe('attacked');
  });

  const some = (...tips: Array<Partial<TipDef>>) => new TipEngine({ human: 0, name, selected: () => 0 }, false,
    tips.map((tip) => ({ id: 'x', about: { sign: 'attack' }, seconds: 20, text: () => 'Read me.', ready: () => true, done: () => false, ...tip })));
  /** Real seconds until something else is up than now. */
  const changes = (t: TipEngine, w: World) => {
    const now = t.current;
    let seconds = 0;
    while (t.current === now && seconds < 200) { t.update(0.1, w); seconds += 0.1; }
    return seconds;
  };

  it('goes once it was read, but waits for somebody who follows it, and in the first steps', () => {
    const w = make();
    const lasts = (tip: Partial<TipDef>, followed = false) => {
      forgetRead();
      const t = some(tip);
      pass(t, w, 1);
      t.followed = followed;
      return 1 + changes(t, w);
    };
    const { read } = (() => { const t = some({}); pass(t, w, 1); return t.current!; })();
    expect(lasts({})).toBeCloseTo(read + TIPS.rest, 0);
    expect(lasts({}, true)).toBeCloseTo(20, 0);
    expect(lasts({ basic: true })).toBeCloseTo(20, 0);
    expect(lasts({ seconds: 5 })).toBeCloseTo(5, 0);
  });

  it('leaves room after one that was only read, and goes straight on after one that was followed', () => {
    const w = make();
    const waits = (how: (t: TipEngine) => void, next: Partial<TipDef> = {}) => {
      forgetRead();
      const t = some({ done: (c) => c.did('that') }, { id: 'y', ...next });
      pass(t, w, 1);
      how(t);
      if (t.current) changes(t, w);
      expect(t.current).toBeNull();
      return changes(t, w);
    };
    expect(waits((t) => t.onAction('that'))).toBeCloseTo(TIPS.gap, 0);
    expect(waits(() => {})).toBeCloseTo(TIPS.pause, 0);
    expect(waits((t) => t.dismiss())).toBeCloseTo(TIPS.pause, 0);
    expect(waits((t) => t.dismiss(), { basic: true })).toBeCloseTo(TIPS.gap, 0);
    let hurry = false;
    expect(waits((t) => { t.dismiss(); hurry = true; }, { urgent: true, ready: () => hurry })).toBeLessThan(0.3);
  });

  it('goes first and does not wait for the long pause when its moment is now', () => {
    const w = make();
    let now = false;
    const second = (timely: boolean) => {
      forgetRead();
      const t = some({ id: 'a' }, { id: 'b' }, { id: 'c', ready: () => now, timely: () => timely });
      now = false;
      pass(t, w, 1);
      t.dismiss();
      now = true;
      return [changes(t, w), t.current?.def.id] as const;
    };
    expect(second(false)).toEqual([expect.closeTo(TIPS.pause, 0), 'b']);
    expect(second(true)).toEqual([expect.closeTo(TIPS.gap, 0), 'c']);
  });

  it('tells somebody with half the minerals for a second bunker at once to keep them, and what to press when there are enough', () => {
    const w = make();
    const me = w.players[0];
    const t = engine(true);
    t.onAction('upgrade');
    pass(t, w, 1);
    t.dismiss();
    me.minerals = TIPS.saveFrom - 1;
    pass(t, w, TIPS.pause - 1);
    expect(t.current).toBeNull();
    me.minerals = TIPS.saveFrom;
    pass(t, w, 0.2);
    expect(t.current?.def.id).toBe('save');
    expect(t.count(w)).toEqual({ of: 'minerals', need: STRUCT_STATS[ST.Bunker].cost, have: TIPS.saveFrom });
    me.minerals = STRUCT_STATS[ST.Bunker].cost;
    pass(t, w, TIPS.gap + 0.3);
    expect(t.current?.def.id).toBe('bunker');
  });

  it('goes at once when the player does what a report says, and comes again after the same mistake', () => {
    const w = make();
    const t = engine(true);
    const { fights } = t as unknown as { fights: { update(): unknown } };
    const lose = () => {
      fights.update = () => ({ why: 'walking', text: '<strong>Let them shoot</strong> They walked.', by: null, fair: false, now: true, follow: 'attack' });
      t.update(0.1, w);
      fights.update = () => null;
      return t.current?.def.id;
    };
    for (let i = 0; i < TIPS.reads; i++) {
      expect(lose()).toBe('loss');
      t.onAction('army');
      t.update(0.1, w);
      expect(t.current?.def.id).toBe('loss');
      t.onAction('attack');
      t.update(0.1, w);
      expect(t.current).toBeNull();
    }
    expect(lose()).not.toBe('loss'); // known by now
  });

  it('points at an enemy bunker that is being built, as long as it is weak and the army is not there yet', () => {
    const w = make();
    const def = TIP_LIST.find((d) => d.id === 'site')!;
    const c = { w, me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 0 };
    const site = w.addStructure(2, ST.Bunker, 87.5, 87.5, false);
    squad(w, 0, 40, 30, 30);
    const eye = w.spawnUnit(0, UT.Trooper, 87.5, 75)!;
    see(w);
    expect(def.ready(c)).toBe(true);
    expect(def.pings!(c)[0].of).toBe(site);
    site.progress = TIPS.siteUntil;
    expect(def.ready(c)).toBe(false);
    site.progress = 0.1;
    squad(w, 0, TIPS.atLeast, 87.5, 70);
    expect(def.still!(c)).toBe(false);
    eye.x = eye.y = 30;
    for (const u of w.units) if (u.alive && u.owner === 0) u.x = u.y = 30;
    see(w);
    expect(def.ready(c)).toBe(false); // only while the player sees it...
    expect(def.still!(c)).toBe(true); // ...but they know by now that it is there
  });

  it('says that an enemy bunker was repaired, once the player sees it again', () => {
    const w = make();
    const t = new TipEngine({ human: 0, name, selected: () => 0 }, false, TIP_LIST.filter((d) => d.id === 'mended'));
    const bunker = w.addStructure(2, ST.Bunker, 87.5, 87.5, true);
    const after = (health: number) => {
      bunker.hp = bunker.maxHp * health;
      see(w);
      t.update(TIPS.pause, w);
      return t.current?.def.pings?.({ mended: bunker } as never)[0].of === bunker;
    };
    const eye = w.spawnUnit(0, UT.Trooper, 87.5, 75)!;
    expect([after(0.3), after(1)]).toEqual([false, false]); // somebody else's fight, the player only looks on
    const army = squad(w, 0, TIPS.atLeast, 87.5, 70);
    expect(after(0.3)).toBe(false);
    for (const u of [eye, ...army]) u.x = u.y = 30;
    expect(after(1)).toBe(false); // they do not see it
    eye.x = eye.y = 80;
    expect(after(1)).toBe(true);
    expect(t.current!.text).toContain('repaired');
    t.update(60, w);
    expect([after(0.3), after(1)]).toEqual([false, false]); // that is known by now
  });

  it('says how to repair a damaged bunker once nobody shoots at it, until the player has done it once', () => {
    const w = make();
    const def = TIP_LIST.find((d) => d.id === 'repair')!;
    let repaired = false;
    const c = { w, me: 0, host: { human: 0, name, selected: () => 0 }, did: (what: string) => repaired && what === 'repair', just: () => false, loss: null, losses: 0 };
    const home = w.structures.find((s) => s.owner === 0)!;
    expect(def.ready(c)).toBe(false);
    home.hp = home.maxHp * (TIPS.worn - 0.1);
    home.lastHitTick = w.tick = 1000;
    expect(def.ready(c)).toBe(false); // it goes on
    w.tick += 60 * SIM_HZ;
    expect(def.ready(c)).toBe(true);
    expect(def.pings!(c)[0].of).toBe(home);
    const builder = w.units.find((u) => u.alive && u.owner === 0 && u.type === UT.Builder)!;
    builder.order = Order.Repair;
    expect(def.still!(c)).toBe(false);
    builder.order = Order.Idle;
    w.players[0].autoRepair = true;
    expect([def.ready(c), def.done(c)]).toEqual([false, true]);
    w.players[0].autoRepair = false;
    repaired = true;
    expect(def.done(c)).toBe(true);
  });

  /** Plays matches with nothing but this tip, whose words take a moment to read. Counts how often it comes in each. */
  const plays = (matches: number, tip: Partial<TipDef>, during: (t: TipEngine, w: World) => void) => Array.from({ length: matches }, () => {
    const w = make();
    const t = some(tip);
    let came = 0;
    let before: unknown = null;
    const update = t.update.bind(t);
    t.update = (...now) => { update(...now); if (t.current && t.current !== before) came++; before = t.current; };
    during(t, w);
    return came;
  });

  it('comes a second time much later in the match, and only in the first few matches, when nobody follows it', () => {
    expect(plays(1, {}, (t, w) => pass(t, w, TIPS.again))).toEqual([1]);
    forgetRead();
    expect(plays(TIPS.reads + 2, {}, (t, w) => pass(t, w, 3 * TIPS.again))).toEqual([...Array(TIPS.reads).fill(2), 0, 0]);
    forgetRead();
    expect(plays(2, { seconds: 14 }, (t, w) => pass(t, w, 3 * TIPS.again))).toEqual([1, 0]); // one that only informs
  });

  it('never comes again once it was followed or closed', () => {
    expect(plays(2, { done: (c) => c.did('that') }, (t, w) => { pass(t, w, 1); t.onAction('that'); pass(t, w, 30); })).toEqual([1, 0]);
    forgetRead();
    expect(plays(2, {}, (t, w) => { pass(t, w, 1); t.dismiss(); pass(t, w, 30); })).toEqual([1, 0]);
  });

  it('does not flicker while it is true only now and then', () => {
    let on = true;
    const blink = (seconds: number) => (t: TipEngine, w: World) => { for (let i = 0; i < 12; i++) { on = i % 2 === 0; pass(t, w, on ? seconds : TIPS.gap + 1); } };
    expect(plays(1, { ready: () => on, still: () => on }, blink(1))).toEqual([TIPS.tries]); // too short to read it
    forgetRead();
    expect(plays(1, { ready: () => on, still: () => on }, blink(10))).toEqual([1]); // read the first time
  });

  it('explains the same kind of lost fight a few times and then no more', () => {
    const w = make();
    const loss = { why: 'few', text: '<strong>You lost 20 soldiers</strong> There were more of them.', by: null };
    const said = Array.from({ length: TIPS.reads + 1 }, () => {
      const t = engine(true);
      (t as unknown as { fights: { update(): unknown } }).fights.update = () => loss;
      pass(t, w, 0.2);
      const id = t.current?.def.id;
      pass(t, w, 15);
      return id === 'loss';
    });
    expect(said).toEqual([...Array(TIPS.reads).fill(true), false]);
  });

  /** Somebody who was just told why a fight was lost, and what to wait for. */
  const told = (goal: Goal | undefined, w = make()) => {
    const t = engine(true);
    const fights = (t as unknown as { fights: { update(): unknown } }).fights;
    const loss = { why: 'small', text: '<strong>Wait</strong> You were too few.', by: null, fair: false, goal };
    fights.update = () => loss;
    t.update(0.1, w);
    fights.update = () => null;
    expect(t.current?.def.id).toBe('loss');
    return { w, t, me: w.players[0] };
  };
  /** Lets this many seconds go by and tells which tips came, after the one about the lost fight. */
  const come = (t: TipEngine, w: World, seconds: number) => {
    const ids: string[] = [];
    for (let i = 0; i < seconds * 10; i++) {
      w.tick += SIM_HZ / 10;
      t.update(0.1, w);
      if (t.current && t.current.def.id !== 'loss' && t.current.def.id !== ids.at(-1)) ids.push(t.current.def.id);
    }
    return ids;
  };

  it('counts what a tip waits for, and comes back with the keys once the army is there', () => {
    const later = make();
    later.tick = TIPS.planUntil * SIM_HZ;
    const { w, t, me } = told({ of: 'soldiers', need: 50 }, later);
    me.supplyUsed = 31;
    expect(t.count(w)).toEqual({ of: 'soldiers', need: 50, have: 31 });
    expect(come(t, w, 40)).not.toContain('now');
    squad(w, 0, 50, 60, 60);
    me.supplyUsed = 50;
    t.update(0.1, w);
    expect(t.current?.def.id).toBe('now');
    expect(t.current?.text).toMatch(/all 50 soldiers: {army} {attack}<.*{LMB} click an <b>enemy bunker<\/b> on the minimap/);
    expect(t.pings(w)).toHaveLength(6); // where the enemies started is no secret
    expect(t.count(w)).toBeNull();
    t.onAction('attack');
    expect(come(t, w, 60)).not.toContain('now'); // followed, and never said again
  });

  it('sends a full army into the middle in the first minutes, unless the others are easy', () => {
    const w = make();
    const now = TIP_LIST.find((d) => d.id === 'now')!;
    const c = (easy: boolean) => ({ w, me: 0, host: { human: 0, easy, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, goal: { of: 'soldiers', need: 50 } as const, losses: 0 });
    expect(now.text(c(false))).toContain('the <b>middle</b> of the minimap');
    expect(now.pings!(c(false))).toHaveLength(1);
    expect(now.text(c(true))).toContain('enemy bunker');
  });

  it('does not come back while the army is on its way, much later, or to somebody who closed it', () => {
    const army = (w: World, order: 0 | 2) => { for (const u of squad(w, 0, 50, 60, 60)) u.order = order; w.players[0].supplyUsed = 50; };
    const away = told({ of: 'soldiers', need: 50 });
    army(away.w, Order.AttackMove);
    expect(come(away.t, away.w, 30)).not.toContain('now');
    const late = told({ of: 'soldiers', need: 50 });
    late.w.tick += 200 * SIM_HZ;
    army(late.w, Order.Idle);
    expect(come(late.t, late.w, 30)).not.toContain('now');
    const closed = told({ of: 'soldiers', need: 50 });
    closed.t.dismiss();
    army(closed.w, Order.Idle);
    expect(come(closed.t, closed.w, 30)).not.toContain('now');
  });

  it('says what to press when there are enough minerals, and lets it be once they are spent', () => {
    const goal: Goal = { of: 'minerals', need: 225, about: { show: 'turret' }, then: '<strong>Build a Turret</strong> It shoots.' };
    const { w, t, me } = told(goal);
    me.minerals = 224.9;
    t.update(0.1, w);
    expect(t.count(w)?.have).toBe(224);
    me.minerals = 230;
    t.update(0.1, w);
    expect([t.current?.text, t.current?.about]).toEqual([goal.then, goal.about]);
    me.minerals = 5;
    t.update(0.1, w);
    expect(t.current).toBeNull();
    me.minerals = 230;
    expect(come(t, w, 20)).not.toContain('now');
  });

  it('does not say the same again right after that, in the words of another tip', () => {
    const { cost } = STRUCT_STATS[ST.Bunker];
    const goal = (tip?: string): Goal => ({ of: 'minerals', need: cost, about: { show: 'bunker' }, then: '<strong>Build a second bunker</strong> One can be elite.', tip });
    const next = (tip?: string) => {
      const { w, t, me } = told(goal(tip));
      me.minerals = cost;
      return come(t, w, 30);
    };
    expect(next()).toEqual(['now', 'bunker']);
    expect(next('bunker')).toEqual(['now']);
  });

  it('takes back a tip that is no longer true, and says it again when it is', () => {
    const w = make();
    const me = w.players[0];
    w.tick = 100 * SIM_HZ;
    squad(w, 0, me.supplyCap, 60, 60);
    w.step();
    const t = engine(true);
    t.onAction('upgrade');
    const until = (id: string) => { for (let i = 0; i < 4000 && t.current?.def.id !== id; i++) t.update(0.1, w); };
    until('full');
    expect(t.current?.def.id).toBe('full');
    me.supplyUsed = Math.floor(me.supplyCap * TIPS.nearlyFull) - 1;
    pass(t, w, 0.2);
    expect(t.current).toBeNull();
    me.supplyUsed = me.supplyCap;
    until('full');
    expect(t.current?.def.id).toBe('full');
  });

  it('does not ask for minerals for a partner who sends some', () => {
    const w = make();
    const def = TIP_LIST.find((d) => d.id === 'send')!;
    w.tick = TRADE.opensAt * SIM_HZ + 1;
    w.players[0].minerals = 1000;
    w.players[1].minerals = 0;
    const c = (gift: boolean) => ({ w, me: 0, host: { human: 0, name, selected: () => 0 }, did: (n: string) => gift && n === 'gift', just: () => false, loss: null, losses: 0 });
    expect(def.ready(c(false))).toBe(true);
    expect(def.ready(c(true))).toBe(false);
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

  it('says after an attack on the base that soldiers fit inside the bunker, while some stand there and nobody is in', () => {
    const w = make();
    const def = TIP_LIST.find((d) => d.id === 'inside')!;
    const done = new Set<string>();
    const c = { w, me: 0, host: { human: 0, name, selected: () => 0 }, did: (n: string) => done.has(n), just: () => false, loss: null, losses: 0 };
    const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
    const army = squad(w, 0, TIPS.atLeast + GARRISON.capacity, home.x + 14, home.y - 14);
    w.step();
    expect(def.ready(c)).toBe(false); // nobody has attacked yet
    done.add('attacked');
    expect(def.ready(c)).toBe(true);
    expect(def.text(c)).toContain(`${GARRISON.capacity} soldiers`);
    // what the tip promises: with the whole army selected exactly that many go in
    w.issue({ t: 'garrison', player: 0, units: army.map((u) => u.id), bunker: home.id });
    for (let i = 0; i < 10 * SIM_HZ; i++) w.step();
    expect(w.garrisonOf(home).length).toBe(GARRISON.capacity);
    expect(def.still!(c)).toBe(false);
  });

  it('sends a full army to the nearest enemy bunker on Easy, and stops once it is there', () => {
    const w = make();
    const first = TIP_LIST.find((d) => d.id === 'first')!;
    const plan = TIP_LIST.find((d) => d.id === 'plan')!;
    const c = (easy: boolean) => ({ w, me: 0, host: { human: 0, easy, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 0 });
    const mine = squad(w, 0, w.players[0].supplyCap, 60, 160);
    w.tick = TIPS.planAt * SIM_HZ;
    w.step();
    expect([first.ready(c(true)), first.ready(c(false))]).toEqual([true, false]);
    expect([plan.ready(c(true)), plan.ready(c(false))]).toEqual([false, true]);
    const [{ of }] = first.pings!(c(true)); // the bunker itself lights up on the minimap
    const goal = of!;
    expect([goal.type, w.allied(goal.owner, 0)]).toEqual([ST.Bunker, false]);
    mine.forEach((u, i) => { u.x = goal.x - 16 - (i % 6); u.y = goal.y - Math.floor(i / 6); });
    see(w);
    expect([first.ready(c(true)), first.still!(c(true))]).toEqual([false, false]);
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

  it('says to go on upgrading from the second bunker on, until every bunker has its share of levels', () => {
    const w = make();
    const c = { w, me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 0 };
    const me = w.players[0];
    const def = TIP_LIST.find((d) => d.id === 'levels')!;
    const wanted = () => def.ready(c) && !def.done(c);
    const bunker = (x: number) => {
      w.addStructure(0, ST.Bunker, x, 12.5, true);
      w.recountPlayers();
    };
    me.minerals = 500;
    expect(wanted()).toBe(false); // with one bunker the advice is to save for the second
    bunker(62.5);
    expect(wanted()).toBe(true);
    me.minerals = w.upgradeCostFor(0, 'weapons') - 1;
    expect(wanted()).toBe(false);
    me.minerals = 500;
    me.upgrades.weapons = me.upgrades.armor = TIPS.levelsPerBunker;
    expect(wanted()).toBe(false);
    bunker(87.5);
    expect(wanted()).toBe(true);
  });

  it('only uses hotkeys that exist, so every keycap can be drawn', () => {
    const c = { w: make(), me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 1 };
    for (const d of TIP_LIST) expect(withKeys(d.text(c)), d.id).not.toMatch(/<kbd[^>]*>([a-z]|up-)/);
  });

  it('is short enough to be read in a fight', () => {
    const c = { w: make(), me: 0, host: { human: 0, name, selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 1 };
    for (const d of TIP_LIST) {
      const [first, line] = withKeys(d.text(c)).split('</strong>').map((t) => t.replace(/<[^>]+>/g, '').trim());
      // what has to be waited for is counted beside the words
      const counts = !!d.needs?.(c);
      expect(first.length, d.id).toBeLessThanOrEqual(line ? (counts ? 46 : 56) : d.label ? 60 : counts ? 98 : 105);
      expect(line?.length ?? 0, d.id).toBeLessThanOrEqual(counts ? 54 : 66);
    }
  });

  it('shows the key to press now: the first after the last that has done its work', () => {
    const next = (...done: string[]) => nextKey(['bunkers', 'army', 'attack'], (key) => done.includes(key));
    expect(next()).toBe(0);
    expect(next('bunkers')).toBe(1);
    expect(next('army')).toBe(2); // whoever has the army already does not have to look at the bunkers first
    expect(next('army', 'attack')).toBe(-1); // now the mouse has to click
    expect(nextKey([], () => false)).toBe(-1);
  });
});

describe('the lesson on the end screen', () => {
  it('picks what the player missed most', () => {
    const w = make();
    expect(matchLesson(w, 0, false, true, name).advice).toContain('soldier upgrades');
    for (const u of UPGRADES.slice(0, 5)) w.players[0].upgrades[u.id] = 3;
    expect(matchLesson(w, 0, false, true, name).advice).toContain('second bunker');
    w.players[0].stats.bunkersBuilt = 3;
    w.players[0].stats.losses = 100;
    expect(matchLesson(w, 0, false, true, name).advice).toContain('100 soldiers');
    expect(matchLesson(w, 0, true, true, name).advice).toContain('Normal');
    for (const mode of ['teams', 'ffa'] as const) {
      const won = matchLesson(new World({ seed: 1, humanPlayer: true, mode }), 0, true, true, name).advice;
      expect(won.includes('partner'), mode).toBe(mode === 'teams');
    }
  });

  it('is short enough for its place, whatever it says', () => {
    const w = make();
    const { stats, upgrades } = w.players[0];
    const letters = () => withKeys(matchLesson(w, 0, false, false, name).advice).replace(/<[^>]+>/g, '').length;
    const all = [letters()];
    for (const u of UPGRADES.slice(0, 5)) upgrades[u.id] = 3;
    all.push(letters());
    Object.assign(stats, { bunkersBuilt: 3, losses: 2581, kills: 1240 });
    all.push(letters());
    stats.kills = 2580;
    all.push(letters());
    expect(new Set(all).size).toBe(4);
    expect(Math.max(...all)).toBeLessThanOrEqual(105);
  });
});

describe('one thing to try next, on the end screen after a win', () => {
  beforeEach(forgetRead);
  const did: Array<[thing: string, act: (w: World) => void]> = [
    ['upgrades', (w) => { for (const u of UPGRADES.slice(0, 5)) w.players[0].upgrades[u.id] = 1; }],
    ['bunker', (w) => { w.players[0].stats.bunkersBuilt = 2; }],
    ['nuke', (w) => { w.players[0].stats.nukes = 1; }],
    ['elite', (w) => { w.structures.find((s) => s.owner === 0)!.elite = true; }],
    ['howitzer', (w) => { w.players[0].stats.made[UT.Howitzer] = 1; }],
  ];

  it('names what was never done, one thing after the other, and nothing once all of it was', () => {
    const w = make();
    for (const [thing, act] of did) {
      const next = nextThing(w, 0, true)!;
      expect(next.id).toBe(thing);
      const words = withKeys(next.text());
      expect(words, thing).not.toMatch(/<kbd[^>]*>([a-z]|up-)/);
      expect(words.replace(/<[^>]+>/g, '').length, thing).toBeLessThanOrEqual(105);
      act(w);
    }
    expect(nextThing(w, 0, true)).toBeNull();
    expect(nextThing(make(), 0, true)).toBeNull(); // nor in any later match
  });

  it('knows what the player did in a match they lost', () => {
    const w = make();
    did[0][1](w);
    did[1][1](w);
    expect(nextThing(w, 0, false)).toBeNull();
    expect(nextThing(make(), 0, true)?.id).toBe('nuke');
  });

  it('goes on to the next thing when nobody follows it', () => {
    const said = Array.from({ length: TIPS.reads + 1 }, () => nextThing(make(), 0, true)?.id);
    expect(said).toEqual([...Array(TIPS.reads).fill('upgrades'), 'bunker']);
  });
});
