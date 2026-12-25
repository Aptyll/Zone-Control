import {
  BUILD, COMBAT, CRYSTALS, CRYSTAL_PICKUP_RADIUS, CRYSTAL_SPAWN, DT, EXPERT, GARRISON, GROUP, INCOME, LIMITS, MAP, MAX_WAYPOINTS, MODES, NUKE,
  RAIDER_CHARGE, RING_SPAWN, SHIELD, SIEGE, SIGNAL, SIM_HZ, SPAWN, ST, START, STIM, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TILE, TRADE, TURRET,
  UNIT_STATS, UPGRADES, UPGRADE_EFFECTS, UT, statsOf, upgradeCost,
  type Difficulty, type Mode, type StructType, type UnitStats, type UnitType,
} from '../config';
import {
  Order, Player, Projectile, Structure, Unit, type Crystal, type NukeStrike, type Signal, type SignalKind, type SimEvent, type StructOrder, type Waypoint,
} from './entities';
import { atan2, cos, hypot, sin, sq } from './exact';
import { FlowFieldCache, type FlowField } from './flowfield';
import { Fog } from './fog';
import { Places, freePlace, gather } from './formation';
import { bayAt, bayRect, buildMap, nearCorner, overlapsBay, ringAt, startPositions, tileIndex, withinOneTile, type MapData } from './map';
import { MatchLog } from './matchLog';
import { Rng } from './rng';
import { SpatialHash } from './spatial';

export interface WorldOptions {
  seed?: number;
  /** Difficulty per AI player; index 0 is ignored when the human plays. */
  difficulties?: Difficulty[];
  humanPlayer?: boolean;
  mode?: Mode;
  /** Draws the starting corners from the seed, like the original. Off: every player has a fixed one, the first at bottom left. */
  randomCorners?: boolean;
}

export type Command =
  /** Hands minerals to a partner. */
  | { t: 'give'; player: number; to: number; amount: number }
  /** Shows the partners a spot: attack here, defend here. */
  | { t: 'signal'; player: number; kind: SignalKind; x: number; y: number }
  /** With `queue`, the units go there after the orders they already have. */
  | { t: 'move'; player: number; units: number[]; x: number; y: number; attack: boolean; queue?: boolean }
  /** Walk between here and there, fighting on the way, until told otherwise. */
  | { t: 'patrol'; player: number; units: number[]; x: number; y: number; queue?: boolean }
  | { t: 'attack'; player: number; units: number[]; target: number; isStruct: boolean }
  | { t: 'stop'; player: number; units: number[]; hold?: boolean }
  | { t: 'deploy'; player: number; units: number[]; on: boolean }
  | { t: 'stim'; player: number; units: number[] }
  | { t: 'garrison'; player: number; units: number[]; bunker: number }
  | { t: 'unload'; player: number; bunkers: number[] }
  /** Rally points belong to bunkers. Without `bunkers`, all of the player's bunkers get this one. */
  | { t: 'rally'; player: number; x: number; y: number; bunkers?: number[]; queue?: boolean }
  | InstantCommand;

/** Orders that take effect the moment they are given, so the interface can say at once whether they worked. */
export type InstantCommand =
  | { t: 'build'; player: number; builder: number; struct: number; x: number; y: number }
  | { t: 'repair'; player: number; builder: number; struct: number }
  | { t: 'repairUnit'; player: number; builder: number; unit: number }
  | { t: 'expert'; player: number }
  | { t: 'autoRepair'; player: number; on: boolean }
  | { t: 'extraBuilder'; player: number; builder: number }
  | { t: 'nuke'; player: number; x: number; y: number }
  | { t: 'buyNuke'; player: number }
  | { t: 'upgrade'; player: number; id: string }
  /** Keep buying this upgrade whenever there is enough money. */
  | { t: 'autoBuy'; player: number; id: string; on: boolean }
  | { t: 'structOrder'; player: number; struct: number; order: StructOrder }
  | { t: 'cancelStruct'; player: number; struct: number }
  | { t: 'selfDestruct'; player: number; struct: number };

const INSTANT: ReadonlySet<string> = new Set<InstantCommand['t']>([
  'build', 'repair', 'repairUnit', 'expert', 'autoRepair', 'extraBuilder', 'nuke', 'buyNuke', 'upgrade', 'autoBuy', 'structOrder', 'cancelStruct', 'selfDestruct',
]);
export const isInstant = (cmd: Command): cmd is InstantCommand => INSTANT.has(cmd.t);

/** Splits an order for things of several players into one order per owner, because a player's orders only reach their own. */
export function byOwner(w: World, cmd: Command): Command[] {
  const split = <C extends Command>(ids: number[], owner: (id: number) => number, make: (player: number, mine: number[]) => C): C[] =>
    [...new Set(ids.map(owner))].map((player) => make(player, ids.filter((id) => owner(id) === player)));
  const ofUnit = (id: number) => w.units[id]?.owner ?? cmd.player;
  const ofStruct = (id: number) => w.structures[id]?.owner ?? cmd.player;
  switch (cmd.t) {
    case 'move': case 'patrol': case 'attack': case 'stop': case 'deploy': case 'stim':
      return split(cmd.units, ofUnit, (player, units) => ({ ...cmd, player, units }));
    case 'garrison': return [{ ...cmd, player: ofStruct(cmd.bunker) }];
    case 'unload': return split(cmd.bunkers, ofStruct, (player, bunkers) => ({ ...cmd, player, bunkers }));
    case 'rally': return cmd.bunkers ? split(cmd.bunkers, ofStruct, (player, bunkers) => ({ ...cmd, player, bunkers })) : [cmd];
    case 'build': case 'repair': case 'repairUnit': case 'extraBuilder': return [{ ...cmd, player: ofUnit(cmd.builder) }];
    case 'structOrder': case 'cancelStruct': case 'selfDestruct': return [{ ...cmd, player: ofStruct(cmd.struct) }];
    default: return [cmd];
  }
}

const TYPES = UNIT_STATS.length;
/** Index into the per-player stat tables: basic units first, then their elite versions. */
const slotOf = (type: UnitType, elite: boolean) => (elite ? type + TYPES : type);
const isInfantry = (type: UnitType) => type <= UT.Sniper;
const EXTRA_SPAWNS = new Set(SPAWN.extraAt.map((t) => Math.round(t * SIM_HZ)));
const SPAWN_TICKS = Math.round(SPAWN.every * SIM_HZ);
const isSpawnTick = (tick: number) => tick % SPAWN_TICKS === 0 || EXTRA_SPAWNS.has(tick);
const MAX_UNIT_RADIUS = Math.max(...UNIT_STATS.map((s) => s.radius));
const REGEN_TICKS = 4;
/** A dead unit's id is not reused for this long, so shots and orders still aimed at it cannot land on whoever comes next. */
const ID_REUSE_TICKS = 3 * SIM_HZ;

interface Derived {
  hp: number[];
  damage: number[];
  range: number[];
  speed: number[];
  cooldown: number[];
  acquire: number[];
  armor: number[];
  regen: number[];
  stats: UnitStats[];
  structArmor: number;
  structRegen: number;
  splashMult: number;
  gunBonusMech: number;
}

export class World {
  readonly map: MapData;
  readonly mode: Mode;
  /** Where each player starts. */
  readonly starts: ReadonlyArray<[number, number]>;
  /** The team in each corner, in the order of `bayRect`. */
  readonly corners: readonly number[];
  readonly rng: Rng;
  readonly players: Player[] = [];
  readonly structures: Structure[] = [];
  readonly units: Unit[] = [];
  readonly projectiles: Projectile[] = [];
  /** One past the highest pool index that has ever been alive. */
  unitHigh = 0;
  projHigh = 0;
  readonly events: SimEvent[] = [];
  /** How the match went so far, for the match history. */
  readonly log: MatchLog;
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
  /** A living player of the team that won, or -1 while the match is on. */
  winner = -1;
  /** Bunkers destroyed so far, in the whole match. */
  private bunkersFallen = 0;
  private nextStructId = 0;
  private queue: Command[] = [];
  private freeUnits: number[] = [];
  /** Pool slots of units that died a moment ago, oldest first. */
  private coolingUnits: Array<{ id: number; tick: number }> = [];
  private qbuf: Int32Array;
  readonly fog: Fog;
  readonly nukes: NukeStrike[] = [];
  readonly crystals: Crystal[] = [];
  private nextCrystal = 0;
  /** What partners told each other lately, oldest first. */
  signals: Signal[] = [];
  private nextSignal = 0;
  /** Shares of blue and red crystals out of 100; the rest is purple. */
  private crystalShare = { blue: 100, red: 0 };
  /** Dead builders waiting to come back. */
  readonly builderRespawns: Array<{ owner: number; x: number; y: number; tick: number }> = [];
  /** Completed shield towers per team, rebuilt when structures change. */
  private shieldTowers: Structure[][] = [];
  private shieldVersion = -1;

  constructor(opts: WorldOptions = {}) {
    this.rng = new Rng(opts.seed ?? MAP.seed);
    this.map = buildMap();
    this.mode = opts.mode ?? 'ffa';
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

    const size = MODES[this.mode].teamSize;
    const spots = startPositions(this.mode);
    const starts: Array<[number, number]> = spots.map((s) => s);
    const teams = spots.map((_, i) => Math.floor(i / size));
    const corners = [0, 1, 2, 3];
    if (opts.randomCorners) {
      this.shuffle(corners);
      corners.forEach((team, corner) => {
        const own = this.shuffle(spots.slice(corner * size, (corner + 1) * size));
        own.forEach((spot, i) => (starts[team * size + i] = spot));
      });
    }
    this.starts = starts;
    this.corners = corners;
    this.fog = new Fog(teams);
    this.log = new MatchLog(teams.length);
    for (let i = 0; i < teams.length; i++) {
      const p = new Player(i, teams[i]);
      p.minerals = START.minerals;
      p.isAI = i !== 0 || opts.humanPlayer === false;
      this.players.push(p);
      this.recomputeDerived(i);
      p.nukes = NUKE.start;
      const [x, y] = starts[i];
      const b = this.addStructure(i, ST.Bunker, x, y, true);
      b.spawnTimer = SPAWN_TICKS;
      // the builder starts beside the bunker, on the side facing the map center
      const dir = Math.sign(MAP.size / 2 - x);
      const diry = Math.sign(MAP.size / 2 - y);
      this.spawnUnit(i, UT.Builder, x + dir * (b.half + 2), y + diry * (b.half + 2));
    }
    this.recountPlayers();
    this.rebuildBlocked();
    this.updateFog();
  }

  private shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  private updateFog(): void {
    this.fog.update(this.units, this.unitHigh, this.structures, this.players.map((p) => p.alive));
  }

  /** True for the player itself and its partners. */
  allied(a: number, b: number): boolean {
    return a === b || this.players[a].team === this.players[b].team;
  }

  /** The other players on this player's team, alive or not. */
  partners(player: number): Player[] {
    return this.players.filter((p) => p.id !== player && this.allied(p.id, player));
  }

  get time(): number {
    return this.tick / SIM_HZ;
  }

  // ------------------------------------------------------------------ structures

  addStructure(owner: number, type: StructType, x: number, y: number, built: boolean): Structure {
    const st = STRUCT_STATS[type];
    const s = new Structure(this.nextStructId++, owner, type, x, y, st.size / 2, st.hp, built);
    s.look = (st.look ?? st.size) / 2;
    s.ring = ringAt(x, y);
    s.maxHp = this.structMaxHp(s);
    s.hp = s.maxHp;
    if (!built) s.hp = Math.max(1, s.maxHp * BUILD.constructionStartHpFrac);
    this.structures.push(s);
    this.structVersion++;
    for (const c of this.crystals) this.freeCrystal(c, s);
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
        if (s.built) p.supplyCap += SUPPLY.perBunker + (s.retired ? STRUCT_ORDERS.retire.supply : 0);
      } else if (s.type === ST.Depot && s.built) {
        p.supplyCap += SUPPLY.perDepot + (s.upgraded ? STRUCT_ORDERS.depot.supply : 0);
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
          // 1: the middle of the cell is inside the building; 2: only a part of the cell is, so a unit may be in it
          const inside = Math.abs((cx + 0.5) * cs - s.x) < s.half - 0.1 && Math.abs((cy + 0.5) * cs - s.y) < s.half - 0.1;
          this.blocked[cy * fw + cx] = inside ? 1 : 2;
          this.structCell[cy * fw + cx] = s.id;
        }
      }
    }
    this.blockedVersion = this.structVersion;
    this.flow.setGround(this.blocked, this.structVersion);
  }

  getField(x: number, y: number): FlowField {
    if (this.blockedVersion !== this.structVersion) this.rebuildBlocked();
    return this.flow.get(x, y, this.tick);
  }

  /** The building whose footprint covers this point, if any. */
  private structAt(x: number, y: number): Structure | undefined {
    const s = this.structures[this.structCell[this.flow.cellOf(x, y)]];
    return s && s.alive && this.distToStruct(s, x, y) === 0 ? s : undefined;
  }

  private enemyStructAt(x: number, y: number, owner: number): Structure | undefined {
    const s = this.structAt(x, y);
    return s && !this.allied(s.owner, owner) ? s : undefined;
  }

  /**
   * Where a unit coming from (fromX, fromY) can stand when it is sent to (x, y): the point itself, or the closest one
   * with room to walk. For a point inside a building that is on the side the unit comes from.
   */
  private openSpot(x: number, y: number, fromX: number, fromY: number): [number, number] {
    if (this.blockedVersion !== this.structVersion) this.rebuildBlocked();
    const free = (px: number, py: number) => this.flow.openLine(px, py, px, py);
    if (free(x, y)) return [x, y];
    if (this.structAt(x, y)) {
      const d = hypot(fromX - x, fromY - y) || 1;
      for (let s = 1; s < d; s++) {
        const px = x + ((fromX - x) / d) * s;
        const py = y + ((fromY - y) / d) * s;
        if (free(px, py)) return [px, py];
      }
    }
    // the middle of an open cell always has room
    let c = this.flow.cellOf(x, y);
    if (this.blocked[c]) c = this.flow.nearestOpen(c, this.blocked);
    return [((c % this.flow.w) + 0.5) * MAP.flowCell, (Math.floor(c / this.flow.w) + 0.5) * MAP.flowCell];
  }

  /** A stop for every one of these units at a point they are sent to together. */
  private stopsAt(ids: readonly number[], x: number, y: number, attack: boolean): Waypoint[] {
    const group = ids.map((id) => this.units[id]);
    const [ox, oy] = this.openSpot(x, y, mean(group, 'x'), mean(group, 'y'));
    const s = this.structAt(x, y);
    // attacking a building: nobody lines up behind the others, everyone keeps coming until it is in range
    if (s && attack && !this.allied(s.owner, group[0].owner)) return ids.map(() => ({ x: ox, y: oy, spotX: s.x, spotY: s.y, attack }));
    const c = this.flow.cellOf(x, y);
    const solid = s || (this.blocked[c] && this.structCell[c] < 0);
    const open = { x: ox, y: oy };
    const { middle, places, onGoal } = gather(group, solid ? open : { x, y }, open, this.flow);
    return places.map((p, i) => {
      const way = i === onGoal ? open : middle;
      return { x: way.x, y: way.y, spotX: p.x, spotY: p.y, attack: attack && group[i].type !== UT.Builder };
    });
  }

  // ------------------------------------------------------------------ unit stats with upgrades

  /**
   * Per-player derived unit stats, recomputed only when that player buys an upgrade,
   * so hot loops never do string lookups.
   */
  private derived: Derived[] = [];

  private recomputeDerived(owner: number): void {
    const p = this.players[owner];
    const E = UPGRADE_EFFECTS;
    const d: Derived = {
      hp: [], damage: [], range: [], speed: [], cooldown: [], acquire: [], armor: [], regen: [], stats: [],
      structArmor: E.structArmor * p.level('structArmor'),
      structRegen: E.structRegen * p.level('structRegen'),
      splashMult: p.level('splash') ? E.splashMult : 1,
      gunBonusMech: p.level('gunPierce') ? E.gunBonusMech : 0,
    };
    for (const elite of [false, true]) {
      for (let i = 0; i < TYPES; i++) {
        const t = i as UnitType;
        const st = statsOf(t, elite);
        const inf = isInfantry(t);
        const body = inf || t === UT.Builder; // infantry upgrades that also reach builders
        const range = st.range + (inf ? E.range * p.level('range') : 0);
        let speed = st.speed + (body ? E.speed * p.level('speed') : 0);
        if (t === UT.Raider && p.level('nitro')) speed += E.nitroSpeed;
        d.stats.push(st);
        d.hp.push(st.hp + (t === UT.Trooper && p.level('combatShield') ? E.combatShieldHp : 0));
        d.damage.push(st.damage + (inf ? E.weapons * p.level('weapons') : 0));
        d.range.push(range);
        d.speed.push(speed);
        d.cooldown.push(Math.max(1, Math.round(st.cooldown * SIM_HZ)));
        d.acquire.push(Math.max(COMBAT.acquireMin, range + COMBAT.acquireExtra));
        d.armor.push(st.armor + (body ? E.armor * p.level('armor') : d.structArmor));
        d.regen.push(body ? E.regen * p.level('regen') : 0);
      }
    }
    this.derived[owner] = d;
  }

  maxHp(owner: number, type: UnitType, elite = false): number {
    return this.derived[owner].hp[slotOf(type, elite)];
  }
  /** Damage of one shot, before bonuses and armor. */
  unitDamage(owner: number, type: UnitType, elite = false): number {
    return this.derived[owner].damage[slotOf(type, elite)];
  }
  unitArmor(owner: number, type: UnitType, elite = false): number {
    return this.derived[owner].armor[slotOf(type, elite)];
  }
  unitRange(owner: number, type: UnitType, elite = false): number {
    return this.derived[owner].range[slotOf(type, elite)];
  }
  unitSpeed(owner: number, type: UnitType, elite = false): number {
    return this.derived[owner].speed[slotOf(type, elite)];
  }
  unitCooldownTicks(owner: number, type: UnitType, elite = false): number {
    return this.derived[owner].cooldown[slotOf(type, elite)];
  }
  acquireRadius(owner: number, type: UnitType, elite = false): number {
    return this.derived[owner].acquire[slotOf(type, elite)];
  }
  /** Speed right now, with slow and stim. */
  private currentSpeed(u: Unit): number {
    let v = this.derived[u.owner].speed[slotOf(u.type, u.elite)];
    if (u.slowUntil > this.tick) v *= u.slowFactor;
    if (u.stimUntil > this.tick) v *= STIM.boost;
    return v;
  }
  structMaxHp(s: Structure): number {
    if (s.type === ST.Bunker && s.elite) return STRUCT_ORDERS.elite.hp;
    return STRUCT_STATS[s.type].hp + (s.type === ST.Depot && s.upgraded ? STRUCT_ORDERS.depot.hp : 0);
  }
  structArmor(s: Structure): number {
    if (s.type === ST.Turret) return UPGRADE_EFFECTS.armor * this.players[s.owner].level('armor'); // it counts as infantry
    return STRUCT_STATS[s.type].armor + this.derived[s.owner].structArmor +
      (s.elite ? STRUCT_ORDERS.elite.armor : 0) + (s.upgraded ? STRUCT_ORDERS.depot.armor : 0);
  }
  /** How many units fit in one of this player's bunkers. */
  garrisonCapacity(owner: number): number {
    return GARRISON.capacity + UPGRADE_EFFECTS.capacity * this.players[owner].level('capacity');
  }

  // ------------------------------------------------------------------ units

  spawnUnit(owner: number, type: UnitType, x: number, y: number, elite = false): Unit | null {
    const id = this.freeUnits.pop() ?? this.coolingUnits.shift()?.id;
    if (id === undefined) return null;
    const u = this.units[id];
    const st = UNIT_STATS[type];
    u.alive = true;
    u.owner = owner;
    u.type = type;
    u.elite = elite;
    u.x = u.px = x;
    u.y = u.py = y;
    u.vx = u.vy = 0;
    u.facing = atan2(MAP.size / 2 - y, MAP.size / 2 - x);
    u.hp = this.maxHp(owner, type, elite);
    u.radius = st.radius;
    u.inside = -1;
    u.stimUntil = -1;
    u.turretReady = 0;
    u.cooldown = 0;
    u.slowUntil = 0;
    u.slowFactor = 1;
    u.order = Order.Idle;
    u.field = null;
    u.anchorX = x;
    u.anchorY = y;
    u.target = -1;
    u.targetIsStruct = false;
    u.forcedTarget = false;
    u.hold = false;
    u.path = [];
    u.patrol = false;
    u.acquirePhase = id % COMBAT.acquireEveryTicks;
    u.lastHitTick = -9999;
    u.stuckTicks = 0;
    u.buildType = -1;
    u.buildSite = -1;
    u.task = 0;
    u.siege = u.pSiege = u.siegeGoal = 0;
    u.turret = u.pTurret = u.pFacing = u.facing;
    u.turnError = 0;
    u.lastShotTick = u.lastTargetTick = -9999;
    if (id + 1 > this.unitHigh) this.unitHigh = id + 1;
    const p = this.players[owner];
    p.supplyUsed += st.supply;
    if (type !== UT.Builder) p.stats.unitsSpawned++;
    p.stats.made[type]++;
    p.stats.peakArmy = Math.max(p.stats.peakArmy, p.supplyUsed);
    return u;
  }

  private releaseUnit(u: Unit): void {
    u.alive = false;
    u.field = null;
    this.players[u.owner].supplyUsed -= UNIT_STATS[u.type].supply;
    this.coolingUnits.push({ id: u.id, tick: this.tick });
  }

  killUnit(u: Unit, killer: number): void {
    if (!u.alive) return;
    let bounty = 0;
    if (killer >= 0 && !this.allied(killer, u.owner)) {
      bounty = statsOf(u.type, u.elite).bounty;
      this.addMinerals(killer, bounty);
      this.players[killer].stats.kills++;
      this.players[killer].stats.killed[u.type]++;
      this.players[killer].stats.score += bounty;
    }
    this.players[u.owner].stats.losses++;
    this.events.push({ t: 'death', owner: u.owner, type: u.type, x: u.x, y: u.y, killer, bounty });
    if (u.type === UT.Builder) {
      this.cancelBuilderTask(u);
      this.builderRespawns.push({ owner: u.owner, x: u.x, y: u.y, tick: this.tick + Math.round(BUILD.builderRespawn * SIM_HZ) });
    }
    this.releaseUnit(u);
  }

  addMinerals(player: number, amount: number): void {
    const p = this.players[player];
    p.minerals += amount;
    p.stats.mineralsEarned += amount;
  }

  /**
   * A player left: the partner `to` commands both armies from now on and both spend from one purse.
   * Soldiers, buildings, upgrades and supply stay with their own player, so everything can be given back.
   */
  handOver(player: number, to: number): void {
    const p = this.players[player];
    const q = this.players[to];
    if (player === to || !this.allied(player, to) || p.purse === q.purse) return;
    q.minerals += p.minerals;
    p.purse = q.purse;
    p.commander = to;
    p.autoBuy.clear(); // or it would quietly spend the partner's minerals
    this.events.push({ t: 'command', player, by: to });
  }

  /** The player is back, or a computer plays on: own orders again, and an equal share of the common purse. */
  takeBack(player: number): void {
    const p = this.players[player];
    if (p.commander === player) return;
    const q = this.players[p.commander];
    p.commander = player;
    if (p.purse === q.purse) {
      const half = Math.floor(p.minerals / 2);
      q.minerals -= half;
      p.purse = { minerals: half };
    }
    this.events.push({ t: 'command', player, by: player });
  }

  /** Orders a unit to move (or attack-move) to its own place at (spotX, spotY), on the shared way to (x, y). */
  private orderMove(u: Unit, x: number, y: number, attack: boolean, spotX = x, spotY = y): void {
    u.order = attack ? Order.AttackMove : Order.Move;
    u.goalX = x;
    u.goalY = y;
    u.spotX = spotX;
    u.spotY = spotY;
    u.field = this.getField(x, y);
    u.direct = false;
    u.markX = u.x;
    u.markY = u.y;
    u.markTick = this.tick;
    u.target = -1;
    u.forcedTarget = false;
    u.hold = false;
    u.path = [];
    u.patrol = false;
    u.stuckTicks = 0;
  }

  /** A move order ended: go on to the next stop, or stay. */
  private arrive(u: Unit): void {
    const next = u.path.shift();
    if (!next) {
      this.setIdle(u);
      return;
    }
    const { path, patrol } = u;
    if (patrol) path.push({ x: u.goalX, y: u.goalY, spotX: u.spotX, spotY: u.spotY, attack: true });
    this.orderMove(u, next.x, next.y, next.attack, next.spotX, next.spotY);
    u.path = path;
    u.patrol = patrol;
  }

  private setIdle(u: Unit): void {
    u.order = Order.Idle;
    u.field = null;
    u.path = [];
    u.patrol = false;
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

  /** Carries out an instant order now. False when it was refused. */
  perform(cmd: InstantCommand): boolean {
    const p = this.players[cmd.player];
    if (!p || !p.alive) return false;
    switch (cmd.t) {
      case 'build': return this.issueBuild(p.id, cmd.builder, cmd.struct, cmd.x, cmd.y);
      case 'repair': return this.issueRepair(p.id, cmd.builder, cmd.struct);
      case 'extraBuilder': return this.issueExtraBuilder(p.id, cmd.builder);
      case 'nuke': return this.issueNuke(p.id, cmd.x, cmd.y);
      case 'buyNuke': return this.issueBuyNuke(p.id);
      case 'upgrade': return this.issueUpgrade(p.id, cmd.id);
      case 'structOrder': return this.issueStructOrder(p.id, cmd.struct, cmd.order);
      case 'cancelStruct': return this.issueCancelStruct(p.id, cmd.struct);
      case 'selfDestruct': return this.issueSelfDestruct(p.id, cmd.struct);
      case 'repairUnit': return this.issueRepairUnit(p.id, cmd.builder, cmd.unit);
      case 'expert': return this.turnOnExpert(p.id, false);
      case 'autoRepair':
        p.autoRepair = cmd.on;
        return true;
      case 'autoBuy':
        if (cmd.on) p.autoBuy.add(cmd.id);
        else p.autoBuy.delete(cmd.id);
        return true;
    }
  }

  private applyCommand(cmd: Command): void {
    const p = this.players[cmd.player];
    if (!p) return;
    if (cmd.t === 'signal') return this.signal(p, cmd.kind, cmd.x, cmd.y);
    if (!p.alive) return;
    switch (cmd.t) {
      default:
        this.perform(cmd);
        break;
      case 'give': {
        const to = this.players[cmd.to];
        if (!to || !to.alive || to === p || !this.allied(p.id, to.id) || !(cmd.amount > 0)) return;
        if (this.time < TRADE.opensAt) {
          this.events.push({ t: 'error', owner: p.id, msg: `Sending minerals opens at ${TRADE.opensAt / 60}:00` });
          return;
        }
        if (p.minerals < cmd.amount) {
          this.events.push({ t: 'error', owner: p.id, msg: `You need ${cmd.amount} minerals to send that` });
          return;
        }
        p.minerals -= cmd.amount;
        to.minerals += cmd.amount;
        this.events.push({ t: 'gift', from: p.id, to: to.id, amount: cmd.amount });
        return;
      }
      case 'move': {
        const ids = cmd.units.filter((id) => {
          const u = this.units[id];
          return u && u.alive && u.owner === cmd.player && u.inside < 0;
        });
        if (!ids.length) return;
        const stops = this.stopsAt(ids, ...playfieldPoint(cmd.x, cmd.y), cmd.attack);
        ids.forEach((id, i) => {
          const u = this.units[id];
          const stop = stops[i];
          if (cmd.queue && (u.order === Order.Move || u.order === Order.AttackMove)) {
            if (u.path.length < MAX_WAYPOINTS) u.path.push(stop);
            return;
          }
          if (u.type === UT.Builder) this.cancelBuilderTask(u);
          this.orderMove(u, stop.x, stop.y, stop.attack, stop.spotX, stop.spotY);
        });
        break;
      }
      case 'patrol': {
        const ids = cmd.units.filter((id) => {
          const u = this.units[id];
          return u && u.alive && u.owner === cmd.player && u.inside < 0 && u.type !== UT.Builder;
        });
        if (!ids.length) return;
        const there = this.stopsAt(ids, ...playfieldPoint(cmd.x, cmd.y), true);
        // the way back leads to where the middle of the group is now, so it stays together
        const group = ids.map((id) => this.units[id]);
        const back = this.stopsAt(ids, mean(group, 'x'), mean(group, 'y'), true);
        group.forEach((u, i) => {
          const stop = there[i];
          if (cmd.queue && u.patrol) {
            if (u.path.length < MAX_WAYPOINTS) u.path.push(stop);
            return;
          }
          this.orderMove(u, stop.x, stop.y, true, stop.spotX, stop.spotY);
          u.path = [back[i]];
          u.patrol = true;
        });
        break;
      }
      case 'attack': {
        const valid = cmd.isStruct
          ? this.structById(cmd.target)?.alive
          : this.units[cmd.target]?.alive;
        if (!valid) return;
        for (const id of cmd.units) {
          const u = this.units[id];
          if (!u || !u.alive || u.owner !== cmd.player || u.type === UT.Builder || u.inside >= 0) continue;
          u.order = cmd.isStruct ? Order.AttackStruct : Order.AttackUnit;
          u.target = cmd.target;
          u.targetIsStruct = cmd.isStruct;
          u.forcedTarget = true;
          u.hold = false;
          u.path = [];
          u.patrol = false;
          u.field = null;
        }
        break;
      }
      case 'stop': {
        for (const id of cmd.units) {
          const u = this.units[id];
          if (!u || !u.alive || u.owner !== cmd.player || u.inside >= 0) continue;
          if (u.type === UT.Builder) this.cancelBuilderTask(u);
          u.target = -1;
          u.forcedTarget = false;
          this.setIdle(u);
          u.hold = !!cmd.hold;
        }
        break;
      }
      case 'deploy': {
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
      case 'stim': {
        if (!p.level('stim')) return;
        let n = 0;
        let sx = 0;
        let sy = 0;
        for (const id of cmd.units) {
          const u = this.units[id];
          if (!u || !u.alive || u.owner !== cmd.player || !this.canStim(u)) continue;
          u.hp -= STIM.hpCost;
          u.stimUntil = this.tick + Math.round(STIM.duration * SIM_HZ);
          n++;
          sx += u.x;
          sy += u.y;
        }
        if (n) this.events.push({ t: 'stim', owner: cmd.player, x: sx / n, y: sy / n, n });
        break;
      }
      case 'garrison': {
        const s = this.structById(cmd.bunker);
        if (!s || !s.alive || !s.built || s.owner !== cmd.player || s.type !== ST.Bunker) return;
        let room = this.garrisonCapacity(s.owner) - this.garrisonOf(s).length;
        for (const id of cmd.units) {
          const u = this.units[id];
          if (room <= 0) break;
          if (!u || !u.alive || u.owner !== cmd.player || u.inside >= 0 || !isInfantry(u.type)) continue;
          this.orderMove(u, ...this.openSpot(s.x, s.y, u.x, u.y), false);
          u.order = Order.Garrison;
          u.target = s.id;
          u.targetIsStruct = true;
          room--;
        }
        break;
      }
      case 'unload': {
        for (const id of cmd.bunkers) {
          const s = this.structById(id);
          if (s && s.alive && s.owner === cmd.player) this.unload(s);
        }
        break;
      }
      case 'rally': {
        const [x, y] = playfieldPoint(cmd.x, cmd.y);
        for (const s of this.structures) {
          if (!s.alive || s.owner !== cmd.player || s.type !== ST.Bunker) continue;
          if (cmd.bunkers && !cmd.bunkers.includes(s.id)) continue;
          if (cmd.queue && s.rallyX >= 0) {
            if (s.rallyPath.length < MAX_WAYPOINTS - 1) s.rallyPath.push({ x, y });
            continue;
          }
          s.rallyPath = [];
          s.rallyX = x;
          s.rallyY = y;
        }
        break;
      }
    }
  }

  /** The building a signal on this spot is about, of those the player knows. A click next to one means it, and bunkers matter most. */
  signalTarget(player: number, x: number, y: number, allied?: boolean): Structure | null {
    let about: Structure | null = null;
    let near = Infinity;
    for (const s of this.structures) {
      if (!s.alive || (allied !== undefined && this.allied(s.owner, player) !== allied) || !this.structVisibilityFor(player, s)) continue;
      const d = this.distToStruct(s, x, y);
      const rank = d + (s.type === ST.Bunker ? 0 : SIGNAL.snap / 2);
      if (d <= SIGNAL.snap && rank < near) {
        near = rank;
        about = s;
      }
    }
    return about;
  }

  /** Tells the partners about a spot. Somebody whose bunkers are gone can still do this. */
  private signal(p: Player, kind: SignalKind, x: number, y: number): void {
    if (!this.partners(p.id).some((q) => q.alive && q.commander !== p.commander)) return;
    this.signals = this.signals.filter((s) => this.tick - s.tick < SIGNAL.keep * SIM_HZ);
    if (this.signals.filter((s) => s.from === p.id && this.tick - s.tick < SIGNAL.per * SIM_HZ).length >= SIGNAL.burst) {
      this.events.push({ t: 'error', owner: p.id, msg: 'Too many signals. Wait a moment' });
      return;
    }
    x = clamp(x, 0.5, MAP.size - 0.5);
    y = clamp(y, 0.5, MAP.size - 0.5);
    const about = kind === 'attack' || kind === 'defend' ? this.signalTarget(p.id, x, y, kind === 'defend') : null;
    const signal: Signal = { id: this.nextSignal++, from: p.id, kind, x: about?.x ?? x, y: about?.y ?? y, struct: about?.id ?? -1, tick: this.tick };
    this.signals.push(signal);
    this.events.push({ t: 'signal', ...signal });
  }

  canStim(u: Unit): boolean {
    return (u.type === UT.Trooper || u.type === UT.Brute) && u.hp > STIM.hpCost && u.stimUntil <= this.tick;
  }

  // ------------------------------------------------------------------ units inside bunkers

  garrisonOf(s: Structure): Unit[] {
    const out: Unit[] = [];
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (u.alive && u.inside === s.id) out.push(u);
    }
    return out;
  }

  private unload(s: Structure): void {
    const tx = s.rallyX >= 0 ? s.rallyX : MAP.size / 2;
    const ty = s.rallyX >= 0 ? s.rallyY : MAP.size / 2;
    const base = atan2(ty - s.y, tx - s.x);
    this.garrisonOf(s).forEach((u, i) => {
      const a = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.35;
      // walk out from the center to just past the wall
      const reach = (s.half + u.radius + 0.4) / Math.max(Math.abs(cos(a)), Math.abs(sin(a)));
      u.inside = -1;
      u.x = u.px = clamp(s.x + cos(a) * reach, 1, MAP.size - 1);
      u.y = u.py = clamp(s.y + sin(a) * reach, 1, MAP.size - 1);
      u.target = -1;
      this.setIdle(u);
    });
  }

  private updateGarrisonWalk(u: Unit): void {
    const s = this.structures[u.target];
    if (!s || !s.alive || !s.built) {
      u.target = -1;
      this.setIdle(u);
      return;
    }
    const d = this.distToStruct(s, u.x, u.y);
    if (d <= u.radius + 1) {
      if (this.garrisonOf(s).length >= this.garrisonCapacity(s.owner)) {
        u.target = -1;
        this.setIdle(u);
        return;
      }
      u.inside = s.id;
      u.x = u.px = s.x;
      u.y = u.py = s.y;
      u.vx = u.vy = 0;
      u.target = -1;
      u.order = Order.Idle;
      u.field = null;
      return;
    }
    const speed = this.currentSpeed(u);
    if (d > 3 * MAP.flowCell) this.followField(u, speed);
    else this.walk(u, speed, clamp(u.x, s.x - s.half, s.x + s.half) - u.x, clamp(u.y, s.y - s.half, s.y + s.half) - u.y); // any side will do
  }

  /** Shoots from the bunker's walls: range counts from its edge, a little longer than outside. */
  private updateGarrisoned(u: Unit): void {
    const s = this.structures[u.inside];
    const range = this.derived[u.owner].range[slotOf(u.type, u.elite)] + GARRISON.rangeBonus;
    if (u.cooldown > 0) return;
    if ((this.tick + u.acquirePhase) % COMBAT.acquireEveryTicks !== 0) return;
    u.target = this.findEnemyUnit(u.owner, s.x, s.y, range + s.half);
    u.targetIsStruct = false;
    if (u.target < 0) {
      u.target = this.findEnemyStruct(u.owner, s.x, s.y, range + s.half);
      u.targetIsStruct = u.target >= 0;
    }
    if (u.target < 0) return;
    const [tx, ty] = this.targetPoint(u);
    u.facing = atan2(ty - s.y, tx - s.x);
    this.fire(u, tx, ty, s.half);
    u.target = -1;
  }

  /** Cancels a builder's current job, refunding a build that was never placed. */
  cancelBuilderTask(u: Unit): void {
    if (u.order === Order.Build && u.buildSite < 0 && u.buildType >= 0) {
      this.players[u.owner].minerals += u.task; // task holds the reserved cost while walking to the site
    }
    u.buildType = -1;
    u.buildSite = -1;
    u.task = 0;
    if (u.order === Order.Build || u.order === Order.Repair || u.order === Order.Nuke) u.order = Order.Idle;
  }

  // ------------------------------------------------------------------ simulation step

  step(): void {
    this.tick++;
    let cooled = 0;
    while (cooled < this.coolingUnits.length && this.tick - this.coolingUnits[cooled].tick >= ID_REUSE_TICKS) this.freeUnits.push(this.coolingUnits[cooled++].id);
    if (cooled) this.coolingUnits.splice(0, cooled);
    if (this.queue.length) {
      const q = this.queue;
      this.queue = [];
      for (const c of q) this.applyCommand(c);
    }
    if (this.blockedVersion !== this.structVersion) this.rebuildBlocked();
    this.rebuildHash();
    this.updateIncome();
    this.updateBunkers();
    this.updateStructures();
    this.updateUnits();
    this.resolveCollisions();
    this.updateProjectiles();
    this.updateNukes();
    this.updateCrystals();
    if (this.tick % 3 === 0) this.updateFog();
    this.updateBuilderRespawns();
    this.checkElimination();
    this.log.sample(this.tick, this.players);
  }

  /** Fingerprint of the match so far. Two browsers that show the same match get the same number. */
  checksum(): number {
    const f = new Float64Array(1);
    const bits = new Int32Array(f.buffer);
    let h = this.rng.state | 0;
    const add = (v: number) => {
      f[0] = v;
      h = Math.imul(h ^ bits[0], 0x01000193);
      h = Math.imul(h ^ bits[1] ^ (h >>> 15), 0x01000193);
    };
    add(this.tick);
    for (const p of this.players) {
      add(p.minerals);
      add(p.supplyUsed);
    }
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (!u.alive) continue;
      add(i);
      add(u.x);
      add(u.y);
      add(u.hp);
      add(u.order);
    }
    for (const s of this.structures) if (s.alive) add(s.hp);
    return h >>> 0;
  }

  private rebuildHash(): void {
    const h = this.hash;
    h.clear();
    const units = this.units;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = units[i];
      if (u.alive && u.inside < 0) h.insert(i, u.x, u.y);
    }
  }

  private updateIncome(): void {
    if (this.tick % Math.round(INCOME.every * SIM_HZ) === 0) {
      for (const p of this.players) if (p.alive) this.addMinerals(p.id, INCOME.amount);
    }
    for (const p of this.players) {
      if (!p.alive || !p.autoBuy.size || (this.tick + p.id) % 5 !== 0) continue;
      for (const id of p.autoBuy) {
        const cost = this.upgradeCostFor(p.id, id);
        if (cost < 0) p.autoBuy.delete(id);
        else if (p.minerals >= cost && !this.upgradeBlocked(p.id, id)) this.issueUpgrade(p.id, id);
      }
    }
  }

  private spawnOrder: Structure[] = [];
  private spawnOrderVersion = -1;

  private updateBunkers(): void {
    const now = isSpawnTick(this.tick);
    if (this.spawnOrderVersion !== this.structVersion) {
      // outer bunkers get the last free supply first
      this.spawnOrder = this.structures.filter((s) => s.alive && s.type === ST.Bunker).sort((a, b) => a.ring - b.ring || a.id - b.id);
      this.spawnOrderVersion = this.structVersion;
    }
    let next = 1;
    while (!isSpawnTick(this.tick + next)) next++;
    for (const s of this.spawnOrder) {
      if (!s.alive || !s.built) continue;
      s.spawnTimer = next;
      if (!now || !s.makesUnits || s.retired) continue;
      const p = this.players[s.owner];
      const type = RING_SPAWN[s.ring];
      const st = UNIT_STATS[type];
      if (p.supplyUsed + st.supply > p.supplyCap) continue; // paused at cap
      // spawn on the bunker edge facing the rally point (or the map center)
      const hasRally = s.rallyX >= 0;
      const tx = hasRally ? s.rallyX : MAP.size / 2;
      const ty = hasRally ? s.rallyY : MAP.size / 2;
      let ax = tx - s.x;
      let ay = ty - s.y;
      const al = hypot(ax, ay) || 1;
      ax /= al;
      ay /= al;
      const jitter = (this.rng.next() - 0.5) * 1.6;
      const ex = s.x + ax * (s.half + st.radius + 0.6) - ay * jitter * s.half;
      const ey = s.y + ay * (s.half + st.radius + 0.6) + ax * jitter * s.half;
      const u = this.spawnUnit(s.owner, type, clamp(ex, 1, MAP.size - 1), clamp(ey, 1, MAP.size - 1), s.elite);
      if (!u) continue;
      s.spawnCount++;
      this.events.push({ t: 'spawn', owner: s.owner, type, x: u.x, y: u.y });
      if (hasRally) {
        const stops = [{ x: s.rallyX, y: s.rallyY }, ...s.rallyPath].map((q) => this.stopsAt([u.id], q.x, q.y, true)[0]);
        this.orderMove(u, stops[0].x, stops[0].y, true, stops[0].spotX, stops[0].spotY);
        u.path = stops.slice(1);
      } else {
        // gather just outside the bunker toward the center
        this.orderMove(u, s.x + ax * (s.half + 7), s.y + ay * (s.half + 7), true);
      }
    }
  }

  /** Orders in progress on buildings, self-repair, and sentry turrets. */
  private updateStructures(): void {
    for (const s of this.structures) {
      if (!s.alive) continue;
      if (s.morph && --s.morphLeft <= 0) this.finishStructOrder(s);
      if (s.built && s.hp < s.maxHp && this.tick % REGEN_TICKS === 0) {
        s.hp = Math.min(s.maxHp, s.hp + (this.derived[s.owner].structRegen * REGEN_TICKS) / SIM_HZ);
      }
      if (s.type !== ST.Turret || !s.built) continue;
      if (s.expiresTick >= 0 && this.tick >= s.expiresTick) this.destroyStruct(s, -1);
      else this.updateTurret(s);
    }
  }

  private updateTurret(s: Structure): void {
    if (s.cooldown > 0) s.cooldown--;
    const range = TURRET.range; // the infantry range upgrade does not count here
    if ((this.tick + s.id) % COMBAT.acquireEveryTicks === 0) s.target = this.findEnemyUnit(s.owner, s.x, s.y, range + s.half);
    if (s.target < 0) return;
    const v = this.units[s.target];
    if (!v.alive || this.allied(v.owner, s.owner) || v.inside >= 0) {
      s.target = -1;
      return;
    }
    s.aim = atan2(v.y - s.y, v.x - s.x);
    if (s.cooldown > 0) return;
    s.cooldown = Math.round(TURRET.period * SIM_HZ);
    const x = s.x + cos(s.aim) * s.half;
    const y = s.y + sin(s.aim) * s.half;
    this.events.push({ t: 'shot', owner: s.owner, type: UT.Trooper, x, y, tx: v.x, ty: v.y, unit: -1 });
    const p = this.allocProjectile();
    if (!p) return;
    this.launch(p, s.owner, UT.Trooper, x, y, v.x, v.y, v.id, false);
    p.fromTurret = true;
    p.damage = TURRET.damage + UPGRADE_EFFECTS.weapons * this.players[s.owner].level('weapons');
  }

  /** Distance from a point to a structure's footprint edge (0 if inside). */
  distToStruct(s: Structure, x: number, y: number): number {
    const dx = Math.max(Math.abs(x - s.x) - s.half, 0);
    const dy = Math.max(Math.abs(y - s.y) - s.half, 0);
    return hypot(dx, dy);
  }

  /** Finds the nearest enemy unit within radius, or -1. */
  findEnemyUnit(owner: number, x: number, y: number, radius: number): number {
    const n = this.hash.query(x, y, radius, this.qbuf);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (!v.alive || this.allied(v.owner, owner) || !this.fog.isVisible(owner, v.x, v.y)) continue;
      const d = sq(v.x - x) + sq(v.y - y);
      if (d < bestD) {
        bestD = d;
        best = v.id;
      }
    }
    return best;
  }

  /** The enemy unit that the nearest fighting soldier of the same player is after, or -1. */
  private findHelpTarget(u: Unit): number {
    const n = this.hash.query(u.x, u.y, COMBAT.helpRadius, this.qbuf);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (v === u || !v.alive || v.owner !== u.owner || v.target < 0 || v.targetIsStruct || v.type === UT.Builder) continue;
      const d = sq(v.x - u.x) + sq(v.y - u.y);
      if (d >= bestD) continue;
      const e = this.units[v.target];
      if (!e.alive || e.inside >= 0 || this.allied(e.owner, u.owner) || !this.fog.isVisible(u.owner, e.x, e.y)) continue;
      bestD = d;
      best = v.target;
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
        if (!s.alive || this.allied(s.owner, owner)) continue;
        const d = this.distToStruct(s, x, y);
        if (d <= radius && d < bestD && this.fog.footprintVisible(owner, s)) {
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
    // Whoever is handled later in a tick sees where the others just went and shoots first, so the order turns around every tick.
    const high = this.unitHigh;
    for (let n = 0; n < high; n++) {
      const i = tick & 1 ? high - 1 - n : n;
      const u = units[i];
      if (!u.alive) continue;
      u.moved = hypot(u.x - u.px, u.y - u.py);
      u.px = u.x;
      u.py = u.y;
      if (u.cooldown > 0) u.cooldown--;
      if ((tick + i) % REGEN_TICKS === 0) {
        const d = this.derived[u.owner];
        const slot = slotOf(u.type, u.elite);
        if (d.regen[slot] > 0) u.hp = Math.min(d.hp[slot], u.hp + (d.regen[slot] * REGEN_TICKS) / SIM_HZ);
      }
      if (u.inside >= 0) {
        this.updateGarrisoned(u);
        continue;
      }
      if (u.order === Order.Garrison) {
        this.updateGarrisonWalk(u);
        continue;
      }
      if (u.type === UT.Builder) {
        this.updateBuilder(u);
        continue;
      }
      if (u.type === UT.Howitzer) this.updateSiegeHowitzer(u, tick);
      else this.updateCombatUnit(u, tick);
    }
  }

  private updateBuilder(u: Unit): void {
    const speed = this.currentSpeed(u);
    switch (u.order) {
      case Order.Build:
        this.builderBuild(u, speed);
        return;
      case Order.Repair:
        this.builderRepair(u, speed);
        return;
      case Order.Nuke:
        this.builderNuke(u, speed);
        return;
      case Order.Idle:
        u.vx = u.vy = 0;
        // with auto-repair on, idle builders fix damaged buildings nearby
        if (this.players[u.owner].autoRepair && (this.tick + u.id) % SIM_HZ === 0) {
          const r = BUILD.autoRepairRadius;
          for (const s of this.structures) {
            if (!s.alive || !this.mayRepair(u.owner, s) || s.hp >= s.maxHp) continue;
            if (this.distToStruct(s, u.x, u.y) > r) continue;
            u.order = Order.Repair;
            u.target = s.id;
            u.targetIsStruct = true;
            u.field = null;
            return;
          }
          for (let i = 0; i < this.unitHigh; i++) {
            const v = this.units[i];
            if (!this.mayRepairUnit(u.owner, v) || v.hp >= this.maxHp(v.owner, v.type, v.elite) || this.unitEdgeDist(u, v) > r) continue;
            u.order = Order.Repair;
            u.target = v.id;
            u.targetIsStruct = false;
            u.field = null;
            return;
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
      const d = sq(px - u.x) + sq(py - u.y);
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
    if (hypot(dx, dy) <= BUILD.buildRange) {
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
    const d = hypot(mx, my) || 1;
    if (d > MAP.flowCell * 1.5 && u.field && (u.field.dirX[c] || u.field.dirY[c])) {
      mx = u.field.dirX[c];
      my = u.field.dirY[c];
    } else {
      mx /= d;
      my /= d;
    }
    u.vx = mx * speed;
    u.vy = my * speed;
    u.facing = atan2(my, mx);
    u.x += u.vx * DT;
    u.y += u.vy * DT;
    // stuck tracking uses last tick's net movement (collisions push the builder back after this)
    if (u.moved < speed * DT * 0.25) u.stuckTicks++;
    else if (u.stuckTicks > 0) u.stuckTicks--;
    return false;
  }

  private builderBuild(u: Unit, speed: number): void {
    const type = u.buildType as StructType;
    if (type === ST.Turret && hypot(u.x - u.anchorX, u.y - u.anchorY) <= TURRET.castRange) {
      u.vx = u.vy = 0;
      this.dropTurret(u);
      return;
    }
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
    u.facing = atan2(s.y - u.y, s.x - u.x);
    if (s.progress >= 1) {
      s.built = true;
      const p = this.players[s.owner];
      if (s.type === ST.Bunker) p.stats.bunkersBuilt++;
      this.events.push({ t: 'built', owner: s.owner, type: s.type, x: s.x, y: s.y });
      this.recountPlayers();
      this.structVersion++;
      this.cancelBuilderTask(u);
      this.setIdle(u);
      if (s.type === ST.GunSite) this.finishHowitzer(s);
    }
  }

  /** The construction site turns into the gun, already deployed. */
  private finishHowitzer(s: Structure): void {
    const hp = s.hp;
    s.alive = false;
    this.structVersion++;
    const u = this.spawnUnit(s.owner, UT.Howitzer, s.x, s.y);
    if (!u) return;
    u.hp = hp;
    u.siege = u.pSiege = u.siegeGoal = 1;
    this.events.push({ t: 'spawn', owner: s.owner, type: UT.Howitzer, x: s.x, y: s.y });
  }

  private dropTurret(u: Unit): void {
    const err = this.placementError(u.owner, ST.Turret, u.anchorX, u.anchorY, true);
    if (err) {
      this.events.push({ t: 'error', owner: u.owner, msg: `Can't build here: ${err}` });
    } else {
      const s = this.addStructure(u.owner, ST.Turret, u.anchorX, u.anchorY, true);
      s.expiresTick = this.tick + Math.round((this.players[u.owner].level('turretLife') ? TURRET.lifeUpgraded : TURRET.life) * SIM_HZ);
      u.turretReady = this.tick + Math.round(TURRET.cooldown * SIM_HZ);
      u.task = 0; // paid
      this.events.push({ t: 'built', owner: u.owner, type: ST.Turret, x: s.x, y: s.y });
    }
    this.cancelBuilderTask(u);
    this.setIdle(u);
  }

  private builderNuke(u: Unit, speed: number): void {
    if (hypot(u.x - u.anchorX, u.y - u.anchorY) > NUKE.castRange) {
      // aim for a square that lies well inside the range circle
      this.builderApproach(u, u.anchorX, u.anchorY, NUKE.castRange * 0.62, speed);
      if (u.stuckTicks > BUILD.stuckGiveUpSeconds * SIM_HZ) {
        this.events.push({ t: 'error', owner: u.owner, msg: "Builder can't get close enough" });
        this.setIdle(u);
      }
      return;
    }
    u.vx = u.vy = 0;
    const { anchorX, anchorY } = u; // going idle moves the anchor to the builder
    this.setIdle(u);
    this.launchNuke(u.owner, anchorX, anchorY);
  }

  /** Pays for one tick of repairs. False, and the builder stops, when the money is gone. */
  private payRepair(u: Unit, cost: number, share: number): boolean {
    const p = this.players[u.owner];
    p.repairDebt += cost * BUILD.repairCostShare * share;
    if (p.repairDebt >= 1) {
      if (p.minerals < 1) {
        p.repairDebt = 1;
        this.setIdle(u);
        return false;
      }
      const pay = Math.min(p.minerals, Math.floor(p.repairDebt));
      p.minerals -= pay;
      p.repairDebt -= pay;
    }
    return true;
  }

  private repairHowitzer(u: Unit, speed: number): void {
    const v = this.units[u.target];
    if (!this.mayRepairUnit(u.owner, v) || v.hp >= this.maxHp(v.owner, v.type, v.elite)) {
      u.target = -1;
      this.setIdle(u);
      return;
    }
    if (!this.builderApproach(u, v.x, v.y, v.radius, speed)) return;
    const st = STRUCT_STATS[ST.GunSite];
    const share = 1 / (st.repairTime * SIM_HZ);
    if (!this.payRepair(u, st.cost, share)) return;
    const max = this.maxHp(v.owner, v.type, v.elite);
    v.hp = Math.min(max, v.hp + max * share);
    u.facing = atan2(v.y - u.y, v.x - u.x);
  }

  private builderRepair(u: Unit, speed: number): void {
    if (!u.targetIsStruct) {
      this.repairHowitzer(u, speed);
      return;
    }
    const s = this.structures[u.target];
    if (!s || !s.alive || !this.mayRepair(u.owner, s) || (s.built && s.hp >= s.maxHp)) {
      u.target = -1;
      this.setIdle(u);
      return;
    }
    if (!this.builderApproach(u, s.x, s.y, s.half, speed)) return;
    if (!s.built) {
      this.construct(u, s);
      return;
    }
    const st = STRUCT_STATS[s.type];
    const share = 1 / ((s.elite ? STRUCT_ORDERS.elite.repairTime : st.repairTime) * SIM_HZ);
    if (!s.elite && !this.payRepair(u, st.cost, share)) return; // elite bunkers are repaired for free
    s.hp = Math.min(s.maxHp, s.hp + s.maxHp * share);
    u.facing = atan2(s.y - u.y, s.x - u.x);
  }

  private updateCrystals(): void {
    const C = CRYSTAL_SPAWN;
    if (this.tick % Math.round(C.every * SIM_HZ) === 0 && this.time >= C.first) {
      if (this.rng.next() < C.chance) this.dropCrystal();
      const share = this.crystalShare;
      if (this.time > C.richerFrom) {
        if (share.blue > 0) {
          share.blue -= C.shareStep;
          share.red += C.shareStep;
        } else share.red = Math.max(0, share.red - C.shareStep);
      }
    }
    if (this.tick % 3 !== 0) return;
    for (let i = this.crystals.length - 1; i >= 0; i--) {
      const c = this.crystals[i];
      const n = this.hash.query(c.x, c.y, CRYSTAL_PICKUP_RADIUS + MAX_UNIT_RADIUS, this.qbuf);
      let taker = -1;
      let best = Infinity;
      for (let k = 0; k < n; k++) {
        const u = this.units[this.qbuf[k]];
        if (!u.alive) continue;
        const d = hypot(u.x - c.x, u.y - c.y) - u.radius;
        if (d <= CRYSTAL_PICKUP_RADIUS && d < best) {
          best = d;
          taker = u.owner;
        }
      }
      if (taker < 0) continue;
      const def = CRYSTALS[c.kind];
      this.crystals.splice(i, 1);
      this.addMinerals(taker, def.value);
      this.players[taker].stats.crystalsCollected++;
      this.players[taker].stats.score += def.value;
      this.events.push({ t: 'crystal', owner: taker, x: c.x, y: c.y, value: def.value, kind: c.kind });
    }
  }

  private dropCrystal(): void {
    const roll = this.rng.next() * 100;
    const kind = roll < this.crystalShare.blue ? 0 : roll < this.crystalShare.blue + this.crystalShare.red ? 1 : 2;
    for (let tries = 0; tries < 30; tries++) {
      const x = 3 + this.rng.next() * (MAP.size - 6);
      const y = 3 + this.rng.next() * (MAP.size - 6);
      if (nearCorner(x, y) || this.blocked[this.flow.cellOf(x, y)]) continue;
      this.addCrystal(kind, x, y);
      return;
    }
  }

  /** Slides a crystal out from under a new building, where nobody could reach it. */
  private freeCrystal(c: Crystal, s: Structure): void {
    if (Math.abs(c.x - s.x) >= s.half || Math.abs(c.y - s.y) >= s.half) return;
    const out = s.half + 0.5;
    const spots: Array<[number, number]> = [[s.x - out, c.y], [s.x + out, c.y], [c.x, s.y - out], [c.x, s.y + out]];
    const away = ([x, y]: [number, number]) => hypot(x - c.x, y - c.y);
    const open = spots.filter(([x, y]) => x > 2 && y > 2 && x < MAP.size - 2 && y < MAP.size - 2 && !overlapsBay(x, y, 1)).sort((a, b) => away(a) - away(b))[0];
    if (open) [c.x, c.y] = open;
  }

  addCrystal(kind: number, x: number, y: number): Crystal {
    const c = { id: this.nextCrystal++, x, y, kind };
    this.crystals.push(c);
    return c;
  }

  /** Dead builders come back free at their owner's building nearest to where they died. */
  private updateBuilderRespawns(): void {
    for (let i = this.builderRespawns.length - 1; i >= 0; i--) {
      const r = this.builderRespawns[i];
      if (this.tick < r.tick) continue;
      this.builderRespawns.splice(i, 1);
      if (!this.players[r.owner].alive) continue;
      let home: Structure | null = null;
      let best = Infinity;
      for (const s of this.structures) {
        if (!s.alive || s.owner !== r.owner) continue;
        const d = sq(s.x - r.x) + sq(s.y - r.y);
        if (d < best) {
          best = d;
          home = s;
        }
      }
      if (home) this.spawnBuilderAt(r.owner, home);
    }
  }

  private spawnBuilderAt(owner: number, s: Structure): void {
    const dir = Math.sign(MAP.size / 2 - s.y) || 1;
    const u = this.spawnUnit(owner, UT.Builder, s.x, clamp(s.y + dir * (s.half + 1.5), 1, MAP.size - 1));
    if (u) this.events.push({ t: 'spawn', owner, type: UT.Builder, x: u.x, y: u.y });
  }

  /**
   * Players go out one at a time, in the order their last bunkers fell, and the match is over as soon as one team is
   * left. So there is always a winner: when the last bunkers go in one blast, the one that falls last wins.
   */
  private checkElimination(): void {
    if (this.winner >= 0) return;
    const fallen = this.players.filter((p) => p.alive && p.bunkerCount === 0).sort((a, b) => a.fellAs - b.fellAs || a.id - b.id);
    for (const p of fallen) {
      p.alive = false;
      p.eliminatedTick = this.tick;
      // remaining units die (no bounty) and remaining structures crumble
      for (let i = 0; i < this.unitHigh; i++) {
        const u = this.units[i];
        if (u.alive && u.owner === p.id) {
          if (u.type === UT.Builder) this.cancelBuilderTask(u); // gives back what it was about to spend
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
      // whatever it had goes to its living partners
      const heirs = this.partners(p.id).filter((q) => q.alive && q.bunkerCount > 0);
      const joint = heirs.some((q) => q.purse === p.purse); // the heir already spends from the same purse
      const shared = heirs.length && !joint ? Math.floor(p.minerals / heirs.length) : 0;
      for (const q of heirs) q.minerals += shared;
      p.purse = { minerals: 0 };
      this.events.push({ t: 'eliminated', player: p.id, by, shared });
      this.log.moments.push({ t: 'out', tick: this.tick, player: p.id, by });
      const alive = this.players.filter((q) => q.alive);
      if (alive.every((q) => q.team === alive[0].team)) {
        this.winner = alive[0]?.id ?? -1; // -1 only where a test takes everybody out
        this.events.push({ t: 'gameOver', winner: this.winner });
        return;
      }
    }
  }

  private targetValid(u: Unit): boolean {
    if (u.target < 0) return false;
    if (u.targetIsStruct) {
      const s = this.structures[u.target];
      return !!s && s.alive && !this.allied(s.owner, u.owner);
    }
    const v = this.units[u.target];
    return v.alive && !this.allied(v.owner, u.owner) && v.inside < 0;
  }

  private updateCombatUnit(u: Unit, tick: number): void {
    const owner = u.owner;
    const type = u.type;
    const range = this.unitRange(owner, type, u.elite);
    const acquire = u.hold ? range : this.acquireRadius(owner, type, u.elite);
    const speed = this.currentSpeed(u);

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
        const look = !u.hold && tick - u.lastHitTick < SIM_HZ ? acquire * COMBAT.alertSight : acquire;
        let e = this.findEnemyUnit(owner, u.x, u.y, look);
        if (e < 0 && u.target < 0 && !u.hold) e = this.findHelpTarget(u);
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
        dist = hypot(tx - u.x, ty - u.y) - u.radius;
      } else {
        const v = this.units[u.target];
        tx = v.x;
        ty = v.y;
        dist = this.unitEdgeDist(u, v);
      }
      // Auto targets are dropped if they run too far away.
      if ((u.hold && dist > range) || (!u.forcedTarget && dist > acquire + COMBAT.helpRadius)) {
        u.target = -1;
      } else if (u.order === Order.Idle && !u.forcedTarget &&
        sq(u.x - u.anchorX) + sq(u.y - u.anchorY) > sq(COMBAT.idleLeash)) {
        // leash: idle units go back to their post instead of chasing forever
        u.target = -1;
        this.orderMove(u, u.anchorX, u.anchorY, false);
      } else if (dist <= range) {
        u.vx = 0;
        u.vy = 0;
        u.facing = atan2(ty - u.y, tx - u.x);
        if (u.cooldown <= 0) this.fire(u, tx, ty);
        return;
      } else {
        // chase: straight line when close, flow field when far (forced targets across the map)
        let dx = tx - u.x;
        let dy = ty - u.y;
        if (dist > 24 && u.forcedTarget) {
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
        const l = hypot(dx, dy) || 1;
        u.vx = (dx / l) * speed;
        u.vy = (dy / l) * speed;
        u.facing = atan2(u.vy, u.vx);
        u.x += u.vx * DT;
        u.y += u.vy * DT;
        return;
      }
    }

    this.moveAlongOrder(u, speed);
  }

  /** Walks to the unit's own place at the goal and stops there, or next to friends who already fill it. */
  moveAlongOrder(u: Unit, speed: number): void {
    if (u.order !== Order.Move && u.order !== Order.AttackMove) {
      u.vx = 0;
      u.vy = 0;
      return;
    }
    const step = speed * DT;
    const d = hypot(u.spotX - u.x, u.spotY - u.y);
    const last = !u.path.length;
    if (d <= (last ? step : GROUP.passBy)) {
      if (last) {
        u.x = u.spotX;
        u.y = u.spotY;
      }
      this.stopAt(u);
      return;
    }
    // once it walks straight to its place, brushing a corner does not make it turn back
    u.direct = d < MAP.flowCell * 1.5 || this.flow.openLine(u.x, u.y, u.spotX, u.spotY, u.direct ? GROUP.wallGap / 2 : GROUP.wallGap);
    // everybody's place is in sight from the middle of the group
    const toMiddle = !u.direct && !this.enemyStructAt(u.spotX, u.spotY, u.owner) && this.flow.openLine(u.x, u.y, u.goalX, u.goalY);
    if (!u.direct && !toMiddle) {
      this.followField(u, speed);
      return;
    }
    const x = u.direct ? u.spotX : u.goalX;
    const y = u.direct ? u.spotY : u.goalY;
    if (this.gotNowhere(u, speed) && this.crowdFills(u, x, y)) {
      this.stopAt(u);
      return;
    }
    // (in the tick of the order, friends who are about to leave are still standing)
    const looks = d < GROUP.lookAhead && (this.tick + u.id) % GROUP.lookEvery === 0 && this.tick > u.markTick;
    if (u.direct && looks && this.someoneStands(u, x, y, u.radius)) this.takeFreePlace(u);
    this.walk(u, speed, x - u.x, y - u.y);
  }

  private stopAt(u: Unit): void {
    this.arrive(u);
    u.vx = 0;
    u.vy = 0;
  }

  /** Checked once a second: whether the unit has hardly moved since the last time. */
  private gotNowhere(u: Unit, speed: number): boolean {
    if (this.tick - u.markTick < GROUP.giveUp * SIM_HZ) return false;
    const moved = hypot(u.x - u.markX, u.y - u.markY);
    u.markX = u.x;
    u.markY = u.y;
    u.markTick = this.tick;
    return moved < speed * GROUP.giveUp * GROUP.progress;
  }

  /** Whether others stand shoulder to shoulder all the way from this unit to a point: nothing is left to walk to. */
  private crowdFills(u: Unit, x: number, y: number): boolean {
    const d = hypot(x - u.x, y - u.y);
    for (let s = GROUP.shoulder; s < d; s += GROUP.shoulder) {
      if (!this.someoneStands(u, u.x + ((x - u.x) * s) / d, u.y + ((y - u.y) * s) / d, GROUP.shoulder)) return false;
    }
    return true;
  }

  private someoneStands(u: Unit, x: number, y: number, radius: number): boolean {
    const n = this.hash.query(x, y, radius, this.qbuf);
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (v !== u && v.alive && !v.vx && !v.vy) return true;
    }
    return false;
  }

  /**
   * Somebody already stands where this unit was going. It takes the closest place to that one that is free and that no
   * friend is on the way to, on the side it comes from. So soldiers who arrive one by one form a ball around the goal.
   */
  private takeFreePlace(u: Unit): void {
    const reach = 2 * u.radius * GROUP.gap * GROUP.rings;
    const taken = new Places();
    for (let i = 0; i < this.unitHigh; i++) {
      const v = this.units[i];
      if (!v.alive || v === u || v.inside >= 0) continue;
      const walking = v.vx !== 0 || v.vy !== 0;
      if (walking && !(this.allied(v.owner, u.owner) && (v.order === Order.Move || v.order === Order.AttackMove))) continue;
      const x = walking ? v.spotX : v.x;
      const y = walking ? v.spotY : v.y;
      if (Math.abs(x - u.spotX) < reach && Math.abs(y - u.spotY) < reach) taken.add({ x, y, radius: v.radius });
    }
    const near = { x: u.spotX, y: u.spotY, radius: u.radius };
    const place = freePlace(near, taken, u, { x: u.goalX, y: u.goalY }, this.flow);
    if (!place) return;
    u.spotX = place.x;
    u.spotY = place.y;
  }

  /** One step along the group's shared way around everything that is built. */
  private followField(u: Unit, speed: number): void {
    if (u.field && u.field.version !== this.structVersion) u.field = this.getField(u.goalX, u.goalY);
    const c = this.flow.cellOf(u.x, u.y);
    const dx = u.field ? u.field.dirX[c] : 0;
    const dy = u.field ? u.field.dirY[c] : 0;
    if (dx || dy) this.walk(u, speed, dx, dy);
    else this.walk(u, speed, u.spotX - u.x, u.spotY - u.y);
  }

  /** One step in this direction. */
  private walk(u: Unit, speed: number, dx: number, dy: number): void {
    const d = hypot(dx, dy) || 1e-6;
    u.vx = (dx / d) * speed;
    u.vy = (dy / d) * speed;
    u.facing = atan2(dy, dx);
    u.x += u.vx * DT;
    u.y += u.vy * DT;
  }

  unitEdgeDist(a: Unit, b: Unit): number {
    return hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius;
  }

  /** `muzzle` is the distance from the unit's center to where the shot appears. */
  private fire(u: Unit, tx: number, ty: number, muzzle = u.radius * 1.1): void {
    const d = this.derived[u.owner];
    const slot = slotOf(u.type, u.elite);
    const st = d.stats[slot];
    const charge = u.type === UT.Raider && u.targetIsStruct;
    let cd = charge ? RAIDER_CHARGE.cooldown * SIM_HZ : d.cooldown[slot];
    if (u.stimUntil > this.tick) cd /= STIM.boost;
    u.cooldown = Math.max(1, Math.round(cd));
    this.events.push({ t: 'shot', owner: u.owner, type: u.type, x: u.x, y: u.y, tx, ty, unit: u.id });
    const p = this.allocProjectile();
    if (!p) return;
    const a = u.facing;
    this.launch(p, u.owner, u.type, u.x + cos(a) * muzzle, u.y + sin(a) * muzzle, tx, ty, u.target, u.targetIsStruct);
    p.srcElite = u.elite;
    if (charge) p.damage = u.elite ? RAIDER_CHARGE.eliteDamage : RAIDER_CHARGE.damage;
    if (charge) p.damage += UPGRADE_EFFECTS.weapons * this.players[u.owner].level('weapons');
    else {
      p.damage = d.damage[slot] + (u.targetIsStruct ? st.bonusArmored : 0);
      p.shots = st.shots;
    }
  }

  private launch(
    p: Projectile, owner: number, type: UnitType, x: number, y: number, tx: number, ty: number, target: number, targetIsStruct: boolean,
  ): void {
    p.alive = true;
    p.owner = owner;
    p.srcType = type;
    p.srcElite = false;
    p.fromTurret = false;
    p.deployed = false;
    p.x = p.px = p.sx = x;
    p.y = p.py = p.sy = y;
    p.tx = tx;
    p.ty = ty;
    p.target = target;
    p.targetIsStruct = targetIsStruct;
    p.speed = UNIT_STATS[type].projectileSpeed;
    p.damage = 0;
    p.shots = 1;
    p.splash = 0;
    p.launchHeight = p.arcHeight = 0;
  }

  // ------------------------------------------------------------------ Howitzer siege mode

  isDeployed(u: Unit): boolean {
    return u.siegeGoal === 1 && u.siege >= 1;
  }

  /** Range of a Howitzer in either mode. */
  siegeRange(deployed: boolean): number {
    return deployed ? SIEGE.deployed.range : SIEGE.mobile.range;
  }

  /** Nearest enemy unit whose edge lies between two distances from this unit's edge, or -1. */
  private findUnitInBand(u: Unit, min: number, max: number): number {
    const n = this.hash.query(u.x, u.y, max + u.radius + MAX_UNIT_RADIUS, this.qbuf);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (!v.alive || this.allied(v.owner, u.owner) || !this.fog.isVisible(u.owner, v.x, v.y)) continue;
      const d = this.unitEdgeDist(u, v);
      if (d >= min && d <= max && d < bestD) {
        bestD = d;
        best = v.id;
      }
    }
    return best;
  }

  /**
   * One tick of a Howitzer. It moves and fires like any unit while packed. Deploying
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
    const range = this.siegeRange(u.siegeGoal === 1);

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
        const far = dist > range + COMBAT.acquireExtra + 8;
        const strayed = u.order === Order.Idle && sq(u.x - u.anchorX) + sq(u.y - u.anchorY) > sq(COMBAT.idleLeash);
        if (anchored || far || strayed) u.target = -1;
        else chase = true;
        if (strayed) this.orderMove(u, u.anchorX, u.anchorY, false);
      }
      if (u.target >= 0) {
        const [px, py] = this.turretPivot(u);
        if (!stowing) aim = atan2(ty - py, tx - px);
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
    const speed = this.currentSpeed(u) * Math.max(SIEGE.minTurnSpeed, cos(u.turnError));
    const heading = u.facing;
    if (chase) this.driveToward(u, speed);
    else this.moveAlongOrder(u, speed);
    // the hull swings around instead of snapping, and slows down while it does
    u.turnError = u.vx || u.vy ? angleDiff(heading, atan2(u.vy, u.vx)) : 0;
    u.facing = u.vx || u.vy ? turnToward(heading, atan2(u.vy, u.vx), SIEGE.hullTurnRate * DT) : heading;
  }

  private packUp(u: Unit): void {
    u.siegeGoal = 0;
    this.events.push({ t: 'siege', owner: u.owner, unit: u.id, x: u.x, y: u.y, deploy: false });
  }

  private turretPivot(u: Unit): [number, number] {
    return [u.x + cos(u.facing) * SIEGE.turretX, u.y + sin(u.facing) * SIEGE.turretX];
  }

  private targetPoint(u: Unit): [number, number] {
    if (!u.targetIsStruct) return [this.units[u.target].x, this.units[u.target].y];
    const s = this.structures[u.target];
    return [clamp(u.x, s.x - s.half, s.x + s.half), clamp(u.y, s.y - s.half, s.y + s.half)];
  }

  private targetDist(u: Unit): number {
    if (!u.targetIsStruct) return this.unitEdgeDist(u, this.units[u.target]);
    const [tx, ty] = this.targetPoint(u);
    return hypot(tx - u.x, ty - u.y) - u.radius;
  }

  /** Straight at the target when close, along a flow field when it is far away. */
  private driveToward(u: Unit, speed: number): void {
    const [tx, ty] = this.targetPoint(u);
    let dx = tx - u.x;
    let dy = ty - u.y;
    if (hypot(dx, dy) > 24) {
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
    const l = hypot(dx, dy) || 1;
    u.vx = (dx / l) * speed;
    u.vy = (dy / l) * speed;
    u.x += u.vx * DT;
    u.y += u.vy * DT;
  }

  private fireSiege(u: Unit, tx: number, ty: number, mode: typeof SIEGE.mobile): void {
    const deployed = mode === SIEGE.deployed;
    const instant = deployed && SIEGE.instantShells;
    u.cooldown = Math.round(mode.cooldown * SIM_HZ);
    u.lastShotTick = this.tick;
    const [px, py] = this.turretPivot(u);
    const sx = px + cos(u.turret) * mode.muzzle;
    const sy = py + sin(u.turret) * mode.muzzle;
    if (deployed && !instant && !u.targetIsStruct) {
      // aimed at the ground where the target is heading, so fast units can still dodge
      const v = this.units[u.target];
      const flight = hypot(tx - sx, ty - sy) / mode.projectileSpeed;
      tx = clamp(tx + v.vx * flight * SIEGE.lead, 0, MAP.size);
      ty = clamp(ty + v.vy * flight * SIEGE.lead, 0, MAP.size);
    }
    this.events.push({ t: 'shot', owner: u.owner, type: u.type, x: sx, y: sy, tx, ty, unit: u.id });
    const p = this.allocProjectile();
    if (!p) return;
    this.launch(p, u.owner, u.type, sx, sy, tx, ty, deployed && !u.targetIsStruct ? -1 : u.target, u.targetIsStruct);
    p.speed = mode.projectileSpeed;
    p.damage = mode.damage;
    p.splash = mode.splash * this.derived[u.owner].splashMult;
    p.deployed = deployed;
    p.shooter = u.id;
    p.launchHeight = mode.muzzleHeight;
    p.arcHeight = hypot(tx - sx, ty - sy) * mode.arc;
    if (instant) {
      p.x = p.px = tx;
      p.y = p.py = ty;
      p.alive = false;
      this.impact(p);
    }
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
      const d = hypot(dx, dy);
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
    this.events.push({ t: 'hit', x: p.x, y: p.y, splash: p.splash, owner: p.owner, type: p.srcType, arc: p.arcHeight > 0, sx: p.sx, sy: p.sy, target: p.target, struct: p.targetIsStruct, turret: p.fromTurret });
    if (p.splash > 0) {
      // shells hurt everyone near them, friends too; only the gun itself is safe
      const mech = p.damage + SIEGE.deployed.bonusMech + this.derived[p.owner].gunBonusMech;
      const share = (d: number) => SIEGE.falloff.find(([k]) => d <= p.splash * k)?.[1] ?? 0;
      const n = this.hash.query(p.x, p.y, p.splash + MAX_UNIT_RADIUS, this.qbuf);
      for (const id of Array.from(this.qbuf.subarray(0, n))) {
        const v = this.units[id];
        if (!v.alive || v.id === p.shooter) continue;
        const k = share(hypot(v.x - p.x, v.y - p.y) - v.radius);
        if (k > 0) this.damageUnit(v, (v.type === UT.Howitzer ? mech : p.damage) * k, p.owner, p.srcType);
      }
      for (const s of this.structures) {
        if (!s.alive) continue;
        const k = share(this.distToStruct(s, p.x, p.y));
        if (k > 0) this.damageStruct(s, mech * k, p.owner);
      }
      return;
    }
    if (p.target < 0) return;
    if (p.targetIsStruct) {
      const s = this.structures[p.target];
      if (s && s.alive) this.damageStruct(s, p.damage, p.owner, p.shots);
    } else {
      const v = this.units[p.target];
      if (v.alive && v.inside < 0) this.damageUnit(v, p.damage, p.owner, p.srcType, p.shots, p.srcElite);
    }
  }

  /** Armor bonus from friendly shield towers at a position. */
  auraArmor(owner: number, x: number, y: number): number {
    if (this.shieldVersion !== this.structVersion) {
      this.shieldTowers = this.players.map(() => []);
      for (const s of this.structures) {
        if (s.alive && s.built && s.type === ST.Shield) this.shieldTowers[this.players[s.owner].team].push(s);
      }
      this.shieldVersion = this.structVersion;
    }
    const r2 = SHIELD.radius * SHIELD.radius;
    for (const s of this.shieldTowers[this.players[owner].team]) {
      if (s.alive && sq(s.x - x) + sq(s.y - y) <= r2) return SHIELD.armor;
    }
    return 0;
  }

  /** One attack: `base` damage per shot plus the attacker's bonus against this target, minus armor on every shot. */
  damageUnit(v: Unit, base: number, attacker: number, srcType: UnitType, shots = 1, srcElite = false): void {
    const src = this.derived[attacker].stats[slotOf(srcType, srcElite)];
    const cls = UNIT_STATS[v.type].cls;
    const bonus = cls === 'light' ? src.bonusLight : cls === 'armored' ? src.bonusArmored : 0;
    const armor = this.unitArmor(v.owner, v.type, v.elite) + this.auraArmor(v.owner, v.x, v.y);
    v.hp -= Math.max(COMBAT.minDamage, base + bonus - armor) * shots;
    v.lastHitTick = this.tick;
    if (srcType === UT.Brute && this.players[attacker].level('slow')) {
      v.slowUntil = this.tick + Math.round(COMBAT.slowDuration * SIM_HZ);
      v.slowFactor = COMBAT.slowFactor;
    }
    if (v.hp <= 0) this.killUnit(v, attacker);
  }

  damageStruct(s: Structure, base: number, attacker: number, shots = 1): void {
    s.hp -= Math.max(COMBAT.minDamage, base - this.structArmor(s)) * shots;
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
    s.morph = null;
    if (s.type === ST.Bunker) {
      this.unload(s); // whoever was inside gets out
      this.players[s.owner].fellAs = ++this.bunkersFallen;
    }
    let bounty = 0;
    if (killer >= 0 && !this.allied(killer, s.owner)) {
      bounty = s.elite ? STRUCT_ORDERS.elite.bounty : STRUCT_STATS[s.type].bounty;
      this.addMinerals(killer, bounty);
      this.players[killer].stats.score += bounty;
      this.players[killer].stats.structuresDestroyed++;
    }
    if (s.type === ST.Bunker && s.built) { // an unfinished one never counted as built
      this.players[s.owner].stats.bunkersLost++;
      this.log.moments.push({ t: 'bunker', tick: this.tick, player: s.owner, by: killer });
    }
    this.events.push({ t: 'structDeath', owner: s.owner, type: s.type, x: s.x, y: s.y, killer, bounty, size: s.look });
    this.structVersion++;
    this.recountPlayers();
  }


  // ------------------------------------------------------------------ visibility and builder API

  unitVisibleTo(player: number, u: Unit): boolean {
    return this.allied(u.owner, player) || this.fog.isVisible(player, u.x, u.y) || this.fog.sensed(player, u.x, u.y);
  }

  structVisibilityFor(player: number, s: Structure): 0 | 1 | 2 {
    if (this.allied(s.owner, player) || this.fog.footprintVisible(player, s)) return 1;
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

  /** Why this builder cannot start this building here, or ''. */
  buildError(player: number, builder: number, struct: number, x: number, y: number): string {
    const p = this.players[player];
    const u = this.units[builder];
    const type = struct as StructType;
    if (!p.alive || !u || !u.alive || u.owner !== player || u.type !== UT.Builder) return 'Your builder is dead. It comes back in a few seconds';
    [x, y] = World.snap(type, x, y);
    const err = this.requirementError(player, type) || this.placementError(player, type, x, y);
    if (err) return err;
    if (type === ST.Turret && u.turretReady > this.tick) return `Next turret in ${Math.ceil((u.turretReady - this.tick) / SIM_HZ)}s`;
    const cost = STRUCT_STATS[type].cost;
    return p.minerals < cost ? `Not enough minerals (${cost} needed)` : '';
  }

  issueBuild(player: number, builder: number, struct: number, x: number, y: number): boolean {
    const p = this.players[player];
    const u = this.units[builder];
    const type = struct as StructType;
    const err = this.buildError(player, builder, struct, x, y);
    if (err) {
      this.events.push({ t: 'error', owner: player, msg: err });
      return false;
    }
    [x, y] = World.snap(type, x, y);
    const cost = STRUCT_STATS[type].cost;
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

  /** A builder can finish its own buildings, and repair a partner's finished ones. */
  mayRepair(player: number, s: Structure): boolean {
    return s.owner === player || (s.built && this.allied(s.owner, player));
  }

  /** Howitzers are machines: a builder can repair its own and a partner's. */
  mayRepairUnit(player: number, u: Unit | undefined): u is Unit {
    return !!u && u.alive && u.type === UT.Howitzer && this.allied(u.owner, player);
  }

  issueRepairUnit(player: number, builder: number, unit: number): boolean {
    const u = this.units[builder];
    if (!u || !u.alive || u.owner !== player || u.type !== UT.Builder || !this.mayRepairUnit(player, this.units[unit])) return false;
    this.cancelBuilderTask(u);
    u.order = Order.Repair;
    u.target = unit;
    u.targetIsStruct = false;
    u.field = null;
    return true;
  }

  issueRepair(player: number, builder: number, struct: number): boolean {
    const u = this.units[builder];
    const s = this.structById(struct);
    if (!u || !u.alive || u.owner !== player || u.type !== UT.Builder || !s || !s.alive || !this.mayRepair(player, s)) return false;
    this.cancelBuilderTask(u);
    u.order = Order.Repair;
    u.target = s.id;
    u.targetIsStruct = true;
    u.field = null;
    return true;
  }

  /** Sends the nearest builder to call a nuke. It goes off as soon as the builder is in range. */
  issueNuke(player: number, x: number, y: number): boolean {
    const p = this.players[player];
    if (!p.alive) return false;
    const fail = (msg: string) => {
      this.events.push({ t: 'error', owner: player, msg });
      return false;
    };
    if (p.nukes <= 0) return fail(`No nuke ready. Buy one in the upgrades card for ${NUKE.cost}`);
    x = clamp(x, 0, MAP.size);
    y = clamp(y, 0, MAP.size);
    if (!this.fog.isExplored(player, x, y)) return fail('You have not explored this area');
    let builder: Unit | null = null;
    let best = Infinity;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (!u.alive || u.owner !== player || u.type !== UT.Builder) continue;
      const d = hypot(u.x - x, u.y - y);
      if (d < best) {
        best = d;
        builder = u;
      }
    }
    if (!builder) return fail('Your builder is dead. It comes back in a few seconds');
    this.cancelBuilderTask(builder);
    builder.order = Order.Nuke;
    builder.anchorX = x;
    builder.anchorY = y;
    builder.field = null;
    builder.target = -1;
    builder.stuckTicks = 0;
    return true;
  }

  private launchNuke(player: number, x: number, y: number): void {
    const p = this.players[player];
    if (p.nukes <= 0) return;
    p.nukes--;
    p.stats.nukes++;
    this.nukes.push({ owner: player, x, y, launchTick: this.tick, detonateTick: this.tick + Math.round(NUKE.warning * SIM_HZ) });
    this.events.push({ t: 'nukeLaunch', owner: player, x, y });
  }

  buyNukeError(player: number): string {
    const p = this.players[player];
    if (p.nukeArm > 0) return `The next nuke is ready in ${Math.ceil(p.nukeArm / SIM_HZ)}s`;
    return p.nukes >= NUKE.max ? 'Use the nuke you have first' : '';
  }

  /** Turns the expert switch on, for good. */
  private turnOnExpert(player: number, help: boolean): boolean {
    const p = this.players[player];
    if (!p.alive || p.expert) return false;
    p.expert = true;
    this.events.push({ t: 'expert', owner: player, help });
    return true;
  }

  /** Teams that are far behind late in the match may skip the rules that protect beginners. */
  private helpTeamsBehind(): void {
    if (this.time < EXPERT.helpFrom || this.tick % (EXPERT.helpEvery * SIM_HZ) !== 0) return;
    for (const team of new Set(this.players.map((p) => p.team))) {
      const all = this.players.filter((p) => p.team === team);
      if (all.reduce((n, p) => n + p.bunkerCount, 0) >= EXPERT.helpBelow * all.length) continue;
      for (const p of all) this.turnOnExpert(p.id, true);
    }
  }

  issueBuyNuke(player: number): boolean {
    const p = this.players[player];
    if (!p.alive) return false;
    const err = this.buyNukeError(player);
    if (err) {
      this.events.push({ t: 'error', owner: player, msg: err });
      return false;
    }
    if (!this.pay(player, NUKE.cost)) return false;
    p.nukeArm = Math.round(NUKE.armTime * SIM_HZ);
    this.events.push({ t: 'nukeBought', owner: player });
    return true;
  }

  private pay(player: number, cost: number): boolean {
    const p = this.players[player];
    if (p.minerals < cost) {
      this.events.push({ t: 'error', owner: player, msg: `Not enough minerals (${cost} needed)` });
      return false;
    }
    p.minerals -= cost;
    return true;
  }

  private updateNukes(): void {
    for (const p of this.players) {
      if (p.nukeArm <= 0 || --p.nukeArm > 0) continue;
      p.nukes++;
      this.events.push({ t: 'nukeReady', owner: p.id });
    }
    this.helpTeamsBehind();
    for (let k = this.nukes.length - 1; k >= 0; k--) {
      const n = this.nukes[k];
      if (this.tick < n.detonateTick) continue;
      this.nukes.splice(k, 1);
      this.detonate(n.owner, n.x, n.y);
    }
  }

  /** Full damage in the middle, less toward the edge. Hits everything, the caster's own side included. */
  detonate(owner: number, x: number, y: number): void {
    const R = NUKE.radius;
    const share = (d: number) => NUKE.falloff.find(([k]) => d <= R * k)?.[1] ?? 0;
    const st = this.players[owner].stats;
    const kills = st.kills;
    const earned = st.mineralsEarned;
    const blast = { t: 'nukeBlast' as const, owner, x, y, kills: 0, minerals: 0 };
    this.events.push(blast);
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (!u.alive || u.inside >= 0) continue;
      const k = share(hypot(u.x - x, u.y - y));
      if (!k) continue;
      u.hp -= Math.max(COMBAT.minDamage, NUKE.damage * k);
      u.lastHitTick = this.tick;
      if (u.hp <= 0) this.killUnit(u, owner);
    }
    for (const s of this.structures) {
      if (!s.alive) continue;
      const k = share(this.distToStruct(s, x, y));
      if (!k) continue;
      s.hp -= Math.max(COMBAT.minDamage, NUKE.structDamage * k);
      s.lastHitTick = this.tick;
      if (s.hp <= 0) this.destroyStruct(s, owner);
    }
    blast.kills = st.kills - kills;
    this.log.moments.push({ t: 'nuke', tick: this.tick, player: owner, kills: blast.kills });
    blast.minerals = st.mineralsEarned - earned;
  }

  hasEliteBunker(player: number): boolean {
    return this.structures.some((s) => s.alive && s.owner === player && s.elite);
  }

  private builtBunkers(player: number): number {
    return this.structures.reduce((n, s) => n + (s.alive && s.built && s.owner === player && s.type === ST.Bunker ? 1 : 0), 0);
  }

  /** Howitzers this player has, is building, or has a builder walking to. */
  howitzerCount(player: number): number {
    let n = 0;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (!u.alive || u.owner !== player) continue;
      if (u.type === UT.Howitzer || (u.order === Order.Build && u.buildType === ST.GunSite && u.buildSite < 0)) n++;
    }
    for (const s of this.structures) if (s.alive && s.owner === player && s.type === ST.GunSite) n++;
    return n;
  }

  howitzerLimit(player: number): number {
    return 1 + this.structures.reduce((n, s) => n + (s.alive && s.owner === player && s.upgraded ? 1 : 0), 0);
  }

  /** What a player still needs before this can be built, or ''. */
  requirementError(player: number, type: StructType): string {
    if (type === ST.Depot && !this.players[player].expert && this.builtBunkers(player) < BUILD.depotNeedsBunkers) return `Needs ${BUILD.depotNeedsBunkers} bunkers`;
    if (type === ST.GunSite) {
      if (!this.hasEliteBunker(player)) return 'Needs an elite bunker';
      if (this.howitzerCount(player) >= this.howitzerLimit(player)) return 'Expand a supply cache to have one more Howitzer';
    }
    return '';
  }

  /** Buys an extra builder, delivered next to the given one. */
  issueExtraBuilder(player: number, builder: number): boolean {
    const u = this.units[builder];
    if (!this.players[player].alive || !u || !u.alive || u.owner !== player || u.type !== UT.Builder) return false;
    if (!this.hasEliteBunker(player)) {
      this.events.push({ t: 'error', owner: player, msg: 'Needs an elite bunker' });
      return false;
    }
    if (!this.pay(player, BUILD.extraBuilderCost)) return false;
    const nu = this.spawnUnit(player, UT.Builder, clamp(u.x + 2, 1, MAP.size - 1), u.y);
    if (nu) this.events.push({ t: 'spawn', owner: player, type: UT.Builder, x: nu.x, y: nu.y });
    return true;
  }

  // ------------------------------------------------------------------ orders on buildings

  structOrderCost(order: StructOrder): number {
    return STRUCT_ORDERS[order].cost;
  }

  /** Why this order cannot be given to this building, or ''. */
  structOrderError(s: Structure, order: StructOrder): string {
    if (!s.alive || !s.built) return 'Still under construction';
    if (s.morph) return 'Already busy';
    if (order === 'depot') return s.type !== ST.Depot ? 'Only for depots' : s.upgraded ? 'Already upgraded' : '';
    if (s.type !== ST.Bunker) return 'Only for bunkers';
    if (order === 'elite') {
      if (s.elite) return 'Already elite';
      if (s.retired) return 'This bunker is retired';
      return !this.players[s.owner].expert && this.builtBunkers(s.owner) < STRUCT_ORDERS.elite.needBunkers ? `Needs ${STRUCT_ORDERS.elite.needBunkers} bunkers` : '';
    }
    if (order === 'retire') return s.retired ? 'Already retired' : '';
    return s.retired ? '' : 'Not retired';
  }

  issueStructOrder(player: number, struct: number, order: StructOrder): boolean {
    const s = this.structById(struct);
    if (!this.players[player].alive || !s || s.owner !== player) return false;
    const err = this.structOrderError(s, order);
    if (err) {
      this.events.push({ t: 'error', owner: player, msg: err });
      return false;
    }
    if (!this.pay(player, STRUCT_ORDERS[order].cost)) return false;
    s.morph = order;
    s.morphLeft = Math.round(STRUCT_ORDERS[order].time * SIM_HZ);
    this.events.push({ t: 'structOrder', owner: player, id: s.id, order, done: false });
    if (s.morphLeft <= 0) this.finishStructOrder(s);
    return true;
  }

  private finishStructOrder(s: Structure): void {
    const order = s.morph!;
    s.morph = null;
    s.morphLeft = 0;
    if (order === 'elite') s.elite = true;
    else if (order === 'depot') s.upgraded = true;
    else s.retired = order === 'retire';
    const max = this.structMaxHp(s);
    s.hp += max - s.maxHp;
    s.maxHp = max;
    this.recountPlayers();
    this.events.push({ t: 'structOrder', owner: s.owner, id: s.id, order, done: true });
  }

  /** Cancels construction or an order in progress and gives back most of the price. */
  issueCancelStruct(player: number, struct: number): boolean {
    const s = this.structById(struct);
    if (!s || !s.alive || s.owner !== player) return false;
    let cost = 0;
    if (!s.built) cost = STRUCT_STATS[s.type].cost;
    else if (s.morph) cost = STRUCT_ORDERS[s.morph].cost;
    else return false;
    this.players[player].minerals += Math.round(cost * BUILD.cancelRefund);
    if (s.built) s.morph = null;
    else this.destroyStruct(s, -1);
    return true;
  }

  /** Blows up one of the player's own buildings. No refund. */
  /** Only a healthy, empty building can be blown up, so nobody can deny the reward for one that is about to fall. */
  selfDestructError(s: Structure): string {
    if (!s.alive || !s.built) return 'Still under construction';
    if (s.hp < s.maxHp) return 'Only at full health';
    return s.type === ST.Bunker && this.garrisonOf(s).length ? 'Unload everyone first' : '';
  }

  issueSelfDestruct(player: number, struct: number): boolean {
    const s = this.structById(struct);
    if (!s || s.owner !== player) return false;
    const err = this.selfDestructError(s);
    if (err) {
      this.events.push({ t: 'error', owner: player, msg: err });
      return false;
    }
    this.destroyStruct(s, -1);
    return true;
  }

  // ------------------------------------------------------------------ upgrades

  /** Why this upgrade cannot be bought yet, or ''. */
  upgradeBlocked(player: number, id: string): string {
    const def = UPGRADES.find((u) => u.id === id);
    if (!def?.needs) return '';
    if (def.needs.includes(UT.Howitzer) && this.structures.some((s) => s.alive && s.owner === player && s.type === ST.GunSite)) return '';
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (u.alive && u.owner === player && def.needs.includes(u.type)) return '';
    }
    return `Needs a ${def.needs.map((t) => UNIT_STATS[t].name).join(' or ')}`;
  }

  issueUpgrade(player: number, id: string): boolean {
    const p = this.players[player];
    const def = UPGRADES.find((u) => u.id === id);
    if (!p.alive || !def) return false;
    const lvl = p.level(id);
    if (lvl >= def.maxLevel) return false;
    const blocked = this.upgradeBlocked(player, id);
    if (blocked) {
      this.events.push({ t: 'error', owner: player, msg: blocked });
      return false;
    }
    if (!this.pay(player, upgradeCost(def, lvl))) return false;
    p.upgrades[id] = lvl + 1;
    const oldTrooperHp = this.derived[player].hp[UT.Trooper];
    this.recomputeDerived(player);
    // more health applies instantly to existing units
    const hpGain = this.derived[player].hp[UT.Trooper] - oldTrooperHp;
    if (hpGain > 0) {
      for (let i = 0; i < this.unitHigh; i++) {
        const u = this.units[i];
        if (u.alive && u.owner === player && u.type === UT.Trooper) u.hp += hpGain;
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

  /** Placement check for a structure footprint centred at (x, y). Returns an error message or ''. */
  /** The tile diagonal to a player's own corner, which stays free for a Howitzer until the expert switch is on. */
  keptForGun(player: number, x: number, y: number): boolean {
    if (this.players[player].expert) return false;
    const [hx, hy] = this.starts[player];
    const c = MAP.size / 2;
    return sameTile(x, y, hx < c ? TILE * 1.5 : MAP.size - TILE * 1.5, hy < c ? TILE * 1.5 : MAP.size - TILE * 1.5);
  }

  placementError(player: number, type: StructType, x: number, y: number, ignorePending = false): string {
    const half = STRUCT_STATS[type].size / 2;
    const gap = BUILD.structGap;
    if (x - half < 1 || y - half < 1 || x + half > MAP.size - 1 || y + half > MAP.size - 1) return 'Too close to the map edge';
    if (overlapsBay(x, y, half + 0.5)) return 'Upgrade bays are off limits';
    if (type === ST.Bunker && MAP.bunkerWithinTile && !withinOneTile(x, y, half)) return 'A bunker must fit inside one tile';
    if (type !== ST.Turret && type !== ST.GunSite && this.keptForGun(player, x, y)) return 'Kept free for a Howitzer. The expert switch in the upgrades opens it';
    const c = MAP.size / 2;
    if (Math.max(Math.abs(x - c), Math.abs(y - c)) < half + 4) return 'Too close to the watchtower';
    for (const r of this.map.rocks) {
      const qx = clamp(r.x, x - half, x + half);
      const qy = clamp(r.y, y - half, y + half);
      if (hypot(r.x - qx, r.y - qy) < r.r + 0.6) return 'Blocked by rocks';
    }
    for (const s of this.structures) {
      if (!s.alive) continue;
      if (Math.abs(s.x - x) < s.half + half + gap && Math.abs(s.y - y) < s.half + half + gap) return 'Too close to another building';
      if (type === ST.Bunker && s.type === ST.Bunker && sameTile(s.x, s.y, x, y)) return 'One bunker per tile';
    }
    if (!ignorePending) {
      // other builders already heading to a nearby site
      for (let i = 0; i < this.unitHigh; i++) {
        const u = this.units[i];
        if (!u.alive || u.order !== Order.Build || u.buildSite >= 0) continue;
        const oh = STRUCT_STATS[u.buildType].size / 2;
        if (Math.abs(u.anchorX - x) < oh + half + gap && Math.abs(u.anchorY - y) < oh + half + gap) return 'Another building is planned here';
        if (type === ST.Bunker && u.buildType === ST.Bunker && sameTile(u.anchorX, u.anchorY, x, y)) return 'One bunker per tile';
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
    const maxR = MAX_UNIT_RADIUS;
    for (let i = 0; i < this.unitHigh; i++) {
      const a = units[i];
      if (!a.alive || a.inside >= 0) continue;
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
          d = hypot(dx, dy) || 1;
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
        if ((a.siege > 0 || b.siege > 0) && !(a.siege > 0 && b.siege > 0)) {
          // a gun dug into the ground does not budge; the other unit goes around
          wa = a.siege > 0 ? 0 : 1;
          wb = 1 - wa;
        }
        a.x -= nx * overlap * wa;
        a.y -= ny * overlap * wa;
        b.x += nx * overlap * wb;
        b.y += ny * overlap * wb;
      }
    }
    // static obstacles and map bounds
    for (let i = 0; i < this.unitHigh; i++) {
      const u = units[i];
      if (!u.alive || u.inside >= 0) continue;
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
      if (bayWithin(u.x, u.y, u.radius) && (bayAt(u.x, u.y) >= 0 || bayAt(u.x - u.radius, u.y - u.radius) >= 0 || bayAt(u.x + u.radius, u.y + u.radius) >= 0 ||
        bayAt(u.x - u.radius, u.y + u.radius) >= 0 || bayAt(u.x + u.radius, u.y - u.radius) >= 0)) {
        for (let p = 0; p < 4; p++) pushOutOfBay(u, bayRect(p));
      }
      u.x = clamp(u.x, u.radius, MAP.size - u.radius);
      u.y = clamp(u.y, u.radius, MAP.size - u.radius);
    }
  }
}

function mean(list: readonly Unit[], key: 'x' | 'y'): number {
  let sum = 0;
  for (const u of list) sum += u[key];
  return sum / list.length;
}

/** A quick no for the units that are nowhere near a corner bay, which is nearly all of them. */
function bayWithin(x: number, y: number, r: number): boolean {
  const w = MAP.bayTiles * TILE + r;
  return (x <= w || x >= MAP.size - w) && (y <= w || y >= MAP.size - w);
}

function sameTile(x0: number, y0: number, x1: number, y1: number): boolean {
  return tileIndex(x0) === tileIndex(x1) && tileIndex(y0) === tileIndex(y1);
}

/** The spot on the playfield closest to a clicked one: inside the map, outside the corner bays. */
function playfieldPoint(px: number, py: number): [number, number] {
  let x = clamp(px, 0.5, MAP.size - 0.5);
  let y = clamp(py, 0.5, MAP.size - 0.5);
  const corner = bayAt(x, y);
  if (corner < 0) return [x, y];
  const [x0, y0, x1, y1] = bayRect(corner);
  const toX = x0 > 0 ? x0 - 1 : x1 + 1;
  const toY = y0 > 0 ? y0 - 1 : y1 + 1;
  if (Math.abs(toX - x) < Math.abs(toY - y)) x = toX;
  else y = toY;
  return [x, y];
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
