import type { Game } from '../game';
import type { Menu } from '../menu/menu';
import { uiScale } from '../settings/uiScale';
import { STUDIO } from '../render/three/studio/style';
import { icon } from '../ui/icons';
import { unitName, type Item, type SkinUnit } from './catalog';
import { CrateShow } from './crateShow';
import { TIER_NAMES, skinPicture, tierMark } from './look';
import { pictureEl } from './pictures';
import { choose, chosen, cratesWaiting, nextCrate, takeFromCrate } from './store';

const unitOf = (i: Item): SkinUnit | null => (i.slot === 'picture' ? null : (i.slot.slice('skin.'.length) as SkinUnit));

/**
 * Opens the next crate over everything else. The player keeps one of the items in it and wears it at once. `done` runs
 * when the layer is gone, with what they kept.
 */
export function openCrate(game: Game, menu: Menu, done: (kept: Item | null) => void = () => {}): void {
  const items = nextCrate();
  if (!items.length) return;
  menu.layer((host, close) => {
    const layer = new CrateLayer(host, game, items, (again) => {
      close();
      if (again) openCrate(game, menu, done);
    });
    return () => {
      layer.stop();
      done(layer.kept);
    };
  });
}

class CrateLayer {
  kept: Item | null = null;
  private readonly show: CrateShow | null = null;
  private readonly buttons: HTMLButtonElement[];
  readonly stop: () => void;

  constructor(private readonly host: HTMLElement, private readonly game: Game, private readonly items: readonly Item[], private readonly leave: (again: boolean) => void) {
    host.classList.add('crate-layer');
    host.innerHTML = `<div class="crate-ask"><h2>Choose one</h2><p>The others can come again.</p></div><div class="crate-row"></div><div class="crate-kept" hidden></div>`;
    this.buttons = items.map((item, i) => this.button(item, i));
    host.querySelector('.crate-row')!.append(...this.buttons);
    const { studio } = game.view;
    if (!studio) {
      host.classList.add('flat');
      this.stop = () => {};
      this.buttons[0].focus({ preventScroll: true });
      return;
    }
    this.show = new CrateShow(items, () => this.frame(), (what) => game.audio?.crate(what));
    const leaveStudio = studio.play((dt) => {
      const shot = this.show!.act(dt);
      this.follow();
      return shot;
    });
    // a click anywhere skips the way there
    host.addEventListener('pointerdown', () => this.show!.settled || this.show!.skip());
    this.stop = leaveStudio;
  }

  private button(item: Item, i: number): HTMLButtonElement {
    const unit = unitOf(item);
    const b = document.createElement('button');
    b.className = 'crate-item';
    b.innerHTML = `<span class="crate-label"><b>${item.name}</b><small>${tierMark(item.tier)} ${TIER_NAMES[item.tier]}${unit ? '' : ', profile picture'}</small></span>`;
    if (!this.game.view.studio) b.prepend(unit ? skinPicture(this.game, unit, item.finish, 200, 200) : pictureEl(item.id, 200));
    else if (!unit) b.prepend(pictureEl(item.id, 150));
    const lit = (on: boolean) => () => this.show && (this.show.hover = on ? i : -1);
    for (const e of ['pointerenter', 'focus']) b.addEventListener(e, lit(true));
    for (const e of ['pointerleave', 'blur']) b.addEventListener(e, lit(false));
    b.addEventListener('click', () => this.keep(i));
    return b;
  }

  /** The part of the window the show has: below the question and above the names. */
  private frame(): { x: number; y: number; width: number; height: number } {
    const k = uiScale();
    const { width, height } = this.host.getBoundingClientRect();
    return { x: 0, y: STUDIO.opening.above * k, width, height: height - (STUDIO.opening.above + STUDIO.opening.below) * k };
  }

  /** Keeps the names under their tiles. */
  private follow(): void {
    const { show, host } = this;
    const { studio } = this.game.view;
    if (!show || !studio || this.kept) return;
    const { width: w, height: h } = host.getBoundingClientRect();
    const k = uiScale();
    const z = STUDIO.opening.tiles;
    show.prizes.forEach((p, i) => {
      const b = this.buttons[i];
      b.classList.toggle('here', p.way >= 1);
      const left = studio.toWindow([p.x - p.half, 0, z], w, h).x / k;
      const right = studio.toWindow([p.x + p.half, 0, z], w, h).x / k;
      const front = studio.toWindow([p.x, 0, z + p.half], w, h).y / k;
      const top = studio.toWindow([p.x, 2.3, z], w, h).y / k;
      const style = `left:${left.toFixed(1)}px;width:${(right - left).toFixed(1)}px;top:${top.toFixed(1)}px;--front:${(front - top).toFixed(1)}px`;
      if (b.dataset.at !== style) b.style.cssText = b.dataset.at = style;
    });
  }

  private keep(i: number): void {
    if (this.kept) return;
    const item = this.items[i];
    const unit = unitOf(item);
    const before = chosen(item.slot);
    if (!takeFromCrate(item.id)) return;
    choose(item.slot, item.id);
    this.kept = item;
    this.show?.choose(i);
    this.game.audio?.crate('keep');
    const more = cratesWaiting();
    this.host.classList.add('done');
    const kept = this.host.querySelector<HTMLElement>('.crate-kept')!;
    kept.hidden = false;
    const wears = unit ? `Your ${unitName(unit)}s wear it now.` : 'It is your picture now.';
    kept.innerHTML = `<h2>${item.name}</h2><p class="crate-tier">${tierMark(item.tier)} ${TIER_NAMES[item.tier]}</p>
      <p class="crate-wears">${icon('yes')}<span>${wears}</span> <button class="link-btn">${unit ? 'Keep the old look' : 'Keep the old picture'}</button></p>
      <div class="screen-actions"><button class="big-btn">${more ? 'Open the next crate' : 'Done'}</button>${more ? '<button class="ghost-btn">Done</button>' : ''}</div>`;
    if (!this.show) kept.prepend(unit ? skinPicture(this.game, unit, item.finish, 240, 240) : pictureEl(item.id, 200));
    const undo = kept.querySelector<HTMLButtonElement>('.link-btn')!;
    undo.addEventListener('click', () => {
      const on = chosen(item.slot) === item.id;
      choose(item.slot, on ? before : item.id);
      kept.querySelector('.crate-wears span')!.textContent = on ? 'It waits in your collection.' : wears;
      undo.textContent = on ? 'Wear it' : unit ? 'Keep the old look' : 'Keep the old picture';
      kept.querySelector('.crate-wears .icon')!.classList.toggle('off', on);
    });
    kept.querySelector('.big-btn')!.addEventListener('click', () => this.leave(more > 0));
    kept.querySelector('.ghost-btn')?.addEventListener('click', () => this.leave(false));
    kept.querySelector<HTMLElement>('.big-btn')!.focus({ preventScroll: true });
  }
}
