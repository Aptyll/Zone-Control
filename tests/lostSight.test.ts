import { describe, expect, it } from 'vitest';
import { LostSight } from '../src/render/lostSight';
import { World } from '../src/sim/world';

/** An open board where player 0 sees nothing until told to. */
function setup() {
  const w = new World({ humanPlayer: false });
  const vis = w.fog.visible[0];
  vis.fill(0);
  const lost = new LostSight(w.fog.w);
  const see = (on: boolean) => vis.fill(on ? 1 : 0);
  const marked = () => lost.cells.reduce((n, c) => n + c, 0);
  for (const u of w.units) u.alive = false;
  return { w, lost, see, marked };
}

describe('fog where an enemy was just lost', () => {
  it('closes fast around an enemy that was in view a moment ago', () => {
    const { w, lost, see, marked } = setup();
    const u = w.spawnUnit(1, 0, 100, 100)!;
    see(true);
    lost.update(w, 0);
    expect(marked()).toBe(0);
    see(false);
    lost.update(w, 0);
    expect(marked()).toBeGreaterThan(8);
    const cell = (v: number) => Math.floor(v / w.fog.cell);
    expect(lost.cells[cell(u.y) * w.fog.w + cell(u.x)]).toBe(1);
  });

  it('never reacts to an enemy the player could not see', () => {
    const { w, lost, see, marked } = setup();
    see(true);
    lost.update(w, 0);
    see(false);
    const u = w.spawnUnit(1, 0, 100, 100)!;
    for (let i = 0; i < 20; i++) {
      u.x += 2;
      lost.update(w, 0);
    }
    expect(marked()).toBe(0);
  });

  it('ignores your own soldiers and enemies that died in view', () => {
    const { w, lost, see, marked } = setup();
    w.spawnUnit(0, 0, 60, 60);
    const foe = w.spawnUnit(1, 0, 100, 100)!;
    see(true);
    lost.update(w, 0);
    foe.alive = false;
    see(false);
    lost.update(w, 0);
    expect(marked()).toBe(0);
  });
});
