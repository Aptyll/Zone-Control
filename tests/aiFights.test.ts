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

  it('on Easy sends a group to the middle, where a beginner looks for a fight, and keeps the rest at home', () => {
    const w = field();
    w.tick = AI.easy.early.until * SIM_HZ;
    const ai = new AIController(0, 'easy');
    squad(w, 0, 36, 60, 160);
    const there = () => soldiers(w, 0).filter((u) => distance([u.x, u.y], center) < 30);
    play(w, ai, 40);
    expect(there()).toHaveLength(AI.easy.attackWave);
    // when that group is gone, nobody comes for a while, and then the next one
    for (const u of there()) w.killUnit(u, 2);
    squad(w, 0, 20, 60, 160);
    play(w, ai, AI.easy.wavePause / 2);
    expect(there()).toHaveLength(0);
    play(w, ai, AI.easy.wavePause / 2 + 40);
    expect(there().length).toBeGreaterThanOrEqual(AI.easy.attackWave - 1); // one of them may be picking up a crystal
    expect(there().length).toBeLessThanOrEqual(AI.easy.attackWave);
  });

  it('on Easy, early in a match in pairs, nearly everybody goes to the middle and nobody comes back for a bunker', () => {
    const raid = (seconds: number, fallen = false) => {
      const w = field();
      if (fallen) {
        w.players[4].isAI = false; // a person, whose partner has destroyed something
        w.players[5].stats.structuresDestroyed = 1;
      }
      w.tick = seconds * SIM_HZ;
      const ai = new AIController(0, 'easy');
      squad(w, 0, 44, 60, 160);
      play(w, ai, 40);
      const there = () => soldiers(w, 0).filter((u) => distance([u.x, u.y], center) < 30).length;
      const before = there();
      const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
      squad(w, 2, 30, home.x + 10, home.y - 20);
      play(w, ai, 20);
      return [before, there()];
    };
    const [out, still] = raid(0);
    expect(out).toBeGreaterThanOrEqual(AI.easy.early.attackWave - 1);
    expect(still).toBeGreaterThan(out * 0.8);
    const [later, left] = raid(AI.easy.early.until);
    expect(later).toBeLessThanOrEqual(AI.easy.attackWave);
    expect(left).toBeLessThan(later * 0.5);
    expect(raid(0, true)[0]).toBeLessThanOrEqual(AI.easy.attackWave);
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
    expect(distance([home.rally[0].x, home.rally[0].y], foe)).toBeGreaterThan(25);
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

  it('lets a beaten army recover at a bunker, although the enemies are gone', () => {
    const w = field();
    const ai = new AIController(0, 'normal');
    const home = w.structures.find((s) => s.owner === 0)!;
    const away = () => distance(middle(w, 0), home);
    squad(w, 0, 24, 62, 138);
    const foes = squad(w, 2, 45, 66, 112);
    w.issue({ t: 'move', player: 2, units: foes.map((u) => u.id), x: 62, y: 138, attack: true });
    play(w, ai, 6);
    for (const u of soldiers(w, 2)) w.killUnit(u, -1);
    for (const u of soldiers(w, 0).slice(12)) w.killUnit(u, -1);
    play(w, ai, 20);
    expect(away()).toBeLessThan(20);
    squad(w, 0, 27, 34, 166);
    play(w, ai, 12);
    expect(away()).toBeGreaterThan(24); // enough for the collecting point, not yet for an attack
  });

  it('turns on a team that runs away with the match, unless there is a person on it', () => {
    /** Which of two bunkers at the same distance it attacks. */
    const attacked = (person: boolean) => {
      const w = field();
      bunker(w, 0, C - 37.5, C + 37.5);
      const other = bunker(w, 2, C - 37.5, C - 12.5);
      const leader = bunker(w, 4, C + 12.5, C + 37.5);
      other.hp *= 0.9; // which makes it the better target of the two
      for (const b of [other, leader]) squad(w, 1, 1, b.x + 7, b.y + 9); // a partner's soldier has both in sight
      w.players.forEach((p) => (p.stats.score = p.team === 2 ? 9000 : 4000));
      w.players[5].isAI = !person;
      squad(w, 0, 48, C - 42, C + 42);
      const ai = new AIController(0, 'normal');
      let [toOther, toLeader] = [Infinity, Infinity];
      play(w, ai, 14, () => {
        toOther = Math.min(toOther, distance(middle(w, 0), other));
        toLeader = Math.min(toLeader, distance(middle(w, 0), leader));
      });
      return toLeader < toOther ? 'leader' : 'other';
    };
    expect(attacked(false)).toBe('leader');
    expect(attacked(true)).toBe('other');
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

describe('a computer player and its Howitzers', () => {
  const howitzer = (w: World, x: number, y: number) => w.spawnUnit(0, UT.Howitzer, x, y)!;

  it('puts one behind the waiting soldiers and digs it in before anybody comes', () => {
    const w = field();
    const ai = new AIController(0, 'normal');
    squad(w, 0, 25, 60, 160);
    const gun = howitzer(w, 66, 150);
    play(w, ai, 25);
    const home = w.structures.find((s) => s.owner === 0)!;
    expect(gun.siege).toBe(1);
    expect(distance([gun.x, gun.y], home)).toBeLessThan(distance(middle(w, 0), home) - 6);
  });

  it('sends soldiers and not the Howitzer when a few enemies raid a bunker', () => {
    const w = field();
    const ai = new AIController(0, 'normal');
    const raided = bunker(w, 0, 37.5, 87.5);
    squad(w, 0, 30, 60, 150);
    const gun = howitzer(w, 50, 160);
    play(w, ai, 15);
    const [x, y] = [gun.x, gun.y];
    const raid = squad(w, 2, 6, 37.5, 76);
    w.issue({ t: 'attack', player: 2, units: raid.map((u) => u.id), target: raided.id, isStruct: true });
    let helpers = 0;
    play(w, ai, 14, () => {
      helpers = Math.max(helpers, soldiers(w, 0).filter((u) => u.type === UT.Trooper && distance([u.x, u.y], raided) < 24).length);
    });
    expect(helpers).toBeGreaterThan(5);
    expect(distance([gun.x, gun.y], { x, y })).toBeLessThan(4);
  });

  it('saves one from a lost fight when there is time to pack up, and goes on shooting when there is not', () => {
    const flees = (enemyAt: number) => {
      const w = field();
      const ai = new AIController(0, 'normal');
      squad(w, 0, 12, 75, 140);
      const gun = howitzer(w, 68, 147);
      w.issue({ t: 'deploy', player: 0, units: [gun.id], on: true });
      for (let i = 0; i < 5 * SIM_HZ; i++) w.step();
      const foes = squad(w, 2, 104, 72, 147 - enemyAt - 24); // 13 rows, the last one is this close
      w.issue({ t: 'move', player: 2, units: foes.map((u) => u.id), x: 68, y: 147, attack: true });
      let packed = false;
      play(w, ai, 4, () => {
        if (gun.alive && gun.siegeGoal === 0) packed = true;
      });
      return packed;
    };
    expect(flees(34)).toBe(true);
    expect(flees(18)).toBe(false);
  });

  it('has a builder repair a damaged one', () => {
    const w = field();
    const ai = new AIController(0, 'normal');
    squad(w, 0, 20, 40, 170);
    const gun = howitzer(w, 40, 165);
    gun.hp *= 0.4;
    const hurt = gun.hp;
    for (let i = 0; i < 30 * SIM_HZ; i++) {
      w.players[0].minerals = 100;
      ai.update(w);
      w.step();
    }
    expect(gun.hp).toBeGreaterThan(hurt * 1.3);
  });
});
