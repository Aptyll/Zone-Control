import type { Game } from '../game';
import { addPage } from '../menu/pages';
import type { Menu } from '../menu/menu';
import { allMatches, matchDetails } from '../profile/matches';
import { medal } from '../profile/medals';
import { findMilestone, progress } from '../profile/milestones';
import { number } from '../profile/text';
import { icon } from '../ui/icons';
import { ITEMS, SLOTS, findItem, isLegendary, unitName, unitOf, type Item, type Slot } from './catalog';
import { openCrate } from './crateLayer';
import { TIER_NAMES, skinPicture, tierMark } from './look';
import { pictureEl } from './pictures';
import { choose, chosen, cratesWaiting, legendaryLevel, myPicture, onCollectionChange, owns, playerLevel } from './store';
import { Turntable } from './turntable';

/** The kind of item that was open last, so coming back shows the same. */
let last: Slot = 'skin.trooper';

/** The items of a slot: what the player has, then the others by where they come from. */
function shelf(slot: Slot): Array<{ title: string; items: Item[] }> {
  const all = ITEMS.filter((i) => i.slot === slot);
  const missing = (from: Item['from']) => all.filter((i) => i.from === from && !owns(i.id));
  return [
    { title: '', items: all.filter((i) => owns(i.id)) },
    { title: 'In crates', items: missing('crate') },
    { title: 'For milestones', items: missing('milestone') },
  ];
}

/** Where an item comes from, in a few words. */
function source(item: Item | undefined, unit: string | null): string {
  const honor = findMilestone(item?.milestone ?? '');
  if (honor) return `<span class="coll-honor">${medal(honor, 26, owns(item!.id))}${honor.name}</span>`;
  if (item?.from === 'crate') return `${tierMark(item.tier)} ${TIER_NAMES[item.tier]}`;
  return unit ? 'The look everybody starts with' : 'Everybody starts with this one';
}

/** How to get an item the player does not have. */
function howToGet(item: Item): string {
  const honor = findMilestone(item.milestone ?? '');
  if (isLegendary(item)) return `Not yours yet. The crate you get at level ${legendaryLevel()} has a legendary skin in it.`;
  if (!honor) return 'Not yours yet. It can be in any crate.';
  const have = honor.need > 1 ? ` (${number(progress(honor, allMatches(), matchDetails))} of ${number(honor.need)})` : '';
  return `Not yours yet. ${honor.goal} to get it${have}.`;
}

/**
 * The Collection page. On the left the units and the profile pictures, on the right everything there is for the open
 * one, and in the middle what it looks like, large and turning. One click on something the player has wears it.
 */
class CollectionPage {
  private slot: Slot;
  /** What the middle shows: an item, or null for the standard look. */
  private look: string | null;
  /** The slot that is on the shelf now. */
  private shelved: Slot | null = null;
  private readonly list = document.createElement('div');
  private readonly view = document.createElement('section');
  private readonly side = document.createElement('div');
  private readonly table = new Turntable(() => {
    const { x, y, width } = this.view.getBoundingClientRect();
    return { x, y, width, height: this.view.lastElementChild!.getBoundingClientRect().y - y };
  });
  private readonly stop: () => void;

  constructor(host: HTMLElement, private readonly game: Game, private readonly menu: Menu, arg: unknown) {
    this.slot = last = arg === 'pictures' ? 'picture' : (SLOTS.find((s) => s === arg) ?? last);
    this.look = this.worn(this.slot);
    this.list.className = 'coll-list';
    this.list.setAttribute('role', 'group');
    this.list.setAttribute('aria-label', 'What to change');
    this.view.className = 'coll-view';
    this.side.className = 'coll-side';
    host.append(this.list, this.view, this.side);
    this.draw();
    const stopWatching = onCollectionChange(() => this.draw());
    const leaveStudio = this.game.view.studio?.play(this.table.act);
    this.turnWithMouse();
    this.stop = () => {
      stopWatching();
      leaveStudio?.();
    };
  }

  close(): void {
    this.stop();
  }

  private worn(slot: Slot): string | null {
    return slot === 'picture' ? myPicture() : chosen(slot);
  }

  private open(slot: Slot): void {
    this.slot = last = slot;
    this.look = this.worn(slot);
    this.draw();
  }

  private pick(id: string | null): void {
    this.look = id;
    if (id === null || owns(id)) choose(this.slot, id);
    this.draw();
  }

  private draw(): void {
    this.drawList();
    this.drawView();
    const before = this.shelved === this.slot ? this.side.querySelector('.coll-grid') : null;
    const [scrolled, focused] = [before?.scrollTop ?? 0, before?.contains(document.activeElement)];
    this.drawSide();
    this.shelved = this.slot;
    const grid = this.side.querySelector('.coll-grid')!;
    grid.scrollTop = scrolled;
    if (focused) grid.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
  }

  private drawList(): void {
    this.list.replaceChildren(...[...SLOTS.slice(1), SLOTS[0]].map((slot) => {
      const unit = unitOf(slot);
      const all = ITEMS.filter((i) => i.slot === slot);
      const have = all.filter((i) => owns(i.id)).length;
      const b = document.createElement('button');
      b.className = 'coll-kind';
      if (slot === this.slot) b.setAttribute('aria-current', 'true');
      b.innerHTML = `<span><b>${unit ? unitName(unit) : 'Pictures'}</b><small>${unit ? have + 1 : have} of ${unit ? all.length + 1 : all.length}</small></span>`;
      b.prepend(unit ? skinPicture(this.game, unit, findItem(chosen(slot))?.finish, 52, 52, true) : pictureEl(myPicture(), 52));
      b.addEventListener('click', () => this.open(slot));
      return b;
    }));
  }

  private turnWithMouse(): void {
    this.view.addEventListener('pointerdown', (e) => this.view.setPointerCapture(e.pointerId));
    this.view.addEventListener('pointermove', (e) => {
      if (e.buttons && e.movementX) this.table.drag(e.movementX);
    });
  }

  private drawView(): void {
    const item = findItem(this.look);
    const unit = unitOf(this.slot);
    this.table.show(unit ? { unit, finish: item?.finish } : { picture: this.look ?? myPicture() });
    const has = !this.look || owns(this.look);
    this.view.innerHTML = `<div class="coll-name"><h2>${item?.name ?? `Standard ${unitName(unit!)}`}</h2><p>${source(item, unit)}</p>
      <p class="${has ? 'have' : ''}">${has ? `${icon('yes')} ${unit ? `Your ${unitName(unit)}s wear this` : 'This is your picture'}` : howToGet(item!)}</p></div>`;
    if (this.game.view.studio) return;
    this.view.prepend(unit ? skinPicture(this.game, unit, item?.finish, 260, 260) : pictureEl(this.look ?? myPicture(), 240));
    if (unit) {
      this.view.lastElementChild!.insertAdjacentHTML('beforeend', '<p>You see skins in 3D. This browser shows the simple look.</p>');
    }
  }

  private drawSide(): void {
    const unit = unitOf(this.slot);
    const { level, have, need } = playerLevel();
    const crates = cratesWaiting();
    const legend = legendaryLevel();
    const waiting = crates > 1 ? `${crates} crates are waiting for you.` : `A crate ${legend === level ? 'with a legendary skin ' : ''}is waiting for you.`;
    this.side.innerHTML = `<section class="plate coll-level">
        <div class="level-line"><b>Level ${level}</b><small>${have} of ${need} points</small><i><i style="width:${(100 * have) / need}%"></i></i></div>
        ${crates ? `<p>${waiting}</p><button class="big-btn">Open crate</button>` : `<p class="muted">Play matches to fill the bar. Every full bar brings a crate, and you keep one of three items in it.${legend ? ` Level ${legend} brings a legendary skin.` : ''}</p>`}
      </section>
      <section class="plate coll-shelf"><h3>${unit ? `${unitName(unit)} skins` : 'Profile pictures'}</h3><div class="coll-grid" role="radiogroup" aria-label="${unit ? `${unitName(unit)} skins` : 'Profile pictures'}"></div></section>`;
    this.side.querySelector('.big-btn')?.addEventListener('click', () => openCrate(this.game, this.menu, (kept) => kept && this.open(kept.slot)));
    const grid = this.side.querySelector('.coll-grid')!;
    const card = (id: string | null, name: string, picture: HTMLElement, tier: string) => {
      const b = document.createElement('button');
      const has = id === null || owns(id);
      b.className = has ? '' : 'locked';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(id === this.worn(this.slot)));
      if (id === this.look) b.setAttribute('aria-current', 'true');
      b.append(picture);
      b.insertAdjacentHTML('beforeend', `<b>${name}</b>${tier}${has ? '' : icon('lock')}`);
      b.addEventListener('click', () => this.pick(id));
      return b;
    };
    if (unit) grid.append(card(null, 'Standard', skinPicture(this.game, unit, undefined, 100, 112), ''));
    for (const { title, items } of shelf(this.slot)) {
      if (title && items.length) grid.insertAdjacentHTML('beforeend', `<h4>${title}</h4>`);
      for (const i of items) grid.append(card(i.id, i.set ?? i.name, unit ? skinPicture(this.game, unit, i.finish, 100, 112) : pictureEl(i.id, 84), i.from === 'crate' ? tierMark(i.tier) : ''));
    }
  }
}

addPage({
  id: 'collection',
  title: 'Collection',
  tab: 40,
  news: () => cratesWaiting() > 0,
  mount(host, { game, menu, arg }) {
    const page = new CollectionPage(host, game, menu, arg);
    return () => page.close();
  },
});
