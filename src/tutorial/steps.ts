import { NUKE, RING_SPAWN, ST, STRUCT_STATS, TUTORIAL, UNIT_STATS, UT } from '../config';
import { ringAt } from '../sim/map';
import { number } from '../ui/format';
import type { Subject } from '../ui/tips';
import type { Anchor, StepCtx } from './director';
import { LOOK, type Spot } from './frame';
import {
  ENEMY, PARTNER, bringPartner, builderBusy, centroid, countCombat, endSquad, finishBunker, newBunkerOrdered, nukeSpot, placeCrystal,
  sendPartner, sendSquad, spawnDefenders, spawnNukeSquad, spawnPartner, spawnSquad, topUpMinerals,
} from './setup';

/** The three parts of the tutorial, in order. */
export const CHAPTERS = ['Fight', 'Grow', 'Win together'] as const;
export type Chapter = (typeof CHAPTERS)[number];

/** One thing to press or to click: its key or mouse button as a picture, and a few words. */
export interface TaskDef {
  label: string;
  done: (c: StepCtx) => boolean;
  /** Mostly done already when the step begins, so it only shows once it is not. */
  ifMissing?: boolean;
}

/**
 * One tutorial step: a picture of what it is about, a sentence that says what and why, and below it what to press, one key
 * after the other. Words use tokens that the UI turns into pictures: {1} {A} {Alt} ... a keycap, {LMB} left mouse button,
 * {RMB} right mouse button.
 */
export interface StepDef {
  id: string;
  chapter: Chapter;
  about: Subject | ((c: StepCtx) => Subject);
  /** One or two short sentences, without keys: those are in `tasks`. */
  text: string | ((c: StepCtx) => string);
  /** What to do, in this order. The first one that is not done yet lights up. */
  tasks?: TaskDef[] | ((c: StepCtx) => TaskDef[]);
  /** Other ways to do what the text says. */
  orElse?: string[];
  /** Extra line shown when the player is stuck on a precondition (for example, nothing selected). */
  nudge?: (c: StepCtx) => string | null;
  anchors?: (c: StepCtx) => Anchor[];
  enter?: (c: StepCtx) => void;
  tick?: (c: StepCtx, dt: number) => void;
  done: (c: StepCtx) => boolean;
  /** A button that finishes the step, for steps that only show something. */
  button?: string;
  /** Shows the row of soldier types from the edge of the map to the center. */
  strip?: boolean;
  /** Set for steps that need the army: it stays selected after a click on empty ground, and this line says what to do instead. */
  army?: string;
  /** The camera stays where the player puts it. */
  freeCamera?: boolean;
  /**
   * How the camera shows the first thing that it points at: this many times as close as in a match, and with what else in
   * the picture. That is the player's army if nothing is said.
   */
  camera?: { close?: number; along?: (c: StepCtx) => Spot | null };
  success?: (c: StepCtx) => string;
}

const selectArmyFirst = (c: StepCtx) => {
  if (c.host.selectionHasArmy()) return null;
  return c.host.selectionHasBuilder() ? 'That is your Builder, who does not fight. Press {1} for your soldiers.' : 'Press {1} first to select your army.';
};

/** The buttons a step needs, for people who play with the mouse. */
const hud = (selector: string): Anchor => ({ kind: 'hud', selector });
const tab = (n: number): Anchor => hud(`[data-tab="${n}"]`);
/** First the Builder, then the order on its card. */
const builderButton = (c: StepCtx, key: string): Anchor => (c.host.selectionHasBuilder() ? hud(`#cmdcard[data-view="builder"] [data-key="${key}"]`) : tab(3));
/** First the army, then something for it to do. */
const armyFirst = (c: StepCtx, then: Anchor[]): Anchor[] => (c.host.selectionHasArmy() ? then : [tab(1)]);
/** The whole army, also the soldiers who came later. */
const everyone = (c: StepCtx) => c.host.armyShare() > 0.9;

const ARMY: TaskDef = { label: '{1} Army', done: (c) => c.host.selectionHasArmy(), ifMissing: true };
const rightClick = (label: string): TaskDef => ({ label: `{RMB} ${label}`, done: (c) => c.acted('move') });
const ATTACKING: TaskDef = { label: '{A} Attack', done: (c) => c.host.inputMode() === 'attack' || c.acted('attack') };
/** Its button, until it was pressed. */
const attackButton = (c: StepCtx): Anchor[] => (ATTACKING.done(c) ? [] : [hud('#cmdcard[data-view="army"] [data-key="A"]')]);
const FOE: Subject = { struct: ST.Bunker, owner: ENEMY };

function armyAnchor(c: StepCtx): Anchor[] {
  const a = centroid(c.world, c.tw.human);
  return a ? [{ kind: 'point', x: a.x, y: a.y, r: 3.5, tone: 'go' }] : [];
}

function enemyAnchor(c: StepCtx): Anchor[] {
  const e = centroid(c.world, ENEMY);
  return e ? [{ kind: 'point', x: e.x, y: e.y, r: 3, tone: 'enemy', label: 'Enemies' }] : [];
}

function bunkerAnchor(c: StepCtx): Anchor[] {
  const eb = c.world.structById(c.tw.enemyBunker);
  return eb?.alive ? [{ kind: 'point', x: eb.x, y: eb.y, r: eb.half + 1.5, tone: 'enemy', label: 'Enemy bunker', bunker: eb.half }] : [];
}

function crystalAnchor(c: StepCtx): Anchor[] {
  const cr = c.world.crystals.find((k) => k.id === c.mem.crystal);
  return cr ? [{ kind: 'point', x: cr.x, y: cr.y, r: 2, tone: 'go', label: 'Crystal' }] : [];
}

function partnerAnchor(c: StepCtx): Anchor[] {
  const a = c.mem.partnerSent ? null : centroid(c.world, PARTNER);
  return a ? [{ kind: 'point', x: a.x, y: a.y, r: 5, tone: 'go', label: c.host.playerName(PARTNER) }] : [];
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const NUKING: TaskDef[] = [
  { label: '{3} Builder', done: (c) => c.host.selectionHasBuilder() || c.host.inputMode() === 'nuke' || c.saw('nukeBlast') },
  { label: '{N} Nuke', done: (c) => c.host.inputMode() === 'nuke' || c.saw('nukeBlast') },
  { label: '{LMB} Click the squad', done: (c) => c.saw('nukeBlast') },
];

export const STEPS: StepDef[] = [
  {
    id: 'goal',
    chapter: 'Fight',
    about: FOE,
    text: 'This is an enemy bunker.<br><b>Destroy every enemy bunker and you win.</b>',
    anchors: bunkerAnchor,
    camera: { close: LOOK.close, along: () => null },
    button: 'Got it',
    done: (c) => c.acted('button') || c.t > TUTORIAL.goalSeconds,
    success: () => 'You will need an army for that.',
  },
  {
    id: 'select',
    chapter: 'Fight',
    about: { show: 'trooper' },
    text: 'These are your soldiers.<br>Your bunker makes more of them <b>for free</b>.',
    tasks: [{ label: '{1} Select them all', done: (c) => c.host.selectionHasArmy() }],
    anchors: (c) => [...armyAnchor(c), tab(1)],
    camera: { close: LOOK.close, along: () => null },
    done: (c) => c.host.selectionHasArmy(),
    success: () => 'That is your army.',
  },
  {
    id: 'move',
    chapter: 'Fight',
    about: { sign: 'move' },
    text: 'Send your army to the green circle.',
    tasks: [ARMY, rightClick('Right-click there')],
    army: 'That was the left button. Use the right one: {RMB}',
    nudge: selectArmyFirst,
    anchors: (c) => [{ kind: 'point', x: TUTORIAL.moveSpot[0], y: TUTORIAL.moveSpot[1], r: 2.5, tone: 'go', label: 'Right-click here' }, ...armyFirst(c, [])],
    done: (c) => c.acted('move'),
    success: () => 'Moving out.',
  },
  {
    id: 'attack',
    chapter: 'Fight',
    about: { unit: UT.Trooper, owner: ENEMY },
    text: 'Enemies! With this order your soldiers fight everything <b>on the way</b>.',
    tasks: [ARMY, ATTACKING, { label: '{LMB} Left-click near them', done: (c) => c.acted('attack') }],
    army: 'Press {A} first, then {LMB} left-click.',
    nudge: (c) => selectArmyFirst(c) ?? (c.acted('move') ? 'That only walks there.<br>Press {A} first, then {LMB} left-click, and they shoot on the way.' : null),
    enter: (c) => {
      spawnSquad(c.world, c.tw);
      c.mem.squads = 1;
    },
    // an army that only walked there may have won before the order is given; the lesson still needs a target
    tick: (c) => {
      if (c.acted('attack') || countCombat(c.world, ENEMY) || c.mem.squads >= TUTORIAL.squadTries) return;
      spawnSquad(c.world, c.tw);
      c.mem.squads++;
    },
    anchors: (c) => [...enemyAnchor(c), ...armyFirst(c, attackButton(c))],
    done: (c) => c.acted('attack') || countCombat(c.world, ENEMY) === 0,
    success: () => '{A} and a click is your main order.<br>Use it whenever enemies might be near.',
  },
  {
    id: 'fight',
    chapter: 'Fight',
    about: { sign: 'minerals' },
    text: 'Win the fight. Every kill pays <b>minerals</b>.',
    enter: (c) => {
      c.mem.mineralsAtFight = c.world.players[c.tw.human].stats.mineralsEarned;
      sendSquad(c.world, c.tw);
    },
    anchors: (c) => [...enemyAnchor(c), { kind: 'hud', selector: '#resources' }],
    done: (c) => countCombat(c.world, ENEMY) === 0,
    success: (c) => {
      const earned = c.world.players[c.tw.human].stats.mineralsEarned - c.mem.mineralsAtFight;
      return earned > 0 ? `+${earned} minerals from kills. You spend them in a moment.` : 'Enemies down.';
    },
  },
  {
    id: 'look',
    chapter: 'Grow',
    about: { sign: 'minerals' },
    text: 'A crystal dropped nearby. To look for it,<br>push the mouse against the <b>edge of the screen</b>.',
    orElse: ['hold {Left} {Right}', '{LMB} click the minimap'],
    freeCamera: true,
    enter: (c) => {
      endSquad(c.world);
      c.mem.crystal = placeCrystal(c.world);
      c.mem.lookFrom = c.host.camera();
    },
    nudge: (c) => (c.t > TUTORIAL.lookHint ? 'The “Crystal” arrow shows the way.<br>Hold the mouse at that edge of the screen.' : null),
    anchors: crystalAnchor,
    done: (c) => {
      if (c.saw('crystal')) return true; // the army was faster than the camera
      const at = c.host.camera();
      const moved = Math.abs(at.x - c.mem.lookFrom.x) + Math.abs(at.y - c.mem.lookFrom.y);
      return moved >= TUTORIAL.lookDistance && c.host.inView(...TUTORIAL.crystalSpot);
    },
    success: (c) => (c.saw('crystal') ? 'Your soldiers found it already.<br>' : 'There it is. ') + 'Press {1} twice to jump back to your army at any time.',
  },
  {
    id: 'crystal',
    chapter: 'Grow',
    about: { sign: 'minerals' },
    text: 'Crystals are <b>free minerals</b>. Walk over it.',
    tasks: [ARMY, rightClick('Right-click the crystal')],
    army: 'That was the left button. Use the right one: {RMB}',
    nudge: selectArmyFirst,
    enter: (c) => {
      c.mem.crystal = placeCrystal(c.world);
    },
    anchors: (c) => [...crystalAnchor(c), ...armyFirst(c, [])],
    done: (c) => c.saw('crystal'),
    success: () => 'Crystal collected. New ones drop at random spots all match long.',
  },
  {
    id: 'upgrade',
    chapter: 'Grow',
    about: { sign: 'weapons' },
    text: 'Your <b>minerals</b> are at the top right.<br>Spend some on better weapons.',
    tasks: [
      { label: '{4} Upgrades', done: (c) => c.host.upgradesOpen() || c.saw('upgrade') },
      { label: '{W} Damage', done: (c) => c.saw('upgrade') },
    ],
    enter: (c) => {
      const cost = c.world.upgradeCostFor(c.tw.human, 'weapons');
      if (cost > 0) topUpMinerals(c.world, c.tw.human, cost);
    },
    anchors: (c) => [{ kind: 'hud', selector: c.host.upgradesOpen() ? '#cmdcard [data-up="weapons"]' : '[data-tab="4"]' }],
    done: (c) => c.saw('upgrade'),
    success: () => 'Every soldier hits harder now, also the ones you do not have yet.',
  },
  {
    id: 'build',
    chapter: 'Grow',
    about: { show: 'bunker' },
    text: `Here are <b>${number(STRUCT_STATS[ST.Bunker].cost)} minerals</b> for a second bunker,<br>so new soldiers come twice as fast.`,
    strip: true,
    tasks: [
      { label: '{3} Builder', done: (c) => c.host.selectionHasBuilder() || c.host.inputMode() === 'build' || !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
      { label: '{Z} Bunker', done: (c) => c.host.inputMode() === 'build' || !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
      { label: '{LMB} Click the green square', done: (c) => !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
    ],
    enter: (c) => {
      c.host.closeUpgrades();
    },
    nudge: (c) => {
      if (!c.acted('emptyClick') || c.host.inputMode() === 'build') return null;
      return c.host.selectionHasBuilder() ? 'Press {Z} for a bunker first, then click the square.' : 'Press {3} for your Builder first.';
    },
    // every moment, so that nobody spends it on something else and gets stuck
    tick: (c) => {
      if (!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker)) topUpMinerals(c.world, c.tw.human, STRUCT_STATS[ST.Bunker].cost);
    },
    anchors: (c) => {
      const [x, y] = TUTORIAL.buildSpot;
      const ring = ringAt(x, y);
      // while placing, the game's own ghost says that itself, so drop our label
      const label = c.host.inputMode() === 'build' ? undefined : `A bunker here makes ${UNIT_STATS[RING_SPAWN[ring]].plural}`;
      return [{ kind: 'zone', x, y, half: STRUCT_STATS[ST.Bunker].size / 2 + 1.5, label }, ...(label ? [builderButton(c, 'Z')] : [])];
    },
    camera: { along: (c) => c.world.structById(c.tw.homeBunker) ?? null },
    done: (c) => !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker),
    success: (c) => {
      const at = newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker);
      const ring = at ? ringAt(at.x, at.y) : 0;
      return `Your Builder is on the way.<br>This tile has the ${UNIT_STATS[RING_SPAWN[ring]].name} symbol, so this bunker makes ${UNIT_STATS[RING_SPAWN[ring]].plural}.`;
    },
  },
  {
    id: 'rally',
    chapter: 'Grow',
    about: { sign: 'rally' },
    text: 'Where should new soldiers go? Give them a <b>meeting point</b>.',
    tasks: [
      { label: '{2} Bunkers', done: (c) => c.host.bunkersSelected() || c.acted('bunkers') },
      { label: '{RMB} Right-click the ground', done: (c) => c.acted('rally') },
    ],
    nudge: (c) => {
      if (c.host.bunkersSelected() || !(c.acted('move') || c.acted('emptyClick'))) return null;
      return c.host.selectionHasBuilder() ? 'That is your Builder. Press {2} for your bunkers first.' : 'Press {2} for your bunkers first.';
    },
    tick: (c) => finishBunker(c.world, c.tw),
    anchors: (c) => {
      const b = c.world.structById(c.tw.homeBunker);
      const at: Anchor[] = b?.alive ? [{ kind: 'point', x: b.x, y: b.y, r: b.half + 1, tone: 'go' }] : [];
      return c.host.bunkersSelected() ? at : [...at, tab(2)];
    },
    // the new bunker stays in the picture, so that the player sees it go up, and then both lines to the meeting point
    camera: { along: (c) => newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
    done: (c) => c.acted('rally'),
    success: () => 'New soldiers walk there by themselves from now on.',
  },
  {
    id: 'nuke',
    chapter: 'Win together',
    about: (c) => ({ show: c.mem.nukeAt ? 'nuke' : 'builder' }),
    text: (c) => (c.mem.nukeAt
      ? 'A big enemy squad, close together.<br>Everyone starts with <b>one nuke</b>: use yours.'
      : 'Your Builder is finishing the bunker. Next up: something bigger.'),
    nudge: (c) => {
      if (c.mem.nukeMissed) return 'That missed. Here is another one: click inside the red circle.';
      return c.mem.nukeAt && c.host.selectionHasArmy() ? 'The Builder calls the nuke. Press {3} first.' : null;
    },
    tasks: (c) => (c.mem.nukeAt ? NUKING : []),
    enter: (c) => {
      c.host.closeUpgrades();
      c.mem.nukeAt = null;
      c.mem.squads = 1;
      c.mem.nukeMissed = false;
      c.mem.lostToNuke = 0;
      c.mem.nukeKills = 0;
    },
    tick: (c) => {
      const p = c.world.players[c.tw.human];
      if (!c.mem.nukeAt) {
        finishBunker(c.world, c.tw);
        if (builderBusy(c.world, c.tw.human)) return;
        const [x, y] = nukeSpot(c.world, c.tw.human);
        c.mem.nukeAt = { x, y };
        spawnNukeSquad(c.world, c.tw, x, y);
        p.nukes = Math.max(1, p.nukes);
      } else if (!c.mem.nukeKills && !countCombat(c.world, ENEMY) && c.mem.squads < TUTORIAL.squadTries) {
        spawnNukeSquad(c.world, c.tw, c.mem.nukeAt.x, c.mem.nukeAt.y); // the army got there first
        c.mem.squads++;
      } else if (c.saw('nukeBlast') && !c.mem.nukeKills && p.nukes === 0) {
        c.mem.nukeMissed = true;
        p.nukes = 1;
      }
    },
    anchors: (c) => (c.mem.nukeAt && !c.mem.nukeKills
      ? [{ kind: 'point', x: c.mem.nukeAt.x, y: c.mem.nukeAt.y, r: NUKE.radius * 0.5, tone: 'danger', label: 'Nuke here' }, ...(c.host.inputMode() === 'nuke' ? [] : [builderButton(c, 'N')])]
      : []),
    camera: { close: LOOK.blast, along: () => null },
    done: (c) => !!c.mem.nukeAt && (c.mem.nukeKills > 0 || countCombat(c.world, ENEMY) === 0),
    success: (c) => {
      if (!c.mem.nukeKills) return 'Your soldiers got them first. Good shooting.';
      const lost = c.mem.lostToNuke;
      return `${plural(c.mem.nukeKills, 'kill', 'kills')} at once!${lost ? ` It also hit ${plural(lost, 'soldier', 'soldiers')} of your own, so aim with care.` : ' In a match your Builder has to walk close first. Nukes hurt your own side too, and hardly scratch a bunker.'}`;
    },
  },
  {
    id: 'call',
    chapter: 'Win together',
    about: 'partner',
    text: (c) => `<b>${c.host.playerName(PARTNER)}</b> is your partner, and you win together. Call for help.`,
    tasks: [{ label: 'Hold {Alt} and {LMB} click the enemy bunker', done: (c) => c.saw('called') }],
    nudge: (c) => {
      if (c.acted('signal')) return `${c.host.playerName(PARTNER)} sees that spot now. Next, the enemy bunker.`;
      const tried = ['emptyClick', 'move', 'attack', 'focus'].some((a) => c.acted(a));
      return tried || c.t > TUTORIAL.callHint ? 'Keep {Alt} down while you click.<br>Or click the rifle above the minimap first, then the bunker.' : null;
    },
    enter: (c) => {
      c.world.players[c.tw.human].nukes = 0; // the bunker is for the army
      c.mem.partnerCalled = false;
      spawnPartner(c.world);
    },
    tick: (c) => {
      if (c.mem.partnerCalled || !c.saw('called')) return;
      c.mem.partnerCalled = true;
      bringPartner(c.world, c.tw, true);
    },
    anchors: (c) => [...bunkerAnchor(c), ...partnerAnchor(c)],
    camera: { along: (c) => centroid(c.world, PARTNER) },
    done: (c) => c.saw('called'),
    success: (c) => `${c.host.playerName(PARTNER)} heard you and is on the way.`,
  },
  {
    id: 'destroy',
    chapter: 'Win together',
    army: 'Press {A} first, then {LMB} left-click.',
    about: FOE,
    text: 'Now attack it <b>together</b>, and take your new soldiers along.',
    tasks: [
      { label: '{1} Everyone', done: (c) => everyone(c) || c.acted('attack') },
      ATTACKING,
      { label: '{LMB} Click beside the bunker', done: (c) => c.acted('attack') },
    ],
    nudge: (c) => (c.acted('attack') && c.acted('focus') ? 'They only shoot the bunker now.<br>Press {A} and click the ground beside it to fight the soldiers first.' : null),
    enter: (c) => {
      const eb = c.world.structById(c.tw.enemyBunker);
      if (eb?.alive) {
        eb.maxHp = TUTORIAL.enemyBunkerHp;
        eb.hp = TUTORIAL.enemyBunkerHp;
      }
      spawnDefenders(c.world, c.tw);
      if (!c.mem.partnerCalled) bringPartner(c.world, c.tw, false); // that lesson was skipped
      c.mem.partnerSent = false;
    },
    tick: (c) => {
      if (c.mem.partnerSent || (!c.acted('attack') && c.t < TUTORIAL.partnerWait)) return;
      c.mem.partnerSent = true;
      sendPartner(c.world, c.tw);
    },
    anchors: (c) => {
      if (!c.world.structById(c.tw.enemyBunker)?.alive) return [];
      const next = everyone(c) || c.acted('attack') ? attackButton(c) : [tab(1)];
      return [...bunkerAnchor(c), ...partnerAnchor(c), ...next];
    },
    done: (c) => !c.world.structById(c.tw.enemyBunker)?.alive,
  },
];
