import { describe, expect, it } from 'vitest';
import { NUKE, SHIELD, SIEGE, ST, TURRET, UT } from '../src/config';
import type { Game } from '../src/game';
import { FEEDBACK } from '../src/render/feedback';
import { keptTile, reaches } from '../src/render/reach';
import { World } from '../src/sim/world';

/** A match with one player at the mouse, as far as the circles need it. */
function aiming(mode: object, more: object = {}): Game {
  const world = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
  const builder = world.units.find((u) => u.alive && u.owner === 0 && u.type === UT.Builder)!;
  return {
    world, focus: 0, structVisibility: () => 1, selectedHowitzers: () => [], nukeCaller: () => builder.id, nukesCalled: () => [],
    placement: (_: number, x: number, y: number) => ({ x, y, err: '', builder }),
    input: { mode, overBoard: true, mouseWorld: () => [90, 80] },
    ...more,
  } as unknown as Game;
}
const { own, called, cast, blast, close, dome, tower } = FEEDBACK.reach;
const looks = (g: Game) => reaches(g).map((r) => r.look);

describe('circles on the floor', () => {
  it('show exactly what a nuke hits, and from where the Builder can call it', () => {
    const g = aiming({ kind: 'nuke' });
    expect(looks(g)).toEqual([tower, cast, blast]);
    expect(reaches(g)[2]).toMatchObject({ x: 90, y: 80, radius: NUKE.radius });
  });

  it('stay where a nuke was ordered until it is called, wherever the mouse is', () => {
    const g = aiming({ kind: 'normal' });
    g.input.overBoard = false;
    g.nukesCalled = () => [{ anchorX: 70, anchorY: 60 }] as ReturnType<Game['nukesCalled']>;
    expect(looks(g)).toEqual([tower, called]);
    expect(reaches(g)[1]).toMatchObject({ x: 70, y: 60, radius: NUKE.radius });
  });

  it('show what a turret reaches, but nothing for a building that reaches nowhere', () => {
    expect(reaches(aiming({ kind: 'build', struct: ST.Turret })).slice(1).map((r) => r.radius)).toEqual([TURRET.castRange, TURRET.range]);
    expect(looks(aiming({ kind: 'build', struct: ST.Depot }))).toEqual([tower]);
  });

  it('are gone while the mouse is not over the board', () => {
    const g = aiming({ kind: 'nuke' });
    g.input.overBoard = false;
    expect(looks(g)).toEqual([tower]);
    expect(keptTile(aiming({ kind: 'build', struct: ST.Shield }))).not.toBeNull();
    expect(keptTile(g)).toBeNull();
  });

  it('show the reach of a few selected Howitzers, and of every shield in sight', () => {
    const g = aiming({ kind: 'normal' });
    const gun = g.world.units.find((u) => u.alive && u.type === UT.Trooper) ?? g.world.units[0];
    Object.assign(gun, { type: UT.Howitzer, siege: 1, siegeGoal: 1 });
    g.selectedHowitzers = () => [gun.id];
    g.world.addStructure(0, ST.Shield, 60, 150, true);
    expect(looks(g)).toEqual([tower, dome, own, close]);
    expect(reaches(g).slice(1).map((r) => r.radius)).toEqual([SHIELD.radius, SIEGE.deployed.range, SIEGE.deployed.minRange]);
    g.selectedHowitzers = () => Array(FEEDBACK.reach.guns + 1).fill(gun.id);
    expect(looks(g)).toEqual([tower, dome]);
  });
});
