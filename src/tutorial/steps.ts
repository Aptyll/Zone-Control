import { NUKE, RING_NAMES, RING_SPAWN, ST, STRUCT_STATS, TUTORIAL, UNIT_STATS, UT } from '../config';
import { ringAt } from '../sim/map';
import type { Anchor, StepCtx } from './director';
import {
  ENEMY, builderBusy, centroid, countCombat, firstUnit, newBunkerOrdered, placeCrystal, spawnDefenders, spawnNukeSquad,
  spawnSquad, topUpMinerals,
} from './setup';

/**
 * One tutorial step. Text uses tokens that the UI turns into pictures:
 * {1} {A} {Q} ... a keycap, {LMB} left mouse button, {RMB} right mouse button.
 * Keep each prompt to one short sentence of action plus at most one sentence of why.
 */
export interface StepDef {
  id: string;
  text: string | ((c: StepCtx) => string);
  /** Sub-actions shown as a small checklist, for steps with two parts. */
  tasks?: Array<{ label: string; done: (c: StepCtx) => boolean }>;
  /** Extra line shown when the player is stuck on a precondition (for example, nothing selected). */
  nudge?: (c: StepCtx) => string | null;
  anchors?: (c: StepCtx) => Anchor[];
  enter?: (c: StepCtx) => void;
  tick?: (c: StepCtx, dt: number) => void;
  done: (c: StepCtx) => boolean;
  success?: (c: StepCtx) => string;
}

const selectArmyFirst = (c: StepCtx) => (c.host.selectionHasArmy() ? null : 'Press {1} first to select your army.');

function armyAnchor(c: StepCtx): Anchor[] {
  const a = centroid(c.world, c.tw.human);
  return a ? [{ kind: 'point', x: a.x, y: a.y, r: 3.5, tone: 'go' }] : [];
}

function enemyAnchor(c: StepCtx): Anchor[] {
  const e = centroid(c.world, ENEMY);
  return e ? [{ kind: 'point', x: e.x, y: e.y, r: 3, tone: 'enemy', label: 'Enemies' }] : [];
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export const STEPS: StepDef[] = [
  {
    id: 'select',
    text: 'These are your soldiers. Press {1} to select your whole army.',
    anchors: armyAnchor,
    done: (c) => c.host.selectionHasArmy(),
    success: () => 'Army selected. Your bunker keeps adding soldiers for free.',
  },
  {
    id: 'move',
    text: '{RMB} Right-click the ground to move there.',
    nudge: selectArmyFirst,
    anchors: () => [{ kind: 'point', x: TUTORIAL.moveSpot[0], y: TUTORIAL.moveSpot[1], r: 2.5, tone: 'go', label: 'Right-click here' }],
    done: (c) => c.acted('move'),
    success: () => 'Moving out.',
  },
  {
    id: 'attack',
    text: 'Enemies! Press {A}, then {LMB} left-click near them. Your units fight everything on the way.',
    nudge: selectArmyFirst,
    enter: (c) => spawnSquad(c.world, c.tw),
    anchors: enemyAnchor,
    done: (c) => c.acted('attack') || countCombat(c.world, ENEMY) === 0,
    success: () => 'Attack-move is your main order. Use it whenever enemies might be near.',
  },
  {
    id: 'fight',
    text: 'Win the fight. Every kill pays minerals.',
    enter: (c) => {
      c.mem.mineralsAtFight = c.world.players[c.tw.human].stats.mineralsEarned;
    },
    anchors: (c) => [...enemyAnchor(c), { kind: 'hud', selector: '#resources' }],
    done: (c) => countCombat(c.world, ENEMY) === 0,
    success: (c) => {
      const earned = c.world.players[c.tw.human].stats.mineralsEarned - c.mem.mineralsAtFight;
      return earned > 0 ? `+${earned} minerals from kills. Watch the counter at the top right.` : 'Enemies down.';
    },
  },
  {
    id: 'crystal',
    text: 'Crystals are free minerals. {RMB} Right-click this one with your army.',
    nudge: selectArmyFirst,
    enter: (c) => {
      c.mem.crystal = placeCrystal(c.world);
    },
    anchors: (c) => {
      const cr = c.world.crystals.find((k) => k.id === c.mem.crystal);
      return cr ? [{ kind: 'point', x: cr.x, y: cr.y, r: 2, tone: 'go', label: 'Crystal' }] : [];
    },
    done: (c) => c.saw('crystal'),
    success: () => 'Crystal collected. New ones drop at random spots all match long.',
  },
  {
    id: 'rally',
    text: 'Press {2} to select your bunker, then {RMB} right-click the ground. New soldiers will gather there.',
    tasks: [
      { label: '{2} Select bunker', done: (c) => c.host.bunkersSelected() || c.acted('bunkers') },
      { label: '{RMB} Set rally point', done: (c) => c.acted('rally') },
    ],
    anchors: (c) => {
      const b = c.world.structById(c.tw.homeBunker);
      return b?.alive ? [{ kind: 'point', x: b.x, y: b.y, r: b.half + 1, tone: 'go' }] : [];
    },
    done: (c) => c.acted('rally'),
    success: () => 'Rally point set. Fresh soldiers now join the front by themselves.',
  },
  {
    id: 'builder',
    text: 'Press {3} to select your Builder.',
    anchors: (c) => {
      const b = firstUnit(c.world, c.tw.human, UT.Builder);
      return b ? [{ kind: 'point', x: b.x, y: b.y, r: 1.6, tone: 'go' }] : [];
    },
    done: (c) => c.host.selectionHasBuilder(),
    success: () => 'The Builder makes everything else. If it dies, a new one comes for free.',
  },
  {
    id: 'build',
    text: `Press {Z}, then {LMB} click inside the glowing square to build a bunker. The symbol on the floor shows who it makes: these are ${UNIT_STATS[RING_SPAWN[1]].plural}. This one is on us, normally it costs ${STRUCT_STATS[ST.Bunker].cost.toLocaleString('en-US')} minerals.`,
    nudge: (c) => (c.host.selectionHasBuilder() || c.host.inputMode() === 'build' ? null : 'Press {3} first to select your Builder.'),
    tasks: [
      { label: '{Z} Bunker', done: (c) => c.host.inputMode() === 'build' || c.acted('placed') || !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
      { label: '{LMB} Place it', done: (c) => !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker) },
    ],
    enter: (c) => {
      topUpMinerals(c.world, c.tw.human, STRUCT_STATS[ST.Bunker].cost);
    },
    anchors: (c) => {
      const [x, y] = TUTORIAL.buildSpot;
      const ring = ringAt(x, y);
      // while placing, the game's own ghost already names the ring, so drop our label
      const label = c.host.inputMode() === 'build' ? undefined : `${RING_NAMES[ring]}: ${UNIT_STATS[RING_SPAWN[ring]].plural}`;
      return [{ kind: 'zone', x, y, half: STRUCT_STATS[ST.Bunker].size / 2 + 1.5, label }];
    },
    done: (c) => !!newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker),
    success: (c) => {
      const at = newBunkerOrdered(c.world, c.tw.human, c.tw.homeBunker);
      const ring = at ? ringAt(at.x, at.y) : 0;
      return `Your Builder is on the way. A bunker in the ${RING_NAMES[ring].toLowerCase()} makes ${UNIT_STATS[RING_SPAWN[ring]].plural}.`;
    },
  },
  {
    id: 'upgrades',
    text: 'Press {4} to open the upgrades.',
    done: (c) => c.host.upgradesOpen(),
    success: () => 'The buttons sit like the keys on your keyboard.',
  },
  {
    id: 'upgrade-buy',
    text: 'Press {W} for stronger weapons. One upgrade helps every soldier you have.',
    nudge: (c) => (c.host.upgradesOpen() ? null : 'Press {4} to open the upgrades again.'),
    enter: (c) => {
      const cost = c.world.upgradeCostFor(c.tw.human, 'weapons');
      if (cost > 0) topUpMinerals(c.world, c.tw.human, cost);
    },
    anchors: () => [{ kind: 'hud', selector: '#cmdcard [data-up="weapons"]' }],
    done: (c) => c.saw('upgrade'),
    success: () => 'Upgrades last all match, also for soldiers you do not have yet.',
  },
  {
    id: 'nuke',
    text: (c) => (c.mem.nukeAt
      ? 'A whole enemy squad, standing close together. You have one nuke: press {3}, then {N}, then {LMB} click the red circle.'
      : 'Your Builder is finishing the bunker. Next up: something bigger.'),
    nudge: (c) => (c.mem.nukeMissed ? 'That missed. Here is another one: click inside the red circle.' : null),
    tasks: [
      { label: '{3} Builder', done: (c) => c.host.selectionHasBuilder() || c.host.inputMode() === 'nuke' || c.saw('nukeBlast') },
      { label: '{N} Nuke', done: (c) => c.host.inputMode() === 'nuke' || c.saw('nukeBlast') },
      { label: '{LMB} Target', done: (c) => c.saw('nukeBlast') },
    ],
    enter: (c) => {
      c.host.closeUpgrades();
      c.mem.nukeAt = null;
      c.mem.nukeMissed = false;
      c.mem.lostToNuke = 0;
      c.mem.nukeKills = 0;
    },
    tick: (c) => {
      const p = c.world.players[c.tw.human];
      if (!c.mem.nukeAt) {
        if (builderBusy(c.world, c.tw.human)) return;
        const [x, y] = TUTORIAL.nukeSpot;
        c.mem.nukeAt = { x, y };
        spawnNukeSquad(c.world, c.tw);
        p.nukes = Math.max(1, p.nukes);
      } else if (c.saw('nukeBlast') && !c.mem.nukeKills && p.nukes === 0) {
        c.mem.nukeMissed = true;
        p.nukes = 1;
      }
    },
    anchors: (c) => (c.mem.nukeAt && !c.mem.nukeKills
      ? [{ kind: 'point', x: c.mem.nukeAt.x, y: c.mem.nukeAt.y, r: NUKE.radius * 0.5, tone: 'danger', label: 'Nuke here' }]
      : []),
    done: (c) => !!c.mem.nukeAt && (c.mem.nukeKills > 0 || countCombat(c.world, ENEMY) === 0),
    success: (c) => {
      if (!c.mem.nukeKills) return 'Your soldiers got them first. Keep the nuke for later.';
      const lost = c.mem.lostToNuke;
      return `${plural(c.mem.nukeKills, 'kill', 'kills')} at once!${lost ? ` It also hit ${plural(lost, 'soldier', 'soldiers')} of your own, so aim with care.` : ' Nukes hurt your own side too, so aim with care.'}`;
    },
  },
  {
    id: 'destroy',
    text: 'Last step: destroy the enemy bunker. Select your army {1}, press {A}, then {LMB} click the ground beside the bunker. They fight its soldiers first, then the bunker.',
    nudge: selectArmyFirst,
    enter: (c) => {
      const eb = c.world.structById(c.tw.enemyBunker);
      if (eb?.alive) {
        eb.maxHp = TUTORIAL.enemyBunkerHp;
        eb.hp = TUTORIAL.enemyBunkerHp;
      }
      spawnDefenders(c.world, c.tw);
    },
    anchors: (c) => {
      const eb = c.world.structById(c.tw.enemyBunker);
      return eb?.alive ? [{ kind: 'point', x: eb.x, y: eb.y, r: eb.half + 1.5, tone: 'enemy', label: 'Enemy bunker' }] : [];
    },
    done: (c) => !c.world.structById(c.tw.enemyBunker)?.alive,
    success: () => 'Bunker destroyed! In a real match, destroy every enemy bunker to win.',
  },
];
