import { MAP, STRESS as S, ST, TILE, type UnitType } from '../config';
import type { Scenario } from '../scenario';
import type { World } from '../sim/world';

/**
 * The fixed heavy scene every performance number is measured in: a constant number of units from all four corners
 * fighting at the center, bunkers all over the board with some of them burning, and a nuke every few seconds.
 * It plays out the same way every time, so a change can be compared before and after.
 */
export function stressScenario(units: number = S.units): Scenario {
  const perArmy = units / 4;
  /** Soldiers alive per owner and type, and how many of each type an army has. */
  const alive = new Int32Array(4 * 6);
  const want = new Int32Array(6);
  for (let k = 0; k < perArmy; k++) want[S.mix[k % S.mix.length]]++;
  let next = 0;

  const quarter = (x: number, y: number, p: number): [number, number] => {
    let [dx, dy] = [x - MAP.size / 2, y - MAP.size / 2];
    for (let i = 0; i < p; i++) [dx, dy] = [-dy, dx];
    return [MAP.size / 2 + dx, MAP.size / 2 + dy];
  };

  /** One soldier at the back of its army, on its way to the middle. */
  const recruit = (w: World, p: number, type: number, back: number) => {
    const n = next++;
    const wide = ((n * 7) % 21) - 10;
    const deep = back + ((n * 5) % 13);
    const [x, y] = quarter(MAP.size / 2 - deep + wide * 0.8, MAP.size / 2 + deep + wide * 0.8, p);
    return w.spawnUnit(p, type as UnitType, x, y)?.id ?? -1;
  };

  const send = (w: World, p: number, ids: number[]) => {
    if (ids.length) w.issue({ t: 'move', player: p, units: ids, x: MAP.size / 2, y: MAP.size / 2, attack: true });
  };

  return {
    id: 'stress',
    mode: 'ffa',
    hidesTips: true,
    setupWorld(w) {
      w.players.forEach((p, i) => {
        p.isAI = false;
        for (const [type, col, row] of S.buildings) {
          const [x, y] = quarter((col + 0.5) * TILE, (row + 0.5) * TILE, i);
          w.addStructure(i, type, x, y, true).makesUnits = false;
        }
      });
      for (const s of w.structures) s.makesUnits = false;
      w.recountPlayers();
      w.fog.reveals.push({ player: 0, x: MAP.size / 2, y: MAP.size / 2, radius: MAP.size });
      w.players.forEach((_, p) => {
        const ids: number[] = [];
        for (let k = 0; k < perArmy; k++) ids.push(recruit(w, p, S.mix[k % S.mix.length], S.startDistance));
        send(w, p, ids);
      });
      w.events.length = 0;
    },
    afterStep(w) {
      // nothing is allowed to fall, so the load stays the same for the whole run
      let bunker = 0;
      for (const s of w.structures) if (s.alive) s.hp = s.type === ST.Bunker && bunker++ % 2 ? s.maxHp * S.burning : s.maxHp;
      if (w.tick % S.nukeEvery === 0) w.detonate((w.tick / S.nukeEvery) % 4, MAP.size / 2, MAP.size / 2);
      alive.fill(0);
      for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive) alive[w.units[i].owner * 6 + w.units[i].type]++;
      for (let p = 0; p < 4; p++) {
        const ids: number[] = [];
        for (let type = 0; type < 5; type++) {
          for (let n = alive[p * 6 + type]; n < want[type] && ids.length < S.refillPerTick; n++) ids.push(recruit(w, p, type, S.refillDistance));
        }
        send(w, p, ids);
      }
    },
  };
}
