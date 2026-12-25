import { MAP, MODES, NUKE, ST, START, STRUCT_ORDERS, STRUCT_STATS, TILE, UNIT_STATS, UT, type Mode } from '../config';
import { BRAND } from '../brand';
import { ITEMS } from '../collection/catalog';
import { bayAt, tileRing } from '../sim/map';

const price = (n: number) => n.toLocaleString('en-US');

/** Octagon with the given middle and size, the shape of a bunker's roof and of every player mark. */
function octagon(x: number, y: number, r: number): string {
  const k = r * 0.42;
  return [[-k, -r], [k, -r], [r, -k], [r, k], [k, r], [-k, r], [-r, k], [-r, -k]].map(([a, b]) => `${+(x + a).toFixed(2)},${+(y + b).toFixed(2)}`).join(' ');
}

/** The board seen from above, a square per tile. `mark` says what else a tile gets. */
function board(label: string, mark: (col: number, row: number) => string): string {
  let tiles = '';
  let marks = '';
  for (let row = 0; row < MAP.tiles; row++) {
    for (let col = 0; col < MAP.tiles; col++) {
      if (bayAt((col + 0.5) * TILE, (row + 0.5) * TILE) >= 0) continue;
      tiles += `<rect class="t${tileRing(col, row)}" x="${col * 10 + 0.4}" y="${row * 10 + 0.4}" width="9.2" height="9.2"/>`;
      marks += mark(col, row);
    }
  }
  const size = MAP.tiles * 10;
  return `<svg class="board" viewBox="0 0 ${size} ${size}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${tiles}${marks}</svg>`;
}

/** Where everyone starts in this mode, each in their own color. */
function starts(mode: Mode, label: string): string {
  const { teamSize, colors } = MODES[mode];
  const spots = colors.map((color, i) => {
    let [col, row] = i % teamSize ? START.partnerTile : START.tile;
    for (let k = Math.floor(i / teamSize); k > 0; k--) [col, row] = [MAP.tiles - 1 - row, col]; // a quarter turn per team
    return { col, row, color };
  });
  const bunkers = board(label, (col, row) => {
    const p = spots.find((s) => s.col === col && s.row === row);
    return p ? `<polygon points="${octagon(col * 10 + 5, row * 10 + 5, 3.4)}" fill="${p.color}"/>` : '';
  });
  // the player's name tag stands in the empty corner next to the first bunker
  return bunkers.replace('</svg>', `<text x="${START.tile[0] * 10 - 0.6}" y="${START.tile[1] * 10 + 6.9}">You</text></svg>`);
}

/**
 * Everything the landing page says about the game that the config decides: names, prices, starting places, skins. The
 * build puts these in for the %WORDS% in index.html, play.html and 404.html, so the page cannot fall behind the game.
 */
export function facts(): Record<string, string> {
  const units = Object.entries({ TROOPER: UT.Trooper, RAIDER: UT.Raider, BRUTE: UT.Brute, SNIPER: UT.Sniper });
  const goods = Object.entries({ BUNKER: ST.Bunker, DEPOT: ST.Depot, SHIELD: ST.Shield, TURRET: ST.Turret, HOWITZER: ST.GunSite });
  const skins = ITEMS.filter((item) => item.finish);
  const places = ITEMS.filter((item) => item.scene);
  return {
    NAME: BRAND.name,
    TITLE_1: BRAND.title[0],
    TITLE_2: BRAND.title[1],
    TAGLINE: BRAND.tagline,
    SITE: BRAND.site,
    UPDATED: new Date().toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' }),
    ELITE_PRICE: price(STRUCT_ORDERS.elite.cost),
    NUKE_PRICE: price(NUKE.cost),
    SKINS: String(skins.length),
    SKIN_STANDARD: 'Standard',
    ...Object.fromEntries(skins.map((item) => [`SKIN_${item.finish!.toUpperCase()}`, item.set!])),
    PLACES: String(places.filter((item) => item.from !== 'start').length),
    ...Object.fromEntries(places.map((item) => [`PLACE_${item.scene!.toUpperCase()}`, item.name])),
    BOARD_TEAMS: starts('teams', 'The board with two players of the same team in each corner'),
    BOARD_FFA: starts('ffa', 'The board with one player in each corner'),
    ...Object.fromEntries(units.flatMap(([k, t]) => [[k, UNIT_STATS[t].name], [`${k}_ABOUT`, UNIT_STATS[t].blurb]])),
    ...Object.fromEntries(goods.flatMap(([k, t]) => [[k, STRUCT_STATS[t].name], [`${k}_PRICE`, price(STRUCT_STATS[t].cost)]])),
    ...Object.fromEntries([0, 1, 2, 3].map((ring) => [`RING_${ring}`, board('', (col, row) => (tileRing(col, row) === ring ? `<rect class="lit" x="${col * 10 + 0.4}" y="${row * 10 + 0.4}" width="9.2" height="9.2"/>` : ''))])),
  };
}

/** Fills in every %WORD% that has an answer. */
export function fill(html: string): string {
  const all = facts();
  return html.replace(/%([A-Z][A-Z0-9_]*)%/g, (whole, key: string) => all[key] ?? whole);
}
