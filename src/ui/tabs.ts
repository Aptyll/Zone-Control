import { BUILD, SIM_HZ, ST, STRUCT_STATS, UNIT_STATS, UT } from '../config';
import type { Game } from '../game';
import { underFire } from '../input/groups';
import { OWN_GROUPS, keyFor, keyLabel } from '../settings/keys';
import { Order, type Player } from '../sim/entities';
import { cutCorners, fillBar, markup, text } from './parts';
import './tabs.css';

/** Health below this share is worth a line. */
const HURT = 0.97;
const UNSEEN = 'Under fire where you are not looking';

/** Left to right. The id is also the name of the group's key in the settings. */
const GROUPS = [
  { id: 'army', name: 'Army', icon: 'u0', tip: 'All your soldiers. Twice shows where most of them are.' },
  { id: 'bunkers', name: 'Bunkers', icon: 'bunker', tip: 'All your bunkers. Twice shows one, first the one under fire. Again the next.' },
  { id: 'builder', name: 'Builder', icon: 'u5', tip: 'Builds, repairs and calls nukes. Twice shows where it is.' },
  { id: 'upgrades', name: 'Upgrades', icon: 'up', tip: 'Make every soldier and building stronger, for the whole match.' },
  { id: 'howitzers', name: 'Howitzers', icon: 'u4', tip: 'All your Howitzers. Twice shows where they are.' },
] as const;

export type GroupId = (typeof GROUPS)[number]['id'];

/** Of all groups, in the order of their tabs: `data-tab` counts from 1. */
const ALL: readonly string[] = [...GROUPS.map((group) => group.id), ...OWN_GROUPS];

/** Whether an idle Builder is worth a call: there is money for something big. */
export const worthBuilding = (p: Player): boolean => p.minerals >= STRUCT_STATS[ST.Bunker].cost;

/** What a tab says. */
interface Look {
  /** If it is another than usual: a single one has no plural. */
  name?: string;
  count?: string;
  /** Not there yet, like a bunker under construction. */
  more?: string;
  line?: { share: number; level?: string };
  mood?: 'idle' | 'alarm' | 'none';
  /** Why it has that mood. */
  why?: string;
}

const tab = (i: number, icon: string, name: string, extra = ''): string =>
  `<button class="tab slab${extra}" data-tab="${i + 1}"><kbd></kbd><span class="ico" data-icon="${icon}"></span><b></b><span class="name">${name}</span><span class="bar"><i></i></span></button>`;

/**
 * One tab per group above the selection panel: its key, how many there are, and whether it needs the player. Tabs keep
 * their width and their elements for the whole match, so nothing moves under the mouse. The player's own groups have a
 * row above that, where each key has its place, and show only while there is somebody in them.
 */
export class GroupTabs {
  private tabs: HTMLElement[];
  private own: HTMLElement[];
  /** How many there are: the last one only appears with the first Howitzer. */
  shown = 4;

  constructor(
    private g: Game, private root: HTMLElement, private ownRoot: HTMLElement, private open: () => GroupId | null,
    press: (id: string, e: PointerEvent) => void, private fillIcons: (root: HTMLElement) => void,
  ) {
    root.innerHTML = GROUPS.map(({ name, icon }, i) => tab(i, icon, name)).join('');
    ownRoot.innerHTML = OWN_GROUPS.map((_id, i) => tab(GROUPS.length + i, '', '', ` group hidden" style="grid-column: ${i + 1}`)).join('');
    this.tabs = [...root.children] as HTMLElement[];
    this.own = [...ownRoot.children] as HTMLElement[];
    // on press, not click, like every button of the console
    for (const row of [root, ownRoot]) row.addEventListener('pointerdown', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('.tab');
      if (!t) return;
      e.preventDefault();
      press(ALL[Number(t.dataset.tab) - 1], e);
    });
  }

  /** Finds a group's tab. */
  static selector(id: string): string {
    return `[data-tab="${ALL.indexOf(id) + 1}"]`;
  }

  update(): void {
    const looks = this.looks();
    const open = this.open();
    const keys = GROUPS.map(({ id }) => keyLabel(keyFor(id)));
    this.tabs.forEach((e, i) => text(e.querySelector('.name'), looks[i].name ?? GROUPS[i].name));
    this.tabs.forEach((e, i) => this.fill(e, looks[i], keys[i], open === GROUPS[i].id, `<b>${GROUPS[i].name}</b> (${keys[i]})<br>${GROUPS[i].tip}`));
    this.shown = looks[4].mood === 'none' ? 4 : 5;
    this.root.parentElement!.style.setProperty('--tabs', String(this.shown));
    this.tabs.forEach((e, i) => cutCorners(e, i === 0 ? 'tl' : i === this.shown - 1 ? 'tr' : ''));
    this.updateOwn();
  }

  private fill(e: HTMLElement, look: Look, key: string, on: boolean, tip: string): void {
    const { count = '', more = '', line, mood = '', why = '' } = look;
    e.classList.toggle('on', on);
    if (e.dataset.mood !== mood) e.dataset.mood = mood;
    text(e.firstElementChild, key);
    markup(e.querySelector('b')!, count + (more && `<small>${more}</small>`));
    e.querySelector('.bar')!.classList.toggle('hidden', !line);
    if (line) fillBar(e, line.share, line.level);
    const full = tip + (why && `<br><span class="why">${why}</span>`);
    if (e.dataset.tip !== full) e.dataset.tip = full;
  }

  private updateOwn(): void {
    const { g } = this;
    const w = g.world;
    const away = this.away();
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
      const hit = members.some(away);
      const outside = soldiers.filter((u) => u.inside < 0).length;
      const on = units.size ? outside > 0 && outside === g.selection.size && [...g.selection].every((id) => units.has(id))
        : structs.size === g.selStructs.size && [...g.selStructs].every((id) => structs.has(id));
      const key = keyLabel(keyFor(OWN_GROUPS[i]));
      const names = sorted.map(([kind, n]) => {
        const stats = (kind[0] === 'u' ? UNIT_STATS : STRUCT_STATS)[Number(kind.slice(1))];
        return `${n} ${n === 1 ? stats.name : 'plural' in stats ? stats.plural : `${stats.name}s`}`;
      });
      this.fill(e, {
        count: String(members.length), line: hp / max < HURT ? { share: hp / max } : undefined,
        mood: hit ? 'alarm' : undefined, why: hit ? UNSEEN : '',
      }, key, on, `<b>Your group ${key}</b><br>${names.join(', ')}<br>Twice shows where it is. Ctrl + ${key} replaces it with your selection, Shift + ${key} adds to it.`);
    });
    this.ownRoot.classList.toggle('any', this.own.some((e) => !e.classList.contains('hidden')));
  }

  /** Whether something was hit a moment ago where the player is not looking. */
  private away(): (t: { x: number; y: number; lastHitTick: number }) => boolean {
    const { world, cam } = this.g;
    const seen = cam.visible();
    return (t) => underFire(t, world.tick) && (t.x < seen.x0 || t.x > seen.x1 || t.y < seen.y0 || t.y > seen.y1);
  }

  private looks(): Look[] {
    const { g } = this;
    const w = g.world;
    const alarm = this.away();

    const troops = [UT.Trooper, UT.Howitzer].map(() => ({ count: 0, hp: 0, max: 0, alarm: false }));
    let builders = 0;
    let idle = false;
    let work = -1;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !g.mine(u.owner)) continue;
      if (u.type === UT.Builder) {
        builders++;
        idle ||= u.order === Order.Idle;
        if (u.buildSite >= 0) work = w.structures[u.buildSite].progress;
        continue;
      }
      const group = troops[u.type === UT.Howitzer ? 1 : 0];
      group.count++;
      group.hp += u.hp;
      group.max += w.maxHp(u.owner, u.type, u.elite);
      group.alarm ||= alarm(u);
    }
    const [army, guns] = troops.map(({ count, hp, max, alarm: hit }): Look => ({
      count: String(count), line: count && hp / max < HURT ? { share: hp / max } : undefined,
      mood: hit ? 'alarm' : count ? undefined : 'none', why: hit ? UNSEEN : '',
    }));
    if (guns.count === '1') guns.name = 'Howitzer';

    const posts = w.structures.filter((s) => s.alive && s.type === ST.Bunker && g.mine(s.owner));
    const built = posts.filter((s) => s.built);
    const weakest = Math.min(1, ...built.map((s) => s.hp / s.maxHp));
    const hit = posts.some(alarm);
    const bunkers: Look = {
      name: posts.length === 1 ? 'Bunker' : undefined, count: String(built.length), more: posts.length > built.length ? `+${posts.length - built.length}` : '',
      line: weakest < HURT ? { share: weakest } : undefined, mood: hit ? 'alarm' : undefined, why: hit ? UNSEEN : '',
    };

    const builder: Look = {};
    const back = w.builderRespawns.find((r) => g.mine(r.owner));
    if (builders > 1) Object.assign(builder, { count: String(builders), name: 'Builders' });
    else if (!builders && back) builder.count = `${Math.ceil((back.tick - w.tick) / SIM_HZ)}s`;
    else if (idle) builder.count = 'Idle';
    else if (work >= 0) builder.count = `${Math.floor(work * 100)}%`;
    if (work >= 0) builder.line = { share: work, level: 'work' };
    if (idle) Object.assign(builder, { mood: worthBuilding(w.players[g.focus]) ? 'idle' : undefined, why: 'Waits for a job' });
    else if (!builders) Object.assign(builder, { mood: 'none', why: `Dead. A new one comes ${BUILD.builderRespawn} seconds later, for free` });

    return [army, bunkers, builder, {}, guns];
  }
}
