import {
  AI_DEFEND,
  AI, BUILD, CRYSTALS, MAP, NUKE, RING_SPAWN, SIEGE, SIM_HZ, ST, STRUCT_STATS, SUPPLY, UNIT_STATS, UPGRADES, UT,
  type AIParams, type Difficulty, type StructType, type UnitType,
} from '../config';
import { Order, type Structure, type Unit } from './entities';
import { ringAt, startPositions } from './map';
import { World } from './world';

type Mode = 'gather' | 'attack' | 'retreat' | 'defend';

interface EnemyBunker {
  id: number;
  x: number;
  y: number;
  owner: number;
  hpFrac: number;
}

/** Rough combat value of one unit (sqrt of DPS x HP), see docs/design/ai.md. */
const BASE_VALUE = UNIT_STATS.map((s) => (s.cooldown > 0 && s.damage > 0 ? Math.sqrt((s.damage / s.cooldown) * s.hp) : 0));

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
  private grabbers = new Map<number, number>(); // unit id -> crystal index
  private crystalSeenEmpty: number[] = [];
  private lastRally = { x: -1, y: -1 };
  private lastNukeCheck = 0;
  private readonly home: [number, number];
  /** Per-enemy random preference, rerolled every few minutes, so ties between equally distant enemies vary. */
  private grudge = [0, 0, 0, 0];
  private grudgeUntil = 0;
  /** Detachment sent to a threatened bunker while the main army keeps its own goal. */
  private defenders = new Set<number>();
  private defendSite = -1;
  private lastDefendOrder = -9999;

  constructor(player: number, difficulty: Difficulty) {
    this.player = player;
    this.difficulty = difficulty;
    this.p = AI[difficulty];
    this.home = startPositions()[player];
    // stagger AIs so they don't all think on the same tick
    this.nextThink = 10 + player * 7;
  }

  update(w: World): void {
    if (w.tick < this.nextThink || !w.players[this.player].alive || w.winner >= 0) return;
    this.nextThink = w.tick + Math.max(1, Math.round(this.p.thinkInterval * SIM_HZ));
    this.think(w);
  }

  // ------------------------------------------------------------------ knowledge helpers

  private value(w: World, u: Unit): number {
    if (u.type === UT.Builder) return 0;
    const pl = w.players[u.owner];
    const wl = pl.level(`w${u.type}`);
    const al = pl.level(`a${u.type}`);
    return BASE_VALUE[u.type] * Math.sqrt((1 + 0.1 * wl) * (1 + 0.1 * al)) * Math.max(0.2, u.hp / w.maxHp(u.owner, u.type));
  }

  private myUnits(w: World): { army: Unit[]; builders: Unit[] } {
    const army: Unit[] = [];
    const builders: Unit[] = [];
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || u.owner !== this.player) continue;
      (u.type === UT.Builder ? builders : army).push(u);
    }
    return { army, builders };
  }

  private visibleEnemies(w: World): Unit[] {
    const out: Unit[] = [];
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || u.owner === this.player) continue;
      if (w.unitVisibleTo(this.player, u)) out.push(u);
    }
    return out;
  }

  /** Enemy bunkers the AI knows about: seen or remembered, plus the public start corners of players it has not scouted. */
  private knownEnemyBunkers(w: World): EnemyBunker[] {
    const out: EnemyBunker[] = [];
    const seenOwners = new Set<number>();
    for (const s of w.structures) {
      if (!s.alive || s.owner === this.player || s.type !== ST.Bunker) continue;
      const vis = w.structVisibilityFor(this.player, s);
      if (!vis) continue;
      seenOwners.add(s.owner);
      out.push({ id: s.id, x: s.x, y: s.y, owner: s.owner, hpFrac: vis === 1 ? s.hp / s.maxHp : 1 });
    }
    const corners = startPositions();
    for (const pl of w.players) {
      if (pl.id === this.player || !pl.alive || seenOwners.has(pl.id)) continue;
      const [x, y] = corners[pl.id];
      // only assume the corner bunker exists until we have explored it
      if (w.fog.isVisible(this.player, x, y)) continue;
      out.push({ id: -1 - pl.id, x, y, owner: pl.id, hpFrac: 1 });
    }
    return out;
  }

  private sumValue(w: World, units: Unit[], x: number, y: number, r: number): number {
    let v = 0;
    const r2 = r * r;
    for (const u of units) if ((u.x - x) ** 2 + (u.y - y) ** 2 <= r2) v += this.value(w, u);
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

    const myValue = this.sumValue(w, main, cx, cy, 18);
    const enemyValue = this.sumValue(w, enemies, cx, cy, 22);
    const totalValue = main.reduce((a, u) => a + this.value(w, u), 0);

    // --- defend: a bunker under attack with real enemies next to it
    let threatened: Structure | null = null;
    let threatValue = 0;
    for (const b of myBunkers) {
      if (w.tick - b.lastHitTick > SIM_HZ * (3 + this.p.reactionDelay)) continue;
      const v = this.sumValue(w, enemies, b.x, b.y, 16);
      if (v > threatValue) {
        threatValue = v;
        threatened = b;
      }
    }

    const tick = w.tick;
    // --- retreat with hysteresis (spec: below 60% of the enemy's local value)
    if (this.mode === 'retreat') {
      if (tick >= this.modeUntil && (myValue >= enemyValue * 0.9 || totalValue >= this.retreatValue * 1.2 || enemyValue === 0)) {
        this.mode = 'gather';
      }
    } else if (enemyValue > 4 && myValue < enemyValue * this.p.retreatRatio && tick >= this.modeUntil) {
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
    this.chooseTarget(w, cx, cy, myBunkers);

    const capped = me.supplyUsed >= me.supplyCap - 2;
    if (this.mode === 'gather' && (main.length >= this.p.attackArmyMin || (capped && main.length >= this.p.attackArmyMin * 0.8)) && this.target) this.mode = 'attack';
    if (this.mode === 'attack' && main.length < this.p.attackArmyMin * 0.5) this.mode = 'gather';

    // --- orders
    let goal: { x: number; y: number; attack: boolean };
    if (this.mode === 'retreat') {
      const b = nearest(myBunkers, cx, cy)!;
      goal = { x: b.x + Math.sign(MAP.size / 2 - b.x) * (b.half + 3), y: b.y + Math.sign(MAP.size / 2 - b.y) * (b.half + 3), attack: false };
    } else if (this.mode === 'defend' && threatened) {
      goal = { x: threatened.x, y: threatened.y, attack: true };
    } else if (this.mode === 'attack' && this.target) {
      goal = { x: this.target.x, y: this.target.y, attack: true };
    } else {
      // gather on our own front line: from the bunker nearest the center, a stretch toward the center
      const c = MAP.size / 2;
      const b = nearest(myBunkers, c, c)!;
      const dx = c - b.x;
      const dy = c - b.y;
      const d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(d * 0.6, this.p.gatherDistance);
      goal = { x: b.x + (dx / d) * reach, y: b.y + (dy / d) * reach, attack: true };
    }
    if (w.siege) this.manageSiege(w, army, enemies, goal.attack);
    this.issueArmyOrders(w, main, goal);

    // rally new units toward the current goal (spec: rally toward the current target)
    const rally = this.mode === 'retreat' || this.mode === 'gather' ? goal : goal;
    if (Math.hypot(rally.x - this.lastRally.x, rally.y - this.lastRally.y) > 6) {
      w.issue({ t: 'rally', player: this.player, x: rally.x, y: rally.y });
      this.lastRally = { x: rally.x, y: rally.y };
    }

    // --- spending, builder, nuke
    this.spend(w, me.minerals, army, builders, myBunkers, enemies, cx, cy);
    this.manageBuilders(w, builders, myBunkers, enemies);
    if (tick - this.lastNukeCheck >= SIM_HZ * 2) {
      this.lastNukeCheck = tick;
      this.considerNuke(w, army, enemies);
    }
  }

  private chooseTarget(w: World, cx: number, cy: number, myBunkers: Structure[]): void {
    const candidates = this.knownEnemyBunkers(w);
    const graceOver = w.time >= this.p.graceSeconds;
    // most-bunkers leader bonus (owner neutral)
    let leader = -1;
    let most = 0;
    for (const pl of w.players) {
      if (pl.alive && pl.id !== this.player && pl.bunkerCount > most) {
        most = pl.bunkerCount;
        leader = pl.id;
      }
    }
    const home = nearest(myBunkers, cx, cy)!;
    if (w.tick >= this.grudgeUntil) {
      this.grudge = this.grudge.map(() => w.rng.next());
      this.grudgeUntil = w.tick + 180 * SIM_HZ;
    }
    let best: EnemyBunker | null = null;
    let bestScore = -Infinity;
    // "Reachable": close enough to one of our bunkers. The reach grows with time, so early game is about
    // expanding and holding ground, and every base is in reach by the mid game.
    const reach = this.p.reachBase + this.p.reachPerMinute * (w.time / 60);
    for (const b of candidates) {
      if (!graceOver && !w.players[b.owner].isAI) continue;
      let dOwn = Infinity;
      for (const m of myBunkers) dOwn = Math.min(dOwn, Math.hypot(m.x - b.x, m.y - b.y));
      if (dOwn > reach) continue;
      const dist = Math.hypot(b.x - cx, b.y - cy) * 0.6 + Math.hypot(b.x - home.x, b.y - home.y) * 0.4;
      let score = (1 - b.hpFrac) * 2 + 1 / (1 + dist / 50) + this.grudge[b.owner] * 0.08;
      if (this.difficulty !== 'easy' && b.owner === leader && most >= 3) score += 0.15;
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
      return;
    }
    const hold = stillValid && w.tick - t!.since < 20 * SIM_HZ;
    if (!stillValid || (!hold && best.id !== t!.id)) {
      this.target = { x: best.x, y: best.y, id: best.id, since: w.tick };
    }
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
      pool.sort((a, b) => (a.x - site.x) ** 2 + (a.y - site.y) ** 2 - ((b.x - site.x) ** 2 + (b.y - site.y) ** 2));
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
          return u.order === Order.Idle && Math.hypot(u.x - site.x, u.y - site.y) > 10 && !added.includes(id);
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

  /** A Howitzer that is deployed (or deploying) and has had something to shoot at recently stays put. */
  private holdingSiege(w: World, u: Unit): boolean {
    return !this.siegeAdvancing(w, u) && u.type === UT.Howitzer && u.siegeGoal === 1 && (u.siege < 1 || w.tick - u.lastTargetTick < SIEGE.aiIdleSeconds * SIM_HZ);
  }

  /** Deploys Howitzers once something is in siege range but not on top of them. Move orders pack them up. */
  private manageSiege(w: World, army: Unit[], enemies: Unit[], pushing: boolean): void {
    if (!pushing) return;
    const range = w.siegeRange(this.player, true) * SIEGE.aiDeployRange;
    const ids: number[] = [];
    for (const u of army) {
      if (u.type !== UT.Howitzer || u.siegeGoal === 1) continue;
      if (pushing && this.siegeAdvancing(w, u)) continue;
      let near = Infinity;
      for (const e of enemies) near = Math.min(near, w.unitEdgeDist(u, e));
      if (near < SIEGE.deployed.minRange + 1) continue;
      for (const s of w.structures) {
        if (s.alive && s.owner !== this.player && w.structVisibilityFor(this.player, s) === 1) near = Math.min(near, w.distToStruct(s, u.x, u.y) - u.radius);
      }
      if (near <= range) ids.push(u.id);
    }
    if (ids.length) w.issue({ t: 'deploy', player: this.player, units: ids, on: true });
  }

  private issueArmyOrders(w: World, main: Unit[], goal: { x: number; y: number; attack: boolean }): void {
    const changed = Math.hypot(goal.x - this.lastOrderTarget.x, goal.y - this.lastOrderTarget.y) > 4;
    const periodic = w.tick - this.lastOrderTick > 8 * SIM_HZ;
    let ids: number[];
    if (changed || !goal.attack) {
      // a new destination (or a retreat) goes to everyone
      ids = main.map((u) => u.id);
    } else if (periodic) {
      // otherwise only nudge idle units that are far from the goal, so ongoing fights are not interrupted
      ids = main.filter((u) => u.order === Order.Idle && Math.hypot(u.x - goal.x, u.y - goal.y) > 10).map((u) => u.id);
    } else {
      return;
    }
    if (!changed && !periodic) return;
    if (goal.attack && w.siege) ids = ids.filter((id) => !this.holdingSiege(w, w.units[id]));
    if (ids.length) w.issue({ t: 'move', player: this.player, units: ids, x: goal.x, y: goal.y, attack: goal.attack });
    this.lastOrderTick = w.tick;
    this.lastOrderTarget = { x: goal.x, y: goal.y };
  }

  // ------------------------------------------------------------------ economy

  private spend(w: World, minerals: number, army: Unit[], builders: Unit[], myBunkers: Structure[], enemies: Unit[], cx: number, cy: number): void {
    const me = w.players[this.player];
    const builder = builders.find((b) => b.order === Order.Idle || b.order === Order.Move || b.order === Order.Repair);
    const busyBuilding = builders.some((b) => b.order === Order.Build || b.order === Order.Channel);

    // 1. supply depot when capped (and the cap can still grow)
    if (builder && !busyBuilding && me.supplyUsed >= me.supplyCap - 2 && me.supplyCap < SUPPLY.max) {
      const depots = w.structures.filter((s) => s.alive && s.owner === this.player && s.type === ST.Depot).length;
      if (depots * 3 < myBunkers.length * 2 + 2 && minerals >= STRUCT_STATS[ST.Depot].cost + 50) {
        const site = this.findSite(w, ST.Depot, myBunkers, enemies, -1, cx, cy);
        if (site && w.issueBuild(this.player, builder.id, ST.Depot, site[0], site[1])) return;
      }
    }

    // 2. bunker in the innermost ring we can hold
    const bunkerCost = w.structCost(this.player, ST.Bunker);
    let bunkerSite: [number, number] | null = null;
    if (builder && !busyBuilding && me.supplyUsed >= this.p.expandSupplyGate) {
      bunkerSite = this.findBunkerSite(w, army, myBunkers, enemies, cx, cy);
      if (bunkerSite && minerals >= bunkerCost) {
        if (w.issueBuild(this.player, builder.id, ST.Bunker, bunkerSite[0], bunkerSite[1])) return;
      }
    }

    // 3. support structures and Howitzers (Normal and Hard)
    if (this.p.useTowers && builder && !busyBuilding && w.time > 360) {
      const has = (t: StructType) => w.structures.some((s) => s.alive && s.owner === this.player && s.type === t);
      if (!has(ST.Sensor) && minerals >= 150 + bunkerCost * 0.3) {
        const site = this.findSite(w, ST.Sensor, myBunkers, enemies, ST.Sensor, cx, cy);
        if (site && w.issueBuild(this.player, builder.id, ST.Sensor, site[0], site[1])) return;
      }
      if (!has(ST.Shield) && myBunkers.length >= 2 && minerals >= 150 + bunkerCost * 0.3) {
        const site = this.findSite(w, ST.Shield, myBunkers, enemies, ST.Shield, cx, cy);
        if (site && w.issueBuild(this.player, builder.id, ST.Shield, site[0], site[1])) return;
      }
    }
    if (this.p.useHowitzers && builder && !busyBuilding && w.time > 300) {
      const tanks = army.filter((u) => u.type === UT.Howitzer).length;
      if (tanks < Math.min(4, myBunkers.length) && minerals >= BUILD.howitzerCost + bunkerCost * 0.5 &&
        me.supplyUsed + UNIT_STATS[UT.Howitzer].supply <= me.supplyCap) {
        if (w.issueProduce(this.player, builder.id, UT.Howitzer)) return;
      }
    }
    if (this.difficulty === 'hard' && builders.length < 2 && builder && !busyBuilding && minerals >= BUILD.builderCost + 200 && w.time > 240) {
      if (w.issueProduce(this.player, builder.id, UT.Builder)) return;
    }

    // 4. otherwise the cheapest upgrade, keeping a reserve toward the next bunker
    // spec: bunker first, otherwise upgrades. While a bunker site is available, keep saving toward it.
    const reserve = bunkerSite ? bunkerCost * this.p.saveRatio : 50;
    const types = new Set<UnitType>();
    for (const u of army) types.add(u.type);
    for (const b of myBunkers) types.add(RING_SPAWN[b.ring]);
    let cheapest: { id: string; cost: number } | null = null;
    const pool: Array<{ id: string; cost: number }> = [];
    for (const def of UPGRADES) {
      if (def.unit !== undefined && !types.has(def.unit)) continue;
      if (def.id === 'stim' && !types.has(UT.Trooper) && !types.has(UT.Brute)) continue;
      if (def.id === 'combatShield' && !types.has(UT.Trooper)) continue;
      if (def.id === 'nitro' && !types.has(UT.Raider)) continue;
      if (def.id === 'slow' && !types.has(UT.Brute)) continue;
      if ((def.id === 'siegeRange' || def.id === 'splash') && !types.has(UT.Howitzer)) continue;
      if (def.id === 'bunkerHp' && myBunkers.length < 2) continue;
      const cost = w.upgradeCostFor(this.player, def.id);
      if (cost < 0) continue;
      pool.push({ id: def.id, cost });
      if (!cheapest || cost < cheapest.cost) cheapest = { id: def.id, cost };
    }
    if (!pool.length) return;
    const pick = this.difficulty === 'easy' ? pool[Math.floor(w.rng.next() * pool.length)] : cheapest!;
    if (minerals - pick.cost >= reserve) w.issueUpgrade(this.player, pick.id);
  }

  /** Innermost ring with a free, explored, safe spot near what the AI already holds. */
  private findBunkerSite(w: World, army: Unit[], myBunkers: Structure[], enemies: Unit[], cx: number, cy: number): [number, number] | null {
    const armyValue = army.reduce((a, u) => a + this.value(w, u), 0);
    // army needed to "hold" each ring
    const need = [0, 6, 14, 24];
    let maxRing = 3;
    if (this.difficulty === 'easy' && w.time < 480) maxRing = 1;
    for (let ring = maxRing; ring >= 0; ring--) {
      if (army.length < need[ring]) continue;
      const site = this.searchSites(w, ST.Bunker, myBunkers, enemies, ring, cx, cy, armyValue);
      if (site) return site;
    }
    return null;
  }

  private findSite(w: World, type: StructType, myBunkers: Structure[], enemies: Unit[], purpose: number, cx: number, cy: number): [number, number] | null {
    if (purpose === ST.Shield || purpose === ST.Sensor) {
      // just behind the most forward bunker
      const fwd = nearest(myBunkers, MAP.size / 2, MAP.size / 2)!;
      return this.searchSites(w, type, [fwd], enemies, -1, fwd.x, fwd.y, Infinity, 12);
    }
    const homeB = nearest(myBunkers, this.home[0], this.home[1])!;
    return this.searchSites(w, type, [homeB], enemies, -1, homeB.x, homeB.y, Infinity, 16);
    void cx;
    void cy;
  }

  private searchSites(
    w: World, type: StructType, anchors: Structure[], enemies: Unit[], ring: number, cx: number, cy: number,
    armyValue: number, maxAnchorDist = 48,
  ): [number, number] | null {
    let best: [number, number] | null = null;
    let bestScore = Infinity;
    const step = 4;
    for (let y = 6; y <= MAP.size - 6; y += step) {
      for (let x = 6; x <= MAP.size - 6; x += step) {
        if (ring >= 0 && ringAt(x, y) !== ring) continue;
        const [sx, sy] = World.snap(type, x, y);
        let dAnchor = Infinity;
        for (const a of anchors) dAnchor = Math.min(dAnchor, Math.hypot(a.x - sx, a.y - sy));
        if (dAnchor > maxAnchorDist) continue;
        if (!w.fog.isExplored(this.player, sx, sy)) continue;
        // must be safe: no visible enemy army stronger than half of ours nearby, no visible enemy building close
        const threat = this.sumValue(w, enemies, sx, sy, 20);
        if (threat > armyValue * 0.5 + 2) continue;
        let enemyBuildingNear = false;
        for (const s of w.structures) {
          if (s.alive && s.owner !== this.player && w.structVisibilityFor(this.player, s) > 0 && Math.hypot(s.x - sx, s.y - sy) < 22) {
            enemyBuildingNear = true;
            break;
          }
        }
        if (enemyBuildingNear) continue;
        const score = Math.hypot(sx - cx, sy - cy) * 0.6 + dAnchor * 0.4 + Math.hypot(sx - this.home[0], sy - this.home[1]) * 0.15;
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
      if (b.order === Order.Build || b.order === Order.Channel) continue;
      // flee from nearby enemies toward the safest bunker
      const danger = this.sumValue(w, enemies, b.x, b.y, 10);
      if (danger > 2) {
        const safe = myBunkers.reduce((best, s) => {
          const v = this.sumValue(w, enemies, s.x, s.y, 16);
          return !best || v < best.v ? { s, v } : best;
        }, null as { s: Structure; v: number } | null);
        if (safe && Math.hypot(safe.s.x - b.x, safe.s.y - b.y) > 8) {
          w.issue({ t: 'move', player: this.player, units: [b.id], x: safe.s.x + safe.s.half + 2, y: safe.s.y, attack: false });
        }
        continue;
      }
      if (b.order === Order.Repair) continue;
      // repair the most damaged safe structure
      let worst: Structure | null = null;
      for (const s of w.structures) {
        if (!s.alive || s.owner !== this.player || (s.built && s.hp > s.maxHp * 0.8)) continue;
        if (this.sumValue(w, enemies, s.x, s.y, 14) > 1) continue;
        if (!worst || s.hp / s.maxHp < worst.hp / worst.maxHp) worst = s;
      }
      if (worst) {
        w.issueRepair(this.player, b.id, worst.id);
        continue;
      }
      // otherwise wait next to the bunker nearest home
      const homeB = nearest(myBunkers, this.home[0], this.home[1])!;
      if (b.order === Order.Idle && Math.hypot(homeB.x - b.x, homeB.y - b.y) > homeB.half + 6) {
        w.issue({
          t: 'move', player: this.player, units: [b.id],
          x: homeB.x + Math.sign(MAP.size / 2 - homeB.x) * (homeB.half + 2), y: homeB.y, attack: false,
        });
      }
    }
  }

  // ------------------------------------------------------------------ crystals

  private manageGrabbers(w: World, army: Unit[], enemies: Unit[]): void {
    // release grabbers that died, finished, or whose crystal vanished
    for (const [uid, ci] of this.grabbers) {
      const u = w.units[uid];
      const c = w.crystals[ci];
      if (!u.alive || u.owner !== this.player || !c.present && w.fog.isVisible(this.player, c.x, c.y) || u.order === Order.Idle) {
        this.grabbers.delete(uid);
      }
    }
    for (let i = 0; i < w.crystals.length; i++) {
      const c = w.crystals[i];
      if (w.fog.isVisible(this.player, c.x, c.y) && !c.present) this.crystalSeenEmpty[i] = w.tick;
    }
    if (this.grabbers.size >= this.p.crystalGrabbers) return;
    const taken = new Set(this.grabbers.values());
    // candidate crystals: visible and present, or explored and not seen empty for a full respawn time.
    // Pairs are assigned nearest first, so the crystal list order (which favors one side of the map)
    // does not decide who gets fed.
    const pairs: Array<{ ci: number; u: Unit; d: number }> = [];
    for (let i = 0; i < w.crystals.length; i++) {
      if (taken.has(i)) continue;
      const c = w.crystals[i];
      const visible = w.fog.isVisible(this.player, c.x, c.y);
      if (visible && !c.present) continue;
      if (!visible) {
        if (!w.fog.isExplored(this.player, c.x, c.y)) continue;
        const seen = this.crystalSeenEmpty[i];
        if (seen !== undefined && w.tick - seen < CRYSTALS[c.kind].respawn * SIM_HZ) continue;
      }
      if (this.sumValue(w, enemies, c.x, c.y, 15) > 2) continue;
      // nearest idle (or gathering) unit, preferring fast Raiders
      for (const u of army) {
        if (this.grabbers.has(u.id) || u.type === UT.Howitzer) continue;
        if (u.order !== Order.Idle && !(u.order === Order.AttackMove && u.target < 0 && this.mode === 'gather')) continue;
        const d = Math.hypot(u.x - c.x, u.y - c.y) / (u.type === UT.Raider ? 1.6 : 1);
        if (d < 40) pairs.push({ ci: i, u, d });
      }
    }
    pairs.sort((p, q) => p.d - q.d || p.ci - q.ci || p.u.id - q.u.id);
    for (const pr of pairs) {
      if (this.grabbers.size >= this.p.crystalGrabbers) break;
      if (taken.has(pr.ci) || this.grabbers.has(pr.u.id)) continue;
      const c = w.crystals[pr.ci];
      this.grabbers.set(pr.u.id, pr.ci);
      taken.add(pr.ci);
      w.issue({ t: 'move', player: this.player, units: [pr.u.id], x: c.x, y: c.y, attack: false });
    }
  }

  // ------------------------------------------------------------------ nuke

  private considerNuke(w: World, army: Unit[], enemies: Unit[]): void {
    if (w.nukeCooldownLeft(this.player) > 0) return;
    if (this.difficulty === 'easy' && w.time < 360) return;
    const R = NUKE.radius;
    let best: { x: number; y: number; score: number } | null = null;
    const consider = (x: number, y: number, bonus: number) => {
      // never its own army: own units inside the blast, or close enough to walk in during the warning
      const safety = R + 6;
      for (const u of army) if ((u.x - x) ** 2 + (u.y - y) ** 2 < safety * safety) return;
      for (const s of w.structures) {
        if (s.alive && s.owner === this.player && w.distToStruct(s, x, y) < R) return;
      }
      let score = bonus;
      for (const e of enemies) {
        const d = Math.hypot(e.x - x, e.y - y);
        if (d >= R) continue;
        const dmg = NUKE.damage * (1 - d / R);
        // moving units may escape during the warning; Hard leads its shots by aiming at clumps anyway
        const killChance = dmg >= e.hp ? 1 : dmg / e.hp;
        score += this.value(w, e) * killChance * (e.order === Order.Move && this.difficulty !== 'hard' ? 0.6 : 1);
      }
      if (!best || score > best.score) best = { x, y, score };
    };
    // sample enemy positions as clump centers
    const stride = Math.max(1, Math.floor(enemies.length / 40));
    for (let i = 0; i < enemies.length; i += stride) consider(enemies[i].x, enemies[i].y, 0);
    // low enemy bunkers the blast would finish
    for (const s of w.structures) {
      if (!s.alive || s.owner === this.player || s.type !== ST.Bunker) continue;
      if (w.structVisibilityFor(this.player, s) !== 1) continue;
      if (s.hp <= NUKE.damage * NUKE.structureMult * 0.95) consider(s.x, s.y, this.p.nukeMinValue * 2);
    }
    const b = best as { x: number; y: number; score: number } | null;
    if (b && b.score >= this.p.nukeMinValue) w.issueNuke(this.player, b.x, b.y);
  }
}

function nearest<T extends { x: number; y: number }>(list: T[], x: number, y: number): T | null {
  let best: T | null = null;
  let bd = Infinity;
  for (const s of list) {
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
