import { fmtTime, number } from '../ui/format';
import { icon } from '../ui/icons';
import type { MatchDetails, MatchMoment } from './record';
import { listed, momentText } from './text';

/**
 * The graph of a match: a line per team, and below it a life line per team that ends where the team did, with its lost
 * bunkers and nukes on it. Drawn as SVG in real pixels, so lines stay thin and sharp at every size.
 */

export type What = 'soldiers' | 'bunkers' | 'kills';
export const WHAT: Record<What, string> = { soldiers: 'Soldiers', bunkers: 'Bunkers', kills: 'Kills' };

export interface Team {
  players: number[];
  own: boolean;
  /** Match clock when its last player went out, or null when it was still in at the end of the log. */
  outAt: number | null;
  /** 1 is the winner. Null when the player left before anybody could know. */
  place: number | null;
}

/** The teams in the order they finished, and in the player's own team the player first. */
export function teamsOf(d: MatchDetails): Team[] {
  const teams = [...new Set(d.players.map((p) => p.team))].map((team) => {
    const players = d.players.flatMap((p, i) => (p.team === team ? [i] : [])).sort((a, b) => Number(b === d.me) - Number(a === d.me));
    const outs = players.map((i) => d.players[i].outAt ?? Infinity);
    return { players, own: players.includes(d.me), won: team === d.winner, lasted: Math.max(...outs) };
  });
  return teams
    .sort((a, b) => Number(b.won) - Number(a.won) || b.lasted - a.lasted || Number(b.own) - Number(a.own))
    .map(({ players, own, won, lasted }) => ({
      players, own, outAt: lasted === Infinity ? null : lasted,
      place: won ? 1 : lasted === Infinity ? null : Math.max(2, 1 + teams.filter((t) => t.won || t.lasted > lasted).length),
    }));
}

/** What a team had at every sample, its players together. */
export const valuesOf = (d: MatchDetails, t: Team, what: What): number[] =>
  d.log.at.map((_, k) => t.players.reduce((n, i) => n + (d.log[what][i][k] ?? 0), 0));

/** Round numbers from 0 to `max` or a little more, about five of them. */
export function ticks(max: number): number[] {
  const raw = Math.max(1, max) / 5;
  const ten = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, ten * [1, 2, 5, 10].find((n) => n * ten >= raw)!);
  return Array.from({ length: Math.ceil(Math.max(1, max) / step) + 1 }, (_, i) => i * step);
}

/** Every few minutes on the match clock, or seconds in a short match, with room for the labels. */
export function timeTicks(end: number, room: number): number[] {
  const step = [10, 30, 60, 120, 300, 600, 900, 1800].find((s) => (end / s) * 64 < room) ?? 3600;
  return Array.from({ length: Math.floor(end / step) + 1 }, (_, i) => i * step);
}

const LANE = 24;
const PAD = { top: 10, right: 16, axis: 26 };

/** The part of a line that a team was alive for, as an SVG path. Bunkers come one at a time, so their line has steps. */
function linePath(d: MatchDetails, t: Team, what: What, x: (at: number) => number, y: (v: number) => number): string {
  const values = valuesOf(d, t, what);
  let path = '';
  for (let k = 0; k < values.length; k++) {
    const gone = t.outAt !== null && d.log.at[k] >= t.outAt;
    const [px, py] = [x(gone ? t.outAt! : d.log.at[k]).toFixed(1), y(values[k]).toFixed(1)];
    path += !path ? `M${px} ${py}` : what === 'bunkers' ? `H${px}V${py}` : `L${px} ${py}`;
    if (gone) break;
  }
  return path;
}

const octagon = (x: number, y: number, r: number): string => {
  const c = r * 0.42;
  return `M${x - c} ${y - r}h${2 * c}l${r - c} ${r - c}v${2 * c}l${c - r} ${r - c}h${-2 * c}l${c - r} ${c - r}v${-2 * c}z`;
};

/** Symbols for what can happen to a player, also used in the list of moments and the legend. */
export function momentMark(t: MatchMoment['t'], color: string): string {
  const shape = t === 'nuke' ? icon('nuke') : `<svg viewBox="0 0 16 16" aria-hidden="true">${mark(t, 8, 8, color)}</svg>`;
  return `<i class="moment-mark ${t}">${shape}</i>`;
}
function mark(t: MatchMoment['t'], x: number, y: number, color: string): string {
  if (t === 'nuke') return icon('nuke').replace('class="icon"', `class="nuke" x="${x - 8}" y="${y - 8}" width="16" height="16"`);
  // a bunker that fell is an empty roof, and a player who went out is a cross
  return t === 'bunker' ? `<path class="fallen" d="${octagon(x, y, 5)}" stroke="${color}"/>` : `<path class="gone" d="M${x - 4} ${y - 4}l8 8m0-8l-8 8" stroke="${color}"/>`;
}

export interface Look {
  /** By player. */
  colors: string[];
  names: string[];
}
const teamColor = (d: MatchDetails, t: Team, look: Look) => look.colors[t.own ? d.me : t.players[0]];
export const teamName = (t: Team, look: Look): string => listed(t.players.map((i) => look.names[i]));

export interface MatchGraph {
  show(what: What): void;
  /** Moves the reading line to a time on the match clock, or takes it away. */
  point(at: number | null): void;
  stop(): void;
}

/** Fills `host` with the graph. `height` is that of the plot, without the life lines. */
export function matchGraph(host: HTMLElement, d: MatchDetails, look: Look, height: number): MatchGraph {
  const teams = teamsOf(d);
  let what: What = 'soldiers';
  let at: number | null = null;
  const lanes = teams.length * LANE;
  const total = height + PAD.axis + lanes;
  host.classList.add('graph');
  host.innerHTML = `
    <div class="graph-names" style="padding-top:${height + PAD.axis}px">${teams.map((t) => `<div style="height:${LANE}px"${t.own ? ' class="own"' : ''}>
      <b>${t.place ?? ''}</b>${t.players.map((i) => `<i class="dot" style="background:${look.colors[i]}"></i>`).join('')}<span>${teamName(t, look)}</span></div>`).join('')}</div>
    <div class="graph-plot" tabindex="0" role="img" style="height:${total}px"></div>
    <div class="graph-tip" hidden></div>`;
  const names = host.querySelector<HTMLElement>('.graph-names')!;
  const plot = host.querySelector<HTMLElement>('.graph-plot')!;
  const tip = host.querySelector<HTMLElement>('.graph-tip')!;
  const end = Math.max(d.clock, 1);
  let width = 0;
  const x = (t: number) => (t / end) * (width - PAD.right);
  let top = 1;
  const y = (v: number) => PAD.top + (1 - v / top) * (height - PAD.top);

  const draw = () => {
    width = plot.clientWidth;
    if (!width) return;
    const steps = ticks(Math.max(...teams.flatMap((t) => valuesOf(d, t, what))));
    top = steps[steps.length - 1];
    const minutes = timeTicks(end, width);
    const lines = [...teams].reverse().sort((a, b) => Number(a.own) - Number(b.own)).map((t) => { // the player's own line lies on top
      const path = linePath(d, t, what, x, y);
      const color = teamColor(d, t, look);
      const last = x(t.outAt ?? end);
      return `${t.own ? `<path class="wash" d="${path}V${y(0)}H0z" fill="${color}"/>` : ''}<path class="line${t.own ? ' own' : ''}" d="${path}" stroke="${color}"/>
        ${t.outAt === null ? `<circle class="end" cx="${last}" cy="${y(valuesOf(d, t, what).at(-1)!)}" r="4" fill="${color}"/>` : ''}`;
    }).join('');
    const lives = teams.map((t, row) => {
      const ly = height + PAD.axis + row * LANE + LANE / 2;
      const color = teamColor(d, t, look);
      const moments = d.moments.filter((m) => t.players.includes(m.player) && momentText(d, m, look.names) !== null);
      return `<path class="life" d="M0 ${ly}H${x(t.outAt ?? end)}" stroke="${color}"/>
        ${moments.map((m) => mark(m.t, x(m.at), ly, look.colors[m.player])).join('')}`;
    }).join('');
    plot.innerHTML = `<svg width="${width}" height="${total}" aria-hidden="true">
      ${steps.map((v) => `<path class="grid" d="M0 ${y(v)}H${width}"/>`).join('')}
      ${minutes.map((t) => `<text x="${x(t)}" y="${height + 17}"${t ? ' text-anchor="middle"' : ''}>${fmtTime(t)}</text>`).join('')}
      ${lines}${lives}<g class="reading"></g></svg>`;
    plot.setAttribute('aria-label', `${WHAT[what]} of each team over ${fmtTime(end)} minutes. ${teams.map((t) => `${teamName(t, look)}: at most ${Math.max(...valuesOf(d, t, what))}`).join('. ')}.`);
    names.querySelectorAll('.tick').forEach((e) => e.remove());
    names.insertAdjacentHTML('beforeend', steps.map((v) => `<span class="tick" style="top:${y(v)}px">${number(v, Math.max(...steps))}</span>`).join(''));
    read();
  };

  /** The sample closest to a time. */
  const sampleAt = (t: number) => d.log.at.reduce((best, s, k) => (Math.abs(s - t) < Math.abs(d.log.at[best] - t) ? k : best), 0);

  /** The reading line, and what it reads. */
  const read = () => {
    const g = plot.querySelector('.reading');
    tip.hidden = at === null;
    if (!g) return;
    if (at === null) return void (g.innerHTML = '');
    const now = at;
    const k = sampleAt(now);
    const px = x(now);
    const alive = (t: Team) => t.outAt === null || t.outAt > now;
    const rows = teams.map((t) => ({ t, v: valuesOf(d, t, what)[k], color: teamColor(d, t, look) }));
    g.innerHTML = `<path class="hair" d="M${px} ${PAD.top}V${total}"/>${rows.filter(({ t }) => alive(t)).map(({ v, color }) => `<circle class="end" cx="${x(d.log.at[k])}" cy="${y(v)}" r="4" fill="${color}"/>`).join('')}`;
    const near = d.moments.filter((m) => sampleAt(m.at) === k).map((m) => [m, momentText(d, m, look.names)] as const).filter(([, text]) => text);
    tip.innerHTML = `<b>${fmtTime(now)}</b>${rows.map(({ t, v, color }) => `<div${t.own ? ' class="own"' : ''}><i style="background:${color}"></i><b>${alive(t) ? number(v, Math.max(...rows.map((r) => r.v))) : 'out'}</b>${teamName(t, look)}</div>`).join('')}
      ${near.map(([m, text]) => `<p>${momentMark(m.t, look.colors[m.player])}${text}</p>`).join('')}`;
    const flip = px > width / 2;
    tip.style.left = `${plot.offsetLeft + px + (flip ? -14 : 14)}px`;
    tip.style.transform = flip ? 'translateX(-100%)' : '';
  };

  plot.addEventListener('pointermove', (e) => {
    const box = plot.getBoundingClientRect(); // the HUD can be scaled, so measure in shares of the width
    const px = ((e.clientX - box.left) / box.width) * width;
    at = d.log.at[sampleAt((px / (width - PAD.right)) * end)];
    read();
  });
  plot.addEventListener('pointerleave', () => {
    at = null;
    read();
  });
  plot.addEventListener('blur', () => {
    at = null;
    read();
  });
  plot.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const k = at === null ? (step > 0 ? 0 : d.log.at.length - 1) : sampleAt(at) + step;
    at = d.log.at[Math.max(0, Math.min(d.log.at.length - 1, k))];
    read();
  });
  const size = new ResizeObserver(() => {
    if (plot.clientWidth !== width) draw();
  });
  size.observe(plot);
  draw();
  return {
    show(next) {
      what = next;
      draw();
    },
    point(next) {
      at = next;
      read();
    },
    stop: () => size.disconnect(),
  };
}

/** Only the lines, for places where the names of the teams stand nearby. */
export function smallGraph(d: MatchDetails, look: Look, width: number, height: number): string {
  const teams = teamsOf(d);
  const top = Math.max(1, ...teams.flatMap((t) => valuesOf(d, t, 'soldiers')));
  const x = (t: number) => 3 + (t / Math.max(d.clock, 1)) * (width - 6);
  const y = (v: number) => 4 + (1 - v / top) * (height - 6);
  return `<svg class="graph-small" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><path class="grid" d="M0 ${height - 1}H${width}"/>
    ${[...teams].reverse().sort((a, b) => Number(a.own) - Number(b.own)).map((t) => {
      const path = linePath(d, t, 'soldiers', x, y);
      const color = teamColor(d, t, look);
      return `${t.own ? `<path class="wash" d="${path}V${height - 1}H3z" fill="${color}"/>` : ''}<path class="line${t.own ? ' own' : ''}" d="${path}" stroke="${color}"/>`;
    }).join('')}</svg>`;
}

/** The player's army over a match as one little line, for a row of the match history. */
export function armyShape(shape: number[]): string {
  if (shape.length < 2) return '';
  const top = Math.max(1, ...shape);
  const path = shape.map((v, i) => `${i ? 'L' : 'M'}${i} ${(2 + 28 * (1 - v / top)).toFixed(1)}`).join('');
  return `<svg class="army-shape" viewBox="0 0 ${shape.length - 1} 32" preserveAspectRatio="none" aria-hidden="true"><path class="wash" d="${path}V32H0z"/><path class="line own" d="${path}"/></svg>`;
}
