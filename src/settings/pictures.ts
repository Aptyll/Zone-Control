import { drawing } from '../ui/icons';

/*
 * Small pictures on the options of the settings screen, for choices that are quicker to see than to read. Line drawings
 * like the icons: they take the text color. By setting and option.
 */

const picture = (inside: string): string => `<svg class="set-picture" viewBox="0 0 64 40" aria-hidden="true">${inside}</svg>`;

/** A screen with the match on it, `k` times the usual size: the minimap, the tabs with what is selected, and the orders. */
const screen = (x: number, y: number, w: number, k: number): string => {
  const h = w * 0.5625, one = w * k, low = y + h - 1.3, right = x + w - 1.3;
  const block = (left: number, wide: number, high: number) => `<rect class="f" x="${left}" y="${low - high * one}" width="${wide * one}" height="${high * one}"/>`;
  return `<rect class="l" x="${x}" y="${y}" width="${w}" height="${h}" rx="1"/>${block(x + 1.3, 0.12, 0.12)}${block(x + 1.8 + 0.12 * one, 0.28, 0.085)}${block(right - 0.19 * one, 0.19, 0.085)}`;
};

/** Two soldiers, the right one hurt, with what is left of their health over them, or nothing. */
const soldiers = (left: number | null, right: number | null): string => {
  const soldier = (x: number, health: number | null) => `<g transform="translate(${x - 13.2} 12) scale(1.1)">${drawing('trooper')}</g>
    ${health === null ? '' : `<rect class="b" x="${x - 11}" y="4" width="22" height="4"/><rect class="h${health > 0.6 ? '' : ' mid'}" x="${x - 10}" y="5" width="${20 * health}" height="2"/>`}`;
  return soldier(17, left) + soldier(47, right);
};

export const PICTURES: Record<string, Record<string, string>> = {
  interfaceSize: {
    auto: picture(screen(1, 16.5, 25, 1.15) + screen(29, 11.3, 34, 1.15)),
    '0.85': picture(screen(5, 4, 54, 0.85)),
    1: picture(screen(5, 4, 54, 1.1)),
    1.25: picture(screen(5, 4, 54, 1.35)),
    1.5: picture(screen(5, 4, 54, 1.6)),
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
