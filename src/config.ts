// All gameplay stats, costs, and timers live here.
//
// Gameplay numbers match the original Zone Control (Noah, 2026-12-24: "as similar to the original as possible").
// Where each one comes from, and which are not confirmed, is in docs/design/original-reference.md. Change them only
// with Noah's OK.
//
// Distances are world units (map is 200 x 200). Times are game seconds: the match runs GAME_SPEED times faster than
// real time, like the original, and the on-screen clock shows game time.

export const SIM_HZ = 20; // simulation steps per game second
export const DT = 1 / SIM_HZ;
export const GAME_SPEED = 1.4;

export const MAP = {
  size: 200,
  // The map is a grid of square tiles (Noah, 2026-11-28: "an 8x8 grid with the corners cut out
  // for an upgrade bay, and tiles that determine the unit spawn"). A tile's ring is its distance
  // in tiles from the map edge: 0 outer, 1 second, 2 third, 3 center (the middle 2x2 tiles).
  // A bunker spawns the unit of the ring of the tile it stands on.
  tiles: 8,
  // Each corner tile (bayTiles x bayTiles) is a player's upgrade bay: cut out of the playfield,
  // so nothing can be built there and units cannot enter it.
  bayTiles: 1,
  // A bunker must sit entirely inside one tile, so its unit type is never ambiguous.
  bunkerWithinTile: true,
  lookupCell: 2, // buildings and rocks are found by the square of this size they are in
  fogCell: 2, // fog of war grid cell size
  hashCell: 6, // spatial hash cell size for units
  touchCell: 3, // the same for who touches whom. Only changes speed, never the outcome
  seed: 1337,
  // The original map is an open grid with no chokepoints, so rock obstacles are off by default.
  rocks: false,
};

/** Side length of one tile in world units. */
export const TILE = MAP.size / MAP.tiles;

/** World units per distance unit of the original, whose tiles are 10 wide. Original distances are written as `n * U`. */
export const U = TILE / 10;

export const RING_NAMES = ['Outer ring', 'Second ring', 'Third ring', 'Center zone'] as const;

// Unit type ids. Keep in sync with UNIT_STATS order.
export const UT = {
  Trooper: 0,
  Raider: 1,
  Brute: 2,
  Sniper: 3,
  Howitzer: 4,
  Builder: 5,
} as const;
export type UnitType = (typeof UT)[keyof typeof UT];
export const COMBAT_TYPES: UnitType[] = [0, 1, 2, 3, 4];

export type UnitClass = 'light' | 'armored' | 'none';

export interface UnitStats {
  name: string;
  plural: string;
  hp: number;
  cls: UnitClass; // decides which weapon bonuses hurt it
  damage: number; // per shot
  bonusLight: number; // extra damage per shot against light targets
  bonusArmored: number; // extra damage per shot against armored targets, buildings included
  shots: number; // shots per attack; armor is subtracted from each one
  range: number;
  speed: number;
  cooldown: number; // seconds between attacks
  radius: number;
  bounty: number;
  supply: number;
  armor: number; // flat damage removed from every shot
  sight: number;
  projectileSpeed: number; // 0: hits the moment it is fired
  splash: number; // splash radius (0 = single target)
  blurb: string;
}

export const UNIT_STATS: UnitStats[] = [
  {
    name: 'Trooper', plural: 'Troopers', hp: 200, cls: 'light', damage: 30, bonusLight: 0, bonusArmored: 0, shots: 1,
    range: 4.6 * U, speed: 2 * U, cooldown: 0.86, radius: 0.375 * U, bounty: 5, supply: 1, armor: 0, sight: 9 * U,
    projectileSpeed: 0, splash: 0,
    blurb: 'Steady soldiers with rifles, from bunkers on the outer ring.',
  },
  {
    name: 'Raider', plural: 'Raiders', hp: 250, cls: 'light', damage: 14, bonusLight: 7, bonusArmored: 0, shots: 2,
    range: 4.3 * U, speed: 2.5 * U, cooldown: 1.1, radius: 0.375 * U, bounty: 10, supply: 1, armor: 0, sight: 9 * U,
    projectileSpeed: 0, splash: 0,
    blurb: 'Fast. Strong against Troopers. Throws charges at buildings.',
  },
  {
    name: 'Brute', plural: 'Brutes', hp: 300, cls: 'armored', damage: 50, bonusLight: 0, bonusArmored: 25, shots: 1,
    range: 4.8 * U, speed: 1.75 * U, cooldown: 1.5, radius: 0.5 * U, bounty: 10, supply: 1, armor: 5, sight: 10 * U,
    projectileSpeed: 90, splash: 0,
    blurb: 'Slow and armored. Strong against Troopers, Raiders and buildings.',
  },
  {
    name: 'Sniper', plural: 'Snipers', hp: 325, cls: 'none', damage: 50, bonusLight: 10, bonusArmored: 10, shots: 1,
    range: 5.2 * U, speed: 2.25 * U, cooldown: 1.5, radius: 0.375 * U, bounty: 15, supply: 1, armor: 0, sight: 11 * U,
    projectileSpeed: 0, splash: 0,
    blurb: 'The best soldiers: longest range and no weakness.',
  },
  {
    // Weapons are in SIEGE: a Howitzer always fights in one of its two modes.
    name: 'Howitzer', plural: 'Howitzers', hp: 25000, cls: 'armored', damage: 420, bonusLight: 0, bonusArmored: 0, shots: 1,
    range: 8 * U, speed: 2 * U, cooldown: 1.25, radius: 1.5, bounty: 750, supply: 0, armor: 0, sight: 11 * U,
    projectileSpeed: 90, splash: 0,
    blurb: 'Giant gun built by the Builder. Deployed, it wrecks bunkers from far away.',
  },
  {
    name: 'Builder', plural: 'Builders', hp: 225, cls: 'light', damage: 0, bonusLight: 0, bonusArmored: 0, shots: 1,
    range: 0, speed: 2.8125 * U, cooldown: 1, radius: 0.375 * U, bounty: 35, supply: 0, armor: 0, sight: 8 * U,
    projectileSpeed: 0, splash: 0,
    blurb: 'Builds, repairs, and calls nukes. Comes back free a few seconds after it dies.',
  },
];

/** What changes for units made by an elite bunker (index = ring unit type). */
export const ELITE_STATS: Array<Partial<UnitStats>> = [
  { hp: 270, damage: 35, bounty: 10 },
  { hp: 325, damage: 16, bonusLight: 10, bounty: 15 },
  { hp: 375, damage: 55, bonusArmored: 30, armor: 8, bounty: 15 },
  { hp: 400, damage: 60, bonusLight: 15, bonusArmored: 15, bounty: 20 },
];

/** Effective base stats of a unit type, basic or elite. */
export function statsOf(type: UnitType, elite: boolean): UnitStats {
  return elite && ELITE_STATS[type] ? { ...UNIT_STATS[type], ...ELITE_STATS[type] } : UNIT_STATS[type];
}

/** Raiders swap their pistols for charges against buildings. */
export const RAIDER_CHARGE = { damage: 125, eliteDamage: 150, cooldown: 1.95, projectileSpeed: 110 };

// Which unit each ring's bunkers spawn (index = ring).
export const RING_SPAWN: UnitType[] = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];

export const COMBAT = {
  // Units notice enemies a bit beyond weapon range so short range units close in.
  acquireExtra: 0.5 * U,
  acquireMin: 5 * U,
  acquireEveryTicks: 4, // staggered target search frequency
  helpRadius: 5 * U, // idle and attack-moving units join a fight that one of their own is in this close by
  helpOdds: 3, // idle units stay where they are if this many friends for every enemy are closer to the fight
  raidSight: 15 * U, // how far from a building idle units next to it look for whoever shoots it
  gunRaidSight: 9 * U, // the same for a Howitzer: as far as any soldier can shoot, not as far as another Howitzer
  alertSight: 1.5, // a unit that was just hit looks this many times farther for the shooter
  idleLeash: 12 * U, // an idle unit gives up chasing this far from its post
  leashReset: 6 * U, // and looks for enemies again once it is back within this distance
  minDamage: 0.5, // a shot never does less than this, however much armor it meets
  separationStrength: 0.45,
  // Brute shots slow, once Slowing rounds is researched
  slowFactor: 0.6,
  slowDuration: 1.8,
};

/**
 * How a group walks and where it stops: straight there, closing up into a ball around the goal, like a StarCraft II
 * army. The original's map file holds no numbers for this, so these are judged by eye.
 */
export const GROUP = {
  density: 0.76, // share of the ground under a standing group that is covered by soldiers; touching circles reach 0.91
  gap: 1.04, // members get places this many times their touching distance apart
  settleSteps: 12, // rounds of pushing places apart, a little farther than needed so that fewer rounds do
  settlePush: 1.4,
  openShare: 0.75, // a goal next to a wall moves away from it until this share of the group fits, in this many steps
  shiftSteps: 8,
  minShift: 1, // a shorter step does not help; then the goal moves back toward the group
  backShift: 4,
  wallGap: 0.3, // world units between a soldier's place and a wall
  squeeze: 0.1, // a way may lead this much closer past a wall than a unit can really stand
  rim: 0.05, // and it turns this far from where a unit touches the corner
  cornerSteps: 8, // how far outside it looks for room when somebody stands at a corner, in steps of a unit's radius along x and y
  shareWay: 2, // units whose targets are about this close together share one way
  keepWays: 64, // ways to different goals that are remembered, for units of each size
  passBy: 1.5, // close enough to a stop that is not the last one
  followGap: 1, // whoever follows a unit stops this far from it, from edge to edge
  followSlack: 1.5, // and walks on once that one has moved this far
  giveUp: 0.5, // seconds: a soldier that made less than this share of the way it could have in this time is stuck, and stops if others stand all the way to its place
  stuck: 0.25,
  shoulder: 2.5, // friends standing this close together leave no room between them
  lookAhead: 25, // from this close, a soldier sees whether somebody stands on its place, and then takes the closest free one
  lookEvery: 5, // ticks
  rings: 16, // how far around its place it looks
  tight: 6, // how far a soldier walks extra for a free place that is 1 closer to the middle of its group
  fits: 0.95, // a place is free when everybody else is this many times the touching distance away
  leaveSite: 2, // seconds: whoever stands where a building goes up has this long to walk away, and is pushed out after that
};

/**
 * How soldiers get past each other. Whoever walks goes around those who stand, and friends with nothing to do step
 * aside. Nobody moves a soldier who holds its ground, a Builder at work, a dug-in Howitzer or an enemy.
 */
export const CROWD = {
  ahead: 3, // world units: who stands farther away is not in the way yet
  room: 0.95, // passing somebody at this many times the touching distance counts as past them
  smallTurn: 0.5, // cosine of the largest turn to get around somebody who could step aside
  largeTurn: -0.9, // and around somebody who does not: nearly all the way back, to get out of the notch between two of them
  letGo: -0.05, // cosine of the direction in which it leaves somebody it touches
  steps: 0.6, // share of a push that moves a friend who stands there and does not shoot; the rest slows down who walks into it
  keepRight: 0.25, // two who walk into each other head-on also step to their right, by this share of the push
  slow: 0.7, // whoever made less than this share of the way it could have in `GROUP.giveUp`, and is not after an enemy, walks right through its friends...
  squeezeFor: 1, // ...for this many seconds, and until it is past them
};

/**
 * The front row. Whoever shoots stands firm, like in StarCraft II, and those behind walk around it to where there is room.
 * Distances are world units.
 */
export const FRONT = {
  lookEvery: 5, // ticks between two looks for a place
  waitEvery: 20, // and for somebody who waits; the farther behind, the longer
  farLess: 0.5, // ticks later for each unit that it still has to walk to its place
  wakes: 5, // but when somebody in the front row falls or walks on, the closest one within this distance looks at once
  from: 25, // it looks for one from this far before its enemy is in range
  detour: 2.5, // it walks at most this many times as far along the row as it still has to go straight on...
  detourMore: 9, // ...and this much farther, or else it waits behind the others for a gap
  tough: 5000, // a target with this much health stands for a while: then it walks along the whole row...
  farthest: 100, // ...up to this far
  turnBack: 8, // it changes its mind only for something that is this much closer
  inside: 0.2, // a place is this much closer to the enemy than the weapon reaches
  gap: 4, // where more than this many places are free next to each other, the row ends
  turn: 0.2, // radians, how closely it checks from where around somebody the way to the enemy is free
  spacing: 1.06, // whoever waits stands this many times the touching distance behind the others...
  slack: 0.5, // ...or up to this much farther away
  ahead: 8, // it looks this far for somebody to stand behind, and then again
};

/** Stim (players see "Surge"): an order for Troopers and Brutes, once researched. */
export const STIM = { hpCost: 70, boost: 1.3, duration: 8 };

/**
 * The Howitzer's two modes. Mobile: a direct-fire gun. Deployed: cannot move, long-range shells with a dead zone that
 * hurt friend and foe and wreck buildings.
 */
export const SIEGE = {
  deployTime: 4,
  packTime: 3.5,
  hullTurnRate: 2.6, // radians per second
  minTurnSpeed: 0.12, // share of full speed kept while the hull still has to swing around
  turretX: -0.42, // turret pivot along the hull axis, world units (matches the model)
  /** Shells hit the moment they are fired, like the original. If not, the speeds and arcs below count. */
  instantShells: true,
  aimTolerance: 0.05, // the gun fires once it points this close to the target, radians
  mobile: { damage: 420, bonusMech: 0, range: 8 * U, minRange: 0, cooldown: 1.25, splash: 0, projectileSpeed: 90, turretRate: 5, muzzle: 2.1, muzzleHeight: 1.6, arc: 0 },
  deployed: { damage: 280, bonusMech: 4220, range: 13 * U, minRange: 4.5 * U, cooldown: 3, splash: 1.25 * U, projectileSpeed: 45, turretRate: 2.5, muzzle: 2.5, muzzleHeight: 3.3, arc: 0.3 },
  /** Splash damage by distance: [share of the splash radius, share of the damage]. */
  falloff: [[0.375, 1], [0.625, 0.5], [1, 0.25]] as Array<[number, number]>,
  /** Shells are aimed at the ground. This share of the target's movement during the flight is led. */
  lead: 0.6,
  blurb: 'Giant gun. Arrives deployed: it cannot move, but wrecks bunkers from far away. Pack it up to drive.',
};

export const ST = {
  Bunker: 0,
  Depot: 1,
  Sensor: 2,
  Shield: 3,
  Turret: 4,
  GunSite: 5, // a Howitzer under construction; becomes the unit when finished
} as const;
export type StructType = (typeof ST)[keyof typeof ST];

export interface StructStats {
  name: string;
  hp: number;
  size: number; // square footprint edge length
  cost: number;
  buildTime: number;
  repairTime: number; // seconds one builder needs to repair it from nothing
  look?: number; // drawn and clicked at this width when it stands on less ground than it seems to
  armor: number;
  sight: number;
  bounty: number;
  hotkey: string;
  blurb: string;
}

export const STRUCT_STATS: StructStats[] = [
  { name: 'Bunker', hp: 50000, size: 3 * U, cost: 1000, buildTime: 60, repairTime: 100, armor: 0, sight: 10 * U, bounty: 500, hotkey: 'Z',
    blurb: 'Makes a free soldier every 2 seconds, forever. The tile it stands on decides which kind. Your army has room for 5 more. One per tile.' },
  { name: 'Supply Cache', hp: 20000, size: 2.5 * U, cost: 350, buildTime: 20, repairTime: 40, armor: 0, sight: 9 * U, bounty: 150, hotkey: 'X',
    blurb: 'Your army has room for 5 more soldiers, and for another 5 once it is expanded. Needs 2 bunkers.' },
  { name: 'Sensor Tower', hp: 10000, size: 1 * U, cost: 125, buildTime: 15, repairTime: 20, armor: 0, sight: 12 * U, bounty: 50, hotkey: 'C',
    blurb: 'Shows enemies through the fog, two tiles around.' },
  { name: 'Shield Tower', hp: 10000, size: 1 * U, look: 2 * U, cost: 125, buildTime: 15, repairTime: 20, armor: 0, sight: 9 * U, bounty: 50, hotkey: 'V',
    blurb: 'Every shot at soldiers near it does 6 less damage. Does not cover buildings.' },
  { name: 'Sentry Turret', hp: 7000, size: 0.75 * U, look: 2 * U, cost: 225, buildTime: 0, repairTime: 20, armor: 0, sight: 9 * U, bounty: 100, hotkey: 'B',
    blurb: 'Drops in at once, shoots very fast, and burns out after a minute.' },
  { name: 'Howitzer', hp: 25000, size: 2 * U, cost: 1500, buildTime: 90, repairTime: 70, armor: 0, sight: 9 * U, bounty: 750, hotkey: 'G',
    blurb: 'A giant gun that wrecks bunkers from far away. Needs an elite bunker. One at a time, plus one per expanded supply cache.' },
];

/** Upgrades and orders on finished buildings. */
export const STRUCT_ORDERS = {
  /** Elite bunker: makes the elite version of its tile's unit. */
  elite: { cost: 1500, time: 30, hp: 55000, armor: 5, bounty: 650, needBunkers: 2, repairTime: 110 },
  /** A retired bunker stops making units and gives more supply. */
  retire: { cost: 550, time: 3, supply: 5 },
  unretire: { cost: 500, time: 0 },
  depot: { cost: 450, time: 0, supply: 5, armor: 5, hp: 5000 },
};

export const TURRET = {
  life: 60,
  lifeUpgraded: 180,
  castRange: 7 * U,
  cooldown: 15,
  damage: 50,
  range: 6.5 * U,
  period: 0.25,
};

/** Infantry inside a bunker shoot out of it and cannot be hit. */
export const GARRISON = { capacity: 4, rangeBonus: 1 * U };

/**
 * The switch for experienced players. Until it is on, supply caches and elite bunkers need two bunkers, and one tile
 * next to the start is kept free for a Howitzer. It turns itself on for teams that are far behind late in the match.
 */
export const EXPERT = {
  afterMatches: 5, // players with this many matches behind them start with it on
  helpFrom: 900, // seconds; from here on it is turned on for a team with too few bunkers...
  helpEvery: 300, // ...checked this often...
  helpBelow: 2, // ...when it has fewer than this many per player
};

export const BUILD = {
  structGap: 2, // min empty gap between structures, wide enough to walk through
  edgeGap: 1, // and to the edge of the map
  buildRange: 2.5, // builder must be this close to the footprint edge
  /** The share of a building's price that a full repair costs. Repair times are with the buildings. */
  repairCostShare: 0.25,
  autoRepairRadius: 5 * U,
  constructionStartHpFrac: 0.1,
  cancelRefund: 0.75,
  depotNeedsBunkers: 2,
  extraBuilderCost: 3000, // needs an elite bunker
  /** A dead builder comes back free after this long, at the owner's building nearest to where it died. */
  builderRespawn: 5,
  /** A builder that cannot make progress toward an unplaced site for this long gives up and is refunded. */
  stuckGiveUpSeconds: 6,
};

export const SUPPLY = {
  base: 45,
  perBunker: 5,
  perDepot: 5,
  max: 500,
};

/** Every working bunker makes one unit each cycle, whatever its tier. Extra cycles run in the first seconds. */
export const SPAWN = { every: 2, extraAt: [0.1, 1, 3, 5, 7, 9, 11, 13] };

/** Most stops a rally path can have, as in the original. */
export const MAX_WAYPOINTS = 5;
/** Most orders in a row that Shift can give one unit. Nobody should ever get this far. */
export const MAX_ORDERS = 16;

export const INCOME = { amount: 5, every: 3 };

export const SENSOR = { radius: 22 * U };
export const SHIELD = { radius: 10.5 * U, armor: 6 };

export const WATCHTOWER = {
  captureRadius: 2.5 * U,
  visionRadius: 22 * U,
};

/**
 * A ring of steam vents around the center zone. Units walk through it, but nobody sees across it: you have to go in
 * (or hold the watchtower) to know who is there. `half` is measured from the map center.
 */
export const SIGHT_BLOCK = { half: 9.5 * U, width: 1 * U };

export const NUKE = {
  start: 1, // everyone starts with one
  cost: 3500,
  armTime: 60, // seconds until a bought one is ready
  max: 1, // nobody holds more than this, the one on its way included
  castRange: 12 * U, // how close the builder has to be
  warning: 0, // seconds between the order and the blast; none, like the original (Noah, D32)
  damage: 5000,
  structDamage: 7500, // 15% of a bunker
  radius: 8 * U,
  /** [share of the radius, share of the damage] */
  falloff: [[0.5, 1], [0.75, 0.5], [1, 0.25]] as Array<[number, number]>,
};

export const CRYSTALS = [
  // kind 0 blue, 1 red, 2 purple
  { name: 'Blue crystal', value: 50, color: '#4fc3ff' },
  { name: 'Red crystal', value: 100, color: '#ff5470' },
  { name: 'Purple crystal', value: 200, color: '#c06bff' },
];
export const CRYSTAL_PICKUP_RADIUS = 1.6;
/** Crystals drop at random spots. All blue at first; later red ones replace them, then purple. They stay until someone picks them up. */
export const CRYSTAL_SPAWN = { first: 90, every: 20, chance: 0.5, richerFrom: 180, shareStep: 2 }; // shares are out of 100

export const START = {
  minerals: 50,
  // Player 0's starting bunker tile (column, row), next to its upgrade bay in the bottom-left
  // corner. Other players get this tile rotated a quarter turn clockwise each, so every start
  // is the same distance from both neighbours.
  tile: [1, 7] as [number, number],
  /** With teams, the partner starts on the other side of the same corner. */
  partnerTile: [0, 6] as [number, number],
};

// ---------------- Upgrades ----------------

export interface UpgradeDef {
  id: string;
  key: string; // keyboard key in the upgrades card; the keys mirror the 5 x 3 grid
  /** The same word everywhere: on the button, in the unit display, in messages, tips and lists. So it has to fit on a button. */
  name: string;
  maxLevel: number;
  baseCost: number;
  costStep: number; // cost increase per level
  needs?: UnitType[]; // researchable only while you own one of these (or a bunker that makes them)
  blurb: string;
}

export const UPGRADE_EFFECTS = {
  armor: 1,
  weapons: 1,
  range: 0.08 * U,
  regen: 1.6718, // hp per second
  speed: 0.1015 * U,
  structArmor: 1,
  structRegen: 35, // hp per second
  capacity: 1,
  combatShieldHp: 20,
  nitroSpeed: 0.75 * U,
  splashMult: 1.8,
  gunBonusMech: 1000,
};

const levels = { maxLevel: 30, baseCost: 25, costStep: 25 };
const once = (cost: number) => ({ maxLevel: 1, baseCost: cost, costStep: 0 });
export const UPGRADES: UpgradeDef[] = [
  { id: 'armor', key: 'Q', name: 'Armor', ...levels, blurb: 'Every shot at your soldiers does 1 less damage per level.' },
  { id: 'weapons', key: 'W', name: 'Damage', ...levels, blurb: 'Every shot of your soldiers does 1 more damage per level.' },
  { id: 'range', key: 'E', name: 'Range', ...levels, blurb: 'All your soldiers shoot a little farther per level.' },
  { id: 'regen', key: 'R', name: 'Healing', ...levels, blurb: 'All your soldiers heal 1.7 health per second per level.' },
  { id: 'speed', key: 'T', name: 'Speed', ...levels, maxLevel: 20, blurb: 'All your soldiers walk faster per level.' },
  { id: 'structArmor', key: 'A', name: 'Base armor', ...levels, blurb: 'Every shot at your buildings and Howitzers does 1 less damage per level.' },
  { id: 'structRegen', key: 'S', name: 'Base repair', ...levels, blurb: 'Your buildings repair themselves by 35 health per second per level.' },
  { id: 'capacity', key: 'D', name: 'Gunners', ...levels, blurb: 'One more soldier can shoot from inside each bunker, per level.' },
  { id: 'turretLife', key: 'F', name: 'Turret life', ...once(350), blurb: 'Sentry turrets last 2 minutes longer.' },
  { id: 'gunPierce', key: 'G', name: 'Breaker', ...once(2000), needs: [UT.Howitzer], blurb: 'Deployed Howitzers deal 1,000 more damage to buildings and Howitzers.' },
  { id: 'stim', key: 'Z', name: 'Surge', ...once(750), needs: [UT.Trooper, UT.Brute], blurb: 'New order for Troopers and Brutes: pay 70 health to move and shoot 30% faster for 8 seconds.' },
  { id: 'combatShield', key: 'X', name: 'Trooper HP', ...once(300), needs: [UT.Trooper], blurb: '+20 Trooper health.' },
  { id: 'nitro', key: 'C', name: 'Boosters', ...once(250), needs: [UT.Raider], blurb: 'Raiders move 30% faster.' },
  { id: 'slow', key: 'V', name: 'Slow', ...once(200), needs: [UT.Brute], blurb: 'Brute shots slow their target.' },
  { id: 'splash', key: 'B', name: 'Big shells', ...once(2000), needs: [UT.Howitzer], blurb: 'Deployed Howitzer blasts are 80% wider.' },
];

export function upgradeCost(def: UpgradeDef, level: number): number {
  return def.baseCost + def.costStep * level;
}

// ---------------- AI ----------------

export type Difficulty = 'easy' | 'normal' | 'hard';
export interface AIParams {
  thinkInterval: number; // seconds between decisions
  retreatRatio: number; // leaves a fight when both partners together are worth less than this share of the enemies there
  attackFill: number; // the army goes out once it fills this share of the supply limit...
  keepFill: number; // ...and comes home to fill up again below this one
  attackWave: number; // sends only this many soldiers to the center or to a bunker, the rest stay home; 0 = everyone
  wavePause: number; // seconds between two such waves
  /**
   * For the first `until` game seconds of a match in pairs, or until a building falls to a person's team, the waves are this big and come this soon after each other, and
   * nobody hurries home or calls a nuke to save a bunker. So its soldiers fight in the middle, and somebody's first attack on it can work.
   */
  early: { until: number; attackWave: number; wavePause: number };
  upgradeShare: number; // share of income that goes to upgrades while saving for a bunker
  nukeFrom: number; // game seconds before it uses the nuke it starts with, unless a bunker is about to fall...
  nukeSpread: number; // ...and every computer player waits up to this much longer, so that they do not all come in the same minute
  nukeMinValue: number; // minimum enemy value (in Troopers) in a clump to nuke
  crystalGrabbers: number;
  useHowitzers: boolean;
  useTowers: boolean;
  useTurrets: boolean; // drops sentry turrets at a bunker under siege
  buyNukes: boolean;
  nukeHome: boolean; // nukes a siege on its own doorstep, too
  useStim: boolean;
  maxBunkers: number; // builds no more than this many at a time
  spendDelay: number; // seconds after a purchase before it looks at its money again
  spendSpare: boolean; // with more than its goal costs, it buys what needs no builder beside it, and one more builder
  saveHurt: number; // soldiers under this share of their health step back behind the others; 0 = never
  focusFire: number; // soldiers sent at one weak enemy at a time; 0 = never
  /**
   * Fills those of its bunkers that are attacked with soldiers, who shoot out and cannot be hit, once this many teams are out; 99 = never. A soldier inside is worth
   * about four outside, so when all of Normal does it from the start, nobody falls before minute 50.
   */
  garrisonFrom: number;
  /**
   * Plans its attacks: it keeps count of the enemy armies it has seen (AI_SCOUT), knows whom everybody goes for (AI_PREY), and pushes together with a computer
   * partner (AI_PUSH). Otherwise it goes for the closest weak bunker, straight from where it is.
   */
  plansAttacks: boolean;
  countLosses: boolean; // also leaves a fight that only costs soldiers, when it cannot see why
  reactionDelay: number; // seconds of hesitation before reacting to threats
  graceSeconds: number; // no attacks on a human's bunkers, or on a human's partner, before this time (D9)
  gatherDistance: number; // how far toward the center the army waits before attacking
  contestCenter: number; // how close to the center an army with no other target goes to fight for it; 0 = it stays home
  reachBase: number; // enemy bunkers farther than this from all our bunkers are not attacked...
  reachPerMinute: number; // ...but the reach grows every minute so games always end
}

/**
 * How the AI answers attacks on its bunkers. A threat smaller than fullDefendShare of the AI's
 * army value gets a detachment worth detachRatio times the threat; a bigger one recalls everyone.
 */
export const AI_DEFEND = {
  detachRatio: 1.6,
  fullDefendShare: 0.5,
  /** How much a threat to a partner's bunker counts next to one of our own. */
  partnerShare: 0.7,
  /** Extra attack score for a bunker a partner already has at least `joinMin` soldiers at. */
  joinPartner: 0.25,
  joinMin: 8,
  /** A partner's fight this close to the army is ours too, once `fightMin` of its soldiers are shooting. */
  fightRange: 75,
  fightMin: 4,
  fightGrid: 8,
  /** With this share of the supply limit filled, go along when a partner attacks a bunker, whatever the plan was. */
  followFill: 0.6,
  /** Soldiers come out of a bunker again (AI.*.garrisonFrom) once nobody has shot at it for `clearSeconds` and no enemy is within `clearRadius`. */
  clearSeconds: 8,
  clearRadius: 45,
};

/** How the computer players judge a fight, and how they keep an army together. */
export const AI_FIGHT = {
  contactShare: 0.3, // the fight is where this share of the soldiers is shooting or being shot at
  busyEnemy: 0.4, // how much an enemy counts that is shooting at another team
  returnRatio: 1, // comes back once the odds are at least this
  recover: 0.82, // a beaten army stays beside a bunker until it has this share of the soldiers it goes out with; 0 = it goes back at once
  /** A fight is lost as well when at least `tollShare` of the army died in `tollSeconds`, more than `tollTrade` for every enemy killed. */
  tollSeconds: 4,
  tollShare: 0.25,
  tollLeast: 5,
  tollTrade: 1.4,
  defendRatio: 0.6, // goes to save a bunker at these odds or better, and collects elsewhere otherwise
  lastStandHp: 0.25, // a bunker this low is defended at any odds
  easyWin: 0.5, // a small army keeps going while the enemies there are worth less than this share of it
  gatherSteps: 3, // the fuller the army, the farther out it collects, in this many steps
  havenDistance: 0.25, // how many Troopers of danger one world unit of walking is worth when choosing where to run
  havenStay: 5, // ...and staying with the last choice
  meetBefore: 34, // before an attack the army meets this far from the target; 0 = goes straight in
  meetRadius: 16,
  meetShare: 0.7, // ...and goes in once this share of it is there,
  meetSeconds: 6, // or this long after a Trooper would have been there
  marchSpeed: 5,
  groupSeconds: 6, // seconds between two groups of new soldiers going to the front
  groupMin: 8,
  finish: 0.2, // attack score of the last bunker a player has; half as much for the last two
  grudge: 0.08, // attack score by which it likes one enemy less than another, by chance
  leader: 0.15, // attack score of the player with the most bunkers...
  leaderFrom: 3, // ...once that is this many
  /**
   * Computer players read the scoreboard, like everybody, and turn on a team that runs away with the match. Attack score for
   * each 100% by which a team's score is more than `strongFrom` above the average. A person's team is left out, so nobody
   * gangs up on them.
   */
  strongTeam: 1.5,
  strongFrom: 0.15,
};

/**
 * A push, for levels with `plansAttacks`: the army collects in front of its team's bunker closest to the target, goes in from there as one, and stays until the
 * bunker falls. Two computer partners go to the same bunker together. Without this, armies went out one by one and shot at whatever stood in the middle:
 * only a tenth of the time spent on bunkers went to the one the army had been sent to.
 */
export const AI_PUSH = {
  ahead: 14, // collects this far in front of that bunker...
  aheadShare: 0.35, // ...but no farther than this share of the way to the target
  radius: 22.4, // who is this close to the middle of the meeting point is there
  partnerShare: 0.56, // goes in once this share of the partner's soldiers is there, and AI_FIGHT.meetShare of its own
  collect: 12, // goes in this many seconds after a Trooper would have been there, whoever is missing...
  waitPartner: 16, // ...and this much later when the partner is coming as well
  answer: 3, // the partner has this many seconds to say that it comes along
  head: 12, // when it is this much closer to the target than the meeting point, it has gone in, and everybody follows
  alonePair: 1, // an army that is close and together goes in without its partner at these odds
  close: 50, // an army that is this close to the target already, and stands together, goes straight in
  callEvery: 5, // a computer tells its computer partner this often where it goes, with the same signal that people use...
  callHolds: 12, // ...and the partner believes it for this many seconds
  join: 0.5, // attack score of the bunker the partner goes to
  partnerReady: 0.6, // goes nowhere alone while the partner has less than this share of its supply limit: until then the middle pays more
  stay: 0.6, // attack score of the bunker it is attacking already, so that it does not walk back and forth between two
  view: 1.5, // on a push the army is a long column, so its own side counts this many times as far around the fight
  bold: 1.7, // while it is stronger than the enemies it can see, this many times the usual losses are fine
  /**
   * Soldiers shoot at soldiers first. Everybody is told to shoot at the bunker when it falls within `soon` seconds, unless that costs more than `price` Troopers:
   * each of the enemies there kills `killRate` a second.
   */
  soon: 5,
  price: 40,
  killRate: 0.09,
  breakFrom: 30, // who is this close to the bunker takes part
  breakLeast: 5, // with fewer soldiers it does not try
  comingUp: 0.5, // who is not in range of the bunker yet counts this much
  /** It turns around to save a bunker only from enemies worth this share of its army, or when the bunker is below `homeHp` or its last. Who is at home defends it. */
  turnBack: 0.9,
  homeHp: 0.3,
  atFront: 1.5, // who is this many times AI_RADIUS.army from the middle of the army, or closer, is not at home
  alone: 40, // a computer partner needs no help at its bunker when its soldiers this close to it are stronger than the enemies
};

/**
 * Whom everybody goes for, as in real matches. While all teams stand it is the one with the lowest score, so somebody is out before one team has run away with the
 * match. With three teams left it is the strongest. Never a team with a person on it: nobody gangs up on them.
 */
export const AI_PREY = {
  from: 8, // game minutes
  weakest: 1, // attack score
  reach: 2.5, // goes this many times as far for it
  strongest: 1, // attack score, once two of three teams have a common enemy...
  strongestFrom: 0.05, // ...whose score is this much above the average
  shared: 0.6, // each of the two expects this share of its army, because it cannot be everywhere at once
  /**
   * A weakest team with this many bunkers or fewer is nearly out, and everybody wants to finish it: `finish` more attack score, an army that fills `finishFill` of
   * its supply limit goes, alone if need be, and it turns around only for enemies at home worth `finishTurn` times its army.
   */
  nearlyOut: 3,
  finish: 0.6,
  finishFill: 0.5,
  finishTurn: 2.5,
};

/** What a computer player makes of the enemy armies it has seen (src/sim/scout.ts), when it plans an attack. Strength is counted in Troopers. */
export const AI_SCOUT = {
  sample: 8, // learns what a soldier of an enemy is worth when it sees this many
  home: 75, // soldiers seen farther than this from a bunker do not come back in time to defend it
  person: 0.5, // how much of a person's army it counts on
  usual: 1.3, // how full an army out of sight usually is: this share of its supply limit, times 1/2, 2/3, 3/4... with 1, 2, 3... bunkers...
  scoreFrom: 1000, // ...and more on a team with a high score, by the root of its ratio to the average, once the scores are far above this
  passing: 0.6, // how much soldiers of other teams count that stand at the target or on the way there
  odds: 1.5, // goes for a bunker when its team is this many times as strong as the soldiers it expects there...
  hold: 0.7, // ...and goes on with an attack at this share of that
  score: 0.5, // attack score for every 100% by which it is stronger, up to 100%
  strike: 1.6, // this many times as strong, it goes at once instead of waiting for a full army...
  strikeFill: 0.45, // ...if it fills at least this share of its supply limit
};

/**
 * How a computer player uses its Howitzers. Digging in takes 4 seconds and packing up 3.5, so a Howitzer in the front row
 * dies before it fires. It stands behind the soldiers and is dug in before the enemy is there. Distances are world units.
 */
export const AI_GUNS = {
  deployRange: 0.92, // digs in when a target is inside this share of its range...
  idleSeconds: 5, // ...and may drive on after this long without one
  behind: 14, // its place: this far behind the soldiers...
  spread: 9, // ...and this far beside the next Howitzer
  offWall: 4, // ...and this far from the wall of a bunker, behind it when there is no room in front
  slack: 15, // a dug-in one stays while its place is no farther away than this
  orderEvery: 4, // seconds between two orders to drive somewhere
  caught: 24, // with a stronger enemy this close there is no time to pack up, so it goes on shooting
  meleeRange: 20, // against soldiers closer than this it fights packed up, when it is not dug in already
  /** With only soldiers in range, each one on an attack packs up and moves forward for `advanceSeconds`, once per cycle. */
  advanceEvery: 40,
  advanceSeconds: 9,
  /** In a long match they move more and dig in less, so that dug-in lines cannot stall it. Minutes, and the final share of the cycle. */
  advanceMoreFrom: 18,
  advanceMoreTo: 28,
  advanceMaxShare: 0.9,
  repairBelow: 0.85, // a builder repairs one with less health than this
};

/** When a computer player drops sentry turrets beside a bunker under siege. Strength is counted in Troopers. */
export const AI_TURRET = {
  minThreat: 10, // against at least this many enemies...
  enough: 1.3, // ...unless the soldiers there are worth this many times the enemies
  perBunker: 2,
  value: 12, // what a turret counts as when the next one is considered
  builderRange: 60, // the builder comes from this far away at most...
  walk: 14, // ...and the spot may be this much out of its reach
};

/** How a computer player handles soldiers one by one, when its level does that (`saveHurt`, `focusFire`). */
export const AI_MICRO = {
  dangerRange: 25,
  stepBack: 14,
  restSeconds: 4,
  focusGroups: 4, // groups given a target per decision
};

/** Army value is counted in Troopers: 1 is a healthy basic Trooper. Shared radii for local fights, in world units. */
export const AI_RADIUS = { army: 30, enemies: 36, threat: 30, site: 32, builder: 20, crystal: 26 };

/**
 * What each computer player likes to save up for. One style is drawn per player and match, so opponents
 * differ and a player can read them: one digs in with guns, another floods the map with bunkers.
 */
export interface AIStyle {
  bunker: number; elite: number; howitzer: number; nuke: number;
  /** Before anything else it wants this many bunkers, and then, with `gunFirst`, an elite bunker and a Howitzer... */
  firstBunkers: number; gunFirst: boolean;
  /** ...and until then it spends this share of what it usually spends on upgrades. */
  firstUpgrades: number;
}
export const AI_STYLES: AIStyle[] = [
  { bunker: 5, elite: 3, howitzer: 3, nuke: 1, firstBunkers: 2, gunFirst: false, firstUpgrades: 1 }, // all-rounder
  { bunker: 8, elite: 1.5, howitzer: 1.5, nuke: 0.7, firstBunkers: 4, gunFirst: false, firstUpgrades: 1 }, // expander
  { bunker: 3.5, elite: 4, howitzer: 6, nuke: 0.7, firstBunkers: 2, gunFirst: true, firstUpgrades: 0.6 }, // gunner
  { bunker: 4, elite: 5, howitzer: 1.5, nuke: 2.5, firstBunkers: 2, gunFirst: false, firstUpgrades: 1 }, // elite army and nukes
];

export const AI_SPEND = {
  goalSeconds: 300, // longest time to save for one thing
  patienceMinutes: 3, // a goal this many minutes of income away is half as attractive
  maxHowitzers: 4,
  openingMinutes: 18, // the first plans of its style count until this game minute
  nextHowitzer: 0.7, // how much it wants the supply cache that makes room for one more Howitzer, compared with the Howitzer
  nukeFromBunkers: 3,
  maxBuilders: 2,
};

/** What each upgrade is worth to a computer player: it buys the one with the lowest price times this. */
export const AI_UPGRADES: Record<string, number> = {
  weapons: 1, armor: 1, regen: 1.3, range: 1.8, speed: 2.6, structArmor: 2, structRegen: 2.4, capacity: 6,
  stim: 0.3, combatShield: 0.4, nitro: 0.9, slow: 0.7, turretLife: 9, gunPierce: 0.15, splash: 0.15,
};

/**
 * What a computer player gives up for a nuke. The blast hurts its own side too, and it lands without a warning, so
 * nobody can step out of the way. A soldier in the blast counts this many times as much as an enemy one.
 */
export const AI_NUKE = {
  own: 1.5, // its own, and those of a computer partner
  person: 3, // those of a person on its team
  ahead: 1.5, // seconds: a friend who walks into the blast within this time counts as well
  homeCost: 40, // the price of a whole building of its own or of a computer partner, in Troopers. A person's is never hit
  trouble: 0.5, // with a bunker of its own about to fall, a target worth this share of `nukeMinValue` will do
  /**
   * On a push (AI_PUSH) a builder with a nuke walks `behindFront` behind the front row, and the nuke opens the fight at the bunker: it goes off on defenders
   * worth this share of `nukeMinValue`, no farther than `pushRange` from the bunker. From game minute `pushFrom` on. 0 = never.
   */
  push: 0.6,
  pushFrom: 8,
  pushRange: 35,
  pushArmy: 15, // with fewer soldiers than this the builder stays home
  reach: 60, // a builder sets out for a target this much farther away than he has to be...
  pushReach: 20, // ...and on a push only this much, because he would come late and alone
  behindFront: 4,
  front: [2, 12], // that is the middle of these soldiers, counted from the one closest to the bunker
};

/** When a computer player sends minerals to its partner. */
export const AI_SHARE = {
  every: 8, // seconds between gifts
  maxRescue: 4, // gifts to a partner down to its last bunker, until it builds again
  richLead: 2, // this many bunkers more than the partner: send some now and then
  richEvery: 60,
};

/** How a computer player works with a person on its team: it follows their signals and says what it is up to (src/sim/partner.ts). */
export const AI_PARTNER = {
  /** The level a person's partner plays at, by that of the enemies in a match against computers: one above, so that somebody new has a partner to lean on. */
  level: { easy: 'normal', normal: 'hard', hard: 'hard' } as Record<Difficulty, Difficulty>,
  answerAfter: 0.4, // seconds between a signal and the answer
  stale: 10, // signals older than this are not answered any more
  /** An attack is given up after `attackFor` seconds. A place to defend or look at is reached within `travelFor`, or forgotten. */
  attackFor: 150,
  travelFor: 90,
  /** Once there, the army stays this long, and longer while enemies are around. */
  defendFor: 35,
  lookFor: 12,
  calm: 12,
  /**
   * From there it goes out to enemies once `helpFrom` of them shoot at the partner's soldiers or buildings within `helpRadius`. It comes back when it
   * has seen no more of that for `helpHold` seconds. Enemies at the place itself count `placeFirst` times as much when both need it.
   */
  helpFrom: 2,
  helpRadius: 30,
  helpHold: 4,
  placeFirst: 2,
  /**
   * Enemies who only shoot at the building it stands beside, within `postRadius` of the place, waste their shots. It goes out to them when it is
   * `sally` times as strong, and otherwise lets them come.
   */
  postRadius: 15,
  sally: 1.5,
  /** The army is there once this share of its soldiers is this close. */
  thereShare: 0.5,
  thereRadius: 24,
  /** With fewer soldiers than this it does not attack alone. It joins a partner's attack with any number. */
  minArmy: 10,
  /**
   * Two armies side by side beat two that arrive one after the other. While the partner's army is on the way to the same
   * target, it joins that army first if it is further than `meetGap` away, for up to `meetFor` seconds, unless the
   * partner is already `meetBefore` from the target.
   */
  meetGap: 14,
  meetFor: 30,
  meetBefore: 42,
  /**
   * It goes along without being asked once this many of the partner's soldiers, and this share of them, are on their way
   * to an enemy bunker or fight there. When they leave, it leaves `joinHold` seconds later, unless it is there and winning.
   */
  joinFrom: 8,
  joinShare: 0.4,
  joinHold: 6,
  /** A soldier is on the way to a bunker when it goes this close to it, and closer than to any bunker of its own team. */
  joinRadius: 36,
  /**
   * An attack together is lost once the computer has less than `lostArmy` of the army it came with, and both armies have
   * less than `lostFight` times the enemies' strength within `fightRadius` of the fight. When it has fewer than `minArmy`
   * soldiers' worth there, they need `handful` times that strength. It then saves the rest and comes back with a new
   * army, instead of sending in soldiers one by one.
   */
  lostArmy: 0.7,
  lostFight: 0.6,
  handful: 1.5,
  fightRadius: 40,
  /** On an attack the partner asked for, it only turns back at this share of the strength that normally makes it retreat. */
  loyalty: 0.6,
  /** Asked to pull back, it goes home for this long and starts no attack for that long. */
  pullBack: 6,
  restAfter: 30,
  /** Its own signals: the shortest time between any two, except when it falls back, and between two of a kind. */
  talkGap: 8,
  sayAgain: { look: 60, attack: 75, defend: 60, going: 45, retreat: 30 },
  /** It asks for help when the attackers are worth this many times its own army. */
  helpAt: 0.9,
  /** No announcement for an attack on something this close: the fight is already on. */
  announceFrom: 40,
};

export const AI: Record<Difficulty, AIParams> = {
  easy: { thinkInterval: 2.5, retreatRatio: 0.4, attackFill: 0.5, keepFill: 0.25, attackWave: 18, wavePause: 60, early: { until: 480, attackWave: 40, wavePause: 10 }, upgradeShare: 0.25, nukeFrom: 900, nukeSpread: 600, nukeMinValue: 25,
    crystalGrabbers: 1, useHowitzers: false, useTowers: false, useTurrets: false, buyNukes: false, nukeHome: false, useStim: false, garrisonFrom: 99, maxBunkers: 3, spendDelay: 30, spendSpare: false, saveHurt: 0, focusFire: 0, plansAttacks: false, countLosses: false,
    reactionDelay: 3, graceSeconds: 600, gatherDistance: 40, contestCenter: 3, reachBase: 45, reachPerMinute: 2.5 },
  normal: { thinkInterval: 1.2, retreatRatio: 0.75, attackFill: 0.85, keepFill: 0.5, attackWave: 0, wavePause: 0, early: { until: 0, attackWave: 0, wavePause: 0 }, upgradeShare: 0.45, nukeFrom: 480, nukeSpread: 720, nukeMinValue: 40,
    crystalGrabbers: 2, useHowitzers: true, useTowers: true, useTurrets: true, buyNukes: true, nukeHome: true, useStim: true, garrisonFrom: 1, maxBunkers: 99, spendDelay: 0, spendSpare: true, saveHurt: 0, focusFire: 0, plansAttacks: true, countLosses: true,
    reactionDelay: 1, graceSeconds: 0, gatherDistance: 55, contestCenter: 3, reachBase: 50, reachPerMinute: 3 },
  hard: { thinkInterval: 0.6, retreatRatio: 0.75, attackFill: 0.9, keepFill: 0.5, attackWave: 0, wavePause: 0, early: { until: 0, attackWave: 0, wavePause: 0 }, upgradeShare: 0.45, nukeFrom: 420, nukeSpread: 600, nukeMinValue: 40,
    crystalGrabbers: 3, useHowitzers: true, useTowers: true, useTurrets: true, buyNukes: true, nukeHome: true, useStim: true, garrisonFrom: 0, maxBunkers: 99, spendDelay: 0, spendSpare: true, saveHurt: 0.4, focusFire: 10, plansAttacks: true, countLosses: true,
    reactionDelay: 0, graceSeconds: 0, gatherDistance: 60, contestCenter: 3, reachBase: 55, reachPerMinute: 3.5 },
};

// ---------------- Players ----------------

export type Mode = 'teams' | 'ffa';

export interface ModeDef {
  /** Partners per team. Players are numbered team by team: 0 and 1 are the first pair, 2 and 3 the next. */
  teamSize: number;
  /** Player colors and names. Partners get two shades of one hue, closer to each other than to any enemy, so a glance tells the teams apart. */
  colors: string[];
  names: string[];
  /** The same for the color-blind friendly setting. How they were picked: docs/design/settings.md. */
  safeColors: string[];
  safeNames: string[];
}

/** 2v2v2v2 is the original's lobby default; free for all is its 1v1v1v1. There is one team per corner in both. */
export const MODES: Record<Mode, ModeDef> = {
  teams: {
    teamSize: 2,
    colors: ['#38b6ff', '#85e6ff', '#ff4a5a', '#f07ac0', '#ffc53d', '#ee9a14', '#4cff9a', '#76c640'],
    names: ['You', 'Aqua', 'Crimson', 'Rose', 'Amber', 'Copper', 'Jade', 'Fern'],
    safeColors: ['#2e86ff', '#8482ca', '#f28365', '#c37a08', '#ffff7b', '#ffd70b', '#14fcff', '#58d8ed'],
    safeNames: ['You', 'Violet', 'Coral', 'Copper', 'Lemon', 'Gold', 'Aqua', 'Sky'],
  },
  ffa: {
    teamSize: 1,
    colors: ['#38b6ff', '#ff4a5a', '#ffc53d', '#4cff9a'],
    names: ['You', 'Crimson', 'Amber', 'Jade'],
    safeColors: ['#2e86ff', '#d9730d', '#ffe838', '#14f0ff'],
    safeNames: ['You', 'Copper', 'Lemon', 'Aqua'],
  },
};

/** Minerals can be handed to a partner in steps of `step`, from `opensAt` game seconds on. */
export const TRADE = { step: 250, opensAt: 480 };

/** Signals partners give each other on the map, like StarCraft II's pings. Distances are world units, times game seconds. */
export const SIGNAL = {
  burst: 4, // at most this many from one player...
  per: 8, // ...in this long
  snap: TILE / 2, // a signal this close to a building's wall is about that building
  foe: 4, // a click this close to an enemy soldier means attack
  keep: 60, // the match remembers a signal this long
};

export const MAX_PLAYERS = 8;

export const LIMITS = {
  maxUnits: 4200, // 8 players at the 500 supply limit, with room for builders
  maxProjectiles: 4000,
};

// ---------------- Performance test ----------------
/** The fixed heavy scene of src/perf/stress.ts. Changing it makes old measurements incomparable. */
export const STRESS = {
  units: 800,
  /** Unit types in the order they join, repeated. One in twenty is a Howitzer. */
  mix: [0, 1, 2, 3, 0, 1, 2, 0, 1, 3, 0, 1, 2, 3, 0, 1, 2, 0, 1, 4],
  /** Distance of each army's front row from the center at the start, and of the soldiers that replace the dead. */
  startDistance: 6,
  refillDistance: 9,
  refillPerTick: 3,
  /** Extra buildings of the bottom left player as type, tile column, tile row. The other corners get the same, turned. */
  buildings: [[0, 2, 6], [0, 1, 5], [0, 3, 7], [1, 0, 5], [1, 2, 7], [2, 0, 4], [3, 1, 6], [4, 2, 5]] as Array<[StructType, number, number]>,
  /** Health of every second bunker, low enough to burn. */
  burning: 0.2,
  /** Ticks between nukes on the center. */
  nukeEvery: 300,
};

// ---------------- Help for new players ----------------

/** When the in-match tips appear (src/ui/tips.ts). Seconds are real ones for how long a tip shows, game ones otherwise. */
export const TIPS = {
  gap: 2.5, // real seconds without a tip before a first step, and after one that was followed, because the next step comes next...
  pause: 40, // ...and after one that was only read. So a new player hears the most important things first, and the rest in later matches
  /** One that nobody follows goes this many real seconds after it was read... */
  rest: 3,
  again: 120, // ...and may come a second time in the match from this many later on
  /** How long reading takes: real seconds until somebody in a match looks at it, and letters they read in a second then. */
  noticed: 3,
  letters: 12,
  goalAt: 6, // the reminder where the enemies are
  partnerAt: 25,
  menuAt: 40, // where the settings and the sound are, when nothing else needs saying
  rallyAt: 100,
  /** Suggest saving for a bunker after this many upgrade levels, or later anyway. */
  saveAfterLevels: 3,
  saveAt: 240,
  /** ...and at once with this many minerals and one bunker, before they are gone again: most first get so many from an enemy bunker that fell. */
  saveFrom: 400,
  someAt: 150, // how to lead only some of the soldiers
  siteUntil: 0.5, // points at an enemy bunker that is being built until it is this far: it has little health before that
  mended: { hurt: 0.75, by: 0.25 }, // an enemy bunker that the army had brought down to `hurt` of its health and that has `by` more when they see it again
  worn: 0.7, // says how to repair a bunker of the player's that has less than this share of its health
  levelsPerBunker: 10, // from the second bunker on, says to go on upgrading below this many levels for each of them
  /** Advise to wait for more soldiers while the army is smaller than this share of the supply limit. */
  gatherBelow: 0.6,
  /** An army is at a building once this many of its soldiers are this close. */
  atRadius: 36,
  atLeast: 8,
  gatherUntil: 80, // later the explanations of lost fights say it better
  /** When the first full army is about to leave: say that a corner holds, and where to fight instead. */
  planAt: 70,
  planUntil: 240,
  nearlyFull: 0.9, // tips about a full army go away below this share of the supply limit
  /** An enemy crowd worth a nuke: this many visible soldiers this close together, not before `nukeFrom`. */
  nukeFrom: 60,
  nukeCrowd: 18,
  nukeRadius: 5 * U,
  /** While this many of the player's soldiers fight others, only what helps them comes up. The rest waits, a report on a lost fight at most `report` real seconds. */
  battle: 10,
  report: 20,
  hoverDelay: 0.6, // real seconds the mouse rests before a floor tile or a unit explains itself
  cardRead: 1.5, // a card that stays this long counts as read
  /** An explanation that was read this many times is known, whether the player follows it or not: it does not come back until somebody asks for the tips again. */
  reads: 3,
  tries: 2, // a tip that stops being true before anybody could read it comes back this often in a match, and then lets it be
  symbolRadius: 7, // how close to the middle of a tile the mouse has to be, in world units
  pingEvery: 1.2, // real seconds between two flashes on the minimap...
  pingLater: 3, // ...and once the tip was read. Its words say that something flashes, so it does as long as they are there
  /** Warn about building where this many enemies are this close. */
  dangerRadius: 32,
  dangerUnits: 5,
  /** Remind to select again once this many soldiers of the army are not in the selection. */
  leftBehind: 12,
};

/**
 * "10 of them fight like 13 of your Troopers" (src/ui/strength.ts). A soldier that is twice as strong, in damage times
 * health, is worth 2 ** `power` others: 0.5 if everybody can always shoot (Lanchester's square law), 1 if there is only
 * room for a few at a time (his linear law). Fights are in between: npx tsx tools/duel.ts --only strength
 */
export const STRENGTH = { power: 0.65 };

/** How a lost fight is explained (src/ui/coach.ts). Game seconds and world units. */
export const COACH = {
  radius: 36, // a shot that hits this close to the middle of a fight is part of it...
  follow: 0.02, // ...and moves the middle this much toward itself
  calmSeconds: 3, // a fight is over after this long without a shot...
  fightSeconds: 40, // ...or explained while it goes on
  minLosses: 10,
  minShare: 0.4, // only when at least this share of the player's soldiers in the fight died
  fairTrade: 0.7, // no comment on a fight that went at least this well: kills per loss. Even armies often end up there
  goodTrade: 1.4, // ...and this is a fight that was won, even when the whole army is gone
  /** A cause is named when it alone makes the losses this uneven. Even armies differ by 1.2 on average, by chance. */
  clear: 1.25,
  nukeShare: 0.35, // a nuke that killed this share of the lost soldiers is the reason
  snowball: 0.9, // soldiers that are worth twice as many end up with 2 ** this times as many shooting, from equal armies
  better: 12, // ...and stronger soldiers only when 10 of them fight like at least this many
  otherTeam: 0.25, // this share of the shooting, and a second team was in the fight
  bunkerRadius: 22,
  gathered: 0.4, // when never more than this share of the player's soldiers was there at once, they came one after another
  fullShare: 0.8, // soldiers at the fight, against the supply limit: more than this counts as a full army
  quietSeconds: 75, // after an explanation there is none for this long, about the time an army takes to come back
  sayTimes: 2, // the same cause is named this often in a match at most
  stuckAfter: 2, // this many armies gone without an enemy bunker falling, and the tips suggest a different plan
  wipeShare: 0.7, // an army that lost this much is gone, also when it took as many enemies with it
  fewUpgrades: 5,
};

// ---------------- Match history ----------------

/** What the game remembers about the player's matches (src/profile). */
export const HISTORY = {
  sampleEvery: 5, // game seconds between two counts of every army, for the graph of a match...
  maxSamples: 120, // ...until there are this many. Then every second one goes and the gap doubles
  shapePoints: 24, // the player's army in the match list is drawn with this many points
  minSeconds: 60, // a match left before this game time was a wrong click and is not saved
  keep: 1000, // matches
  keepDetails: 100, // the newest matches also keep their graph and scoreboard, about 10 KB each
};

/**
 * How much a milestone on the profile takes (src/profile/milestones.ts). Whoever has reached one keeps it when these change.
 * How often whole matches reach the ones for a single match: tools/rewards.ts and docs/design/player-profile.md.
 */
export const MILESTONES = {
  // in one match
  army: 100, // soldiers at one time
  nukeKills: 50, // with one nuke
  kills: 3000,
  buildings: 30,
  fastMinutes: 30, // a win on Normal or Hard before this time on the match clock
  // over all matches
  streak: 3,
  allBuildings: 100,
  // two steps each
  matches: [25, 100],
  wins: [10, 50],
  allKills: [25_000, 100_000],
};

// ---------------- Collection ----------------

/** How skins and profile pictures are earned (src/collection). They only change looks. Times are real, not game, minutes. */
export const COLLECTION = {
  pointsPerMinute: 10,
  maxMinutes: 45, // a longer match does not pay more
  minMinutes: 2, // a shorter one pays nothing
  win: 100, // on top of the time
  tutorial: 100, // once, for finishing it: exactly the first level, so a new player opens a crate right away
  levels: [100, 150, 200, 250, 300], // points from each level to the next; the last one repeats. Every level gives a crate
  choices: 3, // items in a crate, of which the player takes one
  firstCrate: ['trooper', 'raider', 'brute'] as const, // it has one skin for each of these, because they come first in a match
  legendaryEvery: 5, // the crate of every fifth level has a legendary item in it
  backgrounds: 0.5, // share of the crates that have a background in third place, where the others have a second skin
  /** How likely an item is to be in a crate, next to the others. */
  chance: { common: 6, rare: 3, legendary: 1 },
};

// ---------------- Tutorial ----------------
// The guided first match (src/tutorial). Positions are world units on the 8x8 tile map (25 units per tile);
// the human always starts on tile (1, 7), bottom left.

export const TUTORIAL = {
  startTroopers: 8, // the human starts with a small squad so step 1 has something to select
  moveSpot: [52, 165] as const, // suggested move target, next to the build zone so it gets explored
  squadSpawn: [76, 142] as const, // the enemy squad for the attack-move lesson walks in from here
  squadSize: 5,
  crystalSpot: [37.5, 112.5] as const, // a blue crystal for the camera lesson: off screen, so the player has to look for it
  lookDistance: 6, // how far the player has to move the camera themselves in that lesson, in world units
  goalSeconds: 10, // the opening "this is the goal" card moves on by itself after this
  buildSpot: [62.5, 162.5] as const, // suggested bunker spot: a second-ring tile near home. The one above home is kept free for a Howitzer
  enemyBunker: [87.5, 137.5] as const, // the training bunker (a tile center) destroyed in the last step
  enemyBunkerHp: 6000, // low so the final push is quick
  defenders: 9, // Troopers guarding the training bunker in the last step
  squadTries: 3, // a squad that dies before its lesson is learned comes back this often
  partnerSpawn: [22, 150] as const, // the partner's squad stands here, beside the partner's bunker, until it is called...
  partnerMeet: [58, 134] as const, // ...and waits here for the last push
  lookHint: 8, // seconds until the camera lesson points at the arrow
  lockedSeconds: 4, // the note that the training bunker is still locked stays this long...
  lockedNotes: 2, // ...and comes this often in the whole tutorial
  callHint: 9, // seconds without a signal until the lesson about it names another way
  partnerSquad: 14,
  partnerWait: 25, // the partner attacks by itself if the player takes longer than this
  /** The enemy squad for the nuke lesson stands on the first of these with nothing of the player's in the blast. The first is far from the army too. */
  nukeSpots: [[88, 165], [113, 163], [88, 187], [63, 137]] as ReadonlyArray<readonly [number, number]>,
  nukeSquad: 12,
  buildSpeed: 6, // training buildings go up this many times faster
  minZoom: 9, // the camera zooms out this far at most to show the army and the next target together
  successPause: 1.3, // seconds the "done" state shows before the next step
};

// ---------------- Mouse, keys and camera ----------------
// Real seconds and screen pixels. Guide: docs/design/controls.md.

export const CONTROLS = {
  doubleTap: 0.35, // seconds between two presses of a group's key that also show where the group is
  stepOn: 1.5, // seconds between two presses of the center key that go on to the next place
  /** Who was hit in the last `seconds` is under fire, and counts `weight` times when the camera looks for a group. */
  fire: { seconds: 2, weight: 10 },
  facing: 0.5, // a look at a group that fights goes this share of the way on to whom it shoots at, so that both sides are in view
  dragStart: 6, // how far the mouse moves before a click becomes a box
  /**
   * How far beside a soldier a click still means that soldier: world units, or pixels when the camera is far away.
   * `exact` is for A and a click, where the ground next to an enemy is the usual target. `building` is in world units.
   */
  reach: { near: { units: 0.4, px: 7 }, exact: { units: 0.1, px: 3 }, building: 0.5 },
  lookOn: 12, // world units: when the soldier you look at falls, the look moves on to the next of its kind this close
  /**
   * Zoom is pixels per world unit. `start` and `max` are for a window `window` pixels high and grow with it, up to
   * `grow` times. `step` is one notch of the wheel, `keys` how many notches a second a held key gives, and `glide` how
   * softly it gets there (seconds for two thirds of the way).
   */
  zoom: { start: 14, min: 5, max: 32, window: 720, grow: 2.2, step: 1.15, keys: 9, glide: 0.055 },
  pan: 0.7, // widths of the window per second, so every screen crosses the board equally fast
  /**
   * How close to the window's edge the mouse scrolls. A mouse that leaves through an edge cannot be followed, so the
   * camera rolls on for `coast` seconds and slows down over the last `fade`.
   */
  edge: { window: 14, fullscreen: 3, coast: 0.8, fade: 0.4 },
  /**
   * Where a match starts to look: at the player's corner, the same view for both partners. That much ground shows beyond
   * the board at the side and at the top. Below, the board runs on behind the console instead. The first bunker is always
   * at least `clear` inside the view.
   */
  first: { side: 6, top: 2, bottom: -3, clear: 8 },
  beyond: 0.2, // share of the view that may lie beyond the edge of the board
  askAfter: 60, // seconds on the match clock. From then on, leaving a match or starting over asks first
};

// ---------------- Online: rating, queue, fair play ----------------
// Used by src/match, which runs on the match server and in tests. Design: docs/design/matchmaking.md.
// Times are real seconds, not game seconds.

export const RATING = {
  start: { mu: 25, sigma: 25 / 3 },
  beta: 25 / 6, // how much luck a single match holds
  drift: 0.1, // doubt added back every match
  minShrink: 0.0001,
  aiSigma: 1, // computers are well known
  ai: { easy: 14.5, normal: 25, hard: 38.5 } as Record<Difficulty, number>, // from tools/ai-levels.ts, good to about 6
};

export const QUEUE = {
  mode: 'teams' as Mode, // one queue for everybody: splitting a small crowd over modes empties both
  maxWait: 20, // after this long computers take the empty seats and the match starts. 45 found only a little more company (tools/queue-sim.ts)
  window: { start: 3, end: 8 }, // allowed rating gap in a match, growing over the wait
  joinWindow: 300, // people can take over a computer's seat in a running match for this long after it starts
  newGames: 5, // a player this fresh only meets other new players and those rated no higher than a beginner
  gentleGames: 2, // with someone this fresh in the match, enemy computers are Easy
  partnerGap: 1, // seating: how much uneven partners count...
  teamGap: 0.5, // ...next to uneven teams
  alone: 100, // ...and next to leaving someone with a computer partner
};

export const FAIR_PLAY = {
  dropGrace: 4, // a lost connection gets this long before the computer takes over
  idleWarn: 90, // no input at all, not even moving the camera: ask "still there?"
  idleOut: 120, // then the computer takes over until any input
  awayLimit: 120, // away for longer than this when the team's match ends counts as leaving
  leavePoints: 2, // added for leaving a match other people were still playing
  finishPoints: 1, // taken off for every finished match
  maxPoints: 6,
  computerPartnerAt: 4, // from this many points, a player gets a computer partner instead of a person
  reportsToQuiet: 3, // reported in this many matches: chat is off...
  quietMatches: 3, // ...for this many finished matches
  maxAvoid: 50, // "not my partner again" remembers this many people
};

export const CHAT = {
  maxLength: 120,
  burst: 4, // this many messages in a row...
  refill: 2.5, // ...then one more every so many seconds
  repeatCost: 2, // the same message again counts this much
  showFor: 9, // seconds a message stays on screen when the box is closed
  history: 40, // messages kept for the open box
};
