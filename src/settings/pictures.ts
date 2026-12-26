import { drawing } from '../ui/icons';

/*
 * Small pictures on the options of the settings screen, for choices that are quicker to see than to read. Line drawings
 * like the icons: they take the text color. By setting and option.
 */

const picture = (inside: string): string => `<svg class="set-picture" viewBox="0 0 64 40" aria-hidden="true">${inside}</svg>`;

/** A screen with the match on it: the small map, the tabs and the orders, `k` times their usual size. */
const screen = (x: number, y: number, w: number, h: number, k: number): string => {
  const [map, tab, gap] = [8 * k, 2.5 * k, 1.5];
  const low = y + h - gap;
  return `<rect class="l" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>
    <rect class="f" x="${x + gap}" y="${low - map}" width="${map}" height="${map}"/>
    <rect class="f" x="${x + gap + map + 1.5}" y="${low - tab}" width="${7 * k}" height="${tab}"/>
    <rect class="f" x="${x + w - gap - 11 * k}" y="${low - 6.5 * k}" width="${11 * k}" height="${6.5 * k}"/>`;
};

/** Two soldiers, the right one hurt, with what is left of their health over them, or nothing. */
const soldiers = (left: number | null, right: number | null): string => {
  const soldier = (x: number, health: number | null) => `<g transform="translate(${x - 13.2} 12) scale(1.1)">${drawing('trooper')}</g>
    ${health === null ? '' : `<rect class="b" x="${x - 11}" y="4" width="22" height="4"/><rect class="h${health > 0.6 ? '' : ' mid'}" x="${x - 10}" y="5" width="${20 * health}" height="2"/>`}`;
  return soldier(17, left) + soldier(47, right);
};

export const PICTURES: Record<string, Record<string, string>> = {
  interfaceSize: {
    auto: picture(screen(1, 14, 26, 17, 0.62) + screen(30, 5, 33, 26, 1)),
    '0.85': picture(screen(8, 3, 48, 33, 0.8)),
    1: picture(screen(8, 3, 48, 33, 1.15)),
    1.25: picture(screen(8, 3, 48, 33, 1.5)),
    1.5: picture(screen(8, 3, 48, 33, 1.85)),
  },
  healthBars: { damaged: picture(soldiers(null, 0.45)), always: picture(soldiers(1, 0.45)), never: picture(soldiers(null, null)) },
};

/** The command card with a key on each button. */
const card = (keys: string): string => [...keys].map((k, i) => {
  const [x, y] = [1.5 + (i % 5) * 12.4, 1 + Math.floor(i / 5) * 13];
  return `<rect class="l" x="${x}" y="${y}" width="11.4" height="12" rx="1"/>${k === ' ' ? '' : `<text x="${x + 5.7}" y="${y + 9.4}">${k}</text>`}`;
}).join('');
/** The two sets of keys, see `useKeySet`. */
export const KEY_SETS = { standard: picture(card('MSHPA  D  Z    ')), grid: picture(card('QWERTASDFGZXCVB')) };
