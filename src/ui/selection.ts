import { RING_SPAWN, SENSOR, SHIELD, SIEGE, SIM_HZ, ST, STRUCT_STATS, TILE, TIPS, TURRET, U, UNIT_STATS, UPGRADE_EFFECTS, UT, statsOf, type UnitType } from '../config';
import { hitsOf, livingSoldier } from '../collection/look';
import type { Game } from '../game';
import type { Marker, Spot } from '../render/feedback';
import { TEAM_HUD as TEAM, TEAM_INK } from '../render/palette';
import { withKeys } from '../settings/keys';
import { screenShake } from '../settings/list';
import { sharpness, uiScale } from '../settings/uiScale';
import { Order, type Structure, type Unit } from '../sim/entities';
import type { World } from '../sim/world';
import { called, doing, inOrder, jobOf, looks, purpose, timeLeft, workOf, type Work } from './doing';
import { escapeHtml, number, shortName } from './format';
import { icon, UNIT_ICONS, type SteelName } from './icons';
import { markRead, timesRead } from './learned';
import { Living } from './living';
import { cardHead, fillBar, levelOf, markup, quoted, text } from './parts';
import { picture, scarsFile, type PictureName } from './portraits';
import { rankOf } from './ranks';
import { drawLife, drawSquad, inTens, markCanvas, markSize, oneLine } from './roster';
import { matchups, prize, sumUp } from './strength';
import { SUMS, hasNext, sumOf } from './sums';
import { CAN_BUILD, worthBuilding } from './tabs';
import { veteran, type Wear } from './wear';
import './selection.css';

/** Largest seat in a bunker, in HUD pixels. */
const SEAT = 30;
/** How many buildings go where: rows, and places below each tab. */
const GRIDS = [[1, 1], [2, 1], [2, 2], [3, 2], [3, 3]] as const;
/** Side of a picture: as wide as a block of the panel, see --u in style.css. */
const FACE = 148;
const SMALL_FACE = 88;
/** In pictures below this size black holes are most of what one sees, so there they are fainter. */
const SMALL = 100;
const FAINT = 0.55;
/** In how many parts the health of a building stands, like above it on the battlefield. A soldier's is one. */
const SECTIONS = 10;
/** How soldiers step together when a kind of them is gone. */
const RANKS = { duration: 320, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' } as const;
/** Pictures of what has no portrait. */
export const STRUCT_ICONS: Record<number, SteelName> = {
  [ST.Bunker]: 'bunker', [ST.Depot]: 'depot', [ST.Sensor]: 'sensor', [ST.Shield]: 'shieldTower', [ST.Turret]: 'turret', [ST.GunSite]: 'howitzer',
};

const tip = (html: string) => `data-tip="${quoted(html)}"`;
/** The place for a picture. A `portrait` is a button, see Hud, and a `still` is not. `ring` is the tile a bunker stands on, and `who` it is when it shows what a battle does to it. */
const place = (kind: 'portrait' | 'still', { picture: name, ring }: { picture: PictureName; ring: number }, words = '', who: number | '' = '') =>
  `<span class="${kind}${name === 'sensor' ? ' tall' : ''}" data-picture="${name}" data-ring="${ring}" data-who="${who}" ${words && tip(words)}></span>`;
/** Who somebody is in `Living`: a kind of soldier, or a building. */
const nameOf = (thing: Unit | Structure): number => ('look' in thing ? 100 + thing.id : thing.type);
/** The place for a number and what it is. */
const stat = (id: string, label: string, words: string, sign = '', below = label) =>
  `<span class="num" data-stat="${id}" data-words="${quoted(cardHead(label[0].toUpperCase() + label.slice(1)) + words)}">${sign}<b></b><em>${below}</em></span>`;
const elite = (thing: { elite: boolean }, name: string) => (thing.elite ? `Elite ${name}` : name);

/** Without a zero that says nothing. */
const exact = (n: number, digits: number): string => String(+n.toFixed(digits));

/** Pictures of several kinds are buttons, see Game.narrow. */
const PICK = `<br>${withKeys('Click for only these, {Shift} + click to leave them out')}`;
/** With only one there is nothing to pick from, so it shows where they are, see Input.find. */
const WHERE = 'Click to see where they are';
const WHERE_IT_IS = 'Click to see where it is';
/** All there is about one thing, from the top down. */
interface About {
  attrs?: string;
  face: string;
  /** Who it is, and at the other end of that line what it is doing or whose it is. */
  who: string;
  /** A few small words to know about it. */
  note: string;
  /** How much is left of it. */
  left: string;
  /** Half a tab apart. */
  numbers: string;
  last?: string;
}
/** It is as wide as all tabs. */
const about = ({ attrs = '', face, who, note, left, numbers, last = '' }: About) =>
  `<div class="one" ${attrs}>${face}<div class="sel-who">${who}</div><div class="sel-note">${note}</div>${left}<div class="numbers">${numbers}</div>${last}</div>`;
const NAME = '<span class="names"><b></b><span class="record"></span></span>';
/** What it is doing, and how many more orders wait. */
const DOING = '<span class="status"></span><small></small>';
/** What one's own are doing, over a line that says how far they are. */
const OWN = `${NAME}<span class="doing">${DOING}<span class="meter"><i></i></span></span>`;
/** Of somebody else's one asks first whose it is. What it is doing, or what it means for the player, stands below the name. */
const theirs = (owner: number) => `${NAME}<span class="owner" style="color: ${TEAM_INK[owner]}"><b></b><i></i></span>`;
const LIFE = '<div class="sel-life"><canvas class="life"></canvas><span class="hp"><b></b><small></small></span></div>';
/** While a Builder works, the line says how far that is. Its own health is a number, and only once it is hurt. */
const WORK = '<div class="sel-life"><canvas class="life"></canvas></div>';
/** What such a line shows: health, or how far something is (`work`). */
interface Bar { share: number; sections: number; work?: boolean }
/** The name of a kind of soldier behind their number, and how many of them are elite. */
const CREW = '<b></b><span class="name"></span><small data-tip="Elite: from an elite bunker, and much stronger"></small>';

const RANGE = 'How far it shoots, in tenths of a tile';
const ARMOR = 'Taken off every shot that hits it';
/** The places for the numbers of a kind of soldier, in the order of the upgrades. Armor is the first number of everything. */
const numbersOf = (type: UnitType) => [
  stat('armor', 'armor', ARMOR),
  ...(type === UT.Builder ? [] : [stat('damage', 'damage', 'Damage of one shot'), stat('range', 'range', RANGE)]),
  stat('healing', 'healing', 'Health it gets back every second, from upgrades'),
  stat('speed', 'speed', 'How far it walks in a second, in tenths of a tile'),
].join('');

/**
 * Whom a kind of soldier beats or who beats it, in words, and `why` in numbers for the card at the mouse. "Weak vs" left somebody
 * new wondering who of the two is weak, and "weak against" is too long for the line below the name.
 */
interface Fight { lead: string; whom: string; why: string }
function fights(w: World, { owner, type }: Unit): Fight[] {
  const { good, buildings, weak } = matchups(w, owner, type);
  const name = (t: UnitType) => UNIT_STATS[t].plural;
  const strong = [
    ...(good.length ? [`With the same upgrades, 10 ${name(type)} fight like ${good.map((m) => `${m.n} ${name(m.type)}`).join(', ').replace(/, (?=[^,]+$)/, ' or ')}`] : []),
    ...(buildings ? ['Their shots do extra damage to buildings'] : []),
  ];
  // with the sign of their tile, so that one learns which is which. The comma is for where there is no room for signs
  const all = (kinds: ReadonlyArray<{ type: UnitType }>) => kinds.map((m) => icon(UNIT_ICONS[m.type]) + name(m.type)).join('<i>,</i> ');
  // that some are good against buildings, too, is in the card at the mouse: the line has no room for it
  const beats = good.length > 2 ? 'all others' : all(good) || (buildings ? 'buildings' : '');
  const facts: Fight[] = [
    { lead: good.length ? 'Beats' : 'Wrecks', whom: beats, why: strong.join('. ') },
    { lead: 'Loses to', whom: all(weak), why: `With the same upgrades, ${weak.map((m, i) => `10 ${name(m.type)} ${i ? 'like' : 'fight like'} ${m.n}${i ? '' : ` ${name(type)}`}`).join(', ')}` },
  ];
  return facts.filter(({ whom }) => whom);
}

/**
 * What a player has to find out about a bunker and about the Builder. It stands below the name until they have read it a few
 * times, here or, for a bunker, in the card beside one on the board (hover.ts).
 */
const RULES: Readonly<Record<string, string>> = { [`struct${ST.Bunker}`]: 'Its tile decides which soldiers', [`unit${UT.Builder}`]: 'Repairs buildings and Howitzers' };
const rule = (id: string, about: string, sign = ''): string => (timesRead(id) >= TIPS.reads ? '' : `<span class="rule" data-rule="${id}" ${tip(about)}>${sign}${RULES[id]}</span>`);
/** For so many seconds it has to stand there before that counts. */
const readIn = (id: string): number => TIPS.noticed + RULES[id].length / TIPS.letters;

const tileRule = (s: Structure): string => (s.elite ? ''
  : rule(`struct${ST.Bunker}`, `From the edge of the board to the middle:<br>${RING_SPAWN.map((u) => `${icon(UNIT_ICONS[u])}<b>${UNIT_STATS[u].plural}</b>`).join('<br>')}`, icon(UNIT_ICONS[RING_SPAWN[s.ring]])));

/** What a kind of soldier is good for, as the small line below its name. */
const goodFor = (w: World, u: Unit): string => (u.type === UT.Builder
  ? rule(`unit${UT.Builder}`, 'Right-click a building or a Howitzer of your team to repair it')
  : fights(w, u).map(({ lead, whom, why }) => `<span ${tip(why)}><b>${lead}</b> ${whom}</span>`).join(''));

/** What the strokes on the armor of these soldiers are, once there are some. */
const strokes = (g: Game, owner: number, type: UnitType): string =>
  (hitsOf(g, owner, type) ? `<br>Each stroke on the armor is an enemy building that ${owner === g.human ? 'you' : escapeHtml(g.playerName(owner))} destroyed` : '');

/** Sets the card at the mouse of something that is already there. */
const explain = (e: HTMLElement, words: string): void => {
  if ((e.dataset.tip ?? '') !== words) e.dataset.tip = words;
};

/**
 * The middle of the console: who is selected, how they are doing and what they are good for. It is only rebuilt when it
 * has to show something else; numbers, health and progress change in place, so a click never lands on a replaced element.
 */
export class SelectionPanel {
  private body: HTMLElement;
  /** What the panel was built for. */
  private built = '';
  private chosen = false;
  /** What each roster was last drawn from. */
  private drawn = new WeakMap<HTMLCanvasElement, string>();
  private living = new Living(() => this.g.view.name === 'three');
  /** The mark of the last order, see `frame`. */
  private order: Marker | undefined;
  /** For how many seconds `rule` has been there. */
  private reading = 0;

  /** `upgrade`: the one under the mouse, an empty text without one, or null while the orders of something else are shown. */
  constructor(private g: Game, private root: HTMLElement, private wear: Wear, private tabs: () => number, private upgrade: () => string | null, private fillIcons: (root: HTMLElement) => void) {
    root.innerHTML = '<div id="sel-body" class="slab"></div>';
    this.body = root.querySelector('#sel-body')!;
  }

  /** Whether only one thing or one kind of soldier is shown. */
  get single(): boolean {
    return this.find('.portrait').length === 1;
  }

  /** The player selected something else. */
  pick(): void {
    this.chosen = true;
  }

  /** Builds everything again at the next update, for a new color or new keys. */
  reset(): void {
    this.built = '';
  }

  /** Does the slow part of drawing soldiers that move, while a match is loading. */
  prepare(): void {
    this.living.prepare();
  }

  /** Call every frame. The soldiers move a little, and look to where they were just sent. */
  frame(dt: number): void {
    const [order] = this.g.effects.markers;
    if (order && order !== this.order) this.lookTo(order.at);
    this.order = order;
    if (this.root.classList.contains('hidden')) return;
    this.living.frame(dt);
    const there = this.one('.rule');
    if (!there?.clientWidth) return;
    const id = there.dataset.rule!;
    const before = this.reading;
    this.reading += dt;
    if (before < readIn(id) && this.reading >= readIn(id)) markRead(id);
  }

  private lookTo(to: Readonly<Spot>): void {
    const { cam, world, selection } = this.g;
    const squads = new Map<UnitType, { n: number; x: number; y: number }>();
    for (const id of selection) {
      const u = world.units[id];
      const s = squads.get(u.type) ?? { n: 0, x: 0, y: 0 };
      squads.set(u.type, { n: s.n + 1, x: s.x + u.x, y: s.y + u.y });
    }
    for (const [type, { n, x, y }] of squads) this.living.order(type, (cam.sx(to.x) - cam.sx(x / n)) / cam.w, (cam.sy(to.y) - cam.sy(y / n)) / cam.h);
  }

  update(): void {
    const { g } = this;
    const w = g.world;
    const units = [...g.selection].map((id) => w.units[id]);
    const structs = [...g.selStructs].map((id) => w.structures[id]);
    const { looked } = g;
    const upgrade = this.upgrade();
    const empty = upgrade === null && !(looked || units.length || structs.length);
    this.root.classList.toggle('hidden', empty);
    if (empty) return;
    if (upgrade !== null) {
      this.root.classList.remove('other');
      this.root.style.setProperty('--you', '');
      return this.sums(upgrade);
    }
    // somebody else's: in their color, with an edge around it, so nobody takes it for their own selection
    this.root.classList.toggle('other', !!looked);
    this.root.style.setProperty('--you', looked ? TEAM[looked.owner] : '');
    if (looked) {
      if ('look' in looked) this.building(looked);
      else this.unit(looked);
    } else if (units.length > 1) this.army(units);
    else if (units.length) this.unit(units[0]);
    else if (structs.length > 1) this.buildings(structs);
    else this.building(structs[0]);
  }

  /** Builds the panel for something of this player, unless it already shows that: so many things side by side, in `rows`. */
  private show(what: string, owner: number, html: () => string, columns = 1, rows = 1): void {
    const key = `${owner} ${what} ${this.tabs()} ${Object.values(this.g.skins[owner] ?? {})}`;
    if (key === this.built) return;
    this.built = key;
    this.reading = 0;
    const stood = this.chosen ? null : this.crews();
    this.body.innerHTML = html();
    this.body.classList.toggle('fresh', this.chosen); // what the player just picked settles in
    this.chosen = false;
    this.body.classList.toggle('rows', rows > 1);
    this.body.classList.toggle('tight', rows > 1 && columns > this.tabs());
    this.body.style.setProperty('--rows', String(rows));
    this.body.style.setProperty('--columns', String(columns));
    this.fillIcons(this.body);
    const color = TEAM[owner];
    this.living.clear();
    for (const e of this.find('[data-face]')) livingSoldier(this.g, this.living, +e.dataset.face!, +e.dataset.face! as UnitType, owner, rows > 1 ? SMALL_FACE : FACE, e);
    // how large a building is shown is up to the style sheet, and it is painted in just that size, or it would be blurred
    const places = this.find('[data-picture]').map((e) => {
      const c = document.createElement('canvas');
      e.prepend(c);
      return { e, c };
    });
    const sizes = places.map(({ c }) => c.getBoundingClientRect().width / uiScale());
    places.forEach(({ e, c }, i) => {
      const name = e.dataset.picture as PictureName;
      const still = picture(name, color, sizes[i], { ring: +e.dataset.ring! });
      c.replaceWith(still);
      if (e.dataset.who) this.living.add(+e.dataset.who, still, null, scarsFile(name), sizes[i] < SMALL ? FAINT : 1);
    });
    if (stood && screenShake.value) this.closeRanks(stood);
  }

  /** Where the middle of each kind of soldier is. */
  private crews(): Map<string, number> {
    return new Map(this.find('.crew').map((e) => {
      const { x, width } = e.getBoundingClientRect();
      return [e.dataset.type!, (x + width / 2) / uiScale()];
    }));
  }

  /** The last soldier of a kind fell: the others step together. */
  private closeRanks(from: Map<string, number>): void {
    for (const [type, now] of this.crews()) {
      const x = from.get(type);
      if (x !== undefined) this.one(`[data-type="${type}"]`)!.animate({ translate: [`${x - now}px`, '0px'] }, RANKS);
    }
  }

  private find(what: string): HTMLElement[] {
    return [...this.body.querySelectorAll<HTMLElement>(what)];
  }

  private one(what: string): HTMLElement | null {
    return this.body.querySelector<HTMLElement>(what);
  }

  private mark(type: UnitType, size: number, color: string): HTMLCanvasElement {
    const c = markCanvas(type, size * sharpness(), color);
    c.style.width = c.style.height = `${size}px`;
    return c;
  }

  // ------------------------------------------------------------------ soldiers

  private army(units: Unit[]): void {
    const w = this.g.world;
    const squads = new Map<UnitType, Unit[]>();
    for (const u of units) {
      const squad = squads.get(u.type);
      if (squad) squad.push(u);
      else squads.set(u.type, [u]);
    }
    const types = [...squads.keys()].sort((a, b) => a - b);
    const who = (t: UnitType, click: string) => tip(cardHead(UNIT_STATS[t].plural) + UNIT_STATS[t].blurb + strokes(this.g, units[0].owner, t) + click);
    this.show(`army ${types}`, units[0].owner, () => (types.length === 1
      ? about({
        attrs: `data-type="${types[0]}"`, face: `<span class="portrait" data-face="${types[0]}" ${who(types[0], `<br>${WHERE}`)}></span>`,
        who: CREW, note: goodFor(w, units[0]), left: '<canvas class="roster"></canvas>', numbers: numbersOf(types[0]),
      })
      : types.map((t) => `<div class="pick crew" role="button" data-type="${t}" ${who(t, PICK)}><i class="lamp"></i><span class="portrait" data-face="${t}"></span>
        <span class="pick-name">${CREW}</span><canvas class="roster"></canvas><div class="bar"><i></i></div></div>`).join('')), types.length);
    const crews = types.map((type) => {
      const squad = squads.get(type)!;
      const healths = squad.map((u) => u.hp / w.maxHp(u.owner, u.type, u.elite)).sort((a, b) => b - a);
      const e = this.one(`[data-type="${type}"]`)!;
      const elites = squad.filter((u) => u.elite).length;
      text(e.querySelector('b'), String(squad.length));
      text(e.querySelector('.name'), squad.length > 1 ? UNIT_STATS[type].plural : UNIT_STATS[type].name);
      markup(e.querySelector('small')!, elites ? icon('elite') + (elites === squad.length ? '' : elites) : '');
      e.classList.toggle('on', this.g.subgroup === type);
      const health = healths.reduce((sum, h) => sum + h, 0) / healths.length;
      if (types.length > 1) fillBar(e, health);
      const owners = [...new Set(squad.map((u) => u.owner))]; // more than one after a partner left
      this.living.hurt(type, health, Math.max(...owners.map((p) => this.wear.of(p, type))));
      this.living.decorate(type, hitsOf(this.g, units[0].owner, type));
      return { healths, canvas: e.querySelector<HTMLCanvasElement>('.roster')! };
    });
    const largest = Math.max(...crews.map((c) => c.healths.length));
    for (const { healths, canvas } of crews) {
      const width = canvas.clientWidth;
      const rows = types.length === 1 ? oneLine(largest, width) : inTens(largest);
      const key = `${width} ${rows.row} ${sharpness()} ${healths.map((h) => Math.ceil(h * 16))}`;
      if (!width || this.drawn.get(canvas) === key) continue;
      this.drawn.set(canvas, key);
      drawSquad(canvas, healths, rows, sharpness());
    }
    if (types.length === 1) this.updateFacts(units);
  }

  private unit(u: Unit): void {
    const { g } = this;
    const w = g.world;
    const mine = g.mine(u.owner);
    const own = g.may(u.owner);
    const told = own || !!g.replay || g.revealAll || w.allied(u.owner, g.human); // what an enemy is told to do is a secret
    const job = told && u.type === UT.Builder ? jobOf(u, w) : null;
    this.show(`unit ${u.id} ${u.type} ${mine} ${told} ${job?.key}`, u.owner, () => about({
      face: `<span class="portrait" data-face="${u.type}" ${tip(`${cardHead(UNIT_STATS[u.type].name)}${UNIT_STATS[u.type].blurb}${strokes(g, u.owner, u.type)}<br>${WHERE_IT_IS}`)}></span>`,
      who: mine ? OWN : theirs(u.owner), note: !mine ? DOING : job ? '' : goodFor(w, u), left: job ? WORK : LIFE,
      numbers: job ? stat('job', job.name, '', '', job.now && job.name) + stat('health', 'health', 'What the Builder has left') : numbersOf(u.type),
      last: job ? `<div class="works">${place('still', job, '', job.repairs ? nameOf(job.repairs) : '')}</div>` : '',
    }));
    const { line, why, more } = doing(u, w);
    const waits = own && u.type === UT.Builder && u.order === Order.Idle && worthBuilding(w.players[u.owner]);
    const most = w.maxHp(u.owner, u.type, u.elite);
    this.state(u, UNIT_STATS[u.type].name, most, told
      ? { line, why: waits ? CAN_BUILD : why, share: null, warn: waits }
      : { line: sumUp(g, u), why: fights(w, u).map(({ lead, whom }) => `${lead} ${whom}`).join('. '), share: null, warn: false },
    told ? more : 0, job ? { share: job.share, sections: job.repairs && !('look' in job.repairs) ? 1 : SECTIONS, work: !job.repairs } : undefined);
    const rank = rankOf(u.kills);
    this.record(u.kills, rank === rankOf(0) ? '' : rank); // everybody begins as a recruit
    if (!job) return this.updateFacts([u]);
    this.say('job', job.now || job.name);
    this.say('health', u.hp < most ? number(Math.ceil(u.hp)) : '', `, of ${number(most)}`);
    this.one('[data-stat="health"]')!.dataset.level = levelOf(u.hp / most);
    // what is built comes out of the ground, and what is repaired loses the marks of the battle
    if (job.repairs) this.living.hurt(nameOf(job.repairs), job.share);
    else this.site(this.one('.works')!, job.ready ? null : job.share);
  }

  /** What this one has done so far, once there is something to tell. */
  private record(kills: number, rank = ''): void {
    text(this.one('.record'), kills ? `${rank && `${rank}, `}${kills} kill${kills === 1 ? '' : 's'}` : '');
  }

  /** Writes a number, or takes it away while there is nothing to say. `more` comes at the end of its card at the mouse. */
  private say(id: string, value: string, more = ''): void {
    const e = this.one(`[data-stat="${id}"]`);
    if (!e) return;
    e.classList.toggle('hidden', !value);
    text(e.querySelector('b'), value);
    explain(e, e.dataset.words! + more);
  }

  /** The same for one that upgrades raise: its card says what it was `before` them. */
  private set(id: string, now: number, before = now, digits = 0, end = ''): void {
    const more = now - before;
    this.say(id, exact(now, digits) + end, before && more > 0.05 ? `<br>${exact(before, digits)}, and ${exact(more, digits)} more from upgrades` : '');
  }

  /** The same for one that is only there once upgrades brought it. */
  private setIfAny(id: string, now: number, digits = 0): void {
    this.say(id, now ? exact(now, digits) : '');
  }

  private updateFacts(units: Unit[]): void {
    const [u] = units;
    const w = this.g.world;
    const best = units.every((v) => v.elite);
    const base = statsOf(u.type, best);
    const gun = u.type === UT.Howitzer ? (u.siege > 0.5 ? SIEGE.deployed : SIEGE.mobile) : null;
    const damage = gun ? gun.damage + gun.bonusMech : base.damage;
    this.set('damage', gun ? damage : w.unitDamage(u.owner, u.type, best), damage, 0, base.shots > 1 ? ` ×${base.shots}` : '');
    this.set('armor', w.unitArmor(u.owner, u.type, best), base.armor);
    this.set('range', (gun ? gun.range : w.unitRange(u.owner, u.type, best)) / U, (gun ? gun.range : base.range) / U, 1);
    this.set('speed', w.unitSpeed(u.owner, u.type, best) / U, base.speed / U, 1);
    this.setIfAny('healing', u.type === UT.Howitzer ? 0 : UPGRADE_EFFECTS.regen * w.players[u.owner].level('regen'), 1);
  }

  /** What all upgrades of a player add up to, and what the next level of the one under the mouse brings. */
  private sums(pointed: string): void {
    const { g } = this;
    const p = g.world.players[g.focus];
    const row = (name: string, face: string, lines: ReadonlyArray<{ id: string; label: string }>) =>
      `<div class="sums">${face}<b class="sel-name">${name}</b><div class="numbers">${lines.map(({ id, label }) => `<span class="num" data-sum="${id}"><b></b><em>${label}</em></span>`).join('')}</div></div>`;
    this.show('upgrades', p.id, () =>
      row('Soldiers', `<span class="still" data-face="${UT.Trooper}"></span>`, SUMS.soldiers)
      + row('Base', place('still', { picture: 'bunker', ring: RING_SPAWN.indexOf(UT.Trooper) }), SUMS.base), 1, 2);
    for (const line of [...SUMS.soldiers, ...SUMS.base]) {
      const e = this.one(`[data-sum="${line.id}"]`)!;
      const level = p.level(line.id);
      const next = pointed === line.id && hasNext(line.id, level);
      text(e.querySelector('b'), sumOf(line, next ? level + 1 : level));
      e.classList.toggle('none', !level);
      e.classList.toggle('next', next);
    }
  }

  // ------------------------------------------------------------------ buildings

  private building(s: Structure): void {
    const { g } = this;
    const w = g.world;
    const mine = g.mine(s.owner);
    const own = g.may(s.owner);
    const bunker = own && s.type === ST.Bunker; // nobody else knows who is inside
    const armor = w.structArmor(s);
    const repair = UPGRADE_EFFECTS.structRegen * w.players[s.owner].level('structRegen');
    const gun = s.type === ST.Turret;
    this.show(`building ${s.id} ${s.elite} ${s.upgraded} ${mine} ${own}`, s.owner, () => {
      const numbers = [
        s.type === ST.Sensor && stat('sight', 'tiles', 'How far it sees around itself'),
        s.type === ST.Shield && stat('cover', 'protection', 'What soldiers near it take less from every shot'),
        stat('armor', 'armor', ARMOR),
        gun && stat('damage', 'damage', 'Damage of one shot. It shoots very fast') + stat('range', 'range', RANGE),
        stat('repair', 'repair', 'Health it gets back every second, from upgrades'),
        stat('prize', 'reward', 'Minerals for whoever lands the last hit', '<i class="gem"></i>'),
        bunker && stat('inside', 'inside', 'Soldiers inside shoot out and cannot be hit. Select some and right-click the bunker', '<span class="sel-seats"></span>'),
      ];
      const { line, why = '' } = purpose(s);
      return about({
        face: place('portrait', looks(s), cardHead(elite(s, called(s))) + WHERE_IT_IS, nameOf(s)), who: mine ? OWN : theirs(s.owner),
        note: !mine ? DOING : s.type === ST.Bunker ? tileRule(s) : `<span ${why && tip(why)}>${line}</span>`, // what a bunker is good for is what it is doing
        left: LIFE, numbers: numbers.filter(Boolean).join(''),
      });
    });
    const work = own ? workOf(s, w) : { line: s.built ? '' : 'Under construction', share: null, warn: false };
    this.state(s, called(s), s.maxHp, mine || work.line ? work : { ...work, ...purpose(s) });
    this.one('.rule')?.classList.toggle('hidden', work.line !== purpose(s).line); // what else it does has longer words
    this.record(s.kills);
    this.site(this.one('.one')!, s.built ? null : s.progress);
    this.setIfAny('armor', armor);
    this.setIfAny('repair', repair);
    this.setIfAny('prize', prize(g, s));
    if (s.type === ST.Sensor) this.set('sight', Math.floor(SENSOR.radius / TILE));
    if (s.type === ST.Shield) this.set('cover', SHIELD.armor);
    if (gun) this.set('damage', TURRET.damage);
    if (gun) this.set('range', TURRET.range / U, undefined, 1);
    if (!bunker) return;
    this.say('inside', `${w.garrisonOf(s).length} / ${w.garrisonCapacity(s.owner)}`);
    this.seats(this.one('.sel-seats')!, s);
  }

  /** Who is inside a bunker, and how much room is left. */
  private seats(seats: HTMLElement, s: Structure): void {
    const w = this.g.world;
    const room = w.garrisonCapacity(s.owner);
    const inside = w.garrisonOf(s);
    const size = Math.floor(markSize(room, seats.clientWidth, seats.clientHeight, SEAT));
    const key = `${room} ${size} ${sharpness()} ${inside.map((u) => u.type)}`;
    if (!size || seats.dataset.key === key) return;
    seats.dataset.key = key;
    // a free seat is the dark shape of the soldier it waits for
    seats.replaceChildren(...Array.from({ length: room }, (_, i) => this.mark(inside[i]?.type ?? UT.Trooper, size, inside[i] ? '#c6cfda' : '#3a424c')));
  }

  private buildings(structs: Structure[]): void {
    const w = this.g.world;
    const all = [...structs].sort(inOrder);
    // one row while they have room for words, then two, and so on
    const [rows] = GRIDS.find(([r, c]) => all.length <= r * c * this.tabs()) ?? GRIDS[GRIDS.length - 1];
    this.show(`buildings ${all.map((s) => `${s.id}${s.elite}`)}`, all[0].owner, () => all.map((s) => {
      const unit = RING_SPAWN[s.ring];
      const bunker = s.type === ST.Bunker;
      // what tells them apart leads. All of them are bunkers, and the picture says so too, so that word is small and goes first where room is short
      const short = bunker ? `${UNIT_STATS[unit].name}<i>bunker</i>` : rows < 2 ? called(s) : shortName(s.type);
      return `<div class="pick post" role="button" data-struct="${s.id}" ${tip(cardHead(elite(s, called(s))) + (bunker ? `Makes ${UNIT_STATS[unit].plural}, because of its tile` : STRUCT_STATS[s.type].blurb) + PICK.replace('these', 'this one').replace('them', 'it'))}>
        <i class="lamp"></i>${place('portrait', looks(s), '', nameOf(s))}<span class="pick-name"><span class="name">${short}${s.elite ? icon('elite') : ''}</span><small></small></span><canvas class="life"></canvas>${bunker ? '<span class="sel-seats"></span>' : ''}<div class="bar"><i></i></div></div>`;
    }).join(''), Math.ceil(all.length / rows), rows);
    for (const s of all) {
      const e = this.one(`[data-struct="${s.id}"]`)!;
      this.health(e, s, s.maxHp);
      e.classList.toggle('off', s.retired);
      this.site(e, s.built ? null : s.progress);
      const seats = e.querySelector<HTMLElement>('.sel-seats');
      if (seats) this.seats(seats, s);
      const inside = seats && !seats.clientWidth ? w.garrisonOf(s).length : 0; // no room for the seats: in words
      text(e.querySelector('small'), !s.built ? `${timeLeft(s)}s` : s.morph ? `${Math.ceil(s.morphLeft / SIM_HZ)}s` : s.retired ? 'retired' : inside ? `${inside} inside` : '');
    }
  }

  // ------------------------------------------------------------------ shared parts

  /** The picture in a slab gets its color from the ground up while something is being built. `done` is null when nothing is. */
  private site(slab: HTMLElement, done: number | null): void {
    slab.classList.toggle('site', done !== null);
    slab.classList.toggle('plan', done === 0);
    if (done !== null) slab.style.setProperty('--done', done.toFixed(3));
  }

  /**
   * Shows how much is left of the thing in a slab: as the bar from the battlefield, or a line where that has no room, and as a
   * number when there is only one. The picture shows what a battle did to it. A building under construction is not hurt, so
   * there the bar is how far it has come.
   */
  private health(slab: HTMLElement, thing: Unit | Structure, max: number, working?: Bar): void {
    const share = thing.hp / max;
    const building = 'look' in thing;
    const grown = building && !thing.built ? thing.progress : null;
    this.living.hurt(nameOf(thing), grown === null ? share : 1, building ? 0 : veteran(thing.kills));
    if (!building) this.living.decorate(nameOf(thing), hitsOf(this.g, thing.owner, thing.type));
    this.life(slab.querySelector('.life')!, working ?? { share: grown ?? share, sections: building ? SECTIONS : 1, work: grown !== null });
    if (working) return;
    const e = slab.querySelector<HTMLElement>('.hp');
    if (!e) return fillBar(slab, grown ?? share, grown === null ? undefined : 'work');
    const [left, most] = [e.firstElementChild as HTMLElement, number(max)];
    text(left, number(Math.ceil(thing.hp)));
    text(e.lastElementChild, `/ ${most}`);
    left.style.minWidth = `${most.length - 0.6 * (most.split(',').length - 1)}ch`; // the bar beside it does not move when it gets shorter. A comma is narrower than a digit
  }

  /** The bar that is above one thing on the battlefield. */
  private life(canvas: HTMLCanvasElement, { share, sections, work }: Bar): void {
    const key = `${canvas.clientWidth} ${sharpness()} ${Math.ceil(share * 320)} ${work}`;
    if (!canvas.clientWidth || this.drawn.get(canvas) === key) return;
    this.drawn.set(canvas, key);
    drawLife(canvas, share, sections, sharpness(), work);
  }

  /** Name, health and current work of the one thing that is shown. `more`: how many orders wait. `working`: what its line shows instead of its health. */
  private state(thing: Unit | Structure, name: string, max: number, { line, why = '', share, warn }: Work, more = 0, working?: Bar): void {
    text(this.one('.names b'), elite(thing, name));
    this.health(this.one('.one')!, thing, max, working);
    const status = this.one('.status')!;
    text(status, line);
    status.classList.toggle('warn', warn);
    explain(status, why);
    const waiting = this.one('.status + small')!;
    text(waiting, more ? `+${more}` : '');
    explain(waiting, `${more} more order${more === 1 ? '' : 's'} after that`);
    const side = this.g.sideOf(thing.owner);
    text(this.one('.owner b'), this.g.shortName(thing.owner));
    text(this.one('.owner i'), side && `, ${side}`);
    const meter = this.one('.meter');
    if (!meter) return;
    meter.classList.toggle('hidden', share === null);
    (meter.firstElementChild as HTMLElement).style.width = `${100 * (share ?? 0)}%`;
  }
}
