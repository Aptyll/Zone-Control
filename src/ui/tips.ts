import { AI, COACH, CRYSTALS, NUKE, ST, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TIPS, TRADE, UPGRADES, UT, type StructType } from '../config';
import { underFire } from '../input/groups';
import { ALT, buildKey } from '../settings/keys';
import { TEAM_HUD } from '../render/palette';
import type { SimEvent, Structure } from '../sim/entities';
import type { World } from '../sim/world';
import { FightWatch, type Culprit, type Loss } from './coach';
import type { IconName } from './icons';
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
  /** Armies lost in a row without an enemy bunker falling. */
  readonly losses: number;
}

/** The picture in front of a tip, so that it can be guessed before it is read. `foe`: in the color of an enemy. */
export type Subject = { show: PictureName; foe?: boolean } | { sign: IconName } | 'partner' | Culprit;

export interface TipDef {
  id: string;
  about: Subject | ((c: TipCtx) => Subject);
  /** {army} and other action names from settings/keys.ts become keycaps, <b> is allowed. No longer than 125 letters, for somebody in a fight. */
  text: (c: TipCtx) => string;
  ready: (c: TipCtx) => boolean;
  /** Closes the tip. A tip that is done before it was ever shown stays away. */
  done: (c: TipCtx) => boolean;
  /** Whether it is still true. When not, it goes away and may come back later. */
  still?: (c: TipCtx) => boolean;
  /** Real seconds before it goes away by itself. */
  seconds: number;
  /** The tutorial teaches this one. */
  basic?: boolean;
  /** Takes the place of a calmer tip. */
  urgent?: boolean;
  /** Can come back in the same match and in later ones. */
  repeats?: boolean;
  /** Small heading. */
  label?: string;
  /** CSS selector of the part of the screen it talks about. */
  glow?: string;
  /** Spots to flash on the minimap when it appears. */
  pings?: (c: TipCtx) => Array<{ x: number; y: number; color: string }>;
}

const minerals = (c: TipCtx) => c.w.players[c.me].minerals;
const soldierLevels = (c: TipCtx) => UPGRADES.reduce((n, u) => n + c.w.players[c.me].level(u.id), 0);
const army = (c: TipCtx) => c.w.units.reduce((n, u) => n + (u.alive && u.owner === c.me && u.type < UT.Howitzer ? 1 : 0), 0);
const full = (c: TipCtx) => c.w.players[c.me].supplyUsed >= c.w.players[c.me].supplyCap;
const nearlyFull = (c: TipCtx) => c.w.players[c.me].supplyUsed >= c.w.players[c.me].supplyCap * TIPS.nearlyFull;
/** The partner has clearly less, and never sent the player any. */
const partnerPoorer = (c: TipCtx) => !c.did('gift') && minerals(c) >= TRADE.step && c.w.partners(c.me).some((p) => p.alive && p.minerals < minerals(c) - TRADE.step);
const BUNKER = STRUCT_STATS[ST.Bunker].cost.toLocaleString('en-US');
const owns = (c: TipCtx, type: StructType) => c.w.structures.some((s) => s.alive && s.owner === c.me && s.type === type);
/** Has the money for this building, and everything else it needs. */
const affords = (c: TipCtx, type: StructType) => minerals(c) >= STRUCT_STATS[type].cost && !c.w.requirementError(c.me, type);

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
/** The enemy bunkers the player knows about. */
const knownBunkers = (c: TipCtx) => c.w.structures.filter((s) => s.alive && s.type === ST.Bunker && !c.w.allied(s.owner, c.me) && c.w.structVisibilityFor(c.me, s) > 0);
/** The partner could still be called to a known enemy bunker, and is not at one already. */
const partnerAway = (c: TipCtx) => { const all = knownBunkers(c); return all.length > 0 && c.w.partners(c.me).some((p) => p.alive && !all.some((s) => isAt(c, p.id, s))); };
const attacking = (c: TipCtx) => knownBunkers(c).some((s) => isAt(c, c.me, s));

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

/** The crystal closest to home that the player can see. */
const crystal = (c: TipCtx) => c.w.crystals.find((k) => c.w.fog.isVisible(c.me, k.x, k.y));

/** First match wins, so the order is the priority. */
export const TIP_LIST: TipDef[] = [
  {
    id: 'loss', about: (c) => c.loss?.by ?? { show: 'trooper' }, urgent: true, repeats: true, seconds: 14,
    ready: (c) => c.loss !== null, done: () => false, text: (c) => c.loss?.text ?? '',
  },
  {
    id: 'attacked', about: { show: 'bunker' }, label: 'Your base is under attack', urgent: true, seconds: 12,
    ready: (c) => c.just('attacked') && c.w.structures.some((s) => s.alive && s.owner === c.me && underFire(s, c.w.tick)), done: (c) => c.just('attack'),
    text: () => 'Press {bunkers} twice to look there, then {army}, {attack} and <b>left-click</b> the enemies.',
  },
  {
    id: 'focus', about: { sign: 'attack' }, urgent: true, seconds: 14, glow: '#cmdcard[data-view="army"] [data-key="A"]',
    ready: (c) => c.just('focus'), done: () => false,
    text: () => 'They shoot <b>only the bunker</b> now. {attack} and a click on the <b>ground right beside it</b> fights the enemy soldiers first.',
  },
  {
    id: 'army', about: { show: 'trooper' }, basic: true, seconds: 60,
    ready: () => true, done: (c) => c.did('army'), glow: '[data-tab="1"]',
    text: () => 'Your bunker makes soldiers <b>for free</b>, all the time. Press {army} to select them all.',
  },
  {
    id: 'attack', about: { sign: 'attack' }, basic: true, seconds: 60,
    ready: (c) => c.did('army'), done: (c) => c.did('attack'), glow: '#cmdcard[data-view="army"] [data-key="A"]',
    text: () => 'Press {attack}, then <b>left-click</b> where they should go. They walk there and fight everyone on the way.',
  },
  {
    id: 'upgrade', about: { sign: 'weapons' }, seconds: 40,
    ready: (c) => minerals(c) >= UPGRADES[1].baseCost, still: (c) => minerals(c) >= UPGRADES[1].baseCost, done: (c) => c.did('upgrade'), glow: '[data-tab="4"], #cmdcard [data-up="weapons"]',
    text: () => 'You have minerals to spend. Press {upgrades}, then {up-weapons}: stronger weapons for <b>every</b> soldier.',
  },
  {
    id: 'goal', about: { show: 'bunker', foe: true }, seconds: 14,
    ready: (c) => c.w.time >= TIPS.goalAt, done: () => false, glow: '#minimap-wrap',
    pings: (c) => c.w.structures.filter((s) => s.type === ST.Bunker && !c.w.allied(s.owner, c.me) && s.id < c.w.players.length).map((s) => ({ x: s.x, y: s.y, color: TEAM_HUD[s.owner] })),
    text: () => '<b>Destroy every enemy bunker</b> to win. The enemies start in the other three corners, flashing on the map.',
  },
  {
    id: 'gather', about: { show: 'trooper' }, seconds: 20, glow: '#supply',
    ready: (c) => c.w.time < TIPS.gatherUntil && army(c) < c.w.players[c.me].supplyCap * TIPS.gatherBelow, done: (c) => army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow,
    text: (c) => `Half an army dies fast. Wait until yours has grown to <b>${c.w.players[c.me].supplyCap}</b> before you attack a bunker. It takes about a minute.`,
  },
  {
    id: 'plan', about: { sign: 'attack' }, seconds: 16,
    ready: (c) => !c.host.easy && c.w.time >= TIPS.planAt && c.w.time < TIPS.planUntil && c.w.players[c.me].bunkerCount < 2, done: () => false,
    text: () => 'Enemy corners are too strong for now. Fight in the <b>middle</b>: every kill pays minerals for upgrades and a second bunker.',
  },
  {
    id: 'nuke', about: { sign: 'nuke' }, seconds: 20,
    ready: (c) => c.w.time >= TIPS.nukeFrom && c.w.players[c.me].nukes > 0 && !!crowd(c), done: (c) => c.did('nuke'), glow: '[data-tab="3"], #cmdcard[data-view="builder"] [data-key="N"]',
    pings: (c) => { const k = crowd(c); return k ? [k] : []; },
    text: () => 'Use your <b>nuke</b> on the crowd flashing on the map: press {builder}, {nuke} and click it. Your Builder has to walk close.',
  },
  {
    id: 'first', about: { show: 'bunker', foe: true }, seconds: 30, glow: '#minimap-wrap',
    ready: (c) => !!c.host.easy && c.w.time < AI.easy.early.until && full(c) && !attacking(c), still: (c) => !attacking(c) && army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow, done: (c) => c.did('bunkerFell'),
    pings: (c) => { const b = nearestBunker(c); return b ? [{ x: b.x, y: b.y, color: TEAM_HUD[b.owner] }] : []; },
    text: () => 'Go and get the <b>enemy bunker</b> flashing on the map. Press {army}, {attack}, click right beside it, and stay until it falls.',
  },
  {
    id: 'full', about: { show: 'trooper' }, seconds: 25,
    ready: (c) => full(c) && !attacking(c), still: (c) => nearlyFull(c) && !attacking(c), done: (c) => !full(c) && c.just('loss1'), glow: '#supply',
    text: (c) => `Your army is full: <b>${c.w.players[c.me].supplyUsed} of ${c.w.players[c.me].supplyCap}</b>. Go and fight! Every soldier you lose comes back for free.`,
  },
  {
    id: 'partner', about: 'partner', seconds: 14,
    ready: (c) => c.w.partners(c.me).length > 0 && c.w.time >= TIPS.partnerAt, done: () => false, glow: '.team.own, .mate.on',
    text: (c) => `<b>${c.host.name(c.w.partners(c.me)[0].id)}</b> is your partner. You win together, so attack where your partner's army is: you are twice as strong there.`,
  },
  {
    id: 'signal', about: 'partner', seconds: 25, glow: '#signals button',
    ready: (c) => army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow && partnerAway(c), still: partnerAway,
    done: (c) => c.did('signal'),
    text: (c) => `Hold <kbd>${ALT}</kbd> and click an enemy bunker to call <b>${c.host.name(c.w.partners(c.me)[0].id)}</b> there. Wait for that army, then attack together.`,
  },
  {
    id: 'stuck', about: { sign: 'repeat' }, seconds: 20, label: 'Try another plan',
    ready: (c) => c.losses >= COACH.stuckAfter && !attacking(c), done: () => false,
    text: (c) => (c.w.players[c.me].bunkerCount < 2
      ? `Keep everyone home and save <b>${BUNKER} minerals</b> for a second bunker: soldiers come twice as fast.`
      : 'Wait until your army is full, then strike while that team is busy with somebody else.')
      + (c.w.partners(c.me).some((p) => p.alive) ? ' Go when your partner goes.' : ''),
  },
  {
    id: 'crystal', about: { sign: 'minerals' }, seconds: 25,
    ready: (c) => !!crystal(c), still: (c) => !!crystal(c), done: (c) => c.did('crystal'),
    pings: (c) => { const k = crystal(c); return k ? [{ x: k.x, y: k.y, color: CRYSTALS[k.kind].color }] : []; },
    text: (c) => { const k = crystal(c); return `A crystal, flashing on the map. Walk any soldier over it for <b>+${k ? CRYSTALS[k.kind].value : CRYSTALS[0].value} minerals</b>.`; },
  },
  {
    id: 'again', about: { show: 'trooper' }, seconds: 14, glow: '[data-tab="1"]',
    ready: (c) => c.did('attack') && c.host.selected() > 0 && army(c) - c.host.selected() >= TIPS.leftBehind, done: (c) => c.just('army'),
    text: (c) => `<b>${army(c) - c.host.selected()} soldiers</b> are not in your group. Press {army} again before each attack to take everyone.`,
  },
  {
    id: 'rally', about: { sign: 'rally' }, basic: true, seconds: 25,
    ready: (c) => c.w.time >= TIPS.rallyAt && c.did('attack'), done: (c) => c.did('rally'), glow: '[data-tab="2"]',
    text: () => 'New soldiers wait at home. Press {bunkers}, then <b>right-click</b> a safe spot closer to the fight: they gather there.',
  },
  {
    // said once the attack is over: one inside is worth three or four outside (docs/design/onboarding.md)
    id: 'inside', about: { show: 'bunker' }, seconds: 20,
    ready: (c) => c.did('attacked') && roomAtHome(c), still: roomAtHome, done: (c) => c.did('garrison'),
    text: (c) => `Press {army}, then <b>right-click your bunker</b>: ${c.w.garrisonCapacity(c.me)} soldiers go inside. They shoot out, and nobody can hit them while it stands.`,
  },
  {
    id: 'bunker', about: { show: 'bunker' }, seconds: 45,
    ready: (c) => minerals(c) >= STRUCT_STATS[ST.Bunker].cost && c.w.players[c.me].bunkerCount < 2, still: (c) => minerals(c) >= STRUCT_STATS[ST.Bunker].cost, done: (c) => c.did('bunker'), glow: '[data-tab="3"], #cmdcard[data-view="builder"] [data-key="Z"]',
    text: () => 'You can pay for a <b>second bunker</b>. Press {builder}, {build0}, then click a tile away from enemies. The sign on it shows its soldiers.',
  },
  {
    id: 'save', about: { sign: 'minerals' }, seconds: 14,
    ready: (c) => c.w.players[c.me].bunkerCount < 2 && (soldierLevels(c) >= TIPS.saveAfterLevels || (c.w.time >= TIPS.saveAt && soldierLevels(c) > 0)), done: (c) => c.did('bunker'), glow: '#resources',
    text: () => `Now save <b>${BUNKER} minerals</b> for a second bunker: soldiers come twice as fast, and you are not out if one falls.`,
  },
  {
    id: 'levels', about: { sign: 'upgrade' }, seconds: 30, glow: '[data-tab="4"], #cmdcard [data-up="weapons"], #cmdcard [data-up="armor"]',
    ready: (c) => c.w.players[c.me].bunkerCount >= 2 && soldierLevels(c) < c.w.players[c.me].bunkerCount * TIPS.levelsPerBunker && minerals(c) >= c.w.upgradeCostFor(c.me, 'weapons'),
    done: (c) => soldierLevels(c) >= c.w.players[c.me].bunkerCount * TIPS.levelsPerBunker,
    text: () => 'You have more soldiers now, and an upgrade makes <b>all of them</b> stronger. Press {upgrades}, then {up-weapons} or {up-armor}, a few times.',
  },
  {
    id: 'elite', about: { show: 'elite' }, seconds: 20,
    ready: (c) => c.w.players[c.me].bunkerCount >= 2 && minerals(c) >= STRUCT_ORDERS.elite.cost, still: (c) => minerals(c) >= STRUCT_ORDERS.elite.cost, done: (c) => c.did('elite'), glow: '[data-tab="2"]',
    text: () => 'Build another bunker ({builder}, {build0}), or make one <b>elite</b> ({bunkers}, {elite}): much stronger soldiers and the Howitzer.',
  },
  {
    id: 'cache', about: { show: 'depot' }, seconds: 25, glow: '#supply',
    ready: (c) => full(c) && !owns(c, ST.Depot) && affords(c, ST.Depot), still: nearlyFull, done: (c) => owns(c, ST.Depot),
    text: () => `Your army is full. A <b>Supply Cache</b> makes room for ${SUPPLY.perDepot} more: press {builder}, {${buildKey(ST.Depot)}}, then click a spot beside your bunkers.`,
  },
  {
    id: 'howitzer', about: { show: 'howitzer' }, seconds: 40, glow: '[data-tab="3"], #cmdcard[data-view="builder"] [data-key="G"]',
    ready: (c) => affords(c, ST.GunSite) && c.w.howitzerCount(c.me) === 0, still: (c) => affords(c, ST.GunSite), done: (c) => c.w.howitzerCount(c.me) > 0,
    text: () => `You can pay for a <b>Howitzer</b>. It wrecks bunkers from far away. Press {builder}, {${buildKey(ST.GunSite)}}, then click a spot behind your soldiers.`,
  },
  {
    id: 'gun', about: { show: 'howitzer' }, seconds: 25, glow: '[data-tab="5"]',
    ready: (c) => c.w.units.some((u) => u.alive && u.owner === c.me && u.type === UT.Howitzer), done: (c) => c.did('deploy'),
    text: () => 'Bring your Howitzer closer to a bunker: {howitzers} and {deploy} pack it up, a <b>right-click</b> drives it, {deploy} sets it up again.',
  },
  {
    id: 'buynuke', about: { sign: 'nuke' }, seconds: 20, glow: '[data-tab="4"], #cmdcard [data-key="N"]',
    ready: (c) => c.w.players[c.me].nukes === 0 && minerals(c) >= NUKE.cost && !c.w.buyNukeError(c.me), still: (c) => minerals(c) >= NUKE.cost, done: (c) => c.w.players[c.me].nukes > 0 || c.w.players[c.me].nukeArm > 0,
    text: () => 'You can pay for <b>another nuke</b>: press {upgrades}, then {buyNuke}. A minute later it is ready.',
  },
  {
    id: 'send', about: { sign: 'minerals' }, seconds: 16,
    ready: (c) => c.w.time >= TRADE.opensAt && partnerPoorer(c), still: partnerPoorer, done: (c) => c.did('send'),
    text: (c) => `You have more minerals than your partner. Press <kbd>Esc</kbd> to send <b>${c.host.name(c.w.partners(c.me)[0].id)}</b> some.`,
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
 * says, and does not come back in later matches. No DOM here, so it runs in tests.
 */
export class TipEngine {
  current: ShownTip | null = null;
  private shown = 0;
  private gap = 0;
  private acted = new Set<string>();
  private fresh = new Set<string>();
  private used = new Set<string>();
  private learned: Set<string>;
  private fights: FightWatch;
  private loss: Loss | null = null;

  constructor(private host: TipHost, private skipBasics = false, private list = TIP_LIST) {
    this.learned = load();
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
    else if (ev.t === 'structDeath' && ev.type === ST.Bunker && ev.killer >= 0 && w.allied(ev.killer, me) && !w.allied(ev.owner, me)) this.onAction('bunkerFell');
    else if (ev.t === 'gift' && ev.to === me) this.onAction('gift');
    else if (ev.t === 'death' && ev.owner === me && ev.type !== UT.Builder) this.onAction('loss1');
  }

  /** Call several times per second. dt is in real seconds. While `news` is told nothing new comes up, because nobody reads two things at once. */
  update(dt: number, w: World, news = false): void {
    if (!w.players[this.host.human].alive) {
      this.current = null;
      return;
    }
    if (w.players[this.host.human].bunkerCount > 1) this.acted.add('bunker');
    this.loss = this.fights.update(w) ?? this.loss;
    const c = this.ctx(w);
    if (this.current) {
      this.shown += dt;
      const { def } = this.current;
      if (def.done(c)) this.finish(true);
      else if (def.still && !def.still(c)) {
        this.used.delete(def.id);
        this.current = null;
        this.gap = TIPS.gap;
      }
      else if (this.shown >= def.seconds) this.finish(false);
    } else {
      this.gap -= dt;
    }
    if (news || this.current?.def.urgent) return;
    if (!this.current && this.gap > 0 && !this.list.some((d) => d.urgent && this.fits(d, c))) return;
    const next = this.list.find((d) => (!this.current || d.urgent) && this.fits(d, c));
    if (!next) return;
    if (this.current) this.used.delete(this.current.def.id); // pushed aside, so it may come back
    this.current = { def: next, text: next.text(c), about: typeof next.about === 'function' ? next.about(c) : next.about };
    this.shown = 0;
    this.used.add(next.id);
    if (next.id === 'loss') this.loss = null;
    this.fresh.clear();
  }

  /** The player closed it. */
  dismiss(): void {
    if (this.current) this.finish(true);
  }

  pings(w: World): Array<{ x: number; y: number; color: string }> {
    return this.current?.def.pings?.(this.ctx(w)) ?? [];
  }

  private fits(d: TipDef, c: TipCtx): boolean {
    if (!d.repeats && (this.used.has(d.id) || this.learned.has(d.id))) return false;
    if (d.basic && this.skipBasics) return false;
    return d.ready(c) && !d.done(c);
  }

  private finish(learned: boolean): void {
    const { def } = this.current!;
    this.current = null;
    this.gap = TIPS.gap;
    this.fresh.clear();
    // one that only informs counts as learned once it has been up for its full time
    if (def.repeats || !(learned || def.seconds <= 14)) return;
    this.learned.add(def.id);
    try {
      localStorage.setItem(LEARNED_KEY, JSON.stringify([...this.learned]));
    } catch {
      /* storage can be blocked; tips then start over next time */
    }
  }

  private ctx(w: World): TipCtx {
    return { w, me: this.host.human, host: this.host, did: (n) => this.acted.has(n), just: (n) => this.fresh.has(n), loss: this.loss, losses: this.fights.setbacks };
  }
}

export function forgetTips(): void {
  try {
    localStorage.removeItem(LEARNED_KEY);
  } catch {
    /* ignore */
  }
}
