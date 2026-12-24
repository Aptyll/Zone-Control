import { MAP, SIGHT_BLOCK } from '../config';

export interface Puff {
  x: number;
  y: number;
  up: number; // height above the floor
  size: number;
  alpha: number;
}

const PER_SIDE = 22;
const LIFE = 3.2;
const puffs: Puff[] = Array.from({ length: PER_SIDE * 4 * 2 }, () => ({ x: 0, y: 0, up: 0, size: 0, alpha: 0 }));
const noise = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The steam curtain around the center zone, as rising puffs both renderers draw their own way. It stands exactly on
 * the line nobody can see across (SIGHT_BLOCK), so what blocks the view is always in plain sight.
 */
export function steamPuffs(time: number): readonly Puff[] {
  const c = MAP.size / 2;
  const { half, width } = SIGHT_BLOCK;
  for (let i = 0; i < puffs.length; i++) {
    const side = i % 4;
    const slot = Math.floor(i / 4);
    const age = (time / LIFE + noise(i)) % 1;
    const along = ((slot + 0.5) / (PER_SIDE * 2)) * 2 * half - half;
    const off = half + (noise(i + 500) - 0.5) * width * 0.5 + Math.sin(time * 0.6 + i) * 0.25;
    const p = puffs[i];
    p.x = c + (side === 0 ? along : side === 1 ? -along : side === 2 ? off : -off);
    p.y = c + (side === 0 ? off : side === 1 ? -off : side === 2 ? along : -along);
    p.up = 0.3 + age * 3;
    p.size = 3.4 + age * 3.4;
    p.alpha = 0.1 * Math.sin(age * Math.PI);
  }
  return puffs;
}
