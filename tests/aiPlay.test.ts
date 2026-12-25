import { describe, expect, it } from 'vitest';
import { AI, AI_SPEND, COMBAT, MAP, SIM_HZ, ST, TILE, TRADE, UT, type Difficulty } from '../src/config';
import { AIController, levelFor } from '../src/sim/ai';
import { startPositions } from '../src/sim/map';
import { World } from '../src/sim/world';

const C = MAP.size / 2;

describe('random starting corners', () => {
  const start = (seed: number) => new World({ seed, humanPlayer: false, mode: 'teams', randomCorners: true });

  it('is off unless asked for, and the same seed gives the same corners', () => {
    expect(new World({ seed: 9, humanPlayer: false, mode: 'teams' }).starts).toEqual(startPositions('teams'));
    expect(start(9).starts).toEqual(start(9).starts);
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => start(s).corners.join())).size).toBeGreaterThan(3);
  });

  it('gives every team one corner, with partners side by side', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const w = start(seed);
      expect([...w.corners].sort()).toEqual([0, 1, 2, 3]);
      expect(new Set(w.starts.map((s) => s.join())).size).toBe(8);
      for (let p = 0; p < 8; p += 2) {
        const [a, b] = [w.starts[p], w.starts[p + 1]];
        expect(Math.sign(a[0] - C)).toBe(Math.sign(b[0] - C));
        expect(Math.sign(a[1] - C)).toBe(Math.sign(b[1] - C));
      }
      for (const s of w.structures) if (s.type === ST.Bunker) expect([s.x, s.y]).toEqual(w.starts[s.owner]);
    }
  });
});

describe('joining a fight', () => {
  it('idle soldiers help a neighbor who fights something they cannot reach themselves', () => {
    const w = new World({ seed: 1, humanPlayer: false });
    const front = w.spawnUnit(0, UT.Trooper, C, C + 62)!;
    const back = w.spawnUnit(0, UT.Trooper, C, C + 62 + COMBAT.helpRadius * 0.8)!;
    const held = w.spawnUnit(0, UT.Trooper, C + 3, C + 62 + COMBAT.helpRadius * 0.8)!;
    w.issue({ t: 'stop', player: 0, units: [held.id], hold: true });
    const enemy = w.spawnUnit(1, UT.Trooper, C, C + 62 - 10)!;
    for (let i = 0; i < SIM_HZ && front.target < 0; i++) w.step();
    expect(front.target).toBe(enemy.id);
    const y = back.y;
    for (let i = 0; i < 2 * SIM_HZ; i++) w.step();
    expect(back.y).toBeLessThan(y - 1);
    expect(held.target).toBe(-1);
  });
});

describe('a computer partner', () => {
  it('sends minerals to a partner on its last bunker, but not before trading opens', () => {
    const w = new World({ seed: 3, humanPlayer: false, mode: 'teams' });
    w.addStructure(1, ST.Bunker, w.starts[1][0] + 25, w.starts[1][1], true);
    w.recountPlayers();
    const ai = new AIController(1, 'easy');
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * SIM_HZ; i++) {
        w.players[1].minerals = Math.max(w.players[1].minerals, 600); // too little for a bunker
        ai.update(w);
        w.step();
      }
    };
    run(20);
    const before = w.players[0].minerals;
    w.tick = Math.ceil(TRADE.opensAt * SIM_HZ);
    run(20);
    expect(w.players[0].minerals).toBeGreaterThanOrEqual(before + TRADE.step);
  });
});

describe('a computer player with more money than its goal costs', () => {
  it('buys what needs no builder beside it, and one more builder, but not on Easy', () => {
    const after = (level: Difficulty) => {
      const w = new World({ seed: 2, humanPlayer: false, mode: 'teams' });
      const [x, y] = w.starts[0];
      for (const [dx, dy] of [[TILE, 0], [TILE, -TILE]]) w.addStructure(0, ST.Bunker, x + dx, y + dy, true);
      const bunkers = w.structures.filter((s) => s.owner === 0 && s.type === ST.Bunker);
      bunkers[0].elite = true;
      w.recountPlayers();
      const me = w.players[0];
      me.nukes = 0;
      const ai = new AIController(0, level);
      for (let i = 0; i < 10 * SIM_HZ; i++) {
        me.minerals = 20000;
        ai.update(w);
        w.step();
      }
      return {
        builders: w.units.filter((u) => u.alive && u.owner === 0 && u.type === UT.Builder).length,
        nuke: me.nukes > 0 || me.nukeArm > 0,
        elites: bunkers.filter((s) => s.elite || s.morph === 'elite').length,
      };
    };
    expect(after('normal')).toEqual({ builders: AI_SPEND.maxBuilders, nuke: true, elites: 3 });
    expect(after('easy').builders).toBe(1);
  });
});

describe('difficulty levels', () => {
  it('gives a human a partner one level above the enemies, and nobody else', () => {
    const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
    expect(levelFor(w, 1, 'easy')).toBe('normal');
    expect(levelFor(w, 1, 'normal')).toBe('hard');
    expect(levelFor(w, 1, 'hard')).toBe('hard');
    for (const level of ['easy', 'normal', 'hard'] as const) expect(levelFor(w, 2, level)).toBe(level);
  });

  it('Easy leaves a human and their partner alone at first', () => {
    const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
    const ais = w.players.filter((p) => p.isAI).map((p) => new AIController(p.id, levelFor(w, p.id, 'easy')));
    let hit = 0;
    while (w.time < AI.easy.graceSeconds / 3) { // a third of it, to keep the test quick
      for (const a of ais) a.update(w);
      w.step();
      for (const e of w.events) if (e.t === 'underAttack' && e.owner === 0) hit++;
      w.events.length = 0;
    }
    expect(hit).toBe(0);
    expect(w.players[0].bunkerCount).toBe(1);
  }, 60000);

  it('Hard takes a badly hurt soldier out of the front row', () => {
    const steps = (level: 'normal' | 'hard') => {
      const w = new World({ seed: 1, humanPlayer: false });
      const ai = new AIController(0, level);
      const hurt = w.spawnUnit(0, UT.Trooper, C, C + 62)!;
      const others = Array.from({ length: 12 }, (_, i) => w.spawnUnit(0, UT.Trooper, C - 6 + i, C + 64)!);
      for (let i = 0; i < 2; i++) w.spawnUnit(1, UT.Trooper, C - 1 + i, C + 52);
      hurt.hp = 75;
      // measured against the others, who may all be walking somewhere
      const behind = () => hurt.y - others.reduce((sum, u) => sum + u.y, 0) / others.length;
      const start = behind();
      let gone = 0;
      for (let i = 0; i < 3 * SIM_HZ && hurt.alive; i++) {
        hurt.hp = 75; // nobody dies in this test
        ai.update(w);
        w.step();
        gone = Math.max(gone, behind() - start);
      }
      return gone;
    };
    expect(steps('hard')).toBeGreaterThan(3);
    expect(steps('normal')).toBeLessThan(3);
  });
});
