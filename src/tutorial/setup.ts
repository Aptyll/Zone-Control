import { MAP, NUKE, ST, TUTORIAL, UT } from '../config';
import { Order, type Structure } from '../sim/entities';
import type { World } from '../sim/world';

/** The scripted training opponent. Players 2 and 3 are removed in the tutorial. */
export const ENEMY = 1;

/** Ids and handles the tutorial keeps across steps. */
export interface TutorialWorld {
  human: number;
  homeBunker: number;
  enemyBunker: number;
}

/**
 * Turns a fresh 4-player world into the tutorial layout: the human in their usual corner with a small squad,
 * one passive training opponent with a bunker a short walk away, and nobody else. No AI runs.
 */
export function setupTutorialWorld(w: World, human = 0): TutorialWorld {
  for (const p of w.players) p.isAI = false;
  // Clear every other player's base and units without events, so the match starts quiet.
  for (const s of w.structures) if (s.owner !== human) s.alive = false;
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && u.owner !== human) w.killUnit(u, -1);
  }
  for (const p of w.players) {
    if (p.id === human || p.id === ENEMY) continue;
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

  const home = w.structures.find((s) => s.alive && s.owner === human && s.type === ST.Bunker)!;
  const dx = Math.sign(MAP.size / 2 - home.x);
  const dy = Math.sign(MAP.size / 2 - home.y);
  for (let i = 0; i < TUTORIAL.startTroopers; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    w.spawnUnit(human, UT.Trooper, home.x + dx * (home.half + 3 + row * 1.4), home.y + dy * (home.half + 1 + col * 1.4));
  }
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

/** Spawns the enemy squad and sends it, attack-moving, at the human army (or base). */
export function spawnSquad(w: World, tw: TutorialWorld): void {
  const [sx, sy] = TUTORIAL.squadSpawn;
  const ids: number[] = [];
  for (let i = 0; i < TUTORIAL.squadSize; i++) {
    const u = w.spawnUnit(ENEMY, UT.Trooper, sx + (i % 3) * 1.3, sy + Math.floor(i / 3) * 1.3);
    if (u) ids.push(u.id);
  }
  const target = centroid(w, tw.human) ?? w.structById(tw.homeBunker)!;
  w.issue({ t: 'move', player: ENEMY, units: ids, x: target.x, y: target.y, attack: true });
}

export function spawnDefenders(w: World, tw: TutorialWorld): void {
  const b = w.structById(tw.enemyBunker);
  if (!b || !b.alive) return;
  const ax = Math.sign(MAP.size / 2 - b.x) * -1; // the side facing the human corner
  const ay = Math.sign(MAP.size / 2 - b.y) * -1;
  for (let i = 0; i < TUTORIAL.defenders; i++) {
    w.spawnUnit(ENEMY, UT.Trooper, b.x + ax * (b.half + 2) + (i % 2) * 1.4, b.y + ay * (b.half + 2) - Math.floor(i / 2) * 1.4);
  }
}

/** Puts a blue crystal at the tutorial spot. Returns its id. */
export function placeCrystal(w: World, human = 0): number {
  const [x, y] = TUTORIAL.crystalSpot;
  // crystals hide in the fog, and an empty circle teaches nothing
  w.fog.reveals.push({ player: human, x, y, radius: 10 });
  return (w.crystals.find((c) => c.x === x && c.y === y) ?? w.addCrystal(0, x, y)).id;
}

/** A tight enemy squad that just stands there, in plain sight: the target of the nuke lesson. */
export function spawnNukeSquad(w: World, tw: TutorialWorld): void {
  const [sx, sy] = TUTORIAL.nukeSpot;
  const ids: number[] = [];
  for (let i = 0; i < TUTORIAL.nukeSquad; i++) {
    const u = w.spawnUnit(ENEMY, UT.Trooper, sx + ((i % 4) - 1.5) * 2.2, sy + (Math.floor(i / 4) - 1) * 2.2);
    if (u) ids.push(u.id);
  }
  w.issue({ t: 'stop', player: ENEMY, units: ids, hold: true });
  w.fog.reveals.push({ player: tw.human, x: sx, y: sy, radius: NUKE.radius });
}

export function builderBusy(w: World, player: number): boolean {
  return w.units.some((u) => u.alive && u.owner === player && u.type === UT.Builder && u.order === Order.Build);
}
