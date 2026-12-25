import { BRAND } from '../brand';
import './perf.css';
import type { Game } from '../game';
import { showFrameRate } from '../settings/list';
import { copy, machine, soldiers, summaryLine } from '../perf/report';

const W = 220;
const H = 48;
const TOP = 50; // milliseconds at the top of the graph

/** Frame rate display: F3, or ?fps in the address. Shows the last seconds, and copies the whole match as text. */
export class PerfPanel {
  private el: HTMLElement | null = null;
  private timer = 0;

  constructor(private game: Game) {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'F3') return;
      e.preventDefault(); // some browsers open their search bar
      this.toggle();
    });
    showFrameRate.watch((on) => {
      if (on !== this.open) this.toggle();
    });
    if (new URLSearchParams(location.search).has('fps') && !this.open) this.show();
  }

  get open(): boolean {
    return !!this.el;
  }

  /** Shows or hides it, and remembers that for the next visit. */
  toggle(): void {
    if (this.el) this.hide();
    else this.show();
    showFrameRate.set(this.open);
  }

  private hide(): void {
    clearInterval(this.timer);
    this.el!.remove();
    this.el = null;
  }

  private show(): void {
    const el = document.createElement('div');
    el.id = 'perf';
    el.className = 'slab';
    el.dataset.cut = 'tl tr br bl';
    const dpr = Math.min(2, devicePixelRatio || 1);
    el.innerHTML = `<div class="perf-top"><b></b><span></span></div><canvas width="${W * dpr}" height="${H * dpr}"></canvas><div class="perf-lines"></div>
      <div class="perf-actions"><button data-do="copy" data-tip="Copies the frame rate of this match and your graphics card as text">Copy results</button><button data-do="close" data-tip="Hide (F3)">Hide</button></div>`;
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (b?.dataset.do === 'copy') void copy(this.text(), b);
      if (b?.dataset.do === 'close') this.toggle();
    });
    document.getElementById('hud')!.append(el);
    this.el = el;
    this.timer = window.setInterval(() => this.draw(), 250);
    this.draw();
  }

  private text(): string {
    const v = this.game.view.stats?.();
    return `${BRAND.name}, one match (${Math.floor(this.game.world.time / 60)} min, ${soldiers(this.game)} soldiers now)\n${machine(this.game)}\n${summaryLine(this.game.frames.summary())}` +
      (v ? `\nnow: ${v.calls} draw calls, ${(v.triangles / 1e6).toFixed(2)} M triangles` : '');
  }

  private draw(): void {
    const { frames } = this.game;
    const r = frames.recent;
    let sum = 0;
    let n = 0;
    let worst = 0;
    for (const v of r) {
      if (!v) continue;
      sum += v;
      n++;
      worst = Math.max(worst, v);
    }
    const fps = sum ? (1000 * n) / sum : 0;
    const el = this.el!;
    el.querySelector('b')!.textContent = n ? `${fps.toFixed(0)} fps` : 'Start a match';
    const word = el.querySelector<HTMLElement>('.perf-top span')!;
    const [text, tone] = !n ? ['', ''] : fps >= 55 && worst < 40 ? ['Smooth', 'good'] : fps >= 40 ? ['Some stutter', 'warn'] : ['Slow', 'bad'];
    word.textContent = text;
    word.className = tone;
    const v = this.game.view.stats?.();
    el.querySelector('.perf-lines')!.textContent = `Slowest ${worst.toFixed(0)} ms, game code ${this.game.frameMs.toFixed(1)} ms, ${soldiers(this.game)} soldiers${v ? `, ${v.calls} draw calls` : ''}`;
    const c = el.querySelector('canvas')!;
    const g = c.getContext('2d')!;
    const k = c.width / r.length;
    g.clearRect(0, 0, c.width, c.height);
    for (let i = 0; i < r.length; i++) {
      const ms = r[(frames.at + i) % r.length];
      if (!ms) continue;
      const h = Math.min(1, ms / TOP) * c.height;
      g.fillStyle = ms < 20 ? '#5dff8a' : ms < 34 ? '#ffd23d' : '#ff4a5a';
      g.fillRect(i * k, c.height - h, Math.max(1, k), h);
    }
    // where 60 fps is
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fillRect(0, c.height * (1 - 1000 / 60 / TOP), c.width, 1);
  }
}
