var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.ts
import { DurableObject } from "cloudflare:workers";

// ../../src/config.ts
var SIM_HZ = 20;
var DT = 1 / SIM_HZ;
var GAME_SPEED = 1.4;
var MAP = {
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
  flowCell: 2,
  // flow field and pathing grid cell size
  fogCell: 2,
  // fog of war grid cell size
  hashCell: 6,
  // spatial hash cell size for units
  seed: 1337,
  // The original map is an open grid with no chokepoints, so rock obstacles are off by default.
  rocks: false
};
var TILE = MAP.size / MAP.tiles;
var U = TILE / 10;
var UT = {
  Trooper: 0,
  Raider: 1,
  Brute: 2,
  Sniper: 3,
  Howitzer: 4,
  Builder: 5
};
var UNIT_STATS = [
  {
    name: "Trooper",
    plural: "Troopers",
    hp: 200,
    cls: "light",
    damage: 30,
    bonusLight: 0,
    bonusArmored: 0,
    shots: 1,
    range: 4.6 * U,
    speed: 2 * U,
    cooldown: 0.86,
    radius: 0.375 * U,
    bounty: 5,
    supply: 1,
    armor: 0,
    sight: 9 * U,
    projectileSpeed: 110,
    splash: 0,
    blurb: "Steady rifle infantry from outer ring bunkers."
  },
  {
    name: "Raider",
    plural: "Raiders",
    hp: 250,
    cls: "light",
    damage: 14,
    bonusLight: 7,
    bonusArmored: 0,
    shots: 2,
    range: 4.3 * U,
    speed: 2.5 * U,
    cooldown: 1.1,
    radius: 0.375 * U,
    bounty: 10,
    supply: 1,
    armor: 0,
    sight: 9 * U,
    projectileSpeed: 110,
    splash: 0,
    blurb: "Fast. Strong against Troopers and other Raiders. Throws charges at buildings."
  },
  {
    name: "Brute",
    plural: "Brutes",
    hp: 300,
    cls: "armored",
    damage: 50,
    bonusLight: 0,
    bonusArmored: 25,
    shots: 1,
    range: 4.8 * U,
    speed: 1.75 * U,
    cooldown: 1.5,
    radius: 0.5 * U,
    bounty: 10,
    supply: 1,
    armor: 5,
    sight: 10 * U,
    projectileSpeed: 90,
    splash: 0,
    blurb: "Slow and armored. Strong against Brutes and buildings."
  },
  {
    name: "Sniper",
    plural: "Snipers",
    hp: 325,
    cls: "none",
    damage: 50,
    bonusLight: 0,
    bonusArmored: 10,
    shots: 1,
    range: 5.2 * U,
    speed: 2.25 * U,
    cooldown: 1.5,
    radius: 0.375 * U,
    bounty: 15,
    supply: 1,
    armor: 0,
    sight: 11 * U,
    projectileSpeed: 160,
    splash: 0,
    blurb: "The best infantry: longest range and no weakness."
  },
  {
    // Weapons are in SIEGE: a Howitzer always fights in one of its two modes.
    name: "Howitzer",
    plural: "Howitzers",
    hp: 25e3,
    cls: "armored",
    damage: 420,
    bonusLight: 0,
    bonusArmored: 0,
    shots: 1,
    range: 8 * U,
    speed: 2 * U,
    cooldown: 1.25,
    radius: 1.5,
    bounty: 750,
    supply: 0,
    armor: 0,
    sight: 11 * U,
    projectileSpeed: 90,
    splash: 0,
    blurb: "Giant gun built by the Builder. Deployed, it wrecks bunkers from far away."
  },
  {
    name: "Builder",
    plural: "Builders",
    hp: 225,
    cls: "light",
    damage: 0,
    bonusLight: 0,
    bonusArmored: 0,
    shots: 1,
    range: 0,
    speed: 2.8125 * U,
    cooldown: 1,
    radius: 0.375 * U,
    bounty: 35,
    supply: 0,
    armor: 0,
    sight: 8 * U,
    projectileSpeed: 0,
    splash: 0,
    blurb: "Builds, repairs, and calls nukes. Comes back free a few seconds after it dies."
  }
];
var RING_SPAWN = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];
var COMBAT = {
  // Units notice enemies a bit beyond weapon range so short range units close in.
  acquireExtra: 0.5 * U,
  acquireMin: 5 * U,
  acquireEveryTicks: 4,
  // staggered target search frequency
  idleLeash: 12 * U,
  // idle units return to their post after chasing this far
  minDamage: 0.5,
  // a shot never does less than this, however much armor it meets
  separationStrength: 0.45,
  // Brute shots slow, once Concussive rounds is researched
  slowFactor: 0.6,
  slowDuration: 1.8
};
var SIEGE = {
  deployTime: 2.6,
  packTime: 2,
  hullTurnRate: 2.6,
  // radians per second
  minTurnSpeed: 0.12,
  // share of full speed kept while the hull still has to swing around
  turretX: -0.42,
  // turret pivot along the hull axis, world units (matches the model)
  /** Deployed shells hit the moment they are fired, like the original. */
  instantShells: true,
  aimTolerance: 0.05,
  // the gun fires once it points this close to the target, radians
  mobile: { damage: 420, bonusMech: 0, range: 8 * U, minRange: 0, cooldown: 1.25, splash: 0, projectileSpeed: 90, turretRate: 5, muzzle: 2.1, muzzleHeight: 1.6, arc: 0 },
  deployed: { damage: 280, bonusMech: 4220, range: 13 * U, minRange: 4.5 * U, cooldown: 3, splash: 1.25 * U, projectileSpeed: 45, turretRate: 2.5, muzzle: 2.3, muzzleHeight: 3.8, arc: 0.3 },
  /** Splash damage by distance: [share of the splash radius, share of the damage]. */
  falloff: [[0.375, 1], [0.625, 0.5], [1, 0.25]],
  /** Shells are aimed at the ground. This share of the target's movement during the flight is led. */
  lead: 0.6,
  blurb: "Giant gun. Arrives deployed: it cannot move, but wrecks bunkers from far away. Pack it up to drive.",
  /** AI: deploys when a target is inside this share of siege range, and packs up after this long without one. */
  aiDeployRange: 0.92,
  aiIdleSeconds: 5,
  /** AI: on a push, each gun packs up and moves forward for this long, once per cycle. */
  aiAdvanceEvery: 40,
  aiAdvanceSeconds: 9,
  /** AI: in a long match the guns move more and dig in less, so dug-in lines cannot stall it. Minutes, and the final share of the cycle. */
  aiAdvanceMoreFrom: 18,
  aiAdvanceMoreTo: 28,
  aiAdvanceMaxShare: 0.9
};
var STRUCT_STATS = [
  {
    name: "Bunker",
    hp: 5e4,
    size: 3 * U,
    cost: 1e3,
    buildTime: 60,
    armor: 0,
    sight: 10 * U,
    bounty: 500,
    hotkey: "Z",
    blurb: "Makes a free unit every 2 seconds, forever. The tile it stands on decides which. +5 supply. One per tile."
  },
  {
    name: "Supply Depot",
    hp: 2e4,
    size: 2.5 * U,
    cost: 350,
    buildTime: 20,
    armor: 0,
    sight: 10 * U,
    bounty: 150,
    hotkey: "X",
    blurb: "+5 supply. Can be upgraded for 5 more. Needs 2 bunkers."
  },
  {
    name: "Sensor Tower",
    hp: 1e4,
    size: 1 * U,
    cost: 125,
    buildTime: 15,
    armor: 0,
    sight: 12 * U,
    bounty: 50,
    hotkey: "C",
    blurb: "Shows enemy units through fog, two tiles around."
  },
  {
    name: "Shield Tower",
    hp: 1e4,
    size: 2 * U,
    cost: 125,
    buildTime: 15,
    armor: 0,
    sight: 9 * U,
    bounty: 50,
    hotkey: "V",
    blurb: "Every shot at allies near it does 6 less damage."
  },
  {
    name: "Sentry Turret",
    hp: 7e3,
    size: 2 * U,
    cost: 225,
    buildTime: 0,
    armor: 0,
    sight: 9 * U,
    bounty: 100,
    hotkey: "B",
    blurb: "Drops in at once, shoots very fast, and burns out after a minute."
  },
  {
    name: "Howitzer",
    hp: 25e3,
    size: 2 * U,
    cost: 1500,
    buildTime: 90,
    armor: 0,
    sight: 9 * U,
    bounty: 750,
    hotkey: "G",
    blurb: "A giant gun that wrecks bunkers from far away. Needs an elite bunker. One at a time, plus one per upgraded depot."
  }
];
var TURRET = {
  life: 60,
  lifeUpgraded: 180,
  castRange: 7 * U,
  cooldown: 15,
  damage: 50,
  range: 6.5 * U,
  period: 0.25
};
var GARRISON = { capacity: 4, rangeBonus: 1 * U };
var BUILD = {
  structGap: 2,
  // min empty gap between structures, wide enough to walk through
  buildRange: 2.5,
  // builder must be this close to the footprint edge
  /** Seconds one builder needs to repair a building from nothing, and the share of its price that costs. */
  bunkerRepairTime: 100,
  repairCostShare: 0.25,
  autoRepairRadius: 5 * U,
  constructionStartHpFrac: 0.1,
  cancelRefund: 0.75,
  depotNeedsBunkers: 2,
  extraBuilderCost: 3e3,
  // needs an elite bunker
  /** A dead builder comes back free after this long, at the owner's building nearest to where it died. */
  builderRespawn: 5,
  /** A builder that cannot make progress toward an unplaced site for this long gives up and is refunded. */
  stuckGiveUpSeconds: 6
};
var SENSOR = { radius: 22 * U };
var SHIELD = { radius: 10.5 * U, armor: 6 };
var WATCHTOWER = {
  captureRadius: 2.5 * U,
  visionRadius: 22 * U
};
var SIGHT_BLOCK = { half: 9.5 * U, width: 1 * U };
var NUKE = {
  start: 1,
  // everyone starts with one
  cost: 3500,
  castRange: 12 * U,
  // how close the builder has to be
  warning: 0,
  // seconds between the order and the blast; none, like the original (Noah, D32)
  damage: 5e3,
  structDamage: 7500,
  // 15% of a bunker
  radius: 8 * U,
  /** [share of the radius, share of the damage] */
  falloff: [[0.5, 1], [0.75, 0.5], [1, 0.25]]
};
var UPGRADE_EFFECTS = {
  armor: 1,
  weapons: 1,
  range: 0.08 * U,
  regen: 1.6718,
  // hp per second
  speed: 0.1015 * U,
  structArmor: 1,
  structRegen: 35,
  // hp per second
  capacity: 1,
  combatShieldHp: 20,
  nitroSpeed: 0.75 * U,
  splashMult: 1.8,
  gunBonusMech: 1e3
};
var levels = { maxLevel: 30, baseCost: 25, costStep: 25 };
var once = /* @__PURE__ */ __name((cost) => ({ maxLevel: 1, baseCost: cost, costStep: 0 }), "once");
var UPGRADES = [
  { id: "armor", key: "Q", name: "Infantry armor", short: "Armor", ...levels, blurb: "Every shot at your infantry does 1 less damage per level." },
  { id: "weapons", key: "W", name: "Infantry weapons", short: "Weapons", ...levels, blurb: "+1 damage per shot for all infantry, per level." },
  { id: "range", key: "E", name: "Infantry range", short: "Range", ...levels, blurb: "All infantry shoot a little farther per level." },
  { id: "regen", key: "R", name: "Infantry healing", short: "Healing", ...levels, blurb: "All infantry heal 1.7 health per second per level." },
  { id: "speed", key: "T", name: "Infantry speed", short: "Speed", ...levels, maxLevel: 20, blurb: "All infantry move faster per level." },
  { id: "structArmor", key: "A", name: "Building armor", short: "Bldg armor", ...levels, blurb: "Every shot at your buildings and Howitzers does 1 less damage per level." },
  { id: "structRegen", key: "S", name: "Building repair", short: "Bldg repair", ...levels, blurb: "Your buildings repair themselves by 35 health per second per level." },
  { id: "capacity", key: "D", name: "Bunker capacity", short: "Gunners", ...levels, blurb: "One more unit can shoot from inside each bunker, per level." },
  { id: "turretLife", key: "F", name: "Turret batteries", short: "Turret life", ...once(350), blurb: "Sentry turrets last 2 minutes longer." },
  { id: "gunPierce", key: "G", name: "Bunker breaker shells", short: "Breaker", ...once(2e3), needs: [UT.Howitzer], blurb: "Deployed Howitzers deal 1,000 more damage to buildings and Howitzers." },
  { id: "stim", key: "Z", name: "Stim", short: "Stim", ...once(750), needs: [UT.Trooper, UT.Brute], blurb: "New order for Troopers and Brutes: pay 70 health to move and shoot 30% faster for 8 seconds." },
  { id: "combatShield", key: "X", name: "Combat shield", short: "Trooper HP", ...once(300), needs: [UT.Trooper], blurb: "+20 Trooper health." },
  { id: "nitro", key: "C", name: "Nitro packs", short: "Nitro", ...once(250), needs: [UT.Raider], blurb: "Raiders move 30% faster." },
  { id: "slow", key: "V", name: "Concussive rounds", short: "Slow", ...once(200), needs: [UT.Brute], blurb: "Brute shots slow their target." },
  { id: "splash", key: "B", name: "Big shells", short: "Splash", ...once(2e3), needs: [UT.Howitzer], blurb: "Deployed Howitzer blasts are 80% wider." }
];
var AI = {
  easy: {
    thinkInterval: 2.5,
    retreatRatio: 0.4,
    attackArmyMin: 25,
    upgradeShare: 0.25,
    nukeFrom: 900,
    nukeMinValue: 25,
    crystalGrabbers: 1,
    useHowitzers: false,
    useTowers: false,
    buyNukes: false,
    useStim: false,
    reactionDelay: 3,
    graceSeconds: 180,
    gatherDistance: 40,
    contestCenter: 20,
    reachBase: 45,
    reachPerMinute: 2.5
  },
  normal: {
    thinkInterval: 1.2,
    retreatRatio: 0.6,
    attackArmyMin: 35,
    upgradeShare: 0.45,
    nukeFrom: 600,
    nukeMinValue: 20,
    crystalGrabbers: 2,
    useHowitzers: true,
    useTowers: true,
    buyNukes: true,
    useStim: true,
    reactionDelay: 1,
    graceSeconds: 0,
    gatherDistance: 55,
    contestCenter: 3,
    reachBase: 50,
    reachPerMinute: 3
  },
  hard: {
    thinkInterval: 0.6,
    retreatRatio: 0.6,
    attackArmyMin: 38,
    upgradeShare: 0.45,
    nukeFrom: 480,
    nukeMinValue: 18,
    crystalGrabbers: 3,
    useHowitzers: true,
    useTowers: true,
    buyNukes: true,
    useStim: true,
    reactionDelay: 0,
    graceSeconds: 0,
    gatherDistance: 60,
    contestCenter: 3,
    reachBase: 55,
    reachPerMinute: 3.5
  }
};
var MODES = {
  teams: {
    teamSize: 2,
    colors: ["#38b6ff", "#6ff0f0", "#ff4a5a", "#ff8fc0", "#ffc53d", "#ff8a2b", "#4cff9a", "#b4e052"],
    names: ["You", "Aqua", "Crimson", "Rose", "Amber", "Copper", "Jade", "Olive"],
    safeColors: ["#2e86ff", "#8482ca", "#f28365", "#c37a08", "#ffff7b", "#ffd70b", "#14fcff", "#58d8ed"],
    safeNames: ["You", "Violet", "Coral", "Copper", "Lemon", "Gold", "Aqua", "Sky"]
  },
  ffa: {
    teamSize: 1,
    colors: ["#38b6ff", "#ff4a5a", "#ffc53d", "#4cff9a"],
    names: ["You", "Crimson", "Amber", "Jade"],
    safeColors: ["#2e86ff", "#d9730d", "#ffe838", "#14f0ff"],
    safeNames: ["You", "Copper", "Lemon", "Aqua"]
  }
};
var LIMITS = {
  maxUnits: 4200,
  // 8 players at the 500 supply limit, with room for builders
  maxProjectiles: 4e3
};
var TIPS = {
  gap: 2.5,
  // real seconds without a tip between two tips
  goalAt: 6,
  // the reminder where the enemies are
  partnerAt: 25,
  rallyAt: 100,
  /** Suggest saving for a bunker after this many upgrade levels, or later anyway. */
  saveAfterLevels: 5,
  saveAt: 240,
  /** An enemy crowd worth a nuke: this many visible soldiers this close together, not before `nukeFrom`. */
  nukeFrom: 60,
  nukeCrowd: 18,
  nukeRadius: 5 * U,
  hoverDelay: 0.6,
  // real seconds the mouse rests before a floor tile or a unit explains itself
  symbolRadius: 7,
  // how close to the middle of a tile the mouse has to be, in world units
  pingEvery: 1.2,
  // real seconds between two flashes on the minimap...
  pingFor: 9,
  // ...for this long
  /** Warn about building where this many enemies are this close. */
  dangerRadius: 32,
  dangerUnits: 5,
  /** Remind to select again once this many soldiers of the army are not in the selection. */
  leftBehind: 12
};
var RATING = {
  start: { mu: 25, sigma: 25 / 3 },
  beta: 25 / 6,
  // how much luck a single match holds
  drift: 0.1,
  // doubt added back every match
  minShrink: 1e-4,
  aiSigma: 1,
  // computers are well known
  ai: { easy: 21.5, normal: 25, hard: 26 }
  // from tools/ai-levels.ts; Hard is barely stronger so far
};
var FAIR_PLAY = {
  dropGrace: 4,
  // a lost connection gets this long before the computer takes over
  idleWarn: 90,
  // no input at all, not even moving the camera: ask "still there?"
  idleOut: 120,
  // then the computer takes over until any input
  awayLimit: 120,
  // away for longer than this when the team's match ends counts as leaving
  leavePoints: 2,
  // added for leaving a match other people were still playing
  finishPoints: 1,
  // taken off for every finished match
  maxPoints: 6,
  computerPartnerAt: 4
  // from this many points, a player gets a computer partner instead of a person
};
var QUICK_MESSAGES = {
  partner: ["Attack here", "Defend here", "Fall back", "On my way", "I need minerals", "Going for the center", "Thanks!", "Nice!", "Sorry"],
  everyone: ["Good luck, have fun", "Good game"],
  // the first only at the start, the second only once out or at the end
  burst: 3,
  // this many in a row...
  refill: 4,
  // ...then one more every so many seconds
  startWindow: 60
  // seconds in which "Good luck" can be sent
};

// ../../src/net/protocol.ts
var TURN_TICKS = 2;
var MAX_NAME = 16;
var MAX_MESSAGE = 16384;
var LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
var CODE_LENGTH = 6;
function cleanCode(text) {
  const code = text.trim().toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => LETTERS.includes(c)) ? code : "";
}
__name(cleanCode, "cleanCode");
function cleanName(text) {
  return typeof text === "string" ? text.normalize("NFKC").replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim() : "";
}
__name(cleanName, "cleanName");
var isMode = /* @__PURE__ */ __name((v) => typeof v === "string" && Object.hasOwn(MODES, v), "isMode");
var isDifficulty = /* @__PURE__ */ __name((v) => typeof v === "string" && Object.hasOwn(AI, v), "isDifficulty");
var num = /* @__PURE__ */ __name((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e6, "num");
var id = /* @__PURE__ */ __name((v) => Number.isInteger(v) && v >= 0 && v < 1e6, "id");
var ids = /* @__PURE__ */ __name((v) => Array.isArray(v) && v.length <= LIMITS.maxUnits && v.every(id), "ids");
var flag = /* @__PURE__ */ __name((v) => typeof v === "boolean", "flag");
var maybe = /* @__PURE__ */ __name((check) => (v) => v === void 0 || check(v), "maybe");
var upgrade = /* @__PURE__ */ __name((v) => UPGRADES.some((u) => u.id === v), "upgrade");
var ORDERS = {
  give: { to: id, amount: /* @__PURE__ */ __name((v) => id(v) && v > 0, "amount") },
  move: { units: ids, x: num, y: num, attack: flag, queue: maybe(flag) },
  patrol: { units: ids, x: num, y: num, queue: maybe(flag) },
  attack: { units: ids, target: id, isStruct: flag },
  stop: { units: ids, hold: maybe(flag) },
  deploy: { units: ids, on: flag },
  stim: { units: ids },
  garrison: { units: ids, bunker: id },
  unload: { bunkers: ids },
  rally: { x: num, y: num, bunkers: maybe(ids), queue: maybe(flag) },
  build: { builder: id, struct: /* @__PURE__ */ __name((v) => id(v) && v < STRUCT_STATS.length, "struct"), x: num, y: num },
  repair: { builder: id, struct: id },
  autoRepair: { on: flag },
  extraBuilder: { builder: id },
  nuke: { x: num, y: num },
  buyNuke: {},
  upgrade: { id: upgrade },
  autoBuy: { id: upgrade, on: flag },
  structOrder: { struct: id, order: /* @__PURE__ */ __name((v) => ["elite", "retire", "unretire", "depot"].includes(v), "order") },
  cancelStruct: { struct: id },
  selfDestruct: { struct: id }
};
function checkOrder(raw, player) {
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw;
  if (typeof c.t !== "string" || !Object.hasOwn(ORDERS, c.t)) return null;
  const out = { t: c.t, player };
  for (const [key, ok] of Object.entries(ORDERS[c.t])) {
    if (!ok(c[key])) return null;
    if (c[key] !== void 0) out[key] = c[key];
  }
  return out;
}
__name(checkOrder, "checkOrder");

// ../../src/match/fairplay.ts
function seatControl(p, now) {
  if (p.goneSince !== null) return p.quit || now - p.goneSince >= FAIR_PLAY.dropGrace ? "computer" : "person";
  const idle = now - p.lastInput;
  return idle >= FAIR_PLAY.idleOut ? "computer" : idle >= FAIR_PLAY.idleWarn ? "ask-still-there" : "person";
}
__name(seatControl, "seatControl");
var MessageLimit = class {
  static {
    __name(this, "MessageLimit");
  }
  tokens = QUICK_MESSAGES.burst;
  at = -Infinity;
  /** True if the message may go out. */
  send(now) {
    this.tokens = Math.min(QUICK_MESSAGES.burst, this.tokens + (now - this.at) / QUICK_MESSAGES.refill);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
};

// ../room.ts
var TURN_MS = 1e3 * TURN_TICKS / (SIM_HZ * GAME_SPEED);
var T = {
  /** A browser that says nothing for this long during a match counts as gone, even if its connection looks open. */
  silence: 12e3,
  /** The match starts without anybody who is still loading after this long. Computer players cover for them. */
  loading: 25e3,
  /** Somebody who drops out of the lobby keeps the place this long. */
  lobbyGrace: 15e3,
  /** Somebody quick match sent here who never shows up loses the seat after this long. */
  reserved: 3e4,
  /** A match nobody is watching ends after this long. */
  empty: 12e4
};
var BURST = 80;
var PER_SECOND = 25;
var MAX_RESYNCS = 3;
var AI2 = -1;
var Room = class {
  constructor(code, randomSeed = () => Math.floor(Math.random() * 2 ** 31)) {
    this.code = code;
    this.randomSeed = randomSeed;
  }
  code;
  randomSeed;
  static {
    __name(this, "Room");
  }
  people = [];
  byLink = /* @__PURE__ */ new Map();
  nextId = 1;
  phase = "lobby";
  mode = "teams";
  difficulty = "normal";
  host = -1;
  created = false;
  openedAt = -1;
  version = "";
  setup = null;
  log = [];
  /** Everybody may simulate up to this tick. */
  tick = 0;
  /** Orders waiting for the next turn. */
  pending = [];
  /** Real time of tick 0, or -1 while people are still loading. */
  clock = -1;
  beganAt = 0;
  /** The person each seat belongs to, as everybody's `MatchSim.names` has it. */
  seatNames = [];
  /** For every seat, the seat of the person giving its orders, or `AI`. */
  control = [];
  lastPresent = 0;
  /** Tells quick match what happens here. */
  report = /* @__PURE__ */ __name(() => {
  }, "report");
  /** Nobody is here and nobody can come back: the host may forget this room. */
  idle(now) {
    if (this.openedAt < 0) this.openedAt = now;
    if (!this.created) return now - this.openedAt > T.lobbyGrace;
    if (this.people.some((p) => p.link || !p.came && now - p.seen < T.reserved)) return false;
    return now - this.lastPresent > (this.phase === "match" ? T.empty : T.lobbyGrace);
  }
  // ------------------------------------------------------------------ quick match
  /** Starts a match for people who are not here yet. They join with the tokens given to them. */
  open(m, version, now) {
    this.created = true;
    this.version = version;
    this.mode = m.mode;
    this.difficulty = m.difficulty;
    this.lastPresent = now;
    m.seats.forEach((s, seat) => {
      if ("token" in s) this.people.push(this.person(s, seat, now));
    });
    this.host = this.people[0]?.id ?? -1;
    this.start(now, m.seats);
  }
  /** Gives a computer's seat in the running match to somebody new. False when it is no longer free. */
  claim(seat, who, now) {
    if (this.phase !== "match" || this.control[seat] !== AI2 || this.people.some((p) => p.seat === seat)) return false;
    this.people.push(this.person(who, seat, now));
    return true;
  }
  person(who, seat, now) {
    const id2 = this.nextId++;
    return {
      id: id2,
      token: who.token,
      name: cleanName(who.name) || `Player ${id2}`,
      quiet: !!who.quiet,
      seat,
      link: null,
      seen: now,
      ready: false,
      left: false,
      came: false,
      lastInput: now,
      chat: new MessageLimit(),
      away: false,
      sums: /* @__PURE__ */ new Map(),
      resyncs: 0,
      result: null,
      budget: BURST,
      budgetAt: now
    };
  }
  // ------------------------------------------------------------------ connections
  receive(link, text, now) {
    if (text.length > MAX_MESSAGE) return this.drop(link);
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return this.drop(link);
    }
    if (typeof m !== "object" || m === null) return this.drop(link);
    const p = this.byLink.get(link);
    if (!p) {
      if (m.t === "join") this.join(link, m, now);
      return;
    }
    p.budget = Math.min(BURST, p.budget + (now - p.budgetAt) / 1e3 * PER_SECOND);
    p.budgetAt = now;
    p.seen = now;
    if (p.budget < 1) return;
    p.budget--;
    this.handle(p, m, now);
  }
  closed(link, now) {
    const p = this.byLink.get(link);
    this.byLink.delete(link);
    if (!p || p.link !== link) return;
    p.link = null;
    p.seen = now;
    this.lastPresent = now;
    this.sendLobby();
  }
  drop(link) {
    link.close();
  }
  refuse(link, why) {
    link.send(JSON.stringify({ t: "error", why }));
    link.close();
  }
  join(link, m, now) {
    if (typeof m.token !== "string" || m.token.length < 16 || m.token.length > 64) return this.drop(link);
    if (!this.created) {
      if (!m.create || !isMode(m.create.mode) || !isDifficulty(m.create.difficulty)) return this.refuse(link, "missing");
      this.created = true;
      this.version = String(m.v);
      this.mode = m.create.mode;
      this.difficulty = m.create.difficulty;
    }
    if (String(m.v) !== this.version) return this.refuse(link, "version");
    let p = this.people.find((q) => q.token === m.token);
    if (!p && typeof m.before === "string") {
      p = this.people.find((q) => q.token === m.before && !q.link);
      if (p) p.token = m.token;
    }
    if (!p) {
      if (this.phase === "match") return this.refuse(link, "started");
      const seat = this.freeSeat();
      if (seat < 0) return this.refuse(link, "full");
      p = this.person({ token: m.token, name: "" }, seat, now);
      this.people.push(p);
      if (this.host < 0) this.host = p.id;
    }
    if (p.link && p.link !== link) {
      const old = p.link;
      this.byLink.delete(old);
      this.refuse(old, "taken");
    }
    p.link = link;
    p.seen = p.lastInput = now;
    p.left = false;
    p.came = true;
    if (this.phase !== "match") p.name = cleanName(m.name) || p.name;
    this.byLink.set(link, p);
    this.lastPresent = now;
    this.sendLobby();
    if (p.quiet) this.send(p, { t: "quiet" });
    if (this.phase === "match") {
      const have = Number(m.have);
      const to = this.tick;
      if (Number.isInteger(have) && have >= 0 && have <= to) {
        p.ready = false;
        this.send(p, { t: "resume", log: this.log.filter((e) => e.at >= have), to });
      } else this.begin(p);
    }
  }
  freeSeat() {
    const taken = new Set(this.people.map((p) => p.seat));
    const n = MODES[this.mode].colors.length;
    for (let i = 0; i < n; i++) if (!taken.has(i)) return i;
    return -1;
  }
  // ------------------------------------------------------------------ messages
  handle(p, m, now) {
    const lobby = this.phase === "lobby";
    const hosting = p.id === this.host;
    switch (m.t) {
      case "name": {
        const name = cleanName(m.name);
        if (lobby && name) p.name = name;
        return this.sendLobby();
      }
      case "seat":
        if (lobby && Number.isInteger(m.seat) && m.seat >= 0 && m.seat < MODES[this.mode].colors.length && !this.people.some((q) => q.seat === m.seat)) p.seat = m.seat;
        return this.sendLobby();
      case "set":
        if (lobby && hosting) {
          if (isDifficulty(m.difficulty)) this.difficulty = m.difficulty;
          if (isMode(m.mode)) this.setMode(m.mode);
        }
        return this.sendLobby();
      case "start":
        if (lobby && hosting) this.start(now);
        return;
      case "ready":
        p.ready = true;
        return;
      case "cmd": {
        if (this.phase !== "match" || !p.ready) return;
        const claimed = Number(m.c?.player);
        const seat = this.control[claimed] === p.seat ? claimed : p.seat;
        if (this.control[seat] !== p.seat) return;
        const order = checkOrder(m.c, seat);
        if (order) this.pending.push(order);
        return;
      }
      case "ack":
        if (typeof m.idle === "number" && m.idle >= 0) p.lastInput = now - m.idle * 1e3;
        if (this.phase === "match" && Array.isArray(m.sum)) this.checkSum(p, Number(m.sum[0]), Number(m.sum[1]));
        return;
      case "over":
        if (this.phase !== "match") return;
        p.result = checkResult(m.result, this.mode);
        this.checkOver();
        return;
      case "chat": {
        if (m.to !== "team" && m.to !== "all" || typeof m.text !== "string" || !p.chat.send(now / 1e3)) return;
        const text = cleanChat(m.text);
        const size = MODES[this.mode].teamSize;
        const team = /* @__PURE__ */ __name((q) => Math.floor(q.seat / size), "team");
        if (text && !p.quiet) {
          for (const q of this.people) if (m.to === "all" || team(q) === team(p)) this.send(q, { t: "chat", from: p.seat, to: m.to, text });
        }
        return;
      }
      case "again":
        if (this.phase === "over") this.phase = "lobby";
        return this.sendLobby();
      case "leave": {
        const link = p.link;
        p.link = null;
        p.left = true;
        p.seen = now;
        this.lastPresent = now;
        if (link) this.byLink.delete(link);
        if (this.phase !== "match") this.remove(p);
        this.sendLobby();
        link?.close();
      }
    }
  }
  /** Free for all has fewer seats than teams. Whoever does not fit moves to a free one; if there is none, the mode stays. */
  setMode(mode) {
    const n = MODES[mode].colors.length;
    if (this.people.length > n) return;
    this.mode = mode;
    for (const p of this.people) if (p.seat >= n) p.seat = this.freeSeat();
  }
  remove(p) {
    this.people = this.people.filter((q) => q !== p);
    if (this.host === p.id) this.host = (this.people.find((q) => q.link) ?? this.people[0])?.id ?? -1;
  }
  // ------------------------------------------------------------------ the match
  start(now, plan) {
    if (!plan) {
      for (const p of [...this.people]) if (!p.link) this.remove(p);
    }
    const seats = MODES[this.mode].colors.map((_, i) => {
      const s = plan?.[i];
      return { ai: s && "ai" in s ? s.ai : this.difficulty };
    });
    for (const p of this.people) seats[p.seat] = { name: p.name };
    this.setup = { mode: this.mode, difficulty: this.difficulty, seed: this.randomSeed(), seats };
    this.phase = "match";
    this.log = [];
    this.pending = [];
    this.tick = 0;
    this.clock = -1;
    this.beganAt = now;
    this.seatNames = seats.map((s) => "name" in s ? s.name : null);
    this.control = seats.map((s, i) => "ai" in s ? AI2 : i);
    for (const p of this.people) {
      p.ready = false;
      p.left = false;
      p.sums.clear();
      p.resyncs = 0;
      p.result = null;
      p.away = false;
      p.seen = p.lastInput = now;
    }
    this.sendLobby();
    for (const p of this.people) this.begin(p);
  }
  begin(p) {
    p.ready = false;
    p.sums.clear();
    this.send(p, { t: "begin", seat: p.seat, setup: this.setup, log: this.log, to: this.tick });
  }
  /** Runs the clock. Call it about every `TURN_MS`. */
  pulse(now) {
    if (this.phase !== "match") {
      for (const p of [...this.people]) if (!p.link && now - p.seen > T.lobbyGrace) {
        this.remove(p);
        this.sendLobby();
      }
      return;
    }
    for (const p of this.people) {
      if (p.link && now - p.seen > T.silence) {
        const link = p.link;
        this.closed(link, now - T.silence);
        link.close();
      }
    }
    if (this.clock < 0) {
      const waiting = this.people.some((p) => (p.link || !p.came) && !p.ready);
      if (waiting && now - this.beganAt < T.loading) return;
      this.clock = now;
      this.report({ t: "started" });
    }
    this.updateControl(now);
    const perMs = SIM_HZ * GAME_SPEED / 1e3;
    let due = Math.floor((now - this.clock) * perMs);
    if (due - this.tick > 5 * SIM_HZ) {
      this.clock = now - this.tick / perMs;
      due = this.tick + TURN_TICKS;
    }
    due -= due % TURN_TICKS;
    if (due <= this.tick) return;
    const turn = { t: "turn", at: this.tick, to: due };
    if (this.pending.length) {
      turn.o = this.pending;
      this.log.push({ at: this.tick, o: this.pending });
      this.pending = [];
    }
    this.tick = due;
    const text = JSON.stringify(turn);
    for (const p of this.people) p.link?.send(text);
  }
  /**
   * Decides who gives the orders for every seat. A person who is away is covered by their partner, or by a computer
   * when no person is left on the team, and gets the seat back on return.
   */
  updateControl(now) {
    this.people = this.people.filter((p) => p.came || this.control[p.seat] !== AI2 || now - p.seen < T.reserved || this.names(p.seat));
    const here = /* @__PURE__ */ __name((p) => p.link !== null && p.ready && seatControl({ goneSince: null, quit: false, lastInput: p.lastInput / 1e3 }, now / 1e3) !== "computer", "here");
    const gone = /* @__PURE__ */ __name((p) => {
      if (p.link && !p.ready) return this.tick === 0;
      return seatControl({ goneSince: p.link ? null : p.seen / 1e3, quit: p.left, lastInput: p.lastInput / 1e3 }, now / 1e3) === "computer";
    }, "gone");
    const { teamSize } = MODES[this.mode];
    for (const p of this.people) {
      let to = this.control[p.seat];
      if (here(p)) to = p.seat;
      else if (gone(p) || to !== p.seat) {
        const partner = this.people.find((q) => q !== p && Math.floor(q.seat / teamSize) === Math.floor(p.seat / teamSize) && here(q));
        to = partner && this.names(p.seat) ? partner.seat : AI2;
      }
      if (to === this.control[p.seat]) continue;
      const fresh = !this.names(p.seat);
      this.control[p.seat] = to;
      const order = { t: "control", player: p.seat, ai: to !== p.seat };
      if (to !== AI2 && to !== p.seat) order.by = to;
      if (fresh) order.name = this.seatNames[p.seat] = p.name;
      this.pending.push(order);
      const away = to !== p.seat;
      if (fresh) this.report({ t: "claimed", seat: p.seat });
      else if (away !== p.away) this.report(away ? { t: "left", seat: p.seat, quit: p.left } : { t: "returned", seat: p.seat });
      p.away = away;
    }
  }
  /** Whether a person has already played this seat in this match. */
  names(seat) {
    return this.seatNames[seat] !== null;
  }
  /**
   * Compares fingerprints of the same tick. Browsers that disagree show different matches, so whoever is in the
   * minority gets the whole match again.
   */
  checkSum(p, tick, sum) {
    if (!Number.isInteger(tick) || !Number.isInteger(sum) || tick > this.tick) return;
    p.sums.set(tick, sum);
    if (p.sums.size > 30) p.sums.delete(p.sums.keys().next().value);
    const votes = this.people.filter((q) => q.link && q.sums.has(tick));
    if (votes.length < 2) return;
    const count = /* @__PURE__ */ new Map();
    for (const q of votes) count.set(q.sums.get(tick), (count.get(q.sums.get(tick)) ?? 0) + 1);
    if (count.size === 1) return;
    const right = [...count].sort((a, b) => b[1] - a[1])[0][0];
    for (const q of votes) {
      if (q.sums.get(tick) === right) continue;
      console.warn(`${this.code}: player ${q.id} drifted apart at tick ${tick}`);
      q.sums.clear();
      if (q.resyncs++ < MAX_RESYNCS) {
        q.ready = false;
        this.begin(q);
      }
    }
  }
  /** The match is over once most of the people still here have seen it end. */
  checkOver() {
    const here = this.people.filter((p) => p.link);
    const done = here.filter((p) => p.result);
    if (done.length * 2 < here.length || !done.length) return;
    this.phase = "over";
    this.report({ t: "ended", result: majority(done.map((p) => p.result)), here: here.map((p) => p.seat) });
    for (const p of [...this.people]) if (!p.link) this.remove(p);
    this.sendLobby();
  }
  // ------------------------------------------------------------------ sending
  send(p, m) {
    p.link?.send(JSON.stringify(m));
  }
  sendLobby() {
    const lobby = {
      code: this.code,
      phase: this.phase,
      mode: this.mode,
      difficulty: this.difficulty,
      host: this.host,
      players: this.people.map((p) => ({ id: p.id, name: p.name, seat: p.seat, online: p.link !== null }))
    };
    for (const p of this.people) this.send(p, { t: "lobby", you: p.id, lobby });
  }
};
function checkResult(raw, mode) {
  const r = raw;
  const ok = /* @__PURE__ */ __name((list, n2) => Array.isArray(list) && list.length === n2 && list.every((v) => v === null || Number.isInteger(v) && v >= 0 && v < 1e6), "ok");
  const n = MODES[mode].colors.length;
  return r && ok(r.places, n / MODES[mode].teamSize) && ok(r.outAt, n) ? { places: r.places, outAt: r.outAt } : { places: [], outAt: [] };
}
__name(checkResult, "checkResult");
function majority(results) {
  const votes = /* @__PURE__ */ new Map();
  for (const r of results) votes.set(JSON.stringify(r), (votes.get(JSON.stringify(r)) ?? 0) + 1);
  for (const [key, n] of votes) if (n * 2 > results.length) {
    const r = JSON.parse(key);
    return r.places.length ? r : null;
  }
  return null;
}
__name(majority, "majority");
function cleanChat(text) {
  return text.replace(/[\p{C}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}
__name(cleanChat, "cleanChat");

// worker.ts
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/match") return new Response("Zone Control match server\n");
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    if (!allowed(request.headers.get("Origin"), env)) return new Response("Not from here", { status: 403 });
    const code = cleanCode(url.searchParams.get("code") ?? "");
    if (!code) return new Response("No such match", { status: 400 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  }
};
function allowed(origin, env) {
  if (!origin) return false;
  return env.ALLOWED_ORIGINS.split(" ").includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
__name(allowed, "allowed");
var MatchRoom = class extends DurableObject {
  static {
    __name(this, "MatchRoom");
  }
  room = null;
  timer;
  async fetch(request) {
    const code = cleanCode(new URL(request.url).searchParams.get("code") ?? "");
    const room = this.room ??= new Room(code);
    const { 0: client, 1: socket } = new WebSocketPair();
    socket.accept();
    const link = {
      send: /* @__PURE__ */ __name((text) => {
        try {
          socket.send(text);
        } catch {
        }
      }, "send"),
      close: /* @__PURE__ */ __name(() => socket.close(), "close")
    };
    let gone = false;
    const bye = /* @__PURE__ */ __name(() => {
      if (!gone) room.closed(link, Date.now());
      gone = true;
    }, "bye");
    socket.addEventListener("message", (e) => typeof e.data === "string" ? room.receive(link, e.data, Date.now()) : socket.close());
    socket.addEventListener("close", () => {
      socket.close();
      bye();
    });
    socket.addEventListener("error", bye);
    this.timer ??= setInterval(() => this.pulse(), TURN_MS / 2);
    return new Response(null, { status: 101, webSocket: client });
  }
  pulse() {
    const now = Date.now();
    this.room?.pulse(now);
    if (this.room && !this.room.idle(now)) return;
    clearInterval(this.timer ?? null);
    this.timer = void 0;
    this.room = null;
  }
};

// ../../../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-X3uoa1/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-X3uoa1/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  MatchRoom,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
