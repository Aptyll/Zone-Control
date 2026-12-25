import { NUKE, RING_NAMES, RING_SPAWN, ST, STRUCT_STATS, TUTORIAL, UNIT_STATS } from '../config';
import { ringAt } from '../sim/map';
import type { Anchor, StepCtx } from './director';
import {
  ENEMY, PARTNER, bringPartner, builderBusy, centroid, countCombat, finishBunker, newBunkerOrdered, nukeSpot, placeCrystal, sendPartner,
  spawnDefenders, spawnNukeSquad, spawnPartner, spawnSquad, topUpMinerals,
} from './setup';

/** The three parts of the tutorial, in order. */
export const CHAPTERS = ['Fight', 'Grow', 'Win together'] as const;
export type Chapter = (typeof CHAPTERS)[number];

/**
 * One tutorial step. Text uses tokens that the UI turns into pictures:
 * {1} {A} {Alt} ... a keycap, {LMB} left mouse button, {RMB} right mouse button.
 * Keep each prompt to one short sentence of action plus at most one sentence of why.
 */
export interface StepDef {
  id: string;
  chapter: Chapter;
  text: string | ((c: StepCtx) => string);
  /** Sub-actions shown as a small checklist, for steps with two parts. */
  tasks?: Array<{ label: string; done: (c: StepCtx) => boolean }>;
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
  success?: (c: StepCtx) => string;
}

const selectArmyFirst = (c: StepCtx) => {
  if (c.host.selectionHasArmy()) return null;
  return c.host.selectionHasBuilder() ? 'That is your Builder, who does not fight. Press {1} for your soldiers.' : 'Press {1} first to select your army.';
};

/** The buttons a step needs, for people who play with the mouse. */
const hud = (selector: string): Anchor => ({ kind: 'hud', selector });
const tab = (n: number): Anchor => hud(`[data-tab="${n}"]`);
const ATTACK = hud('#cmdcard[data-view="army"] [data-key="A"]');
/** First the Builder, then the order on its card. */
const builderButton = (c: StepCtx, key: string): Anchor => (c.host.selectionHasBuilder() ? hud(`#cmdcard[data-view="builder"] [data-key="${key}"]`) : tab(3));
/** First the army, then something for it to do. */
const armyFirst = (c: StepCtx, then: Anchor[]): Anchor[] => (c.host.selectionHasArmy() ? then : [tab(1)]);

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
  return eb?.alive ? [{ kind: 'point', x: eb.x, y: eb.y, r: eb.half + 1.5, tone: 'enemy', label: 'Enemy bunker', signal: eb.half }] : [];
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

export const STEPS: StepDef[] = [
  {
    id: 'goal',
    chapter: 'Fight',
    text: 'This is an enemy bunker. <b>Destroy every enemy bunker and you win.</b> That is the whole game.',
    anchors: bunkerAnchor,
    button: 'Got it',
    done: (c) => c.acted('button') || c.t > TUTORIAL.goalSeconds,
    success: () => 'You will need an army for that.',
  },
  {
    id: 'select',
    chapter: 'Fight',
    text: 'These are your soldiers, and your bunker makes more <b>for free</b>. Press {1} to select them all.',
    anchors: (c) => [...armyAnchor(c), tab(1)],
    done: (c) => c.host.selectionHasArmy(),
    success: () => 'That is your army.',
  },
  {
    id: 'move',
    chapter: 'Fight',
    text: '{RMB} Right-click the ground to move there.',
    army: 'That was the left button. Use the right one: {RMB}',
    nudge: selectArmyFirst,
    anchors: (c) => [{ kind: 'point', x: TUTORIAL.moveSpot[0], y: TUTORIAL.moveSpot[1], r: 2.5, tone: 'go', label: 'Right-click here' }, ...armyFirst(c, [])],
    done: (c) => c.acted('move'),
    success: () => 'Moving out.',
  },
  {
    id: 'attack',
    chapter: 'Fight',
    text: 'Enemies! Press {A}, then {LMB} left-click near them. Your units fight everything on the way.',
    army: 'Press {A} first, then {LMB} left-click.',
    nudge: (c) => selectArmyFirst(c) ?? (c.acted('move') ? 'That only walks there. Press {A} first, then {LMB} left-click, and they shoot on the way.' : null),
    enter: (c) => {
      spawnSquad(c.world, c.tw);
      c.mem.squads = 1;
    },
    // the squad may run into the army before the order is given; the lesson still needs a target
    tick: (c) => {
      if (c.acted('attack') || countCombat(c.world, ENEMY) || c.mem.squads >= TUTORIAL.squadTries) return;
      spawnSquad(c.world, c.tw);
      c.mem.squads++;
    },
    anchors: (c) => [...enemyAnchor(c), ...armyFirst(c, [ATTACK])],
    done: (c) => c.acted('attack') || countCombat(c.world, ENEMY) === 0,
    success: () => '{A} and a click is your main order. Use it whenever enemies might be near.',
  },
  {
    id: 'fight',
    chapter: 'Fight',
    text: 'Win the fight. Every kill pays minerals.',
    enter: (c) => {
      c.mem.mineralsAtFight = c.world.players[c.tw.human].stats.mineralsEarned;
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
    text: 'A crystal dropped nearby. Look for it: push the mouse against the <b>edge of the screen</b>, hold an arrow key, or click the <b>minimap</b> at the bottom left.',
    freeCamera: true,
    enter: (c) => {
      c.mem.crystal = placeCrystal(c.world);
      c.mem.lookFrom = c.host.camera();
    },
    nudge: (c) => (c.t > TUTORIAL.lookHint ? 'The “Crystal” arrow shows the way. Hold the mouse at that edge of the screen.' : null),
    anchors: crystalAnchor,
    done: (c) => {
      if (c.saw('crystal')) return true; // the army was faster than the camera
      const at = c.host.camera();
      const moved = Math.abs(at.x - c.mem.lookFrom.x) + Math.abs(at.y - c.mem.lookFrom.y);
      return moved >= TUTORIAL.lookDistance && c.host.inView(...TUTORIAL.crystalSpot);
    },
    success: (c) => (c.saw('crystal') ? 'Your soldiers found it already.' : 'There it is.') + ' Press {1} twice to jump back to your army at any time.',
  },
  {
    id: 'crystal',
    chapter: 'Grow',
    text: 'Crystals are free minerals. Press {1}, then {RMB} right-click the crystal to walk over it.',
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
    text: 'Your <b>minerals</b> are at the top right. Spend some: press {4} for the upgrades, then {W} for stronger weapons.',
    tasks: [
      { label: '{4} Upgrades', done: (c) => c.host.upgradesOpen() || c.saw('upgrade') },
      { label: '{W} Weapons', done: (c) => c.saw('upgrade') },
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
    text: `Here are <b>${STRUCT_STATS[ST.Bunker].cost.toLocaleString('en-US')} minerals</b> for a second bunker, so new soldiers come twice as fast. Your Builder puts it on the glowing square.`,
    strip: true,
    tasks: [
      { label: '{3} Builder', done: (c) => c.host.selectionHasBuilder() || c.host.inputMode() === 'build' || !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
      { label: '{Z} Bunker', done: (c) => c.host.inputMode() === 'build' || !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
      { label: '{LMB} Place it', done: (c) => !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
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
      // while placing, the game's own ghost already names the ring, so drop our label
      const label = c.host.inputMode() === 'build' ? undefined : `${RING_NAMES[ring]}: ${UNIT_STATS[RING_SPAWN[ring]].plural}`;
      return [{ kind: 'zone', x, y, half: STRUCT_STATS[ST.Bunker].size / 2 + 1.5, label }, ...(label ? [builderButton(c, 'Z')] : [])];
    },
    done: (c) => !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker),
    success: (c) => {
      const at = newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker);
      const ring = at ? ringAt(at.x, at.y) : 0;
      return `Your Builder is on the way. This tile has the ${UNIT_STATS[RING_SPAWN[ring]].name} symbol, so this bunker makes ${UNIT_STATS[RING_SPAWN[ring]].plural}.`;
    },
  },
  {
    id: 'rally',
    chapter: 'Grow',
    text: 'Where should new soldiers go? Press {2} for your bunkers, then {RMB} right-click the ground.',
    tasks: [
      { label: '{2} Bunkers', done: (c) => c.host.bunkersSelected() || c.acted('bunkers') },
      { label: '{RMB} Meeting point', done: (c) => c.acted('rally') },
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
    done: (c) => c.acted('rally'),
    success: () => 'New soldiers walk there by themselves from now on.',
  },
  {
    id: 'nuke',
    chapter: 'Win together',
    text: (c) => (c.mem.nukeAt
      ? 'A big enemy squad, standing close together. You have one nuke: press {3}, then {N}, then {LMB} click the red circle.'
      : 'Your Builder is finishing the bunker. Next up: something bigger.'),
    nudge: (c) => {
      if (c.mem.nukeMissed) return 'That missed. Here is another one: click inside the red circle.';
      return c.mem.nukeAt && c.host.selectionHasArmy() ? 'The Builder calls the nuke. Press {3} first.' : null;
    },
    tasks: [
      { label: '{3} Builder', done: (c) => c.host.selectionHasBuilder() || c.host.inputMode() === 'nuke' || c.saw('nukeBlast') },
      { label: '{N} Nuke', done: (c) => c.host.inputMode() === 'nuke' || c.saw('nukeBlast') },
      { label: '{LMB} Target', done: (c) => c.saw('nukeBlast') },
    ],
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
    text: (c) => {
      const name = c.host.playerName(PARTNER);
      return `<b>${name}</b> is your partner, and you win together. Hold {Alt} and {LMB} click the enemy bunker to call ${name} there.`;
    },
    nudge: (c) => {
      if (c.acted('signal')) return `${c.host.playerName(PARTNER)} sees that spot now. Next, the enemy bunker.`;
      const tried = ['emptyClick', 'move', 'attack', 'focus'].some((a) => c.acted(a));
      return tried || c.t > TUTORIAL.callHint ? 'Keep {Alt} down while you click. Or click the rifle above the minimap first, then the bunker.' : null;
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
    done: (c) => c.saw('called'),
    success: (c) => `${c.host.playerName(PARTNER)} heard you and is on the way.`,
  },
  {
    id: 'destroy',
    chapter: 'Win together',
    army: 'Press {A} first, then {LMB} left-click.',
    text: 'Now attack it together. Press {1} again to take your new soldiers too, then {A} and {LMB} click beside the enemy bunker.',
    tasks: [
      { label: '{1} Everyone', done: (c) => c.host.armyShare() > 0.9 || c.acted('attack') },
      { label: '{A} {LMB} Attack', done: (c) => c.acted('attack') },
    ],
    nudge: (c) => (c.acted('attack') && c.acted('focus') ? 'They only shoot the bunker now. Press {A} and click the ground beside it to fight the soldiers first.' : null),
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
    anchors: (c) => (c.world.structById(c.tw.enemyBunker)?.alive ? [...bunkerAnchor(c), ...partnerAnchor(c)] : []),
    done: (c) => !c.world.structById(c.tw.enemyBunker)?.alive,
  },
];
