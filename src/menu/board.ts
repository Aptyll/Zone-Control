import { MAP, MODES, START, type Mode } from '../config';
import { GROUND, playerLook } from '../render/palette';
import { tileRing } from '../sim/map';

/** A small picture of the board: its tiles by ring, and every player's first bunker in their color. */
export function boardPicture(mode: Mode): string {
  const n = MAP.tiles;
  const { teamSize } = MODES[mode];
  const { colors } = playerLook(mode);
  const corner = (i: number) => (i < MAP.bayTiles ? 0 : i >= n - MAP.bayTiles ? 1 : -1);
  let tiles = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (corner(c) >= 0 && corner(r) >= 0) continue;
      tiles += `<rect x="${c + 0.05}" y="${r + 0.05}" width="0.9" height="0.9" rx="0.08" fill="${GROUND.ring[tileRing(c, r)]}"/>`;
    }
  }
  const bunkers = colors.map((color, i) => {
    let [c, r] = i % teamSize ? START.partnerTile : START.tile;
    // every team has the same corner, turned a quarter
    for (let k = Math.floor(i / teamSize); k > 0; k--) [c, r] = [n - 1 - r, c];
    return `<path d="M${c + 0.35} ${r + 0.14}h.3l.21.21v.3l-.21.21h-.3l-.21-.21v-.3z" fill="${color}"/>`;
  });
  return `<svg class="board-picture" viewBox="0 0 ${n} ${n}" aria-hidden="true">${tiles}${bunkers.join('')}</svg>`;
}
