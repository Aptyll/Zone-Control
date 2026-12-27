import type { StructType } from '../config';
import type { Signal, SignalKind, SimEvent } from '../sim/entities';

/** What a signal says. It stands on the battlefield, so two or three words. */
export const SIGNAL_WORDS: Record<SignalKind, string> = {
  look: 'Look here', attack: 'Attack here', defend: 'Defend here', going: 'On my way', retreat: 'Pull back',
};

/** A computer partner tells nobody to leave. It says that it does. */
export const COMPUTER_WORDS: Partial<Record<SignalKind, string>> = { retreat: 'Pulling back' };

/** The same while its spot is off the screen, where "here" would be the wrong place: followed by the building it is about, or by "there". */
export const SIGNAL_AWAY: Partial<Record<SignalKind, [onBuilding: string, onGround: string]>> = {
  look: ['Look at', 'Look'], attack: ['Attack', 'Attack'], defend: ['Defend', 'Defend'],
};

/** How a computer partner answers. */
export type Line = (SimEvent & { t: 'say' })['line'];
const LINES: Record<Line, string> = {
  gathering: 'I need more soldiers first', busy: 'I have to defend first', pullingBack: 'Pulling back',
};

/** Where a player goes. The newest counts, so it takes the place of an older one, wherever that was. A call for help stays. */
const PLANS: readonly SignalKind[] = ['attack', 'going', 'retreat'];

/** Real seconds and world units. */
const T = {
  partner: 8, // how long a partner's signal stays
  own: 5,
  reply: 4, // at least this long after it was answered
  words: 3.5, // how long its words stay, from the start and again after an answer. Then the pin says it alone
  near: 26, // "on my way" this close to a signal of the other one is an answer to it
  replace: 12, // a new signal this close to an older one from the same player takes its place
  most: 6,
};

/** Whose building it is and what kind, half the length of its side, and how far up the screen from its middle its roof reaches, in world units. */
export interface Under { owner: number; type: StructType; half: number; top: number }

export interface SignalMark {
  from: number;
  kind: SignalKind;
  x: number;
  y: number;
  /** The building it lies on. */
  on: Under | null;
  /** Seconds it has been there, when its words go, and when it goes itself. */
  age: number;
  words: number;
  until: number;
  /** What the other one answered. A new answer to something else takes it away. */
  reply: { from: number; text: string } | null;
  /** Where on the edge of the screen it was drawn, while the spot itself is out of sight. */
  edge: { x: number; y: number } | null;
}

/** Sorts what is drawn at these spots into groups that are too close to stand side by side. The newest of a group is its last, and the groups begin with the newest. */
export function together<T extends { x: number; y: number }>(spots: readonly T[], reach: number): T[][] {
  const groups: T[][] = [];
  for (const s of [...spots].reverse()) {
    const near = groups.find((g) => Math.hypot(g.at(-1)!.x - s.x, g.at(-1)!.y - s.y) < reach);
    if (near) near.unshift(s);
    else groups.push([s]);
  }
  return groups;
}

export interface Block { left: number; right: number; top: number; bottom: number }

/** How far a block of words has to go up (-1) or down (1) to be clear of everything that stands there already. */
export function wayClear(block: Block, others: readonly Block[], way: -1 | 1): number {
  let by = 0;
  for (let moved = true; moved; ) {
    moved = false;
    for (const o of others) {
      if (o.right <= block.left || o.left >= block.right || o.bottom <= block.top + by || o.top >= block.bottom + by) continue;
      by = way < 0 ? o.top - block.bottom : o.bottom - block.top;
      moved = true;
    }
  }
  return by;
}

/** The signals of the human's team that are on screen right now. */
export class SignalMarks {
  list: SignalMark[] = [];

  clear(): void {
    this.list = [];
  }

  update(dt: number): void {
    for (const m of this.list) m.age += dt;
    this.list = this.list.filter((m) => m.age < m.until);
  }

  /** Shows a signal. An "on my way" to something the other one just signalled becomes the answer to that instead. */
  add(s: Pick<Signal, 'from' | 'kind' | 'x' | 'y'>, me: number, on: Under | null = null): void {
    const close = (m: SignalMark, r: number) => Math.hypot(m.x - s.x, m.y - s.y) < r;
    if (s.kind === 'going') {
      const asked = this.newest((m) => m.from !== s.from && m.kind !== 'going' && m.kind !== 'retreat' && close(m, T.near));
      if (asked) return this.answer(asked, s.from, SIGNAL_WORDS.going);
    }
    const old = (m: SignalMark) => m.from === s.from && (close(m, T.replace) || (PLANS.includes(s.kind) && PLANS.includes(m.kind)));
    this.list = this.list.filter((m) => !old(m));
    const brief = s.kind === 'retreat'; // a fresh critic could not read its sign alone, so it goes together with its words
    this.list.push({ from: s.from, kind: s.kind, x: s.x, y: s.y, on, age: 0, words: brief ? T.own : T.words, until: s.from === me || brief ? T.own : T.partner, reply: null, edge: null });
    if (this.list.length > T.most) this.list.shift();
  }

  /** A computer partner answers. Gives the words back when no signal of the human's is left to put them on. */
  say(from: number, line: Line, me: number): string | null {
    const mine = this.newest((m) => m.from === me);
    if (!mine) return LINES[line];
    this.answer(mine, from, LINES[line]);
    return null;
  }

  /** Something this player says stands on the board: an answer or a signal, of this kind if it is given. */
  speaks(from: number, kind?: SignalKind): boolean {
    return this.list.some((m) => (kind ? m.from === from && m.kind === kind : m.from === from || m.reply?.from === from));
  }

  /** The signal whose badge at the edge of the screen is at this spot. */
  edgeAt(x: number, y: number, reach: number): SignalMark | undefined {
    return this.newest((m) => !!m.edge && Math.hypot(m.edge.x - x, m.edge.y - y) <= reach);
  }

  private newest(fits: (m: SignalMark) => boolean): SignalMark | undefined {
    return [...this.list].reverse().find(fits);
  }

  private answer(m: SignalMark, from: number, text: string): void {
    for (const other of this.list) if (other.reply?.from === from) other.reply = null;
    m.reply = { from, text };
    m.words = m.age + T.words;
    m.until = Math.max(m.until, m.age + T.reply);
  }
}
