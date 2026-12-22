import {
  BUILD, COMBAT, COUNTERS, COUNTER_MULT, CRYSTALS, CRYSTAL_PICKUP_RADIUS, DT, LIMITS, MAP, MAX_PLAYERS, RING_SPAWN,
  NUKE, SHIELD, SIEGE, SIM_HZ, START, ST, STRUCT_STATS, SUPPLY, UNIT_STATS, UPGRADES, UPGRADE_EFFECTS, UT, upgradeCost,
  type Difficulty, type StructType, type UnitType,
} from '../config';
import { Order, Player, Projectile, Structure, Unit, type Crystal, type NukeStrike, type SimEvent } from './entities';
import { FlowFieldCache, type FlowField } from './flowfield';
import { Fog } from './fog';
import { bayAt, bayRect, buildMap, overlapsBay, ringAt, startPositions, withinOneTile, type MapData } from './map';
import { Rng } from './rng';
import { SpatialHash } from './spatial';

export interface WorldOptions {
  seed?: number;
  /** Difficulty per AI player; index 0 is ignored when the human plays. */
  difficulties?: Difficulty[];
  humanPlayer?: boolean;
  /** Gives Howitzers their deployable siege mode (SIEGE in config). Off by default: balance is unchanged. */
  siege?: boolean;
}

export type Command =
  | { t: 'move'; player: number; units: number[]; x: number; y: number; attack: boolean }
  | { t: 'attack'; player: number; units: number[]; target: number; isStruct: boolean }
  | { t: 'stop'; player: number; units: number[] }
  | { t: 'deploy'; player: number; units: number[]; on: boolean }
  | { t: 'rally'; player: number; x: number; y: number };

const counterTable: number[][] = (() => {
  const t = Array.from({ length: 6 }, () => Array(6).fill(1));
  for (const [a, d] of COUNTERS) t[a][d] = COUNTER_MULT;
  return t;
})();

export class World {
  readonly siege: boolean;
  readonly map: MapData;
  readonly rng: Rng;
  readonly players: Player[] = [];
  readonly structures: Structure[] = [];
  readonly units: Unit[] = [];
  readonly projectiles: Projectile[] = [];
  /** One past the highest pool index that has ever been alive. */
  unitHigh = 0;
  projHigh = 0;
  readonly events: SimEvent[] = [];
  readonly flow = new FlowFieldCache();
  readonly hash: SpatialHash;
  /** Flow cells blocked by rocks and structures. */
  blocked: Uint8Array;
  /** Structure id occupying each flow cell, or -1. */
  structCell: Int32Array;
  private rockCells: number[][];
  tick = 0;
  structVersion = 0;
  private blockedVersion = -1;
  winner = -1;
  private nextStructId = 0;
  private nextGroup = 1;
  private queue: Command[] = [];
  private freeUnits: number[] = [];
  private qbuf: Int32Array;
  readonly rallyGroup: number[] = [];
  readonly fog = new Fog();
  readonly nukes: NukeStrike[] = [];
  readonly crystals: Crystal[] = [];
  /** Completed shield towers per player, rebuilt when structures change. */
  private shieldTowers: Structure[][] = [[], [], [], []];
  private shieldVersion = -1;

  constructor(opts: WorldOptions = {}) {
    this.siege = opts.siege ?? false;
    this.rng = new Rng(opts.seed ?? MAP.seed);
    this.map = buildMap();
    for (let i = 0; i < LIMITS.maxUnits; i++) this.units.push(new Unit(i));
    for (let i = LIMITS.maxUnits - 1; i >= 0; i--) this.freeUnits.push(i);
    for (let i = 0; i < LIMITS.maxProjectiles; i++) this.projectiles.push(new Projectile());
    this.hash = new SpatialHash(MAP.size, MAP.hashCell, LIMITS.maxUnits);
    this.qbuf = new Int32Array(LIMITS.maxUnits);
    const fw = this.flow.w;
    this.blocked = new Uint8Array(fw * fw);
    this.structCell = new Int32Array(fw * fw).fill(-1);
    this.rockCells = Array.from({ length: fw * fw }, () => []);
    this.map.rocks.forEach((r, i) => {
      const reach = r.r + 1.5;
      const cs = MAP.flowCell;
      for (let cy = Math.max(0, Math.floor((r.y - reach) / cs)); cy <= Math.min(fw - 1, Math.floor((r.y + reach) / cs)); cy++) {
        for (let cx = Math.max(0, Math.floor((r.x - reach) / cs)); cx <= Math.min(fw - 1, Math.floor((r.x + reach) / cs)); cx++) {
          this.rockCells[cy * fw + cx].push(i);
        }
      }
    });

    const starts = startPositions();
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = new Player(i);
      p.minerals = START.minerals;
      p.isAI = i !== 0 || opts.humanPlayer === false;
      this.players.push(p);
      this.recomputeDerived(i);
      p.nukeReadyTick = Math.round(NUKE.firstReady * SIM_HZ);
      this.rallyGroup.push(this.nextGroup++);
      const [x, y] = starts[i];
      const b = this.addStructure(i, ST.Bunker, x, y, true);
      b.spawnTimer = 15; // first unit half a second in
      // the builder starts beside the bunker, on the side facing the map center
      const dir = Math.sign(MAP.size / 2 - x);
      const diry = Math.sign(MAP.size / 2 - y);
      this.spawnUnit(i, UT.Builder, x + dir * (b.half + 2), y + diry * (b.half + 2));
    }
    for (const c of this.map.crystalSites) this.crystals.push({ x: c.x, y: c.y, kind: c.kind, present: true, respawnAt: 0 });
    this.recountPlayers();
    this.rebuildBlocked();
    this.updateFog();
  }

  private updateFog(): void {
    this.fog.update(this.units, this.unitHigh, this.structures, this.players.map((p) => p.alive));
  }

  get time(): number {
    return this.tick / SIM_HZ;
  }

  // ------------------------------------------------------------------ structures

  addStructure(owner: number, type: StructType, x: number, y: number, built: boolean): Structure {
    const st = STRUCT_STATS[type];
    const s = new Structure(this.nextStructId++, owner, type, x, y, st.size / 2, st.hp, built);
    s.ring = ringAt(x, y);
    if (!built) s.hp = Math.max(1, st.hp * BUILD.constructionStartHpFrac);
    this.structures.push(s);
    this.structVersion++;
    return s;
  }

  structById(id: number): Structure | undefined {
    // ids are assigned sequentially and never reused, so the array index matches the id
    const s = this.structures[id];
    return s && s.id === id ? s : undefined;
  }

  recountPlayers(): void {
    for (const p of this.players) {
      p.bunkerCount = 0;
      p.supplyCap = SUPPLY.base;
    }
    for (const s of this.structures) {
      if (!s.alive) continue;
      const p = this.players[s.owner];
      if (s.type === ST.Bunker) {
        p.bunkerCount++;
        if (s.built) p.supplyCap += SUPPLY.perBunker;
      } else if (s.type === ST.Depot && s.built) {
        p.supplyCap += SUPPLY.perDepot;
      }
    }
    for (const p of this.players) p.supplyCap = Math.min(SUPPLY.max, p.supplyCap);
  }

  private rebuildBlocked(): void {
    const fw = this.flow.w;
    const cs = MAP.flowCell;
    this.blocked.set(this.map.staticBlocked);
    this.structCell.fill(-1);
    for (const s of this.structures) {
      if (!s.alive) continue;
      const x0 = Math.max(0, Math.floor((s.x - s.half) / cs));
      const x1 = Math.min(fw - 1, Math.floor((s.x + s.half - 0.001) / cs));
      const y0 = Math.max(0, Math.floor((s.y - s.half) / cs));
      const y1 = Math.min(fw - 1, Math.floor((s.y + s.half - 0.001) / cs));
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          this.blocked[cy * fw + cx] = 1;
          this.structCell[cy * fw + cx] = s.id;
        }
      }
    }
    this.blockedVersion = this.structVersion;
  }

  getField(x: number, y: number): FlowField {
    if (this.blockedVersion !== this.structVersion) this.rebuildBlocked();
    return this.flow.get(x, y, this.blocked, this.structVersion, this.tick);
  }

  // ------------------------------------------------------------------ unit stats with upgrades

  /**
   * Per-player derived unit stats, recomputed only when that player buys an upgrade,
   * so hot loops never do string lookups.
   */
  private derived: Array<{
    hp: number[]; damage: number[]; range: number[]; speed: number[]; cooldown: number[];
    splash: number[]; acquire: number[]; armorLevels: number[]; slow: number; bunkerHp: number;
  }> = [];

  private recomputeDerived(owner: number): void {
    const p = this.players[owner];
    const E = UPGRADE_EFFECTS;
    const d = {
      hp: [] as number[], damage: [] as number[], range: [] as number[], speed: [] as number[], cooldown: [] as number[],
      splash: [] as number[], acquire: [] as number[], armorLevels: [] as number[], slow: COMBAT.slowFactor, bunkerHp: 0,
    };
    for (let t = 0; t < UNIT_STATS.length; t++) {
      const st = UNIT_STATS[t];
      let hp = st.hp;
      let speed = st.speed;
      let cd = st.cooldown;
      let range = st.range;
      let splash = st.splash;
      if (t === UT.Trooper && p.level('combatShield')) hp += E.combatShieldHp;
      if (t === UT.Raider && p.level('nitro')) speed *= E.nitroSpeed;
      if ((t === UT.Trooper || t === UT.Brute) && p.level('stim')) cd /= E.stimAttackSpeed;
      if (t === UT.Howitzer && p.level('siegeRange')) range += E.siegeRangeBonus;
      if (t === UT.Howitzer && p.level('splash')) splash += E.splashBonus;
      d.hp.push(hp);
      d.damage.push(st.damage + st.weaponPerLevel * p.level(`w${t}`));
      d.range.push(range);
      d.speed.push(speed);
      d.cooldown.push(Math.max(1, Math.round(cd * SIM_HZ)));
      d.splash.push(splash);
      d.acquire.push(Math.max(COMBAT.acquireMin, range + COMBAT.acquireExtra));
      d.armorLevels.push(st.armorPerLevel * p.level(`a${t}`));
    }
    if (p.level('slow')) d.slow = COMBAT.slowFactorUpgraded;
    d.bunkerHp = E.bunkerHpPerLevel * p.level('bunkerHp');
    this.derived[owner] = d;
  }

  maxHp(owner: number, type: UnitType): number {
    return this.derived[owner].hp[type];
  }
  unitDamage(owner: number, type: UnitType): number {
    return this.derived[owner].damage[type];
  }
  unitArmor(owner: number, type: UnitType): number {
    return UNIT_STATS[type].armor + this.derived[owner].armorLevels[type];
  }
  unitRange(owner: number, type: UnitType): number {
    return this.derived[owner].range[type];
  }
  unitSpeed(owner: number, type: UnitType): number {
    return this.derived[owner].speed[type];
  }
  unitCooldownTicks(owner: number, type: UnitType): number {
    return this.derived[owner].cooldown[type];
  }
  unitSplash(owner: number, type: UnitType): number {
    return this.derived[owner].splash[type];
  }
  structMaxHp(owner: number, type: StructType): number {
    return STRUCT_STATS[type].hp + (type === ST.Bunker ? this.derived[owner].bunkerHp : 0);
  }
  acquireRadius(owner: number, type: UnitType): number {
    return this.derived[owner].acquire[type];
  }

  // ------------------------------------------------------------------ units

  spawnUnit(owner: number, type: UnitType, x: number, y: number): Unit | null {
    const id = this.freeUnits.pop();
    if (id === undefined) return null;
    const u = this.units[id];
    const st = UNIT_STATS[type];
    u.alive = true;
    u.owner = owner;
    u.type = type;
    u.x = u.px = x;
    u.y = u.py = y;
    u.vx = u.vy = 0;
    u.facing = Math.atan2(MAP.size / 2 - y, MAP.size / 2 - x);
    u.hp = this.maxHp(owner, type);
    u.radius = this.siege && type === UT.Howitzer ? SIEGE.radius : st.radius;
    u.cooldown = 0;
    u.slowUntil = 0;
    u.slowFactor = 1;
    u.order = Order.Idle;
    u.field = null;
    u.group = 0;
    u.groupSize = 1;
    u.arrived = true;
    u.anchorX = x;
    u.anchorY = y;
    u.target = -1;
    u.targetIsStruct = false;
    u.forcedTarget = false;
    u.acquirePhase = id % COMBAT.acquireEveryTicks;
    u.lastHitTick = -9999;
    u.stuckTicks = 0;
    u.buildType = -1;
    u.buildSite = -1;
    u.channelLeft = 0;
    u.task = 0;
    u.siege = u.pSiege = u.siegeGoal = 0;
    u.turret = u.pTurret = u.pFacing = u.facing;
    u.turnError = 0;
    u.lastShotTick = u.lastTargetTick = -9999;
    if (id + 1 > this.unitHigh) this.unitHigh = id + 1;
    const p = this.players[owner];
    p.supplyUsed += st.supply;
    if (type !== UT.Builder) p.stats.unitsSpawned++;
    return u;
  }

  private releaseUnit(u: Unit): void {
    u.alive = false;
    u.field = null;
    this.players[u.owner].supplyUsed -= UNIT_STATS[u.type].supply;
    this.freeUnits.push(u.id);
  }

  killUnit(u: Unit, killer: number): void {
    if (!u.alive) return;
    const st = UNIT_STATS[u.type];
    let bounty = 0;
    if (killer >= 0 && killer !== u.owner) {
      bounty = st.bounty;
      this.addMinerals(killer, bounty);
      this.players[killer].stats.kills++;
    }
    this.players[u.owner].stats.losses++;
    this.events.push({ t: 'death', owner: u.owner, type: u.type, x: u.x, y: u.y, killer, bounty });
    this.releaseUnit(u);
  }

  addMinerals(player: number, amount: number): void {
    const p = this.players[player];
    p.minerals += amount;
    p.stats.mineralsEarned += amount;
  }

  /** Orders a unit to move (or attack-move) along a shared flow field. */
  private orderMove(u: Unit, x: number, y: number, attack: boolean, field: FlowField, group: number, groupSize: number): void {
    u.order = attack ? Order.AttackMove : Order.Move;
    u.goalX = x;
    u.goalY = y;
    u.field = field;
    u.group = group;
    u.groupSize = groupSize;
    u.arrived = false;
    u.target = -1;
    u.forcedTarget = false;
    u.stuckTicks = 0;
  }

  private setIdle(u: Unit): void {
    u.order = Order.Idle;
    u.field = null;
    u.arrived = true;
    u.anchorX = u.x;
    u.anchorY = u.y;
    if (u.forcedTarget) {
      u.target = -1;
      u.forcedTarget = false;
    }
  }

  // ------------------------------------------------------------------ commands

  issue(cmd: Command): void {
    this.queue.push(cmd);
  }

  private applyCommand(cmd: Command): void {
    const p = this.players[cmd.player];
    if (!p || !p.alive) return;
    switch (cmd.t) {
      case 'move': {
        const ids = cmd.units.filter((id) => {
          const u = this.units[id];
          return u && u.alive && u.owner === cmd.player;
        });
        if (!ids.length) return;
        const x = clamp(cmd.x, 0.5, MAP.size - 0.5);
        const y = clamp(cmd.y, 0.5, MAP.size - 0.5);
        const field = this.getField(x, y);
        const group = this.nextGroup++;
        for (const id of ids) {
          const u = this.units[id];
          if (u.type === UT.Builder) this.cancelBuilderTask(u);
          this.orderMove(u, x, y, cmd.attack && u.type !== UT.Builder, field, group, ids.length);
        }
        break;
      }
      case 'attack': {
        const valid = cmd.isStruct
          ? this.structById(cmd.target)?.alive
          : this.units[cmd.target]?.alive;
        if (!valid) return;
        for (const id of cmd.units) {
          const u = this.units[id];
          if (!u || !u.alive || u.owner !== cmd.player || u.type === UT.Builder) continue;
          u.order = cmd.isStruct ? Order.AttackStruct : Order.AttackUnit;
          u.target = cmd.target;
          u.targetIsStruct = cmd.isStruct;
          u.forcedTarget = true;
          u.field = null;
          u.arrived = false;
        }
        break;
      }
      case 'stop': {
        for (const id of cmd.units) {
          const u = this.units[id];
          if (!u || !u.alive || u.owner !== cmd.player) continue;
          if (u.type === UT.Builder) this.cancelBuilderTask(u);
          u.target = -1;
          u.forcedTarget = false;
          this.setIdle(u);
        }
        break;
      }
      case 'deploy': {
        if (!this.siege) return;
        for (const id of cmd.units) {
          const u = this.units[id];
          if (!u || !u.alive || u.owner !== cmd.player || u.type !== UT.Howitzer) continue;
          const goal = cmd.on ? 1 : 0;
          if (u.siegeGoal !== goal) {
            u.siegeGoal = goal;
            this.events.push({ t: 'siege', owner: u.owner, unit: u.id, x: u.x, y: u.y, deploy: cmd.on });
          }
          u.target = -1;
          u.forcedTarget = false;
          this.setIdle(u);
        }
        break;
      }
      case 'rally': {
        p.rallyX = clamp(cmd.x, 0.5, MAP.size - 0.5);
        p.rallyY = clamp(cmd.y, 0.5, MAP.size - 0.5);
        this.rallyGroup[cmd.player] = this.nextGroup++;
        break;
      }
    }
  }

  /** Cancels a builder's current job, refunding a build that was never placed. */
  cancelBuilderTask(u: Unit): void {
    if (u.order === Order.Build && u.buildSite < 0 && u.buildType >= 0) {
      this.players[u.owner].minerals += u.task; // task holds the reserved cost while walking to the site
    }
    if (u.order === Order.Channel && u.channelLeft > 0 && u.buildType >= 0) {
      const p = this.players[u.owner];
      p.minerals += u.buildType === UT.Howitzer ? BUILD.howitzerCost : BUILD.builderCost;
      p.supplyUsed -= UNIT_STATS[u.buildType].supply; // reserved supply
    }
    u.buildType = -1;
    u.buildSite = -1;
    u.channelLeft = 0;
    u.task = 0;
    if (u.order === Order.Build || u.order === Order.Repair || u.order === Order.Channel) u.order = Order.Idle;
  }

  // ------------------------------------------------------------------ simulation step

  step(): void {
    this.tick++;
    if (this.queue.length) {
      const q = this.queue;
      this.queue = [];
      for (const c of q) this.applyCommand(c);
    }
    if (this.blockedVersion !== this.structVersion) this.rebuildBlocked();
    this.rebuildHash();
    this.updateBunkers();
    this.updateUnits();
    this.resolveCollisions();
    this.updateProjectiles();
    this.updateNukes();
    this.updateCrystals();
    if (this.tick % 3 === 0) this.updateFog();
    this.updateBuilderReplacement();
    this.checkElimination();
  }

  private rebuildHash(): void {
    const h = this.hash;
    h.clear();
    const units = this.units;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = units[i];
      if (u.alive) h.insert(i, u.x, u.y);
    }
  }

  private updateBunkers(): void {
    for (const s of this.structures) {
      if (!s.alive || !s.built || s.type !== ST.Bunker) continue;
      const p = this.players[s.owner];
      const type = RING_SPAWN[s.ring];
      const st = UNIT_STATS[type];
      if (s.spawnTimer > 0) s.spawnTimer--;
      if (s.spawnTimer > 0) continue;
      if (p.supplyUsed + st.supply > p.supplyCap) continue; // paused at cap
      // spawn on the bunker edge facing the rally point (or the map center)
      const tx = p.rallyX >= 0 ? p.rallyX : MAP.size / 2;
      const ty = p.rallyY >= 0 ? p.rallyY : MAP.size / 2;
      let ax = tx - s.x;
      let ay = ty - s.y;
      const al = Math.hypot(ax, ay) || 1;
      ax /= al;
      ay /= al;
      const jitter = (this.rng.next() - 0.5) * 1.6;
      const ex = s.x + ax * (s.half + st.radius + 0.6) - ay * jitter * s.half;
      const ey = s.y + ay * (s.half + st.radius + 0.6) + ax * jitter * s.half;
      const u = this.spawnUnit(s.owner, type, clamp(ex, 1, MAP.size - 1), clamp(ey, 1, MAP.size - 1));
      if (!u) continue;
      s.spawnTimer = Math.round(st.spawnInterval * SIM_HZ);
      s.spawnCount++;
      this.events.push({ t: 'spawn', owner: s.owner, type, x: u.x, y: u.y });
      if (p.rallyX >= 0) {
        this.orderMove(u, p.rallyX, p.rallyY, true, this.getField(p.rallyX, p.rallyY), this.rallyGroup[s.owner], 30);
      } else {
        // gather just outside the bunker toward the center
        const gx = s.x + ax * (s.half + 5);
        const gy = s.y + ay * (s.half + 5);
        this.orderMove(u, gx, gy, true, this.getField(gx, gy), this.rallyGroup[s.owner] + 100000 * (s.id + 1), 20);
      }
    }
  }

  /** Distance from a point to a structure's footprint edge (0 if inside). */
  distToStruct(s: Structure, x: number, y: number): number {
    const dx = Math.max(Math.abs(x - s.x) - s.half, 0);
    const dy = Math.max(Math.abs(y - s.y) - s.half, 0);
    return Math.hypot(dx, dy);
  }

  /** Finds the nearest enemy unit within radius, or -1. */
  findEnemyUnit(owner: number, x: number, y: number, radius: number): number {
    const n = this.hash.query(x, y, radius, this.qbuf);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (v.owner === owner || !v.alive) continue;
      const d = (v.x - x) ** 2 + (v.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = v.id;
      }
    }
    return best;
  }

  /** Finds the nearest enemy structure whose footprint is within radius, or -1. */
  findEnemyStruct(owner: number, x: number, y: number, radius: number): number {
    const fw = this.flow.w;
    const cs = MAP.flowCell;
    const r = radius + 0.01;
    const x0 = Math.max(0, Math.floor((x - r) / cs));
    const x1 = Math.min(fw - 1, Math.floor((x + r) / cs));
    const y0 = Math.max(0, Math.floor((y - r) / cs));
    const y1 = Math.min(fw - 1, Math.floor((y + r) / cs));
    let best = -1;
    let bestD = Infinity;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const sid = this.structCell[cy * fw + cx];
        if (sid < 0 || sid === best) continue;
        const s = this.structures[sid];
        if (!s.alive || s.owner === owner) continue;
        const d = this.distToStruct(s, x, y);
        if (d <= radius && d < bestD) {
          bestD = d;
          best = sid;
        }
      }
    }
    return best;
  }

  private updateUnits(): void {
    const units = this.units;
    const tick = this.tick;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = units[i];
      if (!u.alive) continue;
      u.px = u.x;
      u.py = u.y;
      if (u.cooldown > 0) u.cooldown--;
      if (u.type === UT.Builder) {
        this.updateBuilder(u);
        continue;
      }
      if (this.siege && u.type === UT.Howitzer) this.updateSiegeHowitzer(u, tick);
      else this.updateCombatUnit(u, tick);
    }
  }

  private updateBuilder(u: Unit): void {
    const speed = this.unitSpeed(u.owner, u.type) * (u.slowUntil > this.tick ? u.slowFactor : 1);
    switch (u.order) {
      case Order.Build:
        this.builderBuild(u, speed);
        return;
      case Order.Repair:
        this.builderRepair(u, speed);
        return;
      case Order.Channel:
        u.vx = u.vy = 0;
        if (--u.channelLeft <= 0) this.finishChannel(u);
        return;
      case Order.Idle:
        u.vx = u.vy = 0;
        // idle builders repair damaged structures nearby
        if ((this.tick + u.id) % 30 === 0) {
          const r = BUILD.autoRepairRadius;
          for (const s of this.structures) {
            if (!s.alive || s.owner !== u.owner || s.hp >= s.maxHp) continue;
            if (this.distToStruct(s, u.x, u.y) > r) continue;
            u.order = Order.Repair;
            u.target = s.id;
            u.targetIsStruct = true;
            u.field = null;
            break;
          }
        }
        return;
      default:
        this.moveAlongOrder(u, speed);
    }
  }

  /**
   * Picks a standing point just outside a footprint that is in build range and on open ground,
   * nearest to the builder. Avoids aiming into narrow slots between buildings or map edges.
   */
  private approachPoint(u: Unit, x: number, y: number, half: number): [number, number] {
    const off = half + Math.min(1.4, BUILD.buildRange * 0.6);
    let bx = clamp(u.x, x - half - 1, x + half + 1);
    let by = clamp(u.y, y - half - 1, y + half + 1);
    let best = Infinity;
    const n = 24;
    for (let i = 0; i < n; i++) {
      // walk the square perimeter at distance `off`
      const t = (i / n) * 4;
      const side = t | 0;
      const f = (t - side) * 2 - 1;
      const px = x + (side === 0 ? f * off : side === 1 ? off : side === 2 ? -f * off : -off);
      const py = y + (side === 0 ? -off : side === 1 ? f * off : side === 2 ? off : -f * off);
      if (px < 1 || py < 1 || px > MAP.size - 1 || py > MAP.size - 1) continue;
      if (this.blocked[this.flow.cellOf(px, py)]) continue;
      const d = (px - u.x) ** 2 + (py - u.y) ** 2;
      if (d < best) {
        best = d;
        bx = px;
        by = py;
      }
    }
    return [bx, by];
  }

  /** Moves a builder toward a structure footprint until it is within build range. Returns true when in range. */
  private builderApproach(u: Unit, x: number, y: number, half: number, speed: number): boolean {
    const dx = Math.max(Math.abs(u.x - x) - half, 0);
    const dy = Math.max(Math.abs(u.y - y) - half, 0);
    if (Math.hypot(dx, dy) <= BUILD.buildRange) {
      u.vx = u.vy = 0;
      u.stuckTicks = 0;
      return true;
    }
    if (this.blockedVersion !== this.structVersion) this.rebuildBlocked();
    const [ax, ay] = this.approachPoint(u, x, y, half);
    if (!u.field || u.field.version !== this.structVersion || Math.abs(u.goalX - ax) > 1 || Math.abs(u.goalY - ay) > 1) {
      if (!u.field || u.field.version !== this.structVersion || this.tick % 10 === u.id % 10) {
        u.field = this.getField(ax, ay);
        u.goalX = ax;
        u.goalY = ay;
      }
    }
    const c = this.flow.cellOf(u.x, u.y);
    let mx = ax - u.x;
    let my = ay - u.y;
    const d = Math.hypot(mx, my) || 1;
    if (d > MAP.flowCell * 1.5 && u.field && (u.field.dirX[c] || u.field.dirY[c])) {
      mx = u.field.dirX[c];
      my = u.field.dirY[c];
    } else {
      mx /= d;
      my /= d;
    }
    u.vx = mx * speed;
    u.vy = my * speed;
    u.facing = Math.atan2(my, mx);
    u.x += u.vx * DT;
    u.y += u.vy * DT;
    // stuck tracking uses last tick's net movement (collisions push the builder back after this)
    const moved = Math.hypot(u.x - u.px, u.y - u.py);
    if (moved < speed * DT * 0.25) u.stuckTicks++;
    else if (u.stuckTicks > 0) u.stuckTicks--;
    return false;
  }

  private builderBuild(u: Unit, speed: number): void {
    const type = u.buildType as StructType;
    if (u.buildSite < 0) {
      const half = STRUCT_STATS[type].size / 2;
      if (!this.builderApproach(u, u.anchorX, u.anchorY, half, speed)) {
        if (u.stuckTicks > BUILD.stuckGiveUpSeconds * SIM_HZ) {
          this.events.push({ t: 'error', owner: u.owner, msg: "Builder can't reach that spot" });
          this.cancelBuilderTask(u);
          this.setIdle(u);
        }
        return;
      }
      const err = this.placementError(u.owner, type, u.anchorX, u.anchorY, true);
      if (err) {
        this.events.push({ t: 'error', owner: u.owner, msg: `Can't build here: ${err}` });
        this.cancelBuilderTask(u);
        this.setIdle(u);
        return;
      }
      const s = this.addStructure(u.owner, type, u.anchorX, u.anchorY, false);
      s.maxHp = this.structMaxHp(u.owner, type);
      s.hp = Math.max(1, s.maxHp * BUILD.constructionStartHpFrac);
      u.buildSite = s.id;
      u.task = 0;
      this.recountPlayers();
      return;
    }
    const s = this.structures[u.buildSite];
    if (!s || !s.alive) {
      this.cancelBuilderTask(u);
      this.setIdle(u);
      return;
    }
    if (!this.builderApproach(u, s.x, s.y, s.half, speed)) return;
    this.construct(u, s);
  }

  /** Advances construction of an unfinished structure by one tick. */
  private construct(u: Unit, s: Structure): void {
    const st = STRUCT_STATS[s.type];
    const step = 1 / (st.buildTime * SIM_HZ);
    s.progress = Math.min(1, s.progress + step);
    s.hp = Math.min(s.maxHp, s.hp + s.maxHp * (1 - BUILD.constructionStartHpFrac) * step);
    u.facing = Math.atan2(s.y - u.y, s.x - u.x);
    if (s.progress >= 1) {
      s.built = true;
      s.spawnTimer = 30;
      const p = this.players[s.owner];
      if (s.type === ST.Bunker) p.stats.bunkersBuilt++;
      this.events.push({ t: 'built', owner: s.owner, type: s.type, x: s.x, y: s.y });
      this.recountPlayers();
      this.structVersion++;
      this.cancelBuilderTask(u);
      this.setIdle(u);
    }
  }

  private builderRepair(u: Unit, speed: number): void {
    const s = this.structures[u.target];
    if (!s || !s.alive || s.owner !== u.owner || (s.built && s.hp >= s.maxHp)) {
      u.target = -1;
      this.setIdle(u);
      return;
    }
    if (!this.builderApproach(u, s.x, s.y, s.half, speed)) return;
    if (!s.built) {
      this.construct(u, s);
      return;
    }
    s.hp = Math.min(s.maxHp, s.hp + BUILD.repairRate / SIM_HZ);
    u.facing = Math.atan2(s.y - u.y, s.x - u.x);
  }

  private finishChannel(u: Unit): void {
    const type = u.buildType as UnitType;
    const p = this.players[u.owner];
    p.supplyUsed -= UNIT_STATS[type].supply; // release the reservation; spawnUnit re-adds it
    const a = u.facing;
    const nu = this.spawnUnit(u.owner, type, clamp(u.x + Math.cos(a) * 2, 1, MAP.size - 1), clamp(u.y + Math.sin(a) * 2, 1, MAP.size - 1));
    if (nu) this.events.push({ t: 'spawn', owner: u.owner, type, x: nu.x, y: nu.y });
    u.buildType = -1;
    u.channelLeft = 0;
    this.setIdle(u);
  }

  private updateCrystals(): void {
    if (this.tick % 3 !== 0) return;
    for (const c of this.crystals) {
      if (!c.present) {
        if (this.tick >= c.respawnAt) c.present = true;
        continue;
      }
      const n = this.hash.query(c.x, c.y, CRYSTAL_PICKUP_RADIUS + 1, this.qbuf);
      let taker = -1;
      let best = Infinity;
      for (let k = 0; k < n; k++) {
        const u = this.units[this.qbuf[k]];
        if (!u.alive) continue;
        const d = Math.hypot(u.x - c.x, u.y - c.y) - u.radius;
        if (d <= CRYSTAL_PICKUP_RADIUS && d < best) {
          best = d;
          taker = u.owner;
        }
      }
      if (taker < 0) taker = this.groupCrystalTaker(c.x, c.y);
      if (taker < 0) continue;
      const def = CRYSTALS[c.kind];
      c.present = false;
      c.respawnAt = this.tick + Math.round(def.respawn * SIM_HZ);
      this.addMinerals(taker, def.value);
      this.players[taker].stats.crystalsCollected++;
      this.events.push({ t: 'crystal', owner: taker, x: c.x, y: c.y, value: def.value, kind: c.kind });
    }
  }

  /** How close a unit in a group of this size must get to its move goal to count as arrived. */
  static arriveRadius(groupSize: number): number {
    return 0.6 + Math.sqrt(groupSize) * 0.55;
  }

  /**
   * A group ordered onto a crystal stops in a blob around the point, so nobody may touch it. If a
   * unit's move goal is on the crystal and it has arrived (within its group's arrival radius),
   * it collects the crystal anyway.
   */
  private groupCrystalTaker(cx: number, cy: number): number {
    const maxR = World.arriveRadius(LIMITS.maxUnits) + 1;
    const n = this.hash.query(cx, cy, Math.min(maxR, 12), this.qbuf);
    let taker = -1;
    let best = Infinity;
    for (let k = 0; k < n; k++) {
      const u = this.units[this.qbuf[k]];
      if (!u.alive || (u.order !== Order.Move && u.order !== Order.AttackMove && u.order !== Order.Idle)) continue;
      if (Math.hypot(u.goalX - cx, u.goalY - cy) > CRYSTAL_PICKUP_RADIUS) continue;
      const d = Math.hypot(u.x - u.goalX, u.y - u.goalY);
      if (d <= World.arriveRadius(u.groupSize) + 0.5 && d < best) {
        best = d;
        taker = u.owner;
      }
    }
    return taker;
  }

  /** A player with bunkers but no builder gets a free replacement after a delay, so nobody soft-locks. */
  private updateBuilderReplacement(): void {
    if (this.tick % 15 !== 0) return;
    const has = [false, false, false, false];
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (u.alive && (u.type === UT.Builder || (u.order === Order.Channel && u.buildType === UT.Builder))) has[u.owner] = true;
    }
    for (const p of this.players) {
      if (!p.alive || has[p.id]) {
        p.noBuilderSince = -1;
        continue;
      }
      if (p.noBuilderSince < 0) p.noBuilderSince = this.tick;
      if (this.tick - p.noBuilderSince < BUILD.replacementBuilderDelay * SIM_HZ) continue;
      const home = this.structures.find((s) => s.alive && s.built && s.owner === p.id && s.type === ST.Bunker);
      if (!home) continue;
      const u = this.spawnUnit(p.id, UT.Builder, home.x, home.y + home.half + 1.5);
      if (u) this.events.push({ t: 'spawn', owner: p.id, type: UT.Builder, x: u.x, y: u.y });
      p.noBuilderSince = -1;
    }
  }

  private checkElimination(): void {
    if (this.winner >= 0) return;
    let changed = false;
    for (const p of this.players) {
      if (!p.alive || p.bunkerCount > 0) continue;
      p.alive = false;
      p.eliminatedTick = this.tick;
      changed = true;
      // remaining units die (no bounty) and remaining structures crumble
      for (let i = 0; i < this.unitHigh; i++) {
        const u = this.units[i];
        if (u.alive && u.owner === p.id) {
          this.events.push({ t: 'death', owner: u.owner, type: u.type, x: u.x, y: u.y, killer: -1, bounty: 0 });
          this.players[p.id].stats.losses++;
          this.releaseUnit(u);
        }
      }
      for (const s of this.structures) {
        if (s.alive && s.owner === p.id) this.destroyStruct(s, -1);
      }
      let by = -1;
      for (const s of this.structures) if (s.lastKiller !== undefined && s.owner === p.id && s.type === ST.Bunker) by = s.lastKiller;
      this.events.push({ t: 'eliminated', player: p.id, by });
    }
    if (changed) {
      const alive = this.players.filter((p) => p.alive);
      if (alive.length <= 1) {
        this.winner = alive.length ? alive[0].id : -1;
        this.events.push({ t: 'gameOver', winner: this.winner });
      }
    }
  }

  private targetValid(u: Unit): boolean {
    if (u.target < 0) return false;
    if (u.targetIsStruct) {
      const s = this.structures[u.target];
      return !!s && s.alive && s.owner !== u.owner;
    }
    const v = this.units[u.target];
    return v.alive && v.owner !== u.owner;
  }

  private updateCombatUnit(u: Unit, tick: number): void {
    const owner = u.owner;
    const type = u.type;
    const range = this.unitRange(owner, type);
    const acquire = this.acquireRadius(owner, type);
    let speed = this.unitSpeed(owner, type);
    if (u.slowUntil > tick) speed *= u.slowFactor;

    if (!this.targetValid(u)) {
      if (u.forcedTarget) {
        u.forcedTarget = false;
        u.target = -1;
        this.setIdle(u);
      }
      u.target = -1;
    }

    // Auto acquisition for idle and attack-moving units (and units whose explicit target died).
    const canAcquire = u.order === Order.Idle || u.order === Order.AttackMove;
    if (canAcquire && (tick + u.acquirePhase) % COMBAT.acquireEveryTicks === 0) {
      const curIsUnitInRange = u.target >= 0 && !u.targetIsStruct &&
        this.unitEdgeDist(u, this.units[u.target]) <= range;
      if (!curIsUnitInRange) {
        const e = this.findEnemyUnit(owner, u.x, u.y, acquire);
        if (e >= 0) {
          u.target = e;
          u.targetIsStruct = false;
        } else if (u.target < 0) {
          const s = this.findEnemyStruct(owner, u.x, u.y, acquire);
          if (s >= 0) {
            u.target = s;
            u.targetIsStruct = true;
          }
        }
      }
    }

    if (u.target >= 0) {
      let tx: number;
      let ty: number;
      let dist: number;
      if (u.targetIsStruct) {
        const s = this.structures[u.target];
        tx = clamp(u.x, s.x - s.half, s.x + s.half);
        ty = clamp(u.y, s.y - s.half, s.y + s.half);
        dist = Math.hypot(tx - u.x, ty - u.y) - u.radius;
      } else {
        const v = this.units[u.target];
        tx = v.x;
        ty = v.y;
        dist = this.unitEdgeDist(u, v);
      }
      // Auto targets are dropped if they run too far away.
      if (!u.forcedTarget && dist > acquire + 4) {
        u.target = -1;
      } else if (u.order === Order.Idle && !u.forcedTarget &&
        (u.x - u.anchorX) ** 2 + (u.y - u.anchorY) ** 2 > COMBAT.idleLeash ** 2) {
        // leash: idle units go back to their post instead of chasing forever
        u.target = -1;
        this.orderMove(u, u.anchorX, u.anchorY, false, this.getField(u.anchorX, u.anchorY), this.nextGroup++, 1);
        u.order = Order.Move;
      } else if (dist <= range) {
        u.vx = 0;
        u.vy = 0;
        u.facing = Math.atan2(ty - u.y, tx - u.x);
        if (u.cooldown <= 0) this.fire(u, tx, ty);
        return;
      } else {
        // chase: straight line when close, flow field when far (forced targets across the map)
        let dx = tx - u.x;
        let dy = ty - u.y;
        if (dist > 14 && u.forcedTarget) {
          if (!u.field || u.field.version !== this.structVersion || u.goalX !== tx || u.goalY !== ty) {
            if (tick % 15 === u.id % 15 || !u.field) {
              u.field = this.getField(tx, ty);
              u.goalX = tx;
              u.goalY = ty;
            }
          }
          const c = this.flow.cellOf(u.x, u.y);
          if (u.field && (u.field.dirX[c] || u.field.dirY[c])) {
            dx = u.field.dirX[c];
            dy = u.field.dirY[c];
          }
        }
        const l = Math.hypot(dx, dy) || 1;
        u.vx = (dx / l) * speed;
        u.vy = (dy / l) * speed;
        u.facing = Math.atan2(u.vy, u.vx);
        u.x += u.vx * DT;
        u.y += u.vy * DT;
        return;
      }
    }

    this.moveAlongOrder(u, speed);
  }

  /** Follows the unit's flow field toward its goal and handles arrival. */
  moveAlongOrder(u: Unit, speed: number): void {
    if (u.order !== Order.Move && u.order !== Order.AttackMove) {
      u.vx = 0;
      u.vy = 0;
      return;
    }
    const gx = u.goalX - u.x;
    const gy = u.goalY - u.y;
    const d = Math.hypot(gx, gy);
    const arriveR = World.arriveRadius(u.groupSize);
    if (d < arriveR || u.arrived) {
      this.setIdle(u);
      u.vx = 0;
      u.vy = 0;
      return;
    }
    if (u.field && u.field.version !== this.structVersion) u.field = this.getField(u.goalX, u.goalY);
    let dx: number;
    let dy: number;
    const c = this.flow.cellOf(u.x, u.y);
    if (d < MAP.flowCell * 2.5 || !u.field || (!u.field.dirX[c] && !u.field.dirY[c])) {
      dx = gx / d;
      dy = gy / d;
    } else {
      dx = u.field.dirX[c];
      dy = u.field.dirY[c];
    }
    u.vx = dx * speed;
    u.vy = dy * speed;
    u.facing = Math.atan2(dy, dx);
    u.x += u.vx * DT;
    u.y += u.vy * DT;
    // stuck detection: crowded destinations make units jostle forever otherwise
    const moved = Math.hypot(u.x - u.px, u.y - u.py);
    if (moved < speed * DT * 0.25) u.stuckTicks += 2;
    else if (u.stuckTicks > 0) u.stuckTicks--;
    if (u.stuckTicks > SIM_HZ * 4 && d < arriveR * 3) u.arrived = true;
  }

  unitEdgeDist(a: Unit, b: Unit): number {
    return Math.hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius;
  }

  private fire(u: Unit, tx: number, ty: number): void {
    const p = this.allocProjectile();
    u.cooldown = this.unitCooldownTicks(u.owner, u.type);
    const st = UNIT_STATS[u.type];
    this.events.push({ t: 'shot', owner: u.owner, type: u.type, x: u.x, y: u.y, tx, ty, unit: u.id });
    if (!p) return;
    p.alive = true;
    p.owner = u.owner;
    p.srcType = u.type;
    const muzzle = u.radius * 1.1;
    const a = u.facing;
    p.x = p.px = u.x + Math.cos(a) * muzzle;
    p.y = p.py = u.y + Math.sin(a) * muzzle;
    p.tx = tx;
    p.ty = ty;
    p.target = u.target;
    p.targetIsStruct = u.targetIsStruct;
    p.speed = st.projectileSpeed;
    p.damage = this.unitDamage(u.owner, u.type);
    p.splash = this.unitSplash(u.owner, u.type);
    p.sx = p.x;
    p.sy = p.y;
    p.launchHeight = p.arcHeight = 0;
  }

  // ------------------------------------------------------------------ Howitzer siege mode

  isDeployed(u: Unit): boolean {
    return u.siegeGoal === 1 && u.siege >= 1;
  }

  /** Range of a siege Howitzer in either mode, upgrades included. */
  siegeRange(owner: number, deployed: boolean): number {
    const mode = deployed ? SIEGE.deployed : SIEGE.mobile;
    return mode.range + this.unitRange(owner, UT.Howitzer) - UNIT_STATS[UT.Howitzer].range;
  }

  /** Nearest enemy unit whose edge lies between two distances from this unit's edge, or -1. */
  private findUnitInBand(u: Unit, min: number, max: number): number {
    const n = this.hash.query(u.x, u.y, max + u.radius + SIEGE.radius, this.qbuf);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (!v.alive || v.owner === u.owner) continue;
      const d = this.unitEdgeDist(u, v);
      if (d >= min && d <= max && d < bestD) {
        bestD = d;
        best = v.id;
      }
    }
    return best;
  }

  /**
   * One tick of a Howitzer in a siege world. It moves and fires like any unit while packed. Deploying
   * and packing drive `siege` between 0 and 1 and can be reversed at any point. Move orders pack it up
   * first, so a player never has to remember to undeploy.
   */
  private updateSiegeHowitzer(u: Unit, tick: number): void {
    u.pSiege = u.siege;
    u.pTurret = u.turret;
    u.pFacing = u.facing;
    if (!this.targetValid(u)) {
      if (u.forcedTarget) this.setIdle(u);
      u.target = -1;
    }

    const wantsMove = u.order === Order.Move || u.order === Order.AttackMove;
    if (wantsMove && u.siegeGoal === 1) this.packUp(u);
    if (u.siegeGoal === 1) u.siege = Math.min(1, u.siege + DT / SIEGE.deployTime);
    else u.siege = Math.max(0, u.siege - DT / SIEGE.packTime);

    const anchored = u.siegeGoal === 1 || u.siege > 0;
    const stowing = anchored && u.siegeGoal === 0; // the gun folds forward and ignores targets until it is packed
    const mode = u.siegeGoal === 1 ? SIEGE.deployed : SIEGE.mobile;
    const range = this.siegeRange(u.owner, u.siegeGoal === 1);

    if ((u.order === Order.Idle || u.order === Order.AttackMove) && (tick + u.acquirePhase) % COMBAT.acquireEveryTicks === 0) {
      const d = u.target >= 0 ? this.targetDist(u) : Infinity;
      if (u.targetIsStruct || d > range || d < mode.minRange) {
        // an anchored gun only looks at what it can hit; a packed one also closes in on nearby enemies
        const reach = anchored ? range : Math.max(COMBAT.acquireMin, range + COMBAT.acquireExtra);
        const e = this.findUnitInBand(u, mode.minRange, reach);
        if (e >= 0) {
          u.target = e;
          u.targetIsStruct = false;
        } else {
          u.target = this.findEnemyStruct(u.owner, u.x, u.y, reach + u.radius);
          u.targetIsStruct = u.target >= 0;
        }
      }
    }

    let aim = u.siegeGoal === 1 ? u.turret : u.facing; // packed guns rest facing forward
    let chase = false;
    if (u.target >= 0) {
      const [tx, ty] = this.targetPoint(u);
      const dist = this.targetDist(u);
      const inRange = dist <= range && dist >= mode.minRange;
      if (u.forcedTarget && dist > range) {
        if (u.siegeGoal === 1) this.packUp(u);
        chase = true;
      } else if (!u.forcedTarget && dist > range) {
        const far = dist > range + COMBAT.acquireExtra + 4;
        const strayed = u.order === Order.Idle && (u.x - u.anchorX) ** 2 + (u.y - u.anchorY) ** 2 > COMBAT.idleLeash ** 2;
        if (anchored || far || strayed) u.target = -1;
        else chase = true;
        if (strayed) this.orderMove(u, u.anchorX, u.anchorY, false, this.getField(u.anchorX, u.anchorY), this.nextGroup++, 1);
      }
      if (u.target >= 0) {
        const [px, py] = this.turretPivot(u);
        if (!stowing) aim = Math.atan2(ty - py, tx - px);
        u.lastTargetTick = tick;
        const ready = u.siegeGoal === 1 ? u.siege >= 1 : u.siege <= 0;
        if (inRange && !stowing) {
          u.turret = turnToward(u.turret, aim, mode.turretRate * DT);
          u.vx = u.vy = 0;
          if (ready && u.cooldown <= 0 && Math.abs(angleDiff(u.turret, aim)) <= SIEGE.aimTolerance) this.fireSiege(u, tx, ty, mode);
          return;
        }
      }
    }
    u.turret = turnToward(u.turret, aim, (stowing ? SIEGE.deployed : mode).turretRate * DT);

    if (anchored) {
      u.vx = u.vy = 0;
      return;
    }
    const slowed = u.slowUntil > tick ? u.slowFactor : 1;
    const speed = SIEGE.speed * slowed * Math.max(SIEGE.minTurnSpeed, Math.cos(u.turnError));
    const heading = u.facing;
    if (chase) this.driveToward(u, speed);
    else this.moveAlongOrder(u, speed);
    // the hull swings around instead of snapping, and slows down while it does
    u.turnError = u.vx || u.vy ? angleDiff(heading, Math.atan2(u.vy, u.vx)) : 0;
    u.facing = u.vx || u.vy ? turnToward(heading, Math.atan2(u.vy, u.vx), SIEGE.hullTurnRate * DT) : heading;
  }

  private packUp(u: Unit): void {
    u.siegeGoal = 0;
    this.events.push({ t: 'siege', owner: u.owner, unit: u.id, x: u.x, y: u.y, deploy: false });
  }

  private turretPivot(u: Unit): [number, number] {
    return [u.x + Math.cos(u.facing) * SIEGE.turretX, u.y + Math.sin(u.facing) * SIEGE.turretX];
  }

  private targetPoint(u: Unit): [number, number] {
    if (!u.targetIsStruct) return [this.units[u.target].x, this.units[u.target].y];
    const s = this.structures[u.target];
    return [clamp(u.x, s.x - s.half, s.x + s.half), clamp(u.y, s.y - s.half, s.y + s.half)];
  }

  private targetDist(u: Unit): number {
    if (!u.targetIsStruct) return this.unitEdgeDist(u, this.units[u.target]);
    const [tx, ty] = this.targetPoint(u);
    return Math.hypot(tx - u.x, ty - u.y) - u.radius;
  }

  /** Straight at the target when close, along a flow field when it is far away. */
  private driveToward(u: Unit, speed: number): void {
    const [tx, ty] = this.targetPoint(u);
    let dx = tx - u.x;
    let dy = ty - u.y;
    if (Math.hypot(dx, dy) > 14) {
      if (!u.field || ((u.field.version !== this.structVersion || u.goalX !== tx || u.goalY !== ty) && this.tick % 15 === u.id % 15)) {
        u.field = this.getField(tx, ty);
        u.goalX = tx;
        u.goalY = ty;
      }
      const c = this.flow.cellOf(u.x, u.y);
      if (u.field.dirX[c] || u.field.dirY[c]) {
        dx = u.field.dirX[c];
        dy = u.field.dirY[c];
      }
    }
    const l = Math.hypot(dx, dy) || 1;
    u.vx = (dx / l) * speed;
    u.vy = (dy / l) * speed;
    u.x += u.vx * DT;
    u.y += u.vy * DT;
  }

  private fireSiege(u: Unit, tx: number, ty: number, mode: typeof SIEGE.mobile): void {
    const base = UNIT_STATS[UT.Howitzer];
    u.cooldown = Math.round(mode.cooldown * SIM_HZ);
    u.lastShotTick = this.tick;
    const [px, py] = this.turretPivot(u);
    const sx = px + Math.cos(u.turret) * mode.muzzle;
    const sy = py + Math.sin(u.turret) * mode.muzzle;
    if (!u.targetIsStruct) {
      // aimed at the ground where the target is heading, so fast units can still dodge
      const v = this.units[u.target];
      const flight = Math.hypot(tx - sx, ty - sy) / mode.projectileSpeed;
      tx = clamp(tx + v.vx * flight * SIEGE.lead, 0, MAP.size);
      ty = clamp(ty + v.vy * flight * SIEGE.lead, 0, MAP.size);
    }
    this.events.push({ t: 'shot', owner: u.owner, type: u.type, x: sx, y: sy, tx, ty, unit: u.id });
    const p = this.allocProjectile();
    if (!p) return;
    p.alive = true;
    p.owner = u.owner;
    p.srcType = u.type;
    p.x = p.px = p.sx = sx;
    p.y = p.py = p.sy = sy;
    p.tx = tx;
    p.ty = ty;
    p.target = u.targetIsStruct ? u.target : -1;
    p.targetIsStruct = u.targetIsStruct;
    p.speed = mode.projectileSpeed;
    p.damage = mode.damage + this.unitDamage(u.owner, u.type) - base.damage;
    p.splash = mode.splash + this.unitSplash(u.owner, u.type) - base.splash;
    p.launchHeight = mode.muzzleHeight;
    p.arcHeight = Math.hypot(tx - sx, ty - sy) * mode.arc;
  }

  private allocProjectile(): Projectile | null {
    const ps = this.projectiles;
    for (let i = 0; i < ps.length; i++) {
      if (!ps[i].alive) {
        if (i + 1 > this.projHigh) this.projHigh = i + 1;
        return ps[i];
      }
    }
    return null;
  }

  private updateProjectiles(): void {
    const ps = this.projectiles;
    let high = 0;
    for (let i = 0; i < this.projHigh; i++) {
      const p = ps[i];
      if (!p.alive) continue;
      high = i + 1;
      p.px = p.x;
      p.py = p.y;
      // home in on unit targets
      if (p.target >= 0 && !p.targetIsStruct) {
        const v = this.units[p.target];
        if (v.alive) {
          p.tx = v.x;
          p.ty = v.y;
        } else if (p.splash <= 0) {
          p.alive = false;
          continue;
        } else {
          p.target = -1;
        }
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const stepLen = p.speed * DT;
      if (d <= stepLen) {
        p.x = p.tx;
        p.y = p.ty;
        p.alive = false;
        this.impact(p);
      } else {
        p.x += (dx / d) * stepLen;
        p.y += (dy / d) * stepLen;
      }
    }
    this.projHigh = high;
  }

  private impact(p: Projectile): void {
    if (p.splash > 0) {
      this.events.push({ t: 'hit', x: p.x, y: p.y, splash: p.splash, owner: p.owner, type: p.srcType, arc: p.arcHeight > 0 });
      const n = this.hash.query(p.x, p.y, p.splash + (this.siege ? SIEGE.radius : 1.2), this.qbuf);
      for (let k = 0; k < n; k++) {
        const v = this.units[this.qbuf[k]];
        if (!v.alive || v.owner === p.owner) continue; // no friendly fire
        const d = Math.hypot(v.x - p.x, v.y - p.y) - v.radius;
        if (d > p.splash) continue;
        const falloff = d <= p.splash * 0.4 ? 1 : 0.5;
        this.damageUnit(v, p.damage * falloff, p.owner, p.srcType);
      }
      if (p.targetIsStruct && p.target >= 0) {
        const s = this.structures[p.target];
        if (s.alive && s.owner !== p.owner) this.damageStruct(s, p.damage, p.owner);
      }
      return;
    }
    this.events.push({ t: 'hit', x: p.x, y: p.y, splash: 0, owner: p.owner, type: p.srcType, arc: false });
    if (p.target < 0) return;
    if (p.targetIsStruct) {
      const s = this.structures[p.target];
      if (s && s.alive) this.damageStruct(s, p.damage, p.owner);
    } else {
      const v = this.units[p.target];
      if (v.alive) this.damageUnit(v, p.damage, p.owner, p.srcType);
    }
  }

  /** Armor bonus from friendly shield towers at a position. */
  auraArmor(owner: number, x: number, y: number): number {
    if (this.shieldVersion !== this.structVersion) {
      this.shieldTowers = [[], [], [], []];
      for (const s of this.structures) {
        if (s.alive && s.built && s.type === ST.Shield) this.shieldTowers[s.owner].push(s);
      }
      this.shieldVersion = this.structVersion;
    }
    const r2 = SHIELD.radius * SHIELD.radius;
    for (const s of this.shieldTowers[owner]) {
      if (s.alive && (s.x - x) ** 2 + (s.y - y) ** 2 <= r2) return SHIELD.armor;
    }
    return 0;
  }

  damageUnit(v: Unit, base: number, attacker: number, srcType: UnitType): void {
    const mult = counterTable[srcType][v.type];
    const st = UNIT_STATS[v.type];
    const levels = this.derived[v.owner].armorLevels[v.type] + this.auraArmor(v.owner, v.x, v.y);
    const dmg = Math.max(COMBAT.minDamage, base * mult - st.armor) / (1 + COMBAT.armorScale * levels);
    v.hp -= dmg;
    v.lastHitTick = this.tick;
    if (srcType === UT.Brute) {
      v.slowUntil = this.tick + Math.round(COMBAT.slowDuration * SIM_HZ);
      v.slowFactor = this.bruteSlowFactor(attacker);
    }
    if (v.hp <= 0) this.killUnit(v, attacker);
  }

  bruteSlowFactor(owner: number): number {
    return this.derived[owner].slow;
  }

  damageStruct(s: Structure, base: number, attacker: number): void {
    const dmg = Math.max(COMBAT.minDamage, base - STRUCT_STATS[s.type].armor) * COMBAT.structureDamageMult /
      (1 + COMBAT.armorScale * this.auraArmor(s.owner, s.x, s.y));
    s.hp -= dmg;
    if (this.tick - s.lastHitTick > SIM_HZ * 8) {
      this.events.push({ t: 'underAttack', owner: s.owner, x: s.x, y: s.y });
    }
    s.lastHitTick = this.tick;
    if (s.hp <= 0) this.destroyStruct(s, attacker);
  }

  destroyStruct(s: Structure, killer: number): void {
    if (!s.alive) return;
    s.alive = false;
    s.hp = 0;
    s.lastKiller = killer;
    const st = STRUCT_STATS[s.type];
    let bounty = 0;
    if (killer >= 0 && killer !== s.owner) {
      bounty = st.bounty;
      this.addMinerals(killer, bounty);
      this.players[killer].stats.structuresDestroyed++;
    }
    if (s.type === ST.Bunker) this.players[s.owner].stats.bunkersLost++;
    this.events.push({ t: 'structDeath', owner: s.owner, type: s.type, x: s.x, y: s.y, killer, bounty, size: s.half });
    this.structVersion++;
    this.recountPlayers();
  }


  // ------------------------------------------------------------------ visibility and builder API (filled in later stages)

  unitVisibleTo(player: number, u: Unit): boolean {
    return u.owner === player || this.fog.isVisible(player, u.x, u.y) || this.fog.sensed(player, u.x, u.y);
  }

  structVisibilityFor(player: number, s: Structure): 0 | 1 | 2 {
    if (s.owner === player || this.fog.footprintVisible(player, s)) return 1;
    return this.fog.known[player].has(s.id) ? 2 : 0;
  }

  /** A player currently holding the center watchtower, or -1. */
  watchtowerController(): number {
    return this.fog.towerHolders.indexOf(true);
  }

  /** Snaps a structure center so its footprint lies on whole world units. */
  static snap(type: StructType, x: number, y: number): [number, number] {
    const size = STRUCT_STATS[type].size;
    const off = (size % 2) / 2;
    return [Math.round(x - off) + off, Math.round(y - off) + off];
  }

  issueBuild(player: number, builder: number, struct: number, x: number, y: number): boolean {
    const p = this.players[player];
    const u = this.units[builder];
    const type = struct as StructType;
    if (!p.alive || !u || !u.alive || u.owner !== player || u.type !== UT.Builder) return false;
    [x, y] = World.snap(type, x, y);
    const err = this.placementError(player, type, x, y);
    if (err) {
      this.events.push({ t: 'error', owner: player, msg: err });
      return false;
    }
    const cost = this.structCost(player, type);
    if (p.minerals < cost) {
      this.events.push({ t: 'error', owner: player, msg: `Not enough minerals (${cost} needed)` });
      return false;
    }
    this.cancelBuilderTask(u);
    p.minerals -= cost;
    u.order = Order.Build;
    u.buildType = type;
    u.buildSite = -1;
    u.task = cost; // reserved cost, refunded if cancelled before placement
    u.anchorX = x;
    u.anchorY = y;
    u.field = null;
    u.target = -1;
    return true;
  }

  issueRepair(player: number, builder: number, struct: number): boolean {
    const u = this.units[builder];
    const s = this.structById(struct);
    if (!u || !u.alive || u.owner !== player || u.type !== UT.Builder || !s || !s.alive || s.owner !== player) return false;
    this.cancelBuilderTask(u);
    u.order = Order.Repair;
    u.target = s.id;
    u.targetIsStruct = true;
    u.field = null;
    return true;
  }

  issueNuke(player: number, x: number, y: number): boolean {
    const p = this.players[player];
    if (!p.alive) return false;
    let hasBuilder = false;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (u.alive && u.owner === player && u.type === UT.Builder) {
        hasBuilder = true;
        break;
      }
    }
    if (!hasBuilder) {
      this.events.push({ t: 'error', owner: player, msg: 'You need a builder to call a nuke' });
      return false;
    }
    if (this.tick < p.nukeReadyTick) {
      this.events.push({ t: 'error', owner: player, msg: `Nuke ready in ${Math.ceil((p.nukeReadyTick - this.tick) / SIM_HZ)}s` });
      return false;
    }
    x = clamp(x, 0, MAP.size);
    y = clamp(y, 0, MAP.size);
    this.nukes.push({ owner: player, x, y, launchTick: this.tick, detonateTick: this.tick + Math.round(NUKE.warning * SIM_HZ) });
    p.nukeReadyTick = this.tick + Math.round(NUKE.cooldown * SIM_HZ);
    p.stats.nukes++;
    this.events.push({ t: 'nukeLaunch', owner: player, x, y });
    return true;
  }

  private updateNukes(): void {
    for (let k = this.nukes.length - 1; k >= 0; k--) {
      const n = this.nukes[k];
      if (this.tick < n.detonateTick) continue;
      this.nukes.splice(k, 1);
      this.detonate(n.owner, n.x, n.y);
    }
  }

  /** 7,500 damage at the center, falling linearly to zero at the edge. Hits everything, including the caster. */
  detonate(owner: number, x: number, y: number): void {
    const R = NUKE.radius;
    this.events.push({ t: 'nukeBlast', owner, x, y });
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (!u.alive) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d >= R) continue;
      u.hp -= NUKE.damage * (1 - d / R);
      u.lastHitTick = this.tick;
      if (u.hp <= 0) this.killUnit(u, owner);
    }
    for (const s of this.structures) {
      if (!s.alive) continue;
      const d = this.distToStruct(s, x, y);
      if (d >= R) continue;
      s.hp -= NUKE.damage * (1 - d / R) * NUKE.structureMult;
      s.lastHitTick = this.tick;
      if (s.hp <= 0) this.destroyStruct(s, owner);
    }
  }

  issueProduce(player: number, builder: number, unitType: UnitType): boolean {
    const p = this.players[player];
    const u = this.units[builder];
    if (!p.alive || !u || !u.alive || u.owner !== player || u.type !== UT.Builder) return false;
    if (unitType !== UT.Howitzer && unitType !== UT.Builder) return false;
    const cost = unitType === UT.Howitzer ? BUILD.howitzerCost : BUILD.builderCost;
    const supply = UNIT_STATS[unitType].supply;
    if (p.minerals < cost) {
      this.events.push({ t: 'error', owner: player, msg: `Not enough minerals (${cost} needed)` });
      return false;
    }
    if (p.supplyUsed + supply > p.supplyCap) {
      this.events.push({ t: 'error', owner: player, msg: 'Not enough supply. Build a supply depot.' });
      return false;
    }
    this.cancelBuilderTask(u);
    p.minerals -= cost;
    p.supplyUsed += supply; // reserve supply while producing
    u.order = Order.Channel;
    u.buildType = unitType;
    u.channelLeft = Math.round((unitType === UT.Howitzer ? BUILD.howitzerTime : BUILD.builderTime) * SIM_HZ);
    u.vx = u.vy = 0;
    u.field = null;
    return true;
  }

  issueUpgrade(player: number, id: string): boolean {
    const p = this.players[player];
    const def = UPGRADES.find((u) => u.id === id);
    if (!p.alive || !def) return false;
    const lvl = p.level(id);
    if (lvl >= def.maxLevel) return false;
    const cost = upgradeCost(def, lvl);
    if (p.minerals < cost) {
      this.events.push({ t: 'error', owner: player, msg: `Not enough minerals (${cost} needed)` });
      return false;
    }
    p.minerals -= cost;
    p.upgrades[id] = lvl + 1;
    const oldBunkerBonus = this.derived[player].bunkerHp;
    const oldTrooperHp = this.derived[player].hp[UT.Trooper];
    this.recomputeDerived(player);
    // health upgrades apply instantly to existing units and bunkers
    const hpGain = this.derived[player].hp[UT.Trooper] - oldTrooperHp;
    if (hpGain > 0) {
      for (let i = 0; i < this.unitHigh; i++) {
        const u = this.units[i];
        if (u.alive && u.owner === player && u.type === UT.Trooper) u.hp += hpGain;
      }
    }
    const bunkerGain = this.derived[player].bunkerHp - oldBunkerBonus;
    if (bunkerGain > 0) {
      for (const s of this.structures) {
        if (!s.alive || s.owner !== player || s.type !== ST.Bunker) continue;
        s.maxHp += bunkerGain;
        s.hp += bunkerGain;
      }
    }
    this.events.push({ t: 'upgrade', owner: player, id, level: lvl + 1 });
    return true;
  }

  /** Current price of an upgrade for a player, or -1 if maxed / unknown. */
  upgradeCostFor(player: number, id: string): number {
    const def = UPGRADES.find((u) => u.id === id);
    if (!def) return -1;
    const lvl = this.players[player].level(id);
    return lvl >= def.maxLevel ? -1 : upgradeCost(def, lvl);
  }

  structCost(player: number, type: StructType): number {
    if (type !== ST.Bunker) return STRUCT_STATS[type].cost;
    // bunkers get pricier with every bunker owned, including ones a builder is on the way to place
    let pending = 0;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (u.alive && u.owner === player && u.order === Order.Build && u.buildSite < 0 && u.buildType === ST.Bunker) pending++;
    }
    return STRUCT_STATS[ST.Bunker].cost + BUILD.bunkerCostStep * Math.max(0, this.players[player].bunkerCount + pending - 1);
  }

  /** Seconds until the player's nuke is ready (0 = ready). */
  nukeCooldownLeft(player: number): number {
    return Math.max(0, (this.players[player].nukeReadyTick - this.tick) / SIM_HZ);
  }

  /** Placement check for a structure footprint centred at (x, y). Returns an error message or ''. */
  placementError(player: number, type: StructType, x: number, y: number, ignorePending = false): string {
    const half = STRUCT_STATS[type].size / 2;
    const gap = BUILD.structGap;
    if (x - half < 1 || y - half < 1 || x + half > MAP.size - 1 || y + half > MAP.size - 1) return 'Too close to the map edge';
    if (overlapsBay(x, y, half + 0.5)) return 'Upgrade bays are off limits';
    if (type === ST.Bunker && MAP.bunkerWithinTile && !withinOneTile(x, y, half)) return 'A bunker must fit inside one tile';
    const c = MAP.size / 2;
    if (Math.max(Math.abs(x - c), Math.abs(y - c)) < half + 4) return 'Too close to the watchtower';
    for (const r of this.map.rocks) {
      const qx = clamp(r.x, x - half, x + half);
      const qy = clamp(r.y, y - half, y + half);
      if (Math.hypot(r.x - qx, r.y - qy) < r.r + 0.6) return 'Blocked by rocks';
    }
    for (const s of this.structures) {
      if (!s.alive) continue;
      if (Math.abs(s.x - x) < s.half + half + gap && Math.abs(s.y - y) < s.half + half + gap) return 'Too close to another building';
      if (type === ST.Bunker && s.type === ST.Bunker && Math.hypot(s.x - x, s.y - y) < BUILD.bunkerSpacing) return 'Too close to another bunker';
    }
    if (!ignorePending) {
      // other builders already heading to a nearby site
      for (let i = 0; i < this.unitHigh; i++) {
        const u = this.units[i];
        if (!u.alive || u.order !== Order.Build || u.buildSite >= 0) continue;
        const oh = STRUCT_STATS[u.buildType].size / 2;
        if (Math.abs(u.anchorX - x) < oh + half + gap && Math.abs(u.anchorY - y) < oh + half + gap) return 'Another building is planned here';
        if (type === ST.Bunker && u.buildType === ST.Bunker && Math.hypot(u.anchorX - x, u.anchorY - y) < BUILD.bunkerSpacing) return 'Too close to another bunker';
      }
    }
    if (!this.fog.isExplored(player, x, y)) return 'You have not explored this area';
    return '';
  }

  // ------------------------------------------------------------------ collisions

  private resolveCollisions(): void {
    const units = this.units;
    const buf = this.qbuf;
    const strength = COMBAT.separationStrength;
    const fw = this.flow.w;
    const cs = MAP.flowCell;
    const rocks = this.map.rocks;
    const maxR = this.siege ? SIEGE.radius : 1.2;
    for (let i = 0; i < this.unitHigh; i++) {
      const a = units[i];
      if (!a.alive) continue;
      const n = this.hash.query(a.x, a.y, a.radius + maxR, buf);
      const aStill = a.vx === 0 && a.vy === 0;
      for (let k = 0; k < n; k++) {
        const j = buf[k];
        if (j <= i) continue;
        const b = units[j];
        if (!b.alive) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const rr = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-4) {
          // identical positions: nudge apart deterministically
          dx = ((i * 7919 + j) % 13) / 13 - 0.5;
          dy = ((j * 104729 + i) % 11) / 11 - 0.5;
          d = Math.hypot(dx, dy) || 1;
        }
        const overlap = (rr - d) * strength;
        const nx = dx / d;
        const ny = dy / d;
        // units that are standing still (shooting or idle) are pushed less than moving ones
        const bStill = b.vx === 0 && b.vy === 0;
        let wa = 0.5;
        let wb = 0.5;
        if (aStill && !bStill) {
          wa = 0.25;
          wb = 0.75;
        } else if (bStill && !aStill) {
          wa = 0.75;
          wb = 0.25;
        }
        if (this.siege && (a.siege > 0 || b.siege > 0) && !(a.siege > 0 && b.siege > 0)) {
          // a gun dug into the ground does not budge; the other unit goes around
          wa = a.siege > 0 ? 0 : 1;
          wb = 1 - wa;
        }
        a.x -= nx * overlap * wa;
        a.y -= ny * overlap * wa;
        b.x += nx * overlap * wb;
        b.y += ny * overlap * wb;
        // arrival spreads through a crowd: touching an arrived groupmate near the goal means arrived
        if (a.group === b.group && a.group !== 0) {
          if (b.arrived && !a.arrived && (a.order === Order.Move || a.order === Order.AttackMove)) {
            if (Math.hypot(a.goalX - a.x, a.goalY - a.y) < 1 + Math.sqrt(a.groupSize) * 1.3) a.arrived = true;
          } else if (a.arrived && !b.arrived && (b.order === Order.Move || b.order === Order.AttackMove)) {
            if (Math.hypot(b.goalX - b.x, b.goalY - b.y) < 1 + Math.sqrt(b.groupSize) * 1.3) b.arrived = true;
          }
        }
      }
    }
    // static obstacles and map bounds
    for (let i = 0; i < this.unitHigh; i++) {
      const u = units[i];
      if (!u.alive) continue;
      const cx = clamp((u.x / cs) | 0, 0, fw - 1);
      const cy = clamp((u.y / cs) | 0, 0, fw - 1);
      for (const ri of this.rockCells[cy * fw + cx]) {
        const r = rocks[ri];
        const dx = u.x - r.x;
        const dy = u.y - r.y;
        const rr = r.r + u.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 1e-3;
          u.x = r.x + (dx / d) * rr;
          u.y = r.y + (dy / d) * rr;
        }
      }
      // watchtower base
      {
        const c = MAP.size / 2;
        const dx = u.x - c;
        const dy = u.y - c;
        const rr = 1.8 + u.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 1e-3;
          u.x = c + (dx / d) * rr;
          u.y = c + (dy / d) * rr;
        }
      }
      // structures in the 3x3 neighbouring cells
      for (let oy = -2; oy <= 2; oy++) {
        const yy = cy + oy;
        if (yy < 0 || yy >= fw) continue;
        for (let ox = -2; ox <= 2; ox++) {
          const xx = cx + ox;
          if (xx < 0 || xx >= fw) continue;
          const sid = this.structCell[yy * fw + xx];
          if (sid < 0) continue;
          const s = this.structures[sid];
          if (!s.alive) continue;
          pushOutOfRect(u, s.x, s.y, s.half);
        }
      }
      // upgrade bays are cut out of the playfield
      if (bayAt(u.x, u.y) >= 0 || bayAt(u.x - u.radius, u.y - u.radius) >= 0 || bayAt(u.x + u.radius, u.y + u.radius) >= 0 ||
        bayAt(u.x - u.radius, u.y + u.radius) >= 0 || bayAt(u.x + u.radius, u.y - u.radius) >= 0) {
        for (let p = 0; p < 4; p++) pushOutOfBay(u, bayRect(p));
      }
      u.x = clamp(u.x, u.radius, MAP.size - u.radius);
      u.y = clamp(u.y, u.radius, MAP.size - u.radius);
    }
  }
}

/** Pushes a unit out of a corner rectangle along the shorter way back onto the playfield. */
function pushOutOfBay(u: Unit, r: [number, number, number, number]): void {
  const [x0, y0, x1, y1] = r;
  if (x1 <= x0) return;
  const rad = u.radius;
  if (u.x + rad <= x0 || u.x - rad >= x1 || u.y + rad <= y0 || u.y - rad >= y1) return;
  // the bay touches two map edges; only its two inner sides lead back to the playfield
  const outs: Array<[number, number]> = [];
  if (x0 > 0) outs.push([x0 - rad, u.y]);
  if (x1 < MAP.size) outs.push([x1 + rad, u.y]);
  if (y0 > 0) outs.push([u.x, y0 - rad]);
  if (y1 < MAP.size) outs.push([u.x, y1 + rad]);
  let best = outs[0];
  let bd = Infinity;
  for (const o of outs) {
    const d = Math.abs(o[0] - u.x) + Math.abs(o[1] - u.y);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  u.x = best[0];
  u.y = best[1];
}

function pushOutOfRect(u: Unit, sx: number, sy: number, half: number): void {
  const qx = clamp(u.x, sx - half, sx + half);
  const qy = clamp(u.y, sy - half, sy + half);
  let dx = u.x - qx;
  let dy = u.y - qy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= u.radius * u.radius) return;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    u.x = qx + (dx / d) * u.radius;
    u.y = qy + (dy / d) * u.radius;
    return;
  }
  // center inside the rectangle: push out through the nearest side
  dx = u.x - sx;
  dy = u.y - sy;
  const px = half - Math.abs(dx);
  const py = half - Math.abs(dy);
  if (px < py) u.x = sx + Math.sign(dx || 1) * (half + u.radius);
  else u.y = sy + Math.sign(dy || 1) * (half + u.radius);
}

/** Signed shortest turn from angle a to angle b, in (-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

function turnToward(from: number, to: number, maxStep: number): number {
  const d = angleDiff(from, to);
  return Math.abs(d) <= maxStep ? to : from + Math.sign(d) * maxStep;
}

export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}
