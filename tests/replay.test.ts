import { describe, expect, it } from 'vitest';
import { SIM_HZ, UT, type Mode } from '../src/config';
import { MatchSim } from '../src/net/sim';
import type { MatchSetup, Order } from '../src/net/protocol';
import { runAhead, type Ahead } from '../src/replay/ahead';
import { Replay } from '../src/replay/replay';
import { clone } from '../src/replay/clone';
import { TapeWriter, soloWorld, type Orders, type SoloSetup, type Tape } from '../src/replay/tape';
import { apart, fierceness } from '../src/replay/timeline';
import { Rng } from '../src/sim/rng';
import { isInstant, type Command, type World } from '../src/sim/world';

/** Something a busy player might do at this moment, sensible or not. */
function whim(w: World, me: number, rng: Rng): Command {
  const mine = w.units.filter((u) => u.alive && u.owner === me);
  const army = mine.filter((u) => u.type !== UT.Builder).map((u) => u.id);
  const builder = mine.find((u) => u.type === UT.Builder)?.id ?? 0;
  const [x, y] = [rng.next() * 200, rng.next() * 200];
  switch (Math.floor(rng.next() * 7)) {
    case 0: return { t: 'upgrade', player: me, id: ['armor', 'weapons', 'regen', 'speed'][Math.floor(rng.next() * 4)] };
    case 1: return { t: 'build', player: me, builder, struct: Math.floor(rng.next() * 5), x, y };
    case 2: return { t: 'autoBuy', player: me, id: 'range', on: rng.next() < 0.5 };
    case 3: return { t: 'nuke', player: me, x, y };
    case 4: return { t: 'rally', player: me, x, y };
    default: return { t: 'move', player: me, units: army, x, y, attack: rng.next() < 0.7, queue: rng.next() < 0.2 };
  }
}

const SECONDS = 400;

/** Plays the way `Game` does, and notes the match's fingerprint every 10 seconds. */
function play(mode: Mode): { tape: Tape; sums: Map<number, number> } {
  const solo: SoloSetup = { seed: 77, mode, difficulty: 'normal', randomCorners: true };
  const { world: w, ais } = soloWorld(solo);
  const writer = new TapeWriter(w, { solo, me: 0 });
  const rng = new Rng(5);
  const sums = new Map<number, number>();
  for (let i = 0; i < SECONDS * SIM_HZ; i++) {
    if (rng.next() < 0.08) {
      const c = whim(w, 0, rng);
      writer.add(c);
      if (isInstant(c)) w.perform(c);
      else w.issue(c);
    }
    for (const ai of ais) ai.update(w);
    w.step();
    for (const ev of w.events) writer.see(ev);
    w.events.length = 0;
    if (w.tick % (10 * SIM_HZ) === 0) sums.set(w.tick, w.checksum());
  }
  return { tape: structuredClone(writer.tape('m', 'dev', w.players.map(() => null))), sums };
}

/** Moves a replay to this tick, however long that takes. */
function go(r: Replay, tick: number): void {
  r.seek(tick);
  while (r.seeking !== null) r.advance(0, () => {});
}

describe('a replay', () => {
  const { tape, sums } = play('teams');

  it('shows the match exactly as it was, from start to end', () => {
    const r = new Replay(tape);
    r.speed = 8;
    let seen = 0;
    while (!r.atEnd) r.advance(1 / 60, () => {
      seen++;
      r.world.events.length = 0;
      if (sums.has(r.tick)) expect(r.world.checksum()).toBe(sums.get(r.tick));
    });
    expect(seen).toBe(tape.end);
  }, 60_000);

  it('takes over what was worked out beside it, and that is the same match', () => {
    const given: Ahead[] = [];
    runAhead(tape, 60 * SIM_HZ, (a) => given.push(structuredClone(a))); // what a message does to it
    expect(given.map((a) => a.tick / SIM_HZ)).toEqual([60, 120, 180, 240, 300, 360]);
    const r = new Replay(tape, (_, __, give) => {
      given.forEach(give);
      return () => {};
    });
    for (const second of [390, 200, 310, 390]) {
      let steps = 0;
      r.seek(second * SIM_HZ);
      const { step } = r as unknown as { step(): void };
      (r as unknown as { step(): void }).step = function (this: Replay) {
        steps++;
        step.call(this);
      };
      while (r.seeking !== null) r.advance(0, () => {});
      expect(r.world.checksum()).toBe(sums.get(second * SIM_HZ));
      expect(steps).toBeLessThanOrEqual(60 * SIM_HZ);
      delete (r as unknown as { step?: unknown }).step;
    }
  }, 60_000);

  it('is the same after jumping forward, back and forward again', () => {
    const r = new Replay(tape);
    for (const second of [250, 70, 130, 0, 390, 120]) {
      go(r, second * SIM_HZ);
      expect(r.tick).toBe(second * SIM_HZ);
      if (second) expect(r.world.checksum()).toBe(sums.get(r.tick));
    }
  }, 60_000);

  it('stops at the end, and starts over from there', () => {
    const r = new Replay(tape);
    go(r, tape.end);
    r.advance(1, () => {});
    expect(r.playing).toBe(false);
    r.toggle();
    expect([r.tick, r.playing]).toEqual([0, true]);
  }, 60_000);

  it('knows the big moments and where they were', () => {
    const nukes = tape.marks.filter((m) => m.t === 'nuke');
    expect(nukes.length).toBeGreaterThan(0);
    expect(nukes.every((m) => m.x !== undefined)).toBe(true);
  });

  it('works for matches with other people, also when somebody leaves', () => {
    const setup: MatchSetup = { seed: 9, mode: 'teams', difficulty: 'normal', seats: [{ name: 'Ann' }, { name: 'Bo' }, ...Array.from({ length: 6 }, () => ({ ai: 'normal' as const }))] };
    const sim = new MatchSim(setup);
    const played: Orders = [];
    const rng = new Rng(3);
    while (sim.world.tick < 120 * SIM_HZ) {
      const now: Order[] = rng.next() < 0.1 ? [whim(sim.world, rng.next() < 0.5 ? 0 : 1, rng)] : [];
      if (sim.world.tick === 60 * SIM_HZ) now.push({ t: 'control', player: 1, ai: true, by: 0 });
      for (const o of now) played.push([sim.world.tick, o]);
      sim.step(now);
      sim.world.events.length = 0;
    }
    const r = new Replay(new TapeWriter(sim.world, { online: setup, me: 1 }, played).tape('o', 'dev', [...sim.names]));
    go(r, sim.world.tick);
    expect(r.world.checksum()).toBe(sim.world.checksum());
  }, 60_000);
});

describe('a replay of a player who lost and took over the partner\'s army', () => {
  it('goes on with it', () => {
    const solo: SoloSetup = { seed: 4, mode: 'teams', difficulty: 'normal', randomCorners: true };
    const { world: w, ais } = soloWorld(solo);
    const writer = new TapeWriter(w, { solo, me: 0 });
    const give = (c: Command) => {
      writer.add(c);
      if (isInstant(c)) w.perform(c);
      else w.issue(c);
    };
    while (w.tick < 60 * SIM_HZ) {
      if (w.tick === 100) give({ t: 'selfDestruct', player: 0, struct: w.structures.find((s) => s.owner === 0)!.id });
      if (w.tick === 300) give({ t: 'takeOver', player: 0 });
      for (const ai of ais) ai.update(w);
      w.step();
      w.events.length = 0;
    }
    expect(w.players.filter((p) => p.commander === 0)).toHaveLength(2);
    const r = new Replay(writer.tape('t', 'dev', []));
    go(r, w.tick);
    expect(r.world.checksum()).toBe(w.checksum());
  });
});

describe('a copy of a match', () => {
  it('shares nothing with the original', () => {
    const { world: w } = soloWorld({ seed: 1, mode: 'teams', difficulty: 'easy', randomCorners: true });
    const copy = clone(w);
    const before = w.checksum();
    for (let i = 0; i < 200; i++) copy.step();
    expect(w.checksum()).toBe(before);
    expect(copy.fog.visible[0]).toBe(copy.fog.visible[1]); // partners still see with the same eyes
    expect(copy.fog.visible[0]).not.toBe(w.fog.visible[0]);
  });
});

describe('the line of a replay', () => {
  it('moves marks apart no further than they have to', () => {
    expect(apart([50, 200], 20, 300)).toEqual([50, 200]);
    expect(apart([100, 100], 20, 300)).toEqual([90, 110]);
    expect(apart([100, 104, 111, 250], 20, 300).map(Math.round)).toEqual([85, 105, 125, 250]); // around the middle of the three
    expect(apart([0, 299, 300], 20, 300)).toEqual([10, 270, 290]); // none sticks out
  });

  it('puts marks closer together where the line has no room for all of them', () => {
    expect(apart([10, 10, 10, 10], 20, 40)).toEqual([5, 15, 25, 35]);
    expect(apart([], 20, 40)).toEqual([]);
  });

  it('is highest where most soldiers fell, however long the match was', () => {
    const at = fierceness({ at: [0, 10, 20, 30, 50], kills: [[0, 0, 6, 8, 8], [0, 0, 4, 4, 4]] });
    expect([5, 15, 25, 40, 49].map(at)).toEqual([0, 1, 0.2, 0, 0]);
    expect(at(10)).toBeCloseTo(0.5); // it rises before that
    expect(fierceness(undefined)(5)).toBe(0);
    expect(fierceness({ at: [0, 10], kills: [[0, 0]] })(5)).toBe(0);
  });
});
