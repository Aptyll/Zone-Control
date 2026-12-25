import {
  RING_NAMES, RING_SPAWN, SIEGE, SIM_HZ, SPAWN, ST, STRUCT_ORDERS, STRUCT_STATS, TURRET, U, UNIT_STATS, UPGRADES, UPGRADE_EFFECTS, UT, statsOf, type UnitType,
} from '../config';
import { soldierPicture } from '../collection/look';
import type { Game } from '../game';
import { TEAM } from '../render/palette';
import { spawnFraction } from '../render/view';
import { uiScale } from '../settings/uiScale';
import { Order, type Structure, type Unit } from '../sim/entities';
import { icon, type IconName } from './icons';
import { fillBar, text } from './parts';
import { buildingPicture } from './portraits';
import { rankOf } from './ranks';
import { drawRoster, markCanvas, markSize, matchups } from './roster';
import { sumUp } from './strength';
import './selection.css';

/** Largest mark in a roster, in HUD pixels. */
const MARK = 24;
/** Side of the big picture, as high as the panel's content. */
const FACE = 100;
/** Buildings narrower than this go into two rows. */
const POST = 80;
const UNIT_BADGES = ['weapons', 'armor', 'range', 'regen', 'speed'];
const BUILDING_BADGES = ['structArmor', 'structRegen', 'capacity'];
/** Pictures of what has no portrait. */
export const STRUCT_ICONS: Record<number, IconName> = {
  [ST.Bunker]: 'bunker', [ST.Depot]: 'depot', [ST.Sensor]: 'sensor', [ST.Shield]: 'shieldTower', [ST.Turret]: 'turret', [ST.GunSite]: 'howitzer',
};

const whole = (n: number) => Math.round(n).toLocaleString('en-US');
/** The place for the picture of a building. */
const face = (s: Structure, tip = '') => `<span class="portrait${s.type === ST.Sensor ? ' tall' : ''}" data-building="${s.id}"${tip && ` data-tip="${tip}"`}></span>`;
const elite = (thing: { elite: boolean }, name: string) => (thing.elite ? `Elite ${name}` : name);

/** What something is doing, how far along it is, and whether the player should do something about it. */
interface Work { line: string; share: number | null; warn: boolean }
/** Pictures of several kinds are buttons, see Game.narrow. */
const PICK = '<br>Click for only these, Shift + click to leave them out';
/** With only one there is nothing to pick from, so it shows where they are, see Input.find. */
const WHERE = 'Click to see where they are';
const WHERE_IT_IS = 'Click to see where it is';
const STATE = '<div class="state"><div class="sel-who"><b></b><small></small><span class="hp"></span></div><div class="bar"><i></i></div><span class="record"></span><span class="status"></span><div class="meter"><i></i></div></div>';

/**
 * The middle of the console: who is selected, how they are doing and what they are good for. It is only rebuilt when it
 * has to show something else; numbers, health and progress change in place, so a click never lands on a replaced element.
 */
export class SelectionPanel {
  private body: HTMLElement;
  private badges: HTMLElement;
  /** What the panel was built for. */
  private built = '';
  private badgeHtml = '';
  /** What each roster was last drawn from. */
  private drawn = new WeakMap<HTMLCanvasElement, string>();

  constructor(private g: Game, private root: HTMLElement, private upgradesOpen: () => boolean, private fillIcons: (root: HTMLElement) => void) {
    root.innerHTML = '<div id="sel-body"></div><div id="sel-badges"></div>';
    this.body = root.querySelector('#sel-body')!;
    this.badges = root.querySelector('#sel-badges')!;
  }

  /** Whether only one thing or one kind of soldier is shown. */
  get single(): boolean {
    return this.find('.portrait').length === 1;
  }

  /** Builds everything again at the next update, for a new color or new keys. */
  reset(): void {
    this.built = '';
  }

  update(): void {
    const { g } = this;
    const w = g.world;
    const units = [...g.selection].map((id) => w.units[id]);
    const structs = [...g.selStructs].map((id) => w.structures[id]);
    const { looked } = g;
    const empty = this.upgradesOpen() || !(looked || units.length || structs.length);
    this.root.classList.toggle('hidden', empty);
    if (empty) return;
    // somebody else's: in their color, with an edge around it, so nobody takes it for their own selection
    this.root.classList.toggle('other', !!looked);
    this.root.style.setProperty('--you', looked ? TEAM[looked.owner] : '');
    if (looked) {
      if ('look' in looked) this.building(looked);
      else this.unit(looked);
      return this.updateBadges([]);
    }
    if (units.length > 1) this.army(units);
    else if (units.length) this.unit(units[0]);
    else if (structs.length > 1) this.buildings(structs);
    else this.building(structs[0]);
    // one kind of soldier shows its upgrades in its own numbers
    const mixed = units.some((u) => u.type !== units[0].type);
    this.updateBadges(mixed ? UNIT_BADGES : structs.length ? BUILDING_BADGES : []);
  }

  /** Builds the panel for something of this player, unless it already shows that. */
  private show(what: string, owner: number, html: () => string): void {
    const key = `${owner} ${what} ${Object.values(this.g.skins[owner] ?? {})}`;
    if (key === this.built) return;
    this.built = key;
    this.body.innerHTML = html();
    this.fillIcons(this.body);
    const color = TEAM[owner];
    for (const e of this.find('[data-face]')) e.prepend(soldierPicture(this.g, +e.dataset.face! as UnitType, owner, FACE));
    for (const e of this.find('[data-building]')) e.prepend(buildingPicture(this.g.world.structures[+e.dataset.building!], color, FACE));
    for (const c of this.find('.post canvas')) c.removeAttribute('style'); // the style sheet fits these into their boxes
    for (const e of this.find('[data-mark]')) e.append(this.mark(+e.dataset.mark! as UnitType, 20, '#c6cfda'));
  }

  private find(what: string): HTMLElement[] {
    return [...this.body.querySelectorAll<HTMLElement>(what)];
  }

  private one(what: string): HTMLElement | null {
    return this.body.querySelector<HTMLElement>(what);
  }

  /** Device pixels per HUD pixel. */
  private get sharp(): number {
    return Math.min(3, window.devicePixelRatio || 1) * uiScale();
  }

  private mark(type: UnitType, size: number, color: string): HTMLCanvasElement {
    const c = markCanvas(type, size * this.sharp, color);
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
      types.map((t) => `<div class="crew" data-type="${t}" data-tip="${UNIT_STATS[t].blurb}${types.length > 1 ? PICK : `<br>${WHERE}`}"><span class="portrait" data-face="${t}"></span>
        <div class="crew-name"><b></b><span class="name"></span><small></small></div><canvas class="roster"></canvas><div class="bar"><i></i></div></div>`).join('') +
      (types.length === 1 ? this.facts(types[0], 'your') : ''));
    const crews = types.map((type) => {
      const squad = squads.get(type)!;
      const healths = squad.map((u) => u.hp / w.maxHp(u.owner, u.type, u.elite)).sort((a, b) => b - a);
      const e = this.one(`.crew[data-type="${type}"]`)!;
      const elites = squad.filter((u) => u.elite).length;
      text(e.querySelector('b'), String(squad.length));
      text(e.querySelector('.name'), squad.length > 1 ? UNIT_STATS[type].plural : UNIT_STATS[type].name);
      text(e.querySelector('small'), elites ? `${elites === squad.length ? 'all' : elites} elite` : '');
      e.classList.toggle('on', this.g.subgroup === type);
      e.style.setProperty('--columns', String(Math.ceil(squad.length / 3)));
      fillBar(e, healths.reduce((sum, h) => sum + h, 0) / healths.length);
      return { type, healths, canvas: e.querySelector<HTMLCanvasElement>('.roster')! };
    });
    this.body.style.setProperty('--crews', String(types.length));
    // one size for all of them, so more marks always means more soldiers
    const size = Math.min(...crews.map(({ healths, canvas }) => markSize(healths.length, canvas.clientWidth, canvas.clientHeight, MARK)));
    for (const { type, healths, canvas } of crews) {
      const key = `${size} ${canvas.clientWidth} ${canvas.clientHeight} ${this.sharp} ${healths.map((h) => Math.ceil(h * 12))}`;
      if (!size || this.drawn.get(canvas) === key) continue;
      this.drawn.set(canvas, key);
      drawRoster(canvas, type, healths, size, this.sharp);
    }
    if (types.length === 1) this.updateFacts(units);
  }

  private unit(u: Unit): void {
    const w = this.g.world;
    const own = this.g.may(u.owner);
    this.show(`unit ${u.id} ${u.type} ${own}`, u.owner, () =>
      `<span class="portrait" data-face="${u.type}" data-tip="${UNIT_STATS[u.type].blurb}<br>${WHERE_IT_IS}"></span>${STATE}${this.facts(u.type, own ? 'your' : 'their')}`);
    const site = own && u.type === UT.Builder && u.buildSite >= 0 ? w.structures[u.buildSite] : null;
    this.state(u, UNIT_STATS[u.type].name, w.maxHp(u.owner, u.type, u.elite), !own ? this.stranger(u) : {
      line: (u.type === UT.Builder ? builderStatus(u, site) : u.type === UT.Howitzer ? howitzerStatus(u) : soldierStatus(u, w.tick)) + andThen(u),
      share: site && site.progress, warn: u.type === UT.Builder && u.order === Order.Idle,
    });
    this.record(`Kills: ${u.kills}`, `Rank: ${rankOf(u.kills)}`);
    this.updateFacts([u]);
  }

  /** What this one has done so far. */
  private record(...parts: string[]): void {
    text(this.one('.record'), parts.join('   '));
  }

  /** Numbers of one type, and what it is good and bad against. `whose` upgrades: "your" or "their". */
  private facts(type: UnitType, whose: string): string {
    if (type === UT.Builder) return '';
    const stat = (id: string, name: IconName, label: string, tip: string) =>
      `<span class="sel-stat" data-stat="${id}" data-tip="${tip}">${icon(name)}<b></b><i></i><em>${label}</em></span>`;
    const { good, buildings, weak } = matchups(type);
    const list = (types: UnitType[]) => types.map((t) => `<span class="sel-foe"><span data-mark="${t}"></span><em>${UNIT_STATS[t].plural}</em></span>`).join('');
    const strong = list(good) + (buildings ? `<span class="sel-foe">${icon('bunker')}<em>Buildings</em></span>` : '');
    return `<div class="facts"><div class="sel-stats">${stat('damage', 'weapons', 'damage', `Damage of one shot. Green is what ${whose} upgrades add.`) + stat('armor', 'armor', 'armor', `Taken off every shot that hits it. Green is what ${whose} upgrades add.`) +
      stat('range', 'range', 'range', 'How far it shoots, in tenths of a tile') + stat('speed', 'speed', 'speed', 'How far it walks in a second, in tenths of a tile') +
      stat('healing', 'regen', 'healing', `Health it gets back every second, from ${whose} upgrades`)}</div>
      ${strong ? `<div class="versus" data-tip="Its shots do extra damage to these"><span class="sel-good">Good against</span>${strong}</div>` : ''}${type === UT.Howitzer ? '' : `<div class="versus" data-tip="Their shots do extra damage to it"><span class="sel-weak">Weak against</span>${list(weak) || '<em>nobody</em>'}</div>`}</div>`;
  }

  private updateFacts(units: Unit[]): void {
    const [u] = units;
    if (u.type === UT.Builder) return;
    const w = this.g.world;
    const best = units.every((v) => v.elite);
    const base = statsOf(u.type, best);
    const gun = u.type === UT.Howitzer ? (u.siege > 0.5 ? SIEGE.deployed : SIEGE.mobile) : null;
    const set = (id: string, now: number, before: number, digits = 0) => {
      const e = this.one(`[data-stat="${id}"]`);
      const more = now - before;
      text(e?.querySelector('b') ?? null, now.toFixed(digits) + (id === 'damage' && base.shots > 1 ? ` ×${base.shots}` : ''));
      text(e?.querySelector('i') ?? null, before && more > 0.05 ? `+${more.toFixed(digits)}` : '');
    };
    const damage = gun ? gun.damage + gun.bonusMech : base.damage;
    set('damage', gun ? damage : w.unitDamage(u.owner, u.type, best), damage);
    set('armor', w.unitArmor(u.owner, u.type, best), base.armor);
    set('range', (gun ? gun.range : w.unitRange(u.owner, u.type, best)) / U, (gun ? gun.range : base.range) / U, 1);
    set('speed', w.unitSpeed(u.owner, u.type, best) / U, base.speed / U, 1);
    const healing = u.type === UT.Howitzer ? 0 : UPGRADE_EFFECTS.regen * w.players[u.owner].level('regen');
    set('healing', healing, 0, 1);
    this.one('[data-stat="healing"]')?.classList.toggle('hidden', !healing);
  }

  // ------------------------------------------------------------------ buildings

  private building(s: Structure): void {
    const { g } = this;
    const w = g.world;
    const own = g.may(s.owner);
    const bunker = own && s.type === ST.Bunker; // nobody else knows who is inside
    this.show(`building ${s.id} ${s.elite} ${own}`, s.owner, () =>
      `${face(s, WHERE_IT_IS)}${STATE}${bunker ? '<div class="inside" data-tip="Soldiers inside shoot out and cannot be hit. Select some and right-click the bunker."><span class="sel-seats"></span><span class="seat-text"></span></div>' : ''}`);
    this.state(s, STRUCT_STATS[s.type].name, s.maxHp, own ? this.work(s) : this.stranger(s));
    const shoots = s.type === ST.Bunker || s.type === ST.Turret;
    this.record(...(shoots ? [`Kills: ${s.kills}`] : []));
    if (!bunker) return;
    const room = w.garrisonCapacity(s.owner);
    const inside = w.garrisonOf(s);
    const seats = this.one('.sel-seats')!;
    const key = `${room} ${inside.map((u) => u.type)}`;
    if (seats.dataset.key === key) return;
    seats.dataset.key = key;
    // a free seat is the dark shape of the soldier it waits for
    seats.replaceChildren(...Array.from({ length: room }, (_, i) => this.mark(inside[i]?.type ?? UT.Trooper, 28, inside[i] ? '#c6cfda' : '#3a424c')));
    text(this.one('.seat-text'), `${inside.length} of ${room} inside`);
  }

  private work(s: Structure): Work {
    const w = this.g.world;
    const p = w.players[s.owner];
    if (!s.built) return { line: `Under construction: ${Math.floor(s.progress * 100)}%`, share: s.progress, warn: false };
    if (s.morph) {
      const total = STRUCT_ORDERS[s.morph].time * SIM_HZ;
      const what = { elite: 'Becoming elite', retire: 'Closing down', unretire: 'Reopening', depot: 'Expanding' }[s.morph];
      return { line: `${what}: ${Math.ceil(s.morphLeft / SIM_HZ)}s`, share: total ? 1 - s.morphLeft / total : 1, warn: false };
    }
    if (s.type === ST.Turret) {
      const left = s.expiresTick - w.tick;
      const life = p.level('turretLife') ? TURRET.lifeUpgraded : TURRET.life;
      return { line: `Burns out in ${Math.ceil(left / SIM_HZ)}s`, share: Math.min(1, left / (life * SIM_HZ)), warn: false };
    }
    if (s.type !== ST.Bunker) return { line: STRUCT_STATS[s.type].blurb, share: null, warn: false };
    if (s.retired) return { line: `Retired: makes no soldiers, gives ${STRUCT_ORDERS.retire.supply} more supply`, share: null, warn: false };
    if (p.supplyUsed >= p.supplyCap) return { line: 'Your army is full. It waits until there is room.', share: null, warn: true };
    const unit = UNIT_STATS[RING_SPAWN[s.ring]].name;
    return { line: `Makes ${s.elite ? 'an elite' : 'a'} ${unit} every ${SPAWN.every} seconds (${RING_NAMES[s.ring].toLowerCase()})`, share: spawnFraction(s) ?? null, warn: false };
  }

  private buildings(structs: Structure[]): void {
    const w = this.g.world;
    const all = [...structs].sort((a, b) => a.type - b.type || b.ring - a.ring || a.id - b.id);
    this.show(`buildings ${this.root.parentElement!.clientWidth} ${all.map((s) => `${s.id}${s.elite}`)}`, all[0].owner, () => `<div class="posts">${all.map((s) => {
      const unit = RING_SPAWN[s.ring];
      const bunker = s.type === ST.Bunker;
      const name = elite(s, bunker ? UNIT_STATS[unit].name : STRUCT_STATS[s.type].name);
      const kind = bunker ? ' bunker' : ''; // the picture says that too, so it goes first where room is short
      return `<div class="post" data-struct="${s.id}" data-tip="<b>${name}${kind}</b><br>${bunker ? `${RING_NAMES[s.ring]}: makes ${UNIT_STATS[unit].plural}` : STRUCT_STATS[s.type].blurb}${PICK.replace('these', 'this one').replace('them', 'it')}">
        ${face(s)}<span class="post-name"><b>${name}<i>${kind}</i></b><small></small></span><div class="bar"><i></i></div></div>`;
    }).join('')}</div>`);
    const posts = this.one('.posts')!;
    if (!posts.style.length) {
      // two rows as soon as one would squeeze the pictures
      const rows = posts.clientWidth / all.length < POST ? 2 : 1;
      posts.style.setProperty('--columns', String(Math.ceil(all.length / rows)));
      posts.classList.toggle('double', rows > 1);
    }
    for (const s of all) {
      const e = this.one(`[data-struct="${s.id}"]`)!;
      fillBar(e, s.built ? s.hp / s.maxHp : s.progress, s.built ? undefined : 'work');
      e.classList.toggle('off', !s.built || s.retired);
      const inside = s.type === ST.Bunker ? w.garrisonOf(s).length : 0;
      text(e.querySelector('small'), !s.built ? `${Math.floor(s.progress * 100)}% built` : s.morph ? `ready in ${Math.ceil(s.morphLeft / SIM_HZ)}s` : s.retired ? 'retired' : inside ? `${inside} inside` : '');
    }
  }

  // ------------------------------------------------------------------ shared parts

  private stranger(thing: Unit | Structure): Work {
    return { line: sumUp(this.g, thing), share: null, warn: false };
  }

  /** Name, health and current work of the one thing that is shown. */
  private state(thing: Unit | Structure, name: string, max: number, { line, share, warn }: Work): void {
    text(this.one('.sel-who b'), elite(thing, name));
    text(this.one('.sel-who small'), this.g.mine(thing.owner) ? '' : this.g.sideOf(thing.owner));
    text(this.one('.hp'), `${whole(Math.ceil(thing.hp))} / ${whole(max)}`);
    fillBar(this.one('.state')!, thing.hp / max);
    const status = this.one('.status')!;
    text(status, line);
    status.classList.toggle('warn', warn);
    const meter = this.one('.meter')!;
    meter.classList.toggle('hidden', share === null);
    (meter.firstElementChild as HTMLElement).style.width = `${100 * (share ?? 0)}%`;
  }

  /** Upgrade levels, like the icons the original shows under a unit. */
  private updateBadges(ids: string[]): void {
    const p = this.g.world.players[this.g.focus];
    const html = ids.map((id) => {
      const def = UPGRADES.find((u) => u.id === id)!;
      const level = p.level(id);
      return `<span class="badge${level ? '' : ' zero'}" data-tip="<b>${def.name}, level ${level}</b><br>${def.blurb}">${icon(id as IconName)}${level}</span>`;
    }).join('');
    if (html !== this.badgeHtml) this.badges.innerHTML = this.badgeHtml = html;
  }
}

/** What comes after the current order. On a patrol nothing does: it just goes round. */
const andThen = (u: Unit): string => (u.patrol || !u.path.length ? '' : `. Then ${u.path.length === 1 ? '1 more order' : `${u.path.length} more orders`}`);

function soldierStatus(u: Unit, tick: number): string {
  if (u.stimUntil > tick) return `Surge: faster for ${Math.ceil((u.stimUntil - tick) / SIM_HZ)}s`;
  if (u.patrol) return 'On patrol: fights everything on the way';
  switch (u.order) {
    case Order.Move: return 'Moving: does not stop to fight';
    case Order.AttackMove: return 'Attacking: fights everything on the way';
    case Order.AttackUnit: case Order.AttackStruct: return 'Attacking only the target you clicked';
    case Order.Return: return 'Going back to where it stood guard';
    default: return u.hold ? 'Holding this spot: shoots, but never chases' : 'Standing guard: fights whoever comes close';
  }
}

function builderStatus(u: Unit, site: Structure | null): string {
  if (u.order === Order.Nuke) return 'Going to call a nuke';
  if (u.order === Order.Repair) return 'Repairing';
  if (site) return `Building: ${STRUCT_STATS[site.type].name}, ${Math.floor(site.progress * 100)}%`;
  if (u.buildType >= 0) return `On the way to build: ${STRUCT_STATS[u.buildType].name}`;
  return u.order === Order.Idle ? 'Waiting for a job' : 'Moving';
}

function howitzerStatus(u: Unit): string {
  if (u.siege !== u.siegeGoal) return u.siegeGoal ? 'Digging in' : 'Packing up';
  return u.siege ? `Deployed: cannot move, or hit anything closer than ${Math.round(SIEGE.deployed.minRange / U)}` : 'Packed up: it can drive. Deploy it to wreck bunkers from far away';
}
