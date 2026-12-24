import type { Game } from '../game';
import { UT } from '../config';
import { quality } from '../render/quality';
import type { FrameSummary } from './frameLog';

const ms = (v: number) => v.toFixed(1);

export function soldiers(game: Game): number {
  let n = 0;
  for (let i = 0; i < game.world.unitHigh; i++) if (game.world.units[i].alive && game.world.units[i].type !== UT.Builder) n++;
  return n;
}

export function summaryLine(s: FrameSummary): string {
  return `${s.fps.toFixed(0)} fps, frame ${ms(s.median)} ms, 95% under ${ms(s.p95)}, 99% under ${ms(s.p99)}, worst ${ms(s.worst)}, ${s.slow} of ${s.frames} frames over 33 ms, ` +
    `script ${ms(s.script)} ms (95% under ${ms(s.scriptP95)}), simulation ${ms(s.sim)} (worst ${ms(s.simWorst)})`;
}

/** What the numbers were measured on. Nothing here says who the player is. */
export function machine(game: Game): string {
  const v = game.view.stats?.();
  const browser = /(Edg|OPR|Firefox|Chrome|Version)\/([\d.]+)/.exec(navigator.userAgent);
  const name = browser ? `${{ Edg: 'Edge', OPR: 'Opera', Version: 'Safari' }[browser[1]] ?? browser[1]} ${browser[2]}` : 'unknown browser';
  const system = /\(([^)]+)\)/.exec(navigator.userAgent)?.[1] ?? '';
  return [
    `${name}, ${system}, ${navigator.hardwareConcurrency ?? '?'} processor threads`,
    `graphics: ${v?.gpu || 'drawn without the graphics card'} (${game.view.name} renderer)`,
    ...(game.view.name === 'three' ? [`graphics quality: ${quality.text}`] : []),
    `window ${innerWidth} x ${innerHeight}, pixel ratio ${devicePixelRatio}${v ? `, drawn at ${v.width} x ${v.height}` : ''}`,
  ].join('\n');
}

/** Copies text and says on the button whether it worked. If the browser refuses, the text is shown to copy by hand. */
export async function copy(text: string, button: HTMLButtonElement): Promise<void> {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    const box = document.createElement('textarea');
    box.className = 'perf-text';
    box.value = text;
    button.after(box);
    box.select();
    button.textContent = 'Copy the text below';
  }
  setTimeout(() => (button.textContent = label), 2500);
}
