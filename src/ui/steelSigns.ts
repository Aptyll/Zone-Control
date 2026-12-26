import { sharpness } from '../settings/uiScale';
import { redInPart, STEEL, type SteelName } from './icons';
import { sheet } from './portraits';

/** The sheet that art/forge/signs/signs.py renders, with the same numbers: pixels of a sign, signs side by side, and how much of the 24 x 24 grid of icons.ts one shows. */
export const SHEET = { file: 'signs.webp', cell: 160, columns: 8, shows: 30 };
/** What cannot be taken back is red steel, unless a part of the sign is red already: how much of its light stays, in red, green and blue. */
const RED = [0.92, 0.42, 0.37];

/** A sign as a piece of folded steel, with the light from the upper left like everything around it. `size` HUD pixels for its grid; the canvas is a little larger, for the shadow, and empty until the sheet has loaded. */
export function steelSign(name: SteelName, size: number, red = false): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = 'sign';
  c.width = c.height = Math.round(((size * SHEET.shows) / 24) * sharpness());
  c.style.width = c.style.height = `${c.width / sharpness()}px`; // so that none of its pixels is spread over two
  void sheet(SHEET.file).then((img) => {
    const [g, at] = [c.getContext('2d')!, STEEL.indexOf(name)];
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (at % SHEET.columns) * SHEET.cell, Math.floor(at / SHEET.columns) * SHEET.cell, SHEET.cell, SHEET.cell, 0, 0, c.width, c.height);
    if (!red || redInPart(name)) return;
    const look = g.getImageData(0, 0, c.width, c.height); // blending would color its shadow, too
    for (let i = 0; i < look.data.length; i++) if (i % 4 < 3) look.data[i] *= RED[i % 4];
    g.putImageData(look, 0, 0);
  }, () => {});
  return c;
}

/** Loads the signs ahead of time, so the first selection already shows them. */
export const preloadSigns = (): void => void sheet(SHEET.file).catch(() => {});
