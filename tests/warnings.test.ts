import { describe, expect, it } from 'vitest';
import { NUKE, SIM_HZ, ST, TIPS, UT } from '../src/config';
import type { Game } from '../src/game';
import { buildWarning, calledWarning, nukeIn, nukeWarning } from '../src/render/warnings';
import { World } from '../src/sim/world';

/** A match of teams with these soldiers around a place in the middle of nowhere. The human sees everything. */
function board(squads: Array<[owner: number, n: number]>, at = { x: 90, y: 60 }): Game {
  const world = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
  for (const [owner, n] of squads) for (let i = 0; i < n; i++) world.spawnUnit(owner, UT.Trooper, at.x + i * 0.8, at.y);
  world.unitVisibleTo = () => true;
  return { world, human: 0, structVisibility: () => 1 } as unknown as Game;
}

describe('what stands at the mouse while the player aims', () => {
  it('counts everybody of the own side that a nuke would hit', () => {
    expect(nukeWarning(board([[0, 6], [1, 3], [4, 9]]), 90, 60)).toEqual({ text: 'Hits 9 of your side', own: true });
    expect(nukeWarning(board([[4, 9]]), 90, 60)).toBeNull();
  });

  it('goes on counting while the Builder walks there, and says how long that takes', () => {
    const g = board([[0, 3], [4, 9]]);
    const w = g.world;
    const caller = w.spawnUnit(0, UT.Builder, 90, 60 + NUKE.castRange + 60)!;
    w.fog.explored[0].fill(1);
    w.players[0].nukes = 1;
    for (const u of w.units) if (u.alive && u.owner === 0 && u.type === UT.Builder && u !== caller) w.killUnit(u, -1);
    w.issue({ t: 'nuke', player: 0, x: 90, y: 60 });
    w.step();
    const left = nukeIn(caller, w);
    expect(left).toBeGreaterThan(3);
    expect(calledWarning(g, caller)).toEqual({ text: `Hits 3 of your side in ${left}s`, own: true });
    for (const u of w.units) if (u.alive && u.owner === 0 && u.type === UT.Trooper) w.killUnit(u, -1);
    expect(calledWarning(g, caller)).toEqual({ text: `Nuke in ${left}s`, own: false });
    let ticks = 0;
    while (w.players[0].nukes && ticks < 60 * SIM_HZ) { w.step(); ticks++; }
    expect(Math.abs(ticks / SIM_HZ - left)).toBeLessThan(1.5);
  });

  it('says that a bunker survives a nuke, unless their own side is in it as well', () => {
    const g = board([[0, 2]]);
    const bunker = g.world.structures.find((s) => s.owner === 4 && s.type === ST.Bunker)!;
    expect(nukeWarning(g, bunker.x, bunker.y)).toEqual({ text: expect.stringMatching(/^A bunker loses only \d+% of its health$/), own: false });
    g.world.spawnUnit(0, UT.Trooper, bunker.x + bunker.half + 2, bunker.y);
    expect(nukeWarning(g, bunker.x, bunker.y)?.own).toBe(true);
  });

  it('warns of enemies near a place where building takes time', () => {
    expect(buildWarning(board([[4, TIPS.dangerUnits]]), ST.Bunker, 90, 70)).toMatch(/^Enemies are close, and it takes \d+s$/);
    expect(buildWarning(board([[4, TIPS.dangerUnits - 1], [1, 9]]), ST.Bunker, 90, 70)).toBe('');
    expect(buildWarning(board([[4, 20]]), ST.Bunker, 90, 60 + 2 * TIPS.dangerRadius)).toBe('');
  });
});
