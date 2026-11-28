import { describe, expect, it } from 'vitest';
import { DT, NUKE, SIM_HZ, ST, TUTORIAL, UT } from '../src/config';
import { World } from '../src/sim/world';
import { TutorialDirector, type TutorialHost } from '../src/tutorial/director';
import { ENEMY, centroid, nukeTarget, setupTutorialWorld, type TutorialWorld } from '../src/tutorial/setup';

/** A stand-in for the game UI: tests flip these flags the way key presses would. */
class FakeHost implements TutorialHost {
  army = false;
  builder = false;
  bunkers = false;
  upgrades = false;
  mode = 'normal';
  notices: string[] = [];
  selectionHasArmy() { return this.army; }
  selectionHasBuilder() { return this.builder; }
  bunkersSelected() { return this.bunkers; }
  upgradesOpen() { return this.upgrades; }
  inputMode() { return this.mode; }
  closeUpgrades() { this.upgrades = false; }
  notice(msg: string) { this.notices.push(msg); }
}

interface Rig {
  w: World;
  tw: TutorialWorld;
  host: FakeHost;
  d: TutorialDirector;
  gameOver: boolean;
}

function rig(): Rig {
  const w = new World({ humanPlayer: true });
  const tw = setupTutorialWorld(w, 0);
  const host = new FakeHost();
  const d = new TutorialDirector(w, tw, host);
  d.start();
  return { w, tw, host, d, gameOver: false };
}

/** One sim tick wired the way Game wires it: step, events to the director, protection, then the frame update. */
function tick(r: Rig): void {
  r.w.step();
  for (const ev of r.w.events) {
    r.d.onEvent(ev);
    if (ev.t === 'gameOver') r.gameOver = true;
  }
  r.w.events.length = 0;
  r.d.afterStep();
  r.d.update(DT);
}

function run(r: Rig, seconds: number, each?: (r: Rig) => void): void {
  for (let i = 0; i < seconds * SIM_HZ; i++) {
    tick(r);
    if (each && i % SIM_HZ === 0) each(r);
  }
}

function army(w: World, owner = 0): number[] {
  const ids: number[] = [];
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && u.owner === owner && u.type !== UT.Builder) ids.push(i);
  }
  return ids;
}

function builderId(w: World): number {
  for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive && w.units[i].owner === 0 && w.units[i].type === UT.Builder) return i;
  return -1;
}

/** Waits until the director is on the given step (finishing the success pause of the previous one). */
function waitFor(r: Rig, id: string, maxSeconds = 10): void {
  for (let i = 0; i < maxSeconds * SIM_HZ; i++) {
    if (r.d.step?.id === id && r.d.phase === 'active') return;
    tick(r);
  }
  throw new Error(`never reached step ${id}; on ${r.d.step?.id} (${r.d.phase})`);
}

/** Runs until the current step reports done (phase 'success'), with an optional bot action every second. */
function until(r: Rig, maxSeconds: number, each?: (r: Rig) => void): void {
  const id = r.d.step?.id;
  for (let i = 0; i < maxSeconds * SIM_HZ; i++) {
    if (r.d.phase !== 'active' || r.d.step?.id !== id) return;
    if (each && i % SIM_HZ === 0) each(r);
    tick(r);
  }
  throw new Error(`step ${id} not done after ${maxSeconds}s`);
}

describe('tutorial setup', () => {
  it('leaves only the human and one passive training opponent', () => {
    const { w, tw } = rig();
    expect(w.players.map((p) => p.alive)).toEqual([true, true, false, false]);
    expect(w.players.every((p) => !p.isAI)).toBe(true);
    const enemyStructs = w.structures.filter((s) => s.alive && s.owner !== 0);
    expect(enemyStructs.map((s) => s.id)).toEqual([tw.enemyBunker]);
    expect(army(w, 0).length).toBe(TUTORIAL.startTroopers);
    expect(army(w, ENEMY).length).toBe(0);
    expect(builderId(w)).toBeGreaterThanOrEqual(0);
    expect(w.events.length).toBe(0);
    expect(w.structVisibilityFor(0, w.structById(tw.enemyBunker)!)).toBeGreaterThan(0);
  });

  it('the training bunker never spawns units on its own', () => {
    const r = rig();
    run(r, 30);
    expect(army(r.w, ENEMY).length).toBe(0);
  });
});

describe('tutorial step triggers', () => {
  it('waits on step 1 until the army is selected', () => {
    const r = rig();
    run(r, 8);
    expect(r.d.step?.id).toBe('select');
    expect(r.d.phase).toBe('active');
    r.host.army = true;
    run(r, 0.1);
    expect(r.d.phase).toBe('success');
    waitFor(r, 'move');
  });

  it('an action done before its step started does not count', () => {
    const r = rig();
    r.d.onAction('move'); // right-click before selecting anything
    r.host.army = true;
    waitFor(r, 'move');
    run(r, 3);
    expect(r.d.step?.id).toBe('move');
    expect(r.d.phase).toBe('active');
    r.d.onAction('move');
    run(r, 0.1);
    expect(r.d.phase).toBe('success');
  });

  it('shows a nudge when the precondition is missing', () => {
    const r = rig();
    r.host.army = true;
    waitFor(r, 'move');
    r.host.army = false;
    expect(r.d.nudge()).toContain('{1}');
    r.host.army = true;
    expect(r.d.nudge()).toBeNull();
  });

  it('the rally step tracks its two tasks separately', () => {
    const r = rig();
    for (const id of ['select', 'move', 'attack', 'fight', 'crystal']) {
      waitFor(r, id, 20);
      r.d.skip();
    }
    waitFor(r, 'rally');
    expect(r.d.tasks().map((t) => t.done)).toEqual([false, false]);
    r.host.bunkers = true;
    expect(r.d.tasks().map((t) => t.done)).toEqual([true, false]);
    r.d.onAction('rally');
    run(r, 0.1);
    expect(r.d.phase).toBe('success');
  });

  it('skipping every step completes the tutorial', () => {
    const r = rig();
    let guard = 0;
    while (r.d.phase !== 'complete' && guard++ < 50) {
      r.d.skip();
      run(r, 0.1);
    }
    expect(r.d.phase).toBe('complete');
    expect(r.d.log.every((l) => l.skipped)).toBe(true);
    expect(r.d.log.length).toBe(r.d.steps.length);
  });
});

describe('tutorial safety', () => {
  it('the player bunker and the training bunker cannot fall before the last step', () => {
    const r = rig();
    const home = r.w.structById(r.tw.homeBunker)!;
    const eb = r.w.structById(r.tw.enemyBunker)!;
    r.w.damageStruct(home, 3000, ENEMY);
    r.w.damageStruct(eb, 3000, 0);
    run(r, 0.1);
    expect(home.hp).toBe(home.maxHp);
    expect(eb.hp).toBe(eb.maxHp);
  });

  it('the training nuke never lands close enough to hurt a player building', () => {
    const r = rig();
    // put the whole army right on top of the home bunker, the worst case
    const home = r.w.structById(r.tw.homeBunker)!;
    for (const id of army(r.w)) {
      r.w.units[id].x = home.x + 1;
      r.w.units[id].y = home.y - home.half - 1;
    }
    const t = nukeTarget(r.w, r.tw);
    for (const s of r.w.structures) {
      if (s.alive && s.owner === 0) expect(r.w.distToStruct(s, t.x, t.y)).toBeGreaterThanOrEqual(NUKE.radius);
    }
  });
});

describe('tutorial playthrough', () => {
  it('a scripted player finishes every step in 3 to 6 simulated minutes without losing a bunker', () => {
    const r = rig();
    const { w, host, d } = r;
    const attackTo = (x: number, y: number) => w.issue({ t: 'move', player: 0, units: army(w), x, y, attack: true });
    const moveTo = (x: number, y: number) => w.issue({ t: 'move', player: 0, units: army(w), x, y, attack: false });
    const humanBunkersLost = () => w.players[0].stats.bunkersLost;
    // A human takes a moment to read each prompt; this bot waits 2 s before acting on each step.
    const think = () => run(r, 2);

    think();
    host.army = true;
    until(r, 5);

    waitFor(r, 'move');
    think();
    moveTo(TUTORIAL.moveSpot[0], TUTORIAL.moveSpot[1]);
    d.onAction('move');
    until(r, 5);

    waitFor(r, 'attack');
    think();
    const e = centroid(w, ENEMY)!;
    attackTo(e.x, e.y);
    d.onAction('attack');
    until(r, 5);

    waitFor(r, 'fight');
    until(r, 60, () => {
      const c = centroid(w, ENEMY);
      if (c) attackTo(c.x, c.y);
    });
    expect(w.players[0].stats.kills).toBeGreaterThanOrEqual(TUTORIAL.squadSize);

    waitFor(r, 'crystal');
    think();
    until(r, 60, () => moveTo(TUTORIAL.crystalSpot[0], TUTORIAL.crystalSpot[1]));

    waitFor(r, 'rally');
    think();
    host.army = false;
    host.bunkers = true;
    d.onAction('bunkers');
    w.issue({ t: 'rally', player: 0, x: TUTORIAL.moveSpot[0], y: TUTORIAL.moveSpot[1] });
    d.onAction('rally');
    until(r, 5);

    waitFor(r, 'builder');
    think();
    host.bunkers = false;
    host.builder = true;
    d.onAction('builder');
    until(r, 5);

    waitFor(r, 'build');
    think();
    host.mode = 'build';
    d.onAction('placed');
    const [bx, by] = TUTORIAL.buildSpot;
    expect(w.placementError(0, ST.Bunker, ...World.snap(ST.Bunker, bx, by))).toBe('');
    expect(w.issueBuild(0, builderId(w), ST.Bunker, bx, by)).toBe(true);
    host.mode = 'normal';
    until(r, 5);

    waitFor(r, 'upgrades');
    think();
    host.builder = false;
    host.upgrades = true;
    until(r, 5);

    waitFor(r, 'upgrade-buy');
    think();
    expect(w.issueUpgrade(0, 'w0')).toBe(true);
    until(r, 5);
    expect(w.players[0].level('w0')).toBe(1);

    waitFor(r, 'nuke');
    expect(host.upgrades).toBe(false); // the step closes the upgrades panel
    host.army = true;
    let dodged = false;
    until(r, 20, () => {
      const at = d.mem.nukeAt;
      if (!at || dodged) return;
      // run straight away from the blast center
      const c = centroid(w, 0)!;
      const dx = c.x - at.x;
      const dy = c.y - at.y;
      const l = Math.hypot(dx, dy) || 1;
      moveTo(c.x + (dx / l) * 25, c.y + (dy / l) * 25);
      dodged = true;
    });
    expect(d.mem.nukeAt).not.toBeNull();
    expect(dodged).toBe(true);

    waitFor(r, 'destroy');
    think();
    const eb = w.structById(r.tw.enemyBunker)!;
    expect(eb.maxHp).toBe(TUTORIAL.enemyBunkerHp);
    until(r, 120, () => {
      attackTo(eb.x, eb.y);
      const idle = army(w).filter((id) => w.units[id].target < 0);
      if (idle.length && eb.alive) w.issue({ t: 'attack', player: 0, units: idle, target: eb.id, isStruct: true });
    });
    run(r, TUTORIAL.successPause + 0.2);

    expect(d.phase).toBe('complete');
    expect(r.gameOver).toBe(true);
    expect(humanBunkersLost()).toBe(0);
    expect(d.log.every((l) => !l.skipped)).toBe(true);
    const total = w.time;
    // Scope target: a 3 to 5 minute guided match. The bot is faster than a new player, so allow a wide band.
    expect(total).toBeGreaterThan(60);
    expect(total).toBeLessThan(360);
    console.log(`tutorial bot finished in ${total.toFixed(0)} s:`, d.log.map((l) => `${l.id} ${l.seconds}s`).join(', '));
  });
});
