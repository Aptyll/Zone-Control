import {
  AI, AI_DEFEND, AI_MICRO, AI_NUKE, AI_PARTNER, AI_RADIUS, AI_SHARE, AI_SPEND, AI_STYLES, MAP, NUKE, SIEGE, SIM_HZ, ST, STIM, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TILE, TRADE,
  UPGRADES, UT, statsOf, type AIParams, type AIStyle, type Difficulty, type StructType, type UnitType,
} from '../config';
import { Order, type Crystal, type Structure, type Unit } from './entities';
import { hypot, sq } from './exact';
import { ringAt } from './map';
import { Teamwork, type Situation } from './partner';
import { World } from './world';

type Mode = 'gather' | 'attack' | 'retreat' | 'defend';

interface EnemyBunker {
  id: number;
  x: number;
  y: number;
  owner: number;
  hpFrac: number;
}

/** Things the AI saves up for. */
type Goal = 'bunker' | 'depot' | 'depotUp' | 'elite' | 'howitzer' | 'nuke' | 'sensor' | 'shield';

/** Has no order: it stands at its post, or is on its way back there. */
const atEase = (u: Unit) => u.order === Order.Idle || u.order === Order.Return;

/** Rough fighting value of a unit (square root of damage per second times health), where a basic Trooper is 1. */
function rawValue(type: UnitType, elite: boolean, weapons: number, armor: number): number {
  const st = statsOf(type, elite);
  if (st.damage <= 0) return 0;
  const perSecond = ((st.damage + weapons) * st.shots) / st.cooldown;
  return Math.sqrt(perSecond * st.hp * (1 + armor / 30));
}
const TROOPER_VALUE = rawValue(UT.Trooper, false, 0, 0);

/** How much each upgrade is worth to the AI: it buys the one with the lowest price times this. */
const UPGRADE_WEIGHT: Record<string, number> = {
  weapons: 1, armor: 1, regen: 1.3, range: 1.8, speed: 2.6, structArmor: 2, structRegen: 2.4, capacity: 6,
  stim: 0.3, combatShield: 0.4, nitro: 0.9, slow: 0.7, turretLife: 9, gunPierce: 0.15, splash: 0.15,
};

/** On Easy a human's partner still plays at Normal strength, so a beginner has somebody to lean on. */
export function levelFor(w: World, player: number, chosen: Difficulty): Difficulty {
  const helpsHuman = w.partners(player).some((p) => !p.isAI);
  return chosen === 'easy' && helpsHuman ? 'normal' : chosen;
}

/**
 * One computer opponent. It only reads what its own player can see (fog of war, remembered
 * buildings, public start corners) and acts through the same commands as the human.
 */
export class AIController {
  readonly player: number;
  readonly difficulty: Difficulty;
  readonly p: AIParams;
  private nextThink: number;
  private mode: Mode = 'gather';
  private modeUntil = 0;
  private target: { x: number; y: number; id: number; since: number } | null = null;
  private retreatValue = 0;
  private lastOrderTick = -9999;
  private lastOrderTarget = { x: -1, y: -1 };
  private grabbers = new Map<number, number>(); // unit id -> crystal id
  private lastRally = { x: -1, y: -1 };
  private lastNukeCheck = 0;
  private rallyBunkers = 0;
  private goal: { kind: Goal; until: number } | null = null;
  /** Money set aside for upgrades out of everything earned so far. */
  private upgradeBudget = 0;
  private earnedSeen = 0;
  /** Smoothed minerals per minute. */
  private income = 100;
  private lastSpend = 0;
  private style: AIStyle | null = null;
  private lastGift = -9999;
  private rescues = { given: 0, built: -1 };
  /** When each Howitzer last got a move order. */
  private gunOrders = new Map<number, number>();
  private spendFrom = 0;
  /** The soldiers on the current attack, when the level sends waves. */
  private wave = new Set<number>();
  private waveFrom = 0;
  /** Hurt soldiers on their way back, and the tick they return to the fight. */
  private resting = new Map<number, number>();
  private home: [number, number] = [0, 0];
  /** Per-enemy random preference, rerolled every few minutes, so ties between equally distant enemies vary. */
  private grudge: number[] = [];
  private grudgeUntil = 0;
  /** Detachment sent to a threatened bunker while the main army keeps its own goal. */
  private defenders = new Set<number>();
  private defendSite = -1;
  private lastDefendOrder = -9999;
  /** What a human partner asks for, and what we tell them. Does nothing among computers. */
  private readonly team: Teamwork;

  constructor(player: number, difficulty: Difficulty) {
    this.player = player;
    this.difficulty = difficulty;
    this.p = AI[difficulty];
    this.team = new Teamwork(player);
    // stagger AIs so they don't all think on the same tick
    this.nextThink = 10 + player * 7;
  }

  update(w: World): void {
    if (!w.players[this.player].alive || w.winner >= 0 || (!this.team.listen(w) && w.tick < this.nextThink)) return;
    this.home = w.starts[this.player];
    this.nextThink = w.tick + Math.max(1, Math.round(this.p.thinkInterval * SIM_HZ));
    this.think(w);
  }

  // ------------------------------------------------------------------ knowledge helpers

  private value(w: World, u: Unit): number {
    if (u.type === UT.Builder) return 0;
    const pl = w.players[u.owner];
    const inf = u.type !== UT.Howitzer;
    const v = rawValue(u.type, u.elite, inf ? pl.level('weapons') : 0, pl.level(inf ? 'armor' : 'structArmor'));
    return (v / TROOPER_VALUE) * Math.max(0.2, u.hp / w.maxHp(u.owner, u.type, u.elite));
  }

  private myUnits(w: World): { army: Unit[]; builders: Unit[] } {
    const army: Unit[] = [];
    const builders: Unit[] = [];
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || u.owner !== this.player || u.inside >= 0) continue;
      (u.type === UT.Builder ? builders : army).push(u);
    }
    return { army, builders };
  }

  private visibleEnemies(w: World): Unit[] {
    const out: Unit[] = [];
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || w.allied(u.owner, this.player) || u.inside >= 0) continue;
      if (w.unitVisibleTo(this.player, u)) out.push(u);
    }
    return out;
  }

  /** Enemy bunkers the AI knows about: seen or remembered, plus the public start corners of players it has not scouted. */
  private knownEnemyBunkers(w: World): EnemyBunker[] {
    const out: EnemyBunker[] = [];
    const seenOwners = new Set<number>();
    for (const s of w.structures) {
      if (!s.alive || w.allied(s.owner, this.player) || s.type !== ST.Bunker) continue;
      const vis = w.structVisibilityFor(this.player, s);
      if (!vis) continue;
      seenOwners.add(s.owner);
      out.push({ id: s.id, x: s.x, y: s.y, owner: s.owner, hpFrac: vis === 1 ? s.hp / s.maxHp : 1 });
    }
    const corners = w.starts;
    for (const pl of w.players) {
      if (w.allied(pl.id, this.player) || !pl.alive || seenOwners.has(pl.id)) continue;
      const [x, y] = corners[pl.id];
      // only assume the corner bunker exists until we have explored it
      if (w.fog.isVisible(this.player, x, y)) continue;
      out.push({ id: -1 - pl.id, x, y, owner: pl.id, hpFrac: 1 });
    }
    return out;
  }

  private sumValue(w: World, units: readonly Unit[], x: number, y: number, r: number): number {
    let v = 0;
    const r2 = r * r;
    for (const u of units) if (sq(u.x - x) + sq(u.y - y) <= r2) v += this.value(w, u);
    return v;
  }

  // ------------------------------------------------------------------ main decision

  private think(w: World): void {
    const me = w.players[this.player];
    const { army, builders } = this.myUnits(w);
    const enemies = this.visibleEnemies(w);
    const myBunkers = w.structures.filter((s) => s.alive && s.owner === this.player && s.type === ST.Bunker);
    if (!myBunkers.length) return;

    this.manageGrabbers(w, army, enemies);
    const main = army.filter((u) => !this.grabbers.has(u.id));

    if (this.p.saveHurt) this.saveHurt(w, main, enemies);

    // army center: mean of units away from the spawn trickle if possible
    let cx = 0;
    let cy = 0;
    for (const u of main) {
      cx += u.x;
      cy += u.y;
    }
    if (main.length) {
      cx /= main.length;
      cy /= main.length;
    } else {
      cx = myBunkers[0].x;
      cy = myBunkers[0].y;
    }

    const myValue = this.sumValue(w, main, cx, cy, AI_RADIUS.army) + this.sumValue(w, this.team.friends(w), cx, cy, AI_RADIUS.enemies);
    const enemyValue = this.sumValue(w, enemies, cx, cy, AI_RADIUS.enemies);
    const totalValue = main.reduce((a, u) => a + this.value(w, u), 0);

    // --- defend: a bunker under attack with real enemies next to it
    let threatened: Structure | null = null;
    let threatValue = 0;
    // a partner's bunker counts too, a little less than our own
    const partners = w.partners(this.player);
    const guarded = partners.length ? myBunkers.concat(w.structures.filter((s) => s.alive && s.type === ST.Bunker && partners.some((p) => p.id === s.owner))) : myBunkers;
    for (const b of guarded) {
      if (w.tick - b.lastHitTick > SIM_HZ * (3 + this.p.reactionDelay)) continue;
      const v = this.sumValue(w, enemies, b.x, b.y, AI_RADIUS.threat) * (b.owner === this.player ? 1 : AI_DEFEND.partnerShare);
      if (v > threatValue) {
        threatValue = v;
        threatened = b;
      }
    }

    const tick = w.tick;
    if (this.team.recalled(w)) {
      this.mode = 'retreat';
      this.retreatValue = totalValue;
      this.modeUntil = tick + AI_PARTNER.pullBack * SIM_HZ;
    }
    // --- retreat with hysteresis (spec: below 60% of the enemy's local value)
    if (this.mode === 'retreat') {
      if (tick >= this.modeUntil && (myValue >= enemyValue * 0.9 || totalValue >= this.retreatValue * 1.2 || enemyValue === 0)) {
        this.mode = 'gather';
      }
    } else if (enemyValue > 4 && myValue < enemyValue * this.p.retreatRatio * (this.team.request ? AI_PARTNER.loyalty : 1) && tick >= this.modeUntil) {
      this.mode = 'retreat';
      this.retreatValue = totalValue;
      this.modeUntil = tick + 4 * SIM_HZ;
    }

    // A small threat gets a detachment sized to it; only a threat that is a large share of our
    // army pulls everyone home. Otherwise an AI with many bunkers is always "defending" somewhere.
    const smallThreat = threatened !== null && threatValue > 3 && threatValue * AI_DEFEND.detachRatio < totalValue * AI_DEFEND.fullDefendShare;
    this.updateDetachment(w, main, smallThreat ? threatened : null, threatValue);
    if (this.defenders.size) {
      for (let i = main.length - 1; i >= 0; i--) if (this.defenders.has(main[i].id)) main.splice(i, 1);
    }

    if (this.mode !== 'retreat') {
      if (threatened && threatValue > 3 && !smallThreat && tick >= this.modeUntil) {
        this.mode = 'defend';
        this.modeUntil = tick + 4 * SIM_HZ;
      } else if (this.mode === 'defend' && (!threatened || threatValue <= 3 || smallThreat) && tick >= this.modeUntil) {
        this.mode = 'gather';
      }
    }

    // --- choose an attack target (weakest reachable known bunker, with hysteresis)
    const following = this.chooseTarget(w, cx, cy, myBunkers);
    const fight = this.partnerFight(w, enemies, cx, cy);

    const capped = me.supplyUsed >= me.supplyCap - 2;
    if (this.mode === 'gather' && following && main.length >= AI_DEFEND.followMin) this.mode = 'attack';
    if (this.mode === 'gather' && (main.length >= this.p.attackArmyMin || (capped && main.length >= this.p.attackArmyMin * 0.8)) && this.target) this.mode = 'attack';
    if (this.p.attackWave && !this.team.request) {
      for (const id of this.wave) if (!w.units[id].alive || w.units[id].owner !== this.player) this.wave.delete(id);
      if (this.mode !== 'attack') this.wave.clear();
      else if (!this.wave.size && this.target && tick >= this.waveFrom) {
        const t = this.target;
        const near = main.filter((u) => u.type !== UT.Howitzer).sort((a, b) => sq(a.x - t.x) + sq(a.y - t.y) - sq(b.x - t.x) - sq(b.y - t.y) || a.id - b.id);
        for (const u of near.slice(0, this.p.attackWave)) this.wave.add(u.id);
        this.lastOrderTarget = { x: -1, y: -1 };
      }
      if (this.mode === 'attack' && this.wave.size < this.p.attackWave * 0.3) {
        if (this.wave.size) this.waveFrom = tick + this.p.wavePause * SIM_HZ;
        this.wave.clear();
        this.mode = 'gather';
      }
    }
    if (this.mode === 'attack' && main.length < (following ? AI_DEFEND.followMin * 0.5 : this.p.attackArmyMin * 0.5)) this.mode = 'gather';
    if (this.mode === 'attack' && this.team.resting(w)) this.mode = 'gather';

    // --- a human partner's request goes before our own plans
    const now: Situation = {
      mode: this.mode, army: main, x: cx, y: cy, target: this.target, threatened, threat: threatValue, strength: totalValue,
      helping: this.mode === 'defend' || this.defenders.size > 0, enemies, worth: (units, x, y, r) => this.sumValue(w, units, x, y, r),
      bunkers: () => this.knownEnemyBunkers(w),
    };
    const together = this.team.request;
    const asked = this.team.plan(w, now);
    if (asked) {
      this.wave.clear();
      this.mode = asked.struct < 0 ? 'gather' : 'attack';
      if (asked.struct >= 0) this.target = { x: asked.at.x, y: asked.at.y, id: asked.struct, since: tick };
    } else if (together && !this.team.request && this.mode === 'attack') this.mode = 'gather'; // that is over: its own plans start afresh
    this.team.report(w, { ...now, mode: this.mode });

    // --- orders
    let goal: { x: number; y: number; attack: boolean };
    const waiting = this.gatherPoint(myBunkers, main.length);
    if (this.mode === 'retreat') {
      const b = nearest(myBunkers, cx, cy)!;
      goal = { x: b.x + Math.sign(MAP.size / 2 - b.x) * (b.half + 3), y: b.y + Math.sign(MAP.size / 2 - b.y) * (b.half + 3), attack: false };
    } else if (asked) {
      goal = { x: asked.x, y: asked.y, attack: true };
    } else if (this.mode === 'defend' && threatened) {
      goal = { x: threatened.x, y: threatened.y, attack: true };
    } else if (fight && !(this.mode === 'attack' && following)) {
      goal = { x: fight.x, y: fight.y, attack: true };
    } else if (this.mode === 'attack' && this.target) {
      goal = { x: this.target.x, y: this.target.y, attack: true };
    } else {
      goal = waiting;
    }
    this.manageGuns(w, army, enemies, goal, cx, cy);
    if (this.p.garrison) this.manageGarrisons(w, main, enemies, myBunkers);
    if (this.p.useStim) this.useStim(w, main, enemyValue);
    if (this.p.focusFire && this.mode !== 'retreat') this.focusFire(w, main, enemies, goal);
    this.issueArmyOrders(w, main.filter((u) => u.type !== UT.Howitzer && (!this.wave.size || this.wave.has(u.id))), goal);

    // rally new units toward the current goal (spec: rally toward the current target)
    const rally = this.wave.size ? waiting : goal;
    if (hypot(rally.x - this.lastRally.x, rally.y - this.lastRally.y) > 6 || myBunkers.length !== this.rallyBunkers) {
      this.rallyBunkers = myBunkers.length;
      w.issue({ t: 'rally', player: this.player, x: rally.x, y: rally.y });
      this.lastRally = { x: rally.x, y: rally.y };
    }

    // --- spending, builder, nuke
    this.spend(w, army, builders, myBunkers, enemies, cx, cy);
    this.manageBuilders(w, builders, myBunkers, enemies);
    const calling = builders.some((b) => b.order === Order.Nuke);
    if (calling || tick - this.lastNukeCheck >= SIM_HZ * 2) {
      this.lastNukeCheck = tick;
      this.considerNuke(w, army, enemies, builders);
    }
  }

  private useStim(w: World, main: Unit[], enemyValue: number): void {
    if (enemyValue < 8 || !w.players[this.player].level('stim')) return;
    const ids = main.filter((u) => u.target >= 0 && !u.targetIsStruct && u.hp > STIM.hpCost * 2.2 && w.canStim(u)).map((u) => u.id);
    if (ids.length >= 5) w.issue({ t: 'stim', player: this.player, units: ids });
  }

  /** Takes badly hurt soldiers out of the front row for a few seconds, so somebody healthier is shot instead. */
  private saveHurt(w: World, main: Unit[], enemies: Unit[]): void {
    const back = new Map<string, number[]>();
    for (const [id, until] of this.resting) {
      const u = w.units[id];
      if (!u.alive || u.owner !== this.player) this.resting.delete(id);
      else if (w.tick >= until) {
        this.resting.delete(id);
        if (this.lastOrderTarget.x >= 0) w.issue({ t: 'move', player: this.player, units: [id], x: this.lastOrderTarget.x, y: this.lastOrderTarget.y, attack: true });
      }
    }
    for (let i = main.length - 1; i >= 0; i--) {
      const u = main[i];
      if (this.resting.has(u.id)) {
        main.splice(i, 1);
        continue;
      }
      if (u.type === UT.Howitzer || w.tick - u.lastHitTick > SIM_HZ || u.hp > this.p.saveHurt * w.maxHp(this.player, u.type, u.elite)) continue;
      let foe: Unit | null = null;
      let d2 = sq(AI_MICRO.dangerRange);
      for (const e of enemies) {
        const d = sq(e.x - u.x) + sq(e.y - u.y);
        if (d < d2 && e.type !== UT.Builder) {
          d2 = d;
          foe = e;
        }
      }
      if (!foe) continue;
      const d = Math.sqrt(d2) || 1;
      const x = u.x + ((u.x - foe.x) / d) * AI_MICRO.stepBack;
      const y = u.y + ((u.y - foe.y) / d) * AI_MICRO.stepBack;
      // soldiers that leave together share an order
      const key = `${Math.round(x / 6)},${Math.round(y / 6)}`;
      back.set(key, [...(back.get(key) ?? []), u.id]);
      this.resting.set(u.id, w.tick + AI_MICRO.restSeconds * SIM_HZ);
      main.splice(i, 1);
    }
    for (const [key, units] of back) {
      const [x, y] = key.split(',').map((v) => Number(v) * 6);
      w.issue({ t: 'move', player: this.player, units, x, y, attack: false });
    }
  }

  /** Points the closest soldiers at the enemy that is nearest to dying, a group at a time. */
  private focusFire(w: World, main: Unit[], enemies: Unit[], goal: { x: number; y: number }): void {
    const free = main.filter((u) => u.type !== UT.Howitzer && u.target >= 0 && !u.targetIsStruct);
    // those whose enemy is dead have nothing to do
    const idle = main.filter((u) => u.type !== UT.Howitzer && atEase(u) && u.target < 0 && hypot(u.x - goal.x, u.y - goal.y) > 17).map((u) => u.id);
    if (idle.length) w.issue({ t: 'move', player: this.player, units: idle, x: goal.x, y: goal.y, attack: true });
    if (free.length < 6) return;
    const prey = enemies.filter((e) => e.type !== UT.Howitzer).map((e) => ({ e, left: e.hp })).sort((a, b) => a.left - b.left || a.e.id - b.e.id);
    const used = new Set<number>();
    let groups = 0;
    for (const { e } of prey) {
      if (groups >= AI_MICRO.focusGroups) break;
      const ids: number[] = [];
      let dealt = 0;
      for (const u of free) {
        if (used.has(u.id) || w.unitEdgeDist(u, e) > w.unitRange(u.owner, u.type, u.elite)) continue;
        ids.push(u.id);
        dealt += statsOf(u.type, u.elite).damage * statsOf(u.type, u.elite).shots;
        if (ids.length >= this.p.focusFire || dealt >= e.hp) break;
      }
      if (ids.length < 2) continue;
      groups++;
      for (const id of ids) used.add(id);
      const fresh = ids.filter((id) => !(w.units[id].forcedTarget && w.units[id].target === e.id));
      if (fresh.length) w.issue({ t: 'attack', player: this.player, units: fresh, target: e.id, isStruct: false });
    }
  }

  /** Returns whether a partner is already there. */
  private chooseTarget(w: World, cx: number, cy: number, myBunkers: Structure[]): boolean {
    const candidates = this.knownEnemyBunkers(w);
    const graceOver = w.time >= this.p.graceSeconds;
    // most-bunkers leader bonus (owner neutral)
    let leader = -1;
    let most = 0;
    for (const pl of w.players) {
      if (pl.alive && !w.allied(pl.id, this.player) && pl.bunkerCount > most) {
        most = pl.bunkerCount;
        leader = pl.id;
      }
    }
    const home = nearest(myBunkers, cx, cy)!;
    if (w.tick >= this.grudgeUntil) {
      this.grudge = w.players.map(() => w.rng.next());
      this.grudgeUntil = w.tick + 180 * SIM_HZ;
    }
    // partners do more together: lean toward what a partner's army is already near
    const helped = w.partners(this.player).length ? candidates.filter((b) => this.partnerNear(w, b)) : [];
    let best: EnemyBunker | null = null;
    let bestScore = -Infinity;
    // "Reachable": close enough to one of our bunkers. The reach grows with time, so early game is about
    // expanding and holding ground, and every base is in reach by the mid game.
    const reach = this.p.reachBase + this.p.reachPerMinute * (w.time / 60);
    for (const b of candidates) {
      if (!graceOver && w.players.some((p) => !p.isAI && w.allied(p.id, b.owner))) continue;
      let dOwn = Infinity;
      for (const m of myBunkers) dOwn = Math.min(dOwn, hypot(m.x - b.x, m.y - b.y));
      if (dOwn > reach) continue;
      const dist = hypot(b.x - cx, b.y - cy) * 0.6 + hypot(b.x - home.x, b.y - home.y) * 0.4;
      let score = (1 - b.hpFrac) * 2 + 1 / (1 + dist / 50) + this.grudge[b.owner] * 0.08;
      if (this.difficulty !== 'easy' && b.owner === leader && most >= 3) score += 0.15;
      if (helped.includes(b)) score += AI_DEFEND.joinPartner;
      if (score > bestScore) {
        bestScore = score;
        best = b;
      }
    }
    const t = this.target;
    const stillValid = t && (t.id < 0 ? candidates.some((c) => c.id === t.id) : (() => {
      const s = w.structById(t.id);
      return !!s && s.alive && w.structVisibilityFor(this.player, s) > 0;
    })());
    if (!best) {
      this.target = null;
      return false;
    }
    const hold = stillValid && w.tick - t!.since < 20 * SIM_HZ;
    if (!stillValid || (!hold && best.id !== t!.id)) {
      this.target = { x: best.x, y: best.y, id: best.id, since: w.tick };
    }
    const now = this.target!;
    return helped.some((b) => b.id === now.id);
  }

  /** Where the army waits: on our own front line, from the bunker nearest the center a stretch toward it. */
  private gatherPoint(myBunkers: Structure[], soldiers: number): { x: number; y: number; attack: boolean } {
    const c = MAP.size / 2;
    const b = nearest(myBunkers, c, c)!;
    const dx = c - b.x;
    const dy = c - b.y;
    const d = hypot(dx, dy) || 1;
    // Units are free, so a full army that has nothing to attack goes and fights for the middle: kills are the income.
    const contest = this.p.contestCenter > 0 && soldiers >= this.p.attackArmyMin;
    const reach = contest ? Math.max(0, d - this.p.contestCenter) : Math.min(d * 0.6, this.p.gatherDistance);
    return { x: b.x + (dx / d) * reach, y: b.y + (dy / d) * reach, attack: true };
  }

  /** Where a partner is fighting close to our army, or null. */
  private partnerFight(w: World, enemies: Unit[], cx: number, cy: number): { x: number; y: number } | null {
    if (!w.partners(this.player).length || !enemies.length) return null;
    let n = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || u.owner === this.player || u.target < 0 || u.targetIsStruct || u.type === UT.Builder || !w.allied(u.owner, this.player)) continue;
      const foe = w.units[u.target];
      if (hypot(u.x - cx, u.y - cy) > AI_DEFEND.fightRange || !w.fog.isVisible(this.player, foe.x, foe.y)) continue;
      n++;
      x += foe.x;
      y += foe.y;
    }
    if (n < AI_DEFEND.fightMin) return null;
    x /= n;
    y /= n;
    // A human is followed anywhere. Two computer players would drag each other into an enemy base, one fight at a time.
    if (w.partners(this.player).some((p) => !p.isAI)) return { x, y };
    let ours = Infinity;
    let theirs = Infinity;
    for (const s of w.structures) if (s.alive && s.type === ST.Bunker && w.allied(s.owner, this.player)) ours = Math.min(ours, hypot(s.x - x, s.y - y));
    for (const b of this.knownEnemyBunkers(w)) theirs = Math.min(theirs, hypot(b.x - x, b.y - y));
    return ours < theirs ? { x, y } : null;
  }

  /** Keeps every bunker full: the closest free soldiers go inside. */
  private manageGarrisons(w: World, main: Unit[], enemies: Unit[], myBunkers: Structure[]): void {
    for (const b of myBunkers) {
      if (!b.built) continue;
      const room = w.garrisonCapacity(this.player) - w.garrisonOf(b).length;
      if (room <= 0 || this.sumValue(w, enemies, b.x, b.y, AI_RADIUS.threat) < 1) continue;
      const near = main.filter((u) => u.type !== UT.Howitzer && u.order !== Order.Garrison && hypot(u.x - b.x, u.y - b.y) < AI_RADIUS.builder);
      near.sort((p, q) => sq(p.x - b.x) + sq(p.y - b.y) - sq(q.x - b.x) - sq(q.y - b.y) || p.id - q.id);
      const ids = near.slice(0, room).map((u) => u.id);
      if (ids.length) w.issue({ t: 'garrison', player: this.player, units: ids, bunker: b.id });
    }
  }

  /** Whether a partner has a real force at this bunker. */
  private partnerNear(w: World, b: EnemyBunker): boolean {
    let n = 0;
    const r2 = sq(AI_RADIUS.enemies);
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && u.owner !== this.player && u.type !== UT.Builder && w.allied(u.owner, this.player) && sq(u.x - b.x) + sq(u.y - b.y) < r2) n++;
    }
    return n >= AI_DEFEND.joinMin;
  }

  /** Keeps a detachment on a threatened bunker: nearest units until their value covers the threat. */
  private updateDetachment(w: World, main: Unit[], site: Structure | null, threatValue: number): void {
    for (const id of this.defenders) {
      const u = w.units[id];
      if (!u.alive || u.owner !== this.player) this.defenders.delete(id);
    }
    if (!site) {
      if (this.defenders.size) {
        // release: send them back toward the main army's goal on the next order pass
        this.defenders.clear();
        this.lastOrderTick = -9999;
        this.lastOrderTarget = { x: -1, y: -1 };
      }
      this.defendSite = -1;
      return;
    }
    let have = 0;
    for (const id of this.defenders) have += this.value(w, w.units[id]);
    const need = threatValue * AI_DEFEND.detachRatio;
    const added: number[] = [];
    if (have < need) {
      const pool = main.filter((u) => !this.defenders.has(u.id));
      pool.sort((a, b) => sq(a.x - site.x) + sq(a.y - site.y) - (sq(b.x - site.x) + sq(b.y - site.y)));
      for (const u of pool) {
        if (have >= need) break;
        this.defenders.add(u.id);
        added.push(u.id);
        have += this.value(w, u);
      }
    }
    const siteChanged = site.id !== this.defendSite;
    if (siteChanged || added.length || w.tick - this.lastDefendOrder > 6 * SIM_HZ) {
      const ids = siteChanged
        ? [...this.defenders]
        : added.concat([...this.defenders].filter((id) => {
          const u = w.units[id];
          return atEase(u) && hypot(u.x - site.x, u.y - site.y) > 10 && !added.includes(id);
        }));
      if (ids.length) w.issue({ t: 'move', player: this.player, units: ids, x: site.x, y: site.y, attack: true });
      this.lastDefendOrder = w.tick;
      this.defendSite = site.id;
    }
  }

  /**
   * On a push the guns take turns packing up and moving forward, so two dug-in gun lines cannot trade shells forever.
   * Every gun gets its own slot in a shared cycle, which keeps most of them firing while a few move.
   */
  private siegeAdvancing(w: World, u: Unit): boolean {
    const cycle = SIEGE.aiAdvanceEvery * SIM_HZ;
    const minutes = w.tick / SIM_HZ / 60;
    const late = Math.min(1, Math.max(0, (minutes - SIEGE.aiAdvanceMoreFrom) / (SIEGE.aiAdvanceMoreTo - SIEGE.aiAdvanceMoreFrom)));
    const early = SIEGE.aiAdvanceSeconds / SIEGE.aiAdvanceEvery;
    const share = early + (SIEGE.aiAdvanceMaxShare - early) * late;
    return (w.tick + u.id * 0.618 * cycle) % cycle < share * cycle;
  }

  /**
   * Howitzers do not run with the soldiers. They follow the army, dig in as soon as a building is in range,
   * and stay on it until it falls, because that is what the gun is for.
   */
  private manageGuns(w: World, army: Unit[], enemies: Unit[], goal: { x: number; y: number; attack: boolean }, cx: number, cy: number): void {
    const reach = w.siegeRange(true) * SIEGE.aiDeployRange;
    const min = SIEGE.deployed.minRange + 1;
    const deploy: number[] = [];
    for (const u of army) {
      if (u.type !== UT.Howitzer) continue;
      if (goal.attack) {
        // the building it shoots now, or else the closest one in range; bunkers before anything else
        let prey: Structure | null = null;
        let score = Infinity;
        for (const s of w.structures) {
          if (!s.alive || w.allied(s.owner, this.player) || w.structVisibilityFor(this.player, s) !== 1) continue;
          const d = w.distToStruct(s, u.x, u.y) - u.radius;
          if (d < min || d > reach) continue;
          const v = d + (s.type === ST.Bunker ? 0 : 100) - (u.targetIsStruct && u.target === s.id ? 50 : 0);
          if (v < score) {
            score = v;
            prey = s;
          }
        }
        if (prey) {
          if (u.siegeGoal !== 1) deploy.push(u.id);
          else if (u.siege >= 1 && !(u.forcedTarget && u.targetIsStruct && u.target === prey.id)) {
            w.issue({ t: 'attack', player: this.player, units: [u.id], target: prey.id, isStruct: true });
          }
          continue;
        }
        let near = Infinity;
        for (const e of enemies) near = Math.min(near, w.unitEdgeDist(u, e));
        const advancing = this.mode === 'attack' && this.siegeAdvancing(w, u);
        if (near >= min && near <= reach && !advancing) {
          if (u.siegeGoal !== 1) deploy.push(u.id);
          continue;
        }
        if (u.siegeGoal === 1 && w.tick - u.lastTargetTick < SIEGE.aiIdleSeconds * SIM_HZ && !advancing) continue;
      }
      // on the move: stop with the target just inside range, and never lead the army
      const t = this.mode === 'attack' && this.target ? this.target : null;
      let { x, y } = goal;
      if (t) {
        const d = hypot(u.x - t.x, u.y - t.y) || 1;
        const stop = Math.min(d, reach * 0.9);
        x = t.x + ((u.x - t.x) / d) * stop;
        y = t.y + ((u.y - t.y) / d) * stop;
        if (d + 6 < hypot(cx - t.x, cy - t.y)) continue;
      }
      if (hypot(u.x - x, u.y - y) < 8 || w.tick - (this.gunOrders.get(u.id) ?? -9999) < 4 * SIM_HZ) continue;
      this.gunOrders.set(u.id, w.tick);
      w.issue({ t: 'move', player: this.player, units: [u.id], x, y, attack: false });
    }
    if (deploy.length) w.issue({ t: 'deploy', player: this.player, units: deploy, on: true });
  }

  private issueArmyOrders(w: World, main: Unit[], goal: { x: number; y: number; attack: boolean }): void {
    const changed = hypot(goal.x - this.lastOrderTarget.x, goal.y - this.lastOrderTarget.y) > 4;
    const periodic = w.tick - this.lastOrderTick > 8 * SIM_HZ;
    let ids: number[];
    if (changed || !goal.attack) {
      // a new destination (or a retreat) goes to everyone
      ids = main.map((u) => u.id);
    } else if (periodic) {
      // otherwise only nudge idle units that are far from the goal, so ongoing fights are not interrupted
      ids = main.filter((u) => atEase(u) && hypot(u.x - goal.x, u.y - goal.y) > 17).map((u) => u.id);
    } else {
      return;
    }
    if (!changed && !periodic) return;
    if (ids.length) w.issue({ t: 'move', player: this.player, units: ids, x: goal.x, y: goal.y, attack: goal.attack });
    this.lastOrderTick = w.tick;
    this.lastOrderTarget = { x: goal.x, y: goal.y };
  }

  // ------------------------------------------------------------------ economy

  private spend(w: World, army: Unit[], builders: Unit[], myBunkers: Structure[], enemies: Unit[], cx: number, cy: number): void {
    const me = w.players[this.player];
    this.upgradeBudget += (me.stats.mineralsEarned - this.earnedSeen) * this.p.upgradeShare;
    const minutes = (w.tick - this.lastSpend) / SIM_HZ / 60;
    if (minutes > 0) this.income += ((me.stats.mineralsEarned - this.earnedSeen) / minutes - this.income) * Math.min(1, minutes);
    this.lastSpend = w.tick;
    this.earnedSeen = me.stats.mineralsEarned;

    const builder = builders.find((b) => b.order === Order.Idle || b.order === Order.Move || b.order === Order.Repair);
    const busy = builders.some((b) => b.order === Order.Build);
    // down to the last bunker: nothing matters more than a second one
    if (myBunkers.length < 2 && this.goal?.kind !== 'bunker') this.goal = null;
    if (!this.goal || w.tick >= this.goal.until) this.goal = this.pickGoal(w, army, myBunkers);
    const cost = this.goalCost(this.goal.kind);
    if (w.tick < this.spendFrom) return;
    const had = me.minerals;
    if (me.minerals >= cost) {
      const done = this.pursue(w, this.goal.kind, builder && !busy ? builder : undefined, army, myBunkers, enemies, cx, cy);
      if (done === 'done' || done === 'impossible') this.goal = null;
    }

    this.sharePartner(w, myBunkers, cost);
    const wait = () => {
      if (me.minerals < had) this.spendFrom = w.tick + this.p.spendDelay * SIM_HZ;
    };
    wait();

    // upgrades come out of their own share, or out of whatever is left over beyond the goal
    const types = new Set<UnitType>(army.map((u) => u.type));
    const pool: Array<{ id: string; cost: number; weight: number }> = [];
    for (const def of UPGRADES) {
      const c = w.upgradeCostFor(this.player, def.id);
      if (c < 0 || (def.needs && !def.needs.some((t) => types.has(t))) || w.upgradeBlocked(this.player, def.id)) continue;
      pool.push({ id: def.id, cost: c, weight: c * UPGRADE_WEIGHT[def.id] });
    }
    if (!pool.length) return;
    const pick = this.difficulty === 'easy'
      ? pool[Math.floor(w.rng.next() * pool.length)]
      : pool.reduce((a, b) => (b.weight < a.weight ? b : a));
    if (me.minerals >= pick.cost && (this.upgradeBudget >= pick.cost || me.minerals - pick.cost >= cost)) {
      if (w.issueUpgrade(this.player, pick.id)) this.upgradeBudget = Math.max(0, this.upgradeBudget - pick.cost);
      wait();
    }
  }

  /** Helps a partner who is down to its last bunker, and shares a little when far ahead of it. */
  private sharePartner(w: World, myBunkers: Structure[], saving: number): void {
    if (w.time < TRADE.opensAt || myBunkers.length < 2) return;
    const me = w.players[this.player];
    const partner = w.partners(this.player).filter((p) => p.alive).sort((a, b) => a.bunkerCount - b.bunkerCount || a.id - b.id)[0];
    if (!partner || me.minerals < TRADE.step) return;
    if (partner.stats.bunkersBuilt !== this.rescues.built) this.rescues = { given: 0, built: partner.stats.bunkersBuilt };
    const since = (w.tick - this.lastGift) / SIM_HZ;
    const rescue = partner.bunkerCount < 2 && this.rescues.given < AI_SHARE.maxRescue && since >= AI_SHARE.every;
    const rich = myBunkers.length >= partner.bunkerCount + AI_SHARE.richLead && since >= AI_SHARE.richEvery;
    const spare = me.minerals >= saving + TRADE.step && myBunkers.length >= partner.bunkerCount && since >= AI_SHARE.every;
    if (!rescue && !rich && !spare) return;
    if (rescue) this.rescues.given++;
    this.lastGift = w.tick;
    w.issue({ t: 'give', player: this.player, to: partner.id, amount: TRADE.step });
  }

  private goalCost(kind: Goal): number {
    switch (kind) {
      case 'bunker': return STRUCT_STATS[ST.Bunker].cost;
      case 'depot': return STRUCT_STATS[ST.Depot].cost;
      case 'depotUp': return STRUCT_ORDERS.depot.cost;
      case 'elite': return STRUCT_ORDERS.elite.cost;
      case 'howitzer': return STRUCT_STATS[ST.GunSite].cost;
      case 'nuke': return NUKE.cost;
      case 'sensor': return STRUCT_STATS[ST.Sensor].cost;
      case 'shield': return STRUCT_STATS[ST.Shield].cost;
    }
  }

  /** Next thing to save for: a second bunker first, then a pick weighted by the player's style and by how soon it is affordable. */
  private pickGoal(w: World, army: Unit[], myBunkers: Structure[]): { kind: Goal; until: number } {
    const until = w.tick + AI_SPEND.goalSeconds * SIM_HZ;
    this.style ??= AI_STYLES[Math.floor(w.rng.next() * AI_STYLES.length)];
    if (myBunkers.length < 2) return { kind: 'bunker', until };
    const style = this.style;
    const me = w.players[this.player];
    const mine = w.structures.filter((s) => s.alive && s.owner === this.player);
    const depots = mine.filter((s) => s.type === ST.Depot);
    const capped = me.supplyUsed >= me.supplyCap - 2 && me.supplyCap < SUPPLY.max;
    const guns = w.howitzerCount(this.player);
    const wantsGuns = this.p.useHowitzers && myBunkers.some((b) => b.elite) && guns < AI_SPEND.maxHowitzers;
    const options: Array<[Goal, number]> = [];
    if (myBunkers.length < this.p.maxBunkers) options.push(['bunker', style.bunker]);
    if (capped && depots.length < myBunkers.length * 2) options.push(['depot', 4]);
    if (depots.some((d) => d.built && !d.upgraded) && (capped || (wantsGuns && guns >= w.howitzerLimit(this.player)))) options.push(['depotUp', 2.5]);
    if (myBunkers.some((b) => !w.structOrderError(b, 'elite'))) options.push(['elite', style.elite]);
    if (wantsGuns && guns < w.howitzerLimit(this.player)) options.push(['howitzer', style.howitzer]);
    if (this.p.buyNukes && !w.buyNukeError(this.player) && army.length > 30 && myBunkers.length >= AI_SPEND.nukeFromBunkers) options.push(['nuke', style.nuke]);
    if (this.p.useTowers) {
      if (!mine.some((s) => s.type === ST.Sensor)) options.push(['sensor', 0.7]);
      if (!mine.some((s) => s.type === ST.Shield)) options.push(['shield', 1.2]);
    }
    const saved = Math.max(1, this.income * (1 - this.p.upgradeShare));
    for (const o of options) {
      const wait = Math.max(0, this.goalCost(o[0]) - me.minerals) / saved;
      o[1] /= 1 + wait / AI_SPEND.patienceMinutes;
    }
    let roll = w.rng.next() * options.reduce((a, o) => a + o[1], 0);
    for (const [kind, weight] of options) {
      roll -= weight;
      if (roll <= 0) return { kind, until };
    }
    return { kind: 'bunker', until };
  }

  /** Spends on the goal. 'wait' means try again later, 'impossible' means pick something else. */
  private pursue(
    w: World, kind: Goal, builder: Unit | undefined, army: Unit[], myBunkers: Structure[], enemies: Unit[], cx: number, cy: number,
  ): 'done' | 'wait' | 'impossible' {
    if (kind === 'nuke') return w.issueBuyNuke(this.player) ? 'done' : 'impossible';
    if (kind === 'elite') {
      const best = myBunkers.filter((b) => !w.structOrderError(b, 'elite')).sort((a, b) => b.ring - a.ring || b.hp - a.hp)[0];
      return best && w.issueStructOrder(this.player, best.id, 'elite') ? 'done' : 'impossible';
    }
    if (kind === 'depotUp') {
      const d = w.structures.find((s) => s.owner === this.player && s.alive && s.type === ST.Depot && !w.structOrderError(s, 'depot'));
      return d && w.issueStructOrder(this.player, d.id, 'depot') ? 'done' : 'impossible';
    }
    if (!builder) return 'wait';
    const type: StructType = kind === 'bunker' ? ST.Bunker : kind === 'depot' ? ST.Depot : kind === 'howitzer' ? ST.GunSite
      : kind === 'sensor' ? ST.Sensor : ST.Shield;
    if (w.requirementError(this.player, type)) return 'impossible';
    const site = kind === 'bunker'
      ? this.findBunkerSite(w, army, myBunkers, enemies, cx, cy)
      : this.findSite(w, type, myBunkers, enemies);
    // nowhere safe for a bunker yet: keep the money for a while, then pick another goal
    if (!site) return kind === 'bunker' && myBunkers.length < 2 ? 'wait' : 'impossible';
    return w.issueBuild(this.player, builder.id, type, site[0], site[1]) ? 'done' : 'impossible';
  }

  /** Innermost ring with a free, explored, safe spot near what the AI already holds. */
  private findBunkerSite(w: World, army: Unit[], myBunkers: Structure[], enemies: Unit[], cx: number, cy: number): [number, number] | null {
    const armyValue = army.reduce((a, u) => a + this.value(w, u), 0);
    // army needed to "hold" each ring
    const need = [0, 8, 18, 28];
    let maxRing = 3;
    if (this.difficulty === 'easy' && w.time < 600) maxRing = 1;
    for (let ring = maxRing; ring >= 0; ring--) {
      if (army.length < need[ring]) continue;
      const site = this.searchSites(w, ST.Bunker, myBunkers, enemies, ring, cx, cy, armyValue);
      if (site) return site;
    }
    return null;
  }

  private findSite(w: World, type: StructType, myBunkers: Structure[], enemies: Unit[]): [number, number] | null {
    if (type !== ST.Depot) {
      // next to the most forward bunker
      const fwd = nearest(myBunkers, MAP.size / 2, MAP.size / 2)!;
      return this.searchSites(w, type, [fwd], enemies, -1, fwd.x, fwd.y, Infinity, 16);
    }
    const homeB = nearest(myBunkers, this.home[0], this.home[1])!;
    return this.searchSites(w, type, myBunkers, enemies, -1, homeB.x, homeB.y, Infinity, 20);
  }

  private searchSites(
    w: World, type: StructType, anchors: Structure[], enemies: Unit[], ring: number, cx: number, cy: number,
    armyValue: number, maxAnchorDist = 60,
  ): [number, number] | null {
    let best: [number, number] | null = null;
    let bestScore = Infinity;
    // bunkers go in the middle of a tile, everything else on a finer grid
    const step = type === ST.Bunker ? TILE : 4;
    const first = type === ST.Bunker ? TILE / 2 : 6;
    for (let y = first; y < MAP.size; y += step) {
      for (let x = first; x < MAP.size; x += step) {
        if (ring >= 0 && ringAt(x, y) !== ring) continue;
        const [sx, sy] = World.snap(type, x, y);
        let dAnchor = Infinity;
        for (const a of anchors) dAnchor = Math.min(dAnchor, hypot(a.x - sx, a.y - sy));
        if (dAnchor > maxAnchorDist) continue;
        if (!w.fog.isExplored(this.player, sx, sy)) continue;
        // must be safe: no visible enemy army stronger than half of ours nearby, no visible enemy building close
        const threat = this.sumValue(w, enemies, sx, sy, AI_RADIUS.site);
        if (threat > armyValue * 0.5 + 2) continue;
        let enemyBuildingNear = false;
        for (const s of w.structures) {
          if (s.alive && !w.allied(s.owner, this.player) && w.structVisibilityFor(this.player, s) > 0 && hypot(s.x - sx, s.y - sy) < 22) {
            enemyBuildingNear = true;
            break;
          }
        }
        if (enemyBuildingNear) continue;
        const score = hypot(sx - cx, sy - cy) * 0.6 + dAnchor * 0.4 + hypot(sx - this.home[0], sy - this.home[1]) * 0.15;
        if (score >= bestScore) continue;
        if (w.placementError(this.player, type, sx, sy)) continue;
        bestScore = score;
        best = [sx, sy];
      }
    }
    return best;
  }

  private manageBuilders(w: World, builders: Unit[], myBunkers: Structure[], enemies: Unit[]): void {
    for (const b of builders) {
      if (b.order === Order.Build || b.order === Order.Nuke) continue;
      // flee from nearby enemies toward the safest bunker
      const danger = this.sumValue(w, enemies, b.x, b.y, AI_RADIUS.builder);
      if (danger > 2) {
        const safe = myBunkers.reduce((best, s) => {
          const v = this.sumValue(w, enemies, s.x, s.y, AI_RADIUS.threat);
          return !best || v < best.v ? { s, v } : best;
        }, null as { s: Structure; v: number } | null);
        if (safe && hypot(safe.s.x - b.x, safe.s.y - b.y) > 8) {
          w.issue({ t: 'move', player: this.player, units: [b.id], x: safe.s.x + safe.s.half + 2, y: safe.s.y, attack: false });
        }
        continue;
      }
      if (b.order === Order.Repair) continue;
      // repair the most damaged safe structure, our own first, then those of a person on the team
      const worstOf = (whose: (owner: number) => boolean): Structure | null => {
        let worst: Structure | null = null;
        for (const s of w.structures) {
          if (!s.alive || !whose(s.owner) || !w.mayRepair(this.player, s) || (s.built && s.hp > s.maxHp * 0.8)) continue;
          if (this.sumValue(w, enemies, s.x, s.y, AI_RADIUS.builder) > 1) continue;
          if (!worst || s.hp / s.maxHp < worst.hp / worst.maxHp) worst = s;
        }
        return worst;
      };
      const worst = worstOf((owner) => owner === this.player) ?? worstOf((owner) => owner !== this.player && !w.players[owner].isAI);
      if (worst) {
        w.issueRepair(this.player, b.id, worst.id);
        continue;
      }
      // otherwise wait next to the bunker nearest home
      const homeB = nearest(myBunkers, this.home[0], this.home[1])!;
      if (b.order === Order.Idle && hypot(homeB.x - b.x, homeB.y - b.y) > homeB.half + 6) {
        w.issue({
          t: 'move', player: this.player, units: [b.id],
          x: homeB.x + Math.sign(MAP.size / 2 - homeB.x) * (homeB.half + 2), y: homeB.y, attack: false,
        });
      }
    }
  }

  // ------------------------------------------------------------------ crystals

  private manageGrabbers(w: World, army: Unit[], enemies: Unit[]): void {
    // release grabbers that died, finished, or whose crystal is gone
    const open = new Map(w.crystals.map((c) => [c.id, c]));
    for (const [uid, cid] of this.grabbers) {
      const u = w.units[uid];
      const c = open.get(cid);
      if (!u.alive || u.owner !== this.player || atEase(u) || !c) this.grabbers.delete(uid);
    }
    if (this.grabbers.size >= this.p.crystalGrabbers) return;
    const taken = new Set(this.grabbers.values());
    // Only crystals in sight count. Pairs are assigned nearest first, so list order does not decide who gets fed.
    const pairs: Array<{ c: Crystal; u: Unit; d: number }> = [];
    for (const c of w.crystals) {
      if (taken.has(c.id) || !w.fog.isVisible(this.player, c.x, c.y)) continue;
      if (this.sumValue(w, enemies, c.x, c.y, AI_RADIUS.crystal) > 2) continue;
      // nearest idle (or gathering) unit, preferring fast Raiders
      for (const u of army) {
        if (this.grabbers.has(u.id) || u.type === UT.Howitzer) continue;
        if (!atEase(u) && !(u.order === Order.AttackMove && u.target < 0 && this.mode === 'gather')) continue;
        const d = hypot(u.x - c.x, u.y - c.y) / (u.type === UT.Raider ? 1.25 : 1);
        if (d < 60) pairs.push({ c, u, d });
      }
    }
    pairs.sort((p, q) => p.d - q.d || p.c.id - q.c.id || p.u.id - q.u.id);
    for (const pr of pairs) {
      if (this.grabbers.size >= this.p.crystalGrabbers) break;
      if (taken.has(pr.c.id) || this.grabbers.has(pr.u.id)) continue;
      const c = pr.c;
      this.grabbers.set(pr.u.id, c.id);
      taken.add(c.id);
      w.issue({ t: 'move', player: this.player, units: [pr.u.id], x: c.x, y: c.y, attack: false });
    }
  }

  // ------------------------------------------------------------------ nuke

  private considerNuke(w: World, army: Unit[], enemies: Unit[], builders: Unit[]): void {
    if (w.players[this.player].nukes <= 0 || !builders.length) return;
    const inTrouble = w.structures.some((s) => s.alive && s.owner === this.player && s.type === ST.Bunker && s.hp < s.maxHp * 0.6 && w.tick - s.lastHitTick < 5 * SIM_HZ);
    if (w.time < this.p.nukeFrom && !inTrouble) return;
    const R = NUKE.radius;
    const share = (d: number) => NUKE.falloff.find(([k]) => d <= R * k)?.[1] ?? 0;
    const worth = (units: Unit[], x: number, y: number, ahead = 0) => {
      let v = 0;
      for (const u of units) {
        let d = hypot(u.x - x, u.y - y);
        if (ahead) d = Math.min(d, hypot(u.x + u.vx * ahead - x, u.y + u.vy * ahead - y));
        const k = share(d);
        if (k) v += this.value(w, u) * Math.min(1, (NUKE.damage * k) / u.hp);
      }
      return v;
    };
    const friends = [{ units: army, count: AI_NUKE.own }];
    for (const p of w.partners(this.player)) {
      friends.push({ units: w.units.filter((u) => u.alive && u.owner === p.id && u.inside < 0), count: p.isAI ? AI_NUKE.own : AI_NUKE.person });
    }
    const score = (x: number, y: number): number => {
      for (const s of w.structures) if (s.alive && w.allied(s.owner, this.player) && share(w.distToStruct(s, x, y)) > 0) return -1;
      let v = worth(enemies, x, y);
      for (const f of friends) v -= f.count * worth(f.units, x, y, AI_NUKE.ahead);
      for (const s of w.structures) {
        if (!s.alive || w.allied(s.owner, this.player) || s.type !== ST.Bunker || w.structVisibilityFor(this.player, s) !== 1) continue;
        // a bunker the blast would finish is worth it by itself
        if (s.hp <= NUKE.structDamage * share(w.distToStruct(s, x, y)) * 0.95) v += this.p.nukeMinValue * 1.5;
      }
      return v;
    };
    const caller = builders.find((b) => b.order === Order.Nuke);
    if (caller) {
      // on the way: call it off if the target has moved on
      if (score(caller.anchorX, caller.anchorY) < this.p.nukeMinValue * 0.6) w.issue({ t: 'stop', player: this.player, units: [caller.id] });
      return;
    }
    let best: { x: number; y: number; score: number } | null = null;
    const consider = (x: number, y: number) => {
      if (!builders.some((b) => hypot(b.x - x, b.y - y) < NUKE.castRange + 60)) return;
      const v = score(x, y);
      if (!best || v > best.score) best = { x, y, score: v };
    };
    // sample enemy positions as clump centers
    const stride = Math.max(1, Math.floor(enemies.length / 30));
    for (let i = 0; i < enemies.length; i += stride) consider(enemies[i].x, enemies[i].y);
    for (const s of w.structures) if (s.alive && !w.allied(s.owner, this.player) && s.type === ST.Bunker && s.hp < NUKE.structDamage) consider(s.x, s.y);
    const b = best as { x: number; y: number; score: number } | null;
    // in line behind the other orders of this decision, or a builder told to run from the enemy would run and forget the nuke
    if (b && b.score >= this.p.nukeMinValue) w.issue({ t: 'nuke', player: this.player, x: b.x, y: b.y });
  }
}

function nearest<T extends { x: number; y: number }>(list: T[], x: number, y: number): T | null {
  let best: T | null = null;
  let bd = Infinity;
  for (const s of list) {
    const d = sq(s.x - x) + sq(s.y - y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
