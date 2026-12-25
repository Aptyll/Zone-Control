import { BUILD, SIM_HZ, ST, UT } from '../config';
import type { Game } from '../game';
import { keyFor, keyLabel } from '../settings/keys';
import { Order } from '../sim/entities';
import { fillBar, text } from './parts';
import './tabs.css';

/** Seconds a group stays red after a hit that the player did not see. */
const ALARM = 2;
/** Health below this share is worth a line. */
const HURT = 0.97;

/** Left to right. The id is also the name of the group's key in the settings. */
const GROUPS = [
  { id: 'army', name: 'Army', icon: 'u0', tip: 'All your soldiers. Twice shows where they are.' },
  { id: 'bunkers', name: 'Bunkers', icon: 'bunker', tip: 'All your bunkers. Twice shows where they are.' },
  { id: 'builder', name: 'Builder', icon: 'u5', tip: 'Builds, repairs and calls nukes. Twice shows where it is.' },
  { id: 'upgrades', name: 'Upgrades', icon: 'up', tip: 'Make every soldier and building stronger, for the whole match.' },
  { id: 'howitzers', name: 'Howitzers', icon: 'u4', tip: 'All your Howitzers. Twice shows where they are.' },
] as const;

export type GroupId = (typeof GROUPS)[number]['id'];

/** What a tab says besides its name. */
interface Look {
  count?: string;
  /** Not there yet, like a bunker under construction. */
  more?: string;
  line?: { share: number; level?: string };
  mood?: 'idle' | 'alarm' | 'none';
  /** Why it has that mood. */
  why?: string;
}

/**
 * One tab per group above the selection panel: its key, how many there are, and whether it needs the player. Tabs keep
 * their width and their elements for the whole match, so nothing moves under the mouse.
 */
export class GroupTabs {
  private tabs: HTMLElement[];
  private keys = '';

  constructor(private g: Game, private root: HTMLElement, private open: () => GroupId | null, press: (id: GroupId) => void) {
    root.innerHTML = GROUPS.map(({ name, icon }, i) =>
      `<button class="tab" data-tab="${i + 1}"><kbd></kbd><span class="ico" data-icon="${icon}"></span><b></b><span class="name">${name}</span><span class="bar"><i></i></span></button>`).join('');
    this.tabs = [...root.children] as HTMLElement[];
    // on press, not click, like every button of the console
    root.addEventListener('pointerdown', (e) => {
      const i = this.tabs.indexOf((e.target as HTMLElement).closest<HTMLElement>('.tab')!);
      if (i < 0) return;
      e.preventDefault();
      press(GROUPS[i].id);
    });
    new ResizeObserver(() => this.fit()).observe(root);
  }

  /** Finds a group's tab. */
  static selector(id: string): string {
    return `[data-tab="${GROUPS.findIndex((group) => group.id === id) + 1}"]`;
  }

  update(): void {
    const looks = this.looks();
    const open = this.open();
    const keys = GROUPS.map(({ id }) => keyLabel(keyFor(id)));
    this.tabs.forEach((e, i) => {
      const { count = '', more = '', line, mood = '', why = '' } = looks[i];
      const { id, name, tip } = GROUPS[i];
      e.classList.toggle('on', open === id);
      if (e.dataset.mood !== mood) e.dataset.mood = mood;
      text(e.firstElementChild, keys[i]);
      const number = e.querySelector('b')!;
      if (number.dataset.is !== count + more) {
        number.dataset.is = count + more;
        number.innerHTML = count + (more && `<small>${more}</small>`);
      }
      const bar = e.querySelector('.bar')!;
      bar.classList.toggle('hidden', !line);
      if (line) fillBar(e, line.share, line.level);
      const full = `<b>${name}</b> (${keys[i]})<br>${tip}${why && `<br><span class="why">${why}</span>`}`;
      if (e.dataset.tip !== full) e.dataset.tip = full;
    });
    const layout = `${keys} ${looks[4].mood}`;
    if (layout !== this.keys) {
      this.keys = layout;
      this.fit();
    }
  }

  private looks(): Look[] {
    const { g } = this;
    const w = g.world;
    const seen = g.cam.visible();
    const alarm = (t: { x: number; y: number; lastHitTick: number }) =>
      w.tick - t.lastHitTick < ALARM * SIM_HZ && (t.x < seen.x0 || t.x > seen.x1 || t.y < seen.y0 || t.y > seen.y1);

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
      mood: hit ? 'alarm' : count ? undefined : 'none', why: hit ? 'Under fire where you are not looking' : '',
    }));

    const posts = w.structures.filter((s) => s.alive && s.type === ST.Bunker && g.mine(s.owner));
    const built = posts.filter((s) => s.built);
    const weakest = Math.min(1, ...built.map((s) => s.hp / s.maxHp));
    const hit = posts.some(alarm);
    const bunkers: Look = {
      count: String(built.length), more: posts.length > built.length ? `+${posts.length - built.length}` : '',
      line: weakest < HURT ? { share: weakest } : undefined, mood: hit ? 'alarm' : undefined, why: hit ? 'Under fire where you are not looking' : '',
    };

    const builder: Look = {};
    const back = w.builderRespawns.find((r) => g.mine(r.owner));
    if (builders > 1) builder.count = String(builders);
    else if (!builders && back) builder.count = `${Math.ceil((back.tick - w.tick) / SIM_HZ)}s`;
    else if (idle) builder.count = 'Idle';
    else if (work >= 0) builder.count = `${Math.floor(work * 100)}%`;
    if (work >= 0) builder.line = { share: work, level: 'work' };
    if (idle) Object.assign(builder, { mood: 'idle', why: 'Waits for a job' });
    else if (!builders) Object.assign(builder, { mood: 'none', why: `Dead. A new one comes ${BUILD.builderRespawn} seconds later, for free` });

    return [army, bunkers, builder, {}, guns];
  }

  /** Keeps every tab clear of the orders. In a narrow window the name goes below the number; if that is not enough, it goes away (the tooltip keeps it). */
  private fit(): void {
    const { root } = this;
    root.className = '';
    for (const step of ['short', 'tiny']) {
      if (root.scrollWidth <= root.clientWidth) return;
      root.className = step;
    }
  }
}
