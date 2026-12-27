import { BUILD, CONTROLS, SIM_HZ, ST, STRUCT_STATS, UNIT_STATS, UT } from '../config';
import type { Game } from '../game';
import { underFire } from '../input/groups';
import { OWN_GROUPS, keyFor, keyLabel, withKeys } from '../settings/keys';
import { Order, type Player, type Structure, type Unit } from '../sim/entities';
import { inOrder, jobOf, timeLeft } from './doing';
import { Losses } from './losses';
import { cardHead, fillBars, text, type Share } from './parts';
import './tabs.css';

/** Health below this share is worth a line. */
const HURT = 0.97;
const UNSEEN = 'Under fire where you are not looking';
const FALLING = 'Dying where you are not looking';

/** Left to right. The id is also the name of the group's key in the settings. */
const GROUPS = [
  { id: 'army', name: 'Army', icon: 'u0', tip: 'All your soldiers. Press twice to see where most of them are.' },
  { id: 'bunkers', name: 'Bunkers', icon: 'bunker', tip: 'All your bunkers. Press twice to see one of them, first the one under fire, and again to see the next.' },
  { id: 'builder', name: 'Builder', icon: 'u5', tip: 'Builds, repairs and calls nukes. Press twice to see where it is.' },
  { id: 'upgrades', name: 'Upgrades', icon: 'up', tip: 'Make every soldier and building stronger, for the whole match.' },
  { id: 'howitzers', name: 'Howitzers', icon: 'u4', tip: 'All your Howitzers. Press twice to see where they are.' },
] as const;

export type GroupId = (typeof GROUPS)[number]['id'];

/** Of all groups, in the order of their tabs: `data-tab` counts from 1. */
const ALL: readonly string[] = [...GROUPS.map((group) => group.id), ...OWN_GROUPS];

/** Whether an idle Builder is worth a call: there is money for something big. */
export const worthBuilding = (p: Player): boolean => p.minerals >= STRUCT_STATS[ST.Bunker].cost;
export const CAN_BUILD = 'There are minerals for a bunker';

/** What a tab says. */
interface Look {
  /** If it is another than usual: a single one has no plural. */
  name?: string;
  count?: string;
  /** At the other end: a bunker under construction. */
  more?: string;
  /** The same place says how many there are, while only some of them are selected. */
  of?: number;
  /** And what a single one is doing, who needs no number: "Builder" and, at the other end, "Idle". */
  state?: string;
  /** One line for all of them, or one for each. */
  lines?: Share[];
  mood?: 'idle' | 'fight' | 'alarm' | 'none';
  /** Why it has that mood. */
  why?: string;
  /** What stands at the other end. */
  note?: string;
}

const health = (share: number): Share[] => (share < HURT ? [{ share }] : []);

const tab = (i: number, icon: string, name: string, extra = ''): string =>
  `<button class="tab slab leaf${extra}" data-tab="${i + 1}"><kbd></kbd><span class="ico" data-icon="${icon}" data-steel="24"></span><b></b><span class="name">${name}</span><small></small><span class="bars"></span></button>`;

/**
 * One tab per group above the selection panel: its key, how many there are, and whether it needs the player. Tabs keep
 * their width and their elements for the whole match, so nothing moves under the mouse. The player's own groups have a
 * row above that, where each key has its place, and show only while there is somebody in them.
 */
export class GroupTabs {
  private tabs: HTMLElement[];
  private own: HTMLElement[];
  /** What closes the row of the player's own groups: a place for each group that is not there, and one after the last group. */
  private places: HTMLElement[];
  /** The army, and each of the player's own groups. */
  private losses = new Map<string, Losses>(['army', ...OWN_GROUPS].map((id) => [id, new Losses()]));
  /** The last press on a tab. */
  private last: { id: string; x: number; y: number; at: number } | null = null;
  /** How many there are: the last one only appears with the first Howitzer. */
  shown = 4;

  constructor(
    private g: Game, private root: HTMLElement, private ownRoot: HTMLElement, private open: () => GroupId | null,
    press: (id: string, e: PointerEvent) => void, private fillIcons: (root: HTMLElement) => void,
  ) {
    root.innerHTML = GROUPS.map(({ name, icon }, i) => tab(i, icon, name)).join('');
    ownRoot.innerHTML = OWN_GROUPS.map((_id, i) => tab(GROUPS.length + i, '', '', ` group hidden" style="grid-column: ${i + 1}`)).join('')
      + Array.from({ length: OWN_GROUPS.length + 1 }, (_, i) => `<i class="vacant slab hidden" style="grid-column: ${i + 1}"></i>`).join('');
    this.tabs = [...root.children] as HTMLElement[];
    this.own = [...ownRoot.querySelectorAll<HTMLElement>('.tab')];
    this.places = [...ownRoot.querySelectorAll<HTMLElement>('.vacant')];
    // on press, not click, like every button of the console
    root.parentElement!.addEventListener('pointerdown', (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>('.tab');
      const { last } = this;
      // the first press on a tab makes it rise with the panel, so the second one of a double press is meant for it, too
      const twice = !!last && e.timeStamp - last.at < 1000 * CONTROLS.doubleTap && Math.hypot(e.clientX - last.x, e.clientY - last.y) < CONTROLS.dragStart;
      const id = twice ? last.id : tab && ALL[Number(tab.dataset.tab) - 1];
      this.last = id ? { id, x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
      if (!id) return;
      e.preventDefault();
      if (!tab) e.stopPropagation(); // not for what is there now
      press(id, e);
    }, true);
  }

  /** Finds a group's tab. */
  static selector(id: string): string {
    return `[data-tab="${ALL.indexOf(id) + 1}"]`;
  }

  static has(id: string): boolean {
    return ALL.includes(id);
  }

  update(): void {
    const open = this.open();
    const looks = this.looks(open);
    const keys = GROUPS.map(({ id }) => keyLabel(keyFor(id)));
    this.tabs.forEach((e, i) => text(e.querySelector('.name'), looks[i].name ?? GROUPS[i].name));
    this.tabs.forEach((e, i) => this.fill(e, looks[i], keys[i], open === GROUPS[i].id, cardHead(GROUPS[i].name, keys[i]) + GROUPS[i].tip + (looks[i].note ? `<br>${looks[i].note}` : '')));
    this.shown = looks[4].mood === 'none' ? 4 : 5;
    const { style } = this.root.parentElement!;
    style.setProperty('--tabs', String(this.shown));
    style.setProperty('--at', String(GROUPS.findIndex(({ id }) => id === open))); // for the shadow of the others (selection.css)
    this.updateOwn();
  }

  /** In trouble the sign is the red piece of steel, the same one as on the keys. */
  private redden(e: HTMLElement, red: boolean): void {
    const ico = e.querySelector<HTMLElement>('.ico')!;
    if ('red' in ico.dataset === red) return;
    if (red) ico.dataset.red = '';
    else delete ico.dataset.red;
    this.fillIcons(e);
  }

  private fill(e: HTMLElement, look: Look, key: string, on: boolean, tip: string): void {
    const { count = '', of, state, more = state ?? (of ? `of ${of}` : ''), lines = [], mood = '', why = '' } = look;
    e.classList.toggle('on', on);
    e.classList.toggle('long', count.length > 2); // in the smallest windows it needs the room of the sign
    e.classList.toggle('part', !!of);
    e.classList.toggle('does', !!state);
    if (e.dataset.mood !== mood) {
      e.dataset.mood = mood;
      this.redden(e, mood === 'alarm' || mood === 'fight');
    }
    text(e.firstElementChild, key);
    text(e.querySelector('b'), count);
    text(e.querySelector('small'), more);
    fillBars(e.querySelector('.bars')!, lines);
    const full = tip + (why && `<br><span class="why">${why}</span>`);
    if (e.dataset.tip !== full) e.dataset.tip = full;
  }

  private updateOwn(): void {
    const { g } = this;
    const w = g.world;
    this.own.forEach((e, i) => {
      const { units, structs } = g.groups.get(OWN_GROUPS[i])!;
      const soldiers = [...units].map((id) => w.units[id]);
      const members = [...soldiers, ...[...structs].map((id) => w.structures[id])];
      e.classList.toggle('hidden', !members.length);
      if (!members.length) return;
      const kinds = new Map<string, number>();
      for (const m of members) {
        const kind = (units.size ? 'u' : 's') + m.type;
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      }
      const sorted = [...kinds].sort((a, b) => b[1] - a[1]);
      const ico = e.querySelector<HTMLElement>('.ico')!;
      if (ico.dataset.icon !== sorted[0][0]) {
        ico.dataset.icon = sorted[0][0];
        this.fillIcons(e);
      }
      const hp = members.reduce((n, m) => n + m.hp, 0);
      const max = soldiers.reduce((n, u) => n + w.maxHp(u.owner, u.type, u.elite), 0) + [...structs].reduce((n, id) => n + w.structures[id].maxHp, 0);
      const hit = units.size ? this.losses.get(OWN_GROUPS[i])!.look(w.time, soldiers.length, ...this.fire(soldiers)) : this.calls([...structs].map((id) => w.structures[id]));
      const outside = soldiers.filter((u) => u.inside < 0).length;
      const on = units.size ? outside > 0 && outside === g.selection.size && [...g.selection].every((id) => units.has(id))
        : structs.size === g.selStructs.size && [...g.selStructs].every((id) => structs.has(id));
      const key = keyLabel(keyFor(OWN_GROUPS[i]));
      const names = sorted.map(([kind, n]) => {
        const stats = (kind[0] === 'u' ? UNIT_STATS : STRUCT_STATS)[Number(kind.slice(1))];
        return `${n} ${n === 1 ? stats.name : 'plural' in stats ? stats.plural : `${stats.name}s`}`;
      });
      this.fill(e, {
        count: String(members.length), lines: health(hp / max),
        mood: hit ? (units.size ? 'fight' : 'alarm') : undefined, why: hit ? (units.size ? FALLING : UNSEEN) : '',
      }, key, on, `${cardHead('Your group', key)}${names.join(', ')}<br>${withKeys(`Press twice to see where it is. {Ctrl} + {${OWN_GROUPS[i]}} replaces it with your selection, {Shift} + {${OWN_GROUPS[i]}} adds to it.`)}`);
    });
    const there = this.own.map((e) => !e.classList.contains('hidden'));
    const last = there.lastIndexOf(true);
    this.ownRoot.classList.toggle('any', last >= 0);
    this.places.forEach((e, i) => {
      e.classList.toggle('hidden', last < 0 || there[i] || i > last + 1);
      e.classList.toggle('after', i > last);
    });
  }

  /** How many of these are under fire where the player is looking, and how many elsewhere. */
  private fire(members: ReadonlyArray<Unit | Structure>): [seen: number, unseen: number] {
    const { world, cam } = this.g;
    const { x0, x1, y0, y1 } = cam.visible();
    const hit = members.filter((m) => underFire(m, world.tick));
    const seen = hit.filter((m) => m.x >= x0 && m.x <= x1 && m.y >= y0 && m.y <= y1).length;
    return [seen, hit.length - seen];
  }

  /** A building or a Howitzer calls as soon as it is under fire out of sight, because losing one costs a lot. */
  private calls(members: ReadonlyArray<Unit | Structure>): boolean {
    return this.fire(members)[1] > 0;
  }

  private looks(open: GroupId | null): Look[] {
    const { g } = this;
    const w = g.world;

    const soldiers: Unit[] = [];
    const howitzers: Unit[] = [];
    let builders = 0;
    let idle = false;
    let site: Structure | undefined;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !g.mine(u.owner)) continue;
      if (u.type === UT.Builder) {
        builders++;
        idle ||= u.order === Order.Idle;
        site = w.structures[u.buildSite] ?? site;
        continue;
      }
      (u.type === UT.Howitzer ? howitzers : soldiers).push(u);
    }
    // the open tab counts who is selected, like the panel below it, and whoever is not with them yet
    const [army, guns] = ([['army', soldiers], ['howitzers', howitzers]] as const).map(([id, all]): Look => {
      const chosen = open === id ? all.filter((u) => g.selection.has(u.id)).length : 0;
      const others = chosen ? all.filter((u) => u.inside < 0 && !g.selection.has(u.id)).length : 0;
      const hit = all === howitzers ? this.calls(all) : this.losses.get('army')!.look(w.time, all.length, ...this.fire(all));
      const hp = all.reduce((n, u) => n + u.hp, 0) / all.reduce((n, u) => n + w.maxHp(u.owner, u.type, u.elite), 0);
      return {
        count: String(chosen || all.length), of: others && chosen + others, note: others ? withKeys(`${others} more ${others === 1 ? 'is' : 'are'} not selected. Press {${id}} again for all`) : '',
        lines: health(hp), mood: hit ? 'fight' : all.length ? undefined : 'none', why: hit ? (id === 'howitzers' ? UNSEEN : FALLING) : '',
      };
    });
    if (guns.count === '1') guns.name = 'Howitzer';

    const posts = w.structures.filter((s) => s.alive && s.type === ST.Bunker && g.mine(s.owner)).sort(inOrder);
    const built = posts.filter((s) => s.built);
    const hit = this.calls(posts);
    const bunkers: Look = {
      name: built.length === 1 ? 'Bunker' : undefined, count: String(built.length), more: posts.length > built.length ? `+${posts.length - built.length}` : '',
      // a piece of the line for each of them, once one is hurt or on its way
      lines: posts.some((s) => !s.built || s.hp / s.maxHp < HURT) ? posts.map((s) => (s.built ? { share: s.hp / s.maxHp } : { share: s.progress, level: 'work' })) : [],
      mood: hit ? 'alarm' : undefined, why: hit ? UNSEEN : '',
    };

    const builder: Look = {};
    const back = w.builderRespawns.find((r) => g.mine(r.owner));
    const [caller] = g.nukesCalled();
    const nuke = caller && jobOf(caller, w);
    if (builders > 1) Object.assign(builder, { count: String(builders), name: 'Builders' });
    else if (!builders && back) builder.state = `${Math.ceil((back.tick - w.tick) / SIM_HZ)}s`;
    else if (idle) builder.state = 'Idle';
    else if (site) builder.state = `${timeLeft(site)}s`;
    else if (nuke) builder.state = nuke.now;
    else if (builders) builder.state = 'Busy';
    if (site) builder.lines = [{ share: site.progress, level: 'work' }];
    else if (nuke) builder.lines = [{ share: nuke.share, level: 'work' }];
    if (idle && worthBuilding(w.players[g.focus])) Object.assign(builder, { mood: 'idle', why: CAN_BUILD });
    else if (!builders) Object.assign(builder, { mood: 'none', why: `Dead. A new one comes ${BUILD.builderRespawn} seconds later, for free` });
    if (open === 'builder' && g.selection.size === 1) builder.state = undefined; // the panel below says it

    return [army, bunkers, builder, {}, guns];
  }
}
