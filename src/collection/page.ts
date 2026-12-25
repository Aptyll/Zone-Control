import type { Game } from '../game';
import { addPage } from '../menu/pages';
import type { Menu } from '../menu/menu';
import { icon } from '../ui/icons';
import { ITEMS, SLOTS, findItem, unitName, type Item, type SkinUnit, type Slot } from './catalog';
import { TIER_NAMES, skinPicture, tierMark } from './look';
import { pictureEl } from './pictures';
import { choose, chosen, cratesWaiting, myPicture, onCollectionChange, owns, playerLevel } from './store';
import { Turntable } from './turntable';

/** The kind of item that was open last, so coming back shows the same. */
let last: Slot = 'skin.trooper';

const unitOf = (slot: Slot): SkinUnit | null => (slot === 'picture' ? null : (slot.slice('skin.'.length) as SkinUnit));

/** The items of a slot: what the player has comes first. */
function shelf(slot: Slot): Item[] {
  const all = ITEMS.filter((i) => i.slot === slot);
  return [...all.filter((i) => owns(i.id)), ...all.filter((i) => !owns(i.id))];
}

/**
 * The Collection page. On the left the units and the profile pictures, on the right everything there is for the open
 * one, and in the middle what it looks like, large and turning. One click on something the player has wears it.
 */
class CollectionPage {
  private slot: Slot;
  /** What the middle shows: an item, or null for the standard look. */
  private look: string | null;
  private readonly list = document.createElement('div');
  private readonly view = document.createElement('section');
  private readonly side = document.createElement('div');
  private readonly table = new Turntable(() => {
    const { x, y, width } = this.view.getBoundingClientRect();
    return { x, y, width, height: this.view.lastElementChild!.getBoundingClientRect().y - y };
  });
  private readonly stop: () => void;

  constructor(host: HTMLElement, private readonly game: Game, _menu: Menu, arg: unknown) {
    this.slot = last = arg === 'pictures' ? 'picture' : (SLOTS.find((s) => s === arg) ?? last);
    this.look = this.worn(this.slot);
    this.list.className = 'coll-list';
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
    this.drawSide();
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
    this.table.show(unit, item?.finish);
    const has = !this.look || owns(this.look);
    this.view.innerHTML = `<div class="coll-name"><h2>${item?.name ?? `Standard ${unitName(unit!)}`}</h2><p>${item ? `${tierMark(item.tier)} ${TIER_NAMES[item.tier]}` : 'The look everybody starts with'}</p>
      <p class="${has ? 'have' : ''}">${has ? `${icon('yes')} ${unit ? `Your ${unitName(unit)}s wear this` : 'This is your picture'}` : 'Not yours yet. It can be in any crate.'}</p></div>`;
    if (!unit) this.view.prepend(pictureEl(this.look ?? myPicture(), 240));
    else if (!this.game.view.studio) this.view.prepend(skinPicture(this.game, unit, item?.finish, 260, 260));
  }

  private drawSide(): void {
    const unit = unitOf(this.slot);
    const { level, have, need } = playerLevel();
    const crates = cratesWaiting();
    this.side.innerHTML = `<section class="plate coll-level">
        <div class="level-line"><b>Level ${level}</b><small>${have} of ${need} points</small><i><i style="width:${(100 * have) / need}%"></i></i></div>
        ${crates ? `<button class="big-btn">Open crate</button>` : '<p class="muted">Play matches to fill the bar. Every full bar brings a crate, and you keep one of three items in it.</p>'}
      </section>
      <section class="plate coll-shelf"><h3>${unit ? `${unitName(unit)} skins` : 'Profile pictures'}</h3><div class="coll-grid" role="radiogroup" aria-label="${unit ? `${unitName(unit)} skins` : 'Profile pictures'}"></div></section>`;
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
    for (const i of shelf(this.slot)) grid.append(card(i.id, i.set ?? i.name, unit ? skinPicture(this.game, unit, i.finish, 100, 112) : pictureEl(i.id, 84), tierMark(i.tier)));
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
