import { BUILD, EXPERT, GARRISON, NUKE, RING_SPAWN, SIEGE, SIM_HZ, ST, STIM, STRUCT_ORDERS, STRUCT_STATS, TURRET, UNIT_STATS, UPGRADES, UT, type StructType } from '../config';
import type { Game } from '../game';
import type { Mode } from '../input/input';
import { nukeIn } from '../render/warnings';
import { cardKey } from '../settings/keys';
import type { StructOrder, Structure } from '../sim/entities';
import { orderKey } from './doing';
import { shortName } from './format';
import { structPicture, type PictureName } from './portraits';

/** Upgrades that show the thing they are about. As a sign, the turret was a mushroom on legs to test players, and its picture was among their favorites. */
const PICTURED: Record<string, Pick<Cell, 'picture' | 'mark'>> = { turretLife: { picture: 'turret', mark: 'time' } };

/** One button of the 5 x 3 command card. */
export interface Cell {
  /** 0 to 14, left to right and top to bottom. Most hotkeys mirror this grid on the keyboard. 15 and 16 stand above it. */
  slot: number;
  /** The original's key for it, which is also its identity. `bound` is the key that works now. */
  key: string;
  bound?: string;
  /** A right-click does the same without the button, so the button shows the mouse instead of its key. */
  mouse?: boolean;
  label: string;
  /** The full name, where the label had to be shorter. */
  title?: string;
  tip: string;
  cost?: number;
  /** What can be spent on it, when that is more than the player has: what an order gives back that this one replaces. */
  purse?: number;
  /** What it builds, or whom an upgrade is for. Other buttons get only a line icon. */
  picture?: PictureName;
  /** What the thing in the picture gets, as a small sign in the corner: it becomes better, there is one more of it, or it lasts longer. */
  mark?: 'upgrade' | 'more' | 'time';
  /** Small text at the bottom instead of a price. */
  note?: string;
  /** Share of a countdown that is left. */
  wait?: number;
  /** Why it cannot be used now. The button stays visible and grey, so players learn it exists. */
  blocked?: string;
  /** What has to be there first, in a word or two. It stands on the button with a lock, in the place of the price. */
  locked?: string;
  /** That word is the place where it can be had: its sign, instead of the lock. */
  from?: 'upgrade';
  /** Not an order but a switch, and whether it is on. */
  flip?: boolean;
  tone?: 'danger' | 'on' | 'done';
  /** What it needs is there now: the note is good news. */
  ready?: boolean;
  id?: string; // upgrade id
  level?: number;
  run: () => void;
  /** The order this button starts, which then waits for a left-click on its target. */
  starts?: Mode;
  /** That order is waiting right now. */
  aiming?: boolean;
  /** Most of the selected are carrying out this order. */
  going?: boolean;
  /** Right-click: switch automatic use on or off. */
  auto?: { on: boolean; toggle: () => void };
}

export type CardView = 'none' | 'army' | 'builder' | 'bunker' | 'depot' | 'building' | 'upgrades' | 'destroy';

const KEYS = 'QWERTASDFGZXCVB';
const slotOf = (key: string) => KEYS.indexOf(key);
/** What is left of each card for the army of a partner who shares control: like `SHARED_ORDERS`, by key. */
const SHARED_KEYS: Partial<Record<CardView, string>> = { army: 'MSHPAZD', builder: 'MS', bunker: 'YSDT' };
/** What has to be there first, as short as it stands on a button: "Needs an elite bunker" is "elite", like the order that makes one. */
const first = (why: string): string => (why.startsWith('Needs') ? why.replace(/^Needs (an? )?| bunker$| or .*/g, '') : '');
const sameMode = (a: Mode, b: Mode) => a.kind === b.kind && (a.kind !== 'build' || b.kind !== 'build' || a.struct === b.struct);

/** Builds the buttons for whatever is selected. Positions and keys follow the original's command card. */
export class CommandCard {
  /** Asking for confirmation before blowing up a building of one's own. */
  confirmDestroy = false;

  constructor(private g: Game, private isUpgrades: () => boolean, private notice: (msg: string) => void) {}

  view(): CardView {
    const g = this.g;
    if (this.isUpgrades()) return 'upgrades';
    if (g.subgroup !== null) return g.subgroup === UT.Builder ? 'builder' : 'army';
    if (g.selectionHasBuilder()) return 'builder';
    if (g.selectionHasArmy()) return 'army';
    if (!g.selStructs.size) return 'none';
    if (this.confirmDestroy) return 'destroy';
    if (g.selectedBunkers().length) return 'bunker';
    return this.structs().some((s) => s.type === ST.Depot) ? 'depot' : 'building';
  }

  cells(): Cell[] {
    const view = this.view();
    const { mode } = this.g.input;
    const all = this.build();
    const cells = this.g.mine(this.g.focus) ? all : all.filter((c) => SHARED_KEYS[view]?.includes(c.key));
    const going = this.going(view);
    return cells.map((c) => ({ ...c, bound: cardKey(view, c.key), aiming: !!c.starts && sameMode(c.starts, mode), going: c.key === going }));
  }

  /** The key of what more than half of those on this card are doing. */
  private going(view: CardView): string | undefined {
    const g = this.g;
    const who = view === 'army' ? g.selectedArmy() : view === 'builder' ? g.selectedBuilders() : [];
    const count = new Map<string, number>();
    for (const id of who) {
      const key = orderKey(g.world.units[id], g.world);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    return [...count].find(([, n]) => 2 * n > who.length)?.[0];
  }

  /** For buttons whose order needs a target. */
  private aim(starts: Mode): Pick<Cell, 'starts' | 'run'> {
    return { starts, run: () => this.g.input.setMode(starts) };
  }

  private build(): Cell[] {
    switch (this.view()) {
      case 'army': return this.army();
      case 'builder': return this.builder();
      case 'bunker': return this.bunker();
      case 'depot': return [this.structOrder('depot', slotOf('X'), 'X', 'Expand', `Your army has room for ${STRUCT_ORDERS.depot.supply} more soldiers. The cache is tougher, and you may have one more Howitzer at a time.`), ...this.common()];
      case 'building': return this.common();
      case 'upgrades': return this.upgrades();
      case 'destroy': return this.destroy();
      default: return [];
    }
  }

  private structs(): Structure[] {
    return [...this.g.selStructs].map((id) => this.g.world.structures[id]);
  }

  private stop(): Cell {
    return { slot: 1, key: 'S', label: 'Stop', tip: 'Drop the current order.', run: () => this.g.commandStop() };
  }

  private army(): Cell[] {
    const g = this.g;
    const p = g.world.players[g.focus];
    const cells: Cell[] = [
      { slot: 0, key: 'M', mouse: true, label: 'Move', tip: `Right-click the ground to move without stopping to fight. Right-click an enemy to attack only that one. Right-click your own bunker to go inside. Hold {Shift} to give several orders in a row. {move} and a left-click moves to exactly that spot.`, ...this.aim({ kind: 'move' }) },
      this.stop(),
      { slot: 2, key: 'H', label: 'Hold', tip: 'Stand still. Shoot what comes into range, but never chase.', run: () => g.commandStop(true, g.input.shift) },
      { slot: 3, key: 'P', label: 'Patrol', tip: 'Then left-click the ground: they walk back and forth and fight everything on the way. Hold {Shift} to add stops.', ...this.aim({ kind: 'patrol' }) },
      { slot: 4, key: 'A', label: 'Attack', tip: 'Then left-click the ground: they walk there and fight everything on the way.', ...this.aim({ kind: 'attack' }) },
    ];
    const types = g.subgroup !== null ? [g.subgroup] : g.selectedArmy().map((id) => g.world.units[id].type);
    const chem = types.includes(UT.Trooper) || types.includes(UT.Brute);
    if (chem && p.level('stim')) {
      cells.push({
        slot: slotOf('Z'), key: 'Z', label: 'Surge', tip: `Troopers and Brutes pay ${STIM.hpCost} health to move and shoot 30% faster for ${STIM.duration} seconds.`,
        run: () => g.commandStim(),
      });
    }
    if (types.includes(UT.Howitzer)) {
      const deploy = g.deployNext();
      const moving = g.selectedHowitzers().map((id) => g.world.units[id]).find((u) => u.siege !== u.siegeGoal);
      const D = SIEGE.deployed;
      cells.push({
        slot: slotOf('D'), key: 'D', label: deploy ? 'Deploy' : 'Pack up', wait: moving && Math.abs(moving.siegeGoal - moving.siege),
        tip: deploy ? `Dig in and raise the gun: range ${D.range} instead of ${SIEGE.mobile.range} and huge damage to buildings. It cannot move or hit anything closer than ${Math.round(D.minRange)}.`
          : 'Fold the gun so the Howitzer can drive again. A move order does this for you.',
        run: () => g.commandDeploy(),
      });
    }
    return cells;
  }

  private builder(): Cell[] {
    const g = this.g;
    const w = g.world;
    const p = w.players[g.focus];
    const noElite = w.hasEliteBunker(g.focus) ? '' : 'Needs an elite bunker';
    const purse = p.minerals + Math.max(0, ...g.selectedBuilders().map((id) => w.reserved(w.units[id])));
    const build = (type: StructType): Cell => {
      const st = STRUCT_STATS[type];
      const wait = type === ST.Turret ? Math.max(0, Math.min(...g.selectedBuilders().map((id) => (w.units[id].turretReady - w.tick) / SIM_HZ))) : 0;
      const missing = w.requirementError(g.focus, type);
      return {
        slot: type === ST.GunSite ? 7 : slotOf(st.hotkey), key: st.hotkey, label: shortName(type), title: st.name, tip: st.blurb, cost: st.cost, purse, picture: structPicture(type),
        blocked: missing || (wait ? `Next turret in ${Math.ceil(wait)}s` : ''), locked: first(missing), note: wait ? `${Math.ceil(wait)}s` : undefined, wait: wait / TURRET.cooldown,
        starts: { kind: 'build', struct: type },
        run: () => {
          if (!this.canPay(st.cost, purse)) return;
          g.input.setMode({ kind: 'build', struct: type });
          if (type === ST.Bunker) g.action('placed');
        },
      };
    };
    return [
      { slot: 0, key: 'M', mouse: true, label: 'Move', tip: `Right-click the ground to move. Right-click a damaged or unfinished building to repair or finish it, or a damaged Howitzer. {move} and a left-click moves to exactly that spot.`, ...this.aim({ kind: 'move' }) },
      this.stop(),
      {
        slot: 3, key: 'R', label: 'Repair', tip: 'Then left-click a building or a Howitzer. Repairs cost a little. Right-click this button to repair automatically.',
        ...this.aim({ kind: 'repair' }), auto: { on: p.autoRepair, toggle: () => { g.act({ t: 'autoRepair', player: g.focus, on: !p.autoRepair }); } },
      },
      build(ST.GunSite), build(ST.Bunker), build(ST.Depot), build(ST.Sensor), build(ST.Shield), build(ST.Turret),
      {
        slot: 8, key: 'E', label: '+1 Builder', title: 'Another Builder', picture: 'worker', mark: 'more', cost: BUILD.extraBuilderCost, tip: 'A second Builder. A dead Builder always comes back free, so this one stays with you too.',
        blocked: noElite, locked: first(noElite),
        run: () => {
          const b = g.selectedBuilders()[0];
          if (b !== undefined && !g.act({ t: 'extraBuilder', player: g.focus, builder: b })) g.audio?.error();
        },
      },
      {
        slot: 9, key: 'N', label: 'Nuke', tone: 'danger', picture: 'nuke', locked: p.nukes || p.nukeArm ? undefined : 'Upgrades', from: 'upgrade', ...this.nuke(),
        tip: `Then left-click a target. The Builder walks into range and it goes off${NUKE.warning > 0 ? ` after ${NUKE.warning} seconds` : ' at once'}. Kills all soldiers in the middle and hits <b>your own side too</b>.${p.nukes ? ` Everyone starts with one; another costs ${NUKE.cost} in the upgrades ({upgrades} {buyNuke}).` : ''}`,
        blocked: p.nukes ? '' : p.nukeArm ? w.buyNukeError(g.focus) : `No nuke. Buy one for ${NUKE.cost}: {upgrades} {buyNuke}`, ...this.aim({ kind: 'nuke' }),
      },
    ];
  }

  private bunker(): Cell[] {
    const g = this.g;
    const w = g.world;
    const bunkers = this.structs().filter((s) => s.type === ST.Bunker);
    const inside = bunkers.flatMap((s) => w.garrisonOf(s));
    const cap = w.garrisonCapacity(g.focus);
    const rally: Cell = { slot: 0, key: 'Y', mouse: true, label: 'Rally', tip: `Right-click the ground: new soldiers walk there, fighting on the way. Right-click one of your units: they follow it and do not fight. Each bunker has its own rally point. Hold {Shift} to add up to 5 stops.`, ...this.aim({ kind: 'rally' }) };
    if (!bunkers.some((s) => s.built)) return [rally, ...this.common()];
    const cells: Cell[] = [
      rally,
      {
        slot: slotOf('S'), key: 'S', label: 'Load', note: `${inside.length}/${cap * bunkers.filter((s) => s.built).length}`, tip: 'Then left-click a soldier: it goes inside and shoots out, safe from harm. Or select soldiers and right-click the bunker.',
        blocked: bunkers.some((s) => s.built && w.garrisonOf(s).length < cap) ? '' : 'No room inside', ...this.aim({ kind: 'load' }),
      },
      {
        slot: slotOf('D'), key: 'D', label: 'Unload', blocked: inside.length ? '' : `Empty. Select soldiers and right-click the bunker: up to ${cap} shoot from inside, out of harm's way`,
        tip: `Everyone out. Soldiers inside cannot be hit and shoot ${GARRISON.rangeBonus} farther.`, run: () => g.commandUnload(),
      },
    ];
    if (w.players[g.focus].level('stim') && inside.some((u) => u.type === UT.Trooper || u.type === UT.Brute)) {
      cells.push({
        slot: slotOf('T'), key: 'T', label: 'Surge', tip: 'Surge for the soldiers inside.',
        run: () => g.act({ t: 'stim', player: g.focus, units: inside.map((u) => u.id) }),
      });
    }
    const rows = bunkers.map((s) => UNIT_STATS[RING_SPAWN[s.ring]].plural);
    const what = new Set(rows).size === 1 ? rows[0] : 'soldiers';
    const E = STRUCT_ORDERS.elite;
    // a bunker is elite for good, and only a retired one can reopen
    if (!bunkers.every((s) => s.elite)) cells.push(this.structOrder('elite', slotOf('Z'), 'Z', 'Elite', `Makes stronger ${what} from now on, and unlocks the Howitzer. Takes ${E.time} seconds. Needs ${E.needBunkers} bunkers.`));
    if (!bunkers.every((s) => s.retired)) cells.push(this.structOrder('retire', slotOf('C'), 'C', 'Retire', `You pay ${STRUCT_ORDERS.retire.cost}: this bunker stops making soldiers, and there is room for ${STRUCT_ORDERS.retire.supply} more from the others. Good for old outer bunkers.`));
    if (bunkers.some((s) => s.retired)) cells.push(this.structOrder('unretire', slotOf('V'), 'V', 'Reopen', 'Back to making soldiers.'));
    return [...cells, ...this.common()];
  }

  /** An order for the best fitting selected building: one per press, so a group never spends everything at once. */
  private structOrder(order: StructOrder, slot: number, key: string, label: string, tip: string): Cell {
    const g = this.g;
    const w = g.world;
    const type = order === 'depot' ? ST.Depot : ST.Bunker;
    const all = this.structs().filter((s) => s.type === type);
    const fit = all.filter((s) => !w.structOrderError(s, order)).sort((a, b) => (order === 'elite' ? b.ring - a.ring : a.ring - b.ring) || a.id - b.id);
    const cost = STRUCT_ORDERS[order].cost;
    const blocked = fit.length || !all.length ? '' : w.structOrderError(all[0], order);
    const better = order === 'elite' || order === 'depot';
    return {
      slot, key, label, cost, blocked, locked: first(blocked), picture: better ? structPicture(type, order === 'elite') : undefined, mark: better ? 'upgrade' : undefined,
      tip: tip + (all.length > 1 ? ' With several selected, each press orders one.' : ''),
      run: () => {
        if (!this.canPay(cost) || !fit.length) return;
        if (g.act({ t: 'structOrder', player: g.focus, struct: fit[0].id, order })) g.audio?.order();
      },
    };
  }

  /** Cancel and self-destruct, for any building. */
  private common(): Cell[] {
    const g = this.g;
    const list = this.structs();
    const busy = list.filter((s) => !s.built || s.morph);
    const pct = Math.round(BUILD.cancelRefund * 100);
    if (busy.length) {
      return [{ slot: slotOf('B'), key: 'B', label: 'Cancel', tone: 'danger', tip: `Stop the work and get ${pct}% back.`, run: () => g.act({ t: 'cancelStruct', player: g.focus, struct: busy[0].id }) }];
    }
    return list.length === 1
      ? [{ slot: slotOf('G'), key: 'G', label: 'Blow up', tone: 'danger', tip: 'Destroy your own building. No refund. Asks first.', blocked: this.g.world.selfDestructError(list[0]), run: () => { this.confirmDestroy = true; } }]
      : [];
  }

  private destroy(): Cell[] {
    const s = this.structs()[0];
    return [
      { slot: slotOf('Z'), key: 'Z', label: 'Yes', tone: 'danger', tip: 'Destroy it. No refund.', run: () => { this.confirmDestroy = false; this.g.act({ t: 'selfDestruct', player: this.g.focus, struct: s.id }); } },
      { slot: slotOf('B'), key: 'B', label: 'No', tip: 'Keep it.', run: () => { this.confirmDestroy = false; } },
    ];
  }

  private upgrades(): Cell[] {
    const g = this.g;
    const w = g.world;
    const p = w.players[g.focus];
    const cells: Cell[] = UPGRADES.map((def) => {
      const level = p.level(def.id);
      const full = level >= def.maxLevel;
      const blocked = full ? '' : w.upgradeBlocked(g.focus, def.id);
      return {
        slot: slotOf(def.key), key: def.key, id: def.id, label: def.name, level: def.maxLevel > 1 ? level : undefined, ...PICTURED[def.id],
        cost: full ? undefined : w.upgradeCostFor(g.focus, def.id), note: full ? 'done' : undefined, tone: full ? 'done' : undefined,
        blocked, locked: first(blocked),
        tip: `${def.blurb}${def.maxLevel > 1 ? `<br>Level ${level} of ${def.maxLevel}. Right-click to keep buying it automatically.` : ''}`,
        run: () => { if (!full) g.hud?.buyUpgrade(def.id); },
        auto: full || def.maxLevel === 1 ? undefined : { on: p.autoBuy.has(def.id), toggle: () => { g.act({ t: 'autoBuy', player: g.focus, id: def.id, on: !p.autoBuy.has(def.id) }); } },
      };
    });
    return cells;
  }

  /** How far the player's nuke is, the same on both of its keys: on the way, in hand, or bought and not ready yet. */
  private nuke(): Pick<Cell, 'note' | 'ready' | 'wait'> {
    const { nukes, nukeArm } = this.g.world.players[this.g.focus];
    const [called] = this.g.nukesCalled();
    if (called) return { note: `in ${nukeIn(called, this.g.world)}s` };
    if (nukes) return { note: 'ready', ready: true };
    return nukeArm ? { note: `${Math.ceil(nukeArm / SIM_HZ)}s`, wait: nukeArm / (NUKE.armTime * SIM_HZ) } : {};
  }

  /** What stands above the grid while the upgrades are open, because they fill all fifteen squares. */
  extras(): Cell[] {
    return this.g.scenario?.hidesExpert ? [this.nukeCell()] : [this.nukeCell(), this.expertCell()];
  }

  private nukeCell(): Cell {
    const g = this.g;
    const { nukeArm, nukes } = g.world.players[g.focus];
    return {
      slot: 15, key: 'N', bound: cardKey('upgrades', 'N'), label: nukes || nukeArm ? 'Nuke' : 'Buy nuke', picture: 'nuke', cost: NUKE.cost,
      ...this.nuke(),
      tip: `Your Builder calls it ({builder}, then {nuke}). Takes ${NUKE.armTime} seconds to get ready. You can hold one at a time.`,
      blocked: g.world.buyNukeError(g.focus),
      run: () => { if (this.canPay(NUKE.cost)) g.act({ t: 'buyNuke', player: g.focus }); },
    };
  }

  /** Free, once per match, and for good. */
  private expertCell(): Cell {
    const g = this.g;
    const on = g.world.players[g.focus].expert;
    return {
      slot: 16, key: 'K', bound: cardKey('upgrades', 'K'), label: 'Expert', flip: on, tone: on ? 'done' : undefined,
      tip: `For experienced players. Supply caches and elite bunkers no longer need ${BUILD.depotNeedsBunkers} bunkers, and you may build on the tile kept free for a Howitzer. Most players do better with a second bunker first. Cannot be switched off. Starts on by itself after ${EXPERT.afterMatches} matches.`,
      run: () => { if (!on) g.act({ t: 'expert', player: g.focus }); },
    };
  }

  private canPay(cost: number, purse = this.g.world.players[this.g.focus].minerals): boolean {
    if (purse >= cost) return true;
    this.notice(`Not enough minerals (${cost} needed)`);
    this.g.audio?.error();
    return false;
  }
}
