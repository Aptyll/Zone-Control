import { RING_SPAWN, UNIT_STATS, UT, type UnitType } from '../config';
import { number } from '../ui/format';
import { portrait } from '../ui/portraits';

/** Parts that the profile and the match details both use. */

/** A row of buttons of which one is chosen. */
export function choices<T extends string>(label: string, now: T, options: Array<[T, string]>, pick: (value: T) => void): HTMLElement {
  const row = document.createElement('div');
  row.className = 'choices';
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', label);
  row.innerHTML = options.map(([v, text]) => `<button role="radio" aria-checked="${v === now}" data-v="${v}">${text}</button>`).join('');
  row.querySelectorAll<HTMLElement>('button').forEach((b) => b.addEventListener('click', () => pick(b.dataset.v as T)));
  return row;
}

/** What somebody made and killed, type by type, with bars to compare them. `color` is that of the player. */
export function unitBars(made: readonly number[], killed: readonly number[], color: string, killedLabel: string): HTMLElement {
  const types: UnitType[] = [...RING_SPAWN, UT.Howitzer];
  const most = Math.max(1, ...types.flatMap((t) => [made[t], killed[t]]));
  const bar = (n: number, own: boolean) => `<span class="unit-bar${own ? ' own' : ''}"><i style="width:${(100 * n) / most}%"></i><b>${number(n)}</b></span>`;
  const el = document.createElement('div');
  el.className = 'units';
  el.style.setProperty('--of-player', color);
  el.innerHTML = `<div class="units-head"><span></span><span>Made</span><span>${killedLabel}</span></div>${types.map((t) =>
    `<div class="unit-line"><span class="unit-name"><i></i>${UNIT_STATS[t].plural}</span>${bar(made[t], true)}${bar(killed[t], false)}</div>`).join('')}`;
  el.querySelectorAll('.unit-name i').forEach((e, i) => e.append(portrait(types[i], color, 40)));
  return el;
}
