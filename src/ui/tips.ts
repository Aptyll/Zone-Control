import { AI, COACH, CRYSTALS, MAP, NUKE, ST, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TIPS, TRADE, UPGRADES, UT, type StructType } from '../config';
import { underFire } from '../input/groups';
import { ALT, buildKey } from '../settings/keys';
import type { Ping } from '../render/minimap';
import { TEAM_HUD } from '../render/palette';
import { Order, type SimEvent, type Structure } from '../sim/entities';
import type { World } from '../sim/world';
import { FightWatch, affords, type Culprit, type Goal, type Loss, type Need } from './coach';
import { number } from './format';
import type { IconName } from './icons';
import { markRead, timesRead } from './learned';
import type { PictureName } from './portraits';

/** What the tips need to know about the game around the simulation. Tests pass a fake. */
export interface TipHost {
  readonly human: number;
  /** The computer players are on Easy, where an early attack on a bunker works (`AI.easy.early`). */
  readonly easy?: boolean;
  name(player: number): string;
  /** Soldiers in the current selection. */
  selected(): number;
}

export interface TipCtx {
  readonly w: World;
  readonly me: number;
  readonly host: TipHost;
  /** True once the player did this in the current match (an action name or an event seen by the tips). */
  did(name: string): boolean;
  /** The same, since this tip appeared. */
  just(name: string): boolean;
  /** Why the last fight was lost, or null. */
  readonly loss: Loss | null;
  /** The report on it that is up right now. */
  readonly told?: Loss | null;
  /** What the player was told to wait for after a lost fight. */
  readonly goal?: Goal | null;
  /** Armies lost in a row without an enemy bunker falling. */
  readonly losses: number;
  /** An enemy bunker that was repaired after the player's army had shot at it. They have seen both. */
  readonly mended?: Structure | null;
}

/** The picture in front of a tip, so that it can be guessed before it is read. `foe`: in the color of an enemy. */
export type Subject = { show: PictureName; foe?: boolean } | { sign: IconName } | 'partner' | Culprit;

export interface TipDef {
  id: string;
  about: Subject | ((c: TipCtx) => Subject);
  /** {army} and other action names from settings/keys.ts become keycaps, {LMB} and {RMB} the mouse, <b> is allowed. An order comes after the key of who gets it: without soldiers selected, {attack} is another button or none. Two lines at most, for somebody in a fight: 105 letters, or 60 under a heading. */
  text: (c: TipCtx) => string;
  /** What there has to be enough of first. It is counted beside the words, so they have to be shorter: 48 letters in a line. */
  needs?: (c: TipCtx) => Need | null | undefined;
  ready: (c: TipCtx) => boolean;
  /** Closes the tip. A tip that is done before it was ever shown stays away. */
  done: (c: TipCtx) => boolean;
  /** Whether it is still true. When not, it goes away and may come back later. */
  still?: (c: TipCtx) => boolean;
  /** The most real seconds it stays: for the first steps, and for somebody who is doing what it says. Else it goes once it was read. */
  seconds: number;
  /** The tutorial teaches this one. */
  basic?: boolean;
  /** Takes the place of a calmer tip. */
  urgent?: boolean;
  /** Its moment is now: it goes before the other calm ones and does not wait for the long pause. */
  timely?: (c: TipCtx) => boolean;
  /** It helps in the middle of a battle. All others wait for its end, because then nobody has eyes for them. */
  battle?: (c: TipCtx) => boolean;
  /** Something went wrong: the block of its picture is red. */
  trouble?: (c: TipCtx) => boolean;
  /** Can come back in the same match and in later ones. */
  repeats?: boolean;
  /** Small heading. */
  label?: string;
  /** CSS selector of what it talks about, if that is no key. The HUD finds the keys in the words itself (`nextKey`). */
  glow?: string;
  /** Spots that flash on the minimap as long as it is there. */
  pings?: (c: TipCtx) => Array<Omit<Ping, 'age'>>;
}

/**
 * A lost fight told the player what to wait for. That tip is long gone when it is there: in computer matches an army took 32 to
 * 151 seconds to come back. So another one comes then and says what to press, but not later than this many game seconds.
 */
const PATIENCE = 120;

const minerals = (c: TipCtx) => c.w.players[c.me].minerals;
/** How many there are of what a tip waits for, as at the top right of the screen. */
const have = (c: TipCtx, { of }: Need) => Math.floor(of === 'minerals' ? minerals(c) : c.w.players[c.me].supplyUsed);
const soldierLevels = (c: TipCtx) => UPGRADES.reduce((n, u) => n + c.w.players[c.me].level(u.id), 0);
const army = (c: TipCtx) => c.w.units.reduce((n, u) => n + (u.alive && u.owner === c.me && u.type < UT.Howitzer ? 1 : 0), 0);
const full = (c: TipCtx) => c.w.players[c.me].supplyUsed >= c.w.players[c.me].supplyCap;
/** The player's soldiers are in a battle with others. */
const inBattle = (c: TipCtx) => c.w.units.reduce((n, u) => n + (u.alive && u.owner === c.me && u.type < UT.Howitzer && u.target >= 0 && !u.targetIsStruct ? 1 : 0), 0) >= TIPS.battle;
/** Many new soldiers are not in the group that the player commands. */
const leftBehind = (c: TipCtx) => army(c) - c.host.selected() >= TIPS.leftBehind;
const nearlyFull = (c: TipCtx) => c.w.players[c.me].supplyUsed >= c.w.players[c.me].supplyCap * TIPS.nearlyFull;
/** Most of the soldiers stand around at home, or wherever they are. */
const idle = (c: TipCtx) => !attacking(c) && c.w.units.reduce((n, u) => n + (u.alive && u.owner === c.me && u.type < UT.Howitzer ? (u.order === Order.Idle ? 1 : -1) : 0), 0) > 0;
/** In the first minutes a full army fights in the middle, unless the others are easy: `plan` says why. */
const tooEarly = (c: TipCtx) => !c.host.easy && c.w.time < TIPS.planUntil && c.w.players[c.me].bunkerCount < 2;
/** The partner has clearly less, and never sent the player any. */
const partnerPoorer = (c: TipCtx) => !c.did('gift') && minerals(c) >= TRADE.step && c.w.partners(c.me).some((p) => p.alive && p.minerals < minerals(c) - TRADE.step);
const SECOND: Need = { of: 'minerals', need: STRUCT_STATS[ST.Bunker].cost };
const BUNKER = number(SECOND.need);
/** A bunker that flashes on the minimap. */
const lit = (of: Structure) => ({ x: of.x, y: of.y, color: TEAM_HUD[of.owner], of });
/** An enemy bunker that is being built, while that is still early enough to stop it, and that the player's army is not at yet. They have seen it, or see it `now`. */
const site = (c: TipCtx, now = false) => c.w.structures.find((s) => {
  if (!s.alive || s.built || s.type !== ST.Bunker || s.progress >= TIPS.siteUntil || c.w.allied(s.owner, c.me)) return false;
  const seen = c.w.structVisibilityFor(c.me, s);
  return (now ? seen === 1 : seen > 0) && !isAt(c, c.me, s);
});
const owns = (c: TipCtx, type: StructType) => c.w.structures.some((s) => s.alive && s.owner === c.me && s.type === type);

/** A visible knot of enemy soldiers that a nuke would hit, away from the player's own side. */
function crowd(c: TipCtx): { x: number; y: number; color: string } | null {
  const foes = c.w.units.filter((u) => u.alive && u.type !== UT.Builder && u.inside < 0 && !c.w.allied(u.owner, c.me) && c.w.unitVisibleTo(c.me, u));
  if (foes.length < TIPS.nukeCrowd) return null;
  for (let i = 0; i < foes.length; i += 5) {
    const near = foes.filter((u) => Math.hypot(u.x - foes[i].x, u.y - foes[i].y) < TIPS.nukeRadius);
    if (near.length < TIPS.nukeCrowd) continue;
    const { x, y, owner } = foes[i];
    if (!c.w.units.some((u) => u.alive && c.w.allied(u.owner, c.me) && Math.hypot(u.x - x, u.y - y) < NUKE.radius)) return { x, y, color: TEAM_HUD[owner] };
  }
  return null;
}

/** Whether this player has a real group of soldiers at a building. */
const isAt = (c: TipCtx, player: number, s: Structure): boolean =>
  c.w.units.filter((u) => u.alive && u.owner === player && u.type !== UT.Builder && Math.hypot(u.x - s.x, u.y - s.y) < TIPS.atRadius).length >= TIPS.atLeast;
/** The enemy bunkers the player's side has seen. */
const knownBunkers = (c: TipCtx) => c.w.structures.filter((s) => s.alive && s.type === ST.Bunker && !c.w.allied(s.owner, c.me) && c.w.structVisibilityFor(c.me, s) > 0);
/** The partner could still be called to a known enemy bunker, and is not at one already. */
const partnerAway = (c: TipCtx) => { const all = knownBunkers(c); return all.length > 0 && c.w.partners(c.me).some((p) => p.alive && !all.some((s) => isAt(c, p.id, s))); };
const attacking = (c: TipCtx) => knownBunkers(c).some((s) => isAt(c, c.me, s));
/** The enemy bunkers on the map: where everybody starts, and those the player's side has seen. */
const targets = (c: TipCtx) => c.w.structures.filter((s) => s.alive && s.type === ST.Bunker && !c.w.allied(s.owner, c.me) && (s.id < c.w.players.length || c.w.structVisibilityFor(c.me, s) > 0)).map(lit);
/** Where to click on the minimap with a full army, and the spots that flash there. */
const goal = (c: TipCtx) => (tooEarly(c) ? 'the <b>middle</b> of' : 'an <b>enemy bunker</b> on');
const goals = (c: TipCtx) => (tooEarly(c) ? [{ x: MAP.size / 2, y: MAP.size / 2, color: '#dee6f0' }] : targets(c));

/** The enemy start bunker closest to the player's own. Where everybody starts is no secret. */
function nearestBunker(c: TipCtx): Structure | null {
  const home = c.w.structures.find((s) => s.alive && s.owner === c.me && s.type === ST.Bunker);
  const far = (s: Structure) => Math.hypot(s.x - home!.x, s.y - home!.y);
  const foes = c.w.structures.filter((s) => s.alive && s.type === ST.Bunker && !c.w.allied(s.owner, c.me) && s.id < c.w.players.length);
  return home ? foes.sort((a, b) => far(a) - far(b))[0] ?? null : null;
}

/** The base is quiet, and part of the army stands at a bunker of the player's that nobody is inside. */
const roomAtHome = (c: TipCtx) => !c.w.structures.some((s) => s.alive && s.owner === c.me && underFire(s, c.w.tick)) &&
  c.w.structures.some((s) => s.alive && s.built && s.owner === c.me && s.type === ST.Bunker && !c.w.garrisonOf(s).length && isAt(c, c.me, s));

/** A bunker of the player's that was damaged in a fight that is over, while the Builder has nothing to do. */
const worn = (c: TipCtx) => (!c.w.players[c.me].autoRepair && c.w.units.some((u) => u.alive && u.owner === c.me && u.type === UT.Builder && u.order === Order.Idle)
  ? c.w.structures.find((s) => s.alive && s.built && s.owner === c.me && s.type === ST.Bunker && s.hp < s.maxHp * TIPS.worn && !underFire(s, c.w.tick)) : undefined);

/** The crystal closest to home that the player can see. */
const crystal = (c: TipCtx) => c.w.crystals.find((k) => c.w.fog.isVisible(c.me, k.x, k.y));

/** First match wins, so the order is the priority. */
export const TIP_LIST: TipDef[] = [
  {
    id: 'loss', about: (c) => c.loss?.by ?? { show: 'trooper' }, urgent: true, battle: (c) => !!c.loss?.now, trouble: (c) => !c.loss?.fair, repeats: true, seconds: 14,
    ready: (c) => c.loss !== null, still: (c) => !c.goal || have(c, c.goal) < c.goal.need, done: (c) => !!c.told?.follow && c.just(c.told.follow), needs: (c) => c.goal, text: (c) => c.loss?.text ?? '',
  },
  {
    // what that one told the player to wait for is there
    id: 'now', about: (c) => (c.goal?.of === 'minerals' ? c.goal.about : { show: 'trooper' }), urgent: true, repeats: true, seconds: 20,
    ready: (c) => !!c.goal && have(c, c.goal) >= c.goal.need && (c.goal.of === 'minerals' || idle(c)),
    still: (c) => !!c.goal && (c.goal.of === 'minerals' ? have(c, c.goal) >= c.goal.need : nearlyFull(c) && idle(c)), done: (c) => c.goal?.of === 'soldiers' && c.just('attack'),
    pings: (c) => (c.goal?.of === 'soldiers' ? goals(c) : []),
    text: (c) => (c.goal?.of === 'minerals' ? c.goal.then : `<strong>Attack with all ${c.goal?.need} soldiers: {army} {attack}</strong> Then {LMB} click ${goal(c)} the minimap.`),
  },
  {
    id: 'attacked', about: { show: 'bunker' }, label: 'Your base is under attack', urgent: true, battle: () => true, trouble: () => true, seconds: 12,
    ready: (c) => c.just('attacked') && c.w.structures.some((s) => s.alive && s.owner === c.me && underFire(s, c.w.tick)), done: (c) => c.just('attack'),
    text: () => 'Press {bunkers} twice, then {army} {attack} and {LMB} click the attackers.',
  },
  {
    id: 'focus', about: { sign: 'attack' }, urgent: true, battle: () => true, seconds: 14,
    ready: (c) => c.just('focus'), done: (c) => c.just('attack'),
    text: () => 'They shoot <b>only the bunker</b> now. Press {army} {attack} and {LMB} click the <b>ground beside it</b> to fight its soldiers first.',
  },
  {
    id: 'army', about: { show: 'trooper' }, basic: true, battle: () => true, seconds: 60,
    ready: () => true, done: (c) => c.did('army'),
    text: () => 'Your bunker makes soldiers <b>for free</b>. Press {army} to select them all.',
  },
  {
    id: 'attack', about: { sign: 'attack' }, basic: true, battle: () => true, seconds: 60,
    ready: (c) => c.did('army'), done: (c) => c.did('attack'),
    text: () => 'Press {army} {attack}, then {LMB} click a spot. They fight everyone on the way.',
  },
  {
    id: 'upgrade', about: { sign: 'weapons' }, seconds: 40,
    ready: (c) => minerals(c) >= UPGRADES[1].baseCost, still: (c) => minerals(c) >= UPGRADES[1].baseCost, done: (c) => c.did('upgrade'),
    text: () => 'Press {upgrades} {up-weapons}: more damage for <b>all</b> your soldiers.',
  },
  {
    id: 'goal', about: { show: 'bunker', foe: true }, seconds: 14,
    ready: (c) => c.w.time >= TIPS.goalAt, done: () => false,
    pings: targets,
    text: () => '<b>Destroy every enemy bunker</b> to win. They flash on the minimap.',
  },
  {
    id: 'gather', about: { show: 'trooper' }, seconds: 20, glow: '.res:has(#supply)',
    ready: (c) => c.w.time < TIPS.gatherUntil && army(c) < c.w.players[c.me].supplyCap * TIPS.gatherBelow, done: full,
    needs: (c) => ({ of: 'soldiers', need: c.w.players[c.me].supplyCap }),
    text: (c) => `Half an army dies fast. Wait about a minute, until you have <b>${c.w.players[c.me].supplyCap}</b> soldiers.`,
  },
  {
    id: 'plan', about: { sign: 'attack' }, seconds: 16,
    ready: (c) => !c.host.easy && c.w.time >= TIPS.planAt && c.w.time < TIPS.planUntil && c.w.players[c.me].bunkerCount < 2, done: () => false,
    text: () => 'Fight in the <b>middle</b> first: every kill pays minerals. The enemy corners are too strong for now.',
  },
  {
    id: 'nuke', about: { show: 'nuke' }, battle: () => true, seconds: 20,
    ready: (c) => c.w.time >= TIPS.nukeFrom && c.w.players[c.me].nukes > 0 && !!crowd(c), done: (c) => c.did('nuke'),
    pings: (c) => { const k = crowd(c); return k ? [k] : []; },
    text: () => '<b>Nuke</b> the crowd flashing on the minimap: press {builder} {nuke} and {LMB} click it. Your Builder has to walk close.',
  },
  {
    id: 'first', about: { show: 'bunker', foe: true }, seconds: 30, glow: '.res:has(#supply)',
    ready: (c) => !!c.host.easy && c.w.time < AI.easy.early.until && full(c) && !attacking(c), still: (c) => !attacking(c) && army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow, done: (c) => c.did('bunkerFell'),
    pings: (c) => { const b = nearestBunker(c); return b ? [lit(b)] : []; },
    text: () => 'Your army is <b>full</b>: press {army} {attack}, {LMB} click beside the <b>bunker</b> flashing on the minimap, and stay until it falls.',
  },
  {
    id: 'full', about: { show: 'trooper' }, seconds: 25,
    ready: (c) => full(c) && idle(c), still: (c) => nearlyFull(c) && idle(c), done: (c) => c.just('attack'), pings: goals, glow: '.res:has(#supply)',
    text: (c) => `Your army is <b>full</b>, so no new soldiers come. Press {army} {attack} and {LMB} click ${goal(c)} the minimap.`,
  },
  {
    id: 'site', about: { show: 'bunker', foe: true }, seconds: 20, timely: () => true,
    ready: (c) => !!site(c, true) && army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow, still: (c) => !!site(c), done: (c) => c.just('attack'),
    pings: (c) => { const s = site(c); return s ? [lit(s)] : []; },
    text: () => 'An enemy builds a <b>new bunker</b>: it flashes on the minimap. Press {army} {attack} and {LMB} click it while it is weak.',
  },
  {
    // a test player found out by chance that all their work on it was gone
    id: 'mended', about: { show: 'builder', foe: true }, seconds: 14, timely: () => true,
    ready: (c) => !!c.mended?.alive, done: () => false, pings: (c) => (c.mended ? [lit(c.mended)] : []),
    text: () => 'An enemy Builder <b>repaired the bunker</b> you shot at. Stay until it falls, or shoot the Builder first.',
  },
  {
    id: 'partner', about: 'partner', seconds: 14,
    ready: (c) => c.w.partners(c.me).length > 0 && c.w.time >= TIPS.partnerAt, done: () => false, glow: '.team.own, .mate.on',
    text: (c) => `<b>${c.host.name(c.w.partners(c.me)[0].id)}</b> is your partner, and you win together. Attack side by side: you are twice as strong.`,
  },
  {
    id: 'signal', about: 'partner', seconds: 25,
    ready: (c) => army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow && partnerAway(c), still: partnerAway,
    done: (c) => c.did('signal'),
    text: (c) => `Hold <kbd>${ALT}</kbd> and {LMB} click an enemy bunker to call <b>${c.host.name(c.w.partners(c.me)[0].id)}</b> there.`,
  },
  {
    id: 'stuck', about: { sign: 'repeat' }, seconds: 20,
    ready: (c) => c.losses >= COACH.stuckAfter && !attacking(c), done: (c) => c.w.players[c.me].bunkerCount < 2 && minerals(c) >= SECOND.need,
    needs: (c) => (c.w.players[c.me].bunkerCount < 2 ? SECOND : null),
    text: (c) => (c.w.players[c.me].bunkerCount < 2
      ? `<strong>Save ${BUNKER} minerals for a second bunker</strong> Two bunkers make soldiers twice as fast.`
      : '<strong>Strike while they fight somebody else</strong> You lost one army after another. Take a full one along.'),
  },
  {
    id: 'crystal', about: { sign: 'minerals' }, seconds: 25,
    ready: (c) => !!crystal(c), still: (c) => !!crystal(c), done: (c) => c.did('crystal'),
    pings: (c) => { const k = crystal(c); return k ? [{ x: k.x, y: k.y, color: CRYSTALS[k.kind].color }] : []; },
    text: (c) => { const k = crystal(c); return `A <b>crystal</b> flashes on the minimap: {LMB} click one soldier, then {RMB} right-click the crystal for <b>${k ? CRYSTALS[k.kind].value : CRYSTALS[0].value} minerals</b>.`; },
  },
  {
    id: 'again', about: { show: 'trooper' }, seconds: 14,
    ready: (c) => c.did('attack') && c.host.selected() > 0 && leftBehind(c), done: (c) => c.just('army'),
    text: (c) => `<b>${army(c) - c.host.selected()} soldiers</b> are not with you. Press {army} before each attack to take everyone.`,
  },
  {
    id: 'rally', about: { sign: 'rally' }, basic: true, seconds: 25,
    ready: (c) => c.w.time >= TIPS.rallyAt && c.did('attack'), done: (c) => c.did('rally'),
    text: () => 'New soldiers wait at home. Press {bunkers} and {RMB} right-click a safe spot closer to the fight.',
  },
  {
    // said once the attack is over: one inside is worth three or four outside (docs/design/onboarding.md)
    id: 'inside', about: { show: 'bunker' }, seconds: 20,
    ready: (c) => c.did('attacked') && roomAtHome(c), still: roomAtHome, done: (c) => c.did('garrison'),
    text: (c) => `Press {army}, then {RMB} right-click <b>your bunker</b>: ${c.w.garrisonCapacity(c.me)} soldiers go inside and shoot out, safe while it stands.`,
  },
  {
    id: 'repair', about: { sign: 'repair' }, seconds: 25,
    ready: (c) => !!worn(c), still: (c) => !!worn(c), done: (c) => c.did('repair') || c.w.players[c.me].autoRepair,
    pings: (c) => { const s = worn(c); return s ? [lit(s)] : []; },
    text: () => 'Press {builder} {repair} and {LMB} click your <b>damaged bunker</b>. {RMB} right-click Repair, and it always happens by itself.',
  },
  {
    id: 'bunker', about: { show: 'bunker' }, seconds: 45, timely: () => true,
    ready: (c) => minerals(c) >= STRUCT_STATS[ST.Bunker].cost && c.w.players[c.me].bunkerCount < 2, still: (c) => minerals(c) >= STRUCT_STATS[ST.Bunker].cost, done: (c) => c.did('bunker'),
    text: () => 'Press {builder} {build0} and {LMB} click a tile for a <b>second bunker</b>. The sign on the tile shows its soldiers.',
  },
  {
    // half of it at once, from a first bunker that fell, is gone within seconds for somebody who does not know what else it is good for
    id: 'save', about: { sign: 'minerals' }, seconds: 20, timely: (c) => minerals(c) >= TIPS.saveFrom, glow: '.res:has(#minerals)',
    ready: (c) => c.w.players[c.me].bunkerCount < 2 && (minerals(c) >= TIPS.saveFrom || soldierLevels(c) >= TIPS.saveAfterLevels || (c.w.time >= TIPS.saveAt && soldierLevels(c) > 0)),
    done: (c) => c.did('bunker') || minerals(c) >= SECOND.need, needs: () => SECOND,
    text: () => `Save <b>${BUNKER} minerals</b> for a second bunker: soldiers come twice as fast, and you have a second life.`,
  },
  {
    id: 'some', about: { show: 'trooper' }, seconds: 20,
    ready: (c) => c.w.time >= TIPS.someAt && c.did('attack') && army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow, done: (c) => c.did('box'),
    text: () => 'To lead only <b>some</b> of your soldiers, drag a frame around them with {LMB}.',
  },
  {
    id: 'levels', about: { sign: 'upgrade' }, seconds: 30,
    ready: (c) => c.w.players[c.me].bunkerCount >= 2 && soldierLevels(c) < c.w.players[c.me].bunkerCount * TIPS.levelsPerBunker && minerals(c) >= c.w.upgradeCostFor(c.me, 'weapons'),
    done: (c) => soldierLevels(c) >= c.w.players[c.me].bunkerCount * TIPS.levelsPerBunker,
    text: () => 'Press {upgrades}, then {up-weapons} or {up-armor}: every level helps <b>all</b> your soldiers.',
  },
  {
    id: 'elite', about: { show: 'elite' }, seconds: 20,
    ready: (c) => c.w.players[c.me].bunkerCount >= 2 && minerals(c) >= STRUCT_ORDERS.elite.cost, still: (c) => minerals(c) >= STRUCT_ORDERS.elite.cost, done: (c) => c.did('elite'),
    text: () => 'Make a bunker <b>elite</b>: {bunkers} {elite}. Its soldiers are much stronger. Or build another one: {builder} {build0}.',
  },
  {
    id: 'cache', about: { show: 'depot' }, seconds: 25, glow: '.res:has(#supply)',
    ready: (c) => full(c) && !owns(c, ST.Depot) && affords(c.w, c.me, ST.Depot), still: nearlyFull, done: (c) => owns(c, ST.Depot),
    text: () => `A <b>Supply Cache</b> makes room for ${SUPPLY.perDepot} more soldiers: press {builder} {${buildKey(ST.Depot)}} and {LMB} click a spot at home.`,
  },
  {
    id: 'howitzer', about: { show: 'howitzer' }, seconds: 40,
    ready: (c) => affords(c.w, c.me, ST.GunSite) && c.w.howitzerCount(c.me) === 0, still: (c) => affords(c.w, c.me, ST.GunSite), done: (c) => c.w.howitzerCount(c.me) > 0,
    text: () => `A <b>Howitzer</b> wrecks bunkers from far away: press {builder} {${buildKey(ST.GunSite)}} and {LMB} click a spot behind your soldiers.`,
  },
  {
    id: 'gun', about: { show: 'howitzer' }, seconds: 25,
    ready: (c) => c.w.units.some((u) => u.alive && u.owner === c.me && u.type === UT.Howitzer), done: (c) => c.did('deploy'),
    text: () => 'To move your Howitzer, press {howitzers} {deploy}, {RMB} right-click a spot, and press {deploy} again when it is there.',
  },
  {
    id: 'buynuke', about: { show: 'nuke' }, seconds: 20,
    ready: (c) => c.w.players[c.me].nukes === 0 && minerals(c) >= NUKE.cost && !c.w.buyNukeError(c.me), still: (c) => minerals(c) >= NUKE.cost, done: (c) => c.w.players[c.me].nukes > 0 || c.w.players[c.me].nukeArm > 0,
    text: () => 'Press {upgrades} {buyNuke} for <b>another nuke</b>. It is ready a minute later.',
  },
  {
    id: 'send', about: { sign: 'minerals' }, seconds: 16,
    ready: (c) => c.w.time >= TRADE.opensAt && partnerPoorer(c), still: partnerPoorer, done: (c) => c.did('send'),
    text: (c) => `You are richer than your partner. Press <kbd>Esc</kbd> to send <b>${c.host.name(c.w.partners(c.me)[0].id)}</b> minerals.`,
  },
  {
    id: 'menu', about: { sign: 'settings' }, seconds: 12,
    ready: (c) => c.w.time >= TIPS.menuAt, done: (c) => c.did('menu'),
    text: () => '<kbd>Esc</kbd> opens the menu: settings, sound and a list of every control.',
  },
];

export interface ShownTip {
  def: TipDef;
  text: string;
  about: Subject;
  trouble: boolean;
  /** The name under which its readings are counted, over all matches. */
  id: string;
  /** Real seconds until it was read. */
  read: number;
}

/** How long somebody in a match takes to read this. A key is one letter. */
const readingTime = (text: string): number => TIPS.noticed + text.replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, 'K').length / TIPS.letters;

/** Which of a tip's keys is the one to press now: the first after the last that has done its work. -1 when only the mouse is left. */
export function nextKey(keys: readonly string[], isDone: (key: string) => boolean): number {
  for (let i = keys.length; i > 0; i--) if (isDone(keys[i - 1])) return i < keys.length ? i : -1;
  return keys.length ? 0 : -1;
}

const LEARNED_KEY = 'zc-tips-learned';

function load(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(LEARNED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Picks at most one tip at a time, from what is happening in the match. A tip goes away when the player does what it
 * says, and does not come back in later matches. One that was read and not followed goes too, comes once more later in the
 * match if it is still true, and in `TIPS.reads` matches: whoever plays their own way knows it by then. No DOM here, so it
 * runs in tests.
 */
export class TipEngine {
  current: ShownTip | null = null;
  /** The player has begun to do what the current tip says, or reaches for its buttons. The HUD sees that. */
  followed = false;
  private clock = 0;
  private shown = 0;
  private ended = -Infinity;
  /** The next one may come right after the last: the player has done what it said, or it was gone before they could read it. */
  private soon = false;
  /** An urgent one took the place of this one before it was read. */
  private aside = '';
  /** From when on one that was read and not followed may come a second time. */
  private again = new Map<string, number>();
  private acted = new Set<string>();
  private fresh = new Set<string>();
  private used = new Set<string>();
  /** How often each one was taken back before it was read. */
  private cut = new Map<string, number>();
  private learned: Set<string>;
  private fights: FightWatch;
  private loss: Loss | null = null;
  private told: Loss | null = null;
  /** When that fight was over. */
  private lostAt = 0;
  private goal: Goal | null = null;
  /** Until when, in game seconds, `now` comes back to it. */
  private patience = 0;
  /** The least health at which the player's army left each enemy bunker. */
  private low = new Map<number, number>();
  private mended: Structure | null = null;

  constructor(private host: TipHost, private skipBasics = false, private list = TIP_LIST) {
    this.learned = load();
    for (const d of list) if (timesRead(`tip.${d.id}`) >= TIPS.reads) this.learned.add(d.id);
    this.fights = new FightWatch(host.human, (p) => host.name(p));
  }

  onAction(name: string): void {
    this.acted.add(name);
    this.fresh.add(name);
  }

  onEvent(ev: SimEvent, w: World): void {
    const me = this.host.human;
    this.fights.onEvent(ev, w);
    if (ev.t === 'upgrade' && ev.owner === me) this.onAction('upgrade');
    else if (ev.t === 'crystal' && ev.owner === me) this.onAction('crystal');
    else if (ev.t === 'nukeBlast' && ev.owner === me) this.onAction('nuke');
    else if (ev.t === 'underAttack' && ev.owner === me) this.onAction('attacked');
    else if (ev.t === 'structOrder' && ev.owner === me && ev.order === 'elite') this.onAction('elite');
    else if (ev.t === 'built' && ev.owner === me && ev.type === ST.Turret) this.onAction('turret');
    else if (ev.t === 'structDeath' && ev.type === ST.Bunker && ev.killer >= 0 && w.allied(ev.killer, me) && !w.allied(ev.owner, me)) this.onAction('bunkerFell');
    else if (ev.t === 'gift' && ev.to === me) this.onAction('gift');
    else if (ev.t === 'death' && ev.owner === me && ev.type !== UT.Builder) this.onAction('loss1');
  }

  /**
   * Call several times per second. dt is in real seconds. While `news` is told nothing new comes up, because nobody reads two
   * things at once. When it is `bad`, as after a nuke, calm advice even makes way for it: nobody buys range then.
   */
  update(dt: number, w: World, news: 'bad' | 'news' | null = null): void {
    this.clock += dt;
    if (!w.players[this.host.human].alive) {
      this.current = null;
      return;
    }
    if (w.players[this.host.human].bunkerCount > 1) this.acted.add('bunker');
    this.watchRepairs(w);
    const lost = this.fights.update(w);
    if (lost && timesRead(`tip.loss.${lost.why}`) < TIPS.reads) [this.loss, this.lostAt] = [lost, this.clock];
    if (w.time > this.patience) this.goal = null;
    let c = this.ctx(w);
    if (this.current) {
      this.shown += dt;
      const { def, read } = this.current;
      const over = !!def.still && !def.still(c);
      const rest = inBattle(c) ? 0 : TIPS.rest;
      if (def.done(c)) this.finish('done');
      else if (this.shown >= (this.waits ? def.seconds : Math.min(def.seconds, read + rest)) || (over && this.shown >= read)) this.finish('read');
      else if (over) {
        const cut = (this.cut.get(def.id) ?? 0) + 1;
        this.cut.set(def.id, cut);
        if (cut < TIPS.tries) this.used.delete(def.id);
        this.end(true);
      }
    }
    if (news === 'bad' && this.current && !this.current.def.urgent && !this.current.def.battle?.(c)) this.makeWay();
    if (news || this.current?.def.urgent) return;
    c = this.ctx(w); // one that just ended took its goal along
    const battle = inBattle(c);
    const calm = (d: TipDef) => !battle || d.battle?.(c) || (d.id === 'loss' && this.clock >= this.lostAt + TIPS.report);
    const may = (d: TipDef) => (this.current ? !!d.urgent : this.clock >= this.ended + this.room(d, c)) && this.fits(d, c) && calm(d);
    const next = this.list.find((d) => (d.urgent || d.timely?.(c)) && may(d)) ?? this.list.find(may);
    if (!next) return;
    if (this.current) this.makeWay();
    const text = next.text(c);
    this.current = { def: next, text, about: typeof next.about === 'function' ? next.about(c) : next.about, trouble: !!next.trouble?.(c), id: `tip.${next.id}${next.id === 'loss' ? `.${c.loss!.why}` : ''}`, read: readingTime(text) };
    this.shown = 0;
    this.followed = false;
    this.used.add(next.id);
    this.told = next.id === 'loss' ? c.loss : null;
    if (next.id === 'now' && c.goal?.of === 'minerals' && c.goal.tip) this.again.set(c.goal.tip, this.clock + TIPS.again); // it says the same
    if (next.id === 'loss') {
      const { goal } = c.loss!;
      this.goal = goal && have(c, goal) < goal.need ? goal : null;
      this.patience = w.time + PATIENCE;
      this.loss = null;
    }
    this.fresh.clear();
  }

  private watchRepairs(w: World): void {
    const me = this.host.human;
    for (const s of w.structures) {
      if (!s.alive || !s.built || s.type !== ST.Bunker || w.allied(s.owner, me) || w.structVisibilityFor(me, s) !== 1) continue;
      const health = s.hp / s.maxHp;
      const low = this.low.get(s.id) ?? 1;
      if (low <= TIPS.mended.hurt && health >= low + TIPS.mended.by) {
        this.mended = s;
        this.low.delete(s.id);
      } else if (health < low && isAt(this.ctx(w), me, s)) this.low.set(s.id, health);
    }
  }

  /** What the current tip waits for, and how many there are. */
  count(w: World): (Need & { have: number }) | null {
    const c = this.ctx(w);
    const needs = this.current?.def.needs?.(c);
    return needs ? { ...needs, have: have(c, needs) } : null;
  }

  /** The player closed it. */
  dismiss(): void {
    this.goal = null;
    if (this.current) this.finish('closed');
  }

  pings(w: World): Array<Omit<Ping, 'age'>> {
    return this.current?.def.pings?.(this.ctx(w)) ?? [];
  }

  leftBehind(w: World): boolean {
    return leftBehind(this.ctx(w));
  }

  /** The current tip waits for the player: it is one of the first steps, or they have begun to follow it. */
  get waits(): boolean {
    return this.followed || !!this.current?.def.basic;
  }

  /** Real seconds without a tip before this one. */
  private room(d: TipDef, c: TipCtx): number {
    if (d.urgent) return 0;
    return this.soon || d.basic || d.id === this.aside || d.timely?.(c) ? TIPS.gap : TIPS.pause;
  }

  /** Something more important comes. If the current one was not read yet, it comes back. */
  private makeWay(): void {
    const { def, read } = this.current!;
    if (this.shown >= read && !this.waits) return this.finish('read');
    this.used.delete((this.aside = def.id));
    this.end(true);
  }

  private end(soon: boolean): void {
    if (this.current?.def.id === 'now') this.goal = null;
    this.current = null;
    this.ended = this.clock;
    this.soon = soon;
  }

  private fits(d: TipDef, c: TipCtx): boolean {
    if (!d.repeats && (this.used.has(d.id) || this.learned.has(d.id) || this.clock < (this.again.get(d.id) ?? 0))) return false;
    if (d.basic && this.skipBasics) return false;
    return d.ready(c) && !d.done({ ...c, just: () => false }); // what they did before it came is not an answer to it
  }

  private finish(why: 'done' | 'closed' | 'read'): void {
    const { def, id } = this.current!;
    // one that only informs is learned once it was read. The same mistake can happen again, so a report on it is only learned by somebody who closes it
    const learned = def.repeats ? why === 'closed' : why !== 'read' || def.seconds <= 14;
    const second = this.again.has(def.id);
    if (learned) markRead(id, TIPS.reads);
    else if (!second) markRead(id); // once per match
    this.end(why === 'done');
    this.fresh.clear();
    if (def.repeats) return;
    if (!learned) {
      if (!second) this.used.delete(def.id);
      this.again.set(def.id, this.clock + TIPS.again);
      return;
    }
    this.learned.add(def.id);
    try {
      localStorage.setItem(LEARNED_KEY, JSON.stringify([...this.learned]));
    } catch {
      /* storage can be blocked; tips then start over next time */
    }
  }

  private ctx(w: World): TipCtx {
    return { w, me: this.host.human, host: this.host, did: (n) => this.acted.has(n), just: (n) => this.fresh.has(n), loss: this.loss, told: this.told, goal: this.goal, losses: this.fights.setbacks, mended: this.mended };
  }
}

export function forgetTips(): void {
  try {
    localStorage.removeItem(LEARNED_KEY);
  } catch {
    /* ignore */
  }
}
