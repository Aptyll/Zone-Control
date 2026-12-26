import { SIM_HZ } from '../config';
import { momentMark } from '../profile/graph';
import { matchDetails } from '../profile/matches';
import type { MatchDetails } from '../profile/record';
import { TEAM_HUD as TEAM } from '../render/palette';
import { sharpness } from '../settings/uiScale';
import { fmtTime } from '../ui/format';
import type { Replay } from './replay';

/** Sizes in HUD pixels. */
const LOOK = {
  /** The bars: one every so many pixels, the gap between two, how high they are without a fight and in the worst one, and how thick the light upper end of each. */
  bar: { every: 4, gap: 1, low: 3, high: 22, cap: 2 },
  /** Below 1, small fights are easier to see next to large ones. */
  curve: 0.6,
  /** What was played, what a jump skips, and what is still to come: the upper end, and the rest below it. All of it bright would be the brightest thing on the screen. */
  colors: { past: ['#c9d2dc', '#4c5661'], jump: ['#9ba6b2', '#454f59'], future: ['#59636e', '#262c33'] },
  /** The room that a mark needs. */
  mark: 17,
} as const;

/** How many soldiers fell at each moment of a match: 1 is the worst fight. Takes the time in seconds on the match clock. Always 0 without a log. */
export function fierceness(log: Pick<MatchDetails['log'], 'at' | 'kills'> | undefined): (at: number) => number {
  if (!log || log.at.length < 2) return () => 0;
  const fallen = log.at.map((_, k) => log.kills.reduce((n, list) => n + (list[k] ?? 0), 0));
  // between two counts, in the middle of the time between them
  const rates = log.at.slice(1).map((at, k) => ({ at: (at + log.at[k]) / 2, n: (fallen[k + 1] - fallen[k]) / Math.max(1, at - log.at[k]) }));
  const most = Math.max(...rates.map((r) => r.n), 0.01);
  return (at) => {
    const k = rates.findIndex((r) => r.at > at);
    if (k <= 0) return (k ? rates.at(-1)! : rates[0]).n / most;
    const [a, b] = [rates[k - 1], rates[k]];
    return (a.n + ((b.n - a.n) * (at - a.at)) / (b.at - a.at)) / most;
  };
}

/** Moves marks apart that would cover each other, no further than they have to, and keeps all of them inside `width`. `at` runs from left to right. */
export function apart(at: readonly number[], room: number, width: number): number[] {
  const gap = Math.min(room, width / at.length);
  // without the room they take, those that are in each other's way all belong to the same place: the middle of theirs
  const places: Array<{ sum: number; n: number }> = [];
  const middle = (p: { sum: number; n: number }) => p.sum / p.n;
  at.forEach((x, i) => {
    places.push({ sum: x - i * gap, n: 1 });
    while (places.length > 1 && middle(places.at(-2)!) > middle(places.at(-1)!)) {
      const last = places.pop()!;
      places.at(-1)!.sum += last.sum;
      places.at(-1)!.n += last.n;
    }
  });
  const [first, last] = [gap / 2, width - gap * (at.length - 0.5)];
  return places.flatMap((p) => Array<number>(p.n).fill(Math.max(first, Math.min(last, middle(p))))).map((x, i) => x + i * gap);
}

/**
 * The whole match as a line of bars, higher where the fighting was harder, with a mark for every nuke, every bunker that
 * fell and everybody who went out. A click goes there, and so does the handle when it is dragged.
 */
export class Timeline {
  readonly root = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly handle = document.createElement('i');
  private of: Replay | null = null;
  private marks: Array<{ e: HTMLElement; at: number }> = [];
  private fierce = (_: number) => 0;
  /** Where the mouse is, as a share of the match. */
  private over: number | null = null;
  private dragging = false;
  private width = 0;
  private drawn = '';

  /** `seek` goes to a tick, `explain` runs when the time at the mouse has changed. */
  constructor(private readonly seek: (tick: number) => void, private readonly explain: () => void) {
    this.root.className = 'replay-time slab';
    this.line.className = 'replay-line';
    this.handle.className = 'replay-handle';
    this.root.append(this.line);
    const { line } = this;
    const at = (e: PointerEvent) => {
      const box = line.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
    };
    line.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('[data-do]')) return;
      this.dragging = true;
      line.setPointerCapture(e.pointerId);
      this.point(at(e));
    });
    line.addEventListener('pointermove', (e) => this.point(at(e)));
    line.addEventListener('pointerleave', () => this.point(null));
    line.addEventListener('pointerup', (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.seek(at(e) * this.of!.tape.end); // only now, because going back costs a moment
    });
    line.addEventListener('pointercancel', () => (this.dragging = false));
    new ResizeObserver(() => this.place()).observe(line);
  }

  /** Another replay. `words` says what happened at a mark, or null when another one says it. */
  open(r: Replay, words: (mark: number) => string | null): void {
    const { tape } = r;
    const shown = tape.marks.map((m, i) => ({ m, i, said: words(i) })).filter(({ said }) => said !== null);
    this.of = r;
    this.dragging = false;
    this.over = null;
    this.fierce = fierceness(matchDetails(tape.id)?.log); // none when the history no longer has the match
    this.line.innerHTML = shown.map(({ m, i, said }) => `<button data-do="mark" data-value="${i}" data-tip="<b>${fmtTime(m.tick / SIM_HZ)}</b> ${said}">${momentMark(m.t, TEAM[m.player])}</button>`).join('');
    this.marks = shown.map(({ m }, i) => ({ e: this.line.children[i] as HTMLElement, at: m.tick / tape.end }));
    this.line.prepend(this.canvas);
    this.line.append(this.handle);
    this.line.dataset.tip = fmtTime(0); // from the start, or the first look at it explains nothing
    this.place();
  }

  /** The size has changed. */
  private place(): void {
    this.width = this.line.clientWidth;
    if (!this.width) return;
    apart(this.marks.map((m) => m.at * this.width), LOOK.mark, this.width).forEach((x, i) => (this.marks[i].e.style.left = `${x}px`));
    this.drawn = '';
    this.update();
  }

  private point(share: number | null): void {
    this.over = share;
    if (share !== null) {
      this.line.dataset.at = String(share);
      this.line.dataset.tip = `<b>${fmtTime((share * this.of!.tape.end) / SIM_HZ)}</b>`;
      this.explain();
    }
    this.update();
  }

  /** Ten times a second, and when the mouse moves. */
  update(): void {
    const { of: r, width, canvas } = this;
    if (!r || !width) return;
    const done = r.tick / r.tape.end;
    const to = this.dragging && this.over !== null ? this.over : r.at / r.tape.end;
    this.handle.style.left = `${100 * to}%`;
    // whole pixels of the screen, or some bars would look wider than others
    const k = sharpness();
    const { every, gap, low, high, cap } = LOOK.bar;
    const [step, wide] = [Math.round(every * k), Math.round(every * k) - Math.max(1, Math.round(gap * k))];
    const across = Math.round(width * k);
    const bars = Math.floor(across / step);
    const other = this.over ?? to;
    const [from, until] = [Math.min(done, other), Math.max(done, other)].map((share) => Math.round((share * across) / step));
    const now = `${across} ${from} ${until}`;
    if (now === this.drawn) return;
    this.drawn = now;
    const g = canvas.getContext('2d')!;
    canvas.width = across;
    canvas.height = Math.round(canvas.clientHeight * k);
    const { past, jump, future } = LOOK.colors;
    const seconds = r.tape.end / SIM_HZ;
    for (let i = 0; i < bars; i++) {
      const tall = Math.round((low + (high - low) * this.fierce((((i + 0.5) * step) / across) * seconds) ** LOOK.curve) * k);
      const [light, dark] = i < from ? past : i < until ? jump : future;
      const end = Math.round(cap * k);
      g.fillStyle = dark;
      g.fillRect(i * step, canvas.height - tall, wide, tall);
      g.fillStyle = light;
      g.fillRect(i * step, canvas.height - tall, wide, end);
    }
  }
}
