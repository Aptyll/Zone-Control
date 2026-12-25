import { UT } from '../src/config';
import type { Game } from '../src/game';
import type { Sfx } from '../src/audio/sfx';

/** What `audio-clips.cjs` can record. */
export interface Scene {
  seconds: number;
  music?: boolean;
  musicOnly?: boolean;
  /** Run the match while recording. */
  game?: boolean;
  setup?: (g: Game) => void;
  cues?: Array<{ at: number; label?: string; run: (a: Sfx, g: Game) => void }>;
}

const here = { pan: 0, level: 1 };

/** Plays a list one after the other: label, seconds until the next, and what to do. */
function inTurn(list: Array<[string, number, (a: Sfx) => void]>): Pick<Scene, 'seconds' | 'cues'> {
  let t = 0.3;
  const cues = list.map(([label, wait, run]) => {
    const at = t;
    t += wait;
    return { at, label, run };
  });
  return { seconds: t + 0.5, cues };
}

/** Runs the match without sound or pictures until `minutes`, then looks at the place with the most fighting. */
export function skipTo(g: Game, minutes: number, zoom: number): void {
  g.audio = null;
  const w = g.world;
  let spots: Array<[number, number]> = [];
  while (w.time < minutes * 60 && w.winner < 0) {
    for (const ai of g.ais) ai.update(w);
    w.step();
    if (w.time > minutes * 60 - 4) for (const e of w.events) if (e.t === 'shot') spots.push([e.x, e.y]);
    w.events.length = 0;
  }
  spots = spots.filter((_, i) => i % Math.ceil(spots.length / 400) === 0);
  const near = ([x, y]: [number, number]) => spots.filter(([a, b]) => Math.hypot(a - x, b - y) < 22).length;
  const best = spots.sort((a, b) => near(b) - near(a))[0] ?? [100, 100];
  [g.cam.x, g.cam.y] = best;
  g.cam.zoom = zoom;
  g.hud?.hideOverlay();
}

const shots = (label: string, type: number, o = {}, gap = 0.5): [string, number, (a: Sfx) => void][] =>
  [[label, gap, (a) => a.shot(type as 0, here, o)], ['', gap, (a) => a.shot(type as 0, here, o)], ['', gap + 0.7, (a) => a.shot(type as 0, here, o)]];

export const SCENE_SETUP: Record<string, Scene> = {
  weapons: inTurn([
    ...shots('Trooper', UT.Trooper), ...shots('Raider', UT.Raider), ['Raider charge on a building', 1.2, (a) => a.blast(here, false)],
    ...shots('Brute', UT.Brute, {}, 0.6), ...shots('Sniper', UT.Sniper, {}, 0.8), ...shots('Sentry turret', UT.Trooper, { turret: true }, 0.25),
    ...shots('Howitzer, driving', UT.Howitzer, {}, 0.9), ['Howitzer digging in', 3.2, (a) => a.transform(true, here)],
    ['Howitzer, dug in', 0.1, (a) => a.shot(UT.Howitzer, here, { deployed: true })], ['', 2.8, (a) => a.blast(here, true)],
    ['Bunker collapsing', 4.5, (a) => a.structDeath(true, here)],
  ]),
  messages: inTurn([
    ['Your base is under attack', 2, (a) => a.underAttack(true)], ["Your partner's base is under attack", 1.8, (a) => a.underAttack(false)],
    ['You lost a bunker', 3, (a) => a.bunkerLost()], ['Enemy eliminated', 3.4, (a) => a.eliminated(false)], ['You or your partner is out', 3.4, (a) => a.eliminated(true)],
    ['Army is full', 1.6, (a) => a.supply(50, 50)], ['Upgrade done', 1.6, (a) => a.upgrade()], ['Building finished', 1.8, (a) => a.built()],
    ['Elite bunker ready', 2.4, (a) => a.elite()], ['Nuke ready', 2.2, (a) => a.nukeReady()], ['Crystal picked up', 1.4, (a) => a.pickup()],
    ['Minerals sent or received', 1.4, (a) => a.gift()], ['Match starts', 3, (a) => a.begin()], ['Victory', 5.8, (a) => a.victory()], ['Defeat', 5.5, (a) => a.defeat()],
  ]),
  small: inTurn([
    ['Click', 0.8, (a) => a.click()], ['Select', 0.8, (a) => a.select()], ['Move order', 0.8, (a) => a.order()], ['Attack order', 0.9, (a) => a.order(true)],
    ['Not possible', 1, (a) => a.error()], ['Surge', 1.2, (a) => a.stim()], ['Soldier falls', 0.8, (a) => a.death(UT.Trooper, here)],
  ]),
  // from 8:45 a bunker is under siege for the whole clip; the camera looks lower so that the console does not cover it
  battle: { seconds: 30, music: true, game: true, setup: (g) => { skipTo(g, 8.75, 14); g.cam.y += 14; }, cues: [{ at: 10, label: 'Your base is under attack', run: (a) => a.underAttack(true) }] },
  nuke: {
    seconds: 16, music: true, game: true, setup: (g) => skipTo(g, 12, 13),
    cues: [{ at: 4, label: 'Nuke', run: (_, g) => g.world.detonate(0, g.cam.x, g.cam.y) }],
  },
  siege: {
    seconds: 20, game: true,
    setup: (g) => {
      skipTo(g, 16, 12);
      // two dug-in guns on each side of the fight
      for (const [owner, dx, dy] of [[0, -16, 4], [0, -10, 9], [4, 12, -6], [4, 17, 0]]) {
        const gun = g.world.spawnUnit(owner, UT.Howitzer, g.cam.x + dx, g.cam.y + dy);
        if (gun) gun.siege = gun.siegeGoal = 1;
      }
    },
  },
  music: { seconds: 110, music: true, musicOnly: true, cues: [{ at: 64, label: 'A fight starts', run: (a) => fight(a) }] },
};

/** Keeps the fight meter up for the rest of the clip without making a sound. */
function fight(a: Sfx): void {
  const crowd = (a as unknown as { crowd: { shotsPerSecond: (now: number) => number } }).crowd;
  crowd.shotsPerSecond = () => 60;
}
