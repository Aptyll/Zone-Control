import type { Signal, SignalKind, SimEvent } from '../sim/entities';

/** What a signal says. It stands on the battlefield, so two or three words. */
export const SIGNAL_WORDS: Record<SignalKind, string> = {
  look: 'Look here', attack: 'Attack here', defend: 'Defend here', going: 'On my way', retreat: 'Pull back',
};

/** How a computer partner answers. */
export type Line = (SimEvent & { t: 'say' })['line'];
const LINES: Record<Line, string> = {
  gathering: 'needs more soldiers first', busy: 'has to defend first', pullingBack: 'is pulling back',
};

/** Real seconds and world units. */
const T = {
  partner: 8, // how long a partner's signal stays
  own: 5,
  reply: 4, // at least this long after it was answered
  near: 26, // "on my way" this close to a signal of the other one is an answer to it
  replace: 12, // a new signal this close to an older one from the same player takes its place
  most: 6,
};

export interface SignalMark {
  from: number;
  kind: SignalKind;
  x: number;
  y: number;
  /** Half the side of the building it is about, or 0 for bare ground. */
  size: number;
  /** Seconds it has been there, and when it goes. */
  age: number;
  until: number;
  /** What the other one answered. */
  reply: { from: number; text: string } | null;
  /** Where on the edge of the screen it was drawn, while the spot itself is out of sight. */
  edge: { x: number; y: number } | null;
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
  add(s: Pick<Signal, 'from' | 'kind' | 'x' | 'y'>, me: number, name: string, size = 0): void {
    const close = (m: SignalMark, r: number) => Math.hypot(m.x - s.x, m.y - s.y) < r;
    if (s.kind === 'going') {
      const asked = this.newest((m) => m.from !== s.from && m.kind !== 'going' && m.kind !== 'retreat' && close(m, T.near));
      if (asked) return this.answer(asked, s.from, s.from === me ? 'You are on the way' : `${name} is on the way`);
    }
    this.list = this.list.filter((m) => m.from !== s.from || !close(m, T.replace));
    this.list.push({ from: s.from, kind: s.kind, x: s.x, y: s.y, size, age: 0, until: s.from === me ? T.own : T.partner, reply: null, edge: null });
    if (this.list.length > T.most) this.list.shift();
  }

  /** A computer partner answers. Gives the words back when no signal of the human's is left to put them on. */
  say(from: number, line: Line, me: number, name: string): string | null {
    const text = `${name} ${LINES[line]}`;
    const mine = this.newest((m) => m.from === me);
    if (!mine) return text;
    this.answer(mine, from, text);
    return null;
  }

  /** The signal whose badge at the edge of the screen is at this spot. */
  edgeAt(x: number, y: number, reach: number): SignalMark | undefined {
    return this.newest((m) => !!m.edge && Math.hypot(m.edge.x - x, m.edge.y - y) <= reach);
  }

  private newest(fits: (m: SignalMark) => boolean): SignalMark | undefined {
    return [...this.list].reverse().find(fits);
  }

  private answer(m: SignalMark, from: number, text: string): void {
    m.reply = { from, text };
    m.until = Math.max(m.until, m.age + T.reply);
  }
}
