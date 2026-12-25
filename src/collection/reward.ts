import type { Game } from '../game';
import type { Menu } from '../menu/menu';
import { addPart } from '../menu/pages';
import { milestonesOf } from '../profile/reached';
import { icon } from '../ui/icons';
import { honorOf } from './catalog';
import { openCrate } from './crateLayer';
import { lastReward } from './index';
import { pictureEl } from './pictures';
import type { Level } from './points';
import { choose, cratesWaiting, myPicture, onCollectionChange } from './store';
import { calmMotion } from './turntable';

/** What the collection puts on other screens: the level bar and new pictures after a match, and the crates that are waiting. */

const WAIT = 800; // milliseconds until the bar starts to fill, so that the result is read first
const FILL = 900; // and for a whole bar

/** A button that opens the crates that are waiting. It is hidden while there are none. */
function crateButton(game: Game, menu: Menu): { el: HTMLButtonElement; stop: () => void } {
  const el = document.createElement('button');
  el.className = 'ghost-btn';
  el.addEventListener('click', () => {
    game.audio?.click();
    openCrate(game, menu, () => {});
  });
  const draw = () => {
    const n = cratesWaiting();
    el.hidden = !n;
    el.innerHTML = `${icon('crate')}${n > 1 ? `Open ${n} crates` : 'Open crate'}`;
  };
  draw();
  return { el, stop: onCollectionChange(draw) };
}

/** A line with a crate button. It is gone while no crate is waiting. */
function offer(host: HTMLElement, { game, menu }: { game: Game; menu: Menu }, text: string): () => void {
  const { el, stop } = crateButton(game, menu);
  host.innerHTML = `<div class="crate-offer"><p>${text}</p></div>`;
  host.firstElementChild!.append(el);
  return stop;
}

addPart('home', 10, (host, place) => offer(host, place, 'You have reached a new level. Pick a new look for your army.'));
addPart('tutorial', 10, (host, place) => offer(host, place, 'You earned a crate. It holds a new look for your soldiers.'));

/** The match whose bar was seen filling up. The end screen can show twice in a match. */
let seen = '';

addPart('end', 20, (host, { game, menu }) => {
  game.recorder?.update(); // the match may have ended in this very frame
  const r = lastReward();
  if (!r || r.id !== game.recorder?.id || !(r.pay.time || r.pay.win)) return;
  host.innerHTML = `<div class="end-level"><b></b><div><i class="level-bar"><i></i></i><small>+${r.pay.time} for playing${r.pay.win ? `, +${r.pay.win} for winning` : ''}</small></div></div>`;
  const [name, bar] = [host.querySelector('b')!, host.querySelector<HTMLElement>('.level-bar i')!];
  const { el: button, stop } = crateButton(game, menu);
  const show = (l: Level) => {
    name.textContent = `Level ${l.level}`;
    bar.style.width = `${(100 * l.have) / l.need}%`;
  };
  const up = r.after.level > r.before.level;
  if (seen === r.id || calmMotion()) {
    show(r.after);
    host.firstElementChild!.append(button);
    return stop;
  }
  seen = r.id;
  show(r.before);
  if (!up) host.firstElementChild!.append(button);
  const run = (from: number, to: number, delay = 0) =>
    bar.animate([{ width: `${from * 100}%` }, { width: `${to * 100}%` }], { delay, duration: 250 + FILL * (to - from), easing: 'cubic-bezier(0.4, 0, 0.3, 1)', fill: 'both' }).finished;
  void (async () => {
    let at = r.before.have / r.before.need;
    let delay = WAIT;
    for (let level = r.before.level; level < r.after.level; level++) {
      await run(at, 1, delay);
      if (!host.isConnected) return;
      name.textContent = `Level ${level + 1}`;
      name.animate([{ color: 'var(--you)', transform: 'scale(1.25)' }, { color: '#fff', transform: 'none' }], { duration: 500, easing: 'ease-out' });
      game.audio?.upgrade();
      host.firstElementChild!.append(button);
      [at, delay] = [0, 0];
    }
    await run(at, r.after.have / r.after.need, delay);
  })().catch(() => show(r.after)); // the screen was closed halfway
  return stop;
});

/** Pictures that the milestones of this match gave. One click uses one. */
addPart('end', 22, (host, { game }) => {
  game.recorder?.update();
  const fresh = milestonesOf(game.recorder?.id ?? '').flatMap((x) => honorOf(x.id) ?? []).slice(-3);
  if (!fresh.length) return;
  host.innerHTML = '<div class="end-pictures"></div>';
  const buttons = fresh.map((item) => {
    const b = document.createElement('button');
    b.addEventListener('click', () => {
      game.audio?.click();
      choose('picture', item.id);
    });
    return b;
  });
  const draw = () => fresh.forEach((item, i) => {
    const used = myPicture() === item.id;
    buttons[i].setAttribute('aria-pressed', String(used));
    buttons[i].innerHTML = `<span><b>${item.name}</b>${used ? 'This is your picture now' : 'New picture. Click to use it'}</span>${used ? icon('yes') : ''}`;
    buttons[i].prepend(pictureEl(item.id, 44));
  });
  draw();
  host.firstElementChild!.append(...buttons);
  return onCollectionChange(draw);
});
