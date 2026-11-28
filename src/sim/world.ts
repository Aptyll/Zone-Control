import {
  BUILD, COMBAT, COUNTERS, COUNTER_MULT, DT, LIMITS, MAP, MAX_PLAYERS, RING_SPAWN, SIM_HZ, START, ST,
  STRUCT_STATS, SUPPLY, UNIT_STATS, UT, type Difficulty, type StructType, type UnitType,
} from '../config';
import { Order, Player, Projectile, Structure, Unit, type NukeStrike, type SimEvent } from './entities';
import { FlowFieldCache, type FlowField } from './flowfield';
import { buildMap, ringAt, startPositions, type MapData } from './map';
import { Rng } from './rng';
import { SpatialHash } from './spatial';

export interface WorldOptions {
  seed?: number;
  /** Difficulty per AI player; index 0 is ignored when the human plays. */
  difficulties?: Difficulty[];
  humanPlayer?: boolean;
}

export type Command =
  | { t: 'move'; player: number; units: number[]; x: number; y: number; attack: boolean }
  | { t: 'attack'; player: number; units: number[]; target: number; isStruct: boolean }
  | { t: 'stop'; player: number; units: number[] }
  | { t: 'rally'; player: number; x: number; y: number };

const counterTable: number[][] = (() => {
  const t = Array.from({ length: 6 }, () => Array(6).fill(1));
  for (const [a, d] of COUNTERS) t[a][d] = COUNTER_MULT;
  return t;
})();

export class World {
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
  /** Fog of war (stage 5). Null means everything is visible. */
  fog: { isVisible(player: number, x: number, y: number): boolean } | null = null;
  readonly nukes: NukeStrike[] = [];

  constructor(opts: WorldOptions = {}) {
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

    const starts = startPositions(START.cornerInset);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = new Player(i);
      p.minerals = START.minerals;
      p.isAI = i !== 0 || opts.humanPlayer === false;
      this.players.push(p);
      this.rallyGroup.push(this.nextGroup++);
      const [x, y] = starts[i];
      const b = this.addStructure(i, ST.Bunker, x, y, true);
      b.spawnTimer = 15; // first unit half a second in
    }
    this.recountPlayers();
    this.rebuildBlocked();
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

  maxHp(_owner: number, type: UnitType): number {
    return UNIT_STATS[type].hp;
  }
  unitDamage(owner: number, type: UnitType): number {
    const st = UNIT_STATS[type];
    return st.damage + st.weaponPerLevel * this.players[owner].level(`w${type}`);
  }
  unitArmor(owner: number, type: UnitType): number {
    const st = UNIT_STATS[type];
    return st.armor + st.armorPerLevel * this.players[owner].level(`a${type}`);
  }
  unitRange(_owner: number, type: UnitType): number {
    return UNIT_STATS[type].range;
  }
  unitSpeed(_owner: number, type: UnitType): number {
    return UNIT_STATS[type].speed;
  }
  unitCooldownTicks(_owner: number, type: UnitType): number {
    return Math.max(1, Math.round(UNIT_STATS[type].cooldown * SIM_HZ));
  }
  unitSplash(_owner: number, type: UnitType): number {
    return UNIT_STATS[type].splash;
  }
  structMaxHp(_owner: number, type: StructType): number {
    return STRUCT_STATS[type].hp;
  }
  acquireRadius(owner: number, type: UnitType): number {
    return Math.max(COMBAT.acquireMin, this.unitRange(owner, type) + COMBAT.acquireExtra);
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
    u.radius = st.radius;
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
      case 'rally': {
        p.rallyX = clamp(cmd.x, 0.5, MAP.size - 0.5);
        p.rallyY = clamp(cmd.y, 0.5, MAP.size - 0.5);
        this.rallyGroup[cmd.player] = this.nextGroup++;
        break;
      }
    }
  }

  /** Hook for builder tasks (stage 3). */
  cancelBuilderTask(u: Unit): void {
    u.buildType = -1;
    u.buildSite = -1;
    u.channelLeft = 0;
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
    this.cleanupStructures();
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
      this.updateCombatUnit(u, tick);
    }
  }

  /** Builder behaviour hook (movement only until stage 3). */
  protected updateBuilder(u: Unit): void {
    this.moveAlongOrder(u, this.unitSpeed(u.owner, u.type));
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
    const arriveR = 0.6 + Math.sqrt(u.groupSize) * 0.55;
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
    this.events.push({ t: 'shot', owner: u.owner, type: u.type, x: u.x, y: u.y, tx, ty });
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
      this.events.push({ t: 'hit', x: p.x, y: p.y, splash: p.splash, owner: p.owner });
      const n = this.hash.query(p.x, p.y, p.splash + 1.2, this.qbuf);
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
    this.events.push({ t: 'hit', x: p.x, y: p.y, splash: 0, owner: p.owner });
    if (p.target < 0) return;
    if (p.targetIsStruct) {
      const s = this.structures[p.target];
      if (s && s.alive) this.damageStruct(s, p.damage, p.owner);
    } else {
      const v = this.units[p.target];
      if (v.alive) this.damageUnit(v, p.damage, p.owner, p.srcType);
    }
  }

  /** Armor bonus from auras at a position (shield towers, stage 3). */
  auraArmor(_owner: number, _x: number, _y: number): number {
    return 0;
  }

  damageUnit(v: Unit, base: number, attacker: number, srcType: UnitType): void {
    const mult = counterTable[srcType][v.type];
    const st = UNIT_STATS[v.type];
    const levels = this.players[v.owner].level(`a${v.type}`) * st.armorPerLevel + this.auraArmor(v.owner, v.x, v.y);
    const dmg = Math.max(COMBAT.minDamage, base * mult - st.armor) / (1 + COMBAT.armorScale * levels);
    v.hp -= dmg;
    v.lastHitTick = this.tick;
    if (srcType === UT.Brute) {
      v.slowUntil = this.tick + Math.round(COMBAT.slowDuration * SIM_HZ);
      v.slowFactor = this.bruteSlowFactor(attacker);
    }
    if (v.hp <= 0) this.killUnit(v, attacker);
  }

  bruteSlowFactor(_owner: number): number {
    return COMBAT.slowFactor;
  }

  damageStruct(s: Structure, base: number, attacker: number): void {
    const dmg = Math.max(COMBAT.minDamage, base - STRUCT_STATS[s.type].armor) /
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

  private cleanupStructures(): void {
    // structures stay in the array (ids index it) but dead ones are skipped everywhere
  }

  // ------------------------------------------------------------------ visibility and builder API (filled in later stages)

  unitVisibleTo(_player: number, _u: Unit): boolean {
    return true;
  }

  structVisibilityFor(_player: number, _s: Structure): 0 | 1 | 2 {
    return 1;
  }

  /** Player currently holding the center watchtower, or -1. */
  watchtowerController(): number {
    return -1;
  }

  issueBuild(_player: number, _builder: number, _struct: number, _x: number, _y: number): boolean {
    return false;
  }

  issueRepair(_player: number, _builder: number, _struct: number): boolean {
    return false;
  }

  issueNuke(_player: number, _x: number, _y: number): boolean {
    return false;
  }

  issueProduce(_player: number, _builder: number, _unitType: UnitType): boolean {
    return false;
  }

  issueUpgrade(_player: number, _id: string): boolean {
    return false;
  }

  /** Current price of an upgrade for a player, or -1 if maxed / unknown. */
  upgradeCostFor(_player: number, _id: string): number {
    return -1;
  }

  structCost(_player: number, type: StructType): number {
    return STRUCT_STATS[type].cost;
  }

  /** Seconds until the player's nuke is ready (0 = ready). */
  nukeCooldownLeft(_player: number): number {
    return 0;
  }

  /** Placement check for a structure footprint centred at (x, y). Returns an error message or ''. */
  placementError(_player: number, _type: StructType, _x: number, _y: number): string {
    return 'Not available yet';
  }

  // ------------------------------------------------------------------ collisions

  private resolveCollisions(): void {
    const units = this.units;
    const buf = this.qbuf;
    const strength = COMBAT.separationStrength;
    const fw = this.flow.w;
    const cs = MAP.flowCell;
    const rocks = this.map.rocks;
    const maxR = 1.2;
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
      u.x = clamp(u.x, u.radius, MAP.size - u.radius);
      u.y = clamp(u.y, u.radius, MAP.size - u.radius);
    }
  }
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

export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}
