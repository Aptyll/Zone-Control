import type { Spot } from './assets';

/**
 * Hand-placed machinery and yard clutter around the board: [model, x, z, yaw, scale?, y?].
 * y is measured from the ground unless the entry gives a fixed height with `abs`.
 */
export interface Placed { model: string; x: number; z: number; yaw: number; s?: number; y?: number; abs?: boolean }

const H = Math.PI / 2;

export const YARD: Placed[] = [
  // the works yard, east of the board
  { model: 'crusher', x: 252, z: 128, yaw: 0 },
  { model: 'conveyor', x: 256, z: 119, yaw: -H },
  { model: 'silos', x: 243, z: 150, yaw: 0 },
  { model: 'derrick', x: 240, z: 14, yaw: Math.PI * 0.92 },
  { model: 'derrick', x: 58, z: -44, yaw: 0.5, s: 0.95 },
  { model: 'hut', x: 243, z: 194, yaw: 0.12 },
  { model: 'hut', x: -66, z: 34, yaw: -0.5 },
  { model: 'crates', x: 213, z: 58, yaw: H + 0.06 },
  { model: 'crates', x: 252, z: 174, yaw: 0.3 },
  { model: 'crates', x: 118, z: -13, yaw: 0.08 },
  { model: 'crates', x: 236, z: 108, yaw: -0.2 },
  { model: 'blocks', x: 211, z: 96, yaw: H },
  { model: 'blocks', x: 211.5, z: 105, yaw: H + 0.1 },
  { model: 'blocks', x: 236, z: 30, yaw: 0.2 },
  { model: 'blocks', x: 231, z: 35, yaw: 0.9 },
  { model: 'blocks', x: 78, z: -14, yaw: 0.04 },
  { model: 'blocks', x: 87, z: -13, yaw: -0.05 },
  { model: 'blocks', x: 160, z: -14, yaw: 0.12 },
  { model: 'mast', x: 208, z: 36, yaw: -H },
  { model: 'mast', x: 208, z: 80, yaw: -H },
  { model: 'mast', x: 208, z: 124, yaw: -H },
  { model: 'mast', x: 208, z: 168, yaw: -H },
  { model: 'mast', x: 44, z: -9, yaw: Math.PI },
  { model: 'mast', x: 100, z: -9, yaw: Math.PI },
  { model: 'mast', x: 148, z: -9, yaw: Math.PI },
  { model: 'raft', x: 84, z: 226, yaw: 0.35, y: -7.95, abs: true },
  { model: 'raft', x: -24, z: 96, yaw: 1.7, y: -7.95, abs: true },
  { model: 'raft', x: 219, z: 211, yaw: -H, y: -7.95, abs: true },
  { model: 'mast', x: 226, z: 186, yaw: H },
  // platforms on the side walls
  { model: 'landing', x: 0, z: 62, yaw: H, y: 0, abs: true },
  { model: 'landing', x: 0, z: 128, yaw: H, y: 0, abs: true },
  { model: 'landing', x: 200, z: 47, yaw: -H, y: 0, abs: true },
  { model: 'landing', x: 200, z: 88, yaw: -H, y: 0, abs: true },
  { model: 'landing', x: 200, z: 153, yaw: -H, y: 0, abs: true },
  { model: 'buffer', x: 178.5, z: -20, yaw: 0, y: -6.33, abs: true },
  { model: 'buffer', x: 45.5, z: -20, yaw: Math.PI, y: -6.33, abs: true },
  // tramway along the north floor and down the east side
  ...Array.from({ length: 11 }, (_, i): Placed => ({ model: 'track', x: 52 + i * 12, z: -20, yaw: 0, y: -6.33, abs: true })),
  { model: 'cart', x: 96, z: -20, yaw: 0, y: -6.2, abs: true },
  { model: 'cart', x: 99.2, z: -20, yaw: 0, y: -6.2, abs: true },
  { model: 'cart', x: 102.4, z: -20, yaw: 0, y: -6.2, abs: true },
  { model: 'cart', x: 150, z: -20, yaw: 0.02, y: -6.2, abs: true },
];

export function yardSpots(model: string, ground: (x: number, z: number) => number): Spot[] {
  return YARD.filter((p) => p.model === model).map((p, i) => [p.x, p.abs ? p.y! : ground(p.x, p.z) + (p.y ?? 0), p.z, p.s ?? 1, p.yaw, 0, (i * 0.37) % 1]);
}

export const YARD_MODELS = [...new Set(YARD.map((p) => p.model))];
