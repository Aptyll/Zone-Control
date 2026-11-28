import { MAP } from '../config';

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

/** Ring index for a world position: 0 outer, 1 second, 2 third, 3 center zone. */
export function ringAt(x: number, y: number): number {
  const d = Math.max(Math.abs(x - C), Math.abs(y - C));
  const r = MAP.ringOuterHalf;
  if (d < r[3]) return 3;
  if (d < r[2]) return 2;
  if (d < r[1]) return 1;
  return 0;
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

const CRYSTAL_OCTANT: Array<[number, number, number]> = [
  [20, 86, 0], [5, 75, 0], [44, 79, 0], // blue in the outer ring
  [15, 58, 1], [36, 51, 1], // red in the second ring
  [20, 37, 1], // red in the third ring
  [0, 12, 2], // purple in the center zone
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

/** Corner start positions, clockwise from bottom left (player 0 is the human). */
export function startPositions(inset: number): Array<[number, number]> {
  const s = MAP.size;
  return [
    [inset, s - inset],
    [inset, inset],
    [s - inset, inset],
    [s - inset, s - inset],
  ];
}
