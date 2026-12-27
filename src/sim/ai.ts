import {
  AI, AI_DEFEND, AI_FIGHT, AI_GUNS, AI_MICRO, AI_NUKE, AI_PARTNER, AI_PREY, AI_PUSH, AI_RADIUS, AI_SCOUT, AI_SHARE, AI_SPEND, AI_STYLES, AI_TURRET, AI_UPGRADES,
  BUILD, MAP, NUKE, RAIDER_CHARGE, SIEGE, SIM_HZ, ST, STIM, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TILE, TRADE, TURRET, UPGRADES, UT, statsOf,
  type AIParams, type AIStyle, type Difficulty, type StructType, type UnitType,
} from '../config';
import { Order, type Crystal, type Player, type Structure, type Unit } from './entities';
import { cos, hypot, sin, sq } from './exact';
import { ringAt, tileIndex } from './map';
import { attackOf, Teamwork, type Situation } from './partner';
import { Scout } from './scout';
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
const atEase = (u: Unit) => u.order === Order.Idle || u.order === Order.Return || u.order === Order.Follow;

/** Rough fighting value of a unit (square root of damage per second times health), where a basic Trooper is 1. */
function rawValue(type: UnitType, elite: boolean, weapons: number, armor: number): number {
  const st = statsOf(type, elite);
  if (st.damage <= 0) return 0;
  const perSecond = ((st.damage + weapons) * st.shots) / st.cooldown;
  return Math.sqrt(perSecond * st.hp * (1 + armor / 30));
}
const TROOPER_VALUE = rawValue(UT.Trooper, false, 0, 0);

/** The level this computer plays at when `chosen` is that of the enemies: a human's partner plays better than they do. */
export function levelFor(w: World, player: number, chosen: Difficulty): Difficulty {
  const helpsHuman = w.partners(player).some((p) => !p.isAI);
  return helpsHuman ? AI_PARTNER.level[chosen] : chosen;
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
  /** Lost a fight, and has not recovered from it yet. */
  private beaten = false;
  private lastOrderTick = -9999;
  private lastOrderTarget = { x: -1, y: -1 };
  private lastOrderAttack = true;
  /** The bunker we would run to. */
  private haven = -1;
  /** Soldiers lost and killed at the last few decisions, oldest first. */
  private toll: Array<{ tick: number; losses: number; teamLosses: number; kills: number; teamKills: number }> = [];
  /** Where the army meets before the current attack, and until when it waits there. */
  private meet: { id: number; x: number; y: number; until: number } | null = null;
  private grabbers = new Map<number, number>(); // unit id -> crystal id
  private lastRally = { x: -1, y: -1 };
  private lastNukeCheck = 0;
  /** The game second from which it uses the nuke it starts with. Drawn once per match. */
  private nukeFrom = -1;
  private rallyBunkers = 0;
  private goal: { kind: Goal; until: number } | null = null;
  /** Money set aside for upgrades out of everything earned so far. */
  private upgradeBudget = 0;
  private earnedSeen = 0;
  /** Smoothed minerals per minute. */
  private income = 100;
  private lastSpend = 0;
  private style: AIStyle | null = null;
  /** It has had everything its style wants first. */
  private opened = false;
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
  private readonly scout = new Scout();
  /** How strong its team is, compared with the soldiers it expects at the target. */
  private odds = 0;
  /** Its target belongs to a team that is nearly out. */
  private finishing = false;
  /** The bunker it last told its computer partner about, or -1, and when it says so again. */
  private calledFor = -1;
  private nextCall = 0;
  /** What its last nuke had to be worth. */
  private nukeLeast = 0;
  /** The builder who comes along on a push with a nuke, or -1. */
  private bomber = -1;
  /** Everybody shoots at the bunker until this tick, whatever the enemies there do. */
  private stormUntil = 0;
  /** The enemy bunker a computer partner is on its way to, or 0. */
  private pairTarget = 0;
  /** When it stops waiting for that partner and for its answer, and whether that partner could come. */
  private mateBy = 0;
  private answerBy = 0;
  private mateReady = false;
  /** How strong it is without its partner, compared with the soldiers it expects at the target. */
  private alone = 0;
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
    const { alive, commander } = w.players[this.player];
    if (!alive || commander !== this.player || w.winner >= 0 || (!this.team.listen(w) && w.tick < this.nextThink)) return;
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

    // Both sides where the fight is, or else around the biggest group. Partners fight on our side.
    const engaged = main.filter((u) => (u.target >= 0 && !u.targetIsStruct) || w.tick - u.lastHitTick < SIM_HZ * 1.5);
    const [cx, cy] = armyCenter(engaged.length >= Math.max(4, main.length * AI_FIGHT.contactShare) ? engaged : main, myBunkers[0]);
    const friends = this.partnerSoldiers(w);
    const totalValue = main.reduce((a, u) => a + this.value(w, u), 0);
    const help = this.sumValue(w, friends, cx, cy, AI_RADIUS.army);
    const onPush = this.p.plansAttacks && this.mode === 'attack' && this.target !== null;
    const around = AI_RADIUS.army * (onPush ? AI_PUSH.view : 1);
    const ours = this.sumValue(w, main, cx, cy, around) + (onPush ? this.sumValue(w, friends, cx, cy, around) : help);
    const theirs = this.enemyForce(w, enemies, cx, cy, AI_RADIUS.enemies);
    const fill = me.supplyUsed / Math.max(1, me.supplyCap);

    // --- defend: a bunker under attack with real enemies next to it
    let threatened: Structure | null = null;
    let threatValue = 0;
    // a partner's bunker counts too, a little less than our own
    const partners = w.partners(this.player);
    const guarded = partners.length ? myBunkers.concat(w.structures.filter((s) => s.alive && s.type === ST.Bunker && partners.some((p) => p.id === s.owner))) : myBunkers;
    for (const b of guarded) {
      if (w.tick - b.lastHitTick > SIM_HZ * (3 + this.p.reactionDelay)) continue;
      const v = this.sumValue(w, enemies, b.x, b.y, AI_RADIUS.threat) * (b.owner === this.player ? 1 : AI_DEFEND.partnerShare);
      const mates = this.p.plansAttacks && b.owner !== this.player && w.players[b.owner].isAI;
      if (mates && b.hp > b.maxHp * AI_PUSH.homeHp && v < this.sumValue(w, friends, b.x, b.y, AI_PUSH.alone)) continue; // that partner does it alone
      if (v > threatValue) {
        threatValue = v;
        threatened = b;
      }
    }

    const tick = w.tick;
    const careless = this.careless(w);
    // Where to collect, and where to run to
    const haven = this.havenPoint(w, guarded, friends, enemies, cx, cy);
    if (this.mode === 'retreat') this.beaten = true;
    else if (fill >= this.p.attackFill * AI_FIGHT.recover) this.beaten = false;
    const waiting = this.beaten ? haven : this.gatherPoint(w, myBunkers, main, friends, enemies, fill, haven);

    if (this.team.recalled(w)) {
      this.mode = 'retreat';
      this.retreatValue = totalValue;
      this.modeUntil = tick + AI_PARTNER.pullBack * SIM_HZ;
    }
    // --- a lost fight is left early, while there is still an army to save
    const losing = this.losing(w, main.length, help > 0, onPush && ours > theirs ? AI_PUSH.bold : 1);
    if (this.mode === 'retreat') {
      if (tick >= this.modeUntil && (theirs === 0 || ours >= theirs * AI_FIGHT.returnRatio || totalValue >= this.retreatValue * 1.2)) this.mode = 'gather';
    } else if (tick >= Math.max(this.modeUntil, this.stormUntil) &&
      ((theirs > 4 && ours < theirs * this.p.retreatRatio * (this.team.request ? AI_PARTNER.loyalty : 1)) || (losing && !this.team.request))) {
      this.mode = 'retreat';
      this.retreatValue = totalValue;
      this.modeUntil = tick + 4 * SIM_HZ;
    }

    // A small threat gets a detachment sized to it; only a threat that is a large share of our
    // army pulls everyone home. Otherwise an AI with many bunkers is always "defending" somewhere.
    // On a push even a bigger one does not turn the army around: who is still at home goes.
    const minor = threatened !== null && threatened.hp > threatened.maxHp * AI_PUSH.homeHp && myBunkers.length > 1 &&
      threatValue < totalValue * (this.finishing ? AI_PREY.finishTurn : AI_PUSH.turnBack);
    const goesOn = onPush && this.mode === 'attack' && threatened !== null && threatValue > 3 && (tick < this.stormUntil || minor);
    const smallThreat = goesOn || (threatened !== null && threatValue > 3 && threatValue * AI_DEFEND.detachRatio < totalValue * AI_DEFEND.fullDefendShare);
    const free = goesOn ? main.filter((u) => sq(u.x - cx) + sq(u.y - cy) >= sq(AI_RADIUS.army * AI_PUSH.atFront)) : main;
    // close to where the partner asked for help, that is up to the whole army (Teamwork.plan)
    const covered = threatened !== null && threatened.owner !== this.player && this.team.guards(threatened);
    this.updateDetachment(w, free, smallThreat && !careless && !covered ? threatened : null, threatValue);
    if (this.defenders.size) {
      for (let i = main.length - 1; i >= 0; i--) if (this.defenders.has(main[i].id)) main.splice(i, 1);
    }

    // Going at a stronger enemy one soldier at a time only feeds them, so collect first. The last bunker is worth any risk.
    const canHold = threatened !== null && (totalValue + this.sumValue(w, friends, threatened.x, threatened.y, AI_RADIUS.enemies) >= threatValue * AI_FIGHT.defendRatio ||
      (guarded.length === 1 || threatened.hp < threatened.maxHp * AI_FIGHT.lastStandHp));
    if (this.mode !== 'retreat') {
      if (threatened && !careless && threatValue > 3 && !smallThreat && canHold && tick >= this.modeUntil) {
        this.mode = 'defend';
        this.modeUntil = tick + 4 * SIM_HZ;
      } else if (this.mode === 'defend' && (!threatened || threatValue <= 3 || smallThreat || !canHold) && tick >= this.modeUntil) {
        this.mode = 'gather';
      }
    }

    if (this.p.plansAttacks) this.scout.look(w, enemies, this.knownEnemyBunkers(w), (u) => this.value(w, u));
    // --- choose an attack target (weakest reachable known bunker, with hysteresis)
    const following = this.chooseTarget(w, main, friends, enemies, totalValue, cx, cy, myBunkers);
    const fight = careless ? null : this.partnerFight(w, enemies, friends, totalValue, cx, cy);

    // --- go out with a full army, and come home to fill it up again
    const full = fill >= this.p.attackFill || me.supplyUsed >= me.supplyCap - 2;
    const goes = this.target !== null || this.p.contestCenter > 0;
    const strikes = this.p.plansAttacks && this.target !== null &&
      ((this.odds >= AI_SCOUT.strike && fill >= AI_SCOUT.strikeFill) || (this.finishing && fill >= AI_PREY.finishFill));
    if (this.mode === 'gather' && goes && (full || strikes || (following && fill >= AI_DEFEND.followFill))) this.mode = 'attack';
    const { attackWave, wavePause } = careless ? this.p.early : this.p;
    if (attackWave && !this.team.request) {
      const had = this.wave.size;
      for (const id of this.wave) if (!w.units[id].alive || w.units[id].owner !== this.player) this.wave.delete(id);
      if (this.mode !== 'attack') this.wave.clear();
      else if (!had && tick >= this.waveFrom) {
        const t = this.target ?? this.middle(myBunkers);
        const near = main.filter((u) => u.type !== UT.Howitzer).sort((a, b) => sq(a.x - t.x) + sq(a.y - t.y) - sq(b.x - t.x) - sq(b.y - t.y) || a.id - b.id);
        for (const u of near.slice(0, attackWave)) this.wave.add(u.id);
        this.lastOrderTarget = { x: -1, y: -1 };
      }
      if (this.mode === 'attack' && this.wave.size < attackWave * 0.3) {
        this.wave.clear();
        this.mode = 'gather';
      }
      if (had && !this.wave.size) this.waveFrom = tick + wavePause * SIM_HZ; // however that wave ended
    }
    // a small army goes on only while nobody stops it
    const small = fill < this.p.keepFill && (theirs > ours * AI_FIGHT.easyWin || fill < this.p.keepFill * 0.5);
    if (this.mode === 'attack' && small && tick >= this.stormUntil) this.mode = 'gather';
    if (this.mode === 'attack' && this.team.resting(w)) this.mode = 'gather';

    // --- a human partner's request goes before our own plans
    const now: Situation = {
      mode: this.mode, army: main, x: cx, y: cy, target: this.target, threatened, threat: threatValue, strength: totalValue,
      helping: this.mode === 'defend' || this.defenders.size > 0, enemies, worth: (units, x, y, r) => this.sumValue(w, units, x, y, r),
      bunkers: () => this.knownEnemyBunkers(w), fight: (place, at) => this.fightNear(w, enemies, friends, totalValue, place, at),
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
    if (this.mode !== 'attack' && !(this.p.plansAttacks && this.mode === 'defend')) this.meet = null; // to save a bunker is only a short interruption
    let goal: { x: number; y: number; attack: boolean };
    let waits = false; // stands somewhere and looks out for enemies
    if (this.mode === 'retreat') goal = { ...haven, attack: false };
    else if (asked) goal = { x: asked.x, y: asked.y, attack: true };
    else if (this.mode === 'defend' && threatened) goal = { x: threatened.x, y: threatened.y, attack: true };
    else if (fight && !(this.mode === 'attack' && (following || (this.p.plansAttacks && this.target)))) goal = { x: fight.x, y: fight.y, attack: true };
    else if (this.mode === 'attack' && this.target) goal = this.advance(w, main, this.target, theirs, cx, cy);
    else {
      goal = this.mode === 'attack' ? this.middle(myBunkers) : { ...waiting, attack: true };
      waits = true;
    }
    this.call(w);
    // Howitzers shoot far enough to stay at a place they were asked to defend
    const front = asked && this.team.request?.kind !== 'attack' ? { ...goal, x: asked.at.x, y: asked.at.y } : goal;
    this.manageGuns(w, army, friends, enemies, guarded, front, waits, haven, cx, cy);
    if (this.teamsOut(w) >= this.p.garrisonFrom) this.manageGarrisons(w, main, enemies, myBunkers);
    if (this.p.useStim) this.useStim(w, main, theirs);
    if (this.p.focusFire && this.mode !== 'retreat') this.focusFire(w, main, enemies, goal);
    this.issueArmyOrders(w, main.filter((u) => u.type !== UT.Howitzer && (!this.wave.size || this.wave.has(u.id))), goal);
    if (this.p.plansAttacks && this.mode === 'attack' && this.target && goal.attack && !this.meet?.until) this.breakBunker(w, main, friends, enemies, this.target.id);

    // New soldiers collect first and go to the front as a group, instead of walking into it one by one
    const rally = this.mode === 'retreat' ? haven : this.mode === 'defend' ? goal : waiting;
    if (hypot(rally.x - this.lastRally.x, rally.y - this.lastRally.y) > 6 || myBunkers.length !== this.rallyBunkers) {
      this.rallyBunkers = myBunkers.length;
      w.issue({ t: 'rally', player: this.player, x: rally.x, y: rally.y });
      this.lastRally = { x: rally.x, y: rally.y };
    }

    // --- spending, builder, nuke
    if (this.p.useTurrets) this.manageTurrets(w, builders, guarded, friends, main, enemies);
    this.spend(w, army, builders, myBunkers, enemies, cx, cy);
    this.manageBuilders(w, army, builders, myBunkers, enemies);
    const calling = builders.some((b) => b.order === Order.Nuke);
    if (calling || this.bomber >= 0 || tick - this.lastNukeCheck >= SIM_HZ * 2) {
      this.lastNukeCheck = tick;
      this.considerNuke(w, army, friends, enemies, builders);
    }
  }

  /**
   * Whether soldiers are dying fast and for nothing. That shows a lost fight also when most of the enemies are out of
   * sight: behind the steam around the center, or far away behind a Howitzer. A partner who fights beside them counts too.
   * `bold` is how many times the usual losses are fine.
   */
  private losing(w: World, army: number, helped: boolean, bold: number): boolean {
    const { losses, kills } = w.players[this.player].stats;
    let teamLosses = losses;
    let teamKills = kills;
    for (const { stats } of w.partners(this.player)) {
      teamLosses += stats.losses;
      teamKills += stats.kills;
    }
    this.toll.push({ tick: w.tick, losses, teamLosses, kills, teamKills });
    while (this.toll[0].tick < w.tick - AI_FIGHT.tollSeconds * SIM_HZ) this.toll.shift();
    const [before] = this.toll;
    const lost = losses - before.losses;
    if (!this.p.countLosses || lost < AI_FIGHT.tollLeast || lost < (army + lost) * AI_FIGHT.tollShare * bold) return false;
    if (helped) return teamLosses - before.teamLosses > (teamKills - before.teamKills) * AI_FIGHT.tollTrade * bold;
    return lost > (kills - before.kills) * AI_FIGHT.tollTrade * bold;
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
  private chooseTarget(w: World, main: Unit[], friends: Unit[], enemies: Unit[], mine: number, cx: number, cy: number, myBunkers: Structure[]): boolean {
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
    const plans = this.p.plansAttacks;
    const ahead = plans ? this.runaway(w) : [];
    const prey = this.prey(w);
    const home = nearest(myBunkers, cx, cy)!;
    if (w.tick >= this.grudgeUntil) {
      this.grudge = w.players.map(() => w.rng.next());
      this.grudgeUntil = w.tick + 180 * SIM_HZ;
    }
    // partners do more together: lean toward what a partner's army is already near
    const helped = w.partners(this.player).length ? candidates.filter((b) => this.partnerNear(w, b)) : [];
    const mate = plans ? this.mate(w) : undefined;
    const word = mate ? this.called(w, mate) : undefined;
    this.pairTarget = mate ? word ?? attackOf(w, mate.id, this.partnerSoldiers(w), () => candidates)?.id ?? 0 : 0;
    const joint = this.pairTarget ? candidates.find((b) => b.id === this.pairTarget) : undefined;
    if (joint && !helped.includes(joint)) helped.push(joint);
    // what its team can send: a computer partner comes along if its army is ready or on its way there, and a person might
    const posts = plans ? this.posts(w) : [];
    const person = w.partners(this.player).some((p) => !p.isAI && p.alive);
    const partners = plans ? this.partnerSoldiers(w).reduce((v, u) => v + this.value(w, u), 0) * (person ? AI_SCOUT.person : 1) : 0;
    this.mateReady = mate !== undefined && word !== 0 && mate.supplyUsed >= mate.supplyCap * AI_PUSH.partnerReady;
    const ready = person || this.mateReady;
    const nearlyOut = prey.weakest && candidates.filter((b) => w.players[b.owner].team === prey.team).length <= AI_PREY.nearlyOut;
    let best: EnemyBunker | null = null;
    let bestScore = -Infinity;
    // "Reachable": close enough to one of our bunkers. The reach grows with time, so early game is about
    // expanding and holding ground, and every base is in reach by the mid game.
    const reach = this.p.reachBase + this.p.reachPerMinute * (w.time / 60);
    for (const b of candidates) {
      if (!graceOver && w.players.some((p) => !p.isAI && w.allied(p.id, b.owner))) continue;
      let dOwn = Infinity;
      for (const m of myBunkers) dOwn = Math.min(dOwn, hypot(m.x - b.x, m.y - b.y));
      const hunted = w.players[b.owner].team === prey.team;
      if (dOwn > reach * (hunted ? AI_PREY.reach : 1) && b !== joint) continue;
      const attacking = plans && this.mode === 'attack' && this.target?.id === b.id;
      const dist = hypot(b.x - cx, b.y - cy) * 0.6 + hypot(b.x - home.x, b.y - home.y) * 0.4;
      let score = (1 - b.hpFrac) * 2 + 1 / (1 + dist / 50) + this.grudge[b.owner] * AI_FIGHT.grudge;
      if (this.difficulty !== 'easy' && b.owner === leader && most >= AI_FIGHT.leaderFrom) score += AI_FIGHT.leader;
      score += ahead[b.owner] ?? 0;
      if (hunted) score += prey.score + (nearlyOut ? AI_PREY.finish : 0);
      if (attacking) score += AI_PUSH.stay;
      if (helped.includes(b)) score += b === joint ? AI_PUSH.join : AI_DEFEND.joinPartner;
      let odds = 0;
      let alone = 0;
      if (plans) {
        score += AI_FIGHT.finish / Math.max(1, w.players[b.owner].bunkerCount) * (w.players[b.owner].bunkerCount < 3 ? 1 : 0);
        const resistance = this.resistance(w, enemies, b, posts, hunted && !prey.weakest ? AI_PREY.shared : 1);
        odds = (mine + (ready || b === joint ? partners : 0)) / resistance;
        alone = mine / resistance;
        // an army that stands beside it already knows better: whoever is not there to defend it is somewhere else
        const at = this.sumValue(w, main, b.x, b.y, AI_PUSH.breakFrom) + this.sumValue(w, friends, b.x, b.y, AI_PUSH.breakFrom);
        if (at >= AI_PUSH.breakLeast) odds = Math.max(odds, at / Math.max(1, this.enemyForce(w, enemies, b.x, b.y, AI_RADIUS.enemies)));
        const least = AI_SCOUT.odds * (attacking ? AI_SCOUT.hold : 1);
        if (odds < least && b.hpFrac > AI_FIGHT.lastStandHp) continue;
        score += Math.max(-1, Math.min(1, odds - 1)) * AI_SCOUT.score;
      }
      if (score > bestScore) {
        bestScore = score;
        best = b;
        this.odds = odds;
        this.alone = alone;
        this.finishing = hunted && nearlyOut;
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
    const together = helped.some((b) => b.id === now.id);
    // while that partner's army is small it goes nowhere alone, unless it is nearly there
    const there = this.mode === 'attack' && hypot(cx - now.x, cy - now.y) < AI_FIGHT.meetBefore + AI_FIGHT.meetRadius;
    if (mate && !together && !this.finishing && !there && mate.supplyUsed < mate.supplyCap * AI_PUSH.partnerReady) this.target = null;
    return together;
  }

  /** The bunker a computer partner said it goes to, 0 when it pulled back since, or undefined without any word from it. */
  private called(w: World, mate: Player): number | undefined {
    for (let i = w.signals.length - 1; i >= 0; i--) {
      const s = w.signals[i];
      if (s.from !== mate.id) continue;
      if (w.tick - s.tick > AI_PUSH.callHolds * SIM_HZ) return undefined;
      return s.kind === 'attack' ? s.struct : 0;
    }
    return undefined;
  }

  /** Tells a computer partner where it goes, so that they go together, and when it does not any more. */
  private call(w: World): void {
    const { target: t } = this;
    if (!this.p.plansAttacks || !this.mate(w)) return;
    if (this.mode === 'attack' && t && t.id >= 0) {
      if (w.tick < this.nextCall && this.calledFor === t.id) return;
      this.nextCall = w.tick + AI_PUSH.callEvery * SIM_HZ;
      this.calledFor = t.id;
      w.issue({ t: 'signal', player: this.player, kind: 'attack', x: t.x, y: t.y });
    } else if (this.calledFor >= 0) {
      this.calledFor = -1;
      w.issue({ t: 'signal', player: this.player, kind: 'retreat', x: this.home[0], y: this.home[1] });
    }
  }

  /** The other computer player of the team, while it is in the match and runs its own army. */
  private mate(w: World): Player | undefined {
    return w.partners(this.player).find((p) => p.isAI && p.alive && p.commander === p.id);
  }

  /** The team everybody goes for now (AI_PREY), and the attack score of its bunkers. */
  private prey(w: World): { team: number; score: number; weakest: boolean } {
    const nobody = { team: -1, score: 0, weakest: false };
    if (!this.p.plansAttacks || w.time < AI_PREY.from * 60) return nobody;
    const person = (team: number) => w.players.some((p) => !p.isAI && p.team === team);
    const scores = this.teamScores(w);
    const order = [...scores.keys()].sort((a, b) => scores.get(a)! - scores.get(b)! || a - b);
    const { team: mine } = w.players[this.player];
    if (order.length > 3) {
      const low = order.find((t) => !person(t));
      return low === undefined || low === mine ? nobody : { team: low, score: AI_PREY.weakest, weakest: true };
    }
    const top = order[order.length - 1];
    const average = [...scores.values()].reduce((a, b) => a + b, 0) / order.length;
    if (order.length < 3 || top === mine || person(top) || scores.get(top)! < average * (1 + AI_PREY.strongestFrom)) return nobody;
    return { team: top, score: AI_PREY.strongest, weakest: false };
  }

  private teamsOut(w: World): number {
    return new Set(w.players.map((p) => p.team)).size - this.teamScores(w).size;
  }

  /** What every team that is still in has on the scoreboard. */
  private teamScores(w: World): Map<number, number> {
    const scores = new Map<number, number>();
    for (const p of w.players) if (p.alive) scores.set(p.team, (scores.get(p.team) ?? 0) + p.stats.score);
    return scores;
  }

  /** How many Troopers it expects to meet at an enemy bunker: this share of that team's army, and soldiers of others who stand there or on the way. */
  private resistance(w: World, enemies: Unit[], b: EnemyBunker, posts: Structure[], share: number): number {
    const { team } = w.players[b.owner];
    let sum = Math.max(this.scout.expected(w, team, enemies, b.x, b.y) * share, this.enemyForce(w, enemies, b.x, b.y, AI_RADIUS.threat));
    const from = nearest(posts, b.x, b.y) ?? b;
    const [dx, dy] = [b.x - from.x, b.y - from.y];
    for (const u of enemies) {
      if (w.players[u.owner].team === team || u.type === UT.Builder) continue;
      const k = Math.max(0, Math.min(1, ((u.x - from.x) * dx + (u.y - from.y) * dy) / Math.max(1, sq(dx) + sq(dy))));
      if (hypot(u.x - from.x - dx * k, u.y - from.y - dy * k) < AI_RADIUS.army) sum += this.value(w, u) * AI_SCOUT.passing;
    }
    return Math.max(1, sum);
  }

  /** The finished bunkers of its team. */
  private posts(w: World): Structure[] {
    return w.structures.filter((s) => s.alive && s.built && s.type === ST.Bunker && w.allied(s.owner, this.player));
  }

  /** Attack score by owner for being on a team that runs away with the match, which everybody can read on the scoreboard. */
  private runaway(w: World): number[] {
    const scores = this.teamScores(w);
    const average = Math.max(1, [...scores.values()].reduce((a, b) => a + b, 0) / scores.size);
    return w.players.map((p) => {
      if (!p.alive || w.players.some((q) => !q.isAI && q.team === p.team)) return 0;
      return Math.max(0, scores.get(p.team)! / average - 1 - AI_FIGHT.strongFrom) * AI_FIGHT.strongTeam;
    });
  }

  /**
   * The way to the target: first to a meeting point a little before it, so that the fast soldiers do not arrive alone,
   * and in together once most of the army is there.
   */
  private advance(w: World, main: Unit[], t: { x: number; y: number; id: number }, theirs: number, cx: number, cy: number): { x: number; y: number; attack: boolean } {
    const goal = { x: t.x, y: t.y, attack: true };
    if (this.p.plansAttacks) return this.collect(w, main, t, cx, cy) ?? goal;
    if (!AI_FIGHT.meetBefore) return goal;
    if (this.meet?.id !== t.id) {
      const d = hypot(cx - t.x, cy - t.y);
      const k = AI_FIGHT.meetBefore / Math.max(1, d);
      const late = w.tick + (Math.max(0, d - AI_FIGHT.meetBefore) / AI_FIGHT.marchSpeed + AI_FIGHT.meetSeconds) * SIM_HZ;
      this.meet = { id: t.id, x: t.x + (cx - t.x) * k, y: t.y + (cy - t.y) * k, until: k < 1 ? late : 0 };
    }
    const m = this.meet;
    if (w.tick >= m.until) return goal;
    const here = main.reduce((n, u) => n + (sq(u.x - m.x) + sq(u.y - m.y) < sq(AI_FIGHT.meetRadius) ? 1 : 0), 0);
    if (theirs > 4 || here >= main.length * AI_FIGHT.meetShare) {
      m.until = 0;
      return goal;
    }
    return { x: m.x, y: m.y, attack: true };
  }

  /** Where the army stands before it goes in: in front of its team's bunker closest to the target. Null once it is time to go. */
  private collect(w: World, main: Unit[], t: { x: number; y: number; id: number }, cx: number, cy: number): { x: number; y: number; attack: boolean } | null {
    const near = (list: Unit[], x: number, y: number) => list.reduce((n, u) => n + (sq(u.x - x) + sq(u.y - y) < sq(AI_PUSH.radius) ? 1 : 0), 0);
    const share = (list: Unit[], x: number, y: number) => (list.length ? near(list, x, y) / list.length : 1);
    const mates = this.partnerSoldiers(w).filter((u) => u.type !== UT.Howitzer);
    if (this.meet?.id !== t.id) {
      const m = (this.meet = { id: t.id, x: t.x, y: t.y, until: 0 });
      this.answerBy = w.tick + AI_PUSH.answer * SIM_HZ;
      const from = nearest(this.posts(w), t.x, t.y);
      const d = from ? hypot(from.x - t.x, from.y - t.y) : 0;
      const close = hypot(cx - t.x, cy - t.y) < Math.max(AI_FIGHT.meetBefore, Math.min(d, AI_PUSH.close)) && share(main, cx, cy) >= AI_FIGHT.meetShare;
      if (from && !(close && (this.alone >= AI_PUSH.alonePair || !this.mateReady))) {
        const k = Math.min(AI_PUSH.ahead, d * AI_PUSH.aheadShare) / Math.max(1, d);
        m.x = from.x + (t.x - from.x) * k;
        m.y = from.y + (t.y - from.y) * k;
        // whoever of the two has farther to go
        const way = hypot(cx - m.x, cy - m.y);
        const [mx, my] = mates.length ? middleOf(mates) : [m.x, m.y];
        const mateWay = hypot(mx - m.x, my - m.y);
        m.until = w.tick + (way / AI_FIGHT.marchSpeed + AI_PUSH.collect) * SIM_HZ;
        this.mateBy = w.tick + (Math.max(way, mateWay) / AI_FIGHT.marchSpeed + AI_PUSH.collect + AI_PUSH.waitPartner) * SIM_HZ;
      }
    }
    const m = this.meet;
    if (!m.until) return null;
    // the partner comes along: it said so, or it just heard about it and could
    const coming = this.pairTarget === t.id || (this.mateReady && w.tick < this.answerBy);
    const left = hypot(m.x - t.x, m.y - t.y) - AI_PUSH.head;
    const went = this.pairTarget === t.id && mates.reduce((n, u) => n + (hypot(u.x - t.x, u.y - t.y) < left ? 1 : 0), 0) >= AI_DEFEND.joinMin;
    const all = share(main, m.x, m.y) >= AI_FIGHT.meetShare && (!coming || share(mates, m.x, m.y) >= AI_PUSH.partnerShare);
    if (went || all || w.tick >= (coming ? this.mateBy : m.until)) {
      m.until = 0;
      return null;
    }
    // it walks there without stopping for every enemy on the way
    return { x: m.x, y: m.y, attack: hypot(cx - m.x, cy - m.y) < AI_PUSH.radius };
  }

  /**
   * The end of an attack on a bunker. Soldiers shoot at soldiers first, and that is right until then: whoever sends a part of them at the bunker earlier loses
   * both the fight and the bunker. But when it falls within `AI_PUSH.soon` seconds, everybody shoots at it, whoever else is there.
   */
  private breakBunker(w: World, main: Unit[], friends: Unit[], enemies: Unit[], id: number): void {
    const b = w.structById(id);
    if (!b?.alive || w.allied(b.owner, this.player) || w.structVisibilityFor(this.player, b) !== 1) return;
    const there = (u: Unit) => u.type !== UT.Howitzer && w.distToStruct(b, u.x, u.y) < AI_PUSH.breakFrom;
    const mine = main.filter(there);
    if (mine.length < AI_PUSH.breakLeast) return;
    // the front row does not make way, so it takes those out of range ten seconds or more to get there
    const inRange = (u: Unit) => w.distToStruct(b, u.x, u.y) - u.radius <= w.unitRange(u.owner, u.type, u.elite);
    const seconds = b.hp / mine.concat(friends.filter(there)).reduce((v, u) => v + this.siegeDamage(w, u, b) * (inRange(u) ? 1 : AI_PUSH.comingUp), 0);
    const storm = seconds < AI_PUSH.soon && seconds * this.enemyForce(w, enemies, b.x, b.y, AI_RADIUS.enemies) * AI_PUSH.killRate < AI_PUSH.price;
    if (storm) this.stormUntil = w.tick + this.p.thinkInterval * 2 * SIM_HZ;
    const units = mine.filter((u) => storm !== (u.order === Order.AttackStruct && u.target === b.id)).map((u) => u.id);
    if (!units.length) return;
    if (storm) w.issue({ t: 'attack', player: this.player, units, target: b.id, isStruct: true });
    else w.issue({ t: 'move', player: this.player, units, x: b.x, y: b.y, attack: true });
  }

  /** What a soldier does to a building each second. */
  private siegeDamage(w: World, u: Unit, b: Structure): number {
    const st = statsOf(u.type, u.elite);
    const extra = w.players[u.owner].level('weapons') - w.structArmor(b);
    if (u.type === UT.Raider) return Math.max(0, (u.elite ? RAIDER_CHARGE.eliteDamage : RAIDER_CHARGE.damage) + extra) / RAIDER_CHARGE.cooldown;
    return (Math.max(0, st.damage + st.bonusArmored + extra) * st.shots) / st.cooldown;
  }

  /** A spot just in front of a bunker, on the side of the map center. */
  private inFront(b: Structure): { x: number; y: number } {
    return { x: b.x + Math.sign(MAP.size / 2 - b.x) * (b.half + 3), y: b.y + Math.sign(MAP.size / 2 - b.y) * (b.half + 3) };
  }

  /** The safest bunker to run to, our own or a partner's: few enemies there, and not too far. */
  private havenPoint(w: World, bunkers: Structure[], friends: Unit[], enemies: Unit[], cx: number, cy: number): { x: number; y: number } {
    let best = bunkers[0];
    let low = Infinity;
    for (const b of bunkers) {
      const danger = Math.max(0, this.enemyForce(w, enemies, b.x, b.y, AI_RADIUS.enemies) - this.sumValue(w, friends, b.x, b.y, AI_RADIUS.army));
      const cost = danger + hypot(b.x - cx, b.y - cy) * AI_FIGHT.havenDistance - (b.id === this.haven ? AI_FIGHT.havenStay : 0);
      if (cost < low) {
        low = cost;
        best = b;
      }
    }
    this.haven = best.id;
    return this.inFront(best);
  }

  /**
   * Where the army fills up: from our bunker nearest the center a stretch toward it, farther out the fuller it is.
   * With a stronger enemy there it waits at the safest bunker instead.
   */
  private gatherPoint(
    w: World, myBunkers: Structure[], main: Unit[], friends: Unit[], enemies: Unit[], fill: number, haven: { x: number; y: number },
  ): { x: number; y: number } {
    const c = MAP.size / 2;
    const b = nearest(myBunkers, c, c)!;
    const d = hypot(c - b.x, c - b.y) || 1;
    // in steps, so that the army is not sent somewhere else for every new soldier
    const share = Math.min(1, Math.max(1, Math.ceil((fill / this.p.attackFill) * AI_FIGHT.gatherSteps)) / AI_FIGHT.gatherSteps);
    const reach = Math.min(d * 0.6, this.p.gatherDistance) * share;
    const x = b.x + ((c - b.x) / d) * reach;
    const y = b.y + ((c - b.y) / d) * reach;
    const threat = this.enemyForce(w, enemies, x, y, AI_RADIUS.enemies);
    if (threat < 4) return { x, y };
    const own = this.sumValue(w, main, x, y, AI_RADIUS.enemies) + this.sumValue(w, friends, x, y, AI_RADIUS.enemies);
    return own < threat * this.p.retreatRatio ? haven : { x, y };
  }

  /** Units are free, so a full army that has nothing to attack goes and fights for the middle: kills are the income. */
  private middle(myBunkers: Structure[]): { x: number; y: number; attack: boolean } {
    const c = MAP.size / 2;
    const b = nearest(myBunkers, c, c)!;
    const d = hypot(c - b.x, c - b.y) || 1;
    const reach = Math.max(0, d - this.p.contestCenter);
    return { x: b.x + ((c - b.x) / d) * reach, y: b.y + ((c - b.y) / d) * reach, attack: true };
  }

  private partnerSoldiers(w: World): Unit[] {
    const out: Unit[] = [];
    if (!w.partners(this.player).length) return out;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && u.owner !== this.player && u.inside < 0 && u.type !== UT.Builder && w.allied(u.owner, this.player)) out.push(u);
    }
    return out;
  }

  /** Enemy strength around a spot. Enemies that are busy shooting at another team count for less. */
  private enemyForce(w: World, enemies: Unit[], x: number, y: number, r: number): number {
    let v = 0;
    const r2 = r * r;
    for (const u of enemies) {
      if (sq(u.x - x) + sq(u.y - y) > r2) continue;
      const prey = u.target < 0 ? null : u.targetIsStruct ? w.structures[u.target] : w.units[u.target];
      v += this.value(w, u) * (prey && prey.alive && !w.allied(prey.owner, this.player) ? AI_FIGHT.busyEnemy : 1);
    }
    return v;
  }

  /** Whether this army, with the partner's soldiers there, would have less than `odds` times the strength of the enemies around a spot. */
  private outmatched(w: World, enemies: Unit[], friends: Unit[], mine: number, x: number, y: number, odds: number): boolean {
    return mine + this.sumValue(w, friends, x, y, AI_RADIUS.army) < this.enemyForce(w, enemies, x, y, AI_RADIUS.enemies) * odds;
  }

  /**
   * Where to help close to a place that a partner asked this army to defend: the middle of the enemies who shoot at that partner's soldiers and
   * buildings around there. It is the place itself when the army is needed there more, and null when nobody shoots or the fight is lost already. Once
   * the army takes part (`now` is where), its own soldiers keep the fight going too.
   */
  private fightNear(
    w: World, enemies: Unit[], friends: Unit[], mine: number, place: { x: number; y: number }, now: { x: number; y: number } | null,
  ): { x: number; y: number } | null {
    let n = 0;
    let post = 0; // those who shoot at the building the army stands beside
    let x = 0;
    let y = 0;
    for (const e of enemies) {
      const hit = e.inRange && e.type !== UT.Howitzer ? w.targetOf(e) : null;
      if (!hit || !w.allied(hit.owner, this.player) || (hit.owner === this.player && !now)) continue;
      const d = hypot(hit.x - place.x, hit.y - place.y);
      if (d > AI_PARTNER.helpRadius) continue;
      n++;
      if (e.targetIsStruct && d < AI_PARTNER.postRadius) post++;
      x += e.x;
      y += e.y;
    }
    if (n < AI_PARTNER.helpFrom) return null;
    x /= n;
    y /= n;
    if (!now && this.outmatched(w, enemies, friends, mine, x, y, post > n / 2 ? AI_PARTNER.sally : this.p.retreatRatio)) return null;
    let there = 0;
    let here = 0;
    for (const e of enemies) {
      const [toFight, toPlace] = [hypot(e.x - x, e.y - y), hypot(e.x - place.x, e.y - place.y)];
      if (Math.min(toFight, toPlace) > AI_RADIUS.threat) continue;
      if (toFight < toPlace) there += this.value(w, e);
      else here += this.value(w, e);
    }
    if (there <= here * AI_PARTNER.placeFirst) return place;
    // a fight that drifts a little is still the same place
    return now && hypot(x - now.x, y - now.y) < AI_DEFEND.fightGrid ? now : { x, y };
  }

  /** Where a partner is fighting close to our army, or null. `mine` is what we could bring. */
  private partnerFight(w: World, enemies: Unit[], friends: Unit[], mine: number, cx: number, cy: number): { x: number; y: number } | null {
    if (!enemies.length) return null;
    let n = 0;
    let x = 0;
    let y = 0;
    for (const u of friends) {
      if (u.target < 0 || u.targetIsStruct) continue;
      const foe = w.units[u.target];
      if (hypot(u.x - cx, u.y - cy) > AI_DEFEND.fightRange || !w.fog.isVisible(this.player, foe.x, foe.y)) continue;
      n++;
      x += foe.x;
      y += foe.y;
    }
    if (n < AI_DEFEND.fightMin) return null;
    // on a coarse grid, so that a fight that drifts a little is still the same place
    x = Math.round(x / n / AI_DEFEND.fightGrid) * AI_DEFEND.fightGrid;
    y = Math.round(y / n / AI_DEFEND.fightGrid) * AI_DEFEND.fightGrid;
    // A human is followed anywhere. Two computer players would drag each other into an enemy base, one fight at a time.
    if (w.partners(this.player).some((p) => !p.isAI)) return { x, y };
    // Too late to help: the pair would only lose two armies instead of one.
    if (this.outmatched(w, enemies, friends, mine, x, y, this.p.retreatRatio)) return null;
    let ours = Infinity;
    let theirs = Infinity;
    for (const s of w.structures) if (s.alive && s.type === ST.Bunker && w.allied(s.owner, this.player)) ours = Math.min(ours, hypot(s.x - x, s.y - y));
    for (const b of this.knownEnemyBunkers(w)) theirs = Math.min(theirs, hypot(b.x - x, b.y - y));
    return ours < theirs ? { x, y } : null;
  }

  /** Fills every bunker with enemies around with the closest soldiers, and lets them out again once those are gone. */
  private manageGarrisons(w: World, main: Unit[], enemies: Unit[], myBunkers: Structure[]): void {
    const clear: number[] = [];
    for (const b of myBunkers) {
      if (!b.built) continue;
      const inside = w.garrisonOf(b).length;
      if (this.sumValue(w, enemies, b.x, b.y, AI_RADIUS.threat) < 1) {
        const quiet = w.tick - b.lastHitTick > AI_DEFEND.clearSeconds * SIM_HZ && this.sumValue(w, enemies, b.x, b.y, AI_DEFEND.clearRadius) < 1;
        if (inside && quiet) clear.push(b.id);
        continue;
      }
      const onTheWay = main.filter((u) => u.order === Order.Garrison && u.target === b.id).length;
      const room = w.garrisonCapacity(this.player) - inside - onTheWay;
      if (room <= 0) continue;
      const near = main.filter((u) => u.type !== UT.Howitzer && u.order !== Order.Garrison && hypot(u.x - b.x, u.y - b.y) < AI_RADIUS.builder);
      near.sort((p, q) => sq(p.x - b.x) + sq(p.y - b.y) - sq(q.x - b.x) - sq(q.y - b.y) || p.id - q.id);
      const ids = near.slice(0, room).map((u) => u.id);
      if (ids.length) w.issue({ t: 'garrison', player: this.player, units: ids, bunker: b.id });
    }
    if (clear.length) w.issue({ t: 'unload', player: this.player, bunkers: clear });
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
      const pool = main.filter((u) => u.type !== UT.Howitzer && !this.defenders.has(u.id));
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
    const cycle = AI_GUNS.advanceEvery * SIM_HZ;
    const minutes = w.tick / SIM_HZ / 60;
    const late = Math.min(1, Math.max(0, (minutes - AI_GUNS.advanceMoreFrom) / (AI_GUNS.advanceMoreTo - AI_GUNS.advanceMoreFrom)));
    const early = AI_GUNS.advanceSeconds / AI_GUNS.advanceEvery;
    const share = early + (AI_GUNS.advanceMaxShare - early) * late;
    return (w.tick + u.id * 0.618 * cycle) % cycle < share * cycle;
  }

  /**
   * Howitzers do not run with the soldiers. Each has a place behind them, and digs in there before the enemy comes. An enemy
   * building in range goes first, and the gun stays on it until it falls, because that is what it is for.
   */
  private manageGuns(
    w: World, army: Unit[], friends: Unit[], enemies: Unit[], bunkers: Structure[], goal: { x: number; y: number; attack: boolean }, waits: boolean,
    haven: { x: number; y: number }, cx: number, cy: number,
  ): void {
    const guns = army.filter((u) => u.type === UT.Howitzer);
    if (!guns.length) return;
    const reach = w.siegeRange(true) * AI_GUNS.deployRange;
    const min = SIEGE.deployed.minRange + 1;
    const soldiers = enemies.filter((e) => e.type !== UT.Builder);
    const target = this.mode === 'attack' ? this.target : null;
    const dig: number[] = [];
    const pack: number[] = [];
    guns.forEach((u, i) => {
      const dugIn = u.siegeGoal === 1;
      let near = Infinity;
      let inRange = false;
      for (const e of soldiers) {
        const d = w.unitEdgeDist(u, e);
        near = Math.min(near, d);
        if (d >= min && d <= reach) inRange = true;
      }
      /** Drives there, and digs in on arrival unless enemies are too close for that. A dug-in one stays when it is close enough. */
      const send = (x: number, y: number, digIn: boolean) => {
        const off = hypot(u.x - x, u.y - y);
        if (off < AI_GUNS.slack && (dugIn || atEase(u))) {
          if (digIn && !dugIn && near > AI_GUNS.meleeRange) dig.push(u.id);
        } else if (off > 4 && w.tick - (this.gunOrders.get(u.id) ?? -9999) >= AI_GUNS.orderEvery * SIM_HZ) {
          this.gunOrders.set(u.id, w.tick);
          w.issue({ t: 'move', player: this.player, units: [u.id], x, y, attack: false });
        }
      };
      /** Its place while the soldiers stand at this spot: between them and the bunker there, or behind the bunker if they are right in front of it. */
      const settle = (spot: { x: number; y: number }) => {
        const b = nearest(bunkers, spot.x, spot.y)!;
        const d = hypot(b.x - spot.x, b.y - spot.y) || 1;
        const wall = b.half + AI_GUNS.offWall;
        const back = d - wall > AI_GUNS.behind / 2 ? Math.min(AI_GUNS.behind, d - wall) : d + wall;
        const side = (i - (guns.length - 1) / 2) * AI_GUNS.spread;
        const [dx, dy] = [(b.x - spot.x) / d, (b.y - spot.y) / d];
        send(spot.x + dx * back - dy * side, spot.y + dy * back + dx * side, true);
      };

      // left alone with a stronger enemy: away, unless it is too late for that
      const theirs = this.enemyForce(w, enemies, u.x, u.y, AI_RADIUS.threat);
      const alone = theirs > 4 && this.sumValue(w, army, u.x, u.y, AI_RADIUS.threat) + this.sumValue(w, friends, u.x, u.y, AI_RADIUS.threat) < theirs * this.p.retreatRatio;
      if (!goal.attack || alone) {
        if (!dugIn || near >= AI_GUNS.caught) settle(haven);
        return;
      }
      const prey = this.gunPrey(w, u, min, reach);
      if (prey) {
        if (!dugIn) dig.push(u.id);
        else if (u.siege >= 1 && !(u.forcedTarget && u.targetIsStruct && u.target === prey.id)) {
          w.issue({ t: 'attack', player: this.player, units: [u.id], target: prey.id, isStruct: true });
        }
        return;
      }
      const advancing = this.mode === 'attack' && this.siegeAdvancing(w, u);
      if (dugIn) {
        if (!advancing && (inRange || w.tick - u.lastTargetTick < AI_GUNS.idleSeconds * SIM_HZ)) return;
        if (!advancing && near < min) {
          pack.push(u.id); // they are under the barrel, and packed up it can shoot them
          return;
        }
      } else if (near < AI_GUNS.meleeRange) {
        // no time to dig in, so it fights as it is
        if (!atEase(u)) w.issue({ t: 'stop', player: this.player, units: [u.id] });
        return;
      } else if (inRange && !advancing) {
        dig.push(u.id);
        return;
      }
      if (waits) settle(goal);
      else if (target) {
        // with the target just inside range, and never ahead of the soldiers
        const d = hypot(u.x - target.x, u.y - target.y) || 1;
        const stop = Math.max(reach * 0.9, hypot(cx - target.x, cy - target.y) + AI_GUNS.behind);
        if (d > stop + AI_GUNS.behind / 2) send(target.x + ((u.x - target.x) / d) * stop, target.y + ((u.y - target.y) / d) * stop, false);
        else if (!dugIn && !atEase(u) && d < stop) w.issue({ t: 'stop', player: this.player, units: [u.id] });
      } else {
        // a fight: close enough to reach it, from the side it is coming from
        const d = hypot(u.x - goal.x, u.y - goal.y) || 1;
        const back = Math.min(AI_GUNS.behind, d);
        send(goal.x + ((u.x - goal.x) / d) * back, goal.y + ((u.y - goal.y) / d) * back, true);
      }
    });
    if (dig.length) w.issue({ t: 'deploy', player: this.player, units: dig, on: true });
    if (pack.length) w.issue({ t: 'deploy', player: this.player, units: pack, on: false });
  }

  /** The building a Howitzer shoots now, or else the closest enemy one in range. Bunkers go before anything else. */
  private gunPrey(w: World, u: Unit, min: number, reach: number): Structure | null {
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
    return prey;
  }

  private issueArmyOrders(w: World, main: Unit[], goal: { x: number; y: number; attack: boolean }): void {
    const changed = hypot(goal.x - this.lastOrderTarget.x, goal.y - this.lastOrderTarget.y) > 4 || goal.attack !== this.lastOrderAttack;
    const far = (u: Unit, r: number) => hypot(u.x - goal.x, u.y - goal.y) > r;
    let units: Unit[];
    if (changed) units = main; // a new destination goes to everyone
    else if (!goal.attack) {
      // on a retreat, nobody stays behind
      units = main.filter((u) => far(u, 14) && !(u.order === Order.Move && hypot(u.goalX - goal.x, u.goalY - goal.y) < 4));
    } else if (w.tick - this.lastOrderTick > AI_FIGHT.groupSeconds * SIM_HZ) {
      // otherwise only idle units that are far from the goal, so ongoing fights are not interrupted, and only as a group
      units = main.filter((u) => atEase(u) && far(u, 17));
      if (units.length < Math.min(AI_FIGHT.groupMin, main.length * 0.5)) return;
    } else return;
    if (units.length) w.issue({ t: 'move', player: this.player, units: units.map((u) => u.id), x: goal.x, y: goal.y, attack: goal.attack });
    this.lastOrderTick = w.tick;
    this.lastOrderTarget = { x: goal.x, y: goal.y };
    this.lastOrderAttack = goal.attack;
  }

  // ------------------------------------------------------------------ economy

  private spend(w: World, army: Unit[], builders: Unit[], myBunkers: Structure[], enemies: Unit[], cx: number, cy: number): void {
    const me = w.players[this.player];
    const share = this.p.upgradeShare * (myBunkers.length > 1 && this.firstWish(w, myBunkers) ? this.style!.firstUpgrades : 1);
    this.upgradeBudget += (me.stats.mineralsEarned - this.earnedSeen) * share;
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
    if (this.p.spendSpare) this.spendSpare(w, cost, army, builders, myBunkers, enemies, cx, cy);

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
      pool.push({ id: def.id, cost: c, weight: c * AI_UPGRADES[def.id] });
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

  /** One builder cannot put up everything a rich player can pay for, so what is left beside the goal goes into the rest. */
  private spendSpare(w: World, goal: number, army: Unit[], builders: Unit[], myBunkers: Structure[], enemies: Unit[], cx: number, cy: number): void {
    const me = w.players[this.player];
    if (builders.length && builders.length < AI_SPEND.maxBuilders && myBunkers.some((b) => b.elite) && me.minerals >= goal + BUILD.extraBuilderCost) {
      w.issue({ t: 'extraBuilder', player: this.player, builder: builders[0].id });
    }
    for (const kind of ['nuke', 'elite', 'depotUp'] as const) {
      if (me.minerals < goal + this.goalCost(kind) || (kind === 'nuke' && (!this.p.buyNukes || w.buyNukeError(this.player)))) continue;
      this.pursue(w, kind, undefined, army, myBunkers, enemies, cx, cy);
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

  /** What its style wants before anything else, or null once it has had all that. */
  private firstWish(w: World, myBunkers: Structure[]): Goal | null {
    const style = this.style;
    if (!style || this.opened) return null;
    if (w.time < AI_SPEND.openingMinutes * 60) {
      if (myBunkers.length < Math.min(style.firstBunkers, this.p.maxBunkers)) return 'bunker';
      if (style.gunFirst && this.p.useHowitzers && !w.howitzerCount(this.player)) return myBunkers.some((b) => b.elite || b.morph === 'elite') ? 'howitzer' : 'elite';
    }
    this.opened = true;
    return null;
  }

  /** Next thing to save for: a second bunker first, then a pick weighted by the player's style and by how soon it is affordable. */
  private pickGoal(w: World, army: Unit[], myBunkers: Structure[]): { kind: Goal; until: number } {
    const until = w.tick + AI_SPEND.goalSeconds * SIM_HZ;
    this.style ??= AI_STYLES[Math.floor(w.rng.next() * AI_STYLES.length)];
    if (myBunkers.length < 2) return { kind: 'bunker', until };
    const style = this.style;
    const first = this.firstWish(w, myBunkers);
    if (first) return { kind: first, until };
    const me = w.players[this.player];
    const mine = w.structures.filter((s) => s.alive && s.owner === this.player);
    const depots = mine.filter((s) => s.type === ST.Depot);
    const capped = me.supplyUsed >= me.supplyCap - 2 && me.supplyCap < SUPPLY.max;
    const guns = w.howitzerCount(this.player);
    const wantsGuns = this.p.useHowitzers && myBunkers.some((b) => b.elite) && guns < AI_SPEND.maxHowitzers;
    const options: Array<[Goal, number]> = [];
    if (myBunkers.length < this.p.maxBunkers) options.push(['bunker', style.bunker]);
    // room for more soldiers, or for one more Howitzer: that takes an expanded supply cache
    const noRoom = wantsGuns && guns >= w.howitzerLimit(this.player) ? style.howitzer * AI_SPEND.nextHowitzer : 0;
    if (capped && depots.length < myBunkers.length * 2) options.push(['depot', 4]);
    else if (noRoom && !depots.some((d) => !d.upgraded)) options.push(['depot', noRoom]);
    if (depots.some((d) => d.built && !d.upgraded) && (capped || noRoom)) options.push(['depotUp', Math.max(2.5, noRoom)]);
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

  /** Sentry turrets drop in at once and shoot like half a dozen soldiers, so they go beside a bunker that is under siege. */
  private manageTurrets(w: World, builders: Unit[], guarded: Structure[], friends: Unit[], main: Unit[], enemies: Unit[]): void {
    const me = w.players[this.player];
    if (me.minerals < STRUCT_STATS[ST.Turret].cost) return;
    for (const b of guarded) {
      if (!b.built || w.tick - b.lastHitTick > 4 * SIM_HZ) continue;
      const threat = this.sumValue(w, enemies, b.x, b.y, AI_RADIUS.threat);
      if (threat < AI_TURRET.minThreat) continue;
      const guns = w.structures.reduce((n, s) => n + (s.alive && s.type === ST.Turret && w.allied(s.owner, this.player) && hypot(s.x - b.x, s.y - b.y) < AI_RADIUS.threat ? 1 : 0), 0);
      if (guns >= AI_TURRET.perBunker) continue;
      const help = this.sumValue(w, main, b.x, b.y, AI_RADIUS.enemies) + this.sumValue(w, friends, b.x, b.y, AI_RADIUS.enemies) + guns * AI_TURRET.value;
      if (help > threat * AI_TURRET.enough) continue; // the soldiers do it alone
      const u = builders.filter((v) => v.turretReady <= w.tick && v.order !== Order.Nuke && hypot(v.x - b.x, v.y - b.y) < AI_TURRET.builderRange)
        .sort((p, q) => sq(p.x - b.x) + sq(p.y - b.y) - sq(q.x - b.x) - sq(q.y - b.y) || p.id - q.id)[0];
      if (!u) continue;
      // beside the bunker, on the builder's side of it, so that the builder does not have to walk past the enemy
      let best: [number, number] | null = null;
      let near = Infinity;
      const off = b.half + STRUCT_STATS[ST.Turret].size / 2 + 2.5;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 2 * Math.PI;
        const m = Math.max(Math.abs(cos(a)), Math.abs(sin(a)));
        const [x, y] = World.snap(ST.Turret, b.x + (cos(a) / m) * off, b.y + (sin(a) / m) * off);
        const d = hypot(x - u.x, y - u.y);
        if (d < near && !w.buildError(this.player, u.id, ST.Turret, x, y)) {
          near = d;
          best = [x, y];
        }
      }
      if (best && near < TURRET.castRange + AI_TURRET.walk) {
        w.issueBuild(this.player, u.id, ST.Turret, best[0], best[1]);
        return;
      }
    }
  }

  private manageBuilders(w: World, army: Unit[], builders: Unit[], myBunkers: Structure[], enemies: Unit[]): void {
    this.bringNuke(w, army, builders);
    for (const b of builders) {
      if (b.order === Order.Build || b.order === Order.Nuke || b.id === this.bomber) continue;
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
      let gun: Unit | null = null;
      for (const u of army) {
        if (u.type !== UT.Howitzer || u.hp > AI_GUNS.repairBelow * w.maxHp(this.player, u.type) || this.sumValue(w, enemies, u.x, u.y, AI_RADIUS.builder) > 1) continue;
        if (!gun || u.hp < gun.hp) gun = u;
      }
      if (gun && (!worst || gun.hp / w.maxHp(this.player, gun.type) < worst.hp / worst.maxHp)) {
        w.issueRepairUnit(this.player, b.id, gun.id);
        continue;
      }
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

  /** On a push a builder with a nuke waits where the army collects, and then walks behind its front row. */
  private bringNuke(w: World, army: Unit[], builders: Unit[]): void {
    this.bomber = -1;
    const { target: t, meet } = this;
    if (!this.p.plansAttacks || this.mode !== 'attack' || !t || !meet || w.players[this.player].nukes <= 0 || w.time < AI_NUKE.pushFrom * 60) return;
    const soldiers = army.filter((u) => u.type !== UT.Howitzer && !this.defenders.has(u.id) && !this.grabbers.has(u.id));
    const b = nearest(builders.filter((u) => u.order !== Order.Build && u.order !== Order.Nuke), t.x, t.y);
    if (!b || soldiers.length < AI_NUKE.pushArmy) return;
    this.bomber = b.id;
    let { x, y } = meet;
    if (!meet.until) {
      const front = soldiers.map((u) => ({ u, d: hypot(u.x - t.x, u.y - t.y) })).sort((p, q) => p.d - q.d || p.u.id - q.u.id).map((f) => f.u);
      [x, y] = middleOf(front.slice(AI_NUKE.front[0], AI_NUKE.front[1]));
      const d = hypot(x - t.x, y - t.y) || 1;
      x += ((x - t.x) / d) * AI_NUKE.behindFront;
      y += ((y - t.y) / d) * AI_NUKE.behindFront;
    }
    if (hypot(b.x - x, b.y - y) > 4) w.issue({ t: 'move', player: this.player, units: [b.id], x, y, attack: false });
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

  /**
   * On Easy a new player's first attack meets a nearly empty base and no nuke: early on the army only cares about the middle.
   * Once a building has fallen to a person's team, everybody pays attention.
   */
  private careless(w: World): boolean {
    return w.time < this.p.early.until && w.partners(this.player).length > 0
      && !w.players.some((p) => p.stats.structuresDestroyed > 0 && w.players.some((q) => !q.isAI && q.team === p.team));
  }

  private considerNuke(w: World, army: Unit[], friends: Unit[], enemies: Unit[], builders: Unit[]): void {
    if (w.players[this.player].nukes <= 0 || !builders.length) return;
    const caller = builders.find((b) => b.order === Order.Nuke);
    if (caller) {
      // on the way: call it off if the target has moved on, or a partner's nuke was faster
      if (this.nukeScore(w, army, friends, enemies, caller.anchorX, caller.anchorY) < this.nukeLeast * 0.6) w.issue({ t: 'stop', player: this.player, units: [caller.id] });
      return;
    }
    const falls = (s: Structure) => s.alive && s.owner === this.player && s.type === ST.Bunker && s.hp < s.maxHp * 0.6 && w.tick - s.lastHitTick < 5 * SIM_HZ;
    const inTrouble = !this.careless(w) && w.structures.some(falls);
    if (this.nukeFrom < 0) this.nukeFrom = this.p.nukeFrom + w.rng.next() * this.p.nukeSpread;
    const { target } = this;
    const opening = !inTrouble && this.bomber >= 0 && !this.meet?.until ? target : null;
    if (w.time < this.nukeFrom && !inTrouble && !opening) return;
    const enough = this.p.nukeMinValue * (inTrouble ? AI_NUKE.trouble : opening ? AI_NUKE.push : 1);
    const among = opening ? enemies.filter((e) => hypot(e.x - opening.x, e.y - opening.y) < AI_NUKE.pushRange) : enemies;
    const spot = this.nukeSpot(w, army, friends, enemies, builders, among, NUKE.castRange + (opening ? AI_NUKE.pushReach : AI_NUKE.reach));
    if (!spot || spot.score < enough) return;
    this.nukeLeast = enough;
    // in line behind the other orders of this decision, or a builder told to run from the enemy would run and forget the nuke
    w.issue({ t: 'nuke', player: this.player, x: spot.x, y: spot.y });
  }

  /** The best place for a nuke that a builder can reach, and what it is worth in Troopers. It is one of the enemies in `among`, or a bunker that it would finish. */
  private nukeSpot(w: World, army: Unit[], friends: Unit[], enemies: Unit[], builders: Unit[], among: Unit[], reach: number): { x: number; y: number; score: number } | null {
    let best: { x: number; y: number; score: number } | null = null;
    // sample enemy positions as clump centers
    const stride = Math.max(1, Math.floor(among.length / 30));
    const spots: Array<{ x: number; y: number }> = among.filter((_, i) => i % stride === 0);
    for (const s of w.structures) if (s.alive && !w.allied(s.owner, this.player) && s.type === ST.Bunker && s.hp < NUKE.structDamage) spots.push(s);
    const taken = w.units.filter((u) => u.alive && u.type === UT.Builder && u.order === Order.Nuke && u.owner !== this.player && w.allied(u.owner, this.player));
    for (const { x, y } of spots) {
      if (!builders.some((b) => hypot(b.x - x, b.y - y) < reach) || taken.some((b) => hypot(b.anchorX - x, b.anchorY - y) < NUKE.radius * 2)) continue;
      const score = this.nukeScore(w, army, friends, enemies, x, y);
      if (!best || score > best.score) best = { x, y, score };
    }
    return best;
  }

  /** What a nuke on this spot would destroy, minus what it would cost our own side, in Troopers. */
  private nukeScore(w: World, army: Unit[], friends: Unit[], enemies: Unit[], x: number, y: number): number {
    const share = (d: number) => NUKE.falloff.find(([k]) => d <= NUKE.radius * k)?.[1] ?? 0;
    const worth = (units: Unit[], ahead = 0) => {
      let v = 0;
      for (const u of units) {
        let d = hypot(u.x - x, u.y - y);
        if (ahead) d = Math.min(d, hypot(u.x + u.vx * ahead - x, u.y + u.vy * ahead - y));
        const k = share(d);
        if (k) v += this.value(w, u) * Math.min(1, (NUKE.damage * k) / u.hp);
      }
      return v;
    };
    const person = (player: number) => !w.players[player].isAI;
    let v = worth(enemies) - AI_NUKE.own * worth(army.concat(friends.filter((u) => !person(u.owner))), AI_NUKE.ahead) -
      AI_NUKE.person * worth(friends.filter((u) => person(u.owner)), AI_NUKE.ahead);
    for (const s of w.structures) {
      if (!s.alive) continue;
      const k = share(w.distToStruct(s, x, y));
      if (!k) continue;
      if (w.allied(s.owner, this.player)) {
        // on our own doorstep only against a siege, never if it would finish the building, and never on a person's
        if (!this.p.nukeHome || person(s.owner) || s.hp <= NUKE.structDamage * k * 1.2) return -1;
        v -= ((NUKE.structDamage * k) / s.maxHp) * AI_NUKE.homeCost;
      } else if (s.type === ST.Bunker && w.structVisibilityFor(this.player, s) === 1 && s.hp <= NUKE.structDamage * k * 0.95) {
        // a bunker the blast would finish is worth it by itself, unless the soldiers do that right now
        if (s.id !== this.target?.id || w.tick >= this.stormUntil) v += this.p.nukeMinValue * 1.5;
      }
    }
    return v;
  }
}

function middleOf(units: Unit[]): [number, number] {
  return [units.reduce((n, u) => n + u.x, 0) / units.length, units.reduce((n, u) => n + u.y, 0) / units.length];
}

/** The middle of the biggest group of soldiers, so that the trickle of new ones does not drag it toward home. */
function armyCenter(units: Unit[], home: Structure): [number, number] {
  if (!units.length) return [home.x, home.y];
  const n = MAP.tiles;
  const count = new Array<number>(n * n).fill(0);
  let top = 0;
  for (const u of units) {
    const k = tileIndex(u.y) * n + tileIndex(u.x);
    if (++count[k] > count[top]) top = k;
  }
  let x = ((top % n) + 0.5) * TILE;
  let y = (Math.floor(top / n) + 0.5) * TILE;
  for (let i = 0; i < 3; i++) {
    let sx = 0;
    let sy = 0;
    let c = 0;
    for (const u of units) {
      if (sq(u.x - x) + sq(u.y - y) > sq(AI_RADIUS.army)) continue;
      sx += u.x;
      sy += u.y;
      c++;
    }
    if (!c) break;
    x = sx / c;
    y = sy / c;
  }
  return [x, y];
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
