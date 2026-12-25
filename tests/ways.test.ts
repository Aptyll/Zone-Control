import { describe, expect, it } from 'vitest';
import { BUILD, GROUP, MAP, STRUCT_STATS, TILE, UNIT_STATS } from '../src/config';
import { Ways, type Block, type Board, type Point } from '../src/sim/ways';
import { Rng } from '../src/sim/rng';

const RADII = [...new Set(Object.values(UNIT_STATS).map((s) => s.radius))];
const SIZES = Object.values(STRUCT_STATS).map((s) => s.size);
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The corner bays and `n` buildings, half of them crowded together with the smallest gaps that are allowed. */
function town(rng: Rng, n: number): Block[] {
  const bay = (MAP.bayTiles * TILE) / 2;
  const blocks: Block[] = [[bay, bay], [MAP.size - bay, bay], [bay, MAP.size - bay], [MAP.size - bay, MAP.size - bay]].map(([x, y]) => ({ x, y, halfX: bay, halfY: bay }));
  const crowd = { x: rng.range(40, 160), y: rng.range(40, 160) };
  while (blocks.length < n + 4) {
    const half = SIZES[Math.floor(rng.next() * SIZES.length)] / 2;
    const near = blocks.length % 2 === 0;
    const at = (middle: number) => Math.round(near ? middle + rng.range(-28, 28) : rng.range(8, MAP.size - 8)) + (half % 1);
    const b = { x: at(crowd.x), y: at(crowd.y), halfX: half, halfY: half };
    const gap = half + BUILD.structGap;
    if (blocks.every((o) => Math.abs(o.x - b.x) >= o.halfX + gap || Math.abs(o.y - b.y) >= o.halfY + gap)) blocks.push(b);
  }
  return blocks;
}

function somewhere(rng: Rng, board: Board): Point {
  for (;;) {
    const p = { x: rng.range(0, MAP.size), y: rng.range(0, MAP.size) };
    if (board.free(p.x, p.y)) return p;
  }
}

/** How far somebody walks who asks for the way again at every corner. */
function walked(board: Board, from: Point, goal: Point): number {
  let at = from;
  let far = 0;
  while (!board.openLine(at.x, at.y, goal.x, goal.y)) {
    const turn = board.wayTo(goal.x, goal.y).from(at.x, at.y);
    if (!turn) return Infinity;
    far += apart(at, turn);
    at = turn;
    if (far > 9 * MAP.size) throw new Error('walks in circles');
  }
  return far + apart(at, goal);
}

/** The shortest way over all corners of all buildings, looked up the slow and simple way. */
function shortest(board: Board, blocks: Block[], from: Point, goal: Point): number {
  const out = board.radius + GROUP.rim;
  const points = [goal, from, ...blocks.flatMap((b) => [[-1, -1], [1, -1], [-1, 1], [1, 1]]
    .map(([sx, sy]) => ({ x: b.x + sx * (b.halfX + out), y: b.y + sy * (b.halfY + out) }))
    .filter((p) => board.free(p.x, p.y)))];
  const far = points.map(() => Infinity);
  far[0] = 0;
  const left = new Set(points.keys());
  while (left.size) {
    const next = [...left].reduce((a, b) => (far[b] < far[a] ? b : a));
    if (next === 1 || far[next] === Infinity) break;
    left.delete(next);
    for (const k of left) {
      const total = far[next] + apart(points[next], points[k]);
      if (total < far[k] && board.openLine(points[next].x, points[next].y, points[k].x, points[k].y)) far[k] = total;
    }
  }
  return far[1];
}

describe('ways around buildings', () => {
  it('are the shortest there are, on any map and for units of any size', () => {
    let around = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const rng = new Rng(seed);
      const blocks = town(rng, 10 + seed * 3);
      const ways = new Ways();
      ways.setBlocks(blocks);
      for (const radius of RADII) {
        const board = ways.board(radius);
        const goal = somewhere(rng, board);
        for (let k = 0; k < 8; k++) {
          const from = somewhere(rng, board);
          const best = shortest(board, blocks, from, goal);
          const mine = walked(board, from, goal);
          if (best > apart(from, goal) + 1e-9) around++;
          if (best === Infinity) expect(mine).toBe(Infinity);
          // corners count as passed a hair before they are reached, which can cost a few steps
          else expect(mine / best, `seed ${seed}, radius ${radius}, from ${from.x}, ${from.y} to ${goal.x}, ${goal.y}`).toBeLessThan(1.005);
        }
      }
    }
    expect(around).toBeGreaterThan(100);
  }, 60000);

  it('do not lead through a gap that is too narrow for the unit', () => {
    const ways = new Ways();
    const wall = [40, 60, 80, 100, 120, 140, 160].map((y) => ({ x: 100, y, halfX: 5, halfY: 9 })); // gaps of 2
    ways.setBlocks(wall);
    const straight = 60;
    expect(walked(ways.board(0.95), { x: 70, y: 90 }, { x: 130, y: 90 })).toBeLessThan(straight + 1);
    expect(walked(ways.board(1.25), { x: 70, y: 90 }, { x: 130, y: 90 })).toBeGreaterThan(straight * 2);
  });

  it('know when there is none', () => {
    const ways = new Ways();
    ways.setBlocks([[100, 85, 20, 5], [100, 115, 20, 5], [85, 100, 5, 20], [115, 100, 5, 20]].map(([x, y, halfX, halfY]) => ({ x, y, halfX, halfY })));
    const board = ways.board(1);
    expect(board.wayTo(100, 100).from(50, 60)).toBeUndefined();
    expect(board.wayTo(50, 60).from(100, 100)).toBeUndefined();
  });

  it('lead out of a wall by the closest side', () => {
    const ways = new Ways();
    ways.setBlocks([{ x: 100, y: 100, halfX: 5, halfY: 5 }]);
    const out = ways.board(1).closest(104, 101);
    expect(out.y).toBe(101);
    expect(out.x).toBeGreaterThan(105.8);
    expect(out.x).toBeLessThan(106.1);
  });
});
