import { describe, expect, it } from 'vitest';
import { UT } from '../src/config';
import { ForgeUnits, type Pose } from '../src/render/three/forge/units/forgeUnits';
import type { SpriteLayer } from '../src/render/three/layers';
import { World } from '../src/sim/world';

/** Units whose models are replaced by a list of who was drawn, and how far each was turned over. */
function watched(): { units: ForgeUnits; drawn: Array<{ x: number; tumble: number }> } {
  const drawn: Array<{ x: number; tumble: number }> = [];
  const clip = (start: number, loop: boolean) => ({ start, frames: 10, loop });
  const units = new ForgeUnits();
  const layers = (units as unknown as { layers: unknown[] }).layers;
  layers[UT.Trooper] = {
    n: 0,
    asset: { meta: { clips: { idle: clip(0, true), run: clip(10, true), fire: clip(20, false), death: clip(30, false) }, fps: 20, stride: 1, sockets: {} } },
    add: (x: number, _y: number, _z: number, _s: number, _yaw: number, pose: Pose) => drawn.push({ x, tumble: pose.tumble }),
  };
  return { units, drawn };
}

describe('soldiers near a blast', () => {
  it('stay on their feet while a body is thrown through the air', () => {
    const w = new World({ seed: 1, humanPlayer: false, mode: 'teams' });
    const near = w.spawnUnit(0, UT.Trooper, 100, 100)!;
    const far = w.spawnUnit(0, UT.Trooper, 130, 100)!;
    const { units, drawn } = watched();
    const team = [[1, 1, 1]];
    let bodyTurned = false;
    for (let frame = 0; frame < 30; frame++) {
      units.begin(frame / 30, 5, 1, null as unknown as SpriteLayer);
      if (frame === 5) {
        units.blast(100.5, 100, 20);
        near.alive = false;
      }
      drawn.length = 0;
      if (near.alive) units.track(near.id, near, near.x, near.y);
      else units.gone(near.id, () => true);
      units.track(far.id, far, far.x, far.y);
      units.draw(far.id, far.x, far.y, team[0], 1);
      expect(drawn[0]).toEqual({ x: 130, tumble: 0 });
      units.drawCorpses(team, () => true, () => false);
      bodyTurned ||= drawn.slice(1).some((d) => d.tumble > 1);
    }
    expect(bodyTurned).toBe(true);
  });
});
