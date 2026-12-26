import type { Game } from '../game';
import { TEAM_HUD as TEAM } from '../render/palette';
import { buttonOf, keyLabel, withKeys } from '../settings/keys';
import { sharpness } from '../settings/uiScale';
import type { CardView, Cell } from './card';
import { cardSign, icon } from './icons';
import { cardHead, markup, text } from './parts';
import { picture, type PictureName, showsSoldier, WIDE } from './portraits';
import { steelSign } from './steelSigns';
import './buttons.css';

const COLUMNS = 5;
/** The grid, and above it the buttons that only the upgrades have. */
const GRID = 15;
const EXTRAS = 2;
const rowOf = (slot: number) => Math.floor(slot / COLUMNS);
const columnOf = (slot: number) => slot % COLUMNS;
/** Height of a picture and how far it is pushed up, in HUD pixels, so that its subject stands between the upper edge and the name. */
const FRAME: Partial<Record<PictureName, [height: number, up: number]>> = { bunker: [54, 9], elite: [54, 9], depot: [56, 9], sensor: [42, -3], shield: [58, 9], turret: [58, 11], howitzer: [54, 2], builder: [54, 0], nuke: [54, 4] };
/** How wide the grid of a sign is, in HUD pixels, and where nothing stands below the names of a row. */
const SIGN = { usual: 38, alone: 44 };
/** What marks.ts puts on a button that was just pressed, and the light of one that can be paid now. */
const MARKS = ['pressed', 'flash-ok', 'flash-bad', 'can-now'];

/** What a press does is in card.ts. */
interface Presses {
  press: (c: Cell) => void;
  /** Right-click: switch automatic use on or off. */
  auto: (c: Cell) => void;
  /** Whose upgrades to show, for a player who commands two armies. */
  whose: (player: number) => void;
  /** The mouse went to another button. */
  point: () => void;
}

const price = (c: Cell) => (c.cost === undefined ? '' : `<i class="gem"></i>${c.cost}`);
/** What stands below the name. */
const foot = (c: Cell) => (c.tone === 'done' ? icon('check') : c.locked ? icon('lock') + c.locked : c.note ?? price(c));
const keyOf = (c: Cell) => (c.mouse ? icon('rightClick') : keyLabel(c.bound ?? c.key));

function tip(c: Cell): string {
  const words = c.blocked ? c.tip.replace(`${c.blocked}.`, '') : c.tip; // the reason gets a line of its own
  const extra = [c.blocked && `<span class="why">${c.blocked}</span>`, c.auto?.on && '<span class="on">Automatic is on</span>'].filter(Boolean);
  return cardHead(c.title ?? c.label, keyOf(c), price(c)) + withKeys([words, ...extra].join('<br>'));
}

/** One button. It keeps its elements for the whole match and only changes what is different, so a click never lands on a replaced one. */
class Square {
  cell: Cell | undefined;
  private is = '';
  private look = '';
  private poor = false;

  constructor(readonly e: HTMLElement) {
    e.innerHTML = '<span class="cmd-face"></span><span class="cmd-wait"></span><kbd></kbd><u></u><span class="cmd-name"></span><em></em>';
  }

  /** `alone`: no order of its row has a price or a note, so its sign has room to be larger. */
  draw(view: CardView, c: Cell | undefined, alone: boolean, minerals: number, color: string): void {
    const { e } = this;
    this.cell = c;
    const is = c ? `${view} ${c.key}` : '';
    const changed = this.is !== is;
    if (changed) {
      this.is = is;
      e.classList.toggle('hidden', !c);
      e.classList.remove(...MARKS); // the order that was here before was pressed, not this one
      e.dataset.key = c?.key ?? '';
      e.dataset.up = c?.id ?? '';
    }
    if (!c) return;
    e.classList.toggle('alone', alone);
    const states = {
      blocked: !!c.blocked, poor: !c.blocked && (c.cost ?? 0) > (c.purse ?? minerals), danger: c.tone === 'danger', done: c.tone === 'done', waiting: !!c.wait, auto: !!c.auto?.on, aiming: !!c.aiming, able: false,
    };
    states.able = !(states.blocked || states.poor || states.done || states.waiting);
    for (const [name, on] of Object.entries(states)) e.classList.toggle(name, on);
    // there are enough minerals for it now: a light runs around it once, unless it is bought by itself
    if (states.poor || states.blocked || states.auto) e.classList.remove('can-now');
    else if (this.poor && !changed) e.classList.add('can-now');
    this.poor = states.poor;
    const [face, wait, key, corner, name, last] = e.children as HTMLCollectionOf<HTMLElement>;
    // a thing shows itself, and an order or an upgrade what it does
    const sign = c.picture ? undefined : cardSign(view, c.key, c.id);
    const look = `${c.picture} ${color} ${sign} ${alone} ${states.danger} ${sharpness()}`;
    if (this.look !== look) {
      this.look = look;
      face.replaceChildren();
      if (c.picture) {
        const [height, up] = FRAME[c.picture] ?? [64, 8];
        const p = picture(c.picture, color, height, { wide: showsSoldier(c.picture) ? WIDE : 1 });
        p.style.top = `${-up}px`;
        p.classList.toggle('bust', c.picture === 'builder');
        face.append(p);
      } else if (sign) face.append(steelSign(sign, alone ? SIGN.alone : SIGN.usual, states.danger));
    }
    wait.style.setProperty('--left', `${c.wait ?? 0}turn`);
    markup(key, keyOf(c));
    markup(corner, `${c.auto?.on ? icon('repeat') : ''}${c.level || ''}`);
    text(name, c.label);
    markup(last, foot(c));
    const full = tip(c);
    if (e.dataset.tip !== full) e.dataset.tip = full;
  }
}

/**
 * Draws the command card: every order at its fixed place in a grid of five by three. They are one closed board in the corner
 * of the screen, with an empty place where no order is. It is only as large as it has to be: a row without any order is not
 * there, and what is above it moves down.
 */
export class OrderButtons {
  private squares: Square[];
  private places: HTMLElement[];
  private side: HTMLElement;
  private question: HTMLElement;
  /** The upgrade under the mouse. */
  pointed = '';

  constructor(private g: Game, private root: HTMLElement, private playerName: (i: number) => string, on: Presses) {
    const some = (n: number, tag: string, name: string, at: (i: number) => [row: number, column: number]) =>
      Array.from({ length: n }, (_, i) => `<${tag} class="${name} slab hidden" style="grid-area:${at(i).join('/')}"></${tag}>`).join('');
    const onGrid = (i: number): [number, number] => [rowOf(i) + 1, columnOf(i) + 1];
    root.innerHTML = `<div class="cmd-grid">${some(GRID, 'i', 'vacant', onGrid)}${some(GRID, 'button', 'cmd', onGrid)}<b class="cmd-ask vacant slab hidden">Blow it up?</b></div>
      <div class="cmd-extras">${some(EXTRAS, 'button', 'cmd', (i) => [1, COLUMNS - i])}<span class="whose"></span></div>`;
    this.squares = [...root.querySelectorAll<HTMLElement>('.cmd')].map((e) => new Square(e));
    this.places = [...root.querySelectorAll<HTMLElement>('i.vacant')];
    this.side = root.querySelector('.whose')!;
    this.question = root.querySelector('.cmd-ask')!;
    const point = (id = '') => {
      if (id === this.pointed) return;
      this.pointed = id;
      on.point();
    };
    root.addEventListener('pointerover', (e) => point((e.target as HTMLElement).closest<HTMLElement>('.cmd')?.dataset.up));
    root.addEventListener('pointerleave', () => point());
    // on press, not click, like every button of the console
    root.addEventListener('pointerdown', (e) => {
      const at = e.target as HTMLElement;
      const who = at.closest<HTMLElement>('[data-whose]');
      if (who) return on.whose(Number(who.dataset.whose));
      const button = at.closest('.cmd');
      const c = this.squares.find((s) => s.e === button)?.cell;
      if (!c) return;
      e.preventDefault();
      if (e.button !== 2) on.press(c);
      else if (c.auto) on.auto(c);
    });
  }

  /** Finds the button of an order. It is only there while the card shows that order. */
  static selector(id: string): string | null {
    const at = buttonOf(id);
    return at && `#cmdcard[data-view="${at.view}"] [data-key="${at.key}"]`;
  }

  update(view: CardView, cells: Cell[]): void {
    const { g } = this;
    const { minerals } = g.world.players[g.focus];
    if (this.root.dataset.view !== view) {
      this.root.dataset.view = view;
      this.root.dataset.turn = this.root.dataset.turn === 'a' ? 'b' : 'a'; // two names for one animation, so that it runs again
    }
    const alone = Array.from({ length: rowOf(this.squares.length - 1) + 1 }, (_, row) => cells.every((c) => rowOf(c.slot) !== row || !foot(c)));
    this.squares.forEach((s, i) => s.draw(view, cells.find((c) => c.slot === i), alone[rowOf(i)], minerals, TEAM[g.focus]));
    const asks = view === 'destroy';
    this.question.classList.toggle('hidden', !asks); // between its two answers, where the empty places would be
    const slots = cells.map((c) => c.slot).filter((slot) => slot < GRID);
    const from = Math.min(...slots.map(columnOf));
    this.places.forEach((e, i) => e.classList.toggle('hidden', asks || slots.includes(i) || columnOf(i) < from || !slots.some((slot) => rowOf(slot) === rowOf(i))));
    // two armies, two sets of upgrades: a switch between them stands on the first square
    const both = view === 'upgrades' ? g.commanded.filter((p) => g.world.players[p].alive) : [];
    markup(this.side, both.length < 2 ? '' : both.map((p) =>
      `<button data-whose="${p}" class="slab words${p === g.focus ? ' on' : ''}" style="--you:${TEAM[p]}" data-tip="Upgrades for ${p === g.human ? 'your own' : `${this.playerName(p)}'s`} soldiers and buildings"><i></i>${this.playerName(p)}</button>`).join(''));
  }
}
