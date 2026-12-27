import { describe, expect, it } from 'vitest';
import { NUKE, ST, UT } from '../src/config';
import type { SimEvent } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { nukeDid, nukeTook } from '../src/ui/blast';

const [ME, PARTNER, FOE] = [0, 1, 4];
const AT = { x: 100, y: 62.5 };

/** A match of teams, with nobody near `AT`. */
const board = () => new World({ seed: 3, humanPlayer: true, mode: 'teams' });

/** A nuke at `AT`, and what the game is told about it. */
function blast(w: World, owner = ME): Extract<SimEvent, { t: 'nukeBlast' }> {
  w.events.length = 0;
  w.detonate(owner, AT.x, AT.y);
  return w.events.find((e) => e.t === 'nukeBlast') as Extract<SimEvent, { t: 'nukeBlast' }>;
}

describe('what a nuke did, in words', () => {
  it('counts kills', () => {
    const w = board();
    for (let i = 0; i < 3; i++) w.spawnUnit(FOE, UT.Trooper, AT.x + i, AT.y);
    expect(nukeDid(w, blast(w))).toBe('hit. 3 kills, +15 minerals');
  });

  it('says what is left of a bunker instead of "0 kills"', () => {
    const w = board();
    const s = w.addStructure(FOE, ST.Bunker, AT.x, AT.y, true);
    expect(nukeDid(w, blast(w))).toMatch(/^hit a \w+ bunker\. It has 85% left$/);
    s.hp = s.maxHp * 0.16;
    expect(nukeDid(w, blast(w))).toMatch(/It has 1% left$/); // never 0%, because it still stands
    expect(nukeDid(w, blast(w))).toMatch(/^destroyed a \w+ bunker\. \+500 minerals$/);
  });

  it('tells of the largest thing that it hit', () => {
    const w = board();
    w.addStructure(FOE, ST.Turret, AT.x + NUKE.radius * 0.9, AT.y, true); // only scratched
    w.spawnUnit(FOE, UT.Howitzer, AT.x, AT.y);
    expect(nukeDid(w, blast(w))).toBe('hit a Howitzer. It has 80% left');
    w.addStructure(FOE, ST.Turret, AT.x + 6, AT.y, true);
    expect(nukeDid(w, blast(w))).toBe('destroyed a Sentry Turret. +100 minerals');
  });

  it('is honest about friends and about nothing at all', () => {
    const w = board();
    expect(nukeDid(w, blast(w))).toBe('hit nothing');
    w.spawnUnit(PARTNER, UT.Trooper, AT.x, AT.y);
    expect(nukeDid(w, blast(w))).toBe('hit friends. 1 soldier lost');
  });

  it('counts what an enemy took from the player, and knows when it was red alert for their side', () => {
    const w = board();
    const mine = (player: number) => player === ME;
    expect(nukeTook(w, blast(w, FOE), ME, mine)).toEqual({ lost: 0, hit: false });
    for (const owner of [ME, ME, PARTNER]) w.spawnUnit(owner, UT.Trooper, AT.x, AT.y);
    expect(nukeTook(w, blast(w, FOE), ME, mine)).toEqual({ lost: 2, hit: true });
    w.addStructure(PARTNER, ST.Bunker, AT.x + NUKE.radius, AT.y, true); // its wall is in it, its middle is not
    expect(nukeTook(w, blast(w, FOE), ME, mine)).toEqual({ lost: 0, hit: true });
  });
});
