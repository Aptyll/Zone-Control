import {
  BUILD, COMBAT, CROWD, CRYSTALS, CRYSTAL_PICKUP_RADIUS, CRYSTAL_SPAWN, DT, EXPERT, FRONT, GARRISON, GROUP, INCOME, LIMITS, MAP, MAX_ORDERS, MAX_WAYPOINTS, MODES,
  NUKE, RAIDER_CHARGE, RING_SPAWN, SHIELD, SIEGE, SIGNAL, SIM_HZ, SPAWN, ST, START, STIM, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TILE, TRADE, TURRET,
  UNIT_STATS, UPGRADES, UPGRADE_EFFECTS, UT, statsOf, upgradeCost,
  type Difficulty, type Mode, type StructType, type UnitStats, type UnitType,
} from '../config';
import { Crowd } from './crowd';
import {
  Leg, Order, Player, Projectile, Structure, Unit, type Crystal, type LegType, type NukeStrike, type Signal, type SignalKind, type RallyStop, type SimEvent,
  type Site, type Someone, type Step, type StructOrder, type Waypoint,
} from './entities';
import { atan2, cos, hypot, sin, sq } from './exact';
import { Fog } from './fog';
import { Places, gather, placeInGroup } from './formation';
import { bayAt, bayRect, buildMap, nearCorner, overlapsBay, ringAt, startPositions, tileIndex, withinOneTile, type MapData } from './map';
import { FrontRow, inReach } from './front';
import { MatchLog } from './matchLog';
import { Rng } from './rng';
import { SpatialHash } from './spatial';
import { RANK, Targeting, gap, type Body } from './targeting';
import { Ways, type Board, type Point } from './ways';

export interface WorldOptions {
  seed?: number;
  /** Difficulty per AI player; index 0 is ignored when the human plays. */
  difficulties?: Difficulty[];
  humanPlayer?: boolean;
  mode?: Mode;
  /** Draws the starting corners from the seed, like the original. Off: every player has a fixed one, the first at bottom left. */
  randomCorners?: boolean;
}

/** With `queue` (Shift) an order comes after the ones its units already have. Whoever has none starts at once. */
export type Command =
  /** Lets the partners command this player's army too, or no longer. */
  | { t: 'share'; player: number; on: boolean }
  /** A player without bunkers leads the army of a computer partner from now on. */
  | { t: 'takeOver'; player: number }
  /** Shows the partners a spot: attack here, defend here. */
  | { t: 'signal'; player: number; kind: SignalKind; x: number; y: number }
  | { t: 'move'; player: number; units: number[]; x: number; y: number; attack: boolean; queue?: boolean }
  /** Walk between here and there, fighting on the way, until told otherwise. */
  | { t: 'patrol'; player: number; units: number[]; x: number; y: number; queue?: boolean }
  | { t: 'attack'; player: number; units: number[]; target: number; isStruct: boolean; queue?: boolean }
  /** Only Hold can wait its turn. */
  | { t: 'stop'; player: number; units: number[]; hold?: boolean; queue?: boolean }
  /** Only digging in can wait its turn. */
  | { t: 'deploy'; player: number; units: number[]; on: boolean; queue?: boolean }
  | { t: 'stim'; player: number; units: number[] }
  | { t: 'garrison'; player: number; units: number[]; bunker: number; queue?: boolean }
  | { t: 'unload'; player: number; bunkers: number[] }
  /** Rally points belong to bunkers. Without `bunkers`, all of the player's bunkers get this one. New soldiers follow `unit`, somebody of their side, and go to the point once that is gone. */
  | { t: 'rally'; player: number; x: number; y: number; unit?: number; bunkers?: number[]; queue?: boolean }
  | InstantCommand;

/** Orders that take effect the moment they are given, so the interface can say at once whether they worked. */
export type InstantCommand =
  /** Hands minerals to a partner. */
  | { t: 'give'; player: number; to: number; amount: number }
  | { t: 'build'; player: number; builder: number; struct: number; x: number; y: number; queue?: boolean }
  | { t: 'repair'; player: number; builder: number; struct: number; queue?: boolean }
  | { t: 'repairUnit'; player: number; builder: number; unit: number; queue?: boolean }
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
  'give', 'build', 'repair', 'repairUnit', 'expert', 'autoRepair', 'extraBuilder', 'nuke', 'buyNuke', 'upgrade', 'autoBuy', 'structOrder', 'cancelStruct', 'selfDestruct',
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
/** Square cells that find the buildings close to a point. */
const CELLS = Math.ceil(MAP.size / MAP.lookupCell);
const cellIndex = (v: number) => clamp(Math.floor(v / MAP.lookupCell), 0, CELLS - 1);
/** Who did it: the player, the soldier, and the building the shot came from. A projectile is one. */
type Attack = Pick<Projectile, 'owner' | 'shooter' | 'post'>;

const REGEN_TICKS = 4;
/** A dead unit's id is not reused for this long, so shots and orders still aimed at it cannot land on whoever comes next. */
const ID_REUSE_TICKS = 3 * SIM_HZ;
/** Orders nobody comes back from, and what to say to whoever plans more after them. */
const FOR_GOOD: Partial<Record<Step['t'], string>> = {
  enter: 'They stay inside that bunker. Nothing can come after it',
  deploy: 'They dig in there. Nothing can come after it',
  hold: 'They hold that spot. Nothing can come after it',
};

/** On the way to a place of its own. */
const walksToSpot = (u: Unit) => u.order === Order.Move || u.order === Order.AttackMove || u.order === Order.Return;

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
  private readonly ways = new Ways();
  private readonly crowd = new Crowd();
  readonly hash: SpatialHash;
  /** Only the units that stand still. */
  readonly standing = new SpatialHash(MAP.size, MAP.hashCell, LIMITS.maxUnits);
  /** The same units as `hash`, in smaller cells: finds who touches whom faster. */
  private readonly close = new SpatialHash(MAP.size, MAP.touchCell, LIMITS.maxUnits);
  /** The id of the building that covers each cell or a part of it, or -1. */
  private readonly structCell = new Int32Array(CELLS * CELLS).fill(-1);
  private rockCells: number[][];
  tick = 0;
  structVersion = 0;
  private groundVersion = -1;
  /** A living player of the team that won, or -1 while the match is on. */
  winner = -1;
  /** Bunkers destroyed so far, in the whole match. */
  private bunkersFallen = 0;
  private nextStructId = 0;
  private queue: Command[] = [];
  private freeUnits: number[] = [];
  /** Pool slots of units that died a moment ago, oldest first. */
  private coolingUnits: Array<{ id: number; tick: number }> = [];
  /** Whose gun goes off at the end of this tick. */
  private shooters: Unit[] = [];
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
  private targeting = new Targeting(this);
  private readonly front: FrontRow;

  constructor(opts: WorldOptions = {}) {
    this.rng = new Rng(opts.seed ?? MAP.seed);
    this.map = buildMap();
    this.mode = opts.mode ?? 'ffa';
    for (let i = 0; i < LIMITS.maxUnits; i++) this.units.push(new Unit(i));
    for (let i = LIMITS.maxUnits - 1; i >= 0; i--) this.freeUnits.push(i);
    for (let i = 0; i < LIMITS.maxProjectiles; i++) this.projectiles.push(new Projectile());
    this.hash = new SpatialHash(MAP.size, MAP.hashCell, LIMITS.maxUnits);
    this.qbuf = new Int32Array(LIMITS.maxUnits);
    const fw = CELLS;
    this.rockCells = Array.from({ length: fw * fw }, () => []);
    this.map.rocks.forEach((r, i) => {
      const reach = r.r + 1.5;
      const cs = MAP.lookupCell;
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
    this.front = new FrontRow(this, teams.length);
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
    s.clearUntil = this.tick + GROUP.leaveSite * SIM_HZ;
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

  /** The ground as it is built up now, for units of one size. */
  private board(radius: number): Board {
    return this.ground().board(radius);
  }

  private ground(): Ways {
    if (this.groundVersion !== this.structVersion) this.rebuildGround();
    return this.ways;
  }

  private rebuildGround(): void {
    this.groundVersion = this.structVersion;
    const standing = this.structures.filter((s) => s.alive);
    this.ways.setBlocks([...this.map.blocks, ...standing.map((s) => ({ x: s.x, y: s.y, halfX: s.half, halfY: s.half }))]);
    this.structCell.fill(-1);
    for (const s of standing) {
      for (let row = cellIndex(s.y - s.half); row <= cellIndex(s.y + s.half - 0.001); row++) {
        for (let col = cellIndex(s.x - s.half); col <= cellIndex(s.x + s.half - 0.001); col++) this.structCell[row * CELLS + col] = s.id;
      }
    }
  }

  /** The building whose footprint covers this point, if any. */
  private structAt(x: number, y: number): Structure | undefined {
    this.ground();
    const s = this.structures[this.structCell[cellIndex(y) * CELLS + cellIndex(x)]];
    return s && s.alive && this.distToStruct(s, x, y) === 0 ? s : undefined;
  }

  private enemyStructAt(x: number, y: number, owner: number): Structure | undefined {
    const s = this.structAt(x, y);
    return s && !this.allied(s.owner, owner) ? s : undefined;
  }

  /** Where units of this size stop when they are sent to a point: right there, or as close as they can stand. In front of a building that is on their side. */
  private openSpot(x: number, y: number, from: Point, radius: number): Point {
    const board = this.board(radius);
    if (this.structAt(x, y)) {
      const d = hypot(from.x - x, from.y - y) || 1;
      for (let s = 1; s < d; s++) {
        const p = { x: x + ((from.x - x) / d) * s, y: y + ((from.y - y) / d) * s };
        if (board.free(p.x, p.y)) return p;
      }
    }
    return board.closest(x, y);
  }

  /** A stop for every one of these units at a point they are sent to together. */
  private stopsAt(group: readonly Unit[], x: number, y: number, attack: boolean): Waypoint[] {
    const from = { x: mean(group, 'x'), y: mean(group, 'y') };
    const size = Math.max(...group.map((u) => u.radius));
    const goal = this.openSpot(x, y, from, size);
    const s = this.structAt(x, y);
    if (s && attack && !this.allied(s.owner, group[0].owner)) {
      // attacking a building: nobody lines up behind the others, everyone keeps coming until it is in range
      return group.map((u) => {
        const spot = u.type === UT.Builder ? goal : s;
        return { x: goal.x, y: goal.y, spotX: spot.x, spotY: spot.y, attack: spot === s };
      });
    }
    const { middle, places, onGoal } = gather(group, goal, this.openSpot(x, y, from, size + GROUP.wallGap), this.ways);
    return places.map((p, i) => {
      const way = i === onGoal ? goal : middle;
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
    u.life++;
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
    u.kills = 0;
    u.stimUntil = -1;
    u.turretReady = 0;
    u.cooldown = 0;
    u.slowUntil = 0;
    u.slowFactor = 1;
    u.order = Order.Idle;
    u.side = u.squeezeUntil = 0;
    u.nextRoom = u.flank = 0;
    u.anchorX = x;
    u.anchorY = y;
    u.away = u.gaveUp = false;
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
    if (u.inRange) this.front.opens(u);
    this.players[u.owner].supplyUsed -= UNIT_STATS[u.type].supply;
    this.coolingUnits.push({ id: u.id, tick: this.tick });
  }

  /** Counts a kill for the soldier who fired, and for the bunker it stands in or the turret. Whoever fell meanwhile gets nothing. */
  private credit({ owner, shooter, post }: Attack): void {
    const u = this.units[shooter];
    if (u?.alive && u.owner === owner) u.kills++;
    const s = this.structures[post];
    if (s?.alive) s.kills++;
  }

  killUnit(u: Unit, killer: number, by?: Attack): void {
    if (!u.alive) return;
    let bounty = 0;
    if (killer >= 0 && !this.allied(killer, u.owner)) {
      bounty = statsOf(u.type, u.elite).bounty;
      this.addMinerals(killer, bounty);
      this.players[killer].stats.kills++;
      this.players[killer].stats.killed[u.type]++;
      if (by) this.credit(by);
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
   * A player left, or is a computer whose partner takes over: `to` commands both armies from now on and both spend from
   * one purse. Without bunkers `to` has nothing to spend on, so the purse stays where it is.
   * Soldiers, buildings, upgrades and supply stay with their own player, so everything can be given back.
   */
  handOver(player: number, to: number): void {
    const p = this.players[player];
    const q = this.players[to];
    if (player === to || !this.allied(player, to) || p.commander === to) return;
    if (q.commander === player) this.takeBack(to); // one leaves in the same moment as the other returns
    if (q.alive) {
      q.minerals += p.minerals;
      p.purse = q.purse;
    }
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

  /** The computer partner whose army this player may take over, or -1. Only somebody without bunkers of their own may. */
  successor(player: number): number {
    if (this.players[player].alive) return -1;
    return this.partners(player).find((q) => q.alive && q.isAI && q.commander === q.id)?.id ?? -1;
  }

  /** Whether `to` may command the army of their partner `player`, who shares control. */
  shares(player: number, to: number): boolean {
    return player !== to && this.players[player].sharing && this.allied(player, to);
  }

  /** Somebody else sits in a seat of this team now. Sharing control was meant for whoever was there before. */
  stopSharing(player: number): void {
    for (const p of this.players) if (this.allied(p.id, player)) p.sharing = false;
  }

  /** Orders a unit to move (or attack-move) to its own place at (spotX, spotY), on the shared way to (x, y). */
  private orderMove(u: Unit, x: number, y: number, attack: boolean, spotX = x, spotY = y): void {
    u.order = attack ? Order.AttackMove : Order.Move;
    u.goalX = x;
    u.goalY = y;
    u.spotX = spotX;
    u.spotY = spotY;
    u.nextLook = u.nextRoom = 0;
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

  /** How many orders a unit still has to carry out. What it does by itself does not count: guarding a spot, going back there, repairs nobody asked for. */
  jobs(u: Unit): number {
    const free = u.order === Order.Idle || u.order === Order.Return || (u.order === Order.Repair && !u.forcedTarget);
    return free ? 0 : 1 + u.path.length;
  }

  /** Why nothing more can be planned for a unit, or ''. */
  private planError(u: Unit): string {
    const last = u.path[u.path.length - 1]?.t ?? (u.order === Order.Garrison ? 'enter' : 'go');
    return FOR_GOOD[last] ?? (u.path.length >= MAX_ORDERS ? `Nobody remembers more than ${MAX_ORDERS} orders in a row` : '');
  }

  /**
   * Gives each unit its order: now, or with `queue` after those it has. When nobody can take it, the player is told why
   * and this is false.
   */
  private give(units: readonly Unit[], steps: readonly Step[], queue = false): boolean {
    let why = '';
    let taken = false;
    units.forEach((u, i) => {
      if (queue && this.jobs(u)) {
        const no = this.planError(u);
        if (no) {
          why = no;
          return;
        }
        this.append(u, steps[i]);
      } else {
        if (u.type === UT.Builder) this.cancelBuilderTask(u);
        u.path = [];
        u.patrol = false;
        this.begin(u, steps[i]);
      }
      taken = true;
    });
    if (why && !taken) this.events.push({ t: 'error', owner: units[0].owner, msg: why });
    return taken;
  }

  /** Puts an order at the end of a unit's plan. */
  private append(u: Unit, step: Step): void {
    const { path } = u;
    if (step.t === 'go') {
      const goesRound = u.patrol || path.some((s) => s.t === 'go' && s.patrol);
      path.push({ ...step, patrol: step.patrol && !goesRound, back: undefined }); // on a patrol it is one more stop
      return;
    }
    // whoever has something else to do does not patrol forever: it only finishes the way it is on
    if (u.patrol) path.length = 0;
    u.patrol = false;
    for (const s of path) if (s.t === 'go') s.patrol = false;
    path.push(step);
  }

  /** Starts an order. False when it makes no sense any more. */
  private begin(u: Unit, step: Step): boolean {
    switch (step.t) {
      case 'go': {
        // whoever walked here comes back to the same place in its group
        const walked = u.order === Order.Move || u.order === Order.AttackMove;
        const back = step.back ?? (walked ? { x: u.goalX, y: u.goalY, spotX: u.spotX, spotY: u.spotY, attack: true } : { x: u.x, y: u.y, spotX: u.x, spotY: u.y, attack: true });
        this.orderMove(u, step.x, step.y, step.attack, step.spotX, step.spotY);
        if (step.patrol) {
          u.path = [{ t: 'go', ...back }];
          u.patrol = true;
        }
        return true;
      }
      case 'attack':
      case 'repair': {
        const target = step.isStruct ? this.structures[step.target] : this.units[step.target];
        if (!target?.alive || (target instanceof Unit && target.life !== step.life)) return false;
        u.order = step.t === 'repair' ? Order.Repair : step.isStruct ? Order.AttackStruct : Order.AttackUnit;
        u.target = step.target;
        u.targetIsStruct = step.isStruct;
        u.forcedTarget = true;
        u.hold = false;
        u.nextLook = u.nextRoom = 0;
        return true;
      }
      case 'follow': {
        const v = this.leading(step);
        if (!v || v === u) return false;
        this.orderMove(u, v.x, v.y, false);
        u.order = Order.Follow;
        u.leader = { unit: step.unit, life: step.life };
        u.beside = false;
        return true;
      }
      case 'enter': {
        const s = this.structures[step.bunker];
        if (!s.alive || !s.built || this.garrisonOf(s).length >= this.garrisonCapacity(s.owner)) return false;
        this.orderMove(u, u.x, u.y, false);
        u.order = Order.Garrison;
        u.target = s.id;
        u.targetIsStruct = true;
        return true;
      }
      case 'build':
        u.order = Order.Build;
        u.buildType = step.type;
        u.buildSite = -1;
        u.task = step.cost;
        u.anchorX = step.x;
        u.anchorY = step.y;
        u.nextLook = 0;
        u.stuckTicks = 0; // or it would give up at once after a site it could not reach
        u.target = -1;
        u.forcedTarget = false;
        return true;
      case 'deploy':
        this.setSiege(u, true);
        return true;
      case 'hold':
        this.stand(u, true);
        return true;
    }
  }

  /** Its order is over, carried out or not: on to the next one that still makes sense, or stay here. */
  private goOn(u: Unit): void {
    const { path, patrol } = u;
    if (patrol) path.push({ t: 'go', x: u.goalX, y: u.goalY, spotX: u.spotX, spotY: u.spotY, attack: true });
    if (u.type === UT.Builder) this.endTask(u);
    u.path = [];
    u.patrol = false;
    for (let next = path.shift(); next; next = path.shift()) {
      if (!this.begin(u, next)) continue;
      u.path = [...path, ...u.path];
      u.patrol ||= patrol;
      return;
    }
    this.setIdle(u);
  }

  /** Drops the target and stays here. With `hold` it does not chase either. */
  private stand(u: Unit, hold: boolean): void {
    u.target = -1;
    u.forcedTarget = false;
    this.setIdle(u);
    u.hold = hold;
  }

  /** Digs a Howitzer in, or packs it up. */
  private setSiege(u: Unit, on: boolean): void {
    if ((u.siegeGoal === 1) !== on) {
      u.siegeGoal = on ? 1 : 0;
      this.events.push({ t: 'siege', owner: u.owner, unit: u.id, x: u.x, y: u.y, deploy: on });
    }
    u.target = -1;
    u.forcedTarget = false;
    this.setIdle(u);
  }

  private setIdle(u: Unit): void {
    u.order = Order.Idle;
    u.path = [];
    u.patrol = false;
    u.anchorX = u.x;
    u.anchorY = u.y;
    u.away = u.gaveUp = false;
    if (u.forcedTarget) {
      u.target = -1;
      u.forcedTarget = false;
    }
  }

  // ------------------------------------------------------------------ commands

  /** Those of the units that are alive, belong to the player and are not inside a bunker. */
  private listening(p: Player, ids: readonly number[]): Unit[] {
    return ids.map((id) => this.units[id]).filter((u) => u?.alive && u.owner === p.id && u.inside < 0);
  }

  issue(cmd: Command): void {
    this.queue.push(cmd);
  }

  /** Carries out an instant order now. False when it was refused. */
  perform(cmd: InstantCommand): boolean {
    const p = this.players[cmd.player];
    if (!p || !p.alive) return false;
    switch (cmd.t) {
      case 'give': return this.issueGive(p.id, cmd.to, cmd.amount);
      case 'build': return this.issueBuild(p.id, cmd.builder, cmd.struct, cmd.x, cmd.y, cmd.queue);
      case 'repair': return this.issueRepair(p.id, cmd.builder, cmd.struct, cmd.queue);
      case 'extraBuilder': return this.issueExtraBuilder(p.id, cmd.builder);
      case 'nuke': return this.issueNuke(p.id, cmd.x, cmd.y);
      case 'buyNuke': return this.issueBuyNuke(p.id);
      case 'upgrade': return this.issueUpgrade(p.id, cmd.id);
      case 'structOrder': return this.issueStructOrder(p.id, cmd.struct, cmd.order);
      case 'cancelStruct': return this.issueCancelStruct(p.id, cmd.struct);
      case 'selfDestruct': return this.issueSelfDestruct(p.id, cmd.struct);
      case 'repairUnit': return this.issueRepairUnit(p.id, cmd.builder, cmd.unit, cmd.queue);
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
    // these two are for players without bunkers too
    if (cmd.t === 'signal') return this.signal(p, cmd.kind, cmd.x, cmd.y);
    if (cmd.t === 'takeOver') {
      const partner = this.successor(p.id);
      if (partner >= 0) this.handOver(partner, p.id);
      return;
    }
    if (!p.alive) return;
    switch (cmd.t) {
      default:
        this.perform(cmd);
        break;
      case 'share':
        if (p.sharing === cmd.on) return;
        p.sharing = cmd.on;
        this.events.push({ t: 'share', player: p.id, on: cmd.on });
        return;
      case 'move': {
        const units = this.listening(p, cmd.units);
        if (!units.length) return;
        const stops = this.stopsAt(units, ...playfieldPoint(cmd.x, cmd.y), cmd.attack);
        this.give(units, stops.map((stop) => ({ t: 'go', ...stop })), cmd.queue);
        break;
      }
      case 'patrol': {
        const units = this.listening(p, cmd.units).filter((u) => u.type !== UT.Builder);
        if (!units.length) return;
        const there = this.stopsAt(units, ...playfieldPoint(cmd.x, cmd.y), true);
        // the way back leads to where the middle of the group is now, so it stays together
        const back = this.stopsAt(units, mean(units, 'x'), mean(units, 'y'), true);
        this.give(units, there.map((stop, i) => ({ t: 'go', ...stop, patrol: true, back: back[i] })), cmd.queue);
        break;
      }
      case 'attack': {
        const target = cmd.isStruct ? this.structById(cmd.target) : this.units[cmd.target];
        if (!target?.alive) return;
        const units = this.listening(p, cmd.units).filter((u) => u.type !== UT.Builder);
        const life = target instanceof Unit ? target.life : 0;
        this.give(units, units.map(() => ({ t: 'attack', target: target.id, isStruct: cmd.isStruct, life })), cmd.queue);
        break;
      }
      case 'stop': {
        const units = this.listening(p, cmd.units);
        if (cmd.hold && cmd.queue) {
          this.give(units, units.map(() => ({ t: 'hold' })), true);
          return;
        }
        for (const u of units) {
          if (u.type === UT.Builder) this.cancelBuilderTask(u);
          this.stand(u, !!cmd.hold);
        }
        break;
      }
      case 'deploy': {
        const units = this.listening(p, cmd.units).filter((u) => u.type === UT.Howitzer);
        if (cmd.on && cmd.queue) this.give(units, units.map(() => ({ t: 'deploy' })), true);
        else for (const u of units) this.setSiege(u, cmd.on);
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
        const room = this.garrisonCapacity(s.owner) - this.garrisonOf(s).length;
        const units = this.listening(p, cmd.units).filter((u) => isInfantry(u.type)).slice(0, Math.max(0, room));
        this.give(units, units.map(() => ({ t: 'enter', bunker: s.id })), cmd.queue);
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
        const u = cmd.unit === undefined ? undefined : this.units[cmd.unit];
        const stop: RallyStop = { x, y };
        if (u && this.allied(u.owner, cmd.player)) stop.leader = { unit: u.id, life: u.life };
        for (const s of this.structures) {
          if (!s.alive || s.owner !== cmd.player || s.type !== ST.Bunker) continue;
          if (cmd.bunkers && !cmd.bunkers.includes(s.id)) continue;
          if (!cmd.queue) s.rally = [];
          if (s.rally.length < MAX_WAYPOINTS) s.rally.push(stop);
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
    // a person whose bunkers are gone still watches, and has to see the answers
    if (!this.partners(p.id).some((q) => (q.alive || !q.isAI) && q.commander !== p.commander)) return;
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
    const { x: tx, y: ty } = s.rally[0] ?? { x: MAP.size / 2, y: MAP.size / 2 };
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
      this.goOn(u);
      return;
    }
    const d = this.distToStruct(s, u.x, u.y);
    if (d <= u.radius + 1) {
      if (this.garrisonOf(s).length >= this.garrisonCapacity(s.owner)) {
        u.target = -1;
        this.goOn(u);
        return;
      }
      u.inside = s.id;
      u.x = u.px = s.x;
      u.y = u.py = s.y;
      u.vx = u.vy = 0;
      u.target = -1;
      u.order = Order.Idle;
      return;
    }
    this.walkTo(u, this.wallOf(s, u), this.currentSpeed(u)); // any side will do
  }

  /** Shoots from the bunker's walls: range counts from its edge, a little longer than outside. */
  private updateGarrisoned(u: Unit): void {
    const s = this.structures[u.inside];
    const range = this.derived[u.owner].range[slotOf(u.type, u.elite)] + GARRISON.rangeBonus;
    if (this.aimFrom(s, u, range, u.acquirePhase) && u.cooldown <= 0) this.shooters.push(u);
  }

  /** Keeps or renews the target of a gun that cannot move: `gun` is the soldier or turret, `at` the building it shoots from. */
  private aimFrom(at: Structure, gun: Body, range: number, phase: number): boolean {
    let t = this.targetOf(gun);
    if (t && gap(at, t) > range) t = null;
    if ((!t && gun.target >= 0) || (this.tick + phase) % COMBAT.acquireEveryTicks === 0) t = this.targeting.choose(at, t, range);
    this.setTarget(gun, t);
    return t !== null;
  }

  /** What a builder's player gets back when it drops everything: the price of all buildings that are not placed yet. */
  reserved(u: Unit): number {
    const walking = u.order === Order.Build && u.buildSite < 0 && u.buildType >= 0;
    return u.path.reduce((sum, s) => sum + (s.t === 'build' ? s.cost : 0), walking ? u.task : 0);
  }

  /** Cancels everything a builder has to do. */
  cancelBuilderTask(u: Unit): void {
    this.players[u.owner].minerals += this.reserved(u);
    u.task = 0;
    u.path = [];
    this.endTask(u);
  }

  /** A builder's current job is over. What a building cost that was never placed comes back. */
  private endTask(u: Unit): void {
    if (u.order === Order.Build && u.buildSite < 0 && u.buildType >= 0) this.players[u.owner].minerals += u.task;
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
    const { hash, standing, close, units } = this;
    hash.clear();
    close.clear();
    standing.clear();
    for (let i = 0; i < this.unitHigh; i++) {
      const u = units[i];
      if (!u.alive || u.inside >= 0) continue;
      hash.insert(i, u.x, u.y, this.players[u.owner].team);
      close.insert(i, u.x, u.y);
      if (!u.vx && !u.vy) standing.insert(i, u.x, u.y);
    }
    this.targeting.update();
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
      const { x: tx, y: ty } = s.rally[0] ?? { x: MAP.size / 2, y: MAP.size / 2 };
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
      if (s.rally.length) {
        const [first, ...rest] = s.rally.map((q): Step => (q.leader && this.leading(q.leader) ? { t: 'follow', ...q.leader } : { t: 'go', ...this.stopsAt([u], q.x, q.y, true)[0] }));
        this.begin(u, first);
        u.path = rest;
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
    if (!this.aimFrom(s, s, TURRET.range, s.id)) return; // the infantry range upgrade does not count here
    const [tx, ty] = this.targetPoint(s);
    s.aim = atan2(ty - s.y, tx - s.x);
    if (s.cooldown > 0) return;
    s.cooldown = Math.round(TURRET.period * SIM_HZ);
    const x = s.x + cos(s.aim) * s.half;
    const y = s.y + sin(s.aim) * s.half;
    this.events.push({ t: 'shot', owner: s.owner, type: UT.Trooper, x, y, tx, ty, unit: -1 });
    const p = this.allocProjectile();
    if (!p) return;
    this.launch(p, s.owner, UT.Trooper, x, y, tx, ty, s.target, s.targetIsStruct);
    p.fromTurret = true;
    p.post = s.id;
    p.damage = TURRET.damage + UPGRADE_EFFECTS.weapons * this.players[s.owner].level('weapons');
    if (!p.speed) this.land(p);
  }

  /** Distance from a point to a structure's footprint edge (0 if inside). */
  distToStruct(s: Structure, x: number, y: number): number {
    const dx = Math.max(Math.abs(x - s.x) - s.half, 0);
    const dy = Math.max(Math.abs(y - s.y) - s.half, 0);
    return hypot(dx, dy);
  }

  /** The enemy unit nearest to a point, for clicks, or -1. What soldiers shoot at is up to `Targeting`. */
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

  private updateUnits(): void {
    const units = this.units;
    const tick = this.tick;
    // Whoever is handled later in a tick sees where the others just went, so the order turns around every tick.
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
      else {
        const stood = u.inRange;
        this.updateCombatUnit(u, tick);
        if (stood && !u.inRange) this.front.opens(u);
      }
    }
    this.shoot();
  }

  /**
   * Guns go off once everybody has moved, in a random order: whoever comes first may kill somebody who was about to shoot,
   * and no army may count on that. A soldier whose target just fell keeps the shot for the next one.
   */
  private shoot(): void {
    const list = this.shooters;
    for (let n = list.length; n > 0; n--) {
      const k = Math.floor(this.rng.next() * n);
      const u = list[k];
      list[k] = list[n - 1];
      if (!u.alive || !this.targetOf(u)) continue;
      if (u.type === UT.Howitzer) this.fireSiege(u);
      else this.fire(u);
    }
    list.length = 0;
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
            return;
          }
          for (let i = 0; i < this.unitHigh; i++) {
            const v = this.units[i];
            if (!this.mayRepairUnit(u.owner, v) || v.hp >= this.maxHp(v.owner, v.type, v.elite) || this.unitEdgeDist(u, v) > r) continue;
            u.order = Order.Repair;
            u.target = v.id;
            u.targetIsStruct = false;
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
  private approachPoint(u: Unit, x: number, y: number, half: number): Point {
    const board = this.board(u.radius);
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
      if (!board.free(px, py)) continue;
      const d = sq(px - u.x) + sq(py - u.y);
      if (d < best) {
        best = d;
        bx = px;
        by = py;
      }
    }
    return { x: bx, y: by };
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
    this.walkTo(u, this.approachPoint(u, x, y, half), speed);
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
          this.goOn(u);
        }
        return;
      }
      const err = this.placementError(u.owner, type, u.anchorX, u.anchorY, 'plans');
      if (err) {
        this.events.push({ t: 'error', owner: u.owner, msg: `Can't build here: ${err}` });
        this.goOn(u);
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
      this.goOn(u);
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
      this.goOn(u);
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
    const err = this.placementError(u.owner, ST.Turret, u.anchorX, u.anchorY, 'plans');
    if (err) {
      this.events.push({ t: 'error', owner: u.owner, msg: `Can't build here: ${err}` });
    } else {
      const s = this.addStructure(u.owner, ST.Turret, u.anchorX, u.anchorY, true);
      s.expiresTick = this.tick + Math.round((this.players[u.owner].level('turretLife') ? TURRET.lifeUpgraded : TURRET.life) * SIM_HZ);
      u.turretReady = this.tick + Math.round(TURRET.cooldown * SIM_HZ);
      u.task = 0; // paid
      this.events.push({ t: 'built', owner: u.owner, type: ST.Turret, x: s.x, y: s.y });
    }
    this.goOn(u);
  }

  private builderNuke(u: Unit, speed: number): void {
    if (hypot(u.x - u.anchorX, u.y - u.anchorY) > NUKE.castRange) {
      // aim for a square that lies well inside the range circle
      this.builderApproach(u, u.anchorX, u.anchorY, NUKE.castRange * 0.62, speed);
      if (u.stuckTicks > BUILD.stuckGiveUpSeconds * SIM_HZ) {
        this.events.push({ t: 'error', owner: u.owner, msg: "Builder can't get close enough" });
        this.goOn(u);
      }
      return;
    }
    u.vx = u.vy = 0;
    const { anchorX, anchorY } = u; // the next order has another anchor
    this.goOn(u);
    this.launchNuke(u, anchorX, anchorY);
  }

  /** Pays for one tick of repairs. False, and the builder stops, when the money is gone. */
  private payRepair(u: Unit, cost: number, share: number): boolean {
    const p = this.players[u.owner];
    p.repairDebt += cost * BUILD.repairCostShare * share;
    if (p.repairDebt >= 1) {
      if (p.minerals < 1) {
        p.repairDebt = 1;
        this.goOn(u);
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
      this.goOn(u);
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
      this.goOn(u);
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
      if (nearCorner(x, y) || !this.board(1).free(x, y)) continue;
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

  /** What a soldier or turret is after, or null if that is gone. Only an order lets a soldier follow what nobody on its side sees. */
  targetOf(b: Body): Body | null {
    if (b.target < 0) return null;
    const t = b.targetIsStruct ? this.structures[b.target] : this.units[b.target];
    if (!t || !t.alive || this.allied(t.owner, b.owner)) return null;
    if (t instanceof Structure) return t;
    return t.inside < 0 && ((b instanceof Unit && b.forcedTarget) || this.fog.isVisible(b.owner, t.x, t.y)) ? t : null;
  }

  private setTarget(b: Body, t: Body | null): void {
    b.target = t ? t.id : -1;
    b.targetIsStruct = t instanceof Structure;
  }

  private updateCombatUnit(u: Unit, tick: number): void {
    u.inRange = false;
    const owner = u.owner;
    const type = u.type;
    const range = this.unitRange(owner, type, u.elite);
    const acquire = u.hold ? range : this.acquireRadius(owner, type, u.elite);
    const speed = this.currentSpeed(u);

    let t = this.targetOf(u);
    const lost = !t && u.target >= 0;
    if (lost) {
      u.target = -1;
      if (u.forcedTarget) {
        this.goOn(u);
        t = this.targetOf(u);
      }
    }
    const alert = !u.hold && tick - u.lastHitTick < SIM_HZ;
    // whoever waits behind the front looks around when it looks for room there, unless somebody shoots at it
    const due = this.front.waits(u) && tick <= u.nextRoom && !alert ? tick === u.nextRoom : (tick + u.acquirePhase) % COMBAT.acquireEveryTicks === 0;
    if (this.looksAround(u) && (lost || due)) {
      const before = t;
      t = this.targeting.choose(u, t, range, alert ? acquire * COMBAT.alertSight : acquire);
      if (!u.hold && (!t || (t !== before && this.targeting.rank(t) < RANK.Builder))) t = this.targeting.help(u) ?? t;
      this.engage(u, t);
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
      if (u.hold && dist > range) {
        u.target = -1;
      } else if (u.order === Order.Idle && !u.forcedTarget &&
        sq(u.x - u.anchorX) + sq(u.y - u.anchorY) > sq(COMBAT.idleLeash)) {
        u.target = -1;
        u.away = u.gaveUp = true;
      } else if (dist <= range) {
        u.vx = 0;
        u.vy = 0;
        u.facing = atan2(ty - u.y, tx - u.x);
        if (u.cooldown <= 0) this.shooters.push(u);
        u.inRange = true;
        return;
      } else {
        if (u.order === Order.Idle) u.away = true;
        this.joinFront(u, u.targetIsStruct ? this.structures[u.target] : this.units[u.target], range, speed);
        return;
      }
    }

    // not in the moment its enemy falls: a friend is often about to find the next one
    if (u.order === Order.Idle && u.away && (u.gaveUp || (due && !lost))) this.goBack(u);
    this.moveAlongOrder(u, speed);
  }

  /** Whether it chooses its own targets now. */
  private looksAround(u: Unit): boolean {
    if (u.order === Order.Return) return !u.gaveUp || sq(u.x - u.anchorX) + sq(u.y - u.anchorY) <= sq(COMBAT.leashReset);
    return u.order === Order.Idle || u.order === Order.AttackMove;
  }

  /** Takes a target it found by itself, or none. */
  private engage(u: Unit, t: Body | null): void {
    this.setTarget(u, t);
    if (!t || u.order !== Order.Return) return;
    u.order = Order.Idle;
    u.away = true;
    u.gaveUp = false;
  }

  /** An idle unit that went after somebody walks back to where it stood, like in StarCraft II. */
  private goBack(u: Unit): void {
    this.orderMove(u, u.anchorX, u.anchorY, false);
    u.order = Order.Return;
    u.away = false;
  }

  /** Walks to the unit's own place at the goal and stops there, or next to friends who already fill it. */
  moveAlongOrder(u: Unit, speed: number): void {
    if (u.order === Order.Follow) {
      this.follow(u, speed);
      return;
    }
    if (!walksToSpot(u)) {
      u.vx = 0;
      u.vy = 0;
      return;
    }
    const d = hypot(u.spotX - u.x, u.spotY - u.y);
    const next = u.path[0]?.t;
    const last = !next || next === 'deploy' || next === 'hold'; // it stays there
    if (d <= (last ? speed * DT : GROUP.passBy)) {
      if (last) {
        u.x = u.spotX;
        u.y = u.spotY;
      }
      this.stopAt(u);
      return;
    }
    if (u.order === Order.AttackMove) {
      const s = this.enemyStructAt(u.spotX, u.spotY, u.owner);
      const range = this.unitRange(u.owner, u.type, u.elite);
      if (s && this.front.joins(u, s, range)) {
        this.joinFront(u, s, range, speed);
        return;
      }
    }
    const looks = this.tick >= u.nextLook;
    if (looks) this.look(u, { x: u.spotX, y: u.spotY }, { x: u.goalX, y: u.goalY });
    // whoever attacks a building does not stop behind the others: everyone keeps coming until it is in range
    const arriving = u.leg === Leg.Place || (u.leg === Leg.Middle && !this.enemyStructAt(u.spotX, u.spotY, u.owner));
    const headway = this.headway(u, speed);
    if (headway < GROUP.stuck && (u.leg === Leg.Lost || (arriving && this.crowdFills(u, u.legX, u.legY)))) {
      this.stopAt(u);
      return;
    }
    if (headway < CROWD.slow) this.squeeze(u, headway);
    // (in the tick of the order, friends who are about to leave are still standing)
    if (u.leg === Leg.Place && looks && d < GROUP.lookAhead && this.tick > u.markTick && this.someoneStands(u, u.spotX, u.spotY, u.radius)) {
      // here it is as close to the middle of the group as it would be there
      const asClose = hypot(u.x - u.goalX, u.y - u.goalY) < hypot(u.spotX - u.goalX, u.spotY - u.goalY) + GROUP.shoulder;
      if (asClose || !this.takeFreePlace(u)) {
        this.stopAt(u);
        return;
      }
      u.legX = u.spotX;
      u.legY = u.spotY;
    }
    this.stepTo(u, u.legX, u.legY, speed);
  }

  /** The unit that others can follow, or null once it is dead or inside a bunker. */
  leading({ unit, life }: Someone): Unit | null {
    const v = this.units[unit];
    return v?.alive && v.life === life && v.inside < 0 ? v : null;
  }

  /**
   * Walks after its leader without a look at any enemy, as with every Move, and waits next to it, or next to others who
   * do. With more to do it goes on once it is there. If the leader falls, it still walks to where that was.
   */
  private follow(u: Unit, speed: number): void {
    const v = u.leader && this.leading(u.leader);
    if (!v) {
      const { path } = u;
      const [end] = this.stopsAt([u], u.goalX, u.goalY, false);
      this.orderMove(u, end.x, end.y, false, end.spotX, end.spotY);
      u.path = path;
      this.moveAlongOrder(u, speed);
      return;
    }
    const strayed = hypot(v.x - u.goalX, v.y - u.goalY) > GROUP.followSlack;
    if (!u.beside || strayed) {
      u.beside = false;
      u.goalX = v.x;
      u.goalY = v.y;
      const headway = this.headway(u, speed);
      const full = headway < GROUP.stuck && (u.leg === Leg.Lost || this.crowdFills(u, v.x, v.y));
      if (!full && this.unitEdgeDist(u, v) > GROUP.followGap + this.crowdBeside(v) * u.radius) {
        if (headway < CROWD.slow) this.squeeze(u, headway);
        this.walkTo(u, v, speed);
        return;
      }
      if (u.path.length) {
        this.stopAt(u);
        return;
      }
      u.beside = true;
    }
    u.vx = 0;
    u.vy = 0;
  }

  /** How far those who wait beside a unit reach out from it when they stand in a ball, in radii of one of them. */
  private crowdBeside(v: Unit): number {
    let n = 0;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (u.alive && u.order === Order.Follow && u.beside && u.leader?.unit === v.id) n++;
    }
    return Math.sqrt(n / GROUP.density);
  }

  private stopAt(u: Unit): void {
    this.goOn(u);
    u.vx = 0;
    u.vy = 0;
  }

  /** Checked every now and then while it walks: how far the unit has come since the last time, as a share of how far it could have. */
  private headway(u: Unit, speed: number): number {
    const due = u.markTick + Math.ceil(GROUP.giveUp * SIM_HZ);
    if (this.tick < due) return 1;
    const moved = hypot(u.x - u.markX, u.y - u.markY);
    u.markX = u.x;
    u.markY = u.y;
    u.markTick = this.tick;
    return this.tick === due ? moved / (speed * GROUP.giveUp) : 1; // later than due: it was not walking until now
  }

  /** For a moment, the unit walks right through its friends. If it got nowhere, it tries the other side of whoever is not one. */
  private squeeze(u: Unit, headway: number): void {
    u.squeezeUntil = this.tick + CROWD.squeezeFor * SIM_HZ;
    if (headway < GROUP.stuck) u.side = -u.side;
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
    const n = this.standing.query(x, y, radius, this.qbuf);
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (v !== u && v.alive && !v.vx && !v.vy) return true;
    }
    return false;
  }

  /** Whether somebody stands so close to a point that this unit has no room there. */
  private occupied(u: Unit, x: number, y: number): boolean {
    const n = this.standing.query(x, y, u.radius + MAX_UNIT_RADIUS, this.qbuf);
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (v !== u && v.alive && !v.vx && !v.vy && hypot(v.x - x, v.y - y) < (u.radius + v.radius) * GROUP.fits) return true;
    }
    return false;
  }

  /**
   * Somebody already stands where this unit was going. It takes another place that is free and that no friend is on the
   * way to, so soldiers who arrive one by one form a ball around the goal. False if it is as close as it gets.
   */
  private takeFreePlace(u: Unit): boolean {
    const goal = { x: u.goalX, y: u.goalY };
    const reach = hypot(u.x - goal.x, u.y - goal.y) + 2 * MAX_UNIT_RADIUS;
    const taken = new Places();
    for (let i = 0; i < this.unitHigh; i++) {
      const v = this.units[i];
      if (!v.alive || v === u || v.inside >= 0) continue;
      const walking = v.vx !== 0 || v.vy !== 0;
      if (walking && !(this.allied(v.owner, u.owner) && walksToSpot(v))) continue;
      const x = walking ? v.spotX : v.x;
      const y = walking ? v.spotY : v.y;
      if (Math.abs(x - goal.x) < reach && Math.abs(y - goal.y) < reach) taken.add({ x, y, radius: v.radius });
    }
    const place = placeInGroup(u, goal, taken, this.ground());
    if (!place) return false;
    u.spotX = place.x;
    u.spotY = place.y;
    return true;
  }

  /**
   * Decides what a unit walks straight to on its way: the end of it if nothing is in between, or the next corner. A group
   * shares the way to its `middle`, from where everybody sees a place of their own.
   */
  private look(u: Unit, place: Point, middle: Point): void {
    u.nextLook = this.tick + GROUP.lookEvery;
    const board = this.board(u.radius);
    const sees = (p: Point) => board.openLine(u.x, u.y, p.x, p.y);
    const go = (leg: LegType, to: Point) => {
      u.leg = leg;
      u.legX = to.x;
      u.legY = to.y;
    };
    if (sees(place)) return go(Leg.Place, place);
    if (sees(middle)) return go(Leg.Middle, middle);
    if (!board.free(u.x, u.y)) return go(Leg.Out, board.closest(u.x, u.y));
    const turn = board.wayTo(middle.x, middle.y).from(u.x, u.y);
    if (!turn) return go(Leg.Lost, middle);
    // around whoever stands at the corner
    let corner: Point = turn;
    for (let k = 1; k <= GROUP.cornerSteps && this.tick >= u.squeezeUntil && this.occupied(u, corner.x, corner.y); k++) {
      const farther = { x: turn.x + turn.outX * k * u.radius, y: turn.y + turn.outY * k * u.radius };
      if (!sees(farther)) break;
      corner = farther;
    }
    go(Leg.Corner, corner);
  }

  /** One step toward something, around whatever is built in between. */
  private walkTo(u: Unit, to: Point, speed: number, stops = false): void {
    // not on the way to an enemy: that would pile soldiers up behind the front
    const headway = u.order === Order.Garrison || u.type === UT.Builder ? this.headway(u, speed) : 1;
    if (headway < CROWD.slow) this.squeeze(u, headway);
    if (this.tick >= u.nextLook) {
      const board = this.board(u.radius);
      const place = board.closest(to.x, to.y);
      // everybody who goes to about the same place shares the way
      const near = GROUP.shareWay;
      const shared = board.closest(Math.round(to.x / near) * near, Math.round(to.y / near) * near);
      this.look(u, place, board.openLine(shared.x, shared.y, place.x, place.y) ? shared : place);
    }
    if (u.leg === Leg.Place) this.stepTo(u, to.x, to.y, speed, stops);
    else this.stepTo(u, u.legX, u.legY, speed, stops);
  }

  /**
   * One step toward a point, and not beyond it. Past whoever stands in between, or, if it `stops` for somebody who does not
   * budge, not until it has looked for room again.
   */
  private stepTo(u: Unit, x: number, y: number, speed: number, stops = false): void {
    const dx = x - u.x;
    const dy = y - u.y;
    const d = hypot(dx, dy);
    if (d <= speed * DT) u.nextLook = 0;
    if (d < 1e-6) {
      u.vx = u.vy = 0;
      return;
    }
    const way = this.pass(u, dx / d, dy / d, d, stops);
    if (!way) {
      u.vx = u.vy = 0;
      u.nextRoom = this.tick;
      return;
    }
    u.vx = way.x * speed;
    u.vy = way.y * speed;
    u.facing = atan2(way.y, way.x);
    const step = Math.min(d, speed * DT);
    u.x += way.x * step;
    u.y += way.y * step;
  }

  /** Whether this unit does not budge when a friend walks into it: it shoots, holds its ground, works or is dug in. */
  firm(v: Unit): boolean {
    return v.siege > 0 || (!v.vx && !v.vy && (v.inRange || v.hold || (v.type === UT.Builder && v.order !== Order.Idle)));
  }

  /** The direction in which a unit walks on past everybody who stands in between. Undefined if it `stops` for somebody. */
  private pass(u: Unit, dx: number, dy: number, far: number, stops: boolean): Point | undefined {
    const ahead = Math.min(CROWD.ahead, far);
    const n = this.standing.query(u.x, u.y, u.radius + MAX_UNIT_RADIUS + ahead, this.qbuf);
    const squeezes = this.tick < u.squeezeUntil;
    this.crowd.clear();
    for (let k = 0; k < n; k++) {
      const v = this.units[this.qbuf[k]];
      if (v === u || !v.alive || v.vx || v.vy) continue;
      const friend = this.allied(u.owner, v.owner);
      if (friend && squeezes) continue;
      this.crowd.add(v.x - u.x, v.y - u.y, u.radius + v.radius, !friend || this.firm(v));
    }
    return this.crowd.way(u, dx, dy, ahead, stops);
  }

  /** One step to get a target into range, around friends who shoot already. */
  private joinFront(u: Unit, t: Body, range: number, speed: number): void {
    const looks = this.tick >= u.nextRoom || u.frontAt < this.tick - 1;
    u.frontAt = this.tick;
    if (looks) this.front.look(u, t, range, this.board(u.radius));
    else if (u.hasWay && !u.waits && (this.tick - u.lookedAt) % FRONT.lookEvery === 0) this.front.steer(u);
    if (u.waits && hypot(u.wayX - u.x, u.wayY - u.y) < FRONT.slack) {
      u.vx = u.vy = 0;
      u.facing = atan2(t.y - u.y, t.x - u.x);
      return;
    }
    if (u.hasWay) {
      this.walkTo(u, { x: u.wayX, y: u.wayY }, speed, !looks);
      return;
    }
    // straight on, and not a step farther than it has to
    const place = inReach(t, u, range + u.radius + t.radius - FRONT.inside);
    const near = hypot(place.x - u.x, place.y - u.y) < FRONT.from && this.board(u.radius).openLine(u.x, u.y, place.x, place.y);
    if (near) this.walkTo(u, place, speed, !looks);
    else this.walkTo(u, t instanceof Structure ? this.wallOf(t, u) : t, speed);
  }

  /** The point where a unit touches a building when it walks straight up to it. */
  private wallOf(s: Structure, u: Unit): Point {
    const reach = s.half + u.radius + GROUP.rim;
    return { x: clamp(u.x, s.x - reach, s.x + reach), y: clamp(u.y, s.y - reach, s.y + reach) };
  }

  unitEdgeDist(a: Unit, b: Unit): number {
    return hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius;
  }

  /** `muzzle` is the distance from the unit's center to where the shot appears. */
  private fire(u: Unit): void {
    const [tx, ty] = this.targetPoint(u);
    const a = (u.facing = atan2(ty - u.y, tx - u.x));
    const muzzle = u.inside >= 0 ? this.structures[u.inside].half : u.radius * 1.1;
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
    this.launch(p, u.owner, u.type, u.x + cos(a) * muzzle, u.y + sin(a) * muzzle, tx, ty, u.target, u.targetIsStruct, u.id);
    p.srcElite = u.elite;
    if (charge) {
      p.damage = (u.elite ? RAIDER_CHARGE.eliteDamage : RAIDER_CHARGE.damage) + UPGRADE_EFFECTS.weapons * this.players[u.owner].level('weapons');
      p.speed = RAIDER_CHARGE.projectileSpeed;
    } else {
      p.damage = d.damage[slot] + (u.targetIsStruct ? st.bonusArmored : 0);
      p.shots = st.shots;
    }
    if (!p.speed) this.land(p);
  }

  /** Most guns hit the moment they fire. Only what flies can arrive at somebody who is already dead. */
  private land(p: Projectile): void {
    p.x = p.px = p.tx;
    p.y = p.py = p.ty;
    p.alive = false;
    this.impact(p, true);
  }

  private launch(
    p: Projectile, owner: number, type: UnitType, x: number, y: number, tx: number, ty: number, target: number, targetIsStruct: boolean, shooter = -1,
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
    p.shooter = shooter;
    p.post = shooter < 0 ? -1 : this.units[shooter].inside;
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

  /**
   * One tick of a Howitzer. It moves and fires like any unit while packed. Deploying
   * and packing drive `siege` between 0 and 1 and can be reversed at any point. Move orders pack it up
   * first, so a player never has to remember to undeploy.
   */
  private updateSiegeHowitzer(u: Unit, tick: number): void {
    u.pSiege = u.siege;
    u.pTurret = u.turret;
    u.pFacing = u.facing;
    u.inRange = false;
    const now = this.targetOf(u);
    const lost = !now && u.target >= 0;
    if (lost) {
      u.target = -1;
      if (u.forcedTarget) this.goOn(u);
    }

    const wantsMove = u.order === Order.Move || u.order === Order.AttackMove || u.order === Order.Follow;
    if (wantsMove && u.siegeGoal === 1) this.packUp(u);
    if (u.siegeGoal === 1) u.siege = Math.min(1, u.siege + DT / SIEGE.deployTime);
    else u.siege = Math.max(0, u.siege - DT / SIEGE.packTime);

    const anchored = u.siegeGoal === 1 || u.siege > 0;
    const stowing = anchored && u.siegeGoal === 0; // the gun folds forward and ignores targets until it is packed
    const mode = u.siegeGoal === 1 ? SIEGE.deployed : SIEGE.mobile;
    const range = this.siegeRange(u.siegeGoal === 1);

    if (this.looksAround(u) && (lost || (tick + u.acquirePhase) % COMBAT.acquireEveryTicks === 0)) {
      // an anchored gun only looks at what it can hit; a packed one also closes in on nearby enemies
      const reach = anchored ? range : Math.max(COMBAT.acquireMin, range + COMBAT.acquireExtra);
      this.engage(u, this.targeting.choose(u, now, range, reach, mode.minRange));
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
        if (strayed) u.away = u.gaveUp = true;
        if (anchored || far || strayed) u.target = -1;
        else {
          chase = true;
          if (u.order === Order.Idle) u.away = true;
        }
      }
      if (u.target >= 0) {
        const [px, py] = this.turretPivot(u);
        if (!stowing) aim = atan2(ty - py, tx - px);
        u.lastTargetTick = tick;
        const ready = u.siegeGoal === 1 ? u.siege >= 1 : u.siege <= 0;
        if (inRange && !stowing) {
          u.turret = turnToward(u.turret, aim, mode.turretRate * DT);
          u.vx = u.vy = 0;
          u.inRange = true;
          if (ready && u.cooldown <= 0 && Math.abs(angleDiff(u.turret, aim)) <= SIEGE.aimTolerance) this.shooters.push(u);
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
    if (!chase && u.order === Order.Idle && u.away) this.goBack(u);
    if (chase) this.walkTo(u, u.targetIsStruct ? this.wallOf(this.structures[u.target], u) : this.units[u.target], speed);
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

  /** Where a shot at the target goes: its middle, or the nearest spot of a building. */
  private targetPoint(b: Body): [number, number] {
    const t = b.targetIsStruct ? this.structures[b.target] : this.units[b.target];
    return [clamp(b.x, t.x - t.half, t.x + t.half), clamp(b.y, t.y - t.half, t.y + t.half)];
  }

  private targetDist(u: Unit): number {
    return gap(u, u.targetIsStruct ? this.structures[u.target] : this.units[u.target]);
  }

  private fireSiege(u: Unit): void {
    const deployed = u.siegeGoal === 1;
    const mode = deployed ? SIEGE.deployed : SIEGE.mobile;
    const instant = SIEGE.instantShells;
    let [tx, ty] = this.targetPoint(u);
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
    this.launch(p, u.owner, u.type, sx, sy, tx, ty, deployed && !u.targetIsStruct ? -1 : u.target, u.targetIsStruct, u.id);
    p.speed = mode.projectileSpeed;
    p.damage = mode.damage;
    p.splash = mode.splash * this.derived[u.owner].splashMult;
    p.deployed = deployed;
    p.launchHeight = mode.muzzleHeight;
    p.arcHeight = hypot(tx - sx, ty - sy) * mode.arc;
    if (instant) this.land(p);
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

  private impact(p: Projectile, instant = false): void {
    this.events.push({ t: 'hit', x: p.x, y: p.y, splash: p.splash, owner: p.owner, type: p.srcType, arc: p.arcHeight > 0, sx: p.sx, sy: p.sy, target: p.target, struct: p.targetIsStruct, turret: p.fromTurret, unit: p.shooter, instant });
    if (p.splash > 0) {
      // shells hurt everyone near them, friends too; only the gun itself is safe
      const mech = p.damage + SIEGE.deployed.bonusMech + this.derived[p.owner].gunBonusMech;
      const share = (d: number) => SIEGE.falloff.find(([k]) => d <= p.splash * k)?.[1] ?? 0;
      const n = this.hash.query(p.x, p.y, p.splash + MAX_UNIT_RADIUS, this.qbuf);
      for (const id of Array.from(this.qbuf.subarray(0, n))) {
        const v = this.units[id];
        if (!v.alive || v.id === p.shooter) continue;
        const k = share(hypot(v.x - p.x, v.y - p.y) - v.radius);
        if (k > 0) this.damageUnit(v, (v.type === UT.Howitzer ? mech : p.damage) * k, p.owner, p.srcType, 1, false, p);
      }
      for (const s of this.structures) {
        if (!s.alive) continue;
        const k = share(this.distToStruct(s, p.x, p.y));
        if (k > 0) this.damageStruct(s, mech * k, p.owner, 1, p);
      }
      return;
    }
    if (p.target < 0) return;
    if (p.targetIsStruct) {
      const s = this.structures[p.target];
      if (s && s.alive) this.damageStruct(s, p.damage, p.owner, p.shots, p);
    } else {
      const v = this.units[p.target];
      if (v.alive && v.inside < 0) this.damageUnit(v, p.damage, p.owner, p.srcType, p.shots, p.srcElite, p);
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
  damageUnit(v: Unit, base: number, attacker: number, srcType: UnitType, shots = 1, srcElite = false, by?: Attack): void {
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
    if (v.hp <= 0) this.killUnit(v, attacker, by);
  }

  damageStruct(s: Structure, base: number, attacker: number, shots = 1, by?: Attack): void {
    s.hp -= Math.max(COMBAT.minDamage, base - this.structArmor(s)) * shots;
    if (this.tick - s.lastHitTick > SIM_HZ * 8) {
      this.events.push({ t: 'underAttack', owner: s.owner, x: s.x, y: s.y });
    }
    s.lastHitTick = this.tick;
    if (s.hp <= 0) this.destroyStruct(s, attacker, by);
  }

  destroyStruct(s: Structure, killer: number, by?: Attack): void {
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
      if (by) this.credit(by);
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

  /** Why this builder cannot take on this building here, or ''. Without `queue` it drops everything else for it. */
  buildError(player: number, builder: number, struct: number, x: number, y: number, queue = false): string {
    const p = this.players[player];
    const u = this.units[builder];
    const type = struct as StructType;
    if (!p.alive || !u || !u.alive || u.owner !== player || u.type !== UT.Builder) return 'Your builder is dead. It comes back in a few seconds';
    [x, y] = World.snap(type, x, y);
    const err = this.requirementError(player, type) || this.placementError(player, type, x, y, queue ? undefined : u);
    if (err) return err;
    if (type === ST.Turret) {
      if (u.turretReady > this.tick) return `Next turret in ${Math.ceil((u.turretReady - this.tick) / SIM_HZ)}s`;
      if (queue && this.plannedBy(u).some((s) => s.type === ST.Turret)) return `One turret at a time. The next one is ready ${TURRET.cooldown} seconds after it`;
    }
    const cost = STRUCT_STATS[type].cost;
    if (p.minerals + (queue ? 0 : this.reserved(u)) < cost) return `Not enough minerals (${cost} needed)`;
    return queue ? this.planError(u) : '';
  }

  issueBuild(player: number, builder: number, struct: number, x: number, y: number, queue = false): boolean {
    const err = this.buildError(player, builder, struct, x, y, queue);
    if (err) {
      this.events.push({ t: 'error', owner: player, msg: err });
      return false;
    }
    const type = struct as StructType;
    [x, y] = World.snap(type, x, y);
    const cost = STRUCT_STATS[type].cost;
    this.give([this.units[builder]], [{ t: 'build', type, x, y, cost }], queue);
    this.players[player].minerals -= cost;
    return true;
  }

  /** The buildings a builder is on its way to or will place later. Nothing stands there yet. */
  plannedBy(u: Unit): Site[] {
    const sites: Site[] = u.path.filter((s) => s.t === 'build');
    return u.order === Order.Build && u.buildSite < 0 ? [{ type: u.buildType as StructType, x: u.anchorX, y: u.anchorY }, ...sites] : sites;
  }

  /** A builder can finish its own buildings, and repair a partner's finished ones. */
  mayRepair(player: number, s: Structure): boolean {
    return s.owner === player || (s.built && this.allied(s.owner, player));
  }

  /** Howitzers are machines: a builder can repair its own and a partner's. */
  mayRepairUnit(player: number, u: Unit | undefined): u is Unit {
    return !!u && u.alive && u.type === UT.Howitzer && this.allied(u.owner, player);
  }

  issueRepairUnit(player: number, builder: number, unit: number, queue = false): boolean {
    const u = this.units[builder];
    const v = this.units[unit];
    if (!u || !u.alive || u.owner !== player || u.type !== UT.Builder || !this.mayRepairUnit(player, v)) return false;
    return this.give([u], [{ t: 'repair', target: unit, isStruct: false, life: v.life }], queue);
  }

  issueRepair(player: number, builder: number, struct: number, queue = false): boolean {
    const u = this.units[builder];
    const s = this.structById(struct);
    if (!u || !u.alive || u.owner !== player || u.type !== UT.Builder || !s || !s.alive || !this.mayRepair(player, s)) return false;
    return this.give([u], [{ t: 'repair', target: s.id, isStruct: true, life: 0 }], queue);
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
    builder.nextLook = 0;
    builder.target = -1;
    builder.stuckTicks = 0;
    return true;
  }

  private launchNuke(builder: Unit, x: number, y: number): void {
    const player = builder.owner;
    const p = this.players[player];
    if (p.nukes <= 0) return;
    p.nukes--;
    p.stats.nukes++;
    this.nukes.push({ owner: player, builder: builder.id, x, y, launchTick: this.tick, detonateTick: this.tick + Math.round(NUKE.warning * SIM_HZ) });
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

  issueGive(player: number, to: number, amount: number): boolean {
    const [p, partner] = [this.players[player], this.players[to]];
    if (!p.alive || !partner?.alive || partner === p || !this.allied(player, to) || !(amount > 0)) return false;
    if (this.time < TRADE.opensAt) {
      this.events.push({ t: 'error', owner: player, msg: `Sending minerals opens at ${TRADE.opensAt / 60}:00` });
      return false;
    }
    if (!this.pay(player, amount)) return false;
    partner.minerals += amount;
    this.events.push({ t: 'gift', from: player, to, amount });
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
      this.detonate(n.owner, n.x, n.y, n.builder);
    }
  }

  /** Full damage in the middle, less toward the edge. Hits everything, the caster's own side included. */
  detonate(owner: number, x: number, y: number, builder = -1): void {
    const by = { owner, shooter: builder, post: -1 };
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
      if (u.hp <= 0) this.killUnit(u, owner, by);
    }
    for (const s of this.structures) {
      if (!s.alive) continue;
      const k = share(this.distToStruct(s, x, y));
      if (!k) continue;
      s.hp -= Math.max(COMBAT.minDamage, NUKE.structDamage * k);
      s.lastHitTick = this.tick;
      if (s.hp <= 0) this.destroyStruct(s, owner, by);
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

  /** Howitzers this player has, is building, or has told a builder to build. */
  howitzerCount(player: number): number {
    let n = 0;
    for (let i = 0; i < this.unitHigh; i++) {
      const u = this.units[i];
      if (!u.alive || u.owner !== player) continue;
      if (u.type === UT.Howitzer) n++;
      else if (u.type === UT.Builder) n += this.plannedBy(u).filter((s) => s.type === ST.GunSite).length;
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

  /** The tile diagonal to a player's own corner, which stays free for a Howitzer until the expert switch is on. */
  keptForGun(player: number, x: number, y: number): boolean {
    if (this.players[player].expert) return false;
    const [hx, hy] = this.starts[player];
    const c = MAP.size / 2;
    return sameTile(x, y, hx < c ? TILE * 1.5 : MAP.size - TILE * 1.5, hy < c ? TILE * 1.5 : MAP.size - TILE * 1.5);
  }

  /**
   * Why a building cannot stand here, or ''. Without `ignore`, sites that builders of the team have in mind count too;
   * with a builder, those of the others. `plans` is for the builder who stands there and places it: only then does an
   * enemy building count that the player has never seen, or trying out places would find every hidden bunker.
   */
  placementError(player: number, type: StructType, x: number, y: number, ignore?: 'plans' | Unit): string {
    const half = STRUCT_STATS[type].size / 2;
    const gap = BUILD.structGap;
    const edge = BUILD.edgeGap;
    if (x - half < edge || y - half < edge || x + half > MAP.size - edge || y + half > MAP.size - edge) return 'Too close to the map edge';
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
      const close = Math.abs(s.x - x) < s.half + half + gap && Math.abs(s.y - y) < s.half + half + gap;
      if (!close && !(type === ST.Bunker && s.type === ST.Bunker && sameTile(s.x, s.y, x, y))) continue;
      if (ignore === 'plans' || this.structVisibilityFor(player, s) > 0) return close ? 'Too close to another building' : 'One bunker per tile';
    }
    for (let i = 0; ignore !== 'plans' && i < this.unitHigh; i++) {
      const u = this.units[i];
      if (!u.alive || u.type !== UT.Builder || u === ignore || !this.allied(u.owner, player)) continue;
      for (const s of this.plannedBy(u)) {
        const oh = STRUCT_STATS[s.type].size / 2;
        if (Math.abs(s.x - x) < oh + half + gap && Math.abs(s.y - y) < oh + half + gap) return 'Another building is planned here';
        if (type === ST.Bunker && s.type === ST.Bunker && sameTile(s.x, s.y, x, y)) return 'One bunker per tile';
      }
    }
    if (!this.fog.isExplored(player, x, y)) return 'You have not explored this area';
    return '';
  }

  // ------------------------------------------------------------------ collisions

  /** A unit was pushed off a new building site, away from (x, y). It walks instead of jumping that far. */
  private walkOff(u: Unit, x: number, y: number): void {
    const dx = u.x - x;
    const dy = u.y - y;
    const d = hypot(dx, dy);
    const step = this.currentSpeed(u) * DT;
    if (d <= step) return;
    u.x = x + (dx / d) * step;
    u.y = y + (dy / d) * step;
    if (u.target < 0) u.facing = atan2(dy, dx);
  }

  /** Whether a unit walks right through this friend at the moment. It goes on until it is all the way past. */
  private squeezesThrough(u: Unit, friend: Unit): boolean {
    if (this.tick >= u.squeezeUntil || (!u.vx && !u.vy)) return false;
    // those who go the same way make room soon
    if (u.vx * friend.vx + u.vy * friend.vy > 0 && this.tick >= friend.squeezeUntil) return false;
    if (this.tick + 1 === u.squeezeUntil) u.squeezeUntil++;
    return true;
  }

  private resolveCollisions(): void {
    this.ground();
    const units = this.units;
    const buf = this.qbuf;
    const strength = COMBAT.separationStrength;
    const fw = CELLS;
    const cs = MAP.lookupCell;
    const rocks = this.map.rocks;
    const maxR = MAX_UNIT_RADIUS;
    // Every push changes what the next one finds, so they go by id and never by where somebody stands: from the top left to the
    // bottom right, the armies from one side of the board would win more even fights.
    for (let i = 0; i < this.unitHigh; i++) {
      const a = units[i];
      if (!a.alive || a.inside >= 0) continue;
      const n = sorted(buf, this.close.queryAbove(i, a.x, a.y, a.radius + maxR, buf));
      if (!n) continue;
      const aStill = a.vx === 0 && a.vy === 0;
      for (let k = 0; k < n; k++) {
        const j = buf[k];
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
        const nx = dx / d;
        const ny = dy / d;
        const friends = this.allied(a.owner, b.owner);
        if (friends && (this.squeezesThrough(a, b) || this.squeezesThrough(b, a))) continue;
        const bStill = b.vx === 0 && b.vy === 0;
        // who stands firm does not budge, and nobody pushes an enemy who stands
        const aFirm = this.firm(a) || (!friends && aStill);
        const bFirm = this.firm(b) || (!friends && bStill);
        let wa = 0.5;
        if (aFirm !== bFirm) wa = aFirm ? 0 : 1;
        else if (!aFirm && aStill !== bStill) wa = aStill ? CROWD.steps : 1 - CROWD.steps;
        // nobody gets through an enemy either, however many push from behind
        const overlap = (rr - d) * (!friends && aFirm !== bFirm ? 1 : strength);
        const wb = 1 - wa;
        if (!aStill && !bStill) {
          // the more head-on they walk into each other, the more both step to their right
          const va = hypot(a.vx, a.vy);
          const vb = hypot(b.vx, b.vy);
          const step = overlap * CROWD.keepRight * Math.max(0, (nx * a.vx + ny * a.vy) / va) * Math.max(0, -(nx * b.vx + ny * b.vy) / vb);
          a.x -= (a.vy / va) * step;
          a.y += (a.vx / va) * step;
          b.x -= (b.vy / vb) * step;
          b.y += (b.vx / vb) * step;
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
      const { x, y } = u;
      let leaves = false; // a site where it stood when the building went up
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
          if (pushOutOfRect(u, s.x, s.y, s.half) && this.tick < s.clearUntil) leaves = true;
        }
      }
      if (leaves) this.walkOff(u, x, y);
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

/** Puts the first `n` ids in order and returns `n`. There are only a few, so `sort` would be slower. */
function sorted(list: Int32Array, n: number): number {
  for (let i = 1; i < n; i++) {
    const v = list[i];
    let k = i;
    for (; k > 0 && list[k - 1] > v; k--) list[k] = list[k - 1];
    list[k] = v;
  }
  return n;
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

/** Moves a unit that overlaps a square out of it. False if it did not overlap. */
function pushOutOfRect(u: Unit, sx: number, sy: number, half: number): boolean {
  const qx = clamp(u.x, sx - half, sx + half);
  const qy = clamp(u.y, sy - half, sy + half);
  let dx = u.x - qx;
  let dy = u.y - qy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= u.radius * u.radius) return false;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    u.x = qx + (dx / d) * u.radius;
    u.y = qy + (dy / d) * u.radius;
    return true;
  }
  // center inside the rectangle: push out through the nearest side
  dx = u.x - sx;
  dy = u.y - sy;
  const px = half - Math.abs(dx);
  const py = half - Math.abs(dy);
  if (px < py) u.x = sx + Math.sign(dx || 1) * (half + u.radius);
  else u.y = sy + Math.sign(dy || 1) * (half + u.radius);
  return true;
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
