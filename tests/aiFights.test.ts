import { describe, expect, it } from 'vitest';
import { AI, MAP, NUKE, SIM_HZ, ST, UT, type Difficulty } from '../src/config';
import { AIController } from '../src/sim/ai';
import type { Structure } from '../src/sim/entities';
import { World } from '../src/sim/world';

const C = MAP.size / 2;

/** A teams match without production: the only soldiers are the ones a test puts there. Player 0 starts bottom left. */
function field(seed = 1): World {
  const w = new World({ seed, humanPlayer: false, mode: 'teams' });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive && u.type !== UT.Builder) w.killUnit(u, -1);
  return w;
}
const squad = (w: World, owner: number, n: number, x: number, y: number) =>
  Array.from({ length: n }, (_, i) => w.spawnUnit(owner, UT.Trooper, x + (i % 8) * 2 - 7, y + Math.floor(i / 8) * 2)!);
const bunker = (w: World, owner: number, x: number, y: number) => {
  const b = w.addStructure(owner, ST.Bunker, x, y, true);
  b.makesUnits = false;
  w.recountPlayers();
  return b;
};
/** Lets one computer player play. `each` runs after every tick. */
function play(w: World, ai: AIController, seconds: number, each: () => void = () => {}): void {
  for (let i = 0; i < seconds * SIM_HZ; i++) {
    w.players[ai.player].minerals = 0; // it has nothing to spend unless a test says so
    ai.update(w);
    w.step();
    w.events.length = 0;
    each();
  }
}
const soldiers = (w: World, owner: number) => w.units.filter((u) => u.alive && u.owner === owner && u.type !== UT.Builder);
const middle = (w: World, owner: number): [number, number] => {
  const us = soldiers(w, owner);
  return [us.reduce((n, u) => n + u.x, 0) / us.length, us.reduce((n, u) => n + u.y, 0) / us.length];
};
const distance = ([x, y]: [number, number], to: { x: number; y: number }) => Math.hypot(x - to.x, y - to.y);
const center = { x: C, y: C };

describe('a computer player and its army', () => {
  it('collects until the army is nearly full, and only then goes for the middle', () => {
    for (const [n, goes] of [[30, false], [46, true]] as const) {
      const w = field();
      const ai = new AIController(0, 'normal');
      squad(w, 0, n, 60, 160);
      play(w, ai, 25);
      expect(distance(middle(w, 0), center) < 20).toBe(goes);
    }
  });

  it('leaves a fight it cannot win while most of the army is alive, but stays when its partner makes it even', () => {
    const fight = (partner: number, y: number) => {
      const w = field();
      const ai = new AIController(0, 'normal');
      squad(w, 0, 24, 80, y);
      if (partner) squad(w, 1, partner, 97, y - 4);
      const foes = squad(w, 2, 40, 80, y - 26);
      w.issue({ t: 'move', player: 2, units: foes.map((u) => u.id), x: 80, y, attack: true });
      const home = w.structures.find((s) => s.owner === 0)!;
      let left = -1; // soldiers alive when it turned back, with the fight still going on
      play(w, ai, 10, () => {
        const back = soldiers(w, 0).filter((u) => distance([u.goalX, u.goalY], home) < 20).length;
        if (left < 0 && back > 5 && soldiers(w, 2).length > 10) left = soldiers(w, 0).length;
      });
      return left;
    };
    expect(fight(0, 155)).toBeGreaterThan(24 * 0.8);
    expect(fight(30, 155)).toBe(-1);
    // these enemies shoot out of the steam around the center, where nearly all of them are hidden: it sees only that soldiers fall
    expect(fight(0, 130)).toBeGreaterThan(24 * 0.5);
  });

  it('sends new soldiers to the collecting point while the army is out', () => {
    const w = field();
    const ai = new AIController(0, 'normal');
    const home = w.structures.find((s) => s.owner === 0)!;
    bunker(w, 0, C - 37.5, C + 37.5);
    const foe = bunker(w, 2, C + 12.5, C + 37.5);
    w.fog.explored[0].fill(1);
    squad(w, 0, 50, 70, 150);
    let out = Infinity;
    play(w, ai, 25, () => (out = Math.min(out, distance(middle(w, 0), foe))));
    expect(out).toBeLessThan(20); // the army is there
    expect(distance([home.rallyX, home.rallyY], foe)).toBeGreaterThan(25);
  });

  it('does not walk one by one into a siege it cannot break', () => {
    const w = field();
    const ai = new AIController(0, 'normal');
    const besieged = bunker(w, 0, C - 37.5, C + 37.5);
    const foes = squad(w, 2, 40, besieged.x, besieged.y - 12);
    w.issue({ t: 'attackStruct', player: 2, units: foes.map((u) => u.id), struct: besieged.id } as never);
    squad(w, 0, 10, 40, 180);
    let near = Infinity;
    play(w, ai, 15, () => {
      besieged.lastHitTick = w.tick;
      besieged.hp = besieged.maxHp;
      near = Math.min(near, distance(middle(w, 0), besieged));
    });
    expect(near).toBeGreaterThan(25);
  });
});

describe('a bunker under siege', () => {
  /** Forty enemies at a bunker of player 0, whose builder stands behind it. */
  function siege(level: Difficulty, hp: number, minerals: number, nukes: number): { w: World; home: Structure } {
    const w = field();
    const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
    home.hp = hp;
    const foes = squad(w, 2, 40, home.x + 4, home.y - 16);
    w.issue({ t: 'attack', player: 2, units: foes.map((u) => u.id), target: home.id, isStruct: true });
    w.players[0].nukes = nukes;
    const ai = new AIController(0, level);
    for (let i = 0; i < 6 * SIM_HZ; i++) {
      w.players[0].minerals = minerals;
      home.lastHitTick = w.tick;
      ai.update(w);
      w.step();
    }
    return { w, home };
  }
  const turrets = (w: World) => w.structures.filter((s) => s.owner === 0 && s.type === ST.Turret).length;

  it('gets sentry turrets on Normal and Hard, not on Easy', () => {
    expect(turrets(siege('normal', 40000, 900, 0).w)).toBeGreaterThan(0);
    expect(turrets(siege('hard', 40000, 900, 0).w)).toBeGreaterThan(0);
    expect(turrets(siege('easy', 40000, 900, 0).w)).toBe(0);
    expect(AI.easy.useTurrets).toBe(false);
  });

  it('is nuked free when it survives the blast, and not when the blast would finish it', () => {
    const saved = siege('normal', 25000, 0, 1).w;
    expect(saved.players[0].nukes).toBe(0);
    expect(soldiers(saved, 2).length).toBeLessThan(25);
    expect(siege('normal', NUKE.structDamage, 0, 1).w.players[0].nukes).toBe(1);
  });
});

describe('a computer player and its nuke', () => {
  it('keeps the first one for a moment of its own, so that they do not all come in the same minute', () => {
    /** A big army stands in front of the base, just out of range. Does it use the nuke now? */
    const uses = (seed: number, minute: number) => {
      const w = field(seed);
      const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
      squad(w, 2, 64, home.x + 5, home.y - 36);
      w.tick = minute * 60 * SIM_HZ;
      play(w, new AIController(0, 'normal'), 5);
      return w.players[0].nukes === 0;
    };
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const at = (minute: number) => seeds.filter((seed) => uses(seed, minute)).length;
    const { nukeFrom, nukeSpread } = AI.normal;
    expect(at(nukeFrom / 60 - 2)).toBe(0);
    const half = at((nukeFrom + nukeSpread / 2) / 60);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(seeds.length);
    expect(at((nukeFrom + nukeSpread) / 60 + 1)).toBe(seeds.length);
  });
});
