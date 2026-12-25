import type { Game } from '../game';
import type { Menu } from '../menu/menu';
import type { Frame } from '../render/three/studio/studio';
import { STUDIO } from '../render/three/studio/style';
import { uiScale } from '../settings/uiScale';
import { icon } from '../ui/icons';
import { unitName, unitOf, type Item } from './catalog';
import { CrateShow, inRow } from './crateShow';
import { TIER_NAMES, skinPicture, tierMark } from './look';
import { backgroundEl, pictureEl } from './pictures';
import { choose, chosen, cratesWaiting, nextCrate, takeFromCrate } from './store';

const C = STUDIO.opening;
const HEAD = 2.3; // world units: a click up to here belongs to the soldier on the tile

/**
 * Opens the next crate over everything else. The player keeps one of the items in it and wears it at once. `done` runs
 * when the last one is closed, with what they kept in it, or null when they put it off.
 */
export function openCrate(game: Game, menu: Menu, done: (kept: Item | null) => void): void {
  menu.layer((host, close) => {
    const layer = new CrateLayer(host, game, close);
    return () => {
      layer.stop();
      done(layer.kept);
    };
  });
}

class CrateLayer {
  kept: Item | null = null;
  private items: Item[] = [];
  private buttons: HTMLButtonElement[] = [];
  /** Without 3D there is none, and the items lie next to each other as pictures. */
  private show: CrateShow | null = null;
  private stopShow = (): void => {};
  /** HUD pixels over and under the show that belong to the text. */
  private above = 0;
  private below = 0;

  constructor(private readonly host: HTMLElement, private readonly game: Game, private readonly close: () => void) {
    host.classList.add('crate-layer');
    host.classList.toggle('crate-cards', !game.view.studio);
    // a click anywhere jumps to the choice
    host.addEventListener('pointerdown', () => this.show?.skip());
    this.next();
  }

  stop(): void {
    this.stopShow();
  }

  /** Brings the next crate. */
  private next(): void {
    const { host, game } = this;
    this.kept = null;
    this.items = inRow(nextCrate());
    this.buttons = this.items.map((item, i) => this.button(item, i));
    host.classList.remove('ready', 'done');
    host.innerHTML = `<div class="crate-ask"><h2>Choose one</h2><p>You can still find the others later.</p></div>
      <div class="crate-row"></div><button class="link-btn crate-later">Decide later</button><div class="crate-kept"></div>`;
    host.querySelector('.crate-row')!.append(...this.buttons);
    host.querySelector('.crate-later')!.addEventListener('click', this.close);
    this.stopShow();
    const { studio } = game.view;
    if (!studio) {
      host.classList.add('ready');
      for (const b of this.buttons) b.classList.add('here');
      return;
    }
    [this.above, this.below] = C.margins;
    const show = (this.show = new CrateShow(this.items, () => this.frame(), (what) => game.audio?.crate(what)));
    this.stopShow = studio.play((dt, isHere) => {
      const [above, below] = this.kept ? C.keptMargins : C.margins;
      const k = 1 - Math.exp(-C.camera * dt);
      this.above += (above - this.above) * k;
      this.below += (below - this.below) * k;
      const shot = show.act(dt, isHere);
      if (!this.kept) this.place(show);
      return shot;
    });
  }

  private button(item: Item, i: number): HTMLButtonElement {
    const unit = unitOf(item.slot);
    const b = document.createElement('button');
    b.className = 'crate-item';
    b.innerHTML = `<span><b>${item.name}</b><small>${tierMark(item.tier)} ${TIER_NAMES[item.tier]}${unit ? '' : ` ${item.slot}`}</small></span>`;
    if (!this.game.view.studio) b.prepend(unit ? skinPicture(this.game, unit, item.finish, 190, 200) : item.slot === 'picture' ? pictureEl(item.id, 168) : backgroundEl(item.id, 270));
    const look = (on: boolean) => () => {
      if (this.show) this.show.hover = on ? i : -1;
    };
    for (const e of ['pointerenter', 'focus']) b.addEventListener(e, look(true));
    for (const e of ['pointerleave', 'blur']) b.addEventListener(e, look(false));
    b.addEventListener('click', () => this.keep(i));
    return b;
  }

  /** The part of the window the show has: below the question and above the names. */
  private frame(): Frame {
    const k = uiScale();
    const { width, height } = this.host.getBoundingClientRect();
    return { x: 0, y: this.above * k, width, height: height - (this.above + this.below) * k };
  }

  /** Lays a button over each tile, with the name below it. */
  private place(show: CrateShow): void {
    const { width: w, height: h } = this.host.getBoundingClientRect();
    const at = (x: number, y: number, z: number) => this.game.view.studio!.toWindow([x, y, z], w, h);
    const k = uiScale();
    const front = at(0, 0, C.tiles + Math.max(...show.prizes.map((p) => p.half))).y / k; // the names stand in one line
    show.prizes.forEach((p, i) => {
      const b = this.buttons[i];
      b.classList.toggle('here', p.way >= 1);
      const [left, right] = [at(p.x - p.half, 0, C.tiles).x / k, at(p.x + p.half, 0, C.tiles).x / k];
      const top = at(p.x, HEAD, C.tiles).y / k;
      b.style.cssText = `left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;width:${(right - left).toFixed(1)}px;--front:${(front - top).toFixed(1)}px`;
    });
    this.host.classList.toggle('ready', show.settled);
  }

  private keep(i: number): void {
    const item = this.items[i];
    const before = chosen(item.slot);
    if (this.kept || !takeFromCrate(item.id)) return;
    choose(item.slot, item.id);
    this.kept = item;
    this.show?.choose(i);
    this.game.audio?.crate('keep');
    const unit = unitOf(item.slot);
    const more = cratesWaiting() > 0;
    const box = this.host.querySelector<HTMLElement>('.crate-kept')!;
    this.host.classList.add('done');
    box.innerHTML = `<h2>${item.name}</h2><p>${tierMark(item.tier)} ${TIER_NAMES[item.tier]}</p><p class="crate-worn"></p>
      <div class="screen-actions"><button class="big-btn">${more ? 'Open next crate' : 'Done'}</button>${more ? '<button class="ghost-btn">Done</button>' : ''}</div>`;
    if (!this.show) box.prepend(unit ? skinPicture(this.game, unit, item.finish, 220, 230) : item.slot === 'picture' ? pictureEl(item.id, 200) : backgroundEl(item.id, 400));
    const worn = box.querySelector('.crate-worn')!;
    const write = (): void => {
      const on = chosen(item.slot) === item.id;
      const text = !on ? 'It is in your collection' : unit ? `Your ${unitName(unit)}s wear it now` : item.slot === 'picture' ? 'It is your picture now' : 'Your main menu shows it now';
      worn.innerHTML = `${icon('yes')} ${text} <button class="link-btn">${on ? (unit ? 'Keep the old look' : 'Keep the old one') : unit ? 'Wear it' : 'Use it'}</button>`;
      worn.querySelector('button')!.addEventListener('click', () => {
        choose(item.slot, on ? before : item.id);
        write();
        worn.querySelector('button')!.focus();
      });
    };
    write();
    const [go, leave] = box.querySelectorAll<HTMLElement>('.screen-actions button');
    go.addEventListener('click', () => (more ? this.next() : this.close()));
    leave?.addEventListener('click', this.close);
    go.focus({ preventScroll: true });
  }
}
