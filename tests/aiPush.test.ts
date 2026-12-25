import { describe, expect, it } from 'vitest';
import { AI_DEFEND, AI_PREY, AI_PUSH, AI_SCOUT, GARRISON, MAP, SIM_HZ, SPAWN, ST, SUPPLY, UT, type Difficulty } from '../src/config';
import { AIController } from '../src/sim/ai';
import { Order, type Structure, type Unit } from '../src/sim/entities';
import { Scout } from '../src/sim/scout';
import { World } from '../src/sim/world';

const C = MAP.size / 2;

/** A teams match without production: the only soldiers are the ones a test puts there. Player 0 starts bottom left. */
function field(minute = 0): World {
  const w = new World({ seed: 1, humanPlayer: false, mode: 'teams' });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive && u.type !== UT.Builder) w.killUnit(u, -1);
  for (const p of w.players) p.nukes = 0;
  w.tick = minute * 60 * SIM_HZ;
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
/** A soldier of player 1 has these buildings in sight. */
const inSight = (w: World, ...buildings: Structure[]) => {
  for (const b of buildings) w.spawnUnit(1, UT.Trooper, b.x + 9, b.y + 12);
};
/** Lets some computer players play. `each` runs after every tick. */
function play(w: World, ais: AIController[], seconds: number, each: () => void = () => {}): void {
  for (let i = 0; i < seconds * SIM_HZ; i++) {
    for (const ai of ais) {
      w.players[ai.player].minerals = 0;
      ai.update(w);
    }
    w.step();
    w.events.length = 0;
    each();
  }
}
const alive = (us: Unit[]) => us.filter((u) => u.alive);
const distance = (us: Unit[], to: { x: number; y: number }) => {
  const here = alive(us);
  return Math.hypot(here.reduce((n, u) => n + u.x, 0) / here.length - to.x, here.reduce((n, u) => n + u.y, 0) / here.length - to.y);
};

describe('a push of a computer player', () => {
  it('starts in front of its team\'s bunker closest to the target, and waits there for its partner', () => {
    /** How far the army of player 0 gets in fifteen seconds, and how far the partner is behind when it is at the target. */
    const push = (partner: number) => {
      const w = field();
      const post = bunker(w, 0, C - 37.5, C + 12.5);
      const target = bunker(w, 2, C - 37.5, C - 37.5);
      inSight(w, target);
      const mine = squad(w, 0, 48, post.x - 6, post.y + 14);
      const friends = squad(w, 1, partner, 60, 172); // four times as far away
      const ais = [new AIController(0, 'normal'), new AIController(1, 'normal')];
      play(w, ais, 11);
      const start = distance(mine, post);
      let gap = Infinity;
      play(w, ais, 30, () => {
        if (gap === Infinity && distance(mine, target) < 26) gap = distance(friends, target) - distance(mine, target);
      });
      return { start, gap };
    };
    const { start, gap } = push(48);
    expect(start).toBeGreaterThan(AI_PUSH.ahead - 5);
    expect(start).toBeLessThan(AI_PUSH.ahead + 5);
    expect(gap).toBeLessThan(26);
  });

  it('goes on although a few enemies raid a bunker at home', () => {
    const w = field();
    const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
    bunker(w, 0, C - 37.5, C + 12.5);
    const target = bunker(w, 2, C - 37.5, C - 37.5);
    target.hp = target.maxHp *= 20; // it takes a while
    inSight(w, target);
    const army = squad(w, 0, 48, C - 40, C);
    const ai = new AIController(0, 'normal');
    play(w, [ai], 20);
    expect(distance(army, target)).toBeLessThan(26);
    const raid = squad(w, 4, 30, home.x + 4, home.y - 14);
    w.issue({ t: 'attack', player: 4, units: raid.map((u) => u.id), target: home.id, isStruct: true });
    const late = squad(w, 0, 8, home.x - 6, home.y + 12); // new soldiers at home
    play(w, [ai], 10);
    expect(distance(army, target)).toBeLessThan(26);
    expect(alive(late).filter((u) => u.target >= 0 || Math.hypot(u.goalX - home.x, u.goalY - home.y) < 8).length).toBeGreaterThan(4);
  });

  describe('at the bunker', () => {
    /** 48 soldiers stand beside it. What health it has, and how many enemies are left, when they are told to shoot at it. */
    const siege = (level: Difficulty, defenders: number, health: number) => {
      const w = field();
      bunker(w, 0, C - 37.5, C + 12.5);
      const target = bunker(w, 2, C - 37.5, C - 37.5);
      target.hp *= health;
      inSight(w, target);
      const army = squad(w, 0, 48, target.x, target.y + 14);
      const foes = squad(w, 2, defenders, target.x, target.y - 12);
      const storm = { health: 0, enemies: 0 };
      play(w, [new AIController(0, level)], 45, () => {
        if (storm.health || !target.alive || !alive(army).some((u) => u.order === Order.AttackStruct && u.target === target.id)) return;
        storm.health = target.hp / target.maxHp;
        storm.enemies = alive(foes).length;
      });
      return { storm, fell: !target.alive };
    };

    it('beats the defenders first', () => {
      const { storm, fell } = siege('normal', 26, 0.5);
      expect(storm.health).toBeLessThan(0.2);
      expect(storm.enemies).toBeLessThan(6);
      expect(fell).toBe(true);
    });

    it('shoots at the bunker at once when it is about to fall, whoever defends it', () => {
      const { storm, fell } = siege('normal', 44, 0.1);
      expect(storm.health).toBeGreaterThan(0.08);
      expect(storm.enemies).toBeGreaterThan(30);
      expect(fell).toBe(true);
    });

    it('does not on Easy', () => {
      expect(siege('easy', 10, 0.1).storm.health).toBe(0);
    });
  });
});

describe('whom everybody goes for', () => {
  /** Which of two bunkers it attacks. The one of team 1 is a little closer to its end. */
  const attacked = (minute: number, scores: number[], out = -1, person = -1) => {
    const w = field(minute);
    bunker(w, 0, C - 37.5, C + 37.5);
    const one = bunker(w, 2, C - 37.5, C - 12.5);
    const two = bunker(w, 4, C + 12.5, C + 37.5);
    one.hp *= 0.9;
    inSight(w, one, two);
    w.players.forEach((p) => {
      p.stats.score = scores[p.team];
      if (p.team === out) p.alive = false;
      if (p.team === person) p.isAI = false;
    });
    const army = squad(w, 0, 48, C - 42, C + 42);
    for (let i = 0; i < 5; i++) w.step(); // a first look around
    squad(w, 1, 48, 30, 180); // by now an enemy team can have a hundred soldiers, so it takes both partners
    let first = 0;
    play(w, [new AIController(0, 'normal')], 40, () => (first ||= [one, two].findIndex((b) => distance(army, b) < 26) + 1));
    return first;
  };

  it('is the team with the lowest score while all of them stand, but not in the first minutes', () => {
    expect(attacked(AI_PREY.from + 1, [5000, 4500, 4000, 4600])).toBe(2);
    expect(attacked(AI_PREY.from + 1, [5000, 4000, 4500, 4600])).toBe(1);
    expect(attacked(AI_PREY.from - 4, [500, 450, 400, 460])).toBe(1);
  });

  it('is the strongest once three are left', () => {
    expect(attacked(20, [5000, 4500, 5600, 4600])).toBe(1);
    expect(attacked(20, [5000, 4500, 5600, 0], 3)).toBe(2);
  });

  it('is never a team with a person on it', () => {
    expect(attacked(AI_PREY.from + 1, [5000, 4500, 4000, 4600], -1, 2)).toBe(1);
    expect(attacked(20, [5000, 4500, 5600, 0], 3, 2)).toBe(1);
  });
});

describe('the count of enemy armies', () => {
  const look = (scout: Scout, w: World, bunkers: Structure[] = []) => scout.look(w, w.units.filter((u) => u.alive && u.owner !== 0 && w.unitVisibleTo(0, u)), bunkers, () => 1);

  it('is what a player has seen, minus who died in sight', () => {
    const w = field();
    const scout = new Scout();
    const home = w.structures.find((s) => s.owner === 2 && s.type === ST.Bunker)!;
    look(scout, w);
    const count = () => scout.expected(w, 1, [], home.x, home.y);
    expect(count()).toBe(0);
    // twenty soldiers walk by
    squad(w, 0, 2, C, C + 20);
    const seen = squad(w, 2, 20, C, C + 12);
    for (let i = 0; i < 4; i++) w.step();
    look(scout, w);
    expect(count()).toBeGreaterThanOrEqual(20);
    expect(count()).toBeLessThan(22);
    for (const u of seen.slice(0, 12)) if (u.alive) w.killUnit(u, 0);
    look(scout, w);
    expect(count()).toBeGreaterThanOrEqual(alive(seen).length);
    expect(count()).toBeLessThan(alive(seen).length + 3);
  });

  it('goes to the usual size of such an army while nobody sees it', () => {
    const w = field();
    const scout = new Scout();
    const [home] = w.structures.filter((s) => s.owner === 2 && s.type === ST.Bunker);
    const usual = (bunkers: number) => (AI_SCOUT.usual * (SUPPLY.base + SUPPLY.perBunker * bunkers) * bunkers) / (bunkers + 1);
    const after = (seconds: number, ...bunkers: Structure[]) => {
      w.tick += seconds * SIM_HZ;
      scout.look(w, [], bunkers, () => 1);
      return scout.expected(w, 1, [], home.x, home.y);
    };
    after(0);
    expect(after(20)).toBeCloseTo((2 * 20) / SPAWN.every, 0); // one bunker for each of the two players
    expect(after(600)).toBeCloseTo(2 * usual(1), 0);
    expect(after(600, home, home, home)).toBeCloseTo(usual(3) + usual(1), 0);
    // a big army that it saw is not forgotten at once
    squad(w, 0, 2, C, C + 20);
    const seen = squad(w, 2, 60, C, C + 12);
    for (let i = 0; i < 4; i++) w.step();
    look(scout, w);
    const big = after(0);
    expect(big).toBeGreaterThan(2 * usual(1) + 10);
    for (const u of seen) u.x = u.y = 190;
    expect(after(10)).toBeGreaterThan(big - 6);
    expect(after(600)).toBeCloseTo(2 * usual(1), 0);
    // the scoreboard tells who is stronger than that
    for (const p of w.players) p.stats.score = p.team === 1 ? 20000 : 5000;
    expect(after(600)).toBeGreaterThan(2 * usual(1) * 1.3);
    for (const p of w.players) p.stats.score = p.team === 1 ? 2000 : 9000;
    expect(after(600)).toBeLessThan(2 * usual(1) * 0.7);
  });

  it('leaves out soldiers it sees too far away to come back in time', () => {
    const w = field();
    const scout = new Scout();
    squad(w, 0, 2, C, C + 20);
    const away = squad(w, 2, 20, C, C + 12);
    for (let i = 0; i < 4; i++) w.step();
    look(scout, w);
    const all = scout.expected(w, 1, away, C, C);
    const [x, y] = [C, C + 12 - AI_SCOUT.home - 10];
    expect(all - scout.expected(w, 1, away, x, y)).toBeCloseTo(20, 0);
  });
});

describe('soldiers inside a bunker that is attacked', () => {
  /** A computer player's bunker with its army beside it, and 24 enemies who come for it. */
  const siege = (level: Difficulty, aTeamIsOut: boolean) => {
    const w = field(20);
    const post = bunker(w, 0, C - 37.5, C + 12.5);
    if (aTeamIsOut) for (const p of w.players) p.alive = p.team !== 3;
    squad(w, 0, 40, post.x, post.y + 12);
    const enemies = squad(w, 2, 24, post.x, post.y - 20);
    let most = 0;
    play(w, [new AIController(0, level)], 15, () => (most = Math.max(most, w.garrisonOf(post).length)));
    return { w, post, enemies, most };
  };

  it('fill it on Hard from the start, on Normal once a team is out, and on Easy never', () => {
    expect(siege('hard', false).most).toBe(GARRISON.capacity);
    expect(siege('normal', false).most).toBe(0);
    expect(siege('normal', true).most).toBe(GARRISON.capacity);
    expect(siege('easy', true).most).toBe(0);
  });

  it('come out again when the enemies are gone', () => {
    const { w, post, enemies } = siege('normal', true);
    expect(w.garrisonOf(post)).toHaveLength(GARRISON.capacity);
    for (const u of enemies) if (u.alive) w.killUnit(u, 0);
    play(w, [new AIController(0, 'normal')], AI_DEFEND.clearSeconds + 4);
    expect(w.garrisonOf(post)).toHaveLength(0);
  });
});
