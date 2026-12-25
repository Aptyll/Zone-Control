import { MAP, MODES, START, TILE, type Mode } from '../config';
import type { Block } from './ways';

export interface Rock {
  x: number;
  y: number;
  r: number;
}

const C = MAP.size / 2;

/** Tile column or row index (0..tiles-1) for a world coordinate. */
export function tileIndex(v: number): number {
  return Math.max(0, Math.min(MAP.tiles - 1, Math.floor(v / TILE)));
}

/** Ring of a tile: its distance in tiles from the nearest map edge (0 outer .. 3 center). */
export function tileRing(col: number, row: number): number {
  const n = MAP.tiles - 1;
  return Math.min(col, row, n - col, n - row);
}

/** Ring index for a world position: 0 outer, 1 second, 2 third, 3 center zone. Decided by the tile. */
export function ringAt(x: number, y: number): number {
  return tileRing(tileIndex(x), tileIndex(y));
}

/** Half-size of each ring's outer boundary measured from the map center, derived from the tiles. */
export const RING_HALF: number[] = [0, 1, 2, 3].map((r) => MAP.size / 2 - r * TILE);

/** Corner bay tiles in team order: 0 bottom left, 1 top left, 2 top right, 3 bottom right. */
const BAY_CORNERS: Array<[number, number]> = [
  [0, 1], // [column side, row side]: 0 = low edge, 1 = high edge
  [0, 0],
  [1, 0],
  [1, 1],
];

/** World rectangle [x0, y0, x1, y1] of the upgrade bay in a team's corner. */
export function bayRect(corner: number): [number, number, number, number] {
  const w = MAP.bayTiles * TILE;
  const [cx, cy] = BAY_CORNERS[corner];
  const x0 = cx ? MAP.size - w : 0;
  const y0 = cy ? MAP.size - w : 0;
  return [x0, y0, x0 + w, y0 + w];
}

/** Which corner's upgrade bay contains this point, or -1 if it is on the playfield. */
export function bayAt(x: number, y: number): number {
  if (MAP.bayTiles <= 0) return -1;
  for (let p = 0; p < 4; p++) {
    const [x0, y0, x1, y1] = bayRect(p);
    if (x >= x0 && x < x1 && y >= y0 && y < y1) return p;
  }
  return -1;
}

/** True if a square footprint overlaps any upgrade bay. */
export function overlapsBay(x: number, y: number, half: number): boolean {
  if (MAP.bayTiles <= 0) return false;
  for (let p = 0; p < 4; p++) {
    const [x0, y0, x1, y1] = bayRect(p);
    if (x + half > x0 && x - half < x1 && y + half > y0 && y - half < y1) return true;
  }
  return false;
}

/** The two by two tiles at each corner of the board, where no crystals drop. */
export const nearCorner = (x: number, y: number): boolean =>
  (x < 2 * TILE || x > MAP.size - 2 * TILE) && (y < 2 * TILE || y > MAP.size - 2 * TILE);

/** True if a square footprint lies entirely inside one tile. */
export function withinOneTile(x: number, y: number, half: number): boolean {
  return tileIndex(x - half) === tileIndex(x + half - 1e-6) && tileIndex(y - half) === tileIndex(y + half - 1e-6);
}

/** Mirror an offset (dx, dy) from the map center into all 8 symmetric positions, deduplicated. */
function mirror8(dx: number, dy: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const seen = new Set<string>();
  for (const [a, b] of [
    [dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy],
    [dy, dx], [-dy, dx], [dy, -dx], [-dy, -dx],
  ]) {
    const k = `${a},${b}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push([C + a, C + b]);
    }
  }
  return out;
}

// Hand placed in one octant (0 <= dx <= dy from the center) and mirrored so every player
// has an identical layout. Each entry is a blob of overlapping circles.
const ROCK_BLOBS: Array<Array<[number, number, number]>> = [
  [[12, 32, 2.6], [14.5, 33.5, 1.8]], // third ring obstacle
  [[29, 57, 3.0], [31.5, 59, 2.0]], // second ring obstacle
  [[8, 83, 2.8], [8.5, 86, 2.2], [7, 80.5, 1.6]], // outer edge choke between neighbours
  [[21, 48, 2.2]], // ring boundary pillar
];

export interface MapData {
  rocks: Rock[];
  /** What is in everybody's way from the start: the corner bays, the watchtower and rocks. */
  blocks: Block[];
  center: number;
}

export const WATCHTOWER_RADIUS = 1.8;

export function buildMap(): MapData {
  const rocks: Rock[] = [];
  for (const blob of MAP.rocks ? ROCK_BLOBS : []) {
    for (const [dx, dy, r] of blob) {
      for (const [x, y] of mirror8(dx, dy)) rocks.push({ x, y, r });
    }
  }
  const bays = [0, 1, 2, 3].map(bayRect).filter(([x0, , x1]) => x1 > x0);
  const blocks: Block[] = bays.map(([x0, y0, x1, y1]) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, halfX: (x1 - x0) / 2, halfY: (y1 - y0) / 2 }));
  for (const r of [...rocks, { x: C, y: C, r: WATCHTOWER_RADIUS }]) blocks.push({ x: r.x, y: r.y, halfX: r.r, halfY: r.r });
  return { rocks, blocks, center: C };
}

/**
 * Starting bunker positions (tile centers) in player order. The first team's tiles come from config;
 * each next team's are rotated a quarter turn clockwise around the map center.
 */
export function startPositions(mode: Mode = 'ffa'): Array<[number, number]> {
  const n = MAP.tiles - 1;
  const out: Array<[number, number]> = [];
  let tiles = [START.tile, START.partnerTile].slice(0, MODES[mode].teamSize);
  for (let corner = 0; corner < 4; corner++) {
    for (const [c, r] of tiles) out.push([(c + 0.5) * TILE, (r + 0.5) * TILE]);
    tiles = tiles.map(([c, r]) => [n - r, c]);
  }
  return out;
}
