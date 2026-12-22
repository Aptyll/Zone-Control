// All gameplay stats, costs, and timers live here.
// Distances are world units (map is 200 x 200). Times are seconds.

export const SIM_HZ = 30;
export const DT = 1 / SIM_HZ;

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
  flowCell: 2, // flow field and pathing grid cell size
  fogCell: 2, // fog of war grid cell size
  hashCell: 6, // spatial hash cell size for units
  seed: 1337,
  // The original map is an open grid with no chokepoints, so rock obstacles are off by default.
  rocks: false,
};

/** Side length of one tile in world units. */
export const TILE = MAP.size / MAP.tiles;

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

export interface UnitStats {
  name: string;
  plural: string;
  hp: number;
  damage: number;
  range: number;
  speed: number;
  cooldown: number; // seconds between attacks
  spawnInterval: number; // bunker spawn timer (0 = not spawned by bunkers)
  radius: number;
  bounty: number;
  supply: number;
  armor: number;
  sight: number;
  projectileSpeed: number;
  splash: number; // splash radius (0 = single target)
  weaponPerLevel: number; // damage added per weapon upgrade level
  armorPerLevel: number;
  value: number; // rough combat value used by the AI
  blurb: string;
}

export const UNIT_STATS: UnitStats[] = [
  {
    name: 'Trooper', plural: 'Troopers', hp: 50, damage: 6, range: 5, speed: 3, cooldown: 0.6,
    spawnInterval: 2, radius: 0.55, bounty: 2, supply: 1, armor: 0, sight: 10,
    projectileSpeed: 55, splash: 0, weaponPerLevel: 1, armorPerLevel: 1, value: 1,
    blurb: 'Cheap rifle infantry from outer ring bunkers.',
  },
  {
    name: 'Raider', plural: 'Raiders', hp: 60, damage: 8, range: 4, speed: 5, cooldown: 0.75,
    spawnInterval: 3, radius: 0.55, bounty: 3, supply: 1, armor: 0, sight: 11,
    projectileSpeed: 55, splash: 0, weaponPerLevel: 1, armorPerLevel: 1, value: 1.5,
    blurb: 'Fast skirmisher. Strong against Troopers.',
  },
  {
    name: 'Brute', plural: 'Brutes', hp: 125, damage: 12, range: 6, speed: 3, cooldown: 1.0,
    spawnInterval: 4, radius: 0.75, bounty: 5, supply: 1, armor: 1, sight: 10,
    projectileSpeed: 45, splash: 0, weaponPerLevel: 2, armorPerLevel: 1, value: 2.5,
    blurb: 'Armored. Slows targets. Strong against Raiders.',
  },
  {
    name: 'Sniper', plural: 'Snipers', hp: 100, damage: 25, range: 9, speed: 3, cooldown: 1.5,
    spawnInterval: 5, radius: 0.6, bounty: 8, supply: 1, armor: 0, sight: 12,
    projectileSpeed: 90, splash: 0, weaponPerLevel: 3, armorPerLevel: 1, value: 4,
    blurb: 'Long range. Strong against Brutes.',
  },
  {
    name: 'Howitzer', plural: 'Howitzers', hp: 200, damage: 40, range: 12, speed: 2, cooldown: 2.4,
    spawnInterval: 0, radius: 1.1, bounty: 15, supply: 4, armor: 1, sight: 13,
    projectileSpeed: 32, splash: 2.5, weaponPerLevel: 4, armorPerLevel: 1, value: 7,
    blurb: 'Built by the Builder. Long range splash damage.',
  },
  {
    name: 'Builder', plural: 'Builders', hp: 120, damage: 0, range: 0, speed: 4, cooldown: 1,
    spawnInterval: 0, radius: 0.7, bounty: 35, supply: 0, armor: 0, sight: 10,
    projectileSpeed: 0, splash: 0, weaponPerLevel: 0, armorPerLevel: 0, value: 0,
    blurb: 'Builds structures, repairs, and calls nukes.',
  },
];

// Which unit each ring's bunkers spawn (index = ring).
export const RING_SPAWN: UnitType[] = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];

// Counter chain: COUNTER[attacker][defender] damage multiplier.
export const COUNTER_MULT = 1.5;
export const COUNTERS: Array<[UnitType, UnitType]> = [
  [UT.Sniper, UT.Brute],
  [UT.Brute, UT.Raider],
  [UT.Raider, UT.Trooper],
];

export const COMBAT = {
  // Units notice enemies a bit beyond weapon range so short range units close in.
  acquireExtra: 3,
  acquireMin: 8,
  acquireEveryTicks: 5, // staggered target search frequency
  idleLeash: 14, // idle units return to their post after chasing this far
  minDamage: 0.5,
  // Armor upgrades and shield auras reduce damage by percentage so cheap units never deal zero:
  // damage taken = max(minDamage, raw - baseArmor) / (1 + armorScale * (armorLevels + auraArmor))
  armorScale: 0.1,
  // Unit weapons deal this share of damage to structures. Not in the spec: a 5,000 hp bunker otherwise falls to an
  // early blob in seconds and matches end in under 5 minutes (D27). The original bunker had 50,000 hp.
  structureDamageMult: 0.1,
  structureTargetBias: true, // units prefer units over structures
  separationStrength: 0.45,
  slowFactor: 0.6, // speed multiplier while slowed
  slowFactorUpgraded: 0.4,
  slowDuration: 1.5,
};

/**
 * Siege mode for the Howitzer. Only active in worlds created with `siege: true`, which the game does
 * under `?art=forge`; the default match keeps the plain Howitzer in UNIT_STATS untouched (D31).
 * Mobile: a light direct-fire gun. Deployed: cannot move, slow long-range arcing shells with a dead zone.
 * Upgrades add the same bonus to both modes as they add to the plain Howitzer.
 */
export const SIEGE = {
  deployTime: 2.6,
  packTime: 2.0,
  radius: 1.5, // collision radius of the larger siege model
  speed: 2.4,
  hullTurnRate: 2.6, // radians per second
  minTurnSpeed: 0.12, // share of full speed kept while the hull still has to swing around
  turretX: -0.42, // turret pivot along the hull axis, world units (matches the model)
  aimTolerance: 0.05, // the gun fires once it points this close to the target, radians
  mobile: { damage: 18, range: 8, minRange: 0, cooldown: 1.5, splash: 1.2, projectileSpeed: 34, turretRate: 3.4, muzzle: 2.1, muzzleHeight: 1.6, arc: 0 },
  deployed: { damage: 55, range: 16, minRange: 4, cooldown: 3.2, splash: 2.8, projectileSpeed: 13, turretRate: 1.5, muzzle: 2.3, muzzleHeight: 3.8, arc: 0.3 },
  /** Shells are aimed at the ground. This share of the target's movement during the flight is led. */
  lead: 0.6,
  blurb: 'Built by the Builder. Press D to deploy: it stops moving and shells targets twice as far away.',
  /** AI: deploys when a target is inside this share of siege range, and packs up after this long without one. */
  aiDeployRange: 0.92,
  aiIdleSeconds: 5,
  /** AI: on a push, each gun packs up and moves forward for this long, once per cycle. */
  aiAdvanceEvery: 40,
  aiAdvanceSeconds: 9,
  /** AI: in a long match the guns move more and dig in less, so dug-in lines cannot stall it. Minutes, and the final share of the cycle. */
  aiAdvanceMoreFrom: 18,
  aiAdvanceMoreTo: 28,
  aiAdvanceMaxShare: 0.9,
};

export const ST = {
  Bunker: 0,
  Depot: 1,
  Sensor: 2,
  Shield: 3,
} as const;
export type StructType = (typeof ST)[keyof typeof ST];

export interface StructStats {
  name: string;
  hp: number;
  size: number; // square footprint edge length
  cost: number;
  buildTime: number;
  armor: number;
  sight: number;
  bounty: number;
  hotkey: string;
  blurb: string;
}

export const STRUCT_STATS: StructStats[] = [
  { name: 'Bunker', hp: 5000, size: 6, cost: 300, buildTime: 20, armor: 2, sight: 12, bounty: 150, hotkey: 'B',
    blurb: 'Spawns free units forever. The ring it stands in decides the unit type.' },
  { name: 'Supply Depot', hp: 800, size: 4, cost: 100, buildTime: 10, armor: 1, sight: 7, bounty: 40, hotkey: 'V',
    blurb: '+10 supply cap.' },
  { name: 'Sensor Tower', hp: 600, size: 3, cost: 150, buildTime: 12, armor: 1, sight: 9, bounty: 50, hotkey: 'C',
    blurb: 'Reveals enemy units through fog in a large radius.' },
  { name: 'Shield Tower', hp: 1000, size: 3, cost: 150, buildTime: 12, armor: 1, sight: 9, bounty: 50, hotkey: 'X',
    blurb: 'Gives nearby allies extra armor. Great for defense.' },
];

export const BUILD = {
  bunkerCostStep: 50, // bunker cost rises this much per bunker owned
  bunkerSpacing: 14, // min distance between bunker centers (any owner)
  structGap: 1, // min empty gap between structures
  buildRange: 2.5, // builder must be this close to the footprint edge
  repairRate: 15, // hp per second
  autoRepairRadius: 8,
  constructionStartHpFrac: 0.1,
  howitzerCost: 200,
  howitzerTime: 8,
  builderCost: 100,
  builderTime: 8,
  // If a player has bunkers but no builder, a free replacement walks out of a bunker after this delay.
  replacementBuilderDelay: 60,
  /** A builder that cannot make progress toward an unplaced site for this long gives up and is refunded. */
  stuckGiveUpSeconds: 6,
};

export const SUPPLY = {
  base: 50,
  perBunker: 5,
  perDepot: 10,
  max: 200,
};

export const SENSOR = { radius: 45 };
export const SHIELD = { radius: 12, armor: 2 };

export const WATCHTOWER = {
  captureRadius: 6,
  visionRadius: 45,
};

export const NUKE = {
  cooldown: 90,
  firstReady: 180, // nobody can nuke before 3:00, so a single early nuke cannot end a match
  // Share of nuke damage dealt to structures: 15%, the original mod's ratio (D4, decided by Noah 2026-11-28).
  structureMult: 0.15,
  warning: 3,
  damage: 7500,
  radius: 14,
};

export const CRYSTALS = [
  // kind 0 blue, 1 red, 2 purple
  { name: 'Blue crystal', value: 50, respawn: 40, color: '#4fc3ff' },
  { name: 'Red crystal', value: 100, respawn: 60, color: '#ff5470' },
  { name: 'Purple crystal', value: 250, respawn: 100, color: '#c06bff' },
];
export const CRYSTAL_PICKUP_RADIUS = 1.6;

export const START = {
  minerals: 0,
  // Player 0's starting bunker tile (column, row), next to its upgrade bay in the bottom-left
  // corner. Other players get this tile rotated a quarter turn clockwise each, so every start
  // is the same distance from both neighbours.
  tile: [1, 7] as [number, number],
};

// ---------------- Upgrades ----------------

export type UpgradeKind = 'weapon' | 'armor' | 'bunkerHp' | 'research';
export interface UpgradeDef {
  id: string;
  key: string; // keyboard key in the upgrades menu
  kind: UpgradeKind;
  unit?: UnitType;
  name: string;
  maxLevel: number;
  baseCost: number;
  costStep: number; // cost increase per level
  blurb: string;
}

const unitNames = UNIT_STATS.map((u) => u.name);
export const UPGRADES: UpgradeDef[] = [
  ...(['Q', 'W', 'E', 'R', 'T'] as const).map((key, i) => ({
    id: `w${i}`, key, kind: 'weapon' as const, unit: i as UnitType, name: `${unitNames[i]} weapons`,
    maxLevel: 10, baseCost: [60, 80, 100, 130, 150][i], costStep: [30, 40, 50, 60, 70][i],
    blurb: `+${UNIT_STATS[i].weaponPerLevel} ${unitNames[i]} damage per level.`,
  })),
  ...(['A', 'S', 'D', 'F', 'G'] as const).map((key, i) => ({
    id: `a${i}`, key, kind: 'armor' as const, unit: i as UnitType, name: `${unitNames[i]} armor`,
    maxLevel: 10, baseCost: [60, 80, 100, 130, 150][i], costStep: [30, 40, 50, 60, 70][i],
    blurb: `+${UNIT_STATS[i].armorPerLevel} ${unitNames[i]} armor per level.`,
  })),
  { id: 'bunkerHp', key: 'Z', kind: 'bunkerHp', name: 'Bunker plating', maxLevel: 10, baseCost: 150, costStep: 75,
    blurb: '+500 max health for all bunkers per level.' },
  { id: 'stim', key: 'X', kind: 'research', name: 'Stim', maxLevel: 1, baseCost: 250, costStep: 0,
    blurb: 'Troopers and Brutes attack 50% faster.' },
  { id: 'combatShield', key: 'C', kind: 'research', name: 'Combat shield', maxLevel: 1, baseCost: 150, costStep: 0,
    blurb: '+20 Trooper health.' },
  { id: 'nitro', key: 'V', kind: 'research', name: 'Nitro packs', maxLevel: 1, baseCost: 150, costStep: 0,
    blurb: 'Raiders move 30% faster.' },
  { id: 'slow', key: 'B', kind: 'research', name: 'Concussive rounds', maxLevel: 1, baseCost: 200, costStep: 0,
    blurb: 'Brute slow becomes much stronger.' },
  { id: 'siegeRange', key: 'N', kind: 'research', name: 'Long barrels', maxLevel: 1, baseCost: 250, costStep: 0,
    blurb: '+3 Howitzer range.' },
  { id: 'splash', key: 'M', kind: 'research', name: 'Shaped charges', maxLevel: 1, baseCost: 250, costStep: 0,
    blurb: '+1.5 Howitzer splash radius.' },
];

export const UPGRADE_EFFECTS = {
  bunkerHpPerLevel: 500,
  stimAttackSpeed: 1.5,
  combatShieldHp: 20,
  nitroSpeed: 1.3,
  siegeRangeBonus: 3,
  splashBonus: 1.5,
};

export function upgradeCost(def: UpgradeDef, level: number): number {
  return def.baseCost + def.costStep * level;
}

// ---------------- AI ----------------

export type Difficulty = 'easy' | 'normal' | 'hard';
export interface AIParams {
  thinkInterval: number; // seconds between decisions
  retreatRatio: number; // retreat when local army value < ratio * enemy value
  attackArmyMin: number; // minimum army size before pushing out
  saveRatio: number; // keep this fraction of the next bunker cost when buying upgrades
  nukeMinValue: number; // minimum enemy value in a clump to nuke
  crystalGrabbers: number;
  useHowitzers: boolean;
  useTowers: boolean;
  reactionDelay: number; // seconds of hesitation before reacting to threats
  graceSeconds: number; // no attacks on the human before this time (D9)
  expandSupplyGate: number; // no new bunkers below this much supply used (D23)
  gatherDistance: number; // how far toward the center the army waits before attacking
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
};

export const AI: Record<Difficulty, AIParams> = {
  easy: { thinkInterval: 2.5, retreatRatio: 0.4, attackArmyMin: 20, saveRatio: 0.4, nukeMinValue: 40,
    crystalGrabbers: 1, useHowitzers: false, useTowers: false, reactionDelay: 3, graceSeconds: 90, expandSupplyGate: 40, gatherDistance: 40, reachBase: 100, reachPerMinute: 8 },
  normal: { thinkInterval: 1.2, retreatRatio: 0.6, attackArmyMin: 30, saveRatio: 1, nukeMinValue: 22,
    crystalGrabbers: 3, useHowitzers: true, useTowers: true, reactionDelay: 1, graceSeconds: 0, expandSupplyGate: 40, gatherDistance: 55, reachBase: 90, reachPerMinute: 8 },
  hard: { thinkInterval: 0.6, retreatRatio: 0.6, attackArmyMin: 35, saveRatio: 1, nukeMinValue: 16,
    crystalGrabbers: 4, useHowitzers: true, useTowers: true, reactionDelay: 0, graceSeconds: 0, expandSupplyGate: 30, gatherDistance: 60, reachBase: 90, reachPerMinute: 9 },
};

// ---------------- Players ----------------

export const PLAYER_COLORS = ['#38b6ff', '#ff4a5a', '#ffc53d', '#4cff9a'];
export const PLAYER_NAMES = ['You', 'Crimson', 'Amber', 'Jade'];
export const MAX_PLAYERS = 4;

export const LIMITS = {
  maxUnits: 1400,
  maxProjectiles: 3000,
};

// ---------------- Tutorial ----------------
// The guided first match (src/tutorial). Positions are world units on the 8x8 tile map (25 units per tile);
// the human always starts on tile (1, 7), bottom left.

export const TUTORIAL = {
  startTroopers: 8, // the human starts with a small squad so step 1 has something to select
  moveSpot: [52, 165] as const, // suggested move target, next to the build zone so it gets explored
  squadSpawn: [76, 142] as const, // the enemy squad for the attack-move lesson walks in from here
  squadSize: 5,
  crystalSpot: [32, 142] as const, // a blue crystal placed for the crystal lesson
  buildSpot: [37.5, 162.5] as const, // suggested bunker spot: center of the second-ring tile above home
  enemyBunker: [87.5, 137.5] as const, // the training bunker (a tile center) destroyed in the last step
  enemyBunkerHp: 400, // low so the final push is quick (units deal COMBAT.structureDamageMult to buildings)
  defenders: 4, // Troopers guarding the training bunker in the last step
  nukeDelay: 1.5, // seconds into the nuke step before the training nuke launches
  nukeWarning: 6, // seconds of warning for the training nuke (real nukes give NUKE.warning)
  nukeOffset: 5, // aim this far off the army center so moving away can save most units
  successPause: 1.3, // seconds the "done" state shows before the next step
};
