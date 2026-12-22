import type { Stage } from './main';

const S = Math.PI / 2; // facing south

/** A loose block of units with a little irregularity, so it does not look stamped. */
function squad(s: Stage, owner: number, types: number[], x: number, y: number, cols: number, facing: number, gap = 1.75): number[] {
  return types.map((t, i) => {
    const j = Math.sin((i + 1) * 12.9898 + x) * 0.35;
    const k = Math.sin((i + 1) * 78.233 + y) * 0.35;
    return s.put(owner, t, x + ((i % cols) - (cols - 1) / 2) * gap + j, y + Math.floor(i / cols) * gap + k, facing);
  });
}
const mix = (n: number, ...t: number[]) => Array.from({ length: n }, (_, i) => t[i % t.length]);

/** Each player's quarter of the full board: bunkers and squads, turned a quarter turn per player. */
function side(s: Stage, owner: number) {
  const turn = (x: number, y: number): [number, number] => {
    for (let i = 0; i < owner; i++) [x, y] = [200 - y, x];
    return [x, y];
  };
  for (const [c, r] of [[2, 7], [1, 6], [2, 5]]) {
    const [x, y] = turn((c + 0.5) * 25, (r + 0.5) * 25);
    s.bunker(owner, Math.floor(x / 25), Math.floor(y / 25));
  }
  const f = -S + owner * S;
  for (const [x, y, n, t] of [[62, 176, 12, 0], [42, 152, 10, 1], [70, 128, 9, 2], [76, 152, 16, 0]] as const) {
    const [a, b] = turn(x, y);
    squad(s, owner, t === 0 && n === 16 ? mix(n, 0, 0, 1, 2) : mix(n, t), a, b, 4, f, 2);
  }
}

export const SHOTS: Record<string, (s: Stage) => void> = {
  '1-full-board': (s) => {
    s.view = { x: 100, y: 100, zoom: 5.75 };
    for (let p = 0; p < 4; p++) side(s, p);
  },
  // row 4 of the real board runs through all four rings, left to right
  '2-tile-close-ups': (s) => {
    s.view = { x: 50, y: 87.5, zoom: 18.8 };
    squad(s, 0, mix(8, 0), 7, 94.5, 4, -S, 2);
    squad(s, 0, mix(8, 1), 32, 94.5, 4, -S, 2.1);
    squad(s, 0, mix(6, 2), 56, 94, 3, -S, 2.5);
  },
  // a Trooper tile and a Raider tile side by side: door wide open on the left, just opening on the right
  '3-bunker': (s) => {
    s.view = { x: 25, y: 90.2, zoom: 46 };
    s.bunker(0, 0, 3, 0, 1);
    s.bunker(0, 1, 3, 0, 0.55);
    const out: Array<[number, number, number]> = [[12.45, 88.4, S], [12.9, 90.6, S], [12.0, 92.6, S], [13.6, 94.6, 1.35], [11.2, 96.2, 1.8], [15.6, 96.4, 1.1], [9.0, 98.0, 2.0], [13.0, 98.4, S]];
    s.go(0, out.map(([x, y, f]) => s.put(0, 0, x, y, f)), 13, 125);
    s.go(0, [s.put(0, 1, 37.5, 89.0, S), s.put(0, 1, 34.6, 96.4, 1.9), s.put(0, 1, 39.8, 97.2, 1.2)], 37, 125);
  },
  '4-battle': (s) => {
    s.view = { x: 88, y: 119.5, zoom: 37 };
    s.bunker(0, 2, 5);
    s.bunker(1, 3, 4);
    const blue = squad(s, 0, mix(40, 0, 0, 2, 0, 1), 84, 133, 10, -S, 2.2);
    const red = squad(s, 1, mix(36, 0, 2, 0, 1, 0), 101, 104, 7, S, 2.2);
    s.go(0, blue, 98, 112, true);
    s.go(1, red, 86, 134, true);
  },
};
