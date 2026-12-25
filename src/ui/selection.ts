import { RING_NAMES, RING_SPAWN, SIEGE, SIM_HZ, ST, STRUCT_STATS, TURRET, U, UNIT_STATS, UPGRADE_EFFECTS, UT, statsOf, type UnitType } from '../config';
import { soldierPicture, wornBy } from '../collection/look';
import type { Game } from '../game';
import type { Marker, Spot } from '../render/feedback';
import { TEAM_HUD as TEAM } from '../render/palette';
import { sharpness } from '../settings/uiScale';
import { Order, type Structure, type Unit } from '../sim/entities';
import { doing, jobOf, looks, shortName, supplyOf, workOf, type Work } from './doing';
import { UNIT_ICONS, icon, type IconName } from './icons';
import { Living } from './living';
import { cardHead, cutCorners, fillBar, markup, quoted, text } from './parts';
import { picture, turnFile, unitPicture, type PictureName } from './portraits';
import { rankOf } from './ranks';
import { drawRoster, markCanvas, markSize, matchups } from './roster';
import { sumUp } from './strength';
import { SUMS, hasNext, sumOf } from './sums';
import { worthBuilding } from './tabs';
import './selection.css';

/** Largest mark in a roster and of a seat in a bunker, in HUD pixels. */
const MARK = 24;
const SEAT = 30;
/** Side of a picture: as wide as a block of the panel, see --u in style.css. */
const FACE = 148;
/** Pictures of what has no portrait. */
export const STRUCT_ICONS: Record<number, IconName> = {
  [ST.Bunker]: 'bunker', [ST.Depot]: 'depot', [ST.Sensor]: 'sensor', [ST.Shield]: 'shieldTower', [ST.Turret]: 'turret', [ST.GunSite]: 'howitzer',
};

const whole = (n: number) => Math.round(n).toLocaleString('en-US');
const tip = (html: string) => `data-tip="${quoted(html)}"`;
/** The place for a picture. A `portrait` is a button, see Hud, and a `still` is not. `ring` is the tile a bunker stands on. */
const place = (kind: 'portrait' | 'still', { picture: name, ring }: { picture: PictureName; ring: number }, words = '') =>
  `<span class="${kind}${name === 'sensor' ? ' tall' : ''}" data-picture="${name}" data-ring="${ring}" ${words && tip(words)}></span>`;
/** The place for a number and what it is. A second, green number behind it is what upgrades add. */
const stat = (id: string, name: IconName, label: string, words: string) =>
  `<span class="sel-stat" data-stat="${id}" ${tip(cardHead(label[0].toUpperCase() + label.slice(1)) + words)}><b></b><i></i><em>${icon(name)}${label}</em></span>`;
const elite = (thing: { elite: boolean }, name: string) => (thing.elite ? `Elite ${name}` : name);

/** Without a zero that says nothing. */
const number = (n: number, digits: number): string => String(+n.toFixed(digits));

/** Pictures of several kinds are buttons, see Game.narrow. */
const PICK = '<br>Click for only these, Shift + click to leave them out';
/** With only one there is nothing to pick from, so it shows where they are, see Input.find. */
const WHERE = 'Click to see where they are';
const WHERE_IT_IS = 'Click to see where it is';
const STATE = '<b class="sel-name"></b><span class="sel-sub"><small></small><span class="record"></span><span class="hp"></span></span><div class="bar"><i></i></div><span class="status"></span><div class="meter"><i></i></div>';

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

  /** `upgrade`: the one under the mouse, an empty text without one, or null while the orders of something else are shown. */
  constructor(private g: Game, private root: HTMLElement, private tabs: () => number, private upgrade: () => string | null, private fillIcons: (root: HTMLElement) => void) {
    root.innerHTML = '<div id="sel-body"></div>';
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
    this.living.frame(dt);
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

  /** Builds the panel for something of this player, unless it already shows that. `rows` of small slabs, or all of them side by side. */
  private show(what: string, owner: number, html: () => string, rows = 1): void {
    const key = `${owner} ${what} ${rows} ${Object.values(this.g.skins[owner] ?? {})}`;
    if (key === this.built) return;
    this.built = key;
    this.body.innerHTML = html();
    this.body.classList.toggle('fresh', this.chosen); // what the player just picked settles in. When a kind of soldier dies out, nothing moves
    this.chosen = false;
    // the console ends here, so the lower corners are cut. A last row with fewer slabs has wider ones
    const slabs = [...this.body.children] as HTMLElement[];
    const columns = Math.ceil(slabs.length / rows);
    this.body.classList.toggle('rows', rows > 1);
    this.body.classList.toggle('tight', rows > 1 && columns > this.tabs());
    this.body.style.setProperty('--rows', String(rows));
    this.body.style.setProperty('--columns', String(columns));
    slabs.forEach((e, i) => cutCorners(e, `${i === columns * (rows - 1) ? 'bl ' : ''}${i === slabs.length - 1 ? 'br' : ''}`.trim()));
    this.fillIcons(this.body);
    const color = TEAM[owner];
    this.living.clear();
    for (const e of this.find('[data-face]')) {
      const type = +e.dataset.face! as UnitType;
      const still = soldierPicture(this.g, type, owner, FACE);
      const map = turnFile(unitPicture(type), wornBy(this.g, owner, type));
      e.prepend(still);
      if (map) this.living.add(type, still, map);
    }
    for (const e of this.find('[data-picture]')) e.prepend(picture(e.dataset.picture as PictureName, color, FACE, { ring: +e.dataset.ring! }));
    for (const c of this.find('.post canvas')) c.removeAttribute('style'); // the style sheet fits these into their slabs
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
    this.show(`army ${types}`, units[0].owner, () =>
      types.map((t) => `<div class="pick crew slab" role="button" data-type="${t}" ${tip(cardHead(UNIT_STATS[t].plural) + UNIT_STATS[t].blurb + (types.length > 1 ? PICK : `<br>${WHERE}`))}><span class="portrait" data-face="${t}"></span>
        <span class="pick-name"><b></b><span class="name"></span><small data-tip="Elite: from an elite bunker, and much stronger"></small></span><canvas class="roster"></canvas><div class="bar"><i></i></div></div>`).join('') +
      (types.length === 1 ? this.facts(types[0], 'your') : ''));
    const crews = types.map((type) => {
      const squad = squads.get(type)!;
      const healths = squad.map((u) => u.hp / w.maxHp(u.owner, u.type, u.elite)).sort((a, b) => b - a);
      const e = this.one(`.crew[data-type="${type}"]`)!;
      const elites = squad.filter((u) => u.elite).length;
      text(e.querySelector('b'), String(squad.length));
      text(e.querySelector('.name'), squad.length > 1 ? UNIT_STATS[type].plural : UNIT_STATS[type].name);
      markup(e.querySelector('small')!, elites ? icon('elite') + (elites === squad.length ? '' : elites) : '');
      e.classList.toggle('on', this.g.subgroup === type);
      fillBar(e, healths.reduce((sum, h) => sum + h, 0) / healths.length);
      return { type, healths, canvas: e.querySelector<HTMLCanvasElement>('.roster')! };
    });
    // one size for all of them, so more marks always means more soldiers
    const size = Math.min(...crews.map(({ healths, canvas }) => markSize(healths.length, canvas.clientWidth, canvas.clientHeight, MARK)));
    for (const { type, healths, canvas } of crews) {
      const key = `${size} ${canvas.clientWidth} ${canvas.clientHeight} ${sharpness()} ${healths.map((h) => Math.ceil(h * 12))}`;
      if (!size || this.drawn.get(canvas) === key) continue;
      this.drawn.set(canvas, key);
      drawRoster(canvas, type, healths, size, sharpness());
    }
    if (types.length === 1) this.updateFacts(units);
  }

  private unit(u: Unit): void {
    const w = this.g.world;
    const own = this.g.may(u.owner);
    const job = own && u.type === UT.Builder ? jobOf(u, w) : null;
    this.show(`unit ${u.id} ${u.type} ${own} ${job?.key}`, u.owner, () =>
      `<div class="subject slab"><span class="portrait" data-face="${u.type}" ${tip(`${cardHead(UNIT_STATS[u.type].name)}${UNIT_STATS[u.type].blurb}<br>${WHERE_IT_IS}`)}></span>${STATE}</div>${
        job ? `<div class="job slab">${place('still', job)}<b></b><small></small></div>` : this.facts(u.type, own ? 'your' : 'their')}`);
    this.state(u, UNIT_STATS[u.type].name, w.maxHp(u.owner, u.type, u.elite), !own ? this.stranger(u) : {
      line: doing(u, w), share: null, warn: u.type === UT.Builder && u.order === Order.Idle && worthBuilding(w.players[u.owner]),
    });
    if (u.type !== UT.Builder) this.record(`Kills: ${u.kills}`, `Rank: ${rankOf(u.kills)}`);
    const e = this.one('.job');
    if (!job || !e) return this.updateFacts([u]);
    text(e.querySelector('b'), `${Math.floor(job.share * 100)}%`);
    text(e.querySelector('small'), job.note);
    this.site(e, job.share);
  }

  /** What this one has done so far. */
  private record(...parts: string[]): void {
    text(this.one('.record'), parts.join('   '));
  }

  /** Numbers of one type, and what it is good and bad against. `whose` upgrades: "your" or "their". */
  private facts(type: UnitType, whose: string): string {
    const builder = type === UT.Builder;
    const green = `Green is what ${whose} upgrades add.`;
    const { good, buildings, weak } = matchups(type);
    const list = (types: UnitType[]) => types.map((t) => icon(UNIT_ICONS[t])).join('');
    const names = (types: UnitType[]) => types.map((t) => UNIT_STATS[t].plural);
    const strong = list(good) + (buildings ? icon('bunker') : '');
    const stats = [
      builder ? '' : stat('damage', 'weapons', 'damage', `Damage of one shot. ${green}`),
      stat('armor', 'armor', 'armor', `Taken off every shot that hits it. ${green}`),
      builder ? '' : stat('range', 'range', 'range', 'How far it shoots, in tenths of a tile'),
      stat('speed', 'speed', 'speed', 'How far it walks in a second, in tenths of a tile'),
      stat('healing', 'regen', 'healing', `Health it gets back every second, from ${whose} upgrades`),
    ];
    const lines = builder ? [`<span class="sel-can" data-tip="Right-click a building or a Howitzer of your team to repair it">Repairs${icon('bunker')}${icon('howitzer')}</span>`] : [
      strong && `<span class="sel-good" data-tip="Its shots do extra damage to ${[...names(good), ...(buildings ? ['buildings'] : [])].join(', ')}">Good vs${strong}</span>`,
      type !== UT.Howitzer && weak.length && `<span class="sel-weak" data-tip="${names(weak).join(', ')} do extra damage to it">Weak vs${list(weak)}</span>`,
    ];
    return `<div class="facts slab"><div class="sel-stats">${stats.join('')}</div><div class="versus">${lines.filter(Boolean).join('')}</div></div>`;
  }

  /** Writes a number, and behind it in green what upgrades added to `before`. */
  private set(id: string, now: number, before = now, digits = 0, end = ''): void {
    const e = this.one(`[data-stat="${id}"]`);
    if (!e) return;
    const more = now - before;
    text(e.querySelector('b'), number(now, digits) + end);
    text(e.querySelector('i'), before && more > 0.05 ? `+${number(more, digits)}` : '');
  }

  /** The same for one that is only there once upgrades brought it. */
  private setIfAny(id: string, now: number, digits = 0): void {
    this.set(id, now, now, digits);
    this.one(`[data-stat="${id}"]`)?.classList.toggle('hidden', !now);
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
    const list = (lines: ReadonlyArray<(typeof SUMS)[keyof typeof SUMS][number]>) =>
      lines.map(({ id, icon: name, label }) => `<span class="sum" data-sum="${id}"><em>${icon(name)}${label}</em><b></b></span>`).join('');
    this.show('upgrades', p.id, () =>
      `<div class="sums slab"><span class="still" data-face="${UT.Trooper}"></span><b class="sel-name">Infantry</b><div class="sum-list">${list(SUMS.infantry)}</div></div>
      <div class="sums slab">${place('still', { picture: 'bunker', ring: RING_SPAWN.indexOf(UT.Trooper) })}<b class="sel-name">Buildings</b><div class="sum-list">${list(SUMS.buildings)}</div></div>`);
    for (const line of [...SUMS.infantry, ...SUMS.buildings]) {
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
    const own = g.may(s.owner);
    const bunker = own && s.type === ST.Bunker; // nobody else knows who is inside
    const armor = w.structArmor(s);
    const repair = UPGRADE_EFFECTS.structRegen * w.players[s.owner].level('structRegen');
    const depot = s.type === ST.Depot;
    const gun = s.type === ST.Turret;
    const facts = bunker || depot || gun || armor > 0 || repair > 0;
    this.show(`building ${s.id} ${s.elite} ${own} ${facts}`, s.owner, () => {
      const stats = [
        bunker && stat('inside', 'capacity', 'inside', 'Soldiers inside shoot out and cannot be hit. Select some and right-click the bunker'),
        depot && stat('supply', 'depot', 'supply', 'Room for more soldiers in the army'),
        gun && stat('damage', 'weapons', 'damage', 'Damage of one shot. It shoots very fast') + stat('range', 'range', 'range', 'How far it shoots, in tenths of a tile'),
        stat('armor', 'armor', 'armor', 'Taken off every shot that hits it'),
        stat('repair', 'regen', 'repair', 'Health it gets back every second, from upgrades'),
      ];
      return `<div class="subject slab">${place('portrait', looks(s), cardHead(STRUCT_STATS[s.type].name) + WHERE_IT_IS)}${STATE}</div>${facts ? `<div class="facts slab"><div class="sel-stats">${stats.filter(Boolean).join('')}</div>${bunker ? '<span class="sel-seats"></span>' : ''}</div>` : ''}`;
    });
    this.state(s, STRUCT_STATS[s.type].name, s.maxHp, own ? workOf(s, w) : this.stranger(s));
    this.record(...(own && (s.type === ST.Bunker || gun) ? [`Kills: ${s.kills}`] : [])); // the name of an enemy needs that room
    this.site(this.one('.subject')!, s.built ? null : s.progress);
    if (!facts) return;
    this.setIfAny('armor', armor);
    this.setIfAny('repair', repair);
    this.set('supply', supplyOf(s));
    this.set('damage', TURRET.damage);
    this.set('range', TURRET.range / U, undefined, 1);
    if (!bunker) return;
    const room = w.garrisonCapacity(s.owner);
    const inside = w.garrisonOf(s);
    text(this.one('[data-stat="inside"] b'), `${inside.length} / ${room}`);
    const seats = this.one('.sel-seats')!;
    const key = `${room} ${inside.map((u) => u.type)}`;
    if (seats.dataset.key === key) return;
    seats.dataset.key = key;
    const size = Math.floor(markSize(room, seats.clientWidth, seats.clientHeight, SEAT));
    // a free seat is the dark shape of the soldier it waits for
    seats.replaceChildren(...Array.from({ length: room }, (_, i) => this.mark(inside[i]?.type ?? UT.Trooper, size, inside[i] ? '#c6cfda' : '#3a424c')));
  }

  private buildings(structs: Structure[]): void {
    const w = this.g.world;
    const all = [...structs].sort((a, b) => a.type - b.type || b.ring - a.ring || a.id - b.id);
    // the panel stays as wide as the tabs: more buildings go into two rows, and even more into three
    const side = this.tabs();
    const rows = all.length <= side + 1 ? 1 : all.length <= 4 * side ? 2 : 3;
    this.show(`buildings ${all.map((s) => `${s.id}${s.elite}`)}`, all[0].owner, () => all.map((s) => {
      const unit = RING_SPAWN[s.ring];
      const bunker = s.type === ST.Bunker;
      const name = elite(s, bunker ? UNIT_STATS[unit].name : STRUCT_STATS[s.type].name);
      const kind = bunker ? ' bunker' : ''; // the picture says that too, so it goes first where room is short
      return `<div class="pick post slab" role="button" data-struct="${s.id}" ${tip(cardHead(name + kind) + (bunker ? `${RING_NAMES[s.ring]}: makes ${UNIT_STATS[unit].plural}` : STRUCT_STATS[s.type].blurb) + PICK.replace('these', 'this one').replace('them', 'it'))}>
        ${place('portrait', looks(s))}<span class="pick-name"><span class="name">${bunker || rows < 2 ? name : shortName(s.type)}</span><small></small></span><div class="bar"><i></i></div></div>`;
    }).join(''), rows);
    for (const s of all) {
      const e = this.one(`[data-struct="${s.id}"]`)!;
      fillBar(e, s.built ? s.hp / s.maxHp : s.progress, s.built ? undefined : 'work');
      e.classList.toggle('off', s.retired);
      this.site(e, s.built ? null : s.progress);
      const inside = s.type === ST.Bunker ? w.garrisonOf(s).length : 0;
      text(e.querySelector('small'), !s.built ? `${Math.floor(s.progress * 100)}% built` : s.morph ? `ready in ${Math.ceil(s.morphLeft / SIM_HZ)}s` : s.retired ? 'retired' : inside ? `${inside} inside` : '');
    }
  }

  // ------------------------------------------------------------------ shared parts

  private stranger(thing: Unit | Structure): Work {
    return { line: sumUp(this.g, thing), share: null, warn: false };
  }

  /** The picture in a slab gets its color from the ground up while something is being built. `done` is null when nothing is. */
  private site(slab: HTMLElement, done: number | null): void {
    slab.classList.toggle('site', done !== null);
    slab.classList.toggle('plan', done === 0);
    if (done !== null) slab.style.setProperty('--done', done.toFixed(3));
  }

  /** Name, health and current work of the one thing that is shown. */
  private state(thing: Unit | Structure, name: string, max: number, { line, share, warn }: Work): void {
    text(this.one('.sel-name'), elite(thing, name));
    text(this.one('.sel-sub small'), this.g.mine(thing.owner) ? '' : this.g.sideOf(thing.owner));
    text(this.one('.hp'), `${whole(Math.ceil(thing.hp))} / ${whole(max)}`);
    fillBar(this.one('.subject')!, thing.hp / max);
    const status = this.one('.status')!;
    text(status, line);
    status.classList.toggle('warn', warn);
    const meter = this.one('.meter')!;
    meter.classList.toggle('hidden', share === null);
    (meter.firstElementChild as HTMLElement).style.width = `${100 * (share ?? 0)}%`;
  }
}
