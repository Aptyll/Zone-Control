import { MAP, START, TILE } from '../config';

export interface Rock {
  x: number;
  y: number;
  r: number;
}

export interface CrystalSite {
  x: number;
  y: number;
  kind: number; // 0 blue, 1 red, 2 purple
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

/** Corner bay tiles in player order: 0 bottom left, 1 top left, 2 top right, 3 bottom right. */
const BAY_CORNERS: Array<[number, number]> = [
  [0, 1], // [column side, row side]: 0 = low edge, 1 = high edge
  [0, 0],
  [1, 0],
  [1, 1],
];

/** World rectangle [x0, y0, x1, y1] of a player's upgrade bay. */
export function bayRect(player: number): [number, number, number, number] {
  const w = MAP.bayTiles * TILE;
  const [cx, cy] = BAY_CORNERS[player];
  const x0 = cx ? MAP.size - w : 0;
  const y0 = cy ? MAP.size - w : 0;
  return [x0, y0, x0 + w, y0 + w];
}

/** Which player's upgrade bay contains this point, or -1 if it is on the playfield. */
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

// Offsets from the map center (tile rings sit at 25, 50 and 75 from the center).
const CRYSTAL_OCTANT: Array<[number, number, number]> = [
  [20, 88, 0], [5, 79, 0], [46, 82, 0], // blue in the outer ring
  [16, 63, 1], [40, 56, 1], // red in the second ring
  [23, 42, 1], // red in the third ring
  [0, 15, 2], // purple in the center zone
];

export interface MapData {
  rocks: Rock[];
  crystalSites: CrystalSite[];
  /** Static blocked flow cells (rocks, watchtower base). */
  staticBlocked: Uint8Array;
  flowW: number;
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
  const crystalSites: CrystalSite[] = [];
  for (const [dx, dy, kind] of CRYSTAL_OCTANT) {
    for (const [x, y] of mirror8(dx, dy)) crystalSites.push({ x, y, kind });
  }
  const flowW = Math.ceil(MAP.size / MAP.flowCell);
  const staticBlocked = new Uint8Array(flowW * flowW);
  const cs = MAP.flowCell;
  const blockers: Rock[] = [...rocks, { x: C, y: C, r: WATCHTOWER_RADIUS }];
  for (let cy = 0; cy < flowW; cy++) {
    for (let cx = 0; cx < flowW; cx++) {
      const px = (cx + 0.5) * cs;
      const py = (cy + 0.5) * cs;
      if (bayAt(px, py) >= 0) {
        staticBlocked[cy * flowW + cx] = 1;
        continue;
      }
      for (const b of blockers) {
        const dx = px - b.x;
        const dy = py - b.y;
        const rr = b.r + cs * 0.35;
        if (dx * dx + dy * dy < rr * rr) {
          staticBlocked[cy * flowW + cx] = 1;
          break;
        }
      }
    }
  }
  return { rocks, crystalSites, staticBlocked, flowW, center: C };
}

/**
 * Starting bunker positions (tile centers) in player order. Player 0's tile comes from config;
 * each next player's is rotated a quarter turn clockwise around the map center.
 */
export function startPositions(): Array<[number, number]> {
  const n = MAP.tiles - 1;
  const out: Array<[number, number]> = [];
  let [c, r] = START.tile;
  for (let p = 0; p < 4; p++) {
    out.push([(c + 0.5) * TILE, (r + 0.5) * TILE]);
    [c, r] = [n - r, c];
  }
  return out;
}
