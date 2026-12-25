import { AI, COACH, CRYSTALS, NUKE, ST, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TIPS, TRADE, UPGRADES, UT, type StructType } from '../config';
import { ALT, buildKey } from '../settings/keys';
import type { SimEvent, Structure } from '../sim/entities';
import type { World } from '../sim/world';
import { FightWatch } from './coach';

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
  readonly loss: string | null;
  /** Armies lost in a row without an enemy bunker falling. */
  readonly losses: number;
}

export interface TipDef {
  id: string;
  /** {army} and other action names from settings/keys.ts become keycaps, <b> is allowed. */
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
  /** Small heading instead of "Tip". */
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
function crowd(c: TipCtx): { x: number; y: number } | null {
  const foes = c.w.units.filter((u) => u.alive && u.type !== UT.Builder && u.inside < 0 && !c.w.allied(u.owner, c.me) && c.w.unitVisibleTo(c.me, u));
  if (foes.length < TIPS.nukeCrowd) return null;
  for (let i = 0; i < foes.length; i += 5) {
    const near = foes.filter((u) => Math.hypot(u.x - foes[i].x, u.y - foes[i].y) < TIPS.nukeRadius);
    if (near.length < TIPS.nukeCrowd) continue;
    const { x, y } = foes[i];
    if (!c.w.units.some((u) => u.alive && c.w.allied(u.owner, c.me) && Math.hypot(u.x - x, u.y - y) < NUKE.radius)) return { x, y };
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

/** The crystal closest to home that the player can see. */
const crystal = (c: TipCtx) => c.w.crystals.find((k) => c.w.fog.isVisible(c.me, k.x, k.y));

/** First match wins, so the order is the priority. */
export const TIP_LIST: TipDef[] = [
  {
    id: 'loss', label: 'What happened', urgent: true, repeats: true, seconds: 14,
    ready: (c) => c.loss !== null, done: () => false, text: (c) => c.loss ?? '',
  },
  {
    id: 'attacked', label: 'Under attack', urgent: true, seconds: 12,
    ready: (c) => c.just('attacked'), done: (c) => c.just('attack'),
    text: () => 'Your base is under attack. Press {bunkers} twice to look, then {army}, {attack} and left-click the enemies.',
  },
  {
    id: 'focus', urgent: true, seconds: 14, glow: '#cmdcard[data-view="army"] [data-key="A"]',
    ready: (c) => c.just('focus'), done: () => false,
    text: () => 'You clicked the bunker itself, so they shoot <b>only the bunker</b> and ignore enemy soldiers. {attack} and a click on the <b>ground right beside it</b> fights the soldiers first.',
  },
  {
    id: 'army', basic: true, seconds: 60,
    ready: () => true, done: (c) => c.did('army'), glow: '[data-tab="1"]',
    text: () => 'Your bunker makes soldiers <b>for free</b>, all the time. Press {army} to select them all.',
  },
  {
    id: 'attack', basic: true, seconds: 60,
    ready: (c) => c.did('army'), done: (c) => c.did('attack'), glow: '#cmdcard[data-view="army"] [data-key="A"]',
    text: () => 'Press {attack}, then <b>left-click</b> where they should go. They walk there and fight everyone on the way.',
  },
  {
    id: 'upgrade', seconds: 40,
    ready: (c) => minerals(c) >= UPGRADES[1].baseCost, done: (c) => c.did('upgrade'), glow: '[data-tab="4"], #cmdcard [data-up="weapons"]',
    text: () => 'You have minerals to spend. Press {upgrades}, then {up-weapons}: stronger weapons for <b>every</b> soldier, for the whole match.',
  },
  {
    id: 'goal', seconds: 14,
    ready: (c) => c.w.time >= TIPS.goalAt, done: () => false, glow: '#minimap-wrap',
    pings: (c) => c.w.structures.filter((s) => s.type === ST.Bunker && !c.w.allied(s.owner, c.me) && s.id < c.w.players.length).map((s) => ({ x: s.x, y: s.y, color: '#ff4a5a' })),
    text: () => 'The enemies start in the <b>other three corners</b>, flashing on the map at the bottom left. Destroy all their bunkers to win.',
  },
  {
    id: 'gather', seconds: 20, glow: '#supply',
    ready: (c) => c.w.time < TIPS.gatherUntil && army(c) < c.w.players[c.me].supplyCap * TIPS.gatherBelow, done: (c) => army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow,
    text: (c) => `Half an army dies fast. Yours grows to <b>${c.w.players[c.me].supplyCap}</b> for free in about a minute, so wait for it before you attack a bunker.`,
  },
  {
    id: 'plan', seconds: 16,
    ready: (c) => !c.host.easy && c.w.time >= TIPS.planAt && c.w.time < TIPS.planUntil && c.w.players[c.me].bunkerCount < 2, done: () => false,
    text: () => 'Enemy corners hold out against a first army. Fight around the <b>middle</b> for now: every kill pays minerals, and those buy upgrades and a second bunker.',
  },
  {
    id: 'nuke', seconds: 20,
    ready: (c) => c.w.time >= TIPS.nukeFrom && c.w.players[c.me].nukes > 0 && !!crowd(c), done: (c) => c.did('nuke'), glow: '[data-tab="3"], #cmdcard[data-view="builder"] [data-key="N"]',
    pings: (c) => { const k = crowd(c); return k ? [{ ...k, color: '#ff4a5a' }] : []; },
    text: () => 'A big enemy crowd, flashing on the map. You have <b>one nuke</b>: press {builder}, {nuke}, then left-click them. Your Builder has to walk close, and it hits your own side too.',
  },
  {
    id: 'first', seconds: 30, glow: '#minimap-wrap',
    ready: (c) => !!c.host.easy && c.w.time < AI.easy.early.until && full(c) && !attacking(c), still: (c) => !attacking(c) && army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow, done: (c) => c.did('bunkerFell'),
    pings: (c) => { const b = nearestBunker(c); return b ? [{ x: b.x, y: b.y, color: '#ff4a5a' }] : []; },
    text: () => 'Your army is full, so go and get the <b>enemy bunker</b> flashing on the map. Many of its soldiers are away in the middle. Press {army}, {attack}, then click right beside it, and stay until it falls.',
  },
  {
    id: 'full', seconds: 25,
    ready: (c) => full(c) && !attacking(c), still: (c) => nearlyFull(c) && !attacking(c), done: (c) => !full(c) && c.just('loss1'), glow: '#supply',
    text: (c) => `Your army is full: <b>${c.w.players[c.me].supplyUsed} of ${c.w.players[c.me].supplyCap}</b>. Your bunker waits until there is room, and lost soldiers come back free. Go and fight!`,
  },
  {
    id: 'partner', seconds: 14,
    ready: (c) => c.w.partners(c.me).length > 0 && c.w.time >= TIPS.partnerAt, done: () => false, glow: '.team.own, .mate.on',
    text: (c) => `<b>${c.host.name(c.w.partners(c.me)[0].id)}</b> is your partner. You see the same things and win together. Attack where your partner's army is, and you are twice as strong.`,
  },
  {
    id: 'signal', seconds: 25, glow: '#signals button',
    ready: (c) => army(c) >= c.w.players[c.me].supplyCap * TIPS.gatherBelow && partnerAway(c), still: partnerAway,
    done: (c) => c.did('signal'),
    text: (c) => `You found an enemy bunker. Hold <kbd>${ALT}</kbd> and click it to call <b>${c.host.name(c.w.partners(c.me)[0].id)}</b> there. Wait until that army arrives, then attack together.`,
  },
  {
    id: 'stuck', seconds: 20, label: 'Try another plan',
    ready: (c) => c.losses >= COACH.stuckAfter && !attacking(c), done: () => false,
    text: (c) => (c.w.players[c.me].bunkerCount < 2
      ? `The same attack will not get better. Keep everyone home and save <b>${BUNKER} minerals</b> for a second bunker, so that new soldiers come twice as fast.`
      : 'The same attack will not get better. Wait until your army is full, then strike while that team is busy with somebody else.')
      + (c.w.partners(c.me).some((p) => p.alive) ? ' Go when your partner goes.' : ''),
  },
  {
    id: 'crystal', seconds: 25,
    ready: (c) => !!crystal(c), still: (c) => !!crystal(c), done: (c) => c.did('crystal'),
    pings: (c) => { const k = crystal(c); return k ? [{ x: k.x, y: k.y, color: CRYSTALS[k.kind].color }] : []; },
    text: (c) => { const k = crystal(c); return `A crystal, flashing on the map. Walk any soldier over it for <b>+${k ? CRYSTALS[k.kind].value : CRYSTALS[0].value} minerals</b>.`; },
  },
  {
    id: 'again', seconds: 14, glow: '[data-tab="1"]',
    ready: (c) => c.did('attack') && c.host.selected() > 0 && army(c) - c.host.selected() >= TIPS.leftBehind, done: (c) => c.just('army'),
    text: (c) => `<b>${army(c) - c.host.selected()} soldiers</b> are not in your group. Press {army} again before each attack to take everyone.`,
  },
  {
    id: 'rally', basic: true, seconds: 25,
    ready: (c) => c.w.time >= TIPS.rallyAt && c.did('attack'), done: (c) => c.did('rally'), glow: '[data-tab="2"]',
    text: () => 'New soldiers wait at home. Press {bunkers}, then <b>right-click</b> a safe spot closer to the fight, and they will gather there.',
  },
  {
    id: 'bunker', seconds: 45,
    ready: (c) => minerals(c) >= STRUCT_STATS[ST.Bunker].cost && c.w.players[c.me].bunkerCount < 2, done: (c) => c.did('bunker'), glow: '[data-tab="3"], #cmdcard[data-view="builder"] [data-key="Z"]',
    text: () => 'You can pay for a <b>second bunker</b>. Press {builder}, {build0}, then click a tile. The floor symbol shows which soldiers it makes. Stay away from enemies: it takes a minute.',
  },
  {
    id: 'save', seconds: 14,
    ready: (c) => c.w.players[c.me].bunkerCount < 2 && (soldierLevels(c) >= TIPS.saveAfterLevels || (c.w.time >= TIPS.saveAt && soldierLevels(c) > 0)), done: (c) => c.did('bunker'), glow: '#resources',
    text: () => `Good upgrades. Now save up <b>${BUNKER} minerals</b> for a second bunker: new soldiers come twice as fast, and you are not out if one falls.`,
  },
  {
    id: 'levels', seconds: 30, glow: '[data-tab="4"], #cmdcard [data-up="weapons"], #cmdcard [data-up="armor"]',
    ready: (c) => c.w.players[c.me].bunkerCount >= 2 && soldierLevels(c) < c.w.players[c.me].bunkerCount * TIPS.levelsPerBunker && minerals(c) >= c.w.upgradeCostFor(c.me, 'weapons'),
    done: (c) => soldierLevels(c) >= c.w.players[c.me].bunkerCount * TIPS.levelsPerBunker,
    text: () => 'Another bunker means more soldiers, and each upgrade makes <b>all of them</b> stronger. Press {upgrades} and buy a few levels after every new bunker: first {up-weapons} Weapons and {up-armor} Armor.',
  },
  {
    id: 'elite', seconds: 20,
    ready: (c) => c.w.players[c.me].bunkerCount >= 2 && minerals(c) >= STRUCT_ORDERS.elite.cost, done: (c) => c.did('elite'), glow: '[data-tab="2"]',
    text: () => 'Two ways to grow now: another bunker ({builder}, {build0}), or make one <b>elite</b> ({bunkers}, {elite}) for much stronger soldiers and the Howitzer.',
  },
  {
    id: 'cache', seconds: 25, glow: '#supply',
    ready: (c) => full(c) && !owns(c, ST.Depot) && affords(c, ST.Depot), still: nearlyFull, done: (c) => owns(c, ST.Depot),
    text: () => `Your army is as big as it may get. A <b>Supply Cache</b> makes room for ${SUPPLY.perDepot} more soldiers and costs only ${STRUCT_STATS[ST.Depot].cost}: press {builder}, {${buildKey(ST.Depot)}}, then click a free spot beside your bunkers.`,
  },
  {
    id: 'howitzer', seconds: 40, glow: '[data-tab="3"], #cmdcard[data-view="builder"] [data-key="G"]',
    ready: (c) => affords(c, ST.GunSite) && c.w.howitzerCount(c.me) === 0, done: (c) => c.w.howitzerCount(c.me) > 0,
    text: () => `You can pay for a <b>Howitzer</b>, the giant gun that wrecks bunkers from far away. Press {builder}, {${buildKey(ST.GunSite)}}, then click a spot behind your soldiers, close to the front.`,
  },
  {
    id: 'gun', seconds: 25, glow: '[data-tab="5"]',
    ready: (c) => c.w.units.some((u) => u.alive && u.owner === c.me && u.type === UT.Howitzer), done: (c) => c.did('deploy'),
    text: () => 'Your Howitzer is ready. It only drives when it is packed up: press {howitzers}, then {deploy}, and <b>right-click</b> a spot closer to an enemy bunker. Press {deploy} again there, and keep soldiers in front of it.',
  },
  {
    id: 'buynuke', seconds: 20, glow: '[data-tab="4"], #cmdcard [data-key="N"]',
    ready: (c) => c.w.players[c.me].nukes === 0 && minerals(c) >= NUKE.cost && !c.w.buyNukeError(c.me), done: (c) => c.w.players[c.me].nukes > 0 || c.w.players[c.me].nukeArm > 0,
    text: () => 'You can pay for <b>another nuke</b>: press {upgrades}, then {buyNuke}. A minute later it is ready to clear a whole army out of your way.',
  },
  {
    id: 'send', seconds: 16,
    ready: (c) => c.w.time >= TRADE.opensAt && partnerPoorer(c), still: partnerPoorer, done: (c) => c.did('send'),
    text: (c) => `You have more minerals than your partner. Press <kbd>Esc</kbd> to send <b>${c.host.name(c.w.partners(c.me)[0].id)}</b> some.`,
  },
  {
    id: 'menu', seconds: 12,
    ready: (c) => c.w.time >= TIPS.menuAt, done: (c) => c.did('menu'),
    text: () => '<kbd>Esc</kbd> opens the menu: settings, sound and a list of every control.',
  },
];

export interface ShownTip {
  def: TipDef;
  text: string;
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
  private loss: string | null = null;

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

  /** Call several times per second. dt is in real seconds. */
  update(dt: number, w: World): void {
    if (!w.players[this.host.human].alive) {
      this.current = null;
      return;
    }
    if (w.players[this.host.human].bunkerCount > 1) this.acted.add('bunker');
    const why = this.fights.update(w);
    if (why) {
      this.loss = why;
    }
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
    if (this.current && this.current.def.urgent) return;
    if (!this.current && this.gap > 0 && !this.list.some((d) => d.urgent && this.fits(d, c))) return;
    const next = this.list.find((d) => (!this.current || d.urgent) && this.fits(d, c));
    if (!next) return;
    if (this.current) this.used.delete(this.current.def.id); // pushed aside, so it may come back
    this.current = { def: next, text: next.text(c) };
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
