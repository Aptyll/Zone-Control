import { UNIT_STATS, type StructType, type UnitType } from '../config';

export const Order = {
  Idle: 0,
  Move: 1,
  AttackMove: 2,
  AttackUnit: 3,
  AttackStruct: 4,
  Build: 5, // builder walking to a site or constructing
  Repair: 6,
  Garrison: 7, // walking to a bunker to get in
  Nuke: 8, // builder walking into range to call a nuke
  Return: 9, // walking back to its post, after it stood idle and went after somebody
  Follow: 10, // walking after a unit of its side, for as long as that lives
} as const;
export type OrderType = (typeof Order)[keyof typeof Order];

/** What a unit walks straight to right now, on its way to wherever it goes. */
export const Leg = {
  Place: 0, // the end of its way: its own place, or its target
  Middle: 1, // the middle of its group's place, from where it sees its own
  Corner: 2, // the next corner of a building in the way
  Out: 3, // out of a gap that is too narrow for it, where others pushed it
  Lost: 4, // there is no way, so it gets as close as it can
} as const;
export type LegType = (typeof Leg)[keyof typeof Leg];

/** A place to walk to. */
export interface Waypoint {
  /** Where everybody in the group is going. They share the way there. */
  x: number;
  y: number;
  /** This unit's own place around it. */
  spotX: number;
  spotY: number;
  attack: boolean;
}

/** One unit and no later one that gets the same id, see `Unit.life`. */
export interface Someone { unit: number; life: number }

/** Where a bunker sends its new soldiers: to a place, or to whoever stood there while that one lives. */
export interface RallyStop {
  x: number;
  y: number;
  leader?: Someone;
}

/** Where a building is going to be. */
export interface Site {
  type: StructType;
  x: number;
  y: number;
}

/** One order for one unit, to start now or after what it is doing. */
export type Step =
  /** With `patrol` it then walks back and forth between there and `back`, or wherever it came from. */
  | ({ t: 'go'; patrol?: boolean; back?: Waypoint } & Waypoint)
  /** `life` tells the unit that is meant from a later one with the same id. Buildings have none. */
  | { t: 'attack' | 'repair'; target: number; isStruct: boolean; life: number }
  | { t: 'enter'; bunker: number }
  | ({ t: 'follow' } & Someone)
  /** `cost` is already paid. It comes back when the building is never placed. */
  | ({ t: 'build'; cost: number } & Site)
  | { t: 'deploy' | 'hold' };

export class Unit {
  readonly id: number;
  /** How many units have had this id so far, this one included. */
  life = 0;
  alive = false;
  owner = 0;
  type: UnitType = 0;
  elite = false; // made by an elite bunker
  x = 0;
  y = 0;
  px = 0; // previous tick position (render interpolation)
  py = 0;
  vx = 0;
  vy = 0;
  facing = 0;
  hp = 0;
  /** Enemy soldiers and buildings it finished off. A nuke counts for the Builder who called it. Only for show. */
  kills = 0;
  radius = 0.5;
  readonly half = 0; // see Body in targeting.ts
  cooldown = 0; // ticks until next shot
  slowUntil = 0; // tick
  slowFactor = 1;
  stimUntil = -1; // tick
  inside = -1; // id of the bunker this unit is garrisoned in

  order: OrderType = Order.Idle;
  goalX = 0; // where the whole group is going, see Waypoint
  goalY = 0;
  spotX = 0;
  spotY = 0;
  /** The straight piece of its way that it walks now, and where that ends. It looks where to go next every few ticks. */
  leg: LegType = Leg.Place;
  legX = 0;
  legY = 0;
  nextLook = 0; // tick
  /** Which side it goes around whoever is in the way: 1 or -1, or 0 while the way is free. */
  side = 0;
  squeezeUntil = 0; // tick: until then it walks right through its friends
  inRange = false; // it stands and shoots at its target, or loads
  /** On its way to the front, see FrontRow. It looks for room there every few ticks. */
  frontAt = -2; // tick: the last one in which it was on its way there or waited behind it
  nextRoom = 0; // tick
  lookedAt = 0; // tick
  onWay = false; // listed by the front row, see front.ts
  placeX = 0; // where it is going to stand
  placeY = 0;
  hasWay = false; // friends are in the way: it does not walk straight at its target but to (wayX, wayY)
  wayX = 0;
  wayY = 0;
  waits = false; // there is no room, so it stays behind the others
  flank = 0; // the side on which it walks around them: 1 or -1, or 0 for neither
  /** Where it was up to half a second ago, to notice that it gets nowhere. */
  markX = 0;
  markY = 0;
  markTick = 0;
  /** What to do after the current order. */
  path: Step[] = [];
  /** Patrolling: each stop goes back to the end of the path once reached. */
  patrol = false;
  anchorX = 0; // its post: where it stands guard while it is idle
  anchorY = 0;
  away = false; // idle, but it went after somebody
  gaveUp = false; // it went as far as it may, and looks for nobody until it is close to its post again
  target = -1; // unit id or structure id depending on targetIsStruct
  targetIsStruct = false;
  hold = false; // stand still: shoot what is in range, never chase
  forcedTarget = false; // ordered by the player, not something it picked by itself
  acquirePhase = 0;
  lastHitTick = -9999;
  stuckTicks = 0;
  /** Whom it follows, and whether it stands beside them. Only with `Order.Follow`. */
  leader: Someone | null = null;
  beside = false;
  moved = 0; // how far the last tick really took it, after collisions

  // Builder state
  buildType = -1; // StructType for a Build order
  buildSite = -1; // structure id under construction
  task = 0; // minerals reserved for a building that is not placed yet
  turretReady = 0; // tick at which this builder can drop another sentry turret

  // Howitzer siege mode (SIEGE in config)
  siege = 0; // 0 packed for travel, 1 fully deployed
  pSiege = 0; // previous tick, like px and py
  siegeGoal: 0 | 1 = 0;
  turret = 0; // world angle of the gun
  pTurret = 0;
  pFacing = 0;
  turnError = 0; // how far the hull still has to turn toward its travel direction
  lastShotTick = -9999;
  lastTargetTick = -9999;

  constructor(id: number) {
    this.id = id;
  }
}

export type StructOrder = 'elite' | 'retire' | 'unretire' | 'depot';

export class Structure {
  readonly id: number;
  alive = true;
  owner: number;
  type: StructType;
  x: number; // center
  y: number;
  half: number;
  look: number; // half the width it is drawn and clicked at
  readonly radius = 0; // see Body in targeting.ts
  hp: number;
  maxHp: number;
  built: boolean;
  progress = 0; // 0..1 while under construction
  clearUntil = 0; // tick: until then, whoever stands on its site walks away
  spawnTimer = 0; // ticks until the next spawn cycle, for display
  makesUnits = true; // scripts can switch a bunker's production off
  elite = false;
  retired = false;
  upgraded = false; // depot with extra supply
  morph: StructOrder | null = null; // order in progress
  morphLeft = 0; // ticks
  /** Where its new soldiers go, one stop after the other. */
  rally: RallyStop[] = [];
  expiresTick = -1; // sentry turrets burn out
  cooldown = 0; // sentry turret: ticks until the next shot
  target = -1;
  targetIsStruct = false;
  aim = 0; // sentry turret: world angle of the gun
  ring = 0;
  lastHitTick = -9999;
  spawnCount = 0;
  lastKiller = -1;
  /** What a sentry turret, or the soldiers inside a bunker, finished off. Only for show. */
  kills = 0;

  constructor(id: number, owner: number, type: StructType, x: number, y: number, half: number, maxHp: number, built: boolean) {
    this.id = id;
    this.owner = owner;
    this.type = type;
    this.x = x;
    this.y = y;
    this.half = half;
    this.look = half;
    this.maxHp = maxHp;
    this.hp = maxHp;
    this.built = built;
  }
}

export class Projectile {
  alive = false;
  owner = 0;
  srcType: UnitType = 0;
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  tx = 0; // aim point
  ty = 0;
  target = -1;
  targetIsStruct = false;
  speed = 50;
  damage = 0; // per shot
  shots = 1;
  srcElite = false;
  fromTurret = false; // a sentry turret's shot, which borrows the Trooper's type. For drawing only
  deployed = false; // fired by a deployed Howitzer
  shooter = -1; // the unit that fired it, or -1 for a sentry turret. A Howitzer's own shell never hurts it
  /** The sentry turret that fired it, or the bunker its shooter stands in, or -1. */
  post = -1;
  splash = 0;
  // Launch point and arc, for drawing shells that climb and fall. The simulation itself stays flat.
  sx = 0;
  sy = 0;
  launchHeight = 0;
  arcHeight = 0; // peak above the straight line from muzzle to ground, 0 for flat shots
}

export interface Crystal {
  id: number;
  x: number;
  y: number;
  kind: number;
}

export interface NukeStrike {
  owner: number;
  /** The Builder who called it. */
  builder: number;
  x: number;
  y: number;
  detonateTick: number;
  launchTick: number;
}

export interface PlayerStats {
  kills: number;
  losses: number;
  mineralsEarned: number;
  crystalsCollected: number;
  unitsSpawned: number;
  bunkersBuilt: number;
  bunkersLost: number;
  structuresDestroyed: number;
  nukes: number;
  score: number; // bounty of everything killed plus crystals, like the scoreboard of the original
  peakArmy: number; // most soldiers at one time
  /** Units made and enemy units killed, by unit type. */
  made: number[];
  killed: number[];
}

export class Player {
  readonly id: number;
  /** Players on the same team are allies. In free for all everyone is a team of one. */
  readonly team: number;
  /** Minerals. Shared with the partner who commands this player's army, see World.handOver. */
  purse = { minerals: 0 };
  /** Who gives this player's orders: the player, or a partner after the player left the match. */
  commander: number;
  /** Partners may order this player's army around too, see `SHARED_ORDERS`. */
  sharing = false;
  alive = true;
  eliminatedTick = -1;
  /** Which bunker of the match, counted in the order they fell, was the last one this player lost. */
  fellAs = 0;
  supplyUsed = 0;
  supplyCap = 0;
  bunkerCount = 0; // completed + under construction
  upgrades: Record<string, number> = {};
  /** Upgrades that are bought again whenever there is enough money. */
  readonly autoBuy = new Set<string>();
  nukes = 0; // ready to launch
  nukeArm = 0; // ticks until the bought one is ready
  expert = false; // may skip the rules that protect beginners, see EXPERT
  autoRepair = false; // idle builders fix nearby buildings by themselves
  repairDebt = 0; // minerals owed for repairs, below 1
  isAI = false;
  stats: PlayerStats = {
    kills: 0, losses: 0, mineralsEarned: 0, crystalsCollected: 0, unitsSpawned: 0,
    bunkersBuilt: 1, bunkersLost: 0, structuresDestroyed: 0, nukes: 0, score: 0, peakArmy: 0,
    made: UNIT_STATS.map(() => 0), killed: UNIT_STATS.map(() => 0),
  };

  constructor(id: number, team = id) {
    this.id = id;
    this.team = team;
    this.commander = id;
  }

  get minerals(): number {
    return this.purse.minerals;
  }

  set minerals(n: number) {
    this.purse.minerals = n;
  }

  level(id: string): number {
    return this.upgrades[id] ?? 0;
  }
}

/** What a partner may order while a player shares control: all that an army does, but nothing that costs minerals or gives something up. */
export const SHARED_ORDERS: ReadonlySet<string> = new Set(['move', 'patrol', 'attack', 'stop', 'deploy', 'stim', 'garrison', 'unload', 'rally']);

/** What a player can tell the partner: look here, attack here, defend here, I am on my way there, I am pulling back. */
export const SIGNALS = ['look', 'attack', 'defend', 'going', 'retreat'] as const;
export type SignalKind = (typeof SIGNALS)[number];

/** A signal as the match remembers it. Computer partners act on these. */
export interface Signal {
  id: number;
  from: number;
  kind: SignalKind;
  x: number;
  y: number;
  /** The building it points at, or -1. */
  struct: number;
  tick: number;
}

/** Events emitted by the simulation for rendering, audio, and UI (never read back by the sim). */
export type SimEvent =
  /** For the partners of `from` only. */
  | ({ t: 'signal' } & Signal)
  /** A computer player tells its partner why it does not come yet, or that it is pulling back as asked. */
  | { t: 'say'; from: number; line: 'gathering' | 'busy' | 'pullingBack' }
  | { t: 'shot'; owner: number; type: UnitType; x: number; y: number; tx: number; ty: number; unit: number }
  | { t: 'siege'; owner: number; unit: number; x: number; y: number; deploy: boolean }
  /** `sx`, `sy`: where the shot came from. `target`: the unit or, with `struct`, the building it was aimed at, or -1. `turret`: a sentry turret fired it. */
  /** `instant`: it landed in the moment it was fired, so nothing was in the air. `unit`: who fired it, -1 for a sentry turret. */
  | { t: 'hit'; x: number; y: number; splash: number; owner: number; type: UnitType; arc: boolean; sx: number; sy: number; target: number; struct: boolean; turret: boolean; unit: number; instant: boolean }
  | { t: 'death'; owner: number; type: UnitType; x: number; y: number; killer: number; bounty: number }
  | { t: 'structDeath'; owner: number; type: StructType; x: number; y: number; killer: number; bounty: number; size: number }
  | { t: 'crystal'; owner: number; x: number; y: number; value: number; kind: number }
  | { t: 'spawn'; owner: number; type: UnitType; x: number; y: number }
  | { t: 'built'; owner: number; type: StructType; x: number; y: number }
  | { t: 'upgrade'; owner: number; id: string; level: number }
  | { t: 'structOrder'; owner: number; id: number; order: StructOrder; done: boolean }
  | { t: 'stim'; owner: number; x: number; y: number; n: number }
  | { t: 'nukeBought'; owner: number }
  | { t: 'nukeReady'; owner: number }
  /** `help`: turned on by the match for a team that is behind. */
  | { t: 'expert'; owner: number; help: boolean }
  | { t: 'nukeLaunch'; owner: number; x: number; y: number }
  | { t: 'nukeBlast'; owner: number; x: number; y: number; kills: number; minerals: number }
  /** `shared`: minerals each living partner got. */
  | { t: 'eliminated'; player: number; by: number; shared: number }
  /** `by` gives the orders for `player` from now on. */
  | { t: 'command'; player: number; by: number }
  /** For the partners: this player shares control from now on, or no longer. */
  | { t: 'share'; player: number; on: boolean }
  | { t: 'gift'; from: number; to: number; amount: number }
  | { t: 'gameOver'; winner: number }
  | { t: 'underAttack'; owner: number; x: number; y: number }
  | { t: 'error'; owner: number; msg: string };
