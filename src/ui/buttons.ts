import type { Game } from '../game';
import { TEAM_HUD as TEAM } from '../render/palette';
import { buttonOf, keyLabel, withKeys } from '../settings/keys';
import { sharpness, slimKeys } from '../settings/uiScale';
import type { CardView, Cell } from './card';
import { cardSign, icon } from './icons';
import { cardHead, markup, text } from './parts';
import { picture, type PictureName, showsSoldier, WIDE } from './portraits';
import { steelSign } from './steelSigns';
import './buttons.css';

const COLUMNS = 5;
/** The grid, and above it the two buttons that only the upgrades have: in one line, so that the board stays low and closed. */
const GRID = 15;
const EXTRAS = [[3, 3], [1, 2]] as const; // the nuke and the expert rules: from which column, and how many of them
const rowOf = (slot: number) => Math.floor(slot / COLUMNS);
const columnOf = (slot: number) => slot % COLUMNS;
/** The numbers below are for the small keys of a narrow window. On the usual ones everything is larger by this. */
const LARGER = 87 / 76;
/** Height of a picture and how far it is pushed up, in HUD pixels, so that its subject stands between the upper edge and the name. */
const FRAME: Partial<Record<PictureName, [height: number, up: number, left?: number]>> = { bunker: [50, 8, -3], elite: [50, 8, -3], depot: [48, 4, -4], sensor: [41, -3], shield: [52, 7, -4], turret: [52, 9, -4], howitzer: [45, -1, -7], worker: [43, 0], nuke: [51, 3, -4] };
/** The same beside a mark in the corner, for what would stand below it: smaller, lower and further to the left. */
const BESIDE: Partial<Record<PictureName, [height: number, up: number, left: number]>> = { turret: [48, 5, 6], elite: [43, 0, 5], depot: [40, -2, 4] };
/** How wide the grid of a sign is, in HUD pixels, and where nothing stands below the names of a row. */
const SIGN = { usual: 35, alone: 41 };
/** Height of a picture and of the grid of a sign on a button of one line. */
const LINE = { picture: 34, up: 0, sign: 22 };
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
const flip = (on: boolean) => `<i class="flip${on ? ' on' : ''}"></i>`;
const foot = (c: Cell) => (c.flip !== undefined ? flip(c.flip) : c.tone === 'done' ? icon('check') : c.locked ? icon(c.from ?? 'lock') + c.locked : c.note ?? price(c));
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

  /** `alone`: no order of its row has a price or a note, so its sign has room to be larger. `line`: everything stands in one line. */
  draw(view: CardView, c: Cell | undefined, alone: boolean, line: boolean, minerals: number, color: string): void {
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
      marked: !!c.mark, blocked: !!c.blocked, poor: !c.blocked && (c.cost ?? 0) > (c.purse ?? minerals), danger: c.tone === 'danger', done: c.tone === 'done', waiting: !!c.wait, auto: !!c.auto?.on, aiming: !!c.aiming, going: !!c.going, ready: !!c.ready, able: false,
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
    const size = slimKeys() ? 1 : LARGER;
    const look = `${c.picture} ${c.mark} ${color} ${sign} ${alone} ${states.danger} ${sharpness() * size}`;
    if (this.look !== look) {
      this.look = look;
      face.replaceChildren();
      if (c.picture) {
        const [height, up, left = 0] = line ? [LINE.picture, LINE.up] : (c.mark && BESIDE[c.picture]) ?? FRAME[c.picture] ?? [64, 8];
        const p = picture(c.picture, color, Math.round(height * size), { wide: showsSoldier(c.picture) ? WIDE : 1 });
        p.style.top = `${Math.round(-up * size)}px`;
        p.style.marginLeft = `${Math.round(-left * size)}px`;
        face.append(p);
      } else if (sign) face.append(steelSign(sign, Math.round((line ? LINE.sign : alone ? SIGN.alone : SIGN.usual) * size), states.danger));
    }
    wait.style.setProperty('--left', `${c.wait ?? 0}`);
    markup(key, keyOf(c));
    markup(corner, `${c.level ? `<b>${c.level}</b>` : ''}${c.mark ? icon(c.mark) : ''}${c.auto?.on ? icon('repeat') : ''}`);
    text(name, c.label);
    markup(last, foot(c));
    const full = tip(c);
    if (e.dataset.tip !== full) e.dataset.tip = full;
  }

  /** The board goes away with everything on it. Nothing there can be pressed or explained any more. */
  leave(): void {
    this.cell = undefined;
    this.is = 'gone';
    this.e.classList.remove('aiming', ...MARKS);
    Object.assign(this.e.dataset, { key: '', up: '', tip: '' });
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
    const some = (n: number, tag: string, name: string, at: (i: number) => string) =>
      Array.from({ length: n }, (_, i) => `<${tag} class="${name} slab hidden" style="grid-area:${at(i)}"></${tag}>`).join('');
    const onGrid = (i: number) => `${rowOf(i) + 1} / ${columnOf(i) + 1}`;
    root.innerHTML = `<div class="cmd-grid">${some(GRID, 'i', 'vacant', onGrid)}${some(GRID, 'button', 'cmd', onGrid)}<b class="cmd-ask vacant slab hidden">Blow it up?</b></div>
      <div class="cmd-extras">${some(EXTRAS.length, 'button', 'cmd', (i) => `1 / ${EXTRAS[i][0]} / auto / span ${EXTRAS[i][1]}`)}</div><span class="whose"></span>`;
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
      if (view === 'none') for (const s of this.squares) s.leave();
      else this.root.dataset.turn = this.root.dataset.turn === 'a' ? 'b' : 'a'; // two names for one animation, so that it runs again
    }
    if (view === 'none') return;
    const alone = Array.from({ length: rowOf(this.squares.length - 1) + 1 }, (_, row) => cells.every((c) => rowOf(c.slot) !== row || !foot(c)));
    this.squares.forEach((s, i) => s.draw(view, cells.find((c) => c.slot === i), alone[rowOf(i)], i >= GRID, minerals, TEAM[g.focus]));
    const asks = view === 'destroy';
    this.question.classList.toggle('hidden', !asks); // between its two answers, where the empty places would be
    const slots = cells.map((c) => c.slot).filter((slot) => slot < GRID);
    const from = Math.min(...slots.map(columnOf));
    const rows = [...new Set(slots.map(rowOf))].sort();
    const empty = (row: number, column: number) => column >= from && !slots.includes(row * COLUMNS + column);
    this.places.forEach((e, i) => {
      const [row, column] = [rowOf(i), columnOf(i)];
      const at = rows.indexOf(row);
      e.classList.toggle('hidden', asks || at < 0 || !empty(row, column));
      // where the next place is empty, too, the plate goes on
      e.dataset.more = `${at > 0 && empty(rows[at - 1], column) ? 'above' : ''} ${empty(row, column - 1) ? 'beside' : ''}`;
    });
    // two armies, two sets of upgrades: a switch between them stands on top
    const both = view === 'upgrades' ? g.commanded.filter((p) => g.world.players[p].alive) : [];
    markup(this.side, both.length < 2 ? '' : both.map((p) =>
      `<button data-whose="${p}" class="slab words${p === g.focus ? ' on' : ''}" style="--you:${TEAM[p]}" data-tip="Upgrades for ${p === g.human ? 'your own' : `${this.playerName(p)}'s`} soldiers and buildings"><i></i><span>${p === g.human ? 'You' : g.shortName(p)}</span></button>`).join(''));
  }
}
