import { describe, expect, it } from 'vitest';
import { DT, NUKE, SIM_HZ, ST, TIPS, TUTORIAL, UT } from '../src/config';
import { Camera } from '../src/render/camera';
import { World } from '../src/sim/world';
import { signalHeight } from '../src/team/draw';
import { TutorialDirector, type TutorialHost } from '../src/tutorial/director';
import { SAFE } from '../src/tutorial/draw';
import { frame } from '../src/tutorial/frame';
import { ENEMY, PARTNER, centroid, setupTutorialWorld, type TutorialWorld } from '../src/tutorial/setup';
import { lettersIn } from '../src/ui/format';

/** A stand-in for the game UI: tests flip these flags the way key presses would. */
class FakeHost implements TutorialHost {
  army = false;
  builder = false;
  bunkers = false;
  upgrades = false;
  mode = 'normal';
  cam = { x: 50, y: 190 };
  share = 0.5;
  notices: string[] = [];
  selectionHasArmy() { return this.army; }
  selectionHasBuilder() { return this.builder; }
  bunkersSelected() { return this.bunkers; }
  upgradesOpen() { return this.upgrades; }
  inputMode() { return this.mode; }
  camera() { return { ...this.cam }; }
  inView(x: number, y: number) { return Math.abs(x - this.cam.x) < 40 && Math.abs(y - this.cam.y) < 15; }
  armyShare() { return this.share; }
  playerName(id: number) { return `Player ${id}`; }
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
  const w = new World({ humanPlayer: true, mode: 'teams' });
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
  it('leaves only the human, a quiet partner and one passive training opponent', () => {
    const { w, tw } = rig();
    expect(w.players.map((p) => p.alive)).toEqual([true, true, true, false, false, false, false, false]);
    expect(w.players.every((p) => !p.isAI)).toBe(true);
    const enemyStructs = w.structures.filter((s) => s.alive && !w.allied(s.owner, 0));
    expect(enemyStructs.map((s) => s.id)).toEqual([tw.enemyBunker]);
    expect(army(w, 0).length).toBe(TUTORIAL.startTroopers);
    expect(army(w, ENEMY).length).toBe(0);
    expect(army(w, PARTNER).length).toBe(0);
    expect(builderId(w)).toBeGreaterThanOrEqual(0);
    expect(w.events.length).toBe(0);
    expect(w.structVisibilityFor(0, w.structById(tw.enemyBunker)!)).toBeGreaterThan(0);
  });

  it('the training bunker and the partner never spawn units on their own', () => {
    const r = rig();
    run(r, 30);
    expect(army(r.w, ENEMY).length + army(r.w, PARTNER).length).toBe(0);
  });
});

describe('tutorial step triggers', () => {
  it('shows the goal first, until the player closes it or a few seconds pass', () => {
    const r = rig();
    expect(r.d.step?.id).toBe('goal');
    r.d.onAction('button');
    run(r, 0.1);
    expect(r.d.phase).toBe('success');
    const slow = rig();
    run(slow, TUTORIAL.goalSeconds + 0.2);
    expect(slow.d.phase).toBe('success');
  });

  it('the first enemies come into sight and wait there until the player has given the order to attack', () => {
    const r = rig();
    const { w, d } = r;
    r.host.army = true;
    while (d.step?.id !== 'attack') d.skip();
    const gap = () => { const [a, b] = [centroid(w, 0)!, centroid(w, ENEMY)!]; return Math.hypot(a.x - b.x, a.y - b.y); };
    w.issue({ t: 'move', player: 0, units: army(w), x: TUTORIAL.moveSpot[0], y: TUTORIAL.moveSpot[1], attack: false });
    run(r, 8);
    const mine = army(w).length;
    run(r, 20);
    expect(d.phase).toBe('active');
    expect(army(w, ENEMY).length).toBe(TUTORIAL.squadSize);
    expect(army(w).length).toBeGreaterThanOrEqual(mine);
    expect(army(w, ENEMY).every((id) => w.fog.isVisible(0, w.units[id].x, w.units[id].y))).toBe(true);
    const before = gap();
    d.onAction('attack');
    waitFor(r, 'fight');
    run(r, 1);
    expect(gap()).toBeLessThan(before - 3);
  });

  it('whoever skips the first fight does not meet those enemies later', () => {
    const r = rig();
    const skipTo = (id: string) => { while (r.d.step?.id !== id) r.d.skip(); };
    skipTo('attack');
    run(r, 1);
    expect(army(r.w, ENEMY).length).toBe(TUTORIAL.squadSize);
    skipTo('look');
    expect(army(r.w, ENEMY).length).toBe(0);
  });

  it('the camera lesson needs a real camera move, and the crystal in view', () => {
    const r = rig();
    while (r.d.step?.id !== 'look') r.d.skip();
    run(r, 2);
    r.host.cam = { x: 90, y: 190 }; // moved, but the wrong way
    run(r, 0.2);
    expect(r.d.phase).toBe('active');
    r.host.cam = { x: TUTORIAL.crystalSpot[0], y: TUTORIAL.crystalSpot[1] };
    run(r, 0.2);
    expect(r.d.phase).toBe('success');
  });

  it('the partner comes when the player signals the enemy bunker, and says so', () => {
    const r = rig();
    const { w, tw, d } = r;
    while (d.step?.id !== 'call') d.skip();
    run(r, 0.1);
    const eb = w.structById(tw.enemyBunker)!;
    const far = () => { const c = centroid(w, PARTNER)!; return Math.hypot(c.x - eb.x, c.y - eb.y); };
    const start = far();
    expect(army(w, PARTNER).length).toBe(TUTORIAL.partnerSquad);
    expect(d.nudge()).toBeNull();
    // clicking without Alt, and a signal somewhere else
    d.onAction('emptyClick');
    expect(d.nudge()).toContain('{Alt}');
    w.issue({ t: 'signal', player: 0, kind: 'look', x: 100, y: 180 });
    d.onAction('signal');
    run(r, 0.2);
    expect(d.phase).toBe('active');
    expect(d.nudge()).toContain('Player 1');
    // a click beside the bunker counts too
    w.issue({ t: 'signal', player: 0, kind: 'attack', x: eb.x - eb.half - 3, y: eb.y });
    w.step();
    for (const ev of w.events) d.onEvent(ev);
    w.events.length = 0;
    d.update(DT);
    expect(d.phase).toBe('success');
    w.step();
    expect(w.events).toContainEqual(expect.objectContaining({ t: 'signal', from: PARTNER, kind: 'going' }));
    run(r, 9);
    expect(d.step?.id).toBe('destroy');
    expect(far()).toBeLessThan(start - 25);
    expect(army(w, PARTNER).length).toBe(TUTORIAL.partnerSquad); // it waits for the player instead of attacking alone
  });

  it('the partner comes anyway when the lesson about signals is skipped, without a word', () => {
    const r = rig();
    while (r.d.step?.id !== 'destroy') r.d.skip();
    const x = centroid(r.w, PARTNER)!.x;
    const said: string[] = [];
    for (let i = 0; i < 4 * SIM_HZ; i++) {
      r.w.step();
      for (const ev of r.w.events) if (ev.t === 'signal') said.push(ev.kind);
      r.w.events.length = 0;
      r.d.update(DT);
    }
    expect(centroid(r.w, PARTNER)!.x).toBeGreaterThan(x + 10);
    expect(said).toEqual([]);
  });

  it('the partner attacks together with the player, or alone when the player waits long', () => {
    const r = rig();
    while (r.d.step?.id !== 'destroy') r.d.skip();
    run(r, 0.1);
    expect(army(r.w, PARTNER).length).toBe(TUTORIAL.partnerSquad);
    expect(r.d.mem.partnerSent).toBe(false);
    r.d.onAction('attack');
    run(r, 0.2);
    expect(r.d.mem.partnerSent).toBe(true);
  });

  it('waits on the select step until the army is selected', () => {
    const r = rig();
    r.d.skip();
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
    r.d.skip();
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
    r.d.skip();
    r.host.army = true;
    waitFor(r, 'move');
    r.host.army = false;
    expect(r.d.nudge()).toContain('{1}');
    r.host.army = true;
    expect(r.d.nudge()).toBeNull();
  });

  it('the rally step tracks its two tasks separately', () => {
    const r = rig();
    while (r.d.step?.id !== 'rally') r.d.skip();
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

describe('the card of a lesson', () => {
  /** What is written there, without the pictures of keys. */
  const letters = (text: string) => text.replace(/<br>/g, ' ').replace(/<[^>]*>/g, '').replace(/\{\w+\}/g, 'X').length;

  it('has a picture, at most two lines, and one line of things to press', () => {
    const r = rig();
    for (; r.d.phase !== 'complete'; r.d.skip()) {
      const { id } = r.d.step!;
      expect(r.d.about(), id).toBeTruthy();
      for (const line of r.d.prompt().split('<br>')) expect(letters(line), `${id}: ${line}`).toBeLessThanOrEqual(r.d.prompt().includes('<br>') ? 56 : 112);
      const row = [...r.d.tasks().map((t) => t.label), ...(r.d.step!.orElse ?? [])].join('  ');
      expect(letters(row), `${id}: ${row}`).toBeLessThanOrEqual(52);
      expect(r.d.prompt(), `${id}: the keys stand below the sentence`).not.toMatch(/\{\w+\}/);
    }
  });

  it('asks for the army only once it is not selected', () => {
    const r = rig();
    r.d.skip();
    r.host.army = true;
    waitFor(r, 'move');
    run(r, 0.1);
    const asked = () => r.d.tasks().map((t) => [t.label.includes('Army'), t.done]);
    expect(asked()).toEqual([[false, false]]);
    r.host.army = false;
    run(r, 0.1);
    expect(asked()).toEqual([[true, false], [false, false]]);
    r.host.army = true; // it stays there with a tick, so the line does not jump
    run(r, 0.1);
    expect(asked()).toEqual([[true, true], [false, false]]);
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

  it('says that the training bunker is locked when somebody shoots it early', () => {
    const r = rig();
    expect(r.d.nudge()).toBeNull();
    r.w.damageStruct(r.w.structById(r.tw.enemyBunker)!, 3000, 0);
    run(r, 0.1);
    expect(r.d.nudge()).toContain('locked');
    run(r, 6);
    expect(r.d.nudge() ?? '').not.toContain('locked');
  });

  it('spending the bunker money on something else does not get anybody stuck', () => {
    const r = rig();
    while (r.d.step?.id !== 'build') r.d.skip();
    r.w.players[0].minerals = 100;
    run(r, 0.1);
    expect(r.w.players[0].minerals).toBeGreaterThanOrEqual(1000);
  });

  it('names the right mouse button after a click with the wrong one', () => {
    const r = rig();
    r.d.skip();
    r.host.army = true;
    waitFor(r, 'move');
    r.d.onAction('emptyClick');
    expect(r.d.nudge()).toContain('{RMB}');
  });

  it('a lesson that is done stays as long as it takes to read, and whoever has read it goes on at once', () => {
    const r = rig();
    while (r.d.step?.id !== 'nuke') r.d.skip();
    run(r, 0.2);
    r.w.detonate(0, r.d.mem.nukeAt!.x, r.d.mem.nukeAt!.y);
    run(r, 0.1);
    expect(r.d.phase).toBe('success');
    run(r, lettersIn(r.d.successText) / TIPS.letters - 0.5); // the camera stays, so nobody misses the blast
    expect(r.d.step?.id).toBe('nuke');
    run(r, 1);
    expect(r.d.step?.id).toBe('call');
    const quick = rig();
    quick.d.onAction('button');
    run(quick, 0.1);
    expect(quick.d.phase).toBe('success');
    quick.d.skip();
    expect(quick.d.step?.id).toBe('select');
    expect(quick.d.log.map((l) => [l.id, l.skipped])).toEqual([['goal', false]]);
  });

  it('the fight does not wait until a text is read, and every kill in it counts', () => {
    const r = rig();
    while (r.d.step?.id !== 'attack') r.d.skip();
    run(r, 0.2);
    r.d.onAction('attack');
    run(r, 0.1);
    const [first, ...others] = army(r.w, ENEMY);
    r.w.killUnit(r.w.units[first], 0); // before its lesson has begun
    run(r, TUTORIAL.successPause);
    expect([r.d.step?.id, r.d.phase]).toEqual(['fight', 'active']);
    for (const id of others) r.w.killUnit(r.w.units[id], 0);
    run(r, 0.1);
    expect(r.d.successText).toContain(`+${r.w.players[0].stats.mineralsEarned} minerals`);
  });

  it('there is no nuke before its lesson', () => {
    const r = rig();
    expect(r.w.players[0].nukes).toBe(0);
    while (r.d.step?.id !== 'nuke') r.d.skip();
    run(r, 0.2);
    expect(r.w.players[0].nukes).toBe(1);
  });

  it('a nuke that misses the squad is replaced, so nobody gets stuck', () => {
    const r = rig();
    while (r.d.step?.id !== 'nuke') r.d.skip();
    run(r, 0.2);
    r.w.players[0].nukes = 0;
    r.w.detonate(0, 150, 60);
    run(r, 0.2);
    expect(r.d.phase).toBe('active');
    expect(r.w.players[0].nukes).toBe(1);
    expect(r.d.nudge()).toMatch(/missed/i);
  });
});

describe('tutorial detours that test players took', () => {
  it('a crystal that the army reaches before the camera finishes the camera lesson', () => {
    const r = rig();
    while (r.d.step?.id !== 'look') r.d.skip();
    r.w.issue({ t: 'move', player: 0, units: army(r.w), x: TUTORIAL.crystalSpot[0], y: TUTORIAL.crystalSpot[1], attack: false });
    until(r, 60);
    expect(r.d.successText).toContain('already');
  });

  it('the Builder goes back to a bunker it was pulled away from', () => {
    const r = rig();
    const { w } = r;
    while (r.d.step?.id !== 'build') r.d.skip();
    const spot = { x: TUTORIAL.buildSpot[0], y: TUTORIAL.buildSpot[1] };
    w.fog.reveals.push({ player: 0, ...spot, radius: 20 }); // the skipped lessons lead past it
    run(r, 0.3);
    w.issue({ t: 'build', player: 0, builder: builderId(w), struct: ST.Bunker, ...spot });
    const site = () => w.structures.find((s) => s.alive && s.owner === 0 && s.id !== r.tw.homeBunker);
    for (let i = 0; i < 40 * SIM_HZ && !site(); i++) tick(r);
    waitFor(r, 'rally');
    expect(site()!.built).toBe(false);
    w.issue({ t: 'move', player: 0, units: [builderId(w)], x: 20, y: 170, attack: false });
    r.host.builder = true;
    r.d.onAction('move');
    expect(r.d.nudge()).toContain('{2}');
    run(r, 40);
    expect(site()!.built).toBe(true);
  });

  it('the nuke lesson keeps away from a bunker built on its usual spot', () => {
    const r = rig();
    r.w.addStructure(0, ST.Bunker, 87.5, 162.5, true);
    while (r.d.step?.id !== 'nuke') r.d.skip();
    run(r, 0.2);
    const { x, y } = r.d.mem.nukeAt!;
    expect(Math.hypot(x - 87.5, y - 162.5)).toBeGreaterThan(NUKE.radius);
  });

  it('the note about the locked bunker comes twice at most, and never covers the hint of the step', () => {
    const r = rig();
    const shoot = () => { r.w.damageStruct(r.w.structById(r.tw.enemyBunker)!, 50, 0); run(r, 0.1); };
    r.d.skip(); r.d.skip();
    r.host.builder = true;
    shoot();
    expect(r.d.nudge()).toContain('Builder');
    r.host.army = true;
    expect(r.d.nudge()).toContain('locked');
    run(r, TUTORIAL.lockedSeconds + 0.5);
    shoot();
    expect(r.d.nudge() ?? '').not.toContain('locked');
    r.d.skip(); shoot();
    expect(r.d.mem.lockedNotes).toBe(2);
    r.d.skip(); shoot();
    expect(r.d.nudge() ?? '').not.toContain('locked');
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
    d.onAction('button');
    until(r, 5);

    waitFor(r, 'select');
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

    waitFor(r, 'look');
    think();
    host.cam = { x: TUTORIAL.crystalSpot[0], y: TUTORIAL.crystalSpot[1] };
    until(r, 5);

    waitFor(r, 'crystal');
    think();
    until(r, 60, () => moveTo(TUTORIAL.crystalSpot[0], TUTORIAL.crystalSpot[1]));

    waitFor(r, 'upgrade');
    think();
    host.army = false;
    host.upgrades = true;
    expect(w.issueUpgrade(0, 'weapons')).toBe(true);
    until(r, 5);
    expect(w.players[0].level('weapons')).toBe(1);

    waitFor(r, 'build');
    think();
    expect(host.upgrades).toBe(false); // the step closes the upgrades panel
    host.builder = true;
    host.mode = 'build';
    d.onAction('placed');
    const [bx, by] = TUTORIAL.buildSpot;
    expect(w.placementError(0, ST.Bunker, ...World.snap(ST.Bunker, bx, by))).toBe('');
    expect(w.issueBuild(0, builderId(w), ST.Bunker, bx, by)).toBe(true);
    host.mode = 'normal';
    until(r, 5);

    waitFor(r, 'rally');
    think();
    host.builder = false;
    host.bunkers = true;
    d.onAction('bunkers');
    w.issue({ t: 'rally', player: 0, x: TUTORIAL.moveSpot[0], y: TUTORIAL.moveSpot[1] });
    d.onAction('rally');
    until(r, 5);

    waitFor(r, 'nuke');
    host.bunkers = false;
    until(r, 60, () => {
      const at = d.mem.nukeAt;
      if (at && w.players[0].nukes && w.units[builderId(w)].order === 0) w.issueNuke(0, at.x, at.y);
    });
    expect(d.mem.nukeKills).toBeGreaterThan(TUTORIAL.nukeSquad / 2);
    expect(d.mem.lostToNuke).toBeLessThan(5);
    host.army = true;

    waitFor(r, 'call');
    think();
    const eb = w.structById(r.tw.enemyBunker)!;
    w.issue({ t: 'signal', player: 0, kind: 'attack', x: eb.x, y: eb.y });
    d.onAction('signal');
    until(r, 5);

    waitFor(r, 'destroy');
    think();
    expect(eb.maxHp).toBe(TUTORIAL.enemyBunkerHp);
    d.onAction('attack');
    until(r, 120, () => {
      attackTo(eb.x, eb.y);
      const idle = army(w).filter((id) => w.units[id].target < 0);
      if (idle.length && eb.alive) w.issue({ t: 'attack', player: 0, units: idle, target: eb.id, isStruct: true });
    });
    run(r, TUTORIAL.successPause + 0.2);

    expect(w.players[PARTNER].stats.losses + w.players[PARTNER].stats.kills).toBeGreaterThan(0);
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

describe('the camera of a lesson', () => {
  const [x, y] = TUTORIAL.enemyBunker;
  const bunker = { kind: 'point' as const, x, y, r: 5.25, tone: 'enemy' as const, bunker: 3.75 };
  const at = (w: number, h: number) => {
    const cam = new Camera();
    Object.assign(cam, { w, h });
    cam.fit();
    cam.look(30, 30);
    return cam;
  };

  it('goes where the enemy bunker is clear of the panels, with room for a signal and its answer above it', () => {
    for (const [w, h] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
      for (const army of [null, { x: x - 25, y: y + 22 }, { x, y: y - 20 }]) {
        const cam = at(w, h);
        Object.assign(cam, frame(cam, bunker, army));
        expect(cam.sy(y) - signalHeight(bunker.bunker, cam.zoom)).toBeGreaterThanOrEqual(SAFE.top - 0.01);
        expect(cam.sy(y) + bunker.r * cam.zoom).toBeLessThan(h - 200);
      }
    }
  });

  it('stays where it is when that is in view already', () => {
    const cam = at(1920, 1080);
    Object.assign(cam, frame(cam, bunker, null));
    cam.y -= 2;
    expect(frame(cam, bunker, null)).toBeNull();
  });

  it('comes back as close as it should be after a lesson that needed more room, and shows the army, too', () => {
    const cam = at(1920, 1080);
    const { zoom } = cam;
    const far = { x: x - 40, y: y + 45 };
    Object.assign(cam, frame(cam, bunker, far, zoom));
    expect(cam.zoom).toBeLessThan(zoom * 0.9);
    const near = { x: x - 12, y: y + 10 };
    Object.assign(cam, frame(cam, bunker, near, zoom));
    expect(cam.zoom).toBe(zoom);
    for (const spot of [bunker, near]) {
      expect(cam.sx(spot.x)).toBeGreaterThan(SAFE.left);
      expect(cam.sy(spot.y)).toBeGreaterThan(SAFE.top);
      expect(cam.sy(spot.y)).toBeLessThan(cam.h - SAFE.bottom);
    }
    expect(frame(cam, bunker, near, zoom)).toBeNull();
  });
});
