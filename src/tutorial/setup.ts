import { MAP, NUKE, ST, TUTORIAL, UNIT_STATS, UT } from '../config';
import { Order, type Structure } from '../sim/entities';
import type { World } from '../sim/world';

/** Seats in the 2v2v2v2 layout: the player is 0, the partner shares the corner. Everybody else is removed. */
export const PARTNER = 1;
/** The scripted training opponent. */
export const ENEMY = 2;

/** Ids and handles the tutorial keeps across steps. */
export interface TutorialWorld {
  human: number;
  homeBunker: number;
  enemyBunker: number;
}

/**
 * Turns a fresh team match into the tutorial layout: the human in their usual corner with a small squad, a quiet
 * partner next door, one passive training opponent with a bunker a short walk away, and nobody else. No AI runs.
 */
export function setupTutorialWorld(w: World, human = 0): TutorialWorld {
  for (const p of w.players) p.isAI = false;
  // Clear every other player's base and units without events, so the match starts quiet.
  for (const s of w.structures) {
    if (s.owner === PARTNER) s.makesUnits = false; // the partner's soldiers come in for the last step
    else if (s.owner !== human) s.alive = false;
  }
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && u.owner !== human) w.killUnit(u, -1);
  }
  for (const p of w.players) {
    if (p.id === human || p.id === PARTNER || p.id === ENEMY) continue;
    p.alive = false;
    p.eliminatedTick = 0;
  }
  w.structVersion++;

  const [ex, ey] = TUTORIAL.enemyBunker;
  const eb = w.addStructure(ENEMY, ST.Bunker, ex, ey, true);
  eb.makesUnits = false; // the tutorial scripts every enemy unit
  // Show where the training bunker is from the start (drawn as a remembered building under fog), so the last
  // step points at a bunker the player can see instead of an empty circle.
  w.fog.known[human].add(eb.id);
  w.fog.reveals.push({ player: human, x: ex, y: ey, radius: eb.half + 8 });

  const home = w.structures.find((s) => s.alive && s.owner === human && s.type === ST.Bunker)!;
  const dx = Math.sign(MAP.size / 2 - home.x);
  const dy = Math.sign(MAP.size / 2 - home.y);
  for (let i = 0; i < TUTORIAL.startTroopers; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    w.spawnUnit(human, UT.Trooper, home.x + dx * (home.half + 3 + row * 1.4), home.y + dy * (home.half + 1 + col * 1.4));
  }
  w.players[human].nukes = 0; // it comes with its own lesson
  w.recountPlayers();
  w.events.length = 0;
  return { human, homeBunker: home.id, enemyBunker: eb.id };
}

// ---------------------------------------------------------------- queries

export function centroid(w: World, owner: number, combatOnly = true): { x: number; y: number; n: number } | null {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (!u.alive || u.owner !== owner || (combatOnly && u.type === UT.Builder)) continue;
    sx += u.x;
    sy += u.y;
    n++;
  }
  return n ? { x: sx / n, y: sy / n, n } : null;
}

export function countCombat(w: World, owner: number): number {
  let n = 0;
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && u.owner === owner && u.type !== UT.Builder) n++;
  }
  return n;
}

export function firstUnit(w: World, owner: number, type: number): { x: number; y: number } | null {
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && u.owner === owner && u.type === type) return u;
  }
  return null;
}

export function bunkersOf(w: World, owner: number): Structure[] {
  return w.structures.filter((s) => s.alive && s.owner === owner && s.type === ST.Bunker);
}

/** True once the human has a second bunker placed or a builder walking to place one. */
export function newBunkerOrdered(w: World, human: number, homeBunker: number): { x: number; y: number } | null {
  const placed = bunkersOf(w, human).find((s) => s.id !== homeBunker);
  if (placed) return placed;
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && u.owner === human && u.type === UT.Builder && u.buildType === ST.Bunker && u.buildSite < 0 && u.task > 0) {
      return { x: u.anchorX, y: u.anchorY };
    }
  }
  return null;
}

// ---------------------------------------------------------------- scripted actions

/** Adds minerals so the player has at least `amount`. Returns how many were added. */
export function topUpMinerals(w: World, player: number, amount: number): number {
  const p = w.players[player];
  const add = Math.max(0, Math.ceil(amount - p.minerals));
  if (add > 0) w.addMinerals(player, add);
  return add;
}

/**
 * The first enemies come out of the dark and stop where an army in the green circle can just see them: too far away to
 * shoot, so there is time to read what to do.
 */
export function spawnSquad(w: World, tw: TutorialWorld): void {
  const [sx, sy] = TUTORIAL.squadSpawn;
  for (let i = 0; i < TUTORIAL.squadSize; i++) w.spawnUnit(ENEMY, UT.Trooper, sx + (i % 3) * 1.3, sy + Math.floor(i / 3) * 1.3);
  const [mx, my] = TUTORIAL.moveSpot;
  const part = UNIT_STATS[UT.Trooper].sight / Math.hypot(sx - mx, sy - my);
  const [x, y] = [mx + (sx - mx) * part, my + (sy - my) * part];
  w.issue({ t: 'move', player: ENEMY, units: enemies(w).map((u) => u.id), x, y, attack: false });
  w.fog.reveals.push({ player: tw.human, x, y, radius: 10 });
}

/** Once the player has given the order to attack they come closer, shooting at everything on the way to the player's army (or base). */
export function sendSquad(w: World, tw: TutorialWorld): void {
  const { x, y } = centroid(w, tw.human) ?? w.structById(tw.homeBunker)!;
  w.issue({ t: 'move', player: ENEMY, units: enemies(w).map((u) => u.id), x, y, attack: true });
}

/** Whoever skips the fight has won it: nobody runs into the Builder later. */
export function endSquad(w: World): void {
  for (const u of enemies(w)) w.killUnit(u, -1);
}

const enemies = (w: World) => w.units.filter((u) => u.alive && u.owner === ENEMY && u.type !== UT.Builder);

export function spawnDefenders(w: World, tw: TutorialWorld): void {
  const b = w.structById(tw.enemyBunker);
  if (!b || !b.alive) return;
  const ax = Math.sign(MAP.size / 2 - b.x) * -1; // the side facing the human corner
  const ay = Math.sign(MAP.size / 2 - b.y) * -1;
  for (let i = 0; i < TUTORIAL.defenders; i++) {
    w.spawnUnit(ENEMY, UT.Trooper, b.x + ax * (b.half + 2) + (i % 2) * 1.4, b.y + ay * (b.half + 2) - Math.floor(i / 2) * 1.4);
  }
}

/** The partner's squad for the last push. */
export function spawnPartner(w: World): void {
  const [sx, sy] = TUTORIAL.partnerSpawn;
  for (let i = 0; i < TUTORIAL.partnerSquad; i++) w.spawnUnit(PARTNER, UT.Trooper, sx + (i % 5) * 1.5, sy + Math.floor(i / 5) * 1.5);
}

function movePartner(w: World, x: number, y: number): void {
  const units = w.units.filter((u) => u.alive && u.owner === PARTNER && u.type !== UT.Builder).map((u) => u.id);
  w.issue({ t: 'move', player: PARTNER, units, x, y, attack: true });
}

/** The partner's squad comes and waits near the training bunker. After a signal it says so, as a partner in a match does. */
export function bringPartner(w: World, tw: TutorialWorld, answer: boolean): void {
  const b = w.structById(tw.enemyBunker);
  if (b && answer) w.issue({ t: 'signal', player: PARTNER, kind: 'going', x: b.x, y: b.y });
  movePartner(w, ...TUTORIAL.partnerMeet);
}

/** The partner attacks the training bunker, fighting its guards first. */
export function sendPartner(w: World, tw: TutorialWorld): void {
  const b = w.structById(tw.enemyBunker);
  if (b?.alive) movePartner(w, b.x - b.half - 3, b.y);
}

/** Puts a blue crystal at the tutorial spot. Returns its id. */
export function placeCrystal(w: World, human = 0): number {
  const [x, y] = TUTORIAL.crystalSpot;
  // crystals hide in the fog, and an empty circle teaches nothing
  w.fog.reveals.push({ player: human, x, y, radius: 10 });
  return (w.crystals.find((c) => c.x === x && c.y === y) ?? w.addCrystal(0, x, y)).id;
}

/** Where the nuke lesson happens: the first spot whose blast misses everything the player built. */
export function nukeSpot(w: World, human: number): readonly [number, number] {
  const free = ([x, y]: readonly [number, number]) =>
    !w.structures.some((s) => s.alive && w.allied(s.owner, human) && Math.hypot(s.x - x, s.y - y) < NUKE.radius + s.half);
  return TUTORIAL.nukeSpots.find(free) ?? TUTORIAL.nukeSpots[0];
}

/** A tight enemy squad that just stands there, in plain sight: the target of the nuke lesson. */
export function spawnNukeSquad(w: World, tw: TutorialWorld, sx: number, sy: number): void {
  const ids: number[] = [];
  for (let i = 0; i < TUTORIAL.nukeSquad; i++) {
    const u = w.spawnUnit(ENEMY, UT.Trooper, sx + ((i % 4) - 1.5) * 2.2, sy + (Math.floor(i / 4) - 1) * 2.2);
    if (u) ids.push(u.id);
  }
  w.issue({ t: 'stop', player: ENEMY, units: ids, hold: true });
  w.fog.reveals.push({ player: tw.human, x: sx, y: sy, radius: NUKE.radius });
}

export function builderBusy(w: World, player: number): boolean {
  return w.units.some((u) => u.alive && u.owner === player && u.type === UT.Builder && (u.order === Order.Build || u.order === Order.Repair));
}

/** Sends the Builder back to a bunker it left half built, which happens easily with a right-click too many. */
export function finishBunker(w: World, tw: TutorialWorld): void {
  const site = bunkersOf(w, tw.human).find((s) => !s.built);
  if (!site || builderBusy(w, tw.human)) return;
  const builder = w.units.find((u) => u.alive && u.owner === tw.human && u.type === UT.Builder);
  if (builder) w.issue({ t: 'repair', player: tw.human, builder: builder.id, struct: site.id });
}
