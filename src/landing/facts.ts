import { MAP, NUKE, RING_SPAWN, ST, STRUCT_ORDERS, STRUCT_STATS, TILE, UNIT_STATS, UT } from '../config';
import { BRAND } from '../brand';
import { ITEMS } from '../collection/catalog';
import { bayAt, tileRing } from '../sim/map';
import { icon, UNIT_ICONS } from '../ui/icons';

const price = (n: number) => n.toLocaleString('en-US');

/** The signs on the board's floor, one per ring, which say who comes out of a bunker there. The page shows them with <use>. */
function signs(): string {
  return RING_SPAWN.map((unit, ring) => `<symbol id="sign-${ring}" viewBox="0 0 24 24">${icon(UNIT_ICONS[unit]).replace(/<\/?svg[^>]*>/g, '')}</symbol>`).join('');
}

/**
 * Every ring as a group of tiles to light up, each with its sign, and the tower's star in the middle, as on the minimap. It
 * lies over the picture of the real board, which shows half a step more on every side.
 */
function ringLights(): string {
  const groups = RING_SPAWN.map(() => '');
  for (let row = 0; row < MAP.tiles; row++) {
    for (let col = 0; col < MAP.tiles; col++) {
      if (bayAt((col + 0.5) * TILE, (row + 0.5) * TILE) >= 0) continue; // the corners are no tiles
      const [x, y, ring] = [col * 24, row * 24, tileRing(col, row)];
      groups[ring] += `<path d="M${x + 1} ${y + 1}h22v22h-22z"/><use href="#sign-${ring}" x="${x + 5}" y="${y + 5}" width="14" height="14"/>`;
    }
  }
  const more = (0.5 / TILE) * 24;
  const size = MAP.tiles * 24 + 2 * more;
  const middle = (MAP.tiles / 2) * 24;
  const star = `<circle cx="${middle}" cy="${middle}" r="8.5"/><use href="#s-star" x="${middle - 7}" y="${middle - 7}" width="14" height="14"/>`;
  return `<svg viewBox="${-more} ${-more} ${size} ${size}" aria-hidden="true">${groups.map((tiles) => `<g>${tiles}</g>`).join('')}${star}</svg>`;
}

/** What a soldier is good for, short enough for two lines: the first two sentences of what the game says. */
const about = (blurb: string) => blurb.split(/(?<=\.) /).slice(0, 2).join(' ');

/**
 * Everything the landing page says about the game that the config decides: names, prices, the board, skins. The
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
    ...Object.fromEntries(skins.map((item) => [`SKIN_${item.finish!.toUpperCase()}`, item.set!])),
    PLACES: String(places.filter((item) => item.from !== 'start').length),
    ...Object.fromEntries(places.map((item) => [`PLACE_${item.scene!.toUpperCase()}`, item.name])),
    ...Object.fromEntries(units.flatMap(([k, t]) => [[k, UNIT_STATS[t].name], [`${k}_ABOUT`, about(UNIT_STATS[t].blurb)]])),
    ...Object.fromEntries(goods.flatMap(([k, t]) => [[k, STRUCT_STATS[t].name], [`${k}_PRICE`, price(STRUCT_STATS[t].cost)]])),
    SIGNS: signs(),
    RINGS: ringLights(),
  };
}

/** Fills in every %WORD% that has an answer. */
export function fill(html: string): string {
  const all = facts();
  return html.replace(/%([A-Z][A-Z0-9_]*)%/g, (whole, key: string) => all[key] ?? whole);
}
