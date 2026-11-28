import { MAP, NUKE, SIM_HZ, ST, TUTORIAL, UT } from '../config';
import type { Structure } from '../sim/entities';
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
  eb.spawnTimer = 1e9; // the training bunker never spawns; the tutorial scripts every enemy unit
  // Show where the training bunker is from the start (drawn as a remembered building under fog), so the last
  // step points at a bunker the player can see instead of an empty circle.
  w.fog.known[human].add(eb.id);
  // The opponent needs a living builder to launch the training nuke. Park it on the far outer ring, out of the way.
  w.spawnUnit(ENEMY, UT.Builder, 8, 40);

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

/** Center of the biggest clump of a player's combat units (the army centroid can sit in empty space if it is split). */
export function densestCluster(w: World, owner: number, radius = 7): { x: number; y: number; n: number } | null {
  const ids: number[] = [];
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && u.owner === owner && u.type !== UT.Builder) ids.push(i);
  }
  if (!ids.length) return null;
  const r2 = radius * radius;
  let best: { x: number; y: number; n: number } | null = null;
  for (const a of ids) {
    const ua = w.units[a];
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const b of ids) {
      const ub = w.units[b];
      const dx = ub.x - ua.x;
      const dy = ub.y - ua.y;
      if (dx * dx + dy * dy > r2) continue;
      sx += ub.x;
      sy += ub.y;
      n++;
    }
    if (!best || n > best.n) best = { x: sx / n, y: sy / n, n };
  }
  return best;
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

/** Puts a blue crystal at the tutorial spot (or makes the existing one present again). */
export function placeCrystal(w: World): number {
  const [x, y] = TUTORIAL.crystalSpot;
  let idx = w.crystals.findIndex((c) => c.x === x && c.y === y);
  if (idx < 0) {
    w.crystals.push({ x, y, kind: 0, present: true, respawnAt: 0 });
    idx = w.crystals.length - 1;
  }
  w.crystals[idx].present = true;
  return idx;
}

/**
 * Picks the training nuke's target: a little beyond the army (seen from home), and never close enough to hurt
 * the player's buildings, so the lesson costs units but never a bunker.
 */
export function nukeTarget(w: World, tw: TutorialWorld): { x: number; y: number } {
  const home = w.structById(tw.homeBunker)!;
  const c = densestCluster(w, tw.human) ?? { x: TUTORIAL.moveSpot[0], y: TUTORIAL.moveSpot[1] };
  let dx = c.x - home.x;
  let dy = c.y - home.y;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  let x = c.x + dx * TUTORIAL.nukeOffset;
  let y = c.y + dy * TUTORIAL.nukeOffset;
  const clear = NUKE.radius + 1;
  for (let iter = 0; iter < 20; iter++) {
    let moved = false;
    for (const s of w.structures) {
      if (!s.alive || s.owner !== tw.human) continue;
      const d = w.distToStruct(s, x, y);
      if (d >= clear) continue;
      // push straight away from the building, or along the home->army direction if we sit on top of it
      let px = x - s.x;
      let py = y - s.y;
      const pl = Math.hypot(px, py);
      if (pl < 0.01) {
        px = dx;
        py = dy;
      } else {
        px /= pl;
        py /= pl;
      }
      x += px * (clear - d + 0.5);
      y += py * (clear - d + 0.5);
      moved = true;
    }
    x = Math.min(MAP.size - 2, Math.max(2, x));
    y = Math.min(MAP.size - 2, Math.max(2, y));
    if (!moved) break;
  }
  return { x, y };
}

/** Launches the training nuke with a longer warning than a real one. Returns its target, or null. */
export function launchTrainingNuke(w: World, tw: TutorialWorld): { x: number; y: number } | null {
  if (!firstUnit(w, ENEMY, UT.Builder)) w.spawnUnit(ENEMY, UT.Builder, 8, 40);
  w.players[ENEMY].nukeReadyTick = 0;
  const t = nukeTarget(w, tw);
  if (!w.issueNuke(ENEMY, t.x, t.y)) return null;
  const n = w.nukes[w.nukes.length - 1];
  n.detonateTick = n.launchTick + Math.round(TUTORIAL.nukeWarning * SIM_HZ);
  return { x: n.x, y: n.y };
}
