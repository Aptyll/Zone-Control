import { BRAND } from '../brand';
import { MAP } from '../config';
import type { Game } from '../game';
import { quality } from '../render/quality';
import type { Scenario } from '../scenario';
import type { FrameSummary } from './frameLog';
import { copy, machine, summaryLine } from './report';
import { stressScenario } from './stress';

/** Zoom levels in pixels per world unit, from the whole board to close up. */
const VIEWS = [
  { name: 'Whole board', zoom: 5 },
  { name: 'Far', zoom: 9 },
  { name: 'Normal', zoom: 14 },
  { name: 'Close', zoom: 24 },
];
const SETTLE = 3; // seconds left out at the start of each view
const SECONDS = 9;

interface Row {
  name: string;
  s: FrameSummary;
  calls: number;
  triangles: number;
}

/**
 * The performance test (?bench): plays the fixed heavy scene at four zoom levels and shows numbers that can be
 * copied and sent. It is the same fight every time, so two computers, or one before and after a change, compare.
 */
export function showBench(game: Game): void {
  const screen = document.getElementById('overlay')!;
  const card = (html: string) => {
    screen.className = 'screen';
    screen.innerHTML = `<div class="screen-card bench">${html}</div>`;
  };
  card(`<h2>Performance test</h2>
    <p>800 soldiers fight for about ${Math.round((VIEWS.length * (SETTLE + SECONDS)) / 5) * 5} seconds while your computer is timed. Keep this tab in front and don't touch anything.</p>
    <div class="screen-actions"><button id="bench-go" class="big-btn">Start test</button></div>`);
  document.getElementById('bench-go')!.addEventListener('click', () => {
    screen.className = 'hidden';
    screen.innerHTML = '';
    run(game, (rows) => {
      const average = rows.reduce((a, r) => a + r.s.fps, 0) / rows.length;
      const verdict = average >= 55 ? 'Big fights run smoothly here.' : average >= 40 ? 'Big fights are playable here, with some stutter.' : 'Big fights are too slow here.';
      card(`<h2>${average.toFixed(0)} frames per second</h2><p>${verdict} 60 is the goal.</p>
        <table class="stats"><thead><tr><th>View</th><th>Average fps</th><th>Usual frame</th><th>Slowest 1%</th><th>Game code</th></tr></thead><tbody>${rows.map((r) =>
          `<tr><td>${r.name}</td><td>${r.s.fps.toFixed(0)}</td><td>${r.s.median.toFixed(1)} ms</td><td>${r.s.p99.toFixed(1)} ms</td><td>${r.s.script.toFixed(1)} ms</td></tr>`).join('')}</tbody></table>
        <div class="screen-actions"><button id="bench-copy" class="big-btn">Copy results</button><button id="bench-again" class="ghost-btn">Test again</button></div>
        <p class="small muted">The copied text holds these numbers, your browser and your graphics card. Nothing is sent by itself.</p>`);
      const text = `${BRAND.name} performance test\n${machine(game)}\n${rows.map((r) =>
        `${r.name}: ${summaryLine(r.s)}${r.calls ? `, up to ${r.calls} draw calls and ${(r.triangles / 1e6).toFixed(2)} M triangles` : ''}`).join('\n')}`;
      console.log(text);
      const button = document.getElementById('bench-copy') as HTMLButtonElement;
      button.addEventListener('click', () => void copy(text, button));
      document.getElementById('bench-again')!.addEventListener('click', () => showBench(game));
    });
  });
}

function run(game: Game, done: (rows: Row[]) => void): void {
  const rows: Row[] = [];
  let view = -1;
  let t = Infinity;
  let settled = false;
  let calls = 0;
  let triangles = 0;
  const audio = game.audio;
  game.audio = null;
  const release = quality.hold();
  const scene: Scenario = {
    ...stressScenario(),
    update(dt) {
      // the clock counts real time, so a slow computer is not kept here for minutes
      t += dt;
      if (settled) {
        const v = game.view.stats?.();
        calls = Math.max(calls, v?.calls ?? 0);
        triangles = Math.max(triangles, v?.triangles ?? 0);
      } else if (t >= SETTLE && view >= 0) {
        settled = true;
        game.frames.clear();
      }
      if (t >= SETTLE + SECONDS) {
        if (view >= 0) rows.push({ name: VIEWS[view].name, s: game.frames.summary(), calls, triangles });
        view++;
        t = calls = triangles = 0;
        settled = false;
        if (view === VIEWS.length) {
          game.playing = false;
          game.audio = audio;
          done(rows); // its report names the quality, so let go after
          release();
          return;
        }
      }
      if (view >= VIEWS.length) return;
      game.cam.x = game.cam.y = MAP.size / 2;
      game.cam.zoom = VIEWS[view].zoom;
    },
  };
  game.restart({}, scene);
}
